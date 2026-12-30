[CmdletBinding()] param()
$ErrorActionPreference = "Stop"
$Python = Join-Path $env:LOCALAPPDATA "YouTubeQuickDownloader\venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $Python)) { throw "Native companion is not installed." }
& $Python -m pip install --disable-pip-version-check --upgrade "yt-dlp[default]"
if ($LASTEXITCODE -ne 0) { throw "yt-dlp update failed. pip preserves the existing installed package when installation cannot complete." }
& $Python -c "import yt_dlp; print('Installed yt-dlp ' + yt_dlp.version.__version__)"
