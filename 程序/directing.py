"""导演先按情节转折分段，再从每段编排景别、信息揭示、剪点与必要的场景资产。"""
import colorsys,json,math,re
from support_layout import apply_support_layout, mount_door_pull
from script_structure import annotate_beats
from pathlib import Path
CAT=json.loads(Path(__file__).with_name('catalog.json').read_text())
def color_for(i,used):
    palette=list(CAT['colors'].values())
    for color in palette:
        if color not in used:return color
    hue=(i*.61803398875)%1
    while True:
        color='#'+''.join(f'{round(k*255):02x}' for k in colorsys.hsv_to_rgb(hue,.60,.82))
        if color not in used:return color
        hue=(hue+.13)%1
def color_name(color):
    def rgb(c):return tuple(int(c[i:i+2],16) for i in (1,3,5))
    actual=rgb(color)
    return min(CAT['colors'],key=lambda name:math.dist(actual,rgb(CAT['colors'][name])))
def schemas(obj,seq,enum,S,N):
    emotion=obj(dict(owner=S,before=S,after=S,trigger=S,view=enum(['眼睛所见','依附人物','客观交代']),why=S,release=S))
    beat=obj(dict(scene=S,source=S,change=S,emotion=emotion,targetSeconds=N,timeReason=S,evidence=S,decision=S,handoff=S,tempo=enum(['舒缓','平稳','紧张']),reason=S))
    fixture=obj(dict(scene=S,name=S,kind=enum(list(CAT['fixtures'])),source=S,x=N,z=N,yaw=N,sizeMeters=seq(N)))
    cast=obj(dict(name=S,profile=enum(list(CAT['profiles'])),colorName=enum(list(CAT['colors']))))
    plan=obj(dict(beats=seq(beat),fixtures=seq(fixture),cast=seq(cast)))
    event=obj(dict(target=S,kind=enum(['取物','放下','滑动','损坏','靠近','亮红灯','亮绿灯']),at=N))
    line=obj(dict(speaker=S,text=S,pause=N))
    shot=dict(perspective=emotion, rhythm=obj(dict(phase=enum(['建立','等待','抢拍','揭示','余韵']),signal=S,carry=S)),beat=N,alsoCovers=seq(N),viewChoice=enum(['眼睛所见','依附人物','客观交代']),viewSubject=S,scale=enum(['远景','全景','中景','近景','特写']),angle=enum(['平视','俯视','低机位']),cut=S,performance=S,
              support=enum(['平稳','轻手持','追拍手持']),settleSeconds=N,event=seq(event),dialogue=seq(line),reactionDelay=N)
    return plan,shot
def plain(text):return ''.join(re.findall(r'[\w\u3400-\u9fff]+',text)).lower()
def script_lines(script):
    return [line.strip() for line in script.splitlines() if line.strip()]

def evidence_text(script):
    # 让模型用行号引用，实际存入工程的仍是作者原文。
    return 'source 可填连续原句或以下某一行编号（如 @3）。\n'+'\n'.join(
        f'@{i} {line}' for i,line in enumerate(script_lines(script),1))

def resolve_source(quote,script,where):
    value=str(quote or '').strip()
    if value and value in script:return value
    marker=re.fullmatch(r'@(\d{1,6})',value)
    if marker:
        lines=script_lines(script);index=int(marker.group(1))-1
        if 0<=index<len(lines):return lines[index]
    # 只允许标点和空格的差异，再按索引取回原字；改词和拼接句仍会退回。
    key=plain(value)
    chars=[m for m in re.finditer(r'[\w\u3400-\u9fff]',script)]
    offset=''.join(m.group().lower() for m in chars).find(key)
    if key and offset>=0:return script[chars[offset].start():chars[offset+len(key)-1].end()]
    raise ValueError(f'{where}的引用「{value[:65]}」无法在剧本找到。请从相应行逐字摘录或返回 @行号。')

def validate_outline(plan,script,target_seconds=None,*,strict_sources=True):
    if not plan['beats']:raise ValueError('缺少叙事节拍')
    markers={i:row['source'].strip() for i,row in enumerate(plan['beats'],1)
             if isinstance(row.get('source'),str) and re.fullmatch(r'@(\d{1,6})',row['source'].strip())}
    for label,rows in [('节拍',plan['beats']),('布景',plan['fixtures'])]:
        for i,row in enumerate(rows,1):row['source']=resolve_source(row.get('source'),script,f'{label} {i}')
    for beat in plan['beats']:
        if not all(str(beat.get(k,'')).strip() for k in ('evidence','decision','handoff')):
            raise ValueError('每段需要可感知的证据、人物作出的判断、传给下段的状态')
        duration=beat.get('targetSeconds',0)
        if not isinstance(duration,(int,float)) or not math.isfinite(duration) or duration<=0 or not str(beat.get('timeReason','')).strip():
            raise ValueError('每段要分配实际时间，并指出哪句话或哪个动作需要这些时间')
        em=beat.get('emotion')
        if em and (not all(str(em.get(k,'')).strip() for k in ['owner','before','after','trigger','why','release']) or em['view']=='眼睛所见' and em['owner'] not in [r['name'] for r in plan['cast']]):
            raise ValueError('请给出可追溯的情绪变化、切出理由，以及真实在场的主观视点角色。')
    if target_seconds and abs(sum(b['targetSeconds'] for b in plan['beats'])-target_seconds)>max(2,target_seconds*.12):
        raise ValueError(f'节拍总时长偏离目标 {target_seconds:g} 秒超过 12%，请重新分配各段时长')
    names=[r['name'] for r in plan['cast']]
    if len(set(names))!=len(names):raise ValueError('角色名重复')
    plan['beatSources']=annotate_beats(plan,script,strict=strict_sources,markers=markers)
    return plan
def match_fixture(text,fixtures):
    """允许“值班桌”匹配“值班桌（摆标签）”，多个同种道具时由导演明确点名。"""
    if text in fixtures:return text
    key=lambda x:re.split(r'[（(【]',x)[0].strip()
    matches=[f for f in fixtures if key(text)==key(f)]
    if len(matches)==1:return matches[0]
    matches=[f for f in fixtures if len(key(text))>=2 and (key(text) in key(f) or key(f) in key(text))]
    if len(matches)==1:return matches[0]
    return None

LIGHT_EVENTS={'亮红灯','亮绿灯','熄灯'}


def resolve_events(raw,fixtures):
    valid=[]
    moving={a['actor'] for a in raw['actions']}
    for e in raw['event']:
        # 角色的完整名字优先于相似的布景名，例如「信标」与「信标底座」。
        if e['kind'] in LIGHT_EVENTS and e['target'] in moving and e['target'] not in fixtures:
            valid.append(e);continue
        name=match_fixture(e['target'],fixtures)
        if name:valid.append(dict(e,target=name));continue
        prop=(raw.get('prop') or {}).get('name')
        if e['kind']=='靠近' and (e['target'] in moving or e['target']==prop):continue
        if e['target']==prop and raw['prop']['fromActor']!=raw['prop']['toActor']:continue
        raise ValueError(f"事件 {e['kind']} 的实际场景支撑物 {e['target']!r} 未找到。请给出以下某一个完整名称 {list(fixtures)}；手持物写在 prop，普通观察或角色间接近不写 event。")
    raw['event']=valid
def fixture_kind(asset):
    name=asset['name'];kind=asset['kind']
    if kind=='其他' and re.fullmatch(r'.*(?:装卸黄线|地面黄线|地面白线|停车线|起跑线|终点线|计时线|标线)(?:[（(].*[）)])?',name):
        return '标线'
    if kind=='其他' and re.search('坐垫|圆垫|落脚垫',name):return '坐垫'
    if kind=='车' and '推车' in name:return '手推车'
    if kind=='其他' and any(k in name for k in ('登记簿','摊开的书','相册')):return '摊开的书'
    if kind=='其他' and re.search('地面|停车区地坪|路面',name.split('。')[0]):return '平台'
    if kind=='其他':
        for tag,label in [('书架','置物架'),('仓储架','置物架'),('窗洞','窗框'),('开启窗框','窗框'),('抽屉','抽屉柜')]:
            if tag in name.split('。')[0] and not (label=='窗框' and any(word in name.split('。')[0] for word in ('路面','地面','车道'))):return label
    return kind
def apply_outline(project,plan,raw,script,*,partial=False):
    project['beats']=plan['beats'];seen=set()
    kinds={a['name']:a for a in plan['cast']}
    for i,role in enumerate(project['roles']):
        info=kinds.get(role['name'],{});role['profile']=info.get('profile','人')
        color=CAT['colors'].get(info.get('colorName'))
        role['color']=color if color and color not in seen else color_for(i,seen);seen.add(role['color'])
    for idx,asset in enumerate(plan['fixtures']):
        scene=next((s for s in project['sets'] if s['name']==asset['scene']),None)
        if scene is None and partial:continue
        if scene is None:raise ValueError('拍摄时遗漏场景 '+asset['scene'])
        kind=fixture_kind(asset);default=CAT['fixtures'][kind];dims=asset['sizeMeters'] or default
        if kind=='标线' and not asset['sizeMeters'] and any(k in asset['name'] for k in ('终点线','计时线')):
            dims=[9 if any(r['profile'] in ('汽车','赛车') for r in project['roles']) else 1.6,.012,.12]
        if kind=='平台' and asset['kind']=='其他' and not asset['sizeMeters']:dims=[4,.02,8]
        if len(dims)!=3 or not all(.005<=v<=100 for v in dims):raise ValueError('明确尺寸应是宽、高、深三个正数；默认用空数组')
        block=dict(id='fixture-'+str(idx+1),name=asset['name'],kind=kind,w=dims[0],h=dims[1],d=dims[2],x=asset['x'],y=0,z=asset['z'],yaw=asset['yaw'],scale=1,source=asset['source'])
        block['sharedSize']=kind+'·'+re.split(r'[（(]',asset['name'])[0]
        if kind=='标线' and '黄线' in block['name']:block['color']='#e5bb49'
        if kind=='窗框':block['y']=.78
        scene.setdefault('blocks',[]).append(block)
    # 等本场门与附件都建完再挂门杆，以免依赖清单的先后顺序。
    explicit_sizes={(asset['scene'],asset['name']) for asset in plan['fixtures'] if asset.get('sizeMeters')}
    for scene in project['sets']:
        for block in scene.get('blocks',[]):
            mount_door_pull(block,scene['blocks'],default_size=(scene['name'],block['name']) not in explicit_sizes)
    covered=set();seen_shots=[]
    positions={c['id']:i for i,c in enumerate(plan.get('cards',[]))} if partial else {}
    last_position=None
    for s,spec in zip(project['shots'],raw['shots']):
        if partial:
            position=positions[spec['directorId']]
            if last_position is None or position!=last_position+1:seen_shots.clear()
            last_position=position
        idx=int(spec['beat'])-1
        if not 0<=idx<len(plan['beats']):raise ValueError('beat 必须是有效的节拍序号，从1开始')
        if not s.get('prop') and re.search(r'(?:把|将|拿起|捞起|递出|递给|握着)[^。；，]{0,6}(?:信封|钥匙)',s['source']):
            raise ValueError('剧本写明操作钥匙或信封，此镜必须给出实际手持道具或放置事件。')
        covered.add(idx)
        for extra in spec.get('alsoCovers',[]):
            if not 1<=int(extra)<=len(plan['beats']):raise ValueError('补充节拍序号越界')
            covered.add(int(extra)-1)
        s['tempo']=plan['beats'][idx]['tempo']
        if spec.get('perspective'):
            # 同一节拍可以先拍物件，再拍看到物件的人。每一镜都有自己的认知，不复印整段情绪。
            em=spec['perspective']
            if any(not str(em.get(k,'')).strip() for k in ('before','after','trigger','why','release','owner')) or em['view']!=spec.get('viewChoice'):
                raise ValueError('本镜情绪、所见证据或切出依据不完整')
            if em['view']=='眼睛所见' and em['owner'] not in {k for k in kinds if any(a['actor']==k for a in spec.get('actions',[]))}:
                raise ValueError(f"{spec['directorId']} 主观镜缺少「{em['owner']}」的眼位。请提供本镜观察者的站位。")
            if seen_shots and seen_shots[-1]==(idx,em['trigger'],spec['rhythm']['signal']):
                raise ValueError('连续两镜复制了同一个触发与可见动作，请具体说明后镜接到什么变化')
            seen_shots.append((idx,em['trigger'],spec['rhythm']['signal']))
            s['emotion']=dict(em);s['viewSubject']=spec.get('viewSubject','')
        elif plan['beats'][idx].get('emotion'):
            s['emotion']={**plan['beats'][idx]['emotion'],'view':spec.get('viewChoice',plan['beats'][idx]['emotion']['view']),'release':spec.get('cut','')}
            s['viewSubject']=spec.get('viewSubject','')
        fixtures=next(v for v in project['sets'] if v['id']==s['scene']).get('blocks',[])
        known={v['name'] for v in fixtures}
        for event in s['events']:
            if event['kind'] in LIGHT_EVENTS:
                for block in fixtures:
                    if block['name']==event['target']:block['signal']=True
                if event['target'] not in known:
                    emitter=next((r for r in project['roles'] if r['name']==event['target'] and
                                  any(a['actor']==r['id'] for a in s['actions'])),None)
                    if emitter:
                        emitter['signal']=True
                        continue
            if event['target'] not in known:raise ValueError('镜头的互动对象未布置：'+event['target']+'。可用 '+str(known))
    if not partial and covered!=set(range(len(plan['beats']))):raise ValueError('有剧本节拍没有进入镜头')
    lines=[line['text'] for s in project['shots'] for line in s['dialogue']]
    body=plain(script);cursor=0
    for line in lines:
        word=plain(line);at=body.find(word,cursor)
        if not word or at<0:raise ValueError('台词出现重复、改写或顺序倒置：'+line)
        cursor=at+len(word)
    if partial:return project
    spoken=plain(''.join(lines))
    for quoted in re.findall(r'[“「]([^”」\n]+)[”」]',script):
        if plain(quoted) and plain(quoted) not in spoken:raise ValueError('漏掉原文对白：'+quoted)
    return project
def shot_fields(spec):
    extra={}
    if spec.get('rhythm'):
        r=spec['rhythm']
        if not r.get('signal','').strip() or not r.get('carry','').strip():raise ValueError('节奏表须指出可见的剪点及接到下镜的内容')
        extra['rhythm']=dict(r)
    if spec.get('perspective'):extra['emotion']=dict(spec['perspective'])
    if spec.get('targetActor'):extra['targetActor']=spec['targetActor']
    return dict(**extra,beat=spec.get('beat',1),scale=spec.get('scale',spec['lens']),angle=spec.get('angle','平视'),
                cut=spec.get('cut',''),settleSeconds=max(0,min(6,spec.get('settleSeconds',0))),performance=spec.get('performance',''),support=spec.get('support','平稳'),
                events=spec.get('event',[]),dialogue=spec.get('dialogue',[]))
def camera_stage(shot,role,fixture=None):
    # 以导演选定的景别决定观看距离。小道具特写围绕真实尺寸调整镜头，而非放大道具。
    if shot.get('scale') not in ('远景','全景','中景','近景','特写'):return
    for index,cam in enumerate(shot['cameras']):
        eye=cam['eye'];aim=cam['aim'];dx,dy,dz=[v-w for v,w in zip(eye,aim)]
        if fixture and shot.get('scale')=='特写':
            aim[:]=[fixture['x'],fixture['y']+fixture['h']*fixture['scale']*.82,fixture['z']]
        if shot['lens'] not in ('过肩','俯拍','双人'):
            height=role['height'];factor={'远景':4.5,'全景':2.5,'中景':1.25,'近景':.78,'特写':.5}[shot['scale']]
            dist=max(.28,height*factor)*(1 if index==0 or shot['move'] not in ('推近','拉远') else (.76 if shot['move']=='推近' else 1.32))
            if shot.get('prop') and shot['scale']=='特写' and not fixture:
                a=next((a for a in shot['actions'] if a['actor']==shot['prop']['toActor']),shot['actions'][0])
                x,z,yaw=a['end' if index else 'start'];ang=math.radians(yaw)
                offset=height*(-.2*math.cos(ang)+.16*math.sin(ang))
                aim[:]=[x+offset,height*.53+(role['lift'] if role['float'] else 0),z+height*(.2*math.sin(ang)+.16*math.cos(ang))]
                dist=.55
            if shot['scale']=='中景' and not fixture:aim[1]=role['height']*.68+(role['lift'] if role['float'] else 0)
            old=max(.01,math.sqrt(dx*dx+dy*dy+dz*dz));dx,dy,dz=dx*dist/old,dy*dist/old,dz*dist/old
        if shot.get('angle')=='低机位':dy=-.32*math.hypot(dx,dz)
        if shot.get('angle')=='俯视':dy=.82*math.hypot(dx,dz)
        cam['eye']=[aim[0]+dx,max(.10,aim[1]+dy),aim[2]+dz]

def finish_layout(project):
    """把导演意图转为摄影机实际米制构图，尤其处理变身、汽车追拍与动作道具。"""
    lib={r['id']:r for r in project['roles']}
    for scene in project['sets']:
        same=[s for s in project['shots'] if s['scene']==scene['id']]
        # 桌面与桌上的书是两件道具。仅在剧本明写且有真实支撑面时补齐，美术可分别改尺寸。
        blocks=scene.setdefault('blocks',[])
        desk=next((f for f in blocks if f['kind']=='桌子'),None)
        title=next((word for word in ('登记簿','相册','账本','书本') if any(word in sh['source'] for sh in same)),None)
        if desk and title:
            book=next((f for f in blocks if f['kind']=='摊开的书'),None)
            if not book:
                w,h,depth=CAT['fixtures']['摊开的书']
                book=dict(id=scene['id']+'-book',name=title,kind='摊开的书',sharedSize='摊开的书·'+title,
                          x=desk['x'],z=desk['z'],yaw=desk['yaw'],scale=1,w=w,h=h,d=depth,source=next(sh['source'] for sh in same if title in sh['source']))
                blocks.append(book)
            book['y']=desk['y']+desk['h']*desk['scale'];book['supportId']=desk['id']
            for sh in same:
                if title in sh['name'] and sh['scale'] in ('特写','近景') and not sh.get('prop'):
                    sh['fixtureFocus']=book['id']
        for f in scene.get('blocks',[]):
            if f['kind']=='其他' and any(w in f['name'] for w in ('计时线','标线','终点线')):
                f.update(kind='标线',w=9 if any(r['profile'] in ('汽车','赛车') for r in lib.values()) else 1.6,h=.012,d=.12)
            if f['kind']=='平台':
                # 台面要覆盖演员真正落脚的后续路线。保持原始高度和台边，按需延长台面。
                points=[a[k][1] for s in same for a in s['actions'] for i,k in enumerate(['start','end']) if abs(a.get('groundLevels',[0,0])[i]-f['h'])<.015 and abs(a[k][0]-f['x'])<f['w']/2+.05]
                if points and f['yaw']%180==0:
                    z0=min(f['z']-f['d']/2,min(points)-.18);z1=max(f['z']+f['d']/2,max(points)+.18);f.update(z=(z0+z1)/2,d=z1-z0)
        for f in scene.get('blocks',[]):
            if '灯' in f['name'] and f['kind']=='其他':
                f.update(y=2.2,w=.28,h=.20,d=.28)
            if f['kind']=='擂台':
                for s in same:
                    for a in s['actions']:
                        if all(abs(a[k][0]-f['x'])<f['w']/2 and abs(a[k][1]-f['z'])<f['d']/2 for k in ('start','end')):
                            a.setdefault('groundLevels',[f['h'],f['h']])
            if f['kind']=='标线':
                under=next((b for b in scene.get('blocks',[]) if b['kind']=='平台' and abs(f['z']-b['z'])<=b['d']/2 and abs(f['x']-b['x'])<=b['w']/2),None)
                if under:f['y']=under['h']+.002
        apply_support_layout(scene,project['shots'],lib)
        if any(k in scene['name'] for k in ('赛道','公路','赛车测试场','试车场','赛车试验场','封闭测试场','赛车场','高速路','赛车场地','街道')) and any(lib[a['actor']]['profile'] in ('汽车','赛车') for s in same for a in s['actions']):
            pts=[a[k] for s in same for a in s['actions'] for k in ('start','end')]
            scene['road']=[min(a[0] for a in pts)-5,max(a[0] for a in pts)+5,min(a[1] for a in pts)-14,max(a[1] for a in pts)+14]
    axes={}
    for s in project['shots']:
        r=lib[s['focus']];a=next(a for a in s['actions'] if a['actor']==s['focus']);scene=next(v for v in project['sets'] if v['id']==s['scene'])
        for act in s['actions']:
            if act.get('teleport'):continue
            # 同一场长距离冲刺可以提速，两步挪位仍由实长、加速度和刹停距离限制。
            person=lib[act['actor']]
            if person['profile']=='人' and act['action']=='跑' and math.dist(act['start'][:2],act['end'][:2])>=4:
                if any(w in s['source']+' '+s.get('performance','') for w in ('冲刺','全速奔跑','奋力追赶','飞奔')):
                    act.setdefault('targetMps',min(6,person.get('runMps',5.4)))
            if lib[act['actor']]['profile'] in ('汽车','赛车') and math.dist(act['start'][:2],act['end'][:2])>12:
                # 已拆出的起步、刹停保留到实际轨迹，只为未指定的剪点补连续行驶。
                act.setdefault('enterMoving',True)
                act.setdefault('leaveMoving',True)
                act['action']='跑'
        if '脚步' in s['source'] and '传来' in s['source']:s.setdefault('soundCues',[dict(kind='脚步',at=t) for t in (.18,.42,.64)])
        if '铃响' in s['source']:s.setdefault('soundCues',[dict(kind='铃声',at=.07)])
        if s.get('settleSeconds',0)>0:
            s['camHoldOut']=min(.8,s['settleSeconds']*24/s['frames'])
        group=s.get('scale') in ('远景','全景') or s['lens']=='双人'
        tracking=s['move'] in ('横移','推近','拉远','绕拍') and math.dist(a['start'][:2],a['end'][:2])>.45
        actors=s['actions'] if group else [a];bounds=[]
        for e,k in enumerate(['start','end']):
            pts=[]
            for act in actors:
                role=lib[act['actor']];h=role['height']*act.get('scaleKeys',[1,1])[e]
                x,z,yaw=act[k];y=act.get('groundLevels',[0,0])[e]+(role['lift'] if role['float'] else 0)
                wide=role['profile'] in ('汽车','赛车')
                radius=(1.5 if wide else .19)*h
                base=.04 if group else .38 if s.get('scale')=='中景' else .61
                for side in [-1,1]:
                    pts.append((x+side*radius,y+h*base,z-side*radius))
                    pts.append((x-side*radius,y+h*.99,z+side*radius))
            if a.get('jumpHeight'):pts.append((a[k][0],max(a.get('groundLevels',[0,0]))+r['height']+a['jumpHeight'],a[k][1]))
            bounds.append(pts)
        if s['move']=='固定':bounds=[bounds[0]+bounds[1]]*2
        if tracking:s['trackingId']=s['focus']
        fixed=next((f for f in scene['blocks'] if f['id']==s.get('fixtureFocus')),None)
        if fixed:
            target=[fixed['x'],fixed['y']+fixed['h'],fixed['z']]
            s['cameras']=[dict(eye=[target[0]+.16,target[1]+.58,target[2]+.33],aim=target[:],fov=42) for _ in range(2)]
            continue
        if s.get('scale')=='特写' and s.get('prop') and not group:
            ev=next((e for e in s.get('events',[]) if e['kind'] in ('取物','放下','滑动')),None)
            f=next((b for b in scene.get('blocks',[]) if ev and b['name']==ev['target']),None)
            for i,k in enumerate(['start','end']):
                x,z,yaw=a[k];height=r['height'];ang=math.radians(yaw)
                hand=[x+height*(-.2*math.cos(ang)+.16*math.sin(ang)),height*.57+a.get('groundLevels',[0,0])[i],z+height*(.2*math.sin(ang)+.16*math.cos(ang))]
                if f:
                    target=[f['x'],f['y']+f['h']*(1 if ev['kind']=='滑动' else .6),f['z']]
                    s['cameras'][i]={'eye':[target[0]+.6,1.8,target[2]+.95],'aim':[(u+v)/2 for u,v in zip(target,hand)],'fov':40}
                else:s['cameras'][i]={'eye':[hand[0]+.35,hand[1]+.28,hand[2]+.65],'aim':hand,'fov':34}
            if s['move']=='固定':s['cameras'][1]=dict(s['cameras'][0])
            continue
        if s.get('scale')=='特写' and s['lens']=='细节' and not s.get('prop') and any(k in s['source'] for k in ('信封','钥匙')):
            raise ValueError('小道具细节镜缺少对应 prop')
        if s['lens']=='过肩' and not group:continue
        cams=[]
        for i,pts in enumerate(bounds):
            lo=[min(x[k] for x in pts) for k in range(3)];hi=[max(x[k] for x in pts) for k in range(3)]
            aim=[(u+v)/2 for u,v in zip(lo,hi)]
            if scene.get('road'):dx,dz=.94,.34
            else:
                ang=math.radians(a['start'][2]+25);dx,dz=math.sin(ang),math.cos(ang)
            if len(s['actions'])>=2 and not scene.get('road'):
                other=next(b for b in s['actions'] if b is not a)
                x=other['start'][0]-a['start'][0];z=other['start'][1]-a['start'][1]
                if math.hypot(x,z)>.2:
                    first=axes.setdefault(s['scene'],(dx,dz))
                    if dx*first[0]+dz*first[1]<0:dx,dz=-dx,-dz
            elev={'低机位':-.09,'俯视':.78}.get(s.get('angle'),.19)
            dist=max(.15,(hi[1]-lo[1])*1.8,(hi[0]-lo[0])*.99,(hi[2]-lo[2])*1.0)
            dist*=1.24 if s.get('scale')=='远景' else 1.08
            if s['move']=='推近':dist*=1.22 if i==0 else .96
            if s['move']=='拉远':dist*=.98 if i==0 else 1.45
            if s['move']=='绕拍' and i==1:dx,dz=dx*.9+dz*.435,dz*.9-dx*.435
            if s['move']=='横移' and not tracking:aim[0]+=(i-.5)*min(.9,dist*.12)
            cams.append(dict(eye=[aim[0]+dist*dx,max(.035,aim[1]+dist*elev),aim[2]+dist*dz],aim=aim,fov=40))
        s['cameras']=cams
    for sh in project['shots']:
        em=sh.get('emotion') or {}
        if em.get('view')!='眼睛所见':continue
        owner=next((r for r in lib.values() if r['name']==em['owner']),None)
        act=next((a for a in sh['actions'] if owner and a['actor']==owner['id']),None)
        if not act:continue
        target_name=sh.get('targetActor') or sh.get('viewSubject','')
        target=next((a for a in sh['actions'] if a!=act and lib[a['actor']]['name']==target_name),None)
        if sh.get('targetActor') and not target:raise ValueError('主观镜注视对象须使用本镜在场的另一位角色姓名')
        vehicle=owner['profile'] in ('汽车','赛车')
        height=owner['height']*(.78 if vehicle else .86)
        for k,cam in zip(('start','end'),sh['cameras']):
            x,z,yaw=act[k];ang=math.radians(yaw)
            eye=[x,height,z] if vehicle else [x+.07*math.sin(ang),height,z+.07*math.cos(ang)]
            if target:aim=[target[k][0],lib[target['actor']]['height']*.86,target[k][1]]
            else:aim=[x+6*math.sin(ang),height-.48,z+6*math.cos(ang)]
            cam.update(eye=eye,aim=aim,fov=73)
        rig=dict(anchor='head',actor=owner['id'],nominal=[0,height,0],eyes=True,roll=.43)
        if vehicle:rig.update(anchor='body',point=[0,.78,1.49],hideCarrier=True)
        # 主观镜若明确通过门缝看某一盏灯，瞄点应用实际信标的世界坐标；摄影机仍留在人物眼位。
        if not target and not sh.get('prop') and sh.get('scale') in ('特写','近景'):
            lights={e['target'] for e in sh.get('events',[]) if e['kind'] in LIGHT_EVENTS and e['target'] in target_name}
            scene=next(v for v in project['sets'] if v['id']==sh['scene'])
            subjects=[f for f in scene.get('blocks',[]) if f['name'] in lights]
            if len(subjects)==1:
                f=subjects[0]; sh['fixtureFocus']=f['id']
                for camera in sh['cameras']:camera['aim']=[f['x'],f['y']+f['h']*f['scale']*.5,f['z']]
        if target:rig.update(gazeActor=target['actor'],aimEndpoints=[c['aim'][:] for c in sh['cameras']])
        sh.update(viewRig=rig,trackingId=owner['id'],move='跟拍',camEase='匀速')
    return project

def frame_open_window(shot,scene):
    """导演要求把窗沿留在画底时，按窗台高度和镜头视野算出退机距离。"""
    card=shot.get('directorCard',{})
    if shot.get('viewRig',{}).get('eyes') or not re.search(r'窗沿.{0,12}(下缘|画底|底部)',card.get('blocking','')):return
    windows=[b for b in scene.get('blocks',[]) if b['kind']=='窗框']
    if not windows:return
    for cam in shot['cameras']:
        eye=cam['eye'];aim=cam['aim']
        win=min(windows,key=lambda b:math.hypot(eye[0]-b['x'],eye[2]-b['z']))
        horiz=math.hypot(eye[0]-aim[0],eye[2]-aim[2])
        if horiz<.05:continue
        nx=(eye[0]-aim[0])/horiz;nz=(eye[2]-aim[2])/horiz
        depth=(eye[0]-win['x'])*nx+(eye[2]-win['z'])*nz
        pitch=math.atan2(aim[1]-eye[1],horiz);edge=.82*math.tan(math.radians(cam['fov']/2))
        slope=math.tan(math.atan(edge)-pitch)
        if not .04<slope or not 0<depth<2 or eye[1]<=win['y']:continue
        retreat=min(1.5,max(0,(eye[1]-win['y'])/slope-depth))
        cam['eye']=[eye[0]+nx*retreat,eye[1]+math.tan(pitch)*-retreat,eye[2]+nz*retreat]
