// Real DSH package-manager integration, with a fresh Web profile and a local bundle.
import { mkdtempSync, readFileSync, rmSync, cpSync, mkdirSync, existsSync, readdirSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { spawn,spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
const cli=resolve(process.argv[2])
const bundle=resolve(process.argv[3])
const lab=mkdtempSync(join(tmpdir(),'guardian-install-'))
const env=Object.fromEntries(['SystemRoot','WINDIR','PATH','PATHEXT','COMSPEC','OS','PROCESSOR_ARCHITECTURE','SYSTEMDRIVE'].map(k=>[k,process.env[k]]))
Object.assign(env,{HOME:lab,USERPROFILE:lab,LOCALAPPDATA:join(lab,'Local'),APPDATA:join(lab,'Roaming'),TEMP:lab,TMP:lab,
  DSH_HOME:join(lab,'home'),DSH_AGENTS_HOME:join(lab,'agents'),DSH_TELEMETRY_DISABLED:'1',
  CI:'1',npm_config_offline:'true',npm_config_ignore_scripts:'true',npm_config_registry:'http://127.0.0.1:1/',PNPM_HOME:join(lab,'pnpm')})
function execute(...args) {
  const run=spawnSync(process.execPath,[cli,...args],{cwd:lab,env,encoding:'utf8',windowsHide:true,timeout:30000})
  assert.equal(run.status,0,[run.error?.message,run.stderr,run.stdout].join('\n').slice(-1400))
  return run.stdout
}
const profile=join(env.DSH_HOME,'profiles','web')
const manifest=()=>JSON.parse(readFileSync(join(profile,'package.json'),'utf8'))
const dump=()=>execute('--profile','web','--dump-config')
function install(dir,label) {
  const testPackage=join(lab,label,'plugin')
  mkdirSync(testPackage,{recursive:true})
  const meta=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'))
  for (const file of ['package.json','LICENSE','README.md',...meta.files.filter(x=>!x.includes('*')),'locale']) {
    cpSync(join(dir,file),join(testPackage,file),{recursive:true})
  }
  execute('plugin','--profile','web','add',testPackage)
  const installed=JSON.parse(readFileSync(join(profile,'node_modules',meta.name,'package.json'),'utf8'))
  assert.equal(installed.version,meta.version)
  assert.ok(manifest().dependencies[meta.name])
  assert.deepEqual(manifest().dsh.profile.bundles.filter(n=>n===meta.name),[meta.name])
  assert.equal(dump().match(/\bid: dsh-guardian\b/g)?.length,1)
  return meta.name
}
function uninstall(name) {
  execute('plugin','--profile','web','remove',name)
  assert.ok(!manifest().dependencies?.[name])
  assert.ok(!manifest().dsh.profile.bundles?.includes(name))
  assert.doesNotMatch(dump(),/\bid: dsh-guardian\b/)
}
try {
  const project=join(lab,'工作笔记 project.txt')
  writeFileSync(project,'untouched')
  dump()
  if(process.argv[4]){
    const previous=install(resolve(process.argv[4]),'旧版 Guardian')
    uninstall(previous)
    console.log('PASS  previous package installed and removed cleanly from the same Web profile')
  }
  const name=install(bundle,'本地插件 Guardian')
  console.log('PASS  official DSH command installed local package and enabled Guardian in Web config')
  const patch=join(lab,'no-cua.yml')
  writeFileSync(patch,'- id: ui-cua\n  disabled: true\n- id: cua-runtime\n  disabled: true\n')
  // Isolated loopback-only service. Never open a browser or print its login URL.
  const child=spawn(process.execPath,[cli,'web','--patch',patch,'--host','127.0.0.1','--port','0','--no-open'],
    {cwd:lab,env,windowsHide:true,timeout:35000,stdio:['pipe','pipe','pipe']})
  const closed=once(child,'close')
  let recovery,original
  let text=''
  const collect=chunk=>{text=(text+chunk.toString()).slice(-10000)}
  child.stdout.on('data',collect)
  child.stderr.on('data',collect)
  try{
    for(let i=0;i<250&&child.exitCode===null&&!/dsh web: http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/.test(text);i++)await wait(80)
    const found=text.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?token=[\w.%-]+)/)
    if(!found)console.log('Web diagnostic',child.exitCode,text.split('\n')
      .filter(line=>!/https?:|auth|key|token|credential|secret|passw/i.test(line)).slice(-14).join('\n').slice(0,1100))
    assert.ok(found,'Web fixture did not publish a loopback address')
    const root=new URL('/',found[1])
    const request=(url,headers={})=>fetch(url,{headers,redirect:'manual',signal:AbortSignal.timeout(5000)})
    const login=await request(found[1])
    const cookie=login.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ')
    const res=login.status===200?login:await request(root,{cookie})
    assert.equal(res.status,200)
    const html=await res.text()
    assert.ok(/<html/i.test(html)&&/<script/i.test(html))
    const vaultRoot=join(env.LOCALAPPDATA,'DSH-Guardian')
    const dir=readdirSync(vaultRoot).find(x=>x.startsWith('web-'))
    assert.ok(dir)
    const vault=join(vaultRoot,dir)
    recovery=join(vault,'rescue.json')
    original=readFileSync(recovery)
    const files=readdirSync(vault)
    for(const file of ['rescue.mjs','storage.mjs','rescue.json','DSH 紧急救援.cmd'])assert.ok(files.includes(file),file)
    assert.ok(files.some(x=>/^active-\d+-/.test(x)))
    assert.ok(!existsSync(join(vault,'history','state.json')))
    const binding=JSON.parse(readFileSync(join(vault,'rescue.json')))
    assert.equal(binding.dir,join(env.DSH_HOME,'profiles','web'))
    console.log('PASS  local Web startup, HTML 200, active host and standalone recovery copy')
  }finally{
    if(child.exitCode===null)child.kill()
    await closed
  }
  uninstall(name)
  assert.deepEqual(readFileSync(recovery),original)
  assert.equal(readFileSync(project,'utf8'),'untouched')
  console.log('PASS  removed from Web profile, recovery binding and adjacent project retained')
  assert.equal(install(bundle,'重装 Guardian'),name)
  assert.deepEqual(readFileSync(recovery),original)
  assert.equal(readFileSync(project,'utf8'),'untouched')
  console.log('PASS  reinstalled from a different path, one active entry and exact package version')
} finally { rmSync(lab,{recursive:true,force:true,maxRetries:4}) }
