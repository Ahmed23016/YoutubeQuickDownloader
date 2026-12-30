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
if (Test-Path -LiteralPath $Config) {
  $Settings = Get-Content -Raw -Encoding UTF8 -LiteralPath $Config | ConvertFrom-Json
  foreach ($Folder in @($Settings.videoFolder,$Settings.audioFolder)) {
    if ($Folder -and ([IO.Path]::GetFullPath($Folder) + "\").StartsWith(($InstallRoot + "\"),[StringComparison]::OrdinalIgnoreCase)) {
      throw "Move media outside the installation directory and update config.json first"
    }
  }
}
foreach ($Key in $Keys) {
  if (Test-Path -LiteralPath $Key) {
    $ExpectedManifest = if ($Key -like "*\Mozilla\*") { "firefox.json" } else { "chromium.json" }
    if ((Get-Item -LiteralPath $Key).GetValue("") -eq (Join-Path $InstallRoot "manifests\$ExpectedManifest")) {
      Remove-Item -LiteralPath $Key -Force
    }
  }
}
if (Test-Path -LiteralPath $InstallRoot) {
  $Resolved = (Resolve-Path -LiteralPath $InstallRoot).Path
  $Expected = [System.IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA "YouTubeQuickDownloader"))
  if ($Resolved -ne $Expected) { throw "Refusing to remove unexpected directory: $Resolved" }
  if ((Get-Item -LiteralPath $Resolved).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected link at installation root" }
  if (-not (Test-Path -LiteralPath (Join-Path $Resolved "youtube-quick-downloader-host.cmd"))) { throw "Cannot identify installation directory" }
  foreach ($Part in @("native","venv","manifests","youtube-quick-downloader-host.cmd")) {
    $Target = Join-Path $Resolved $Part
    if (Test-Path -LiteralPath $Target) {
      if ((Get-Item -LiteralPath $Target).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected link at installed component" }
      Remove-Item -LiteralPath $Target -Recurse -Force
    }
  }
  if (-not (Get-ChildItem -LiteralPath $Resolved -Force)) { Remove-Item -LiteralPath $Resolved -Force }
}
if (-not $KeepConfiguration) {
  if (Test-Path -LiteralPath $Config) { Remove-Item -LiteralPath $Config -Force }
}
Write-Host "Native companion removed. Downloaded media was not removed."
