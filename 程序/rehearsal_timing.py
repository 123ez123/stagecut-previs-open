"""本次后台排演阶段的实际经过时间。计时从第一条已知工序回执开始。"""
from time import monotonic


class RehearsalTiming:
    labels = {
        'director': '读取与核验导演单',
        'waiting': '等待 AI 回复（含连接）',
        'overlap': 'AI 等待与本地处理并行',
        'local': '本地准备与镜头校验',
        'assemble': '场次合并与连续性校验',
        'voice': '参考对白处理',
        'rehearse': '镜头排演',
    }

    def __init__(self, clock=monotonic):
        self.clock = clock
        self.active = None
        self.since = None
        self.seconds = {}
        self.retries = set()

    def update(self, event):
        phase = event.get('phase')
        if phase == 'rehearse':
            groups = event.get('activeGroups', [])
            states = {g.get('state') for g in groups if g.get('state') != 'failed'}
            # 一个失败组可能等另一条并发链安全退出；失败组本身已不再工作。
            if 'waiting' in states:
                key = 'overlap' if states - {'waiting'} else 'waiting'
            else:
                key = 'local' if states and states <= {'validating', 'working', 'cached', 'retrying'} else 'rehearse'
            for g in groups:
                if g.get('attempt', 1) > 1 and g.get('state') == 'waiting':
                    self.retries.add((g['group'], g.get('segment', ''), g['attempt']))
        elif phase in ('assemble', 'voice'):
            key = phase
        elif phase in ('beats', 'cards', 'review'):
            key = 'waiting' if event.get('state') == 'waiting' else 'director'
        else:
            key = None
        self.switch(key)

    def switch(self, key):
        if key == self.active:
            return
        now = self.clock()
        # 每段墙钟时间只归入一个阶段；即使三组同时等候 AI，也只累计一份。
        if self.active:
            self.seconds[self.active] += now - self.since
        self.active = key
        self.since = now
        if key:
            self.seconds.setdefault(key, 0)

    def snapshot(self):
        if not self.seconds:
            return None
        elapsed = self.seconds.copy()
        if self.active:
            elapsed[self.active] += self.clock() - self.since
        return dict(rows=[dict(id=k, label=self.labels[k], seconds=round(v, 3)) for k, v in elapsed.items()],
                    active=self.active, retries=len(self.retries))
