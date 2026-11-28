// 用真实 Chrome / Chromium 检查用户操作。服务、浏览器和工程均使用本次测试的临时目录。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');

const program = path.resolve(__dirname, '..', '程序');
const children = [];
let temporary, socket, cleaning, serviceProcess;
const errors = [];

function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    const found = spawnSync('which', [name], {encoding:'utf8'});
    if (found.status === 0) return found.stdout.trim();
  }
  if (process.platform === 'darwin') {
    for (const root of [path.parse(os.homedir()).root, os.homedir()]) {
      for (const app of ['Google Chrome', 'Chromium']) {
        const executable = path.join(root, 'Applications', app+'.app', 'Contents', 'MacOS', app);
        if (fs.existsSync(executable)) return executable;
      }
    }
  }
  throw new Error('未找到 Chrome / Chromium，请通过 CHROME_BIN 指定浏览器可执行文件。');
}

function launch(command, args, options = {}) {
  const child = spawn(command, args, {stdio:['ignore','pipe','pipe'], detached:true, ...options});
  children.push(child);
  let stderr = '';
  child.stderr.on('data', data => { stderr = (stderr + data).slice(-1800); });
  child.on('error', error => { child.failure = error; });
  child.on('exit', (code, signal) => {
    child.failure ??= new Error(path.basename(command)+' 已退出 '+(signal || code)+' '+stderr);
  });
  return child;
}

async function waitFor(check, label, timeout = 30000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    for (const child of children) if (child.failure) throw child.failure;
    const result = await check();
    if (result) return result;
    await sleep(120);
  }
  throw new Error('等待超时：'+label);
}

function cleanup() {
  if (cleaning) return cleaning;
  cleaning = (async () => {
    socket?.close();
    // 每个子进程创建独立 POSIX 进程组。只清理本次服务及其浏览器子进程。
    const groups = children.map(c=>c.pid).filter(Boolean);
    for (const pid of groups) { try { process.kill(-pid,'SIGTERM'); } catch {} }
    for (let i=0;i<20 && children.some(c=>c.pid&&c.exitCode===null&&c.signalCode===null);i++) await sleep(100);
    for (const pid of groups) { try { process.kill(-pid,'SIGKILL'); } catch {} }
    if (temporary) await fsp.rm(temporary,{recursive:true,force:true,maxRetries:8,retryDelay:120});
  })();
  return cleaning;
}

async function stopChild(child){
  const exited=new Promise(resolve=>child.once('exit',resolve));
  process.kill(-child.pid,'SIGTERM');
  await exited;
  children.splice(children.indexOf(child),1);
}

async function startService(port=0) {
  // 交给内核分配测试端口，无需占用正式工作台的端口或读取它的工程目录。
  const code = [
    'from server import ThreadingHTTPServer, Handler',
    "with ThreadingHTTPServer(('127.0.0.1',"+Number(port)+"), Handler) as service:",
    "    print(service.server_port, flush=True)",
    '    service.serve_forever()'
  ].join('\n');
  const child = launch(process.env.PYTHON_BIN||'python3',['-u','-c',code],{
    cwd:program,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',
      MINIMAX_API_KEY:'',STAGECUT_SETTINGS_DIR:path.join(temporary,'settings'),
      STAGECUT_DATA_DIR:path.join(temporary,'data'),STAGECUT_OUTPUT_DIR:path.join(temporary,'export')}
  });
  serviceProcess=child;
  let output='';child.stdout.on('data',buf=>{output+=buf;});
  const servingPort=await waitFor(()=>output.trim().match(/^\d+$/)?.[0],'临时工作台启动');
  return 'http://127.0.0.1:'+servingPort;
}

async function startBrowser(executable, profileName='browser') {
  const profile=path.join(temporary,profileName);
  const child=launch(executable,['--headless','--no-first-run','--disable-background-networking',
    ...(process.env.STAGECUT_CHROME_NATIVE_GPU==='1'?['--ignore-gpu-blocklist']:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']),
    ...(process.argv.includes('--no-webgl-flow')?['--disable-webgl']:[]),
    '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank']);
  const port=await waitFor(async()=>{
    try {return (await fsp.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];}
    catch (error) {if(error.code!=='ENOENT')throw error;return null;}
  },'浏览器调试端口');
  const tab=await waitFor(async()=>{
    const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    return targets.find(t=>t.type==='page')?.webSocketDebuggerUrl;
  },'测试页面');
  socket=new WebSocket(tab);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let next=0;
  const pending=new Map();
  socket.onmessage=event=>{
    const msg=JSON.parse(event.data),call=pending.get(msg.id);
    if(call){pending.delete(msg.id);clearTimeout(call.timer);if(msg.error)call.reject(Error(msg.error.message));else call.resolve(msg.result);}
    if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.exception?.description||msg.params.exceptionDetails.text);
  };
  const send=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++next;
    const timer=setTimeout(()=>{pending.delete(id);reject(Error('浏览器指令超时：'+method));},30000);
    pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));
  });
  async function evaluate(expression) {
    const res=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(res.exceptionDetails)throw Error(res.exceptionDetails.exception?.description||res.exceptionDetails.text);
    return res.result.value;
  }
  const until=(expression,label=expression)=>waitFor(async()=>{
    try{return await evaluate(expression);}catch(err){if(/context was destroyed|Cannot find context/i.test(err.message))return false;throw err;}
  },label);
  async function hitPoint(selector){
    const literal=JSON.stringify(selector);
    await until('!!document.querySelector('+literal+')?.getClientRects().length','查找可见控件 '+selector);
    return waitFor(()=>evaluate(`(async()=>{
      document.querySelector(${literal})?.scrollIntoView({block:'nearest',inline:'nearest'});
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      // 时间线尺寸更新可能重建镜头卡。只点击当前已绘制且可命中的节点。
      const e=document.querySelector(${literal});
      if(!e)return null;
      const b=e.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
      const hit=document.elementFromPoint(x,y);
      return b.width&&b.height&&e.contains(hit)?{x,y}:null;
    })()`),'指针命中 '+selector);
  }
  async function click(selector){
    const center=await hitPoint(selector);
    for(const [type,buttons] of [['mousePressed',1],['mouseReleased',0]])
      await send('Input.dispatchMouseEvent',{type,buttons,button:'left',clickCount:1,...center});
  }
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  async function close(){
    // 关闭整个测试浏览器；后台继续运行。重开使用全新配置，避免 sessionStorage 掩盖结果未保存。
    await stopChild(child);
    socket.close();
  }
  return {send,evaluate,until,click,close,hitPoint};
}

async function run(){
  if(process.platform==='win32')throw Error('此脚本使用 POSIX 进程组，请在 macOS 或 Linux 运行。');
  if(typeof WebSocket!=='function')throw Error('需要 Node.js 22 或更高版本。');
  const executable=findChrome();
  temporary=await fsp.mkdtemp(path.join(os.tmpdir(),'stagecut-smoke-'));
  const origin=await startService();
  if(process.argv.includes('--cinema-library-flow'))
    return require('./cinema_library_flow.cjs')({origin,browser:await startBrowser(executable),errors});
  if(process.argv.includes('--interface-state-flow'))
    return require('./interface_state_flow.cjs')({origin,browser:await startBrowser(executable),temporary,errors});
  if(process.argv.includes('--single-shot-flow'))
    return require('./single_shot_browser_flow.cjs')({origin,program,browser:await startBrowser(executable),errors});
  if(process.argv.includes('--scene-props-flow'))
    return require('./scene_props_browser_flow.cjs')({origin,browser:await startBrowser(executable),errors});
  if(process.argv.includes('--workbench-round'))
    return require('./workbench_round_browser.cjs')({origin,browser:await startBrowser(executable),errors});
  const noWebGL=process.argv.includes('--no-webgl-flow');
  if(noWebGL||process.argv.includes('--internal-team-flow'))
    return require('./internal_team_browser_flow.cjs')({origin,browser:await startBrowser(executable),errors,noWebGL});
  if(process.argv.includes('--settings-voice-flow'))return require('./settings_voice_flow.cjs')({origin,browser:await startBrowser(executable),waitFor});
  if(process.argv.includes('--partial-preview-copy')){
    return require('./partial_preview_flow.cjs').checkCopy({origin,temporary,openBrowser:profile=>startBrowser(executable,profile),errors});
  }
  const partialOnly=process.argv.includes('--partial-preview-flow');
  const rehearsal=partialOnly||process.argv.includes('--rehearsal-flow');
  if(rehearsal||process.argv.includes('--outline-flow')){
    return require(rehearsal?'./rehearsal_browser_flow.cjs':'./outline_browser_flow.cjs')({origin,temporary,waitFor,errors,partialOnly,
      restartService:async()=>{await stopChild(serviceProcess);await startService(new URL(origin).port);},
      openBrowser:profile=>startBrowser(executable,profile)});
  }
  const {send,evaluate,until,click,hitPoint}=await startBrowser(executable);
  async function checkFieldRow(selector){
    const boxes=await evaluate(`Array.from(document.querySelector(${JSON.stringify(selector)}).children,el=>el.getBoundingClientRect().toJSON())`);
    assert(boxes.length>=2 && boxes.every(r=>r.width>0 && r.height>0),'属性行必须可见 '+selector);
    // 用实际控件边界检查相邻项的横向留白和垂直中心，避免只对比 CSS 类名。
    for(let i=1;i<boxes.length;i++){
      const prev=boxes[i-1],next=boxes[i];
      assert(next.left-prev.right>=4 && Math.abs(next.top+next.height/2-prev.top-prev.height/2)<4,'属性行需要同排并留白 '+selector);
    }
  }
  async function checkSubjectArrow(){
    if(!await evaluate("CSS.supports('appearance','base-select')"))return;
    // 箭头是浏览器绘制的伪元素；量实际位置，能发现外层样式把它挤到下一行的问题。
    const {root}=await send('DOM.getDocument',{depth:0});
    const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector:'#takeSubject'});
    const {node}=await send('DOM.describeNode',{nodeId,pierce:true,depth:1});
    const arrow=node.pseudoElements.find(e=>e.pseudoType==='picker-icon');
    const {model}=await send('DOM.getBoxModel',{backendNodeId:arrow.backendNodeId});
    const [left,top,,,right,bottom]=model.border;
    const box=await evaluate("document.getElementById('takeSubject').getBoundingClientRect().toJSON()");
    const gap=box.right-right;
    assert(gap>=0 && gap<20 && left>box.x+box.width/2 && Math.abs((top+bottom-box.top-box.bottom)/2)<2,'拍谁的箭头应在右端同一行居中');
  }
  await send('Page.navigate',{url:origin});
  await until("document.body.dataset.ready==='true' && !!document.querySelector('.createTile')",'空项目库');

  // 用本机模拟服务验证浏览器测试连接、存入与清除密钥，不更改真实用户的配置。
  const http=require('node:http');
  let calls=0;
  const endpoint=http.createServer(async(req,res)=>{
    let body='';for await(const chunk of req)body+=chunk;
    const data=JSON.parse(body);
    if(req.url==='/v1/chat/completions'&&data.model==='test-model'&&req.headers.authorization==='Bearer smoke-demo-key')calls++;
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({status:'ok'})},finish_reason:'stop'}]}));
  });
  await new Promise(resolve=>endpoint.listen(0,'127.0.0.1',resolve));
  try{
    await send('Page.navigate',{url:origin+'/?settings=1'});
    await until("document.querySelector('#aiSettingsDialog')?.open && !document.querySelector('#aiProvider').disabled && !document.querySelector('#aiFields').disabled",'设置直达');
    await evaluate("document.querySelector('#aiProvider').value='compatible';document.querySelector('#aiProvider').dispatchEvent(new Event('change',{bubbles:true}));");
    for(const [selector,value] of [['#aiBaseUrl','http://127.0.0.1:'+endpoint.address().port+'/v1'],['#aiModel','test-model'],['#aiApiKey','smoke-demo-key']]){
      await click(selector);await send('Input.insertText',{text:value});
    }
    await click('#aiTest');await until("document.querySelector('#aiSettingsStatus').textContent.includes('通过')",'兼容接口测试返回');
    assert.equal(calls,1);assert.equal((await(await fetch(origin+'/api/ai-settings')).json()).provider,'codex');
    await click('#aiSave');await until("document.querySelector('#aiSettingsStatus').textContent.includes('已保存')");
    await click('#aiClose');await until("!document.querySelector('#aiSettingsDialog').open && !location.search");
    const stored=await(await fetch(origin+'/api/ai-settings')).json();assert.equal(stored.hasKey,true);assert(!JSON.stringify(stored).includes('smoke-demo-key'));
    await click('.libTop [data-open-settings]');await until("document.querySelector('#aiProvider').value==='compatible' && !document.querySelector('#aiClearKey').hidden");
    assert.equal(await evaluate("document.querySelector('#aiApiKey').value"),'');
    await click('#aiClearKey');await click('#aiSave');await until("document.querySelector('#aiSettingsStatus').textContent.includes('已保存')");
    assert.equal((await(await fetch(origin+'/api/ai-settings')).json()).hasKey,false);
    await evaluate("document.querySelector('#aiProvider').value='codex';document.querySelector('#aiProvider').dispatchEvent(new Event('change',{bubbles:true}));");
    await click('#aiSave');await until("document.querySelector('#aiSettingsStatus').textContent.includes('已保存')");await click('#aiClose');
    console.log('通过：设置直达、兼容 API 真实 HTTP 测试、独立保存、密钥遮蔽和移除。');
  }finally{endpoint.closeAllConnections();await new Promise(resolve=>endpoint.close(resolve));}

  const nameDialog=async value=>{
    await until("document.activeElement===document.querySelector('#dlgBody input')",'项目名称输入焦点');
    await send('Input.insertText',{text:value});await click('#dlgBody form button');
    await until("!document.getElementById('dialog').open",'保存名称');
  };
  await click('.createTile');await nameDialog('回归样本');await until("!!document.querySelector('.projectBible')");
  assert.equal(await evaluate("document.querySelectorAll('.episodeRow').length"),0);
  await click('.projectBible');await click('#dlgBody [name=world]');await send('Input.insertText',{text:'待确认的设定'});
  for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await until("document.getElementById('dialog').open && document.activeElement.id==='rulesKeep'",'关闭前保护项目设定');
  await click('#rulesKeep');assert.equal(await evaluate("document.activeElement.value"),'待确认的设定');
  await click('#dismiss');await click('#rulesDiscard');await until("!document.getElementById('dialog').open");
  await click('.projectBible');assert.equal(await evaluate("document.querySelector('#dlgBody [name=world]').value"),'');await click('#dismiss');
  await click('.libTop .brandHome');await until("location.search==='' && !!document.querySelector('.tileOpen')",'项目文件夹点击品牌回首页');
  await click('.libBar input[type=search]');await send('Input.insertText',{text:'无此工程'});
  await until("!!document.querySelector('.libEmpty .clearProjectFilters') && location.search.includes('q=')");
  await click('.clearProjectFilters');
  assert(await evaluate("!!document.querySelector('.tileOpen') && !location.search && document.activeElement.matches('input[type=search]')"));
  await click('.tileOpen[aria-label="回归样本"]');await until("!!document.querySelector('.projectBible')");

  await click('.libBar button[aria-label="＋ 新建作品"]');await nameDialog('试播集');
  await until("document.body.dataset.ready==='true' && !!window.stagecut?.project && !!location.search.match(/episode=/)",'进入分集');
  assert.equal(await evaluate('stagecut.project.title'),'试播集');
  await click('header [data-open-settings]');await until("document.querySelector('#aiSettingsDialog').open && !document.querySelector('#aiFields').disabled");await click('#aiClose');
  console.log('通过：空库新建项目、零默认集、手动建集并打开。');

  // 用户按浏览器返回或刷新，停在刚选择的制作阶段。
  await click('[data-page="stage"]');await click('[data-page="review"]');
  await until("location.search.includes('page=review')&&!document.querySelector('#reviewPage').hidden");
  assert(await evaluate("document.getElementById('check').hidden && !document.getElementById('reviewScript').hidden && document.getElementById('export').disabled"));
  await evaluate("window.history.back()");await until("!document.querySelector('#stagePage').hidden");
  await evaluate("window.history.forward()");await until("!document.querySelector('#reviewPage').hidden");
  await send('Page.reload',{ignoreCache:true});
  await until("document.body.dataset.ready==='true' && document.querySelector('[aria-current=page]')?.dataset.page==='review'",'刷新保留审片位置');
  await click('[data-page="stage"]');
  await click('#projectMenu summary');
  await evaluate("const th=document.getElementById('themeChoice');th.value='云白';th.dispatchEvent(new Event('change',{bubbles:true}))");
  assert.equal(await evaluate('document.documentElement.dataset.theme'),'云白');
  await click('#examples');await click('[data-example="8"]');
  await until("stagecut.project.title==='过闸' && document.querySelectorAll('#rail .clip').length===7",'内置样片');
  assert(await evaluate("document.querySelector('#voiceTrack').hidden && document.querySelector('#foldVoices').getAttribute('aria-expanded')==='false'"));
  await send('Emulation.setDeviceMetricsOverride',{width:1024,height:700,deviceScaleFactor:1,mobile:false});
  await click('[data-tab="quick"]');
  await checkSubjectArrow();
  assert(await evaluate("!!document.querySelector('#takeSubject') && !document.querySelector('#orbit') && !document.querySelector('#camEase')"));
  await click('[data-tab="speed"]');
  assert(await evaluate("!document.querySelector('#orbit') && !document.querySelector('#takeSubject') && !document.querySelector('#cameraPath')"));
  await click('[data-tab="shot"]');
  await checkSubjectArrow();
  await until("(()=>{const panel=document.getElementById('inspector'),orbit=document.getElementById('orbit');const r=orbit.getBoundingClientRect();return panel.scrollTop===0 && r.bottom<=panel.getBoundingClientRect().bottom && orbit.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()","小窗口机位首屏能直接点拖机位");
  const cameraButtonState=() => evaluate(`[...document.querySelectorAll('#inspector .cameraActions button')].map(button=>{
    const style=getComputedStyle(button);
    return [button.getAttribute('aria-pressed'),style.backgroundColor,style.borderColor,style.boxShadow];
  })`);
  const idleCameraButtons=await cameraButtonState();
  assert.equal(idleCameraButtons.length,3);
  assert.equal(idleCameraButtons[0][0],'false');
  assert.deepEqual(idleCameraButtons[0],idleCameraButtons[1]);
  assert.deepEqual(idleCameraButtons[0],idleCameraButtons[2]);
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await click('#compactSettings');
  await until("document.querySelector('#orbit')?.offsetWidth>0",'手机宽度打开机位属性');
  assert.deepEqual(await cameraButtonState(),idleCameraButtons);
  await click('#compactSettings');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  console.log('通过：后退、前进、刷新回到同一制作阶段，拖机位仅在机位页，1024 像素宽可直接点击。');

  for(const tab of ['roles','set']){
    await click('[data-tab="'+tab+'"]');
    await checkFieldRow('#inspector .propertyRow:has(.roleColorFields)');
    await checkFieldRow('#inspector .roleColorFields');
  }
  await click('[data-tab="speed"]');
  await checkFieldRow('#inspector .liveSpeed');
  await checkFieldRow('#inspector .speedReading');
  assert.equal(await evaluate("document.querySelector('.speedUnit').textContent"),'km/h');
  assert(await evaluate("!!document.querySelector('#speedSubject') && !!document.querySelector('#cameraSeconds') && !!document.querySelector('#camEase')"));
  // 数值转换的滑杆和原生机位滑杆走不同布局，两种都要在真实浏览器量尺寸。
  async function sliderSize(selector){
    return evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)}),r=el.getBoundingClientRect();
      return {width:Math.round(r.width),hit:r.height,overflow:inspector.scrollWidth-inspector.clientWidth};})()`);
  }
  for(const width of [1440,1024]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const size=await sliderSize('#cameraSecondsSlider');
    assert(size.width>=135&&size.hit>=24&&size.overflow<=1,JSON.stringify({width,size}));
    console.log('速度滑杆实测',width,size);
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  const originalShot=await evaluate("stagecut.project.shots[stagecut.current]");
  const newEase=originalShot.camEase==='渐快'?'渐慢':'渐快';
  await evaluate("const ease=document.getElementById('camEase');ease.value="+JSON.stringify(newEase)+";ease.dispatchEvent(new Event('change',{bubbles:true}));");
  const updatedShot=await evaluate("stagecut.project.shots[stagecut.current]");
  assert.equal(updatedShot.camEase,newEase);assert.equal(updatedShot.frames,originalShot.frames);
  assert.deepEqual(updatedShot.cameras,originalShot.cameras);assert.deepEqual(updatedShot.dialogue,originalShot.dialogue);
  await click('#undo');assert.deepEqual(await evaluate("stagecut.project.shots[stagecut.current]"),originalShot);
  console.log('通过：速度页调整运镜曲线，首尾机位、镜长和台词剪点保留，撤销可恢复。');
  await click('[data-tab="shot"]');await click('[data-mm="50"]');
  assert(Math.abs(await evaluate("Number(document.getElementById('focal').value)")-50)<.1);
  await click('#dropClip');await until("document.activeElement.id==='cancelDrop'");
  await click('#cancelDrop');assert.equal(await evaluate("stagecut.project.shots.length"),7);
  await click('#dropClip');await click('#confirmDrop');assert.equal(await evaluate('stagecut.project.shots.length'),6);
  await click('#undo');assert.equal(await evaluate('stagecut.project.shots.length'),7);
  console.log('通过：主题切换、内置样片、50 毫米焦距、删除确认与撤销。');
  async function pressShortcut(key,code,windowsVirtualKeyCode,modifiers=0){
    for(const type of ['keyDown','keyUp'])
      await send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode,modifiers});
  }
  await click('[data-tab="quick"]');
  await pressShortcut(' ','Space',32);
  await until("document.getElementById('play').textContent==='Ⅱ'",'鼠标点过属性页后空格开始播放');
  const playingAt=await evaluate("Number(document.getElementById('seek').value)");
  await until("Number(document.getElementById('seek').value)>"+playingAt,'播放头实际前进');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32,autoRepeat:true});
  assert.equal(await evaluate("document.getElementById('play').textContent"),'Ⅱ','长按空格时继续播放');
  await pressShortcut(' ','Space',32);
  await until("document.getElementById('play').textContent==='▶'",'再次按空格暂停');
  const pausedAt=await evaluate("Number(document.getElementById('seek').value)");
  await pressShortcut('.','Period',190);
  assert.equal(await evaluate("Number(document.getElementById('seek').value)"),pausedAt+1);
  await pressShortcut(',','Comma',188);
  assert.equal(await evaluate("Number(document.getElementById('seek').value)"),pausedAt);
  await pressShortcut('ArrowRight','ArrowRight',39,8);
  assert.equal(await evaluate("stagecut.current"),6);
  await pressShortcut('ArrowLeft','ArrowLeft',37);
  assert.equal(await evaluate("stagecut.current"),5);
  await pressShortcut('ArrowLeft','ArrowLeft',37,8);
  assert.equal(await evaluate("stagecut.current"),0);
  for(const [key,id] of [['l','loopShot'],['m','mute']]){
    const pressed=await evaluate(`document.getElementById('${id}').getAttribute('aria-pressed')`);
    await pressShortcut(key,'Key'+key.toUpperCase(),key.toUpperCase().charCodeAt(0));
    assert.notEqual(await evaluate(`document.getElementById('${id}').getAttribute('aria-pressed')`),pressed);
    await pressShortcut(key,'Key'+key.toUpperCase(),key.toUpperCase().charCodeAt(0));
  }
  await pressShortcut('d','KeyD',68,2);
  assert.equal(await evaluate("stagecut.project.shots.length"),8);
  const cloneIndex=await evaluate("stagecut.current");
  await pressShortcut('ArrowRight','ArrowRight',39,1);
  assert.equal(await evaluate("stagecut.current"),cloneIndex+1);
  await pressShortcut('z','KeyZ',90,2);
  assert.equal(await evaluate("stagecut.current"),cloneIndex);
  await pressShortcut('z','KeyZ',90,10);
  assert.equal(await evaluate("stagecut.current"),cloneIndex+1);
  await pressShortcut('z','KeyZ',90,2);await pressShortcut('z','KeyZ',90,2);
  assert.equal(await evaluate("stagecut.project.shots.length"),7);
  await pressShortcut('Backspace','Backspace',8);
  await until("document.getElementById('dialog').open && document.activeElement.id==='cancelDrop'",'删除快捷键先确认');
  await click('#cancelDrop');
  assert.equal(await evaluate("stagecut.project.shots.length"),7);
  await pressShortcut('?','Slash',191,8);
  await until("document.querySelector('#dlgBody kbd')?.textContent==='空格'",'问号打开快捷键表');
  await pressShortcut('Escape','Escape',27);
  await until("!document.getElementById('dialog').open");
  await click('#shortcutHelp');
  await until("document.getElementById('dialog').open",'键盘图标也能打开快捷键');
  await click('#dismiss');
  // 把编辑焦点留给剧本和面板本身，空格输入与键盘激活仍可用。
  await click('[data-page="script"]');await click('#scriptInput');
  const draft=await evaluate("document.getElementById('scriptInput').value");
  await evaluate("document.getElementById('scriptInput').setSelectionRange(0,0)");
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',text:' ',windowsVirtualKeyCode:32});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
  assert.equal(await evaluate("document.getElementById('scriptInput').value"),' '+draft);
  await evaluate(`const input=document.getElementById('scriptInput');input.value=${JSON.stringify(draft)};input.dispatchEvent(new Event('input'));delete input.dataset.dirty;`);
  await click('[data-page="stage"]');
  await evaluate("document.getElementById('cleanPreview').focus()");
  await pressShortcut('Tab','Tab',9);
  assert.equal(await evaluate("document.activeElement.id"),'shortcutHelp');
  await pressShortcut(' ','Space',32);
  await until("document.getElementById('dialog').open",'聚焦键盘按钮可用空格激活');
  await click('#dismiss');
  assert.equal(await evaluate("document.getElementById('play').textContent"),'▶');
  await pressShortcut('f','KeyF',70);
  await until("document.getElementById('stagePage').classList.contains('previewExpanded')",'F 放大预览');
  await pressShortcut('Escape','Escape',27);
  await until("!document.getElementById('stagePage').classList.contains('previewExpanded')",'Esc 还原预览');
  console.log('通过：排镜快捷键、空格长按、单帧与切镜、移动和撤销重做、删除确认、键盘焦点。');


  // 右窗应在编辑首尾帧和按住原机位对照期间继续走自己的时钟。
  await click('[data-tab="shot"]');await click('#orbit');
  const activeCameraButtons=await cameraButtonState();
  assert.equal(activeCameraButtons[0][0],'true');
  assert.notEqual(activeCameraButtons[0][3],idleCameraButtons[0][3]);
  assert.deepEqual(activeCameraButtons.slice(1),idleCameraButtons.slice(1));
  await until("Number(document.querySelector('.loopScreen')?.dataset.frame)>0",'本镜开始独立循环');
  assert(await evaluate("Math.abs(document.getElementById('screen').clientWidth-document.querySelector('.loopScreen').clientWidth)<3"));
  await click('.duetControls button:nth-child(2)');
  const editorFrame=await evaluate("document.getElementById('seek').value");
  await evaluate("document.getElementById('compareCamera').focus()");
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await until("document.getElementById('compareCamera').getAttribute('aria-pressed')==='true'",'按住原机位');
  const rightFrame=await evaluate("document.querySelector('.loopScreen').dataset.frame");
  await until("document.querySelector('.loopScreen').dataset.frame!=="+JSON.stringify(rightFrame),'对照时右侧继续循环');
  assert.equal(await evaluate("document.getElementById('seek').value"),editorFrame);
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await until("document.getElementById('compareCamera').getAttribute('aria-pressed')==='false'",'释放原机位');
  await click('.duetControls button:last-child');
  assert(await evaluate("!document.querySelector('.loopScreen')&&document.getElementById('screen').closest('.viewerWell')!==null"));
  assert.deepEqual(await cameraButtonState(),idleCameraButtons);
  console.log('通过：机位工具仅选中时高亮、等宽双画面、编辑尾帧、按住原机位对照时独立循环、结束后恢复单画面。');
  await click('[data-camera-kit="low"]');await click('#endKey');await click('#orbit');
  const eye=await evaluate("(()=>{const c=document.querySelector('#screen canvas:not([hidden])').getBoundingClientRect();return {x:c.x+c.width/2,y:c.y+c.height/2}})()");
  await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,...eye});
  for(let j=1;j<=4;j++)await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:eye.x+8*j,y:eye.y-10*j});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,x:eye.x+32,y:eye.y-40});
  assert(await evaluate("(()=>{const c=stagecut.project.shots[stagecut.current].cameras[1];return Number.isFinite(c.orbitFloor)&&c.eye[1]>=c.orbitFloor-.001})()"));
  await click('.duetControls button:last-child');await click('#undo');await click('#undo');
  console.log('通过：低机位旋转的镜头高度保留地表间隙，撤销恢复。');

  await click('#loopShot');await click('#play');
  await until("Number(document.querySelector('#seek').value)>35 && document.querySelector('#soundMeter').style.getPropertyValue('--level')!=='0%'",'收起对白轨后仍播放声音');
  await until("Number(document.querySelector('#seek').value)<20 && stagecut.current===0",'选中镜头回到片头循环');
  await click('#rail .clip[data-i="1"]');
  await until("stagecut.current===1 && Number(document.querySelector('#seek').value)>60 && document.querySelector('#play').textContent==='Ⅱ'",'播放中换镜继续循环');
  await click('#loopShot');
  await until("stagecut.current>1",'关闭循环后继续顺序播放');
  await click('#play');await click('#rail .clip:first-of-type');
  console.log('通过：单镜循环、播放中换镜、恢复顺序播放、对白轨收起时仍有声音。');

  const currentAction="stagecut.project.shots[stagecut.current].actions[0]";
  const beforeDrag=await evaluate(currentAction);
  await click('[data-tab="actor"]');await click('#dragActor');
  await click('.duetControls button:nth-child(2)');
  assert.equal(await evaluate("document.querySelector('#camState').textContent"),'调整站位 · 终点');
  await until("Number(document.querySelector('.loopScreen')?.dataset.frame)>0",'拖人物时本镜循环');
  const body=await evaluate("(()=>{const r=document.querySelector('#screen canvas:not([hidden])').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()");
  await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,...body});
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:body.x+6,y:body.y});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,x:body.x+6,y:body.y});
  const afterDrag=await evaluate(currentAction);
  assert.deepEqual(afterDrag.start,beforeDrag.start);assert.notDeepEqual(afterDrag.end,beforeDrag.end);
  await click('.duetControls button:last-child');await click('#undo');
  assert.deepEqual(await evaluate(currentAction),beforeDrag);
  console.log('通过：拖人物开启双预览，终点单独修改，撤销恢复站位。');

  async function adjustSlider(id,key){
    await evaluate(`document.getElementById(${JSON.stringify(id)}).focus({preventScroll:true})`);
    await send('Input.dispatchKeyEvent',{type:'keyDown',key,code:key});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key});
  }
  await click('[data-tab="shot"]');await click('#endKey');
  if(!await evaluate("document.getElementById('lensOptions').open"))await click('#lensOptions > summary');
  const rollKeys="stagecut.project.shots[stagecut.current].cameras.map(c=>c.roll||0)";
  const beforeRoll=await evaluate(rollKeys);
  const railPositions="['boardScroller','cutScroller'].map(id=>document.getElementById(id).scrollLeft)";
  const priorRails=await evaluate(railPositions);
  // 等一张真正解码完成的缩略图，随后检查连续调机位期间，时间线有没有丢掉已显示的画面。
  await until("[...document.querySelectorAll('#rail .clip img')].some(img=>img.complete&&img.naturalWidth>0)",'可见镜头已有缩略图');
  await evaluate(`window.filmstripProbe={
    images:[...document.querySelectorAll('#rail .clip img')].filter(img=>img.naturalWidth),
    ruler:document.querySelector('#editRuler').firstChild,
    voice:document.querySelector('#voiceTrack').firstChild
  }`);
  // 模拟高精度触控板的细小增量；同一格内的小动作不应逐事件提交。
  const wheelBurst=values=>evaluate(`(()=>{for(const deltaY of ${JSON.stringify(values)}){
    document.getElementById('rollKeyRange').dispatchEvent(new WheelEvent('wheel',{deltaY,bubbles:true,cancelable:true}));
  }return ${rollKeys};})()`);
  assert.deepEqual(await wheelBurst([-8,-8,-8]),beforeRoll);
  assert.deepEqual(await wheelBurst([-8]),[beforeRoll[0],beforeRoll[1]+1]);
  assert.deepEqual(await wheelBurst([32]),beforeRoll);
  assert.deepEqual(await wheelBurst([-240]),[beforeRoll[0],beforeRoll[1]+2]);
  assert.deepEqual(await wheelBurst([240]),beforeRoll);
  // 合成滚轮触发的面板刷新可以替换滑杆节点。等到当前节点可命中，再像用户一样移上去滚动。
  const rollPoint=await hitPoint('#rollKeyRange');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...rollPoint});
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',deltaX:0,deltaY:-120,...rollPoint});
  await until(rollKeys+'[1]==='+String(beforeRoll[1]+1),'鼠标滚一格只改当前机位一度');
  assert.deepEqual(await evaluate(railPositions),priorRails);
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',deltaX:0,deltaY:120,...rollPoint});
  await until(rollKeys+'[1]==='+String(beforeRoll[1]),'反向滚轮回原值');
  assert.deepEqual(await evaluate(rollKeys),beforeRoll);
  assert(await evaluate("filmstripProbe.images.every(img=>img.isConnected&&img.naturalWidth>0)"),'连续微调要保留每张已有的镜头画面');
  assert(await evaluate("filmstripProbe.ruler.isConnected&&filmstripProbe.voice.isConnected"),'只调机位时保留标尺和音轨');
  const savedView=await evaluate("document.querySelector('[data-sequence-view][aria-pressed=true]').dataset.sequenceView");
  for(const view of ['timeline','board']){
    await click('[data-sequence-view="'+view+'"]');
    await until("document.querySelector('#rail .clip.active img')?.naturalWidth>0",'选中镜头缩略图已就绪');
    const point=await hitPoint('#rollKeyRange');
    await evaluate(`(()=>{
      const img=document.querySelector('#rail .clip.active img'),nodes=[...document.querySelectorAll('#rail .clip img')].filter(n=>n.naturalWidth);
      const probe=window.wheelFilm={img,source:img.src,frames:0,blanks:0,running:true};
      function sample(){if(!probe.running)return;probe.frames++;
        if(nodes.some(n=>!n.isConnected||!n.naturalWidth))probe.blanks++;
        requestAnimationFrame(sample);
      }sample();
    })()`);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    for(const direction of [-1,1]){
      for(let j=0;j<8;j++){
        await send('Input.dispatchMouseEvent',{type:'mouseWheel',deltaX:0,deltaY:direction*120,...point});
      }
      if(direction<0){
        try{await until(rollKeys+'[1]==='+String(beforeRoll[1]+8),'连续八格调节生效');}
        catch(error){throw Error(error.message+' · '+view+' · '+await evaluate(rollKeys));}
        await until("wheelFilm.img.complete&&wheelFilm.img.src!==wheelFilm.source",'停手后换成新构图');
      }else{
        await until(rollKeys+'[1]==='+String(beforeRoll[1]),'连续反向调节回原值');
        await until("wheelFilm.img.complete&&wheelFilm.img.src===wheelFilm.source",'反向调节后缩略图恢复原构图');
      }
    }
    const audit=await evaluate("wheelFilm.running=false;({frames:wheelFilm.frames,blanks:wheelFilm.blanks})");
    assert(audit.frames>1&&audit.blanks===0,JSON.stringify({view,audit}));
    console.log('连续滚轮缩略图检查',view,audit);
  }
  await click('[data-sequence-view="'+savedView+'"]');
  await adjustSlider('rollKeyRange','ArrowRight');
  assert.deepEqual(await evaluate(rollKeys),[beforeRoll[0],beforeRoll[1]+1]);
  await click('#rollZero');assert.equal((await evaluate(rollKeys))[1],0);
  await click('#undo');await click('#undo');assert.deepEqual(await evaluate(rollKeys),beforeRoll);

  await click('[data-tab="set"]');
  const fixture="stagecut.project.sets[0].blocks.at(-1)";
  await evaluate("(()=>{const scope=document.querySelector('#blockScope');scope.value='scene';scope.dispatchEvent(new Event('change'))})()");
  for(const kind of ['椅子','墙','树','楼体']){
    await evaluate(`(()=>{const type=document.querySelector('#blockType');type.value=${JSON.stringify(kind)};type.dispatchEvent(new Event('change'))})()`);
    await click('#placeBlock');assert.equal(await evaluate(fixture+'.kind'),kind);
  }
  const placed=await evaluate("stagecut.project.sets[0].blocks.slice(-4).map(b=>[b.kind,b.x,b.z])");
  assert.equal(new Set(placed.map(([,x,z])=>x+'|'+z)).size,placed.length);
  const originalX=await evaluate(fixture+'.x');
  await adjustSlider('block-xRange','ArrowRight');
  const movedX=await evaluate(fixture+'.x');
  assert(movedX>originalX);assert.equal(await evaluate("document.getElementById('block-x').valueAsNumber"),movedX);
  await evaluate("const x=document.getElementById('block-x');x.value='7.25';x.dispatchEvent(new Event('change'))");
  assert.equal(await evaluate(fixture+'.x'),7.25);
  await click('[data-tab="quick"]');await click('#mapToggle');
  const marker=await evaluate(`(()=>{
    const project=stagecut.project, shot=project.shots[stagecut.current], blocks=project.sets[0].blocks;
    const points=[...shot.actions.flatMap(a=>[a.start,a.end]),...blocks.map(b=>[b.x,b.z]),...shot.cameras.map(c=>[c.eye[0],c.eye[2]])];
    const xs=points.map(p=>p[0]), zs=points.map(p=>p[1]);
    const left=Math.min(...xs), right=Math.max(...xs), back=Math.min(...zs), front=Math.max(...zs);
    const canvas=document.querySelector('#mapCanvas'),rect=canvas.getBoundingClientRect();
    const scale=Math.min((canvas.width-140)/Math.max(5,right-left),(canvas.height-100)/Math.max(3,front-back));
    const line=blocks[0];
    return {id:line.id,x:rect.x+rect.width*(.5+(line.x-(left+right)/2)*scale/canvas.width),
      y:rect.y+rect.height*(.5+(line.z-(back+front)/2)*scale/canvas.height)};
  })()`);
  for(const [type,buttons] of [['mousePressed',1],['mouseReleased',0]])
    await send('Input.dispatchMouseEvent',{type,button:'left',buttons,x:marker.x,y:marker.y});
  assert.equal(await evaluate("document.querySelector('#blockChoice')?.value"),marker.id);
  await click('#mapToggle');
  await click('#undo');assert.equal(await evaluate(fixture+'.x'),movedX);
  await click('#undo');assert.equal(await evaluate(fixture+'.x'),originalX);
  for(let i=0;i<4;i++)await click('#undo');
  console.log('通过：倾斜滑条只修改选中的关键帧，布景预设、滑条、数字输入、俯视选中和撤销均可用。');

  const sceneBlocksBefore=await evaluate('stagecut.project.sets[0].blocks');
  await evaluate("(()=>{const type=document.querySelector('#blockType');type.value='手和前臂';type.dispatchEvent(new Event('change'));})()");
  assert.equal(await evaluate("document.querySelector('#placeBlock').textContent"),'确定添加');
  assert.equal(await evaluate("document.querySelector('#blockScope').value"),'shot');
  await click('#placeBlock');
  const prop=await evaluate('stagecut.project.shots[0].closeupProps[0]');
  assert.equal(prop.kind,'手和前臂');
  assert.deepEqual(await evaluate('stagecut.project.sets[0].blocks'),sceneBlocksBefore);
  assert.equal(await evaluate("document.querySelector('#blockChoice').selectedOptions[0].textContent"),prop.name+' · 本镜');
  await click('#rail .clip[data-i="1"]');
  assert(await evaluate(`![...document.querySelector('#blockChoice').options].some(option=>option.value===${JSON.stringify(prop.id)})`));
  await click('#previous');
  await evaluate(`(()=>{const target=document.querySelector('#blockChoice');target.value=${JSON.stringify(prop.id)};target.dispatchEvent(new Event('change'));})()`);
  await click('#frameCloseup');
  const framed=await evaluate('stagecut.project.shots[0]');
  assert.equal(framed.fixtureFocus,prop.id);assert.deepEqual(framed.cameras[0],framed.cameras[1]);
  await click('#undo');await click('#undo');
  assert.deepEqual(await evaluate('stagecut.project.sets[0].blocks'),sceneBlocksBefore);
  assert.equal(await evaluate('stagecut.project.shots[0].closeupProps'),undefined);
  console.log('通过：手和前臂只出现在选中镜头，特写机位与撤销可用，同场布景未改变。');

  await evaluate("(()=>{const scope=document.querySelector('#blockScope');scope.value='shot';scope.dispatchEvent(new Event('change'));const type=document.querySelector('#blockType');type.value='builtin:小型飞机';type.dispatchEvent(new Event('change'))})()");
  await click('#placeBlock');
  const aircraft=await evaluate('stagecut.project.shots[0].closeupProps[0]');
  assert.equal(aircraft.kind,'自定义白模');assert.equal(aircraft.w,10.9);assert(aircraft.whitebox.length>=3);
  await click('#saveWhitebox');
  await until("Array.from(document.querySelector('#blockType').options).some(option=>option.value==='preset:0')");
  await click('#locateBlock');assert.equal(await evaluate("document.querySelector('#mapCanvas').hidden"),false);
  await click('#mapToggle');await click('#undo');await click('#undo');
  assert.equal(await evaluate('stagecut.project.shots[0].closeupProps'),undefined);
  console.log('通过：原位添加飞机白模、保存为自定义预设、俯视定位和撤销。');

  // 在两种排镜视图间往返，验证播放帧、真实插入位置、音轨显隐共用同一份状态。
  const original=await evaluate('stagecut.project.shots.map(s=>s.id)');
  await evaluate("const seek=document.getElementById('seek');seek.value=17;seek.dispatchEvent(new Event('input'))");
  const before=await evaluate("document.getElementById('time').textContent");
  await click('[data-sequence-view="board"]');
  assert.equal(await evaluate("document.getElementById('time').textContent"),before);
  // 小窗口里的 7 张等宽卡足以溢出。真滚轮须横移到末端，同时保持播放帧和工程数据。
  await send('Emulation.setDeviceMetricsOverride',{width:800,height:850,deviceScaleFactor:1,mobile:false});
  const selectedShot=await evaluate('stagecut.current');
  async function wheelBrowse(viewport,target){
    const point=await evaluate(`(()=>{const r=document.querySelector('${target}').getBoundingClientRect(),box=document.querySelector('${viewport}').getBoundingClientRect();return {x:box.left+box.width/2,y:r.top+r.height/2};})()`);
    const pos=`document.querySelector('${viewport}')`;
    await until(pos+'.scrollWidth>'+pos+'.clientWidth+10','存在后段镜头');
    await send('Input.dispatchMouseEvent',{type:'mouseWheel',deltaX:0,deltaY:8000,...point});
    await until(`Math.abs(${pos}.scrollWidth-${pos}.clientWidth-${pos}.scrollLeft)<2`,'滚轮到末尾');
    await until("!document.querySelector('#returnToShot').hidden",'可回到播放头');
    assert.equal(await evaluate('stagecut.current'),selectedShot);
    assert.equal(await evaluate("document.querySelector('#time').textContent"),before);
    await click('#returnToShot');await until("document.querySelector('#returnToShot').hidden",'浏览后回当前镜');
    await send('Input.dispatchMouseEvent',{type:'mouseWheel',deltaX:0,deltaY:-8000,...point});
    await until(pos+'.scrollLeft<1','反向滚轮到开头');
  }
  await wheelBrowse('#boardScroller','#boardScroller');
  await click('[data-sequence-view="timeline"]');
  await evaluate("const z=document.querySelector('#timelineZoom');z.value='9.6';z.dispatchEvent(new Event('change'));");
  await wheelBrowse('#cutScroller','#cutScroller #editRuler');
  await evaluate("document.querySelector('#timelineZoom').value='2.4';document.querySelector('#timelineZoom').dispatchEvent(new Event('change'));");
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await click('[data-sequence-view="board"]');
  assert.deepEqual(await evaluate('stagecut.project.shots.map(s=>s.id)'),original);
  console.log('通过：两种视图滚轮可到末尾、回当前镜、反向回到片头，选镜和播放帧保持。');
  await click('#boardScroller .between[aria-label="在第 2 个位置插镜"]');
  const inserted=await evaluate('stagecut.project.shots.map(s=>s.id)');
  assert.equal(inserted.length,original.length+1);
  assert.deepEqual(inserted.filter((_,i)=>i!==1),original);
  await click('[data-sequence-view="timeline"]');
  assert.equal(await evaluate("document.getElementById('voiceTrack').hidden"),true);
  await click('#undo');await click('#foldVoices');
  assert.deepEqual(await evaluate('stagecut.project.shots.map(s=>s.id)'),original);
  console.log('通过：切换视图保留播放帧，卡间插入、撤销和音轨显隐同步。');

  const lines=await evaluate("stagecut.project.shots.flatMap(s=>s.dialogue||[]).length");
  assert(lines>1);assert.equal(await evaluate("document.querySelectorAll('.mixClip').length"),lines);
  await click('#newMixTrack');await click('#createMixTrack');
  await click('.mixClip');await until("!document.getElementById('voiceEditPanel').hidden");
  assert.equal(await evaluate("document.querySelector('#shotSettings #voiceEditPanel').checkVisibility() && !document.getElementById('inspector').checkVisibility()"),true);
  await evaluate("const lane=document.querySelector('#voiceEditPanel select');lane.value='对白 1';lane.dispatchEvent(new Event('change',{bubbles:true}));");
  await until("stagecut.project.shots.flatMap(s=>s.dialogue||[]).some(l=>l.track==='对白 1')");
  await click('#libraryBack');await until("document.body.dataset.ready==='true' && !!document.querySelector('.episodeRow a')",'保存回项目库');
  await click('.episodeRow a');
  await until("document.body.dataset.ready==='true' && !!window.stagecut?.project && stagecut.project.shots.some(s=>s.dialogue?.some(l=>l.track==='对白 1'))",'分集重新打开后保留音轨');
  // 保存返回冲突时，Logo 留在现场；核对磁盘版本后才能返回所有项目。
  await evaluate(`window.failHomeSave=true;const realFetch=window.fetch.bind(window);window.fetch=(u,o)=>{if(window.failHomeSave&&String(u)==='/api/library'&&o?.body&&JSON.parse(o.body).op==='save'){window.failHomeSave=false;return Promise.resolve(new Response(JSON.stringify({error:'回归测试保存冲突'}),{status:409}));}return realFetch(u,o);};`);
  await click('#brandHome');await until("!window.failHomeSave && !document.querySelector('#brandHome').disabled && document.querySelector('#status').textContent.includes('保存失败')");
  assert(await evaluate("location.search.includes('episode=')"));
  await click('#verifySave');await until("document.querySelector('#saveRecovery').hidden",'核对保存回执');
  // 已写入磁盘但回执断开时，自动读回核对并直接完成原先的返回动作。
  await evaluate(`window.fetch=async(u,o)=>{
    const response=await realFetch(u,o);
    if(String(u)==='/api/library'&&o?.body){
      const op=JSON.parse(o.body).op;
      if(op==='save'){sessionStorage.setItem('lost-save-count',String(Number(sessionStorage.getItem('lost-save-count'))+1));throw new TypeError('模拟回执丢失');}
      if(op==='read')sessionStorage.setItem('lost-save-read',String(Number(sessionStorage.getItem('lost-save-read'))+1));
    }
    return response;
  };`);
  await click('#brandHome');await until("location.search==='' && !!document.querySelector('.tileOpen')",'工作台自动核对回执后直达所有项目');
  assert.equal(await evaluate("sessionStorage.getItem('lost-save-count')"),'1');
  assert.equal(await evaluate("sessionStorage.getItem('lost-save-read')"),'1');
  assert.equal(await evaluate("document.documentElement.dataset.theme"),'云白');assert.deepEqual(errors,[]);
  console.log('通过：整集显示多句对白、新建轨道、换轨、保存重开；浏览器脚本异常为零。');
}

for (const [signal,code] of [['SIGINT',130],['SIGTERM',143]]) process.once(signal,()=>{cleanup().finally(()=>process.exit(code));});
run().catch(err=>{console.error(err.message);process.exitCode=1;}).finally(cleanup);
