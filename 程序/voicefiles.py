"""输出可移动的逐句对白。每句保留完整录音，XML 的 in/out 负责首尾裁剪。"""
import math,re,wave
from pathlib import Path
from array import array
from xml.etree import ElementTree as ET

SPF=2000  # 48 kHz / 24 帧。时间线位置用帧，处理声音时才换算到采样点。

def dialogue_events(project):
    """原工程保留相对入点。脱钩后使用整集绝对帧，跨剪点时由同一句源录音连续读出。"""
    events=[]
    duration=sum(s['frames'] for s in project['shots'])
    offset=0
    for i,shot in enumerate(project['shots']):
        for j,line in enumerate(shot.get('dialogue',[])):
            if not line.get('clip'):
                raise ValueError('对白尚未生成：'+line['text'][:24])
            full=math.ceil(line['samples']/SPF)
            head=line.get('trimHead',0)
            tail=line.get('trimTail',0)
            start=line.get('timelineFrame',offset+line.get('frame',0))
            if type(start) is not int or any(type(n) is not int or n<0 for n in (head,tail)) or head+tail>=full or not -48<=float(line.get('gainDb',0))<=12:
                raise ValueError('对白的入点、裁剪或音量无效：'+line['text'][:28])
            # 工程缩短后保留源录音和原始绝对位置，播放和 XML 同时以当前画面结尾为界。
            end=min(duration,start+full-head-tail)
            # 锚定后镜的提前对白可能在删镜后越过零帧。只裁掉片头外的采样，保留工程中的原始偏移。
            if start<0:
                head+=-start
                start=0
            if end>start:
                events.append(dict(i=i,j=j,line=line,head=head,full=full,start=start,end=end,
                                   track=line.get('track') or line['speaker'],file=filename(i,j,line)))
        offset+=shot['frames']
    return sorted(events,key=lambda e:e['start'])


def writewav(path,data):
    with wave.open(str(path),'wb') as part:
        part.setparams((1,2,48000,0,'NONE',''));part.writeframes(data.tobytes())

def filename(i,j,line):
    # Resolve 的 XML 导入会显示磁盘文件名，所以将角色和台词放进文件名，序号保证唯一。
    def label(value,limit):return re.sub(r'[^\w\u3400-\u9fff-]+','',value)[:limit]
    return f"{i+1:03d}-{j+1:03d}_{label(line['speaker'],14)}_{label(line['text'],20)}.wav" 

def prepare_line(folder,event,voice):
    line=event['line']
    gain=10**(float(line.get('gainDb',0))/20)
    pcm=voice[:line['samples']]
    if gain!=1:
        pcm=array('h',(max(-32768,min(32767,round(v*gain))) for v in pcm))
    pcm.extend(array('h',[0])*(event['full']*SPF-len(pcm)))
    writewav(folder/event['file'],pcm)

def append_tracks(media,project,final,names,child,rate):
    audio=child(media,'audio');child(audio,'numOutputChannels',1)
    lanes={};cursor=0
    def add(track,path,title,uid,source,at,offset,length,enabled=True):
        clip=ET.SubElement(track,'clipitem',id='aud-'+uid);child(clip,'name',title);child(clip,'enabled','TRUE' if enabled else 'FALSE');child(clip,'duration',source);rate(clip)
        for k,v in [('start',at),('end',at+length),('in',offset),('out',offset+length)]:child(clip,k,v)
        f=ET.SubElement(clip,'file',id='snd-'+uid);child(f,'name',path.name);child(f,'pathurl',path.as_uri());rate(f);child(f,'duration',source)
        a=child(child(f,'media'),'audio');ch=child(a,'samplecharacteristics');child(ch,'depth',16);child(ch,'samplerate',48000);child(a,'channelcount',1)
        st=child(clip,'sourcetrack');child(st,'mediatype','audio');child(st,'trackindex',1)
    for e in dialogue_events(project):
        line=e['line'];at=e['start'];end=e['end']
        group=lanes.setdefault(e['track'],[])
        lane=next((v for v in group if v[1]<=at),None)
        if lane is None:
            t=child(audio,'track');child(t,'name',e['track']);lane=[t,0];group.append(lane)
        lane[1]=end
        add(lane[0],final/'逐句对白'/e['file'],line['speaker']+' · '+line['text'],
            f"{e['i']}-{e['j']}",e['full'],at,e['head'],end-at,not line.get('muted'))
    if project.get('audioMode')!='dialogue-only':
        t=child(audio,'track');child(t,'name','环境与音效');cursor=0
        for i,(s,n) in enumerate(zip(project['shots'],names)):
            add(t,final/'音效'/(Path(n).stem+'.wav'),'环境与音效 · '+s['id'],'bed-'+str(i),s['frames'],cursor,0,s['frames']);cursor+=s['frames']
