from __future__ import annotations

import os
import json
import subprocess
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable

from .formats import audio_format_selector, video_format_selector
from .security import SUPPORTED_BROWSERS, normalize_youtube_url, sanitize_filename
from .settings import load_settings


class Cancelled(Exception):
    pass


class JobManager:
    def __init__(self, emit: Callable[[dict], None], settings: dict | None = None):
        self.emit = emit
        self.settings = settings or load_settings()
        self.jobs: dict[str, dict] = {}
        self.cancel_events: dict[str, threading.Event] = {}
        self.lock = threading.RLock()
        self.executor = ThreadPoolExecutor(max_workers=max(1, min(4, int(self.settings["maxConcurrentJobs"]))))

    def create(self, url: str, options: dict) -> dict:
        normalized = normalize_youtube_url(url)
        options = self._validate_options(options)
        job_id = str(uuid.uuid4())
        job = {"id": job_id, "url": normalized, "outputType": options["outputType"], "status": "queued", "progress": None}
        with self.lock:
            self.jobs[job_id] = job
            self.cancel_events[job_id] = threading.Event()
        self.executor.submit(self._run, job_id, options)
        return dict(job)

    def _validate_options(self, raw: object) -> dict:
        if not isinstance(raw, dict):
            raise ValueError("Options must be an object")
        output_type = raw.get("outputType")
        if output_type not in {"mp4", "mp3", "original-audio"}:
            raise ValueError("Invalid output type")
        bitrate = int(raw.get("bitrate", 192))
        if bitrate not in {128, 192, 256, 320}:
            raise ValueError("Invalid bitrate")
        browser = raw.get("cookieBrowser")
        if raw.get("useBrowserCookies") and browser not in SUPPORTED_BROWSERS:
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
            self.jobs[job_id].update(changes)
            snapshot = dict(self.jobs[job_id])
        self.emit({"type": "JOB_UPDATE", "job": snapshot})

    def _run(self, job_id: str, options: dict) -> None:
        try:
            import yt_dlp
            job = self.jobs[job_id]
            event = self.cancel_events[job_id]
            output_type = options["outputType"]
            folder = Path(self.settings["videoFolder"] if output_type == "mp4" else self.settings["audioFolder"]).expanduser()
            folder.mkdir(parents=True, exist_ok=True)
            template = "%(playlist_index)02d - %(title).170B [%(id)s].%(ext)s" if options["playlist"] else "%(title).180B [%(id)s].%(ext)s"
            ydl_options: dict = {
                "outtmpl": str(folder / template), "noplaylist": not options["playlist"], "continuedl": True,
                "nopart": not self.settings["keepPartials"], "progress_hooks": [lambda data: self._progress(job_id, event, data)],
                "postprocessor_hooks": [lambda data: self._postprocess(job_id, event, data)], "windowsfilenames": True,
                "quiet": True, "no_warnings": True, "noprogress": True,
                "ignoreerrors": "only_download" if options["playlist"] else False,
            }
            if options["useBrowserCookies"]:
                ydl_options["cookiesfrombrowser"] = (options["cookieBrowser"],)
            if options["liveFromStart"]:
                ydl_options["live_from_start"] = True
            if output_type == "mp4":
                ydl_options.update({"format": video_format_selector(options["mp4Mode"], options["height"], options["prefer60fps"]), "merge_output_format": "mp4"})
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
                info = ydl.extract_info(job["url"], download=True)
                output = ydl.prepare_filename(info)
            if event.is_set():
                raise Cancelled()
            if output_type == "mp3":
                output = str(Path(output).with_suffix(".mp3"))
            elif output_type == "mp4":
                output = str(Path(output).with_suffix(".mp4"))
            if not options["playlist"]:
                self._verify_output(Path(output), output_type)
            self._update(job_id, status="completed", progress=100, outputPath=output, title=info.get("title"))
            self.emit({"type": "JOB_COMPLETED", "job": dict(self.jobs[job_id])})
        except Cancelled:
            self._update(job_id, status="cancelled", error=None)
        except Exception as exc:
            message = self._friendly_error(exc)
            self._update(job_id, status="failed", error=message)
            self.emit({"type": "JOB_FAILED", "job": dict(self.jobs[job_id])})

    def _progress(self, job_id: str, event: threading.Event, data: dict) -> None:
        if event.is_set():
            raise Cancelled()
        if data.get("status") == "downloading":
            downloaded = data.get("downloaded_bytes") or 0
            total = data.get("total_bytes") or data.get("total_bytes_estimate")
            progress = round(downloaded * 100 / total, 1) if total else None
            info = data.get("info_dict") or {}
            self._update(job_id, status="downloading", progress=progress, downloadedBytes=downloaded,
                         totalBytes=total, speed=data.get("speed"), eta=data.get("eta"), title=info.get("title"),
                         outputPath=data.get("filename"))

    def _postprocess(self, job_id: str, event: threading.Event, data: dict) -> None:
        if event.is_set():
            raise Cancelled()
        name = str(data.get("postprocessor") or "").lower()
        output_type = self.jobs[job_id]["outputType"]
        status = "converting" if output_type == "mp3" else "merging" if "merger" in name else "embedding-metadata"
        self._update(job_id, status=status, progress=None)

    def cancel(self, job_id: str) -> dict:
        if job_id not in self.jobs:
            raise ValueError("Unknown job")
        self.cancel_events[job_id].set()
        return dict(self.jobs[job_id])

    def retry(self, job_id: str) -> dict:
        old = self.jobs.get(job_id)
        if not old or old["status"] not in {"failed", "cancelled"}:
            raise ValueError("Job cannot be retried")
        return self.create(old["url"], {"outputType": old["outputType"]})

    def list(self) -> list[dict]:
        with self.lock:
            return [dict(job) for job in self.jobs.values()]

    def remove_completed(self) -> None:
        with self.lock:
            for key in [key for key, job in self.jobs.items() if job["status"] in {"completed", "failed", "cancelled"}]:
                self.jobs.pop(key, None); self.cancel_events.pop(key, None)

    @staticmethod
    def _friendly_error(exc: Exception) -> str:
        text = str(exc)
        lowered = text.lower()
        if "ffmpeg" in lowered or "ffprobe" in lowered: return "FFmpeg or ffprobe is missing or processing failed"
        if "sign in" in lowered or "login" in lowered or "cookies" in lowered: return "Sign-in may be required; enable local browser-session access in settings"
        if "unavailable" in lowered or "private" in lowered: return "Video is unavailable or this account has no access"
        if "disk" in lowered or "no space" in lowered: return "The download disk is full"
        return text[:500] or "Download failed"

    def open_folder(self, job_id: str) -> None:
        job = self.jobs.get(job_id)
        if not job or not job.get("outputPath"):
            raise ValueError("Output folder is unavailable")
        folder = str(Path(job["outputPath"]).parent)
        if os.name == "nt": subprocess.Popen(["explorer.exe", folder], shell=False)
        elif os.name == "posix": subprocess.Popen(["xdg-open", folder], shell=False)

    @staticmethod
    def _verify_output(path: Path, output_type: str) -> None:
        if not path.is_file() or path.stat().st_size == 0:
            raise RuntimeError("Final output file was not created")
        result = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "stream=codec_type:stream_disposition=attached_pic", "-of", "json", str(path)],
            capture_output=True, text=True, timeout=30, check=False, shell=False,
        )
        if result.returncode != 0:
            raise RuntimeError("ffprobe could not verify the final output")
        streams = json.loads(result.stdout).get("streams") or []
        audio = [stream for stream in streams if stream.get("codec_type") == "audio"]
        playable_video = [stream for stream in streams if stream.get("codec_type") == "video" and not stream.get("disposition", {}).get("attached_pic")]
        if output_type == "mp4" and (not audio or not playable_video):
            raise RuntimeError("Final MP4 does not contain both video and audio")
        if output_type in {"mp3", "original-audio"} and (not audio or playable_video):
            raise RuntimeError("Final audio output contains no audio or includes playable video")
