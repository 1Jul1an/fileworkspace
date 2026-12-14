import { markdownToText, textToMarkdown } from "./merge-text";

export type UniversalOutputFormat = "pdf" | "md" | "txt" | "html" | "json" | "jsonl" | "yaml" | "csv" | "tsv" | "xlsx";

export const DOCUMENT_INPUT_FORMATS = ["pdf", "epub", "mobi", "azw", "azw3", "docx", "odt", "md", "markdown", "txt", "html", "htm"] as const;
export const DATA_INPUT_FORMATS = ["xlsx", "csv", "tsv", "json", "jsonl", "yaml", "yml"] as const;
export const SUPPORTED_INPUT_FORMATS = [...DOCUMENT_INPUT_FORMATS, ...DATA_INPUT_FORMATS] as const;

export const DOCUMENT_OUTPUT_FORMATS: UniversalOutputFormat[] = ["pdf", "md", "txt", "html", "json", "jsonl", "yaml"];
export const DATA_OUTPUT_FORMATS: UniversalOutputFormat[] = ["pdf", "md", "txt", "html", "json", "jsonl", "yaml", "csv", "tsv", "xlsx"];
export const ALL_OUTPUT_FORMATS: UniversalOutputFormat[] = [...DATA_OUTPUT_FORMATS];

export function getInputFormat(fileName: string, mimeType = ""): string {
  const extension = fileName.split(".").pop()?.toLowerCase() || "";
  if (SUPPORTED_INPUT_FORMATS.includes(extension as (typeof SUPPORTED_INPUT_FORMATS)[number])) return extension;
  const mimeMap: Record<string, string> = {
    "application/pdf": "pdf",
    "application/epub+zip": "epub",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/vnd.oasis.opendocument.text": "odt",
    "text/markdown": "md",
    "text/plain": "txt",
    "text/html": "html",
    "text/csv": "csv",
    "application/json": "json",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  };
  return mimeMap[mimeType.toLowerCase()] || extension;
}

export function isSupportedInput(fileName: string, mimeType = ""): boolean {
  return SUPPORTED_INPUT_FORMATS.includes(getInputFormat(fileName, mimeType) as (typeof SUPPORTED_INPUT_FORMATS)[number]);
}

export function isStructuredDataInput(fileName: string): boolean {
  const extension = fileName.split(".").pop()?.toLowerCase() || "";
  return DATA_INPUT_FORMATS.includes(extension as (typeof DATA_INPUT_FORMATS)[number]);
}

export function getAvailableOutputFormats(fileNames: string[], markdownTableNames: string[] = []): UniversalOutputFormat[] {
  if (!fileNames.length) return ALL_OUTPUT_FORMATS;
  const tableNames = new Set(markdownTableNames.map((name) => name.toLowerCase()));
  const allData = fileNames.every((name) => isStructuredDataInput(name) || tableNames.has(name.toLowerCase()));
  return allData ? DATA_OUTPUT_FORMATS : DOCUMENT_OUTPUT_FORMATS;
}

export function sameFormatOutput(fileName: string, output: UniversalOutputFormat): boolean {
  const input = fileName.split(".").pop()?.toLowerCase() || "";
  if (output === "yaml") return input === "yaml" || input === "yml";
  if (output === "md") return input === "md" || input === "markdown";
  if (output === "html") return input === "html" || input === "htm";
  return input === output;
}

export function stripMarkdownFrontmatter(markdown: string): string {
  return markdown.replace(/^\uFEFF?---\s*\r?\n[\s\S]*?\r?\n---\s*(?:\r?\n|$)/, "");
}

export function markdownForPlainText(markdown: string): string {
  const withoutFrontmatter = stripMarkdownFrontmatter(markdown);
  return markdownToText(withoutFrontmatter)
    .replace(/<!--\s*source-page:\s*\d+\s*-->/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function plainTextForMarkdown(text: string): string {
  return textToMarkdown(text.replace(/\r\n?/g, "\n"));
}

export function outputLabel(format: UniversalOutputFormat): string {
  const labels: Record<UniversalOutputFormat, string> = {
    pdf: "PDF",
    md: "Markdown",
    txt: "Plain text",
    html: "HTML",
    json: "JSON",
    jsonl: "JSONL",
    yaml: "YAML",
    csv: "CSV",
    tsv: "TSV",
    xlsx: "Excel XLSX",
  };
  return labels[format];
}

export function outputDescription(format: UniversalOutputFormat): string {
  const descriptions: Record<UniversalOutputFormat, string> = {
    pdf: "Direct PDF download, generated locally in your browser",
    md: "Structured Markdown with headings, lists and tables where available",
    txt: "Plain text without rich formatting",
    html: "Standalone HTML document with embedded extracted images",
    json: "Structured document or tabular records",
    jsonl: "One JSON record per line",
    yaml: "Structured YAML document or records",
    csv: "Comma-separated table data",
    tsv: "Tab-separated table data",
    xlsx: "Excel workbook with values and worksheets",
  };
  return descriptions[format];
}
