import {enterSurface,setText} from './interface-motion.js';
import {Stage} from './stage.js';
import {settingsButton} from './settings-panel.js';
import libraryCSS from './library.css';
// 云端适配器可以复用这些请求和版本号。前端不读取用户磁盘路径。
export const params = new URLSearchParams(location.search);
export const episodeId = params.get('episode');
export const projectId = params.get('project');
export const inEpisode = Boolean(projectId && episodeId);
export const singleShotHome = !inEpisode && params.get('single')==='1';
export const libraryHome = !singleShotHome && !inEpisode && !['demo','shot','editor'].some(k=>params.has(k));
export const styles = ['炭黑','云白','深海'];
export function changeTheme(name){
 document.documentElement.dataset.theme=styles.includes(name)?name:styles[0];
 localStorage.setItem('stagecut-theme',document.documentElement.dataset.theme);
}
const colors=['','#eb9e91','#e5bc77','#94c5a6','#86b5dc','#b397d6'];
const colorNames=['清除颜色','珊瑚','琥珀','青绿','海蓝','淡紫'];
const safe=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function element(tag,text,cls){
 const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;
}
function action(text,fn,title=text){
 const b=element('button',text);b.title=title;b.setAttribute('aria-label',title);b.onclick=fn;return b;
}
// 项目库与拆镜页共用同一份表单，避免把整部作品的规则混进本集补充设定。
export function projectRulesForm(box,meta,save,close){
 const fields={};
 for(const [key,title] of [['world','世界观'],['roles','人物设定'],['style','表演与摄影风格']]){
  const label=element('label',title),input=element('textarea');
  input.rows=3;input.name=key;input.autocomplete='off';input.value=meta[key]||'';fields[key]=input;label.append(input);box.append(label);
 }
 const host=box.closest('dialog'),dismiss=host?.querySelector('#dismiss');
 const error=element('p');error.setAttribute('role','alert');
 const leave=element('div',undefined,'rulesLeave');leave.hidden=true;
 const changed=()=>Object.entries(fields).some(([key,input])=>input.value.trim()!==(meta[key]||''));
 let lastField=fields.world;
 const keep=action('继续编辑',()=>{leave.hidden=true;lastField.focus();});keep.id='rulesKeep';
 const discard=action('放弃修改',close);discard.id='rulesDiscard';
 leave.append(element('span','项目设定尚未保存'),keep,discard);
 // 两个入口共用这张表。只在内容真的改变时拦截关闭，保留用户正在写的位置。
 const guard=new AbortController(),opts={signal:guard.signal};
 for(const input of Object.values(fields))input.addEventListener('focus',()=>lastField=input,opts);
 function confirmLeave(event){
  if(!changed())return;
  event.preventDefault();event.stopImmediatePropagation();
  if(submit.disabled)return;
  leave.hidden=false;keep.focus();
 }
 host?.addEventListener('cancel',confirmLeave,opts);
 dismiss?.addEventListener('click',confirmLeave,{...opts,capture:true});
 const warn=e=>{if(changed()){e.preventDefault();e.returnValue='';}};
 window.addEventListener('beforeunload',warn,opts);
 host?.addEventListener('close',()=>guard.abort(),{once:true});
 const submit=action('保存',async()=>{
  if(submit.disabled)return;const values=Object.fromEntries(Object.entries(fields).map(([key,input])=>[key,input.value.trim()]));
  if(Object.keys(values).every(key=>values[key]===(meta[key]||''))){close();return;}
  submit.disabled=true;submit.textContent='保存中…';
  Object.values(fields).forEach(input=>input.readOnly=true);
  leave.hidden=true;
  const preventClose=e=>e.preventDefault();
  host?.addEventListener('cancel',preventClose);if(dismiss)dismiss.disabled=true;
  try{await save(values);if(submit.isConnected)close();}
  catch(e){error.textContent=e.message;}
  finally{host?.removeEventListener('cancel',preventClose);if(dismiss)dismiss.disabled=false;submit.disabled=false;submit.textContent='保存';Object.values(fields).forEach(input=>input.readOnly=false);}
 });
 box.append(error,submit,leave);
}
export async function openLibrary(api,openSettings){
 const sheet=element('style');sheet.textContent=libraryCSS;document.head.append(sheet);
 document.body.classList.add('inLibrary');
 document.querySelector('body>header').hidden=true;document.querySelector('body>main').hidden=true;document.getElementById('stagePage').hidden=true;
 const home=element('main',undefined,'library');document.body.prepend(home);
 const skip=element('a','跳到项目内容','librarySkip');skip.href='#libraryHeading';home.before(skip);
 const dlg=document.getElementById('dialog'),body=document.getElementById('dlgBody');
 const dismiss=document.getElementById('dismiss');dismiss.onclick=()=>dlg.close();
 dlg.setAttribute('aria-labelledby','dlgTitle');
 dlg.addEventListener('cancel',e=>{if(dlg.dataset.saving)e.preventDefault();});
 home.addEventListener('keydown',e=>{
  const menu=e.target.closest('.projectTile details[open],.episodeRow details[open]');
  if(e.key==='Escape'&&menu){e.preventDefault();menu.open=false;menu.querySelector('summary').focus();}
 });
 document.addEventListener('click',e=>{
  for(const menu of home.querySelectorAll('.projectTile details[open],.episodeRow details[open]'))
   if(!menu.contains(e.target))menu.open=false;
 });
 function saving(active){if(active)dlg.dataset.saving='1';else delete dlg.dataset.saving;dismiss.disabled=active;}
 let loadState='loading',selected=projectId,trash=params.get('trash')==='1',query=params.get('q')||'',filter=colors.includes(params.get('color'))?params.get('color'):'',list=localStorage.getItem('stagecut-library-view')==='list',items=[],legacy=[];
 const notice=element('p','','libNotice');notice.setAttribute('role','status');
 const report=e=>{notice.textContent=e.message||String(e);};
 function modal(title,build){
  document.getElementById('dlgTitle').textContent=title;body.replaceChildren();build(body);if(!dlg.open)dlg.showModal();
 }
 async function refresh(){
  try{
   const data=await api('library');items=data.projects;legacy=data.legacy;loadState='ready';notice.textContent='';render();
  }catch(error){loadState='error';report(error);render();}
 }
 async function mutate(op,m,extra={}){
  try{
   const result=await api('library',{op,project:m?.id,version:m?.version,...extra});
   // 写入结果就是新的项目记录。无需再发一遍读请求，也不会把读取失败误报为创建失败。
   items=[result,...items.filter(item=>item.id!==result.id)].sort((a,b)=>b.updated-a.updated);
   render();return result;
  }catch(error){
   if(error.httpStatus===409)await refresh();
   throw error;
  }
 }
 function reflectFilter(){
  const url=new URL(location.href);
  for(const [name,value] of [['q',query],['color',filter],['trash',trash?'1':'']]){
   if(value)url.searchParams.set(name,value);else url.searchParams.delete(name);
  }
  history.replaceState(history.state,'',url);
 }
 function confirmTrash(name,commit){
  modal('移入回收站',box=>{
   const note=element('p','可从回收站恢复「'+name+'」。'),row=element('div',undefined,'libDialogActions'),error=element('p');
   error.setAttribute('role','alert');
   const cancel=action('取消',()=>dlg.close()),yes=action('移入回收站',async()=>{
    if(dlg.dataset.saving)return;
    saving(true);cancel.disabled=yes.disabled=true;
    try{await commit();dlg.close();}catch(e){error.textContent=e.message;}finally{saving(false);cancel.disabled=yes.disabled=false;}
   });
   row.append(cancel,yes);box.append(note,error,row);cancel.autofocus=true;
  });
 }
 function inputName(title,initial,commit){
  modal(title,box=>{const form=element('form',undefined,'libNameForm'),input=element('input'),error=element('p');
   input.value=initial;input.required=true;input.name='name';input.autocomplete='off';error.setAttribute('role','alert');input.oninput=()=>input.setCustomValidity('');input.maxLength=160;input.setAttribute('aria-label',title);
   const submit=element('button','保存','lime');form.append(input,error,submit);box.append(form);
   form.onsubmit=async e=>{
    e.preventDefault();if(dlg.dataset.saving)return;const value=input.value.trim();
    if(!value){input.setCustomValidity('请输入名称');input.reportValidity();return;}
    saving(true);input.readOnly=true;submit.disabled=true;submit.textContent='保存中…';
    try{await commit(value);dlg.close();}catch(ex){error.textContent=ex.message;input.focus();}
    finally{input.readOnly=false;submit.disabled=false;submit.textContent='保存';saving(false);}
   };
   requestAnimationFrame(()=>{input.focus();input.select();});});
 }
 function enter(id){
  if(selected!==id)history.pushState(null,'',id?'/?project='+id:'/');
  selected=id;trash=false;query=filter='';notice.textContent='';render();enterSurface(home.querySelector('.libBar'));document.getElementById('libraryHeading')?.focus();
 }
 window.addEventListener('popstate',()=>{const state=new URLSearchParams(location.search);selected=state.get('project');query=state.get('q')||'';filter=state.get('color')||'';trash=state.get('trash')==='1';render();});
 function rules(m){
  modal('项目设定',box=>projectRulesForm(box,m,async values=>{await mutate('rules',m,values);},()=>dlg.close()));
 }
 function palette(current,fn){const row=element('div',undefined,'libPalette');for(const c of colors){
  const b=action(c?'●':'×',()=>fn(c),colorNames[colors.indexOf(c)]);b.style.color=c||'inherit';b.setAttribute('aria-pressed',String(c===current));row.append(b);
 }return row;}
 function tile(m){
  const card=element('article',undefined,'projectTile');
  const open=element(trash?'div':'a',undefined,'tileOpen');open.setAttribute('aria-label',m.name);open.title=m.name;
  if(!trash){open.href='/?project='+encodeURIComponent(m.id);open.onclick=e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();enter(m.id);};}
  const art=element('div',undefined,'tileArt');if(m.color)art.style.color=m.color;if(m.cover){const img=element('img');img.width=320;img.height=180;img.decoding='async';img.loading='lazy';img.src=m.cover;img.alt='';art.append(img);}else art.innerHTML='<svg viewBox="0 0 100 64" aria-hidden="true"><path d="M10 47V17a4 4 0 014-4h23l8 8h40a4 4 0 014 4v22a4 4 0 01-4 4H14a4 4 0 01-4-4Z" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  const title=element('b',m.name);if(m.color){const dot=element('i');dot.style.background=m.color;title.prepend(dot);}
  const metadata=element('small',undefined,'tileMeta'),n=m.episodes.filter(e=>!e.trash).length;metadata.append(element('span',n+' 部作品'));
  if(m.updated){const date=new Date(m.updated*1000),time=element('time',new Intl.DateTimeFormat('zh-CN',{month:'short',day:'numeric'}).format(date));time.dateTime=date.toISOString();time.title='最近修改 '+date.toLocaleString('zh-CN');metadata.append(time);}
  open.append(art,title,metadata);card.append(open);
  const menu=element('details'),sum=element('summary','•••');sum.title='项目操作';sum.setAttribute('aria-label',m.name+'的操作');menu.append(sum);
  const actions=element('div',undefined,'tileMenu');menu.append(actions);card.append(menu);
  if(trash){actions.append(action('恢复',async()=>{try{await mutate('trash',m,{value:false});notice.textContent='已恢复「'+m.name+'」';document.getElementById('libraryHeading').focus();}catch(e){report(e);}}));}
  else{
   const tags=element('div',undefined,'projectMenuTags');
   tags.append(element('small','颜色标签'),palette(m.color,c=>mutate('color',m,{color:c}).catch(report)));
   const remove=action('移入回收站',()=>confirmTrash(m.name,()=>mutate('trash',m,{value:true})));
   remove.className='projectMenuRemove';
   actions.append(action('重命名',()=>inputName('项目名称',m.name,name=>mutate('rename',m,{name}))),action('复制',()=>inputName('副本名称',m.name+' 副本',name=>mutate('duplicate',m,{name}))),tags,remove);
  }
  return card;
 }
 async function importData(m,data){
  if(data?.format!=='stagecut/1')throw Error('请选择工作台导出的工程 JSON');
  let cover='';
  if(data.shots?.length){
   let preview;
   try{
    preview=new Stage(document.createElement('div'),{offscreen:true});preview.resize(320,180);
    preview.prepare(data,data.shots[0]);await preview.ready;preview.at(data,data.shots[0],.35);
    cover=preview.r.domElement.toDataURL('image/jpeg',.78);
   }catch{ /* 个别资产缺失时仍保留工程，并允许稍后手选封面。 */ }finally{preview?.dispose();}
  }
  const updated=await mutate('episode',m,{name:data.title||'导入作品',data,cover});enter(updated.id);
 }
 function render(){
  home.replaceChildren();const top=element('div',undefined,'libTop'),m=items.find(item=>item.id===selected&&!item.trash);
  const brand=element('a','分镜工作台','brandHome');brand.href='/';brand.title='返回项目首页';brand.setAttribute('aria-label','分镜工作台 · 返回项目首页');top.append(brand);const themes=element('select');themes.setAttribute('aria-label','界面主题');
  for(const t of styles)themes.add(new Option(t,t));themes.value=document.documentElement.dataset.theme;themes.onchange=()=>changeTheme(themes.value);
  const tools=element('div',undefined,'libConnectionTools');
  tools.append(action('单镜头制作',()=>location.assign('/?single=1')),themes,settingsButton(openSettings));
  top.append(tools);home.append(top,notice);
  const bar=element('div',undefined,'libBar');home.append(bar);
  const heading=element('h1',m?m.name:trash?'回收站':'项目库');heading.id='libraryHeading';heading.tabIndex=-1;
  home.dataset.view=m?'folder':trash?'trash':'projects';
  if(loadState!=='ready'){
   bar.append(heading);
   if(loadState==='loading')setText(notice,'正在打开项目库…');
   else{
    const retry=action('重新读取',()=>{loadState='loading';render();void refresh();});
    bar.append(retry);
   }
   return;
  }
  if(m){const newEpisode=()=>inputName('作品名称','',async name=>{
   // 不二次刷新列表：写入成功后的刷新失败不能被误认为“作品还没创建”。
   const result=await api('library',{op:'episode',project:m.id,version:m.version,name});
   const prior=new Set(m.episodes.map(e=>e.id)),episode=result.episodes.find(e=>!prior.has(e.id));
   if(!episode){await refresh();report('作品已创建。请选择作品继续。');return;}
   location.assign('/?'+new URLSearchParams({project:m.id,episode:episode.id,page:'script',fresh:'1'}));
  });
   bar.append(action('‹',()=>enter(null),'返回项目库'),heading,action('＋ 新建作品',newEpisode));
   const file=element('input');file.setAttribute('aria-label','导入作品工程');file.type='file';file.accept='.json';file.hidden=true;file.onchange=async()=>{try{await importData(m,JSON.parse(await file.files[0].text()));}catch(e){report(e);}};
   bar.append(action('导入工程',()=>file.click()),file);
   if(legacy.length)bar.append(action('旧版存档',()=>modal('导入旧版存档',box=>legacy.forEach(name=>box.append(action(name,async()=>{try{await importData(m,await api('library',{op:'legacy',name}));dlg.close();}catch(e){report(e);}}))))));
   const doc=action('项目设定',()=>rules(m));doc.className='projectBible';doc.innerHTML='<span aria-hidden="true">▤</span><b>项目设定</b><small>世界观 · 人物 · 表演与摄影</small>';
   const grid=element('div',undefined,'episodeList');home.append(doc,grid);
   const viewKey='stagecut-episode-view-'+m.id,sizeKey='stagecut-episode-size-'+m.id;
   const size=element('input');size.type='range';size.min='150';size.max='340';size.step='10';size.className='episodeSize';
   size.value=localStorage.getItem(sizeKey)||'220';size.setAttribute('aria-label','作品缩略图大小');size.title='作品缩略图大小';
   let thumb=localStorage.getItem(viewKey)==='grid';
   function applyView(){
    grid.classList.toggle('episodeGrid',thumb);size.hidden=!thumb;
    grid.style.setProperty('--episode-width',size.value+'px');
    toggle.textContent=thumb?'列表':'缩略图';
    toggle.setAttribute('aria-pressed',String(thumb));
   }
   const toggle=action('缩略图',()=>{thumb=!thumb;localStorage.setItem(viewKey,thumb?'grid':'list');applyView();},'作品缩略图视图');
   size.oninput=()=>{grid.style.setProperty('--episode-width',size.value+'px');localStorage.setItem(sizeKey,size.value);};
   bar.append(toggle,size);applyView();
   for(const [i,ep] of m.episodes.filter(e=>!e.trash).entries()){
    const row=element('div',undefined,'episodeRow'),a=element('a');a.href='/?project='+m.id+'&episode='+ep.id;
    a.innerHTML='<small>'+String(i+1).padStart(2,'0')+'</small><b>'+safe(ep.name)+'</b><span>打开 ›</span>';
    const art=element('div',undefined,'tileArt episodeArt');
    if(ep.cover){const img=element('img');img.width=320;img.height=180;img.loading='lazy';img.alt='';img.src=ep.cover;art.append(img);}
    else art.textContent=String(i+1).padStart(2,'0');
    a.prepend(art);
    const menu=element('details'),summary=element('summary','•••'),options=element('div',undefined,'tileMenu');summary.title='作品操作';summary.setAttribute('aria-label',ep.name+'的操作');
    const editEpisode=(op,extra)=>mutate(op,m,{episode:ep.id,...extra});
    options.append(action('重命名',()=>inputName('作品名称',ep.name,name=>editEpisode('renameEpisode',{name}))),action('复制',()=>inputName('副本名称',ep.name+' 副本',name=>editEpisode('copyEpisode',{name}))),action('移入回收站',()=>confirmTrash(ep.name,()=>editEpisode('trashEpisode',{value:true}))));
    menu.append(summary,options);row.append(a,menu);grid.append(row);
   }
   const addEpisode=action('＋',newEpisode,'添加作品');addEpisode.className='libraryAdd episodeAdd';grid.append(addEpisode);
   if(m.episodes.some(e=>e.trash)){
    const bin=element('details'),summary=element('summary','已移除作品');bin.append(summary);
    for(const ep of m.episodes.filter(e=>e.trash))bin.append(action('恢复 · '+ep.name,()=>mutate('trashEpisode',m,{episode:ep.id,value:false}).catch(report)));
    home.append(bin);
   }
   return;
  }
  bar.append(heading);
  const input=element('input');input.type='search';input.name='q';input.autocomplete='off';input.placeholder='搜索项目…';input.value=query;input.setAttribute('aria-label','搜索项目');
  const grid=element('div'),empty=element('p','','libEmpty');empty.setAttribute('role','status');
  const newProject=()=>inputName('新建项目','',async name=>{const created=await mutate('create',null,{name});enter(created.id);});
  const clearFilter=action('清除筛选',()=>{query=filter='';reflectFilter();render();home.querySelector('input[type=search]')?.focus();});
  clearFilter.className='clearProjectFilters';
  function draw(){
   grid.className='projectGrid'+(list?' listView':'');
   const rows=items.filter(m=>m.trash===trash&&m.name.toLowerCase().includes(query.trim().toLowerCase())&&(!filter||m.color===filter));
   grid.replaceChildren(...rows.map(tile));empty.hidden=rows.length>0||(!items.length&&!trash);
   if(!trash&&!list){const add=action('＋',newProject,'添加项目');add.className='libraryAdd projectAdd createTile';grid.append(add);}
   empty.textContent=rows.length?'':query||filter?'没有匹配的项目':trash?'回收站为空':'还没有项目';
   if(!rows.length&&(query||filter))empty.append(clearFilter);
  }
  input.oninput=()=>{query=input.value;reflectFilter();draw();};
  if(!items.length&&!trash)list=false;
  if(items.length||trash)bar.append(input,action(list?'▦':'☰',()=>{list=!list;localStorage.setItem('stagecut-library-view',list?'list':'grid');render();home.querySelector('[aria-label=切换项目视图]')?.focus();},'切换项目视图'),action(trash?'项目库':'回收站',()=>{trash=!trash;query=filter='';reflectFilter();render();document.getElementById('libraryHeading').focus();}));
  if(!trash)bar.append(action('＋ 新建项目',newProject));
  if(!trash&&legacy.length)bar.append(action('导入旧版存档',()=>modal('导入旧版存档',box=>{
   for(const name of legacy)box.append(action(name.replace(/\.json$/,''),async()=>{
    try{const data=await api('library',{op:'legacy',name});const project=await mutate('create',null,{name:data.title.split(' · ')[0]||data.title});await importData(project,data);dlg.close();}catch(e){report(e);}
   }));
  })));
  home.append(grid,empty);if(items.some(m=>m.color))bar.append(palette(filter,c=>{filter=filter===c?'':c;reflectFilter();draw();for(const [i,b] of Array.from(bar.querySelectorAll('.libPalette button')).entries())b.setAttribute('aria-pressed',String(colors[i]===filter));}));draw();
 }
 render();await refresh();document.body.dataset.ready='true';
}
