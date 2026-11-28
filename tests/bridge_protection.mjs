import assert from 'node:assert/strict';
import {build} from '../程序/node_modules/esbuild/lib/main.js';
const dir=decodeURIComponent(new URL('../程序/',import.meta.url).pathname);
const quality=await build({stdin:{contents:
 "export {bridgeCuts} from './continuity.js'; export {axisIntent,reverseTravel} from './cut_axis.js'; export {crossesAxis} from './qa.js'; export {guardRevision} from './repair-history.js';",
 resolveDir:dir},bundle:true,format:'esm',write:false});
const {bridgeCuts,axisIntent,reverseTravel,crossesAxis,guardRevision}=await import('data:text/javascript;base64,'+Buffer.from(quality.outputFiles[0].text).toString('base64'));

const roles=[{id:'a',name:'阿宁',height:1.7,profile:'人'},{id:'b',name:'小周',height:1.7,profile:'人'}];
const twin=(x,y,z)=>[{eye:[x,y,z],aim:[0,1,0],fov:42},{eye:[x,y,z],aim:[0,1,0],fov:42}];
const person=(actor,x,z)=>({actor,action:'停留',start:[x,z,0],end:[x,z,0],speed:1});
const p0={id:'S001',scene:'room',frames:72,focus:'a',source:'阿宁把信带到门口',exit:'阿宁手持信',
    actions:[person('a',0,0),person('b',2,0)],cameras:twin(1,2,2),prop:{name:'信',fromActor:'a',toActor:'a',at:.5}};
const s0={id:'S002',scene:'room',frames:72,focus:'b',source:'阿宁递信给小周',actions:[person('a',4,0),person('b',2,0)],
    cameras:twin(1,2,-2),prop:{name:'信',fromActor:'b',toActor:'b',at:.63}};
const setup=(s=s0,p=p0)=>({format:'stagecut/1',fps:24,title:'剪点保护',roles,shots:[structuredClone(p),structuredClone(s)],sets:[{id:'room',name:'门前',assets:[],blocks:[]}]});

{
 const p=setup(),[prev,next]=p.shots;
 assert.equal(crossesAxis(prev,next,p),false,'失配的开场站位使人物轴线本身先发生翻转');
 assert(bridgeCuts(p)>0);
 assert.deepEqual(next.actions[0].start,prev.actions[0].end,'同场角色继承上镜位置');
 assert.equal(next.prop.fromActor,'a','拒绝无依据的开场瞬间换持有人');
 assert.equal(next.prop.toActor,'b','保留本镜可见的交接结果');
 assert.equal(crossesAxis(prev,next,p),true,'站位恢复后实时检查到相机越轴');
 next.axisIntent='观众随阿宁过门，重新确立走廊右侧的位置';
 assert.equal(axisIntent(next).length>4,true);
 assert.equal(crossesAxis(prev,next,p),false,'填写具体理由后不把有意越轴当无意错误');
 delete next.axisIntent;
 assert.equal(crossesAxis(prev,next,p),true,'清空说明后恢复检测');
}
{
 const existing={...s0,repairLocks:{camera:true,acting:true}};
 const p=setup(existing),[,next]=p.shots, before=structuredClone(next);
 bridgeCuts(p);assert.deepEqual(next,before,'锁定的机位、调度、持物都保持');
 const draft=guardRevision({...existing,axisIntent:'换视点到另一侧'},s0);
 assert.equal(draft.axisIntent,'换视点到另一侧','返修不丢人工记录');
}
{
 const p=setup({ ...s0,scene:'outside'}),[,next]=p.shots,before=structuredClone(next);p.sets.push({id:'outside',name:'户外',assets:[],blocks:[]});
 bridgeCuts(p);assert.deepEqual(next,before,'切到新场不硬接角色/道具');
 const move=(s,i)=>({...s,actions:[{...s.actions[0],start:[i,0,90],end:[i+1,0,90]}],focus:'a'});
 const a=move(p0,0),b=move({...s0,cameras:twin(2,1,-2)},1);
 assert(reverseTravel(a,b));b.axisIntent='中途沿轴移到对侧';assert.equal(reverseTravel(a,b),null);
}
console.log('通过同场门口/递信文戏、换场及运动越轴：调度继承、起始持有修正、锁定、明确越轴与清除恢复。');

// 切到第三个人的单人反应时，两个画外陪演也会按连续时钟留在调度表里。
{
 const p=setup(),[prev,next]=p.shots;
 next.actions[0].start=[0,0,0];next.focus='watch';next.actions.unshift(person('watch',1,4));
 p.roles.push({id:'watch',name:'观察者',height:1.6,profile:'人'});
 assert.equal(crossesAxis(prev,next,p),false,'画外陪演不能代替正在拍的观察者成为两人轴线');
 next.focus='b';next.actions.push(person('guest',4,1));
 assert.equal(crossesAxis(prev,next,p),true,'有额外角色时，确切的正反打仍能检出');
 next.cameras=twin(1,2,-.035);assert.equal(crossesAxis(prev,next,p),false,'落在轴上的中性机位构成过渡');
}
