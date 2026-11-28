// 通过真实浏览器的按钮提交剧本。仅将 AI 请求发往可控的本机接口，工作台和作品存储均为正式实现。
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');

const source='阿宁在车站举起一盏灯，望向空无一人的站台。';
const beat={scene:'站台',source:'@1',change:'站台亮起，阿宁抬头寻找乘客。',targetSeconds:3,
  timeReason:'停一拍留给反应',evidence:'站台亮了',decision:'抬头',handoff:'目光',tempo:'平稳',reason:'跟随人物',
  emotion:{owner:'阿宁',before:'疑惑',after:'释然',trigger:'站台亮了',view:'依附人物',why:'等灯亮',release:'抬头'}};
const first={beats:[beat],fixtures:[],cast:[{name:'阿宁',profile:'人',colorName:'湖蓝'}]};
const checked=['physics','camera','blocking','occlusion','rhythm','pose'];
const card={beat:1,alsoCovers:[],framing:'MS',view:'依附人物',owner:'阿宁',seconds:3,
  screen:{subject:'阿宁抬起的灯',change:'举灯照亮站台一角',evidence:'@1',actor:'阿宁',revealAt:.5,readFor:1.5,holdQuote:'',lines:[],allowTail:false},
  previs:{checks:Object.fromEntries(checked.map(key=>[key,'切出时人物面向空站台'])),motions:[]},source:'@1',
  purpose:'跟着阿宁寻找站台上的人',knowledge:'观众先瞧见站台',blocking:'站在灯下',entry:'抬灯',
  cut:'视线移出画框',carry:'灯保持亮起',alternative:'平视更能展示反应'};
const audit={knowledge:'视点无提前披露',space:'站位朝向一致',cut:'目光交给下一镜',edits:[]};

const directionFor=beats=>({
  peakDesign:{evidence:beats.at(-1).source,choice:'看灯升起后才露出视线',alternative:'正面会先露出反应',failure:'灯尚未升起便露出空站台'},
  throughline:'目光从低处回到远处，开始认真寻找',peakBeat:beats.length,peakReason:'目光停住时警觉达到最高点',ending:'保留停住的视线',
  perspectiveBeats:[],
  scenes:beats.map((b,i)=>({startBeat:i+1,endBeat:i+1,goal:b.change,entryEmotion:'等待',exitEmotion:'警觉',carry:'视线'})),
  paceBeats:beats.map((b,i)=>({beat:i+1,pace:i?'加速':'留白',intensity:i?4:2,reason:'抬头后留时间看清站台',information:b.evidence,performance:'视线停在画外'}))
});
const finalReview=(peak='D001')=>({peakShots:[peak],dramaticArc:'人物由等待进入警觉',rhythm:'在抬头时留一拍',transitions:'目光承接',findings:[]});

async function gatedProvider(){
  // 测试端只决定每次回复何时到达。模型重试次数和阶段转换由正式拆镜服务产生。
  const requests=[];
  const server=http.createServer(async(req,res)=>{
    let content=''; for await(const chunk of req)content+=chunk;
    const data=JSON.parse(content);
    const fields=JSON.parse(data.messages[0].content.split('\n').slice(1).join('\n')).properties;
    const item={fields,prompt:data.messages[1].content};
    requests.push(item);
    const code=await new Promise(resolve=>item.finish=resolve);
    if(res.destroyed)return;
    if(code===503){res.writeHead(503);res.end();return;}
    const reply=typeof code==='object'?code:code==='invalid'?{}:fields.beats?first:fields.paceBeats?directionFor([beat]):fields.peakShots?finalReview():fields.cards?{cards:[card]}:audit;
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(reply)},finish_reason:'stop'}]}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {requests,url:'http://127.0.0.1:'+server.address().port+'/v1',close:async()=>{
    requests.forEach(row=>row.finish?.(503));server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }};
}

module.exports=async function outlineBrowserFlow({origin,temporary,waitFor,errors,openBrowser,restartService}){
  const provider=await gatedProvider(),out=process.env.STAGECUT_QA_ARTIFACTS;
  const log=[];
  const passed=message=>{log.push(message);console.log('通过：'+message);};
  let browser=await openBrowser('outline-first');
  const query=script=>browser.evaluate(script);
  const until=script=>browser.until(script);
  const click=selector=>browser.click(selector);
  const type=async(selector,value)=>{await click(selector);await browser.send('Input.insertText',{text:value});};
  const has=async(text,timeout)=>waitFor(()=>query('document.querySelector("#outlineStatus")?.innerText.includes('+JSON.stringify(text)+')'),text,timeout);
  const waitCall=n=>waitFor(()=>provider.requests[n-1]?.finish,'模型进入第 '+n+' 次请求');
  const answer=async(n,code=200)=>{await waitCall(n);provider.requests[n-1].finish(code);};
  const shot=async name=>{
    if(!out)return;
    await fs.mkdir(out,{recursive:true});
    const capture=await browser.send('Page.captureScreenshot',{format:'png'});
    await fs.writeFile(path.join(out,name+'.png'),Buffer.from(capture.data,'base64'));
  };
  const nameDialog=async name=>{
    await until("document.activeElement.matches('#dlgBody form input')");
    await browser.send('Input.insertText',{text:name});await click('#dlgBody form button');
    await until("!document.querySelector('#dialog').open");
  };
  try{
    // 在全新浏览器中从工作台设置接入隔离的模拟模型。密钥和真实项目不被读取、覆盖。
    await browser.send('Page.navigate',{url:origin+'/?settings=1'});
    await until("document.querySelector('#aiSettingsDialog')?.open && !document.querySelector('#aiProvider').disabled");
    // Chrome 的 headless 原生 select 没有可点的系统菜单；沿用工作台既有测试的 change 事件。
    await query("const p=document.querySelector('#aiProvider');p.value='compatible';p.dispatchEvent(new Event('change',{bubbles:true}))");
    await until("document.querySelector('#aiProvider').value==='compatible'");
    await type('#aiBaseUrl',provider.url);await type('#aiModel','outline-test');await click('#aiSave');
    await until("document.querySelector('#aiSettingsStatus').textContent.includes('已保存')");await click('#aiClose');
    await click('.createTile');await nameDialog('拆镜流程验收');
    await click('.libBar button[aria-label="＋ 新建作品"]');await nameDialog('站台的灯');
    await until("document.querySelector('#scriptInput')?.offsetHeight>0");
    await type('#scriptInput',source);await click('#planShots');await waitCall(1);
    await has('剧情节拍');assert.equal(await query("document.querySelector('#dialog').open"),false);
    const url=await query('location.href');
    const urlParams=new URL(url).searchParams;
    const episodeFile=path.join(temporary,'data','工程','项目库',urlParams.get('project'),urlParams.get('episode')+'.json');
    const savedData=async()=>JSON.parse(await fs.readFile(episodeFile,'utf8')).data;
    assert.equal((await savedData()).scriptDraft,source);
    passed('从设置、项目库、新建作品和粘贴剧本，实际点到生成；进度在剧本页就地显示。');
    await shot('01-提交后');
    await click('#outlineStatus [data-field=hide]');
    await click('#outlineStatus [data-field=hide]');
    await browser.send('Page.reload',{ignoreCache:true});
    await has('剧情节拍');assert.equal(provider.requests.length,1);
    // 全新配置没有本地任务号，工作台必须先向服务器发现原任务。
    const originalJob=await query("JSON.parse(sessionStorage.getItem('stagecut-outline:'+new URL(location.href).searchParams.get('project')+':'+new URL(location.href).searchParams.get('episode'))).job");
    await browser.close();
    browser=await openBrowser('outline-recover');
    const hook=await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const nativeFetch=window.fetch.bind(window);
      window.outlineQA={lookups:0,submissions:0,recoveredJob:null};
      window.fetch=async(url,options)=>{
        const route=new URL(url,location.href).pathname;
        if(route==='/api/outline')window.outlineQA.submissions++;
        if(route!=='/api/outline-current')return nativeFetch(url,options);
        if(++window.outlineQA.lookups===1)return new Response(JSON.stringify({error:'临时不可用'}),{status:503});
        const response=await nativeFetch(url,options);
        window.outlineQA.recoveredJob=(await response.clone().json()).job;
        return response;
      };`});
    await browser.send('Page.navigate',{url});
    await has('无法确认');
    assert.equal(await query('window.outlineQA.lookups'),1);
    assert.equal(await query('window.outlineQA.submissions'),0);
    await shot('06-查询失败可重查');
    assert.equal(await query("document.querySelector('#planShots').textContent"),'重新查询原任务');
    await click('#retryOutline');await has('剧情节拍');
    const discoveryCounts=await query('window.outlineQA');
    assert.deepEqual(discoveryCounts,{lookups:2,submissions:0,recoveredJob:originalJob});
    assert.equal(provider.requests.length,1);
    await browser.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:hook.identifier});
    passed('新窗口首次查询遇到503时提示无法确认进度；点击重查取得原任务号，两次查询、零次生成，AI仍只有最初的请求。');
    await browser.send('Network.enable');
    await browser.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await has('重连');await until("document.querySelector('#retryOutline')?.offsetHeight>0");
    await browser.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await click('#retryOutline');await has('剧情节拍');assert.equal(provider.requests.length,1);
    passed('收起、刷新、实际断网和重连只接续原任务，模型仍只收到首次请求。');
    await answer(1,'invalid');await waitCall(2);await has('2 / 3');
    await answer(2);await waitCall(3);await has(beat.change);
    assert(!await query("document.querySelector('#status').textContent.includes('暂时连不上')"),'恢复连接须清除过时的离线页脚');
    assert(await query("document.querySelector('#scriptInput').offsetHeight>0 && !document.querySelector('#dialog').open"));
    assert.equal(await query("document.querySelector('#split').disabled"),true);
    await shot('02-节拍就地可读');passed('校验不合格会提示自动重试；首批节拍返回即在前端可读，排演入口尚未开放。');
    await has('全片导演判断');
    const view={beat:1,mode:'反应特写',owner:'阿宁',target:'阿宁的侧脸',trigger:'抬灯后寻找',exit:'眼睛停住时切出'};
    await answer(3,{...directionFor([beat]),perspectiveBeats:[view]});await waitCall(4);await has('逐镜');
    await answer(4);await waitCall(5);await has('缺少 阿宁 的反应特写');
    assert.equal(await query("document.querySelector('#split').disabled"),true);
    await answer(5,{cards:[{...card,framing:'CU',screen:{...card.screen,subject:'阿宁的侧脸',change:'抬灯后把目光移向站台'}}]});await waitCall(6);await has(card.purpose);await has('近景');await has('待复核');
    assert.equal(await query("document.querySelector('#split').disabled"),true);
    for(const [width,height] of [[1360,860],[1024,700],[390,844]]){
      await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      const dim=await query("(()=>{const e=document.querySelector('#outlineStatus'),r=e.getBoundingClientRect();return {left:r.left,right:r.right,window:innerWidth,overflow:e.scrollWidth-e.clientWidth};})()");
      assert(dim.left>=-1 && dim.right<=width+1 && dim.overflow<=1,JSON.stringify(dim));
      if(width===390){await click('#planShots');await until("(()=>{const b=document.querySelector('#outlineStatus .outlineDraft').getBoundingClientRect();return b.top>=0 && b.bottom<=innerHeight;})()");assert.equal(provider.requests.length,6);}
      if(width!==1024)await shot('03-剪点复核-'+width);
    }
    passed('1360、1024、390 宽度已实测；镜头卡复核中可读，待审卡仍不能按成品排演。');
    await answer(6);await waitCall(7);await has('全片节奏总审');
    await browser.close();browser=null;
    await answer(7);
    await waitFor(async()=> (await savedData()).planDraft?.outline?.cards?.length===1,'没有浏览器时导演单也应写入作品',15000);
    assert.equal((await savedData()).planDraft.script,source);assert.equal(provider.requests.length,7);
    passed('唯一的浏览器关闭后才放行最后一次复核，未重新打开就读到了真实作品文件中保存的一镜。');
    await restartService();
    browser=await openBrowser('outline-fresh');
    await browser.send('Page.navigate',{url:origin});await until("document.querySelector('.projectTile')");
    await click('.tileOpen[aria-label="拆镜流程验收"]');await click('.episodeRow a');
    await until("document.querySelector('.directionCard') && !document.querySelector('#split').disabled");
    await until("document.querySelector('.episodeDirection')?.textContent.includes('情绪峰值')");
    await click('.directionCard > summary');
    await until("document.querySelector('.directionCard[open] .shotIntent')?.textContent.includes('观众看清') && document.querySelector('.directionCard[open] .shotIntent')?.textContent.includes('可读')");
    await click('.episodeDirection details:has(.episodeBeats) > summary');
    assert(await query("Array.from(document.querySelectorAll('.episodeDirection summary')).some(e=>e.textContent.includes('峰值镜头的拍法与取舍'))"));
    for(const [width,height] of [[1360,860],[1024,700],[390,844]]){
      await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      const dim=await query("(()=>{const e=document.querySelector('.episodeDirection'),r=e.getBoundingClientRect();return {left:r.left,right:r.right,overflow:e.scrollWidth-e.clientWidth};})()");
      assert(dim.left>=-1 && dim.right<=width+1 && dim.overflow<=1,JSON.stringify(dim));
    }
    await query("document.querySelector('[data-direction-beat=\"1\"]').focus()");
    assert(await query("document.activeElement.matches('[data-direction-beat=\"1\"]')"));
    await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',text:' ',windowsVirtualKeyCode:32});
    await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
    await until("document.querySelector('.directionCard').open && document.activeElement.matches('.directionCard > summary')");
    await until("document.querySelector('.directionCard').innerText.includes('阿宁的侧脸') && document.querySelector('.directionCard').innerText.includes('反应特写')");
    await browser.send('Emulation.setDeviceMetricsOverride',{width:1360,height:860,deviceScaleFactor:1,mobile:false});
    assert.equal(await query("document.querySelector('#scriptInput').value"),source);
    assert.equal(provider.requests.length,7);await shot('04-重开已保存导演单');
    passed('工作台服务也重启后，全新浏览器从项目库重开，导演卡可点开，「按导演单排演」已启用，未额外调用模型。');
    await click('#planShots');await waitCall(8);await answer(8,503);
    await has('HTTP 503');await until("document.querySelector('#retryOutline')?.offsetHeight>0");
    assert.equal((await savedData()).planDraft.outline.cards.length,1);
    await shot('05-生成失败保留旧单');passed('再次生成收到 HTTP 503，页面给出失败原因、重试按钮，已保存的导演单仍在。');
    await click('#split');await waitCall(9);
    await until("document.querySelector('#rehearsalDock').dataset.running==='true' && !document.querySelector('#dialog').open");
    await answer(9,503);await until("document.querySelector('#rehearsalDockBody [role=alert]')?.textContent.includes('HTTP 503')");
    assert.equal((await savedData()).planDraft.outline.cards.length,1);
    passed('从已有导演单进入排演会显示拍摄阶段；排演接口失败仍可保留已审导演单。');
    await until("document.querySelector('#rehearsalDockBody button.lime')?.textContent==='继续未完成的排演'");
    await browser.send('Page.reload',{ignoreCache:true});
    await until("document.querySelector('#split')?.textContent==='继续未完成的排演' && document.querySelector('#scriptNext')?.textContent.includes('HTTP 503')");
    assert.equal(provider.requests.length,9);
    passed('失败时显示可继续排演的入口，刷新后保留实际错误原因，不自动重发模型请求。');
    assert.deepEqual(errors,[]);
  } finally{
    if(out){await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'用户链路验收.txt'),log.join('\n')+'\n');}
    await provider.close();
  }
};

module.exports.gatedProvider=gatedProvider;
module.exports.examples={beat,card,first,audit,directionFor,finalReview};
