import {
  closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync,
  realpathSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { isUtf8 } from 'node:buffer'
import { createHash, randomUUID } from 'node:crypto'
import { basename, dirname, isAbsolute, join } from 'node:path'

// A bounded, profile-bound local journal. Only activation lists and small
// profile patches are restorable. Package sources and credentials are not.
const MB = 1024 * 1024
const MAX = 4 * MB // one journal plus one replacement fits the 8 MiB budget
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const requireOk = (condition, message) => { if (!condition) throw new Error(message) }
const safePackage = /^(?:@[\w.~-]+\/)?[\w.~-]+$/
const sensitive = /(?:api[-_]?key|password|passwd|passphrase|authorization|private[-_]?key|access[-_]?key(?:[-_]?id)?|secret(?:[-_]?key)?|token|credential|cookie)['"]?\s*[:=]|(?:\bbearer\s+[\w.~-]{8,}|(?<![a-z0-9])sk-[\w-]{12,}|-----BEGIN .*PRIVATE KEY|:\/\/[^/\s]+:[^/\s]+@)/i
const safeName = name => typeof name === 'string' && name.length <= 214 && safePackage.test(name) && !sensitive.test(name)

function info(file) {
  const st = lstatSync(file, { throwIfNoEntry: false })
  requireOk(!st || (st.isFile() && st.nlink === 1), '发现链接或非常规文件，已停止。')
  return st
}

function read(file, limit = MAX) {
  const st = info(file)
  if (!st) return null
  requireOk(st.size <= limit, '文件超过护航容量，已停止。')
  const bytes = readFileSync(file)
  requireOk(bytes.length === st.size, '读取期间文件大小变化，已停止。')
  requireOk(isUtf8(bytes), '配置编码无法安全还原。')
  return bytes.toString('utf8')
}

function location(dir, vault, create = false) {
  for (const path of [dir, vault]) {
    requireOk(isAbsolute(path) && lstatSync(path).isDirectory(), '护航目录必须为已存在的本地目录。')
  }
  const profile = realpathSync.native(dir)
  const history = join(realpathSync.native(vault), 'history')
  if (!lstatSync(history, { throwIfNoEntry: false }) && create) mkdirSync(history, { mode: 0o700 })
  const st = lstatSync(history, { throwIfNoEntry: false })
  requireOk(!st || st.isDirectory(), '存档目录不能是链接。')
  return {
    dir, profile, journal: join(history, 'state.json'), bundles: join(profile, 'package.json'),
    patch: join(profile, 'cordis.patch.yml'),
  }
}

const scratch = (file, id) => file + '.guardian-writing' + (id ? '-' + id : '')

function replace(file, text, id, verify = () => {}) {
  const prev = info(file)
  if (text === null) {
    verify()
    if (prev) unlinkSync(file)
    return
  }
  const tmp = scratch(file, id)
  // This one fixed slot belongs exclusively to our private journal. Reclaim
  // it only under the profile writer lock. Profile edits use a bound ID.
  if (!id && info(tmp)) unlinkSync(tmp)
  const fd = openSync(tmp, 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, text)
      fsyncSync(fd)
    } finally { closeSync(fd) }
    verify()
    renameSync(tmp, file)
  } catch (err) {
    try { unlinkSync(tmp) } catch {}
    throw err
  }
}

// Coordinate with DSH's @deepseek-ai/dsh-atomic-write takeover marker.
// Only a complete native record with an exited owner can be recovered.
function clearStale(lock) {
  const owner = read(lock, 16)
  if (!owner || !/^[1-9]\d*\n$/.test(owner) || +owner > 0x7fffffff || live(+owner)) return
  const marker = lock + '.takeover-' + createHash('sha256').update(owner).digest('hex').slice(0, 16)
  const claim = openSync(marker, 'wx', 0o600)
  closeSync(claim)
  try {
    if (read(lock, 16) === owner && !live(+owner)) unlinkSync(lock)
  } finally { unlinkSync(marker) }
}

// Share the native writer protocol, but never retain its lock across the
// plugin_manager invocation. This avoids deadlocking its own file writer.
function locked(loc, fn) {
  const lock = loc.bundles + '.lock'
  let fd
  try {
    if (info(lock)) clearStale(lock)
    fd = openSync(lock, 'wx', 0o600)
  }
  catch { throw new Error('配置正在写入或不可写。请稍后重试。') }
  const record = process.pid + '\n'
  let original, marked = false
  function ours() {
    const st = lstatSync(lock,{bigint:true,throwIfNoEntry:false})
    return !!original && st?.dev === original.dev && st.ino === original.ino &&
      st.isFile() && st.nlink === 1n && (!marked || read(lock,16) === record)
  }
  try {
    original = fstatSync(fd,{bigint:true})
    writeFileSync(fd, record)
    marked = true
    return fn(() => requireOk(ours(), '配置写入期间锁已变化，已停止。'))
  } finally {
    closeSync(fd)
    if (ours()) unlinkSync(lock)
  }
}

function load(loc) {
  const text = read(loc.journal)
  if (text === null) return { entries: [], bytes: 0 }
  const message = '存档损坏或属于其他实例，未执行恢复。'
  let data
  try { data = JSON.parse(text) } catch { throw new Error(message) }
  const { entries, digest } = data ?? {}
  requireOk(Array.isArray(entries) && digest === hash([loc.profile, entries]), message)
  requireOk(entries.length <= 6 && entries.every(e => e && typeof e === 'object' &&
    /^[a-f0-9-]{36}$/.test(e.id) && safeName(e.target) && ['patch','bundles'].includes(e.kind) &&
    (!e.from || e.action === 'restore') && (!e.pid || (Number.isInteger(e.pid) && e.pid > 0 && e.pid <= 0x7fffffff))), message)
  return { entries, bytes: Buffer.byteLength(text) }
}

function save(loc, entries) {
  for (;;) {
    const text = JSON.stringify({ entries, digest: hash([loc.profile, entries]) })
    if (Buffer.byteLength(text) + (entries[0]?.pid ? 128 : 0) <= MAX) return replace(loc.journal, text)
    requireOk(entries.length > 2, '存档容量不足。未清理旧版本。')
    entries = entries.slice(0, -1)
  }
}

// The native writer treats the manifest, patch, compatibility and build
// policy as its profile state. Check those files plus the standard home
// patch by digest only. Never persist their unrelated values.
function surroundings(dir, except) {
  const files = ['package.json','cordis.patch.yml','compatibility.json','pnpm-workspace.yaml']
  if (basename(dirname(dir)).toLowerCase() === 'profiles') files.push('../../cordis.patch.yml')
  return hash(files.map(file => file === except ? null : hash(read(join(dir, file)))))
}

export function reviewStamp(dir) {
  return hash([realpathSync.native(dir), surroundings(dir)])
}

// JSON.parse validates the whole document. Locate only the activation
// array, so no other token, e.g. a long numeric ID, is ever re-serialized.
function activationRange(text, bundles) {
  const tokens = /"(?:\\.|[^"\\])*"|[{}\[\]:]/g
  const message = '无法唯一定位启用列表，已停止。'
  let start = 0
  for (const key of ['dsh','profile','bundles']) {
    tokens.lastIndex = start
    let depth = 0, last, found, token
    while ((token = tokens.exec(text))) {
      const value = token[0]
      if (value === '{' || value === '[') depth++
      if ((value === '}' || value === ']') && --depth === 0) break
      if (value === ':' && depth === 1 && JSON.parse(last) === key) {
        requireOk(found === undefined, message)
        found = tokens.lastIndex
      }
      last = value
    }
    requireOk(found !== undefined, message)
    start = found
    while (/\s/.test(text[start])) start++
  }
  // safeName rejects brackets in package names. Verify this span anyway.
  const end = text.indexOf(']', start) + 1
  requireOk(text[start] === '[' && end > start && hash(JSON.parse(text.slice(start,end))) === hash(bundles), message)
  return { start, end }
}

function editBundles(current, names) {
  const { text, start, end } = current
  let array = JSON.stringify(names)
  if (names.length && text.slice(start, end).includes('\n')) {
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    const indent = /^[\t ]{0,48}/.exec(text.slice(text.lastIndexOf('\n', start) + 1))[0]
    const line = eol + indent + '  '
    array = '[' + line + names.map(n => JSON.stringify(n)).join(',' + line) + eol + indent + ']'
  }
  const next = text.slice(0, start) + array + text.slice(end)
  requireOk(Buffer.byteLength(next) <= MAX, '还原结果超过可校验的容量，已停止。')
  return next
}

function capture(loc, kind) {
  requireOk(kind === 'patch' || kind === 'bundles', '无效的存档类型。')
  const context = surroundings(loc.dir, basename(loc[kind]))
  const text = read(loc[kind], kind === 'patch' ? MB / 2 : MAX)
  if (kind === 'patch') {
    requireOk(!sensitive.test(text ?? ''), '配置可能含密钥，暂停本次改动，未复制配置。')
    return { value: text, fingerprint: hash(text), context }
  }
  let manifest
  try { manifest = JSON.parse(text) } catch {}
  const bundles = manifest?.dsh?.profile?.bundles
  requireOk(Array.isArray(bundles) && bundles.every(safeName), '无法读取启用列表。')
  requireOk(Buffer.byteLength(JSON.stringify(bundles)) <= MB / 2, '启用列表超过存档容量。')
  return { value: bundles, fingerprint: hash(text), text, context, ...activationRange(text,bundles) }
}

function live(pid) {
  try { process.kill(pid, 0); return true } catch (err) { return err.code !== 'ESRCH' }
}

// Accept only DSH's simple "id + disabled" overrides. Other YAML remains
// opaque: all lines outside this one row must still match, including comments.
function splitPatch(text, target) {
  const lines = (text ?? '').replaceAll('\r\n', '\n').split('\n')
  const start = lines.findIndex(l => l.trim() && !l.startsWith('#'))
  const header = start < 0 ? lines.filter(Boolean) : lines.slice(0, start)
  const body = start < 0 ? '' : lines.slice(start).join('\n').replace(/\n$/, '')
  let rows = []
  if (body.startsWith('[')) {
    if (!body.endsWith(']')) return null
    const content = body.slice(1, -1).trim()
    if (content) {
      for (const row of content.split(/(?<=\}),\s*/)) {
        const match = /^\{ id: ([\w.-]+), disabled: (true|false) \}$/.exec(row)
        if (!match) return null
        rows.push('- id: ' + match[1] + '\n  disabled: ' + match[2])
      }
    }
  } else if (body) {
    if (!body.startsWith('- ')) return null
    rows = body.split(/\n(?=- )/)
  }
  let disabled, position
  const rest = []
  for (const [index, row] of rows.entries()) {
    // Only recognize the top-level row ID and its own two-space switch.
    // Nested config (even another "disabled") is part of the opaque remainder.
    const lines = row.split('\n')
    const id = lines.find(l => /^(?:- |  )id: /.test(l))
    const match = /^(?:- |  )id: (["']?)([\w.-]+)\1(?:\s+#.*)?$/.exec(id)
    if (!match || match[2] !== target) { rest.push(row); continue }
    if (position !== undefined || lines.filter(l => /^(?:- |  )["']?id["']?:/.test(l)).length !== 1) return null
    position = index
    const switches = lines.filter(l => /^(?:- |  )["']?disabled["']?:/.test(l))
    if (!switches.length) { rest.push(row); continue }
    const flag = /^  disabled: (true|false)(\s+#.*)?$/.exec(switches[0])
    if (!flag || switches.length !== 1) return null
    disabled = flag[1] === 'true'
    if (lines.length === 2 && id === '- id: ' + target && !flag[2]) continue
    const i = lines.indexOf(switches[0])
    if (flag[2]) lines[i] = '  disabled:' + flag[2]
    else lines.splice(i,1)
    rest.push(lines.join('\n'))
  }
  return { rest: hash([header, rest]), disabled, position, count: rows.length }
}

// An interrupted native operation has no post-image. Only accept an exact
// one-package transition or a verified, simple override in the requested direction.
function singleSwitch(entry, current) {
  const { before, target, enabled } = entry
  if (entry.kind === 'patch') {
    const a = splitPatch(before, target), b = splitPatch(current, target)
    if (!a || !b) return false
    if (a.position === undefined && b.position !== b.count - 1) return false
    if (a.position !== undefined && b.position !== undefined && a.position !== b.position) return false
    return a.rest === b.rest && a.disabled !== b.disabled
      && (b.disabled === !enabled || (b.disabled === undefined && a.disabled === enabled))
  }
  if (enabled === false) {
    return before.includes(target) && hash(before.filter(b => b !== target)) === hash(current)
  }
  const added = current.at(-1)
  if (current.length !== before.length + 1 || before.includes(added)) return false
  return target === added && hash(current.slice(0, -1)) === hash(before)
}

// A failure to close a transaction (e.g. a short native lock) is not a
// live operation. A different process must still wait for this host to exit.
const abandoned = new Map()
function busy(loc, entry) {
  return !!entry?.pid && !(entry.pid === process.pid && abandoned.get(loc.journal) === entry.id) && live(entry.pid)
}

// Keep status strictly read-only. Reconcile a torn undo from the two
// fingerprints, or ignore a dead invocation which left its file untouched.
function reconcile(loc, entries, cleanup = false) {
  const first = entries[0]
  if (!first) return entries
  if (first.from) {
    if (cleanup) {
      const tmp = scratch(loc[first.kind], first.id)
      if (info(tmp)) unlinkSync(tmp)
    }
    if (first.from === hash(read(loc[first.kind]))) entries = entries.slice(1)
  }
  while (entries[0]?.pid && !busy(loc,entries[0])) {
    const item = entries[0]
    if (item.initial !== hash(read(loc[item.kind]))) break
    entries = entries.slice(1)
  }
  return entries
}

function describe(loc, entry, current) {
  if (entry.conflict) return '本次还包含其他修改，已停止自动撤销。'
  if (busy(loc,entry)) return '操作尚未结束。'
  if (entry.context && entry.context !== current.context) return '相关配置已有变化，已停止自动撤销。'
  if (entry.pid) {
    if (!singleSwitch(entry, current.value)) return '操作中断，无法确认改动范围。'
  } else if (entry.after !== current.fingerprint) return '配置后来有变化，为保护新内容已停止。'
  return ''
}

export function begin(dir, vault, { action, target, enabled }) {
  requireOk(['set_plugin', 'set_bundle', 'install_bundle'].includes(action), '不支持的存档操作。')
  if (action === 'set_plugin' && typeof target === 'string') target = target.replace(/^include:/, '')
  requireOk(safeName(target), '无法确定插件名，护航已暂停。')
  requireOk(enabled === undefined || typeof enabled === 'boolean', '开关值无效。')
  const loc = location(dir, vault, true)
  return locked(loc, () => {
    const entries = reconcile(loc, load(loc).entries, true)
    requireOk(!busy(loc,entries[0]), '请等待上一次插件操作完成。')
    const kind = action === 'set_plugin' ? 'patch' : 'bundles'
    const current = capture(loc, kind)
    const id = randomUUID()
    const entry = { id, at: new Date().toISOString(), pid: process.pid, action,
      target, enabled: enabled !== false, kind, before: current.value,
      initial: current.fingerprint, context: current.context }
    save(loc, [entry, ...entries.slice(0, 5)])
    abandoned.delete(loc.journal)
    return { dir, vault, id, loc }
  })
}

function complete(tx) {
  const loc = location(tx.dir, tx.vault)
  requireOk(loc.journal === tx.loc.journal && loc.profile === tx.loc.profile, '操作期间目录发生变化。')
  return locked(loc, () => {
    const { entries } = load(loc)
    const entry = entries[0]
    requireOk(entry?.id === tx.id && entry.pid === process.pid, '当前操作与存档不一致。')
    let current
    try { current = capture(loc, entry.kind) }
    catch (err) {
      delete entry.pid
      entry.conflict = true
      save(loc, entries.slice(0, 5))
      throw err
    }
    if (hash(entry.before) === hash(current.value)) entries.shift()
    else {
      entry.conflict = !singleSwitch(entry, current.value) ||
        (entry.context !== current.context && entry.action !== 'install_bundle')
      delete entry.pid
      delete entry.initial
      entry.after = current.fingerprint
      entry.context = current.context
    }
    save(loc, entries.slice(0, 5))
    return { conflict: !!entry.conflict }
  })
}

export function finish(tx) {
  try { return complete(tx) }
  catch (err) {
    abandoned.set(tx.loc.journal, tx.id)
    throw err
  }
}

export function status(dir, vault) {
  if (!lstatSync(vault, { throwIfNoEntry: false })) return { items: [], bytes: 0 }
  const loc = location(dir, vault)
  const { entries, bytes } = load(loc)
  const items = reconcile(loc,entries).slice(0, 5).map((entry, i) => {
    const { id, at, action, target, kind } = entry
    let reason = '只能撤销最近一次变更。'
    if (i === 0) {
      try { reason = describe(loc, entry, capture(loc, kind)) }
      catch { reason = '配置不可读取或包含敏感信息，已停止。' }
    }
    const legacy = !entry.context
    const note = action === 'restore' ? '上一步已救援。再次撤销可能重新引发故障。' :
      '可撤销这次' + (entry.enabled === false ? '停用' : '启用') + '。'
    return { id, at, action, target, kind, legacy, enabled: entry.enabled, ready: !reason,
      reason: reason || note + (legacy ? '旧版记录只能核对目标文件。' : '') }
  })
  return { items, bytes }
}

// Persist an inverse *before* changing the profile. If the process stops
// between those two commits, the next rescue can still find the right side.
export function restore(dir, vault, id, verifyOffline = () => {}) {
  const loc = location(dir, vault)
  locked(loc, assertOwner => {
    verifyOffline()
    const entries = reconcile(loc, load(loc).entries, true)
    const entry = entries[0]
    requireOk(entry && entry.id === id, '只能撤销最近一次变更。')
    const { kind, target, before } = entry
    const current = capture(loc, kind)
    const blocked = describe(loc, entry, current)
    requireOk(!blocked, blocked)
    let next = before
    if (kind === 'bundles') {
      requireOk(Array.isArray(before) && before.every(safeName), '启用列表异常。')
      next = editBundles(current, before)
    } else requireOk(before === null || typeof before === 'string', '补丁格式异常。')
    const inverse = { id: randomUUID(), at: new Date().toISOString(), action: 'restore',
      target, kind, before: current.value, after: hash(next), from: current.fingerprint, context: current.context }
    const updated = [inverse, ...entries.slice(0, 4)]
    save(loc, updated)
    function stillOurs() {
      assertOwner()
      const live = location(dir,vault)
      requireOk(live.profile === loc.profile && live.journal === loc.journal &&
        load(loc).entries[0]?.id === inverse.id, '救援目录或存档已变化，已停止。')
    }
    try {
      replace(loc[kind], next, inverse.id, () => {
        stillOurs()
        const check = capture(loc, kind)
        requireOk(current.fingerprint === check.fingerprint && current.context === check.context, '恢复期间出现并发修改，已停止。')
        verifyOffline()
      })
    } catch (err) {
      stillOurs()
      save(loc, entries)
      throw err
    }
    const confirmed = capture(loc, kind)
    requireOk(confirmed.fingerprint === inverse.after && confirmed.context === inverse.context, '写入后校验失败，请保留现场。')
    delete inverse.from
    // A failure to clear the intent is harmless. Reconciliation reads the
    // committed after-image. Do not tell the user to redo a successful write.
    try { stillOurs(); save(loc, updated) } catch {}
  })
}
