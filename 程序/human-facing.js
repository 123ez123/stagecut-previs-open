// 所有方向沿用舞台坐标：正 Z 是人偶正面，世界方位角正值转向正 X，抬头为正。
// 只有新排演明确授权的普通人形使用自动身体表演；旧工程与定制动作保留自己的采样。
import {directionIntent} from './direction-intent.js';
import {strength} from './posebeats.js';
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const rad=Math.PI/180;
const smooth=u=>{const v=clamp(u,0,1);return v*v*(3-2*v);};
export const signedAngle=angle=>((angle+180)%360+360)%360-180;
export function directedHuman(a,r){
 return a.directedPerformance===true&&r.profile==='人'&&!r.float&&!r.model&&!r.silhouette&&!r.framingAnchor&&
  !a.rideOn&&!a.mount&&!a.dismount&&!a.teleport&&!a.takeWindow&&!a.takeKeys?.length&&!a.jumpHeight;
}
export function humanPath(a,r,s){
 if(!directedHuman(a,r)||a.manualBodyFacing||['坐着','跳越'].includes(a.action))return false;
 if(Math.hypot(a.end[0]-a.start[0],a.end[1]-a.start[1])<.04&&!a.via)return false;
 if(!a.directionMode&&!a.movementMode&&a.locomotionIntent)return a.locomotionIntent==='forward';
 // 人物调“转身用时”仍须面朝路线；这项参数对车辆才代表手动转向。
 const directionSource=Number.isFinite(a.turnSeconds)?{...a,turnSeconds:undefined}:a;
 return directionIntent(directionSource,r,s)==='forward';
}
export function pathBearing(a,u){
 const dx=a.end[0]-a.start[0],dz=a.end[1]-a.start[1];
 let x=dx,z=dz;
 if(a.via){
   x+=(1-2*u)*(2*a.via[0]-a.start[0]-a.end[0]);
   z+=(1-2*u)*(2*a.via[1]-a.start[1]-a.end[1]);
 }
 if(Math.hypot(x,z)<1e-7){x=dx;z=dz;}
 return Math.hypot(x,z)>.005?Math.atan2(x,z)/rad:null;
}
export function pivotTime(a,entry){
 const bearing=pathBearing(a,0);
 if(bearing==null||entry>.015)return 0;
 const angle=Math.abs(signedAngle(bearing-a.start[2]));
 if(angle<=5)return 0;
 return Number.isFinite(a.turnSeconds)&&a.turnSeconds>0?a.turnSeconds:clamp(angle/210,.14,.93);
}
export function walkingYaw(a,sec,plan,sample){
 if(!plan.walkFacing)return null;
 const bearing=pathBearing(a,sample.pathU??sample.fraction);
 if(bearing==null)return null;
 const u=plan.pivot?smooth((sec-(plan.begin-plan.pivot))/plan.pivot):1;
 return a.start[2]+signedAngle(bearing-a.start[2])*u;
}
// 只有原文明确写“某人从左/右肩回望”才指定选肩。“摄影机越肩看”和另一人的回望
// 不给当前演员下指令。两次回望方向不同而没有点名被看者时，按位置解，不猜。
export function shoulderOrders(source,who,roles){
 if(!source||!who||!/[左右]肩/.test(source))return null;
 const names=roles.map(r=>r.name).filter(Boolean).sort((a,b)=>b.length-a.length);
 const orders=[];
 const movement=/(?:从|越过|经|朝|向)(左|右)肩(?:膀|头)?(?:的)?(?:上方|上|侧后方|后方|外侧|旁|侧)?(?:快速|迅速|短暂|猛地|悄悄|轻轻)?(?:回头[看望瞥]|回[看望瞥]|向后[看望瞥]|往后[看望瞥])/g;
 for(const sentence of source.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/g,'。').split(/[。！？；;!?\n]/)){
  for(const hit of sentence.matchAll(movement)){
   let subject=null;
   const before=sentence.slice(0,hit.index).split(/[，,]/).reverse();
   for(const raw of before){
    if(/镜头|摄影机|机位|过肩镜|取景|主观视角/.test(raw))break;
    const clause=raw.trim().replace(/^(?:【|\[|这时|此时|随后|这时候|与此同时|接着|然后|这一次|忽然|突然|再看)*/,'').trim();
    const owner=names.find(name=>clause.startsWith(name));
    if(owner){
     if(!/^(?:和|与|跟|、|：|:)/.test(clause.slice(owner.length)))subject=owner;
     break;
    }
    if(names.some(name=>clause.includes(name)))break;
   }
   if(subject!==who)continue;
   const after=sentence.slice(hit.index+hit[0].length).split(/[，,]/)[0];
   const target=names.find(n=>n!==who&&after.includes(n));
   // 舞台白模面朝 +Z、头顶 +Y，所以人体右侧 = 向前 × 向上 = 局部 −X。
   orders.push({target:roles.find(r=>r.name===target)?.id,side:hit[1]==='右'?-1:1});
  }
 }
 return orders.length?orders:null;
}
function orderedShoulder(orders,target){
 if(!orders)return 0;
 const named=orders.filter(item=>item.target===target),matched=named.length?named:orders.filter(item=>!item.target);
 return matched.length&&matched.every(item=>item.side===matched[0].side)?matched[0].side:0;
}
// 同一回望有时同时出现在注意力轨和模型生成的“右肩随回望转动”反应拍中。
// 只对明确属于此次动作、时间窗相交的自动拍去重，保留重心、侧倾与用户手调的反应。
export function resolveGlanceBeat(a,s,t,plan,beat){
 if(!plan.shoulderOrders?.length||a.manualAttention||!a.attention?.length||!a.poseCues?.length)return beat;
 const end=s.frames-1,frame=t*end;
 let yaw=beat.yaw,look=beat.look;
 for(const c of a.poseCues){
  if(c.link||c.manualDirection||!/(?:回[望看瞥]|回头(?:看|望|瞥)?|回首)/.test(c.name||''))continue;
  const weight=strength(c,frame);if(!weight)continue;
  const overlap=a.attention.some((g,i)=>{
   if(!g.target||!orderedShoulder(plan.shoulderOrders,g.target))return false;
   const prep=a.attention[i-1],begin=prep&&Math.abs(prep.yaw)>0&&(g.at-prep.at)*end<18?prep.at:g.at;
   const finish=a.attention[i+1]?.at??1;
   const started=c.signal+c.delay,ended=started+c.attack+c.hold+c.release;
   return ended>=begin*end-8&&started<=finish*end+7;
  });
  if(overlap){yaw-=weight*(c.yaw||0);look-=weight*(c.look||0);}
 }
 return {...beat,yaw,look};
}
// 取每一条注意力指令的生效时间，分别计算头和肩的响应。无论跳帧、倒放或离线逐帧导出，
// 结果只依赖于这一帧的角色位置，与上一次画面显示在哪一帧无关。
export function directedAttention(a,r,s,t,pose,plan,eye,eyeOf,continued=false,incoming=null){
 if(!directedHuman(a,r)||a.manualAttention||a.gaze?.length||!a.attention?.length)return null;
 const secs=Math.max(0,(s.frames-1)/24);
 const locked=a.manualBodyFacing||['manual','手动'].includes(a.directionMode);
 // 走完且站稳后才能转胯正对身后的人。刚减速的几帧延续回望，避免停车帧突然翻面。
 const planted=locked?0:plan.distance<=.04?1:plan.exit>0?0:smooth((t*secs-plan.begin-plan.time-.10)/.68);
 const anchored=planted<1;
 // 明确给出注意力节拍后，起幅使用导演在首帧摆下的脸和仰角。未到首拍时不能
 // 让旧 look 的终点提前演一次，也不能等新轨开始再突然回到水平。
 let face=incoming?signedAngle(incoming.faceYaw-pose.yaw):clamp(a.look?.[0]||0,-76,76);
 let pitch=incoming?.pitch??clamp(a.lookUp?.[0]||0,-48,65),body=0,shoulder=incoming?.shoulder??0;

 for(let i=0;i<a.attention.length;i++){
   const cue=a.attention[i];
   if(!Number.isFinite(cue.at)||cue.at>t||cue.at<0)continue;
   const target=cue.target&&cue.target!==a.actor?eyeOf(cue.target):null;
   let yaw=0,up=0;
   if(target){
     const dx=target[0]-eye[0],dy=target[1]-eye[1],dz=target[2]-eye[2],flat=Math.hypot(dx,dz);
     yaw=flat>.01?signedAngle(Math.atan2(dx,dz)/rad-pose.yaw):0;
     up=Math.atan2(dy,Math.max(.01,flat))/rad;
     // 跑者回望哪一边的肩膀，要在目标穿过正后方时保持稳定。只有目标真的
     // 绕到另一侧可见区域，才经前方顺滑换肩；从不让局部颈角从 +76° 跳成 -76°。
     const other=s.actions.find(v=>v.actor===cue.target);
     if(anchored&&other){
       const rx=other.start[0]-a.start[0],rz=other.start[1]-a.start[1];
       const entryYaw=plan.walkFacing?walkingYaw(a,cue.at*secs,plan,plan.frameAt(cue.at)):a.start[2];
       const worldRef=Math.atan2(rx,rz)/rad,firstRef=signedAngle(worldRef-(entryYaw??a.start[2]));
       // 转身前正面对着追者时，两点间约一丝角度的误差不能决定最终从哪侧回看。
       const ref=plan.pivot&&Math.abs(firstRef)<5?signedAngle(worldRef-(pathBearing(a,0)??entryYaw)):firstRef;
       const rear=smooth((Math.abs(yaw)-115)/48),hint=orderedShoulder(plan.shoulderOrders,cue.target);
       const natural=(1-rear)*clamp(yaw,-114,114)+rear*(ref>=0?114:-114);
       const nearBack=hint?smooth((Math.abs(yaw)-147)/12):0;
       const glance=natural+(hint*114-natural)*nearBack;
       yaw=glance+signedAngle(yaw-glance)*planted;
     }
   }else if(cue.release&&plan.pivot&&t*secs<plan.begin){
     // 转身时“看前路”对准即将行走的世界方向，不能把身体旋转速度再加到头的回正上。
     yaw=signedAngle((pathBearing(a,0)??pose.yaw)-pose.yaw);
   }else if(!cue.release){
     if(!Number.isFinite(cue.yaw)&&!Number.isFinite(cue.pitch))continue;
     yaw=clamp(cue.yaw||0,-160,160);up=clamp(cue.pitch||0,-55,68);
     // 旧导演稿有时将演员右肩预备写成正角，紧接着才给具体追者。明确同一回望的
     // 预备和目标统一肩侧；单独的侧看、房间内换人和已经手摆的角度按原值执行。
     const next=a.attention[i+1],hint=next?.target&&orderedShoulder(plan.shoulderOrders,next.target);
     if(yaw&&hint&&anchored&&(next.at-cue.at)*secs<=.75){
       const mark=eyeOf(next.target);
       if(mark&&Math.abs(signedAngle(Math.atan2(mark[0]-eye[0],mark[2]-eye[2])/rad-pose.yaw))>=150)yaw=Math.abs(yaw)*hint;
     }
   }
   const age=(t-cue.at)*secs;
   const settled=continued&&!incoming&&i===0&&cue.at===0;
   const travel=Math.max(Math.abs(signedAngle(yaw-face)),Math.abs(up-pitch));
   const minTurn=cue.release&&plan.pivot&&cue.at*secs<plan.begin?.66:.24;
   const headMix=settled?1:smooth(age/clamp(travel/195,minTurn,.92));
   const bodyMix=settled?1:smooth((age-.09)/(.23+Math.abs(signedAngle(yaw-body))/265));
   // 行进时胯朝路线，让肩和头承担回望；站定时再让身体带动大转向。
   const neckShare=clamp(yaw,-34,34)*(1-smooth((Math.abs(yaw)-145)/35));
   const hips=cue.target?(yaw-neckShare)*planted:0;
   const twist=clamp((yaw-hips)*.43,-38,38);
   body+=signedAngle(hips-body)*bodyMix;
   shoulder+=(twist-shoulder)*bodyMix;
   face+=(anchored?yaw-face:signedAngle(yaw-face))*headMix;
   pitch+=(up-pitch)*headMix;
 }
 return {yaw:pose.yaw+body,shoulder,faceYaw:pose.yaw+face,pitch};
}

// 只在已建立同一注意对象时跨剪点沿用；新目标仍从当下的头、肩方向转过去。
export function continuesAttention(p,s,a){
 if(typeof a.attentionCarry==='boolean')return a.attentionCarry;
 const before=p.shots[p.shots.indexOf(s)-1],first=a.attention?.[0];
 if(!before||before.scene!==s.scene||s.jumpCut||s.continuityBreak||first?.at!==0)return false;
 const previous=before.actions.find(v=>v.actor===a.actor);
 if(!previous?.directedPerformance||previous.manualAttention||previous.gaze?.length)return false;
 const last=previous.attention?.at(-1);
 return !!last&&['target','yaw','pitch','release'].every(k=>last[k]===first[k])&&
  (1-last.at)*(before.frames-1)/24>=.65;
}
