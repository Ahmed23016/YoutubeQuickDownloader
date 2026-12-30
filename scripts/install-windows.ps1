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
Write-Host "Installing YouTube Quick Downloader native companion..."
$Python = Get-Command py -ErrorAction SilentlyContinue
if (-not $Python) { throw "Python launcher not found. Install Python 3.11 or newer from python.org." }
$VersionText = & py -3.11 --version 2>&1
if ($LASTEXITCODE -ne 0) { throw "Python 3.11 or newer is required." }
foreach ($Tool in @("ffmpeg", "ffprobe")) { if (-not (Get-Command $Tool -ErrorAction SilentlyContinue)) { throw "$Tool not found on PATH. Install FFmpeg before continuing." } }
New-Item -ItemType Directory -Force -Path $InstallRoot, $ManifestRoot | Out-Null
if (-not (Get-Command deno, node, bun, qjs -ErrorAction SilentlyContinue)) { Write-Warning "No JavaScript runtime found. Larger YouTube downloads will fail with HTTP 403 until Node.js 22+ or Deno is installed." }
# Copy the contents: copying the folder onto an existing install nests it as native\native and leaves old code running.
$NativeTarget = Join-Path $InstallRoot "native"
New-Item -ItemType Directory -Force -Path $NativeTarget | Out-Null
Copy-Item -Path (Join-Path $NativeSource "*") -Destination $NativeTarget -Recurse -Force
& py -3.11 -m venv $Venv
$VenvPython = Join-Path $Venv "Scripts\python.exe"
& $VenvPython -m pip install --disable-pip-version-check --upgrade pip
& $VenvPython -m pip install --disable-pip-version-check -r (Join-Path $InstallRoot "native\requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "Installing yt-dlp failed. Close the browser so the companion is not in use, then try again." }
$Launcher = Join-Path $InstallRoot "youtube-quick-downloader-host.cmd"
$LauncherBody = "@echo off`r`nset PYTHONPATH=$InstallRoot`r`n`"$VenvPython`" -m native.app.main`r`n"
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
  if ($ChromiumExtensionId -notmatch '^[a-p]{32}$') { throw "-ChromiumExtensionId must be the 32-character ID shown by Chromium." }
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
} else {
  $ExistingConfig = Get-Content -Raw -LiteralPath $ConfigPath
  [System.IO.File]::WriteAllText($ConfigPath, $ExistingConfig, $Utf8NoBom)
}
Write-Host "Installed for Firefox extension: $FirefoxExtensionId"
Write-Host "Restart the browser, then open the extension popup."
Write-Host "Uninstall with: powershell -ExecutionPolicy Bypass -File `"$PSScriptRoot\uninstall-windows.ps1`""
& (Join-Path $PSScriptRoot "check-installation.ps1")
