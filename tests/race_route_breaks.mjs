import assert from 'node:assert/strict';
import {Group,Vector3,Raycaster} from '../程序/node_modules/three/build/three.module.js';
import {raceCourse,drawRaceCourse,disposeRaceCourse} from '../程序/race-course.js';
const set={id:'set',name:'赛车测试场'};
const role=id=>({id,profile:'汽车',height:1.46});
const step=(actor,start,end,via)=>({actor,start:[...start,0],end:[...end,0],via,speed:1});
const p={roles:[role('blue'),role('red')],shots:[]};
function build(segments){
 const scene={...set};p.shots=segments.map(actions=>({scene:scene.id,actions}));const course=raceCourse(p,scene);
 const group=new Group();drawRaceCourse(group,course,()=>{},()=>{},scene);group.updateMatrixWorld(true);
 const asphalt=group.children.filter(mesh=>mesh.name==='赛道路面');
 assert.ok(asphalt.every(mesh=>!mesh.material.polygonOffset),'沥青不能用贴花深度偏移，否则低机位看不见终点线');
 const under=(x,z)=>new Raycaster(new Vector3(x,5,z),new Vector3(0,-1,0)).intersectObjects(asphalt).length>0;
 return {course,group,under};
}
// 两端直路方向相反，中段弯道前后各空一帧。不能把出口丢掉又把入口拓宽成平面。
let {course,group,under}=build([
 [step('blue',[-75,-35],[-3,-35]),step('red',[-65,-33],[4,-33])],
 [step('blue',[-2,-35],[40,-35]),step('red',[5,-33],[45,-33])],
 [step('blue',[40,-35],[40,35],[90,0]),step('red',[45,-33],[45,35],[95,0])],
 [step('blue',[39.2,35],[-80,35]),step('red',[44.2,35],[-85,35])]]);
for(let x=-74;x<=38;x+=2){assert(under(x,-35));assert(under(x,35));assert(!under(x,0));}
assert(Math.max(...course.paths.flatMap(path=>path.flatMap(a=>[a.left,a.right])))<20);
disposeRaceCourse(group);
// 分岔路线先共用起点，分开后仍应有路面；真正空间跳切不能生出一条横贯空地的连接道路。
({course,group,under}=build([
 [step('blue',[0,0],[45,0]),step('red',[0,2],[45,2])],
 [step('blue',[45,0],[110,0]),step('red',[45,2],[100,48])],
 [step('red',[300,100],[370,100])]]));
assert(under(95,0));assert(under(90,39));assert(under(335,100));assert(!under(225,65));disposeRaceCourse(group);
({course,group,under}=build([[step('blue',[0,0],[65,0])],[step('blue',[290,0],[350,0])]]));
assert(under(15,0)&&under(320,0));assert(!under(170,0));disposeRaceCourse(group);
console.log('通过：跨剪点的一帧缝保持连续，平行进出车道、共线后分岔及真正空间跳切都按各自路线铺地。');
