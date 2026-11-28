"""从单镜已经验收的视频流提取模型参考资料。素材名由工作台生成，原文件名只用于显示。"""
import base64
import binascii
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile

from seedance import prompt as shot_prompt

PACK_NAME = '生成用镜头包.zip'
IMAGE_LIMIT = 12 * 1024 * 1024
TOTAL_LIMIT = 32 * 1024 * 1024
IMAGE_TYPES = {
    'data:image/jpeg;base64': ('jpg', b'\xff\xd8\xff'),
    'data:image/png;base64': ('png', b'\x89PNG\r\n\x1a\n'),
    'data:image/webp;base64': ('webp', b'RIFF'),
}


def pack_prompt(text):
    # 素材可选，模板引用按打包方式处理。包里的音轨始终只含参考对白。
    text = text.replace('采用另附定妆图与场景图', '可参考所附角色图与场景图')
    return '\n'.join(line for line in text.splitlines() if not line.startswith('参考声　')).strip()


def draft_prompt(data):
    shot, scene, roles = data.get('shot'), data.get('scene'), data.get('roles')
    if not isinstance(shot, dict) or not isinstance(scene, dict) or not isinstance(roles, list):
        raise ValueError('生成提示词需要本镜、场景与角色资料。')
    project = dict(roles=roles, sets=[scene], audioMode='dialogue-only', propSizes=data.get('propSizes', []))
    if scene.get('id') != shot.get('scene'):
        raise ValueError('场景与当前镜头不一致。')
    try:
        return pack_prompt(shot_prompt(project, shot, data.get('observed', []), data.get('speeds', {})))
    except (KeyError, TypeError, StopIteration, AttributeError, IndexError):
        raise ValueError('本镜角色、机位或动作资料不完整。') from None


def references_for(project, options):
    if not isinstance(options, dict) or len(project['shots']) != 1:
        raise ValueError('请选择一个镜头生成镜头包。')
    shot = project['shots'][0]
    scene = next(s for s in project['sets'] if s['id'] == shot['scene'])
    role_ids = {a['actor'] for a in shot['actions']}
    images = {a['id']: a for a in scene.get('assets', []) if a.get('type') == 'image'}
    selected = options.get('imageIds', [])
    attachments = options.get('references', [])
    if not isinstance(selected, list) or not isinstance(attachments, list) or len(selected) + len(attachments) > 8:
        raise ValueError('每镜最多选择 8 张参考图。')
    prompt = options.get('prompt', '')
    if not isinstance(prompt, str) or len(prompt) > 12000:
        raise ValueError('自定义提示词最多 12000 字。')
    if not isinstance(options.get('includeDialogue', True), bool):
        raise ValueError('请选择是否附带参考对白。')
    references = []
    for key in selected:
        if not isinstance(key, str) or key not in images:
            raise ValueError('选中的场景参考图已不存在。')
        asset = images[key]
        references.append(dict(kind='scene', targetId=scene['id'], name=asset['name'], data=asset['data']))
    total = 0
    for item in references + attachments:
        if not isinstance(item, dict):
            raise ValueError('参考图资料不完整。')
        kind, target, name, data = (item.get(k) for k in ('kind', 'targetId', 'name', 'data'))
        if not isinstance(target, str) or not (kind == 'scene' and target == scene['id'] or kind == 'role' and target in role_ids):
            raise ValueError('参考图需要关联本镜的角色或场景。')
        if not isinstance(name, str) or not isinstance(data, str):
            raise ValueError('参考图缺少文件名或内容。')
        mime, _, encoded = data.partition(',')
        if mime not in IMAGE_TYPES or len(encoded) > ((IMAGE_LIMIT + 2) // 3) * 4:
            raise ValueError('请选择 12 MiB 以内的 PNG、JPEG 或 WebP 图片。')
        ext, magic = IMAGE_TYPES[mime]
        try:
            raw = base64.b64decode(encoded, validate=True)
        except (ValueError, binascii.Error):
            raise ValueError('参考图片数据损坏，请重新选择。') from None
        if len(raw) > IMAGE_LIMIT or not raw.startswith(magic) or (ext == 'webp' and raw[8:12] != b'WEBP'):
            raise ValueError('参考图片格式或大小不符，请重新选择。')
        total += len(raw)
        if total > TOTAL_LIMIT:
            raise ValueError('本镜参考图总大小超过 32 MiB。')
        yield kind, target, name[:240], ext, raw


def build_pack(project, options, folder, name, ffmpeg, voice_file):
    shot = project['shots'][0]
    ref = folder / 'Seedance参考'
    stem = Path(name).stem
    video = ref / '静音版' / (stem + '.mp4')
    cast = {r['id']: r for r in project['roles']}
    actors = [cast[a['actor']] for a in shot['actions']]
    manifest = dict(format='stagecut-generation/1', shotId=shot['id'], name=shot['name'],
                    projectId=options.get('projectId'), episodeId=options.get('episodeId'),
                    sourceRevision=options.get('sourceRevision'), frames=shot['frames'], fps=project['fps'],
                    roles=[{k: r[k] for k in ('id', 'name', 'color')} for r in actors], files=[])
    assets = manifest['files']
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        temp = Path(tmp)
        # 按零起算的帧号选取，无需估算编码时间。一帧镜头的起幅与落幅相同。
        last = shot['frames'] - 1
        subprocess.run([ffmpeg, '-v', 'error', '-nostdin', '-i', str(video), '-map', '0:v:0',
                        '-vf', f'select=eq(n\\,0)+eq(n\\,{last})', '-fps_mode', 'passthrough',
                        '-start_number', '0', str(temp / '%d.png')], check=True, timeout=180)
        with zipfile.ZipFile(folder / PACK_NAME, 'w') as archive:
            def add(path, source, kind, **details):
                digest = hashlib.sha256()
                with source.open('rb') as reader, archive.open(path, 'w', force_zip64=True) as dest:
                    while chunk := reader.read(1024 * 1024):
                        dest.write(chunk)
                        digest.update(chunk)
                assets.append(dict(path=path, kind=kind, sha256=digest.hexdigest(), **details))
            add('白模参考.mp4', video, 'video')
            add('首帧.png', temp / '0.png', 'firstFrame', frame=0)
            add('尾帧.png', temp / ('1.png' if last else '0.png'), 'lastFrame', frame=last)
            for i, (kind, target, image_name, ext, raw) in enumerate(references_for(project, options), 1):
                source = temp / 'image'
                source.write_bytes(raw)
                add(f'参考图/{i:02d}.{ext}', source, 'image', targetKind=kind, targetId=target, name=image_name)
            if voice_file.is_file() and options.get('includeDialogue', True):
                add('参考对白.wav', voice_file, 'dialogue')
            custom = options.get('prompt', '').strip()
            if custom:
                text = custom + '\n\n角色映射　' + '，'.join(r['color'] + ' 对应' + r['name'] for r in actors)
            else:
                text = pack_prompt((ref / (stem + '.txt')).read_text(encoding='utf8'))
            scene = next(s for s in project['sets'] if s['id'] == shot['scene'])
            labels = []
            for row in assets:
                label = row['path']
                if row['kind'] == 'image':
                    subject = cast[row['targetId']]['name'] if row['targetKind'] == 'role' else scene['name']
                    label += f"　{subject}（{row['name']}）"
                labels.append(label)
            text += '\n\n本镜素材\n' + '\n'.join(labels)
            instructions = folder / '生成提示词.txt'
            instructions.write_text(text+'\n', encoding='utf8')
            add('提示词.txt', instructions, 'prompt')
            identity = json.dumps(manifest, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()
            manifest['revision'] = hashlib.sha256(identity).hexdigest()
            archive.writestr('manifest.json', json.dumps(manifest, ensure_ascii=False, indent=2)+'\n')
    return manifest['revision']
