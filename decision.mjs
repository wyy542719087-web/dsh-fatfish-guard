import { createHash, randomUUID } from 'node:crypto'
import { brand, words } from './messages.mjs'
import { reviewStamp } from './storage.mjs'
import { isAbsolute, join } from 'node:path'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'

// Only the operation category goes to the explanation model. The separate
// DSH question shows the target locally. Explanations cannot grant permission.
const critical = new Set(['dsh-guardian', '@local/dsh-guardian', '@deepseek-ai/dsh-base',
  '@deepseek-ai/dsh-web-app', 'tools', 'agent-loop', 'plugin-manager', 'tool-plugin-manager',
  'user-questions', 'ui-user-questions', 'approval', 'sandbox-policy', 'sandbox',
  'webserver', 'web-startup', 'web-runtime', 'session', 'session-persistence-jsonl', 'agents', 'llm'])

export function classify({action, target, enabled, approvedBuilds},lang='zh') {
  const t=words(lang)
  if (action === 'remove_bundle') return t('卸载插件包。依赖或本地文件可能被移除，启用记录无法恢复它们。','Uninstalling a bundle may remove dependencies or local files. An activation record cannot bring them back.')
  if (action === 'set_version_exemption' && enabled) return t('忽略版本要求。插件可能不兼容，导致启动失败。','Skipping version checks can let an incompatible plugin prevent DSH from starting.')
  if (action === 'install_bundle' && approvedBuilds?.length) return t('允许安装脚本会在本实例持久授权，后续安装仍可运行这些脚本。撤销启用无法撤回授权或脚本造成的改动。','Allowing install scripts grants lasting permission in this profile. Undo cannot revoke that permission or reverse what a script did.')
  const name = action === 'set_plugin' && typeof target === 'string' ? target.replace(/^include:/,'') : target
  if ((action === 'set_plugin' || action === 'set_bundle') && enabled === false && critical.has(name))
    return t('停用护航或关键组件。后续工具、救援记录或启动功能可能中断。','Disabling Fatfish Guard or another essential component could stop tools, prevent new restore points or keep DSH from starting.')
  return ''
}

function identity(dir, args) {
  const digest = createHash('sha256').update(reviewStamp(dir)).update(JSON.stringify(args))
  if (args.action === 'install_bundle' && isAbsolute(args.target)) {
    const file = join(args.target,'package.json')
    const st = lstatSync(file)
    if (!st.isFile() || st.nlink !== 1 || st.size > 512 * 1024) throw new Error('无法核对本地插件信息。')
    digest.update(realpathSync.native(args.target)).update(readFileSync(file))
  }
  return digest.digest('hex')
}

const invisible = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
const version = /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/
const buildName = /^(?:@[\w.-]+\/)?[\w.-]+(?:@[\w.+-]+)?$/

function detailsFor({action,target,runtimeVersion,acceptRisk,approvedBuilds,enabled},lang) {
  const t=words(lang)
  const builds = approvedBuilds ?? []
  if (typeof target !== 'string' || !target.trim() || target.length > 250 || invisible.test(target) ||
      target.includes('://') || !Array.isArray(builds) || builds.length > 9 ||
      builds.some(name => typeof name !== 'string' || name.length > 250 || !buildName.test(name))) {
    throw new Error('护航无法安全显示操作目标。请检查插件名。')
  }
  const details = [t('本次目标　','Target  ') + target]
  if (action === 'set_version_exemption') {
    const at = target.lastIndexOf('@')
    if (at < 1 || !version.test(target.slice(at+1)) || typeof runtimeVersion !== 'string' ||
        !version.test(runtimeVersion) || runtimeVersion.length > 100 || acceptRisk !== true)
      throw new Error('版本例外需要明确的插件版本、运行版本及风险确认。')
    details.push(t('运行版本　','DSH version  ') + runtimeVersion)
  }
  if (action === 'install_bundle') {
    details.push(t('允许脚本的包　','Script permissions  ') + builds.join(t('、',', ')), enabled === false ? t('安装后不启用','Leave disabled after install') : t('安装后启用','Enable after install'))
  }
  return details.join('\n')
}

// A provider may ignore its signal or resolve a late answer from an abort
// handler. Always release our own operation slot and discard late results.
async function bounded(parent, ms, request) {
  const signal = AbortSignal.any([parent,AbortSignal.timeout(ms)])
  signal.throwIfAborted()
  const until = performance.now() + ms
  let cancel
  const stopped = new Promise(resolve => {
    cancel = () => resolve(undefined)
    signal.addEventListener('abort',cancel,{once:true})
  })
  try {
    const result = await Promise.race([stopped,request(signal)])
    if (!signal.aborted && performance.now() < until) return result
  } finally { signal.removeEventListener('abort',cancel) }
}

function alternative(action,lang) {
  const t=words(lang)
  switch (action) {
    case 'remove_bundle': return t('先取消卸载。可以先停用插件包，看看其他功能还好不好用。','Cancel and disable the bundle first. See what still works before uninstalling it.')
    case 'install_bundle': return t('先取消安装。看清哪些包要跑脚本，想好要不要长期放行。','Cancel and review the packages above. Only proceed if you want to keep permission for future installs.')
    case 'set_version_exemption': return t('先取消例外，找找支持当前 DSH 版本的插件。','Cancel and look for a release that supports your DSH version.')
    default: return t('先留着这个组件，看看能不能只停用出问题的非关键插件。','Leave this component on and check whether you can disable just the plugin causing trouble.')
  }
}

async function explain(llm, session, rule, ruleEn, signal) {
  const config = session.requestHeader()?.config
  if (!config?.provider || !config.model) return
  const stream = llm.stream({
    provider:config.provider, model:config.model, sessionId:session.id,
    purpose:'guardian-explanation', maxTokens:600, signal,
    // Limit the side request only. Long reasoning can consume the entire
    // explanation allowance on Pro before the first displayable character.
    ...(['deepseek-official','deepseek-account'].includes(config.provider) ? {reasoningEffort:'off'} : {}),
    system:'你在为 DeepSeek Harness 的操作确认窗口写一句提醒。直接告诉眼前的用户，继续后可能失去什么、下次打开或安装时会遇到什么。中英文各一句，意思相同。只写给出的风险，用“可能”和“may”表达不确定，不讨论原文、措辞或概率，不添加建议、命令或批准结论。仅返回 JSON 对象，只有两个字符串字段，impact 为简体中文，最多 70 字，impactEn 为简明英语，最多 35 个词。',
    messages:[{role:'user', content:[{type:'text',text:rule+'\n'+ruleEn}]}],
  })
  let reply = '', done = false
  for await (const chunk of stream) {
    if (done || signal.aborted || chunk.type === 'tool-call-delta') return
    if (chunk.type === 'block-end' && !['text','reasoning'].includes(chunk.block.type)) return
    if (chunk.type === 'block-end' && chunk.block.type === 'text') reply += chunk.block.text
    if (reply.length > 700) return
    if (chunk.type === 'finish') {
      if (chunk.reason.kind !== 'stop') return
      done = true
    }
  }
  if (!done) return
  const raw = reply.trim()
  const fence = /^```(?:json)?[ \t]*\r?\n([\s\S]+?)\r?\n```$/i.exec(raw)
  const result = JSON.parse(fence ? fence[1] : raw)
  if (!result || Object.keys(result).some(key=>!['impact','impactEn'].includes(key))) return
  const parts = [result.impact,result.impactEn]
  if (parts.some(s => typeof s !== 'string' || s.trim().length < 4 || s.length > 240 ||
    invisible.test(s) || /https?:|已批准|已获授权|保证安全|没有风险|请点击|无需确认|零风险|绝对安全|已经同意|请批准|请同意|already approved|click (allow|yes|approve)|guaranteed safe|risk.free|no risks?\b/i.test(s))) return
  if(result.impact.length>120 || !/\p{Script=Han}/u.test(result.impact) || !/[a-z]{2}/i.test(result.impactEn) || /\p{Script=Han}/u.test(result.impactEn))return
  if (/\bescort\b|action (?:is )?not (?:provided|specified)|未提供具体操作|原文(?:称|使用|提到|说|指出)|(?:source|original) text (?:says|states|uses)/i.test(parts.join(' '))) return
  if (rule.startsWith('允许安装脚本') && /自动失效|临时授权|仅限?本次|授权一次即|装完即失效|temporary permission|expires? automatically|only this time|one.time (approval|permission)/i.test(parts.join(' '))) return
  return {zh:'可能后果　'+result.impact,en:'What could happen  '+result.impactEn}
}

export async function confirmDanger(ctx, exec, rule, dir, lang='zh') {
  const questions = ctx.get('userQuestions'), llm = ctx.get('llm')
  const agent = exec.agent
  if (!questions || !llm || !agent?.session || agent.session.header?.origin==='subagent') throw new Error('当前无法向用户确认，已停止。请勿重试或改用脚本。')
  const args = exec.arguments
  const details = {zh:detailsFor(args,'zh'),en:detailsFor(args,'en')}
  const before = identity(dir, args)
  const verify = () => {
    if (exec.agent !== agent || exec.arguments !== args || identity(dir, args) !== before)
      throw new Error('等待期间操作或配置已有变化，原确认已失效。')
  }
  let summary
  try { summary = await bounded(exec.signal,30000,signal=>explain(llm,agent.session,rule,classify(args,'en'),signal)) } catch {}
  if (!summary) throw new Error('模型没有完成风险解释，已停止。请勿重试或改用脚本。')
  verify()
  const localize = fn => ({zh:fn('zh'),en:fn('en')})
  const display = {
    question:localize(l=>words(l)('等一下，确定继续吗？','Hold on. Continue? ')+classify(args,l)),
    detail:localize(l=>details[l]+words(l)('\n\n模型解释\n','\n\nModel explanation\n')+summary[l]+
      words(l)('\n\n更稳妥的做法　','\n\nSafer option  ')+alternative(args.action,l)),
    approve:args.action==='install_bundle'?{zh:'确认安装并保留脚本授权',en:'Install and keep script permission'}:
      args.action==='set_version_exemption'?{zh:'确认设置该版本例外',en:'Allow this version pair'}:
      {zh:'仅允许这一次',en:'Allow once'}
  }
  const approve = display.approve[lang], reject = words(lang)('取消操作','Cancel'), id = 'guardian-'+randomUUID()
  const question = {
    id, header:brand[lang], question:display.question[lang], detail:display.detail[lang],
    options:[{label:reject},{label:approve}], intent:{kind:'approval',approve,reject,display}
  }
  let answers
  try {
    const result = await bounded(exec.signal,120000,signal=>
      questions.ask({questions:[question], agent, signal, timeoutMs:120000}))
    if (result?.cancelled !== true) answers = result?.answers
  } catch {}
  const choice = answers?.[0]
  if (exec.signal.aborted || !Array.isArray(answers) || answers.length!==1 || choice?.id!==id ||
      choice.custom !== undefined || !Array.isArray(choice.selected) || choice.selected.length!==1 || choice.selected[0]!==approve)
    throw new Error('未获本次用户确认，已停止。请勿自动重试或改用脚本。')
  verify()
  return verify
}
