import {useEffect,useRef,useState} from 'react';
import {callBackend} from '../lib/backend';
import {Alert} from '../components/ui';
import {Button} from '../admin/kit';

type Result={available:boolean;created:number;total:number;manualMatches:string[];message:string};
export default function LoadDefaultAssemblies({pendingIds,count,onLoaded}:{pendingIds:string[];count?:number;onLoaded:()=>void}){
 const key=pendingIds.join('|');
 const refresh=useRef(onLoaded);
 refresh.current=onLoaded;
 const [attempt,setAttempt]=useState(0),[progress,setProgress]=useState(''),[error,setError]=useState('');
 useEffect(()=>{
  let live=true;
  const ids=key?key.split('|'):[];
  if(!ids.length){setProgress('');setError('');return;}
  setError('');setProgress('Preparing default assemblies…');
  void Promise.resolve().then(async()=>{
   const failures:string[]=[];
   for(let i=0;i<ids.length;i++){
    if(!live)return;
    setProgress('Loading catalogue defaults '+(i+1)+' / '+ids.length+'…');
    try{
     const r=await callBackend<Result>('/api/org/structure/default-assemblies',{equipmentId:ids[i]});
     if(!r.available)failures.push(ids[i]+': '+r.message);
    }catch(e){failures.push(ids[i]+': '+(e instanceof Error?e.message:'Could not load defaults.'));}
   }
   if(!live)return;
   setProgress('');
   if(failures.length)setError(failures.join(' · '));else refresh.current();
  });
  return()=>{live=false;};
 },[key,attempt]);
 return <div className='space-y-1'>
 {typeof count==='number'&&<p className='text-xs text-soft'>{count} assembly records · installed configuration and safety controls require verification.</p>}
 {progress&&<p role='status' className='text-xs text-soft'>{progress}</p>}
 {error&&<><Alert tone='error'>{error}</Alert><Button type='button' variant='secondary' onClick={()=>setAttempt(n=>n+1)}>Retry failed default loading</Button></>}
 </div>;
}
