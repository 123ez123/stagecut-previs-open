export function timelineIndex(shots){
 const starts=new Array(shots.length+1);starts[0]=0;
 for(let i=0;i<shots.length;i++)starts[i+1]=starts[i]+shots[i].frames;
 const total=starts.at(-1);
 return {total,starts,
  at(value){
   const global=Math.round(Math.max(0,Math.min(Number.isFinite(value)?value:0,total-1)));
   let lo=0,hi=shots.length-1;
   while(lo<hi){
    const middle=(lo+hi+1)>>1;
    if(starts[middle]<=global)lo=middle;else hi=middle-1;
   }
   return {index:lo,frame:global-starts[lo],global};
  }};
}

export function canApplyThumbnail({requested,current,wanted,key,attached,sameShot,playing,busy}){
 return requested===current&&wanted===key&&attached&&sameShot&&!playing&&!busy;
}
