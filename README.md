# YouTube Quick Downloader

A private, local-only Firefox-first WebExtension for downloading YouTube media that you can normally access. The extension handles the interface; a Python native-messaging host performs metadata extraction, downloading, merging, and conversion with yt-dlp and FFmpeg. There is no remote backend, analytics, cookie export, or DRM bypass.

> Respect copyright, YouTube's terms, and applicable law. Download only media you are authorized to save. This project does not unlock content your account cannot access.

## Architecture

The popup sends validated YouTube URLs to a persistent extension background process. That process keeps a native-messaging connection to `com.youtube_quick_downloader`, so jobs continue when the popup closes. The Python host validates every request and uses the yt-dlp Python API. yt-dlp downloads streams; FFmpeg merges separate video/audio streams and converts audio; job hooks report real bytes, speed, ETA, and stages.

A native companion is required because browser extensions cannot safely launch yt-dlp/FFmpeg or write arbitrary local media files. Page JavaScript never executes either program.

## Requirements

- Windows 10/11 (installer target)
- Firefox 109+; Chromium MV3 is also built
- Python 3.11+
- yt-dlp (installed into the companion virtual environment)
- FFmpeg and ffprobe on `PATH`
- Node.js 22+ or Deno on `PATH` (yt-dlp needs a JavaScript runtime; without one, larger videos fail with HTTP 403)

## Build and install

```powershell
npm install
npm run typecheck
npm run lint
npm test
npm run test:python
npm run build
powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1
```

In Firefox, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `dist/firefox/manifest.json`. The development extension ID is `youtube-quick-downloader@local`, matching the default installer registration. Restart Firefox after native-host installation.

For persistent local installation, package/sign the extension using Mozilla's supported self-distribution process or use a Firefox edition/policy that permits the intended local add-on deployment. Temporary add-ons disappear when Firefox restarts.

For Chromium, load `dist/chromium` as an unpacked extension, copy the generated 32-character extension ID, then register the companion:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -RegisterChromium -ChromiumExtensionId YOUR_ID
```

Run `scripts/check-installation.ps1` to verify files, registration, yt-dlp, FFmpeg, and ffprobe. The popup is the definitive end-to-end connection test.

## Usage

Open a watch, Short, YouTube Music, playlist, or live URL and click the extension icon. Choose:

- **Compatible MP4**: prioritizes H.264 video plus M4A/AAC audio for broad playback support. Maximum resolution can be lower.
- **Best-quality MP4** (default): selects the best streams up to the chosen height and asks FFmpeg to merge to MP4. Some codec/container combinations may require remuxing or fail if they cannot be represented as MP4; unnecessary re-encoding is not performed. "Best available" steps down to the highest quality that fits on the disk; merging temporarily needs about twice the final size.
- **MP3**: starts from the best source audio and converts to 128/192/256/320 kbps. A higher number does not recover detail missing from the source.
- **Original audio**: keeps the best source audio representation where yt-dlp/FFmpeg permit it.

Videos can also be opened in the downloader without first visiting their watch pages:

- Hover a YouTube thumbnail and click its download arrow.
- Right-click a YouTube video link and choose **Download with YouTube Quick Downloader**.
- Paste a URL into the popup, or use the copied-link suggestion when a supported URL is on the clipboard.
- Hover a video and press **Alt + Shift + D**.
- Click **Select videos** on YouTube to queue several visible videos with the saved default settings.

Expand **Download methods** in the popup to enable or disable each of these methods independently. Multi-video selection and quick download use the default format and quality from Settings.

Only qualities reported by current metadata are shown. Playlist URLs offer current-item or entire-playlist scope. Shorts preserve their source aspect ratio. Active livestreams receive a warning and are supported only where the installed yt-dlp/source supports them.

Jobs and real progress are available on the Downloads page. Cancel requests are observed by yt-dlp progress/postprocessing hooks. Partial files are kept by default for yt-dlp resume support.

## Signed-in content

Settings can explicitly enable yt-dlp's `cookiesfrombrowser` support for Firefox, Chrome, Edge, or Brave. The browser profile is read locally by yt-dlp. Cookie values are never stored in extension storage, returned through native messaging, or logged. Browser locks and browser/profile variations can still prevent cookie reading.

## Download locations and filenames

Defaults are `%USERPROFILE%\Downloads\YouTube\Video` and `...\Audio`. Edit `%USERPROFILE%\.youtube-quick-downloader\config.json` to change them. An unavailable path produces an error. yt-dlp's Windows filename safeguards and bounded title templates are used. Output templates are not accepted from extension requests, preventing traversal outside configured roots.

Playlist downloads use track indices. yt-dlp continues past unavailable playlist items when its extractor can enumerate the rest.

## Updating yt-dlp

Updates are user-initiated:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\update-ytdlp.ps1
```

The popup reports the installed version. The settings toggle records the weekly-check preference; automatic network update checks are not yet scheduled.

## Privacy and security

- All processing is local; there is no backend or telemetry.
- Only HTTPS URLs on exact YouTube/YouTube Music hosts are accepted.
- Native requests are allowlisted and capped at 1 MiB.
- User values are passed as structured yt-dlp API options; `shell=True` is never used.
- Download roots come only from the local companion configuration.
- Native manifests restrict access to the expected extension ID/origin.
- Normal logs go to stderr; stdout contains framed native messages only.

## Known limitations

- YouTube and yt-dlp behavior changes frequently; no claim is made that every video works.
- DRM-protected, rented/purchased, or otherwise inaccessible media is unsupported.
- Native jobs survive popup closure and browser closure while the native connection/process remains alive. Browser closure normally terminates the native host, so downloads do **not** currently survive a full browser shutdown.
- Cancellation is hook-driven; a blocked network read or an FFmpeg postprocessor may take time to reach a hook. “Stop and finalize” for active livestreams is not separately implemented.
- Pause/resume queue controls, ask-where-to-save, channel subfolders, custom filename-template UI, chapter controls, update availability lookup, and local diagnostic log UI are not yet implemented. Native concurrency and partial-file settings currently come from the companion JSON configuration rather than changing live from the extension options page.
- Best-quality MP4 does not automatically transcode codecs that FFmpeg cannot mux into MP4.
- Requested-height fallback is handled by yt-dlp's `height<=` selector but the precise fallback is not yet surfaced as a separate popup warning.
- Browser popup APIs vary; the injected button may open a tab fallback, and YouTube DOM changes can require selector updates.
- The Windows host uses a `.cmd` launcher. Browser policy or hardened installations may require packaging the Python host as an `.exe`.

## Troubleshooting and uninstallation

See [docs/troubleshooting.md](docs/troubleshooting.md). Remove native registration and installed companion files with:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\uninstall-windows.ps1
```

Downloaded media is preserved. Configuration is removed unless `-KeepConfiguration` is supplied. Remove the extension from the browser separately.

## Verification status

Automated URL, format-selection, framing, request allowlist, traversal, settings, and host-dispatch tests are included. See [docs/manual-testing.md](docs/manual-testing.md) for the live checklist and the exact results from the most recent run. Automated tests do not establish that all YouTube media works.
