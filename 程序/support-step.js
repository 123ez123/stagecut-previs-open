// 步下矮台时，在白模完全到达台边前保留承重高度。离台后的下落按项目使用的近地重力计算。
// 只接受排演时已确认的支撑物；编辑台面或路径后若已不符合条件，回到手调的首尾高度。
export function stepOffTime(project,shot,action,role,frameAt){
 const deckId=action.walkOffSupport;
 if(!deckId||role.float||action.jumpHeight||action.rideOn||action.via||action.takeKeys?.length)return null;
 const deck=project.sets?.find(v=>v.id===shot.scene)?.blocks?.find(b=>b.id===deckId&&['平台','擂台'].includes(b.kind));
 const levels=action.groundLevels;
 if(!deck||!levels||shot.fixtureKeys?.[deckId]?.length)return null;
 const drop=levels[0]-levels[1],scale=deck.scale??1;
 if(Math.abs(deck.y+deck.h*scale-levels[0])>.015||drop<=0||drop>Math.min(.65,role.height*.4))return null;
 const rad=deck.yaw*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad);
 const local=([x,z])=>[(x-deck.x)*c-(z-deck.z)*s,(x-deck.x)*s+(z-deck.z)*c];
 const a=local(action.start),b=local(action.end),halves=[deck.w*scale/2,deck.d*scale/2];
 if(a.some((x,i)=>Math.abs(x)>=halves[i]))return null;
 const clearance=.2*role.height*Math.max(role.widthScale??1,role.depthScale??1);
 // 对角离台取先越过的外沿，避免在身体尚穿过侧壁时就开始下降。
 let exit=Infinity;
 for(let i=0;i<2;i++){
  const delta=b[i]-a[i],boundary=halves[i]+clearance;
  if(Math.abs(b[i])>boundary)exit=Math.min(exit,((delta>0?boundary:-boundary)-a[i])/delta);
 }
 if(!(exit>=0&&exit<1)||frameAt(1).fraction<exit)return null;
 let lo=0,hi=1;
 for(let i=0;i<16;i++){
  const mid=(lo+hi)/2;if(frameAt(mid).fraction<exit)lo=mid;else hi=mid;
 }
 return hi*(shot.frames-1)/(project.fps||24);
}
