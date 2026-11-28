"""拆镜时的可核实约定；导演的估算和拍完的测量分别保存。"""
from math import isfinite

DIMENSIONS = {
    'physics':'物理速度','camera':'拍摄','blocking':'调度',
    'occlusion':'遮挡','rhythm':'节奏','pose':'朝向姿态',
}
DIRECTION = (
    '米、秒、度用于同一场景。运动表列出本镜内每个独立移动的角色、动物、车辆、道具或布景，'
    '列独立平移的实物，例如递出的信封、掉落的钥匙、滚动的球；写实体的准确名称。头部转向、屈指和视线写在 pose 的角度与反应帧里，不能将它们当作在地上行进的独立物体。完全静止可留空；object 用场内实物名，模式区分静止/现实/特殊。'
    '无线通信或灯光传讯写发讯及确认的帧和视点；传播距离不作为实物路程。真的递交存储卡、信封时，记录实物及接手。'
    '给出本镜预计的运动开始秒、运动持续秒与路径米数。匀速仅用于估算均速；按体型、动因、加速和制动安排时间。'
    '缺少速度依据时，把估算与应当核对的条件写在 physics，不能借填满片长让运动匀速拖慢。'
    '特殊运动或时间处理仅限剧本或本项目设定明确规定的对象和动作，逐字引用依据；相邻的普通动作仍按现实运动。'
    '各写一条能在白模画面检验的内容：physics 距离用时和参照，camera 观察者、景别与主体在画面中的位置，'
    'blocking 起点、路线和接点，occlusion 谁遮谁、何时显露，rhythm 刺激、反应、信息变化及有意停顿，'
    'pose 身体朝向、头部视线、重心和倾向。没有遮挡或角色保持静止，也记录应看到的状态。'
)

def plan_schema(obj,seq,enum,S,N):
    item=obj(dict(object=S,mode=enum(['现实','静止','特殊']),startSeconds=N,durationSeconds=N,distanceM=N,exceptionQuote=S))
    return obj(dict(checks=obj({key:S for key in DIMENSIONS}),motions=seq(item)))

def validate_plan(plan,seconds,script,settings=''):
    if not isinstance(plan,dict) or not isinstance(plan.get('motions'),list):
        raise ValueError('缺少分镜的运动调度表')
    checks=plan.get('checks',{})
    if not isinstance(checks,dict) or any(not isinstance(checks.get(k),str) or not checks[k].strip() for k in DIMENSIONS):
        raise ValueError('物理、拍摄、调度、遮挡、节奏、朝向姿态须逐项写出可见的检查点')
    for row in plan['motions']:
        if not isinstance(row,dict) or not isinstance(row.get('object'),str) or not row['object'].strip():
            raise ValueError('运动表缺少对象')
        start,span,dist=[row.get(k) for k in ('startSeconds','durationSeconds','distanceM')]
        if any(type(x) not in (int,float) or not isfinite(x) or x<0 for x in (start,span,dist)):
            raise ValueError('运动的米数和秒数需为非负有限值')
        if start+span>seconds+1/24+.000001:
            raise ValueError('运动时段超过本镜时长；须调整距离、时长或剪点')
        mode=row.get('mode');quote=row.get('exceptionQuote','')
        if mode not in ('静止','现实','特殊') or mode=='静止' and dist!=0 or mode=='现实' and dist>0 and span==0:
            raise ValueError('运动模式、距离与用时不相符')
        if mode=='特殊':
            norm=lambda v:''.join(str(v).split())
            if not isinstance(quote,str) or not norm(quote) or all(norm(quote) not in norm(text) for text in (script,settings)):
                raise ValueError('特殊运动须引用剧本或项目设定的原句')
    return plan
