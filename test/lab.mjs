// A wholly synthetic DSH tree. GUARDIAN_TEST_BUNDLE can point to a pristine
// unpacked release to run the same regressions against the shipped code.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

process.env.DSH_GUARDIAN_LANG='zh'
export const src = process.env.GUARDIAN_TEST_BUNDLE ?
  resolve(process.env.GUARDIAN_TEST_BUNDLE) : dirname(import.meta.dirname)
export const moduleURL = name => pathToFileURL(join(src, name + '.mjs')).href
export const storage = await import(moduleURL('storage'))
export const { attach } = await import(moduleURL('index'))
export const { prepare, markActive } = await import(moduleURL('rescue'))
export const { classify, confirmDanger } = await import(moduleURL('decision'))
export const read = file => readFileSync(file,'utf8')

export function lab(t) {
  const root = mkdtempSync(join(tmpdir(), 'guardian-lab-'))
  t.after(() => rmSync(root, { recursive:true, force:true, maxRetries:3 }))
  const dir = join(root, 'profiles', 'web'), vault = join(root, 'vault')
  mkdirSync(dir, {recursive:true})
  mkdirSync(vault)
  const manifest = join(dir, 'package.json'), patch = join(dir, 'cordis.patch.yml')
  const journal = join(vault, 'history', 'state.json')
  const write = (bundles, extra={}) => writeFileSync(manifest, JSON.stringify({dsh:{profile:{bundles}},...extra}))
  const names = () => JSON.parse(read(manifest)).dsh.profile.bundles
  const start = (target='new', enabled=true, action='set_bundle') => storage.begin(dir,vault,{target,enabled,action})
  const items = () => storage.status(dir,vault).items
  const top = () => items()[0]
  const undo = (id=top().id) => storage.restore(dir,vault,id)
  const enable = (target='new') => {
    const tx = start(target)
    write([...names(),target])
    storage.finish(tx)
    return tx.id
  }
  const isolated = (script, code = 0) => {
    const program = [
      'import {begin,finish,status,restore} from '+JSON.stringify(moduleURL('storage')),
      'import fs from "node:fs"; import {syncBuiltinESMExports} from "node:module"',
      'const [dir, vault, manifest, patch, journal]=process.argv.slice(1)',
      script,
    ].join('\n')
    const p = spawnSync(process.execPath,['--input-type=module','-e',program,dir,vault,manifest,patch,journal],
      {cwd:root, windowsHide:true, encoding:'utf8',timeout:6000})
    assert.ifError(p.error)
    assert.equal(p.status,code,p.stderr)
  }
  const rescue = (input='1\n') => {
    const p = spawnSync(process.execPath, [join(vault,'rescue.mjs')], {cwd:root, windowsHide:true, encoding:'utf8',input,timeout:5000})
    assert.ifError(p.error)
    return {code:p.status,text:p.stdout+p.stderr}
  }
  write(['base'])
  return {root,dir,vault,manifest,patch,journal,write,names,start,items,top,undo,enable,isolated,rescue}
}

export function harness(t,options={}) {
  const f = lab(t)
  const controller = new AbortController()
  const agent = {session:{id:'isolated',requestHeader:()=>({config:{provider:'fixture',model:'offline'}})}}
  const text = JSON.stringify({impactEn:'Features that use it may stop working.',impact:'依赖功能可能停止工作'})
  const signal = controller.signal
  const counts = {ask:0,model:0,native:0}
  const ctx = {
    profileContext:{dir:f.dir,home:f.root,name:'web',patchPath:f.patch},
    on(name, fn){if(name==='tools/execute')f.wrap=fn},
    effect(fn){f.cleanup=fn()},
    tools:{register(tool){ f.tool=tool }},
    get(key){return this[key]},
    llm:{ async *stream(req){
      counts.model++
      if (options.stream) return yield* options.stream(req)
      yield {type:'block-end',block:{type:'text',text}}
      yield {type:'finish',reason:{kind:'stop'}}
    }},
    userQuestions:{async ask(req){
      counts.ask++
      const question=req.questions[0]
      f.card=question
      const answer={id:question.id,selected:[question.intent.approve]}
      return options.ask ? await options.ask(req, answer, f) : {answers:[answer]}
    }}
  }
  options.setup?.(ctx,f)
  attach(ctx,f.vault)
  t.after(()=>f.cleanup?.())
  const run=(args,fn,overrides={})=>f.wrap({name:'plugin_manager',arguments:args,signal,agent,...overrides},async()=>{
    counts.native++
    return fn?.() ?? 'ok'
  })
  const info=()=>f.tool.execute({})
  return Object.assign(f,{ctx,controller,run,info,counts,agent})
}
