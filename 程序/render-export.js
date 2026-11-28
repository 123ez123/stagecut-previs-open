import {Stage} from './stage.js';
import {acousticTimeline,renderBed} from './sound.js';
import {motion} from './motion.js';

export async function renderMedia(project,{api,binary,update,stopped,audioProject=project,audioIndex=0}){
 const total=project.shots.reduce((sum,s)=>sum+s.frames,0);
 const observations={},speeds={},sound=acousticTimeline(audioProject);
 let id,rend,done=0;
 const report=async(text,progress)=>{
  await update(text,progress);
  if(stopped())throw Error('已取消本次导出。');
 };
 try{
  await report('正在建立导出任务…',{completed:0,total,unit:'帧'});
  const job=await api('begin',project);id=job.id;
  rend=new Stage(document.createElement('div'),{offscreen:true,allowGeometryOnly:true});
  if(!rend.hasWebGL)throw Error('后台浏览器没有可用 WebGL。');
  rend.resize(1280,720);
  for(const [i,s] of project.shots.entries()){
   const detail='第 '+(i+1)+' / '+project.shots.length+' 镜 · '+s.name;
   await report('正在写入本镜音轨',{completed:done,total,unit:'帧',detail});
   for(let at=0;at<s.frames;at+=96){
    const wave=renderBed(sound[audioIndex+i],at,Math.min(96,s.frames-at));
    await binary('bed/'+id+'/'+i+'/'+at,Int16Array.from(wave,v=>Math.round(v*32767)).buffer);
   }
   speeds[s.id]=Object.fromEntries(s.actions.map(a=>{const m=motion(project,s,a);return [a.actor,{distance:m.distance,time:m.time,peak:m.peak,begin:m.begin,entry:m.entry,label:m.label}];}));
   rend.prepare(project,s);await rend.ready;
   const samples=[0,Math.floor(s.frames/2),s.frames-1];
   const readMarks=()=>Object.fromEntries(s.actions.map(a=>[a.actor,rend.project(a.actor,.72)]));
   if(job.cached?.[i]&&(await api('reuse',{id,index:i})).reused){
    // 即使复用像素，也用当前工程重新测取景和声音。
    observations[s.id]=samples.map(f=>{rend.at(project,s,f/Math.max(1,s.frames-1),false);return readMarks();});
    done+=s.frames;await report('已复用本镜画面',{completed:done,total,unit:'帧',detail});continue;
   }
   await report('正在渲染画面',{completed:done,total,unit:'帧',detail});
   for(let start=0;start<s.frames;start+=8){
    const parts=[],count=Math.min(8,s.frames-start);
    for(let j=0;j<count;j++){
     const f=start+j;rend.at(project,s,f/Math.max(1,s.frames-1));
     if(samples.includes(f))(observations[s.id]??=[]).push(readMarks());
     const blob=await rend.jpg(),header=new DataView(new ArrayBuffer(4));header.setUint32(0,blob.size);parts.push(header.buffer,blob);
    }
    await binary('frames/'+id+'/'+i+'/'+start,new Blob(parts));done+=count;
    await report('正在渲染画面',{completed:done,total,unit:'帧',detail});
   }
  }
  // 此时画面已齐，但 FFmpeg 封装、音轨和时间线仍在写入磁盘。
  await report('正在合成预览视频并写入时间线…',{phase:'finishing',detail:'已写入 '+total+' 帧画面'});
  const result=await api('finish',{id,observations,speeds});id=null;
  return {...result,total,shots:project.shots.length,review:project.productionReview};
 }catch(error){
  if(id)await api('abort',{id,failed:!stopped()}).catch(()=>{});
  throw error;
 }finally{rend?.dispose();}
}
