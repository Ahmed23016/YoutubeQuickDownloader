# Troubleshooting

## Downloader not installed

Run `scripts/check-installation.ps1`, confirm the extension ID in the native manifest, restart the browser, and inspect the browser console for native-host launch errors. Hardened browser policy may reject the `.cmd` launcher; package an executable launcher for that environment.

## yt-dlp or FFmpeg missing

Re-run the installer for yt-dlp. Ensure `ffmpeg -version` and `ffprobe -version` work in a new PowerShell window before reinstalling.

## Sign-in required

Enable local browser-session access in extension settings and select the matching browser. Close the browser briefly if its cookie database is locked. This only helps for media that account is already authorized to view.

## Merge/conversion failure

Check free disk space, folder permissions, FFmpeg availability, and retry in Compatible MP4 mode or at a lower resolution. Update yt-dlp manually when YouTube extraction behavior changes.

## Download stops when browser exits

Current native-messaging lifecycle ties the companion to the browser connection. Keep the browser open. Closing only the popup is safe.
