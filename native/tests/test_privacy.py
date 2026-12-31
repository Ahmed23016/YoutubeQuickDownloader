import io
import json
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from unittest.mock import patch, MagicMock

from native.app.jobs import JobManager
from native.app.main import NativeHost
from native.app.security import validate_request, normalize_youtube_url
from native.app.settings import load_settings


class PrivacyTests(unittest.TestCase):
    def test_strict_options_and_session(self):
        manager = JobManager(lambda e: None, {"maxConcurrentJobs":1})
        for bad in [{"outtmpl":"escape"}, {"height":-1}, {"playlist":"false"},
                    {"mp4Mode":"unknown"}, {"useBrowserCookies":"true"}, {"cookieBrowser":"unknown"}]:
            with self.assertRaises(ValueError):
                manager.create("https://www.youtube.com/watch?v=fixture", {"outputType":"mp4",**bad})
        with self.assertRaises(ValueError):
            validate_request(dict(type="GET_METADATA",requestId="1",useBrowserCookies="false"))
        request = validate_request(dict(type="GET_METADATA",requestId="2",cookies="test-marker"))
        self.assertNotIn("cookies",request)
        for link in ["https://www.youtube.com:8443/watch?v=a","https://youtu.be/../","https://youtube.com/watch?v=a&v=b"]:
            with self.assertRaises(ValueError):
                normalize_youtube_url(link)

    def test_no_exception_echo(self):
        output, errors = io.BytesIO(), io.StringIO()
        host = NativeHost(io.BytesIO(),output)
        with patch("native.app.jobs.require_media_tools"), \
                patch("native.app.main.extract_metadata", side_effect=Exception("test-marker")), redirect_stderr(errors):
            host.handle(dict(type="GET_METADATA", requestId="m",url="https://youtu.be/fixture"))
            host.metadata_pool.shutdown()
        self.assertNotIn("test-marker",errors.getvalue()+output.getvalue().decode(errors="ignore"))
        self.assertIn(b"METADATA_ERROR",output.getvalue())

    def test_config_ownership(self):
        with TemporaryDirectory() as folder:
            path = Path(folder)/"config.json"
            with patch("native.app.settings.config_path", return_value=path):
                for invalid in ["{", "[]", '{"videoFolder":"relative"}', '{"maxConcurrentJobs":0}', '{"keepPartials":"yes"}']:
                    path.write_text(invalid)
                    with self.assertRaises(ValueError): load_settings()
                path.write_text(json.dumps({"audioFolder":folder}),encoding="utf-8-sig")
                self.assertEqual(load_settings()["audioFolder"],folder)

    def test_actual_post_hook_path_must_be_contained(self):
        manager = JobManager(lambda e:None, {"maxConcurrentJobs":1})
        manager.jobs["fixture"] = {"status":"queued"}
        options = manager._validate_options(dict(outputType="mp3"))
        with TemporaryDirectory() as tmp:
            root = Path(tmp)/"stage"
            root.mkdir()
            outside = Path(tmp)/"unexpected.mp3"
            outside.write_bytes(b"fixture")
            ydl = MagicMock()
            def factory(params):
                params["post_hooks"][0](str(outside))
                return MagicMock()
            ydl.YoutubeDL.side_effect = factory
            with patch.dict("sys.modules", {"yt_dlp":ydl}), patch.object(manager, "media_tools"), \
                    self.assertRaisesRegex(RuntimeError, "destination"):
                manager._transfer("fixture",options,root,Event(),"fixture",None)
            self.assertEqual(outside.read_bytes(),b"fixture")
