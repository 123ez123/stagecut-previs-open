import assert from 'node:assert/strict';
import {canApplyThumbnail,timelineIndex} from '../程序/timeline-index.js';
const list=Array.from({length:1000},(_,i)=>({frames:6+(i*31)%80}));
const idx=timelineIndex(list);
let cursor=0;
for(let i=0;i<list.length;i++){
 const current=list[i];
 for(let q=0;q<current.frames;q++)
  assert.deepEqual(idx.at(cursor+q),{index:i,frame:q,global:cursor+q});
 cursor+=current.frames;
}
assert.equal(idx.total,cursor);
assert.equal(idx.at(NaN).index,0);
assert.equal(idx.at(-99).global,0);
assert.equal(idx.at(idx.total).global,idx.total-1);
const actual={requested:2,current:2,wanted:'same',key:'same',attached:true,sameShot:true,playing:false,busy:false};
assert(canApplyThumbnail(actual));
for(const change of [{current:3},{key:'updated'},{attached:false},{sameShot:false},{playing:true},{busy:true}])
 assert(!canApplyThumbnail({...actual,...change}),'不把旧取样填进当前镜头');
console.log('比对 1000 镜的全部 '+cursor+' 帧含跨镜边界；通过缩略图竞态检查。');
