import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync, existsSync, readdirSync, linkSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { begin, finish, restore, status } from '../storage.mjs'

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'guardian-storage-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'web'), vault = join(root, 'vault')
  mkdirSync(dir)
  mkdirSync(vault)
  const manifest = join(dir, 'package.json'), patch = join(dir, 'cordis.patch.yml')
  const write = (bundles, other = {}) => writeFileSync(manifest, JSON.stringify({ dsh: { profile: { bundles, retain: 1 } }, ...other }))
  const read = () => JSON.parse(readFileSync(manifest))
  const list = () => status(dir, vault).items
  const start = (action = 'set_bundle', target = 'new', enabled = true) => begin(dir, vault, { action, target, enabled })
  const undo = (id = list()[0].id) => restore(dir, vault, id)
  write(['base'])
  return { root, dir, vault, manifest, patch, write, read, list, start, undo }
}

test('install and undo only change enabled bundles, keep dependencies, redo and omit private URLs', t => {
  const { vault, start, write, read, list, undo } = setup(t)
  assert.throws(() => start('install_bundle', 'https://name:sensitive@host/new'))
  const tx = start('install_bundle', 'new')
  const deps = { new: 'https://name:sensitive@host/new' }
  write(['base', 'new'], { dependencies: deps })
  finish(tx)
  assert.equal(list()[0].ready, true)
  undo()
  assert.deepEqual(read(), { dsh: { profile: { bundles: ['base'], retain: 1 } }, dependencies: deps })
  assert.equal(list()[0].action, 'restore')
  undo()
  assert.deepEqual(read().dsh.profile.bundles, ['base', 'new'])
  for (const file of readdirSync(join(vault, 'history'))) {
    assert.doesNotMatch(readFileSync(join(vault, 'history', file), 'utf8'), /sensitive/)
  }
})

test('exact patch bytes, missing file and redo', t => {
  const { patch, start, undo } = setup(t)
  const tx = start('set_plugin', 'sample', false)
  const body = '- id: sample\r\n  disabled: true\r\n'
  writeFileSync(patch, body)
  finish(tx)
  undo()
  assert.equal(existsSync(patch), false)
  undo()
  assert.equal(readFileSync(patch, 'utf8'), body)
})

test('status is read-only even before the recovery vault exists', t => {
  const { root, dir, vault } = setup(t)
  const unopened = join(root, 'unopened')
  assert.deepEqual(status(dir, unopened), { items: [], bytes: 0 })
  assert.deepEqual(status(dir, vault), { items: [], bytes: 0 })
  assert.equal(existsSync(unopened), false)
  assert.equal(existsSync(join(vault, 'history')), false)
})

test('only the requested single switch may change during plugin_manager', t => {
  const { start, write, list, undo } = setup(t)
  const tx = start('install_bundle', 'expected')
  write(['base', 'unexpected'])
  finish(tx)
  assert.equal(list()[0].ready, false)
  assert.throws(() => undo())
})

test('a concurrent unrelated patch change is never attributed to the requested switch', t => {
  const { patch, start, list, undo } = setup(t)
  writeFileSync(patch, '- id: other\n  config:\n    height: 21\n')
  const tx = start('set_plugin', 'sample', false)
  const after = '- id: other\n  config:\n    height: 22\n- id: sample\n  disabled: true\n'
  writeFileSync(patch, after)
  finish(tx)
  assert.equal(list()[0].ready, false)
  assert.throws(() => undo())
  assert.equal(readFileSync(patch, 'utf8'), after)
})

test('DSH YAML flow, block and override removal restore original bytes', t => {
  const { patch, start, list, undo } = setup(t)
  const header = '# local settings\n'
  for (const [old, value, enabled] of [
    ['[]', '[ { id: sample, disabled: true } ]', false],
    ['[ { id: sample, disabled: true } ]', '[]', true],
    ['[ { id: other, disabled: true } ]', '[\n  { id: other, disabled: true },\n  { id: sample, disabled: false }\n]', true],
    ['- id: sample\n  disabled: true', '- id: sample\n  disabled: false', true],
    ['- id: other\n  name: other', '- id: other\n  name: other\n- id: sample\n  disabled: true', false],
  ]) {
    writeFileSync(patch, header + old + '\n')
    const tx = start('set_plugin', 'sample', enabled)
    writeFileSync(patch, header + value + '\n')
    finish(tx)
    assert.equal(list()[0].ready, true, value)
    undo()
    assert.equal(readFileSync(patch, 'utf8'), header + old + '\n')
  }
})

test('the DSH loader prefix names an entry, not the persisted YAML row', t => {
  const { patch, start, list, undo } = setup(t)
  writeFileSync(patch, '[]\n')
  const tx = start('set_plugin', 'include:working-directory', false)
  writeFileSync(patch, '[ { id: working-directory, disabled: true } ]\n')
  finish(tx)
  assert.equal(list()[0].ready, true)
  assert.equal(list()[0].target, 'working-directory')
  undo()
  assert.equal(readFileSync(patch, 'utf8'), '[]\n')
  assert.throws(() => start('set_plugin', 'nested:include:working-directory', false))
})

test('a newer edit or a different profile prevents accidental overwrites', t => {
  const { root, start, write, read, vault, list, undo } = setup(t)
  const tx = start()
  write(['base', 'new'])
  finish(tx)
  const old = list()[0].id
  write(['base', 'new', 'later'])
  assert.equal(list()[0].ready, false)
  assert.throws(() => undo(old))
  assert.deepEqual(read().dsh.profile.bundles, ['base', 'new', 'later'])
  const other = join(root, 'other')
  mkdirSync(other)
  writeFileSync(join(other, 'package.json'), JSON.stringify({ dsh: { profile: { bundles: ['base', 'new'] } } }))
  assert.throws(() => restore(other, vault, old))
})

test('no changes leave no entry, competing transaction and native writer block safely', t => {
  const { manifest, start, list } = setup(t)
  const tx = start()
  assert.throws(() => start())
  finish(tx)
  assert.deepEqual(list(), [])
  writeFileSync(manifest + '.lock', process.pid + '\n')
  assert.throws(() => start())
  assert.equal(readFileSync(manifest + '.lock', 'utf8'), process.pid + '\n')
})

test('retention is bounded, non-latest undo is refused and no-ops preserve history', t => {
  const { start, write, dir, vault, list, undo } = setup(t)
  const items = ['base']
  for (let i = 0; i < 9; i++) {
    const tx = start('set_bundle', 'a' + i)
    items.push('a' + i)
    write(items)
    finish(tx)
  }
  finish(start())
  assert.equal(list().length, 5)
  assert.equal(list()[0].target, 'a8')
  assert.ok(status(dir, vault).bytes <= 8 * 1024 ** 2)
  assert.throws(() => undo(list()[1].id))
})

test('private, oversize and linked input is refused', t => {
  const { root, start, patch } = setup(t)
  writeFileSync(patch, '- config:\n    apiKey: fake-secret\n')
  assert.throws(() => start('set_plugin', 'sample'))
  writeFileSync(patch, 'x'.repeat(512 * 1024 + 1))
  assert.throws(() => start('set_plugin', 'sample'))
  writeFileSync(patch, '[]')
  linkSync(patch, join(root, 'linked.txt'))
  assert.throws(() => start('set_plugin', 'sample'))
})

test('a linked history directory and a corrupted journal do not result in writes', t => {
  const { root, vault, start, write, read, list, undo } = setup(t)
  const tx = start()
  write(['base', 'new'])
  finish(tx)
  const id = list()[0].id
  const history = join(vault, 'history')
  for (const file of readdirSync(history)) writeFileSync(join(history, file), '{}')
  assert.throws(() => undo(id))
  assert.deepEqual(read().dsh.profile.bundles, ['base', 'new'])
  rmSync(history, { recursive: true })
  symlinkSync(root, history, 'junction')
  assert.throws(() => start())
})

test('interruption retains an exact single-target bundle switch, unlike an unrelated edit', t => {
  const { dir, vault, manifest, write, list, undo, read } = setup(t)
  const run = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { begin } from '${new URL('../storage.mjs', import.meta.url)}';
    import { writeFileSync } from 'node:fs';
    begin(process.argv[1],process.argv[2],{action:'set_bundle',target:'new',enabled:true});
    writeFileSync(process.argv[3] + '.lock',process.pid+'\\n')`, dir, vault, manifest])
  assert.equal(run.status, 0, run.stderr.toString())
  write(['base', 'new', 'other'])
  assert.equal(list()[0].ready, false)
  assert.throws(() => undo())
  write(['base', 'new'])
  assert.equal(list()[0].ready, true)
  undo()
  assert.deepEqual(read().dsh.profile.bundles, ['base'])
  assert.equal(existsSync(manifest + '.lock'), false)
})

test('incomplete or oddly formatted lock record cannot be reclaimed', t => {
  const { manifest, start } = setup(t)
  for (const record of ['', '0\n', '999999', '2147483648\n', 'foo\n']) {
    writeFileSync(manifest + '.lock', record)
    assert.throws(() => start())
    assert.equal(readFileSync(manifest + '.lock', 'utf8'), record)
  }
})

test('large patches rotate under the byte limit without discarding the latest usable undo', t => {
  const { dir, vault, patch, list, start, undo } = setup(t)
  const header = '#' + '"'.repeat(480 * 1024) + '\n'
  const state = enabled => header + (enabled ? '[]' : '- id: sample\n  disabled: true') + '\n'
  writeFileSync(patch, state(true))
  for (let i = 0; i < 6; i++) {
    const enabled = i % 2 === 1
    const tx = start('set_plugin', 'sample', enabled)
    writeFileSync(patch, state(enabled))
    finish(tx)
  }
  assert.ok(status(dir, vault).bytes <= 4 * 1024 ** 2)
  assert.ok(list().length <= 5 && list()[0].ready)
  undo()
  assert.equal(readFileSync(patch, 'utf8'), state(false))
})
