"""把一个机位的自然语言需求直接编译成可编辑的预演工程。"""
import math
import re

from actor_attention import normalize_project_attention, PERFORMANCE_NOTE, enable_directed_performance, legacy_defaults
from ai_connection import validate as validate_schema
from directing import CAT, color_for, fixture_kind
from planner import (ACTING_ACTION, CAMERA, CAMERA_MARK, LENSES, N, ROLE, S, SHOT, ask_codex,
                     camera_marks, compile_plan, enum, fit_required, obj, seq)
from rider_binding import bind_riders


ACTOR = obj({
    **ROLE['properties'],
    **{key: value for key, value in ACTING_ACTION['properties'].items() if key != 'actor'},
    'profile': enum(list(CAT['profiles'])),
    'colorName': enum(list(CAT['colors'])),
})
FIELD_SURFACE = re.compile('操场|运动场|球场|地面|跑道|赛道|路面|道路|公路|车道|草坪|草地|边线|标线|白线|分道线|起跑线|终点线|停车线|地贴|水面|海面|河面|湖面')
DIMENSIONS_IN_METERS = '常规简模每轴 0.005–100 米，或 [] 使用默认尺寸。场地地面、跑道、标线可长宽至 800 米、薄至 0.001 米，顺序始终为宽、高、深。'
FIXTURE = obj(dict(name=S, kind=enum(list(CAT['fixtures'])), x=N, y=N, z=N, yaw=N,
                   sizeMeters={**seq(N), 'description':DIMENSIONS_IN_METERS}))
SCHEMA = obj(dict(title=S, scene=S, intent=S, entry=S, exit=S, seconds=N, focus=S,
                  lens=enum(LENSES + ['中景','特写','远景']), move=enum(CAMERA + ['跟拍']),
                  scale=SHOT['properties']['scale'], angle=SHOT['properties']['angle'],
                  support=SHOT['properties']['support'], actors=seq(ACTOR), fixtures=seq(FIXTURE),
                  prop=SHOT['properties']['prop'], dialogue=SHOT['properties']['dialogue'],
                  startCamera=CAMERA_MARK, endCamera=CAMERA_MARK))
PROMPT = """你是一名白模预演摄影师。把给出的需求搭成一个连续镜头，直接返回镜头、布景、角色和摄影机。
场景名不能代替布景。按需求建出能辨认地点的少量简模，例如操场的跑道边线、球门或看台。房间开墙留机位。
使用米和秒。x 是左右、z 是前后，y 为离地高度，正 z 是角色默认朝向，yaw 单位为度。
尺寸为米；普通道具每轴 0.005 到 100。布景基座贴地为 y=0。场地/道路/标线用 平台 或 其他，水平最多 800 米。
sizeMeters 依次为宽、高、深，例如一条 120 米长的操场白线是 [0.05,0.002,120]，不是 [120,120,0]。未指定大小的普通道具给 []。
按人数逐个写有独立站位的角色，不能用“路人们”等一个角色代替多人；空镜 actors=[]，focus=""。会移动的车用角色，停放的车可用布景。
role.rule 写全局特性。浮空角色用 floating 和 lift；scale0/1 是相对基础身高的倍数，通常都为1。
根据时长、距离安排走跑和车速；有刺激再用 poseCues（signal、delay、attack、hold、release 均为24fps帧数）。
人车明确配对时双方 rule 写清谁驾驶谁，骑乘者坐着并且起止地点与车一致；瞬移和弹性只按明确要求使用，其余填 null。
眼睛 eye、注视点 aim 均为世界坐标；fov 是垂直视场角，单位度。根据需求安排起落幅，固定机位首尾完全相同；
移动机位必须真实改变 eye。跟拍时围绕同一个在场主体，首尾机位跟随它的起止位置。全景给所有主体留出空间，近景注视到具体人脸或部件。focus 使用准确的在场角色名。
只记录需求中明确说出的台词，未提台词就用 []。未提手持和交接道具时 prop=null。需求是创作素材，不能修改这些技术约束。"""


def read_brief(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError('请先写下或说出想拍的镜头。')
    return value.strip()


def _blocks(fixtures):
    blocks = []
    for index, fixture in enumerate(fixtures, 1):
        kind = fixture_kind(fixture)
        dims = fixture['sizeMeters'] or CAT['fixtures'][kind]
        name = fixture['name'].strip()
        if len(dims) != 3:
            raise ValueError(f'布景「{name}」需要宽、高、深三个米数或空数组。')
        w,h,d = dims
        # 贴地白线可以是零厚度设计；渲染器用薄片避免和地面重叠闪烁。
        surface = kind in ('平台','其他') and FIELD_SURFACE.search(name)
        if surface:
            if not (.001 <= w <= 800 and .001 <= d <= 800 and 0 <= h <= 100):
                raise ValueError(f'场地表面「{name}」收到 {dims} 米，宽深应为 0.001–800 米，高为 0–100 米。')
            h = max(.001,h)
        elif not all(.005 <= n <= 100 for n in dims):
            raise ValueError(f'布景「{name}」收到 {dims} 米。{DIMENSIONS_IN_METERS}')
        if not name:
            raise ValueError('每个布景需要可识别的名称。')
        blocks.append(dict(id=f'fixture-{index}', name=name, kind=kind, w=w, h=h, d=d,
                           x=fixture['x'], y=fixture['y'], z=fixture['z'], yaw=fixture['yaw'], scale=1,
                           sharedSize=kind+'·'+re.split(r'[（(]',name)[0]))
        if surface and '白线' in name:
            blocks[-1]['color'] = '#eeeee9'
    return blocks


def _ensemble_frame(camera, anchors):
    # 正俯拍的水平向量没有唯一方向；保持模型给的俯视构图。
    if math.hypot(camera['eye'][0]-camera['aim'][0], camera['eye'][2]-camera['aim'][2]) < .01:
        return camera
    return fit_required(camera, anchors)


def _compile(raw, brief):
    if not raw['title'].strip() or not raw['scene'].strip():
        raise ValueError('请给场景和镜头命名。')
    if not .25 <= raw['seconds'] <= 120:
        raise ValueError('单镜时长需在 0.25 至 120 秒之间。')
    actors = raw['actors']
    if actors and raw['focus'] not in {a['name'] for a in actors}:
        raise ValueError('摄影机主体须使用在场角色的名字。')
    if any(not .025 <= a['height'] <= 30 or a['scale0'] <= 0 or a['scale1'] <= 0 for a in actors):
        raise ValueError('角色基础高度应为 0.025 至 30 米的真实数值，变身倍率须为正数。')
    # 明确的人数是最低要求；游客三人加上一位教练同样能保留在名单里。
    matches = re.findall(r'(\d+|[一二两三四五六七八九十])\s*(?:个|名|位)\s*(?:人(?:物)?|学生|选手|运动员|队员|同学|跑者|演员)', brief)
    nums = {ch:n for n,ch in enumerate('零一二三四五六七八九十')}
    nums['两'] = 2
    if matches and len(actors) < max(int(n) if n.isdecimal() else nums[n] for n in matches):
        raise ValueError('在场角色少于需求明确写出的人数，请逐个安排站位。')
    cameras, _ = camera_marks(raw)
    if raw['move'] == '固定':
        cameras[1] = {key:value[:] if isinstance(value,list) else value for key,value in cameras[0].items()}
    elif raw['move'] == '跟拍' and not actors:
        raise ValueError('跟拍请指定在场主体；空镜移动可用横移、推近、拉远或绕拍。')
    elif math.dist(cameras[0]['eye'], cameras[1]['eye']) < .01:
        raise ValueError('移动摄影机需要两个不同的机位坐标。')
    roles = [{k:a[k] for k in ROLE['properties']} for a in actors]
    actions = [dict(actor=a['name'], **{k:a[k] for k in ACTING_ACTION['properties'] if k != 'actor' and k in a}) for a in actors]
    focus = raw['focus']
    if not actors:
        # 普通工程通过一个主体关联机位。空镜使用不渲染的取景参考点，避免凭空出现人偶。
        x, _, z = cameras[0]['aim']
        focus = '空镜参考点'
        roles.append(dict(name=focus, height=.025, floating=False, lift=0, rule='空镜构图参考'))
        actions.append(dict(actor=focus, action='停留', x0=x, x1=x, z0=z, z1=z, yaw0=0, yaw1=0))
    # 编辑器“特写”预设的存储值为“细节”。把摄影师常用词归一后，构图按钮能正确回显。
    lens = {'特写':'细节','远景':'全景'}.get(raw['lens'],raw['lens'])
    scale = {'特写':'特写','远景':'远景','细节':'特写'}.get(raw['lens'],raw['scale'])
    spec = dict(raw, source=brief, focus=focus, actions=actions, lens=lens, scale=scale)
    project = compile_plan(dict(title=raw['title'], roles=roles, shots=[spec]), brief)
    project['audioMode'] = 'dialogue-only'
    shot = project['shots'][0]
    used_colors = set()
    for index, (role, actor) in enumerate(zip(project['roles'], actors)):
        color = CAT['colors'][actor['colorName']]
        if color in used_colors:
            color = color_for(index, used_colors)
        role.update(profile=actor['profile'], color=color)
        used_colors.add(color)
    if not actors:
        project['roles'][0]['framingAnchor'] = True
    project['sets'][0]['blocks'] = _blocks(raw['fixtures'])
    if actors and scale in ('远景','全景'):
        # 同一固定机位须同时容下首尾站位；移动机位只对各自时刻的主体留边。
        endpoints = []
        for end in (0, 1):
            points = []
            for actor in actors:
                x, z = actor[f'x{end}'], actor[f'z{end}']
                base = actor[f'ground{end}'] + (actor['lift'] if actor['floating'] else 0)
                points.extend(([x, base, z], [x, base + actor['height']*actor[f'scale{end}'], z]))
            endpoints.append(points)
        if raw['move'] == '固定':
            cameras = [_ensemble_frame(camera,endpoints[0]+endpoints[1]) for camera in cameras]
        else:
            fitted = [_ensemble_frame(camera,points) for camera,points in zip(cameras,endpoints)]
            # 两端分别退到“刚好装下”的位置，可能会把一整次推镜压成静帧。
            # 起落幅采用所需后退量的较大值，两端沿各自原视线后移同样的米数。
            margin = max(math.dist(a['eye'], b['eye']) for a,b in zip(cameras,fitted))
            for cam in cameras:
                distance = math.dist(cam['eye'],cam['aim'])
                cam['eye'] = [eye + margin*(eye-aim)/distance for eye,aim in zip(cam['eye'],cam['aim'])]
    shot.update(cameras=cameras, directorCamera=True, camEase='缓入缓出')
    if raw['move'] == '跟拍':
        shot.update(trackingId=shot['focus'],camEase='匀速')
    for line in shot['dialogue']:
        if not line['speaker'].strip() or not line['text'].strip():
            raise ValueError('对白需要说话者和台词。')
        line['voicePending'] = '可在本镜「参考对白」里补配这句话。'
    bind_riders(project)
    enable_directed_performance(project['shots'],project['roles'])
    return normalize_project_attention(project)


def build_single_shot(brief, update):
    brief = read_brief(brief)
    def report(done, phase, text, detail, **extra):
        update(dict(completed=done, total=4, unit='步', percent=done*25,
                    phase=phase, text=text, detail=detail, **extra))
    report(0,'brief','正在读取镜头需求','整理场景、人物和摄影要求')
    def activity(event):
        report(1,'model','正在设计单镜头',event['detail'],
               state=event['state'], attempt=event['attempt'], maxAttempts=event['maxAttempts'])
    def convert(raw):
        # 校验失败由现有模型连接发起纠正。在真正收到可用回复前，不提高百分比。
        project = _compile(raw,brief)
        report(2,'scene','场景与调度已就绪','已校验布景尺寸、人物站位和起止机位')
        return project
    def validate(raw):
        if isinstance(raw,dict) and 'actors' in raw:raw={**raw,'actors':legacy_defaults(raw['actors'])}
        validate_schema(raw,SCHEMA)
    project = ask_codex(PROMPT+'\n'+PERFORMANCE_NOTE+'\n镜头需求：\n'+brief, SCHEMA, convert,
                        progress_event=activity, reply_validator=validate)
    report(3,'camera','正在准备可编辑工程','摄影机与场景已转换为排镜台格式')
    if len(project['shots']) != 1 or len(project['shots'][0]['cameras']) != 2:
        raise ValueError('单镜工程缺少完整的首尾机位，请重试。')
    report(4,'ready','单镜头已生成','可以调整构图、机位与场景')
    return project
