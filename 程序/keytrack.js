// 连续表演的采样按帧边界存储。每行依次是相位、X、Z、高度、朝向、前倾、侧倾、视线、仰角、握把程度。
// 用相对于首尾插值的残差保留中途表演；在编辑器拖动首尾点或调角度后，整条曲线仍能随之修改。
const mix=(a,b,t)=>a+(b-a)*t;
export function keySample(a,u,timing=a.takeTiming){
 if(timing&&timing.source>0&&timing.source<1&&timing.play>0&&timing.play<1){
  // 一个时间钉：原来的动作点 source 改在 play 到达。两段三次曲线在钉点速度相同，
  // 时间始终向前；首尾坐标及帧长保留，台词和剪点无需重排。
  const left=u<=timing.play,x=left?0:timing.play,y=left?0:timing.source;
  const dx=left?timing.play:1-x,dy=left?timing.source:1-y,ratio=dy/dx;
  const joint=Math.min(1,timing.source/timing.play,(1-timing.source)/(1-timing.play));
  const m0=left?Math.min(1,2*ratio):joint,m1=left?joint:Math.min(1,2*ratio),q=(u-x)/dx;
  u=y+dy*q*q*(3-2*q)+dx*q*(1-q)*(m0*(1-q)-m1*q);
 }
 const k=a.takeKeys;let lo=0,hi=k.length-1;
 while(hi-lo>1){const m=(lo+hi)>>1;if(k[m][0]<=u)lo=m;else hi=m;}
 const v=k[lo],w=k[hi],q=Math.max(0,Math.min(1,(u-v[0])/(w[0]-v[0]||1)));
 const out=v.map((n,i)=>mix(n,w[i],q));
 function adjust(i,start,end){out[i]+=mix(start-k[0][i],end-k.at(-1)[i],u);}
 adjust(1,a.start[0],a.end[0]);adjust(2,a.start[1],a.end[1]);adjust(4,a.start[2],a.end[2]);
 if(a.lean)adjust(5,...a.lean);if(a.bank)adjust(6,...a.bank);if(a.editTakeGaze){if(a.look)adjust(7,...a.look);if(a.lookUp)adjust(8,...a.lookUp);}
 return out;
}
export function takeFrameSample(shot,a,t){
 // 采用已曝光的帧编号。最后显示的是 N−1 帧，N 帧的数学边界接到下一镜。
 // 骑手的录制姿势随载具的动作点走。已有独立调速的骑手保留自己的表演节拍。
 const carrier=a.rideOn&&shot.actions.find(v=>v.actor===a.rideOn.actor);
 return keySample(a,t*(shot.frames-1)/shot.frames,a.takeTiming??carrier?.takeTiming);
}
export function takeMotion(s,a){
 const keys=a.takeKeys,sec=s.frames/24;
 function at(t){const k=keySample(a,t),dt=1/Math.max(1,s.frames),left=Math.max(0,t-dt),right=Math.min(1,t+dt),p=keySample(a,left),q=keySample(a,right);return {position:[k[1],k[3],k[2]],fraction:t,speed:Math.hypot(q[1]-p[1],q[2]-p[2],q[3]-p[3])/Math.max(1e-8,(right-left)*sec)};}
 let distance=0,peak=0;
 // 用户拖动了已采样表演的首尾位置后，面板也要量编辑后的空间曲线。
 if(!a.takeTiming){
   const first=keys[0],last=keys.at(-1);
   const dx=(a.end[0]-last[1])-(a.start[0]-first[1]),dz=(a.end[1]-last[2])-(a.start[1]-first[2]);
   for(let i=1;i<keys.length;i++){
     const b=keys[i],v=keys[i-1],du=b[0]-v[0],dt=du*sec;
     const d=Math.hypot(b[1]-v[1]+du*dx,b[2]-v[2]+du*dz,b[3]-v[3]);
     distance+=d;if(dt>0)peak=Math.max(peak,d/dt);
   }
 }else{
   let last=at(0).position;
   for(let f=1;f<=s.frames;f++){const cur=at(f/s.frames).position,d=Math.hypot(...cur.map((v,i)=>v-last[i]));distance+=d;peak=Math.max(peak,d*24);last=cur;}
 }
 return {at,frameAt:t=>at(t*(s.frames-1)/s.frames),distance,seconds:sec,time:sec,begin:0,minFrames:1,peak,acc:0,entry:at(0).speed,exit:at(1).speed,label:'连续表演',cap:peak};
}
