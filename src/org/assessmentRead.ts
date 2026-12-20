import {callBackend} from '../lib/backend';

// A stalled read must offer a retry without discarding the assessment draft.
// No automatic retries of writes, and no assumption that an empty register was read.
export async function assessmentRead<T>(path:string,body:Record<string,unknown>,label:string):Promise<T>{
 const controller=new AbortController();
 let timer:number|undefined;
 try{
  const timeout=new Promise<never>((_,reject)=>{
   timer=window.setTimeout(()=>{
    reject(new Error(label+' timed out. Check your connection and retry.'));
    controller.abort();
   },45000);
  });
  return await Promise.race([callBackend<T>(path,body,controller.signal),timeout]);
 }finally{window.clearTimeout(timer);}
}
