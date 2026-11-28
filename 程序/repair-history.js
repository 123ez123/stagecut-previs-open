// 仅在返修稿通过校验、即将生效时保留原镜。历史记录归入工程，方便重开后恢复。
const cameraKeys=['cameraFollow','cameraLook','cameraParts','cameraEaseChosen','focus','scale','lens','move','cameras','viewRig','cameraPath','cameraBend','camHoldIn','camHoldOut','camRisePct','camFallPct','camEase','camEaseChosen','lookLock','requiredOnScreen','trackingId','support','trackFixture','fixtureFocus','shutter','directorCamera','lockCameraHold','lockCameraAxis'];
const blockingKeys=['frames','tempo','actions','dialogue','prop','events','soundCues','coastCue','fieldCue','lightExit','fixtureKeys','fixtureVisibility','settleSeconds','entryDamage','entrySignals','performance'];
const clone=structuredClone;
function copyKeys(from,to,keys){
 for(const k of keys){if(Object.hasOwn(from,k))to[k]=clone(from[k]);else delete to[k];}
}
export function guardRevision(original,proposed,{acting=true,timing=false}={}){
 const draft=clone(proposed),locks=original.repairLocks||{};
 draft.id=original.id;draft.repairLocks={...locks};
 // 返修时保留手工摆进这一镜的局部道具。
 copyKeys(original,draft,['closeupProps']);
 if(original.axisIntent)draft.axisIntent=original.axisIntent;
 if(locks.camera||locks.acting||!acting)draft.scene=original.scene;
 if(locks.camera){
  copyKeys(original,draft,cameraKeys);
  if(original.takeWindows?.camera)(draft.takeWindows??={}).camera=clone(original.takeWindows.camera);
  const required=new Set([original.focus,original.lookLock,original.trackingId,original.viewRig?.actor,original.viewRig?.gazeActor,original.cameraFollow?.actor,original.cameraLook?.actor,...(original.requiredOnScreen||[])]);
  for(const a of original.actions)if(required.has(a.actor)&&!draft.actions.some(v=>v.actor===a.actor))draft.actions.push(clone(a));
 }
 if(locks.acting||!acting){
  // 只修构图时继承之前拍好的动作与对白。即使 AI 返回了重新估算的表演也不覆盖。
  copyKeys(original,draft,blockingKeys);
  if(original.directorCard?.previs&&draft.directorCard?.previs){
   draft.directorCard.previs.motions=clone(original.directorCard.previs.motions);
   draft.directorCard.seconds=original.directorCard.seconds;
  }
  if(original.takeWindows?.scene)(draft.takeWindows??={}).scene=clone(original.takeWindows.scene);
  if(!draft.actions.some(a=>a.actor===draft.focus))draft.focus=original.focus;
 }else{
  if(!timing){
   draft.frames=original.frames;
   for(const a of draft.actions){
    const old=original.actions.find(v=>v.actor===a.actor);
    if(!old)continue;
    // 用户拖过的速度控制点锚在原来的表演底片上，换成一条新路线就无法还原该速度曲线。
    if(old.takeTiming&&old.takeKeys?.length&&JSON.stringify(a.takeKeys)!==JSON.stringify(old.takeKeys)){
     throw Error('重排会替换已手调的速度曲线，请锁定原表演，或在返修说明中允许改动节奏。');
    }
    if(old.takeTiming)a.takeTiming=clone(old.takeTiming);
    if(old.speed!=null&&old.speed!==1)a.speed=old.speed;
    for(const key of ['targetMps','entryMps','exitMps','holdIn','holdOut','enterMoving','leaveMoving']){
     if(old[key]!=null)a[key]=clone(old[key]);
    }
   }
  }
  // 已跨剪点定位或裁剪的录音属于用户的剪辑成果。相同台词保留原录音和音轨。
  const remaining=[...(draft.dialogue||[])];
  for(const old of original.dialogue||[]){
   if(old.timelineFrame==null && !old.manualFrame && !old.track && !old.trimHead && !old.trimTail && !old.gainDb && !old.muted)continue;
   const index=remaining.findIndex(v=>v.speaker===old.speaker&&v.text===old.text);
   if(index>=0){const line=remaining.splice(index,1)[0];Object.assign(line,clone(old));}
   else if(old.timelineFrame!=null)(draft.dialogue??=[]).push(clone(old));
  }
 }
 return draft;
}
export function rememberRevision(p,old,note){
 const versions=(p.repairVersions??={})[old.id]??=[];
 versions.push({time:new Date().toISOString(),note,shot:clone(old)});
}
export function revisionList(p,id){return p.repairVersions?.[id]||[];}
export function restoreRevision(p,id,version){
 const i=p.shots.findIndex(s=>s.id===id),saved=revisionList(p,id)[version];
 if(i<0||!saved)throw Error('此版本已不可用');
 const current=p.shots[i];rememberRevision(p,current,'还原前');p.shots[i]=clone(saved.shot);
 p.shots[i].repairLocks={...current.repairLocks};
}
