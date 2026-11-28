// 在同一次舞台采样中读实际脸片的世界朝向。角色的头会继承躯干的旋转，
// 单看工程里保存的“转头角度”，会漏掉身体转错方向或仰望变低头的情况。
import {Vector3,Quaternion} from 'three';
import {directedHuman} from './human-facing.js';
const deg=180/Math.PI;
const separation=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)))*deg;
export function attentionChecks(p,shot){
 const fps=p.fps;
 const byFrame=new Map(),last=shot.frames-1;
 function schedule(check,frames){
  for(const f of frames){
   if(!byFrame.has(f))byFrame.set(f,[]);
   byFrame.get(f).push(check);
  }
 }
 for(const a of shot.actions){
  const r=p.roles.find(r=>r.id===a.actor);
  if(!r||!directedHuman(a,r)||a.manualAttention||a.gaze?.length)continue;
  const cues=a.attention||[];
  for(let i=0;i<cues.length;i++){
   const cue=cues[i];
   // 首条自动视线接管手动起势的那一帧，前后各取一帧对照，检出突然弹回再转头。
   const onset=Math.ceil(last*cue.at);
   if(i===0&&onset>=2&&onset<last){
    schedule({actor:a.actor,cue,first:onset,transition:true,readings:[]},[onset-2,onset-1,onset,onset+1]);
   }
   const checkFront=cue.release&&['跑','走'].includes(a.action)&&!a.manualBodyFacing&&!['backward','sideways'].includes(a.locomotionIntent);
   if(!checkFront&&!cue.target&&!Number.isFinite(cue.pitch))continue;
   const first=Math.round(last*cue.at),end=i+1<cues.length?Math.ceil(last*cues[i+1].at)-1:last;
   // 给转身让出时间，只在有足够停留的段落核对。擦过某人的一眼无需强行停住。
   const settled=first+Math.ceil(.72*fps);
   if(end-settled<Math.ceil(fps*.12))continue;
   const check={actor:a.actor,cue,first,end,readings:[]};
   schedule(check,[settled,end]);
  }
 }
 return byFrame;
}
export function readAttention(stage,checks){
 for(const item of checks||[]){
  const {actor,cue}=item,n=stage.cast[actor],other=stage.cast[cue.target];
  if(!n?.p.visible||!n.head)continue;
  const face=new Vector3(0,0,1).applyQuaternion(n.head.getWorldQuaternion(new Quaternion()));
  if(item.transition){item.readings.push(face);continue;}
  let miss=false;
  if(cue.target){
   if(!other?.p.visible||!other.head)continue;
   const aim=other.head.getWorldPosition(new Vector3()).sub(n.head.getWorldPosition(new Vector3()));
   if(Math.hypot(aim.x,aim.z)<.15)continue;
   const targetYaw=Math.atan2(aim.x,aim.z),actualYaw=Math.atan2(face.x,face.z);
   const fromFeet=separation(targetYaw,n.p.rotation.y),fromFace=separation(targetYaw,actualYaw);
   // 身后目标允许越肩一瞥；只检出脸几乎没朝目标转，避免要求颈部转到背后。
   miss=fromFace>40&&(fromFeet<95||fromFeet-fromFace<32);
  }
  if(Number.isFinite(cue.pitch)&&Math.abs(cue.pitch)>=18){
   const tilt=Math.asin(Math.min(1,Math.max(-1,face.y)))*deg;
   miss=miss||Math.sign(cue.pitch)*tilt<Math.min(15,Math.abs(cue.pitch)*.4);
  }
  item.readings.push({miss,x:n.p.position.x,z:n.p.position.z,yaw:Math.atan2(face.x,face.z)});
 }
}
export function attentionIssues(p,shot,byFrame){
 const result=[],reported=new Set();
 for(const item of new Set([...byFrame.values()].flat())){
  const name=id=>p.roles.find(r=>r.id===id)?.name||id;
  if(item.transition){
   if(item.readings.length!==4)continue;
   const [a,b,c,d]=item.readings,jump=b.angleTo(c)*deg,nearby=Math.max(a.angleTo(b),c.angleTo(d))*deg;
   if(jump>20&&jump>nearby*2.5)result.push({id:shot.id,level:'姿态',severity:'check',code:'attention-snap',actor:item.actor,frame:item.first,
    msg:name(item.actor)+' 在第 '+(item.first+1)+' 帧切换注视时，脸部单帧转了 '+Math.round(jump)+'°，相邻两步最多 '+Math.round(nearby)+'°。可在此处逐帧检查是否突然回正。'});
   continue;
  }
  if(item.readings.length!==2||reported.has(item.actor))continue;
  let missed=item.readings.every(r=>r.miss);
  if(item.cue.release){
   const [a,b]=item.readings,dx=b.x-a.x,dz=b.z-a.z,yaw=Math.atan2(dx,dz);
   // 松开回望后若已站稳，不能再用旧的跑动方向判错。
   missed=Math.hypot(dx,dz)>.35&&item.readings.every(r=>separation(yaw,r.yaw)>55);
  }
  if(!missed)continue;
  const target=item.cue.release?'前进方向':item.cue.target?name(item.cue.target):item.cue.pitch>0?'高处':'低处';
  result.push({id:shot.id,level:'视线',severity:'check',code:'attention-miss',actor:item.actor,frame:item.first,
   msg:name(item.actor)+' 在第 '+(item.first+1)+'–'+(item.end+1)+' 帧应看向'+target+'。转头时间过后，两次取样的脸部朝向仍偏离，请回放这一拍。'});
  reported.add(item.actor);
 }
 return result;
}

export function cutFaces(stage,shot){
 const out=new Map();
 for(const a of shot.actions){
  const n=stage.cast?.[a.actor];
  if(!a.directedPerformance||a.manualAttention||a.takeKeys?.length||a.teleport||
     !n?.p.visible||!n.head||!stage.project(a.actor,.86).visible)continue;
  out.set(a.actor,{face:n.head.getWorldDirection(new Vector3()),position:n.p.position.clone()});
 }
 return out;
}
export function cutFaceIssues(p,prev,shot,end,start){
 if(!prev||prev.scene!==shot.scene||shot.jumpCut||shot.continuityBreak||
    /次日|片刻之后|时间跳切|蒙太奇/.test(shot.entry||''))return [];
 const out=[];
 for(const [actor,b] of start||[]){
  const a=end?.get(actor);if(!a||a.position.distanceTo(b.position)>.25)continue;
  const angle=a.face.angleTo(b.face)*deg;if(angle<35)continue;
  // 对照同一演员在世界里的正脸向量；机位反打本身不会产生角差。
  const name=p.roles.find(r=>r.id===actor)?.name||actor;
  out.push({id:shot.id,level:'姿态',severity:'check',code:'cut-face-jump',actor,frame:0,
   msg:name+' 在同场连续剪点前后都在画内，站位相近，脸的朝向跨一帧改变了 '+Math.round(angle)+'°。可连播前后两镜复核转头。'});
 }
 return out;
}
