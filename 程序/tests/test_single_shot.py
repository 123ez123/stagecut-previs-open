"""经过真实 HTTP 路由与任务轮询；只替换外部模型，从不读取真实 API 密钥。"""
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
with tempfile.TemporaryDirectory() as data, patch.dict(os.environ,{'STAGECUT_DATA_DIR':data}):
    import server
from single_shot import build_single_shot


BRIEF = '操场上有三个人，甲向乙走两步，丙在矮墙前等待，摄影机缓慢推近，五秒。'
TEST_CONNECTION = {'provider':'compatible','model':'test-only','baseUrl':'http://localhost','apiKey':'unit-test'}


def sample_scene():
    def actor(name, x, i):
        a = dict(name=name, height=1.6+i*.08, floating=False, lift=0, rule='贴地',
                 profile='人', colorName=['朱红','湖蓝','青绿'][i], action='走' if i == 0 else '停留',
                 x0=x, x1=x+.7 if i == 0 else x, z0=0, z1=0, yaw0=90, yaw1=90,
                 scale0=1,scale1=1, jumpHeight=0, ground0=0, ground1=0, poseCues=[],teleport=None,elastic=None)
        for name in ('lean','look','pitch','bank'):
            a.update({name+'0':0,name+'1':0})
        return a
    def camera(z):
        return dict(eye=dict(x=1, y=1.6, z=z), aim=dict(x=0, y=1, z=0), fov=45)
    return dict(title='起跑前',scene='操场',intent='看清三人站位',entry='甲起步',exit='甲停在乙面前',
                seconds=5, focus='甲',lens='全景',move='推近',scale='全景',angle='平视',support='平稳',
                actors=[actor(n,x,i) for i,(n,x) in enumerate(zip('甲乙丙',[-2,0,2]))],
                fixtures=[dict(name='矮墙',kind='墙',x=0,y=0,z=-4,yaw=0,sizeMeters=[6,.6,.2])],
                prop=None,dialogue=[],startCamera=camera(9),endCamera=camera(6))


class SingleShotTest(unittest.TestCase):
    def test_http_from_brief_through_progress_to_editable_project(self):
        connected, release = threading.Event(), threading.Event()
        def model(config,prompt,schema,images,timeout):
            self.assertEqual(config['model'],'test-only')
            self.assertIn(BRIEF,prompt)
            self.assertEqual(list(images),[])
            connected.set()
            self.assertTrue(release.wait(4))
            return json.dumps(sample_scene())

        http = server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        base = 'http://127.0.0.1:'+str(http.server_port)
        def request(path, payload=None):
            req = Request(base+path,data=json.dumps(payload).encode() if payload is not None else None,
                          headers={'X-Studio-Token':server.TOKEN,'Content-Type':'application/json'})
            with urlopen(req,timeout=3) as response:
                return json.load(response)
        threading.Thread(target=http.serve_forever,daemon=True).start()
        try:
            with patch('planner.ai.read',return_value=TEST_CONNECTION),patch('planner.ai.chat',side_effect=model) as chat:
                with self.assertRaises(HTTPError) as blank:
                    request('/api/single-shot',{'brief':'   '})
                self.assertEqual(blank.exception.code,400)
                self.assertFalse(chat.called)
                info = request('/api/info')
                self.assertEqual(info['singleShot'],2)
                job = request('/api/single-shot',{'brief':BRIEF})
                self.assertTrue(connected.wait(3))
                route = '/api/task/'+job['job']
                waiting = request(route)
                self.assertEqual(waiting['state'],'working')
                step = waiting['progress']
                self.assertEqual((step['completed'],step['total'],step['percent']),(1,4,25))
                self.assertTrue(request(route+'?since='+str(step['seq']))['unchanged'])
                release.set()
                deadline = time.monotonic()+5
                while time.monotonic()<deadline:
                    done=request(route)
                    if done['state']!='working':
                        break
                    time.sleep(.01)
                self.assertEqual(done['state'],'done',done.get('message'))
                self.assertEqual(done['progress']['percent'],100)
                p = done['value']
                self.assertEqual(server.valid(p),p)
                self.assertEqual(p['audioMode'],'dialogue-only')
                self.assertEqual(len(p['shots']),1)
                self.assertEqual([a['name'] for a in p['roles']],list('甲乙丙'))
                s = p['shots'][0]
                self.assertEqual((p['fps'],s['frames'],s['focus'],p['script']),(24,120,'r1',BRIEF))
                self.assertEqual(len(s['actions']),3)
                self.assertNotEqual(s['actions'][0]['start'],s['actions'][0]['end'])
                self.assertNotEqual(s['cameras'][0]['eye'],s['cameras'][1]['eye'])
                self.assertEqual(p['sets'][0]['blocks'][0]['w'],6)
                self.assertEqual(chat.call_count,1)
        finally:
            release.set()
            http.shutdown()
            http.server_close()

    def test_empty_shot_has_no_visible_actor_and_fixed_camera_stays_put(self):
        raw = dict(sample_scene(),actors=[],focus='',move='固定')
        with patch('planner.ai.active',return_value=TEST_CONNECTION),patch('planner.ai.chat',return_value=json.dumps(raw)):
            p = build_single_shot('空操场，一面矮墙，固定空镜。',lambda _:None)
        self.assertTrue(p['roles'][0]['framingAnchor'])
        self.assertEqual(p['shots'][0]['cameras'][0],p['shots'][0]['cameras'][1])
        self.assertEqual(len(p['sets'][0]['blocks']),1)

    def test_incomplete_cast_retries_from_provider_and_reports_original_reason(self):
        first=sample_scene()
        first['actors']=first['actors'][:1]
        events=[]
        with patch('planner.ai.active',return_value=TEST_CONNECTION),patch('planner.ai.chat',side_effect=[json.dumps(first),json.dumps(sample_scene())]) as model:
            p=build_single_shot(BRIEF,events.append)
        self.assertEqual(len(p['roles']),3)
        self.assertEqual(model.call_count,2)
        self.assertTrue(any(e.get('state')=='retrying' and '人数' in e['detail'] for e in events))
        self.assertEqual([e['percent'] for e in events],sorted(e['percent'] for e in events))

    def test_full_length_track_stripes_and_thin_surfaces_are_editable(self):
        raw=sample_scene()
        stripe=dict(name='操场跑道白线',kind='其他',x=0,y=0,z=0,yaw=0,sizeMeters=[.05,0,120])
        raw['fixtures'].append(stripe)
        with patch('planner.ai.active',return_value=TEST_CONNECTION),patch('planner.ai.chat',return_value=json.dumps(raw)) as model:
            p=build_single_shot(BRIEF,lambda _:None)
        self.assertEqual(model.call_count,1)
        b=p['sets'][0]['blocks'][-1]
        self.assertEqual((b['w'],b['h'],b['d'],b['color']),(.05,.001,120,'#eeeee9'))

    def test_natural_lens_labels_round_trip_to_the_editor_preset(self):
        with patch('planner.ai.active',return_value=TEST_CONNECTION):
            for label,stored,expected_scale in [('特写','细节','特写'),('远景','全景','远景'),('中景','中景','中景')]:
                with self.subTest(label=label),patch('planner.ai.chat',return_value=json.dumps(dict(sample_scene(),lens=label,scale='中景'))):
                    shot=build_single_shot('按指定景别拍摄',lambda _:None)['shots'][0]
                    self.assertEqual((shot['lens'],shot['scale']),(stored,expected_scale))

    def test_fixture_error_identifies_the_object_and_actual_dimensions(self):
        raw=sample_scene()
        raw['fixtures'][0]['sizeMeters']=[1,-1,2]
        with patch('planner.ai.active',return_value=TEST_CONNECTION),patch('planner.ai.chat',return_value=json.dumps(raw)):
            with self.assertRaisesRegex(ValueError,'矮墙.*-1'):
                build_single_shot(BRIEF,lambda _:None)

    def test_wide_push_retains_travel_when_both_endpoints_need_more_room(self):
        raw=sample_scene()
        for cam,z in zip((raw['startCamera'],raw['endCamera']),(2,1)):
            cam['eye']=dict(x=0,y=1,z=z)
        with patch('planner.ai.active',return_value=TEST_CONNECTION),patch('planner.ai.chat',return_value=json.dumps(raw)):
            p=build_single_shot(BRIEF,lambda _:None)
        first,last=p['shots'][0]['cameras']
        self.assertGreater(first['eye'][2],2)
        self.assertAlmostEqual(first['eye'][2]-last['eye'][2],1)

    def test_tracking_keys_follow_the_named_actor(self):
        raw=dict(sample_scene(),move='跟拍',lens='近景',scale='近景')
        with patch('planner.ai.active',return_value=TEST_CONNECTION),patch('planner.ai.chat',return_value=json.dumps(raw)):
            p=build_single_shot('机位贴着甲跟拍',lambda _:None)
        shot=p['shots'][0]
        self.assertEqual(shot['trackingId'],shot['focus'])
        self.assertEqual(shot['camEase'],'匀速')

    def test_failed_provider_is_terminal_and_does_not_invent_a_scene(self):
        with patch('planner.ai.read',return_value=TEST_CONNECTION),patch('planner.ai.chat',side_effect=RuntimeError('连接断开')) as model:
            job=server.task(lambda update:build_single_shot(BRIEF,update),report=True,model_job=True)
            deadline=time.monotonic()+4
            while time.monotonic()<deadline:
                with server.lock:
                    result=server.public_task(server.load_task(job['job']))
                if result['state']!='working':
                    break
                time.sleep(.01)
        self.assertEqual(result['state'],'error')
        self.assertIn('连接断开',result['message'])
        self.assertNotIn('value',result)
        self.assertEqual(model.call_count,1)

    def test_durable_job_saves_without_polling_and_deduplicates_request(self):
        key='c'*32
        started,release=threading.Event(),threading.Event()
        fake={'format':'stagecut/1','fps':24,'title':'独立单镜','roles':[{'id':'r1'}],
              'sets':[{'id':'set1'}],'shots':[{'id':'S1','frames':24}]}
        def model():
            started.set()
            self.assertTrue(release.wait(3))
            return fake
        with tempfile.TemporaryDirectory() as data:
            projects=server.LocalProjectStore(Path(data)/'项目库')
            ledger=server.SingleShotJobs(Path(data)/'.单镜任务',projects)
            with patch.object(server,'single_shots',ledger):
                signature=ledger.fingerprint(BRIEF)
                try:
                    first=server.task(model,single_request=key,single_fingerprint=signature)
                    self.assertTrue(started.wait(3))
                    self.assertEqual(server.task(model,single_request=key,single_fingerprint=signature),first)
                    with self.assertRaises(server.Conflict):
                        server.task(model,single_request=key,single_fingerprint=ledger.fingerprint('另一份需求'))
                    release.set()
                    deadline=time.monotonic()+4
                    while time.monotonic()<deadline and ledger.fetch(key)['state']!='done':
                        time.sleep(.01)
                    # 任务自己保存作品。最后才读取原任务号，模拟用户重新打开单镜头页。
                    self.assertEqual(len(projects.listing()),1)
                    with server.lock:
                        server.tasks.pop(key,None)
                        result=server.public_task(server.load_task(key))
                    self.assertEqual(result['state'],'done')
                    self.assertEqual(result['value']['project'],key)
                    self.assertEqual(projects.act(dict(op='read',**result['value']),server.valid)['data'],fake)
                finally:
                    release.set()
                    with server.lock:server.tasks.pop(key,None)

    def test_compiled_project_can_recover_from_service_restart_while_saving(self):
        key='d'*32
        fake={'format':'stagecut/1','fps':24,'title':'待保存单镜','roles':[{'id':'r1'}],
              'sets':[{'id':'set1'}],'shots':[{'id':'S1','frames':24}]}
        with tempfile.TemporaryDirectory() as data:
            projects=server.LocalProjectStore(Path(data)/'项目库')
            ledger=server.SingleShotJobs(Path(data)/'.单镜任务',projects)
            record=dict(state='saving',startedAt=2,value=fake,single=ledger.fingerprint(BRIEF))
            ledger.remember(key,record)
            try:
                with patch.object(server,'single_shots',ledger),patch('planner.ai.chat') as model:
                    with patch.object(server.outline_store,'pending',return_value=()):
                        server.recover_durable_tasks()
                    with server.lock:
                        result=server.public_task(server.load_task(key))
                    self.assertFalse(model.called)
                self.assertEqual(result['state'],'done')
                self.assertEqual(len(projects.listing()),1)
                self.assertEqual(ledger.fetch(key)['value'],result['value'])
            finally:
                with server.lock:server.tasks.pop(key,None)


if __name__=='__main__':
    unittest.main()
