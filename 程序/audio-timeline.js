// 时间线统一使用整数帧；录音始终保留完整源文件。旧工程的对白随所属镜头移动。
export const sourceFrames=line=>Math.ceil((line.samples||0)/2000);
export const volume=line=>line.muted?0:10**((line.gainDb||0)/20);
export function span(line){
 const full=sourceFrames(line),head=Math.max(0,Math.min(full-1,line.trimHead||0));
 const tail=Math.max(0,Math.min(full-head-1,line.trimTail||0));
 return {head,tail,frames:Math.max(0,full-head-tail)};
}
// 相对帧可为负数：例如下一镜的对白提前五帧开口，仍锚定在下一镜。
export function moveDialogue(entry,absoluteFrame){
 const {line,offset}=entry;
 if(Number.isInteger(line.timelineFrame)){line.timelineFrame=absoluteFrame;return;}
 line.frame=absoluteFrame-offset;
 line.manualFrame=true;
}
export function setDialoguePinned(entry,pinned){
 const {line,offset,start}=entry;
 if(pinned){
  line.timelineFrame=start;line.audioPin=true;
 }else{
  line.frame=start-offset;line.manualFrame=true;
  delete line.timelineFrame;delete line.audioPin;
 }
}
export function dialogueEvents(project){
 const events=[];let offset=0;
 for(const [i,shot] of project.shots.entries()){
  for(const [j,line] of (shot.dialogue||[]).entries()){
   const {frames,head,tail}=span(line),fixed=Number.isInteger(line.timelineFrame);
   const start=fixed?line.timelineFrame:offset+(line.frame||0);
   const duration=frames||Math.max(6,Math.round((line.text||'').length*4));
   events.push({key:i+'.'+j,shot,line,offset,start,end:start+duration,frames:duration,head,tail,track:line.track||line.speaker});
  }
  offset+=shot.frames;
 }
 return events.sort((a,b)=>a.start-b.start);
}
// 单镜导出取整集声音和镜头窗口的交集；从前镜延续的声音只改变裁剪点，不重新合成。
export function dialogueWindow(project,from,to){
 const result=[];
 for(const e of dialogueEvents(project)){
  const first=Math.max(from,e.start),last=Math.min(to,e.end);
  if(first>=last)continue;
  const line={...e.line,frame:first-from,trimHead:e.head+first-e.start,trimTail:e.tail+e.end-last};
  delete line.timelineFrame;delete line.audioPin;if(e.start<from||e.end>to)line.throughCut=true;
  result.push(line);
 }
 return result;
}
