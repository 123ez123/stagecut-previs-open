// 缓缓推车：拍摄必须落实导演写下的 3.5 秒，用实拍帧核对时间与距离。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const program=new URL('../程序/',import.meta.url),require=createRequire(new URL('package.json',program));
const built=await require('esbuild').build({stdin:{contents:"export {motion,conform,wheelPhase} from './motion.js';export {guardRevision} from './repair-history.js';",resolveDir:fileURLToPath(program)},bundle:true,platform:'node',format:'esm',write:false});
const {motion,conform,wheelPhase,guardRevision}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));

function hallway(){
 const make=actor=>({actor,action:'走',speed:1,start:[0,0,0],end:[0,2,0]});
 const roles=['阿禾','小推车'].map((name,i)=>({name,id:'r'+i,profile:'人',float:false,height:1.6}));
 const motions=roles.map(r=>({object:r.name,mode:'现实',distanceM:2,startSeconds:0,durationSeconds:3.5}));
 return {roles,shots:[{frames:96,actions:roles.map(r=>make(r.id)),directorCard:{seconds:4,previs:{motions}}}]};
}
function plans(p){
 const s=p.shots[0];return s.actions.map(a=>motion(p,s,a));
}
function assertPush(p){
 conform(p,{recordInitial:true,bindDirectorWindows:true});
 const s=p.shots[0],both=plans(p);
 for(const plan of both){
  assert.equal(plan.time,3.5);assert.equal(plan.begin,0);
  let last=plan.frameAt(0);
  for(let f=1;f<s.frames;f++){
   const next=plan.frameAt(f/(s.frames-1));
   assert(Math.abs(next.speed-last.speed)<=plan.acc/24+.00001);
   if(f<=84)assert(next.fraction>last.fraction,'抵达之前须持续移动');
   else assert.equal(next.speed,0);
   last=next;
  }
  assert(Math.abs(plan.frameAt(84/(s.frames-1)).fraction-1)<1e-6);
 }
 return both;
}
if(process.argv[2]){const saved=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));assertPush(saved.data||saved);}

let p=hallway();
// 原版工程重新打开不会自动重排，用户选择按导演单重新拍摄才绑定时间窗。
conform(p,{recordInitial:true});assert.equal(p.shots[0].actions[0].directorMotion,undefined);assert(plans(p)[0].time<2.1);
assertPush(p);
const reopened=JSON.parse(JSON.stringify(p));conform(reopened,{recordInitial:true});assert.equal(plans(reopened)[0].time,3.5);
p.shots[0].actions[0].speed=2;assert(plans(p)[0].time<2);assert.equal(plans(p)[1].time,3.5);
p.shots[0].actions[0].speed=1;p.shots[0].frames=144;assert(plans(p)[0].time<2.1);
p=hallway();p.shots[0].directorCard.previs.motions[0].startSeconds=.25;
conform(p,{recordInitial:true,bindDirectorWindows:true});assert.equal(plans(p)[0].begin,.25);assert.equal(plans(p)[0].time,3.5);
p.shots[0].actions[0].action='跑';assert.equal(plans(p)[0].begin,0);
p=hallway();p.shots[0].directorCard.previs.motions[0].durationSeconds=.1;
conform(p,{recordInitial:true,bindDirectorWindows:true});assert(plans(p)[0].time>1.9);
p=hallway();p.shots[0].frames=720;p.shots[0].directorCard.seconds=30;p.shots[0].directorCard.previs.motions[0].durationSeconds=29;
conform(p,{recordInitial:true,bindDirectorWindows:true});assert(plans(p)[0].time<2.1);
p=hallway();p.shots[0].directorCard.previs.motions.push({...p.shots[0].directorCard.previs.motions[0]});
conform(p,{recordInitial:true,bindDirectorWindows:true});assert.equal(p.shots[0].actions[0].directorMotion,undefined);
console.log('通过：推车逐帧持续3.5秒，手调、改剪点、多段与不可达时间均保留原运动规则。');

// 单镜重拍可以参照前后场，不得以一次重排改写旁边一个故意极短的镜头。
p=hallway();const neighbor=structuredClone(p.shots[0]);neighbor.frames=1;neighbor.id='已有剪点';p.shots.push(neighbor);
const before=JSON.stringify(neighbor);
conform(p,{onlyShot:p.shots[0],bindDirectorWindows:true});assert.equal(plans(p)[0].time,3.5);assert.equal(JSON.stringify(neighbor),before);
const original=p.shots[0],proposal=structuredClone(original);
original.frames=110;original.actions[0].speed=1.7;original.actions[0].targetMps=.9;
proposal.frames=142;proposal.actions[0].start[0]=2;proposal.actions[0].speed=.8;proposal.cameras=[{eye:[1,2,3]}];
const cameraOnly=guardRevision(original,proposal,{acting:false});
assert.deepEqual(cameraOnly.actions,original.actions);assert.equal(cameraOnly.frames,110);assert.deepEqual(cameraOnly.cameras,proposal.cameras);
const staging=guardRevision(original,proposal,{acting:true,timing:false});
assert.equal(staging.actions[0].start[0],2);assert.equal(staging.actions[0].speed,1.7);assert.equal(staging.actions[0].targetMps,.9);assert.equal(staging.frames,110);
const newTiming=guardRevision(original,proposal,{acting:true,timing:true});assert.equal(newTiming.frames,142);assert.equal(newTiming.actions[0].speed,.8);
original.actions[0].takeTiming={source:.2,play:.8};original.actions[0].takeKeys=[[0,0],[1,1]];
assert.throws(()=>guardRevision(original,proposal,{acting:true,timing:false}),/速度曲线/);
original.repairLocks={acting:true};const locked=guardRevision(original,proposal,{acting:true,timing:true});assert.deepEqual(locked.actions,original.actions);assert.equal(locked.frames,110);
console.log('通过：仅新插镜绑定，邻镜1帧剪点不变；纯摄影、原速与锁定表演独立受保护。');

// 前镜停稳后才切，下一镜先等半秒才继续。同一条直线也不能把停顿误判为连续走位。
p=hallway();
const next=structuredClone(p.shots[0]);p.shots.push(next);
for(const a of next.actions){a.start[1]=2;a.end[1]=4;}
for(const m of next.directorCard.previs.motions){m.startSeconds=.5;m.durationSeconds=3;}
conform(p,{bindDirectorWindows:true});
assert.equal(plans(p)[0].exit,0);assert.equal(plans(p)[0].time,3.5);
assert.equal(motion(p,next,next.actions[0]).entry,0);assert.equal(motion(p,next,next.actions[0]).begin,.5);

// 浮空物体原地上升。取实际曝光位置的高度，既不能停在原地，也不能重复叠加高度。
p=hallway();const a=p.shots[0].actions[0],r=p.roles[0];
r.float=true;r.lift=.8;a.end=[...a.start];a.groundLevels=[.1,.65];
p.shots[0].directorCard.previs.motions[0]={
 object:r.name,mode:'现实',startSeconds:.5,durationSeconds:2,distanceM:.55};
conform(p,{bindDirectorWindows:true});
const up=plans(p)[0];assert(Math.abs(up.distance-.55)<1e-9);assert.equal(up.begin,.5);
const height=t=>up.frameAt(t).position[1]+.1+.55*up.frameAt(t).fraction;
assert(Math.abs(height(0)-.9)<1e-7);assert(Math.abs(height(1)-1.45)<1e-7);
assert(height(.4)>.9&&height(.4)<1.45);

// 制动安排略短于物理最短时长时允许晚几帧停，但不能整条十秒镜都在爬行。
p=hallway();p.roles[0].profile='汽车';p.shots[0].frames=240;
p.shots[0].actions=[{actor:'r0',action:'走',speed:1,start:[0,0,0],end:[0,.7,0],enterMoving:true}];
p.shots[0].directorCard={seconds:10,previs:{motions:[{object:'阿禾',mode:'现实',startSeconds:0,durationSeconds:.7,distanceM:.7}]}};
conform(p,{bindDirectorWindows:true});const braking=plans(p)[0];
assert(braking.entry>0&&braking.time>.7&&braking.time<1.3);
assert.equal(braking.frameAt(.2).speed,0);

// 倒车接停车，直接打开后一镜时仍应读出前镜最后的轮辐方向。
const car=p.roles[0],reverse=p.shots[0].actions[0];
reverse.start=[0,0,180];reverse.end=[0,.7,180];
const park={...structuredClone(p.shots[0]),actions:[{actor:'r0',start:[0,.7,180],end:[0,.7,180],action:'站立'}]};
p.shots.push(park);conform(p);
const phase=wheelPhase(p,park,park.actions[0],car,motion(p,park,park.actions[0]),0,1);
assert(phase<0);assert.equal(phase,wheelPhase(p,p.shots[0],reverse,car,motion(p,p.shots[0],reverse),1,1));
