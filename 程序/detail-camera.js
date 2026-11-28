// 通过白模上真正可见的手部选取机位。先检查遮挡，再按模型建议的拍摄方向选最接近的一侧。
import {Vector3,Box3,Raycaster} from 'three';

export async function frameHands(stage,project,shot,actor){
 const frame=Math.min(shot.frames-1,shot.fieldCue?.touch?.[1]??Math.round((shot.frames-1)*.6));
 stage.prepare(project,shot);await stage.ready;stage.at(project,shot,frame/Math.max(1,shot.frames-1),false);
 const palms=[];
 const local=(shot.closeupProps||[]).find(item=>item.kind==='手和前臂');
 if(local){
  stage.set.children.find(node=>node.userData.fixture===local.id)?.traverseVisible(node=>{if(node.isMesh)palms.push(node);});
 }else if(shot.fieldCue?.person===actor&&stage.energy?.hands.visible){
  palms.push(...stage.energy.palms.filter(node=>node.visible));
 }else{
  stage.cast[actor]?.grips.traverseVisible(node=>{if(node.isMesh)palms.push(node);});
 }
 if(!palms.length)throw Error('这镜的白模里还看不到手。请先在「场景 → 局部特写」添加手和前臂，再试拍手部。');
 const bounds=new Box3(),ray=new Raycaster(),solids=[];
 const points=palms.map(palm=>{
  const box=new Box3().setFromObject(palm);bounds.union(box);return box.getCenter(new Vector3());
 });
 stage.world.traverseVisible(mesh=>{
  if(mesh.isMesh&&!palms.includes(mesh)&&!mesh.material?.wireframe&&(!mesh.material?.transparent||mesh.material.opacity>.55))solids.push(mesh);
 });
 const aim=bounds.getCenter(new Vector3()),size=bounds.getSize(new Vector3()).length();
 const preferred=new Vector3(...shot.cameras[1].eye).sub(aim).normalize();
 const distance=Math.max(.25,size*1.65),fov=42;
 let best=null;
 for(const height of [-.18,.05,.3,.6,1.2,2.2,4])for(let a=0;a<16;a++){
  const angle=a*Math.PI/8,dir=new Vector3(Math.cos(angle),height,Math.sin(angle)).normalize();
  const eye=aim.clone().addScaledVector(dir,distance);
  // 手心有一部分埋入车壳属于正常接触，比较两种表面真正的前后顺序。
  const visible=points.filter((point,j)=>{
   const radius=new Box3().setFromObject(palms[j]).getSize(new Vector3()).multiplyScalar(.25);
   return [[0,0,0],[0,1,0],[0,-1,0],[1,0,0],[-1,0,0],[0,0,1],[0,0,-1]].some(offset=>{
    const sight=new Vector3(...offset).multiply(radius).add(point).sub(eye);
    ray.set(eye,sight.clone().normalize());ray.far=sight.length()+size;
    const palm=ray.intersectObject(palms[j],false)[0];
    if(!palm)return false;
    ray.far=Math.max(0,palm.distance-.002);
    return !ray.intersectObjects(solids,false).length;
   });
  }).length;
  const score=visible*4+dir.dot(preferred);
  if(visible&&(!best||score>best.score))best={eye,score,visible};
 }
 if(!best)throw Error('现有布景把手部挡住了。请调整手或遮挡物的位置后重试。');
 const cam={eye:best.eye.toArray(),aim:aim.toArray(),fov};
 // 静止接触镜锁住接触位置，运动镜沿原轨迹平移，落幅停在可见的接触点。
 if(shot.move==='固定')shot.cameras=[structuredClone(cam),cam];
 else{
  const [a,b]=shot.cameras;
  shot.cameras=[{eye:new Vector3(...a.eye).sub(new Vector3(...b.eye)).add(best.eye).toArray(),
   aim:new Vector3(...a.aim).sub(new Vector3(...b.aim)).add(aim).toArray(),fov},cam];
 }
 return best.visible<points.length?'接触帧仍有手部被遮挡，请对照草稿后决定是否应用。':'';
}
