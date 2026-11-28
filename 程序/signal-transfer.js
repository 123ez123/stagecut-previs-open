// 实体和通信共用剧本中的名称，只有明确的通信语义才能免掉空间交接。
// “信号旗”、“无线电台”以及传递装有数据的信封仍是实物。
const electronic=/无线(?:电)?(?:传[送输]|发[送出]|接收|通信)|数据灯|发送指示灯|接收指示灯|无线电(?:报|消息)/;
const virtualName=/^(?:[\dA-Z一二三号车队计时遥测比赛无线电台通讯通信用的]*)(?:数据包|数据|电文|电台消息|无线电消息|信号|通信信息|报文)$/i;
export function isSignalTransfer(p,s){
 const prop=s?.prop;if(!prop)return false;
 if(prop.transferMode==='physical')return false;
 if(prop.transferMode==='signal')return true;
 const name=String(prop.name||'').trim();
 if(!virtualName.test(name)||!['光点',null,undefined].includes(prop.shape)||prop.restOn)return false;
 const allText=String(p?.script||'')+'。'+String(s.source||'');
 if(!electronic.test(allText))return false;
 if(p?.sets?.some(set=>set.blocks?.some(b=>b.name===name)))return false;
 // 同名数据包装在实体介质里或被从包中取出时，仍要摆实体。
 for(const part of allText.split(/[。！？；\n]/).filter(text=>text.includes(name))){
  if(/纸质|纸袋|信封|实体|优盘|U盘|硬盘|磁盘|芯片|插槽|插入|递给|手递|手持|双手递|塞进|从.{0,6}(?:口袋|背包|手里).{0,3}取出/i.test(part))return false;
 }
 return true;
}
export function signalPulse(s,frame){
 const a=s.prop;if(!a||a.offscreen||a.fromActor===a.toActor)return null;
 const send=Math.round((a.at??.5)*Math.max(0,s.frames-1));
 const delay=Number.isFinite(a.signalDelayFrames)?Math.max(0,Math.round(a.signalDelayFrames)):2;
 // 两帧是可编辑的收讯确认节奏；无线传播不计入物体移动距离。
 const receive=send+delay;
 const at=Math.round(frame);
 return {send,receive,from:at>=send&&at<send+8,to:at>=receive&&at<receive+8};
}
