import {enterSurface,setText} from './interface-motion.js';
import sheet from './single-shot.css';
import {setProgress,taskDuration} from './task-progress.js';
import {handleFlowShortcut} from './script-workflow.js';
import {workRobotMarkup} from './work-robot.js';

const guidance='描述场景、人物和动作，比如：操场边三个人等接力棒，镜头从跑道缓缓推近…';
const voiceErrors={
 'not-allowed':'麦克风权限未开启。可在浏览器中允许使用麦克风，或直接输入需求。',
 'service-not-allowed':'浏览器语音服务不可用，可直接输入需求。',
 'audio-capture':'没有检测到可用的麦克风，可连接麦克风或直接输入需求。',
 'network':'语音服务连接失败，可重新说一遍或直接输入需求。',
 'no-speech':'没有听清，请重新说一遍或直接输入需求。',
 'language-not-supported':'当前浏览器无法识别中文，可直接输入需求。',
};

export function createSingleShot({host,generate,onReady}){
 if(!document.querySelector('style[data-single-shot-style]')){
  const style=document.createElement('style');
  style.dataset.singleShotStyle='';style.textContent=sheet;document.head.append(style);
 }
 const root=document.createElement('div');root.className='singleShot';
 root.innerHTML=`
  <h2><label for="singleBrief">单镜头制作</label></h2>
  <form class="singleComposer">
   <textarea id="singleBrief" name="brief" aria-label="镜头需求" rows="4" autocomplete="off" required></textarea>
   <div class="singleActions">
    <button type="button" id="singleMic" aria-label="语音输入" aria-pressed="false" title="语音输入，说完自动开始">
     <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.5 10.5v1a6.5 6.5 0 0 0 13 0v-1M12 18v3M8.5 21h7"/></svg>
    </button>
    <span class="singleMicNote" role="status"></span>
    <button type="submit" id="singleStart" class="lime">开始</button>
   </div>
  </form>
  <section class="singleWork" aria-label="单镜头搭建进度" hidden>
   ${workRobotMarkup()}
   <div class="singleMeter">
    <div class="singleMeterTitle"><strong id="singleStatus" role="status"></strong><span id="singlePercent" aria-hidden="true"></span></div>
    <progress aria-labelledby="singleStatus"></progress>
    <p class="singleDetail" hidden></p>
    <p class="singleWait" hidden></p>
   </div>
  </section>
  <p class="singleError" role="alert" hidden></p>`;
 host.replaceChildren(root);
 const find=selector=>root.querySelector(selector);
 const form=find('form'),brief=find('textarea'),mic=find('#singleMic'),start=find('#singleStart');
 const micNote=find('.singleMicNote'),work=find('.singleWork'),errorBox=find('.singleError');
 const phase=find('#singleStatus'),percent=find('#singlePercent'),progress=find('progress'),detail=find('.singleDetail'),wait=find('.singleWait');
 const robot=find('.workRobot');
 const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 const voiceAvailable=Boolean(Recognition&&window.isSecureContext);
 const unavailable=window.isSecureContext?'当前浏览器未提供语音输入，可直接打字。':'语音输入需在本机或 HTTPS 页面使用，可直接打字。';
 let recognition=null,pending=false,version=0,disposed=false,generated=null,timer,controller,began;
 brief.placeholder=guidance;

 function controls(){
  const recording=Boolean(recognition);
  brief.readOnly=pending||recording;start.disabled=pending||recording;mic.disabled=pending||!voiceAvailable;
  mic.setAttribute('aria-pressed',String(recording));
  mic.setAttribute('aria-label',recording?'结束语音并生成':'语音输入');
  mic.title=recording?'结束语音并生成':voiceAvailable?'语音输入，说完自动开始':unavailable;
 }
 function message(text){
  const reveal=errorBox.hidden&&text;setText(errorBox,text);errorBox.hidden=!text;if(reveal)enterSurface(errorBox);
 }
 function report(update={}){
  const {text,completed,total,unit,detail:note,startedAt}=update;
  if(Number.isFinite(startedAt))began=Math.min(began,startedAt*1000);
  if(text&&text!==phase.textContent)phase.textContent=text;
  const count=setProgress(progress,completed,total,unit);
  setText(percent,count?Math.floor(completed/total*100)+'%':'');
  setText(detail,note||'');if(detail.hidden===Boolean(note))detail.hidden=!note;
 }
 async function submit(resuming=false){
  if(disposed||pending||recognition)return;
  const text=brief.value.trim();
  if(!text){brief.setCustomValidity('请先描述想拍的镜头。');brief.reportValidity();brief.focus();return;}
  const thisRun=++version;pending=true;
  controls();message('');micNote.textContent='';if(work.hidden){work.hidden=false;enterSurface(work);}
  const alreadyGenerated=generated?.text===text;
  robot.dataset.working=String(!alreadyGenerated);
  controller=new AbortController();
  began=Date.now();
  report({text:alreadyGenerated?'正在打开编辑器…':resuming?'正在查看原任务…':'正在提交镜头需求…'});
  wait.hidden=true;
  timer=setInterval(()=>{
   const seconds=(Date.now()-began)/1000;
   if(seconds>=10){wait.textContent='已用 '+taskDuration(seconds);wait.hidden=false;}
  },1000);
  start.textContent='处理中…';
  try{
   if(!alreadyGenerated){
    const project=await generate(text,update=>{
     if(thisRun===version&&pending)report(update);
    },{resuming,signal:controller.signal});
    if(thisRun!==version)return;
    generated={text,project};
   }
   if(!alreadyGenerated&&(resuming||document.hidden||document.querySelector('#aiSettingsDialog[open]'))){
    report({text:'搭建完成，可以打开结果',completed:5,total:5,unit:'步'});
    start.textContent='打开结果';
    return;
   }
   report({text:'搭建完成，正在打开编辑器…',completed:1,total:1});
   await onReady(generated.project);
   if(thisRun!==version)return;
   generated=null;
   start.textContent='开始';
  }catch(err){
   if(thisRun!==version)return;
   const reason=err?.message||String(err||'请稍后重试。');
   message((generated?.text===text?'打开镜头失败。':'搭建失败。')+reason);
   start.textContent=generated?.text===text?'重新打开':err?.canRetrySave?'重试保存':'重试';
  }finally{
   if(thisRun===version){
    clearInterval(timer);pending=false;work.hidden=!generated;robot.dataset.working='false';controls();
    if(!voiceAvailable)micNote.textContent=unavailable;
    if(!errorBox.hidden)start.focus({preventScroll:true});
   }
  }
 }
 function stopListening(){
  if(!recognition)return;
  const session=recognition;recognition=null;
  // 离开面板和用户点“说完”含义不同。先解除回调，迟到的转写不会触发生成。
  session.onresult=session.onerror=session.onend=session.onstart=null;
  try{session.abort();}catch{}
  micNote.textContent='';controls();
 }
 function dictate(){
  if(pending||disposed||!voiceAvailable)return;
  if(recognition){try{recognition.stop();}catch{stopListening();}return;}
  const prefix=brief.value.trimEnd();
  let session,finalText='',failed=false;
  const combine=text=>[prefix,text].filter(Boolean).join('\n');
  try{
   session=new Recognition();recognition=session;controls();message('');
   session.lang='zh-CN';session.continuous=false;session.interimResults=true;
   micNote.textContent='正在开启麦克风…';
   session.onstart=()=>{if(recognition===session)micNote.textContent='正在听，说完自动开始…';};
   session.onresult=event=>{
    if(recognition!==session||failed)return;
    // results 是本次识别的完整快照；每次重算，避免临时结果定稿后被追加两遍。
    const results=Array.from(event.results);
    finalText=results.filter(r=>r.isFinal).map(r=>r[0].transcript).join('').trim();
    brief.value=combine(results.map(r=>r[0].transcript).join('').trim());
   };
   session.onerror=event=>{
    if(recognition!==session)return;
    failed=true;stopListening();message(voiceErrors[event.error]||'语音输入中断，可编辑现有文字或重新录入。');
   };
   session.onend=()=>{
    if(recognition!==session)return;
    recognition=null;controls();micNote.textContent='';
    if(!failed&&finalText){
     brief.value=combine(finalText);brief.setCustomValidity('');void submit();
    }else if(!failed){message(voiceErrors['no-speech']);brief.focus();}
   };
   session.start();
  }catch{stopListening();message('麦克风启动失败，请检查浏览器权限或直接输入需求。');}
 }
 form.onsubmit=event=>{event.preventDefault();void submit();};
 brief.oninput=()=>{brief.setCustomValidity('');message('');start.textContent='开始';generated=null;work.hidden=true;};
 brief.onkeydown=event=>handleFlowShortcut(event,start);
 mic.onclick=dictate;
 function suspend(){
  ++version;controller?.abort();clearInterval(timer);pending=false;stopListening();robot.dataset.working='false';controls();
 }
 function reset(){
  suspend();generated=null;brief.value='';brief.setCustomValidity('');
  start.textContent='开始';work.hidden=true;message('');controls();
  micNote.textContent=voiceAvailable?'':unavailable;
 }
 function resume(text){
  reset();
  if(text){brief.value=text;void submit(true);}
 }
 function dispose(){
  reset();disposed=true;root.remove();
 }
 reset();
 return {reset,dispose,suspend,resume};
}
