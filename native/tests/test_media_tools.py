import io
import os
import tempfile
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

from native.app import media_tools
from native.app.jobs import JobManager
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
        with patch("native.app.jobs.require_media_tools", side_effect=failure), \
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

    def test_refuses_split_installations(self):
        with patch.object(media_tools, "_version", return_value="7.1"):
            with self.assertRaisesRegex(media_tools.MediaDependencyError, "different directories"):
                media_tools._check((Path("first/ffmpeg"),), (Path("second/ffprobe"),))

    def test_job_manager_keeps_the_validated_pair(self):
        tools = media_tools.MediaTools(Path("ffmpeg"), Path("ffprobe"), "7.1", "7.1")
        with patch("native.app.jobs.require_media_tools", return_value=tools) as resolve:
            manager = JobManager(lambda message: None, {"maxConcurrentJobs": 1})
            self.assertIs(manager.media_tools(), tools)
            self.assertIs(manager.media_tools(), tools)
            resolve.assert_called_once()

    @unittest.skipUnless(os.name == "nt", "Windows PATH and PATHEXT")
    def test_windows_wrappers_ahead_of_older_executables_fail_before_transfer(self):
        # The older executables are inert stand-ins. Neither they nor the wrappers may run.
        for tool in ("ffmpeg", "ffprobe"):
            with self.subTest(tool=tool), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                for name in ("wrapper", "older", "supported"):
                    (root / name).mkdir()
                (root / "wrapper" / (tool + ".cmd")).write_text(
                    f'@"{root / "supported" / (tool + ".exe")}" %*\n', encoding="utf-8")
                (root / "older" / (tool + ".exe")).touch()
                for name in ("ffmpeg", "ffprobe"):
                    (root / "supported" / (name + ".exe")).touch()
                env = {"PATH": os.pathsep.join(str(root / p) for p in ("wrapper", "older", "supported")),
                       "PATHEXT": ".EXE;.CMD"}
                output = io.BytesIO()
                host = NativeHost(io.BytesIO(), output)
                with patch.dict(os.environ, env), patch.object(media_tools, "_run") as process, \
                        patch.object(host.metadata_pool, "submit") as extract:
                    for kind in ("PING", "GET_METADATA", "START_DOWNLOAD", "RETRY_JOB"):
                        host.handle(dict(type=kind, requestId=kind, url="https://youtu.be/fixture",
                                         options={"outputType": "mp4"}, jobId="fixture"))
                replies = list(iter_messages(io.BytesIO(output.getvalue())))
                self.assertEqual(len(replies), 4)
                for reply in replies:
                    self.assertEqual(reply["code"], "MEDIA_DEPENDENCY")
                    self.assertIn(f"{tool}: PATH selects a wrapper", reply["message"])
                self.assertEqual(host.jobs.list(), [])
                process.assert_not_called()
                extract.assert_not_called()
