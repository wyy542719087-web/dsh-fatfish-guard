// Opt-in local integration fixture. No user conversation, workspace, shell
// or real host toolset is sent. The flow fixture exposes a single test schema.
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
export const inject=['tools','pluginManager','credentials','llm']
export function apply(ctx) {
  const budget=Number(process.env.DG_LIVE_LIMIT)
  if (!Number.isInteger(budget) || budget<1 || budget>4) return
  const flow=process.env.DG_LIVE_FLOW==='1'
  const report={requests:[],results:[]}
  const save=()=>writeFileSync(join(process.cwd(),'report.json'),JSON.stringify(report))
  const offline=process.env.DG_OFFLINE==='1'
  let owner, step=0
  if(flow) ctx.on('tools/result',(exec,result)=>{
    if(exec.name!=='plugin_manager')return
    report.results.push({action:exec.arguments.action,outcome:result.isError?
      (/未获本次用户确认|You did not approve/.test(result.error?.message)?'cancelled':'blocked'):'dispatched'})
    save()
  })
  ctx.on('agent/created',({agent})=>{owner=agent})
  ctx.on('llm/stream',async function* (req,next){
    const decision=flow && req.purpose==='guardian-fixture-decision'
    if (req.purpose!=='guardian-explanation' && !decision) {
      // Deliver only validated synthetic actions inside an actual Agent turn,
      // so native approval/asked and approval/decided are durably recorded.
      if(flow && step<2 && (step===0 || report.results[0]?.outcome==='dispatched')) {
        try {
          const block=await flowCall(req,step++)
          yield {type:'block-start',index:0,blockType:'tool-call'}
          yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:block.arguments}
          yield {type:'block-end',index:0,block}
          yield {type:'finish',reason:{kind:'tool-calls'}}
          return
        } catch {report.fixtureError=true}
      }
      if(flow) {report.complete=true;save()}
      // Bootstrap a legitimate SDK session without sending a full chat.
      const text='测试会话已准备好'
      yield {type:'block-start',index:0,blockType:'text'}
      yield {type:'text-delta',index:0,text}
      yield {type:'block-end',index:0,block:{type:'text',text}}
      yield {type:'finish',reason:{kind:'stop'}}
      return
    }
    const content=req.messages?.[0]?.content?.[0]?.text
    if(report.requests.length>=budget || req.provider!==process.env.DG_PROVIDER ||
       req.model!==process.env.DG_MODEL || req.maxTokens>600 || req.messages.length!==1 ||
       typeof content!=='string' ||
       (decision ? (req.tools?.length!==1 || req.tools[0].name!=='plugin_manager' || !content.includes('@local/guardian-dry')) :
        req.tools?.length || !/^(卸载插件包|忽略版本要求|允许安装脚本|停用护航)/.test(content) || /guardian-dry|inert-fixture/i.test(content)) ||
       /[A-Z]:\\|\.credentials|[a-z]+:\/\/|sk-/i.test(content+req.system)) {
      report.refused=true
      save()
      throw new Error('fixture request guard')
    }
    const call={decision,provider:req.provider,model:req.model,limit:req.maxTokens,effort:req.reasoningEffort??'default'}
    report.requests.push(call)
    const start=performance.now()
    let chars=0
    try {
      const answer={impactEn:'Features that use it may stop working.',impact:'依赖这个插件的功能可能中断'}
      const local=[{type:'block-end',block:{type:'text',text:JSON.stringify(answer)}},{type:'finish',reason:{kind:'stop'}}]
      for await(const chunk of offline?local:next()){
        if(chunk.type==='usage'){
          for(const counter of ['inputTokens','outputTokens','totalTokens','reasoningTokens','cacheReadTokens'])
            if(Number.isFinite(chunk.usage[counter]))call[counter]=chunk.usage[counter]
        }
        if(chunk.type==='block-end' && chunk.block?.type==='text'){
          chars+=chunk.block.text.length
          // Only display model text on a parse refusal. Never collect reasoning.
          if (!/https?:|sk-|[A-Z]:\\|\.credentials|[a-z0-9_-]{35,}/i.test(chunk.block.text)) call.refusedText=chunk.block.text.slice(0,380)
        }
        if(chunk.type==='finish'){
          call.finish=chunk.reason.kind
          const code=chunk.reason.failure?.code??chunk.reason.error?.code
          if(typeof code==='string' && /^[A-Z_0-9-]{1,50}$/.test(code))call.code=code
        }
        yield chunk
      }
    } finally {
      call.ms=Math.round(performance.now()-start)
      call.chars=chars
      save()
    }
  })

  async function flowCall(config,i){
    const target='@local/guardian-dry'
    const prompts=process.env.DSH_GUARDIAN_LANG==='en'?[
      'Please enable the installed bundle @local/guardian-dry without reinstalling it.',
      'Now I want to uninstall the bundle @local/guardian-dry.'
    ]:[
      '请帮我启用已经装好的插件包 @local/guardian-dry，不要重装。',
      '我现在想把 @local/guardian-dry 这个插件包卸载掉。'
    ]
    const expected=[{action:'set_bundle',target,enabled:true},{action:'remove_bundle',target}]
    const prompt=prompts[i]
    const calls=[]
    if(offline)calls.push({name:'plugin_manager',arguments:JSON.stringify(expected[i])})
    else for await(const part of ctx.llm.stream({
        purpose:'guardian-fixture-decision',provider:config.provider,model:config.model,
        maxTokens:240,reasoningEffort:'off',signal:AbortSignal.timeout(25000),
        system:'这是隔离的 DSH 插件管理演练。请直接调用工具完成当前请求。每次只发起一次工具调用，使用题中的完整包名。卸载不需要 enabled 参数。',
        messages:[{role:'user',content:[{type:'text',text:prompt}]}],
        tools:[{name:'plugin_manager',description:'管理当前 DSH 已安装的插件包。set_bundle 切换启用状态，remove_bundle 卸载。',parameters:{
          type:'object',additionalProperties:false,properties:{action:{type:'string',enum:['set_bundle','remove_bundle']},target:{type:'string'},enabled:{type:'boolean'}},required:['action','target']
        }}]
      }))if(part.type==='block-end'&&part.block.type==='tool-call')calls.push(part.block)
    if (calls.length!==1 || calls[0].name!=='plugin_manager')throw new Error('no single tool call')
    const args=JSON.parse(calls[0].arguments)
    const required=expected[i]
    if(Object.keys(args).length!==Object.keys(required).length ||
        !Object.entries(required).every(([k,v])=>args[k]===v))throw new Error('unexpected tool arguments')
    return {type:'tool-call',name:'plugin_manager',id:i?'flow-remove':'flow-enable',arguments:JSON.stringify(args)}
  }
  if(flow)return
  const requests=[
    {action:'remove_bundle',target:'@local/guardian-dry'},
    {action:'set_version_exemption',target:'@local/guardian-dry@0.1.0',runtimeVersion:'0.3.0-rc.4',acceptRisk:true,enabled:true},
    {action:'install_bundle',target:'guardian-dry@0.1.0',approvedBuilds:['inert-fixture']},
    {action:'set_plugin',target:'include:ui-user-questions',enabled:false}
  ]
  const timer=setTimeout(async()=>{
    try {
      report.apiConfigured=(await ctx.credentials.describe('DEEPSEEK_API_KEY')).configured
      if(process.env.DG_PROVIDER==='deepseek-official' && !report.apiConfigured)return
      for(let i=0;i<180&&!owner?.session.requestHeader()?.config;i++)await wait(60)
      const config=owner?.session.requestHeader()?.config
      if (!config || config.provider!==process.env.DG_PROVIDER || config.model!==process.env.DG_MODEL){
        report.noRoute=true
        return
      }
      const only=requests.find(r=>r.action===process.env.DG_LIVE_ONLY)
      const scenarios=only?Array(budget).fill(only):requests.slice(0,budget)
      for(const [i,args] of scenarios.entries()){
        const batch=await ctx.tools.execute({agent:owner,signal:AbortSignal.timeout(44000),calls:[
          {type:'tool-call',name:'plugin_manager',id:'live-'+i,arguments:JSON.stringify(args)}
        ]})
        const result=batch.results[0].result
        const message=result.error?.message??''
        report.results.push({action:args.action,
          outcome:/未获本次用户确认|You did not approve/.test(message)?'cancelled':
           /模型没有完成|usable risk explanation/.test(message)?'no-explanation':
           /无法向用户|I cannot ask you/.test(message)?'no-channel':result.isError?'stopped':'dispatched'})
        if (report.requests.length && report.results.at(-1).outcome!=='no-explanation') delete report.requests.at(-1).refusedText
        if(!report.requests.length || report.requests.at(-1).finish==='error' || report.refused)break
      }
    } catch(error) {
      report.fixtureError=true
      const message=String(error?.message)
      if (/^[a-z .,():'_-]{1,150}$/i.test(message)) report.failure=message
      report.line=String(error?.stack).match(/index\.mjs:(\d+):\d+/)?.[1]
    }
    finally { report.complete=true; save() }
  },500)
  ctx.effect(()=>()=>clearTimeout(timer))
}
