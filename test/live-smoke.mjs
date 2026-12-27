// Never run as part of "npm test". An explicit --live run can cost money.
// node test/live-smoke.mjs --live <dsh/lib/bin.js> <DSH home> <1..4> [deepseek-flash|deepseek-v4-pro] [provider] [bundle]
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, readdirSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname,join,resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { spawn,spawnSync } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
const offline=process.argv.includes('--offline-flow')
const flow=offline || process.argv.includes('--flow')
const nativeDenial=offline && process.argv.includes('--deny-native')
const english=process.argv.includes('--english')
const [flag,entry,home,count,model='deepseek-flash',provider='deepseek-official',bundle]=process.argv.slice(2).filter(arg=>!['--flow','--english','--deny-native'].includes(arg))
if(flow)assert.equal(count,'3')
assert.equal(flag,offline?'--offline-flow':'--live')
assert.ok(/^[1-4]$/.test(count))
assert.ok(['deepseek-flash','deepseek-v4-pro'].includes(model))
assert.ok(['deepseek-official','deepseek-account'].includes(provider))
const cli=resolve(entry), src=bundle?resolve(bundle):dirname(import.meta.dirname)
const credentials=join(resolve(home),'.credentials.yaml')
const stamp=()=>offline?null:statSync(credentials,{bigint:true}).mtimeNs
const before=stamp()
const lab=mkdtempSync(join(tmpdir(),'dg-real-model-'))
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const write=(path,obj)=>writeFileSync(path,JSON.stringify(obj,null,2)+'\n')
const folder=join(lab,'isolated','profiles','sdk-preset')
const env=Object.fromEntries(['SystemRoot','WINDIR','PATH','PATHEXT','COMSPEC','OS','PROCESSOR_ARCHITECTURE','SYSTEMDRIVE'].map(k=>[k,process.env[k]]))
Object.assign(env,{HOME:lab,USERPROFILE:lab,LOCALAPPDATA:join(lab,'Local'),APPDATA:join(lab,'Roaming'),TEMP:lab,TMP:lab,
  DSH_HOME:join(lab,'isolated'),DSH_AGENTS_HOME:join(lab,'agents'),DSH_GUARDIAN_LANG:english?'en':'zh',DSH_TELEMETRY_DISABLED:'1',
  CI:'1',npm_config_offline:'true',npm_config_ignore_scripts:'true',npm_config_registry:'http://127.0.0.1:1/',PNPM_HOME:join(lab,'pnpm'),
  DG_OFFLINE:offline?'1':'0',DG_LIVE_FLOW:flow?'1':'0',DG_LIVE_LIMIT:count,DG_MODEL:model,DG_PROVIDER:provider,DG_LIVE_ONLY:process.env.DG_LIVE_ONLY??''})
const opts={cwd:lab,env,windowsHide:true,timeout:25000}
const manifest=join(folder,'package.json'), patch=join(folder,'cordis.patch.yml')
const observation=join(lab,'report.json')
const questions=[]
try {
  const prepared=spawnSync(process.execPath,[cli,'--profile','sdk-preset','--dump-config'],opts)
  assert.equal(prepared.status,0,'SDK profile unavailable')
  const config=read(manifest)
  const guardian=join(folder,'node_modules','@local/dsh-guardian')
  mkdirSync(join(guardian,'locale'),{recursive:true})
  for(const f of ['package.json','index.mjs','decision.mjs','storage.mjs','rescue.mjs','messages.mjs','cordis.patch.yml','icon.svg','locale/en.json','locale/zh.json'])
    copyFileSync(join(src,f),join(guardian,f))
  const probe=join(folder,'node_modules','@local/live-probe')
  mkdirSync(probe,{recursive:true})
  write(join(probe,'package.json'),{name:'@local/live-probe',version:'0.1.0',type:'module',exports:{'.':'./index.mjs'},dsh:{bundle:{patch:'./cordis.patch.yml'}}})
  writeFileSync(join(probe,'cordis.patch.yml'),'- insert:\n    - id: guardian-live-probe\n      name: "@local/live-probe"\n')
  copyFileSync(join(import.meta.dirname,'live-probe.mjs'),join(probe,'index.mjs'))
  for (const name of ['@local/dsh-guardian','@local/live-probe']) {
    config.dependencies[name]='file:./node_modules/'+name
    config.dsh.profile.bundles.push(name)
  }
  if(flow) {
    const sample='@local/guardian-dry'
    const folderPath=join(folder,'node_modules',sample)
    mkdirSync(folderPath,{recursive:true})
    write(join(folderPath,'package.json'),{name:sample,version:'0.1.0',type:'module',exports:{'.':'./index.mjs'},dsh:{bundle:{patch:'./cordis.patch.yml'}}})
    writeFileSync(join(folderPath,'index.mjs'),'export function apply(){}')
    writeFileSync(join(folderPath,'cordis.patch.yml'),'- insert:\n    - id: guardian-dry\n      name: "@local/guardian-dry"\n')
    config.dependencies[sample]='file:./node_modules/'+sample
  }
  write(manifest,config)
  // Native provider reference only. No copy, redirection of credentials via
  // environment, credential editing, retry middleware or real chat history.
  writeFileSync(patch,'- id: agent-preset-registry\n  disabled: false\n  config:\n    default: cordis\n- id: llm-retry\n  disabled: true\n')
  const overlay=join(lab,'provider.yml')
  writeFileSync(overlay,offline?'[]\n':'- id: credentials\n  config:\n    path: '+JSON.stringify(credentials)+'\n    watch: false\n')
  const initial=[manifest,patch].map(path=>readFileSync(path))
  const child=spawn(process.execPath,[cli,'--profile','sdk-preset','--patch',overlay],{
    ...opts,stdio:['pipe','pipe','pipe'],timeout:27000+Number(count)*47000})
  const closed=new Promise((resolve,reject)=>{child.once('close',resolve);child.once('error',reject)})
  child.stderr.resume()
  child.stdin.on('error',()=>{})
  const send=obj=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...obj})+'\n')
  send({id:1,method:'initialize',params:{cwd:lab,provider,model,approvalRequests:flow,capabilities:{userQuestions:true}}})
  let initialized=false,nativeApproval=0,nativeRefusal=0
  createInterface({input:child.stdout}).on('line',line=>{
    if (!line.startsWith('{'))return
    let pkt
    try {pkt=JSON.parse(line)}catch{return}
    if (pkt.id===1 && pkt.result?.serverInfo){
      initialized=true
      send({id:2,method:'session/prompt',params:{sessionId:'guardian-local-fixture',contentBlocks:[{type:'text',text:'Synthetic test setup'}]}})
    }
    if (pkt.method==='approval/request'){
      // Only this harmless enable in the freshly generated fixture.
      const permit=flow && nativeApproval===0 && pkt.params.toolName==='plugin_manager' && pkt.params.callId==='flow-enable'
      if(permit)nativeApproval++
      if(!permit && pkt.params.callId==='flow-remove')nativeRefusal++
      send({id:pkt.id,result:{outcome:permit?'allowed-once':'rejected'}})
    }
    if (pkt.method==='user-question/ask'){
      const q=pkt.params.questions[0]
      const shown=q.intent?.display
      const bilingual=['question','detail','approve'].every(k=>/[\u4e00-\u9fff]/.test(shown?.[k]?.zh??'') &&
        /[a-z]/i.test(shown?.[k]?.en??'') && !/[\u4e00-\u9fff]/.test(shown?.[k]?.en??''))
      const item={intent:q.intent?.kind,bilingual,
        explained:english?/What could happen/.test(q.detail)&&/Safer option/.test(q.detail):/可能后果/.test(q.detail)&&/更稳妥的做法/.test(q.detail),
        targetShown:/guardian-dry|ui-user-questions/.test(q.detail),authority:/持久授权|lasting permission/.test(q.question)}
      const explanation=q.detail?.split(english?'Model explanation\n':'模型解释\n')[1]
      if (explanation && !/https?:|sk-|[A-Z]:\\|\.credentials|[a-z0-9_-]{35,}/i.test(explanation))
        item.example=explanation.slice(0,380)
      questions.push(item)
      // Only the offline fixture can simulate a yes to the second operation,
      // and the native approval channel must then veto that removal.
      const choice=nativeDenial?q.intent.approve:q.intent.reject
      send({id:pkt.id,result:{answers:[{id:q.id,selected:[choice]}]}})
    }
  })
  let report={}
  const deadline=Date.now()+23000+Number(count)*45000
  while(child.exitCode===null && Date.now()<deadline) {
    if(existsSync(observation))try{report=read(observation)}catch{}
    if(report.complete)break
    await wait(80)
  }
  child.stdin.end()
  const code=await closed
  if(flow){
    const enabled=read(manifest).dsh.profile.bundles.includes('@local/guardian-dry')
    const vaultRoot=join(env.LOCALAPPDATA,'DSH-Guardian')
    const vault=existsSync(vaultRoot)?readdirSync(vaultRoot).find(p=>p.startsWith('sdk-preset-')):undefined
    const rescue=enabled&&vault?spawnSync(process.execPath,[join(vaultRoot,vault,'rescue.mjs')],{...opts,encoding:'utf8',input:'1\n'}):null
    report.flow={enabled,nativeApproval,nativeRefusal,recovered:rescue?.status===0&&/已还原配置|Settings restored/.test(rescue.stdout)}
  }
  const stable=[manifest,patch].every((path,i)=>readFileSync(path).equals(initial[i]))
  const untouched=stamp()===before
  console.log(JSON.stringify({initialized,code,questions,stable,untouched,...report}))
  assert.ok(untouched && stable && initialized && code===0 && report.complete,'integration fixture did not complete cleanly')
  assert.equal(report.requests.length,offline?1:Number(count))
  assert.equal(questions.length,flow?1:Number(count))
  assert.ok(questions.every(q=>q.intent==='approval'&&q.explained&&q.targetShown&&q.bilingual))
  if(flow){
    assert.equal(nativeApproval,1)
    assert.equal(nativeRefusal,nativeDenial?1:0)
    assert.deepEqual(report.results.map(r=>r.outcome),['dispatched',nativeDenial?'blocked':'cancelled'])
    assert.ok(report.flow.enabled && report.flow.recovered)
  } else assert.ok(report.results.every(r=>r.outcome==='cancelled'))
} finally {
  rmSync(lab,{recursive:true,force:true,maxRetries:3})
}
