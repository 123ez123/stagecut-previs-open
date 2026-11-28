import copy,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from director_sheet import check_cards,apply_cards
from previs_rules import DIMENSIONS,validate_plan
from planner import CARD_SCHEMA

class PrevisContractTest(unittest.TestCase):
    def setUp(self):
        self.script='阿团推小车，飞蛾穿过门缝。'
        checks={k:'在门边的剪点看清前后关系' for k in DIMENSIONS}
        self.plan={'checks':checks,'motions':[dict(object='小车',mode='现实',distanceM=2,startSeconds=0,durationSeconds=2,exceptionQuote='')]}
        self.card={k:self.script for k in ('source','purpose','knowledge','blocking','entry','cut','carry','alternative')}
        self.card.update(id='D001',beat=1,alsoCovers=[],framing='WS',view='客观交代',owner='全场',seconds=3,previs=self.plan)
    def test_rules_active_on_real_entry_and_manual_legacy(self):
        beats=[{'scene':'门边'}]
        self.assertIn('previs',CARD_SCHEMA['properties']['cards']['items']['required'])
        for k in DIMENSIONS:
            broken=copy.deepcopy(self.card);del broken['previs']['checks'][k]
            with self.subTest(k=k),self.assertRaises(ValueError):
                check_cards([broken],beats,self.script,[],[1],require_plan=True)
        legacy=dict(self.card);del legacy['previs']
        check_cards([legacy],beats,self.script,[],[1])
        with self.assertRaises(ValueError):check_cards([legacy],beats,self.script,[],[1],require_plan=True)
    def test_metric_time_and_exception_scope(self):
        row=self.plan['motions'][0]
        for updates in ({'durationSeconds':0},{'startSeconds':2},{'distanceM':-1},{'mode':'特殊','exceptionQuote':'道具有魔法'}):
            with self.subTest(updates=updates),self.assertRaises(ValueError):
                validate_plan(dict(self.plan,motions=[dict(row,**updates)]),3,self.script)
        row.update(mode='特殊',exceptionQuote='小车可以瞬移',durationSeconds=0)
        validate_plan(self.plan,3,self.script,'只有小车可以瞬移')
        raw=dict(directorId='D001',perspective={},actions=[dict(actor='飞蛾',teleport={'frame':4})])
        with self.assertRaises(ValueError):apply_cards([raw],[self.card])
