// 量实际 Three.js 面片朝前的法线，避免数学上“看对了”而舞台里的头朝下或背对目标。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const program=new URL('../程序/',import.meta.url);
const require=createRequire(new URL('package.json',program));
const {outputFiles}=await require('esbuild').build({stdin:{resolveDir:fileURLToPath(program),contents:`
 export {directedAttention,continuesAttention,shoulderOrders,resolveGlanceBeat} from './human-facing.js';
 export {aimHumanRig} from './human-rig.js'; export {perform} from './performance.js';
 export {Stage} from './stage.js'; export {motion,conform} from './motion.js';export {bridgeCuts} from './continuity.js';export {Group,Vector3} from 'three';`},
 bundle:true,platform:'node',format:'esm',write:false});
const {directedAttention,continuesAttention,shoulderOrders,resolveGlanceBeat,aimHumanRig,perform,motion,conform,bridgeCuts,Stage,Group,Vector3}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const actor=(id,x,z)=>({actor:id,action:'停留',start:[x,z,0],end:[x,z,0],directedPerformance:true});
const roles=['主持','甲','乙','丙','丁'].map((id,i)=>({id,name:id,profile:'人',height:1.55+i*.08}));
const [lead,left,right,back,away]=[actor('主持',0,0),actor('甲',-2,2),actor('乙',2,3),actor('丙',.1,-2),actor('丁',3,-1)];
const s={scene:'室内',frames:192,actions:[lead,left,right,back,away],dialogue:[]},p={roles,shots:[s]};
const beat={yaw:0,look:0,pitch:0},up=new Vector3(0,1,0),rad=Math.PI/180;
function sample(a,t,applyBeat=beat){
 const role=roles.find(r=>r.id===a.actor),plan=motion(p,s,a),pose=perform(a,role,s,t,plan);
 const eyeOf=id=>{
  const b=s.actions.find(it=>it.actor===id),r=roles.find(it=>it.id===id);
  const [x,y,z]=motion(p,s,b).frameAt(t).position;
  return [x,y+r.height*.86,z];
 };
 const eye=eyeOf(a.actor),direction=directedAttention(a,role,s,t,pose,plan,eye,eyeOf);
 const n={p:new Group(),body:new Group(),head:new Group()};n.p.add(n.body);n.body.add(n.head);
 n.p.rotation.y=pose.yaw*rad;n.body.rotation.x=6*rad;n.body.rotation.z=4*rad;
 if(direction)aimHumanRig(n,direction,applyBeat);
 const forward=n.head.getWorldDirection(new Vector3()),neck=Math.abs(n.head.rotation.y/rad);
 const alignment=id=>forward.dot(new Vector3(...eyeOf(id)).sub(new Vector3(...eye)).normalize());
 return {pose,plan,eye,direction,forward,neck,n,alignment};
}
lead.attention=[{at:0,target:'甲'},{at:.22,target:'乙'},{at:.46,target:'丙'},{at:.69,pitch:49},{at:.88,release:true}];
for(const [phase,id] of [[.18,'甲'],[.43,'乙'],[.66,'丙']])assert.ok(sample(lead,phase).alignment(id)>.9999,id);
assert.ok(Math.abs(sample(lead,.85).forward.angleTo(up)/rad-41)<.01);
assert.ok(sample(lead,.99).forward.z>.9999);
const behindEarly=sample(lead,.469);assert.ok(Math.abs(behindEarly.direction.yaw)<85);
for(let f=0;f<s.frames;f++)assert.ok(sample(lead,f/(s.frames-1)).neck<=76.0001);
assert.deepEqual(sample(lead,.63).forward.toArray(),sample(lead,.63).forward.toArray());
away.attention=[{at:0,yaw:62,pitch:-20}];
const declined=sample(away,.76);assert.ok(declined.forward.y<-.30&&declined.alignment('主持')<.5);
const runner={...lead,action:'跑',start:[0,0,180],end:[0,13,180],
 attention:[{at:.16,target:'丙'},{at:.45,release:true}]};
s.actions[0]=runner;
const {plan}=sample(runner,.32);assert.ok(plan.pivot>.75);
let lastZ=-1,backwardFrames=0,maxNeck=0,rotatedRunning=false;
for(let f=0;f<s.frames;f++){
 const q=sample(runner,f/(s.frames-1)),z=q.eye[2],forwardHip=new Vector3(0,0,1).applyQuaternion(q.n.p.quaternion);
 assert.ok(z>=lastZ-1e-8);
 if(z-lastZ>1e-6&&f&&forwardHip.z<.995)backwardFrames++;
 if(f/24<plan.pivot)assert.equal(z,0);
 if(q.pose.pos.speed>.1&&q.forward.z<-.05)rotatedRunning=true;
 maxNeck=Math.max(maxNeck,q.neck);lastZ=z;
}
assert.equal(lastZ,13);assert.equal(backwardFrames,0);assert.ok(rotatedRunning);assert.ok(maxNeck<=76.0001);assert.ok(sample(runner,.65).forward.z>.999);
// 保持相同路线和追者位置，只交换原文左/右肩。用跑者的前向×头顶确定身体右侧，而非镜头画面右侧。
back.start=back.end=[0,-2,0];
const anatomicalRight=new Vector3(0,0,1).cross(up);
const realText='阿宁隔着几米喊：“小满！我的票！”小满听见，脚下仍朝闸口跑，头从右肩上方回看身后的阿宁一眼，肩膀跟着稍转。';
const chaseCast=[{id:'r1',name:'小满'},{id:'r2',name:'阿宁'}];
assert.deepEqual(shoulderOrders(realText,'小满',chaseCast),[{target:'r2',side:-1}]);
assert.equal(shoulderOrders(realText,'阿宁',chaseCast),null);
for(const [word,sign] of [['右',1],['左',-1]]){
 s.source='主持没有停步，头从'+word+'肩上方回看身后的丙。';
 const q=sample(runner,.32);assert.ok(q.forward.dot(anatomicalRight)*sign>.75);
 assert.ok(q.forward.z<-.20);assert.ok(q.n.p.getWorldDirection(new Vector3()).z>.999);
}
// 对话模型在明确目标前先写“向右转65度”，两道指令应继续朝同一肩膀；实拍路线并非完美共线。
back.start=back.end=[.8,-2,0];
s.source='主持跑动，头从右肩上方回看身后的丙。';
const prepared={...runner,attention:[{at:.18,yaw:65},{at:.25,target:'丙'},{at:.6,release:true}]};
for(const phase of [.24,.29,.43])assert.ok(sample(prepared,phase).forward.dot(anatomicalRight)>.4);
const returnBeat={name:'右肩随回望转动',signal:30,delay:2,attack:3,hold:18,release:5,yaw:27,lean:3,look:8,pitch:4};
const sameLook={...prepared,poseCues:[returnBeat]},at=40/(s.frames-1);
const authored={yaw:27,lean:3,look:8,pitch:4,bank:0};
assert.deepEqual(resolveGlanceBeat(sameLook,s,at,motion(p,s,sameLook),authored),{...authored,yaw:0,look:0});
for(const exception of [{name:'避开落下的雨篷'},{manualDirection:true},{link:'人工反应'}]){
 const preserved={...sameLook,poseCues:[{...returnBeat,...exception}]};
 assert.deepEqual(resolveGlanceBeat(preserved,s,at,motion(p,s,preserved),authored),authored);
}
back.start=back.end=[0,-2,0];
s.source='镜头从主持右肩上方回看身后的丙。丙跑过，头从右肩上方回看主持。';
assert.equal(shoulderOrders(s.source,'主持',roles),null);
assert.deepEqual(shoulderOrders(s.source,'丙',roles),[{target:'主持',side:-1}]);
s.source='主持奔跑，头从右肩上方回看身后的甲。';
assert.ok(sample(runner,.32).forward.dot(anatomicalRight)>.75);
s.source='主持奔跑，头从左肩上方回看身后的甲。';
assert.ok(sample(runner,.32).forward.dot(anatomicalRight)>.75); // 不把看甲时的提示套在看丙上。
s.source='';
const slowTurn=sample({...runner,turnSeconds:1.4},.10);
assert.equal(slowTurn.plan.walkFacing,true);assert.equal(slowTurn.plan.pivot,1.4);assert.equal(slowTurn.eye[2],0);
for(const override of [{locomotionIntent:'backward'},{locomotionIntent:'sideways'},{manualBodyFacing:true},{directedPerformance:false}]){
 const a={...runner,...override};assert.equal(motion(p,s,a).walkFacing,false);
}
assert.equal(sample({...runner,manualAttention:true},.35).direction,null);
assert.equal(sample({...runner,gaze:[{t:0,yaw:20,pitch:0}]},.35).direction,null);
const short={...s,frames:16};const project={...p,shots:[short]};conform(project);
assert.ok(Math.abs(motion(project,short,runner).frameAt(1).position[2]-13)<1e-8);
const next={...s,actions:[{...runner,attention:[{at:0,release:true}]}]};
assert.ok(continuesAttention({...p,shots:[s,next]},next,next.actions[0]));
// 两人从正后方两侧掠过，切换对象应走朝向圆周上的短弧，不能绕场转头。
s.actions[0]=lead;
left.start=left.end=[-.4,-2,0];right.start=right.end=[.4,-2,0];
lead.attention=[{at:0,target:'甲'},{at:.5,target:'乙'}];
for(let f=80;f<150;f++)assert.ok(sample(lead,f/(s.frames-1)).forward.z<-.93);
// 自动补回的背景演员从上一处走到下一处，向前走与明确的连续倒步分开处理。
const bridges=(intent)=>{
 const opening={...actor('甲',0,0),locomotionIntent:intent},closing={...actor('甲',0,-3),locomotionIntent:intent};
 const shots=[opening,null,closing].map((act,i)=>({id:'S'+i,scene:'廊',frames:80,source:'',entry:'',exit:'',
   actions:[actor('主持',2,0),...(act?[act]:[])],directorCamera:true}));
 const p={roles:roles.slice(0,2),shots,sets:[{id:'廊',blocks:[]}]};
 bridgeCuts(p);const extra=shots[1].actions.find(v=>v.actor==='甲');
 assert.ok(extra.directedPerformance);assert.equal(extra.locomotionIntent,intent);
 return motion(p,shots[1],extra).walkFacing;
};
assert.ok(bridges('forward'));assert.equal(bridges('backward'),false);
// 真实舞台逐帧回归：前镜已经看向说话者，换镜后继续看，到指定拍点才转向另一人。
// 新轨首次生效前同样必须按拍点保持，不能把旧 lookUp 的终值提前演完又归零。
globalThis.document={createElement(){return {remove(){}};}};
const cam={eye:[2,2,6],aim:[0,1,0],fov:45};
const sceneShot=(id,acting)=>({id,scene:'房间',frames:72,move:'固定',focus:'主持',lens:'全景',
  cameras:[cam,cam],dialogue:[],actions:[acting,actor('甲',-2,2),actor('乙',3,1)]});
const rigRole=roles.slice(0,3).map(r=>({...r,color:'#75a2c8',float:false,lift:0}));
const first=sceneShot('A',{...actor('主持',0,0),attention:[{at:0,target:'甲'}]});
const second=sceneShot('B',{...actor('主持',0,0),look:[0,45],lookUp:[0,25],
  attention:[{at:.35,target:'乙'},{at:.73,pitch:25}]});
const reel={fps:24,roles:rigRole,sets:[{id:'房间',name:'房间',kind:'室内',assets:[],blocks:[]}],shots:[first,second]};
const physical=new Stage({append(){}},{geometryOnly:true});
function faceAt(s,f){physical.at(reel,s,f/(s.frames-1),false);return physical.cast['主持'].head.getWorldDirection(new Vector3());}
const end=faceAt(first,71),openingFace=faceAt(second,0);
assert.ok(end.angleTo(openingFace)/rad<1,'同场新视点从真实上一镜脸向起幅');
for(const f of [12,24,6])assert.ok(faceAt(second,f).angleTo(openingFace)/rad<1,'首个目标之前维持起幅，支持随机拖动');
let last=openingFace;
for(let f=1;f<72;f++){
 const curr=faceAt(second,f);assert.ok(curr.angleTo(last)/rad<16,'目标切换不得一帧重置');last=curr;
}
assert.ok(Math.abs(last.y-Math.sin(25*rad))<.02);
physical.dispose();
console.log('通过：五人看向指定对象、回避与仰视、头肩角度、先转身再走、正跑回望与回正、手调豁免、短镜物理时长。');
