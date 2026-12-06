import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { markdownBlocks, type TextBlock } from "./merge-text";

const WIDTH=595.28, HEIGHT=841.89, MARGIN=48;
const CONTENT_WIDTH=WIDTH-2*MARGIN;
function supports(font: PDFFont, value: string) {
  try { font.encodeText(value); return true; } catch { return false; }
}
export async function appendTextPdf(pdf: PDFDocument, text: string, isMarkdown: boolean, warnings: string[], name: string) {
  const regular=await pdf.embedFont(StandardFonts.Helvetica);
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono=await pdf.embedFont(StandardFonts.Courier);
  const canvas=document.createElement("canvas");
  const ctx=canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable for text rendering.");
  const blocks: TextBlock[]=isMarkdown ? markdownBlocks(text) : text.replace(/\r\n?/g,"\n").split("\n").map(line=>({text:line,heading:0,code:false}));
  let page: PDFPage | undefined;
  let y=0;
  let usedRaster=false;
  function newPage() { page=pdf.addPage([WIDTH,HEIGHT]); y=HEIGHT-MARGIN; }
  function ensureSpace(height:number) { if (!page || y-height<MARGIN) newPage(); }
  for (const block of blocks) {
    const font=block.heading ? bold : block.code ? mono : regular;
    const size=block.heading ? Math.max(12,21-block.heading*2) : block.code ? 10 : 11;
    const lineHeight=size*1.48;
    const cssFont=`${block.heading ? 'bold ' : ''}${size}px ${block.code ? 'monospace' : 'Arial, sans-serif'}`;
    const value=block.text.replace(/\t/g,"    ");
    const native=supports(font,value) && !/[\u0590-\u08ff]/u.test(value);
    ctx.font=cssFont;
    const width=(s:string)=>native ? font.widthOfTextAtSize(s,size) : ctx.measureText(s).width;
    // Wrap at words, falling back to Unicode code points for very long tokens.
    const rows:string[]=[]; let current="";
    for (const token of value.match(/\s+|\S+/gu) ?? []) {
      if (current && width(current+token)>CONTENT_WIDTH) { rows.push(current); current=""; }
      if (width(token)<=CONTENT_WIDTH) current+=token;
      else for (const ch of token) { if (current && width(current+ch)>CONTENT_WIDTH) {rows.push(current); current="";} current+=ch; }
    }
    rows.push(current);
    if (block.heading && page) y-=5;
    for (const row of rows) {
      ensureSpace(lineHeight);
      if (row.trim()) {
        if (native) page!.drawText(row,{x:MARGIN,y:y-size,font,size});
        else {
          // Browser fallback preserves visible glyphs; these specific lines are not searchable.
          usedRaster=true;
          const scale=3;
          canvas.width=Math.ceil(CONTENT_WIDTH*scale); canvas.height=Math.ceil(lineHeight*scale);
          ctx.setTransform(scale,0,0,scale,0,0); ctx.font=cssFont; ctx.textBaseline="alphabetic"; ctx.fillStyle="#111111";
          ctx.fillText(row,0,size);
          const image=await pdf.embedPng(canvas.toDataURL("image/png"));
          page!.drawImage(image,{x:MARGIN,y:y-lineHeight,width:canvas.width/scale,height:canvas.height/scale});
        }
      }
      y-=lineHeight;
    }
    if (block.heading) y-=4;
  }
  if (!page) newPage();
  if (usedRaster) warnings.push(`${name}: Some characters require image-rendered lines in PDF; those lines are not searchable.`);
}
