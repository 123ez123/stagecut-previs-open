import {BoxGeometry,Color,DynamicDrawUsage,InstancedMesh,MeshStandardMaterial,Object3D} from 'three';

const geometry=new BoxGeometry(1,1,1);
const material=new MeshStandardMaterial({color:0xffffff,roughness:1});
const palette=['#939fa9','#a7aeb7','#737f8e','#b6babd','#8a98a4'];
const TAU=Math.PI*2;

export function validCrowds(value){
 return Array.isArray(value)&&value.length<=24&&value.every(group=>group&&Number.isInteger(group.count)&&group.count>=1&&group.count<=250
  &&['x','z','w','d','walkX','walkZ'].every(key=>Number.isFinite(group[key])&&Math.abs(group[key])<=600)
  &&group.w>0&&group.d>0&&Math.hypot(group.walkX,group.walkZ)<=12)
  &&value.reduce((total,group)=>total+group.count,0)<=600;
}

function randomStream(seed){
 let state=seed>>>0;
 return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
}

export function crowdMembers(groups){
 return groups.flatMap((group,index)=>{
  const random=randomStream(11003+index*997),{count,w,d}=group;
  const columns=Math.max(1,Math.min(count,Math.round(Math.sqrt(count*w/d)))),rows=Math.ceil(count/columns);
  return Array.from({length:count},(_,i)=>{
   const x=group.x+((i%columns+.5+(random()-.5)*.52)/columns-.5)*w;
   const z=group.z+((Math.floor(i/columns)+.5+(random()-.5)*.55)/rows-.5)*d;
   const width=.34+random()*.16,height=1.41+random()*.42,depth=.24+random()*.12;
   const phase=random()*TAU,walkX=group.walkX*(.7+random()*.3),walkZ=group.walkZ*(.7+random()*.3);
   const rate=Math.min(.9,(.65+random()*.60)/Math.max(.35,Math.hypot(walkX,walkZ)));
   return {x,z,width,height,depth,phase,walkX,walkZ,rate,color:palette[Math.floor(random()*palette.length)]};
  });
 });
}

export function crowdPoint(member,seconds){
 const {x,z,height,phase,rate,walkX,walkZ}=member;
 const step=seconds*rate+phase;
 // 保留各人的活动范围，沿地面来回走。随整条时间线计算，切机位时方块不会复位。
 const stride=Math.sin(step),across=Math.cos(step);
 const turn=Math.max(0,Math.min(1,.5-across*2.5));
 const yaw=Math.atan2(walkX,walkZ||.00001)+Math.PI*turn*turn*(3-2*turn);
 return [x+walkX*stride,height/2,z+walkZ*stride,yaw,Math.sin(seconds*2.5+phase)*.038];
}

export function createCrowd(parent,groups){
 if(!groups?.length)return null;
 const members=crowdMembers(groups),mesh=new InstancedMesh(geometry,material,members.length);
 mesh.instanceMatrix.setUsage(DynamicDrawUsage);mesh.receiveShadow=true;mesh.frustumCulled=false;
 const dummy=new Object3D(),color=new Color();
 members.forEach((member,index)=>mesh.setColorAt(index,color.set(member.color)));
 parent.add(mesh);
 let previous;
 return {mesh,update(seconds){
  if(previous===seconds)return;
  previous=seconds;
  members.forEach((member,index)=>{
   const [x,y,z,yaw,lean]=crowdPoint(member,seconds);
   dummy.position.set(x,y,z);dummy.rotation.set(lean,yaw,0,'YXZ');
   dummy.scale.set(member.width,member.height,member.depth);dummy.updateMatrix();
   mesh.setMatrixAt(index,dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate=true;
 }};
}
