"""同一原文对照旧校验与新场次校验；夹具代表可观察的错拆，不是盲测 AI。"""
import json
from pathlib import Path
import sys
import unittest
from copy import deepcopy

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from directing import validate_outline
from script_structure import director_structure_prompt, scene_headers, source_span, footage_text


class SceneStructureTests(unittest.TestCase):
    dialogue='场1｜候车室｜夜\n\n林青把信塞进口袋。\n周可：等你拿出来再说。\n场2｜值班室｜夜\n林青交出信。\n周可：我先看看。'
    action='EXT. RIDGE - SUNSET\n车手抬眼，旗落。\n蓝车掠过十米标。\n第2场：灯塔\n车手停下，把箱子交到维修员手上。'
    quiet='等她先开口。\n唐姐放下钥匙。\n米米：我不走。\n唐姐点头。'

    def test_library_search_uses_current_scene_even_when_location_repeats(self):
        script='第1场：操场\n甲从旗杆跑向终点。\n第2场：操场\n甲坐在旗杆下等母亲。'
        outline={'beats':[{'scene':'操场','source':'甲从旗杆跑向终点。'},{'scene':'操场','source':'甲坐在旗杆下等母亲。'}],
                 'beatSources':[{'beat':1,'sceneLine':1},{'beat':2,'sceneLine':3}]}
        self.assertEqual(footage_text(outline,script,[2]),'第2场：操场\n甲坐在旗杆下等母亲。')
        self.assertEqual(footage_text(outline,script,[1,2]),script)

    @staticmethod
    def beat(scene,line,change,evidence,choice,carry):
        return {'scene':scene,'source':line,'targetSeconds':2.5,'timeReason':'保留动作与反应',
                'change':change,'evidence':evidence,'decision':choice,'handoff':carry}
    def plan(self,*b):
        return {'beats':list(b),'fixtures':[],'cast':[]}

    def test_dialogue_remains_a_continuous_beat(self):
        a=self.beat('候车室','林青把信塞进口袋。\n周可：等你拿出来再说。','藏信被对方识破','塞信与问句','先不交出','信在口袋')
        b=self.beat('值班室','@5','主动交出','手递信','等待对方看','信已交到对方')
        result=validate_outline(self.plan(a,b),self.dialogue)
        self.assertEqual(len(result['beats']),2)
        self.assertEqual([(x['firstLine'],x['lastLine']) for x in result['beatSources']],[(2,3),(5,5)])

    def test_legacy_validation_allows_gaps_but_new_plan_does_not(self):
        plan=self.plan(self.beat('RIDGE','@3','过十米标','蓝车掠过标线','继续去灯塔','箱子随车'))
        self.assertEqual(len(validate_outline(deepcopy(plan),self.action,strict_sources=False)['beats']),1)
        with self.assertRaisesRegex(ValueError,'无可定位'):
            validate_outline(deepcopy(plan),self.action)
        plan['beats'].append(self.beat('灯塔','@5','到终点','车手停住并递箱','交给维修员','箱子已转交'))
        result=validate_outline(plan,self.action)
        self.assertEqual([x['sceneLine'] for x in result['beatSources']],[1,4])
        self.assertIn('@4–@5 第2场：灯塔',director_structure_prompt(self.action))

    def test_exact_source_does_not_authorize_wrong_scene(self):
        plan=self.plan(self.beat('值班室','@2','藏信','看见口袋','拒绝','信未交'))
        with self.assertRaisesRegex(ValueError,'证据与场次不符'):
            validate_outline(plan,self.dialogue)

    def test_identical_quotes_use_explicit_markers(self):
        text='场1：门口\n灯亮。\n场2：车库\n灯亮。'
        self.assertEqual(source_span(text,'灯亮。','车库')['firstLine'],4)
        self.assertIsNone(source_span(text,'灯亮。','不明确'))
        b1=self.beat('门口','@2','门口亮','灯亮','等待','人未动')
        b2=self.beat('车库','@4','车库亮','灯亮','开门','车库门打开')
        result=validate_outline(self.plan(b1,b2),text)
        self.assertEqual([x['firstLine'] for x in result['beatSources']],[2,4])

    def test_non_heading_script_does_not_invent_scene(self):
        self.assertEqual(scene_headers(self.quiet),[])
        result=validate_outline(self.plan(self.beat('待定','@4','接受','唐姐点头','留下','钥匙仍在桌上')),self.quiet)
        self.assertIsNone(result['beatSources'][0]['heading'])

    def test_duplicate_only_rejected_when_same_evidence_and_change(self):
        initial=self.beat('走廊','@2','藏信','藏信','不说','信未交')
        with self.assertRaisesRegex(ValueError,'重复了'):
            validate_outline(self.plan(initial,deepcopy(initial)),self.dialogue)
