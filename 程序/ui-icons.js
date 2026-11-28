// 线框图标沿用按钮已有的中文名称，鼠标悬停和屏幕阅读器均可读出用途。
const paths={
 shortcutHelp:'M3 6h18v12H3z M7 10h.1 M11 10h.1 M15 10h.1 M18 10h.1 M7 14h.1 M10 14h7',
 libraryBack:'M10 5 3 12l7 7 M4 12h16',
 dupClip:'M8 8h12v12H8z M4 15V4h11', dropClip:'M4 7h16 M9 7V4h6v3 M7 7l1 13h8l1-13 M10 10v7 M14 10v7',
 leftClip:'M19 12H5 M10 6l-6 6 6 6',rightClip:'M5 12h14 M14 6l6 6-6 6',
 loopShot:'M18 3l4 4-4 4 M22 7H7a4 4 0 0 0-4 4 M6 21l-4-4 4-4 M2 17h15a4 4 0 0 0 4-4',
 previous:'M5 5v14 M19 5l-10 7 10 7z',next:'M19 5v14 M5 5l10 7-10 7z',
 speakerOn:'M3 9h4l5-4v14l-5-4H3z M16 8a5 5 0 0 1 0 8 M19 5a9 9 0 0 1 0 14',
 speakerOff:'M3 9h4l5-4v14l-5-4H3z M16 9l6 6 M22 9l-6 6',
 expandPreview:'M8 3H3v5 M16 3h5v5 M3 16v5h5 M21 16v5h-5',
 shrinkPreview:'M3 8h5V3 M21 8h-5V3 M3 16h5v5 M21 16h-5v5'
};
export function icon(key){
 return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[key]+'"/></svg>';
}
export function setIcons(){
 for(const b of document.querySelectorAll('#shortcutHelp,#dupClip,#dropClip,#leftClip,#rightClip,#libraryBack,#loopShot,#previous,#next,#expandPreview')){
  const name=b.getAttribute('aria-label')||b.title||b.textContent;
  b.title=name;b.setAttribute('aria-label',name);b.innerHTML=icon(b.id);
 }
}

// 鼠标沿用浏览器的中文提示；键盘用户聚焦图标时，在按钮旁显示同样的动作名。
export function enableToolHints(){
 const hint=document.createElement('div');
 hint.className='keyToolHint';hint.setAttribute('aria-hidden','true');hint.hidden=true;document.body.append(hint);
 function buttonName(node){
  const button=node.closest?.('button,[role="button"]');
  if(!button)return null;
  const name=button.title||button.getAttribute('aria-label');
  if(!name)return null;
  if(!button.title)button.title=name;
  return {button,name};
 }
 document.addEventListener('pointerover',e=>buttonName(e.target),{passive:true});
 document.addEventListener('focusin',e=>{
  hint.hidden=true;
  const item=buttonName(e.target);
  if(!item||!item.button.matches(':focus-visible')||item.button.textContent.trim()===item.name)return;
  const rect=item.button.getBoundingClientRect();
  hint.textContent=item.name;hint.hidden=false;
  const w=hint.offsetWidth,h=hint.offsetHeight;
  hint.style.left=Math.max(4,Math.min(window.innerWidth-w-4,rect.left+rect.width/2-w/2))+'px';
  hint.style.top=(rect.bottom+h+8<window.innerHeight?rect.bottom+4:Math.max(4,rect.top-h-4))+'px';
 });
 const hide=()=>{hint.hidden=true;};
 document.addEventListener('focusout',hide);document.addEventListener('pointerdown',hide);
 document.addEventListener('scroll',hide,true);window.addEventListener('resize',hide);
}
