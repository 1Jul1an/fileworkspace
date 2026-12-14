/** GIF container inspection and validated edit/optimization plans. All times are GIF centiseconds. */
export const GIF_MAX_BYTES = 64 * 1024 * 1024;
export const GIF_MAX_FRAMES = 1500;
export type GifFrame = { index: number; delay: number; x: number; y: number; width: number; height: number; disposal: number; transparent: boolean };
export type GifInfo = { width: number; height: number; frames: GifFrame[]; loop: number | null; duration: number; bytes: number };
export function inspectGif(bytes: Uint8Array): GifInfo {
  if (bytes.length > GIF_MAX_BYTES) throw Error('GIF exceeds the 64 MiB input limit.');
  let p = 0;
  const need = (n: number) => { if (p+n > bytes.length) throw Error('Truncated GIF.'); };
  const byte = () => { need(1); return bytes[p++]; };
  const word = () => byte() + 256*byte();
  const skip = (n: number) => { need(n); p+=n; };
  const ascii = (n: number) => { need(n); const v=String.fromCharCode(...bytes.subarray(p,p+n)); p+=n; return v; };
  const blocks = () => { for(let n=byte();n;n=byte()) skip(n); };
  if (!['GIF87a','GIF89a'].includes(ascii(6))) throw Error('Not a valid GIF file.');
  const width=word(), height=word(), flags=byte(); skip(2);
  if (!width || !height || width*height>16_000_000) throw Error('GIF dimensions exceed the 16 megapixel safety limit.');
  if(flags&128) skip(3*(2**((flags&7)+1)));
  const frames:GifFrame[]=[]; let loop:number|null=null, delay=0, disposal=0, transparent=false, ended=false;
  while(p<bytes.length){
    const kind=byte();
    if(kind===0x3b){ended=true;break;}
    if(kind===0x21){
      const label=byte();
      if(label===0xf9){if(byte()!==4)throw Error('Invalid graphic control extension.');const f=byte();disposal=(f>>2)&7;transparent=!!(f&1);delay=word();skip(1);if(byte()!==0)throw Error('Invalid graphic control terminator.');}
      else if(label===0xff){const name=ascii(byte());for(let n=byte();n;n=byte()){if((name==='NETSCAPE2.0'||name==='ANIMEXTS1.0')&&n===3&&bytes[p]===1){skip(1);loop=word();}else skip(n);}}
      else {blocks();if(label===0x01){delay=0;disposal=0;transparent=false;}}
    }else if(kind===0x2c){
      const x=word(),y=word(),w=word(),h=word(),f=byte();
      if(!w||!h||w*h>16_000_000||x+w>65535||y+h>65535)throw Error('Invalid GIF frame dimensions.');
      if(f&128)skip(3*2**((f&7)+1));const lzw=byte();if(lzw<2||lzw>8)throw Error('Invalid GIF LZW code size.');blocks();
      frames.push({index:frames.length,delay,x,y,width:w,height:h,disposal,transparent});
      if(frames.length>GIF_MAX_FRAMES||frames.length*width*height>180_000_000)throw Error('Animation exceeds the frame or decoded-pixel safety limit.');
      delay=0;disposal=0;transparent=false;
    }else throw Error('Invalid GIF block.');
  }
  if(!ended||!frames.length)throw Error('Incomplete GIF or no image frames.');
  return {width,height,frames,loop,duration:frames.reduce((n,f)=>n+f.delay,0),bytes:bytes.length};
}
export type FrameEdit={index:number;delay:number};
export type Crop={x:number;y:number;width:number;height:number};
export type GifSettings={crop:Crop|null;scale:number;resizeWidth:number;resizeHeight:number;rotation:0|90|180|270;flipH:boolean;flipV:boolean;speed:number;loop:string;optimization:0|1|2|3;lossy:number;colors:number;dither:boolean;strip:boolean;targetKB:number;targetResize:boolean};
export const defaults:GifSettings={crop:null,scale:100,resizeWidth:0,resizeHeight:0,rotation:0,flipH:false,flipV:false,speed:100,loop:'original',optimization:2,lossy:0,colors:0,dither:false,strip:false,targetKB:0,targetResize:false};
export const originalFrames=(info:GifInfo):FrameEdit[]=>info.frames.map(({index,delay})=>({index,delay}));
function int(n:number,min:number,max:number,name:string){if(!Number.isInteger(n)||n<min||n>max)throw Error(`${name}: enter ${min}–${max}.`);return n;}
export function thinFrames(frames:FrameEdit[],every:number,keepDuration:boolean){int(every,2,100,'Frame interval');const result:FrameEdit[]=[];for(let i=0;i<frames.length;i++){const f=frames[i];if(i%every===0)result.push({...f});else if(keepDuration){const last=result[result.length-1];if(last.delay+f.delay>65535)throw Error('Combined frame delay exceeds the GIF limit.');last.delay+=f.delay;}}return result;}
export function removeFrame(frames:FrameEdit[],position:number,keepDuration:boolean){if(frames.length<=1)return frames;int(position,0,frames.length-1,'Frame');const result=frames.map(f=>({...f}));const [removed]=result.splice(position,1);if(keepDuration){const f=result[Math.max(0,position-1)];if(f.delay+removed.delay>65535)throw Error('Combined frame delay exceeds the GIF limit.');f.delay+=removed.delay;}return result;}
export function trimTime(frames:FrameEdit[],startMs:number,endMs:number){if(!Number.isFinite(startMs)||!Number.isFinite(endMs)||startMs<0||endMs<=startMs)throw Error('Invalid time range.');let time=0;const out:FrameEdit[]=[];for(const f of frames){const end=time+f.delay*10;const overlap=Math.min(end,endMs)-Math.max(time,startMs);if(overlap>0)out.push({...f,delay:Math.max(1,Math.round(overlap/10))});time=end;}if(!out.length)throw Error('Time range does not contain any frames.');return out;}
export function moveFrame(frames:FrameEdit[],from:number,to:number){const result=[...frames];if(from<0||to<0||from>=result.length||to>=result.length)return result;[result[from],result[to]]=[result[to],result[from]];return result;}
export function outputDimensions(info:GifInfo,s:GifSettings){
  const swap=s.rotation===90||s.rotation===270;const cw=s.crop?.width??info.width,ch=s.crop?.height??info.height;const w=swap?ch:cw,h=swap?cw:ch;
  if(s.resizeWidth||s.resizeHeight)return {width:Math.max(1,s.resizeWidth||Math.round(w*s.resizeHeight/h)),height:Math.max(1,s.resizeHeight||Math.round(h*s.resizeWidth/w))};
  return {width:Math.max(1,Math.round(w*s.scale/100)),height:Math.max(1,Math.round(h*s.scale/100))};
}
export function validate(info:GifInfo,frames:FrameEdit[],s:GifSettings){
  if(!frames.length||frames.length>GIF_MAX_FRAMES||frames.length*info.width*info.height>180_000_000)throw Error('Invalid frame count or decoded-pixel limit exceeded.');
  for(const f of frames){int(f.index,0,info.frames.length-1,'Source frame');int(f.delay,0,65535,'Delay');}
  int(s.scale,5,200,'Scale');int(s.resizeWidth,0,4096,'Resize width');int(s.resizeHeight,0,4096,'Resize height');int(s.speed,10,400,'Speed');int(s.optimization,0,3,'Optimization');int(s.lossy,0,200,'Lossy');if(s.colors!==0)int(s.colors,2,256,'Colors');int(s.targetKB,0,65536,'Target size');
  if(![0,90,180,270].includes(s.rotation))throw Error('Invalid rotation.');if(s.loop!=='original'&&s.loop!=='once'){if(!/^\d+$/.test(s.loop))throw Error('Invalid loop count.');int(Number(s.loop),0,65535,'Loop count');}
  if(s.crop){const c=s.crop;int(c.x,0,info.width-1,'Crop X');int(c.y,0,info.height-1,'Crop Y');int(c.width,1,info.width-c.x,'Crop width');int(c.height,1,info.height-c.y,'Crop height');}
  const {width:w,height:h}=outputDimensions(info,s);if(w>65535||h>65535||w*h*frames.length>180_000_000||w*h>16_000_000)throw Error('Output exceeds decoded-pixel safety limit.');
}
export function frameChanges(info:GifInfo,frames:FrameEdit[],s:GifSettings){return frames.length!==info.frames.length||frames.some((f,i)=>f.index!==i||f.delay!==info.frames[i].delay)||s.speed!==100;}
export function hasEdits(info:GifInfo,frames:FrameEdit[],s:GifSettings){return frameChanges(info,frames,s)||!!s.crop||s.scale!==100||!!s.resizeWidth||!!s.resizeHeight||s.rotation!==0||s.flipH||s.flipV||s.loop!=='original'||s.strip;}
export function editArgs(info:GifInfo,frames:FrameEdit[],s:GifSettings){
  validate(info,frames,s);const changed=frameChanges(info,frames,s),args:string[]=[];
  if(changed||s.crop||s.rotation||s.flipH||s.flipV)args.push('-U');
  if(s.crop)args.push('--crop',`${s.crop.x},${s.crop.y}+${s.crop.width}x${s.crop.height}`,'--no-logical-screen');
  if(s.rotation)args.push(`--rotate-${s.rotation}`);if(s.flipH)args.push('--flip-horizontal');if(s.flipV)args.push('--flip-vertical');
  if(s.scale!==100||s.resizeWidth||s.resizeHeight){const d=outputDimensions(info,s);args.push('--resize',`${d.width}x${d.height}`,'--resize-method','mix');}
  if(s.strip)args.push('--no-comments','--no-names','--no-extensions','--no-app-extensions');
  const loop=s.loop==='original'?info.loop:s.loop==='once'?null:Number(s.loop);
  args.push(loop===null?'--no-loopcount':`--loopcount=${loop}`,'input.gif');
  if(changed)for(const f of frames){const d=s.speed===100?f.delay:Math.min(65535,Math.max(f.delay?1:0,Math.round(f.delay*100/s.speed)));args.push(`--delay=${d}`,`#${f.index}`);}
  return args;
}
export type Compression={optimization:number;lossy:number;colors:number;dither:boolean;scale:number};
export function compressionArgs(c:Compression){const args:string[]=[];if(c.optimization)args.push(`-O${c.optimization}`);if(c.lossy)args.push(`--lossy=${c.lossy}`);if(c.colors)args.push(`--colors=${c.colors}`,c.dither?'--dither':'--no-dither');if(c.scale!==100)args.push('--scale',String(c.scale/100),'--resize-method','mix');return [...args,'input.gif'];}
export function candidates(s:GifSettings):Compression[]{
  const first:Compression={optimization:s.optimization,lossy:s.lossy,colors:s.colors,dither:s.dither,scale:100};if(!s.targetKB)return [first];
  const result=[first];for(const [lossy,colors,scale] of [[0,0,100],[30,128,100],[60,96,100],[100,64,100],[150,32,100],[200,16,100],...(s.targetResize?[[80,64,80],[120,48,60],[160,32,40],[200,16,25]]:[])]){
    const c={optimization:Math.max(2,s.optimization),lossy:Math.max(lossy,s.lossy),colors:colors?Math.min(s.colors||256,colors):s.colors,dither:s.dither,scale};if(!result.some(r=>JSON.stringify(r)===JSON.stringify(c)))result.push(c);
  }return result;
}
export const effectiveDuration=(frames:FrameEdit[],speed:number)=>frames.reduce((n,f)=>n+(speed===100?f.delay:Math.min(65535,Math.max(f.delay?1:0,Math.round(f.delay*100/speed)))),0)*10;
