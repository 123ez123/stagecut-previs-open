import assert from 'node:assert/strict';
import {Group,PerspectiveCamera,Vector3} from '../程序/node_modules/three/build/three.module.js';
import {fitFreshFace} from '../程序/face-coverage.js';

const body=new Group(),head=new Group();body.scale.setScalar(1.7);head.position.y=.86;body.add(head);body.updateMatrixWorld(true);
const cam=new PerspectiveCamera(36,16/9,.025,100),role={id:'a',height:1.7,profile:'人'},project={roles:[role]};
const stage={cam,cast:{a:{p:body,head}},occluded:()=>false,project:()=>({visible:true}),at(_p,s){
 const c=s.cameras[0];cam.position.fromArray(c.eye);cam.lookAt(new Vector3(...c.aim));cam.updateMatrixWorld();cam.updateProjectionMatrix();
}};
const c={eye:[0,1.38,.18],aim:[0,1.45,0],fov:36};
const shot=()=>({focus:'a',directorCamera:true,directorCard:{},move:'固定',scale:'特写',viewSubject:'人物双眼',cameras:[structuredClone(c),structuredClone(c)]});
const s=shot();assert.equal(fitFreshFace(project,s,stage),true);assert(s.cameras[0].eye[2]>c.eye[2]);
const top=head.getWorldPosition(new Vector3());top.y+=.14*role.height;assert(top.clone().project(cam).y<=.98);
const far={eye:[0,1.48,10],aim:[0,1.48,0],fov:36};
const reaction={...shot(),directorCard:{cameraIntent:{mode:'反应特写'}},cameras:[far,far]};
assert.equal(fitFreshFace(project,reaction,stage),true);
const bottom=head.getWorldPosition(new Vector3());bottom.y-=.14*role.height;
assert((top.project(cam).y-bottom.project(cam).y)>=.50);
for(const modifier of [{repairLocks:{camera:true}},{viewRig:{eyes:true}},{viewSubject:'人物举起的手掌'},{directorCamera:false}]){
 const keep={...shot(),...modifier};assert.equal(fitFreshFace(project,keep,stage),false);assert.deepEqual(keep.cameras,[c,c]);
}
console.log('通过：新拍眼睛特写保留观察侧、容纳头部，手调机位、主观和手部特写保持原拍法。');
