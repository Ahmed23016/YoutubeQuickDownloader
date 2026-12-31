# YouTube Quick Downloader

Windows development build 0.1.0. A Firefox MV2 or Chromium MV3 extension talks to a local Python companion using native messaging. No remote application backend or telemetry. Save only media you are authorized to download. There is no DRM or access-control bypass.

## Setup

Install Python 3.11 with the py launcher, Node.js 22+, FFmpeg and ffprobe 7.1 or newer on PATH. Run npm ci and npm run build. Follow [Windows installation](docs/installation.md) for browser-specific registration, verification, upgrades and removal. Local extension loading is intended for development. A green launcher check does not establish browser connectivity.

## Use

On an authorized YouTube video, open the popup and wait for metadata. You can also paste a URL, enable a copied-link suggestion, use a watch button, thumbnail arrow, link context menu or Alt+Shift+D over a link. Page integration depends on YouTube markup. Ctrl+Shift+click with quick download enabled and Select videos use saved defaults. Quick and batch operate on individual videos. Select at most 50 per batch. Only accepted items are cleared. Review failures in Downloads.

- **Compatible MP4** requires H.264 and AAC in an actual MP4. If unavailable, choose another height or Best-quality.
- **Best-quality MP4** merges or remuxes source streams with no automatic video transcoding. Other codecs may require a newer player. Height is a maximum. High frame rate and disk-space preferences can reduce resolution. Estimates are approximate and processing needs additional space.
- **MP3** intentionally encodes to the requested 128/192/256/320 kbps. Increasing the target cannot restore source detail. Optional metadata and art apply to MP3.
- **Original audio** extracts supported source audio without a codec change. The final extension can differ from the original stream, for example WebM/Opus to .opus.

A watch link with a playlist lets you choose the current video or the entire playlist. Playlist-only links require explicit whole-list confirmation. Lists over 500 items are declined. Each enumerated entry is processed separately. Downloads distinguishes completed, partial, failed and cancelled jobs and counts verified, skipped, failed and cancelled items. There is no collection-level media file.

Downloads shows current-stream progress, processing stages, actual single-item format and verified output folder access. An unknown total stays unknown. Closing the popup is safe while the native port remains connected. Browser shutdown or a disconnect can interrupt jobs and clear the session. Cancellation waits for a hook or processing step. An unconfirmed start requires checking both Downloads and the destination before retry. No daemon or durable history.

## Storage and privacy

Default destinations are Downloads/YouTube/Video and Downloads/YouTube/Audio. Edit absolute paths, concurrency or partial retention in %USERPROFILE%\.youtube-quick-downloader\config.json. Keep media outside the installation. Invalid configuration stops startup. Failed transfers may leave .yqd- working directories. A manual retry uses a fresh directory and never overwrites an existing file.

Browser-session access is opt-in. yt-dlp can read the selected local browser profile for authorized media. Locks and access restrictions can prevent this. Do not send cookies, private links, profile data or signed media URLs in diagnostics. See [settings](docs/settings.md), [architecture and privacy](docs/architecture.md) and [troubleshooting](docs/troubleshooting.md).

## Verification

Run the following from the repository root with a dedicated test environment. Build commands replace their own dist output.

~~~powershell
npm ci --ignore-scripts
npm audit
npm run typecheck
npm run lint
npm test
npm run test:python
npm run build
npm run build:firefox
npm run build:chromium
py -3.11 -m venv .venv
.venv\Scripts\python -m pip install -r native/requirements.txt
.venv\Scripts\python -m pip check
.venv\Scripts\python -B scripts/test-media.py
~~~

[Verification matrix](docs/manual-testing.md) distinguishes unit, synthetic, browser and live checks. Remote CI and distribution require separate approval.
