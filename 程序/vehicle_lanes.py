"""只对新排演里的直线并行车道求间距。复杂路况留给真实几何逐帧复核。"""
from itertools import combinations
import math
import re

VEHICLES = {'赛车', '汽车'}
CONTACT = re.compile(r'追尾|碰撞|撞上|相撞|擦撞|撞击|撞向|撞车|碰擦|顶推|拖曳|并线|换道|变道|漂移|交叉驶|碰到车|接驳对接')
TIMES = (0, .25, .5, .75, 1)


def dot(a, b):
    return a[0]*b[0]+a[1]*b[1]


def basis(yaw):
    a = math.radians(yaw)
    return (math.cos(a), -math.sin(a)), (math.sin(a), math.cos(a))


def footprint(action, role, t, shift=(0, 0)):
    a, b = action['start'], action['end']
    x, z = (a[i]+(b[i]-a[i])*t+shift[i] for i in range(2))
    yaw = a[2]+((b[2]-a[2]+180) % 360-180)*t
    scales = action.get('scaleKeys', (1, 1))
    h = role['height']*(scales[0]+(scales[1]-scales[0])*t)
    ground = action.get('groundLevels', (0, 0))
    y = ground[0]+(ground[1]-ground[0])*t+(role.get('lift', 0) if role.get('float') else 0)
    vehicle = role.get('profile') in VEHICLES
    # 尺寸来自 Stage 的无模型白模。用真实车壳长宽计算横向净距；普通人只作为保守避让区。
    return ((x,z), basis(yaw), (.675 if vehicle else .155)*h*role.get('widthScale',1),
            (1.497 if vehicle else .11)*h*role.get('depthScale',1), y, y+h)


def radius(box, axis):
    return abs(dot(box[1][0],axis))*box[2]+abs(dot(box[1][1],axis))*box[3]


def intersects(a,b,margin=0):
    if min(a[5],b[5])-max(a[4],b[4]) <= .035:return False
    delta = (a[0][0]-b[0][0],a[0][1]-b[0][1])
    return all(abs(dot(delta,axis)) < radius(a,axis)+radius(b,axis)+margin for axis in (*a[1],*b[1]))



def swept_lane(a, b):
    # 直线车道的整条扫掠走廊。即使一镜跨过一百米，中途一根细柱也不能从采样间隙漏过。
    delta=(b[0][0]-a[0][0],b[0][1]-a[0][1])
    center=((a[0][0]+b[0][0])/2,(a[0][1]+b[0][1])/2)
    return (center,a[1],max(a[2],b[2])+abs(dot(delta,a[1][0]))/2,
            max(a[3],b[3])+abs(dot(delta,a[1][1]))/2,min(a[4],b[4]),max(a[5],b[5]))

def straight(rows):
    a0=rows[0]
    normal, forward=basis(a0['start'][2])
    origin=a0['start']
    for a in rows:
        # 沿一根直线平移全部首尾帧；任何拐弯、侧滑、变形或手画轨迹都不自行改。
        if any(a.get(k) for k in ('via','takeKeys','teleport','elastic','rideOn','mount','dismount','jumpHeight','poseCues','scaleKeys')):return None
        for x,z,yaw in (a['start'],a['end']):
            if dot(forward,basis(yaw)[1])<.999 or abs(dot((x-origin[0],z-origin[1]),normal))>.12:return None
    return normal


def scene_lanes(scene, shots, roles):
    rows={}
    for s in shots:
        for a in s['actions']:rows.setdefault(a['actor'],[]).append(a)
    vehicles=[i for i in rows if roles[i].get('profile') in VEHICLES]
    obstacles=[]
    for b in scene.get('blocks',[]):
        if b['kind']=='标线':continue
        k=b.get('scale',1)
        obstacles.append(((b['x'],b['z']),basis(b.get('yaw',0)),b['w']*k/2,b['d']*k/2,b.get('y',0),b.get('y',0)+b['h']*k))
    adjusted=[]
    for left,right in combinations(vehicles,2):
        pair={left,right}
        together=[s for s in shots if pair.issubset(a['actor'] for a in s['actions'])]
        if not together or any(CONTACT.search(s.get('source','')) for s in together):continue
        if any(roles[i].get('float') or roles[i].get('model') or roles[i].get('silhouette') for i in pair):continue
        nl,nr=(straight(rows[i]) for i in (left,right))
        if not nl or not nr or abs(dot(nl,nr))<.999:continue
        # 优先保留演员看向、交互、跟拍或乘坐的车；只调整做空间陪衬的一条平行线路。
        def camera_anchor(i):
            return any(s.get('focus')==i or s.get('trackingId')==i or i in (s.get('viewRig',{}).get('actor'),s.get('viewRig',{}).get('gazeActor')) or
                       any(a.get('rideOn')==i for a in s['actions']) for s in shots)
        for moving,fixed,norm in ((left,right,nl),(right,left,nr)):
            if camera_anchor(moving):continue
            samples=[]
            for s in together:
                by={a['actor']:a for a in s['actions']}
                for t in TIMES:samples.append((footprint(by[moving],roles[moving],t),footprint(by[fixed],roles[fixed],t)))
            if not any(intersects(a,b,-.06) for a,b in samples):continue
            sides=[dot((a[0][0]-b[0][0],a[0][1]-b[0][1]),norm) for a,b in samples]
            if min(sides)*max(sides)<0 or max(map(abs,sides))<.05:continue
            sign=1 if sum(sides)>0 else -1
            offset=max(radius(a,norm)+radius(b,norm)+.14-sign*side for (a,b),side in zip(samples,sides))
            if not .01<offset<=3:continue
            # 有挡在新车道上的物体时逐步再外移，不能换到另一侧破坏导演的前后景关系。
            def safe(shift):
                for s in shots:
                    action=next((a for a in s['actions'] if a['actor']==moving),None)
                    if not action:continue
                    sweep=swept_lane(footprint(action,roles[moving],0,shift),footprint(action,roles[moving],1,shift))
                    if any(intersects(sweep,o,.03) for o in obstacles):return False
                    for t in TIMES:
                        new=footprint(action,roles[moving],t,shift)
                        others=[footprint(a,roles[a['actor']],t) for a in s['actions'] if a['actor']!=moving]
                        if any(intersects(new,o,.03) for o in others):return False
                return True
            chosen=None
            for step in range(13):
                d=offset+step*.2
                if d>3:break
                shift=(round(norm[0]*d*sign,4),round(norm[1]*d*sign,4))
                if safe(shift):
                    chosen=shift
                    break
            if chosen is None:continue
            shift=chosen
            for a in rows[moving]:
                for key in ('start','end'):
                    for axis in (0,1):a[key][axis]+=shift[axis]
            adjusted.append(dict(actor=moving,relativeTo=fixed,dx=shift[0],dz=shift[1]))
            break
    return adjusted


def separate_parallel_lanes(project):
    roles={r['id']:r for r in project['roles']}
    for scene in project['sets']:
        changes=scene_lanes(scene,[s for s in project['shots'] if s['scene']==scene['id']],roles)
        if changes:scene['laneCorrections']=changes
