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
        self.enterContext(patch("native.app.main.require_media_tools", return_value=("7.1", "7.1")))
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

    @staticmethod
    def stage(job_id, options, folder, event, url, index):
        path = folder / f"{index}.mp4"
        path.write_bytes(b"fixture")
        return {"outputPath": str(path)}

    # These scheduling probes replace the entire transfer. Keep the unit suite
    # runnable before installing the separate media integration dependencies.
    @patch.dict("sys.modules", {"yt_dlp": Mock()})
    def test_slow_start_ack_after_completion(self):
        output = io.BytesIO()
        host = NativeHost(io.BytesIO(), output)
        create = host.jobs.create

        def delayed(*args):
            snapshot = create(*args)
            host.jobs.executor.shutdown()
            return snapshot

        with TemporaryDirectory() as tmp, patch.object(host.jobs, "_transfer", self.stage), \
                patch.object(host.jobs, "create", delayed):
            host.jobs.settings["videoFolder"] = tmp
            host.handle(dict(type="START_DOWNLOAD", requestId="s", url=URL, options=OPTIONS))
        replies = list(iter_messages(io.BytesIO(output.getvalue())))
        self.assertEqual([(r["type"], r["job"]["status"]) for r in replies[-3:]],
                         [("JOB_UPDATE", "completed"), ("JOB_COMPLETED", "completed"), ("JOB_CREATED", "queued")])
        self.assertGreater(replies[-2]["job"]["revision"], replies[-1]["job"]["revision"])

    @patch.dict("sys.modules", {"yt_dlp": Mock()})
    def test_cancel_at_publication(self):
        for before in (False, True):
            with TemporaryDirectory() as tmp:
                manager = JobManager(lambda e: None, dict(videoFolder=tmp, keepPartials=False, maxConcurrentJobs=1))
                paused, resume = threading.Event(), threading.Event()
                item = manager._item

                def pause(*args):
                    result = (self.stage if before else item)(*args)
                    paused.set()
                    resume.wait(5)
                    return result

                with patch.object(manager, "_transfer", pause if before else self.stage), \
                        patch.object(manager, "_item", item if before else pause):
                    job = manager.create(URL, OPTIONS)
                    try:
                        self.assertTrue(paused.wait(5))
                        reply = manager.cancel(job["id"])
                        self.assertEqual(reply["status"], "cancelling" if before else "completed")
                    finally:
                        resume.set()
                        manager.executor.shutdown()
                self.assertEqual(manager.list()[0]["status"], "cancelled" if before else "completed")
                self.assertEqual(len(list(Path(tmp).glob("*.mp4"))), int(not before))

    def test_playlist_cancel_and_retry(self):
        manager = self.manager
        manager.settings["keepPartials"] = False
        with TemporaryDirectory() as tmp, patch.object(manager.executor, "submit"):
            job = manager.create("https://www.youtube.com/playlist?list=PLabc", dict(OPTIONS, playlist=True))

            def collect(key):
                manager._collection(key, manager.job_options[key], Path(tmp), manager.cancel_events[key],
                                    [{"id":"a"}, {"id":"b"}], "list")

            def interrupted(*args):
                if args[-1] == 2:
                    manager.cancel(args[0])
                    raise Cancelled()
                return self.stage(*args)

            with patch.object(manager, "_transfer", interrupted):
                collect(job["id"])
            cancelled = manager.list()[0]
            self.assertEqual(cancelled["counts"]["completed"], 1)
            self.assertEqual(cancelled["counts"]["cancelled"], 1)
            self.assertTrue(Path(cancelled["outputPath"]).is_file())
            with patch.object(manager, "_transfer", side_effect=self.stage) as transfer:
                collect(manager.retry(job["id"])["id"])
                self.assertEqual([call.args[-1] for call in transfer.call_args_list], [2])
            self.assertEqual(manager.list()[-1]["status"], "completed")
            self.assertEqual(manager.list()[-1]["counts"]["completed"], 2)

    def test_final_playlist_publication_and_modified_retry(self):
        manager = self.manager
        manager.settings["keepPartials"] = False
        with TemporaryDirectory() as tmp, patch.object(manager.executor, "submit"):
            job = manager.create("https://www.youtube.com/playlist?list=PLabc", dict(OPTIONS, playlist=True))

            def collect(key):
                manager._collection(key, manager.job_options[key], Path(tmp), manager.cancel_events[key],
                                    [None, {"id":"b"}], "list")

            original = manager._item
            replies = []

            def after_publish(*args):
                result = original(*args)
                replies.append(manager.cancel(args[0]))
                return result

            with patch.object(manager, "_transfer", self.stage), patch.object(manager, "_item", after_publish):
                collect(job["id"])
            self.assertEqual(replies[0]["status"], "partial")
            self.assertEqual(replies[0]["counts"]["completed"], 1)
            changed = Path(replies[0]["outputPath"])
            changed.write_bytes(b"changed by owner")
            with patch.object(manager, "_transfer", self.stage):
                collect(manager.retry(job["id"])["id"])
            self.assertEqual(manager.list()[-1]["counts"]["failed"], 1)
            self.assertEqual(changed.read_bytes(), b"changed by owner")
