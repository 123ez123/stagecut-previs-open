from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from episode_direction import make_direction, check_card_rhythm, check_perspective_cards, check_shot_choices, group_budgets, review_episode, validate_direction, validate_perspective
from planner import EPISODE_REVIEW_SCHEMA
from director_sheet import apply_cards

SCRIPT = """第1场：控制室
人物：米拉
米拉等信号，手停在按钮上。
第2场：码头
人物：阿九
阿九看见备用灯亮，立即发令。"""


def outline():
    beats = [{'scene':'控制室','targetSeconds':6},{'scene':'码头','targetSeconds':3}]
    scenes = [dict(startBeat=i,endBeat=i,goal='等待',entryEmotion='担忧',exitEmotion='做出决定',carry='灯光') for i in (1,2)]
    rows = [dict(beat=i,pace=pace,intensity=i+2,reason='可以从动作看清',information='灯亮前不能确定',performance='表演留时间')
            for i,pace in [(1,'留白'),(2,'加速')]]
    plan = dict(throughline='从等待走到发令',peakBeat=2,peakReason='确认亮灯后发令',ending='留下一拍',scenes=scenes,paceBeats=rows)
    return dict(beats=beats,beatSources=[{'beat':1,'sceneLine':1},{'beat':2,'sceneLine':4}],directionPlan=plan)


def card(beat,seconds,**fields):
    return dict(id=f'D{beat:03}',beat=beat,seconds=seconds,alsoCovers=[],framing='MS',view='依附人物',
                owner='米拉',source='米拉等信号，手停在按钮上。',purpose='看清停手',knowledge='不知道结果',
                cut='手停时切',carry='进入另一场',previs={'checks':{'camera':'固定','rhythm':'停手后切'}})|fields


class EpisodeDirectionTests(unittest.TestCase):
    def test_peak_design_anchors_and_rehearsal_failure(self):
        book=outline()
        book['cast']=[{'name':'阿九'},{'name':'米拉'}]
        plan=dict(book['directionPlan'],perspectiveBeats=[],peakDesign=dict(
            evidence='@6',choice='把停在灯上的目光交给发令者',alternative='先拍发令者会提前交代决定',
            failure='灯还没有亮就看到发令的嘴形'))
        def run():
            return make_direction(book,SCRIPT,'',lambda request,schema,check,images:check(plan),{})
        self.assertEqual(run()['peakDesign']['evidence'],'阿九看见备用灯亮，立即发令。')
        plan['peakDesign']['evidence']='@3'
        with self.assertRaisesRegex(ValueError,'另一场'):run()
        plan['peakDesign']['evidence']='阿九摔碎了灯'
        with self.assertRaisesRegex(ValueError,'无法在剧本找到'):run()
        plan['peakDesign']['evidence']='@6'
        plan['peakDesign']['alternative']=plan['peakDesign']['choice']
        with self.assertRaisesRegex(ValueError,'另一种'):run()

    def test_peak_and_complete_pace_outline(self):
        book=outline()
        self.assertEqual(validate_direction(book['directionPlan'],book)['peakBeat'],2)
        book['directionPlan']['peakBeat']=1
        with self.assertRaisesRegex(ValueError,'最高情绪强度'):
            validate_direction(book['directionPlan'],book)
        book['directionPlan']['paceBeats'].pop()
        with self.assertRaisesRegex(ValueError,'不可漏拍'):
            validate_direction(book['directionPlan'],book)

    def test_rejects_long_same_rhythm_vague_cut_and_impossible_pov(self):
        book=outline()
        with self.assertRaisesRegex(ValueError,'镜长合计'):
            check_card_rhythm([card(1,90),card(2,90)],9)
        with self.assertRaisesRegex(ValueError,'说明切在什么动作'):
            check_shot_choices([card(1,6,cut='情绪到位后切。')],book,SCRIPT)
        with self.assertRaisesRegex(ValueError,'不可用作本场眼位'):
            check_shot_choices([card(1,6,view='眼睛所见',owner='阿九')],book,SCRIPT)
        # 允许有充分停顿理由的同景别，节奏并非按镜头类型计算。
        cards=[card(1,6),card(2,3)]
        check_card_rhythm(cards,9);check_shot_choices(cards,book,SCRIPT)

    def test_shared_beat_does_not_double_the_group_budget(self):
        self.assertEqual(group_budgets(outline(),[([1],8),([1,2],5)]),[3,6])

    def test_character_coverage_rejects_the_previously_accepted_wide_plan(self):
        book=outline()
        book['cast']=[{'name':'阿九'}]
        book['beats'].append(book['beats'][-1])
        direction=book['directionPlan']
        direction['perspectiveBeats']=[]
        with self.assertRaisesRegex(ValueError,'真正可读'):
            validate_perspective(direction,book,'')
        self.assertIs(validate_perspective(direction,book,'全片一镜到底'),direction)
        requirement=dict(beat=2,mode='反应特写',owner='阿九',target='阿九的侧脸',
                         trigger='灯亮时抬眼',exit='抬眼确认后接发令')
        direction['perspectiveBeats']=[requirement]
        validate_perspective(direction,book,'')
        with self.assertRaisesRegex(ValueError,'反应特写'):
            check_perspective_cards([card(2,3,owner='阿九',framing='TWO_SHOT')],[requirement])
        with self.assertRaisesRegex(ValueError,'反应特写'):
            check_perspective_cards([card(2,3,owner='米拉',framing='CU')],[requirement])
        close=card(2,3,owner='阿九',framing='CU',entry='灯亮')
        check_perspective_cards([close],[requirement],attach=True)
        self.assertEqual(close['cameraIntent']['target'],'阿九的侧脸')
        close.pop('previs') # 此测试只核对导演卡向排演参数传递的取景要求。
        shot=dict(directorId='D002',focus='米拉',actions=[{'actor':'阿九'}],perspective={})
        apply_cards([shot],[close])
        self.assertEqual((shot['focus'],shot['scale'],shot['viewSubject']),('阿九','特写','阿九的侧脸'))

    def test_grounded_physical_reaction_counts_but_a_prop_alone_does_not(self):
        book=outline()
        book['cast']=[{'name':'阿九'}]
        book['beats'].append(book['beats'][-1].copy())
        book['beats'][1]['source']='阿九把手机放在桌上，伸出的手停在半空。'
        row=dict(beat=2,mode='细节特写',owner='阿九',target='阿九伸出的手',trigger='手停在半空',exit='停稳再切')
        plan=dict(book['directionPlan'],perspectiveBeats=[row])
        validate_perspective(plan,book,'')
        row['target']='阿九的手机'
        with self.assertRaisesRegex(ValueError,'可见的人物反应'):
            validate_perspective(plan,book,'')

    def test_current_cut_replaces_stale_setup_in_camera_instruction(self):
        requirement=dict(beat=2,mode='反应特写',owner='阿九',target='阿九的眼睛',
                         trigger='旧版先移动',exit='旧版继续横移')
        close=card(2,3,owner='阿九',framing='CU',cut='停在眼睛后切出',
                   screen=dict(actor='阿九',subject='阿九近侧脸',evidence='阿九看见备用灯亮，立即发令。'))
        check_perspective_cards([close],[requirement],attach=True)
        self.assertEqual(close['cameraIntent']['exit'],'停在眼睛后切出')
        self.assertEqual(close['cameraIntent']['target'],'阿九近侧脸')
        close['screen']['actor']='米拉'
        with self.assertRaisesRegex(ValueError,'反应特写'):
            check_perspective_cards([close],[requirement])

    def test_first_person_is_not_a_tracking_shot(self):
        requirement=dict(beat=2,mode='人物眼位',owner='阿九',target='刚亮起的备用灯',trigger='看到灯亮',exit='切回阿九抬手')
        with self.assertRaisesRegex(ValueError,'人物眼位'):
            check_perspective_cards([card(2,3,owner='阿九',framing='CU')],[requirement])
        check_perspective_cards([card(2,3,owner='阿九',framing='POV',view='眼睛所见')],[requirement])

    def test_overhearing_then_leaving_gives_the_listener_a_shot(self):
        book=outline()
        book['cast']=[{'name':n} for n in ('米拉','阿九')]
        book['beats'][0].update(source='门外的米拉听见半句话，悄悄离开。',emotion={'owner':'米拉'})
        book['beats'].append(book['beats'][-1])
        direction=book['directionPlan']
        direction['perspectiveBeats']=[dict(beat=2,mode='反应特写',owner='阿九',target='阿九的眼睛',trigger='灯亮',exit='发令')]
        with self.assertRaisesRegex(ValueError,'米拉听完后离开'):
            validate_perspective(direction,book,'')
        direction['perspectiveBeats'].insert(0,dict(beat=1,mode='人物眼位',owner='米拉',
            target='门缝内刚递出的信封',trigger='听见交代下一步',exit='记者走出视线'))
        validate_perspective(direction,book,'')

    def test_review_checks_all_groups_and_peaks_on_the_correct_shot(self):
        book=outline();book['cards']=[card(1,6),card(2,3,entry='从抬手动作接进来')]
        review=dict(peakShots=['D001'],dramaticArc='确认灯亮',rhythm='等待后发令',transitions='承接灯光',findings=[])
        def ask(prompt,schema,validate,images):
            self.assertIn('D001',prompt)
            self.assertIn('D002',prompt)
            self.assertIn('留白',prompt)
            self.assertIn('以复核后的 cards 为准',prompt)
            self.assertIn('从抬手动作接进来',prompt)
            self.assertEqual(schema['properties']['peakShots']['items']['enum'],['D002'])
            self.assertEqual(schema['properties']['findings']['items']['properties']['shot']['enum'],['D001','D002'])
            with self.assertRaisesRegex(ValueError,'真正覆盖'):
                validate(review)
            return validate({**review,'peakShots':['D002']})
        result=review_episode(book,SCRIPT,'',ask,EPISODE_REVIEW_SCHEMA)
        self.assertEqual(result['plannedSeconds'],9)
        self.assertEqual(result['peakShots'],['D002'])
