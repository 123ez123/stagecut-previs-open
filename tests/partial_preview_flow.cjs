// 对已完成但尚未合并的镜头，直接用实际排镜页核对可读、可播放与只读保护。
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');

async function checkStage({browser,available,missing,expectedLast,comparePictures=false,editableTitle}){
  const {until,evaluate,click,send}=browser;
  const ready=`document.querySelector('#partialStage')?.offsetHeight>0 && document.querySelectorAll('#partialRail button[data-card-id]').length===${available.length}`;
  const openPreview=async()=>{
    if(editableTitle){
      await until("document.querySelector('#partialSwitch')?.offsetHeight>0",'已有正式镜头在排镜页优先显示');
      assert.equal(await evaluate("document.querySelector('#partialStage').hidden"),true);
      assert((await evaluate("document.querySelector('#rail').innerText")).includes(editableTitle));
      await click('#partialSwitch');
    }
    await until(ready,'排镜页出现已校验镜头');
  };
  await openPreview();
  const states=await evaluate(`Array.from(document.querySelectorAll('#partialRail button[data-card-id]'),el=>el.dataset.cardId)`);
  assert.deepEqual(states,available,'跳过未完成的缺口后，可播镜头仍按导演单原序排列');
  const gaps=await evaluate("Array.from(document.querySelectorAll('#partialRail [data-missing]'),el=>el.textContent+' '+el.getAttribute('aria-label')+' '+el.dataset.missing+' '+el.dataset.cardId).join(' ')");
  for(const id of missing)assert(gaps.includes(id),'缺镜应有可读标记 '+id);
  if(!editableTitle)assert.equal(await evaluate("document.querySelector('#export').disabled"),true,'未完成的作品应保持禁用正式导出');
  for(const [width,height] of [[1360,860],[1024,700],[390,844]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await until("document.querySelector('#partialPlay').getBoundingClientRect().width>0");
    const rect=await evaluate(`(()=>{const r=document.querySelector('#partialStage').getBoundingClientRect();return {left:r.left,right:r.right,viewport:innerWidth};})()`);
    assert(rect.left>=-1&&rect.right<=rect.viewport+1,JSON.stringify(rect));
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1360,height:860,deviceScaleFactor:1,mobile:false});
  const frameImage=async()=>{
    // 直接截取用户看见的三维预览画布，文字或时间码变化不会使同一张空画面蒙混过关。
    const clip=await evaluate(`(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const canvas=document.querySelector('#partialStage canvas'),b=canvas.getBoundingClientRect();
      return {x:b.x,y:b.y,width:b.width,height:b.height,scale:0.5};})()`);
    assert(clip.width>200 && clip.height>100,'预览画布应可见');
    return (await send('Page.captureScreenshot',{format:'jpeg',quality:85,clip})).data;
  };
  if(available.length>1){
    await click('#partialRail button[data-card-id="'+available[0]+'"]');
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    await until(`document.querySelector('#partialRail button[aria-pressed=true]').dataset.cardId===${JSON.stringify(available[1])}`,'按方向键切到下一支已完成镜头');
    const rail=await evaluate(`(()=>{const r=document.querySelector('#partialRail'),b=r.getBoundingClientRect();return {scroll:r.scrollLeft,max:r.scrollWidth-r.clientWidth,x:b.x+b.width/2,y:b.y+b.height/2};})()`);
    if(rail.max-rail.scroll>20){
      await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:rail.x,y:rail.y,deltaX:0,deltaY:240});
      await until(`document.querySelector('#partialRail').scrollLeft>${rail.scroll}`,'普通鼠标滚轮可浏览后续镜头卡');
    }
  }
  const captureDir=process.env.STAGECUT_QA_CAPTURE_FRAMES;
  if(captureDir){
    await fs.mkdir(captureDir,{recursive:true});
    for(const id of available){
      await click('#partialRail button[data-card-id="'+id+'"]');
      await fs.writeFile(path.join(captureDir,id+'.jpg'),Buffer.from(await frameImage(),'base64'));
      // 除入画外抽看动作中途与收尾，低机位空镜不能用首帧是否出现人物来判定。
      const span=await evaluate(`(()=>{const s=document.querySelector('#partialSeek'),b=s.getBoundingClientRect(),active=document.querySelector('#partialRail [aria-pressed=true]');
        return {start:+s.value,max:+s.max,frames:Math.round(24*Number(active.title.match(/([\\d.]+) 秒$/)[1])),left:b.left+8,width:b.width-16,y:b.top+b.height/2};})()`);
      for(const part of [0.5,0.95]){
        const x=span.left+span.width*(span.start+(span.frames-1)*part)/span.max;
        for(const [type,buttons] of [['mousePressed',1],['mouseReleased',0]])await send('Input.dispatchMouseEvent',{type,button:'left',buttons,x,y:span.y,clickCount:1});
        await fs.writeFile(path.join(captureDir,id+'-'+Math.round(part*100)+'.jpg'),Buffer.from(await frameImage(),'base64'));
      }
    }
  }
  let firstImage;
  if(comparePictures){
    await click('#partialRail button[data-card-id="'+available[0]+'"]');
    firstImage=await frameImage();
  }
  const last=available.at(-1);
  await click('#partialRail button[data-card-id="'+last+'"]');
  await until(`document.querySelector('#partialTitle').textContent.includes(${JSON.stringify(expectedLast||last)})`,'点最末已完成镜即可核对构图');
  if(comparePictures)assert.notEqual(await frameImage(),firstImage,'不同构图应实际显示不同画面');
  const space=async()=>{
    for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:' ',code:'Space',windowsVirtualKeyCode:32});
  };
  await space();
  const before=await evaluate("document.querySelector('#partialTime').textContent");
  await until(`document.querySelector('#partialTime').textContent!==${JSON.stringify(before)}`,'预览时间码在向前走');
  await space();
  assert.equal(await evaluate("document.querySelector('#partialPlay').getAttribute('aria-pressed')"),'false');
  const out=process.env.STAGECUT_QA_ARTIFACTS;
  if(out){
    const chosen=available[Math.min(3,available.length-1)];
    await click('#partialRail button[data-card-id="'+chosen+'"]');
    await fs.mkdir(out,{recursive:true});
    const screenshot=await send('Page.captureScreenshot',{format:'png'});
    await fs.writeFile(path.join(out,'已恢复镜头预览.png'),Buffer.from(screenshot.data,'base64'));
  }
  if(editableTitle){
    await click('#partialBack');
    await until("document.querySelector('#partialStage').hidden",'返回用户自己的正式画面');
  }
  await send('Page.reload',{ignoreCache:true});
  await openPreview();
  await click('#nav button[data-page=script]');
  await until("document.querySelector('#scriptInput')?.offsetHeight>0",'可从预览切回剧本');
  await click('#nav button[data-page=stage]');
  if(editableTitle && await evaluate("document.querySelector('#partialStage').hidden"))await openPreview();
  else await until(ready,'从剧本返回排镜仍可观看');
}

// 可选：对用户提供的旧版失败任务做迁移回归。只复制指定的样本工程到当前测试的独立数据目录。
async function checkCopy({origin,temporary,openBrowser,errors}){
  const root=process.env.STAGECUT_QA_PARTIAL_FIXTURE;
  if(!root)throw Error('通过 STAGECUT_QA_PARTIAL_FIXTURE 指定含 expected.json 与工程目录的隔离样本');
  const manifest=JSON.parse(await fs.readFile(path.join(root,'expected.json'),'utf8'));
  const {project,episode,available,missing,expectedLast}=manifest;
  assert(/^[a-f0-9]{32}$/.test(project)&&/^[a-f0-9]{32}$/.test(episode));
  const data=path.join(temporary,'data','工程');
  await fs.cp(path.join(root,'工程'),data,{recursive:true});
  const file=path.join(data,'项目库',project,episode+'.json');
  const original=JSON.parse(await fs.readFile(file,'utf8'));
  const browser=await openBrowser('partial-copy');
  await browser.send('Page.navigate',{url:origin+'/?'+new URLSearchParams({project,episode,page:'stage'})});
  await checkStage({browser,available,missing,expectedLast,comparePictures:manifest.comparePictures===true,editableTitle:manifest.editableTitle});
  assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')),original,'刷新和播放不得替换正式工程或增加其版本');
  assert.deepEqual(errors,[]);
  if(manifest.editableTitle)console.log('通过：已有人工剪辑优先打开，用户切入只读新版本后仍可点回原剪辑。');
  console.log('通过：隔离旧作品的 '+available.length+' 镜可从排镜页自动打开、切镜播放、刷新保留；'+missing.length+' 处缺镜可见，工程版本和镜头数据均保留。');
}
module.exports={checkStage,checkCopy};
