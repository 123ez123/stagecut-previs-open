import {Vector3,QuadraticBezierCurve3} from 'three';

export function cameraPathMode(s){
 return s.cameraPath || (s.move==='绕拍'?'绕主体':'直线');
}
export const defaultRampPercent=25;
function rampDistance(time,duration){
 // 速度从零按余弦曲线升到巡航速度；积分后得到该时刻走过的路程。
 return (time-duration*Math.sin(Math.PI*time/duration)/Math.PI)/2;
}
function customProgress(s,u){
 const rise=(s.camRisePct??defaultRampPercent)/100,fall=(s.camFallPct??defaultRampPercent)/100;
 const distance=1-(rise+fall)/2;
 if(u<rise)return rampDistance(u,rise)/distance;
 if(u>1-fall)return 1-rampDistance(1-u,fall)/distance;
 return (u-rise/2)/distance;
}
export function cameraProgress(s,t){
 const start=s.camHoldIn||0,end=s.camHoldOut||0;
 const u=Math.max(0,Math.min(1,(t-start)/Math.max(.000001,1-start-end)));
 switch(s.camEase){
  case '自定义': return customProgress(s,u);
  case '匀速': return u;
  case '渐快': return u*u;
  case '渐慢': return 1-(1-u)**2;
  case '缓入缓出': return u*u*u*(u*(6*u-15)+10);
  default: return u*u*(3-2*u); // 未指定曲线的旧工程与原来的「平滑」都沿用原来的速度。
 }
}
export function manualCameraMove(s){
 // 原来的自动导演镜头经常带着匀速设定。首次手动改机位启用缓入缓出，保留主动选择的速度。
 if(!s.cameraEaseChosen&&(!s.camEase||s.camEase==='匀速'||s.camEase==='平滑'))s.camEase='缓入缓出';
}
export function initialBend(s){
 const [a,b]=s.cameras;
 let dx=b.eye[0]-a.eye[0],dz=b.eye[2]-a.eye[2];
 const distance=Math.hypot(dx,dz);
 if(distance<.001){dx=a.aim[0]-a.eye[0];dz=a.aim[2]-a.eye[2];}
 const len=Math.hypot(dx,dz),amount=Math.max(1,distance*.25);
 return len>.001?[dz/len*amount,0,-dx/len*amount]:[amount,0,0];
}
export function pathMiddle(s){
 const [a,b]=s.cameras,offset=s.cameraBend||initialBend(s);
 return a.eye.map((v,i)=>(v+b.eye[i])*.5+offset[i]);
}
const curves=new WeakMap();
function pathCurve(s){
 const [a,b]=s.cameras,m=pathMiddle(s),hash=[...a.eye,...b.eye,...m].join('/');
 const cached=curves.get(s);if(cached?.hash===hash)return cached.curve;
 // 用户拖的是轨迹经过的中间点；贝塞尔控制柄须放在中点偏移的两倍处。
 const control=m.map((v,i)=>2*v-(a.eye[i]+b.eye[i])*.5);
 const curve=new QuadraticBezierCurve3(new Vector3(...a.eye),new Vector3(...control),new Vector3(...b.eye));
 curves.set(s,{hash,curve});return curve;
}
export function cameraEye(s,u,out){
 const [a,b]=s.cameras,mode=cameraPathMode(s);
 // 按弧长而非贝塞尔参数取样，保证拉弯路径以后速度曲线仍然生效。
 if(mode==='曲线')return pathCurve(s).getPointAt(u,out);
 if(mode==='绕主体'){
  const ax=a.eye[0]-a.aim[0],az=a.eye[2]-a.aim[2],bx=b.eye[0]-b.aim[0],bz=b.eye[2]-b.aim[2];
  const start=Math.atan2(ax,az),sweep=Math.atan2(bx,bz)-start;
  const angle=start+u*Math.atan2(Math.sin(sweep),Math.cos(sweep));
  const r=(1-u)*Math.hypot(ax,az)+u*Math.hypot(bx,bz);
  return out.set((1-u)*a.aim[0]+u*b.aim[0]+Math.sin(angle)*r,(1-u)*a.eye[1]+u*b.eye[1],(1-u)*a.aim[2]+u*b.aim[2]+Math.cos(angle)*r);
 }
 return out.set(...a.eye.map((v,i)=>v+(b.eye[i]-v)*u));
}
