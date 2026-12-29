# PowerShell 7. Build only the audited release payload. Never overwrite a release.
param([string]$OutputDirectory = '')
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $project
if (-not $OutputDirectory) { $OutputDirectory = Join-Path $project 'dist\releases' }
$dest = [IO.Path]::GetFullPath($OutputDirectory, $project)
$packageList = @(npm.cmd pack --ignore-scripts --dry-run --json --offline | ConvertFrom-Json)
if ($LASTEXITCODE -ne 0 -or $packageList.Count -ne 1) { throw 'Could not read the npm package list' }
$package = $packageList[0]
$archive = 'Fatfish-Guard-' + $package.version + '-Windows'
if ($archive -notmatch '^Fatfish-Guard-\d+\.\d+\.\d+-Windows$') { throw 'Invalid version' }
$guide = '先看这里 Read me.txt'
foreach ($file in @('README.md','README.zh-CN.md',"release\$guide")) {
  $text = Get-Content -LiteralPath (Join-Path $project $file) -Raw -Encoding utf8
  if (-not $text.Contains("v$($package.version)") -or -not $text.Contains('guardian_status')) {
    throw "Missing or stale version check in $file"
  }
  if ($file.EndsWith('.md') -and (-not $text.Contains("$archive.zip") -or
      -not $text.Contains("/releases/tag/v$($package.version)"))) {
    throw "Windows download instructions out of date in $file"
  }
}
$folder = Join-Path $dest $archive
$zip = $folder + '.zip'
if ((Test-Path -LiteralPath $folder) -or (Test-Path -LiteralPath $zip)) { throw 'This release already exists. Keep it intact.' }
$bootstrap = @('LICENSE','package.json','icon.png','README.md','README.zh-CN.md','cordis.patch.yml',
  'locale/en.json','locale/zh.json','index.mjs','storage.mjs','rescue.mjs','decision.mjs','messages.mjs',
  'docs/images/rescue-en.png','docs/images/rescue-zh.png')
if (Compare-Object -CaseSensitive $bootstrap @($package.files.path)) { throw 'Unexpected npm payload' }
$iconBytes = [IO.File]::ReadAllBytes((Join-Path $project 'icon.png'))
if ($iconBytes.Length -gt 32KB -or $iconBytes.Length -lt 24 -or
    [BitConverter]::ToString($iconBytes,0,8) -cne '89-50-4E-47-0D-0A-1A-0A') {
  throw 'The DSH market icon must be a PNG no larger than 32 KiB'
}
& (Join-Path $PSScriptRoot 'build-ui.ps1') -Verify
$gui = Join-Path $project 'dist\windows-build\Fatfish Guard.exe'
if ([Diagnostics.FileVersionInfo]::GetVersionInfo($gui).FileVersion -ne ($package.version + '.0')) {
  throw 'The GUI version differs from the plugin version'
}
& node (Join-Path $PSScriptRoot 'gui-smoke.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Rescue exercise failed' }
$plugin = Join-Path $folder 'plugin'
$null = New-Item -Type Directory -Path (Join-Path $plugin 'locale'),(Join-Path $plugin 'docs\images') -Force
foreach ($file in $bootstrap) {
  Copy-Item -LiteralPath (Join-Path $project $file) -Destination (Join-Path $plugin $file)
}
$launchers = @('DSH 打不开？点我.exe',"DSH won’t open – Click me.exe")
foreach ($file in $launchers) {
  Copy-Item -LiteralPath $gui -Destination (Join-Path $folder $file)
}
Get-Content -LiteralPath (Join-Path $project "release\$guide") -Encoding utf8 |
  Set-Content -LiteralPath (Join-Path $folder $guide) -Encoding utf8BOM
[IO.Compression.ZipFile]::CreateFromDirectory($folder,$zip,[IO.Compression.CompressionLevel]::Optimal,$true,[Text.Encoding]::UTF8)
$payload = [IO.Compression.ZipFile]::OpenRead($zip)
try {
  $files = @($payload.Entries | Where-Object { $_.Name })
  $paths = @($bootstrap | ForEach-Object { "$archive/plugin/$_" }) + @($launchers | ForEach-Object { "$archive/$_" }) + @("$archive/$guide")
  if (Compare-Object -CaseSensitive $paths @($files.FullName)) { throw 'Unexpected zip contents' }
  foreach ($file in $files) {
    $stream = $file.Open()
    try { $digest = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash }
    finally { $stream.Dispose() }
    if ($digest -ne (Get-FileHash -LiteralPath (Join-Path $dest $file.FullName) -Algorithm SHA256).Hash) {
      throw ('Checksum mismatch for ' + $file.FullName)
    }
  }
} finally { $payload.Dispose() }
Get-Item -LiteralPath $zip | Select-Object FullName,Length
Get-FileHash -LiteralPath $zip -Algorithm SHA256 | Format-List Hash
