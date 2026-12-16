"use client";
import {useEffect,useRef,useState} from 'react';
import {Workbench,Panel,FilePicker,Run,Status,useJob} from '../components/ToolWorkbench';
import {tokenizers,tokenAccept,sumTokens,type TokenizerId,type TokenRow} from '../lib/token-counter';
import {extractTokenText} from '../lib/token-files';
import {runTokenWorker} from '../lib/token-worker-client';
const number=(n:number)=>n.toLocaleString('en-US');
export default function TokenScreen(){
  const [mode,setMode]=useState<'files'|'text'>('files');
  const [files,setFiles]=useState<File[]>([]),[text,setText]=useState('');
  const [selected,setSelected]=useState<TokenizerId[]>(['o200k','cl100k']);
  const [rows,setRows]=useState<TokenRow[]>([]),[columns,setColumns]=useState<TokenizerId[]>([]);
  const [incomplete,setIncomplete]=useState(false),[cancelling,setCancelling]=useState(false);
  const active=useRef<AbortController|null>(null);
  const job=useJob();
  useEffect(()=>()=>{active.current?.abort();},[]);
  function reset(){setRows([]);setColumns([]);setIncomplete(false);}
  function select(ids:TokenizerId[]){setSelected(ids);reset();}
  async function process(){
    if(active.current)return;
    reset();if(!selected.length)throw Error('Select at least one tokenizer.');
    setColumns([...selected]);setIncomplete(true);setCancelling(false);
    const controller=new AbortController();active.current=controller;
    try{
      job.setProgress('Starting local token worker…');
      const worker=new Worker(new URL('../workers/token-counter.worker.ts',import.meta.url),{type:'module'});
      const result=await runTokenWorker(worker,{input:mode==='files'?{mode:'files',files}:{mode:'text',text},selected},controller.signal,{
        progress:job.setProgress,
        row:row=>setRows(previous=>[...previous,row]),
        extract:(file,signal)=>extractTokenText(file,signal,(page,total)=>job.setProgress(`Extracting ${file.name} · page ${page}/${total}`)),
      });
      setIncomplete(result!=='done');
      job.setProgress(result==='done'?'Analysis complete.':'Cancelled. Completed documents are retained.');
    }finally{active.current=null;setCancelling(false);}
  }
  function cancel(){if(active.current){setCancelling(true);active.current.abort();}}
  const controls=<><Panel title="Input mode"><div className="token-segment" role="group" aria-label="Input mode"><button type="button" className="secondary-button" aria-pressed={mode==='files'} disabled={job.busy} onClick={()=>{setMode('files');reset();}}>Files</button><button type="button" className="secondary-button" aria-pressed={mode==='text'} disabled={job.busy} onClick={()=>{setMode('text');reset();}}>Paste text</button></div></Panel>{mode==='files'?<FilePicker files={files} setFiles={f=>{setFiles(f);reset();}} accept={tokenAccept} disabled={job.busy} title="Documents"/>:<Panel title="Text input"><label className="token-sr-only" htmlFor="token-text">Text to count</label><textarea id="token-text" className="token-input" placeholder="Paste your text here…" value={text} disabled={job.busy} onChange={e=>{setText(e.target.value);reset();}}/><div className="token-select-actions"><p className="wb-muted">{number(text.length)} UTF-16 units</p><button type="button" className="secondary-button" disabled={job.busy||!text.length} onClick={()=>{setText('');reset();}}>Clear text</button></div></Panel>}<Panel title="Tokenizers"><div className="token-select-actions"><button className="secondary-button" disabled={job.busy} onClick={()=>select(tokenizers.map(x=>x.id))}>Select all</button><button className="secondary-button" disabled={job.busy} onClick={()=>select([])}>Clear</button></div><div className="token-options">{tokenizers.map(t=><label key={t.id} className="token-option"><input type="checkbox" checked={selected.includes(t.id)} disabled={job.busy} onChange={e=>select(e.target.checked?[...selected,t.id]:selected.filter(id=>id!==t.id))}/><span><strong>{t.label}</strong><small>{t.detail}</small></span><span className="token-kind">{t.kind==='exact'?'Exact':t.kind==='model'?'Model':'Est.'}</span></label>)}</div><p className="wb-muted">OpenAI tokenizers are bundled. Llama, Qwen and Mistral download public tokenizer files when needed in each run; your text is never uploaded.</p><Run busy={job.busy} disabled={!selected.length||(mode==='files'?!files.length:!text.length)} onClick={()=>void job.run(process)}>Count tokens</Run>{job.busy&&<button type="button" className="secondary-button token-cancel" disabled={cancelling} onClick={cancel}>{cancelling?'Cancelling…':'Cancel analysis'}</button>}<Status job={job}/></Panel></>;
  return <Workbench route="tokens" title="Token Counter" description="Count tokens in text or documents and compare tokenizers side by side." controls={controls}><Panel title="Token comparison"><p className="wb-muted">Counts apply to decoded text or extracted document content, not chat/API overhead. Totals sum independent documents. PDF scans need OCR first. Large documents are counted in a background worker; Office and PDF extraction may take time.</p>{incomplete&&!job.busy&&<p className="wb-muted" role="status">Partial analysis. Only completed documents are included.</p>}{!rows.length?<div className="token-empty"><strong>{job.busy?'Analyzing documents…':'No results yet'}</strong><p className="wb-muted">Add files or paste text, select tokenizers and run the counter.</p></div>:<><div className="token-total-grid">{columns.map(id=>{const t=tokenizers.find(x=>x.id===id)!;const sum=sumTokens(rows,id);return <div className="token-total" key={id}><span>{t.label}</span><strong>{sum.counted?(t.kind==='estimate'?'≈ ':'')+number(sum.total):'—'}</strong><small>{sum.complete&&!job.busy&&!incomplete?'Total':`${sum.counted}/${rows.length} counted${job.busy?' · running':' · partial'}`}</small></div>;})}</div><div className="wb-table-wrap token-table-wrap"><table className="wb-table token-table"><thead><tr><th scope="col">Document</th><th scope="col">Characters</th>{columns.map(id=><th key={id} scope="col">{tokenizers.find(t=>t.id===id)?.label}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i}><th scope="row"><span className="token-filename">{row.name}</span>{row.error&&<small className="wb-error">{row.error}</small>}{row.warnings.length>0&&<details><summary>Extraction notes ({row.warnings.length})</summary>{row.warnings.map((w,j)=><p key={j} className="wb-muted">{w}</p>)}</details>}</th><td>{row.error?'—':number(row.characters)}</td>{columns.map(id=>{const cell=row.counts[id];return <td key={id}>{cell?.count!==undefined?(id==='estimate'?'≈ ':'')+number(cell.count):cell?.error?<small className="wb-error" title={cell.error}>Unavailable · {cell.error}</small>:'—'}</td>;})}</tr>)}</tbody><tfoot><tr><th scope="row">Total</th><td>{number(rows.reduce((n,r)=>n+(r.error?0:r.characters),0))}</td>{columns.map(id=>{const s=sumTokens(rows,id);return <td key={id}>{s.counted?(id==='estimate'?'≈ ':'')+number(s.total):'—'}{(!s.complete||incomplete)&&<small>Partial</small>}</td>;})}</tr></tfoot></table></div></>}</Panel><p className="wb-muted">Exact = OpenAI encoding count. Model = count from the indicated Hugging Face tokenizer (implementation and revision may differ). Estimate = approximately one token per four Unicode code points; not a Claude or Gemini tokenizer. Images and document layout are not counted.</p></Workbench>;
}
