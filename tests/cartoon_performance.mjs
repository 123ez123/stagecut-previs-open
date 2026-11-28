// 通过与工作台相同的 esbuild 加载 JSON 物理配置；所有测试数据留在内存。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const program=new URL('../程序/',import.meta.url);
const require=createRequire(new URL('package.json',program));
const result=await require('esbuild').build({
 stdin:{contents:`export {motion,conform} from './motion.js';export {elasticScale,perform} from './performance.js';
 export {splitReaction,stageActor} from './reaction.js';export {reverseTravel} from './cut_axis.js';`,resolveDir:fileURLToPath(program)},
 bundle:true,platform:'node',format:'esm',write:false
});
const {motion,conform,elasticScale,perform,splitReaction,stageActor,reverseTravel}=
 await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
const role={id:'light',name:'灯',height:1.6,lift:.35,float:true,profile:'人'};
const a={actor:role.id,action:'停留',start:[-35,0,0],end:[35,0,90],speed:1,
 groundLevels:[0,1],teleport:{frame:12},elastic:{frame:12,amount:.32,attack:4,release:8}};
const camera={eye:[0,1,5],aim:[0,1,0],fov:35};
const shot={id:'S1',scene:'set',focus:role.id,cameras:[camera,camera],frames:24,actions:[a],dialogue:[]};
const p={roles:[role],shots:[shot]};
assert.deepEqual(conform(p),[]);assert.equal(shot.frames,24);
function snapshot(s,f){
 const v=stageActor(p,s,s.actions[0],f/(s.frames-1)),plan=motion(v.p,v.shot,v.a);
 const pose=perform(v.a,role,v.shot,v.t,plan),fx=elasticScale(v.a.elastic,v.t*(v.shot.frames-1));
 return [...pose.pos.position,pose.altitude,pose.yaw,...fx];
}
const frames=Array.from({length:shot.frames},(_,f)=>snapshot(shot,f));
for(let f=0;f<24;f++){
 const [x,lift,z,ground,yaw,w,h]=frames[f];
 assert.equal(x,f<12?-35:35);assert.equal(lift,.35);assert.equal(z,0);
 assert.equal(ground,f<12?0:1);assert.equal(yaw,f<12?0:90);
 assert(Math.abs(w*w*h-1)<1e-9);
}
assert.equal(motion(p,shot,a).peak,0);assert.equal(motion(p,shot,a).gap,70);
assert(Math.abs(frames[12][6]-.68)<1e-9);assert(frames[15][6]>1.1);
assert.equal(frames[20][6],1);assert.equal(reverseTravel(shot,shot),null);
const fragments=splitReaction(p,0,10,role.id);
for(const [i,s] of fragments.entries())for(let f=0;f<s.frames;f++){
 const row=snapshot(s,f);row.forEach((n,k)=>assert(Math.abs(n-frames[f+(i?10:0)][k])<1e-8));
}
const end=fragments[1];end.actions[0].end[0]=36;
assert.equal(snapshot(end,1)[0],-35);assert.equal(snapshot(end,2)[0],36);
assert.deepEqual(elasticScale(undefined,12),[1,1]);
console.log('通过：瞬移、悬浮和台高、体积守恒回弹、反应镜切分后继续编辑。');
const second={frame:0,amount:.5,attack:4,release:32,bounces:2};
const samples=Array.from({length:33},(_,i)=>elasticScale(second,i)[1]);
const peaks=samples.filter((h,i)=>i>0&&i<32&&h>1&&h>=samples[i-1]&&h>samples[i+1]);
assert.equal(peaks.length,2);assert(peaks[0]>peaks[1]);assert.equal(samples.at(-1),1);
