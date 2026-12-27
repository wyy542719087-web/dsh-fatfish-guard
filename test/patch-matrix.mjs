// Differential test against DSH's own writePluginEnabled, entirely local.
// node test/patch-matrix.mjs <path to @deepseek-ai in the installed DSH>
import assert from 'node:assert/strict'
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {storage} from './lab.mjs'
const base=resolve(process.argv[2])
const root=mkdtempSync(join(tmpdir(),'dsh-switches-'))
process.env.DSH_HOME=root
process.env.DSH_TELEMETRY_DISABLED='1'
const name='@local/guardian-probe'
const plugin='@local/guardian-demo'
const scenarios=[
  ['no patch',null],
  ['empty list','[]\n'],
  ['header and CRLF','# 我的插件\r\n[]\r\n'],
  ['one flow','[ { id: other, disabled: true } ]\n'],
  ['long flow','[ { id: first, disabled: false }, { id: second, disabled: true } ]\n'],
  ['block','- id: other\n  disabled: true\n'],
  ['flip','- id: demo\n  disabled: false\n'],
  ['remove','- id: demo\n  disabled: true\n',true],
  ['existing override with comment','# 开关\n- id: demo\n  disabled: true\n',true],
  ['unrelated config','- id: other\n  config:\n    width: 20\n'],
  ['target with config','- id: demo\n  config:\n    color: blue\n'],
  ['target override with config','- id: demo\n  disabled: false\n  config:\n    color: blue\n'],
  ['qualified','- id: demo\n  name: "@local/guardian-demo"\n'],
  ['reordered target','- name: "@local/guardian-demo"\n  id: demo\n'],
  ['quoted id','- id: "demo"\n  disabled: false\n'],
  ['a nested flag','- id: demo\n  config:\n    disabled: false\n'],
  ['inline notes','- id: demo\n  disabled: false # keep note\n'],
  ['unicode header','# 插件列表 🎈\n- id: other\n  disabled: true\n'],
  ['row with insert','- insert:\n    - id: independent\n      name: "@local/independent"\n'],
  ['duplicate targets','- id: demo\n  disabled: true\n- id: demo\n  disabled: false\n',false,'blocked'],
]
try {
  const {writePluginEnabled}=await import(pathToFileURL(join(base,'dsh-plugin-manager','lib','types','patch.js')))
  let safe=0, refused=0, failures=0
  for (const [i,[label,body,enabled=false,expected='safe']] of scenarios.entries()){
    const dir=join(root,'profiles','test-'+i), vault=join(root,'vault-'+i)
    const pkg=join(dir,'node_modules',name)
    mkdirSync(pkg,{recursive:true})
    mkdirSync(vault)
    const config={name,version:'1.0.0',dsh:{bundle:{patch:'./cordis.patch.yml'}}}
    writeFileSync(join(pkg,'package.json'),JSON.stringify(config))
    writeFileSync(join(pkg,'cordis.patch.yml'),'- insert:\n    - id: demo\n      name: "'+plugin+'"\n')
    writeFileSync(join(dir,'package.json'),JSON.stringify({dependencies:{[name]:'1.0.0'},dsh:{profile:{bundles:[name]}}}))
    const profile={dir,patchPath:join(dir,'cordis.patch.yml'),home:root,overlayPaths:[],installAnchor:join(base,'dsh','package.json')}
    const get=()=>existsSync(profile.patchPath)?readFileSync(profile.patchPath,'utf8'):null
    if(body!==null)writeFileSync(profile.patchPath,body)
    const tx=storage.begin(dir,vault,{action:'set_plugin',target:'include:demo',enabled})
    const changed=await writePluginEnabled(profile,'demo',plugin,enabled)
    storage.finish(tx)
    const item=storage.status(dir,vault).items[0]
    const written=get()
    if (!changed || (expected==='safe')!==item?.ready) {
      console.log('UNEXPECTED',label,{changed,ready:item?.ready,written})
      failures++
      continue
    }
    if(item.ready){
      storage.restore(dir,vault,item.id)
      assert.equal(get(),body,label)
      storage.restore(dir,vault,storage.status(dir,vault).items[0].id)
      assert.equal(get(),written,label)
      safe++
    } else {
      assert.throws(()=>storage.restore(dir,vault,item.id))
      assert.equal(get(),written,label)
      refused++
    }
  }
  console.log('Native patch writer',{total:scenarios.length,safe,refused,failures})
  assert.equal(failures,0)
} finally {
  rmSync(root,{recursive:true,force:true,maxRetries:3})
}
