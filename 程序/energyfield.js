// 动态能量和接触是可关闭的场次表演。各镜头沿统一时间采样，暂停和倒拖也会回到同一状态。
import * as T from 'three';
const V=(...p)=>new T.Vector3(...p);
const lerp=T.MathUtils.lerp, ease=T.MathUtils.smoothstep;
function luminous(color,opacity=1){return new T.MeshBasicMaterial({color,transparent:true,opacity,depthWrite:false,side:T.DoubleSide});}
function path(parent,points,radius,color){
 const geom=new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>V(...p))),Math.max(8,points.length*2),radius,5,false);
 const m=new T.Mesh(geom,luminous(color));parent.add(m);return m;
}
function form(parent,geom,material){
 const m=new T.Mesh(geom,material);parent.add(m);return m;
}
export function createField(stage){
 const field=new T.Group(),hull=new T.Group(),hands=new T.Group();stage.world.add(field,hull,hands);
 const arcs=[],veins=[],rims=[],panels=[],spokes=[],flames=[],shadows={};
 const texture=document.createElement('canvas');texture.width=texture.height=64;
 const ctx=texture.getContext('2d'),shade=ctx.createRadialGradient(32,32,0,32,32,32);
 shade.addColorStop(0,'rgba(32,48,39,.66)');shade.addColorStop(.5,'rgba(45,56,44,.30)');shade.addColorStop(1,'rgba(45,56,44,0)');
 ctx.fillStyle=shade;ctx.fillRect(0,0,64,64);const shadowMap=new T.CanvasTexture(texture);
 for(const id of Object.keys(stage.cast)){
  const m=form(stage.world,new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:shadowMap,transparent:true,depthWrite:false}));
  m.rotation.x=-Math.PI/2;m.renderOrder=1;shadows[id]=m;
 }
 const helping=form(stage.world,new T.SphereGeometry(1,18,12),new T.MeshStandardMaterial({color:'#e8ceb2'}));helping.scale.set(.060,.065,.057);
 for(const sign of [-1,1]){
  for(let k=0;k<2;k++){
   const m=form(hull,new T.ConeGeometry(1,1,5),luminous(k?'#ffd892':'#ff9057'));
   m.position.set(sign*(.185+.024*k),.75,-.33+.17*k);m.rotation.z=sign*.22;flames.push(m);
  }
 }
 for(let j=0;j<5;j++){
  const az=j*.628+.36;
  const pts=Array.from({length:29},(_,i)=>{const a=i*Math.PI/28;return [Math.cos(a)*Math.cos(az),Math.sin(a)*.84,Math.cos(a)*Math.sin(az)];});
  arcs.push(path(field,pts,.0048,j%2?'#77d3e8':'#b3f2fa'));
 }
 const skirt=form(field,new T.SphereGeometry(1,40,16,0,2*Math.PI,0,Math.PI/2),luminous('#8bdaf7',.04));skirt.scale.y=.84;
 for(const color of ['#ffd289','#f2aa56']){const m=form(field,new T.TorusGeometry(1,.011,6,80),luminous(color));m.rotation.x=Math.PI/2;rims.push(m);}
 for(const side of [-1,1]){
  for(let k=0;k<2;k++)veins.push(path(hull,[[side*.19,.50,-.67],[side*.245,.53,-.46],[side*.24,.65,-.32],[side*.19,.58,-.14],[side*.196,.62,.03],[side*.195,.64,.21],[side*.155,.77,.46],[side*.151,.74,.67]].map(([x,y,z])=>[x,y+k*.047,z]),.009,k?'#8ef2ff':'#478deb'));
  const m=form(hull,new T.BoxGeometry(.037,.14,.48),new T.MeshStandardMaterial({color:'#ae442f',metalness:.30,roughness:.5}));panels.push(m);
  for(const z of [-.67,.67]){const m=form(hull,new T.BoxGeometry(.014,.285,.026),luminous('#efa36d'));m.position.set(side*.086,.285,z);spokes.push(m);}
 }
 const core=form(hull,new T.SphereGeometry(1,22,14),luminous('#ffaf59'));core.position.set(-.199,.565,.02);core.scale.set(.038,.119,.136);
 const socket=form(hull,new T.BoxGeometry(.245,.058,.012),new T.MeshStandardMaterial({color:'#234d58',roughness:.58}));socket.position.set(0,.781,.749);socket.rotation.x=-.30;
 const lamp=form(hull,new T.BoxGeometry(.227,.042,.010),luminous('#fff6b1'));lamp.position.set(0,.781,.761);lamp.rotation.x=-.30;
 const palms=[-1,1].map(()=>{const m=form(hands,new T.SphereGeometry(1,18,12),new T.MeshStandardMaterial({color:'#edd0a0'}));m.scale.set(.043,.088,.066);return m;});
 return {field,hull,hands,arcs,veins,rims,skirt,panels,spokes,core,lamp,palms,flames,shadows,helping};
}
export function fieldFrame(v,cast,cue,time,frameCount){
 const f=time*(frameCount-1),u=f/frameCount;
 v.field.visible=v.hull.visible=!!cue;v.hands.visible=false;v.helping.visible=false;
 for(const [id,m] of Object.entries(v.shadows)){
  const node=cast[id];m.visible=!!cue&&!!node?.p.visible;if(!m.visible)continue;
  const airborne=node.p.position.y,h=node.p.scale.y,vehicle=id===cue.vehicle;
  m.position.set(node.p.position.x+.12*h,.013,node.p.position.z-.07*h);
  m.scale.set((vehicle?.80:1.10)*h,(vehicle?2.05:.64)*h,1);m.material.opacity=.65/(1+airborne*2);
 }
 if(!cue)return;
 const bike=cast[cue.vehicle],tai=cast[cue.person],sec=(cue.start+f)/24,level=lerp(...cue.level,u);
 // 车上零件共享车身变形；地面上的能量边界保持水平，镜头切换时相位仍连续。
 bike.body.updateWorldMatrix(true,false);bike.body.matrixWorld.decompose(v.hull.position,v.hull.quaternion,v.hull.scale);
 v.field.position.copy(bike.p.position);v.field.position.y=.028;
 const size=lerp(...cue.radius,u);v.field.scale.setScalar(Math.max(.01,size));v.field.visible=size>.03;
 const flutter=.52+.48*Math.sin(sec*8.9+.6*Math.sin(sec*3.7));
 v.skirt.material.opacity=.028*level;
 v.arcs.forEach((m,j)=>m.material.opacity=level*(.12+.24*(.5+.5*Math.sin(sec*3.9+j*1.13))));
 v.veins.forEach((m,j)=>m.material.opacity=level*(.28+.72*(.5+.5*Math.sin(sec*6.1+j*1.6))));
 const blast=cue.blast==null?-1:(f-cue.blast)/17;
 v.rims.forEach((m,j)=>{const q=(sec*.63+j*.43)%1;const impulse=blast>=0&&blast<=1;const r=impulse?.12+1.12*blast:.49+.52*q;m.scale.setScalar(r);m.position.y=.025+j*.018;m.material.opacity=impulse?.85*(1-blast):.19*level*(1-q);});
 v.flames.forEach((m,j)=>{const wave=.5+.5*Math.sin(sec*8.1+j*1.64);const h=level*(.08+.83*wave*level);
  m.scale.set(.049,h,.074);m.position.y=.66+h*.5;m.material.opacity=level*(.32+.45*wave);});
 if(cue.assist){
  const helper=cast[cue.assist],weight=Math.sin(Math.PI*u);
  v.helping.visible=weight>.08;
  v.helping.position.copy(helper.body.localToWorld(V(-.13,.49,.13))).lerp(tai.body.localToWorld(V(.14,.62,.06)),weight);
 }
 const expand=ease(v.hull.scale.x,.31,1.20);
 v.panels.forEach((m,j)=>{const side=2*j-1;m.position.set(side*(.17+.065*expand),.56,-.33);m.rotation.set(-.22,side*(.07+.25*expand),-side*.19);});
 v.spokes.forEach(m=>m.rotation.x=sec*(4+level*8));
 v.core.material.opacity=.20+level*(.28+.47*flutter);
 v.lamp.material.opacity=cue.ending?.10+.18*ease(f,48,67)+.84*(Math.exp(-Math.pow((f-18)/7,2))+.8*Math.exp(-Math.pow((f-47)/11,2))):.18+.32*level*flutter;
 if(cue.touch||cue.rub){
  v.hands.visible=true;tai.body.updateWorldMatrix(true,false);
  const blend=cue.touch?ease(f,cue.touch[0],cue.touch[1]):0;
  for(let j=0;j<2;j++){const m=v.palms[j],side=2*j-1;
   const rest=tai.body.localToWorld(V(side*.13,.51,.10));
   // 目标是左侧实体整流罩两端。接稳后每帧重算世界坐标，车倾斜也不会滑手。
   if(!bike.palmSockets&&bike.model){
    bike.model.updateWorldMatrix(true,true);
    const axis=V(1,0,0).transformDirection(bike.body.matrixWorld);
    bike.palmSockets=[-.09,.26].map(z=>{
     const probe=new T.Raycaster(bike.body.localToWorld(V(-.9,.573,z)),axis);
     const hit=probe.intersectObject(bike.model,true)[0];
     const port=hit?bike.body.worldToLocal(hit.point):V(-.20,.573,z);
     port.x-=.012;return port;
    });
   }
   const target=bike.body.localToWorld((bike.palmSockets?.[j]||V(-.207,.573,j?.26:-.09)).clone());
   const a=cue.touch?ease(blend,0+j*.14,.86+j*.14):0;m.visible=cue.touch?f>=cue.touch[0]:true;
   m.position.copy(rest).lerp(target,a);
   if(cue.rub){const press=Math.sin(Math.PI*u);m.position.copy(tai.body.localToWorld(V(j?.15:.15-.27*(1-press),j?.53:.54+.08*press,.17)));}
  }
 }
}
