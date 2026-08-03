# Architecture

`extension/src/background/index.js` owns the native port, request correlation, job cache, reconnection, and notifications. Popup/options/progress pages are disposable clients. The content script adds a UI button but never receives credentials or executes media tools.

Native messages use browser-native framing: a native-endian 32-bit payload length followed by UTF-8 JSON. `native/app/protocol.py` handles partial reads, malformed data, and the 1 MiB cap. `main.py` dispatches an allowlist. `metadata.py` and `jobs.py` are the only yt-dlp boundaries. `JobManager` uses a bounded thread pool and synchronized events.

The companion deliberately owns output directories. Extension messages select known formats and options but cannot provide paths, filename templates, shell commands, or yt-dlp arguments.
