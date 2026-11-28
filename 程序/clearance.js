import {frameMeter} from './metric-samples.js';
// 在渲染器最终姿态上检查。先用包围盒排除远处物体，再用每个三角面测人物体积。
// 车轮、车壳和带空洞的桌架不能简化成一个大方盒，否则坐在车上也会误报。
import * as T from 'three';
import {prismVolume} from './silhouettes.js';
import {OBB} from 'three/addons/math/OBB.js';
const V=()=>new T.Vector3(), tol=.007;
const cube=new T.Box3(V().setScalar(-.5),V().setScalar(.5));
function boxOf(node){
 const m=node.matrixWorld,half=V().setFromMatrixScale(m).multiplyScalar(.5);
 half.set(...half.toArray().map(v=>Math.max(.0001,v-tol)));
 return new OBB(V().setFromMatrixPosition(m),half,new T.Matrix3().setFromMatrix4(new T.Matrix4().extractRotation(m)));
}
function bounds(o){
 if(o.isSphere)return o.getBoundingBox(new T.Box3());
 const mat=new T.Matrix4().makeBasis(...[0,1,2].map(i=>V().fromArray(o.rotation.elements,3*i)));
 mat.scale(o.halfSize.clone().multiplyScalar(2)).setPosition(o.center);return cube.clone().applyMatrix4(mat);
}
const tri=new T.Triangle(), closest=V(), localBox=new T.Box3(), transform=new T.Matrix4(), rot=new T.Matrix4();
function hitsMesh(vol,broad,node){
 const g=node.geometry;if(!g.boundingBox)g.computeBoundingBox();
 if(!broad.intersectsBox(g.boundingBox.clone().applyMatrix4(node.matrixWorld)))return false;
 // 体积完全进入封闭道具时没有边界相交。以局部坐标检查常见实体，
 // 对开放网格（车架、桌架）仍按真实三角面判断，保留空腔。
 const center=node.worldToLocal(vol.center.clone()),par=g.parameters;
 if(g.type==='BoxGeometry'&&g.boundingBox.containsPoint(center))return true;
 if(g.userData.prism?.planes.every(([n,d])=>n.dot(center)>d))return true;
 if(g.type==='SphereGeometry'&&par.thetaLength>=Math.PI&&par.phiLength>=2*Math.PI&&center.length()<par.radius)return true;
 transform.copy(node.matrixWorld);
 if(!vol.isSphere){
  // 三角面转到人体局部正交坐标后，用 Three.js 的三角面/盒相交测试。
  rot.makeBasis(...[0,1,2].map(i=>V().fromArray(vol.rotation.elements,i*3))).setPosition(vol.center);
  transform.premultiply(rot.invert());localBox.min.copy(vol.halfSize).negate();localBox.max.copy(vol.halfSize);
 }
 const pos=g.attributes.position,ix=g.index, count=ix?ix.count:pos.count;
 for(let j=0;j<count;j+=3){
  for(const [k,v] of [tri.a,tri.b,tri.c].entries())v.fromBufferAttribute(pos,ix?ix.getX(j+k):j+k).applyMatrix4(transform);
  if(vol.isSphere?tri.closestPointToPoint(vol.center,closest).distanceToSquared(vol.center)<vol.radius**2:localBox.intersectsTriangle(tri))return true;
 }
 return false;
}
// 车轮是已绕 Z 转过的 24 边柱。保留轮缘弧度和底盘下方的空隙，不能把整车塞进人体碰撞盒。
function tyrePrism(node){
 const g=node.geometry;if(g.userData.prism)return;
 const pos=g.attributes.position,index=g.index,vertices=[],planes=[];
 for(let i=0;i<pos.count;i++)vertices.push(V().fromBufferAttribute(pos,i));
 for(let i=0;i<index.count;i+=3){
  const a=vertices[index.getX(i)],b=vertices[index.getX(i+1)],c=vertices[index.getX(i+2)];
  const normal=V().subVectors(b,a).cross(V().subVectors(c,a));
  if(normal.lengthSq()<1e-10)continue;
  normal.normalize();if(normal.dot(a)>0)normal.negate();
  const d=normal.dot(a);
  if(!planes.some(([n,old])=>n.dot(normal)>.99999&&Math.abs(old-d)<1e-5))planes.push([normal,d]);
 }
 g.userData.prism={planes,vertices};
}
function overlap(a,b){return a.isSphere?(b.isSphere?a.intersectsSphere(b):b.intersectsSphere(a)):(b.isSphere?a.intersectsSphere(b):a.intersectsOBB(b));}
function visibleMeshes(root,owner,label,parts){if(root?.visible)root.traverseVisible(n=>{if(n.isMesh&&!n.isInstancedMesh)parts.push({owner,label,node:n});});}
export async function scanClearance(p,st,shots,onProgress=()=>{}){
 const rows=[],uncovered=new Set(),sandContacts={};let frames=0;
 const propReadings={},totalFrames=shots.reduce((sum,s)=>sum+s.frames,0);
 for(const s of shots){
  const propMeter=frameMeter(p.fps||24);let propName=null,unfinished=null;
  st.prepare(p,s);await st.ready;const scene=p.sets.find(v=>v.id===s.scene),prev=new Map();
  for(let f=0;f<s.frames;f++){
   st.at(p,s,f/Math.max(1,s.frames-1),false);st.world.updateMatrixWorld(true);frames++;
   const marks=new Map(),people=[],parts=[],silhouettes=[];
   const mark=(label,first,second)=>{
    const pairIds=[first,second].sort(),key=JSON.stringify([pairIds,label]);
    marks.set(key,{label,pairIds});
   };
   for(const a of s.actions){
    const n=st.cast[a.actor];if(!n?.p.visible||n.body?.visible===false&&!(s.viewRig?.hideCarrier&&s.viewRig.actor===a.actor))continue;
    const name=p.roles.find(r=>r.id===a.actor)?.name||a.actor;
    if(n.silhouette){
     for(const piece of n.silhouette.group.children){
      silhouettes.push({id:a.actor,name,volume:prismVolume(piece,tol)});
      parts.push({owner:a.actor,label:name,node:piece});
     }
     continue;
    }
    if(n.model){visibleMeshes(n.model,a.actor,name,parts);continue;}
    if(n.axles){
     const cabin=n.head.children.find(mesh=>mesh.isMesh&&mesh.visible&&mesh.geometry.type==='BoxGeometry');
     for(const [node,piece] of [[n.torso,'车身'],[cabin,'车舱']])if(node){
      people.push({id:a.actor,label:name+'·'+piece,v:boxOf(node)});
      parts.push({owner:a.actor,label:name+'·'+piece,node,volumeTested:true});
     }
     for(const wheel of n.axles.children){
      const tyre=wheel.children[0];tyrePrism(tyre);
      silhouettes.push({id:a.actor,name:name+'·车轮',volume:prismVolume(tyre,tol)});
      parts.push({owner:a.actor,label:name+'·车轮',node:tyre});
     }
     continue;
    }
    people.push({id:a.actor,label:name+'·躯干',v:boxOf(n.torso)});
    people.push({id:a.actor,label:name+'·头部',v:new T.Sphere(n.head.getWorldPosition(V()),(.16*(n.helmet.visible?1:0)||.14)*n.p.scale.x-tol)});
   }
   for(const n of st.set.children){
    if(n.userData.fixture&&!n.userData.paint)visibleMeshes(n,'布景:'+n.userData.fixture,n.userData.label||'布景',parts);
    else if(n.userData.auditAsset)visibleMeshes(n,'资产:'+n.userData.auditAsset,n.userData.auditAsset,parts);
   }
   if(st.coast){
    visibleMeshes(st.coast.faceFish,'fish','拍脸飞鱼',parts);uncovered.add('海浪、群鱼与其余实例化赛道布景');
    const coast=scene.coast,model=st.cast.bike?.model;
    for(const [tag,label] of [['wheel_front','前轮'],['wheel_back','后轮']]){
     const wheel=model?.getObjectByName(tag);if(!wheel)continue;
     const min=new T.Box3().setFromObject(wheel,true).min.y,x=wheel.getWorldPosition(V()).x;
     // 硬路面和软沙面有各自的判据。入沙必须同时满足地点、动作号和可见陷入深度。
     const inSand=x>=coast.sand&&x<=coast.sand+15&&s.coastCue?.number>=33;
     const depth=(inSand?.0325:0)-min,limit=inSand?.46:.035;
     if(depth>limit)mark(label+(inSand?' / 沙地过深':' / 硬路面'),'bike','地面');
     else if(inSand&&depth>.035)sandContacts[label]=Math.max(depth,sandContacts[label]||0);
    }
   }
   if(st.prop.visible){
    propName=s.prop?.name||'手持道具';
    propMeter.add(f,st.prop.getWorldPosition(V()).toArray());if(st.prop.userData.unfinishedTransfer)unfinished=st.prop.userData.unfinishedTransfer;
    visibleMeshes(st.prop,'prop',propName,parts);
   }
   for(const {id,name,volume} of silhouettes){
    if(volume.bounds.min.y<(scene.coast?0:scene.floorOffset||0)-.012)mark(name+' / 地面',id,'地面');
    if(!(s.viewRig?.eyes&&s.viewRig.actor===id)&&volume.containsPoint(st.cam.position))mark('机位 / '+name,'机位',id);
    for(const part of parts)if(part.owner!==id&&volume.intersects(part.node)){
     const label=[name,part.label].sort().join(' / ');mark(label,id,part.owner);
    }
   }
   for(const [i,a] of people.entries()){
    const bb=bounds(a.v),floor=scene.coast?0:scene.floorOffset||0;
    if(bb.min.y<floor-.012)mark(a.label+' / 地面',a.id,'地面');
    for(const b of people.slice(i+1))if(a.id!==b.id&&overlap(a.v,b.v))mark(a.label+' / '+b.label,a.id,b.id);
    for(const b of parts)if(b.owner!==a.id&&!b.volumeTested&&hitsMesh(a.v,bb,b.node))mark(a.label+' / '+b.label,a.id,b.owner);
    if(!(s.viewRig?.eyes&&s.viewRig.actor===a.id)&&a.v.containsPoint(st.cam.position))mark('机位 / '+a.label,'机位',a.id);
   }
   for(const [key,{label,pairIds}] of marks){
    let row=prev.get(key);
    if(!row||row.end!==f-1){row={id:s.id,label,pairIds,start:f,end:f};rows.push(row);prev.set(key,row);}
    row.end=f;
   }
   if(f%12===0||f===s.frames-1){onProgress(s.id,f,frames,totalFrames);await new Promise(r=>setTimeout(r,0));}
  }
  if(propName)propReadings[s.id]={object:propName,kind:'道具·世界轨迹',...propMeter.reading(),...(unfinished?{unfinishedTransfer:unfinished}:{})};
 }
 return {frames,rows,sandContacts,propReadings,uncovered:[...uncovered]};
}
