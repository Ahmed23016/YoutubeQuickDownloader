[CmdletBinding()] param()
$ErrorActionPreference = "Stop"
$Python = Join-Path $env:LOCALAPPDATA "YouTubeQuickDownloader\venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $Python)) { throw "Native companion is not installed." }
& $Python -m pip install --disable-pip-version-check --upgrade -r (Join-Path $PSScriptRoot "..\native\requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "yt-dlp update failed. Run check-installation.ps1 before use." }
& $Python -c "import yt_dlp; print('Installed yt-dlp ' + yt_dlp.version.__version__)"
