"""AI 只提交有限的体块数据。和内置预设使用同一套声明式模型格式。"""
import math

SHAPES = ['方盒', '椭球', '圆柱', '船艏']
NUMBER = {'type': 'number'}
VECTOR = {'type': 'array', 'items': NUMBER, 'minItems': 3, 'maxItems': 3}
PART = {
    'type': 'object',
    'properties': {
        'shape': {'type': 'string', 'enum': SHAPES},
        'center': VECTOR,
        'size': VECTOR,
    },
    'required': ['shape', 'center', 'size'],
    'additionalProperties': False,
}
SCHEMA = {
    'type': 'object',
    'properties': {
        'name': {'type': 'string'},
        'size': VECTOR,
        'parts': {'type': 'array', 'items': PART, 'minItems': 1, 'maxItems': 16},
    },
    'required': ['name', 'size', 'parts'],
    'additionalProperties': False,
}


def vector(value, low, high):
    return (isinstance(value, list) and len(value) == 3 and
            all(type(n) in (float, int) and low <= n <= high and math.isfinite(n) for n in value))


def valid_template(template):
    if not isinstance(template, dict):
        raise ValueError('白模预设无效。')
    name, size, parts = (template.get(key) for key in ('name', 'size', 'parts'))
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 60 or not vector(size, .01, 100):
        raise ValueError('请输入白模名称，并用米表示宽、高、厚（0.01 至 100）。')
    if not isinstance(parts, list) or not 1 <= len(parts) <= 16:
        raise ValueError('白模需要 1 至 16 个部件。')
    checked = []
    for part in parts:
        if not isinstance(part, dict) or part.get('shape') not in SHAPES or not vector(part.get('center'), -.5, 1) or not vector(part.get('size'), .003, 1):
            raise ValueError('白模部件形状、坐标或尺寸不符合格式。')
        center, dims = part['center'], part['size']
        for i, (at, extent) in enumerate(zip(center, dims)):
            if at - extent / 2 < (0 if i == 1 else -.5) - 1e-6 or at + extent / 2 > (1 if i == 1 else .5) + 1e-6:
                raise ValueError('部件须完整落在整体边界内。')
        checked.append({'shape': part['shape'], 'center': center, 'size': dims})
    return {'name': name.strip(), 'size': size, 'parts': checked}


def brief_text(value):
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= 240:
        raise ValueError('请用 1 至 240 字描述想添加的白模。')
    return value.strip()


def generate_whitebox(brief, update):
    from planner import ask_codex
    prompt = (
        '给分镜预演设计一个无贴图、无动画的简化道具，返回短中文名称与整体宽、高、厚（米）。'
        '整体为底面中心原点：左右 X、前后 Z 均在 -0.5 至 0.5，底到顶 Y 在 0 至 1。'
        '各部件的 center 是中心，size 是完整尺寸，均用相对整体的比例表示。'
        '允许方盒、椭球、纵向圆柱和尖端朝 +Z 的船艏。每个部件都须完整落在整体边界内，最多 16 件。'
        '只画有辨识度的大轮廓，避免复杂机械细节。\n道具需求：'
    )
    def progress(event):
        update({'phase': 'whitebox', 'text': '正在搭建白模', **event})
    return ask_codex(prompt + brief_text(brief), SCHEMA, valid_template, timeout=120, progress_event=progress)
