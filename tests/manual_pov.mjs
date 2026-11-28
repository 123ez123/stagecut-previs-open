import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const program=new URL('../程序/',import.meta.url);
const require=createRequire(new URL('package.json',program));
const bundle=await require('esbuild').build({stdin:{resolveDir:fileURLToPath(program),contents:`
 export {Stage} from './stage.js'; export {Vector3} from 'three';
 export {povOwners,applyPOVCamera,removePOVCamera,applyCameraKit,clearAimRigs} from './camera-kits.js';
`},bundle:true,platform:'node',format:'esm',write:false});
const {Stage,Vector3,povOwners,applyPOVCamera,removePOVCamera,applyCameraKit,clearAimRigs}=
 await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

// 使用与预览/导出相同的 Three.js 渲染场景。这里仅验证机位的三维坐标与方向，无需 WebGL 屏幕。
globalThis.document={createElement(){return {};}};
const stage=new Stage({append(){}},{geometryOnly:true});
const project=JSON.parse(await readFile(new URL('sample.json',program),'utf8'));
const shot=project.shots[0],[rider,listener]=shot.actions;
const car={...project.roles[0],id:'car',name:'载具',profile:'赛车',height:1.4};
project.roles.push(car,{...car,id:'ghost',profile:'人',framingAnchor:true});
shot.actions.push({...structuredClone(rider),actor:'car'},{...structuredClone(listener),actor:'ghost'});
rider.action='坐着';rider.rideOn={actor:car.id,offset:[0,.75,0],bankSeat:true};
rider.gaze=[{t:0,yaw:0,pitch:0},{t:.5,yaw:82,pitch:15},{t:1,yaw:0,pitch:0}];
assert.deepEqual(povOwners(project,shot).map(r=>r.id),[rider.actor,listener.actor]);
const original=structuredClone(shot);
assert.throws(()=>applyPOVCamera(stage,project,shot,'ghost'),/本镜/);
assert.deepEqual(shot,original);
applyPOVCamera(stage,project,shot,rider.actor);

function checkView(t,id){
 stage.at(project,shot,t,false);
 const rig=stage.cast[id];
 const face=rig.head.localToWorld(new Vector3(0,.015,rig.silhouette?.faceZ??.137));
 assert(stage.cam.position.distanceTo(face)<1e-7,'机位必须位于当帧的真实眼位');
 assert(stage.cam.getWorldDirection(new Vector3()).dot(rig.head.getWorldDirection(new Vector3()))>.99999,'视线必须跟随头部方向');
 assert.equal(rig.head.visible,false,'隐藏本人的头');
}
for(const t of [0,.25,.5,.75,1])checkView(t,rider.actor);
applyPOVCamera(stage,project,shot,listener.actor);
checkView(.5,listener.actor);
assert(stage.cast[rider.actor].head.visible,'切到另一人的眼位后，上一人的头恢复显示');
const persisted=JSON.parse(JSON.stringify(shot));
removePOVCamera(stage,project,persisted);
assert.deepEqual(persisted,original,'保存重开后，切回最早的机位，镜中角色与表演完整保留');
removePOVCamera(stage,project,shot);
assert.deepEqual(shot,original);

shot.viewRig={anchor:'head',actor:rider.actor,eyes:true,roll:.43,nominal:[0,1.4,0]};
const endpoints=[0,1].map(t=>{stage.at(project,shot,t,false);return stage.cameraData();});
removePOVCamera(stage,project,shot);
assert(!shot.viewRig);
for(const t of [0,1]){
 stage.at(project,shot,t,false);
 assert.deepEqual(stage.cameraData(),endpoints[t],'已有 AI 主观镜退出后，保持两端实际机位');
}
applyPOVCamera(stage,project,shot,listener.actor);
clearAimRigs(shot);const detached=structuredClone(shot);
removePOVCamera(stage,project,shot);
assert.deepEqual(shot,detached,'清除机位绑定后不能再恢复过期机位');

shot.lens='过肩';applyCameraKit(stage,project,shot,'follow',rider.actor);
assert.equal(shot.lens,'中景');assert.equal(shot.move,'跟拍');
assert.equal(shot.cameraFollow.actor,rider.actor);assert.equal(shot.cameraLook.actor,rider.actor);
for(const t of [0,1]){
 stage.at(project,shot,t,false);
 const face=stage.cast[rider.actor].head.getWorldPosition(new Vector3());
 assert(stage.cam.position.y>face.y,'跟拍应采用普通人眼高度');
 assert(stage.cameraAim.distanceTo(face)<1e-6);
}
console.log('通过：两人眼位切换、骑乘与中途转头、解除旧车载机位、保存恢复、单人过肩退回普通高度跟拍。');
