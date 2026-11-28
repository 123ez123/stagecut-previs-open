// WebGL 默认帧缓冲仍保留工作台的颜色与曝光。通过像素缓冲和 fence
// 等显卡把缩略图送回来，让主线程先处理滚轮、拖动和播放头。
export async function thumbnailImage(renderer,isCurrent){
 const gl=renderer.getContext(),{width,height}=renderer.domElement;
 const buffer=gl.createBuffer();
 if(!buffer)return null;
 let fence;
 try{
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER,buffer);
  gl.bufferData(gl.PIXEL_PACK_BUFFER,width*height*4,gl.STREAM_READ);
  gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,0);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);
  fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  if(!fence)return null;
  gl.flush();
  while(isCurrent()){
   const state=gl.clientWaitSync(fence,0,0);
   if(state===gl.WAIT_FAILED)return null;
   if(state!==gl.TIMEOUT_EXPIRED)break;
   await new Promise(resolve=>setTimeout(resolve,12));
  }
  if(!isCurrent())return null;
  const rowSize=width*4,raw=new Uint8Array(rowSize*height);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER,buffer);
  gl.getBufferSubData(gl.PIXEL_PACK_BUFFER,0,raw);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const context=canvas.getContext('2d'),pixels=context.createImageData(width,height);
  // WebGL 的原点在左下。按行翻转回浏览器图片的坐标。
  for(let y=0;y<height;y++)pixels.data.set(raw.subarray(y*rowSize,(y+1)*rowSize),(height-y-1)*rowSize);
  context.putImageData(pixels,0,0);
  return canvas.toDataURL('image/jpeg',.72);
 }finally{
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);
  if(fence)gl.deleteSync(fence);
  gl.deleteBuffer(buffer);
 }
}
