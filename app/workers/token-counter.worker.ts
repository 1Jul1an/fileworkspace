import {runTokenBatch,type WorkerRequest,type WorkerResponse,type ExtractedText} from '../lib/token-batch';
import {getCounter} from '../lib/token-runtime';

// Keep worker globals structurally typed without adding conflicting DOM/WebWorker libs.
const port=self as unknown as {postMessage:(message:WorkerResponse)=>void;onmessage:((event:MessageEvent<WorkerRequest>)=>void)|null};
let started=false,nextId=0;
let pending:{id:number;resolve:(value:ExtractedText)=>void;reject:(reason:Error)=>void}|undefined;
port.onmessage=({data})=>{
  if(data.type==='start'){
    if(started)return;started=true;
    void runTokenBatch(data.job,{
      counter:getCounter,
      extract:file=>new Promise<ExtractedText>((resolve,reject)=>{
        const id=++nextId;pending={id,resolve,reject};port.postMessage({type:'extract',id,file});
      }),
      progress:message=>port.postMessage({type:'progress',message}),
      row:row=>port.postMessage({type:'row',row}),
    }).then(()=>port.postMessage({type:'done'}),e=>port.postMessage({type:'fatal',error:e instanceof Error?e.message:String(e)}));
  }else if(pending&&data.id===pending.id){
    const request=pending;pending=undefined;
    if(data.type==='extracted')request.resolve(data.data);else request.reject(Error(data.error));
  }
};
