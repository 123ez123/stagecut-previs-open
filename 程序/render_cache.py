"""每镜的画面缓存。台词与导演笔记可单独改动，影响画面的空间、速度和前场状态均参与签名。"""
from pathlib import Path
import hashlib,json,os,shutil,tempfile,re

ROOT=Path(__file__).parent
STYLE=hashlib.sha256(b'1280x720/24/mjpeg91/x264crf17'+b''.join((ROOT/n).read_bytes() for n in ('stage.js','crowd.js','closeup-props.js','whitebox.js','silhouettes.js','reaction.js','camera-path.js','camera-kits.js','coast.js','race-course.js','fixture-motion.js','keytrack.js','posebeats.js','motion.js','support-step.js','performance.js','human-facing.js','human-rig.js','blocking-facing.js','direction-intent.js','signal-transfer.js','catalog.json','package-lock.json'))).hexdigest()
def digest(data):
    return hashlib.sha256(json.dumps(data,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()
def render_keys(p):
    scenes={v['id']:digest(v) for v in p['sets']};cast={r['id']:r for r in p['roles']};damaged={};signals={};out=[]
    # 赛道由全场车辆轨迹生成，远处某镜改弯也会改变本镜里能看见的路面。
    for scene in p['sets']:
        if re.search('赛道|赛车测试场|试车场|赛车场|赛车试验场|封闭测试场',scene.get('name','')):
            vehicles={k:r for k,r in cast.items() if r.get('profile') in ('汽车','赛车')}
            paths=[[(a['actor'],a.get('start'),a.get('end'),a.get('via'),a.get('teleport'),a.get('scaleKeys'),a.get('takeKeys'))
                    for a in s['actions'] if a['actor'] in vehicles] for s in p['shots'] if s['scene']==scene['id']]
            dims=[[r['id'],r.get('height'),r.get('widthScale'),r.get('depthScale')] for r in vehicles.values()]
            scenes[scene['id']]=digest([scenes[scene['id']],paths,dims])
    inherited={};wheel_history={};frame=0
    crowd_scenes={v['id'] for v in p['sets'] if v.get('crowds')}
    for i,s in enumerate(p['shots']):
        if i==0 or p['shots'][i-1]['scene']!=s['scene']:inherited.clear()
        if i==0 or p['shots'][i-1]['scene']!=s['scene'] or s.get('jumpCut') or s.get('continuityBreak'):
            wheel_history.clear()
        # 轮辐从前镜接着转：改远处前镜的倒车路程，也要重算之后看得见这辆车的镜头。
        cars=[a for a in s['actions'] if cast[a['actor']].get('profile') in ('汽车','赛车') and not cast[a['actor']].get('model')]
        origins=[wheel_history.get(a['actor']) for a in cars]
        neighbors=[]
        for j in (i-1,i+1):
            other=p['shots'][j] if 0<=j<len(p['shots']) else {}
            neighbors.append([other.get('frames'),other.get('actions')] if other.get('scene')==s['scene'] else None)
        pending=damaged.setdefault(s['scene'],set())
        lights=signals.setdefault(s['scene'],{})
        lights.update(s.get('entrySignals',{}))
        paint={k:v for k,v in s.items() if k not in ('dialogue','name','source','entry','exit','intent','review','performance','cut','aiContext','repairNote','soundCues','tempo','beat','colorTag','directorCard','repairLocks')}
        prop=s.get('prop') or {};prop_id=prop.get('id') or prop.get('name') or '钥匙'
        size=next((v['scale'] for v in p.get('propSizes',[]) if v['id']==prop_id),1) if prop else None
        crowd_frame=s.get('crowdStartFrame',frame) if s['scene'] in crowd_scenes else None
        out.append(digest([STYLE,paint,s.get('source'),s.get('performance'),s.get('intent'),s.get('entry'),s.get('exit'),p.get('script') if prop else None,scenes[s['scene']],[cast[a['actor']] for a in s['actions']],size,neighbors,sorted(pending),lights,inherited,crowd_frame,origins]))
        for a in cars:
            motion=[a.get(k) for k in ('start','end','via','groundLevels','liftKeys','scaleKeys','takeKeys','teleport','rideOn')]
            wheel_history[a['actor']]=digest([wheel_history.get(a['actor']),motion])
        frame+=s['frames']
        for key,poses in (s.get('fixtureKeys') or {}).items():
            if poses and key in s.get('fixtureCarry',[]):inherited[key]=poses[-1][1:]
            elif poses:inherited.pop(key,None)
        colors={'亮绿灯':'green','亮红灯':'red','熄灯':'off'}
        for e in sorted((e for e in s.get('events',[]) if e['kind'] in colors),key=lambda e:e.get('at',0)):
            lights[e['target']]=colors[e['kind']]
        pending.update(e['target'] for e in s.get('events',[]) if e['kind']=='损坏')
    return out
def remember(path,source):
    if path.exists():return
    path.parent.mkdir(exist_ok=True,parents=True)
    # 缓存使用独立副本；剪辑师替换交付目录里的片段不会改坏缓存。
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as handle:temp=Path(handle.name)
    try:shutil.copyfile(source,temp);os.replace(temp,path)
    finally:temp.unlink(missing_ok=True)
