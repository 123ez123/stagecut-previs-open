// 预演器和导出用同一个逐帧声场。振荡相位、脚步里程与环境底声跨剪点延续。
import {motion} from './motion.js';
export const soundRate=24000;
const tau=2*Math.PI,spf=soundRate/24;
const cycle=new Float32Array(4096);
for(let i=0;i<cycle.length;i++)cycle[i]=Math.sin(tau*i/cycle.length);
const sin=turn=>cycle[Math.floor(turn*4096)&4095];
const noise=new Float32Array(65536);
let seed=19783,low=0;
for(let i=0;i<noise.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;low=.91*low+.09*(seed/2147483648-1);noise[i]=low;}
const sceneKey=id=>Array.from(id).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0)%65536;
function activeSound(p,s,a){
 const r=p.roles.find(r=>r.id===a.actor),m=motion(p,s,a);
 if(!['赛车','汽车'].includes(r.profile)&&(r.float||!m.distance||!['跑','走','跳越'].includes(a.action)))return null;
 return {car:['赛车','汽车'].includes(r.profile),jump:a.action==='跳越',plan:m,offset:sceneKey(r.id)%13};
}
export function acousticTimeline(p){
 let frames=0,mileage=new Map(),prevScene=null,cues=[],steps=new Map();
 return p.shots.map(s=>{
  if(p.audioMode==="dialogue-only"){const entry={shot:s,start:frames,dialogueOnly:true};frames+=s.frames;return entry;}
  if(s.scene!==prevScene){mileage=new Map();steps=new Map();cues=[];prevScene=s.scene;}
  const actors=[];
  for(const a of s.actions){
   const v=activeSound(p,s,a);if(!v)continue;
   v.stride=.82+Math.min(.66,v.plan.peak*.10);v.previousStep=steps.get(a.actor)||0;
   steps.set(a.actor,v.previousStep+v.plan.distance/v.stride);
   v.origin=mileage.get(a.actor)||0;mileage.set(a.actor,v.origin+v.plan.distance);actors.push(v);
  }
  const now=(s.soundCues||[]).map(c=>({kind:c.kind,sec:(frames+Math.round(c.at*(s.frames-1)))/24}));
  for(const e of s.events||[])if(['损坏','取物','滑动','放下'].includes(e.kind))now.push({kind:e.kind,sec:(frames+Math.round(e.at*(s.frames-1)))/24});
  cues=cues.filter(c=>c.sec+.9>frames/24).concat(now);
  const set=p.sets.find(x=>x.id===s.scene),item={shot:s,actors,start:frames,salt:sceneKey(s.scene),outside:!!set.road||/外景|室外|街道/.test(set.name),cues:[...cues]};
  frames+=s.frames;return item;
 });
}
function cueSample(kind,t,n){
 if(t<0||t>.8)return 0;
 if(kind==='铃声')return .29*Math.exp(-6*t)*(sin(760*t)+.28*sin(1812*t));
 if(kind==='取物')return .14*Math.exp(-22*t)*(sin(1360*t)+.35*sin(2130*t));
 if(kind==='损坏')return .65*Math.exp(-10*t)*(n*2+.45*sin(74*t));
 if(kind==='滑动')return .36*Math.exp(-8*t)*n;
 return .25*Math.exp(-25*t)*(sin((105-90*t)*t)+.7*n);
}
export function renderBed(desc,first,count){
 const out=new Float32Array(count*spf),{shot,actors,start,salt,outside,cues}=desc;
 if(desc.dialogueOnly)return out;
 for(let f=0;f<count;f++){
  const frame=first+f,abs=start+frame,t0=abs/24;
  const here=actors.map(a=>{
   const denom=Math.max(1,shot.frames-1),v=a.plan.frameAt(frame/denom),w=frame===shot.frames-1?a.plan.at(1):a.plan.frameAt((frame+1)/denom);
   return {a,dist:a.origin+a.plan.distance*v.fraction,step:(w.fraction-v.fraction)*a.plan.distance/spf,speed:(w.speed+v.speed)*.5};
  });
  const nearby=cues.filter(c=>c.sec<t0+1/24&&c.sec+.8>t0);
  for(let j=0;j<spf;j++){
   const sample=abs*spf+j,t=sample/soundRate,n=noise[(sample+salt)&65535];
   let v=outside?.19*n+.011*sin(42*t):.075*n+.017*sin(100*t)+.008*sin(197*t);
   for(const {a,dist,step,speed} of here){
    const metres=dist+j*step;
    if(a.car){
     // 发动机相位由时间和累计里程决定，切换摄影机时不会从怠速重启。
     const phase=t*(40+a.offset*.39)+metres*2.15+a.offset;
     v+=(.045+.042*Math.min(1,speed/24))*(sin(phase)+.6*sin(2*phase)+.32*sin(3*phase)+.17*sin(6*phase))+.13*Math.min(1,speed/24)*n;
    }else if(speed>.14&&!a.jump){
     const stride=a.stride,phase=((metres-a.origin)/stride+a.previousStep+a.offset*.31)%1;
     const elapsed=phase*stride/speed;
     if(elapsed<.14)v+=.26*Math.min(1,speed)*Math.exp(-27*elapsed)*(sin((93-55*elapsed)*elapsed)+n*.9);
    }
   }
   for(const cue of nearby)v+=cueSample(cue.kind,t-cue.sec,n);
   out[f*spf+j]=Math.max(-.9,Math.min(.9,v));
  }
 }
 return out;
}
