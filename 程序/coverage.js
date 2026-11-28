import {fitFreshFloorMark} from './floor-mark-coverage.js';
import {fitWindowSignal} from './window-signal.js';
import {fitFreshWheel} from './wheel-visibility.js';
import {fitFreshFace} from './face-coverage.js';
import {detailFixture,fixtureReading,fitFreshFixture} from './framing-target.js';
import {reverseTravel} from './cut_axis.js';
import {crossesAxis} from './qa.js';
// 只在新拍一稿时试机位，导演手调的镜头不会在下次打开时重新取景。
export async function coverage(p,stage,{firstRehearsal=false,onProgress}={}){
 const report=[];
 for(let i=0;i<p.shots.length;i++){
  const s=p.shots[i];
  if(onProgress){
   onProgress(i,p.shots.length,s.id);
   // 已就绪的三维资源会立即返回，显式让出一次界面刷新，避免多镜校验期间进度停在首镜。
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  stage.prepare(p,s);await stage.ready;
  const signal=firstRehearsal?await fitWindowSignal(p,s,stage):false;
  if(signal){
   s.windowSignalFit=signal;
   stage.prepare(p,s);await stage.ready;
  }
  const fixture=detailFixture(p,s);
  const subject=s.viewRig?.gazeActor||s.focus,original=structuredClone(s.cameras),main=p.roles.find(r=>r.id===subject);
  const interaction=s.prop&&(s.events||[]).find(e=>['取物','放下','滑动'].includes(e.kind));
  const sample=interaction?[...new Set([0,.25,.5,.75,interaction.at,1])]:[0,.25,.5,.75,1];
  function score(){
   // 两个可读性相同的机位，优先沿用上一镜的银幕方向。必要的道具可读性权重更高。
   let cost=(crossesAxis(p.shots[i-1],s,p)?12:0)+(reverseTravel(p.shots[i-1],s)?17:0);for(const t of sample){
    stage.at(p,s,t,false);const chest=stage.project(subject,.72),head=stage.project(subject,.86);
    const detail=s.lens==='细节'&&stage.prop.visible;
    if(fixture){const f=fixtureReading(stage,fixture);if(!f.inFrame||f.blocked)cost+=28;}
    if(!detail&&!fixture){
     if(!chest.visible)cost+=16;if(!head.visible)cost+=10;
     if(stage.occluded(subject))cost+=10;
     if(Math.abs(chest.x)>.86)cost+=2;
    }
    const contact=interaction&&Math.abs(t-interaction.at)<.24&&stage.prop.visible;
    if(detail||contact||s.scale==='特写'&&stage.prop.visible){
     const n=stage.prop.position.clone().project(stage.cam);
     const view=stage.detailVisibility();if(view.hidden)cost+=28;
     if(detail&&view.span<.092)cost+=8;
     if(contact&&view.span<.068)cost+=18;
     if(contact&&(Math.abs(n.y)>.58||Math.abs(n.x)>.72))cost+=11;
     if(Math.abs(n.x)>.87||Math.abs(n.y)>.84||n.z>1||n.z< -1)cost+=25;
    }
    if(['全景','远景'].includes(s.scale)&&s.actions.length<=12){
     for(const a of s.actions){
       if(a.continuityExtra)continue;
       if(!stage.project(a.actor,.72).visible)cost+=2;
       if(s.actions.length>=5&&stage.occluded(a.actor))cost+=3;
      }
    }
   }return cost;
  }
  let best=original,min=score(),before=min;
  if(s.repairLocks?.camera){report.push({id:s.id,before,after:min,cameraLocked:true});continue;}
  // 导演单给出的观察侧及眼位是叙事决定。不以提高可见性为由把窗外机位绕进室内。
  if(s.directorCamera){
   if(firstRehearsal&&fixture&&fitFreshFixture(p,s,fixture,stage)){
    s.fixtureFocus=fixture.id;report.push({id:s.id,before,after:score(),framedFixture:fixture.id});
   }else if(firstRehearsal&&!fixture&&fitFreshWheel(p,s,stage)){
    report.push({id:s.id,before,after:score(),framedWheel:true});
   }else if(firstRehearsal&&!fixture&&fitFreshFloorMark(p,s,stage)){
    report.push({id:s.id,before,after:score(),framedFloorMark:true});
   }else if(firstRehearsal&&!fixture&&fitFreshFace(p,s,stage)){
    report.push({id:s.id,before,after:score(),framedFace:subject});
   }else report.push({id:s.id,before,after:min});
   continue;
  }
  if(min>=8){
   for(const degrees of [0,18,-18,38,-38,65,-65,100,-100,160]){
    for(const zoom of [1.08,1.45]){
     const ang=degrees*Math.PI/180;
     s.cameras=original.map(c=>{
      const [x,y,z]=c.eye.map((v,i)=>v-c.aim[i]);const [ax,ay,az]=c.aim;
      return {...c,eye:[ax+zoom*(x*Math.cos(ang)+z*Math.sin(ang)),Math.max(.04,ay+zoom*y+(zoom-1)*main.height*.3),az+zoom*(z*Math.cos(ang)-x*Math.sin(ang))]};
     });
     const next=score()+Math.abs(degrees)*.018+(zoom-1)*.4;
     if(next<min){min=next;best=s.cameras;}
    }
    if(min<1)break;
   }
  }
  s.cameras=best;
  if(min>=8&&interaction&&s.lens!=='细节'){
   // 走到桌前放东西时，镜头要同时读得出人物和接触点。取样真实三维位置后试拍跟移。
   const oldMove=s.move,oldTracking=s.trackingId,oldHold=s.camHoldOut;let followed=false;
   const targets=[0,1].map(t=>{stage.at(p,s,t,false);const actor=stage.cast[s.focus].p.position;
    const item=stage.prop.position.clone(),ratio=t===0?.25:.62;
    return [actor.x*(1-ratio)+item.x*ratio,(actor.y+main.height*.67)*(1-ratio)+item.y*ratio,actor.z*(1-ratio)+item.z*ratio];});
   s.move='横移';s.trackingId=s.focus;s.camHoldOut=0;
   for(const yaw of [.85,-.85,1.55,-1.55,2.4,-2.4,0,3.14]){
    for(const distance of [1.5,2.4,3.6]){
     s.cameras=targets.map(aim=>({aim,eye:[aim[0]+distance*Math.sin(yaw),aim[1]+distance*.47,aim[2]+distance*Math.cos(yaw)],fov:48}));
     const value=score()+.03;if(value<min){min=value;best=s.cameras;followed=true;}
    }
   }
   if(!followed){s.move=oldMove;s.trackingId=oldTracking;s.camHoldOut=oldHold;}
   s.cameras=best;
  }
  if(min>=8&&s.lens==='细节'&&s.prop){
   const points=[];for(const t of sample){stage.at(p,s,t,false);if(stage.prop.visible)points.push(stage.prop.position.clone());}
   if(points.length){
    const xyz=['x','y','z'],aim=xyz.map(k=>(Math.min(...points.map(v=>v[k]))+Math.max(...points.map(v=>v[k])))/2);
    const radius=Math.max(.32,...points.map(v=>Math.hypot(...xyz.map((k,i)=>v[k]-aim[i]))));
    // 若上一组景别把道具甩出框，用道具全程的包围范围重新找机位，同时检查起、中、尾。
    for(const yaw of [0,.8,-.8,1.6,-1.6,3.14]){
     for(const pitch of [.42,.95,1.75]){
     const d=radius*3.1;s.cameras=original.map(c=>({...c,aim:[...aim],eye:[aim[0]+d*Math.sin(yaw),aim[1]+d*pitch,aim[2]+d*Math.cos(yaw)],fov:42}));
     const value=score();if(value<min){min=value;best=s.cameras;}if(!value)break;
     }if(!min)break;
    }
   }
  }
  s.cameras=best;report.push({id:s.id,before,after:score()});
  if(i%4===0)await new Promise(resolve=>setTimeout(resolve,0));
 }
 if(onProgress&&p.shots.length)onProgress(p.shots.length,p.shots.length,p.shots.at(-1).id);
 return report;
}
