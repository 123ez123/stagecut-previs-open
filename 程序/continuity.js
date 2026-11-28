import {blockingFacing} from './blocking-facing.js';
import {directedHuman} from './human-facing.js';
import {reverseTravel} from './cut_axis.js';
import {motion} from './motion.js';
import {isSignalTransfer} from './signal-transfer.js';
function moving(a){return Math.hypot(a.end[0]-a.start[0],a.end[1]-a.start[1])>.015;}
function completeSceneCast(p,shots){
 let changes=0;
 for(const role of p.roles){
  let last=null;
  for(let i=0;i<shots.length;){
   const sh=shots[i],has=sh.actions.find(a=>a.actor===role.id);
   if(has){last={s:sh,a:has};i++;continue;}
   let end=i+1;while(end<shots.length&&!shots[end].actions.some(a=>a.actor===role.id))end++;
   if(!last){i=end;continue;}
   const retreat=new RegExp(role.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'.{0,8}(?:退场|离开现场|离开房间|走出房间|跑出房间|消失不见)');
   if(retreat.test(last.s.source+' '+last.s.exit)||sh.jumpCut||/次日|翌日|多年后/.test(sh.entry)){last=null;i=end;continue;}
   const next=end<shots.length?shots[end].actions.find(a=>a.actor===role.id):null;
   const a=last.a,from=a.end,to=next?.start||from;
   const duration=shots.slice(i,end).reduce((v,s)=>v+s.frames,0),distance=Math.hypot(to[0]-from[0],to[1]-from[1]);
   let clock=0;
   function mark(t){return [from[0]+(to[0]-from[0])*t,from[1]+(to[1]-from[1])*t,from[2]+(((to[2]-from[2]+540)%360)-180)*t];}
   for(let j=i;j<end;j++){
    const s=shots[j],start=clock/duration;clock+=s.frames;
    if(s.repairLocks?.acting||s.absentActors?.includes(role.id))continue;
    const act={actor:role.id,action:distance>.02?(distance/(duration/24)>2?'跑':'走'):(a.action==='坐着'?'坐着':'停留'),start:mark(start),end:mark(clock/duration),speed:1,continuityExtra:true};
    // 同场补回背景演员也继承新排演约束。只有两端都明确为同一种倒走/横移才沿用这一例外。
    if(directedHuman(a,role)){
     act.directedPerformance=true;
     act.locomotionIntent=next&&a.locomotionIntent===next.locomotionIntent?a.locomotionIntent||'forward':'forward';
     const cue=a.attention?.at(-1);
     if(!a.manualAttention&&cue&&(!cue.target||s.actions.some(other=>other.actor===cue.target))){
      act.attention=[{...cue,at:0}];
     }
    }
    for(const k of ['scaleKeys','groundLevels','look','lookUp','lean','bank','liftKeys'])if(a[k])act[k]=[a[k][1],a[k][1]];
    s.actions.push(act);changes++;
   }
   i=end;
  }
 }
 return changes;
}
function resolveSurfaces(p,shots){
 const scene=p.sets.find(s=>s.id===shots[0].scene);let changes=0;
 const remove=new Set();
 for(const s of shots){
  if(s.repairLocks?.acting||!s.prop)continue;
  for(const e of s.events||[]){
   if(!['取物','滑动','放下'].includes(e.kind)||e.target!==s.prop.name)continue;
   const candidates=(scene.blocks||[]).filter(b=>['桌子','浴缸','置物架','抽屉柜','平台','手推车'].includes(b.kind));
   const text=s.source+' '+s.entry+' '+s.exit,mentioned=candidates.filter(b=>text.includes(b.name.split(/[（(]/)[0]));
   const match=mentioned.length===1?mentioned[0]:candidates.length===1?candidates[0]:null;
   if(match){remove.add(e.target);e.target=match.name;changes++;}
  }
 }
 // 移动的手持物已经有真实小尺寸几何。剔除误重复建在相同位置的无名方块。
 if(remove.size)scene.blocks=scene.blocks.filter(b=>b.kind!=='其他'||!remove.has(b.name)||p.shots.some(s=>s.scene===scene.id&&(s.events||[]).some(e=>e.target===b.name)));
 return changes;
}
// 只在同一场、连续时间内衔接。明确跳时或导演标为跳切的镜头，保留原调度。
export function bridgeCuts(p,onlyScene){
 let changes=0;
 // 镜头只换取景。上镜已经站在门边的人，即使暂时不在画面中，仍然留在同一布景。
 for(let start=0;start<p.shots.length;){
  let end=start+1;while(end<p.shots.length&&p.shots[end].scene===p.shots[start].scene&&!p.shots[end].jumpCut&&!/次日|翌日|多年后/.test(p.shots[end].entry))end++;
  if(!onlyScene||p.shots[start].scene===onlyScene){const group=p.shots.slice(start,end);changes+=resolveSurfaces(p,group)+completeSceneCast(p,group);}
  start=end;
 }
 for(let i=1;i<p.shots.length;i++){
  const s=p.shots[i],prev=p.shots[i-1];if(s.scene!==prev.scene||(onlyScene&&s.scene!==onlyScene)||s.jumpCut||/次日|翌日|多年后|片刻之后|转眼已|时间跳切/.test(s.entry+' '+s.source))continue;
  const previousFacing=blockingFacing(p,prev,1);
  for(const a of s.repairLocks?.acting?[]:s.actions){
   const b=prev.actions.find(v=>v.actor===a.actor);if(!b)continue;
   const dx=b.end[0]-a.start[0],dz=b.end[1]-a.start[1],stand=!moving(a),role=p.roles.find(r=>r.id===a.actor);
   // 前镜沿弯路/转身后，真实出镜方向可能与导演稿里的终点角度不同。接实际姿态，
   // 这样切到静止反应镜时不会倒回旧朝向；后镜手调的身体方向仍以用户摆位为准。
   const carryYaw=a.manualBodyFacing?a.start[2]:a.directedPerformance?(previousFacing.get(a.actor)??b.end[2]):b.end[2];
   if(Math.hypot(dx,dz)>.001||Math.abs(((a.start[2]-carryYaw+540)%360)-180)>.001){
    if(stand){a.end[0]+=dx;a.end[1]+=dz;if(a.start[2]===a.end[2])a.end[2]=carryYaw;}
    a.start=[b.end[0],b.end[1],carryYaw];changes++;
   }
   for(const [k,base] of [['scaleKeys',1],['groundLevels',0],['look',0],['lookUp',0],['lean',0],['bank',0],['liftKeys',0]]){
    const prevEnd=b[k]?.[1]??base,start=a[k]?.[0]??base;
    if(prevEnd===start)continue;const end=a[k]?.[1]??prevEnd;a[k]=[prevEnd,end];changes++;
   }
   if(moving(a)&&moving(b)){
    const m=motion(p,s,a);if(m.entry>0&&(role.float||['跑','走','跳越'].includes(a.action))){
     // 运动中切镜时继续移动。只解除没有停顿动机的自动机位缓停。
     if(prev.trackingId===a.actor&&prev.camHoldOut&&!prev.lockCameraHold&&!prev.repairLocks?.camera){prev.camHoldOut=0;changes++;}
     if(s.trackingId===a.actor&&s.camHoldIn&&!s.lockCameraHold&&!s.repairLocks?.camera){s.camHoldIn=0;changes++;}
    }
   }
  }
  const flipped=!s.directorCamera&&!s.repairLocks?.camera&&reverseTravel(prev,s);
  if(flipped&&!s.lockCameraAxis){
   // 把偏离的一侧机位反射到行进轴的同侧，同时保留景别、距离、俯仰和注视点。
   const x=flipped.end[0]-flipped.start[0],z=flipped.end[1]-flipped.start[1],len=Math.hypot(x,z),nx=-z/len,nz=x/len;
   for(let j=0;j<2;j++){const point=j?flipped.end:flipped.start,e=s.cameras[j].eye,dist=(e[0]-point[0])*nx+(e[2]-point[1])*nz;e[0]-=2*dist*nx;e[2]-=2*dist*nz;}changes++;
  }
  const held=prev.prop;
  if(s.repairLocks?.acting||!held||held.offscreen||s.prop?.offscreen||isSignalTransfer(p,prev)||isSignalTransfer(p,s))continue;
  const key=o=>o?.id||o?.name;
  if(s.prop&&key(s.prop)!==key(held))continue;
  const release=(prev.events||[]).find(e=>['放下','滑动'].includes(e.kind));
  const rest=held.restOn||release?.target,owner=held.toActor;
  if(!s.actions.some(a=>a.actor===owner)&&!s.prop)continue;
  if(!s.prop){s.prop={...held,fromActor:owner,toActor:owner,at:.5};changes++;}
  const pickup=(s.events||[]).some(e=>e.kind==='取物');
  if(!rest&&!pickup&&s.prop.fromActor!==owner&&s.actions.some(a=>a.actor===owner)){
   // 起始持有人继承上镜；这一镜有可见交接时保留终点持有人。
   s.prop.fromActor=owner;changes++;
  }
  if(rest){
   // 桌上的物件在剪点不属于某只手。下镜从同一桌面坐标继续，直到拍到取走。
   const contact=(s.events||[]).find(e=>['取物','滑动','放下'].includes(e.kind));
   const point=held.restPoint||held.slideEnd||held.surfacePoint||[0,0];
   if(release&&!held.restOn&&!prev.repairLocks?.acting){
    const attr=release.kind==='滑动'?'slideEnd':'surfacePoint';
    if(!held[attr]){held[attr]=[...point];changes++;}
   }
   if(!contact){
    if(s.prop.restOn!==rest||JSON.stringify(s.prop.restPoint)!==JSON.stringify(point)){
     Object.assign(s.prop,{restOn:rest,restPoint:[...point]});changes++;
    }
   }else if(contact.target===rest){
    const attr=contact.kind==='滑动'?'slideStart':'surfacePoint';
    if(JSON.stringify(s.prop[attr])!==JSON.stringify(point)){s.prop[attr]=[...point];changes++;}
    if(s.prop.restOn){delete s.prop.restOn;delete s.prop.restPoint;changes++;}
    if(contact.kind==='滑动'&&!s.prop.slideEnd){s.prop.slideEnd=[Math.max(-.35,Math.min(.35,point[0]+.19)),point[1]];changes++;}
   }
  }
 }
 return changes;
}
