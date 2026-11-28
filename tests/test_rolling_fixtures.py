import sys
import unittest
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'程序'))
from rolling_fixtures import bind_rolling_fixtures


def setup_cart():
    cart=dict(id='cart',kind='手推车',name='行李推车起位',x=1,z=2,w=.85,d=.6)
    cargo=dict(id='load',kind='箱子',name='推车上的邮袋',x=1,z=2)
    neighbor={**cargo,'id':'ground','name':'地上的纸箱'}
    role={'id':'r','name':'运送邮袋的推车'}
    act={'actor':'r','start':[1,2,45],'end':[3,4,45]}
    return {'sets':[{'id':'s','blocks':[cart,cargo,neighbor]}],'roles':[role],'shots':[{'scene':'s','actions':[act]}]}


class RollingFixtures(unittest.TestCase):
    def test_attached_carrier_and_only_its_own_cargo(self):
        p=setup_cart();bind_rolling_fixtures(p)
        cart,cargo,other=p['sets'][0]['blocks']
        self.assertEqual(cart['motionOrigin'],[1,0,2,45])
        self.assertEqual(cargo['supportId'],'cart')
        self.assertNotIn('motionActor',other)

    def test_ambiguous_or_distant_carriers(self):
        p=setup_cart();p['roles'].append({'id':'t','name':'另一辆推车'})
        p['shots'][0]['actions'].append({**p['shots'][0]['actions'][0],'actor':'t'})
        bind_rolling_fixtures(p)
        self.assertNotIn('motionActor',p['sets'][0]['blocks'][0])
        p=setup_cart();p['sets'][0]['blocks'][0]['x']=3
        bind_rolling_fixtures(p)
        self.assertNotIn('motionActor',p['sets'][0]['blocks'][0])
