"""用独立配置目录和有声源替身，核对配音路由、计费重试及剪点保留。"""
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import minimax_voice as mm
import voices


class MiniMaxDefaultTest(unittest.TestCase):
    def setUp(self):
        no_local_model=patch.object(voices,'local_available',return_value=False)
        no_local_model.start()
        self.addCleanup(no_local_model.stop)
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base=Path(self.temp.name)
        env=patch.dict(os.environ,{'STAGECUT_SETTINGS_DIR':str(self.base/'settings'),'MINIMAX_API_KEY':'','MINIMAX_REGION':'cn'})
        env.start()
        self.addCleanup(env.stop)
        self.role={'name':'小青','rule':'8岁女孩'}
        self.line={'text':'快看！','speaker':'小青','emotion':'surprised','manualFrame':True,'frame':12}

    def shot(self,*extra):
        return {'frames':30,'dialogue':[dict(self.line),*extra]}

    def generate(self,shot,**kw):
        return voices.voice_shot(shot,[self.role],self.base/'cache','ffmpeg',**kw)

    def test_protected_secret_and_region(self):
        state=mm.save_settings({'key':'test-local-example','region':'cn'})
        self.assertTrue(state['configured'])
        self.assertNotIn('test-local-example',json.dumps(state))
        self.assertEqual(mm._settings_path().stat().st_mode&0o777,0o600)
        self.assertTrue(mm.save_settings({'key':'','region':'cn'})['configured'])
        with self.assertRaisesRegex(ValueError,'切换站点'):
            mm.save_settings({'key':'','region':'intl'})
        self.assertEqual(mm._token(mm._settings(),'intl'),'')
        with patch.dict(os.environ,{'MINIMAX_API_KEY':'example-environment','MINIMAX_REGION':'intl'}):
            self.assertEqual(mm._token(mm._settings(),'intl'),'example-environment')
        self.assertEqual(mm.public_settings()['region'],'cn')

    def test_missing_key_does_not_charge_or_fall_back(self):
        with patch.object(voices,'speak') as local,patch.object(mm,'casting') as cast,patch.object(mm,'synth') as cloud:
            s=self.generate(self.shot(),defer=True)
            self.assertIn('MiniMax API Key',s['dialogue'][0]['voicePending'])
            self.assertIn('选择本机音色',s['dialogue'][0]['voicePending'])
            self.assertNotIn('clip',s['dialogue'][0])
            with self.assertRaisesRegex(ValueError,'MiniMax API Key'):self.generate(self.shot())
            for fn in (local,cast,cloud):fn.assert_not_called()

    def test_defaults_cache_and_preserve_existing(self):
        mm.save_settings({'key':'test-local-example','region':'cn'})
        old={'text':'原句','speaker':'小青','clip':'recorded','voiceProvider':'other','samples':2000,'timelineFrame':123,'trimHead':0,'trimTail':0,'frame':5}
        fake={'clip':'audio','samples':24000,'voice':'lovely_girl','voiceProvider':'minimax','model':mm.MODEL,'emotion':'surprised'}
        with patch.object(voices,'speak') as local,patch.object(mm,'synth',return_value=fake) as cloud:
            s=self.generate(self.shot(dict(old)))
            self.assertEqual(s['dialogue'][1],old)
            self.assertEqual(s['dialogue'][0]['frame'],12)
            self.assertEqual(s['dialogue'][0]['voiceProvider'],'minimax')
            self.assertEqual(cloud.call_args.args[0]['voice'],'lovely_girl')
            self.assertEqual(cloud.call_args.args[0]['emotion'],'surprised')
            self.generate(self.shot())
            self.assertEqual(cloud.call_count,1)
            local.assert_not_called()

    def test_invalid_line_does_not_hide_following_lines(self):
        mm.save_settings({'key':'test-local-example','region':'cn'})
        s=self.shot(dict(self.line));s['dialogue'][0]['text']='字'*2001
        with patch.object(mm,'synth',return_value={'clip':'a','samples':4000,'voiceProvider':'minimax'}):
            self.generate(s,defer=True)
        self.assertIn('2000',s['dialogue'][0]['voicePending'])
        self.assertEqual(s['dialogue'][1]['voiceProvider'],'minimax')
        with patch.object(mm,'synth',side_effect=mm.ConnectionUnavailable('账户余额不足')) as cloud:
            s=self.shot(dict(self.line,text='下一句'));s['dialogue'][0]['text']='另一句'
            self.generate(s,defer=True)
            self.assertEqual(cloud.call_count,1)
            self.assertTrue(all('余额' in l['voicePending'] for l in s['dialogue']))

    def test_revise_reuses_previous_audio_without_synthesis(self):
        import server
        source=dict(self.line,hasVoice=True,samples=24000,frame=9,track='A2',trimTail=2)
        project={'roles':[self.role],'title':'课堂','script':'她先听见声音。'}
        posted={'project':project,'current':{'dialogue':[source],'tempo':'平稳'},'instruction':'切一个近景'}
        candidate=self.shot()
        with patch.object(server,'revise_one',return_value=candidate),patch.object(mm,'synth') as cloud:
            reply=server.revise_request(posted)
        self.assertEqual(reply['dialogue'][0]['reuseVoiceIndex'],0)
        self.assertEqual(reply['dialogue'][0]['track'],'A2')
        self.assertEqual(reply['dialogue'][0]['trimTail'],2)
        self.assertNotIn('voicePending',reply['dialogue'][0])
        cloud.assert_not_called()


if __name__=='__main__':unittest.main()
