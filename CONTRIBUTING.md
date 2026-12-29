# Helping the fish · 一起养鱼

## Report a problem · 遇到问题

Please include Windows, DSH and Node versions, the last plugin action, what you expected, and the short message on the screen. A tiny reproduction with a pretend plugin is ideal. Keep API keys, chats, whole configuration files, local paths and restore records private. For sensitive reports use private reporting if available, or ask for a private contact without posting the details.

请写明 Windows、DSH、Node.js 版本、最后做的插件操作、预期结果和窗口提示。能用假插件复现最好。请别上传密钥、对话、完整配置、电脑路径和存档。涉及隐私的问题优先私下反馈，公开求助时可只询问联系途径。

## Build and test · 构建和测试

Use Node.js 24.2+, npm, PowerShell 7 on Windows and the .NET Framework 4.x C# compiler. No dependency installation is needed. Run from the repository root. The build stops if the destination already exists. Use a new destination for the next build.

在 Windows 电脑上使用 Node.js 24.2 以上版本、npm、PowerShell 7 和 .NET Framework 4.x 的 C# 编译器。在仓库根目录运行，不用另装 npm 依赖。重复构建请指定新的输出目录，防止覆盖旧版本。

```powershell
npm.cmd test
.\test\release.ps1 -OutputDirectory dist\check-1
```

The build creates a separate test entry point and a GUI executable. Only the GUI goes into the ZIP. Its two names select the starting language. Each offline action uses an embedded copy of the recovery code. The main plugin has no install scripts.

构建会分别生成测试程序和图形程序。压缩包只包含图形程序，两个文件名决定启动语言。离线操作使用程序内嵌的恢复代码。插件不含安装脚本。

## Optional integration checks · 可选联调

Use a Node.js version supported by your DSH build and put pnpm on PATH. Version 0.2.2 was tested with Node.js 24.22.3 and pnpm 11.7.0. The integration fixtures install local folders and exercise links in temporary directories.

请选择 DSH 支持的 Node.js 版本，确保能直接运行 pnpm。0.2.2 验收使用 Node.js 24.22.3 和 pnpm 11.7.0。联调会在临时目录安装本地插件并测试文件链接。

For a local DSH checkout or installation, set `$base` to the absolute path of its `node_modules\@deepseek-ai` directory. Set `$tree` to the full path of the extracted Windows release. Use the tagged checkout plus its matching `market/index.json` from the release branch. These checks create throwaway profiles. The Web and market checks serve only on loopback.

把 `$base` 设为本机 DSH 安装中 `node_modules\@deepseek-ai` 的完整路径，`$tree` 设为解压后的 Windows 包根目录。请用包含对应版本标签和 `market/index.json` 的仓库。测试使用临时配置，Web 和索引只在本机回环地址运行。

```powershell
$cli = Join-Path $base 'dsh\lib\bin.js'
$pkg = Join-Path $tree 'plugin'
$env:GUARDIAN_TEST_BUNDLE = $pkg
node test/compatibility.mjs $base $pkg
node test/detail.mjs $base $pkg
node test/market.mjs $base .
node test/patch-matrix.mjs $base
node test/install-smoke.mjs $cli $pkg
node test/dsh-smoke.mjs $cli $pkg $tree market/index.json
node test/live-smoke.mjs --offline-flow $cli . 3 deepseek-flash deepseek-official $pkg
node test/live-smoke.mjs --offline-flow $cli . 3 deepseek-flash deepseek-official $pkg --english --deny-native
```

The explicit `--live` mode uses the credential service of a specified DSH home and can incur model charges. It stays out of default tests and packaging. Use synthetic data only. Never commit a profile, a raw execution log or a secret.

`--live` 模式会使用指定 DSH 环境的凭证服务，可能产生模型费用。默认测试与打包不会调用它。请只用虚拟数据测试，避免提交个人配置、原始运行日志和密钥。
