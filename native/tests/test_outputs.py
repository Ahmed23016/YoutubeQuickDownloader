import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch, Mock

from native.app.jobs import JobManager
from native.app.media_tools import MediaTools


class OutputTests(unittest.TestCase):
    def setUp(self):
        tools = MediaTools(Path("fixture/ffmpeg"), Path("fixture/ffprobe"), "7.1", "7.1")
        self.enterContext(patch("native.app.jobs.require_media_tools", return_value=tools))
        self.tools = tools
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.path = self.root / "file.mp4"
        self.path.write_bytes(b"fixture")

    def test_bad_container_and_codec(self):
        for kind, container, video, audio in [
            ("mp4", "matroska,webm", "h264", "aac"),
            ("mp3", "matroska,webm", None, "opus"),
            ("mp4", "mp4", "vp9", "aac"),
            ("mp4", "mp4", "h264", "opus"),
            ("mp3", "mp3", "h264", "mp3"),
        ]:
            with self.subTest(kind=kind, container=container, video=video, audio=audio):
                self.path = self.path.with_suffix("." + kind)
                self.path.write_bytes(b"fixture")
                streams = [{"codec_type":"audio","codec_name":audio}]
                if video:
                    streams.append({"codec_type":"video","codec_name":video})
                data = {"streams":streams, "format":{"format_name":container}}
                with patch("subprocess.run", return_value=Mock(returncode=0, stdout=json.dumps(data))):
                    reason = ("Expected an MP4" if container != "mp4" else "Compatible MP4") if kind == "mp4" else (
                        "includes playable video" if video else "Expected MP3")
                    with self.assertRaisesRegex(RuntimeError, reason):
                        JobManager._verify_output(self.path, kind)

    def test_empty_and_absent(self):
        self.path.write_bytes(b"")
        with self.assertRaises(RuntimeError):
            JobManager._verify_output(self.path,"mp4")
        self.path.unlink()
        with self.assertRaises(RuntimeError):
            JobManager._verify_output(self.path,"mp4")

    def test_longer_required_stream_cannot_hide_a_short_decode(self):
        for short in ("audio", "video"):
            with self.subTest(short=short):
                streams = [
                    {"codec_type":"audio", "codec_name":"aac", "duration":"2", "sample_rate":"48000"},
                    {"codec_type":"video", "codec_name":"h264", "duration":"2",
                     "avg_frame_rate":"25/1", "nb_frames":"50"},
                ]
                probe = Mock(returncode=0, stdout=json.dumps({
                    "streams":streams, "format":{"format_name":"mp4", "duration":"2"},
                }))
                audio_end = "0.5" if short == "audio" else "1.98"
                video_end = "0.5" if short == "video" else "1.96"
                def run(command, **_):
                    if command[0] == self.tools.ffprobe:
                        return probe
                    self.assertEqual(command[0], self.tools.ffmpeg)
                    for kind, contents in [("a", f"0 960\n{audio_end} 960\n"),
                                           ("v", f"0\n{video_end}\n")]:
                        Path(command[command.index(f"-stats_enc_pre:{kind}") + 1]).write_text(contents)
                    return Mock(returncode=0, stderr=b"", stdout=b"out_time_us=2000000\n")

                with patch("subprocess.run", side_effect=run):
                    with self.assertRaisesRegex(RuntimeError, "declared stream duration"):
                        JobManager._verify_output(self.path, "mp4")
