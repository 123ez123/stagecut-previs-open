"""用帧边界核对旧工程、跨镜对白及同轨重叠的达芬奇剪点。"""
import sys
import unittest
from pathlib import Path
from xml.etree import ElementTree as ET

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from voicefiles import dialogue_events, append_tracks


def line(**changes):
    return dict(dict(speaker='甲',text='请等一下',samples=40000,frame=2,clip='fixture'),**changes)


def shot(lines):
    return dict(id='样镜',frames=24,dialogue=lines)


def child(parent,name,value=None):
    node=ET.SubElement(parent,name)
    if value is not None:
        node.text=str(value)
    return node


class DialogueTest(unittest.TestCase):
    def test_old_positions_and_absolute_cross_cut(self):
        p=dict(shots=[shot([line(timelineFrame=19,trimHead=3,trimTail=2)]),shot([line(frame=4)])])
        events=dialogue_events(p)
        self.assertEqual([(e['start'],e['end'],e['head']) for e in events],[(19,34,3),(28,48,0)])

    def test_named_track_with_overlapping_takes(self):
        p=dict(audioMode='dialogue-only',shots=[shot([line(track='棚录',timelineFrame=18)]),shot([line(track='棚录',frame=0)])])
        media=ET.Element('media')
        append_tracks(media,p,Path.cwd(),['a.mov','b.mov'],child,lambda n: None)
        lanes=media.findall('audio/track')
        self.assertEqual([t.findtext('name') for t in lanes],['棚录','棚录'])
        self.assertEqual([(x.findtext('clipitem/start'),x.findtext('clipitem/end')) for x in lanes],[('18','38'),('24','44')])

    def test_ripple_and_crossing_lines_in_xml(self):
        shots=[shot([line(frame=-5 if i==3 else 2,text=f"台词{i+1}",manualFrame=True)]) for i in range(10)]
        shots[7]['dialogue'][0]['timelineFrame']=171
        p=dict(audioMode='dialogue-only',shots=shots)

        def positions():
            media=ET.Element('media')
            append_tracks(media,p,Path.cwd(),['sample.mov']*len(shots),child,lambda n: None)
            return {c.findtext('name'): int(c.findtext('start')) for c in media.findall('audio/track/clipitem')}

        before=positions()
        shots.insert(3,dict(id='3A',frames=48,dialogue=[]))
        for i in range(4,11):
            name=f"甲 · 台词{i}"
            self.assertEqual(positions()[name],before[name]+(0 if i==8 else 48))
        shots.pop(3)
        shots.pop(2)
        self.assertEqual(positions()['甲 · 台词4'],before['甲 · 台词4']-24)
        shots[0]['frames']+=7
        self.assertEqual(positions()['甲 · 台词4'],before['甲 · 台词4']-17)
        self.assertEqual(positions()['甲 · 台词8'],before['甲 · 台词8'])

    def test_negative_start_trimmed_at_sequence_zero(self):
        data=dict(shots=[shot([line(frame=-5,manualFrame=True,trimHead=2)])])
        e=dialogue_events(data)[0]
        self.assertEqual((e['start'],e['head'],e['end']),(0,7,13))
        self.assertEqual(e['line']['frame'],-5)

    def test_trim_is_non_destructive_at_sequence_end(self):
        e=dialogue_events(dict(shots=[shot([line(timelineFrame=18,trimHead=1)])]))[0]
        self.assertEqual((e['full'],e['head'],e['start'],e['end']),(20,1,18,24))

if __name__=='__main__':
    unittest.main()
