// 用 24 帧/秒的十镜工程验证每一种剪辑只改变预期的对白位置。
import assert from 'node:assert/strict';
import {dialogueEvents,dialogueWindow,moveDialogue,setDialoguePinned} from '../程序/audio-timeline.js';
const shots=Array.from({length:10},(_,i)=>({id:'S'+(i+1),frames:24,dialogue:[
 {text:'台词'+(i+1),frame:2,clip:'样本',samples:24000,speaker:'甲'},
]}));
const project={shots};
const event=id=>dialogueEvents(project).find(e=>e.shot.id===id);
const initial=()=>Object.fromEntries(dialogueEvents(project).map(e=>[e.line.text,e.start]));
const fourth=event('S4');
moveDialogue(fourth,4*24-24-5);
fourth.line.track='第二轨';
assert.equal(fourth.line.frame,-5);
const pinned=event('S8');
setDialoguePinned(pinned,true);moveDialogue(pinned,pinned.start+4);
const original=initial();
shots.splice(3,0,{id:'S3A',frames:48,dialogue:[]});
for(let i=4;i<=10;i++)
 assert.equal(event('S'+i).start,original['台词'+i]+(i===8?0:48));
shots.splice(3,1);
assert.deepEqual(initial(),original);
shots.splice(2,1);
for(let i=4;i<=10;i++)assert.equal(event('S'+i).start,original['台词'+i]-(i===8?0:24));
shots[0].frames+=11;
assert.equal(event('S4').start,original['台词4']-24+11);
assert.equal(event('S8').start,original['台词8']);
setDialoguePinned(event('S8'),false);
assert.equal(event('S8').start,original['台词8']);
shots[0].frames-=2;
assert.equal(event('S8').start,original['台词8']-2);
// 镜头前置到时间线第一格，句首溢出片头，单镜导出应从第 5 个源帧开始读，未破坏录音。
const window=dialogueWindow({shots:[fourth.shot]},0,24);
assert.equal(window[0].frame,0);
assert.equal(window[0].trimHead,5);
console.log('通过：十镜插删、改变时长、提前开口、换轨、锁定/解锁与单镜导出。');
