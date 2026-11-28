import {setProgress} from './task-progress.js';
import {enterSurface,setText} from './interface-motion.js';

// 设置在项目库和排镜页使用同一份服务端配置。密钥仅在本次填表时留在密码框里。
export function createConnectionSettings(api, openVoice) {
 const dialog=document.createElement('dialog');
 dialog.id='aiSettingsDialog';dialog.setAttribute('aria-labelledby','aiSettingsHeading');
 dialog.innerHTML=`<form id="aiSettingsForm">
  <div class="connectionHeading"><h2 id="aiSettingsHeading">工作台设置</h2><button type="button" id="aiClose" aria-label="关闭设置" title="关闭设置">×</button></div>
  <fieldset id="aiFields"><legend>导演 AI</legend>
   <label for="aiProvider">连接方式</label><select id="aiProvider" name="provider">
    <option value="codex">本机 Codex</option><option value="deepseek">DeepSeek</option>
    <optgroup label="Kimi"><option value="kimi">Kimi · 中国大陆</option><option value="kimi-global">Kimi · 国际</option></optgroup>
    <option value="compatible">兼容 OpenAI 的 API</option>
   </select>
   <p class="connectionHint" id="aiMethodHint"></p>
   <div id="aiApiFields" hidden>
    <label for="aiBaseUrl">接口地址</label><input id="aiBaseUrl" name="baseUrl" type="url" inputmode="url" aria-describedby="aiMethodHint" placeholder="https://服务商域名/v1…" spellcheck="false" autocomplete="off">
    <label for="aiModel">模型名称</label><input id="aiModel" name="model" placeholder="服务商提供的模型 ID…" spellcheck="false" autocomplete="off">
    <label for="aiApiKey">API Key</label><div class="connectionKey"><input id="aiApiKey" name="providerKey" aria-describedby="aiKeyHint" type="password" autocomplete="new-password" spellcheck="false"><a id="aiKeyLink" target="_blank" rel="noopener noreferrer" hidden>获取 API Key ↗</a><button id="aiClearKey" type="button" hidden>移除密钥</button></div>
    <div class="connectionLinks" id="aiVendorLinks" hidden><a id="aiDocsLink" target="_blank" rel="noopener noreferrer">接口文档 ↗</a><span id="aiConnected" class="connectionBadge" hidden>已连接</span></div>
    <p class="connectionHint" id="aiKeyHint"></p>
   </div>
   <button type="button" id="aiTest">测试连接</button>
  </fieldset>
  <div class="connectionVoice"><div><h3>对白配音</h3><p>默认优先使用已安装的本地千问</p></div><button id="aiVoiceSettings" type="button" title="在新窗口配置 MiniMax 密钥并试音">MiniMax 设置与试音 ↗</button></div>
  <details class="runwayConnection" id="runwayConnection">
   <summary>视频生成 · Runway</summary>
   <div class="runwayFields">
    <label for="runwayApiKey">API Key</label><div class="connectionKey"><input id="runwayApiKey" name="runwayKey" type="password" autocomplete="new-password" spellcheck="false" aria-describedby="runwayHint"><a href="https://dev.runwayml.com/settings/api-keys" target="_blank" rel="noopener noreferrer">获取 API Key ↗</a></div>
    <p id="runwayHint" class="connectionHint">验证 Runway API Key。镜头预演由工作台渲染。</p>
    <div class="runwayActions"><a href="https://docs.dev.runwayml.com/api/" target="_blank" rel="noopener noreferrer">接口文档 ↗</a><button id="runwayForget" type="button" hidden>移除密钥</button><button id="runwayTest" type="button">测试并连接</button></div>
    <p id="runwayStatus" class="connectionHint" role="status" aria-live="polite"></p>
   </div>
  </details>
  <details class="operationLog" id="operationLog">
   <summary>运行日志</summary>
   <div class="operationLogTools"><p id="operationLogStatus" role="status" aria-live="polite"></p><button id="refreshOperationLog" type="button">刷新</button></div>
   <ol id="operationLogEntries" aria-label="最近的操作记录" tabindex="0" hidden></ol>
  </details>
  <p class="connectionHint" id="aiScopeNote">连接设置用于本机全部项目。测试会发起模型请求，可能产生少量费用。</p>
  <div class="connectionFooter"><div class="connectionFeedback"><p id="aiSettingsStatus" role="status" aria-live="polite"></p><progress id="aiSettingsProgress" aria-labelledby="aiSettingsStatus" hidden></progress></div><button type="button" id="aiRetry" hidden>重新读取</button><button type="submit" id="aiSave" class="lime">保存设置</button></div>
  <div id="aiLeave" class="connectionLeave" hidden><span>有尚未保存的设置</span><button type="button" id="aiKeep">继续编辑</button><button type="button" id="aiDiscard">放弃修改</button></div>
 </form>`;
 document.body.append(dialog);
 const $=id=>dialog.querySelector('#'+id);
 const provider=$('aiProvider'),url=$('aiBaseUrl'),model=$('aiModel'),key=$('aiApiKey'),fields=$('aiFields');
 const status=$('aiSettingsStatus'),save=$('aiSave'),test=$('aiTest'),clear=$('aiClearKey');
 let initial=null,waiting=false,saving=false,removeKey=false,version=0;
 const runway=$('runwayConnection'),runwayKey=$('runwayApiKey'),runwayTest=$('runwayTest'),runwayForget=$('runwayForget');
 let runwayWaiting=false,runwayHasKey=false,runwayLoaded=false,runwayRemoval=false;
 const log=$('operationLog'),logStatus=$('operationLogStatus'),logEntries=$('operationLogEntries');
 const logTime=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const outcomes={started:'开始',succeeded:'成功',failed:'失败',cancelled:'已取消'};
 let logRequest=0;
 async function readOperations(){
  if(!dialog.open||!log.open)return;
  const request=++logRequest,refresh=$('refreshOperationLog');
  refresh.disabled=true;logStatus.textContent='正在读取…';
  try{
   const {entries}=await api('operation-log',{},AbortSignal.timeout(8000));
   if(request!==logRequest)return;
   logStatus.textContent=entries.length?'最近 '+entries.length+' 条':'暂无运行记录';
   logEntries.replaceChildren(...entries.map(row=>{
    const item=document.createElement('li'),time=document.createElement('time'),label=document.createElement('strong'),chip=document.createElement('span');
    const date=new Date(row.time*1000);
    time.dateTime=date.toISOString();time.textContent=logTime.format(date);label.textContent=row.operation;
    chip.className='operationResult';chip.dataset.outcome=row.outcome;chip.textContent=outcomes[row.outcome]||'未知';
    item.append(time,label,chip);
    if(row.detail){const detail=document.createElement('small');detail.textContent=row.detail;item.append(detail);}
    return item;
   }));
   logEntries.hidden=!entries.length;
  }catch{if(request===logRequest)logStatus.textContent='暂时读不到日志，请点刷新重试。';}
  finally{if(request===logRequest)refresh.disabled=false;}
 }
 log.ontoggle=()=>{if(log.open)void readOperations();else logRequest++;};
 $('refreshOperationLog').onclick=()=>void readOperations();
 function message(text='',error=false){setText(status,text);status.classList.toggle('bad',error);}
 function connectionError(error){
  if(error.name==='TimeoutError')return '等待工作台回复超时，可以重新读取设置或重试连接。';
  if(error instanceof TypeError)return '连接工作台失败，请检查本机服务后再试。';
  return error.message;
 }
 const selectedProfile=()=>initial?.profiles?.[provider.value]
  ||(provider.value==='compatible'&&['codex','compatible'].includes(initial?.provider)?initial:null)
  ||{baseUrl:'',model:'',hasKey:false};
 const selectedPreset=()=>initial?.presets?.[provider.value];
 function lock(value){
  waiting=value;
  const progress=$('aiSettingsProgress');progress.hidden=!value;setProgress(progress);
  fields.disabled=value||!initial;save.disabled=fields.disabled;test.disabled=fields.disabled;
 }
 function showRunway(message,error=false){
  $('runwayStatus').textContent=message;$('runwayStatus').classList.toggle('bad',error);
 }
 function syncRunway(){
  runwayKey.disabled=runwayWaiting;runwayTest.disabled=runwayWaiting||(!runwayHasKey&&!runwayKey.value.trim());
  runwayForget.hidden=!runwayHasKey||!!runwayKey.value;runwayForget.disabled=runwayWaiting;
  runwayForget.textContent=runwayRemoval?'确认移除':'移除密钥';
  runwayKey.placeholder=runwayHasKey?'留空沿用已保存的密钥…':'粘贴 Runway API Key…';
  $('aiClose').disabled=saving||runwayWaiting;
 }
 async function readRunway(){
  if(runwayWaiting||runwayLoaded)return;
  const current=version;
  runwayWaiting=true;syncRunway();showRunway('读取 Runway 设置…');
  try{
   const result=await api('runway-settings',undefined,AbortSignal.timeout(8000));
   if(current!==version)return;
   runwayHasKey=!!result.hasKey;runwayLoaded=true;showRunway(runwayHasKey?'已连接':'');
  }catch(e){if(current===version)showRunway(connectionError(e),true);}
  finally{if(current===version){runwayWaiting=false;syncRunway();}}
 }
 async function submitRunway(remove=false){
  if(runwayWaiting||(!remove&&!runwayHasKey&&!runwayKey.value.trim()))return;
  const current=version;
  runwayWaiting=true;syncRunway();showRunway(remove?'正在移除密钥…':'正在验证 Runway 连接…');
  try{
   const answer=await api('runway-settings',remove?{clearKey:true}:{apiKey:runwayKey.value.trim()},AbortSignal.timeout(30000));
   if(current!==version)return;
   runwayHasKey=!!answer.hasKey;runwayLoaded=true;runwayRemoval=false;runwayKey.value='';
   showRunway(runwayHasKey?'已连接':'已移除本机密钥。');
  }catch(e){if(current===version)showRunway(connectionError(e),true);}
  finally{if(current===version){runwayWaiting=false;syncRunway();}}
 }
 runway.ontoggle=()=>{if(runway.open&&dialog.open)void readRunway();};
 runwayKey.oninput=()=>{runwayRemoval=false;syncRunway();showRunway('');$('aiLeave').hidden=true;};
 runwayTest.onclick=()=>void submitRunway();
 runwayForget.onclick=()=>{
  if(runwayRemoval){void submitRunway(true);return;}
  runwayRemoval=true;syncRunway();showRunway('再次点击「确认移除」即可删除本机密钥。');
 };
 function payload(){
  if(provider.value==='codex')return {provider:'codex'};
  const data={provider:provider.value,baseUrl:url.value.trim(),model:model.value.trim()};
  if(key.value.trim())data.apiKey=key.value.trim();
  else if(removeKey)data.clearKey=true;
  return data;
 }
 const cleanUrl=v=>(v||'').trim().replace(/\/+$/,'');
 function changed(){
  const saved=selectedProfile();
  return !!runwayKey.value||!!initial&&(initial.provider!==provider.value||
   provider.value!=='codex'&&(cleanUrl(url.value)!==cleanUrl(saved.baseUrl)||model.value.trim()!==saved.model||!!key.value||removeKey));
 }
 function sync(){
  const external=provider.value!=='codex',preset=selectedPreset(),saved=selectedProfile();
  $('aiApiFields').hidden=!external;url.required=external;model.required=external;url.disabled=!external;model.disabled=!external;key.disabled=!external;
  url.readOnly=!!preset;
  test.textContent=preset?'测试并连接':'测试连接';
  save.hidden=!!preset&&!removeKey;save.textContent=preset?'确认移除':'保存设置';
  $('aiKeyLink').hidden=$('aiVendorLinks').hidden=!preset;
  if(preset){$('aiKeyLink').href=preset.keys;$('aiDocsLink').href=preset.docs;}
  $('aiConnected').hidden=!(preset&&initial.provider===provider.value&&saved.verified&&
   cleanUrl(url.value)===cleanUrl(saved.baseUrl)&&model.value.trim()===saved.model&&!key.value&&!removeKey);
  $('aiMethodHint').textContent=external?'拆镜会发送剧本和项目设定，审片还会发送分镜图。请选择支持图片的模型。':
   initial?.codexAvailable?'沿用本机 Codex 的登录，通过其模型服务处理剧本、设定和审片取样图。':
   '本机服务尚未检测到 Codex。请安装并登录，或选择 API。';
  const reusable=saved.hasKey&&cleanUrl(url.value)===cleanUrl(saved.baseUrl);
  key.placeholder=removeKey?'保存后移除…':reusable?'留空沿用已保存的密钥…':'输入服务商密钥…';
  clear.hidden=!external||!reusable||!!key.value;
  clear.textContent=removeKey?'撤回移除':'移除密钥';
  $('aiKeyHint').textContent=removeKey?(preset&&initial.provider===provider.value?'移除后切回本机 Codex。':'确认后移除本机密钥。'):preset?
   '各厂商密钥独立保存在本机，测试通过后直接启用。':!reusable&&saved.hasKey?
   '更换接口地址需重新填入密钥。本机免鉴权服务可留空。':'密钥仅保存在本机。本机免鉴权服务可留空。';
 }
 function selectFields(){
  const saved=selectedProfile();
  removeKey=false;url.value=saved.baseUrl;model.value=saved.model;key.value='';sync();
 }
 function populate(data){
  initial=data;
  for(const option of provider.options)if(!['codex','compatible'].includes(option.value))
   option.disabled=!data.presets?.[option.value];
  provider.value=data.provider;selectFields();
  $('aiLeave').hidden=true;
 }
 async function read(){
  const current=++version;initial=null;lock(true);$('aiRetry').hidden=true;message('读取设置…');
  try{const data=await api('ai-settings',undefined,AbortSignal.timeout(10000));if(current!==version)return;populate(data);message();}
  catch(e){if(current!==version)return;message(connectionError(e),true);$('aiRetry').hidden=false;}
  finally{if(current===version)lock(false);}
 }
 async function submit(isTest){
  if(waiting||!initial||!$('aiSettingsForm').reportValidity())return;
  const data=payload(),current=version,preset=selectedPreset();
  const activating=preset&&isTest;
  if(activating)data.activate=true;
  const forgetting=!!preset&&!isTest&&removeKey;
  saving=!isTest||!!activating;syncRunway();lock(true);$('aiLeave').hidden=true;
  message(isTest?(provider.value==='codex'?'测试连接 · 等待本机 Codex 回复':'测试连接 · 等待模型接口回复'):'正在将连接设置保存到本机…');
  try{
   const answer=await api(isTest?'ai-test':'ai-settings',data,AbortSignal.timeout(isTest?195000:10000));
   if(current!==version)return;
   if(activating){populate(answer.settings);message('已连接。下次 AI 任务将使用此连接。');}
   else if(isTest)message(answer.message||'连接测试成功。');
   else{populate(answer);message(forgetting?'已移除本机密钥。':'已保存，下次 AI 任务将使用此连接。');}
  }catch(e){if(current===version)message(connectionError(e),true);}
  finally{if(current===version){saving=false;syncRunway();lock(false);}}
 }
 for(const input of [url,model,key])input.addEventListener('input',()=>{if(key.value)removeKey=false;sync();message();$('aiLeave').hidden=true;});
 provider.addEventListener('change',()=>{selectFields();if(!$('aiApiFields').hidden)enterSurface($('aiApiFields'));message();$('aiLeave').hidden=true;});
 clear.onclick=()=>{removeKey=!removeKey;sync();message();};
 $('aiSettingsForm').onsubmit=e=>{
  e.preventDefault();
  if(document.activeElement===runwayKey){void submitRunway();return;}
  void submit(!!selectedPreset()&&!removeKey);
 };
 $('aiRetry').onclick=()=>void read();test.onclick=()=>void submit(true);
 $('aiVoiceSettings').onclick=()=>openVoice();
 function warnOnLeave(e){if(dialog.open&&(saving||runwayWaiting||changed())){e.preventDefault();e.returnValue='';}}
 function close(){
  if(saving||runwayWaiting)return;
  if(changed()){$('aiLeave').hidden=false;$('aiKeep').focus();return;}
  dialog.close();
 }
 $('aiClose').onclick=close;$('aiKeep').onclick=()=>{$('aiLeave').hidden=true;provider.focus();};
 $('aiDiscard').onclick=()=>dialog.close();
 dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
 dialog.addEventListener('close',()=>{if(dialog.open)return;window.removeEventListener('beforeunload',warnOnLeave);version++;key.value='';initial=null;removeKey=false;
  runwayWaiting=runwayHasKey=runwayLoaded=runwayRemoval=false;runway.open=false;runwayKey.value='';syncRunway();showRunway('');
  logRequest++;log.open=false;logEntries.replaceChildren();logEntries.hidden=true;
  const link=new URL(location.href);
  if(link.searchParams.get('settings')==='1'){link.searchParams.delete('settings');history.replaceState(history.state,'',link);}
 });
 // 模态设置里的编辑、空格和撤销只影响表单，避免修改后面的镜头。
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 return ()=>{if(dialog.open)return;dialog.showModal();window.addEventListener('beforeunload',warnOnLeave);void read();};
}

export function settingsButton(open){
 const button=document.createElement('button');button.type='button';button.className='connectionLauncher';button.dataset.openSettings='';
 button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','aiSettingsDialog');
 button.title='工作台设置：AI 连接和对白配音';button.setAttribute('aria-label','工作台设置');
 button.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4 6h4m4 0h8M4 12h10m4 0h2M4 18h2m4 0h10"/><circle cx="10" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="18" r="2"/></svg><span>设置</span>';
 button.onclick=open;return button;
}
