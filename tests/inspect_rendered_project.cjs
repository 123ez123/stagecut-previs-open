// 在独立临时 Chrome 页面读取实际工程；不会打开或写入用户项目库。
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const program=path.resolve(__dirname,'..','程序'),esbuild=require(path.join(program,'node_modules/esbuild'));
const projects=process.argv.slice(2);
if(!projects.length)throw Error('请传入至少一个可编辑工程 JSON 路径。');
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'stagecut-audit-'));
const chrome=process.env.CHROME_BIN||(process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'chromium');
try{
 const js=esbuild.buildSync({stdin:{contents:"import {inspect} from './qa.js';import {Stage} from './stage.js';window.run=p=>{const stage=new Stage(document.createElement('div'),{offscreen:true});try{return inspect(p,stage)}finally{stage.dispose()}};",resolveDir:program},bundle:true,minify:true,write:false}).outputFiles[0].text;
 fs.writeFileSync(path.join(folder,'inspect.js'),js);
 for(const file of projects){
  const project=JSON.parse(fs.readFileSync(file,'utf8'));
  // JSON 以文件内编码保存，避免剧本文字被 HTML 解析为标签，工程仅在当前页面存在。
  fs.writeFileSync(path.join(folder,'project.js'),'window.project='+JSON.stringify(project));
  fs.writeFileSync(path.join(folder,'index.html'),'<!doctype html><meta charset="utf-8"><body><pre id="output"></pre><script src="project.js"></script><script src="inspect.js"></script><script>try{output.textContent=JSON.stringify({issues:run(project)});}catch(e){output.textContent=JSON.stringify({error:e.stack})}</script>');
  const result=spawnSync(chrome,['--headless','--disable-background-networking','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--user-data-dir='+path.join(folder,'chrome'),'--dump-dom','file://'+path.join(folder,'index.html')],{encoding:'utf8',maxBuffer:20_000_000,timeout:90000});
  if(result.error||result.status!==0)throw result.error||Error(result.stderr.slice(-1500));
  const match=result.stdout.match(/<pre id="output">([\s\S]*?)<\/pre>/);if(!match)throw Error('未取得浏览器检查记录');
  const report=JSON.parse(match[1].replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&'));
  if(report.error)throw Error(report.error);
  console.log(JSON.stringify({file,shots:project.shots.length,legacy:report.issues.filter(r=>!r.code).length,issues:report.issues.filter(r=>r.code)},null,2));
 }
}finally{fs.rmSync(folder,{force:true,recursive:true,maxRetries:3,retryDelay:100});}
