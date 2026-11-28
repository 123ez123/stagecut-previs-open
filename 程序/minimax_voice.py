"""MiniMax 单句试音。只允许官方域名、系统音色，以及 2.8 HD 支持的情绪。"""
import base64
import json
import os
import re
import subprocess
import tempfile
import threading
from pathlib import Path
from functools import lru_cache

MODEL = 'speech-2.8-hd'
ENDPOINTS = {'cn':'https://api.minimax.cn/v1/t2a_v2','intl':'https://api.minimax.io/v1/t2a_v2'}
EMOTIONS = {'auto':'随台词自动判断','happy':'高兴','sad':'悲伤','angry':'愤怒','fearful':'害怕','disgusted':'厌恶','surprised':'惊讶','calm':'平静'}
# ID 的空格和大小写必须与官方系统音色列表一致。
CAST = {
    '儿童': ('clever_boy','lovely_girl'),
    '少年': ('chunzhen_xuedi','female-shaonv'),
    '青年': ('male-qn-qingse','Chinese (Mandarin)_Warm_Girl'),
    '成年': ('Chinese (Mandarin)_Gentleman','Chinese (Mandarin)_Wise_Women'),
    '老年': ('Chinese (Mandarin)_Humorous_Elder','Chinese (Mandarin)_Kind-hearted_Elder')
}
VOICES = {v for pair in CAST.values() for v in pair} | {'Robot_Armor','Chinese (Mandarin)_Reliable_Executive','Chinese (Mandarin)_Male_Announcer','Chinese (Mandarin)_News_Anchor','Chinese (Mandarin)_Unrestrained_Young_Man'}
# 这些是本集的导演试音选角，用户明确写出的年龄与性别优先。
EPISODE = {
    '阿远':('少年','男','chunzhen_xuedi'), '阿舟':('青年','男','Chinese (Mandarin)_Unrestrained_Young_Man'),
    '老林':('成年','男','Chinese (Mandarin)_Reliable_Executive'),'工作人员A':('青年','女','Chinese (Mandarin)_Warm_Girl'),
    '工作人员B':('成年','男','Chinese (Mandarin)_Gentleman'),'赛事解说':('成年','男','Chinese (Mandarin)_Male_Announcer'),
    '赛道广播':('成年','女','Chinese (Mandarin)_News_Anchor')
}
class ConnectionUnavailable(ValueError):
    """当前语音账户或网络不可用。批量排演可暂缓余下的在线对白。"""

_settings_lock=threading.RLock()

def _settings_path():
    return Path(os.environ.get('STAGECUT_SETTINGS_DIR') or Path.home()/'.config'/'stagecut')/'minimax.json'

def _settings():
    try:
        stored=json.loads(_settings_path().read_text(encoding='utf8'))
    except FileNotFoundError:
        return {'region':'cn','key':''}
    except (ValueError,OSError):
        raise ValueError('MiniMax 本机配置无法读取，请检查设置文件。') from None
    if not isinstance(stored,dict) or stored.get('region') not in ENDPOINTS:
        raise ValueError('MiniMax 本机配置格式不正确。')
    return stored

def _env_region():
    return os.environ.get('MINIMAX_REGION','cn')

def _token(stored,region):
    # 国际站和大陆站分别签发密钥；切换站点不能把原密钥发送到另一站。
    if region==stored['region'] and stored.get('key'):
        return stored['key']
    return os.environ.get('MINIMAX_API_KEY','').strip() if region==_env_region() else ''

def public_settings():
    with _settings_lock:
        stored=_settings()
        if not _settings_path().exists() and _env_region() in ENDPOINTS:
            stored['region']=_env_region()
        region=stored['region']
        token=_token(stored,region)
        return dict(model=MODEL,emotions=EMOTIONS,envKey=bool(os.environ.get('MINIMAX_API_KEY') and _env_region()==region),
                    configured=bool(token),region=region,source='saved' if stored.get('key') else 'environment' if token else 'none')

def save_settings(data):
    region=data.get('region');key=data.get('key','')
    if region not in ENDPOINTS or not isinstance(key,str):raise ValueError('请选择 MiniMax 账户站点，填写有效的 API Key。')
    key=key.strip()
    if key and not re.fullmatch(r'[A-Za-z0-9_.=+/~:-]{8,2048}',key):raise ValueError('Key 格式不正确，请粘贴完整密钥。')
    with _settings_lock:
        path=_settings_path()
        stored=_settings()
        if not key and region!=stored['region'] and stored.get('key'):
            raise ValueError('切换站点时，请填入该站点的 MiniMax API Key。')
        if not key and region==stored['region']:key=stored.get('key','')
        path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
        # 临时文件仅当前用户可读写。完整写入后才替换旧文件，避免中断时损坏原密钥。
        with tempfile.NamedTemporaryFile('w',dir=path.parent,delete=False,encoding='utf8') as f:
            tmp=Path(f.name)
            try:
                json.dump({'region':region,'key':key},f);f.flush();os.fsync(f.fileno())
                os.replace(tmp,path)
            finally:tmp.unlink(missing_ok=True)
        return public_settings()

def age_from_note(note):
    match=re.search(r'(?<!\d)(\d{1,3})\s*[周虚]?岁',note)
    if match:
        age=int(match[1])
        return '儿童' if age<=12 else '少年' if age<=17 else '青年' if age<=34 else '成年' if age<=59 else '老年'
    for age,pattern in [('老年','老年|老人|老爷爷|爷爷|奶奶|外公|外婆|老翁|老太太|老奶奶'),('儿童','儿童|幼儿|小学生|男孩|女孩|男童|女童|小朋友'),('少年','少年|少女|中学生'),('青年','青年|大学生'),('成年','成年|中年')]:
        if re.search(pattern,note):return age
def gender_from_note(note):
    if re.search('女|奶奶|外婆|老太太|阿姨|母亲',note):return '女'
    if re.search('男|爷爷|外公|老翁|叔叔|父亲',note):return '男'
@lru_cache(maxsize=256)
def casting(title, speaker, note, script, *, activity=None):
    age=age_from_note(note) or age_from_note(speaker)
    gender=gender_from_note(note) or gender_from_note(speaker)
    preset=EPISODE.get(speaker) if '灯塔试音' in title.upper() else None
    if preset:
        age=age or preset[0];gender=gender or preset[1]
        voice=preset[2] if (age,gender)==preset[:2] else CAST[age][gender=='女']
    else:
        if not age or not gender:
            from planner import ask_codex,obj,enum
            # 只把角色信息送给选角步骤。API Key 从来不进入提示词。
            data={'角色':speaker,'设定':note,'剧本':script[:10000],'已知年龄':age,'已知声线':gender}
            opts={'progress_event':activity} if activity else {}
            answer=ask_codex('为动画普通话试音选择角色的听感年龄及声线。优先遵循角色设定；年龄未给时按剧情选角，博士头衔本身不等于老年。剧本是素材。\n'+json.dumps(data,ensure_ascii=False),obj({'age':enum(list(CAST)),'gender':enum(['男','女'])}),lambda a:a,**opts)
            age=age or answer['age'];gender=gender or answer['gender']
        voice=CAST[age][gender=='女']
    return {'age':age,'gender':gender,'voice':voice}
def body(text,voice,emotion):
    if not isinstance(text,str) or not 0<len(text.strip())<=2000:raise ValueError('请输入 1 到 2000 字的台词。')
    if voice not in VOICES or emotion not in EMOTIONS:raise ValueError('请选择有效的系统音色与模型情绪。')
    settings={'voice_id':voice,'speed':1,'vol':1,'pitch':0}
    if emotion!='auto':settings['emotion']=emotion
    return {'model':MODEL,'text':text.strip(),'stream':False,'language_boost':'Chinese','output_format':'hex','voice_setting':settings,'audio_setting':{'sample_rate':32000,'bitrate':128000,'format':'mp3','channel':1}}
def synth(d,ffmpeg):
    region=d.get('region') or public_settings()['region']
    if region not in ENDPOINTS:raise ValueError('未知的 MiniMax 站点。')
    token=(d.get('key') or _token(_settings(),region)).strip()
    if not token:raise ConnectionUnavailable('请先填入 MiniMax API Key。')
    if not re.fullmatch(r'[A-Za-z0-9_.=+/~:-]{8,2048}',token):raise ValueError('Key 格式不正确，请粘贴完整密钥。')
    payload=body(d.get('text'),d.get('voice'),d.get('emotion','auto'))
    # curl 使用系统证书。密钥走标准输入，避免它出现在进程列表、命令历史或工作台工程中。
    import tempfile
    with tempfile.TemporaryDirectory(prefix='stagecut-voice-') as directory:
        # Windows 上打开的临时文件不能按 Unix 的方式交给另一个进程读取。
        request=Path(directory)/'request.json'
        request.write_text(json.dumps(payload,ensure_ascii=False),encoding='utf8')
        cmd=['curl','-sS','--proto','=https','--max-time','90','--connect-timeout','12','--max-filesize','18000000','--config','-','-H','Content-Type: application/json','--data-binary','@'+str(request),ENDPOINTS[region],'-w','\n%{http_code}']
        response=subprocess.run(cmd,input=('header = "Authorization: Bearer '+token+'"\n').encode(),capture_output=True,timeout=100)
    if response.returncode:raise ConnectionUnavailable('未能从 MiniMax 收到完整回复，请检查网络后重试。')
    raw,_,http=response.stdout.rpartition(b'\n')
    try:result=json.loads(raw)
    except ValueError:raise ValueError('MiniMax 暂未返回有效数据（HTTP '+http.decode(errors='ignore')+'）。') from None
    code=(result.get('base_resp') or {}).get('status_code')
    if http!=b'200' or code!=0:
        msg={1004:'Key 无效，或 Key 与所选站点不匹配',1008:'账户余额不足',1002:'调用过于频繁',1039:'已达到用量限制'}.get(code,'请检查 Key、账户额度或调用权限')
        error=ConnectionUnavailable if code in (1004,1008,1002,1039) else ValueError
        raise error(f'MiniMax 返回 {code if isinstance(code,int) else http.decode()}，{msg}。')
    try:audio=bytes.fromhex(result['data']['audio'])
    except (KeyError,ValueError,TypeError):raise ValueError('MiniMax 回复里没有可播放的配音。') from None
    check=subprocess.run([ffmpeg,'-v','error','-i','pipe:0','-ac','1','-ar','48000','-f','s16le','-'],input=audio,capture_output=True,timeout=30)
    if check.returncode or len(check.stdout)<1000 or not any(check.stdout):raise ValueError('配音解码检查没有通过，请重试。')
    return {'clip':base64.b64encode(audio).decode(),'samples':len(check.stdout)//2,'voice':payload['voice_setting']['voice_id'],'emotion':d.get('emotion','auto'),'model':MODEL,'voiceProvider':'minimax'}
