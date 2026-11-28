const defaults={
 bendHeight:[-15,15],yaw:[-180,180],scale:[.02,30],
 'block-w':[.01,80],'block-h':[.01,40],'block-d':[.01,80],'block-yaw':[-180,180],'block-scale':[.02,30],
 fixtureAxis0:[-30,30],fixtureAxis1:[-10,10],fixtureAxis2:[-30,30]
};
function bounds(id){
 if(!id.startsWith('cue_'))return defaults[id]||[-180,180];
 const cue=id.slice(4);
 if(['yaw','lean','bank','look','pitch'].includes(cue))return [-180,180];
 if(cue==='signal')return [-14400,14400];
 return [['attack','release'].includes(cue)?1:0,14400];
}

let committingWheel=null,refreshTimer,removeLeave;
export function refreshAfterWheel(render){
 clearTimeout(refreshTimer);
 removeLeave?.();removeLeave=null;
 if(!committingWheel){render();return;}
 // Chrome 会把连续滚轮交给同一个控件。在指针下面拆掉它，后几格可能落到面板上。
 // 数据和预览照常逐格更新，只将依赖该数值的其余属性延后到停手时统一刷新。
 const range=committingWheel;
 function finish(){
  removeLeave?.();removeLeave=null;
  if(!range.isConnected)return;
  const focused=document.activeElement===range,host=range.closest('#inspector');
  const top=range.getBoundingClientRect().top;
  render();
  const next=document.getElementById(range.id);
  if(host&&next)host.scrollTop+=next.getBoundingClientRect().top-top;
  if(focused)next?.focus({preventScroll:true});
 }
 refreshTimer=setTimeout(()=>{
  if(!range.isConnected)return;
  if(!range.matches(':hover')){finish();return;}
  // 用户会停一下看画面再接着滚。指针还在手柄上时保留该控件，移开再重建依赖项。
  range.addEventListener('pointerleave',finish,{once:true});
  removeLeave=()=>range.removeEventListener('pointerleave',finish);
 },220);
}

const wheelPanels=new WeakSet();
function enableWheelNudge(host){
 if(wheelPanels.has(host))return;
 wheelPanels.add(host);
 let owner=null,pending=0,lastTime=0;
 // 在长期保留的面板上注册非被动监听，Chrome 在重绘后仍能及时阻止滚轮滚走面板。
 host.addEventListener('wheel',event=>{
  const range=event.target;
  if(!range.matches?.('input[type=range]')||range.disabled||event.defaultPrevented||event.ctrlKey||
     event.metaKey||event.altKey||event.shiftKey||!event.deltaY||Math.abs(event.deltaX)>Math.abs(event.deltaY))return;
  if(owner!==range){owner=range;pending=0;}
  event.preventDefault();
  const direction=Math.sign(event.deltaY);
  if(event.timeStamp-lastTime>220||Math.sign(pending)!==direction)pending=0;
  lastTime=event.timeStamp;
  // Chrome 可能把相邻的滚轮格合在同一个事件里。保留格数，触控板的细小增量则继续累计。
  const ordinary=event.deltaMode===0&&Math.abs(event.deltaY)>=100;
  pending+=event.deltaMode===0?event.deltaY:direction*32;
  if(Math.abs(pending)<32)return;
  const steps=ordinary?Math.max(1,Math.round(Math.abs(pending)/120)):Math.floor(Math.abs(pending)/32);
  pending=ordinary?0:pending-direction*steps*32;
  const previous=range.value;
  if(direction<0)range.stepUp(steps);else range.stepDown(steps);
  if(range.value===previous)return;
  committingWheel=range;
  try{
   range.dispatchEvent(new Event('input',{bubbles:true}));
   range.dispatchEvent(new Event('change',{bubbles:true}));
  }finally{committingWheel=null;}
 },{passive:false});
 host.addEventListener('pointerout',event=>{if(event.target===owner){owner=null;pending=0;}});
}

export function upgradeNumericControls(host){
 for(const input of host.querySelectorAll('input[type=number]:not([hidden])')){
  const previous=input.closest('.rangeField')?.querySelector('input[type=range]');
  if(previous){
   const value=document.createElement('output');value.htmlFor=previous.id;
   const show=v=>{value.value=v;previous.setAttribute('aria-valuetext',v);};
   previous.addEventListener('input',()=>show(previous.value));show(input.value);
   input.hidden=true;input.tabIndex=-1;input.after(value);continue;
  }
  const label=input.closest('label');
  if(!label||input.readOnly)continue;
  const fallback=bounds(input.id);
  const initial=Number(input.value);
  const min=input.min===''?fallback[0]:Number(input.min),max=input.max===''?fallback[1]:Number(input.max);
  const rawStep=Number(input.step),step=rawStep>0?rawStep:Math.max(.001,Math.min(.1,(max-min)/200));
  const range=document.createElement('input'),value=document.createElement('output'),control=document.createElement('span');
  range.type='range';range.id=input.id+'Slider';range.disabled=input.disabled||max<=min;
  range.min=String(Math.min(min,initial));range.max=String(Math.max(max,initial));
  // 用控件的原步长验证数值。允许保留旧工程中超过默认量程的输入。
  range.step=String(step);range.value=String(input.value===''?Math.max(min,Math.min(max,initial)):initial);
  range.setAttribute('aria-label',label.firstChild?.textContent?.trim()||input.id);
  value.htmlFor=range.id;control.className='inspectorSlider';
  function refresh(){
   value.value=input.value===''?'自动':input.value;
   range.setAttribute('aria-valuetext',value.value);
  }
  range.oninput=()=>{input.value=range.value;refresh();};
  const commit=()=>{
   const focused=document.activeElement===range;
   input.dispatchEvent(new Event('change',{bubbles:true}));
   if(focused)document.getElementById(range.id)?.focus({preventScroll:true});
  };
  range.onchange=commit;
  // 旧面板用数值字段来接秒数、帧号等校验。每次滑动结束才提交，撤销只退一次。
  input.hidden=true;input.tabIndex=-1;control.append(range,value);input.after(control);
  if(input.placeholder==='自动'){
   const automatic=document.createElement('button');automatic.type='button';automatic.textContent='自动';automatic.title='恢复自动计算';
   automatic.onclick=event=>{event.preventDefault();input.value='';refresh();commit();};control.append(automatic);
  }
  refresh();
 }
 for(const range of host.querySelectorAll('input[type=range]'))range.title ||= '滚轮向上增加，向下减少；方向键微调';
 enableWheelNudge(host);
}
