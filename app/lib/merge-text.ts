export type SourceFormat = "pdf" | "md" | "txt";
export type OutputFormat = SourceFormat;

export function sourceFormat(name: string): SourceFormat | null {
  const ext = name.split(".").pop()?.toLowerCase();
  return ext === "markdown" ? "md" : ext === "pdf" || ext === "md" || ext === "txt" ? ext : null;
}

export function decodeText(bytes: Uint8Array): { text: string; warning?: string } {
  if (bytes[0] === 255 && bytes[1] === 254) return { text: new TextDecoder("utf-16le").decode(bytes) };
  if (bytes[0] === 254 && bytes[1] === 255) return { text: new TextDecoder("utf-16be").decode(bytes) };
  if (bytes.includes(0)) throw new Error("Binary data or UTF-16 without a BOM; save as UTF-8 first.");
  try { return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) }; }
  catch { return { text: new TextDecoder("windows-1252").decode(bytes), warning: "Not valid UTF-8; decoded as Windows-1252. Check characters." }; }
}

// A deliberately conservative renderer: preserve unknown syntax instead of dropping text.
export type TextBlock = { text: string; heading: number; code: boolean };
function inlinePlain(text: string): string {
  const escaped: string[] = [];
  return text.replace(/\\([\\`*_{}\[\]()#+.=!<>|~\-])/g, (_, c: string) => `\u0000${escaped.push(c)-1}\u0000`)
    .replace(/!?\[([^\]]*)\]\(([^)]+)\)/g, (_, label: string, url: string) => `${label}${label ? " " : ""}(${url})`)
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|`([^`]+)`|\*([^*]+)\*/g, (_, ...parts: string[]) => parts.slice(0,5).find(x => x !== undefined) ?? "")
    .replace(/\u0000(\d+)\u0000/g, (_, n: string) => escaped[Number(n)] ?? "");
}
export function markdownBlocks(text: string): TextBlock[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: TextBlock[] = [];
  let fence: { char: string; length: number } | null = null;
  for (let i=0; i<lines.length; i++) {
    const line=lines[i];
    const marker=line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker && marker[1][0] === fence.char && marker[1].length >= fence.length && !marker[2].trim()) fence=null;
      else blocks.push({text:line,heading:0,code:true});
      continue;
    }
    if (marker) { fence={char:marker[1][0],length:marker[1].length}; continue; }
    // Keep frontmatter fields as text; do not silently discard source metadata.
    const h=line.match(/^ {0,3}(#{1,6})[ \t]+(.*)$/);
    if (h) { blocks.push({text:inlinePlain(h[2].replace(/\s+#+\s*$/,"")),heading:h[1].length,code:false}); continue; }
    if (line.trim() && i+1<lines.length && /^ {0,3}(?:=+|-+)\s*$/.test(lines[i+1]) && !/^\s*[-=]+\s*$/.test(line)) {
      blocks.push({text:inlinePlain(line),heading:lines[++i].trim()[0] === "=" ? 1 : 2,code:false}); continue;
    }
    blocks.push({text:inlinePlain(line),heading:0,code:false});
  }
  return blocks;
}
export function markdownToText(text: string): string {
  return markdownBlocks(text).map(b=>b.text).join("\n");
}
export function textToMarkdown(text: string): string {
  // Escape syntax, not the content. Plain TXT never gets inferred headings/lists.
  return text.replace(/\r\n?/g,"\n").split("\n").map(line=>line
    .replace(/[\\`*_\[\]<>|~]/g,"\\$&")
    .replace(/^( {0,3})([#>+\-=])/,"$1\\$2")
    .replace(/^( {0,3}\d+)([.)])(?=\s)/,"$1\\$2")
  ).join("\n");
}
export function combineText(parts: {name:string; text:string}[], format: "txt" | "md", labelSources: boolean): string {
  return parts.map(({name,text})=> {
    const safe=name.replace(/[\r\n]/g," ").replace(/--/g,"—").replace(/[<>]/g, "_");
    const prefix=labelSources ? format === "md" ? `<!-- source: ${safe} -->\n\n` : `===== ${safe} =====\n\n` : "";
    return prefix+text;
  }).join("\n\n");
}
