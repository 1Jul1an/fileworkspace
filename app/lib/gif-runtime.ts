import {inspectGif,editArgs,hasEdits,candidates,outputDimensions,compressionArgs,GIF_MAX_BYTES,type GifInfo,type FrameEdit,type GifSettings,type Compression} from './gif-studio';
const blob=(data:Uint8Array)=>new Blob([new Uint8Array(data)],{type:'image/gif'});
export async function gifInfo(file:Blob){if(file.size>GIF_MAX_BYTES)throw Error('GIF exceeds the 64 MiB input limit.');return inspectGif(new Uint8Array(await file.arrayBuffer()));}
async function wasm(input:Blob,commands:string[]){
  const {default:engine}=await import('gifsicle-wasm-browser');
  const files=await engine.run({input:[{file:input,name:'input.gif'}],command:commands,isStrict:false});
  if(!Array.isArray(files)||!files.length)throw Error('Gifsicle returned no output. The animation may be unsupported or too large.');
  return files;
}
async function runOne(input:Blob,args:string[]){const result=await wasm(input,[[...args,'-o','/out/result.gif'].join(' ')]);const out=result.find(f=>f.name.endsWith('result.gif'))??result[0];await gifInfo(out);return out;}
export async function processGif(input:Blob,info:GifInfo,frames:FrameEdit[],settings:GifSettings,onProgress:(s:string)=>void,isCancelled:()=>boolean){
  const check=()=>{if(isCancelled())throw Error('Processing cancelled.');};check();const args=editArgs(info,frames,settings);
  let base=input;if(hasEdits(info,frames,settings)){onProgress('Applying frame and geometry edits…');base=await runOne(input,args);check();const actual=await gifInfo(base);const expected=outputDimensions(info,settings);if(actual.width!==expected.width||actual.height!==expected.height)throw Error(`Edited GIF dimensions ${actual.width} × ${actual.height} differ from requested ${expected.width} × ${expected.height}.`);if(actual.frames.length!==frames.length)throw Error('Edited GIF frame count does not match the requested sequence.');}
  const attempts=candidates(settings);let best:Blob|undefined;let bestSettings:Compression|undefined;const target=settings.targetKB*1024;let failedAttempts=0;
  // In lossless-only runs the unoptimized baseline is a valid fallback; do not silently undo explicit lossy settings.
  if(!settings.lossy&&!settings.colors){best=base;bestSettings={optimization:0,lossy:0,colors:0,dither:false,scale:100};}
  for(let i=0;i<attempts.length;i++){check();const c=attempts[i];onProgress(`Compression ${i+1}/${attempts.length} · loss ${c.lossy} · ${c.colors||'original'} colors · ${c.scale}%`);let out:Blob;try{out=await runOne(base,compressionArgs(c));}catch(e){if(!target||!best)throw e;failedAttempts++;continue;}check();if(!best||out.size<best.size){best=out;bestSettings=c;}if(target&&best.size<=target)break;}
  if(!best||!bestSettings)throw Error('No GIF produced.');return {file:best,info:await gifInfo(best),compression:bestSettings,failedAttempts,targetMet:!target||best.size<=target};
}
export async function frameFiles(input:Blob,indices:number[]){
  if(!indices.length||indices.some(i=>!Number.isInteger(i)||i<0||i>1499))throw Error('Invalid frame selection.');
  // One coalescing pass, then independent selection commands. Names are generated, never user-controlled.
  const commands=['-U input.gif -o /tem/coalesced.gif',...indices.map(i=>`/tem/coalesced.gif #${i} -o /out/frame-${String(i).padStart(4,'0')}.gif`)];
  const result=await wasm(input,commands);const map=new Map<number,Blob>();for(const f of result){const match=f.name.match(/frame-(\d+)\.gif$/);if(match){const meta=await gifInfo(f);if(meta.frames.length!==1)throw Error("Expected a single extracted frame.");map.set(Number(match[1]),f);}}
  if(indices.some(i=>!map.has(i)))throw Error('Not all requested frames could be extracted.');return map;
}
export async function gifFramePng(file:Blob){const img=await createImageBitmap(file);const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;try{const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable.');ctx.drawImage(img,0,0);return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG encoding failed.')),'image/png'));}finally{img.close();canvas.width=canvas.height=0;}}
export async function makeGif(files:File[],delay:number,width:number,onProgress:(s:string)=>void){
  if(!files.length||files.length>300||!Number.isInteger(delay)||delay<20||delay>655350||!Number.isInteger(width)||width<16||width>1600)throw Error('Choose 1–300 still images, a valid delay and width (16–1600).');
  const {GIFEncoder,quantize,applyPalette}=await import('gifenc');const encoder=GIFEncoder();let w=0,h=0;const canvas=document.createElement('canvas');
  try{for(let i=0;i<files.length;i++){const f=files[i];if(!/\.(png|jpe?g|webp|bmp)$/i.test(f.name)||f.size>GIF_MAX_BYTES)throw Error('Only PNG, JPEG, WebP and BMP still images up to 64 MiB are supported.');onProgress(`Encoding image ${i+1}/${files.length}`);const image=await createImageBitmap(f);try{if(i===0){w=Math.min(width,image.width);h=Math.max(1,Math.round(image.height*w/image.width));if(w*h*files.length>180_000_000||w*h>16_000_000)throw Error('Image sequence exceeds decoded-pixel limit.');canvas.width=w;canvas.height=h;}const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Canvas unavailable.');ctx.clearRect(0,0,w,h);const factor=Math.min(w/image.width,h/image.height);ctx.drawImage(image,(w-image.width*factor)/2,(h-image.height*factor)/2,image.width*factor,image.height*factor);const data=ctx.getImageData(0,0,w,h).data;const colors=quantize(data,255,{format:'rgb565'});const palette=[[0,0,0],...colors];const index=applyPalette(data,colors,'rgb565');for(let j=0;j<index.length;j++)index[j]=data[j*4+3]<128?0:index[j]+1;const ti=0;encoder.writeFrame(index,w,h,{palette,delay,repeat:0,transparent:true,transparentIndex:ti,dispose:2});}finally{image.close();}await new Promise<void>(r=>setTimeout(r,0));}encoder.finish();const out=blob(encoder.bytes());await gifInfo(out);return out;}finally{canvas.width=canvas.height=0;}
}
