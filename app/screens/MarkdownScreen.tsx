"use client";

import { ChangeEvent, DragEvent, useMemo, useRef, useState } from "react";
import JSZip from "jszip";

type WorkState = "idle" | "queued" | "processing" | "done" | "error";
import { convertPdf, type ConvertedDocument, type ConversionOptions } from "../lib/pdf-markdown";

function formatBytes(bytes: number): string { return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`; }

export default function MarkdownPage() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [documents, setDocuments] = useState<ConvertedDocument[]>([]);
  const [activeDocument, setActiveDocument] = useState(0);
  const [status, setStatus] = useState<WorkState>("idle");
  const [progress, setProgress] = useState({ file: 0, fileCount: 0, page: 0, pageCount: 0, message: "" });
  const [error, setError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [pageMarkers, setPageMarkers] = useState(true);
  const [detectHeadings, setDetectHeadings] = useState(true);
  const [joinHyphenation, setJoinHyphenation] = useState(true);
  const [ocrEnabled,setOcrEnabled]=useState(false);
  const [ocrLang,setOcrLang]=useState("eng+deu");
  const options = useMemo<ConversionOptions>(() => ({ pageMarkers, detectHeadings, joinHyphenation }), [pageMarkers, detectHeadings, joinHyphenation]);
  const active = documents[activeDocument] || documents[0] || null;
  const hasOutput = documents.length > 0;
  const isWorking = status === "processing";

  function addFiles(fileList: FileList | File[]) {
    const pdfFiles = Array.from(fileList).filter((file) => file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf");
    if (!pdfFiles.length) { setError("Select at least one PDF file."); return; }
    setError("");
    setFiles((current) => {
      const existing = new Set(current.map((file) => `${file.name}-${file.size}-${file.lastModified}`));
      return [...current, ...pdfFiles.filter((file) => !existing.has(`${file.name}-${file.size}-${file.lastModified}`))];
    });
    setDocuments([]);
    setStatus("queued");
  }
  function handleInputChange(event: ChangeEvent<HTMLInputElement>) { if (event.target.files?.length) addFiles(event.target.files); event.target.value = ""; }
  function handleDrop(event: DragEvent<HTMLDivElement>) { event.preventDefault(); setIsDragging(false); if (event.dataTransfer.files.length) addFiles(event.dataTransfer.files); }

  async function runConversion() {
    if (!files.length || isWorking) return;
    setDocuments([]); setActiveDocument(0); setError(""); setStatus("processing");
    const results: ConvertedDocument[] = [];
    const failures: string[] = [];
    for (let fileIndex = 0; fileIndex < files.length; fileIndex += 1) {
      const file = files[fileIndex];
      setProgress({ file: fileIndex + 1, fileCount: files.length, page: 0, pageCount: 0, message: `Reading ${file.name}` });
      try {
        let worker: Awaited<ReturnType<typeof import("../lib/ocr").createOcr>> | undefined;
        try {
        const ocrPage = ocrEnabled ? async (page: any) => { const {createOcr,renderPdfPage}=await import("../lib/ocr"); worker ??= await createOcr(ocrLang.split("+"), message => setProgress(p=>({...p,message}))); const canvas=await renderPdfPage(page); try {return (await worker.recognize(canvas)).data.text;} finally {canvas.width=0;canvas.height=0;} } : undefined;
        const converted = await convertPdf(file, {...options,ocrPage}, (page, pageCount) => setProgress({ file: fileIndex + 1, fileCount: files.length, page, pageCount, message: `Converting ${file.name}` }));
        results.push(converted);
        setDocuments([...results]);
        } finally { if(worker) await worker.terminate(); }
      } catch (err) { failures.push(`${file.name}: ${err instanceof Error ? err.message : "Could not convert this PDF."}`); }
    }
    const usedNames = new Map<string, number>();
    const uniquelyNamedResults = results.map((document) => {
      const base = document.outputName.replace(/\.md$/i, "");
      const key = base.toLocaleLowerCase();
      const count = (usedNames.get(key) || 0) + 1;
      usedNames.set(key, count);
      return count === 1 ? document : { ...document, outputName: `${base}-${count}.md` };
    });
    setDocuments(uniquelyNamedResults); setActiveDocument(0);
    setProgress({ file: files.length, fileCount: files.length, page: 0, pageCount: 0, message: "Conversion finished" });
    setStatus(uniquelyNamedResults.length ? "done" : "error");
    if (failures.length) setError(failures.join("\n"));
  }
  function removeFile(index: number) { setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index)); setDocuments([]); setStatus(files.length > 1 ? "queued" : "idle"); }
  function resetAll() { setFiles([]); setDocuments([]); setActiveDocument(0); setStatus("idle"); setProgress({ file: 0, fileCount: 0, page: 0, pageCount: 0, message: "" }); setError(""); }
  function downloadDocument(document: ConvertedDocument) {
    const blob = new Blob([document.markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = window.document.createElement("a"); anchor.href = url; anchor.download = document.outputName; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function downloadAll() {
    if (!documents.length) return;
    if (documents.length === 1) { downloadDocument(documents[0]); return; }
    const zip = new JSZip();
    for (const document of documents) zip.file(document.outputName, document.markdown);
    zip.file("conversion-report.txt", documents.map((document) => [document.sourceName, `Pages: ${document.pages}`, `Headings detected: ${document.headings}`, `Characters: ${document.characters}`, `Pages without extractable text: ${document.emptyPages.length ? document.emptyPages.join(", ") : "none"}`, `Warnings: ${document.warnings.length ? document.warnings.join(" | ") : "none"}`].join("\n")).join("\n\n------------------------------\n\n"));
    const blob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(blob); const anchor = window.document.createElement("a");
    anchor.href = url; anchor.download = "markdown-export.zip"; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <main data-route="markdown" className="app-shell">
      <section className="page-workspace">
        <header className="topbar">
          <div><p className="eyebrow">Client-side extraction · RAG-ready Markdown</p><h1>PDF to Markdown</h1></div>
          <p>Extract text in reading order, rebuild headings and paragraphs, keep page references, and export Markdown for your knowledge base. Files stay in your browser.</p>
        </header>
        <div className="workspace-grid markdown-workspace">
          <section className="control-column" aria-label="Conversion controls">
            <a className="back-link" href="/">Back to home</a>
            <section className="panel upload-panel">
              <div className="panel-heading compact-heading"><div><h2>PDF files</h2><p>Add one or more PDFs. They are processed locally in your browser.</p></div><span className="status-chip">{files.length} selected</span></div>
              <div className={`dropzone markdown-dropzone ${isDragging ? "is-dragging" : ""}`} onDrop={handleDrop} onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }} onDragLeave={() => setIsDragging(false)}>
                <input ref={inputRef} type="file" accept=".pdf,application/pdf" multiple onChange={handleInputChange} hidden />
                <span className="upload-symbol" aria-hidden="true">↓</span><strong>Drop PDFs here</strong><span>or choose files from your computer</span>
                <button className="primary-button" type="button" onClick={() => inputRef.current?.click()} disabled={isWorking}>Select PDFs</button>
              </div>
              {files.length > 0 && <ul className="markdown-file-list">{files.map((file, index) => <li key={`${file.name}-${file.size}-${file.lastModified}`}><div className="file-icon">PDF</div><div className="markdown-file-meta"><strong title={file.name}>{file.name}</strong><small>{formatBytes(file.size)}</small></div><button type="button" className="remove-file" onClick={() => removeFile(index)} disabled={isWorking} aria-label={`Remove ${file.name}`}>×</button></li>)}</ul>}
            </section>
            <section className="panel compact-panel">
              <div><h2>RAG output</h2><p>Keep source traceability while making text easier to chunk and retrieve.</p></div>
              <label className="option-row"><input type="checkbox" checked={detectHeadings} onChange={(event) => setDetectHeadings(event.target.checked)} disabled={isWorking} /><span><strong>Detect headings</strong><small>Use font size, weight and layout cues.</small></span></label>
              <label className="option-row"><input type="checkbox" checked={pageMarkers} onChange={(event) => setPageMarkers(event.target.checked)} disabled={isWorking} /><span><strong>Keep page references</strong><small>Add source-page markers for citations.</small></span></label>
              <label className="option-row"><input type="checkbox" checked={joinHyphenation} onChange={(event) => setJoinHyphenation(event.target.checked)} disabled={isWorking} /><span><strong>Join line-break hyphenation</strong><small>Rejoin words split only by a line wrap.</small></span></label>
              <label className="option-row"><input type="checkbox" checked={ocrEnabled} disabled={isWorking} onChange={e=>setOcrEnabled(e.target.checked)}/><span><strong>OCR pages without text</strong><small>First use downloads language models; recognition stays local.</small></span></label>
              {ocrEnabled&&<label className="wb-field"><span>OCR language</span><select value={ocrLang} disabled={isWorking} onChange={e=>setOcrLang(e.target.value)}><option value="eng+deu">English + German</option><option value="eng">English</option><option value="deu">German</option><option value="fra">French</option><option value="spa">Spanish</option></select></label>}
            </section>
            {error && <section className="alert markdown-alert" role="alert">{error}</section>}
            <section className="panel download-panel">
              <div><h2>Convert and export</h2><p>{hasOutput ? `${documents.length} Markdown file(s) ready.` : "Output includes metadata, structure and optional page markers."}</p></div>
              {isWorking && <div className="progress-block" aria-live="polite"><div className="progress-copy"><span>{progress.message}</span><strong>{progress.file}/{progress.fileCount}</strong></div><div className="progress-track"><span style={{ width: `${progress.pageCount ? (progress.page / progress.pageCount) * 100 : 8}%` }} /></div>{progress.pageCount > 0 && <small>Page {progress.page} of {progress.pageCount}</small>}</div>}
              <div className="download-actions"><button className="primary-button" type="button" onClick={runConversion} disabled={!files.length || isWorking}>{isWorking ? "Converting…" : "Convert to Markdown"}</button>{hasOutput && <button className="download-link" type="button" onClick={() => void downloadAll()}>{documents.length > 1 ? "Download ZIP" : "Download Markdown"}</button>}{files.length > 0 && !isWorking && <button className="ghost-button" type="button" onClick={resetAll}>Clear all</button>}</div>
            </section>
          </section>
          <section className="panel markdown-preview-panel">
            <div className="panel-heading markdown-preview-heading"><div><h2>Markdown preview</h2><p>{active ? active.sourceName : "Your converted document will appear here."}</p></div>{active && <button className="ghost-button" type="button" onClick={() => downloadDocument(active)}>Download this file</button>}</div>
            {documents.length > 1 && <div className="document-tabs" role="tablist" aria-label="Converted documents">{documents.map((document, index) => <button key={document.id} type="button" role="tab" aria-selected={activeDocument === index} className={activeDocument === index ? "active" : ""} onClick={() => setActiveDocument(index)}>{document.sourceName}</button>)}</div>}
            {active ? <><div className="markdown-stats"><span><strong>{active.pages}</strong> pages</span><span><strong>{active.headings}</strong> headings</span><span><strong>{active.characters.toLocaleString("en-US")}</strong> characters</span><span><strong>{active.emptyPages.length}</strong> pages without text</span></div>{active.warnings.length > 0 && <div className="soft-alert markdown-warning">{active.warnings.join(" ")}</div>}<pre className="markdown-output"><code>{active.markdown}</code></pre></> : <div className="empty-state markdown-empty-state"><strong>{isWorking ? "Extracting document structure…" : "Nothing converted yet."}</strong><span>Upload PDFs and start the conversion to preview the Markdown here.</span></div>}
          </section>
        </div>
      </section>
    </main>
  );
}
