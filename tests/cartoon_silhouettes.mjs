import assert from 'node:assert/strict';
import {BoxGeometry,Mesh,Vector3} from '../程序/node_modules/three/build/three.module.js';
import {buildSilhouette,silhouetteBounds,prismVolume} from '../程序/silhouettes.js';

function marker(x,y){
 const box=new Mesh(new BoxGeometry(.02,.02,.4));
 box.position.set(x,y,0);box.updateWorldMatrix(true,true);return box;
}
for(const [kind,solid,gap] of [
 ['moth',[.40,.62],[.40,.12]],
 ['star',[0,.55],[-.24,.77]],
 ['stump',[0,.45],[.43,.27]]
]){
 const {group}=buildSilhouette(kind,'#905ba4');
 const bb=silhouetteBounds(group);assert(Math.abs(bb.min.y)<.0001);assert(Math.abs(bb.max.y-1)<.0001);
 assert(group.children.every(mesh=>mesh.material.color.getHexString()==='905ba4'));
 const shapes=group.children.map(mesh=>prismVolume(mesh,.001));
 assert(shapes.some(v=>v.intersects(marker(...solid))),kind+' 实体应检测到重叠');
 assert(shapes.every(v=>!v.intersects(marker(...gap))),kind+' 轮廓空隙可通过');
 assert(shapes.some(v=>v.containsPoint(new Vector3(...solid,kind==='moth'?-.06:0))));
 group.scale.set(1.2,.65,1.2);const scaled=silhouetteBounds(group);
 assert(Math.abs(scaled.max.y-.65)<.0001);assert(Math.abs(scaled.min.y)<.0001);
}
assert.equal(buildSilhouette(undefined,'#fff'),null);
console.log('通过：三种白模米制高度、底点、压缩、角色颜色、实心碰撞与轮廓空隙。');
