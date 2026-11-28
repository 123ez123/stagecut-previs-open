import compositions from './vendor/compositions.json';

export const tags={red:['朱红','#ec847e'],amber:['琥珀','#e3b26c'],green:['青绿','#7fc3a5'],blue:['蓝色','#74a7e6'],purple:['紫色','#b29bdd']};
export const frames={ECU:'大特写',CU:'近景',MCU:'中近景',MS:'中景',WS:'全景',EWS:'远景',OTS:'过肩',POV:'主观',AERIAL:'俯拍',TWO_SHOT:'双人'};
export const cardFields={purpose:'此镜要看懂什么',knowledge:'观众与人物的信息差',blocking:'站位、遮挡与视线',entry:'如何接入',cut:'何时切出',carry:'下一镜接什么',alternative:'备选拍法与取舍'};
export function composition(key){return Object.hasOwn(frames,key)?compositions[key]:'';}
export function duplicateShot(s){
 const copy=structuredClone(s);copy.id='S-'+crypto.randomUUID().slice(0,8);copy.name=s.name+' · 副本';
 // 副本保留原配音、动作和机位，但复制的动作事件不应再反向联动原镜头。
 for(const a of copy.actions)for(const cue of a.poseCues||[])if(cue.link)cue.link=crypto.randomUUID();
 delete copy.aiContext;delete copy.repairNote;return copy;
}
export function neighborNote(prev,s){
 if(!prev||prev.scene!==s.scene)return '';
 const changes=[];
 for(const a of s.actions){
  const last=prev.actions.find(v=>v.actor===a.actor);if(!last)continue;
  const meters=Math.hypot(a.start[0]-last.end[0],a.start[1]-last.end[1]);
  const yaw=Math.abs(((a.start[2]-last.end[2]+540)%360)-180);
  if(meters>.2||yaw>25)changes.push({actor:a.actor,meters,yaw});
 }
 return changes;
}
