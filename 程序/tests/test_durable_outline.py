"""通过真实的临时项目存储检查后台完成、乐观锁、故障恢复和旧客户端并发写。"""
import os
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
with tempfile.TemporaryDirectory() as temp,patch.dict(os.environ,{'STAGECUT_DATA_DIR':temp}):
    import server
from outline_store import OutlineStore
from project_store import LocalProjectStore, Conflict


class DurableJobTests(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup)
        self.root=Path(d.name)
        self.projects=LocalProjectStore(self.root/'项目库')
        self.ledger=OutlineStore(self.root/'任务',self.projects)
        for name,value in [('store',self.projects),('outline_store',self.ledger),('tasks',{}),('outline_jobs',{})]:
            mock=patch.object(server,name,value);mock.start();self.addCleanup(mock.stop)
        self.act=lambda **d:self.projects.act(d,lambda x:x)
        meta=self.act(op='create',name='项目')
        self.data={'title':'原片','scriptDraft':'剧本','settingsDraft':'设定'}
        meta=self.act(op='episode',project=meta['id'],version=meta['version'],name='测试',data=self.data)
        self.project,self.ep=meta['id'],meta['episodes'][0]['id']
        self.req=dict(project=self.project,episode=self.ep,script='剧本',localSettings='设定',
                      settings='本集及场次：设定',rulesVersion=meta['rulesVersion'])
        self.scope=server.outline_key(self.req)
        self.outline={'cards':[{'id':'D001','purpose':'看主体'}]}
        self.episode=lambda:self.act(op='read',project=self.project,episode=self.ep)
        self.release=threading.Event();self.addCleanup(self.release.set)

    def launch(self):
        ready=threading.Event()
        def model(update):
            update({'phase':'beats','text':'节拍通过','previewBeats':[{'change':'走进车站'}]})
            ready.set()
            if not self.release.wait(5):raise RuntimeError('测试故障')
            return self.outline
        key=server.task(model,report=True,outline=self.scope,assets='示例',
                    source=self.ledger.context(self.scope,self.req))['job']
        self.assertTrue(ready.wait(2))
        return key

    def finish(self,key):
        self.release.set()
        end=time.monotonic()+3
        while time.monotonic()<end:
            with server.lock:
                state=server.tasks[key]['state']
                if state in ('done','error'):return server.tasks[key]
            time.sleep(.005)
        self.fail('后台未完成')

    def save(self,rev,data):
        return self.ledger.save_episode(dict(op='save',project=self.project,episode=self.ep,
                                 revision=rev,data=data,acceptOutlinePatch=True),lambda x:x)

    def test_close_all_windows_and_reboot(self):
        job=self.launch()
        self.assertTrue(self.ledger.fetch(job)['progress']['previewBeats'])
        self.assertEqual(self.ledger.latest(self.scope),job)
        record=self.finish(job)
        self.assertEqual(record['saved'],dict(baseRevision=0,revision=1))
        self.assertEqual(self.episode()['data']['planDraft']['outline'],self.outline)
        server.tasks.clear();server.outline_jobs.clear()
        restored=server.public_task(server.load_task(self.ledger.latest(self.scope)))
        self.assertEqual(restored['state'],'done')
        self.assertEqual(restored['value'],self.outline)
        self.assertNotIn('source',restored)
        self.assertEqual(self.episode()['revision'],1)

    def test_stale_writer_merges_only_background_plan(self):
        job=self.launch();self.finish(job)
        record=self.save(0,{**self.data,'title':'后来命名'})
        self.assertEqual(record['outlinePatch']['job'],job)
        self.assertEqual(self.episode()['data']['title'],'后来命名')
        self.assertEqual(self.episode()['data']['planDraft']['job'],job)
        with self.assertRaises(Conflict):self.save(0,{**self.data,'planDraft':{'manual':1}})

    def test_old_browser_cannot_overwrite_autopublished_plan(self):
        job=self.launch();self.finish(job)
        stale=dict(op='save',project=self.project,episode=self.ep,revision=0,data=self.data)
        with self.assertRaises(Conflict):
            self.ledger.save_episode(stale,lambda x:x)
        self.assertEqual(self.episode()['data']['planDraft']['job'],job)

    def test_never_overwrite_a_hand_edited_plan_while_generating(self):
        job=self.launch()
        self.save(0,{**self.data,'planDraft':{'manual':'手工导演稿'}})
        record=self.finish(job)
        self.assertEqual(record['reason'],'source_changed')
        self.assertEqual(self.ledger.fetch(job)['value'],self.outline)
        self.assertEqual(self.episode()['data']['planDraft'],{'manual':'手工导演稿'})

    def test_do_not_attach_old_result_to_changed_script(self):
        job=self.launch();self.save(0,{**self.data,'scriptDraft':'新稿'})
        self.assertEqual(self.finish(job)['reason'],'source_changed')
        self.assertNotIn('planDraft',self.episode()['data'])

    def test_project_rules_update_does_not_overwrite(self):
        job=self.launch();m=self.projects.meta(self.project)
        self.act(op='rules',project=self.project,version=m['version'],world='新世界')
        self.assertEqual(self.finish(job)['reason'],'source_changed')
        self.assertNotIn('planDraft',self.episode()['data'])

    def test_working_at_shutdown_preserves_its_preview_without_starting_model(self):
        working=dict(state='working',startedAt=1,source=self.ledger.context(self.scope,self.req),
                     progress={'seq':3,'previewBeats':[{'change':'已校验'}]})
        key='abcd12345678';self.ledger.register(key,working)
        restored=server.load_task(key)
        self.assertEqual(restored['reason'],'interrupted')
        self.assertEqual(restored['progress'],working['progress'])
        self.assertEqual(self.ledger.fetch(key)['state'],'error')

    def test_recover_between_model_completion_and_project_commit(self):
        key='abcd12345678'
        saving=dict(state='saving',startedAt=1,source=self.ledger.context(self.scope,self.req),value=self.outline)
        self.ledger.register(key,saving)
        self.assertEqual(self.ledger.pending(),[key])
        server.recover_durable_tasks()
        self.assertEqual(self.episode()['data']['planDraft']['job'],key)
        self.assertFalse(self.ledger.pending())
        self.assertEqual(server.load_task(key)['saved']['revision'],1)
        server.tasks.clear();self.ledger.remember(key,saving)
        self.assertEqual(server.load_task(key)['saved']['revision'],1)
        self.assertEqual(self.episode()['revision'],1)

    def test_failed_disk_write_can_save_again_without_an_ai_call(self):
        key='abcd12345678'
        pending=dict(state='saving',startedAt=1,source=self.ledger.context(self.scope,self.req),value=self.outline)
        self.ledger.register(key,pending)
        from project_store import write
        def fail_episode(path,data):
            if path.parent==self.projects.path(self.project):raise OSError('只读目录')
            write(path,data)
        with patch('outline_store.write',side_effect=fail_episode):
            self.ledger.finish(key,pending)
        self.assertTrue(pending['canRetrySave'])
        self.assertEqual(self.episode()['revision'],0)
        self.ledger.finish(key,pending)
        self.assertEqual(pending['state'],'done')
        self.assertEqual(self.episode()['data']['planDraft']['job'],key)
