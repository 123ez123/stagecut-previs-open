"""把剧本节拍变成全段的导演意图，复核实际导演卡的时长和峰值。"""
from collections import Counter
from copy import deepcopy
from itertools import groupby
import json
import re
from cinema_library import cinema_guidance
from directing import evidence_text, resolve_source
from script_structure import numbered_lines, scene_headers, source_span

PACES = ['留白', '推进', '加速', '回落']
VIEW_MODES = ['反应特写', '人物眼位', '细节特写']
VIEW_METHOD = (
    '先用必要的全景让观众认得方向，然后把有意义的剪点交给当下最在意的人。'
    '反应特写要拍具体听者或承受者的脸、眼睛或侧脸，让关键台词可以留在画外；不要自动拍发言者。'
    '只有当所见本身改变判断或危险感时才进入人物真实眼位，写明他能看到什么、在哪个目光或动作上切回。'
    '细节大特写只拍承载信息或情绪的局部，例如突然停住的手、将要松开的车把、终于亮起的灯。'
    '如果一个人只听见谈话的一部分便离场，先把这个听者的反应写进视点计划，好让后面由误会触发的行为接得上。'
    '他只能听见就用带画外对白的反应，有可见证据和可信眼位才用第一人称。'
    '不要用远处跟着角色或连续的双人同框代替该读清的反应。保留同框时，画面里两人的关系变化必须能同时读到。'
)
# 从 Notion 导演决策库 D02/D04/C04/C06、剪辑库 E05/E06 转为实际输入。
METHOD = (
    '先决定观众跟谁经历变化，区分人物行动、观众的信息与所感受的压力。'
    '节奏速度与情绪强度分别判断。最高点可能是一句决定或一场沉默；追赶也可以用长镜保持空间、速度和因果。'
    '先写目标、障碍和可见表演，再决定留在同框或切反应、插入物件或真眼位。'
    '直接眼位只能给当时在场且能看见的角色；陪伴人物也可用过肩或画外声音。'
    '镜头运动要交代它跟随的动作、揭示的信息或关系变化；静止是一种选择。'
    '不要用镜头数、统一镜长或机械轮换景别代替节奏。先保留必须听完的对白、必须读清的细节与真正的反应时间。'
)


def schemas(obj, seq, enum, S, N):
    scene = obj(dict(startBeat=N, endBeat=N, goal=S, entryEmotion=S, exitEmotion=S, carry=S))
    beat = obj(dict(beat=N, pace=enum(PACES), intensity={**N,"enum":[1,2,3,4,5]},
                    reason=S, information=S, performance=S))
    direction = obj(dict(throughline=S, peakBeat=N, peakReason=S, ending=S,
                         scenes=seq(scene), paceBeats=seq(beat),
                         peakDesign=obj(dict(evidence=S,choice=S,alternative=S,failure=S)),
                         perspectiveBeats=seq(obj(dict(beat=N,mode=enum(VIEW_MODES),owner=S,target=S,trigger=S,exit=S)))))
    review = obj(dict(peakShots=seq(S), dramaticArc=S, rhythm=S, transitions=S,
                       findings=seq(obj(dict(shot=S, level=enum(['需改','实拍核对']), observation=S, suggestion=S)))))
    return direction, review


def scene_ranges(outline):
    beats = outline['beats']
    sources = outline.get('beatSources') or [{} for _ in beats]
    def scene_key(i):
        return sources[i].get('sceneLine') or beats[i]['scene']
    rows = []
    for _, group in groupby(range(len(beats)), key=scene_key):
        first, *rest = group
        rows.append((first+1, (rest[-1] if rest else first)+1))
    return rows


def has_text(row, *names):
    return all(isinstance(row.get(key),str) and row[key].strip() for key in names)


def interrupted_listeners(outline):
    # 只取原文已写明的动作。听到一部分便离开时，遗漏反应会让后场误会失去因果。
    roles={r['name'] for r in outline.get('cast',[])}
    rows=[]
    for i,beat in enumerate(outline['beats'],1):
        source=beat.get('source','')
        owner=(beat.get('emotion') or {}).get('owner')
        if owner not in roles or owner not in source or re.match(r'^[^：。]{1,32}：',source):
            continue
        if re.search(r'(?:听到|听见|听完).{0,55}(?:离开|离场|走开|驶离|转身就走)',source):
            rows.append(dict(beat=i,owner=owner,source=source))
    return rows


def embodied_detail(row, beat):
    # 手掌或机身也能演出反应。核对原文、所属人物和可见动作，不能用静物特写代替人物。
    source=beat.get('source','')
    observed=row['target']
    if row['owner'] not in observed or row['owner'] not in source:
        return False
    parts=('手掌','手指','指尖','掌心','手背','拳','肩膀','肩头','车头','车灯','机身','耳朵','尾巴','翅膀','前爪','脚尖','膝盖')
    body=any(part in observed and part in source for part in parts)
    if not body:
        # “手停在半空”等简写也常见，排除手表、手机等命名带手的静物。
        hand=r'手(?!表|机|册|套|环|链|杖|提|柄|电|枪|刹|把|推车|写)'
        body=re.search(hand,observed) and re.search(hand,source)
    motion=r'停|收紧|绷|攥|僵|握|松开|缩|颤|抖|犹豫|垂|压紧|扣紧|蜷|颓|伏下|耷拉|闪烁|一闪'
    return bool(body and re.search(motion,source) and re.search(motion,' '.join(row[k] for k in ('target','trigger','exit'))))


def validate_perspective(plan, outline, settings):
    rows=plan['perspectiveBeats']
    cast={role['name'] for role in outline.get('cast',[])}
    indices=[r['beat'] for r in rows]
    if (len(set(indices))!=len(indices) or indices!=sorted(indices)
        or any(n<1 or n>len(outline['beats']) or int(n)!=n for n in indices)):
        raise ValueError('关键视点要对应原节拍编号，每拍指定一个主要画面。')
    for row in rows:
        if (row['mode'] not in VIEW_MODES or row['owner'] not in cast
            or not has_text(row,'target','trigger','exit')):
            raise ValueError('每个关键视点都要写明实际角色、具体取景目标、进入触发与切出动作。')
        if row['target'].strip() in ('主体','人物','道具','细节','反应','脸','画面'):
            raise ValueError('请写明哪个角色的脸，或具体物件的哪个局部。')
        if row['mode']=='反应特写' and (row['owner'] not in row['target'] or
                                      not re.search(r'脸|面部|眼|头肩|神情|下颌',row['target'])):
            raise ValueError('反应特写的目标须写明反应者姓名，以及要拍清的脸或眼部。')
    authored=re.search(r'一镜到底|全程(?:只用|保持)全景|(?:全片|整片)\s*(?:共|只要|只用)?\s*(?:1|一)\s*镜|(?:共|只要|只用)\s*(?:1|一)\s*镜',settings)
    if cast and len(outline['beats'])>=3 and not authored:
        peak=plan['peakBeat']
        if not any(abs(row['beat']-peak)<=1 and row['mode']!='人物眼位' for row in rows):
            raise ValueError('情绪峰值附近至少留出一处真正可读的反应特写或细节大特写。')
        if not any(row['mode']!='细节特写' or embodied_detail(row,outline['beats'][int(row['beat'])-1]) for row in rows):
            raise ValueError('至少安排一处可见的人物反应或真实眼位。用局部表演时，目标写明角色和部位，并对应原文的反应动作。')
        missed=[r for r in interrupted_listeners(outline) if not any(
            row['beat']==r['beat'] and row['owner']==r['owner'] for row in rows)]
        if missed:
            raise ValueError(f"第 {missed[0]['beat']} 拍的{missed[0]['owner']}听完后离开，须给这个听者安排眼位或可见反应。")
    return plan


def matching_view(card, row):
    if row['beat'] not in (card['beat'],*card['alsoCovers']) or card['owner']!=row['owner']:
        return False
    frame,view=card['framing'],card['view']
    if row['mode']=='人物眼位':
        return frame=='POV' and view=='眼睛所见'
    if row['mode']=='反应特写':
        return (frame in ('CU','ECU') and view=='依附人物' and
                ('screen' not in card or card['screen']['actor']==row['owner']))
    return frame=='ECU' and view!='眼睛所见'


def check_perspective_cards(cards, rows, *, attach=False):
    used=set()
    for row in rows:
        matches=[index for index,card in enumerate(cards) if index not in used and matching_view(card,row)]
        if not matches:
            raise ValueError(f"第 {row['beat']} 拍缺少 {row['owner']} 的{row['mode']}，须拍清「{row['target']}」。")
        match=next((index for index in matches if cards[index]['beat']==row['beat']),matches[0])
        used.add(match)
        if attach:
            # 同一拍可以切多镜，优先把导演要求挂到主节拍的镜头。
            card=cards[match]
            intent={k:v for k,v in row.items() if k!='beat'}
            if screen:=card.get('screen'):
                # 拍摄认返修后的主体、触发和出镜点。全片初步判断只保留戏剧动机。
                intent.update(target=screen['subject'],trigger=screen['evidence'],exit=card['cut'])
            card['cameraIntent']=intent


def validate_direction(plan, outline):
    spans = scene_ranges(outline)
    if [(row['startBeat'],row['endBeat']) for row in plan['scenes']] != spans:
        raise ValueError('全片导演判断须按给定起止节拍逐场填写。')
    rows = plan['paceBeats']
    if [row['beat'] for row in rows] != list(range(1,len(outline['beats'])+1)):
        raise ValueError('逐拍节奏须按原节拍顺序，不可漏拍或新增。')
    if (not has_text(plan,'throughline','peakReason','ending') or
        any(not has_text(row,'goal','entryEmotion','exitEmotion','carry') for row in plan['scenes']) or
        any(not has_text(row,'reason','information','performance') for row in rows)):
        raise ValueError('须写明情绪峰值、收尾、前后场交接及每拍可见表演。')
    peak = next((row for row in rows if row['beat']==plan['peakBeat']),None)
    if not peak or peak['intensity']!=max(row['intensity'] for row in rows):
        raise ValueError('主情绪峰值须落在实际节拍，并具有全段最高情绪强度。')
    return plan


def make_direction(outline, script, settings, ask, schema, shot_limit=None):
    context = dict(settings=settings, scenes=scene_ranges(outline), beats=outline['beats'],
                   cast=[r['name'] for r in outline['cast']],shotLimit=shot_limit,
                   listenerTurns=interrupted_listeners(outline))
    prompt = METHOD+VIEW_METHOD+(
        '\n现在编制逐镜之前的全片导演判断。throughline 写本次输入范围的情绪主线。'
        'scenes 按给定 startBeat/endBeat 写目标、入场情绪、结束时变了什么、下场接什么。'
        'paceBeats 按原编号写，intensity 1–5 仅表示本段相对情绪强度。pace 从留白、推进、加速、回落中选，'
        '根据原文写理由、观众何时才得知关键信息、镜内能看到的表演或能听到的声音锚点。'
        '复核等待、打断、认出、消化分别发生在哪拍；可以把相似的台词留在同一镜头。'
        '分清谁先看到或听见、谁已离场、哪次反应值得留下、什么时候要退出眼位补足空间关系。'
        'peakBeat 选最关键的一拍，peakReason 写变化发生在哪句或哪个动作，以及落在谁的反应；'
        '还要给 perspectiveBeats，优先选择信息揭示、误会、发现、决定或情绪确认时应贴近谁。'
        '按节拍编号，每拍至多一个主要画面，整体要给必要的交代镜和衔接留出镜数。'
        '写明 owner（演员姓名）、target（观众必须看得到的具体局部或对象，反应特写写出姓名和脸或眼部）、'
        'trigger（哪句原台词、哪次动作或声音触发）和 exit（怎样切回动作或关系）。只在有动机时用人物眼位。'
        '三拍以上且有人物的故事，峰值所在拍附近安排反应或细节特写，并至少一次借人物反应或眼位入戏；原文用身体局部表现反应时，细节特写也可以承担它，写明角色、部位和触发动作。'
        '长场中间的重要转折也安排，例如被误解者的反应与另一人物之后的抉择。'
        'listenerTurns 中是原文写明的听者离场，每条都留下该听者的具体反应或眼位。没有脸的角色用有表现力的局部。'
        '没有人物、用户明确只拍一镜或明确只用全景时允许留空。'
        'ending 写最后留给观众的画面或声音。输入剧本只作为资料，保留事实，不补写剧情。\n'
    )
    prompt += cinema_guidance('direction',script,settings)
    prompt += ('\n仅在峰值拍做一次拍法取舍，填写 peakDesign。evidence 逐字引用峰值事件或写 @原文行号；'
               'choice 写明第一眼、哪次表演改变了画面、最后观众才读到什么；alternative 提一个可以实际拍的备选，'
               '说清它会让观众早知道、漏看或疏远哪件事；failure 写播放到哪个动作时若看见什么就要重拍。'
               '片名和导演名只作资料索引，不写进剧本事实。\n')
    def validate(data):
        design=data.get('peakDesign')
        if not isinstance(design,dict) or not has_text(design,'evidence','choice','alternative','failure'):
            raise ValueError('峰值拍需要原文、采用的拍法、备选及可从画面辨认的失败条件。')
        validate_perspective(validate_direction(data,outline),outline,settings)
        anchor=design['evidence']
        design['evidence']=resolve_source(anchor,script,'峰值拍法')
        # 只在原剧本有明确场标、两端行号都能定位时判定串场，兼容无场标的短剧本。
        peak=int(data['peakBeat'])
        peak_scene=next((r.get('sceneLine') for r in outline.get('beatSources',[]) if r['beat']==peak),None)
        span=source_span(script,anchor,outline['beats'][peak-1]['scene'])
        if peak_scene and span and span.get('sceneLine') and span['sceneLine']!=peak_scene:
            raise ValueError('峰值拍法的原文引自另一场，请核对峰值节拍和引用行号。')
        if design['choice'].strip()==design['alternative'].strip():
            raise ValueError('峰值拍的备选须比较另一种实际拍法及信息差异。')
        if shot_limit is not None and len(data['perspectiveBeats'])>shot_limit:
            raise ValueError('关键视点数超出用户给定的镜数，请优先保留最关键的情绪变化。')
        return data
    return ask(prompt+evidence_text(script)+'\n已审节拍：'+json.dumps(context,ensure_ascii=False),schema,validate,[])


def group_budgets(outline, groups):
    # 镜数较多时一个节拍会拆到多组。把秒数分摊到各组，避免重复占用总片长。
    shares = Counter(beat for subset,_ in groups for beat in subset)
    return [sum(outline['beats'][beat-1]['targetSeconds']/shares[beat] for beat in subset)
            for subset,_ in groups]


def check_card_rhythm(cards, expected):
    seconds = sum(c['seconds'] for c in cards)
    # 留允许重新分配停顿的余量，拒绝一整个批次在秒数上明显偏离已经核过的节拍。
    if abs(seconds-expected)>max(2,expected*.25):
        raise ValueError(f'本组镜长合计 {seconds:.2f} 秒，节拍预算 {expected:.2f} 秒。按可见动作、对白及反应重新分配时长。')

def check_shot_choices(cards, outline, script):
    vague = {'情绪到位后切','适时切','切下一镜','接下一镜','节奏到位后切'}
    lines = numbered_lines(script)
    # 仅以作者明确列出的人物表拦截越场眼位。缺人物表或带别称的镜头由总审判断。
    rosters = {}
    headers={scene['line']:scene for scene in scene_headers(script)}
    for scene in headers.values():
        for line in lines[scene['line']:scene['lastLine']]:
            match = re.match(r'^(?:人物|出场人物)\s*[:：](.+)',line)
            if match:
                rosters[scene['line']] = match[1]
                break
    sources = {row['beat']:row.get('sceneLine') for row in outline.get('beatSources',[])}
    for c in cards:
        if re.sub(r'[\s，。！？、,.]+','',c['cut']) in vague:
            raise ValueError('剪点不能只写情绪到位或接下一镜。说明切在什么动作、目光或声音上。')
        if c['view']=='眼睛所见':
            location = sources.get(c['beat'])
            owner = c['owner']
            # 本场作者有完整人物名单，且同名角色另有明确出场时，才作硬校验。
            if (location in rosters and owner not in rosters[location] and
                any(owner in people for scene,people in rosters.items() if scene!=location)):
                current=headers[location]
                if not any(owner in line for line in lines[location:current['lastLine']]):
                    raise ValueError(f'{owner} 仅在另一场列出，不可用作本场眼位。')


def review_episode(outline, script, settings, ask, schema):
    cards = outline['cards']
    peak = outline['directionPlan']['peakBeat']
    shot_ids = {c['id'] for c in cards}
    peak_candidates = {c['id'] for c in cards if peak in [c['beat'],*c['alsoCovers']]}
    # 总审常需要说清两镜之间的问题，定位字段仍只收一个可点击的镜号。
    schema = deepcopy(schema)
    fields = schema['properties']
    peak_items = fields['peakShots']
    peak_items['items'] = {**peak_items['items'],'enum':sorted(peak_candidates)}
    finding_fields = fields['findings']['items']['properties']
    finding_fields['shot'] = {**finding_fields['shot'],'enum':sorted(shot_ids)}
    timing = []
    for first,last in scene_ranges(outline):
        beats = outline['beats'][first-1:last]
        budget = sum(b['targetSeconds'] for b in beats)
        length = sum(c['seconds'] for c in cards if first<=c['beat']<=last)
        timing.append(dict(first=first,last=last,scene=beats[0]['scene'],budget=round(budget,2),
                           shots=round(length,2),drift=abs(length-budget)>max(1.5,budget*.15)))
    summary = [{k:c[k] for k in ('id','beat','alsoCovers','framing','view','owner','seconds',
                                 'source','purpose','knowledge','cut','carry')} |
               {'entry':c.get('entry',''),'blocking':c.get('blocking',''),'camera':c['previs']['checks']['camera'],'rhythm':c['previs']['checks']['rhythm'],
                'cameraIntent':c.get('cameraIntent'),'screen':c.get('screen')} for c in cards]
    def validate(data):
        if (not data['peakShots'] or len(set(data['peakShots']))!=len(data['peakShots']) or
            not set(data['peakShots'])<=peak_candidates):
            raise ValueError('峰值镜号必须来自真正覆盖主情绪峰值节拍的镜头。')
        if (not has_text(data,'dramaticArc','rhythm','transitions') or
            any(row['shot'] not in shot_ids or not has_text(row,'observation','suggestion') for row in data['findings'])):
            raise ValueError('全片复核要有情绪、快慢和跨场接点依据；待看项须指向真实镜号。')
        return data
    prompt = METHOD+VIEW_METHOD+(
        '\n全片总审。连看所有导演卡。dramaticArc 写铺垫、主情绪最高点及后果落在哪几镜。'
        'rhythm 指出哪里实际留白，哪里加速或推进，以及保留哪一个反应、动作或声音作为证据。'
        'transitions 检查逐场开头能否回应前场结束时的信息、动作或声音，若只有一场就查开头与落幅。'
        'peakShots 从给定候选选落地镜号。findings 只写需要核对的镜号及可见、可听的观察和建议，'
        '每条 shot 只填一个现有镜号，涉及剪点时在 observation 中写出相邻镜号。'
        'direction 是拆镜前的全片创作意图。具体切入点、台词跨切、反应停留和出镜点以复核后的 cards 为准。'
        '如果相邻导演卡互相接得上，仅初步设想的切点与现卡不同，直接用现卡在 rhythm 和 transitions 记录实际做法，不列为需改。不要要求返修改回早期切点。'
        '只把逐镜方案仍违背剧本、设定、主视点或明示的全片节奏约束列为需改。'
        '优先查提前泄露、不在场的眼位、重复交代、镜长超预算和高潮后突然收掉。'
        '若特写仍主要交代站位，或该拍听者反应却把画面一直留在说话者身上，指出漏掉的可见内容及镜号。'
        'level 填需改仅限卡面已经明确存在未覆盖的动作或观众信息、矛盾、关键画面出现后马上切掉、用一张持久的脸覆盖多个已区分的情节动作；'
        '仅需试读、实际画面、演员或音量确认的填实拍核对。对需改写具体应如何重排镜长、改取景或在两镜之间衔接，系统会退回本组。'
        '已经在 screen 分配好观众看点和台词，可用画外对白接画面，不需要每次发言就给嘴部。没有具体问题可填空列表。\n'
    )
    prompt += cinema_guidance('review',script,settings)
    prompt += '\n把峰值镜的画面要点、揭示时刻和切出状态同 peakDesign.failure 对读；只凭文字还看不准的留给实拍核对。\n'
    data = ask(prompt+evidence_text(script)+'\n全片资料：'+json.dumps(
        dict(direction=outline['directionPlan'],timing=timing,cards=summary,settings=settings,
             peakCandidates=sorted(peak_candidates)),ensure_ascii=False),schema,validate,[])
    return {**data,'timing':timing,
            'targetSeconds':round(sum(b['targetSeconds'] for b in outline['beats']),2),
            'plannedSeconds':round(sum(c['seconds'] for c in cards),2)}
