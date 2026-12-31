from __future__ import annotations

import glob
import tempfile
import os
import json
import shutil
import subprocess
import threading
import uuid
from fractions import Fraction
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable

from .formats import audio_format_selector, video_format_selector
from .security import SUPPORTED_BROWSERS, ValidationError, scoped_url
from .settings import load_settings
from .ytdlp import base_options

DISK_RESERVE = 1024 ** 3
AUDIO_ALLOWANCE = 512 * 1024 ** 2
MAX_ATTEMPTS = 4
TERMINAL = {"failed", "cancelled", "completed", "partial"}


class OutputError(RuntimeError):
    """Fixed, user-safe errors generated inside the companion."""


class Cancelled(Exception):
    pass


class InsufficientSpace(Exception):
    pass


class JobManager:
    def __init__(self, emit: Callable[[dict], None], settings: dict | None = None):
        self.emit = emit
        self.settings = settings or load_settings()
        self.jobs: dict[str, dict] = {}
        self.job_options: dict[str, dict] = {}
        self.verified = {}
        self.cancel_events: dict[str, threading.Event] = {}
        self.lock = threading.RLock()
        self.executor = ThreadPoolExecutor(max_workers=max(1, min(4, int(self.settings["maxConcurrentJobs"]))))

    def create(self, url: str, options: dict, request_id=None, *, prior=None) -> dict:
        options = self._validate_options(options)
        normalized = scoped_url(url, options["playlist"])
        job_id = str(uuid.uuid4())
        job = {"id": job_id, "url": normalized, "outputType": options["outputType"], "status": "queued", "revision": 0, "progress": None}
        with self.lock:
            for existing in self.jobs.values():
                if request_id and existing.get("startId") == request_id:
                    if existing["url"] != normalized or self.job_options[existing["id"]] != options:
                        raise ValueError("Request ID already in use")
                    return dict(existing)
                if (existing["status"] not in TERMINAL and existing["url"] == normalized
                        and existing["outputType"] == options["outputType"]):
                    raise ValueError("This item is already queued. Check Downloads")
            if len(self.jobs) >= 100:
                raise ValueError("Job limit reached. Remove finished jobs and try again")
            job["startId"] = request_id
            self.jobs[job_id] = job
            self.job_options[job_id] = options
            self.cancel_events[job_id] = threading.Event()
            self.verified[job_id] = dict(prior or {})
            self.executor.submit(self._run, job_id, options)
            return dict(job)

    def _validate_options(self, raw: object) -> dict:
        if not isinstance(raw, dict):
            raise ValueError("Options must be an object")
        flags = {"prefer60fps", "playlist", "embedThumbnail", "embedMetadata", "useBrowserCookies", "liveFromStart"}
        if raw.keys() - flags - {"height","outputType","bitrate","cookieBrowser","mp4Mode"}:
            raise ValueError("Unsupported download option")
        if any(type(raw[key]) is not bool for key in flags & raw.keys()):
            raise ValueError("Use boolean preferences")
        height = raw.get("height")
        if height is not None and (type(height) is not int or not 1 <= height <= 9999):
            raise ValueError("Invalid maximum height")
        if raw.get("mp4Mode", "compatible") not in ("compatible","best"):
            raise ValueError("Invalid MP4 mode")
        output_type = raw.get("outputType")
        if output_type not in ("mp4", "mp3", "original-audio"):
            raise ValueError("Invalid output type")
        bitrate = raw.get("bitrate", 192)
        if type(bitrate) is not int or bitrate not in {128, 192, 256, 320}:
            raise ValueError("Invalid bitrate")
        browser = raw.get("cookieBrowser")
        if (raw.get("useBrowserCookies") or browser is not None) and browser not in tuple(SUPPORTED_BROWSERS):
            raise ValueError("Invalid cookie browser")
        return {
            "outputType": output_type, "bitrate": bitrate,
            "height": int(raw["height"]) if raw.get("height") else None,
            "mp4Mode": raw.get("mp4Mode") if raw.get("mp4Mode") in {"compatible", "best"} else "compatible",
            "prefer60fps": bool(raw.get("prefer60fps")), "playlist": bool(raw.get("playlist")),
            "embedThumbnail": raw.get("embedThumbnail", True), "embedMetadata": raw.get("embedMetadata", True),
            "useBrowserCookies": bool(raw.get("useBrowserCookies")), "cookieBrowser": browser,
            "liveFromStart": bool(raw.get("liveFromStart")),
        }

    def _update(self, job_id: str, **changes) -> None:
        with self.lock:
            job = self.jobs.get(job_id)
            if job is None or job.get("status") in TERMINAL:
                return
            if job.get("status") == "cancelling" and changes.get("status") != "cancelled":
                if changes.get("status") not in TERMINAL:
                    return
                changes.update(status="cancelled", error=None, progress=None)
            if changes.get("status") != "downloading":
                job.update(speed=None, eta=None, downloadedBytes=None, totalBytes=None, progress=None)
            if changes.get("title"):
                changes["title"] = str(changes["title"])[:250]
            job.update(changes)
            job["revision"] = job.get("revision", 0) + 1
            snapshot = dict(self.jobs[job_id])
            self.emit({"type": "JOB_UPDATE", "job": snapshot})
            if snapshot.get("status") in {"completed","failed"}:
                self.emit({"type": "JOB_" + snapshot["status"].upper(), "job": snapshot})

    def _run(self, job_id: str, options: dict) -> None:
        try:
            with self.lock:
                job = self.jobs.get(job_id)
                if not job or job["status"] in TERMINAL:
                    return
                event = self.cancel_events[job_id]
                if event.is_set():
                    raise Cancelled()
                self._update(job_id, status="loading-metadata")
            import yt_dlp
            output_type = options["outputType"]
            folder = Path(self.settings["videoFolder"] if output_type == "mp4" else self.settings["audioFolder"]).expanduser()
            folder.mkdir(parents=True, exist_ok=True)
            if options["playlist"]:
                self._update(job_id, status="loading-metadata")
                params = {**base_options(), "extract_flat": "in_playlist", "playlistend": 501}
                if options["useBrowserCookies"]:
                    params["cookiesfrombrowser"] = (options["cookieBrowser"],)
                with yt_dlp.YoutubeDL(params) as ydl:
                    info = self._download(ydl, job["url"], event, metadata=True)
                entries = list(info.get("entries") or [])
                if len(entries) > 500 or (info.get("playlist_count") or 0) > 500:
                    raise OutputError("Playlists over 500 items cannot be queued")
                missing = max(0, (info.get("playlist_count") or 0) - len(entries))
                self._collection(job_id, options, folder, event, entries + [None] * missing, info.get("title"))
            else:
                self._item(job_id, options, folder, event, job["url"])
        except Cancelled:
            self._update(job_id, status="cancelled", error=None)
        except Exception as exc:
            message = self._friendly_error(exc)
            self._update(job_id, status="failed", error=message)

    def _collection(self, job_id, options, folder, event, entries, title):
        counts = dict(total=len(entries), completed=0, failed=0, skipped=0, cancelled=0)
        first = None
        error = None
        for index, entry in enumerate(entries, 1):
            if event.is_set():
                break
            self._update(job_id, status="loading-metadata", counts=counts.copy(), item=index, title=title, error=error, outputPath=first)
            if not entry or not entry.get("id") or (
                    not options.get("useBrowserCookies") and entry.get("availability") in
                    {"private","premium_only","subscriber_only","needs_auth"}):
                counts["skipped"] += 1
                continue
            try:
                url = scoped_url("https://www.youtube.com/watch?v=" + entry["id"], False)
                prior = self.verified.get(job_id, {}).get((index, url))
                if prior and self._unchanged(*prior):
                    result = {"outputPath": str(prior[0])}
                else:
                    result = self._item(job_id, options, folder, event, url, index)
                first = first or result["outputPath"]
                counts["completed"] += 1
            except Cancelled:
                event.set()
                break
            except Exception as exc:
                counts["failed"] += 1
                error = self._friendly_error(exc)
        if event.is_set():
            counts["cancelled"] = len(entries) - sum(counts[k] for k in ("completed","failed","skipped"))
            state = "cancelled"
        elif not first:
            state = "failed"
            error = error or "No available playlist items produced verified files"
        else:
            state = "completed" if counts["completed"] == len(entries) else "partial"
        self._update(job_id, status=state, counts=counts, outputPath=first, title=title,
                     progress=100 if state == "completed" else None, error=error)

    @staticmethod
    def _unchanged(path, previous):
        try:
            current = path.lstat()
        except OSError:
            return False
        return (os.path.samestat(previous, current) and previous.st_size == current.st_size
                and previous.st_mtime_ns == current.st_mtime_ns)

    def _item(self, job_id, options, folder, event, url, index=None):
        if event.is_set():
            raise Cancelled()
        folder = folder.resolve()
        stage = Path(tempfile.mkdtemp(prefix=".yqd-", dir=folder))
        published = False
        try:
            result = self._transfer(job_id, options, stage, event, url, index)
            source = Path(result["outputPath"])
            target = folder / source.name
            signature = source.stat()
            # Cancellation, non-replacing publication and the visible outcome share one lock.
            with self.lock:
                if event.is_set():
                    raise Cancelled()
                try:
                    if os.name == "nt":
                        source.rename(target)
                    else:
                        os.link(source, target)
                except FileExistsError as exc:
                    raise FileExistsError("Output already exists. Move it before retrying") from exc
                published = True
                result = {**result, "outputPath": str(target)}
                if index is None:
                    self._update(job_id, status="completed", progress=100, **result)
                else:
                    self.verified[job_id][index, url] = (target, signature)
                    job = self.jobs[job_id]
                    counts = dict(job["counts"])
                    counts["completed"] += 1
                    state = "loading-metadata"
                    if index == counts["total"]:
                        state = "completed" if counts["completed"] == index else "partial"
                    self._update(job_id, status=state, counts=counts, outputPath=job.get("outputPath") or str(target),
                                 progress=100 if state == "completed" else None)
                return result
        finally:
            if published or not self.settings["keepPartials"] or not any(stage.iterdir()):
                shutil.rmtree(stage, ignore_errors=True)

    def _transfer(self, job_id, options, folder, event, url, index):
        import yt_dlp
        output_type = options["outputType"]
        template = (f"{index:02} - " if index else "") + "%(title).170B [%(id)s].%(ext)s"
        final_paths = []
        ydl_options: dict = {
            "post_hooks": [final_paths.append],
            "outtmpl": str(folder).replace("%", "%%") + os.sep + template, "noplaylist": True, "continuedl": True,
            "nopart": False, "progress_hooks": [lambda data: self._progress(job_id, event, data)],
            "postprocessor_hooks": [lambda data: self._postprocess(job_id, event, data)], "windowsfilenames": True,
            **base_options(), "noprogress": True,
            "ignoreerrors": False,
        }
        if options["useBrowserCookies"]:
            ydl_options["cookiesfrombrowser"] = (options["cookieBrowser"],)
        if options["liveFromStart"]:
            ydl_options["live_from_start"] = True
        if output_type == "mp4":
            ydl_options["postprocessors"] = [{"key": "FFmpegVideoRemuxer", "preferedformat": "mp4"}]
            # Merging needs room for the source streams and the merged file at the same time.
            budget = None if options["height"] else max(1, (shutil.disk_usage(folder).free - DISK_RESERVE) // 2 - AUDIO_ALLOWANCE)
            ydl_options.update({"format": video_format_selector(options["mp4Mode"], options["height"], options["prefer60fps"], budget), "merge_output_format": "mp4"})
        elif output_type == "mp3":
            ydl_options["format"] = audio_format_selector()
            processors = [{"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": str(options["bitrate"])}]
            if options["embedMetadata"]:
                processors.append({"key": "FFmpegMetadata"})
            if options["embedThumbnail"]:
                ydl_options["writethumbnail"] = True
                processors.append({"key": "EmbedThumbnail"})
            ydl_options["postprocessors"] = processors
        else:
            ydl_options.update({"format": audio_format_selector(True), "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "best"}]})
        self._update(job_id, status="loading-metadata")
        with yt_dlp.YoutubeDL(ydl_options) as ydl:
            info = self._download(ydl, url, event, folder=folder if output_type == "mp4" else None,
                                  retry=lambda: self._update(job_id, status="retrying"))

        if event.is_set():
            raise Cancelled()
        if len(final_paths) != 1:
            raise OutputError("Expected one finished media file")
        path = Path(final_paths[0]).resolve()
        if path.parent != folder.resolve() or Path(final_paths[0]).is_symlink():
            raise OutputError("Unexpected output destination")
        self._update(job_id, status="finalizing")
        details = self._verify_output(path, output_type, options["mp4Mode"], options["bitrate"])
        if output_type == "mp4" and options["height"]:
            if not details["height"] or details["height"] > options["height"]:
                raise OutputError("The output exceeds the requested maximum height")
            details["requestedHeight"] = options["height"]
        if output_type == "original-audio":
            codec = str(info.get("acodec") or "").split(".")[0]
            if codec and details["audio"] != {"mp4a":"aac","vorbis":"vorbis"}.get(codec, codec):
                raise OutputError("Original audio codec could not be preserved")
        return dict(outputPath=str(path), media=details, title=info.get("title"))

    @staticmethod
    def _download(ydl, url: str, event: threading.Event, *, folder=None, metadata=False, retry=None) -> dict:
        """Download, re-extracting on 403: media URLs can expire mid-transfer and partial files resume."""
        for attempt in range(1, MAX_ATTEMPTS + 1):
            if event.is_set():
                raise Cancelled()
            try:
                if folder is not None:
                    JobManager._check_space(folder, ydl.extract_info(url, download=False))
                    if event.is_set():
                        raise Cancelled()
                return ydl.extract_info(url, download=not metadata)
            except Exception as exc:
                if event.is_set():
                    raise Cancelled() from exc
                transient = any(code in str(exc).lower() for code in (
                    "http error 403", "http error 429", "http error 502", "http error 503",
                    "http error 504", "timed out", "connection reset"))
                if attempt == MAX_ATTEMPTS or not transient:
                    raise
                if retry:
                    retry()
                event.wait(2 * attempt)
        raise OutputError("Download failed")

    @staticmethod
    def _check_space(folder: Path, info: dict) -> None:
        parts = info.get("requested_formats") or [info]
        size = sum(part.get("filesize") or part.get("filesize_approx") or 0 for part in parts)
        if not size or info.get("is_live"):
            return
        existing = sum(path.stat().st_size for path in folder.glob(f"*{glob.escape('[' + str(info.get('id')) + ']')}*") if path.is_file())
        needed = size * (2 if len(parts) > 1 else 1) - existing
        free = shutil.disk_usage(folder).free
        if needed > free:
            raise InsufficientSpace(f"Not enough disk space: this quality needs about {needed / 1024 ** 3:.1f} GB but only {free / 1024 ** 3:.1f} GB is free. Choose a lower quality or free up space")

    def _progress(self, job_id: str, event: threading.Event, data: dict) -> None:
        if event.is_set():
            raise Cancelled()
        if data.get("status") == "downloading":
            downloaded = data.get("downloaded_bytes") or 0
            total = data.get("total_bytes") or data.get("total_bytes_estimate")
            progress = min(100, round(downloaded * 100 / total, 1)) if total else None
            info = data.get("info_dict") or {}
            self._update(job_id, status="downloading", progress=progress, downloadedBytes=downloaded,
                         totalBytes=total, speed=data.get("speed"), eta=data.get("eta"), title=info.get("title"),
                         estimated=not bool(data.get("total_bytes")))

    def _postprocess(self, job_id: str, event: threading.Event, data: dict) -> None:
        if event.is_set():
            raise Cancelled()
        name = str(data.get("postprocessor") or "").lower()
        output_type = self.jobs[job_id]["outputType"]
        status = ("merging" if "merger" in name else "remuxing" if "remux" in name
                  else "converting" if "extractaudio" in name and output_type == "mp3"
                  else "embedding-metadata" if "metadata" in name or "thumbnail" in name else "finalizing")
        self._update(job_id, status=status, progress=None)

    def cancel(self, job_id: str) -> dict:
        with self.lock:
            job = self.jobs.get(job_id)
            if not job:
                raise ValueError("Unknown job")
            if job["status"] not in TERMINAL:
                self.cancel_events[job_id].set()
                self._update(job_id, status="cancelled" if job["status"] == "queued" else "cancelling")
            return dict(job)

    def retry(self, job_id: str, request_id=None) -> dict:
        with self.lock:
            old = self.jobs.get(job_id)
            if not old or old["status"] not in {"failed", "cancelled", "partial"}:
                raise ValueError("Job cannot be retried")
            return self.create(old["url"], self.job_options[job_id], request_id, prior=self.verified[job_id])

    def list(self) -> list[dict]:
        with self.lock:
            return [dict(job) for job in self.jobs.values()]

    def remove_completed(self) -> None:
        with self.lock:
            for key in [key for key, job in self.jobs.items() if job["status"] in {"completed", "partial", "failed", "cancelled"}]:
                self.verified.pop(key, None)
                self.jobs.pop(key, None); self.job_options.pop(key, None); self.cancel_events.pop(key, None)

    @staticmethod
    def _friendly_error(exc: Exception) -> str:
        text = str(exc)
        lowered = text.lower()
        if isinstance(exc, (InsufficientSpace, OutputError, ValidationError)): return text
        if isinstance(exc, FileExistsError): return "Output already exists. Move it before retrying"
        if isinstance(exc, PermissionError): return "Cannot write to the configured destination"
        if "timed out" in lowered: return "Connection timed out. Check connectivity and retry"
        if "requested format" in lowered:
            return "Requested format unavailable. Compatible MP4 requires H.264 and AAC. Try Best-quality MP4 or another quality"
        if "disk" in lowered or "no space" in lowered: return "The download disk is full"
        if "403" in lowered: return "YouTube refused the download (HTTP 403). Check access and run the dependency checker"
        if "ffmpeg" in lowered or "ffprobe" in lowered: return "FFmpeg or ffprobe is missing or processing failed"
        if "sign in" in lowered or "login" in lowered or "cookies" in lowered: return "Sign-in may be required; enable local browser-session access in settings"
        if "unavailable" in lowered or "private" in lowered: return "Video is unavailable or this account has no access"
        return "Media request failed. Check access, dependencies and the destination"

    def open_folder(self, job_id: str) -> None:
        job = self.jobs.get(job_id)
        if not job or not job.get("outputPath"):
            raise ValueError("Output folder is unavailable")
        folder = str(Path(job["outputPath"]).parent)
        if os.name == "nt": subprocess.Popen(["explorer.exe", folder], shell=False)
        elif os.name == "posix": subprocess.Popen(["xdg-open", folder], shell=False)

    @staticmethod
    def _verify_output(path: Path, output_type: str, mode="compatible", bitrate=None) -> dict:
        if not path.is_file() or path.stat().st_size == 0:
            raise OutputError("Final output file was not created")
        result = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=format_name,duration:format_tags=major_brand:stream=codec_type,codec_name,height,avg_frame_rate,bit_rate,duration,sample_rate,nb_frames:stream_disposition=attached_pic", "-of", "json", str(path)],
            capture_output=True, text=True, timeout=120, check=False, shell=False,
        )
        if result.returncode != 0:
            raise OutputError("ffprobe could not verify the final output")
        probe = json.loads(result.stdout)
        fmt = probe.get("format", {})
        containers = fmt.get("format_name", "").split(",")
        streams = probe.get("streams") or []
        audio = [stream for stream in streams if stream.get("codec_type") == "audio"]
        playable_video = [stream for stream in streams if stream.get("codec_type") == "video" and not stream.get("disposition", {}).get("attached_pic")]
        if output_type == "mp4" and (not audio or not playable_video):
            raise OutputError("Final MP4 does not contain both video and audio")
        if output_type in {"mp3", "original-audio"} and (not audio or playable_video):
            raise OutputError("Final audio output contains no audio or includes playable video")

        audio_codec = audio[0].get("codec_name")
        video_codec = playable_video[0].get("codec_name") if playable_video else None
        suffix = path.suffix.lower()
        if output_type == "mp4":
            brand = fmt.get("tags", {}).get("major_brand", "").strip()
            if ("mp4" not in containers or suffix != ".mp4"
                    or brand.startswith(("qt", "3g", "M4A")) or not video_codec or not audio_codec):
                raise OutputError("Expected an MP4 container. Choose another quality")
            if mode == "compatible" and (video_codec != "h264" or audio_codec != "aac"):
                raise OutputError("Compatible MP4 requires H.264 and AAC. Try Best-quality MP4")
        elif output_type == "mp3":
            if "mp3" not in containers or audio_codec != "mp3" or suffix != ".mp3":
                raise OutputError("Expected MP3 audio in an MP3 file")
            if bitrate and abs(int(audio[0].get("bit_rate") or 0) - bitrate * 1000) > bitrate * 50:
                raise OutputError("Requested MP3 bitrate was not produced")
        else:
            allowed = {".m4a": ("mp4", {"aac","alac"}), ".opus": ("ogg", {"opus"}),
                       ".webm": ("webm", {"opus","vorbis"}), ".ogg": ("ogg", {"opus","vorbis"}),
                       ".aac": ("aac", {"aac"}), ".mp3": ("mp3", {"mp3"}), ".flac": ("flac", {"flac"})}
            container, codecs = allowed.get(suffix, (None, set()))
            if container not in containers or audio_codec not in codecs:
                raise OutputError("Unsupported original audio representation")
        JobManager._verify_decoded_streams(path, fmt, streams, audio, playable_video)
        return {"audio": audio_codec, "video": video_codec, "container": suffix[1:],
                "height": playable_video[0].get("height") if playable_video else None,
                "fps": playable_video[0].get("avg_frame_rate") if playable_video else None,
                "bitrate": audio[0].get("bit_rate")}

    @staticmethod
    def _verify_decoded_streams(path, fmt, streams, audio, playable_video):
        # Decode both streams in one pass. Separate sinks keep concurrent FFmpeg
        # statistics writers from interleaving partial lines on stdout.
        required = {"audio": audio[0]}
        maps = ["-map", "0:a:0"]
        if playable_video:
            required["video"] = playable_video[0]
            maps += ["-map", "0:V:0", "-fps_mode", "passthrough", "-enc_time_base:v", "demux"]
        duration = float(fmt.get("duration") or 0)
        with tempfile.TemporaryDirectory(prefix="yqd-verify-") as scratch:
            stats = []
            for kind in required:
                fields = "{t} {samp}" if kind == "audio" else "{t}"
                stats += [f"-stats_enc_pre:{kind[0]}", str(Path(scratch) / kind),
                          f"-stats_enc_pre_fmt:{kind[0]}", fields]
            decoded = subprocess.run(
                ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-err_detect", "explode",
                 "-threads", "4", "-i", str(path), *maps, *stats, "-abort_on", "empty_output_stream",
                 "-progress", "pipe:1", "-nostats", "-f", "null", "-"],
                capture_output=True, timeout=max(120, duration * 2), check=False,
            )
            if decoded.returncode or decoded.stderr:
                raise OutputError("Media is incomplete or unreadable")
            for kind, stream in required.items():
                declared = float(stream.get("duration") or 0)
                if declared:
                    with (Path(scratch) / kind).open(encoding="ascii") as samples:
                        JobManager._check_stream_duration(kind, stream, declared, samples)

        # Some formats have only a container duration. Use it when the required
        # streams account for the whole timed presentation.
        timed = [stream for stream in streams if not stream.get("disposition", {}).get("attached_pic")]
        if duration and len(timed) == len(required) and any(not s.get("duration") for s in required.values()):
            times = [int(line[12:]) for line in decoded.stdout.splitlines()
                     if line.startswith(b"out_time_us=") and line[12:].isdigit()]
            if not times or max(times) / 1_000_000 + 0.1 < duration:
                raise OutputError("Media is shorter than its declared duration")

    @staticmethod
    def _check_stream_duration(kind, stream, declared, samples):
        first, end, frame_count = float("inf"), float("-inf"), 0
        sample_rate = int(stream.get("sample_rate") or 0)
        for line in samples:
            frame_count += 1
            timestamp, *counts = line.split()
            if timestamp == "N/A":
                continue
            start = float(timestamp)
            first = min(first, start)
            end = max(end, start + (int(counts[0]) / sample_rate if counts and sample_rate else 0))
        coverage = end - first
        if kind == "video":
            # Variable-rate video can hold its final frame for an arbitrary time.
            # When available, the declared frame count verifies that frame too.
            if frame_count == int(stream.get("nb_frames") or -1):
                return
            rate = stream.get("avg_frame_rate")
            if rate and rate != "0/0":
                coverage += 1 / float(Fraction(rate))
        if coverage + 0.1 < declared:
            raise OutputError("Media is shorter than its declared stream duration")
