from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse, urlunparse

ALLOWED_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"}
SUPPORTED_BROWSERS = {"firefox", "chrome", "edge", "brave"}
WINDOWS_RESERVED = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}
INVALID_FILENAME = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


class ValidationError(ValueError):
    pass


def normalize_youtube_url(value: str) -> str:
    if not isinstance(value, str) or len(value) > 4096:
        raise ValidationError("Invalid URL")
    try:
        parsed = urlparse(value.strip())
    except ValueError:
        raise ValidationError("Malformed URL") from None
    host = (parsed.hostname or "").lower().rstrip(".")
    if parsed.scheme != "https" or host not in ALLOWED_HOSTS or parsed.netloc.lower() != host:
        raise ValidationError("Only HTTPS YouTube URLs are supported")
    query = parse_qs(parsed.query, keep_blank_values=False)
    if host == "youtu.be":
        video_id = parsed.path.strip("/").split("/")[0]
        if not video_id:
            raise ValidationError("Missing video ID")
        query = {key: vals for key, vals in query.items() if key in {"list", "index", "t"}}
        query["v"] = [video_id]
        parsed = parsed._replace(netloc="www.youtube.com", path="/watch")
    allowed_paths = ("/watch", "/playlist", "/shorts/", "/live/")
    if not (parsed.path in allowed_paths[:2] or parsed.path.startswith(allowed_paths[2:])):
        raise ValidationError("Unsupported YouTube page")
    allowed_query = {key: vals for key, vals in query.items() if key in {"v", "list", "index", "t", "start"}}
    for key in ("v", "list"):
        values = allowed_query.get(key)
        if values and (len(values) != 1 or not re.fullmatch(r"[a-zA-Z0-9_-]{1,160}", values[0])):
            raise ValidationError("Invalid video or playlist ID")
    if parsed.path.startswith(("/live/", "/shorts/")) and not re.fullmatch(r"/(live|shorts)/[a-zA-Z0-9_-]{1,160}/?", parsed.path):
        raise ValidationError("Invalid video path")
    if parsed.path == "/watch" and not (allowed_query.get("v") or allowed_query.get("list")):
        raise ValidationError("Missing video or playlist ID")
    if parsed.path == "/playlist" and not allowed_query.get("list"):
        raise ValidationError("Missing playlist ID")
    return urlunparse(("https", parsed.netloc.lower(), parsed.path.rstrip("/"), "", urlencode(allowed_query, doseq=True), ""))


def sanitize_filename(value: str, fallback: str = "download", max_length: int = 180) -> str:
    name = INVALID_FILENAME.sub("_", str(value)).strip(" .")
    name = re.sub(r"\s+", " ", name)
    if not name or name.upper() in WINDOWS_RESERVED:
        name = fallback
    return name[:max_length].rstrip(" .") or fallback


def safe_output_path(root: Path, relative: str) -> Path:
    root = root.expanduser().resolve()
    candidate = (root / relative).resolve()
    if candidate != root and root not in candidate.parents:
        raise ValidationError("Output path escapes the configured download folder")
    return candidate


def validate_request(message: object) -> dict:
    if not isinstance(message, dict):
        raise ValidationError("Request must be an object")
    msg_type = message.get("type")
    if not isinstance(msg_type,str) or msg_type not in {"PING", "GET_METADATA", "START_DOWNLOAD", "CANCEL_JOB", "GET_JOBS", "RETRY_JOB", "REMOVE_COMPLETED", "OPEN_OUTPUT_FOLDER"}:
        raise ValidationError("Unknown request type")
    request_id = message.get("requestId")
    if not (msg_type == "PING" and request_id is None) and (
            not isinstance(request_id, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", request_id)):
        raise ValidationError("Invalid requestId")
    if msg_type == "GET_METADATA":
        if type(message.get("useBrowserCookies", False)) is not bool:
            raise ValidationError("Invalid browser session preference")
        if message.get("useBrowserCookies") and message.get("cookieBrowser") not in tuple(SUPPORTED_BROWSERS):
            raise ValidationError("Invalid browser selection")
    fields = {"type", "requestId", "url", "jobId", "options", "useBrowserCookies", "cookieBrowser"}
    return {key: value for key, value in message.items() if key in fields}


def scoped_url(url: str, playlist: bool) -> str:
    parsed = urlparse(normalize_youtube_url(url))
    query = parse_qs(parsed.query)
    if playlist:
        if not query.get("list"):
            raise ValidationError("Choose a playlist URL for the entire playlist")
        return "https://www.youtube.com/playlist?" + urlencode({"list": query["list"][0]})
    if parsed.path == "/playlist" or (parsed.path == "/watch" and not query.get("v")):
        raise ValidationError("No current video. Choose Entire playlist explicitly")
    return urlunparse(parsed._replace(query=urlencode({"v":query["v"][0]}) if parsed.path == "/watch" else ""))
