"""设置里的本机操作记录，仅保存预定义动作、结果和时间。"""
from contextlib import contextmanager
from threading import Lock
import time

from project_store import Conflict, read, write


class OperationLog:
    def __init__(self, path, limit=50):
        self.path = path
        self.limit = limit
        self.lock = Lock()

    def _read(self):
        try:
            return read(self.path)
        except FileNotFoundError:
            return []

    def recent(self):
        with self.lock:
            return list(reversed(self._read()[-self.limit:]))

    def record(self, operation, outcome, error=None):
        if not operation:
            return
        row = dict(operation=operation, outcome=outcome, time=time.time())
        if error is not None:
            # 错误原文可能包含剧本、接口地址或密钥。日志只记固定的原因分类。
            if isinstance(error, TimeoutError):
                row['detail'] = '等待响应超时'
            elif isinstance(error, Conflict):
                row['detail'] = '工程版本有冲突'
            elif isinstance(error, OSError):
                row['detail'] = '本机文件或服务不可用'
            elif isinstance(error, ValueError):
                row['detail'] = '输入或结果未通过检查'
            else:
                row['detail'] = '详情见原操作页面'
        try:
            with self.lock:
                rows = self._read()
                write(self.path, [*rows[-(self.limit-1):], row] if self.limit > 1 else [row])
        except (OSError, ValueError, TypeError):
            # 日志写盘失败时，不能把已经完成的作品或操作报成失败。
            return

    @contextmanager
    def track(self, operation):
        self.record(operation, 'started')
        try:
            yield
        except Exception as error:
            self.record(operation, 'failed', error)
            raise
        else:
            self.record(operation, 'succeeded')
