import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const [base,src='.']=process.argv.slice(2)
const dir=resolve(src)
const api=pathToFileURL(resolve(base,'dsh-plugin-detail/lib/index.js'))
const {localFiles,readPackageDocument,detailImage,languageChain}=await import(api.href)
const {readPluginMeta}=await import(pathToFileURL(resolve(base,'dsh-app-boot/lib/index.js')).href)
const get=path=>readFileSync(join(dir,path))
const pkg=JSON.parse(get('package.json'))
const pngSignature='89504e470d0a1a0a'
assert.equal(pkg.exports['./icon'],'./icon.png')
const icon=get('icon.png')
assert.equal(icon.subarray(0,8).toString('hex'),pngSignature)
assert.ok(icon.length<=32*1024,'Icon exceeds the 32 KiB inline market limit')
const meta=readPluginMeta(pkg.name,pathToFileURL(join(dir,'index.mjs')).href)
assert.equal(meta?.icon,'data:image/png;base64,'+icon.toString('base64'),'DSH did not load the packaged PNG bytes')
const files=localFiles(dir,pkg.version)
const signal=AbortSignal.timeout(4000)
for(const locale of ['zh-CN','zh-Hans-CN','en-US','fr-FR']){
  const zh=locale.startsWith('zh')
  const path=zh?'README.zh-CN.md':'README.md'
  const doc=await readPackageDocument(files,'',languageChain(locale),262144,signal)
  assert.equal(doc.origin,'locale')
  assert.equal(doc.path,path)
  assert.equal(doc.markdown.trim(),get(path).toString().trim())
  assert.ok(doc.markdown.includes(zh?'DSH 打不开？点我':'DSH won’t open – Click me'))
  const img=doc.markdown.match(/!\[[^\]]*\]\(([^)]+\.png)\)/)
  assert.ok(img,'No screenshot in '+path)
  const entry=detailImage(path,img[1])
  assert.equal(entry.path,'docs/images/rescue-'+(zh?'zh':'en')+'.png')
  const data=await files.read(entry.path,262144,signal)
  assert.equal(data.subarray(0,8).toString('hex'),pngSignature)
  assert.equal(data.readUInt32BE(16),640)
}
console.log('PASS  DSH PNG icon, detail pages, local image lookup, 4 language chains')
