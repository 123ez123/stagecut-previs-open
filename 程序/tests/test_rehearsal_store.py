import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from project_store import Conflict, LocalProjectStore, read
from rehearsal_store import RehearsalStore


class TestRehearsalStore(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        self.projects = LocalProjectStore(root/'lib')
        self.jobs = RehearsalStore(root/'jobs', self.projects)
        self.data = dict(title='测试', scriptDraft='原剧本', planDraft={'outline':{'cards':[]}}, shots=['旧镜头'])
        act = lambda **args: self.projects.act(args, lambda x:x)
        meta = act(op='create', name='测试')
        self.project = meta['id']
        meta = act(op='episode', project=self.project, version=meta['version'], name='测试片', data=self.data)
        self.episode = meta['episodes'][0]['id']
        self.source = self.jobs.source(dict(project=self.project,episode=self.episode,script='原剧本',outline={'cards':[]},rulesVersion=1))
        self.job = 'abcdefabcdef'
        self.record = dict(rehearsal=self.source,state='working')
        self.jobs.register(self.job,self.record)
        self.save = dict(op='save',project=self.project,episode=self.episode)
        self.commit = dict(project=self.project,episode=self.episode,job=self.job,data={**self.data,'shots':['新镜头']})

    def update(self, **fields):
        p = read(self.projects.episode(self.project,self.episode))
        self.projects.act({**self.save,'revision':p['revision'],'data':{**p['data'],**fields}},lambda x:x)

    def current(self):
        return self.jobs.current(self.project,self.episode,self.jobs.fetch)

    def finish(self):
        self.record['state']='done'
        self.jobs.remember(self.job,self.record)

    def test_lookup_completed_result_and_idempotent_publish(self):
        self.assertEqual(self.current()['state'],'working')
        self.finish()
        self.update(workspaceView={'frame':12})
        self.assertEqual(self.current()['job'],self.job)
        self.jobs.commit(self.commit,self.jobs.fetch,lambda x:x)
        self.assertIsNone(self.current()['job'])
        self.update(title='后续修改')
        again=self.jobs.commit(self.commit,self.jobs.fetch,lambda x:x)
        self.assertEqual(again['data']['title'],'后续修改')
        self.assertEqual(again['data']['shots'],['新镜头'])

    def test_changed_script_or_camera_protects_work(self):
        self.update(shots=['用户修改机位'])
        self.finish()
        self.assertIsNone(self.current()['job'])
        with self.assertRaises(Conflict):self.jobs.commit(self.commit,self.jobs.fetch,lambda x:x)
        data=read(self.projects.episode(self.project,self.episode))['data']
        self.assertEqual(data['shots'],['用户修改机位'])
