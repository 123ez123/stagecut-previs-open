import {sceneBlocks} from './closeup-props.js';
import {raceCourse} from './race-course.js';

// 同高且同区域的平面会闪。平面只共享一条边时不会争夺同一块像素。
const heightTolerance=.002,edgeTolerance=.005;
function surface(b){
 const radians=(b.yaw||0)*Math.PI/180,scale=b.scale??1;
 return {name:b.name,top:b.y+b.h*scale,x:b.x,z:b.z,w:b.w*scale/2,d:b.d*scale/2,
  axes:[[Math.cos(radians),-Math.sin(radians)],[Math.sin(radians),Math.cos(radians)]]};
}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
function overlap(a,b){
 const delta=[b.x-a.x,b.z-a.z];
 const radius=(s,dir)=>Math.abs(dot(s.axes[0],dir))*s.w+Math.abs(dot(s.axes[1],dir))*s.d;
 return Math.abs(a.top-b.top)<heightTolerance&&[...a.axes,...b.axes].every(dir=>
  Math.abs(dot(delta,dir))+edgeTolerance<radius(a,dir)+radius(b,dir));
}
export function groundOverlaps(project,shot){
 const set=project.sets.find(v=>v.id===shot.scene);
 if(!set)return [];
 const route=raceCourse(project,set);
 const ground=surface({name:'默认地面',y:-.21+(set.floorOffset||0)-(route?.14:0),h:.2,w:800,d:800,x:0,z:-2});
 const surfaces=sceneBlocks(set,shot).filter(b=>['平台','其他'].includes(b.kind)&&b.h*b.scale<=.30&&
  Math.min(b.w,b.d)*b.scale>.015&&!b.supportId&&!shot.fixtureKeys?.[b.id]).map(surface);
 surfaces.unshift(ground);
 if(!route&&set.road){
  const [x0,x1,z0,z1]=set.road;
  surfaces.push(surface({name:'默认道路',y:-.05,h:.05,w:x1-x0,d:z1-z0,x:(x0+x1)/2,z:(z0+z1)/2}));
 }
 const results=[];
 for(let i=1;i<surfaces.length;i++)for(let j=0;j<i;j++)if(overlap(surfaces[i],surfaces[j]))
  results.push('「'+surfaces[i].name+'」与「'+surfaces[j].name+'」的顶面重叠。略微错开高度后再检查。');
 return results;
}
