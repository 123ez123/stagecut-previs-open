// 所有时间均以项目帧计。负的触发帧让上一镜开始的反应在下一镜继续。
// 把反应叠在走位与已有姿态上，调快转头不改变车速、台词或剪点。
export const poseAxes=['yaw','lean','bank','look','pitch'];
export function strength(c,frame){
 const age=frame-c.signal-c.delay, ease=x=>x*x*(3-2*x);
 if(age<=0)return 0;
 if(age<c.attack)return ease(age/c.attack);
 const tail=age-c.attack-c.hold;
 return tail<=0?1:tail>=c.release?0:1-ease(tail/c.release);
}
export function poseAt(cues,frame){
 const out={yaw:0,lean:0,bank:0,look:0,pitch:0};
 for(const cue of cues||[]){const w=strength(cue,frame);for(const k of poseAxes)out[k]+=w*(cue[k]||0);}
 return out;
}
export function defaultCue(frame){return {name:'转向刺激',signal:frame,delay:2,attack:4,hold:4,release:6,yaw:0,lean:0,bank:0,look:18,pitch:0};}
// 一个反应可跨同场的剪点。允许从任意一镜修改，用场次帧重算每镜相对触发帧。
// 跳过演员未在场的镜头，同一场地在别的场次再次出现时也不会被误改。
export function writeCue(project,shot,actor,cue,change,remove=false){
 if(actor.directedPerformance&&('yaw' in change||'look' in change))change={...change,manualDirection:true};
 if(!cue.link){
  if(remove)actor.poseCues.splice(actor.poseCues.indexOf(cue),1);else Object.assign(cue,change);
  return;
 }
 let i=project.shots.indexOf(shot);while(i>0&&project.shots[i-1].scene===shot.scene)i--;
 const shots=[];let offset=0,origin=0;
 for(;i<project.shots.length&&project.shots[i].scene===shot.scene;i++){
  const s=project.shots[i];shots.push([s,offset]);if(s===shot)origin=offset;offset+=s.frames;
 }
 const edited={...cue,...change},signal=origin+edited.signal;
 const end=signal+edited.delay+edited.attack+edited.hold+edited.release;
 for(const [s,start] of shots){
  const a=s.actions.find(v=>v.actor===actor.actor);if(!a)continue;
  const index=a.poseCues?.findIndex(v=>v.link===cue.link)??-1;
  const keep=!remove&&(s===shot||(signal<start+s.frames&&end>start));
  if(keep){const copy={...edited,signal:signal-start};if(index>=0)a.poseCues[index]=copy;else (a.poseCues??=[]).push(copy);}
  else if(index>=0)a.poseCues.splice(index,1);
 }
}
