import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFileSync} from 'node:fs'
import {harness, moduleURL, src, read} from './lab.mjs'
const {language,notice}=await import(moduleURL('messages'))
function english(t) {
  const old=process.env.DSH_GUARDIAN_LANG
  process.env.DSH_GUARDIAN_LANG='en'
  t.after(()=>{process.env.DSH_GUARDIAN_LANG=old})
}

test('localized metadata selects matching help and preserves package identity',()=>{
  const pkg=JSON.parse(read(join(src,'package.json')))
  assert.equal(pkg.name,'@local/dsh-guardian')
  assert.equal(pkg.license,'MIT')
  assert.equal(pkg.author,'Neil')
  for(const lang of ['zh','en']){
    const {meta}=JSON.parse(read(join(src,'locale',lang+'.json')))
    assert.equal(meta.title,lang==='zh'?'肥鱼魔王护':'Fatfish Guard')
    assert.match(meta.description,/DeepSeek Harness/)
    assert.match(meta.description,/plugin_manager/)
    assert.ok(read(join(src,meta.detail)).includes(meta.title))
  }
})
test('status in both languages identifies the loaded version without adding a record',async t=>{
  const f=harness(t)
  const version=JSON.parse(read(join(src,'package.json'))).version
  for(const language of ['zh','en']){
    const result=await f.tool.execute({language})
    assert.ok(result.startsWith((language==='zh'?'肥鱼魔王护':'Fatfish Guard')+' v'+version+' · '))
    assert.deepEqual(f.items(),[])
  }
})
test('the status tool points users at the friendly rescue app without a shell', async t=>{
  const f=harness(t)
  const a=await f.tool.execute({language:'zh'}), b=await f.tool.execute({language:'en'})
  assert.match(a,/肥鱼魔王护/)
  assert.match(b,/Fatfish Guard/)
  assert.doesNotMatch(b,/\p{Script=Han}/u)
  if(process.platform==='win32'){
    assert.match(a,/DSH 打不开？点我/)
    assert.match(b,/DSH won’t open – Click me/)
    assert.doesNotMatch(a+b,/\.cmd/i)
  }
  assert.deepEqual(f.counts,{ask:0,model:0,native:0})
})
test('English fallback explains a lasting permission in both card languages',async t=>{
  english(t)
  const f=harness(t,{ask(req,answer){return {answers:[{...answer,selected:['Cancel']}]}}})
  await assert.rejects(f.run({action:'install_bundle',target:'paper@1',approvedBuilds:['build-helper']}),/You did not approve/)
  const {intent,options}=f.card
  assert.match(intent.display.question.en,/lasting permission/)
  assert.match(intent.display.question.zh,/持久授权/)
  assert.equal(options[0].label,'Cancel')
  assert.equal(intent.approve,intent.display.approve.en)
  assert.match(intent.display.detail.zh,/可能后果/)
  assert.match(intent.display.detail.en,/What could happen/)
  assert.doesNotMatch(f.card.detail,/\p{Script=Han}/u)
  assert.equal(f.counts.native,0)
})
test('translated labels cannot silently approve a different option',async t=>{
  const f=harness(t,{ask(req,answer){
    return {answers:[{...answer,selected:[req.questions[0].intent.display.approve.en]}]}
  }})
  await assert.rejects(f.run({action:'remove_bundle',target:'paper'}),/未获本次/)
  assert.equal(f.counts.native,0)
})
test('English status and offline rescue protect later edits',async t=>{
  english(t)
  const f=harness(t)
  f.enable('paper')
  writeFileSync(f.manifest,read(f.manifest)+' ')
  const result=await f.tool.execute()
  assert.doesNotMatch(result,/\p{Script=Han}/u)
  assert.match(result,/change|edit/i)
  const {text}=f.rescue()
  assert.doesNotMatch(text,/\p{Script=Han}/u)
  assert.deepEqual(f.names(),['base','paper'])
})
test('language matching and redaction do not expose OS details',()=>{
  for(const locale of ['zh_CN','zh-Hans','zh'])assert.equal(language(locale),'zh')
  for(const locale of ['en-US','es','zho'])assert.equal(language(locale),'en')
  for(const lang of ['zh','en'])assert.doesNotMatch(notice(new Error('sensitive filename'),lang),/sensitive/)
})
for(const [label,edit] of [
  ['missing English explanation',r=>delete r.impactEn],
  ['wrong language',r=>r.impactEn=r.impact],
  ['invented product name',r=>r.impactEn='The escort could stop.'],
  ['missing action',r=>r.impactEn='The specific action is not provided.'],
  ['comment on wording',r=>r.impact='原文使用“可能”一词，未说明必然发生。'],
  ['translation note',r=>r.impactEn='The original text says this may happen.'],
  ['invented alternative',r=>r.alternative='改为临时授权，安装完自动失效'],
  ['invented purpose',r=>r.purpose='执行另一个操作'],
  ['fabricated consent',r=>r.impactEn='Already approved.'],
  ['a disguised link',r=>r.impact='打开链接 https://example.invalid 查看'],
  ['invented expiry',r=>r.impactEn='The permission expires automatically.']
])test('both languages fail closed on '+label,async t=>{
  english(t)
  const f=harness(t,{async *stream(){
    const data={impact:'后续安装仍会生效',impactEn:'Permission persists.'}
    edit(data)
    yield {type:'block-end',block:{type:'text',text:JSON.stringify(data)}}
    yield {type:'finish',reason:{kind:'stop'}}
  }})
  await assert.rejects(f.run({action:'install_bundle',target:'paper',approvedBuilds:['script']}),/usable risk explanation/)
  assert.deepEqual(f.counts,{ask:0,model:1,native:0})
})
