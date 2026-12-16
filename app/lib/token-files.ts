import {decodeText} from './merge-text';
import {convertPdf} from './pdf-markdown';
import {ext,inspectZip} from './token-counter';
export async function extractTokenText(file:File,signal?:AbortSignal,onPage:(page:number,total:number)=>void=()=>{}):Promise<{text:string;warnings:string[]}>{
  signal?.throwIfAborted();
  const type=ext(file.name);let text='',warnings:string[]=[];
  if(type==='pdf'){
    const pdf=await convertPdf(file,{pageMarkers:false,detectHeadings:false,joinHyphenation:false,plainText:true},(page,total)=>{signal?.throwIfAborted();onPage(page,total);});
    if(pdf.emptyPages.length===pdf.pages)throw Error('No extractable text. Use OCR Studio first.');
    text=pdf.bodyMarkdown;warnings=pdf.warnings;
  }else if(['docx','odt','epub','mobi','azw','azw3'].includes(type)){
    if(['docx','odt','epub'].includes(type))inspectZip(new Uint8Array(await file.arrayBuffer()),20000,128*1024*1024,64*1024*1024);
    const {extractOfficeTokenText}=await import('../screens/ConvertScreen');
    ({text,warnings}=await extractOfficeTokenText(file));
  }else if(type==='xlsx'){
    inspectZip(new Uint8Array(await file.arrayBuffer()),20000,128*1024*1024,64*1024*1024);
    const {readTables}=await import('./data-converter');
    const tables=await readTables(file);text=JSON.stringify(tables);warnings=['Counts serialized worksheet values, not the original workbook or formatting.'];
  }else{
    const decoded=decodeText(new Uint8Array(await file.arrayBuffer()));text=decoded.text;warnings=decoded.warning?[decoded.warning]:[];
  }
  signal?.throwIfAborted();
  return {text,warnings};
}
