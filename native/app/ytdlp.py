from __future__ import annotations


class QuietLogger:
    # Extractor diagnostics can include signed media URLs, paths and profile data.
    def debug(self, *args, **kwargs):
        pass

    warning = error = info = debug


def base_options() -> dict:
    """Options every yt-dlp call needs.

    YouTube rejects larger streams with HTTP 403 unless its JavaScript challenges are solved.
    yt-dlp enables only Deno by default, so allow any supported runtime that is installed.
    """
    return {
        "logger": QuietLogger(), "cachedir": False, "quiet": True, "no_warnings": True,
        "js_runtimes": {"deno": {}, "node": {}, "bun": {}, "quickjs": {}},
        "retries": 0, "fragment_retries": 0, "extractor_retries": 0, "skip_unavailable_fragments": False, "socket_timeout": 30,
    }
