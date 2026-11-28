// 只解释点名运动物体的明确银幕走向，视线和“停在画右”等静态位置不参加计算。
import {Raycaster,Vector2} from 'three';

export function screenTravelOrders(p,s){
 if(s.move!=='固定'||!s.directorCard)return [];
 const d=s.directorCard,clauses=[d.blocking,d.carry,d.previs?.checks?.blocking].filter(Boolean).join('。').split(/[，。！？；,;]/);
 const out=[];
 for(const role of p.roles){
  if(!s.actions.some(a=>a.actor===role.id))continue;
  const signs=new Set();
  for(const text of clauses){
   const at=text.indexOf(role.name);if(at<0)continue;
   const act=text.slice(at+role.name.length);
   if(/望|看向|注视|转头|停在|画右侧|画左侧/.test(act))continue;
   if(!/驶|移动|横过|横穿|跑|走|倒行|继续向画|让开/.test(act))continue;
   const target=act.match(/(?:从|由)(?:画|屏幕)?[左右](?:向|往|至|到)(?:画|屏幕)?([左右])|(?:向|往)(?:画|银幕|屏幕)([左右])/);
   if(target)signs.add((target[1]||target[2])==='右'?1:-1);
  }
  if(signs.size===1)out.push({id:role.id,name:role.name,sign:[...signs][0]});
 }
 return out;
}
export function oppositeTravel(order,samples){
 if(samples.length<3)return null;
 const a=samples[0],b=samples.at(-1),dx=b.center-a.center,side=b.side-a.side;
 // 迎面开来时外轮廓会向两侧变大。主体中心、相机横轴上的真实运动和至少两条可见边缘须同向。
 if(a.depth<=0||b.depth<=0||dx*order.sign>=-.016||side*order.sign>=-.1)return null;
 const evidence=[];const distinct=new Set();
 for(let row=0;row<a.rows.length;row++)for(let edge=0;edge<2;edge++){
  const values=samples.map(s=>({frame:s.frame,x:s.rows[row][edge]})).filter(v=>v.x!=null&&v.x>0&&v.x<1);
  if(values.length<3)continue;
  const first=values[0],last=values.at(-1),travel=last.x-first.x;
  if(Math.abs(travel)<.12)continue;
  if(travel*order.sign>0)return null;
  distinct.add(row);evidence.push({first,last});
 }
 if(distinct.size<2)return null;
 return evidence.sort((a,b)=>Math.abs(b.last.x-b.first.x)-Math.abs(a.last.x-a.first.x))[0];
}

export function screenTravelIssues(p,s,stage){
 const orders=screenTravelOrders(p,s);if(!orders.length)return [];
 const frames=[...new Set([0,.16,.32,.52,.68,.84,1].map(q=>Math.round(q*(s.frames-1))))],observations=new Map(orders.map(o=>[o.id,[]]));
 const ray=new Raycaster(),point=new Vector2();
 for(const frame of frames){
  stage.at(p,s,frame/Math.max(1,s.frames-1),false);
  const roots=[stage.set,stage.prop,...Object.values(stage.cast).map(r=>r.p)],meshes=[];
  for(const root of roots)root.traverseVisible(n=>{if(n.isMesh)meshes.push(n);});
  const rowsPerActor=new Map(orders.map(o=>[o.id,[]]));
  for(const y of [-.32,0,.32]){
   const row=new Map(orders.map(o=>[o.id,[null,null]]));
   for(let col=0;col<=24;col++){
    point.set(col/12-1,y);ray.setFromCamera(point,stage.cam);
    const hit=ray.intersectObjects(meshes,false)[0];if(!hit)continue;
    for(let n=hit.object;n;n=n.parent){
     const order=orders.find(o=>stage.cast[o.id]?.p===n);if(!order)continue;
     const extent=row.get(order.id);extent[0]??=col/24;extent[1]=col/24;break;
    }
   }
   for(const o of orders)rowsPerActor.get(o.id).push(row.get(o.id));
  }
  for(const o of orders){
   const pos=stage.subjectPoint(o.id,.5),camPos=pos.clone().applyMatrix4(stage.cam.matrixWorldInverse);
   observations.get(o.id).push({frame,center:pos.project(stage.cam).x,side:camPos.x,depth:-camPos.z,rows:rowsPerActor.get(o.id)});
  }
 }
 const issues=[];
 for(const o of orders){
  const result=oppositeTravel(o,observations.get(o.id));if(!result)continue;
  const {first,last}=result,to=o.sign===1?'右':'左',actual=o.sign===1?'左':'右';
  issues.push({id:s.id,level:'运动方向',severity:'check',code:'directed-screen-travel',actor:o.id,frame:first.frame,evidence:result,
   msg:o.name+' 按导演单应向画'+to+'。固定机位的实际可见边缘从第 '+(first.frame+1)+' 帧画宽 '+Math.round(first.x*100)+'% 移到第 '+(last.frame+1)+' 帧 '+Math.round(last.x*100)+'%，主体投影也向'+actual+'。检查车道朝向、遮挡和相邻镜的走向。'});
 }
 return issues;
}
