import {isSignalTransfer} from './signal-transfer.js';
import {frameMeter} from './metric-samples.js';
// 复核渲染器实际播放的帧间轨迹。表演源被剪过时，先取原表演的相位，不能直接量新镜头的首尾。
import catalog from './catalog.json';
import {motion} from './motion.js';
import {perform,physics} from './performance.js';
import {stageActor,stageSection} from './reaction.js';
import {fixturePose,inheritedFixture,prescribedSlide,transferPhase} from './fixture-motion.js';

const fps=24;
const validPoint=v=>Array.isArray(v)&&v.length>=3&&v.slice(0,3).every(Number.isFinite);
const positive=v=>Number.isFinite(v)&&v>0;
const meters=v=>v.toFixed(2)+' 米';
const speed=v=>v.toFixed(2)+' 米/秒';

function sampleFrames(frames,at){
 const meter=frameMeter(fps);
 for(let i=0;i<frames;i++){
   const pt=at(i/Math.max(1,frames-1));
   if(!validPoint(pt))return null;
   meter.add(i,pt);
 }
 return meter.reading();
}

export function metricAudit(p,s,renderedProp){
 const issues=[],readings=[];
 const add=(severity,code,object,message)=>issues.push({severity,code,object,message});
 // stagecut/1 的 x、y、z、w、h、d 一向以米保存。裸数据或显式写了别的单位须核定。
 if((p.units&&p.units!=='m')||(!p.units&&p.format!=='stagecut/1')||(p.fps&&p.fps!==fps)){
   add('check','units',s.name||s.id,'核对空间单位和帧率；工作台按米、秒和 24 帧/秒播放。');
 }
 for(const action of s.actions||[]){
   const role=p.roles.find(r=>r.id===action.actor);
   const name=role?.name||action.actor;
   if(!role||!validPoint(action.start)||!validPoint(action.end)){
     add('repair','metric-input',name,'动作缺少已登记的主体或有效米制起止坐标。');continue;
   }
   const first=stageActor(p,s,action,0),last=stageActor(p,s,action,1),a=first.a;
   if(a.teleport){
     readings.push({object:name,kind:'瞬移',meters:0,meanMps:0,peakMps:0,durationSeconds:(s.frames-1)/fps,
       stationarySeconds:Math.max(0,s.frames-1-(a.teleport.frame>0&&a.teleport.frame<s.frames?1:0))/fps,peakFrame:0,
       jumpMeters:Math.hypot(a.end[0]-a.start[0],a.end[1]-a.start[1])});
     continue;
   }
   const plan=motion(first.p,first.shot,a);
   const m=sampleFrames(s.frames,t=>{
     const pose=perform(a,role,first.shot,first.t+(last.t-first.t)*t,plan);
     const [x,y,z]=pose.pos.position;return [x,y+pose.altitude,z];
   });
   if(!m){add('repair','metric-input',name,'播放轨迹中出现非数值坐标。');continue;}
   readings.push({object:name,kind:a.rideOn?'随载具':'角色',...m});
   if(a.rideOn||m.meters<.01)continue;
   if(!Object.hasOwn(catalog.profiles,role.profile||'')){
     add('check','unknown-profile',name,'已有逐帧位移，角色尚未指定物理类型；请核对全局移动参数。');continue;
   }
   const profile=physics(role);
   if(!a.jumpHeight&&!role.float&&role.profile!=='幻想'&&m.peakGround>Math.max(profile.cap,role.runMps||0,a.targetMps||0)*1.12){
     add('check','reference-speed',name,'逐帧峰速 '+speed(m.peakGround)+' 超出当前角色速度参考，请核对设定。');
   }
   // 弹性只影响轮廓。若身体仍在地面运动，挤压伸展不豁免平移。只在明确声明的加速度和静止边界下判为违约。
   if(!a.jumpHeight&&!role.float&&!action.takeWindow&&positive(role.accel)&&a.takeKeys?.length>1){
     const rests=(a.enterMoving===false?1:0)+(a.leaveMoving===false?1:0);
     const ceiling=rests?Math.sqrt(2*role.accel*m.groundDistance/rests):Infinity;
     if(m.peakGround>ceiling*1.05+.08)add('repair','acceleration-distance',name,
       '按已设 '+role.accel+' 米/秒² 和静止边界，'+meters(m.groundDistance)+' 内峰速最多 '+speed(ceiling)+'，实际达到 '+speed(m.peakGround)+'。');
   }
   if(!a.takeKeys?.length&&!a.jumpHeight&&positive(a.targetMps)&&a.targetMps>plan.peak*1.35+.3&&m.groundDistance>.02){
     add('check','short-run',name,'目标 '+speed(a.targetMps)+'，本段 '+meters(m.groundDistance)+' 的实际峰速为 '+speed(m.peakGround)+'。');
   }
 }
 const first=stageSection(p,s,0,'scene'),last=stageSection(p,s,1,'scene'),shot=first.shot;
 const phase=t=>first.t+(last.t-first.t)*t;
 const set=p.sets?.find(v=>v.id===s.scene);
 for(const f of set?.blocks||[]){
   const keys=shot.fixtureKeys?.[f.id]||inheritedFixture(first.p,shot,f.id);
   if(!keys?.length)continue;
   if(keys.some((k,i)=>!Array.isArray(k)||k.length<4||!Number.isFinite(k[0])||!validPoint(k.slice(1))||(i&&k[0]<=keys[i-1][0]))){
     add('repair','fixture-keys',f.name,'布景关键帧需要可排序的独立时刻和三个米制坐标。');continue;
   }
   const m=sampleFrames(s.frames,t=>fixturePose(keys,phase(t)).slice(1,4));
   if(!m)continue;
   readings.push({object:f.name,kind:'布景',...m});
   if(m.meters>.01&&f.kind==='其他'&&!(positive(f.targetMps)||positive(f.maxMps))){
     add('check','fixture-profile',f.name,'未指定此类移动布景的速度参考，实测 '+meters(m.meters)+'、峰值 '+speed(m.peakMps)+'。');
   }
   if(positive(f.maxMps)&&m.peakMps>f.maxMps*1.02+.02){
     add('repair','fixture-speed',f.name,'布景超过已设速度上限 '+speed(f.maxMps)+'，实测 '+speed(m.peakMps)+'。');
   }
 }
 const slide=prescribedSlide(p,shot);
 if(slide){
   const seconds=(shot.frames-1)/fps;
   const m=sampleFrames(s.frames,t=>[slide.meters*transferPhase(phase(t),slide.anchor,seconds,slide.seconds),0,0]);
   if(m)readings.push({object:shot.prop.name,kind:'道具·相对表面',...m});
   if(seconds+.5/fps<slide.seconds)add('repair','prop-window',shot.prop.name,'道具移动 '+meters(slide.meters)+' 需要 '+slide.seconds.toFixed(2)+' 秒，镜内只有 '+seconds.toFixed(2)+' 秒。');
 }
 if(isSignalTransfer(p,shot)){
   readings.push({object:shot.prop.name||'信号',kind:'通信信号',meters:0,peakMps:0,meanMps:0,
      durationSeconds:0,stationarySeconds:0,peakFrame:Math.round((shot.prop.at??.5)*(s.frames-1))});
 }else if(renderedProp){
   // 审片已经逐帧量到了持物或滑动物件的世界坐标，优先显示这份实测。
   const i=readings.findIndex(v=>v.object===renderedProp.object&&v.kind==='道具·相对表面');
   if(i>=0)readings.splice(i,1);
   readings.push(renderedProp);
   const miss=renderedProp.unfinishedTransfer;
   if(miss&&!issues.some(n=>n.code==='prop-window'&&n.object===renderedProp.object)){
     add('repair','prop-window',renderedProp.object,'米制移动 '+meters(miss.meters)+' 需要 '+miss.neededSeconds.toFixed(2)+' 秒，镜尾仍未就位；本镜可用 '+miss.availableSeconds.toFixed(2)+' 秒。');
   }
 }
 return {readings,issues};
}
