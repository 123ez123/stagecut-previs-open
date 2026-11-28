"""复测两分钟追逐戏 D011 的 103° 机位，以免长任务在最后合并时才报错。"""
import copy
import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from planner import camera_marks

class DirectorCameraTest(unittest.TestCase):
    def setUp(self):
        mark=dict(eye=dict(x=0,y=1.6,z=3),aim=dict(x=0,y=1,z=0),fov=103)
        self.shot=dict(directorId='D011',startCamera=mark,endCamera=copy.deepcopy(mark))

    def test_wide_lens_records_original(self):
        marks,adjustments=camera_marks(self.shot)
        self.assertEqual([m['fov'] for m in marks],[100,100])
        self.assertEqual([m['requested'] for m in adjustments],[103,103])
        self.assertEqual(self.shot['startCamera']['fov'],103)

    def test_normal_lens_is_unchanged(self):
        for field in ('startCamera','endCamera'):self.shot[field]['fov']=42.5
        marks,adjustments=camera_marks(self.shot)
        self.assertEqual([m['fov'] for m in marks],[42.5,42.5])
        self.assertEqual(adjustments,[])

    def test_invalid_geometry_requests_a_new_take(self):
        for fov in (0,-12,180,math.nan,math.inf):
            self.shot['startCamera']['fov']=fov
            with self.subTest(fov=fov),self.assertRaisesRegex(ValueError,'D011 起幅'):
                camera_marks(self.shot)
        self.shot['startCamera']['fov']=42
        self.shot['endCamera']['aim']=self.shot['endCamera']['eye']
        with self.assertRaisesRegex(ValueError,'D011 落幅'):
            camera_marks(self.shot)
