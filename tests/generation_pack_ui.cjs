const {chromium}=require('../desktop/node_modules/playwright');
const {build}=require('../程序/node_modules/esbuild');
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');

async function run(){
 const root=path.join(__dirname,'..','程序');
 const bundle=await build({entryPoints:[path.join(root,'generation-pack.js')],bundle:true,write:false,
  globalName:'packModule',loader:{'.css':'text'},format:'iife'});
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const page=await browser.newPage();await page.setContent('<main><div id="host"></div></main>');
  await page.addStyleTag({content:await fs.readFile(path.join(root,'style.css'),'utf8')});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAAcBtzsAAAAASUVORK5CYII=';
  const project={shots:[{id:'s1',frames:24,scene:'yard',actions:[{actor:'lin'}],dialogue:[
   {speaker:'林',text:'来。',frame:15,samples:48000,clip:'录音'}
  ]},{id:'s2',frames:24,scene:'yard',actions:[{actor:'lin'}]}],
  roles:[{id:'lin',name:'林'}],sets:[{id:'yard',name:'草地',assets:[{id:'yard-1',type:'image',name:'草地全景',data}]}]};
  await page.evaluate(project=>{
   window.mount=(settings={})=>packModule.mountGenerationPack(document.querySelector('#host'),{project,shot:project.shots[1],settings,
    onChange:next=>window.next=next,onExport:async options=>{window.exported=options;}
   });
   window.panel=mount();
  },project);
  await page.getByLabel('生成提示词').fill('延续上一镜的视线。');
  await page.getByText('参考图',{exact:true}).click();
  await page.getByLabel('场景 · 草地全景').check();
  await page.locator('input[type=file]').setInputFiles({name:'林.png',mimeType:'image/png',buffer:Buffer.from(data.split(',')[1],'base64')});
  await page.getByRole('button',{name:'移除 林.png'}).waitFor();
  await page.getByRole('button',{name:'导出镜头包'}).click();
  const sent=await page.evaluate(()=>window.exported);
  assert.equal(sent.includeDialogue,true,'上一镜延续的对白可附入此镜');assert.equal(sent.prompt,'延续上一镜的视线。');
  assert.deepEqual(sent.imageIds,['yard-1']);assert.equal(sent.references[0].targetId,'lin');
  await page.evaluate(()=>{panel.dispose();window.panel=mount(window.next);});
  assert.equal(await page.getByLabel('生成提示词').inputValue(),sent.prompt);
  await page.locator('summary').click();await page.getByRole('button',{name:'移除 林.png'}).click();
  assert.equal(await page.locator('.packUploads li').count(),0);
  await page.getByRole('button',{name:'恢复自动'}).click();await page.getByLabel('附对白音轨').uncheck();
  await page.getByRole('button',{name:'导出镜头包'}).click();
  assert.deepEqual(await page.evaluate(()=>window.exported),{prompt:'',includeDialogue:false,imageIds:['yard-1'],references:[]});
  for(const [width,height] of [[1440,900],[1024,700],[390,844]]){
   await page.setViewportSize({width,height});assert(await page.evaluate(()=>document.body.scrollWidth<=window.innerWidth));
  }
  await page.locator('input[type=file]').setInputFiles({name:'假图片.htm',mimeType:'text/html',buffer:Buffer.from('<p>text</p>')});
  await page.getByRole('status').filter({hasText:'PNG'}).waitFor();assert.equal(await page.locator('.packUploads li').count(),0);
  console.log('通过 · 提示词、已有场景图、角色图、跨镜对白、设置恢复、三种宽度和错误文件反馈');
 }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
