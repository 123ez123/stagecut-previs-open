// 用确定的目标位置重现旧版硬锁注视与车辆跟随；两个端点都按实际取景核对。
import assert from 'node:assert/strict';
import {rememberCameras,restoreRenderedKey} from '../程序/camera-baseline.js';
const shot={
 id:'A',focus:'蓝车',actions:[{actor:'蓝车'},{actor:'橙车'}],
 cameras:[{eye:[0,1,4],aim:[0,0,0],fov:39},{eye:[0,1,4],aim:[0,.2,1],fov:27}]
};
const project={shots:[shot]};
rememberCameras(project);
const stage={
 at(project,s,k){
  const c=s.cameras[k],follow=s.trackingId?k*12:0;
  this.currentRoll=(c.roll??0)*Math.PI/180;
  this.view={eye:[c.eye[0]+follow,...c.eye.slice(1)],fov:c.fov,
   aim:(s.lookLock?[6,2,k*20]:c.aim).map((v,i)=>v+(c.aimTrim?.[i]||0))};
 },
 cameraData(){return structuredClone(this.view);}
};
function view(k){stage.at(project,shot,k);return {...stage.cameraData(),roll:stage.currentRoll};}
const expectedEnd=view(1);
Object.assign(shot,{trackingId:'蓝车',lookLock:'橙车'});
shot.cameras[1].roll=15;shot.cameras[0].eye[0]=3;
const expectedStart=view(0);
restoreRenderedKey(project,shot,project.cameraBaselines.A,1,stage);
assert.deepEqual(view(0),expectedStart);
const restored=view(1);
for(const prop of ['eye','aim'])assert(restored[prop].every((v,i)=>Math.abs(v-expectedEnd[prop][i])<1e-8));
assert.equal(restored.fov,expectedEnd.fov);assert.equal(restored.roll,expectedEnd.roll);
assert.equal(shot.lookLock,'橙车');
assert.equal(shot.trackingId,'蓝车');
console.log('通过：跟随和强制注视下仅复位尾帧，另一端与整镜绑定保留。');
