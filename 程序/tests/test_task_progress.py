"""排演进度与配音回归。并行组故意按反序完成，选角和配音用本地替身。"""
from pathlib import Path
import sys
import tempfile
import unittest
from threading import Event, Thread
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server
import voices
from task_progress import RehearsalProgress


class TaskProgressTests(unittest.TestCase):
    def test_parallel_batches_keep_evidence_and_counts(self):
        snapshots=[]
        progress=RehearsalProgress([[{'id':'D001'},{'id':'D002'}],[{'id':'D003'}]],snapshots.append)
        began=Event()
        def slower_group():
            progress.report(0,dict(state='waiting',detail='等待模型回复',attempt=1,maxAttempts=3))
            began.set()
        thread=Thread(target=slower_group);thread.start()
        self.assertTrue(began.wait(2));thread.join()
        progress.report(1,dict(state='retrying',detail='校验未过，准备重试',attempt=1,maxAttempts=3))
        self.assertEqual([r['range'] for r in snapshots[-1]['activeGroups']],['D001–D002','D003'])
        progress.report(1,finished=True)
        progress.report(0,dict(state='validating',detail='正在检查镜头'))
        self.assertEqual([r['group'] for r in snapshots[-1]['activeGroups']],[1])
        progress.report(0,finished=True)
        progress.report(1,dict(state='waiting',detail='晚到的心跳'))
        self.assertEqual([r['completed'] for r in snapshots],[0,0,1,1,3])
        self.assertTrue(all(r['total']==3 for r in snapshots))
        self.assertFalse(snapshots[-1]['activeGroups'])

    def test_voice_counts_reuse_cast_and_report_provider(self):
        def shot(n,words):
            return dict(id='S00'+str(n),frames=24,dialogue=[{'speaker':'小青','text':word} for word in words])
        shots=[shot(1,['灯亮了。']),shot(2,[' ','走吧。'])]
        events=[]
        def cast(*args,activity=None):
            if activity:activity(dict(state='waiting',detail='等待本机 Codex'))
            return {'voice':next(iter(voices.mm.VOICES))}
        with tempfile.TemporaryDirectory() as folder, patch.object(server,'SAVE',Path(folder)), \
                patch.object(server,'tool',return_value='ffmpeg'), \
                patch.object(voices,'local_available',return_value=False), \
                patch.object(voices.mm,'public_settings',return_value={'configured':True,'region':'cn'}), \
                patch.object(voices.mm,'casting',side_effect=cast) as casting, \
                patch.object(voices.mm,'synth',return_value={'samples':4800,'clip':'audio'}) as synthesis:
            server.reference_voices(shots,[],{'title':'短片','script':'文本'},events.append)
            casting.assert_called_once()
            self.assertEqual(synthesis.call_count,2)
        counts=[e['completed'] for e in events]
        self.assertEqual(sorted(counts),counts)
        self.assertTrue(all(e['total']==2 for e in events))
        self.assertEqual(counts[-1],2)
        self.assertTrue(any('选角' in e['detail'] for e in events))
        self.assertTrue(any('等待 MiniMax' in e['detail'] for e in events))
        self.assertEqual(shots[1]['dialogue'][1]['clip'],'audio')

    def test_no_voices_skips_external_dependencies(self):
        events=[]
        with patch.object(server,'tool',side_effect=AssertionError('无对白不应调用编码器')):
            server.reference_voices([{'dialogue':[]}],[],{},events.append)
        self.assertIn('没有',events[-1]['text'])


if __name__=='__main__':
    unittest.main()
