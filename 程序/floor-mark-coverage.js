// 同侧宽景里，停车线等地面参照需要从演员、车辆之间看得见。只给新生成的固定全景试机。
import {Vector3,Raycaster} from 'three';

export function floorReference(p,s){
 if(!['全景','远景'].includes(s.scale)||!s.directorCard||!s.viewSubject)return null;
 const blocks=p.sets.find(set=>set.id===s.scene)?.blocks||[];
 const lines=blocks.filter(b=>b.kind==='标线'&&(s.viewSubject.includes(b.name)||
  ['黄线','停车线','起跑线','终点线','白线'].some(word=>s.viewSubject.includes(word)&&b.name.includes(word))));
 return lines.length===1?lines[0]:null;
}
export function readFloorMark(stage,mark){
 const node=stage.set.children.find(n=>n.userData.fixture===mark.id);
 if(!node?.visible)return 0;
 const obstacles=[...stage.set.children.filter(n=>n!==node),...Object.values(stage.cast).filter(r=>r.p.visible).map(r=>r.p)];
 const count=9;let visible=0;
 for(let i=0;i<count;i++){
  // 从真实漆线上沿长边取点，窄线在屏幕包围矩形内占的面积可能很小。
  const u=(i+.5)/count-.5;
  const point=node.localToWorld(new Vector3(mark.w>=mark.d?mark.w*u:0,mark.h+.002,mark.w<mark.d?mark.d*u:0));
  const projected=point.clone().project(stage.cam);
  if(Math.abs(projected.x)>.96||Math.abs(projected.y)>.96||Math.abs(projected.z)>1)continue;
  const ray=point.clone().sub(stage.cam.position),hits=new Raycaster(stage.cam.position,ray.clone().normalize(),.02,ray.length()-.004).intersectObjects(obstacles,true);
  const blocked=hits.some(hit=>{for(let n=hit.object;n;n=n.parent)if(!n.visible)return false;return true;});
  if(!blocked)visible++;
 }
 return visible/count;
}
export function fitFreshFloorMark(p,s,stage){
 const mark=floorReference(p,s);
 if(!mark||!s.directorCamera||s.move!=='固定'||s.viewRig||s.trackingId||s.lookLock||s.cameraPath||s.trackFixture||
    s.repairLocks?.camera||s.fixtureFocus||s.fixtureKeys?.[mark.id])return false;
 const original=s.cameras;
 if(JSON.stringify(original[0])!==JSON.stringify(original[1]))return false;
 const times=[0,.25,.5,.75,1];
 const required=new Set([s.focus,...(s.requiredOnScreen||[]),...s.actions.map(a=>a.actor).filter(id=>{
  const r=p.roles.find(r=>r.id===id);return r&&s.viewSubject.includes(r.name);
 })]);
 const measure=()=>times.map(t=>{
  stage.at(p,s,t,false);
  const clear=readFloorMark(stage,mark);
  const actors=[...required].filter(id=>stage.cast[id]?.p.visible&&stage.project(id,.72).visible&&!stage.occluded(id));
  return {clear,actors};
 });
 const baseline=measure();
 if(baseline.every(r=>r.clear>=.55))return false;
 const [ex,ey,ez]=original[0].eye,[ax,ay,az]=original[0].aim;
 const dx=ex-ax,dz=ez-az,len=Math.hypot(dx,dz);
 if(len<.3)return false;
 const candidates=[0,.45,.95,1.6,2.4,3].flatMap(h=>[0,.45,-.45,.90,-.90,1.5,-1.5].map(x=>[h,x]));
 candidates.sort((a,b)=>Math.hypot(...a)-Math.hypot(...b));
 for(const [lift,offset] of candidates){
  // 不跨到另一侧，不改变镜头焦距。机位只在最初的观察侧小范围抬高或侧移。
  const eye=[ex+offset*dz/len,ey+lift,ez-offset*dx/len];
  if(Math.atan2(eye[1]-ay,Math.hypot(eye[0]-ax,eye[2]-az))>Math.PI*.24)continue;
  s.cameras=original.map(c=>({...c,eye:[...eye]}));
  const result=measure();
  // 地上有人或车经过时，允许局部被遮；只有原来能读出的演员全保住，并能连续看清标线才采用。
  const improve=result.every((r,i)=>r.clear+.001>=baseline[i].clear&&baseline[i].actors.every(id=>r.actors.includes(id)));
  const worst=Math.min(...result.map(r=>r.clear)),oldWorst=Math.min(...baseline.map(r=>r.clear));
  if(improve&&worst>=.44&&worst>=oldWorst+.10)return true;
 }
 s.cameras=original;return false;
}
