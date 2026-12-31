[CmdletBinding()] param([string]$FirefoxExtensionId="youtube-quick-downloader@local",[string]$ChromiumExtensionId="")
$ErrorActionPreference = "Stop"
$Root = Join-Path $env:LOCALAPPDATA "YouTubeQuickDownloader"
$Python = Join-Path $Root "venv\Scripts\python.exe"
$Launcher = Join-Path $Root "youtube-quick-downloader-host.cmd"
$Name = "com.youtube_quick_downloader"
function Confirm-Registration($Vendor, $Browser, $Id) {
  $Key = "HKCU:\Software\$Vendor\NativeMessagingHosts\$Name"
  $Path = Join-Path $Root "manifests\$Browser.json"
  if (-not (Test-Path -LiteralPath $Key)) { throw "$Vendor host registration missing" }
  if ((Get-Item -LiteralPath $Key).GetValue("") -ne $Path) { throw "$Vendor registration points to the wrong manifest" }
  $Manifest = Get-Content -Raw -Encoding UTF8 -LiteralPath $Path | ConvertFrom-Json
  if ($Manifest.path -ne $Launcher -or $Manifest.name -ne $Name -or $Manifest.type -ne "stdio") { throw "$Vendor invalid host manifest" }
  if ($Browser -eq "firefox") {
    if ($Manifest.allowed_extensions.Count -ne 1 -or $Manifest.allowed_extensions[0] -cne $Id) { throw "Firefox ID mismatch" }
  } elseif ($Manifest.allowed_origins.Count -ne 1 -or $Manifest.allowed_origins[0] -cne "chrome-extension://$Id/") { throw "$Vendor origin mismatch" }
  Write-Host "[OK] $Vendor registration"
}
Confirm-Registration "Mozilla" "firefox" $FirefoxExtensionId
if ($ChromiumExtensionId) {
  foreach ($Vendor in @("Google\Chrome","Microsoft\Edge","BraveSoftware\Brave-Browser")) { Confirm-Registration $Vendor "chromium" $ChromiumExtensionId }
} else { Write-Host "Chromium not checked. Pass -ChromiumExtensionId to verify." }
foreach ($Tool in @($Launcher,$Python,"node")) {
  if (-not (Get-Command $Tool -ErrorAction SilentlyContinue)) { throw "Missing dependency or launcher: $Tool" }
}
if ([int](& node -p "process.versions.node.split('.')[0]") -lt 22) { throw "Node.js 22+ required" }
Push-Location $Root
try {
  & $Python -B -c "from native.app.settings import load_settings; load_settings()"
  if ($LASTEXITCODE) { throw "Invalid companion configuration" }
  & $Python -m pip check
  if ($LASTEXITCODE) { throw "Inconsistent runtime dependencies" }
  & $Python -B -c "import yt_dlp,yt_dlp_ejs,sys,importlib.metadata as m; assert sys.version_info[:2]==(3,11); pins=[line.strip().split('==') for line in open('native/requirements.txt') if line.strip()]; assert all(m.version(name.split('[')[0])==version for name,version in pins); print('[OK] Python, yt-dlp and EJS')"
  if ($LASTEXITCODE) { throw "Runtime missing or version mismatch" }
  & $Python -B -c "import subprocess,io,sys; from native.app.protocol import encode_message,read_message; r=subprocess.run(['youtube-quick-downloader-host.cmd'],input=encode_message(dict(type='PING',requestId='check')),capture_output=True,timeout=20,check=True); p=read_message(io.BytesIO(r.stdout)); p['type']!='ERROR' or sys.exit(p['message']); assert p['type']=='PONG' and p['requestId']=='check'; assert not set(p['versions'].values()) & {'not found','unknown'}; print('[OK] Launcher PONG',p['versions'])"
  if ($LASTEXITCODE) { throw "Launcher, dependency or framed transport failure" }
} finally { Pop-Location }
Write-Host "Confirm actual browser transport in Downloads. PONG does not verify extraction."
