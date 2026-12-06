import {useState} from 'react';
import {callBackend} from '../lib/backend';
import {Button,Card,Spinner,useLoad} from '../admin/kit';
import {Alert,Field,TextArea} from '../components/ui';
type Entry={sequence:number;revision:string;type:string;byName:string;by:string;at:string;copies?:number;reason?:string};
type Register={revision:string;events:Entry[];pdf?:string};
export default function MntPmPaperPrint({code,onClose}:{code:string;onClose:()=>void}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<Register>('/api/org/mnt/operations',{action:'pm_paper_register',code}),[code]);
 const [revision,setRevision]=useState(''),[copies,setCopies]=useState(1),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[mutationId,setMutationId]=useState('');
 async function generate(){
  setBusy(true);setMessage('');
  try{
   const r=await callBackend<Register>('/api/org/mnt/operations',{action:'pm_paper_generate',code});
   if(!r.pdf||!r.revision)throw Error('No PDF returned.');
   const bytes=Uint8Array.from(atob(r.pdf),x=>x.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
   const a=document.createElement('a');a.href=url;a.download=code+'-'+r.revision+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
   setRevision(r.revision);setConfirmed(false);setMutationId('');setMessage('PDF generated or retrieved. Print locally and confirm only after physical printing.');reload();
  }catch(e){setMessage(e instanceof Error?e.message:'PDF generation failed');}finally{setBusy(false);}
 }
 async function record(){
  if(!confirmed||!revision||!Number.isSafeInteger(copies)||copies<1)return;
  setBusy(true);setMessage('');
  const id=mutationId||crypto.randomUUID();setMutationId(id);
  try{
   await callBackend('/api/org/mnt/operations',{action:'pm_paper_printed',code,revision,copies,reason,mutationId:id});
   setConfirmed(false);setMutationId('');setReason('');setMessage('Physical print confirmation recorded. This is not authorization to execute.');reload();
  }catch(e){setMessage(e instanceof Error?e.message:'Confirmation failed');}finally{setBusy(false);}
 }
 const reprint=!!data?.events.some(e=>e.type==='printed'&&e.revision===revision);
 return <Card className='space-y-3'><div className='flex items-center justify-between gap-2'><h3 className='font-semibold'>Paper checklist · {code}</h3><Button variant='secondary' disabled={busy} onClick={onClose}>Close</Button></div><Alert tone='info'>Generation and confirmed physical printing are separate events. This checklist does not authorize work or replace the approved maintenance window and safety controls.</Alert>{error?<Alert tone='error'>{error}</Alert>:loading&&!data?<Spinner/>:<><Button disabled={busy} onClick={generate}>Generate / retrieve PDF</Button>{revision&&<div className='space-y-2 rounded-lg border border-line p-3'><p className='text-xs break-all'>Revision: {revision}</p><Field label='Copies physically printed' type='number' min={1} value={copies} disabled={busy} onChange={e=>{setCopies(Number(e.target.value));setMutationId('');}}/><TextArea label={reprint?'Reprint reason (required)':'Printing note (optional)'} value={reason} disabled={busy} onChange={e=>{setReason(e.target.value);setMutationId('');}}/><label className='flex items-center gap-2 text-sm'><input type='checkbox' checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>I confirm these copies have physically printed.</label><Button disabled={busy||!confirmed||!Number.isSafeInteger(copies)||copies<1||reprint&&!reason.trim()} onClick={record}>Record physical printing</Button></div>}<h4 className='font-medium'>Printing register</h4>{data?.events.map(e=><div key={e.sequence} className='border-t border-line pt-2 text-sm'><p className='font-medium'>{e.type==='generated'?'PDF generated':e.type==='printed'?'Physical printing confirmed':e.type}{e.copies?' · '+e.copies+' copies':''}</p><p className='text-xs text-soft'>{e.byName||e.by} · {e.at}</p><p className='text-xs break-all'>{e.revision}</p>{e.reason&&<p className='text-xs'>{e.reason}</p>}</div>)}{!data?.events.length&&<p className='text-sm text-soft'>No paper events recorded.</p>}</>}{message&&<p role='status' className='text-sm'>{message}</p>}</Card>;
}
