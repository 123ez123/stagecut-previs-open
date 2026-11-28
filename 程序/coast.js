import {takeFrameSample} from './keytrack.js';
import * as T from 'three';
const PI=Math.PI, TAU=2*PI,mix=T.MathUtils.lerp, clamp=T.MathUtils.clamp;
const smooth=(a,b,v)=>T.MathUtils.smoothstep(v,a,b);
const color=(hex)=>new T.Color(hex);
const box=new T.BoxGeometry(1,1,1),rock=new T.IcosahedronGeometry(1,0),orb=new T.SphereGeometry(1,14,9),stick=new T.CylinderGeometry(1,1,1,10),cone=new T.ConeGeometry(1,1,8);
const materials=new Map();
function mat(c){if(!materials.has(c))materials.set(c,new T.MeshStandardMaterial({color:c,roughness:.83,flatShading:true,side:T.DoubleSide}));return materials.get(c);}
function node(p,g,c,x,y,z,a,b,d){const o=new T.Mesh(g,mat(c));o.position.set(x,y,z);o.scale.set(a,b,d);p.add(o);return o;}
function group(p){const o=new T.Group();p.add(o);return o;}
function sign(p,text,x,y,z,w,h,side=true){
 const c=document.createElement('canvas');c.width=768;c.height=128;const g=c.getContext('2d');
 g.fillStyle='#172e3f';g.fillRect(0,0,768,128);g.fillStyle='#eda650';g.fillRect(0,110,768,10);g.fillStyle='#edfbf9';g.textAlign='center';g.textBaseline='middle';g.font='bold 63px Helvetica, sans-serif';g.fillText(text,384,56);
 const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;
 const n=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tex,side:T.DoubleSide}));n.position.set(x,y,z);if(side)n.rotation.y=-PI/2;p.add(n);return n;
}
// 一条连续的米制赛道。相机和车共速时，路肩每两米的色块、护桩和远岸仍然提供三层视差。
export function buildCoast(p,c){
 const rand=(n)=>{const a=Math.sin(n*127.31+47.26)*43758.54;return a-Math.floor(a);};
 const bins=new Map(),dummy=new T.Object3D();
 function put(g,col,x,y,z,a,b,d,rx=0,ry=0,rz=0){
  let by=bins.get(g);if(!by){by=new Map();bins.set(g,by);}let arr=by.get(col);if(!arr){arr=[];by.set(col,arr);}
  dummy.position.set(x,y,z);dummy.scale.set(a,b,d);dummy.rotation.set(rx,ry,rz);dummy.updateMatrix();arr.push(dummy.matrix.clone());
 }
 const end=c.finish+105,origin=-100,mid=(origin+end)/2,len=end-origin;
 if(c.raceDetail){
  // 桥伸缩缝、补丁、侧面反光牌都钉在世界坐标。图形中的间距与物理位移共用同一把尺。
  // 固定于路面的骨料和磨痕为车手眼位提供连续的地面参照。
  const tile=document.createElement('canvas');tile.width=tile.height=384;const cg=tile.getContext('2d');
  const img=cg.createImageData(384,384);for(let i=0;i<384*384;i++){const h=91+Math.round((rand(i+31)-.5)*32+(rand(Math.floor(i%384/12)+113*Math.floor(i/384/13))-.5)*6);img.data.set([h,h+5,h+7,255],4*i);}cg.putImageData(img,0,0);
  for(let n=0;n<27;n++){cg.fillStyle=n%3?'rgba(32,39,42,.23)':'rgba(158,163,159,.26)';cg.fillRect(rand(n+837)*384,rand(n+166)*384,3+rand(n+851)*12,.8);}
  const texture=new T.CanvasTexture(tile);texture.colorSpace=T.SRGBColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.repeat.set(len/5,8.32/5);texture.anisotropy=8;
  const asphalt=new T.Mesh(new T.PlaneGeometry(len,8.32),new T.MeshStandardMaterial({map:texture,roughness:1}));asphalt.rotation.x=-PI/2;asphalt.position.set(mid,-.002,0);p.add(asphalt);
  for(let x=origin,n=0;x<end;x+=8,n++){
   if(n%2===0)put(box,'#3e4d54',x,.010,0,.065,.012,7.8);
   if(n%3!==1){const z=(n%2?1:-1)*4.52;put(box,'#38616a',x,.60,z,.17,1.23,.16);put(box,n%4?'#d9e7da':'#e2a544',x,.96,z,.21,.34,.20);}
   for(let j=0;j<2;j++){const k=n*2+j;put(box,n%3?'#616b6e':'#49545a',x+rand(k+814)*7.6,.012,(rand(k+508)-.5)*6.6,.45+rand(k+21)*1.9,.009,.045+rand(k+338)*.14,0,(rand(k+709)-.5)*.17);}
  }
 }
 put(box,'#45535a',mid,-.5,0,len,.95,8.35);
 put(box,'#576068',mid,-.045,0,len,.08,8.32);
 for(const z of [-3.99,3.99]){
  put(box,'#f0e6cd',mid,.004,z,len,.014,.105);
  // 保留桥面护桩之间的大空隙，让险些落海的镜头看得到下方。
  for(let x=origin;x<end;x+=4){put(box,'#d85b47',x,.008,z+.16*Math.sign(z),1.9,.025,.25);}
  for(let x=origin+3;x<c.sand;x+=19){put(box,'#425b65',x,.26,z+.29*Math.sign(z),.14,.57,.14);put(box,'#f9cc80',x,.55,z+.29*Math.sign(z),.16,.14,.16);}
 }
 for(let x=origin;x<end;x+=10)put(box,'#dee1c7',x,.009,0,2.65,.015,.085);
 for(let x=origin;x<c.sand;x+=16){put(box,'#516673',x,-2.4,0,.76,4.1,6.2);}
 for(const [gate,x] of [['START',0],['FINISH',c.finish]]){
  for(const z of [-4.65,4.65])put(box,'#283c48',x,2.65,z,.38,5.3,.43);
  put(box,'#344753',x,5.26,0,.5,.52,9.75);
  sign(p,gate==='START'?'CIRCUIT   /   START':'CIRCUIT   /   FINISH',x-.265,5.25,0,7.2,.72);
  sign(p,gate,x,5.91,0,3.8,.57,false);
  for(let i=0;i<18;i++)for(let j=0;j<2;j++)put(box,(i+j)%2?'#23313b':'#fbf4db',x+j*.39,.02,-3.91+i*.46,.40,.022,.46);
 }
 const light=group(p);light.position.set(.0,3.2,-1.6);node(light,box,'#29343d',0,0,0,.44,.8,2.05);
 const lamps=[];for(let i=0;i<3;i++){const o=node(light,orb,'#782e33',-.24,0,-.65+i*.65,.15,.235,.235);lamps.push(o);}
 const sandEnd=c.sand+15,shoreX=(end+c.sand)/2;
 put(box,'#c8a271',shoreX,-1.68,0,end-c.sand,3.0,65);
 put(box,'#a98760',(c.sand+sandEnd)/2,.015,0,sandEnd-c.sand,.035,8.32);
 for(let i=0;i<75;i++)put(rock,i%2?'#a78963':'#957d60',c.sand+rand(i)*15,.034,(rand(i+151)-.5)*8,.18+rand(90+i)*.7,.011,.09);
 // 火山在陆侧，矮礁和椰树沿海岸延伸；每段观察方向下都能读出海陆关系。
 for(let x=-190,k=0;x<end+230;x+=83,k++){
  const h=24+rand(k+75)*20,z=-82-rand(k+3)*36;
  put(rock,'#81574e',x,-7,z,58,h,31,0,rand(k),.1);
  put(rock,'#aa6653',x+8,1,z+16,36,h*.54,18,0,.45,.12);
  put(rock,'#914e42',x-17,-1,z+25,18,h*.38,12,0,.7);
 }
 for(let x=40;x<end+400;x+=470){
  // 截锥形火山口，间断的熔岩岩脉保持简模轮廓。
  const geom=new T.CylinderGeometry(.145,1,1,11,1);put(geom,'#8e5451',x,28,-169,102,65,85,0,.12);
  put(stick,'#553d43',x,60.8,-169,14.6,.7,12.3);
  for(let j=0;j<4;j++)put(rock,'#c27758',x+5+j*3,49-j*9,-147+j*9,1.8,5.9,2,0,0,.25);
 }
 for(let x=-36,k=0;x<end;x+=13,k++){
  if(k%4===1)continue;const z=-15-rand(k+31)*17;
  put(rock,'#a86952',x,-2.05,z,4+rand(k)*5,3+rand(k+74)*3,2.7);
 }
 const leaf=new T.BufferGeometry();leaf.setAttribute('position',new T.Float32BufferAttribute([0,0,0,.42,.28,.89,0,-.46,2.6, 0,0,0,0,-.46,2.6,-.42,.28,.89],3));leaf.computeVertexNormals();
 function palm(x,z,h,lean,seed){
  const ground=z<-6?-1.25:0;
  const shift=lean*h*.5;
  if(seed===91&&x===c.tree){
   const trunk=node(p,stick,'#8f6549',x+shift,ground+h*.5,z,.18,h,.18);trunk.rotation.z=-lean;trunk.userData.auditAsset='撞击椰树';
  }else put(stick,'#8f6549',x+shift,ground+h*.5,z,.18,h,.18,0,0,-lean);
  const top=[x+2*shift,ground+h,z];
  for(let i=0;i<8;i++){const a=i*TAU/8+seed*.31;put(leaf,i%3?'#377969':'#639575',...top,1.05,.8,.95+rand(i+seed)*.3,-.18+(i%3)*.19,a,0);}
  put(orb,'#82593d',top[0],top[1]-.2,z+.17,.29,.33,.22);
 }
 for(let x=-45,k=0;x<end;x+=32,k++){const z=-9-rand(k+18)*7;put(rock,'#ad8868',x,-2.3,z,6.8,2.6,4.5);palm(x,z,5.6+rand(k+8)*2.4,.06+.09*rand(k),k);}
 palm(c.tree,1.28,5.1,.035,91);
 for(let k=0;k<18;k++)palm(c.sand+4+k*6.5,k%2?-8-rand(k)*6:-17,4.8+rand(k+5)*1.7,.08,k+20);
 // 为每一种几何和材质合批，长赛道不会产生几千次单独绘制。
 for(const [geom,by] of bins)for(const [col,arr] of by){const mesh=new T.InstancedMesh(geom,mat(col),arr.length);arr.forEach((m,i)=>mesh.setMatrixAt(i,m));p.add(mesh);}
 const water=new T.Mesh(new T.PlaneGeometry(len+1100,2000),new T.ShaderMaterial({uniforms:{clock:{value:0}},vertexShader:'varying vec3 wp;void main(){vec4 p=modelMatrix*vec4(position,1.);wp=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',fragmentShader:`varying vec3 wp;uniform float clock;void main(){float a=sin(wp.x*.31+wp.z*1.73+clock*1.2+.9*sin(wp.x*.27))+.41*sin(wp.x*.54-wp.z*2.41+clock*.8);float b=smoothstep(1.17,1.40,a);float v=clamp(.5+.2*a,0.,1.);vec3 col=mix(vec3(.026,.29,.34),vec3(.11,.55,.59),v);col=mix(col,vec3(.63,.83,.80),b*.82);float haze=smoothstep(40.,220.,distance(wp,cameraPosition));gl_FragColor=vec4(mix(col,vec3(.64,.80,.82),haze),1.);}`}));
 water.rotation.x=-PI/2;water.position.set(mid,-2.8,0);p.add(water);
 const wet=group(p);const patch=new T.InstancedMesh(orb,mat('#617a80'),170);
 for(let i=0;i<170;i++){dummy.rotation.set(0,rand(i)*.4,0);dummy.position.set(c.wet+rand(i+12)*(c.waveEnd-c.wet),.022,(rand(i+28)-.5)*7.4);dummy.scale.set(.7+rand(i+9)*3,.009,.3+rand(i+55)*.85);dummy.updateMatrix();patch.setMatrixAt(i,dummy.matrix);}wet.add(patch);
 const wash=node(p,orb,'#8fbebc',0,0,0,5,.12,3);
 const fish=[];function makeFish(size){
  const g=group(p);node(g,orb,'#e4a25d',0,0,0,.106,.12,.28);
  const tail=node(g,cone,'#e78955',0,0,-.31,.16,.21,.07);tail.rotation.x=PI/2;
  for(const side of [-1,1]){const fin=node(g,rock,'#d9e4cd',side*.14,.014,0,.19,.026,.14);fin.rotation.z=side*.3;}
  node(g,orb,'#253944',.079,.041,.14,.024,.023,.025);
  g.scale.setScalar(size);return g;
 }
 for(let i=0;i<28;i++)fish.push(makeFish(.9+rand(i+23)*.65));
 const faceFish=makeFish(1.36);
 // 浪壁是纵向有开口的卷曲水片。外表和白色浪脊共用每一帧相同的顶点轨迹。
 const nx=50,na=45,wgeom=new T.BufferGeometry(),wgpos=new Float32Array((nx+1)*(na+1)*3),idx=[],cols=[];
 for(let i=0;i<=nx;i++)for(let j=0;j<=na;j++){const h=j/na,swirl=h+.025*Math.sin(i*.47+h*9)+.010*Math.sin(i*.95-h*13),band=.5+.5*Math.sin(swirl*78+i*.40);const shade=color('#126773').lerp(color('#4fb3b1'),.15+.49*h+.24*band).lerp(color('#daeee0'),smooth(.86,1,swirl)*.97+((swirl>.44&&swirl<.84)?Math.pow(band,12)*.26:0));cols.push(shade.r,shade.g,shade.b);if(i<nx&&j<na){let a=i*(na+1)+j;idx.push(a,a+na+1,a+1,a+1,a+na+1,a+na+2);}}
 wgeom.setAttribute('position',new T.BufferAttribute(wgpos,3));wgeom.setAttribute('color',new T.Float32BufferAttribute(cols,3));wgeom.setIndex(idx);
 const wave=new T.Mesh(wgeom,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,fog:true}));wave.frustumCulled=false;p.add(wave);
 const foam=Array.from({length:0},()=>node(p,rock,'#c1eee6',0,0,0,1,1,1));
 // 后方反向翻卷的第二道水幕把洞口合上，车与合口之间始终留出距离。
 const curtainG=new T.PlaneGeometry(1,1,24,12),curtain=new T.Mesh(curtainG,new T.MeshStandardMaterial({color:'#52b3b5',roughness:.81,side:T.DoubleSide,flatShading:true}));
 curtain.frustumCulled=false;p.add(curtain);
 const spray=Array.from({length:23},()=>node(p,orb,'#c4e6df',0,0,0,.27,.31,.23));
 const flame=node(p,cone,'#ffc15e',0,0,0,.17,.5,.16);flame.rotation.z=PI/2;
 const coconut=node(p,orb,'#755238',0,0,0,.16,.19,.15);
 const sandBits=Array.from({length:13},()=>node(p,rock,'#ad865b',0,0,0,.085,.07,.09));
 const helmet=node(p,orb,'#2976a4',0,0,0,.245,.246,.26);node(helmet,orb,'#223844',0,0,.65,.81,.45,.48);
 const bump=node(p,orb,'#c68e74',0,0,0,.080,.067,.068);
 const shadow=new T.Mesh(new T.CircleGeometry(1,30),new T.MeshBasicMaterial({color:'#263e43',transparent:true,opacity:.23,depthWrite:false}));shadow.rotation.x=-PI/2;p.add(shadow);
 return {curtain,curtainG,spray,shadow,c,p,water,wet,wash,wave,wgpos,wgeom,nx,na,foam,fish,faceFish,flame,coconut,sandBits,helmet,bump,lamps};
}
export function coastFrame(e,shot,t,cast){
 const q=shot.coastCue,c=e.c,dt=(shot.frames-1)/24,tick=q.start+t*dt,shotNo=q.number,bike=cast.bike,rider=cast.tai,b=bike.p.position,r=rider.p.position,phase=((q.offsetFrames||0)+t*(shot.frames-1))/(q.beatFrames||shot.frames);
 e.water.material.uniforms.clock.value=tick;
 e.shadow.position.set(b.x,.046,b.z);e.shadow.scale.set(1.04+.13*Math.max(0,b.y),.34+.09*Math.max(0,b.y),1);e.shadow.material.opacity=.23-.15*clamp(b.y,0,1);
 e.lamps.forEach((o,i)=>{o.material=mat(tick>=c.go?'#47f597':tick>=c.go-2.45+i*.71?'#ff4b40':'#563638');});
 e.wet.visible=tick>=c.wetTime-.15;
 e.wash.visible=shotNo===10;if(e.wash.visible)e.wash.position.set(c.wet+3,.06,-8.0+15*phase);
 if(bike.model){
  // 用行驶距离除以半径计算轮子的转角；停在沙里时轮子也停在同一相位。
  for(const name of ['wheel_front','wheel_back']){const wheel=bike.model.getObjectByName(name);if(wheel)wheel.rotation.x=b.x/(.285*bike.p.scale.x);}
 }
 const schoolTime=tick-c.fishTime;
 e.fish.forEach((f,i)=>{
  const delay=(i%14)*.24+Math.floor(i/14)*.13-.25,elapsed=schoolTime-delay;
  f.visible=elapsed>=0&&elapsed<1.7;
  if(f.visible){const u=elapsed/1.7;f.position.set(c.fishX+delay*(c.fishMps||23)+(c.fishMps?c.fishMps*.90:20.8)+(i%3)*.7, -2.55+(5.1+Math.sin(i)*.5)*4*u*(1-u),-7.8+15.8*u+(i%3)*.65);f.rotation.set(-Math.atan((1-2*u)*1.5),.1,Math.sin(tick*14+i)*.17);}
 });
 if(c.visorContact&&(shotNo===13||shotNo===14)){
  // 以头盔的实际世界半径定接触面。鱼沿面罩切线横掠，只有尾梢两次点到表面。
  const fish=e.faceFish, f=tick*24-c.visorContact.frame, center=rider.head.getWorldPosition(new T.Vector3());
  const radius=.16*rider.p.scale.x, size=fish.scale.x;
  const approach=1-smooth(-8,0,f), leave=smooth(9,19,f);
  const gap=.085*Math.min(1,Math.abs(f),Math.abs(f-6))+.65*approach+1.3*leave;
  fish.visible=f>=-8&&f<20;
  // 鱼朝向前进轴，尾在中心之后；两次拍点位于盔壳前缘，鱼身始终在前方。
  fish.rotation.set(0,PI/2,.0);
  const tail=fish.children[1];
  tail.rotation.x=PI/2;tail.rotation.z=.65*Math.sin(f*PI/6);
  // 身体被面罩带着滑过，尾片绕自身根部摆动；两次接触帧正好经过中位。
  tail.rotation.order='ZXY';tail.rotation.y=.64*Math.sin(f*PI/6);
  fish.position.copy(center).add(new T.Vector3(radius+.415*size+gap,.025*Math.sin(f*PI/6),-.95*approach+1.65*leave));
 }else {e.faceFish.children[1].rotation.set(PI/2,0,0,'XYZ');e.faceFish.visible=shotNo===14&&phase<.89;if(e.faceFish.visible){const point=rider.head.getWorldPosition(new T.Vector3());const u=smooth(0,.28,phase),away=smooth(.67,.9,phase);e.faceFish.position.copy(point).add(new T.Vector3(.34-.13*u,.02,.2-1.55*(1-u)+2.65*away));e.faceFish.rotation.set(Math.sin(tick*26)*.56,0,.10);}}
 const age=tick-c.waveTime,endAge=c.waveExit-c.waveTime;
 const live=age>=0&&age<endAge+2.1;
 e.wave.visible=live;e.foam.forEach(o=>o.visible=live);
 if(live){
  // 浪头先在侧面抬起，再卷到头顶。出口由固定的世界坐标限定，车能真正越过浪前缘。
  const growth=smooth(-.36,2.6,age),curl=smooth(2.5,endAge*.68,age),collapse=smooth(endAge-.85,endAge+1.7,age);
  const front=Math.min(c.waveX+34+age*(c.waveMps||25),c.waveEnd),extent=104;
  function vertex(u,v){
   const x=front-extent+extent*u,tip=smooth(0,.19,u)*(1-.44*smooth(.87,1,u)),a=.15+v*(1.42+1.79*curl);
   const crest=Math.max(0,v-.66),wiggle=Math.sin(x*.31+tick*1.9)*.37+Math.sin(x*.72-tick*1.1)*.14;
   return [x,-2.62+(.83*Math.sin(a*.88)+.28*(1-Math.cos(a)))*9.7*growth*tip-3.6*crest*collapse+(wiggle-.1)*v,
   -10.4+(1.0-Math.cos(a))*6.5*(.52+.48*growth)+wiggle*v+.4*Math.sin(x*.11)*v];
  }
  for(let i=0;i<=e.nx;i++)for(let j=0;j<=e.na;j++){const ij=(i*(e.na+1)+j)*3;e.wgpos.set(vertex(i/e.nx,j/e.na),ij);}
  e.wgeom.attributes.position.needsUpdate=true;
  e.foam.forEach((o,i)=>{const v=vertex(i/(e.foam.length-1),1);o.position.set(...v);o.scale.set(2.7,.21+.10*Math.sin(i+tick*3),.31);o.rotation.y=i*.34;});
 }
 const closure=age>0?smooth(c.sealTime-1.25,c.sealTime+1,tick)*(1-smooth(c.waveExit+.4,c.waveExit+2.6,tick)):0;
 e.curtain.visible=closure>.005;
 const sealX=Math.min(c.waveEnd-1,b.x-7.6);
 if(e.curtain.visible){
  const arr=e.curtainG.attributes.position;let k=0;
  for(let iy=0;iy<=12;iy++)for(let ix=0;ix<=24;ix++){
   const u=ix/24,v=iy/12,lip=v*(1.65+1.52*closure),localX=sealX-28*(1-u);
   const amp=closure*(.63+.37*(1-smooth(.52,1,u)));
   arr.setXYZ(k++,localX+Math.sin(v*5+u*8)*.20,-2.65+(.91*Math.sin(.88*lip)+.28*(1-Math.cos(lip)))*7.2*amp+.29*Math.sin(localX*.61+v*3)*v,7.9-(1-Math.cos(lip))*4.9*amp);
  }
  arr.needsUpdate=true;e.curtainG.computeVertexNormals();
 }
 e.spray.forEach((o,i)=>{
  o.visible=closure>.15&&tick>c.waveExit-.7;
  if(o.visible){const u=(i*.618+tick*.92)%1;o.position.set(c.waveEnd-8+i%5*.4+u*1.9,-.3+3.85*4*u*(1-u),-2.7+(i%8)*.73+Math.sin(i)*u);o.scale.set(.36,.5,.31).multiplyScalar(.48+.7*(1-u));}
 });
 // 手掌接触点从实际车把求取。松手后仍看得见两只手从握把分离，再回到握把。
 const actor=shot.actions.find(a=>a.actor==='tai');
 if(actor?.takeKeys&&shotNo<=41){
  const grip=takeFrameSample(shot,actor,t)[9];
  if((shotNo<33||shotNo>=39)&&rider.p.visible){
   rider.grips.visible=true;
   for(const hand of rider.grips.children){
    const side=hand.userData.side,contact=bike.body.localToWorld(new T.Vector3(side*.204,.885,.385));
    const loose=rider.body.localToWorld(new T.Vector3(side*.30,.58,.12));
    hand.position.copy(rider.body.worldToLocal(loose.lerp(contact,grip)));
   }
  }
 }
 e.flame.visible=(shotNo>=5&&shotNo<=8||shotNo>=25&&shotNo<=28||shotNo===40);
 if(e.flame.visible){const len=.38+.3*Math.sin(tick*22)**2+(shotNo===6?.35:0);e.flame.position.copy(bike.body.localToWorld(new T.Vector3(0,.48,-.84))).x-=len*.47;e.flame.scale.set(.14,len,.18);}
 const nearTree=shotNo>=34&&shotNo<=39;
 e.coconut.visible=nearTree;
 if(nearTree){const elapsed=tick-c.coconutTime,y=elapsed<=0?4.35:Math.max(.17,4.35-4.905*elapsed**2);e.coconut.position.set(c.tree-.25+Math.max(0,Math.min(elapsed-.73,.8))*.7,y,1.04);}
 e.sandBits.forEach((o,i)=>{let amount=shotNo>=33&&shotNo<=44?1:0;if(shotNo===44)amount=1-smooth(.18,.83,phase);if(i>6&&shotNo>=38)amount=shotNo===38?1-smooth(.25,.7,phase):0;
  o.visible=amount>0;if(o.visible){const hit=shotNo===38||shotNo===44,fall=hit?1-amount:0;
   o.position.copy(bike.body.localToWorld(new T.Vector3((i%2?1:-1)*.14,.2+(i%4)*.11,-.69+i*.11)));o.position.y=Math.max(.035,o.position.y-fall*1.1);o.scale.set(.092,.064,.088).multiplyScalar(Math.max(.12,amount));}
 });
 const off=shotNo>42||shotNo===42&&phase>.47;
 if(shotNo===42)rider.helmet.visible=!off;
 e.helmet.visible=off;e.bump.visible=off;
 if(off){const lift=shotNo===42?1-smooth(.47,.94,phase):0;e.helmet.position.copy(rider.body.localToWorld(new T.Vector3(-.21,.30+.59*lift,.10)));e.helmet.rotation.y=rider.p.rotation.y;
 e.bump.position.copy(rider.head.localToWorld(new T.Vector3(.045,.09,.095)));}
}
