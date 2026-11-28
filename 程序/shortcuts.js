// 同一份表用于按键、按钮提示和快捷键面板。
const shortcuts=[
 {action:'play',keys:['Space'],label:'播放 / 暂停',button:'play'},
 {action:'backShot',keys:['ArrowLeft'],label:'上一镜'},
 {action:'nextShot',keys:['ArrowRight'],label:'下一镜'},
 {action:'previous',keys:['Shift+ArrowLeft'],label:'跳到第一镜',button:'previous'},
 {action:'next',keys:['Shift+ArrowRight'],label:'跳到最后一镜',button:'next'},
 {action:'backFrame',keys:[','],label:'后退一帧'},
 {action:'nextFrame',keys:['.'],label:'前进一帧'},
 {action:'loopShot',keys:['L'],label:'循环当前镜头',button:'loopShot'},
 {action:'mute',keys:['M'],label:'静音 / 开启声音',button:'mute'},
 {action:'expandPreview',keys:['F'],label:'放大 / 还原预览',button:'expandPreview'},
 {action:'dupClip',keys:['Primary+D'],label:'复制当前镜头',button:'dupClip',edit:true},
 {action:'dropClip',keys:['Backspace','Delete'],label:'删除当前镜头（需确认）',button:'dropClip',edit:true},
 {action:'leftClip',keys:['Alt+ArrowLeft'],label:'向前移动当前镜头',button:'leftClip',edit:true},
 {action:'rightClip',keys:['Alt+ArrowRight'],label:'向后移动当前镜头',button:'rightClip',edit:true},
 {action:'undo',keys:['Primary+Z'],label:'撤销',button:'undo'},
 {action:'redo',keys:['Primary+Shift+Z'],label:'重做',button:'redo'},
 {action:'exit',keys:['Escape'],label:'退出机位 / 调度 / 放大预览'},
 {action:'shortcutHelp',keys:['?'],label:'查看快捷键',button:'shortcutHelp'}
];
const byKey=new Map(shortcuts.flatMap(item=>item.keys.map(key=>[key,item.action])));
const mac=/Mac|iPhone|iPad/.test(navigator.platform);
const glyphs={Primary:mac?'⌘':'Ctrl',Alt:mac?'⌥':'Alt',Shift:mac?'⇧':'Shift',Space:'空格',
 ArrowLeft:'←',ArrowRight:'→',Backspace:mac?'Delete':'Backspace',Delete:'Delete',Escape:'Esc'};
function keyLabels(item){
 return [...new Set(item.keys.map(key=>key.split('+').map(part=>glyphs[part]||part).join(mac?'':' + ')))];
}

export function shortcutAction(event,pointerControl){
 if(event.isComposing||event.key==='Process'||event.keyCode===229)return;
 const target=event.target;
 if(target.isContentEditable||target.closest?.('textarea,select,[role="textbox"],input:not(#seek,#partialSeek)'))return;
 if(event.ctrlKey&&event.metaKey)return;
 const key=event.code==='Space'?'Space':event.key.length===1?event.key.toUpperCase():event.key;
 // 键盘聚焦的按钮保留空格激活。播放按钮统一走播放器，避免长按反复切换。
 if(key==='Space'&&target.closest?.('button:focus-visible,summary:focus-visible,[role="button"]:focus-visible')&&
    !pointerControl?.contains(target)&&!target.closest('#play,#partialPlay,.clip'))return;
 const mods=[];
 if(event.metaKey||event.ctrlKey)mods.push('Primary');
 if(event.altKey)mods.push('Alt');
 if(event.shiftKey&&key!=='?')mods.push('Shift');
 return byKey.get([...mods,key].join('+'));
}

export function shortcutTitle(id,title){
 const item=shortcuts.find(shortcut=>shortcut.button===id);
 return item?title+'（'+keyLabels(item).join(' / ')+'）':title;
}

export function describeShortcuts(){
 for(const item of shortcuts){
  if(!item.button)continue;
  const button=document.getElementById(item.button);
  button.setAttribute('aria-keyshortcuts',item.keys.map(key=>key.replace('Primary',mac?'Meta':'Control')).join(' '));
  button.title=shortcutTitle(item.button,button.getAttribute('aria-label')||button.title||button.textContent.trim());
 }
}

export function shortcutList({singleShot,partial}){
 const playbackActions=['play','backShot','nextShot','previous','next','backFrame','nextFrame','shortcutHelp'];
 const available=shortcuts.filter(item=>partial?playbackActions.includes(item.action):!singleShot||!item.edit);
 return '<dl class="shortcutList">'+available.map(item=>
  '<div><dt>'+item.label+'</dt><dd>'+keyLabels(item).map(key=>'<kbd>'+key+'</kbd>').join(' ')+'</dd></div>'
 ).join('')+'</dl>';
}
