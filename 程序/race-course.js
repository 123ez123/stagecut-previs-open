// 从每辆车的米制轨迹生成同一条连续路面。路标、边线和路面共用截面和累计里程。
import {BoxGeometry,BufferGeometry,DataTexture,Float32BufferAttribute,InstancedMesh,LinearFilter,
 LinearMipmapLinearFilter,Matrix4,Mesh,MeshStandardMaterial,RepeatWrapping,SRGBColorSpace} from 'three';
const kind=/赛道|赛车测试场|试车场|赛车场|赛车试验场|封闭测试场/;
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const mix=(a,b,t)=>a+(b-a)*t;
const cache=new WeakMap();let generation=0;
const materials=new Map();
function material(color,paint=true){
 const key=color+'|'+paint;
 if(!materials.has(key))materials.set(key,new MeshStandardMaterial({color,roughness:1,polygonOffset:paint,polygonOffsetFactor:-1,polygonOffsetUnits:-1}));
 return materials.get(key);
}
function trace(a){
 if(a.takeKeys?.length>1){
  const keys=a.takeKeys,first=keys[0],last=keys.at(-1);
  return keys.map(k=>[k[1]+mix(a.start[0]-first[1],a.end[0]-last[1],k[0]),k[2]+mix(a.start[1]-first[2],a.end[1]-last[2],k[0])]);
 }
 const a0=a.start,a1=a.end,ctrl=a.via,span=ctrl?distance(a0,ctrl)+distance(ctrl,a1):distance(a0,a1);
 const count=ctrl?Math.min(3072,Math.max(8,Math.ceil(span/2))):1;
 return Array.from({length:count+1},(_,i)=>{
  const t=i/count;return [0,1].map(k=>ctrl?(1-t)**2*a0[k]+2*t*(1-t)*ctrl[k]+t*t*a1[k]:mix(a0[k],a1[k],t));
 });
}
function dense(points){
 const out=[points[0]];
 for(const [i,b] of points.slice(1).entries()){
  const a=points[i],d=distance(a,b);if(d<.015)continue;
  const n=Math.min(4096,Math.max(1,Math.ceil(d/3)));
  for(let j=1;j<=n;j++)out.push([mix(a[0],b[0],j/n),mix(a[1],b[1],j/n)]);
 }
 return out;
}
function preparePath(points,cloud){
 const extend=(a,b)=>{
  const len=distance(a,b),dx=(a[0]-b[0])/len,dz=(a[1]-b[1])/len;
  let beyond=0;const continuation=[];
  // 云中的路线已每三米加密。只沿连续覆盖的车迹延长，跳剪到同一方向的远端不能把两处空地铺成一条直道。
  for(const q of cloud){
   const x=q.p[0]-a[0],z=q.p[1]-a[1],along=x*dx+z*dz;
   if(along>0&&Math.abs(x*dz-z*dx)<13)continuation.push(along);
  }
  continuation.sort((x,y)=>x-y);
  for(const along of continuation){if(along-beyond>6)break;beyond=along;}
  return [a[0]+(24+beyond)*dx,a[1]+(24+beyond)*dz];
 };
 const pts=dense([extend(points[0],points[1]),...points,extend(points.at(-1),points.at(-2))]);
 let s=0;
 return pts.map((p,i)=>{
  const x=p[0],z=p[1],prev=pts[Math.max(0,i-1)],next=pts[Math.min(pts.length-1,i+1)];
  const l=distance(prev,p)||1,r=distance(p,next)||1;
  // 两侧面共用同一个斜接点，不额外堆相互穿插的矩形。
  const tx=(x-prev[0])/l+(next[0]-x)/r,tz=(z-prev[1])/l+(next[1]-z)/r;
  const n=Math.hypot(tx,tz)||1,dx=tx/n,dz=tz/n;
  const align=i&&i<pts.length-1?Math.max(.5,dx*(next[0]-x)/r+dz*(next[1]-z)/r):1;
  s+=distance(prev,p);
  return {x,z,s,nx:-dz/align,nz:dx/align,left:6,right:6};
 });
}
function nearest(paths,x,z){
 let best=null,d2=Infinity;
 for(const path of paths)for(let i=0;i<path.length-1;i++){
  const a=path[i],b=path[i+1],vx=b.x-a.x,vz=b.z-a.z,ds=b.s-a.s;
  const t=Math.max(0,Math.min(1,((x-a.x)*vx+(z-a.z)*vz)/(ds*ds)));
  const qx=a.x+t*vx,qz=a.z+t*vz,d=(qx-x)**2+(qz-z)**2;
  if(d<d2){d2=d;best={path,i,t,x:qx,z:qz,dx:vx/ds,dz:vz/ds,distance:Math.sqrt(d)};}
 }
 return best;
}
export function closestCourseFrame(course,x,z){
 const hit=course&&nearest(course.paths,x,z);if(!hit)return null;
 const {i,t,path}=hit,a=path[i],b=path[i+1];
 return {x:hit.x,z:hit.z,dx:hit.dx,dz:hit.dz,s:mix(a.s,b.s,t),left:mix(a.left,b.left,t),right:mix(a.right,b.right,t)};
}
function joinsAtCut(points,sample,role){
 const last=points.at(-1),first=sample[0],gap=distance(last,first);
 if(gap<=.15)return true;
 // 连续行驶的剪点相隔一帧，车辆的中心可能已经走过一米。只接合一个车身长度内、且沿原行驶方向的缝隙。
 if(gap>Math.max(.6,role.height*2.8*(role.depthScale||1)))return false;
 const previous=points.at(-2),next=sample[1],dx=first[0]-last[0],dz=first[1]-last[1];
 const agrees=(a,b)=>((b[0]-a[0])*dx+(b[1]-a[1])*dz)/(gap*distance(a,b))>.55;
 return !!(previous||next)&&(!previous||agrees(previous,last))&&(!next||agrees(first,next));
}
function uncoveredRuns(points,paths){
 if(!paths.length)return [points];
 const runs=[];let from=-1;
 // 共用一段直道的路线也可能在弯后分开。只去掉已覆盖的部分，保留真正分岔的支线。
 for(let i=0;i<=points.length;i++){
  const uncovered=i<points.length&&nearest(paths,...points[i]).distance>13;
  if(uncovered&&from<0)from=i;
  if(!uncovered&&from>=0){
   const run=points.slice(Math.max(0,from-1),Math.min(points.length,i+1));
   if(run.length>1)runs.push(run);
   from=-1;
  }
 }
 return runs;
}
export function raceCourse(project,set){
 if(!kind.test(set.name)||set.coast||set.assets?.some(a=>['model','glb'].includes(a.type)))return null;
 const cars=project.roles.filter(r=>['汽车','赛车'].includes(r.profile)),shots=project.shots.filter(s=>s.scene===set.id);
 const rows=cars.map(r=>shots.map(s=>s.actions.find(a=>a.actor===r.id)));
 const signature=JSON.stringify(cars.map((r,i)=>[r.id,r.height,r.widthScale,r.depthScale,rows[i].map(a=>a&&[a.start,a.end,a.via,!!a.teleport,a.scaleKeys,a.takeKeys])]));
 const old=cache.get(set);if(old?.signature===signature)return old.course;
 const cloud=[],routes=[];
 for(const [i,r] of cars.entries()){
  let pts=[],length=0;
  function finish(){if(length>1)routes.push({points:pts,length});pts=[];length=0;}
  for(const a of rows[i]){
   if(!a){finish();continue;}
   // 用外接半径保留车身前后悬在弯中的空间，车型尺寸与实际白模一致。
   const margin=.55+r.height*Math.max(...(a.scaleKeys||[1]))*Math.hypot(.67*(r.widthScale||1),1.5*(r.depthScale||1));
   const sample=a.teleport?[a.start,a.end]:dense(trace(a));
   for(const p of sample)cloud.push({p,margin});
   if(a.teleport){finish();continue;}
   if(pts.length&&!joinsAtCut(pts,sample,r))finish();
   for(const p of sample){
    const d=pts.length?distance(pts.at(-1),p):0;
    if(!pts.length||d>.015){pts.push(p);length+=d;}
   }
  }
  finish();
 }
 routes.sort((a,b)=>b.length-a.length);
 const paths=[];
 if(routes[0]?.length>=25){
  for(const r of routes){
   const primary=paths.length===0;
   for(const run of uncoveredRuns(r.points,paths))paths.push(preparePath(run,primary?cloud:[]));
  }
  for(const {p,margin} of cloud){
   const hit=nearest(paths,p[0],p[1]),offset=(p[1]-hit.z)*hit.dx-(p[0]-hit.x)*hit.dz;
   for(const k of [hit.i,hit.i+1]){
    const a=hit.path[k];a.left=Math.max(a.left,offset+margin);a.right=Math.max(a.right,-offset+margin);
   }
  }
  // 宽度用上下游包络平顺过渡，只向外扩，车辆样本已有的安全余量不会被平滑吃掉。
  for(const path of paths)for(const way of [path,[...path].reverse()]){
   for(let i=1;i<way.length;i++){
    const a=way[i-1],b=way[i],taper=.16*Math.abs(b.s-a.s);
    for(const k of ['left','right'])b[k]=Math.max(b[k],a[k]-taper);
   }
  }
 }
 const course=paths.length?{paths,signature:++generation}:null;cache.set(set,{signature,course});return course;
}
const cross=(a,off)=>[a.x+a.nx*off,a.z+a.nz*off];
function atStation(path,s){
 let l=0,r=path.length-1;
 while(r-l>1){const m=(l+r)>>1;if(path[m].s<=s)l=m;else r=m;}
 const a=path[l],b=path[r],t=(s-a.s)/(b.s-a.s);
 return Object.fromEntries(['x','z','nx','nz','left','right','s'].map(k=>[k,mix(a[k],b[k],t)]));
}
function ribbon(root,strips,edgeA,edgeB,height,color,name,paint=true){
 const vertices=[],indices=[];
 for(const path of strips){
 const base=vertices.length/3;
 for(let i=0;i<path.length;i++){
  const a=path[i];for(const off of [edgeA(a),edgeB(a)]){const [x,z]=cross(a,off);vertices.push(x,height,z);}
  if(i){const k=base+2*i;indices.push(k-2,k,k-1,k,k+1,k-1);}
 }
 }
 const geo=new BufferGeometry();geo.setAttribute('position',new Float32BufferAttribute(vertices,3));geo.setIndex(indices);geo.computeVertexNormals();
 const mesh=new Mesh(geo,material(color,paint));mesh.name=name;mesh.receiveShadow=true;mesh.userData.generatedRoad=true;root.add(mesh);return mesh;
}
const curbMaterials=new Map(),postGeometry=new BoxGeometry(1,1,1);
function curbMaterial(side){
 if(curbMaterials.has(side))return curbMaterials.get(side);
 // 颜色随真实里程重复。贴图带多级缩小过滤，远处的条块自然合并成路缘，
 // 比逐块绘制数百个细色片更不易在低机位/高速横移时闪烁。
 const pixels=new Uint8Array(64*4),dark=side===1?[110,62,52]:[43,75,84],light=[228,225,210];
 for(let i=0;i<64;i++)pixels.set([...(i<32?dark:light),255],4*i);
 const bands=new DataTexture(pixels,64,1);
 bands.wrapS=RepeatWrapping;bands.colorSpace=SRGBColorSpace;bands.generateMipmaps=true;
 bands.magFilter=LinearFilter;bands.minFilter=LinearMipmapLinearFilter;bands.anisotropy=4;bands.needsUpdate=true;
 const result=new MeshStandardMaterial({map:bands,roughness:.96});curbMaterials.set(side,result);return result;
}
function courseCurb(root,path,side,ground){
 const vertices=[],uv=[],indices=[];
 for(const [i,p] of path.entries()){
  const width=side===1?p.left:p.right;
  const inner=cross(p,side*(width-.02)),outer=cross(p,side*(width+.66));
  // 低矮路缘向外展开；顶面和外立面用同一纹理，贴地与鸟瞰都能辨认。
  const section=[inner,outer,outer],height=[ground+.042,ground+.042,ground-.11];
  for(let j=0;j<3;j++){
   vertices.push(section[j][0],height[j],section[j][1]);uv.push(p.s/8+(side===1?0:.5),j/2);
  }
  if(i===0)continue;
  for(let j=0;j<2;j++){
   const a=(i-1)*3+j,b=a+3;
   if(side===1)indices.push(a,a+1,b,b,a+1,b+1);else indices.push(a,b,a+1,b,b+1,a+1);
  }
 }
 const geometry=new BufferGeometry();geometry.setAttribute('position',new Float32BufferAttribute(vertices,3));
 geometry.setAttribute('uv',new Float32BufferAttribute(uv,2));geometry.setIndex(indices);geometry.computeVertexNormals();
 const mesh=new Mesh(geometry,curbMaterial(side));mesh.receiveShadow=true;mesh.userData.generatedRoad=true;
 mesh.name=side===1?'左侧米制路缘':'右侧米制路缘';root.add(mesh);
}
function mileagePosts(root,path,side,ground){
 const marks=[],end=path.at(-1).s;
 for(let s=0;s<end;s+=24){
  const p=atStation(path,s),[x,z]=cross(p,side*(1.28+(side===1?p.left:p.right)));
  marks.push({s,x,z,major:s%72===0});
 }
 const transform=new Matrix4();
 // 24米处用矮桩，72米处用略高的桩。白色反光带在暖色地面与暗背景下都能读出。
 for(const [part,color] of [['柱','#303d43'],['反光带','#eceadc'],['顶面',side===1?'#7b453c':'#365663']]){
  const mesh=new InstancedMesh(postGeometry,material(color),marks.length);
  marks.forEach(({x,z,major},i)=>{
   const height=major?.92:.58,width=major?.36:.27;
   const start=part==='柱'?-.12:part==='反光带'?height*.51:height*.84;
   const top=part==='柱'?height*.51:part==='反光带'?height*.84:height;
   transform.makeScale(width,top-start,width).setPosition(x,ground+(start+top)/2,z);mesh.setMatrixAt(i,transform);
  });
  mesh.name='里程桩·'+part;mesh.receiveShadow=true;mesh.userData.generatedRoadInstances=true;mesh.userData.marks=marks;root.add(mesh);
 }
}
export function drawRaceCourse(root,course,group,box,set={}){
 for(const path of course.paths){
  const ground=set.floorOffset||0;
  // 沥青是实体基准面；只给漆线做深度偏移。低机位看向远处时，沥青向镜头偏移会把高 1.2 厘米的终点棋盘盖住。
  ribbon(root,[path],a=>a.left,a=>-a.right,ground,'#59656b','赛道路面',false);
  for(const side of [1,-1]){
   const outer=a=>side*(side===1?a.left:a.right);
   ribbon(root,[path],a=>outer(a)-side*.32+.085,a=>outer(a)-side*.32-.085,ground+.014,'#d3d5c8','连续边线');
   courseCurb(root,path,side,ground);mileagePosts(root,path,side,ground);
  }
  const end=path.at(-1).s,mid=a=>(a.left-a.right)/2,dashes=[];
  for(let s=0;s<end;s+=8){
   const to=Math.min(s+2.4,end),section=[atStation(path,s),...path.filter(p=>p.s>s&&p.s<to),atStation(path,to)];
   dashes.push(section);
  }
  ribbon(root,dashes,a=>mid(a)+.06,a=>mid(a)-.06,ground+.018,'#c2c9c7','中心虚线');
 }
 if(/沿江|沿河|滨河|河滨|江滨/.test(set.name||'')){
  const [a,b]=course.paths[0],len=b.s-a.s,dx=(b.x-a.x)/len,dz=(b.z-a.z)/len;
  const outline=course.paths.flatMap(path=>path.flatMap(a=>[cross(a,a.left),cross(a,-a.right)]));
  const along=outline.map(([x,z])=>x*dx+z*dz),side=outline.map(([x,z])=>x*dz-z*dx);
  const min=Math.min(...along),max=Math.max(...along),mid=(min+max)/2,near=Math.max(...side)+6,span=max-min+240;
  const bank=group(root,mid*dx+near*dz,0,mid*dz-near*dx);bank.rotation.y=Math.atan2(dx,dz);
  box(bank,'#9baea9',.55,.018,0,1.1,.07,span);box(bank,'#74a2af',46,-.001,0,90,.015,span);
 }
}

export function disposeRaceCourse(root){
 for(const n of root?.children||[]){
  if(n.userData.generatedRoad)n.geometry.dispose();
  if(n.userData.generatedRoadInstances)n.dispose();
 }
}
