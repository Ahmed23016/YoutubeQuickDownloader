import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from native.app.security import ValidationError, normalize_youtube_url, safe_output_path, sanitize_filename, validate_request


class SecurityTests(unittest.TestCase):
    def test_supported_urls(self):
        values = [
            "https://www.youtube.com/watch?v=abc", "https://youtu.be/abc", "https://www.youtube.com/shorts/abc",
            "https://music.youtube.com/watch?v=abc", "https://www.youtube.com/playlist?list=PL1", "https://www.youtube.com/live/abc",
        ]
        for value in values: self.assertTrue(normalize_youtube_url(value).startswith("https://"))

    def test_rejects_untrusted_urls(self):
        for value in ["javascript:alert(1)", "http://youtube.com/watch?v=x", "https://youtube.com.evil.test/watch?v=x", "broken"]:
            with self.assertRaises(ValidationError): normalize_youtube_url(value)

    def test_filename_safety(self):
        self.assertEqual(sanitize_filename('../CON:<bad>|. '), '_CON__bad__')
        self.assertEqual(sanitize_filename('CON'), 'download')
        self.assertNotIn('/', sanitize_filename('hello/world'))

    def test_prevents_traversal(self):
        with TemporaryDirectory() as folder:
            with self.assertRaises(ValidationError): safe_output_path(Path(folder), "../escape")

    def test_rejects_arbitrary_request(self):
        with self.assertRaises(ValidationError): validate_request({"type": "RUN_COMMAND", "command": "calc.exe"})

    def test_cookie_values_are_not_request_fields(self):
        request = validate_request({"type": "GET_METADATA", "requestId": "1", "cookies": "secret"})
        self.assertNotIn(request.get("type"), {"COOKIE_EXPORT", "GET_COOKIES"})
