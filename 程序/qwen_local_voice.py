"""在 Apple 芯片的 Mac 上用 MLX 合成离线参考对白。"""
import atexit
import base64
import contextlib
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import select
import subprocess
import sys
import tempfile
import threading
import wave

from voice_duration import check_voice_duration, VoiceDurationError


MODEL_NAME = 'Qwen3-TTS-12Hz-1.7B-CustomVoice'
MODEL_REVISION = '1c6c0ff58c43afa8df571facde2efa077efd85e2'
VOICES = {'Vivian', 'Dylan', 'Uncle_Fu'}
EMOTIONS = {
    'auto': '按句子的意思自然表演，克制一些，保持清楚的咬字。',
    'happy': '开心，语气明亮，有笑意。',
    'sad': '难过，声音低一些，停顿自然。',
    'angry': '生气，语气有力度，咬字清楚。',
    'fearful': '害怕，略紧张，气息有变化。',
    'disgusted': '厌恶，语气略带嫌弃。',
    'surprised': '吃惊，起句突然，音高明显抬起。',
    'calm': '平静，语速从容，口吻自然。',
}
_lock = threading.Lock()
_process = None
_idle = None


def _paths():
    base = Path(os.environ.get('STAGECUT_LOCAL_VOICE_DIR', '') or
                Path.home() / 'Library/Application Support/StageCut/Voice')
    return base / 'venv/bin/python', base / 'model'


def local_available():
    python, model = _paths()
    return sys.platform == 'darwin' and platform.machine() == 'arm64' and python.is_file() and all(
        (model / name).is_file() for name in ('config.json', 'model.safetensors', 'speech_tokenizer/model.safetensors'))


def _stop():
    global _process
    if _process is None:
        return
    proc, _process = _process, None
    if proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
    proc.stdin.close()
    proc.stdout.close()


def _release(timer):
    with _lock:
        if _idle is timer:
            _stop()


def _request(data):
    global _process, _idle
    with _lock:
        if _idle:
            _idle.cancel()
        if _process is None or _process.poll() is not None:
            _stop()
            python, model = _paths()
            # 模型权重已在本机。运行时关闭模型仓库访问，台词仅通过子进程标准输入传递。
            env = {**os.environ, 'HF_HUB_OFFLINE': '1', 'TRANSFORMERS_OFFLINE': '1'}
            _process = subprocess.Popen(
                [str(python), '-u', str(Path(__file__).resolve()), str(model)], env=env,
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                text=True, encoding='utf8',
            )
        try:
            _process.stdin.write(json.dumps(data, ensure_ascii=False) + '\n')
            _process.stdin.flush()
            if not select.select([_process.stdout], [], [], 180)[0]:
                raise RuntimeError('本地配音等待超时。可以缩短这句台词后重试。')
            result = _process.stdout.readline()
            if not result or not json.loads(result).get('ok'):
                raise RuntimeError('本地模型没有生成可用的配音，请重试。')
        except (OSError, ValueError, RuntimeError) as exc:
            _stop()
            if isinstance(exc, RuntimeError):
                raise
            raise RuntimeError('本地配音进程中断，请重试。') from exc
        # 连续台词复用已载入的模型，空闲时释放内存。
        timer = threading.Timer(90, lambda: _release(timer))
        _idle = timer
        timer.daemon = True
        timer.start()


atexit.register(_stop)


def local_speak(text, voice_id, emotion, wpm, cache, ffmpeg):
    if not local_available() or voice_id not in VOICES:
        raise ValueError('本地配音模型或选中的音色不可用。')
    cache.mkdir(parents=True, exist_ok=True)
    pace = '语速稍慢' if wpm < 170 else '语速稍快' if wpm > 200 else '正常语速'
    request = dict(text=text, voice=voice_id,
                   direction=pace+'。'+EMOTIONS.get(emotion, EMOTIONS['auto']),
                   language='Chinese' if re.search(r'[\u3400-\u9fff]', text) else 'Auto')
    key = hashlib.sha256(json.dumps([MODEL_REVISION, 1, request], sort_keys=True,
                                    ensure_ascii=False).encode()).hexdigest()
    dest = cache / ('qwen-'+key+'.mp3')
    def read_audio(path):
        pcm = subprocess.check_output([ffmpeg, '-v', 'error', '-i', str(path), '-f', 's16le',
                                       '-ac', '1', '-ar', '48000', '-'], timeout=60)
        if len(pcm) < 1000 or not any(pcm):
            raise ValueError('本地配音返回了空音频。')
        samples = len(pcm) // 2
        check_voice_duration(text, samples)
        return base64.b64encode(path.read_bytes()).decode(), samples

    if dest.is_file():
        try:
            return read_audio(dest)
        except VoiceDurationError:
            # 旧版可能缓存过重复念词。清理这一条，下次合成改用新采样种子。
            dest.unlink(missing_ok=True)
    with tempfile.TemporaryDirectory(dir=cache) as folder:
        wav, mp3 = Path(folder) / 'line.wav', Path(folder) / 'line.mp3'
        _request(dict(request, path=str(wav), seed=int.from_bytes(os.urandom(4), 'big')))
        subprocess.run([ffmpeg, '-v', 'error', '-i', str(wav), '-ac', '1', '-ar', '24000',
                        '-c:a', 'libmp3lame', '-q:a', '3', str(mp3)],
                       check=True, capture_output=True, timeout=60)
        result = read_audio(mp3)
        mp3.replace(dest)
    return result


def _worker(model_path):
    import mlx.core as mx
    import numpy as np
    from mlx_audio.tts.utils import load_model

    # 推理库偶尔打印提示。标准输出只用于回传状态，日志不得干扰协议。
    response_stream = sys.stdout
    with contextlib.redirect_stdout(sys.stderr):
        model = load_model(model_path)
        for line in sys.stdin:
            try:
                q = json.loads(line)
                mx.random.seed(q['seed'])
                parts = list(model.generate_custom_voice(
                    text=q['text'], speaker=q['voice'], language=q['language'], instruct=q['direction']))
                if not parts:
                    raise ValueError('模型未返回波形')
                audio = np.concatenate([np.asarray(part.audio).reshape(-1) for part in parts])
                if not len(audio) or not np.isfinite(audio).all() or np.max(np.abs(audio)) < .0001:
                    raise ValueError('模型波形不可用')
                pcm = (np.clip(audio, -1, 1) * 32767).astype('<i2')
                with wave.open(q['path'], 'wb') as out:
                    out.setparams((1, 2, model.sample_rate, 0, 'NONE', 'not compressed'))
                    out.writeframes(pcm.tobytes())
                result = {'ok': True}
            except Exception as error:
                print(type(error).__name__, file=sys.stderr)
                result = {'ok': False}
            print(json.dumps(result), file=response_stream, flush=True)


if __name__ == '__main__':
    _worker(sys.argv[1])
