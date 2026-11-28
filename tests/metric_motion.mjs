import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const program=new URL('../程序/',import.meta.url);
const require=createRequire(new URL('package.json',program));
const result=await require('esbuild').build({stdin:{contents:`export {motion,conform} from './motion.js';
export {metricAudit} from './metric-audit.js';export {splitReaction,stageActor} from './reaction.js';export {perform} from './performance.js';export {directionIntent} from './direction-intent.js';
export {propTransfer,transferPhase} from './fixture-motion.js';`,resolveDir:fileURLToPath(program)},bundle:true,platform:'node',format:'esm',write:false});
const {metricAudit,conform,motion,splitReaction,stageActor,perform,directionIntent,propTransfer,transferPhase}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
const r={id:'car',name:'蓝车',profile:'赛车',accel:8,height:1.5};
const a={actor:'car',start:[0,0,90],end:[24,0,90],speed:1,entryMps:24,exitMps:24,enterMoving:true,leaveMoving:true,targetMps:24,action:'跑'};
const s={id:'S1',scene:'street',frames:24,focus:'car',actions:[a],cameras:[0,1].map(()=>({eye:[0,1,1],aim:[0,1,0],fov:50})),events:[]};
const next=structuredClone(s);next.id='S2';next.actions[0].start=[24,0,90];next.actions[0].end=[48,0,90];
const p={format:'stagecut/1',fps:24,roles:[r],sets:[{id:'street',blocks:[]}],shots:[s,next]};
assert.equal(motion(p,next,next.actions[0]).entry,24);
// 工作台实际切反应镜时，第一镜的最后曝光位置为23米，而下一镜在24米。
const split=splitReaction(p,0,13,'car');p.shots.splice(0,1,...split);
assert.ok(Math.abs(split[1].actions[0].end[0]-23)<1e-7);
assert.ok(Math.abs(motion(p,next,next.actions[0]).entry-24)<1e-7);
next.actions[0].start[1]=1;assert.equal(motion(p,next,next.actions[0]).entry,0);
next.actions[0].start=[25,0,90];assert.equal(motion(p,next,next.actions[0]).entry,0);
next.actions[0].start=[24,0,90];next.actions[0].end=[1,0,270];assert.equal(motion(p,next,next.actions[0]).entry,0);
const role={id:'one',profile:'人',height:1.7,name:'邮差',accel:3};
const move={actor:'one',start:[0,0,0],end:[.5,0,0],action:'跑',speed:1,targetMps:25};
const shot={id:'M',scene:'room',frames:120,actions:[move]};
const fixture={id:'desk',kind:'桌子',name:'长桌',x:0,y:0,z:0,w:2,h:.7,d:1,scale:1};
const project={format:'stagecut/1',fps:24,roles:[role],sets:[{id:'room',blocks:[fixture]}],shots:[shot]};
let report=metricAudit(project,shot);
assert.ok(report.issues.some(i=>i.code==='short-run'));
assert.ok(report.readings[0].stationarySeconds>3);assert.ok(report.readings[0].peakFrame>0);assert.ok(report.readings[0].peakMps<1.23);assert.ok(Math.abs(report.readings[0].meters-.5)<1e-7);
role.profile='自定义';assert.ok(metricAudit(project,shot).issues.some(i=>i.code==='unknown-profile'));
role.profile='人';move.takeKeys=[[0,0,0,0,0,0,0,0,0,0],[.01,.5,0,0,0,0,0,0,0,0],[1,.5,0,0,0,0,0,0,0,0]];
move.enterMoving=false;move.leaveMoving=false;
assert.ok(metricAudit(project,shot).issues.some(i=>i.code==='acceleration-distance'));
move.end=[2.5,0,0];assert.ok(Math.abs(motion(project,shot,move).distance-2.5)<1e-7);
move.teleport={frame:8};report=metricAudit(project,shot);assert.equal(report.readings[0].jumpMeters,2.5);assert.equal(report.issues.length,0);
// 镜长翻倍时，表面滑移峰速和动作秒数仍一致；不足以完成的短镜经排演自动留足帧。
shot.prop={name:'信封',slideStart:[-.5,0],slideEnd:[.5,0],at:.5};shot.events=[{kind:'滑动',target:'长桌',at:.5}];
shot.frames=12;assert.ok(metricAudit(project,shot).issues.some(i=>i.code==='prop-window'));
conform(project);assert.ok(shot.frames>=46);
let m=metricAudit(project,shot).readings.find(v=>v.kind.startsWith('道具'));
assert.ok(Math.abs(m.meters-2)<1e-7);let peak=m.peakMps;shot.frames*=2;
m=metricAudit(project,shot).readings.find(v=>v.kind.startsWith('道具'));
assert.ok(Math.abs(m.peakMps-peak)<.01);assert.ok(m.peakMps<=1.6);
assert.equal(propTransfer(2,'滑动',{motionSeconds:.6}),.6);
assert.equal(transferPhase(.5,.5,4,2),.5);
fixture.kind='其他';shot.fixtureKeys={desk:[[0,0,0,0,0,0,0],[1,2,0,0,0,0,0]]};
assert.ok(metricAudit(project,shot).issues.some(i=>i.code==='fixture-profile'));
fixture.maxMps=.1;assert.ok(metricAudit(project,shot).issues.some(i=>i.code==='fixture-speed'));
const realProp={object:'信封',kind:'道具·世界轨迹',meters:3,durationSeconds:2,meanMps:1.5,stationarySeconds:.5,peakFrame:20,peakMps:2};
const world=metricAudit(project,shot,realProp).readings.filter(r=>r.object==='信封');assert.deepEqual(world,[realProp]);
project.units='cm';assert.ok(metricAudit(project,shot).issues.some(i=>i.code==='units'));
console.log('通过：真实反应镜切点续速、断位/倒向刹停、逐帧米制路程、短程提速上限、显式瞬移、实录轨重算、跨镜长道具滑移、布景未知类型和单位核对');

// 强弯使贝塞尔参数与弧长比例显著不同；头朝向逐帧对照实际位置，而非首尾连线。
const blue={...r,name:'蓝车'},orange={...r,id:'orange',name:'橙车'};
const coast={...s,id:'C',source:'蓝车看见橙车突然甩尾，蓝车继续向前。',frames:140};
const driving={...a,entryMps:0,exitMps:0,start:[0,0,5],end:[16,4,135],via:[1,12],holdOut:.12};
const chase={...p,roles:[blue,orange],shots:[coast]};coast.actions=[driving];
assert.equal(directionIntent(driving,blue,coast),'forward');
assert.equal(directionIntent({...driving,actor:'orange'},orange,coast),'drift');
const road=motion(chase,coast,driving),pose=(t,act=driving)=>perform(act,blue,coast,t,road);
let worst=0;
for(let f=1;f<coast.frames-1;f++){
 const t=f/(coast.frames-1),before=pose(t-.0001).pos.position,after=pose(t+.0001).pos.position;
 if(Math.hypot(after[0]-before[0],after[2]-before[2])<1e-6)continue;
 const actual=Math.atan2(after[0]-before[0],after[2]-before[2])*180/Math.PI;
 worst=Math.max(worst,Math.abs(((pose(t).yaw-actual+540)%360)-180));
}
assert.ok(worst<.03);
assert.equal(pose(1).yaw,pose(.99).yaw);
assert.ok(Math.abs(Math.abs(pose(.37,{...driving,directionMode:'reverse'}).yaw-pose(.37).yaw)-180)<1e-7);
assert.equal(pose(1,{...driving,directionMode:'manual'}).yaw,135);
const divided=splitReaction(chase,0,48,blue.id);chase.shots=divided;
const sub=stageActor(chase,divided[1],divided[1].actions[0],.45);
const originalPhase=sub.t;
assert.ok(Math.abs(perform(sub.a,blue,sub.shot,sub.t,motion(sub.p,sub.shot,sub.a)).yaw-pose(originalPhase).yaw)<1e-5);
console.log('通过：弯道车头逐帧切线、倒车、停车、手动、对手漂移隔离、切反应镜承接原朝向');

// 角色用全名登记，镜头文字使用简称时，排演给出的两端车头仍是可用的方向证据。
{
 const van={id:'van',name:'物资运输车',height:1.8,profile:'汽车'};
 const shot={scene:'院内',frames:72,focus:'driver',source:'车渐渐停稳。',directorCamera:true};
 const reversing={actor:'van',action:'走',start:[0,0,90],end:[-2,0,90],speed:1};
 const still={actor:'van',action:'停留',start:[-2,0,90],end:[-2,0,90],speed:1,continuityExtra:true};
 shot.actions=[reversing];const next={...shot,actions:[still]};const p={roles:[van],shots:[shot,next]};
 const yaw=(s,a,t)=>perform(a,van,s,t,motion(p,s,a)).yaw;
 const difference=(a,b)=>Math.abs((a-b+540)%360-180);
 assert(difference(yaw(shot,reversing,1),yaw(next,still,0))<.001,'从倒车切停车不能翻头');
 assert(difference(yaw(shot,{...reversing,directionMode:'forward'},.5),-90)<.001,'手动指定前进优先');
 assert(difference(yaw(shot,{...reversing,end:[-2,0,-90]},.5),-90)<.001,'两端只有一端背向不足以判作倒车');
}
