import {enterSurface} from './interface-motion.js';
// 两种视图共用同一组镜头节点。切换只改变排版，不调用选镜，也不重建对白或移动播放头。
export function activeClipScroller() {
 const board = document.getElementById('boardScroller');
 return board && !board.hidden ? board : document.getElementById('cutScroller');
}

// 普通滚轮浏览镜头；有多行对白时，仍可在音轨上用滚轮上下找人。
function bindHorizontalBrowse(viewport,onBrowse) {
 const pan = offset => {
  const before = viewport.scrollLeft;
  viewport.scrollLeft += offset;
  if (viewport.scrollLeft !== before) onBrowse(viewport);
 };
 viewport.addEventListener('wheel', event => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
  if (viewport.scrollWidth <= viewport.clientWidth + 1) return;
  const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
  const lanes = event.target.closest('#voiceTrack');
  if (!horizontal && !event.shiftKey && lanes && lanes.scrollHeight > lanes.clientHeight + 1) return;
  const delta = horizontal ? event.deltaX : event.deltaY;
  if (!delta) return;
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientWidth : 1;
  event.preventDefault();
  pan(delta * unit);
 }, {passive:false});
 viewport.addEventListener('keydown', event => {
  if (event.target !== viewport || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const offsets = {PageUp:-viewport.clientWidth*.85, PageDown:viewport.clientWidth*.85,
   Home:-viewport.scrollWidth, End:viewport.scrollWidth};
  if (!Object.hasOwn(offsets,event.key)) return;
  event.preventDefault();pan(offsets[event.key]);
 });
}
export function initBoardView({reveal, scheduleThumbs, onBrowse, onFollow, timeX, playheadX}) {
 const switcher = document.getElementById('sequenceViews');
 const board = document.getElementById('boardScroller');
 const rail = document.getElementById('rail');
 const audio = document.getElementById('cutScroller');
 const ruler = document.getElementById('editRuler');
 const timeline = rail.closest('.timeline');
 const viewKey = 'stagecut-sequence-view';
 let alignSound=false;
 for (const viewport of [board,audio]) bindHorizontalBrowse(viewport, moved=>{
  onBrowse();
  alignSound=moved===board;
  scheduleView();
 });
 const clips=rail.getElementsByClassName('clip');
 // 卡片按镜序从左往右排列。查找两端各用二分，百镜工程滚动时不用逐张测量。
 function boundary(edge,position) {
  let low=0,high=clips.length;
  while(low<high) {
   const mid=(low+high)>>>1;
   if(clips[mid].getBoundingClientRect()[edge]<position)low=mid+1;else high=mid;
  }
  return low;
 }
 const range = document.getElementById('boardRange');
 const back = document.getElementById('returnToShot');
 let scheduled = false;
 function updateView() {
  scheduled = false;
  const viewport = activeClipScroller();
  if (!viewport.clientWidth) return;
  const box = viewport.getBoundingClientRect();
  if (viewport === board) {
   // 两端可以只露出半张卡，仍计入可见范围。这些读数不会改变选镜或播放帧。
   const first=boundary('right',box.left+1), after=boundary('left',box.right-1);
   if (first<after) {
    range.textContent=(first+1===after?after:(first+1)+'–'+after)+' / '+clips.length+' 镜';
    // 卡片等宽，实际镜长不同。按左缘落在哪一镜的哪一帧换算对白尺，避免按宽度比例漂移。
    if (alignSound) {
     const card=clips[first].getBoundingClientRect();
     const fraction=Math.max(0,Math.min(1,(box.left-card.left)/card.width));
     audio.scrollLeft=timeX(first,fraction);
    }
   }
   alignSound=false;
   const selected=rail.querySelector('.clip.active');
   const i=Number(selected?.dataset.i);
   back.hidden=!selected || (i>=first && i<after);
  } else {
   const pos=playheadX()-audio.scrollLeft;
   back.hidden=pos>=0 && pos<=audio.clientWidth;
  }
 }
 function scheduleView() {
  if (!scheduled) {scheduled=true;requestAnimationFrame(updateView);}
 }
 function revealTime() {
  const pos=playheadX();
  if(pos<audio.scrollLeft+64 || pos>=audio.scrollLeft+audio.clientWidth)
   audio.scrollLeft=Math.max(0,pos-audio.clientWidth*.35);
 }
 back.onclick=()=>{
  alignSound=false;onFollow();
  if (!board.hidden) reveal();
  if (!audio.hidden) revealTime();
  activeClipScroller().focus({preventScroll:true});
  scheduleView();
 };
 for (const viewport of [board,audio]) viewport.addEventListener('scroll',scheduleView,{passive:true});
 const size=new ResizeObserver(scheduleView);size.observe(board);size.observe(audio);size.observe(rail);
 function show(view) {
  alignSound=false;
  const cards = view === 'board';
  for (const button of switcher.querySelectorAll('button')) {
   button.setAttribute('aria-pressed', String(button.dataset.sequenceView === view));
  }
  range.hidden=!cards;document.getElementById('timelineInfo').hidden=cards;
  timeline.classList.toggle('viewBoard', cards);
  if (cards) {
   board.hidden = false;
   board.append(rail);
  } else {
   ruler.after(rail);
   board.hidden = true;
  }
  // 等宽卡和按帧铺开的对白各有刻度；切换时把同一播放帧带入对白可见区。
  revealTime();
  scheduleView();
  if (cards) reveal();
  scheduleThumbs();
 }
 switcher.addEventListener('click', event => {
  const button = event.target.closest('[data-sequence-view]');
  if (!button) return;
  if(button.getAttribute('aria-pressed')==='true')return;
  show(button.dataset.sequenceView);
  enterSurface(activeClipScroller());
  try { localStorage.setItem(viewKey, button.dataset.sequenceView); } catch {}
 });
 board.addEventListener('scroll', scheduleThumbs, {passive:true});
 let savedView;
 try { savedView = localStorage.getItem(viewKey); } catch {}
 show(savedView === 'board' ? 'board' : 'timeline');
 return scheduleView;
}
