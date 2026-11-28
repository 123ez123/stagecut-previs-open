// 已校验的排演片段只用于看画面，不进入可编辑工程、撤销栈或自动保存队列。
import {Stage} from './stage.js';
import {MixPlayer} from './mixplayer.js';
import {missingPropMotions} from './motion-representation.js';

export function createPartialStage({api,projectId,episodeId,context,onScript,onResume,onComplete,onVisibility}) {
 const el=id=>document.getElementById(id),root=el('partialStage'),rail=el('partialRail');
 const player=new MixPlayer(message=>{el('partialNote').textContent=message;});
 const time=n=>Math.floor(n/1440)+':'+String(Math.floor(n/24)%60).padStart(2,'0')+'.'+String(n%24).padStart(2,'0');
 let stage,active=false,showPartial=false,epoch=0,timer,job=null,state='',preview=null,current=0,frame=0;
 let available=[],missing=[],signature='',running=false,animation=0,preferred=false,disposition='',failed=false,progressKey='';
 let hasVoice=false;
 const viewKey='stagecut-partial-view-'+episodeId;
 function rememberView(){
  if(!showPartial||!preview||!job)return;
  try{sessionStorage.setItem(viewKey,JSON.stringify({job,id:idOf(preview.shots[current],current),frame}));}catch{}
 }
 function storedView(id){
  try{const v=JSON.parse(sessionStorage.getItem(viewKey));return v?.job===id?v:null;}catch{return null;}
 }
 const idOf=(s,i)=>s.directorCard?.id||available[i];
 const editable=()=>!context().empty;
 const frames=()=>preview?.shots.reduce((n,s)=>n+s.frames,0)||0;
 const startOf=i=>preview?.shots.slice(0,i).reduce((n,s)=>n+s.frames,0)||0;
 const stay=key=>active&&key===epoch;
 function pause(){
  running=false;cancelAnimationFrame(animation);player.stop();
  el('partialPlay').textContent='播放';el('partialPlay').setAttribute('aria-pressed','false');
 }
 function display(open){
  if(!open){rememberView();pause();stage?.suspendPreview();}
  showPartial=open;root.hidden=!open;root.parentElement.classList.toggle('viewingCheckpoints',open);
  el('partialSwitch').hidden=!active||open||!editable()||!job;
  el('partialBack').hidden=!editable();
  onVisibility(open);
 }
 function render(){
  if(!preview||!showPartial)return;
  const s=preview.shots[current];
  if(!stage){
   stage=new Stage(el('partialScreen'),{offscreen:true,allowGeometryOnly:true,onDemand:true});
   stage.onError=e=>{el('partialNote').textContent=e;};
   stage.onAssetsReady=render;
  }
  el('partialScreen').classList.toggle('geometryOnly',!stage.hasWebGL);
  el('partialWebGL').hidden=stage.hasWebGL;
  el('partialPlay').disabled=!stage.hasWebGL;
  el('partialSeek').disabled=!stage.hasWebGL;
  if(!stage.hasWebGL){el('partialTitle').textContent=idOf(s,current)+' · '+s.name;return;}
  stage.at(preview,s,frame/Math.max(s.frames-1,1));
  el('partialSeek').value=startOf(current)+frame;
  el('partialTime').textContent=time(startOf(current)+frame)+' / '+time(frames());
  el('partialTitle').textContent=idOf(s,current)+' · '+s.name;
 }
 function select(index,scroll=false){
  if(!preview||index<0||index>=preview.shots.length)return;
  current=index;frame=0;
  const warnings=missingPropMotions(preview,preview.shots[current]),hint=el('partialWarning');
  hint.textContent=warnings.length?'待复核 · '+warnings.join(' '):'';hint.hidden=!warnings.length;
  for(const button of rail.querySelectorAll('button')){
   const selected=button.dataset.cardId===idOf(preview.shots[current],current);
   button.setAttribute('aria-pressed',String(selected));
   if(selected&&scroll)button.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  render();
 }
 function locate(absolute,scroll){
  if(!preview)return;
  absolute=Math.max(0,Math.min(absolute,frames()-1));
  let index=0;
  while(index<preview.shots.length-1&&absolute>=preview.shots[index].frames)absolute-=preview.shots[index++].frames;
  if(index!==current)select(index,scroll);
  frame=absolute;render();
 }
 async function play(){
  if(running){pause();return;}
  if(!showPartial||!preview||!stage?.hasWebGL)return;
  const last=frames(),absolute=startOf(current)+frame;
  running=true;el('partialPlay').textContent='暂停';el('partialPlay').setAttribute('aria-pressed','true');
  try{
   const start=absolute>=last-1?0:absolute;
   if(hasVoice&&(!await player.start(preview,start,last)||!running))return;
   // 分批刚到的画面通常尚未生成配音。静音时用画面时钟，不启动声卡或临时合成环境音。
   const began=performance.now();
   const tick=()=>{
    if(!running)return;
    if(hasVoice)player.pump();
    const f=hasVoice?player.frame():start+Math.floor((performance.now()-began)*24/1000);
    if(f!==startOf(current)+frame)locate(f,true);
    if(f>=last-1)pause();else animation=requestAnimationFrame(tick);
   };
   tick();
  }catch(e){pause();el('partialNote').textContent='播放失败，可再次点播放。'+e.message;}
 }
 function paintRail(cards){
  // 保留缺镜在导演单里的原位置。播放时间只累计可用画面的帧数。
  const shots=new Map((preview?.shots||[]).map((s,i)=>[idOf(s,i),[s,i]]));
  const fragment=document.createDocumentFragment();
  for(const card of cards){
   const item=shots.get(card.id),node=document.createElement(item?'button':'span');
   const label=document.createElement('small'),name=document.createElement('b');label.textContent=card.id;
   if(item){
    const [shot,i]=item;node.type='button';node.dataset.cardId=card.id;node.title=shot.name+' · '+(shot.frames/24).toFixed(2)+' 秒';
    name.textContent=shot.name;node.onclick=()=>{pause();select(i,true);};
   }else{node.dataset.missing=card.id;name.textContent='待排演';}
   node.append(label,name);fragment.append(node);
  }
  rail.replaceChildren(fragment);
 }
 function apply(reply){
  const {cards}=context(),ids=reply.available||[],gaps=reply.missing||[];
  const next=[reply.job,...ids,'/',...gaps].join('|');
  // 刷新只恢复同一排演的观看位置，正式剪辑的播放头单独保存。
  const lastView=job===reply.job&&preview?{id:idOf(preview.shots[current],current),frame}:storedView(reply.job);
  const oldId=lastView?.id,oldFrame=Math.max(0,Number(lastView?.frame)||0),wasPlaying=running,changed=next!==signature;
  job=reply.job||null;state=reply.state||'';failed=false;
  available=ids;missing=gaps;
  if(next!==signature){
   signature=next;pause();preview=reply.project||null;
   if(preview)preview.audioMode='dialogue-only';
   hasVoice=!!preview?.shots.some(s=>(s.dialogue||[]).some(line=>line.clip&&!line.muted));
   paintRail(cards);
   current=preview?Math.max(0,preview.shots.findIndex((s,i)=>idOf(s,i)===oldId)):0;
   frame=preview?Math.min(oldFrame,preview.shots[current].frames-1):0;
  }
  el('partialHeading').textContent=preview?'已排演镜头 · 只读预览':'排演预览';
  el('partialProgress').textContent='已完成 '+available.length+' / '+(reply.total||cards.length)+' 镜';
  el('partialNote').textContent=state==='error'?'排演已中断。'+(preview?'可先查看已完成画面。':''):state==='working'?'后台排演中，校验通过的镜头会陆续出现。':'';
  if(preview&&missing.length){
   // 压缩连续镜号；中间缺一批时保留每个缺口，避免暗示前后镜本已相接。
   const groups=[];let last=-2;
   cards.forEach((card,i)=>{if(!missing.includes(card.id))return;
    if(i===last+1)groups[groups.length-1][1]=card.id;else groups.push([card.id]);last=i;
   });
   el('partialNote').textContent+=' 连播跳过待排 '+groups.map(ids=>ids.join('–')).join('、')+'。';
  }
  if(preview&&!hasVoice)el('partialNote').textContent+=' 当前画面无配音。';
  el('partialMessage').textContent=state==='working'?'正在等待第一批镜头…':state==='error'?'这次排演还没有可播放的画面。':cards.length?'导演单已就绪，开始排演后即可在这里看画面。':'输入剧本并排演后，镜头会出现在这里。';
  el('partialMessage').hidden=!!preview;el('partialScreen').hidden=!preview;
  el('partialTransport').hidden=!preview;if(!preview)el('partialWarning').hidden=true;rail.hidden=!cards.length;
  el('partialResume').hidden=!['working','error'].includes(state);
  el('partialResume').textContent=state==='working'?'查看排演进度':'继续未完成的排演';
  el('partialRetry').hidden=true;
  el('partialSeek').max=Math.max(0,frames()-1);
  display(active&&!!job&&(!editable()||preferred));
  if(preview&&showPartial){const local=frame;select(current);frame=local;render();if(wasPlaying&&changed)void play();}
 }
 function reset(){
  clearTimeout(timer);rememberView();pause();job=null;state='';signature='';progressKey='';failed=false;
  preview=null;available=[];missing=[];current=frame=0;rail.replaceChildren();el('partialRetry').hidden=true;
  el('partialScreen').hidden=true;el('partialMessage').hidden=false;el('partialTransport').hidden=true;
  el('partialResume').hidden=true;el('partialNote').textContent='';
 }
 function wait(key){if(stay(key)){clearTimeout(timer);timer=setTimeout(()=>void refresh(key,true),4500);}}
 async function refresh(key,watch=false){
  if(!stay(key))return;
  try{
   if(watch&&job&&state==='working'){
    const meta=await api('task/'+encodeURIComponent(job)+'?since=0',undefined,AbortSignal.timeout(8000));
    if(!stay(key))return;
    if(job===context().savedJob){reset();display(false);return;}
    if(meta.state==='done'){if(!onComplete(job))wait(key);return;}
    const evidence=meta.progress||{},update=[meta.state,evidence.completed,evidence.phase,evidence.unit].join('|');
    if(update===progressKey){wait(key);return;}progressKey=update;
   }
   const reply=await api('rehearsal-preview',{project:projectId,episode:episodeId},AbortSignal.timeout(20000));
   if(!stay(key))return;
   if(reply.job&&reply.job===context().savedJob){reset();display(false);return;}
   if(reply.state==='done'&&reply.job){if(!onComplete(reply.job))wait(key);return;}
   apply(reply);if(state==='working')wait(key);
  }catch(e){
   if(!stay(key))return;
   failed=true;el('partialRetry').hidden=false;el('partialNote').textContent='暂时无法读取已排演镜头。'+e.message;
   if(!preview){el('partialMessage').textContent='镜头尚未载入';if(!editable()||preferred)display(true);}
   if(job&&state==='working')wait(key);
  }
 }
 function enter(enable,focusPreview=false){
  clearTimeout(timer);const key=++epoch;active=enable;
  if(!enable){display(false);return;}
  const ctx=context(),identity=ctx.identity;
  if(disposition!==identity){reset();preferred=false;disposition=identity;}
  if(job&&job===ctx.savedJob){reset();preferred=false;}
  if(focusPreview)preferred=true;
  display(!!job&&(!editable()||preferred));
  if(!job&&!preview){
   el('partialHeading').textContent='排演预览';el('partialProgress').textContent='';
   el('partialMessage').textContent='正在读取已排演镜头…';
  }
  // 全新空白作品仍可手动摆机位；只在已有导演单时接管排演的只读视图。
  if(!ctx.cards.length){display(false);return;}
  return refresh(key);
 }
 function keydown(action,event){
  if(action==='play'){
   event.preventDefault();
   if(!event.repeat)void play();
   return;
  }
  if(!preview)return;
  const destinations={backShot:current-1,nextShot:current+1,previous:0,next:preview.shots.length-1};
  const steps={backFrame:-1,nextFrame:1};
  if(action in destinations){event.preventDefault();pause();select(destinations[action],true);}
  else if(action in steps){event.preventDefault();pause();locate(startOf(current)+frame+steps[action],true);}
 }
 el('partialPlay').setAttribute('aria-keyshortcuts','Space');
 el('partialPlay').title='播放 / 暂停（空格）';
 el('partialPlay').onclick=play;
 el('partialSeek').oninput=e=>{pause();locate(+e.target.value,true);};
 el('partialScript').onclick=onScript;
 el('partialResume').onclick=()=>{pause();onResume(state==='working'?job:null);};
 el('partialRetry').onclick=()=>{if(failed)enter(true);};
 el('partialBack').onclick=()=>{preferred=false;display(false);};
 el('partialSwitch').onclick=()=>{preferred=true;display(true);if(preview)render();};
 rail.addEventListener('wheel',e=>{
  if(e.ctrlKey||e.shiftKey||Math.abs(e.deltaY)<=Math.abs(e.deltaX))return;
  const scale=e.deltaMode===1?16:e.deltaMode===2?rail.clientWidth:1;
  const next=Math.max(0,Math.min(rail.scrollWidth-rail.clientWidth,rail.scrollLeft+e.deltaY*scale));
  if(Math.abs(next-rail.scrollLeft)>.5){e.preventDefault();rail.scrollLeft=next;}
 },{passive:false});
 const resize=new ResizeObserver(([entry])=>{
  if(!stage||!entry.contentRect.width||!showPartial)return;
  const units=Math.max(12,Math.min(100,Math.ceil(entry.contentRect.width*(window.devicePixelRatio||1)/16)));
  stage.resize(units*16,units*9);render();
 });
 resize.observe(el('partialScreen'));
 window.addEventListener('pagehide',()=>{clearTimeout(timer);rememberView();pause();});
 window.addEventListener('pageshow',e=>{if(e.persisted&&active)enter(true);});
 document.addEventListener('visibilitychange',()=>{if(document.hidden){rememberView();pause();}});
 return {enter,keydown,get visible(){return showPartial;},get knownJob(){return job;}};
}
