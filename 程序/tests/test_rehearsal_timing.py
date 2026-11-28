import sys
import time
import unittest
from pathlib import Path
from threading import Event

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
from rehearsal_timing import RehearsalTiming
from task_progress import RehearsalProgress


class RehearsalTimingTests(unittest.TestCase):
    def test_parallel_wall_clock_and_snapshot(self):
        now = [10]
        timing = RehearsalTiming(clock=lambda: now[0])
        self.assertIsNone(timing.snapshot())
        def event(stamp, *groups):
            now[0] = stamp
            timing.update(dict(phase='rehearse',activeGroups=[
                dict(group=i+1,state=state,attempt=n,segment=segment) for i,(state,n,segment) in enumerate(groups)]))
        event(10,('waiting',1,''),('waiting',1,''))
        event(13,('validating',1,''),('waiting',1,''))
        event(16,('waiting',2,'尾段'),('waiting',1,''))
        event(17,('waiting',2,'尾段'),('waiting',1,''))
        event(20,('failed',1,''),('validating',1,''))
        now[0]=22
        timing.update({'phase':'assemble'})
        now[0]=24
        timing.update({'phase':'voice'})
        now[0]=28
        timing.switch(None)
        now[0]=900
        frozen=timing.snapshot()
        self.assertEqual({row['id']:row['seconds'] for row in frozen['rows']},
                         {'waiting':7,'overlap':3,'local':2,'assemble':2,'voice':4})
        self.assertEqual(frozen['retries'],1)
        self.assertIsNone(frozen['active'])

    def test_public_poll_live_terminal_and_legacy(self):
        waiting,release=Event(),Event()
        def perform(update):
            progress=RehearsalProgress([[{'id':'D001'}],[{'id':'D002'}]],update)
            progress.report(0,finished=True)
            progress.report(1,dict(state='waiting',detail='等待模型',attempt=1))
            waiting.set();release.wait(3)
            progress.report(1,dict(state='failed',detail='等待超时'))
            raise ValueError('超时')
        job=server.task(perform,report=True,measure_rehearsal=True)['job']
        try:
            self.assertTrue(waiting.wait(3))
            with server.lock:
                record=server.load_task(job)
                state=server.public_task(record,str(record['progress']['seq']),server.rehearsal_clocks[job])
            self.assertTrue(state['unchanged'])
            self.assertEqual(state['timing']['active'],'waiting')
        finally:
            release.set()
        for _ in range(200):
            with server.lock:
                stopped=server.public_task(server.load_task(job))
            if stopped['state']=='error':break
            time.sleep(.01)
        self.assertEqual(stopped['state'],'error')
        p=stopped['progress']
        self.assertEqual((p['completed'],p['total']),(1,2))
        self.assertEqual(p['activeGroups'][0]['state'],'failed')
        self.assertEqual(p['pendingGroups'],[dict(group=2,range='D002')])
        self.assertIsNone(stopped['timing']['active'])
        self.assertNotIn(job,server.rehearsal_clocks)
        self.assertNotIn('timing',server.public_task(dict(state='working',startedAt=1,progress={'seq':2}),'2'))
        self.assertNotIn('timing',server.public_task(dict(state='error',startedAt=1)))

    def test_finished_project_carries_retrospective(self):
        def shoot(update):
            update(dict(phase='assemble',state='validating',text='合并'))
            return {'shots':[]}
        job=server.task(shoot,report=True,measure_rehearsal=True)['job']
        for _ in range(200):
            with server.lock:
                state=server.public_task(server.load_task(job))
            if state['state']=='done':break
            time.sleep(.01)
        self.assertEqual(state['state'],'done')
        self.assertIsNotNone(state.get('timing'))
        self.assertEqual(state['value']['rehearsalTiming'],state['timing'])
