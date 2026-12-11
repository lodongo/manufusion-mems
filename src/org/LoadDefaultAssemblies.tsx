import {useState} from 'react';
import {Layers} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {Alert} from '../components/ui';
import {Button,Card} from '../admin/kit';
import {appConfirm} from '../components/dialogs';

export default function LoadDefaultAssemblies({equipmentId,count,onLoaded}:{equipmentId:string;count:number;onLoaded:()=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const load=async()=>{
  if(!await appConfirm('Load missing catalogue assembly definitions? Existing assemblies and BOMs will be retained. Installed quantities and maintenance safety controls remain unverified.'))return;
  setBusy(true);setError('');setMessage('');
  try{const r=await callBackend<{available:boolean;created:number;total:number;alreadyLoaded:number;manualMatches:string[];message:string}>('/api/org/structure/default-assemblies',{equipmentId});
   setMessage(r.available?r.created+' new · '+r.alreadyLoaded+' already loaded · '+r.total+' catalogue mappings. '+r.message:r.message);
   if(r.manualMatches.length)setMessage(m=>m+' Review matching names: '+r.manualMatches.join(', '));
   onLoaded();
  }catch(e){setError(e instanceof Error?e.message:'Default assemblies could not be loaded. Retry safely.');onLoaded();}
  finally{setBusy(false);}
 };
 return <Card className='space-y-2'><div className='flex items-center gap-2'><Layers className='h-5 w-5 text-brand'/><h3 className='font-semibold text-sm'>Equipment assemblies</h3></div><p className='text-xs text-soft'>{count} assembly records · catalogue defaults are candidates until installed configuration is verified.</p><Button variant='secondary' busy={busy} onClick={load}>Load missing default assemblies</Button>{message&&<Alert tone='info'>{message}</Alert>}{error&&<Alert tone='error'>{error}</Alert>}</Card>;
}
