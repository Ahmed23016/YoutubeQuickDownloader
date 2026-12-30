from __future__ import annotations


def available_qualities(info: dict) -> list[dict]:
    seen: dict[tuple[int, int], dict] = {}
    for fmt in info.get("formats") or []:
        height = fmt.get("height")
        if not height or fmt.get("vcodec") in (None, "none"):
            continue
        fps = round(float(fmt.get("fps") or 0))
        key = (int(height), fps)
        size = fmt.get("filesize") or fmt.get("filesize_approx")
        candidate = {
            "height": int(height), "fps": fps or None, "codec": fmt.get("vcodec"),
            "container": fmt.get("ext"), "hdr": bool(fmt.get("dynamic_range") not in (None, "SDR")),
            "estimatedSize": size, "formatId": fmt.get("format_id"),
        }
        if key not in seen or (size or 0) > (seen[key].get("estimatedSize") or 0):
            seen[key] = candidate
    return sorted(seen.values(), key=lambda item: (item["height"], item["fps"] or 0), reverse=True)


def choose_height(qualities: list[dict], requested: int | None) -> tuple[int | None, bool]:
    heights = sorted({q["height"] for q in qualities}, reverse=True)
    if not heights:
        return None, False
    if requested is None:
        return heights[0], False
    choices = [height for height in heights if height <= requested]
    selected = choices[0] if choices else heights[-1]
    return selected, selected != requested


def video_format_selector(mode: str, height: int | None, prefer_60fps: bool = False, max_video_bytes: int | None = None) -> str:
    """Build a yt-dlp selector whose fallbacks relax preferences before accepting a low-resolution combined stream.

    max_video_bytes steps "best available" down to the best stream that fits on disk.
    """
    limit = f"[height<={int(height)}]" if height else ""
    compatible = ("[ext=mp4][vcodec^=avc1]", "bestaudio[ext=m4a]")
    anything = ("", "bestaudio")
    codecs = [compatible, anything] if mode == "compatible" else [anything]
    sizes = [f"[protocol^=https][filesize<?{int(max_video_bytes)}]", ""] if max_video_bytes else [""]
    rates = ["[fps>=50]", ""] if prefer_60fps else [""]
    choices = [f"bestvideo{limit}{size}{rate}{video}+{audio}" for size in sizes for video, audio in codecs for rate in rates]
    if mode == "compatible":
        return "/".join([choice for choice in choices if "avc1" in choice] +
                        [f"best{limit}[ext=mp4][vcodec^=avc1][acodec^=mp4a]"])
    return "/".join([*choices, f"best{limit}"])


def audio_format_selector(original: bool = False) -> str:
    return "bestaudio/best" if original else "bestaudio/best"
