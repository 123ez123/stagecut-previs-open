import assert from 'node:assert/strict';
import {createTextDraft} from '../程序/text-draft.js';

const items=new Map();
const storage={getItem:key=>items.get(key)||null,setItem:(key,value)=>items.set(key,value),removeItem:key=>items.delete(key)};
const original={script:'原稿',settings:'原设定'};
const typed={...original,scriptDraft:'多一句。',settingsDraft:'新设定'};
const key='作品甲';
const backup=createTextDraft(storage,key,original);
backup.write(typed);
assert.deepEqual(createTextDraft(storage,key,original).recover(),
 {draft:{script:'多一句。',settings:'新设定'},conflict:false});
assert.equal(createTextDraft(storage,'作品乙',original).recover(),null);
assert.equal(createTextDraft(storage,key,{...original,script:'另一窗口已改'}).recover().conflict,true);
backup.sending(typed);
const next={...typed,scriptDraft:'多两句。'};
backup.write(next);
assert.equal(createTextDraft(storage,key,typed).recover().conflict,false);
backup.saved(typed,next);
assert.equal(createTextDraft(storage,key,typed).recover().draft.script,'多两句。');
backup.sending(next);
backup.saved(next,next);
assert.equal(createTextDraft(storage,key,next).recover(),null);
const blocked=createTextDraft({...storage,setItem:()=>{throw new Error('额度已满');}},key,original);
assert.equal(blocked.write(typed),false);
console.log('断续保存、回执丢失、其他窗口写盘冲突、作品隔离与浏览器存储不可用通过。');
