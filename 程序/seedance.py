"""把精剪素材直接封装成干净的模型参考片，并从这一版工程生成逐镜说明。"""
from pathlib import Path
import subprocess
from directing import color_name
from voicefiles import dialogue_events

def position(mark):
    if not mark.get('visible'):
        return '参考点在画外'
    x=mark['x']
    return '画面左侧' if x<-.28 else '画面右侧' if x>.28 else '画面中间'

def emotion_lines(shot):
    em=shot.get('emotion')
    if not em:return []
    return [f"情绪视点　跟随{em['owner']}，从{em['before']}到{em['after']}。",f"触发　{em['trigger']}。",f"摄影　{em['view']}。{em['why']}",f"离开本镜　{em['release']}。"]

def prompt(project,shot,observed,speeds):
    roles={r['id']:r for r in project['roles']}
    scene=next(s['name'] for s in project['sets'] if s['id']==shot['scene'])
    rows=['参考视频负责构图、遮挡先后、人物路线、转向、停顿和摄影机运动。角色造型、材质、光线采用另附定妆图与场景图。根据剧本生成自然的肢体表演；把色块、深色朝向标记与持物接点替换为成片角色及道具。','',
          f"场景　{scene}。镜头长 {shot['frames']/24:.2f} 秒。景别意图为{shot.get('scale',shot['lens'])}（{shot['lens']}），运镜意图为{shot['move']}；实际轨迹以视频为准。",
          '原文　'+shot['source'],'本镜重点　'+shot['intent']]
    rows.extend(v for v in [shot.get('cut'),shot.get('performance')] if v)
    rows.extend(emotion_lines(shot))
    rows.append('角色映射　'+'，'.join(color_name(roles[a['actor']]['color']).removesuffix('色')+'色块对应'+roles[a['actor']]['name'] for a in shot['actions']))
    if shot.get('support','平稳')!='平稳':rows.append('摄影机支撑　'+shot['support']+'，保留画面可读性。')
    for line in shot.get('dialogue',[]):
        if line.get('throughCut'):
            rows.append(f"跨剪点对白　{line['speaker']}，完整原句为“{line['text']}”。本镜只同步所附音频中实际出现的部分。")
        else:rows.append(f"{line.get('frame',0)/24:.2f} 秒　{line['speaker']}说“{line['text']}”。")
    for event in shot.get('events',[]):rows.append(f"{event['at']*shot['frames']/24:.2f} 秒　{event['kind']} · {event['target']}。")
    if project.get('audioMode')!='dialogue-only':
        for cue in shot.get('soundCues',[]):rows.append(f"参考声　{cue['at']*(shot['frames']-1)/24:.2f} 秒　{cue['kind']}。")
    for part in shot.get('closeupProps',[]):
        rows.append(f"局部取景　{part['name']}仅在本镜作为白模位置和轮廓参考。")
    if shot.get('trackingId') in roles:rows.append('摄影机跟随　'+roles[shot['trackingId']]['name']+'。')
    for a in shot['actions']:
        r=roles[a['actor']]
        marks=[m[a['actor']] for m in observed if a['actor'] in m]
        route=' → '.join(position(m) for m in marks)
        action='悬浮移动' if r['float'] and a['action'] in ('走','跑') else a['action']
        if r.get('profile') in ('汽车','赛车') and a['action'] in ('跑','走'):action='行驶'
        cue=shot.get('fieldCue') or {}
        if cue and r['id']==cue.get('person'):
            if 'blast' in cue:action='能量到达后被弹开、触地、滑停'
            elif cue.get('rub'):action='擦过灼痛处并撑起身，脸转回车身'
            elif cue.get('touch') and cue['touch'][0]<0:action='留在原地，双掌持续按住转侧的车身'
            elif cue.get('touch'):action='从第二落点跑回，减速后双掌压住左侧外壳'
        if cue and cue.get('assist')==r['id']:action='到第一落点俯身扶住对方'
        note=f"{r['name']}（参考色 {r['color']}）　{action}。"
        if fx:=a.get('teleport'):
            note+=f" 第{min(shot['frames']-1,fx['frame'])}帧由出发点直接切换到落点，两点之间没有行进过程。"
        if fx:=a.get('elastic'):
            note+=f" 第{fx['frame']}帧压低约{round(fx['amount']*100)}%，用{fx['attack']}帧蓄力，随后在{fx['release']}帧内回弹{fx.get('bounces',1)}次并回到原形。"
        m=speeds.get(a['actor'])
        if m and m['distance']>.005:
            if a['action']=='跑' and m['label']=='短距起动':note=f"{r['name']}（参考色 {r['color']}）　短距离起动后到位。"
            opening='入镜时已在移动，' if (m.get('entry',0)>.01 or a.get('enterMoving') is True) else f"约 {m['begin']:.2f} 秒起动，"
            note+=opening+f"沿路线移动 {m['distance']:.2f} 米，用时 {m['time']:.2f} 秒，峰值约 {m['peak']:.2f} 米/秒。"
        elif m and a['action'] in ('走','跑'):note=f"{r['name']}（参考色 {r['color']}）　保持原位。"
        size=a.get('scaleKeys',[1,1]);start,end=[r['height']*v for v in size]
        if abs(start-end)>.001:note+=f"本镜体型从 {start:g} 米变到 {end:g} 米。"
        elif r.get('model'):note+='保持自带模型在参考画面中的比例。'
        elif r.get('profile') in ('汽车','赛车'):note+=f"车体标定约长 {start*2.993*r.get('depthScale',1):.2f} 米、宽 {start*1.226*r.get('widthScale',1):.2f} 米、高 {start:.2f} 米。"
        else:note+=f"本镜角色身高 {start:g} 米。"
        if a.get('jumpHeight'):note+=f"从 {a.get('groundLevels',[0,0])[0]:g} 米高处起跳，落于 {a.get('groundLevels',[0,0])[1]:g} 米高的支撑面。"
        if route:note+='首、中、尾位置为 '+route+'。'
        if r['float']:note+=f"保持悬浮，基础离地 {r['lift']:g} 米。"
        if any(a.get('look',[])) or any(a.get('lookUp',[])):note+='按头部面片所示视线转头。'
        if any(a.get('lean',[])) or any(a.get('bank',[])):note+='保留躯干倾向。'
        rows.append(note)
    prop=shot.get('prop')
    if prop and (prop.get('transferMode')=='signal' or (prop.get('transferMode')!='physical' and shot.get('communicationSignal'))):
        if prop.get('fromActor')!=prop.get('toActor'):
            rows.append((prop.get('name') or '无线信号')+'通过发送灯和接收灯确认。')
    elif prop and not prop.get('offscreen'):
        name=prop.get('name') or '钥匙'
        scale=next((item['scale'] for item in project.get('propSizes',[]) if item['id']==(prop.get('id') or name)),1)
        nominal={'环形':.06,'信封':.22,'盒子':.16,'光点':.16}.get(prop.get('shape','环形'))
        if nominal:rows.append(f'{name}的简模最长边约 {nominal*scale:g} 米。')
        owners=[roles.get(prop.get(k),{}).get('name','') for k in ('fromActor','toActor')]
        if prop.get('restOn'):rows.append(name+'停在'+prop['restOn']+'上。')
        elif any(e['kind']=='滑动' for e in shot.get('events',[])):rows.append(owners[0]+'沿桌面把'+name+'推向'+owners[1]+'。')
        else:rows.append(name+'由'+owners[0]+('持有。' if owners[0]==owners[1] else f"在约 {prop.get('at',.5)*shot['frames']/24:.2f} 秒交给{owners[1]}。"))
    rows.extend(['接入　'+shot['entry'],'切出　'+shot['exit']])
    return '\n'.join(rows)+'\n'

def package(project,names,folder,ffmpeg,observations,speeds):
    ref=folder/'Seedance参考';ref.mkdir(exist_ok=True)
    events=dialogue_events(project);start=0
    for shot,name in zip(project['shots'],names):
        stem=Path(name).stem
        # 同一条已验收视频流只换外层容器，预览、精剪与生成参考共用同一套帧。
        subprocess.run([ffmpeg,'-v','error','-y','-i',str(folder/'镜头'/name),'-map','0:v:0','-c','copy','-movflags','+faststart',str(ref/(stem+'.mp4'))],check=True)
        end=start+shot['frames'];heard=[]
        for event in events:
            line=event['line']
            if line.get('muted') or event['start']>=end or event['end']<=start:continue
            heard.append(dict(line,frame=max(0,event['start']-start),
                              throughCut=line.get('throughCut') or event['start']<start or event['end']>end))
        start=end
        (ref/(stem+'.txt')).write_text(prompt(project,dict(shot,dialogue=heard),observations.get(shot['id'],[]),speeds.get(shot['id'],{})),encoding='utf8')
    (ref/'角色颜色对照.txt').write_text('\n'.join(color_name(r['color'])+'　'+r['color']+'　'+r['name'] for r in project['roles']),encoding='utf8')
    listing=folder/'拼接清单.tmp'
    # MOV 容器的毫秒时长会累积舍入误差。按镜头的真实帧数告诉 concat 何时切到下一段。
    listing.write_text(''.join(f"file '镜头/{name}'\nduration {shot['frames']/24:.9f}\n" for name,shot in zip(names,project['shots'])),encoding='utf8')
    subprocess.run([ffmpeg,'-v','error','-y','-f','concat','-safe','0','-i',str(listing),'-c','copy','-bsf:v','setts=pts=round(PTS*TB*24)/(24*TB):dts=round(DTS*TB*24)/(24*TB):duration=1/(24*TB)','-movflags','+faststart',str(folder/'全片预览.mp4')],check=True)
    listing.unlink()
    (ref/'使用方法.txt').write_text('选择一个镜号的 MP4 作为视频或灰模参考，打开同名 TXT，配合你的角色定妆图和美术场景图，在 Seedance 所用界面关联这些素材。按实际素材顺序填写对应引用。一次交给模型的长度和参考数量以该入口为准。全片预览用于核对剪点。本目录主 MP4 带参考混音，可在「静音版」选择同编号的纯画面。在导出包的「对白」目录可找到同镜号的独立 WAV。\n',encoding='utf8')
