"""候选视频保存在工程数据目录。工程 JSON 只记录内容指纹，相同素材可以跨版本复用。"""
import hashlib
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

MAX_SIZE = 2 * 1024**3
CHUNK = 512 * 1024
MIME = {'mp4': 'video/mp4', 'mov': 'video/quicktime', 'webm': 'video/webm'}


def _format(header):
    if len(header) >= 12 and header[4:8] == b'ftyp':
        return 'mov' if header[8:12] == b'qt  ' else 'mp4'
    if header.startswith(b'\x1a\x45\xdf\xa3') and b'webm' in header[:128]:
        return 'webm'
    raise ValueError('请选择 MP4、MOV 或 WebM 视频。')


def receive(handler, root, ffprobe='ffprobe'):
    size = int(handler.headers.get('Content-Length', 0))
    if not 0 < size <= MAX_SIZE:
        raise ValueError('单条候选视频大小须在 1 字节到 2 GB 之间。')
    directory = root / '候选媒体'
    directory.mkdir(exist_ok=True)
    digest = hashlib.sha256()
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(dir=directory, delete=False) as target:
            tmp = Path(target.name)
            remaining = size
            while remaining:
                chunk = handler.rfile.read(min(CHUNK, remaining))
                if not chunk:
                    raise ValueError('视频上传中断，请重新选择文件。')
                if remaining == size:
                    ext = _format(chunk)
                digest.update(chunk)
                target.write(chunk)
                remaining -= len(chunk)
        name = digest.hexdigest() + '.' + ext
        dest = directory / name
        if not dest.is_file():
            # 明确容器并只读本机文件。检查有视频轨之后才发布，失败的半成品在 finally 中清理。
            fmt = 'matroska' if ext == 'webm' else 'mov'
            try:
                probe = subprocess.run([ffprobe, '-v', 'error', '-protocol_whitelist', 'file',
                    '-f', fmt, '-select_streams', 'V:0', '-show_entries', 'stream=width,height',
                    '-of', 'json', str(tmp)], capture_output=True, timeout=30)
            except (FileNotFoundError, subprocess.TimeoutExpired) as exc:
                raise ValueError('暂时无法检查视频轨，请确认本机 FFprobe 可用后重试。') from exc
            streams = json.loads(probe.stdout or b'{}').get('streams', [])
            if probe.returncode or not streams or not all(streams[0].get(k, 0) > 0 for k in ('width', 'height')):
                raise ValueError('文件里没有可读取的视频轨，请重新导出。')
            os.replace(tmp, dest)
        return {'media': name, 'bytes': size}
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)


def byte_range(header, size):
    if not header:
        return 0, size - 1
    match = re.fullmatch(r'bytes=(\d*)-(\d*)', header.strip())
    if not match or not any(match.groups()):
        raise ValueError
    a, b = match.groups()
    first = int(a) if a else max(0, size - int(b))
    last = min(size - 1, int(b)) if a and b else size - 1
    if first > last:
        raise ValueError
    return first, last


def serve(handler, root, path, head=False):
    item = re.fullmatch(r'/take-media/([a-f0-9]{64}\.(mp4|mov|webm))', path)
    if not item or handler.headers.get('Sec-Fetch-Site') == 'cross-site':
        return handler.send_error(404)
    file = root / '候选媒体' / item[1]
    if not file.is_file():
        return handler.send_error(404)
    size = file.stat().st_size
    header = handler.headers.get('Range')
    try:
        first, last = byte_range(header, size)
    except ValueError:
        handler.send_response(416)
        handler.send_header('Content-Range', f'bytes */{size}')
        handler.end_headers()
        return
    handler.send_response(206 if header else 200)
    handler.send_header('Content-Type', MIME[item[2]])
    handler.send_header('Cross-Origin-Resource-Policy', 'same-origin')
    handler.send_header('X-Content-Type-Options', 'nosniff')
    handler.send_header('Accept-Ranges', 'bytes')
    if header:
        handler.send_header('Content-Range', f'bytes {first}-{last}/{size}')
    remaining = last - first + 1
    handler.send_header('Content-Length', str(remaining))
    handler.end_headers()
    if not head:
        try:
            with file.open('rb') as source:
                source.seek(first)
                while remaining:
                    part = source.read(min(CHUNK, remaining))
                    if not part:
                        break
                    handler.wfile.write(part)
                    remaining -= len(part)
        except (BrokenPipeError, ConnectionResetError):
            pass
