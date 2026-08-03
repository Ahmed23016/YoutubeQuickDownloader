[CmdletBinding()] param([switch]$KeepConfiguration)
$ErrorActionPreference = "Stop"
$InstallRoot = Join-Path $env:LOCALAPPDATA "YouTubeQuickDownloader"
$Keys = @(
  "HKCU:\Software\Mozilla\NativeMessagingHosts\com.youtube_quick_downloader",
  "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.youtube_quick_downloader",
  "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.youtube_quick_downloader",
  "HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.youtube_quick_downloader"
)
foreach ($Key in $Keys) { if (Test-Path $Key) { Remove-Item -LiteralPath $Key -Force } }
if (Test-Path -LiteralPath $InstallRoot) {
  $Resolved = (Resolve-Path -LiteralPath $InstallRoot).Path
  $Expected = [System.IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA "YouTubeQuickDownloader"))
  if ($Resolved -ne $Expected) { throw "Refusing to remove unexpected directory: $Resolved" }
  Remove-Item -LiteralPath $Resolved -Recurse -Force
}
if (-not $KeepConfiguration) {
  $Config = Join-Path $env:USERPROFILE ".youtube-quick-downloader"
  if (Test-Path -LiteralPath $Config) { Remove-Item -LiteralPath $Config -Recurse -Force }
}
Write-Host "Native companion removed. Downloaded media was not removed."
