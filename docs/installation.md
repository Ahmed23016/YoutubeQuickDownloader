# Installation details

The Windows installer creates `%LOCALAPPDATA%\YouTubeQuickDownloader`, a dedicated Python virtual environment, Firefox/optional Chromium native host manifests, and only the named HKCU native-messaging registry keys. It creates the local configuration only when absent.

FFmpeg and ffprobe must already be on `PATH`. The installer does not download opaque binaries. Pass the actual local extension IDs because native messaging will reject all other extensions.

Run `scripts/check-installation.ps1` after changes. A successful script check verifies installation components, not browser-to-host transport; confirm **Downloader connected** in the popup.
