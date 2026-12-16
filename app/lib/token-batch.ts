import {decodeText} from './merge-text';
import {countCodePoints, ext, textExtensions, tokenizers, type TokenizerId, type TokenRow} from './token-counter';
import {iterateTokenFiles,type TokenSource} from './token-sources';

export type TokenInput={mode:'files';files:File[]}|{mode:'text';text:string};
export type TokenJob={input:TokenInput;selected:TokenizerId[]};
export type ExtractedText={text:string;warnings:string[]};
export type WorkerRequest={type:'start';job:TokenJob}|{type:'extracted';id:number;data:ExtractedText}|{type:'extract-error';id:number;error:string};
export type WorkerResponse={type:'progress';message:string}|{type:'row';row:TokenRow}|{type:'extract';id:number;file:File}|{type:'done'}|{type:'fatal';error:string};
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
type Dependencies={counter:(id:TokenizerId)=>Promise<(text:string)=>number>;extract:(file:File)=>Promise<ExtractedText>;progress:(message:string)=>void;row:(row:TokenRow)=>void};

async function* pastedTextSource():AsyncGenerator<TokenSource>{yield {name:'Pasted text'};}
export async function runTokenBatch(job:TokenJob,dep:Dependencies){
  if(!job.selected.length)throw Error('Select at least one tokenizer.');
  const selected=[...new Set(job.selected)];
  if(selected.some(id=>!tokenizers.some(t=>t.id===id)))throw Error('Unknown tokenizer.');
  const failures=new Map<TokenizerId,string>();
  const sources=job.input.mode==='files'?iterateTokenFiles(job.input.files):pastedTextSource();
  let index=0;
  for await(const source of sources){
    index++;
    const row:TokenRow={name:source.name,characters:0,warnings:[],counts:{}};
    try{
      if(source.error)throw Error(source.error);
      dep.progress(`Extracting ${index} · ${source.name}`);
      let data:ExtractedText;
      if(job.input.mode==='text')data={text:job.input.text,warnings:[]};
      else{
        if(!source.file)throw Error('Missing source file.');
        if(textExtensions.some(x=>x===ext(source.file!.name))){
          const decoded=decodeText(new Uint8Array(await source.file.arrayBuffer()));
          data={text:decoded.text,warnings:decoded.warning?[decoded.warning]:[]};
        }else data=await dep.extract(source.file);
      }
      row.characters=countCodePoints(data.text);row.warnings=data.warnings;
      // Load on demand, count one document/model at a time, never retain token arrays in results.
      for(const id of selected){
        dep.progress(`Counting ${index} · ${source.name} · ${tokenizers.find(t=>t.id===id)?.label}`);
        try{
          if(failures.has(id))throw Error(failures.get(id));
          let counter:(text:string)=>number;
          try{counter=await dep.counter(id);}catch(e){failures.set(id,message(e));throw e;}
          row.counts[id]={count:id==='estimate'?Math.ceil(row.characters/4):counter(data.text)};
        }catch(e){row.counts[id]={error:message(e)};}
      }
      // Do not keep extracted content alive across subsequent files.
      data.text='';
    }catch(e){row.error=message(e);}
    dep.row(row);
  }
  if(!index)throw Error('No files selected.');
}
