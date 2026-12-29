# Fatfish Guard · 肥鱼魔王护

## 0.2.2

- 支持 DSH Web 0.4.0-rc.1 和 0.4.0-rc.2，保留对 0.3.0-rc.4 和 0.3.0-rc.5 的支持。
- `guardian_status` 显示当前加载的版本，方便安装或升级后核对。
- 修复窗口关闭时可能触发的后台刷新异常。读取中关闭会先清理临时文件，撤销中关闭会等结果显示后再由你关闭。
- 补充升级、卸载和自定义索引说明。增加卸载后旧记录拒绝覆盖、换目录重装和版本检查测试。

- Added support for DSH Web 0.4.0-rc.1 and 0.4.0-rc.2. Retested 0.3.0-rc.4 and 0.3.0-rc.5.
- `guardian_status` now reports the loaded version so you can check an install or update.
- Fixed a window update race during shutdown. Closing during a read waits for cleanup. During undo, the window stays open to show the result.
- Added update, removal and index instructions. Added tests for version checks, reinstalling from a different folder and rejecting stale records after uninstall.

## 0.2.1

- Windows 救援窗口、程序图标和 DSH 插件图标统一使用鲸鱼娘形象。
- 简化中英文救援窗口和安装说明，明确显示插件、变更时间和撤销影响。
- 更新「查看撤销详情」和「确认撤销」的按钮文字。还原插件设置后，需重新打开 DSH 验证启动情况。

- Added a whale-girl illustration and matching Windows and DSH icons.
- Simplified the rescue window and setup guide in both languages. The window shows the plugin, time and effect of undo.
- Clarified the **Review undo** and **Confirm undo** steps. After restoring settings, reopen DSH to check that it starts.

## 0.2.0

- 新增 Windows 离线救援窗口、演练、中英文插件详情和可选索引。兼容 0.1.0 的本机记录。
- 加强风险确认和还原前的配置检查。安装脚本的长期授权无法通过撤销开关收回。

- Added the Windows rescue app, demo, bilingual plugin details and optional index. Local records from 0.1.0 remain supported.
- Improved risk prompts and checks before recovery. Undoing a switch cannot revoke lasting script permissions.

## 0.1.0

本地原型，提供启停记录、风险确认和独立撤销。

Local prototype with activation history, risk confirmation and standalone undo.
