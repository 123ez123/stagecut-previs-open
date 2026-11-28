"""独立临时配置和本机 HTTP 假供应商，覆盖一次完整的设置、看图和改稿。"""
import base64
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import ssl
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import ai_connection as ai
import planner
import runway_connection as runway


@contextmanager
def provider(responses):
    seen=[]
    class Fake(BaseHTTPRequestHandler):
        def log_message(self,*args):
            pass
        def do_POST(self):
            seen.append((self.path,self.headers.get('Authorization'),json.loads(self.rfile.read(int(self.headers['Content-Length'])))))
            item=responses.pop(0)
            if isinstance(item,tuple):
                code,result,headers=item
            else:
                code,result,headers=200,{'choices':[{'message':{'content':item},'finish_reason':'stop'}]},{}
            self.send_response(code)
            for k,v in headers.items():self.send_header(k,v)
            self.end_headers()
            self.wfile.write(json.dumps(result).encode())
    with ThreadingHTTPServer(('127.0.0.1',0),Fake) as service:
        thread=threading.Thread(target=service.serve_forever,daemon=True)
        thread.start()
        try:yield f'http://127.0.0.1:{service.server_port}/v1',seen
        finally:service.shutdown();thread.join(5)


class AIConnectionTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        env=patch.dict(os.environ,{'STAGECUT_SETTINGS_DIR':tmp.name});env.start();self.addCleanup(env.stop)
        self.dummy='just-for-local-tests'

    def test_private_config_and_endpoint_changes(self):
        self.assertEqual(ai.public(ai.read())['provider'],'codex')
        settings={'provider':'compatible','baseUrl':'https://example.org/v1','model':'demo','apiKey':self.dummy}
        state=ai.save(settings)
        self.assertTrue(state['hasKey'])
        self.assertNotIn(self.dummy,json.dumps(state))
        self.assertEqual(ai.settings_path().stat().st_mode & 0o777,0o600)
        self.assertEqual(ai.draft({'provider':'compatible','apiKey':'','model':'new'})['apiKey'],self.dummy)
        self.assertEqual(ai.draft({'provider':'compatible','baseUrl':'https://example.org/v1/chat/completions'})['apiKey'],self.dummy)
        for url in ('https://else.example/v1','https://example.org/other','http://example.org/v1','https://a:b@example.org/v1',
                    'https://example.org/v1?key=private'):
            with self.subTest(url=url),self.assertRaises(ValueError):ai.draft({'provider':'compatible','baseUrl':url})
        self.assertFalse(ai.draft({'provider':'compatible','baseUrl':'http://localhost:9000/v1'})['apiKey'])
        ai.save({'provider':'codex'})
        self.assertTrue(ai.public(ai.read())['hasKey'])
        ai.save({'provider':'codex','clearKey':True})
        self.assertFalse(ai.public(ai.read())['hasKey'])

    def test_test_connection_uses_draft_without_persisting(self):
        with provider(['{"status":"ok"}']) as (url,seen):
            ans=planner.test_connection(dict(provider='compatible',baseUrl=url,model='demo',apiKey=self.dummy))
            self.assertTrue(ans['ok'])
            self.assertEqual(seen[0][0],'/v1/chat/completions')
            self.assertEqual(seen[0][1],'Bearer '+self.dummy)
            self.assertEqual(seen[0][2]['response_format'],{'type':'json_object'})
            self.assertFalse(ai.settings_path().exists())

    def test_sends_real_image_and_retries_invalid_structure(self):
        with provider(['{"answer":-10}','{"answer":"通过"}']) as (url,seen):
            ai.save(dict(provider='compatible',baseUrl=url,model='my-vision',apiKey=self.dummy))
            picture=ai.settings_path().parent/'frame.jpg';picture.write_bytes(b'\xff\xd8\xff\xd9')
            ans=planner.ask_codex('核对本镜',planner.obj({'answer':planner.enum(['通过'])}),lambda x:x,[picture])
            self.assertEqual(ans['answer'],'通过')
            self.assertEqual(len(seen),2)
            for _,_,payload in seen:
                content=payload['messages'][-1]['content']
                self.assertEqual(payload['model'],'my-vision')
                self.assertEqual(base64.b64decode(content[1]['image_url']['url'].split(',')[1]),picture.read_bytes())
                self.assertNotIn(self.dummy,str(payload))
            self.assertIn('上一稿',seen[1][2]['messages'][-1]['content'][0]['text'])

    def test_redirect_does_not_disclose_key_and_error_body_stays_private(self):
        with provider([]) as (sink,other),provider([(307,{'error':self.dummy},{'Location':sink}),(401,{'error':self.dummy},{})]) as (url,seen):
            draft=dict(provider='compatible',baseUrl=url,model='demo',apiKey=self.dummy)
            for code in (307,401):
                with self.assertRaisesRegex(RuntimeError,str(code)) as err:planner.test_connection(draft)
                self.assertNotIn(self.dummy,str(err.exception))
            self.assertEqual(other,[])
            self.assertEqual(len(seen),2)

    def test_mac_tls_uses_system_roots_only_for_empty_store(self):
        empty=Mock()
        empty.cert_store_stats.return_value={'x509_ca':0}
        with patch.dict(os.environ,{'SSL_CERT_FILE':'','SSL_CERT_DIR':''}),patch.object(ai.sys,'platform','darwin'), \
             patch.object(ai.ssl,'create_default_context',return_value=empty), \
             patch.object(ai.ssl,'get_default_verify_paths',return_value=Mock(cafile=None,capath=None)):
            self.assertIs(ai.tls_context(),empty)
            empty.load_verify_locations.assert_called_once_with(cafile='/etc/ssl/cert.pem')
            empty.reset_mock()
            with patch.dict(os.environ,{'SSL_CERT_FILE':'/company/certificate.pem'}):
                ai.tls_context()
            empty.load_verify_locations.assert_not_called()
            empty.cert_store_stats.return_value={'x509_ca':10}
            ai.tls_context()
            empty.load_verify_locations.assert_not_called()
        real=ai.tls_context()
        self.assertTrue(real.check_hostname)
        self.assertEqual(real.verify_mode,ssl.CERT_REQUIRED)

    def test_snapshot_holds_provider_during_job(self):
        with ai.session():
            ai.save(dict(provider='compatible',baseUrl='http://localhost:18888/v1',model='local'))
            self.assertEqual(ai.active()['provider'],'codex')
        self.assertEqual(ai.active()['provider'],'compatible')

    def test_named_connections_activate_only_after_a_matching_json_reply(self):
        with patch.object(ai,'chat',return_value='{"status":"ok"}') as chat:
            deep=planner.test_connection({'provider':'deepseek','apiKey':'deepseek-only','activate':True})
            self.assertEqual(deep['settings']['provider'],'deepseek')
            self.assertEqual(chat.call_args.args[0]['baseUrl'],'https://api.deepseek.com')
            self.assertTrue(deep['settings']['profiles']['deepseek']['verified'])
            self.assertNotIn('deepseek-only',json.dumps(deep))
            before=ai.settings_path().read_bytes()
            with self.assertRaises(ValueError):
                planner.test_connection({'provider':'deepseek','baseUrl':'https://else.example/v1','activate':True})
            self.assertEqual(chat.call_count,1)
            with ai.session(), patch.object(ai,'chat',side_effect=TimeoutError):
                with self.assertRaises(RuntimeError):
                    planner.test_connection({'provider':'kimi','apiKey':'kimi-mainland','activate':True})
                self.assertEqual(ai.settings_path().read_bytes(),before)
                self.assertEqual(ai.active()['provider'],'deepseek')
            with ai.session():
                kimi=planner.test_connection({'provider':'kimi','apiKey':'kimi-mainland','activate':True})
                self.assertEqual(chat.call_args.args[0]['baseUrl'],'https://api.moonshot.cn/v1')
                self.assertEqual(ai.active()['provider'],'deepseek')
                self.assertNotIn('kimi-mainland',json.dumps(kimi))
            self.assertEqual(ai.active()['provider'],'kimi')
            with self.assertRaises(ValueError):
                planner.test_connection({'provider':'kimi-global','activate':True})
            self.assertEqual(ai.read()['provider'],'kimi')
            deep=planner.test_connection({'provider':'deepseek','activate':True})
            self.assertEqual(chat.call_args.args[0]['apiKey'],'deepseek-only')
            self.assertTrue(deep['settings']['profiles']['kimi']['hasKey'])

    def test_legacy_compatible_profile_survives_named_connection(self):
        ai.settings_path().write_text(json.dumps({'provider':'codex','baseUrl':'https://example.org/v1',
                                                  'model':'legacy','apiKey':self.dummy}))
        with patch.object(ai,'chat',return_value='{"status":"ok"}'):
            planner.test_connection({'provider':'kimi-global','apiKey':'international-only','activate':True})
        ai.save({'provider':'codex'})
        legacy=ai.draft({'provider':'compatible'})
        self.assertEqual((legacy['baseUrl'],legacy['model'],legacy['apiKey']),
                         ('https://example.org/v1','legacy',self.dummy))
        self.assertTrue(ai.public(ai.read())['profiles']['kimi-global']['hasKey'])

    def test_runway_checks_only_official_organization_endpoint(self):
        self.assertFalse(runway.status()['hasKey'])
        with patch.object(runway,'build_opener') as build:
            connection=build.return_value
            stream=connection.open.return_value.__enter__.return_value
            stream.read.return_value=b'{"tier":{"models":{}},"creditBalance":0}'
            self.assertTrue(runway.connect({'apiKey':self.dummy})['hasKey'])
            request=connection.open.call_args.args[0]
            self.assertEqual(request.get_method(),'GET')
            self.assertEqual(request.full_url,'https://api.dev.runwayml.com/v1/organization')
            self.assertIsNone(request.data)
            self.assertEqual(request.get_header('Authorization'),'Bearer '+self.dummy)
            self.assertEqual(request.get_header('X-runway-version'),'2024-11-06')
            self.assertNotIn(self.dummy,json.dumps(runway.status()))
            self.assertEqual(runway._path().stat().st_mode & 0o777,0o600)
            saved=runway._path().read_bytes()
            connection.open.side_effect=HTTPError(request.full_url,401,'refresh me',{},None)
            with self.assertRaisesRegex(RuntimeError,'401') as error:
                runway.connect({'apiKey':'another-dummy'})
            self.assertNotIn('another-dummy',str(error.exception))
            self.assertEqual(runway._path().read_bytes(),saved)
            self.assertEqual(ai.read()['provider'],'codex')


if __name__=='__main__':
    unittest.main()
