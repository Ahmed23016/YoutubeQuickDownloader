from __future__ import annotations

from urllib.parse import parse_qs, urlparse

from .media_tools import MediaTools, require_media_tools
from .formats import available_qualities
from .security import SUPPORTED_BROWSERS, normalize_youtube_url, scoped_url
from .ytdlp import open_ydl


def extract_metadata(url: str, use_cookies: bool = False, cookie_browser: str | None = None,
                     tools: MediaTools | None = None) -> dict:
    normalized = normalize_youtube_url(url)
    parsed = urlparse(normalized)
    query = parse_qs(parsed.query)
    only = parsed.path == "/playlist" or (parsed.path == "/watch" and not query.get("v"))
    options: dict = {"skip_download": True, "extract_flat": "in_playlist", "noplaylist": not only, "playlistend": 501}
    if use_cookies:
        if cookie_browser not in SUPPORTED_BROWSERS:
            raise ValueError("Unsupported cookie browser")
        options["cookiesfrombrowser"] = (cookie_browser,)
    with open_ydl(tools or require_media_tools(), options) as ydl:
        info = ydl.extract_info(scoped_url(normalized, only), download=False)
    entries = info.get("entries") if isinstance(info, dict) else None
    representative = info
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
        "playlist": bool(query.get("list")), "playlistOnly": only,
        "playlistTitle": info.get("title") if entries is not None else representative.get("playlist_title"),
        "playlistCount": len(entries) if entries is not None else None,
        "qualities": available_qualities(representative),
        "audioBytes": max((f.get("filesize") or f.get("filesize_approx") or 0
                           for f in representative.get("formats") or []
                           if f.get("vcodec") == "none" and f.get("acodec") not in (None,"none")), default=0),
        "audioAvailable": any(f.get("acodec") not in (None, "none") for f in representative.get("formats") or []),
    }
