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
