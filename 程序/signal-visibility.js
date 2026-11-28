import {Raycaster,Vector3} from 'three';
import {signalEventColor,signalState} from './performance.js';

function visible(node){
 for(let n=node;n;n=n.parent)if(!n.visible)return false;
 return true;
}
function viewRequires(shot,name,spec){
 if(spec&&shot.fixtureFocus===spec.id)return true;
 const subject=shot.viewSubject||'',intent=shot.directorCard?.purpose||shot.intent||'';
 // 剧本中可能只是发生了远处/画外提示。机位的观看目标或本镜目的须点名这个物体。
 const statements=[...subject.split(/[，、。；]/),...intent.split(/[，。；]/)];
 return statements.some(line=>line.includes(name)&&
  !/画外|镜外|不入画|不入镜|不可见|看不见|故意遮|始终遮住|不必看见|不拍|只听|不要拍|避开/.test(line)&&
  (subject.includes(line)||/看到|看见|看清|给观众看|揭示|可见|亮起|逐段|闪灭/.test(line)));
}
function lampParts(stage,p,shot,name,color){
 const fixture=stage.set?.children.find(n=>n.userData.label===name&&n.userData.lamps);
 if(fixture)return fixture.userData.lamps[color]?.children||[];
 const r=p.roles.find(r=>r.name===name&&r.signal);
 const lamp=r&&stage.cast?.[r.id]?.signal;
 return lamp?[lamp]:[];
}
function testLamps(stage,meshes){
 const ray=new Raycaster(),centers=[];
 for(const mesh of meshes){
  if(!visible(mesh))continue;
  const xyz=mesh.getWorldPosition(new Vector3()),ndc=xyz.clone().project(stage.cam);
  if(Math.max(Math.abs(ndc.x),Math.abs(ndc.y),Math.abs(ndc.z))>1)continue;
  ray.setFromCamera(ndc,stage.cam);ray.near=stage.cam.near;ray.far=stage.cam.position.distanceTo(xyz)+.001;
  const first=ray.intersectObjects(stage.world.children,true).find(hit=>visible(hit.object));
  centers.push(first?.object===mesh);
 }
 return {inFrame:centers.length,clear:centers.some(Boolean)};
}
export function signalVisibilityIssues(p,shot,stage){
 const last=shot.frames-1;if(last<1)return [];
 const sets=p.sets?.find(s=>s.id===shot.scene)?.blocks||[],notes=[],frozen=new Map(),previous=new Map();
 // 一个曝光帧里发生多次变色，只有最后真正画出的状态能作为画面证据。
 const events=new Map();
 for(const e of shot.events||[]){
  const color=signalEventColor(e.kind);
  if(color&&Number.isFinite(e.at)){
   const frame=Math.ceil(last*e.at-1e-8),id=JSON.stringify([e.target,frame]);
   const saved=events.get(id);if(!saved||e.at>=saved.e.at)events.set(id,{e,color,frame});
  }
 }
 for(const {e,color,frame} of [...events.values()].sort((a,b)=>a.frame-b.frame)){
  const name=e.target,spec=sets.find(b=>b.name===name),role=p.roles?.find(r=>r.name===name&&r.signal);
  if((!spec&&!role)||!viewRequires(shot,name,spec))continue;
  const initial=spec?'red':'off',before=signalState(p,shot,name,(frame-1)/last,initial);
  const after=signalState(p,shot,name,frame/last,initial);
  if(after!==color)continue;
  if(before===after){
   // 镜头首帧可以声明入镜灯态，单凭默认初始色不能断言错过了变色。
   if(frame===0)continue;
   // 画面持续显示同一个状态时，连续多个“再亮一次”作为一条记录，保留每个事件帧。
   if(!previous.has(name)||previous.get(name)!==color)frozen.delete(name);
   let item=frozen.get(name);if(!item){item={id:shot.id,level:'信号节奏',code:'signal-no-change',severity:'check',frame,object:name,eventFrames:[]};notes.push(item);frozen.set(name,item);}
   item.eventFrames.push(frame);
   item.msg=name+' 在第 '+item.eventFrames.map(f=>f+1).join('、')+' 帧重复写入同一灯态，画面没有新的变色。若要求逐段点亮，请给各段可分别点亮的灯体。';
  }else{
   frozen.delete(name);
   const samples=[];
   if(frame>0&&before!=='off')samples.push([frame-1,before]);
   if(after!=='off')samples.push([frame,after]);
   const unread=[];
   for(const [f,lit] of samples){
    stage.at(p,shot,f/last,false);stage.world.updateMatrixWorld(true);
    const meshes=lampParts(stage,p,shot,name,lit);
    if(!meshes.length)continue;
    const measure=testLamps(stage,meshes);
    if(!measure.clear)unread.push('第 '+(f+1)+' 帧'+(measure.inFrame?'亮灯面中心的取样射线均被挡住':'亮灯面中心均未入画'));
   }
   if(unread.length)notes.push({id:shot.id,level:'信号遮挡',code:'signal-visibility',frame:Math.max(0,frame-1),object:name,
    eventFrames:[frame],severity:'check',msg:name+' 第 '+(frame+1)+' 帧'+e.kind+'。'+unread.join('，')+'，连看灯面确认观众能看清变化。'});
  }
  previous.set(name,color);
 }
 return notes;
}
