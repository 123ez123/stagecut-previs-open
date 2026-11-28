// 首次排演的人物近景。如果头顶出框或机位钻进头模，只在原观察侧后退、重对准头肩。
// 明确拍局部、遮住脸、过肩、主观、绑定机位和手动修改的镜头，由对应拍法负责。
import {Vector3,Quaternion} from 'three';

export function fitFreshFace(p,s,stage){
 const role=p.roles.find(r=>r.id===s.focus),n=stage.cast[s.focus];
 if(!s.directorCamera||!s.directorCard||s.repairLocks?.camera||s.move!=='固定'||
    !['近景','特写'].includes(s.scale)||s.viewRig||s.lookLock||s.trackingId||s.trackFixture||
    s.fixtureFocus||s.prop||s.angle==='过肩'||s.lens==='过肩'||!n?.head||role?.profile!=='人'||role.model||n.silhouette||
    !/脸|双眼|头肩|眼睛|面部/.test(s.viewSubject||'')||/背影|后脑|遮住脸|只见|额头|眼球|嘴唇/.test(s.viewSubject))return false;
 const original=s.cameras;
 const reaction=s.directorCard.cameraIntent?.mode==='反应特写';
 if(JSON.stringify(original[0])!==JSON.stringify(original[1]))return false;
 const times=[0,.25,.5,.75,1];
 const context=(p.sets?.find(row=>row.id===s.scene)?.blocks||[]).filter(b=>s.viewSubject.includes(b.name)||
  b.kind==='窗框'&&/窗框|窗内沿|窗边/.test(s.viewSubject)||s.viewSubject.includes('门杆')&&b.name.endsWith('门杆'));
 const contextVisible=()=>context.map(b=>{
  const node=stage.set.children.find(x=>x.userData.fixture===b.id);
  if(!node?.visible)return false;
  const pts=[];
  for(const x of [-.48,.48])for(const y of [.03,.48,.97])pts.push(node.localToWorld(new Vector3(x*b.w,y*b.h,0)).project(stage.cam));
  return pts.some(q=>Math.abs(q.x)<=1&&Math.abs(q.y)<=1&&Math.abs(q.z)<=1);
 });
 const initial=times.map(t=>{stage.at(p,s,t,false);return contextVisible();});
 const measure=()=>{
  let worst=0;
  for(const [i,t] of times.entries()){
   stage.at(p,s,t,false);
   if(contextVisible().some((seen,j)=>initial[i][j]&&!seen))return 100;
   const center=n.head.getWorldPosition(new Vector3());
   const up=new Vector3(0,1,0).applyQuaternion(stage.cam.quaternion);
   const radius=n.p.scale.x*.14;
   const top=center.clone().addScaledVector(up,radius).project(stage.cam);
   const bottom=center.clone().addScaledVector(up,-radius).project(stage.cam);
   const q=center.clone().project(stage.cam);
   const faceDir=new Vector3(0,0,1).applyQuaternion(n.head.getWorldQuaternion(new Quaternion()));
   const towardsEye=stage.cam.position.clone().sub(center).normalize();
   // 圆头本身在画内，并不代表观众看见了眼睛。白模正面色片的法线需朝向取景器。
   const facing=faceDir.dot(towardsEye);
   const facePenalty=Math.max(0,(s.viewSubject.includes('侧脸')?.08:.22)-facing);
   let shoulderPenalty=0;
   if(/肩/.test(s.viewSubject)&&n.torso){
    for(const side of [-1,1]){
     const edge=n.torso.localToWorld(new Vector3(side*.48,.48,0)).project(stage.cam);
     shoulderPenalty=Math.max(shoulderPenalty,Math.abs(edge.x)-.94,Math.abs(edge.y)-.95);
    }
   }
   const invalid=q.z< -1||q.z>1||stage.occluded(s.focus);
   const required=(s.requiredOnScreen||[]).some(id=>stage.cast[id]&&!stage.project(id).visible);
   // 头只是出现在画内还不够。反应镜至少要让头占画高四分之一。
   const scalePenalty=reaction?Math.max(0,.50-(top.y-bottom.y)):0;
   worst=Math.max(worst,(invalid||required?10:0)+Math.max(0,facePenalty,shoulderPenalty,scalePenalty,Math.abs(q.x)-.84,top.y-.97,-.97-bottom.y));
  }
  return worst;
 };
 if(measure()<.03)return false;
 stage.at(p,s,.5,false);
 const head=n.head.getWorldPosition(new Vector3()),eye=new Vector3(...original[0].eye);
 const dir=eye.clone().sub(head);
 if(dir.lengthSq()<1e-6)return false;
 const prior=head.clone().project(stage.cam);
 const aim=head.clone();aim.y-=role.height*(s.scale==='特写'?.025:.10);
 const right=new Vector3(1,0,0).applyQuaternion(stage.cam.quaternion);
 const tan=Math.tan(original[0].fov*Math.PI/360);
 const safetyDistance=role.height*(s.scale==='特写'?.19:.31)/tan;
 const distance=Math.max(reaction?Math.min(dir.length(),role.height*.37/tan):dir.length(),safetyDistance);
 // 沿眼睛到原机位的射线退开，保持正反打观察侧；在安全区内保留原本的左右留白。
 dir.normalize();
 const forward=new Vector3(0,0,1).applyQuaternion(n.head.getWorldQuaternion(new Quaternion())).setY(0).normalize();
 const up=new Vector3(0,1,0),cross=new Vector3().crossVectors(forward,dir).y;
 // 仅在人物原先的观察侧朝侧脸方向试角度。保留角度符号，防止为看见面部跨过人物朝向轴。
 for(const turn of [0,12,25,40,55])for(const scale of [1,1.15,1.35]){
  const ray=dir.clone().applyAxisAngle(up,-Math.sign(cross)*turn*Math.PI/180);
  if(turn&&new Vector3().crossVectors(forward,ray).y*cross<0)continue;
  const d=distance*scale,position=head.clone().addScaledVector(ray,d);
  const target=aim.clone().addScaledVector(right,-Math.max(-.48,Math.min(.48,prior.x))*d*tan*stage.cam.aspect);
  s.cameras=original.map(c=>({...c,eye:position.toArray(),aim:target.toArray()}));
  if(measure()<.03)return true;
 }
 s.cameras=original;
 return false;
}
