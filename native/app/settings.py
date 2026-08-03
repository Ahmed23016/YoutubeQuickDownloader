from __future__ import annotations

import json
from pathlib import Path

DEFAULTS = {
    "videoFolder": str(Path.home() / "Downloads" / "YouTube" / "Video"),
    "audioFolder": str(Path.home() / "Downloads" / "YouTube" / "Audio"),
    "maxConcurrentJobs": 2,
    "keepPartials": True,
    "logging": False,
}


def config_path() -> Path:
    return Path.home() / ".youtube-quick-downloader" / "config.json"


def load_settings() -> dict:
    path = config_path()
    if not path.exists():
        return dict(DEFAULTS)
    try:
        loaded = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return dict(DEFAULTS)
    return {**DEFAULTS, **{k: v for k, v in loaded.items() if k in DEFAULTS}}
