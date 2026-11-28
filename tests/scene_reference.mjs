import assert from 'node:assert/strict';
import {createSceneReferences,sceneReferenceSummary} from '../程序/scene-reference.js';
let opened=0,disposed=0,renders=0;
const decisions=[];let time=0,fail=false;
const collect=createSceneReferences({
 clock:()=>time,
 renderer(){
  opened++;time+=30;
  return {async image(project,shot){
   renders++;
   time+=50;
   await Promise.resolve();
   const set=project.sets.find(s=>s.id===shot.scene);
   decisions.push([shot.scene,set.assets[0]?.data,shot.cameras]);
   if(fail)throw new Error('截图失败');
   return 'data:image/jpeg;base64,fixture'+shot.scene;
  },dispose(){disposed++;time+=5;}};
 }
});
const p={sets:[
 {id:'a',name:'站台',assets:[{name:'灯图',data:'原图',x:2,y:4,type:'image'}],blocks:[]},
 {id:'b',name:'值班室',assets:[],blocks:[{id:'b1',x:0}]},
 {id:'c',name:'空棚',assets:[],blocks:[]}
],shots:[{id:'s1',scene:'a',cameras:[1],dialogue:[]}],roles:[],propSizes:[]};
const actual=p.shots[0];
const cold=await collect(p,actual,{webgl:true});
assert.deepEqual([cold.images,cold.scenes,cold.ms,opened,renders],[2,2,135,1,2]);
assert.equal(disposed,1);
assert(!cold.refs[0].assets[0].data,'原始资产字节不能单独交给模型');
p.shots[0].dialogue=[{text:'修改对白不触发重新截图'}];
const warm=await collect(p,actual,{webgl:true});
assert.deepEqual([warm.reused,warm.ms,opened,renders],[true,0,1,2]);
assert.equal(warm.refs[1].image,cold.refs[1].image);
assert.match(sceneReferenceSummary(warm),/复用 2 场已有参考图/);
assert((await collect(p,actual,{webgl:false})).refs.every(v=>!v.image));
assert.equal(renders,2,'禁用 WebGL 时没有截图');
p.sets[0].assets[0].data='同名换图';
const [replacement,parallel]=await Promise.all([collect(p,actual,{webgl:true}),collect(p,actual,{webgl:true})]);
assert.equal(renders,4,'换资源内容应失效；相同在途请求只渲染一批');
assert.equal(opened,2);
assert(replacement.reused!==parallel.reused);
assert.equal(decisions.at(-2)[1],'同名换图');
await collect(p,actual,{webgl:true,engine:'r181'});
assert.equal(renders,6,'渲染实现变更应使已有图失效');
const other={...actual,cameras:[9]};
await collect(p,other,{webgl:true,engine:'r181'});
assert.equal(renders,8,'无本场镜头时，改变所借机位应失效');
assert.deepEqual(decisions.at(-1)[2],[9]);
p.sets[1].blocks[0].x=5;
fail=true;
await assert.rejects(collect(p,other,{webgl:true,engine:'r181'}),/截图失败/);
assert.equal(opened,disposed,'失败仍释放一次性渲染器');
fail=false;
assert.equal((await collect(p,other,{webgl:true,engine:'r181'})).images,2,'失败后允许重试，不复用半成品');
console.log('交替测试：旧流程每次 2 个上下文/2 张图；本轮冷启动 1 个/2 张，暖启动 0 个/0 张。计时为可控夹具，不代表 GPU 或供应商速度。');
