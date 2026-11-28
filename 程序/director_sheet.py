"""可编辑的逐镜导演单。原文、导演选择和真实排演参数分别保存。"""
from actor_attention import DIRECTOR_NOTE
from itertools import groupby
from math import hypot,isfinite
import re
from directing import resolve_source,evidence_text
from episode_direction import VIEW_METHOD,check_card_rhythm,check_perspective_cards,check_shot_choices,group_budgets
from cinema_library import cinema_guidance
from script_structure import source_span, footage_text
from shot_contract import authored_lines,SCREEN_NOTE,check_screen,check_screen_scene,confirm_recorded_lines,screen_schema
from previs_rules import DIRECTION,plan_schema,validate_plan

FRAMES=['ECU','CU','MCU','MS','WS','EWS','OTS','POV','AERIAL','TWO_SHOT']
SCALES={'ECU':'特写','CU':'近景','MCU':'近景','MS':'中景','WS':'全景','EWS':'远景','TWO_SHOT':'中景'}
LENSES={'ECU':'细节','CU':'近景','MCU':'近景','MS':'近景','WS':'全景','EWS':'全景','OTS':'过肩','AERIAL':'俯拍','TWO_SHOT':'双人'}
NOTES=('source','purpose','knowledge','blocking','entry','cut','carry','alternative')
METHOD='''按人物目的、阻力与关系改变划节拍。区分角色已知、观众已知、待揭示事实；禁止借角色视点泄露其不可能看到或听到的事。以谁看谁、哪个前景挡住哪件事、谁从哪移到哪写走位。复杂转折比较同框观察与拆出细节/反应，给出选择的代价。动作时间取决于距离与速度，反应起点以可见刺激为准。选择拍法前对照前镜出口和下镜入口；运镜明确跟谁、何时停、揭露什么。'''

def sheet_schema(obj,seq,enum,S,N,*,with_screen=False):
    return obj(dict(cards=seq(obj(dict(beat=N,alsoCovers=seq(N),framing=enum(FRAMES),
        view=enum(['眼睛所见','依附人物','客观交代']),owner=S,seconds=N,previs=plan_schema(obj,seq,enum,S,N),
        **({'screen':screen_schema(obj,seq,S,N)} if with_screen else {}),**{k:S for k in NOTES})))))

def normalize_motion_names(plan,cast):
    if not plan:return
    cast=set(cast)
    for motion in plan.get('motions',[]):
        name=motion['object']
        if name in cast:continue
        # 「载有备用电池的摆渡车」可指向目录里精确同名的「备用电池摆渡车」。
        # 只展开这种明确的描述形式，保留同类车辆、未知物件和静态布景各自的名称。
        candidate=re.sub(r'^(?:载有|装有|装着|载着)(.+?)的(?=\S)',r'\1',name.strip(),count=1)
        if candidate in cast:motion['object']=candidate

def check_cards(cards,beats,script,cast,ids,quota=None,*,settings="",require_plan=False,require_screen=False,beat_sources=None):
    if not cards or quota and len(cards)!=quota:raise ValueError(f'导演单镜数不符，目标 {quota or "至少一镜"}')
    covered=set();previous=0
    for c in cards:
        indices=[c['beat'],*c['alsoCovers']]
        if any(type(i) not in (float,int) or int(i)!=i or i not in ids for i in indices):raise ValueError('镜头使用了范围外的节拍')
        if c['beat']<previous:raise ValueError('导演单节拍次序倒置')
        previous=c['beat'];covered.update(indices)
        if len({beats[int(i)-1]['scene'] for i in indices})!=1:raise ValueError('一个镜头不能跨实际场地')
        missing=[k for k in (*NOTES,'owner') if not isinstance(c.get(k),str) or not c[k].strip()]
        if missing:
            where=c.get('id') or f'节拍 {c["beat"]}'
            raise ValueError(f'{where} 的导演卡字段为空：{", ".join(missing)}。全场视角的 owner 填全场，开头和结尾也写入镜与切出依据。')
        c['source']=resolve_source(c['source'],script,f'导演卡 {c.get("id",len(covered))}')
        if not isfinite(c['seconds']) or not .25<=c['seconds']<=120:raise ValueError('镜长超出范围')
        if require_plan or 'previs' in c:
            validate_plan(c.get('previs'),c['seconds'],script,settings)
            normalize_motion_names(c['previs'],cast)
        if require_screen and 'screen' not in c:raise ValueError('每镜都需要一条画面要点与对白安排。')
        if 'screen' in c:
            origin=(beat_sources or {}).get(c['beat'])
            check_screen(c,script,settings,cast,scene_line=origin)
        if c['framing'] not in FRAMES or c['view'] not in ['眼睛所见','依附人物','客观交代']:raise ValueError('无效构图或观察视角')
        if (c['view']=='眼睛所见')!=(c['framing']=='POV'):raise ValueError('角色眼位和 POV 构图须一致')
        if c['view']=='眼睛所见' and c['owner'] not in cast:raise ValueError('眼位须属于已定义的角色')
    if covered!=set(ids):raise ValueError('导演单存在未覆盖的节拍')
    if require_screen:check_screen_scene(cards,script,cast)
    return cards

def preview_text(text,limit):
    value=' '.join(str(text or '').split())
    return value if len(value)<=limit else value[:limit-1]+'…'

def preview_cards(cards):
    # 初稿在整批通过后才正式编号；预览用同一顺序推得镜号，不改下一组收到的上下文。
    return [dict(id=c.get('id') or f'D{i:03d}',framing=c['framing'],purpose=preview_text(c['purpose'],120))
            for i,c in enumerate(cards,1)]

def build_cards(outline,script,settings,groups,ask,schema,progress=None,*,group_event=None):
    cards=[];ids=set(range(1,len(outline['beats'])+1));cast=[r['name'] for r in outline['cast']]
    direction=outline.get('directionPlan')
    budgets=group_budgets(outline,groups) if direction else []
    remaining=(direction or {}).get('perspectiveBeats',[])
    for i,(subset,count) in enumerate(groups,1):
        title=f'编制导演单 · 第 {i}/{len(groups)} 组 · 节拍 {subset[0]}–{subset[-1]}'
        if progress:progress(title)
        milestone=dict(phase='cards',text=title,group=i,groups=len(groups))
        if group_event:group_event(**milestone,completedCards=len(cards))
        scenes={outline['beats'][n-1]['scene'] for n in subset}
        fixtures=[row['name'] for row in outline.get('fixtures',[]) if row['scene'] in scenes]
        brief=dict(beats={n:outline['beats'][n-1] for n in subset},cast=cast,fixtures=fixtures,previous=cards[-2:],settings=settings)
        prompt=METHOD+DIRECTION+SCREEN_NOTE+'\n现在只做第一阶段导演拆镜。给以下节拍逐镜写导演卡。每张只用一条连续原文 source；purpose 写此镜观看目的，knowledge 写角色和观众的信息差，blocking 写站位与视线，entry 写入镜动作，cut 写看得见的切点，carry 写接往下一镜的状态，alternative 写备选及放弃原因（普通镜可写沿用的理由）。purpose 是导演的观看意图，不是新的剧情证据。可写“把注意力转向手表”，但原文只写看表时不能写成“确认了末班时间”；人物转向窗外不等于看见有人进站。任何解释如不能落实到可见原句，写“推测：”并留在导演判断，不写进原文、入镜动作或交接。framing 是构图类型；只有实际从人物眼睛看才选 POV。秒数参考台词或动作。每镜一个主 beat，alsoCovers 填其余覆盖序号。'
        prompt+=' 所有说明字段均写有效内容：客观交代的 owner 可以填全场；开场 entry 写第一帧看见什么；收尾 carry 写如何进入下一场或结束全片；无其他拍法的 alternative 写保留当前拍法的依据。 '+DIRECTOR_NOTE
        prompt+=' 运动表的 object 如果属于 cast，照抄目录中的名字以便拍摄和测速。'
        scene_text=footage_text(outline,script,subset)
        prompt+=cinema_guidance('cards',scene_text,settings)
        prompt+='\n在已有 blocking 和 cut 写出开始看到谁、哪一刻注意力转向哪里；关键镜的备选写在 alternative，说明换拍法会失去什么。'
        if any(word in scene_text for word in ('追车','赛车','发车格','车队追','车辆追逐')):
            prompt+='对竞速段，先选观众此刻追哪辆车。切入车手主观前交代前车在画框哪边、两车距离怎样变；切出用同一个轮、标线或路桩接动作。给高速镜写出镜长内的米数、近处静止参照从何处掠过。允许整段做一个有充分变化的长镜；没有新动作、对白或信息的等候与滑行要给出保留理由。'
        if count:prompt+=f'本组共 {count} 镜。一个简单动作可承接相邻节拍；把腾出的镜位留给需要换主体的对白、反应和动作。不要机械地一拍一镜。'
        planned=[row for row in remaining if row['beat'] in subset]
        remaining=[row for row in remaining if row not in planned]
        if direction:
            brief['wholeDirection']=direction
            brief['requiredViews']=planned
            brief['nextBeat']=outline['beats'][subset[-1]] if subset[-1]<len(outline['beats']) else None
            brief['budgetSeconds']=budgets[i-1]
            prompt+=' 先对照全片导演判断和本组时长。让观众第一次看到或听到的线索落在指定阶段，高潮镜保留到反应读清，跟速或短切都要落在可见变化上。写清固定或运镜在何时有动机。'
            prompt+=VIEW_METHOD+' requiredViews 是本组必须实现的实际镜头。反应特写选 CU 或 ECU、依附人物、owner 填反应者；细节特写选 ECU，owner 照抄；人物眼位选 POV、眼睛所见、owner 填观察者。写清听到哪句才切、看清哪个局部、下一镜如何接回。'
        brief['spokenSoFar']=[row for card in cards for row in card.get('screen',{}).get('lines',[])]
        brief['sceneSpeech']=[{'line':n,'text':line} for n,line in authored_lines(script,cast)
            if not outline.get('beatSources') or any(source_span(script,'@'+str(n))['sceneLine']==row.get('sceneLine')
                for row in outline['beatSources'] if row['beat'] in subset)]
        if i==len(groups):prompt+=' 最后一组留意尚未分到镜头的原文对白；整段不得遗漏台词。'
        sources={row['beat']:row.get('sceneLine') for row in outline.get('beatSources',[])}
        def verify(data):
            checked=check_cards(data['cards'],outline['beats'],script,cast,subset,count,settings=settings,require_plan=True,require_screen=True,beat_sources=sources)
            if direction:
                check_card_rhythm(checked,brief['budgetSeconds'])
                check_shot_choices(checked,outline,script)
                check_perspective_cards(checked,planned)
            check_screen_scene(cards+checked,script,cast,whole=i==len(groups))
            return {'cards':checked}
        data=ask(prompt+'\n剧本：'+evidence_text(script)+'\n节拍：'+str(brief),schema,verify,[])
        cards.extend(data['cards'])
        if group_event:
            group_event(**milestone,completedCards=len(cards),detail='本组镜头卡已通过校验',
                        previewCards=preview_cards(cards))
    for i,c in enumerate(cards,1):c['id']=f'D{i:03d}'
    check_cards(cards,outline['beats'],script,cast,ids,settings=settings,require_plan=True)
    return cards

def complete_legacy_cards(cards,script,settings,ask,schema):
    """旧工程仅在主动重拍时补运动表；保留已定镜号、机位选择和原文。"""
    missing=[c for c in cards if 'previs' not in c]
    for first in range(0,len(missing),8):
        block=missing[first:first+8]
        def validate(reply):
            items=reply['items']
            if [r['id'] for r in items]!=[c['id'] for c in block]:
                raise ValueError('补录镜号或镜数与原导演单不一致')
            for card,row in zip(block,items):
                validate_plan(row['previs'],card['seconds'],script,settings)
            return items
        prompt=DIRECTION+' 为即将重拍的旧导演卡补齐运动表和六项检查点，保留原有镜号、时长和拍法。'
        items=ask(prompt+'\n剧本：'+script+'\n设定：'+settings+'\n导演卡：'+str(block),schema,validate,[])
        for card,row in zip(block,items):card['previs']=row['previs']
    return bool(missing)

def shoot_groups(cards,beats):
    groups=[]
    for _,rows in groupby(cards,key=lambda c:beats[int(c['beat'])-1]['scene']):
        rows=list(rows)
        groups.extend(rows[i:i+8] for i in range(0,len(rows),8))
    return groups

def apply_cards(shots,cards):
    if [s.get('directorId') for s in shots]!=[c['id'] for c in cards]:raise ValueError('拍摄镜号与导演单错位，请按给定 id 原序逐镜实现')
    for s,c in zip(shots,cards):
        if 'dialogue' in s:confirm_recorded_lines(s,c)
        # 摄影、走位继续用第二阶段的米制参数，叙事选择来自已审核的导演单。
        if 'previs' in c:
            marked={row['object'] for row in c['previs']['motions'] if row['mode']=='特殊'}
            for action in s.get('actions',[]):
                rows=[m for m in c['previs']['motions'] if m['object']==action['actor']]
                if action['actor'] not in marked and all(k in action for k in ('x0','z0','x1','z1')):
                    # 两点间直线是实际路线的下界；弯路和折返不因端点距离短而误判。
                    minimum=hypot(action['x1']-action['x0'],action['z1']-action['z0'])
                    if minimum>.05 and not rows:
                        raise ValueError(f"{c['id']} 中 {action['actor']} 移动了 {minimum:.2f} 米，导演运动表遗漏该对象")
                    budget=sum(m['distanceM'] for m in rows)
                    if minimum>budget+max(.35,budget*.25):
                        raise ValueError(f"{c['id']} {action['actor']} 起止至少 {minimum:.2f} 米，超过导演预计的 {budget:.2f} 米，请重排起止位置")
                if action.get('teleport') or action.get('elastic'):
                    # 作品风格不能充当某个角色的物理特权；具体的新能力名称可由项目自行定义。
                    specific=[row for row in rows if row['mode']=='特殊' and not re.fullmatch(
                        r'(?:全片|本片|整体|采用|是|为|偏|风格为|三维|二维|3D|2D|可爱|夸张|卡通|动画|喜剧|科幻|奇幻|风格|表演|[ ，。])+',row['exceptionQuote'],re.I)]
                    if not specific:raise ValueError(f"{c['id']} 的 {action['actor']} 需要给瞬移或弹性写明具体动作或项目设定依据")
        s.update(beat=c['beat'],alsoCovers=c['alsoCovers'],source=c['source'],intent=c['purpose'],entry=c['entry'],exit=c['carry'],cut=c['cut'],seconds=c['seconds'],viewChoice=c['view'])
        s['perspective'].update(owner=c['owner'],view=c['view'])
        if c['framing'] in LENSES:s['lens']=LENSES[c['framing']]
        if c['framing'] in SCALES:s['scale']=SCALES[c['framing']]
        if screen:=c.get('screen'):
            s['viewSubject']=screen['subject']
            if screen['actor'] and s['viewChoice']!='眼睛所见':s['focus']=screen['actor']
        if intent:=c.get('cameraIntent'):
            s['viewSubject']=intent['target']
            if intent['mode']=='反应特写':
                if c['owner'] not in {a['actor'] for a in s['actions']}:
                    raise ValueError(f"{c['id']} 反应特写缺少目标演员「{c['owner']}」的站位。")
                s['focus']=c['owner']
                s['targetActor']=''
                s['scale']='特写'
        s['directorCard']=dict(c)

def review_cards(outline,script,ask,schema,read,progress=None,settings="",*,group_event=None,enforce_views=False,blocking=None):
    """逐镜稿写出后再查接缝。返修限于当前组，可同时看到组外前后镜。"""
    cards=outline['cards'];beats=outline['beats'];cast=[r['name'] for r in outline['cast']]
    notes=[];start=0
    with_screen=any('screen' in c for c in cards)
    groups=shoot_groups(cards,beats)
    views=outline.get('directionPlan',{}).get('perspectiveBeats',[]) if enforce_views else []
    for i,block in enumerate(groups,1):
        title=f"开拍前复核 · 第 {i}/{len(groups)} 组 · {block[0]['id']}–{block[-1]['id']}"
        if progress:progress(title)
        milestone=dict(phase='review',text=title,group=i,groups=len(groups))
        if group_event:group_event(**milestone,reviewedCards=start)
        end=start+len(block);ids={c['id'] for c in block}
        context=dict(settings=settings,before=cards[start-1] if start else None,cards=cards[start:end],
                     after=cards[end] if end<len(cards) else None)
        must_fix=[row for row in blocking or [] if row['shot'] in ids]
        if blocking and not must_fix:
            start=end
            continue
        if must_fix:context['mustFix']=must_fix
        if 'directionPlan' in outline:context['wholeDirection']=outline['directionPlan']
        if views:context['requiredViews']=[row for row in views if any(row['beat'] in (c['beat'],*c['alsoCovers']) for c in block)]
        def verify(result):
            edits=result['edits']
            if not set(e['id'] for e in edits)<=ids or len(set(e['id'] for e in edits))!=len(edits):
                raise ValueError('返修必须使用本组现有导演镜号，每镜最多一次')
            if not all(str(result[k]).strip() for k in ('knowledge','space','cut')):raise ValueError('三项复核均需写出依据')
            replacements={e['id']:e for e in edits}
            revised=[replacements.get(c['id'],c) for c in block]
            covered={n for c in block for n in [c['beat'],*c['alsoCovers']]}
            check_cards(revised,beats,script,cast,covered,len(block),settings=settings,require_plan=True,require_screen=with_screen)
            if must_fix and not {row['shot'] for row in must_fix}<=replacements.keys():
                raise ValueError('本轮须回写总审退回的镜号。')
            if with_screen:check_screen_scene(cards[:start]+revised+cards[end:],script,cast,whole=True)
            # 局部复核可能拆开同一节拍，使用原组已分配的时长，不重复计算整个节拍预算。
            if 'directionPlan' in outline:
                check_shot_choices(revised,outline,script)
                prior=sum(c['seconds'] for c in block)
                length=sum(c['seconds'] for c in revised)
                if abs(length-prior)>max(1,prior*.15):
                    raise ValueError('逐镜复核明显改变了本组时长，请保留原组节奏预算。')
            check_perspective_cards(cards[:start]+revised+cards[end:],views)
            return dict(cards=revised,checks={k:result[k] for k in ('knowledge','space','cut')},changed=list(replacements))
        view_note=VIEW_METHOD+'保持 requiredViews 的拍摄目标和指定视点。发现大景别盖过关键反应，返修到观众可读的具体部位。' if views else ''
        covered={b for c in block for b in [c['beat'],*c['alsoCovers']]}
        method=cinema_guidance('review',footage_text(outline,script,covered),settings)
        result=ask(method+'\n'+DIRECTION+DIRECTOR_NOTE+view_note+(SCREEN_NOTE if with_screen else '')+'审查实际逐镜导演单。knowledge 写角色何时得知事实、观众何时看见。space 核对站位、朝向、遮挡及运动方向。追车戏请核对入主观前后的前车方位、两车距离和近景参照，写清弯中可感知的速度变化。cut 核对每个切点能否从上镜的动作或声音找到下镜的对象，以及是否连续几秒都在重复已知信息。引用镜号和可观察证据，任何未由原文交代的剧情信息都不准写成既定事实。若信息提前泄漏或接点不成立，在 edits 只返回需要更改的完整卡，可填空数组。保持镜数、原文和整体顺序，组外镜头仅供参照。mustFix 有内容时改对应卡及同组需要接续的镜头，写清要读到的画面、持续时间和如何在声音中接起来。\n'+evidence_text(script)+'\n'+read(context),schema,verify,[])
        cards[start:end]=result['cards'];notes.append(dict(first=block[0]['id'],last=block[-1]['id'],**result['checks'],changed=result['changed']))
        start=end
        if group_event:
            revised_preview={'previewCards':preview_cards(cards)} if result['changed'] else {}
            group_event(**milestone,reviewedCards=end,detail='本组镜头的视点、走位与剪点已通过复核',
                        **revised_preview)
    check_cards(cards,beats,script,cast,range(1,len(beats)+1),settings=settings,require_plan=True)
    check_perspective_cards(cards,views,attach=True)
    return notes
