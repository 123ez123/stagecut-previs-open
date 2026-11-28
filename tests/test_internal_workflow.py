"""Isolated green/failed work start, no external requests or new credentials."""
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.request import Request, urlopen

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'程序'))

class InternalWorkflow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.scratch=tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.scratch.cleanup)
        cls.env=patch.dict(os.environ,{'STAGECUT_DATA_DIR':cls.scratch.name,'STAGECUT_SETTINGS_DIR':cls.scratch.name},clear=False)
        cls.env.start()
        cls.addClassCleanup(cls.env.stop)
        import server
        cls.server=server
        cls.http=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        cls.addClassCleanup(cls.http.server_close)
        cls.th=threading.Thread(target=cls.http.serve_forever,daemon=True)
        cls.th.start()
        cls.addClassCleanup(cls.http.shutdown)
        cls.base=f'http://127.0.0.1:{cls.http.server_port}/api/'
    def request(self,route,data=None):
        heads={'X-Studio-Token':self.server.TOKEN,'Content-Type':'application/json'}
        with urlopen(Request(self.base+route,None if data is None else json.dumps(data).encode(),headers=heads),timeout=2) as r:
            return json.load(r)
    def test_capability_inventory_never_performs_model_or_voice_request(self):
        import ai_connection,minimax_voice,planner
        with patch.object(ai_connection,'cli_path',return_value='/test/codex'),patch.object(ai_connection,'chat',side_effect=AssertionError('model must not call')),patch.object(planner,'ask_codex',side_effect=AssertionError('model must not call')),patch.object(minimax_voice,'public_settings',return_value={'configured':False}):
            # 两种机器环境都验证，测试不依赖开发者电脑是否已下载本地语音模型。
            with patch.object(self.server,'qwen_available',return_value=False):
                result=self.request('work-readiness')
            with patch.object(self.server,'qwen_available',return_value=True):
                self.assertEqual(self.request('work-readiness')['voice'],'qwen-local')
        self.assertEqual(result['model'],'codex-available')
        self.assertIn(result['voice'],{'unconfigured','local-possible'})
        self.assertEqual(set(result),{'model','voice','encoding'})
    def test_duplicate_episode_titles_do_not_change_new_episode_identity(self):
        m=self.request('library',{'op':'create','name':'团队试用'})
        for _ in range(2):
            before={e['id'] for e in m['episodes']}
            m=self.request('library',{'op':'episode','project':m['id'],'version':m['version'],'name':'第一集'})
            new=[e for e in m['episodes'] if e['id'] not in before]
            self.assertEqual(len(new),1)
            data=self.request('library',{'op':'read','project':m['id'],'episode':new[0]['id']})
            self.assertIsNone(data['data'])
    def test_terminal_progress_no_longer_claims_wait(self):
        from server import public_task
        initial={'state':'error','message':'本次已停止。','progress':{'state':'waiting','detail':'正在等待','seq':1,'completed':2,'total':4}}
        out=public_task(initial,'1')
        self.assertEqual((out['state'],out['progress']['state'],out['progress']['detail']),('error','error','本次已停止。'))
        self.assertEqual((out['progress']['completed'],initial['progress']['state']),(2,'waiting'))
    def test_diagnostics_are_categories_only(self):
        from planner import codex_failure_message
        for detail,needle in [('401 unauthorized','鉴权'),('429 from worker','用量'),('connection refused','未能连接'),('opaque failure','无法确认')]:
            result=codex_failure_message(detail+' very-secret-irrelevant')
            self.assertIn(needle,result)
            self.assertNotIn('very-secret',result)
    def test_rehearsal_cli_json_terminal_reason_is_recognized_without_real_provider(self):
        from planner import codex_failure_message,run_codex_progress
        snippet="import json, sys; print(json.dumps({'type':'turn.failed','error':{'message':'usage limit flagged'}})); print('raw-private-diagnostic',file=sys.stderr); sys.exit(1)"
        code,diagnostic=run_codex_progress([sys.executable,'-c',snippet,'-'],'test script only',4,lambda _detail:None)
        self.assertEqual(code,1)
        self.assertIn('用量',codex_failure_message(diagnostic))
        self.assertNotIn('raw-private',codex_failure_message(diagnostic))
if __name__=='__main__':
    unittest.main()
