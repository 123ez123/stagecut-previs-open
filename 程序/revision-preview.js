// 两个版本各用自己的整片时间轴。只播放剪点旁的一秒，跨镜对白仍按原来的绝对帧排入。
import {Stage} from './stage.js';
import {MixPlayer} from './mixplayer.js';

export async function previewRevision({original,draft,index,dialog,muted,warning}){
 const before=original.shots[index],after=draft.shots[index];
 dialog('试看片段 · '+before.id,
  '<div id="draftScreen" style="aspect-ratio:16/9;width:100%"></div>'+
  '<div class="row"><button id="draftOriginal" aria-pressed="false">原镜</button><button id="draftNew" aria-pressed="true">草稿</button><span id="draftTime"></span></div>'+
  '<label>预览帧<input id="draftFrame" type="range" min="0" step="1"></label>'+
  '<div class="row"><button id="draftPlay">连播剪点</button><button id="draftDiscard">放弃草稿</button><button id="draftApply" class="lime" disabled>应用本镜</button></div><p role="status" id="draftMessage"></p>',true);
 const get=id=>document.getElementById(id),host=get('draftScreen'),modal=host.closest('dialog');
 const scrub=get('draftFrame'),play=get('draftPlay'),apply=get('draftApply'),note=get('draftMessage');
 const stage=new Stage(host,{offscreen:true}),audio=new MixPlayer(message=>{note.textContent=message;});
 stage.resize(640,360);Object.assign(stage.r.domElement.style,{width:'100%',height:'100%',display:'block'});
 let project=draft,first,start,end,here,renderId=0,loopId=0,running=false,closed=false,finish;
 const decision=new Promise(resolve=>{finish=resolve;});
 function stop(){running=false;loopId++;audio.stop();play.textContent='连播剪点';}
 function bounds(){
  start=project.shots.slice(0,index).reduce((sum,s)=>sum+s.frames,0);
  first=start-Math.min(24,project.shots[index-1]?.frames||0);
  end=start+project.shots[index].frames+Math.min(24,project.shots[index+1]?.frames||0);
  scrub.max=end-first-1;
 }
 async function paint(absolute){
  const serial=++renderId,local=absolute-start,s=project.shots[index];
  const target=local<0?project.shots[index-1]:local>=s.frames?project.shots[index+1]:s;
  const f=local<0?target.frames+local:local>=s.frames?local-s.frames:local;
  here=absolute;scrub.value=absolute-first;
  stage.prepare(project,target);await stage.ready;
  if(closed||serial!==renderId)return;
  stage.at(project,target,f/Math.max(1,target.frames-1));
  get('draftTime').textContent=target.id+' · '+(f+1)+' / '+target.frames+' 帧';
 }
 function failed(e){if(!closed){stop();note.textContent=e.message;apply.disabled=true;}}
 function select(next){
  stop();
  // 两版时长可能不同，切换对照时保留本镜内的相对位置。
  const t=Math.min(1,Math.max(0,(here-start)/Math.max(1,project.shots[index].frames-1)));
  project=next;bounds();get('draftOriginal').setAttribute('aria-pressed',String(next===original));
  get('draftNew').setAttribute('aria-pressed',String(next===draft));
  paint(start+Math.round(t*(project.shots[index].frames-1))).catch(failed);
 }
 const cancel=e=>{e.preventDefault();finish(false);};
 modal.addEventListener('cancel',cancel);
 try{
  bounds();await paint(start+Math.floor((after.frames-1)/2));apply.disabled=false;
  note.textContent=[before.lens+' → '+after.lens,before.frames+' → '+after.frames+' 帧',warning].filter(Boolean).join('　');
  get('draftOriginal').onclick=()=>select(original);get('draftNew').onclick=()=>select(draft);
  scrub.oninput=()=>{stop();paint(first+Number(scrub.value)).catch(failed);};
  play.onclick=async()=>{
   if(running){stop();return;}
   const id=++loopId;running=true;play.textContent='暂停';audio.mute(muted);
   try{
    if(!await audio.start(project,first,end)||closed||id!==loopId)return;
    async function tick(){
     if(closed||id!==loopId)return;
     try{
      audio.pump();const f=Math.min(end-1,audio.frame());if(f!==here)await paint(f);
      if(id!==loopId)return;
      if(f>=end-1){stop();return;}requestAnimationFrame(tick);
     }catch(e){failed(e);}
    }
    tick();
   }catch(e){failed(e);}
  };
  get('draftDiscard').onclick=()=>finish(false);apply.onclick=()=>finish(true);
  return await decision;
 }finally{closed=true;stop();modal.removeEventListener('cancel',cancel);stage.dispose();if(audio.ctx)void audio.ctx.close();}
}
