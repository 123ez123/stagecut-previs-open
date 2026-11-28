"""镜头自身没有亮灯事件时，前镜发出的红绿状态也必须参与画面缓存。"""
import copy
from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from render_cache import render_keys

class SignalCacheTest(unittest.TestCase):
    def test_color_from_preceding_shot(self):
        source = dict(sets=[dict(id='路口'), dict(id='屋内')], roles=[], shots=[])
        for scene in ['路口','路口','屋内','路口','路口']:
            source['shots'].append(dict(scene=scene,frames=24,actions=[],events=[]))
        name = '发车信号灯'
        source['shots'][0]['events']=[dict(kind='亮绿灯',target=name,at=.5)]
        source['shots'][3]['events']=[dict(kind='亮红灯',target=name,at=.1)]
        changed=copy.deepcopy(source)
        changed['shots'][0]['events'][0]['kind']='亮红灯'
        a,b=render_keys(source),render_keys(changed)
        self.assertNotEqual(a[1],b[1])
        self.assertEqual(a[2],b[2])
        self.assertNotEqual(a[3],b[3])
        self.assertEqual(a[4],b[4])
        changed['shots'][0]['events'][0]['kind']='熄灯'
        self.assertNotEqual(a[1],render_keys(changed)[1])

    def test_wheel_phase_from_earlier_travel(self):
        source=dict(sets=[dict(id='车库'),dict(id='路口')],roles=[dict(id='车',profile='汽车')],shots=[])
        for i,scene in enumerate(['车库','车库','车库','路口']):
            source['shots'].append(dict(scene=scene,frames=48,actions=[
                dict(actor='车',start=[0,i,0],end=[0,i+1,0])]))
        changed=copy.deepcopy(source)
        changed['shots'][0]['actions'][0]['via']=[.4,.5]
        old,new=render_keys(source),render_keys(changed)
        self.assertNotEqual(old[2],new[2])
        self.assertEqual(old[3],new[3])

if __name__=='__main__':unittest.main()
