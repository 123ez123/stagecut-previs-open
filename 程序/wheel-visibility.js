// 探测导演点名的轮胎在画面上有没有真实可见的表面。车舱、车身的投影不能替代轮胎。
import {Box3,Raycaster,Sphere,Vector3} from 'three';

export function specifiedWheel(p,shot){
 const subject=shot.viewSubject||'';
 const axle=subject.includes('后轮')?'back':subject.includes('前轮')?'front':null;
 if(!axle)return null;
 const actor=p.roles.find(r=>r.name===shot.targetActor)||p.roles.find(r=>r.id===shot.focus);
 if(!actor||!['汽车','赛车'].includes(actor.profile))return null;
 return {actor:actor.id,axle,roleName:actor.name,name:actor.name+(axle==='back'?'后轮':'前轮')};
}

export function readWheel(stage,wanted){
 const rig=stage.cast[wanted.actor],root=rig?.model||rig?.axles;
 if(!root || !rig.p.visible)return {known:false};
 const roots=['','_left','_right'].map(side=>root.getObjectByName('wheel_'+wanted.axle+side)).filter(Boolean);
 if(!roots.length)return {known:false};
 const objects=[stage.set,stage.prop,...Object.values(stage.cast).map(r=>r.p)].filter(Boolean);
 let inFrame=0,reached=0,foregroundHits=0;
 for(const wheel of roots){
  const sphere=new Box3().setFromObject(wheel,true).getBoundingSphere(new Sphere());
  if(!(sphere.radius>0))continue;
  const right=new Vector3().setFromMatrixColumn(stage.cam.matrixWorld,0),up=new Vector3().setFromMatrixColumn(stage.cam.matrixWorld,1);
  for(const [x,y] of [[0,0],[-.42,0],[.42,0],[0,-.42],[0,.42]]){
   const target=sphere.center.clone().addScaledVector(right,x*sphere.radius).addScaledVector(up,y*sphere.radius);
   const uv=target.clone().project(stage.cam);
   if(Math.abs(uv.x)>1||Math.abs(uv.y)>1||Math.abs(uv.z)>1)continue;
   const dir=target.sub(stage.cam.position),ray=new Raycaster(stage.cam.position,dir.clone().normalize(),stage.cam.near,dir.length()+sphere.radius);
   // 离轴观察时有些采样会落在轮廓外；只有确实打到目标轮胎的射线才能用来评价遮挡。
   if(!ray.intersectObject(wheel,true).length)continue;
   inFrame++;
   const hit=ray.intersectObjects(objects,true).find(h=>{
    for(let n=h.object;n;n=n.parent)if(!n.visible)return false;
    return true;
   });
   for(let n=hit?.object;n;n=n.parent){
    if(n===wheel){reached++;break;}
    if(n===rig.p)break;
    if(n===stage.set||Object.values(stage.cast).some(r=>r.p===n)){foregroundHits++;break;}
   }
  }
 }
 return {known:true,inFrame,reached,foregroundHits,visible:reached>=2};
}

export function checkWheel(shot,wanted,readings,fps){
 const samples=readings.filter(r=>r.known);
 if(!samples.length)return null;
 const txt=shot.directorCard?.previs?.checks?.occlusion||'';
 const reveal=/让出|显露|重新露出|露出.{0,8}(?:后轮|前轮|轮胎)|(?:遮挡|车身后缘)移开/.test(txt);
 const cover=/切点.{0,10}(?:盖住|盖满|遮住)|(?:盖住|盖满|遮住).{0,14}(?:切|末帧)|逐渐盖住/.test(txt);
 const records=samples.map(r=>({frame:r.frame,rayHits:r.reached,onTarget:r.inFrame}));
 const issue=msg=>({id:shot.id,level:'轮位遮挡',code:'wheel-visibility',actor:wanted.actor,
  frame:samples[0].frame,severity:'check',msg:wanted.name+'：'+msg,evidence:records});
 if(cover&&!reveal){
  const n=samples.at(-1);
  if(samples.slice(0,-1).some(r=>r.visible)&&n.inFrame>=2&&n.reached===0&&n.foregroundHits>=2)return null;
  return issue('计划先看见、再被前景盖住。'+(samples.some(r=>r.visible)?'检测到轮缘可见。':'抽样未读到轮缘。')+'末帧有 '+n.inFrame+' 条画内射线命中轮位，其中 '+n.reached+' 条能看见轮面。');
 }
 if(reveal){
  const until=Math.min(shot.frames-1,Math.round(1.5*fps));
  const early=samples.filter(r=>r.frame<=until);
  const braking=/停止|刹停|停稳/.test(shot.intent+' '+shot.directorCard?.previs?.checks?.rhythm);
  const moving=shot.directorCard?.previs?.motions?.find(m=>m.object===wanted.roleName&&m.mode==='现实'&&m.distanceM>0);
  const stop=braking&&moving?(moving.startSeconds+moving.durationSeconds)*fps:null;
  const throughStop=stop==null||samples.some(r=>Math.abs(r.frame-stop)<=Math.ceil(.14*fps)&&r.visible);
  if(throughStop&&early.some((r,i)=>i>0&&r.visible&&early[i-1].visible&&r.frame-early[i-1].frame<=Math.ceil(.27*fps)))return null;
  return issue('揭示镜切入后，第 '+early.map(r=>r.frame+1).join('、')+' 帧未测出一段连续可辨的轮缘。检查遮挡移开后是否给观众留下辨认时间。');
 }
 return samples.some(r=>r.visible)?null:issue('所有采样帧均未读到轮缘。检查机位与前景。');
}

// 同侧试拍一个固定轮位插镜。必须实测开头可辨、结束被另一实体遮住，才替换导演原机位。
export function fitFreshWheel(p,shot,stage){
 const wanted=specifiedWheel(p,shot);
 if(!wanted||shot.viewRig||shot.lookLock||shot.trackFixture||shot.takeWindows||
    shot.repairLocks?.camera||shot.cameraPath||!shot.directorCard)return false;
 const notes=shot.directorCard.previs?.checks?.occlusion||'';
 const reveal=/显露|让出|重新露出|(?:遮挡|车身后缘)移开/.test(notes);
 if(reveal&&shot.move==='拉远')return fitReveal(p,shot,stage,wanted);
 if(shot.move!=='固定')return false;
 if(!/逐渐盖住|切点.{0,10}(?:盖住|盖满|遮住)|(?:盖住|盖满|遮住).{0,14}(?:切|末帧)/.test(notes))return false;
 const original=shot.cameras;
 if(JSON.stringify(original[0])!==JSON.stringify(original[1]))return false;
 const at=t=>{
  stage.at(p,shot,t,false);
  return {...readWheel(stage,wanted),clipped:cameraInsideScenery(stage)};
 };
 const covered=r=>r.inFrame>=2&&r.reached===0&&r.foregroundHits>=2;
 const valid=()=>{
  const head=at(0),tail=at(1);
  if(head.clipped||tail.clipped||!head.visible||!covered(tail)||!at(.16).visible)return false;
  let hidden=false;
  for(let f=0;f<=shot.frames-1;f+=Math.max(1,Math.floor(shot.frames/20))){
   const r=at(f/(shot.frames-1));
   if(r.clipped||hidden&&r.visible)return false;
   if(covered(r))hidden=true;
  }
  return true;
 };
 if(valid())return false;
 stage.at(p,shot,0,false);
 const role=stage.cast[wanted.actor],root=role.model||role.axles;
 if(!root)return false;
 const wheels=['','_left','_right'].map(end=>root.getObjectByName('wheel_'+wanted.axle+end)).filter(Boolean);
 if(!wheels.length)return false;
 const eye=stage.cam.position.clone();
 wheels.sort((a,b)=>a.getWorldPosition(new Vector3()).distanceToSquared(eye)-b.getWorldPosition(new Vector3()).distanceToSquared(eye));
 const wheel=wheels[0],start=wheel.getWorldPosition(new Vector3()),radius=new Box3().setFromObject(wheel,true).getBoundingSphere(new Sphere()).radius;
 stage.at(p,shot,1,false);
 const end=wheel.getWorldPosition(new Vector3()),aim=start.clone().lerp(end,.42);
 const side=new Vector3(1,0,0).transformDirection(role.p.matrixWorld);
 if(side.dot(eye.clone().sub(aim))<0)side.negate();
 const along=new Vector3(0,1,0).cross(side);
 // 开始与结束必须读得到同一个轮位；不改变镜长、车辆路径及既定观察侧。
 for(const dist of [2.4,3.5,5.5,8].map(k=>Math.max(1.4,k*radius))){
  for(const lateral of [0,.65,-.65,1.3,-1.3,2,-2,3,-3])for(const height of [.15,.55,-.18,1.15]){
   const pos=aim.clone().addScaledVector(side,dist).addScaledVector(along,lateral*dist);
   pos.y=Math.max(.10,aim.y+height*radius);
   shot.cameras=original.map(c=>({...c,eye:pos.toArray(),aim:aim.toArray()}));
   if(valid())return true;
  }
 }
 shot.cameras=original;return false;
}

// 揭示后还要拉宽交代多人时，只微调起幅；落幅和运镜时长保持导演方案。
// 连续可见取两个相隔约五帧的画面，排除车轮只从缝里露出一瞬的假通过。
function cameraInsideScenery(stage){
 const eye=stage.cam.position;
 // 机位也需离开整车通过的空间，车底可透光的狭缝不能当作合理的街边拍摄点。
 for(const r of Object.values(stage.cast)){
  if(!r.p.visible)continue;
  if(r.body.visible&&!r.axles&&!r.model&&!r.silhouette&&r.head.visible){
   const radius=r.p.scale.x*(r.helmet.visible?.16:.14);
   if(r.head.getWorldPosition(new Vector3()).distanceTo(eye)<radius+.025)return true;
  }
  if(!r.axles)continue;
  const at=r.p.worldToLocal(eye.clone());
  if(at.y<1.08&&at.y>-.04&&Math.abs(at.x)<r.torso.scale.x*.58+.05&&Math.abs(at.z)<r.torso.scale.z*.5+.05)return true;
 }
 for(const root of [stage.set,...Object.values(stage.cast).map(r=>r.p)]){
  let clipped=false;
  root.traverseVisible(n=>{
   if(clipped||!n.isMesh||n.isInstancedMesh||n.geometry.type!=='BoxGeometry')return;
   const g=n.geometry;if(!g.boundingBox)g.computeBoundingBox();
   if(g.boundingBox.containsPoint(n.worldToLocal(eye.clone())))clipped=true;
  });
  if(clipped)return true;
 }
 return false;
}
function fitReveal(p,shot,stage,wanted){
 const original=shot.cameras,fps=p.fps||24,span=shot.frames-1;
 if(span<fps)return false;
 const at=sec=>{stage.at(p,shot,Math.min(1,sec*fps/span),false);return readWheel(stage,wanted);};
 const seconds=[.25,.45,.65,.85,1.05,1.25];
 const motion=shot.directorCard.previs?.motions?.find(m=>m.object===wanted.roleName&&m.mode==='现实'&&m.distanceM>0);
 const stop=motion&&/停止|刹停|停稳/.test(shot.intent+' '+shot.directorCard.previs?.checks?.rhythm)?motion.startSeconds+motion.durationSeconds:null;
 const valid=()=>{
  const first=at(0);if(first.reached>=2||first.inFrame<2||first.foregroundHits<2)return false;
  if(stop!=null&&!at(stop).visible)return false;
  let last=false;
  for(const t of seconds){
   const now=at(t).visible;
   if(last&&now){
    // 运动镜头离开观察者时可能正好扫过后脑；用起幅附近逐帧试过才采用。
    for(let f=0;f<=Math.min(span,Math.ceil(1.5*fps));f++){
     stage.at(p,shot,f/span,false);if(cameraInsideScenery(stage))return false;
    }
    return true;
   }
   last=now;
  }
  return false;
 };
 if(valid())return false;
 stage.at(p,shot,.55*fps/span,false);
 const rig=stage.cast[wanted.actor],root=rig?.model||rig?.axles;
 if(!root)return false;
 const eye=new Vector3(...original[0].eye);
 const wheels=['','_left','_right'].map(end=>root.getObjectByName('wheel_'+wanted.axle+end)).filter(Boolean);
 if(!wheels.length)return false;
 const aim=wheels.map(w=>w.getWorldPosition(new Vector3())).sort((a,b)=>a.distanceToSquared(eye)-b.distanceToSquared(eye))[0];
 const flat=new Vector3().subVectors(eye,aim).setY(0).normalize(),side=new Vector3(0,1,0).cross(flat);
 // 从原眼位向同侧小幅错位；不越过轮位，不跑到车辆另一边去拍。
 for(const distance of [0,.32,-.32,.65,-.65])for(const cross of [0,.3,-.3,.6,-.6])
  for(const dy of [0,-.25,.25,-.55]){
   const pos=eye.clone().addScaledVector(flat,distance).addScaledVector(side,cross);
   pos.y=Math.max(.12,eye.y+dy);
   shot.cameras=[{...original[0],eye:pos.toArray(),aim:aim.toArray()},original[1]];
   if(valid())return true;
  }
 shot.cameras=original;return false;
}
