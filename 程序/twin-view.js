import Split from 'split.js';
import {Stage} from './stage.js';
import sheet from './twin-view.css';

const css=document.createElement('style');
css.textContent=sheet;document.head.append(css);
const fps=24, gap=8;
function button(label,tip,fn){
 const b=document.createElement('button');b.type='button';b.textContent=label;b.title=tip;b.setAttribute('aria-label',tip);b.onclick=fn;return b;
}

export function createTwinView({screen,read,selectKey,exit,onError}){
 const well=screen.parentElement,page=screen.closest('#stagePage');
 let session=null,ratio=50;
 function deactivate(){
  if(!session)return;
  const s=session;session=null;
  cancelAnimationFrame(s.request);
  document.removeEventListener('visibilitychange',s.visibility);
  s.change?.disconnect();s.split?.destroy();s.preview?.dispose();
  well.prepend(screen);s.edit.remove();s.loop.remove();well.classList.remove('duet');
 }
 function enter(kind){
  if(session)return;
  const edit=document.createElement('div'),loop=document.createElement('div');
  edit.className=loop.className='duetPane';
  const isActor=kind==='actor',subject=isActor?'站位':'机位';
  const bar=document.createElement('div');bar.className='duetControls';bar.setAttribute('role','group');bar.setAttribute('aria-label',subject+'关键帧');
  const keys=(isActor?['起点','终点']:['首帧','尾帧']).map((name,i)=>button(name,'编辑本镜'+name+subject,()=>selectKey(i)));
  bar.append(...keys,button('完成','结束拖'+(isActor?'人物':'机位')+'并恢复单画面',exit));
  edit.append(bar,screen);
  const view=document.createElement('div');view.className='loopScreen';view.setAttribute('role','img');view.setAttribute('aria-label','当前镜头实时循环预览');
  const label=document.createElement('span');label.className='duetBadge';label.textContent='本镜循环';label.title='独立循环播放当前镜头，静音';
  loop.append(view,label);well.append(edit,loop);well.classList.add('duet');
  const s=session={kind,edit,loop,keys,preview:null,request:0,change:null,split:null,visibility:null};
  let start=0,last=-Infinity,shotId,limit=640,slow=0;
  try{
   s.preview=new Stage(view,{offscreen:true});
   s.preview.onError=onError;
   const min=()=>Math.max(36,Math.min(140,well.clientWidth*.23));
   s.split=Split([edit,loop],{sizes:[ratio,100-ratio],minSize:min(),gutterSize:gap,snapOffset:0,
    gutter:()=>{
     const divider=document.createElement('div');divider.className='duetDivider';divider.tabIndex=0;
     divider.setAttribute('role','separator');divider.setAttribute('aria-orientation','vertical');divider.setAttribute('aria-label','调整两侧预览宽度');
     divider.title='拖动调整双画面宽度，双击平分';
     function size(value){
      const edge=Math.min(45,(min()+gap/2)*100/Math.max(1,well.clientWidth));
      ratio=Math.min(100-edge,Math.max(edge,value));
      s.split.setSizes([ratio,100-ratio]);divider.setAttribute('aria-valuenow',String(Math.round(ratio)));
     }
     divider.setAttribute('aria-valuenow',String(Math.round(ratio)));
     divider.ondblclick=()=>size(50);
     divider.onkeydown=e=>{
      if(!['Home','Enter','ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      size(e.key==='Home'||e.key==='Enter'?50:ratio+(e.key==='ArrowRight'?2:-2));
     };return divider;
    },
    onDrag:sizes=>well.querySelector('.duetDivider')?.setAttribute('aria-valuenow',String(Math.round(sizes[0]))),
    onDragEnd:sizes=>{ratio=sizes[0];}
   });
   const tick=now=>{
    if(session!==s)return;
    s.request=requestAnimationFrame(tick);
    if(now-last<1000/fps-1)return;
    const {project,shot,busy}=read();if(busy||!shot)return;
    // 右侧只读取镜头数据。用真实经过的时间定帧，拖动、重绘检查器和切换端点都不重置循环。
    if(shot.id!==shotId){shotId=shot.id;start=now;}
    const n=Math.floor((now-start)*fps/1000)%shot.frames;
    const units=Math.max(4,Math.ceil(Math.min(limit,view.clientWidth*(devicePixelRatio||1))/16));
    if(s.preview.r.domElement.width!==units*16)s.preview.resize(units*16,units*9);
    const begin=performance.now();
    try{s.preview.at(project,shot,n/Math.max(1,shot.frames-1));}
    catch(error){deactivate();onError('循环预览中断：'+error.message);return;}
    // 保留双窗的显示面积。复杂场景卡顿时只降低右窗内部采样分辨率，左窗继续优先响应拖动。
    if(last!==-Infinity && (now-last>80||performance.now()-begin>27)){if(++slow>=6){limit=Math.max(240,limit*.75);slow=0;}}
    else slow=Math.max(0,slow-1);
    view.dataset.frame=String(n);view.dataset.shot=shot.id;last=now;
   };
   s.visibility=()=>{
    cancelAnimationFrame(s.request);s.request=0;
    if(!document.hidden&&!page.hidden&&!(innerWidth<=720&&page.classList.contains('mobileEditing')&&!page.classList.contains('previewExpanded'))){
     last=-Infinity;s.request=requestAnimationFrame(tick);
    }
   };
   document.addEventListener('visibilitychange',s.visibility);
   s.change=new MutationObserver(s.visibility);
   s.change.observe(page,{attributes:true,attributeFilter:['class','hidden']});s.visibility();
  }catch(error){
   // GPU 无法再创建一个上下文时，保住左侧机位的编辑。
   onError('循环预览暂不可用：'+error.message);view.textContent='循环预览暂不可用';
  }
 }
 return {show(kind,key){
  if(session&&session.kind!==kind)deactivate();
  if(!kind)return;
  enter(kind);session.keys.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===key)));
 },close:deactivate};
}
