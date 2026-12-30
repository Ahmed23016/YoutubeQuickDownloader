from __future__ import annotations

import json
import os
from pathlib import Path

DEFAULTS = {
    "videoFolder": str(Path.home() / "Downloads" / "YouTube" / "Video"),
    "audioFolder": str(Path.home() / "Downloads" / "YouTube" / "Audio"),
    "maxConcurrentJobs": 2,
    "keepPartials": True,
    "logging": False,
}


def config_path() -> Path:
    return Path(os.environ.get("YQD_CONFIG", Path.home() / ".youtube-quick-downloader" / "config.json"))


def load_settings(path: Path | None = None) -> dict:
    path = path or config_path()
    if not path.exists():
        return dict(DEFAULTS)
    try:
        loaded = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError) as exc:
        raise ValueError("Cannot read companion config.json. Check permissions and JSON syntax") from exc
    if not isinstance(loaded, dict):
        raise ValueError("Companion config.json must be an object")
    settings = {**DEFAULTS, **{k: v for k, v in loaded.items() if k in DEFAULTS}}
    for key in ("videoFolder", "audioFolder"):
        if not isinstance(settings[key], str) or not Path(settings[key]).expanduser().is_absolute():
            raise ValueError("Download folders must be absolute paths")
    if type(settings["maxConcurrentJobs"]) is not int or not 1 <= settings["maxConcurrentJobs"] <= 4:
        raise ValueError("maxConcurrentJobs must be an integer from 1 to 4")
    if type(settings["keepPartials"]) is not bool:
        raise ValueError("keepPartials must be true or false")
    return settings


def validate_uninstall(root: Path) -> None:
    """Check both the launcher override and the normal configuration before removal."""
    default = Path.home() / ".youtube-quick-downloader" / "config.json"
    for path in {config_path(), default}:
        if not path.is_absolute():
            raise ValueError("Cannot safely resolve a relative configuration override")
        try:
            path.stat()
        except FileNotFoundError:
            if path.is_symlink():
                raise ValueError("Broken configuration link")
        settings = load_settings(path)
        for key in ("audioFolder", "videoFolder"):
            folder = Path(settings[key]).expanduser()
            if folder.is_relative_to(root) or folder.resolve().is_relative_to(root.resolve()):
                raise ValueError("Move media out of the installation directory and update settings first")


if __name__ == "__main__":
    import sys
    validate_uninstall(Path(sys.argv[1]))
