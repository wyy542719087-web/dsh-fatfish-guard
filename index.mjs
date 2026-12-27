import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { begin, finish, status } from './storage.mjs'
import { prepare, markActive, checkRescue } from './rescue.mjs'
import { brand, language, notice, reason, words } from './messages.mjs'
import { classify, confirmDanger } from './decision.mjs'

export const inject = ['profileContext', 'tools']
const recorded = new Set(['install_bundle','set_bundle','set_plugin'])

function homeFor(dir) {
  const base = process.platform === 'win32'
    ? process.env.LOCALAPPDATA || join(homedir(),'AppData','Local')
    : process.env.XDG_STATE_HOME || join(homedir(),'.local','state')
  const key = createHash('sha256').update(realpathSync.native(dir)).digest('hex').slice(0,12)
  const label=basename(dir).replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,28)
  return join(base,'DSH-Guardian',label+'-'+key)
}

const registryName = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/
const validName = value => typeof value==='string' && value.length<=214 && registryName.test(value)

function packageName(spec) {
  if (typeof spec !== 'string') return ''
  const at = spec.indexOf('@',1)
  const name = at<0 ? spec : spec.slice(0,at)
  if (validName(name) && (at<0 || /^[\w.+*^~<>=|-]+$/.test(spec.slice(at+1)))) return name
  if (!isAbsolute(spec) || /^[\\/]{2}/.test(spec)) return ''
  try {
    const file = join(spec, 'package.json')
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.nlink!==1 || stat.size > 512*1024) return ''
    const name = JSON.parse(readFileSync(file,'utf8')).name
    return validName(name) ? name : ''
  } catch { return '' }
}

export function apply(ctx) {
  // The desktop host is Electron. It cannot serve as a standalone Node rescue runtime.
  if (process.versions.electron || ctx.profileContext.name==='desktop') return
  let vault
  try { vault=homeFor(ctx.profileContext.dir) } catch {}
  attach(ctx,vault)
}

// Register the host listener even if storage is unavailable. Never take down
// DSH because a rescue file is missing or the disk is full.
export function attach(ctx,vault) {
  const dir=ctx.profileContext.dir
  let active=false, startupError='', check
  try {
    if (!vault) throw new Error('未找到本机护航目录。')
    prepare(dir,vault)
    check=checkRescue(vault)
    const cleanup=markActive(vault,true)
    ctx.effect(()=>cleanup)
  } catch (err) { startupError=err }

  ctx.tools.register({
    name:'guardian_status',
    description:'肥鱼魔王护 / Fatfish Guard for DeepSeek Harness. Check plugin activation history, rollback availability and offline rescue. 查看启停存档和离线救援入口，只读。Use language zh or en to match the conversation.',
    parameters:{type:'object',properties:{language:{type:'string',enum:['zh','en'],description:'Response language / 回复语言'}},additionalProperties:false},
    output:{schema:{type:'string'},render:(_,value)=>[{type:'text',text:value}]},
    async execute(args={}) {
      const lang=language(args.language), t=words(lang)
      if (startupError) return t('护航尚未就绪。','I am not ready yet. ')+notice(startupError,lang)
      try {
        check()
        const {items,bytes}=status(dir,vault)
        const item=items[0]
        return [brand[lang]+t(' · 只看守 Agent 的 plugin_manager 操作',' · Watching agent calls to plugin_manager only'),
          t('本地存档 '+items.length+' 份，约 ','Local records  '+items.length+'  ·  ')+Math.ceil(bytes/1024)+' KiB',
          item ? t('最近变更 ','Last change  ')+item.target+t('。',' · ')+reason(item,lang) :
            t('鱼兜还是空的。还没有启用变更。','Nothing in the net yet. No activation changes recorded.'),
          process.platform==='win32'
            ? t('紧急救援请先完全退出 DSH 服务，双击解压目录里的「DSH 打不开？点我」。','For offline rescue, stop the DSH service and double-click “DSH won’t open – Click me” in the extracted folder.')
            : t('紧急救援请先完全退出 DSH 服务，再打开独立入口。','For offline rescue, stop the DSH service, then open rescue.'),
          process.platform==='win32' ? t('多套 DSH 时核对编号末六位  ','If you see multiple profiles, match the last six characters  ')+basename(vault).slice(-6) : join(vault,'rescue.mjs')].join('\n')
      } catch (err) { return t('无法读取护航记录。','I cannot read the history. ')+notice(err,lang) }
    }
  })

  ctx.on('tools/execute',async (exec,next)=>{
    if (exec.name!=='plugin_manager') return next()
    const lang=language(), t=words(lang)
    const failed=err=>new Error(t('未执行插件变更。','Plugin change stopped. ')+notice(err,lang))
    const args=exec.arguments ?? {}
    const rule=classify(args)
    const track=recorded.has(args.action)
    if ((args.action==='set_plugin' || args.action==='set_bundle' || args.action==='set_version_exemption') &&
        typeof args.enabled!=='boolean') throw new Error(t('请明确指定启用或停用。','Please specify enable or disable.'))
    if (!track && !rule) return next()
    if (exec.host) throw new Error(t('护航无法保存远端实例，已停止。','I cannot save a remote profile. Stopping here.'))
    if (active) throw new Error(t('正在处理另一笔插件变更，请稍后再试。','One change at a time. Wait for the previous one to finish.'))
    if (startupError && track) throw failed(startupError)
    active=true
    try {
      exec.signal.throwIfAborted()
      const target=args.action==='install_bundle' ? packageName(args.target) : args.target
      if (!target) throw new Error(t('无法确认插件身份，请使用本地插件目录的绝对路径或确切的包名。','I cannot identify the plugin. Use its exact package name or the full path to its local folder.'))
      if (args.action==='install_bundle' && ((args.enabled!==undefined && typeof args.enabled!=='boolean') ||
          (args.approvedBuilds!==undefined && !Array.isArray(args.approvedBuilds))))
        throw new Error(t('请检查安装选项和脚本授权清单。','Check the installation options and the list of allowed scripts.'))
      if (track && rule) {
        try { check(true) } catch (err) { throw failed(err) }
      }
      let verify
      try {
        if (rule) verify=await confirmDanger(ctx,exec,rule,dir,lang)
      } catch (err) { throw new Error(notice(err,lang)) }
      exec.signal.throwIfAborted()
      const verifyReview=()=>{try { verify?.() } catch (err) { throw failed(err) }}
      if (!track) { verifyReview(); return await next() }
      let tx
      try {
        check(true)
        tx=begin(dir,vault,{action:args.action,target,enabled:args.enabled})
      } catch (err) { throw failed(err) }
      try {
        verifyReview()
        return await next()
      } finally {
        try {
          if (finish(tx).conflict) throw new Error('同时检测到其他变化，不能撤销这次操作。')
        } catch (err) {
          throw new Error(t('插件操作可能已生效，但未能核实存档。不要自动重试。','The change may have taken effect. I could not verify the restore point. Do not retry automatically. ')+notice(err,lang))
        }
      }
    } finally { active=false }
  })
}
