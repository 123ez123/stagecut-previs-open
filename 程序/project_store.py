"""项目库的本地实现。浏览器只使用项目和分集标识；云端可实现相同接口。"""
import json
import os
import re
import shutil
import tempfile
import time
import uuid
from pathlib import Path


class Conflict(ValueError):
    pass


def cover_image(value):
    if not isinstance(value,str) or not re.fullmatch('data:image/jpeg;base64,[a-zA-Z0-9+/=]{1,700000}',value):
        raise ValueError('封面格式无效')
    return value


def read(path):
    return json.loads(path.read_text(encoding='utf8'))


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile('w', dir=path.parent, delete=False, encoding='utf8') as out:
        json.dump(value, out, ensure_ascii=False)
        tmp = out.name
    os.replace(tmp, path)


def uid():
    return uuid.uuid4().hex


def label(value):
    name = str(value or '').strip()
    if not name or len(name) > 160:
        raise ValueError('名称须为 1 至 160 个字')
    return name


class LocalProjectStore:
    def __init__(self, root):
        self.root = root
        root.mkdir(parents=True, exist_ok=True)

    def path(self, project):
        if not re.fullmatch('[a-f0-9]{32}', str(project)):
            raise ValueError('项目标识无效')
        return self.root / project

    def meta(self, project):
        return read(self.path(project) / '项目设定.json')

    def update(self, meta):
        meta['updated'] = time.time()
        meta['version'] += 1
        write(self.path(meta['id']) / '项目设定.json', meta)
        return meta

    def listing(self):
        return sorted((read(p) for p in self.root.glob('*/项目设定.json') if not p.parent.name.startswith('.')),
                      key=lambda m: m['updated'], reverse=True)

    def director_settings(self, project, version, local):
        meta=self.meta(project)
        if meta['trash'] or version!=meta['rulesVersion']:
            raise Conflict('项目设定已更新，请在拆剧本页打开「项目设定」读取最新版，再生成导演单')
        # 服务端读取所属项目的设定；分集的临时变化放在最后，按本场要求覆盖。
        fields=[('世界观',meta['world']),('人物设定',meta['roles']),('表演与摄影风格',meta['style']),('本集及场次',local)]
        return '\n'.join(name+'：'+value.strip() for name,value in fields if value and value.strip())

    def episode(self, project, episode):
        meta = self.meta(project)
        if meta['trash'] or not any(e['id'] == episode and not e.get('trash') for e in meta['episodes']):
            raise ValueError('项目或分集不可用')
        return self.path(project) / (episode + '.json')

    def act(self, d, validate):
        op = d['op']
        if op == 'createSingle':
            project = d.get('request')
            dest = self.path(project)
            if dest.exists():
                existing = self.meta(project)
                if existing.get('singleShot') and not existing['trash'] and len(existing['episodes']) == 1 and not existing['episodes'][0].get('trash'):
                    return existing
                raise Conflict('单镜头保存标识已被使用')
            data = validate(d['data'])
            if len(data['shots']) != 1:
                raise ValueError('单镜头作品只允许一镜')
            eid = uid()
            name = label(data['title'])
            meta = dict(id=project, name=name, color='', cover='', world='', roles='', style='', version=1,
                        rulesVersion=1, episodes=[dict(id=eid, name=name)], trash=False, singleShot=True,
                        updated=time.time())
            # 数据与目录一起发布。写盘中断时，项目库不会出现一份空作品。
            with tempfile.TemporaryDirectory(prefix='.single-', dir=self.root) as directory:
                tmp = Path(directory)
                write(tmp / (eid + '.json'), dict(revision=0, data=data))
                write(tmp / '项目设定.json', meta)
                tmp.rename(dest)
            return meta
        if op == 'create':
            return self.update(dict(id=uid(), name=label(d['name']), color='', cover='', world='', roles='', style='',
                                    version=0, rulesVersion=1, episodes=[], trash=False))
        key = d['project']
        m = self.meta(key)
        if op == 'saveWhitebox':
            from whitebox_assets import valid_template
            if m['trash']:
                raise ValueError('请先恢复项目。')
            template = valid_template(d.get('template'))
            presets = list(m.get('whiteboxPresets', []))
            if template in presets:
                return {'presets': presets}
            if len(presets) >= 30:
                raise ValueError('此项目已保存 30 个白模预设。')
            names = {item['name'] for item in presets}
            base = template['name']
            suffix = 2
            while template['name'] in names:
                tail = ' · ' + str(suffix)
                template['name'] = base[:60-len(tail)] + tail
                suffix += 1
            presets.append(template)
            m['whiteboxPresets'] = presets
            # 独立读取最新项目资料后附加，不改变作品修订号，也不影响正在编辑的项目设定。
            write(self.path(key)/'项目设定.json', m)
            return {'presets': presets}
        if op in ('read','save'):
            path = self.episode(key, d['episode'])
            current = read(path)
            if op == 'read':
                return dict(**current, meta=m)
            if d.get('revision') != current['revision']:
                raise Conflict('另一窗口已保存新版，请另存当前工程后重新打开')
            data = validate(d['data'])
            if m.get('singleShot') and len(data['shots']) != 1:
                raise ValueError('单镜头作品只允许一镜')
            episode=next(e for e in m['episodes'] if e['id']==d['episode'])
            if d.get('cover') and (not m['cover'] or not episode.get('cover')):
                image=cover_image(d['cover'])
                if not m['cover']:m['cover']=image
                if not episode.get('cover'):episode['cover']=image
            write(path, dict(revision=current['revision']+1, data=data))
            # 分集有自己的 revision。保存播放位置不使别的窗口正在编辑的项目设定或封面失效。
            m['updated']=time.time()
            write(self.path(key)/'项目设定.json',m)
            return dict(revision=current['revision']+1)
        if d.get('version') != m['version']:
            raise Conflict('项目已更新，请刷新项目库再试')
        if op == 'duplicate':
            # 在临时目录复制完成后一次改名，避免显示复制到一半的项目。
            new = uid()
            tmp = self.root / ('.' + new)
            try:
                shutil.copytree(self.path(key), tmp)
                m.update(id=new, name=label(d['name']), version=1, updated=time.time(), trash=False)
                write(tmp/'项目设定.json', m)
                tmp.rename(self.path(new))
            finally:
                if tmp.exists(): shutil.rmtree(tmp)
            return m
        if op == 'episode':
            if m['trash']: raise ValueError('请先恢复项目')
            eid = uid()
            episode_name = label(d['name'])
            data = validate(d['data']) if d.get('data') else None
            image=cover_image(d['cover']) if d.get('cover') else ''
            if not m['cover'] and image:m['cover']=image
            write(self.path(key)/(eid+'.json'), dict(revision=0, data=data))
            m['episodes'].append(dict(id=eid, name=episode_name, **({'cover':image} if image else {})))
        elif op in ('renameEpisode','copyEpisode','trashEpisode'):
            episode=next((e for e in m['episodes'] if e['id']==d.get('episode')),None)
            if not episode or m['trash']: raise ValueError('分集不存在或项目已移入回收站')
            if op=='trashEpisode':
                episode['trash']=bool(d['value'])
            else:
                path=self.episode(key,episode['id'])
                value=read(path)
                title=label(d['name'])
                if value['data'] is not None: value['data']['title']=title
                if op=='renameEpisode':
                    value['revision']+=1
                    write(path,value)
                    episode['name']=title
                else:
                    eid=uid()
                    write(self.path(key)/(eid+'.json'),dict(data=value['data'],revision=0))
                    m['episodes'].append(dict(id=eid,name=title,**({'cover':episode['cover']} if episode.get('cover') else {})))
        elif op == 'rules':
            for field in ('world','roles','style'):
                m[field] = str(d.get(field,'')).strip()
            m['rulesVersion'] += 1
        elif op == 'rename':
            m['name'] = label(d['name'])
        elif op == 'trash':
            m['trash'] = bool(d['value'])
        elif op == 'color':
            color = str(d.get('color',''))
            if color and not re.fullmatch('#[\da-fA-F]{6}', color): raise ValueError('颜色无效')
            m['color'] = color
        elif op == 'cover':
            image = d.get('image','')
            if not re.fullmatch('data:image/jpeg;base64,[a-zA-Z0-9+/=]{1,700000}',image): raise ValueError('封面格式无效')
            m['cover'] = image
        else:
            raise ValueError('未知项目操作')
        return self.update(m)
