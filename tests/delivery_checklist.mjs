import assert from 'node:assert/strict';
import {deliveryChecklist} from '../程序/delivery-checklist.js';
function check(inputs){return Object.fromEntries(deliveryChecklist(inputs).map(v=>[v.id,v]));}
assert.deepEqual(Object.values(check({script:false,plan:false,shots:0,webgl:false})).map(r=>r.state),['next','next','next','unknown','blocked','blocked']);
const draft=check({script:true,plan:true,shots:2,review:{accepted:false,open:3},webgl:true,exported:false});
assert.match(draft.shots.message,/2 镜/);
assert.match(draft.review.message,/3 项/);
assert.equal(draft.preview.state,'unknown','有 WebGL 不是已审画面');
assert.equal(draft.export.state,'next');
const done=check({script:true,plan:true,shots:2,review:{accepted:true,open:0},webgl:true,exported:true});
assert.equal(done.review.state,'ok');
assert.match(done.export.message,/达芬奇导入仍需确认/);
assert.equal(done.preview.state,'unknown');
console.log('验收清单：区分缺产物、待复核、浏览器限制与已导出，未声称达芬奇已导入。');
