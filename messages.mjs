// Only known product messages may reach the user. Keep paths, raw OS errors
// and contents of unreadable configuration files off the chat transcript.
export const brand = {zh:'肥鱼魔王护',en:'Fatfish Guard'}
export function language(requested) {
  const name=requested || process.env.DSH_GUARDIAN_LANG || Intl.DateTimeFormat().resolvedOptions().locale
  return /^zh(?:[-_]|$)/i.test(name)?'zh':'en'
}
export const words = lang => (zh,en) => lang==='zh'?zh:en

const faults = new Map([
  ['发现链接或非常规文件，已停止。','The path points to a link or special file.'],
  ['文件超过护航容量，已停止。','This file is too large for a restore point.'],
  ['读取期间文件大小变化，已停止。','The file size changed during the read.'],
  ['配置编码无法安全还原。','The configuration is not valid UTF-8.'],
  ['护航目录必须为已存在的本地目录。','The profile and recovery folders must already exist on this computer.'],
  ['存档目录不能是链接。','The history folder cannot be a link.'],
  ['配置正在写入或不可写。请稍后重试。','The configuration is busy or read-only. Try again later.'],
  ['配置写入期间锁已变化，已停止。','The configuration lock changed during the update.'],
  ['存档损坏或属于其他实例，未执行恢复。','This history is damaged or belongs to a different profile. Nothing restored.'],
  ['存档容量不足。未清理旧版本。','No room for this restore point. Older records are intact.'],
  ['无法唯一定位启用列表，已停止。','A unique activation list could not be identified.'],
  ['还原结果超过可校验的容量，已停止。','The restored file would be too large to verify.'],
  ['无效的存档类型。','Unknown restore point type.'],
  ['配置可能含密钥，暂停本次改动，未复制配置。','The patch may contain credentials. No copy was made.'],
  ['无法读取启用列表。','The list of enabled bundles is unreadable.'],
  ['启用列表超过存档容量。','The activation list is too large to save.'],
  ['本次还包含其他修改，已停止自动撤销。','This operation changed multiple settings. A single change cannot be undone separately.'],
  ['操作尚未结束。','A change is still in progress.'],
  ['相关配置已有变化，已停止自动撤销。','Related settings have changed. Undo is paused to protect your edits.'],
  ['操作中断，无法确认改动范围。','The operation was interrupted. The changes could not be verified.'],
  ['配置后来有变化，为保护新内容已停止。','The settings have changed since this record was saved. Undo is unavailable.'],
  ['不支持的存档操作。','This operation cannot be recorded.'],
  ['无法确定插件名，护航已暂停。','The plugin could not be identified.'],
  ['开关值无效。','Choose either enable or disable.'],
  ['请等待上一次插件操作完成。','Wait for the previous plugin change to finish.'],
  ['操作期间目录发生变化。','The profile folder changed during this operation.'],
  ['当前操作与存档不一致。','The restore point does not match this operation.'],
  ['只能撤销最近一次变更。','Only the latest change can be undone.'],
  ['配置不可读取或包含敏感信息，已停止。','The settings are unreadable or may contain sensitive information.'],
  ['启用列表异常。','The activation list is invalid.'],
  ['补丁格式异常。','The patch format is invalid.'],
  ['救援目录或存档已变化，已停止。','The rescue folder or restore point changed.'],
  ['恢复期间出现并发修改，已停止。','The settings changed during recovery. Newer edits were preserved.'],
  ['写入后校验失败，请保留现场。','The final check failed. Keep the files as they are for inspection.'],
  ['救援文件异常，请重新准备救援入口。','Recovery files are invalid. Reinstall the rescue tool.'],
  ['独立救援只支持用 Node.js 运行的 DSH，桌面应用暂不支持。','Offline rescue requires DSH running on Node.js. Desktop is unsupported.'],
  ['救援需要绝对路径。','Recovery requires absolute paths.'],
  ['救援目录应为独立的本地目录。','Choose a separate local recovery folder.'],
  ['救援目录已绑定其他实例，已停止。','Another profile owns this rescue folder.'],
  ['救援副本不完整。','The rescue copy is incomplete.'],
  ['救援目录发生变化。','The rescue folder changed.'],
  ['救援副本不完整，下次插件变更前会尝试补齐。','A rescue file is missing. Fatfish Guard will try to replace it before the next plugin change.'],
  ['救援副本已变化，请检查后重新启动护航。','The rescue copy changed. Check it before restarting Fatfish Guard.'],
  ['原实例位置已变化，已停止。','The original profile has moved.'],
  ['实例状态已变化，请退出 DSH 后再试。','The profile is active or has moved. Exit DSH and check again.'],
  ['未找到本机护航目录。','Local recovery folder not found.'],
  ['同时检测到其他变化，不能撤销这次操作。','Another change occurred at the same time. Undo is unavailable.'],
  ['无法核对本地插件信息。','The local bundle could not be verified.'],
  ['护航无法安全显示操作目标。请检查插件名。','This target cannot be displayed safely. Check the package name.'],
  ['版本例外需要明确的插件版本、运行版本及风险确认。','A version exception requires the exact plugin and DSH versions and a risk acknowledgement.'],
  ['当前无法向用户确认，已停止。请勿重试或改用脚本。','I cannot ask you for permission here. Stop without retrying or using a script.'],
  ['等待期间操作或配置已有变化，原确认已失效。','The request or settings changed while you were deciding. That approval expired.'],
  ['模型没有完成风险解释，已停止。请勿重试或改用脚本。','The model did not provide a usable risk explanation. Do not retry or use a script.'],
  ['未获本次用户确认，已停止。请勿自动重试或改用脚本。','You did not approve this request. Stop without retrying or using a script.'],
])

export function notice(error,lang) {
  const message=typeof error==='string'?error:error?.message
  if (faults.has(message)) return lang==='zh'?message:faults.get(message)
  return words(lang)('请检查本机配置、救援文件、磁盘空间和权限。','Check the profile, rescue files, disk space and permissions.')
}

export function reason(item,lang) {
  if (!item.ready) return notice(item.reason,lang)
  if (lang==='zh') return item.reason
  const action=item.enabled===false?'disable':'enable'
  const text=item.action==='restore' ? 'Undoing the last restore may cause the same problem again.' :
    'You can undo the last '+action+' action.'
  return text+(item.legacy?' Older records can only check the target file.':'')
}
