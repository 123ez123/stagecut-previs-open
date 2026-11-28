"""通过正常编码收尾和本机下载入口核对镜头包、纯对白及首尾帧。"""
import base64
from copy import deepcopy
from io import BytesIO
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import wave
import zipfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from generation_pack import PACK_NAME, build_pack, references_for
import server


class PackTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name).resolve()
        self.project=json.loads((server.ROOT/'sample.json').read_text(encoding='utf8'))
        self.shot=deepcopy(self.project['shots'][0])
        self.shot.update(frames=4,dialogue=[])
        self.project['shots']=[self.shot]
        self.options=dict(projectId='project-1',episodeId='episode-1',sourceRevision='source-v1',includeDialogue=True)
        self.scene=next(s for s in self.project['sets'] if s['id']==self.shot['scene'])

    def test_reject_reference_errors(self):
        self.scene['assets']=[]
        for options in ({'imageIds':['missing']},{'references':[{ 'kind':'role', 'targetId':'unknown','name':'A','data':'fake'}]},
                        {'includeDialogue':'false'},{'references':[{}]*9},{'prompt':'a'*12001}):
            with self.subTest(options=tuple(options)),self.assertRaises(ValueError):
                list(references_for(self.project,options))

    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'),'需要 FFmpeg')
    def test_render_download_and_version(self):
        data=BytesIO()
        with wave.open(data,'wb') as f:
            f.setparams((1,2,48000,0,'NONE',''))
            f.writeframes(b'\x80\x00'*4000)
        self.shot['dialogue']=[dict(speaker='甲',text='等一下',samples=4000,frame=1,clip=base64.b64encode(data.getvalue()).decode())]
        # 环境底声故意设置为非零，用来验证包内的 WAV 仍然只含对白。
        self.project['audioMode']='mixed'
        self.options['prompt']='围绕反应拍近景。'
        self.project['generationPack']=self.options
        out=self.root/'out';out.mkdir()
        with patch.object(server,'OUT',out), patch.object(server,'SAVE',self.root/'data'):
            render=server.Render(self.project)
            name=render.file();source=render.temp/'镜头'/name
            subprocess.run([server.tool('ffmpeg'),'-v','error','-f','lavfi','-i','testsrc2=size=1280x720:rate=24','-frames:v','4','-c:v','libx264','-pix_fmt','yuv420p',str(source)],check=True)
            png=subprocess.check_output([server.tool('ffmpeg'),'-v','error','-i',str(source),'-frames:v','1','-f','image2pipe','-c:v','png','-'])
            self.options['references']=[dict(kind='scene',targetId=self.scene['id'],name='../test/横图',data='data:image/png;base64,'+base64.b64encode(png).decode())]
            render.names=[name];render.i=1
            (render.temp/'.bed-0.pcm').write_bytes(b'\x00\x10'*4000)
            result=render.finish({},{});folder=Path(result['path'])
            self.assertEqual(result['generationShotId'],self.shot['id'])
            self.assertNotIn('generationPack',json.loads((folder/'可编辑工程.json').read_text()))
            with zipfile.ZipFile(result['generationPackPath']) as z:
                manifest=json.loads(z.read('manifest.json'))
                self.assertEqual((manifest['shotId'],manifest['sourceRevision'],manifest['revision']),
                                 (self.shot['id'],'source-v1',result['generationRevision']))
                self.assertEqual(z.read('首帧.png'),png)
                tail=subprocess.check_output([server.tool('ffmpeg'),'-v','error','-i',str(folder/'镜头'/name),'-vf',"select='eq(n,3)'",'-frames:v','1','-f','image2pipe','-c:v','png','-'])
                self.assertEqual(z.read('尾帧.png'),tail)
                self.assertNotEqual(tail,png)
                video=z.read('白模参考.mp4')
                self.assertEqual(z.read('参考图/01.png'),png)
                self.assertIn('角色映射',z.read('提示词.txt').decode())
                self.assertEqual(z.read('提示词.txt'),(folder/'生成提示词.txt').read_bytes())
                with wave.open(BytesIO(z.read('参考对白.wav')),'rb') as f:
                    self.assertEqual(f.readframes(2000),b'\0\0'*2000)
                    self.assertEqual(f.readframes(4000),b'\x80\0'*4000)
                    self.assertEqual(f.readframes(2000),b'\0\0'*2000)
            silent=(folder/'Seedance参考'/'静音版'/Path(name).with_suffix('.mp4'))
            self.assertEqual(video,silent.read_bytes())
            streams=json.loads(subprocess.check_output([server.tool('ffprobe'),'-v','error','-show_entries','stream=codec_type','-of','json',str(silent)]))
            self.assertEqual(streams['streams'],[{'codec_type':'video'}])
            with server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler) as http:
                thread=threading.Thread(target=http.serve_forever,daemon=True);thread.start()
                base=f'http://127.0.0.1:{http.server_port}'
                try:
                    with patch.object(server,'TOKEN','after-restart'):
                        payload = {'shot':self.shot,'scene':self.scene,'roles':self.project['roles']}
                        req = Request(base+'/api/generation-prompt',data=json.dumps(payload).encode(),headers={'X-Studio-Token':server.TOKEN})
                        with urlopen(req) as r:self.assertIn('角色映射',json.load(r)['prompt'])
                        with urlopen(base+result['generationPreviewUrl']) as r:self.assertEqual(r.read(),video)
                        with urlopen(base+result['generationPackUrl']) as r:self.assertEqual(r.read(),(folder/PACK_NAME).read_bytes())
                        with urlopen(base+result['generationPromptUrl']) as r:self.assertEqual(r.read(),(folder/'生成提示词.txt').read_bytes())
                        with self.assertRaises(HTTPError) as err:urlopen(base+result['generationPackUrl'].replace('generation-pack','generation-preview'))
                        self.assertEqual(err.exception.code,404)
                finally:http.shutdown();thread.join()
            # 同一版重复打包的标识稳定，改变提示词会生成新标识。
            with zipfile.ZipFile(folder/PACK_NAME) as z:(folder/'test.wav').write_bytes(z.read('参考对白.wav'))
            self.assertEqual(build_pack(self.project,self.options,folder,name,server.tool('ffmpeg'),folder/'test.wav'),result['generationRevision'])
            self.options.update(prompt='新的镜头说明',includeDialogue=False,references=[])
            self.assertNotEqual(build_pack(self.project,self.options,folder,name,server.tool('ffmpeg'),folder/'test.wav'),result['generationRevision'])
            with zipfile.ZipFile(folder/PACK_NAME) as z:
                self.assertNotIn('参考对白.wav',z.namelist())
                self.assertNotIn('参考图/01.png',z.namelist())
            # 单帧素材是合法镜头；两张参考图应当来自同一帧。
            self.shot['frames']=1
            trimmed=self.root/'one-frame.mp4'
            subprocess.run([server.tool('ffmpeg'),'-v','error','-i',str(silent),'-frames:v','1','-c:v','libx264',str(trimmed)],check=True)
            trimmed.replace(silent)
            build_pack(self.project,self.options,folder,name,server.tool('ffmpeg'),folder/'test.wav')
            with zipfile.ZipFile(folder/PACK_NAME) as z:self.assertEqual(z.read('首帧.png'),z.read('尾帧.png'))
