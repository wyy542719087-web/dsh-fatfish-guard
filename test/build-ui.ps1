param([switch]$Verify)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $project
$compiler=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$folder=Join-Path $project 'dist\windows-build'
$images=Join-Path $folder 'preview'
$null=New-Item -ItemType Directory -Force -Path $images
$lab=Join-Path $folder 'NativeLab.exe'
$exe=Join-Path $folder 'Fatfish Guard.exe'
$icon=Join-Path $folder 'Fatfish.ico'
$flags=@('/nologo','/codepage:65001','/optimize+','/target:exe','/platform:anycpu',
  '/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll',
  '/resource:storage.mjs,storage.mjs','/resource:rescue.mjs,rescue.mjs','/resource:messages.mjs,messages.mjs',
  '/resource:ui\bridge.mjs,bridge.mjs','/resource:ui\mascot.png,mascot.png','/win32manifest:ui\app.manifest')
$sources=@('ui\RescueForm.cs','ui\Engine.cs','ui\Fish.cs','ui\AssemblyInfo.cs')
& $compiler @flags "/out:$lab" /main:Fatfish.NativeLab @sources 'test\NativeLab.cs'
if($LASTEXITCODE -ne 0){throw 'Lab compile failed'}
& $lab icon $icon
if($LASTEXITCODE -ne 0){throw 'Icon build failed'}
$guiFlags=$flags | Where-Object {$_ -ne '/target:exe'}
& $compiler @guiFlags "/out:$exe" /target:winexe "/win32icon:$icon" /main:Fatfish.Program @sources
if($LASTEXITCODE -ne 0){throw 'Windows build failed'}
if($Verify){
  & $lab layout $images
  if($LASTEXITCODE -ne 0){throw 'Window checks failed'}
}
Get-Item -LiteralPath $exe | Select-Object FullName,Length
