import unittest
from unittest.mock import patch
from threading import Event

from native.app.jobs import JobManager, Cancelled
from native.app.security import scoped_url


class PlaylistTests(unittest.TestCase):
    def test_metadata_scope(self):
        from native.app.metadata import extract_metadata
        from unittest.mock import MagicMock
        ydl = MagicMock()
        extract = ydl.YoutubeDL.return_value.__enter__.return_value.extract_info
        extract.return_value = {"id":"current"}
        with patch.dict("sys.modules", {"yt_dlp":ydl}), patch("native.app.metadata.require_media_tools"):
            meta = extract_metadata("https://www.youtube.com/watch?v=current&list=PLabc")
            self.assertTrue(meta["playlist"])
            self.assertFalse(meta["playlistOnly"])
            extract.assert_called_once_with("https://www.youtube.com/watch?v=current", download=False)
            extract.return_value = {"entries":[]}
            self.assertTrue(extract_metadata("https://www.youtube.com/playlist?list=PLabc")["playlistOnly"])

    def test_scopes(self):
        watch = "https://www.youtube.com/watch?v=abcdefghijk"
        playlist = "https://www.youtube.com/playlist?list=PLabc"
        self.assertEqual(scoped_url(watch + "&list=PLabc", False), watch)
        self.assertEqual(scoped_url(watch + "&list=PLabc", True), playlist)
        with self.assertRaises(ValueError):
            scoped_url(playlist, False)
        with self.assertRaises(ValueError):
            scoped_url(watch, True)

    def test_mixed_and_cancelled(self):
        for result, state, failures, cancelled in [
            (RuntimeError("bad output"), "partial", 1, 0), (Cancelled(), "cancelled", 0, 1)
        ]:
            manager = JobManager(lambda e: None, {"maxConcurrentJobs":1})
            manager.jobs["test"] = {}
            with patch.object(manager, "_item", side_effect=[{"outputPath":"verified.mp4"}, result]):
                manager._collection("test", {}, None, Event(), [None, {"id":"a"}, {"id":"b"}], "playlist")
            job = manager.jobs["test"]
            self.assertEqual(job["status"], state)
            self.assertEqual(job["outputPath"], "verified.mp4")
            self.assertEqual(job["counts"], dict(total=3,completed=1,skipped=1,failed=failures,cancelled=cancelled))

    def test_invalid_only(self):
        manager = JobManager(lambda e: None, {"maxConcurrentJobs":1})
        manager.jobs["test"] = {}
        with patch.object(manager, "_item", side_effect=RuntimeError("bad output")):
            manager._collection("test", {}, None, Event(), [{"id":"a"}], "list")
        self.assertEqual(manager.jobs["test"]["status"], "failed")
        self.assertIsNone(manager.jobs["test"]["outputPath"])
