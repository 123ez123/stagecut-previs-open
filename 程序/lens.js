// 16:9 取景采用 36 mm 横向画幅。Three.js 存垂直视角，此换算保留旧工程原构图。
const halfHeight=36*9/16/2;
export const focalLength=fov=>halfHeight/Math.tan(fov*Math.PI/360);
export const verticalFov=mm=>2*Math.atan(halfHeight/mm)*180/Math.PI;
export function aimFromAngles(eye,aim,yaw,pitch){
 const d=Math.max(.01,Math.hypot(...aim.map((v,i)=>v-eye[i]))),yr=yaw*Math.PI/180,pr=pitch*Math.PI/180;
 return [eye[0]+d*Math.sin(yr)*Math.cos(pr),eye[1]+d*Math.sin(pr),eye[2]+d*Math.cos(yr)*Math.cos(pr)];
}
