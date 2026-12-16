"use client";

import { ChangeEvent, DragEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { convertPdf } from "../lib/pdf-markdown";
import { decodeText as decodeFileText } from "../lib/merge-text";
import { appendTextPdf } from "../lib/merge-pdf";
import { exportTables, readTables, type Table } from "../lib/data-converter";
import { getAvailableOutputFormats, getInputFormat, isStructuredDataInput, markdownForPlainText, outputLabel, plainTextForMarkdown, sameFormatOutput, type UniversalOutputFormat } from "../lib/universal-converter";

type OutputFormat = UniversalOutputFormat;
type AssetFile = { path: string; blob: Blob; mime: string };
type ConvertedDocument = {
  title: string;
  sourceName: string;
  markdown: string;
  assets: AssetFile[];
  warnings: string[];
  format: string;
  plainText?: string;
  tables?: Table[];
};
type WordContext = {
  relationships: Map<string, { target: string; type: string; external: boolean }>;
  imagePaths: Map<string, string>;
  numbering: Map<string, { ordered: boolean; level: number }>;
};

const WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const DRAW_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const XLINK_NS = "http://www.w3.org/1999/xlink";

function fileExtension(name: string): string {
  return name.split(".").pop()?.toLowerCase() || "";
}

function safeBaseName(name: string): string {
  return name.replace(/\.[^.]+$/, "").normalize("NFKD").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "") || "document";
}

function safeAssetName(name: string): string {
  const base = name.split("/").pop() || "image";
  return base.normalize("NFKD").replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "") || "image";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\s*\n\s*/g, "<br>").replace(/\|/g, "\\|").trim();
}

function normalizeZipPath(path: string): string {
  const stack: string[] = [];
  let decoded = path;
  try { decoded = decodeURIComponent(path); } catch { /* keep the original archive path */ }
  for (const part of decoded.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack.join("/");
}

function resolveZipPath(baseFile: string, relative: string): string {
  const cleanRelative = relative.split(/[?#]/, 1)[0];
  if (cleanRelative.startsWith("/")) return normalizeZipPath(cleanRelative.slice(1));
  const base = baseFile.includes("/") ? baseFile.slice(0, baseFile.lastIndexOf("/")) : "";
  return normalizeZipPath(`${base}/${cleanRelative}`);
}

function parseXml(source: string, label: string): Document {
  const document = new DOMParser().parseFromString(source, "application/xml");
  if (document.getElementsByTagName("parsererror").length) {
    throw new Error(`${label}: XML konnte nicht gelesen werden.`);
  }
  return document;
}

function localName(node: Node): string {
  return node.nodeType === Node.ELEMENT_NODE ? ((node as Element).localName || (node as Element).tagName).toLowerCase() : "";
}

function directChildren(node: Element): Element[] {
  return Array.from(node.children);
}

function directChild(node: Element | null | undefined, name: string): Element | null {
  if (!node) return null;
  return directChildren(node).find((child) => localName(child) === name.toLowerCase()) || null;
}

function descendant(node: Element | Document, name: string): Element | null {
  return Array.from(node.getElementsByTagName("*")).find((child) => localName(child) === name.toLowerCase()) || null;
}

function descendants(node: Element | Document, name: string): Element[] {
  return Array.from(node.getElementsByTagName("*")).filter((child) => localName(child) === name.toLowerCase());
}

function attribute(element: Element | null | undefined, name: string, namespace?: string): string {
  if (!element) return "";
  const namespaced = namespace ? element.getAttributeNS(namespace, name) : null;
  if (namespaced) return namespaced;
  const direct = element.getAttribute(name) || element.getAttribute(`w:${name}`) || element.getAttribute(`r:${name}`) || element.getAttribute(`xlink:${name}`);
  if (direct) return direct;
  const wanted = name.toLowerCase();
  const match = Array.from(element.attributes).find((item) => item.localName.toLowerCase() === wanted);
  return match?.value || "";
}

function yamlValue(value: string): string {
  return JSON.stringify(value.replace(/\r?\n/g, " ").trim());
}

function withFrontmatter(title: string, author: string, sourceName: string, format: string, body: string): string {
  const metadata = [
    "---",
    `title: ${yamlValue(title || safeBaseName(sourceName))}`,
    author ? `author: ${yamlValue(author)}` : "",
    `source_file: ${yamlValue(sourceName)}`,
    `source_format: ${format}`,
    `converted_at: ${new Date().toISOString()}`,
    "---"
  ].filter(Boolean).join("\n");
  return `${metadata}\n\n${body.trim()}\n`;
}

function imageMime(path: string): string {
  const ext = fileExtension(path);
  const known: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp" };
  return known[ext] || "application/octet-stream";
}

async function collectZipAsset(zip: JSZip, sourcePath: string, outputPath: string): Promise<AssetFile | null> {
  const entry = zip.file(sourcePath);
  if (!entry) return null;
  const rawBlob = await entry.async("blob");
  const mime = rawBlob.type && rawBlob.type !== "application/octet-stream" ? rawBlob.type : imageMime(sourcePath);
  const blob = rawBlob.type === mime ? rawBlob : new Blob([rawBlob], { type: mime });
  return { path: outputPath, blob, mime };
}

function htmlTableToMarkdown(table: Element, renderInline: (node: Node) => string): string {
  const rows = Array.from(table.querySelectorAll("tr"));
  if (!rows.length) return "";
  const cells = rows.map((row) => Array.from(row.children).filter((cell) => ["td", "th"].includes(localName(cell))).map((cell) => escapeMarkdownCell(renderInline(cell))));
  const width = Math.max(1, ...cells.map((row) => row.length));
  const normalized = cells.map((row) => Array.from({ length: width }, (_, index) => row[index] || ""));
  const header = normalized[0];
  const separator = Array.from({ length: width }, () => "---");
  return [
    `| ${header.join(" | ")} |`,
    `| ${separator.join(" | ")} |`,
    ...normalized.slice(1).map((row) => `| ${row.join(" | ")} |`)
  ].join("\n");
}

function htmlNodeToMarkdown(node: Node, resolveImage: (src: string) => string): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent || "").replace(/\s+/g, " ");
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as Element;
  const tag = localName(element);
  if (["script", "style", "nav", "noscript", "head"].includes(tag)) return "";
  if (tag === "svg") {
    const path = element.getAttribute("data-fileworkspace-svg") || "";
    const label = element.getAttribute("aria-label") || "Diagram";
    return path ? `![${label}](${path})` : "";
  }
  const renderInline = (child: Node) => htmlNodeToMarkdown(child, resolveImage);
  const children = () => Array.from(element.childNodes).map(renderInline).join("");
  const inline = children().replace(/[ \t]+/g, " ").trim();
  if (/^h[1-6]$/.test(tag)) return `${"#".repeat(Number(tag.slice(1)))} ${inline}`;
  if (tag === "p") return inline;
  if (tag === "br") return "  \n";
  if (tag === "hr") return "---";
  if (tag === "strong" || tag === "b") return inline ? `**${inline}**` : "";
  if (tag === "em" || tag === "i") return inline ? `*${inline}*` : "";
  if (tag === "u") return inline ? `<u>${inline}</u>` : "";
  if (tag === "s" || tag === "del" || tag === "strike") return inline ? `~~${inline}~~` : "";
  if (tag === "code") return inline ? `\`${inline.replace(/`/g, "\\`")}\`` : "";
  if (tag === "pre") return `\`\`\`\n${element.textContent?.trim() || ""}\n\`\`\``;
  if (tag === "blockquote") return inline.split("\n").map((line) => `> ${line}`).join("\n");
  if (tag === "a") {
    const href = element.getAttribute("href") || "";
    return href ? `[${inline || href}](${href.replace(/\)/g, "%29")})` : inline;
  }
  if (tag === "img") {
    const src = element.getAttribute("src") || "";
    const alt = element.getAttribute("alt") || "Image";
    const path = resolveImage(src);
    return path ? `![${alt.replace(/\]/g, "\\]")}](${path})` : `![${alt}]`;
  }
  if (tag === "ul" || tag === "ol") {
    const ordered = tag === "ol";
    return Array.from(element.children).filter((child) => localName(child) === "li").map((item, index) => {
      const nested = Array.from(item.children).filter((child) => ["ul", "ol"].includes(localName(child))).map((child) => htmlNodeToMarkdown(child, resolveImage)).filter(Boolean).join("\n");
      const ownText = Array.from(item.childNodes).filter((child) => !(child.nodeType === Node.ELEMENT_NODE && ["ul", "ol"].includes(localName(child)))).map(renderInline).join("").trim();
      return `${ordered ? `${index + 1}.` : "-"} ${ownText}${nested ? `\n${nested.split("\n").map((line) => `  ${line}`).join("\n")}` : ""}`;
    }).join("\n");
  }
  if (tag === "li") return `- ${inline}`;
  if (tag === "table") return htmlTableToMarkdown(element, renderInline);
  if (["div", "section", "article", "main", "body", "figure", "figcaption", "header", "footer"].includes(tag)) {
    const blocks = Array.from(element.childNodes).map(renderInline).map((part) => part.trim()).filter(Boolean);
    return blocks.join("\n\n");
  }
  return inline;
}

function htmlBodyToMarkdown(body: Element, resolveImage: (src: string) => string): string {
  return Array.from(body.childNodes)
    .map((node) => htmlNodeToMarkdown(node, resolveImage).trim())
    .filter(Boolean)
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function convertEpub(file: File): Promise<ConvertedDocument> {
  const zip = await JSZip.loadAsync(file);
  const containerFile = zip.file("META-INF/container.xml");
  if (!containerFile) throw new Error("EPUB-Container fehlt oder ist ungültig.");
  const container = parseXml(await containerFile.async("text"), "EPUB container.xml");
  const rootfile = descendants(container, "rootfile")[0];
  const opfPath = attribute(rootfile, "full-path");
  if (!opfPath) throw new Error("Die EPUB-Paketdatei (OPF) wurde nicht gefunden.");
  const opfEntry = zip.file(opfPath);
  if (!opfEntry) throw new Error("Die EPUB-Paketdatei konnte nicht geöffnet werden.");
  const opf = parseXml(await opfEntry.async("text"), "EPUB package.opf");
  const metadata = descendant(opf, "metadata");
  const title = descendants(metadata || opf, "title")[0]?.textContent?.trim() || safeBaseName(file.name);
  const author = descendants(metadata || opf, "creator")[0]?.textContent?.trim() || "";
  const manifest = new Map<string, { href: string; mediaType: string }>();
  for (const item of descendants(opf, "item")) {
    const id = attribute(item, "id");
    const href = attribute(item, "href");
    if (id && href) manifest.set(id, { href, mediaType: attribute(item, "media-type") });
  }
  const spine = descendant(opf, "spine");
  const spineItems = spine ? descendants(spine, "itemref") : [];
  const contentDocs: { path: string; document: Document }[] = [];
  const warnings: string[] = [];
  for (const itemref of spineItems) {
    if (attribute(itemref, "linear") === "no") continue;
    const item = manifest.get(attribute(itemref, "idref"));
    if (!item || !/xhtml|html/i.test(item.mediaType)) continue;
    const path = resolveZipPath(opfPath, item.href);
    const entry = zip.file(path);
    if (!entry) {
      warnings.push(`Inhaltsdatei fehlt: ${path}`);
      continue;
    }
    const html = await entry.async("text");
    const document = new DOMParser().parseFromString(html, "text/html");
    contentDocs.push({ path, document });
  }
  if (!contentDocs.length) throw new Error("Im EPUB wurde kein lesbarer Buchinhalt gefunden.");

  const assetMap = new Map<string, string>();
  const assets: AssetFile[] = [];
  for (const page of contentDocs) {
    const inlineSvgs = Array.from(page.document.querySelectorAll("svg"));
    for (let svgIndex = 0; svgIndex < inlineSvgs.length; svgIndex += 1) {
      const svg = inlineSvgs[svgIndex];
      const key = `svg:${page.path}:${svgIndex}`;
      const outputPath = `assets/${String(assets.length + 1).padStart(3, "0")}-diagram.svg`;
      const source = new XMLSerializer().serializeToString(svg);
      assets.push({ path: outputPath, blob: new Blob([source], { type: "image/svg+xml" }), mime: "image/svg+xml" });
      svg.setAttribute("data-fileworkspace-svg", outputPath);
      assetMap.set(key, outputPath);
    }
    for (const image of Array.from(page.document.querySelectorAll("img[src]"))) {
      const src = image.getAttribute("src") || "";
      if (!src || src.startsWith("data:")) continue;
      const sourcePath = resolveZipPath(page.path, src);
      if (assetMap.has(sourcePath)) continue;
      const outputPath = `assets/${String(assets.length + 1).padStart(3, "0")}-${safeAssetName(sourcePath)}`;
      const asset = await collectZipAsset(zip, sourcePath, outputPath);
      if (asset) {
        assetMap.set(sourcePath, outputPath);
        assets.push(asset);
      } else {
        warnings.push(`Bild konnte nicht extrahiert werden: ${sourcePath}`);
      }
    }
  }

  const chapters = contentDocs.map((page) => {
    const body = page.document.body || page.document.documentElement;
    const markdown = htmlBodyToMarkdown(body, (src) => {
      if (!src || src.startsWith("data:")) return src;
      return assetMap.get(resolveZipPath(page.path, src)) || "";
    });
    return markdown;
  }).filter(Boolean);
  const body = chapters.join("\n\n---\n\n");
  return {
    title,
    sourceName: file.name,
    markdown: withFrontmatter(title, author, file.name, "EPUB", body),
    assets,
    warnings,
    format: "EPUB"
  };
}

function decodeText(bytes: Uint8Array, encoding: string): string {
  try { return new TextDecoder(encoding).decode(bytes); }
  catch { return new TextDecoder("windows-1252").decode(bytes); }
}

function decompressPalmDoc(input: Uint8Array): Uint8Array {
  const output: number[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const value = input[index];
    if (value === 0 || (value >= 9 && value <= 0x7f)) {
      output.push(value);
    } else if (value >= 1 && value <= 8) {
      const count = value;
      for (let copy = 0; copy < count && index + 1 < input.length; copy += 1) output.push(input[++index]);
    } else if (value >= 0x80 && value <= 0xbf) {
      if (index + 1 >= input.length) break;
      const next = input[++index];
      const distance = ((value & 0x3f) << 5) | (next >> 3);
      const length = (next & 0x07) + 3;
      for (let copy = 0; copy < length; copy += 1) {
        const source = output.length - distance;
        output.push(source >= 0 ? output[source] : 0x20);
      }
    } else {
      output.push(0x20, value ^ 0x80);
    }
  }
  return new Uint8Array(output);
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  return Array.from(bytes.slice(offset, offset + length)).map((value) => String.fromCharCode(value)).join("");
}

async function convertMobi(file: File): Promise<ConvertedDocument> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 100) throw new Error("Die MOBI-Datei ist zu klein oder beschädigt.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const recordCount = view.getUint16(76, false);
  if (!recordCount || 78 + recordCount * 8 > bytes.length) throw new Error("Ungültige Palm-Database-Recordliste.");
  const records: { offset: number; end: number }[] = [];
  for (let index = 0; index < recordCount; index += 1) {
    const offset = view.getUint32(78 + index * 8, false);
    if (offset >= bytes.length) throw new Error("Die MOBI-Recordliste enthält einen ungültigen Offset.");
    records.push({ offset, end: bytes.length });
  }
  records.sort((a, b) => a.offset - b.offset);
  for (let index = 0; index < records.length - 1; index += 1) records[index].end = records[index + 1].offset;
  const first = records[0];
  if (first.end - first.offset < 16) throw new Error("Der MOBI-Textheader ist unvollständig.");
  const compression = view.getUint16(first.offset, false);
  const textLength = view.getUint32(first.offset + 4, false);
  const textRecordCount = view.getUint16(first.offset + 8, false);
  const encryption = view.getUint16(first.offset + 12, false);
  if (encryption !== 0) throw new Error("Diese MOBI-Datei ist verschlüsselt/DRM-geschützt und kann nicht lokal gelesen werden.");
  const mobiHeader = first.offset + 16;
  if (readAscii(bytes, mobiHeader, 4) !== "MOBI") throw new Error("Kein unterstützter MOBI-Header gefunden.");
  const mobiHeaderLength = view.getUint32(mobiHeader + 4, false);
  const encodingCode = view.getUint32(mobiHeader + 12, false);
  const mobiVersion = mobiHeaderLength >= 24 ? view.getUint32(mobiHeader + 20, false) : 0;
  if (compression !== 1 && compression !== 2) {
    if (compression === 17480) throw new Error("Diese MOBI-Datei nutzt HUFF/CDIC-Kompression. Dieser MOBI-Untertyp wird vom lokalen Parser noch nicht unterstützt.");
    throw new Error(`Nicht unterstützte MOBI-Kompression (${compression}).`);
  }
  if (textRecordCount < 1 || textRecordCount + 1 > records.length) throw new Error("Die MOBI-Datei enthält keine vollständige Text-Recordliste.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (let index = 1; index <= textRecordCount; index += 1) {
    const record = records[index];
    const data = bytes.slice(record.offset, record.end);
    const chunk = compression === 2 ? decompressPalmDoc(data) : data;
    chunks.push(chunk);
    total += chunk.length;
  }
  const joined = new Uint8Array(Math.min(total, textLength || total));
  let position = 0;
  for (const chunk of chunks) {
    if (position >= joined.length) break;
    const count = Math.min(chunk.length, joined.length - position);
    joined.set(chunk.subarray(0, count), position);
    position += count;
  }
  const encoding = encodingCode === 65001 ? "utf-8" : "windows-1252";
  const raw = decodeText(joined, encoding).replace(/\u0000/g, "");
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  let title = titleMatch?.[1]?.replace(/<[^>]+>/g, "").trim() || safeBaseName(file.name);
  let author = "";
  const exthStart = mobiHeader + mobiHeaderLength;
  if (mobiHeaderLength > 0 && exthStart + 12 <= first.end && readAscii(bytes, exthStart, 4) === "EXTH") {
    const exthLength = view.getUint32(exthStart + 4, false);
    const exthCount = view.getUint32(exthStart + 8, false);
    let cursor = exthStart + 12;
    for (let index = 0; index < exthCount && cursor + 8 <= Math.min(first.end, exthStart + exthLength); index += 1) {
      const type = view.getUint32(cursor, false);
      const length = view.getUint32(cursor + 4, false);
      if (length < 8 || cursor + length > first.end) break;
      const value = decodeText(bytes.slice(cursor + 8, cursor + length), encoding).replace(/\u0000/g, "").trim();
      if (type === 100 && !author) author = value;
      if (type === 503 && value) title = value;
      cursor += length;
    }
  }
  const html = /<html|<body|<p[\s>]/i.test(raw) ? raw : `<html><body>${raw.split(/\n{2,}/).map((paragraph) => `<p>${escapeHtml(paragraph.trim())}</p>`).join("")}</body></html>`;
  const document = new DOMParser().parseFromString(html, "text/html");
  const bodyElement = document.body || document.documentElement;
  const markdownBody = htmlBodyToMarkdown(bodyElement, () => "");
  const warnings: string[] = [];
  if (mobiVersion >= 8) warnings.push("Die Datei enthält einen neueren MOBI/KF8-Header. Der extrahierte Text stammt aus den zugänglichen PalmDOC-Textrecords; komplexe KF8-Layouts und eingebettete MOBI-Bilder werden nicht rekonstruiert.");
  warnings.push("MOBI-Bilder und manche Kindle-spezifischen Layoutinformationen sind im lokalen Parser nicht enthalten.");
  return {
    title,
    sourceName: file.name,
    markdown: withFrontmatter(title, author, file.name, "MOBI", markdownBody),
    assets: [],
    warnings,
    format: "MOBI"
  };
}

function getWordAttribute(element: Element | null | undefined, name: string): string {
  return attribute(element, name, WORD_NS) || attribute(element, name, REL_NS);
}

function parseWordRelationships(document: Document): WordContext["relationships"] {
  const map = new Map<string, { target: string; type: string; external: boolean }>();
  for (const relationship of descendants(document, "relationship")) {
    const id = attribute(relationship, "id");
    if (!id) continue;
    map.set(id, {
      target: attribute(relationship, "target"),
      type: attribute(relationship, "type"),
      external: attribute(relationship, "targetmode").toLowerCase() === "external"
    });
  }
  return map;
}

function parseWordNumbering(document: Document | null): Map<string, { ordered: boolean; level: number }> {
  const map = new Map<string, { ordered: boolean; level: number }>();
  if (!document) return map;
  const abstract = new Map<string, Map<string, boolean>>();
  for (const abstractNum of descendants(document, "abstractnum")) {
    const abstractId = getWordAttribute(abstractNum, "abstractnumid");
    const levels = new Map<string, boolean>();
    for (const level of directChildren(abstractNum).filter((child) => localName(child) === "lvl")) {
      const index = getWordAttribute(level, "ilvl") || "0";
      const format = getWordAttribute(directChild(level, "numfmt"), "val");
      levels.set(index, format !== "bullet");
    }
    abstract.set(abstractId, levels);
  }
  for (const num of descendants(document, "num")) {
    const numId = getWordAttribute(num, "numid");
    const abstractId = getWordAttribute(directChild(num, "abstractnumid"), "val");
    const levels = abstract.get(abstractId);
    if (!numId || !levels) continue;
    for (const [level, ordered] of levels) map.set(`${numId}:${level}`, { ordered, level: Number(level) || 0 });
  }
  return map;
}

function wordRunText(run: Element, context: WordContext): string {
  let value = "";
  for (const child of Array.from(run.childNodes)) {
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const element = child as Element;
    const tag = localName(element);
    if (tag === "t" || tag === "deltext" || tag === "instrtext") value += element.textContent || "";
    else if (tag === "tab") value += "    ";
    else if (tag === "br" || tag === "cr") value += "  \n";
    else if (tag === "footnotereference" || tag === "endnotereference") value += `[^${getWordAttribute(element, "id")}]`;
    else if (tag === "drawing" || tag === "pict") {
      const blip = descendant(element, "blip");
      const relId = attribute(blip, "embed", REL_NS) || attribute(blip, "id", REL_NS);
      const imagePath = context.imagePaths.get(relId);
      if (imagePath) {
        const docPr = descendant(element, "docpr");
        const alt = attribute(docPr, "descr") || attribute(docPr, "title") || "Image";
        value += `![${alt}](${imagePath})`;
      }
    }
  }
  const properties = directChild(run, "rpr");
  const boldValue = getWordAttribute(directChild(properties, "b"), "val").toLowerCase();
  const italicValue = getWordAttribute(directChild(properties, "i"), "val").toLowerCase();
  const bold = !!directChild(properties, "b") && !["0", "false", "off"].includes(boldValue);
  const italic = !!directChild(properties, "i") && !["0", "false", "off"].includes(italicValue);
  const verticalAlign = getWordAttribute(directChild(properties, "vertalign"), "val").toLowerCase();
  if (bold && value.trim()) value = `**${value}**`;
  if (italic && value.trim()) value = `*${value}*`;
  if (verticalAlign === "superscript" && value.trim()) value = `<sup>${value}</sup>`;
  if (verticalAlign === "subscript" && value.trim()) value = `<sub>${value}</sub>`;
  return value;
}

function wordInline(node: Element, context: WordContext): string {
  let value = "";
  for (const child of Array.from(node.children)) {
    const tag = localName(child);
    if (tag === "r") value += wordRunText(child, context);
    else if (tag === "hyperlink") {
      const relId = attribute(child, "id", REL_NS);
      const relationship = context.relationships.get(relId);
      const label = wordInline(child, context);
      value += relationship?.target ? `[${label || relationship.target}](${relationship.target})` : label;
    } else if (["sdt", "sdtcontent", "smarttag", "customxml", "ins", "del"].includes(tag)) value += wordInline(child, context);
  }
  return value.replace(/[ \t]+/g, " ").trim();
}

function wordParagraph(paragraph: Element, context: WordContext, styleNames: Map<string, string>): { markdown: string; list?: { ordered: boolean; level: number } } {
  const properties = directChild(paragraph, "ppr");
  const styleId = getWordAttribute(directChild(properties, "pstyle"), "val");
  const styleName = `${styleId} ${styleNames.get(styleId) || ""}`;
  const heading = styleName.match(/heading\s*([1-6])/i);
  const isTitle = /\btitle\b/i.test(styleName) && !heading;
  let text = wordInline(paragraph, context).trim();
  if (!text) return { markdown: "" };
  if (heading) text = `${"#".repeat(Number(heading[1]))} ${text}`;
  else if (isTitle) text = `# ${text}`;
  const numPr = directChild(properties, "numpr");
  if (numPr) {
    const numId = getWordAttribute(directChild(numPr, "numid"), "val");
    const level = getWordAttribute(directChild(numPr, "ilvl"), "val") || "0";
    const list = context.numbering.get(`${numId}:${level}`) || { ordered: false, level: Number(level) || 0 };
    return { markdown: `${"  ".repeat(Math.min(list.level, 5))}${list.ordered ? "1." : "-"} ${text}`, list };
  }
  return { markdown: text };
}

function wordTable(table: Element, context: WordContext, styleNames: Map<string, string>): string {
  const rows = directChildren(table).filter((child) => localName(child) === "tr");
  const values = rows.map((row) => directChildren(row).filter((child) => localName(child) === "tc").map((cell) => {
    const parts = directChildren(cell).map((child) => {
      if (localName(child) === "p") return wordParagraph(child, context, styleNames).markdown;
      if (localName(child) === "tbl") return wordTable(child, context, styleNames);
      return "";
    }).filter(Boolean);
    return escapeMarkdownCell(parts.join("<br>"));
  }));
  if (!values.length) return "";
  const width = Math.max(1, ...values.map((row) => row.length));
  const normalized = values.map((row) => Array.from({ length: width }, (_, index) => row[index] || ""));
  return [`| ${normalized[0].join(" | ")} |`, `| ${Array.from({ length: width }, () => "---").join(" | ")} |`, ...normalized.slice(1).map((row) => `| ${row.join(" | ")} |`)].join("\n");
}

async function convertDocx(file: File): Promise<ConvertedDocument> {
  const zip = await JSZip.loadAsync(file);
  const documentEntry = zip.file("word/document.xml");
  if (!documentEntry) throw new Error("DOCX enthält keine word/document.xml-Datei.");
  const document = parseXml(await documentEntry.async("text"), "Word document.xml");
  const relEntry = zip.file("word/_rels/document.xml.rels");
  const relationships = relEntry ? parseWordRelationships(parseXml(await relEntry.async("text"), "Word relationships")) : new Map();
  const styleEntry = zip.file("word/styles.xml");
  const styleNames = new Map<string, string>();
  if (styleEntry) {
    const styles = parseXml(await styleEntry.async("text"), "Word styles");
    for (const style of descendants(styles, "style")) {
      const id = getWordAttribute(style, "styleid");
      const name = getWordAttribute(directChild(style, "name"), "val");
      if (id) styleNames.set(id, name);
    }
  }
  const numberingEntry = zip.file("word/numbering.xml");
  const numbering = parseWordNumbering(numberingEntry ? parseXml(await numberingEntry.async("text"), "Word numbering") : null);
  const imagePaths = new Map<string, string>();
  const assets: AssetFile[] = [];
  for (const [id, relationship] of relationships) {
    if (!/\/image$/i.test(relationship.type) || relationship.external) continue;
    const sourcePath = resolveZipPath("word/document.xml", relationship.target);
    const outputPath = `assets/${String(assets.length + 1).padStart(3, "0")}-${safeAssetName(sourcePath)}`;
    const asset = await collectZipAsset(zip, sourcePath, outputPath);
    if (asset) {
      imagePaths.set(id, outputPath);
      assets.push(asset);
    }
  }
  const context: WordContext = { relationships, imagePaths, numbering };
  const body = descendant(document, "body");
  if (!body) throw new Error("DOCX enthält keinen Dokumentkörper.");
  const blocks: string[] = [];
  for (const child of directChildren(body)) {
    if (localName(child) === "p") {
      const result = wordParagraph(child, context, styleNames);
      if (result.markdown) blocks.push(result.markdown);
    } else if (localName(child) === "tbl") {
      const table = wordTable(child, context, styleNames);
      if (table) blocks.push(table);
    }
  }
  const coreEntry = zip.file("docProps/core.xml");
  let title = safeBaseName(file.name);
  let author = "";
  if (coreEntry) {
    const core = parseXml(await coreEntry.async("text"), "Word core properties");
    title = descendants(core, "title")[0]?.textContent?.trim() || title;
    author = descendants(core, "creator")[0]?.textContent?.trim() || "";
  }
  const footnotesEntry = zip.file("word/footnotes.xml");
  if (footnotesEntry) {
    const footnotes = parseXml(await footnotesEntry.async("text"), "Word footnotes");
    const definitions = descendants(footnotes, "footnote").map((footnote) => {
      const id = getWordAttribute(footnote, "id");
      if (!id || id.startsWith("-") || id === "0") return "";
      const text = directChildren(footnote).filter((child) => localName(child) === "p").map((paragraph) => wordParagraph(paragraph, context, styleNames).markdown).filter(Boolean).join(" ");
      return text ? `[^${id}]: ${text}` : "";
    }).filter(Boolean);
    if (definitions.length) blocks.push(`## Fußnoten\n\n${definitions.join("\n")}`);
  }
  const endnotesEntry = zip.file("word/endnotes.xml");
  if (endnotesEntry) {
    const endnotes = parseXml(await endnotesEntry.async("text"), "Word endnotes");
    const definitions = descendants(endnotes, "endnote").map((endnote) => {
      const id = getWordAttribute(endnote, "id");
      if (!id || id.startsWith("-") || id === "0") return "";
      const text = directChildren(endnote).filter((child) => localName(child) === "p").map((paragraph) => wordParagraph(paragraph, context, styleNames).markdown).filter(Boolean).join(" ");
      return text ? `[^${id}]: ${text}` : "";
    }).filter(Boolean);
    if (definitions.length) blocks.push(`## Endnoten\n\n${definitions.join("\n")}`);
  }
  return {
    title,
    sourceName: file.name,
    markdown: withFrontmatter(title, author, file.name, "DOCX", blocks.join("\n\n")),
    assets,
    warnings: [],
    format: "DOCX"
  };
}

type OdtTextStyle = { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean };

function parseOdtTextStyles(documents: Document[]): Map<string, OdtTextStyle> {
  const styles = new Map<string, OdtTextStyle>();
  const foNamespace = "urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0";
  for (const document of documents) {
    for (const style of descendants(document, "style")) {
      const name = attribute(style, "name");
      const properties = descendant(style, "text-properties");
      if (!name || !properties) continue;
      const weight = (attribute(properties, "font-weight", foNamespace) || attribute(properties, "font-weight")).toLowerCase();
      const fontStyle = (attribute(properties, "font-style", foNamespace) || attribute(properties, "font-style")).toLowerCase();
      const underline = (attribute(properties, "text-underline-style", foNamespace) || attribute(properties, "text-underline-style")).toLowerCase();
      const strike = (attribute(properties, "text-line-through-style", foNamespace) || attribute(properties, "text-line-through-style")).toLowerCase();
      styles.set(name, { bold: weight === "bold" || Number(weight) >= 600, italic: fontStyle === "italic" || fontStyle === "oblique", underline: !!underline && underline !== "none", strike: !!strike && strike !== "none" });
    }
  }
  return styles;
}

function odtInline(node: Node, imagePaths: Map<string, string>, styles: Map<string, OdtTextStyle>): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent || "";
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as Element;
  const tag = localName(element);
  const children = () => Array.from(element.childNodes).map((child) => odtInline(child, imagePaths, styles)).join("");
  if (tag === "s") return " ".repeat(Math.max(1, Number(attribute(element, "c")) || 1));
  if (tag === "tab") return "    ";
  if (tag === "line-break") return "  \n";
  if (tag === "image") {
    const href = attribute(element, "href", XLINK_NS) || attribute(element, "href");
    const path = imagePaths.get(href);
    return path ? `![Image](${path})` : "";
  }
  if (tag === "a") {
    const href = attribute(element, "href", XLINK_NS) || attribute(element, "href");
    const text = children().trim();
    return href ? `[${text || href}](${href})` : text;
  }
  if (tag === "span") {
    const text = children();
    const style = styles.get(attribute(element, "style-name"));
    if (!style || !text.trim()) return text;
    let value = text;
    if (style.bold) value = `**${value}**`;
    if (style.italic) value = `*${value}*`;
    if (style.underline) value = `<u>${value}</u>`;
    if (style.strike) value = `~~${value}~~`;
    return value;
  }
  return children();
}

function odtBlocks(element: Element, imagePaths: Map<string, string>, styles: Map<string, OdtTextStyle>): string[] {
  const blocks: string[] = [];
  for (const child of directChildren(element)) {
    const tag = localName(child);
    if (tag === "h") {
      const level = Math.min(6, Math.max(1, Number(attribute(child, "outline-level")) || 1));
      const text = odtInline(child, imagePaths, styles).trim();
      if (text) blocks.push(`${"#".repeat(level)} ${text}`);
    } else if (tag === "p") {
      const text = odtInline(child, imagePaths, styles).trim();
      if (text) blocks.push(text);
    } else if (tag === "list") {
      const items = directChildren(child).filter((item) => localName(item) === "list-item").map((item) => {
        const parts = odtBlocks(item, imagePaths, styles);
        return parts.map((part) => `- ${part.replace(/\n/g, "\n  ")}`).join("\n");
      }).filter(Boolean);
      if (items.length) blocks.push(items.join("\n"));
    } else if (tag === "table") {
      const rows = descendants(child, "table-row").map((row) => directChildren(row).filter((cell) => ["table-cell", "covered-table-cell"].includes(localName(cell))).map((cell) => escapeMarkdownCell(odtBlocks(cell, imagePaths, styles).join("<br>"))));
      if (rows.length) {
        const width = Math.max(1, ...rows.map((row) => row.length));
        const normalized = rows.map((row) => Array.from({ length: width }, (_, index) => row[index] || ""));
        blocks.push([`| ${normalized[0].join(" | ")} |`, `| ${Array.from({ length: width }, () => "---").join(" | ")} |`, ...normalized.slice(1).map((row) => `| ${row.join(" | ")} |`)].join("\n"));
      }
    } else if (["section", "text", "body"].includes(tag)) {
      blocks.push(...odtBlocks(child, imagePaths, styles));
    }
  }
  return blocks.filter(Boolean);
}

async function convertOdt(file: File): Promise<ConvertedDocument> {
  const zip = await JSZip.loadAsync(file);
  const contentEntry = zip.file("content.xml");
  if (!contentEntry) throw new Error("ODT enthält keine content.xml-Datei.");
  const content = parseXml(await contentEntry.async("text"), "ODT content.xml");
  const imagePaths = new Map<string, string>();
  const assets: AssetFile[] = [];
  const stylesEntry = zip.file("styles.xml");
  const styleDocuments = [content];
  if (stylesEntry) styleDocuments.push(parseXml(await stylesEntry.async("text"), "ODT styles.xml"));
  const textStyles = parseOdtTextStyles(styleDocuments);
  for (const image of descendants(content, "image")) {
    const href = attribute(image, "href", XLINK_NS) || attribute(image, "href");
    if (!href || imagePaths.has(href)) continue;
    const outputPath = `assets/${String(assets.length + 1).padStart(3, "0")}-${safeAssetName(href)}`;
    const asset = await collectZipAsset(zip, normalizeZipPath(href), outputPath);
    if (asset) {
      imagePaths.set(href, outputPath);
      assets.push(asset);
    }
  }
  const body = descendant(content, "body");
  const textBody = body ? descendant(body, "text") : null;
  if (!textBody) throw new Error("ODT-Dokumentkörper konnte nicht gefunden werden.");
  const blocks = odtBlocks(textBody, imagePaths, textStyles);
  const metaEntry = zip.file("meta.xml");
  let title = safeBaseName(file.name);
  let author = "";
  if (metaEntry) {
    const meta = parseXml(await metaEntry.async("text"), "ODT meta.xml");
    title = descendants(meta, "title")[0]?.textContent?.trim() || title;
    author = descendants(meta, "initial-creator")[0]?.textContent?.trim() || descendants(meta, "creator")[0]?.textContent?.trim() || "";
  }
  return {
    title,
    sourceName: file.name,
    markdown: withFrontmatter(title, author, file.name, "ODT", blocks.join("\n\n")),
    assets,
    warnings: [],
    format: "ODT"
  };
}

async function convertEbookOrOfficeFile(file: File): Promise<ConvertedDocument> {
  const extension = fileExtension(file.name);
  if (extension === "epub") return convertEpub(file);
  if (["mobi", "azw", "azw3"].includes(extension)) return convertMobi(file);
  if (extension === "docx") return convertDocx(file);
  if (extension === "odt") return convertOdt(file);
  throw new Error(`Dateiformat .${extension} wird nicht unterstützt.`);
}

// Reuse existing ebook/Office extraction for the standalone Token Counter.
export async function extractOfficeTokenText(file: File): Promise<{text: string; warnings: string[]}> {
  const result = await convertEbookOrOfficeFile(file);
  return {text: markdownForPlainText(result.markdown), warnings: result.warnings};
}

function inlineMarkdownToHtml(source: string, assetUrls: Map<string, string>): string {
  const escaped: string[] = [];
  let value = escapeHtml(source).replace(/\\([\\`*_{}\[\]()#+.=!<>|~\-])/g, (_match, character: string) => `\u0000${escaped.push(character) - 1}\u0000`);
  value = value.replace(/&lt;(\/?)(u|sup|sub)&gt;/gi, "<$1$2>").replace(/&lt;br\s*\/?&gt;/gi, "<br>");
  value = value.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_match, alt: string, path: string) => {
    const src = assetUrls.get(path) || "";
    return src ? `<img src="${src}" alt="${alt}" />` : `<span class="missing-image">[${alt}]</span>`;
  });
  value = value.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label: string, href: string) => {
    const safeHref = /^(https?:|mailto:|#)/i.test(href) ? href : "#";
    return `<a href="${safeHref}">${label}</a>`;
  });
  value = value.replace(/`([^`]+)`/g, "<code>$1</code>");
  value = value.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  value = value.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  value = value.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  value = value.replace(/\u0000(\d+)\u0000/g, (_match, index: string) => escapeHtml(escaped[Number(index)] || ""));
  return value;
}

function markdownToHtml(markdown: string, assetUrls: Map<string, string>): string {
  const source = markdown.replace(/^---\n[\s\S]*?\n---\n*/m, "").replace(/\r/g, "");
  const lines = source.split("\n");
  const output: string[] = [];
  let paragraph: string[] = [];
  let listType: "ul" | "ol" | null = null;
  let code: string[] | null = null;
  const flushParagraph = () => {
    if (paragraph.length) output.push(`<p>${inlineMarkdownToHtml(paragraph.join(" "), assetUrls)}</p>`);
    paragraph = [];
  };
  const closeList = () => {
    if (listType) output.push(`</${listType}>`);
    listType = null;
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim().startsWith("```")) {
      flushParagraph(); closeList();
      if (code) {
        output.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
        code = null;
      } else code = [];
      continue;
    }
    if (code) { code.push(line); continue; }
    const trimmed = line.trim();
    if (/^<!--\s*source-page:\s*\d+\s*-->$/i.test(trimmed)) continue;
    if (!trimmed) { flushParagraph(); closeList(); continue; }
    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flushParagraph(); closeList();
      const level = heading[1].length;
      output.push(`<h${level}>${inlineMarkdownToHtml(heading[2], assetUrls)}</h${level}>`);
      continue;
    }
    if (/^(---|\*\*\*)$/.test(trimmed)) { flushParagraph(); closeList(); output.push("<hr>"); continue; }
    if (trimmed.startsWith("> ")) { flushParagraph(); closeList(); output.push(`<blockquote><p>${inlineMarkdownToHtml(trimmed.slice(2), assetUrls)}</p></blockquote>`); continue; }
    const list = trimmed.match(/^([-*+] |\d+[.)] )(.*)$/);
    if (list) {
      flushParagraph();
      const nextType = /^\d/.test(list[1]) ? "ol" : "ul";
      if (listType !== nextType) { closeList(); output.push(`<${nextType}>`); listType = nextType; }
      output.push(`<li>${inlineMarkdownToHtml(list[2], assetUrls)}</li>`);
      continue;
    }
    if (trimmed.startsWith("|")) {
      flushParagraph(); closeList();
      const tableLines = [trimmed];
      while (index + 1 < lines.length && lines[index + 1].trim().startsWith("|")) {
        index += 1;
        tableLines.push(lines[index].trim());
      }
      const rows = tableLines.map((row) => row.replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim()));
      const isSeparator = (row: string[]) => row.length > 0 && row.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s/g, "")));
      const header = rows[0] || [];
      const bodyRows = rows.slice(1).filter((row) => !isSeparator(row));
      const renderRow = (row: string[]) => `<tr>${Array.from({ length: Math.max(header.length, row.length) }, (_, cellIndex) => `<td>${inlineMarkdownToHtml(row[cellIndex] || "", assetUrls)}</td>`).join("")}</tr>`;
      output.push(`<table><thead>${renderRow(header).replace(/<td>/g, "<th>").replace(/<\/td>/g, "</th>")}</thead><tbody>${bodyRows.map(renderRow).join("")}</tbody></table>`);
      continue;
    }
    closeList();
    paragraph.push(trimmed);
  }
  flushParagraph(); closeList();
  if (code) output.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
  return output.join("\n");
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return `data:${blob.type || "application/octet-stream"};base64,${btoa(binary)}`;
}

async function buildPrintHtml(documents: ConvertedDocument[]): Promise<string> {
  const sections: string[] = [];
  for (const document of documents) {
    const assetUrls = new Map<string, string>();
    for (const asset of document.assets) assetUrls.set(asset.path, await blobToDataUrl(asset.blob));
    const content = markdownToHtml(document.markdown, assetUrls);
    sections.push(`<section class="book"><header><p class="source">${escapeHtml(document.format)} · ${escapeHtml(document.sourceName)}</p><h1>${escapeHtml(document.title)}</h1></header><main>${content}</main></section>`);
  }
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FileWorkspace – PDF Export</title><style>
    @page{size:A4;margin:18mm 17mm}*{box-sizing:border-box}html{background:#fff}body{margin:0;color:#17191d;font:11pt/1.58 Georgia,"Times New Roman",serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}.book{max-width:780px;margin:0 auto;padding:0 0 36px}.book+.book{break-before:page}.source{font:8pt/1.4 Arial,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#64748b}h1,h2,h3,h4,h5,h6{font-family:Arial,sans-serif;line-height:1.2;break-after:avoid-page;color:#141820}h1{font-size:26pt;letter-spacing:-.04em;margin:0 0 25pt;padding-bottom:13pt;border-bottom:1px solid #dfe3e8}h2{font-size:18pt;margin:25pt 0 9pt}h3{font-size:14pt;margin:20pt 0 8pt}h4,h5,h6{font-size:12pt;margin:16pt 0 6pt}p{margin:0 0 9pt;orphans:3;widows:3}ul,ol{padding-left:22pt;margin:5pt 0 12pt}li{margin:0 0 4pt}blockquote{margin:12pt 0;padding:2pt 0 2pt 12pt;border-left:2px solid #aeb8c6;color:#4b5563}table{width:100%;border-collapse:collapse;margin:12pt 0;font:9pt/1.45 Arial,sans-serif;break-inside:auto}th,td{border:1px solid #d7dce3;padding:6pt;text-align:left;vertical-align:top}th{background:#f1f3f6}pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:10pt;background:#f4f5f7;border:1px solid #e1e4e9;font:8.5pt/1.5 monospace}code{font:9pt monospace;background:#f1f3f6;padding:1pt 3pt}img{display:block;max-width:100%;max-height:230mm;object-fit:contain;margin:12pt auto;break-inside:avoid}a{color:#315efb;text-decoration:underline}hr{border:0;border-top:1px solid #dfe3e8;margin:18pt 0}.missing-image{color:#64748b;font-style:italic}@media screen{body{background:#eef1f5;padding:30px 16px}.book{background:#fff;max-width:820px;min-height:1000px;padding:58px 68px;margin:0 auto 24px;box-shadow:0 8px 32px rgba(20,30,50,.09);border:1px solid #e1e5eb}.book+.book{break-before:auto}}@media print{body{background:#fff}.book{max-width:none;padding:0;margin:0;box-shadow:none;border:0}}
  </style></head><body>${sections.join("\n")}</body></html>`;
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}


function formatForFile(file: File): string {
  const format = getInputFormat(file.name, file.type).toUpperCase();
  const labels: Record<string, string> = {
    PDF: "PDF document", EPUB: "EPUB ebook", MOBI: "Kindle MOBI", AZW: "Kindle AZW", AZW3: "Kindle AZW3",
    DOCX: "Word document", ODT: "OpenDocument text", MD: "Markdown document", MARKDOWN: "Markdown document",
    TXT: "Plain text", HTML: "HTML document", HTM: "HTML document", XLSX: "Excel workbook", CSV: "CSV table",
    TSV: "Tab-separated table", JSON: "JSON data", JSONL: "JSON Lines", YAML: "YAML data", YML: "YAML data"
  };
  return labels[format] || `${format} file`;
}


function tableCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

async function tablesToMarkdown(tables: Table[], sourceName: string, headers: boolean): Promise<string> {
  const exports = await exportTables(tables, "md", headers, safeBaseName(sourceName));
  return tables.map((table, index) => {
    const body = exports[index]?.data;
    return `## ${table.name}\n\n${typeof body === "string" ? body : ""}`;
  }).join("\n\n");
}

function tablesToPlainText(tables: Table[]): string {
  return tables.map((table) => `${table.name}\n${table.rows.map((row) => row.map(tableCell).join("\t")).join("\n")}`).join("\n\n");
}

function stripFrontmatter(markdown: string): string {
  return markdown.replace(/^\uFEFF?---\s*\r?\n[\s\S]*?\r?\n---\s*(?:\r?\n|$)/, "");
}

function uniqueFolderName(file: File, index: number): string {
  return `${safeBaseName(file.name)}-${String(index + 1).padStart(2, "0")}`;
}

function fileKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

type ConverterSettings = {
  pageMarkers: boolean;
  detectHeadings: boolean;
  joinHyphenation: boolean;
  ocrEnabled: boolean;
  ocrLang: string;
  dataHeaders: boolean;
  markdownTableKeys: string[];
};
type OutputArtifact = { path: string; blob: Blob };

async function convertFile(file: File, settings: ConverterSettings, onPage: (page: number, total: number) => void): Promise<ConvertedDocument> {
  const extension = getInputFormat(file.name, file.type);
  const title = safeBaseName(file.name).replace(/[-_]+/g, " ");

  if (extension === "pdf") {
    let worker: any;
    try {
      const ocrPage = settings.ocrEnabled ? async (page: any) => {
        const { createOcr, renderPdfPage } = await import("../lib/ocr");
        worker ??= await createOcr(settings.ocrLang.split("+"), () => undefined);
        const canvas = await renderPdfPage(page);
        try { return (await worker.recognize(canvas)).data.text; }
        finally { canvas.width = 0; canvas.height = 0; }
      } : undefined;
      const result = await convertPdf(file, {
        pageMarkers: settings.pageMarkers,
        detectHeadings: settings.detectHeadings,
        joinHyphenation: settings.joinHyphenation,
        ocrPage,
      }, onPage);
      return {
        title: result.title,
        sourceName: file.name,
        markdown: result.markdown,
        plainText: markdownForPlainText(result.markdown),
        assets: [],
        warnings: [...result.warnings, "Embedded PDF images and diagrams are not extracted. OCR recognizes text on pages without an extractable text layer only."],
        format: "PDF",
      };
    } finally {
      if (worker) await worker.terminate();
    }
  }

  if (isStructuredDataInput(file.name) || settings.markdownTableKeys.includes(fileKey(file))) {
    const tables = await readTables(file);
    const markdown = await tablesToMarkdown(tables, file.name, settings.dataHeaders);
    return {
      title,
      sourceName: file.name,
      markdown: withFrontmatter(title, "", file.name, extension.toUpperCase(), markdown),
      plainText: tablesToPlainText(tables),
      assets: [],
      warnings: ["Tabular data is exported as values. Original spreadsheet formatting, charts and formulas are not preserved."],
      format: extension.toUpperCase(),
      tables,
    };
  }

  if (extension === "md" || extension === "markdown") {
    const decoded = decodeFileText(new Uint8Array(await file.arrayBuffer()));
    return {
      title,
      sourceName: file.name,
      markdown: decoded.text,
      plainText: markdownForPlainText(decoded.text),
      assets: [],
      warnings: [...(decoded.warning ? [decoded.warning] : []), ...( /!\[[^\]]*\]\([^)]+\)/.test(decoded.text) ? ["Markdown image links are preserved as references, but linked image files are not automatically bundled."] : [])],
      format: "MD",
    };
  }

  if (extension === "txt") {
    const decoded = decodeFileText(new Uint8Array(await file.arrayBuffer()));
    const body = plainTextForMarkdown(decoded.text);
    return {
      title,
      sourceName: file.name,
      markdown: withFrontmatter(title, "", file.name, "TXT", body),
      plainText: decoded.text,
      assets: [],
      warnings: ["Plain text has no semantic heading or formatting information. No headings were inferred.", ...(decoded.warning ? [decoded.warning] : [])],
      format: "TXT",
    };
  }

  if (extension === "html" || extension === "htm") {
    const decoded = decodeFileText(new Uint8Array(await file.arrayBuffer()));
    const parsed = new DOMParser().parseFromString(decoded.text, "text/html");
    const body = parsed.body || parsed.documentElement;
    const markdownBody = htmlBodyToMarkdown(body, (src) => /^(?:https?:|data:image\/)/i.test(src) ? src : "");
    const warnings = ["HTML was reconstructed as Markdown; CSS layout and scripts are not retained."];
    if (body.querySelector("img[src^='http'], img[src^='data:image']")) warnings.push("External or data-URL images are referenced in Markdown but are not bundled as local assets.");
    if (decoded.warning) warnings.push(decoded.warning);
    return {
      title: parsed.title?.trim() || title,
      sourceName: file.name,
      markdown: withFrontmatter(parsed.title?.trim() || title, "", file.name, "HTML", markdownBody),
      plainText: markdownForPlainText(markdownBody),
      assets: [],
      warnings,
      format: "HTML",
    };
  }

  return convertEbookOrOfficeFile(file);
}

function buildDocumentRecord(document: ConvertedDocument) {
  return {
    title: document.title,
    source_file: document.sourceName,
    source_format: document.format,
    content_markdown: document.markdown,
    content_text: document.plainText ?? markdownForPlainText(document.markdown),
    warnings: document.warnings,
  };
}

async function addArtifactsForFormat(
  file: File,
  document: ConvertedDocument,
  format: OutputFormat,
  folder: string,
  artifacts: OutputArtifact[],
  dataHeaders: boolean,
): Promise<ConvertedDocument[]> {
  const base = safeBaseName(file.name);
  const mimeByFormat: Record<string, string> = {
    md: "text/markdown;charset=utf-8", txt: "text/plain;charset=utf-8", html: "text/html;charset=utf-8",
    json: "application/json;charset=utf-8", jsonl: "application/x-ndjson;charset=utf-8", yaml: "application/yaml;charset=utf-8",
    csv: "text/csv;charset=utf-8", tsv: "text/tab-separated-values;charset=utf-8",
  };

  if (sameFormatOutput(file.name, format)) {
    artifacts.push({ path: `${format.toUpperCase()}/${folder}/${file.name}`, blob: file });
    return [];
  }

  if (format === "pdf") return [document];
  if (format === "md") {
    artifacts.push({ path: `MD/${folder}/${base}.md`, blob: new Blob([document.markdown], { type: mimeByFormat.md }) });
    for (const asset of document.assets) artifacts.push({ path: `MD/${folder}/${asset.path}`, blob: asset.blob });
    return [];
  }
  if (format === "txt") {
    const text = document.plainText ?? markdownForPlainText(stripFrontmatter(document.markdown));
    artifacts.push({ path: `TXT/${folder}/${base}.txt`, blob: new Blob([text], { type: mimeByFormat.txt }) });
    return [];
  }
  if (format === "html") {
    const html = await buildPrintHtml([document]);
    artifacts.push({ path: `HTML/${folder}/${base}.html`, blob: new Blob([html], { type: mimeByFormat.html }) });
    return [];
  }

  if (["csv", "tsv", "xlsx", "json", "jsonl", "yaml"].includes(format)) {
    if (document.tables) {
      const exports = await exportTables(document.tables, format, dataHeaders, base);
      for (const item of exports) {
        const blob = item.data instanceof Blob ? item.data : new Blob([item.data], { type: mimeByFormat[format] || "application/octet-stream" });
        artifacts.push({ path: `${format.toUpperCase()}/${folder}/${item.name}`, blob });
      }
      return [];
    }
    const record = buildDocumentRecord(document);
    let content = "";
    if (format === "json") content = JSON.stringify(record, null, 2);
    else if (format === "jsonl") content = JSON.stringify(record);
    else if (format === "yaml") {
      const { stringify } = await import("yaml");
      content = stringify(record);
    } else throw new Error(`${format.toUpperCase()} export requires tabular input.`);
    artifacts.push({ path: `${format.toUpperCase()}/${base}.${format}`, blob: new Blob([content], { type: mimeByFormat[format] }) });
    return [];
  }
  throw new Error(`Unsupported output format: ${format}`);
}

async function downloadArtifacts(artifacts: OutputArtifact[]) {
  if (!artifacts.length) return "";
  if (artifacts.length === 1) {
    const item = artifacts[0];
    downloadBlob(item.blob, item.path.split("/").pop() || "converted-file");
    return "One converted file was downloaded.";
  }
  const zip = new JSZip();
  for (const item of artifacts) zip.file(item.path, item.blob);
  const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
  downloadBlob(blob, "fileworkspace-converted-files.zip");
  return `${artifacts.length} output files were packaged into a ZIP archive.`;
}

const outputOptions: { value: OutputFormat; short: string; description: string }[] = [
  { value: "pdf", short: "PDF", description: "Direct PDF download" },
  { value: "md", short: "MD", description: "Structured Markdown" },
  { value: "txt", short: "TXT", description: "Plain text" },
  { value: "html", short: "HTML", description: "Standalone HTML" },
  { value: "json", short: "JSON", description: "Structured records" },
  { value: "jsonl", short: "JSONL", description: "One record per line" },
  { value: "yaml", short: "YAML", description: "Structured YAML" },
  { value: "csv", short: "CSV", description: "Comma-separated data" },
  { value: "tsv", short: "TSV", description: "Tab-separated data" },
  { value: "xlsx", short: "XLSX", description: "Excel workbook" },
];

export default function ConvertPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [markdownTableKeys, setMarkdownTableKeys] = useState<string[]>([]);
  const [selectedOutputs, setSelectedOutputs] = useState<OutputFormat[]>(["md"]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [converted, setConverted] = useState<ConvertedDocument[]>([]);
  const [activePreview, setActivePreview] = useState(0);
  const [pendingArtifacts, setPendingArtifacts] = useState<OutputArtifact[]>([]);
  const [detectHeadings, setDetectHeadings] = useState(true);
  const [pageMarkers, setPageMarkers] = useState(true);
  const [joinHyphenation, setJoinHyphenation] = useState(true);
  const [ocrEnabled, setOcrEnabled] = useState(false);
  const [ocrLang, setOcrLang] = useState("eng+deu");
  const [dataHeaders, setDataHeaders] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);

  const availableFormats = useMemo(() => getAvailableOutputFormats(files.map((file) => file.name), files.filter((file) => markdownTableKeys.includes(fileKey(file))).map((file) => file.name)), [files, markdownTableKeys]);
  const totalSize = useMemo(() => files.reduce((total, file) => total + file.size, 0), [files]);
  const isAllData = files.length > 0 && files.every((file) => isStructuredDataInput(file.name) || markdownTableKeys.includes(fileKey(file)));
  const needsPdfGeneration = selectedOutputs.includes("pdf") && files.some((file) => getInputFormat(file.name, file.type) !== "pdf");

  useEffect(() => {
    setSelectedOutputs((current) => {
      const retained = current.filter((format) => availableFormats.includes(format));
      return retained.length ? retained : ["md"];
    });
  }, [availableFormats]);

  async function addFiles(incoming: FileList | File[]) {
    const incomingFiles = Array.from(incoming);
    const supported = incomingFiles.filter((file) => ["pdf", "epub", "mobi", "azw", "azw3", "docx", "odt", "md", "markdown", "txt", "html", "htm", "xlsx", "csv", "tsv", "json", "jsonl", "yaml", "yml"].includes(getInputFormat(file.name, file.type)));
    const rejected = incomingFiles.filter((file) => !supported.includes(file));
    const markdownTableKeysFound: string[] = [];
    for (const file of supported.filter((item) => ["md", "markdown"].includes(getInputFormat(item.name, item.type)))) {
      try {
        if ((await readTables(file)).length) markdownTableKeysFound.push(fileKey(file));
      } catch { /* Markdown without a parseable table remains a normal document. */ }
    }
    if (markdownTableKeysFound.length) setMarkdownTableKeys((current) => [...new Set([...current, ...markdownTableKeysFound])]);
    setFiles((current) => {
      const seen = new Set(current.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
      return [...current, ...supported.filter((file) => !seen.has(`${file.name}:${file.size}:${file.lastModified}`))];
    });
    if (rejected.length) setError(`Unsupported files skipped: ${rejected.map((file) => file.name).join(", ")}. Supported: PDF, EPUB, MOBI, AZW, AZW3, DOCX, ODT, MD, TXT, HTML, XLSX, CSV, TSV, JSON, JSONL and YAML.`);
    else setError("");
    setMessage("");
    setConverted([]);
    setActivePreview(0);
    setPendingArtifacts([]);
    setWarnings([]);
  }

  function handleInput(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) void addFiles(event.target.files);
    event.target.value = "";
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void addFiles(event.dataTransfer.files);
  }

  function toggleOutput(format: OutputFormat) {
    if (!availableFormats.includes(format)) return;
    setSelectedOutputs((current) => current.includes(format) ? current.filter((item) => item !== format) : [...current, format]);
    setConverted([]);
    setActivePreview(0);
    setPendingArtifacts([]);
    setMessage("");
  }

  async function handleConvert() {
    if (!files.length || busy) return;
    const formats = selectedOutputs.filter((format) => availableFormats.includes(format));
    if (!formats.length) {
      setError("Choose at least one output format.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    setWarnings([]);
    setConverted([]);
    setActivePreview(0);
    setPendingArtifacts([]);
    const results: ConvertedDocument[] = [];
    const failures: string[] = [];
    const artifacts: OutputArtifact[] = [];
    const pdfDocuments: ConvertedDocument[] = [];
    const settings: ConverterSettings = { pageMarkers, detectHeadings, joinHyphenation, ocrEnabled, ocrLang, dataHeaders, markdownTableKeys };

    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const folder = uniqueFolderName(file, index);
        const passthroughFormats = formats.filter((format) => sameFormatOutput(file.name, format));
        const transformFormats = formats.filter((format) => !sameFormatOutput(file.name, format));
        const passthrough: ConvertedDocument = {
          title: safeBaseName(file.name).replace(/[-_]+/g, " "), sourceName: file.name, markdown: "", plainText: "", assets: [],
          warnings: ["Copied unchanged; the input already uses the selected output format."], format: getInputFormat(file.name, file.type).toUpperCase()
        };
        for (const format of passthroughFormats) artifacts.push({ path: `${format.toUpperCase()}/${folder}/${file.name}`, blob: file });
        if (!transformFormats.length) {
          results.push(passthrough);
          continue;
        }
        try {
          const document = await convertFile(file, settings, (page, pageCount) => {
            setMessage(`Reading ${file.name} · page ${page}/${pageCount}`);
          });
          results.push(document);
          for (const format of transformFormats) {
            const pdfDocs = await addArtifactsForFormat(file, document, format, folder, artifacts, dataHeaders);
            if (pdfDocs.length) pdfDocuments.push(...pdfDocs);
          }
        } catch (reason) {
          failures.push(`${file.name}: ${reason instanceof Error ? reason.message : "Conversion failed."}`);
          if (passthroughFormats.length) results.push(passthrough);
        }
      }

      if (!results.length) throw new Error(failures.join("\n") || "No files could be converted.");

      const pdfWarnings: string[] = [];
      if (pdfDocuments.length) {
        const pdf = await PDFDocument.create();
        pdf.setCreator("FileWorkspace");
        pdf.setTitle(pdfDocuments.length === 1 ? pdfDocuments[0].title : "FileWorkspace converted documents");
        for (const document of pdfDocuments) {
          const isTable = Boolean(document.tables?.length);
          const body = isTable ? tablesToPlainText(document.tables || []) : document.markdown;
          const content = `${isTable ? document.title : `# ${document.title}`}\n\nSource: ${document.sourceName} (${document.format})\n\n${body}`;
          await appendTextPdf(pdf, content, !isTable, pdfWarnings, document.sourceName);
        }
        const bytes = await pdf.save();
        const pdfBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const pdfName = pdfDocuments.length === 1 ? `${safeBaseName(pdfDocuments[0].sourceName)}.pdf` : "fileworkspace-converted.pdf";
        artifacts.push({ path: `PDF/${pdfName}`, blob: new Blob([pdfBuffer], { type: "application/pdf" }) });
      }
      setPendingArtifacts(artifacts);
      setConverted(results);
      setActivePreview(0);
      const resultWarnings = results.flatMap((document) => document.warnings.map((warning) => `${document.sourceName}: ${warning}`));
      if (failures.length) resultWarnings.push(...failures);
      if (formats.includes("txt") && files.some((file) => ["md", "markdown", "docx", "odt", "epub", "mobi", "azw", "azw3", "html", "pdf"].includes(getInputFormat(file.name, file.type)))) {
        resultWarnings.push("TXT output removes rich formatting, links, tables and heading styling. The text content is retained where extractable.");
      }
      if (formats.includes("md") && files.some((file) => getInputFormat(file.name, file.type) === "txt")) {
        resultWarnings.push("TXT inputs have no semantic structure. No headings or lists were inferred; Markdown-sensitive characters were escaped.");
      }
      if (formats.includes("pdf") && pdfDocuments.length) {
        resultWarnings.push("Generated PDF files are created locally and downloaded directly. Existing PDF inputs are copied unchanged.");
        resultWarnings.push(...pdfWarnings);
        resultWarnings.push("The direct PDF renderer preserves text and heading hierarchy. Complex page layouts, embedded images and advanced table styling may be simplified.");
      }
      if (formats.some((format) => ["csv", "tsv", "xlsx"].includes(format)) && isAllData) {
        resultWarnings.push("Spreadsheet exports contain cell values. Styling, charts, macros, pivot tables and formulas are not reconstructed.");
      }
      setWarnings(resultWarnings);
      const preparedCount = artifacts.length;
      setMessage(`Prepared ${preparedCount} output file(s). Review the preview, then export your results.${failures.length ? ` ${failures.length} source file(s) failed.` : ""}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Conversion failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDownload() {
    if (!pendingArtifacts.length) return;
    const downloadMessage = await downloadArtifacts(pendingArtifacts);
    setMessage(downloadMessage || "Export completed.");
    setError("");
  }

  function removeFile(index: number) {
    const next = files.filter((_, fileIndex) => fileIndex !== index);
    setFiles(next);
    setMarkdownTableKeys((current) => current.filter((key) => key !== fileKey(files[index])));
    setConverted([]);
    setActivePreview(0);
    setPendingArtifacts([]);
    setMessage("");
  }

  function clearFiles() {
    setFiles([]);
    setMarkdownTableKeys([]);
    setSelectedOutputs(["md"]);
    setConverted([]);
    setActivePreview(0);
    setPendingArtifacts([]);
    setWarnings([]);
    setMessage("");
    setError("");
  }

  const conversionWarnings = useMemo(() => {
    const notes: string[] = [];
    if (selectedOutputs.includes("pdf") && files.some((file) => getInputFormat(file.name, file.type) !== "pdf")) notes.push("New PDFs are generated locally and downloaded directly. Existing PDFs are copied unchanged.");
    if (selectedOutputs.includes("md") && files.some((file) => getInputFormat(file.name, file.type) === "txt")) notes.push("TXT has no heading hierarchy. Text is preserved, but no headings are invented.");
    if (selectedOutputs.includes("txt")) notes.push("TXT removes rich formatting. Tables become tab-separated text; Markdown styling and links are reduced.");
    if (selectedOutputs.includes("md") && files.some((file) => getInputFormat(file.name, file.type) === "pdf")) notes.push("PDF headings are reconstructed heuristically from text layout. Image-only pages require OCR.");
    if (selectedOutputs.some((format) => ["csv", "tsv", "xlsx"].includes(format))) notes.push("Tabular exports preserve cell values, not the original workbook's visual formatting or advanced Excel features.");
    if (selectedOutputs.includes("html")) notes.push("HTML output is a clean standalone document; original CSS and JavaScript are not retained.");
    return notes;
  }, [selectedOutputs, files]);

  return (
    <main data-route="convert" className="app-shell">
      <section className="page-workspace convert-workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">FILEWORKSPACE / UNIVERSAL CONVERTER</p>
            <h1>Universal File Converter</h1>
            <p>Convert PDFs, ebooks, office documents, text and structured data into the formats you need.</p>
          </div>
          <a className="back-link" href="/">All tools</a>
        </header>

        <div className="workspace-grid convert-grid">
          <div className="control-column">
            <section className="panel upload-panel">
              <div className="panel-heading compact-heading">
                <div><h2>Add files</h2><p>Drop files here or browse your device.</p></div>
                <span className="status-chip">Local · {files.length} selected</span>
              </div>
              <div className={`dropzone markdown-dropzone convert-dropzone ${dragging ? "is-dragging" : ""}`} onDragOver={(event: DragEvent<HTMLDivElement>) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={handleDrop} onClick={() => inputRef.current?.click()} role="button" tabIndex={0} onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => { if (event.key === "Enter" || event.key === " ") inputRef.current?.click(); }}>
                <span className="upload-symbol">＋</span>
                <strong>Drop documents or data files here</strong>
                <span>or <u>browse files</u></span>
                <small>PDF · EPUB · MOBI · DOCX · ODT · MD · TXT · HTML · XLSX · CSV · JSON · YAML</small>
              </div>
              <input ref={inputRef} type="file" accept=".pdf,.epub,.mobi,.azw,.azw3,.docx,.odt,.md,.markdown,.txt,.html,.htm,.xlsx,.csv,.tsv,.json,.jsonl,.yaml,.yml" multiple hidden onChange={handleInput} />
              <div className="convert-format-note">
                <strong>Automatic input detection</strong>
                <div><span>Documents & ebooks</span><b>→</b><span>PDF / MD / TXT / HTML</span></div>
                <div><span>Structured data & Markdown tables</span><b>→</b><span>CSV / TSV / XLSX / JSON / YAML</span></div>
              </div>
            </section>

            <section className="panel compact-panel">
              <div className="panel-heading compact-heading"><div><h2>Output formats</h2><p>Select one or more formats. Multiple outputs are packaged as a ZIP.</p></div><span className="status-chip">{selectedOutputs.length} selected</span></div>
              <div className="convert-output-grid">
                {outputOptions.map((option) => {
                  const available = availableFormats.includes(option.value);
                  const active = selectedOutputs.includes(option.value);
                  return (
                    <button key={option.value} type="button" className={`convert-output-option ${active ? "active" : ""}`} onClick={() => toggleOutput(option.value)} disabled={!available || busy} aria-pressed={active} title={available ? option.description : "Available when all selected files are tabular data or Markdown tables."}>
                      <span className={`convert-output-icon ${option.value}`}>{option.short}</span>
                      <span><strong>{outputLabel(option.value)}</strong><small>{option.description}</small></span>
                      <i>{active ? "✓" : "+"}</i>
                    </button>
                  );
                })}
              </div>
              {isAllData && <label className="option-row convert-data-header-option"><input type="checkbox" checked={dataHeaders} onChange={(event) => setDataHeaders(event.target.checked)} disabled={busy}/><span><strong>First row contains column headers</strong><small>Used for JSON/JSONL/YAML record mapping and Markdown table headers. CSV/TSV/XLSX retain every row.</small></span></label>}
              {conversionWarnings.length > 0 && <div className="convert-format-warnings"><strong>Conversion notes</strong><ul>{conversionWarnings.map((note) => <li key={note}>{note}</li>)}</ul></div>}
              <button type="button" className="primary-button convert-run-button" onClick={handleConvert} disabled={!files.length || busy || !selectedOutputs.length}>
                {busy ? "Converting …" : `Convert ${files.length} file${files.length === 1 ? "" : "s"}`}<span aria-hidden="true">→</span>
              </button>
              {needsPdfGeneration && <p className="convert-hint">Generated PDFs download directly. No print dialog is used. Existing PDFs are copied unchanged.</p>}
            </section>

            {files.some((file) => getInputFormat(file.name, file.type) === "pdf") && <section className="panel compact-panel">
              <div className="panel-heading compact-heading"><div><h2>PDF extraction options</h2><p>Used when converting PDFs to text-based formats.</p></div></div>
              <label className="option-row"><input type="checkbox" checked={detectHeadings} onChange={(event) => setDetectHeadings(event.target.checked)} disabled={busy}/><span><strong>Detect headings</strong><small>Reconstruct heading levels from font size and layout.</small></span></label>
              <label className="option-row"><input type="checkbox" checked={pageMarkers} onChange={(event) => setPageMarkers(event.target.checked)} disabled={busy}/><span><strong>Keep page references</strong><small>Add source-page markers for traceability.</small></span></label>
              <label className="option-row"><input type="checkbox" checked={joinHyphenation} onChange={(event) => setJoinHyphenation(event.target.checked)} disabled={busy}/><span><strong>Join line-break hyphenation</strong><small>Rejoin words split by a line wrap.</small></span></label>
              <label className="option-row"><input type="checkbox" checked={ocrEnabled} onChange={(event) => setOcrEnabled(event.target.checked)} disabled={busy}/><span><strong>OCR pages without a text layer</strong><small>Language models download on first use; OCR runs locally.</small></span></label>
              {ocrEnabled && <label className="wb-field"><span>OCR language</span><select value={ocrLang} onChange={(event) => setOcrLang(event.target.value)} disabled={busy}><option value="eng+deu">English + German</option><option value="eng">English</option><option value="deu">German</option><option value="fra">French</option><option value="spa">Spanish</option></select></label>}
            </section>}

            {error && <div className="alert markdown-alert" role="alert">{error}</div>}
            {message && <div className="alert convert-success" role="status">{message}</div>}
            {warnings.length > 0 && <section className="panel convert-warnings"><h2>Notes & warnings</h2><ul>{warnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}</ul></section>}
          </div>

          <section className="panel convert-file-panel">
            <div className="panel-heading order-heading">
              <div><h2>Conversion queue</h2><p>{files.length ? `${files.length} file${files.length === 1 ? "" : "s"} · ${formatBytes(totalSize)}` : "Your selected files will appear here."}</p></div>
              <div className="order-toolbar">
                <button type="button" className="ghost-button" onClick={() => inputRef.current?.click()} disabled={busy}>Add files</button>
                <button type="button" className="ghost-button" onClick={clearFiles} disabled={!files.length || busy}>Clear all</button>
              </div>
            </div>
            {files.length ? (
              <ul className="convert-file-list">
                {files.map((file, index) => (
                  <li key={`${file.name}-${file.size}-${file.lastModified}`}>
                    <span className={`convert-file-type ${fileExtension(file.name)}`}>{getInputFormat(file.name, file.type).toUpperCase()}</span>
                    <span className="convert-file-meta"><strong>{file.name}</strong><small>{formatForFile(file)} · {formatBytes(file.size)}</small></span>
                    <button className="remove-file" type="button" aria-label={`Remove ${file.name}`} onClick={() => removeFile(index)} disabled={busy}>×</button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty-state convert-empty-state"><span className="convert-empty-mark">⇧</span><strong>No files added</strong><span>Add PDFs, ebooks, Office documents, text or structured data to get started.</span><button type="button" className="ghost-button" onClick={() => inputRef.current?.click()}>Browse files</button></div>
            )}
            {converted.length > 0 && (
              <div className="convert-results">
                <div className="convert-results-heading"><strong>Prepared</strong><span>{converted.length} document{converted.length === 1 ? "" : "s"}</span></div>
                {converted.map((document, index) => <button type="button" className={`convert-result-row convert-result-select ${activePreview === index ? "active" : ""}`} key={`${document.sourceName}-${document.format}`} onClick={() => setActivePreview(index)}><span className="convert-result-check">✓</span><span><strong>{document.title}</strong><small>{document.format} · {document.markdown.length.toLocaleString()} Markdown characters · {document.warnings.length} note(s)</small></span></button>)}
                <div className="convert-preview">
                  <div className="convert-preview-heading"><strong>Content preview</strong><span>{converted[activePreview]?.sourceName}</span></div>
                  {converted[activePreview]?.markdown ? <pre className="convert-preview-content"><code>{converted[activePreview].markdown.slice(0, 14000)}{converted[activePreview].markdown.length > 14000 ? "\n\n… preview truncated …" : ""}</code></pre> : <p className="convert-preview-empty">This file already uses the selected output format. The original file will be copied unchanged.</p>}
                </div>
                <button type="button" className="primary-button convert-run-button" onClick={handleDownload} disabled={!pendingArtifacts.length}>Download results <span aria-hidden="true">↓</span></button>
              </div>
            )}
            <p className="convert-footnote">All processing runs locally in your browser. Generated PDFs download directly without opening a print dialog. Existing PDFs are copied unchanged. DRM-protected ebooks and unsupported legacy binary Office formats are not supported.</p>
          </section>
        </div>
      </section>
    </main>
  );
}
