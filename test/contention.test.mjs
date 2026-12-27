import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { lab, moduleURL, storage } from './lab.mjs'

async function race(t,f,operation,id='none') {
  const program = [
    'import { begin,finish,restore } from '+JSON.stringify(moduleURL('storage')),
    'import {writeFileSync} from "node:fs"',
    'const [op,dir,vault,manifest,id]=process.argv.slice(1)',
    'let tx',
    'process.on("message",m=>{',
    ' if(m==="ready"){',
    '   try{',
    '     if(op==="begin")tx=begin(dir,vault,{target:"added",action:"set_bundle",enabled:true})',
    '     else restore(dir,vault,id)',
    '     process.send("winner")',
    '   }catch(e){ process.send("stopped") }',
    ' }else{',
    '   if(tx){writeFileSync(manifest,JSON.stringify({dsh:{profile:{bundles:["base","added"]}}}));finish(tx)}',
    '   process.disconnect()',
    ' }',
    '})',
    'process.send("ready")'
  ].join('\n')
  const workers=Array.from({length:6},()=>{
    const child=spawn(process.execPath,['--input-type=module','-e',program,operation,f.dir,f.vault,f.manifest,id],
      {cwd:f.root,windowsHide:true,stdio:['ignore','ignore','inherit','ipc'],timeout:12000})
    return {child,start:once(child,'message'),closed:once(child,'close')}
  })
  const exit=async()=>{
    workers.forEach(({child})=>{ if(child.connected) child.send('complete') })
    for(const {closed} of workers)assert.equal((await closed)[0],0)
  }
  try {
    await Promise.all(workers.map(w=>w.start))
    const results=await Promise.all(workers.map(({child})=>{
      const result=once(child,'message')
      child.send('ready')
      return result
    }))
    assert.equal(results.filter(([x])=>x==='winner').length,1)
    if(operation==='begin') {
      assert.equal(f.top().ready,false)
      assert.throws(()=>f.start('third'))
    }
  } finally {await exit()}
  assert.equal(existsSync(f.manifest+'.lock'),false)
  assert.deepEqual(readdirSync(join(f.vault,'history')),['state.json'])
}

test('six separate hosts contend for one change, then for one undo',{timeout:25000},async t=>{
  const f=lab(t)
  await race(t,f,'begin')
  assert.deepEqual(f.names(),['base','added'])
  assert.equal(f.items().length,1)
  assert.equal(f.top().ready,true)
  // Include a native stale lock on the second race.
  f.isolated("fs.writeFileSync(manifest+'.lock',process.pid+'\\n')")
  await race(t,f,'undo',f.top().id)
  assert.deepEqual(f.names(),['base'])
  assert.equal(f.top().action,'restore')
  assert.equal(f.items().length,2)
  assert.deepEqual(readdirSync(f.dir),['package.json'])
})

test('last-moment host start aborts after inverse intent and preserves a clean retry',t=>{
  const f=lab(t)
  const id=f.enable()
  let checks=0
  assert.throws(()=>storage.restore(f.dir,f.vault,id,()=>{
    if(++checks===2) throw new Error('host just started')
  }),/host just started/)
  assert.equal(checks,2)
  assert.equal(f.top().id,id)
  assert.equal(f.top().ready,true)
  f.undo(id)
  assert.deepEqual(f.names(),['base'])
})

test('a change under the manifest lock immediately before commit stays intact',t=>{
  const f=lab(t)
  f.enable()
  f.isolated([
    'const rename=fs.renameSync',
    'let edit=true',
    'fs.renameSync=(a,b)=>{const value=rename(a,b);if(b===journal && edit){',
    '  edit=false;fs.writeFileSync(patch,"# later change\\n")',
    '}return value}',
    'syncBuiltinESMExports()',
    'try{restore(dir,vault,status(dir,vault).items[0].id)}catch{process.exit(32)}'
  ].join('\n'),32)
  assert.deepEqual(f.names(),['base','new'])
  assert.equal(f.top().ready,false)
  assert.ok(existsSync(f.patch))
})

test('simultaneous independent profiles keep separate state',t=>{
  const a=lab(t), b=lab(t)
  const one=a.start('one'),two=b.start('two')
  a.write(['base','one'])
  b.write(['base','two'])
  storage.finish(two)
  storage.finish(one)
  assert.throws(()=>storage.restore(a.dir,b.vault,two.id))
  assert.throws(()=>storage.restore(b.dir,a.vault,one.id))
  a.undo()
  assert.deepEqual(a.names(),['base'])
  assert.deepEqual(b.names(),['base','two'])
  b.undo()
  assert.deepEqual(b.names(),['base'])
})

for(const late of ['manifest','patch','lock']){
  test('stop if '+late+' changed while flushing the replacement to disk',t=>{
    const f=lab(t)
    f.enable()
    const edit={
      manifest:'fs.writeFileSync(manifest,JSON.stringify({dsh:{profile:{bundles:["external"]}}}))',
      patch:'fs.writeFileSync(patch,"# external")',
      lock:'fs.writeFileSync(manifest+".lock","other owner")'
    }[late]
    f.isolated([
      'const flush=fs.fsyncSync',
      'let synced=0',
      'fs.fsyncSync=(fd)=>{flush(fd);if(++synced===2){'+edit+'}}',
      'syncBuiltinESMExports()',
      'try{restore(dir,vault,status(dir,vault).items[0].id)}catch{process.exit(33)}'
    ].join('\n'),33)
    if(late==='lock')assert.equal(readFileSync(f.manifest+'.lock','utf8'),'other owner')
    if(late==='patch')assert.equal(readFileSync(f.patch,'utf8'),'# external')
    assert.deepEqual(f.names(),late==='manifest'?['external']:['base','new'])
  })
}
