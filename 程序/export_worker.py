"""独立浏览器绘制 Three.js 画面。排镜页离开后由本机服务继续管理渲染。"""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from threading import Event, Lock


def browser_path():
    folders = [os.environ.get('LOCALAPPDATA', ''), os.environ.get('ProgramFiles', ''), os.environ.get('ProgramFiles(x86)', '')]
    locations = [
        os.getenv('STAGECUT_RENDER_DESKTOP'), os.getenv('STAGECUT_RENDER_BROWSER'), shutil.which('google-chrome'), shutil.which('chromium'),
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        *(str(Path(folder) / 'Google/Chrome/Application/chrome.exe') for folder in folders if folder),
        *(str(Path(folder) / 'Microsoft/Edge/Application/msedge.exe') for folder in folders if folder),
    ]
    return next((value for value in locations if value and Path(value).is_file()), None)


class ExportWorkers:
    def __init__(self):
        self.lock = Lock()
        self.jobs = {}

    def register(self, key, payload):
        entry = dict(payload=payload, finished=Event(), result=None, connected=False,
                     cancelled_at=None, finalizing=False, render=None)
        with self.lock:
            self.jobs[key] = entry

    def attach(self, key, render):
        with self.lock:
            self.jobs[key]['render'] = render

    def publish_export(self, key, value, project):
        # 正式目录改名完成后即通知任务线程。独立浏览器闪退时已经完成的文件仍可领取。
        with self.lock:
            entry = self.jobs.get(key)
            if entry is None:
                return False
            shots = project['shots']
            entry['result'] = {**value, 'total':sum(s['frames'] for s in shots), 'shots':len(shots),
                               'review':project.get('productionReview'),
                               'warnings':entry['payload'].get('warnings', [])}
            entry['finished'].set()
            return True

    def run(self, key, port, browser, update, cleanup):
        with self.lock:
            entry = self.jobs[key]
            entry['update'] = update
        try:
            if entry['cancelled_at']:
                raise InterruptedError('已取消本次导出。')
            with tempfile.TemporaryDirectory(prefix='stagecut-render-') as profile:
                url=f'http://127.0.0.1:{port}/?exportWorker={key}'
                profile_arg='--user-data-dir='+profile
                if browser==os.getenv('STAGECUT_RENDER_DESKTOP'):
                    # 安装版用自己附带的 Chromium 做后台渲染，独立用户目录避免抢编辑窗口。
                    command=[browser,'--stagecut-render',url,profile_arg]
                else:
                    command=[browser,'--headless=new','--no-first-run','--no-default-browser-check',
                             '--disable-background-networking','--disable-background-timer-throttling',
                             '--disable-renderer-backgrounding',profile_arg]
                    if sys.platform=='darwin':command.append('--use-angle=metal')
                    command.append(url)
                with subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as renderer:
                    try:
                        expires = time.monotonic() + 7200
                        startup_deadline = time.monotonic() + 45
                        while not entry['finished'].wait(.5):
                            if renderer.poll() is not None:
                                raise RuntimeError('后台绘制器已退出，请重新导出。')
                            if time.monotonic() >= expires:
                                raise TimeoutError('后台导出已超时。')
                            if not entry['connected'] and time.monotonic() >= startup_deadline:
                                raise TimeoutError('后台浏览器未连上工作台，请重试导出。')
                            if entry['cancelled_at'] and time.monotonic() >= entry['cancelled_at'] + 10:
                                raise InterruptedError('已取消本次导出。')
                    finally:
                        if renderer.poll() is None:
                            renderer.terminate()
                            try:
                                renderer.wait(timeout=8)
                            except subprocess.TimeoutExpired:
                                renderer.kill()
                                renderer.wait()
            if entry['result']:
                return entry['result']
            if entry['cancelled_at']:
                raise InterruptedError('已取消本次导出。')
            if entry.get('error'):
                raise RuntimeError(entry['error'])
            raise RuntimeError('后台浏览器没有返回导出结果。')
        finally:
            with self.lock:
                self.jobs.pop(key, None)
            if entry['render']:
                cleanup(entry['render'], bool(entry['cancelled_at']))

    def message(self, key, action, data):
        with self.lock:
            entry = self.jobs.get(key)
            if not entry:
                raise ValueError('后台渲染任务已结束。')
            if action == 'read':
                entry['connected'] = True
                return entry['payload']
            if action == 'cancel' and not entry['finalizing'] and not entry['cancelled_at']:
                entry['cancelled_at'] = time.monotonic()
            cancelled = entry['cancelled_at'] is not None
            if action == 'progress' and not cancelled:
                entry['finalizing'] = data['progress'].get('phase') == 'finishing'
            if action == 'finish':
                entry['result'] = data.get('value')
                entry['error'] = data.get('error')
                entry['finished'].set()
        if action == 'progress' and not cancelled:
            entry['update'](data['progress'])
        return {'cancelled': cancelled, 'canCancel': not entry['finalizing']}
