import {Box3, PerspectiveCamera, Sphere, Vector3} from 'three';

// 局部道具只存在于镜头数据里。场景、俯视图和导出都按当前镜头读取。
export const closeupPresets={
 '手和前臂':[.086,.065,.34],
 '脚':[.095,.075,.25],
 '鞋子':[.11,.10,.28]
};

export function sceneBlocks(scene,shot){
 const shared=scene?.blocks||[],local=shot?.closeupProps;
 return local?.length?[...shared,...local]:shared;
}

export function clearCloseupFocus(shot){
 const part=shot.closeupProps?.find(b=>b.id===shot.fixtureFocus);
 if(!part)return;
 delete shot.fixtureFocus;
 if(shot.viewSubject===part.name)delete shot.viewSubject;
}

// 左右与前后半径采用旋转后的外包矩形。保守留边，防止连续添加时新物件盖住旧物件。
function footprint(block){
 const radians=(block.yaw||0)*Math.PI/180,scale=block.scale??1;
 const c=Math.abs(Math.cos(radians)),s=Math.abs(Math.sin(radians));
 return [(block.w*c+block.d*s)*scale/2,(block.w*s+block.d*c)*scale/2];
}

export function placeSceneProp(scene,shot,kind,size,camera,{name=kind,whitebox,actors=[]}={}){
 const [w,h,d]=size,eye=new Vector3().fromArray(camera.eye),target=new Vector3().fromArray(camera.aim);
 const forward=target.clone().sub(eye);forward.y=0;
 if(!forward.lengthSq())forward.z=-1;
 forward.normalize();
 const side=new Vector3(-forward.z,0,forward.x);
 const close=Object.hasOwn(closeupPresets,kind),floor=scene.floorOffset||0;
 const view=new PerspectiveCamera(camera.fov,16/9,.01,1500);
 view.position.copy(eye);view.lookAt(target);view.updateMatrixWorld();
 const blocks=sceneBlocks(scene,shot),occupied=[...blocks,...actors].map(block=>[block,...footprint(block)]);
 const stride=Math.max(.12,Math.min(4,Math.min(w,d)*.75));
 const center=close?target.clone().addScaledVector(forward,-.48):target;
 const point=new Vector3();
 let best=null,score=Infinity;
 const directions=[[0,0],[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]];
 for(const radius of [0,stride,stride*1.75,stride*2.7,stride*4,stride*6,Math.max(w,d)*1.15]){
  for(const [across,along] of radius?directions.slice(1):directions.slice(0,1)){
   point.copy(center).addScaledVector(side,radius*across).addScaledVector(forward,radius*along);
   // 允许新道具落在场地的薄铺面上。高物件仍作为障碍绕开。
   const ground=occupied.reduce((height,[b,hw,hd])=>{
    const scaled=b.h*(b.scale??1),top=b.y+scaled;
    return scaled<=.35&&top<=floor+.35&&Math.abs(point.x-b.x)<hw&&Math.abs(point.z-b.z)<hd?
      Math.max(height,top):height;
   },floor);
   const y=kind==='手和前臂'?Math.max(ground+.15,target.y-h/2):ground;
   if(occupied.some(([b,hw,hd])=>b.y+b.h*(b.scale??1)>y+.005&&b.y<y+h+.025&&
    Math.abs(point.x-b.x)<hw+w/2+.04&&Math.abs(point.z-b.z)<hd+d/2+.04))continue;
   const aim=point.clone().setY(y+h/2).project(view);
   const outside=Math.max(0,Math.abs(aim.x)-.78,Math.abs(aim.y)-.78);
   const cost=(aim.z < -1||aim.z > 1?50:0)+outside*10+Math.hypot(aim.x,aim.y)+radius*.05;
   if(cost<score){score=cost;best=[point.x,y,point.z];}
  }
 }
 // 狭小场地无合适落点时，保留原工程，交由用户选择可见的放置区域。
 if(!best)throw Error('取景附近没有无遮挡位置，请先换到较宽的画面或移动现有道具。');
 const baseName=name.slice(0,54);
 let n=1;while(blocks.some(b=>b.name===baseName+n))n++;
 const [x,y,z]=best.map(v=>Number(v.toFixed(3)));
 return {id:crypto.randomUUID(),kind,name:baseName+n,w,h,d,x,y,z,yaw:0,scale:1,
  color:close?'#d3c5b2':kind==='树'?'#63846c':kind==='灌木'?'#749175':'#98a59d',
  ...(whitebox?{whitebox:structuredClone(whitebox)}:{})};
}

export function frameCloseup(stage,block){
 const node=stage.set.children.find(n=>n.userData.fixture===block.id);
 const model=node?.userData.parts?.solid;
 if(!model)throw Error('本镜尚未显示这个道具。');
 model.updateWorldMatrix(true,true);
 const {center,radius}=new Box3().setFromObject(model,true).getBoundingSphere(new Sphere());
 const angle=block.yaw*Math.PI/180,side=new Vector3(Math.cos(angle),0,-Math.sin(angle));
 if(side.dot(stage.cam.position.clone().sub(center))<0)side.negate();
 // 从斜上方看，手掌和前臂的轮廓能同时留在画面里。
 side.y=.64;side.normalize();
 const fov=38,distance=Math.max(.15,radius/Math.sin(fov*Math.PI/360)*1.18);
 return {eye:center.clone().addScaledVector(side,distance).toArray(),aim:center.toArray(),fov,roll:0};
}
