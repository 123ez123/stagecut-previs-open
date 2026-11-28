// 连续两帧中心点位移÷帧间秒数，即该帧间的平均速度；峰值帧号为区间末帧（从零开始）。
// 停留秒数仅统计小于等于 0.01 米/秒的可见帧间，过滤浮点微动；遇到隐藏、切镜不跨空缺计量。
export function frameMeter(fps){
 let previous=null,lastFrame=-2,intervals=0,still=0,meters=0,peakMps=0,peakFrame=0,groundDistance=0,peakGround=0;
 let firstActiveFrame=null,lastActiveFrame=null,firstFrame=null,activeSegments=0,reversals=0;
 let priorStep=null,movingMeters=0;
 return {
  add(frame,pt){
   if(firstFrame===null)firstFrame=frame;
   if(previous&&frame===lastFrame+1){
    const dx=pt[0]-previous[0],dy=pt[1]-previous[1],dz=pt[2]-previous[2];
    const d=Math.hypot(dx,dy,dz),horizontal=Math.hypot(dx,dz),v=d*fps;
    meters+=d;groundDistance+=horizontal;peakGround=Math.max(peakGround,horizontal*fps);
    intervals++;
    if(v<=.01){still++;priorStep=null;}
    else{
     // 运动发生在前一帧到本帧之间。记录边界帧，而不是只记总停留秒数。
     if(lastActiveFrame!==lastFrame){activeSegments++;priorStep=null;}
     firstActiveFrame??=lastFrame;lastActiveFrame=frame;movingMeters+=d;
     // 两个连续步长明显反向（夹角大于120°）时，前去又返回可能是两段导演动作。
     if(priorStep&&(dx*priorStep[0]+dy*priorStep[1]+dz*priorStep[2])<-.5*d*priorStep[3])reversals++;
     priorStep=[dx,dy,dz,d];
    }
    if(v>peakMps){peakMps=v;peakFrame=frame;}
   }
   previous=pt.slice(0,3);lastFrame=frame;
  },
  reading(){
   const durationSeconds=intervals/fps,activeSeconds=(intervals-still)/fps;
   return {meters,durationSeconds,meanMps:durationSeconds?meters/durationSeconds:0,
    activeSegments,firstActiveFrame,lastActiveFrame,reversals,firstSampleFrame:firstFrame,lastSampleFrame:lastFrame,sampledIntervals:intervals,
    activeSeconds,movingMeanMps:activeSeconds?movingMeters/activeSeconds:0,
    stationarySeconds:still/fps,peakMps,peakFrame,groundDistance,peakGround};
  }
 };
}
