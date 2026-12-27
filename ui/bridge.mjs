// Embedded with the release's own rescue modules. A new process handles
// each preview and each explicitly confirmed, ID-bound change. No network.
import { createHash } from 'node:crypto'
import { lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { running, locate } from './rescue.mjs'
import { status, restore } from './storage.mjs'
import { notice, reason, words } from './messages.mjs'

async function input() {
  let raw=''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) {
    raw+=chunk
    if(raw.length>8192)throw Error()
  }
  return JSON.parse(raw)
}

function serve(req,lang) {
  const t=words(lang)
  const root=join(process.env.LOCALAPPDATA,'DSH-Guardian')
  if(!lstatSync(root).isDirectory() || typeof req.folder!=='string' ||
     !/^[a-z0-9_-]{1,28}-[a-f0-9]{12}$/i.test(req.folder))throw Error()
  const vault=join(root,req.folder)
  if(dirname(resolve(vault))!==resolve(root) || !lstatSync(vault).isDirectory())throw Error()
  const dir=locate(vault)
  const actual=realpathSync.native(dir)
  const key=createHash('sha256').update(actual).digest('hex').slice(0,12)
  if(!req.folder.endsWith('-'+key))throw Error()
  const profile=[basename(dirname(dirname(dir))),basename(dir)].join(' / ').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,'')
  const {items}=status(dir,vault)
  const row=items[0]
  if (!row) return {state:'empty',profile}
  const detail={profile,id:row.id,target:row.target,at:row.at,action:row.action,kind:row.kind,enabled:row.enabled,legacy:row.legacy}
  const offline=()=>{
    if (running(vault) || locate(vault)!==dir || realpathSync.native(dir)!==actual)
      throw new Error('实例状态已变化，请退出 DSH 后再试。')
  }
  if (running(vault))return {...detail,state:'busy'}
  if (!row.ready)return {...detail,state:'blocked',reason:reason(row,lang)}
  if(req.op==='preview')return {...detail,state:'ready'}
  if(req.op!=='undo' || req.confirmed!==true || row.id!==req.id)
    return {...detail,state:'blocked',reason:t('最近一步变了。重新检查后再决定。','The latest change is different. Check it again before deciding.')}
  offline()
  try { restore(dir,vault,row.id,offline) }
  catch(error) {
    // A failed post-write check is not evidence of a clean rollback.
    return {...detail,state:'unknown',reason:notice(error,lang)}
  }
  return {...detail,state:'done'}
}

let lang='en'
try {
  const req=await input()
  if(req.lang==='zh')lang='zh'
  process.stdout.write(JSON.stringify(serve(req,lang)))
} catch(error) {
  process.stdout.write(JSON.stringify({state:'blocked',reason:notice(error,lang)}))
}
