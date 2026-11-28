"""真实排演编译器配合可控模型，检查慢组拆小、跨组落幅、断点和最终校验。"""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import json,sys,unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import planner

SOURCE='阿宁抬头看灯。'
EMOTION=dict(owner='阿宁',before='等待',after='释然',trigger='灯亮',view='依附人物',why='等灯亮',release='抬头')
CONFIG=dict(provider='compatible',model='fixture',baseUrl='http://local.invalid',apiKey='')

def fixture(count=4):
    beat=dict(scene='站台',source=SOURCE,change='灯亮',targetSeconds=3*count,timeReason='等待回应',
              evidence='灯亮',decision='抬头',handoff='看向灯',tempo='平稳',reason='等待',emotion=EMOTION)
    cards=[dict(id=f'D{i+1:03d}',beat=1,alsoCovers=[],framing='MS',view='依附人物',owner='阿宁',seconds=3,
                **{k:SOURCE for k in planner.NOTES},
                previs=dict(checks={k:'镜头内可见' for k in planner.DIMENSIONS},motions=[])) for i in range(count)]
    return dict(beats=[beat],cards=cards,cast=[dict(name='阿宁',profile='人',colorName='湖蓝')],fixtures=[])

def shot(card):
    key=card['id']
    camera=dict(eye=dict(x=0,y=1.6,z=3),aim=dict(x=0,y=1.2,z=0),fov=45)
    action=dict(actor='阿宁',action='停留',poseCues=[],teleport=None,elastic=None,scale0=1,scale1=1)
    for k in ('x0','z0','x1','z1','yaw0','yaw1','jumpHeight','ground0','ground1','look0','look1','pitch0','pitch1','lean0','lean1','bank0','bank1'):
        action[k]=0
    return dict(scene='站台',source=SOURCE,title=key,focus='阿宁',seconds=3,move='固定',lens='全景',intent='看见灯',
                entry='抬头',exit='定睛',startCamera=camera,endCamera=camera,directorId=key,perspective=dict(EMOTION),
                rhythm=dict(phase='等待',signal='目光'+key,carry='灯'),beat=1,alsoCovers=[],viewChoice='依附人物',
                viewSubject='灯',targetActor='',scale='中景',angle='平视',cut='定睛',performance='等候',
                support='平稳',settleSeconds=.3,event=[],dialogue=[],reactionDelay=0,prop=None,actions=[action])

def cards_in(prompt):
    text=prompt.rsplit('本批导演单：',1)[-1] if '本批导演单：' in prompt else prompt.rsplit('导演单：',1)[1]
    return json.JSONDecoder().raw_decode(text)[0]

class BoundedRehearsalTests(unittest.TestCase):
    def test_descriptions_of_moving_objects_use_the_same_directory_name(self):
        names=['备用电池摆渡车','物资摆渡车']
        labels=['载有备用电池的摆渡车','物资摆渡车','载有工具的摆渡车','装电池的箱车']
        plan={'motions':[{'object':label} for label in labels]}
        planner.normalize_motion_names(plan,names)
        self.assertEqual([r['object'] for r in plan['motions']],[names[0],*labels[1:]])

    def test_lighting_event_can_follow_a_moving_character(self):
        outline=fixture(1)
        outline['fixtures']=[dict(scene='站台',name='阿宁底座',kind='其他',source=SOURCE,
                                  x=0,z=0,yaw=0,sizeMeters=[])]
        source=shot(outline['cards'][0])
        source['event']=[dict(kind='亮绿灯',target='阿宁',at=.25),dict(kind='熄灯',target='阿宁',at=.5)]
        raw=dict(title='移动信标',roles=[dict(name='阿宁',height=1.7,floating=False,lift=0,rule='')],shots=[source])
        project=planner.compile_rehearsal(raw,outline,SOURCE,'')
        self.assertEqual([r['name'] for r in project['roles'] if r.get('signal')],['阿宁'])
        self.assertEqual(project['shots'][0]['events'],source['event'])
        self.assertFalse(project['sets'][0]['blocks'][0].get('signal'))

    def test_omitted_pov_observer_requires_matching_neighboring_cuts(self):
        outline=fixture(3)
        cards=outline['cards']
        cards[1].update(framing='POV',view='眼睛所见')
        def raw():
            shots=[shot(c) for c in cards]
            shots[1]['actions']=[dict(shots[1]['actions'][0],actor='灯')]
            return dict(title='看到灯',shots=shots,roles=[dict(name=name,height=1.7,floating=False,lift=0,rule='') for name in ('阿宁','灯')])
        project=planner.compile_rehearsal(raw(),outline,SOURCE,'')
        self.assertEqual(project['shots'][1]['viewRig']['actor'],project['roles'][0]['id'])
        broken=raw()
        broken['shots'][2]['actions'][0]['yaw0']=20
        with self.assertRaisesRegex(ValueError,'D002 主观镜缺少「阿宁」的眼位'):
            planner.compile_rehearsal(broken,outline,SOURCE,'')

    def test_timeout_keeps_valid_child_and_rechecks_full_parent(self):
        directory=TemporaryDirectory();self.addCleanup(directory.cleanup)
        events=[];calls=[];broken=True
        def chat(config,prompt,schema,images,timeout):
            nonlocal broken
            group=cards_in(prompt);keys=[c['id'] for c in group];calls.append(keys)
            if len(group)==4:raise TimeoutError('等待模型')
            shots=[shot(c) for c in group]
            if keys==['D003','D004']:
                self.assertIn('"directorId": "D002"',prompt.split('上一批最后两镜：')[1].split('本批导演单：')[0])
                if broken:return '{}'
            return json.dumps(dict(title='等灯',shots=shots,roles=[dict(name='阿宁',height=1.7,floating=False,lift=0,rule='')]),ensure_ascii=False)
        def run():
            return planner.split_ai(SOURCE,approved=fixture(),checkpoint=directory.name,progress_event=events.append)
        with patch.object(planner.ai,'active',return_value=CONFIG),patch.object(planner.ai,'chat',side_effect=chat):
            with self.assertRaisesRegex(planner.InvalidModelOutput,'小段 2/2 D003–D004'):run()
            self.assertEqual(list(map(len,calls)),[4,2,2,2,2])
            self.assertTrue(any('小段 2/2 D003–D004' in e['detail'] and '上一稿未通过校验（' in e['detail'] for e in events))
            calls.clear();events.clear()
            broken=False
            result=run()
        self.assertEqual(calls,[['D003','D004']])
        self.assertTrue(any('小段 1/2 D001–D002' in e['detail'] and '已读取' in e['detail'] for e in events))
        self.assertEqual([s['directorCard']['id'] for s in result['shots']],['D001','D002','D003','D004'])
        self.assertEqual(list(Path(directory.name).iterdir()),[])

    def test_parent_failure_and_non_retryable_errors_never_pass(self):
        def chat(config,prompt,schema,images,timeout):
            cards=cards_in(prompt)
            if len(cards)==4:return '{}'
            parts=[shot(c) for c in cards]
            # D002 和 D003 的剪点完全复制。各自所在小段合法，合并时必须拒绝。
            for s in parts:
                if s['directorId'] in ('D002','D003'):s['rhythm']['signal']='重复触发'
            return json.dumps(dict(title='等灯',roles=[dict(name='阿宁',height=1.7,floating=False,lift=0,rule='')],shots=parts))
        with TemporaryDirectory() as folder,patch.object(planner.ai,'active',return_value=CONFIG):
            with patch.object(planner.ai,'chat',side_effect=chat) as model:
                with self.assertRaisesRegex(ValueError,'连续两镜复制'):planner.split_ai(SOURCE,approved=fixture(),checkpoint=folder)
                self.assertEqual(model.call_count,5)
        with TemporaryDirectory() as folder,patch.object(planner.ai,'active',return_value=CONFIG),                 patch.object(planner.ai,'chat',side_effect=RuntimeError('密钥无效')) as model:
            with self.assertRaisesRegex(RuntimeError,'密钥无效'):planner.split_ai(SOURCE,approved=fixture(),checkpoint=folder)
            self.assertEqual(model.call_count,1)

    def test_compact_and_legacy_build_the_same_project(self):
        cards=fixture()['cards']
        full=[shot(c) for c in cards]
        compact=[{k:v for k,v in sh.items() if k not in planner.CARD_OWNED_FIELDS} for sh in full]
        self.assertEqual(sum(map(len,full))-sum(map(len,compact)),40)
        frames=[]
        previous=[dict(sh,scene='站台') for sh in compact]
        for rows in (full,compact,previous):
            def chat(config,prompt,schema,images,timeout):
                self.assertEqual(schema,planner.REHEARSAL_SCHEMA)
                self.assertIn('按 directorId 填回',prompt)
                self.assertFalse(set(schema['properties']['shots']['items']['required']) & planner.CARD_OWNED_FIELDS)
                return json.dumps(dict(title='等灯',shots=rows,roles=[dict(name='阿宁',height=1.7,floating=False,lift=0,rule='')]))
            with patch.object(planner.ai,'active',return_value=CONFIG),patch.object(planner.ai,'chat',side_effect=chat) as model:
                frames.append(planner.split_ai(SOURCE,approved=fixture()))
                self.assertEqual(model.call_count,1)
        self.assertEqual(frames[0],frames[1])
        self.assertEqual(frames[1],frames[2])
        required=set(planner.SHOT['properties'])-set(planner.REHEARSAL_SHOT['properties'])
        self.assertEqual(required,{'scene','beat','alsoCovers','source','intent','entry','exit','cut','seconds','viewChoice'})
        for missing in ('startCamera','endCamera','actions','perspective','performance','dialogue','directorId'):
            for sh in (full[0],compact[0]):
                reply=dict(title='等灯',roles=[],shots=[{k:v for k,v in sh.items() if k!=missing}])
                with self.subTest(field=missing,legacy='source' in sh),self.assertRaises(ValueError):
                    planner.validate_rehearsal_reply(reply)

    def test_both_batches_use_the_exact_location_locked_to_each_card(self):
        outline=fixture(2)
        outline['beats']=[dict(outline['beats'][0],scene=place) for place in ('第1场　站台','第2场　装卸区')]
        outline['cards'][1]['beat']=2
        def chat(config,prompt,schema,images,timeout):
            cards=cards_in(prompt)
            # 旧回答里普通空格和全角空格混用。新版回答完全不用重打场名。
            shots=[dict(shot(card),scene='第1场 站台') if card['beat']==1 else shot(card) for card in cards]
            if cards[0]['beat']==2:
                shots=[{k:v for k,v in row.items() if k not in planner.CARD_OWNED_FIELDS} for row in shots]
            return json.dumps(dict(title='交接',roles=[dict(name='阿宁',height=1.7,floating=False,lift=0,rule='')],shots=shots))
        with patch.object(planner.ai,'active',return_value=CONFIG),patch.object(planner.ai,'chat',side_effect=chat) as model:
            project=planner.split_ai(SOURCE,approved=outline)
            self.assertEqual(model.call_count,2)
        self.assertEqual([s['name'] for s in project['sets']],['第1场　站台','第2场　装卸区'])
        self.assertEqual([s['scene'] for s in project['shots']],['set1','set2'])

    def test_retry_prompt_uses_only_the_last_reply_and_masks_cause(self):
        events=[];prompts=[]
        def chat(config,prompt,schema,images,timeout):
            prompts.append(prompt)
            return json.dumps(dict(value=['first','second','third'][len(prompts)-1]))
        def check(value):
            if value['value']!='third':raise ValueError('D004 机位缺少注视点 '+CONFIG2['apiKey'])
            return value
        CONFIG2=dict(CONFIG,apiKey='sk-private-key')
        with patch.object(planner.ai,'chat',side_effect=chat):
            result=planner.ask_codex('检查机位',planner.obj(dict(value=planner.S)),check,connection=CONFIG2,progress_event=events.append)
        self.assertEqual(result,{'value':'third'})
        self.assertNotIn('first',prompts[2]);self.assertIn('second',prompts[2])
        self.assertNotIn(CONFIG2['apiKey'],str(events))
        self.assertTrue(any(e['state']=='waiting' and 'D004 机位缺少注视点' in e['detail'] for e in events))

if __name__=='__main__':unittest.main()
