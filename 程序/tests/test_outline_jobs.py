"""服务端将真实进展和生成结果关联到原作品；并排打开两个窗口也只提交一次。"""
import os
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'STAGECUT_DATA_DIR': tmp}):
    import server


class OutlineJobsTest(unittest.TestCase):
    def test_concurrent_windows_share_only_identical_work(self):
        release = threading.Event()
        reported = threading.Event()
        scope = ('project-test', 'episode-test', 'script-test')
        def make(update):
            update({'phase': 'beats', 'text': '节拍复核', 'beats': 5})
            reported.set()
            release.wait(3)
            return {'cards': []}
        try:
            one = server.task(make, report=True, outline=scope, assets='one')
            self.assertTrue(reported.wait(2))
            two = server.task(make, report=True, outline=scope, assets='one')
            self.assertEqual(one, two)
            progress = server.tasks[one['job']]['progress']
            self.assertEqual((progress['seq'], progress['beats']), (1, 5))
            self.assertGreaterEqual(progress['updatedAt'], one['startedAt'])
            three = server.task(make, report=True, outline=scope, assets='changed')
            self.assertNotEqual(one['job'], three['job'])
            self.assertEqual(server.outline_jobs[scope], three['job'])
        finally:
            release.set()
        end = time.monotonic() + 3
        while server.tasks[three['job']]['state'] == 'working' and time.monotonic() < end:
            time.sleep(.01)
        self.assertEqual(server.tasks[three['job']]['value'], {'cards': []})
        rerun = server.task(lambda: {}, outline=scope, assets='changed')
        self.assertNotEqual(three['job'], rerun['job'])
        self.assertEqual(server.outline_jobs[scope], rerun['job'])

    def test_discovery_checks_episode_script_and_settings(self):
        base = dict(project='p',episode='e',script='剧本',settings='风格',rulesVersion=1)
        with patch.object(server.store, 'episode', return_value=None) as member:
            original = server.outline_key(base)
            self.assertEqual(original, server.outline_key({**base, 'script': ' 剧本\n'}))
            for key,value in [('project','other'),('episode','other'),('script','新稿'),('settings','新设定'),('rulesVersion',2)]:
                self.assertNotEqual(original, server.outline_key({**base,key:value}))
            self.assertIsNone(server.outline_key({**base,'episode':None}))
            member.assert_any_call('p','e')
