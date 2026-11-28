// 俯视摆位、连续性接点和剪点的头向使用同一份排演取样。先得到全场眼位，
// 再解每人的骨盆与头肩方向，不依赖播放器上次停在哪一帧。
import {Group,Vector3} from 'three';
import {motion} from './motion.js';
import {perform} from './performance.js';
import {stageActor} from './reaction.js';
import {directedHuman,directedAttention,continuesAttention,resolveGlanceBeat,signedAngle} from './human-facing.js';
import {aimHumanRig} from './human-rig.js';
import {poseAt} from './posebeats.js';
const rad=Math.PI/180;
const mixPair=(pair,t)=>pair?pair[0]+(pair[1]-pair[0])*t:0;
function blockingSamples(p,s,t,readHeads=false){
 const samples=[],eyes=new Map(),bearings=new Map(),heads=new Map();
 if(!s.actions.some(a=>a.directedPerformance))return {bearings,heads};
 for(const a of s.actions){
  const r=p.roles.find(role=>role.id===a.actor);if(!r)continue;
  const src=stageActor(p,s,a,t),plan=motion(src.p,src.shot,src.a);
  const pose=perform(src.a,r,src.shot,src.t,plan),[x,y,z]=pose.pos.position;
  eyes.set(a.actor,[x,y+pose.altitude+r.height*pose.scale*(src.a.action==='坐着'?.79:.86),z]);
  if(directedHuman(src.a,r))samples.push({src,plan,pose,r});
 }
 for(const {src,plan,pose,r} of samples){
  const {a,shot,t}=src;
  const d=directedAttention(a,r,shot,t,pose,plan,eyes.get(a.actor),id=>eyes.get(id),continuesAttention(src.p,shot,a));
  bearings.set(a.actor,d?.yaw??pose.yaw);
  if(!readHeads||a.manualAttention||a.gaze?.length)continue;
  const beat=resolveGlanceBeat(a,shot,t,plan,poseAt(a.poseCues,t*(shot.frames-1)));
  const n={p:new Group(),body:new Group(),head:new Group()};n.p.add(n.body);n.body.add(n.head);
  const u=plan.distance>.005?pose.pos.fraction:t*t*(3-2*t),lean=plan.walkFacing&&!a.manualLean&&!a.lean?.some(v=>Math.abs(v)>=.01)?
     Math.min(11,2.8*pose.pos.speed):mixPair(a.lean??(a.action==='低身'?[12,12]:null),u);
  n.p.rotation.y=rad*pose.yaw;
  n.body.rotation.set(rad*(lean+beat.lean),rad*beat.yaw,-rad*(mixPair(a.bank,u)+beat.bank));
  if(d)aimHumanRig(n,d,beat);
  else{
   const yaw=a.look?a.look[0]+signedAngle(a.look[1]-a.look[0])*pose.head:0;
   n.head.rotation.set(-rad*Math.max(-48,Math.min(65,mixPair(a.lookUp,pose.head)+beat.pitch)),rad*Math.max(-76,Math.min(76,yaw+beat.look)),0);
  }
  const v=n.head.getWorldDirection(new Vector3());
  heads.set(a.actor,{faceYaw:Math.atan2(v.x,v.z)/rad,pitch:Math.atan2(v.y,Math.hypot(v.x,v.z))/rad,shoulder:n.body.rotation.y/rad});
 }
 return {bearings,heads};
}
export const blockingFacing=(p,s,t)=>blockingSamples(p,s,t).bearings;
const exits=new WeakMap();
export function entryAttention(p,s){
 const index=p.shots.indexOf(s),previous=p.shots[index-1];
 if(!previous||previous.scene!==s.scene||s.jumpCut||s.continuityBreak||/次日|翌日|多年后|片刻之后|时间跳切/.test(s.entry||''))return null;
 // 缓存镜尾几何，不缓存当前播放帧；用户改动前镜动作、人物尺寸或节奏后会立即失效。
 const signature=JSON.stringify([previous.frames,previous.source,previous.actions,
  p.roles.map(r=>[r.id,r.name,r.profile,r.height,r.float,r.lift,r.accel,r.walkMps,r.runMps]),s.frames,
  s.actions.map(a=>[a.actor,a.start,a.end,a.holdIn,a.enterMoving])]);
 let cached=exits.get(previous);
 if(cached?.signature!==signature){cached={signature,heads:blockingSamples(p,previous,1,true).heads};exits.set(previous,cached);}
 return cached.heads;
}
