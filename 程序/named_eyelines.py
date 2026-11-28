"""把导演明确点名的演员视线落实到可移动的对象；仅在生成或显式复排时执行。"""
import re

STAGING_BEAT = re.compile(r'[，,。！？；;：:\n]+')
QUOTED = re.compile(r'“[^”]*”|「[^」]*」|"[^"]*"')
QUALIFIER = r'(?:另一侧|另[一边侧]+|[前后左右](?:前|后)?(?:方|侧|边)?|身[前后](?:偏[左右])?|门口|窗边|对面|眼前|一旁|身旁|赶到|跑来)(?:站着|等着)?的?'
LEAD = r'(?:先|再|随后|接着|忽然|开始|仍|继续|立刻|才|却|缓缓|慢慢|重新|随即|直接|只|正|又|则|一起|已经|轻轻|顺势|紧接着)*'
LOOK = r'(?:转过头来|扭过头|转头|回头|抬眼|转脸|扭头|侧头|抬起头|转过脸|回身|转身)?(?:直视|凝视|注视|看向|望向|盯着|望着|看着|看准|看|望)'


def collect_named_cues(text, ids):
    names = '|'.join(re.escape(name) for name in sorted(ids,key=len,reverse=True))
    if not names:
        return {},set()
    person = rf'(?:{QUALIFIER})*(?P<to>{names})'
    match_subject = re.compile(rf'^({names})')
    transfer = re.compile(rf'{LEAD}(?:(?:把|将)?(?:目光|视线|注意力))?从\s*(?P<from>{names})(?:身上|脸上|那边)?(?:移|转|挪|切)(?:回|到|向)\s*{person}')
    looking = re.compile(rf'{LEAD}{LOOK}\s*{person}')
    shift = re.compile(rf'{LEAD}(?:(?:把|将)(?:目光|视线))?(?:转看|转望|移向|转向)\s*{person}')
    # 说话时主动朝具名听者探身可以建立此条视线；单纯「甲在乙旁边」不能。
    address = re.compile(rf'{LEAD}(?:朝|向|冲|对)\s*{person}(?:微微|稍稍|轻轻)?(?:探身|前倾|发问|提问|问道|说道|说|问)')
    face_and_look = re.compile(rf'{LEAD}(?:面向|面对){person}[，,](?:仍|依然|继续)?(?:看着|望着|注视着)[他她]')
    turn_body = re.compile(rf'(?:肩(?:膀)?和)?(?:整个)?身体(?:顺势)?(?:转到|转为)?(?:朝向|面向){person}')
    paired=re.compile(rf'^(?P<a>{names})(?:和|与|同)(?P<b>{names}){LEAD}(?:四目相对|相互对视|互相对视|对视|互望)')
    reciprocal = re.compile(rf'{LEAD}(?:迎着|迎上|迎住|回望|对上)[他她]的(?:目光|视线)')
    chain,protected={},set()
    def add(who,target):
        if who == target or who not in ids or target not in ids:
            return
        cues = chain.setdefault(who,[])
        if not cues or cues[-1] != ids[target]:
            cues.append(ids[target])
    last_pair=None
    for sentence in re.split(r'[。！？；;\n]+',QUOTED.sub('',text or '')):
        who=None
        after_turn=False
        # “面向对方，仍看着他”两部分一起才是明确的眼线。
        for match in re.finditer(rf'(?P<actor>{names})'+face_and_look.pattern,sentence):
            add(match['actor'],match['to'])
        for clause in STAGING_BEAT.split(sentence):
            clause=clause.strip(' 【】[]：:')
            if not clause:
                continue
            pair=paired.match(clause)
            if pair:
                add(pair['a'],pair['b'])
                add(pair['b'],pair['a'])
                who=last_pair=None
                continue
            subject=match_subject.match(clause)
            if subject:
                who=subject[0]
                if last_pair and who not in last_pair:last_pair=None
                clause=clause[subject.end():].lstrip()
                after_turn=False
            if not who:
                continue
            if re.match(LEAD+r'(?:(?:故意|刻意|根本|明明|始终)?(?:没有看|不看|不肯看|并未看|避开|移开(?:目光|视线)|错开(?:目光|视线)|别过脸|垂眼|垂眸)|低头|抬头|仰头|仰望|(?:目光|视线)(?:却|始终|仍|一直)?(?:落在|避开|停在|没有离开|没有移开)|(?:看向|看着|望着|注视)(?:天空|天花板|地板|地面|窗外|前路|远处))',clause):
                protected.add(who)
            found=transfer.match(clause)
            before=found['from'] if found else None
            if found is None:
                found=looking.match(clause) or shift.match(clause) or address.match(clause)
            if found is None and after_turn:
                found=turn_body.match(clause)
            if found:
                if before:add(who,before)
                add(who,found['to'])
                last_pair=(who,found['to'])
            elif reciprocal.match(clause) and last_pair and last_pair[1]==who:
                add(who,last_pair[0])
            after_turn=bool(re.match(LEAD+r'(?:回头|转脸|转头|转身)',clause))
    return chain,protected


def use_targets(action,chain,shot):
    old=action.get('attention',[])
    # 已有正确对象的序列通常还含看路、抬头等其他阶段，完整保留。
    actual=[c['target'] for c in old if 'target' in c]
    if actual==chain or (len(chain)==1 and chain[0] in actual):
        return
    # 已有的上下观察和解除动作在时间线上保留。把最早的一段水平转头改为动态注视，
    # 后续同一转头的中间角是模型估算的旧坐标，不再覆盖已经绑定的目标。
    segments=[]
    for cue in old:
        horizontal='target' in cue or ('release' not in cue and abs(cue.get('pitch',0))<=12)
        if not segments or segments[-1][0]!=horizontal:
            segments.append((horizontal,[]))
        segments[-1][1].append(cue)
    area=next((rows for h,rows in segments if h),[])
    if old and not area:
        return
    start=area[0]['at'] if area else 0
    candidates=[c['at'] for c in area]
    if len(chain)==1 and len(area)>1 and start==0 and any(c.get('yaw')!=area[0].get('yaw') for c in area[1:]):
        # 模型在零秒记录的是转头前的状态。保留预备姿态，从第一次实质变化开始对准演员。
        start=next(c['at'] for c in area[1:] if c.get('yaw')!=area[0].get('yaw'))
    new=[]
    seconds=max(1/24,(shot.get('frames',24)-1)/24)
    boundary=next((c['at'] for c in old if area and c['at']>area[-1]['at']),1.)
    for i,target in enumerate(chain):
        if i==0:
            at=start
        elif i<len(candidates) and candidates[i]>new[-1]['at']:
            at=candidates[i]
        else:
            # 导演给了目标顺序但没打中间记号时，首个转移留一个短暂的辨认节拍。
            at=min(new[-1]['at']+.35/seconds,(new[-1]['at']+boundary)/2)
        # 所有可用时间都被上一动作占用时，保留原排演，不能在同一帧硬塞两个目标。
        if new and at<=new[-1]['at']:
            return
        new.append(dict(at=at,target=target))
    keep=[c for c in old if c not in area or c['at']<new[0]['at']]
    action['attention']=sorted(keep+new,key=lambda cue:cue['at'])


def normalize_project_attention(project):
    """只对新排演的普通人形落实具名视线，可对刚导出的工程副本幂等复验。"""
    names={r['id']:r['name'] for r in project['roles']}
    for shot in project['shots']:
        if (shot.get('repairLocks') or {}).get('acting'):
            continue
        active={names[a['actor']]:a['actor'] for a in shot['actions'] if a['actor'] in names}
        source,protected=collect_named_cues(shot.get('source',''),active)
        blocking,card_protected=collect_named_cues((shot.get('directorCard') or {}).get('blocking',''),active)
        # 一镜既看人又移开视线时，文字常没有逐帧边界。任一来源明示回避，就保留已排好的每段动作。
        protected.update(card_protected)
        for a in shot['actions']:
            if not a.get('directedPerformance') or a.get('manualAttention') or a.get('gaze'):
                continue
            who=names[a['actor']]
            if who in protected:
                continue
            chain=source.get(who) or blocking.get(who)
            if chain:
                use_targets(a,chain,shot)
    return project
