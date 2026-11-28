"""摄影笔记按场次取材，能查回原文；索引和许可证在离线安装中完整保留。"""
import hashlib
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from cinema_library import cinema_guidance, MAX_GUIDANCE_CHARS, SOURCE_DIR, STAGES


class CinemaLibraryTests(unittest.TestCase):
    def test_exact_upstream_notes_and_license(self):
        docs = sorted(SOURCE_DIR.glob('*.md'))
        self.assertEqual(len(docs), 13)
        digest = hashlib.sha256()
        for path in [SOURCE_DIR / 'LICENSE', *docs]:
            source_name = path.name if path.name == 'LICENSE' else 'references/' + path.name
            digest.update(source_name.encode() + b'\0')
            digest.update(path.read_bytes().replace(b'\r\n', b'\n'))
        # 取自固定提交的 git 对象。兼容 Windows 检出时的换行转换。
        self.assertEqual(digest.hexdigest(), 'c0e7ea5870812de41674f8fa5d37eecf35f7ee032e2039363cdb9696810a00e4')
        self.assertIn('afbd5aad4bdf561af6164f3b3e94ac959463d73d',
                      (SOURCE_DIR / 'SOURCE.txt').read_text(encoding='utf-8'))

    def test_subjects_are_grounded_in_source(self):
        cases = [
            ('两辆赛车冲刺，蓝车从内线超车。', '起势、接触、结果清楚'),
            ('喜剧。阿英认错人，跑去搭话。', '铺垫和笑点顺序成立'),
            ('简短维修教学：插好接口，确认指示灯亮。', '部件关系'),
            ('一艘飞船从巨物下缓缓穿过。', '尺度锚点'),
            ('女儿重返旧地，停在教室门口。', 'last-letter-encounter.md'),
            ('镜头从招牌转场到站台时钟。', 'film-aesthetics-series.md'),
            ('她把接力棒递给队友。', 'motivated-camera.md'),
            ('窄走廊里有一排座位。', 'composition-elements.md'),
            ('她在狭小屋内站定。', 'composition-hierarchy.md'),
            ('摄影机横移，露出门后人影。', '17:43 跟拍'),
            ('两线平行行动，最后汇合。', '各线汇合事件'),
            ('灰外套两人重逢，分别留在两侧。', '识别谁先看见'),
        ]
        for script, expected in cases:
            with self.subTest(script=script):
                text = cinema_guidance('cards', script)
                self.assertIn(expected, text)
                self.assertNotIn('fanhua-', text)

    def test_literal_weather_and_actual_encounter_only(self):
        excluded = [
            '他风头正盛，拿出新风格。', '没有风吹来。', '他的发言像一阵风。',
            '她像风一样跑过去。', '她说“我心里正在下雨”。', '她望着晴空，心中下雨。',
            '他以为起风了。', '他们差点重逢。', '回忆中她挥手，窗外正下雨。',
            '小李：明天一定下雨。', '两人终究没能重逢。', '他们盼望重逢。',
            '她回忆儿时窗帘被风吹起；当下房间门窗紧闭。', '如果再次相见就好了。',
        ]
        for script in excluded:
            with self.subTest(script=script):
                self.assertNotIn('mood-source-index', cinema_guidance('cards', script))
        text = cinema_guidance('cards', '没有重逢，但阵风掀起窗帘。')
        self.assertIn('BV1BC4y1r7dF', text)
        self.assertNotIn('BV1YMmmBuEeB', text)
        self.assertIn('失败示例', text)
        waiting = cinema_guidance('cards', '没下雨，她在门口等待。')
        self.assertNotIn('BV1zm411o7o2', waiting)
        self.assertIn('等待目标', waiting)
        self.assertIn('BV1zm411o7o2', cinema_guidance('cards', '第1场：屋外正在下雨。'))

    def test_only_explicit_style_routes_to_fanhua_or_director(self):
        self.assertNotIn('fanhua-', cinema_guidance('cards', '路边繁花盛开。她说“喜欢王家卫”。'))
        self.assertNotIn('fanhua-', cinema_guidance('cards', '她说“摄影风格：繁花”。'))
        self.assertNotIn('fanhua-', cinema_guidance('cards', '屋内安静。', '庭院繁花盛开，门窗完好。'))
        self.assertNotIn('fanhua-', cinema_guidance('cards', '她站定。', '不参考《繁花》，全程固定。'))
        text = cinema_guidance('cards', '摄影风格：《繁花》\n他推开门。')
        self.assertIn('fanhua-case.md', text)
        self.assertIn('fanhua-dongkente.md', text)
        self.assertNotIn('fanhua-', cinema_guidance('cards', '摄影风格：《繁花》', '摄影风格：纪实'))
        self.assertIn('图画书式秩序', cinema_guidance('direction', '', {'style': '韦斯·安德森'}))
        self.assertNotIn('director-routing', cinema_guidance('direction', '飞船穿过星门。'))

    def test_unnamed_director_routes_require_linked_actions_in_one_scene(self):
        cases = [
            ('值班室。手掌盖住签名栏。她移开手，他才看清那行字。', 36, '解除遮挡'),
            ('三人围坐，儿子看向父亲，母亲递过杯子。', 54, '交接'),
            ('两辆车开始追逐，绕过弯道后红车超车。', 25, '逐节点'),
            ('两线平行行动，在同一时刻汇合。', 58, '汇合事件'),
        ]
        for script, line, expected in cases:
            for stage in STAGES:
                with self.subTest(script=script, stage=stage):
                    text = cinema_guidance(stage, script)
                    self.assertIn(f'director-routing.md:{line}〕', text)
                    self.assertIn(expected, text)
                    self.assertEqual(text.count('director-routing.md'), 1)
                    excerpt = re.search(r'笔记节选：“(.+?)”', text)[1]
                    source = (SOURCE_DIR / 'director-routing.md').read_text(encoding='utf-8').splitlines()
                    self.assertIn(excerpt, source[line - 1])
        for script in ('她盖住签名栏。', '她没有盖住签名栏，慢慢移开手。',
                       '场1｜客厅｜日\n他盖住表格。\n场2｜车库｜夜\n灯光移开。',
                       '她说“手盖住签名栏再移开”。', '一部科幻追逐片。'):
            self.assertNotIn('director-routing.md', cinema_guidance('cards', script))

    def test_timecode_index_including_last_record(self):
        rows = (SOURCE_DIR / 'mood-source-index.md').read_text(encoding='utf-8').splitlines()
        ids = [re.search(r'`(BV\w+)`', line)[1] for line in rows if line.startswith('- 来源：')]
        self.assertEqual(len(ids), 124)
        for n, expected in enumerate(ids, 1):
            with self.subTest(number=n):
                text = cinema_guidance('cards', '', f'查索引{n}')
                self.assertIn(expected, text)
                self.assertRegex(text, r'画面观察：.*\d+s')
        by_id = cinema_guidance('cards', '', '请参考 ' + ids[-1])
        self.assertIn(ids[-1], by_id)

    def test_stage_budget_and_traceable_lines(self):
        script = '成排的窗框。她重访旧地，与亲友重逢，在雨中递给对方礼物。' * 200
        for stage, (_, source, n) in STAGES.items():
            with self.subTest(stage=stage):
                text = cinema_guidance(stage, script, '繁花；韦斯·安德森；竖屏')
                self.assertIn(f'{source}.md:{n}〕', text)
                self.assertLessEqual(len(text), MAX_GUIDANCE_CHARS)
                for name, lineno in re.findall(r'〔([\w-]+\.md):(\d+)〕', text):
                    lines = (SOURCE_DIR / name).read_text(encoding='utf-8').splitlines()
                    self.assertTrue(lines[int(lineno) - 1].strip())
        review = cinema_guidance('review', '赛车超车。')
        self.assertIn('检查：起势、接触、结果清楚', review)
        self.assertNotIn('构图候选：', review)
