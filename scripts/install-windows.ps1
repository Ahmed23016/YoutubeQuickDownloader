[CmdletBinding()]
param(
  [string]$FirefoxExtensionId = "youtube-quick-downloader@local",
  [string]$ChromiumExtensionId = "",
  [switch]$RegisterChromium
)
$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$InstallRoot = Join-Path $env:LOCALAPPDATA "YouTubeQuickDownloader"
$NativeSource = Join-Path $ProjectRoot "native"
$Venv = Join-Path $InstallRoot "venv"
$ManifestRoot = Join-Path $InstallRoot "manifests"
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
if ($RegisterChromium -and $ChromiumExtensionId -cnotmatch '^[a-p]{32}$') { throw "Invalid Chromium ID" }
if ($FirefoxExtensionId -notmatch '^[a-z0-9._@{}-]+$') { throw "Invalid Firefox ID" }
Write-Host "Installing YouTube Quick Downloader native companion..."
$Python = Get-Command py -ErrorAction SilentlyContinue
if (-not $Python) { throw "Python launcher not found. Install Python 3.11 from python.org." }
$VersionText = & py -3.11 --version 2>&1
if ($LASTEXITCODE -ne 0) { throw "Python 3.11 is required." }
foreach ($Tool in @("ffmpeg", "ffprobe")) { if (-not (Get-Command $Tool -ErrorAction SilentlyContinue)) { throw "$Tool not found on PATH. Install FFmpeg before continuing." } }
if (-not (Get-Command node -ErrorAction SilentlyContinue) -or [int](& node -p "process.versions.node.split('.')[0]") -lt 22) { throw "Install Node.js 22+ for YouTube extraction" }
Push-Location $ProjectRoot
try {
  & py -3.11 -B -c "from native.app.settings import load_settings; load_settings()"
  if ($LASTEXITCODE) { throw "Invalid companion configuration. Existing files preserved." }
} finally { Pop-Location }
New-Item -ItemType Directory -Force -Path $InstallRoot, $ManifestRoot | Out-Null
& py -3.11 -m venv $Venv
if ($LASTEXITCODE) { throw "Virtual environment creation failed" }
$VenvPython = Join-Path $Venv "Scripts\python.exe"
& $VenvPython -m pip install --disable-pip-version-check -r (Join-Path $NativeSource "requirements.txt")
if ($LASTEXITCODE) { throw "Installing yt-dlp failed. Check connectivity and close the browser before retrying." }
& $VenvPython -m pip check
if ($LASTEXITCODE) { throw "Dependency validation failed" }
$NativeTarget = Join-Path $InstallRoot "native"
New-Item -ItemType Directory -Force -Path $NativeTarget | Out-Null
Copy-Item -Path (Join-Path $NativeSource "*") -Destination $NativeTarget -Recurse -Force
$Launcher = Join-Path $InstallRoot "youtube-quick-downloader-host.cmd"
$LauncherBody = @'
@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "PYTHONPATH="
"%~dp0venv\Scripts\python.exe" -B -m native.app.main
'@
Set-Content -LiteralPath $Launcher -Value $LauncherBody -Encoding ASCII
$FirefoxManifest = Join-Path $ManifestRoot "firefox.json"
$FirefoxTemplate = Get-Content -Raw -LiteralPath (Join-Path $InstallRoot "native\host-manifest.firefox.json.template")
$EscapedLauncher = $Launcher.Replace("\", "\\")
$FirefoxContent = $FirefoxTemplate.Replace("__HOST_PATH__", $EscapedLauncher).Replace("__EXTENSION_ID__", $FirefoxExtensionId)
[System.IO.File]::WriteAllText($FirefoxManifest, $FirefoxContent, $Utf8NoBom)
$FirefoxKey = "HKCU:\Software\Mozilla\NativeMessagingHosts\com.youtube_quick_downloader"
New-Item -Path $FirefoxKey -Force | Out-Null
Set-Item -Path $FirefoxKey -Value $FirefoxManifest
if ($RegisterChromium) {
  $ChromiumManifest = Join-Path $ManifestRoot "chromium.json"
  $Template = Get-Content -Raw -LiteralPath (Join-Path $InstallRoot "native\host-manifest.chromium.json.template")
  $ChromiumContent = $Template.Replace("__HOST_PATH__", $EscapedLauncher).Replace("__EXTENSION_ID__", $ChromiumExtensionId)
  [System.IO.File]::WriteAllText($ChromiumManifest, $ChromiumContent, $Utf8NoBom)
  foreach ($Key in @("HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.youtube_quick_downloader", "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.youtube_quick_downloader", "HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.youtube_quick_downloader")) { New-Item -Path $Key -Force | Out-Null; Set-Item -Path $Key -Value $ChromiumManifest }
}
$ConfigRoot = Join-Path $env:USERPROFILE ".youtube-quick-downloader"
New-Item -ItemType Directory -Force -Path $ConfigRoot | Out-Null
$ConfigPath = Join-Path $ConfigRoot "config.json"
if (-not (Test-Path -LiteralPath $ConfigPath)) {
  $Video = (Join-Path $env:USERPROFILE "Downloads\YouTube\Video").Replace("\", "\\")
  $Audio = (Join-Path $env:USERPROFILE "Downloads\YouTube\Audio").Replace("\", "\\")
  $ConfigContent = "{`n  `"videoFolder`": `"$Video`",`n  `"audioFolder`": `"$Audio`",`n  `"maxConcurrentJobs`": 2,`n  `"keepPartials`": true,`n  `"logging`": false`n}"
  [System.IO.File]::WriteAllText($ConfigPath, $ConfigContent, $Utf8NoBom)
}
Write-Host "Installed for Firefox extension: $FirefoxExtensionId"
Write-Host "Restart the browser, then open the extension popup."
Write-Host "Uninstall with: powershell -ExecutionPolicy Bypass -File `"$PSScriptRoot\uninstall-windows.ps1`""
& (Join-Path $PSScriptRoot "check-installation.ps1") -FirefoxExtensionId $FirefoxExtensionId -ChromiumExtensionId $ChromiumExtensionId
if ($LASTEXITCODE) { throw "Companion checks failed" }
