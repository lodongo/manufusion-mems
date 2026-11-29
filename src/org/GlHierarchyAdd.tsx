import {useEffect,useRef,useState} from 'react';
import {Plus,X} from 'lucide-react';
import {Button} from '../admin/kit';
import {Alert,Field,SelectField} from '../components/ui';
import {customHierarchyCode,type GlHierarchy,type GlRow,type LocalGl} from '../../backend/orgGlBaseline';
type Row=GlRow & {active:boolean;local?:boolean;templateCode?:string};
const levels=[['classCode','className','GL category'],['categoryCode','categoryName','GL subcategory'],['groupCode','groupName','GL family']] as const;
const empty={classCode:'',className:'',categoryCode:'',categoryName:'',groupCode:'',groupName:''};
export default function GlHierarchyAdd({rows,master,initial,onClose,onAdd,onAdopt}:{rows:Row[];master:GlRow[];initial:Partial<GlHierarchy>;onClose:()=>void;onAdd:(l:LocalGl)=>void;onAdopt:(code:string)=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [h,setH]=useState<GlHierarchy>({...empty,...initial}),[newLevel,setNewLevel]=useState<number|null>(null),[newName,setNewName]=useState('');
 const [mode,setMode]=useState<'new'|'existing'>('new'),[code,setCode]=useState(''),[name,setName]=useState(''),[template,setTemplate]=useState(''),[existing,setExisting]=useState(''),[error,setError]=useState('');
 useEffect(()=>{dialog.current?.showModal()},[]);
 const clearAccount=()=>{setTemplate('');setExisting('');setError('')};
 const setLevel=(i:number,c:string,n:string)=>{setH(old=>{const next={...old};levels.forEach(([ck,nk],j)=>{if(j===i){next[ck]=c;next[nk]=n}else if(j>i){next[ck]='';next[nk]=''}});return next});setNewLevel(null);setNewName('');clearAccount()};
 const matches=(r:GlRow,depth:number)=>levels.slice(0,depth).every(([ck])=>r[ck]===h[ck]);
 const choices=(i:number)=>Array.from(new Map(rows.filter(r=>matches(r,i)&&r[levels[i][0]]).map(r=>[r[levels[i][0]],r[levels[i][1]]])).entries()).sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true}));
 const selectedRows=rows.filter(r=>matches(r,3));
 // Reference accounts for new branches inherit the closest existing standard classification.
 const templates=master.filter(r=>r.postable&&levels.every(([ck],i)=>{
  if(!h[ck]||h[ck].startsWith('ORG-'))return true;
  return !levels.slice(0,i).some(([parent])=>h[parent].startsWith('ORG-'))&&r[ck]===h[ck];
 }));
 const customClassRef=rows.find(r=>r.local&&r.classCode===h.classCode&&r.templateCode);
 const referenceClass=master.find(r=>r.code===customClassRef?.templateCode)?.classCode;
 const available=templates.filter(r=>!referenceClass||r.classCode===referenceClass);
 const ready=levels.every(([ck,nk])=>!!h[ck]&&!!h[nk]);
 const addNode=()=>{if(newLevel===null)return;try{const c=customHierarchyCode(newName);const old=choices(newLevel).find(([k])=>k===c);if(old&&old[1]!==newName.trim())throw Error('Classification code already exists with a different name.');setLevel(newLevel,c,newName.trim())}catch(e){setError(e instanceof Error?e.message:String(e))}};
 const save=()=>{try{
  if(!ready)throw Error('Select or add a category, subcategory and family.');
  if(mode==='existing'){const a=selectedRows.find(r=>r.code===existing&&!r.local&&!r.active);if(!a)throw Error('Select a MEMS account that is not adopted.');onAdopt(a.code);return}
  const suffix=code.trim().toUpperCase().replace(/^LOCAL-/,'');
  if(!/^[A-Z0-9_-]{1,40}$/.test(suffix)||!name.trim()||!available.some(r=>r.code===template))throw Error('Enter a unique account code, name and accounting reference.');
  if(rows.some(r=>r.code==='LOCAL-'+suffix))throw Error('This account code already exists.');
  onAdd({code:'LOCAL-'+suffix,name:name.trim(),templateCode:template,active:true,hierarchy:h});
 }catch(e){setError(e instanceof Error?e.message:String(e))}};
 return <dialog ref={dialog} onCancel={e=>{e.preventDefault();onClose()}} className='m-auto w-[min(96vw,640px)] max-h-[90dvh] overflow-auto rounded-2xl border border-line bg-panel p-4 text-ink shadow-xl backdrop:bg-black/60'>
 <header className='flex items-center justify-between gap-2'><h2 className='text-base font-bold'>Add GL account</h2><button type='button' aria-label='Close' onClick={onClose} className='min-h-11 min-w-11 rounded-xl border border-line'><X className='mx-auto h-5 w-5'/></button></header>
 <p className='my-2 text-sm text-muted'>Select or create each classification. New classifications are saved with the account for organization approval; the MEMS master is unchanged.</p>
 <div className='space-y-3'>{levels.map(([ck,nk,label],i)=>{
  const opts=choices(i),enabled=i===0||!!h[levels[i-1][0]];
  return <div key={ck} className='rounded-xl border border-line p-3 space-y-2'><div className='flex items-end gap-2'><div className='min-w-0 flex-1'><SelectField label={label} value={h[ck]} disabled={!enabled} onChange={e=>{const v=opts.find(([c])=>c===e.target.value);setLevel(i,v?.[0]??'',v?.[1]??'')}}><option value=''>Select {label.toLowerCase()}</option>{h[ck]&&!opts.some(([c])=>c===h[ck])&&<option value={h[ck]}>{h[ck]} · {h[nk]}</option>}{opts.map(([c,n])=><option key={c} value={c}>{c} · {n}</option>)}</SelectField></div><button type='button' aria-label={'Add '+label} disabled={!enabled} onClick={()=>{setNewLevel(i);setNewName('');setError('')}} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-brand disabled:opacity-40'><Plus className='h-5 w-5'/></button></div>
  {newLevel===i&&<><Field label={'New '+label.toLowerCase()+' name'} value={newName} maxLength={120} onChange={e=>setNewName(e.target.value)}/><Button variant='secondary' onClick={addNode}>Use new classification</Button></>}</div>;
 })}
 {ready&&<><SelectField label='GL account action' value={mode} onChange={e=>{setMode(e.target.value as 'new'|'existing');setError('')}}><option value='new'>Create organization GL account</option><option value='existing'>Adopt an existing MEMS GL account</option></SelectField>
 {mode==='existing'?<SelectField label='GL account' value={existing} onChange={e=>setExisting(e.target.value)}><option value=''>Select an unadopted account</option>{selectedRows.filter(r=>!r.local&&!r.active).map(r=><option key={r.code} value={r.code}>{r.code} · {r.name}</option>)}</SelectField>:<>
 <Field label='GL account code (LOCAL- prefix)' value={code} maxLength={46} onChange={e=>setCode(e.target.value)}/><Field label='GL account name' value={name} maxLength={120} onChange={e=>setName(e.target.value)}/>
 <SelectField label='Accounting reference (posting rules)' value={template} onChange={e=>setTemplate(e.target.value)}><option value=''>Choose accounting reference</option>{available.map(r=><option key={r.code} value={r.code}>{r.code} · {r.name}</option>)}</SelectField><p className='text-xs text-muted'>Reference supplies financial statement, normal balance and posting classification. It does not replace the hierarchy selected above or copy automatic transaction mappings.</p></>}</>}
 {error&&<Alert tone='error'>{error}</Alert>}
 <div className='sticky bottom-0 flex gap-2 border-t border-line bg-panel py-3'><Button variant='secondary' onClick={onClose}>Cancel</Button><Button disabled={!ready||newLevel!==null} onClick={save}>Add GL account to draft</Button></div></div>
 </dialog>;
}
