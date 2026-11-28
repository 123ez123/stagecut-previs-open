"""部分排演只能显示实际通过的镜头，使用原镜号和机位，不能污染正在编辑的作品。"""
import copy
import hashlib
import json
from pathlib import Path
import sys
import unittest
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import planner
from project_store import LocalProjectStore, Conflict, read
from rehearsal_store import RehearsalStore
from test_rehearsal_subgroups import CONFIG, SOURCE, fixture, shot


class TestPartialRehearsal(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.projects = LocalProjectStore(self.root/'projects')
        self.store = RehearsalStore(self.root/'jobs', self.projects)
        self.outline = fixture(2)
        self.plan = dict(script=SOURCE, settings='', outline=self.outline)
        original = dict(title='用户原工程', scriptDraft=SOURCE, planDraft=self.plan, shots=['保留原有镜头'])
        meta = self.projects.act(dict(op='create',name='预览测试'), lambda x:x)
        self.project = meta['id']
        meta = self.projects.act(dict(op='episode',project=self.project,version=meta['version'],name='试片',data=original), lambda x:x)
        self.episode = meta['episodes'][0]['id']
        self.job = 'abcdefabcdef'
        source = self.store.source(dict(project=self.project,episode=self.episode,script=SOURCE,outline=self.outline,rulesVersion=1))
        self.record = dict(state='working',rehearsal=source)
        self.store.register(self.job,self.record)
        self.original = self.projects.episode(self.project,self.episode).read_bytes()

    def batch(self,cards):
        rows = [shot(c) for c in cards]
        planner.apply_cards(rows,cards)
        role=dict(name='阿宁',height=1.7,floating=False,lift=0,rule='')
        return dict(title='等灯',shots=rows,roles=[role])

    def preview(self,job=None):
        with patch.object(planner.ai,'chat',side_effect=AssertionError('预览不得请求 AI')):
            return self.store.preview(self.project,self.episode,job,self.store.fetch,self.root/'cache')

    def test_partial_is_read_only_and_keeps_original_numbers(self):
        cards = self.outline['cards']
        empty = self.preview()
        self.assertEqual(empty['missing'], ['D001','D002'])
        self.assertIsNone(empty['project'])
        # 第二场先返回。工程内编号必须保留第二镜，且不带第一镜的走位和摄影机。
        second = self.batch(cards[1:])
        second['shots'][0]['actions'][0]['x0']=second['shots'][0]['actions'][0]['x1']=4
        self.store.keep_batch(self.job,1,second)
        preview = self.preview(self.job)
        self.assertEqual((preview['available'],preview['missing']), (['D002'],['D001']))
        s=preview['project']['shots'][0]
        self.assertEqual(s['id'],'S002')
        self.assertEqual(s['actions'][0]['start'][0],4)
        self.assertEqual(s['cameras'][0]['eye'],[0,1.6,3])
        self.record['state']='error'
        self.store.remember(self.job,self.record)
        self.assertEqual(self.preview()['project'], preview['project'])
        self.store.keep_batch(self.job,0,self.batch(cards[:1]))
        ready = self.preview()
        full = planner.compile_rehearsal(planner.join_rehearsal_batches([self.batch(cards[:1]),second]),self.outline,SOURCE,'')
        self.assertEqual(ready['project'], full)
        self.assertEqual(ready['missing'],[])
        self.assertEqual(self.original,self.projects.episode(self.project,self.episode).read_bytes())
        with self.assertRaises(Conflict):self.preview('111111111111')

    def test_preview_uses_save_and_export_guard(self):
        from server import valid
        card=self.outline['cards'][-1:]
        self.store.keep_batch(self.job,1,self.batch(card))
        project=self.preview()['project']
        with self.assertRaisesRegex(ValueError,'只读预览'):valid({**project,'rehearsePreviewOnly':True})
        self.assertEqual(valid(project),project)

    def test_changed_project_cannot_recover_unrelated_batches(self):
        self.store.keep_batch(self.job,1,self.batch(self.outline['cards'][1:]))
        data=read(self.projects.episode(self.project,self.episode))
        self.projects.act(dict(op='save',project=self.project,episode=self.episode,revision=data['revision'],
                               data={**data['data'],'shots':['手动改好的机位']}),lambda x:x)
        self.assertIsNone(self.preview()['project'])
        with self.assertRaises(Conflict):self.preview(self.job)

    def test_legacy_cache_miss_never_writes_or_uses_ai(self):
        del self.record['rehearsal']['batchPreview']
        self.store.remember(self.job,self.record)
        with patch.object(planner.ai,'active',return_value=CONFIG),patch.object(planner,'ask_codex',side_effect=AssertionError):
            old=self.preview()
        self.assertEqual(old['missing'], ['D001','D002'])
        self.assertFalse((self.root/'cache').exists())

    def test_legacy_cache_restores_exact_request_without_scene_annotations(self):
        del self.record['rehearsal']['batchPreview']
        self.record['state']='error'
        self.store.remember(self.job,self.record)
        root=self.root/'cache'
        signature=json.dumps([SOURCE,'',[],planner.SCHEMA,'director-metered-2',
                              CONFIG['provider'],CONFIG['baseUrl'],CONFIG['model']],ensure_ascii=False,sort_keys=True)
        legacy=root/hashlib.sha256(signature.encode()).hexdigest()
        legacy.mkdir(parents=True)

        def record_legacy(prompt,*args,**kwargs):
            # 旧版快照签名不含节拍行号，构造对应断点后模拟任务被中断。
            prompt=prompt.removeprefix(planner.REHEARSAL_OUTPUT_NOTE+'\n').split('\n本批摄影执行参考：',1)[0]
            prefix,context=prompt.split('\n锁定导演节拍、必要道具、颜色和真实尺寸：',1)
            raw_context,suffix=context.split('\n',1)
            info=json.loads(raw_context)
            self.assertTrue(info.pop('beatSources'))
            original=prefix+'\n锁定导演节拍、必要道具、颜色和真实尺寸：'+json.dumps(info,ensure_ascii=False)+'\n'+suffix
            key=hashlib.sha256(original.encode()).hexdigest()[:24]
            (legacy/(key+'.json')).write_text(json.dumps(self.batch(self.outline['cards']),ensure_ascii=False),encoding='utf8')
            raise RuntimeError('测试任务中断')

        with patch.object(planner.ai,'active',return_value=CONFIG):
            with patch.object(planner,'ask_codex',side_effect=record_legacy):
                with self.assertRaisesRegex(RuntimeError,'测试任务中断'):
                    planner.split_ai(SOURCE,checkpoint=root,approved=copy.deepcopy(self.outline))
            with patch.object(planner,'ask_codex',side_effect=AssertionError('断点预览不得调用模型')):
                result=self.preview()
        self.assertEqual(result['available'], ['D001','D002'])
        self.assertEqual(result['missing'],[])
        self.assertEqual(self.original,self.projects.episode(self.project,self.episode).read_bytes())

    def test_later_scene_without_earlier_props_or_dialogue(self):
        outline=copy.deepcopy(self.outline)
        other=dict(outline['beats'][0],scene='门外',source='她说“你好”。')
        outline['beats'].insert(0,other)
        for c in outline['cards']:c['beat']=2
        outline['fixtures']=[dict(scene='门外',name='门',kind='其他',source='门外')]
        raw=self.batch(outline['cards'][1:])
        project=planner.compile_rehearsal(raw,outline,'她说“你好”。\n'+SOURCE,'',partial=True)
        self.assertEqual([s['name'] for s in project['sets']],['站台'])
        self.assertEqual(project['shots'][0]['beat'],2)
        self.assertEqual(project['shots'][0]['dialogue'],[])


if __name__ == '__main__':unittest.main()
