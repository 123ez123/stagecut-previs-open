import {Stage} from './stage.js';
import css from './shot-takes.css';

const digest=/^[a-f0-9]{64}$/;
const mediaKey=/^[a-f0-9]{64}\.(mp4|mov|webm)$/;
function node(tag,text){
 const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;
}
function option(value,text){return new Option(text,value);}
function button(text){const b=node('button',text);b.type='button';return b;}
function picker(accept,multiple=false){
 const input=node('input');input.type='file';input.accept=accept;input.multiple=multiple;input.hidden=true;return input;
}
function labeled(text,control){const label=node('label',text);label.append(control);return label;}
function mountStyles(){
 if(document.getElementById('shotTakeStyles'))return;
 const style=node('style',css);style.id='shotTakeStyles';document.head.append(style);
}
function caption(title,body){const f=node('figure');f.append(node('figcaption',title),body);return f;}
export function readTakeManifest(data,{shotId,projectId,episodeId}){
 if(data?.format!=='stagecut-generation/1'||!digest.test(data.revision)||data.shotId!==shotId)
  throw Error('这份镜头包与当前镜号不匹配。');
 if((projectId&&data.projectId&&projectId!==data.projectId)||(episodeId&&data.episodeId&&episodeId!==data.episodeId))
  throw Error('这份镜头包来自另一个作品。');
 return {revision:data.revision,sourceRevision:data.sourceRevision||'',label:'镜头包 '+data.revision.slice(0,10)};
}

export function openShotTakes({project,shotId,projectId,episodeId,versions=[],currentSourceRevision,token,commit}){
 const shot=project.shots.find(s=>s.id===shotId);
 if(!shot)throw Error('请先选择一个镜头。');
 mountStyles();
 const dlg=node('dialog');dlg.className='shotTakes';dlg.setAttribute('aria-labelledby','shotTakeHeading');
 const heading=node('h2','候选回片 · '+shotId);heading.id='shotTakeHeading';
 const header=node('header'),close=button('关闭');header.append(heading,close);
 const status=node('p');status.setAttribute('role','status');
 const version=node('select'),chooseManifest=button('读取镜头包清单'),manifest=picker('.json,application/json');
 const add=button('导入候选视频'),files=picker('.mp4,.mov,.webm',true);add.className='lime';
 const bar=node('div');bar.className='takeBar';
 bar.append(labeled('视频来自',version),chooseManifest,add,manifest,files);
 const takeSelect=node('select'),remove=button('移除此候选'),row=node('div');row.className='takeBar';
 const selectLabel=labeled('对比候选',takeSelect);row.append(selectLabel,remove);
 const host=node('div'),player=node('video');player.controls=true;player.preload='metadata';player.playsInline=true;
 player.setAttribute('aria-label','候选视频播放和进度');
 const pair=node('div');pair.className='takePair';
 const left=caption('当前预演',host),right=caption('生成回片',player);pair.append(left,right);
 const source=node('div'),match=node('span'),compare=node('select');
 compare.append(option('current','当前预演'),option('source','镜头包原版'));
 const compareLabel=labeled('对照画面',compare);source.append(match,compareLabel);source.className='takeSource';
 const packed=node('video');packed.muted=true;packed.playsInline=true;packed.preload='metadata';packed.hidden=true;
 packed.setAttribute('aria-label','该候选所用镜头包的原始预演');left.append(packed);
 dlg.append(header,bar,row,source,pair,status);document.body.append(dlg);
 // 焦点在候选窗口内时，空格和方向键交给视频及表单，避免同时操作背后的时间线。
 dlg.addEventListener('keydown',event=>event.stopPropagation());
 const catalog=new Map();
 for(const v of versions)if(digest.test(v.revision))catalog.set(v.revision,v);
 let takes=Array.isArray(project.generationTakes?.[shotId])?[...project.generationTakes[shotId]]:[];
 for(const item of takes)if(item.revision&&!catalog.has(item.revision))catalog.set(item.revision,{revision:item.revision,sourceRevision:item.sourceRevision});
 function populateVersions(preferred){
  version.replaceChildren(option('','未指定来源'),...[...catalog.values()].map(v=>option(v.revision,v.label||'镜头包 '+v.revision.slice(0,10))));
  version.value=preferred||'';
 }
 populateVersions(versions.at(-1)?.revision);
 let renderer,stageReady,raf=0,drawSerial=0,busy=false,confirmRemove=false,displayed=-1;
 const abort=new AbortController();
 function feedback(message){status.textContent=message;}
 function setBusy(value){
  busy=value;add.disabled=chooseManifest.disabled=version.disabled=takeSelect.disabled=remove.disabled=value;
 }
 function resetRemove(){confirmRemove=false;remove.textContent='移除此候选';}
 async function draw(){
  if(!dlg.open)return;
  if(compare.value==='source'){
   if(packed.readyState>=1){
    const t=Math.min(player.currentTime||0,packed.duration||Infinity);
    if(Math.abs(packed.currentTime-t)>(player.paused ? .015 : .16))packed.currentTime=t;
    if(player.paused||t>=packed.duration)packed.pause();
    else if(packed.paused)void packed.play().catch(()=>{});
   }
   return;
  }
  const serial=++drawSerial;
  try{
   if(!renderer){
    renderer=new Stage(host,{offscreen:true});renderer.resize(640,360);renderer.prepare(project,shot);stageReady=renderer.ready;
   }
   await stageReady;
   if(!dlg.open||serial!==drawSerial)return;
   // 左右从同一真实秒数起算。候选更长时，预演停在本镜末帧，让时长差异可见。
   const frame=Math.min(shot.frames-1,Math.max(0,Math.round((player.currentTime||0)*project.fps)));
   if(frame!==displayed){renderer.at(project,shot,frame/Math.max(1,shot.frames-1));displayed=frame;}
  }catch(e){feedback('预演画面读取失败。'+e.message);}
 }
 function loop(){
  cancelAnimationFrame(raf);void draw();
  if(!player.paused&&!player.ended&&dlg.open)raf=requestAnimationFrame(loop);
 }
 function showTake(){
  player.pause();packed.pause();resetRemove();const item=takes[Number(takeSelect.value)];
  pair.hidden=source.hidden=row.hidden=!item;
  if(!item){player.removeAttribute('src');player.load();feedback('选择一个视频，和本镜预演并排查看。');return;}
  const v=catalog.get(item.revision),different=Boolean(currentSourceRevision&&item.sourceRevision&&currentSourceRevision!==item.sourceRevision);
  match.textContent=item.revision?'来源版本 '+item.revision.slice(0,10)+(different?' · 当前镜头已有改动':''):'来源版本未指定';
  const hasPreview=typeof v?.preview==='string'&&/^\/(movie|generation-preview)\/[a-f0-9]+\/[^/\\]+$/.test(v.preview);
  compareLabel.hidden=!hasPreview;compare.value='current';packed.pause();packed.removeAttribute('src');packed.load();
  if(hasPreview)packed.src=v.preview;
  packed.hidden=true;host.hidden=false;left.querySelector('figcaption').textContent='当前预演';
  if(!mediaKey.test(item.media)){feedback('视频记录不完整，可移除此候选并重新导入。');player.removeAttribute('src');player.load();return;}
  feedback('');player.src='/take-media/'+item.media;displayed=-1;void draw();
 }
 function fillTakes(index){
  takeSelect.replaceChildren(...takes.map((t,i)=>option(String(i),t.name||'候选 '+(i+1))));
  takeSelect.value=String(index);showTake();
 }
 for(const event of ['seeked','loadedmetadata','timeupdate','pause'])player.addEventListener(event,()=>void draw());
 player.addEventListener('playing',loop);
 player.addEventListener('error',()=>{if(player.getAttribute('src'))feedback('此视频暂时无法播放，请检查文件或重新导入兼容的视频。');});
 packed.addEventListener('loadedmetadata',()=>void draw());
 packed.addEventListener('error',()=>{if(dlg.open&&compare.value==='source')feedback('原版预演文件无法读取，可切换到当前预演。');});
 compare.onchange=()=>{
  const fromPack=compare.value==='source';host.hidden=fromPack;packed.hidden=!fromPack;
  left.querySelector('figcaption').textContent=fromPack?'镜头包原版':'当前预演';if(!fromPack)packed.pause();void draw();
 };
 takeSelect.onchange=showTake;chooseManifest.onclick=()=>manifest.click();add.onclick=()=>files.click();
 manifest.onchange=async()=>{
  const file=manifest.files[0];manifest.value='';if(!file)return;
  try{
   if(file.size>2*1024*1024)throw Error('请选择镜头包中的 manifest.json。');
   const v=readTakeManifest(JSON.parse(await file.text()),{shotId,projectId,episodeId});
   catalog.set(v.revision,{...v,...catalog.get(v.revision)});populateVersions(v.revision);feedback('已选中镜头包版本 '+v.revision.slice(0,10)+'。');
  }catch(e){feedback(e instanceof SyntaxError?'清单无法读取，请选择 manifest.json。':e.message);}
 };
 files.onchange=async()=>{
  const selected=Array.from(files.files);files.value='';if(!selected.length||busy)return;
  const v=catalog.get(version.value),next=[...takes];let skipped=0;
  setBusy(true);
  try{
   for(const [i,file] of selected.entries()){
    feedback('正在导入 '+(i+1)+' / '+selected.length+' · '+file.name);
    const response=await fetch('/api/take-media',{method:'POST',headers:{'X-Studio-Token':token()},body:file,signal:abort.signal});
    const result=await response.json();
    if(!response.ok||!mediaKey.test(result.media))throw Error(result.error||'候选视频保存失败。');
    if(next.some(t=>t.media===result.media&&(t.revision||'')===(v?.revision||''))){skipped++;continue;}
    next.push({name:file.name,media:result.media,revision:v?.revision||'',sourceRevision:v?.sourceRevision||'',addedAt:new Date().toISOString()});
   }
   if(next.length>takes.length){await commit(shotId,next);takes=next;fillTakes(takes.length-1);}
   feedback('本镜已有 '+takes.length+' 个候选'+(skipped?' · '+skipped+' 个重复文件已略过':'')+'。');
  }catch(e){if(!abort.signal.aborted)feedback(e.message);}
  finally{setBusy(false);}
 };
 remove.onclick=async()=>{
  if(busy||!takes.length)return;
  if(!confirmRemove){confirmRemove=true;remove.textContent='确认从本镜移除';return;}
  const index=Number(takeSelect.value),next=takes.filter((_,i)=>i!==index);
  try{setBusy(true);await commit(shotId,next);takes=next;fillTakes(Math.min(index,takes.length-1));}
  catch(e){feedback(e.message);}finally{setBusy(false);resetRemove();}
 };
 close.onclick=()=>dlg.close();
 dlg.addEventListener('close',()=>{
  abort.abort();cancelAnimationFrame(raf);packed.pause();packed.removeAttribute('src');packed.load();player.pause();player.removeAttribute('src');player.load();renderer?.dispose();dlg.remove();
 },{once:true});
 dlg.showModal();fillTakes(takes.length-1);return dlg;
}
