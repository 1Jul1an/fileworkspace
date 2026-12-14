import names from './text-unicode-names.json';

export const categories = {
  spaces: ['Unusual whitespace', 'Nonstandard spacing and line separators; common in typography.'],
  invisible: ['Invisible format characters', 'Zero-width spacing, joining and formatting; some are linguistically meaningful.'],
  bidi: ['Bidirectional controls', 'Direction controls for right-to-left text; may affect display order.'],
  variation: ['Variation selectors', 'Emoji and ideographic variants; removal can change meaning or appearance.'],
  tags: ['Unicode tags', 'Invisible tag-plane characters, also used in emoji flag sequences.'],
  fillers: ['Invisible fillers', 'Blank-looking Braille, Hangul and other filler characters.'],
  controls: ['Control characters', 'Nonstandard C0/C1 controls; tabs and regular line breaks are excluded.'],
  compatibility: ['Compatibility forms', 'Ligatures and compatibility forms that change under NFKC.'],
  confusable: ['Mixed-script lookalikes', 'Selected Latin/Greek/Cyrillic lookalikes in mixed-script words; not a full spoof detector.'],
  marks: ['Combining marks', 'Accent and other combining marks; often essential for language.'],
  unusual: ['Other unusual code points', 'Private use, unassigned, noncharacters, invalid surrogates or replacement characters.'],
} as const;
export type Category = keyof typeof categories;
export type Action = 'keep' | 'remove' | 'space' | 'normalize';
export type Normalization = 'none'|'NFC'|'NFD'|'NFKC'|'NFKD';
export type Rules = { actions: Partial<Record<Category,Action>>; overrides: Record<string,Action>; normalization:Normalization; underscore:boolean; collapse:boolean; trimEnd:boolean; tabs:boolean; blankLines:boolean; dedupe:boolean; sort:boolean; typography:boolean; ascii:boolean; lineEndings:boolean; casing:'none'|'upper'|'lower'|'snake'|'kebab'|'camel'; find:string; replace:string; regex:boolean; };
export const defaultRules:Rules={actions:{},overrides:{},normalization:'none',underscore:false,collapse:false,trimEnd:false,tabs:false,blankLines:false,dedupe:false,sort:false,typography:false,ascii:false,lineEndings:false,casing:'none',find:'',replace:'',regex:false};
export const presets:Record<string,Partial<Rules>>={
  'Inspect only':{}, 'Spaces → underscores':{underscore:true},
  'Clean copy':{actions:{spaces:'normalize',invisible:'keep',controls:'remove'},overrides:{'U+200B':'remove','U+2060':'remove','U+FEFF':'remove','U+00AD':'remove'}},
  'RAG ready':{actions:{spaces:'normalize',controls:'remove'},overrides:{'U+200B':'remove','U+FEFF':'remove','U+00AD':'remove','U+2060':'remove'},normalization:'NFC'},
  'PDF cleanup':{actions:{spaces:'normalize',controls:'remove',compatibility:'normalize'},overrides:{'U+00AD':'remove','U+200B':'remove','U+FEFF':'remove'},lineEndings:true},
  'Filename text':{actions:{spaces:'normalize',controls:'remove'},underscore:true,collapse:true},
  'Strict ASCII':{ascii:true,typography:true,normalization:'NFKD'},
  'Aggressive invisible cleanup':{actions:{spaces:'normalize',invisible:'remove',bidi:'remove',variation:'remove',tags:'remove',fillers:'remove',controls:'remove'}},
};
export function preset(name:string):Rules {return {...defaultRules,...presets[name],actions:{...presets[name]?.actions},overrides:{...presets[name]?.overrides}};}
export const codeOf=(cp:number)=>'U+'+cp.toString(16).toUpperCase().padStart(4,'0');
const unicodeNames:Record<string,string>=names;
const explicitNames:Record<number,string>={0:'NULL',7:'BELL',8:'BACKSPACE',11:'LINE TABULATION',12:'FORM FEED',27:'ESCAPE',127:'DELETE',133:'NEXT LINE',0x2065:'UNASSIGNED DEFAULT IGNORABLE',0xfffd:'REPLACEMENT CHARACTER',0xe0000:'RESERVED TAG CODE POINT'};
const confusable:Record<string,string>={
  'Α':'A','Β':'B','Ε':'E','Ζ':'Z','Η':'H','Ι':'I','Κ':'K','Μ':'M','Ν':'N','Ο':'O','Ρ':'P','Τ':'T','Υ':'Y','Χ':'X','ο':'o','ρ':'p','ν':'v','ι':'i','κ':'k','ϲ':'c','Ϲ':'C',
  'А':'A','В':'B','С':'C','Е':'E','Н':'H','І':'I','Ј':'J','К':'K','М':'M','О':'O','Р':'P','Ѕ':'S','Т':'T','У':'Y','Х':'X','а':'a','с':'c','е':'e','і':'i','ј':'j','о':'o','р':'p','ѕ':'s','у':'y','х':'x','ԁ':'d','ԛ':'q','ԝ':'w','ӏ':'l','Ь':'b','ѵ':'v',
};
const latin=/\p{Script=Latin}/u, greek=/\p{Script=Greek}/u, cyrillic=/\p{Script=Cyrillic}/u;
const reWord=/[\p{L}\p{M}\p{N}_]+/gu;
export function mixedLookalikes(text:string):Set<number>{const offsets=new Set<number>();for(const m of text.matchAll(reWord)){const word=m[0];if(!latin.test(word)||!(greek.test(word)||cyrillic.test(word)))continue;let i=m.index??0;for(const c of word){if(Object.prototype.hasOwnProperty.call(confusable,c))offsets.add(i);i+=c.length;}}return offsets;}
export function categoryOf(c:string,mixed=false):Category|null {
  const cp=c.codePointAt(0)!;
  if(c===' '||c==='\t'||c==='\n'||c==='\r')return null;
  if(/\p{Bidi_Control}/u.test(c)||cp>=0x206a&&cp<=0x206f)return 'bidi';
  if(/\p{Variation_Selector}/u.test(c))return 'variation';
  if(cp>=0xe0000&&cp<=0xe007f)return 'tags';
  if([0x115f,0x1160,0x3164,0xffa0,0x2800,0x1d159].includes(cp))return 'fillers';
  if(/\p{White_Space}/u.test(c))return 'spaces';
  if(/\p{Cc}/u.test(c))return 'controls';
  if(/\p{Default_Ignorable_Code_Point}|\p{Cf}/u.test(c))return 'invisible';
  if(cp===0xfffd||/\p{Co}|\p{Cs}|\p{Cn}|\p{Noncharacter_Code_Point}/u.test(c))return 'unusual';
  if(mixed)return 'confusable';
  if(/\p{M}/u.test(c))return 'marks';
  if(c.normalize('NFKC')!==c.normalize('NFC'))return 'compatibility';
  return null;
}
export function nameOf(cp:number,cat:Category):string {return explicitNames[cp]??unicodeNames[String(cp)]??(cat==='confusable'?`Lookalike of ${confusable[String.fromCodePoint(cp)]}`:categories[cat][0]);}
export type Position={offset:number;character:number;line:number;column:number};
export type Finding={code:string;name:string;category:Category;count:number;positions:Position[];example:string;};
export type Analysis={characters:number;words:number;bytes:number;lines:number;estimatedTokens:number;ordinarySpaces:number;tabs:number;repeatedSpaceRuns:number;trailingWhitespaceLines:number;findings:Finding[];totalFindings:number;};
export function analyze(text:string):Analysis {
  const mixed=mixedLookalikes(text), found=new Map<string,Finding>();let offset=0,character=0,line=1,column=1,ordinarySpaces=0,tabs=0,totalFindings=0,prevCR=false;
  for(const c of text){character++;const cat=categoryOf(c,mixed.has(offset));if(c===' ')ordinarySpaces++;if(c==='\t')tabs++;
    if(cat){const cp=c.codePointAt(0)!,code=codeOf(cp);let f=found.get(code);if(!f){f={code,name:nameOf(cp,cat),category:cat,count:0,positions:[],example:cat==='confusable'?confusable[c]:''};found.set(code,f);}f.count++;totalFindings++;if(f.positions.length<100)f.positions.push({offset,character,line,column});}
    offset+=c.length;if(c==='\r'){line++;column=1;}else if(c==='\n'){if(!prevCR)line++;column=1;}else column++;prevCR=c==='\r';
  }
  return {characters:character,words:(text.match(/\S+/gu)||[]).length,bytes:new TextEncoder().encode(text).length,lines:text?line:0,estimatedTokens:Math.ceil(character/4),ordinarySpaces,tabs,repeatedSpaceRuns:(text.match(/ {2,}/g)||[]).length,trailingWhitespaceLines:(text.match(/[ \t]+(?=\r?\n|\r|$)/g)||[]).length,findings:Array.from(found.values()).sort((a,b)=>b.count-a.count||a.code.localeCompare(b.code)),totalFindings};
}
const typographyMap:Record<string,string>={'‘':"'",'’':"'",'‚':"'",'‛':"'",'“':'"','”':'"','„':'"','‟':'"','–':'-','—':'-','−':'-','…':'...'};
export function transform(text:string,r:Rules):string {
  const mixed=mixedLookalikes(text);let offset=0;let out='';
  for(const c of text){const cat=categoryOf(c,mixed.has(offset));offset+=c.length;const action=r.overrides[codeOf(c.codePointAt(0)!)]??(cat?r.actions[cat]:undefined)??'keep';
    if(action==='remove')continue;
    if(action==='space'){out+=' ';continue;}
    if(action==='normalize'){if(cat==='spaces')out+=c==='\u2028'||c==='\u2029'||c==='\u0085'||c==='\u000b'||c==='\u000c'?'\n':' ';else if(cat==='confusable')out+=confusable[c]??c;else out+=c.normalize('NFKC');continue;}
    out+=c;
  }
  if(r.normalization!=='none')out=out.normalize(r.normalization);
  if(r.typography)out=out.replace(/[‘’‚‛“”„‟–—−…]/g,c=>typographyMap[c]);
  if(r.lineEndings)out=out.replace(/\r\n?/g,'\n');
  if(r.tabs)out=out.replace(/\t/g,' ');
  if(r.collapse)out=out.replace(/ {2,}/g,' ');
  if(r.trimEnd)out=out.replace(/[ \t]+(?=\r?\n|\r|$)/g,'');
  if(r.blankLines||r.dedupe||r.sort){let lines=out.split(/\r\n|\r|\n/);if(r.blankLines)lines=lines.filter(x=>x.trim()!=='');if(r.dedupe)lines=Array.from(new Set(lines));if(r.sort)lines.sort((a,b)=>a.localeCompare(b));out=lines.join('\n');}
  if(r.find)out=r.regex?out.replace(new RegExp(r.find,'gu'),r.replace):out.split(r.find).join(r.replace);
  if(r.casing==='upper')out=out.toUpperCase();else if(r.casing==='lower')out=out.toLowerCase();else if(r.casing!=='none'){const words=out.trim().split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean).map(w=>w.toLowerCase());out=r.casing==='camel'?words.map((w,i)=>i?w[0].toUpperCase()+w.slice(1):w).join(''):words.join(r.casing==='snake'?'_':'-');}
  if(r.ascii)out=out.replace(/[^\x00-\x7f]/gu,'');
  if(r.underscore)out=out.replace(/ /g,'_');return out;
}
export function decodeTextFile(bytes:Uint8Array):string{let enc='utf-8';if(bytes[0]===0xff&&bytes[1]===0xfe)enc='utf-16le';else if(bytes[0]===0xfe&&bytes[1]===0xff)enc='utf-16be';return new TextDecoder(enc,{fatal:true,ignoreBOM:true}).decode(bytes);}
export type Encoding='base64-encode'|'base64-decode'|'url-encode'|'url-decode'|'html-encode'|'html-decode';
export function encodeOperation(text:string,op:Encoding):string {switch(op){case 'base64-encode':{const bytes=new TextEncoder().encode(text);let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);}case 'base64-decode':return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Uint8Array.from(atob(text),c=>c.charCodeAt(0)));case 'url-encode':return encodeURIComponent(text);case 'url-decode':return decodeURIComponent(text);case 'html-encode':return text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));case 'html-decode':return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(amp|lt|gt|quot|apos|nbsp));/gi,(whole,hex,dec,named)=>{if(named)return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:'\u00a0'} as Record<string,string>)[named.toLowerCase()]??whole;const cp=hex?parseInt(hex,16):Number(dec);return cp>=0&&cp<=0x10ffff&&!(cp>=0xd800&&cp<=0xdfff)?String.fromCodePoint(cp):whole;});}}

// A paginated, display-only view. Scan the entire string for mixed-script context,
// but never rely on the capped position lists from analyze().
export const highlightPageSize = 12000;
export function highlightTotals(text:string):Partial<Record<Category,number>> {
  const totals:Partial<Record<Category,number>>={},mixed=mixedLookalikes(text);let offset=0;
  for(const c of text){const cat=categoryOf(c,mixed.has(offset));if(cat)totals[cat]=(totals[cat]??0)+1;offset+=c.length;}
  return totals;
}
export type HighlightRun = {text:string; offset:number; category?:Category; code?:string; name?:string; label?:string};
export function highlightPage(text:string, selected:readonly Category[], requestedPage=0) {
  const pages=Math.max(1,Math.ceil(text.length/highlightPageSize));
  const page=Math.max(0,Math.min(pages-1,Math.trunc(requestedPage)||0));
  const boundary=(offset:number)=>offset>0&&offset<text.length&&/[\uDC00-\uDFFF]/.test(text[offset])&&/[\uD800-\uDBFF]/.test(text[offset-1])?offset-1:offset;
  const start=boundary(page*highlightPageSize),end=boundary(Math.min(text.length,(page+1)*highlightPageSize));
  const active=new Set(selected),mixed=mixedLookalikes(text);
  const runs:HighlightRun[]=[];let offset=start,count=0,plain='',plainStart=start;
  const flush=()=>{if(plain){runs.push({text:plain,offset:plainStart});plain='';}};
  for(const c of text.slice(start,end)){
    const cat=categoryOf(c,mixed.has(offset));
    if(cat&&active.has(cat)){
      flush();const cp=c.codePointAt(0)!,code=codeOf(cp);
      // Invisible and layout-changing characters get visible labels, not raw controls.
      const visible=cat==='confusable'||cat==='compatibility'||cat==='marks'&&!/\p{Default_Ignorable_Code_Point}/u.test(c);
      runs.push({text:c,offset,category:cat,code,name:nameOf(cp,cat),label:visible?(cat==='marks'?'◌':'')+c:`[${code}]`});count++;
    }else{if(!plain)plainStart=offset;plain+=c;}
    offset+=c.length;
  }
  flush();return {runs,count,page,pages,start,end};
}
