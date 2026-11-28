// 全部业务动作经工作台界面完成。两场戏的模拟模型允许第二场先返回，验证真实的并发计数。
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs/promises');
const path=require('node:path');
const {gatedProvider,examples}=require('./outline_browser_flow.cjs');

const scenes=['站台','值班室'];
const lines=['站台，阿宁抬头看表。','值班室，阿宁转向窗外。'];
const beats=scenes.map((scene,i)=>({...examples.beat,scene,source:'@'+(i+1),change:lines[i]}));
const cards=scenes.map((_,i)=>({...examples.card,beat:i+1,source:'@'+(i+1),purpose:lines[i],screen:{...examples.card.screen,evidence:'@'+(i+1),subject:'阿宁的眼睛',change:lines[i]}}));
const script=lines.join('\n');

function performed(index){
  const point={eye:{x:0,y:1.6,z:3},aim:{x:0,y:1.2,z:0},fov:45};
  return {title:'两地之间',roles:[{name:'阿宁',height:1.7,floating:false,lift:0,rule:''}],shots:[{
    scene:scenes[index],source:lines[index],title:index?'转向窗外':'抬头看表',focus:'阿宁',seconds:3,move:'固定',lens:'全景',
    intent:lines[index],entry:'人物站在原地',exit:'目光停住',startCamera:point,endCamera:point,directorId:index?'D002':'D001',
    perspective:beats[index].emotion,rhythm:{phase:'等待',signal:lines[index],carry:'视线'},beat:index+1,alsoCovers:[],
    viewChoice:'依附人物',viewSubject:'视线前方',targetActor:'',scale:'中景',angle:'平视',cut:'目光停住',performance:'停住',
    support:'平稳',settleSeconds:.3,event:[],dialogue:[],reactionDelay:0,prop:null,actions:[{
      actor:'阿宁',action:'停留',x0:0,z0:0,x1:0,z1:0,yaw0:0,yaw1:0,scale0:1,scale1:1,poseCues:[],teleport:null,elastic:null,
      jumpHeight:0,ground0:0,ground1:0,look0:0,look1:0,pitch0:0,pitch1:0,lean0:0,lean1:0,bank0:0,bank1:0,
    }],
  }]};
}

module.exports=async function rehearsalFlow({origin,temporary,waitFor,errors,openBrowser,partialOnly=false}){
  const provider=await gatedProvider(),out=process.env.STAGECUT_QA_ARTIFACTS,report=[];
  let browser=await openBrowser('rehearsal-start');
  const query=expression=>browser.evaluate(expression);
  const until=expression=>browser.until(expression);
  const click=selector=>browser.click(selector);
  const type=async(selector,text)=>{await click(selector);await browser.send('Input.insertText',{text});};
  const pass=message=>{report.push(message);console.log('通过：'+message);};
  async function shot(filename){
    if(!out)return;
    await fs.mkdir(out,{recursive:true});
    const snap=await browser.send('Page.captureScreenshot',{format:'png'});
    await fs.writeFile(path.join(out,filename+'.png'),Buffer.from(snap.data,'base64'));
  }
  const promptName=async name=>{
    await until("document.activeElement.matches('#dlgBody form input')");
    await browser.send('Input.insertText',{text:name});await click('#dlgBody form button');
    await until("!document.querySelector('#dialog').open");
  };
  const watchSubmission=async()=>browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`
    const original=window.fetch.bind(window);
    window.fetch=async(url,options)=>{
      if(new URL(url,location.href).pathname==='/api/split'){
        sessionStorage.setItem('qaSplitCount',String(Number(sessionStorage.getItem('qaSplitCount'))+1));
      }
      return original(url,options);
    };`});
  const apiCount=()=>query("Number(sessionStorage.getItem('qaSplitCount'))");
  const metric=()=>query("(()=>{const el=document.querySelector('#taskProgress');return el&&[el.getAttribute('value'),el.getAttribute('max')];})()");
  async function geometry(){
    const bounds=await query(`(()=>{const s=document.querySelector('#taskTime'),bar=document.querySelector('#taskProgress'),dialog=document.querySelector('#rehearsalDock');
      const container=document.querySelector('#dialog[open]')||(!dialog.hidden?dialog:null);
      if(!s||!bar||!container)return null;
      const t=s.getBoundingClientRect(),b=bar.getBoundingClientRect(),d=container.getBoundingClientRect();
      return {text:s.textContent.trim(),above:t.bottom<=b.top+1,left:d.left,right:d.right,width:innerWidth,
        visible:b.width>0&&b.height>0,label:bar.getAttribute('aria-label')||bar.getAttribute('aria-labelledby'),live:s.getAttribute('role')||s.getAttribute('aria-live')};})()`);
    assert(bounds?.above&&bounds.visible&&bounds.left>=0&&bounds.right<=bounds.width+1,JSON.stringify(bounds));
    assert(bounds.text&&bounds.label&&bounds.live,'当前状态与进度条需要可读名称和状态通告');
  }
  try{
    await watchSubmission();
    await browser.send('Page.navigate',{url:origin+'/?settings=1'});
    await until("document.querySelector('#aiSettingsDialog')?.open && !document.querySelector('#aiProvider').disabled");
    await query("const s=document.querySelector('#aiProvider');s.value='compatible';s.dispatchEvent(new Event('change',{bubbles:true}))");
    await type('#aiBaseUrl',provider.url);await type('#aiModel','rehearsal-test');await click('#aiSave');
    await until("document.querySelector('#aiSettingsStatus').textContent.includes('已保存')");await click('#aiClose');
    await click('.createTile');await promptName('排演进度验收');
    await click('.libBar button[aria-label="＋ 新建作品"]');await promptName('两地之间');
    await until("document.querySelector('#scriptInput')?.offsetHeight>0");
    const url=await query('location.href'),ids=new URL(url).searchParams;
    const file=path.join(temporary,'data','工程','项目库',ids.get('project'),ids.get('episode')+'.json');
    const readProject=async()=>JSON.parse(await fs.readFile(file,'utf8')).data;
    await type('#scriptInput',script);await click('#planShots');
    // 第一阶段由正式服务分批、校验并保存，模拟模型按实际请求的结构答复。
    let outlineHasWaitingBar;
    for(let n=0;n<6;n++){
      const item=await waitFor(()=>provider.requests[n]?.finish&&provider.requests[n],'第一阶段模型请求');
      if(n===0){
        await until("document.querySelector('#outlineStatus')?.innerText.includes('剧情节拍')");
        outlineHasWaitingBar=await query("!!document.querySelector('#outlineStatus progress')");
      }
      item.finish(item.fields.beats?{...examples.first,beats}:item.fields.paceBeats?examples.directionFor(beats):item.fields.peakShots?examples.finalReview("D002"):item.fields.cards?{cards}:examples.audit);
    }
    await until("document.querySelectorAll('.directionCard').length===2 && !document.querySelector('#split').disabled");
    assert.equal((await readProject()).planDraft.outline.cards.length,2);
    await click('#split');
    await waitFor(()=>provider.requests.length===8,'两个场次分别进入模型等待');
    assert.equal(await apiCount(),1);
    const key=row=>JSON.parse(row.prompt.split('\n本批导演单：').at(-1))[0].id;
    const batches=Object.fromEntries(provider.requests.slice(6,8).map(row=>[key(row),row]));
    assert.deepEqual(Object.keys(batches).sort(),['D001','D002']);
    await until("!document.querySelector('#rehearsalDock').hidden && document.querySelector('#taskTime')?.innerText");
    if(!await query("!!document.querySelector('#taskProgress')")){
      await shot('00-旧版排演弹窗');
      throw Error('排演已提交两组模型请求，任务面板却没有分组进度控件。页面文字：'+await query("document.querySelector('#rehearsalDockBody').innerText"));
    }
    assert(outlineHasWaitingBar,'拆镜阶段也要有可见进度条');
    await until("document.querySelector('#taskCount')?.innerText.includes('2')");
    await geometry();assert.deepEqual(await metric(),['0','2']);
    await until("document.querySelector('#taskTimingHost summary')?.textContent==='耗时明细'");
    assert.equal(await query("document.querySelector('#taskTimingHost details').open"),false);
    await click('#taskTimingHost summary');
    await until("document.querySelector('#taskTimingHost details').innerText.includes('等待 AI 回复')");
    await until("document.querySelector('#taskTimingHost details dd:last-child') && [...document.querySelectorAll('#taskTimingHost dl>div')].some(el=>el.innerText.includes('等待 AI 回复') && !el.lastChild.textContent.includes('不足'))");
    assert.equal(await query("document.querySelector('#taskTimingHost details').open"),true);
    await click('#taskTimingHost summary');
    pass('用户点开耗时明细后看见实际 AI 等待秒数；连续轮询保持面板展开，再点可收起。');
    await shot('01-两组排演等待');
    await click('#rehearsalDockToggle');
    assert.equal(await query("document.querySelector('#rehearsalDockToggle').getAttribute('aria-expanded')"),'false');
    await click('#scriptInput');
    assert.equal(await query("document.activeElement.id"),'scriptInput');
    assert.equal(await apiCount(),1);
    await click('#rehearsalDockToggle');
    batches.D002.finish(performed(1));
    await until("document.querySelector('#taskProgress')?.value===1 && document.querySelector('#taskProgress')?.max===2");
    assert.equal((await readProject()).shots.length,1,'占位镜不能被尚未完成的排演覆盖');
    if(partialOnly){
      const {checkStage} = require('./partial_preview_flow.cjs');
      const draftBefore=await readProject();
      await click('#rehearsalDockBody button[data-partial-preview]');
      await until("document.querySelector('#partialRail button[data-card-id=D002]')?.offsetHeight>0 && !document.querySelector('#dialog').open");
      assert.equal(await apiCount(),1,'边排演边看已完成画面，无需重新下单');
      assert.equal(await query("document.querySelector('#partialResume').textContent"),'查看排演进度');
      batches.D001.finish(503);
      await until("document.querySelector('#partialResume').textContent==='继续未完成的排演'");
      await checkStage({browser,available:['D002'],missing:['D001'],expectedLast:'转向窗外'});
      assert.deepEqual(await readProject(),draftBefore,'预览、切镜、播放、刷新不能改写正式工程');
      assert.equal(provider.requests.length,8,'读旧镜头不能新增模型调用');
      assert.equal(await apiCount(),1,'读旧镜头不能启动第二个排演任务');
      assert.deepEqual(errors,[]);
      pass('首镜失败、第二镜先完成，用户可直接播放第二镜；缺口保留。刷新后仍在，正式工程与模型请求数保持。');
      return;
    }
    for(const [width,height] of [[1360,860],[1024,700],[390,844]]){
      await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await geometry();if(width!==1024)await shot('02-已完成一组-'+width);
    }
    pass('两场并行，第二场先完成。三个屏宽均显示进度条上方的中文状态，计数从0/2走到1/2。');
    await browser.send('Network.enable');
    await browser.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await until("document.querySelector('#reconnectTask')?.offsetHeight>0 && document.querySelector('#taskConnection')?.innerText");
    assert((await query("document.querySelector('#taskTime').textContent")).includes('连接'));
    await shot('03-临时断线');
    await browser.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await click('#reconnectTask');
    await until("document.querySelector('#reconnectTask')?.offsetHeight===0 && document.querySelector('#taskProgress')?.value===1");
    assert.equal(await apiCount(),1);assert.equal(provider.requests.length,8);
    pass('鼠标点击重新连接后保留已完成的那一组，未追加排演或模型请求。');
    await click('.taskBackground');
    try{
      await until("!location.search.includes('episode=') && !!document.querySelector('.episodeRow a')");
    }catch(error){
      await shot('排演返回故障');throw Error(error.message+' · '+await query("location.search+' '+(document.querySelector('.library')?.innerText||'')"));
    }
    await click('.episodeRow a');
    await until("!document.querySelector('#rehearsalDock').hidden && document.querySelector('#taskProgress')?.value===1");
    assert.equal(await apiCount(),1);assert.equal(provider.requests.length,8);
    pass('排演中点返回项目，再从作品列表重新进入，自动恢复到1/2镜，模型请求数保持。');
    await browser.send('Page.reload',{ignoreCache:true});
    await until("!document.querySelector('#rehearsalDock').hidden && document.querySelector('#taskProgress')?.value===1");
    assert.equal(await apiCount(),1);
    await browser.close(); browser=await openBrowser('rehearsal-return');await watchSubmission();
    await browser.send('Page.navigate',{url});
    await until("!document.querySelector('#rehearsalDock').hidden && document.querySelector('#taskProgress')?.value===1");
    assert.equal(await apiCount(),0);assert.equal(provider.requests.length,8);
    pass('刷新和用全新浏览器打开同一作品，自动接回同一次排演，进度仍为1/2。');
    await browser.close();browser=null;
    batches.D001.finish(performed(0));
    // 最后一批在所有网页关闭后返回。先查这次任务的落盘结果，再让新浏览器核验并写回作品。
    const jobs=path.join(temporary,'data','工程','.排演任务');
    await waitFor(async()=>{
      const names=(await fs.readdir(jobs)).filter(name=>name.endsWith('.json'));
      if(names.length!==1)return false;
      const job=JSON.parse(await fs.readFile(path.join(jobs,names[0]),'utf8'));
      return job.state==='done' && job.value?.shots?.length===2;
    },'网页关闭期间最终排演结果保存',15000);
    browser=await openBrowser('rehearsal-finish');await watchSubmission();
    // 第一次提交确实写入真实工程，只让页面错过回执，检验重复确认会读取同一份存档。
    await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const fetchBeforeLoss=window.fetch.bind(window);window.qaCommits=[];
      window.fetch=async(url,options)=>{
        const response=await fetchBeforeLoss(url,options);
        if(new URL(url,location.href).pathname==='/api/rehearsal-commit' && response.ok){
          const saved=await response.clone().json();
          window.qaCommits.push({job:JSON.parse(options.body).job,revision:saved.revision});
          if(window.qaCommits.length===1)throw new TypeError('验收模拟：已写入作品，回执断开');
        }
        return response;
      };`});
    await browser.send('Page.navigate',{url});
    await until("document.querySelector('#taskTime')?.innerText.includes('重新确认保存')");
    await shot('03b-恢复丢失的保存回执');
    await waitFor(async()=>{const p=await readProject();return p.shots.length===2&&p.shots.every(s=>s.frames===72);},'保存两镜各72帧',15000);
    await until("document.querySelector('#rehearsalDock').hidden && document.querySelector('#status').textContent.includes('已保存')");
    assert.equal(await apiCount(),0);
    const commits=await query('window.qaCommits');assert.equal(commits.length,2);
    assert(commits[0].job&&Number.isInteger(commits[0].revision));assert.deepEqual(commits[0],commits[1]);
    assert.equal((await fs.readdir(jobs)).filter(name=>name.endsWith('.json')).length,1);
    pass('模拟第一次保存成功但回执丢失，页面明确提示重新确认，两次请求得到相同任务号和工程版本；唯一任务保留。');
    const saved=await readProject();
    assert.deepEqual(saved.shots.map(s=>s.name),['抬头看表','转向窗外']);
    assert.equal(saved.planDraft.outline.cards.length,2);
    assert(saved.rehearsalTiming.rows.some(r=>r.id==='waiting'&&r.seconds>=1));
    await until("document.querySelector('#planSheet details.taskTiming summary')?.textContent==='上次排演耗时'");
    pass('网页重开后，已保存的导演单可回看上次排演耗时。');
    await click('#nav button[data-page=stage]');await until("document.querySelector('#play')?.offsetHeight>0");
    await click('#rail .clip[aria-label="S002 转向窗外"]');
    await until("stagecut.current===1",'排演成功后可以直接点击第二镜');
    await click('#previous');
    await click('#play');await until("document.querySelector('#time').textContent.startsWith('00:01')");
    await shot('04-排演后播放');
    assert.equal(provider.requests.length,8);
    pass('所有窗口关闭时后台完成最后一组；新浏览器重开后导演单保留，实际排演得到两镜144帧。镜序与剧本一致。进入排镜页播放，时间码越过第一秒。');
    if((await query("document.querySelector('#play').textContent"))!=='▶')await click('#play');
    await click('[data-tab=roles]');
    const panel=await query("(()=>{const r=document.querySelector('#inspector').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()");
    await browser.send('Input.dispatchMouseEvent',{type:'mouseWheel',deltaX:0,deltaY:800,...panel});
    await type('#rule','阿宁在两镜都保持站立。');
    await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    await click('#applyRule');
    const extra=await waitFor(()=>provider.requests[8]?.finish&&provider.requests[8],'全片角色设定的模型请求');
    await until("document.querySelector('#taskTime')?.innerText.includes('核对角色')");
    await geometry();
    assert.equal((await metric())[0],null,'单次模型请求没有可靠的完成比例，应保留不定进度条');
    await shot('05-等待单次模型回应');
    extra.finish(503);
    await until("document.querySelector('#dlgTitle').textContent==='操作未完成'");
    assert((await query("document.querySelector('#dlgBody').innerText")).includes('503'));
    assert.deepEqual((await readProject()).shots.map(s=>s.name),['抬头看表','转向窗外']);
    pass('应用角色设定时，可读状态位于不定进度条上方；模拟模型返回503，界面给出错误，原作品保留。');
    await click('#dismiss');await click('#export');
    await waitFor(()=>query(`(()=>{const b=document.querySelector('#dlgBody progress');return b?.max===144&&b.value>0&&b.value<b.max;})()`),'导出已接收部分帧',90000);
    const exportGeometry=await query(`(()=>{const b=document.querySelector('#dlgBody progress'),t=document.querySelector('#dlgBody [role=status],#exportInfo');return {above:t.getBoundingClientRect().bottom<=b.getBoundingClientRect().top+1,text:t.textContent,frame:b.value};})()`);
    assert(exportGeometry.above&&exportGeometry.text.trim()&&exportGeometry.frame>=1);
    await shot('06-按帧导出');
    const envelope=await waitFor(()=>query(`(()=>{const title=document.querySelector('#taskTime')?.textContent;
      if(title?.includes('合成预览视频')){
        const time=document.querySelector('#taskTime'),bar=document.querySelector('#taskProgress');
        return {indeterminate:!bar.hasAttribute('value'),textAbove:time.getBoundingClientRect().bottom<=bar.getBoundingClientRect().top+1,
          detail:document.querySelector('#taskDetail').textContent};
      }
      return document.querySelector('#dlgTitle').textContent==='参考包已导出'?{done:true}:null;
    })()`),'渲染结束后显示封装或已完成',90000);
    if(!envelope.done){
      assert(envelope.indeterminate&&envelope.textAbove,'编码完成前应显示状态，避免显示虚假的100%');
      assert(envelope.detail.includes('144 帧'));
    }
    await waitFor(()=>query("document.querySelector('#dlgTitle').textContent==='参考包已导出'"),'完成可用参考包',120000);
    const folders=await fs.readdir(path.join(temporary,'export'),{withFileTypes:true});
    const folder=folders.find(f=>f.isDirectory()&&!f.name.startsWith('.'));
    assert(folder,'正式完成后才会出现导出文件夹');
    const pack=path.join(temporary,'export',folder.name);
    const movie=path.join(pack,'全片预览.mp4');
    const media=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=nb_frames,r_frame_rate,duration','-of','json',movie],{encoding:'utf8'}));
    assert.equal(Number(media.streams[0].nb_frames),144);
    assert.equal(media.streams[0].r_frame_rate,'24/1');
    assert.equal(Number(media.streams[0].duration),6);
    assert((await fs.readFile(path.join(pack,'时间线.xml'),'utf8')).includes('<duration>144</duration>'));
    pass('从工作台导出两镜，实际帧数推进。'+(envelope.done?'封装在本次页面轮询间隔内完成。':'封装阶段切换为等待状态。')+'ffprobe核实成片6秒、24fps、144帧，剪辑XML为144帧。');
    assert.deepEqual(errors,[]);
  } catch(error){
    if(browser){
      await shot('验收中断的界面').catch(()=>{});
      const visible=await query("document.querySelector('#dialog').open?document.querySelector('#dialog').innerText:document.querySelector('#rehearsalDockBody').innerText+' '+document.querySelector('#status').innerText").catch(()=>'');
      if(visible)error.message+='。页面显示 '+visible.trim().slice(0,400);
    }
    throw error;
  } finally{
    if(out){await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'排演验收.txt'),report.join('\n')+'\n');}
    await provider.close();
  }
};
