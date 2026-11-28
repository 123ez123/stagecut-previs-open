import copy
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / '程序'))
from rider_binding import bind_riders


def sample():
    person = dict(id='p', name='禾', height=1.7, profile='人', rule='骑乘时与星舟共用行车基准点。')
    car = dict(id='v', name='星舟', profile='赛车', height=1., rule='与禾配对。')
    rider = dict(actor='p', action='坐着', start=[1, 3, 0], end=[9, 5, 70], groundLevels=[.65, .95])
    vehicle = dict(actor='v', action='跑', start=[1, 3, 0], end=[9, 5, 0], groundLevels=[0, .30])
    return dict(roles=[person, car], shots=[dict(actions=[rider, vehicle])])


class RiderBindingTest(unittest.TestCase):
    def test_seat_height_relative_to_the_road(self):
        p = sample()
        bind_riders(p)
        rider = p['shots'][0]['actions'][0]
        self.assertEqual(rider['rideOn']['offset'], [0, .65, 0])
        self.assertEqual(rider['rideOn']['actor'], 'v')
        self.assertTrue(rider['rideOn']['keepFacing'])
        self.assertEqual(rider['end'][2], 70)
        saved = copy.deepcopy(p)
        bind_riders(p)
        self.assertEqual(saved, p)

    def test_protected_or_not_riding(self):
        for field, value in [('action','走'), ('rideOn',None), ('takeKeys',[[0,1],[1,2]]),
                             ('mount',True), ('dismount',[0,1]), ('end',[9.01,5,70]),
                             ('groundLevels',[.65,.80])]:
            with self.subTest(field=field):
                p = sample()
                p['shots'][0]['actions'][0][field] = value
                saved = copy.deepcopy(p)
                bind_riders(p)
                self.assertEqual(saved, p)

    def test_both_rules_and_one_unambiguous_pair(self):
        for role, rule in [(0,'橙色衣服，站在星舟旁。'), (1,'原先与禾配对。'), (0,'不驾驶星舟。')]:
            with self.subTest(rule=rule):
                p = sample()
                p['roles'][role]['rule'] = rule
                self.assertNotIn('rideOn', bind_riders(p)['shots'][0]['actions'][0])
        p = sample()
        p['roles'].append(dict(p['roles'][0],id='other',name='云'))
        p['roles'][1]['rule'] = '与禾配对。与云配对。'
        self.assertNotIn('rideOn', bind_riders(p)['shots'][0]['actions'][0])

    def test_manual_edit_stays_locked(self):
        p = sample()
        p['shots'][0]['repairLocks'] = {'acting': True}
        original = copy.deepcopy(p)
        self.assertEqual(original, bind_riders(p))
