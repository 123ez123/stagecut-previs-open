import {span,volume,dialogueEvents} from './audio-timeline.js';
import {acousticTimeline,renderBed,soundRate} from './sound.js';
// 先由用户手势打开音频时钟，再提前排下一段，切镜、掉帧或后台解码不会重启声场。
export class MixPlayer{
 constructor(report){this.report=report;this.nodes=new Set();this.epoch=0;this.decoded=new Map();this.muted=false;}
 stop(){this.epoch++;this.active=false;for(const n of this.nodes){try{n.stop();}catch{}}this.nodes.clear();}
 mute(value){this.muted=value;if(this.gain)this.gain.gain.value=value?0:1;}
 async start(project,frame,last,{lead=.07}={}){
  this.stop();const epoch=this.epoch;
  this.setup();
  await this.ctx.resume();if(epoch!==this.epoch)return false;
  this.desc=acousticTimeline(project);this.first=frame;this.next=frame;this.last=last;
  this.events=dialogueEvents(project).filter(e=>e.line.clip&&!e.line.muted);
  await Promise.all(this.events.filter(e=>e.start<frame+72 && e.end>frame).map(e=>this.decode(e.line.clip)));
  if(epoch!==this.epoch)return false;
  this.voiceKeys=new Set();this.zero=this.ctx.currentTime+lead-frame/24;this.active=true;this.pump();return true;
 }
 setup(){this.ctx??=new AudioContext();if(!this.gain){this.gain=this.ctx.createGain();this.gain.connect(this.ctx.destination);this.meter=this.ctx.createAnalyser();this.meter.fftSize=256;this.gain.connect(this.meter);this.samples=new Float32Array(256);}this.mute(this.muted);}
 async preview(line){
  this.stop();const epoch=this.epoch;this.setup();await this.ctx.resume();const buf=await this.decode(line.clip);if(epoch!==this.epoch)return;
  const {head,frames}=span(line);this.node(buf,this.ctx.currentTime,head/24,frames/24,volume(line));
 }
 decode(clip){this.setup();if(!this.decoded.has(clip)){if(this.decoded.size>28)this.decoded.delete(this.decoded.keys().next().value);
  this.decoded.set(clip,this.ctx.decodeAudioData(Uint8Array.from(atob(clip),c=>c.charCodeAt(0)).buffer).catch(e=>{this.decoded.delete(clip);throw e;}));}return this.decoded.get(clip);}
 node(buffer,when,offset=0,limit=Infinity,gain=1){const now=this.ctx.currentTime,skip=offset+Math.max(0,now-when),length=Math.min(buffer.duration-skip,limit-(skip-offset));if(length<=.001)return;
  const n=this.ctx.createBufferSource();n.buffer=buffer;const bus=this.ctx.createGain();bus.gain.value=gain;n.connect(bus);bus.connect(this.gain);this.nodes.add(n);n.onended=()=>{n.disconnect();bus.disconnect();this.nodes.delete(n);};n.start(Math.max(now,when),skip,length);}
 level(){if(!this.active||!this.meter)return 0;this.meter.getFloatTimeDomainData(this.samples);return Math.sqrt(this.samples.reduce((n,x)=>n+x*x,0)/this.samples.length);}
 frame(){return Math.max(this.first,Math.floor((this.ctx.currentTime-this.zero)*24));}
 pump(){if(!this.active)return;const end=Math.min(this.last,this.frame()+24),epoch=this.epoch;
  while(this.next<end){
   const absolute=this.next,d=this.desc.find(v=>v.start+v.shot.frames>absolute);if(!d)break;
   const local=absolute-d.start,count=Math.min(12,end-absolute,d.shot.frames-local);
   const pcm=renderBed(d,local,count),b=this.ctx.createBuffer(1,pcm.length,soundRate);// 与文件导出使用同样的对白避让，句子响起时将底声压低。
   const duck=new Uint8Array(pcm.length);
   for(const e of this.events){
    const from=Math.max(0,(e.start-absolute)*1000),to=Math.min(pcm.length,(e.end-absolute)*1000);
    if(to>from)duck.fill(1,from,to);
   }
   for(let j=0;j<pcm.length;j++)if(duck[j])pcm[j]*=.68;
   b.copyToChannel(pcm,0);
   this.node(b,this.zero+absolute/24);
   for(const {line,head,key,start:begin,end:finish} of this.events){
    if(!line.clip||line.muted||this.voiceKeys.has(key)||finish<=absolute||begin>=absolute+count)continue;
    this.voiceKeys.add(key);const at=Math.max(this.first,begin);
    this.decode(line.clip).then(buf=>{if(this.active&&epoch===this.epoch)this.node(buf,this.zero+at/24,(head+at-begin)/24,(Math.min(this.last,finish)-at)/24,volume(line));}).catch(()=>this.report('参考对白解码失败，可以在本镜重新生成。'));
   }
   this.next+=count;
  }
 }
}
