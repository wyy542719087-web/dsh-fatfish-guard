// Usage: node test/upgrade-check.mjs <old unpacked plugin> [new plugin]
// No working DSH installation or browser is required.
import {spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
process.env.DSH_GUARDIAN_LANG='zh'
const modules=async path=>({
  storage:await import(pathToFileURL(join(path,'storage.mjs'))),
  rescue:await import(pathToFileURL(join(path,'rescue.mjs')))
})
const old=await modules(resolve(process.argv[2]))
const version=JSON.parse(readFileSync(resolve(process.argv[2],'package.json'),'utf8')).version
const legacy=version==='0.1.0'
const patchSample=legacy?'[ { id: calc, disabled: true } ]\n':'- id: calc\n  disabled: true\n'
const fresh=await modules(process.argv[3]?resolve(process.argv[3]):dirname(import.meta.dirname))
const root=mkdtempSync(join(tmpdir(),'Guardian 升级 (测试)&! '))
const read=file=>readFileSync(file,'utf8')
try{
  for(const variant of ['bundle','patch','restore','modified','corrupt']){
    const dir=join(root,'profiles',variant), vault=join(root,'vault-'+variant)
    mkdirSync(dir,{recursive:true})
    const manifest=join(dir,'package.json'),patch=join(dir,'cordis.patch.yml')
    const write=names=>writeFileSync(manifest,JSON.stringify({dependencies:{calc:'1.0.0'},dsh:{profile:{bundles:names}}}))
    const names=()=>JSON.parse(read(manifest)).dsh.profile.bundles
    write(['base'])
    const cmd=old.rescue.prepare(dir,vault)
    const isPatch=variant==='patch'
    const tx=old.storage.begin(dir,vault,{action:isPatch?'set_plugin':'set_bundle',target:'calc',enabled:!isPatch})
    if(isPatch)writeFileSync(patch,patchSample)
    else write(['base','calc'])
    old.storage.finish(tx)
    if(variant==='restore')old.storage.restore(dir,vault,tx.id)
    if(variant==='modified')write(['base','calc','later'])
    const journal=join(vault,'history','state.json')
    if(variant==='corrupt')writeFileSync(journal,read(journal).slice(0,120))
    const previous=read(journal)
    assert.equal(fresh.rescue.prepare(dir,vault),cmd)
    assert.equal(read(journal),previous)
    const action=spawnSync(process.execPath,[join(vault,'rescue.mjs')],{encoding:'utf8',windowsHide:true,cwd:root,input:'1\n',timeout:5000})
    assert.ifError(action.error)
    if(variant==='corrupt'||variant==='modified'){
      assert.doesNotMatch(action.stdout,/已还原配置/)
      assert.equal(read(journal),previous)
      assert.deepEqual(names(),variant==='modified'?['base','calc','later']:['base','calc'])
    }else{
      assert.equal(action.status,0,action.stderr)
      assert.match(action.stdout,/已还原配置/)
      assert.equal(/旧版记录/.test(action.stdout),legacy,'Wrong legacy warning for '+version)
      assert.equal(existsSync(patch),false)
      assert.deepEqual(names(),variant==='restore'?['base','calc']:['base'])
      const item=fresh.storage.status(dir,vault).items[0]
      assert.ok(item.ready)
      fresh.storage.restore(dir,vault,item.id)
      if(isPatch)assert.equal(read(patch),patchSample)
      else assert.deepEqual(names(),variant==='restore'?['base']:['base','calc'])
    }
    console.log('PASS  previous release '+version+' · '+variant)
  }
}finally{rmSync(root,{force:true,recursive:true,maxRetries:3})}
