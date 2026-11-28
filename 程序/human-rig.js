import {Vector3,Quaternion,MathUtils} from 'three';
const {clamp,degToRad:rad,radToDeg:deg}=MathUtils;
// 头相对于已旋转的躯干再转动。对白注视用世界空间眼高求解，否则俯身时会一直望向对方胸口。
// 在局部先转左右、再抬头（YXZ），+Z 是面片法线，因此朝上时局部 X 角度必须取负。
export function aimHumanRig(n,direction,beat){
 n.p.rotation.y=rad(direction.yaw);
 n.body.rotation.y=rad(direction.shoulder);
 const up=rad(direction.pitch),yaw=rad(direction.faceYaw);
 const face=new Vector3(Math.cos(up)*Math.sin(yaw),Math.sin(up),Math.cos(up)*Math.cos(yaw));
 face.applyQuaternion(n.body.getWorldQuaternion(new Quaternion()).invert());
 const localYaw=clamp(deg(Math.atan2(face.x,face.z))+beat.look,-76,76);
 const localPitch=clamp(deg(Math.atan2(face.y,Math.hypot(face.x,face.z)))+beat.pitch,-48,65);
 n.body.rotation.y=rad(clamp(direction.shoulder+beat.yaw,-48,48));
 n.head.rotation.set(-rad(localPitch),rad(localYaw),0,'YXZ');
}
