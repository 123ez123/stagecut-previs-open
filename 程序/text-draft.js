const matches=(left,right)=>left.script===right.script&&left.settings===right.settings;
export function textDraftFields(project){
 return {script:project.scriptDraft??project.script??'',settings:project.settingsDraft??project.settings??''};
}

export function createTextDraft(storage,key,project){
 let base=textDraftFields(project),sent=null,owned=null;
 function read(){
  try{
   const record=JSON.parse(storage.getItem(key));
   const valid=fields=>typeof fields?.script==='string'&&typeof fields.settings==='string';
   return valid(record?.base)&&valid(record?.draft)?record:null;
  }catch{return null;}
 }
 function clear(record){
  try{if(storage.getItem(key)===JSON.stringify(record))storage.removeItem(key);}catch{}
 }
 function write(project){
  const draft=textDraftFields(project);
  if(matches(base,draft)&&!sent){
   if(owned)clear(owned);
   owned=null;
   return true;
  }
  // 同时记录正在提交的文字，回执丢失但已写盘时，仍能识别后续本地编辑。
  owned={base,sent,draft};
  try{storage.setItem(key,JSON.stringify(owned));return true;}catch{return false;}
 }
 return {
  write,
  sending(payload){
   if(owned){sent=textDraftFields(payload);write({scriptDraft:owned.draft.script,settingsDraft:owned.draft.settings});}
  },
  saved(payload,current){
   base=textDraftFields(payload);sent=null;
   if(owned&&matches(owned.draft,base)){clear(owned);owned=null;}
   else if(owned&&matches(owned.draft,textDraftFields(current)))write(current);
  },
  recover(){
   const record=read();if(!record)return null;
   if(matches(record.draft,base)){clear(record);return null;}
   return {draft:record.draft,conflict:!matches(record.base,base)&&!(record.sent&&matches(record.sent,base))};
  }
 };
}
