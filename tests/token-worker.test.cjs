// Real isolated worker thread; browser transport is adapted for Node's Blob/File
// structured-clone difference. Tokenizer packages are mocked, not the worker or ZIP logic.
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const ts=require('typescript');
const {Worker,isMainThread,parentPort}=require('node:worker_threads');
const root=path.resolve(__dirname,'..');
function load(relative,resolve=require){const file=path.join(root,relative);const out=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}});const m={exports:{}};new Function('require','exports','module',out.outputText)(resolve,m.exports,m);return m.exports;}
if(!isMainThread){
  const engine=load('app/lib/token-counter.ts');const merge=load('app/lib/merge-text.ts');
  const sources=load('app/lib/token-sources.ts',n=>n==='./token-counter'?engine:require(n));
  const batch=load('app/lib/token-batch.ts',n=>n==='./token-counter'?engine:n==='./merge-text'?merge:n==='./token-sources'?sources:require(n));
  global.self={onmessage:null,postMessage(data){parentPort.postMessage(data.type==='extract'?{...data,fileName:data.file.name}:data);}};
  load('app/workers/token-counter.worker.ts',n=>n==='../lib/token-batch'?batch:n==='../lib/token-runtime'?{getCounter:async id=>text=>{if(id==='o200k'){const end=performance.now()+200;while(performance.now()<end){/* CPU-bound mock */}}return engine.estimateTokens(text);}}:require(n));
  parentPort.on('message',data=>{if(data.type==='start'&&data.job.input.mode==='files')data.job.input.files=data.job.input.files.map(({name,blob})=>new File([blob],name));self.onmessage({data});});
}else{
  const client=load('app/lib/token-worker-client.ts');const JSZip=require('jszip');
  function isolated(){
    const thread=new Worker(__filename);let terminations=0;
    const adapter={onmessage:null,onerror:null,onmessageerror:null,postMessage(data){if(data.type==='start'&&data.job.input.mode==='files')data={...data,job:{...data.job,input:{mode:'files',files:data.job.input.files.map(file=>({name:file.name,blob:file}))}}};thread.postMessage(data);},terminate(){terminations++;void thread.terminate();}};
    const exited=new Promise(resolve=>thread.once('exit',resolve));
    thread.on('message',data=>{if(data.type==='extract')data.file=new File([data.file],data.fileName);adapter.onmessage?.({data});});
    thread.on('error',e=>adapter.onerror?.({message:e.message,preventDefault(){}}));thread.on('messageerror',()=>adapter.onmessageerror?.({}));
    return {adapter,exited,terminations:()=>terminations};
  }
  (async()=>{
    const large='x😀 '.repeat(1_050_001);const zip=new JSZip();zip.file('one.md',large);zip.file('two.txt',large);zip.file('skip.exe','x');
    const archive=new File([await zip.generateAsync({type:'uint8array',compression:'DEFLATE'})],'books.zip');
    let ticks=0,live=0;const timer=setInterval(()=>ticks++,10);
    async function run(input,cancel=false){
      const w=isolated();live++;const controller=new AbortController();let rows=[],before=ticks,started=false;
      try{
        const status=await client.runTokenWorker(w.adapter,{input,selected:['o200k','cl100k']},controller.signal,{progress:message=>{if(cancel&&!started&&message.startsWith('Counting')){started=true;setTimeout(()=>controller.abort(),30);}},row:row=>rows.push(row),extract:async(file)=>{assert.equal(file.name,'file.docx');return {text:'test office document',warnings:[]};}});
        assert.equal(w.terminations(),1);await w.exited;live--;return {status,rows,ticks:ticks-before};
      }finally{if(!w.terminations()){w.adapter.terminate();await w.exited;live--;}}
    }
    try{
      const batch=await run({mode:'files',files:[archive,new File(['office'],'file.docx')]});assert.equal(batch.status,'done');assert.equal(batch.rows.length,4);assert.equal(batch.rows[0].characters,3_150_003);assert.equal(batch.rows[0].counts.o200k.count,787_501);assert.ok(batch.rows[2].error);assert.ok(batch.ticks>5);
      for(let i=0;i<5;i++){const r=await run({mode:'text',text:large});assert.equal(r.status,'done');assert.equal(r.rows[0].characters,3_150_003);assert.ok(r.ticks>5);assert.equal(live,0);}
      const cancelled=await run({mode:'text',text:large},true);assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.rows.length,0);assert.equal(live,0);
      console.log('PASS real isolated Node worker thread: ZIP + extraction bridge, five repeated large-text runs, main-thread heartbeat, cancellation during CPU work, all seven threads exited (mock tokenizers; not browser bundling)');
    }finally{clearInterval(timer);}
  })().catch(e=>{console.error(e);process.exitCode=1;});
}
