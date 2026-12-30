[CmdletBinding()] param()
$ErrorActionPreference = "Stop"
$Python = Join-Path $env:LOCALAPPDATA "YouTubeQuickDownloader\venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $Python)) { throw "Native companion is not installed." }
$Pins = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..\native\requirements.txt")).Path
& $Python -m pip install --disable-pip-version-check --upgrade -r $Pins
if ($LASTEXITCODE -ne 0) { throw "yt-dlp update failed. Run check-installation.ps1 before use." }
& $Python -m pip check
if ($LASTEXITCODE) { throw "Dependency validation failed" }
$Installed = Join-Path $env:LOCALAPPDATA "YouTubeQuickDownloader\native\requirements.txt"
if ($Pins -ne $Installed) { Copy-Item -LiteralPath $Pins -Destination $Installed -Force }
& $Python -c "import yt_dlp; print('Installed yt-dlp ' + yt_dlp.version.__version__)"
