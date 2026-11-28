import assert from 'node:assert/strict';
import {groundOverlaps} from '../程序/ground-overlap.js';

const panel=(id,x,y,z=0,yaw=0)=>({id,name:id,kind:'平台',x,y,z,w:3,d:2,h:.15,yaw,scale:1});
const base={id:'street',blocks:[]};
const shot={id:'001',scene:'street'};
const warnings=blocks=>groundOverlaps({sets:[{...base,blocks}]},shot);

assert.equal(warnings([panel('街道路面',0,-.16)]).length,1);
assert.deepEqual(warnings([panel('街道路面',0,-.235)]),[]);
assert.deepEqual(warnings([panel('地砖一',0,0),panel('地砖二',3,0)]),[]);
assert.equal(warnings([panel('地砖一',0,0),panel('斜坡装饰',1,0,.5,30)]).length,1);
console.log('通过：同高路面与旋转薄片会提示，垫高或只共边不会误报。');
