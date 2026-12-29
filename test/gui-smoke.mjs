// Windows only. Exercise the actual form code in a hidden test process.
// Never point the test at a user's history, profile or token.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { storage, prepare, markActive } from './lab.mjs'

assert.equal(process.platform,'win32')
const exe=resolve(import.meta.dirname,'../dist/windows-build/NativeLab.exe')
const root=mkdtempSync(join(tmpdir(),'fatfish gui 中国 & test-'))
const local=join(root,'Local'), scratch=join(root,'Temp')
const env={...process.env,LOCALAPPDATA:local,TEMP:scratch,TMP:scratch,NODE_OPTIONS:'--this-option-does-not-exist'}
const read=file=>readFileSync(file,'utf8')
function run(...args) {
  const p=spawnSync(exe,args,{env,cwd:root,encoding:'utf8',windowsHide:true,timeout:25000})
  assert.ifError(p.error)
  assert.equal(p.status,0,p.stdout+p.stderr)
  assert.deepEqual(readdirSync(scratch).filter(x=>x.startsWith('fatfish-')),[])
  if(args[0]==='preview'||args[0]==='undo')return JSON.parse(p.stdout)
  assert.match(p.stdout,/PASS/)
}
function fixture(home,name) {
  const dir=join(root,home,'profiles',name)
  mkdirSync(dir,{recursive:true})
  const key=createHash('sha256').update(realpathSync.native(dir)).digest('hex').slice(0,12)
  const vault=join(local,'DSH-Guardian',name+'-'+key)
  const pkg=join(dir,'package.json'), patch=join(dir,'cordis.patch.yml')
  const save=names=>writeFileSync(pkg,JSON.stringify({dsh:{profile:{bundles:names}},custom:'stay here'}))
  const names=()=>JSON.parse(read(pkg)).dsh.profile.bundles
  save(['base'])
  prepare(dir,vault)
  return {dir,vault,pkg,patch,names,enable(target) {
    const tx=storage.begin(dir,vault,{action:'set_bundle',target,enabled:true})
    save([...names(),target])
    storage.finish(tx)
    return tx.id
  }}
}
try{
  mkdirSync(scratch)
  run('timeout')
  const a=fixture('我的 DSH','alpha')
  const note=join(a.dir,'chat.txt')
  writeFileSync(note,'leave this alone')
  assert.equal(run('preview','en').state,'empty')
  const first=a.enable('@local/mini-counter')
  const view=run('preview','zh')
  assert.equal(view.state,'ready',JSON.stringify(view))
  assert.equal(view.id,first)
  assert.equal(view.profile,'我的 DSH / alpha')
  run('dispatch')
  assert.deepEqual(a.names(),['base','@local/mini-counter'])
  const busy=markActive(a.vault)
  try {
    assert.equal(run('preview','en').state,'busy')
    assert.equal(run('undo','zh',first).state,'busy')
    assert.deepEqual(a.names(),['base','@local/mini-counter'])
  } finally { busy() }
  run('exercise','zh')
  assert.deepEqual(a.names(),['base'])
  assert.equal(run('preview','en').action,'restore')
  run('exercise','en')
  assert.deepEqual(a.names(),['base','@local/mini-counter'])
  const next=a.enable('new-switch')
  const saved=read(a.pkg)
  assert.equal(run('undo','zh',first).state,'blocked')
  assert.equal(read(a.pkg),saved)
  writeFileSync(a.pkg,saved+' ')
  const stale=run('undo','en',next)
  assert.equal(stale.state,'blocked')
  assert.ok(stale.reason && !/[\u4e00-\u9fff]/.test(stale.reason))
  assert.equal(read(a.pkg),saved+' ')
  writeFileSync(a.pkg,saved)
  const bind=join(a.vault,'rescue.json'), text=read(bind)
  writeFileSync(bind,JSON.stringify({dir:root,resolved:realpathSync(root)}))
  assert.equal(run('undo','zh',next).state,'blocked')
  writeFileSync(bind,text)
  assert.equal(read(a.pkg),saved)
  // Corrupting the backup CLI must not make the GUI execute the edited script.
  writeFileSync(join(a.vault,'rescue.mjs'),'throw Error("unexpected import")')
  assert.equal(run('preview','en').state,'ready')
  const b=fixture('第二套 DSH','beta')
  b.enable('other-plugin')
  run('multi','other-plugin')
  assert.deepEqual(b.names(),['base'])
  assert.equal(read(a.pkg),saved)
  assert.equal(read(note),'leave this alone')
  console.log('PASS  Windows GUI, both languages, offline undo, inverse, busy host, changed binding and record, edited config, two profiles, close during read/write, timeout, clean temp folder')
} finally {
  rmSync(root,{recursive:true,force:true,maxRetries:4})
}
