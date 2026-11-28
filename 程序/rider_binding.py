"""只在 AI 新排演时，把角色设定明确配对、共用路线的骑手连接到载具。"""
import math
import re


def declares(rule, pattern):
    # 只认同一短句内的正向声明，回忆、假设、否定和解约均不作绑定依据。
    clauses = re.split(r'[。；;，,！？!?\n]', rule or '')
    return any(re.search(pattern, part) and not re.search(r'不|没|未|解除|取消|曾经|原先|假如|如果|禁止|避免', part)
               for part in clauses)


def bind_riders(project):
    roles = project['roles']
    by_id = {r['id']: r for r in roles}
    vehicles = [r for r in roles if r.get('profile') in ('赛车', '汽车')]
    pairs = {}
    for person in roles:
        if person.get('profile') != '人' or person.get('float'):
            continue
        name = re.escape(person['name'])
        partners = []
        for car in vehicles:
            vehicle = re.escape(car['name'])
            rides = declares(person.get('rule'), rf'(?:骑乘|驾驶|骑着|骑上)\s*{vehicle}|(?:与|和){vehicle}共用行车基准点')
            carries = declares(car.get('rule'), rf'(?:与|和){name}配对|由{name}(?:驾驶|骑乘)|{name}的座驾')
            if rides and carries:
                partners.append(car)
        if len(partners) == 1:
            pairs[person['id']] = partners[0]

    for shot in project['shots']:
        if shot.get('repairLocks', {}).get('acting') or shot.get('takeWindows'):
            continue
        actions = {a['actor']: a for a in shot['actions']}
        for rider_id, car in pairs.items():
            if sum(v['id'] == car['id'] for v in pairs.values()) != 1:
                continue
            rider, vehicle_action = actions.get(rider_id), actions.get(car['id'])
            if not rider or not vehicle_action or rider.get('action') != '坐着':
                continue
            # 手工关键帧、上下车过渡、明确取消或已有骑乘绑定时，尊重现有表演。
            protected = ('rideOn','takeKeys','takeWindow','takeTiming','mount','dismount','via','jumpHeight','hipPivot','teleport')
            if any(k in a for a in (rider, vehicle_action) for k in protected):
                continue
            # 只接受每一端同一基准点（1 毫米仅容浮点舍入），不会把路旁乘客吸到经过的车上。
            if any(math.dist(rider[key][:2], vehicle_action[key][:2]) > .001 for key in ('start','end')):
                continue
            levels = rider.get('groundLevels')
            if not levels or len(levels) != 2:
                continue
            road = vehicle_action.get('groundLevels', [0., 0.])
            first, last = (hip - ground for hip, ground in zip(levels, road))
            if first < 0 or first > car['height']*1.5 or abs(first-last) > .001:
                continue
            # 动作表记录的是坐姿模型根节点的米制高度。换成车体局部单位后，在上下坡时只加一次高度。
            rider['rideOn'] = dict(actor=car['id'], offset=[0, first/car['height'], 0],
                                   bankSeat=True, keepFacing=True)
            # 内置车体的上表面是局部 y=1，坐姿髋点在人体高度的 25.5%。仅为贴近该表面的占位组合补接触点。
            # 自带模型、藏在车厢内或另有座高的角色沿用原设定。
            neutral_hip = first + .255 * by_id[rider_id]['height']
            if not car.get('model') and abs(neutral_hip - car['height']) <= .12:
                rider['rideOn']['supportY'] = 1.
    return project
