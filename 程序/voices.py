"""生成可编辑的参考对白。自动配音优先采用已安装的本地千问，明确选定的系统或云端音色单独保留。"""
from array import array
from voicefiles import dialogue_events,prepare_line,writewav,SPF
import minimax_voice as mm
from voice_duration import check_voice_duration, VoiceDurationError
from qwen_local_voice import MODEL_NAME as QWEN_MODEL,VOICES as QWEN_VOICES,local_available,local_speak
import base64,hashlib,json,math,os,re,shutil,subprocess,sys,tempfile,wave
from functools import lru_cache
from pathlib import Path
RATE=48000
NATIVE_NAMES={'tingting':'Tingting','eddy':'Eddy (中文（中国大陆）)','grandpa':'Grandpa (中文（中国大陆）)'}
ESPEAK=('cmn','cmn+f3','cmn+m2','cmn+f2')

@lru_cache(maxsize=1)
def native_voices():
    if sys.platform!='darwin' or not Path('/usr/bin/say').is_file():return set()
    try:
        found=subprocess.run(['/usr/bin/say','-v','?'],capture_output=True,text=True,encoding='utf8',check=True,timeout=8)
    except (subprocess.SubprocessError,OSError):return set()
    return {m.group(1).strip() for line in found.stdout.splitlines() if (m:=re.match(r'^(.*?)\s+zh_CN\s+',line))}

def preferred_voice(roles,speaker):
    idx=next((i for i,r in enumerate(roles) if r['name']==speaker),None)
    role=roles[idx] if idx is not None else {}
    # 画外播报员也需要跨镜保持稳定。按名字取摘要，不用每次启动都会改变的 hash()。
    if idx is None:idx=int.from_bytes(hashlib.sha256(speaker.encode()).digest()[:2],'big')
    choice=role.get('referenceVoice') or 'auto'
    if choice=='espeak':return None,ESPEAK[idx%len(ESPEAK)]
    if choice not in NATIVE_NAMES:
        note=speaker+' '+role.get('rule','')
        if re.search('男性老人|老爷爷|爷爷|祖父|老伯|老翁',note):choice='grandpa'
        elif re.search('母亲|女士|奶奶|女声|女性|女孩',note):choice='tingting'
        elif re.search('父亲|男士|男声|男性|男孩',note):choice='eddy'
        else:choice=('tingting','eddy')[idx%2]
    return NATIVE_NAMES[choice],ESPEAK[idx%len(ESPEAK)]

def qwen_cast(role, speaker, title):
    # 本地选角只读年龄、性别与角色说明，不用在线模型。未知角色按名字稳定分配，换镜后声线一致。
    metadata = str(role.get('age') or '')
    if metadata.isdecimal():
        metadata += '岁'
    rule = role.get('rule') or ''
    age = mm.age_from_note(metadata) or mm.age_from_note(rule) or mm.age_from_note(speaker)
    gender = mm.gender_from_note(str(role.get('gender') or '')) or mm.gender_from_note(rule) or mm.gender_from_note(speaker)
    preset = mm.EPISODE.get(speaker) if '灯塔试音' in (title or '').upper() else None
    if preset:
        age,gender = age or preset[0],gender or preset[1]
    index = int.from_bytes(hashlib.sha256(speaker.encode()).digest()[:2],'big')
    if gender == '女':
        return 'Vivian'
    if gender == '男':
        return 'Uncle_Fu' if age in ('成年','老年') or re.search('成熟|低沉男声|低沉的男声',rule) else 'Dylan'
    pool = ('Vivian','Uncle_Fu') if age == '老年' else ('Vivian','Dylan')
    return pool[index % len(pool)]


def qwen_emotion(line, shot):
    # 传给声音引擎的指令只来自固定情绪表。别人的反应以及整段导演笔记不会串进这句对白。
    requested = line.get('emotion')
    if isinstance(requested,str) and requested in mm.EMOTIONS and requested != 'auto':
        return requested
    mood = shot.get('emotion')
    cues = [requested] if isinstance(requested,str) else []
    if isinstance(mood,dict) and mood.get('owner') == line['speaker']:
        cues.append(mood.get('after',''))
    labels = (
        ('surprised','惊讶|惊喜|震惊|错愕|惊诧'),
        ('fearful','害怕|惊恐|恐惧|惊慌|慌张|担忧'),
        ('angry','愤怒|暴怒|气愤|生气|恼火'),
        ('sad','悲伤|伤心|失落|沮丧|难过'),
        ('disgusted','厌恶|嫌弃|反感'),
        ('happy','高兴|开心|兴奋|欣喜|快乐'),
        ('calm','平静|冷静|安定|从容|平和'),
    )
    for cue in cues:
        if not isinstance(cue,str):
            continue
        for emotion,pattern in labels:
            if re.fullmatch(pattern,cue.strip()):
                return emotion
    return 'auto'


def speak(text,voice,wpm,cache,ffmpeg,native=None):
    cache.mkdir(parents=True,exist_ok=True)
    def render(engine,selected):
        # 保留 eSpeak 的旧键，避免跨版本重算；原生语音带引擎标记以区分缓存。
        identity=[text,selected,wpm] if engine=='espeak' else ['macos-say/1',text,selected,wpm]
        key=hashlib.sha256(json.dumps(identity,ensure_ascii=False).encode()).hexdigest()
        dest=cache/(key+'.mp3')
        if not dest.exists():
            with tempfile.TemporaryDirectory(dir=cache) as td:
                d=Path(td);src=d/'line.txt';src.write_text(text,encoding='utf8')
                if engine=='macos':
                    sound=d/'line.aiff';cmd=['/usr/bin/say','-v',selected,'-r',str(wpm),'-f',str(src),'-o',str(sound)]
                else:
                    exe=shutil.which('espeak-ng') or next((str(p) for p in [Path('/opt/homebrew/bin/espeak-ng'),Path('/usr/local/bin/espeak-ng')] if p.is_file()),None)
                    if not exe:raise ValueError('本机没有可用的中文参考音。可在 macOS 安装普通话语音，或安装 eSpeak NG。')
                    sound=d/'line.wav';cmd=[exe,'-v',selected,'-s',str(wpm),'-f',str(src),'-w',str(sound)]
                subprocess.run(cmd,check=True,capture_output=True,timeout=100)
                subprocess.run([ffmpeg,'-v','error','-i',str(sound),'-ac','1','-ar','24000','-c:a','libmp3lame','-q:a','4',str(d/'line.mp3')],check=True,capture_output=True,timeout=60)
                (d/'line.mp3').replace(dest)
        raw=subprocess.check_output([ffmpeg,'-v','error','-i',str(dest),'-f','s16le','-ac','1','-ar',str(RATE),'-'],timeout=45)
        if len(raw)<1000 or not any(raw):raise ValueError('引擎没有返回可播放的参考音。')
        try:check_voice_duration(text,len(raw)//2)
        except VoiceDurationError:
            dest.unlink(missing_ok=True)
            raise
        return dict(clip=base64.b64encode(dest.read_bytes()).decode(),samples=len(raw)//2,voice=selected,voiceProvider=engine,wpm=wpm)

    if native and native in native_voices():
        try:return render('macos',native)
        except (OSError,ValueError,subprocess.SubprocessError):pass
    return render('espeak',voice)

def minimax_line(text,role,line,context,cache,ffmpeg,activity=None):
    cfg=mm.public_settings()
    if not cfg['configured']:raise mm.ConnectionUnavailable('对白待配。可在「设置 → 配音」填写 MiniMax API Key，或在「全局 → 角色参考音」选择本机音色，再点「补配本镜缺失对白」。')
    voice=role.get('referenceVoice')
    if voice not in mm.VOICES:
        # 同一次排演的设定和剧本固定；同一角色的多句对白只做一次选角，避免逐句等待模型和声线漂移。
        cast=context.setdefault('castVoices',{})
        key=(line['speaker'],role.get('rule',''))
        if key not in cast:
            opts={'activity':lambda e:activity('正在选角 · '+e['detail'])} if activity else {}
            cast[key]=mm.casting(context.get('title',''),key[0],key[1],context.get('script',''),**opts)['voice']
        voice=cast[key]
    raw_emotion=line.get('emotion','auto')
    emotion=raw_emotion if isinstance(raw_emotion,str) and raw_emotion in mm.EMOTIONS else 'auto'
    request=dict(text=text,region=cfg['region'],voice=voice,emotion=emotion)
    # 使用稳定的内容缓存；中途关窗或返修重试，已合成的同音色同台词可直接重用。
    cache.mkdir(parents=True,exist_ok=True)
    fingerprint=hashlib.sha256(json.dumps([mm.MODEL,request],sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    dest=cache/('minimax-'+fingerprint+'.json')
    if dest.is_file():
        try:
            saved=json.loads(dest.read_text(encoding='utf8'))
            if saved.get('clip') and saved.get('samples',0)>0:
                check_voice_duration(text,saved['samples'])
                return saved
        except VoiceDurationError:dest.unlink(missing_ok=True)
        except (ValueError,OSError,AttributeError):pass
    if activity:activity('正在等待 MiniMax 返回配音')
    made=mm.synth(request,ffmpeg)
    check_voice_duration(text,made['samples'])
    with tempfile.NamedTemporaryFile('w',dir=cache,delete=False,encoding='utf8') as f:
        tmp=Path(f.name)
        try:
            json.dump(made,f);f.flush();os.replace(tmp,dest)
        finally:tmp.unlink(missing_ok=True)
    return made

def voice_shot(s,roles,cache,ffmpeg,context=None,defer=False,progress=None):
    cursor=0;required=0
    context=context if context is not None else {}
    lines=[l for l in s.get('dialogue',[]) if l['text'].strip()]
    for index,line in enumerate(lines):
        if progress:progress(index,len(lines),line['speaker'])
        role=next((r for r in roles if r['name']==line['speaker']),{})
        text=line['text'].strip()
        existing=bool(line.get('clip') and line.get('samples',0)>0)
        replace=line.pop('replaceLocalVoice',False)
        reuse=line.get('reuseVoiceIndex') is not None and defer and line.get('samples',0)>0
        if replace or not (existing or reuse):
            explicit=role.get('referenceVoice') or 'auto'
            local=explicit in NATIVE_NAMES or explicit in ('espeak','local-auto') or explicit.startswith('qwen-')
            try:
                if len(text)>2000:raise ValueError('单句超过 2000 字，请拆分对白。')
                wpm={'舒缓':155,'平稳':183,'紧张':215}.get(s.get('tempo'),180)
                preset=explicit.removeprefix('qwen-') if explicit.startswith('qwen-') else None
                if preset is not None and preset not in QWEN_VOICES:
                    raise ValueError('选中的本机千问音色不可用，请重新选择音色。')
                if explicit=='auto' and 'autoVoice' not in context:
                    # 一次批量配音锁定默认引擎。生成中途遇到本机模型异常时，等重试也不会换成系统音色。
                    context['autoVoice']='qwen-local' if local_available() else 'minimax'
                qwen=preset is not None or explicit=='local-auto' or explicit=='auto' and context['autoVoice']=='qwen-local'
                if qwen:
                    local=True
                    if not local_available():
                        raise ValueError('本地千问暂不可用。请先安装本机模型后重新配音。')
                    voice=preset or qwen_cast(role,line['speaker'],context.get('title'))
                    emotion=qwen_emotion(line,s)
                    if progress:progress(index,len(lines),line['speaker'],'正在本机生成千问角色配音')
                    try:
                        clip,samples=local_speak(text,voice,emotion,wpm,cache,ffmpeg)
                    except (OSError,subprocess.SubprocessError) as error:
                        # 子进程的原始 FFmpeg 命令包含用户的缓存路径，不能写入可分享的工程。
                        raise ValueError('本机千问配音未能生成音频，请检查本机模型和 FFmpeg 后重试。') from error
                    if not isinstance(clip,str) or not clip or type(samples) is not int or samples<=0:
                        raise ValueError('本机千问没有返回可播放的配音，请重试。')
                    made=dict(clip=clip,samples=samples,voice=voice,voiceProvider='qwen-local',
                              model=QWEN_MODEL,emotion=emotion,wpm=wpm)
                elif local:
                    native,voice=preferred_voice(roles,line['speaker'])
                    made=speak(text,voice,wpm,cache,ffmpeg,native)
                else:
                    if defer and context.get('voiceError'):raise mm.ConnectionUnavailable(context['voiceError'])
                    made=minimax_line(text,role,line,context,cache,ffmpeg,
                                      (lambda detail:progress(index,len(lines),line['speaker'],detail)) if progress else None)
                check_voice_duration(text,made['samples'])
            except (ValueError,OSError,subprocess.SubprocessError,RuntimeError) as exc:
                if not defer and (replace or not isinstance(exc,VoiceDurationError)):raise
                if not local and isinstance(exc,mm.ConnectionUnavailable):context['voiceError']=str(exc)
                line['voicePending']=str(exc)
                continue
            line.update(made);line.pop('voicePending',None)
        full=math.ceil(line['samples']/SPF)
        line['trimHead']=min(max(0,line.get('trimHead',0)),full-1)
        line['trimTail']=min(max(0,line.get('trimTail',0)),full-1-line['trimHead'])
        if isinstance(line.get('timelineFrame'),int):
            line.setdefault('frame',0)
        else:
            if not line.get('manualFrame') and not (existing and 'frame' in line):
                line['frame']=cursor+round(24*max(0,min(30,line.get('pause',.1))))
            cursor=max(cursor,line.get('frame',0)+full-line['trimHead']-line['trimTail'])
            if not line.get('manualFrame') and not line.get('throughCut'):
                required=max(required,cursor+4)
    if required:s['frames']=max(s['frames'],required)
    if progress:progress(len(lines),len(lines),'')
    return s
def audio_tracks(p,folder,names,ffmpeg,*,dialogue_reference=None):
    """播放器与导出共用同一套场次音效，按真实帧号混入原始对白。"""
    tracks=folder/'对白';tracks.mkdir(exist_ok=True);whole=folder/'参考对白.wav'
    lines=folder/'逐句对白';lines.mkdir(exist_ok=True)
    effects=folder/'音效'
    if p.get('audioMode')!='dialogue-only':effects.mkdir(exist_ok=True)
    ref=folder/'Seedance参考';silent=ref/'静音版';silent.mkdir(exist_ok=True)
    def wav_pcm(args):
        return subprocess.check_output([ffmpeg,'-v','error',*args,'-f','s16le','-ac','1','-ar',str(RATE),'-'],timeout=120)
    def mux(video,audio,dest,codec):
        subprocess.run([ffmpeg,'-v','error','-y','-i',str(video),'-i',str(audio),'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a',codec,*(['-b:a','160k'] if codec=='aac' else []),'-movflags','+faststart',str(dest)],check=True,timeout=180)
    events=dialogue_events(p)
    for e in events:
        with tempfile.TemporaryDirectory(prefix='stagecut-audio-') as directory:
            # 关闭写入句柄后再让外部编码器读取，兼容 Windows 文件锁。
            src=Path(directory)/'line.audio'
            src.write_bytes(base64.b64decode(e['line']['clip'],validate=True))
            voice=array('h');voice.frombytes(wav_pcm(['-i',str(src)]))
        prepare_line(lines,e,voice)
    cursor=0
    with wave.open(str(whole),'wb') as all_audio:
        all_audio.setparams((1,2,RATE,0,'NONE',''))
        for i,(shot,name) in enumerate(zip(p['shots'],names)):
            bed=folder/f'.bed-{i}.pcm';samples=shot['frames']*(RATE//24)
            if not bed.is_file() or bed.stat().st_size!=shot['frames']*2000:raise ValueError('镜头 '+shot['id']+' 缺少参考混音，请刷新工作台再导出。')
            pcm=array('h');pcm.frombytes(wav_pcm(['-f','s16le','-ar','24000','-ac','1','-i',str(bed)]))
            if len(pcm)!=samples:raise ValueError('混音与画面长度不符')
            # 同帧重叠对白先叠加、再限幅；压低环境声只做一次，独立声轨与预览混音一致。
            dialogue=array('i',[0])*samples;mask=bytearray(samples)
            for e in events:
                first=max(cursor,e['start']);last=min(cursor+shot['frames'],e['end'])
                if e['line'].get('muted') or first>=last:continue
                with wave.open(str(lines/e['file']),'rb') as src:
                    src.setpos((e['head']+first-e['start'])*SPF)
                    part=array('h');part.frombytes(src.readframes((last-first)*SPF))
                at=(first-cursor)*SPF
                mask[at:at+len(part)]=bytes([1])*len(part)
                for k,value in enumerate(part,at):dialogue[k]+=value
            if dialogue_reference is not None and any(mask):
                # 镜头包的 WAV 只保留对白。剪点、提前开口、裁剪、增益与正常混音用同一批采样。
                writewav(dialogue_reference,array('h',(max(-32768,min(32767,v)) for v in dialogue)))
            cursor+=shot['frames']
            if any(mask):pcm=array('h',(round(v*.68) if mask[k] else v for k,v in enumerate(pcm)))
            if effects.exists():writewav(effects/(Path(name).stem+'.wav'),pcm)
            if any(mask):pcm=array('h',(max(-32768,min(32767,v+dialogue[k])) for k,v in enumerate(pcm)))
            clip=tracks/(Path(name).stem+'.wav');raw=pcm.tobytes()
            with wave.open(str(clip),'wb') as part:
                part.setparams((1,2,RATE,0,'NONE',''));part.writeframes(raw)
            all_audio.writeframes(raw);bed.unlink()
            source=folder/'镜头'/name;temp=source.with_suffix('.mix.mov')
            mux(source,clip,temp,'pcm_s16le');temp.replace(source)
            mp4=ref/(Path(name).stem+'.mp4');dry=silent/mp4.name;mp4.replace(dry)
            mux(dry,clip,mp4,'aac')
    preview=folder/'全片预览.mp4';done=folder/'带声.tmp.mp4';mux(preview,whole,done,'aac');done.replace(preview)
    return True
