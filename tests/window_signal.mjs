import assert from 'node:assert/strict';
import {windowSignalSubject} from '../程序/window-signal.js';
const shot={id:'s',scene:'set',directorCamera:true,viewRig:{eyes:true},viewSubject:'透过窗看前车和红灯',events:[{kind:'熄灯',target:'红灯',at:.8}]};
const blocks=[{id:'w',kind:'窗框'}, {id:'lamp',name:'红灯',kind:'其他',signal:true,source:'红灯熄灭',y:0}];
const good={sets:[{id:'set',blocks}],shots:[shot]};
assert.equal(windowSignalSubject(good,shot).signal.id,'lamp');
for(const edit of [
 (p,s)=>{s.viewRig={eyes:false};},
 (p,s)=>{s.repairLocks={acting:true};},
 (p,s)=>{s.fixtureKeys={lamp:[[0,0,0,0]]};},
 p=>{p.sets[0].blocks[1].motionActor='car';},
 p=>{p.sets[0].assets=[{name:'实景模型'}];},
 p=>{p.sets[0].blocks.push({id:'w2',kind:'窗框'});},
 (p,s)=>{p.shots.push({...s,id:'other'});},
]){
 const p=structuredClone(good);edit(p,p.shots[0]);assert.equal(windowSignalSubject(p,p.shots[0]),null);
}
console.log('通过：独立窗外信标、手调锁、动灯轨迹、车载灯、导入场景、多窗与多镜共享灯态保护。');
