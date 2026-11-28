import {motion} from './motion.js';
import {physics} from './performance.js';
import {defaultRampPercent} from './camera-path.js';

const sameLength={retime:false};
const rounded=(value,digits=2)=>Number(value.toFixed(digits));
const carRole=r=>['汽车','赛车'].includes(r.profile);
function node(tag,text){
 const el=document.createElement(tag);if(text!=null)el.textContent=text;return el;
}
function hint(host,text){
 const el=node('p',text);el.className='hint';host.append(el);return el;
}
function row(host,label,el){
 const wrapper=node('label',label);wrapper.append(el);host.append(wrapper);return el;
}
function number(host,label,id,value,{min,max,step='any',empty=false},change){
 const el=node('input');el.type='number';el.id=id;el.step=step;el.min=min;el.max=max;
 el.value=value??'';if(empty)el.placeholder='自动';
 el.oninput=()=>el.setCustomValidity('');
 if(change)el.onchange=()=>{
  if(!el.value && !el.validity.badInput && empty){change(null);return;}
  if(!el.value||!el.validity.valid||!Number.isFinite(el.valueAsNumber)){
   el.setCustomValidity('请输入 '+min+' 到 '+max+' 范围内的有效数值。');el.reportValidity();return;
  }
  change(el.valueAsNumber);
 };
 return row(host,label,el);
}
function select(host,label,id,choices,value,change){
 const el=node('select');el.id=id;for(const [key,title] of choices)el.add(new Option(title,key));
 el.value=value;el.onchange=()=>change(el.value);return row(host,label,el);
}
function button(host,id,title,action){
 const el=node('button',title);el.type='button';el.id=id;el.onclick=action;host.append(el);return el;
}
function details(host,title){
 const el=node('details');el.append(node('summary',title));host.append(el);return el;
}
function pair(host){const el=node('div');el.className='duo';host.append(el);return el;}

// 给一段已拍好的轨迹指定时间钉。只改中间的到达时刻，首尾位置、路线和镜长都保留。
export function setTimingPoint(a,frames,source,play){
 if(![source,play].every(n=>Number.isInteger(n)&&n>=1&&n<frames))throw Error('动作点必须位于本镜的首尾之间。');
 if(source===play)delete a.takeTiming;else a.takeTiming={source:source/frames,play:play/frames};
}
export function cameraTravelSeconds(s){
 return Math.max(0,s.frames-1)/24*(1-(s.camHoldIn||0)-(s.camHoldOut||0));
}
export function setCameraTravelSeconds(s,seconds){
 const span=(s.frames-1)/24,start=s.camHoldIn||0;
 if(span<=0||!Number.isFinite(seconds)||seconds<1/24-1e-8||seconds>span*(1-start)+1e-8)throw Error('运镜用时须在第一帧与本镜结束之间。');
 // 保留起动时刻及机位关键帧，通过调整落幅停留来决定相机何时到达终点。
 s.camHoldOut=Math.max(0,1-start-seconds/span);
}
function renderCamera(host,s,edit){
 host.append(node('h3','运镜速度'));
 const change=fn=>edit(fn,sameLength);
 const span=(s.frames-1)/24;
 if(span<=0){hint(host,'单帧镜头没有运镜时段。');return;}
 // 跟拍时，跟随位移由主体驱动。这里调的是摄影机自身从起点到终点的进度。
 if(s.cameraFollow||s.trackingId||s.trackFixture)hint(host,'跟拍位移随主体。此处调整首尾机位之间的过渡。');
 else if(s.cameraPath!=='曲线' && JSON.stringify(s.cameras[0])===JSON.stringify(s.cameras[1]))hint(host,'首尾机位相同，设置两端机位后可看到运镜变化。');
 const max=Math.max(1/24,span*(1-(s.camHoldIn||0)));
 const time=node('input');time.type='number';time.id='cameraSeconds';time.step='any';time.min=rounded(1/24,4);time.max=rounded(max,4);
 time.value=rounded(cameraTravelSeconds(s),4);row(host,'运镜用时 · 秒',time);
 time.onchange=()=>{if(!time.value||!time.reportValidity())return;change(()=>setCameraTravelSeconds(s,Math.max(1/24,Math.min(max,time.valueAsNumber))));};
 const curves=['平滑','匀速','缓入缓出','渐快','渐慢','自定义'];
 select(host,'速度曲线','camEase',curves.map(k=>[k,k]),s.camEase||'平滑',v=>change(()=>{s.camEase=v;s.cameraEaseChosen=true;}));
 if(s.camEase==='自定义'){
  for(const [key,other,label] of [['camRisePct','camFallPct','缓入'],['camFallPct','camRisePct','缓出']]){
   const el=node('input'),out=node('output');el.id=key;el.type='range';el.min=0;el.max=100-(s[other]??defaultRampPercent);
   el.value=s[key]??defaultRampPercent;
   const wrap=node('div'),caption=node('label',label);wrap.className='speedRamp';caption.htmlFor=key;out.setAttribute('for',key);
   const show=()=>{out.value=el.value+'%';};el.oninput=show;show();wrap.append(caption,el,out);host.append(wrap);
   el.onchange=()=>{const n=Number(el.value);change(()=>{s[key]=n;});document.getElementById(key)?.focus({preventScroll:true});};
  }
 }
 const extra=details(host,'起幅与落幅停留');
 for(const [key,other,label] of [['camHoldIn','camHoldOut','起幅停留'],['camHoldOut','camHoldIn','落幅停留']]){
  const maxPct=Math.max(0,Math.floor(100*(1-(s[other]||0)-1/(s.frames-1))+1e-8));
  number(extra,label+' %',key,rounded((s[key]||0)*100),{min:0,max:Math.max(maxPct,rounded((s[key]||0)*100)),step:'any'},v=>change(()=>{s[key]=v/100;}));
 }
}
function recordedSpeed(host,s,a,edit){
 if(s.frames<=2){hint(host,'该镜没有可移动的中间帧。');return;}
 const center=Math.floor(s.frames/2),limits={min:1,max:s.frames-1,step:1};
 const src=Math.round((a.takeTiming?.source??center/s.frames)*s.frames),dst=Math.round((a.takeTiming?.play??center/s.frames)*s.frames);
 number(host,'前段速度 · 倍','takeSpeed',rounded(src/dst,3),{min:Math.floor(src/(s.frames-1)*1000)/1000,max:src},factor=>{
  const arrival=Math.max(1,Math.min(s.frames-1,Math.round(src/factor)));
  edit(()=>setTimingPoint(a,s.frames,src,arrival),sameLength);
 });
 const group=pair(host);
 const source=number(group,'原动作帧','timeSource',src,limits);
 const dest=number(group,'改在第几帧到达','timePlay',dst,limits);
 const bar=node('div');bar.className='row';host.append(bar);
 button(bar,'setTime','应用变速',()=>{
  for(const el of [source,dest]){el.required=true;if(!el.reportValidity())return;}
  edit(()=>setTimingPoint(a,s.frames,source.valueAsNumber,dest.valueAsNumber),sameLength);
 });
 button(bar,'clearTime','恢复原速',()=>edit(()=>delete a.takeTiming,sameLength)).disabled=!a.takeTiming;
 hint(host,'把动作帧提前，前段加快；推后则前段放慢。');
}
function freeSpeed(host,p,s,a,r,edit){
 const motor=carRole(r),preset=physics(r),factor=motor?3.6:1,unit=motor?'km/h':'m/s';
 const nominal=a.targetMps??(r.float?(r.floatMps??1.8):['跑','跳越'].includes(a.action)?(r.runMps??preset.run):(r.walkMps??preset.walk));
 const cap=Math.max(preset.cap,nominal);
 // 固定走位和剪点时，目标是允许达到的上限。太慢则无法按时抵达，由 edit 的撤销快照还原此次操作。
 const change=fn=>edit(()=>{
  // 连续运动的出入镜速度会相互约束。只拒绝本次操作造成的超时，避免旧片中无关问题挡住调速。
  const tracks=[];
  for(const current of p.shots){
   if(current.scene!==s.scene)continue;
   const track=current.actions.find(other=>other.actor===a.actor);
   if(track&&!track.takeKeys?.length&&!track.teleport&&!track.rideOn){
    tracks.push([current,track,Math.max(current.frames,motion(p,current,track).minFrames)]);
   }
  }
  fn();
  for(const [current,track,budget] of tracks){
   if(motion(p,current,track).minFrames>budget)throw Error(current.id+' 的路线来不及走完。请提高目标速度，或先延长镜头。');
  }
 },sameLength);
 number(host,'目标'+(motor?'车速':'速度')+' · '+unit,motor?'vehicleKph':'personMps',rounded(nominal*(a.speed||1)*factor),{min:rounded(.05*factor),max:rounded(cap*factor)},v=>change(()=>{a.targetMps=v/factor;a.speed=1;}));
 const timing=details(host,'起停与剪点速度');
 for(const [key,label] of [['holdIn','起动前停留'],['holdOut','到位后停留']]){
  number(timing,label+' %',key,rounded((a[key]||0)*100),{min:0,max:45},v=>change(()=>{a[key]=v/100;}));
 }
 for(const [key,flag,caption] of [['entryMps','enterMoving','入镜'],['exitMps','leaveMoving','出镜']]){
  if(motor)number(timing,caption+'速度 · km/h',key==='entryMps'?'entryKph':'exitKph',a[key]!=null?rounded(a[key]*factor):null,{min:0,max:rounded(cap*factor),empty:true},v=>change(()=>{
   if(v===null){delete a[key];delete a[flag];}else{a[key]=v/factor;a[flag]=v>0;}
  }));
  select(timing,caption+'状态',flag,[['auto','衔接相邻镜头'],['yes','已经在移动'],['no','静止']],a[flag]==null?'auto':a[flag]?'yes':'no',v=>change(()=>{
   delete a[key];if(v==='auto')delete a[flag];else a[flag]=v==='yes';
  }));
 }
}
export function renderSpeedInspector(host,{project:p,shot:s,frame=0,actorId,onActor,edit}){
 host.replaceChildren(node('h3','主体速度'));
 const a=s.actions.find(v=>v.actor===actorId)||s.actions[0];
 if(a){
  const name=id=>p.roles.find(v=>v.id===id)?.name||id;
  select(host,'调谁的速度','speedSubject',s.actions.map(v=>[v.actor,name(v.actor)]),a.actor,onActor);
  const r=p.roles.find(v=>v.id===a.actor),vehicle=carRole(r);
  if(a.rideOn){
   hint(host,'随'+name(a.rideOn.actor)+'移动。');
   if(s.actions.some(v=>v.actor===a.rideOn.actor))button(host,'carrierSpeed','调载具速度',()=>onActor(a.rideOn.actor));
  }else if(a.teleport){
   hint(host,'瞬移直接切换位置，发生帧可在「调度」里调整。');
  }else{
   const travel=motion(p,s,a),factor=vehicle?3.6:1,unit=vehicle?'km/h':'m/s';
   if(vehicle){
    const meter=node('output',(travel.frameAt(frame/Math.max(1,s.frames-1)).speed*factor).toFixed(1));meter.id='liveVehicleKph';
    const line=node('div'),label=node('label','当前车速'),reading=node('span'),suffix=node('span',unit);
    line.className='propertyRow liveSpeed';label.htmlFor=meter.id;reading.className='speedReading';suffix.className='speedUnit';
    suffix.id='vehicleSpeedUnit';meter.setAttribute('aria-describedby',suffix.id);meter.setAttribute('aria-live','off');
    reading.append(meter,suffix);line.append(label,reading);host.append(line);
   }
   hint(host,travel.distance<.005?'本镜原地。平移速度只在有位移时生效。':'路程 '+rounded(travel.distance)+'\u00a0米　·　峰值 '+rounded(travel.peak*factor)+'\u00a0'+unit);
   if(a.takeKeys?.length>1)recordedSpeed(host,s,a,edit);else freeSpeed(host,p,s,a,r,edit);
  }
 }
 host.append(Object.assign(node('div'),{className:'sep'}));renderCamera(host,s,edit);
}
