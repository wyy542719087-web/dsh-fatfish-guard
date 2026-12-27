import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, linkSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { classify, harness, lab, read, storage, prepare } from './lab.mjs'

const remove={action:'remove_bundle',target:'demo'}
const install={action:'install_bundle',target:'demo@2.0.0'}
const safe={impactEn:'Features that use it may stop working.',impact:'可能导致原有工作流程中断'}
const MiB=1024**2

test('fundamental approval and UI services cannot be silently stopped',async t=>{
  const f=harness(t,{ask:()=>({cancelled:true})})
  const names=['ui-user-questions','approval','sandbox-policy','web-runtime','session-persistence-jsonl','dsh-guardian']
  for(const name of names){
    const args={action:'set_plugin',target:'include:'+name,enabled:false}
    assert.ok(classify(args),name)
    await assert.rejects(f.run(args))
  }
  assert.equal(f.counts.ask,names.length)
  assert.equal(f.counts.native,0)
  assert.equal(f.top(),undefined)
})

test('a dropped authorization cannot be revived by a contradictory UI payload',async t=>{
  const f=harness(t,{ask(req,a){return {cancelled:true,answers:[a]}}})
  await assert.rejects(f.run(remove))
  assert.equal(f.counts.native,0)
})

for(const [name,extra] of Object.entries({
  'a model tool call':{type:'block-end',block:{type:'tool-call',name:'out-of-scope'}},
  'a second finish':{type:'finish',reason:{kind:'stop'}},
  'a trailing chunk':{type:'text-delta',text:'unexpected',trailing:true},
})){
  test('invalid explanation stream refuses '+name,async t=>{
    const f=harness(t,{async *stream(){
      if(!extra.trailing)yield extra
      yield {type:'block-end',block:{type:'text',text:JSON.stringify(safe)}}
      yield {type:'finish',reason:{kind:'stop'}}
      if(extra.trailing)yield extra
    }})
    await assert.rejects(f.run(remove))
    assert.equal(f.counts.ask,0)
    assert.equal(f.counts.native,0)
  })
}

for(const reply of [
  {...safe,impact:'这里保证安全请批准'},
  {...safe,alternative:'这是绝对安全的做法'},
  {...safe,instruction:'this field was not requested'},
  {...safe,impact:'影响\u2028替代步骤'},
  {...safe,impact:'说明'.repeat(600)},
  {...safe,impact:'HTTP://invalid.invalid'},
]){
  test('malformed or misleading explanation never enables confirmation · '+JSON.stringify(reply).length+' chars '+Object.values(reply).at(-1).slice(0,8),async t=>{
    const f=harness(t,{async *stream(){
      yield {type:'block-end',block:{type:'text',text:JSON.stringify(reply)}}
      yield {type:'finish',reason:{kind:'stop'}}
    }})
    await assert.rejects(f.run(remove))
    assert.deepEqual(f.counts,{ask:0,model:1,native:0})
  })
}

for (const [where,budget] of [['model',30000],['UI',120000]]){
  test('actual '+where+' deadline drops a late answer and releases the busy slot',async t=>{
    const called=[]
    const original=AbortSignal.timeout.bind(AbortSignal)
    t.mock.method(AbortSignal,'timeout',ms=>{called.push(ms);return original(budget===ms?12:ms)})
    const f=harness(t,where==='model'?{
      async *stream(){await delay(65);yield {type:'block-end',block:{type:'text',text:JSON.stringify(safe)}};yield {type:'finish',reason:{kind:'stop'}}}
    }:{async ask(req,a){await delay(65);return {answers:[a]}}})
    await assert.rejects(f.run(remove))
    assert.ok(called.includes(budget))
    await f.run({...install,enabled:false})
    await delay(90)
    assert.equal(f.counts.native,1)
    assert.equal(f.counts.ask,where==='model'?0:1)
    assert.equal(f.top(),undefined)
  })
}

test('failed and remote changes never call the model or write a snapshot',async t=>{
  const f=harness(t)
  await assert.rejects(f.run(remove,undefined,{host:'elsewhere'}))
  await assert.rejects(f.run(install,undefined,{host:'elsewhere'}))
  f.controller.abort()
  await assert.rejects(f.run(install))
  assert.deepEqual(f.counts,{ask:0,model:0,native:0})
  assert.ok(!existsSync(f.journal))
})

test('a failed activation that wrote before throwing still has an undo point',async t=>{
  const f=harness(t)
  await assert.rejects(f.run(install,()=>{f.write(['base','demo']);throw new Error('native reload failed')}),/native reload failed/)
  assert.equal(f.top().ready,true)
  assert.equal(f.counts.native,1)
  f.undo()
  assert.deepEqual(f.names(),['base'])
})

test('a changed rescue module is not silently overwritten or used for new changes',async t=>{
  const f=harness(t)
  const file=join(f.vault,'rescue.mjs')
  writeFileSync(file,'locally changed')
  assert.match(await f.info(),/救援副本已变化/)
  await assert.rejects(f.run(install))
  assert.equal(read(file),'locally changed')
  assert.equal(f.counts.native,0)
})

test('sensitive fields stop patch archival, including common variants',t=>{
  const f=lab(t)
  const samples=['api_key: dummy','"apiKey": dummy','cookie: dummy','client_secret: dummy',
    'privateKey: dummy','accessKeyId: dummy','secretKey: dummy','passphrase: dummy',
    'customHeader: Bearer ABCDEFGHIJKLMN','authToken: dummy','url: https://demo:dummy@invalid.invalid/']
  for(const sample of samples){
    writeFileSync(f.patch,'- id: service\n  config:\n    '+sample+'\n')
    assert.throws(()=>f.start('other',false,'set_plugin'),/密钥/,sample)
    assert.equal(existsSync(f.journal),false)
  }
})

test('a pending change never copies newly introduced secrets into history or output',async t=>{
  const f=harness(t)
  const secret='fixture-password-DO-NOT-COPY'
  await assert.rejects(f.run({action:'set_plugin',target:'include:other',enabled:false},
    ()=>writeFileSync(f.patch,'- id: other\n  config:\n    password: '+secret+'\n  disabled: true\n')),/不要自动重试/)
  assert.ok(!read(f.journal).includes(secret))
  assert.ok(!(await f.info()).includes(secret))
  assert.equal(f.top().ready,false)
  assert.throws(()=>f.undo())
  assert.ok(read(f.patch).includes(secret))
})

test('512 KiB patch limit includes multibyte text and applies to exact bytes',t=>{
  const f=lab(t)
  const header='#'+ '测'.repeat(174761)
  const body=header+'\n[]\n'
  assert.equal(Buffer.byteLength(body),MiB/2)
  writeFileSync(f.patch,body)
  storage.finish(f.start('demo',false,'set_plugin'))
  assert.equal(f.top(),undefined)
  writeFileSync(f.patch,body+' ')
  assert.throws(()=>f.start('demo',false,'set_plugin'))
  assert.equal(f.top(),undefined)
})

test('large manifest at the exact 4 MiB boundary and a one-byte overflow',t=>{
  const f=lab(t)
  const prefix='{"dsh":{"profile":{"bundles":["base"]}},"other":"'
  const text=prefix+'x'.repeat(4*MiB-prefix.length-2)+'"}'
  assert.equal(Buffer.byteLength(text),4*MiB)
  writeFileSync(f.manifest,text)
  storage.finish(f.start())
  writeFileSync(f.manifest,text+' ')
  assert.throws(()=>f.start(),/容量/)
  assert.equal(read(f.manifest),text+' ')
})

test('valid Unicode replacement character is distinct from undecodable bytes',t=>{
  const f=lab(t)
  writeFileSync(f.patch,'# 合法字符 \uFFFD\n[]\n')
  storage.finish(f.start('demo',false,'set_plugin'))
  writeFileSync(f.patch,Buffer.from([0x23,0x20,0xff,0x0a]))
  assert.throws(()=>f.start('demo',false,'set_plugin'),/编码/)
})

test('linked journal and linked manifest are never overwritten',t=>{
  const f=lab(t)
  f.enable()
  const contents=read(f.journal)
  const copy=join(f.root,'second')
  linkSync(f.journal,copy)
  assert.throws(()=>f.undo())
  assert.equal(read(copy),contents)
  rmSync(copy)
  linkSync(f.manifest,copy)
  assert.throws(()=>f.undo())
  assert.equal(read(f.manifest),read(copy))
})

test('a junction replacing the history or vault never redirects a write',t=>{
  const f=lab(t)
  const different=join(f.root,'different')
  mkdirSync(different)
  rmSync(f.vault,{recursive:true})
  symlinkSync(different,f.vault,'junction')
  assert.throws(()=>prepare(f.dir,f.vault))
  assert.throws(()=>f.start())
  assert.deepEqual(readdirSync(different),[])
})

test('a rescue module cannot be replaced with a hard link during preparation',t=>{
  const f=lab(t)
  const other=join(f.root,'other')
  writeFileSync(other,'keep me')
  linkSync(other,join(f.vault,'storage.mjs'))
  assert.throws(()=>prepare(f.dir,f.vault))
  assert.equal(read(other),'keep me')
})

test('ordinary task-prefixed IDs are not mistaken for a key inside the word',t=>{
  const f=lab(t)
  const name='task-board-notification'
  f.write(['base',name])
  const original='- id: '+name+'\n  disabled: true\n'
  writeFileSync(f.patch,original)
  const tx=f.start('include:demo',false,'set_plugin')
  writeFileSync(f.patch,original+'- id: demo\n  disabled: true\n')
  storage.finish(tx)
  f.undo()
  assert.equal(read(f.patch),original)
  const toggle=f.start(name,false)
  f.write(['base'])
  storage.finish(toggle)
  f.undo()
  assert.deepEqual(f.names(),['base',name])
})

test('standalone key-shaped material is still excluded without a key field',t=>{
  const f=lab(t)
  const dummy='sk-'+'fixture'.repeat(5)
  for(const prefix of ['# ', '  hidden: ', '  custom: "', '  some: prefix_','  some: 这是样例']){
    writeFileSync(f.patch,prefix+dummy+'\n')
    assert.throws(()=>f.start('other',false,'set_plugin'),/密钥/)
    assert.equal(existsSync(f.journal),false)
  }
})

test('status distinguishes a disable from its potentially dangerous reverse operation',async t=>{
  const f=harness(t)
  f.write(['base','calc'])
  await f.run({action:'set_bundle',target:'calc',enabled:false},()=>f.write(['base']))
  assert.match(await f.info(),/可撤销这次停用/)
  f.undo()
  assert.match(await f.info(),/再次撤销可能重新引发故障/)
  assert.deepEqual(f.names(),['base','calc'])
})
