"""Shared release and capability checks for the media executables."""
from dataclasses import dataclass
from functools import lru_cache
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

MINIMUM_VERSION = (7, 1)
PROBE_OPTIONS = (
    "-v", "error", "-show_entries",
    "format=format_name,duration:format_tags=major_brand:"
    "stream=codec_type,codec_name,height,avg_frame_rate,bit_rate,duration,sample_rate,nb_frames:"
    "stream_disposition=attached_pic", "-of", "json",
)
VIDEO_TIMING_OPTIONS = ("-fps_mode", "passthrough", "-enc_time_base:v", "demux")
DECODE_OPTIONS = ("-nostdin", "-v", "error", "-xerror", "-err_detect", "explode", "-threads", "4")
NULL_OUTPUT_OPTIONS = ("-abort_on", "empty_output_stream", "-progress", "pipe:1", "-nostats", "-f", "null", "-")


@dataclass(frozen=True)
class MediaTools:
    ffmpeg: Path
    ffprobe: Path
    ffmpeg_version: str
    ffprobe_version: str


class MediaDependencyError(RuntimeError):
    """Fixed diagnostic safe to send over native messaging."""


def timing_stats(kind: str, path: Path) -> list[str]:
    stream = kind[0]
    fields = "{t} {samp}" if kind == "audio" else "{t}"
    return [f"-stats_enc_pre:{stream}", str(path), f"-stats_enc_pre_fmt:{stream}", fields]


def _dependency_error(tool: str, reason: str) -> MediaDependencyError:
    minimum = ".".join(map(str, MINIMUM_VERSION))
    return MediaDependencyError(f"{tool}: {reason}. Install FFmpeg and ffprobe {minimum} or newer on PATH.")


def _run(tool: str, command: list, reason: str) -> bytes:
    try:
        return subprocess.run(command, capture_output=True, timeout=5, check=True).stdout
    except (OSError, subprocess.SubprocessError):
        raise _dependency_error(tool, reason) from None


def _version(tool: str, executable: Path) -> str:
    output = _run(tool, [executable, "-version"], "could not run the version check")
    banner = re.match(rb"^" + tool.encode() + rb" version n?(\d{1,3})\.(\d{1,3})(\.\d{1,4})?(?=[\s+~-]|$)", output)
    if not banner:
        raise _dependency_error(tool, "could not identify a supported release version")
    version = b".".join(banner.groups()[:2]) + (banner[3] or b"")
    if (int(banner[1]), int(banner[2])) < MINIMUM_VERSION:
        raise _dependency_error(tool, f"version {version.decode()} is unsupported")
    return version.decode()


def _executable(tool: str) -> tuple:
    path = shutil.which(tool)
    if not path:
        raise _dependency_error(tool, "executable missing")
    filename = tool + (".exe" if os.name == "nt" else "")
    if os.name == "nt" and Path(path).suffix.lower() != ".exe":
        raise _dependency_error(tool, f"PATH selects a wrapper instead of {filename}")
    try:
        resolved = Path(path).resolve(strict=True)
        executable = resolved.parent / filename
        if not executable.is_file() or executable.resolve(strict=True) != resolved:
            raise _dependency_error(tool, f"expected the standard executable name {filename}")
        info = executable.stat()
    except OSError:
        raise _dependency_error(tool, "could not resolve the executable") from None
    return executable, info.st_size, info.st_mtime_ns


@lru_cache(maxsize=1)
def _check(ffmpeg_key: tuple, ffprobe_key: tuple) -> MediaTools:
    ffmpeg, ffprobe = ffmpeg_key[0], ffprobe_key[0]
    versions = _version("ffmpeg", ffmpeg), _version("ffprobe", ffprobe)
    # yt-dlp discovers FFprobe next to the explicit FFmpeg executable.
    if ffmpeg.parent != ffprobe.parent:
        raise _dependency_error("ffmpeg/ffprobe", "PATH selects tools from different directories")
    with tempfile.TemporaryDirectory(prefix="yqd-media-check-") as directory:
        root = Path(directory)
        fixture = root / "probe.nut"
        _run("ffmpeg", [ffmpeg, "-nostdin", "-v", "error",
                        "-f", "lavfi", "-i", "color=s=16x16:r=25",
                        "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono",
                        "-t", "0.12", "-c:v", "rawvideo", "-threads:v", "1", "-c:a", "pcm_s16le", fixture],
             "could not generate the local dependency fixture")
        output = _run("ffprobe", [ffprobe, *PROBE_OPTIONS, fixture],
                      "required JSON stream probing options are unavailable")
        try:
            data = json.loads(output)
            if data["format"]["format_name"] != "nut" or {
                stream["codec_type"] for stream in data["streams"]
            } != {"audio", "video"}:
                raise ValueError()
        except (ValueError, KeyError, TypeError):
            raise _dependency_error("ffprobe", "required JSON stream information is unavailable") from None
        stats = [root / "audio", root / "video"]
        reason = "required stream timing and decoding capabilities are unavailable"
        _run("ffmpeg", [ffmpeg, *DECODE_OPTIONS, "-i", fixture, "-map", "0:a:0", "-map", "0:V:0",
                        *VIDEO_TIMING_OPTIONS, *timing_stats("audio", stats[0]),
                        *timing_stats("video", stats[1]), *NULL_OUTPUT_OPTIONS], reason)
        if any(not path.is_file() or path.stat().st_size == 0 for path in stats):
            raise _dependency_error("ffmpeg", reason)
    return MediaTools(ffmpeg, ffprobe, *versions)


def require_media_tools() -> MediaTools:
    return _check(_executable("ffmpeg"), _executable("ffprobe"))


if __name__ == "__main__":
    try:
        tools = require_media_tools()
    except MediaDependencyError as exc:
        sys.exit(str(exc))
    print(f"[OK] ffmpeg {tools.ffmpeg_version} and ffprobe {tools.ffprobe_version}")
