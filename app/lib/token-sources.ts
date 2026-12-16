import JSZip from 'jszip';
import {ext, supported, MAX_FILE_BYTES, MAX_FILES, MAX_BATCH_BYTES, inspectZip} from './token-counter';

export type TokenSource={name:string;file?:File;error?:string};
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
// JSZip exposes internalStream at runtime, but older bundled declarations omit it.
type ByteStream={on(event:'data',cb:(chunk:Uint8Array)=>void):ByteStream;on(event:'error',cb:(error:Error)=>void):ByteStream;on(event:'end',cb:()=>void):ByteStream;pause():unknown;resume():unknown};
export function readZipEntry(entry:{name:string}, consume:(length:number)=>void):Promise<File>{
  const stream=(entry as unknown as {internalStream(type:'uint8array'):ByteStream}).internalStream('uint8array');
  return new Promise((resolve,reject)=>{
    const chunks:ArrayBuffer[]=[];let size=0,settled=false;
    function fail(error:unknown){if(settled)return;settled=true;stream.pause();chunks.length=0;reject(error);}
    stream.on('data',chunk=>{
      if(settled)return;
      try{
        // Charge actual inflated bytes, even on failure. Never accumulate an oversized entry.
        consume(chunk.byteLength);size+=chunk.byteLength;
        if(size>MAX_FILE_BYTES)throw Error('Expanded file exceeds 32 MiB.');
        const copy=new Uint8Array(chunk);chunks.push(copy.buffer);
      }catch(e){fail(e);}
    }).on('error',fail).on('end',()=>{
      if(settled)return;
      try{const file=new File(chunks,entry.name.split('/').pop()||'file');settled=true;chunks.length=0;resolve(file);}catch(e){fail(e);}
    });
    stream.resume();
  });
}
// Async generator: only the current archive and one inflated entry are live.
// A consumer must await processing of each source before requesting the next one.
export async function* iterateTokenFiles(files:File[]):AsyncGenerator<TokenSource>{
  if(files.length>MAX_FILES)throw Error(`At most ${MAX_FILES} entries per batch.`);
  if(files.reduce((sum,file)=>sum+file.size,0)>MAX_BATCH_BYTES)throw Error('Input batch exceeds 128 MiB.');
  let entries=0,total=0;
  function slot(){if(++entries>MAX_FILES)throw Error(`At most ${MAX_FILES} entries per batch.`);}
  function consume(length:number){total+=length;if(total>MAX_BATCH_BYTES)throw Error('Expanded batch exceeds 128 MiB.');}
  for(const file of files){
    if(file.size>MAX_FILE_BYTES){slot();yield {name:file.name,error:'File exceeds 32 MiB.'};continue;}
    if(ext(file.name)!=='zip'){
      slot();
      if(!supported(file.name)){yield {name:file.name,error:'Unsupported format.'};continue;}
      consume(file.size);yield {name:file.name,file};continue;
    }
    let zip:JSZip;
    try{
      const bytes=new Uint8Array(await file.arrayBuffer());
      inspectZip(bytes,MAX_FILES,MAX_BATCH_BYTES-total);
      zip=await JSZip.loadAsync(bytes);
    }catch(e){slot();yield {name:file.name,error:message(e)};continue;}
    let any=false;
    for(const entry of Object.values(zip.files)){
      if(entry.dir)continue;
      any=true;slot();const name=`${file.name} / ${entry.name}`;
      if(!supported(entry.name)){yield {name,error:'Unsupported entry (nested ZIPs are not expanded).'};continue;}
      let source:TokenSource;
      try{source={name,file:await readZipEntry(entry,consume)};}
      catch(e){source={name,error:message(e)};}
      yield source;
      if(total>MAX_BATCH_BYTES)throw Error('Expanded batch exceeds 128 MiB.');
    }
    if(!any){slot();yield {name:file.name,error:'Empty ZIP archive.'};}
  }
}
