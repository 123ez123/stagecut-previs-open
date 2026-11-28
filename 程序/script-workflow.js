// 项目步骤反映已完成的产物，既不是任务百分比，也不会把待保存的旧镜头当作当前稿。
export function scriptWorkflow({hasScript,hasPlan,hasFreshShots,monitoring,rehearsing,lookupBusy,pendingLookup,busy}){
 if(rehearsing)return {step:'shots',primary:null,complete:['script','director']};
 if(monitoring||lookupBusy||pendingLookup)return {step:'director',primary:lookupBusy?null:'outline',complete:['script']};
 if(!hasScript)return {step:'script',primary:null,complete:[]};
 if(hasFreshShots)return {step:'shots',primary:busy?null:'preview',complete:hasPlan?['script','director','shots']:['script','shots']};
 if(hasPlan)return {step:'shots',primary:busy?null:'rehearse',complete:['script','director']};
 return {step:'director',primary:busy?null:'outline',complete:['script']};
}

export function handleFlowShortcut(event,button){
 if(event.key!=='Enter'||!(event.ctrlKey||event.metaKey)||event.repeat||event.isComposing||!button||button.disabled||button.hidden)return;
 event.preventDefault();button.click();
}
