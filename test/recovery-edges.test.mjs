import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { lab, read, storage } from './lab.mjs'

test('recovery changes only the selected JSON list, preserving large IDs, CRLF and lookalike keys',t=>{
  const f=lab(t)
  const shape=list=>' {\r\n "n": 9007199254740993123, "nested":{"bundles":["base","new"]}, "note":"[ ] } {",\r\n "dsh":{"profile":{"bundles":'+list+'}}, "v":1.5000\r\n}\r\n'
  const tx=f.start()
  writeFileSync(f.manifest,shape('["base","new"]'))
  storage.finish(tx)
  f.undo()
  assert.equal(read(f.manifest),shape('["base"]'))
  f.undo()
  assert.equal(read(f.manifest),shape('["base","new"]'))
})

test('ambiguous duplicate activation fields stop before dispatch',t=>{
  const f=lab(t)
  writeFileSync(f.manifest,'{"dsh":{"profile":{"bundles":[],"bundles":["base"]}}}')
  assert.throws(()=>f.start())
  assert.equal(f.top(),undefined)
})

test('switch undo is unavailable after the plugin bundle was removed',t=>{
  const f=lab(t)
  const tx=f.start('sample',false,'set_plugin')
  writeFileSync(f.patch,'- id: sample\n  disabled: true\n')
  storage.finish(tx)
  assert.equal(f.top().ready,true)
  f.write([])
  const before=read(f.patch)
  assert.equal(f.top().ready,false)
  assert.throws(()=>f.undo(tx.id))
  assert.equal(read(f.patch),before)
})

for (const file of ['cordis.patch.yml','../../cordis.patch.yml','compatibility.json','pnpm-workspace.yaml']) {
  test('a later edit to '+file+' invalidates the activation context',t=>{
    const f=lab(t)
    const id=f.enable()
    const path=join(f.dir,file)
    writeFileSync(path,'[]\n')
    assert.equal(f.top().ready,false)
    assert.throws(()=>f.undo(id))
    assert.equal(read(path),'[]\n')
    assert.deepEqual(f.names(),['base','new'])
  })
}

test('a dead no-op does not hide the previous usable restore point',t=>{
  const f=lab(t)
  const id=f.enable()
  f.isolated("begin(dir,vault,{action:'set_bundle',target:'later',enabled:true})")
  const before=read(f.journal)
  assert.equal(f.top().id,id)
  assert.equal(read(f.journal),before,'status remains read only')
  f.undo(id)
  assert.deepEqual(f.names(),['base'])
})

test('a crash after recording intent but before committing the profile is retriable',t=>{
  const f=lab(t)
  const id=f.enable()
  f.isolated(`
    const rename=fs.renameSync
    fs.renameSync=(src,dst)=>{if(dst===manifest) process.exit(77); return rename(src,dst)}
    syncBuiltinESMExports()
    restore(dir,vault,status(dir,vault).items[0].id)
  `,77)
  assert.deepEqual(f.names(),['base','new'])
  assert.equal(f.top().ready,true)
  assert.equal(f.top().id,id)
  f.undo()
  assert.deepEqual(f.names(),['base'])
  assert.ok(!readdirSync(f.dir).some(p=>p.includes('guardian-writing')))
})

test('a crash just after committing the profile leaves a usable reverse operation',t=>{
  const f=lab(t)
  f.enable()
  f.isolated(`
    const rename=fs.renameSync
    fs.renameSync=(src,dst)=>{const r=rename(src,dst); if(dst===manifest) process.exit(78); return r}
    syncBuiltinESMExports()
    restore(dir,vault,status(dir,vault).items[0].id)
  `,78)
  assert.deepEqual(f.names(),['base'])
  assert.equal(f.top().action,'restore')
  assert.equal(f.top().ready,true)
  f.undo()
  assert.deepEqual(f.names(),['base','new'])
})

test('a crash replacing the journal does not permanently occupy its scratch space',t=>{
  const f=lab(t)
  f.enable()
  f.isolated(`
    const rename=fs.renameSync
    fs.renameSync=(src,dst)=>{if(dst===journal)process.exit(79);return rename(src,dst)}
    syncBuiltinESMExports()
    begin(dir,vault,{action:'set_bundle',target:'later'})
  `,79)
  assert.equal(f.top().ready,true)
  f.undo()
  assert.deepEqual(f.names(),['base'])
  assert.deepEqual(readdirSync(join(f.vault,'history')),['state.json'])
})

test('a transient finish lock does not leave this host blocked for its lifetime',t=>{
  const f=lab(t)
  const tx=f.start()
  f.write(['base','new'])
  const lock=f.manifest+'.lock'
  writeFileSync(lock,process.pid+'\n')
  assert.throws(()=>storage.finish(tx))
  rmSync(lock)
  assert.equal(f.top().ready,true)
  f.enable('again')
  assert.deepEqual(f.names(),['base','new','again'])
})

test('a second startup after a crash must not mislabel a different edit as the requested one',t=>{
  const f=lab(t)
  f.isolated("begin(dir,vault,{action:'set_plugin',target:'sample',enabled:false})")
  f.write([])
  writeFileSync(f.patch,'- id: sample\n  disabled: true\n')
  assert.equal(f.top().ready,false)
  assert.throws(()=>f.undo())
  assert.ok(existsSync(f.patch))
})

test('an existing unrelated scratch-like profile file is never overwritten or removed',t=>{
  const f=lab(t)
  f.enable()
  const file=f.manifest+'.guardian-writing'
  writeFileSync(file,'keep me')
  try { f.undo() } catch {}
  assert.equal(read(file),'keep me')
})

test('a second setup still protects history after failed writes and a disk-full error',t=>{
  const f=lab(t)
  f.enable()
  const before=read(f.journal)
  f.isolated(`
    const fsync=fs.fsyncSync
    fs.fsyncSync=()=>{throw Object.assign(new Error('fake space exhausted'),{code:'ENOSPC'})}
    syncBuiltinESMExports()
    try{begin(dir,vault,{action:'set_bundle',target:'later'})}catch(err){if(err.code==='ENOSPC')process.exit(80)}
  `,80)
  assert.equal(read(f.journal),before)
  f.undo()
  assert.deepEqual(f.names(),['base'])
})

for(const when of ['before','after']){
  test('power cut '+when+' removing a newly created patch preserves the correct direction',t=>{
    const f=lab(t)
    const tx=f.start('demo',false,'set_plugin')
    const content='- id: demo\n  disabled: true\n'
    writeFileSync(f.patch,content)
    storage.finish(tx)
    f.isolated([
      'const unlink=fs.unlinkSync',
      'fs.unlinkSync=file=>{',
      '  if(file!==patch)return unlink(file)',
      when==='after'?'  unlink(file)':'',
      '  process.exit(84)',
      '}',
      'syncBuiltinESMExports()',
      'restore(dir,vault,status(dir,vault).items[0].id)'
    ].join('\n'),84)
    assert.equal(f.top().ready,true)
    assert.equal(f.top().action,when==='after'?'restore':'set_plugin')
    assert.equal(existsSync(f.patch),when==='before')
    f.undo()
    assert.equal(existsSync(f.patch),when==='after')
    if(when==='after')assert.equal(read(f.patch),content)
  })
}

test('a full disk after committing the restore does not reverse it or lose the inverse',t=>{
  const f=lab(t)
  f.enable()
  f.isolated([
    'const rename=fs.renameSync',
    'let writes=0',
    'fs.renameSync=(a,b)=>{',
    ' if(b===journal && ++writes===2)throw Object.assign(new Error("full"),{code:"ENOSPC"})',
    ' return rename(a,b)',
    '}',
    'syncBuiltinESMExports()',
    'restore(dir,vault,status(dir,vault).items[0].id)',
    'if(writes!==2)process.exit(49)'
  ].join('\n'))
  assert.deepEqual(f.names(),['base'])
  assert.equal(f.top().action,'restore')
  f.undo()
  assert.deepEqual(f.names(),['base','new'])
})

test('a failed profile rename keeps the same undo, with no temporary files',t=>{
  const f=lab(t)
  const id=f.enable()
  f.isolated([
    'const rename=fs.renameSync',
    'fs.renameSync=(a,b)=>{',
    ' if(b===manifest)throw Object.assign(new Error("in use"),{code:"EPERM"})',
    ' return rename(a,b)',
    '}',
    'syncBuiltinESMExports()',
    'try{restore(dir,vault,status(dir,vault).items[0].id)}catch(e){if(e.code==="EPERM")process.exit(88)}'
  ].join('\n'),88)
  assert.equal(f.top().id,id)
  assert.deepEqual(f.names(),['base','new'])
  assert.deepEqual(readdirSync(f.dir),['package.json'])
  f.undo()
  assert.deepEqual(f.names(),['base'])
})
