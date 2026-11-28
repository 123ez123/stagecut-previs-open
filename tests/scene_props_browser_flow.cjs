const assert=require('node:assert/strict');
const http=require('node:http');

module.exports=async function scenePropsFlow({origin,browser,errors}){
 const {send,evaluate,until,click}=browser;
 const generated={name:'小型交通艇',size:[3,2.3,7.8],parts:[
  {shape:'船艏',center:[0,.25,0],size:[1,.5,1]},
  {shape:'方盒',center:[0,.65,-.12],size:[.55,.50,.3]},
 ]};
 let calls=0,releaseModel;
 const modelGate=new Promise(resolve=>{releaseModel=resolve;});
 const fake=http.createServer(async(req,res)=>{
  for await(const chunk of req){void chunk;}
  calls++;await modelGate;res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(generated)},finish_reason:'stop'}]}));
 });
 await new Promise(resolve=>fake.listen(0,'127.0.0.1',resolve));
 try{
  const token=(await (await fetch(origin+'/api/info')).json()).token;
  async function post(endpoint,data){
   const response=await fetch(origin+'/api/'+endpoint,{method:'POST',headers:{
    'X-Studio-Token':token,'Content-Type':'application/json'},body:JSON.stringify(data)});
   const body=await response.json();
   assert.equal(response.ok,true,body.error);return body;
  }
  await post('ai-settings',{provider:'compatible',baseUrl:'http://127.0.0.1:'+fake.address().port+'/v1',model:'whitebox-test'});
  const project=await post('library',{op:'create',name:'道具验收'});
  const sample=await (await fetch(origin+'/sample.json')).json();
  assert.equal(sample.shots[1].scene,sample.shots[0].scene);
  const first=await post('library',{op:'episode',project:project.id,version:project.version,name:'第一部',data:sample});
  const second=await post('library',{op:'episode',project:project.id,version:first.version,name:'第二部',data:sample});
  const editor=id=>origin+'/?project='+project.id+'&episode='+id+'&page=stage';
  const choose=async (id,value)=>evaluate(`(()=>{const control=document.getElementById(${JSON.stringify(id)});control.value=${JSON.stringify(value)};control.dispatchEvent(new Event('change'));})()`);
  await send('Page.navigate',{url:editor(second.episodes[0].id)});
  await until("document.body.dataset.ready==='true' && !!window.stagecut?.project");
  await click('[data-tab="set"]');
  const sharedCount=await evaluate('stagecut.project.sets[0].blocks?.length||0');
  assert.equal(await evaluate("document.getElementById('blockScope').value"),'shot');
  for(const kind of ['椅子','墙','树']){
   await choose('blockType',kind);
   await click('#placeBlock');
  }
  const placed=await evaluate('stagecut.project.shots[0].closeupProps');
  assert.deepEqual(placed.map(p=>p.kind),['椅子','墙','树']);
  assert.equal(new Set(placed.map(p=>p.x+'|'+p.z)).size,3);
  assert.equal(await evaluate('stagecut.project.sets[0].blocks?.length||0'),sharedCount);
  assert.equal(await evaluate("document.querySelector('#blockChoice').value"),placed[2].id);
  await choose('blockChoice',placed[0].id);
  await click('#locateBlock');
  assert.equal(await evaluate("document.getElementById('mapCanvas').hidden"),false);
  await click('#mapToggle');
  await choose('blockScope','scene');
  await choose('blockType','builtin:小型飞机');
  await click('#placeBlock');
  const aircraft=await evaluate('stagecut.project.sets[0].blocks.at(-1)');
  assert.equal(aircraft.w,10.9);
  await click('#saveWhitebox');
  await until("!!document.querySelector('#blockType option[value=\"preset:0\"]')");

  await evaluate("(()=>{const seek=document.getElementById('seek');seek.value=stagecut.project.shots[0].frames;seek.dispatchEvent(new Event('input'))})()");
  assert.equal(await evaluate('stagecut.current'),1);
  const ids=await evaluate("Array.from(document.querySelector('#blockChoice').options,o=>o.value)");
  assert(ids.includes(aircraft.id));assert(!ids.includes(placed[0].id));
  await choose('blockType','custom');
  await evaluate("(()=>{const input=document.querySelector('#whiteboxBrief');input.value='小型交通艇';input.dispatchEvent(new Event('input'))})()");
  await click('#makeWhitebox');
  for(let tries=0;calls===0&&tries<60;tries++)await new Promise(resolve=>setTimeout(resolve,100));
  assert.equal(calls,1,'生成请求已经进到模型，切页期间暂停返回');
  await send('Page.navigate',{url:origin});
  await until("location.search===''");
  releaseModel();
  await send('Page.navigate',{url:editor(second.episodes[0].id)});
  await until("document.body.dataset.ready==='true' && !!window.stagecut?.project");
  await click('#workTasks');
  for(let tries=0;tries<20;tries++){
   await until("!document.getElementById('refreshSavedTasks').disabled");
   if(await evaluate("!!document.querySelector('#savedTasks button')"))break;
   await new Promise(resolve=>setTimeout(resolve,150));await click('#refreshSavedTasks');
  }
  assert.match(await evaluate("document.querySelector('#savedTasks').textContent"),/自定义白模.*已完成/s);
  await click('#savedTasks button');
  await until("document.querySelector('#whiteboxNotice')?.textContent.includes('小型交通艇')");
  await evaluate("(()=>{const seek=document.getElementById('seek');seek.value=stagecut.project.shots[0].frames;seek.dispatchEvent(new Event('input'))})()");
  await choose('blockScope','shot');
  await click('#placeBlock');
  const boat=await evaluate('stagecut.project.shots[1].closeupProps.at(-1)');
  assert.equal(boat.d,7.8);assert.equal(calls,1);
  await until("document.getElementById('saved').textContent==='已自动保存'");
  await send('Page.reload');
  await until("document.body.dataset.ready==='true' && stagecut.project.shots[1].closeupProps?.length===1");
  assert.deepEqual(await evaluate('stagecut.project.shots[1].closeupProps.at(-1).whitebox'),generated.parts);

  await send('Page.navigate',{url:editor(second.episodes[1].id)});
  await until("document.body.dataset.ready==='true' && new URL(location).searchParams.get('episode')==="+JSON.stringify(second.episodes[1].id));
  await click('[data-tab="set"]');
  await choose('blockType','preset:0');await click('#placeBlock');
  const reused=await evaluate('stagecut.project.shots[0].closeupProps.at(-1)');
  assert.equal(reused.w,10.9);assert.deepEqual(reused.whitebox,aircraft.whitebox);
  assert.notEqual(reused.id,aircraft.id);
  await click('[data-tab="actor"]');
  if(!await evaluate("document.querySelector('#eventIndex').closest('details').open"))await click('#inspector details:has(#eventIndex) > summary');
  const subject=await evaluate('stagecut.project.roles.find(r=>r.id===stagecut.project.shots[0].actions[0].actor).name');
  await choose('eventIndex','new');
  await choose('eventType','亮绿灯');await choose('eventTarget',subject);
  await click('#eventSave');
  assert(await evaluate('stagecut.project.roles.some(r=>r.signal)'));
  if(!await evaluate("document.querySelector('#eventIndex').closest('details').open"))await click('#inspector details:has(#eventIndex) > summary');
  await choose('eventIndex','new');await choose('eventType','熄灯');await choose('eventTarget',subject);
  await click('#eventSave');
  const lamps=await evaluate('stagecut.project.shots[0].events.slice(-2).map(e=>[e.kind,e.target])');
  assert.deepEqual(lamps,[['亮绿灯',subject],['熄灯',subject]]);
  assert.deepEqual(errors,[]);
  console.log('通过：场景内连续添加、仅本镜和整场、俯视定位、飞机预设跨作品复用、AI 白模切页后打开结果及保存重开。');
  console.log('通过：场内人物可作为亮灯和熄灯事件的作用对象。');
 }finally{releaseModel();await new Promise(resolve=>fake.close(resolve));}
};
