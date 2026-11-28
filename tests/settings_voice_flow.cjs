// 只把外部服务的迟到回复和失败替换为本机响应。设置页、试音页均使用正式界面。
const assert=require('node:assert/strict');
const http=require('node:http');
module.exports=async function settingsVoiceFlow({origin,browser,waitFor}){
  const {send,evaluate,until,click}=browser;
  const held={};let castReleased=false;
  const proxy=http.createServer(async(req,res)=>{
    const reply=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
    if(req.url==='/api/ai-test'||req.url==='/api/mm-voice'){
      held[req.url]=reply;return;
    }
    if(req.url==='/api/mm-cast'){reply({job:'test-cast'});return;}
    if(req.url==='/api/task/test-cast'){
      reply(castReleased?{state:'done',value:{age:'儿童',gender:'女',voice:'test-voice'}}:
        {state:'working',progress:{detail:'本机 Codex 已建立会话'}});return;
    }
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const upstream=await fetch(origin+req.url,{method:req.method,body:req.method==='POST'?Buffer.concat(chunks):undefined,
      headers:{'Content-Type':'application/json','X-Studio-Token':req.headers['x-studio-token']||''}});
    if(req.url==='/api/mm-info'){reply({...await upstream.json(),configured:true});return;}
    res.writeHead(upstream.status,{'Content-Type':upstream.headers.get('Content-Type')});res.end(Buffer.from(await upstream.arrayBuffer()));
  });
  await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
  const root='http://127.0.0.1:'+proxy.address().port;
  async function check(text,bar,word){
    await until(`document.querySelector('${text}')?.textContent.includes(${JSON.stringify(word)})`);
    const positions=await evaluate(`(()=>{const s=document.querySelector('${text}'),p=document.querySelector('${bar}');return {text:s.getBoundingClientRect().bottom,bar:p.getBoundingClientRect().top,width:p.getBoundingClientRect().width,value:p.hasAttribute('value')}})()`);
    assert(positions.width>5 && positions.text<=positions.bar+1 && !positions.value,JSON.stringify(positions));
  }
  try{
    await send('Page.navigate',{url:root+'/?settings=1'});
    await until("document.querySelector('#aiSettingsDialog')?.open && !document.querySelector('#aiFields').disabled");
    await click('#aiTest');await waitFor(()=>held['/api/ai-test'],'开始连接测试');
    await check('#aiSettingsStatus','#aiSettingsProgress','等待本机 Codex');
    held['/api/ai-test']({error:'模拟测试连接超时'},503);
    await until("document.querySelector('#aiSettingsStatus').textContent.includes('模拟测试连接超时') && document.querySelector('#aiSettingsProgress').hidden && !document.querySelector('#aiTest').disabled");
    await click('#aiClose');
    await send('Page.navigate',{url:root+'/minimax'});
    await until("document.querySelector('#go') && !document.querySelector('#go').disabled");
    await click('#go');await check('#status','#voiceProgress','本机 Codex 已建立会话');
    castReleased=true;await waitFor(()=>held['/api/mm-voice'],'实际操作进入合成阶段');
    await check('#status','#voiceProgress','等待 MiniMax');
    held['/api/mm-voice']({error:'模拟配音余额不足'},400);
    await until("document.querySelector('#status').textContent.includes('余额不足') && document.querySelector('#voiceProgress').hidden && !document.querySelector('#go').disabled");
    await click('#cast');await until("document.querySelector('#status').textContent.includes('已选好') && document.querySelector('#voiceProgress').hidden");
    console.log('通过：工作台连接测试、试音选角与合成的真实界面均在条上显示状态，延迟时不定进度条可见，成功或失败后收条、恢复操作。');
  }finally{
    proxy.closeAllConnections();await new Promise(resolve=>proxy.close(resolve));
  }
};
