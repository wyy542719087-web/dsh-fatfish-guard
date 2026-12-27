// A standalone recovery entry. No DSH imports or network access, even on the failure path.
import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'

const launcher = 'DSH 紧急救援.cmd'
const enLauncher = 'DSH Rescue.cmd'
const profile = 'rescue.json'
const marker = /^active-([1-9]\d*)-[a-f0-9-]+\.pid$/

function localFile(file) {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile() || stat.nlink !== 1 || stat.isSymbolicLink() || stat.size > 1024 * 1024) throw new Error('救援文件异常，请重新准备救援入口。')
  return readFileSync(file)
}

function install(path, data) {
  if (localFile(path)?.equals(data)) return
  const temp = path + '.' + randomUUID()
  try {
    writeFileSync(temp, data, { flag: 'wx', mode: 0o600 })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}

export function prepare(dir, vault) {
  if (process.versions.electron || (process.platform === 'win32' && basename(process.execPath).toLowerCase() !== 'node.exe')) {
    throw new Error('独立救援只支持用 Node.js 运行的 DSH，桌面应用暂不支持。')
  }
  if (!isAbsolute(dir) || !isAbsolute(vault)) throw new Error('救援需要绝对路径。')
  mkdirSync(vault, { recursive: true, mode: 0o700 })
  if (!lstatSync(vault).isDirectory()) throw new Error('救援目录应为独立的本地目录。')
  const binding = Buffer.from(JSON.stringify({ dir, resolved: realpathSync(dir) }))
  const previous = localFile(join(vault, profile))
  if (previous && !previous.equals(binding)) throw new Error('救援目录已绑定其他实例，已停止。')
  install(join(vault, profile), binding)
  install(join(vault,'node.path'),Buffer.from(process.execPath))
  for (const name of ['storage.mjs','messages.mjs','rescue.mjs']) {
    install(join(vault, name), readFileSync(join(import.meta.dirname, name)))
  }
  const node = process.execPath.replaceAll('%', '%%')
  const cmd = [
    '@echo off', 'setlocal DisableDelayedExpansion', 'chcp 65001 >nul',
    'set "NODE_OPTIONS="', 'set "NODE_PATH="', 'set "DSH_GUARDIAN_LANG=zh"',
    'if not exist "' + node + '" (',
    '  echo 找不到安装时使用的 Node.js，请先恢复运行环境。',
    '  pause', '  exit /b 1', ')',
    '"' + node + '" "%~dp0rescue.mjs"',
    'set "guardian_rc=%errorlevel%"', 'echo.', 'pause', 'exit /b %guardian_rc%', '',
  ].join('\r\n')
  const path = join(vault, launcher)
  install(path, Buffer.from(cmd))
  install(join(vault,enLauncher),Buffer.from(cmd.replace('DSH_GUARDIAN_LANG=zh','DSH_GUARDIAN_LANG=en')
    .replace('找不到安装时使用的 Node.js，请先恢复运行环境。','The original Node.js runtime is missing. Restore it first.')))
  return path
}

// Pin the installed rescue bytes for this host. Restore missing files from
// the startup copy. An existing, unexpectedly different file needs review.
export function checkRescue(vault) {
  const files = [profile,launcher,enLauncher,'node.path','storage.mjs','messages.mjs','rescue.mjs'].map(name => {
    const path = join(vault,name)
    const data = localFile(path)
    if (!data) throw new Error('救援副本不完整。')
    return {path,data}
  })
  const resolved = realpathSync.native(vault)
  return (repair = false) => {
    if (!lstatSync(vault).isDirectory() || realpathSync.native(vault) !== resolved)
      throw new Error('救援目录发生变化。')
    for (const {path,data} of files) {
      const copy = localFile(path)
      if (copy === null && !repair) throw new Error('救援副本不完整，下次插件变更前会尝试补齐。')
      if (copy === null) writeFileSync(path,data,{flag:'wx',mode:0o600})
      else if (!copy.equals(data)) throw new Error('救援副本已变化，请检查后重新启动护航。')
    }
    locate(vault)
  }
}

export function running(vault, reap = false) {
  let busy = false
  for (const name of readdirSync(vault)) {
    const match = marker.exec(name)
    if (!match) continue
    try {
      process.kill(Number(match[1]), 0)
      busy = true
    } catch (error) {
      if (error.code !== 'ESRCH') busy = true
      else if (reap) rmSync(join(vault, name), { force: true })
    }
  }
  return busy
}

// HMR may unload Guardian while the host still owns the profile. Retain a
// single marker per process and vault until actual process shutdown.
const hosts = new Set()
export function markActive(vault, untilExit = false) {
  running(vault, true)
  const file = join(vault, 'active-' + process.pid + '-' + (untilExit ? '0' : randomUUID()) + '.pid')
  if (untilExit) {
    if (!hosts.size) process.once('exit', () => {
      for (const path of hosts) {
        try { rmSync(path, {force:true}) } catch {}
      }
    })
    hosts.add(file)
    if (localFile(file)?.length === 0) return () => {}
  }
  writeFileSync(file, '', { flag: 'wx', mode: 0o600 })
  return untilExit ? () => {} : () => rmSync(file, { force: true })
}

export function locate(vault) {
  const { dir, resolved } = JSON.parse(localFile(join(vault, profile)))
  if (!isAbsolute(dir) || realpathSync(dir) !== resolved) throw new Error('原实例位置已变化，已停止。')
  return dir
}

async function confirm(t) {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
  try {
    console.log(t('DSH 服务关好了吗？确定只撤销上面这一步？','Is the DSH service fully stopped? Undo just this last change?'))
    process.stdout.write(t('输入 1 再回车确认，直接回车取消 › ','Type 1 and press Enter to undo. Press Enter alone to cancel › '))
    const { value } = await lines[Symbol.asyncIterator]().next()
    return value === '1'
  } finally { lines.close() }
}

async function main() {
  // Import inside the error boundary so even a missing companion file gets
  // an intelligible offline failure message, without a module stack trace.
  const {language,words,brand,reason} = await import('./messages.mjs')
  const lang=language(), t=words(lang)
  const vault = import.meta.dirname
  const dir = locate(vault)
  const { status, restore } = await import('./storage.mjs')
  const { items, bytes } = status(dir, vault)
  const name = basename(dirname(dirname(dir))) + ' / ' + basename(dir)
  console.log('\n'+brand[lang]+t('  ·  DSH 紧急救援  ·  ','  ·  DSH Rescue  ·  ') + name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ''))
  console.log(t('本机存档 '+items.length+' 份，共 ','Local records  '+items.length+'  ·  ')+Math.ceil(bytes / 1024)+' KiB')
  const item = items[0]
  if (!item) return console.log(t('鱼兜还是空的。目前没有存档，没有改动任何配置。','Nothing in the net yet. No restore points, no changes.'))
  console.log(t('\n最近记录 · 仅能撤销最近一步，之前的记录供核对。','\nOnly the most recent change can be undone. Older records are for reference.'))
  for (const row of items.slice(0, 5)) {
    const target = /^(?:@[\w.~-]+\/)?[\w.~-]+$/.test(row.target) && row.target.length <= 214 ? row.target : t('本地插件','Local plugin')
    const verb = row.enabled === true ? t('启用','Enable ') : row.enabled === false ? t('停用','Disable ') : t('切换','Toggle ')
    const actions = { install_bundle: t('安装插件','Install bundle'), set_bundle: verb+t('插件包','bundle'),
      set_plugin: verb+t('插件','plugin'), restore: t('恢复配置','Restore settings') }
    const label = Object.hasOwn(actions, row.action) ? actions[row.action] : t('调整插件','Change plugin')
    console.log(row === item ? t('最近一步','Latest') : '      ', new Date(row.at).toLocaleString(t('zh-CN','en-US')), label, target)
  }
  console.log(item.kind === 'patch' ? t('仅还原这套配置的插件补丁。','Only the profile patch will be restored.') :
    t('仅还原插件包启用列表。','Only the list of enabled bundles will be restored.'))
  console.log(t('保留聊天、工作文件和插件源码。不会卸载已装的包，也不会重装依赖。',
    'Chats, work files and plugin code stay put. Packages stay installed. Dependencies are not restored.'))
  if (!item.ready) return console.log(t('暂时无法撤销。','Undo paused. ')+reason(item,lang))
  if (item.legacy) console.log(t('旧版记录只能核对目标文件。若其他配置有变化，请取消救援。',
    'Older records can only check the target file. Cancel if other settings changed.'))
  if (item.action !== 'restore' && typeof item.enabled === 'boolean')
    console.log(item.enabled ? t('撤销这次启用。','Undo enabling the plugin.') :
      t('撤销这次停用，插件可能重新运行。','Undo disabling the plugin. It may start running again.'))
  if (item.action === 'restore') console.log(t('先等等。再次撤销会回到上次救援前的状态，可能重新引发故障。',
    'One more undo takes you back to before the last rescue. The crash could come back too.'))
  if (running(vault)) return console.log(t('检测到 DSH 仍在运行，请完全退出后再打开救援。','DSH is still running. Exit the service and reopen rescue.'))
  if (process.argv.length !== 2) return console.log(t('可以撤销。当前仅查看，没有改动。','Ready to undo. Preview only. Nothing changed.'))
  if (!await confirm(t)) return console.log(t('已取消，未更改配置。','Cancelled. Nothing changed.'))
  function verifyOffline() {
    if (running(vault) || locate(vault) !== dir) throw new Error('实例状态已变化，请退出 DSH 后再试。')
  }
  verifyOffline()
  restore(dir, vault, item.id, verifyOffline)
  console.log(t('捞回来了，已还原配置。请重新打开 DSH 试试，能否正常启动还需验证。',
    'Got it back. Settings restored. Reopen DSH and check that it starts and your tools work.'))
}

if (import.meta.main) {
  main().catch(async error => {
    try {
      const {language,words,notice}=await import('./messages.mjs')
      const lang=language()
      console.error(words(lang)('救援未完成。','Rescue stopped. ')+notice(error,lang))
    } catch {
      console.error('救援文件不完整，已停止。 / Rescue files are missing or damaged. Stopping here.')
    }
    process.exitCode = 1
  })
}
