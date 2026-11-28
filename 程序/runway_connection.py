"""Runway 的凭据与导演模型隔离。连接测试只读取官方组织信息。"""
import json
from threading import Lock
from urllib.error import HTTPError, URLError
from urllib.request import Request, HTTPSHandler, build_opener

from ai_connection import NoRedirect, api_key, settings_path, tls_context, write_private_settings


_LOCK = Lock()
_ORGANIZATION_URL = 'https://api.dev.runwayml.com/v1/organization'
_VERSION = '2024-11-06'


def _path():
    return settings_path().with_name('runway-connection.json')


def _read():
    try:
        data = json.loads(_path().read_text(encoding='utf-8'))
        return api_key(data['apiKey'])
    except FileNotFoundError:
        return ''
    except (OSError,ValueError,KeyError,TypeError):
        raise ValueError('无法读取本机 Runway 设置。') from None


def status():
    return {'hasKey':bool(_read())}


def _verify(key):
    headers = {'Authorization':'Bearer '+key,'Accept':'application/json','X-Runway-Version':_VERSION}
    request = Request(_ORGANIZATION_URL,headers=headers)
    try:
        with build_opener(NoRedirect,HTTPSHandler(context=tls_context())).open(request,timeout=18) as response:
            data = json.loads(response.read(1024*1024))
        if not isinstance(data['tier'],dict) or type(data['creditBalance']) not in (int,float):
            raise ValueError()
    except HTTPError as error:
        reason = {401:'请核对 Runway API Key',403:'这个密钥没有读取项目组织信息的权限',
                  429:'请求过多，请稍后再试'}.get(error.code,'请检查 Runway 服务或项目状态')
        error.close()
        raise RuntimeError(f'Runway 返回 HTTP {error.code}，{reason}。') from None
    except (URLError,OSError):
        raise RuntimeError('无法连接 Runway，请检查网络后重试。') from None
    except (KeyError,TypeError,ValueError):
        raise RuntimeError('Runway 没有返回可识别的组织信息，请稍后重试。') from None


def connect(changes):
    before = _read()
    key = api_key(changes.get('apiKey','')) or before
    if not key:
        raise ValueError('请填写 Runway API Key。')
    _verify(key)
    with _LOCK:
        if _read()!=before:
            raise ValueError('Runway 设置已在另一窗口修改，请重新读取后再连接。')
        write_private_settings(_path(),{'apiKey':key})
    return {'hasKey':True,'message':'已连接'}


def forget():
    with _LOCK:
        _path().unlink(missing_ok=True)
    return {'hasKey':False}
