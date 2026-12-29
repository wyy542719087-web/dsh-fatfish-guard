// Generate or verify an opt-in plugin index with DSH's own parser and search.
// Run in a clean Git checkout. No fetch, registry call or publication.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [base,folder='.',destination]=process.argv.slice(2)
const cwd=resolve(folder)
const load=path=>import(pathToFileURL(resolve(base,path)).href)
const {parseMarketIndex,marketInstallTarget,MAX_INLINE_ICON_BYTES}=await load('dsh-plugin-market-index/lib/index.js')
const {MarketSearch}=await load('dsh-plugin-market/lib/types/search.js')
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',cwd,windowsHide:true}).trim()
const read=path=>readFileSync(join(cwd,path))
const json=path=>JSON.parse(read(path))
const pkg=json('package.json')
assert.equal(pkg.private,undefined)
assert.equal(pkg.dsh.bundle.patch,'./cordis.patch.yml')
assert.ok(pkg.exports['./locale/*.json'])
assert.equal(pkg.exports['./icon'],'./icon.png')
const icon=read('icon.png')
assert.equal(icon.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
assert.ok(icon.length<=Math.min(32*1024,MAX_INLINE_ICON_BYTES),'Inline PNG exceeds the DSH market limit')
assert.equal(pkg.author,'Neil')
const url=pkg.homepage
const commit=git('rev-parse','v'+pkg.version+'^{commit}')
const stamp=Number(git('show','-s','--format=%ct',commit))
const tracked=['package.json','icon.png','locale','index.mjs','storage.mjs','rescue.mjs','messages.mjs','decision.mjs',
  'cordis.patch.yml','ui','release','docs/images','README.md','README.zh-CN.md','LICENSE']
assert.ok(icon.equals(execFileSync('git',['show',commit+':icon.png'],{cwd,windowsHide:true})),'Tagged icon differs from working copy')
assert.equal(git('diff','--name-only',commit,'--',...tracked),'','Version tag differs from working copy')
const i18n=key=>Object.fromEntries(['zh','en'].map(l=>[l,json('locale/'+l+'.json').meta[key]]))
const plugin={
  name:pkg.name,title:i18n('title'),description:i18n('description'),author:pkg.author,
  homepage:url,repository:{url},icon:'data:image/png;base64,'+icon.toString('base64'),
  metadata:{keywords:pkg.keywords},
  versions:[{version:pkg.version,publishTimestamp:stamp,source:{type:'git',url,commit},engines:{dsh:pkg.engines.dsh}}]
}
const index={
  format:1,title:{zh:'肥鱼魔王护 · Neil',en:'Fatfish Guard · Neil'},
  description:{zh:'作者维护的单插件索引。仅包含肥鱼魔王护。',en:'A single-plugin index maintained by the author.'},
  plugins:[plugin]
}
const out=destination?resolve(destination):join(cwd,'market/index.json')
const file=existsSync(out)?JSON.parse(readFileSync(out)):index
assert.deepEqual(file,index,'Index and release metadata do not match')
const parsed=parseMarketIndex(file,url+'/raw/main/market/index.json')
assert.equal(parsed.plugins[0].icon,plugin.icon,'Market parser did not preserve the package icon')
const engine=new MarketSearch(parsed)
const target=marketInstallTarget(pkg.name,parsed.plugins[0].versions[0])
assert.equal(target.spec,'git+'+url+'.git#'+commit)
const queries=['肥鱼魔王护','Fatfish Guard','DeepSeek Harness','DSH','创造模式','插件回滚','启停存档','离线救援',
  '无法启动','打不开','风险确认','插件冲突','offline recovery','plugin activation','rollback','undo',
  'Creator mode','risk confirmation','Neil','DSH 打不开','plugin_manager','DSH plugin','offline rescue']
const search=text=>engine.select({text,sort:{kind:'relevance'}})
for(const text of queries)assert.deepEqual((await search(text)).map(p=>p.name),[pkg.name],text)
assert.equal((await search('weather forecast')).length,0)
assert.equal((await search('音乐播放器')).length,0)
if(!existsSync(out)){
  if(!destination)throw Error('Supply an output path to generate the first index.')
  writeFileSync(out,JSON.stringify(index,null,2)+'\n',{flag:'wx'})
}
console.log('PASS  DSH market format, pinned target, '+queries.length+' search terms and 2 unrelated controls',commit)
