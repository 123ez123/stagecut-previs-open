"""向页面报告本次排演实际通过校验的镜头，以及并发工作的每一组。"""
from threading import Lock


class RehearsalProgress:
    def __init__(self, groups, emit):
        self.groups = groups
        self.emit = emit
        self.total = sum(map(len, groups))
        self.spans = [g[0]['id'] if len(g)==1 else g[0]['id']+'–'+g[-1]['id'] for g in groups]
        self.finished = set()
        self.active = {}
        self.lock = Lock()

    def report(self, index, event=None, finished=False):
        # 三个场景可能同时回话；在同一把锁内计数并发布，较迟的模型心跳不能盖掉已完成批次。
        span = self.spans[index]
        with self.lock:
            if index in self.finished:
                return
            if finished:
                self.finished.add(index)
                self.active.pop(index, None)
            else:
                self.active[index] = dict(group=index+1, range=span, **(event or dict(
                    state='working', detail='正在读取本组断点和导演卡')))
            completed = sum(len(self.groups[i]) for i in self.finished)
            running = [self.active[i] for i in sorted(self.active)]
            descriptions = []
            for row in running:
                attempt = row.get('attempt', 1)
                retry = f'（第 {attempt}/{row["maxAttempts"]} 次）' if attempt > 1 else ''
                descriptions.append(f'第 {row["group"]} 组 {row["range"]}{retry}：{row["detail"]}')
            self.emit(dict(phase='rehearse', text=f'排演镜头 · 已校验 {completed}/{self.total} 镜',
                           completed=completed,total=self.total,unit='镜',groups=len(self.groups),
                           completedGroups=len(self.finished), activeGroups=running,
                           pendingGroups=[dict(group=i+1,range=span) for i,span in enumerate(self.spans) if i not in self.finished],
                           state='waiting' if running and all(r['state']=='waiting' for r in running) else 'working',
                           detail='；'.join(descriptions) or ('本组已校验，继续排演' if completed < self.total else '所有镜头已通过本批检查')))
