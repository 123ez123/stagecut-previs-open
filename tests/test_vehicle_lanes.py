import copy
from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'程序'))
from vehicle_lanes import separate_parallel_lanes
from directing import fixture_kind


def example():
    roles=[dict(name=id,id=id,height=1.5,profile='汽车') for id in ('red','blue')]
    shots=[]
    for i in range(2):
        actions=[dict(actor=id,start=[x,i,0],end=[x,i+1,0]) for x,id in ((0,'red'),(1.2,'blue'))]
        shots.append(dict(scene='set',focus='red',actions=actions,source='两车经过，前景的车盖住后车。'))
    return dict(roles=roles,sets=[dict(id='set',blocks=[])],shots=shots)


class VehicleLanes(unittest.TestCase):
    def test_all_shots_move_by_same_delta(self):
        p=example()
        separate_parallel_lanes(p)
        a,b=[s['actions'][1] for s in p['shots']]
        self.assertGreater(a['start'][0],1.5*1.226)
        self.assertEqual(a['end'],b['start'])
        self.assertEqual(a['end'][1]-a['start'][1],1)
        self.assertEqual(p['shots'][0]['actions'][0]['start'],[0,0,0])
        old=copy.deepcopy(p)
        separate_parallel_lanes(p)
        self.assertEqual(p,old)

    def test_already_safe_bridges_crashes_and_curves(self):
        for mode in ['safe','bridge','crash','curve','manual']:
            p=example()
            for s in p['shots']:
                a=s['actions'][1]
                if mode=='safe':a['start'][0]=a['end'][0]=2.2
                if mode=='bridge':a['groundLevels']=[3,3]
                if mode=='crash':s['source']='蓝车故意撞向红车。'
                if mode=='curve':a['end'][2]=35
                if mode=='manual':a['via']=[[3,2]]
            old=copy.deepcopy(p)
            separate_parallel_lanes(p)
            self.assertEqual(p,old,mode)

    def test_marking_and_real_barrier(self):
        self.assertEqual(fixture_kind(dict(name='装卸黄线',kind='其他')),'标线')
        self.assertEqual(fixture_kind(dict(name='地面白线（醒目）',kind='其他')),'标线')
        self.assertEqual(fixture_kind(dict(name='黄线边的护栏',kind='其他')),'其他')
