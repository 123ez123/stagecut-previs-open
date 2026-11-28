import copy
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from planner import revise_one,manual
from director_sheet import NOTES
from previs_rules import DIMENSIONS


class RevisePlanTest(unittest.TestCase):
    def setUp(self):
        self.p=manual('阿禾推车停在门边。','')
        self.p['roles'][0]['name']='阿禾'
        self.left=self.p['shots'][0]
        self.left['id']='A'
        self.right=copy.deepcopy(self.left)
        self.right['id']='B'
        self.right['actions'][0]['start'][0]=2
        self.quote='阿禾可以从门口瞬移到台边'
        cam=dict(eye=dict(x=0,y=1,z=5),aim=dict(x=0,y=1,z=0),fov=45)
        self.row=dict(object='阿禾',mode='现实',startSeconds=0,durationSeconds=3.5,distanceM=2,exceptionQuote='')
        self.spec=dict(scene='场景一',source=self.p['script'],title='通过门口',intent='看阿禾的位置',entry='抬头',exit='停在门边',
                       focus='阿禾',seconds=4,lens='全景',move='固定',startCamera=cam,endCamera=cam,keepVisible=['阿禾'],
                       actions=[dict(actor='阿禾',action='走',x0=0,z0=0,x1=2,z1=0,yaw0=90,yaw1=90)],
                       previs=dict(checks={k:'在门边看清动作' for k in DIMENSIONS},motions=[self.row]),reviseActing=True,reviseTiming=True)
        notes=dict.fromkeys(NOTES,'从门边的脚步接过去')
        notes.update(source=self.p['script'],purpose='看清最后两米',view='客观交代',framing='WS',owner='观众')
        self.spec['directorNotes']=notes

    def run_one(self,current=None,command='补一镜',expected_notes=True):
        def fake(prompt,schema,convert,*images):
            self.assertIn('previs',schema['required'])
            self.assertEqual('directorNotes' in schema['required'],expected_notes)
            if current:self.assertIn('reviseActing',schema['required'])
            return convert(copy.deepcopy(self.spec))
        with patch('planner.ask_codex',fake):
            return revise_one(self.p,self.left,current,self.right,command)

    def test_insert_inherits_neighbors_but_owns_a_full_card(self):
        s=self.run_one();c=s['directorCard']
        self.assertNotEqual(s['id'],self.left['id'])
        self.assertTrue(c['id']);self.assertTrue(all(c[k] for k in NOTES))
        self.assertEqual(c['previs']['motions'][0]['durationSeconds'],3.5)
        self.assertEqual((s['aiContext']['previous'],s['aiContext']['next']),('A','B'))
        self.assertEqual(s['actions'][0]['start'],self.left['actions'][0]['end'])
        self.assertEqual(s['actions'][0]['end'],self.right['actions'][0]['start'])
        self.assertNotIn('directorCard',self.left)
        self.assertTrue(s['aiContext']['reviseActing'])
        self.assertTrue(s['aiContext']['reviseTiming'])
        self.spec.update(reviseActing=False,reviseTiming=False)
        repaired=self.run_one(s,'仅提高机位',False)
        self.assertFalse(repaired['aiContext']['reviseActing'])
        self.assertFalse(repaired['aiContext']['reviseTiming'])

    def test_revise_keeps_id_and_purpose_replaces_metrics(self):
        original=self.run_one();before=copy.deepcopy(original);original['colorTag']='red'
        self.row['durationSeconds']=2.5;self.spec['intent']='替换原目的'
        revised=self.run_one(original,'更新节奏',False)
        self.assertEqual(revised['directorCard']['id'],original['directorCard']['id'])
        self.assertEqual(revised['directorCard']['purpose'],before['directorCard']['purpose'])
        self.assertEqual(revised['directorCard']['previs']['motions'][0]['durationSeconds'],2.5)
        self.assertEqual(original['directorCard']['previs'],before['directorCard']['previs'])
        self.assertEqual(revised['colorTag'],'red')

    def test_reject_missing_checks_time_and_final_cut_distance(self):
        checks=self.spec['previs']['checks']
        del checks['camera']
        with self.assertRaisesRegex(ValueError,'六项|物理'):self.run_one()
        checks['camera']='从低处看'
        self.row['durationSeconds']=5
        with self.assertRaisesRegex(ValueError,'超过本镜时长'):self.run_one()
        self.row['durationSeconds']=3.5
        self.right['actions'][0]['start'][0]=7
        with self.assertRaisesRegex(ValueError,'起止至少 7.00 米'):self.run_one()

    def test_special_requires_current_instruction_or_local_proof(self):
        self.spec['actions'][0]['teleport']={'frame':12}
        self.row.update(mode='特殊',exceptionQuote=self.quote)
        with self.assertRaisesRegex(ValueError,'特殊运动须引用'):self.run_one()
        current=self.run_one(command=self.quote)
        self.assertEqual(current['actions'][0]['motionException'],self.quote)
        revised=self.run_one(current,'只改景别',False)
        self.assertEqual(revised['actions'][0]['motionException'],self.quote)
        current['actions'][0].pop('motionException')
        self.assertEqual(self.run_one(current,'再改景别',False)['actions'][0]['motionException'],self.quote)
        current['aiContext']['instruction']='上次也只改机位'
        with self.assertRaisesRegex(ValueError,'特殊运动须引用'):self.run_one(current,'再改景别',False)
