const assert=require('node:assert/strict');
// 真实工作台入口，走点击创建和实际存储；不发模型或付费配音请求。
module.exports=async function internalTeamBrowserFlow({origin,browser,errors,noWebGL=false}){
  const {send,evaluate,until,click}=browser;
  const value=async (selector,text)=>{
    await evaluate(`(()=>{const f=document.querySelector(${JSON.stringify(selector)});f.value=${JSON.stringify(text)};f.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  };
  await send('Page.navigate',{url:origin});
  await click('button[aria-label="＋ 新建项目"]');
  await value('#dialog[open] input[name=name]','内部团队浏览器测试');
  await click('#dialog[open] button.lime');
  await click('button[aria-label="＋ 新建作品"]');
  await value('#dialog[open] input[name=name]','空白作品');
  await click('#dialog[open] button.lime');
  await until("document.body.dataset.ready==='true' && document.activeElement.id==='scriptInput' && !document.querySelector('#scriptPage').hidden");
  assert.equal(await evaluate("new URL(location.href).searchParams.get('fresh')"),null,'一次性初始焦点不污染后续链接');
  assert.match(await evaluate("document.querySelector('#saved').textContent"),/新作品/);
  await until("document.querySelector('#readinessRows').textContent.includes('尚未验证') || document.querySelector('#readinessRows').textContent.includes('连接配置')");
  await click('button[data-page=stage]');
  assert.equal(await evaluate("!document.querySelector('#emptyStage').hidden && document.querySelector('#stagePage .timeline').hidden && document.querySelector('#export').disabled"),true,'占位不进入时间线或可导出');
  await click('#emptyGoScript');
  assert.equal(await evaluate("document.activeElement.id"),'scriptInput');
  await value('#scriptInput','场1：门口\n蓝青站在门边。\n蓝青：先别走。');
  await click('.scriptAdvanced summary');
  await click('#manual');
  await until("window.stagecut.project.shots.length===3 && document.querySelector('#emptyStage').hidden && !document.querySelector('#stagePage .timeline').hidden");
  if(noWebGL){
    await click('button[data-page=stage]');
    assert.equal(await evaluate("!document.querySelector('#webglNotice').hidden"),true);
    await click('button[data-page=review]');
    const enabled=id=>evaluate("!document.getElementById("+JSON.stringify(id)+").disabled");
    for(const id of ['visual','autoRepair','reviewExport','export'])assert.equal(await enabled(id),false,id);
    for(const id of ['check','clearance'])assert.equal(await enabled(id),true,id);
    assert.equal(await evaluate("!document.querySelector('#reviewWebGL').hidden"),true);
    await click('#check');
    await until("document.querySelector('#reviewSummary').textContent.includes('3 镜')",'无 WebGL 仍可做几何检查');
    console.log('通过：禁用 WebGL 后仍可逐镜检查，画面审片、返修和导出入口保持禁用。');
  }
  if(!noWebGL){await click('button[data-page=review]');await click('#check');}
  await until("!stagecut.busy && document.querySelector('#productionChecks summary')?.textContent.includes('3 镜缺画面核验')",'缺证应按镜汇总');
  await click('#reviewFilter [data-scope=coverage]');
  await until("document.querySelectorAll('#reviewList .reviewcard').length===3");
  await click('#productionChecks summary');
  assert.ok(await evaluate("document.querySelector('#productionChecks').textContent.includes('待核验画面')"),'保留六个待核验维度');
  await click('#reviewFilter [data-scope=issues]');
  assert.equal(await evaluate("document.querySelector('#reviewFilter [data-scope=issues]').getAttribute('aria-pressed')"),'true');
  assert.deepEqual(errors,[]);
  console.log('通过：真实 Chrome 从建作品到拆镜、审片；区分待核验画面和具体线索并保留逐项原始证据。');
};
