"use client";

import { ChangeEvent, DragEvent, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef } from "pdf-lib";

type ResultStatus = "cleaned" | "unchanged" | "unsupported" | "error";
type CleanResult = {
  id: string;
  sourceName: string;
  outputName: string;
  extension: string;
  status: ResultStatus;
  detail: string;
  blob?: Blob;
  bytes?: number;
};

const OOX_FORMATS: Record<string, { marker: string; mime: string }> = {
  docx: { marker: "word/document.xml", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  docm: { marker: "word/document.xml", mime: "application/vnd.ms-word.document.macroEnabled.12" },
  xlsx: { marker: "xl/workbook.xml", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  xlsm: { marker: "xl/workbook.xml", mime: "application/vnd.ms-excel.sheet.macroEnabled.12" },
  pptx: { marker: "ppt/presentation.xml", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
  pptm: { marker: "ppt/presentation.xml", mime: "application/vnd.ms-powerpoint.presentation.macroEnabled.12" }
};
const ODF_FORMATS: Record<string, string> = {
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation"
};

function extensionOf(name: string): string { return name.split(".").pop()?.toLowerCase() || ""; }
function outputName(name: string): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  return `${base}-cleaned${extension}`;
}
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}
function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}
function readU32BE(bytes: Uint8Array, offset: number): number {
  return (((bytes[offset] << 24) >>> 0) + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3]) >>> 0;
}
function writeU32LE(value: number): Uint8Array {
  return new Uint8Array([value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255]);
}

function stripJpegMetadata(bytes: Uint8Array): { bytes: Uint8Array; removed: string[] } {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("Ungültiger JPEG-Header.");
  const kept: Uint8Array[] = [bytes.slice(0, 2)];
  const removed = new Set<string>();
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) { kept.push(bytes.slice(offset)); break; }
    const markerStart = offset;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) { kept.push(bytes.slice(markerStart)); break; }
    const marker = bytes[offset++];
    if (marker === 0xda) { kept.push(bytes.slice(markerStart)); break; }
    if (marker === 0xd9) {
      kept.push(bytes.slice(markerStart, offset));
      if (offset < bytes.length) removed.add("trailing data after EOI");
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { kept.push(bytes.slice(markerStart, offset)); continue; }
    if (offset + 2 > bytes.length) throw new Error("JPEG-Segment ist unvollständig.");
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    if (length < 2 || offset + length > bytes.length) throw new Error("JPEG-Segmentlänge ist ungültig.");
    const end = offset + length;
    let strip = false;
    const payload = bytes.subarray(offset + 2, end);
    if (marker === 0xfe) { strip = true; removed.add("JPEG-Kommentar"); }
    else if (marker === 0xe0) {
      const isJfif = ascii(payload, 0, 5) === "JFIF\0";
      if (!isJfif) { strip = true; removed.add("JPEG-JFXX/APP0-Metadaten"); }
    } else if (marker >= 0xe1 && marker <= 0xef) {
      const isIccProfile = marker === 0xe2 && ascii(payload, 0, Math.min(12, payload.length)) === "ICC_PROFILE";
      if (!isIccProfile) {
        strip = true;
        removed.add(marker === 0xe1 ? "EXIF/XMP" : marker === 0xed ? "IPTC/Photoshop" : "JPEG-APP-Metadaten");
      }
    }
    if (!strip) kept.push(bytes.slice(markerStart, end));
    offset = end;
  }
  return { bytes: concatBytes(kept), removed: [...removed] };
}

function stripPngMetadata(bytes: Uint8Array): { bytes: Uint8Array; removed: string[] } {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 20 || signature.some((value, index) => bytes[index] !== value)) throw new Error("Ungültiger PNG-Header.");
  const kept: Uint8Array[] = [bytes.slice(0, 8)];
  const removed = new Set<string>();
  let offset = 8;
  let foundEnd = false;
  while (offset + 12 <= bytes.length) {
    const length = readU32BE(bytes, offset);
    const end = offset + 12 + length;
    if (end > bytes.length) throw new Error("PNG-Chunk ist unvollständig.");
    const type = ascii(bytes, offset + 4, 4);
    if (["tEXt", "zTXt", "iTXt", "eXIf", "tIME", "pHYs"].includes(type)) removed.add(type);
    else kept.push(bytes.slice(offset, end));
    offset = end;
    if (type === "IEND") { foundEnd = true; break; }
  }
  if (!foundEnd) throw new Error("PNG-Ende (IEND) wurde nicht gefunden.");
  if (offset < bytes.length) removed.add("trailing data after IEND");
  return { bytes: concatBytes(kept), removed: [...removed] };
}

function stripWebpMetadata(bytes: Uint8Array): { bytes: Uint8Array; removed: string[] } {
  if (bytes.length < 12 || ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WEBP") throw new Error("Ungültiger WebP-Header.");
  const chunks: Uint8Array[] = [];
  const removed = new Set<string>();
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = ascii(bytes, offset, 4);
    const length = new DataView(bytes.buffer, bytes.byteOffset + offset + 4, 4).getUint32(0, true);
    const end = offset + 8 + length + (length % 2);
    if (end > bytes.length) throw new Error("WebP-Chunk ist unvollständig.");
    if (type === "EXIF" || type === "XMP ") removed.add(type.trim());
    else {
      const chunk = bytes.slice(offset, end);
      if (type === "VP8X" && length >= 1) chunk[8] = chunk[8] & ~0x0c;
      chunks.push(chunk);
    }
    offset = end;
  }
  if (offset !== bytes.length) throw new Error("WebP-Datei enthält einen unvollständigen Chunk.");
  const body = concatBytes([new TextEncoder().encode("WEBP"), ...chunks]);
  return { bytes: concatBytes([new TextEncoder().encode("RIFF"), writeU32LE(body.length), body]), removed: [...removed] };
}

function stripSvgMetadata(text: string): { text: string; removed: string[] } {
  const document = new DOMParser().parseFromString(text, "image/svg+xml");
  if (document.querySelector("parsererror") || document.documentElement.localName.toLowerCase() !== "svg") throw new Error("Ungültige SVG-Datei.");
  const metadataNodes = Array.from(document.getElementsByTagName("*" )).filter((node) => node.localName.toLowerCase() === "metadata");
  metadataNodes.forEach((node) => node.parentNode?.removeChild(node));
  const comments: Comment[] = [];
  const walker = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT);
  let current = walker.nextNode();
  while (current) { comments.push(current as Comment); current = walker.nextNode(); }
  comments.forEach((comment) => comment.parentNode?.removeChild(comment));
  return { text: new XMLSerializer().serializeToString(document), removed: metadataNodes.length || comments.length ? ["SVG metadata/comments"] : [] };
}

async function stripImageMetadata(bytes: Uint8Array, extension: string): Promise<{ bytes: Uint8Array; removed: string[] }> {
  if (["jpg", "jpeg"].includes(extension)) return stripJpegMetadata(bytes);
  if (extension === "png") return stripPngMetadata(bytes);
  if (extension === "webp") return stripWebpMetadata(bytes);
  if (extension === "svg") {
    const result = stripSvgMetadata(new TextDecoder().decode(bytes));
    return { bytes: new TextEncoder().encode(result.text), removed: result.removed };
  }
  throw new Error(`Bildformat .${extension} wird nicht unterstützt.`);
}

function parseXml(source: string, label: string): XMLDocument {
  const document = new DOMParser().parseFromString(source, "application/xml");
  if (document.querySelector("parsererror")) throw new Error(`${label}: XML konnte nicht gelesen werden.`);
  return document;
}
function serializeXml(document: XMLDocument): string { return new XMLSerializer().serializeToString(document); }

async function cleanPdf(file: File): Promise<CleanResult> {
  const pdf = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { updateMetadata: false });
  // Remove the document information dictionary and its object, not just its trailer reference.
  const infoRef = pdf.context.trailerInfo.Info;
  if (infoRef instanceof PDFRef) pdf.context.delete(infoRef);
  pdf.context.trailerInfo.Info = undefined;
  pdf.context.trailerInfo.ID = undefined;
  // Keep the XMP stream reference before removing it from the catalog.
  const metadataStreamRefs = new Set<PDFRef>();
  const catalogMetadataRef = pdf.catalog.get(PDFName.of("Metadata"));
  if (catalogMetadataRef instanceof PDFRef) metadataStreamRefs.add(catalogMetadataRef);
  pdf.catalog.delete(PDFName.of("Metadata"));
  pdf.catalog.delete(PDFName.of("PieceInfo"));
  // Remove metadata streams and embedded-file timestamps from every indirect dictionary.
  for (const [ref, object] of pdf.context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict) {
      const metadataRef = object.get(PDFName.of("Metadata"));
      if (metadataRef instanceof PDFRef) metadataStreamRefs.add(metadataRef);
      object.delete(PDFName.of("Metadata"));
      object.delete(PDFName.of("PieceInfo"));
      const paramsRef = object.get(PDFName.of("Params"));
      if (paramsRef) {
        const params = pdf.context.lookup(paramsRef);
        if (params instanceof PDFDict) {
          params.delete(PDFName.of("CreationDate"));
          params.delete(PDFName.of("ModDate"));
          params.delete(PDFName.of("CheckSum"));
        }
      }
    } else if (object instanceof PDFRawStream) {
      const metadataRef = object.dict.get(PDFName.of("Metadata"));
      if (metadataRef instanceof PDFRef) metadataStreamRefs.add(metadataRef);
      object.dict.delete(PDFName.of("Metadata"));
      object.dict.delete(PDFName.of("PieceInfo"));
      const paramsRef = object.dict.get(PDFName.of("Params"));
      if (paramsRef) {
        const params = pdf.context.lookup(paramsRef);
        if (params instanceof PDFDict) {
          params.delete(PDFName.of("CreationDate"));
          params.delete(PDFName.of("ModDate"));
          params.delete(PDFName.of("CheckSum"));
        }
      }
      if (object.dict.lookup(PDFName.of("Type")) === PDFName.of("Metadata")) metadataStreamRefs.add(ref);
    }
  }
  for (const ref of metadataStreamRefs) pdf.context.delete(ref);
  for (const page of pdf.getPages()) {
    page.node.delete(PDFName.of("Metadata"));
    page.node.delete(PDFName.of("PieceInfo"));
  }
  const bytes = await pdf.save({ useObjectStreams: true });
  const pdfBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return { id: crypto.randomUUID(), sourceName: file.name, outputName: outputName(file.name), extension: "pdf", status: "cleaned", detail: "PDF-Info, XMP/PieceInfo-Verweise, Dokument-ID und bekannte eingebettete Datei-Zeitstempel entfernt.", blob: new Blob([pdfBuffer], { type: "application/pdf" }), bytes: bytes.length };
}

async function cleanOoxml(file: File, extension: string): Promise<CleanResult> {
  const config = OOX_FORMATS[extension];
  const zip = await JSZip.loadAsync(file);
  if (!zip.file(config.marker)) throw new Error(`Die Datei enthält keine gültige ${extension.toUpperCase()}-Dokumentstruktur.`);
  const removed = new Set<string>();
  const metadataFiles = Object.keys(zip.files).filter((path) => /^docProps\/(?:core|app|custom)\.xml$/i.test(path) || /^docProps\/(?:_rels\/custom\.xml\.rels|thumbnail\.[^/]+)$/i.test(path) || /^_xmlsignatures\//i.test(path));
  for (const path of metadataFiles) { zip.remove(path); removed.add(path); }

  const rootRels = zip.file("_rels/.rels");
  if (rootRels) {
    const xml = parseXml(await rootRels.async("text"), "Package relationships");
    const relationships = Array.from(xml.getElementsByTagName("*" )).filter((node) => node.localName === "Relationship");
    for (const relation of relationships) {
      const type = relation.getAttribute("Type") || "";
      if (/\/metadata\/(?:core-properties|extended-properties|custom-properties)$/i.test(type) || /digital-signature\/origin$/i.test(type)) {
        relation.parentNode?.removeChild(relation);
        removed.add("Package metadata relationships");
      }
    }
    zip.file("_rels/.rels", serializeXml(xml));
  }

  const contentTypes = zip.file("[Content_Types].xml");
  if (contentTypes) {
    const xml = parseXml(await contentTypes.async("text"), "Content types");
    const overrides = Array.from(xml.getElementsByTagName("*" )).filter((node) => node.localName === "Override");
    for (const override of overrides) {
      const part = (override.getAttribute("PartName") || "").replace(/^\//, "");
      if (/^docProps\/(?:core|app|custom)\.xml$/i.test(part) || /^docProps\/thumbnail\./i.test(part) || /^_xmlsignatures\//i.test(part)) override.parentNode?.removeChild(override);
    }
    zip.file("[Content_Types].xml", serializeXml(xml));
  }

  // Image metadata can be present in pictures embedded inside Office documents too.
  const mediaPaths = Object.keys(zip.files).filter((path) => /(?:^|\/)media\/[^/]+\.(?:jpe?g|png|webp|svg)$/i.test(path));
  for (const path of mediaPaths) {
    const entry = zip.file(path);
    if (!entry || entry.dir) continue;
    const ext = extensionOf(path);
    try {
      const result = await stripImageMetadata(await entry.async("uint8array"), ext);
      if (result.removed.length) {
        zip.file(path, result.bytes, { binary: true, date: entry.date });
        result.removed.forEach((item) => removed.add(`${path}: ${item}`));
      }
    } catch {
      // Leave unsupported embedded media untouched; do not risk damaging document content.
    }
  }

  const blob = await zip.generateAsync({ type: "blob", mimeType: config.mime });
  const description = removed.size ? `${removed.size} Metadaten-Bestandteil(e) entfernt, einschließlich Office-Dokumenteigenschaften und erkannter Bildmetadaten.` : "Keine üblichen Office-Dokumenteigenschaften gefunden; das Paket wurde neu geschrieben.";
  return { id: crypto.randomUUID(), sourceName: file.name, outputName: outputName(file.name), extension, status: "cleaned", detail: description, blob, bytes: blob.size };
}

async function cleanOdf(file: File, extension: string): Promise<CleanResult> {
  const zip = await JSZip.loadAsync(file);
  if (!zip.file("content.xml") || !zip.file("META-INF/manifest.xml")) throw new Error(`Die Datei enthält keine gültige ${extension.toUpperCase()}-Paketstruktur.`);
  const meta = zip.file("meta.xml");
  let removed = 0;
  if (meta) {
    const xml = parseXml(await meta.async("text"), "OpenDocument metadata");
    const officeMeta = Array.from(xml.getElementsByTagName("*" )).find((node) => node.localName === "meta");
    if (officeMeta) {
      const children = Array.from(officeMeta.children);
      children.forEach((child) => officeMeta.removeChild(child));
      removed = children.length;
      zip.file("meta.xml", serializeXml(xml));
    }
  }
  // Remove preview thumbnails and stale digital signatures. The document body remains intact.
  const thumbnails = Object.keys(zip.files).filter((path) => /^Thumbnails\/thumbnail\.(?:png|jpg|jpeg)$/i.test(path));
  thumbnails.forEach((path) => zip.remove(path));
  const signatureFiles = Object.keys(zip.files).filter((path) => /^META-INF\/(?:documentsignatures|macrosignatures|digitalsignatures)\.xml$/i.test(path));
  signatureFiles.forEach((path) => zip.remove(path));
  const manifest = zip.file("META-INF/manifest.xml");
  if (manifest && (thumbnails.length || signatureFiles.length)) {
    const xml = parseXml(await manifest.async("text"), "OpenDocument manifest");
    const entries = Array.from(xml.getElementsByTagName("*" )).filter((node) => node.localName === "file-entry");
    for (const entry of entries) {
      const path = entry.getAttribute("full-path") || entry.getAttributeNS("urn:oasis:names:tc:opendocument:xmlns:manifest:1.0", "full-path") || "";
      if (thumbnails.includes(path) || signatureFiles.includes(path)) entry.parentNode?.removeChild(entry);
    }
    zip.file("META-INF/manifest.xml", serializeXml(xml));
  }
  const mediaPaths = Object.keys(zip.files).filter((path) => /(?:^|\/)Pictures\/[^/]+\.(?:jpe?g|png|webp|svg)$/i.test(path));
  let cleanedMedia = 0;
  for (const path of mediaPaths) {
    const entry = zip.file(path);
    if (!entry || entry.dir) continue;
    try {
      const result = await stripImageMetadata(await entry.async("uint8array"), extensionOf(path));
      if (result.removed.length) {
        zip.file(path, result.bytes, { binary: true, date: entry.date });
        cleanedMedia += 1;
      }
    } catch {
      // Preserve unsupported embedded pictures rather than risk changing the document.
    }
  }
  const blob = await zip.generateAsync({ type: "blob", mimeType: ODF_FORMATS[extension] });
  return { id: crypto.randomUUID(), sourceName: file.name, outputName: outputName(file.name), extension, status: "cleaned", detail: `${removed} OpenDocument-Metadatenfelder entfernt; ${thumbnails.length} Vorschaubilder, ${signatureFiles.length} Signaturdateien und Metadaten aus ${cleanedMedia} eingebetteten Bildern entfernt.`, blob, bytes: blob.size };
}

async function cleanImage(file: File, extension: string): Promise<CleanResult> {
  const result = await stripImageMetadata(new Uint8Array(await file.arrayBuffer()), extension);
  const mime = extension === "jpg" || extension === "jpeg" ? "image/jpeg" : extension === "png" ? "image/png" : extension === "webp" ? "image/webp" : "image/svg+xml";
  const imageBuffer = result.bytes.buffer.slice(result.bytes.byteOffset, result.bytes.byteOffset + result.bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([imageBuffer], { type: mime });
  return { id: crypto.randomUUID(), sourceName: file.name, outputName: outputName(file.name), extension, status: "cleaned", detail: result.removed.length ? `Entfernt: ${result.removed.join(", ")}.` : "Keine unterstützten eingebetteten Metadaten gefunden.", blob, bytes: blob.size };
}

async function cleanFile(file: File): Promise<CleanResult> {
  const extension = extensionOf(file.name);
  if (extension === "pdf") return cleanPdf(file);
  if (OOX_FORMATS[extension]) return cleanOoxml(file, extension);
  if (ODF_FORMATS[extension]) return cleanOdf(file, extension);
  if (["jpg", "jpeg", "png", "webp", "svg"].includes(extension)) return cleanImage(file, extension);
  if (["txt", "md", "csv"].includes(extension)) {
    return { id: crypto.randomUUID(), sourceName: file.name, outputName: outputName(file.name), extension, status: "unchanged", detail: "Dieses Textformat hat keine standardisierten eingebetteten Dateieigenschaften. Der Inhalt wurde unverändert kopiert.", blob: file, bytes: file.size };
  }
  if (extension === "xls") return { id: crypto.randomUUID(), sourceName: file.name, outputName: file.name, extension, status: "unsupported", detail: "Alte .xls-Datei: binäres OLE-Format. Unterstützt werden .xlsx und .xlsm.", bytes: file.size };
  if (["doc", "ppt"].includes(extension)) return { id: crypto.randomUUID(), sourceName: file.name, outputName: file.name, extension, status: "unsupported", detail: `Das alte binäre .${extension}-Format wird nicht unterstützt. Bitte als modernes Office-Format speichern.`, bytes: file.size };
  return { id: crypto.randomUUID(), sourceName: file.name, outputName: file.name, extension, status: "unsupported", detail: `.${extension || "?"} wird nicht unterstützt.`, bytes: file.size };
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export default function MetadataCleanerPage() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [results, setResults] = useState<CleanResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const totalSize = useMemo(() => files.reduce((sum, file) => sum + file.size, 0), [files]);
  const downloadable = results.filter((result) => result.blob && result.status !== "unsupported" && result.status !== "error");

  function addFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList);
    if (!incoming.length) return;
    setFiles((current) => {
      const seen = new Set(current.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
      return [...current, ...incoming.filter((file) => !seen.has(`${file.name}:${file.size}:${file.lastModified}`))];
    });
    setResults([]);
    setError("");
    setMessage("");
  }
  function handleInput(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files || []);
    event.target.value = "";
    addFiles(selected);
  }
  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  }
  function removeFile(index: number) {
    setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index));
    setResults([]);
    setMessage("");
  }
  function clearFiles() { setFiles([]); setResults([]); setError(""); setMessage(""); }

  async function runCleaner() {
    if (!files.length || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    setResults([]);
    const next: CleanResult[] = [];
    for (const file of files) {
      try { next.push(await cleanFile(file)); }
      catch (reason) {
        next.push({ id: crypto.randomUUID(), sourceName: file.name, outputName: outputName(file.name), extension: extensionOf(file.name), status: "error", detail: reason instanceof Error ? reason.message : "Bereinigung fehlgeschlagen." });
      }
    }
    setResults(next);
    const cleaned = next.filter((item) => item.status === "cleaned").length;
    const unchanged = next.filter((item) => item.status === "unchanged").length;
    const failed = next.filter((item) => item.status === "error" || item.status === "unsupported").length;
    setMessage(`${cleaned} Datei(en) bereinigt, ${unchanged} unverändert übernommen, ${failed} nicht verarbeitet.`);
    setBusy(false);
  }

  async function downloadAll() {
    if (!downloadable.length) return;
    if (downloadable.length === 1 && downloadable[0].blob) {
      downloadBlob(downloadable[0].blob, downloadable[0].outputName);
      return;
    }
    const zip = new JSZip();
    const nameCounts = new Map<string, number>();
    for (const result of downloadable) {
      if (!result.blob) continue;
      const count = (nameCounts.get(result.outputName.toLowerCase()) || 0) + 1;
      nameCounts.set(result.outputName.toLowerCase(), count);
      if (count === 1) zip.file(result.outputName, result.blob);
      else {
        const dot = result.outputName.lastIndexOf(".");
        const base = dot > 0 ? result.outputName.slice(0, dot) : result.outputName;
        const ext = dot > 0 ? result.outputName.slice(dot) : "";
        zip.file(`${base}-${count}${ext}`, result.blob);
      }
    }
    const blob = await zip.generateAsync({ type: "blob" });
    downloadBlob(blob, "fileworkspace-cleaned-files.zip");
  }

  return (
    <main data-route="metadata-cleaner" className="app-shell">
      <section className="page-workspace metadata-workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">FILEWORKSPACE / PRIVACY TOOLS</p>
            <h1>Metadata Cleaner</h1>
            <p>Remove common embedded document properties and image metadata locally in your browser.</p>
          </div>
          <a className="back-link" href="/">All tools</a>
        </header>

        <div className="workspace-grid metadata-grid">
          <div className="control-column">
            <section className="panel upload-panel">
              <div className="panel-heading compact-heading">
                <div><h2>Add files</h2><p>Choose one or more files to inspect and clean.</p></div>
                <span className="status-chip">Local</span>
              </div>
              <div className={`dropzone metadata-dropzone ${dragging ? "is-dragging" : ""}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={handleDrop} onClick={() => inputRef.current?.click()} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") inputRef.current?.click(); }}>
                <span className="upload-symbol">＋</span>
                <strong>Drop files here</strong>
                <span>or <u>browse your device</u></span>
                <small>PDF · DOCX · XLSX · PPTX · ODT · ODS · ODP · JPG · PNG · WEBP · SVG</small>
                <small>DOCM / XLSM / PPTM · TXT / MD / CSV (unchanged copy)</small>
              </div>
              <input ref={inputRef} type="file" multiple hidden accept=".pdf,.docx,.docm,.xlsx,.xlsm,.pptx,.pptm,.odt,.ods,.odp,.jpg,.jpeg,.png,.webp,.svg,.txt,.md,.csv,.xls,.doc,.ppt" onChange={handleInput}/>
              <div className="metadata-format-list">
                <div><strong>PDF</strong><span>Info dictionary, XMP references, document IDs and embedded-file dates</span></div>
                <div><strong>Office</strong><span>Core, extended and custom properties; known image metadata</span></div>
                <div><strong>Images</strong><span>EXIF, XMP, IPTC and common text/comment chunks</span></div>
              </div>
              <button type="button" className="primary-button metadata-run-button" onClick={runCleaner} disabled={!files.length || busy}>{busy ? "Cleaning files…" : "Remove metadata"}<span>→</span></button>
            </section>
            <section className="panel compact-panel metadata-note-panel">
              <h2>What gets removed?</h2>
              <p>Document properties and common metadata blocks. The actual document text, spreadsheet cells, slides and image pixels are intended to remain intact.</p>
              <p className="metadata-caution">Existing digital signatures may become invalid after a file is modified. Legacy .xls/.doc/.ppt files and DRM or embedded-file metadata outside the listed formats are not supported.</p>
            </section>
            {error && <div className="alert markdown-alert">{error}</div>}
            {message && <div className="alert convert-success">{message}</div>}
          </div>

          <section className="panel metadata-file-panel">
            <div className="panel-heading order-heading">
              <div><h2>File queue</h2><p>{files.length ? `${files.length} file${files.length === 1 ? "" : "s"} · ${formatBytes(totalSize)}` : "Selected files will appear here."}</p></div>
              <div className="order-toolbar">
                <button type="button" className="ghost-button" onClick={() => inputRef.current?.click()} disabled={busy}>Add files</button>
                <button type="button" className="ghost-button" onClick={clearFiles} disabled={!files.length || busy}>Clear all</button>
              </div>
            </div>
            {files.length ? (
              <ul className="metadata-file-list">
                {files.map((file, index) => (
                  <li key={`${file.name}-${file.size}-${file.lastModified}`}>
                    <span className={`convert-file-type ${extensionOf(file.name)}`}>{extensionOf(file.name).toUpperCase() || "FILE"}</span>
                    <span className="convert-file-meta"><strong>{file.name}</strong><small>{formatBytes(file.size)} · {extensionOf(file.name).toUpperCase()}</small></span>
                    <button className="remove-file" type="button" onClick={() => removeFile(index)} disabled={busy} aria-label={`Remove ${file.name}`}>×</button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty-state metadata-empty-state"><span className="convert-empty-mark">⌁</span><strong>No files added</strong><span>Add PDFs, Office documents or images to remove their embedded metadata.</span><button type="button" className="ghost-button" onClick={() => inputRef.current?.click()}>Browse files</button></div>
            )}
            {results.length > 0 && (
              <div className="metadata-results">
                <div className="convert-results-heading"><strong>Processing report</strong><span>{results.length} file{results.length === 1 ? "" : "s"}</span></div>
                {results.map((result) => (
                  <div className="metadata-result-row" key={result.id}>
                    <span className={`metadata-result-status ${result.status}`}>{result.status === "cleaned" ? "✓" : result.status === "unchanged" ? "=" : "!"}</span>
                    <span className="metadata-result-copy"><strong>{result.sourceName}</strong><small>{result.detail}</small></span>
                    {result.blob && <button type="button" className="ghost-button metadata-single-download" onClick={() => downloadBlob(result.blob!, result.outputName)}>Download</button>}
                  </div>
                ))}
                <button type="button" className="primary-button metadata-download-all" onClick={downloadAll} disabled={!downloadable.length}>{downloadable.length > 1 ? "Download all as ZIP" : "Download cleaned file"} ↓</button>
              </div>
            )}
          </section>
        </div>
        <p className="tool-footnote">Everything runs locally in this browser. The cleaner removes known metadata fields for the listed formats; it cannot guarantee removal of every possible custom field, file-system attribute, cloud revision history or metadata inside unsupported embedded objects.</p>
      </section>
    </main>
  );
}
