"use client";

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { convertPdf } from "../lib/pdf-markdown";
import { appendTextPdf } from "../lib/merge-pdf";
import { combineText, decodeText, markdownToText, sourceFormat, textToMarkdown, type OutputFormat, type SourceFormat } from "../lib/merge-text";

type Item = { id:string; name:string; path:string; bytes:Uint8Array; format:SourceFormat; pageCount:number; creationDate:Date|null; text?:string; warning?:string };
type Issue = { path:string; reason:string };
type Result = { url:string; name:string; warnings:string[] };
const formats: OutputFormat[]=["pdf","md","txt"];
const MIME={pdf:"application/pdf", md:"text/markdown;charset=utf-8", txt:"text/plain;charset=utf-8"};
function buffer(bytes:Uint8Array):ArrayBuffer { return bytes.slice().buffer as ArrayBuffer; }
function sizeLabel(size:number) { return size<1048576 ? `${(size/1024).toFixed(1)} KB` : `${(size/1048576).toFixed(1)} MB`; }
function message(error:unknown) { return error instanceof Error ? error.message : String(error); }
async function readItem(bytes:Uint8Array,name:string,path:string,date:Date|null):Promise<Item> {
  const format=sourceFormat(name);
  if (!format) throw new Error("Unsupported format; choose PDF, MD or TXT.");
  const base={id:crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`,name,path,bytes,format,pageCount:0,creationDate:date};
  if (format==="pdf") {
    const pdf=await PDFDocument.load(bytes,{updateMetadata:false});
    let creationDate:Date|null=null;
    try { creationDate=pdf.getCreationDate() ?? null; } catch { /* malformed date */ }
    if (!pdf.getPageCount()) throw new Error("PDF contains no pages.");
    return {...base,pageCount:pdf.getPageCount(),creationDate};
  }
  return {...base,...decodeText(bytes)};
}

export default function MergePage() {
  const inputRef=useRef<HTMLInputElement>(null);
  const busyRef=useRef(false);
  const [items,setItems]=useState<Item[]>([]);
  const [ignored,setIgnored]=useState<Issue[]>([]);
  const [format,setFormat]=useState<OutputFormat>("pdf");
  const [labelSources,setLabelSources]=useState(false);
  const [busy,setBusy]=useState(false);
  const [progress,setProgress]=useState("");
  const [error,setError]=useState("");
  const [result,setResult]=useState<Result|null>(null);
  const [dragged,setDragged]=useState<string|null>(null);
  const [isDragOver,setIsDragOver]=useState(false);
  useEffect(()=>()=>{ if(result) URL.revokeObjectURL(result.url); },[result]);
  function invalidate(){setResult(null);setError("");setProgress("");}
  async function addFiles(files:File[]) {
    if(!files.length || busyRef.current) return;
    busyRef.current=true;setBusy(true);invalidate();
    const added:Item[]=[]; const skipped:Issue[]=[];
    async function add(bytes:Uint8Array,name:string,path:string,date:Date|null) {
      try { added.push(await readItem(bytes,name,path,date)); }
      catch(e) { skipped.push({path,reason:message(e)}); }
    }
    try {
      for(const file of files) {
        setProgress(`Reading ${file.name}…`);
        try {
          if(/\.zip$/i.test(file.name)) {
            const zip=await JSZip.loadAsync(await file.arrayBuffer());
            let found=0;
            for(const entry of Object.values(zip.files)) {
              if(entry.dir) continue;
              const path=`${file.name} / ${entry.name}`;
              const name=entry.name.split("/").pop() || entry.name;
              if(!sourceFormat(name) || /(^|\/)__MACOSX\//.test(entry.name) || name.startsWith("._")) { skipped.push({path,reason:"Unsupported or system file"});continue; }
              found++;
              try {await add(await entry.async("uint8array"),name,path,entry.date);} catch(e){skipped.push({path,reason:message(e)});}
            }
            if(!found) skipped.push({path:file.name,reason:"No PDF, MD or TXT files in archive."});
          } else await add(new Uint8Array(await file.arrayBuffer()),file.name,file.name,file.lastModified?new Date(file.lastModified):null);
        } catch(e) { skipped.push({path:file.name,reason:message(e)}); }
      }
      setItems(current=>[...current,...added]);setIgnored(current=>[...current,...skipped]);
      setProgress(`Added ${added.length} file(s).${skipped.length ? ` ${skipped.length} skipped.` : ""}`);
      if(!added.length) setError("No readable files were added. See skipped files below.");
    } finally {busyRef.current=false;setBusy(false);}
  }
  function handleInput(e:ChangeEvent<HTMLInputElement>) { const files=Array.from(e.target.files??[]);e.target.value="";void addFiles(files); }
  function handleDrop(e:DragEvent<HTMLDivElement>){e.preventDefault();e.stopPropagation();setIsDragOver(false);void addFiles(Array.from(e.dataTransfer.files));}
  function move(from:number,to:number){if(busyRef.current||from<0||to<0||from>=items.length||to>=items.length||from===to)return;invalidate();setItems(current=>{const next=[...current];next.splice(to,0,next.splice(from,1)[0]);return next;});}
  function changeFormat(value:OutputFormat){if(busyRef.current||value===format)return;invalidate();setFormat(value);}
  function sort(by:"name"|"date") { if(busyRef.current)return;invalidate();setItems(current=>[...current].sort((a,b)=>{if(by==="date"){const av=a.creationDate?.getTime(),bv=b.creationDate?.getTime();if(av!==bv){if(av===undefined)return 1;if(bv===undefined)return -1;return av-bv;}}return a.path.localeCompare(b.path,undefined,{numeric:true});})); }
  async function merge() {
    if(!items.length||busyRef.current)return;
    busyRef.current=true;setBusy(true);invalidate();
    const warnings=items.flatMap(item=>item.warning?[`${item.name}: ${item.warning}`]:[]);
    try {
      let blob:Blob;
      if(format==="pdf") {
        const merged=await PDFDocument.create();
        merged.setTitle("Merged documents");merged.setCreator("FileWorkspace");
        for(const [index,item] of items.entries()) {
          setProgress(`Building PDF · ${index+1}/${items.length}: ${item.name}`);
          if(item.format==="pdf") {const source=await PDFDocument.load(item.bytes,{updateMetadata:false});const pages=await merged.copyPages(source,source.getPageIndices());pages.forEach(page=>merged.addPage(page));}
          else await appendTextPdf(merged,item.text??"",item.format==="md",warnings,item.name);
        }
        blob=new Blob([buffer(await merged.save())],{type:MIME.pdf});
      } else {
        const parts:{name:string;text:string}[]=[];
        for(const [index,item] of items.entries()) {
          setProgress(`Converting ${index+1}/${items.length}: ${item.name}`);
          let text=item.text??"";
          if(item.format==="pdf") {
            const file=new File([buffer(item.bytes)],item.name,{type:MIME.pdf});
            const doc=await convertPdf(file,{pageMarkers:false,detectHeadings:format==="md",joinHyphenation:false,plainText:format==="txt"},(page,total)=>setProgress(`${index+1}/${items.length} · ${item.name} · page ${page}/${total}`));
            warnings.push(...doc.warnings.map(w=>`${item.name}: ${w}`));
            if(doc.emptyPages.length===doc.pages) throw new Error(`${item.name} has no extractable text. Remove it or use PDF output; OCR is not available.`);
            text=doc.bodyMarkdown.replace(/^<!-- No extractable text on this page -->$/gm,"");
          } else if(item.format==="md" && format==="txt") text=markdownToText(text);
          else if(item.format==="txt" && format==="md") text=textToMarkdown(text);
          parts.push({name:item.name,text});
        }
        blob=new Blob([combineText(parts,format,labelSources)],{type:MIME[format]});
      }
      setResult({url:URL.createObjectURL(blob),name:`merged-documents.${format}`,warnings});setProgress("Ready to download.");
    } catch(e){setError(`Merge stopped: ${message(e)} No partial output was created.`);setProgress("");}
    finally {busyRef.current=false;setBusy(false);}
  }
  const counts=items.reduce((a,item)=>({...a,[item.format]:a[item.format]+1}),{pdf:0,md:0,txt:0});
  return <main data-route="merge" className="app-shell"><section className="page-workspace">
    <header className="topbar"><div><p className="eyebrow">WORKSPACE / MERGE DOCUMENTS</p><h1>File Merger</h1></div><p>Combine PDFs, Markdown and text files in any order. Choose one output format. Everything stays in your browser.</p></header>
    <div className="workspace-grid merger-workspace">
      <section className="control-column" aria-label="Merge controls">
        <a className="back-link" href="/">Back to home</a>
        <section className="panel upload-panel"><div className="panel-heading compact-heading"><div><h2>Add files</h2><p>PDF, MD, TXT and ZIP archives. Mix formats freely.</p></div></div>
          <div className={`dropzone ${isDragOver?"is-dragging":""}`} onDrop={handleDrop} onDragOver={e=>{e.preventDefault();if(!busy)setIsDragOver(true);}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setIsDragOver(false);}}>
            <input ref={inputRef} type="file" accept=".pdf,.md,.markdown,.txt,.zip" multiple hidden onChange={handleInput}/><button type="button" className="primary-button" onClick={()=>inputRef.current?.click()} disabled={busy}>Select files</button><span>or drop your files here</span><small>PDF · MD · TXT · ZIP</small>
          </div>
        </section>
        <section className="panel merger-format-panel"><div className="panel-heading compact-heading"><div><h2>Output format</h2><p>Switch modes without re-importing files.</p></div></div>
          <div className="merge-format-options" role="group" aria-label="Output format">{formats.map(value=><button key={value} type="button" className={`ghost-button ${format===value?"selected":""}`} aria-pressed={format===value} disabled={busy} onClick={()=>changeFormat(value)}>{value.toUpperCase()}</button>)}</div>
          <p className="merge-format-description">{format==="pdf"?"Original PDF pages are copied. Markdown headings are styled; TXT is rendered as plain text.":format==="md"?"Existing Markdown stays intact. PDF headings are reconstructed where possible; TXT remains plain text.":"All files become plain text; existing Markdown formatting is reduced and PDF text is extracted."}</p>
          {format!=="txt"&&<div className="alert soft-alert" role="note"><strong>TXT has no heading structure.</strong> When converting to {format.toUpperCase()}, no headings will be inferred or generated from TXT files.</div>}
          {format!=="pdf"&&<><div className="alert soft-alert" role="note">PDF images and pages without a text layer cannot be converted to text. OCR is not included.{format==="txt"?" Rich formatting is not retained.":" PDF heading detection is heuristic."}</div><label className="option-row"><input type="checkbox" checked={labelSources} disabled={busy} onChange={e=>{invalidate();setLabelSources(e.target.checked);}}/><span>Include source file markers</span></label></>}
          {format==="pdf"&&<p className="muted">Markdown images and advanced layouts are not embedded. Characters outside the built-in fonts may be rendered as images.</p>}
        </section>
        <section className="stats-grid" aria-label="Queue overview"><article><span>{items.length}</span><p>Files in queue</p></article><article><span>{items.reduce((sum,i)=>sum+i.pageCount,0)}</span><p>PDF pages</p></article><article><span>{counts.md+counts.txt}</span><p>Text documents</p></article><article><span>{ignored.length}</span><p>Skipped files</p></article></section>
        {ignored.length>0&&<section className="panel compact-panel"><h2>Skipped files ({ignored.length})</h2><ul className="ignored-list">{ignored.map((entry,i)=><li key={i}><span>{entry.path}</span><small>{entry.reason}</small></li>)}</ul></section>}
        {error&&<div className="alert" role="alert">{error}</div>}
        <section className="panel download-panel"><div><h2>Merge & export</h2><p aria-live="polite">{progress||"Your merged document is generated locally."}</p></div><div className="download-actions"><button className="primary-button" type="button" disabled={busy||!items.length} onClick={()=>void merge()}>{busy?"Working…":`Merge to ${format.toUpperCase()}`}</button>{result&&<a className="download-link" href={result.url} download={result.name}>Download {format.toUpperCase()}</a>}</div>{result&&result.warnings.length>0&&<div className="alert soft-alert" role="status"><strong>Conversion notes</strong><ul className="merge-warning-list">{result.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></div>}</section>
      </section>
      <section className="panel order-panel" aria-label="File order"><div className="panel-heading order-heading"><div><h2>Merge order</h2><p>{counts.pdf} PDF · {counts.md} MD · {counts.txt} TXT. Drag or use arrows to reorder. New files are appended.</p></div><div className="order-toolbar"><button className="ghost-button" disabled={busy||items.length<2} onClick={()=>sort("name")}>Sort by name</button><button className="ghost-button" disabled={busy||items.length<2} onClick={()=>sort("date")}>Sort by date</button><button className="ghost-button" disabled={busy||(!items.length&&!ignored.length)} onClick={()=>{invalidate();setItems([]);setIgnored([]);}}>Clear all</button></div></div>
        {!items.length?<div className="empty-state"><strong>No files loaded yet.</strong><span>Drop PDFs, Markdown, TXT or ZIP archives into the upload area.</span></div>:<ol className="pdf-list merge-file-list">{items.map((item,index)=><li key={item.id} draggable={!busy} className={dragged===item.id?"dragging":""} onDragStart={e=>{setDragged(item.id);e.dataTransfer.setData("text/plain",item.id);e.dataTransfer.effectAllowed="move";}} onDragEnd={()=>setDragged(null)} onDragOver={e=>{if(dragged)e.preventDefault();}} onDrop={e=>{e.preventDefault();if(dragged)move(items.findIndex(i=>i.id===dragged),index);setDragged(null);}}><div className="rank">{String(index+1).padStart(2,"0")}</div><div className="pdf-meta"><strong>{item.name}</strong><span>{item.path===item.name?sizeLabel(item.bytes.length):item.path}</span>{item.warning&&<small className="warning-text">{item.warning}</small>}</div><div className="merge-file-detail"><span className="merge-type-tag">{item.format.toUpperCase()}</span><small>{item.format==="pdf"?`${item.pageCount} pages`: `${(item.text??"").length.toLocaleString("en-US")} chars`}</small></div><div className="row-actions"><button disabled={busy||index===0} aria-label={`Move ${item.name} up`} onClick={()=>move(index,index-1)}>↑</button><button disabled={busy||index===items.length-1} aria-label={`Move ${item.name} down`} onClick={()=>move(index,index+1)}>↓</button><button disabled={busy} aria-label={`Remove ${item.name}`} onClick={()=>{invalidate();setItems(current=>current.filter(i=>i.id!==item.id));}}>×</button></div></li>)}</ol>}
      </section>
    </div>
  </section></main>;
}
