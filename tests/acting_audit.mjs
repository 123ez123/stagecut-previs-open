import assert from 'node:assert/strict';
import {Group} from '../程序/node_modules/three/build/three.module.js';
import {attentionChecks,readAttention,attentionIssues} from '../程序/acting-audit.js';
const rig=()=>{const p=new Group(),head=new Group();p.add(head);return {p,head};};
const stage={cast:{runner:rig(),partner:rig()}};
const p={fps:24,roles:[{id:'runner',name:'小满',profile:'人'},{id:'partner',name:'阿宁',profile:'人'}]};
const a={actor:'runner',directedPerformance:true,attention:[{at:0,target:'partner'}]};
const s={id:'测试',frames:60,actions:[a]};
function issues(){
 const checks=attentionChecks(p,s);
 for(const group of checks.values())readAttention(stage,group);
 return attentionIssues(p,s,checks);
}
stage.cast.partner.p.position.z=-3;
assert.equal(issues()[0].code,'attention-miss');
stage.cast.runner.head.rotation.y=1.6;
assert.deepEqual(issues(),[]);
stage.cast.partner.p.position.set(4,0,0);
assert.deepEqual(issues(),[]);
stage.cast.runner.head.rotation.y=0;
assert.equal(issues().length,1);
a.manualAttention=true;
assert.deepEqual(issues(),[]);
delete a.manualAttention;
a.attention=[{at:0,pitch:40}];
assert.equal(issues().length,1);
stage.cast.runner.head.rotation.x=-.55;
assert.deepEqual(issues(),[]);
a.attention=[{at:.9,target:'partner'},{at:.96,release:true}];
assert.deepEqual(issues(),[]);
console.log('通过：持续对错人、行进中越肩回望、手调视线、仰望与短促扫视。');
a.attention=[{at:.3,pitch:30}];
const snap=attentionChecks(p,s),onset=Math.ceil((s.frames-1)*.3);
for(const f of [...snap.keys()].sort((a,b)=>a-b)){
 stage.cast.runner.head.rotation.x=f<onset?-.55:0;
 readAttention(stage,snap.get(f));
}
assert.ok(attentionIssues(p,s,snap).some(x=>x.code==='attention-snap'));
const {cutFaces,cutFaceIssues}=await import('../程序/acting-audit.js');
stage.project=()=>({visible:true});
stage.cast.runner.head.rotation.set(0,0,0);
const left=cutFaces(stage,s);
stage.cast.runner.head.rotation.y=1;
const right=cutFaces(stage,s);
assert.equal(cutFaceIssues(p,s,s,left,right)[0].code,'cut-face-jump');
assert.deepEqual(cutFaceIssues(p,s,{...s,jumpCut:true},left,right),[]);
stage.project=()=>({visible:false});
assert.equal(cutFaces(stage,s).size,0);
