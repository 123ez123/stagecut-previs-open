const assert=require('node:assert/strict');

module.exports=async function({origin,browser,errors}){
 const {send,evaluate,until,click}=browser;
 const sources=await fetch(origin+'/api/cinema-sources').then(response=>response.json());
 assert.equal(new Set(sources.map(item=>item.id)).size,13);
 assert(sources.every(item=>item.title&&item.content.length>500));
 for(const route of ['/api/cinema-sources/LICENSE','/cinema_sources/SOURCE.txt','/api/cinema-sources/%2e%2e%2fserver.py']){
  assert.equal((await fetch(origin+route)).status,404);
 }
 // 首次请求模拟离线资料丢失，随后恢复真实本机接口，另在一段原文末尾加入 HTML 形状的字符串。
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{
  const original=fetch.bind(window); let attempts=0;
  window.fetch=async(url,...args)=>{
   if(url!=='/api/cinema-sources')return original(url,...args);
   if(++attempts===1)return Response.json({error:'测试读取失败'},{status:503});
   const data=await (await original(url,...args)).json();
   data[0].content+='\\n<img id="injectedSourceImage" src="/should-never-request">';return Response.json(data);
  };
 })()`});
 await send('Page.navigate',{url:origin+'/?demo=1'});
 await until("document.body.dataset.ready==='true'");
 await click('[data-page="script"]');
 await click('#cinemaLibraryEntry');
 await until("document.querySelector('.cinemaLibrary [role=alert]')");
 await click('.cinemaLibrary button');
 await until("document.querySelectorAll('.cinemaResults button').length===13");
 const search=async value=>{
  await evaluate(`(()=>{const q=document.querySelector('.cinemaSearch input');q.value=${JSON.stringify(value)};q.dispatchEvent(new Event('input'));})()`);
 };
 for(const [width,height,mobile,term] of [[1440,900,false,'编年史01'],[1024,700,false,'BV1kECxBEEp4'],[390,844,true,'73.75s']]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:1});
  await search(term);
  assert((await evaluate("document.querySelector('.cinemaResults').textContent")).includes('124 条来源索引'));
  await click('.cinemaResults button');
  await until("document.querySelector('.cinemaArticle mark[data-current]')");
  assert((await evaluate("document.querySelector('.cinemaArticle mark[data-current]').textContent")).toLowerCase().includes(term.toLowerCase()));
  assert(await evaluate(`(()=>{
   const a=document.querySelector('.cinemaArticle').getBoundingClientRect(),m=document.querySelector('.cinemaArticle mark[data-current]').getBoundingClientRect();
   const d=document.querySelector('#dialog');return m.bottom>=a.top && m.top<=a.bottom && d.scrollWidth<=d.clientWidth+1 && d.getBoundingClientRect().right<=innerWidth;
  })()`),'命中内容应在可读区域并且手机宽度不溢出');
  await click('.cinemaReaderBar button:first-child');
  assert.equal(await evaluate("document.querySelector('.cinemaSearch input').value"),term);
  assert(await evaluate("document.activeElement.closest('.cinemaResults')!==null"));
 }
 await search('没有这条导演资料987');
 await until("document.querySelector('.cinemaSearch [role=status]').textContent.includes('没有找到')");
 await search('叙事需要到摄影决策');await click('.cinemaResults button');
 assert(await evaluate("!!document.querySelector('.cinemaTable th')"));
 assert(await evaluate("document.querySelector('.cinemaArticle').textContent.includes('<img id=')&&!document.querySelector('#injectedSourceImage')"));
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await until("!document.querySelector('#dialog').open");
 assert.equal(await evaluate('document.activeElement.id'),'cinemaLibraryEntry');
 assert.deepEqual(errors,[]);
 console.log('通过：13 篇本机资料、标题与正文查找、来源编号和时间码定位、三种宽度、错误重试、返回焦点与正文安全显示。');
};
