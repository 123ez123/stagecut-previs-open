import {isSignalTransfer} from './signal-transfer.js';
// 数组沿用工程原有格式：[镜内进度、左右、高度、前后、俯仰、偏航、侧倾]，位置单位米。
export function fixturePose(keys,t){
 if(!keys?.length)return [t,0,0,0,0,0,0];
 const hi=keys.findIndex(k=>k[0]>=t);
 if(hi<0)return [t,...keys.at(-1).slice(1)];
 if(hi===0)return [t,...keys[0].slice(1)];
 const a=keys[hi-1],b=keys[hi],u=(t-a[0])/(b[0]-a[0]||1);
 return [t,...a.slice(1).map((v,i)=>v+(b[i+1]-v)*u)];
}
export function inheritedFixture(project,shot,id){
 let at=project.shots.indexOf(shot);
 if(at<0)at=project.shots.findIndex(s=>s.id===shot.id);
 for(let i=at-1;i>=0&&project.shots[i].scene===shot.scene;i--){
  const prior=project.shots[i],keys=prior.fixtureKeys?.[id];
  if(keys?.length)return prior.fixtureCarry?.includes(id)?[[0,...keys.at(-1).slice(1)]]:null;
 }
 return null;
}
export function setFixtureKey(project,shot,id,frame,xyz,carry){
 const t=frame/Math.max(1,shot.frames-1);
 const previous=shot.fixtureKeys?.[id]||inheritedFixture(project,shot,id);
 const pose=fixturePose(previous,t);
 const keys=(shot.fixtureKeys?.[id]||[]).filter(k=>Math.round(k[0]*(shot.frames-1))!==frame);
 if(!keys.length&&t>0)keys.push(fixturePose(previous,0));
 keys.push([t,...xyz,...pose.slice(4)]);keys.sort((a,b)=>a[0]-b[0]);
 (shot.fixtureKeys??={})[id]=keys;
 shot.fixtureCarry=(shot.fixtureCarry||[]).filter(x=>x!==id);if(carry)shot.fixtureCarry.push(id);
}

// 从静止出发再停稳的道具采用三次缓动。峰速为 1.5d/T，最大加速度为 6d/T²。
// 默认数值是轻型手持道具的排演参数；作者写了实际用时或速度时优先采用。
export function propTransfer(distance,kind,prop={}){
 const sliding=kind==='滑动';
 const speed=prop.targetMps>0?prop.targetMps:sliding?1.6:1.2;
 const accel=prop.accel>0?prop.accel:sliding?5:4;
 return prop.motionSeconds>0?prop.motionSeconds:Math.max(1.5*distance/speed,Math.sqrt(6*distance/accel));
}
export function transferPhase(t,anchor,shotSeconds,seconds){
 if(seconds<1e-8)return t>=anchor?1:0;
 // 镜头够长时使动作中点对准指定节拍。距离过长时不会强行压缩成不可能的速度。
 const begin=Math.max(0,Math.min(shotSeconds-seconds,anchor*shotSeconds-seconds/2));
 const u=Math.max(0,Math.min(1,(t*shotSeconds-begin)/seconds));
 return u*u*(3-2*u);
}
export function prescribedSlide(p,shot){
 const prop=shot.prop;
 if(isSignalTransfer(p,shot)||!prop?.slideStart||!prop.slideEnd||prop.restOn)return null;
 const ev=shot.events?.find(e=>e.kind==='滑动');
 const f=ev&&p.sets?.find(v=>v.id===shot.scene)?.blocks?.find(b=>b.name===ev.target);
 if(!f)return null;
 const d=Math.hypot((prop.slideEnd[0]-prop.slideStart[0])*f.w*f.scale,(prop.slideEnd[1]-prop.slideStart[1])*f.d*f.scale);
 return {meters:d,seconds:propTransfer(d,'滑动',prop),anchor:ev.at};
}
