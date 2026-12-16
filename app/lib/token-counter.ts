// Count plain document content, not chat templates or API request overhead.
export const tokenizers = [
  { id: 'o200k', label: 'OpenAI · o200k_base', detail: 'GPT-5 / GPT-4o / GPT-4.1', kind: 'exact' },
  { id: 'cl100k', label: 'OpenAI · cl100k_base', detail: 'GPT-4 / GPT-3.5 / Embedding 3', kind: 'exact' },
  { id: 'llama', label: 'Llama 3.1', detail: '8B Instruct · tokenizer files', kind: 'model', repo: 'NousResearch/Meta-Llama-3.1-8B-Instruct' },
  { id: 'qwen', label: 'Qwen 3', detail: '0.6B · tokenizer files', kind: 'model', repo: 'Qwen/Qwen3-0.6B' },
  { id: 'mistral', label: 'Mistral 7B', detail: 'Instruct v0.3 · tokenizer files', kind: 'model', repo: 'mistralai/Mistral-7B-Instruct-v0.3' },
  { id: 'estimate', label: 'Generic estimate', detail: 'Claude / Gemini: rough proxy only', kind: 'estimate' },
] as const;
export type TokenizerId = typeof tokenizers[number]['id'];
export const MAX_FILES = 200;
export const MAX_FILE_BYTES = 32 * 1024 * 1024;
export const MAX_BATCH_BYTES = 128 * 1024 * 1024;
export const textExtensions = ['txt','md','markdown','json','jsonl','csv','tsv','yaml','yml','html','htm','xml','log'] as const;
export const documentExtensions = ['pdf','docx','odt','epub','mobi','azw','azw3','xlsx'] as const;
export const tokenAccept = [...textExtensions,...documentExtensions,'zip'].map(x=>'.'+x).join(',');
export function ext(name:string){return name.split('.').pop()?.toLowerCase() || '';}
export function supported(name:string){return [...textExtensions,...documentExtensions].some(x=>x===ext(name));}
// Avoid materializing an array of individual characters for large documents.
export function countCodePoints(text:string){
  let count=0;
  for(let i=0;i<text.length;i++,count++){
    const high=text.charCodeAt(i);
    if(high>=0xd800&&high<=0xdbff&&i+1<text.length){
      const low=text.charCodeAt(i+1);
      if(low>=0xdc00&&low<=0xdfff)i++;
    }
  }
  return count;
}
export function estimateTokens(text:string){return Math.ceil(countCodePoints(text)/4);}
export type CountCell = {count:number;error?:never} | {count?:never;error:string};
export type TokenRow = {name:string; characters:number; warnings:string[]; error?:string; counts:Partial<Record<TokenizerId,CountCell>>};
export function sumTokens(rows:TokenRow[],id:TokenizerId){let total=0, counted=0;for(const row of rows){const n=row.counts[id]?.count;if(typeof n==='number'){total+=n;counted++;}}return {total,counted,complete:counted===rows.length&&rows.length>0};}
// ZIP preflight prevents expanding unbounded entries, including unsupported ones.
// This intentionally rejects ZIP64 and split archives in this small-file tool.
export function inspectZip(bytes:Uint8Array,maxEntries=MAX_FILES,maxTotal=MAX_BATCH_BYTES,maxEntry=MAX_FILE_BYTES){
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--){if(d.getUint32(i,true)===0x06054b50&&i+22+d.getUint16(i+20,true)===bytes.length){end=i;break;}}
  if(end<0)throw Error('Invalid ZIP end record.');
  const count=d.getUint16(end+10,true),size=d.getUint32(end+12,true),offset=d.getUint32(end+16,true);
  if(d.getUint16(end+4,true)||d.getUint16(end+6,true)||d.getUint16(end+8,true)!==count||count===65535||size===0xffffffff||offset===0xffffffff)throw Error('ZIP64 or split ZIP is not supported.');
  if(count>maxEntries||offset+size>end)throw Error('ZIP directory exceeds limits or is invalid.');
  let pos=offset,total=0;
  for(let i=0;i<count;i++){
    if(pos+46>offset+size||d.getUint32(pos,true)!==0x02014b50)throw Error('Invalid ZIP directory.');
    const expanded=d.getUint32(pos+24,true);total+=expanded;
    if(expanded>maxEntry||total>maxTotal)throw Error('ZIP expands beyond the safety limit.');
    pos+=46+d.getUint16(pos+28,true)+d.getUint16(pos+30,true)+d.getUint16(pos+32,true);
    if(pos>offset+size)throw Error('Invalid ZIP entry.');
  }
  if(pos!==offset+size)throw Error('Unexpected ZIP directory data.');
  return {count,total};
}
