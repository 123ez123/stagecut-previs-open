// 所有轮廓以角色脚底为原点，高度为一。共用角色已有的米制身高、朝向、动作和颜色。
import {Group,Shape,ExtrudeGeometry,Mesh,MeshStandardMaterial,Vector3,Box3} from 'three';
export const silhouetteNames={moth:'飞蛾（片翼）',star:'软星',stump:'树人（树桩）'};
const cutouts=new Map();
function prism(parent,name,points,depth,mat,z=0){
 const key=JSON.stringify([points,depth]);let geo=cutouts.get(key);
 if(!geo){
  const path=new Shape();points.forEach(([x,y],i)=>i?path.lineTo(x,y):path.moveTo(x,y));path.closePath();
  geo=new ExtrudeGeometry(path,{depth,bevelEnabled:false});geo.translate(0,0,-depth/2);geo.computeBoundingBox();
  // 各片均是凸多边形。记录朝内半平面，检查穿模时可用真实轮廓裁剪三角面。
  const area=points.reduce((acc,[x,y],i)=>{const [u,v]=points[(i+1)%points.length];return acc+x*v-u*y;},0);
  const sign=Math.sign(area);
  const planes=points.map(([x,y],i)=>{
   const [u,v]=points[(i+1)%points.length],n=new Vector3(-(v-y)*sign,(u-x)*sign,0).normalize();
   return [n,n.x*x+n.y*y];
  });
  planes.push([new Vector3(0,0,1),-depth/2],[new Vector3(0,0,-1),-depth/2]);
  geo.userData.prism={planes,vertices:points.flatMap(([x,y])=>[-1,1].map(s=>new Vector3(x,y,s*depth/2)))};
  cutouts.set(key,geo);
 }
 const mesh=new Mesh(geo,mat);mesh.name=name;mesh.position.z=z;mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);return mesh;
}
const materials=new Map();
function material(color){if(!materials.has(color))materials.set(color,new MeshStandardMaterial({color,roughness:.9}));return materials.get(color);}
export function buildSilhouette(id,color){
 if(!Object.hasOwn(silhouetteNames,id))return null;
 const group=new Group(),mat=material(color);group.name=silhouetteNames[id];
 if(id==='moth'){
  prism(group,'身躯',[[-.045,0],[.045,0],[.11,.48],[.075,.70],[0,.76],[-.075,.70],[-.11,.48]],.19,mat);
  for(const sign of [-1,1]){
   const wing=[[.045,.35],[.46,.28],[.79,.62],[.79,.89],[.62,1],[.15,.74]].map(([x,y])=>[x*sign,y]);
   prism(group,'片翼',wing,.045,mat,-.06);
  }
 }else if(id==='star'){
  // 用五个互相拼接的凸片构成完整五角星，尖角之间的空白始终保留。
  const ring=Array.from({length:10},(_,i)=>{
   const a=Math.PI/2+i*Math.PI/5,r=i%2?.235:.5;
   return [r*Math.cos(a),r*Math.sin(a)];
  });
  const bottom=Math.min(...ring.map(v=>v[1])),height=.5-bottom;
  const pt=([x,y])=>[x/height,(y-bottom)/height];
  for(let i=0;i<10;i+=2)prism(group,'星角',[pt([0,0]),pt(ring[(i+9)%10]),pt(ring[i]),pt(ring[i+1])],.19,mat);
 }else{
  prism(group,'树干',[[-.32,0],[.32,0],[.24,.79],[.16,.95],[-.19,.92],[-.26,.68]],.43,mat);
  prism(group,'左树杈',[[-.21,.42],[-.13,.57],[-.43,.85],[-.49,.87],[-.48,.72]],.17,mat);
  prism(group,'右树杈',[[.18,.58],[.36,.67],[.48,.92],[.44,1],[.20,.77]],.16,mat);
 }
 const faceY=id==='moth'?.62:id==='star'?.49:.68,faceZ=id==='stump'?.225:.105;
 return {group,faceY,faceZ};
}
export function silhouetteBounds(group){
 group.updateWorldMatrix(true,true);
 return new Box3().setFromObject(group,true);
}

// 把布景三角面变换到轮廓局部坐标。逐面裁剪后仍有面积，说明真实几何进入了凸片内部。
export function prismVolume(node,tolerance){
 const local=node.geometry.userData.prism,inv=node.matrixWorld.clone().invert();
 const scale=new Vector3().setFromMatrixScale(node.matrixWorld),eps=tolerance/Math.max(.001,scale.x,scale.y,scale.z);
 const inside=p=>local.planes.every(([n,d])=>n.dot(p)>d+eps);
 const bounds=new Box3().setFromPoints(local.vertices.map(v=>v.clone().applyMatrix4(node.matrixWorld)));
 const center=bounds.getCenter(new Vector3());
 const containsPoint=p=>inside(p.clone().applyMatrix4(inv));
 function clipsTriangle(a,b,c){
  let polygon=[a,b,c];
  for(const [normal,d] of local.planes){
   const out=[];
   for(let j=0;j<polygon.length;j++){
    const left=polygon[j],right=polygon[(j+1)%polygon.length],u=normal.dot(left)-d-eps,v=normal.dot(right)-d-eps;
    if(u>=0)out.push(left);
    if((u>=0)!==(v>=0))out.push(left.clone().lerp(right,u/(u-v)));
   }
   if(!out.length)return false;polygon=out;
  }
  return true;
 }
 return {bounds,center,containsPoint,intersects(nodeB){
  const g=nodeB.geometry;if(!g.boundingBox)g.computeBoundingBox();if(!bounds.intersectsBox(g.boundingBox.clone().applyMatrix4(nodeB.matrixWorld)))return false;
  const localCenter=nodeB.worldToLocal(center.clone());
  if(g.type==='BoxGeometry'&&g.boundingBox.containsPoint(localCenter))return true;
  if(g.type==='SphereGeometry'&&g.parameters.thetaLength>=Math.PI&&g.parameters.phiLength>=2*Math.PI&&localCenter.length()<g.parameters.radius)return true;
  if(g.userData.prism?.planes.every(([n,d])=>n.dot(localCenter)>d+eps))return true;
  const m=inv.clone().multiply(nodeB.matrixWorld),pos=g.attributes.position,index=g.index,count=index?index.count:pos.count;
  const verts=[new Vector3(),new Vector3(),new Vector3()];
  for(let i=0;i<count;i+=3){
   for(let k=0;k<3;k++)verts[k].fromBufferAttribute(pos,index?index.getX(i+k):i+k).applyMatrix4(m);
   if(clipsTriangle(...verts))return true;
  }
  return false;
 }};
}
