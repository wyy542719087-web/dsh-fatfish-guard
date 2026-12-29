// Check the shipped manifest using DSH's actual admission rule; no exemptions.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const [base,source='.']=process.argv.slice(2)
const api=pathToFileURL(resolve(base,'dsh-app-boot/lib/index.js'))
const {evaluatePluginCompatibility:check,getDshRuntimeVersion}=await import(api.href)
const manifest=JSON.parse(readFileSync(resolve(source,'package.json'),'utf8'))
const runtime=getDshRuntimeVersion()
const core=JSON.parse(readFileSync(resolve(base,'dsh/package.json'),'utf8'))
assert.equal(runtime,core.version,'Host runtime and CLI versions differ')
assert.equal(check(manifest),undefined,'Host rejected the release')
const supported=['0.3.0-rc.4','0.3.0-rc.5','0.4.0-rc.1','0.4.0-rc.2']
for (const v of supported) assert.equal(check(manifest,{},v),undefined,v)
const outside=['0.2.9','0.3.0-rc.3','0.4.0-alpha.1','0.5.0-rc.1','0.5.0']
for (const v of outside) {
  const issue=check(manifest,{},v)
  assert.equal(issue?.exempted,false,v)
  assert.equal(issue.requirements['engines.dsh'],manifest.engines.dsh,v)
}
// The old declaration admitted 0.3 but prevented 0.4 installations.
const prior={...manifest,version:'0.2.1',engines:{dsh:'^0.3.0-rc.4'}}
assert.equal(check(prior,{},'0.3.0-rc.5'),undefined)
assert.equal(check(prior,{},'0.4.0-rc.1')?.exempted,false)
console.log('PASS  DSH',runtime,'manifest admitted, 4 supported and 5 excluded version checks, previous range reproduced')
