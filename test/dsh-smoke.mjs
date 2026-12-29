// Usage: node test/dsh-smoke.mjs <absolute-path-to-installed-dsh/lib/bin.js> [unpacked-bundle]
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync, cpSync,
  copyFileSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn, spawnSync } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

const cli=resolve(process.argv[2])
const src=process.argv[3] ? resolve(process.argv[3]) : dirname(import.meta.dirname)
const lab=mkdtempSync(join(tmpdir(),'guardian-sdk-'))
const env=Object.fromEntries(['SystemRoot','WINDIR','PATH','PATHEXT','COMSPEC','OS','PROCESSOR_ARCHITECTURE','SYSTEMDRIVE'].map(k=>[k,process.env[k]]))
Object.assign(env,{HOME:lab,USERPROFILE:lab,LOCALAPPDATA:join(lab,'Local'),APPDATA:join(lab,'Roaming'),TEMP:lab,TMP:lab,
  DSH_HOME:join(lab,'test-home'),DSH_AGENTS_HOME:join(lab,'agents'),DSH_GUARDIAN_LANG:'zh',DSH_TELEMETRY_DISABLED:'1',
  CI:'1',npm_config_offline:'true',npm_config_ignore_scripts:'true',npm_config_registry:'http://127.0.0.1:1/',PNPM_HOME:join(lab,'pnpm')})
const opts={cwd:lab,env,encoding:'utf8',windowsHide:true,timeout:25000}
const read=p=>JSON.parse(readFileSync(p,'utf8'))
const save=(p,obj)=>writeFileSync(p,JSON.stringify(obj,null,2)+'\n')
const observation=join(lab,'observations.json')
const folder=join(env.DSH_HOME,'profiles','sdk')
const manifest=join(folder,'package.json')
const example='@local/guardian-example'
const owner='@local/dsh-guardian'
const modules=join(folder,'node_modules')
function generate(profile){
  const result=spawnSync(process.execPath,[cli,'--profile',profile,'--dump-config'],opts)
  assert.equal(result.status,0,result.stderr.slice(0,900))
  return result.stdout
}
function fixture(manifest, name, js, patch) {
  const dir=join(modules,name)
  mkdirSync(dir,{recursive:true})
  save(join(dir,'package.json'),{name,version:'0.1.0',type:'module',exports:{'.':'./index.mjs'},dsh:{bundle:{patch:'./cordis.patch.yml'}}})
  writeFileSync(join(dir,'index.mjs'),js)
  writeFileSync(join(dir,'cordis.patch.yml'),patch)
  manifest.dependencies[name]='file:./node_modules/'+name
}
async function run(label, selected='sdk'){
  rmSync(observation,{force:true})
  // Confined to this synthetic profile with only local test fixtures. No model,
  // incoming web port, API key, interactive shell or user's permission changes.
  const child=spawn(process.execPath,[cli,'--profile',selected],{...opts,env:{...env,
    GUARDIAN_LAB_CASE:label,DSH_PERMISSION_MODE:'danger-full-access'},stdio:['pipe','pipe','pipe']})
  let err=''
  child.stderr.on('data',data=>{err+=String(data).slice(0,4096)})
  const questions=[]
  if (label==='preset') {
    const send=payload=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...payload})+'\n')
    send({id:1,method:'initialize',params:{cwd:lab,provider:'deepseek-official',model:'deepseek-v4-pro',capabilities:{userQuestions:true}}})
    createInterface({input:child.stdout}).on('line',line=>{
      if(!line.startsWith('{'))return
      const packet=JSON.parse(line)
      if(packet.id===1 && packet.result?.serverInfo) send({id:2,method:'session/prompt',params:{sessionId:'guardian-profile-test',contentBlocks:[{type:'text',text:'Synthetic offline test'}]}})
      if(packet.method==='user-question/ask'){
        const q=packet.params.questions[0]
        const choice=questions.length===0?q.intent.reject:q.intent.approve
        questions.push(q)
        send({id:packet.id,result:{answers:[{id:q.id,selected:[choice]}]}})
      }
    })
  } else child.stdout.resume()
  const exited=new Promise((resolve,reject)=>{child.once('exit',resolve);child.once('error',reject)})
  for(let i=0;i<180&&child.exitCode===null&&!existsSync(observation);i++) await wait(75)
  child.stdin.end()
  const code=await exited
  if (label==='broken') {
    assert.ok(code!==null && code!==0,'Intentional failure did not stop boot')
    assert.ok(!existsSync(observation),'SDK boot unexpectedly completed')
    assert.match(err,/GUARDIAN_TEST_BAD_START/,err.slice(-1000))
    return
  }
  assert.equal(code,0,err.slice(-1500))
  assert.ok(existsSync(observation),'No test result. '+err.slice(-1100))
  const result=read(observation)
  assert.equal(result.failure,undefined,JSON.stringify(result))
  assert.equal(typeof result.before,'string',JSON.stringify(result))
  assert.match(result.before,/紧急救援/,JSON.stringify(result))
  if(label==='preset')result.questions=questions
  return result
}
let localIndex
try {
  generate('sdk')
  const config=read(manifest)
  const pkg=join(modules,owner)
  mkdirSync(join(pkg,'locale'),{recursive:true})
  for(const f of ['package.json','index.mjs','decision.mjs','storage.mjs','rescue.mjs','messages.mjs','cordis.patch.yml','icon.png','locale/en.json','locale/zh.json']) copyFileSync(join(src,f),join(pkg,f))
  config.dependencies[owner]='file:./node_modules/'+owner
  fixture(config,example,"export function apply() { if(['broken','reopen'].includes(process.env.GUARDIAN_LAB_CASE)) setTimeout(()=>{throw new Error('GUARDIAN_TEST_BAD_START')},30) }",'- insert:\n    - id: guardian-example\n      name: "@local/guardian-example"\n')
  fixture(config,'@local/guardian-probe',readFileSync(join(import.meta.dirname,'probe.mjs')),'- insert:\n    - id: guardian-probe\n      name: "@local/guardian-probe"\n')
  config.dsh.profile.bundles.push(owner,'@local/guardian-probe')
  save(manifest,config)
  assert.match(generate('sdk'),/id: dsh-guardian/)
  console.log('PASS  SDK profile recognizes Guardian')
  const initial=await run('enable')
  assert.ok(initial.before.includes(' v'+read(join(src,'package.json')).version+' · '),'DSH loaded an unexpected Guard version')
  assert.match(initial.protected.error,/无法向用户确认/,JSON.stringify(initial))
  assert.ok(read(manifest).dsh.profile.bundles.includes(example),JSON.stringify(initial))
  assert.match(initial.after,/1 份/,JSON.stringify(initial))
  console.log('PASS  actual SDK tool pipeline denied unconfirmed removal and recorded native enable')
  const base=join(env.LOCALAPPDATA,'DSH-Guardian')
  const vault=join(base,readdirSync(base)[0])
  const rescue=join(vault,'rescue.mjs')
  function undo(lang,target){
    if(process.argv[4]) {
      const labExe=join(import.meta.dirname,'../dist/windows-build/NativeLab.exe')
      const exe=join(resolve(process.argv[4]),lang==='zh'?'DSH 打不开？点我.exe':'DSH won’t open – Click me.exe')
      const p=spawnSync(labExe,['shipped',exe,lang,target],opts)
      assert.ifError(p.error)
      assert.equal(p.status,0,p.stderr)
      assert.match(p.stdout,/PASS/)
      console.log('PASS  extracted '+lang+' WinExe reviewed, cancelled and undid '+target)
      return
    }
    const result=spawnSync(process.execPath,[rescue],{...opts,input:'1\n'})
    assert.equal(result.status,0,result.stderr)
    assert.match(result.stdout,/已还原配置/)
  }
  await run('broken')
  console.log('PASS  test plugin broke SDK startup after activation')
  undo('zh',example)
  assert.deepEqual(read(manifest).dsh.profile.bundles,config.dsh.profile.bundles)
  assert.ok(read(manifest).dependencies[example])
  console.log('PASS  offline recovery preserved installed dependency')
  await run('reopen')
  console.log('PASS  restored profile cold-started and status still works')
  await run('enable')
  const switchResult=await run('toggle')
  assert.equal(switchResult.row,'include:guardian-example',JSON.stringify(switchResult))
  assert.equal(switchResult.toggle?.error,undefined,JSON.stringify(switchResult))
  assert.match(switchResult.after,/可撤销/,JSON.stringify(switchResult))
  const patch=join(folder,'cordis.patch.yml')
  assert.match(readFileSync(patch,'utf8'),/guardian-example/)
  undo('en','guardian-example')
  assert.doesNotMatch(readFileSync(patch,'utf8'),/guardian-example/)
  console.log('PASS  native set_plugin and patch undo',switchResult.row)
  cpSync(join(modules,example),join(lab,'待安装的插件'),{recursive:true})
  for(const profile of ['web','sdk-preset']){
    generate(profile)
    const dir=join(env.DSH_HOME,'profiles',profile)
    const names=profile==='web'?[owner]:[owner,'@local/guardian-probe']
    for (const name of names) {
      const local=join(lab,'fixtures',name)
      cpSync(join(modules,name),local,{recursive:true})
      const install=spawnSync(process.execPath,[cli,'plugin','--profile',profile,'add',local],opts)
      assert.equal(install.status,0,install.stderr.slice(-900))
    }
    if(profile==='sdk-preset') writeFileSync(join(dir,'cordis.patch.yml'),'- id: agent-preset-registry\n  disabled: false\n  config:\n    default: cordis\n')
    assert.match(generate(profile),/id: dsh-guardian/)
    console.log('PASS  profile composition',profile)
  }
  // The marker names no installed package, and no fixture has a script.
  // We only test how native policy is stored, never execute a build.
  const policy=join(env.DSH_HOME,'profiles','sdk-preset','pnpm-workspace.yaml')
  const existing=existsSync(policy)?readFileSync(policy,'utf8'):''
  const pending='  guardian-inert-fixture: set this to true or false\n'
  writeFileSync(policy,/^allowBuilds:\s*$/m.test(existing)?
    existing.replace(/^allowBuilds:[ \t]*\r?\n/m,'allowBuilds:\n'+pending):existing+'\nallowBuilds:\n'+pending)
  let listing
  if(process.argv[5]){
    // Read exactly one synthetic loopback index. No remote installation.
    const payload=readFileSync(resolve(process.argv[5]))
    listing=JSON.parse(payload).plugins[0]
    localIndex=createServer((req,res)=>{
      if(req.url!=='/index.json' || req.method!=='GET'){res.writeHead(404);res.end();return}
      res.writeHead(200,{'Content-Type':'application/json'})
      res.end(payload)
    })
    localIndex.listen(0,'127.0.0.1')
    await once(localIndex,'listening')
    env.GUARDIAN_LAB_INDEX='http://127.0.0.1:'+localIndex.address().port+'/index.json'
    const patch=join(env.DSH_HOME,'profiles','sdk-preset','cordis.patch.yml')
    writeFileSync(patch,readFileSync(patch,'utf8')+
      '- insert:\n    - id: plugin-market\n      name: "@deepseek-ai/dsh-plugin-market"\n      config:\n        indexes: ['+JSON.stringify(env.GUARDIAN_LAB_INDEX)+']\n')
  }
  const preset=await run('preset','sdk-preset')
  if(listing){
    const v=listing.versions[0]
    assert.deepEqual(preset.market,{queries:8,version:v.version,spec:'git+'+v.source.url+'.git#'+v.source.commit})
    console.log('PASS  native plugin_market, index list, 8 matches, unrelated control and pinned Git version')
  }
  assert.equal(preset.preset,'cordis',JSON.stringify(preset))
  assert.deepEqual(preset.providers,[true,true])
  assert.equal(preset.configured,true,JSON.stringify(preset))
  assert.equal(preset.explanations,3,JSON.stringify(preset))
  assert.equal(preset.questions.length,3,JSON.stringify(preset))
  assert.notEqual(preset.questions[0].id,preset.questions[1].id)
  assert.match(preset.declined.error,/未获本次用户确认/)
  assert.match(JSON.stringify(preset.authorized),/not-removable/,JSON.stringify(preset))
  console.log('PASS  real userQuestions round trip with offline model: decline stopped, yes reached native validation')
  assert.match(preset.questions[2].question,/持久授权/)
  assert.match(preset.questions[2].detail,/guardian-inert-fixture/)
  assert.match(readFileSync(policy,'utf8'),/guardian-inert-fixture: true/)
  assert.match(preset.after,/1 份/,JSON.stringify(preset))
  assert.match(preset.after,/可撤销/)
  assert.ok(read(join(env.DSH_HOME,'profiles','sdk-preset','package.json')).dsh.profile.bundles.includes(example))
  console.log('PASS  Creator preset activated the sample through plugin_manager and saved its undo point')
  const presetVault=readdirSync(base).find(name=>name.startsWith('sdk-preset-'))
  const launch=spawnSync(process.execPath,[join(base,presetVault,'rescue.mjs')],{...opts,input:'1\n'})
  assert.equal(launch.status,0,launch.stderr)
  const after=read(join(env.DSH_HOME,'profiles','sdk-preset','package.json'))
  assert.ok(after.dependencies[example] && !after.dsh.profile.bundles.includes(example))
  assert.doesNotMatch(generate('sdk-preset'),/^\s*- id: guardian-example$/m)
  assert.match(readFileSync(policy,'utf8'),/guardian-inert-fixture: true/)
  console.log('PASS  local installation undo retained both the dependency and the separate native script permission')
  // Removing Guard itself changes the profile. A retained undo record must
  // never put the uninstalled plugin back into the activation list.
  const journal=join(base,presetVault,'history','state.json')
  const prior=readFileSync(journal)
  const uninstall=spawnSync(process.execPath,[cli,'plugin','--profile','sdk-preset','remove',owner],opts)
  assert.equal(uninstall.status,0,uninstall.stderr.slice(-900))
  const path=join(env.DSH_HOME,'profiles','sdk-preset','package.json')
  assert.ok(!read(path).dependencies[owner] && !read(path).dsh.profile.bundles.includes(owner))
  const current=readFileSync(path)
  const stale=spawnSync(process.execPath,[join(base,presetVault,'rescue.mjs')],{...opts,input:'1\n'})
  assert.equal(stale.status,0,stale.stderr)
  assert.match(stale.stdout,/暂时无法撤销/)
  assert.doesNotMatch(stale.stdout,/已还原配置/)
  assert.deepEqual(readFileSync(journal),prior)
  assert.deepEqual(readFileSync(path),current)
  console.log('PASS  after uninstall, retained history cannot restore a stale activation list')
} finally {
  localIndex?.close()
  localIndex?.closeAllConnections()
  rmSync(lab,{recursive:true,force:true})
}
