"""在昂贵渲染前检查剪辑输入；公开交付目录前，逐项核对 XML 与实际文件。"""
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import url2pathname
from xml.etree import ElementTree as ET
import json
import subprocess
import wave

from voicefiles import dialogue_events, SPF


def preflight_inputs(project):
    events=dialogue_events(project)
    return dict(shots=len(project['shots']),frames=sum(s['frames'] for s in project['shots']),dialogue=len(events))


def resolve_file(url,final,temp):
    u=urlsplit(url or '')
    if u.scheme!='file' or u.netloc or u.query or u.fragment:
        raise ValueError('时间线包含无效的本机素材路径。')
    try:
        # Windows 的 file:///C:/... 需要还原盘符，不能直接把 URL 中的斜线当本机路径。
        relative=Path(url2pathname(u.path)).resolve().relative_to(final.resolve())
        actual=(temp/relative).resolve()
        actual.relative_to(temp.resolve())
    except ValueError:
        raise ValueError('时间线素材须位于当前交付包内。') from None
    if not actual.is_file() or actual.stat().st_size==0:
        raise ValueError('时间线引用的素材不存在：'+relative.name)
    return actual


def integers(clip,keys):
    try:return tuple(int(clip.findtext(key)) for key in keys)
    except (TypeError,ValueError):raise ValueError('时间线包含无效的帧号。') from None


def check_timeline(project,xml,final,temp,ffprobe):
    expected=preflight_inputs(project)
    s=ET.fromstring(xml).find('sequence')
    if s is None or integers(s,['duration','rate/timebase'])!=(expected['frames'],24):
        raise ValueError('导出时间线的帧率或总帧数与工程不符。')
    picture=s.findall('media/video/track/clipitem')
    sound=s.findall('media/audio/track')
    if len(picture)!=expected['shots']:
        raise ValueError('导出时间线的画面剪辑数量与工程不符。')
    cursor=0
    for original,clip in zip(project['shots'],picture):
        length=original['frames']
        start,end,inpoint,outpoint=integers(clip,['start','end','in','out'])
        if (start,end,inpoint,outpoint)!=(cursor,cursor+length,0,length):
            raise ValueError('时间线画面有意外间隙或帧号错误：'+original['id'])
        resolve_file(clip.findtext('file/pathurl'),final,temp)
        cursor=end
    count=0
    for track in sound:
        last=0
        for clip in track.findall('clipitem'):
            start,end,offset,out=integers(clip,['start','end','in','out'])
            if not (last<=start<end<=expected['frames'] and 0<=offset<out and out-offset==end-start):
                raise ValueError('时间线对白或效果轨有重叠/越界：'+(track.findtext('name') or '音轨'))
            actual=resolve_file(clip.findtext('file/pathurl'),final,temp)
            with wave.open(str(actual),'rb') as stream:
                if (stream.getframerate(),stream.getnchannels(),stream.getsampwidth())!=(48000,1,2) or stream.getnframes()<out*SPF:
                    raise ValueError('时间线音频格式或采样长度不符：'+actual.name)
            last=end;count+=1
    minimum=expected['dialogue']+(0 if project.get('audioMode')=='dialogue-only' else expected['shots'])
    if count!=minimum:raise ValueError('时间线未包含全部应该保留的声音片段。')
    source=temp/'全片预览.mp4'
    data=json.loads(subprocess.check_output([ffprobe,'-v','error','-select_streams','v:0','-show_entries',
        'stream=width,height,r_frame_rate,nb_frames','-of','json',str(source)],timeout=45))
    stream=next(iter(data.get('streams',[])),{})
    if (stream.get('width'),stream.get('height'),stream.get('r_frame_rate'),str(stream.get('nb_frames')))!=(1280,720,'24/1',str(expected['frames'])):
        raise ValueError('全片预览帧率、画幅或实际帧数与时间线不符。')
    return {**expected,'audioTracks':len(sound),'audioClips':count,'previewFrames':int(stream['nb_frames'])}
