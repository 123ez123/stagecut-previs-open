import hashlib
import re
import time

from project_store import Conflict, read, write


class SingleShotJobs:
    """单镜任务以请求编号去重，已生成的镜头可以脱离浏览器写入项目库。"""

    def __init__(self, root, projects):
        self.root = root
        self.projects = projects

    @staticmethod
    def request_id(value):
        if not isinstance(value, str) or not re.fullmatch('[a-f0-9]{32}', value):
            raise ValueError('单镜头请求标识无效。')
        return value

    @staticmethod
    def fingerprint(brief):
        # 校验重复提交是否来自原需求，无须在任务文件再备份剧本。
        return hashlib.sha256(brief.encode()).hexdigest()

    def fetch(self, key):
        if not isinstance(key, str) or not re.fullmatch('[a-f0-9]{32}', key):
            return None
        try:
            return read(self.root / (key+'.json'))
        except FileNotFoundError:
            return None

    def remember(self, key, record):
        write(self.root / (self.request_id(key)+'.json'), record)

    def saving_keys(self):
        # 重启只补保存已经生成的工程，不自动重新下发本次模型请求。
        for path in self.root.glob('*.json'):
            try:
                record = self.fetch(path.stem)
                if record and record['state']=='saving':
                    yield path.stem
            except (OSError, ValueError, KeyError):
                continue

    def match(self, record, fingerprint):
        if record['single'] != fingerprint:
            raise Conflict('这次单镜任务属于另一份需求，请重新开始。')

    def finish(self, key, record, validate):
        # 先有可重试的生成品，再原子写入项目库。若两次写入之间中断，
        # createSingle 会按同一个请求号找回原工程，避免创造两个作品。
        meta = self.projects.act(dict(op='createSingle', request=key, data=record['value']), validate)
        result = dict(project=meta['id'], episode=meta['episodes'][0]['id'])
        saved = dict(record, state='done', value=result, message='镜头已保存，可打开结果。')
        saved['progress'] = dict(phase='ready', text=saved['message'], completed=5, total=5, percent=100,
                                 unit='步', seq=(record.get('progress') or {}).get('seq',0)+1, updatedAt=time.time())
        saved.pop('canRetrySave', None)
        saved.pop('reason', None)
        self.remember(key, saved)
        record.clear()
        record.update(saved)

    @staticmethod
    def save_failed(record):
        record.update(state='error', reason='save_failed', canRetrySave=True,
                      message='镜头已生成，但暂未保存到项目库。可以重试保存，无需重新生成。')
