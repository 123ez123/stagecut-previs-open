// 机位基准按镜号保存在工程内。剪辑、对白和表演均使用当前值，复位只写摄影机字段。
export const cameraKeys=['cameras','lens','scale','move','support','focus','viewRig','cameraParts','cameraFollow','cameraLook','cameraPath','cameraBend','camHoldIn','camHoldOut','camRisePct','camFallPct','camEase','camEaseChosen','cameraEaseChosen','lookLock','trackingId','trackFixture','fixtureFocus','shutter','directorCamera','lockCameraHold','lockCameraAxis'];
const clone=structuredClone;
export function rememberCameras(project,origin='生成时'){
 const baselines=project.cameraBaselines??={};
 for(const s of project.shots){
  if(Object.hasOwn(baselines,s.id))continue;
  const fields=Object.fromEntries(cameraKeys.filter(k=>Object.hasOwn(s,k)).map(k=>[k,clone(s[k])]));
  baselines[s.id]={origin,fields,cameraWindow:clone(s.takeWindows?.camera??null)};
 }
 const ids=new Set(project.shots.map(s=>s.id));
 for(const id of Object.keys(baselines))if(!ids.has(id))delete baselines[id];
}
export function resetCamera(s,record,key){
 if(key===0||key===1){
  s.cameras[key]=clone(record.fields.cameras[key]);
  if(s.cameraParts||record.fields.cameraParts){s.cameraParts??=[null,null];s.cameraParts[key]=record.fields.cameraParts?.[key]??null;}
  return;
 }
 for(const name of cameraKeys){
  if(Object.hasOwn(record.fields,name))s[name]=clone(record.fields[name]);else delete s[name];
 }
 if(record.cameraWindow)(s.takeWindows??={}).camera=clone(record.cameraWindow);
 else if(s.takeWindows)delete s.takeWindows.camera;
 // AI 返修可能换掉了该镜的演员，旧的拍摄主体需要退回现有演员。
 if(!s.actions.some(a=>a.actor===s.focus)&&s.actions[0])s.focus=s.actions[0].actor;
}
export function comparisonShot(project,s,record){
 // 仍把临时镜头放在原序列的位置，以便表演与相邻镜的速度衔接保持一致。
 const temp={...s,takeWindows:s.takeWindows?{...s.takeWindows}:undefined};
 resetCamera(temp,record);
 return {project:{...project,shots:project.shots.map(item=>item===s?temp:item)},shot:temp};
}

// 绑定车身、注视或子镜采样时，存储坐标与屏幕上的实际机位可能不同。
// 在同一场景采样基准和当前帧，再换算成可继续拖动的关键帧数据。
export function restoreRenderedKey(project,shot,record,key,stage){
 const other=1-key;
 const old=comparisonShot(project,shot,record);
 function sample(p,s,k){
  stage.at(p,s,k,false);
  return {...stage.cameraData(),roll:stage.currentRoll*180/Math.PI};
 }
 const want=[];
 want[key]=sample(old.project,old.shot,key);want[other]=sample(project,shot,other);
 resetCamera(shot,record,key);
 const delta=(a,b)=>a.map((n,i)=>n-b[i]);
 const different=d=>d.some(n=>Math.abs(n)>1e-7);
 function mismatch(k){
  const now=sample(project,shot,k),dest=want[k];
  return different([...delta(dest.eye,now.eye),...delta(dest.aim,now.aim),dest.roll-now.roll,dest.fov-now.fov]);
 }
 if(!mismatch(key)&&!mismatch(other))return;
 // 当原始表演来自分切窗口，显式取局部机位再校正；两个端点不会共用旧时间映射。
 if(shot.takeWindows)delete shot.takeWindows.camera;
 for(const k of [key,other]){
  const cam=shot.cameras[k],now=sample(project,shot,k),dest=want[k];
  const move=delta(dest.eye,now.eye),aim=delta(dest.aim,now.aim);
  if(different(move))cam.eye=cam.eye.map((n,i)=>n+move[i]);
  if(different(aim))cam.aimTrim=aim.map((n,i)=>n+(cam.aimTrim?.[i]||0));
  if(Math.abs(dest.roll-now.roll)>1e-7)cam.roll=dest.roll;
  if(Math.abs(dest.fov-now.fov)>1e-7)cam.fov=dest.fov;
 }
}
