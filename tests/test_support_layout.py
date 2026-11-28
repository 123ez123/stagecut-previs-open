import copy
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'程序'))
from support_layout import apply_support_layout, mount_door_pull


def deck():
    return {'id':'dock','name':'高台','kind':'平台','x':0,'z':0,'y':0.1,
            'w':4,'h':.5,'d':1,'yaw':90,'scale':1}


def act(id,start,end):
    return {'actor':id,'action':'走','start':[*start,0],'end':[*end,0]}


def run(shots):
    roles={r:{'id':r,'name':r,'height':1.7,'profile':'人'} for r in ('甲','乙')}
    apply_support_layout({'id':'s','blocks':[deck()]},shots,roles)


def shot(src,a,scene='s'):
    return {'source':src,'actions':[a],'scene':scene}


class SupportContact(unittest.TestCase):
    def test_explicit_support_rotation_inheritance_and_bystander(self):
        a=act('甲',(0,1),(0,1))
        b=act('乙',(0,-1),(0,-1))
        first=shot('镜头转向甲站的高台。',a);first['actions'].append(b)
        next_shot=shot('甲回头。',act('甲',(0,1),(0,1)))
        later=shot('下一夜。',act('甲',(0,1),(0,1)))
        run([first,next_shot,shot('另场。',act('乙',(0,0),(0,0)),'other'),later])
        self.assertEqual(a['groundLevels'],[.6,.6])
        self.assertEqual(next_shot['actions'][0]['groundLevels'],[.6,.6])
        self.assertNotIn('groundLevels',b)
        self.assertNotIn('groundLevels',later['actions'][0])

    def test_stop_in_front_and_preserve_across_cut(self):
        a=act('乙',(2,0),(.1,0));next_act=act('乙',(.1,0),(.1,0))
        run([shot('乙走到高台前。',a),shot('众人回头。',next_act)])
        self.assertGreater(a['end'][0],.5+.2*1.7)
        self.assertEqual(next_act['start'],next_act['end'])
        self.assertEqual(next_act['start'],a['end'])
        self.assertNotIn('groundLevels',a)

    def test_distant_named_platform_jump_and_contact_are_not_moved(self):
        for txt,a in [('甲站在高台上。',act('甲',(1.9,0),(1.9,0))),
                      ('甲走到高台前又撞上台面。',act('甲',(2,0),(.1,0))),
                      ('甲走到高台前。',{**act('甲',(2,0),(.1,0)),'jumpHeight':.8}),
                      ('甲站在高台前。',act('甲',(0,1),(0,1)))]:
            old=copy.deepcopy(a)
            run([shot(txt,a)])
            self.assertEqual(a,old)

    def test_door_pull_default_dimensions_and_ambiguous_doors(self):
        door={'id':'d','kind':'门','x':0,'z':0,'yaw':90,'w':1,'h':2.1,'d':.1}
        handle={'kind':'其他','name':'防火门推杆','x':-.1,'z':.1,'y':0,'w':.6,'h':.6,'d':.6}
        mounted=copy.deepcopy(handle);mount_door_pull(mounted,[door],default_size=True)
        self.assertLess(mounted['d'],.06)
        self.assertGreater(mounted['y'],.9);self.assertLess(mounted['x'],0)
        sized=copy.deepcopy(handle);sized.update(w=.85,h=.05,d=.07)
        mount_door_pull(sized,[door],default_size=False);self.assertEqual((sized['w'],sized['h'],sized['d']),(.85,.05,.07))
        original=copy.deepcopy(handle);mount_door_pull(handle,[door,door],default_size=True)
        self.assertEqual(handle,original)

    def test_spatial_brief_uses_rotated_corners_and_scopes_to_batch(self):
        from support_layout import platform_brief
        fixture=dict(kind='平台',name='登台',scene='棚',sizeMeters=[4,.8,2],x=0,z=0,yaw=90)
        brief=platform_brief([fixture],{'棚'},{})
        self.assertIn('"顶部Y米": 0.8',brief)
        self.assertIn('[-1.0, 2.0]',brief)
        self.assertEqual(platform_brief([fixture],{'街'},{ }),'')

    def test_small_drop_needs_supported_entry_without_an_invented_large_jump(self):
        src=shot('甲站在高台上。',act('甲',(0,0),(0,0)))
        exit_shot=shot('甲走向车站。',act('甲',(0,0),(3,0)))
        run([src,exit_shot])
        self.assertEqual(exit_shot['actions'][0]['walkOffSupport'],'dock')
        self.assertEqual(exit_shot['actions'][0]['groundLevels'],[.6,0])
