"""按作品保存可离页的任务与结果。浏览器回到作品时再选择是否合入。"""
from pathlib import Path
import re

from project_store import read, write


class WorkItems:
    def __init__(self, root, projects):
        self.root = Path(root)
        self.projects = projects

    @staticmethod
    def valid_id(value, length=12):
        return isinstance(value, str) and re.fullmatch('[0-9a-f]{%d}' % length, value)

    def owner(self, payload, kind):
        if not payload:
            return None
        project, episode = payload.get('project'), payload.get('episode')
        self.projects.episode(project, episode)
        signature = payload.get('signature')
        if not self.valid_id(signature, 64):
            raise ValueError('任务缺少作品版本。')
        return dict(project=project, episode=episode, kind=kind, signature=signature,
                    shot=str(payload.get('shot', ''))[:160], insertion=payload.get('insertion') in ('before', 'after') and payload['insertion'],
                    label=str(payload.get('label', ''))[:160])

    def remember(self, job, record):
        if owner := record.get('workItem'):
            write(self.root / (job + '.json'), record)
            # 列表只读本作品的状态摘要。成批对白的音频保留在独立结果文件里。
            status = dict(job=job, startedAt=record['startedAt'], state=record['state'],
                          message=record.get('message', ''), progress=record.get('progress'),
                          kind=owner['kind'], label=owner.get('label', ''))
            write(self.index(owner['project'],owner['episode']) / (job + '.json'), status)

    def index(self, project, episode):
        return self.root / '作品' / project / episode

    def consume(self, job, record):
        owner=record['workItem']
        self.index(owner['project'],owner['episode']).joinpath(job+'.json').unlink(missing_ok=True)
        self.root.joinpath(job+'.json').unlink(missing_ok=True)

    def fetch(self, job):
        if not self.valid_id(job):
            return None
        try:
            return read(self.root / (job + '.json'))
        except FileNotFoundError:
            return None

    def current(self, project, episode, load):
        self.projects.episode(project, episode)
        home=self.index(project,episode)
        found=[]
        for file in home.glob('*.json'):
            item=read(file)
            if item['state']=='working':
                load(file.stem)
                item=read(file)
            found.append(item)
        return sorted(found,key=lambda row:(row['state']=='working',row['startedAt']),reverse=True)

    def access(self, job, project, episode, load):
        self.projects.episode(project, episode)
        record = load(job)
        owner = record.get('workItem', {})
        if (owner.get('project'), owner.get('episode')) != (project, episode):
            raise ValueError('没有找到这份作品的任务。')
        return record
