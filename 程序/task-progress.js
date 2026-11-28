import {setText} from './interface-motion.js';

const progressViews=new WeakMap();
// 进度只使用后台回执或本机刚完成的工作量。无法计算总量时，原生进度条显示等待状态。
export function setProgress(bar,completed,total,unit=''){
 const measured=Number.isFinite(total)&&total>0&&Number.isFinite(completed)&&completed>=0&&completed<=total;
 const count=measured?completed+' / '+total+(unit?' '+unit:''):'';
 let view=progressViews.get(bar);
 if(!view){
  view=document.createElement('div');view.className='uiProgress';
  bar.before(view);view.append(bar);progressViews.set(bar,view);
 }
 view.hidden=bar.hidden;
 const mode=String(measured);
 if(view.dataset.measuring!==mode)view.dataset.measuring=mode;
 if(measured){
  if(!bar.hasAttribute('max')||bar.max!==total)bar.max=total;
  if(!bar.hasAttribute('value')||bar.value!==completed)bar.value=completed;
  if(bar.getAttribute('aria-valuetext')!==count)bar.setAttribute('aria-valuetext',count);
  const fraction=String(completed/total);
  if(view.style.getPropertyValue('--ui-progress')!==fraction)view.style.setProperty('--ui-progress',fraction);
 }else if(bar.hasAttribute('value')){
  bar.removeAttribute('value');bar.removeAttribute('aria-valuetext');
 }
 return count;
}
export function taskDuration(seconds){
 const t=Math.max(0,Math.floor(seconds));
 return t<60?t+' 秒':Math.floor(t/60)+' 分 '+String(t%60).padStart(2,'0')+' 秒';
}
const show=(node,value)=>{setText(node,value);if(node.hidden===Boolean(value))node.hidden=!value;};

export function renderTaskTiming(host,data,caption='耗时明细'){
 const rows=(data?.rows||[]).filter(row=>typeof row.label==='string'&&Number.isFinite(row.seconds)&&row.seconds>=0);
 let details=host.querySelector('details.taskTiming');
 if(!rows.length){details?.remove();return;}
 if(!details){
  details=document.createElement('details');details.className='taskTiming';
  const summary=document.createElement('summary'),dl=document.createElement('dl'),note=document.createElement('p');
  summary.textContent=caption;details.append(summary,dl,note);host.append(details);
 }
 // 轮询只更新有变化的行；用户展开的面板和键盘焦点都留在原处。
 const list=details.querySelector('dl');
 rows.forEach((row,i)=>{
  let pair=list.children[i];
  if(!pair){pair=document.createElement('div');pair.append(document.createElement('dt'),document.createElement('dd'));list.append(pair);}
  show(pair.firstChild,row.label);show(pair.lastChild,row.seconds<1?'不足 1 秒':taskDuration(row.seconds));
 });
 while(list.children.length>rows.length)list.lastChild.remove();
 show(details.querySelector('p'),'按后台实际经过时间统计，并行阶段只计一次。'+(data.retries?' 已观察到 '+data.retries+' 次分组重试。':''));
}

export const taskMarkup='<section class="taskMeter" aria-label="任务进度"><div class="taskHeading"><strong role="status" id="taskTime"></strong><span id="taskCount"></span></div><p id="taskGroups" hidden></p><p id="taskDetail" hidden></p><progress id="taskProgress" aria-labelledby="taskTime" aria-describedby="taskGroups taskDetail taskCount"></progress><p id="taskClock"></p><p id="taskConnection" role="status" hidden></p><button id="reconnectTask" type="button" hidden>立即重新连接</button><div id="taskTimingHost"></div></section>';

export function runMeter(root){
 const by=id=>root.querySelector('#'+id);
 const title=by('taskTime'),bar=by('taskProgress'),count=by('taskCount'),detail=by('taskDetail'),clock=by('taskClock'),contact=by('taskConnection'),retry=by('reconnectTask');
 let began=Date.now()/1000,updated=began,lastSignal=null,remote=false,stopped=false,connection='',key=null,currentTitle='';
 function tick(){
  if(stopped)return;
  const now=Date.now()/1000,quiet=now-updated;
  show(clock,'已用 '+taskDuration(now-began)+(remote?'　·　距上次进展 '+taskDuration(quiet):''));
  const reachable=lastSignal!==null&&now-lastSignal<12;
  show(contact,connection||(remote&&quiet>=45?(reachable?'后台连接正常，正在等待下一次进展。':'正在确认后台连接…'):''));
 }
 function update(text,p={},fromServer=false){
  remote=fromServer;
  const measured=setProgress(bar,p.completed,p.total,p.unit);
  const performing=p.phase==='rehearse' || (p.unit==='镜'&&/已校验.*镜/.test(text));
  const groups=Array.isArray(p.activeGroups)?p.activeGroups:[];
  let heading=text;
  if(performing){
   if(groups.some(r=>r.state==='validating'))heading='正在校验 AI 返回的镜头';
   else if(groups.some(r=>r.attempt>1))heading='正在重试未通过校验的镜头';
   else if(p.state==='waiting')heading='正在等待 AI 返回镜头';
   else if(measured&&p.completed===p.total)heading='本轮镜头已通过校验';
   else heading='正在按镜头分组排演';
  }
  let line=(p.detail||'').replace(/；(?=第\s*\d+\s*组)/g,'\n');
  const groupCount=Number.isFinite(p.completedGroups)&&Number.isFinite(p.groups)?'批次完成 '+p.completedGroups+' / '+p.groups:'';
  // 兼容上一版任务接续回执，它把已完成批数同时放在摘要和详情中。
  if(groupCount)line=line.replace(/^已完成\s*(\d+)\s*\/\s*(\d+)\s*[批组][。；.，,]\s*/, (all,done,total)=>
   Number(done)===p.completedGroups&&Number(total)===p.groups?'':all);
  show(by('taskGroups'),groupCount);
  const next=[text,line,p.completed,p.total,p.seq].join('|');
  if(Number.isFinite(p.updatedAt))updated=p.updatedAt;
  else if(next!==key)updated=Date.now()/1000;
  key=next;
  currentTitle=heading;show(title,connection?'正在重新连接后台…':heading);show(detail,line);show(count,performing&&measured?'已校验 '+measured:measured);tick();
 }
 function startJob(){by('taskTimingHost').replaceChildren();lastSignal=null;key=null;updated=Date.now()/1000;}
 function signal(started){
  if(Number.isFinite(started))began=Math.min(began,started);
  lastSignal=Date.now()/1000;connection='';retry.hidden=true;show(title,currentTitle);tick();
 }
 function lost(failures,reconnect){
  connection='与后台暂时失去连接，正在重查同一任务（第 '+failures+' 次）。';
  show(title,'正在重新连接后台…');retry.hidden=false;retry.onclick=reconnect;tick();
 }
 const timer=setInterval(tick,1000);
 return {update,startJob,signal,lost,timing:data=>renderTaskTiming(by('taskTimingHost'),data),stop(){stopped=true;clearInterval(timer);retry.onclick=null;}};
}

function pollingDelay(ms,signal,report){
 return new Promise(resolve=>{
  const wake=()=>{clearTimeout(timer);signal?.removeEventListener('abort',wake);resolve();};
  const timer=setTimeout(wake,ms);
  signal?.addEventListener('abort',wake,{once:true});
  report?.(wake);
  if(signal?.aborted)wake();
 });
}

// 网络断开后保持原调用栈和任务号，恢复的是同一次轮询。收起可立即中断本页等待。
export async function pollTask(get,job,label,meter,base={},signal){
 let failures=0,seq;
 meter.startJob();meter.update(label,base,true);
 for(;;){
  signal?.throwIfAborted();
  let state;
  try{
   const timeout=AbortSignal.timeout(8000);
   state=await get('task/'+encodeURIComponent(job)+(seq==null?'':'?since='+encodeURIComponent(seq)),undefined,signal?AbortSignal.any([timeout,signal]):timeout);
   if(!state||!['working','saving','done','error'].includes(state.state))throw Error('无法识别工作台回执');
  }catch{
   signal?.throwIfAborted();
   failures++;
   await pollingDelay(Math.min(10000,failures*1000),signal,wake=>meter.lost(failures,wake));
   continue;
  }
  signal?.throwIfAborted();
  failures=0;meter.signal(state.startedAt);
  if(state.timing)meter.timing?.(state.timing);
  if(state.state==='error'){
   const error=Error(state.message||'任务执行失败');
   error.taskState=state;
   throw error;
  }
  if(state.state==='done')return state.value;
  if(!state.unchanged){
   const p=state.progress||{};
   if(p.seq!=null)seq=p.seq;
   const text=p.text||state.message||label;
   const progress={...base,...p};
   // 批量替换对白时，后台回报的是本镜句数，叠加此前完成的镜头，显示整次替换的口径。
   if(Number.isFinite(base.offset)&&p.unit===base.unit&&Number.isFinite(p.completed)){
    progress.completed=base.offset+p.completed;progress.total=base.total;
   }
   meter.update(text,progress,true);
  }
  await pollingDelay(800,signal);
 }
}
