from __future__ import annotations


def base_options() -> dict:
    """Options every yt-dlp call needs.

    YouTube rejects larger streams with HTTP 403 unless its JavaScript challenges are solved.
    yt-dlp enables only Deno by default, so allow any supported runtime that is installed.
    """
    return {
        "quiet": True, "no_warnings": True,
        "js_runtimes": {"deno": {}, "node": {}, "bun": {}, "quickjs": {}},
        "retries": 10, "fragment_retries": 10, "socket_timeout": 30,
    }
