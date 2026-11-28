import json, shutil, subprocess, sys, tempfile, unittest, wave
from pathlib import Path
from unittest.mock import patch
from xml.etree import ElementTree as ET
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from server import xml_out
from timeline_preflight import check_timeline,preflight_inputs

class TimelinePreflightTests(unittest.TestCase):
    project={'title':'两镜交接','audioMode':'dialogue-only','shots':[
        {'id':'S001','name':'开门','frames':6,'dialogue':[]},
        {'id':'S002','name':'递信','frames':6,'dialogue':[]}
    ]}
    names=['1.mov','2.mov']

    def test_missing_voice_fails_before_create(self):
        broken={**self.project,'shots':[{'frames':6,'dialogue':[{'text':'台词未配好'}]}]}
        with self.assertRaisesRegex(ValueError,'对白尚未生成'):
            preflight_inputs(broken)

    def test_xml_reference_missing_and_wrong_cuts(self):
        with tempfile.TemporaryDirectory() as tmp:
            temp=Path(tmp)/'staging';temp.mkdir()
            final=Path(tmp)/'final'
            xml=xml_out(self.project,final,self.names)
            with self.assertRaisesRegex(ValueError,'素材不存在'):
                check_timeline(self.project,xml,final,temp,'ffprobe')
            s=ET.fromstring(xml)
            s.find('sequence/media/video/track/clipitem/end').text='5'
            with self.assertRaisesRegex(ValueError,'画面有意外间隙'):
                check_timeline(self.project,ET.tostring(s),final,temp,'ffprobe')

    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'),'缺少本机 FFmpeg/FFprobe')
    def test_real_media_and_audio_handles(self):
        with tempfile.TemporaryDirectory() as tmp:
            temp=Path(tmp)/'staging';temp.mkdir()
            final=Path(tmp)/'final'
            clip_dir=temp/'Seedance参考'/'静音版';clip_dir.mkdir(parents=True)
            whole=temp/'全片预览.mp4'
            def video(path,length):
                subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=size=1280x720:rate=24','-frames:v',str(length),
                     '-threads','1','-c:v','libx264',str(path)],check=True)
            video(whole,12)
            for i in range(1,3):video(clip_dir/f'{i}.mp4',6)
            first={**self.project['shots'][0],'dialogue':[
                {'text':'准备好','speaker':'阿宁','clip':'fixture.wav','samples':2000,'frame':5}]}
            project={**self.project,'shots':[first,self.project['shots'][1]]}
            directory=temp/'逐句对白';directory.mkdir()
            a=directory/'001-001_阿宁_准备好.wav'
            with wave.open(str(a),'wb') as sound:
                sound.setparams((1,2,48000,0,'NONE',''));sound.writeframes(bytes(4000))
            xml=xml_out(project,final,self.names)
            self.assertEqual(check_timeline(project,xml,final,temp,'ffprobe'),
                dict(shots=2,frames=12,dialogue=1,audioTracks=1,audioClips=1,previewFrames=12))
            with wave.open(str(a),'wb') as sound:
                sound.setparams((1,2,48000,0,'NONE',''));sound.writeframes(bytes(3998))
            with self.assertRaisesRegex(ValueError,'音频格式或采样长度'):
                check_timeline(project,xml,final,temp,'ffprobe')
