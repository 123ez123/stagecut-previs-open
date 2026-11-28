import {directedHuman,humanPath,pivotTime,shoulderOrders} from './human-facing.js';
import {stepOffTime} from './support-step.js';
import {prescribedSlide} from './fixture-motion.js';
import {span} from './audio-timeline.js';
// 所有运动均在场景米制坐标中计算，播放与导出共享同一条轨迹。
import {keySample,takeMotion} from './keytrack.js';
import {physics,minimumFrames,perform} from './performance.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const fps=24;
function point(a,role,u){
 const [x,z]=a.start,[ex,ez]=a.end;
 const bend=a.via?2*u*(1-u):0;
 const y=role.float?Math.max(.02,role.lift+(a.liftKeys?.[0]||0)*(1-u)+(a.liftKeys?.[1]||0)*u):0;
 return [x+(ex-x)*u+bend*((a.via?.[0]??0)-(x+ex)/2),y,z+(ez-z)*u+bend*((a.via?.[1]??0)-(z+ez)/2)];
}
const delta=(p,q)=>p.map((v,i)=>v-q[i]);
const length=v=>Math.hypot(...v);
const dot=(p,q)=>p.reduce((sum,v,i)=>sum+v*q[i],0);
let paths=new WeakMap();
function track(a,r){
 // 支撑面高度也会改变实际路程。纯竖直升降不能依赖水平位移来推进时间。
 const levels=a.jumpHeight?null:a.groundLevels;
 const signature=[...a.start,...a.end,...(a.via||[]),...(a.liftKeys||[]),...(levels||[]),r.float,r.lift].join('/');
 function worldPoint(u){
   const pos=point(a,r,u);
   if(levels)pos[1]+=levels[0]*(1-u)+levels[1]*u;
   return pos;
 }
 const hit=paths.get(a);if(hit?.signature===signature)return hit;
 const divisions=a.via?96:1,dist=[0],points=[worldPoint(0)];
 let curve=0;
 for(let i=1;i<=divisions;i++){
   const pos=worldPoint(i/divisions),v=delta(pos,points[i-1]),ds=length(v);dist.push(dist[i-1]+ds);
   if(i>1&&ds>1e-7){
     const prev=delta(points[i-1],points[i-2]),old=length(prev);
     if(old>1e-7)curve=Math.max(curve,Math.acos(clamp(dot(prev,v)/(old*ds),-1,1))/((old+ds)/2));
   }
   points.push(pos);
 }
 const last=points.length-1;
 const path={signature,dist,total:dist[last],curve,entry:delta(points[1],points[0]),exit:delta(points[last],points[last-1]),divisions};
 paths.set(a,path);return path;
}
function limits(a,r,path){
 const preset=physics(r);
 const running=a.action==='跑'||a.action==='跳越';
 const explicit=a.targetMps??(r.float?r.floatMps:running?r.runMps:r.walkMps);
 const nominal=explicit??(r.float?1.8:running?preset.run:preset.walk);
 // 类型上限只约束默认排演。已经给出米/秒或米/秒²的实测值时，保留工程设定；
 // 不论选哪一种，仍要根据本段弯曲程度、路程和可用加速度求真实峰速。
 const fullAccel=Number.isFinite(r.accel)&&r.accel>0?r.accel:(r.float?2.2:preset.acc);
 const ceiling=Math.max(preset.cap,Number.isFinite(explicit)?explicit:0);
 return {v:Math.min(clamp(nominal*(a.speed||1),.05,ceiling),path.curve>.001?Math.sqrt(.6*fullAccel/path.curve):Infinity),acc:fullAccel*(path.curve>.001?.8:1)};
}
function edgeSpeed(p,s,a,r,path,enter){
 if((enter?a.holdIn:a.holdOut)>0||directorRests(s,a,r,enter))return 0;
 const own=limits(a,r,path),manual=enter?a.enterMoving:a.leaveMoving;
 if(manual===false)return 0;
 const rolling=a.enterMoving&&a.leaveMoving;
 const free=rolling?own.v:Math.min(own.v,Math.sqrt(own.acc*path.total));
 const pinned=enter?a.entryMps:a.exitMps;
 if(Number.isFinite(pinned))return Math.min(pinned,free);
 const natural=manual===true?Math.min(free,path.total*fps/Math.max(1,s.frames)):0;
 const index=p.shots.indexOf(s),other=p.shots[index+(enter?-1:1)];
 if(!other||s.scene!==other.scene)return natural;
 const b=other.actions.find(v=>v.actor===a.actor);
 if(!b||b.teleport||directorRests(other,b,r,!enter)||(enter?b.holdOut:b.holdIn)>0||(enter?b.leaveMoving:b.enterMoving)===false)return 0;
 const otherPath=track(b,r),otherLimits=limits(b,r,otherPath);
 const x=enter?path.entry:path.exit,y=enter?otherPath.exit:otherPath.entry;
 const endpoints=enter?[a.start,b.end]:[a.end,b.start];
 if(Math.hypot(endpoints[0][0]-endpoints[1][0],endpoints[0][1]-endpoints[1][1])>.12||!length(x)||!length(y)||dot(x,y)/(length(x)*length(y))<.92)return 0;
 // 同一角色跨连续剪点用双方可达到的同一速度；遇到掉头、断位或明确停留才刹车。
 return Math.min(free,otherLimits.v,b.enterMoving&&b.leaveMoving?otherLimits.v:Math.sqrt(otherLimits.acc*otherPath.total),
   path.total*fps/Math.max(1,s.frames),otherPath.total*fps/Math.max(1,other.frames));
}
function vehicleBoundary(p,shot,act,role){
 // 每个连续剪点只有一个速度。先看轨迹是否相接，再从两端约束能达到或刹住的速度。
 const index=p.shots.indexOf(shot);
 function segment(s,a){
  if(!a||a.rideOn||a.teleport||a.takeKeys?.length>1)return null;
  const path=track(a,role),limit=limits(a,role,path);
  const seconds=s.frames/fps*Math.max(.05,1-(a.holdIn||0)-(a.holdOut||0));
  const win=boundWindow(s,a,role);
  return {a,s,path,limit,frames:s.frames,average:Math.min(limit.v,path.total/(win?.duration||seconds))};
 }
 const here=segment(shot,act);
 function request(seg,edge,free,otherPinned=false){
  const isEntry=edge==='start',a=seg.a,hold=isEntry?a.holdIn:a.holdOut,moving=isEntry?a.enterMoving:a.leaveMoving;
  if(hold>0||moving===false||directorRests(seg.s,a,role,isEntry))return 0;
  const pinned=isEntry?a.entryMps:a.exitMps;
  if(Number.isFinite(pinned))return clamp(pinned,0,seg.limit.v);
  return free||moving===true?(otherPinned?seg.limit.v:seg.average):0;
 }
 function other(i){
  const s=p.shots[i];
  return s&&s.scene===shot.scene?segment(s,s.actions.find(a=>a.actor===act.actor)):null;
 }
 function connects(left,right){
  const x=left.path.exit,y=right.path.entry;
  return length(x)>0&&length(y)>0&&dot(x,y)/(length(x)*length(y))>=.92&&
   Math.hypot(left.a.end[0]-right.a.start[0],left.a.end[1]-right.a.start[1])<=.12;
 }
 const line=[here];let before=index-1,after=index+1;
 let leftStop=false,rightStop=false;
 if(index>=0){
  for(;before>=0;before--){const v=other(before);if(!v)break;if(!connects(v,line[0])){leftStop=true;break;}line.unshift(v);}
  for(;after<p.shots.length;after++){const v=other(after);if(!v)break;if(!connects(line.at(-1),v)){rightStop=true;break;}line.push(v);}
 }
 function external(i,seg,enter,stopped){
  if(stopped)return 0;
  const boundary=request(seg,enter?'start':'end',false);
  if(index<0)return boundary;
  const s=p.shots[i],b=s&&s.scene===shot.scene?s.actions.find(b=>b.actor===act.actor):null;
  if(!b)return boundary;
  if(b.teleport||b.rideOn)return 0;
  if(!b.takeKeys?.length)return boundary;
  // 特制关键帧路线不能被自动改写；只读取其端点实际运动方向和速度作为邻接约束。
  let sample=takeMotion(s,b),step=1/Math.max(1,s.frames),end=enter?1:0;
  let pick=t=>sample.at(t);
  const {takeWindow:win,...editable}=b;
  if(win&&JSON.stringify(editable)===win.baseline&&!win.source.rideOn&&!win.source.teleport){
   // 反应镜保存的是最后“曝光”的一帧，数学剪点在下一帧。回到冻结的原表演，
   // 即使稀疏代理关键帧最后两行相同，也能读到真正的入/出速度。
   const sourceShot={...s,frames:win.frames,actions:[win.source]};
   sample=motion({...p,shots:[]},sourceShot,win.source);
   step=1/Math.max(1,win.frames-1);end=(enter?win.end:win.start)*step;
   pick=t=>sample.frameAt(t);
  }
  const q=pick(end),other=pick(Math.max(0,Math.min(1,end+(enter?-step:step))));
  const tangent=enter?delta(q.position,other.position):delta(other.position,q.position);
  const ours=enter?seg.path.entry:seg.path.exit,mark=enter?seg.a.start:seg.a.end;
  const gap=[mark[0]-q.position[0],0,mark[1]-q.position[2]];
  const len=length(tangent),ourLen=length(ours);
  if(!len||!ourLen||dot(tangent,ours)/(len*ourLen)<.92)return 0;
  // 只接受重合或与实际方向/一帧路程吻合的端点，侧向跳位、倒向与两帧以上的漏段仍须停。
  let speed=q.speed;
  if(length(gap)>.12){
   if(!enter)return 0;
   const next=pick(end+step),advance=delta(next.position,q.position);
   const predicted=length(advance)>.001?advance:tangent;
   if(length(delta(gap,predicted))>.12)return 0;
   speed=next.speed||speed;
  }
  return Math.min(request(seg,enter?'start':'end',true,true),speed);
 }
 const cuts=[external(before,line[0],true,leftStop)];
 for(let i=1;i<line.length;i++){
  const left=line[i-1],right=line[i];
  cuts.push(Math.min(request(left,'end',true,Number.isFinite(right.a.entryMps)),request(right,'start',true,Number.isFinite(left.a.exitMps))));
 }
 cuts.push(external(after,line.at(-1),false,rightStop));
 // 当剪点速度高于本镜平均速度，可以先减速、再提速。仅在就算最大制动也
 // 放不下两个端点时才降低要求值。所有相邻镜共享同一个 cuts，不会各降各的。
 for(let pass=0;pass<=line.length;pass++){
  const prior=cuts.slice();
  for(let i=0;i<line.length;i++){
   const g=line[i];cuts[i+1]=Math.min(cuts[i+1],Math.sqrt(cuts[i]**2+2*g.limit.acc*g.path.total));
  }
  for(let i=line.length-1;i>=0;i--){
   const g=line[i];cuts[i]=Math.min(cuts[i],Math.sqrt(cuts[i+1]**2+2*g.limit.acc*g.path.total));
  }
  for(let i=0;i<line.length;i++){
   const g=line[i],u=cuts[i],w=cuts[i+1],a=g.limit.acc;
   const time=Math.max(0,(g.frames-1+(w>0?1:0))/fps)*(1-(g.a.holdIn||0)-(g.a.holdOut||0));
   const floorDistance=k=>{
    const start=u*k,end=w*k,T=Math.max(time,Math.abs(start-end)/a);
    return cruisingDistance(T,start,end,Math.max(0,(start+end-a*T)/2),a);
   };
   if(floorDistance(1)>g.path.total+1e-8){
    let lo=0,hi=1;for(let n=0;n<40;n++){const m=(lo+hi)/2;if(floorDistance(m)<=g.path.total)lo=m;else hi=m;}
    cuts[i]*=lo;cuts[i+1]*=lo;
   }
  }
  if(cuts.every((n,i)=>Math.abs(n-prior[i])<1e-8))break;
 }
 const at=line.indexOf(here);return [cuts[at],cuts[at+1]];
}
// 在给定时长内，以不超过 acc 的加/减速度接上巡航速度 c。积分包含两端的
// 三角形面积，在巡航高于或低于两个端点时使用同一条公式。
function cruisingDistance(T,u,w,c,acc){
 return c*T+((u-c)*Math.abs(u-c)+(w-c)*Math.abs(w-c))/(2*acc);
}
function fitCruise(T,d,u,w,cap,acc){
 let lo=Math.max(0,(u+w-acc*T)/2),hi=Math.min(cap,(u+w+acc*T)/2);
 for(let i=0;i<38;i++){const c=(lo+hi)*.5;if(cruisingDistance(T,u,w,c,acc)<d)lo=c;else hi=c;}
 const c=(lo+hi)*.5,first=Math.abs(u-c)/acc,last=Math.abs(w-c)/acc;
 return {middle:c,peak:Math.max(u,w,c),rampUp:first,rampDown:last,cruise:Math.max(0,T-first-last),time:T};
}
function travel(d,acc,u,v,cap){
 const peak=Math.min(cap,Math.sqrt(Math.max(0,acc*d+(u*u+v*v)/2)));
 const rampUp=Math.max(0,(peak-u)/acc),rampDown=Math.max(0,(peak-v)/acc);
 const rampDistance=(peak+u)*rampUp/2+(peak+v)*rampDown/2;
 const cruise=Math.max(0,d-rampDistance)/Math.max(peak,1e-8);
 return {peak,rampUp,rampDown,cruise,time:rampUp+cruise+rampDown};
}
// 只把导演明确写出的单段现实平移绑定到初次排演。编辑距离、时长、速度或全局运动设定后，
// 旧的时间窗自动让位给新的操作；冻结的反应镜仍能沿用源镜相同的运动曲线。
function motionSetup(s,a,r){
 const values=[s.frames,a.action,a.start.slice(0,2),a.end.slice(0,2),a.via,a.liftKeys,
   a.speed??1,a.targetMps,a.holdIn||0,a.holdOut||0,a.enterMoving,a.leaveMoving,
   r.profile,r.float,r.lift,r.walkMps,r.runMps,r.floatMps,r.accel];
 if(a.groundLevels&&a.groundLevels[0]!==a.groundLevels[1])values.push(a.groundLevels);
 return JSON.stringify(values);
}
function boundWindow(s,a,r){
 const w=a.directorMotion;
 return w&&w.setup===motionSetup(s,a,r)&&Number.isFinite(w.start)&&Number.isFinite(w.duration)&&w.duration>0?w:null;
}
// 镜头边界内有明确停顿时，两侧都以零速接剪点，不能自动把整段动作推迟到下一镜前。
function directorRests(s,a,r,enter){
 const w=boundWindow(s,a,r);
 return !!w&&(enter?w.start>.5/fps:w.start+w.duration<(s.frames-1.5)/fps);
}
function bindDirectorMotions(p,shots){
 for(const s of shots){
   const card=s.directorCard,rows=card?.previs?.motions;
   if(!rows?.length||Math.abs(s.frames-card.seconds*fps)>1)continue;
   for(const a of s.actions){
     if(a.directorMotion||a.takeWindow||a.takeKeys?.length||a.rideOn||a.teleport||a.elastic||a.jumpHeight||
        (a.speed??1)!==1||a.targetMps!=null||a.entryMps!=null||a.exitMps!=null||a.holdIn||a.holdOut)continue;
     const r=p.roles.find(role=>role.id===a.actor);
     if(!r)continue;
     const moves=rows.filter(m=>m.object===r.name);
     if(moves.length!==1)continue;
     const m=moves[0],d=track(a,r).total;
     if(m.mode!=='现实'||!(m.distanceM>0)||!(m.durationSeconds>0)||!(m.startSeconds>=0)||
        Math.abs(d-m.distanceM)>Math.max(.04,m.distanceM*.08))continue;
     a.directorMotion={start:m.startSeconds,duration:m.durationSeconds,setup:motionSetup(s,a,r)};
   }
 }
}
export function motion(p,s,a){
 const seat=a.rideOn&&s.actions.find(b=>b.actor===a.rideOn.actor&&!b.rideOn);
 if(seat){
  // 骑手由座位带动。沿用载具的速度、加速段和时长，而非以人的奔跑上限重算。
  const carrier=motion(p,s,seat),r=p.roles.find(v=>v.id===seat.actor);
  function attach(fn,t,exposure){
   const v=fn(t),[dx,dy,dz]=a.rideOn.offset;
   const phase=exposure?t:t*s.frames/Math.max(1,s.frames-1);
   const angle=seat.takeKeys?.length?keySample(seat,exposure?t*(s.frames-1)/s.frames:t)[4]:perform(seat,r,s,phase,carrier).yaw;
   const yaw=angle*Math.PI/180;
   return {...v,position:[v.position[0]+r.height*(dx*Math.cos(yaw)+dz*Math.sin(yaw)),v.position[1]+r.height*dy,v.position[2]+r.height*(dz*Math.cos(yaw)-dx*Math.sin(yaw))]};
  }
  return {...carrier,at:t=>attach(carrier.at,t,false),frameAt:t=>attach(carrier.frameAt,t,true),label:'随载具移动'};
 }

 if(a.teleport){
  const role=p.roles.find(r=>r.id===a.actor);
  const limit=Math.max(0,s.frames-1),switchAt=clamp(a.teleport.frame,0,limit);
  // 一次瞬移只有出发点和到达点；两点之间没有行驶速度，不能套用跑步最短时长。
  const at=t=>{
    // 以最近整帧取两态，快门多次取样也不会在切换帧把出发点叠成残影。
    const end=Math.round(t*limit+1e-7)>=switchAt?1:0;
    return {position:point(a,role,end),fraction:end,speed:0};
  };
  const gap=length(delta(point(a,role,1),point(a,role,0)));
  return {at,frameAt:at,distance:0,gap,seconds:limit/fps,time:0,begin:switchAt/fps,minFrames:1,entry:0,exit:0,cap:0,peak:0,acc:0,label:'瞬移'};
 }
 if(a.takeKeys?.length>1)return takeMotion(s,a);
 const role=p.roles.find(r=>r.id===a.actor),path=track(a,role),d=path.total;
 const {v,acc}=limits(a,role,path);
 const motor=['汽车','赛车'].includes(role.profile);
 const [u,w]=motor?vehicleBoundary(p,s,a,role):[edgeSpeed(p,s,a,role,path,true),edgeSpeed(p,s,a,role,path,false)];
 // 连续运动的出镜点正好属于下一镜首帧。上一镜提前一帧采样，避免剪点重复同一位置而突然停顿。
 const seconds=Math.max(0,(s.frames-1+(w>0?1:0))/fps);
 const walkFacing=humanPath(a,role,s),pivot=walkFacing?pivotTime(a,u):0;
 const start=Math.max(seconds*(a.holdIn||0),pivot),available=Math.max(0,seconds*(1-(a.holdOut||0))-start);
 let profile=travel(d,acc,u,w,v);
 const minFrames=(w>0?0:1)+Math.ceil(Math.max(profile.time/Math.max(.1,1-(a.holdIn||0)-(a.holdOut||0)),(profile.time+pivot)/Math.max(.1,1-(a.holdOut||0)))*fps-1e-8);
 // 两个剪点都在移动时将多余时间分给巡航；只有停止端允许留白。

 const window=a.directorMotion;
 const from=window?.start;
 const span=window&&Math.abs(from+window.duration-seconds)<=1/fps+1e-8?seconds-from:window?.duration;
 // 建议窗口不能突破加速度和剪点连续性，也不能把明显不合距离的长时段硬填成爬行。
 // 四倍自然行程时间是预演的保守兜底，遇到这种情况仍交给逐镜复核判断是否刻意缓慢。
 const canFit=window&&window.setup===motionSetup(s,a,role)&&Number.isFinite(span)&&Number.isFinite(from)&&
   from>=pivot&&span>=profile.time-1e-8&&span<=profile.time*4&&from+span<=seconds+.5/fps&&
   (!u||from<.5/fps)&&(!w||Math.abs(from+span-seconds)<.5/fps)&&
   (!Number.isFinite(a.entryMps)||Math.abs(a.entryMps-u)<1e-6)&&(!Number.isFinite(a.exitMps)||Math.abs(a.exitMps-w)<1e-6)&&
   cruisingDistance(span,u,w,Math.max(0,(u+w-acc*span)/2),acc)<=d+1e-8;
 // 有效的制动指令短于物理刹停时间时，用刚好能完成的行程，余下镜长用于停车。
 // 这样不会因为车子入镜时在动，就把不足一秒的刹车摊满整条长镜。
 const nearWindow=boundWindow(s,a,role)&&from>=pivot&&span>0&&span<profile.time&&
   from+profile.time<=seconds+1e-8&&(!u||from<.5/fps)&&w===0;
 if(canFit){
   profile=fitCruise(span,d,u,w,v,acc);
 }else if(!nearWindow&&motor&&(u>0||w>0)&&available>=profile.time-1e-8){
   profile=fitCruise(Math.max(available,profile.time),d,u,w,v,acc);
 }else if(u>0&&w>0&&available>profile.time+.0001){
   let lo=Math.max(u,w),hi=profile.peak;
   for(let i=0;i<28;i++){const m=(lo+hi)/2;if(travel(d,acc,u,w,m).time>available)lo=m;else hi=m;}
   profile=travel(d,acc,u,w,hi);
 }
 const begin=(canFit||nearWindow)?from:start+(w>0&&u===0?Math.max(0,available-profile.time):0);
 const {peak,rampUp,rampDown,cruise,time}=profile,middle=profile.middle??peak;
 function at(t){
   const local=clamp(t*seconds-begin,0,time);
   let dist,speed;
   if(local<rampUp){speed=u+Math.sign(middle-u)*acc*local;dist=(u+speed)*local/2;}
   else if(local<rampUp+cruise){speed=middle;dist=(u+middle)*rampUp/2+middle*(local-rampUp);}
   else{const left=time-local;speed=w+Math.sign(middle-w)*acc*left;dist=d-(w+speed)*left/2;}
   if(t*seconds<begin-1e-7||t*seconds>begin+time+1e-7)speed=0;
   dist=clamp(dist,0,d);
   let lo=0,hi=path.divisions;
   while(hi-lo>1){const mid=(lo+hi)>>1;if(path.dist[mid]<dist)lo=mid;else hi=mid;}
   const fraction=(lo+(dist-path.dist[lo])/Math.max(1e-9,path.dist[hi]-path.dist[lo]))/path.divisions;
   return {position:point(a,role,fraction),pathU:fraction,fraction:d>1e-7?dist/d:0,speed};
 }
 const label=d<.005?'原地':role.float?'悬浮移动':a.action==='跑'&&peak<2?'短距起动':a.action==='跑'?'快速移动':'移动';
 const frameAt=t=>at(w>0?t*(s.frames-1)/s.frames:t);
 const shoulders=a.attention?.length&&directedHuman(a,role)?shoulderOrders(s.source,role.name,p.roles):null;
 return {at,frameAt,distance:d,seconds,peak,time,begin,walkFacing,pivot,shoulderOrders:shoulders,acc,minFrames,entry:u,exit:w,label,cap:v,stepOff:stepOffTime(p,s,a,role,frameAt)};
}
const axleOrigins=new WeakMap();
function wheelTurn(a,role,distance,scale){
 const dx=a.end[0]-a.start[0],dz=a.end[1]-a.start[1],yaw=a.start[2]*Math.PI/180;
 const sign=dx*Math.sin(yaw)+dz*Math.cos(yaw)<-.015?-1:1;
 return sign*distance/(.205*role.height*scale);
}
export function wheelPhase(p,s,a,role,plan,fraction,scale){
 let origins=axleOrigins.get(p);
 if(!origins){origins=new Map();axleOrigins.set(p,origins);}
 if(!origins.has(a)){
  // 按剧情顺序从前一镜接轮辐，而非从上一次屏幕播放帧接。任意跳镜、单镜导出都能重现同一角度。
  let phase=0,last=null,previousScene=null;
  for(const shot of p.shots){
   const action=shot.actions.find(x=>x.actor===a.actor);
   if(shot.scene!==previousScene||shot.jumpCut||shot.continuityBreak){phase=0;last=null;}
   previousScene=shot.scene;
   if(!action)continue;
   if(last&&Math.hypot(action.start[0]-last[0],action.start[1]-last[1])>.15)phase=0;
   origins.set(action,phase);
   if(action===a)break;
   const leg=motion(p,shot,action);
   phase+=wheelTurn(action,role,leg.distance,action.scaleKeys?.[1]||1);
   last=action.end;
  }
 }
 return (origins.get(a)||0)+wheelTurn(a,role,plan.distance*fraction,scale);
}

export function conform(p,{recordInitial=false,bindDirectorWindows=false,onlyShot=null}={}){
 axleOrigins.delete(p);
 const shots=onlyShot?[onlyShot]:p.shots;
 const adjusted=new Set();
 // 打开已有工程也会检查最短时长。仅在导演单新排演时绑定，保护旧片手调过的节奏。
 if(bindDirectorWindows)bindDirectorMotions(p,shots);
 // 保存初次排演前的剪点，方便导演核对哪些动作超过了导演单预留的时长。
 const original=recordInitial&&!p.initialTiming&&p.planDraft?p.shots.map(s=>s.frames):null;
 // 某镜延长可能降低相邻剪点衔接速度，复核到所有镜头均可按物理参数到达。
 for(let pass=0;pass<Math.max(4,p.shots.length+1);pass++){
   let changed=false;
   for(const s of shots){
     const slide=s.takeWindows?.scene?null:prescribedSlide(p,s);
     const need=Math.max(s.frames,slide?1+Math.ceil(slide.seconds*fps):0,...s.actions.map(a=>Math.max(motion(p,s,a).minFrames,minimumFrames(a,p.roles.find(r=>r.id===a.actor),s))),...(s.dialogue||[]).filter(l=>!Number.isInteger(l.timelineFrame)&&!l.manualFrame&&!l.throughCut).map(l=>(l.frame||0)+span(l).frames+(l.throughCut?0:4)));
     if(need>14400)throw Error(s.id+' 的路线超出 10 分钟单镜上限，请缩短路线或提高角色速度。');
     if(need>s.frames){s.frames=need;adjusted.add(s.id);changed=true;}
   }
   if(!changed)break;
 }
 if(original && adjusted.size){
   const rows=p.shots.flatMap((s,i)=>original[i]!==s.frames?[{id:s.id,from:original[i],to:s.frames}]:[]);
   p.initialTiming={planned:original.reduce((a,b)=>a+b,0),actual:p.shots.reduce((a,s)=>a+s.frames,0),rows};
 }
 return [...adjusted];
}
