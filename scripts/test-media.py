"""Run from the repository root. Only extractor results are replaced for loopback fixtures."""
import sys, tempfile, subprocess, threading, functools, shutil, os
from pathlib import Path
from unittest.mock import patch
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
sys.path.insert(0,os.getcwd())
from native.app.jobs import JobManager

import yt_dlp
print(yt_dlp.version.__version__)
class Handler(SimpleHTTPRequestHandler):
    failures = 0
    def do_GET(self):
        if Handler.failures:
            Handler.failures -= 1
            self.send_error(403)
            return
        super().do_GET()

    def log_message(self,*a):pass
with tempfile.TemporaryDirectory() as t:
    p=Path(t)
    server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=t))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base='http://127.0.0.1:%s/'%server.server_port
    for name,args in [('a.webm','-f lavfi -i anoisesrc=seed=1 -c:a libopus'),('v.mp4','-f lavfi -i testsrc2=s=320x240 -c:v libx264'),('c.webm','-f lavfi -i testsrc2=s=320x240 -f lavfi -i anoisesrc=seed=2 -c:a libopus -c:v libvpx-vp9'),('b.m4a','-f lavfi -i anoisesrc=seed=3 -c:a aac')]:
        subprocess.run(['ffmpeg','-loglevel','error',*args.split(),'-t','2',str(p/name)],check=True)
    tracks = {}
    for name,ac,vc in [('a.webm','opus','none'),('b.m4a','mp4a.40.2','none'),('v.mp4','none','avc1.4d'),('c.webm','opus','vp9')]:
        tracks[name[0]]=dict(url=base+name,format_id=name[0],acodec=ac,vcodec=vc,height=240 if vc!='none' else None)
    a, b, v, c = (tracks[key] for key in "abvc")
    for i,(kind,formats,pl) in enumerate([('original-audio',[a],False),('original-audio',[b],False),('mp4',[v,b],False),('mp4',[c],False),('mp4',[c],True),('mp4',[],True),*[('mp3',[a],False)]*4]):
        folder=p/str(i)
        manager=JobManager(lambda e:None,dict(videoFolder=folder,audioFolder=folder,keepPartials=True,maxConcurrentJobs=1))
        def extract(self,url,download=True,**kw):
            item=dict(extractor='fixture',extractor_key='Fixture',id='testclip123',title='fixture',formats=[f.copy() for f in formats])
            data=dict(_type='playlist',id='list',extractor='fixture',extractor_key='Fixture',webpage_url='https://www.youtube.com/playlist?list=PLfixture',title='collection',entries=[item] if formats else []) if pl and "/playlist?" in url else item
            return self.process_ie_result(data,download=download)
        with patch.object(yt_dlp.YoutubeDL,'extract_info',extract):
            manager.create('https://www.youtube.com/playlist?list=PLfixture' if pl else 'https://www.youtube.com/watch?v=testclip123',dict(outputType=kind,mp4Mode='best' if i in (3,4) else 'compatible',playlist=pl,embedThumbnail=False,bitrate=[128,192,256,320][i%4] if i>=6 else 192))
            manager.executor.shutdown()
        job=manager.list()[0]
        print(i,kind,job['status'],job.get('error'),Path(job.get('outputPath') or '').name)
        if pl:
            assert job["counts"]["completed"] == int(i == 4)
            assert job["status"] == ("completed" if i == 4 else "failed")
            if i == 4: assert Path(job["outputPath"]).is_file()
            else: assert not job.get("outputPath")
        if not pl:
            assert job["status"] == "completed", job
            path = Path(job["outputPath"])
            assert path.is_file()
            if i == 0: assert path.suffix == ".opus"
            if i == 2: assert (job["media"]["video"],job["media"]["audio"]) == ("h264","aac")
            if i == 3: assert job["media"]["video"] == "vp9"
            if i >= 6: assert int(job["media"]["bitrate"]) == [128,192,256,320][i%4]*1000
        for file in folder.iterdir():
            if not file.is_file(): continue
            out=subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=codec_name,bit_rate:format=format_name','-of','compact',file])
            print(file.name,out.decode().strip())
    # A combined VP9/Opus representation is not a compatible MP4 fallback.
    pl, formats = False, [c]
    manager = JobManager(lambda e: None, dict(videoFolder=p/"incompatible",audioFolder=p,
                                              keepPartials=False,maxConcurrentJobs=1))
    with patch.object(yt_dlp.YoutubeDL, "extract_info", extract):
        manager.create("https://www.youtube.com/watch?v=testclip123",dict(outputType="mp4",mp4Mode="compatible"))
        manager.executor.shutdown()
    rejected = manager.list()[0]
    print("incompatible", rejected["status"], rejected.get("error"))
    assert rejected["status"] == "failed" and "H.264" in rejected["error"] and not rejected.get("outputPath")
    for cancel in (False, True):
        pl, formats = False, [a]
        stages = []
        def observe(message):
            job = message["job"]
            stages.append(job["status"])
            if cancel and job["status"] == "downloading":
                manager.cancel(job["id"])
        manager = JobManager(observe, dict(videoFolder=p, audioFolder=p/"controls",
                                          keepPartials=False, maxConcurrentJobs=1))
        Handler.failures = int(not cancel)
        with patch.object(yt_dlp.YoutubeDL, "extract_info", extract):
            manager.create("https://www.youtube.com/watch?v=testclip123",dict(outputType="mp3",embedThumbnail=False))
            manager.executor.shutdown()
        print("stages", list(dict.fromkeys(stages)))
        assert "downloading" in stages
        if cancel: assert stages[-1] == "cancelled" and "completed" not in stages
        else: assert stages[-1] == "completed" and "retrying" in stages
    server.shutdown()
    for src,kind in [('a.webm','mp3'),('c.webm','mp4')]:
        path=p/('wrong.'+kind)
        shutil.copy(p/src,path)
        try: JobManager._verify_output(path,kind)
        except RuntimeError: print("rejected",src,"as",kind)
        else: raise AssertionError("Mislabeled file accepted")
