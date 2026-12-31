import {useRef,useState} from 'react';
import {callBackend} from '../lib/backend';
import {downloadBlob} from '../lib/xlsx';
import {Alert} from '../components/ui';
import {useLoad} from './kit';

type Status={loaded:boolean;version?:string;status?:string;revision?:string;source?:string;updatedAt?:string;programCount?:number};
const api='/api/admin/maturity/';
const button='min-h-11 rounded-xl border border-line bg-panel px-3 py-2 text-sm font-semibold text-ink disabled:opacity-50';
export default function MaturityCatalogAdmin({canWrite}:{canWrite:boolean}){
 const {data,error,reload}=useLoad(()=>callBackend<Status>(api+'status'),[]),[busy,setBusy]=useState(''),[notice,setNotice]=useState(''),[problem,setProblem]=useState(''),[replace,setReplace]=useState(false),[confirm,setConfirm]=useState(''),[candidate,setCandidate]=useState<{json:string;revision:string;added:string[];updated:string[];removed:string[]}|null>(null),file=useRef<HTMLInputElement>(null);
 async function act(action:'sample'|'export'|'sync'){
  setBusy(action);setProblem('');setNotice('');try{
   if(action==='sample'||action==='export'){const r=await callBackend<{json:string}>(api+action);downloadBlob(new Blob([r.json],{type:'application/json'}),action==='sample'?'MEMS_Maturity_Sample.json':'MEMS_Maturity_Master.json');}
   else{await callBackend(api+'sync');setNotice('GitHub master synchronized to the database.');reload();}
  }catch(e){setProblem(e instanceof Error?e.message:String(e));}finally{setBusy('')}
 }
 async function prepare(f:File|undefined){setCandidate(null);if(!f||!data?.revision)return;setBusy('preview');setProblem('');setNotice('');try{
  if(f.size>8_000_000)throw new Error('Choose a catalog under 8 MB.');const json=await f.text(),incoming=JSON.parse(json);if(!Array.isArray(incoming.programs)||!incoming.programs.length)throw new Error('The file must contain maturity programs.');
  const current=await callBackend<{json:string;revision:string}>(api+'export'),old=JSON.parse(current.json),oldCodes=new Set<string>(old.programs.map((p:{code:string})=>p.code)),newCodes=new Set<string>(incoming.programs.map((p:{code:string})=>p.code));
  setCandidate({json,revision:current.revision,added:[...newCodes].filter(c=>!oldCodes.has(c)),updated:[...newCodes].filter(c=>oldCodes.has(c)),removed:replace?[...oldCodes].filter(c=>!newCodes.has(c)):[]});
 }catch(e){setProblem(e instanceof Error?e.message:String(e));}finally{setBusy('');if(file.current)file.current.value='';}}
 async function upload(){if(!candidate)return;setBusy('upload');setProblem('');setNotice('');try{
  await callBackend(api+'upload',{json:candidate.json,revision:candidate.revision,replace,confirm});setNotice('Master saved to GitHub and synchronized to the database.');setConfirm('');setCandidate(null);reload();
 }catch(e){setProblem(e instanceof Error?e.message:String(e));}finally{setBusy('');}}
 return <section className='space-y-3 rounded-2xl border border-line bg-panel p-4 text-ink'>
  <h2 className='font-semibold'>Organization Maturity master catalog</h2>
  <p className='text-sm text-muted'>GitHub is the master source. Assessments use the synchronized database catalog.</p>
  {(error||problem)&&<Alert tone='error'>{problem||error}</Alert>}{notice&&<p role='status' className='text-sm text-brand'>{notice}</p>}
  {data&&<p className='text-sm'>{data.loaded?`${data.programCount} programs · ${data.version} · ${data.status}`:'The master has not yet been synchronized.'}{data.updatedAt&&<span className='block text-xs text-muted'>Last synchronized {new Date(data.updatedAt).toLocaleString()} · {data.source}</span>}</p>}
  {data?.status==='starter'&&<p className='rounded-xl border border-line bg-page p-3 text-sm text-soft'>The program and theme structure is installed with limited starter criteria. It is not a complete assessment library.</p>}
  <div className='flex flex-wrap gap-2'><button type='button' className={button} disabled={!!busy} onClick={()=>void act('sample')}>Download sample structure</button><button type='button' className={button} disabled={!!busy||!data?.loaded} onClick={()=>void act('export')}>Download current master</button>{canWrite&&<button type='button' className={button} disabled={!!busy} onClick={()=>void act('sync')}>Sync from GitHub</button>}</div>
  {canWrite&&<div className='space-y-2 rounded-xl border border-line bg-page p-3'><p className='text-sm font-semibold'>Upload master data</p><p className='text-xs text-muted'>The JSON uses the same format as the downloads. Updates merge by program code; the file is published to GitHub and then synchronized to the database.</p><label className='flex min-h-11 items-center gap-2 text-sm'><input type='checkbox' checked={replace} onChange={e=>{setReplace(e.target.checked);setConfirm('');setCandidate(null)}}/> Replace the entire master catalog</label>{replace&&<label className='block text-sm'>Type REPLACE MASTER<input value={confirm} onChange={e=>setConfirm(e.target.value)} className='mt-1 min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-ink'/></label>}<input ref={file} type='file' accept='.json,application/json' disabled={!!busy||!data?.loaded} onChange={e=>void prepare(e.target.files?.[0])} className='block max-w-full text-sm'/>{candidate&&<div className='space-y-2 rounded-xl border border-line bg-panel p-3 text-sm'><p className='font-semibold'>Review before publishing</p><p>New: {candidate.added.join(', ')||'None'}</p><p>Existing codes to replace: {candidate.updated.join(', ')||'None'}</p><p>Codes to remove: {candidate.removed.join(', ')||'None'}</p><button type='button' className={button} disabled={!!busy||(replace&&confirm!=='REPLACE MASTER')} onClick={()=>void upload()}>Publish to GitHub and sync</button></div>}{busy&&<p className='text-xs text-muted'>Working…</p>}</div>}
 </section>;
}
