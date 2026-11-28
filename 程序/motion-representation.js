// 只提示本场已经作为实体出现、导演又明确安排了位移的道具。
// 水流、星光、路人或一句形容词不能据此变成虚构实体；视轴也不能替代道具的世界坐标。
export function missingPropMotions(project, shot){
 const motions=shot?.directorCard?.previs?.motions||[];
 if(!motions.length)return [];
 const clean=name=>typeof name==='string'?name.trim():'';
 const names=new Set(motions.filter(m=>m.distanceM>0&&m.durationSeconds>0&&m.mode!=='静止').map(m=>clean(m.object)));
 const known=new Set((project.shots||[]).filter(s=>s.scene===shot.scene&&s.prop).map(s=>clean(s.prop.name)));
 const scene=project.sets?.find(s=>s.id===shot.scene);
 const placed=new Set([...(scene?.blocks||[]),...(scene?.assets||[])].map(p=>clean(p.name).split(/[（(]/)[0].trim()));
 const actorIds=new Set((shot.actions||[]).map(a=>a.actor));
 for(const actor of project.roles||[])if(actorIds.has(actor.id))placed.add(clean(actor.name));
 // 当前镜已选择这个道具（包括有意设为画外）时，改由实际运动采样检查速度与距离。
 if(shot.prop)placed.add(clean(shot.prop.name));
 return [...names].filter(name=>name&&known.has(name)&&!placed.has(name))
  .map(name=>name+'有调度安排，本镜缺少可播放的道具轨迹。');
}
