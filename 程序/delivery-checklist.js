import {reviewSummaryLabel} from './review-queue.js';
// 缺证据显示未核验，不把已生成的草稿、镜头数据或解析过的 XML 当成视觉/剪辑验收。
export function deliveryChecklist({script,plan,shots,review,webgl,exported}){
 const r=(id,label,state,message,section)=>({id,label,state,message,section});
 return [
  r('script','剧本',script?'ok':'next',script?'当前稿已录入。':'先粘贴带场次、动作或对白的剧本。','script'),
  r('director','导演镜头表',plan?'ok':'next',plan?'当前稿有可编辑的导演单。':'生成与当前剧本及设定一致的导演单。','script'),
  r('shots','排演镜头',shots>0?'ok':'next',shots>0?'当前稿已有 '+shots+' 镜数据。':'先排演当前稿，旧镜头不计入。','stage'),
  r('review','审片',review?.accepted?'ok':review?'next':'unknown',
   review?.accepted?'此版通过工作台六项复核。':review?reviewSummaryLabel(review)+'。':'这一版尚未运行审片。','review'),
  r('preview','三维预览',webgl?'unknown':'blocked',webgl?'浏览器支持 WebGL；实际画面需连看核对。':'本浏览器无 WebGL，不能签核三维画面。','stage'),
  r('export','精剪交付',exported?'ok':webgl?'next':'blocked',
   exported?'本次会话已将当前全片导出，XML 与包内素材通过一致性检查；达芬奇导入仍需确认。':
    webgl?'请先做导出预检，再导出核对素材。':'这里无法渲染；可核对输入，但不能签核达芬奇导入。','preflight')
 ];
}
