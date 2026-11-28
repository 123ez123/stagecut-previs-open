const assert = require('node:assert/strict');

// 用正常的项目库与排镜入口检查新版控件。写入仅发生在本次测试启动的隔离工作台。
module.exports = async function verifyWorkbench({origin, browser, errors}) {
  const {send, evaluate, until, click} = browser;
  const visible = selector => evaluate(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});return !!node&&node.getClientRects().length>0;})()`);
  const field = (selector, value) => evaluate(`(()=>{const node=document.querySelector(${JSON.stringify(selector)}); node.value=${JSON.stringify(value)};node.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  async function name(value){
    await field('#dialog[open] input[name=name]', value);
    await click('#dialog[open] button.lime');
  }
  const resize = (width,height) => send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  async function key(name) {
    const code={ArrowLeft:37,ArrowRight:39}[name];
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:name,windowsVirtualKeyCode:code});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:name,windowsVirtualKeyCode:code});
  }
  await send('Page.navigate',{url:origin});
  await until("document.body.dataset.ready==='true'");
  assert.equal(await visible('.projectGrid > .projectAdd:last-child'),true);
  await click('.projectAdd');
  await name('雨夜站台');
  await until("document.querySelector('.library')?.dataset.view==='folder'");
  assert.equal(await evaluate(`Math.abs(document.querySelector('.episodeAdd').offsetWidth-document.querySelector('.projectBible').offsetWidth)<2`),true,'空作品入口与项目设定同宽');
  await click('.episodeAdd');
  await name('雨夜返程');
  await until("document.body.dataset.ready==='true'&&!document.querySelector('#scriptPage').hidden&&document.querySelector('#scriptPage').classList.contains('scriptComposeOnly')",'新增后直达剧本输入页');
  assert.equal(await visible('#directorSheetPane'),false);
  const episodeUrl=await evaluate('location.href');

  await click('#libraryBack');
  await until("document.querySelector('.episodeRow b')?.textContent==='雨夜返程'");
  await click('[aria-label="作品缩略图视图"]');
  const cardWidth=await evaluate("document.querySelector('.episodeRow').offsetWidth");
  await field('.episodeSize','310');
  assert((await evaluate("document.querySelector('.episodeRow').offsetWidth"))>cardWidth,'调整滑杆改变缩略图宽度');
  await send('Page.reload');
  await until("document.querySelector('.episodeList')?.classList.contains('episodeGrid')");
  assert.equal(await evaluate("document.querySelector('.episodeSize').value"),'310','缩略图大小在重进后保留');
  await click('.libTop .brandHome');
  await until("document.querySelector('.projectTile')&&document.querySelector('.projectGrid').lastElementChild.matches('.projectAdd')");
  for(const [width,height] of [[1440,900],[1024,700],[390,844]]){
    await resize(width,height);
    await click('.projectTile summary');
    assert.equal(await evaluate(`(()=>{const r=document.querySelector('.tileMenu').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;})()`),true,'项目操作菜单留在屏幕范围内 '+width);
    await click('.projectTile summary');
  }
  await resize(1440,900);
  console.log('通过：项目与作品新增入口，简洁剧本入口，缩略图缩放和持久化，三个窗口宽度下的项目菜单。');

  await send('Page.navigate',{url:episodeUrl});
  await until("document.body.dataset.ready==='true'");
  await field('#scriptInput','场1：门口\n蓝青站在门边。\n蓝青：先别走。');
  await click('.scriptAdvanced summary');
  await click('#manual');
  await until("stagecut.project.shots.length===3&&!stagecut.busy");
  await click('button[data-page=stage]');
  await click('#next');
  assert.equal(await evaluate('stagecut.current'),2,'跳到最后一镜');
  await click('#previous');
  assert.equal(await evaluate('stagecut.current'),0,'跳到第一镜');
  assert.equal(await evaluate(`['#loopShot','#next','#previous','#mute','#expandPreview'].every(s=>{const b=document.querySelector(s);return b.querySelector('svg')&&b.getAttribute('aria-label')})`),true,'工具使用图标及可读名称');
  await click('#loopShot');
  assert.equal(await evaluate("document.querySelector('#loopShot').getAttribute('aria-pressed')"),'true');
  await click('#mute');
  assert.equal(await evaluate("document.querySelector('#mute').getAttribute('aria-pressed')"),'true');
  await click('#play');
  await until("Number(document.querySelector('#seek').value)>10&&stagecut.current===0",'所选镜头开始循环');
  await click('#rail .clip[data-i="1"]');
  await until("stagecut.current===1&&Number(document.querySelector('#seek').value)>stagecut.project.shots[0].frames+10&&document.querySelector('#play').textContent==='Ⅱ'",'播放中点击另一镜并继续循环');
  await click('#play');
  await click('#previous');
  const screenSize=await evaluate("document.querySelector('#screen').offsetHeight");
  await click('#cleanPreview');
  assert.equal(await visible('.monitor .transport'),false);
  assert.equal(await visible('#screen'),true);
  assert.equal(await visible('.timeline'),true);
  assert.equal(await visible('#shotSettings'),true);
  assert((await evaluate("document.querySelector('#screen').offsetHeight"))>=screenSize,'纯净模式保留预览空间');
  await click('#cleanPreview');
  assert.equal(await visible('.monitor .transport'),true);
  await click('[data-tab="shot"]');
  const before=await evaluate('stagecut.project.shots[0].cameras[0].fov');
  await evaluate("document.querySelector('#focalSlider').focus()");
  await key('ArrowRight');
  await until(`stagecut.project.shots[0].cameras[0].fov!==${before}`,'焦距滑杆支持键盘微调');
  assert.equal(await visible('#focal'),false,'旧数字输入只作内部兼容');
  await click('#undo');
  assert.equal(await evaluate('stagecut.project.shots[0].cameras[0].fov'),before,'一次撤销还原滑杆调整');
  await click('[data-tab="speed"]');
  assert.equal(await visible('#personMpsSlider'),true);
  assert.equal(await visible('#cameraSecondsSlider'),true);
  await click('[data-tab="actor"]');
  assert.equal(await visible('#coord0Slider'),true);
  await click('#addPose');
  const cueBounds=await evaluate(`(()=>{const a=document.querySelector('#cue_signalSlider'),b=document.querySelector('#cue_yawSlider');return [a.min,a.max,b.min,b.max];})()`);
  assert(Number(cueBounds[0])<0&&Number(cueBounds[2])<0,'保留负刺激帧和反向转身的调节');
  await click('[data-tab="roles"]');
  assert.equal(await visible('#heightSlider'),true);
  console.log('通过：首末镜、循环、静音、纯净预览、焦距键盘调整与撤销、速度、人物调度及全局滑杆。');

  // 触发真实服务端拒绝。超长名称属于本次隔离测试，日志应该保留失败状态及简短原因。
  const rejected=await evaluate(`(async()=>{const {token}=await(await fetch('/api/info')).json();
    const result=await fetch('/api/library',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Token':token},
      body:JSON.stringify({op:'create',name:'验收敏感占位符'.repeat(35)})});return result.status;})()`);
  assert.equal(rejected,400);
  // 用页面侧性能记录核对折叠时没有发出日志查询。
  await click('header .connectionLauncher');
  await until("document.querySelector('#aiSettingsDialog')?.open&&!document.querySelector('#aiProvider').disabled");
  assert.equal(await evaluate("document.querySelector('#operationLog').open"),false);
  assert.equal(await evaluate("performance.getEntriesByType('resource').filter(e=>e.name.endsWith('/api/operation-log')).length"),0);
  await click('#operationLog > summary');
  // Chrome 聚焦滚动中的模态框时可能移动折叠项。仍未展开时重新量位置并点一次。
  if(!await evaluate("document.querySelector('#operationLog').open"))await click('#operationLog > summary');
  try {
    await until("document.querySelector('#operationLogEntries').textContent.includes('新建项目')",'展开后读取日志');
  } catch (error) {
    const visibleLog=await evaluate(`(() => ({open:document.querySelector('#operationLog').open,
      status:document.querySelector('#operationLogStatus').textContent,
      calls:performance.getEntriesByType('resource').filter(e=>e.name.endsWith('/api/operation-log')).map(e=>e.responseStatus)}))()`);
    throw Error(error.message+' '+JSON.stringify(visibleLog),{cause:error});
  }
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('#operationLogEntries li')).some(e=>e.textContent.includes('新建作品')&&e.textContent.includes('成功'))`),true);
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('#operationLogEntries li')).some(e=>e.textContent.includes('新建项目')&&e.textContent.includes('失败'))`),true);
  assert.equal(await evaluate("document.querySelector('#operationLogEntries').textContent.includes('验收敏感占位符')"),false);
  await click('#aiClose');
  await click('header .connectionLauncher');
  assert.equal(await evaluate("document.querySelector('#operationLog').open"),false,'重新打开时默认折叠日志');
  assert.deepEqual(errors,[]);
  console.log('通过：运行日志默认折叠，按需请求，显示成功及失败状态，省略原始输入。');
  await click('#aiClose');
  await click('[data-page="script"]');
  await until("document.querySelector('#saved').textContent==='已自动保存'");
  // 同一浏览器事件里录入最后一句并刷新，确保服务端 550ms 的自动保存来不及掩盖回归。
  await evaluate(`(()=>{const area=document.querySelector('#scriptInput');area.value+=' 地上有水。';
    area.dispatchEvent(new Event('input',{bubbles:true}));location.reload();})()`);
  await until("document.body.dataset.ready==='true'&&document.querySelector('#scriptInput').value.endsWith('地上有水。')",'立即刷新后恢复新输入');
  await click('[data-page="script"]');
  await until("!document.querySelector('#previousDraftNotice').hidden");
  await click('#export');
  await until("!!document.querySelector('#confirmPreviousExport')",'新稿未排演时先确认版本');
  await click('#goRehearseDraft');
  assert(await evaluate("!document.querySelector('#scriptPage').hidden&&stagecut.project.shots.length===3"));
  await click('[data-page="review"]');await click('#reviewExport');
  await until("!!document.querySelector('#confirmPreviousExport')",'审片导出也先确认版本');
  await click('#dismiss');await click('[data-page="script"]');
  await field('#scriptInput','场1：门口\n蓝青站在门边。\n蓝青：先别走。');
  await until("document.querySelector('#previousDraftNotice').hidden");
  console.log('通过：输入后立即刷新恢复剧本，新稿无法静默导出上一版。');

};
