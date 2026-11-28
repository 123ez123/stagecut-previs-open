"""从随程序分发的摄影笔记取材；原文路径及行号对应 SOURCE.txt 固定的版本。"""
import re
from functools import lru_cache
from pathlib import Path

from script_structure import numbered_lines, scene_headers


SOURCE_DIR = Path(__file__).resolve().with_name('cinema_sources')
MAX_GUIDANCE_CHARS = 850

# 每阶段至少留一条与当前工序直接相关的原文；其余空间留给场次主题。
STAGES = {
    'direction': ('导演拆解', 'cinematography-intent', 13),
    'cards': ('分镜卡', 'cinematography-intent', 14),
    'review': ('覆盖复核', 'story-to-camera', 35),
    'rehearsal': ('白模排演', 'camera-movement-design', 33),
}
# 行号指向已固定的上游原文，表格行和普通段落均可取用。
NARRATIVE = (
    ('追逐 追赶 追上 奔跑 冲刺 超车 赛道 赛车 竞速 避让', 10),
    ('误会 笑点 喜剧 搞错 认错人 乌龙', 11),
    ('演示 教学 维修 插好接口 指示灯 安装步骤 实验 操作流程', 15),
    ('奇观 科幻 幻想 巨物 飞船 太空 魔法 巨兽', 14),
    ('悬念 线索 发现 揭晓 揭示 门外传来 失踪', 9),
    ('递交 递给 递过 拿起 产品 物件 交接 展品', 13),
    ('对话 交谈 对白 谈话 回答 倾听 访问 采访 质问 搭话', 8),
    ('悲伤 亲密 悲痛 目送 抽泣', 12),
    ('行进 路线 地标 穿过 走向', 7),
)
CRAFT = (
    ('旧地 故地 重返 重访 旧址 重回 似曾相识 克制告别', 'last-letter-encounter', 15),
    ('递给 递交 递过 交接 抛接 接住 倒茶 接力 追赶 追逐 奔跑 超车', 'motivated-camera', 27),
    ('拉焦 焦点转移', 'composition-hierarchy', 41),
    ('框景 门框 窗框', 'composition-hierarchy', 25),
    ('狭窄 狭小 小房间', 'composition-hierarchy', 33),
    ('重复 队列 阵列 群体异动 一排 成排 密密麻麻', 'composition-elements', 19),
    ('竖屏 竖画幅 横转竖 竖版', 'composition-elements', 25),
    ('转场 匹配剪辑', 'film-aesthetics-series', 36),
    ('声画 声音预入 声音先于', 'film-aesthetics-series', 44),
    ('光线 光源 逆光 侧光', 'film-aesthetics-series', 58),
    ('空镜', 'film-aesthetics-series', 74),
    ('主观镜头 正反打 过肩', 'film-aesthetics-series', 70),
    ('跟拍 横移 跟随', 'camera-movement-design', 20),
    ('滑动变焦', 'camera-movement-design', 18),
    ('固定镜头 固定机位 静镜', 'camera-movement-design', 13),
    ('环绕 环拍', 'camera-movement-design', 21),
)
MOOD_ALIASES = {
    '风': '起风 刮风 阵风 大风 狂风 北风 海风 风吹 风掀 风卷 风拂 风刮 迎风 逆风 随风 微风',
    '雨': '下雨 暴雨 雨点 雨滴 雨中 雨幕 避雨 雨丝 淋雨',
    '雪': '积雪 雪地 大雪 下雪 飘雪 雪原',
    '雾': '大雾 雾气 浓雾 迷雾 晨雾 起雾',
    '重逢': '重逢 再次相见 再次碰面 再度相遇 久别重遇',
    '回眸': '回眸 回望 回头',
    '奔跑': '奔跑 跑向 狂奔',
    '告别': '告别 道别 挥别',
    '等待': '等待 等候 候车',
}
BASE_EXTRA = {
    'direction': ('story-to-camera', 3), 'cards': ('camera-movement-design', 32),
    'review': ('story-to-camera', 32), 'rehearsal': ('motivated-camera', 27),
}

# 遇到不确定的语义时保守舍弃该小句。用小句而非整段作单位，
# 因此“没有重逢，但室外起风”仍可采用后半句的环境依据。
QUOTED = re.compile(r'“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|‘[^’]*(?:’|$)|"[^"]*(?:"|$)')
CLAUSE = re.compile(r'[，,。；;？！!?\n]|(?:但是|然而|可是|随后|却|但)')
UNCERTAIN = re.compile(
    r'没(?!入|收|落)|未能|未曾|未再|未见|并未|'
    r'无(?:风|雨|雪|雾)|未(?:重逢|相见|发生)|不曾|不再|不会|不必|不想|不能|不要|不许|'
    r'不按|不参考|不模仿|不借鉴|不拍|不走|不下|不吹|不刮|不重逢|无意|不采用|不使用|不用|避免|禁止|取消|并非|不是|毫无|尚未|从未|否认|拒绝|'
    r'似的|仿佛|好像|(?<![摄影人图镜])像|如同|犹如|宛如|恰如|比作|譬如|比喻|所谓|'
    r'心里|心中|心头|假如|假设|如果|要是|想象|盼望|希望能|期盼|等风来|等待重逢|'
    r'差点|险些|几乎|以为|误以为|假装|传说|据说|听说|预报|盼着|风吹草动|暴风雨般|暴雨般|'
    r'回忆|梦见|梦里|梦中|闪回|幻想着|台词|引用|念道|喊道|说|歌词'
)
DIALOGUE = re.compile(r'^\s*[\u3400-\u9fffA-Za-z· ]{1,10}(?:[（(][^）)]{1,12}[）)])?[：:]')
SCENE_LABEL = re.compile(r'^\s*(?:第.{1,6}场|[内外](?:景|/外)|场景|动作|画面|镜头|舞台说明|.*教学)[：:]')
STYLE_WORDS = re.compile(r'(?:风格|摄影参考|视觉参考|镜头参考)')
STYLE_DIRECTIVE = re.compile(r'^\s*(?:摄影风格|参考风格|画面风格|影片风格|视觉风格|导演风格|风格参考|摄影参考|视觉参考|风格)[：:]\s*([^。\n；;]+)', re.M)
EXPLICIT_ID = re.compile(r'BV[0-9A-Za-z]{10}|(?:来源索引|索引|条目)\s*[#＃]?\s*(\d{1,3})(?!\d)')


@lru_cache(maxsize=13)
def _lines(stem):
    return (SOURCE_DIR / (stem + '.md')).read_text(encoding='utf-8').splitlines()


def _settings_text(settings):
    if isinstance(settings, dict):
        return '\n'.join(_settings_text(value) for value in settings.values())
    if isinstance(settings, (list, tuple)):
        return '\n'.join(_settings_text(value) for value in settings)
    return settings if isinstance(settings, str) else ''


def _evidence(text, script=False):
    text = QUOTED.sub(' ', text)
    if script:
        # 去掉叙述中的回忆/梦境全句，含逗号连接的从句，避免把过去的环境移入现在。
        text = re.sub(r'(?:回忆|梦见|梦里|梦中|闪回)[^。；;！？!?\n]*?(?=当下|此刻|眼前|回到现实|[。；;！？!?\n]|$)', ' ', text)
        # “阿岚：明天可能下雨”只证明她说过这句话，不能据此布置天气。
        text = '\n'.join(line for line in text.splitlines() if not DIALOGUE.match(line) or SCENE_LABEL.match(line))
    return '\n'.join(c for c in CLAUSE.split(text) if not UNCERTAIN.search(c))


def _hits(words, text):
    return sum(word in text for word in words.split())


def _line(stem, number, stage):
    line = _lines(stem)[number - 1]
    line = re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', line)
    line = re.sub(r'^(?:- |\d+\. )', '', line).replace('**', '').replace('`', '')
    if line.startswith('| '):
        fields = [f.strip() for f in line.strip(' |').split('|')]
        # 表头既包含建议也包含失败示例，保留列义才能防止下游模型照做失败示例。
        headings = {
            'mood-routing': ('主题', '上游观察', '候选做法', '失败示例'),
            'director-routing': ('来源段落', '代表手法', '适用前提', '实施与限制'),
            'story-to-camera': ('叙事需要', '构图候选', '运动候选', '检查'),
            'last-letter-encounter': ('上游观察', '候选做法', '检查'),
            'camera-movement-design': ('来源段落', '适用前提', '操作与限制'),
        }[stem]
        if stage == 'review' and stem in ('mood-routing', 'story-to-camera', 'last-letter-encounter'):
            return f'{fields[0]}；{headings[-1]}：{fields[-1]}'
        return '；'.join(f'{title}：{value}' for title, value in zip(headings, fields))
    return line


@lru_cache(maxsize=1)
def _index():
    # 每条索引都有三行固定字段。用条目标题定位，保留上游观察的时间码和 BV 号。
    rows = []
    lines = _lines('mood-source-index')
    for pos, line in enumerate(lines):
        heading = re.match(r'^### (\d{3}) · (.+)$', line)
        if heading:
            video_id = re.search(r'`(BV\w+)`', lines[pos + 1]).group(1)
            tags = heading[2].split('/')
            rows.append((heading[1], video_id, tags, pos + 3))
    return rows


def _mood_route(scene):
    best = None
    best_score = 0
    for i in range(21, 46):
        # 取方法表的主题列，不拿案例和失败示例中的字眼当作剧本触发词。
        row = _lines('mood-routing')[i - 1]
        title = row.split('|')[1].strip().split('：')[0]
        tags = title.split('/')
        counts = [_hits(MOOD_ALIASES.get(tag, tag if len(tag) >= 2 else ''), scene) for tag in tags]
        # “靠近”等抽象词也在雨景的适用说明中，不能据此在晴天选用雨景。
        if tags[0] in ('风', '雨', '雪', '雾', '重逢') and not counts[0]:
            continue
        score = sum(counts) + (0.5 if counts[0] else 0)
        if score > best_score:
            best_score = score
            best = i
    return best


def _index_match(scene, preferences, route):
    explicit = set()
    for match in EXPLICIT_ID.finditer(preferences):
        explicit.add(match[1].zfill(3) if match[1] else match[0])
    best = None
    best_score = 0
    route_row = _lines('mood-routing')[route - 1] if route else ''
    for serial, video_id, tags, line in _index():
        if serial in explicit or video_id in explicit:
            return video_id, line
        # “风格”和“风头”中的“风”不构成风。其他单字也不做部分匹配。
        scores = []
        for tag in tags:
            words = MOOD_ALIASES.get(tag, tag if len(tag) >= 2 else '')
            count = _hits(words, scene)
            if count:
                scores.append((count, tag))
        # 有对应方法时优先同一条目，防止“等待”恰好命中雨景索引后引入雨伞。
        same_route = video_id in route_row
        if scores or same_route:
            score = sum(c for c, _ in scores) + (0.25 if len(tags) == 1 else 0)
            if same_route:
                score += 3
            if score > best_score:
                best_score = score
                best = video_id, line
    return best


def _ranked(rules, evidence):
    matches = [(rule, _hits(rule[0], evidence)) for rule in rules]
    return [rule for rule, score in sorted(matches, key=lambda pair: -pair[1]) if score]


# 没有指定导演时，只找成组动作：例如先遮住、再揭开。用有限距离的有序匹配，
# 避免把整集中两个相隔很远的动作拼成一条运镜指示。每段最多取一种导演手法。
DIRECTOR_SCENES = (
    (r'(?:盖住|遮住|盖着|遮着|挡住|压住|遮挡|捂住).{0,140}?(?:移开|挪开|拿开|揭开|掀开|松开|露出|才看见|才看到|才看清)',
     36, '把笔记中控制发现时间的方法用于现有遮挡：先保留被遮住的信息，再让动作解除遮挡，并留出辨认时间。', '锁定机位，安排背景变化和发现时间，检查关键异常在目标分辨率可见'),
    (r'(?:同框|两人同场|三人围坐|多人围坐|同桌|并肩|碰头).{0,140}?(?:转向|看向|望向|转头|递给|递过|接过|移开视线|视线移向)',
     54, '以实际的视线或手部动作交接同一画面中的注意力，核对注意力移交前后的对象。', '角色交接用视线、交谈或经过关系引导'),
    (r'(?:追逐|追赶|追上|超车|冲刺).{0,140}?(?:拐过|转弯|穿过|转入|让路|绕开|绕过|弯道|障碍)',
     25, '把追赶沿途的转弯、避让或遮挡作为检查点，仅在跟随能交代新位置时移动机位。', '逐节点检查遮挡和速度；无新信息的长距离跟随应缩短'),
    (r'(?:多线|两线|三线|平行行动).{0,140}?(?:汇合|同一时刻|倒计时)',
     58, '核对各线和汇合事件的先后。', '标明各线汇合事件和观众此刻知道什么'),
)


def _director_scene(script):
    lines = numbered_lines(script)
    scenes = scene_headers(script)
    # 复用工作台的场次划分；同一组触发动作不能跨场。无场标的短稿按原段落处理。
    blocks = ('\n'.join(lines[s['line'] - 1:s['lastLine']]) for s in scenes) if scenes else (script,)
    for block in blocks:
        evidence = _evidence(block, script=True).replace('\n', ' ')
        for pattern, line, application, excerpt in DIRECTOR_SCENES:
            if re.search(pattern, evidence):
                return line, application, excerpt
    return None


def _named_style(name, styles):
    for part in re.split(r'[,，。；;、\n]', styles):
        part = part.strip().replace('《', '').replace('》', '')
        if name in part and (part == name or re.search(r'参考|风格|方法|采用|致敬|偏向|美学|摄影|镜头|拍法|模仿|借鉴|式', part)):
            return True
    return False


def cinema_guidance(stage, script, settings=''):
    """返回有原文行号的中文参考，最多 850 字符。script 宜传当前场次原文。"""
    label, source, number = STAGES[stage]
    script = script or ''
    preferences = _settings_text(settings)
    # 专名只认项目设定和明确的风格指令，角色碰巧提起某作品不算选定风格。
    script_styles = '\n'.join(STYLE_DIRECTIVE.findall(QUOTED.sub(' ', script)))
    styles = _evidence(preferences if STYLE_WORDS.search(preferences) else preferences + '\n' + script_styles)
    scene = _evidence(script, script=True)
    evidence = scene + '\n' + styles
    result = (f'【{label}参考】以本段剧本和项目设定为准。下列为上游笔记节选，仅采用能由本段支持的做法。'
              '案例人物、场地、天气和时间码仅供查考。对白、比喻、否定与回忆应按原有语义和时间层处理。')
    excerpts = []

    def add(stem, line, note='', passage=None):
        if not any((s, n) == (stem, line) for s, n, _, _ in excerpts):
            excerpts.append((stem, line, note, passage))

    add(source, number)
    if any(_named_style(name, styles) for name in ('繁花', '王家卫')):
        add('fanhua-case', 11)
        add('fanhua-dongkente', 25)
    # 从上游的 15 行导演方法表取原文，按姓氏匹配用户设定；两位安德森须用名字区分。
    for n, line in enumerate(_lines('director-routing'), 1):
        name = line.strip('| ').split(' / ')[0]
        if line.startswith('| ') and re.search(r' / \d\d:\d\d', line):
            surname = re.split(r'[· ]', name)[-1]
            names = (name, name.replace('·', '')) if surname == '安德森' else (surname,)
            if any(_named_style(key, styles) or _named_style(name, styles) for key in names):
                add('director-routing', n)
                break
    if not any(s == 'director-routing' for s, _, _, _ in excerpts):
        match = _director_scene(script)
        if match:
            line, application, excerpt = match
            add('director-routing', line, '本段可选：' + application, '笔记节选：“' + excerpt + '”。')
    for _, stem, n in _ranked(CRAFT, evidence)[:2]:
        add(stem, n)
    mood_route = _mood_route(scene)
    record = _index_match(scene, styles, mood_route)
    if record:
        video_id, n = record
        # 此处只引用真实抽样观察，并标明出处；不把视频中的物体作为当前剧本的事实。
        add('mood-source-index', n, f'{video_id} 上游抽样')
    if mood_route:
        add('mood-routing', mood_route)
    for _, n in _ranked(NARRATIVE, evidence)[:2]:
        add('story-to-camera', n)
    add(*BASE_EXTRA[stage])

    for stem, n, note, passage in excerpts:
        passage = passage or _line(stem, n, stage)
        entry = f'\n〔{stem}.md:{n}〕{note} {passage}'.replace('〕 ', '〕')
        if len(result) + len(entry) <= MAX_GUIDANCE_CHARS:
            result += entry
    return result
