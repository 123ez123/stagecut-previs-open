"""新排演的布景接触。尺寸来自已建平台或门，动作只在原文能对应到本人时修正。"""
import math
import re


def door_pull(name):
    # 道闸横杆、路边栏杆也叫「杆」，不能自行贴到门上。
    return bool(re.search(r'(?:门(?:杆|把(?:手)?|拉手|推杆)|推门横杆|防火门逃生推杆)$', name))


def mount_door_pull(block, blocks, *, default_size):
    if block.get('kind') != '其他' or not door_pull(block['name']):
        return
    doors = [b for b in blocks if b.get('kind') == '门' and
             math.hypot(b['x']-block['x'], b['z']-block['z']) <= b['w']*.6+.2]
    if len(doors) != 1:
        return
    door = doors[0]
    # 门正面沿本地 Z。模型给出的门杆中心决定在哪侧；两侧无法辨别时保留原方位。
    rad = math.radians(door['yaw'])
    normal = (math.sin(rad), math.cos(rad))
    side = (block['x']-door['x'])*normal[0]+(block['z']-door['z'])*normal[1]
    if abs(side) < .001:
        return
    if default_size:
        bar = block['name'].endswith('杆')
        block.update(w=round(door['w']*(.6 if bar else .16), 3), h=.038, d=.045)
    # 同一个实体留在门上；门框内部是空的，门杆要位于门扇的可触高度。
    side = math.copysign((door['d']+block['d'])/2+.015, side)
    tangent = 0 if block['name'].endswith('杆') else math.copysign(door['w']*.36,
                       (block['x']-door['x'])*normal[1]-(block['z']-door['z'])*normal[0])
    block.update(x=door['x']+side*normal[0]+tangent*normal[1],
                 z=door['z']+side*normal[1]-tangent*normal[0],
                 y=door.get('y',0)+door['h']*.48, yaw=door['yaw'])


def local_xz(deck, point):
    a=math.radians(deck['yaw'])
    x,z=point[0]-deck['x'],point[1]-deck['z']
    return x*math.cos(a)-z*math.sin(a), x*math.sin(a)+z*math.cos(a)


def on_deck(deck,point):
    x,z=local_xz(deck,point);k=deck.get('scale',1)
    return abs(x)<deck['w']*k/2-.015 and abs(z)<deck['d']*k/2-.015


def floor_stop(deck, start, end, radius):
    """只截短一条明确要在台前停下的直线路径，找出足够容纳白模的首个接触点。"""
    u=local_xz(deck,start);v=local_xz(deck,end);k=deck.get('scale',1)
    half=(deck['w']*k/2+radius,deck['d']*k/2+radius)
    if all(abs(x)<=h for x,h in zip(u,half)) or any(abs(x)>h for x,h in zip(v,half)):
        return None
    enter=0
    for x,y,h in zip(u,v,half):
        if abs(y-x)>.0001:
            enter=max(enter,min((-h-x)/(y-x),(h-x)/(y-x)))
    if not 0<enter<1:return None
    return [start[i]+enter*(end[i]-start[i]) for i in range(2)]


def plain_action(action):
    return not any(action.get(k) for k in ('rideOn','jumpHeight','teleport','elastic','takeKeys','takeWindow','mount','dismount','via'))


def apply_support_layout(scene,shots,roles):
    """优先保留所有横向位置和机位。仅处理同场明确的台上承重或台前停止，不推断楼梯。"""
    for deck in scene.get('blocks',[]):
        if deck['kind'] not in ('平台','擂台') or deck['h']*deck.get('scale',1)<.08:continue
        if any(deck['id'] in s.get('fixtureKeys',{}) for s in shots):continue
        name=re.escape(deck['name']);top=deck.get('y',0)+deck['h']*deck.get('scale',1)
        for actor,role in roles.items():
            if role.get('float') or role.get('model') or role.get('silhouette') or role.get('profile','人')!='人':continue
            person=re.escape(role['name'])
            occupied=re.compile(person+r'(?:正|仍|已经|一直)?(?:站|立|坐|蹲)(?:在|于|上了?)'+name+r'(?!前|后|下|旁|外|边上?的地面)|'+person+r'(?:正|仍)?(?:站|立|坐|蹲)(?:着)?的'+name)
            approach=re.compile(person+r'(?:慢慢|快步|一步步|逐渐)?(?:走|跑|来到|走到|跑到|停|站|停在|走向|靠近)(?:到|向|至|在)?'+name+r'(?:的)?(?:前(?:方)?|外(?:侧)?|旁(?:边)?|边缘前)')
            prev=None
            for s in shots:
                if (s.get('scene')!=scene['id'] or s.get('jumpCut') or s.get('continuityBreak')
                        or re.search(r'蒙太奇|时间跳跃|有意跳切',str(s.get('cut',''))+str(s.get('entry','')))):
                    prev=None
                    if s.get('scene')!=scene['id']:continue
                act=next((a for a in s['actions'] if a['actor']==actor),None)
                if not act or not plain_action(act):
                    prev=None;continue
                text=s.get('source','')
                start,end=act['start'],act['end'];original=end[:2]
                levels=list(act.get('groundLevels',[0,0]))
                connected=prev and math.dist(start[:2],prev[0])<=.015
                if connected:
                    if math.dist(start[:2],end[:2])<=.015:end[:2]=prev[1]
                    start[:2]=prev[1]
                    if prev[2] is not None:levels[0]=prev[2]
                explicit=bool(occupied.search(text))
                if explicit and on_deck(deck,start):levels[0]=top
                if explicit and on_deck(deck,end):levels[1]=top
                if (connected and prev[2] is not None and levels[0]==top and on_deck(deck,start) and on_deck(deck,end)):
                    levels[1]=top
                # 原文要求台前止步且没有上台动作；同一坐标的后镜起点会继承修正。
                if approach.search(text) and not explicit and not any(levels) and not re.search('撞|穿过|踏上|登上|跃上|爬上',text):
                    radius=.2*role['height']*max(role.get('widthScale',1),role.get('depthScale',1))+.025
                    stop=floor_stop(deck,start,end,radius)
                    if stop:end[:2]=stop
                if ((explicit or connected and prev[2] is not None) and on_deck(deck,start)
                        and not on_deck(deck,end) and abs(levels[0]-top)<.015
                        and 0<levels[0]-levels[1]<=min(.65,role['height']*.4)):
                    act['walkOffSupport']=deck['id']
                if any(levels):act['groundLevels']=levels
                supported=top if on_deck(deck,end) and abs(levels[1]-top)<.015 else None
                prev=(original,end[:2],supported) if supported is not None or original!=end[:2] else None


def platform_brief(fixtures, scenes, catalog):
    """把真实台边坐标发给排演器，减少仅凭道具名称把人和车塞入台体的情况。"""
    import json
    decks=[]
    for f in fixtures:
        if f.get('scene') not in scenes or f.get('kind') not in ('平台','擂台'):continue
        size=f.get('sizeMeters') or catalog['fixtures'][f['kind']]
        if len(size)!=3 or size[1]<.08:continue
        w,h,d=size;a=math.radians(f['yaw']);c,s=math.cos(a),math.sin(a)
        corners=[[round(f['x']+dx*c+dz*s,3),round(f['z']-dx*s+dz*c,3)]
                 for dx,dz in ((-w/2,-d/2),(w/2,-d/2),(w/2,d/2),(-w/2,d/2))]
        decks.append({'场次':f['scene'],'实体台面':f['name'],'顶部Y米':h,'台边XZ米':corners})
    if not decks:return ''
    return ('\n本批实际台面尺寸与四角如下。明确站在台面的人，用真实台面高度写 ground0/ground1。'
            '地面行人、车轮及箱车都要留在台边外，考虑实体半宽。到台前停止、新机位看同一动作都沿用该落点。'
            '必须上下高台时，请在画面内安排可通过的阶梯、坡道或剧本原有的跳落，再给每段可到达的坐标；'
            '不要用从零到台高的缓慢升降穿过台体。'+json.dumps(decks,ensure_ascii=False))
