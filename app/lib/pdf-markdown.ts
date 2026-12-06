type TextItem = { str: string; transform?: number[]; width?: number; height?: number; fontName?: string; dir?: string; hasEOL?: boolean };
type PositionedItem = { text: string; x: number; y: number; right: number; fontSize: number; bold: boolean };
type TextLine = { text: string; x: number; y: number; right: number; fontSize: number; bold: boolean; centered: boolean };
export type ConvertedDocument = {
  id: string; sourceName: string; outputName: string; title: string; markdown: string; bodyMarkdown: string;
  pages: number; headings: number; characters: number; emptyPages: number[]; warnings: string[];
};
export type ConversionOptions = { pageMarkers: boolean; detectHeadings: boolean; joinHyphenation: boolean; plainText?: boolean; ocrPage?: (page: any) => Promise<string> };

function safeBaseName(fileName: string): string {
  return fileName.replace(/\.pdf$/i, "").normalize("NFKD").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "") || "document";
}
function yamlString(value: string): string { return JSON.stringify(value.replace(/\r?\n/g, " ")); }
function median(values: number[]): number {
  if (!values.length) return 10;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function buildPositionedItems(items: TextItem[], styles: Record<string, any>): PositionedItem[] {
  return items.filter((item) => typeof item.str === "string" && item.str.trim().length > 0).map((item) => {
    const transform = item.transform || [10, 0, 0, 10, 0, 0];
    const fontSize = Math.max(1, Math.abs(transform[0] || 0), Math.abs(transform[3] || 0), Math.abs(item.height || 0));
    const fontName = item.fontName || "";
    const fontFamily = String(styles?.[fontName]?.fontFamily || "");
    return {
      text: item.str, x: Number(transform[4] || 0), y: Number(transform[5] || 0),
      right: Number(transform[4] || 0) + Math.max(0, Number(item.width || 0)), fontSize,
      bold: /bold|black|demi|semibold/i.test(`${fontName} ${fontFamily}`)
    };
  });
}

function composeLine(items: PositionedItem[], pageWidth: number): TextLine {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  let text = "";
  let previousRight: number | null = null;
  let previousFontSize = 10;
  let previousEndedWithSpace = false;
  for (const item of sorted) {
    const part = item.text.replace(/\s+/g, " ").trim();
    if (!part) continue;
    if (text) {
      const gap = previousRight === null ? 0 : item.x - previousRight;
      const previousChar = text.slice(-1);
      const nextChar = part[0];
      const punctuation = /^[,.;:!?%)\]}»”’]/.test(part);
      const hasWordGap = gap > Math.max(1.1, Math.min(4, previousFontSize * 0.16));
      const needsSpace = !/\s$/.test(text) && (previousEndedWithSpace || /^\s/.test(item.text) || !punctuation && (hasWordGap || /[\p{L}\p{N}]$/u.test(previousChar) && /[\p{L}\p{N}]/u.test(nextChar) && gap > 0.8));
      if (needsSpace) text += " ";
    }
    text += part;
    previousRight = Math.max(previousRight ?? item.right, item.right);
    previousFontSize = item.fontSize;
    previousEndedWithSpace = /\s$/.test(item.text);
  }
  const left = sorted.length ? Math.min(...sorted.map((item) => item.x)) : 0;
  const right = sorted.length ? Math.max(...sorted.map((item) => item.right)) : 0;
  const y = sorted.length ? median(sorted.map((item) => item.y)) : 0;
  const fontSize = sorted.length ? median(sorted.map((item) => item.fontSize)) : 10;
  return { text: text.trim(), x: left, y, right, fontSize, bold: sorted.some((item) => item.bold), centered: Math.abs((left + right) / 2 - pageWidth / 2) < pageWidth * 0.12 };
}

function makeLines(items: TextItem[], styles: Record<string, any>, pageWidth: number): TextLine[] {
  const positioned = buildPositionedItems(items, styles).sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: PositionedItem[][] = [];
  for (const item of positioned) {
    const lastGroup = groups[groups.length - 1];
    const lastY = lastGroup?.length ? median(lastGroup.map((entry) => entry.y)) : Number.NaN;
    const tolerance = Math.max(1.4, Math.min(3.8, item.fontSize * 0.24));
    if (lastGroup && Math.abs(lastY - item.y) <= tolerance) lastGroup.push(item);
    else groups.push([item]);
  }
  let lines = groups.map((group) => composeLine(group, pageWidth)).filter((line) => line.text.length > 0);
  lines.sort((a, b) => b.y - a.y || a.x - b.x);

  // Read two-column pages down the left column first, then down the right.
  const midpoint = pageWidth / 2;
  const leftColumn = lines.filter((line) => line.right < midpoint - pageWidth * 0.025);
  const rightColumn = lines.filter((line) => line.x > midpoint + pageWidth * 0.025);
  if (leftColumn.length >= 4 && rightColumn.length >= 4) {
    const spanning = lines.filter((line) => !leftColumn.includes(line) && !rightColumn.includes(line));
    const firstColumnY = Math.max(...[...leftColumn, ...rightColumn].map((line) => line.y));
    const lastColumnY = Math.min(...[...leftColumn, ...rightColumn].map((line) => line.y));
    const top = spanning.filter((line) => line.y > firstColumnY).sort((a, b) => b.y - a.y);
    const bottom = spanning.filter((line) => line.y < lastColumnY).sort((a, b) => b.y - a.y);
    const middle = spanning.filter((line) => line.y <= firstColumnY && line.y >= lastColumnY).sort((a, b) => b.y - a.y);
    lines = [...top, ...leftColumn.sort((a, b) => b.y - a.y), ...middle, ...rightColumn.sort((a, b) => b.y - a.y), ...bottom];
  }
  return lines;
}

function normalizeRepeatedLine(text: string): string {
  const normalized = text.toLocaleLowerCase().replace(/\s+/g, " ").trim();
  if (/^\d{1,4}$/.test(normalized)) return `numeric:${normalized}`;
  return normalized.replace(/[\d]+/g, "#");
}
function isChapterLine(text: string): boolean { return /^(?:(?:chapter|part|book)\s+)?\d{1,3}(?:\s*[:.)-]\s*.*)?$/i.test(text.trim()) && text.trim().length <= 48; }
function headingLevel(line: TextLine, bodyFontSize: number, repeated: boolean, atTop: boolean): number {
  const text = line.text.trim();
  if (!text || text.length > 115 || repeated) return 0;
  if (isChapterLine(text)) return 2;
  const ratio = line.fontSize / Math.max(bodyFontSize, 1);
  const allCaps = /\p{L}/u.test(text) && text === text.toLocaleUpperCase() && text.length <= 90;
  const titleCase = /^(?:[A-Z][\p{Ll}'’.-]+)(?:\s+(?:[A-Z][\p{Ll}'’.-]+|of|the|and|on|for|in|to)){1,6}$/u.test(text);
  const sentenceLike = /[.!?,;:]$/.test(text);
  const strong = ratio >= 1.28 || line.bold;
  const centeredTitle = line.centered && text.length <= 64 && ratio >= 1.08;
  if (sentenceLike && !allCaps) return 0;
  if (ratio >= 1.62 || (allCaps && strong && ratio >= 1.12)) return 2;
  if (allCaps || titleCase) return 3;
  if (atTop && /^[A-Z0-9]/.test(text) && text.length <= 42 && !sentenceLike) return 3;
  if (strong && (text.length <= 80 || allCaps)) return 3;
  if (centeredTitle && ratio >= 1.22) return 3;
  return 0;
}
function shouldStartNewParagraph(previous: TextLine, current: TextLine, bodyFontSize: number, typicalLineGap: number): boolean {
  const gap = previous.y - current.y;
  // PDF books often use generous line spacing. Compare against the page's
  // normal baseline distance rather than assuming a fixed 12 pt leading.
  const normalLeading = Math.max(bodyFontSize * 1.05, typicalLineGap);
  if (gap > normalLeading * 1.42) return true;
  // Some ebook PDFs flatten paragraph spacing. A completed sentence followed
  // by a new capitalized line is a useful secondary paragraph-boundary cue.
  if (/[.!?][\"'”’)]?$/.test(previous.text.trim()) && /^[A-Z“\"]/.test(current.text.trim())) return true;
  const leftMargin = Math.min(previous.x, current.x);
  const previousIndented = previous.x > leftMargin + bodyFontSize * 1.1;
  const currentIndented = current.x > leftMargin + bodyFontSize * 1.1;
  return previousIndented !== currentIndented && current.x > leftMargin + bodyFontSize * 0.7;
}

function splitRosterEntries(text: string): string[] {
  return text
    .split(/(?<=\))\s+(?=(?:commander|captain|lieutenant|admiral|general|ensign|colonel|major|director|agent)\b)/i)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function renderPageContent(lines: TextLine[], bodyFontSize: number, repeatedLines: Set<string>, options: ConversionOptions): { markdown: string; headingCount: number } {
  const output: string[] = [];
  let paragraph: TextLine[] = [];
  let headingCount = 0;
  const lineGaps = lines.slice(1).map((line, index) => lines[index].y - line.y).filter((gap) => gap > 0.5);
  const typicalLineGap = median(lineGaps.length ? lineGaps : [bodyFontSize * 1.2]);
  const firstContentLine = lines.findIndex((line) => !repeatedLines.has(normalizeRepeatedLine(line.text)));
  const rosterSignals = lines.filter((line) => /\((?:human|male|female|sullustan|bothan|twi'lek|gand|shistavanen|verpine|mon cal|vratix)/i.test(line.text)).length;
  const rosterLikePage = rosterSignals >= Math.max(3, Math.ceil(lines.length * 0.12));
  const flushParagraph = () => {
    if (!paragraph.length) return;
    let value = paragraph.map((line) => line.text.trim()).join(" ").replace(/\s+/g, " ").trim();
    if (options.joinHyphenation) value = value.replace(/([\p{L}]{2,})- ([\p{Ll}])/gu, "$1$2");
    if (value) {
      const bullet = value.match(/^(?:[•▪●◦‣*-]|\d+[.)])\s+(.+)$/);
      if (bullet && !options.plainText) output.push(/^\d+[.)]/.test(value) ? `${value.match(/^\d+/)?.[0]}. ${bullet[1]}` : `- ${bullet[1]}`);
      else output.push(value);
    }
    paragraph = [];
  };
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const text = line.text.trim();
    if (!text) continue;
    const repeated = repeatedLines.has(normalizeRepeatedLine(text));
    const level = options.detectHeadings ? headingLevel(line, bodyFontSize, repeated, lineIndex === firstContentLine) : 0;
    if (level > 0) {
      flushParagraph();
      output.push(`${"#".repeat(level)} ${text}`);
      headingCount += 1;
      continue;
    }
    if (rosterLikePage && !options.plainText) {
      flushParagraph();
      output.push(...splitRosterEntries(text).map((entry) => `- ${entry}`));
      continue;
    }
    if (paragraph.length && shouldStartNewParagraph(paragraph[paragraph.length - 1], line, bodyFontSize, typicalLineGap)) flushParagraph();
    paragraph.push(line);
  }
  flushParagraph();
  return { markdown: output.join("\n\n"), headingCount };
}

export async function convertPdf(file: File, options: ConversionOptions, onPage: (page: number, total: number) => void): Promise<ConvertedDocument> {
  const pdfjs = (await import("pdfjs-dist")) as any;
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const bytes = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data: bytes });
  let pdf: any;
  try {
    pdf = await loadingTask.promise;
    const pageCount = Number(pdf.numPages || 0);
    if (!pageCount) throw new Error("This PDF does not contain readable pages.");
    let title = file.name.replace(/\.pdf$/i, "");
    let author = "";
    try {
      const metadata = await pdf.getMetadata();
      const info = metadata?.info || {};
      if (typeof info.Title === "string" && info.Title.trim() && info.Title.length < 180) title = info.Title.trim();
      if (typeof info.Author === "string") author = info.Author.trim();
    } catch { /* PDF metadata is optional. */ }

    const extractedPages: TextLine[][] = [];
    const emptyPages: number[] = [];
    const ocrPages = new Map<number, string>();
    const warnings: string[] = [];
    const repeatedCounts = new Map<string, number>();
    const fontSizes: number[] = [];
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent({ includeMarkedContent: true });
      const lines = makeLines((content.items || []) as TextItem[], content.styles || {}, viewport.width);
      if (!lines.length) {
        if (options.ocrPage) { const text = await options.ocrPage(page); if (text.trim()) ocrPages.set(pageNumber, text.trim()); else emptyPages.push(pageNumber); }
        else emptyPages.push(pageNumber);
      }
      const seenOnPage = new Set<string>();
      for (const line of lines) {
        fontSizes.push(line.fontSize);
        const key = normalizeRepeatedLine(line.text);
        if (key.length >= 3) seenOnPage.add(key);
      }
      for (const key of seenOnPage) repeatedCounts.set(key, (repeatedCounts.get(key) || 0) + 1);
      extractedPages.push(lines);
      page.cleanup?.();
      onPage(pageNumber, pageCount);
      if (pageNumber % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (emptyPages.length) warnings.push(`${emptyPages.length} page(s) contain no extractable text. They may be blank or image-only scans; OCR was disabled or found no text.`);

    if (ocrPages.size) warnings.push(`${ocrPages.size} image-only page(s) recognized using OCR; review the transcription.`);
    const repeatedThreshold = Math.max(3, Math.ceil(pageCount * 0.08));
    const repeatedLines = new Set([...repeatedCounts.entries()].filter(([, count]) => count >= repeatedThreshold).map(([text]) => text));
    const bodyFontSize = median(fontSizes.filter((size) => size > 0));
    const pageSections: string[] = [];
    let headingCount = 0;
    extractedPages.forEach((lines, index) => {
      const rendered = renderPageContent(lines, bodyFontSize, repeatedLines, options);
      headingCount += rendered.headingCount;
      const pageParts: string[] = [];
      if (options.pageMarkers) pageParts.push(`<!-- source-page: ${index + 1} -->`);
      if (ocrPages.has(index + 1)) pageParts.push(ocrPages.get(index + 1)!.replace(/^( {0,3})([#>])/gm, "$1\\$2"));
      else if (rendered.markdown) pageParts.push(rendered.markdown);
      else if (!options.pageMarkers) pageParts.push("<!-- No extractable text on this page -->");
      if (pageParts.length) pageSections.push(pageParts.join("\n\n"));
    });

    const frontmatter = ["---", `title: ${yamlString(title)}`, `source_file: ${yamlString(file.name)}`, author ? `author: ${yamlString(author)}` : null, `page_count: ${pageCount}`, "document_type: pdf-extraction", "---"].filter(Boolean).join("\n");
    const markdown = `${frontmatter}\n\n# ${title}\n\n${pageSections.join("\n\n---\n\n")}\n`;
    return {
      id: `${file.name}-${file.size}-${file.lastModified}`, sourceName: file.name, outputName: `${safeBaseName(file.name)}.md`,
      title, markdown, bodyMarkdown: pageSections.join("\n\n"), pages: pageCount, headings: headingCount, characters: markdown.length, emptyPages, warnings
    };
  } finally {
    if (pdf?.destroy) await pdf.destroy();
    else loadingTask.destroy?.();
  }
}
