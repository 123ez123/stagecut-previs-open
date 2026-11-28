import sheet from './generation-pack.css';
import {dialogueWindow} from './audio-timeline.js';

const imageTypes=new Set(['image/png','image/jpeg','image/webp']);
const fileLimit=12*1024*1024,totalLimit=32*1024*1024,maxImages=8;

function element(tag,text,cls){
 const node=document.createElement(tag);
 if(text!=null)node.textContent=text;
 if(cls)node.className=cls;
 return node;
}

function bytes(data){
 const at=data.indexOf(',');
 if(at<0)return 0;
 return Math.floor((data.length-at-1)*3/4)-(data.endsWith('==')?2:data.endsWith('=')?1:0);
}

function checkImages(rows){
 if(rows.length>maxImages)throw Error('最多可附 8 张参考图，请先移除一张。');
 let total=0;
 for(const row of rows){
  const size=row.size??bytes(row.data);
  if(size>fileLimit)throw Error('「'+row.name+'」超过 12 MB，请缩小后再添加。');
  total+=size;
 }
 if(total>totalLimit)throw Error('参考图合计超过 32 MB，请缩小图片或减少张数。');
}

function readImage(file){
 if(!imageTypes.has(file.type))throw Error('请选择 PNG、JPEG 或 WebP 图片。');
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onerror=()=>reject(Error('读取「'+file.name+'」失败，请重新选择。'));
  reader.onload=()=>resolve(reader.result);
  reader.readAsDataURL(file);
 });
}

// 调用方按镜号保存配置。图像只在用户主动添加后传给导出端，工程中已有的场景图仅保存资产编号。
export function mountGenerationPack(host,{project,shot,settings={},onChange,onExport,loadPrompt}){
 if(!document.querySelector('style[data-generation-pack]')){
  const css=element('style',sheet);css.dataset.generationPack='';document.head.append(css);
 }
 const form=element('form',null,'generationPackForm');
 form.innerHTML=`
  <div class="packPromptHead"><label for="packPrompt">生成提示词</label><button type="button" class="packReset" hidden>恢复自动</button></div>
  <textarea id="packPrompt" name="generationPrompt" rows="4" maxlength="12000" autocomplete="off" placeholder="留空时按本镜的白模、角色和剪点自动填写…"></textarea>
  <details class="packImages">
   <summary>参考图<span class="packCount"></span></summary>
   <div class="packExisting"></div>
   <div class="packImageTools"><label>用于<select name="referenceTarget"></select></label><button type="button" class="packAdd">添加图片</button></div>
   <input class="packFiles" type="file" multiple accept="image/png,image/jpeg,image/webp" hidden>
   <ul class="packUploads" aria-label="已添加的参考图"></ul>
  </details>
  <div class="packFooter">
    <label class="packDialogue"><input type="checkbox" name="includeDialogue">附对白音轨</label>
    <button class="lime packSubmit" type="submit">导出镜头包</button>
  </div><p class="packNotice" role="status" aria-live="polite"></p>`;
 host.replaceChildren(form);
 const find=s=>form.querySelector(s),prompt=find('textarea'),reset=find('.packReset'),notice=find('.packNotice');
 const fileInput=find('.packFiles'),picker=find('select'),add=find('.packAdd'),submit=find('.packSubmit');
 const scene=project.sets?.find(row=>row.id===shot.scene),seen=new Set((shot.actions||[]).map(row=>row.actor));
 const targets=[...project.roles.filter(row=>seen.has(row.id)).map(row=>({kind:'role',id:row.id,label:row.name})),
  ...(scene?[{kind:'scene',id:scene.id,label:scene.name}]:[])];
 for(const [i,target] of targets.entries())picker.add(new Option((target.kind==='role'?'角色 · ':'场景 · ')+target.label,String(i)));
 const assets=(scene?.assets||[]).filter(row=>row.type==='image'&&/^data:image\/(png|jpeg|webp);base64,/.test(row.data||''));
 const selected=new Set((settings?.imageIds||[]).filter(id=>assets.some(row=>row.id===id)));
 let refs=(settings?.references||[]).filter(row=>typeof row.data==='string'&&targets.some(t=>t.kind===row.kind&&t.id===row.targetId));
 let custom=settings?.prompt||'',automatic='',alive=true,reading=false,exporting=false;
 const checkbox=find('[name=includeDialogue]');
 let start=0;for(const s of project.shots){if(s.id===shot.id)break;start+=s.frames;}
 const voices=dialogueWindow(project,start,start+shot.frames).some(line=>line.clip&&!line.muted);
 find('.packDialogue').hidden=!voices;
 checkbox.checked=settings?.includeDialogue!==false;
 function options(){return {prompt:custom,imageIds:[...selected],references:[...refs],includeDialogue:checkbox.checked};}
 function changed(){onChange?.(options());}
 function redrawPrompt(){prompt.value=custom||automatic;reset.hidden=!custom;}
 function controls(){submit.disabled=reading||exporting;add.disabled=!targets.length||reading||exporting;picker.disabled=add.disabled;}
 function currentImages(){return [...assets.filter(row=>selected.has(row.id)),...refs];}
 function count(){const n=selected.size+refs.length;find('.packCount').textContent=n?' · '+n:'';}
 function showRefs(){
  const list=find('.packUploads');list.replaceChildren();
  refs.forEach((row,i)=>{
   const target=targets.find(t=>t.kind===row.kind&&t.id===row.targetId);
   const li=element('li'),img=element('img'),caption=element('span',target.label+' · '+row.name);
   img.src=row.data;img.width=48;img.height=36;img.alt='';
   const remove=element('button','移除');remove.type='button';remove.setAttribute('aria-label','移除 '+row.name);
   remove.onclick=()=>{
    refs=refs.filter((_,n)=>n!==i);showRefs();changed();notice.textContent='已移除 '+row.name;
    (list.children[Math.min(i,refs.length-1)]?.querySelector('button')||add).focus();
   };
   li.append(img,caption,remove);list.append(li);
  });
  count();
 }
 for(const row of assets){
  const label=element('label'),box=element('input');box.type='checkbox';box.checked=selected.has(row.id);
  box.onchange=()=>{
   if(box.checked){
    try{checkImages([...currentImages(),row]);selected.add(row.id);}
    catch(error){box.checked=false;notice.textContent=error.message;return;}
   }else selected.delete(row.id);
   notice.textContent='';count();changed();
  };
  label.append(box,element('span','场景 · '+row.name));find('.packExisting').append(label);
 }
 redrawPrompt();showRefs();controls();
 prompt.oninput=()=>{custom=prompt.value;reset.hidden=!custom;changed();};
 reset.onclick=()=>{custom='';redrawPrompt();changed();prompt.focus();};
 checkbox.onchange=changed;
 add.onclick=()=>fileInput.click();
 fileInput.onchange=async()=>{
  const target=targets[Number(picker.value)],files=Array.from(fileInput.files||[]);fileInput.value='';
  if(!target||!files.length||reading)return;
  reading=true;controls();notice.textContent='正在读取参考图…';
  try{
   checkImages([...currentImages(),...files]);
   const added=await Promise.all(files.map(async file=>({
    kind:target.kind,targetId:target.id,name:file.name,data:await readImage(file)
   })));
   if(!alive)return;
   checkImages([...currentImages(),...added]);refs=[...refs,...added];showRefs();changed();notice.textContent='已添加 '+added.length+' 张参考图。';
  }catch(error){if(alive)notice.textContent=error.message;}
  finally{reading=false;if(alive)controls();}
 };
 form.onsubmit=async e=>{
  e.preventDefault();if(reading||exporting)return;exporting=true;controls();notice.textContent='正在准备镜头包…';
  try{checkImages(currentImages());await onExport(options());if(alive)notice.textContent='';}
  catch(error){if(alive)notice.textContent=error.message;}
  finally{exporting=false;if(alive)controls();}
 };
 if(loadPrompt)Promise.resolve().then(()=>loadPrompt()).then(text=>{
  if(!alive||typeof text!=='string')return;automatic=text;if(!custom)redrawPrompt();
 }).catch(()=>{ /* 仍可按白模实测结果自动出词，或直接填写。 */ });
 return {dispose(){alive=false;if(form.parentNode===host)form.remove();}};
}
