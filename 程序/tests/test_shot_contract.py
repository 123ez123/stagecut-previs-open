import unittest
from copy import deepcopy
from shot_contract import check_screen,check_screen_scene,confirm_recorded_lines,place_recorded_dialogue
from voicefiles import dialogue_events

SCRIPT='''第1场：研究室｜白天
人物：阿远、老林
阿远：这里有什么？
老林：看那边的灯。
阿远抬眼，伸手去按亮着的按钮。
第2场：室外｜白天
人物：阿远
阿远站在地面上。'''
CAST=['阿远','老林']


def card(seconds=3, **screen):
    coverage=dict(actor='阿远', subject='阿远的目光', change='阿远抬眼看按钮', evidence='@5',
                  revealAt=.5, readFor=1, holdQuote='', lines=[], allowTail=False)
    coverage.update(screen)
    return dict(id='D001',beat=1,seconds=seconds,framing='CU',screen=coverage,previs={'motions':[]})


class ShotContractTest(unittest.TestCase):
    def test_long_flat_shot_is_rejected_and_deliberate_long_take_remains_available(self):
        with self.assertRaisesRegex(ValueError,'静止画面'):
            check_screen(card(20),SCRIPT,'',CAST)
        check_screen(card(20),SCRIPT,'全片一镜到底',CAST)

    def test_twenty_second_reaction_does_not_hide_three_speaker_turns(self):
        lines=[{'speaker':'阿远','text':'这里有什么？'}, {'speaker':'老林','text':'看那边的灯。'}]
        with self.assertRaisesRegex(ValueError,'多人轮流说话'):
            check_screen(card(20,readFor=18,lines=lines),SCRIPT,'',CAST)
        check_screen(card(20,readFor=18,lines=lines),SCRIPT,'一镜到底',CAST)

    def test_detail_at_last_tenth_of_second_is_rejected(self):
        with self.assertRaisesRegex(ValueError,'至少留 0.5 秒'):
            check_screen(card(3.2,revealAt=3.1,readFor=.1),SCRIPT,'',CAST)
        good=card(2.5,revealAt=1.5,readFor=.75)
        check_screen(good,SCRIPT,'',CAST,scene_line=1)
        self.assertEqual(good['screen']['evidence'],'阿远抬眼，伸手去按亮着的按钮。')

    def test_adjacent_lines_are_valid_picture_evidence_in_one_scene(self):
        current=card(evidence='@4、@5')
        check_screen(current,SCRIPT,'',CAST,scene_line=1)
        self.assertIn('看那边的灯。',current['screen']['evidence'])
        with self.assertRaisesRegex(ValueError,'本场原文或连续两行'):
            check_screen(card(evidence='@5、@6'),SCRIPT,'',CAST,scene_line=1)

    def test_an_ordinary_dialogue_quote_does_not_justify_a_hold(self):
        normal=card(3,holdQuote='@3')
        check_screen(normal,SCRIPT,'',CAST)
        self.assertEqual(normal['screen']['holdQuote'],'')
        with self.assertRaisesRegex(ValueError,'静止画面'):
            check_screen(card(18,holdQuote='@3'),SCRIPT,'',CAST)

    def test_screen_proof_and_actor_must_be_available_in_actual_shot(self):
        with self.assertRaisesRegex(ValueError,'来自另一场'):
            check_screen(card(evidence='@8'),SCRIPT,'',CAST,scene_line=1)
        good=card(lines=[{'speaker':'老林','text':'看那边的灯。'}])
        raw=dict(actions=[{'actor':'阿远'}],dialogue=[{'speaker':'老林','text':'看那边的灯。'}])
        confirm_recorded_lines(raw,good)
        with self.assertRaisesRegex(ValueError,'分配不一致'):
            confirm_recorded_lines({**raw,'dialogue':[]},good)
        with self.assertRaisesRegex(ValueError,'布置站位'):
            confirm_recorded_lines({**raw,'actions':[]},good)

    def test_quoted_dialogue_has_a_budget_and_needs_complete_source_coverage(self):
        with self.assertRaisesRegex(ValueError,'分到'):
            check_screen(card(.55,revealAt=0,readFor=.5,lines=[{'speaker':'阿远','text':'这里有什么？'}]),SCRIPT,'',CAST)
        first=card(lines=[{'speaker':'阿远','text':'这里有什么？'}])
        with self.assertRaisesRegex(ValueError,'第 4 行对白'):
            check_screen_scene([first],SCRIPT,CAST,whole=True)
        check_screen_scene([first,card(lines=[{'speaker':'老林','text':'看那边的灯。'}])],SCRIPT,CAST,whole=True)

    def test_scene_allocation_can_trade_a_picture_for_denser_dialogue(self):
        from planner import scene_shot_budgets
        script='第1场：室内\n阿远：'+'这件事我必须现在问清楚'*15+'。\n第2场：室外\n阿远停步。'
        outline=dict(cast=[{'name':'阿远'}],
                     beats=[{'scene':'室内'}]*5+[{'scene':'室外'}]*9,
                     beatSources=[{'beat':i,'sceneLine':1 if i<6 else 3} for i in range(1,15)])
        groups=scene_shot_budgets(outline,script,14)
        self.assertEqual([ids for ids,_ in groups],[list(range(1,6)),list(range(6,15))])
        self.assertGreater(groups[0][1],5)
        self.assertEqual(sum(n for _,n in groups),14)

    def test_real_speech_is_never_trimmed_for_the_visual_cut(self):
        first=card(2,allowTail=True,lines=[{'speaker':'阿远','text':'这里有什么？'}])
        clip=dict(speaker='阿远',text='这里有什么？',frame=8,clip='fixture',samples=48*2000,trimHead=0,trimTail=0)
        shots=[dict(id='S001',scene='same',frames=60,dialogue=[clip],directorCard=first),
               dict(id='S002',scene='same',frames=48,dialogue=[])]
        rows=place_recorded_dialogue(shots,[48,48])
        self.assertTrue(clip['throughCut'])
        self.assertEqual(rows[0]['tailFrames'],8)
        self.assertEqual(shots[0]['frames'],48)
        self.assertEqual(dialogue_events(dict(shots=shots))[0]['end'],56)
        variant=deepcopy(shots)
        variant[0]['frames']=60;variant[1]['scene']='another'
        variant[0]['dialogue'][0].pop('throughCut')
        result=place_recorded_dialogue(variant,[48,48])
        self.assertEqual(result[0]['kind'],'对白超出剪点')
        self.assertEqual(variant[0]['frames'],60)
