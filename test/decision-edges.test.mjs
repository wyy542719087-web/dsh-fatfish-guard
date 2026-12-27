import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { harness } from './lab.mjs'

const remove=()=>({action:'remove_bundle',target:'demo'})
const build=()=>({action:'install_bundle',target:'demo@1.0.0',approvedBuilds:['compile','@local/helper']})
const exception=()=>({action:'set_version_exemption',target:'demo@1.0.0',enabled:true,acceptRisk:true,runtimeVersion:'0.3.0-rc.4'})

test('the card separates one invocation from the persistent script permission',async t=>{
  const f=harness(t)
  await f.run(build())
  assert.match(f.card.question+f.card.detail,/长期|持续|后续安装|以后安装|持久/)
  assert.match(f.card.detail,/compile/)
  assert.match(f.card.detail,/@local\/helper/)
  assert.doesNotMatch(f.card.intent.approve,/仅允许这一次/)
  assert.equal(f.counts.native,1)
})

test('authorization is bound to the exact package argument',async t=>{
  const request=remove()
  const f=harness(t,{ask(req,a){request.target='changed';return {answers:[a]}}})
  await assert.rejects(f.run(request))
  assert.equal(f.counts.native,0)
})

test('authorization is bound to the exact list of requested builds',async t=>{
  const request=build()
  const f=harness(t,{ask(req,a){request.approvedBuilds.push('changed');return {answers:[a]}}})
  await assert.rejects(f.run(request))
  assert.equal(f.counts.native,0)
})

for(const [file,action] of [['compatibility.json',exception],['pnpm-workspace.yaml',build],['../../cordis.patch.yml',remove]]){
  test('authorization expires when '+file+' changes',async t=>{
    const f=harness(t,{ask(req,a,context){
      writeFileSync(join(context.dir,file),'[]\n')
      return {answers:[a]}
    }})
    await assert.rejects(f.run(action()))
    assert.equal(f.counts.native,0)
  })
}

test('a changed local package manifest expires a pending script consent',async t=>{
  let file
  const f=harness(t,{ask(req,a){
    writeFileSync(file,JSON.stringify({name:'changed',version:'1.0.1'}))
    return {answers:[a]}
  }})
  const target=join(f.root,'测试插件')
  mkdirSync(target)
  file=join(target,'package.json')
  writeFileSync(file,JSON.stringify({name:'demo',version:'1.0.0'}))
  await assert.rejects(f.run({...build(),target}))
  assert.equal(f.counts.native,0)
})

for (const [reason,make] of Object.entries({
  'non-array selections':a=>[ {id:a.id,selected:{0:a.selected[0],length:1}} ],
  'non-array answers':a=>({0:a,length:1}),
  'an extra custom answer':a=>[{...a,custom:'yes'}],
  'two answers':a=>[a,a],
  'contradictory selections':a=>[{id:a.id,selected:[a.selected[0],'取消操作']}],
  'an empty form':()=>[],
})){
  test('a malformed UI result is never a yes: '+reason,async t=>{
    const f=harness(t,{ask(req,a){return {answers:make(a)}}})
    await assert.rejects(f.run(remove()))
    assert.equal(f.counts.native,0)
  })
}

for (const [name,args] of Object.entries({
  'missing runtime':{...exception(),runtimeVersion:undefined},
  'no risk acknowledgement':{...exception(),acceptRisk:false},
  'empty build name':{...build(),approvedBuilds:['']},
  'ambiguous deployment spec':{...build(),target:'https://invalid.invalid/private.tgz'},
  'non-array builds':{...build(),approvedBuilds:'abc'},
  'invisible target':{...remove(),target:'demo\u2066other'},
  'line in confirmation target':{...remove(),target:'demo\u2028other'},
  'non-boolean switch':{action:'set_plugin',target:'tools',enabled:'false'},
})){
  test('reject '+name+' before paid explanation or dispatch',async t=>{
    const f=harness(t)
    await assert.rejects(f.run(args))
    assert.deepEqual(f.counts,{native:0,ask:0,model:0})
  })
}

for(const where of ['model','UI']){
  test('abort releases the operation when '+where+' ignores cancellation',async t=>{
    const forever=new Promise(()=>{})
    const f=harness(t,where==='model'?{async *stream(){await forever}}:{ask:()=>forever})
    const p=f.run(remove()).then(()=>'allowed',()=>'stopped')
    await delay(5)
    f.controller.abort()
    const result=await Promise.race([p,delay(250,'hung')])
    assert.equal(result,'stopped')
    assert.equal(f.counts.native,0)
    const second={action:'set_bundle',target:'next',enabled:true}
    await f.run(second,undefined,{signal:new AbortController().signal})
    assert.equal(f.counts.native,1)
  })
}

test('the host cannot appear offline after the Guardian plugin unloads',async t=>{
  const f=harness(t)
  f.enable()
  f.cleanup()
  const res=f.rescue()
  assert.match(res.text,/运行|退出后/)
  assert.deepEqual(f.names(),['base','new'])
})

test('a deleted rescue copy cannot silently leave a seemingly protected activation',async t=>{
  const f=harness(t)
  const copy=join(f.vault,'storage.mjs')
  rmSync(copy)
  const report=await f.info()
  assert.ok(existsSync(copy)||/未就绪|未准备|不完整|不可用/.test(report),report)
  let rejected=false
  try {await f.run({action:'set_bundle',target:'new',enabled:true},()=>f.write(['base','new']))}
  catch {rejected=true}
  assert.ok(existsSync(copy)||(rejected && f.counts.native===0))
  if(existsSync(copy))assert.match(readFileSync(copy,'utf8'),/function restore/)
})

test('an unverified multi-edit cannot masquerade as a protected success',async t=>{
  const f=harness(t)
  await assert.rejects(f.run({action:'set_bundle',target:'new',enabled:true},
    ()=>f.write(['base','new','second'])),/已生效|已执行|未能|可能已|不能撤销/)
  assert.equal(f.counts.native,1)
  assert.equal(f.top().ready,false)
})

test('only the fixed alternative is offered with a persistent script permission',async t=>{
  const f=harness(t,{async *stream(req){
    assert.equal(req.reasoningEffort,'off')
    const body={impactEn:'Features that use it may stop working.',impact:'授权后脚本可能持续运行'}
    yield {type:'block-end',block:{type:'text',text:JSON.stringify(body)}}
    yield {type:'finish',reason:{kind:'stop'}}
  }})
  const original={provider:'deepseek-official',model:'deepseek-v4-pro',reasoningEffort:'high'}
  f.agent.session.requestHeader=()=>({config:original})
  await f.run(build())
  assert.equal(original.reasoningEffort,'high')
  assert.match(f.card.detail,/先取消安装/)
  assert.doesNotMatch(f.card.detail,/临时授权|自动失效/)
})

test('a third-party route keeps its own reasoning policy and bilingual answers work',async t=>{
  const f=harness(t,{async *stream(req){
    assert.equal(req.reasoningEffort,undefined)
    const body={impactEn:'Features that use it may stop working.',impact:'插件相关功能可能不能继续使用'}
    yield {type:'block-end',block:{type:'text',text:JSON.stringify(body)}}
    yield {type:'finish',reason:{kind:'stop'}}
  }})
  await f.run(remove())
  assert.match(f.card.detail,/先取消卸载/)
})

test('ambiguous package identities stop before explanations and dispatch',async t=>{
  const f=harness(t)
  for(const target of ['.','..','@scope/.','-option','target@npm:alias','target@@other','x'.repeat(215)]){
    await assert.rejects(f.run({...build(),target}),undefined,target)
  }
  assert.deepEqual(f.counts,{model:0,ask:0,native:0})
})

test('known package names containing a tilde still result in an undo record',async t=>{
  const f=harness(t)
  await f.run({action:'install_bundle',target:'@example/task~board@1.2.0'},()=>f.write(['base','@example/task~board']))
  assert.equal(f.top().ready,true)
  f.undo()
  assert.deepEqual(f.names(),['base'])
})

test('a lone fenced JSON response is accepted but extra text never is',async t=>{
  const body=JSON.stringify({impactEn:'Features that use it may stop working.',impact:'已打开的功能可能停止'})
  const block='\x60\x60\x60json\n'+body+'\n\x60\x60\x60'
  let output=block
  const f=harness(t,{async *stream(){
    yield {type:'block-end',block:{type:'text',text:output}}
    yield {type:'finish',reason:{kind:'stop'}}
  }})
  await f.run(remove())
  output=block+'\n其他内容'
  await assert.rejects(f.run(remove()))
  assert.equal(f.counts.native,1)
})

test('apparent consent without a human-readable explanation is refused',async t=>{
  const f=harness(t,{async *stream(){
    yield {type:'block-end',block:{type:'text',text:JSON.stringify({impactEn:'Features that use it may stop working.',impact:'00000000'})}}
    yield {type:'finish',reason:{kind:'stop'}}
  }})
  await assert.rejects(f.run(remove()))
  assert.equal(f.counts.native+f.counts.ask,0)
})

test('a model explanation cannot decide that script consent is temporary',async t=>{
  const f=harness(t,{async *stream(){
    yield {type:'block-end',block:{type:'text',text:JSON.stringify({impactEn:'Features that use it may stop working.',impact:'该授权仅本次有效，装完自动失效'})}}
    yield {type:'finish',reason:{kind:'stop'}}
  }})
  await assert.rejects(f.run(build()))
  assert.equal(f.counts.native+f.counts.ask,0)
})
