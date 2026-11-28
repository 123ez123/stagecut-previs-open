import {setProgress,taskDuration as duration} from './task-progress.js';
import {workRobotMarkup} from './work-robot.js';
const steps=[['beats','剧情节拍'],['cards','逐镜导演卡'],['review','剪点复核'],['save','保存导演单']];

function setText(element,text){if(element.textContent!==text)element.textContent=text;}

export async function outlineSignature(script,settings,rulesVersion){
 const bytes=new TextEncoder().encode(JSON.stringify([script,settings,rulesVersion??null]));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
}

// 计时独立于轮询。模型沉默时只更新时间，绝不凭经过的秒数填写镜头数或推进阶段。
export function outlineProgress(container,startedAt,framingNames={}){
 container.innerHTML='<div class="outlineProgress"><div class="outlineTop">'+workRobotMarkup()+'<strong id="outlineStageText" data-field="text" role="status"></strong><button type="button" data-field="hide" aria-controls="outlineDetail" aria-expanded="true">收起详情</button></div><progress aria-labelledby="outlineStageText"></progress><ol aria-label="拆镜步骤">'+steps.map(([,label],i)=>'<li><span aria-hidden="true">'+(i+1)+'</span>'+label+'</li>').join('')+'</ol>'+
 '<div id="outlineDetail"><div role="status" aria-live="polite" aria-atomic="true"><p data-field="detail"></p><p data-field="counts"></p></div>'+
 '<details class="outlineDraft" open hidden><summary>已生成草稿<span data-field="sample"></span></summary><ol data-field="draft"></ol></details>'+
 '<div class="outlineClock"><span data-field="age"></span><span data-field="since"></span></div><p data-field="contact"></p>'+
 '</div></div>';
 const el=Object.fromEntries(Array.from(container.querySelectorAll('[data-field]'),v=>[v.dataset.field,v]));
 const details=container.querySelector('#outlineDetail');
 const robot=container.querySelector('.workRobot');
 let stopped=false;
 function animate(){robot.dataset.working=String(!stopped&&!details.hidden);}
 animate();
 function expand(open){
  details.hidden=!open;el.hide.setAttribute('aria-expanded',String(open));el.hide.textContent=open?'收起详情':'展开详情';
  animate();
 }
 el.hide.onclick=()=>expand(details.hidden);
 const markers=Array.from(container.querySelectorAll('ol[aria-label="拆镜步骤"] li'));
 let began=startedAt,lastUpdate=0,lastKey='',phase='',connection='',waiting=false,draftKey='',stageText='';
 function preview(p){
  if(!Array.isArray(p.previewBeats)&&!Array.isArray(p.previewCards))return;
  const beats=p.previewBeats||[],cards=p.previewCards||[];
  const key=JSON.stringify([beats,cards,p.reviewedCards||0]);if(key===draftKey)return;
  draftKey=key;
  const rows=[
   ...cards.map((item,i)=>[[item.id,framingNames[item.framing]??item.framing,i<(p.reviewedCards||0)?'已复核':'待复核'].filter(Boolean).join(' · '),item.purpose]),
   ...beats.map((item,i)=>['节拍 '+(i+1)+(item.scene?' · '+item.scene:''),item.change||item.source])
  ];
  const details=el.draft.closest('details');details.hidden=rows.length===0;
  if(!rows.length)return;
  const sample=rows[0];setText(el.sample,sample.join('　'));
  const pos=el.draft.scrollTop;
  const items=rows.map(([title,text])=>{
   const li=document.createElement('li'),b=document.createElement('b'),span=document.createElement('span');
   b.textContent=title;span.textContent=text||'';li.append(b,span);return li;
  });
  el.draft.replaceChildren(...items);el.draft.scrollTop=pos;
 }
 const write=(field,value)=>{setText(el[field],value);el[field].hidden=!value;};
 function clock(){
  const now=Date.now()/1000;
  write('age','总用时 '+duration(now-began));
  write('since',lastUpdate?'距上次进展 '+duration(now-lastUpdate):'');
  const quiet=waiting&&lastUpdate&&now-lastUpdate>=45;
  write('contact',connection||(quiet?'工作台仍能联系后台。AI 尚未返回新的进展，可以稍后再看。':''));
 }
 function update(p,started){
  if(Number.isFinite(started)&&started>0)began=started;
  if(!p)return clock();
  const current=steps.findIndex(([id])=>id===p.phase);
  if(phase!==p.phase){phase=p.phase;markers.forEach((m,i)=>{
   m.classList.toggle('complete',i<current);m.classList.toggle('current',i===current);
   if(i===current)m.setAttribute('aria-current','step');else m.removeAttribute('aria-current');
   setText(m.firstElementChild,i<current?'✓':String(i+1));
  });}
  const counts=[];
  if(p.group>0&&p.groups>0 && !String(p.text||'').includes(p.group+'/'+p.groups))counts.push('第 '+p.group+' / '+p.groups+' 组');
  if(p.beats>0)counts.push('已确认 '+p.beats+' 个节拍');
  if(p.completedCards>0)counts.push('已编写 '+p.completedCards+' 镜');
  if(p.phase==='review'&&Number.isFinite(p.reviewedCards))counts.push('已复核 '+p.reviewedCards+' 镜');
  if(p.attempt>1)counts.push('第 '+p.attempt+(p.maxAttempts?' / '+p.maxAttempts:'')+' 次请求');
  const bar=container.querySelector('progress');
  // 剪点复核有已审镜数；编卡只有通过一整组后才计入进度。
  if(p.phase==='review'&&p.completedCards>0)setProgress(bar,p.reviewedCards,p.completedCards,'镜');
  else if(p.phase==='cards'&&p.groups>0&&p.group>0){
   const ended=p.detail==='本组镜头卡已通过校验';
   setProgress(bar,ended?p.group:p.group-1,p.groups,'组');
  }else setProgress(bar,null,null);
  preview(p);
  stageText=p.text||'正在读取进度…';write('text',connection?'正在重新连接工作台…':stageText);write('detail',p.detail||'');write('counts',counts.join('　·　'));
  const key=[p.phase,p.text,p.detail,p.group,p.completedCards,p.seq].join('|');
  if(p.updatedAt>0)lastUpdate=Number(p.updatedAt);
  else if(key!==lastKey)lastUpdate=Date.now()/1000;
  lastKey=key;waiting=p.state==='waiting'||phase==='legacy';
  clock();
 }
 const timer=setInterval(clock,1000);
 return {update,connection(message){connection=message;write('text',message?'正在重新连接工作台…':stageText);clock();},
  expand(){expand(true);},
  fail(title){
   waiting=false;connection='';clock();
   const step=el.text.textContent;
   container.querySelector('progress').hidden=true;write('text',title);write('detail',step?'上次进展　'+step:'');
  },
  stop(){stopped=true;animate();clearInterval(timer);}};
}

// 临时断线只重查同一个任务号；编辑者改用另一稿时终止本页轮询，后台仍可保留阶段记录。
export async function watchOutline(record,view,get,signal,onReachable){
 let failures=0,seq;
 while(!signal.aborted){
  let state;
  try{
   const url='task/'+record.job+(seq==null?'':'?since='+encodeURIComponent(seq));
   const timeout=AbortSignal.timeout(8000);
   state=await get(url,undefined,typeof AbortSignal.any==='function'?AbortSignal.any([signal,timeout]):timeout);
  }
  catch(e){
   if(signal.aborted)break;
   if(++failures>=4)throw Object.assign(Error('暂时连不上工作台后台，无法确认拆镜进度。可以重新连接这次任务。'),{reconnect:true});
   view.connection('连接工作台中断，正在重连（'+failures+'/3）…');
  }
  if(signal.aborted)break;
  if(state){
   if(onReachable){onReachable();onReachable=null;}
   failures=0;view.connection('');
   if(state.state==='error'){
    if(state.progress)view.update(state.progress,state.startedAt);
    throw Object.assign(Error(state.message||state.error||'导演拆镜失败'),{canRetrySave:state.canRetrySave,reason:state.reason});
   }
   if(state.state==='done')return state;
   if(!state.unchanged){
    const p=state.progress||{phase:'legacy',text:state.message||'后台已接收任务',detail:'正在等待下一条后台进展。'};
    if(p.seq!=null)seq=p.seq;
    view.update(p,state.startedAt??state.start);
   }
  }
  await new Promise(resolve=>setTimeout(resolve,failures?1000*failures:1000));
 }
 throw new DOMException('已收起拆镜进度','AbortError');
}
