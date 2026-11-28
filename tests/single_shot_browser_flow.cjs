const assert=require('node:assert/strict');
const http=require('node:http');
const {spawnSync}=require('node:child_process');
const {setTimeout:sleep}=require('node:timers/promises');

module.exports=async function({origin,program,browser,errors}){
 const {send,evaluate,until,click}=browser;
 const python=process.env.PYTHON_BIN||'python3';
 const example=spawnSync(python,['-c',[
  'import json,sys',
  "sys.path.insert(0,'tests')",
  'from test_single_shot import sample_scene',
  'p=sample_scene()',
  "p['seconds']=0.75",
  "p['actors'][0].update(x1=-2,action='停留')",
  'print(json.dumps(p))'
 ].join('\n')],{cwd:program,encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
 assert.equal(example.status,0,example.stderr);
 const model=JSON.parse(example.stdout),brief='操场上有三个人在矮墙前等待，镜头推近。';
 let calls=0,releaseModel;
 const canFinish=new Promise(resolve=>{releaseModel=resolve;});
 const fakeModel=http.createServer(async(req,res)=>{
  let body='';for await(const part of req)body+=part;
  assert(JSON.stringify(JSON.parse(body).messages).includes(brief));
  calls++;await canFinish;
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(model)},finish_reason:'stop'}]}));
 });
 await new Promise(resolve=>fakeModel.listen(0,'127.0.0.1',resolve));
 try{
  const info=await (await fetch(origin+'/api/info')).json();
  const headers={'X-Studio-Token':info.token,'Content-Type':'application/json'};
  const post=async(endpoint,data)=>{
   const response=await fetch(origin+'/api/'+endpoint,{method:'POST',headers,body:JSON.stringify(data)});
   assert.equal(response.ok,true);return response.json();
  };
  const ordinary=await post('library',{op:'create',name:'保留原项目'});
  await post('ai-settings',{provider:'compatible',baseUrl:'http://127.0.0.1:'+fakeModel.address().port+'/v1',model:'single-smoke'});
  // 用模拟识别事件验证转写到生成的完整页面连线。浏览器不需实际占用麦克风。
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`
   window.SpeechRecognition=class {
    start(){queueMicrotask(()=>{
     if(window.denySingleMic){this.onerror?.({error:'not-allowed'});this.onend?.();return;}
     this.onresult?.({resultIndex:0,results:[{0:{transcript:${JSON.stringify(brief)}},isFinal:true}]});
     this.onend?.();
    });}
    abort(){}
   };
  `});
  await send('Page.navigate',{url:origin});
  await until("document.body.dataset.ready==='true' && !!document.querySelector('.libConnectionTools button')");
  await click('.libConnectionTools button');
  await until("location.search==='?single=1' && !!document.querySelector('#singleBrief')");
  await evaluate('window.denySingleMic=true');
  await click('#singleMic');
  await until("document.querySelector('.singleError').textContent.includes('麦克风权限')");
  assert.equal(calls,0);
  await evaluate('window.denySingleMic=false');
  await click('#singleMic');
  await until("document.querySelector('#singlePercent')?.textContent==='20%'",'等待显示阶段进度');
  assert.equal(await evaluate("document.querySelector('.workRobot')?.dataset.working"),'true');
  await send('Page.navigate',{url:origin});
  await until("document.body.dataset.ready==='true' && location.search===''");
  await click('.libConnectionTools button');
  await until("document.querySelector('#singlePercent')?.textContent==='20%'",'离开后回到同一个尚在运行的任务');
  await send('Page.reload');
  await until("document.querySelector('#singlePercent')?.textContent==='20%'",'刷新页面仍显示原任务');
  assert.equal(calls,1);
  await send('Page.navigate',{url:origin});
  await until("document.body.dataset.ready==='true' && location.search===''");
  releaseModel();
  await until("document.body.dataset.ready==='true'");
  for(let i=0;i<80;i++){
   if((await (await fetch(origin+'/api/library')).json()).projects.some(row=>row.singleShot))break;
   await sleep(50);
  }
  assert.equal((await (await fetch(origin+'/api/library')).json()).projects.filter(row=>row.singleShot).length,1);
  await click('.libConnectionTools button');
  await until("document.querySelector('#singleStart')?.textContent==='打开结果'",'在项目库等待生成后回来主动打开已保存结果');
  assert.equal(await evaluate("document.querySelector('.workRobot')?.dataset.working"),'false');
  await click('#singleStart');
  await until("document.body.dataset.ready==='true' && document.body.classList.contains('singleShotEditor')",'打开单镜排镜');
  const project=await evaluate('stagecut.project');
  assert.equal(calls,1);assert.equal(project.shots.length,1);assert.equal(project.roles.length,3);assert.equal(project.audioMode,'dialogue-only');
  assert.equal(project.sets[0].blocks[0].name,'矮墙');
  assert.notDeepEqual(project.shots[0].cameras[0].eye,project.shots[0].cameras[1].eye);
  assert.equal(await evaluate("document.querySelector('#singleShotEntry').textContent"),'再做一镜');
  const listed=(await (await fetch(origin+'/api/library')).json()).projects;
  assert.deepEqual(listed.find(p=>p.id===ordinary.id),ordinary);
  assert.equal(listed.filter(p=>p.singleShot).length,1);

  await click('[data-tab="shot"]');
  const rig="stagecut.project.shots[0].viewRig";
  for(const role of project.roles.slice(0,2)){
   await evaluate(`(()=>{const select=document.getElementById('povSubject');select.value=${JSON.stringify(role.id)};select.dispatchEvent(new Event('change'));})()`);
   assert.equal(await evaluate(rig+'.actor'),role.id);
   assert.equal(await evaluate(rig+'.eyes'),true);
  }
  await evaluate("(()=>{const select=document.getElementById('povSubject');select.value='';select.dispatchEvent(new Event('change'));})()");
  assert.equal(await evaluate(rig),undefined);
  assert.deepEqual(await evaluate('stagecut.project.shots[0].cameras'),project.shots[0].cameras);
  await click('[data-tab="quick"]');
  assert.equal(await evaluate("!!document.querySelector('#shoulderSubject')"),false);
  await click('[data-preset="过肩"]');
  await until("!!document.querySelector('#shoulderSubject')",'选择过肩才显示前景角色');
  const shoulder=project.roles[2].id;
  await evaluate(`(()=>{const select=document.getElementById('shoulderSubject');select.value=${JSON.stringify(shoulder)};select.dispatchEvent(new Event('change'));})()`);
  await until("stagecut.project.shots[0].shoulderActor==="+JSON.stringify(shoulder),'过肩前景角色写入本镜');
  assert.equal(await evaluate('stagecut.project.shots[0].focus'),project.shots[0].focus);
  await click('#undo');await click('#undo');await click('[data-tab="shot"]');
  await click('#lensOptions > summary');
  await until("document.querySelector('#rollKeyRange')?.getBoundingClientRect().height>0",'倾斜滑杆已显示');
  const beforeRoll=project.shots[0].cameras[0].roll||0;
  await evaluate("(()=>{const roll=document.querySelector('#rollKeyRange');roll.value=12;roll.dispatchEvent(new Event('input'));roll.dispatchEvent(new Event('change'));})()");
  await until("document.querySelector('#saved').textContent==='已自动保存'");
  const saved=await evaluate('stagecut.project.shots[0].cameras[0].roll');
  assert.notEqual(saved,beforeRoll);assert.equal(saved,12);
  const editorUrl=await evaluate('location.href');
  await send('Page.reload');await until("document.body.dataset.ready==='true' && stagecut.project.shots[0].cameras[0].roll===12");
  assert.equal(await evaluate('location.href'),editorUrl);
  await click('[data-tab="set"]');
  for(const kind of ['脚','鞋子','手和前臂']){
   await evaluate(`(()=>{const type=document.querySelector('#blockType');type.value=${JSON.stringify(kind)};type.dispatchEvent(new Event('change'))})()`);
   await click('#placeBlock');
   assert.equal(await evaluate('stagecut.project.shots[0].closeupProps.at(-1).kind'),kind);
  }
  // 用独特的测试色检查导出像素，防止工程字段保存了、视频却没有画出局部道具。
  await evaluate("(()=>{const tint=document.querySelector('#blockTint');tint.value='#f020f0';tint.dispatchEvent(new Event('change'));})()");
  await click('#frameCloseup');
  const local=await evaluate('stagecut.project.shots[0].closeupProps.at(-1)');
  await until("document.querySelector('#saved').textContent==='已自动保存'");
  await send('Page.reload');
  await until("document.body.dataset.ready==='true' && stagecut.project.shots[0].closeupProps?.length===3",'重开后保留本镜道具');
  assert.equal(await evaluate('stagecut.project.shots[0].fixtureFocus'),local.id);
  await click('#export');
  await until("!!document.querySelector('#finalPlayback') && stagecut.output",'导出单镜预览和达芬奇时间线');
  const output=await evaluate('stagecut.output');
  const checked=spawnSync(python,['-c',[
   'import json,subprocess,sys,xml.etree.ElementTree as ET',
   'from pathlib import Path',
   'folder=Path(sys.argv[1])',
   "timeline=ET.parse(folder/'时间线.xml')",
   "clips=len(timeline.findall('.//sequence/media/video/track/clipitem'))",
   "info=subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=nb_frames','-of','json',str(folder/'全片预览.mp4')])",
   "rgb=subprocess.check_output(['ffmpeg','-v','error','-i',str(folder/'全片预览.mp4'),'-frames:v','1','-vf','scale=160:90','-pix_fmt','rgb24','-f','rawvideo','-'])",
   "painted=sum(r>95 and b>85 and g<min(r,b)*.74 for r,g,b in zip(rgb[::3],rgb[1::3],rgb[2::3]))",
   "audio=subprocess.check_output(['ffprobe','-v','error','-select_streams','a','-show_entries','stream=index','-of','csv=p=0',str(folder/'全片预览.mp4')])",
   "pcm=subprocess.check_output(['ffmpeg','-v','error','-i',str(folder/'全片预览.mp4'),'-map','0:a:0','-f','s16le','-']) if audio.strip() else b''",
   "prompts=''.join(p.read_text() for p in (folder/'Seedance参考').glob('*.txt'))",
   "print(json.dumps([clips,int(json.loads(info)['streams'][0]['nb_frames']),'手和前臂1仅在本镜' in prompts,painted>20,not any(pcm)]))"
  ].join('\n'),output],{encoding:'utf8'});
  assert.equal(checked.status,0,checked.stderr);
  assert.deepEqual(JSON.parse(checked.stdout),[1,project.shots[0].frames,true,true,true]);
  const solo=structuredClone(project);
  solo.title='单人跟随测试';
  solo.roles=solo.roles.slice(0,1);solo.shots[0].actions=solo.shots[0].actions.slice(0,1);
  const savedSolo=await post('library',{op:'createSingle',request:crypto.randomUUID().replaceAll('-',''),data:solo});
  await send('Page.navigate',{url:origin+'/?'+new URLSearchParams({project:savedSolo.id,episode:savedSolo.episodes[0].id,page:'stage'})});
  await until("document.body.dataset.ready==='true' && stagecut.project.title==='单人跟随测试'");
  assert.equal(await evaluate(`document.querySelector('[data-preset="过肩"]').textContent`),'跟随');
  await click('[data-preset="过肩"]');
  assert.equal(await evaluate('stagecut.project.shots[0].cameraFollow.actor'),solo.roles[0].id);
  assert.notEqual(await evaluate('stagecut.project.shots[0].lens'),'过肩');
  assert.deepEqual(errors,[]);
  console.log('通过：首页直达、模拟语音、离页与刷新续接、服务端保存、无台词静音导出、多人 POV、过肩选人、单人跟随。');
 }finally{releaseModel();fakeModel.closeAllConnections();await new Promise(resolve=>fakeModel.close(resolve));}
};
