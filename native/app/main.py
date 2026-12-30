from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import re
import shutil
import subprocess
import sys
import threading

from . import __version__
from .jobs import JobManager
from .metadata import extract_metadata
from .protocol import ProtocolError, iter_messages, write_message
from .security import ValidationError, validate_request


class NativeHost:
    def __init__(self, stdin=None, stdout=None):
        self.stdin = stdin or sys.stdin.buffer
        self.stdout = stdout or sys.stdout.buffer
        self.write_lock = threading.Lock()
        self.jobs = JobManager(self.send)
        self.metadata_pool = ThreadPoolExecutor(max_workers=2)
        self.slots = threading.BoundedSemaphore(4)

    def _metadata(self, message):
        request_id = message["requestId"]
        try:
            data = extract_metadata(message.get("url", ""), bool(message.get("useBrowserCookies")), message.get("cookieBrowser"))
            self.send({"type": "METADATA", "requestId": request_id, "data": data})
        except Exception as exc:
            self.send({"type":"ERROR", "requestId":request_id, "code":"METADATA_ERROR",
                       "message":JobManager._friendly_error(exc)})
        finally:
            self.slots.release()

    def send(self, message: dict) -> None:
        with self.write_lock:
            write_message(self.stdout, message)

    def handle(self, raw: object) -> None:
        request_id = raw.get("requestId") if isinstance(raw, dict) else None
        if not isinstance(request_id,str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", request_id):
            request_id = None
        try:
            message = validate_request(raw)
            kind = message["type"]
            if kind == "PING":
                self.send({"type": "PONG", "requestId": message.get("requestId"), "versions": versions()})
            elif kind == "GET_METADATA":
                if not self.slots.acquire(blocking=False):
                    raise ValueError("Metadata queue busy. Try again shortly")
                self.metadata_pool.submit(self._metadata, message)
            elif kind == "START_DOWNLOAD":
                job = self.jobs.create(message.get("url", ""), message.get("options"), request_id)
                self.send({"type": "JOB_CREATED", "requestId": request_id, "job": job})
            elif kind == "CANCEL_JOB":
                self.jobs.cancel(str(message.get("jobId", "")))
                self.send({"type": "OK", "requestId": request_id})
            elif kind == "GET_JOBS":
                self.send({"type": "JOBS", "requestId": request_id, "jobs": self.jobs.list()})
            elif kind == "RETRY_JOB":
                job = self.jobs.retry(str(message.get("jobId", "")), request_id)
                self.send({"type": "JOB_CREATED", "requestId": request_id, "job": job})
            elif kind == "REMOVE_COMPLETED":
                self.jobs.remove_completed(); self.send({"type": "OK", "requestId": request_id})
            elif kind == "OPEN_OUTPUT_FOLDER":
                self.jobs.open_folder(str(message.get("jobId", ""))); self.send({"type": "OK", "requestId": request_id})
        except (ValidationError, ValueError) as exc:
            self.send({"type": "ERROR", "requestId": request_id, "code": "INVALID_REQUEST", "message": str(exc)})
        except Exception as exc:
            print(f"Native request failed: {type(exc).__name__}", file=sys.stderr)
            self.send({"type": "ERROR", "requestId": request_id, "code": "NATIVE_ERROR", "message": friendly_error(exc)})

    def run(self) -> None:
        try:
            for message in iter_messages(self.stdin): self.handle(message)
        except ProtocolError as exc:
            print(f"Protocol error: {exc}", file=sys.stderr)
        except (BrokenPipeError, EOFError):
            pass
        finally:
            self.metadata_pool.shutdown(wait=True, cancel_futures=True)


def command_version(command: str) -> str:
    path = shutil.which(command)
    if not path: return "not found"
    try:
        line = subprocess.run([path, "-version"], capture_output=True, text=True, timeout=5, check=False).stdout.splitlines()[0]
        return line.split()[2] if len(line.split()) > 2 else line[:80]
    except Exception: return "unknown"


def versions() -> dict:
    try:
        import yt_dlp
        ytdlp = yt_dlp.version.__version__
    except Exception: ytdlp = "not found"
    return {"companion": __version__, "ytDlp": ytdlp, "ffmpeg": command_version("ffmpeg"), "ffprobe": command_version("ffprobe")}


def friendly_error(exc: Exception) -> str:
    return "Native companion error. Run the installation checker"


if __name__ == "__main__":
    try:
        NativeHost().run()
    except ValueError:
        print("Invalid companion configuration. Run the installation checker.", file=sys.stderr)
