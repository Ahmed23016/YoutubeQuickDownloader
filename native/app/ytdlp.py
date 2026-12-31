from __future__ import annotations


from contextlib import contextmanager

from .media_tools import MediaTools


class QuietLogger:
    # Extractor diagnostics can include signed media URLs, paths and profile data.
    def debug(self, *args, **kwargs):
        pass

    warning = error = info = debug


def _base_options() -> dict:
    """Options every yt-dlp call needs.

    YouTube rejects larger streams with HTTP 403 unless its JavaScript challenges are solved.
    yt-dlp enables only Deno by default, so allow any supported runtime that is installed.
    """
    return {
        "logger": QuietLogger(), "cachedir": False, "quiet": True, "no_warnings": True,
        "js_runtimes": {"deno": {}, "node": {}, "bun": {}, "quickjs": {}},
        "retries": 0, "fragment_retries": 0, "extractor_retries": 0, "skip_unavailable_fragments": False, "socket_timeout": 30,
    }

@contextmanager
def open_ydl(tools: MediaTools, options: dict):
    import yt_dlp

    location = str(tools.ffmpeg)
    # The pinned yt-dlp also uses a downloader-free FFmpeg check for HLS.
    # This is the same context variable set by its CLI for --ffmpeg-location.
    context = yt_dlp.postprocessor.FFmpegPostProcessor._ffmpeg_location
    token = context.set(location)
    try:
        with yt_dlp.YoutubeDL({**_base_options(), **options, "ffmpeg_location": location}) as ydl:
            yield ydl
    finally:
        context.reset(token)
