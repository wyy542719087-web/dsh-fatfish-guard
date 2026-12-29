# 更新记录 · Changelog

## 0.2.2 · 2026-12-29

[GitHub Release](https://github.com/wyy542719087-web/dsh-fatfish-guard/releases/tag/v0.2.2)

- 适配 DSH Web 0.4.0-rc.1、0.4.0-rc.2，继续支持 0.3.0-rc.4、0.3.0-rc.5。
- `guardian_status` 现在会返回已加载的肥鱼魔王护版本。
- 修复读取存档时关闭救援窗口偶尔会报错的问题。

**English**

- Added support for DSH Web 0.4.0-rc.1 and 0.4.0-rc.2. Versions 0.3.0-rc.4 and 0.3.0-rc.5 remain supported.
- `guardian_status` now reports the loaded version of Fatfish Guard.
- Fixed an intermittent error when a background read finished after the rescue window closed.

## 0.2.1

- 更新救援窗口、Windows 程序图标和 DSH 插件图标，统一使用鲸鱼娘插画。
- 撤销前显示插件名、操作时间和还原后的启用状态。

**English**

- Updated the rescue window and both app icons with the whale-girl illustration.
- The undo preview now shows the plugin name, timestamp and resulting state.

## 0.2.0

- 新增 Windows 离线恢复窗口和演练模式，兼容 0.1.0 的存档。
- 新增中英文插件详情和 DSH 自定义插件索引。
- 增加恢复前的配置校验。确认安装脚本权限时，明确提示该权限可能持续生效。

**English**

- Added a Windows recovery app with a demo and support for 0.1.0 records.
- Added bilingual plugin details and a custom DSH index.
- Added checks for configuration changes before undo and a warning about persistent install script permissions.

## 0.1.0

首个本地版本，支持插件启停记录、风险确认和离线撤销。

Initial local build with activation history, confirmation prompts and offline undo.
