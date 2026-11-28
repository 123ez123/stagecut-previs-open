"""引用必须能回到用户原文；模型可引用短句或剧本行号。"""
import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from directing import evidence_text,resolve_source

class ScriptEvidenceTests(unittest.TestCase):
    script='江边，旗落。\n\n蓝车赶上橙车；还差半个车位。'

    def test_line_numbers(self):
        self.assertIn('@2 蓝车',evidence_text(self.script))
        self.assertEqual(resolve_source('@2',self.script,'节拍 3'),self.script.splitlines()[-1])

    def test_punctuation_restored_from_script(self):
        self.assertEqual(resolve_source('蓝车赶上橙车,还差半个车位',self.script,'导演卡'),self.script.splitlines()[-1][:-1])

    def test_reject_wrong_word_or_line(self):
        for value in ('蓝车撞上橙车','@3',''):
            with self.subTest(value=value),self.assertRaisesRegex(ValueError,'布景 2'):
                resolve_source(value,self.script,'布景 2')
