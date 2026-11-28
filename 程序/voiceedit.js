import {enterSurface} from './interface-motion.js';
import {span,volume,sourceFrames,dialogueEvents,moveDialogue,setDialoguePinned} from './audio-timeline.js';
export {span,volume};
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n;};
const clamp=(n,min,max)=>Math.max(min,Math.min(Math.max(min,max),n));
const peaksCache=new Map();
async function drawWave(canvas,line,decode){
 if(!line.clip)return;
 const {head,frames}=span(line),id=line.clip;
 // 缓存全源峰值；拖动剪点只裁波形，不反复遍历 / 解码数百万个采样。
 let promise=peaksCache.get(id);
 if(!promise){
  promise=decode(id).then(buf=>{
   const pcm=buf.getChannelData(0),count=Math.max(1,Math.min(4096,Math.ceil(pcm.length/128))),peaks=new Float32Array(count);
   for(let i=0;i<pcm.length;i++) {const k=Math.floor(i*count/pcm.length);peaks[k]=Math.max(peaks[k],Math.abs(pcm[i]));}
   return peaks;
  });
  peaksCache.set(id,promise);if(peaksCache.size>150)peaksCache.delete(peaksCache.keys().next().value);
 }
 const peaks=await promise;if(!canvas.isConnected)return;
 const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
 const full=sourceFrames(line);
 ctx.strokeStyle='#b1e9cc';ctx.beginPath();
 for(let x=0;x<w;x++){
  const first=Math.floor((head+x/w*frames)*peaks.length/full);
  const last=Math.min(peaks.length,Math.ceil((head+(x+1)/w*frames)*peaks.length/full));let peak=0;
  for(let i=first;i<last;i++)peak=Math.max(peak,peaks[i]);
  ctx.moveTo(x,h*(.5-.48*peak));ctx.lineTo(x,h*(.5+.48*peak));
 }ctx.stroke();
}
let selection=null,lastProject=null, waveObserver=null,expandedTiming=null;
export function clearVoiceSelection(){
 selection=null;
 document.querySelector('#rail .voiceAnchor')?.classList.remove('voiceAnchor');
 const panel=document.getElementById('voiceEditPanel');
 if(panel)panel.hidden=true;
 document.querySelector('#voiceTrack .mixClip.selected')?.classList.remove('selected');
}
let lastTrackLayout=null,lastRuler=null;
function renderRuler(ruler,total,scale,seek){
 const step=[1,6,12,24,48,120,240,600,1440,2880,7200].find(n=>n*scale>=58&&total/n<2000)||Math.ceil(total/1200);
 if(lastRuler?.step===step&&lastRuler.total===total&&lastRuler.scale===scale)return;
 lastRuler={step,total,scale};
 const count=Math.ceil(total/step);
 for(let i=0;i<count;i++){
  const f=i*step,text=Math.floor(f/1440)+':'+String(Math.floor(f/24)%60).padStart(2,'0')+(step<24?'.'+String(f%24).padStart(2,'0'):'');
  const tick=ruler.children[i]||ruler.appendChild(el('span'));
  if(tick.textContent!==text)tick.textContent=text;
  tick.style.left=f*scale+'px';
 }
 while(ruler.children.length>count)ruler.lastChild.remove();
 ruler.onclick=ev=>seek(clamp(Math.round((ev.clientX-ruler.getBoundingClientRect().left)/scale),0,total-1));
}
const sameRow=(a,b)=>a?.length===b.length&&b.every((v,i)=>v===a[i]);

export function ensembleTrack(host,project,{reuse=false,edit,decode,preview,stop,seek,frame,scale,snap,status,onSelect}){
 const scroller=document.getElementById('cutScroller'),controls=document.getElementById('voiceEditPanel'),ruler=document.getElementById('editRuler');
 const entries=dialogueEvents(project);
 const cuts=[0];for(const s of project.shots)cuts.push(cuts.at(-1)+s.frames);
 const total=cuts.at(-1),tracks=[...new Set([...(project.dialogueTracks||[]),...entries.map(e=>e.track)])];
 renderRuler(ruler,total,scale,seek);
 // 比对会影响这条轨的资料，录音只比较引用值。连续改机位时不再序列化录音或重挂波形。
 const rows=entries.map(({line,shot,key,start,end,head,tail,track})=>[
  line,shot.id,shot.name,key,start,end,head,tail,track,line.text,line.speaker,line.clip,line.samples,line.muted,line.gainDb,line.timelineFrame,line.audioPin
 ]);
 const layout=lastTrackLayout;
 if(reuse&&lastProject===project&&layout&&sameRow(layout.tracks,tracks)&&sameRow(layout.cuts,cuts)&&
    rows.length===layout.rows.length&&rows.every((row,i)=>sameRow(layout.rows[i],row))){
  if(layout.scale!==scale){layout.scale=scale;layout.reposition.forEach(update=>update());}
  return;
 }
 const currentLayout={rows,tracks,cuts,scale,reposition:[]};
 lastTrackLayout=currentLayout;
 const scrollTop=host.scrollTop;waveObserver?.disconnect();host.replaceChildren();
 // 只解码视窗附近的波形。百镜工程在初次进入时仍可立即拖动时间线。
 const pendingWave=new WeakMap();
 waveObserver=new IntersectionObserver(records=>{
  for(const r of records){if(!r.isIntersecting)continue;const task=pendingWave.get(r.target);waveObserver.unobserve(r.target);if(task)task();}
 },{root:scroller,rootMargin:'96px'});
 if(lastProject!==project){selection=expandedTiming=null;lastProject=project;}
 const commit=fn=>edit(fn,{visual:false,retime:false});
 function editor(){
  document.querySelector('#rail .voiceAnchor')?.classList.remove('voiceAnchor');
  controls.replaceChildren();const e=entries.find(e=>e.line===selection);controls.hidden=!e;if(!e)return;
  const {line}=e;
  const top=el('div',undefined,'voiceTop'),caption=el('h3','对白'),close=el('button','×');
  close.type='button';close.title='返回镜头属性';close.setAttribute('aria-label',close.title);close.onclick=clearVoiceSelection;
  top.append(caption,close);controls.append(top,el('small',line.speaker,'voiceSpeaker'),el('p',line.text,'voiceTranscript'));
  const actions=el('div',undefined,'voiceActions'),basic=el('div',undefined,'voiceBasic');
  const timing=el('details'),summary=el('summary','精确剪点');timing.append(summary);
  // 每次改值都会重绘时间线，记住用户展开的参数页，连续修剪时不用重复展开。
  timing.open=expandedTiming&&expandedTiming===line;
  timing.ontoggle=()=>{if(!timing.isConnected)return;if(timing.open)expandedTiming=line;else if(expandedTiming===line)expandedTiming=null;};
  controls.append(actions,basic,timing);
  const btn=(parent,text,title,fn)=>{const b=el('button',text);b.title=title;b.setAttribute('aria-label',title);b.onclick=fn;parent.append(b);return b;};
  btn(actions,'试听','试听这句对白',()=>preview(line).catch(err=>status(err.message))).disabled=!line.clip;
  btn(actions,'停止','停止试听',stop).disabled=!line.clip;
  btn(actions,line.muted?'取消静音':'静音',line.muted?'取消此句静音':'将此句静音',()=>commit(()=>line.muted=!line.muted));
  function field(parent,name,key,value,min,max,apply){
   const label=el('label',name),input=el('input');Object.assign(input,{type:'number',min,max,step:1,value});input.dataset.voice=key;
   input.onchange=()=>{if(!Number.isFinite(input.valueAsNumber)){input.value=value;return;}commit(()=>apply(clamp(Math.round(input.valueAsNumber),min,max)));};label.append(input);parent.append(label);
  }
  const label=el('label','轨道'),which=el('select');which.setAttribute('aria-label','对白轨道');
  for(const name of tracks)which.add(new Option(name,name,name===e.track,name===e.track));which.onchange=()=>commit(()=>line.track=which.value);label.append(which);basic.append(label);
  if(line.clip)field(basic,'音量 · dB','gainDb',line.gainDb||0,-48,12,v=>line.gainDb=v);
  field(timing,'时间线入点 · 帧','frame',e.start,0,Math.max(0,total-e.frames),v=>moveDialogue(e,v));
  if(line.clip){
   field(timing,'句首裁剪 · 帧','trimHead',e.head,Math.max(0,e.head-e.start),sourceFrames(line)-e.tail-1,v=>{moveDialogue(e,e.start+v-e.head);line.trimHead=v;});
   field(timing,'句尾裁剪 · 帧','trimTail',e.tail,Math.max(0,sourceFrames(line)-e.head-total+e.start),sourceFrames(line)-e.head-1,v=>line.trimTail=v);
  }
  const pinned=Number.isInteger(line.timelineFrame);
  const link=btn(timing,pinned?'固定在时间线':'跟随原镜头',pinned?'改为跟随原镜头':'将此句固定在时间线',()=>commit(()=>setDialoguePinned(e,!pinned)));
  link.setAttribute('aria-pressed',String(pinned));
  if(pinned&&!line.audioPin){
   // 旧版把手拖与主动固定都记为绝对帧，只有由用户选择才改用随镜偏移。
   const legacy=entries.filter(v=>Number.isInteger(v.line.timelineFrame)&&!v.line.audioPin);
   const note=el('small','旧版入点，已保留原位置。');timing.append(note);
   if(legacy.length>1)btn(timing,'旧版对白全部随镜','将 '+legacy.length+' 句旧版绝对入点转为跟随各自原镜头',()=>commit(()=>{
    for(const item of legacy)setDialoguePinned(item,false);
   }));
  }
  if(!pinned){
   const card=document.querySelector('#rail .clip[data-i="'+e.key.split('.')[0]+'"]');
   card?.classList.add('voiceAnchor');
   top.after(el('small','跟随 '+e.shot.id+' · '+e.shot.name,'voiceAnchorName'));
  }


 }
 const lanes=new Map();
 function rowFor(track,sub){
  const row=el('div',undefined,'mixRow'),label=el('span',track+(sub?' '+(sub+1):''),'mixLabel'),lane=el('div',undefined,'mixLane');
  row.dataset.track=track;row.append(label,lane);host.append(row);
  return {lane,end:0};
 }
 for(const e of entries){
  const group=lanes.get(e.track)||[];let row=group.find(r=>r.end<=e.start);
  if(!row){row=rowFor(e.track,group.length);group.push(row);lanes.set(e.track,group);}
  row.end=e.end;
  const {line}=e,clip=el('button',undefined,'mixClip'+(line.muted?' muted':'')+(e.line===selection?' selected':'')),wave=el('canvas'),name=el('span',(line.clip?'':'待配 · ')+line.text,'mixText');
  const head=el('i',undefined,'mixHandle head'),tail=el('i',undefined,'mixHandle tail');head.title='拖动剪句首';tail.title='拖动剪句尾';
  clip.dataset.audio=e.key;clip.dataset.line=e.key.split('.')[1];
  function reposition(){
   clip.style.left=e.start*currentLayout.scale+'px';
   clip.style.width=Math.max(2,Math.min(e.frames,total-e.start)*currentLayout.scale)+'px';
  }
  reposition();currentLayout.reposition.push(reposition);
  clip.setAttribute('aria-label',line.speaker+' · '+line.text);clip.title=line.speaker+' · '+line.text+'（拖中间移动，拖两端裁剪）';
  wave.width=Math.max(24,Math.min(640,Math.ceil(e.frames*scale)));wave.height=24;
  clip.append(wave,name);if(line.clip)clip.append(head,tail);row.lane.append(clip);
  pendingWave.set(clip,()=>drawWave(wave,line,decode).catch(()=>{clip.title+='（波形暂不可用）';}));waveObserver.observe(clip);
  function select(){selection=e.line;for(const n of host.querySelectorAll('.selected'))n.classList.remove('selected');clip.classList.add('selected');const revealed=controls.hidden;editor();if(revealed)enterSurface(controls);onSelect?.();}
  clip.onclick=select;
  clip.onpointerdown=down=>{
   if(down.button!==0)return;
   down.preventDefault();stop();
   const scale=currentLayout.scale;
   const firstX=down.clientX,firstY=down.clientY,originScroll=scroller.scrollLeft,kind=down.target===head?'head':down.target===tail?'tail':'move';
   const full=sourceFrames(line);let state,drag=false,timer,ev=down;
   clip.setPointerCapture(down.pointerId);
   function update(){
    const delta=Math.round((ev.clientX-firstX+scroller.scrollLeft-originScroll)/scale);
    const snapTo=n=>{if(ev.altKey||!snap())return n;let best=n,distance=5/scale;for(const c of [frame(),...cuts]){if(Math.abs(c-n)<distance){distance=Math.abs(c-n);best=c;}}return best;};
    let start=e.start,h=e.head,t=e.tail,track=e.track;
    if(kind==='move'){
     start=clamp(snapTo(e.start+delta),0,total-e.frames);
     track=document.elementFromPoint(ev.clientX,ev.clientY)?.closest('.mixRow')?.dataset.track||track;
    }else if(kind==='head'){
     const newStart=clamp(snapTo(e.start+delta),Math.max(0,e.start-h),e.end-1);h+=newStart-e.start;start=newStart;
    }else{const newEnd=clamp(snapTo(e.end+delta),e.start+1,Math.min(total,e.end+t));t-=newEnd-e.end;}
    state={start,h,t,track};clip.style.left=start*scale+'px';clip.style.width=Math.max(2,(full?full-h-t:e.frames)*scale)+'px';
    const dest=[...host.querySelectorAll('.mixRow')].find(n=>n.dataset.track===track);
    clip.style.transform='translateY('+((dest?.offsetTop||0)-row.lane.parentElement.offsetTop)+'px)';
    clip.dataset.position=start+' f';clip.classList.add('dragging');
   }
   clip.onpointermove=move=>{
    ev=move;if(!drag && Math.hypot(ev.clientX-firstX,ev.clientY-firstY)<4)return;
    if(!drag){drag=true;timer=setInterval(()=>{const r=scroller.getBoundingClientRect();if(ev.clientX>r.right-16){scroller.scrollLeft+=14;update();}else if(ev.clientX<r.left+16){scroller.scrollLeft-=14;update();}},40);}
    update();
   };
   const finish=cancel=>{
    clearInterval(timer);clip.onpointermove=clip.onpointercancel=clip.onpointerup=null;
    clip.style.transform='';clip.classList.remove('dragging');delete clip.dataset.position;
    reposition();
    if(cancel)return;
    if(!drag){select();return;}
    selection=e.line;onSelect?.();commit(()=>{
     if(kind==='move'){moveDialogue(e,state.start);line.track=state.track;}
     else{moveDialogue(e,state.start);line.trimHead=state.h;line.trimTail=state.t;}
    });
   };
   clip.onpointerup=()=>finish(false);clip.onpointercancel=()=>finish(true);
  };
 }
 // 依轨名聚合行，同轨重叠的句子自动占用子行；普通用户不需要预设角色数量。
 for(const t of tracks){
  const group=lanes.get(t)||[rowFor(t,0)];for(const r of group)host.append(r.lane.parentNode);
 }
 if(!tracks.length)host.append(el('span','暂无对白','mixEmpty'));
 editor();host.scrollTop=scrollTop;
}
