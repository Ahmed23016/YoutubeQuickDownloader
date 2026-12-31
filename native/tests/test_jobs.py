import json, threading, unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch
from native.app.media_tools import MediaTools
from native.app.jobs import Cancelled, InsufficientSpace, JobManager


class JobTests(unittest.TestCase):
    def setUp(self):
        tools = MediaTools(Path("ffmpeg"), Path("ffprobe"), "7.1", "7.1")
        self.enterContext(patch("native.app.jobs.require_media_tools", return_value=tools))
    def test_validates_options(self):
        manager = JobManager(lambda _: None, {"videoFolder":".","audioFolder":".","maxConcurrentJobs":1,"keepPartials":True})
        self.assertEqual(manager._validate_options({"outputType":"mp3","bitrate":192})["bitrate"], 192)
        with self.assertRaises(ValueError): manager._validate_options({"outputType":"mp3","bitrate":999})

    def test_verifies_mp4_streams(self):
        with TemporaryDirectory() as folder:
            path=Path(folder)/"out.mp4"; path.write_bytes(b"media")
            response=Mock(returncode=0, stderr=b"", stdout=json.dumps({"format":{"format_name":"mp4"},"streams":[{"codec_type":"video","codec_name":"h264","disposition":{"attached_pic":0}},{"codec_type":"audio","codec_name":"aac"}]}))
            with patch("native.app.jobs.subprocess.run", return_value=response): JobManager._verify_output(path,"mp4")

    def test_rejects_video_only_mp4(self):
        with TemporaryDirectory() as folder:
            path=Path(folder)/"out.mp4"; path.write_bytes(b"media")
            response=Mock(returncode=0, stderr=b"", stdout=json.dumps({"format":{"format_name":"mp4"},"streams":[{"codec_type":"video","codec_name":"h264","disposition":{"attached_pic":0}}]}))
            with patch("native.app.jobs.subprocess.run", return_value=response):
                with self.assertRaises(RuntimeError): JobManager._verify_output(path,"mp4")

    def test_allows_mp3_cover_art_but_not_playable_video(self):
        with TemporaryDirectory() as folder:
            path=Path(folder)/"out.mp3"; path.write_bytes(b"media")
            response=Mock(returncode=0, stderr=b"", stdout=json.dumps({"format":{"format_name":"mp3"},"streams":[{"codec_type":"audio","codec_name":"mp3"},{"codec_type":"video","codec_name":"h264","disposition":{"attached_pic":1}}]}))
            with patch("native.app.jobs.subprocess.run", return_value=response): JobManager._verify_output(path,"mp3")

    def test_retries_403_then_succeeds(self):
        ydl=Mock(); ydl.extract_info.side_effect=[Exception("HTTP Error 403: Forbidden"), {"id":"x"}]
        event=Mock(); event.is_set.return_value=False
        self.assertEqual(JobManager._download(ydl,"u",event), {"id":"x"}); self.assertEqual(ydl.extract_info.call_count,2)

    def test_does_not_retry_other_errors_or_cancelled_jobs(self):
        ydl=Mock(); ydl.extract_info.side_effect=Exception("Private video")
        with self.assertRaisesRegex(Exception,"Private"): JobManager._download(ydl,"u",threading.Event())
        self.assertEqual(ydl.extract_info.call_count,1)
        event=threading.Event(); event.set()
        with self.assertRaises(Cancelled): JobManager._download(ydl,"u",event)

    def test_space_check_counts_merge_and_existing_partials(self):
        info={"id":"abc","requested_formats":[{"filesize":60},{"filesize":40}]}
        with TemporaryDirectory() as folder, patch("native.app.jobs.shutil.disk_usage", return_value=Mock(free=150)):
            with self.assertRaises(InsufficientSpace): JobManager._check_space(Path(folder),info)
            (Path(folder)/"t [abc].f1.mp4.part").write_bytes(b"x"*50)
            JobManager._check_space(Path(folder),info)

    def test_retry_keeps_quality_options(self):
        manager=JobManager(lambda _: None, {"videoFolder":".","audioFolder":".","maxConcurrentJobs":1,"keepPartials":True})
        with patch.object(manager.executor,"submit"):
            job=manager.create("https://www.youtube.com/watch?v=abc",{"outputType":"mp4","height":1440,"mp4Mode":"best"})
            manager.jobs[job["id"]]["status"]="failed"
            again=manager.retry(job["id"])
        self.assertEqual(manager.job_options[again["id"]]["height"],1440); self.assertEqual(manager.job_options[again["id"]]["mp4Mode"],"best")
