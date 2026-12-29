# 参与开发 · Contributing

## 反馈问题

安装、卸载、离线恢复遇到问题，请[提交 Issue](https://github.com/wyy542719087-web/dsh-fatfish-guard/issues/new/choose)。请写明 DSH 和肥鱼魔王护的版本、最后一次操作、预期结果及实际提示。尤其请说明是 Agent 执行的操作，还是在插件页手动修改。

如果 DSH 已无法启动，不用为了复现再启用有问题的插件。请勿上传 API Key、聊天、配置、存档或完整日志。截图请先遮住用户名和本机路径。

## Report a problem

[Open an issue](https://github.com/wyy542719087-web/dsh-fatfish-guard/issues/new/choose) with the DSH and Fatfish Guard versions, what you did, what you expected and what you saw. Please mention whether the agent made the change or you used the plugin panel.

If DSH won’t start, please don’t enable the same plugin again to reproduce the problem. Keep API keys, chats, configuration, recovery records and full logs private. Hide usernames and local paths in screenshots.

## 开发环境 · Requirements

- Windows + PowerShell 7
- Node.js 24.2+ and npm
- .NET Framework 4.x C# compiler
- DSH integration tests only · Node.js compatible with the host and pnpm on PATH

插件本身没有第三方运行时依赖，不需要运行 `npm install`。0.2.2 的宿主联调使用 Node.js 24.22.3 和 pnpm 11.7.0。

The plugin has no third-party runtime dependencies. Skip `npm install`. Version 0.2.2 was tested with Node.js 24.22.3 and pnpm 11.7.0.

## 本地测试与构建 · Test and build

在仓库根目录运行以下命令。构建会检查两个语言版本、窗口布局、离线撤销、压缩包文件清单和校验值。已有的输出目录不会被覆盖，重复构建请换一个目录名。

Run these commands from the repository root. The build checks both languages, window layouts, offline recovery, ZIP contents and file hashes. Choose a different output folder for each build.

~~~powershell
npm.cmd test
.\test\release.ps1 -OutputDirectory dist\check-1
~~~

`NativeLab.exe` 是测试程序，不随插件分发。两个救援程序使用同一份可执行文件，文件名决定初始语言。

`NativeLab.exe` is a test program and stays out of the ZIP. Both rescue launchers use the same executable. The filename selects the initial language.

## DSH 联调 · DSH integration

将 `$base` 设置为 DSH 安装目录下 `node_modules\@deepseek-ai` 的绝对路径，将 `$tree` 设置为解压后的 Windows 发行包目录。先完成一次本地构建以生成 `NativeLab.exe`。联调使用临时配置，Web 和索引测试仅监听本机回环地址。

Set `$base` to the absolute path of the DSH installation’s `node_modules\@deepseek-ai` folder. Set `$tree` to the root of the extracted Windows ZIP. Build once to generate `NativeLab.exe`. Integration tests create throwaway profiles. Web and index tests listen on loopback only.

~~~powershell
$cli = Join-Path $base 'dsh\lib\bin.js'
$pkg = Join-Path $tree 'plugin'
$env:GUARDIAN_TEST_BUNDLE = $pkg
node --test "test/*.test.mjs"
node test/compatibility.mjs $base $pkg
node test/detail.mjs $base $pkg
node test/patch-matrix.mjs $base
node test/install-smoke.mjs $cli $pkg
node test/dsh-smoke.mjs $cli $pkg $tree market/index.json
node test/live-smoke.mjs --offline-flow $cli . 3 deepseek-flash deepseek-official $pkg
node test/live-smoke.mjs --offline-flow $cli . 3 deepseek-flash deepseek-official $pkg --english --deny-native
~~~

核对已发布的索引时，以对应标签下的文件为准。发布后 main 上的文档可能已经更新。以下命令以 0.2.2 为例，需要包含版本标签的 Git 仓库。

Verify the published index against its tagged source. Documentation on main may have changed since publication. This example uses 0.2.2 and requires a Git checkout with tags.

~~~powershell
git worktree add --detach ..\fatfish-0.2.2 v0.2.2
node test/market.mjs $base ..\fatfish-0.2.2 market/index.json
~~~

默认测试、构建和上面的 `--offline-flow` 都不使用真实模型。只有显式运行 `--live` 才会使用指定 DSH 环境的凭证服务，可能产生费用。请只用测试数据，不要提交个人配置或原始运行日志。

Default tests, the build and `--offline-flow` use no live model. Running `--live` explicitly uses credentials from the selected DSH environment and can incur charges. Use synthetic data and keep personal profiles and raw logs out of commits.
