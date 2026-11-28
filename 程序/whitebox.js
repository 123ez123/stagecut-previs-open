// 每个部件使用整体宽、高、厚的比例。尺寸改动后，所有部件保持相对位置与比例。
export const whiteboxShapes=['方盒','椭球','圆柱','船艏'];
const piece=(shape,x,y,z,w,h,d)=>({shape,center:[x,y,z],size:[w,h,d]});
export const whiteboxPresets={
 '小型飞机':{name:'小型飞机',size:[10.9,2.7,8.3],parts:[
  piece('椭球',0,.43,0,.17,.44,1),piece('方盒',0,.41,.06,1,.06,.25),
  piece('方盒',0,.40,-.38,.38,.05,.20),piece('方盒',0,.74,-.37,.033,.52,.20),
  piece('圆柱',-.038,.13,.13,.018,.26,.035),piece('圆柱',.038,.13,.13,.018,.26,.035),
 ]},
 '小型船只':{name:'小型船只',size:[3.7,3,10.5],parts:[
  piece('船艏',0,.27,0,1,.54,1),piece('方盒',0,.71,-.07,.64,.34,.32),
  piece('圆柱',0,.93,-.11,.035,.14,.038),
 ]},
};

export function validWhitebox(template){
 const vector=values=>Array.isArray(values)&&values.length===3&&values.every(Number.isFinite);
 if(!template||typeof template.name!=='string'||!template.name.trim()||template.name.length>60||
    !vector(template.size)||template.size.some(n=>n<.01||n>100)||
    !Array.isArray(template.parts)||template.parts.length<1||template.parts.length>16)return false;
 return template.parts.every(part=>part&&whiteboxShapes.includes(part.shape)&&
  vector(part.center)&&vector(part.size)&&part.size.every(n=>n>=.003&&n<=1)&&
  part.center.every((at,i)=>at-part.size[i]/2>=(i===1?0:-.5)-1e-6&&at+part.size[i]/2<=(i===1?1:.5)+1e-6));
}
