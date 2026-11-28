const {chromium}=require('../desktop/node_modules/playwright');
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('child_process');
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'stagecut-takes-'));
 const server=spawn(process.env.PYTHON_BIN||'python3',['-u','-c','from server import *; s=ThreadingHTTPServer(("127.0.0.1",0),Handler);print(s.server_port);s.serve_forever()'],{cwd:path.join(__dirname,'..','程序'),env:{...process.env,STAGECUT_DATA_DIR:tmp,STAGECUT_SETTINGS_DIR:tmp}});
 server.stderr.on('data',d=>console.error(d.toString()));
 const port=await new Promise((res,rej)=>{server.stdout.once('data',d=>res(d.toString().trim()));server.once('exit',()=>rej(Error('服务退出')));});
 const origin='http://127.0.0.1:'+port;
 let browser;try{
 browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:1024,height:700}});
 page.on('pageerror',e=>console.error('PAGE',e.message));
 await page.goto(origin+'/?editor=1&page=generation');
 await page.waitForSelector('#generationTakes',{timeout:10000});
 const read=()=>page.evaluate(()=>({id:stagecut.project.shots[stagecut.current].id,takes:stagecut.project.generationTakes}));
 const {id}=await read(), dlg=page.locator('dialog.shotTakes');
 await page.locator('#generationTakes').click();
 assert(await dlg.isVisible());
 const manifest=dlg.locator('input[accept*="application/json"]'),revision='a'.repeat(64);
 async function loadManifest(shotId){await manifest.setInputFiles({name:'manifest.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
  format:'stagecut-generation/1',shotId,revision,sourceRevision:'b'.repeat(64)
 }))});}
 await loadManifest('另一个镜头');await dlg.getByRole('status').filter({hasText:'不匹配'}).waitFor();
 await loadManifest(id);await dlg.getByRole('status').filter({hasText:'已选中镜头包版本'}).waitFor();
 const added=[];
 for(const color of ['red','blue']){
   const name=path.join(tmp,'外部候选-'+color+'.mp4');
   execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c='+color+':s=320x180:r=24','-c:v','libx264','-pix_fmt','yuv420p','-t','1.2',name]);
   added.push(name);
 }
 await dlg.locator('input[type=file][multiple]').setInputFiles(added);
 await page.waitForFunction(()=>Object.values(stagecut.project.generationTakes||{})[0]?.length===2);
 await page.waitForFunction(()=>document.querySelector('dialog.shotTakes video[controls]')?.readyState>=2);
 const loaded=await read();assert.equal(loaded.takes[id].length,2);
 let url='/take-media/'+loaded.takes[id][0].media;
 assert.equal(loaded.takes[id][0].revision,revision);
 const range=await fetch(origin+url,{headers:{Range:'bytes=5-14'}});assert.equal(range.status,206);assert.equal((await range.arrayBuffer()).byteLength,10);
 const invalid=await fetch(origin+url,{headers:{Range:'bytes=-0'}});assert.equal(invalid.status,416);
 await dlg.locator('input[multiple]').setInputFiles([added[0]]);
 await page.waitForFunction(()=>document.querySelector('.shotTakes [role=status]')?.textContent.includes('重复'));
 await dlg.getByLabel('对比候选').selectOption('0');
 await dlg.locator('video[controls]').evaluate(v=>{v.currentTime=.5;});
 await page.waitForTimeout(150);
 const canvas=dlg.locator('canvas');assert.equal(await canvas.count(),1);
 await page.setViewportSize({width:390,height:844});
 assert(await dlg.evaluate(e=>e.scrollWidth<=e.clientWidth+2));
 await dlg.getByRole('button',{name:'关闭',exact:true}).click();
 await page.reload();
 await page.locator('#generationTakes').click();await page.waitForFunction(()=>document.querySelector('.shotTakes video[controls]')?.readyState>=2);
 assert.equal((await read()).takes[id].length,2);await dlg.getByRole('button',{name:'关闭',exact:true}).click();
 await page.locator('#generationShot').selectOption({index:1});await page.locator('#generationTakes').click();
 assert.equal(await dlg.locator('video[controls]').isVisible(),false);await dlg.getByRole('button',{name:'关闭',exact:true}).click();
 await page.locator('#generationShot').selectOption({value:id});await page.locator('#generationTakes').click();
 await dlg.getByRole('button',{name:'移除此候选'}).click();await dlg.getByRole('button',{name:'确认从本镜移除'}).click();
 await page.waitForFunction(()=>Object.values(stagecut.project.generationTakes)[0].length===1);
 console.log('通过：两个真实 MP4 导入、解码、同步比较、HTTP Range、重复跳过、切镜隔离、刷新重开、二次确认移除、390px 窄屏。');
 }finally{await browser?.close();const stopped=new Promise(resolve=>server.once('exit',resolve));server.kill();await stopped;
  fs.rmSync(tmp,{force:true,recursive:true,maxRetries:4,retryDelay:100});}
})().catch(e=>{console.error(e);process.exitCode=1;});
