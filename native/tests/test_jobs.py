import json, unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch
from native.app.jobs import JobManager


class JobTests(unittest.TestCase):
    def test_validates_options(self):
        manager = JobManager(lambda _: None, {"videoFolder":".","audioFolder":".","maxConcurrentJobs":1,"keepPartials":True})
        self.assertEqual(manager._validate_options({"outputType":"mp3","bitrate":192})["bitrate"], 192)
        with self.assertRaises(ValueError): manager._validate_options({"outputType":"mp3","bitrate":999})

    def test_verifies_mp4_streams(self):
        with TemporaryDirectory() as folder:
            path=Path(folder)/"out.mp4"; path.write_bytes(b"media")
            response=Mock(returncode=0, stdout=json.dumps({"streams":[{"codec_type":"video","disposition":{"attached_pic":0}},{"codec_type":"audio"}]}))
            with patch("native.app.jobs.subprocess.run", return_value=response): JobManager._verify_output(path,"mp4")

    def test_rejects_video_only_mp4(self):
        with TemporaryDirectory() as folder:
            path=Path(folder)/"out.mp4"; path.write_bytes(b"media")
            response=Mock(returncode=0, stdout=json.dumps({"streams":[{"codec_type":"video","disposition":{"attached_pic":0}}]}))
            with patch("native.app.jobs.subprocess.run", return_value=response):
                with self.assertRaises(RuntimeError): JobManager._verify_output(path,"mp4")

    def test_allows_mp3_cover_art_but_not_playable_video(self):
        with TemporaryDirectory() as folder:
            path=Path(folder)/"out.mp3"; path.write_bytes(b"media")
            response=Mock(returncode=0, stdout=json.dumps({"streams":[{"codec_type":"audio"},{"codec_type":"video","disposition":{"attached_pic":1}}]}))
            with patch("native.app.jobs.subprocess.run", return_value=response): JobManager._verify_output(path,"mp3")
