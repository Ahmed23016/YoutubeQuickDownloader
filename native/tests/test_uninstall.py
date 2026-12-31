import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


@unittest.skipUnless(os.name == "nt", "Windows uninstall")
class UninstallTests(unittest.TestCase):
    def test_preflight(self):
        for case in ("home", "absolute", "override", "invalid", "wrong_type", "safe"):
            with self.subTest(case=case), tempfile.TemporaryDirectory() as tmp:
                # Windows TEMP can use a short-name alias. Start from the physical test directory.
                home = Path(tmp).resolve(strict=True)
                local = home / "AppData/Local"
                root = local / "YouTubeQuickDownloader"
                media = root / "native/nested"
                media.mkdir(parents=True)
                sentinel = media / "keep.mp4"
                sentinel.write_bytes(b"fixture")
                launcher = root / "youtube-quick-downloader-host.cmd"
                launcher.write_text("fixture")
                if case == "wrong_type":
                    (root / "manifests").touch()
                config = home / ".youtube-quick-downloader/config.json"
                config.parent.mkdir()
                env = dict(os.environ, USERPROFILE=str(home), LOCALAPPDATA=str(local))
                env.pop("YQD_CONFIG", None)
                if case == "override":
                    config = home / "custom.json"
                    env["YQD_CONFIG"] = str(config)
                folder = str(media) if case in ("absolute", "override") else str(Path("~") / media.relative_to(home))
                if case in ("safe", "wrong_type"):
                    folder = str(home / "Downloads")
                config.write_text("{" if case == "invalid" else json.dumps({"audioFolder": folder}))
                script = home / "scripts/uninstall-windows.ps1"
                script.parent.mkdir()
                # Redirect every registry reference to the disposable test tree.
                source = Path("scripts/uninstall-windows.ps1").read_text()
                script.write_text(source.replace("HKCU:", "$env:USERPROFILE\\dummy"))
                shutil.copytree("native/app", home / "native/app", ignore=shutil.ignore_patterns("__pycache__"))
                result = subprocess.run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass",
                                         "-File", script, "-KeepConfiguration"], env=env, capture_output=True)
                self.assertTrue(config.exists())
                if case == "safe":
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertFalse(root.exists())
                else:
                    self.assertTrue(sentinel.is_file(), case)
                    self.assertTrue(launcher.exists())
                    self.assertNotEqual(result.returncode, 0)

    def test_refuses_redirected_installation_ancestor(self):
        with tempfile.TemporaryDirectory() as tmp:
            lab = Path(tmp).resolve()
            physical = lab / "separate-tree"
            root = physical / "nested/YouTubeQuickDownloader"
            sentinel = root / "native/media/keep.mp4"
            sentinel.parent.mkdir(parents=True)
            sentinel.write_bytes(b"fixture")
            (root / "youtube-quick-downloader-host.cmd").write_text("fixture")
            alias = lab / "parent"
            subprocess.run(
                ["powershell.exe", "-NoProfile", "-Command",
                 "New-Item -ItemType Junction -Path $env:YQD_ALIAS -Target $env:YQD_PHYSICAL"],
                env=dict(os.environ, YQD_ALIAS=str(alias), YQD_PHYSICAL=str(physical)),
                check=True, capture_output=True,
            )
            try:
                local = alias / "nested"
                self.assertEqual(local.resolve(), root.parent)
                self.assertTrue(root.is_relative_to(lab))
                env = dict(os.environ, USERPROFILE=str(lab), LOCALAPPDATA=str(local))
                env.pop("YQD_CONFIG", None)
                script = lab / "scripts/uninstall-windows.ps1"
                script.parent.mkdir()
                source = Path("scripts/uninstall-windows.ps1").read_text()
                # Model a matching registration entirely inside the disposable fixture.
                script.write_text(source.replace("HKCU:", "$env:USERPROFILE\\dummy").replace(
                    '(Get-Item -LiteralPath $Key).GetValue("")', '(Get-Content -LiteralPath $Key)'))
                key = lab / "dummy/Software/Mozilla/NativeMessagingHosts/com.youtube_quick_downloader"
                key.parent.mkdir(parents=True)
                key.write_text(str(local / "YouTubeQuickDownloader/manifests/firefox.json"))
                shutil.copytree("native/app", lab / "native/app", ignore=shutil.ignore_patterns("__pycache__"))
                result = subprocess.run(
                    ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass",
                     "-File", script, "-KeepConfiguration"], env=env, capture_output=True, timeout=30)
                self.assertTrue(sentinel.is_file(), "Uninstall deleted media behind an ancestor junction")
                self.assertTrue(key.is_file(), "Uninstall removed the registration before refusing")
                self.assertNotEqual(result.returncode, 0)
            finally:
                alias.rmdir()
