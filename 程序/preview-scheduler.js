// 一个绘制周期只提交最后一版场景；隐藏后撤销排队，导出和离屏取样不走这个队列。
export function createPreviewScheduler(paint,request=requestAnimationFrame,cancel=cancelAnimationFrame){
 let handle=null,requested=0,drawn=0,coalesced=0,canceled=0;
 return {
  invalidate(){
   requested++;
   if(handle!==null){coalesced++;return;}
   handle=request(()=>{handle=null;paint();drawn++;});
  },
  suspend(){if(handle!==null){cancel(handle);handle=null;canceled++;}},
  snapshot(){return {requested,drawn,coalesced,canceled,pending:handle!==null};},
 };
}
export function skipRepeatedFrame(previous,current){
 return previous===current;
}
