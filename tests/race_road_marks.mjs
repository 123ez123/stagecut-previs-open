// 直段、弯段共用里程基准。除尺寸和间距，还要确认各段纹理没有在剪点重新起算。
import assert from 'node:assert/strict';
import {Group,Matrix4,Vector3,Raycaster,LinearMipmapLinearFilter} from '../程序/node_modules/three/build/three.module.js';
import {raceCourse,closestCourseFrame,drawRaceCourse,disposeRaceCourse} from '../程序/race-course.js';
const a=(start,end,via)=>({actor:'A',start,end,via,speed:1});
const actions=[a([-42,0,90],[0,0,90]),a([0,0,90],[22,21,0],[22,0]),a([22,21,0],[22,80,0])];
const set={id:'road',name:'封闭测试场',assets:[]};
const p={roles:[{id:'A',profile:'汽车',height:1.46}],shots:actions.map(act=>({scene:'road',actions:[act]}))};
const group=new Group(),course=raceCourse(p,set),path=course.paths[0];
drawRaceCourse(group,course,()=>{},()=>{},set);group.updateMatrixWorld(true);
const [left,right]=['左侧米制路缘','右侧米制路缘'].map(n=>group.getObjectByName(n));
assert(left&&right);assert.notDeepEqual(left.material.map.image.data,right.material.map.image.data);
for(const curb of [left,right]){
 assert(curb.material.map.generateMipmaps);assert.equal(curb.material.map.minFilter,LinearMipmapLinearFilter);
 const uv=curb.geometry.attributes.uv;
 for(let i=1;i<path.length;i++)assert(Math.abs((uv.getX(3*i)-uv.getX(3*(i-1)))*8-path[i].s+path[i-1].s)<.0001);
}
const m=new Matrix4(),point=new Vector3(),size=new Vector3(),posts=group.children.filter(o=>o.name==='里程桩·顶面');
assert.equal(posts.length,2);
for(const mesh of posts)for(let i=0;i<mesh.count;i++){
 mesh.getMatrixAt(i,m);point.setFromMatrixPosition(m);size.setFromMatrixScale(m);
 const mark=mesh.userData.marks[i];assert.equal(mark.s,i*24);assert.equal(mark.major,i%3===0);
 assert(Math.abs(point.y+size.y/2-(mark.major?.92:.58))<1e-5);
 const near=closestCourseFrame(course,point.x,point.z);
 assert(Math.hypot(point.x-near.x,point.z-near.z)>Math.min(near.left,near.right)+.9);
}
const road=group.getObjectByName('赛道路面'),down=new Vector3(0,-1,0);
for(const frame of path){
 const ray=new Raycaster(new Vector3(frame.x,2,frame.z),down);assert(ray.intersectObject(road).length);
}
disposeRaceCourse(group);
console.log('通过：8米路缘纹理跨弯连续，24/72米路桩位置与高度、行驶空间及远景抗锯齿。');
