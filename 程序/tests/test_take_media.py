import io
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from take_media import byte_range, receive


class TakeMediaTest(unittest.TestCase):
    def test_range(self):
        self.assertEqual(byte_range('bytes=-3', 10), (7, 9))
        self.assertEqual(byte_range('bytes=2-', 10), (2, 9))
        self.assertEqual(byte_range('bytes=4-30', 10), (4, 9))
        for value in ('bytes=10-', 'bytes=5-4', 'bytes=-0', 'bytes=0-1,3-4'):
            with self.assertRaises(ValueError):
                byte_range(value, 10)

    def test_rejected_upload_leaves_no_file(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            request=SimpleNamespace(headers={'Content-Length':'4'}, rfile=io.BytesIO(b'nope'))
            with self.assertRaises(ValueError):
                receive(request, root)
            self.assertEqual(list((root/'候选媒体').iterdir()), [])

    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), '需要 FFmpeg 实测视频轨')
    def test_identical_media_reuses_file(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            path=root/'source.mp4'
            subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=s=64x64:r=24',
                '-frames:v','3','-c:v','mpeg4',str(path)],check=True)
            raw=path.read_bytes()
            def upload():
                return receive(SimpleNamespace(headers={'Content-Length':str(len(raw))}, rfile=io.BytesIO(raw)),root)
            first=upload()
            self.assertEqual(first,upload())
            self.assertEqual((root/'候选媒体'/first['media']).read_bytes(),raw)
            self.assertEqual(len(list((root/'候选媒体').iterdir())),1)
