from shot_contract import place_recorded_dialogue
from timeline_preflight import preflight_inputs, check_timeline
from project_store import LocalProjectStore, Conflict
from outline_store import OutlineStore
from rehearsal_store import RehearsalStore
from rehearsal_timing import RehearsalTiming
from operation_log import OperationLog
from work_items import WorkItems
from export_worker import ExportWorkers, browser_path
from voicefiles import append_tracks
"""只监听本机的工作台服务：持久化工程、调度拆镜任务、逐帧编码和 XML 交接。"""
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
from urllib.parse import urlparse,quote,unquote,parse_qs
import hmac
import json,os,re,sys,uuid,time,shutil,struct,threading,subprocess,secrets,tempfile,webbrowser,mimetypes
from pathlib import Path
import xml.etree.ElementTree as ET
from seedance import package as seedance_package
from generation_pack import PACK_NAME, build_pack, draft_prompt, references_for
from render_cache import render_keys,remember,STYLE
from single_shot import read_brief,build_single_shot
from whitebox_assets import brief_text,generate_whitebox,valid_template
from single_shot_jobs import SingleShotJobs
from qwen_local_voice import local_available as qwen_available
from voices import voice_shot,audio_tracks
import minimax_voice as mm
import ai_connection as ai
import runway_connection
import take_media
from planner import split_ai,manual,director_note_revision,camera_revision,revise_one,visual_review,global_rule,reframe,test_connection
ROOT=Path(__file__).resolve().parent; HOME=Path(os.environ.get('STAGECUT_DATA_DIR',ROOT.parent));HOME.mkdir(exist_ok=True,parents=True); OUT=Path(os.environ.get('STAGECUT_OUTPUT_DIR',HOME/'交付')).resolve(); SAVE=HOME/'工程'; OUT.mkdir(exist_ok=True);SAVE.mkdir(exist_ok=True)
PORT=int(os.getenv('STAGECUT_PORT','18746'));TOKEN=secrets.token_urlsafe(32); tasks={}; renders={};lock=threading.RLock()
# 每次核验规则或渲染方式变化，旧的通过记录都须重算。
import hashlib
REVIEW_BUILD=hashlib.sha256(STYLE.encode()+b''.join((ROOT/name).read_bytes() for name in
    ('qa.js','acting-audit.js','screen-travel.js','signal-visibility.js','ground-overlap.js','shot-continuity.js','production-review.js','review-queue.js','wheel-visibility.js','framing-target.js','support_layout.py','motion-representation.js','metric-audit.js','metric-samples.js','clearance.js','previs_rules.py','planner.py'))).hexdigest()[:16]
store=LocalProjectStore(SAVE/'项目库')
outline_store=OutlineStore(SAVE/'.拆镜任务',store)
rehearsals=RehearsalStore(SAVE/'.排演任务',store)
single_shots=SingleShotJobs(SAVE/'.单镜任务',store)
operations=OperationLog(SAVE/'.运行日志.json')
work_items=WorkItems(SAVE/'.作品任务',store)
export_workers=ExportWorkers()
# 客户端只领取整套离线资料，不接受文件名、路径或外部地址。
CINEMA_SOURCES = (
    'story-to-camera', 'director-routing', 'cinematography-intent', 'composition-hierarchy',
    'composition-elements', 'motivated-camera', 'camera-movement-design', 'film-aesthetics-series',
    'fanhua-case', 'fanhua-dongkente', 'last-letter-encounter', 'mood-routing', 'mood-source-index',
)

def cinema_documents():
    documents = []
    for name in CINEMA_SOURCES:
        source = (ROOT / 'cinema_sources' / (name + '.md')).read_text(encoding='utf-8')
        heading, _, content = source.partition('\n')
        documents.append({'id': name, 'title': heading.removeprefix('# ').strip(), 'content': content.strip()})
    return documents

LIBRARY_OPERATIONS={'create':'新建项目','createSingle':'保存单镜头工程','episode':'新建作品','saveWhitebox':'保存项目白模',
                    'rename':'重命名项目','renameEpisode':'重命名作品','duplicate':'复制项目',
                    'copyEpisode':'复制作品','trash':'更改项目回收状态','trashEpisode':'更改作品回收状态',
                    'rules':'保存项目设定'}
def safe(name):return re.sub(r'[^\w\u4e00-\u9fff.-]+','-',name).strip('.-')[:55] or '工程'
def unique():return uuid.uuid4().hex[:12]
def export_preview(path):
    name=Path(path).name
    signature=hmac.digest(TOKEN.encode(),name.encode(),'sha256').hex()
    return '/movie/'+signature+'/'+quote(name,safe='')
def pack_links(name,access):
    # 每次导出专属的只读链接随成品保存在磁盘，重启后仍指向同一份文件。
    return {key:'/'+kind+'/'+access[kind]+'/'+quote(name,safe='') for key,kind in
            (('generationPackUrl','generation-pack'),('generationPreviewUrl','generation-preview'),
             ('generationPromptUrl','generation-prompt'))}

def valid(p):
    if p.get('rehearsePreviewOnly'):raise ValueError('已通过镜头是只读预览，请返回正式工程编辑或导出。')
    if p.get('format')!='stagecut/1' or p.get('fps')!=24 or not p.get('roles') or not p.get('sets') or not p.get('shots'):raise ValueError('工程缺少有效角色、场景或镜头')
    keys=[s['id'] for s in p['shots']]
    if len(keys)!=len(set(keys)):raise ValueError('镜号重复')
    for s in p['shots']:
        if type(s.get('frames'))!=int or not 1<=s['frames']<=14400:raise ValueError('单镜时长超出有效范围')
    for block in [b for s in p['sets'] for b in s.get('blocks', [])]+[b for s in p['shots'] for b in s.get('closeupProps', [])]:
        if block.get('kind')=='自定义白模' or 'whitebox' in block:
            if block.get('kind')!='自定义白模':raise ValueError('白模类型无效')
            valid_template({'name':block.get('name'),'size':[block.get(k) for k in ('w','h','d')],'parts':block.get('whitebox')})
    if 'whiteboxPresets' in p:
        templates=p['whiteboxPresets']
        if not isinstance(templates,list) or len(templates)>30:raise ValueError('白模预设最多允许 30 个')
        for preset in templates:valid_template(preset)
    return p
def atomic(path,data):
    tmp=path.with_suffix('.'+unique()+'.tmp');tmp.write_text(json.dumps(data,ensure_ascii=False),encoding='utf8');os.replace(tmp,path)
# 一个作品可能在多个窗口打开。只为同一作品、同一版剧本与设定查找进行中的拆镜。
outline_jobs={}
rehearsal_clocks={}
def outline_key(request):
    if not request.get('project') or not request.get('episode'):return None
    store.episode(request['project'],request['episode'])
    source=[request['script'].strip(),request['settings'],request.get('rulesVersion')]
    digest=hashlib.sha256(json.dumps(source,ensure_ascii=False).encode()).hexdigest()
    return request['project'],request['episode'],digest

def load_task(key):
    record=tasks.get(key)
    if record is not None:return record
    record=work_items.fetch(key)
    if record is not None:
        if record['state']=='working':
            record.update(state='error',message='工作台服务曾重启，本次任务中断，请重新发起。')
            work_items.remember(key,record)
        tasks[key]=record
        return record
    record=single_shots.fetch(key)
    if record is not None:
        if record['state']=='working':
            record.update(state='error',reason='interrupted',
                          message='后台已重启，本次单镜生成中断。请重新生成。')
            single_shots.remember(key,record)
        elif record['state']=='saving':
            try:single_shots.finish(key,record,valid)
            except OSError:single_shots.save_failed(record)
        tasks[key]=record
        return record
    record=outline_store.fetch(key)
    if record is None:
        record=rehearsals.fetch(key)
        if record is None:return {}
        if record['state']=='working':
            # 进程意外退出后，只恢复已写盘的状态；显式重试时才会再次调用模型。
            record.update(state='error',message='后台已重启，本次排演中断。重新排演会复用已校验的批次。')
            rehearsals.remember(key,record)
        tasks[key]=record
        return record
    if record['state']=='working':
        # 活着的本进程任务一定已经出现在 tasks；磁盘中的孤立 working 属于上次启动。
        record.update(state='error',reason='interrupted',
                      message='工作台服务曾重启，任务已中断。已保存的阶段草稿可查看；点重新生成后才会再次调用 AI。')
        outline_store.remember(key,record)
    elif record['state']=='saving':
        # 模型输出已经保存；恢复时只尝试提交这份结果，不再调用模型。
        outline_store.finish(key,record)
    tasks[key]=record
    return record

def public_task(record,since=None,clock=None):
    if not record:return {'state':'error','message':'服务已找不到这次任务记录，请重新发起操作。'}
    progress=record.get('progress')
    if progress and record['state']=='working' and since==str(progress['seq']):
        response={'state':'working','startedAt':record['startedAt'],'unchanged':True}
    else:
        response={k:v for k,v in record.items() if k not in ('source','assets','rehearsal','single','workItem')
                  and not ('single' in record and record['state']!='done' and k=='value')}
    if record['state']=='error' and progress:
        response['progress']={**progress,'state':'error','detail':record.get('message','任务未完成。')}
    if clock and (timing:=clock.snapshot()):response['timing']=timing
    return response

def task(fn,report=False,model_job=False,outline=None,assets=None,source=None,rehearsal=None,measure_rehearsal=False,operation=None,
         single_request=None,single_fingerprint=None,work_item=None,job_key=None):
    with lock:
        if rehearsal:
            current=rehearsals.current(rehearsal['project'],rehearsal['episode'],load_task)
            if current.get('state') in ('working','done'):
                return {'job':current['job'],'startedAt':load_task(current['job'])['startedAt']}
        old_key=outline_jobs.get(outline) or (outline_store.latest(outline) if source else None)
        previous=load_task(old_key)
        if outline and previous.get('state')=='working' and previous['assets']==assets:
            return {'job':old_key,'startedAt':previous['startedAt']}
        key=single_request or job_key or unique()
        if single_request and (previous:=load_task(key)):
            single_shots.match(previous,single_fingerprint)
            return {'job':key,'startedAt':previous['startedAt']}
        started=time.time()
        record=dict(state='working',startedAt=started)
        if outline:
            record['assets']=assets
            if source:
                record['source']=source
                outline_store.register(key,record)
            outline_jobs[outline]=key
        if rehearsal:
            record['rehearsal']=rehearsal
            rehearsals.register(key,record)
        if work_item:
            record['workItem']=work_item
            work_items.remember(key,record)
        if single_request:
            record['single']=single_fingerprint
            single_shots.remember(key,record)
        tasks[key]=record
        clock=RehearsalTiming() if measure_rehearsal else None
        if clock:rehearsal_clocks[key]=clock
    operations.record(operation,'started')
    def finish_clock(record):
        if clock:
            clock.switch(None)
            rehearsal_clocks.pop(key,None)
            if timing:=clock.snapshot():record['timing']=timing
    def work():
        def update(message):
            with lock:
                record=tasks[key]
                if isinstance(message,dict):
                    if clock:
                        clock.update(message)
                        if timing:=clock.snapshot():record['timing']=timing
                    previous=record.get('progress',{})
                    # 模型等待、重试和校验事件仅更新状态，已校验的节拍和导演卡始终可打开。
                    drafts={k:previous[k] for k in ('previewBeats','previewCards') if k in previous}
                    record['progress']={**drafts,**message,'updatedAt':time.time(),'seq':previous.get('seq',0)+1}
                    record['message']=message.get('text','')
                else:
                    record['message']=message
                if source:outline_store.remember(key,record)
                if rehearsal:rehearsals.remember(key,record)
                if work_item:work_items.remember(key,record)
                if single_request:single_shots.remember(key,record)
        try:
            if model_job:
                with ai.session():
                    if rehearsal:value=fn(update,on_batch=lambda index,batch:rehearsals.keep_batch(key,index,batch))
                    else:value=fn(update) if report else fn()
            else:value=fn(update) if report else fn()
            with lock:
                record=tasks[key]
                finish_clock(record)
                if clock and 'timing' in record and isinstance(value,dict):
                    value['rehearsalTiming']=record['timing']
                if source:
                    record.update(state='saving',value=value)
                    outline_store.remember(key,record)
                    outline_store.finish(key,record)
                elif single_request:
                    record.update(state='saving',value=value)
                    update(dict(phase='save',text='正在保存可编辑单镜…',detail='写入项目库',
                                completed=4,total=5,unit='步'))
                    single_shots.finish(key,record,valid)
                else:
                    record.update(state='done',value=value)
                    if rehearsal:rehearsals.remember(key,record)
                    if work_item:work_items.remember(key,record)
            operations.record(operation,'succeeded' if record['state']=='done' else 'failed',
                              None if record['state']=='done' else ValueError())
        except Exception as e:
            with lock:
                record=tasks[key]
                finish_clock(record)
                if single_request and 'value' in record and isinstance(e,OSError):
                    single_shots.save_failed(record)
                elif source and 'value' in record and isinstance(e,OSError):
                    record.update(state='error',reason='save_failed',canRetrySave=True,
                                  message='导演单已生成，拆镜记录写盘失败。请检查磁盘后重试保存。')
                else:record.update(state='error',message=str(e))
                if work_item:
                    try:work_items.remember(key,record)
                    except OSError:record['message']+=' 当前任务也无法写入磁盘。'
                if rehearsal:
                    try:rehearsals.remember(key,record)
                    except OSError:record['message']+=' 当前排演记录无法写入磁盘。'
                if source:
                    try:outline_store.remember(key,record)
                    except OSError:record['message']+=' 当前任务记录也无法写入磁盘。'
                if single_request:
                    try:single_shots.remember(key,record)
                    except OSError:record['message']+=' 当前任务记录也无法写入磁盘。'
            cancelled=operation=='后台导出' and isinstance(e,InterruptedError)
            operations.record(operation,'cancelled' if cancelled else 'failed',None if cancelled else e)
    threading.Thread(target=work,daemon=True).start()
    return {'job':key,'startedAt':started}

def tool(name):
    p=shutil.which(name)
    if not p:
        p=next((str(x) for x in [Path('/opt/homebrew/bin')/name,Path('/opt/homebrew/opt/ffmpeg-full/bin')/name] if x.exists()),None)
    if not p:raise ValueError('缺少本地工具 '+name)
    return p
def reference_voices(shots,roles,context,update=None,*,defer=False):
    counts=[sum(bool(line['text'].strip()) for line in shot.get('dialogue',[])) for shot in shots]
    total=sum(counts)
    if not total:
        if update:update(dict(phase='voice',state='ready',text='已检查对白，本次没有需要处理的台词'))
        return
    ffmpeg=tool('ffmpeg')
    offset=0
    for shot,count in zip(shots,counts):
        if not count:continue
        def progress(index,size,speaker,stage=''):
            # 计数包括复用缓存和标为待配的台词，只有已实际检查的句子算完成。
            detail=(shot.get('id','')+' · 正在处理'+speaker+'的台词') if speaker else '已检查本镜的所有对白'
            if stage:detail=shot.get('id','')+' · '+speaker+' · '+stage
            update(dict(phase='voice',state='working',text=f'处理参考对白 · {offset+index}/{total} 句',
                        detail=detail,completed=offset+index,total=total,unit='句'))
        voice_shot(shot,roles,SAVE/'.参考音缓存',ffmpeg,context,defer=defer,progress=progress if update else None)
        offset+=count

def with_voices(p,update=None):
    planned=[shot['frames'] for shot in p['shots']]
    reference_voices(p['shots'],p['roles'],{'title':p.get('title',''),'script':p.get('script','')},update,defer=True)
    changes=place_recorded_dialogue(p['shots'],planned)
    if changes:
        p['dialogueTiming']=dict(planned=sum(planned),actual=sum(shot['frames'] for shot in p['shots']),rows=changes)
    return p

def voice_request(d,update):
    reference_voices([d['shot']],d['roles'],{'title':d.get('title',''),'script':d.get('script','')},update)
    return d['shot']

def revise_request(d,update=None):
    # 镜头的台词文本和时间可供导演参考，压缩音频不放进模型输入。
    for key in ('prev','current','next'):
        for line in (d.get(key) or {}).get('dialogue',[]):line.pop('clip',None)
    if d.get('scope')=='camera':
        return camera_revision(d['project'],d.get('prev'),d.get('current'),d.get('next'),d['instruction'],d.get('photo'),update)
    out=revise_one(d['project'],d.get('prev'),d.get('current'),d.get('next'),d['instruction'],d.get('photo'),progress=update)
    out['tempo']=(d.get('current') or d.get('prev') or d.get('next') or {}).get('tempo','平稳')
    # 已配好的同角色同台词只传源索引。声音留在本机浏览器，返修时保留原文件、入点和轨道。
    original=(d.get('current') or {}).get('dialogue',[])
    used=set()
    for line in out.get('dialogue',[]):
        for i,old in enumerate(original):
            if i not in used and old.get('hasVoice') and old.get('samples',0)>0 and (old.get('speaker'),old.get('text'))==(line.get('speaker'),line.get('text')):
                line.update({k:v for k,v in old.items() if k not in ('hasVoice','clip')})
                line['reuseVoiceIndex']=i;used.add(i);break
    context={'title':d['project'].get('title',''),'script':d['project'].get('script','')}
    reference_voices([out],d['project']['roles'],context,update,defer=True)
    return out

def child(node,name,value=None):
    k=ET.SubElement(node,name)
    if value is not None:k.text=str(value)
    return k
def rate(node):
    r=child(node,'rate');child(r,'timebase',24);child(r,'ntsc','FALSE')
def format_video(node):
    f=child(node,'format');sc=child(f,'samplecharacteristics');rate(sc);child(sc,'width',1280);child(sc,'height',720);child(sc,'anamorphic','FALSE');child(sc,'pixelaspectratio','square');child(sc,'fielddominance','none')
def xml_out(project,final,names):
    # 剪辑落点是从序列开头算的整数帧，文件 in/out 是源素材帧。末帧采用右开区间。
    root=ET.Element('xmeml',version='5');seq=ET.SubElement(root,'sequence',id='seq-1');child(seq,'name',project['title']);child(seq,'duration',sum(s['frames'] for s in project['shots']));rate(seq)
    tc=child(seq,'timecode');rate(tc);child(tc,'string','01:00:00:00');child(tc,'frame',86400);child(tc,'displayformat','NDF')
    video=child(child(seq,'media'),'video');format_video(video);track=child(video,'track');start=0
    for i,(s,n) in enumerate(zip(project['shots'],names)):
        size=s['frames'];clip=ET.SubElement(track,'clipitem',id=f'clip-{i+1}')
        child(clip,'name',s['id']+' '+s['name']);child(clip,'duration',size);rate(clip)
        for field,val in [('start',start),('end',start+size),('in',0),('out',size)]:child(clip,field,val)
        file=ET.SubElement(clip,'file',id=f'file-{i+1}');picture=Path(n).stem+'.mp4';child(file,'name',picture);child(file,'pathurl',(final/'Seedance参考'/'静音版'/picture).as_uri());rate(file);child(file,'duration',size)
        v=child(child(file,'media'),'video');sc=child(v,'samplecharacteristics');rate(sc);child(sc,'width',1280);child(sc,'height',720);src=child(clip,'sourcetrack');child(src,'mediatype','video');child(src,'trackindex',1);start+=size
    append_tracks(seq.find('media'),project,final,names,child,rate)
    ET.indent(root);return b'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n'+ET.tostring(root,encoding='utf-8')
class Render:
    def __init__(self,p):
        self.p=valid(dict(p));self.pack_options=self.p.pop('generationPack',None)
        if self.pack_options is not None:
            for _ in references_for(self.p,self.pack_options):pass
        self.key=unique();self.final=OUT/(safe(p['title'])+'-'+time.strftime('%m%d-%H%M%S')+'-'+self.key[:4]);self.temp=OUT/('.render-'+self.key);self.temp.mkdir();(self.temp/'镜头').mkdir();self.i=0;self.frames=0;self.process=None;self.names=[];self.lock=threading.Lock();self.touch=time.monotonic()
        self.cache=[SAVE/'.镜头缓存'/(key+'.mov') for key in render_keys(p)];self.hits=0
    def reuse(self,idx):
        with self.lock:
            if idx!=self.i or self.frames or self.process:raise ValueError('片段复用顺序不一致')
            if not self.cache[idx].is_file():return {'reused':False}
            name=self.file();shutil.copyfile(self.cache[idx],self.temp/'镜头'/name)
            self.names.append(name);self.i+=1;self.hits+=1;self.touch=time.monotonic();return {'reused':True}
    def file(self):
        s=self.p['shots'][self.i];return f'{self.i+1:03d}_'+safe(s['id']+'_'+s['name'])+'.mov'
    def add(self,idx,start,body):
        with self.lock:
            if idx!=self.i or start!=self.frames:raise ValueError('渲染顺序冲突，请重新导出')
            if self.process is None:
                cmd=[tool('ffmpeg'),'-hide_banner','-loglevel','error','-f','image2pipe','-framerate','24','-vcodec','mjpeg','-i','pipe:0','-an','-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart','-video_track_timescale','24000',str(self.temp/'镜头'/self.file())]
                self.process=subprocess.Popen(cmd,stdin=subprocess.PIPE,stderr=subprocess.PIPE)
            at=0
            while at<len(body):
                if at+4>len(body):raise ValueError('帧头不完整')
                n=struct.unpack_from('>I',body,at)[0];at+=4
                if n<4 or at+n>len(body) or body[at:at+2]!=b'\xff\xd8' or self.frames>=self.p['shots'][idx]['frames']:raise ValueError('图像帧不完整')
                self.process.stdin.write(body[at:at+n]);at+=n;self.frames+=1
            if self.frames==self.p['shots'][idx]['frames']:
                self.process.stdin.close();err=self.process.stderr.read();code=self.process.wait();self.process=None
                if code:raise ValueError('视频编码失败 '+err.decode(errors='replace')[-300:])
                self.names.append(self.file());self.i+=1;self.frames=0
            self.touch=time.monotonic();return {'finished':self.i}
    def finish(self,observations,speeds):
        with self.lock:
            if self.i!=len(self.p['shots']):raise ValueError('视频尚未全部写完')
            # 编码器成功退出后继续核对每个容器的真实视频参数，避免丢帧工程进入剪辑。
            log=[self.p['title']+' · 剪辑交接单','时间线 24 fps，1280 × 720。剪点区间含入点、不含出点。','']
            review=self.p.get('visualReview') or {};rows=review.get('rows',[])
            current=not review.get('stale',True) and [v['id'] for v in rows]==[v['id'] for v in self.p['shots']]
            log.append('画面审片　'+('本版仍有返修镜头' if any(v['result']=='返修' for v in rows) else '本版已完成逐镜复核') if current else '草稿导出　当前版本尚待逐镜画面复核')
            cursor=0
            for index,(shot,name) in enumerate(zip(self.p['shots'],self.names)):
                source=self.temp/'镜头'/name
                meta=json.loads(subprocess.check_output([tool('ffprobe'),'-v','error','-select_streams','v:0','-show_entries','stream=width,height,r_frame_rate,nb_frames','-of','json',str(source)],timeout=45))['streams'][0]
                if (meta['width'],meta['height'],meta['r_frame_rate'],int(meta['nb_frames']))!=(1280,720,'24/1',shot['frames']):
                    self.cache[index].unlink(missing_ok=True)
                    raise ValueError('媒体验收失败：'+name)
                try:remember(self.cache[index],source)
                except OSError:pass  # 缓存空间不足时，已验证的视频仍可正常交付。
                log.extend([f"{shot['id']}  {shot['name']}  [{cursor}, {cursor+shot['frames']})  {shot['frames']} 帧",shot['lens']+' / '+shot['move']+'  '+name,'原文　'+shot['source'],'意图　'+shot['intent'],'接入　'+shot['entry'],'切出　'+shot['exit'],''])
                cursor+=shot['frames']
            log.append(f'合计 {len(self.names)} 镜，{cursor} 帧。复用 {self.hits} 段，本次渲染 {len(self.names)-self.hits} 段。文件参数逐个通过。')
            seedance_package(self.p,self.names,self.temp,tool('ffmpeg'),observations,speeds)
            dialogue_reference=self.temp/'.本镜独立对白.wav'
            include_voice=self.pack_options is not None and self.pack_options.get('includeDialogue',True)
            audio_tracks(self.p,self.temp,self.names,tool('ffmpeg'),dialogue_reference=dialogue_reference if include_voice else None)
            pack_info={}
            if self.pack_options is not None:
                version=build_pack(self.p,self.pack_options,self.temp,self.names[0],tool('ffmpeg'),dialogue_reference)
                dialogue_reference.unlink(missing_ok=True)
                access={kind:secrets.token_hex(32) for kind in ('generation-pack','generation-preview','generation-prompt')}
                atomic(self.temp/'.生成素材索引.json',access)
                pack_info=dict(generationRevision=version,generationShotId=self.p['shots'][0]['id'],
                               sourceRevision=self.pack_options.get('sourceRevision'),generationPackPath=str(self.final/PACK_NAME),
                               **pack_links(self.final.name,access))
            xml=xml_out(self.p,self.final,self.names)
            checked=check_timeline(self.p,xml,self.final,self.temp,tool('ffprobe'))
            atomic(self.temp/'交付自检.json',checked)
            log.append(f"时间线引用及全片预览已自检：{checked['previewFrames']} 帧，{checked['audioTracks']} 条轨，{checked['audioClips']} 个声音片段。")
            # 达芬奇导入 XML 时有的版本只显示“音频 1”，按最终 XML 的真实顺序写出角色对照。
            tracks=ET.fromstring(xml).findall('sequence/media/audio/track')
            log.extend(['','声音轨道']+[f"A{i}　{track.findtext('name') or '对白'}" for i,track in enumerate(tracks,1)])
            report=self.p.get('productionReview')
            if isinstance(report,dict) and report.get('version')==2:
                atomic(self.temp/'逐镜预演复核.json',report)
                label='已通过六项复核' if report.get('accepted') else '工作预览 · 尚有待复核项'
                summary=report.get('summary') or ('旧版记录 · '+str(report.get('open',0))+' 项未签核')
                log.extend(['','审片状态　'+label,summary,'逐帧穿模已检查 '+str(report.get('scannedFrames',0))+' 帧。原始记录及归组详见《逐镜预演复核.json》。'])
            else:
                log.extend(['','审片状态　旧版工作预览 · 缺少六项复核'])
            (self.temp/'剪辑交接单.txt').write_text('\n'.join(log),encoding='utf8')
            (self.temp/'时间线.xml').write_bytes(xml);atomic(self.temp/'可编辑工程.json',self.p);self.temp.rename(self.final)
            return {'path':str(self.final),'xml':str(self.final/'时间线.xml'),**pack_info}
    def cancel(self):
        process=self.process
        if process and process.poll() is None:
            # 编码器可能正阻塞在持锁的管道写入。先终止子进程，再等写入线程退出。
            try:process.kill()
            except ProcessLookupError:pass
        with self.lock:
            if self.process:self.process.kill();self.process.communicate();self.process=None
            shutil.rmtree(self.temp,ignore_errors=True)

def clean_worker_render(key, cancelled):
    render=renders.pop(key,None)
    if render:
        render.cancel()
        operations.record('导出预演','cancelled' if cancelled else 'failed',
                          None if cancelled else RuntimeError())
DRAFTS={'draft':'自动恢复','demo-draft':'白模示例自动恢复','director-draft':'导演版自动恢复','chase-draft':'追逐版自动恢复','sprint-draft':'冲刺版自动恢复'}
def draft_file(route,copy):
    suffix='-并行副本-'+copy if copy and re.fullmatch('[a-f0-9]{12}',copy) else ''
    return SAVE/(DRAFTS[route]+suffix+'.json')
def revision(path):
    if not path.exists():return '0'
    st=path.stat();return f'{st.st_mtime_ns}-{st.st_size}'
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def reply(self,data,mime='application/json',code=200,headers=None):
        if mime=='application/json' and not isinstance(data,bytes):data=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(code)
        for k,v in (headers or {}).items():self.send_header(k,v)
        self.send_header('Content-Type',mime+'; charset=utf-8' if mime.startswith('text/') or mime=='application/json' else mime);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.end_headers()
        try:self.wfile.write(data)
        except (BrokenPipeError,ConnectionResetError):pass
    def local(self):return self.headers.get('Host','').split(':')[0] in ['127.0.0.1','localhost']
    def play_export(self,path,head=False):
        parts=path.split('/',3)
        if not self.local() or len(parts)!=4:return self.send_error(404)
        name=unquote(parts[3])
        if not name or Path(name).name!=name or not re.fullmatch(r'[0-9a-f]{64}',parts[2]):return self.send_error(404)
        directory=(OUT/name).resolve()
        if directory.parent!=OUT:return self.send_error(404)
        kind=parts[1]
        if kind=='movie':
            signature=hmac.digest(TOKEN.encode(),name.encode(),'sha256').hex()
            movie=(directory/'全片预览.mp4').resolve()
            if movie.parent!=directory:return self.send_error(404)
        else:
            index=(directory/'.生成素材索引.json').resolve()
            if index.parent!=directory or not index.is_file():return self.send_error(404)
            try:signature=json.loads(index.read_text(encoding='utf8'))[kind]
            except (KeyError,ValueError,TypeError):return self.send_error(404)
            if kind=='generation-preview':
                silent=(directory/'Seedance参考'/'静音版').resolve()
                if silent!=directory/'Seedance参考'/'静音版':return self.send_error(404)
                movies=list(silent.glob('*.mp4'))
                if len(movies)!=1:return self.send_error(404)
                movie=movies[0].resolve()
                if movie.parent!=silent:return self.send_error(404)
            else:
                movie=(directory/(PACK_NAME if kind=='generation-pack' else '生成提示词.txt')).resolve()
                if movie.parent!=directory:return self.send_error(404)
        if not isinstance(signature,str) or not hmac.compare_digest(signature,parts[2]) or not movie.is_file():
            return self.send_error(404)
        # 浏览器在拖播放头时按字节分段读取，避免将长片全部读进内存。
        size=movie.stat().st_size
        first,last=0,size-1
        requested=self.headers.get('Range')
        if requested:
            span=re.fullmatch(r'bytes=(\d*)-(\d*)',requested)
            if span and any(span.groups()):
                a,b=span.groups()
                first=max(0,size-int(b)) if not a else int(a)
                last=min(size-1,int(b)) if a and b else size-1
            else:first=size
            if first>last:
                self.send_response(416);self.send_header('Content-Range',f'bytes */{size}');self.end_headers();return
        self.send_response(206 if requested else 200)
        if kind=='generation-pack':
            self.send_header('Content-Disposition',"attachment; filename*=UTF-8''"+quote(name+'-'+PACK_NAME,safe=''))
        self.send_header('Content-Type',{'generation-pack':'application/zip','generation-prompt':'text/plain; charset=utf-8'}.get(kind,'video/mp4'))
        self.send_header('Accept-Ranges','bytes')
        self.send_header('Content-Length',str(last-first+1))
        if requested:self.send_header('Content-Range',f'bytes {first}-{last}/{size}')
        self.end_headers()
        if head:return
        try:
            with movie.open('rb') as file:
                file.seek(first);remaining=last-first+1
                while remaining:
                    chunk=file.read(min(262144,remaining))
                    if not chunk:break
                    self.wfile.write(chunk);remaining-=len(chunk)
        except (BrokenPipeError,ConnectionResetError):pass
    def do_HEAD(self):
        path=urlparse(self.path).path
        if path.startswith('/take-media/') and self.local():return take_media.serve(self,SAVE,path,head=self.command=='HEAD')
        if path.startswith(('/movie/','/generation-pack/','/generation-preview/','/generation-prompt/')):return self.play_export(path,True)
        self.send_error(404)
    def do_GET(self):
        if not self.local():return self.reply({'error':'local only'},code=403)
        path=urlparse(self.path).path
        if path.startswith('/take-media/') and self.local():return take_media.serve(self,SAVE,path,head=self.command=='HEAD')
        if path.startswith(('/movie/','/generation-pack/','/generation-preview/','/generation-prompt/')):return self.play_export(path)
        if path=='/api/desktop-status' and os.getenv('STAGECUT_DESKTOP')=='1':
            with lock:return self.reply({'working':bool(renders) or any(item['state'] in ('working','saving') for item in tasks.values())})
        if path=='/api/cinema-sources':
            try:return self.reply(cinema_documents())
            except (OSError, UnicodeError):return self.reply({'error':'导演资料读取失败，请检查本机安装文件。'},code=503)
        if path=='/api/work-readiness':
            # Passive capability inventory only. Never run a model/voice endpoint here.
            try:
                cfg=ai.read()
                model=('codex-available' if ai.cli_path() else 'unconfigured') if cfg['provider']=='codex' else ('compatible-configured' if cfg.get('baseUrl') and cfg.get('model') else 'unconfigured')
            except ValueError:model='unavailable'
            try:
                local_voice=(sys.platform=='darwin' and Path('/usr/bin/say').is_file()) or bool(shutil.which('espeak-ng'))
                voice='qwen-local' if qwen_available() else 'configured' if mm.public_settings()['configured'] else 'local-possible' if local_voice else 'unconfigured'
            except ValueError:voice='unavailable'
            return self.reply(dict(model=model,voice=voice,encoding=bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))))
        if path=='/api/ai-settings':
            try:return self.reply(ai.public(ai.read()))
            except ValueError as error:return self.reply({'error':str(error)},code=400)
        if path=='/api/runway-settings':
            try:return self.reply(runway_connection.status())
            except ValueError as error:return self.reply({'error':str(error)},code=400)
        if path=='/api/library':
            with lock:return self.reply({'projects':store.listing(),'legacy':[p.name for p in SAVE.glob('*.json') if '自动恢复' in p.name]})
        if path=='/api/mm-info':
            try:return self.reply(mm.public_settings())
            except ValueError as error:return self.reply({'error':str(error)},code=400)
        if path=='/minimax':return self.reply((ROOT/'minimax.html').read_bytes(),'text/html')
        if path=='/api/info':return self.reply({'app':'stagecut','token':TOKEN,'directorSheet':2,'reviewBuild':REVIEW_BUILD,'dialogueTracks':1,'cameraDesk':2,'outlineProgress':2,'taskProgress':3,'rehearsalPreview':1,'singleShot':2})
        if path.startswith('/api/task/'):
            since=parse_qs(urlparse(self.path).query).get('since',[None])[0]
            try:
                key=path.rsplit('/',1)[-1]
                with lock:state=public_task(load_task(key),since,rehearsal_clocks.get(key))
                return self.reply(state)
            except (ValueError,OSError):return self.reply({'error':'读取任务记录失败，请检查工程磁盘后重连。'},code=503)
        if path.removeprefix('/api/') in DRAFTS and path.startswith('/api/'):
            f=draft_file(path.split('/')[-1],self.headers.get('X-Draft-Copy',''))
            with lock:return self.reply(f.read_bytes() if f.exists() else None,headers={'X-Draft-Revision':revision(f)})
        name={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/interface-motion.css':'interface-motion.css','/sample.json':'sample.json','/director.json':'director.json'}.get(path)
        if path=='/director.json':name='examples/08.json'
        if path in {f'/examples/{i:02d}.json' for i in range(1,10)}:name=path.lstrip('/')
        if name and (ROOT/name).is_file():return self.reply((ROOT/name).read_bytes(),mimetypes.guess_type(name)[0] or 'application/octet-stream')
        return self.reply({'error':'未找到'},code=404)
    def do_POST(self):
        if not self.local() or self.headers.get('X-Studio-Token')!=TOKEN:return self.reply({'error':'无效本机请求'},code=403)
        request_operation=None
        try:
            if self.path=='/api/take-media':return self.reply(take_media.receive(self,SAVE,tool('ffprobe')))
            size=int(self.headers.get('Content-Length','0'))
            if not 0<=size<=180*1024*1024:raise ValueError('单次请求超过 180 MB')
            raw=self.rfile.read(size);path=self.path.split('/')
            if path[2]=='bed':
                r=renders[path[3]];i=int(path[4]);at=int(path[5])
                with r.lock:
                    if not 0<=i<len(r.p['shots']) or at<0:raise ValueError('无效声音区间')
                    dest=r.temp/(f'.bed-{i}.pcm');prev=dest.stat().st_size if dest.exists() else 0
                    if prev!=at*2000 or not raw or len(raw)%2000 or prev+len(raw)>r.p['shots'][i]['frames']*2000:raise ValueError('声音帧数不匹配')
                    with dest.open('ab') as sink:sink.write(raw)
                return self.reply({'ok':True})
            if path[2]=='frames':
                r=renders[path[3]];return self.reply(r.add(int(path[4]),int(path[5]),raw))
            d=json.loads(raw or b'{}');action=path[2]
            if action=='generation-prompt':
                return self.reply({'prompt':draft_prompt(d)})
            if action=='operation-log':return self.reply({'entries':operations.recent()})
            if action=='export-job':
                browser=browser_path()
                if not browser:return self.reply({'inline':True})
                request_operation='后台导出'
                preflight_inputs(valid(d['project']))
                key=unique()
                owner=work_items.owner(d.get('workOrigin'),'export-job')
                export_workers.register(key,{k:d[k] for k in ('project','audioProject','audioIndex','warnings') if k in d})
                result=task(lambda update:export_workers.run(key,self.server.server_port,browser,update,clean_worker_render),
                            report=True,work_item=owner,job_key=key,operation=request_operation)
                return self.reply(result)
            if action in ('export-worker-read','export-worker-progress','export-worker-finish','export-worker-cancel'):
                result=export_workers.message(d['job'], action.split('-')[-1],d)
                return self.reply(result)
            if action=='work-items':
                with lock:items=work_items.current(d['project'],d['episode'],load_task)
                return self.reply({'items':items})
            if action in ('work-item-result','work-item-consume'):
                with lock:
                    record=work_items.access(d['job'],d['project'],d['episode'],load_task)
                    if action=='work-item-consume':
                        if record['state']!='done':raise Conflict('任务还没有完成。')
                        work_items.consume(d['job'],record)
                        tasks.pop(d['job'],None)
                        return self.reply({'ok':True})
                    result=public_task(record)
                    if record['workItem']['kind']=='export-job' and result['state']=='done':
                        value=result['value']
                        result['value']={**value,'preview':export_preview(value['path'])}
                    return self.reply({'owner':record['workItem'],**result})
            if action=='ai-settings':
                with operations.track('保存 AI 设置'):result=ai.save(d)
                return self.reply(result)
            if action=='ai-test':
                with operations.track('测试 AI 连接'):result=test_connection(d)
                return self.reply(result)
            if action=='runway-settings':
                if d.get('clearKey') is True:
                    with operations.track('移除 Runway API Key'):result=runway_connection.forget()
                else:
                    with operations.track('测试 Runway 连接'):result=runway_connection.connect(d)
                return self.reply(result)
            if action=='library':
                with lock:
                    if d.get('op')=='legacy':
                        name=d.get('name','')
                        if name not in [p.name for p in SAVE.glob('*.json') if '自动恢复' in p.name]:raise ValueError('旧版工程不存在')
                        return self.reply(valid(json.loads((SAVE/name).read_text())))
                    if d['op']=='save':
                        request_operation='自动保存作品'
                        return self.reply(outline_store.save_episode(d,valid))
                    with operations.track(LIBRARY_OPERATIONS.get(d.get('op'))):result=store.act(d,valid)
                    return self.reply(result)
            if action in DRAFTS:
                copy=self.headers.get('X-Draft-Copy','');requested=self.headers.get('X-Draft-Revision')
                with lock:
                    dest=draft_file(action,copy)
                    if requested is not None and requested!=revision(dest):
                        # 两个窗口从同一旧版本开始修改时，各自保存，避免后写入的窗口盖掉前一个。
                        copy=unique();dest=draft_file(action,copy)
                    atomic(dest,valid(d))
                    return self.reply({'ok':True,'copy':copy},headers={'X-Draft-Revision':revision(dest)})
            elif action=='rehearsal-current':
                with lock:result=rehearsals.current(d['project'],d['episode'],load_task)
            elif action=='rehearsal-preview':
                # 读磁盘与编译快照不占任务更新锁；返回时核对作品仍指向同一版排演。
                def read_record(key):
                    with lock:return dict(load_task(key))
                result=rehearsals.preview(d['project'],d['episode'],d.get('job'),read_record,SAVE/'.拆镜断点')
                if result['job']:
                    with lock:current=rehearsals.current(d['project'],d['episode'],load_task)
                    if current['job']!=result['job']:raise Conflict('作品已发生修改，请重新打开排镜页。')
                if result['project']:
                    # 单独标注发给浏览器的副本，正式结果仍可在完成全片核验后正常保存。
                    result['project']={**result['project'], 'rehearsePreviewOnly':True}
            elif action=='rehearsal-commit':
                with lock:result=rehearsals.commit(d,load_task,valid)
            elif action=='outline-retry-save':
                with lock:
                    key=d.get('job');record=load_task(key)
                    if record.get('state')!='done':
                        if not record.get('canRetrySave'):raise ValueError('这项任务没有待重试的保存')
                        record['state']='saving'
                        outline_store.remember(key,record)
                        outline_store.finish(key,record)
                    result=public_task(record)
            elif action=='single-shot':
                request_operation='生成单镜头'
                brief=read_brief(d.get('brief'))
                request=single_shots.request_id(d['request']) if 'request' in d else None
                def build(update):
                    def progress(message):
                        update({**message,'total':5,'percent':message['completed']*20} if request else message)
                    return valid(build_single_shot(brief,progress))
                result=task(build,report=True,model_job=True,operation=request_operation,
                            single_request=request,single_fingerprint=single_shots.fingerprint(brief) if request else None)
            elif action=='single-shot-retry-save':
                request_operation='保存单镜头工程'
                with lock:
                    key=single_shots.request_id(d.get('job'));record=load_task(key)
                    if 'single' not in record or record['state']!='done' and not record.get('canRetrySave'):
                        raise ValueError('这次没有等待保存的镜头。')
                    if record.get('canRetrySave'):
                        single_shots.finish(key,record,valid)
                        operations.record(request_operation,'succeeded')
                    result=public_task(record)
            elif action=='custom-whitebox':
                request_operation='生成自定义白模'
                brief=brief_text(d.get('brief'))
                result=task(lambda update:generate_whitebox(brief,update),report=True,model_job=True,
                            operation=request_operation,work_item=work_items.owner(d.get('workOrigin'),action))
            elif action=='empty-episode':result=manual('待排镜','')
            elif action in ('outline','outline-current','split'):
                request_operation={'outline':'导演拆镜','split':'逐行建镜' if d.get('manual') else '导演排演'}.get(action)
                if d.get('project'):
                    with lock:d['settings']=store.director_settings(d['project'],d.get('rulesVersion'),d.get('localSettings',''))
                if not d.get('script','').strip():raise ValueError('请输入剧本')
                scope=outline_key(d) if action in ('outline','outline-current') else None
                if action=='outline-current':
                    with lock:
                        key=outline_jobs.get(scope) or outline_store.latest(scope)
                        entry=load_task(key)
                        found={'job':key,'startedAt':entry['startedAt'],'state':entry['state']} if entry else {'job':None}
                    return self.reply(found)
                def make(update,on_batch=None):
                    if d.get('manual'):return manual(d['script'],d.get('settings',''))
                    project=split_ai(d['script'],d.get('settings',''),d.get('library',[]),update,SAVE/'.拆镜断点',outline_only=action=='outline',approved=d.get('outline'),progress_event=update,on_batch=on_batch)
                    if action=='outline':return project
                    return with_voices(project,update)
                # 场景参考改变后，用户主动生成时应开启新任务。恢复查询只依赖作品与已保存的文字。
                assets=hashlib.sha256(json.dumps(d.get('library',[]),sort_keys=True,ensure_ascii=False).encode()).hexdigest() if scope else None
                with lock:
                    source=outline_store.context(scope,d) if scope else None
                    rehearsal=rehearsals.source(d) if action=='split' and d.get('episode') and not d.get('manual') else None
                    result=task(make,report=True,model_job=not d.get('manual'),outline=scope,assets=assets,source=source,rehearsal=rehearsal,
                                measure_rehearsal=action=='split' and not d.get('manual'),operation=request_operation)
            elif action=='revise-director-note':
                result=task(lambda update:director_note_revision(d,update),report=True,model_job=True,operation='修改导演意见')
            elif action=='revise':result=task(lambda update:revise_request(d,update),report=True,model_job=True,operation='返修镜头',
                                            work_item=work_items.owner(d.get('workOrigin'),'revise'))
            elif action=='mm-cast':
                speaker=str(d.get('speaker','')).strip()
                if not speaker:raise ValueError('请填写角色名。')
                def cast(update):
                    text='正在为'+speaker[:80]+'选择参考音色'
                    update(dict(phase='cast',state='working',text=text,detail='读取角色年龄与声线设定'))
                    return mm.casting(str(d.get('title',''))[:160],speaker[:80],str(d.get('note',''))[:500],str(d.get('script',''))[:10000],
                                      activity=lambda event:update(dict(phase='cast',text=text,**event)))
                result=task(cast,report=True,model_job=True,operation='选择配音声线')
            elif action=='mm-settings':result=mm.save_settings(d)
            elif action=='mm-voice':
                with operations.track('合成 MiniMax 配音'):result=mm.synth(d,tool('ffmpeg'))
            elif action=='voice':result=task(lambda update:voice_request(d,update),report=True,operation='生成参考对白',
                                           work_item=work_items.owner(d.get('workOrigin'),'voice'))
            elif action=='voice-batch':
                def voice_batch(update):
                    reference_voices(d['shots'],d['roles'],{'title':d.get('title',''),'script':d.get('script','')},update)
                    return d['shots']
                result=task(voice_batch,report=True,operation='批量替换对白',work_item=work_items.owner(d.get('workOrigin'),'voice-batch'))
            elif action=='visual':result=task(lambda update:visual_review(d['packets'],update),report=True,model_job=True,operation='AI 审片',
                                            work_item=work_items.owner(d.get('workOrigin'),'visual'))
            elif action=='global':result=task(lambda update:global_rule(d['project'],d['role'],d['rule'],update),report=True,model_job=True,operation='应用全片角色设定',
                                            work_item=work_items.owner(d.get('workOrigin'),'global'))
            elif action=='reframe':result=reframe(d['shot'],d['roles'])
            elif action=='export-preflight':
                result=preflight_inputs(valid(d))
            elif action=='begin':
                export_key=d.pop('exportWorkerID',None)
                request_operation='导出预演'
                operations.record(request_operation,'started')
                preflight_inputs(valid(d)) # 在任何绘制或编码前提示缺少对白等可修正项目问题。
                r=Render(d);r.export_worker=export_key;renders[r.key]=r;result={'id':r.key,'cached':[f.is_file() for f in r.cache]}
                if export_key:
                    try:export_workers.attach(export_key,r.key)
                    except KeyError:
                        clean_worker_render(r.key,True)
                        raise ValueError('后台导出已结束。')
            elif action=='reuse':result=renders[d['id']].reuse(d['index'])
            elif action=='finish':
                r=renders[d['id']];result=r.finish(d.get('observations',{}),d.get('speeds',{}));renders.pop(r.key,None)
                result['preview']=export_preview(result['path'])
                if r.export_worker:
                    result['workerCompleted']=export_workers.publish_export(r.export_worker,result,r.p)
                operations.record('导出预演','succeeded')
            elif action=='abort':
                r=renders.pop(d['id'],None)
                if r:
                    r.cancel()
                    outcome='failed' if d.get('failed') is True else 'cancelled'
                    operations.record('导出预演',outcome,RuntimeError() if outcome=='failed' else None)
                result={'ok':True}
            elif action=='reveal':
                target=Path(d['path']).resolve()
                if target.parent!=OUT or not target.is_dir():raise ValueError('交付目录无效')
                if sys.platform=='win32':os.startfile(str(target))
                else:subprocess.Popen(['/usr/bin/open' if sys.platform=='darwin' else 'xdg-open',str(target)])
                result={'ok':True}
            else:raise ValueError('未知操作')
            self.reply(result)
        except Conflict as e:
            operations.record(request_operation,'failed',e)
            self.reply({'error':str(e)},code=409)
        except Exception as e:
            operations.record(request_operation,'failed',e)
            self.reply({'error':str(e)},code=400)
def recover_durable_tasks():
    # 只扫尚在处理的任务标记。即使没有用户打开作品，重启也会补写已经生成的最终结果。
    for key in (*outline_store.pending(),*single_shots.saving_keys()):
        try:
            with lock:load_task(key)
        except (OSError,ValueError):
            # 保留原始文件与标记，磁盘恢复后客户端仍可再次读取。
            continue

def cleanup():
    recover_durable_tasks()
    while True:
        time.sleep(60)
        for k,r in list(renders.items()):
            if time.monotonic()-r.touch>1800 and not r.lock.locked():
                renders.pop(k,None);r.cancel()
                operations.record('导出预演','failed',TimeoutError())
if __name__=='__main__':
    server=ThreadingHTTPServer(('127.0.0.1',PORT),Handler);threading.Thread(target=cleanup,daemon=True).start()
    address=f'http://127.0.0.1:{server.server_port}'
    prefix='STAGECUT_READY ' if os.getenv('STAGECUT_DESKTOP')=='1' else '分镜预演工作台 '
    print(prefix+address,flush=True);server.serve_forever()
