"""只从剧本识别显式场标和行号；不推断场地或编写原文没有的情节。"""
import re


MARKED = re.compile(r'^(?:第\s*)?(?:场\s*[0-9一二三四五六七八九十百]+|[0-9一二三四五六七八九十百]+\s*场)\s*(?:[:：.．、｜|—\-]|\s)\s*(.+)$')
SCREENPLAY = re.compile(r'^(?:(?:\d+\s*[.．、])\s*)?(?:(?:INT/EXT|EXT/INT|I/E|INT|EXT)\.?\s+|(?:内外景|内景|外景|INT|EXT)[。．，、:：])\s*(.+)$', re.I)
WORD = re.compile(r'[\w\u3400-\u9fff]')
TIME = re.compile(r'(?:白天|夜晚|黄昏|傍晚|黎明|清晨|上午|下午|日|夜|DAY|NIGHT|SUNSET|DAWN)', re.I)


def normalized(name):
    return ''.join(WORD.findall(name)).lower()


def numbered_lines(script):
    return [line.strip() for line in script.splitlines() if line.strip()]


def scene_headers(script):
    lines=numbered_lines(script)
    headers=[]
    for index,line in enumerate(lines,1):
        found=MARKED.match(line) or SCREENPLAY.match(line)
        if not found:continue
        rest=found[1].strip()
        tokens=[tok.strip() for tok in re.split(r'[.。:：，,/、|｜—–]|\s-\s',rest) if tok.strip()]
        place=next((token for token in tokens if not TIME.fullmatch(token)), '')
        if not place:continue
        headers.append(dict(line=index,heading=line,name=place[:80]))
    return [{**h,'lastLine':headers[i+1]['line']-1 if i+1<len(headers) else len(lines)}
            for i,h in enumerate(headers)]


def source_span(script,source,label='',headers=None):
    if not source:return None
    lines=numbered_lines(script)
    text='\n'.join(lines)
    marker=re.fullmatch(r'@(\d{1,6})',source)
    if marker:
        idx=int(marker[1])
        if not 1<=idx<=len(lines):return None
        headers=scene_headers(script) if headers is None else headers
        scene=next((h for h in headers if h['line']<=idx<=h['lastLine']),None)
        return dict(firstLine=idx,lastLine=idx,sceneLine=scene and scene['line'],heading=scene and scene['heading'])
    found=list(re.finditer(re.escape(source),text))
    if not found:
        # Old outlines sometimes saved a punctuation-stripped quote across lines.
        key=normalized(source); chars=list(WORD.finditer(text))
        compact=''.join(x[0].lower() for x in chars)
        if not key or not chars:return None
        boundaries=[(chars[m.start()].start(),chars[m.end()-1].end()) for m in re.finditer(re.escape(key),compact)]
    else:boundaries=[m.span() for m in found]
    headers=scene_headers(script) if headers is None else headers
    spans=[]
    for begin,end in boundaries:
        first,last=text.count('\n',0,begin)+1,text.count('\n',0,end-1)+1
        scene=next((h for h in headers if h['line']<=first<=last<=h['lastLine']),None)
        spans.append(dict(firstLine=first,lastLine=last,sceneLine=scene and scene['line'],heading=scene and scene['heading']))
    if len(spans)==1:return spans[0]
    expected=[h['line'] for h in headers if same_place(label,h['name'])]
    matches=[s for s in spans if s['sceneLine'] in expected]
    return matches[0] if len(matches)==1 else None


def same_place(one,two):
    a,b=normalized(one),normalized(two)
    return bool(a and b and (a==b or min(len(a),len(b))>=2 and (a in b or b in a)))


def annotate_beats(plan,script,strict=True,markers=None):
    headers=scene_headers(script)
    sources=[]
    last,seen=0,set()
    used_scenes=set()
    for i,b in enumerate(plan['beats'],1):
        span=source_span(script,(markers or {}).get(i,b['source']),b['scene'],headers)
        if span:
            scene_line=span['sceneLine']
            labelled=[h['line'] for h in headers if same_place(b['scene'],h['name'])]
            if strict and len(labelled)==1 and scene_line and scene_line not in labelled:
                raise ValueError(f'节拍 {i} 的证据与场次不符，须引用本场剧本原文')
            if strict and scene_line and scene_line<last:
                raise ValueError(f'节拍 {i} 的场次顺序与剧本不符；镜头可取舍，故事事件不能重排')
            if scene_line:
                last=max(last,scene_line);used_scenes.add(scene_line)
            duplicate=(span['firstLine'],span['lastLine'],normalized(b['scene']),normalized(b.get('change','')),normalized(b['evidence']),normalized(b['decision']),normalized(b['handoff']))
            if strict and duplicate in seen:
                raise ValueError(f'节拍 {i} 重复了同一原文、证据、选择和交接。留在已有节拍，或说明新的变化。')
            seen.add(duplicate)
        sources.append({'beat':i,**(span or {'ambiguous':True})})
    if strict and len(headers)>1:
        # Only enforced when there are unambiguous body spans and the input has clear scene markers.
        # A bare heading with no body is not a mandatory narrative beat.
        missing=[h['line'] for h in headers if h['line']<h['lastLine'] and h['line'] not in used_scenes]
        if missing:raise ValueError('有剧本场次无可定位的依据，请覆盖行 '+ '、'.join(map(str,missing)))
    return sources


def director_structure_prompt(script):
    headers=scene_headers(script)
    if not headers:return ''
    return '\n原文标记了这些场范围（行号按非空行计）：'+ '；'.join(
        f"@{h['line']}–@{h['lastLine']} {h['heading']}" for h in headers
    )+'。每个有正文的场都须有来自该场的原文节拍，按剧本顺序列；场名不明用作者的场标，不虚构地点。'


def footage_text(outline, script, indices):
    """给摄影资料检索提供本组的原文，避免一场追车把手持拍法带进下一场室内对白。"""
    indices = set(indices)
    lines = numbered_lines(script)
    marked = {r.get('sceneLine') for r in outline.get('beatSources', []) if r['beat'] in indices}
    scenes = [lines[h['line']-1:h['lastLine']] for h in scene_headers(script) if h['line'] in marked]
    if scenes:
        return '\n'.join(line for scene in scenes for line in scene)
    if len({b['scene'] for b in outline['beats']}) == 1:
        return script
    return '\n'.join(b['scene']+' '+b['source'] for i,b in enumerate(outline['beats'],1) if i in indices)
