# 肥鱼魔王护 · Fatfish Guard

简体中文 | [English](README.md) · [Windows 下载](https://github.com/wyy542719087-web/dsh-fatfish-guard/releases/tag/v0.2.2) · [更新记录](https://github.com/wyy542719087-web/dsh-fatfish-guard/blob/main/CHANGELOG.md) · [反馈问题](https://github.com/wyy542719087-web/dsh-fatfish-guard/issues/new/choose)

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的插件启停记录与离线恢复工具，适用于 Windows 下的 DSH Web。

在创造模式下，Agent 每次启用或停用插件，肥鱼魔王护都会保存改动前的开关状态。如果启用新插件后 DSH 无法启动，双击 **DSH 打不开？点我** 即可查看并撤销最近一次操作。

> 需要事先安装并启用肥鱼魔王护。只记录 Agent 通过 `plugin_manager` 修改的插件开关。手动在插件页操作、执行命令或直接修改配置文件都不会生成记录。

![离线恢复示例](docs/images/rescue-zh.png)

上图中，Agent 刚启用了 `mini-counter`。确认撤销后，`mini-counter` 会被停用，插件文件仍保留在本机。

## 安装

1. 下载 [Fatfish-Guard-0.2.2-Windows.zip](https://github.com/wyy542719087-web/dsh-fatfish-guard/releases/download/v0.2.2/Fatfish-Guard-0.2.2-Windows.zip)，解压到固定目录。
2. 打开解压后的 **plugin** 文件夹，复制资源管理器地址栏里的路径。这一级目录下应能看到 `package.json`。
3. 在 DSH 打开 **插件 → 添加插件 → 安装第三方插件**，粘贴路径，安装并启用，按提示重启。

### 验证安装

重启后，在 DSH 对话里试一下。

> 调用 guardian_status，查看肥鱼魔王护的版本和最近一次插件变更。

返回 `肥鱼魔王护 v0.2.2` 表示插件已加载。首次安装显示 0 份存档。

没有存档时，双击解压目录里的 **DSH 打不开？点我**，点 **演练一次**，可以用示例插件模拟撤销。演练不会修改 DSH 配置。

## 离线恢复

1. 先在启动器里停止 DSH，或关闭运行 DSH 的服务窗口。只关浏览器标签页不会停止服务。
2. 双击 **DSH 打不开？点我**。有多套 DSH 配置时，在窗口上方选择要恢复的那一套。
3. 核对插件名和操作时间，点 **查看撤销详情**。检查还原后插件会启用还是停用，再点 **确认撤销**。
4. 提示 **已还原插件设置** 后，重新启动 DSH。

每套配置保留最近 5 条记录，**只能撤销最后一步**。例如先启用 A，再启用 B，撤销后只会停用 B。再次撤销会重新启用 B。

| 窗口提示 | 处理方法 |
| --- | --- |
| 暂无可撤销的记录 | 确认选对了配置，并检查上次操作是否由 Agent 通过插件管理工具执行。 |
| DSH 正在运行 | 停止对应的 DSH 服务，再点「重新检查」。 |
| 无法撤销 | 配置可能有后续修改。请保留现有文件，按窗口提示排查，避免覆盖新设置。 |
| 找不到 Node.js | 检查 DSH 使用的 Node.js 是否还在原位置。 |

## 哪些操作会要求确认

Agent 卸载插件、跳过版本检查、允许安装脚本运行，或停用指定的关键组件前，会调用当前模型说明影响，再由你确认。取消、超时或说明生成失败，都会中止本次操作。DSH 自身的权限检查仍然生效。

撤销只恢复插件开关，不改聊天和项目文件。已卸载的插件、旧版本、依赖、启动脚本和迁移的文件都无法通过它恢复。安装脚本的运行权限可能长期有效，撤销启用不会收回这项权限。

## 更新与卸载

在 **插件 → 已安装** 中卸载肥鱼魔王护，按提示重启。更新时将新版解压到另一个目录，再按安装步骤操作。

卸载后本机记录仍会保留。插件列表变化后，已有记录可能无法撤销。**如果 DSH 已经无法启动，请先恢复，再更新。**

## 存储与模型调用

- 存档在 `%LOCALAPPDATA%\DSH-Guardian`。每套配置的记录文件最多 4 MiB，替换期间两份合计最多 8 MiB，另有少量救援文件。
- 存档可能包含未加密的配置片段。密钥检测可能遗漏，反馈问题时请勿上传配置、存档、密钥或完整日志。
- 普通启停不额外调用模型。生成风险说明可能产生模型费用。这次额外请求只发送预设的风险描述，不附带聊天、路径或配置原文。离线恢复无需 API Key。

## 通过插件索引安装

从本地文件夹安装可跳过本节。

在 **插件 → 实验性插件** 中启用 **自定义插件索引**，打开 **发现 → 添加索引源**，填入以下地址。

`https://raw.githubusercontent.com/wyy542719087-web/dsh-fatfish-guard/main/market/index.json`

添加后搜索「肥鱼魔王护」。该索引由 Neil 维护，通过 Git 安装指定版本。Windows 救援程序需从[发布页](https://github.com/wyy542719087-web/dsh-fatfish-guard/releases/tag/v0.2.2)单独下载。

### 从 Git 安装（可选）

下面的命令只安装插件。图形救援程序在 [Windows 压缩包](https://github.com/wyy542719087-web/dsh-fatfish-guard/releases/tag/v0.2.2) 里，尚未签名。如果已经用压缩包安装过插件，请跳过这一步。

```sh
dsh plugin --profile web add git+https://github.com/wyy542719087-web/dsh-fatfish-guard.git#62c25516c6574190129522d31bcadeec77b8c983
```

本项目授权 [DSH Plugin](https://dsh-plugin.org/) 收录本仓库，并在该站展示插件信息。

## 兼容性

- 实测环境为 Windows 11、Node.js 24.22.3、DSH Web 0.3.0-rc.4、0.3.0-rc.5、0.4.0-rc.1、0.4.0-rc.2。暂不支持 Electron 桌面版。
- 请保留 DSH 使用的 Node.js。救援程序需要 Node.js 24.2 或更新版本和 .NET Framework 4.x。中英文程序功能相同，均未签名，Windows 可能提示未知发布者。[SHA-256 校验文件](https://github.com/wyy542719087-web/dsh-fatfish-guard/releases/download/v0.2.2/SHA256SUMS.txt)

Neil · [MIT](https://github.com/wyy542719087-web/dsh-fatfish-guard/blob/main/LICENSE) · 独立社区插件，与 DeepSeek 官方无隶属关系。

本版插画由 AI 生成，灵感来自上善无形、ZipZipPipe 的 DeepSeek 鲸鱼娘形象和《三角洲行动》玩家的护航文化。
