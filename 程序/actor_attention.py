"""人物的注意力属于表演，和摄影机拍谁、当前谁有台词分别保存。"""
import math
import re
from named_eyelines import normalize_project_attention


# 旧处方文字仍参与旧任务的断点签名，真正发给模型的说明使用与 Three.js 骨架一致的手性。
OLD_AXES='look 为头部相对身体向右转角，pitch 为抬头角，lean 为身体前倾角，bank 为向角色本地右侧侧倾角'
ACTOR_AXES='身体面向 +Z 时，自身的左肩朝 +X、右肩朝 -X。look、attention.yaw、poseCues.look/yaw 均左转为正、右转为负；pitch 抬头为正，lean 前倾为正，bank 向自身左侧侧倾为正'

DIRECTOR_NOTE = (
    '多人戏在 blocking 按戏的先后写明谁看谁、何时换对象、谁刻意不看；'
    '抬头、移开目光或回到前方是独立的动作。讲话者、收话者与注视对象可各不相同。'
    '只给有表演依据的人安排目光，不把旁听者一律转向讲话者。'
    '云层、天空等环境视点用布景、空处或画外表达，角色看高处用 pitch。即使运动表描述了远景移动，也不可新造一个人形当远景占位。'
)
PERFORMANCE_NOTE = DIRECTOR_NOTE + (
    ACTOR_AXES + '。看向被点名的人必须给 target，绝不能用猜测的水平角代替；从甲看向乙应依次给出两个 target。'
    '逐个演员填写 attention，以本镜的归一化进度 at（0 是开头，1 是结尾）按时间先后给出目光变化，同时抬头并转头时在同一条写 yaw 和 pitch。'
    '看人用 target 填本镜 actions 的完整角色名，视线随对方移动；看天或低头用 pitch 角度（正抬头），'
    '蔑视、避开对视时用 yaw 明确看向一侧（身体正前为0，左正右负），也可同时指定 pitch。'
    '重新看向前路或解除注视用 release:true。变化之间保持上个意图，不必逐帧填写；没有依据填 []。'
    '同镜先问甲再看乙，给不同时点的目标；向前跑时短暂回看追者，身体继续向前，'
    '在回望时设追者为 target，转回看路时写 release:true。说话时故意不看对方须保留回避的方向。'
    '同地转身后走的 yaw0 沿用原朝向，yaw1 对准走位方向。locomotionIntent 普通动作为 forward；'
    '只有原文明确让此人倒走或侧步，才填 backward 或 sideways。不要把回头看误写成倒走。'
)


def model_fields(obj, seq, enum, string, number):
    # 每种意图只接收它真正使用的字段；结构符合本机 Codex 的严格 JSON 输出要求。
    cue = {'anyOf': [obj(fields) for fields in [
        dict(target=string, at=number), dict(pitch=number, at=number), dict(yaw=number, at=number),
        dict(at=number, yaw=number, pitch=number), dict(release={'type':'boolean','enum':[True]}, at=number)]]}
    return dict(attention=seq(cue), locomotionIntent=enum(['forward','backward','sideways']))


def legacy_defaults(rows):
    # 旧排演断点和兼容服务没有这两项；只补此次校验的新键，仍严格检查原有机位与动作。
    if not isinstance(rows,list):
        return rows
    return [dict({'attention':[], 'locomotionIntent':'forward'},**row) if isinstance(row,dict) else row
            for row in rows]


def validate_environment_roles(raw, outline, script, settings=''):
    """只阻止有双重证据的假演员：不在已定演员表，且角色名和规则都明确是环境占位。"""
    cast={r['name'] for r in outline.get('cast',[]) if r.get('name')}
    if not cast:
        return
    landscape=r'(?:云层|云团|白云|乌云|薄云|浮云|云海|天空|天幕|星空|星点|月光|日光|雾层|雾气|远山|山脉|天际线|地平线|背景|环境光)'
    for role in raw.get('roles',[]):
        name=role.get('name','').strip()
        if name in cast or not re.fullmatch(r'(?:画外|画框外|远景|远处|背景|天空)?'+landscape+r'(?:白模|占位(?:体|点)?|参照(?:物|点)?)?',name):
            continue
        rule=role.get('rule','')
        if not re.search(r'(?:占位|画外参照|视线参照|背景替身|背景代理|远景代理|视线锚点)',rule):
            continue
        # 某些架空作品会用“云层”给能说话的角色或载具命名。作者明确的角色身份优先。
        description=re.escape(name)+r'(?:[」】”）)]?)(?:这架|这艘|这辆|是|为|属于|[：:])[^。；，\n]{0,15}(?:飞船|飞艇|机甲|角色|舰船|机器人|精灵|车辆|赛车)'
        if re.search(description,script+'\n'+settings):
            continue
        spoken_by=any(line.get('speaker')==name and line.get('text') and line['text'] in script
                      for shot in raw.get('shots',[]) for line in shot.get('dialogue',[]))
        if spoken_by and re.search(r'(?:^|[。\n])\s*'+re.escape(name)+r'(?:[（(][^）)\n]*[）)])?\s*[：:]',script):
            continue
        raise ValueError(f'「{name}」不在确认的演员表，规则把它写成环境占位。请从 roles 和 actions 删除这个人形。看高处给看的人写 attention.pitch，背景用现有布景或画外表达。')


def sustained_eyelines(source, actor_names):
    """只认本镜原文里明确的全程约束；引号内的人名、一般台词及叙述中的旁人都不作为依据。"""
    if len(actor_names) < 2:
        return {}
    names = '|'.join(re.escape(n) for n in sorted(actor_names,key=len,reverse=True))
    pattern = re.compile(
        rf'^(?P<actor>{names})\s*(?:本镜|这段对话中)?(?:始终|全程|从头到尾)\s*'
        rf'(?P<no>不肯|没有|不曾|不|没)?(?:看向|看着|望向|望着|注视|盯着|正眼看|看)\s*(?P<target>{names})$'
    )
    result = {}
    # 引号内的「始终盯着某人」可能是转述或谎话；英文双引号同样处理。
    narration = re.sub(r'“[^”]*”|「[^」]*」|"[^"]*"', '', source or '')
    for sentence in re.split(r'[。！？；;\n]', narration):
        if re.search(r'直到|直至|除非|原本|后来|接着|随后|才转',sentence):
            continue
        for clause in re.split(r'[，,]',sentence):
            hit = pattern.fullmatch(clause.strip(' 【】[]。'))
            if hit and hit['actor'] != hit['target']:
                required,avoided=result.setdefault(hit['actor'],(set(),set()))
                (avoided if hit['no'] else required).add(actor_names[hit['target']])
    return result


def travel_was_requested(mode,actor,actor_names,text):
    """只有方向例外需要原文依据。回头看人只影响视线，指令中的另一个名字也不授权所有人倒走。"""
    words = (r'倒(?:着(?:跑|走|挪|退)|退|行|走|跑)|后(?:退|撤)|(?:往|向)后(?:退|走|跑|挪)|退(?:后|了)?(?:半|几|[一二两三四五六七八九十0-9]+)步'
             if mode == 'backward' else r'侧(?:步|移|着身(?:走|跑|挪))|横(?:移身体|向移动|着走|着挪)|横向侧步')
    cast='|'.join(re.escape(n) for n in sorted(actor_names,key=len,reverse=True))
    if not cast:
        return False
    narration=re.sub(r'“[^”]*”|「[^」]*」|"[^"]*"','',text or '')
    for sentence in re.split(r'[。！？；;\n]',narration):
        owner=None
        for clause in re.split(r'[，,]',sentence):
            for match in re.finditer(words,clause):
                prefix=clause[:match.start()]
                if re.search(r'(?:不(?:要|能|准|许|必|曾|再)?|没有|禁止|并非|无需|别|没)(?:再|继续)?$',prefix):
                    continue
                names=re.findall(cast,prefix)
                if names:
                    owner=names[-1]
                    if len(names)==2 and re.search(re.escape(names[0])+r'\s*(?:正|仍)?(?:面向|面对|背对|背朝)\s*'+re.escape(names[1]),prefix):
                        owner=names[0]
                if owner==actor or (not owner and len(actor_names)==1):
                    return True
            named=re.findall(cast,clause)
            if named:
                owner=named[-1]
    return False


def compile_attention(action, entry, actor_names, locks=None, travel_context=''):
    who = action['actor']
    by_time = {}
    for cue in action.get('attention', []):
        at = cue['at']
        if not math.isfinite(at) or not 0 <= at <= 1:
            raise ValueError(f'{who}的注视时间须在本镜 0–1 范围内')
        out = dict(at=at)
        if 'target' in cue:
            name = cue['target']
            if name not in actor_names or name == who:
                raise ValueError(f'{who}的注视对象「{name}」须是本镜有站位的另一角色')
            out['target'] = actor_names[name]
        elif cue.get('release') is True:
            out['release'] = True
        else:
            for axis in ('yaw','pitch'):
                if axis in cue:
                    value = cue[axis]
                    if not math.isfinite(value) or not -90 <= value <= 90:
                        raise ValueError(f'{who}的目光 {axis} 应在 -90 到 90 度内，更大的转向请安排身体配合')
                    out[axis] = value
            if len(out) == 1:
                raise ValueError(f'{who}的注视缺少目标、角度或解除指示')
        previous = by_time.get(at)
        if previous is None or previous == out:
            by_time[at] = out
        else:
            # 同一瞬间可以同时偏头和抬头；两个注视对象、相反的角度或同时解除注视则需要导演裁决。
            angle_only = (set(previous) | set(out)) <= {'at','yaw','pitch'}
            if not angle_only or any(previous[k] != out[k] for k in previous.keys() & out.keys()):
                raise ValueError(f'{who}在进度 {at:g} 有冲突的目光指令，请选定一个对象或把两个动作错开')
            previous.update(out)
    cues = [by_time[at] for at in sorted(by_time)]
    if locks:
        required,avoided = locks
        if any(c.get('target') in avoided for c in cues):
            raise ValueError(f'{who}的注视与本镜原文“始终不看”的对象冲突，请保留避视表演')
        # 一个明确的、全程的在场对象才补位。两段意图并存时仍由分时动作驱动。
        if len(required) == 1 and not required.intersection(avoided):
            target = next(iter(required))
            if not cues:
                cues = [dict(at=0,target=target)]
            elif any(c.get('target') != target for c in cues):
                raise ValueError(f'{who}在本镜须持续注视同一对象，请核对每段表演')
            else:
                cues[0]['at'] = 0
    if cues:
        entry['attention'] = cues
    if 'locomotionIntent' in action:
        mode = action['locomotionIntent']
        if mode in ('backward','sideways') and not travel_was_requested(mode,who,actor_names,travel_context):
            mode = 'forward'
        entry['locomotionIntent'] = mode


def enable_directed_performance(shots, roles):
    # 角色种类在导演排演套用场景之后才齐全。车、宠物、骑乘及专门制作的表演保留自己的运动方式。
    human = {r['id'] for r in roles if r.get('profile','人') == '人'
             and not any(r.get(k) for k in ('float','model','silhouette','framingAnchor'))}
    for shot in shots:
        for action in shot['actions']:
            if action['actor'] in human and not any(action.get(k) for k in
                    ('rideOn','mount','dismount','teleport','takeKeys','takeWindow','jumpHeight')):
                action['directedPerformance'] = True
