[CmdletBinding()] param([switch]$KeepConfiguration)
$ErrorActionPreference = "Stop"
$InstallRoot = Join-Path $env:LOCALAPPDATA "YouTubeQuickDownloader"
$Keys = @(
  "HKCU:\Software\Mozilla\NativeMessagingHosts\com.youtube_quick_downloader",
  "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.youtube_quick_downloader",
  "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.youtube_quick_downloader",
  "HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.youtube_quick_downloader"
)
$Config = Join-Path $env:USERPROFILE ".youtube-quick-downloader\config.json"
$Validator = Join-Path $PSScriptRoot "..\native\app\settings.py"
$ConfigAction = if ($KeepConfiguration) { "keep-config" } else { "remove-config" }
& py -3.11 -I -B $Validator $InstallRoot $ConfigAction
if ($LASTEXITCODE -ne 0) { throw "Cannot safely verify uninstall paths. No changes made." }

function Assert-PlainPath($Path, $Directory) {
  $Item = Get-Item -LiteralPath $Path -Force
  if ($Item.PSIsContainer -ne $Directory -or ($Item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw "Unexpected link or component type"
  }
}
function Assert-PlainTree($Path) {
  foreach ($Child in Get-ChildItem -LiteralPath $Path -Force) {
    if ($Child.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected nested link" }
    if ($Child.PSIsContainer) { Assert-PlainTree $Child.FullName }
  }
}
$Targets = @()
if (Test-Path -LiteralPath $Config) {
  Assert-PlainPath (Split-Path -Parent $Config) $true
  Assert-PlainPath $Config $false
}
if (Test-Path -LiteralPath $InstallRoot) {
  Assert-PlainPath $InstallRoot $true
  $Launcher = Join-Path $InstallRoot "youtube-quick-downloader-host.cmd"
  Assert-PlainPath $Launcher $false
  foreach ($Part in @("native","venv","manifests")) {
    $Target = Join-Path $InstallRoot $Part
    if (Test-Path -LiteralPath $Target) {
      Assert-PlainPath $Target $true
      Assert-PlainTree $Target
      $Targets += $Target
    }
  }
  $Targets += $Launcher
}
$RegisteredKeys = @()
foreach ($Key in $Keys) {
  if (Test-Path -LiteralPath $Key) {
    $ExpectedManifest = if ($Key -like "*\Mozilla\*") { "firefox.json" } else { "chromium.json" }
    if ((Get-Item -LiteralPath $Key).GetValue("") -eq (Join-Path $InstallRoot "manifests\$ExpectedManifest")) {
      $RegisteredKeys += $Key
    }
  }
}
foreach ($Key in $RegisteredKeys) { Remove-Item -LiteralPath $Key -Force }
foreach ($Target in $Targets) { Remove-Item -LiteralPath $Target -Recurse -Force }
if ($Targets.Count -and -not (Get-ChildItem -LiteralPath $InstallRoot -Force)) {
  Remove-Item -LiteralPath $InstallRoot -Force
}
if (-not $KeepConfiguration) {
  if (Test-Path -LiteralPath $Config) { Remove-Item -LiteralPath $Config -Force }
}
Write-Host "Native companion removed. Configured download folders were protected."
