import io
import threading
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch, Mock

from native.app.jobs import Cancelled, JobManager
from native.app.main import NativeHost
from native.app.protocol import iter_messages

URL = "https://www.youtube.com/watch?v=testclip123"
OPTIONS = {"outputType":"mp4"}


class ControlTests(unittest.TestCase):
    def setUp(self):
        self.manager = JobManager(lambda e:None, {"maxConcurrentJobs":1})
        self.event = threading.Event()

    def test_control_while_metadata_blocked(self):
        output = io.BytesIO()
        host = NativeHost(io.BytesIO(), output)
        with patch("native.app.main.extract_metadata", side_effect=lambda *a: self.event.wait(3)), \
                patch.object(host.jobs.executor,"submit") as submit:
            host.handle(dict(type="GET_METADATA",requestId="m",url=URL))
            for _ in range(2):
                host.handle(dict(type="START_DOWNLOAD",requestId="s",url=URL,options=OPTIONS))
            host.handle(dict(type="GET_JOBS",requestId="list"))
            self.event.set()
            host.metadata_pool.shutdown()
        replies = list(iter_messages(io.BytesIO(output.getvalue())))
        self.assertEqual([r["requestId"] for r in replies],["s","s","list","m"])
        self.assertEqual(replies[0]["job"],replies[1]["job"])
        submit.assert_called_once()

    def test_cancel_before_preflight_and_duplicate(self):
        manager = self.manager
        with patch.object(manager.executor,"submit"):
            job = manager.create(URL,OPTIONS)
            with self.assertRaises(ValueError):
                manager.create(URL,OPTIONS)
            manager.cancel(job["id"])
            with patch.object(manager,"_item") as item:
                manager._run(job["id"],OPTIONS)
                item.assert_not_called()
            self.assertEqual(manager.list()[0]["status"],"cancelled")
            manager.remove_completed()
            self.assertEqual(manager.list(),[])

    def test_interrupt_and_bounded_retry(self):
        ydl = Mock()
        ydl.extract_info.side_effect = Exception("HTTP Error 503")
        with patch.object(self.event,"wait") as wait:
            with self.assertRaises(Exception):
                JobManager._download(ydl,URL,self.event,folder=Path("."))
            self.assertEqual(ydl.extract_info.call_count,4)
            self.assertEqual([c.args[0] for c in wait.call_args_list],[2,4,6])
        with self.assertRaises(Cancelled):
            JobManager._download(ydl,URL,self.event,retry=self.event.set)
        for hook in [self.manager._progress,self.manager._postprocess]:
            with self.assertRaises(Cancelled):
                hook("id",self.event,{})

    def test_collision_and_partial_policy(self):
        def transfer(job, options, stage, *args):
            file = stage / "existing.mp4"
            file.write_bytes(b"new")
            return {"outputPath":str(file)}
        for keep in (False,True):
            self.manager.settings["keepPartials"] = keep
            with TemporaryDirectory() as tmp, patch.object(self.manager,"_transfer",side_effect=transfer):
                path = Path(tmp)/"existing.mp4"
                path.write_bytes(b"old")
                with self.assertRaises(FileExistsError):
                    self.manager._item("id",OPTIONS,path.parent,self.event,URL)
                self.assertEqual(path.read_bytes(),b"old")
                self.assertEqual(len(list(path.parent.glob(".yqd-*"))),int(keep))
