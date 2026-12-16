import type {TokenJob,WorkerRequest,WorkerResponse,ExtractedText} from './token-batch';
import type {TokenRow} from './token-counter';
type WorkerLike={postMessage:(message:WorkerRequest)=>void;terminate:()=>void;onmessage:((event:MessageEvent<WorkerResponse>)=>void)|null;onerror:((event:ErrorEvent)=>void)|null;onmessageerror:((event:MessageEvent)=>void)|null};
type Callbacks={progress:(message:string)=>void;row:(row:TokenRow)=>void;extract:(file:File,signal:AbortSignal)=>Promise<ExtractedText>};
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
// One dedicated worker per run. It is always terminated, including on success.
// Never fall back to synchronous tokenization on the UI thread.
export function runTokenWorker(worker:WorkerLike,job:TokenJob,signal:AbortSignal,callbacks:Callbacks):Promise<'done'|'cancelled'>{
  return new Promise((resolve,reject)=>{
    let finished=false;
    let extraction:Promise<void>|undefined;
    const extractionAbort=new AbortController();
    function finish(outcome:'done'|'cancelled'|Error){
      if(finished)return;finished=true;
      signal.removeEventListener('abort',cancel);
      worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;
      worker.terminate();extractionAbort.abort();
      // Office extraction uses DOM APIs and cannot be forcibly terminated; wait for its cleanup.
      const complete=()=>outcome instanceof Error?reject(outcome):resolve(outcome);
      if(extraction)void extraction.then(complete,complete);else complete();
    }
    function cancel(){callbacks.progress('Cancelling… waiting for any active document extraction to finish.');finish('cancelled');}
    worker.onerror=event=>{event.preventDefault();finish(Error(event.message||'Token worker failed. Try fewer tokenizers or smaller files.'));};
    worker.onmessageerror=()=>finish(Error('Could not read the token worker response.'));
    worker.onmessage=({data})=>{
      if(finished)return;
      if(data.type==='progress')callbacks.progress(data.message);
      else if(data.type==='row')callbacks.row(data.row);
      else if(data.type==='done')finish('done');
      else if(data.type==='fatal')finish(Error(data.error));
      else if(data.type==='extract'){
        if(extraction){finish(Error('Concurrent document extraction is not supported.'));return;}
        const {id,file}=data;
        extraction=Promise.resolve().then(async()=>{
          try{
            extractionAbort.signal.throwIfAborted();
            const result=await callbacks.extract(file,extractionAbort.signal);
            if(!finished)worker.postMessage({type:'extracted',id,data:result});
          }catch(e){
            if(!finished){try{worker.postMessage({type:'extract-error',id,error:message(e)});}catch(sendError){finish(Error(message(sendError)));}}
          }finally{extraction=undefined;}
        });
      }
    };
    signal.addEventListener('abort',cancel,{once:true});
    if(signal.aborted){cancel();return;}
    try{worker.postMessage({type:'start',job});}catch(e){finish(Error(message(e)));}
  });
}
