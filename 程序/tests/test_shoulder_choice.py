"""过肩前景可明确选择，在演员移动时仍以同一角色作为前景。"""
import sys
from pathlib import Path
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from planner import reframe


class ShoulderChoiceTest(unittest.TestCase):
    def setUp(self):
        self.roles=[dict(id=key,height=1.7,lift=0,float=False) for key in ('main','left','right','off')]
        self.shot=dict(lens='过肩',move='推近',focus='main', actions=[
            dict(actor='main',start=[0,0,0],end=[1,0,0]),
            dict(actor='left',start=[-1,0,0],end=[-1,0,0]),
            dict(actor='right',start=[4,0,0],end=[6,0,0])])

    def test_selected_actor_changes_shoulder_and_supplies_its_end_position(self):
        auto=reframe(self.shot,self.roles)
        first,last=reframe(dict(self.shot,shoulderActor='right'),self.roles)
        self.assertLess(auto[0]['eye'][0],0)
        self.assertAlmostEqual(first['eye'][0],4+1.68)
        self.assertAlmostEqual(last['eye'][0],1+(6+1.68-1)*.76)
        self.assertEqual((first['aim'][0],last['aim'][0]),(0,1))

    def test_invalid_or_offstage_selection_keeps_legacy_framing(self):
        auto=reframe(self.shot,self.roles)
        for invalid in ('main','off','missing','',None):
            self.assertEqual(reframe(dict(self.shot,shoulderActor=invalid),self.roles),auto)

    def test_two_person_default_and_fixed_camera_still_work(self):
        shot=dict(self.shot,actions=self.shot['actions'][:2])
        self.assertEqual(reframe(shot,self.roles),reframe(dict(shot,shoulderActor='left'),self.roles))
        first,last=reframe(dict(self.shot,move='固定',shoulderActor='right'),self.roles)
        self.assertEqual(first,last)

    def test_hidden_framing_anchor_is_not_a_shoulder(self):
        anchor=dict(id='anchor',framingAnchor=True,height=.025,float=False,lift=0)
        shot=dict(self.shot,actions=[*self.shot['actions'],dict(actor='anchor',start=[.1,0,0],end=[.1,0,0])],shoulderActor='anchor')
        self.assertEqual(reframe(shot,[*self.roles,anchor]),reframe(self.shot,self.roles))

if __name__=='__main__':
    unittest.main()
