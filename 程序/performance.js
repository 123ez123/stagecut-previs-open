import {walkingYaw} from './human-facing.js';
import {directionIntent} from './direction-intent.js';
import catalog from './catalog.json';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const ease=u=>u*u*(3-2*u);
// 峰值前压扁，峰值后伸长、收回。横向补偿保持体积，角色原点（脚底）不动。
export function elasticScale(effect,frame){
 if(!effect)return [1,1];
 const age=frame-effect.frame,attack=effect.attack,release=effect.release;
 if(age<=-attack||age>=release)return [1,1];
 const amount=effect.amount;
 let height;
 if(age<=0)height=1-amount*ease((age+attack)/attack);
 else if(effect.bounces>1){
   // 每次回弹的转折留出一帧可见轮廓，幅度逐次衰减，收尾仍精确回到原形。
   const count=clamp(Math.round(effect.bounces),2,3),beats=[[0,-amount]];
   for(let i=0;i<count;i++){
     beats.push([(i+.43)/count,.58*amount*Math.pow(.6,i)]);
     beats.push([(i+1)/count,i===count-1?0:-.58*amount*Math.pow(.6,i)]);
   }
   const u=age/release,hi=beats.findIndex(pt=>pt[0]>=u),a=beats[hi-1],b=beats[hi];
   height=1+a[1]+(b[1]-a[1])*ease((u-a[0])/(b[0]-a[0]));
 }
 else{
   const progress=age/release,peak=.42;
   height=progress<peak?1-amount+amount*1.55*ease(progress/peak):1+.55*amount*(1-ease((progress-peak)/(1-peak)));
 }
 return [1/Math.sqrt(height),height];
}
// NHS《Walking for health》给出快走约 3 mph（1.34 m/s），对应模板的 1.35。
// 汽车、动物、浮空及手持物参数是排演起点；湿地制动、不同物种与特技须按本片给定值校正。
// 参照 https://www.nhs.uk/live-well/exercise/walking-for-health/
export function physics(role){return catalog.profiles[role.profile]||catalog.profiles['人'];}
// 路线用二次贝塞尔曲线。直接对原曲线求切线，停车时也能稳定地取到端点朝向。
export function vehicleDirection(a,r,s){
 if(!['汽车','赛车'].includes(r.profile)||a.takeKeys?.length||a.teleport||a.action==='转身')return 'manual';
 const intent=directionIntent(a,r,s);
 return intent==='reverse'?'reverse':intent==='forward'?'forward':'manual';
}
export function vehiclePathYaw(a,r,s,fraction){
 const mode=vehicleDirection(a,r,s);if(mode==='manual')return null;
 const [x0,z0]=a.start,[x1,z1]=a.end,dx=x1-x0,dz=z1-z0;
 const [cx,cz]=a.via||[(x0+x1)/2,(z0+z1)/2];
 const tx=dx+(1-2*fraction)*(2*cx-x0-x1),tz=dz+(1-2*fraction)*(2*cz-z0-z1);
 // 停在原地的镜头仍然允许作者摆方向；端点切线退化时使用弦向。
 if(Math.hypot(tx,tz)<1e-7&&Math.hypot(dx,dz)<1e-7)return null;
 const yaw=Math.hypot(tx,tz)<1e-7?Math.atan2(dx,dz):Math.atan2(tx,tz);
 return yaw*180/Math.PI+(mode==='reverse'?180:0);
}
export function turnPlan(a,role){
 const angle=Math.abs(((a.end[2]-a.start[2]+540)%360)-180);
 const gaze=a.look||[0,0],gazeAngle=Math.abs(((gaze[1]-gaze[0]+540)%360)-180);
 const pitch=a.lookUp||[0,0],headAngle=Math.max(gazeAngle,Math.abs(pitch[1]-pitch[0]));
 const vehicle=['赛车','汽车'].includes(role.profile);
 const duration=a.turnSeconds??(angle?clamp(angle/(vehicle?70:205),.22,vehicle?3:.95):0);
 return {delay:a.reactionDelay||0,body:duration,head:headAngle?clamp(headAngle/245,.16,.65):0};
}
export function jumpPlan(a){
 const [start,end]=a.groundLevels||[0,0];
 if(!a.jumpHeight)return {start,end,time:0,up:0};
 // 自由飞行段对地面使用同一个重力加速度，上台与下台分别求解到达时间。
 // NASA GRC Motion of Free Falling Object：近地球面无空气阻力约 9.8 m/s²。
 const peak=Math.max(start,end)+a.jumpHeight,up=Math.sqrt(2*9.81*(peak-start));
 return {start,end,up,time:up/9.81+Math.sqrt(2*(peak-end)/9.81)};
}
export function perform(a,r,s,t,plan){
 const sec=t*Math.max(0,s.frames-1)/24,turn=turnPlan(a,r);
 const phase=(delay,duration)=>duration?ease(clamp((sec-delay)/duration,0,1)):0;
 const body=phase(turn.delay,turn.body),head=phase(turn.delay,turn.head);
 const pos=plan.frameAt(t),flight=jumpPlan(a);let altitude=flight.start;
 if(a.teleport){
   // 两个落点可以处于不同高度、朝向。切换发生在同一帧，不经过中间的台面。
   const end=pos.fraction;
   return {pos,altitude:(a.groundLevels||[0,0])[end],yaw:(end?a.end:a.start)[2],head:end,scale:(a.scaleKeys||[1,1])[end]};
 }
 if(flight.time){
   const active=Math.max(0,(s.frames-1)/24-flight.time);
   // 登上高台时，落点靠近水平位移的停止点；留出最后一小段台面减速。
   const begin=a.jumpAt!=null?clamp(a.jumpAt,0,1)*active:flight.end>flight.start?clamp(plan.begin+plan.time-.3-flight.time,0,active):.5*active;
   const elapsed=sec-begin;
   if(elapsed>=flight.time)altitude=flight.end;
   else if(elapsed>0){
     altitude=flight.start+flight.up*elapsed-.5*9.81*elapsed*elapsed;
     // 空中只保留起跳水平速度。两端使用同一条米制路线确定落点。
     const total=Math.max(1,s.frames-1)/24;
     const first=plan.frameAt(begin/total).position,last=plan.frameAt((begin+flight.time)/total).position;
     for(const i of [0,2])pos.position[i]=first[i]+(last[i]-first[i])*elapsed/flight.time;
   }
 }else if(Number.isFinite(plan.stepOff)){
   altitude=Math.max(flight.end,flight.start-.5*9.81*Math.max(0,sec-plan.stepOff)**2);
 }else altitude=flight.start+(flight.end-flight.start)*pos.fraction;
 const keys=a.scaleKeys||[1,1],growth=phase(a.scaleDelay??turn.delay,a.scaleSeconds??Math.min(1.25,Math.max(.15,(s.frames-1)/24-turn.delay)));
 return {pos,altitude,yaw:walkingYaw(a,sec,plan,pos)??vehiclePathYaw(a,r,s,pos.pathU??pos.fraction)??(a.start[2]+(((a.end[2]-a.start[2]+540)%360)-180)*body),head,scale:keys[0]+(keys[1]-keys[0])*growth};
}
export function minimumFrames(a,r,s){
 if(a.teleport||a.takeKeys?.length>1)return 1; // 已采样的实拍轨迹在剪点截取，保留原帧长。
 const k=turnPlan(a,r),jump=jumpPlan(a);
 // 车辆在移动中循路转向，首尾显示的角度不应再强加一段原地转身时间。
 if(vehiclePathYaw(a,r,s,0)!==null)k.body=0;
 return 1+Math.ceil(24*Math.max((k.body||k.head)?k.delay+Math.max(k.body,k.head):0,jump.time));
}
export function eventState(p,s,name,t,kind){
 const index=p.shots.indexOf(s);
 if(s.entryDamage?.includes(name)&&kind==='损坏')return true;
 for(let i=index;i>=0;i--){
   const prev=p.shots[i];if(prev.scene!==s.scene)continue;
   if((prev.events||[]).some(e=>e.kind===kind&&e.target===name&&(i!==index||t>=e.at)))return true;
 }
 return false;
}

export const signalEventColor=kind=>kind==='亮红灯'?'red':kind==='亮绿灯'?'green':kind==='熄灯'?'off':null;
export function isSignalFixture(b){
 return b.signal===true||b.kind==='信号灯'||/信号灯|红绿灯|交通灯|发车灯|起跑灯|起步灯|放行灯|闸灯|指示灯/.test(b.name);
}
export function signalState(p,s,label,t,initial='red'){
 // 从取样帧倒查同一场景最后一次亮灯，支持回放、乱序逐帧导出和跨场返回。
 for(let i=p.shots.indexOf(s),limit=t;i>=0;i--,limit=1){
  const shot=p.shots[i];if(shot.scene!==s.scene)continue;
  let latest=-1,color;
  for(const e of shot.events||[]){
   const next=signalEventColor(e.kind);
   if(next&&e.target===label&&e.at<=limit+1e-9&&e.at>=latest){latest=e.at;color=next;}
  }
  if(color)return color;
  const entry=shot.entrySignals?.[label];
  if(entry==='green'||entry==='red'||entry==='off')return entry;
 }
 return initial;
}
