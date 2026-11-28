export function axisIntent(shot){
 const note=typeof shot?.axisIntent==='string'?shot.axisIntent.trim():'';
 return note.length>=4?note:'';
}
// 以实际运动方向为轴。前后机位靠近轴上时是中性角度，可改变下一镜的屏幕方向。
export function reverseTravel(prev,shot){
 if(!prev||prev.scene!==shot.scene||shot.jumpCut||axisIntent(shot))return null;
 for(const a of [shot.actions.find(v=>v.actor===shot.focus),...shot.actions].filter(Boolean)){
  const b=prev.actions.find(v=>v.actor===a.actor);if(!b||a.teleport||b.teleport)continue;
  const delta=v=>[v.end[0]-v.start[0],v.end[1]-v.start[1]],u=delta(b),v=delta(a),l=Math.hypot(...u),m=Math.hypot(...v);
  if(l<.5||m<.5||(u[0]*v[0]+u[1]*v[1])/(l*m)<.85)continue;
  function side(cam,pt,dir,len){
   const x=cam.eye[0]-pt[0],z=cam.eye[2]-pt[1];return (dir[0]*z-dir[1]*x)/Math.max(.001,len*Math.hypot(x,z));
  }
  const x=side(prev.cameras[1],b.end,u,l),y=side(shot.cameras[0],a.start,v,m);
  if(Math.abs(x)>.30&&Math.abs(y)>.30&&x*y<0)return a;
 }
 return null;
}
