import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const [base,src='.']=process.argv.slice(2)
const dir=resolve(src)
const api=pathToFileURL(resolve(base,'dsh-plugin-detail/lib/index.js'))
const {localFiles,readPackageDocument,detailImage,languageChain}=await import(api.href)
const get=path=>readFileSync(join(dir,path))
const pkg=JSON.parse(get('package.json'))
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
  assert.equal(data.readUInt32BE(0),0x89504e47)
  assert.equal(data.readUInt32BE(16),644)
}
console.log('PASS  DSH detail pages, local image lookup, 4 language chains')
