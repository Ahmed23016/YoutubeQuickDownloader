import io
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

from native.app import media_tools
from native.app.main import NativeHost
from native.app.protocol import iter_messages


class MediaToolTests(unittest.TestCase):
    def tearDown(self):
        media_tools._check.cache_clear()

    def test_release_banners(self):
        for tool, release, version in (
            ("ffmpeg", "7.1-full_build", "7.1"),
            ("ffprobe", "n7.1.1", "7.1.1"),
            ("ffmpeg", "8.0.1-3ubuntu1", "8.0.1"),
        ):
            with self.subTest(tool=tool, release=release), patch.object(
                    media_tools, "_run", return_value=f"{tool} version {release} Copyright".encode()):
                self.assertEqual(media_tools._version(tool, Path(tool)), version)

    def test_rejects_ffmpeg_6_and_old_ffprobe(self):
        for tool in ("ffmpeg", "ffprobe"):
            with self.subTest(tool=tool), patch.object(
                    media_tools, "_run", return_value=f"{tool} version 6.0-essentials".encode()):
                with self.assertRaisesRegex(media_tools.MediaDependencyError, f"{tool}: version 6.0 is unsupported"):
                    media_tools._version(tool, Path(tool))

    def test_missing_tool(self):
        with patch.object(media_tools.shutil, "which", return_value=None):
            with self.assertRaisesRegex(media_tools.MediaDependencyError, "ffmpeg: executable missing"):
                media_tools.require_media_tools()

    def test_required_capabilities_on_release_build(self):
        def run(tool, command, reason):
            if "-version" in command:
                return f"{tool} version 7.1".encode()
            if tool == "ffprobe":
                return b'{"format":{"format_name":"nut"},"streams":[{"codec_type":"video"},{"codec_type":"audio"}]}'
            if "-enc_time_base:v" in command:
                raise media_tools._dependency_error(tool, reason)
            return b""

        with patch.object(media_tools, "_run", side_effect=run):
            with self.assertRaisesRegex(media_tools.MediaDependencyError, "required stream timing"):
                media_tools._check((Path("ffmpeg"),), (Path("ffprobe"),))

    def test_ffprobe_must_return_stream_information(self):
        def run(tool, command, reason):
            if "-version" in command:
                return f"{tool} version 7.1".encode()
            return b'{"streams":[]}'

        with patch.object(media_tools, "_run", side_effect=run):
            with self.assertRaisesRegex(media_tools.MediaDependencyError, "ffprobe: required JSON stream information"):
                media_tools._check((Path("ffmpeg"),), (Path("ffprobe"),))

    def test_version_command_failure_is_sanitized(self):
        problem = subprocess.CalledProcessError(1, ["private-path"], stderr=b"private-diagnostic")
        with patch.object(media_tools.subprocess, "run", side_effect=problem):
            with self.assertRaisesRegex(media_tools.MediaDependencyError, "^ffmpeg: could not run"):
                media_tools._version("ffmpeg", Path("ffmpeg"))

    def test_native_rejects_before_metadata_or_job_queue(self):
        output = io.BytesIO()
        host = NativeHost(io.BytesIO(), output)
        failure = media_tools.MediaDependencyError("ffmpeg: version 6.0 is unsupported")
        with patch("native.app.main.require_media_tools", side_effect=failure), \
                patch.object(host.jobs, "create") as create, patch.object(host.jobs, "retry") as retry, \
                patch.object(host.metadata_pool, "submit") as metadata:
            for kind in ("PING", "GET_METADATA", "START_DOWNLOAD", "RETRY_JOB"):
                host.handle(dict(type=kind, requestId=kind, url="https://youtu.be/fixture",
                                 options={"outputType": "mp4"}, jobId="fixture"))
            create.assert_not_called()
            retry.assert_not_called()
            metadata.assert_not_called()
        replies = list(iter_messages(io.BytesIO(output.getvalue())))
        self.assertEqual(len(replies), 4)
        self.assertTrue(all(reply["code"] == "MEDIA_DEPENDENCY" and reply["message"] == str(failure)
                            for reply in replies))
