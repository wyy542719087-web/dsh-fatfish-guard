import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'

process.env.DSH_GUARDIAN_LANG='zh'
// Give each test a fake DSH and storage service. The rescue copy has to work without either host or package.
async function setup(t, overrides = {}, older = []) {
  const root = mkdtempSync(join(tmpdir(), 'Guardian 测试 & '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const pkg = join(root, 'package')
  const dir = join(root, 'fake-home', 'profiles', 'web')
  const vault = join(root, 'vault')
  mkdirSync(pkg)
  mkdirSync(dir, { recursive: true })
  copyFileSync(new URL('../messages.mjs',import.meta.url),join(pkg,'messages.mjs'))
  copyFileSync(new URL('../rescue.mjs', import.meta.url), join(pkg, 'rescue.mjs'))
  const item = { id: 'latest', at: '2026-12-28T00:20:00Z', kind: 'bundles', action: 'install_bundle', target: 'dsh-sample', ready: true, ...overrides }
  writeFileSync(join(pkg, 'storage.mjs'), `
    import { writeFileSync } from 'node:fs'
    export const status = () => ({ items: ${JSON.stringify([item, ...older.map(target => ({...item, target}))])}, bytes: 1536 })
    export const restore = (dir,vault,id) => writeFileSync(vault + '/result', JSON.stringify({ dir,id }))
  `)
  const api = await import(pathToFileURL(join(pkg, 'rescue.mjs')).href)
  const cmd = api.prepare(dir, vault)
  const entry = join(vault, 'rescue.mjs')
  const result = join(vault, 'result')
  const run = (input = '', args = []) => {
    const p = spawnSync(process.execPath, [entry, ...args], { cwd: root, encoding: 'utf8', input, timeout: 4000 })
    assert.ifError(p.error)
    return { code: p.status, text: p.stdout + p.stderr }
  }
  return { root, pkg, dir, vault, cmd, entry, api, run, result }
}

test('copies a pinned, argument-free rescue command exactly once and can run after the plugin disappears', async t => {
  const { pkg, dir, vault, cmd, entry, api, run, result } = await setup(t)
  assert.equal(cmd, join(vault, 'DSH 紧急救援.cmd'))
  const script = readFileSync(cmd, 'utf8')
  assert.ok(script.includes('"%~dp0rescue.mjs"'))
  assert.match(script, /DisableDelayedExpansion/i)
  assert.doesNotMatch(script, /%\*|%1|%~1/)
  const before = statSync(entry, { bigint: true }).mtimeNs
  api.prepare(dir, vault)
  assert.equal(statSync(entry, { bigint: true }).mtimeNs, before)
  renameSync(pkg, pkg + '-gone')
  const status = run('1\n', ['--status'])
  assert.equal(status.code, 0)
  assert.match(status.text, /dsh-sample/)
  assert.match(status.text, /web/)
  assert.match(status.text, /保留|不会/)
  for (const input of ['', '\n', 'yes\n', '0\n']) run(input)
  assert.ok(!existsSync(result))
  assert.equal(run('1\n').code, 0)
  assert.deepEqual(JSON.parse(readFileSync(result)), { dir, id: 'latest' })
})

test('active markers are per host, block writes and tolerate a crashed host', async t => {
  const { api, vault, run, result } = await setup(t)
  const a = api.markActive(vault)
  const b = api.markActive(vault)
  a()
  a()
  assert.match(run('1\n').text, /运行|退出/)
  assert.ok(!existsSync(result))
  b()
  const dead = spawnSync(process.execPath, ['--input-type=module', '-e',
    'import { markActive } from "./rescue.mjs"; markActive(process.cwd())'], { cwd: vault })
  assert.equal(dead.status, 0)
  assert.equal(run('1\n').code, 0)
  assert.ok(existsSync(result))
})

test('refuses stale entries and hides untrusted target text', async t => {
  const { run, result } = await setup(t, { ready: false, reason: '配置后来有变化，为保护新内容已停止。', target: 'https://example.invalid/?key=SECRET' })
  const { text } = run('1\n')
  assert.match(text, /配置后来有变化/)
  assert.doesNotMatch(text, /SECRET/)
  assert.ok(!existsSync(result))
})

test('timeline keeps five visible entries but cannot undo an arbitrary index', async t => {
  const { run, result } = await setup(t, {}, ['first', 'second', 'third', 'fourth', 'fifth'])
  const { text } = run('2\n')
  assert.match(text, /fourth/)
  assert.doesNotMatch(text, /fifth/)
  assert.match(text, /仅能撤销最近一步/)
  assert.ok(!existsSync(result))
})

test('Electron does not become the launcher for an independent Node entry', async t => {
  const { api, dir, vault } = await setup(t)
  Object.defineProperty(process.versions, 'electron', { configurable: true, value: 'mock' })
  try {
    assert.throws(() => api.prepare(dir, vault), /Node/)
  } finally { delete process.versions.electron }
})

test('wrong-instance metadata and missing storage never authorize a write', async t => {
  const { root, vault, api, run, result } = await setup(t)
  assert.throws(() => api.prepare(root, vault))
  renameSync(join(vault, 'storage.mjs'), join(vault, 'removed'))
  const { code, text } = run('1\n')
  assert.notEqual(code, 0)
  assert.doesNotMatch(text, /ERR_MODULE|file:\/\//)
  assert.ok(!existsSync(result))
})

test('Windows double-click entry also works from a Unicode path with spaces and &', { skip: process.platform !== 'win32' }, async t => {
  const { vault, cmd, result } = await setup(t)
  const p = spawnSync(process.env.ComSpec, ['/d', '/q', '/s', '/c', '""' + cmd + '""'], {
    cwd: vault, windowsHide: true, windowsVerbatimArguments: true, encoding: 'utf8', input: '1\r\n\r\n', timeout: 5000,
  })
  assert.ifError(p.error)
  assert.equal(p.status, 0, p.stderr)
  assert.match(p.stdout, /已还原配置/)
  assert.ok(existsSync(result))
})

test('starting DSH while awaiting a decision cancels recovery', { timeout: 5000 }, async t => {
  const { api, vault, entry, result } = await setup(t)
  const child = spawn(process.execPath, [entry], { cwd: vault, windowsHide: true })
  const closed = once(child, 'close')
  let cancel
  t.after(() => { child.stdin.end(); cancel?.() })
  child.stdout.setEncoding('utf8')
  for await (const message of child.stdout) {
    if (!cancel && message.includes('输入 1')) {
      cancel = api.markActive(vault)
      child.stdin.end('1\n')
    }
  }
  assert.ok(cancel)
  assert.equal((await closed)[0], 1)
  assert.ok(!existsSync(result))
})

test('standalone real storage can undo and reverse only the newest activation with the host stopped', async t => {
  const { prepare, markActive } = await import('../rescue.mjs')
  const { begin, finish } = await import('../storage.mjs')
  const root = mkdtempSync(join(tmpdir(), 'dg-real-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'dsh', 'profiles', 'web')
  const vault = join(root, 'separate')
  mkdirSync(dir, { recursive: true })
  const manifest = join(dir, 'package.json')
  const read = () => JSON.parse(readFileSync(manifest))
  writeFileSync(manifest, JSON.stringify({ dsh: { profile: { bundles: ['old'] } } }))
  prepare(dir, vault)
  const stop = markActive(vault)
  const tx = begin(dir, vault, { action: 'install_bundle', target: 'new' })
  writeFileSync(manifest, JSON.stringify({ dependencies: { new: '^1' }, dsh: { profile: { bundles: ['old', 'new'] } } }))
  finish(tx)
  const run = () => spawnSync(process.execPath, [join(vault, 'rescue.mjs')], { encoding: 'utf8', input: '1\n', timeout: 4000 })
  assert.match(run().stdout, /请完全退出/)
  stop()
  assert.match(run().stdout, /已还原配置/)
  assert.deepEqual(read().dsh.profile.bundles, ['old'])
  assert.deepEqual(read().dependencies, { new: '^1' })
  const reverse = run().stdout
  assert.match(reverse, /可能重新引发故障/)
  assert.match(reverse, /已还原配置/)
  assert.deepEqual(read().dsh.profile.bundles, ['old', 'new'])
})
