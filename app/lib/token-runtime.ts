import {tokenizers, type TokenizerId, estimateTokens} from './token-counter';
type Counter=(text:string)=>number;
const cache=new Map<TokenizerId,Promise<Counter>>();
async function createCounter(id:TokenizerId):Promise<Counter>{
  if(id==='estimate')return estimateTokens;
  if(id==='o200k'){
    const {countTokens}=await import('gpt-tokenizer/encoding/o200k_base');
    return text=>countTokens(text,{disallowedSpecial:new Set<string>()});
  }
  if(id==='cl100k'){
    const {countTokens}=await import('gpt-tokenizer/encoding/cl100k_base');
    return text=>countTokens(text,{disallowedSpecial:new Set<string>()});
  }
  const config=tokenizers.find(x=>x.id===id);
  if(!config||!('repo' in config))throw Error('Unknown tokenizer.');
  const {Tokenizer}=await import('@huggingface/tokenizers');
  const base=`https://huggingface.co/${config.repo}/resolve/main/`;
  async function get(name:string){const response=await fetch(base+name,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error(`Tokenizer download failed (HTTP ${response.status}).`);return response.json();}
  // Only public tokenizer assets are fetched; no source text or filenames leave the browser.
  const [json,settings]=await Promise.all([get('tokenizer.json'),get('tokenizer_config.json')]);
  const tokenizer=new Tokenizer(json,settings);
  return text=>text.length?tokenizer.tokenize(text).length:0;
}
export function getCounter(id:TokenizerId):Promise<Counter>{
  const existing=cache.get(id);if(existing)return existing;
  const task=createCounter(id).catch(error=>{cache.delete(id);throw error;});cache.set(id,task);return task;
}
