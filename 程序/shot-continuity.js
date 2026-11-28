import {directionIntent} from './direction-intent.js';
import {poseAxes,strength} from './posebeats.js';
// 时间以镜内帧计。该模块只读取实际排演和可见目标；文字用于区别导演的连续动作和有意省略。
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const degrees=v=>v*180/Math.PI;
const note=(shot,level,severity,frame,msg,extra={})=>({id:shot.id,level,severity,frame,msg,...extra});
const markedBreak=s=>s.jumpCut||/蒙太奇|时间跳跃|有意跳切|刻意停顿|刻意留白/.test([s.entry,s.cut].join(' '));

export function continuityFrames(shot,fps){
 const end=shot.frames-1,frames=new Set([0,end]);
 for(const q of [.25,.5,.75])frames.add(Math.round(q*end));
 // 优先检查剪点后短短半秒的可读性；长镜头的四分点覆盖不到这段时间。
 for(const n of [Math.round(fps/4),Math.round(fps/2)])if(n<end){frames.add(n);frames.add(end-n);}
 return [...frames].sort((a,b)=>a-b);
}

export function readBlockingFrame(stage,shot,frame){
 const actors=new Map(),gaze=shot.viewRig?.eyes?shot.viewRig.gazeActor:null;
 const targets=new Set([gaze,...(shot.requiredOnScreen||[])].filter(Boolean));
 for(const action of shot.actions){
  const who=action.actor,n=stage.cast?.[who];if(!n?.p?.visible)continue;
  const pose=n.p.position;
  const reading={x:pose.x,y:pose.y,z:pose.z,yaw:n.p.rotation.y+(n.body?.rotation.y||0)};
  if(targets.has(who)){
   const chest=stage.project(who,.68),upper=stage.project(who,.93),lower=stage.project(who,.10);
   reading.onScreen=chest.visible;reading.screenX=chest.x;
   // 投影纵坐标为 -1 到 1。记录实际人物竖向基准在当前画高中的比例，不能用世界距离代替。
   reading.height=Math.abs(upper.y-lower.y)/2;
   reading.blocked=chest.visible&&stage.occluded(who);
  }
  actors.set(who,reading);
 }
 return {frame,actors,eye:stage.cameraData?.().eye};
}
function facingIssue(p,s,a,samples){
 const r=p.roles.find(r=>r.id===a.actor);
 if(!r||a.teleport||a.rideOn||r.float||!['跑','走'].includes(a.action))return;
 const vehicle=['赛车','汽车'].includes(r.profile);
 if(['backward','sideways'].includes(a.locomotionIntent)||directionIntent(a,r,s)!=='forward')return;
 let streak=0,start=0,worst=0;
 for(let i=1;i<samples.length;i++){
  const a0=samples[i-1].actors.get(a.actor),b=samples[i].actors.get(a.actor);
  if(!a0||!b){streak=0;continue;}
  const dx=b.x-a0.x,dz=b.z-a0.z,d=Math.hypot(dx,dz);
  const direction=Math.atan2(dx,dz);
  const angle=y=>degrees(Math.acos(clamp(Math.cos(direction-y),-1,1)));
  const difference=Math.min(angle(a0.yaw),angle(b.yaw));
  // 入弯/调头期间，车身在两次取样间旋转，不能拿直线弦当作它每一帧的行驶方向。
  if(d<(vehicle ? .5 : .12)||Math.cos(b.yaw-a0.yaw)<.9||difference<(vehicle?65:105)){streak=0;worst=0;continue;}
  if(streak++===0)start=samples[i-1].frame;worst=Math.max(worst,difference);
  if(streak>=2&&samples[i].frame-start>=Math.round(p.fps/2))return note(s,'朝向','check',start,
   r.name+' 第 '+start+'–'+samples[i].frame+' 帧持续移动，身体正前方与实际路径相差最高约 '+Math.round(worst)+'°。若为正常前进请对齐身体与局部路径；有意倒行、侧移或漂移可保留。',{actor:a.actor,code:'facing-travel'});
 }
}
function reactionIssues(p,s,action){
 const cues=action.poseCues||[],out=[],name=p.roles.find(r=>r.id===action.actor)?.name||action.actor;
 const signed=cue=>poseAxes.some(axis=>Math.abs(cue[axis]||0)>=5);
 const axes={yaw:'身体转向',lean:'前倾',bank:'侧倾',look:'转头',pitch:'抬头'};
 for(let i=0;i<cues.length;i++){
  const a=cues[i],begin=a.signal+a.delay,peak=begin+a.attack;
  if(!signed(a)||peak<0||begin>=s.frames||!Number.isFinite(peak))continue;
  if(a.signal>=0&&a.delay>=p.fps*1.2&&/立即|立刻|当即|条件反射|急刹|闪避/.test([a.name,s.performance].join(' ')))
   out.push(note(s,'反应节奏','check',a.signal,name+' 的“'+a.name+'”标在第 '+a.signal+' 帧，动作到第 '+begin+' 帧才起势（间隔 '+a.delay+' 帧）。复核刺激是否已能看见，以及此处是否需要迟疑。',{code:'reaction-delay',actor:action.actor}));
  for(let j=i+1;j<cues.length;j++){
   const b=cues[j],otherPeak=b.signal+b.delay+b.attack;
   if(!signed(b)||(a.link&&a.link===b.link)||Math.abs(otherPeak-peak)>p.fps*.5)continue;
   // 同一轴上找两段实际同时生效的分量。正反姿态若互相消掉，纸面上列了两次动作，画面可能一次也读不清。
   for(const f of [peak,otherPeak]){
    if(f<0||f>=s.frames)continue;
    for(const key of poseAxes){
     const x=(a[key]||0)*strength(a,f),y=(b[key]||0)*strength(b,f);
     if(x*y>=0||Math.min(Math.abs(x),Math.abs(y))<8||Math.abs(x+y)>.42*Math.max(Math.abs(x),Math.abs(y)))continue;
     out.push(note(s,'身体姿态','check',f,name+' 第 '+f+' 帧的“'+a.name+'”与“'+b.name+'”在'+axes[key]+'上分别为 '+Math.round(x)+'° 和 '+Math.round(y)+'°，两段叠加仅 '+Math.round(x+y)+'°。检查是否重复设反应，或确实需要反向制动。',{code:'pose-cancellation',actor:action.actor}));
     return out;
    }
   }
  }
 }
 return out;
}
export function blockingIssues(p,s,samples){
 const out=[];
 const roleName=id=>p.roles.find(r=>r.id===id)?.name||id;
 for(const a of s.actions){const issue=facingIssue(p,s,a,samples);if(issue)out.push(issue);out.push(...reactionIssues(p,s,a));}
 const rig=s.viewRig,gaze=rig?.eyes?rig.gazeActor:null,early=samples.filter(x=>x.frame<=Math.round(p.fps/2));
 if(gaze&&gaze!==rig.actor&&early.length>=2){
  const readings=early.map(x=>x.actors.get(gaze));
  const hidden=v=>!v||!v.onScreen||v.blocked;
  const tiny=v=>v&&v.onScreen&&v.height<.022;
  if(readings.every(v=>hidden(v)||tiny(v))){
   const measurable=readings.filter(v=>v?.onScreen&&!v.blocked);
   const why=measurable.length?'可见时其投影高度最多约占画高 '+(100*Math.max(...measurable.map(v=>v.height))).toFixed(1)+'%':'未入画或头胸同时被遮住';
   out.push(note(s,'视点衔接',measurable.length?'check':'repair',0,
    '切入 '+roleName(rig.actor)+' 的主观后，第 '+early.map(x=>x.frame).join('、')+' 帧看向 '+roleName(gaze)+'，'+why+'。核对前镜交代的方位，调整遮挡、取景或延后切入；若戏意是故意看不见，可保留。',{code:'pov-target',actor:gaze}));
  }
 }
 for(const id of new Set(s.requiredOnScreen||[])){
  if(id===s.focus||id===gaze)continue;
  const blocked=samples.filter(x=>x.actors.get(id)?.blocked);
  if(blocked.length>=2)out.push(note(s,'遮挡','check',blocked[0].frame,
   '导演要求同框的 '+roleName(id)+' 在第 '+blocked.map(x=>x.frame).join('、')+' 帧位于画框内，但头胸同时受遮挡。检查遮挡物、站位或机位，保留预期的短暂擦过。',{code:'required-blocked',actor:id}));
 }
 return out;
}
function fixtureMotionStart(s,id){
 const keys=s.fixtureKeys?.[id]||[];
 for(let i=1;i<keys.length;i++){
  const a=keys[i-1],b=keys[i];if(Math.hypot(...[1,2,3].map(k=>b[k]-a[k]))>.04)return Math.round(a[0]*(s.frames-1));
 }
}
function physicalTrigger(project,prev,s,last){
 const scene=project.sets.find(v=>v.id===s.scene),results=[];
 for(const [id] of Object.entries(s.fixtureKeys||{})){
  const start=fixtureMotionStart(s,id),block=scene?.blocks?.find(v=>v.id===id);
  if(start==null||!block)continue;
  const directions=[prev.exit,prev.intent,s.entry,s.source,s.intent].join(' ');
  const named=directions.includes(block.name)||(s.events||[]).some(e=>e.target===block.name);
  if(!named||!/接出|承接|同一次|随着|触|碰|挤|撞|推开|带动|连带/.test(directions))continue;
  // 必须有真实接触依据：同一布景事件，或上一镜脚底停在这件布景的顶面上。
  // 会移动/旋转的台面不能仅凭布景的初始坐标判断支撑，保守地只用显式交互。
  let trigger=-1,description='';
  for(const e of prev.events||[])if(e.target===block.name&&['滑动','放下','损坏'].includes(e.kind)){
   const f=Math.round(e.at*(prev.frames-1));if(f>trigger){trigger=f;description=block.name+'的“'+e.kind+'”';}
  }
  const fixed=!prev.fixtureKeys?.[id]&&!project.shots.slice(0,project.shots.indexOf(prev)).some(z=>z.scene===s.scene&&z.fixtureCarry?.includes(id));
  if(fixed)for(const a of prev.actions){
   const fx=a.elastic,at=last?.actors.get(a.actor);if(!fx||!at)continue;
   const dx=at.x-block.x,dz=at.z-block.z,rad=(block.yaw||0)*Math.PI/180,k=block.scale||1;
   const x=dx*Math.cos(rad)-dz*Math.sin(rad),z=dx*Math.sin(rad)+dz*Math.cos(rad);
   if(Math.abs(x)>block.w*k/2+.035||Math.abs(z)>block.d*k/2+.035||Math.abs(at.y-((block.y||0)+block.h*k))>.07)continue;
   const f=fx.frame+fx.release;
   if(f>=0&&f<prev.frames&&f>trigger){trigger=f;description=(project.roles.find(r=>r.id===a.actor)?.name||a.actor)+'在 '+block.name+' 上回弹结束';}
  }
  const gap=prev.frames-trigger+start;
  if(trigger>=0&&gap>=project.fps*1.25)results.push(note(s,'动作节奏','check',start,
   prev.id+' 第 '+trigger+' 帧'+description+'，'+s.id+' 第 '+start+' 帧 '+block.name+' 才开始移动，中间 '+gap+' 帧（'+(gap/project.fps).toFixed(2)+' 秒）。如两动作存在即时因果，提前位移或在接触上切镜；有意停顿可保留。',
   {code:'cause-pause',previousId:prev.id,previousFrame:trigger,object:id}));
 }
 return results;
}
export function cutTimingIssues(project,prev,s,previousLast){
 if(!prev||prev.scene!==s.scene||markedBreak(s))return [];
 return physicalTrigger(project,prev,s,previousLast);
}
export function stageCutIssues(project,prev,s,before,after){
 if(!prev||!before?.length||!after?.length||prev.scene!==s.scene||markedBreak(s))return [];
 const out=[],first=after[0],last=before.at(-1);
 const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
 function perFrame(a,b,id){
  const v=a?.actors.get(id),w=b?.actors.get(id);return v&&w&&b.frame>a.frame?distance(v,w)/(b.frame-a.frame):0;
 }
 for(const a of s.actions){
  const id=a.actor,v=last.actors.get(id),w=first.actors.get(id);if(!v||!w)continue;
  const old=prev.actions.find(a=>a.actor===id);
  if(a.teleport?.frame===0||old?.teleport?.frame===prev.frames-1)continue;
  const name=project.roles.find(r=>r.id===id)?.name||id,gap=distance(v,w);
  // 匀速高速车在两张相邻画格间本来就应前进；以剪点两侧真实运动作为一个画格的位移容差。
  const step=Math.max(perFrame(before.at(-2),last,id),perFrame(first,after[1],id));
  if(gap>.32+step*1.6)out.push(note(s,'调度','check',0,
   prev.id+' 第 '+last.frame+' 帧到 '+s.id+' 第 0 帧，'+name+' 的实际位置跳开 '+gap.toFixed(2)+' 米；剪点邻近运动约 '+step.toFixed(2)+' 米/帧。核对站位、高度或明确标记省略时间。',{code:'blocking-at-cut',actor:id,previousId:prev.id,previousFrame:last.frame}));
  const turn=degrees(Math.acos(clamp(Math.cos(v.yaw-w.yaw),-1,1)));
  if(turn>55)out.push(note(s,'朝向','check',0,prev.id+' 第 '+last.frame+' 帧到 '+s.id+' 第 0 帧，'+name+' 身体实际旋转 '+Math.round(turn)+'°。核对转身是否在剪点前开始，必要时延续动作。',{code:'facing-at-cut',actor:id,previousId:prev.id,previousFrame:last.frame}));
 }
 return out;
}
