"""拒绝明显不符合台词长度的参考音，避免把异常输出当作表演时长。"""
import re


class VoiceDurationError(ValueError):
    pass


def check_voice_duration(text, samples):
    # 中文逐字、拉丁字母和数字按词计。留足慢读与停顿，只拦明显过长的新录音。
    units = len(re.findall(r"[A-Za-z0-9]+|[^\W\dA-Za-z_]", text))
    limit = max(5, 2.5 + 0.9 * units)
    seconds = samples / 48000
    if seconds > limit:
        excerpt = text if len(text) <= 20 else text[:20] + '…'
        raise VoiceDurationError(
            f'「{excerpt}」生成了 {seconds:.1f} 秒音频，明显长于台词。已保留画面剪点，请重试或更换音色。'
        )
