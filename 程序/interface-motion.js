export const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
// 仅在用户明确切换上下文时入场。重新绘制画面、滑动参数、后台轮询都不重播。
const surfaces=new WeakSet();
export function enterSurface(node){
 if(!node||reducedMotion.matches)return;
 node.dataset.uiEnter='';
 if(surfaces.has(node))return;
 surfaces.add(node);
 const clear=event=>{
  if(event.target===node&&event.animationName==='stagecutFade')delete node.dataset.uiEnter;
 };
 node.addEventListener('animationend',clear);
 node.addEventListener('animationcancel',clear);
}
export function setText(node,value){
 if(node.textContent!==value)node.textContent=value;
}
