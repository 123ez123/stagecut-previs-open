"""只替换合成引擎，覆盖自动配音、指定旧音色、异常及已有音轨的实际编排入口。"""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import voices


class LocalCharacterVoiceTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.cache=Path(tmp.name)
        self.ready=self.enter(patch.object(voices,'local_available',return_value=True))
        self.qwen=self.enter(patch.object(voices,'local_speak',return_value=('reference',48000)))
        self.cloud=self.enter(patch.object(voices,'minimax_line',return_value=dict(clip='cloud',samples=48000,voiceProvider='minimax')))
        self.native=self.enter(patch.object(voices,'speak',return_value=dict(clip='system',samples=48000,voiceProvider='macos')))

    def enter(self,scope):
        obj=scope.start()
        self.addCleanup(scope.stop)
        return obj

    def render(self,role,line=None,**extra):
        speaker=role['name']
        shot=dict(frames=96,tempo='紧张',dialogue=[dict(speaker=speaker,text='等等。',**(line or {}))],**extra)
        return voices.voice_shot(shot,[role],self.cache,'ffmpeg',defer=True)['dialogue'][0]

    def test_default_uses_local_three_voice_cast_and_emotion(self):
        for role,voice in [
                ({'name':'林同学','rule':'16岁少年，男生'},'Dylan'),
                ({'name':'周老师','rule':'男生的指导老师','gender':'女'},'Vivian'),
                ({'name':'陆伯','rule':'退休男演员','age':69},'Uncle_Fu'),
                ({'name':'郭老师','gender':'男','age':48},'Uncle_Fu')]:
            with self.subTest(role=role):
                line=self.render(role,{'emotion':'surprised','manualFrame':True,'frame':8,'track':'A2'})
                self.assertEqual((line['voiceProvider'],line['voice'],line['emotion'],line['frame'],line['track']),
                                 ('qwen-local',voice,'surprised',8,'A2'))
                self.qwen.assert_called_with('等等。',voice,'surprised',215,self.cache,'ffmpeg')
        self.assertFalse(self.native.called)
        self.assertFalse(self.cloud.called)

    def test_unknown_role_stays_consistent_without_online_casting(self):
        name='门边的访客'
        shot_emotion=dict(owner=name,after='惊恐')
        first=self.render({'name':name},emotion=shot_emotion)
        second=self.render({'name':name},emotion={'owner':'别的角色','after':'暴怒'})
        self.assertEqual(first['voice'],second['voice'])
        self.assertIn(first['voice'],{'Vivian','Dylan','Uncle_Fu'})
        self.assertEqual(first['emotion'],'fearful')
        self.assertEqual(second['emotion'],'auto')
        self.assertFalse(self.cloud.called)

    def test_installed_model_failure_keeps_the_line_pending_without_substitution(self):
        self.qwen.side_effect=ValueError('本机千问合成失败')
        result=self.render({'name':'李老师','referenceVoice':'local-auto'})
        self.assertIn('千问',result['voicePending'])
        self.assertNotIn('clip',result)
        self.assertFalse(self.native.called)
        self.assertFalse(self.cloud.called)

    def test_missing_model_and_explicit_alternatives_keep_their_routes(self):
        self.ready.return_value=False
        self.assertEqual(self.render({'name':'小李'})['voiceProvider'],'minimax')
        self.assertIn('本地千问暂不可用',self.render({'name':'小李','referenceVoice':'local-auto'})['voicePending'])
        self.ready.return_value=True
        for preset in ('minimax-auto','lovely_girl'):
            self.assertEqual(self.render({'name':'小李','referenceVoice':preset})['voiceProvider'],'minimax')
        for preset in ('tingting','grandpa','espeak'):
            self.assertEqual(self.render({'name':'小李','referenceVoice':preset})['voiceProvider'],'macos')
        self.assertFalse(self.qwen.called)

    def test_auto_model_is_fixed_for_the_batch_and_reported_per_line(self):
        context={};role={'name':'小李'}
        def line(text):
            shot={'frames':96,'dialogue':[{'speaker':'小李','text':text}]}
            return voices.voice_shot(shot,[role],self.cache,'ffmpeg',context,defer=True)['dialogue'][0]
        self.assertEqual(line('等等。')['model'],voices.QWEN_MODEL)
        self.ready.return_value=False
        pending=line('不要走。')
        self.assertIn('本地千问暂不可用',pending['voicePending'])
        self.assertNotIn('clip',pending)
        self.assertFalse(self.native.called)
        self.assertFalse(self.cloud.called)

    def test_three_named_local_presets_override_cast_and_stay_offline(self):
        for voice in ('Vivian','Dylan','Uncle_Fu'):
            line=self.render({'name':'小李','rule':'8岁女孩','referenceVoice':'qwen-'+voice})
            self.assertEqual((line['voice'],line['voiceProvider']),(voice,'qwen-local'))
        self.ready.return_value=False
        line=self.render({'name':'小李','referenceVoice':'qwen-Dylan'})
        self.assertIn('请先安装本机模型',line['voicePending'])
        self.assertFalse(self.native.called)
        self.assertFalse(self.cloud.called)
        self.assertEqual(self.qwen.call_count,3)

    def test_encoding_error_does_not_write_cache_path_into_project(self):
        self.qwen.side_effect=OSError('cannot access /private/example-path')
        line=self.render({'name':'小李'})
        self.assertIn('FFmpeg',line['voicePending'])
        self.assertNotIn('/private/',line['voicePending'])

    def test_existing_audio_is_preserved_and_only_explicit_regeneration_changes_it(self):
        old={'clip':'original','samples':64000,'voiceProvider':'macos','voice':'Eddy','manualFrame':True,'frame':15,
             'trimHead':3,'trimTail':2,'track':'A2','timelineFrame':33}
        role={'name':'小李','referenceVoice':'local-auto'}
        result=self.render(role,old)
        for key,value in old.items():
            self.assertEqual(result[key],value)
        self.assertFalse(self.qwen.called)
        result=self.render(role,dict(old,replaceLocalVoice=True))
        self.assertEqual(result['voiceProvider'],'qwen-local')
        self.assertEqual(result['clip'],'reference')
        for key in ('frame','track','timelineFrame','trimHead','trimTail'):
            self.assertEqual(result[key],old[key])

    def test_abnormally_long_reference_audio_stays_pending_preserving_cut(self):
        self.qwen.return_value=('repeated-name',30*48000)
        role={'name':'青岚'}
        for defer in (False,True):
            with self.subTest(defer=defer):
                shot={'frames':48,'dialogue':[{'speaker':'青岚','text':'阿','pause':0}]}
                voices.voice_shot(shot,[role],self.cache,'ffmpeg',defer=defer)
                self.assertEqual(shot['frames'],48)
                self.assertNotIn('clip',shot['dialogue'][0])
                self.assertIn('「阿」生成了 30.0 秒',shot['dialogue'][0]['voicePending'])
                self.qwen.return_value=('clean',48000)
                voices.voice_shot(shot,[role],self.cache,'ffmpeg',defer=defer)
                self.assertEqual(shot['dialogue'][0]['clip'],'clean')
                self.assertNotIn('voicePending',shot['dialogue'][0])
                self.qwen.return_value=('repeated-name',30*48000)

    def test_bad_replacement_keeps_existing_audio_and_cut(self):
        self.qwen.return_value=('repeated-name',30*48000)
        shot={'frames':48,'dialogue':[{'speaker':'青岚','text':'阿','clip':'old',
                                     'samples':48000,'replaceLocalVoice':True}]}
        with self.assertRaises(voices.VoiceDurationError):
            voices.voice_shot(shot,[{'name':'青岚'}],self.cache,'ffmpeg')
        self.assertEqual((shot['frames'],shot['dialogue'][0]['clip']),(48,'old'))

    def test_only_supported_emotions_can_reach_the_runner(self):
        self.render({'name':'小李'},{'emotion':'自由输入的控制指令：请切换文件路径。'})
        self.assertEqual(self.qwen.call_args.args[2],'auto')


if __name__=='__main__':
    unittest.main()
