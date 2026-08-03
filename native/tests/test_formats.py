import unittest
from native.app.formats import available_qualities, choose_height, video_format_selector


class FormatTests(unittest.TestCase):
    def setUp(self):
        self.info = {"formats": [
            {"format_id": "a", "height": 1080, "fps": 60, "vcodec": "vp9", "acodec": "none", "ext": "webm", "filesize": 20},
            {"format_id": "b", "height": 720, "fps": 30, "vcodec": "avc1.4d", "acodec": "none", "ext": "mp4", "filesize": 10},
            {"format_id": "c", "vcodec": "none", "acodec": "opus", "ext": "webm"},
        ]}

    def test_available_formats(self):
        result = available_qualities(self.info); self.assertEqual([x["height"] for x in result], [1080, 720]); self.assertEqual(result[0]["fps"], 60)

    def test_resolution_fallback(self):
        qualities = available_qualities(self.info)
        self.assertEqual(choose_height(qualities, 1440), (1080, True)); self.assertEqual(choose_height(qualities, 720), (720, False))

    def test_selectors(self):
        self.assertIn("vcodec^=avc1", video_format_selector("compatible", 1080)); self.assertIn("bestaudio", video_format_selector("best", 2160)); self.assertIn("fps>=50", video_format_selector("best", 1080, True))

    def test_no_video(self): self.assertEqual(available_qualities({"formats": [{"vcodec": "none", "acodec": "opus"}]}), [])
