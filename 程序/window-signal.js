// 新排演专用。摄影机、人物、车道和窗框由导演决定；只在实物无净空或灯态读不到时试摆独立信标。
import {Raycaster,Vector3} from 'three';
const V=()=>new Vector3();
const events={亮红灯:'red',亮绿灯:'green',熄灯:'off'};
const uvSamples=[[0,0],[-.54,0],[.54,0],[0,-.54],[0,.54],[-.38,.38],[.38,.38]];

export function windowSignalSubject(project,shot){
 if(!shot.directorCamera||!shot.viewRig?.eyes||!shot.viewSubject?.includes('窗'))return null;
 const scene=project.sets.find(row=>row.id===shot.scene);
 if(!scene||scene.assets?.length||scene.coast||scene.crowds?.length)return null;
 const windows=scene.blocks.filter(b=>b.kind==='窗框');
 const named=(shot.events||[]).filter(e=>e.kind in events&&shot.viewSubject.includes(e.target));
 if(windows.length!==1||named.length!==1)return null;
 const signal=scene.blocks.find(b=>b.name===named[0].target&&b.signal&&b.kind==='其他'&&b.y===0&&b.source);
 if(!signal||signal.supportId||signal.motionActor||signal.whitebox||signal.frontImage||signal.backImage)return null;
 const same=project.shots.filter(s=>s.scene===scene.id);
 if(same.some(s=>s.repairLocks?.camera||s.repairLocks?.acting||s.takeWindows||s.fixtureKeys?.[signal.id]||
  s.fixtureVisibility?.[signal.id]||s.trackFixture===signal.id||s!==shot&&(s.fixtureFocus===signal.id||s.events?.some(e=>e.target===signal.name))))return null;
 return {scene,window:windows[0],signal,same,event:named[0]};
}

function from(hit,root){for(let n=hit?.object;n;n=n.parent)if(n===root)return true;return false;}
function visible(hit){for(let n=hit.object;n;n=n.parent)if(!n.visible)return false;return true;}

function aperture(stage,node,win,spot){
 // 世界射线投到窗平面，再变到窗的局部坐标，旋转或缩放过的窗也用它自己的开口检验。
 const eye=node.worldToLocal(stage.cam.position.clone()),end=node.worldToLocal(spot.clone());
 const t=-eye.z/(end.z-eye.z);
 if(!(t>0&&t<1))return 0;
 const x=eye.x+(end.x-eye.x)*t,y=eye.y+(end.y-eye.y)*t;
 if(Math.abs(x)>=win.w*.48-.02||y<=win.h*.02+.02||y>=win.h*.98-.02)return 0;
 const open=win.open===true||/无中梃|敞开|开启窗洞/.test(win.name);
 return open?1:Math.abs(x)<.023?0:Math.sign(x);
}

function reading(stage,p,s,subject,frame,pt,side){
 stage.at(p,s,frame/(s.frames-1),false);
 const lamp=stage.set.children.find(n=>n.userData.fixture===subject.signal.id);
 const window=stage.set.children.find(n=>n.userData.fixture===subject.window.id);
 if(!lamp?.userData.lamps||!window)return false;
 const initial=lamp.position.clone();
 try{
  lamp.position.x=pt.x;lamp.position.z=pt.z;lamp.updateMatrixWorld(true);
  const lit=lamp.userData.lamps,active=lit.red.visible?lit.red:lit.green.visible?lit.green:null;
  // 熄灯后看的是原来发亮处的深色灯面。即使已暗，这个位置也必须仍在窗内、可见。
  const faceGroup=active||lit[subject.lastColor]||lit.red;
  const faces=faceGroup.children.filter(n=>n.geometry.type==='SphereGeometry');
  faces.sort((a,b)=>a.getWorldPosition(V()).distanceToSquared(stage.cam.position)-b.getWorldPosition(V()).distanceToSquared(stage.cam.position));
  if(!faces.length)return false;
  const center=faces[0].getWorldPosition(V()),radius=faces[0].scale.x*subject.signal.scale;
  const right=V().setFromMatrixColumn(stage.cam.matrixWorld,0),up=V().setFromMatrixColumn(stage.cam.matrixWorld,1);
  const centerX=center.clone().project(stage.cam).x;
  if(Math.abs(center.clone().addScaledVector(right,radius).project(stage.cam).x-centerX)*1280<10)return false;
  const roots=[stage.set,...Object.values(stage.cast).map(r=>r.p),stage.prop];
  let read=0;
  for(const [u,v] of uvSamples){
   const target=center.clone().addScaledVector(right,u*radius).addScaledVector(up,v*radius);
   if(aperture(stage,window,subject.window,target)!==side)return false;
   const screen=target.clone().project(stage.cam);
   if(Math.abs(screen.x)>.96||Math.abs(screen.y)>.93||Math.abs(screen.z)>1)return false;
   const dir=target.sub(stage.cam.position);
   const ray=new Raycaster(stage.cam.position,dir.clone().normalize(),stage.cam.near,dir.length()+subject.signal.d*subject.signal.scale);
   const hit=ray.intersectObjects(roots,true).find(visible);
   if(from(hit,active||lamp))read++;
  }
  return read>=6;
 }finally{lamp.position.copy(initial);lamp.updateMatrixWorld(true);}
}

function bodyCorridors(p,same){
 const boxes=[];
 for(const shot of same)for(const a of shot.actions){
  const r=p.roles.find(v=>v.id===a.actor);
  if(!r||r.model||r.silhouette||a.takeKeys||a.via||a.teleport||a.elastic)return null;
  const h=r.height*Math.max(...(a.scaleKeys||[1]));
  const vehicle=['汽车','赛车'].includes(r.profile),wx=h*(vehicle?.675:.22)*(r.widthScale||1),wz=h*(vehicle?1.50:.22)*(r.depthScale||1);
  const yaws=[a.start[2],a.end[2]],turn=Math.abs((a.end[2]-a.start[2]+540)%360-180);
  const radius=(angle,wx,wz)=>Math.abs(Math.cos(angle*Math.PI/180))*wx+Math.abs(Math.sin(angle*Math.PI/180))*wz;
  const dx=turn>1?Math.hypot(wx,wz):Math.max(...yaws.map(y=>radius(y,wx,wz)));
  const dz=turn>1?Math.hypot(wx,wz):Math.max(...yaws.map(y=>radius(y,wz,wx)));
  // 取完整轨迹扫掠盒，宁可放弃一处候选，也不把灯摆在两次采样之间通过的车道里。
  boxes.push([Math.min(a.start[0],a.end[0])-dx,Math.max(a.start[0],a.end[0])+dx,
   Math.min(a.start[1],a.end[1])-dz,Math.max(a.start[1],a.end[1])+dz]);
 }
 return boxes;
}
function originalSubjects(stage,p,same,signal,candidate){
 const rows=[];
 for(const shot of same){
  const others=new Set([shot.focus,shot.viewRig?.gazeActor,...(shot.requiredOnScreen||[]),...shot.actions.map(a=>a.actor)].filter(Boolean));
  const end=shot.frames-1;
  const frames=[0,Math.round(end*.25),Math.round(end*.5),Math.round(end*.75),end,...(shot.events||[]).map(e=>Math.round(end*e.at))];
  for(const f of new Set(frames)){
   stage.at(p,shot,f/end,false);
   const node=stage.set.children.find(n=>n.userData.fixture===signal.id),orig=node.position.clone();
   try{
    node.position.x=candidate.x;node.position.z=candidate.z;node.updateMatrixWorld(true);
    for(const id of others){
     const r=stage.cast[id];if(!r?.p.visible||shot.viewRig?.eyes&&id===shot.viewRig.actor)continue;
     rows.push(stage.project(id,.72).visible&&!stage.occluded(id));
    }
   }finally{node.position.copy(orig);node.updateMatrixWorld(true);}
  }
 }
 return rows;
}

export async function fitWindowSignal(p,s,stage){
 const sub=windowSignalSubject(p,s);if(!sub||!sub.same.some(sh=>sh.actions.some(a=>['汽车','赛车'].includes(p.roles.find(r=>r.id===a.actor)?.profile))))return false;
 const {signal,window,scene,event}=sub,origin={x:signal.x,z:signal.z};
 await stage.ready;const off=Math.ceil(event.at*(s.frames-1)),first=Math.max(0,off-Math.ceil(p.fps*.25));
 stage.at(p,s,first/(s.frames-1),false);
 const lamp=stage.set.children.find(n=>n.userData.fixture===signal.id),win=stage.set.children.find(n=>n.userData.fixture===window.id);
 if(!lamp?.userData.lamps||!win)return false;
 sub.lastColor=lamp.userData.lamps.green.visible?'green':'red';
 const side=aperture(stage,win,window,lamp.localToWorld(new Vector3(0,signal.h*.7,0)));
 if(!side)return false;
 if(first===off)return false;
 // 开关状态也要真实改变。镜中本来就熄着的灯不能仅凭看清灯壳算完成熄灯表演。
 const before=lamp.userData.lamps.red.visible?'red':lamp.userData.lamps.green.visible?'green':'off';
 stage.at(p,s,off/(s.frames-1),false);
 const after=lamp.userData.lamps.red.visible?'red':lamp.userData.lamps.green.visible?'green':'off';
 if(after!==events[event.kind]||before===after)return false;
 const corridors=bodyCorridors(p,sub.same);if(!corridors)return false;
 for(const block of scene.blocks.filter(b=>b!==signal&&b.kind!=='标线')){
  const yaw=block.yaw*Math.PI/180,hw=block.w*block.scale/2,hd=block.d*block.scale/2;
  const dx=Math.abs(Math.cos(yaw))*hw+Math.abs(Math.sin(yaw))*hd,dz=Math.abs(Math.cos(yaw))*hd+Math.abs(Math.sin(yaw))*hw;
  corridors.push([block.x-dx,block.x+dx,block.z-dz,block.z+dz]);
 }
 const yaw=signal.yaw*Math.PI/180,hw=signal.scale*signal.w/2,hd=signal.scale*signal.d/2;
 const ex=Math.abs(Math.cos(yaw))*hw+Math.abs(Math.sin(yaw))*hd,ez=Math.abs(Math.cos(yaw))*hd+Math.abs(Math.sin(yaw))*hw;
 const clear=pt=>corridors.every(([x0,x1,z0,z1])=>pt.x+ex+.1<=x0||pt.x-ex-.1>=x1||pt.z+ez+.1<=z0||pt.z-ez-.1>=z1);
 function readable(pt){
  for(let f=first;f<=off;f++)if(!reading(stage,p,s,sub,f,pt,side))return false;
  return true;
 }
 if(clear(origin)&&readable(origin))return false;
 const baseline=originalSubjects(stage,p,sub.same,signal,origin);
 // 新排演只试原点周围 1.6 米。按实移距离排序，留足 10 厘米后优先选择最小改动。
 const pool=[];
 for(let iz=-16;iz<=16;iz++)for(let ix=-16;ix<=16;ix++){
  const d2=ix*ix+iz*iz;if(!d2||d2>256)continue;
  const pt={x:origin.x+ix*.1,z:origin.z+iz*.1,d2};if(clear(pt))pool.push(pt);
 }
 pool.sort((a,b)=>a.d2-b.d2);
 for(const pt of pool){
  if(!readable(pt))continue;
  const refs=originalSubjects(stage,p,sub.same,signal,pt);
  if(baseline.some((v,i)=>v&&!refs[i]))continue;
  signal.x=pt.x;signal.z=pt.z;
  return {id:signal.id,from:origin,to:{x:pt.x,z:pt.z},firstFrame:first+1,lastFrame:off+1};
 }
 return false;
}
