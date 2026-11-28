// 一次开拍最多抓取每个有布景的场次一张参考图；只在同一页复用完全相同的三维输入。
const VERSION='scene-reference-400x225-2';
const selectedSets=p=>p.sets.filter(s=>s.assets?.length||s.blocks?.length);
const stripAudio=({dialogue,soundCues,...visual})=>visual;
function cameraInputs(p,active){
 const hasSpare=selectedSets(p).some(set=>!p.shots.some(shot=>shot.scene===set.id));
 return {
  sets:p.sets,
  roles:p.roles,
  shots:p.shots.map(stripAudio),
  propSizes:p.propSizes,
  // 没有镜头的布景沿用当前相机；这种情况下镜头选择会改变抓图。
  spareCamera:hasSpare?stripAudio(active):null,
 };
}
async function visualKey(input){
 const data=new TextEncoder().encode(JSON.stringify(input)); // 内容本身参与签名，不用资产名或 ID 代替
 const hash=await crypto.subtle.digest('SHA-256',data);
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
function contextFacts(set){
 return {name:set.name,blocks:set.blocks||[],assets:(set.assets||[]).map(({name,type,x,y,z,scale,yaw})=>({name,type,x,y,z,scale,yaw}))};
}

export function createSceneReferences({renderer,clock=()=>performance.now(),digest=visualKey}){
 let latest=null;
 return async function collect(project,active,{webgl,engine='r180'}={}){
  const start=clock(),sets=selectedSets(project);
  const finish=(refs,reused,images)=>({refs,reused,images,scenes:refs.length,ms:clock()-start});
  if(!sets.length)return finish([],false,0);
  // 浏览器禁用渲染时仍使用真正的布景尺寸和摆位，不把空图交给模型。
  if(!webgl)return finish(structuredClone(sets.map(contextFacts)),false,0);
  // 固定本次抓图数据，避免资产尚在读取时，页面另一次编辑混入半旧半新的参考图。
  const snapshot=structuredClone(cameraInputs(project,active));
  const key=await digest([VERSION,engine,snapshot]);
  if(latest?.key===key)return finish(structuredClone(await latest.result),true,0);
  const capture={key};
  capture.result=(async()=>{
   const view=renderer();
   try{
    const refs=[];
    for(const set of selectedSets(snapshot)){
     const shot=snapshot.shots.find(v=>v.scene===set.id)||{...snapshot.spareCamera,scene:set.id};
     refs.push({...contextFacts(set),image:await view.image(snapshot,shot)});
    }
    return refs;
   }finally{view.dispose();}
  })();
  latest=capture;
  try{
   const refs=structuredClone(await capture.result);
   return finish(refs,false,refs.length);
  }catch(error){
   if(latest===capture)latest=null;
   throw error;
  }
 };
}

export function sceneReferenceSummary({scenes,reused,images,ms}){
 const time=ms<1000?Math.round(ms)+' 毫秒':(ms/1000).toFixed(1)+' 秒';
 return (reused?'复用 '+scenes+' 场已有参考图':images?'已抓取 '+images+' 场参考图':scenes?'只传 '+scenes+' 场布景参数，不含图片':'本次没有现成布景图需要读取')+' · 本机 '+time;
}
