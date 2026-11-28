"""工作台全局的导演模型连接；凭据只在本机服务内读取。"""
import base64
from contextlib import contextmanager
from contextvars import ContextVar
import ipaddress
import json
import math
import mimetypes
import os
from pathlib import Path
import shutil
import ssl
import sys
import tempfile
import threading
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler, HTTPSHandler


_LOCK = threading.RLock()
_SESSION = ContextVar('stagecut_ai_session', default=None)
DIRECTOR_PRESETS = {
    'deepseek': {
        'baseUrl':'https://api.deepseek.com', 'model':'deepseek-flash',
        'keys':'https://platform.deepseek.com/api_keys', 'docs':'https://api-docs.deepseek.com/',
    },
    'kimi': {
        'baseUrl':'https://api.moonshot.cn/v1', 'model':'kimi-k3.1-pro',
        'keys':'https://platform.kimi.com/console/api-keys', 'docs':'https://platform.kimi.com/docs/overview',
    },
    'kimi-global': {
        'baseUrl':'https://api.moonshot.ai/v1', 'model':'kimi-k3.1-pro',
        'keys':'https://platform.kimi.ai/console/api-keys', 'docs':'https://platform.kimi.ai/docs/get-your-api-key',
    },
}
API_PROVIDERS = ('compatible', *DIRECTOR_PRESETS)


def settings_path():
    return Path(os.environ.get('STAGECUT_SETTINGS_DIR') or Path.home()/'.config'/'stagecut')/'ai-connection.json'


def cli_path():
    paths = [shutil.which('codex'), '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex']
    return next((str(p) for p in paths if p and Path(p).is_file() and os.access(p, os.X_OK)), None)


def _read_settings():
    path = settings_path()
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
        if not isinstance(data,dict) or data.get('provider') not in ('codex', *API_PROVIDERS):
            raise ValueError()
        if 'profiles' not in data:
            # 旧版即使选中 Codex，也会把自定义 API 的设置留在最外层。
            legacy = {k:data.get(k,'') for k in ('baseUrl','model','apiKey')}
            return {'provider':data['provider'],'profiles':{'compatible':legacy}}
        profiles = data['profiles']
        if not isinstance(profiles,dict):
            raise ValueError()
        for provider,config in profiles.items():
            if provider not in API_PROVIDERS or not isinstance(config,dict):
                raise ValueError()
            if any(not isinstance(config.get(k),str) for k in ('baseUrl','model','apiKey')):
                raise ValueError()
            if provider in DIRECTOR_PRESETS and config['baseUrl'] != DIRECTOR_PRESETS[provider]['baseUrl']:
                raise ValueError()
        return {'provider':data['provider'],'profiles':profiles}
    except FileNotFoundError:
        return {'provider':'codex','profiles':{}}
    except (OSError, ValueError):
        raise ValueError('无法读取本机 AI 连接配置，请检查设置文件。') from None


def _profile(state,provider):
    preset = DIRECTOR_PRESETS.get(provider,{})
    config = {'baseUrl':preset.get('baseUrl',''),'model':preset.get('model',''),'apiKey':'','verified':False}
    config.update(state['profiles'].get(provider,{}))
    return config


def read():
    state = _read_settings()
    provider = state['provider']
    selected = 'compatible' if provider == 'codex' else provider
    return {'provider':provider,**_profile(state,selected),'profiles':state['profiles']}


def active():
    return _SESSION.get() or read()


@contextmanager
def session():
    """一轮排镜使用同一份连接快照，修改设置只影响下一个任务。"""
    mark = _SESSION.set(active())
    try:
        yield
    finally:
        _SESSION.reset(mark)


def public(data):
    def view(config):
        return {k:config[k] for k in ('baseUrl','model')} | {
            'hasKey':bool(config.get('apiKey')),'verified':bool(config.get('verified'))}
    return {'provider':data['provider'],**view(data),'codexAvailable':bool(cli_path()),
            'presets':DIRECTOR_PRESETS,
            'profiles':{name:view(_profile(data,name)) for name in API_PROVIDERS}}


def is_local(host):
    if host == 'localhost':
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def address(raw):
    if not isinstance(raw,str) or any(ord(c)<33 for c in raw.strip()) or '\\' in raw:
        raise ValueError('请输入有效的 API 基础地址。')
    try:
        parts = urlsplit(raw.strip().rstrip('/'))
        host = parts.hostname
        _ = parts.port
        valid = host and not (parts.username or parts.password or parts.query or parts.fragment)
    except ValueError:
        valid = False
    if not valid or parts.scheme not in ('http','https'):
        raise ValueError('API 地址应包含协议和主机，密钥请填在单独的输入框。')
    if parts.scheme == 'http' and not is_local(host):
        raise ValueError('远程 API 请使用 HTTPS。本机模型可使用 http://localhost 地址。')
    return parts.geturl().removesuffix('/chat/completions').rstrip('/')


def api_key(value):
    if not isinstance(value,str) or len(value)>8192 or not all(33<=ord(c)<=126 for c in value.strip()):
        raise ValueError('API Key 格式无效，请重新粘贴。')
    return value.strip()


def _draft(changes,state,*,saving=False):
    provider = changes.get('provider',state['provider'])
    if provider not in ('codex',*API_PROVIDERS):
        raise ValueError('请选择本地 Codex 或兼容 API。')
    selected = 'compatible' if provider == 'codex' else provider
    old = _profile(state,selected)
    if provider=='codex':
        return {'provider':provider,**old}
    base = address(changes.get('baseUrl',old['baseUrl']))
    if provider in DIRECTOR_PRESETS and base!=DIRECTOR_PRESETS[provider]['baseUrl']:
        raise ValueError('请选用该平台的官方地址。自定义地址请用「其他兼容 API」。')
    model = changes.get('model',old['model'])
    if not isinstance(model,str) or not model.strip() or len(model)>300 or any(ord(c)<32 for c in model):
        raise ValueError('请输入供应商提供的模型 ID。')
    key = api_key(changes.get('apiKey',''))
    # 只有同一厂商、同一地址可以沿用已保存的密钥。
    saved = old['apiKey'] if base==old['baseUrl'] and not changes.get('clearKey') else ''
    key = key or saved
    if not key and not is_local(urlsplit(base).hostname) and not (saving and changes.get('clearKey')):
        raise ValueError('请填写这个 API 地址自己的密钥。')
    verified = bool(old.get('verified')) and (base,model.strip(),key)==(old['baseUrl'],old['model'],old['apiKey'])
    return {'provider':provider,'baseUrl':base,'model':model.strip(),'apiKey':key,'verified':verified}


def draft(changes, *, saving=False):
    return _draft(changes,_read_settings(),saving=saving)


def write_private_settings(path,data):
    path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    # 临时文件一开始就只有本人可读写。同步后原子替换，避免留下半份配置。
    fd,tmp = tempfile.mkstemp(prefix='.ai-',dir=path.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as file:
            json.dump(data,file,ensure_ascii=False)
            file.flush()
            os.fsync(file.fileno())
        os.replace(tmp,path)
    finally:
        Path(tmp).unlink(missing_ok=True)


def save(changes):
    with _LOCK:
        state = _read_settings()
        provider = changes.get('provider',state['provider'])
        if provider in DIRECTOR_PRESETS:
            if not changes.get('clearKey'):
                raise ValueError('先点击「测试并连接」，通过后会自动启用。')
            state['profiles'][provider] = {**_profile(state,provider),'apiKey':'','verified':False}
            if state['provider']==provider:
                state['provider']='codex'
        else:
            config = _draft(changes,state,saving=True)
            state['provider'] = config.pop('provider')
            if provider=='compatible' or changes.get('clearKey'):
                if provider=='codex':
                    config.update(apiKey='',verified=False)
                state['profiles']['compatible'] = config
        write_private_settings(settings_path(),state)
        return public(read())


def connect(changes,verify):
    # 验证不持有配置锁。完成时核对原设置，并保存实际通过验证的连接。
    before = _read_settings()
    config = _draft(changes,before)
    verify(config)
    with _LOCK:
        state = _read_settings()
        if state!=before:
            raise ValueError('连接设置已在另一窗口修改，请重新读取后再连接。')
        provider = config['provider']
        state['provider'] = provider
        if provider!='codex':
            state['profiles'][provider] = {k:config[k] for k in ('baseUrl','model','apiKey')} | {'verified':True}
        write_private_settings(settings_path(),state)
        return public(read())


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None


def tls_context():
    context = ssl.create_default_context()
    if sys.platform == 'darwin' and not (os.getenv('SSL_CERT_FILE') or os.getenv('SSL_CERT_DIR')):
        # 部分 python.org 的 macOS 安装没有执行证书安装脚本，OpenSSL 会悄悄创建空信任库。
        # 显式指定的企业 CA 和已配置的证书目录优先；本机系统或 Homebrew 的证书仅补空库。
        paths = ssl.get_default_verify_paths()
        if not paths.cafile and not paths.capath and not context.cert_store_stats()['x509_ca']:
            for name in ('/etc/ssl/cert.pem','/opt/homebrew/etc/ca-certificates/cert.pem','/usr/local/etc/ca-certificates/cert.pem'):
                try:
                    context.load_verify_locations(cafile=name)
                    break
                except (OSError,ssl.SSLError):
                    continue
    return context


def chat(data,prompt,schema,images,timeout):
    if not data.get('apiKey') and not is_local(urlsplit(data['baseUrl']).hostname):
        raise ValueError('请在设置中填写当前 API 地址的密钥。')
    content = prompt
    if images:
        content = [{'type':'text','text':prompt}]
        for file in images:
            mime = mimetypes.guess_type(file)[0] or 'image/jpeg'
            encoded = base64.b64encode(Path(file).read_bytes()).decode('ascii')
            content.append({'type':'image_url','image_url':{'url':f'data:{mime};base64,{encoded}'}})
    # 兼容服务共同支持的 JSON 对象模式；复杂导演卡的结构与业务规则在本机再验。
    body = {'model':data['model'], 'messages':[
        {'role':'system','content':'只返回符合此 JSON Schema 的 JSON 对象。\n'+json.dumps(schema,ensure_ascii=False,separators=(',',':'))},
        {'role':'user','content':content}], 'response_format':{'type':'json_object'}, 'stream':False}
    headers = {'Content-Type':'application/json','Accept':'application/json'}
    if data.get('apiKey'):
        headers['Authorization'] = 'Bearer '+data['apiKey']
    request = Request(data['baseUrl']+'/chat/completions',data=json.dumps(body,ensure_ascii=False).encode(),headers=headers)
    try:
        with build_opener(NoRedirect,HTTPSHandler(context=tls_context())).open(request,timeout=timeout) as stream:
            limit = 12*1024*1024
            raw = stream.read(limit+1)
    except HTTPError as error:
        messages = {401:'密钥无效或与站点不匹配',403:'当前密钥没有调用权限',404:'请核对基础地址和模型 ID',
                    413:'输入材料超过服务限制',429:'请检查额度或稍后再试',402:'请检查账户额度'}
        detail = messages.get(error.code)
        if not detail and images and error.code in (400,415,422):
            detail = '模型或端点拒绝带图的请求，审片请选支持图片和 JSON 输出的模型'
        if not detail:
            detail = '请核对模型、Chat Completions 和 JSON 输出支持' if error.code<500 else '服务暂时不可用'
        # 平台原始错误可能回显密钥或剧本，界面只显示状态码和本机说明。
        error.close()
        raise RuntimeError(f'AI API 返回 HTTP {error.code}，{detail}。') from None
    except (URLError,OSError):
        raise RuntimeError('未能连接 AI API，请检查地址、网络、证书或服务响应时间。') from None
    if len(raw)>limit:
        raise RuntimeError('AI API 回复超过本机单次读取上限，请缩小拆镜批次。')
    try:
        choice = json.loads(raw)['choices'][0]
        answer = choice['message']['content']
    except (ValueError,KeyError,IndexError,TypeError):
        raise RuntimeError('AI API 没有返回 Chat Completions 格式的结果。') from None
    if choice.get('finish_reason')=='length':
        raise RuntimeError('模型输出被截断，请选择可输出更长内容的模型，或缩短剧本。')
    if not isinstance(answer,str):
        raise RuntimeError('AI API 没有返回可读取的 JSON 文本。')
    return answer


def validate(value,schema,where='结果'):
    """检查本项目使用的 JSON Schema 子集；兼容端点的 JSON 模式只保证能解析。"""
    if 'anyOf' in schema:
        for alternative in schema['anyOf']:
            try:
                validate(value,alternative,where)
                return
            except ValueError:
                continue
        raise ValueError(where+' 不符合允许的字段类型')
    typ = schema['type']
    types = {'object':(dict,), 'array':(list,), 'string':(str,), 'boolean':(bool,),
             'number':(int,float), 'integer':(int,), 'null':(type(None),)}
    if type(value) not in types[typ] or isinstance(value,float) and not math.isfinite(value):
        raise ValueError(where+' 类型不正确')
    if 'enum' in schema and value not in schema['enum']:
        raise ValueError(where+' 不在允许的选项中')
    if typ=='object':
        fields = schema['properties']
        if set(schema['required'])-value.keys() or schema.get('additionalProperties') is False and value.keys()-fields.keys():
            raise ValueError(where+' 的字段与规定结构不符')
        for k,sub in fields.items():
            if k in value:
                validate(value[k],sub,where+'.'+k)
    elif typ=='array':
        for i,item in enumerate(value):
            validate(item,schema['items'],f'{where}[{i}]')
