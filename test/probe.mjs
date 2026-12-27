// Disposable DSH SDK profile only. The model stream is a local fixture.
import {setTimeout as wait} from 'node:timers/promises'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'

export const inject=['tools','pluginManager']
export function apply(ctx) {
  const label=process.env.GUARDIAN_LAB_CASE
  if(!label) return
  const output=join(process.cwd(),'observations.json')
  let owner, explanations=0
  if(label==='preset')ctx.on('llm/stream',async function* (req){
    const review=req.purpose==='guardian-explanation'
    if(review)explanations++
    const text=review?JSON.stringify({impactEn:'Features that use it may stop working.',impact:'依赖这个插件的功能会中断'}):'本地测试已准备好'
    yield {type:'block-start',index:0,blockType:'text'}
    yield {type:'text-delta',index:0,text}
    yield {type:'block-end',index:0,block:{type:'text',text}}
    yield {type:'finish',reason:{kind:'stop'}}
  })
  ctx.on('agent/created',({agent})=>{owner=agent})
  const call=async (name,args={})=>{
    const batch=await ctx.tools.execute({
      calls:[{type:'tool-call',name,id:'smoke-'+name,arguments:JSON.stringify(args)}],
      signal:AbortSignal.timeout(10000),agent:owner
    })
    const r=batch.results[0].result
    return r.isError ? {error:r.error.message} : r.value
  }
  const timer=setTimeout(async()=>{
    const result={}
    try {
      if(label==='preset'){
        for(let i=0;i<120&&!owner?.session.requestHeader()?.config;i++)await wait(50)
        result.configured=!!owner?.session.requestHeader()?.config
      }
      result.preset=owner && ctx.get('agentPresets')?.composedPreset(owner.ctx)
      if(owner) result.providers=[!!ctx.get('llm'),!!ctx.get('userQuestions')]
      result.before=await call('guardian_status')
      if (label==='preset' && process.env.GUARDIAN_LAB_INDEX) {
        const target=process.env.GUARDIAN_LAB_INDEX
        const lookup=async args=>{
          const value=await call('plugin_market',args)
          if(typeof value!=='string')throw Error('Market read failed: '+JSON.stringify(value))
          return JSON.parse(value)
        }
        const indexes=await lookup({action:'list_indexes'})
        if(!indexes.indexes.some(x=>x.url===target))throw Error('Missing test market')
        const queries=['肥鱼魔王护','Fatfish Guard','DSH 打不开','风险确认','插件回滚','offline rescue','creator mode','Neil']
        for(const query of queries) {
          const page=await lookup({action:'list_plugins',target,query})
          const first=page.entries[0]
          if(page.total!==1 || first?.name!=='@local/dsh-guardian' || first.title!=='Fatfish Guard' ||
            first.author!=='Neil' || !first.description?.includes('DeepSeek Harness'))throw Error('Missing listing for '+query)
        }
        const negative=await lookup({action:'list_plugins',target,query:'music charts'})
        if(negative.total!==0)throw Error('Unrelated match')
        const version=await lookup({action:'list_versions',target,name:'@local/dsh-guardian'})
        result.market={queries:queries.length,version:version.defaultVersion,spec:version.versions[0].install.target}
      }
      if (label==='enable') {
        result.protected=await call('plugin_manager',{action:'remove_bundle',target:'@local/guardian-example'})
        result.toggle=await call('plugin_manager',{action:'set_bundle',target:'@local/guardian-example',enabled:true})
      }
      if (label==='preset') {
        // This bundle deliberately does not exist. Positive consent must reach
        // the native "not-removable" result and can never modify the fixture.
        const unavailable={action:'remove_bundle',target:'@local/guardian-not-installed'}
        result.declined=await call('plugin_manager',unavailable)
        result.authorized=await call('plugin_manager',unavailable)
        result.toggle=await call('plugin_manager',{action:'install_bundle',target:join(process.cwd(),'待安装的插件'),approvedBuilds:['guardian-inert-fixture']})
        result.explanations=explanations
      }
      if (label==='toggle') {
        const row=(await ctx.pluginManager.listPlugins()).find(x=>x.moduleName==='@local/guardian-example')
        result.row=row?.entryId
        result.toggle=await call('plugin_manager',{action:'set_plugin',target:row?.entryId,enabled:false})
      }
      result.after=await call('guardian_status')
    }catch(err){result.failure=err.message}
    writeFileSync(output,JSON.stringify(result))
  },700)
  ctx.effect(()=>()=>clearTimeout(timer))
}
