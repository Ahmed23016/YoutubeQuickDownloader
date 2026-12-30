from __future__ import annotations

from .formats import available_qualities
from .security import SUPPORTED_BROWSERS, normalize_youtube_url
from .ytdlp import base_options


def extract_metadata(url: str, use_cookies: bool = False, cookie_browser: str | None = None) -> dict:
    import yt_dlp

    normalized = normalize_youtube_url(url)
    options: dict = {**base_options(), "skip_download": True, "extract_flat": False}
    if use_cookies:
        if cookie_browser not in SUPPORTED_BROWSERS:
            raise ValueError("Unsupported cookie browser")
        options["cookiesfrombrowser"] = (cookie_browser,)
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(normalized, download=False)
    entries = info.get("entries") if isinstance(info, dict) else None
    representative = next((item for item in (entries or []) if item), info)
    return {
        "url": normalized,
        "id": representative.get("id"),
        "title": representative.get("title") or info.get("title"),
        "channel": representative.get("channel") or representative.get("uploader"),
        "duration": representative.get("duration"),
        "thumbnail": representative.get("thumbnail"),
        "isLive": bool(representative.get("is_live")),
        "liveStatus": representative.get("live_status"),
        "pageType": "playlist" if entries is not None else "video",
        "playlist": entries is not None,
        "playlistTitle": info.get("title") if entries is not None else representative.get("playlist_title"),
        "playlistCount": len(entries) if entries is not None else None,
        "qualities": available_qualities(representative),
        "audioAvailable": any(f.get("acodec") not in (None, "none") for f in representative.get("formats") or []),
    }
