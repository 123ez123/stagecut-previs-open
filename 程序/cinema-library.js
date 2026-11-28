// 本机资料里的 Markdown 只转换为标题、段落和表格。来源地址以可复制文字显示。
function readable(text){
 return text.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g,'$1（$2）').replace(/\*\*([^*]+)\*\*/g,'$1').replace(/`([^`]+)`/g,'$1');
}
function element(tag, text){
 const item=document.createElement(tag);
 if(text!==undefined)item.textContent=text;
 return item;
}
function action(title, click){
 const button=element('button',title);
 button.type='button';
 button.onclick=click;
 return button;
}
function findMatch(value,query){
 return value.toLowerCase().indexOf(query.toLowerCase());
}
function fill(node,value,query){
 if(!query){node.textContent=value;return;}
 let start=0;
 const lower=value.toLowerCase(), search=query.toLowerCase();
 for(let index=lower.indexOf(search);index!==-1;index=lower.indexOf(search,start)){
  node.append(value.slice(start,index),element('mark',value.slice(index,index+query.length)));
  start=index+query.length;
 }
 node.append(value.slice(start));
}

function renderArticle(source,query){
 const article=element('article');
 article.className='cinemaArticle';
 article.tabIndex=0;
 article.setAttribute('aria-label',source.title);
 const title=element('h3');
 fill(title,source.title,query);
 article.append(title);
 let table,code;
 for(const raw of source.content.split('\n')){
  const line=raw.trim();
  if(line.startsWith('```')){
   if(code){code=null;}else{code=element('pre');article.append(code);}
   continue;
  }
  if(code){const span=element('span');fill(span,raw+'\n',query);code.append(span);continue;}
  if(line.startsWith('|')&&line.endsWith('|')){
   const cells=line.slice(1,-1).split('|').map(cell=>cell.trim());
   if(cells.every(cell=>/^:?-+:?$/.test(cell)))continue;
   const heading=!table;
   if(heading){
    const wrap=element('div');
    wrap.className='cinemaTable';
    table=element('table');
    wrap.append(table);article.append(wrap);
   }
   const row=table.insertRow();
   for(const cell of cells){
    const td=element(heading?'th':'td');
    if(heading)td.scope='col';
    fill(td,readable(cell),query);row.append(td);
   }
   continue;
  }
  table=null;
  if(!line)continue;
  const heading=line.match(/^(#{2,})\s+(.+)/);
  const block=element(heading?(heading[1].length===2?'h4':'h5'):'p');
  fill(block,readable(heading?heading[2]:line.replace(/^- /,'• ')),query);
  article.append(block);
 }
 return article;
}

export function openCinemaLibrary(dialog,api){
 dialog('导演资料库','<div class="cinemaLibrary"><p role="status">正在读取本机资料…</p></div>');
 const panel=document.querySelector('#dlgBody .cinemaLibrary');
 async function load(){
  panel.replaceChildren(Object.assign(element('p','正在读取本机资料…'),{role:'status'}));
  try{
   const sources=await api('cinema-sources');
   if(panel.isConnected)mount(panel,sources);
  }catch{
   if(panel.isConnected)panel.replaceChildren(Object.assign(element('p','未能读取本机导演资料，请重试。'),{role:'alert'}),action('重新读取',load));
  }
 }
 void load();
}

function mount(panel,sources){
 const searchPane=element('div');
 searchPane.className='cinemaSearch';
 const label=element('label','查找资料');
 const input=element('input');
 input.type='search';input.name='cinemaQuery';input.autocomplete='off';
 input.placeholder='片名、镜头手法或时间码…';label.append(input);
 const count=element('p');count.setAttribute('role','status');
 const list=element('div');list.className='cinemaResults';
 const index=sources.map(source=>({...source,lines:source.content.split('\n').map(readable)}));
 function filter(){
  const query=input.value.trim();
  const buttons=[];
  for(const source of index){
   const line=query?source.lines.find(text=>findMatch(text,query)!==-1):null;
   if(query&&findMatch(source.title,query)===-1&&!line)continue;
   const button=action('',()=>openReader(source,button,query));
   const title=element('strong');fill(title,source.title,query);button.append(title);
   if(line){
    const at=findMatch(line,query),snippet=element('small'),start=Math.max(0,at-18),end=at+query.length+45;
    fill(snippet,(start?'…':'')+line.slice(start,end)+(end<line.length?'…':''),query);
    button.append(snippet);
   }
   buttons.push(button);
  }
  list.replaceChildren(...buttons);
  count.textContent=buttons.length?(query?'找到 '+buttons.length+' 篇资料':'共 '+buttons.length+' 篇资料'):'没有找到相关资料，可换个片名、手法或时间码再试。';
 }
 function openReader(source,opener,query){
  const back=action('返回资料目录',()=>{
   panel.replaceChildren(searchPane);
   opener.focus();
  });
  const bar=element('div');bar.className='cinemaReaderBar';bar.append(back);
  const article=renderArticle(source,query);
  panel.replaceChildren(bar,article);
  back.focus();
  const marks=[...article.querySelectorAll('mark')];
  if(!marks.length)return;
  const position=element('span');position.setAttribute('role','status');
  let current=0;
  function jump(change){
   marks[current].removeAttribute('data-current');
   current=(current+change+marks.length)%marks.length;
   position.textContent='匹配 '+(current+1)+' / '+marks.length;
   marks[current].dataset.current='true';
   marks[current].scrollIntoView({block:'center',inline:'nearest'});
  }
  bar.append(position);
  if(marks.length>1)bar.append(action('上一处',()=>jump(-1)),action('下一处',()=>jump(1)));
  jump(0);
 }
 input.oninput=filter;
 searchPane.append(label,count,list);panel.replaceChildren(searchPane);filter();
}
