"""新排演里，用同场的真实推车布景来表现移动道具，避免同时生成推车和占位人偶。"""
import math
import re


def bind_rolling_fixtures(project):
    for scene in project['sets']:
        blocks = scene.get('blocks', [])
        shots = [s for s in project['shots'] if s['scene'] == scene['id']]
        carts = [b for b in blocks if b['kind'] == '手推车']
        roles = [r for r in project['roles'] if re.search(r'(?:推车|箱车|板车|餐车|行李车)$',r['name'])
                 and not r.get('model') and not r.get('float') and not r.get('silhouette')]
        for cart in carts:
            matches = []
            for r in roles:
                first = next((a for s in shots for a in s['actions'] if a['actor']==r['id']), None)
                if not first:
                    continue
                same_name = r['name'] == cart['name']
                # 起位标记、名字和米制起点都须支持这个对应。多人车或多个候选时不猜。
                marker = re.search(r'(推车|箱车|板车|餐车|行李车)(?:的)?(?:起位|起点|初始位置)$',cart['name'])
                if not same_name and not (marker and r['name'].endswith(marker[1])):
                    continue
                x,z,yaw = first['start']
                if math.hypot(x-cart['x'],z-cart['z'])<=.18:
                    matches.append((r,first))
            if len(matches)!=1:
                continue
            r,first=matches[0]
            if any(b.get('motionActor')==r['id'] for b in blocks):
                continue
            x,z,yaw=first['start']; ground=(first.get('groundLevels') or [0,0])[0]
            cart.update(motionActor=r['id'],motionOrigin=[x,ground,z,yaw],motionCarrier=True)
            # “车上的货物”还需要在车面范围内。相邻地面上的独立箱子继续留在场地。
            for b in blocks:
                if b is cart or b.get('supportId') or b.get('motionActor') or b['kind']!='箱子':
                    continue
                if not re.search(r'(?:箱车|推车|板车|餐车|行李车)上的',b['name']):
                    continue
                if math.hypot(b['x']-cart['x'],b['z']-cart['z'])>min(cart['w'],cart['d'])*.45:
                    continue
                if sum(math.hypot(other['x']-b['x'],other['z']-b['z'])<=min(other['w'],other['d'])*.45 for other in carts)!=1:
                    continue
                b.update(supportId=cart['id'],motionActor=r['id'],motionOrigin=list(cart['motionOrigin']))
