[CmdletBinding()] param()
$ErrorActionPreference = "Continue"
$InstallRoot = Join-Path $env:LOCALAPPDATA "YouTubeQuickDownloader"
$Python = Join-Path $InstallRoot "venv\Scripts\python.exe"
$Manifest = Join-Path $InstallRoot "manifests\firefox.json"
$Failures = 0
function Report([string]$Name, [bool]$Ok, [string]$Detail) { if (-not $Ok) { $script:Failures++ }; $Mark = if ($Ok) { "OK" } else { "MISSING" }; Write-Host "[$Mark] $Name $Detail" }
Report "Python host" (Test-Path -LiteralPath $Python) $Python
Report "Firefox manifest" (Test-Path -LiteralPath $Manifest) $Manifest
Report "Firefox registry entry" (Test-Path "HKCU:\Software\Mozilla\NativeMessagingHosts\com.youtube_quick_downloader") ""
Report "FFmpeg" ([bool](Get-Command ffmpeg -ErrorAction SilentlyContinue)) ""
Report "ffprobe" ([bool](Get-Command ffprobe -ErrorAction SilentlyContinue)) ""
if (Test-Path -LiteralPath $Python) { $YtVersion = & $Python -c "import yt_dlp; print(yt_dlp.version.__version__)" 2>&1; Report "yt-dlp" ($LASTEXITCODE -eq 0) $YtVersion }
if ($Failures -gt 0) { Write-Warning "$Failures installation check(s) failed."; exit 1 }
Write-Host "Installation checks passed. The end-to-end native messaging connection must be confirmed from the extension popup."
