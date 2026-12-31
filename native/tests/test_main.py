import io, unittest
from unittest.mock import patch
from native.app.main import NativeHost
from native.app.protocol import encode_message, read_message


class HostTests(unittest.TestCase):
    def host_response(self, request):
        output = io.BytesIO(); host = NativeHost(io.BytesIO(), output); host.handle(request); output.seek(0); return read_message(output)

    def test_ping(self):
        with patch("native.app.jobs.require_media_tools"), patch("native.app.main.versions", return_value={"companion":"x","ytDlp":"y","ffmpeg":"z","ffprobe":"z"}):
            self.assertEqual(self.host_response({"type":"PING","requestId":"1"})["type"], "PONG")

    def test_unknown_request(self):
        response = self.host_response({"type":"EXEC","requestId":"1"}); self.assertEqual(response["type"], "ERROR"); self.assertEqual(response["code"], "INVALID_REQUEST")

    def test_get_jobs(self):
        response = self.host_response({"type":"GET_JOBS","requestId":"1"}); self.assertEqual(response, {"type":"JOBS","requestId":"1","jobs":[]})
