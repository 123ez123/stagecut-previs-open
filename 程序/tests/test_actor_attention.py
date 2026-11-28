"""用普通导演排演与单镜入口核验多人视线，不给歧义对白添一条目光。"""
from pathlib import Path
import json
import sys
import unittest
from copy import deepcopy
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))

import ai_connection
import planner
import single_shot
from actor_attention import normalize_project_attention, ACTOR_AXES, validate_environment_roles
from test_rehearsal_subgroups import CONFIG, SOURCE, fixture, shot as rehearsal_shot
from test_single_shot import sample_scene


class ActorAttentionTests(unittest.TestCase):
    def test_ensemble_dialogue_keeps_separate_actors_and_timed_exceptions(self):
        source = '阿岑先看铃禾：“灯亮了吗？”铃禾仰头看天。阿岑转问门口的陶青：“你听到了吗？”陶青蔑视地侧过脸，始终不看阿岑：“听见了。”席雾和周乙在旁听。'
        outline = fixture(1)
        card = outline['cards'][0]
        card.update(owner='阿岑',source=source)
        outline['beats'][0]['source'] = source
        names = ['阿岑','铃禾','陶青','席雾','周乙']
        outline['cast'] = [dict(name=n,profile='人',colorName='湖蓝') for n in names]
        raw = rehearsal_shot(card)
        raw.update(source=source,focus=names[0],dialogue=[dict(speaker=n,text=t,pause=.1) for n,t in
                   [('阿岑','灯亮了吗？'),('阿岑','你听到了吗？'),('陶青','听见了。')]])
        events = [[{'at':0,'target':'铃禾'},{'at':.55,'target':'陶青'}],
                  [{'at':.38,'pitch':50}], [{'at':.4,'yaw':-38,'pitch':-5}], [], []]
        raw['actions'] = [dict(raw['actions'][0], actor=n, x0=i, x1=i,
                               attention=events[i], locomotionIntent='forward') for i,n in enumerate(names)]
        plan = dict(title='门口', shots=[raw], roles=[dict(name=n,height=1.67,floating=False,lift=0,rule='') for n in names])
        planner.validate_rehearsal_reply(plan)
        result = planner.compile_rehearsal(plan,outline,source,'')
        rows = result['shots'][0]['actions']
        self.assertEqual(rows[0]['attention'],[dict(at=0,target='r2'),dict(at=.55,target='r3')])
        self.assertEqual(rows[1]['attention'],events[1])
        self.assertEqual(rows[2]['attention'],events[2])
        self.assertNotIn('attention',rows[3])
        self.assertNotIn('attention',rows[4])
        self.assertTrue(all(a['directedPerformance'] for a in rows))

    def test_chaser_glance_is_independent_of_forward_travel(self):
        scene = sample_scene()
        runner = scene['actors'][0]
        runner.update(action='跑',attention=[dict(at=.3,target='乙'),dict(at=.53,release=True)],
                      locomotionIntent='forward')
        scene['actors'][1].update(action='跑',locomotionIntent='forward',attention=[])
        scene['actors'][2].update(locomotionIntent='forward',attention=[])
        ai_connection.validate(scene,single_shot.SCHEMA)
        brief = '甲向前跑，越肩瞥了追来的乙一眼，随即又看回前路。丙守在拐角。'
        paths = single_shot._compile(scene,brief)['shots'][0]['actions']
        self.assertEqual(paths[0]['attention'],[dict(at=.3,target='r2'),dict(at=.53,release=True)])
        self.assertNotEqual(paths[0]['start'][:2],paths[0]['end'][:2])
        self.assertEqual(paths[0]['locomotionIntent'],'forward')
        self.assertTrue(paths[0]['directedPerformance'])
        self.assertNotIn('attention',paths[1])

    def test_only_actor_named_for_exception_may_back_up(self):
        scene=sample_scene()
        for actor in scene['actors']:
            actor.update(action='走',locomotionIntent='backward')
        rows=single_shot._compile(scene,'甲回头看乙。乙后退两步让路。丙向前走。')['shots'][0]['actions']
        self.assertEqual([a['locomotionIntent'] for a in rows],['forward','backward','forward'])
        rows=single_shot._compile(scene,'甲并没有后退。乙说：“丙后退。”')['shots'][0]['actions']
        self.assertEqual([a['locomotionIntent'] for a in rows],['forward']*3)

    def test_explicit_sustained_direction_wins_over_mistaken_mutual_gaze(self):
        scene=sample_scene()
        scene['actors'][0]['attention']=[dict(at=0,target='乙')]
        with self.assertRaisesRegex(ValueError,'避视'):
            single_shot._compile(scene,'甲始终不看乙。乙说“过来看”。')
        del scene['actors'][0]['attention']
        paths=single_shot._compile(scene,'甲始终看着乙。丙问：“乙始终看着甲？”')['shots'][0]['actions']
        self.assertEqual(paths[0]['attention'],[dict(at=0,target='r2')])
        self.assertNotIn('attention',paths[1])
        self.assertNotIn('attention',paths[2])

    def test_bad_target_or_timing_is_correctable(self):
        for events in [[dict(at=.1,target='甲')],[dict(at=0,target='场外人')],
                       [dict(at=-.02,pitch=44)],[dict(at=1.1,release=True)],
                       [dict(at=.2,yaw=270)]]:
            scene = sample_scene()
            scene['actors'][0]['attention'] = events
            with self.subTest(events=events), self.assertRaises(ValueError):
                single_shot._compile(scene,'三人同框')

    def test_out_of_order_cues_deduplicate_and_combine_at_same_instant(self):
        scene = sample_scene()
        scene['actors'][0]['attention'] = [dict(at=.72,release=True),dict(at=.32,pitch=16),
            dict(at=.05,target='乙'),dict(at=.32,yaw=-20),dict(at=.05,target='乙'),
            dict(at=.32,pitch=16),dict(at=.72,release=True)]
        actions=single_shot._compile(scene,'三人同框')['shots'][0]['actions']
        self.assertEqual(actions[0]['attention'],[dict(at=.05,target='r2'),dict(at=.32,yaw=-20,pitch=16),
                                                   dict(at=.72,release=True)])

    def test_same_instant_conflicting_instructions_must_still_be_resolved(self):
        for left,right in [(dict(target='乙'),dict(target='丙')), (dict(target='乙'),dict(release=True)),
                           (dict(pitch=20),dict(pitch=21)), (dict(yaw=11),dict(target='乙'))]:
            for first,second in [(left,right),(right,left)]:
                scene=sample_scene()
                scene['actors'][0]['attention']=[dict(at=.4,**first),dict(at=.4,**second)]
                with self.subTest(first=first,second=second), self.assertRaisesRegex(ValueError,'冲突'):
                    single_shot._compile(scene,'三人同框')

    def test_revised_shot_keeps_target_id_of_imported_project(self):
        import test_revise_plan
        case=test_revise_plan.RevisePlanTest()
        case.setUp()
        old=case.p['roles'][0]
        old['id']='origin-a'
        case.p['roles'].append(dict(old,id='import-b',name='曲禾'))
        for neighbor in (case.left,case.right):
            neighbor['actions'][0]['actor']='origin-a'
            neighbor['focus']='origin-a'
        action=case.spec['actions'][0]
        action['attention']=[dict(at=0,target='曲禾')]
        other=deepcopy(action)
        other.update(actor='曲禾',action='停留',x0=3,x1=3,attention=[])
        case.spec['actions'].append(other)
        result=case.run_one()
        self.assertEqual(result['actions'][0]['attention'],[dict(at=0,target='import-b')])
        self.assertTrue(result['actions'][0]['directedPerformance'])

    def test_explicit_role_targets_replace_estimated_angles_at_existing_turn_onset(self):
        names=['林野','冉庆','付东','江雨','栗子']
        raw=sample_scene()
        base=deepcopy(raw['actors'][0])
        raw['focus']=names[0]
        raw['actors']=[dict(base,name=n,profile='人',x0=i,x1=i,locomotionIntent='forward',
                            attention=[]) for i,n in enumerate(names)]
        first=deepcopy(raw)
        first['actors'][0]['attention']=[dict(at=.12,yaw=-28,pitch=0),dict(at=.24,yaw=-38,pitch=0)]
        first['actors'][1]['attention']=[dict(at=.2,yaw=0,pitch=0)]
        p=single_shot._compile(first,'林野转脸直视冉庆：“时间到吗？”冉庆迎着她的目光：“等等。”')
        self.assertEqual(p['shots'][0]['actions'][0]['attention'],[dict(at=.12,target='r2')])
        self.assertEqual(p['shots'][0]['actions'][1]['attention'],[dict(at=.2,target='r1')])

        raw['actors'][0]['attention']=[dict(at=0,yaw=-33,pitch=0),dict(at=.09,yaw=0,pitch=0),
                                       dict(at=.23,yaw=39,pitch=0)]
        raw['actors'][2]['attention']=[dict(at=.22,yaw=8,pitch=0),dict(at=.42,pitch=25)]
        p=single_shot._compile(raw,'林野把目光从冉庆转向另一侧的付东。付东没有看她，抬头仰望天空。')
        a=p['shots'][0]['actions']
        expected=[dict(at=0,target='r2'),dict(at=.09,target='r3')]
        self.assertEqual(a[0]['attention'],expected)
        self.assertEqual(a[2]['attention'],raw['actors'][2]['attention'])
        self.assertNotIn('attention',a[3])
        a[2]['start'][0]+=4
        self.assertEqual(normalize_project_attention(p)['shots'][0]['actions'][0]['attention'],expected)
        self.assertEqual(a[2]['start'][0],6)

    def test_manual_gaze_and_camera_direction_cannot_be_taken_for_an_actors_look(self):
        p=single_shot._compile(sample_scene(),'甲乙丙在屋内等候。')
        s=p['shots'][0]
        s['directorCard']={'blocking':'甲看向左前的乙。丙站在窗下。'}
        a=s['actions'][0]
        a.update(attention=[dict(at=.15,pitch=10)],manualAttention=True)
        normalize_project_attention(p)
        self.assertEqual(a['attention'],[dict(at=.15,pitch=10)])
        del a['manualAttention']
        s['source']='甲故意不看乙，低头望着地面。'
        normalize_project_attention(p)
        self.assertEqual(a['attention'],[dict(at=.15,pitch=10)])
        s['source']='甲说：“乙看着丙。”三个人都在等。'
        s['directorCard']={'blocking':'镜头转向丙。'}
        normalize_project_attention(p)
        self.assertNotIn('attention',s['actions'][1])
        self.assertIn('左转为正、右转为负',ACTOR_AXES)

    def test_director_exceptions_and_locked_performance_are_preserved(self):
        p=single_shot._compile(sample_scene(),'三人等候。')
        s=p['shots'][0]
        a=s['actions'][0]
        original=[dict(at=.2,yaw=-25),dict(at=.58,yaw=52),dict(at=.77,release=True)]
        a['attention']=deepcopy(original)
        for source,blocking,locked in [
            ('三人等候。','甲先看向乙，随后刻意移开视线。',False),
            ('甲看向乙。','甲随即别过脸。',False),
            ('甲看向乙，随后望着窗外。','甲转脸直视乙。',False),
            ('甲看向乙。','甲看向乙。',True),
        ]:
            s.update(source=source,directorCard=dict(blocking=blocking),repairLocks=dict(acting=locked))
            with self.subTest(source=source,blocking=blocking,locked=locked):
                before=deepcopy(s)
                normalize_project_attention(p)
                self.assertEqual(a['attention'],original)
                self.assertEqual(before,s)
        s.update(repairLocks=dict(acting=False))
        normalize_project_attention(p)
        self.assertIn(dict(at=.2,target='r2'),a['attention'])

    def test_background_proxy_cannot_become_an_actor_in_a_confirmed_cast(self):
        outline=fixture(1)
        source=rehearsal_shot(outline['cards'][0])
        source['actions'].append(dict(source['actions'][0],actor='云层',action='走',x1=35))
        cloud=dict(name='云层',height=18,floating=True,lift=20,rule='画框上缘的远景云层占位，按锁定运动表横漂35米。')
        raw=dict(title='天台',roles=[dict(name='阿宁',height=1.7,floating=False,lift=0,rule=''),cloud],shots=[source])
        with self.assertRaisesRegex(ValueError,'云层.*环境占位.*pitch'):
            planner.compile_rehearsal(raw,outline,'云层漂移，阿宁仰望天空。','')
        # 绝不能用身高、浮空或看起来像“云”的名字来排除真正参演的角色或车辆。
        for role in [dict(cloud,name='云精灵'),dict(cloud,name='穿云号赛车'),dict(cloud,rule='与阿宁争辩的高空守护者')]:
            validate_environment_roles(dict(roles=[role]),outline,'')
        validate_environment_roles(raw,dict(cast=[dict(name='云层')]),'')
        validate_environment_roles(raw,{},'')
        validate_environment_roles(raw,outline,'','云层是一艘有意识的飞船。')
        source['dialogue']=[dict(speaker='云层',text='我也要参赛',pause=0)]
        validate_environment_roles(raw,outline,'云层：我也要参赛')

    def test_invalid_environment_proxy_reaches_model_retry(self):
        outline=fixture(1)
        actor=dict(name='阿宁',height=1.7,floating=False,lift=0,rule='')
        raw=dict(title='站台',roles=[actor],shots=[rehearsal_shot(outline['cards'][0])])
        prompts=[]
        def model(config,prompt,schema,images,timeout):
            item=deepcopy(raw)
            prompts.append(prompt)
            if len(prompts)==1:
                item['roles'].append(dict(actor,name='云层',rule='远景云层占位'))
            return json.dumps(item,ensure_ascii=False)
        with patch.object(planner.ai,'active',return_value=CONFIG), patch.object(planner.ai,'chat',side_effect=model):
            project=planner.split_ai(SOURCE,approved=outline)
        self.assertEqual(len(prompts),2)
        self.assertIn('环境占位',prompts[1])
        self.assertEqual([r['name'] for r in project['roles']],['阿宁'])

    def test_existing_body_types_and_old_fields(self):
        scene=sample_scene()
        scene['actors'][0]['profile']='汽车'
        scene['actors'][1]['floating']=True
        scene['actors'][2]['look0']=20
        rows=single_shot._compile(scene,'三位角色')['shots'][0]['actions']
        self.assertFalse(any(a.get('directedPerformance') for a in rows[:2]))
        self.assertNotIn('attention',rows[2])
        self.assertEqual(rows[2]['look'],[20,0])


if __name__=='__main__':unittest.main()
