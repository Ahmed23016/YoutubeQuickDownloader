# Settings and download behavior

| Visible control | Effective behavior |
|---|---|
| Page actions, watch button, thumbnail buttons, context menu, hover shortcut, selection | Page integration only. The toolbar remains available. Quick downloads need Ctrl+Shift and an enabled button. |
| Paste and clipboard | Paste is local. Clipboard detection defaults off on new installs. When clipboard suggestions and link entry are both enabled in Settings, the popup reads text locally and offers a supported link. Older records require fresh consent because prior saves could enable detection by default. Changing this toggle updates the open popup immediately. Use Save settings to commit changes or Discard changes to restore saved values. The background serializes settings patches. |
| Notifications | Completion only. Partial playlists appear in Downloads. |
| Format, MP3 bitrate, MP4 mode, maximum height | Shared defaults for popup, quick and batch. Compatible requires H.264 and AAC. Best can remux source codecs without transcoding. Height is a ceiling. A missing saved ceiling stays in force. Actual single-item results appear in Downloads. |
| Prefer 50+ FPS | Preference within the mode and height limit. May lower resolution. No exact FPS, codec or HDR selector. |
| Show original audio | Hiding this option also routes a saved original default to MP4. |
| Cover and metadata | MP3 only, subject to availability of the source thumbnail and tags. |
| Large/live warning | Confirm live, unknown or estimated ≥1 GiB. MP3 uses duration × target rate. Video uses a conservative estimate from reported tracks. Quick and batch sizes are unknown. Estimates exclude working space. |
| Playlist default | Popup watch-with-list only. Whole playlists always require confirmation. Quick and batch request individual videos only. Playlist-only inputs require explicit whole-list selection. Indexed files share the configured folder. Unavailable entries count against completion. |
| Session access and browser | Off by default. Local yt-dlp browser access only when explicitly enabled. No cookie data is stored by the extension. |

The companion JSON owns output folders, concurrency (1–4) and failed-transfer retention. Restart the companion after changes. Failed attempts can leave private .yqd- staging directories if keepPartials is true. Automatic retries within a job can resume. A manual retry uses a fresh directory. Completed files are never replaced. There are no switches for HDR, transcoding, playlist folders, skip policy, logging, automatic updates or retry limits.

Extension tests cover schema migration, method preservation, storage failure, size estimates and batch accounting. Native and synthetic tests check the media produced. Browser checks are documented separately.
