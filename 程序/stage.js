import {createPreviewScheduler} from './preview-scheduler.js';
import {isSignalTransfer,signalPulse} from './signal-transfer.js';
import {inheritedFixture,fixturePose,propTransfer,transferPhase} from './fixture-motion.js';
import {raceCourse,drawRaceCourse,disposeRaceCourse,closestCourseFrame} from './race-course.js';
import {applyTracking,cameraRoll} from './camera-kits.js';
import {buildSilhouette,silhouetteBounds} from './silhouettes.js';
import {pickSceneTarget} from './framing-target.js';
import {sceneBlocks} from './closeup-props.js';
import {createCrowd} from './crowd.js';
import {stageSection,stageActor} from './reaction.js';
import {cameraEye,cameraProgress} from './camera-path.js';
import * as T from 'three';
import {createField,fieldFrame} from './energyfield.js';
import {elasticScale,perform,eventState,isSignalFixture,signalState} from './performance.js';
import {directedHuman,directedAttention,continuesAttention,resolveGlanceBeat} from './human-facing.js';
import {entryAttention} from './blocking-facing.js';
import {aimHumanRig} from './human-rig.js';
import {poseAt} from './posebeats.js';
import {takeFrameSample} from './keytrack.js';
import {buildCoast,coastFrame} from './coast.js';
import {motion,wheelPhase} from './motion.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
const V=(x,y,z)=>new T.Vector3(x,y,z);
const clamp=T.MathUtils.clamp,mix=T.MathUtils.lerp,rad=T.MathUtils.degToRad;
const materialCache=new Map(),geometryCache=new Map();
const flagColors={红:'#e33b30',黄:'#fdc639',蓝:'#317ce0',绿:'#37a966',白:'#f5f5ef',黑:'#292929'};
function mat(color){if(!materialCache.has(color))materialCache.set(color,new T.MeshStandardMaterial({color,roughness:.84}));return materialCache.get(color);}
function shape(key,create){if(!geometryCache.has(key))geometryCache.set(key,create());return geometryCache.get(key);}
const sphere=shape('sphere',()=>new T.SphereGeometry(1,24,16)),cube=shape('cube',()=>new T.BoxGeometry(1,1,1)),rod=shape('rod',()=>new T.CylinderGeometry(1,1,1,14));
function bowGeometry(){
 const outline=new T.Shape();
 outline.moveTo(-.46,-.5);outline.lineTo(.46,-.5);outline.lineTo(.5,.14);
 outline.lineTo(.27,.42);outline.lineTo(0,.5);outline.lineTo(-.27,.42);outline.lineTo(-.5,.14);outline.closePath();
 // 2D 轮廓先转到地面，再把挤出的高度移到原点两侧。
 return new T.ExtrudeGeometry(outline,{depth:1,bevelEnabled:false}).translate(0,0,-.5).rotateX(Math.PI/2);
}
function whitebox(parent,item,color){
 const dimensions=[item.w,item.h,item.d];
 for(const part of item.whitebox){
  const coords=part.center.map((value,i)=>value*dimensions[i]);
  const size=part.size.map((value,i)=>value*dimensions[i]);
  if(part.shape==='椭球')ball(parent,color,...coords,...size.map(v=>v/2));
  else if(part.shape==='圆柱')mesh(parent,rod,color,...coords,size[0]/2,size[1],size[2]/2);
  else if(part.shape==='船艏')mesh(parent,shape('whitebox-bow',bowGeometry),color,...coords,...size);
  else box(parent,color,...coords,...size);
 }
}
function mesh(parent,geom,col,x,y,z,sx,sy,sz){const n=new T.Mesh(geom,mat(col));n.position.set(x,y,z);n.scale.set(sx,sy,sz);n.castShadow=true;n.receiveShadow=true;parent.add(n);return n;}
function ball(p,c,x,y,z,a,b=a,d=a){return mesh(p,sphere,c,x,y,z,a,b,d);}
function box(p,c,x,y,z,a,b,d){return mesh(p,cube,c,x,y,z,a,b,d);}
function group(p,x=0,y=0,z=0){const g=new T.Group();g.position.set(x,y,z);p.add(g);return g;}
// 两个主形体承担轮廓；球面上的色片随头转动，背对镜头时会自然被球体挡住。
function puppet(scene,role){
 const p=group(scene),body=group(p),torso=box(body,role.color,0,.36,0,.31,.72,.22);
 const head=group(body,0,.86,0);
 ball(head,'#e8e5d9',0,0,0,.14);
 const face=mesh(head,shape('face-patch',()=>new T.SphereGeometry(.1415,28,10,0,Math.PI*2,0,.55).rotateX(Math.PI/2)),'#647671',0,0,0,1,1,1);
 face.castShadow=false;face.receiveShadow=false;
 // 圆头从侧后方看容易失去方向。扩大正面色片，并用短窄的后脑中线区别侧脸与后脑。
 // 两套正面几何共用一个网格，切旧镜时切回原色片，避免共面闪烁。
 const originalFace=face.geometry;
 const facingCap=role.profile==='人'&&!role.model&&!role.silhouette?
  shape('acting-face',()=>new T.SphereGeometry(.1415,32,12,0,Math.PI*2,0,1.16).rotateX(Math.PI/2)):null;
 const nape=facingCap?mesh(head,shape('acting-nape',()=>new T.SphereGeometry(.1415,5,8,1.5*Math.PI-.14,.28,1.03,.92)),'#939e98',0,0,0,1,1,1):null;
 if(nape){nape.visible=false;nape.castShadow=false;nape.receiveShadow=false;}
 const silhouette=!role.model&&buildSilhouette(role.silhouette,role.color);
 let axles=null;
 if(silhouette){
  body.add(silhouette.group);torso.visible=false;
  head.children.forEach(node=>node.visible=false);
  // 一小块正面标记提供视线方向，保留头部注视点供瞄准与主观机位使用。
  box(head,'#4c5859',0,0,silhouette.faceZ,.103,.05,.022);
 }else if(!role.model&&['汽车','赛车'].includes(role.profile)){
   torso.position.y=.35;head.position.set(0,.7,-.12);head.children.forEach(c=>c.visible=false);
   box(head,role.color,0,.06,0,.93,.48,1.32);
   box(head,'#536c70',0,.09,.66,.78,.28,.025);
   // 底盘直接随整车平移，轮子不会随避震产生的车身俯仰翘离地面。
   axles=group(p);
   for(const side of [-1,1]){
    for(const beam of [-1,1]){
     const wheel=group(axles,side*.593,.205,beam*.91);
     wheel.name='wheel_'+(beam===1?'front':'back')+'_'+(side===1?'left':'right');
     wheel.userData.side=side;wheel.userData.beam=beam;
     mesh(wheel,shape('tyre',()=>new T.CylinderGeometry(1,1,1,24).rotateZ(Math.PI/2)),'#344044',0,0,0,.16,.205,.205);
     // 旋转标记与轮心分开，让跟焦保持在轮轴中心，白模转速仍能看见。
     const hub=group(wheel,side*.081,0,0);hub.name='hub';
     ball(hub,'#8b9798',0,0,0,.014,.074,.074);
     box(hub,'#c6d2d2',side*.012,.038,0,.012,.13,.018);
    }
    box(body,'#f5f1cd',side*.43,.55,1.497,.23,.10,.012);
    box(body,'#632f33',side*.43,.54,-1.497,.24,.09,.012);
   }
 }else if(role.profile==='大型猫科'){head.position.set(0,.78,.74);}
 // 无线数据灯固定在白模上，前后均可看见；接收确认与发送灯分开着色。
 const radio=group(body);radio.visible=false;
 const signalMaterial=new T.MeshBasicMaterial({color:'#fcda52',toneMapped:false});
 if(['汽车','赛车'].includes(role.profile)){
  const w=role.widthScale||1,d=role.depthScale||1;
  // 车舱顶在归一高度 1.00。亮条底面高于车顶，前后两条位于保险杠外侧；
  // 侧拍、车外跟拍及前车遮挡车顶时仍有真实可见的发讯面。
  box(radio,'#fcda52',0,1.065,-.12,.72*w,.092,.18*d);
  for(const side of [-1,1])box(radio,'#fcda52',0,.58,side*1.51*d,.82*w,.116,.035);
 }else{
  for(const side of [-1,1])box(radio,'#fcda52',0,.66,side*.135,.11,.048,.028);
 }
 for(const lamp of radio.children)lamp.material=signalMaterial;
 const contact=ball(body,'#d5d2bf',-.18,.49,.06,.026);
 contact.visible=false;
 // 长方体前后轮廓相同，用一小条同色浅面标出胸口，可和脸片分别读出肩向与头向。
 const chestMark=role.profile==='人'&&!role.trim&&!role.model&&!role.silhouette?
  box(torso,'#'+new T.Color(role.color).lerp(new T.Color('#e3ebdf'),.48).getHexString(),0,.28,.513,.56,.054,.025):null;
 if(chestMark)chestMark.visible=false;
 if(role.trim){
  box(torso,role.trim,0,.33,.504,.86,.065,.017);
  box(torso,'#253b56',0,-.27,.505,.88,.10,.017);
 }
 if(role.glasses){
  // 眼镜随头部方向转动，使听者能读出博士的小幅点头。
  for(const side of [-1,1]){
   for(const yy of [-.017,.027])box(head,'#24474c',side*.059,yy,.130,.100,.009,.010);
   for(const xx of [-.046,.046])box(head,'#24474c',side*.059+xx,.005,.130,.008,.049,.010);
  }
  box(head,'#24474c',0,.017,.138,.036,.008,.009);
 }
 const glints=group(head);glints.visible=false;
 for(const side of [-1,1]){const light=ball(glints,'#fff2ae',side*.038,.015,.137,.012);light.material=new T.MeshBasicMaterial({color:'#fff3a6'});}
 const helmet=group(head),grips=group(body);helmet.visible=grips.visible=false;
 if(role.racingSuit){
  ball(helmet,role.color,0,0,0,.153,.153,.16);
  const visor=mesh(helmet,shape('race-visor',()=>new T.SphereGeometry(.157,28,12,-.93,1.86,.33*Math.PI,.31*Math.PI).rotateY(-Math.PI/2)), '#253d52',0,0,.006,1,1,1);visor.rotation.y=Math.PI;
  box(helmet,'#ffd064',0,.145,0,.045,.012,.095);
  for(const side of [-1,1]){const palm=ball(grips,'#e0ad76',side*.127,.37,.261,.037,.032,.043);palm.userData.side=side;}
 }
 const signal=role.signal&&ball(body,'#77ffb1',0,1.05,0,.095);
 if(signal){signal.material=new T.MeshBasicMaterial({color:'#77ffb1'});signal.visible=false;}
 return {p,body,torso,head,face,originalFace,facingCap,nape,chestMark,contact,radio,glints,helmet,grips,axles,silhouette,signal};
}
// 布景按实际摆位做成独立体块；每块有稳定编号，用场次共享的倍率以底面中心为基准缩放。
export function setPieces(kind){
 const parts=[];
 function add(id,name,xyz,size,color){parts.push({id,name,xyz,size,color});}
 add('ground','地面',[0,-.11,-2],[800,.2,800],'#b8b8ad');
 if(kind==='gallery'){
   for(const [row,z] of [-3.65,-7.8].entries()){
     for(const [col,x] of [-4.8,-1.6,1.6,4.8].entries())add('post'+row+'-'+col,(row?'后排':'前排')+'柱 '+(col+1),[x,1.12,z],[.37,2.24,.42],'#85958f');
     add('beam'+row,(row?'后排':'前排')+'横梁',[0,2.43,z],[10,.40,.44],'#b9bcb0');
   }
   add('rear','后墙',[0,2.7,-9.5],[25,5.4,.3],'#a0aca7');
   for(const [i,x] of [-5.3,5.3].entries())add('wall'+i,(i?'右':'左')+'侧墙',[x,1.92,-1],[.24,3.85,12],'#a6afa7');
 }else if(kind==='court'){
   for(let i=0;i<4;i++)add('step'+i,'台阶 '+(i+1),[0,.15+i*.13,-4.7-i*.45],[9,.3+i*.26,.49],'#b3b7af');
   for(const [i,x] of [-5,5].entries())add('rail'+i,(i?'右':'左')+'矮墙',[x,.50,-1],[.24,1,11],'#899a97');
   add('back','远景墙',[0,.85,-9],[17,1.7,1.4],'#9ca8a3');
 }
 return parts;
}
function paintCourseFixture(root,item,route){
 if(!route||item.kind!=='其他'||[item.w,item.h,item.d].some(n=>Math.abs(n-.6)>.001))return false;
 const label=item.name.split(/[（(]/)[0];
 // AI 尚未给尺寸的线路说明不占据实体体积；真正的路面和纵向虚线由赛道系统绘制。
 if(/赛道(?:地面|路面)?$|直道白线组/.test(label))return true;
 if(!/发车格|起跑格|刹车标|制动标/.test(label))return false;
 const sample=closestCourseFrame(route,item.x,item.z),stripe=group(root,item.x,.017+item.y,item.z);
 stripe.rotation.y=sample?Math.atan2(sample.dx,sample.dz):rad(item.yaw||0);stripe.scale.setScalar(item.scale||1);
 stripe.userData.fixture=item.id;stripe.userData.label=item.name;stripe.userData.paint=true;
 const tint=item.color||'#e5e7dc';
 if(/发车格|起跑格/.test(label)){
  box(stripe,tint,0,0,2,2.75,.014,.15);
  for(const side of [-1,1])box(stripe,tint,side*1.29,0,.6,.15,.014,2.8);
 }else for(const z of [-.4,.4])box(stripe,tint,0,0,z,8,.014,.24);
 return true;
}
function architecture(set,route){
 const root=new T.Group();
 if(route)drawRaceCourse(root,route,group,box,set);
 else if(set.road){const [x0,x1,z0,z1]=set.road,x=(x0+x1)/2,z=(z0+z1)/2;
   box(root,'#6e777a',x,-.025,z,x1-x0,.05,z1-z0);
   for(let k=z0+2;k<z1;k+=9)box(root,'#b9bdac',x,.004,k,.12,.01,3);
   // 连续的米制路标提供近景视差。相机与车辆同速时，观众仍能从路边判断速度。
   const step=Math.max(12,Math.ceil((z1-z0)/160/6)*6),first=Math.ceil(z0/step)*step,count=Math.max(0,Math.ceil((z1-first)/step));
   if(count){
    const post=new T.InstancedMesh(shape('road-marker',()=>new T.BoxGeometry(1,1,1)),mat('#e4dbbc'),count*2),matrix=new T.Matrix4();
    for(let k=0;k<count;k++)for(let j=0;j<2;j++){
     matrix.makeScale(.17,k%4===0?1.35:.8,.22).setPosition(j?x1+.32:x0-.32,k%4===0?.675:.4,first+k*step);
     post.setMatrixAt(k*2+j,matrix);
    }
    root.add(post);
   }
   for(const edge of [x0,x1])box(root,'#b8beaf',edge,.13,z,.18,.26,z1-z0);
 }
 for(const piece of setPieces(set.kind)){
   const [x,y,z]=piece.xyz,[w,h,d]=piece.size;
   const base=group(root,x,y-h/2+(piece.id==='ground'?(set.floorOffset||0)-(route?.14:0):0),z);
   box(base,piece.id==='ground'&&set.floorColor?set.floorColor:piece.color,0,h/2,0,w,h,d);
   base.scale.setScalar(set.pieceScales?.[piece.id]??1);
 }
 for(const item of set.blocks||[]){
   if(paintCourseFixture(root,item,route))continue;
   const support=item.supportId&&set.blocks.find(b=>b.id===item.supportId);
   const base=group(root,item.x,support?support.y+support.h*support.scale:item.y,item.z);base.rotation.y=rad(item.yaw);base.scale.setScalar(item.scale);
   base.userData.fixture=item.id;base.userData.label=item.name;
   if(item.motionActor&&Array.isArray(item.motionOrigin)&&item.motionOrigin.length===4){
    base.userData.motionActor=item.motionActor;base.userData.motionOrigin=item.motionOrigin;
    base.userData.motionCarrier=!!item.motionCarrier;base.userData.fixtureHeight=item.h;
   }
   if(item.kind==='标线'&&item.h*item.scale<=.025)base.userData.paint=true;
   const w=item.w,h=item.h,d=item.d,c=/^#[a-f0-9]{6}$/i.test(item.color||'')?item.color:'#98a59d';
   const solid=group(base),broken=group(base);broken.visible=false;base.userData.parts={solid,broken};
   if(item.whitebox?.length){
     whitebox(solid,item,c);
   }else if(isSignalFixture(item)){
    // 双面信号头从赛道两侧都可辨认。暗灯保留形状，亮灯独立于场景曝光。
    const wide=w>h*1.3,headW=wide?w:Math.min(w,h*.78),headH=wide?h:Math.min(h,Math.max(headW*1.6,h*.38));
    const bodyY=h-headH/2,r=Math.min(wide?headW*.20:headW*.35,wide?headH*.36:headH*.18);
    if(h>headH)box(solid,'#455159',0,(h-headH)/2,0,headW*.16,h-headH,d*.39);
    box(solid,'#24323b',0,bodyY,0,headW,headH,d*.62);
    const lamps=base.userData.lamps={};
    for(const [state,color,sign] of [['red','#ff302d',1],['green','#14ff72',-1]]){
     const x=wide?-sign*headW*.24:0,y=wide?bodyY:bodyY+sign*headH*.235;
     const lit=lamps[state]=group(solid);
     const key='signal-'+state;
     if(!materialCache.has(key))materialCache.set(key,new T.MeshBasicMaterial({color,toneMapped:false}));
     for(const face of [-1,1]){
      ball(solid,'#364047',x,y,face*d*.31,r,r,d*.13);
      const lamp=ball(lit,color,x,y,face*d*.36,r*.93,r*.93,d*.12);
      lamp.material=materialCache.get(key);
      // 细侧灯给侧拍与过肩机位同样的红绿提示。
      if(!wide){const edge=box(lit,color,face*headW*.5,y,0,.012,r*.80,d*.36);edge.material=lamp.material;}
     }
    }
   }else if(item.kind==='手和前臂'){
     box(solid,c,0,h*.49,-d*.145,w*.72,h*.98,d*.71);
     box(solid,c,0,h*.35,d*.34,w,h*.70,d*.32);
   }else if(item.kind==='脚'||item.kind==='鞋子'){
     box(solid,c,0,h*.27,0,w,h*.54,d);
     box(solid,c,0,h*.61,-d*.18,w*.88,h*.78,d*.55);
   }else if(item.kind==='树'){
     mesh(solid,rod,'#62594d',0,h*.24,0,w*.065,h*.48,d*.065);
     ball(solid,item.color?c:'#63846c',0,h*.66,0,w/2,h*.34,d/2);
   }else if(item.kind==='灌木'){
     ball(solid,item.color?c:'#749175',0,h*.5,0,w/2,h/2,d/2);
   }else if(item.kind==='坐垫'||(item.kind==='其他'&&/坐垫|圆垫|落脚垫/.test(item.name))){
     mesh(solid,rod,c,0,h/2,0,w/2,h,d/2);
   }else if(['桌子','椅子'].includes(item.kind)){
     const top=item.kind==='椅子'?h*.54:h;
     box(solid,c,0,top*.95,0,w,top*.10,d);
     for(const k of [-1,1])for(const j of [-1,1])box(solid,c,k*w*.42,top*.45,j*d*.40,w*.07,top*.9,d*.10);
     if(item.kind==='椅子')box(solid,c,0,h*.76,-d*.43,w,h*.45,d*.12);
   }else if(['手推车','置物架'].includes(item.kind)){
     const mobile=item.kind==='手推车',bottom=mobile?h*.19:.055;
     for(const y of [bottom,h*.54,h*.96])box(solid,c,0,y,0,w,Math.min(.035,h*.04),d);
     for(const x of [-.46,.46])for(const z of [-.43,.43]){
       box(solid,c,w*x,(h+bottom)/2,d*z,.025,h-bottom,.025);
       if(mobile)ball(solid,'#43514f',w*x,h*.08,d*z,.049,.058,.038);
     }
   }else if(item.kind==='墙' && (set.blocks||[]).some(b=>b.kind==='窗框')){
     // 共面的窗在墙上开洞。把墙分为若干窄片，保留各窗洞上下、左右的实体。
     const a=rad(item.yaw),sin=Math.sin(a),cos=Math.cos(a),holes=[];
     for(const f of set.blocks.filter(b=>b.kind==='窗框')){
       const dx=f.x-item.x,dz=f.z-item.z,unit=item.scale;
       if(Math.abs(Math.sin(rad(f.yaw-item.yaw)))>.02||Math.abs(dx*sin+dz*cos)>(d*unit+f.d*f.scale)*.5+.02)continue;
       const x=(dx*cos-dz*sin)/unit,l=Math.max(-w/2,x-f.w*f.scale/(2*unit)),r=Math.min(w/2,x+f.w*f.scale/(2*unit));
       const bottom=Math.max(0,(f.y-item.y)/unit),top=Math.min(h,(f.y+f.h*f.scale-item.y)/unit);
       if(r>l&&top>bottom)holes.push({l,r,bottom,top});
     }
     const cuts=[...new Set([-w/2,w/2,...holes.flatMap(o=>[o.l,o.r])])].sort((l,r)=>l-r);
     for(let i=1;i<cuts.length;i++){
       const left=cuts[i-1],right=cuts[i],x=(left+right)/2;let bottom=0;
       const strip=(lo,hi)=>{if(hi-lo>.001)box(solid,c,x,(hi+lo)/2,0,right-left,hi-lo,d);};
       for(const o of holes.filter(o=>x>o.l&&x<o.r).sort((a,b)=>a.bottom-b.bottom)){strip(bottom,o.bottom);bottom=Math.max(bottom,o.top);}
       strip(bottom,h);
     }
   }else if(item.kind==='窗框'){
     const open=item.open===true||/敞开|开启窗洞|无中梃/.test(item.name);
     for(const x of open?[-.48,.48]:[-.48,0,.48])box(solid,c,x*w,h*.5,0,.032,h,d);
     for(const y of [.02,.98])box(solid,c,0,h*y,0,w,.032,d);
   }else if(item.kind==='抽屉柜'){
     box(solid,c,0,h*.49,0,w,h*.98,d*.96);
     for(const y of [.2,.5,.8]){box(solid,'#aeb7ae',0,h*y,d*.49,w*.93,h*.27,.018);box(solid,'#64736e',0,h*y,d*.52,w*.25,.035,.025);}
   }else if(item.kind==='摊开的书'){
     box(solid,'#615b51',0,h*.16,0,w,h*.32,d);
     for(const side of [-1,1])box(solid,'#efe7cf',side*w*.25,h*.63,0,w*.475,h*.68,d*.97);
   }else if(item.kind==='浴缸'){
     box(solid,'#cad2ca',0,h*.10,0,w,h*.2,d);
     for(const side of [-1,1]){box(solid,'#c6cfc9',side*w*.47,h*.52,0,w*.06,h*.96,d);box(solid,'#c6cfc9',0,h*.52,side*d*.46,w,h*.96,d*.08);}
   }else if(item.kind==='门'){
     for(const side of [-1,1])box(solid,c,side*w*.48,h*.5,0,w*.09,h,d);
     box(solid,c,0,h*.98,0,w,h*.06,d);if(item.closed)box(solid,'#899993',0,h*.48,0,w*.88,h*.91,d*.55);
   }else if(item.kind==='标线'){
     if(/终点线|计时线/.test(item.name))for(let j=0;j<12;j++)box(solid,j%2?'#273740':'#faf9f4',w*((j+.5)/12-.5),h*.5,0,w/12,h,d);
     else box(solid,item.color||'#f2eee1',0,h*.5,0,w,h,d);
   }else if(item.kind==='车'){box(solid,c,0,h*.34,0,w,h*.68,d);box(solid,c,0,h*.81,-d*.07,w*.85,h*.38,d*.53);}
   else box(solid,c,0,h/2,0,w,h,d);
   // 双面纸卡的正反面使用独立材质，翻面前不会透出照片内容。
   for(const [side,source] of [[1,item.frontImage],[-1,item.backImage]]){
     if(!/^data:image\/(png|jpeg|webp);base64,/i.test(source||''))continue;
     let resolveTexture,rejectTexture;const ready=new Promise((ok,fail)=>{resolveTexture=ok;rejectTexture=fail;});
     const tex=new T.TextureLoader().load(source,resolveTexture,undefined,rejectTexture);tex.colorSpace=T.SRGBColorSpace;
     const face=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tex}));
     face.rotation.y=side<0?Math.PI:0;face.position.set(0,h/2,side*(d/2+.0005));solid.add(face);
     (root.userData.texturesReady??=[]).push(ready);
   }
   base.userData.origin=base.position.clone();base.userData.yaw=base.rotation.y;
   for(const side of [-1,1]){const slab=box(broken,c,side*w*.25,h*.11,0,w*.47,h*.11,d);slab.rotation.z=side*.26;}

 }
 return root;
}
// 在布景的局部平面上求接触点，旋转或缩放桌子后，物件仍停在同一处桌面。
function fixturePoint(f,hand,height,marginX,marginZ,uv=null,node=null){
 if(node){
  // 桌面有平移、侧倾或托在另一物体上时，先在它的局部空间定位，再投回舞台。
  const local=node.worldToLocal(hand.clone());
  local.x=uv?uv[0]*f.w:clamp(local.x,-f.w*marginX,f.w*marginX);
  local.z=uv?uv[1]*f.d:clamp(local.z,-f.d*marginZ,f.d*marginZ);
  local.y=(height-f.y)/f.scale;
  return node.localToWorld(local);
 }
 const a=rad(f.yaw),c=Math.cos(a),s=Math.sin(a),dx=hand.x-f.x,dz=hand.z-f.z;
 const width=f.w*f.scale,depth=f.d*f.scale;
 const u=uv?uv[0]*width:clamp(c*dx-s*dz,-width*marginX,width*marginX);
 const v=uv?uv[1]*depth:clamp(s*dx+c*dz,-depth*marginZ,depth*marginZ);
 return V(f.x+c*u+s*v,height,f.z-s*u+c*v);
}
export const propKey=prop=>prop?.id || prop?.name?.trim() || '钥匙';
export function propSize(p,prop){return p.propSizes?.find(v=>v.id===propKey(prop))?.scale??1;}
export function poseKeys(a,type){
 if(a[type])return a[type];
 if(a.takeKeys?.length&&['look','lookUp'].includes(type)){const j=type==='look'?7:8;return [a.takeKeys[0][j],a.takeKeys.at(-1)[j]];}
 if(type==='lean'&&a.action==='低身')return [12,12];
 return [0,0];
}
const assetCache=new Map();
function loadAsset(asset){
 if(!assetCache.has(asset.data)){
  let promise;
  if(asset.type==='image'){
    promise=new T.TextureLoader().loadAsync(asset.data).then(tex=>{tex.colorSpace=T.SRGBColorSpace;const image=tex.image;const pl=new T.Mesh(new T.PlaneGeometry(6*image.width/image.height,6),new T.MeshBasicMaterial({map:tex,side:T.DoubleSide}));return pl;});
  }else{
    const bytes=Uint8Array.from(atob(asset.data.split(',')[1]),c=>c.charCodeAt(0));
    // 只接受自包含 GLB，资源请求限制在内嵌数据和加载器生成的本地 blob。
    const manager=new T.LoadingManager();manager.setURLModifier(url=>{if(!/^(blob:|data:)/.test(url))throw Error('请把贴图嵌入 GLB');return url;});
    promise=new GLTFLoader(manager).parseAsync(bytes.buffer,'').then(g=>g.scene);
  }
  assetCache.set(asset.data,promise);
 }return assetCache.get(asset.data);
}
export class Stage{
 constructor(host,opts={}){
  this.host=host;this.world=new T.Scene();this.world.background=new T.Color('#adb7ac');this.world.fog=new T.FogExp2('#b6bcae',.037);
  this.hasWebGL=opts.geometryOnly!==true;
  if(this.hasWebGL){
   try{this.r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});}
   catch(error){if(!opts.allowGeometryOnly)throw error;this.hasWebGL=false;}
  }
  if(this.hasWebGL){
   this.r.setPixelRatio(1);this.r.shadowMap.enabled=true;this.r.shadowMap.type=T.PCFShadowMap;
   this.r.toneMapping=T.ACESFilmicToneMapping;this.r.toneMappingExposure=1.03;
  }else{
   // 仍用同一份 Three.js 场景和相机做几何计算；不交付空白截图或视频。
   const canvas=document.createElement('canvas');canvas.hidden=true;
   this.r={domElement:canvas,setSize(w,h){canvas.width=w;canvas.height=h;},render(){},dispose(){},forceContextLoss(){}};
  }
  host.append(this.r.domElement);
  this.world.add(new T.HemisphereLight(0xfff1da,0x94969c,1.72));const sun=new T.DirectionalLight(0xffdfa5,2.7);sun.position.set(-3.9,7.8,3);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-6,right:6,top:6,bottom:-6,near:.1,far:25});sun.shadow.normalBias=.017;sun.shadow.bias=-.0003;this.world.add(sun);
  this.cam=new T.PerspectiveCamera(40,16/9,.012,1500);this.cast={};this.sceneSignature=null;this.actorSignature=null;this.serial=0;this.ready=Promise.resolve();
  this.previewScheduler=opts.onDemand&&this.hasWebGL?createPreviewScheduler(()=>this.r.render(this.world,this.cam)):null;
  this.lightTrail=group(this.world);this.lightTrail.visible=false;
  for(const [width,tint] of [[1,'#a7f7ff'],[.48,'#ffffff']]){
   const streak=new T.Mesh(sphere,new T.MeshBasicMaterial({color:tint,transparent:true,opacity:width===1?.6:1,depthWrite:false}));
   streak.scale.set(width,width,.98);streak.renderOrder=3;this.lightTrail.add(streak);
  }
  this.prop=group(this.world);const ring=new T.Mesh(new T.TorusGeometry(.012,.0022,10,28),mat('#ffc55c'));this.prop.add(ring);box(this.prop,'#df9d37',.026,-.005,0,.044,.007,.003);box(this.prop,'#df9d37',.044,-.009,0,.010,.012,.003);
  this.propVariants={'环形':this.prop.children.slice()};
  this.propVariants['盒子']=[box(this.prop,'#c99a51',0,0,0,.16,.12,.13)];
  this.propVariants['信封']=[box(this.prop,'#eee0a7',0,0,0,.22,.14,.018)];
  const flag=group(this.prop);box(flag,'#594536',0,.36,0,.025,.76,.025);
  this.flagCloth=box(flag,'#fdc639',.215,.565,0,.43,.31,.018);
  this.propVariants['信号旗']=[flag];
  this.propVariants['光点']=[ball(this.prop,'#ffe082',0,0,0,.08)];
  if(!opts.offscreen&&this.hasWebGL){
   this.orbit=new OrbitControls(this.cam,this.r.domElement);this.orbit.enabled=false;this.orbit.minDistance=this.cam.near*2;this.orbit.maxDistance=this.cam.far;this.orbit.enableDamping=false;
   this.orbit.addEventListener('change',()=>{
    if(!this.userOrbit)return;
    // 低机位绕主体旋转时可能瞬间钻入地板，先限制眼点高度，再存入这一端机位。
    if(Number.isFinite(this.orbitFloor)&&this.cam.position.y<this.orbitFloor){
     this.cam.position.y=this.orbitFloor;this.cam.lookAt(this.orbit.target);
    }
    if(this.currentRoll)this.cam.rotateZ(this.currentRoll);
    this.renderPreview();this.onOrbit?.(this.cameraData());
   });
  }
  this.resize(960,540);
 }
 renderPreview(){
  if(!this.hasWebGL)return;
  if(this.previewScheduler)this.previewScheduler.invalidate();
  else this.r.render(this.world,this.cam);
 }
 suspendPreview(){this.previewScheduler?.suspend();}
 previewMetrics(){return this.previewScheduler?.snapshot()??null;}
 resize(w,h){this.r.setSize(w,h,false);this.cam.aspect=w/h;this.cam.updateProjectionMatrix();}
 actorTarget(id){
  const n=this.cast[id];if(!n?.p.visible)return null;
  return this.motionCarriers?.has(id)?this.subjectPoint(id,.6).toArray():n.head.getWorldPosition(V()).toArray();
 }
 silhouetteCamera(id,cam){
  const n=this.cast[id];if(!n?.silhouette||!n.p.visible)return null;
  // 用真正的翼展/星角/树冠测取景，既保留角色正脸，也给上下运动留出余量。
  const box=silhouetteBounds(n.silhouette.group),center=box.getCenter(V()),target=n.head.getWorldPosition(V());
  const facing=V(0,0,1).applyQuaternion(n.p.getWorldQuaternion(new T.Quaternion()));facing.y=0;facing.normalize();
  const old=V().fromArray(cam.eye).sub(center),side=V(facing.z,0,-facing.x);
  const dir=facing.clone().addScaledVector(side,old.dot(side)>=0?.32:-.32);dir.y=.13;dir.normalize();
  const right=V(dir.z,0,-dir.x).normalize(),up=dir.clone().cross(right).normalize();
  const tan=Math.tan(rad(cam.fov)/2);let d=.13;
  for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
   const delta=V(x,y,z).sub(target);
   d=Math.max(d,delta.dot(dir)+Math.max(Math.abs(delta.dot(up))/(tan*.74),Math.abs(delta.dot(right))/(tan*16/9*.78)));
  }
  return {...cam,eye:target.clone().addScaledVector(dir,d).toArray(),aim:target.toArray()};
 }
 pickFrame(clientX,clientY){
  return pickSceneTarget(this,clientX,clientY);
 }
 cameraData(){return {eye:this.cam.position.toArray(),aim:(this.orbit?.target||this.cameraAim).toArray(),fov:this.cam.fov};}
 prepare(p,shot){
  const base=p.sets.find(v=>v.id===shot.scene),blocks=sceneBlocks(base,shot);
  const set=shot.closeupProps?.length?{...base,blocks}:base;
  const route=raceCourse(p,base);const signature=(route?.signature||'')+'|'+set.id+'|'+(set.sky||'')+'|'+JSON.stringify([set.road,set.coast,set.floorOffset,set.floorColor,set.crowds])+'|'+set.kind+'|'+JSON.stringify(blocks)+'|'+JSON.stringify(set.pieceScales||{})+'|'+(set.assets||[]).map(a=>[a.id,a.x,a.y,a.z,a.scale,a.yaw].join(',')).join('|');
  if(signature!==this.sceneSignature){
    this.world.background.set(set.sky||'#adb7ac');
    const ambient=this.world.getObjectByProperty('type','HemisphereLight'),sun=this.world.getObjectByProperty('type','DirectionalLight');
    ambient.color.set(set.sky?'#edf6ff':'#fff1da');ambient.groundColor.set(set.sky?'#778eaa':'#94969c');sun.color.set(set.sky?'#ffefdb':'#ffdfa5');this.world.fog.color.set(set.sky||'#b6bcae');this.world.fog.density=route?.002:set.sky?.015:set.road?.002:.026;this.sceneSignature=signature;const serial=++this.serial;if(this.set){disposeRaceCourse(this.set);this.world.remove(this.set);}
    this.crowd?.mesh.dispose();
    this.set=architecture(set,route);this.world.add(this.set);
    this.crowd=createCrowd(this.set,set.crowds);
    this.coast=set.coast?buildCoast(this.set,set.coast):null;
    if(this.coast){this.world.fog.density=.0048;this.cam.near=.06;}else this.cam.near=route?.08:.012;
    this.sceneReady=Promise.all([...(this.set.userData.texturesReady||[]),...(set.assets||[]).map(async asset=>{
      const template=await loadAsset(asset);if(serial!==this.serial)return;const item=template.clone(true);
      item.userData.auditAsset=asset.name||"场景模型";item.position.set(asset.x,asset.y,asset.z);item.scale.setScalar(asset.scale);item.rotation.y=rad(asset.yaw);this.set.add(item);
    })]);
  }
  const actors=p.roles.map(r=>[r.id,r.color,r.profile,r.silhouette,r.trim,r.glasses,r.model?.id,r.signal].join('~')).join('|');
  if(actors!==this.actorSignature){
   Object.values(this.cast).forEach(r=>this.world.remove(r.p));this.cast=Object.fromEntries(p.roles.map(r=>[r.id,puppet(this.world,r)]));this.actorSignature=actors;
   // 自包含角色模型和场景资产共用加载器，导出首帧之前等待两者就绪。
   this.castReady=Promise.all(p.roles.filter(r=>r.model).map(async role=>{
    const node=this.cast[role.id],loaded=await loadAsset(role.model);if(node!==this.cast[role.id])return;
    const model=loaded.clone(true);node.body.add(model);node.model=model;node.torso.visible=node.head.visible=false;
   }));
  }
  if(this.lastSceneReady!==this.sceneReady||this.lastCastReady!==this.castReady){
   this.lastSceneReady=this.sceneReady;this.lastCastReady=this.castReady;
   const version=this.serial;this.ready=Promise.all([this.sceneReady,this.castReady]);
   this.ready.then(()=>{if(this.serial===version&&(set.assets?.length||p.roles.some(r=>r.model)))this.onAssetsReady?.();}).catch(e=>this.onError?.(e.message));
  }
 }
 at(p,shot,t,render=true){
  this.prepare(p,shot);t=clamp(t,0,1);
  if(this.crowd){
   let first=shot.crowdStartFrame??0;
   if(shot.crowdStartFrame==null)for(const earlier of p.shots){if(earlier.id===shot.id)break;first+=earlier.frames;}
   this.crowd.update((first+t*(shot.frames-1))/24);
  }
  const timeline={p,shot,t};
  if(shot.takeWindows)({p,shot,t}=stageSection(p,shot,t,'scene'));
  for(const fixture of this.set.children){
    const parts=fixture.userData.parts;if(!parts)continue;
    // 纸片、照片等用相对关键帧，移动整个布景后道具轨迹仍与布景一致。
    const windows=shot.fixtureVisibility?.[fixture.userData.fixture];
    fixture.visible=!windows||windows.some(([lo,hi])=>lo<=t&&t<=hi);
    const track=shot.fixtureKeys?.[fixture.userData.fixture]||inheritedFixture(p,shot,fixture.userData.fixture);
    if(track?.length){
      const [,x,y,z,rx,ry,rz]=fixturePose(track,t);
      fixture.position.copy(fixture.userData.origin).add(V(x,y,z));
      fixture.rotation.set(rad(rx),fixture.userData.yaw+rad(ry),rad(rz));
      fixture.userData.animated=true;
    }else if(fixture.userData.animated){
      fixture.position.copy(fixture.userData.origin);fixture.rotation.set(0,fixture.userData.yaw,0);fixture.userData.animated=false;
    }
    if(fixture.userData.lamps){
     const color=signalState(p,shot,fixture.userData.label,t);
     fixture.userData.lamps.red.visible=color==='red';fixture.userData.lamps.green.visible=color==='green';
    }
    const damaged=eventState(p,shot,fixture.userData.label,t,'损坏');parts.solid.visible=!damaged;parts.broken.visible=damaged;
  }
  const communicating=isSignalTransfer(p,shot);
  const pulse=communicating?signalPulse(shot,t*(shot.frames-1)):null;
  // 主观镜头临时隐藏本人的头壳，切回客观机位时恢复原先的显示状态。
  if(this.hiddenForView){for(const [n,visible] of this.hiddenForView)n.visible=visible;this.hiddenForView=null;}
  for(const n of Object.values(this.cast))n.p.visible=false;
  const attentionPass=[];
  for(const action of timeline.shot.actions){
   const {p,shot,t,a}=stageActor(timeline.p,timeline.shot,action,timeline.t);
   const role=p.roles.find(r=>r.id===a.actor),n=this.cast[a.actor];if(!n||role.framingAnchor)continue;
   // 站位继承角色规则，浮空优先于局部步态。速度改变抵达过程，起点和终点仍对齐剪点。
   const local=clamp((t-(a.holdIn||0))/(1-(a.holdOut||0)-(a.holdIn||0)),0,1);
   const plan=motion(p,shot,a),pose=perform(a,role,shot,t,plan),sample=pose.pos,[x,air,z]=sample.position;
   const smooth=a.teleport||plan.distance>.005?sample.fraction:local*local*(3-2*local);
   const authored=!a.teleport&&a.takeKeys?takeFrameSample(shot,a,t):null;
   const yaw=authored?authored[4]:pose.yaw,vehicle=['汽车','赛车'].includes(role.profile),cat=role.profile==='大型猫科';
   const [wide,tall]=elasticScale(a.elastic,t*(shot.frames-1));
   const showFacing=directedHuman(a,role);
   if(n.chestMark)n.chestMark.visible=showFacing;
   if(n.facingCap){n.face.geometry=showFacing?n.facingCap:n.originalFace;n.nape.visible=showFacing;}
   if(vehicle)n.p.userData.speedKph=sample.speed*3.6;
   n.body.visible=true;n.p.visible=true;n.p.scale.setScalar(role.height*pose.scale);
   n.body.scale.set(wide,tall,wide);n.p.rotation.y=rad(yaw);n.p.position.set(x,air+pose.altitude,z);
   if(n.signal){
    const color=signalState(p,shot,role.name,t,'off');
    n.signal.visible=color!=='off';n.signal.material.color.set(color==='green'?'#77ffb1':'#ff6048');
   }
   const angle=(field)=>{const [first,last]=poseKeys(a,field);return mix(first,last,smooth);};
   // 只做一次起势和收势。沿身体前方的加速位移可以产生小幅倾斜，停住时完全静止。
   const displacement=Math.hypot(a.end[0]-a.start[0],a.end[1]-a.start[1]);
   const envelope=4*local*(1-local);
   let lean=angle('lean');
   if(!a.lean&&displacement>.01&&['走','跑','跳越'].includes(a.action)){
     const forward=((a.end[0]-a.start[0])*Math.sin(rad(yaw))+(a.end[1]-a.start[1])*Math.cos(rad(yaw)))/displacement;
     lean=forward*Math.min(9,2*sample.speed);
   }
   if(plan.walkFacing&&!a.manualLean&&(!a.lean||a.lean.every(value=>Math.abs(value)<.01))){
    // 方块人只有重心倾向。用实际速度区分刚起步、快跑与停稳，不另加无意义的抖动或迈腿。
    lean=Math.min(11,2.8*sample.speed);
   }
   n.body.rotation.set(vehicle&&!n.model?0:rad(lean),0,vehicle&&!n.model?0:-rad(angle('bank')));
   n.torso.scale.y=vehicle?(n.axles ? .48 : .67):cat?.55:a.action==='坐着'?.39:.72;
   n.torso.position.y=vehicle?(n.axles ? .45 : .35):cat?.43:a.action==='坐着'?.45:.36;
   n.torso.scale.x=(vehicle?1.226:cat?.46:.31)*(role.widthScale??1);n.torso.scale.z=(vehicle?2.993:cat?1.5:.22)*(role.depthScale??1);
   if(a.mount){const u=sample.fraction;n.torso.scale.y=mix(.72,.39,u);n.torso.position.y=mix(.36,.45,u);}
   if(!vehicle&&!cat)n.head.position.y=a.mount?mix(.86,.79,sample.fraction):a.action==='坐着'?.79:.86;
   if(n.silhouette){
    n.silhouette.group.scale.set(role.widthScale??1,1,role.depthScale??1);
    n.head.position.set(0,n.silhouette.faceY,0);n.head.scale.z=role.depthScale??1;
   }
   if(a.dismount&&!vehicle&&!cat){
    // 车手下车时先保留坐姿，髋部离开坐垫后才展开身体，避免切镜即立起穿过车壳。
    const u=T.MathUtils.smoothstep(t,a.dismount[0],a.dismount[1]);
    n.torso.scale.y=mix(.39,.72,u);n.torso.position.y=mix(.45,.36,u);n.head.position.y=mix(.79,.86,u);
   }
   n.head.rotation.order='XYZ';
   const look=poseKeys(a,'look');n.head.rotation.y=rad(look[0]+(((look[1]-look[0]+540)%360)-180)*pose.head);
   n.head.rotation.x=-rad(mix(...poseKeys(a,'lookUp'),pose.head));
   if(a.gaze?.length){
    const end=a.gaze.findIndex(k=>k.t>=t),b=a.gaze[end<0?a.gaze.length-1:end],first=a.gaze[Math.max(0,(end<0?a.gaze.length-1:end)-1)];
    const g=b.t===first.t?1:T.MathUtils.smoothstep(t,first.t,b.t);
    n.head.rotation.y=rad(mix(first.yaw,b.yaw,g));n.head.rotation.x=-rad(mix(first.pitch,b.pitch,g));
   }
   n.grips.visible=!!(authored&&role.racingSuit&&authored[9]>.02);
   n.helmet.visible=!!(!n.silhouette&&role.racingSuit&&shot.coastCue?.helmet!==false);
   if(authored){
    n.body.rotation.set(rad(authored[5]),0,-rad(authored[6]));
    n.head.rotation.y=rad(authored[7]);n.head.rotation.x=-rad(authored[8]);
    for(const hand of n.grips.children){hand.position.y=.37+.10*(1-authored[9]);hand.position.z=.26-.12*(1-authored[9]);}
   }
   if(n.axles){
    // 对真实速度在前后两帧取差。正向提速车头略抬，减速车头下沉，匀速回正。
    const frameSpan=Math.max(1,shot.frames-1),dt=2/frameSpan,left=Math.max(0,t-dt),right=Math.min(1,t+dt);
    const forward=(a.end[0]-a.start[0])*Math.sin(rad(yaw))+(a.end[1]-a.start[1])*Math.cos(rad(yaw));
    const acceleration=(plan.frameAt(right).speed-plan.frameAt(left).speed)*24/(Math.max(1e-6,right-left)*frameSpan);
    const direction=forward<-.015?-1:1;
    const pitch=authored?authored[5]:a.lean?angle('lean'):clamp(-acceleration*direction*.52,-5,5);
    n.body.rotation.x=rad(pitch);n.body.rotation.z=-rad(authored?authored[6]:angle('bank'));
    const width=role.widthScale??1,depth=role.depthScale??1;
    const phase=wheelPhase(p,shot,a,role,plan,sample.fraction,pose.scale);
    for(const wheel of n.axles.children){
     wheel.position.set(wheel.userData.side*.593*width,.205,wheel.userData.beam*.91*depth);
     wheel.getObjectByName('hub').rotation.x=phase;
    }
   }
   const beat=resolveGlanceBeat(a,shot,t,plan,poseAt(a.poseCues,t*(shot.frames-1)));
   n.body.rotation.y=rad(beat.yaw);
   n.body.rotation.x+=rad(beat.lean);n.body.rotation.z-=rad(beat.bank);
   n.head.rotation.y+=rad(beat.look);n.head.rotation.x-=rad(beat.pitch);
   if(plan.walkFacing)n.body.rotation.y=clamp(n.body.rotation.y,rad(-48),rad(48));
   if(directedHuman(a,role)&&!a.manualAttention&&!a.gaze?.length){
    n.head.rotation.y=clamp(n.head.rotation.y,rad(-76),rad(76));
    n.head.rotation.x=clamp(n.head.rotation.x,rad(-65),rad(48));
    if(a.attention?.length)attentionPass.push({p,shot,t,a,role,n,pose,plan,beat});
   }
   // 俯身取物时脚底留在地面，压低躯干并带动头部。旧工程的腾空与摔落轨迹仍使用原坐标。
   if(a.groundedCrouch&&air<0){
    const drop=Math.min(.51,-air/role.height);
    n.p.position.y=pose.altitude;n.torso.scale.y-=drop;n.torso.position.y=n.torso.scale.y/2;
    n.head.position.y-=drop;
   }
   n.glints.visible=!!a.eyeLight&&t>=a.eyeLight[0]&&t<=a.eyeLight[1];
   // 倾斜时托起最低角，避免长方体穿进地面。静止时底面恰好落地。
   const floorOffset=(n.torso.scale.x*Math.abs(Math.sin(n.body.rotation.z))+n.torso.scale.z*Math.abs(Math.sin(n.body.rotation.x)))/2;
   n.body.position.set(0,n.model||n.axles||n.silhouette?0:floorOffset*wide,0);
   if(n.silhouette&&(n.body.rotation.x||n.body.rotation.z)){
    // 树根、星尖等轮廓各不相同。倾斜后用实际最低点保持接地或悬浮高度。
    const bottom=silhouetteBounds(n.silhouette.group).min.y;
    n.body.position.y=(n.p.position.y-bottom)/n.p.scale.y;
   }
   if(a.hipPivot){
    // 坐姿下以躯干底面中心为髋点；原先绕脚旋转，会让上身在提速时扫进车壳。
    const hip=V(0,n.torso.position.y-n.torso.scale.y/2,0);
    const offset=hip.clone().sub(hip.clone().applyEuler(n.body.rotation));
    offset.y+=mix(...a.hipPivot,t)/role.height;
    n.body.position.lerp(offset,a.hipBlend?mix(...a.hipBlend,t):1);
   }
   const sending=pulse?.from&&a.actor===shot.prop?.fromActor,receiving=pulse?.to&&a.actor===shot.prop?.toActor;
   n.radio.visible=!!(sending||receiving);if(n.radio.visible)for(const lamp of n.radio.children)lamp.material.color.set(receiving?'#39f4cf':'#ffcf47');
   const item=communicating?null:shot.prop,exchange=!!item&&item.fromActor!==item.toActor;
   const held=!!item&&!item.offscreen&&(item.fromActor===a.actor&&(!exchange||t<=item.at+.10)||item.toActor===a.actor&&(!exchange||t>=item.at-.10));
   const contactEvent=(shot.events||[]).find(e=>['取物','放下','滑动'].includes(e.kind));
   n.contact.visible=!vehicle&&held&&!item?.restOn&&(!contactEvent||(contactEvent.kind==='取物'?t>=contactEvent.at-.06:t<=contactEvent.at+.06));
   const raising=a.gestureKeys?mix(...a.gestureKeys,local*local*(3-2*local)):a.action==='伸手'||a.action==='指向'?envelope:0;
   n.contact.position.set(-n.torso.scale.x/2-.045,.49+.24*raising,n.torso.scale.z/2+.045+.10*raising);
   // 剧本明确“抬手阻止”时用单个扁圆体标手掌，其他镜头沿用原来的持物接点。
   if(a.stopPalm&&authored){
    const lift=authored[9];n.contact.visible=lift>.035;
    n.contact.scale.set(.043,.066,.028);
    n.contact.position.set(-.19-.055*lift,.46+.22*lift,.13+.26*lift);
   }else n.contact.scale.setScalar(.026);

  }
  for(const a of shot.actions){
   const data=a.rideOn;if(!data)continue;
   const seat=this.cast[data.actor],rider=this.cast[a.actor];if(!seat?.p.visible||!rider?.p.visible)continue;
   // 骑乘期间以车身为坐标系，角色和车辆在传送镜头逐帧锁在一起。
   rider.p.position.copy((data.bankSeat?seat.body:seat.p).localToWorld(V(...data.offset)));
   // 新排演的骑手可回头看伙伴。原有锁朝向的骑乘动画继续跟随车头。
   if(!data.keepFacing)rider.p.rotation.y=seat.p.rotation.y;
   if(Number.isFinite(data.supportY)){
    // 将坐姿躯干底面的中心贴到真实车体平面，车身倾斜时也在同一平面上；人物的导演朝向和前倾角保持原值。
    const hip=V(0,rider.torso.position.y-rider.torso.scale.y/2,0);
    const worldHip=rider.body.localToWorld(hip);
    const localHip=seat.body.worldToLocal(worldHip.clone());
    localHip.y=data.supportY;
    const contact=rider.p.worldToLocal(seat.body.localToWorld(localHip));
    const current=rider.p.worldToLocal(worldHip);
    rider.body.position.add(contact.sub(current));
   }
  }
  // 先完成所有演员的移动、坐姿及骑乘定位，再一次读取眼睛位置。演员排列顺序不影响互望。
  if(attentionPass.length){
   const eyes=new Map();
   for(const id of Object.keys(this.cast)){
    const actor=this.cast[id];if(actor.p.visible)eyes.set(id,actor.head.getWorldPosition(V()).toArray());
   }
   const entryMaps=new Map();
   for(const {p,shot,t,a,role,n,pose,plan,beat} of attentionPass){
    let entry=null;
    if((t-a.attention[0].at)*(shot.frames-1)<=25){
     if(!entryMaps.has(shot))entryMaps.set(shot,entryAttention(p,shot));
     entry=entryMaps.get(shot)?.get(a.actor);
    }
    const direction=directedAttention(a,role,shot,t,pose,plan,eyes.get(a.actor),id=>eyes.get(id),continuesAttention(p,shot,a),entry);
    if(direction)aimHumanRig(n,direction,beat);
   }
  }
  // 推车和车上货物共用已排好的行动轨迹，尺寸、材质与本镜道具微调仍取自原布景。
  // 不在当前镜出演时，回到布景原位。跳着看镜头与顺序播放使用相同的坐标。
  this.motionCarriers??=new Map();this.motionCarriers.clear();
  for(const fixture of this.set.children){
   const data=fixture.userData;
   if(!data.motionActor)continue;
   const rig=this.cast[data.motionActor];
   if(!rig?.p.visible)continue;
   const [x,y,z,yaw]=data.motionOrigin,dyaw=rig.p.rotation.y-rad(yaw);
   fixture.position.sub(V(x,y,z)).applyAxisAngle(V(0,1,0),dyaw).add(rig.p.position);
   fixture.rotation.y+=dyaw;data.animated=true;
   if(data.motionCarrier&&fixture.visible){rig.body.visible=false;this.motionCarriers.set(data.motionActor,fixture);}
  }
  if(this.coast&&shot.coastCue)coastFrame(this.coast,shot,t,this.cast);
  this.lightTrail.visible=false;
  const fx=shot.lightExit,carrier=fx&&this.cast[fx.actor];
  if(carrier?.p.visible&&t>=fx.at){
   const u=T.MathUtils.smoothstep(t,fx.at,fx.full),dir=V(...fx.direction).normalize(),pos=carrier.p.position.clone();
   const len=.20+u*2.25;pos.y+=.78;this.lightTrail.position.copy(pos).addScaledVector(dir,-len*.60);
   this.lightTrail.quaternion.setFromUnitVectors(V(0,0,1),dir);const halo=Math.sin(Math.PI*u)*.65;this.lightTrail.scale.set(.045+.22*u+halo,.045+.28*u+halo,len);
   this.lightTrail.visible=true;
   if(u>.985)for(const id of fx.hide||[fx.actor])if(this.cast[id])this.cast[id].p.visible=false;
  }
  if(shot.fieldCue&&!this.energy)this.energy=createField(this);
  if(this.energy)fieldFrame(this.energy,this.cast,shot.fieldCue,t,shot.frames);
  this.world.updateMatrixWorld(true);
  const prop=communicating?null:shot.prop;this.prop.visible=false;this.prop.userData.unfinishedTransfer=null;
  if(prop&&!prop.offscreen){
   this.prop.scale.setScalar(propSize(p,prop));
   const which=prop.shape||'环形';for(const [k,items] of Object.entries(this.propVariants))for(const item of items)item.visible=k===which;
   const a=this.cast[prop.fromActor],b=this.cast[prop.toActor];
   if(a?.p.visible||b?.p.visible){
    const hand=v=>v.contact.getWorldPosition(V());const from=a?.p.visible?hand(a):hand(b),to=b?.p.visible?hand(b):from;
    let surfacePhase=null;
    const fixtureNode=f=>this.set.children.find(node=>node.userData.fixture===f.id);
    const shotSeconds=(shot.frames-1)/24;
    const blendAt=(first,last,kind,anchor)=>{
     const d=first.distanceTo(last),duration=propTransfer(d,kind,prop);
     // 只在原镜最后一帧报告尚未走完的动作，正常切入的反应镜可以只看半次交接。
     this.prop.userData.unfinishedTransfer=!prop.restOn&&t>=1-1e-7&&duration>shotSeconds+1/48?{meters:d,neededSeconds:duration,availableSeconds:shotSeconds}:null;
     return transferPhase(t,anchor,shotSeconds,duration);
    };
    this.prop.position.lerpVectors(from,to,blendAt(from,to,'交接',prop.at));
    const ev=(shot.events||[]).find(e=>['取物','放下','滑动'].includes(e.kind));
    if(ev){const f=p.sets.find(v=>v.id===shot.scene).blocks?.find(b=>b.name===ev.target);
      if(f){const holder=this.cast[(ev.kind==='取物'?prop.toActor:prop.fromActor)]?.contact;
        if(holder){const hand=holder.getWorldPosition(V()),target=V(f.x,f.y+(f.kind==='浴缸'?.42:1)*f.h*f.scale+(f.kind==='浴缸'?0:.018),f.z);
          if(ev.kind==='滑动'){
            const startHand=this.cast[prop.fromActor]?.contact.getWorldPosition(V())||hand,endHand=this.cast[prop.toActor]?.contact.getWorldPosition(V())||hand;
            const surfacePoint=(coords,hand)=>fixturePoint(f,hand,f.y+f.h*f.scale+.018,.42,.40,coords,fixtureNode(f));
            const first=surfacePoint(prop.slideStart,startHand),last=surfacePoint(prop.slideEnd,endHand);
            surfacePhase=blendAt(first,last,ev.kind,ev.at);
            this.prop.position.lerpVectors(first,last,surfacePhase);
          }else{
          target.copy(fixturePoint(f,hand,target.y,.36,.32,prop.surfacePoint,fixtureNode(f)));
          const blend=blendAt(target,hand,ev.kind,ev.at);surfacePhase=blend;
          this.prop.position.lerpVectors(target,hand,ev.kind==='取物'?blend:1-blend);}}}
    }
    const surface=prop.restOn||((shot.events||[]).some(e=>e.kind==='滑动')?'slide':'');
    if(prop.restOn){const f=p.sets.find(v=>v.id===shot.scene).blocks?.find(b=>b.name===prop.restOn);
     if(f)this.prop.position.copy(fixturePoint(f,to,f.y+f.h*f.scale+.018,.42,.40,prop.restPoint,fixtureNode(f)));}
    this.prop.rotation.x=surface?-Math.PI/2:0;this.prop.position.y+=.006;this.prop.rotation.y=.1;this.prop.rotation.z=0;this.prop.visible=true;
    if(which==='信号旗'){
     // 旗杆的局部原点在握点。举旗与落旗共享两端姿态，便于让剪点对齐。
     // 旗色可能是观众必须读到的信号。明确写了颜色就用对应材质，未指定时沿用旧的黄旗。
     const named=(prop.name||'').match(/(红|黄|蓝|绿|白|黑)(?:色)?(?:信号)?旗/)?.[1];
     this.flagCloth.material=mat(flagColors[named]||flagColors.黄);
     const holder=this.cast[prop.fromActor];this.prop.rotation.y=holder?.p.rotation.y||0;
     const up=-.12,down=-1.95,mode=prop.flagMotion||'举稳',beat=prop.at??.5;
     const half=Math.min(.12,5/Math.max(1,shot.frames-1)),u=T.MathUtils.smoothstep(t,beat-half,beat+half);
     this.prop.rotation.z=mode==='落旗'?mix(up,down,u):mode==='举旗'?mix(down,up,u):mode==='收稳'?down:up;
    }
    // 接触点随物件移动，只在抓取或推送时出现，身体保持简模。
    if(ev&&['滑动','取物'].includes(ev.kind)){
      const node=this.cast[ev.kind==='取物'?prop.toActor:prop.fromActor];
      if(node){
        const reaching=surfacePhase!==null&&(ev.kind==='取物'?surfacePhase>0:surfacePhase>0&&surfacePhase<.85);
        node.contact.visible=reaching;
        if(reaching){const pt=this.prop.position.clone();pt.x+=ev.kind==='滑动'?.08:.038;pt.y+=.015;
          node.contact.position.copy(node.body.worldToLocal(pt));node.contact.updateMatrixWorld(true);}
      }
    }
   }
  }
  ({p,shot,t}=timeline);
  if(shot.takeWindows)({p,shot,t}=stageSection(p,shot,t,'camera'));
  const [a,b]=shot.cameras;
  const u=cameraProgress(shot,t);
  this.orbitFloor=u===0?a.orbitFloor:u===1?b.orbitFloor:
   Number.isFinite(a.orbitFloor)&&Number.isFinite(b.orbitFloor)?mix(a.orbitFloor,b.orbitFloor,u):undefined;
  cameraEye(shot,u,this.cam.position);
  const aim=V(...a.aim).lerp(V(...b.aim),u);
  if(shot.support==='轻手持'||shot.support==='追拍手持'){
   // 绝对帧驱动的低幅度呼吸与步移，同一帧重复导出时取景一致。
   const sec=t*(shot.frames-1)/24,amp=shot.support==='追拍手持'?.031:.009;
   this.cam.position.x+=amp*(Math.sin(sec*7.1)+.3*Math.sin(sec*13.7));
   this.cam.position.y+=amp*.55*Math.sin(sec*9.7);
   aim.x+=amp*.6*Math.sin(sec*4.1);aim.y+=amp*.38*Math.sin(sec*6.7);
  }
  if(shot.trackFixture){
   const node=this.set.children.find(n=>n.userData.fixture===shot.trackFixture);
   const keys=shot.fixtureKeys?.[shot.trackFixture];
   if(node&&keys?.length){
    // 修正“首尾直线”的误差，使取景在纸片滞留、落下、翻面途中仍跟住真实位置。
    const first=keys[0],last=keys.at(-1),base=node.userData.origin;
    const delta=node.position.clone().sub(base).sub(V(...[1,2,3].map(i=>mix(first[i],last[i],u))));
    this.cam.position.add(delta);aim.add(delta);
   }
  }
  if(shot.trackingId&&shot.move!=='固定'){
   const anchor=shot.actions.find(a=>a.actor===shot.trackingId),node=this.cast[shot.trackingId];
   if(anchor&&node){const dx=node.p.position.x-mix(anchor.start[0],anchor.end[0],u),dz=node.p.position.z-mix(anchor.start[1],anchor.end[1],u);
    this.cam.position.x+=dx;this.cam.position.z+=dz;aim.x+=dx;aim.z+=dz;}
  }
  const rig=shot.viewRig,subject=rig&&this.cast[rig.actor];
  if(subject&&rig.anchor){
   // 机位仍接受时间线里的首尾调整。这里仅补偿头盔或悬挂相对角色根节点的真实运动。
   if(rig.anchor!=='world'){
   const target=rig.anchor==='head'?subject.head.getWorldPosition(V()):subject.body.localToWorld(V(...rig.point));
   const shift=target.sub(subject.p.position).sub(V(...rig.nominal));shift.y+=subject.p.position.y;
   this.cam.position.add(shift);aim.add(shift);
   }
   const gaze=rig.gazeActor&&this.cast[rig.gazeActor];
   if(gaze&&rig.aimEndpoints){
    // 车手眼睛随载具移动，注视点仍属于被看的人；保留用户二次拖动瞄点的偏移量。
    const manualAim=V(...a.aim).lerp(V(...b.aim),u);
    const original=V(...rig.aimEndpoints[0]).lerp(V(...rig.aimEndpoints[1]),u);
    aim.copy(gaze.head.getWorldPosition(V())).add(manualAim.sub(original));
   }
   if(rig.eyes){
    // 眼位隐藏整辆载具的可见部件。轮轴挂在根节点下，不在俯仰车壳内。
    this.hiddenForView=(rig.hideCarrier?subject.p.children:[subject.head,subject.torso,subject.silhouette?.group].filter(Boolean)).map(n=>[n,n.visible]);
    for(const [n] of this.hiddenForView)n.visible=false;
   }
  }
  const locked=this.actorTarget(shot.lookLock);if(locked)aim.fromArray(locked);
  applyTracking(this,shot,u,this.cam.position,aim);
  // 旧镜可能使用强制注视。端点微调在约束之后混合，可还原这一帧的真实构图。
  if(a.aimTrim||b.aimTrim)aim.add(V(...(a.aimTrim||[0,0,0])).lerp(V(...(b.aimTrim||[0,0,0])),u));
  this.cameraAim=aim;
  this.cam.fov=mix(a.fov,b.fov,u);this.cam.lookAt(aim);
  if(this.orbit){const was=this.userOrbit;this.userOrbit=false;this.orbit.target.copy(aim);if(was)this.orbit.update();this.userOrbit=was;}
  // 轨道控件会重新扶正画面；在它之后施加横滚，导出与编辑时使用同一方向。
  this.currentRoll=cameraRoll(a,b,u,(rig?.fixedRoll||0)+(rig?.roll&&subject?subject.body.rotation.z*rig.roll:0));
  if(this.currentRoll)this.cam.rotateZ(this.currentRoll);
  this.cam.updateProjectionMatrix();this.cam.updateMatrixWorld();
  if(render){this.renderPreview();this.filmSample=shot.shutter?timeline:null;}
 }
 fixtureView(p,shot){
  const node=this.set.children.find(n=>n.userData.fixture===shot.fixtureFocus);
  const spec=sceneBlocks(p.sets.find(s=>s.id===shot.scene),shot).find(b=>b.id===shot.fixtureFocus);
  if(!spec||!node)return {visible:false,hidden:false};
  const pt=node.localToWorld(V(0,spec.h,0)),projected=pt.clone().project(this.cam);
  const visible=Math.abs(projected.x)<.9&&Math.abs(projected.y)<.88&&Math.abs(projected.z)<=1;
  const dir=pt.sub(this.cam.position),far=dir.length()-.012;
  const blockers=[...this.set.children.filter(n=>n!==node),...Object.values(this.cast).filter(r=>r.p.visible).map(r=>r.p)];
  const hidden=far>.025&&new T.Raycaster(this.cam.position,dir.normalize(),.025,far).intersectObjects(blockers,true).some(hit=>{
   for(let n=hit.object;n;n=n.parent)if(!n.visible)return false;
   return true;
  });
  return {visible,hidden};
 }
 detailVisibility(){
  // 针对纸片和钥匙测真实视线。只看中心是否落在画框内，会把隔着演员后背的道具误判为可见。
  const meshes=this.prop.children.filter(n=>n.visible);
  const bounds=new T.Box3();this.prop.updateWorldMatrix(true,true);
  for(const mesh of meshes)bounds.expandByObject(mesh,true);
  const center=bounds.getCenter(V()),size=bounds.getSize(V()),axis=['x','y','z'].sort((a,b)=>size[b]-size[a])[0];
  const targets=[center.clone(),center.clone(),center.clone()];targets[0][axis]-=size[axis]*.34;targets[2][axis]+=size[axis]*.34;
  const blockers=[this.set,...Object.values(this.cast).filter(r=>r.p.visible).map(r=>r.p)];
  const hidden=targets.map(pt=>{
   const dir=pt.clone().sub(this.cam.position),far=dir.length()-.012;
   if(far<=.025)return false;
   const hits=new T.Raycaster(this.cam.position,dir.normalize(),.025,far).intersectObjects(blockers,true);
   return hits.some(hit=>{for(let n=hit.object;n;n=n.parent)if(!n.visible)return false;return true;});
  });
  const proj=targets.map(pt=>pt.project(this.cam));
  return {hidden:hidden.filter(Boolean).length>=2,span:Math.hypot(proj[2].x-proj[0].x,proj[2].y-proj[0].y)};
 }
 subjectPoint(id,fraction){
  const fixture=this.motionCarriers?.get(id);
  // 移动布景用实际高度取样，镜头和遮挡检查共用画面中的实体。
  return fixture?fixture.localToWorld(V(0,fixture.userData.fixtureHeight*fraction,0)):this.cast[id].body.localToWorld(V(0,fraction,0));
 }
 occluded(id){
  const blockers=Object.entries(this.cast).filter(([k,r])=>k!==id&&r.p.visible).map(([,r])=>r.p);
  blockers.push(...this.set.children.filter(node=>node.userData.motionActor!==id));
  const hidden=f=>{const end=this.subjectPoint(id,f),dir=end.clone().sub(this.cam.position),distance=dir.length();const ray=new T.Raycaster(this.cam.position,dir.normalize(),.05,distance-.09);return ray.intersectObjects(blockers,true).some(hit=>{for(let node=hit.object;node;node=node.parent)if(!node.visible)return false;return true;});};
  return hidden(.86)&&hidden(.62);
 }
 project(id,heightFraction=.75){
  const pt=this.subjectPoint(id,heightFraction);const screen=pt.clone().project(this.cam);
  return {x:screen.x,y:screen.y,visible:screen.z>=-1&&screen.z<=1&&Math.abs(screen.x)<=1&&Math.abs(screen.y)<=1};
 }
 async jpg(){
  if(!this.hasWebGL)throw Error('浏览器不支持 WebGL，无法输出画面。');
  let surface=this.r.domElement;
  const record=this.filmSample;
  if(record&&record.shot.frames>1){
   // 在本镜曝光时间内取四个时刻。高速前景随真实屏幕位移拖影，切镜时不会混入前一镜。
   const {p,shot,t}=record;this.shutterCanvas??=document.createElement('canvas');
   const dst=this.shutterCanvas;if(dst.width!==surface.width||dst.height!==surface.height){dst.width=surface.width;dst.height=surface.height;}
   const g=dst.getContext('2d');for(let i=0;i<4;i++){
    const tt=clamp(t+((i+.5)/4-.5)*shot.shutter/(shot.frames-1),0,1);
    this.at(p,shot,tt);g.globalAlpha=1/(i+1);g.drawImage(surface,0,0);
   }
   g.globalAlpha=1;this.at(p,shot,t,false);this.filmSample=record;surface=dst;
  }
  return new Promise((ok,fail)=>surface.toBlob(b=>b?ok(b):fail(Error('画面读取失败')),'image/jpeg',.91));
 }
 dispose(){this.suspendPreview();disposeRaceCourse(this.set);this.crowd?.mesh.dispose();this.orbit?.dispose();this.r.dispose();this.r.forceContextLoss();this.r.domElement.remove();}
}
