# M1 local verification record

Windows 10.0 build 26300, Python 3.11.0, Node 24.15.0, npm 11.12.1, yt-dlp 2026.12.12, EJS 0.9.0, FFmpeg and ffprobe 7.1. Application version 0.1.0. No release or remote CI execution.

## Corrective regression checks

Run the README commands from a clean export on Windows with the py launcher. Run npm audit after npm ci. The uninstall regression redirects registry references and uses a disposable profile. Test both home-relative and absolute destinations, configuration overrides, bad JSON and a malformed later target. Refusal must precede any deletion.

The media script now also truncates a fast-start MP4 at the payload boundary and midway through the file, and corrupts the payload without shortening it. Each real loopback transfer must fail without publication. For both MP4 modes, offer combined 240p60 and 360p30 sources under a 360p ceiling. Expect 240p60 with the preference and 360p30 without it.

The scheduling tests force a terminal event before a queued acknowledgement, interleave a stale list in the Downloads page, and pause on both sides of publication. Cancel a playlist after the first entry and retry it. Verify only the missing entry transfers. Submit another selection during a pending batch and check the rejected URL and its reason. Race independent settings patches and toggle clipboard detection against a synthetic reader, including a late read after disable.

## Original M1 evidence by issue

| Increment | Regression coverage and observation |
|---|---|
| #6 · D02, D03 | scripts/test-media.py replaces extractor metadata only. Real loopback transfer, postprocessing and FFprobe verify final paths and formats. Native negative cases cover bad streams, containers, paths and empty files. |
| #5 · D01, D04, D10 | test_collection.py, popup.test.js and batch.test.js cover explicit scope, stale responses, mixed/cancelled collections, 4/50/51 selections and partial rejection. The synthetic collection produced a real indexed MP4. Empty input failed. No live playlist was authorized. |
| #4 · D05, D06 | test_control.py exercises blocked metadata, request correlation, duplicate starts, cancellation, retry cap and collision/retention. The 16 s audit probe returned JOB_CREATED and JOBS before METADATA. A synthetic HTTP 403 recovered and active cancellation ended cancelled. |
| #7 · D07–D09 | Settings, popup and batch tests check migrations, warning conditions, height ceilings and actual messages. In each browser, disable thumbnail controls, save unrelated preferences and reopen. Both saved values persist. See settings.md. |
| #9 | Fresh setup, repeat install, configuration failure/recovery, mismatched Chromium origin and non-ASCII test root exercised. Temporary profile loads and real native connections on both browsers. |
| #8 | test_privacy.py exercises invalid options, disabled session handling, configuration, exception redaction and out-of-root post-hook paths. Run the README checks. Workflow YAML was checked locally against the SchemaStore GitHub workflow schema. Remote GitHub runner behavior awaits authorized publication. |

## Synthetic media

Two-second generated test patterns and noise only. The command in README uses an ephemeral loopback server and temporary output folders.

| Source / request | Actual observation |
|---|---|
| WebM/Opus → original | .opus, Ogg container, Opus audio |
| AAC → original | .m4a, ISO media container, AAC audio |
| H.264 and AAC → compatible | MP4, H.264 + AAC |
| Combined VP9/Opus WebM → best | MP4, VP9 + Opus without video transcode |
| Combined WebM playlist → best | One indexed MP4, VP9 + Opus, count 1 |
| Empty playlist | Failed, no output path |
| MP3 at four rates | MP3 only, 128000, 192000, 256000 and 320000 bits/s |

Additional checks rejected mislabeled WebM audio and video and refused a VP9/Opus-only compatible request. HTTP fixture stages included retrying, downloading, converting and completed. Cancellation showed downloading, cancelling and cancelled.

## Real browser evidence and walkthrough

Use disposable Windows accounts or explicitly isolated test roots and unique host names. Never run registration tests against an existing install. For this run temporary copies substituted the same unique native host name in browser background code, manifest templates and registry scripts. Installation environment roots and YQD_CONFIG pointed into the test directory. No owner profile, account cookies or real session credentials were used.

1. Build both extensions. Load the Firefox directory temporarily and the Chromium directory unpacked in clean profiles. Follow installation.md with the actual Chromium extension ID. Verify launcher PONG. Confirm bad IDs, mismatched origins and malformed JSON fail. Repeat installation and compare original configuration bytes.
2. Open the extension progress document. Send PING, GET_JOBS and a non-YouTube metadata URL through runtime messaging. Expect PONG, an empty list and a validation error. Disable thumbnail controls, save unrelated settings, reopen the popup and verify persistence.
3. With authorization, open the popup document for a single video. Choose Compatible MP4 capped at 360p. Start and navigate away to the progress document. Observe processing and a completed job. Repeat with MP3 at 128 kbps, cover disabled. Run ffprobe on the actual job path. Inspect stream codec, video height, audio bitrate and duration.
4. On the watch page verify the injected watch and thumbnail controls. For a controlled selection, use a thumbnail link to the same authorized item. Start a batch and cancel from Downloads. Repeat using the quick modifier. Stop only the disposable host. Verify disconnect status and an empty, reconnected jobs list.
5. Exercise uninstall with and without -KeepConfiguration, reinstalling in between. Check the registry, config and a media sentinel after each pass.

The headless tests used Firefox 162.0.2 with Marionette and Chrome for Testing 159.0.8154.6 with DevTools. Both returned PONG, JOBS and a rejected invalid URL. Both reported six available heights, 144p–1080p, and showed the watch button, selection launcher and 20 live thumbnail buttons. Controlled batch selection used an inserted link to the authorized item. Browser controls were scripted. Popup documents were opened as extension pages and navigated away after starting. This does not verify physical toolbar gestures, clipboard contents or the operating system context menu.

| Browser | Verified MP4 | Verified MP3 |
|---|---|---|
| Firefox | 28,139,470 bytes, H.264 360p + AAC, 958.542948 s | 15,338,137 bytes, 128000 bits/s, 958.536 s |
| Chrome for Testing | 28,139,470 bytes, H.264 360p + AAC, 958.542948 s | 15,338,137 bytes, 128000 bits/s, 958.536 s |

The supplied media identifier, local paths and raw logs are intentionally omitted. FFprobe verifies properties, not subjective playback. No live playlist, authenticated, DRM, livestream, sustained network interruption, older Firefox, Edge, Brave or signed distribution test was performed. No assertion about every YouTube representation follows from these results.

## Historical baseline checklist

The following predates M1. Open checkboxes describe the previous run only.

# Manual test record

This file distinguishes executable checks from live claims. Update it after testing on the target machine.

## Automated checks

- Extension type checking, lint, unit tests, Firefox build, Chromium build
- Python protocol/security/format/dispatch unit tests
- Dependency detection and a direct framed `PING`
- Generated manifest inspection

## Live YouTube checklist

- [ ] Normal public video and valid MP4 playback
- [ ] 720p, 1080p, 1440p/4K, and 60 FPS selections
- [ ] MP4 contains both video and audio (ffprobe)
- [ ] YouTube Short and YouTube Music page
- [ ] Public playlist including unavailable item
- [ ] Finished and active livestream
- [ ] Authorized age-restricted/private item with local browser session
- [ ] Compatible MP4 and best-quality MP4
- [ ] MP3 at 128/192/256/320 and audio-only ffprobe
- [ ] Original audio, thumbnail, metadata
- [ ] Cancel/resume partial, popup closure, browser restart
- [ ] Missing dependency, disconnected host, bad output folder, disk-space failure
- [ ] yt-dlp update and Chromium build/load

No unchecked flow should be reported as tested. Unit tests alone do not prove live YouTube compatibility.

## 2026-08-01 local run

Tested against the public `jNQXAC9IVRw` (“Me at the zoo”) item with yt-dlp 2026.07.04 and FFmpeg/ffprobe 7.1:

- Metadata extraction succeeded and returned the actual 240p/144p formats.
- Compatible MP4 at 144p downloaded separate video and audio streams and entered the merge stage.
- ffprobe confirmed the final MP4 contains H.264 video and AAC audio. Playback was not manually watched.
- MP3 at 192 kbps completed with metadata and PNG attached-picture cover art. ffprobe confirmed MP3 audio and no playable video stream.
- An immediately cancelled MP4 job reached `cancelled`; cancellation during a sustained transfer was not tested.
- A direct length-framed native-host `PING` succeeded. Browser-to-host transport was not tested because Firefox was not launched/controlled in this run.
- The Windows installer registered the Firefox host and detected Python 3.11, yt-dlp 2026.07.04, FFmpeg, and ffprobe. The installed `.cmd` launcher returned a valid framed `PONG` when invoked with redirected stdio.
- The uninstaller removed its dedicated HKCU native-host key and install directory while `-KeepConfiguration` preserved configuration; a subsequent reinstall succeeded. Chromium registration was not tested.

The former yt-dlp test item `BaW_jenozKc` returned “Video unavailable”; error framing worked as expected. No other live checklist items were tested in this run.
