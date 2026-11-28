// 同一镜中同一对实体可能同时撞到头部和躯干。时段重叠才合并，原记录仍逐条留在 findings。
export function reviewGroups(findings){
 const groups=[],byPair=new Map();
 for(const [index,f] of findings.entries()){
  if(f.reason)continue;
  if(f.kind==='coverage'){
   let group=groups.find(g=>g.kind==='coverage');
   if(!group){group={kind:'coverage',indices:[]};groups.push(group);}
   group.indices.push(index);
  }else if(f.contact){
   const {pairIds,start,end}=f.contact;
   if(!Array.isArray(pairIds)||pairIds.length!==2){
    groups.push({kind:'contact',start,end,indices:[index]});continue;
   }
   const key=JSON.stringify([...pairIds].sort());
   if(!byPair.has(key))byPair.set(key,[]);
   byPair.get(key).push({index,start,end});
  }else groups.push({kind:f.kind||'judgment',indices:[index]});
 }
 for(const contacts of byPair.values()){
  let current;
  for(const c of contacts.sort((a,b)=>a.start-b.start||a.end-b.end)){
   if(!current||c.start>current.end){
    current={kind:'contact',indices:[c.index],start:c.start,end:c.end};groups.push(current);
   }else{current.end=Math.max(current.end,c.end);current.indices.push(c.index);}
  }
 }
 for(const group of groups){
  group.indices.sort((a,b)=>a-b);
  group.repair=group.indices.some(i=>findings[i].repair);
 }
 return groups.sort((a,b)=>a.indices[0]-b.indices[0]);
}

// 同一场次重复相交时，先看这一对实体的公共摆位。各镜仍须分别确认。
export function repeatedContacts(shots){
 const pairs=new Map();
 for(const shot of shots){
  for(const group of shot.groups.filter(g=>g.kind==='contact')){
   const contact=shot.findings[group.indices[0]].contact;
   if(!shot.scene||contact.pairIds?.length!==2)continue;
   const ids=[...contact.pairIds].sort(),key=JSON.stringify([shot.scene,ids]);
   if(!pairs.has(key))pairs.set(key,{scene:shot.scene,pairIds:ids,label:contact.label,shots:[]});
   const item=pairs.get(key);
   if(item.shots.at(-1)?.id!==shot.id)item.shots.push({id:shot.id,intervals:[]});
   item.shots.at(-1).intervals.push([group.start,group.end]);
  }
 }
 return [...pairs.values()].filter(g=>g.shots.length>1).sort((a,b)=>b.shots.length-a.shots.length);
}

export const evidenceKinds={coverage:'缺画面核验',contact:'三维相交',visibility:'画面遮挡',framing:'画面构图',axis:'轴线',cut:'剪点衔接',motion:'动作测量',visual:'画面意见',judgment:'拍摄提示'};
export function evidenceKind(n){
 if(/轴线|运动方向/.test(n.level)||n.code==='cut-axis')return 'axis';
 if(n.previousId||/视点衔接/.test(n.level))return 'cut';
 if(/遮挡/.test(n.level))return 'visibility';
 if(/构图/.test(n.level))return 'framing';
 if(/姿态|朝向|速度|调度|节奏|反应/.test(n.level))return 'motion';
 return 'judgment';
}

export function summarizeReview(shots,gaps,scanned){
 const counts={repair:0,inspect:0,coverageShots:0,coverageChecks:0,modelGaps:gaps.filter(g=>!g.reason).length,
  scanPending:!scanned,rawFindings:0,rawOpen:0};
 for(const shot of shots){
  counts.rawFindings+=shot.findings.length;
  for(const group of shot.groups){
   counts.rawOpen+=group.indices.length;
   if(group.kind==='coverage'){
    counts.coverageShots++;counts.coverageChecks+=group.indices.length;
   }else if(group.repair)counts.repair++;
   else counts.inspect++;
  }
 }
 return counts;
}

export function reviewSummaryLabel(report){
 if(report?.accepted)return '六项复核通过';
 if(!report)return '尚无审片记录';
 const c=report.counts;
 if(!c)return '旧版记录 · '+report.open+' 项未签核';
 const parts=[];
 if(c.repair)parts.push(c.repair+' 项需返修');
 if(c.inspect)parts.push(c.inspect+' 条核查线索');
 if(c.coverageShots)parts.push(c.coverageShots+' 镜缺画面核验');
 if(c.modelGaps)parts.push(c.modelGaps+' 处模型未覆盖');
 if(c.scanPending)parts.push('待逐帧扫描');
 return parts.join(' · ')||'尚未签核';
}
