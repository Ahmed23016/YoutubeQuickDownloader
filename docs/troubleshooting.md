# Troubleshooting

- **Media dependency error** — Install a release build of FFmpeg and ffprobe 7.1 or newer and confirm the intended binaries come first on PATH. From the source root, run `py -3.11 -B -m native.app.media_tools` to check the versions and required capabilities. Restart the browser after changing PATH.
- **Connection failed** — Run scripts/check-installation.ps1 with the correct browser IDs. Check Python 3.11, Node 22+, EJS, and FFmpeg and ffprobe 7.1 or newer on PATH. The checker verifies the configured launcher and a direct PONG. A browser can still block a .cmd launcher or reject a changed extension ID. Reload the extension and restart the browser.
- **Configuration error** — Correct the UTF-8 JSON, absolute folders, integer concurrency from 1 to 4 and boolean keepPartials. Reinstallation preserves existing settings. Keep downloads outside the installation tree.
- **Metadata error or 403** — Confirm public availability and connectivity. A PONG alone cannot establish that the source is accessible. Retry once after diagnosis. The pinned extractor can need a reviewed dependency update.
- **Unavailable or incompatible** — Check authorized access. Try another maximum height or Best-quality MP4. Best-quality permits source codecs your device may not play. No automatic video transcoding.
- **Output exists or disk full** — Check the destination, merge overhead and retained .yqd- directories. Move existing files yourself if needed. No automatic replacement. Never remove working directories while a job is active.
- **Disconnect or timeout** — Reopen Downloads and check the folder before retrying. Native jobs are tied to the connection. An interrupted conversion can leave a retained working directory. Manual retries use new staging and preserve the original options.
- **Reporting** — Share only versions, stage, generic error category and a sanitized description. Omit URLs, session information, paths and raw diagnostics.
