const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');

module.exports=async function({origin,browser,temporary,errors}){
 const {send,evaluate,until,click}=browser;
 const artifacts=process.env.STAGECUT_QA_ARTIFACTS;
 async function screenshot(name){
  if(!artifacts)return;
  await fs.mkdir(artifacts,{recursive:true});
  const capture=await send('Page.captureScreenshot',{format:'png'});
  await fs.writeFile(path.join(artifacts,name+'.png'),Buffer.from(capture.data,'base64'));
 }
 // 首次目录读取失败时，让真实页面展示重试。第二次应显示资料，而不是要求重新打开工作台。
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`(() => {
  const original=window.fetch.bind(window);
  window.fetch=(url,...args)=>{
   if(location.pathname==='/'&&!location.search&&new URL(url,location.href).pathname==='/api/library'&&!sessionStorage.getItem('state-retry')){
    sessionStorage.setItem('state-retry','1');return Promise.resolve(new Response('读取失败',{status:503}));
   }
   return original(url,...args);
  };
 })()`});
 await send('Page.navigate',{url:origin});
 await until("Array.from(document.querySelectorAll('.libBar button')).some(b=>b.textContent==='重新读取')");
 await click('.libBar button:last-child');
 await until("document.querySelector('.projectAdd')&&!document.querySelector('.libNotice').textContent");
 await screenshot('01-项目库已恢复');

 // 通过用户平时的「打开工程」导入 144 镜，保留白模及参考音轨。
 const source=await fetch(origin+'/sample.json').then(r=>r.json());
 const sample=source.shots[0];
 source.shots=Array.from({length:144},(_,i)=>({...sample,id:'S'+String(i+1).padStart(3,'0'),name:'走查镜头 '+(i+1)}));
 const file=path.join(temporary,'界面走查.json');
 await fs.writeFile(file,JSON.stringify(source));
 await send('Page.navigate',{url:origin+'/?demo=1'});
 await until("document.body.dataset.ready==='true'");
 await click('#projectMenu > summary');await click('#open');
 const {root}=await send('DOM.getDocument',{depth:0});
 const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector:'#file'});
 await send('DOM.setFileInputFiles',{nodeId,files:[file]});
 await until("document.querySelectorAll('#rail .clip').length===144");
 await click('[data-tab=shot]');await click('#lensOptions > summary');
 await until("document.getElementById('rollKeyRange')");
 await click('[data-page=review]');await click('#reviewAdvanced > summary');
 await until("document.querySelector('#reviewAdvanced').open");
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
 await until("!document.querySelector('#reviewAdvanced').open");
 await screenshot('02-审片入口');
 await click('[data-page=stage]');
 await click('[data-sequence-view=board]');await click('[data-sequence-view=timeline]');
 await click('#foldVoices');
 await until("!document.getElementById('voiceTrack').hidden");
 await screenshot('03-百镜时间线');

 // 量一次连续滑杆操作和随后清空的空闲窗口。用户输入直接驱动取景，标尺与音轨始终是原节点。
 await until(`(async()=>{
  const slider=document.getElementById('rollKeyRange');slider.scrollIntoView({block:'center'});
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const b=slider.getBoundingClientRect();
  return document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)===slider;
 })()`,'长时间线与属性栏分隔调整后滑杆可直接操作');
 const point=await evaluate(`(async()=>{
  const slider=document.getElementById('rollKeyRange');
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const rect=slider.getBoundingClientRect(),ruler=document.getElementById('editRuler').firstChild,voice=document.getElementById('voiceTrack').firstChild;
  const run=window.stateMotionTrial={deltas:[],long:[],ruler,voice,active:true};
  let prev=performance.now();
  const next=now=>{if(!run.active)return;run.deltas.push(now-prev);prev=now;requestAnimationFrame(next);};
  requestAnimationFrame(next);
  run.observer=new PerformanceObserver(l=>run.long.push(...l.getEntries().map(e=>e.duration)));
  run.observer.observe({type:'longtask'});
  const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
  if(document.elementFromPoint(x,y)!==slider)throw Error('滑杆在长时间线中被遮住：'+document.elementFromPoint(x,y)?.outerHTML.slice(0,120));
  return {x,y};
 })()`);
 const profile=process.env.STAGECUT_UI_PROFILE;
 if(profile){await send('Profiler.enable');await send('Profiler.start');}
 const seekBefore=await evaluate("document.getElementById('seek').valueAsNumber");
 const saved=await evaluate("stagecut.project.shots[0].cameras[0].roll||0");
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
 const roll="(stagecut.project.shots[0].cameras[0].roll||0)";
 for(const deltaY of [-120,120]){
  for(let i=0;i<10;i++)await send('Input.dispatchMouseEvent',{type:'mouseWheel',deltaX:0,deltaY,...point});
  await until(roll+'==='+String(deltaY<0?saved+10:saved),'144 镜时间线滚轮确实调整机位');
 }
 const numbers=await evaluate(`(async()=>{
  await new Promise(r=>setTimeout(r,900));
  const s=stateMotionTrial;s.active=false;s.observer.disconnect();
  const a=s.deltas.slice(1).sort((p,q)=>p-q),p=n=>Number((a[Math.floor((a.length-1)*n)]||0).toFixed(1));
  return {frames:a.length,medianMs:p(.5),p95Ms:p(.95),worstMs:p(1),longTasks:s.long.map(Math.round),
   ruler:s.ruler.isConnected,voice:s.voice.isConnected};
 })()`);
 if(profile){const {profile:result}=await send('Profiler.stop');await fs.writeFile(profile,JSON.stringify(result));}
 assert(numbers.frames>=20&&numbers.ruler&&numbers.voice,JSON.stringify(numbers));
 assert.equal(await evaluate("document.getElementById('seek').valueAsNumber"),seekBefore);
 assert.equal(await evaluate("stagecut.project.shots[0].cameras[0].roll||0"),saved);

 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await click('[data-tab=speed]');
 assert.equal(await evaluate("getComputedStyle(document.documentElement).getPropertyValue('--ui-swap').trim()"),'0ms');
 assert.equal(await evaluate("document.querySelector('#inspector').getAnimations().length"),0);
 for(const width of [1440,1024,390]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:width===390?844:760,deviceScaleFactor:1,mobile:false});
  await click('[data-page=script]');
  await click('#workReadiness > summary');
  await click('#workReadiness > summary');
  const fit=await evaluate("document.documentElement.scrollWidth<=innerWidth+1");
  assert(fit,'页面转换不得撑出横向滚动，宽度 '+width);
  await screenshot('04-剧本-'+width);
 }
 await click('[data-page=stage]');
 const renderer=await evaluate(`(()=>{
  const gl=document.querySelector('#screen canvas:not(#mapCanvas)')?.getContext('webgl2');
  if(!gl)return '无 WebGL';
  const debug=gl.getExtension('WEBGL_debug_renderer_info');
  return gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL||gl.RENDERER);
 })()`);
 assert.deepEqual(errors,[]);
 console.log('图形后端',renderer);
 console.log('通过：项目库失败恢复、页面和菜单换向、144 镜缩略图和音轨保留、减少动态效果、三档窗口。实测帧间隔',JSON.stringify(numbers));
};
