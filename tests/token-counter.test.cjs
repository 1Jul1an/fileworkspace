const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const ts=require('typescript');
const root=path.resolve(__dirname,'..');
function load(relative,resolve=require){const file=path.join(root,relative);const out=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}});assert.equal(out.diagnostics.length,0);const m={exports:{}};new Function('require','exports','module',out.outputText)(resolve,m.exports,m);return m.exports;}
const engine=load('app/lib/token-counter.ts');
assert.equal(engine.estimateTokens(''),0);assert.equal(engine.estimateTokens('12345'),2);assert.equal(engine.estimateTokens('😀😀😀😀'),1);
for(const value of ['', 'A😀𝄞', '\ud800x\udfff', 'e\u0301'])assert.equal(engine.countCodePoints(value),Array.from(value).length);
assert.ok(engine.supported('a.PDF'));assert.ok(engine.supported('a.docx'));assert.ok(!engine.supported('a.exe'));
const rows=[{counts:{o200k:{count:0},cl100k:{count:3}}},{counts:{o200k:{count:5},cl100k:{error:'Unavailable'}}},{counts:{o200k:{error:'Bad file'}}}];
assert.deepEqual(engine.sumTokens(rows,'o200k'),{total:5,counted:2,complete:false});
assert.deepEqual(engine.sumTokens(rows.slice(0,2),'o200k'),{total:5,counted:2,complete:true});
assert.deepEqual(engine.sumTokens(rows,'mistral'),{total:0,counted:0,complete:false});
function zipDirectory(size=4){const b=Buffer.alloc(46+22);b.writeUInt32LE(0x02014b50,0);b.writeUInt32LE(size,24);b.writeUInt32LE(0x06054b50,46);b.writeUInt16LE(1,54);b.writeUInt16LE(1,56);b.writeUInt32LE(46,58);return b;}
assert.deepEqual(engine.inspectZip(zipDirectory()),{count:1,total:4});assert.throws(()=>engine.inspectZip(zipDirectory(0xffffffff)),/safety/);assert.throws(()=>engine.inspectZip(Buffer.from('not a zip')),/Invalid/);assert.throws(()=>engine.inspectZip(zipDirectory(),0),/limits/);
let loads=0;let fetches=[];const previous=global.fetch;global.fetch=async(url,options)=>{fetches.push([url,options]);return {ok:true,json:async()=>({})}};
const runtime=load('app/lib/token-runtime.ts',n=>{
 if(n==='./token-counter')return engine;
 if(n==='gpt-tokenizer/encoding/o200k_base'||n==='gpt-tokenizer/encoding/cl100k_base'){loads++;return {countTokens:(text,options)=>{assert.equal(options.disallowedSpecial.size,0);return text?2:0;}};}
 if(n==='@huggingface/tokenizers')return {Tokenizer:class {tokenize(text){return text.split(' ');}}};
 throw Error(n);
});
(async()=>{try{const a=await runtime.getCounter('o200k'),b=await runtime.getCounter('o200k');assert.equal(a,b);assert.equal(loads,1);assert.equal(a('hello world'),2);assert.equal(a(''),0);assert.equal((await runtime.getCounter('cl100k'))('x'),2);assert.equal((await runtime.getCounter('qwen'))('one two three'),3);assert.equal(fetches.length,2);for(const [url,opts] of fetches){assert.ok(url.startsWith('https://huggingface.co/Qwen/Qwen3-0.6B/resolve/main/tokenizer'));assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(opts.body,undefined);}assert.equal((await runtime.getCounter('estimate'))('abcde'),2);
 const JSZip=require('jszip');const mergeText=load('app/lib/merge-text.ts');
 const sources=load('app/lib/token-sources.ts',n=>n==='jszip'?JSZip:n==='./token-counter'?engine:require(n));
 const files=load('app/lib/token-files.ts',n=>n==='./token-counter'?engine:n==='./merge-text'?mergeText:n==='./pdf-markdown'?{convertPdf:async()=>({pages:2,emptyPages:[2],bodyMarkdown:'Sample PDF',warnings:['Page 2 missing text']})}:require(n));
 const batch=load('app/lib/token-batch.ts',n=>n==='./token-counter'?engine:n==='./merge-text'?mergeText:n==='./token-sources'?sources:require(n));
 const client=load('app/lib/token-worker-client.ts');
 const zip=new JSZip();zip.file('folder/a.txt','Hello world');zip.file('b.md','# Title');zip.file('skip.exe','not counted');zip.file('nested.zip','not expanded');
 const buffer=await zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
 const entries=[];let inflated=0;const originalLoad=JSZip.loadAsync;
 JSZip.loadAsync=async(...args)=>{const z=await originalLoad.apply(JSZip,args);for(const entry of Object.values(z.files)){const stream=entry.internalStream;entry.internalStream=function(...args){inflated++;return stream.apply(this,args);};}return z;};
 try{
 const iter=sources.iterateTokenFiles([new File([buffer],'books.zip'),new File(['other'],'direct.txt')]);
 assert.equal(inflated,0);const first=await iter.next();assert.equal(inflated,1);entries.push(first.value);
 assert.equal(await first.value.file.text(),'Hello world');assert.equal(inflated,1);
 for await(const entry of iter)entries.push(entry);assert.equal(inflated,2);
 }finally{JSZip.loadAsync=originalLoad;}
 assert.equal(entries.length,5);assert.equal(entries.filter(x=>x.file).length,3);assert.equal(entries.filter(x=>x.error).length,2);assert.equal(entries[0].name,'books.zip / folder/a.txt');assert.equal((await files.extractTokenText(entries[1].file)).text,'# Title');assert.equal((await files.extractTokenText(new File(['x'],'example.pdf'))).warnings[0],'Page 2 missing text');
 // Actual inflated bytes are checked before retaining a chunk, not only after decompression.
 let paused=false, handlers={};const fakeStream={on(event,fn){handlers[event]=fn;return this;},pause(){paused=true;},resume(){handlers.data(new Uint8Array(8));handlers.end();}};
 await assert.rejects(sources.readZipEntry({name:'oversized.txt',internalStream:()=>fakeStream},()=>{throw Error('Expanded budget exceeded');}),/budget exceeded/);assert.ok(paused);
 const large='x😀 '.repeat(1_050_001); // 4,200,004 UTF-16 units
 const bigFiles=Array.from({length:5},(_,i)=>new File([large],`large-${i}.txt`));
 const results=[],calls=[];let extracted=0;
 const dep={counter:async id=>value=>{assert.equal(value,large);calls.push([id,value.length]);return engine.estimateTokens(value);},extract:async()=>{extracted++;throw Error('Unexpected main-thread extraction');},progress:()=>{},row:r=>results.push(r)};
 await batch.runTokenBatch({input:{mode:'files',files:bigFiles},selected:['o200k','cl100k']},dep);
 assert.equal(calls.length,10);assert.ok(calls.every(([,length])=>length===large.length));assert.equal(extracted,0);
 assert.equal(results.length,5);assert.ok(results.every(r=>!r.error&&r.characters===3_150_003));assert.equal(engine.sumTokens(results,'o200k').complete,true);assert.equal(engine.sumTokens(results,'o200k').total,5*engine.estimateTokens(large));
 results.length=0;calls.length=0;await batch.runTokenBatch({input:{mode:'text',text:large},selected:['o200k','cl100k']},dep);assert.equal(calls.length,2);assert.equal(results[0].name,'Pasted text');assert.equal(results[0].characters,3_150_003);
 let attempts=0;results.length=0;await batch.runTokenBatch({input:{mode:'files',files:[new File(['a'],'one.txt'),new File(['b'],'two.txt'),new File(['x'],'bad.exe'),new File(['x'],'some.pdf')]},selected:['qwen','estimate']},{...dep,counter:async id=>{if(id==='qwen'){attempts++;throw Error('Offline');}return engine.estimateTokens;},extract:async()=>({text:'PDF text',warnings:['mocked PDF']}),row:r=>results.push(r)});assert.equal(attempts,1);assert.equal(results.length,4);assert.equal(results[0].counts.qwen.error,'Offline');assert.ok(results[2].error);assert.equal(results[3].warnings[0],'mocked PDF');
 // Worker bridge lifecycle: success, fatal, cancel, stale messages and cancellation while DOM extraction drains.
 function worker(){return {onmessage:null,onerror:null,onmessageerror:null,posts:[],terminations:0,postMessage(data){this.posts.push(data);},terminate(){this.terminations++;},emit(data){this.onmessage?.({data});}};}
 const input={input:{mode:'text',text:large},selected:['o200k']};
 let completed=0;const cb={progress:()=>{},row:()=>{completed++;},extract:async()=>({text:'office',warnings:[]})};
 for(let i=0;i<8;i++){const w=worker(),abort=new AbortController();const p=client.runTokenWorker(w,input,abort.signal,cb);assert.equal(w.posts[0].job.input.text,large);const stale=w.onmessage;w.emit({type:'row',row:{}});w.emit({type:'done'});assert.equal(await p,'done');assert.equal(w.terminations,1);assert.equal(w.onmessage,null);stale({data:{type:'row',row:{}}});abort.abort();assert.equal(w.terminations,1);}
 assert.equal(completed,8);
 {const w=worker(),abort=new AbortController();const p=client.runTokenWorker(w,input,abort.signal,cb);w.emit({type:'fatal',error:'Failure'});await assert.rejects(p,/Failure/);assert.equal(w.terminations,1);}
 {const w=worker(),abort=new AbortController();const p=client.runTokenWorker(w,input,abort.signal,cb);abort.abort();assert.equal(await p,'cancelled');assert.equal(w.terminations,1);}
 {const w=worker(),abort=new AbortController();let release,signal;const p=client.runTokenWorker(w,input,abort.signal,{...cb,extract:(_,s)=>{signal=s;return new Promise(resolve=>{release=resolve;});}});w.emit({type:'extract',id:1,file:new File(['x'],'sample.docx')});await Promise.resolve();abort.abort();assert.ok(signal.aborted);assert.equal(w.terminations,1);let done=false;p.then(()=>{done=true;});await Promise.resolve();assert.equal(done,false);release({text:large,warnings:[]});assert.equal(await p,'cancelled');assert.equal(w.posts.length,1);}
 {const w=worker(),abort=new AbortController();const p=client.runTokenWorker(w,input,abort.signal,cb);w.emit({type:'extract',id:1,file:new File(['x'],'sample.docx')});await new Promise(resolve=>setImmediate(resolve));assert.equal(w.posts[1].type,'extracted');assert.equal(w.posts[1].data.text,'office');w.emit({type:'done'});assert.equal(await p,'done');}
 console.log('PASS lazy real DEFLATE ZIP import, actual inflated-byte guard, full >4m UTF-16 document and >16m batch, pasted text, per-file failures');
 console.log('PASS repeated worker lifecycle, cancellation, stale-event suppression, deferred DOM extraction cleanup and partial results');
 const source=fs.readFileSync(path.join(root,'app/screens/TokenScreen.tsx'),'utf8');assert.ok(source.includes('route="tokens"'));assert.ok(source.includes('Paste text'));assert.ok(source.includes('Count tokens'));assert.ok(source.includes('Partial'));assert.ok(source.includes('new Worker(new URL('));assert.ok(source.includes('Cancel analysis'));assert.ok(source.includes('active.current?.abort()'));
 const css=fs.readFileSync(path.join(root,'app/globals.css'),'utf8');assert.match(css,/\.primary-button, \.secondary-button, \.ghost-button/);assert.match(css,/\.secondary-button:disabled/);
 console.log('PASS token counter: Unicode estimates, zero counts, partial totals, ZIP limits, mocked tokenizer adapters, asset-only downloads and shared buttons');
 }finally{global.fetch=previous;}})().catch(e=>{console.error(e);process.exitCode=1;});
