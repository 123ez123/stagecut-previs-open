import {attentionChecks,readAttention,attentionIssues,cutFaces,cutFaceIssues} from './acting-audit.js';
import {screenTravelIssues} from './screen-travel.js';
import {signalVisibilityIssues} from './signal-visibility.js';
import {specifiedWheel,readWheel,checkWheel} from './wheel-visibility.js';
import {isSignalTransfer} from './signal-transfer.js';
import {closeupPresets,sceneBlocks} from './closeup-props.js';
import {validWhitebox} from './whitebox.js';
import {validCrowds} from './crowd.js';
import {groundOverlaps} from './ground-overlap.js';
import {detailFixture,fixtureReading,inspectHandProp} from './framing-target.js';
import {defaultRampPercent} from './camera-path.js';
import {reverseTravel,axisIntent} from './cut_axis.js';
import {blockingIssues,continuityFrames,cutTimingIssues,readBlockingFrame,stageCutIssues} from './shot-continuity.js';
// 可量化的检查只给出证据；视线、动机、遮挡和有意越轴仍由看片判断。
import {motion} from './motion.js';
import catalog from './catalog.json';
// 镜头表中的同场角色也包括画外动作，轴线应来自这次切镜的表演关系。
function cutAxis(prev,s,p,before,after){
 if(!prev||prev.scene!==s.scene||s.jumpCut||axisIntent(s))return null;
 const participants=sh=>sh.actions.filter(a=>!a.continuityExtra).map(a=>a.actor);
 const left=participants(prev),right=participants(s),common=right.filter(id=>left.includes(id));
 if(common.length<2)return null;
 const focus=s.focus,oldFocus=prev.focus;
 const relevant=[focus,oldFocus,s.shoulderActor,prev.shoulderActor,s.viewRig?.gazeActor,prev.viewRig?.gazeActor,
  ...(s.requiredOnScreen||[]),...(prev.requiredOnScreen||[])];
 const subjects=[...new Set(relevant.filter(id=>id&&common.includes(id)))];
 // 正反打两人的连线明确；多人的镜头若有数种连线，就不能按演员表顺序猜。
 if(subjects.length===1&&common.length===2&&common.includes(focus)&&common.includes(oldFocus))subjects.push(common.find(id=>id!==subjects[0]));
 if(subjects.length!==2||!common.includes(focus)||!common.includes(oldFocus))return null;
 const [a,b]=subjects;
 // 两辆并行车由行进轴检查，而非两车间不断旋转的连线。
 if(p&&subjects.every(id=>['赛车','汽车'].includes(p.roles.find(r=>r.id===id)?.profile))){
  const [u,v]=subjects.map(id=>{const m=s.actions.find(row=>row.actor===id);return [m.end[0]-m.start[0],m.end[1]-m.start[1]];});
  if(Math.min(Math.hypot(...u),Math.hypot(...v))>.5&&u[0]*v[0]+u[1]*v[1]>.9*Math.hypot(...u)*Math.hypot(...v))return null;
 }
 function side(sh,end,sample){
  function position(id){
   if(!sample)return sh.actions.find(row=>row.actor===id)[end?'end':'start'];
   const actor=sample.actors.get(id);return actor?[actor.x,actor.z]:null;
  }
  const eye=sample?.eye||sh.cameras[end?1:0].eye;
  const x=position(a),y=position(b);if(!x||!y)return 0;
  const dx=y[0]-x[0],dz=y[1]-x[1],length=Math.hypot(dx,dz);
  if(length<.1)return 0;
  const offset=((eye[2]-x[1])*dx-(eye[0]-x[0])*dz)/length;
  // 在演员眼位、中性轴上及远机位的近轴角都不能断定银幕方向翻转。
  const distance=Math.min(Math.hypot(eye[0]-x[0],eye[2]-x[1]),Math.hypot(eye[0]-y[0],eye[2]-y[1]));
  return Math.abs(offset)<=Math.max(.10,distance*Math.sin(10*Math.PI/180))?0:Math.sign(offset);
 }
 return side(prev,true,before)*side(s,false)<0?subjects:null;
}
export function crossesAxis(prev,s,p){return !!cutAxis(prev,s,p);}
export function inspect(p,stage){
 const out=[],add=(s,msg,level='提示')=>out.push({id:s.id,msg,level});
 const actor=(s,r)=>s.actions.find(a=>a.actor===r);
 let previousSamples=[],previousFaces;
 for(let i=0;i<p.shots.length;i++){
   const s=p.shots[i],prev=p.shots[i-1],fixture=detailFixture(p,s),handDetail=inspectHandProp(s,p);let off=0,propEdge=0,propHidden=0,fixtureMiss=0,occlusion=0,positions=[];const required=new Map();
   for(const warning of groundOverlaps(p,s))add(s,warning,'地面重叠');
   const wheel=specifiedWheel(p,s),wheelSamples=[],povWithoutActor=s.viewRig?.eyes&&!s.viewRig?.gazeActor;
   const last=s.frames-1,quarterFrames=new Set([0,.25,.5,.75,1].map(q=>Math.round(q*last))),samples=[];
   const attention=attentionChecks(p,s);
   const frames=new Set(continuityFrames(s,p.fps));
   const screen=s.directorCard?.screen,checkpointFrames=new Set();let checkpointMiss=0;
   if(fixture&&screen){
     // 只检查已经对应到实体的道具。导演指定的可读窗口可能不在首、中、尾。
     for(const fraction of [.1,.5,.9]){
       const f=Math.min(last,Math.round((screen.revealAt+screen.readFor*fraction)*p.fps));
       checkpointFrames.add(f);
     }
   }
   if(wheel)for(const sec of [.25,.45,.65,.85,1.05,1.25,1.5])frames.add(Math.min(last,Math.round(sec*p.fps)));
   for(const f of [...new Set([...frames,...checkpointFrames,...attention.keys()])].sort((a,b)=>a-b)){
     stage.at(p,s,f/Math.max(1,last),false);
     readAttention(stage,attention.get(f));
     if(f===0)out.push(...cutFaceIssues(p,prev,s,previousFaces,cutFaces(stage,s)));
     if(f===last)previousFaces=cutFaces(stage,s);
     if(checkpointFrames.has(f)){
       const v=fixtureReading(stage,fixture);
       if(!v.inFrame||v.blocked||v.clear<.65)checkpointMiss++;
     }
     if(!frames.has(f))continue;
     samples.push(readBlockingFrame(stage,s,f));
     if(wheel)wheelSamples.push({frame:f,...readWheel(stage,wheel)});
     if(!quarterFrames.has(f))continue;
     if(fixture){const v=fixtureReading(stage,fixture);if(!v.inFrame||v.blocked)fixtureMiss++;}const subject=s.viewRig?.gazeActor||s.focus,c=stage.project(subject,.72);if(!povWithoutActor&&!wheel){if(!c.visible)off++;else if(stage.occluded(subject))occlusion++;}positions.push(c);for(const id of s.requiredOnScreen||[]){if(id!==s.focus&&s.actions.some(a=>a.actor===id)&&!stage.project(id,.7).visible)required.set(id,(required.get(id)||0)+1);}if(handDetail&&stage.prop.visible){if(stage.detailVisibility().hidden)propHidden++;const key=stage.prop.position.clone().project(stage.cam);if(Math.abs(key.y)>.88||Math.abs(key.x)>.9)propEdge++;}
   }
   out.push(...attentionIssues(p,s,attention),...blockingIssues(p,s,samples),...cutTimingIssues(p,prev,s,previousSamples.at(-1)),...stageCutIssues(p,prev,s,previousSamples,samples));
   const axis=cutAxis(prev,s,p,previousSamples.at(-1),samples[0]);
   previousSamples=samples;
   out.push(...screenTravelIssues(p,s,stage),...signalVisibilityIssues(p,s,stage));
   for(const [id,count] of required)add(s,p.roles.find(r=>r.id===id).name+' 必须留在画内，现有 '+count+'/'+quarterFrames.size+' 个采样点出画。','构图');
   if(wheel){const issue=checkWheel(s,wheel,wheelSamples,p.fps);if(issue)out.push(issue);}
   if(checkpointMiss)add(s,'导演要求从 '+screen.revealAt+' 秒开始看清「'+fixture.name+'」，实际在可读时段有 '+checkpointMiss+'/'+checkpointFrames.size+' 个采样点出画或被挡。','道具构图');
   else if(fixtureMiss&&!checkpointFrames.size)add(s,'拍摄对象「'+fixture.name+'」在 '+fixtureMiss+'/'+quarterFrames.size+' 个采样点遇到画框边缘或遮挡。','道具构图');
   if(propHidden>=3)add(s,'道具「'+s.prop.name+'」在 '+propHidden+'/'+quarterFrames.size+' 个采样点被实体遮住。','道具遮挡');
   if(propEdge)add(s,'关键道具在 '+propEdge+'/'+quarterFrames.size+' 个采样点贴近画框边缘。','道具构图');
   if(!fixture&&occlusion>=3)add(s,'主体头胸在 '+occlusion+'/'+quarterFrames.size+' 个采样点被其他人物或布景同时遮住。','遮挡');
   if(off&&!fixture&&!(s.lens==='细节'&&s.prop&&!isSignalTransfer(p,s)))add(s,'主体上身有 '+off+'/'+quarterFrames.size+' 个采样点出画。','构图');
   if(!s.source?.trim())add(s,'需要补上对应的剧本原文。','拆镜');
   if(!s.intent?.trim())add(s,'需要写明这一镜观众要看见什么。','拆镜');
   if(s.prop&&!isSignalTransfer(p,s)&&!s.prop.offscreen&&![s.prop.fromActor,s.prop.toActor].every(id=>actor(s,id)))add(s,'道具持有人在本镜调度表中缺席。','道具');
   for(const a of s.actions){
     const m=motion(p,s,a);
     if(a.teleport&&a.teleport.frame>0&&a.teleport.frame<s.frames){
       // 只抽这一跳前后两帧。相机与角色一起瞬移时，首/中/尾三张图看不出布景跳变。
       const cut=a.teleport.frame,last=s.frames-1;
       stage.at(p,s,(cut-1)/last,false);const oldCam=stage.cameraData().eye,from=stage.project(a.actor);
       stage.at(p,s,cut/last,false);const newCam=stage.cameraData().eye,to=stage.project(a.actor);
       const d=Math.hypot(...newCam.map((v,i)=>v-oldCam[i]));
       if(from.visible&&to.visible&&d>Math.max(.15,m.gap*.5)&&Math.hypot(to.x-from.x,to.y-from.y)<.17)
         add(s,'第 '+cut+' 帧相机随瞬移移动 '+d.toFixed(2)+' 米，角色在画框中的位置几乎相同。需要看清两个落点时，可解除本镜跟拍。','构图');
     }
     if(m.minFrames>s.frames)add(s,'当前镜长无法在速度上限内走完 '+m.distance.toFixed(2)+' 米。','速度');
     if(!a.teleport&&a.action==='跑'&&m.peak<2&&!p.roles.find(r=>r.id===a.actor).float)add(s,'快速移动只涉及 '+m.distance.toFixed(2)+' 米，峰值 '+m.peak.toFixed(2)+' 米/秒。画面按短距起动或原地处理。','调度');
   }
   if(!prev||prev.scene!==s.scene)continue;
   if(prev.prop&&s.prop&&!isSignalTransfer(p,s)&&!isSignalTransfer(p,prev)&&!prev.prop.restOn&&!s.prop.restOn&&!(prev.events||[]).some(e=>['放下','滑动'].includes(e.kind))&&(prev.prop.id||prev.prop.name)===(s.prop.id||s.prop.name)&&prev.prop.toActor!==s.prop.fromActor)add(s,'上一镜结束和本镜开头的道具持有人不同。','道具');
   if(reverseTravel(prev,s))add(s,'同向行进的角色切镜后在银幕上反向，复看片段或用中性机位过渡。','运动方向');
   if(axis){
    const names=axis.map(id=>p.roles.find(r=>r.id===id)?.name||id);
    out.push({id:s.id,previousId:prev.id,previousFrame:prev.frames-1,frame:0,code:'actor-axis',level:'轴线',msg:prev.id+' 末帧至 '+s.id+' 首帧，机位换到了 '+names.join(' 与 ')+' 连线的另一侧，请连看剪点。'});
   }
 }
 return out;
}
export function validate(p){
 const fail=m=>{throw Error('工程数据有误：'+m);},number=Number.isFinite;
 if(!p||p.format!=='stagecut/1'||p.fps!==24||typeof p.title!=='string'||typeof p.script!=='string')fail('格式或帧率');
 for(const k of ['shots','sets','roles'])if(!Array.isArray(p[k])||!p[k].length||new Set(p[k].map(o=>o.id)).size!==p[k].length)fail(k+' 为空或编号重复');
 for(const r of p.roles)if(typeof r.name!=='string'||!number(r.height)||r.height<=0||!number(r.lift)||!/^#[a-f\d]{6}$/i.test(r.color))fail('角色参数');
 for(const r of p.roles)if(r.profile!==undefined&&!Object.hasOwn(catalog.profiles,r.profile))fail('未知的角色物理类型');
 for(const set of p.sets)for(const a of set.assets||[])if(!['image','glb'].includes(a.type)||typeof a.data!=='string'||!a.data.startsWith('data:')||![a.x,a.y,a.z,a.yaw,a.scale].every(number))fail('场景资产');
 const positive=v=>number(v)&&v>0;
 const customBlock=b=>b.kind==='自定义白模'&&validWhitebox({name:b.name,size:[b.w,b.h,b.d],parts:b.whitebox});
 for(const r of p.roles)for(const k of ['walkMps','runMps','floatMps','accel','widthScale','depthScale'])if(r[k]!==undefined&&!positive(r[k]))fail('全局尺寸或速度');
 for(const item of p.propSizes||[])if(typeof item.id!=='string'||!positive(item.scale))fail('道具尺寸');
 for(const set of p.sets){
   if(set.crowds!==undefined&&!validCrowds(set.crowds))fail('场景人群');
   for(const scale of Object.values(set.pieceScales||{}))if(!positive(scale))fail('场景块尺寸');
   for(const b of set.blocks||[])if(![b.x,b.y,b.z,b.yaw].every(number)||![b.w,b.h,b.d,b.scale].every(positive))fail('自建遮挡物');
   for(const b of set.blocks||[])if((b.kind==='自定义白模'||b.whitebox!==undefined)&&!customBlock(b))fail('自定义白模');
 }
 if(p.whiteboxPresets!==undefined&&(!Array.isArray(p.whiteboxPresets)||p.whiteboxPresets.length>30||p.whiteboxPresets.some(v=>!validWhitebox(v))))fail('白模预设');
 const ids=p.roles.map(r=>r.id),sets=p.sets.map(s=>s.id),vec=v=>Array.isArray(v)&&v.length===3&&v.every(number);
 for(const s of p.shots){
  if(!sets.includes(s.scene)||!Number.isInteger(s.frames)||s.frames<1||s.frames>14400||!Array.isArray(s.actions)||!s.actions.some(a=>a.actor===s.focus))fail('镜号 '+s.id);
  if(s.crowdStartFrame!==undefined&&(!Number.isSafeInteger(s.crowdStartFrame)||s.crowdStartFrame<0))fail('人群起始帧 '+s.id);
  if(s.closeupProps!==undefined){
   if(!Array.isArray(s.closeupProps)||s.closeupProps.some(b=>!b||typeof b.id!=='string'||!b.id||typeof b.name!=='string'||
    !(Object.hasOwn(closeupPresets,b.kind)||Object.hasOwn(catalog.fixtures,b.kind)||customBlock(b))||
    (b.whitebox!==undefined&&!customBlock(b))||
    ![b.x,b.y,b.z,b.yaw].every(number)||![b.w,b.h,b.d,b.scale].every(positive)))fail('本镜局部道具 '+s.id);
   const blocks=sceneBlocks(p.sets.find(v=>v.id===s.scene),s);
   if(new Set(blocks.map(b=>b.id)).size!==blocks.length)fail('本镜道具编号重复 '+s.id);
  }
  if(!s.actions.every(a=>ids.includes(a.actor)&&vec(a.start)&&vec(a.end)&&number(a.speed)&&a.speed>0))fail('动作 '+s.id);
  for(const a of s.actions)for(const k of ['look','lookUp','lean','bank','via','liftKeys','gestureKeys'])if(a[k]!==undefined&&(!Array.isArray(a[k])||a[k].length!==2||!a[k].every(number)))fail('姿态或路线 '+s.id);
  for(const a of s.actions){
   for(const k of ['scaleKeys','groundLevels'])if(a[k]!==undefined&&(!Array.isArray(a[k])||a[k].length!==2||!a[k].every(v=>number(v)&&(k==='scaleKeys'?v>0:v>=0))))fail('地面和变身关键帧 '+s.id);
   for(const k of ['holdIn','holdOut'])if(a[k]!==undefined&&(!number(a[k])||a[k]<0||a[k]>=1))fail('人物停留比例 '+s.id);
   if(a.teleport&&(!Number.isInteger(a.teleport.frame)||a.teleport.frame<0||a.teleport.frame>14400||a.rideOn))fail('瞬移帧或骑乘绑定 '+s.id);
   const fx=a.elastic;
   if(fx&&(!Number.isInteger(fx.frame)||Math.abs(fx.frame)>14400||!number(fx.amount)||fx.amount<.05||fx.amount>.65||![fx.attack,fx.release].every(n=>Number.isInteger(n)&&n>=1&&n<=14400)))fail('挤压伸展参数 '+s.id);
   if((a.holdIn||0)+(a.holdOut||0)>.95)fail('运动时段太短 '+s.id);
  }
  for(const d of s.dialogue||[])if(typeof d.text!=='string'||typeof d.speaker!=='string'||(d.timelineFrame!==undefined&&!Number.isSafeInteger(d.timelineFrame))||(d.clip!==undefined&&(typeof d.clip!=='string'||!Number.isSafeInteger(d.frame)||!positive(d.samples))))fail('对白 '+s.id);
  if(s.axisIntent!=null&&(typeof s.axisIntent!=='string'||s.axisIntent.length>160))fail('越轴说明 '+s.id);
  if(s.cameraPath!=null&&!['直线','曲线','绕主体'].includes(s.cameraPath))fail('机位路线 '+s.id);
  if(s.camRisePct!=null||s.camFallPct!=null){
   const ramps=[s.camRisePct??defaultRampPercent,s.camFallPct??defaultRampPercent];
   if(ramps.some(v=>!Number.isInteger(v)||v<0||v>100)||ramps[0]+ramps[1]>100)fail('运镜缓入缓出时长 '+s.id);
  }
  if(s.cameraBend!=null&&!vec(s.cameraBend))fail('机位弯点 '+s.id);
  if(s.cameras?.length!==2||!s.cameras.every(c=>vec(c.eye)&&vec(c.aim)&&number(c.fov)&&c.fov>=10&&c.fov<=100))fail('机位 '+s.id);
 }
 return p;
}
