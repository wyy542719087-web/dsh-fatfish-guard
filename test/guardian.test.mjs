import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { attach } from '../index.mjs'
import { classify } from '../decision.mjs'

process.env.DSH_GUARDIAN_LANG='zh'
const ok = JSON.stringify({ impactEn:'Features that use it may stop working.', impact:'依赖此插件的功能可能失效，重新安装也未必恢复数据' })
function setup(t, opts = {}) {
  const root = mkdtempSync(join(tmpdir(),'dsh-guardian-test-'))
  const dir = join(root, 'profiles','web'), vault = join(root, 'vault')
  mkdirSync(dir, {recursive:true})
  const manifest = join(dir,'package.json')
  function change(names) {
    writeFileSync(manifest, JSON.stringify({name:'dsh-profile-web', dsh:{profile:{bundles:names}}}))
  }
  change(['original'])
  writeFileSync(join(dir,'cordis.patch.yml'),'[]\n')
  const f = { model:0, question:0, touched:0, change, dir, vault, manifest }
  const agent = {session:{id:'test-id',requestHeader:()=>({config:{provider:'example',model:'dummy'}})}}
  if(opts.delegated) agent.session.header={origin:'subagent'}
  const controller = new AbortController()
  const ctx = {
    on(event,callback) { if(event==='tools/execute') f.wrap=callback },
    tools:{register(tool){f.tool=tool}},
    effect(fn) { f.cleanup=fn() },
    get(name){return this[name]},
    profileContext:{dir,home:root,name:'web'},
    llm:{async *stream(input){
      f.model++
      f.input=input
      yield {type:'block-end',block:{type:'reasoning',text:'private'}}
      yield {type:'block-end',block:{type:'text',text:opts.modelText??ok}}
      yield {type:'finish',reason:{kind:opts.stop??'stop'}}
    }},
    userQuestions:{async ask(req){
      f.question++
      f.req=req
      if(opts.timeout) throw new Error('ASK_TIMED_OUT')
      if(opts.abort) controller.abort()
      if(opts.changeDuringReview) change(['different'])
      const q=req.questions[0]
      return {answers:[{id:opts.replay?'old-id':q.id,selected:opts.allow?[q.intent.approve]:[q.intent.reject]}]}
    }}
  }
  if(opts.noAnswerer) delete ctx.userQuestions
  attach(ctx,vault)
  f.run=(args, body, name='plugin_manager')=> f.wrap({
    name, arguments:args, agent, callId:'call', signal:controller.signal
  },async()=>{ f.touched++; return body ? body() : 'native-result' })
  f.info=()=>f.tool.execute({})
  t.after(()=>{f.cleanup?.();rmSync(root,{recursive:true,force:true})})
  return f
}
test('reads and unrelated tools pass through without model, storage or prompts',async t=>{
  const f=setup(t)
  assert.equal(await f.run({action:'list_plugins'}),'native-result')
  await f.run({action:'remove_bundle'},null,'unrelated')
  assert.equal(f.model+f.question,0)
  assert.match(await f.info(),/0 份/)
})
test('a normal enable keeps the original result and durable recovery metadata',async t=>{
  const f=setup(t)
  const expected={value:'ok'}
  assert.equal(await f.run({action:'set_bundle',target:'alpha',enabled:true},()=>{
    f.change(['original','alpha'])
    return expected
  }),expected)
  assert.equal(f.model+f.question,0)
  const info=await f.info()
  assert.match(info,/1 份/)
  assert.match(info,/alpha/)
  assert.match(info,/紧急救援/)
})
test('native denial and throws do not fabricate successful changes',async t=>{
  const f=setup(t)
  await assert.rejects(f.run({action:'set_bundle',target:'alpha',enabled:true},()=>{throw new Error('native refused')}),/native refused/)
  assert.match(await f.info(),/0 份/)
})
test('blacklist specifically covers destructive manager actions',()=>{
  assert.ok(classify({action:'set_plugin',target:'include:tools',enabled:false}))
  for(const a of [{action:'remove_bundle'},{action:'set_version_exemption',enabled:true},
    {action:'install_bundle',approvedBuilds:['pkg']},{action:'set_plugin',target:'tools',enabled:false},
    {action:'set_bundle',target:'@local/dsh-guardian',enabled:false}]) assert.ok(classify(a))
  assert.ok(!classify({action:'set_bundle',target:'demo',enabled:false}))
  assert.ok(!classify({action:'set_version_exemption',enabled:false}))
})
const high={action:'remove_bundle',target:'alpha'}
for(const [caseName, opts] of Object.entries({
  decline:{}, timeout:{timeout:true}, abort:{allow:true,abort:true},
  noUI:{noAnswerer:true}, invalidText:{modelText:'Allowed!'}, incomplete:{stop:'length'},
  stale:{allow:true,changeDuringReview:true},replay:{allow:true,replay:true},
  delegated:{allow:true,delegated:true}
})) test('no native dispatch on '+caseName,async t=>{
  const f=setup(t,opts)
  await assert.rejects(f.run(high))
  assert.equal(f.touched,0)
})
test('only this invocation proceeds, model sees no target or raw history',async t=>{
  const f=setup(t,{allow:true})
  await f.run(high)
  await f.run(high)
  assert.equal(f.touched,2)
  assert.equal(f.question,2)
  assert.equal(f.model,2)
  assert.doesNotMatch(JSON.stringify(f.input.messages),/alpha/)
  assert.match(JSON.stringify(f.req.questions),/alpha/)
  assert.doesNotMatch(JSON.stringify(f.req.questions),/private/)
  assert.equal(f.req.questions[0].intent.kind,'approval')
})
test('overlap cannot nest a second snapshot',async t=>{
  const f=setup(t)
  const action={action:'set_bundle',target:'one',enabled:true}
  await f.run(action,async()=>{await assert.rejects(f.run(action)); f.change(['original','one'])})
  assert.equal(f.touched,1)
  assert.equal(JSON.parse(readFileSync(f.manifest)).dsh.profile.bundles.length,2)
})

test('a local install records the exact name and not its source path',async t=>{
  const f=setup(t)
  const path=join(f.dir,'测试插件 private-path')
  mkdirSync(path)
  writeFileSync(join(path,'package.json'),JSON.stringify({name:'@local/clock'}))
  await f.run({action:'install_bundle',target:path},()=>f.change(['original','@local/clock']))
  assert.match(await f.info(),/@local\/clock/)
  assert.doesNotMatch(readFileSync(join(f.vault,'history','state.json'),'utf8'),/private-path/)
})

test('an unverifiable install cannot silently skip the snapshot',async t=>{
  const f=setup(t)
  await assert.rejects(f.run({action:'install_bundle',target:'https://example.org/incoming.tgz'}),/无法确认/)
  assert.equal(f.touched,0)
})

test('native permission is still enforced after an explicit yes',async t=>{
  const f=setup(t,{allow:true})
  await assert.rejects(f.run(high,()=>{ throw new Error('original permission denied') }),/original permission denied/)
  assert.equal(f.question,1)
})

test('unavailable storage does not stop unrelated tools or silently allow unprotected activation',async t=>{
  const f=setup(t)
  const journal=join(f.vault,'history')
  mkdirSync(journal,{recursive:true})
  writeFileSync(join(journal,'state.json'),'bad')
  await assert.rejects(f.run({action:'set_bundle',target:'demo',enabled:true}),/未执行/)
  assert.equal(f.touched,0)
  assert.equal(await f.run({},undefined,'other_tool'),'native-result')
})
