import {createTextDraft} from './text-draft.js';
import {deliveryChecklist} from './delivery-checklist.js';
import {timelineIndex,canApplyThumbnail} from './timeline-index.js';
import {skipRepeatedFrame} from './preview-scheduler.js';
import {saveRecoveryDecision} from './save-recovery.js';
import {scriptWorkflow,handleFlowShortcut} from './script-workflow.js';
import {createSceneReferences,sceneReferenceSummary} from './scene-reference.js';
import {runMeter,taskMarkup,pollTask,renderTaskTiming,setProgress} from './task-progress.js';
import {outlineProgress,outlineSignature,watchOutline} from './outline-progress.js';
import {renderSpeedInspector} from './speed-inspector.js';
import {upgradeNumericControls,refreshAfterWheel} from './inspector-sliders.js';
import {groundOverlaps} from './ground-overlap.js';
import {isSignalTransfer} from './signal-transfer.js';
import {inheritedFixture,fixturePose,setFixtureKey} from './fixture-motion.js';
import {closeupPresets,sceneBlocks,placeSceneProp,frameCloseup,clearCloseupFocus} from './closeup-props.js';
import {validWhitebox,whiteboxPresets} from './whitebox.js';
import scenePropStyles from './scene-props.css';
import {rememberCameras,resetCamera,comparisonShot,restoreRenderedKey} from './camera-baseline.js';
import {cameraKits,targetTrack,subjectValue,applyCameraKit,clearAimRigs,povOwners,applyPOVCamera,removePOVCamera} from './camera-kits.js';
import {createTwinView} from './twin-view.js';
import {createSingleShot} from './single-shot.js';
import workspaceLayoutCSS from './workspace-layout.css';
import boardCSS from './board-view.css';
import inspectorCSS from './context-inspector.css';
import surfaceCSS from './editor-surface.css';
import motionCSS from './interface-motion.css';
import {thumbnailImage} from './thumbnail.js';
import {enterSurface,reducedMotion,setText} from './interface-motion.js';
import scriptReviewCSS from './script-review.css';
import cinemaStyles from './cinema-library.css';
import {openCinemaLibrary} from './cinema-library.js';
import settingsCSS from './settings-panel.css';
import partialCSS from './partial-stage.css';
import {createPartialStage} from './partial-stage.js';
import {createConnectionSettings,settingsButton} from './settings-panel.js';
import {initWorkspaceLayout} from './workspace-layout.js';
import {initBoardView,activeClipScroller} from './board-view.js';
import {enableToolHints} from './ui-icons.js';
import {describeShortcuts,shortcutAction,shortcutList,shortcutTitle} from './shortcuts.js';
// 样式随应用一起加载，已启动的本机服务也能在刷新后使用新版。
const interfaceStyle=document.createElement('style');
interfaceStyle.textContent=[workspaceLayoutCSS,boardCSS,inspectorCSS,surfaceCSS,scriptReviewCSS,cinemaStyles,settingsCSS,partialCSS,scenePropStyles,motionCSS].join('\n');
document.head.append(interfaceStyle);
import {mountGenerationPack} from './generation-pack.js';
import {openShotTakes} from './shot-takes.js';
import {frameHands} from './detail-camera.js';
import {previewRevision} from './revision-preview.js';
import {guardRevision,rememberRevision,restoreRevision,revisionList} from './repair-history.js';
import {icon,setIcons} from './ui-icons.js';
import {splitReaction} from './reaction.js';
import {focalLength,verticalFov,aimFromAngles} from './lens.js';
import {libraryHome,singleShotHome,openLibrary,projectRulesForm,inEpisode,projectId,episodeId,changeTheme,styles} from './library.js';
import {cameraPathMode,initialBend,manualCameraMove} from './camera-path.js';
import {ensembleTrack,clearVoiceSelection} from './voiceedit.js';
import {wheelTargets,partHit,wheelCloseupEye} from './framing-target.js';
import {dialogueWindow} from './audio-timeline.js';
import {keySample} from './keytrack.js';
import Sortable from './vendor/sortable.js';
import {tags,frames as framingNames,cardFields,composition,duplicateShot,neighborNote} from './editdesk.js';
import {MixPlayer} from './mixplayer.js';
import {renderMedia} from './render-export.js';
import {bridgeCuts} from './continuity.js';
import {axisIntent} from './cut_axis.js';
import {coverage} from './coverage.js';
import catalog from './catalog.json';
import {floorplan} from './floorplan.js';
import {eventState,perform,isSignalFixture,signalEventColor,signalState} from './performance.js';
import {silhouetteNames} from './silhouettes.js';
import {Stage,setPieces,poseKeys,propKey,propSize} from './stage.js';
import {motion,conform} from './motion.js';
import {inspect,validate} from './qa.js';
const $=id=>document.getElementById(id),clone=structuredClone;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const status=s=>setText($('status'),s),sleep=ms=>new Promise(r=>setTimeout(r,ms));
import {defaultCue,writeCue} from './posebeats.js';
import {scanClearance} from './clearance.js';
let p,stage,thumbStage,token,idx=0,frame=0,playing=false,tab='quick',page='stage',key=0,who,mode='navigate',busy=false,rev=0,issues=null,history=[],future=[],autoTimer,autosave=Promise.resolve(),thumbToken=0,thumbs=new WeakMap(),lastOut='',abortExport=false,gesture=null,selectedAsset=null;
let thumbRevision=0;
const shotThumbRevisions=new WeakMap();
const thumbVersion=s=>Math.max(thumbRevision,shotThumbRevisions.get(s)||0);
const shot=()=>p.shots[idx],role=()=>p.roles.find(r=>r.id===who)||p.roles[0],set=()=>p.sets.find(x=>x.id===shot().scene);
let browsingDuringPlayback=false,queueSequenceView,singleShotEditor=false;
let mapOn=false,drawMap=null,muted=false,singleStop=null,loopSelectedShot=false,playingLoop=false;
const player=new MixPlayer(status);let playSerial=0,lastPlayFrame=-1;
const actor=()=>shot().actions.find(a=>a.actor===who)||shot().actions[0];
let timelineCache=null,timelineProject,timelineRevision=-1;
function currentTimeline(){
 if(p!==timelineProject||timelineRevision!==rev){
  timelineCache=timelineIndex(p.shots);timelineProject=p;timelineRevision=rev;
 }return timelineCache;
}
const sum=()=>currentTimeline().total,before=i=>currentTimeline().starts[i],clock=f=>String(Math.floor(f/24/60)).padStart(2,'0')+':'+String(Math.floor(f/24)%60).padStart(2,'0')+'.'+String(f%24).padStart(2,'0');
const opt=(v,n,sel)=>'<option value="'+esc(v)+'" '+(sel===v?'selected':'')+'>'+esc(n)+'</option>';
const field=(name,id,value,type='text',attr='')=>'<label>'+esc(name)+'<input id="'+id+'" type="'+type+'" value="'+esc(value)+'" '+attr+'></label>';
function colorField(label,id,hex,value){
 return '<div class="propertyRow"><label for="'+id+'">'+esc(label)+'</label><span class="roleColorFields"><input type="color" id="'+id+'" value="'+esc(value)+'"><input id="'+hex+'" aria-label="'+esc(label)+'十六进制" maxlength="7" spellcheck="false" value="'+esc(value)+'"></span></div>';
}
function bindHex(id,target,current){
 bind(id,v=>{const value='#'+v.trim().replace(/^#/,'');
  if(/^#[a-f0-9]{6}$/i.test(value))edit(()=>target.color=value.toLowerCase(),{retime:false});
  else{$(id).value=current();status('颜色由六位十六进制数字组成，例如 #f2f2ec。');}
 });
}
const select=(name,id,html)=>'<label>'+name+'<select id="'+id+'">'+html+'</select></label>';
const button=(id,text)=>'<button id="'+id+'">'+text+'</button>';
let draftRevision=null, projectMeta=null, restoredView=null, outlinePatch=null, lastExportRevision=null;
let partialDesk,partialSupported=false;
let durableRehearsal=false, recoverRehearsal=null, rehearsalIssue=null;
function rehearsalProblem(task){
 const evidence=task.progress||{},parts=[task.message||'排演未完成。'];
 if(evidence.unit==='镜'&&Number.isFinite(evidence.completed)&&evidence.total>0){
  parts.push('已通过 '+evidence.completed+' / '+evidence.total+' 镜。');
  const remaining=(evidence.pendingGroups||evidence.activeGroups||[]).map(group=>group.range).filter(Boolean);
  if(remaining.length)parts.push('待完成 '+remaining.join('、')+'。');
 }
 return parts.join(' ');
}
function samePlan(a,b){return a===b||JSON.stringify(a??null)===JSON.stringify(b??null);}
function acceptOutlinePatch(previous,plan){
 if(!samePlan(p.planDraft,previous))return;
 outlinePatch={previous:clone(previous),plan};
 p.planDraft=plan;
}
function projectSettings(local){
 if(!projectMeta)return local;
 const m=projectMeta;
 return [m.world&&'世界观：'+m.world,m.roles&&'人物设定：'+m.roles,m.style&&'表演与摄影风格：'+m.style,local&&'本集及场次：'+local].filter(Boolean).join('\n');
}
async function api(route,data,signal){
 if(route==='draft' && inEpisode){
  if(data===undefined){
   const r=await api('library',{op:'read',project:projectId,episode:episodeId});
   draftRevision=r.revision;projectMeta=r.meta;restoredView=r.data?.workspaceView;
   try{restoredView=JSON.parse(localStorage.getItem('stagecut-view-'+episodeId))||restoredView;}catch{}return r.data;
  }
  // 已进入保存队列的旧快照，可能比后台刚写好的导演单早一版。
  if(outlinePatch&&p.planDraft?.job===outlinePatch.plan.job&&samePlan(data.planDraft,outlinePatch.previous))
   data.planDraft=clone(p.planDraft);
  const episode=projectMeta.episodes.find(item=>item.id===episodeId);
  const cover=thumbs.get(shot());
  const firstCover=(!projectMeta.cover||!episode?.cover)&&cover?.version===thumbVersion(shot())&&cover.url;
  const r=await api('library',{op:'save',project:projectId,episode:episodeId,revision:draftRevision,acceptOutlinePatch:true,data,cover:firstCover?.startsWith?.('data:image/jpeg;')?firstCover:undefined});
  if(firstCover?.startsWith?.('data:image/jpeg;')){
   projectMeta.cover ||=firstCover;
   if(episode)episode.cover ||=firstCover;
  }
  if(r.outlinePatch)acceptOutlinePatch(data.planDraft,r.outlinePatch);
  draftRevision=r.revision;return r;
 }
 const isDraft=route==='draft';
 if(route==='draft'){const demo=new URLSearchParams(location.search).get('demo');if(demo==='blocking')route='demo-draft';if(demo==='director')route='director-draft';if(demo==='chase')route='chase-draft';if(demo==='sprint')route='sprint-draft';}
 const recoverable=inEpisode&&data!==undefined&&Object.hasOwn(backgroundKinds,route)&&p;
 if(recoverable){
  const object=route==='global'?data.role:(data.shot?.id||data.current?.id||data.next?.id||data.prev?.id||'');
  data={...data,workOrigin:{...workScope(),signature:await reviewSignature(p),shot:object,
    insertion:route==='revise'&&!data.current?(data.next?'before':'after'):undefined,label:backgroundKinds[route]}};
 }
 const opts=data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Token':token},body:JSON.stringify(data)};
 if(isDraft){opts.headers??={};const copy=sessionStorage.getItem('draft-copy-'+route);if(copy)opts.headers['X-Draft-Copy']=copy;if(data!==undefined&&draftRevision!==null)opts.headers['X-Draft-Revision']=draftRevision;}
 if(signal)opts.signal=signal;
 let response=await fetch('/api/'+route,opts);
 if(response.status===403&&data!==undefined){
  // 本机服务重启会更换会话标识；403 在服务端执行业务之前返回，仅在标识确实更新时重试一次。
  const info=await api('info',undefined,signal);
  if(info.app==='stagecut'&&info.token&&info.token!==opts.headers['X-Studio-Token']){
   token=info.token;opts.headers['X-Studio-Token']=token;response=await fetch('/api/'+route,opts);
  }
 }
 const j=await response.json();if(!response.ok)throw Object.assign(Error(j.error||'本机服务请求失败'),{httpStatus:response.status});
 if(recoverable&&j.job)backgroundJobs.add(j.job);
 if(isDraft){draftRevision=response.headers.get('X-Draft-Revision');if(data!==undefined&&j.copy)sessionStorage.setItem('draft-copy-'+route,j.copy);}
 return j;
}
function snapshot(){history.push({p:clone(p),idx,frame});if(history.length>24)history.shift();future=[];}
function restore(stack,dest){if(!stack.length||busy)return;pause();dest.push({p:clone(p),idx,frame});const prev=stack.pop();p=prev.p;idx=prev.idx;frame=prev.frame;who=shot().focus;modified(true,false);redraw();}
let saveProblem=null,textBackup=null,needsUnloadWarning=false;
function applyTextBackup(draft){
 p.scriptDraft=draft.script;p.settingsDraft=draft.settings;
 if($('scriptInput').value!==draft.script)$('scriptInput').value=draft.script;
 if($('rulesInput').value!==draft.settings)$('rulesInput').value=draft.settings;
 $('scriptInput').dataset.dirty='yes';
 detachChangedOutline();rev++;
 needsUnloadWarning=!textBackup.write(p);
 saveSoon();directorSheet();
}
function offerTextRecovery(recovery){
 const local=$('recoverTextDraft');
 local.hidden=false;$('saveRecovery').hidden=false;
 $('saveRecoveryText').textContent='浏览器里还有一份未同步的剧本或设定，且服务器文字已有更新。可下载本机版本核对。';
 $('verifySave').hidden=true;
 local.onclick=()=>download((p.title||'工程')+'-未同步剧本.json',{title:p.title,script:recovery.draft.script,settings:recovery.draft.settings});
}
function showSaveProblem(text,recovery=true){
 $('saved').textContent='保存待确认';
 $('saveRecovery').hidden=false;$('saveRecoveryText').textContent=text;
 $('verifySave').hidden=!inEpisode||!recovery;
}
function clearSaveProblem(){
 saveProblem=null;
 if($('recoverTextDraft').hidden)$('saveRecovery').hidden=true;
}
async function verifySave(){
 if(!saveProblem||!inEpisode)return;
 const button=$('verifySave');button.disabled=true;button.textContent='正在核对…';
 try{
  const item=saveProblem;
  const latest=await api('library',{op:'read',project:projectId,episode:episodeId},AbortSignal.timeout(8000));
  const decision=saveRecoveryDecision(item,latest,p);
  if(decision==='conflict'||decision==='blocked'){
   showSaveProblem('另一处可能已保存新版。为免覆盖，先下载本页草稿，再重新打开工程核对。',false);return;
  }
  draftRevision=latest.revision;
  clearSaveProblem();
  if(decision==='safe-retry'){await saveNow();}
  else{textBackup?.saved(latest.data,p);needsUnloadWarning=false;$('saved').textContent='已核对：草稿已保存';}
 }catch(error){
  if(!saveProblem)throw error;
  showSaveProblem('仍未能确认服务器保存。当前草稿在本页，可再核对或先下载。');
 }finally{button.disabled=false;button.textContent='核对保存结果';}
}
async function writeDraft(payload,baseRevision){
 const submit=()=>api('draft',payload,AbortSignal.timeout(12000));
 try{return await submit();}
 catch(error){
  // 暂时断线时先读磁盘。确认未被其他窗口改写才补存一次，避免让用户猜是否已经写入。
  if(!inEpisode||(error.httpStatus&&error.httpStatus<500))throw error;
  try{
   const latest=await api('library',{op:'read',project:projectId,episode:episodeId},AbortSignal.timeout(8000));
   const action=saveRecoveryDecision({attempted:payload,baseRevision},latest,payload);
   if(action==='saved'||action==='safe-retry'){
    draftRevision=latest.revision;
    return action==='saved'?latest:await submit();
   }
  }catch(next){if(next.httpStatus===409)throw next;}
  throw error;
 }
}
function saveNow(){
 clearTimeout(autoTimer);const v=rev,payload=clone(p);
 // 串行保存；只有服务器确认写盘后，导演单与排演界面才显示保存成功。
 autosave=autosave.catch(()=>{}).then(async()=>{
  if(saveProblem)throw Error('先核对上次保存结果，当前草稿仍在本页。');
  const baseRevision=draftRevision;
  if(v===rev)$('saved').textContent='正在保存…';
  try{
   textBackup?.sending(payload);
   const result=await writeDraft(payload,baseRevision);
   textBackup?.saved(payload,p);
   if(v===rev)needsUnloadWarning=false;
   if(v===rev)$('saved').textContent=result.copy?'已保存并行副本':'已自动保存';
   clearSaveProblem();return result;
  }catch(error){
   saveProblem={attempted:payload,baseRevision};
   const conflict=error.httpStatus===409;
   showSaveProblem(conflict?'工程版本已变化；请先核对内容，或下载本页草稿后重新打开。':'没有收到保存回执。先核对是否已经写入，不会直接再次覆盖。');
   throw error;
  }
 });return autosave;
}
function saveSoon(){clearTimeout(autoTimer);if(saveProblem)return;$('saved').textContent='有修改';
 autoTimer=setTimeout(()=>saveNow().catch(e=>status('自动保存失败：'+e.message)),550);
}
function modified(markStale=true,retime=true,thumbnailShot=null){productionReport=null;lastClearance=null;rememberCameras(p);$('clearRows').replaceChildren();const stretched=retime?conform(p):[];if(stretched.length)status(stretched.join('、')+' 已延长到可走完路线的最短镜长。');rev++;if(thumbnailShot)shotThumbRevisions.set(thumbnailShot,rev);else thumbRevision=rev;issues=null;if(markStale&&p.visualReview)p.visualReview.stale=true;saveSoon();}
function edit(fn,{retime=true,visual=true,timeline=true,thumbnailShot=null}={}){
 if(busy)return;pause();snapshot();
 try{fn();modified(visual,retime,thumbnailShot);}catch(e){const old=history.pop();p=old.p;idx=old.idx;frame=old.frame;timeline=true;status(e.message);}
 redraw(timeline);
}
const editorPages=['script','stage','review','generation'];
let readinessRevision=0,openAISettings=null,localVoiceReady=false;
async function refreshWorkReadiness(){
 const current=++readinessRevision,button=$('refreshReadiness'),rows=$('readinessRows');
 button.disabled=true;
 const readiness=$('workReadiness');readiness.setAttribute('aria-busy','true');
 const browser=stage.hasWebGL?'三维：浏览器已建立 WebGL；尚未验证导出。':'三维：此浏览器无 WebGL，可查看俯视摆位，不能导出画面。';
 rows.textContent='正在读取本机配置。 '+browser;
 try{
  const caps=await api('work-readiness',undefined,AbortSignal.timeout(8000));
  if(current!==readinessRevision)return;
  const model=caps.model==='codex-available'?'AI：已找到本机 Codex，尚未验证实际模型回复。':caps.model==='compatible-configured'?'AI：已配置兼容接口，尚未验证实际模型回复。':caps.model==='unavailable'?'AI：无法读取连接配置，先检查设置。':'AI：没有可用的连接配置，先检查设置。';
  localVoiceReady=caps.voice==='qwen-local';
  const voice=localVoiceReady?'对白：本地千问可用，默认按角色选音。':caps.voice==='configured'?'对白：已配置 MiniMax，未试音。':caps.voice==='local-possible'?'对白：检测到可能可用的本机语音，尚未验证普通话。':caps.voice==='unconfigured'?'对白：未配置配音，也未检测到可用本机语音。':'对白：无法读取配音配置，可先保留台词。';
  rows.textContent=model+' '+browser+' '+voice+' '+(caps.encoding?'本机编码工具可用，未实际导出。':'本机编码工具不完整。');
  const hasDirector=['codex-available','compatible-configured'].includes(caps.model);
  if(!hasDirector&&page==='script'&&!$('scriptInput').dataset.dirty)readiness.open=true;
  setText($('readinessHeading'),hasDirector?'本机工作能力':'AI 连接需要设置');
 }catch{if(current===readinessRevision)rows.textContent='暂时读不到本机配置，可刷新重查。 '+browser;}
 finally{if(current===readinessRevision){button.disabled=false;readiness.removeAttribute('aria-busy');}}
}
function showPage(name,writeHistory=true){
 if(singleShotEditor&&name!=='generation')name='stage';
 if(!editorPages.includes(name))return;
 const changed=name!==page;
 if(name!=='stage'&&['orbit','actor'].includes(mode))setMode('navigate');
 if(writeHistory && name!==page){
  const url=new URL(location.href);
  url.searchParams.set('page',name);
  window.history.pushState(null,'',url);
 }
 if(name!=='generation'){generationPanel?.dispose();generationPanel=null;}
 page=name;if(name!=='stage')stage?.suspendPreview();pause();
 $('cleanPreview').hidden=name!=='stage'||awaitingRehearsal();
 $('shortcutHelp').hidden=name!=='stage'||awaitingRehearsal();
 $('export').hidden=name!=='stage'||awaitingRehearsal();
 for(const n of editorPages)$(n+'Page').hidden=n!==name;
 if(changed)enterSurface($(name==='stage'?'shotSettings':name+'Page'));
 document.querySelectorAll('[data-page]').forEach(b=>{
  const active=b.dataset.page===name;
  b.classList.toggle('on',active);
  if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
 });
 void partialDesk?.enter(name==='stage');
 if(name==='script'){
  if(!$('scriptInput').dataset.dirty){
   $('scriptInput').value=p.scriptDraft??p.script;
   $('rulesInput').value=p.settingsDraft??p.settings??'';
  }
  breakdown();
  if(document.body.dataset.ready)void recoverJobs();
 }else if(name==='review')review();else if(name==='generation')renderGenerationPage();else draw();
}
function dialog(title,html,locked=false){$('dlgTitle').textContent=title;$('dlgBody').innerHTML=html;$('dismiss').hidden=locked;if(!$('dialog').open)$('dialog').showModal();}
function closeDialog(){$('dialog').close();}
$('dialog').addEventListener('close',()=>$('finalPlayback')?.pause());
function download(file,data){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
import {evidenceKinds,reviewSummaryLabel} from './review-queue.js';
import {dimensions,reviewVersion,buildProductionReport} from './production-review.js';
import {metricAudit} from './metric-audit.js';
function draw(){
 if(partialDesk?.visible)return;
 const s=shot();const display=compareId===s.id?comparisonShot(p,s,p.cameraBaselines[s.id]):{project:p,shot:s};
 stage.at(display.project,display.shot,s.frames<=1?0:frame/(s.frames-1),page==='stage'&&!document.hidden);const total=sum();
 const position=before(idx)+frame,seek=$('seek'),rightEdge=String(total-1);
 setText($('time'),clock(position)+' / '+clock(total));
 if(seek.max!==rightEdge)seek.max=rightEdge;
 if(seek.valueAsNumber!==position)seek.value=position;
 $('sequenceNeedle').style.transform='translateX('+(64+position*pixelsPerFrame)+'px)';
 const card=$('rail').querySelector('.clip.active');if(card)card.style.setProperty('--playpos',(frame/Math.max(1,s.frames-1)*100)+'%');
 const meter=$('liveVehicleKph');
 if(meter){const speed=stage.cast[$('speedSubject').value]?.p.userData.speedKph;setText(meter,Number.isFinite(speed)?speed.toFixed(1):'—');}
 if(mapOn)drawMap?.();
 const pov=s.viewRig?.eyes&&p.roles.find(r=>r.id===s.viewRig.actor);
 setText($('shotCode'),s.id);setText($('shotTitle'),s.name);setText($('shotMeta'),set().name+'  ·  '+(pov?'主观 · '+pov.name:s.lens)+'  ·  '+s.move);
}
function pause(){if(playing)scheduleThumbs();playing=playingLoop=false;playSerial++;singleStop=null;player.stop();$('soundMeter').style.setProperty('--level','0%');const play=$('play');if(play)play.textContent='▶';}
function locate(n,refresh=true){const {index:i,frame:local}=currentTimeline().at(n);const changed=i!==idx;idx=i;frame=local;if(changed){who=shot().focus;key=0;activeCard();if(!playing||!browsingDuringPlayback)revealClip();if(refresh)inspector();}draw();}
function run(serial){
 if(!playing||serial!==playSerial)return;
 player.pump();const n=player.frame();
 if(n%2===0){const rms=player.level();$('soundMeter').style.setProperty('--level',(rms>.001?Math.max(0,Math.min(100,100+42*Math.log10(rms))):0)+'%');}
 const end=singleStop??sum()-1;
 if(n>end){
  // 画面和对白共用音频时钟，重播时一起回到本镜第一帧。
  if(playingLoop){frame=0;draw();startPlayback(false,true);}else{locate(end);pause();}
  return;
 }
 if(!skipRepeatedFrame(lastPlayFrame,n)){lastPlayFrame=n;locate(n);}
 requestAnimationFrame(()=>run(serial));
}
function play(single=false){if(busy)return;if(playing){pause();return;}return startPlayback(single);}
async function startPlayback(single=false,repeat=false){
 if(mapOn){setMap(false);inspector();}
 const serial=++playSerial;lastPlayFrame=-1;browsingDuringPlayback=false;
 if(mode!=='navigate')setMode('navigate');
 playingLoop=single===false&&loopSelectedShot;
 if(playingLoop&&frame===shot().frames-1)frame=0;
 let n=before(idx)+frame;
 if(n===sum()-1&&single===false&&!playingLoop)n=0;
 singleStop=playingLoop||single===true?before(idx)+shot().frames-1:Number.isInteger(single)?Math.min(sum()-1,single):null;
 playing=true;$('play').textContent='Ⅱ';
 try{const ready=await player.start(p,n,(singleStop??(sum()-1))+1,{lead:repeat ? .01 : .07});if(serial!==playSerial||!ready)return;run(serial);}
 catch(e){if(serial===playSerial){pause();status('声音启动失败，点击播放重试。'+e.message);}}
}
function choose(i,editView=false){
 if(busy)return;
 const resumeLoop=playingLoop&&page==='stage';clearVoiceSelection();pause();
 idx=Math.max(0,Math.min(p.shots.length-1,i));frame=0;key=0;who=shot().focus;setMode('navigate');
 if(editView){tab='quick';showPage('stage');status('正在编辑 '+shot().id+'。到「机位」拖摄影机，或到「调度」编辑人物。');}
 activeCard();revealClip();inspector();draw();if(resumeLoop)startPlayback();
}
function clipTools(){
 if(!p)return;
 $('leftClip').disabled=idx===0;$('rightClip').disabled=idx===p.shots.length-1;$('dropClip').disabled=p.shots.length===1;
 const current=shot();
 const checks=neighborNote(p.shots[idx-1],current)||[];
 const first=checks[0],name=first&&p.roles.find(r=>r.id===first.actor)?.name;
 $('spliceInfo').textContent=axisIntent(current)?'导演标记 · 有意越轴：'+axisIntent(current):first?'入镜接点 · '+name+' 起点与前镜相差 '+first.meters.toFixed(1)+' 米，朝向差 '+Math.round(first.yaw)+'°（省略时间时可保留）':current.entry?'入镜 · '+current.entry:'';
}
function selectAfterEdit(i){clearVoiceSelection();idx=i;frame=key=0;who=shot().focus;}
function moveClip(from,to){if(from===to||to<0||to>=p.shots.length)return;edit(()=>{const [s]=p.shots.splice(from,1);p.shots.splice(to,0,s);selectAfterEdit(to);},{retime:false});revealClip();}
function revealClip(){const el=$('rail').querySelector('.clip.active');if(el){const rail=activeClipScroller(),r=rail.getBoundingClientRect(),b=el.getBoundingClientRect();if(b.left<r.left)rail.scrollLeft+=b.left-r.left;else if(b.right>r.right)rail.scrollLeft+=b.right-r.right;}}
function copyClip(){if(singleShotEditor)return;edit(()=>{const copy=duplicateShot(shot());copy.dialogue=(copy.dialogue||[]).filter(l=>!Number.isInteger(l.timelineFrame));p.shots.splice(idx+1,0,copy);selectAfterEdit(idx+1);},{retime:false});revealClip();}
function removeClip(){
 if(p.shots.length===1)return;
 const id=shot().id;
 dialog('删除镜头？','<p>'+esc(id+' · '+shot().name)+'</p><div class="row">'+button('cancelDrop','取消')+button('confirmDrop','删除镜头')+'</div>');
 $('cancelDrop').onclick=closeDialog;$('cancelDrop').focus();
 $('confirmDrop').onclick=()=>{closeDialog();if(shot().id!==id)return;
  edit(()=>{const keep=(shot().dialogue||[]).filter(l=>Number.isInteger(l.timelineFrame));p.shots.splice(idx,1);selectAfterEdit(Math.min(idx,p.shots.length-1));
   // 已脱钩的对白属于整集，删除原画面时交给相邻镜保管，绝对入点不变。
   shot().dialogue??=[];shot().dialogue.push(...keep);
  },{retime:false});status('镜头已删除，可撤销。');};
}
function addPalette(card,s){
 const pin=document.createElement('button');pin.className='colorPin';pin.title='镜头标色';pin.setAttribute('aria-label','镜头标色');pin.textContent='●';
 const palette=document.createElement('span');palette.className='clipPalette';
 for(const [k,[name,color]] of [['',['清除颜色','#aaa']],...Object.entries(tags)]){
  const b=document.createElement('button');b.title=name;b.setAttribute('aria-label',name);b.style.color=color;b.textContent=k?'●':'×';
  b.onclick=e=>{e.stopPropagation();snapshot();s.colorTag=k;card.style.setProperty('--clip-color',color);card.classList.remove('picking');rev++;saveSoon();};
  palette.append(b);
 }
 pin.onclick=e=>{e.stopPropagation();card.classList.toggle('picking');};card.append(pin,palette);
}
function indexSelection(){
 const rows=$('indexRows'),selected=rows.querySelector('[aria-current="true"]');
 selected?.removeAttribute('aria-current');
 const active=rows.querySelector('[data-jump="'+idx+'"]');if(!active)return;
 active.setAttribute('aria-current','true');
 // 只滚动目录，避免选镜或播放时把整页拖离监视器。
 if(rows.clientHeight){
  const offset=active.offsetTop-rows.scrollTop;
  if(offset<0)rows.scrollTop+=offset;
  else if(offset+active.offsetHeight>rows.clientHeight)rows.scrollTop+=offset+active.offsetHeight-rows.clientHeight;
 }
}
function shotIndex(){
 const rows=$('indexRows'),query=$('findShot').value.trim().toLowerCase(),scroll=rows.scrollTop;
 rows.innerHTML=p.shots.map((s,i)=>(s.id+' '+s.name).toLowerCase().includes(query)?
  '<button data-jump="'+i+'" title="'+esc(s.id+' · '+s.name)+'"><span>'+esc(s.id)+'</span><b>'+esc(s.name)+'</b></button>':'').join('');
 if(!rows.childElementCount)rows.textContent='没有匹配的镜头';
 rows.scrollTop=scroll;indexSelection();
}
function activeCard(){queueSequenceView?.();indexSelection();clipTools();[...$('rail').querySelectorAll('.clip')].forEach((c,i)=>c.classList.toggle('active',i===idx));}
let twinView;
function setMode(v){if(v!=='navigate'&&!stage.hasWebGL)return status('当前浏览器不支持 WebGL，三维取景不可用。');mode=v;stage.userOrbit=v==='orbit';if(stage.orbit)stage.orbit.enabled=v==='orbit';
 const dual=['orbit','actor'].includes(v);
 if(dual && $('compactSettings').offsetWidth && $('stagePage').classList.contains('mobileEditing'))$('compactSettings').click();
 twinView?.show(dual&&page==='stage'?v:null,key);
 const editing=dual||v==='aim'||v==='detail';
 $('screen').classList.toggle('camEditing',editing);
 $('screen').classList.toggle('actorEditing',v==='actor');
 $('camState').hidden=!editing;
 $('screen').classList.toggle('pickingTarget',v==='detail'||v==='aim');
 for(const [id,kind] of [['orbit','orbit'],['aimHere','aim'],['pickDetail','detail']])$(id)?.setAttribute('aria-pressed',String(v===kind));
 $('camState').textContent=(v==='actor'?'调整站位':v==='detail'?'点选部件 · 快速特写':v==='aim'?'点选主体':'调整机位')+' · '+(key?'终点':'起点');}
let railShots=null;
let pixelsPerFrame=2.4;
function timelineScale(){
 const fit=Math.max(.01,($('cutScroller').clientWidth-64)/sum());
 return Math.max(fit,Number($('timelineZoom').value)||fit);
}
function rail(){
 const r=$('rail'),scroller=$('cutScroller'),scroll=scroller.scrollLeft;
 const board=$('boardScroller'),boardScroll=board.scrollLeft;
 // 索引和事件绑定都依附于镜头对象。只在镜头换序、替换或增删时重建节点。
 const rebuild=!railShots||railShots.length!==p.shots.length||p.shots.some((s,i)=>s!==railShots[i]);
 if(rebuild){r.replaceChildren();railShots=p.shots.slice();}
 const total=sum();
 pixelsPerFrame=timelineScale();
 $('sequenceSheet').style.setProperty('--film-width',(total*pixelsPerFrame)+'px');
 let cutFrame=0;
 function gap(i){
  let b=r.children[i*2];
  if(rebuild){
   b=document.createElement('button');b.type='button';b.className='between';b.textContent='+';
   b.title='在此剪点插入镜头';b.setAttribute('aria-label','在第 '+(i+1)+' 个位置插镜');
   b.onclick=event=>{
    if($('boardScroller').hidden){oneDialog('insert',i);return;}
    insertContinuation(i);
    if(event.detail===0)r.querySelector('.clip.active')?.focus({preventScroll:true});
   };
   r.append(b);
  }
  b.style.left=Math.max(0,cutFrame*pixelsPerFrame-6)+'px';
 }
 p.shots.forEach((s,i)=>{
  gap(i);
  let c=r.children[i*2+1];
  if(rebuild){
   c=document.createElement('div');c.className='clip';c.tabIndex=0;c.setAttribute('role','button');c.dataset.i=i;
   c.innerHTML='<img alt="" width="224" height="126" decoding="async"><span class="num"></span><span class="name"></span><span class="edge" title="拖动改时长"></span>';
   addPalette(c,s);
   const cached=thumbs.get(s);if(cached)c.firstChild.src=cached.url;
   c.onclick=e=>{if(!e.target.closest('.edge'))choose(i);};c.ondblclick=e=>{if(!e.target.closest('button'))choose(i,true);};c.onkeydown=e=>{if(e.key==='Enter'&&e.target===c){e.preventDefault();choose(i,true);};};
   const edge=c.querySelector('.edge');edge.onpointerdown=e=>{
    e.preventDefault();e.stopPropagation();pause();const x=e.clientX,f=s.frames;let newF=f;
    const move=event=>{if(event.pointerId!==e.pointerId)return;newF=Math.max(6,Math.min(14400,f+Math.round((event.clientX-x)/pixelsPerFrame)));c.style.width=(newF*pixelsPerFrame)+'px';c.querySelector('.num').textContent=s.id+' · '+newF+'f';};
    const up=event=>{
     if(event.pointerId!==e.pointerId)return;
     window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);
     if(event.type==='pointerup'&&newF!==f)edit(()=>{s.frames=newF;frame=Math.min(frame,shot().frames-1);});
     else{c.style.width=(f*pixelsPerFrame)+'px';setText(c.querySelector('.num'),String(i+1).padStart(2,'0'));}
    };
    window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
   };
   r.append(c);
  }
  const name=s.name,tag=tags[s.colorTag];
  if(c.dataset.name!==name||c.dataset.tag!==(s.colorTag||'')){
   c.dataset.name=name;c.dataset.tag=s.colorTag||'';
   c.setAttribute('aria-label',s.id+' '+name+(tag?' · '+tag[0]+'标记':''));
   c.style.setProperty('--clip-color',tag?.[1]||'');
   c.querySelector('.name').innerHTML=(tag?'<i class="clipTag" title="'+tag[0]+'"></i>':'')+esc(name);
  }
  setText(c.querySelector('.num'),String(i+1).padStart(2,'0'));
  c.title=name+' · '+(s.frames/24).toFixed(2)+' 秒';
  c.style.width=(s.frames*pixelsPerFrame)+'px';cutFrame+=s.frames;
 });gap(p.shots.length);
 ensembleTrack($('voiceTrack'),p,{reuse:!rebuild,edit,onSelect:()=>{setMode('navigate');if($('compactSettings').offsetWidth&&!$('stagePage').classList.contains('mobileEditing'))$('compactSettings').click();},decode:clip=>player.decode(clip),preview:line=>{pause();return player.preview(line);},stop:pause,seek:f=>{pause();locate(f);},frame:()=>before(idx)+frame,scale:pixelsPerFrame,snap:()=>$('audioSnap').getAttribute('aria-pressed')==='true',status});
 scroller.scrollLeft=scroll;if(!board.hidden)board.scrollLeft=boardScroll;shotIndex();activeCard();scheduleThumbs();
}
function scheduleThumbs(){
 if(stage?.hasWebGL===false)return;
 const serial=++thumbToken;
 setTimeout(async()=>{if(serial!==thumbToken||busy)return;
   const nodes=[...$('rail').querySelectorAll('.clip')],box=activeClipScroller().getBoundingClientRect();
   for(const c of nodes){if(serial!==thumbToken||busy||playing)return;const b=c.getBoundingClientRect();if(b.right<box.left-130||b.left>box.right+130)continue;
    const s=p.shots[+c.dataset.i],k=thumbVersion(s),cached=thumbs.get(s);if(cached?.version===k)continue;
    try{
     thumbStage.at(p,s,.4,false);await thumbStage.ready;
     const current=()=>canApplyThumbnail({requested:serial,current:thumbToken,wanted:k,key:thumbVersion(s),attached:c.isConnected,sameShot:p.shots[+c.dataset.i]===s,playing,busy});
     if(!current())return;
     thumbStage.at(p,s,.4);
     const url=await thumbnailImage(thumbStage.r,current);
     if(!url||!current())return;
     // 旧画面一直留在卡片上；新图解码好且仍是最新版本时才替换。
     if(cached?.url!==url){
      const next=new Image();next.src=url;await next.decode();
      if(!current())return;
      c.firstChild.src=url;
     }
     thumbs.set(s,{version:k,url});
    }catch(e){if(serial===thumbToken)status(e.message);}
    await sleep(6);
   }
 },100);
}
function awaitingRehearsal(){
 return inEpisode&&!p.script?.trim()&&p.shots.length===1&&p.shots[0].name==='待排镜'&&p.shots[0].source==='待排镜';
}
function redraw(timeline=true){
 updateExportVersion();
 const exportButton=$('export'),empty=awaitingRehearsal(),stagePage=$('stagePage');
 $('emptyStage').hidden=!empty;
 stagePage.querySelector('.workspace').hidden=empty;
 stagePage.querySelector('.timeline').hidden=empty;
 $('reviewExport').disabled=empty||!stage.hasWebGL;
 for(const id of ['cleanPreview','shortcutHelp','export'])$(id).hidden=page!=='stage'||empty;
 exportButton.disabled=empty||!stage.hasWebGL;
 exportButton.title=!stage.hasWebGL?'浏览器不支持 WebGL，无法导出画面':exportButton.disabled?'排演出第一个镜头后即可导出':singleShotEditor?'导出本镜视频及达芬奇时间线':'导出当前预览及审片状态，正式签核请用审片并导出';
 idx=Math.min(idx,p.shots.length-1);frame=Math.max(0,Math.min(frame,shot().frames-1));$('title').textContent=p.title;$('meta').textContent=awaitingRehearsal()?'待排演':p.sets.length+' 场  /  '+p.shots.length+' 镜  /  24 fps';$('timelineInfo').textContent=p.shots.length+' 镜 · '+clock(sum());$('undo').disabled=!history.length;$('redo').disabled=!future.length;if(timeline)rail();else scheduleThumbs();refreshAfterWheel(inspector);draw();if(page==='script')breakdown();if(page==='review')review();if(page==='generation')renderGenerationPage();}
function previewChrome(visible){
 const hasEdit=!awaitingRehearsal(),headline=(p.scriptDraft||p.script||'').trim().split('\n')[0];
 const scriptTitle=headline.match(/^《[^《》]{1,80}》$/)?.[0];
 $('title').textContent=visible&&scriptTitle?scriptTitle:p.title;
 $('meta').textContent=visible? '排演预览':hasEdit?p.sets.length+' 场  /  '+p.shots.length+' 镜  /  24 fps':'待排演';
 document.querySelector('.historyTools').inert=visible;
 $('export').disabled=visible||!hasEdit||!stage.hasWebGL;
 $('export').title=visible?'全部镜头排演并保存后即可导出':!stage.hasWebGL?'浏览器不支持 WebGL，无法导出画面':hasEdit?'导出当前预览及审片状态':'排演出第一个镜头后即可导出';
 if(visible)stage.suspendPreview();
 else if(page==='stage')draw();
 $('save').disabled=visible;$('coverHere').disabled=visible||!inEpisode;
}
function currentPlan(){
 const d=p.planDraft;
 if(!d)return null;
 // 老工程只有设定正文。新版还要核对版本，避免另一窗口改了设定后误用旧导演单。
 if(projectMeta && d.rulesVersion!=null && d.rulesVersion!==projectMeta.rulesVersion)return null;
 const local=$('rulesInput').value.trim();
 // 旧单片工程只存原文；搬入新项目后，字段前加的“本集及场次”不代表规则有变。
 const imported=d.rulesVersion==null && projectMeta && !projectMeta.world && !projectMeta.roles &&
  (!projectMeta.style||projectMeta.style===d.settings) && local===d.settings;
 return d.script?.trim()===$('scriptInput').value.trim()&&(d.settings===projectSettings(local)||imported)?d.outline:null;
}
function screenContract(c){
 if(!c.screen)return '';
 const view=c.screen;
 return '<section class="shotIntent"><p><b>观众看清</b>　'+esc(view.subject)+' · '+esc(view.change)+'</p>'+
  '<p><small>'+esc(view.revealAt)+' 秒起 · 可读 '+esc(view.readFor)+' 秒'+(view.allowTail?' · 末句接下镜':'')+'</small></p>'+
  (view.lines.length?'<details><summary>本镜对白 · '+view.lines.length+' 段</summary>'+view.lines.map(line=>'<p>'+esc(line.speaker)+'　'+esc(line.text)+'</p>').join('')+'</details>':'')+'</section>';
}
function planEvidence(c,index){
 const plan=c.previs;if(!plan)return '<p class="hint">旧版导演单 · 尚无逐项运动预计</p>';
 return '<details><summary>拍摄、运动与剪点依据</summary>'+Object.entries(dimensions).map(([k,title])=>'<p><b>'+title+'</b>　'+esc(plan.checks[k])+'</p>').join('')+
 (plan.motions||[]).map((m,j)=>'<details><summary>'+esc(m.object)+'　'+esc(m.mode)+' · '+esc(m.distanceM)+' 米 / '+esc(m.durationSeconds)+' 秒</summary>'+
 [['distanceM','路程（米）'],['startSeconds','起动（秒）'],['durationSeconds','用时（秒）']].map(([k,label])=>'<label>'+label+'<input type="number" step=".01" min="0" data-motion="'+index+'" data-row="'+j+'" data-key="'+k+'" value="'+esc(m[k])+'"></label>').join('')+
 (m.exceptionQuote?'<p>特殊依据 · '+esc(m.exceptionQuote)+'</p>':'')+'</details>').join('')+'</details>';
}
function updateDirectorActions(active=currentPlan(),plan=active||p.planDraft?.outline){
 const input=inputForOutline(),monitoring=!!activeOutline&&sameOutline(activeOutline.input,input),rehearsing=$('rehearsalDock').dataset.running==='true';
 $('split').disabled=!active||monitoring||busy;$('manual').disabled=monitoring||busy;$('split').title=active?'使用当前导演单生成镜头':'先生成与当前剧本一致的导演单';
 const blockers=active?.episodeReview?.findings?.filter(row=>row.level==='需改')||[];
 if(blockers.length){$('split').disabled=true;$('split').title='先处理总审列出的镜头。';}
 const ready=Boolean(active?.cards?.length),hasScript=Boolean($('scriptInput').value.trim());
 const lookup=outlineLookup&&sameOutline(input,outlineLookup.input)?outlineLookup:null;
 const freshShots=hasScript&&!awaitingRehearsal()&&p.script?.trim()===input.script&&
    (p.settings||'').trim()===input.settings;
 updateExportVersion();
 $('planShots').disabled=lookup?.state==='checking'||(busy&&!monitoring)||!hasScript;
 $('planShots').textContent=lookup?(lookup.state==='checking'?'正在查询原任务…':'重新查询原任务'):monitoring||pendingOutline&&sameOutline(inputForOutline(),pendingOutline.input)?'查看拆镜进度':'生成导演单';
 const flow=scriptWorkflow({hasScript,hasPlan:ready&&!blockers.length,hasFreshShots:freshShots,monitoring,rehearsing,
   lookupBusy:lookup?.state==='checking',pendingLookup:!!lookup||!!(pendingOutline&&sameOutline(input,pendingOutline.input)),busy});
 for(const marker of $('scriptPage').querySelectorAll('[data-flow]')){
  if(marker.dataset.flow===flow.step)marker.setAttribute('aria-current','step');else marker.removeAttribute('aria-current');
  marker.classList.toggle('complete',flow.complete.includes(marker.dataset.flow));
 }
 const outline=$('planShots'),split=$('split'),preview=$('openPreparedShots');
 preview.hidden=!freshShots;preview.disabled=busy;
 split.hidden=!active&&!rehearsing;
 const tools={outline,rehearse:split,preview};
 for(const [key,b] of Object.entries(tools)){
  b.classList.toggle('lime',key===flow.primary);
  if(key===flow.primary)b.setAttribute('aria-keyshortcuts','Control+Enter Meta+Enter');else b.removeAttribute('aria-keyshortcuts');
 }
 $('scriptPage').dataset.primaryAction=tools[flow.primary]?.id||'';
 $('scriptPage').classList.toggle('scriptComposeOnly',inEpisode&&awaitingRehearsal()&&!active&&!monitoring&&!rehearsing&&!lookup&&!outlineStarted);
 const retry=!!active&&rehearsalIssue?.plan===active;
 $('split').textContent=rehearsing?'正在排演…':retry?'继续未完成的排演':'按导演单排演';
 $('scriptNext').textContent=lookup?(lookup.state==='checking'?'正在核对本作品的拆镜记录。':'请先重新查询原任务。'):monitoring?'正在拆镜，可在导演镜头表查看进度与阶段稿。':rehearsing?'正在排演这版导演单。可继续阅读；修改草稿不会被本次结果覆盖。':freshShots?'当前剧本的镜头已保存，可以进入排镜。':ready?'核对逐镜方案后，点「按导演单排演」。':
  plan?'剧本或设定已有更新，重新生成导演单后即可排演。':
  hasScript?(p.script?.trim()===$('scriptInput').value.trim()&&!awaitingRehearsal()?'点已排演镜头进入拍摄，也可从剧本生成导演单。':'剧本已就绪，可生成导演单。'):'粘贴场次、动作和对白后生成导演单。';
 if(blockers.length&&!monitoring&&!rehearsing)$('scriptNext').textContent='总审还有 '+blockers.length+' 项需要修改。展开下方全片总审查看镜号。';
 if(retry&&!monitoring&&!lookup&&!rehearsing)$('scriptNext').textContent=rehearsalIssue.summary;
}
async function recoverJobs(){
 if(busy)return;
 if(durableRehearsal&&inEpisode&&recoverRehearsal&&await recoverRehearsal())return;
 if(page==='script')await findOutline();
}
function episodeDirection(plan){
 const direction=plan.directionPlan;
 if(!direction)return '';
 const report=plan.episodeReview,peak=plan.beats[direction.peakBeat-1];
 const sceneRows=direction.scenes.map(row=>{
  const name=plan.beats[row.startBeat-1]?.scene||'';
  return '<li><b>'+esc(name)+'</b><p>'+esc(row.entryEmotion+' → '+row.exitEmotion)+'</p><p>'+esc(row.goal)+'</p><small>'+esc(row.carry)+'</small></li>';
 }).join('');
 const beats=direction.paceBeats.map(row=>{
  const beat=plan.beats[row.beat-1];
  return '<li><button type="button" data-direction-beat="'+row.beat+'">第 '+row.beat+' 拍 · '+esc(row.pace)+' · '+esc(beat.targetSeconds)+' 秒'+(row.beat===direction.peakBeat?' · 情绪峰值':'')+'</button>'+
   '<span aria-label="情绪强度 '+row.intensity+' / 5">'+esc('●'.repeat(row.intensity)+'○'.repeat(5-row.intensity))+'</span><p>'+esc(row.reason)+'</p><small>'+esc(row.information+' · '+row.performance)+'</small></li>';
 }).join('');
 const design=direction.peakDesign;
 const designRows=[['evidence','剧本原文'],['choice','首尾动作与机位'],['alternative','放弃的拍法'],['failure','回放检查点']]
  .filter(([key])=>typeof design?.[key]==='string'&&design[key].trim())
  .map(([key,label])=>'<p><b>'+label+'　</b>'+esc(design[key])+'</p>').join('');
 const timing=report?.timing.filter(row=>row.drift).map(row=>'<li>'+esc(row.scene+' · 节拍预算 '+row.budget+' 秒，分镜 '+row.shots+' 秒')+'</li>').join('')||'';
 const findings=report?.findings.map(row=>'<li><button type="button" data-direction-shot="'+esc(row.shot)+'">'+esc(row.shot)+'</button> '+(row.level==='需改'?'<strong class="warn">需改</strong> ':'')+esc(row.observation+' '+row.suggestion)+'</li>').join('')||'';
 const review=report?'<details class="checkNotes"'+(report.findings.some(row=>row.level==='需改')?' open':'')+'><summary>'+(plan.reviewStale?'修改前复核':'开拍前复核')+' · 全片 · '+esc(report.plannedSeconds)+' / '+esc(report.targetSeconds)+' 秒'+(report.findings.length?' · '+report.findings.length+' 镜待复看':'')+'</summary>'+
  (report.repairError?'<p class="warn">自动返修未完成。已保留原稿和待改镜头。'+esc(report.repairError)+'</p>':'')+
  '<p>'+esc(report.dramaticArc)+'</p><p>'+esc(report.rhythm)+'</p><p>'+esc(report.transitions)+'</p>'+
  '<p>峰值镜头 '+report.peakShots.map(id=>'<button type="button" data-direction-shot="'+esc(id)+'">'+esc(id)+'</button>').join(' ')+'</p>'+((timing||findings)?'<ul>'+(timing+findings)+'</ul>':'')+'</details>':'';
 return '<section class="episodeDirection" aria-label="全片导演判断"><h3>全片导演判断</h3><p>'+esc(direction.throughline)+'</p>'+
  '<p><b>情绪峰值 · 第 '+direction.peakBeat+' 拍</b> '+esc(peak?.scene||'')+' · '+esc(direction.peakReason)+'</p>'+
  (designRows?'<details><summary>峰值镜头的拍法与取舍</summary>'+designRows+'</details>':'')+
  '<details><summary>各场情绪与逐拍快慢</summary><ol>'+sceneRows+'</ol><ol class="episodeBeats">'+beats+'</ol><p>收尾 · '+esc(direction.ending)+'</p></details>'+review+'</section>';
}
function reviseDirectorNote(plan,i){
 if(busy)return;
 const c=plan.cards[i],entryRev=rev;
 dialog('AI 改导演意见 · '+c.id,select('改哪一项','noteField',Object.entries(cardFields).map(([k,label])=>opt(k,label,'cut')).join(''))+
  '<label>想怎么改<textarea id="noteInstruction" rows="3" placeholder="例如，等凤凰听清换车那句话，再切窗外反应…"></textarea></label>'+button('draftNote','生成草稿'));
 $('draftNote').onclick=()=>{
  const instruction=$('noteInstruction').value.trim(),field=$('noteField').value;
  if(!instruction){$('noteInstruction').focus();return;}
  working('修改导演意见',async()=>{
   const {job}=await api('revise-director-note',{field,instruction,script:p.planDraft.script,settings:p.planDraft.settings,
    direction:{plan:plan.directionPlan,beats:plan.beats},previous:plan.cards[i-1],current:c,following:plan.cards[i+1]});
   const draft=await poll(job,'正在拟定导演意见');
   dialog(c.id+' · '+cardFields[field],'<p><b>原稿</b></p><p>'+esc(c[field])+'</p><p><b>草稿</b></p><p>'+esc(draft.text)+'</p>'+
    button('discardNote','放弃草稿')+button('applyNote','应用本条'),true);
   const accept=await new Promise(resolve=>{
    const modal=$('dialog'),cancel=e=>{e.preventDefault();finish(false);};
    function finish(value){modal.removeEventListener('cancel',cancel);resolve(value);}
    modal.addEventListener('cancel',cancel);
    $('discardNote').onclick=()=>finish(false);$('applyNote').onclick=()=>finish(true);
   });
   if(!accept)return;
   if(plan!==currentPlan()||entryRev!==rev)throw Error('导演单已更新，请重新生成本条意见。');
   snapshot();c[field]=draft.text;plan.reviewStale=true;rev++;directorSheet();
   $('planSheet').querySelectorAll('.directionCard')[i].open=true;await saveNow();status('已保存本条导演意见。');
  });
 };
}
function directorSheet(){
 const active=currentPlan(),plan=active||p.planDraft?.outline,host=$('planSheet');
 updateDirectorActions(active,plan);
 host.replaceChildren();
 if(!plan?.cards?.length){
  if(awaitingRehearsal()){
   const hint=document.createElement('p');hint.className='scriptEmpty';hint.textContent='生成后可在这里逐镜核对拍谁、怎么拍、从哪里切。';host.append(hint);
  }
  return;
 }
 const reports=(plan.cardReview||[]).map(r=>'<details class="checkNotes"><summary>'+esc(r.first+' – '+r.last)+' · '+(plan.reviewStale?'修改前复核':'开拍前复核')+'</summary>'+[['knowledge','视点'],['space','空间'],['cut','剪点']].map(([k,n])=>'<p><b>'+n+'　</b>'+esc(r[k])+'</p>').join('')+'</details>').join('');
 const sourceRows=Array.isArray(plan.beatSources)?plan.beatSources:[];
 const shotByCard=new Map();
 for(const s of p.shots)if(s.directorCard?.id&&!shotByCard.has(s.directorCard.id))shotByCard.set(s.directorCard.id,s);
 const shotJump=c=>{
  const s=shotByCard.get(c.id);
  return active&&s?'<button type="button" class="directorJump" data-shot-link="'+esc(s.id)+'">查看本镜 · '+esc(s.id)+'</button>':'';
 };
 const cameraIntent=c=>c.cameraIntent?'<p><b>'+esc(c.cameraIntent.mode)+'</b> · '+esc(c.cameraIntent.target)+'</p><p class="hint">'+
  esc(c.cameraIntent.trigger+' → '+c.cameraIntent.exit)+'</p>':'';
 const sceneSources=sourceRows.length?'<details class="checkNotes sceneSources"><summary>节拍与剧本行号</summary><ol>'+
  sourceRows.map(v=>'<li>'+esc(v.heading? v.heading+' · ':'')+esc(v.ambiguous?'原文重复或无法唯一定位，请与剧本复核。':'原文第 '+v.firstLine+(v.lastLine===v.firstLine?'':'–'+v.lastLine)+' 行')+': '+esc(plan.beats[v.beat-1]?.source||'')+'</li>').join('')+
  '</ol><p class="hint">行号按左侧非空剧本行计算；它们定位证据，不决定剪在哪一帧。</p></details>':'';
 host.innerHTML=episodeDirection(plan)+reports+sceneSources+'<div class="sheetHeading">'+plan.beats.length+' 个节拍 · '+plan.cards.length+' 镜</div>'+plan.cards.map((c,i)=>'<details class="directionCard'+(plan.cards.length>50&&i>=24?' uiDeferred':'')+'" name="director-cards"><summary><span class="frameArt" aria-hidden="true">'+composition(c.framing)+'</span><span><small>'+esc([c.id,framingNames[c.framing],c.owner,c.cameraIntent?.mode,c.seconds+' 秒'].filter(Boolean).join(' · '))+'</small><b>'+esc(c.screen?.change||c.purpose)+'</b></span></summary><div class="sheetBody">'+shotJump(c)+screenContract(c)+cameraIntent(c)+'<p class="hint">原文证据 · 以下引文来自剧本</p><blockquote title="对应剧本原句">'+esc(c.source)+'</blockquote><p class="hint">导演判断 · 以下是拟定拍法，不是新增剧情</p>'+planEvidence(c,i)+'<div class="duo"><label>画面构图<select data-field="framing" data-card="'+i+'">'+Object.entries(framingNames).map(([k,n])=>opt(k,n,c.framing)).join('')+'</select></label><label>跟随谁<select data-field="owner" data-card="'+i+'">'+[...new Set([c.owner,...plan.cast.map(r=>r.name),'全场'])].map(v=>opt(v,v,c.owner)).join('')+'</select></label></div><label>视点<select data-field="view" data-card="'+i+'">'+['眼睛所见','依附人物','客观交代'].map(v=>opt(v,v,c.view)).join('')+'</select></label>'+Object.entries(cardFields).map(([k,label])=>'<label>'+label+'<textarea rows="2" data-card="'+i+'" data-field="'+k+'">'+esc(c[k])+'</textarea></label>').join('')+'<label>预计秒数<input type="number" step=".25" min=".25" max="120" data-card="'+i+'" data-field="seconds" value="'+esc(c.seconds)+'"></label></div></details>').join('');
 for(const link of host.querySelectorAll('[data-direction-shot],[data-direction-beat]'))link.onclick=()=>{
  const beat=Number(link.dataset.directionBeat);
  const index=plan.cards.findIndex(c=>link.dataset.directionShot?c.id===link.dataset.directionShot:[c.beat,...c.alsoCovers].includes(beat));
  const card=host.querySelectorAll('.directionCard')[index];
  if(card){card.open=true;card.querySelector('summary').focus({preventScroll:true});card.scrollIntoView({block:'center'});}
 };
 for(const link of host.querySelectorAll('[data-shot-link]'))link.onclick=()=>{
  const i=p.shots.findIndex(s=>s.id===link.dataset.shotLink);
  if(i>=0)choose(i,true);
 };
 const lastTiming=(rehearsalIssue?.plan===active&&rehearsalIssue?.timing)||p.rehearsalTiming;
 if(lastTiming)renderTaskTiming(host,lastTiming,'上次排演耗时');
 // 更换项目设定后仍可翻看当时的导演单，重新生成后才能按新设定拍摄。
 if(!active){
  const hint=document.createElement('p');hint.className='hint';hint.textContent='上次的导演单 · 剧本或设定已有更新';host.prepend(hint);
  host.querySelectorAll('[data-card],[data-motion]').forEach(input=>input.disabled=true);return;
 }
 for(const [i,body] of host.querySelectorAll('.directionCard .sheetBody').entries()){
  const b=document.createElement('button');b.type='button';b.textContent='AI 改本条意见';
  b.onclick=()=>reviseDirectorNote(plan,i);body.append(b);
 }
 host.querySelectorAll('[data-motion]').forEach(input=>input.onchange=()=>{
  const c=plan.cards[+input.dataset.motion],m=c.previs.motions[+input.dataset.row],k=input.dataset.key,value=input.valueAsNumber;
  if(!Number.isFinite(value)||value<0){input.value=m[k];return;}
  snapshot();m[k]=value;plan.reviewStale=true;rev++;saveSoon();
  // 在原卡上刷新读数，保留展开的运动项、键盘焦点与滚动位置。
  input.closest('details').querySelector('summary').textContent=m.object+'　'+m.mode+' · '+m.distanceM+' 米 / '+m.durationSeconds+' 秒';
  for(const x of host.querySelectorAll('.checkNotes summary'))x.textContent=x.textContent.replace('开拍前复核','修改前复核');
 });
 host.querySelectorAll('[data-card]').forEach(input=>input.onchange=()=>{const c=plan.cards[+input.dataset.card],k=input.dataset.field,val=input.value.trim();if(!val||k==='seconds'&&(+val<.25||+val>120)){input.value=c[k];return;}snapshot();plan.reviewStale=true;for(const x of host.querySelectorAll('.checkNotes summary'))x.textContent=x.textContent.replace('开拍前复核','修改前复核');c[k]=k==='seconds'?+val:val;
  if(['framing','view','owner'].includes(k)){
   delete c.cameraIntent;
   if(k==='framing')c.view=val==='POV'?'眼睛所见':c.view==='眼睛所见'?'依附人物':c.view;
   if(k==='view')c.framing=val==='眼睛所见'?'POV':c.framing==='POV'?'MS':c.framing;
   if(c.view==='眼睛所见'&&!plan.cast.some(r=>r.name===c.owner))c.owner=plan.cast[0]?.name||c.owner;
   directorSheet();host.querySelectorAll('.directionCard')[+input.dataset.card].open=true;
  }
  rev++;saveSoon();if(k==='purpose'&&!c.screen)input.closest('details').querySelector('summary b').textContent=val;});
}
let showHandoffs=false;
function performedShotCard(s,i){
 const tags=[s.scale||s.lens,s.angle,s.rhythm?.phase||s.tempo,s.support].filter(Boolean);
 const main=s.cut||s.source||s.intent||'',acting=s.rhythm?s.rhythm.signal+' → '+s.rhythm.carry:s.intent;
 const detail=[];
 if(s.emotion)detail.push(s.emotion.owner+' · '+s.emotion.after+' · '+s.emotion.view);
 if(acting&&acting!==main&&acting!==s.name)detail.push(acting);
 if(s.entry||s.exit)detail.push([s.entry&&'入镜 · '+s.entry,s.exit&&'出镜 · '+s.exit].filter(Boolean).join('　'));
 return '<button class="breakcard" data-goto="'+i+'" title="打开这一个镜头"><b>'+esc(s.id+' · '+s.name)+'</b><small>'+esc([...new Set(tags)].join(' / '))+'</small>'+(main?'<p>'+esc(main)+'</p>':'')+'<span class="shotHandoff">'+detail.map(t=>'<span>'+esc(t)+'</span>').join('')+'</span></button>';
}
function breakdown(){
 directorSheet();
 if(awaitingRehearsal()){$('breakdown').replaceChildren();return;}
 const beats=(p.beats||[]).filter(b=>b.evidence&&b.decision);
 const overview=beats.length?'<details class="beatOverview"><summary>场次节拍 · '+beats.length+' 段</summary>'+beats.map((b,i)=>'<p><b>'+esc((i+1)+' · '+(b.emotion?.owner||'全场')+' · '+b.change)+'</b>　'+esc(Math.round(b.targetSeconds||0)+' 秒')+'<br>'+esc(b.evidence+' → '+b.decision)+'<br><small>接到下段　'+esc(b.handoff)+'</small></p>').join('')+'</details>':'';
 const timing=p.initialTiming,voiceTiming=p.dialogueTiming,seconds=frames=>Number((frames/24).toFixed(2));
 const timingInfo=timing?.rows?.length?'<details class="beatOverview"><summary>初排时长 · '+seconds(timing.planned)+' → '+seconds(timing.actual)+' 秒</summary><p>走位、转向和对白需要的实际时间超过了导演单预留时间。</p>'+timing.rows.map(r=>'<p>'+esc(r.id)+'　'+seconds(r.from)+' → '+seconds(r.to)+' 秒</p>').join('')+'</details>':'';
 const list=$('breakdown');
 const voiceInfo=voiceTiming?.rows?.length?'<details class="beatOverview"><summary>配音后剪点 · '+seconds(voiceTiming.planned)+' → '+seconds(voiceTiming.actual)+' 秒</summary>'+voiceTiming.rows.map(row=>'<p>'+esc(row.id)+'　'+(row.kind==='对白跨镜'?'已保留原剪点，末句继续 '+seconds(row.tailFrames)+' 秒':esc(row.kind)+' · '+seconds(row.fromFrames)+' → '+seconds(row.toFrames)+' 秒')+'</p>').join('')+'</details>':'';
 list.innerHTML=voiceInfo+timingInfo+overview+'<details class="performedList" '+(p.planDraft?.outline?.cards?.length?'':'open')+'><summary>已排演镜头 · '+p.shots.length+'</summary><label class="handoffToggle"><input type="checkbox" id="showHandoffs" '+(showHandoffs?'checked':'')+'>显示衔接细节</label>'+p.shots.map(performedShotCard).join('')+'</details>';
 list.classList.toggle('withHandoffs',showHandoffs);
 $('showHandoffs').onchange=e=>{showHandoffs=e.target.checked;list.classList.toggle('withHandoffs',showHandoffs);};
 list.querySelectorAll('[data-goto]').forEach(b=>b.onclick=()=>choose(+b.dataset.goto,true));
}
const openPerformances=new WeakSet();
const referenceVoices={auto:'默认 · 自动选角','qwen-Vivian':'本地千问 · 女声','qwen-Dylan':'本地千问 · 男声','qwen-Uncle_Fu':'本地千问 · 成熟男声',
 'minimax-auto':'MiniMax · 自动选角','local-auto':'本地千问 · 自动选角',tingting:'婷婷 · 普通话',eddy:'Eddy · 普通话',grandpa:'Grandpa · 老年男声',espeak:'eSpeak · 离线参考音'};
function pendingVoiceMessage(line){
 const voice=p.roles.find(r=>r.name===line.speaker)?.referenceVoice||'auto';
 // 旧工程的提示保留了当时的 MiniMax 配置。切换本机音色后显示现在可执行的操作。
 const local=['auto','local-auto'].includes(voice)||voice.startsWith('qwen-');
 if((local?localVoiceReady:voice!=='minimax-auto'&&Object.hasOwn(referenceVoices,voice))&&line.voicePending.includes('MiniMax API Key'))
  return '已选本机音色，可直接点「补配本镜缺失对白」。';
 return line.voicePending;
}
function generatedReference(line){
 return ['minimax','qwen-local','macos','espeak'].includes(line.voiceProvider)||/^cmn(?:\+|$)/.test(line.voice||'');
}
function referenceCast(){
 return p.roles.map(({id,name,rule,referenceVoice,gender,age})=>({id,name,rule,referenceVoice,gender,age}));
}
function installVoiceBatch(result){
 let fallback=false;
 for(const rendered of result){
  const s=p.shots.find(v=>v.id===rendered.id);
  const matching=(s.dialogue||[]).filter(l=>l.speaker===rendered.dialogue[0]?.speaker&&l.clip&&generatedReference(l));
  for(const [i,line] of matching.entries()){
   const revised=rendered.dialogue[i];if(!revised)continue;
   if(revised.voiceProvider==='espeak')fallback=true;
   if((revised.frame||0)+Math.ceil(revised.samples/2000)-revised.trimHead-revised.trimTail>s.frames)revised.throughCut=true;
   Object.assign(line,revised);
  }
 }
 return fallback;
}
function refitRoleVoice(role){
 const shots=p.shots.map(s=>({s,lines:(s.dialogue||[]).filter(l=>l.speaker===role.name&&l.clip&&generatedReference(l))})).filter(x=>x.lines.length);
 if(!shots.length)return status('这个角色还没有可替换的参考对白。可先在构图页的「参考对白」补配。');
 const count=shots.reduce((n,x)=>n+x.lines.length,0);
 const choice=role.referenceVoice||'auto',cloud=choice==='minimax-auto'||choice==='auto'&&!localVoiceReady||!Object.hasOwn(referenceVoices,choice);
 dialog('替换「'+role.name+'」的参考对白', '<p>'+(cloud?'MiniMax 按账户用量计费。':'')+count+' 句 · '+shots.length+' 个镜头。保留原入点、对白轨及画面剪点。</p>'+button('confirmLocalRevoice','替换 '+count+' 句'));
 $('confirmLocalRevoice').onclick=()=>working('替换角色参考音',async()=>{
  const requests=shots.map(({s,lines})=>({id:s.id,frames:s.frames,tempo:s.tempo,dialogue:lines.map(l=>({...l,replaceLocalVoice:true,manualFrame:true}))}));
  const {job}=await api('voice-batch',{shots:requests,roles:referenceCast(),title:p.title,script:p.script});
  const result=await poll(job,'正在替换对白',{completed:0,total:count,unit:'句'});
  // 整批生成后一次性替换。撤销一次即可回到原配音。
  snapshot();const fallback=installVoiceBatch(result)&&role.referenceVoice!=='espeak';
  modified(false,false);redraw();await saveTaskEdits(job);status('已替换 '+count+' 句'+(fallback?' · 本机使用 eSpeak 备用音色':''));
 });
}
function cartoonPerformance(host,a){
 const s=shot(),last=s.frames-1,details=document.createElement('details');
 details.id='cartoonPerformance';details.open=openPerformances.has(a);
 const fx=a.elastic;
 const num=(label,id,value,min,max)=>field(label,id,value,'number','step="1" min="'+min+'" max="'+max+'"');
 details.innerHTML='<summary>卡通表演</summary>'+
   (a.rideOn?'<p class="hint">骑乘时跟随载具。选中载具可设置瞬移。</p>':
   select('瞬移','teleportMode',opt('off','关闭',a.teleport?'on':'off')+opt('on','从起点瞬移到终点',a.teleport?'on':'off'))+
   (a.teleport?num('切换帧','teleportFrame',Math.min(a.teleport.frame,last),0,last)+'<p class="hint">设好起点和终点，这一帧直接到达。首帧为 0。</p>':''))+
   select('弹性','elasticMode',opt('off','关闭',fx?'on':'off')+opt('on','挤压后回弹',fx?'on':'off'))+
   (fx?'<div class="duo">'+num('最扁帧','elasticFrame',fx.frame,Math.min(0,fx.frame),Math.max(last,fx.frame))+
   num('压低 %','elasticAmount',Math.round(fx.amount*100),5,65)+
   num('蓄力帧','elasticAttack',fx.attack,1,14400)+num('回弹帧','elasticRelease',fx.release,1,14400)+num('回弹次数','elasticBounces',fx.bounces||1,1,3)+'</div>':'')+
   (a.teleport||fx?field('本镜特殊运动依据','motionException',a.motionException||''):'');
 host.append(details);
 details.ontoggle=()=>{if(details.isConnected){if(details.open)openPerformances.add(a);else openPerformances.delete(a);}};
 const bounded=(v,lo,hi)=>Math.max(lo,Math.min(hi,Math.round(Number(v)||0)));
 bind('motionException',v=>edit(()=>{a.motionException=v.trim();},{retime:false}));
 bind('teleportMode',v=>edit(()=>{
  openPerformances.add(a);
  if(v==='off')delete a.teleport;
  else a.teleport={frame:frame||Math.round(last/2)};
 }));
 bind('elasticMode',v=>edit(()=>{
  openPerformances.add(a);
  if(v==='off')delete a.elastic;
  else a.elastic={frame:frame||Math.round(last/2),attack:4,release:8,amount:.32};
 },{retime:false}));
 bind('teleportFrame',v=>edit(()=>{frame=a.teleport.frame=bounded(v,0,last);},{retime:false}));
 for(const [id,key,min,max] of [['elasticFrame','frame',0,last],['elasticAmount','amount',5,65],['elasticAttack','attack',1,14400],['elasticRelease','release',1,14400],['elasticBounces','bounces',1,3]]){
  bind(id,v=>edit(()=>{
   const n=bounded(v,min,max);a.elastic[key]=key==='amount'?n/100:n;
   if(key==='frame')frame=n;
  },{retime:false}));
 }
}
function poseEditor(host,a){
 const cues=a.poseCues||[],current=Math.min(cues.length-1,Math.max(0,a.selectedCue||0)),c=cues[current];
 host.innerHTML='<h3>动作节拍</h3>'+button('addPose','＋ 在当前帧加反应')+(c?select('反应','cuePick',cues.map((v,i)=>opt(i,v.name,i===current?i:current)).join(''))+field('动作名','cueName',c.name)+'<div class="trip">'+[['signal','刺激帧'],['delay','延迟帧'],['attack','起势帧'],['hold','保持帧'],['release','回收帧'],['yaw','身体转向 °'],['lean','前倾 °'],['bank','侧倾 °'],['look','转头 °'],['pitch','抬头 °']].map(([k,label])=>field(label,'cue_'+k,c[k]||0,'number','step="1"')).join('')+'</div><div class="row">'+button('peakPose','看峰值')+button('delPose',c.link?'删除整段反应':'删除反应')+'</div>':'')+'<p class="hint">24 帧为 1 秒。缩短起势，动作更快。负的刺激帧可承接前镜。</p>';
 cartoonPerformance(host,a);
 $('addPose').onclick=()=>edit(()=>{const cue={...defaultCue(frame),link:crypto.randomUUID()};writeCue(p,shot(),a,cue,{});a.selectedCue=a.poseCues.length-1;});
 if(!c)return;
 bind('cuePick',v=>{a.selectedCue=+v;inspector();});bind('cueName',v=>edit(()=>writeCue(p,shot(),a,c,{name:v.trim()||'反应'})));
 for(const k of Object.keys(defaultCue(0)).filter(k=>k!=='name'))bind('cue_'+k,v=>edit(()=>{
  const angle=['yaw','lean','bank','look','pitch'].includes(k);
  const min=angle?-180:k==='signal'?-14400:['attack','release'].includes(k)?1:0;
  writeCue(p,shot(),a,c,{[k]:Math.min(angle?180:14400,Math.max(min,Math.round(Number(v)||0)))});
 }));
 $('peakPose').onclick=()=>{pause();frame=Math.min(shot().frames-1,Math.max(0,c.signal+c.delay+c.attack));draw();};
 $('delPose').onclick=()=>edit(()=>writeCue(p,shot(),a,c,{},true));
}
function bind(id,fn,event='onchange'){
 const input=$(id);if(!input)return;
 input[event]=()=>{
  const hasKeyboardFocus=input.tagName==='SELECT'&&document.activeElement===input;
  fn(input.value,input);
  // 属性重绘会创建新的下拉框。键盘逐项选择时仍应停留在同一个控件。
  if(hasKeyboardFocus&&!input.isConnected&&document.activeElement===document.body)$(id)?.focus({preventScroll:true});
 };
}
function rangeField(label,id,value,min,max,step,clamped=false){
 return '<div class="rangeField"><label for="'+id+'Range">'+esc(label)+'</label>'+
  '<input id="'+id+'Range" type="range" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'">'+
  '<input id="'+id+'" type="number" aria-label="'+esc(label)+'数值" step="any" value="'+value+'"'+
  (clamped?' min="'+min+'" max="'+max+'"':'')+'></div>';
}
function positionField(label,id,value,points,precise=false){
 if(precise){const center=Math.floor(value*2)/2;return rangeField(label+' · m',id,value,center-.5,center+1,.01);}
 const min=Math.floor((Math.min(-5,value,...points)-2)/5)*5;
 const max=Math.ceil((Math.max(5,value,...points)+2)/5)*5;
 return rangeField(label+' · m',id,value,min,max,.1);
}
function bindRangeField(id,item,key,onPreview){
 const num=$(id),slider=$(id+'Range');let request=0;
 const saved=()=>item[key]??0;
 const cancel=()=>{cancelAnimationFrame(request);request=0;};
 slider.oninput=()=>{
  num.value=slider.value;cancel();
  if(playing)pause();
  request=requestAnimationFrame(()=>{
   if(!slider.isConnected||busy)return;
   const previous=item[key];
   // 拖动只临时渲染，松手才把一整次操作写进工程和撤销历史。
   try{item[key]=slider.valueAsNumber;onPreview?.();draw();}
   finally{if(previous===undefined)delete item[key];else item[key]=previous;}
  });
 };
 function commit(input){
  cancel();
  if(!Number.isFinite(input.valueAsNumber)||!input.checkValidity()||busy){
   num.value=slider.value=saved();draw();return;
  }
  const value=input.valueAsNumber,focused=document.activeElement===input;
  if(value===saved()){num.value=slider.value=value;draw();return;}
  edit(()=>{item[key]=value;onPreview?.();},{retime:false,timeline:false,thumbnailShot:id==='rollKey'?shot():null});
  if(focused)$(input.id)?.focus({preventScroll:true});
 }
 slider.onchange=()=>commit(slider);
 num.onchange=()=>commit(num);
 num.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();commit(num);}};
 slider.onpointercancel=()=>{cancel();num.value=slider.value=saved();draw();};
}
let blockId=null,mapFocus=null;
const propAdd={type:'椅子',scope:'shot',brief:'',generated:null,job:null,notice:'',pending:false};
let objectGroup='role',objectIndex=0;
const fixedSize=v=>Math.min(30,Math.max(.02,Number(v)||1));
function allAssets(){return p.sets.flatMap(set=>set.assets||[]);}
function resizeAsset(asset,value){
 // 同一份文件重复放入不同场景时共享尺寸，摆放位置各镜仍沿用各自场景。
 for(const copy of allAssets())if(copy.data===asset.data)copy.scale=fixedSize(value);
}
function fixtureCopies(b){
 if(!b.sharedSize)return [b];
 return p.sets.flatMap(scene=>scene.blocks||[]).filter(v=>v.sharedSize===b.sharedSize);
}
function sizeFixture(b,field,value){
 for(const scene of p.sets)for(const item of scene.blocks||[]){
  if(item!==b&&(!b.sharedSize||b.sharedSize!==item.sharedSize))continue;
  const oldTop=item.y+item.h*item.scale,oldWidth=item.w*item.scale,oldDepth=item.d*item.scale;
  item[field]=value;
  if(!['平台','擂台'].includes(item.kind)||!['scale','h','y'].includes(field))continue;
  const top=item.y+item.h*item.scale,ang=item.yaw*Math.PI/180,c=Math.cos(ang),s=Math.sin(ang);
  for(const shot of p.shots.filter(sh=>sh.scene===scene.id))for(const a of shot.actions){
   for(const [i,k] of ['start','end'].entries()){
    const levels=a.groundLevels;if(!levels||Math.abs(levels[i]-oldTop)>.02)continue;
    const dx=a[k][0]-item.x,dz=a[k][1]-item.z;
    if(Math.abs(c*dx-s*dz)<=oldWidth/2+.03&&Math.abs(s*dx+c*dz)<=oldDepth/2+.03)levels[i]=top;
   }
  }
 }
}
function renameFixture(scene,b,name){
 if((scene.blocks||[]).some(v=>v!==b&&v.name===name))throw Error('本场已经有同名道具。');
 for(const sh of p.shots.filter(sh=>sh.scene===scene.id)){
  for(const e of sh.events||[])if(e.target===b.name)e.target=name;
  if(sh.prop?.restOn===b.name)sh.prop.restOn=name;
  if(sh.entryDamage)sh.entryDamage=sh.entryDamage.map(v=>v===b.name?name:v);
  if(sh.entrySignals&&Object.hasOwn(sh.entrySignals,b.name)&&b.name!==name){sh.entrySignals[name]=sh.entrySignals[b.name];delete sh.entrySignals[b.name];}
 }
 b.name=name;
}
function globalObjects(){
 if(objectGroup==='prop'){
   const items=new Map();
   for(const s of p.shots)if(s.prop)items.set(propKey(s.prop),s.prop);
   return Array.from(items,([id,prop])=>({
     name:prop.name||id,value:propSize(p,prop),set(v){
       p.propSizes??=[];const prior=p.propSizes.find(r=>r.id===id);
       if(prior)prior.scale=v;else p.propSizes.push({id,scale:v});
     }
   }));
 }
 if(objectGroup==='block'){
   return p.sets.flatMap(set=>(set.blocks||[]).map(b=>({name:set.name+' · '+b.name,value:b.scale,set(v){sizeFixture(b,'scale',v);}})));
 }
 if(objectGroup==='asset'){
   const items=new Map(allAssets().map(a=>[a.data,a]));
   return Array.from(items.values(),a=>({name:a.name,value:a.scale,set:v=>resizeAsset(a,v)}));
 }
 return p.sets.flatMap(set=>setPieces(set.kind).map(part=>({
   name:set.name+' · '+part.name,value:set.pieceScales?.[part.id]??1,
   set(v){set.pieceScales??={};set.pieceScales[part.id]=v;}
 })));
}
function globalHeader(){
 return '<h3>全片设置</h3>'+select('调整哪种对象','objectGroup',[['role','角色'],['prop','手持道具'],['asset','导入的模型 / 图片'],['piece','内置布景体块'],['block','布景与家具']].map(([v,n])=>opt(v,n,objectGroup)).join(''));
}
function wireGroup(){bind('objectGroup',v=>{objectGroup=v;objectIndex=0;inspector();});}
function globalSizes(host){
 const items=globalObjects();objectIndex=Math.min(objectIndex,Math.max(0,items.length-1));const item=items[objectIndex];
 host.innerHTML=globalHeader()+(item?select('对象','sizeObject',items.map((v,i)=>opt(String(i),v.name,String(objectIndex))).join(''))+field('全片尺寸倍率','sizeValue',item.value,'number','step=".1" min=".02" max="30"')+'<p class="hint">1 为原大。所有引用这个对象的镜头一起更新。</p>':'<p class="hint">'+(objectGroup==='prop'?'在「调度 → 道具与交接」给镜头加道具。':objectGroup==='block'?'在「场景」里添加一块墙、柱或箱子。':'在「场景」里添加图片或 GLB 模型。')+'</p>');
 wireGroup();bind('sizeObject',v=>{objectIndex=Number(v);inspector();});bind('sizeValue',v=>edit(()=>item.set(fixedSize(v))));
}
let compareId=null;
function cameraRestoreControls(s,host){
 const record=p.cameraBaselines?.[s.id];if(!record)return;
 const bar=document.createElement('div');bar.className='cameraCompareBar';
 const compare=document.createElement('button');compare.type='button';compare.id='compareCamera';compare.textContent='看原机位';compare.title='按住看'+record.origin+'的同一帧，松手返回';
 const menu=document.createElement('details');menu.className='cameraResetMenu';
 const summary=document.createElement('summary');summary.textContent='机位复位';summary.title='仅复位当前镜头';
 menu.append(summary);
 for(const end of [true,false]){
  const b=document.createElement('button');b.type='button';b.id=end?'resetCameraKey':'resetShotCamera';
  b.textContent=end?'复位'+(key?'尾帧':'首帧'):'复位本镜机位';b.title=record.origin+' · '+s.id;
  b.onclick=async()=>{
   const selected=key;
   if(end){thumbStage.prepare(p,s);try{await thumbStage.ready;}catch(err){status(err.message);return;}}
   if(shot()!==s||selected!==key||busy)return;
   edit(()=>{if(end)restoreRenderedKey(p,s,record,selected,thumbStage);else resetCamera(s,record);who=s.focus;},{retime:false});
   status(s.id+' · 已'+b.textContent+'，可撤销');
  };
  menu.append(b);
 }
 function release(){if(compareId!==s.id)return;compareId=null;compare.setAttribute('aria-pressed','false');draw();}
 function hold(){if(compareId||busy||shot()!==s)return;pause();compareId=s.id;compare.setAttribute('aria-pressed','true');draw();}
 compare.setAttribute('aria-pressed','false');
 compare.onpointerdown=e=>{if(e.button!==0)return;compare.setPointerCapture(e.pointerId);hold();};
 compare.onpointerup=compare.onpointercancel=compare.onlostpointercapture=compare.onblur=release;
 compare.onkeydown=e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();hold();}};
 compare.onkeyup=e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();release();}};
 bar.append(compare,menu);(host.querySelector('.cameraActions')||$('orbit').parentNode).after(bar);
}
function legend(){
 const host=$('legend');
 if(tab!=='actor'){host.hidden=true;return;}
 host.hidden=false;const expanded=!!host.querySelector('details[open]');
 host.innerHTML='<details'+(expanded?' open':'')+'><summary>本镜角色</summary>'+shot().actions.map(a=>{const r=p.roles.find(v=>v.id===a.actor);return '<button type="button" data-actor="'+esc(r.id)+'"><i style="background:'+esc(r.color)+'"></i>'+esc(r.name)+'</button>';}).join('')+'</details>';
 host.querySelectorAll('button').forEach(b=>b.onclick=()=>{clearVoiceSelection();who=b.dataset.actor;inspector();});
}
function setMap(on){
 mapOn=on;if(!on)mapFocus=null;
 $('mapCanvas').hidden=!on;$('mapToggle').textContent=on?'返回取景':'俯视摆位';$('mapToggle').setAttribute('aria-pressed',String(on));if(on){pause();setMode('navigate');drawMap?.();}
}
const scenePropPresets=()=>inEpisode?projectMeta?.whiteboxPresets||[]:p.whiteboxPresets||[];
function scenePropControls(){
 const group=(name,options)=>'<optgroup label="'+name+'">'+options.join('')+'</optgroup>';
 const item=(key,name=key)=>opt(key,name,propAdd.type);
 const outdoor=['树','灌木','车','楼体'];
 const choices=group('常用道具',Object.keys(catalog.fixtures).filter(k=>!outdoor.includes(k)).map(k=>item(k)))+
  group('户外布景',outdoor.map(k=>item(k,k==='车'?'静态车辆':k)))+
  group('局部特写 · 仅本镜',Object.keys(closeupPresets).map(k=>item(k)))+
  group('自定义白模',[...Object.keys(whiteboxPresets).map(k=>item('builtin:'+k,k)),item('custom','用 AI 搭白模…')])+
  (scenePropPresets().length?group('项目预设',scenePropPresets().map((v,i)=>item('preset:'+i,v.name))):'');
 return '<section class="scenePropCreate" aria-label="添加布景或道具"><h3>添加布景或道具</h3>'+
  '<div class="scenePropSelection">'+select('道具类型','blockType',choices)+button('placeBlock','确定添加')+'</div>'+
  select('放置范围','blockScope',opt('shot','仅本镜',propAdd.scope)+opt('scene','整场共用',propAdd.scope))+
  '<div id="customPropDraft" hidden>'+field('描述白模','whiteboxBrief',propAdd.brief,'text','maxlength="240" autocomplete="off" placeholder="例如：机场行李拖车…"')+
  button('makeWhitebox','生成白模')+'<p id="whiteboxNotice" role="status"></p></div>'+
  '<button type="button" id="loadAsset" class="sceneImport" title="导入场景参考图或未压缩的自包含 GLB 模型">导入图片 / GLB · 本场</button></section>';
}
function locateSceneProp(scene,block){
 mapFocus={scene:scene.id,id:block.id,x:block.x,z:block.z,w:block.w*block.scale,d:block.d*block.scale};
 if($('stagePage').classList.contains('mobileEditing'))$('compactSettings').click();
 setMap(true);
 if($('locateBlock'))$('locateBlock').textContent='返回取景';
 status('已在俯视图定位「'+block.name+'」。');
}
function reportWhitebox(message){
 propAdd.notice=message;
 const note=$('whiteboxNotice');if(note)note.textContent=message;
}
function showWhiteboxDraft(template,job){
 if(!validWhitebox(template))throw Error('生成的白模尺寸或部件不符合要求。');
 propAdd.generated=template;propAdd.job=job;
 reportWhitebox(template.name+' · '+template.size.join(' × ')+' 米，可确认添加。');
}
function wireScenePropCreation(scene,s){
 const type=$('blockType'),scope=$('blockScope'),brief=$('whiteboxBrief'),add=$('placeBlock'),generate=$('makeWhitebox');
 function update(){
  const isCloseup=Object.hasOwn(closeupPresets,type.value),custom=type.value==='custom';
  scope.value=isCloseup?'shot':propAdd.scope;scope.disabled=isCloseup;
  $('customPropDraft').hidden=!custom;add.disabled=custom&&(!propAdd.generated||propAdd.pending);
  generate.disabled=propAdd.pending||!propAdd.brief.trim();brief.disabled=propAdd.pending;
  $('whiteboxNotice').textContent=propAdd.notice;
 }
 bind('blockType',v=>{propAdd.type=v;update();});
 bind('blockScope',v=>{propAdd.scope=v;});
 brief.oninput=()=>{
  propAdd.brief=brief.value;propAdd.generated=null;propAdd.job=null;reportWhitebox('');update();
 };
 generate.onclick=async()=>{
  if(propAdd.pending||!propAdd.brief.trim())return;
  propAdd.pending=true;propAdd.generated=null;propAdd.job=null;reportWhitebox('正在提交白模需求…');update();
  try{
   const {job}=await api('custom-whitebox',{brief:propAdd.brief});
   const template=await pollTask(api,job,'正在搭建白模…',{
    startJob(){},signal(){},update(_label,data){reportWhitebox(data.detail||'正在搭建白模…');},
    lost(){reportWhitebox('连接暂时中断，正在查找原任务…');}
   });
   showWhiteboxDraft(template,job);
  }catch(error){reportWhitebox(error.message);}
  finally{
   propAdd.pending=false;
   if(tab==='set'&&$('blockType'))inspector();
  }
 };
 add.onclick=()=>{
  if(busy||shot()!==s)return;
  const value=type.value,onlyShot=scope.value==='shot'||Object.hasOwn(closeupPresets,value);
  // 预设与实例分别存储。新建实例后可单独编辑，模板和先前实例仍用原尺寸。
  const template=value==='custom'?propAdd.generated:value.startsWith('builtin:')?whiteboxPresets[value.slice(8)]:
   value.startsWith('preset:')?scenePropPresets()[Number(value.slice(7))]:null;
  const kind=template?'自定义白模':value,size=template?.size||closeupPresets[value]||catalog.fixtures[value];
  if(!size)return;
  const actors=s.actions.flatMap(action=>{
   const node=stage.cast[action.actor]?.p,role=p.roles.find(r=>r.id===action.actor);
   if(!node||!role||!node.visible)return [];
   const vehicle=['汽车','赛车'].includes(role.profile),height=node.scale.x;
   return [{x:node.position.x,y:node.position.y,z:node.position.z,yaw:node.rotation.y*180/Math.PI,
    w:height*(vehicle?1.23:.42)*(role.widthScale??1),d:height*(vehicle?3:.35)*(role.depthScale??1),h:height}];
  });
  let block;
  try{block=placeSceneProp(scene,s,kind,size,stage.cameraData(),{name:template?.name||kind,whitebox:template?.parts,actors});}
  catch(error){status(error.message);return;}
  edit(()=>{
   (onlyShot?(s.closeupProps??=[]):(scene.blocks??=[])).push(block);blockId=block.id;
   if(mapOn&&mapFocus)mapFocus={scene:scene.id,id:block.id,x:block.x,z:block.z,w:block.w,d:block.d};
  },{retime:false});
  if(value==='custom'&&propAdd.job){
   const job=propAdd.job;propAdd.job=null;
   void saveTaskEdits(job).catch(error=>status(error.message));
  }
  status('已添加「'+block.name+'」 · '+(onlyShot?'仅本镜':'整场共用'));
  $('placeBlock')?.focus({preventScroll:true});
 };
 update();
}
async function saveScenePropPreset(block){
 const button=$('saveWhitebox');
 button.disabled=true;
 const template={name:block.name,size:[block.w,block.h,block.d].map(size=>Number((size*block.scale).toFixed(4))),parts:block.whitebox};
 try{
  if(!validWhitebox(template))throw Error('预设的宽、高、厚须在 0.01 到 100 米之间。');
  if(inEpisode){
   const {presets}=await api('library',{op:'saveWhitebox',project:projectId,template});
   projectMeta.whiteboxPresets=presets;
   if(tab==='set')inspector();
  }else{
   const list=scenePropPresets();
   if(list.length>=30)throw Error('此工程已经保存了 30 个白模预设。');
   edit(()=>{(p.whiteboxPresets??=[]).push(structuredClone(template));},{retime:false});
  }
  status('已保存预设「'+template.name+'」。');
 }catch(error){status(error.message);}
 finally{button.disabled=false;}
}
let framingRequest=0;
async function fitPreset(s,lens,move,shoulder=s.shoulderActor){
 const request=++framingRequest;
 const scale=['双人','过肩'].includes(lens)?'中景':lens==='细节'?'特写':lens;
 const draft={...s,lens,move,scale};
 if(lens==='过肩'&&shoulder&&shoulder!==s.focus&&s.actions.some(a=>a.actor===shoulder))draft.shoulderActor=shoulder;
 else delete draft.shoulderActor;
 clearAimRigs(draft);clearCloseupFocus(draft);draft.cameras=await api('reframe',{shot:draft,roles:p.roles});
 if(request!==framingRequest||shot()!==s)return;
 const off=new Stage(document.createElement('div'),{offscreen:true});
 try{off.resize(320,180);await coverage({...p,shots:[draft]},off);}
 finally{off.dispose();}
 if(request===framingRequest&&shot()===s)edit(()=>{
  clearAimRigs(s);clearCloseupFocus(s);delete s.cameraParts;
  if(draft.shoulderActor)s.shoulderActor=draft.shoulderActor;else delete s.shoulderActor;
  Object.assign(s,{lens,move,scale,cameras:draft.cameras});
 },{retime:false});
}
function cameraRoute(s){
 const path=cameraPathMode(s);
 return select('机位路线','cameraPath',['直线','曲线','绕主体'].map(v=>opt(v,v,path)).join(''))+
  (path==='曲线'?'<div class="duo">'+button('editBend',mapOn?'返回取景':'拖动弯点')+field('弯点升降 · 米','bendHeight',s.cameraBend?.[1]??0,'number','step=".1"')+'</div>':'');
}
function bindCameraRoute(s){
 bind('cameraPath',v=>edit(()=>{
  s.cameraPath=v;
  if(v==='曲线'){s.cameraBend??=initialBend(s);setMap(true);}
  manualCameraMove(s);
 },{retime:false}));
 if($('editBend')){
  $('editBend').onclick=()=>{setMap(!mapOn);inspector();};
  bind('bendHeight',v=>edit(()=>{s.cameraBend??=initialBend(s);s.cameraBend[1]=Number(v)||0;},{retime:false}));
 }
}
function compositionPanel(s,host){
 const preset=['全景','双人','中景','近景','过肩','细节'];
 const cast=s.actions.filter(a=>!p.roles.find(r=>r.id===a.actor)?.framingAnchor);
 const follow=cast.length===1;
 const shoulders=cast.filter(a=>a.actor!==s.focus);
 const shoulderPicker=s.lens==='过肩'&&shoulders.length>1?select('从谁肩后','shoulderSubject',
  opt('','就近选择',s.shoulderActor||'')+shoulders.map(a=>opt(a.actor,p.roles.find(r=>r.id===a.actor)?.name||a.actor,s.shoulderActor)).join('')):'';
 const screenplay=(s.dialogue||[]).map(l=>l.speaker+'｜'+l.text).join('\n');
 const voiceModels=[...new Set((s.dialogue||[]).filter(l=>l.clip).map(l=>l.model||
  ({'qwen-local':'本地千问',minimax:'MiniMax',macos:'macOS 系统配音',espeak:'eSpeak'}[l.voiceProvider]||'已有录音')))];

 host.innerHTML='<div class="quickhead"><b>'+esc(s.tempo||'平稳')+'</b><span>'+esc(s.scale||s.lens)+' · '+esc(s.support||'平稳')+'</span></div><h3>'+esc(s.intent||s.name)+'</h3>'+
 '<section class="quickSection"><div class="sectionLine"><h4>构图</h4></div><div class="preset">'+preset.map((v,i)=>{
  if(v==='过肩'&&follow)return '<button data-preset="过肩" aria-pressed="'+Boolean(s.cameraFollow&&!s.viewRig?.eyes)+'" title="让摄影机跟随本镜角色">跟随</button>';
  return '<button data-preset="'+v+'" aria-pressed="'+(v===s.lens)+'" title="应用整镜 · '+['交代空间','两人同框','看动作','看反应','过肩看人','看道具'][i]+'"'+(v==='过肩'&&!cast.length?' disabled':'')+'>'+(v==='细节'?'特写':v)+'</button>';
 }).join('')+'</div>'+shoulderPicker+'</section>'+
 '<div class="row">'+button('reactionCut','切到反应')+'</div>'+
 '<details><summary>镜头信息</summary>'+field('镜头名','shotName',s.name)+field('时长 · 秒','duration',(s.frames/24).toFixed(2),'number','min=".25" step=".05"')+field('这一镜要看见什么','intent',s.intent)+field('对应原文','source',s.source)+field('入镜状态','entry',s.entry)+field('出镜状态','exit',s.exit)+'</details>'+
 '<details><summary>导演笔记</summary>'+(s.emotion?'<p>'+esc(s.emotion.owner+' · '+s.emotion.before+' → '+s.emotion.after)+'</p><p>'+esc(s.emotion.view+' · '+s.emotion.why)+'</p>':'')+field('为什么在这里切','cutNote',s.cut||'')+field('交给 Seedance 的表演','perfNote',s.performance||'')+'</details>'+
 '<details id="linePanel"><summary>参考对白 · '+(s.dialogue?.length||0)+' 句'+((s.dialogue||[]).some(l=>l.voicePending)?' · 待配':'')+'</summary>'+(voiceModels.length?'<p class="hint">配音来源 · '+esc(voiceModels.join('、'))+'</p>':'')+((s.dialogue||[]).some(l=>l.voicePending)?'<ul class="hint">'+s.dialogue.filter(l=>l.voicePending).map(l=>'<li>'+esc(l.speaker+' · '+pendingVoiceMessage(l))+'</li>').join('')+'</ul>':'')+'<label>每行写 角色｜原句<textarea id="lineText" rows="3" placeholder="小叶｜听。">'+esc(screenplay)+'</textarea></label>'+field('句前停顿 · 秒','linePause',s.dialogue?.[0]?.pause??.2,'number','min="0" max="30" step=".1"')+button('draftVoice','暂存台词')+button('makeVoice','补配本镜缺失对白')+'</details>'+
 '<div class="sep"></div><div class="row">'+button('quickAI','AI 改这一镜')+button('quickOut','导出本镜')+button('toGeneration','准备生成素材')+'</div>';
 const primary=host.querySelector('.quickSection');
 host.querySelector('h3').insertAdjacentHTML('afterend','<div class="quickPlayback">'+button('playShot','单镜回放')+'</div>');
 primary.insertAdjacentHTML('beforebegin',select('拍谁','takeSubject',s.actions.map(a=>opt(a.actor,p.roles.find(r=>r.id===a.actor)?.name||a.actor,s.focus)).join('')));
 const ref=document.createElement('button');ref.type='button';ref.textContent='构图参考';ref.className='frameLink';
 ref.onclick=()=>dialog('构图参考','<div class="refGrid">'+Object.entries(framingNames).map(([k,n])=>'<figure>'+composition(k)+'<figcaption>'+n+'</figcaption></figure>').join('')+'</div>');primary.querySelector('.sectionLine').append(ref);
 bindShotSubject(s,primary);
 $('reactionCut').hidden=singleShotEditor;
 $('reactionCut').disabled=singleShotEditor||s.actions.length<2||s.frames<2;
 $('reactionCut').onclick=()=>reactionDialog(s);
 for(const k of ['intent','entry','exit','source'])bind(k,v=>edit(()=>s[k]=v));
 bind('shotName',v=>edit(()=>s.name=v));
 bind('duration',v=>edit(()=>{s.frames=Math.max(6,Math.min(14400,Math.round((+v||.25)*24)));}));
 if(s.directorCard){
  const c=s.directorCard,card=document.createElement('details');card.className='shotIntent';
  card.innerHTML='<summary>导演交接 · '+esc(c.id)+'</summary><div class="frameArt">'+composition(c.framing)+'</div>'+Object.entries(cardFields).map(([k,n])=>'<p><b>'+n+'</b> '+esc(c[k])+'</p>').join('')+
  s.actions.map(a=>{const plan=motion(p,s,a);return '<p>'+esc(p.roles.find(r=>r.id===a.actor)?.name)+' · '+plan.distance.toFixed(2)+' 米 · 峰值 '+plan.peak.toFixed(1)+' m/s · 朝向 '+Math.round(a.start[2])+'° → '+Math.round(a.end[2])+'°</p>';}).join('');host.append(card);
 }
 $('playShot').onclick=()=>{setMap(false);pause();frame=0;draw();play(true);};
 host.querySelectorAll('[data-preset]').forEach(b=>b.onclick=async()=>{
  const lens=b.dataset.preset;
  if(lens==='过肩'&&follow){
   framingRequest++;edit(()=>applyCameraKit(stage,p,s,'follow',cast[0].actor),{retime:false});return;
  }
  try{await fitPreset(s,lens,s.move);}catch(e){status(e.message);}
 });
 bind('shoulderSubject',async id=>{try{await fitPreset(s,'过肩',s.move,id);}catch(e){status(e.message);inspector();}});
 bind('cutNote',v=>edit(()=>s.cut=v));bind('perfNote',v=>edit(()=>s.performance=v));$('quickAI').onclick=()=>oneDialog('revise',idx);$('quickOut').onclick=()=>exportFilm(true);$('toGeneration').onclick=()=>showPage('generation');
 function readLines(){const originalLines=[...(s.dialogue||[])];const raw=$('lineText').value,wait=Math.max(0,Math.min(30,+$('linePause').value||0));let lines=[];
 for(const text of raw.split(/\n/).filter(x=>x.trim())){const parts=text.match(/^([^｜|：:]+)[｜|：:](.+)$/);if(!parts){status('每行请写成：角色｜台词');return null;}const speaker=parts[1].trim(),words=parts[2].trim();
  const j=originalLines.findIndex(l=>l.speaker===speaker&&l.text===words);
  const old=j<0?{}:originalLines.splice(j,1)[0];
  const next={...old,speaker,text:words,pause:wait};lines.push(next);}
 return lines;
 }
 $('draftVoice').onclick=()=>{const lines=readLines();if(!lines)return;edit(()=>{let at=0;for(const l of lines){l.frame??=at;at=l.frame+Math.max(6,Math.round(l.text.length*4));}s.dialogue=lines;},{visual:false,retime:false});};
 $('makeVoice').onclick=()=>{const lines=readLines();if(!lines)return;
 working('合成参考对白',async()=>{const {job}=await api('voice',{shot:{...s,dialogue:lines},roles:referenceCast(),title:p.title,script:p.script});const result=await poll(job,'合成参考对白');snapshot();s.dialogue=result.dialogue;s.frames=result.frames;modified();redraw();await saveTaskEdits(job);
 const pending=s.dialogue.filter(line=>line.voicePending);
 status(pending.length?'已保存台词，'+pending.length+' 句待重新配音。'+pending[0].voicePending:'参考对白已保存。');});};
}
function interactionPanel(s,host){
 const blocks=set().blocks||[],actors=s.actions.map(a=>p.roles.find(r=>r.id===a.actor)).filter(Boolean);
 const events=s.events||[],lighting=['亮红灯','亮绿灯','熄灯'];
 const types=blocks.length?['靠近','取物','放下','滑动','损坏',...lighting]:lighting;
 const options=events.map((e,i)=>opt(String(i),e.kind+' · '+e.target,String(0))).join('')+opt('new','＋ 新互动',events.length?'':'new');
 host.insertAdjacentHTML('beforeend','<details><summary>本镜与布景互动</summary>'+select('互动','eventIndex',options)+
  select('动作','eventType',types.map(t=>opt(t,t,types[0])).join(''))+select('作用对象','eventTarget','')+
  field('发生在镜内 %','eventTime',50,'number','min="0" max="100"')+'<div class="row">'+button('eventSave','应用互动')+button('eventRemove','移除互动')+'</div></details>');
 const targets=name=>{
  const objects=signalEventColor($('eventType').value)?[...blocks,...actors]:blocks;
  $('eventTarget').innerHTML=[...new Set(objects.map(b=>b.name))].map(v=>opt(v,v,name)).join('');
 };
 const update=()=>{const event=events[Number($('eventIndex').value)];$('eventRemove').disabled=!event;
  $('eventType').value=event?.kind||types[0];targets(event?.target);$('eventTime').value=Math.round(100*(event?.at??.5));
 };$('eventIndex').onchange=update;$('eventType').onchange=()=>targets($('eventTarget').value);update();
 $('eventSave').onclick=()=>{const mode=$('eventIndex').value,kind=$('eventType').value,target=$('eventTarget').value,at=Math.max(0,Math.min(1,Number($('eventTime').value)/100||0));
  if(['取物','放下','滑动'].includes(kind)&&(!s.prop||isSignalTransfer(p,s)))return status('先在「道具与交接」中选择手持物。');
  if(!target)return status('请先选择作用对象。');
  edit(()=>{
   s.events??=[];
   if(signalEventColor(kind)){const lamp=[...blocks,...actors].find(b=>b.name===target);if(lamp)lamp.signal=true;}
   const e={target,kind,at};if(mode==='new')s.events.push(e);else s.events[Number(mode)]=e;s.events.sort((a,b)=>a.at-b.at);
  });
 };
 $('eventRemove').onclick=()=>{const i=Number($('eventIndex').value);if(Number.isInteger(i))edit(()=>s.events.splice(i,1));};
}
function pointCamera(s,hit,closer,subjectId=null,partName=null){
 if(!hit)return;
 const opposite=1-key;
 // 捕捉渲染后的实际机位，再解除旧跟拍补偿，保证从主观或车把机位切来时位置准确。
 const active=stage.cameraData(),cam={...clone(s.cameras[key]),fov:active.fov,eye:active.eye.slice(),aim:hit.aim.slice()};
 delete cam.aimTrim;
 if(closer){
  const dir=cam.eye.map((v,i)=>v-hit.surface[i]),len=Math.hypot(...dir)||1;
  const distance=hit.radius*1.15/Math.sin(cam.fov*Math.PI/360);
  const wheel=partName?.split(':').at(-1);
  cam.eye=(wheel&&wheelCloseupEye(stage,subjectId,wheel,hit,cam.fov))||cam.aim.map((v,i)=>v+dir[i]/len*distance);
 }
 // 旧镜头可能是肩载或头盔机位；解除旧绑定前冻结对端的实际画面。
 let other;
 if(s.lookLock||s.viewRig||s.trackingId||s.trackFixture||s.cameraFollow||s.cameraLook){
  stage.at(p,s,opposite,false);
  other={...clone(s.cameras[opposite]),...stage.cameraData(),roll:(stage.currentRoll||0)*180/Math.PI};
  stage.at(p,s,key,false);
  cam.roll=(stage.currentRoll||0)*180/Math.PI;
 }
 edit(()=>{
  if(other){delete other.aimTrim;s.cameras[opposite]=other;}
  if(partName||s.cameraParts){s.cameraParts??=[null,null];s.cameraParts[key]=partName;}
  if(subjectId){s.focus=subjectId;who=subjectId;clearCloseupFocus(s);}clearAimRigs(s);s.cameras[key]=cam;setMode('navigate');},{retime:false});
}
function bindShotSubject(s,panel){
 const watching=subjectValue(s.cameraLook)||s.lookLock||'',following=subjectValue(s.cameraFollow)||s.trackingId||'';
 const subject=$('takeSubject');
 for(const option of subject.options){
  const r=p.roles.find(r=>r.id===option.value);
  if(r&&/^#[a-f0-9]{6}$/i.test(r.color)){option.style.setProperty('--role-dot',r.color);option.dataset.roleColor='';}
 }
 // 等角色模型载入后才提供真实存在的前后轮，换镜离开时丢弃旧请求。
 const take=subject,installWheels=()=>{
  if(!take.isConnected||shot()!==s)return;
  const parts=wheelTargets(stage,s,p),wheels=parts.filter(part=>part.actor===s.focus);
  if(wheels.length){
   const chooser=document.createElement('details');chooser.className='wheelDetails';
   chooser.innerHTML='<summary>车轮特写</summary><div class="reactionCast"></div>';
   for(const part of wheels){
    const btn=document.createElement('button');btn.type='button';btn.dataset.wheelPart=part.name;
    btn.textContent=part.label.split(' · ').at(-1);btn.title='将当前关键帧对准'+btn.textContent;
    btn.onclick=()=>{pause();frame=key?s.frames-1:0;draw();const hit=partHit(stage,part.actor,part.name);if(hit)pointCamera(s,hit,true,part.actor,'part:'+part.actor+':'+part.name);};
    chooser.querySelector('.reactionCast').append(btn);
   }
   panel.append(chooser);
  }
  for(const part of parts){
   const item=new Option(part.label,'part:'+part.actor+':'+part.name);item.dataset.actor=part.actor;item.dataset.part=part.name;
   take.add(item);if(s.cameraParts?.[key]===item.value)take.value=item.value;
   for(const [id,selected] of [['lookSubject',watching],['followSubject',following]])$(id)?.add(new Option(part.label,item.value,false,selected===item.value));
  }
 };
 Promise.resolve().then(()=>stage.ready).then(installWheels).catch(()=>{});
 bind('takeSubject',v=>{
  pause();setMap(false);frame=key?s.frames-1:0;draw();
  const option=take.selectedOptions[0];
  if(option?.dataset.part){const hit=partHit(stage,option.dataset.actor,option.dataset.part);if(hit)pointCamera(s,hit,true,option.dataset.actor,option.value);return;}
  const aim=stage.actorTarget(v);
  if(aim)pointCamera(s,{aim},false,v);
 });
}
function cameraTools(host,s){
 const cam=s.cameras[key],panel=document.createElement('section');panel.className='quickSection lensTools';
 const targets=selected=>opt('','无',selected)+s.actions.map(a=>opt(a.actor,p.roles.find(r=>r.id===a.actor)?.name||a.actor,selected)).join('');
 const watching=subjectValue(s.cameraLook)||s.lookLock||'',following=subjectValue(s.cameraFollow)||s.trackingId||'';
 panel.innerHTML=
  '<div class="turnControl">'+rangeField((key?'尾帧':'首帧')+'倾斜 °','rollKey',cam.roll??0,-180,180,1,true)+button('rollZero','回正')+'</div>'+
  select('看着谁 · 整镜','lookSubject',targets(watching))+select('跟谁走 · 整镜','followSubject',targets(following))+
  '<div class="lensButtons">'+button('lockTarget',watching?'解除注视':'锁定注视')+button('seeEnds','起落幅')+'</div>';
 host.querySelector('#lensOptions').append(panel);
 for(const [id,title] of [['orbit','拖动摄影机，滚轮向前后移动'],['aimHere','在预览里点主体，保持机位原地转向'],['pickDetail','点选道具或轮胎，移近拍特写']]){
  const b=$(id);b.title=title;b.setAttribute('aria-pressed',String(mode===({orbit:'orbit',aimHere:'aim',pickDetail:'detail'})[id]));
 }
 bindShotSubject(s,panel);
 for(const b of host.querySelectorAll('[data-mm]'))b.onclick=()=>edit(()=>{cam.fov=verticalFov(+b.dataset.mm);},{retime:false});
 $('aimHere').onclick=() => {pause();setMap(false);frame=key?s.frames-1:0;draw();setMode(mode==='aim'?'navigate':'aim');};
 $('pickDetail').onclick=()=>{pause();setMap(false);frame=key?s.frames-1:0;draw();setMode(mode==='detail'?'navigate':'detail');};
 function setTracking(kind,value){
  edit(()=>{
   const follow=kind==='cameraFollow';
   const binding=targetTrack(stage,p,s,value,follow);
   if(value&&!binding)throw Error('没有找到本镜的跟踪目标');
   if(follow){
    delete s.trackingId;delete s.trackFixture;
    if(binding){
     const [start,end]=binding.points;
     s.cameras[1].eye=s.cameras[0].eye.map((x,i)=>x+end[i]-start[i]);
     if(!s.cameraLook&&!s.lookLock)s.cameras[1].aim=s.cameras[0].aim.map((x,i)=>x+end[i]-start[i]);
    }else if(s.cameraFollow)s.cameras[1].eye=[...s.cameras[0].eye];
   }else{
    delete s.lookLock;
    if(binding)for(let i=0;i<2;i++){s.cameras[i].aim=[...binding.points[i]];delete s.cameras[i].aimTrim;}
   }
   if(binding)s[kind]=binding;else delete s[kind];
  },{retime:false});
 }
 bind('lookSubject',v=>setTracking('cameraLook',v));
 bind('followSubject',v=>setTracking('cameraFollow',v));
 bindRangeField('rollKey',cam,'roll',()=>{frame=key?s.frames-1:0;});
 $('rollZero').title='将当前关键帧的横滚归零';
 $('rollZero').onclick=()=>edit(()=>{cam.roll=0;frame=key?s.frames-1:0;},{retime:false});
 $('lockTarget').onclick=()=>setTracking('cameraLook',watching?'':$('takeSubject').value);
 $('seeEnds').onclick=async()=>{const off=new Stage(document.createElement('div'),{offscreen:true});
  try{off.resize(384,216);off.prepare(p,s);await off.ready;const imgs=[0,1].map(t=>{off.at(p,s,t);return off.r.domElement.toDataURL('image/jpeg',.85);});
  dialog('起幅与落幅','<div class="endFrames">'+imgs.map((src,i)=>'<figure><img alt="" width="384" height="216" src="'+src+'"><figcaption>'+(i?'落幅':'起幅')+'</figcaption></figure>').join('')+'</div>');}finally{off.dispose();}};
 {
  const diff=cam.aim.map((v,i)=>v-cam.eye[i]),yaw=Math.atan2(diff[0],diff[2])*180/Math.PI,pitch=Math.atan2(diff[1],Math.hypot(diff[0],diff[2]))*180/Math.PI;
  panel.insertAdjacentHTML('beforeend','<details><summary>机位精调</summary>'+['X','Y','Z'].map((label,i)=>field(['机位左右 X · m','机位高度 Y · m','机位前后 Z · m'][i],'eye'+label,+cam.eye[i].toFixed(2),'number','step=".1"')).join('')+button('fitShape','按角色轮廓取景')+field('水平偏转 °','eyeYaw',+yaw.toFixed(1),'number','step="1"')+field('俯仰 °','eyePitch',+pitch.toFixed(1),'number','step="1"')+'</details>');
  for(const [i,label] of ['X','Y','Z'].entries())bind('eye'+label,v=>{if(v!==''&&Number.isFinite(+v))edit(()=>{cam.eye[i]=i===1?Math.max(.05,+v):+v;},{retime:false});});
  const fit=$('fitShape');fit.disabled=!stage.cast[s.focus]?.silhouette;
  fit.onclick=()=>edit(()=>{frame=key?s.frames-1:0;stage.at(p,s,key,false);const fitted=stage.silhouetteCamera(s.focus,cam);if(fitted)s.cameras[key]=fitted;},{retime:false});
  for(const [id,isYaw] of [['eyeYaw',true],['eyePitch',false]])bind(id,v=>edit(()=>{delete s.lookLock;cam.aim=aimFromAngles(cam.eye,cam.aim,isYaw?+v:yaw,isYaw?pitch:Math.max(-89,Math.min(89,+v)));},{retime:false}));
 }
}
function reactionDialog(s){
 pause();const cut=frame;
 if(cut<1||cut>=s.frames){status('请先在进度条或时间尺上选中本镜内部的一帧');return;}
 const choices=s.actions.map(a=>{const i=p.roles.findIndex(r=>r.id===a.actor);return [a.actor,(i+1)+' · '+p.roles[i].name];});
 const other=choices.find(([id])=>id!==s.focus)?.[0];
 const pills=choices.length<=8?'<div class="reactionCast" role="group" aria-label="点选反应角色">'+choices.map(([id,name])=>{const tint=p.roles.find(r=>r.id===id).color;return '<button type="button" data-reaction-actor="'+esc(id)+'" aria-pressed="'+(id===other)+'"><i style="background:'+(/^#[a-f0-9]{6}$/i.test(tint)?tint:'#9eaaa4')+'"></i>'+esc(name)+'</button>';}).join('')+'</div>':'';
 dialog('切到谁的反应？',pills+(pills?'<label hidden><select id="reactionListener">'+choices.map(([id,n])=>opt(id,n,other)).join('')+'</select></label>':select('听者','reactionListener',choices.map(([id,n])=>opt(id,n,other)).join('')))+'<p class="hint">剪点 '+clock(before(idx)+cut)+' · 声音连续</p>'+button('applyReaction','在此帧切镜'));
 const castButtons=[...$('dlgBody').querySelectorAll('[data-reaction-actor]')];
 for(const b of castButtons)b.onclick=()=>{$('reactionListener').value=b.dataset.reactionActor;for(const v of castButtons)v.setAttribute('aria-pressed',String(v===b));};
 $('applyReaction').onclick=async()=>{
  const speakerIndex=idx,listener=$('reactionListener').value;const apply=$('applyReaction');apply.disabled=true;
  try{const [first,second]=splitReaction(p,speakerIndex,cut,listener);
   // 原机位也在同一帧截断，保留前半段的源时间窗口，避免把整条旧运镜压缩到半镜里。
   const old=p.cameraBaselines[s.id],original=comparisonShot(p,s,old);
   const firstOriginal=splitReaction(original.project,speakerIndex,cut,listener)[0];
   const baselineProject={shots:[firstOriginal]};rememberCameras(baselineProject,old.origin);
   second.cameras=await api('reframe',{shot:second,roles:p.roles});
   if(stage.cast[listener]?.silhouette)for(const j of [0,1]){
    stage.at(p,s,j?1:cut/Math.max(1,s.frames-1),false);
    second.cameras[j]=stage.silhouetteCamera(listener,second.cameras[j])||second.cameras[j];
   }
   second.lookLock=listener;
   if(shot()!==s||!$('dialog').open)return;
   closeDialog();edit(()=>{p.cameraBaselines[first.id]=baselineProject.cameraBaselines[first.id];p.shots.splice(speakerIndex,1,first,second);selectAfterEdit(speakerIndex+1);},{retime:false});
   revealClip();status('已切到'+p.roles.find(r=>r.id===listener).name+'的反应，原对白继续播放');
  }catch(e){apply.disabled=false;status(e.message);}
 };
}
function transferEditor(s){
 const prop=s.prop,signal=isSignalTransfer(p,s),mode=prop?.transferMode||'auto';
 const type=select('交接类型','propTransferMode',opt('auto','根据剧本',mode)+opt('physical','实物交接',mode)+opt('signal','无线／灯光信号',mode));
 const shape=signal?'':select('道具示意','propShape',['无','环形','盒子','信封','光点','信号旗'].map(v=>opt(v,v,prop?(prop.shape||'环形'):'无')).join(''));
 if(!prop)return type+shape;
 const whoSelect=['fromActor','toActor'].map((key,i)=>select((signal?['发讯方','收讯方']:['起始持有人','结束持有人'])[i],key,s.actions.map(act=>opt(act.actor,p.roles.find(r=>r.id===act.actor)?.name,prop[key])).join(''))).join('');
 const flag=!signal&&prop.shape==='信号旗'?select('旗的动作','flagMotion',['举稳','举旗','落旗','收稳'].map(v=>opt(v,v,prop.flagMotion||'举稳')).join('')):'';
 const at=field(signal?'发讯时刻 %':prop.shape==='信号旗'?'旗动时刻 %':'交接时刻 %','propAt',Math.round((prop.at??.5)*100),'number',signal?'min="0" max="100"':'min="15" max="85"');
 const delay=signal?field('收讯确认 · 帧','signalDelay',prop.signalDelayFrames??2,'number','min="0" max="240" step="1"'):'';
 return type+shape+field(signal?'信号名':'道具名','propName',prop.name||'钥匙')+flag+whoSelect+at+delay+(signal?button('removeSignal','移除信号'):'');
}
function inspector(){
 compareId=null;legend();
 const s=shot(),host=$('inspector');
 const context=s.id+'|'+tab,same=host.dataset.context===context;
 const expanded=same?[...host.querySelectorAll('details[open]')].map(d=>d.querySelector(':scope > summary')?.textContent):[];
 const oldScroll=same?host.scrollTop:0;
 host.dataset.context=context;
 document.querySelectorAll('[data-tab]').forEach(b=>{const active=tab===b.dataset.tab;b.classList.toggle('on',active);b.setAttribute('aria-pressed',String(active));});
 if(tab==='quick'){compositionPanel(s,host);}
 else if(tab==='speed'){
  renderSpeedInspector(host,{project:p,shot:s,frame,actorId:who,onActor:id=>{who=id;inspector();draw();},edit});
 }else if(tab==='shot'){
  const cam=s.cameras[key];
  const names=s.actions.map(a=>opt(a.actor,p.roles.find(r=>r.id===a.actor)?.name||a.actor,s.focus)).join('');
  const pov=s.viewRig?.eyes?s.viewRig.actor:'',owners=povOwners(p,s);
  const rigOwner=pov&&p.roles.find(r=>r.id===pov);
  if(rigOwner&&!owners.some(r=>r.id===pov))owners.push(rigOwner);
  const povTarget=select('POV · 谁的眼睛','povSubject',opt('','常规机位',pov)+owners.map(r=>opt(r.id,r.name,pov)).join(''));
  host.innerHTML='<h3>摄影机</h3>'+select('拍谁','takeSubject',names)+
   '<div class="sectionLine"><h4>关键帧</h4><div class="keyPair">'+button('startKey','起点')+button('endKey','终点')+'</div></div>'+
   '<div class="cameraActions">'+button('orbit','拖机位')+button('aimHere','对准主体')+button('pickDetail','部件特写')+'</div>'+
   field('焦距 · mm','focal',focalLength(cam.fov).toFixed(1),'number','min="8.5" max="115.7" step="0.1"')+
   '<div class="lensPresets">'+[24,35,50,85].map(mm=>'<button data-mm="'+mm+'" title="'+mm+' 毫米">'+mm+'</button>').join('')+'<small>mm</small></div>'+
   '<section class="quickSection"><div class="sectionLine"><h4>拍法</h4><small>整镜</small></div><div class="preset">'+cameraKits.map(([id,label])=>'<button data-camera-kit="'+id+'" title="整镜应用'+label+'">'+label+'</button>').join('')+'</div>'+povTarget+'</section>'+
   '<details><summary>路线与稳定方式</summary>'+cameraRoute(s)+select('稳定方式','support',['平稳','轻手持','追拍手持'].map(v=>opt(v,v,s.support||'平稳')).join(''))+
   select('镜头运动','camMove',['固定','推近','拉远','横移','绕拍'].map(v=>opt(v,v,s.move)).join(''))+button('reframe','重设整镜机位')+'</details>'+
   '<details id="lensOptions"><summary>倾斜、注视与跟随</summary></details>';
  bind('focal',v=>edit(()=>cam.fov=Math.max(10,Math.min(100,verticalFov(Math.max(8.5,+v||35)))),{retime:false}));
  $('povSubject').disabled=!owners.length;
  $('povSubject').title=owners.length?'选择本镜的第一人称视点角色':'本镜没有可作为第一人称的角色';
  bind('povSubject',id=>edit(()=>{
   if(id)applyPOVCamera(stage,p,s,id);else removePOVCamera(stage,p,s);
  },{retime:false}));
  bind('support',v=>edit(()=>s.support=v,{retime:false}));
  for(const b of host.querySelectorAll('[data-camera-kit]'))b.onclick=()=>edit(()=>applyCameraKit(stage,p,s,b.dataset.cameraKit,$('takeSubject').value),{retime:false});
  $('reframe').onclick=async()=>{try{await fitPreset(s,s.lens,$('camMove').value);}catch(e){status(e.message);}};
  bindCameraRoute(s);cameraTools(host,s);cameraRestoreControls(s,host);
  $('orbit').onclick=()=>{pause();setMap(false);frame=key?s.frames-1:0;draw();setMode(mode==='orbit'?'navigate':'orbit');inspector();};
 }else if(tab==='actor'){
   const a=actor();who=a.actor;const e=key?'end':'start',travel=motion(p,s,a);
   const role=p.roles.find(r=>r.id===a.actor),vehicle=['赛车','汽车'].includes(role.profile);
   const freePath=!a.teleport&&!a.rideOn&&!(a.takeKeys?.length>1);
   const bendPanel=freePath?'<details'+(a.via?' open':'')+'><summary>米制路线</summary>'+
    (vehicle?select('车头方向','vehicleDirection',opt('auto','按动作与路线',a.directionMode||'auto')+opt('forward','沿路向前',a.directionMode)+opt('reverse','沿路倒车',a.directionMode)+opt('manual','手动朝向／漂移',a.directionMode)):'')+
    select('路线弯点','viaMode',opt('straight','直线',a.via?'curve':'straight')+opt('curve','曲线控制点',a.via?'curve':'straight'))+
    (a.via?'<div class="duo">'+field('弯点左右 X · 米','viaX',+a.via[0].toFixed(3),'number','step=".1"')+
     field('弯点前后 Z · 米','viaZ',+a.via[1].toFixed(3),'number','step=".1"')+'</div><div class="row">'+
     button('viaPrevious','顺接前镜方向')+button('viaNext','顺接后镜方向')+'</div>':'')+'</details>':'';
   host.innerHTML='<h3>本镜人物调度</h3>'+select('编辑人物','who',s.actions.map(a=>opt(a.actor,p.roles.find(r=>r.id===a.actor).name,who)).join(''))+'<div class="row">'+button('startKey','起点')+button('endKey','终点')+button('dragActor','拖人物')+'</div>'+select('动作','action',['停留','走','跑','转身','伸手','低身','指向','坐着','跳越'].map(v=>opt(v,({'走':'移动','跑':'快速移动','伸手':'伸向道具','指向':'指向 / 举物','低身':'身体俯倾'})[v]||v,a.action)).join(''))+'<div class="trip">'+['左右 X','前后 Z','身体朝向 °'].map((n,i)=>field(n,'coord'+i,+a[e][i].toFixed(2),'number','step="'+(i===2?5:.1)+'"')).join('')+'</div>'+bendPanel+'<details><summary>反应、跳跃与变身</summary>'+field('反应前停顿 · 秒','reactionDelay',a.reactionDelay||0,'number','min="0" max="5" step=".1"')+field('转身用时 · 秒','turnSeconds',a.turnSeconds??.65,'number','min=".15" max="6" step=".05"')+field('此关键帧的体型倍率','scaleKey',(a.scaleKeys||[1,1])[key],'number','min=".01" max="200" step=".1"')+field('跳高 · 米','jumpHeight',a.jumpHeight||0,'number','step=".1" min="0" max="10"')+field('此端台面高度 · 米','groundLevel',(a.groundLevels||[0,0])[key],'number','step=".1" min="0"')+'</details>'+'<div class="duo">'+[['look','转头 °'],['lookUp','抬头 °'],['lean','前倾 °'],['bank','侧倾 °']].map(([k,n])=>field(n,k,poseKeys(a,k)[key],'number','step="5"')).join('')+'</div><p class="hint">角度相对身体。选择起点、终点可分别设置。深色面片指向视线方向。</p>'+'<p class="hint" id="travelStats">'+(a.teleport?'瞬移 · 两点相距 '+travel.gap.toFixed(2)+' 米':esc(travel.label)+' · 路线 '+travel.distance.toFixed(2)+' 米 · 移动 '+travel.time.toFixed(2)+' 秒 · 峰值 '+travel.peak.toFixed(2)+' 米/秒')+'</p>'+select('画面主体','focus',s.actions.map(v=>opt(v.actor,p.roles.find(r=>r.id===v.actor).name,s.focus)).join(''))+'<details><summary>道具与交接</summary>'+transferEditor(s)+'</details>'+'<p class="hint">局部站位以米为单位。全局悬浮角色在走、跑或停留时都会保持离地。</p><div class="row">'+button('align','对齐前镜落点')+button('addActor','添加在场角色')+button('removeActor','从本镜移出')+'</div>';
   const editor=document.createElement('section');host.prepend(editor);poseEditor(editor,a);
   for(const [k,lo,hi] of [['reactionDelay',0,5],['turnSeconds',.15,6],['jumpHeight',0,10]])bind(k,v=>edit(()=>a[k]=Math.max(lo,Math.min(hi,+v||0))));
   bind('scaleKey',v=>edit(()=>{a.scaleKeys??=[1,1];a.scaleKeys[key]=Math.max(.01,Math.min(200,+v||1));}));bind('groundLevel',v=>edit(()=>{a.groundLevels??=[0,0];a.groundLevels[key]=Math.max(0,Math.min(50,+v||0));}));
   for(const [k,limit] of [['look',180],['lookUp',85],['lean',60],['bank',60]])bind(k,v=>edit(()=>{if(k==='lean'&&a.directedPerformance)a.manualLean=true;if(['look','lookUp'].includes(k)){if(a.directedPerformance)a.manualAttention=true;if(a.takeKeys)a.editTakeGaze=true;}a[k]=poseKeys(a,k).slice();a[k][key]=Math.max(-limit,Math.min(limit,Number(v)||0));frame=key?s.frames-1:0;}));
   bind('viaMode',v=>edit(()=>{
    if(v==='straight')delete a.via;
    else a.via=[(a.start[0]+a.end[0])/2-(a.end[1]-a.start[1])*.12,(a.start[1]+a.end[1])/2+(a.end[0]-a.start[0])*.12];
   }));
   for(const [i,id] of ['viaX','viaZ'].entries())bind(id,v=>{if(v.trim()!==''&&Number.isFinite(+v))edit(()=>a.via[i]=+v);});
   for(const [id,offset] of [['viaPrevious',-1],['viaNext',1]]){
    if(!$(id))continue;
    $(id).onclick=()=>{
     const other=p.shots[idx+offset],b=other?.actions.find(v=>v.actor===a.actor);
     if(!b||other.scene!==s.scene||b.teleport||b.rideOn||b.takeKeys?.length>1)return status('相邻镜头缺少可衔接的同场米制路线。');
     const here=offset<0?a.start:a.end,there=offset<0?b.end:b.start;
     if(Math.hypot(here[0]-there[0],here[1]-there[1])>.12)return status('请先对齐两镜在剪点的角色位置。');
     const handle=b.via||(offset<0?b.start:b.end),dx=here[0]-handle[0],dz=here[1]-handle[1],length=Math.hypot(dx,dz);
     if(length<.001)return status('相邻镜头在剪点没有有效运动方向。');
     const size=Math.max(.01,Math.hypot(a.end[0]-a.start[0],a.end[1]-a.start[1])/2);
     edit(()=>a.via=[here[0]+size*dx/length,here[1]+size*dz/length]);
    };
   }
   bind('who',v=>{who=v;inspector();});bind('action',v=>edit(()=>a.action=v));bind('focus',v=>edit(()=>s.focus=v));
   bind('propTransferMode',v=>edit(()=>{
    if(!s.prop&&v==='auto')return;
    s.prop??={name:v==='signal'?'信号':'道具',shape:v==='signal'?'光点':'环形',fromActor:a.actor,toActor:s.actions.find(v=>v.actor!==a.actor)?.actor||a.actor,at:.5};
    if(v==='auto')delete s.prop.transferMode;else s.prop.transferMode=v;
   }));
   bind('signalDelay',v=>edit(()=>{s.prop.signalDelayFrames=Math.max(0,Math.min(240,Math.round(+v)||0));},{retime:false}));
   if($('removeSignal'))$('removeSignal').onclick=()=>edit(()=>{s.prop=null;});
   bind('flagMotion',v=>edit(()=>{s.prop.flagMotion=v;},{retime:false}));bind('propShape',v=>edit(()=>{s.prop=v==='无'?null:{...(s.prop||{fromActor:a.actor,toActor:a.actor,at:.5,name:'道具'}),shape:v};}));bind('propName',v=>edit(()=>{s.prop.name=v.trim()||'道具';delete s.prop.id;}));for(const k of ['fromActor','toActor'])bind(k,v=>edit(()=>{s.prop[k]=v;s.prop.offscreen=false;}));bind('propAt',v=>edit(()=>{const signal=isSignalTransfer(p,s);s.prop.at=Math.min(signal?1:.85,Math.max(signal?0:.15,+v/100));}));
   bind('vehicleDirection',v=>edit(()=>{if(v==='auto')delete a.directionMode;else a.directionMode=v;}));
   [0,1,2].forEach(i=>bind('coord'+i,v=>edit(()=>{a[e][i]=Number(v)||0;if(i===2){if(vehicle)a.directionMode='manual';else if(a.directedPerformance)a.manualBodyFacing=true;}frame=key?s.frames-1:0;})));
   $('dragActor').onclick=()=>{pause();setMap(false);frame=key?s.frames-1:0;setMode(mode==='actor'?'navigate':'actor');draw();inspector();};
   $('dragActor').setAttribute('aria-pressed',String(mode==='actor'));$('dragActor').classList.toggle('on',mode==='actor');
   $('align').onclick=()=>{const prev=p.shots[idx-1],v=prev?.actions.find(v=>v.actor===a.actor);if(!v||s.scene!==prev.scene)return status('上一镜没有同场的这个角色。');edit(()=>a.start=v.end.slice());};
   $('removeActor').onclick=()=>{
    const id=a.actor,subject=[s.cameraLook?.actor,s.cameraFollow?.actor,s.lookLock,s.trackingId,s.viewRig?.actor,s.viewRig?.gazeActor];
    const partUses=s.cameraParts?.some(name=>name?.startsWith('part:'+id+':'));
    const cameraTakes=s.takeWindows?.camera?.source;
    if(cameraTakes)subject.push(cameraTakes.cameraLook?.actor,cameraTakes.cameraFollow?.actor,cameraTakes.trackingId,cameraTakes.lookLock,cameraTakes.viewRig?.actor,cameraTakes.viewRig?.gazeActor);
    let reason='';
    if(s.focus===id||s.actions.length===1)reason='当前画面主体，请先改选其他主体。';
    else if([s.prop?.fromActor,s.prop?.toActor].includes(id))reason='正在持有或交接道具，请先改持有人。';
    else if(s.actions.some(v=>v.rideOn?.actor===id))reason='仍有骑手绑定该载具，请先调整骑乘关系。';
    else if(subject.includes(id)||partUses)reason='机位仍在注视或跟随该角色，请先解除机位绑定。';
    else if(s.requiredOnScreen?.includes(id))reason='导演单要求该角色在画内。';
    else if([s.fieldCue?.vehicle,s.fieldCue?.person,s.fieldCue?.assist,s.lightExit?.actor].includes(id)||(s.coastCue&&['bike','tai'].includes(id))||(s.events||[]).some(ev=>[ev.actor,ev.fromActor,ev.toActor,ev.target].some(q=>q===id||q===role.name)))reason='场面动作仍引用该角色，请先调整相关动作。';
    if(reason)return status('暂不能移出：'+reason);
    dialog('从本镜移出「'+role.name+'」？','<p>仅移出当前镜头。角色设定及其他镜头保留。'+((s.dialogue||[]).some(l=>l.speaker===role.name)?'本镜对白仍会播放。':'')+'</p>'+button('confirmRemoveActor','移出本镜'));
    $('confirmRemoveActor').onclick=()=>{closeDialog();edit(()=>{
     s.actions=s.actions.filter(v=>v.actor!==id);s.absentActors=[...new Set([...(s.absentActors||[]),id])];who=s.focus;
    });};
   };
   $('addActor').onclick=()=>{const choices=p.roles.filter(r=>!s.actions.some(a=>a.actor===r.id));if(!choices.length)return status('全部角色都已在本镜。');dialog('添加在场角色',select('选择角色','addWho',choices.map(r=>opt(r.id,r.name,'')).join(''))+button('applyAdd','添加'));$('applyAdd').onclick=()=>{const id=$('addWho').value;closeDialog();edit(()=>{const prev=p.shots[idx-1]?.actions.find(a=>a.actor===id),pos=prev?.end.slice()||[0,0,0];s.actions.push({actor:id,start:pos,end:pos.slice(),action:'停留',speed:1});if(s.absentActors)s.absentActors=s.absentActors.filter(other=>other!==id);who=id;});};};
 }else if(tab==='roles'){
   if(objectGroup!=='role'){globalSizes(host);return;}
   const r=role();host.innerHTML=globalHeader()+select('角色','globalRole',p.roles.map(v=>opt(v.id,v.name,r.id)).join(''))+(r.model?'':select('白模外形','roleSilhouette',Object.entries({default:'默认',...silhouetteNames}).map(([v,label])=>opt(v,label,r.silhouette||'default')).join('')))+'<details><summary>角色参考音</summary>'+select('配音音色','roleReferenceVoice',Object.entries(referenceVoices).map(([v,n])=>opt(v,n,r.referenceVoice||'auto')).join(''))+button('replaceRoleReference','替换本片该角色参考音')+'</details>'+select('物理类型','profile',Object.keys(catalog.profiles).map(v=>opt(v,v,r.profile||'人')).join(''))+'<div class="duo">'+field('身高（米）','height',r.height,'number','step=".05" min=".025" max="30"')+colorField('识别色','color','roleHex',r.color)+'</div>'+'<div class="duo">'+field('身体宽度倍率','widthScale',r.widthScale??1,'number','step=".1" min=".2" max="5"')+field('身体厚度倍率','depthScale',r.depthScale??1,'number','step=".1" min=".2" max="5"')+'</div>'+select('移动方式','mobility',opt('ground','贴地',r.float?'air':'ground')+opt('air','始终悬浮',r.float?'air':'ground'))+field('悬浮高度（米）','lift',r.lift,'number','step=".05" min=".1" max="3"')+'<details><summary>物理速度 · 米制</summary>'+[['walkMps','移动速度 m/s',catalog.profiles[r.profile||'人'].walk],['runMps','快速移动 m/s',catalog.profiles[r.profile||'人'].run],['floatMps','悬浮速度 m/s',1.8],['accel','加减速度 m/s²',r.float?2.2:catalog.profiles[r.profile||'人'].acc]].map(([k,n,v])=>field(n,k,r[k]??v,'number','step=".1" min=".05" max="'+(k==='accel'?30:catalog.profiles[r.profile||'人'].cap)+'"')).join('')+'</details>'+field('角色设定（供 AI 拆镜和改镜）','rule',r.rule)+'<p class="hint">身高、颜色和悬浮设定立即作用于全片。文字设定会随下一次 AI 改镜提交。</p>'+button('applyRule','把文字设定应用到全片')+' '+button('addRole','＋ 新角色');
   for(const k of ['walkMps','runMps','floatMps','accel'])bind(k,v=>edit(()=>r[k]=Math.max(.05,Math.min(k==='accel'?30:(catalog.profiles[r.profile||'人']?.cap||30),Number(v)||1))));
   bind('roleReferenceVoice',v=>edit(()=>r.referenceVoice=v,{visual:false,retime:false}));
   $('replaceRoleReference').onclick=()=>refitRoleVoice(r);
   bind('roleSilhouette',v=>edit(()=>{if(v==='default')delete r.silhouette;else r.silhouette=v;},{retime:false}));
   bind('profile',v=>edit(()=>{r.profile=v;if(['汽车','赛车'].includes(v))r.height=1.46;}));
   wireGroup();for(const k of ['widthScale','depthScale'])bind(k,v=>edit(()=>r[k]=Math.max(.2,Math.min(5,+v||1))));
   bind('globalRole',v=>{who=v;inspector();});for(const k of ['height','lift'])bind(k,v=>edit(()=>r[k]=Math.max(k==='height'?.025:.1,Math.min(k==='height'?30:3,+v||1))));bind('color',v=>edit(()=>r.color=v));bindHex('roleHex',r,()=>r.color);bind('mobility',v=>edit(()=>r.float=v==='air'));bind('rule',v=>edit(()=>r.rule=v));
   $('applyRule').onclick=()=>{const rule=r.rule.trim();if(!rule)return status('先写下这个角色的设定。');working('应用全片角色设定',async()=>{
    const {job}=await api('global',{project:{roles:p.roles,shots:p.shots},role:r.id,rule});const result=await poll(job,'正在核对角色出场镜头');
    snapshot();Object.assign(r,{height:result.height,float:result.floating,lift:result.lift});for(const u of result.updates){const a=p.shots.find(s=>s.id===u.id).actions.find(a=>a.actor===r.id);a.action=u.action;a.speed=u.speed;a.start[2]=u.startYaw;a.end[2]=u.endYaw;}
    r.ruleNotes=result.notes;modified();redraw();await saveTaskEdits(job);status('已更新 '+result.updates.length+' 个出场镜头。'+result.notes);});};
   $('addRole').onclick=()=>{dialog('新建全局角色',field('角色名','newName','')+button('addNew','创建'));$('addNew').onclick=()=>{const name=$('newName').value.trim();if(!name||p.roles.some(r=>r.name===name))return status('请输入不重复的角色名。');closeDialog();edit(()=>{who=crypto.randomUUID();p.roles.push({id:who,name,height:1.68,float:false,lift:.5,color:Object.values(catalog.colors).find(c=>!p.roles.some(r=>r.color===c))||('#'+Math.floor(Math.random()*0xffffff).toString(16).padStart(6,'0')),rule:''});});};};
 }else if(tab==='set'){
   const scene=set(),assets=scene.assets||[];if(!assets.some(a=>a.id===selectedAsset))selectedAsset=assets[0]?.id;
   const a=assets.find(a=>a.id===selectedAsset);
   const blocks=sceneBlocks(scene,s),block=blocks.find(v=>v.id===blockId)||blocks[0];
   blockId=block?.id??null;
   if(mapFocus&&!blocks.some(b=>b.id===mapFocus.id))mapFocus=null;
   const local=s.closeupProps?.includes(block);
   const actors=s.actions.flatMap(action=>[action.start,action.end]);
   const position=(v,prefix)=>['x','y','z'].map((k,i)=>{
    const coords=[...assets,...blocks].map(item=>item[k]);
    if(k!=='y')coords.push(...actors.map(point=>point[k==='x'?0:1]));
    return positionField(['左右','高度','前后'][i],prefix+k,v[k],coords,prefix==='block-'&&local);
   }).join('');
   host.innerHTML='<h3>'+esc(scene.name)+'</h3>'+select('镜头所在场次','changeScene',p.sets.map(v=>opt(v.id,v.name,scene.id)).join(''))+button('newScene','＋ 新场次')+select('本场简模','kind',['gallery','court','empty'].map((v,i)=>opt(v,['拱廊','露台','空场地'][i],scene.kind)).join(''))+scenePropControls()+
    (a?'<details><summary>导入的场景资产</summary>'+select('本场资产','assetChoice',assets.map(v=>opt(v.id,v.name,a.id)).join(''))+position(a,'')+'<div class="duo">'+field('缩放','scale',a.scale,'number','step=".1"')+field('旋转 °','yaw',a.yaw,'number','step=".1"')+'</div>'+button('removeAsset','移除此资产')+'</details>':'');
   host.insertAdjacentHTML('beforeend',block?'<div class="sep"></div><div class="scenePropSelection">'+select('已放置道具','blockChoice',blocks.map(v=>opt(v.id,v.name+(s.closeupProps?.includes(v)?' · 本镜':' · 本场'),block.id)).join(''))+button('locateBlock','定位')+'</div>'+
    (Object.hasOwn(closeupPresets,block.kind)?button('frameCloseup','拍特写'):'')+(block.whitebox?button('saveWhitebox','保存为项目预设'):'')+position(block,'block-')+field('名称','blockName',block.name,'text','maxlength="60"')+colorField('布景颜色','blockTint','blockHex',block.color||'#98a59d')+
    (local?'':'<details><summary>跨场共用尺寸</summary>'+field('同一物件填写同一名称','sharedSize',block.sharedSize||'')+'</details>')+
    '<div class="trip">'+[['w','宽（米）'],['h','高（米）'],['d','厚（米）'],['yaw','旋转 °'],['scale',local?'本镜倍率':'全场倍率']].map(([k,n])=>field(n,'block-'+k,block[k],'number','step="'+(local?'.01':'.1')+'"')).join('')+'</div>'+button('removeBlock','移除此块'):'');
   wireScenePropCreation(scene,s);
   if(block){
    const locate=$('locateBlock');
    const locating=()=>mapOn&&mapFocus?.id===block.id;
    locate.textContent=locating()?'返回取景':'定位';
    locate.onclick=()=>{if(locating()){setMap(false);inspector();draw();}else locateSceneProp(scene,block);};
    if(block.whitebox)$('saveWhitebox').onclick=()=>saveScenePropPreset(block);
    if(!local){
     const keys=s.fixtureKeys?.[block.id]||[],pose=fixturePose(keys.length?keys:inheritedFixture(p,s,block.id),frame/Math.max(1,s.frames-1));
     const f=document.createElement('details');f.innerHTML='<summary>本镜布景位移</summary>'+field('镜内帧（从 0 起）','fixtureFrame',frame,'number','min="0" max="'+(s.frames-1)+'"')+
       '<div class="trip">'+['左右 X','高度 Y','前后 Z'].map((label,i)=>field(label+' · 米','fixtureAxis'+i,+pose[i+1].toFixed(3),'number','step=".05"')).join('')+'</div>'+
       '<label><input type="checkbox" id="fixtureCarry">后镜沿用落点</label>'+button('fixtureKeyWrite','记录位置')+
       (keys.length?'<p class="hint">'+keys.map(k=>Math.round(k[0]*(s.frames-1))+' 帧').join('　')+'</p>':'');
     $('blockName').closest('label').after(f);
     $('fixtureCarry').checked=keys.length?!!s.fixtureCarry?.includes(block.id):true;
     $('fixtureFrame').onchange=()=>{pause();frame=Math.min(s.frames-1,Math.max(0,Math.round(+$('fixtureFrame').value||0)));$('fixtureFrame').value=frame;draw();
       const pos=fixturePose(keys.length?keys:inheritedFixture(p,s,block.id),frame/Math.max(1,s.frames-1));for(let i=0;i<3;i++)$('fixtureAxis'+i).value=+pos[i+1].toFixed(3);
     };
     $('fixtureKeyWrite').onclick=()=>{const n=Math.min(s.frames-1,Math.max(0,Math.round(+$('fixtureFrame').value||0))),xyz=[0,1,2].map(i=>Number($('fixtureAxis'+i).value)),carry=$('fixtureCarry').checked;
       if(!xyz.every(Number.isFinite))return status('请输入有效的米制位移。');
       edit(()=>{frame=n;setFixtureKey(p,s,block.id,n,xyz,carry);},{retime:false});$('fixtureFrame')?.closest('details')?.setAttribute('open','');status('已记录 '+block.name+' 在第 '+n+' 帧的位置。');
     };
     }
     if($('frameCloseup'))$('frameCloseup').onclick=()=>edit(()=>{
      setMap(false);setMode('navigate');stage.at(p,s,key,false);
      const camera=frameCloseup(stage,block);
      clearAimRigs(s);delete s.cameraParts;delete s.cameraBend;delete s.requiredOnScreen;
      if(s.takeWindows)delete s.takeWindows.camera;
      Object.assign(s,{cameras:[camera,clone(camera)],move:'固定',cameraPath:'直线',lens:'细节',scale:'特写',fixtureFocus:block.id,viewSubject:block.name});
     },{retime:false});
     bind('blockChoice',v=>{blockId=v;inspector();if(mapOn&&mapFocus)locateSceneProp(scene,blocks.find(b=>b.id===v));else if(mapOn)drawMap?.();});bind('blockTint',v=>edit(()=>{block.color=v;},{retime:false}));bindHex('blockHex',block,()=>block.color||'#98a59d');
     bind('blockName',v=>edit(()=>{
      const name=v.trim()||block.kind;
      if(blocks.some(item=>item!==block&&item.name===name))throw Error('当前镜头已经有同名道具。');
      if(!local){renameFixture(scene,block,name);return;}
      if(s.fixtureFocus===block.id)s.viewSubject=name;
      block.name=name;
     },{retime:!local}));
     bind('sharedSize',v=>edit(()=>{block.sharedSize=v.trim();const other=fixtureCopies(block).find(a=>a!==block);
       if(other)for(const key of ['w','h','d','scale'])block[key]=other[key];
     }));
     for(const k of ['x','y','z'])bindRangeField('block-'+k,block,k);
     for(const k of ['w','h','d'])bind('block-'+k,v=>{
      const value=Number(v),limit=k==='h'||block.whitebox?100:800,min=block.whitebox?.length?0.01:0.001;
      if(v.trim()===''||!Number.isFinite(value)||value<min||value>limit){
       status('布景尺寸请填写 '+min+' 到 '+limit+' 米');inspector();return;
      }
      if(local)edit(()=>{block[k]=value;},{retime:false});else edit(()=>sizeFixture(block,k,value));
     });
     bind('block-scale',v=>{if(local)edit(()=>{block.scale=fixedSize(v);},{retime:false});else edit(()=>sizeFixture(block,'scale',fixedSize(v)));});
     bind('block-yaw',v=>edit(()=>{block.yaw=Number(v)||0;}));
     $('removeBlock').onclick=()=>edit(()=>{
      if(local){
       if(s.fixtureFocus===block.id)clearCloseupFocus(s);
       s.closeupProps=s.closeupProps.filter(v=>v!==block);return;
      }
      scene.blocks=scene.blocks.filter(v=>v!==block);for(const sh of p.shots.filter(sh=>sh.scene===scene.id)){
       sh.events=(sh.events||[]).filter(e=>e.target!==block.name);if(sh.prop?.restOn===block.name)sh.prop=null;
     }});
   }
   bind('changeScene',v=>edit(()=>s.scene=v));$('newScene').onclick=()=>{dialog('新建场次',field('场次名称','sceneName','')+button('makeScene','创建并用于本镜'));$('makeScene').onclick=()=>{const name=$('sceneName').value.trim();if(!name)return;closeDialog();edit(()=>{const id=crypto.randomUUID();p.sets.push({id,name,kind:'empty',assets:[]});s.scene=id;});};};
   bind('kind',v=>edit(()=>scene.kind=v));$('loadAsset').onclick=()=>$('assetFile').click();
   if(a){bind('assetChoice',v=>{selectedAsset=v;inspector();});for(const k of ['x','y','z'])bindRangeField(k,a,k);
    bind('scale',v=>edit(()=>resizeAsset(a,v)));bind('yaw',v=>edit(()=>{a.yaw=Number(v)||0;}));$('removeAsset').onclick=()=>edit(()=>scene.assets=assets.filter(v=>v!==a));}
 }
 if(tab==='quick'||tab==='shot'){
  const section=document.createElement('details');section.className='repairControls';
  section.innerHTML='<summary>返修保护</summary><label><input type="checkbox" data-lock="camera">锁定机位</label><label><input type="checkbox" data-lock="acting">锁定表演与节奏</label>'+
   field('有意越轴的理由（非必填）','axisIntent',s.axisIntent||'','text','maxlength="160" placeholder="例如：跟角色过门，视点换到走廊一侧"')+
   '<p class="hint">同场自动衔接保留这里锁定的机位与调度。说明越轴理由后，仍需连看前后镜。</p>'+button('priorVersion','比较 / 还原本镜');
  host.append(section);section.open=!!(s.repairLocks?.camera||s.repairLocks?.acting||axisIntent(s));
  const axisField=$('axisIntent');
  let snapped=false;
  axisField.onfocus=()=>{snapped=false;};
  axisField.oninput=event=>{
   if(event.isComposing||busy)return;
   const next=axisField.value.trim();
   if(next&&next.length<4||next===(s.axisIntent||''))return;
   // 先把有效输入写入当前镜头；焦点离开或随即切镜时不会丢给被卸载的控件。
   if(!snapped){snapshot();snapped=true;}
   if(next)s.axisIntent=next;else delete s.axisIntent;
   productionReport=null;issues=null;if(p.visualReview)p.visualReview.stale=true;
   $('undo').disabled=!history.length;$('redo').disabled=!future.length;rev++;saveSoon();clipTools();
   status(next?'已标记有意越轴，仍可连看前后镜确认。':'已清除越轴说明，轴线检查恢复。');
  };
  axisField.onblur=()=>{
   if(axisField.value.trim().length>0&&axisField.value.trim().length<4){
    axisField.value=s.axisIntent||'';status('不足四字的越轴说明未生效，可以补写或清空。');
   }
  };
  for(const input of section.querySelectorAll('[data-lock]')){
   input.checked=!!s.repairLocks?.[input.dataset.lock];input.onchange=()=>edit(()=>{(s.repairLocks??={})[input.dataset.lock]=input.checked;},{retime:false,visual:false});
  }
  $('priorVersion').disabled=!revisionList(p,s.id).length;$('priorVersion').onclick=()=>versionDialog(s.id);
 }
 if(tab==='actor')interactionPanel(s,host);
 if($('startKey'))for(const [id,value] of [['startKey',0],['endKey',1]]){$(id).classList.toggle('on',key===value);$(id).onclick=()=>{pause();key=value;frame=key?s.frames-1:0;draw();setMode(mode);inspector();};}
 for(const d of host.querySelectorAll('details'))if(expanded.includes(d.querySelector(':scope > summary')?.textContent))d.open=true;
 upgradeNumericControls(host);
 host.scrollTop=oldScroll;
}
async function contextImage(ctx){
 const c=document.createElement('canvas');c.width=960;c.height=200;const g=c.getContext('2d');g.fillStyle='#1b2322';g.fillRect(0,0,c.width,c.height);
 const off=new Stage(document.createElement('div'),{offscreen:true});off.resize(320,180);
 try{for(const [i,[s,t]] of [[ctx.prev,1],[ctx.current,.5],[ctx.next,0]].entries()){
  if(!s)continue;off.prepare(p,s);await off.ready;off.at(p,s,t);g.drawImage(off.r.domElement,i*320,20);g.fillStyle='#f2f3de';g.font='15px sans-serif';g.fillText(['前镜尾','本镜中','后镜起'][i]+' '+s.id,i*320+5,16);
 }}finally{off.dispose();}return c.toDataURL('image/jpeg',.82);
}
function contextAround(kind,i){return {prev:p.shots[i-1]||null,current:kind==='revise'?p.shots[i]:null,next:p.shots[kind==='revise'?i+1:i]||null};}
function directorContext(ctx){
 // AI 只读当前片段及其剪点。历史表演底片、完整声音和逐帧采样留在本机，避免长镜头淹没修改请求。
 return Object.fromEntries(Object.entries(ctx).map(([name,s])=>{
  if(!s)return [name,s];
  const {takeWindows,...shot}=s;
  return [name,{...shot,dialogue:(s.dialogue||[]).map(({clip,...line})=>({...line,hasVoice:!!clip})),actions:s.actions.map(({takeWindow,...action})=>{
   if(action.takeKeys?.length>24){const keys=action.takeKeys;action.takeKeys=Array.from({length:24},(_,i)=>keys[Math.round(i*(keys.length-1)/23)]);}
   return action;
  })}];
 }));
}
const outlineStorageKey=inEpisode?'stagecut-outline:'+projectId+':'+episodeId:null;
let pendingOutline=null,activeOutline=null,displayedOutline=null,outlineLookup=null,discovery=0,outlineStarted=false;
function inputForOutline(){
 const localSettings=$('rulesInput').value.trim();
 return {script:$('scriptInput').value.trim(),localSettings,settings:projectSettings(localSettings),rulesVersion:projectMeta?.rulesVersion};
}
function sameOutline(a,b){return !!b&&a.script===b.script&&a.settings===b.settings&&a.rulesVersion===b.rulesVersion;}
function rememberOutline(record,input){
 pendingOutline=record?{...record,input}:null;
 // 刷新只需恢复原任务号和原稿指纹。正文仍由作品自动保存，不再复制到浏览器储存。
 if(outlineStorageKey)try{
  if(record)sessionStorage.setItem(outlineStorageKey,JSON.stringify({job:record.job,signature:record.signature,start:record.start}));
  else sessionStorage.removeItem(outlineStorageKey);
 }catch{/* 浏览器限制存储时，本次打开仍可查询进度。 */}
}
function showOutlineLookup(input,error){
 const pane=$('outlineStatus');
 outlineLookup={input,state:error?'failed':'checking'};
 pane.hidden=false;
 const box=document.createElement('div');box.className='outlineProgress';box.dataset.lookup='true';
 const title=document.createElement('strong');title.setAttribute('role',error?'alert':'status');
 title.textContent=error?'暂时无法确认原拆镜任务':'正在查询原拆镜任务…';box.append(title);
 if(!error){
  const bar=document.createElement('progress');bar.setAttribute('aria-label','正在查询原拆镜任务');box.append(bar);
 }
 if(error){
  const note=document.createElement('p');note.textContent='可以继续查看剧本和已有导演单。连接恢复后，请重新查询原任务。';
  const retry=document.createElement('button');retry.id='retryOutline';retry.type='button';retry.textContent='重新查询原任务';
  retry.onclick=()=>findOutline();box.append(note,retry);
 }
 pane.replaceChildren(box);updateDirectorActions();
}
function clearOutlineLookup(){
 outlineLookup=null;
 const pane=$('outlineStatus');
 if(pane.querySelector('[data-lookup]')){pane.replaceChildren();pane.hidden=true;}
 updateDirectorActions();
}
async function lookupOutlineRecord(input){
 const found=await api('outline-current',{project:projectId,episode:episodeId,script:input.script,localSettings:input.localSettings,rulesVersion:input.rulesVersion},AbortSignal.timeout(8000));
 // 只把后台明确返回的空任务号当成“没有任务”，否则保留原任务重查入口。
 if(!found||found.job!==null&&!(typeof found.job==='string'&&found.job.length))throw Error('未收到有效的拆镜任务记录。');
 return found;
}
async function findOutline(){
 if(!inEpisode||busy||activeOutline||page!=='script'||$('dialog').open)return;
 const input=inputForOutline();
 if(!input.script||pendingOutline?.job&&sameOutline(input,pendingOutline.input))return;
 if(outlineLookup?.state==='checking'&&sameOutline(input,outlineLookup.input))return;
 const ticket=++discovery;
 showOutlineLookup(input,false);
 try{
  const signature=await outlineSignature(input.script,input.settings,input.rulesVersion);
  let record;
  try{record=JSON.parse(sessionStorage.getItem(outlineStorageKey));}catch{}
  if(!record?.job||record.signature!==signature||p.planDraft?.job===record.job){
   // 刷新可能正好发生在服务接受任务、浏览器拿到任务号之前；只查同作品同版本的原稿。
   const found=await lookupOutlineRecord(input);
   if(ticket!==discovery||!sameOutline(input,inputForOutline()))return;
   if(!found.job||found.job===p.planDraft?.job ||
      currentPlan()&&!p.planDraft.job&&found.state!=='working'&&!(record?.signature===signature&&found.startedAt>=record.start)){
    // 查无记录或已采用原任务，不在这次查询中提交新的模型请求。
    rememberOutline(null);clearOutlineLookup();return;
   }
   record={job:found.job,signature,start:found.startedAt};
  }
  if(ticket!==discovery||!sameOutline(input,inputForOutline()))return;
  clearOutlineLookup();
  if(busy||activeOutline||page!=='script'||$('dialog').open)return;
  rememberOutline(record,input);
  await runOutline(input);
 }catch{
  if(ticket===discovery&&sameOutline(input,inputForOutline()))showOutlineLookup(input,true);
 }
}
function revealOutline(){
 const pane=$('outlineStatus');
 pane.hidden=false;activeOutline?.view.expand();pane.focus({preventScroll:true});pane.scrollIntoView({block:'nearest'});
}

function detachChangedOutline(){
 if(outlineLookup&&!sameOutline(outlineLookup.input,inputForOutline())){
  ++discovery;clearOutlineLookup();
 }
 if(displayedOutline&&!sameOutline(displayedOutline,inputForOutline())){
  // 更换原稿只断开该页与旧任务；后台用原稿版本判断是否允许写入作品。
  activeOutline?.controller.abort();activeOutline=null;displayedOutline=null;rememberOutline(null);
  $('outlineStatus').hidden=true;
 }
}

async function applySavedOutline(result,input,record,baselinePlan){
 const plan={script:input.script,settings:input.settings,outline:result.value??result.result,rulesVersion:input.rulesVersion,job:record.job};
 const changedLocally=()=>p.planDraft?.job!==record.job&&!samePlan(p.planDraft,baselinePlan);
 if(changedLocally())throw Object.assign(Error('本页导演卡在拆镜期间已有编辑，请先保存当前工程副本。'),{alreadySaved:!!result.saved});
 if(!result.saved){
  // 老服务和未入库的本地草稿仍由浏览器写盘。
  if(p.planDraft?.job!==record.job){snapshot();p.planDraft=plan;rev++;}
  await saveNow();
  return;
 }
 await autosave.catch(()=>{});
 if(changedLocally())throw Object.assign(Error('后台结果已保存，本页保留了你刚改的导演卡。'),{alreadySaved:true});
 if(!sameOutline(input,inputForOutline()))throw Error('原稿或设定已经改变。');
 const {baseRevision,revision}=result.saved;
 if(draftRevision===baseRevision){
  // 队列里还未提交的保存也要包含这次后台写入的导演单。
  if(p.planDraft?.job!==record.job)acceptOutlinePatch(p.planDraft,plan);
  draftRevision=revision;
 }else if(p.planDraft?.job!==record.job){
  // 若另一窗口也编过作品，不能只拉高版本号，否则本窗口下一次保存可能抹掉那些编辑。
  const latest=await api('library',{op:'read',project:projectId,episode:episodeId});
  if(latest.revision===draftRevision&&latest.data.planDraft?.job===record.job && sameOutline(input,inputForOutline())){
   acceptOutlinePatch(p.planDraft,latest.data.planDraft);
  }else{
   throw Object.assign(Error('后台结果已保存。此作品在另一窗口有较新版本，重新打开作品可查看。'),{alreadySaved:true});
  }
 }
}

async function runOutline(input,mode='watch'){
 if(activeOutline){revealOutline();return;}
 const needsLookup=outlineLookup&&sameOutline(input,outlineLookup.input);
 // 上次提交若未收到任务号，重试先核对后台，首页按钮和错误区遵循同一规则。
 if(needsLookup||pendingOutline&&!pendingOutline.job&&sameOutline(input,pendingOutline.input))return findOutline();
 if(busy||!input.script)return status(input.script?'请等待当前操作完成。':'请输入剧本。');
 // 重开作品时也会进入这里，失败后仍需保留可见的任务和重试入口。
 outlineStarted=true;
 ++discovery;
 const controller=new AbortController(),pane=$('outlineStatus');
 const saved=sameOutline(input,pendingOutline?.input)?pendingOutline:null;
 let record=saved,received=false;
 pane.hidden=false;
 const previousError=pane.querySelector('#outlineFailure [role="alert"]')?.textContent;
 const view=outlineProgress(pane,saved?.start||Date.now()/1000,framingNames);
 const active={input,controller,view,baselinePlan:clone(p.planDraft)};activeOutline=active;displayedOutline=input;
 directorSheet();revealOutline();
 view.update({phase:'prepare',text:saved?'正在读取拆镜记录…':'正在准备剧本和场景资料…'});
 try{
  if(!record){
   const signature=await outlineSignature(input.script,input.settings,input.rulesVersion);
   await saveNow();
   const refs=await sceneLibrary();
   const library=refs.refs;
   if(controller.signal.aborted)return;
   view.update({phase:'prepare',text:'正在向工作台提交剧本…',detail:sceneReferenceSummary(refs)});
   if(inEpisode){record={signature,start:Date.now()/1000};rememberOutline(record,input);}
   const task=await api('outline',{script:input.script,settings:input.settings,library,project:projectId,episode:episodeId,localSettings:input.localSettings,rulesVersion:input.rulesVersion});
   if(controller.signal.aborted)return;
   record={job:task.job,signature,start:task.startedAt||Date.now()/1000};rememberOutline(record,input);
  }
  if(mode==='retry-save')await api('outline-retry-save',{job:record.job});
  const result=await watchOutline(record,view,api,controller.signal,()=>{
   // 只有收到后台回执才撤掉断线提示，也保留用户在其他页面刚收到的操作反馈。
   if(previousError&&$('status').textContent===previousError)status('已连接后台，正在同步拆镜进度。');
  });
  if(controller.signal.aborted)return;
  received=true;
  if(!sameOutline(input,inputForOutline()))throw Error('剧本或设定已经改变，请按当前版本重新生成导演单。');
  view.update({phase:'save',text:result.saved?'正在同步已保存的导演单…':'正在保存导演单…',completedCards:result.value?.cards?.length});
  await applySavedOutline(result,input,record,active.baselinePlan);
  if(controller.signal.aborted)return;
  rememberOutline(null);pane.hidden=true;breakdown();if(page==='script')enterSurface($('planSheet'));status(result.value?.episodeReview?.findings?.some(row=>row.level==='需改')
   ?'导演单已保存。总审还有待修改的画面或剪点，已标在对应镜号。'
   :'导演单已保存，可逐镜修改或开始排演。');
 }catch(e){
  if(controller.signal.aborted)return;
  const resume=record&&!e.alreadySaved&&(e.reconnect||received||e.canRetrySave||!record.job)&&sameOutline(input,inputForOutline());
  if(!resume)rememberOutline(null);
  view.fail(e.alreadySaved?'导演单已保存，等待同步':e.canRetrySave?'导演单尚未保存':e.reconnect?'暂时无法获取进度':e.reason==='interrupted'?'拆镜已中断':'拆镜未完成 · 不再等待');
  const box=document.createElement('div');box.id='outlineFailure';
  const note=document.createElement('p');note.setAttribute('role','alert');note.textContent=e.message;
  const retry=document.createElement('button');retry.id='retryOutline';
  retry.textContent=e.alreadySaved?'另存本页副本并重新打开':e.canRetrySave?'重试保存':received?'重试同步':resume?'重新连接':'重新生成';
  retry.onclick=()=>{
   if(e.alreadySaved){download((p.title||'作品')+'-本页编辑.json',p);location.reload();}
   else runOutline(inputForOutline(),e.canRetrySave?'retry-save':'watch');
  };
  const draft=document.createElement('p');draft.textContent='当前页面的剧本未被这次失败覆盖。';
 const settings=document.createElement('button');settings.type='button';settings.textContent='检查 AI 连接';settings.onclick=()=>openAISettings?.();
 box.append(note,draft,retry);if(!e.alreadySaved&&!e.canRetrySave&&!e.reconnect)box.append(settings);
 pane.append(box);status(e.message);
 }finally{
  view.stop();
  if(activeOutline===active){activeOutline=null;directorSheet();}
 }
}

let activeTaskMeter=null;
const backgroundJobs=new Set();
const backgroundKinds={voice:'参考对白','voice-batch':'批量替换对白',visual:'AI 审片',revise:'镜头修改',global:'角色设定','export-job':'导出预演','custom-whitebox':'自定义白模'};
const workScope=()=>({project:projectId,episode:episodeId});
const workRoute=(route,job)=>api(route,{...workScope(),job},AbortSignal.timeout(8000));
function taskStep(text,progress={}){activeTaskMeter?.update(text,progress);}
async function saveTaskEdits(job){
 taskStep('正在保存本次修改…');
 await saveNow();
 // 只领取这次确实已写入作品的结果。其他已生成但还没放置或没通过校验的结果继续保留。
 if(inEpisode&&job)await workRoute('work-item-consume',job).catch(()=>{});
 backgroundJobs.delete(job);
}
async function poll(job,label,base){
 const durable=backgroundJobs.has(job);
 const meter={...activeTaskMeter,update(text,progress,actual){
  if(progress.phase==='finishing'&&$('cancelExport'))$('cancelExport').disabled=true;
  activeTaskMeter?.update(text,progress,actual);
 }};
 const controller=durable?new AbortController():null;
 let leave;
 if(controller&&$('dialog').open){
  leave=document.createElement('button');leave.type='button';leave.textContent='收起，后台继续';
  leave.className='taskBackground';$('dlgBody').append(leave);
  leave.onclick=()=>{const reason=Error('任务已转到后台。可从顶部「任务」查看进度。');reason.backgrounded=true;controller.abort(reason);};
 }
 try{
  return await pollTask(api,job,label,meter,base,controller?.signal);
 }finally{leave?.remove();}
}
function startProgress(title,msg,extra=''){
 dialog(title,taskMarkup+extra,true);
 activeTaskMeter=runMeter($('dlgBody'));taskStep(msg);
}
function taskDock(){
 const host=$('rehearsalDock'),body=$('rehearsalDockBody'),switcher=$('rehearsalDockToggle');
 host.hidden=false;enterSurface(host);host.dataset.running='true';body.innerHTML=taskMarkup;switcher.hidden=false;
 const meterBody=body.querySelector('.taskMeter'), heading=meterBody.querySelector('.taskHeading');
 function expand(open){
  host.classList.toggle('isCollapsed',!open);switcher.setAttribute('aria-expanded',String(open));
  switcher.textContent=open?'收起详情':'查看进度';
  for(const row of meterBody.children)if(row!==heading)row.classList.toggle('taskFolded',!open);
 }
 switcher.onclick=()=>expand(switcher.getAttribute('aria-expanded')!=='true');
 expand(true);
 return {body,
  finish(){
   // 完成消息走页内状态区，悬浮任务面板让出时间线。只在焦点还在面板内时恢复到当前工作页。
   if(host.contains(document.activeElement))document.querySelector('#nav [aria-current=page]')?.focus({preventScroll:true});
   delete host.dataset.running;host.hidden=true;body.replaceChildren();
  },
  error(message){
   expand(true);switcher.hidden=true;delete host.dataset.running;
   const note=document.createElement('p');note.setAttribute('role','alert');note.textContent=message;
   const close=document.createElement('button');close.type='button';close.textContent='关闭任务提示';close.onclick=()=>{host.hidden=true;};
   body.replaceChildren(note,close);
  }};
}
function stopProgress(){activeTaskMeter?.stop();activeTaskMeter=null;}
async function savedTasks(){
 dialog('作品任务','<div id="savedTasks" aria-live="polite"><p>正在读取…</p></div><button id="refreshSavedTasks" type="button">刷新</button>');
 const list=$('savedTasks'),refresh=$('refreshSavedTasks');
 let timer,displayed='',loading=false;
 async function load(){
  clearTimeout(timer);
  if(!list.isConnected||!$('dialog').open||loading)return;
  loading=true;
  refresh.disabled=true;
  try{
   const {items}=await api('work-items',workScope(),AbortSignal.timeout(8000));
   if(!list.isConnected||!$('dialog').open)return;
   if(items.some(item=>item.state==='working'))timer=setTimeout(load,2500);
   const next=JSON.stringify(items);
   if(next===displayed)return;
   displayed=next;
   const earlierOpen=list.querySelector('details')?.open;
   list.replaceChildren();
   const archive=document.createElement('details');
   archive.open=!!earlierOpen;
   if(items.length>12){
    const summary=document.createElement('summary');
    summary.textContent='更早的任务 · '+(items.length-12)+' 项';
    archive.append(summary);
   }
   for(const [i,item] of items.entries()){
    const row=document.createElement('div');row.className='savedTaskRow';
    const title=document.createElement('strong');title.textContent=item.label||backgroundKinds[item.kind]||'任务';
    const statusText=document.createElement('p');
    statusText.textContent=item.state==='done'?'已完成':item.state==='error'?(item.message||'任务失败'):
     [item.progress?.text||item.message||'正在处理',item.progress?.total>0?item.progress.completed+' / '+item.progress.total+' '+item.progress.unit:''].filter(Boolean).join(' · ');
    row.append(title,statusText);(i<12?list:archive).append(row);
    if(item.state==='working'){
     const progress=document.createElement('progress');
     progress.setAttribute('aria-label',title.textContent+'进度');
     setProgress(progress,item.progress?.completed,item.progress?.total,item.progress?.unit);
     row.append(progress);
    }
    if(item.state==='done'){
     const open=document.createElement('button');open.type='button';open.textContent='打开结果';row.append(open);
     open.onclick=async()=>{open.disabled=true;try{await applySavedTask(item.job);}
      catch(e){statusText.textContent=e.message;}finally{open.disabled=false;}};
    }
   }
   if(items.length>12)list.append(archive);
   if(!items.length)list.textContent='暂无后台任务。';
  }catch(e){displayed='';list.textContent=e.message;}finally{loading=false;refresh.disabled=false;}
 }
 refresh.onclick=load;await load();
}
async function applySavedTask(job){
 const {owner,state,value}=await workRoute('work-item-result',job);
 if(state!=='done')throw Error('任务还没完成。请刷新进度。');
 if(owner.kind==='export-job'){showExportResult(value);return;}
 if(owner.kind==='custom-whitebox'){
  if(propAdd.pending)throw Error('当前还有一个白模正在生成，请稍后打开结果。');
  propAdd.type='custom';showWhiteboxDraft(value,job);
  closeDialog();showPage('stage');
  if(tab==='set')inspector();else document.querySelector('[data-tab="set"]').click();
  $('placeBlock')?.focus();return;
 }
 if(owner.signature!==await reviewSignature(p)){
  download(p.title+'-后台结果.json',value);
  throw Error('项目已编辑，结果已下载为独立文件。');
 }
 const s=p.shots.find(v=>v.id===owner.shot);
 if(owner.kind==='revise'&&!owner.insertion){
  const i=p.shots.indexOf(s);
  if(i<0)throw Error('原镜头已移除。');
  await working('试看片段',()=>reviewOneDraft(i,value,job,p,rev));return;
 }
 if(owner.kind==='revise'){
  const test=clone(p),i=test.shots.findIndex(v=>v.id===owner.shot)+(owner.insertion==='after'?1:0);
  test.shots.splice(i,owner.insertion?0:1,value);connectCandidate(test,i);
  conform(test,{onlyShot:test.shots[i],bindDirectorWindows:true});validate(test);
  snapshot();p=test;idx=i;frame=0;key=0;who=shot().focus;modified(true,false);
 }else{
  snapshot();
  if(owner.kind==='voice')Object.assign(s,{dialogue:value.dialogue,frames:value.frames});
  if(owner.kind==='voice-batch')installVoiceBatch(value);
  if(owner.kind==='visual')p.visualReview={rows:value,stale:false,version:reviewVersion,signature:owner.signature};
  if(owner.kind==='global'){
   const r=p.roles.find(v=>v.id===owner.shot);
   Object.assign(r,{height:value.height,float:value.floating,lift:value.lift,ruleNotes:value.notes});
   for(const u of value.updates){
    const a=p.shots.find(v=>v.id===u.id).actions.find(v=>v.actor===r.id);
    Object.assign(a,{action:u.action,speed:u.speed});a.start[2]=u.startYaw;a.end[2]=u.endYaw;
   }
  }
  modified(owner.kind==='voice'||owner.kind==='global',owner.kind==='voice'||owner.kind==='global');
 }
 await saveTaskEdits(job);closeDialog();
 if(owner.kind==='visual')showPage('review');redraw();status('后台任务结果已保存。');
}
async function working(title,fn,onError,{background=false}={}){
 if(busy)return;pause();busy=true;thumbToken++;
 const dock=background?taskDock():null;
 if(dock){activeTaskMeter=runMeter(dock.body);taskStep('正在准备'+title+'…');updateDirectorActions();}
 else startProgress(title,'正在准备'+title+'…');
 try{await fn(dock?.body||$('dlgBody'));if(dock)dock.finish();else closeDialog();}
 catch(e){
  if(e.backgrounded){closeDialog();status(e.message);return;}
  if(dock)dock.error(e.message);
  else dialog('操作未完成','<p role="alert">'+esc(e.message)+'</p>');
  status(e.message);onError?.(e,dock?.body||$('dlgBody'));
 }
 finally{stopProgress();busy=false;if(dock||page==='script')updateDirectorActions();scheduleThumbs();}
}
function connectCandidate(project,index){
 // 只回写本镜。相邻镜的站位、道具和机位作为接点证据，导演先前的编辑继续保留。
 const start=Math.max(0,index-1),local={...project,sets:clone(project.sets),shots:clone(project.shots.slice(start,index+2))};
 bridgeCuts(local);project.shots[index]=local.shots[index-start];
}
async function versionDialog(id){
 const i=p.shots.findIndex(v=>v.id===id),current=p.shots[i],versions=revisionList(p,id);if(!versions.length)return;
 dialog('本镜返修版本',select('返修前','versionChoice',versions.map((v,j)=>opt(String(j),(j+1)+' · '+new Date(v.time).toLocaleString('zh-CN')+' · '+v.note,String(versions.length-1))).reverse().join(''))+
  '<div id="compareImages" class="endFrames"></div><label>对照帧<input id="versionTime" type="range" min="0" max="100" value="50"></label>'+button('restoreOne','还原所选版本'));
 let sequence=0;
 async function show(){
  const token=++sequence,off=new Stage(document.createElement('div'),{offscreen:true});
  try{off.resize(320,180);const t=+$('versionTime').value/100,old=versions[+$('versionChoice').value].shot,imgs=[];
   for(const v of [old,current]){
    const project={...p,shots:p.shots.map((s,index)=>index===i?v:s)};off.prepare(project,v);await off.ready;
    if(sequence!==token||!$('versionTime'))return;
    off.at(project,v,t);imgs.push(off.r.domElement.toDataURL('image/jpeg',.82));
   }
   $('compareImages').innerHTML=imgs.map((src,j)=>'<figure><img alt="'+(j?'当前':'返修前')+'" src="'+src+'"><figcaption>'+(j?'当前':'返修前')+'</figcaption></figure>').join('');
  }catch(e){status(e.message);}finally{off.dispose();}
 }
 // 滑动过程复用最后一次确认的帧，避免连续创建大量 WebGL 上下文。
 $('versionChoice').onchange=show;$('versionTime').onchange=show;
 $('restoreOne').onclick=()=>{const saved=+$('versionChoice').value;sequence++;closeDialog();edit(()=>restoreRevision(p,id,saved),{retime:false});status('已还原 '+id+'，其他镜头保持原版本');};
 await show();
}
function installRevised(original,test,i,note,aiBlocking=true){
 // 服务器只在角色名和台词完全相同时返回原音频索引；相同句子出现多次仍各自保留剪点。
 for(const line of test.shots[i].dialogue||[]){
  if(line.reuseVoiceIndex===undefined)continue;
  const prior=original.dialogue?.[line.reuseVoiceIndex];delete line.reuseVoiceIndex;
  if(prior?.clip&&prior.speaker===line.speaker&&prior.text===line.text)Object.assign(line,clone(prior));
 }
 const scope=test.shots[i].aiContext;
 const acting=aiBlocking&&scope?.reviseActing===true,timing=acting&&scope.reviseTiming===true;
 const candidate=guardRevision(original,test.shots[i],{acting,timing});test.shots[i]=candidate;
 if(acting&&!original.repairLocks?.acting){
  // 用全场的前后剪点计算真实速度，仅处理本镜，保护邻镜的剪辑点和导演单。
  conform(test,{onlyShot:candidate,bindDirectorWindows:true});
  if(!timing&&candidate.frames>original.frames)throw Error('当前剪点容不下新路线，请缩短动作距离，或在返修说明中允许延长本镜。');
 }
 validate(test);rememberRevision(test,original,note);
}
async function reviewOneDraft(i,value,job,source,revision){
 const fresh=()=>{if(source!==p||revision!==rev)throw Error('工程已更新，请按当前镜头重新生成草稿。');};
 let warning='';fresh();const test=clone(p),original=p.shots[i],s=test.shots[i],patch=value.cameraPatch;
 if(patch){
  if(s.repairLocks?.camera)throw Error('当前机位已锁定。');
  if(!s.actions.some(a=>a.actor===patch.actor))throw Error('指定角色未在本镜出场。');
  if(patch.eyes){
   applyPOVCamera(thumbStage,test,s,patch.actor);
  }else{
   clearAimRigs(s);clearCloseupFocus(s);
   for(const k of ['fixtureFocus','cameraBend','cameraParts','camHoldIn','camHoldOut'])delete s[k];
   if(s.takeWindows)delete s.takeWindows.camera;
   Object.assign(s,{cameras:patch.cameras,focus:patch.actor,move:patch.move,cameraPath:'直线',directorCamera:true});
  }
  if(patch.detail==='手部'&&!patch.eyes)warning=await frameHands(thumbStage,test,s,patch.actor);
  s.lens=patch.lens;s.scale=patch.lens==='细节'?'特写':patch.lens;
  validate(test);
 }else{
  test.shots[i]=value;connectCandidate(test,i);installRevised(original,test,i,'单镜返修草稿');
 }
 const accept=await previewRevision({original:p,draft:test,index:i,dialog,muted,warning});
 if(!accept){
  if(inEpisode&&job)await workRoute('work-item-consume',job);
  backgroundJobs.delete(job);status('已放弃草稿，保留原镜。');return;
 }
 fresh();snapshot();rememberRevision(p,original,'应用单镜返修草稿');
 p.shots[i]=test.shots[i];idx=i;frame=0;key=0;who=shot().focus;modified(true,false);redraw();
 await saveTaskEdits(job);status('已应用 '+original.id+'，可撤销或查看本镜返修版本。');
}
function oneDialog(kind,i){
 if(busy)return;pause();const ctx=contextAround(kind,i),name=kind==='insert'?'插入新镜头':'AI 修改本镜';
 const label=s=>s?s.id+' '+s.name:'片段边界';
 dialog(name,(kind==='revise'?'<label>修改范围<select id="revisionScope"><option value="camera"'+(ctx.current.repairLocks?.camera?' disabled':'')+'>只调机位与构图</option><option value="acting">按要求调整表演与机位</option></select></label>':'')+'<p class="hint">前镜 · '+esc(label(ctx.prev))+'<br>后镜 · '+esc(label(ctx.next))+'</p><label>这一镜需要怎么拍？<textarea id="instruction" rows="3" placeholder="例如，插入浮光的反应近景，接住上一镜视线，再切回信使。"></textarea></label><div class="row"><button id="askOne" class="lime">用 AI '+(kind==='insert'?'插入':'修改')+'</button>'+(kind==='insert'?button('blankOne','手动插入承接镜'):'')+'</div>');
 $('askOne').onclick=()=>{const instruction=$('instruction').value.trim();if(!instruction){$('instruction').focus();return;}
  const source=p,revision=rev,scope=$('revisionScope')?.value;
  working(name,async()=>{const {job}=await api('revise',{scope,project:aiProject(),...directorContext(ctx),instruction,photo:await contextImage(ctx)});const candidate=await poll(job,'正在核对前后镜与全局设定');
   if(kind==='revise'){await reviewOneDraft(i,candidate,job,source,revision);return;}
   const test=clone(p);test.shots.splice(i,0,candidate);connectCandidate(test,i);conform(test,{onlyShot:test.shots[i],bindDirectorWindows:true});validate(test);snapshot();p=test;idx=i;frame=0;key=0;who=shot().focus;modified(true,false);redraw();await saveTaskEdits(job);status('已更新 '+candidate.id+'，相邻镜头保持原有修改。');});};
 if($('blankOne'))$('blankOne').onclick=()=>{closeDialog();insertContinuation(i);};
}
function insertContinuation(i){
 if(busy)return;
 const ctx=contextAround('insert',i);
 edit(()=>{
  const template=ctx.prev||ctx.next,s=clone(template);s.id='S-'+crypto.randomUUID().slice(0,8);s.name='承接镜';delete s.directorCard;delete s.takeWindows;delete s.colorTag;s.frames=36;s.intent='';s.source='';s.entry=ctx.prev?.exit||'';s.exit=ctx.next?.entry||'';s.move='固定';delete s.cameraPath;delete s.cameraBend;s.cameras=[clone(template.cameras[ctx.prev?1:0]),clone(template.cameras[ctx.prev?1:0])];delete s.aiContext;s.dialogue=[];s.events=[];s.soundCues=[];delete s.trackingId;delete s.settleSeconds;delete s.camHoldOut;
  clearCloseupFocus(s);
  delete s.closeupProps;
  for(const a of s.actions){
   // 手动插入的承接镜只延续剪点当下的注视，不重演原镜的回头、抬头等节拍。
   if(a.attention?.length){const attention=ctx.prev?a.attention.at(-1):a.attention.find(b=>b.at===0);a.attention=attention?[{...attention,at:0}]:[];}
   delete a.locomotionIntent;delete a.directorMotion;delete a.takeWindow;delete a.poseCues;delete a.takeTiming;delete a.teleport;delete a.elastic;const start=ctx.prev?a.end:a.start,end=ctx.next?.scene===s.scene?ctx.next.actions.find(v=>v.actor===a.actor)?.start:null;// 承接镜只取两个剪点的真实姿态，避免把上一镜整段冲刺或后仰重演一次。
   if(a.takeKeys?.length){const left=keySample(a,ctx.prev?1:0),following=ctx.next?.scene===s.scene&&ctx.next.actions.find(v=>v.actor===a.actor),right=following?.takeKeys?.length?keySample(following,0):left.slice();
    right[1]=(end||start)[0];right[2]=(end||start)[1];right[4]=(end||start)[2];a.takeKeys=[[0,...left.slice(1)],[1,...right.slice(1)]];
   }
   a.start=start.slice();a.end=(end||start).slice();a.action=Math.hypot(a.end[0]-a.start[0],a.end[1]-a.start[1])>.1?'走':'停留';delete a.via;delete a.jumpHeight;delete a.liftKeys;
   for(const k of ['scaleKeys','groundLevels','look','lookUp','lean','bank']){
    if(!a[k])continue;const q=ctx.next?.scene===s.scene?ctx.next.actions.find(v=>v.actor===a.actor):null;
    const first=a[k][ctx.prev?1:0];a[k]=[first,q?.[k]?.[0]??first];
   }}
  if(s.prop){s.prop.fromActor=s.prop.toActor=ctx.prev?s.prop.toActor:s.prop.fromActor;
   const surface=(template.events||[]).find(v=>v.kind==='滑动');if(surface){s.prop.restOn=surface.target;s.prop.restPoint=s.prop.slideEnd;}}
  p.shots.splice(i,0,s);connectCandidate(p,i);conform(p,{onlyShot:p.shots[i]});selectAfterEdit(i);
 },{retime:false});revealClip();status('已插入承接镜，可调整构图或点「AI 修改本镜」。');
}
function aiProject(){return {title:p.title,settings:p.settings,script:p.script,roles:p.roles.map(({model,...r})=>model?{...r,modelName:model.name}:r),propSizes:p.propSizes||[],sets:p.sets.map(s=>({id:s.id,name:s.name,blocks:s.blocks||[]}))};}
let reviewScope='issues',returnShotId=null;
function openFromReview(i,previewCut){
 returnShotId=p.shots[i].id;$('backToFinding').hidden=false;
 if(!previewCut){choose(i,true);return;}
 showPage('stage');const cut=before(i);locate(Math.max(0,cut-24));play(cut+23);
}
function returnToReview(){
 // 单镜修改后旧数值已失效，返回时按当前工程重算，再定位原问题。
 if(!issues)issues=inspect(p,thumbStage);
 showPage('review');
 const card=[...$('reviewList').children].find(el=>el.dataset.shotId===returnShotId);
 if(card){card.scrollIntoView({block:'center'});card.focus({preventScroll:true});}
 else $('reviewFilter').querySelector('[aria-pressed=true]')?.focus();
 returnShotId=null;$('backToFinding').hidden=true;
}
let lastClearance=null,productionReport=null,reviewBuild="";
async function reviewSignature(project){
 // 看同一版画面、对白与物理规则。改了任何一项，都要防止复用旧的人工签核。
 const text=JSON.stringify([reviewVersion,reviewBuild,project.fps,project.settings,project.script,project.roles,project.propSizes,project.sets,project.shots,project.audioMode],
  (key,value)=>key==='review'||key==='colorTag'?undefined:value);
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
}
function clearanceProgress(id,frame,completed,total){
 taskStep('逐帧检查穿模',{completed,total,unit:'帧',detail:id+' · 第 '+(frame+1)+' 帧'});
}
async function verifyProduction(full=false,scope=p.shots){
 const signature=await reviewSignature(p);
 const sameVisual=p.visualReview?.signature===signature;
 const signed=p.reviewSignoffsFor===signature?p.reviewSignoffs:{};
 if(full&&lastClearance?.signature!==signature){
  const data=await scanClearance(p,thumbStage,p.shots,clearanceProgress);
  lastClearance={signature,data};
 }
 taskStep('正在汇总机位、动作与剪点检查…');
 issues=inspect(p,thumbStage);
 const c=lastClearance?.signature===signature&&scope===p.shots?lastClearance.data:null;
 const report=buildProductionReport({...p,visualReview:sameVisual?p.visualReview:null,reviewSignoffs:signed},issues,c,metricAudit,scope);
 report.signature=signature;
 if(scope===p.shots)productionReport=report;
 return report;
}
function renderProductionSummary(){
 const box=$('productionChecks');box.replaceChildren();const report=productionReport;box.hidden=!report;if(!report)return;
 const head=document.createElement('summary');head.textContent=reviewSummaryLabel(report)+' · '+report.scannedFrames+' 帧穿模检查';box.append(head);
 const body=document.createElement('div');box.append(body);
 function row(label,item,parent=body){
  const el=document.createElement('p');el.textContent=label+'　'+(item.text||item.label)+(item.reason?' · 已复看：'+item.reason:'');parent.append(el);
  if(item.repair||item.reason||item.mayConfirm===false)return;
  const b=document.createElement('button');b.textContent='记录复看依据';el.append(' ',b);
  b.onclick=()=>{dialog('人工复看', '<p>'+esc(el.firstChild.textContent)+'</p><label>实际看到的帧、动作或有意保留的理由<textarea id="evidenceNote" rows="3"></textarea></label><button id="signEvidence">记录</button>');
   $('signEvidence').onclick=async()=>{const note=$('evidenceNote').value.trim();if(!note)return;const key=await reviewSignature(p);if(key!==report.signature){closeDialog();status('工程已修改，请重新检查');return;}
    snapshot();if(p.reviewSignoffsFor!==key)p.reviewSignoffs={};p.reviewSignoffsFor=key;p.reviewSignoffs??={};p.reviewSignoffs[item.key]=note;rev++;saveSoon();closeDialog();await verifyProduction();review();};
  };
 }
 if(report.repeatedContacts.length){
  const block=document.createElement('details'),caption=document.createElement('summary');
  caption.textContent='同场多镜重复相交 · '+report.repeatedContacts.length+' 对实体';block.append(caption);body.append(block);
  for(const pair of report.repeatedContacts){
   const el=document.createElement('p');el.textContent=pair.label+' · '+pair.shots.map(x=>x.id).join('、');block.append(el);
  }
 }
 const timings=document.createElement('details');const title=document.createElement('summary');title.textContent='逐镜时长与实际运动';timings.append(title);body.append(timings);
 for(const shot of report.shots){
  const section=document.createElement('details'),head=document.createElement('summary');const [a,b]=shot.rhythm.longestUnmarkedFrames;
  head.textContent=shot.name+' · '+(shot.frames/p.fps).toFixed(2)+' 秒 · '+shot.rhythm.markedFrames.length+' 个镜内标记';
  section.append(head);timings.append(section);
  const interval=document.createElement('p');interval.textContent='相邻已标记事件的最大间隔 '+((b-a)/p.fps).toFixed(2)+' 秒（第 '+a+'–'+b+' 帧），连看此段判断动作和停顿。';section.append(interval);
  for(const m of shot.readings){
   const el=document.createElement('p');el.textContent=m.kind==='通信信号'?m.object+' · 发讯 / 收讯灯，无实体位移':m.object+' · '+m.kind+' · '+m.meters.toFixed(2)+' 米 · 均速 '+m.meanMps.toFixed(2)+' 米/秒 · 峰值 '+m.peakMps.toFixed(2)+' 米/秒'+(Number.isFinite(m.stationarySeconds)?' · 停留 '+m.stationarySeconds.toFixed(2)+' 秒':'');section.append(el);
  }
  for(const group of shot.groups){
   const items=group.indices.map(i=>shot.findings[i]),container=document.createElement('details');
   const label=document.createElement('summary');
   label.textContent=shot.id+' · '+groupTitle(shot,group);container.append(label);body.append(container);
   for(const item of items)row(dimensions[item.area],item,container);
  }
  const signed=shot.findings.filter(f=>f.reason);
  if(signed.length){
   const container=document.createElement('details'),label=document.createElement('summary');
   label.textContent=shot.id+' · 已签核 '+signed.length+' 项';container.append(label);body.append(container);
   for(const item of signed)row(dimensions[item.area],item,container);
  }
 }
 for(const item of report.gaps)row('未覆盖的模型',item);
 if(!report.scanned)body.append('点击「开始检查」逐帧核对穿模。');
}
function groupTitle(shot,group){
 const first=shot.findings[group.indices[0]];
 if(group.kind==='coverage')return '待核验画面 · '+group.indices.map(i=>dimensions[shot.findings[i].area]).join('、');
 const status=group.repair?'需返修 · ':'';
 if(group.kind==='contact'){
  return status+'三维相交 · '+first.contact.label+' · 第 '+(group.start+1)+'–'+(group.end+1)+' 帧'+(group.indices.length>1?'（'+group.indices.length+' 条部位记录）':'');
 }
 return status+(evidenceKinds[group.kind]||dimensions[first.area])+' · '+first.text;
}
function reviewFindings(items,report){
 if(!report)return '<p class="'+(items.length?'warn':'hint')+'">'+(items.length?items.map(n=>esc(n.level+' · '+n.msg)).join('<br>'):'本镜的逐帧检查结果尚未生成。')+'</p>';
 const coverage=report.groups.find(g=>g.kind==='coverage'),concrete=report.groups.filter(g=>g.kind!=='coverage');
 if(!concrete.length&&!coverage)return '<p class="ok">本镜检查通过</p>';
 const summary=g=>{
  const item=report.findings[g.indices[0]],frame=g.start??item.frame;
  const locate=Number.isInteger(frame)?' <button type="button" data-review-shot="'+esc(report.id)+'" data-review-frame="'+frame+'">定位画面</button>':'';
  return '<li>'+esc(groupTitle(report,g))+locate+'</li>';
 };
 const lines=concrete.length?'<ul class="findingPoints">'+concrete.slice(0,2).map(summary).join('')+'</ul>':'';
 const more=concrete.length>2?'<details class="moreFindings"><summary>其余 '+(concrete.length-2)+' 条线索</summary><ul class="findingPoints">'+concrete.slice(2).map(summary).join('')+'</ul></details>':'';
 return lines+more+(coverage?'<p class="scriptHint">'+esc(groupTitle(report,coverage))+'</p>':'');
}
function review(){
 renderProductionSummary();
 const list=$('reviewList'),filter=$('reviewFilter');
 if(!issues&&p.visualReview)issues=inspect(p,thumbStage);
 const empty=awaitingRehearsal(),canRender=stage.hasWebGL;
 for(const id of ['check','clearance','visual','autoRepair','reviewExport']){
  const needsPicture=['visual','autoRepair','reviewExport'].includes(id),control=$(id);
  control.hidden=empty;control.disabled=empty||(needsPicture&&!canRender);
  if(needsPicture&&!canRender)control.title='当前浏览器不支持 WebGL，无法采样三维画面。';
 }
 $('reviewAdvanced').hidden=empty;
 $('reviewWebGL').hidden=empty||canRender;
 $('reviewScript').hidden=!empty;
 filter.hidden=empty||!issues;list.replaceChildren();
 if(empty){$('reviewSummary').textContent='还没有可审的镜头，先输入剧本并排演。';return;}
 if(!issues){$('reviewSummary').textContent='先点「开始检查」。点结果里的「连看剪点」，可以回放前镜尾和本镜起。';return;}
 const oldVisual=p.visualReview&&(p.visualReview.stale||p.visualReview.version!==reviewVersion||(productionReport&&p.visualReview.signature!==productionReport.signature));
 const rows=p.shots.map((s,i)=>({s,i,items:issues.filter(n=>n.id===s.id),visual:p.visualReview?.rows?.find(v=>v.id===s.id),report:productionReport?.shots.find(v=>v.id===s.id)}));
 const pending=rows.filter(({items,visual,report})=>report?report.groups.some(g=>g.kind!=='coverage'):items.length||(visual&&(oldVisual||visual.result!=='通过')));
 const coverage=rows.filter(({report})=>report?.groups.some(g=>g.kind==='coverage'));
 const visible=reviewScope==='all'?rows:reviewScope==='coverage'?coverage:pending;
 $('reviewSummary').textContent=p.shots.length+' 镜 · '+(p.shots.length-1)+' 个剪点 · '+(productionReport?reviewSummaryLabel(productionReport):pending.length+' 镜有核查线索');
 for(const btn of filter.querySelectorAll('button')){
  const scope=btn.dataset.scope;
  btn.setAttribute('aria-pressed',String(scope===reviewScope));
  btn.textContent=scope==='all'?'全部镜头 '+rows.length:scope==='coverage'?'缺画面核验 '+coverage.length:'有线索 '+pending.length;
 }
 if(!visible.length){list.innerHTML='<p class="reviewEmpty">'+(reviewScope==='coverage'?'当前没有待核验的镜头。':'当前没有具体线索，可切换到缺画面核验或全部镜头。')+'</p>';return;}
 list.innerHTML=visible.map(({s,i,items,visual,report},j)=>'<article tabindex="-1" data-shot-id="'+esc(s.id)+'" class="reviewcard'+(visible.length>50&&j>=24?' uiDeferred':'')+'"><div class="strip"><b>'+esc(s.id+'  '+s.name)+'</b><div class="row"><button data-cut="'+i+'">'+(i?'连看剪点':'看开场')+'</button><button data-viewshot="'+i+'">修改本镜</button></div></div>'+reviewFindings(items,report)+(s.entry&&s.exit?'<p>'+esc(s.entry)+' → '+esc(s.exit)+'</p>':'')+(visual?'<p><b>AI · '+esc(visual.result)+(oldVisual?'（修改前）':'')+'</b> '+esc(visual.evidence)+'</p><p>'+esc(visual.fix)+'</p>'+(!oldVisual&&visual.fix&&visual.result!=='通过'?'<button data-repair="'+i+'">按建议修改本镜</button>':''):'')+'<details class="reviewNote"'+(s.review?' open':'')+'><summary>审片记录</summary><input id="review-'+i+'" name="review-note" autocomplete="off" aria-label="'+esc(s.id+' 的审片记录')+'" value="'+esc(s.review||'')+'"></details></article>').join('');
 for(const button of list.querySelectorAll('[data-review-frame]'))button.onclick=()=>{
  const index=p.shots.findIndex(s=>s.id===button.dataset.reviewShot);if(index<0)return;
  returnShotId=p.shots[index].id;$('backToFinding').hidden=false;pause();showPage('stage');
  locate(before(index)+Math.min(p.shots[index].frames-1,Math.max(0,Number(button.dataset.reviewFrame))));
 };
 list.querySelectorAll('[data-viewshot]').forEach(b=>b.onclick=()=>openFromReview(+b.dataset.viewshot,false));
 list.querySelectorAll('[data-cut]').forEach(b=>b.onclick=()=>openFromReview(+b.dataset.cut,true));
 for(const [j,card] of [...list.children].entries()){
  const {s,i}=visible[j];
  if(revisionList(p,s.id).length){
   const b=document.createElement('button');b.textContent='比较 / 还原本镜';b.onclick=()=>versionDialog(s.id);card.append(b);
  }
  bind('review-'+i,v=>{snapshot();s.review=v;rev++;saveSoon();});
 }
 list.querySelectorAll('[data-repair]').forEach(b=>b.onclick=()=>{const i=+b.dataset.repair;oneDialog('revise',i);$('instruction').value=p.visualReview.rows.find(v=>v.id===p.shots[i].id).fix;});
}
function keyFramesForReview(s){
 const scene=p.sets.find(set=>set.id===s.scene),line=scene?.blocks?.find(b=>b.kind==='标线');
 const cars=s.actions.filter(a=>['汽车','赛车'].includes(p.roles.find(r=>r.id===a.actor)?.profile)),cross=[];
 if(line&&cars.length){
  // 用车头前缘相对终点线的有向距离求首次压线帧，抽查前后帧，避免高速事件落在三张缩略图之间。
  const yaw=line.yaw*Math.PI/180,nx=Math.sin(yaw),nz=Math.cos(yaw);
  for(const a of cars){const r=p.roles.find(v=>v.id===a.actor),plan=motion(p,s,a);let prior=null;
   for(let f=0;f<s.frames;f++){const t=f/Math.max(1,s.frames-1),pose=perform(a,r,s,t,plan),angle=pose.yaw*Math.PI/180;
    const front=r.height*pose.scale*1.497*(r.depthScale??1);
    const d=(pose.pos.position[0]+Math.sin(angle)*front-line.x)*nx+(pose.pos.position[2]+Math.cos(angle)*front-line.z)*nz;
    if(prior!==null&&d*prior<=0&&Math.abs(d-prior)>.0001){cross.push(f);break;}prior=d;
   }
  }
 }
 if(cross.length){const first=Math.min(...cross),last=Math.max(...cross);return [first-2,first,last,last+2].map(f=>Math.max(0,Math.min(s.frames-1,f)));}
 const at=s.events?.[0]?.at??s.prop?.at;
 return (at!=null?[at-.15,at-.02,at+.08,at+.19]:[.15,.34,.68,.87]).map(t=>Math.round(Math.max(0,Math.min(1,t))*(s.frames-1)));
}
async function auditVisual(){
 taskStep('正在采样镜头画面',{completed:0,total:p.shots.length,unit:'镜'});
 const packets=[];const off=new Stage(document.createElement('div'),{offscreen:true});off.resize(280,158);
 try{for(let begin=0;begin<p.shots.length;begin+=4){
   const batch=p.shots.slice(begin,begin+4),sheet=document.createElement('canvas');sheet.width=1400;sheet.height=batch.length*183;const g=sheet.getContext('2d');g.fillStyle='#182020';g.fillRect(0,0,sheet.width,sheet.height);
   for(let row=0;row<batch.length;row++){const i=begin+row,s=batch[row],views=[[p.shots[i-1],1],[s,0],[s,.5],[s,1],[p.shots[i+1],0]];
     for(let col=0;col<5;col++){const [v,t]=views[col];if(!v)continue;off.prepare(p,v);await off.ready;off.at(p,v,t);g.drawImage(off.r.domElement,col*280,row*183+25,280,158);}
     g.fillStyle='#eef5dd';g.font='16px sans-serif';['前镜尾',s.id+' 起',s.id+' 中',s.id+' 尾','后镜起'].forEach((txt,c)=>g.fillText(txt,c*280+6,row*183+18));
   }
   const detail=document.createElement('canvas');detail.width=1120;detail.height=batch.length*182;
   const dg=detail.getContext('2d');dg.fillStyle='#182020';dg.fillRect(0,0,detail.width,detail.height);
   for(const [row,s] of batch.entries()){
    off.prepare(p,s);await off.ready;
    for(const [col,f] of keyFramesForReview(s).entries()){
      off.at(p,s,f/Math.max(1,s.frames-1));dg.drawImage(off.r.domElement,col*280,row*182+22);
      dg.fillStyle='#eaf2ed';dg.font='14px sans-serif';dg.fillText(s.id+'  第 '+(f+1)+' / '+s.frames+' 帧',col*280+6,row*182+16);
    }
   }
   packets.push({detail:detail.toDataURL('image/jpeg',.85),image:sheet.toDataURL('image/jpeg',.82),shots:batch.map(s=>({id:s.id,name:s.name,emotion:s.emotion,intent:s.intent,entry:s.entry,exit:s.exit,source:s.source,lens:s.lens,camera:s.move,frames:s.frames,prop:s.prop,director:s.directorCard?.previs,metric:metricAudit(p,s),pose:s.actions.map(a=>({actor:a.actor,yaw:[a.start[2],a.end[2]],lean:a.lean,look:a.look,reactionDelay:a.reactionDelay,poseCues:a.poseCues})),cast:s.actions.map(a=>{const r=p.roles.find(v=>v.id===a.actor);const plan=motion(p,s,a);return {name:r.name,rule:r.rule,floating:r.float,height:r.height,action:a.action,routeMeters:plan.distance,peakMps:plan.peak,movingSeconds:plan.time};})}))});
   taskStep('正在采样镜头画面',{completed:begin+batch.length,total:p.shots.length,unit:'镜'});await sleep(0);
 }}finally{off.dispose();}
 taskStep('正在提交取样画面供 AI 复核…');const {job}=await api('visual',{packets});const rows=await poll(job,'AI 正在核对各镜实际画面');snapshot();p.visualReview={rows,stale:false,version:reviewVersion,signature:await reviewSignature(p)};productionReport=null;rev++;await saveTaskEdits(job);issues=inspect(p,thumbStage);review();status('画面审核完成，返修项可直接送入单镜修改。');
}
async function repairReviewedShots(){
   if(p.visualReview?.version!==reviewVersion||p.visualReview?.signature!==await reviewSignature(p)||p.visualReview.stale||p.visualReview.rows.length!==p.shots.length)await auditVisual();
   for(let round=1;round<=3;round++){
    const severe=p.visualReview.rows.filter(row=>row.result==='返修');if(!severe.length){status('本轮画面审片没有标为返修的镜头；建议和人工记录可在列表中查看。');return;}
    for(const [index,row] of severe.entries()){const i=p.shots.findIndex(s=>s.id===row.id);if(i<0)continue;
      const progress={completed:index,total:severe.length,unit:'镜'};
      const label='第 '+round+' 轮返修 · '+row.id;
      taskStep(label,progress);
      const ctx=contextAround('revise',i);let candidate=null,job;
      // 已确认主体出画时先按站位重建本镜机位，只动摄影机。取景仍异常才要求 AI 重新调度。
      const frameProblems=list=>list.filter(n=>n.id===row.id&&['构图','遮挡','道具构图'].includes(n.level)).length;
      const previousCount=frameProblems(issues||inspect(p,thumbStage));
      if(previousCount&&!p.shots[i].repairLocks?.camera){
        const test=clone(p);const s=test.shots[i];
        s.cameras=await api('reframe',{shot:s,roles:test.roles});
        if(frameProblems(inspect(test,thumbStage))<previousCount){candidate=s;candidate.repairNote='参考角色站位重建机位；已对照前后镜画面审片意见。';}
      }
      if(!candidate){({job}=await api('revise',{project:aiProject(),...directorContext(ctx),instruction:row.fix,photo:await contextImage(ctx)}));
        candidate=await poll(job,label,progress);}
      const test=clone(p);test.shots[i]=candidate;connectCandidate(test,i);installRevised(p.shots[i],test,i,'审片返修 · '+round,Boolean(job));snapshot();p=test;modified(true,false);
      if(job)await saveTaskEdits(job);
    }
    redraw();await auditVisual();
   }
   status(p.visualReview.rows.some(r=>r.result==='返修')?'三轮复查仍有返修项，已保留工程与证据，可继续返修。':'返修完成，复查没有高优先返修项。');
}
function exportUsesPreviousDraft(){
 if(singleShotEditor||awaitingRehearsal())return false;
 const input=inputForOutline();
 return input.script!==(p.script||'').trim()||
  (p.settingsDraft!==undefined&&input.settings!==(p.settings||'').trim());
}
function updateExportVersion(){
 $('previousDraftNotice').hidden=!exportUsesPreviousDraft();
}
function confirmExportVersion(onConfirm){
 if(!exportUsesPreviousDraft())return false;
 pause();
 dialog('新稿尚未排演','<p>当前镜头来自上一版剧本或设定。可先按新稿排演，也可明确导出当前保存的镜头。</p>'+
  '<div class="row">'+button('goRehearseDraft','前往拆剧本')+button('confirmPreviousExport','导出上一版')+'</div>');
 $('goRehearseDraft').onclick=()=>{closeDialog();showPage('script');$('scriptInput').focus();};
 $('confirmPreviousExport').onclick=()=>{closeDialog();void onConfirm();};
 return true;
}
let generationPanel=null;
// 每次只保留当前镜的一组静帧。切镜或更改画面后重新取样，迟到的渲染不能覆盖新镜头。
let packFrameCache=null,packFrameRequest=0;
async function showPackFrames(project,s){
 const ticket=++packFrameRequest,version=thumbVersion(s);
 const current=()=>ticket===packFrameRequest&&page==='generation'&&p===project&&shot()===s;
 const img=$('packStill'),hint=$('packFrameStatus'),buttons=[...$('packFrameButtons').children];
 const last=Math.max(0,s.frames-1),frameNumbers=[0,Math.round(last/2),last];
 $('packTime').textContent=(s.frames/project.fps).toFixed(2)+' 秒 · '+s.frames+' 帧';
 $('packLens').textContent=[s.scale||s.lens,s.move].filter(Boolean).join(' · ');
 const reusable=packFrameCache?.project===project&&packFrameCache.shot===s&&packFrameCache.version===version;
 if(!reusable){
  const result=(async()=>{
   if(!stage.hasWebGL)throw Error('当前浏览器无法显示三维预演');
   const off=new Stage(document.createElement('div'),{offscreen:true});
   try{
    off.resize(768,432);off.prepare(project,s);await off.ready;
    return frameNumbers.map(f=>{off.at(project,s,last?f/last:0);return off.r.domElement.toDataURL('image/jpeg',.85);});
   }finally{off.dispose();}
  })();
  packFrameCache={project,shot:s,version,result,index:1};
  img.hidden=true;hint.textContent='正在读取预演…';buttons.forEach(b=>{b.disabled=true;b.removeAttribute('aria-pressed');});
 }
 const entry=packFrameCache;
 try{
  const frames=await entry.result;if(!current())return;
  const display=i=>{entry.index=i;img.src=frames[i];img.alt=s.name+' · '+buttons[i].textContent;img.hidden=false;hint.textContent='';
   buttons.forEach((b,k)=>{b.disabled=false;b.setAttribute('aria-pressed',String(i===k));});
  };
  buttons.forEach((b,i)=>b.onclick=()=>display(i));display(entry.index);
 }catch(error){if(current()){packFrameCache=null;img.hidden=true;hint.textContent=error.message||'预演画面读取失败';}}
}
function renderGenerationPage(){
 generationPanel?.dispose();generationPanel=null;
 const s=shot(),empty=awaitingRehearsal();
 for(const id of ['generationSelector','generationWorkspace','generationResults'])$(id).hidden=empty;
 $('generationEmpty').hidden=!empty;
 $('generationBack').onclick=()=>showPage('script');
 if(empty)return;
 const picker=$('generationShot');
 picker.replaceChildren(...p.shots.map(v=>new Option(v.id+' · '+v.name,v.id,false,v.id===s.id)));
 picker.onchange=()=>{
  idx=p.shots.findIndex(v=>v.id===picker.value);who=shot().focus;frame=0;key=0;
  const url=new URL(location.href);url.searchParams.set('shot',shot().id);window.history.replaceState(null,'',url);
  activeCard();inspector();renderGenerationPage();
 };
 const project=p,scope=()=>p===project&&shot().id===s.id;
 void showPackFrames(project,s);
 const versions=p.generationVersions?.[s.id]||[];
 generationPanel=mountGenerationPack($('generationBody'),{
  project:p,shot:s,settings:p.generationPackSettings?.[s.id],
  loadPrompt:async()=>{
   const scene=set(),start=before(idx),actorIds=new Set(s.actions.map(a=>a.actor));
   // 预读文字只需要本镜的对白时间和角色参数；模型与音频本体留到导出时再用。
   const dialogue=dialogueWindow(p,start,start+s.frames).map(({clip,...line})=>line);
   const roles=p.roles.filter(r=>actorIds.has(r.id)).map(({model,...r})=>({...r,model:!!model}));
   return (await api('generation-prompt',{shot:{...s,dialogue},roles,scene:{id:scene.id,name:scene.name},propSizes:p.propSizes})).prompt;
  },
  onChange:next=>{if(scope()){(p.generationPackSettings??={})[s.id]=next;rev++;needsUnloadWarning=true;saveSoon();}},
  onExport:async options=>{
   if(!scope())throw Error('当前镜头已切换，请重新打开。');
   const sourceRevision=await reviewSignature(p);
   if(!scope())throw Error('镜头已切换。');
   await exportFilm(true,{pack:{...options,projectId:projectId||'',episodeId:episodeId||'',sourceRevision}});
  }
 });
 const links=$('generationVersions');links.replaceChildren();
 for(const version of versions.slice().reverse()){
  if(!localPackUrl(version.url))continue;
  const row=document.createElement('div');row.className='packVersionRow';
  const title=document.createElement('strong');title.textContent=version.label;row.append(title);
  const a=document.createElement('a');a.href=version.url;a.download='';a.textContent='下载 ZIP';a.setAttribute('aria-label','下载'+version.label+'镜头包');
  if(localPackUrl(version.promptUrl)){
   const read=document.createElement('button');read.type='button';read.textContent='提示词';read.setAttribute('aria-label','查看'+version.label+'提示词');
   read.onclick=async()=>{
    try{const response=await fetch(version.promptUrl);if(!response.ok)throw Error('未找到该版本的提示词。');
     const text=await response.text();if(scope()&&page==='generation')dialog('生成提示词 · '+version.label,'<pre style="white-space:pre-wrap">'+esc(text)+'</pre>');
    }catch(e){status(e.message);}
   };row.append(read);
  }
  row.append(a);links.append(row);
 }
 if(!links.childElementCount)links.textContent='本镜还没有导出记录。';
 $('generationTakes').onclick=async()=>{
  try{
   await openShotTakes({project:p,shotId:s.id,projectId,episodeId,versions,token:()=>token,currentSourceRevision:await reviewSignature(p),
    commit:async(id,takes)=>{
     if(!scope()||id!==s.id)throw Error('镜头已切换，请重新打开回片。');
     snapshot();(p.generationTakes??={})[id]=takes;rev++;await saveNow();
    }});
  }catch(error){status(error.message);}
 };
}
function localPackUrl(value){
 if(typeof value!=='string'||!/^\/generation-(pack|prompt)\//.test(value))return false;
 const target=new URL(value,location.origin);
 return target.origin===location.origin&&/^\/generation-(pack|prompt)\/[^/]+\/[^/]+$/.test(target.pathname);
}
function recordGenerationPack(res){
 if(!localPackUrl(res.generationPackUrl)||!p.shots.some(s=>s.id===res.generationShotId))return;
 const versions=(p.generationVersions??={})[res.generationShotId]??=[];
 const previous=versions.find(v=>v.revision===res.generationRevision);
 const entry={revision:res.generationRevision,sourceRevision:res.sourceRevision,url:res.generationPackUrl,preview:res.generationPreviewUrl,
  label:previous?.label||'版本 '+(versions.length+1)};
 if(localPackUrl(res.generationPromptUrl))entry.promptUrl=res.generationPromptUrl;
 if(previous)Object.assign(previous,entry);else versions.push(entry);
 rev++;needsUnloadWarning=true;saveSoon();if(page==='generation')renderGenerationPage();
}
function showExportResult(res){
 lastOut=res.path;recordGenerationPack(res);
 if(localPackUrl(res.generationPackUrl)){
  dialog('生成用镜头包已就绪','<p>'+esc(res.generationShotId)+' · '+res.total+' 帧 · 24 fps</p><div class="row"><a download href="'+esc(res.generationPackUrl)+'">下载镜头包 ZIP</a>'+button('reveal','打开导出文件夹')+'</div>');
  $('reveal').onclick=()=>api('reveal',{path:res.path});status('镜头包已导出。');return;
 }
 dialog('参考包已导出',(res.preview?'<video id="finalPlayback" controls playsinline preload="metadata" style="width:100%;max-height:54vh;background:#111" src="'+esc(res.preview)+'"></video>':'')+
  '<p>'+res.shots+' 段视频 · '+res.total+' 帧 · 24 fps</p><p>'+esc(res.review?.accepted?'六项复核通过':'工作预览 · '+reviewSummaryLabel(res.review))+'</p>'+
  (res.warnings||[]).map(line=>'<p class="warn">'+esc(line)+'</p>').join('')+'<p class="hint">'+esc(res.path)+'</p><p>用「Seedance参考」里的 MP4 和同名提示词。达芬奇导入「时间线.xml」。</p><div class="row">'+button('reveal','打开导出文件夹')+'</div>');
 $('reveal').onclick=()=>api('reveal',{path:res.path});status('导出完成。');
}
async function renderBinary(route,bytes){
 const response=await fetch('/api/'+route,{method:'POST',headers:{'X-Studio-Token':token},body:bytes});
 if(!response.ok)throw Error((await response.json()).error);
}
async function runExportWorker(job){
 let cancelled=false;
 try{
  const {project,audioProject,audioIndex}=await api('export-worker-read',{job});
  const renderApi=(route,data)=>api(route,route==='begin'?{...data,exportWorkerID:job}:data);
  const value=await renderMedia(project,{api:renderApi,binary:renderBinary,audioProject,audioIndex,stopped:()=>cancelled,
   update:async(text,detail)=>{cancelled=(await api('export-worker-progress',{job,progress:{text,...detail}})).cancelled;}});
  // 旧服务需通过浏览器回执收尾。新版服务会在最终文件写好时直接完成后台任务。
  if(value.workerCompleted)return;
  value.warnings=[...new Set(project.shots.flatMap(s=>groundOverlaps(project,s)))];
  await api('export-worker-finish',{job,value});
 }catch(error){await api('export-worker-finish',{job,error:error.message}).catch(()=>{});}
}
async function exportFilm(single=false,{overlapAccepted=false,previousAccepted=false,pack=null}={}){
 if(!stage.hasWebGL)return status('浏览器不支持 WebGL，无法导出视频。');
 if(busy)return;
 if(!previousAccepted&&confirmExportVersion(()=>exportFilm(single,{previousAccepted:true,pack})))return;
 const selectedShots=single===true?[shot()]:p.shots;
 const surfaceWarnings=[...new Set(selectedShots.flatMap(s=>groundOverlaps(p,s)))];
 if(surfaceWarnings.length&&!overlapAccepted){
  dialog('发现地面重叠',surfaceWarnings.map(line=>'<p class="warn">'+esc(line)+'</p>').join('')+button('confirmOverlapExport','仍然导出预览'));
  $('confirmOverlapExport').onclick=()=>{closeDialog();void exportFilm(single,{overlapAccepted:true,previousAccepted,pack});};return;
 }
 pause();busy=true;thumbToken++;abortExport=false;const project=clone(p),exportRevision=rev;
 // 历史包设置与回片仅供编辑界面使用。渲染快照只携带这次选中的参考素材。
 for(const key of ['generationVersions','generationTakes','generationPackSettings','generationPack'])delete project[key];
 if(pack)project.generationPack=pack;
 const wholeAudio=single===true&&p.audioMode!=='dialogue-only'&&!pack?clone(p):project;
 if(pack)project.audioMode='dialogue-only';
 const audioIndex=wholeAudio===project?0:idx;
 let job;
 if(single===true){const selected=project.shots[idx];
   if(project.sets.find(v=>v.id===selected.scene)?.crowds?.length)selected.crowdStartFrame??=before(idx);
   for(const a of selected.actions){const m=motion(p,shot(),shot().actions.find(v=>v.actor===a.actor));a.entryMps=m.entry;a.exitMps=m.exit;}
   selected.entryDamage=(set().blocks||[]).filter(b=>eventState(p,shot(),b.name,-1,'损坏')).map(b=>b.name);
   selected.entrySignals=Object.fromEntries([
    ...(set().blocks||[]).filter(isSignalFixture).map(b=>[b.name,signalState(p,shot(),b.name,-1)]),
    ...p.roles.filter(r=>r.signal).map(r=>[r.name,signalState(p,shot(),r.name,-1,'off')])
   ]);
   selected.dialogue=dialogueWindow(p,before(idx),before(idx)+selected.frames);project.shots=[selected];project.title+=' · '+project.shots[0].id;delete project.visualReview;}
 for(const s of project.shots){if(isSignalTransfer(p,s))s.communicationSignal=true;else delete s.communicationSignal;}
 startProgress('导出调度参考','正在准备渲染…','<p class="hint">每镜生成干净 MP4 和中文提示词，同时保留达芬奇 XML 与 MOV。</p><button id="cancelExport">取消本次导出</button>');
 const cancel=$('cancelExport');
 cancel.onclick=async()=>{abortExport=true;cancel.disabled=true;if(job)await api('export-worker-cancel',{job}).catch(()=>{});};
 try{
  project.productionReview=await verifyProduction(false,selectedShots===p.shots?p.shots:selectedShots);
  if(abortExport)throw Error('已取消本次导出。');
  if(inEpisode){
   const accepted=await api('export-job',{project,audioProject:wholeAudio===project?undefined:wholeAudio,audioIndex,warnings:surfaceWarnings});
   job=accepted.job;
  }
  if(job&&abortExport)await api('export-worker-cancel',{job}).catch(()=>{});
  const res=job?await poll(job,'正在启动后台渲染…'):await renderMedia(project,
   {api,binary:renderBinary,update:(text,progress)=>{if(progress.phase==='finishing')cancel.disabled=true;taskStep(text,progress);},
    stopped:()=>abortExport,audioProject:wholeAudio,audioIndex});
  lastExportRevision=single===true?null:exportRevision;
  showExportResult({...res,warnings:surfaceWarnings});
 }catch(e){
  if(e.backgrounded){closeDialog();status(e.message);}
  else{dialog('导出结束','<p>'+esc(e.message)+'</p>');status(e.message);}
 }finally{stopProgress();busy=false;scheduleThumbs();}
}
const collectSceneReferences=createSceneReferences({renderer(){
 const off=new Stage(document.createElement('div'),{offscreen:true});off.resize(400,225);
 return {async image(project,shot){
  off.prepare(project,shot);await off.ready;off.at(project,shot,.5);
  return off.r.domElement.toDataURL('image/jpeg',.78);
 },dispose(){off.dispose();}};
}});
function sceneLibrary(){return collectSceneReferences(p,shot(),{webgl:stage.hasWebGL});}
function wirePreviewSize(){
 const panel=$('stagePage'),button=$('expandPreview');
 const clean=$('cleanPreview');let pure=false;
 clean.onclick=()=>{
  pure=!pure;clean.setAttribute('aria-pressed',String(pure));panel.classList.toggle('cleanPreview',pure);draw();
 };
 let enteredFullscreen=false;
 function setExpanded(on){
  panel.classList.toggle('previewExpanded',on);
  button.setAttribute('aria-pressed',String(on));
  button.innerHTML=icon(on?'shrinkPreview':'expandPreview');
  button.title=shortcutTitle(button.id,on?'还原预览 · Esc':'放大画面，保留时间线');
  button.setAttribute('aria-label',on?'还原预览':'放大预览');
 }
 async function restore(){
  setExpanded(false);
  if(enteredFullscreen && document.fullscreenElement===document.documentElement)await document.exitFullscreen();
  button.focus({preventScroll:true});
 }
 button.onclick=async()=>{
  if(panel.classList.contains('previewExpanded'))return restore();
  setExpanded(true);
  // 浏览器允许时使用真正的全屏。内嵌窗口若禁用全屏，仍可在窗口内放大。
  if(document.fullscreenEnabled && !document.fullscreenElement){
   try{await document.documentElement.requestFullscreen();enteredFullscreen=true;}catch{}
  }
 };
 document.addEventListener('fullscreenchange',()=>{
  if(enteredFullscreen && !document.fullscreenElement){
   enteredFullscreen=false;
   setExpanded(false);
   button.focus({preventScroll:true});
  }
 });
 document.addEventListener('keydown',event=>{
  if(!event.isComposing && !event.defaultPrevented && event.key==='Escape' && panel.classList.contains('previewExpanded') && !$('dialog').open){
   event.preventDefault();restore();
  }
 });
}
function wire(){
 setIcons();describeShortcuts();enableToolHints();
 $('cinemaLibraryEntry').onclick=()=>openCinemaLibrary(dialog,api);
 $('shortcutHelp').onclick=()=>{if(!busy)dialog('排镜快捷键',shortcutList({singleShot:singleShotEditor,partial:partialDesk?.visible}));};
 const workButton=$('workTasks');
 workButton.hidden=!inEpisode;
 workButton.onclick=()=>{if(!busy)void savedTasks();};
 $('reviewScript').onclick=()=>{showPage('script');$('scriptInput').focus();};
 $('reviewFilter').onclick=e=>{const btn=e.target.closest('[data-scope]');if(btn){reviewScope=btn.dataset.scope;review();}};
 $('backToFinding').onclick=returnToReview;
 initWorkspaceLayout();queueSequenceView=initBoardView({reveal:revealClip,scheduleThumbs,timeX:(i,t)=>(before(i)+p.shots[i].frames*t)*pixelsPerFrame,playheadX:()=>64+(before(idx)+frame)*pixelsPerFrame,onBrowse:()=>{if(playing)browsingDuringPlayback=true;},onFollow:()=>{browsingDuringPlayback=false;}});
 if(inEpisode){
  $('localRulesLabel').textContent='本集补充设定';
  const opener=$('scriptProjectRules');opener.hidden=false;
  opener.onclick=async()=>{
   try{
    const listing=await api('library');
    const meta=listing.projects.find(m=>m.id===projectId&&!m.trash);if(!meta)throw Error('项目已移入回收站');
    projectMeta=meta;directorSheet();dialog('项目设定','');
    projectRulesForm($('dlgBody'),meta,async values=>{
     projectMeta=await api('library',{op:'rules',project:projectId,version:meta.version,...values});
     directorSheet();status('项目设定已保存。下一次拆镜会读取新版设定。');
    },closeDialog);
   }catch(e){status(e.message);}
  };
 }
 async function leaveEditor(destination){
  if(busy||$('brandHome').disabled)return;
  $('brandHome').disabled=$('libraryBack').disabled=true;
  try{
   pause();
   if(partialDesk?.visible&&rev===0){
    // 独立只读排演没有产生编辑，不把初始化后的占位工程再写回磁盘。
    location.assign(destination);return;
   }
   // 等服务器确认写盘再离开。保存过程中若仍有新的编辑，把最后一次也写进去。
   let savingRevision;
   do{
    p.workspaceView={shot:shot().id,frame};savingRevision=rev;
    await saveNow();
   }while(savingRevision!==rev);
   location.assign(destination);
  }catch(e){
   $('brandHome').disabled=$('libraryBack').disabled=$('singleShotEntry').disabled=false;
   status('保存失败，已留在本页。请核对保存结果，或下载本页草稿。'+e.message);
  }
 }
 $('brandHome').onclick=()=>leaveEditor('/');
 $('libraryBack').onclick=()=>leaveEditor(inEpisode?'/?project='+projectId:'/');
 $('singleShotEntry').onclick=()=>leaveEditor('/?single=1');
 $('coverHere').hidden=!inEpisode;
 $('themeChoice').value=document.documentElement.dataset.theme;
 $('themeChoice').onchange=()=>changeTheme($('themeChoice').value);
 const menus=[$('projectMenu'),$('reviewAdvanced')];
 document.addEventListener('click',event=>{
  for(const menu of menus)if(menu.open&&!menu.contains(event.target))menu.open=false;
  if(menus.some(menu=>menu.open&&menu.querySelector('div').contains(event.target)&&event.target.closest('button')))for(const menu of menus)menu.open=false;
 });
 document.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  const menu=menus.find(item=>item.open&&item.contains(event.target));
  if(menu){event.preventDefault();menu.open=false;menu.querySelector('summary').focus();}
 });

 $('deliveryChecklist').onclick=()=>{
  const input=inputForOutline(),hasCurrentShots=!awaitingRehearsal()&&p.script?.trim()===input.script&&
    (p.settings||'').trim()===input.settings;
  const rows=deliveryChecklist({script:!!input.script,plan:!!currentPlan()?.cards?.length,
    shots:hasCurrentShots?p.shots.length:0,review:hasCurrentShots?productionReport:null,
    webgl:stage.hasWebGL,exported:lastExportRevision===rev});
  const caption={ok:'已有',next:'待做',unknown:'待核验',blocked:'这里不可用'};
  const sectionNames={script:'拆剧本',stage:'排镜头',review:'审片',preflight:'导出前检查'};
  dialog('当前工程验收清单','<ol class="deliveryChecklist">'+rows.map(row=>'<li><div><b>'+esc(row.label)+'</b><small class="checkState-'+row.state+'">'+caption[row.state]+'</small></div><p>'+esc(row.message)+'</p><button type="button" data-check-section="'+row.section+'">'+sectionNames[row.section]+'</button></li>').join('')+'</ol>');
  for(const action of $('dlgBody').querySelectorAll('[data-check-section]'))action.onclick=()=>{
   const where=action.dataset.checkSection;closeDialog();
   if(where==='preflight')$('exportPreflight').click();else showPage(where);
  };
 };
 $('exportPreflight').onclick=()=>{
  const check=clone(p),previous=exportUsesPreviousDraft();
  const version=previous?'<p class="warn">新稿尚未排演，以下检查的是上一版镜头。</p>':'';
  dialog('导出前检查',version+'<p role="status" id="preflightText">正在核对镜头总帧、对白与剪点…</p>');
  const message=$('preflightText');
  void api('export-preflight',check,AbortSignal.timeout(8000)).then(result=>{
   message.textContent='输入通过：'+result.shots+' 镜，'+result.frames+' 帧，'+result.dialogue+' 句已备对白。'+
    (stage.hasWebGL?'实际文件和 XML 将在渲染后再检查。':'当前浏览器不支持 WebGL，实际文件与 XML 尚未生成。');
   for(const warning of new Set(check.shots.flatMap(s=>groundOverlaps(check,s)))){
    const line=document.createElement('p');line.className='warn';line.textContent=warning;message.after(line);
   }
  }).catch(error=>{message.textContent='暂不能导出：'+error.message;});
 };
 $('copyFrameLink').disabled=!inEpisode;
 $('copyFrameLink').onclick=async()=>{
  if(!inEpisode)return;
  const id=shot().id,localFrame=frame,panel=tab;
  const url=new URL(location.href);url.searchParams.set('page','stage');url.searchParams.delete('actor');
  url.searchParams.set('shot',id);url.searchParams.set('frame',String(localFrame));url.searchParams.set('panel',panel);
  try{await saveNow();}catch(e){return status('本机镜头位置尚未保存：'+e.message);}
  try{
   await navigator.clipboard.writeText(url.href);
   status('已复制本机的 '+id+' · 第 '+localFrame+' 帧链接。');
  }catch{
   dialog('本机镜头位置',field('仅本机工作台可打开','frameUrl',url.href,'url','readonly'));
   $('frameUrl').focus();$('frameUrl').select();
  }
 };
 $('previewDiagnostics').onclick=()=>{
  const state=stage.previewMetrics();
  const text=state?'收到 '+state.requested+' 次画面更新，实际绘制 '+state.drawn+' 次，合并 '+state.coalesced+' 次。':
   '当前浏览器没有可用 WebGL，不能测量实际三维画面或 GPU 速度。';
  dialog('工作台预览诊断','<p>'+esc(text)+'</p><p class="hint">排镜可见时才提交画面。同一次刷新内拖动与更新会合并；导出画质和取样与预览计数分开。</p>');
 };
 $('coverHere').disabled=!inEpisode;
 $('coverHere').onclick=async()=>{try{
  const off=new Stage(document.createElement('div'),{offscreen:true});let image;
  try{off.resize(320,180);off.prepare(p,shot());await off.ready;off.at(p,shot(),frame/Math.max(1,shot().frames-1));image=off.r.domElement.toDataURL('image/jpeg',.8);}finally{off.dispose();}
  const {meta}=await api('library',{op:'read',project:projectId,episode:episodeId});
  projectMeta=await api('library',{op:'cover',project:projectId,version:meta.version,image});status('已设为项目封面');
 }catch(e){status(e.message);}};
 $('findShot').oninput=shotIndex;
 $('indexRows').onclick=e=>{const b=e.target.closest('[data-jump]');if(b){choose(+b.dataset.jump);revealClip();}};
 $('indexToggle').onclick=()=>{
  const open=$('stagePage').classList.toggle('showIndex');
  $('indexToggle').setAttribute('aria-expanded',String(open));
  if(open)indexSelection();
 };
 $('compactSettings').onclick=()=>{
  const open=$('stagePage').classList.toggle('mobileEditing');
  $('compactSettings').setAttribute('aria-expanded',String(open));
  $('compactSettings').textContent=open?'收起参数':'参数';
 };
 wirePreviewSize();

 const menu=$('projectMenu');
 // 点击菜单命令或外部位置后收起，键盘 Esc 可回到工程入口。
 menu.addEventListener('click',e=>{if(e.target.closest('button'))menu.open=false;});
 document.addEventListener('pointerdown',e=>{if(menu.open&&!menu.contains(e.target))menu.open=false;});
 menu.addEventListener('keydown',e=>{if(e.key==='Escape'){menu.open=false;menu.querySelector('summary').focus();}});

 $('bridge').onclick=()=>{
  pause();const version=clone(p),scene=shot().scene;
  const locks=p.shots.filter(s=>s.scene===scene&&(s.repairLocks?.camera||s.repairLocks?.acting)).length;
  const n=bridgeCuts(version,scene);
  if(n){snapshot();p=version;modified();redraw();}
  status((n?'已接顺本场的 '+n+' 处状态，可撤销。':'本场未做自动修改。')+
   (locks?'已保留 '+locks+' 镜的锁定内容，仍可连看核对。':''));
  const i=idx===0?1:idx;if(i<p.shots.length&&p.shots[i-1].scene===p.shots[i].scene){const cut=before(i);locate(Math.max(0,cut-24));if(stage.hasWebGL)play(cut+23);}
 };
 $('examples').onclick=()=>{
  const titles=['一掌与十米 · 十人变身','越过矮台 · 助跑落地','最后一分 · 双人竞技','并线 · 高速追拍','留一盏灯 · 四人慢对白','门后的钥匙 · 静转追赶','灯塔值夜人 · 登场与收尾','过闸 · 有声高速追逐','追铃 · 人物冲刺'];
  dialog('打开样片',[9,7,8,0,1,2,3,4,5,6].map(i=>'<button class="exampleChoice" data-example="'+(i+1)+'">'+esc(titles[i])+'</button>').join('')+'<small>打开后可撤销，或先保存当前工程。</small>');
  $('dlgBody').querySelectorAll('[data-example]').forEach(b=>b.onclick=async()=>{try{const r=await fetch('/examples/'+b.dataset.example.padStart(2,'0')+'.json');if(!r.ok)throw Error('样片读取失败');loadProject(validate(await r.json()));closeDialog();showPage(b.dataset.example==='10'?'script':'stage');}catch(e){status(e.message);}});
 };

 drawMap=floorplan($('mapCanvas'),{get:()=>({project:p,shot:shot(),key,selected:who,selectedBlock:tab==='set'?blockId:null,mapFocus}),select:hit=>{
  if(hit.kind==='actor')who=hit.id;
  if(hit.kind==='block'){
   blockId=hit.id;
   if(tab!=='set')document.querySelector('[data-tab="set"]').click();else inspector();
   $('blockChoice')?.scrollIntoView({block:'nearest'});
  }
 },commit:(h,dx,dz)=>edit(()=>{
   if(h.kind==='actor'){const a=shot().actions.find(a=>a.actor===h.id);const e=key?'end':'start';a[e][0]+=dx;a[e][1]+=dz;}
   if(h.kind==='block'){const b=sceneBlocks(set(),shot()).find(b=>b.id===h.id);if(b){b.x+=dx;b.z+=dz;}}
   if(h.kind==='bend'){const s=shot();s.cameraBend??=initialBend(s);s.cameraBend[0]+=dx;s.cameraBend[2]+=dz;manualCameraMove(s);}
   if(h.kind==='camera'){manualCameraMove(shot());const cam=shot().cameras[key];cam.eye[0]+=dx;cam.eye[2]+=dz;}
 })});
 $('mapToggle').onclick=()=>{if($('stagePage').classList.contains('mobileEditing'))$('compactSettings').click();setMap(!mapOn);inspector();};
 const mute=$('mute');
 function paintAudioToggle(){
  mute.innerHTML=icon(muted?'speakerOff':'speakerOn');
  const label=muted?'开启声音':'静音';
  mute.title=shortcutTitle(mute.id,label);
  mute.setAttribute('aria-label',label);mute.setAttribute('aria-pressed',String(muted));
 }
 mute.onclick=()=>{muted=!muted;player.mute(muted);paintAudioToggle();};paintAudioToggle();
 $('dismiss').onclick=closeDialog;$('dialog').addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 $('play').onclick=()=>play();
 $('loopShot').onclick=()=>{
  loopSelectedShot=!loopSelectedShot;
  $('loopShot').setAttribute('aria-pressed',String(loopSelectedShot));
  $('play').title=shortcutTitle('play',(loopSelectedShot?'循环选中镜头':'顺序播放')+' / 暂停');
  if(playing&&(playingLoop||singleStop===null))startPlayback();
 };
 $('previous').onclick=()=>choose(0);$('next').onclick=()=>choose(p.shots.length-1);$('seek').oninput=e=>{pause();setMode('navigate');locate(+e.target.value);};
 $('undo').onclick=()=>restore(history,future);$('redo').onclick=()=>restore(future,history);$('guides').onclick=()=>{const guide=$('guide');guide.hidden=!guide.hidden;$('guides').setAttribute('aria-pressed',String(!guide.hidden));};
 // Sortable 只排序镜卡；间隙按钮和改时长的右边缘保留自己的操作。
 const systemMotion=()=>getComputedStyle(document.documentElement);
 const sortMotion=()=>parseFloat(systemMotion().getPropertyValue('--ui-swap'))||0;
 const sorter=Sortable.create($('rail'),{draggable:'.clip',filter:'.edge,.between,button,.clipPalette',preventOnFilter:false,direction:'horizontal',animation:sortMotion(),easing:systemMotion().getPropertyValue('--ui-ease').trim(),delay:150,delayOnTouchOnly:true,ghostClass:'dropGhost',
  onEnd:e=>{if(e.oldDraggableIndex!==e.newDraggableIndex)moveClip(e.oldDraggableIndex,e.newDraggableIndex);}
 });
 reducedMotion.addEventListener('change',()=>sorter.option('animation',sortMotion()));
 $('dupClip').onclick=copyClip;$('dropClip').onclick=removeClip;$('leftClip').onclick=()=>moveClip(idx,idx-1);$('rightClip').onclick=()=>moveClip(idx,idx+1);
 $('insert').onclick=()=>oneDialog('insert',idx+1);$('save').onclick=()=>{download(p.title+'.分镜工程.json',p);status('已下载可编辑工程，含场景资产和镜头参数。');};
 $('open').onclick=()=>$('file').click();$('file').onchange=async()=>{const f=$('file').files[0];$('file').value='';if(!f)return;try{const loaded=validate(JSON.parse(await f.text()));loadProject(loaded);showPage(page,false);status('已打开 '+loaded.title);}catch(e){status(e.message);}};
 $('export').onclick=()=>exportFilm(singleShotEditor);$('cutScroller').onscroll=scheduleThumbs;
 $('newMixTrack').onclick=()=>{
  const names=[...(p.dialogueTracks||[]),...p.shots.flatMap(s=>(s.dialogue||[]).map(l=>l.track||l.speaker))];
  let n=1;while(names.includes('对白 '+n))n++;
  dialog('添加对白轨道',field('轨道名称','mixTrackName','对白 '+n,'text','maxlength="40"')+button('createMixTrack','添加'));
  $('createMixTrack').onclick=()=>{const name=$('mixTrackName').value.trim();if(!name||names.includes(name)){status('请输入新的轨道名称');return;}closeDialog();edit(()=>{p.dialogueTracks??=[];p.dialogueTracks.push(name);},{visual:false,retime:false});};
  $('mixTrackName').focus();$('mixTrackName').select();
 };
 $('audioSnap').onclick=()=>{const b=$('audioSnap');b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));};
 $('foldVoices').onclick=()=>{const v=$('voiceTrack');v.hidden=!v.hidden;$('foldVoices').setAttribute('aria-expanded',String(!v.hidden));
  if(!v.hidden)enterSurface(v);else if(!$('voiceEditPanel').hidden)clearVoiceSelection();
 };
 $('audioHeight').oninput=e=>$('stagePage').style.setProperty('--audio-height',e.target.value+'px');
 $('timelineZoom').onchange=()=>{rail();draw();revealClip();};
 let knownWidth=0;
 const resizeRail=new ResizeObserver(([entry])=>{
  const width=Math.round(entry.contentRect.width);
  if(!width||width===knownWidth)return;
  knownWidth=width;
  // 分栏或滚动条变宽时，只在每帧像素数变化后重排，保留指针下面的镜头按钮。
  if(p&&timelineScale()!==pixelsPerFrame){rail();draw();}else scheduleThumbs();
 });
 resizeRail.observe($('cutScroller'));
 $('autoRepair').onclick=()=>working('自动返修并复查',repairReviewedShots);
 async function reviewAndExport(previousAccepted=false){
   if(busy)return;
   if(!previousAccepted&&confirmExportVersion(()=>reviewAndExport(true)))return;
   let accepted=false;
   await working('审片并导出',async()=>{
     let report=await verifyProduction(true);
     if(!report.accepted){await repairReviewedShots();report=await verifyProduction(true);}
     accepted=report.accepted;review();
     if(!accepted){$('productionChecks').open=true;status(reviewSummaryLabel(report)+'。点镜号可查看证据。');}
   });
   if(accepted)await exportFilm(false,{previousAccepted});
 }
 $('reviewExport').onclick=()=>reviewAndExport();
 $('visual').onclick=()=>working('AI 看画面审片',auditVisual);
 $('clearance').onclick=()=>working('正在逐帧查穿模',async()=>{
  const report=await verifyProduction(true),q=lastClearance.data;
  const contacts=report.shots.flatMap(s=>s.groups.filter(g=>g.kind==='contact').map(g=>({shot:s,group:g})));
  review();
  const box=$('clearRows');box.innerHTML='<h3>穿模复核</h3><p class="hint">'+q.frames+' 帧 · '+contacts.length+' 段待核相交 · '+q.rows.length+' 条原始记录。'+esc(q.uncovered.join('、'))+(q.uncovered.length?'需画面复查。':'')+'</p>';
  if(Object.keys(q.sandContacts).length){const info=document.createElement('p');info.className='hint';info.textContent='剧情入沙深度 · '+Object.entries(q.sandContacts).map(([name,m])=>name+' '+Math.round(m*100)+' 厘米').join(' / ');box.append(info);}
  for(const {shot,group} of contacts){
   const b=document.createElement('button');b.textContent=shot.id+' · '+groupTitle(shot,group);
   b.onclick=()=>{choose(p.shots.findIndex(s=>s.id===shot.id),true);frame=group.start;draw();};box.append(b);
  }
 });
 $('check').onclick=()=>working('逐镜检查六项与穿模',async()=>{await verifyProduction(true);review();});
 document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{if(page!==b.dataset.page)showPage(b.dataset.page);});
 document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{
  if(tab===b.dataset.tab&&$('voiceEditPanel').hidden)return;
  clearVoiceSelection();tab=b.dataset.tab;setMode('navigate');inspector();enterSurface($('inspector'));draw();
  const url=new URL(location.href);url.searchParams.set('panel',tab);window.history.replaceState(null,'',url);
 });
 for(const id of ['scriptInput','rulesInput'])$(id).oninput=()=>applyTextBackup({script:$('scriptInput').value,settings:$('rulesInput').value});
 window.addEventListener('beforeunload',event=>{
  if(needsUnloadWarning){event.preventDefault();event.returnValue='';}
 });
 $('planShots').onclick=()=>{outlineStarted=true;updateDirectorActions();return runOutline(inputForOutline());};
 $('openPreparedShots').onclick=()=>showPage('stage');
 $('verifySave').onclick=()=>void verifySave().catch(error=>status(error.message));
 $('saveLocalDraft').onclick=()=>{download((p.title||'工程')+'-本页修改.json',p);status('已下载本页草稿。');};
 $('scriptPage').addEventListener('keydown',event=>{
  if(!event.target.matches('#scriptInput,#rulesInput'))return;
  handleFlowShortcut(event,$($('scriptPage').dataset.primaryAction));
 });
 function split(manual,existingJob=null){
  const script=$('scriptInput').value.trim(),settings=projectSettings($('rulesInput').value.trim());if(!script)return status('请输入剧本。');
  const persistent=durableRehearsal&&inEpisode&&!manual;
  return working(manual?'逐行建镜':'按导演单排演',async(progressHost)=>{
   const plan=currentPlan(),sourcePlan=clone(p.planDraft),localSettings=$('rulesInput').value.trim();
   if(!manual&&!plan)throw Error('请先生成导演单');
   const submittedRevision=rev;
   let job=existingJob,refs=null;
   if(!job){
    if(persistent){taskStep('正在保存排演依据…');await saveNow();}
    if(!manual)taskStep('正在读取布景资料…');
    refs=manual?null:await sceneLibrary();const library=refs?.refs??[];
    if(persistent&&rev!==submittedRevision)throw Error('排演提交前作品已修改。新草稿已保留，请按当前版本重新排演。');
    taskStep('正在向工作台提交排演…',{detail:refs?sceneReferenceSummary(refs):''});
    ({job}=await api('split',{script,settings,manual,library,project:projectId,episode:persistent?episodeId:undefined,
     localSettings,rulesVersion:projectMeta?.rulesVersion,outline:manual?null:plan}));
    if(persistent&&rehearsalIssue?.plan===plan){
     rehearsalIssue=null;directorSheet();status('已开始继续排演，可查看当前阶段和已完成的镜头。');
    }
   }
   // 模型已接单、剧本已保存，此时离开作品也不会取消排演;重新进入会接回同一任务。
   let background;
   if(refs){
    const prep=document.createElement('p');prep.className='hint taskReferenceTiming';
    prep.textContent=sceneReferenceSummary(refs);progressHost.append(prep);
   }
   if(persistent){
    background=document.createElement('a');background.className='taskBackground';
    background.href='/?project='+encodeURIComponent(projectId);
    background.textContent='返回项目，后台继续排演';
    progressHost.append(background);
    if(page==='stage')void partialDesk?.enter(true);
    if(partialSupported){
     const preview=document.createElement('button');preview.type='button';preview.dataset.partialPreview='';preview.className='taskBackground';
     preview.textContent='查看已排演镜头';
     preview.onclick=()=>{
      showPage('stage');void partialDesk?.enter(true,true);
      if($('rehearsalDockToggle').getAttribute('aria-expanded')==='true')$('rehearsalDockToggle').click();
     };
     progressHost.append(preview);
    }
   }
   const fresh=validate(await poll(job,manual?'正在逐行建镜':'正在按导演单安排人物和机位'));
   background?.remove();
   const preserveEdits=async()=>{
    if(!persistent||rev===submittedRevision)return;
    await saveNow();
    throw Error('排演期间作品已修改。新草稿已保留，后台结果未覆盖；确认当前版本后可以重新排演。');
   };
   await preserveEdits();
   for(const set of fresh.sets){
    const ref=p.sets.find(v=>v.name.trim()===set.name.trim()&&(v.assets.length||v.blocks?.length));
    if(ref){
     set.kind=ref.kind;
     set.blocks=[...clone(ref.blocks||[]),...(set.blocks||[]).filter(b=>!ref.blocks?.some(v=>v.name===b.name))];
     set.assets=clone(ref.assets);set.pieceScales=clone(ref.pieceScales||{});
    }
   }
   if(!manual){
    taskStep('正在检查取景与镜头衔接',{completed:0,total:fresh.shots.length,unit:'镜'});
    fresh.planDraft=sourcePlan;bridgeCuts(fresh);conform(fresh,{recordInitial:true,bindDirectorWindows:true});
    fresh.coverageReview=await coverage(fresh,thumbStage,{firstRehearsal:true,onProgress:(completed,total,id)=>taskStep('正在检查取景与镜头衔接',{completed,total,unit:'镜',detail:'当前镜头 '+id})});
   }
   if(inEpisode){fresh.scriptDraft=$('scriptInput').value;fresh.settingsDraft=$('rulesInput').value;fresh.title=p.title;fresh.audioMode='dialogue-only';}
   await preserveEdits();
   taskStep('正在保存排演后的镜头…');
   if(persistent){
    // 模型交回的镜头和浏览器实算的取景检查一起提交。后台对照启动时的作品，防止覆盖其他窗口的编辑。
    fresh.rehearsalJob=job;
    let saved;
    const payload={job,project:projectId,episode:episodeId,data:fresh};
    // 回执可能在工程已经写好后丢失。只按原任务号核对保存结果，避免重新向 AI 提交排演。
    for(let attempt=1;!saved;attempt++){
     try{saved=await api('rehearsal-commit',payload,AbortSignal.timeout(20000));}
     catch(e){
      if(!(e instanceof TypeError||e.name==='TimeoutError'))throw e;
      if(attempt>=4)throw Error('暂时无法确认工程是否已保存。排演结果已存入后台记录，重新打开本作品即可接回。');
      taskStep('排演已完成，正在重新确认保存结果',{detail:'等待本机工作台回应 · 第 '+attempt+' 次重连'});
      await new Promise(resolve=>setTimeout(resolve,attempt*1000));
     }
    }
    draftRevision=saved.revision;
    if(rev!==submittedRevision){
     // 提交后还继续编辑时，新工程只保存在后台；本页草稿优先，另存排演结果供核对。
     await saveNow();
     throw Object.assign(Error('镜头已生成，但仍有刚录入的修改。当前编辑已保留，可另存这次排演的镜头。'),{rehearsalDownload:saved.data||fresh});
    }
    loadProject(saved.data||fresh,'生成时');clearTimeout(autoTimer);$('saved').textContent='已自动保存';
   }else{loadProject(fresh,'生成时');await saveNow();}
   rehearsalIssue=null;if(!persistent||page==='script')showPage('script');else{void partialDesk?.enter(true);redraw();}
   const pending=fresh.shots.flatMap(v=>v.dialogue||[]).filter(l=>l.voicePending);
   const message='已保存 '+fresh.shots.length+' 个排演镜头。'+(pending.length?pending.length+' 句对白待配。'+pending[0].voicePending:stage.hasWebGL?(page==='stage'?'':'点「排镜头」查看画面。'):'当前浏览器不支持 WebGL，镜头数据已可编辑。');
   status(message);
  },(e,host)=>{
   if(e.rehearsalDownload){
    const save=document.createElement('button');save.type='button';save.textContent='下载本次排演';
    save.onclick=()=>download((p.title||'工程')+'-排演结果.json',e.rehearsalDownload);host.append(save);
   }
   if(manual||!inEpisode||!durableRehearsal||!e.taskState)return;
   const summary=rehearsalProblem(e.taskState);
   rehearsalIssue={plan:currentPlan(),summary,timing:e.taskState.timing};directorSheet();
   host.querySelector('[role=alert]').textContent=summary;
   if(e.taskState.timing)renderTaskTiming(host,e.taskState.timing);
   const retry=document.createElement('button');retry.type='button';retry.className='lime';
   retry.textContent='继续未完成的排演';retry.onclick=()=>{if(!persistent)closeDialog();split(false);};
   const settings=document.createElement('button');settings.type='button';settings.textContent='检查 AI 连接';settings.onclick=()=>openAISettings?.();
   host.append(retry,settings);
   if(partialSupported&&e.taskState.progress?.completed>0){
    const preview=document.createElement('button');preview.type='button';preview.textContent='查看已排演镜头';
    preview.onclick=()=>{if(!persistent)closeDialog();showPage('stage');void partialDesk?.enter(true,true);};
    host.append(preview);
   }
   if(page==='stage')void partialDesk?.enter(true);
  },{background:persistent});
 }
 recoverRehearsal=async()=>{
  if(busy||!currentPlan()||$('dialog').open)return false;
  const generation=rev;
  try{
   const found=await api('rehearsal-current',{project:projectId,episode:episodeId},AbortSignal.timeout(8000));
   if(!found.job||busy||generation!==rev||$('dialog').open)return false;
   if(found.state==='error'){
    const summary=rehearsalProblem(found);rehearsalIssue={plan:currentPlan(),summary,timing:found.timing};
    directorSheet();status(summary);return true;
   }
   if(found.job===p.rehearsalJob)return false;
   if(page==='stage'&&partialDesk&&found.state==='working')return true;
   await split(false,found.job);return true;
  }catch{status('暂时无法查询上次排演。重新打开作品后会再查，导演单仍可查看。');return false;}
 };
 if(inEpisode&&!singleShotEditor&&partialSupported){
  partialDesk=createPartialStage({api,projectId,episodeId,
   context:()=>({empty:awaitingRehearsal(),cards:currentPlan()?.cards||[],identity:currentPlan(),savedJob:p.rehearsalJob}),
   onScript:()=>showPage('script'),onVisibility:previewChrome,
   onResume:job=>{
    if(!busy){void split(false,job);return;}
    const toggle=$('rehearsalDockToggle');
    if(job&&$('rehearsalDock').dataset.running==='true'){
     if(toggle.getAttribute('aria-expanded')!=='true')toggle.click();
     toggle.focus();
    }
   },
   onComplete:job=>{if(busy)return false;void split(false,job);return true;}
  });
 }
 $('split').onclick=()=>split(false);$('manual').onclick=()=>split(true);
 $('assetFile').onchange=async()=>{
  const f=$('assetFile').files[0];$('assetFile').value='';if(!f)return;
  try{const glb=/\.glb$/i.test(f.name);if(!glb&&!/^image\/(png|jpeg|webp)$/.test(f.type))throw Error('支持 PNG、JPEG、WebP 和 GLB。');
   const data=await new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=fail;r.readAsDataURL(f);});
   const a={id:crypto.randomUUID(),name:f.name,type:glb?'glb':'image',data,x:0,y:glb?0:2.6,z:glb?0:-3.5,scale:1,yaw:0};
   const prior=allAssets().find(item=>item.data===data);if(prior)a.scale=prior.scale;
   const test=clone(p);test.sets.find(v=>v.id===shot().scene).assets.push(a);thumbStage.prepare(test,shot());await thumbStage.ready;
   edit(()=>{set().assets.push(a);selectedAsset=a.id;});await stage.ready;draw();status('已加入场景，所有使用该场地的镜头都会引用它。');
  }catch(e){status('资产读取失败：'+e.message);}
 };
 $('help').onclick=()=>dialog('使用工作台','<p><b>排镜</b>　拖分隔线调整空间，双击还原。选择镜头，在「构图」选主体和景别，在「机位」点「拖机位」后拖预览画面。「速度」可调人物、车辆和运镜快慢。</p><p><b>剪辑</b>　在镜头卡或时间尺上滚动鼠标滚轮可前后浏览，点卡间加号插镜。在「时间线」拖波形中间移动对白，拖两端裁剪。点对白可调音量和轨道。</p><p><b>审片</b>　点「开始检查」，从待处理项连看剪点或修改本镜，再点「返回审片」。</p><p class="hint">空格播放，左右键切镜，⌘Z 撤销。工程菜单里可另存文件。</p>');
 const canvas=stage.r.domElement;
 let orbitStart=null;
 function rememberOrbit(){orbitStart={key:clone(shot().cameras[key]),view:stage.cameraData()};}
 canvas.addEventListener('pointerdown',e=>{
   if(!busy&&e.button===0&&['aim','detail'].includes(mode)){const hit=stage.pickFrame(e.clientX,e.clientY);if(hit)pointCamera(shot(),hit,mode==='detail',hit.actor,hit.part);else status('请点画面里可见的人物或道具');return;}
   if(busy||mode==='navigate'||e.button!==0&&mode!=='orbit')return;
   pause();snapshot();frame=key?shot().frames-1:0;if(mode==='orbit'){draw();rememberOrbit();}gesture={pointer:e.pointerId,x:e.clientX,y:e.clientY,base:actor()[key?'end':'start'].slice(),mode};if(mode==='actor')canvas.setPointerCapture(e.pointerId);
 },true);
 canvas.addEventListener('wheel',()=>{if(mode==='orbit'&&!busy){if(!gesture)snapshot();rememberOrbit();modified();}},{capture:true,passive:true});
 stage.onOrbit=c=>{
  if(mode!=='orbit'||!orbitStart)return;
  const s=shot(),base=orbitStart.key;
  // 跟拍和主观视角已叠加车身、头部的位移。只记录手拖的增量，以免下一次播放又叠加一遍。
  const delta=field=>base[field].map((v,i)=>v+c[field][i]-orbitStart.view[field][i]);
  manualCameraMove(s);const updated={...base,eye:delta('eye'),aim:delta('aim'),fov:c.fov};
  // 老工程锁定注视后，平移取景中心的增量需保存在约束之后，松手时才不会弹回。
  if(s.lookLock)updated.aimTrim=c.aim.map((n,i)=>(base.aimTrim?.[i]||0)+n-orbitStart.view.aim[i]);
  s.cameras[key]=updated;saveSoon();
 };
 function move(e){
   if(gesture?.mode!=='actor'||gesture.pointer!==e.pointerId)return;const g=gesture,a=actor(),arr=a[key?'end':'start'],cam=shot().cameras[key],angle=Math.atan2(cam.eye[0]-cam.aim[0],cam.eye[2]-cam.aim[2]);
   const scale=Math.hypot(...cam.eye.map((v,i)=>v-cam.aim[i]))*.95/canvas.clientHeight;const dx=(e.clientX-g.x)*scale,dz=(e.clientY-g.y)*scale;
   arr[0]=g.base[0]+Math.cos(angle)*dx+Math.sin(angle)*dz;arr[1]=g.base[1]-Math.sin(angle)*dx+Math.cos(angle)*dz;draw();
 }
 function endPreviewDrag(event){
  if(!gesture||(event&&gesture.pointer!==event.pointerId))return;
  if(event?.type==='pointerup'&&gesture.mode==='actor'&&mode==='actor')move(event);
  // 设备取消输入或离开窗口时停在最后看见的位置，仍可用撤销回到拖动前。
  gesture=null;modified();redraw();
 }
 canvas.addEventListener('pointermove',move);
 for(const type of ['pointerup','pointercancel'])window.addEventListener(type,endPreviewDrag);
 window.addEventListener('blur',()=>endPreviewDrag());
 const frameSteps={backFrame:-1,nextFrame:1};
 let pointerControl=null;
 // Chrome 在按空格时会切回键盘焦点样式。单独记住刚被鼠标点过的按钮，
 // 鼠标选完工具仍可用空格看片，Tab 聚焦的按钮则可以用空格激活。
 document.addEventListener('pointerdown',event=>{pointerControl=event.target.closest?.('button,summary,[role="button"]')||null;},true);
 document.addEventListener('focusin',event=>{if(!pointerControl?.contains(event.target))pointerControl=null;});
 document.addEventListener('keydown',event=>{
  if(event.key==='Tab')pointerControl=null;
  if(event.defaultPrevented||$('dialog').open)return;
  const action=shortcutAction(event,pointerControl);
  if(!action)return;
  if(page!=='stage'&&!['undo','redo'].includes(action))return;
  if(partialDesk?.visible){
   if(action==='shortcutHelp'&&!busy){event.preventDefault();if(!event.repeat)$('shortcutHelp').click();}
   else partialDesk.keydown(action,event);
   return;
  }
  if(busy||page==='stage'&&awaitingRehearsal()&&!['undo','redo','shortcutHelp'].includes(action))return;
  if(singleShotEditor&&['dupClip','dropClip','leftClip','rightClip'].includes(action))return;
  if(action==='exit'){
   if(mode==='navigate')return;
   event.preventDefault();setMode('navigate');inspector();return;
  }
  const navigation=['backShot','nextShot'].includes(action),step=frameSteps[action];
  // 防止浏览器接管 Ctrl/⌘+D 或 Option/Alt+方向键。删除沿用原来的确认弹窗。
  event.preventDefault();
  if(event.repeat&&!navigation&&!step)return;
  if(step){pause();locate(before(idx)+frame+step);return;}
  if(navigation){
   const index=idx+(action==='backShot'?-1:1);
   if(index>=0&&index<p.shots.length)choose(index);
   return;
  }
  $(action).click();
 });
}
function upgradeLook(data,baselineOrigin='本次调整前'){
 rememberCameras(data,baselineOrigin);
 for(const scene of data.sets)scene.assets??=[];
 const corrected=conform(data,{recordInitial:true});if(corrected.length&&data.visualReview)data.visualReview.stale=true;
 if(data.renderStyle!=='cutmix-4'){
   if(data.visualReview)data.visualReview.stale=true;
   data.renderStyle='cutmix-4';
 }
 return data;
}
function loadProject(data,baselineOrigin){returnShotId=null;$('backToFinding').hidden=true;$('findShot').value='';$('clearRows').replaceChildren();data=upgradeLook(data,baselineOrigin);pause();if(p)snapshot();p=data;idx=frame=key=0;tab='quick';who=p.shots[0].focus;issues=null;delete $('scriptInput').dataset.dirty;$('scriptInput').value=p.scriptDraft??p.script;$('rulesInput').value=p.settingsDraft??p.settings??'';setMode('navigate');modified(false);redraw();}
function openSingleShotForm(openSettings,durable){
 const home=$('singleShotForm');
 document.body.classList.add('singleShotHome');
 document.querySelector('body>main').hidden=true;$('stagePage').hidden=true;
 $('singleShotEntry').classList.add('on');$('singleShotEntry').setAttribute('aria-current','page');
 home.hidden=false;$('projectMenu').before(settingsButton(openSettings));
 $('brandHome').onclick=$('libraryBack').onclick=()=>location.assign('/');
 const storageKey='stagecut-single-shot-task',requestId=/^[0-9a-f]{32}$/;
 function readPending(){
  if(!durable)return null;
  for(const storage of [sessionStorage,localStorage])try{
   const saved=JSON.parse(storage.getItem(storageKey));
   if(requestId.test(saved?.request)&&typeof saved.brief==='string'&&saved.brief.trim())return saved;
  }catch{/* 当前窗口仍可生成镜头。 */}
  return null;
 }
 let pending=readPending();
 function remember(value){
  const previous=pending;pending=value;
  if(durable)for(const storage of [sessionStorage,localStorage])try{
   if(value)storage.setItem(storageKey,JSON.stringify(value));
   else if(JSON.parse(storage.getItem(storageKey))?.request===previous?.request)storage.removeItem(storageKey);
  }catch{/* 工程由后台保存，浏览器限制存储时仍可在项目库找回结果。 */}
 }
 const composer=createSingleShot({host:home,generate:async(brief,report,{resuming,signal})=>{
  if(pending?.brief!==brief||!resuming&&pending.failed&&!pending.retrySave)
   remember({brief,request:crypto.randomUUID().replaceAll('-','')});
  const work=pending;
  const call=(route,data,ms)=>api(route,data,AbortSignal.any([signal,AbortSignal.timeout(ms)]));
  if(!work.job){
   // 在网络请求前先记下请求号。没有收到回执时也只重查、重交同一请求。
   const result=await call('single-shot',durable?{brief,request:work.request}:{brief},15000);
   work.job=result.job;remember(work);
  }
  if(!resuming&&work.retrySave)await call('single-shot-retry-save',{job:work.job},15000);
  try{
   const result=await watchOutline({job:work.job},{
    update(details,startedAt){report({...details,startedAt,total:details.total===4?5:details.total});},
    connection(text){if(text)report({text:'连接暂时中断',detail:text});}
   },api,signal);
   if(durable)return result.value;
   report({text:'保存可编辑镜头',detail:'正在写入项目库',completed:4,total:5,unit:'步'});
   const meta=await call('library',{op:'createSingle',request:work.request,data:validate(result.value)},20000);
   return {project:meta.id,episode:meta.episodes[0].id};
  }catch(error){
   if(!signal.aborted&&!error.reconnect){
    work.failed=true;work.retrySave=!!error.canRetrySave;remember(work);
   }
   throw error;
  }
 },onReady:result=>{
  if(!requestId.test(result?.project)||!requestId.test(result?.episode))throw Error('没有收到有效的作品入口，请返回项目库。');
  remember(null);location.assign('/?'+new URLSearchParams({...result,page:'stage'}));
 }});
 if(pending)composer.resume(pending.brief);
 window.addEventListener('pagehide',composer.suspend);
 window.addEventListener('pageshow',event=>{if(event.persisted){pending=readPending();composer.resume(pending?.brief);}});
 document.body.dataset.ready='true';
}
async function boot(){
 const queue=new URLSearchParams(location.search).get('exportWorker');
 if(queue){token=(await api('info')).token;return runExportWorker(queue);}
 try{changeTheme(localStorage.getItem('stagecut-theme'));
  const info=await api('info');token=info.token;reviewBuild=info.reviewBuild||'';durableRehearsal=info.taskProgress>=1;partialSupported=info.rehearsalPreview>=1;
  const openSettings=createConnectionSettings(api,()=>{
   if(libraryHome||singleShotHome)window.open('/minimax','_blank','noopener');
   else $('miniVoice').click();
  });
  const requestedSettings=new URLSearchParams(location.search).get('settings')==='1';
  if(libraryHome){await openLibrary(api,openSettings);if(requestedSettings)openSettings();return;}
  if(singleShotHome){openSingleShotForm(openSettings,info.singleShot>=2);if(requestedSettings)openSettings();return;}
  openAISettings=openSettings;
  $('projectMenu').before(settingsButton(openSettings));
  $('checkModelSettings').onclick=openSettings;
  $('refreshReadiness').onclick=()=>void refreshWorkReadiness();
  $('workReadiness').addEventListener('toggle',()=>{if($('workReadiness').open&&!readinessRevision)void refreshWorkReadiness();});
  $('emptyGoScript').onclick=()=>{showPage('script');$('scriptInput').focus();};
  stage=new Stage($('screen'),{allowGeometryOnly:true,onDemand:true});
  thumbStage=new Stage(document.createElement('div'),{offscreen:true,geometryOnly:!stage.hasWebGL});thumbStage.resize(224,126);
  $('webglNotice').hidden=stage.hasWebGL;
  document.addEventListener('visibilitychange',()=>{
   if(document.hidden)stage.suspendPreview();
   else if(page==='stage'&&p)draw();
  });
  const fallback=await fetch(new URLSearchParams(location.search).get('demo')==='sprint'?'/examples/09.json':new URLSearchParams(location.search).get('demo')==='chase'?'/examples/08.json':new URLSearchParams(location.search).get('demo')==='director'?'/director.json':'/sample.json').then(r=>r.json());let draft;
  try{draft=await api('draft');if(draft)validate(draft);}catch(err){if(inEpisode)throw err;draft=null;}
  if(inEpisode&&!draft){
   Object.assign(fallback,await api('empty-episode',{}));
   fallback.title=projectMeta.episodes.find(e=>e.id===episodeId).name;fallback.script='';fallback.settings='';fallback.shots=fallback.shots.slice(0,1);fallback.shots[0].name='待排镜';fallback.shots[0].dialogue=[];fallback.audioMode='dialogue-only';
  }
  p=upgradeLook(validate(draft||fallback));who=shot().focus;
  const textKey='stagecut-text-draft:'+ (inEpisode?projectId+':'+episodeId:(new URLSearchParams(location.search).get('demo')||'standalone'));
  textBackup=createTextDraft({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value),removeItem:key=>localStorage.removeItem(key)},textKey,p);
  const textRecovery=textBackup.recover();
  singleShotEditor=projectMeta?.singleShot===true;
  if(singleShotEditor){
   p.audioMode??='dialogue-only';
   document.body.classList.add('singleShotEditor');
   $('singleShotEntry').textContent='再做一镜';
   $('export').textContent='导出本镜 ↗';
  }
  // 直接打开排镜链接也要装载本集输入，才能准确识别已核准的导演单。
  $('scriptInput').value=p.scriptDraft??p.script??'';$('rulesInput').value=p.settingsDraft??p.settings??'';
  stage.onError=status;stage.onAssetsReady=()=>{if(!playing&&!busy)draw();};
  $('miniVoice').onclick=async()=>{
    const popup=window.open('about:blank','stagecut-minimax');
    if(!popup)return status('请允许打开本机试音窗口。');
    try{
     const current=shot(),check=await fetch('/api/mm-info');
     const origin=check.ok?location.origin:'http://127.0.0.1:18802';
     const context={title:p.title,script:p.script,id:current.id,lines:(current.dialogue||[]).map(l=>({speaker:l.speaker,text:l.text,note:p.roles.find(r=>r.name===l.speaker)?.rule||''}))};
     // 发送当前未保存的台词。只与本次打开的本机试音窗口通信。
     const ready=event=>{if(event.source!==popup||event.origin!==origin||event.data!=='mm-ready')return;
      clearTimeout(timer);window.removeEventListener('message',ready);popup.postMessage({kind:'mm-shot',context},origin);};
     const timer=setTimeout(()=>window.removeEventListener('message',ready),30000);
     window.addEventListener('message',ready);popup.location.href=origin+'/minimax';
    }catch(e){popup.close();status(e.message);}
  };
  twinView=createTwinView({screen:$('screen'),read:()=>({project:p,shot:shot(),busy}),selectKey:i=>$(i?'endKey':'startKey')?.click(),exit:()=>{setMode('navigate');inspector();},onError:status});
  window.addEventListener('pagehide',()=>twinView.close());
  window.addEventListener('pageshow',e=>{if(e.persisted&&['orbit','actor'].includes(mode))setMode(mode);});
  wire();
  if(!stage.hasWebGL){
   for(const id of ['coverHere','visual','reviewExport','expandPreview']){
    $(id).disabled=true;$(id).title='当前浏览器不支持 WebGL，无法读取三维画面。';
   }
  }
  // 只让编辑器监视器跟随窗口，取景和导出都保持相同的 16:9 边界。
  const monitorObserver=new ResizeObserver(([entry])=>{
   if(!entry.contentRect.width)return;
   const units=Math.min(120,Math.max(24,Math.ceil(entry.contentRect.width*(window.devicePixelRatio||1)/16)));
   if(stage.r.domElement.width!==units*16){stage.resize(units*16,units*9);draw();revealClip();}
  });
  monitorObserver.observe($('screen'));
  // 审片链接可直达一镜的演员调度，保留工程当前的剪辑顺序和动作。
  const params=new URLSearchParams(location.search),requested=p.shots.findIndex(s=>s.id===params.get('shot'));
  if(requested>=0){idx=requested;who=shot().actions.find(a=>a.actor===params.get('actor'))?.actor||shot().focus;tab=params.has('actor')?'actor':'quick';frame=Math.min(shot().frames-1,Math.max(0,Math.round(Number(params.get('frame'))||0)));}
  const requestedPanel=params.get('panel');
  if(['quick','shot','speed','actor','roles','set'].includes(requestedPanel))tab=requestedPanel;
  if(inEpisode&&requested<0&&restoredView){
   const i=p.shots.findIndex(s=>s.id===restoredView.shot);if(i>=0){idx=i;frame=Math.min(shot().frames-1,restoredView.frame||0);who=shot().focus;}
  }
  if(inEpisode){
   const remember=()=>localStorage.setItem('stagecut-view-'+episodeId,JSON.stringify({shot:shot().id,frame}));
   window.addEventListener('pagehide',remember);
   document.addEventListener('visibilitychange',()=>{if(document.hidden)remember();});
  }
  // 明确记录进入时的阶段，返回和刷新都定位原页，避免用户丢失上下文。
  const firstLaunch=inEpisode&&!draft&&params.get('fresh')==='1';
  if(params.has('fresh')){const link=new URL(location.href);link.searchParams.delete('fresh');window.history.replaceState(window.history.state,'',link);}
  const initialPage=inEpisode&&(!draft||(requested<0&&awaitingRehearsal()))?'script':'stage';
  const pageFromUrl=()=>{const value=new URLSearchParams(location.search).get('page');return editorPages.includes(value)?value:initialPage;};
  showPage(pageFromUrl(),false);
  window.addEventListener('popstate',()=>showPage(pageFromUrl(),false));
  redraw();if(requested>=0){activeCard();revealClip();}
  updateExportVersion();
  $('saved').textContent=draft?'已恢复工程':inEpisode?'新作品 · 待输入剧本':'示例工程';status('本机工作台已就绪');
  if(textRecovery?.conflict)offerTextRecovery(textRecovery);
  else if(textRecovery){applyTextBackup(textRecovery.draft);status('已恢复本机未同步的剧本与设定。');}
  if(firstLaunch&&page==='script'&&!requestedSettings)$('scriptInput').focus();
  void refreshWorkReadiness();
  document.body.dataset.ready='true';if(requestedSettings)openSettings();else void recoverJobs();stage.ready.then(draw).catch(e=>status(e.message));
 }catch(e){status('启动失败：'+e.message);console.error(e);}
}
// 提供只读检查快照，供交付时核对时间线和取样画面。
window.stagecut={get project(){return clone(p);},get current(){return idx;},get output(){return lastOut;},get busy(){return busy;},get issues(){return clone(issues);}};
boot();
