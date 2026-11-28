import base64
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import voices


class ReferenceVoiceTest(unittest.TestCase):
    def test_existing_mix_is_preserved(self):
        # 片中可能同时有外部配音、手调入点、本机参考音。补配只处理空白行。
        old={'speaker':'甲','text':'已有。','clip':'older','samples':48000,'frame':8,
             'track':'A3','timelineFrame':45,'trimHead':2,'trimTail':3,'voice':'Minimax-actor'}
        s={'frames':48,'dialogue':[dict(old),{'speaker':'甲','text':'新句。','manualFrame':True,'frame':16}]}
        role={'name':'甲','referenceVoice':'tingting'}
        made={'clip':'new','samples':24000,'voice':'Tingting','voiceProvider':'macos','wpm':155}
        with patch.object(voices,'speak',return_value=made) as synth:
            voices.voice_shot(s,[role],Path('/tmp'),'ffmpeg')
        self.assertEqual(s['dialogue'][0],old)
        self.assertEqual(synth.call_count,1)
        self.assertEqual(s['dialogue'][1]['frame'],16)
        self.assertEqual(s['dialogue'][1]['voice'],'Tingting')

    def test_real_native_and_fallback(self):
        ffmpeg=shutil.which('ffmpeg')
        if not ffmpeg:self.skipTest('本机没有 FFmpeg')
        roles=[dict(name='演员',referenceVoice='eddy')]
        def line(text):
            s={'frames':48,'dialogue':[{'speaker':'演员','text':text}]}
            return voices.voice_shot(s,roles,Path(tmp),ffmpeg)['dialogue'][0]
        with tempfile.TemporaryDirectory() as tmp:
            if voices.NATIVE_NAMES['eddy'] in voices.native_voices():
                first=line('他说，出发吧！');second=line('你先走。')
                self.assertEqual(first['voiceProvider'],'macos')
                self.assertEqual(first['voice'],second['voice'])
                self.assertGreater(first['samples'],4000)
                self.assertGreater(len(base64.b64decode(first['clip'])),1000)
                self.assertEqual(line('他说，出发吧！')['clip'],first['clip'])
            if not shutil.which('espeak-ng'):self.skipTest('本机没有 eSpeak NG')
            with patch.object(voices,'native_voices',return_value=set()):
                fallback=line('出发吧！')
            self.assertEqual(fallback['voiceProvider'],'espeak')
            self.assertGreater(fallback['samples'],4000)


if __name__=='__main__':
    unittest.main()
