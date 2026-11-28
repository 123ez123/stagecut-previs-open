// 转弯由两段二次曲线拼接。检查剪点每侧的速度以及逐帧的物理可达性。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const program=new URL('../程序/',import.meta.url),require=createRequire(new URL('package.json',program));
const built=await require('esbuild').build({stdin:{contents:"export {motion,conform} from './motion.js';",resolveDir:fileURLToPath(program)},bundle:true,platform:'node',format:'esm',write:false});
const {motion,conform}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const role={id:'car',name:'蓝车',profile:'赛车',height:1.45,lift:0,float:false,accel:7};
const action=(start,end,via)=>({actor:'car',action:'跑',speed:1,targetMps:24,start:[...start,90],end:[...end,90],via});
const left=action([-20,0],[0,10],[-7,10]),right=action([0,10],[20,0],[7,10]);
const shot=(id,a)=>({id,scene:'course',actions:[a],frames:96,dialogue:[]});
let p={roles:[role],shots:[shot('A',left),shot('B',right)]};
const plans=()=>p.shots.map(s=>motion(p,s,s.actions[0]));
left.exitMps=4;conform(p);let [u,v]=plans();
assert.equal(u.exit,4);assert.equal(v.entry,4);assert(u.frameAt(1).speed>3.95);assert.equal(v.at(0).speed,4);
const gap=v.frameAt(0).position[0]-u.frameAt(1).position[0];assert(gap>.14&&gap<.19);
right.via=[0,17];[u,v]=plans();assert.equal(u.exit,0);assert.equal(v.entry,0);
right.via=[7,10];right.start=[1,10,90];[u,v]=plans();assert.equal(u.exit,0);assert.equal(v.entry,0);
right.start=[0,10,90];left.exitMps=80;right.entryMps=2;[u,v]=plans();assert.equal(u.exit,2);assert.equal(v.entry,2);
// 极短的相邻动作如果需要停车，前一镜不能在最后一帧交来不可刹停的车速。
p={roles:[role],shots:[shot('A',action([-20,0],[0,0])),shot('B',action([0,0],[.08,0]))]};
p.shots[0].actions[0].exitMps=24;p.shots[1].frames=2;p.shots[1].actions[0].leaveMoving=false;
conform(p);[u,v]=plans();assert.equal(u.exit,v.entry);assert(v.entry<=Math.sqrt(2*7*.08)+1e-9);
console.log('通过：弯道剪点速度一致，断位、急转、相反请求以及短距刹停均限制实际车速。');
// 48米是0→90km/h在7m/s²下可以达到的。下一镜两端90km/h，但其平均车速更低。
const sprinter=action([0,0],[48,0]),rolling=action([48,0],[138,0]);
Object.assign(sprinter,{targetMps:25,entryMps:0,exitMps:25});
Object.assign(rolling,{targetMps:25,entryMps:25,exitMps:25});
p={roles:[role],shots:[{...shot('起步',sprinter),frames:101},{...shot('收速后拉回',rolling),frames:114}]};
conform(p);[u,v]=plans();
assert.deepEqual([u.entry,u.exit,v.entry,v.exit],[0,25,25,25]);assert.deepEqual(p.shots.map(s=>s.frames),[101,114]);
for(const [s,plan] of [[p.shots[0],u],[p.shots[1],v]]){
 let prior=plan.at(0),priorT=0,lowest=Infinity;
 for(let f=1;f<=s.frames;f++){
  const phase=f/s.frames,t=phase*plan.seconds,sample=plan.at(phase),dt=t-priorT;
  assert(Math.abs(sample.speed-prior.speed)<=7*dt+1e-6);
  const dist=sample.position[0]-prior.position[0];assert(dist>0);
  assert(Math.abs(dist/dt-(prior.speed+sample.speed)/2)<.16);
  lowest=Math.min(lowest,sample.speed);prior=sample;priorT=t;
 }
 assert(Math.abs(prior.position[0]-s.actions[0].end[0])<1e-6);assert.equal(Math.round(prior.speed),25);
 if(s===p.shots[1])assert(lowest<21);
}
console.log('通过：48米起步到90km/h，两端90的90米镜头逐帧减速回升，无末尾空跑和速度跳变。');
