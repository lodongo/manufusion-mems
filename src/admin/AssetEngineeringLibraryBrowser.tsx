import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {ArrowLeft,BookOpen,CheckCircle2,Download,FileJson,GitBranch,Layers,Pencil,Plus,RotateCcw,Save,Send,ShieldCheck,Trash2,Upload,XCircle} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {Card,Button,Badge,Spinner,useLoad} from './kit';
import {Alert,Field,TextArea,SearchField} from '../components/ui';
import RichTable,{type Column} from '../components/RichTable';
import Sheet from '../components/Sheet';

// Asset Engineering Library: GitHub-sourced, database-served FMEA library with Admin review.
// Browse any release or draft at every level; in a draft, create, edit and delete at every level; upload a full JSON as a
// new draft; download a release or draft as JSON and the JSON schema; submit, return, approve (segregated) and activate.
// The server recomputes every derived value (RPN, risk scores, residual, decision-tree verdict, permits) on save.

type Row=Record<string,any>;
type Masters={hazards:Row[];energy:Row[];mitigations:Row[];injuries:Row[];impacts:Row[];permits:Row[];ppe:Row[];disciplines:Row[];frequencies:Row[];classes:Row[];subcategories:Row[];failureModes:Row[];activityTypes?:Row[];machineStates?:Row[];stepPhases?:Row[];measurementTypes?:Row[]};
type Status={activeReleaseId:string;activeSource:string;githubReleaseId:string;githubPending:boolean;githubRevision:string;activatedAt:string;activatedBy:string;releases:Row[];drafts:Row[];schemaVersion:string};
type Source={kind:'release';id:string}|{kind:'draft';id:string};
const API='/api/admin/asset/engineering/';
const call=<T,>(p:string,b:Record<string,unknown>={})=>callBackend<T>(API+p,b);
const DECISION_KEYS:Array<[string,string]>=[['routine','Routine task integral to production?'],['stop','Equipment must stop?'],['body','Body part enters the danger zone?'],['door','Guard or door opened or bypassed?'],['moving','Moving parts or stored energy possible?'],['otherExposure','Other hazardous energy exposure?'],['nonEnergy','Other hazards or permit conditions?'],['inching','Controlled inching needed?'],['minorProtected','Minor servicing with validated safeguards?'],['loss','Full isolation causes substantial loss?'],['infeasible','Full isolation infeasible or less safe?'],['partial','Unrelated energy can be isolated?']];
const STATES=['RUNNING','STOPPED_ISOLATED','STOPPED_NOT_ISOLATED','CONTROLLED_TEST','REMOVED_TO_WORKSHOP','OFFLINE_STANDBY','NO_INTERVENTION'];
const FOLLOW_TRIGGERS=['UNACCEPTABLE_RESULT_OR_DEFECT','CRITICAL_CONTROL_FAILED_OR_UNSAFE','RECURRING_FAILURE_OR_DEFECT','FUNCTIONAL_FAILURE_FOUND'];
const FOLLOW_ACTIONS=['PROPOSE_LINKED_WORK_REQUEST','PROPOSE_APPROVED_INTERVENTION_OR_CONDITION_RECHECK','STOP_WORK_AND_MAINTAIN_SAFE_HOLD','PROPOSE_RCA_OR_EFFECTIVENESS_REVIEW'];
const words=(c:string)=>c.charAt(0)+c.slice(1).toLowerCase().replaceAll('_',' ');
const NATURES=['CHECK','DO','CHECK_AND_DO'];
const band=(b:string)=>b==='Critical'||b==='High'?'danger':b==='Moderate'?'warn':'brand';
function download(name:string,data:unknown){
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,1)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
const clone=<T,>(v:T):T=>JSON.parse(JSON.stringify(v));

// ---------------------------------------------------------------------------------------------------------------
// Generic record editor with verification
// ---------------------------------------------------------------------------------------------------------------
type Opt={code:string;label:string};
type FieldDef={key:string;label:string;type:'text'|'textarea'|'int'|'select'|'multi'|'list'|'bool'|'rows';required?:boolean;min?:number;max?:number;maxLength?:number;options?:Opt[];rows?:FieldDef[];hint?:string};
function verify(defs:FieldDef[],v:Row):string[]{
 const errs:string[]=[];
 for(const d of defs){
  const x=v[d.key];
  if(d.type==='int'){if(x===''||x===undefined||x===null){if(d.required)errs.push(d.label+' is required');continue;}const n=Number(x);if(!Number.isInteger(n)||(d.min!==undefined&&n<d.min)||(d.max!==undefined&&n>d.max))errs.push(d.label+' must be a whole number'+(d.min!==undefined?' from '+d.min:'')+(d.max!==undefined?' to '+d.max:''));}
  else if(d.type==='text'||d.type==='textarea'||d.type==='select'){const s=String(x??'').trim();if(d.required&&!s)errs.push(d.label+' is required');else if(d.min&&s&&s.length<d.min)errs.push(d.label+' needs at least '+d.min+' characters');if(d.maxLength&&s.length>d.maxLength)errs.push(d.label+' is longer than '+d.maxLength+' characters');}
  else if(d.type==='multi'||d.type==='list'||d.type==='rows'){const a=Array.isArray(x)?x:[];if(d.required&&!a.length)errs.push('Add at least one '+d.label.toLowerCase());if(d.type==='rows')a.forEach((r:Row,i:number)=>verify(d.rows||[],r).forEach(e=>errs.push(d.label+' '+(i+1)+': '+e)));}
 }
 return errs;
}
function SearchSelect({value,options,onChange,placeholder}:{value:string;options:Opt[];onChange:(v:string)=>void;placeholder?:string}){
 const [q,setQ]=useState(''),[open,setOpen]=useState(false);
 const cur=options.find(o=>o.code===value);
 const list=useMemo(()=>{const t=q.trim().toLowerCase();return options.filter(o=>!t||(o.code+' '+o.label).toLowerCase().includes(t)).slice(0,60);},[q,options]);
 return <div className='space-y-1'>
  <button type='button' onClick={()=>setOpen(!open)} className='flex min-h-11 w-full items-center rounded-xl border border-line bg-page px-3 text-left text-sm text-ink'>{cur?<span className='min-w-0 truncate'><span className='font-mono text-xs text-muted'>{cur.code}</span> {cur.label}</span>:<span className='text-muted'>{placeholder||'Choose…'}</span>}</button>
  {open&&<div className='rounded-xl border border-line bg-panel p-2'>
   <SearchField label='Search' placeholder='Search code or name' value={q} onChange={e=>setQ(e.target.value)}/>
   <div className='mt-2 max-h-60 overflow-y-auto overscroll-contain'>
    {value&&<button type='button' className='block min-h-11 w-full rounded-lg px-2 text-left text-sm text-muted active:bg-page' onClick={()=>{onChange('');setOpen(false);}}>Clear selection</button>}
    {list.map(o=><button type='button' key={o.code} className={'block min-h-11 w-full rounded-lg px-2 py-1 text-left text-sm active:bg-page '+(o.code===value?'bg-brand/10 text-ink':'text-ink')} onClick={()=>{onChange(o.code);setOpen(false);setQ('');}}><span className='font-mono text-xs text-muted'>{o.code}</span> {o.label}</button>)}
    {!list.length&&<p className='p-2 text-sm text-muted'>No match.</p>}
   </div>
  </div>}
 </div>;
}
function MultiSelect({value,options,onChange}:{value:string[];options:Opt[];onChange:(v:string[])=>void}){
 const chosen=value.map(c=>options.find(o=>o.code===c)||{code:c,label:'(not in master)'});
 return <div className='space-y-2'>
  <div className='flex flex-wrap gap-1'>{chosen.map(o=><span key={o.code} className='flex items-center gap-1 rounded-full border border-line bg-page py-1 pl-3 pr-1 text-xs text-ink'>{o.label}<button type='button' aria-label={'Remove '+o.label} className='flex h-7 w-7 items-center justify-center rounded-full text-muted active:bg-panel' onClick={()=>onChange(value.filter(c=>c!==o.code))}><XCircle className='h-4 w-4'/></button></span>)}</div>
  <SearchSelect value='' options={options.filter(o=>!value.includes(o.code))} onChange={c=>c&&onChange([...value,c])} placeholder='Add…'/>
 </div>;
}
function FieldInput({d,v,set}:{d:FieldDef;v:any;set:(x:any)=>void}){
 const id='ael-'+d.key;
 if(d.type==='text')return <Field id={id} label={d.label+(d.required?' *':'')} value={v??''} maxLength={d.maxLength} hint={d.hint} onChange={e=>set(e.target.value)}/>;
 if(d.type==='textarea')return <TextArea id={id} label={d.label+(d.required?' *':'')} rows={3} value={v??''} maxLength={d.maxLength} hint={d.hint} onChange={e=>set(e.target.value)}/>;
 if(d.type==='int')return <Field id={id} label={d.label+(d.required?' *':'')} inputMode='numeric' value={v??''} hint={d.hint} onChange={e=>set(e.target.value.replace(/[^0-9]/g,''))}/>;
 if(d.type==='bool')return <label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' className='h-5 w-5' checked={!!v} onChange={e=>set(e.target.checked)}/>{d.label}</label>;
 const label=<p className='text-sm font-medium text-ink'>{d.label}{d.required?' *':''}{d.hint&&<span className='block text-xs font-normal text-muted'>{d.hint}</span>}</p>;
 if(d.type==='select')return <div className='space-y-1'>{label}<SearchSelect value={v??''} options={d.options||[]} onChange={set}/></div>;
 if(d.type==='multi')return <div className='space-y-1'>{label}<MultiSelect value={Array.isArray(v)?v:[]} options={d.options||[]} onChange={set}/></div>;
 if(d.type==='list'){const a:string[]=Array.isArray(v)?v:[];return <div className='space-y-1'>{label}{a.map((x,i)=><div key={i} className='flex gap-2'><input aria-label={d.label+' '+(i+1)} className='min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-page px-3 text-sm text-ink' value={x} onChange={e=>set(a.map((y,j)=>j===i?e.target.value:y))}/><button type='button' aria-label='Remove' className='flex h-11 w-11 items-center justify-center rounded-xl border border-line text-danger' onClick={()=>set(a.filter((_,j)=>j!==i))}><Trash2 className='h-4 w-4'/></button></div>)}<Button variant='secondary' type='button' onClick={()=>set([...a,''])}><Plus className='h-4 w-4'/>Add</Button></div>;}
 const rows:Row[]=Array.isArray(v)?v:[];
 return <div className='space-y-2'>{label}{rows.map((r,i)=><div key={i} className='space-y-2 rounded-xl border border-line p-3'>
  <div className='flex items-center gap-2'><span className='flex-1 text-xs font-semibold text-muted'>{d.label} {i+1}</span>
   <button type='button' aria-label='Move up' disabled={!i} className='h-11 w-11 rounded-xl border border-line text-sm disabled:opacity-30' onClick={()=>{const n=[...rows];[n[i-1],n[i]]=[n[i],n[i-1]];set(n);}}>↑</button>
   <button type='button' aria-label='Remove' className='flex h-11 w-11 items-center justify-center rounded-xl border border-line text-danger' onClick={()=>set(rows.filter((_,j)=>j!==i))}><Trash2 className='h-4 w-4'/></button></div>
  {(d.rows||[]).map(sd=><FieldInput key={sd.key} d={{...sd,key:d.key+'-'+i+'-'+sd.key}} v={r[sd.key]} set={x=>set(rows.map((y,j)=>j===i?{...y,[sd.key]:x}:y))}/>)}
 </div>)}<Button variant='secondary' type='button' onClick={()=>set([...rows,{}])}><Plus className='h-4 w-4'/>Add {d.label.toLowerCase()}</Button></div>;
}
function RecordEditor({title,defs,initial,onSave,onClose,onDelete}:{title:string;defs:FieldDef[];initial:Row;onSave:(v:Row)=>void;onClose:()=>void;onDelete?:()=>void}){
 const [v,setV]=useState<Row>(()=>clone(initial)),[errs,setErrs]=useState<string[]>([]);
 const apply=()=>{const e=verify(defs,v);setErrs(e);if(!e.length)onSave(v);};
 return <Sheet title={title} onClose={onClose} footer={<>{onDelete&&<Button variant='danger' type='button' onClick={()=>{if(window.confirm('Delete this record from the draft?'))onDelete();}}><Trash2 className='h-4 w-4'/>Delete</Button>}<Button variant='secondary' className='flex-1' type='button' onClick={onClose}>Cancel</Button><Button className='flex-1' type='button' onClick={apply}><CheckCircle2 className='h-4 w-4'/>Apply</Button></>}>
  {errs.length>0&&<Alert tone='error'><ul className='list-disc pl-4'>{errs.slice(0,12).map(e=><li key={e}>{e}</li>)}</ul></Alert>}
  {defs.map(d=><FieldInput key={d.key} d={d} v={v[d.key]} set={x=>setV(p=>({...p,[d.key]:x}))}/>)}
  <p className='text-xs text-muted'>Apply keeps the change in this draft screen. Save the assembly (or the library header) to validate it on the server and store it in the draft.</p>
 </Sheet>;
}

// ---------------------------------------------------------------------------------------------------------------
// Main browser
// ---------------------------------------------------------------------------------------------------------------
export default function AssetEngineeringLibraryBrowser({canWrite,isSuper}:{canWrite:boolean;isSuper:boolean}){
 const status=useLoad(()=>call<Status>('status'),[]);
 const masters=useLoad(()=>call<Masters>('masters'),[]);
 const [source,setSource]=useState<Source|null>(null);
 const [msg,setMsg]=useState<{tone:'success'|'error'|'info';text:string}|null>(null);
 const [busy,setBusy]=useState('');
 const fileRef=useRef<HTMLInputElement>(null);
 const run=async(label:string,fn:()=>Promise<unknown>,ok?:string)=>{setBusy(label);setMsg(null);try{await fn();if(ok)setMsg({tone:'success',text:ok});status.reload();}catch(e){setMsg({tone:'error',text:e instanceof Error?e.message:String(e)});}finally{setBusy('');}};
 const s=status.data;
 const exportJson=async(src:Source)=>{
  const head=src.kind==='release'?await call<Row>('release',{releaseId:src.id}):await call<Row>('draft',{draftId:src.id});
  const assemblies:Row[]=[];
  for(const [i,a] of (head.assemblies as Row[]).entries()){setBusy('Downloading '+(i+1)+' of '+head.assemblies.length);assemblies.push((await call<Row>('assembly',{code:a.code,...(src.kind==='release'?{releaseId:src.id}:{draftId:src.id})})).assembly);}
  download('asset-engineering-library-'+(head.libraryVersion||head.index?.libraryVersion||'export')+'-'+src.id.slice(0,24)+'.json',{...head.index,assemblies});
 };
 const upload=async(file:File)=>{
  const text=await file.text();let data:Row;
  try{data=JSON.parse(text);}catch{throw new Error('The file is not valid JSON.');}
  if(data.metadataKey!=='assetEngineeringLibrary'||!Array.isArray(data.assemblies))throw new Error('The file is not an Asset Engineering Library export (metadataKey and assemblies are required).');
  const title=window.prompt('Title for the new draft created from '+file.name,'Upload '+file.name)||'';
  if(title.trim().length<4)throw new Error('A draft title of at least 4 characters is required.');
  const {assemblies,...header}=data;
  const {draftId}=await call<{draftId:string}>('draft/create',{title,upload:{...header,assets:[]}});
  const failed:string[]=[];
  for(const [i,a] of (assemblies as Row[]).entries()){
   setBusy('Uploading assembly '+(i+1)+' of '+assemblies.length);
   const r=await call<{ok:boolean;errors?:string[]}>('draft/assembly/save',{draftId,assembly:a});
   if(!r.ok)failed.push((a.code||'#'+(i+1))+': '+(r.errors||[]).slice(0,3).join('; '));
  }
  setBusy('Saving sectors and assets');
  await call('draft/index',{draftId,index:header});
  setSource({kind:'draft',id:draftId});
  if(failed.length)throw new Error(failed.length+' assembly(ies) were rejected and are not in the draft: '+failed.slice(0,5).join(' | '));
 };
 if(source)return <LibraryView source={source} masters={masters.data} canWrite={canWrite} isSuper={isSuper} onBack={()=>{setSource(null);status.reload();}} onExport={()=>run('Downloading',()=>exportJson(source),'Downloaded.')} onOpenRelease={id=>setSource({kind:'release',id})}/>;
 return <Card className='space-y-3'>
  <div className='flex items-start gap-3'>
   <span className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand'><Layers className='h-5 w-5'/></span>
   <div className='min-w-0 flex-1'><h3 className='font-semibold text-ink'>Asset Engineering Library</h3><p className='text-sm text-soft'>FMEA, maintenance activities by subcategory, tasks, hazardous energy, task risk assessment and SAF decision verdicts. Edited in GitHub, published to the database, reviewed here.</p></div>
  </div>
  {status.loading&&!s&&<Spinner/>}{status.error&&<Alert tone='error'>{status.error}</Alert>}
  {msg&&<Alert tone={msg.tone}>{msg.text}</Alert>}
  {busy&&<p className='flex items-center gap-2 text-sm text-soft' role='status'><Spinner/>{busy}</p>}
  {s&&<>
   {s.githubPending&&<div className='mems-warning space-y-2 rounded-xl p-3 text-sm'>
    <p className='font-semibold'>A newer GitHub release is waiting for review.</p><p>The active release was approved in MEMS Admin, so the GitHub release {s.githubReleaseId} was not activated automatically.</p>
    <div className='flex flex-wrap gap-2'><Button variant='secondary' type='button' onClick={()=>setSource({kind:'release',id:s.githubReleaseId})}><BookOpen className='h-4 w-4'/>Review GitHub release</Button>
     {isSuper&&<Button type='button' busy={busy==='Activating'} onClick={()=>{const reason=window.prompt('Reason for activating the GitHub release (at least 10 characters)')||'';if(reason)void run('Activating',()=>call('activate',{releaseId:s.githubReleaseId,reason}),'GitHub release activated.');}}><GitBranch className='h-4 w-4'/>Activate</Button>}</div>
   </div>}
   <ActiveSummary s={s}/>
   <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
    <Button type='button' disabled={!s.activeReleaseId} onClick={()=>setSource({kind:'release',id:s.activeReleaseId})}><BookOpen className='h-4 w-4'/>Browse</Button>
    <Button variant='secondary' type='button' disabled={!s.activeReleaseId||!!busy} onClick={()=>run('Downloading',()=>exportJson({kind:'release',id:s.activeReleaseId}),'Active release downloaded as JSON.')}><Download className='h-4 w-4'/>Download JSON</Button>
    <Button variant='secondary' type='button' disabled={!!busy} onClick={()=>run('Downloading schema',async()=>download('asset-engineering-library-schema-'+s.schemaVersion+'.json',(await call<{schema:Row}>('schema')).schema))}><FileJson className='h-4 w-4'/>Schema</Button>
    {canWrite&&<Button variant='secondary' type='button' disabled={!!busy} onClick={()=>fileRef.current?.click()}><Upload className='h-4 w-4'/>Upload JSON</Button>}
    <input ref={fileRef} type='file' accept='application/json,.json' className='hidden' onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run('Uploading',()=>upload(f),'Upload complete. Review the draft, validate and submit it for approval.');}}/>
   </div>
   {canWrite&&<Button variant='secondary' type='button' disabled={!s.activeReleaseId||!!busy} onClick={()=>{const title=window.prompt('Title for the new draft (what you intend to change)')||'';if(title)void run('Creating draft',async()=>{const r=await call<{draftId:string}>('draft/create',{title,baseReleaseId:s.activeReleaseId});setSource({kind:'draft',id:r.draftId});});}}><Pencil className='h-4 w-4'/>New draft from active release</Button>}
   <Section title={'Drafts ('+s.drafts.length+')'}>
    {!s.drafts.length&&<p className='text-sm text-muted'>No open drafts.</p>}
    {s.drafts.map(d=><button key={d.id} type='button' onClick={()=>setSource({kind:'draft',id:d.id})} className='flex min-h-11 w-full items-center gap-2 rounded-xl border border-line p-3 text-left active:bg-page'>
     <span className='min-w-0 flex-1'><span className='block truncate text-sm font-semibold text-ink'>{d.title}</span><span className='block text-xs text-muted'>{d.createdBy} · {d.changed} changed · {d.deleted} deleted</span></span><DraftBadge status={d.status}/></button>)}
   </Section>
   <Section title={'Releases ('+s.releases.length+')'}>
    {s.releases.map(r=><div key={r.id} className='flex flex-wrap items-center gap-2 rounded-xl border border-line p-3'>
     <span className='min-w-0 flex-1'><span className='block truncate text-sm font-semibold text-ink'>{r.libraryVersion} {r.id===s.activeReleaseId&&<Badge tone='brand'>Active</Badge>}</span><span className='block text-xs text-muted'>{r.source==='github'?'GitHub '+String(r.githubRevision).slice(0,7):'Admin · approved by '+r.approvedBy} · {String(r.createdAt).slice(0,16).replace('T',' ')} · {r.statistics?.assemblies} assemblies · {r.statistics?.tasks} tasks</span></span>
     <Button variant='secondary' type='button' onClick={()=>setSource({kind:'release',id:r.id})}>Open</Button>
     {isSuper&&r.id!==s.activeReleaseId&&<Button variant='secondary' type='button' onClick={()=>{const reason=window.prompt('Reason for activating '+r.id+' (at least 10 characters)')||'';if(reason)void run('Activating',()=>call('activate',{releaseId:r.id,reason}),'Release activated.');}}><RotateCcw className='h-4 w-4'/>Activate</Button>}
    </div>)}
   </Section>
  </>}
 </Card>;
}
function Section({title,children}:{title:string;children:ReactNode}){return <section className='space-y-2'><h4 className='text-xs font-bold uppercase tracking-wider text-muted'>{title}</h4>{children}</section>;}
function DraftBadge({status}:{status:string}){return <Badge tone={status==='submitted'?'warn':status==='returned'?'danger':'muted'}>{status}</Badge>;}
function ActiveSummary({s}:{s:Status}){
 const r=s.releases.find(x=>x.id===s.activeReleaseId);
 if(!r)return <Alert tone='info'>The library is synchronizing from GitHub. Reload in a minute.</Alert>;
 const st=r.statistics||{};
 return <div className='rounded-xl border border-line p-3'>
  <p className='text-sm text-ink'><span className='font-semibold'>Active:</span> {r.libraryVersion} · {s.activeSource==='github'?'GitHub':'Admin-approved'} · activated by {s.activatedBy}</p>
  <div className='mt-2 grid grid-cols-3 gap-2 text-center sm:grid-cols-6'>
   {[['Sectors',st.sectors],['Assets',st.assets],['Assemblies',st.assemblies],['Failure modes',st.failureModes],['Activities',st.activities],['Tasks',st.tasks]].map(([l,n])=><div key={l as string} className='rounded-lg bg-page p-2'><p className='text-lg font-bold text-ink'>{n??0}</p><p className='text-xs text-muted'>{l}</p></div>)}
  </div>
 </div>;
}

// ---------------------------------------------------------------------------------------------------------------
// Library view: release (read-only) or draft (editable)
// ---------------------------------------------------------------------------------------------------------------
type Nav={level:'library'}|{level:'assembly';code:string}|{level:'activity';code:string;a:number}|{level:'task';code:string;a:number;t:number}|{level:'risk';code:string;a:number;t:number;r:number};
function LibraryView({source,masters,canWrite,isSuper,onBack,onExport,onOpenRelease}:{source:Source;masters:Masters|null|undefined;canWrite:boolean;isSuper:boolean;onBack:()=>void;onExport:()=>void;onOpenRelease:(id:string)=>void}){
 const head=useLoad(()=>source.kind==='release'?call<Row>('release',{releaseId:source.id}):call<Row>('draft',{draftId:source.id}),[source.kind,source.id]);
 const [nav,setNav]=useState<Nav>({level:'library'});
 const [tab,setTab]=useState<'assemblies'|'assets'|'sectors'|'standards'>('assemblies');
 const [asm,setAsm]=useState<Row|null>(null);const [asmDirty,setAsmDirty]=useState(false);
 const [index,setIndex]=useState<Row|null>(null);const [indexDirty,setIndexDirty]=useState(false);
 const [edit,setEdit]=useState<{title:string;defs:FieldDef[];initial:Row;save:(v:Row)=>void;del?:()=>void}|null>(null);
 const [msg,setMsg]=useState<{tone:'error'|'success';text:string;list?:string[]}|null>(null);
 const [busy,setBusy]=useState('');
 const draft=source.kind==='draft'?head.data:null;
 const isEditable=!!draft&&canWrite&&['editing','returned'].includes(String(draft.status));
 useEffect(()=>{if(head.data){setIndex(clone(head.data.index));setIndexDirty(false);}},[head.data]);
 const code=nav.level==='library'?'':nav.code;
 useEffect(()=>{
  if(!code){setAsm(null);return;}
  if(asm?.code===code)return;
  let live=true;setAsm(null);setAsmDirty(false);
  call<{assembly:Row}>('assembly',{code,...(source.kind==='release'?{releaseId:source.id}:{draftId:source.id})}).then(r=>{if(live)setAsm(r.assembly);}).catch(e=>setMsg({tone:'error',text:e instanceof Error?e.message:String(e)}));
  return ()=>{live=false;};
 },[code]);// eslint-disable-line react-hooks/exhaustive-deps
 const opts=(k:keyof Masters):Opt[]=>(masters?.[k]||[]).map(x=>({code:x.code,label:x.label||x.name||''}));
 const run=async(label:string,fn:()=>Promise<void>)=>{setBusy(label);setMsg(null);try{await fn();}catch(e){setMsg({tone:'error',text:e instanceof Error?e.message:String(e)});}finally{setBusy('');}};
 const saveAssembly=()=>run('Saving assembly',async()=>{
  const r=await call<{ok:boolean;errors?:string[];warnings?:string[];assembly?:Row}>('draft/assembly/save',{draftId:source.id,assembly:asm,originalCode:nav.level!=='library'?nav.code:''});
  if(!r.ok){setMsg({tone:'error',text:'The server rejected the assembly. Fix these problems:',list:r.errors});return;}
  setAsm(r.assembly!);setAsmDirty(false);setMsg({tone:'success',text:'Assembly saved to the draft and recalculated.'+(r.warnings?.length?' '+r.warnings.length+' warning(s).':''),list:r.warnings?.slice(0,10)});head.reload();
 });
 const saveIndex=()=>run('Saving library header',async()=>{
  const r=await call<{warnings?:string[]}>('draft/index',{draftId:source.id,index});
  setIndexDirty(false);setMsg({tone:'success',text:'Sectors and assets saved to the draft.',list:r.warnings?.slice(0,10)});head.reload();
 });
 const changeAsm=(fn:(a:Row)=>void)=>{const n=clone(asm!);fn(n);setAsm(n);setAsmDirty(true);};
 const changeIndex=(fn:(x:Row)=>void)=>{const n=clone(index!);fn(n);setIndex(n);setIndexDirty(true);};
 const dirty=asmDirty||indexDirty;
 const back=()=>{
  if(nav.level==='library'){if(dirty&&!window.confirm('Leave without saving your changes?'))return;onBack();return;}
  if(nav.level==='assembly'){if(asmDirty&&!window.confirm('Leave the assembly without saving?'))return;setNav({level:'library'});return;}
  if(nav.level==='activity')setNav({level:'assembly',code:nav.code});
  if(nav.level==='task')setNav({level:'activity',code:nav.code,a:nav.a});
  if(nav.level==='risk')setNav({level:'task',code:nav.code,a:nav.a,t:nav.t});
 };
 const lifecycle=(p:string,label:string,extra:Record<string,unknown>={},ok='')=>run(label,async()=>{
  const r=await call<Row>(p,{draftId:source.id,...extra});
  if(p==='draft/validate'){setMsg({tone:r.valid?'success':'error',text:r.valid?'The draft validates: '+r.statistics.assemblies+' assemblies, '+r.statistics.tasks+' tasks, '+r.warnings.length+' warning(s).':'The draft has '+r.errors.length+' error(s).',list:(r.valid?r.warnings:r.errors).slice(0,25)});return;}
  setMsg({tone:'success',text:ok||'Done.'});head.reload();
  if(p==='draft/approve'&&r.releaseId)onOpenRelease(String(r.releaseId));
 });
 const title=source.kind==='release'?'Release '+(head.data?.libraryVersion||''):'Draft: '+(draft?.title||'');
 const crumb=nav.level==='library'?'':asm?(asm.code+(nav.level!=='assembly'?' › '+(asm.activities?.[(nav as Row).a]?.name||''):'')):'';
 return <div className='flex h-[calc(100dvh-9rem)] min-h-[28rem] flex-col rounded-2xl border border-line bg-panel'>
  <div className='shrink-0 space-y-2 border-b border-line p-3' data-ael-action-bar>
   <div className='flex items-center gap-2'>
    <button type='button' aria-label='Back' onClick={back} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-ink active:bg-page'><ArrowLeft className='h-5 w-5'/></button>
    <div className='min-w-0 flex-1'><p className='truncate text-sm font-semibold text-ink'>{title}</p><p className='truncate text-xs text-muted'>{crumb||(source.kind==='draft'?'Status: '+(draft?.status||'…'):'Read-only release')}</p></div>
    {draft&&<DraftBadge status={String(draft.status)}/>}
   </div>
   <div className='flex gap-2 overflow-x-auto pb-1'>
    {asmDirty&&isEditable&&<Button type='button' busy={busy==='Saving assembly'} onClick={saveAssembly}><Save className='h-4 w-4'/>Save assembly</Button>}
    {indexDirty&&isEditable&&nav.level==='library'&&<Button type='button' busy={busy==='Saving library header'} onClick={saveIndex}><Save className='h-4 w-4'/>Save library header</Button>}
    {nav.level==='library'&&<Button variant='secondary' type='button' onClick={onExport}><Download className='h-4 w-4'/>JSON</Button>}
    {draft&&nav.level==='library'&&<Button variant='secondary' type='button' busy={busy==='Validating'} onClick={()=>lifecycle('draft/validate','Validating')}><ShieldCheck className='h-4 w-4'/>Validate</Button>}
    {isEditable&&nav.level==='library'&&!dirty&&<Button type='button' onClick={()=>{const note=window.prompt('Note for the reviewer (optional)')??null;if(note!==null)void lifecycle('draft/submit','Submitting',{note},'Submitted for approval. A super administrator who did not edit the draft must approve it.');}}><Send className='h-4 w-4'/>Submit</Button>}
    {draft?.status==='submitted'&&<Button variant='secondary' type='button' onClick={()=>lifecycle('draft/withdraw','Withdrawing',{},'Withdrawn to editing.')}>Withdraw</Button>}
    {draft?.status==='submitted'&&isSuper&&<Button type='button' onClick={()=>{if(window.confirm('Approve and activate this draft as the new library release?')){const note=window.prompt('Approval note (optional)')??'';void lifecycle('draft/approve','Approving',{note},'Approved and activated.');}}}><CheckCircle2 className='h-4 w-4'/>Approve</Button>}
    {draft?.status==='submitted'&&isSuper&&<Button variant='danger' type='button' onClick={()=>{const reason=window.prompt('Reason for returning the draft (at least 10 characters)')||'';if(reason)void lifecycle('draft/return','Returning',{reason},'Returned to the editors.');}}>Return</Button>}
    {isEditable&&nav.level==='library'&&<Button variant='danger' type='button' onClick={()=>{const reason=window.prompt('Reason for discarding the draft (at least 10 characters)')||'';if(reason)void run('Discarding',async()=>{await call('draft/discard',{draftId:source.id,reason});onBack();});}}><Trash2 className='h-4 w-4'/>Discard</Button>}
   </div>
   {msg&&<Alert tone={msg.tone}>{msg.text}{msg.list?.length?<ul className='mt-1 max-h-40 list-disc overflow-y-auto pl-4 text-xs'>{msg.list.map((x,i)=><li key={i}>{x}</li>)}</ul>:null}</Alert>}
   {draft?.returnReason&&draft.status==='returned'&&<div className='mems-warning rounded-xl p-2 text-sm'>Returned: {draft.returnReason}</div>}
   {busy&&<p className='flex items-center gap-2 text-xs text-soft' role='status'><Spinner/>{busy}</p>}
  </div>
  <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain p-3' data-ael-scroll>
   {head.loading&&!head.data&&<Spinner/>}{head.error&&<Alert tone='error'>{head.error}</Alert>}
   {head.data&&index&&nav.level==='library'&&<LibraryLevel head={head.data} index={index} tab={tab} setTab={setTab} editable={isEditable} opts={opts}
     open={c=>setNav({level:'assembly',code:c})} setEdit={setEdit} changeIndex={changeIndex}
     newAssembly={()=>setEdit({title:'New assembly',defs:assemblyDefs(opts,index),initial:{status:'AUTHORED',components:[],failureModes:[],activities:[]},save:v=>{setEdit(null);setAsm({...v,components:[],failureModes:[],activities:[],code:String(v.code).toUpperCase()});setAsmDirty(true);setNav({level:'assembly',code:String(v.code).toUpperCase()});}})}
     deleteAssembly={c=>run('Deleting assembly',async()=>{await call('draft/assembly/delete',{draftId:source.id,code:c});setMsg({tone:'success',text:'Assembly '+c+' deleted in the draft.'});head.reload();})}/>}
   {nav.level!=='library'&&!asm&&<Spinner/>}
   {asm&&nav.level==='assembly'&&<AssemblyLevel asm={asm} editable={isEditable} opts={opts} index={index} setEdit={setEdit} change={changeAsm} openActivity={a=>setNav({level:'activity',code:nav.code,a})}/>}
   {asm&&nav.level==='activity'&&asm.activities[nav.a]&&<ActivityLevel asm={asm} ai={nav.a} editable={isEditable} opts={opts} setEdit={setEdit} change={changeAsm} openTask={t=>setNav({level:'task',code:nav.code,a:nav.a,t})} onDeleted={()=>setNav({level:'assembly',code:nav.code})}/>}
   {asm&&nav.level==='task'&&asm.activities[nav.a]?.tasks[nav.t]&&<TaskLevel asm={asm} ai={nav.a} ti={nav.t} editable={isEditable} opts={opts} setEdit={setEdit} change={changeAsm} openRisk={r=>setNav({level:'risk',code:nav.code,a:nav.a,t:nav.t,r})} onDeleted={()=>setNav({level:'activity',code:nav.code,a:nav.a})}/>}
   {asm&&nav.level==='risk'&&asm.activities[nav.a]?.tasks[nav.t]?.risks[nav.r]&&<RiskLevel asm={asm} ai={nav.a} ti={nav.t} ri={nav.r} editable={isEditable} opts={opts} masters={masters} setEdit={setEdit} change={changeAsm} onDeleted={()=>setNav({level:'task',code:nav.code,a:nav.a,t:nav.t})}/>}
  </div>
  {edit&&<RecordEditor title={edit.title} defs={edit.defs} initial={edit.initial} onClose={()=>setEdit(null)} onSave={v=>{edit.save(v);}} onDelete={edit.del}/>}
 </div>;
}
type EditFn=(e:{title:string;defs:FieldDef[];initial:Row;save:(v:Row)=>void;del?:()=>void}|null)=>void;
type OptsFn=(k:keyof Masters)=>Opt[];

const assemblyDefs=(opts:OptsFn,index:Row|null):FieldDef[]=>[
 {key:'code',label:'Assembly code',type:'text',required:true,maxLength:64,hint:'A–Z, 0–9, dot and dash, e.g. AEL-PMP-02'},
 {key:'name',label:'Name',type:'text',required:true,min:3,maxLength:160},{key:'family',label:'Family',type:'text',required:true,min:2,maxLength:80},
 {key:'status',label:'Status',type:'select',required:true,options:['AUTHORED','PLANNED','RETIRED'].map(c=>({code:c,label:c}))},
 {key:'description',label:'Description',type:'textarea',required:true,min:10,maxLength:1200},{key:'function',label:'Function (what it must do)',type:'textarea',required:true,min:10,maxLength:600},
 {key:'performanceStandard',label:'Performance standard',type:'textarea',maxLength:600},{key:'operatingContext',label:'Operating context',type:'textarea',maxLength:600},
 {key:'sectors',label:'Sectors',type:'multi',options:(index?.sectors||[]).map((x:Row)=>({code:x.code,label:x.name}))},
 {key:'typicalAssets',label:'Typical assets',type:'list'},{key:'disciplineCodes',label:'Disciplines',type:'multi',required:true,options:opts('disciplines')},
 {key:'energySourceCodes',label:'Hazardous energy sources (SAF)',type:'multi',options:opts('energy')},{key:'references',label:'References',type:'list'},
];
const codeCell=(c:string)=><span className='font-mono text-xs'>{c}</span>;
const stateLabel=(opts:OptsFn,c:string)=>opts('machineStates').find(o=>o.code===c)?.label||words(String(c||''));
function StandardsTab({index,editable,opts,setEdit,changeIndex}:{index:Row;editable:boolean;opts:OptsFn;setEdit:EditFn;changeIndex:(fn:(x:Row)=>void)=>void}){
 const refs:Row[]=index.technicalReferences||[];
 const wf:Row=index.subcategoryWorkflow||{};
 const refDefs:FieldDef[]=[{key:'key',label:'Key (lower case, a–z, 0–9, _)',type:'text',required:true,min:2,maxLength:40},{key:'title',label:'Title',type:'text',required:true,min:4,maxLength:300},{key:'url',label:'Link (https)',type:'text',maxLength:400},{key:'application',label:'Application',type:'textarea',maxLength:600},{key:'status',label:'Status',type:'text',maxLength:80}];
 const wfFields=['workRequestAllowed','assessment','planning','scheduling','approval','rca','closure','effectivenessVerification','configurableByOrganization'];
 const WF_LABEL:Record<string,string>={workRequestAllowed:'Work request allowed',assessment:'Assessment',planning:'Planning',scheduling:'Scheduling',approval:'Approval',rca:'RCA',closure:'Closure',effectivenessVerification:'Effectiveness verification',configurableByOrganization:'Configurable by organization'};
 const wfDefs:FieldDef[]=[{key:'definition',label:'Definition',type:'textarea',maxLength:300},...wfFields.map((k):FieldDef=>k==='workRequestAllowed'||k==='configurableByOrganization'?{key:k,label:WF_LABEL[k],type:'bool'}:{key:k,label:WF_LABEL[k],type:'text',maxLength:60,hint:'UPPER_CASE value, e.g. EXPEDITED, FULL, PLANNED'})];
 const okRef=(v:Row)=>{if(!/^[a-z0-9_]{2,40}$/.test(String(v.key||'')))return 'Key must be lower case letters, digits or underscore';if(v.url&&!/^https:\/\//.test(v.url))return 'Link must start with https://';return '';};
 const refCols:Column<Row>[]=[{key:'key',label:'Key',value:r=>r.key,render:r=>codeCell(r.key)},{key:'title',label:'Title',value:r=>r.title},{key:'application',label:'Application',value:r=>r.application},{key:'url',label:'Link',value:r=>r.url,hidden:true},{key:'status',label:'Status',value:r=>r.status,hidden:true}];
 const editRef=(r:Row|null,i:number)=>setEdit({title:r?'Reference '+r.key:'New reference',defs:refDefs,initial:r||{},save:v=>{const e=okRef(v);if(e){window.alert(e);return;}changeIndex(x=>{x.technicalReferences=x.technicalReferences||[];if(r)x.technicalReferences[i]=v;else x.technicalReferences.push(v);});setEdit(null);},del:r&&editable?()=>{changeIndex(x=>{x.technicalReferences.splice(i,1);});setEdit(null);}:undefined});
 return <div className='space-y-4'>
  <Section title='Workflow defaults by subcategory'>
   <p className='text-xs text-muted'>Reference defaults for each maintenance subcategory. Organizations configure their live workflow; mandatory safety controls are always non-bypassable.</p>
   <ul className='space-y-2'>{opts('subcategories').map(o=>{const w=wf[o.code]||{};return <li key={o.code}><button type='button' disabled={!editable} onClick={()=>setEdit({title:'Workflow '+o.code,defs:wfDefs,initial:w,save:v=>{changeIndex(x=>{x.subcategoryWorkflow={...(x.subcategoryWorkflow||{}),[o.code]:{...v,mandatorySafetyControls:'NON_BYPASSABLE'}};});setEdit(null);}})} className='w-full rounded-xl border border-line p-3 text-left text-sm active:bg-page'>
    <span className='block font-semibold text-ink'>{o.code} {o.label}</span>{w.definition&&<span className='block text-xs text-soft'>{w.definition}</span>}
    <span className='mt-1 flex flex-wrap gap-1'>{wfFields.filter(k=>w[k]!==undefined).map(k=><Badge key={k} tone='muted'>{WF_LABEL[k]}: {String(w[k]===true?'yes':w[k]===false?'no':words(String(w[k])))}</Badge>)}<Badge tone='danger'>Safety controls non-bypassable</Badge></span></button></li>;})}</ul>
  </Section>
  <Section title={'Technical reference library ('+refs.length+')'}>
   <RichTable id='admin.ael.references' title='Technical references' columns={refCols} rows={refs} rowKey={r=>r.key} onRowClick={r=>editable?editRef(r,refs.indexOf(r)):r.url&&window.open(r.url,'_blank','noopener,noreferrer')} fileName='ael-references' height='h-[24rem]'
    actions={editable?<Button type='button' onClick={()=>editRef(null,-1)}><Plus className='h-4 w-4'/>Reference</Button>:undefined} mobileRecordFields={['key','title']}/>
  </Section>
 </div>;
}

function LibraryLevel({head,index,tab,setTab,editable,opts,open,setEdit,changeIndex,newAssembly,deleteAssembly}:{head:Row;index:Row;tab:string;setTab:(t:'assemblies'|'assets'|'sectors'|'standards')=>void;editable:boolean;opts:OptsFn;open:(c:string)=>void;setEdit:EditFn;changeIndex:(fn:(x:Row)=>void)=>void;newAssembly:()=>void;deleteAssembly:(c:string)=>void}){
 const asmOpts:Opt[]=(head.assemblies||[]).map((a:Row)=>({code:a.code,label:a.name}));
 const secOpts:Opt[]=(index.sectors||[]).map((x:Row)=>({code:x.code,label:x.name}));
 const assetDefs:FieldDef[]=[{key:'code',label:'Asset code',type:'text',required:true,maxLength:64},{key:'name',label:'Name',type:'text',required:true,min:3,maxLength:160},{key:'assetGroup',label:'Asset group',type:'text',required:true,min:2,maxLength:120},
  {key:'sectors',label:'Sectors',type:'multi',required:true,options:secOpts},{key:'description',label:'Description',type:'textarea',maxLength:800},{key:'aliases',label:'Aliases',type:'list'},
  {key:'assemblies',label:'Assembly',type:'rows',required:true,rows:[{key:'assemblyCode',label:'Assembly',type:'select',required:true,options:asmOpts},{key:'role',label:'Role in the asset',type:'text',maxLength:200},{key:'quantity',label:'Quantity',type:'text',maxLength:40}]}];
 const sectorDefs:FieldDef[]=[{key:'code',label:'Sector code',type:'text',required:true,maxLength:64},{key:'name',label:'Name',type:'text',required:true,min:2,maxLength:120},{key:'description',label:'Description',type:'textarea',maxLength:600}];
 const asmCols:Column<Row>[]=[{key:'code',label:'Code',value:r=>r.code,render:r=>codeCell(r.code)},{key:'name',label:'Assembly',value:r=>r.name},{key:'family',label:'Family',value:r=>r.family},{key:'status',label:'Status',value:r=>r.status},
  {key:'fm',label:'Failure modes',type:'number',value:r=>r.statistics?.failureModes??0},{key:'act',label:'Activities',type:'number',value:r=>r.statistics?.activities??0},{key:'tasks',label:'Tasks',type:'number',value:r=>r.statistics?.tasks??0},{key:'coverage',label:'Coverage',value:r=>coverageText(r.statistics?.coverage),render:r=>coverageBadge(r.statistics?.coverage)},{key:'na',label:'Not applicable',type:'number',value:r=>r.statistics?.coverage?.notApplicable??0,hidden:true},{key:'risks',label:'Risks',type:'number',value:r=>r.statistics?.risks??0,hidden:true},{key:'sectors',label:'Sectors',value:r=>(r.sectors||[]).join(', '),hidden:true}];
 const assetCols:Column<Row>[]=[{key:'code',label:'Code',value:r=>r.code,render:r=>codeCell(r.code)},{key:'name',label:'Asset',value:r=>r.name},{key:'group',label:'Group',value:r=>r.assetGroup},{key:'sectors',label:'Sectors',value:r=>(r.sectors||[]).join(', ')},{key:'asm',label:'Assemblies',type:'number',value:r=>(r.assemblies||[]).length}];
 const sectorCols:Column<Row>[]=[{key:'code',label:'Code',value:r=>r.code,render:r=>codeCell(r.code)},{key:'name',label:'Sector',value:r=>r.name},{key:'assets',label:'Assets',type:'number',value:r=>(index.assets||[]).filter((a:Row)=>(a.sectors||[]).includes(r.code)).length}];
 const editAsset=(r:Row,i:number)=>setEdit({title:'Asset '+r.code,defs:assetDefs,initial:r,save:v=>{changeIndex(x=>{x.assets[i]=v;});setEdit(null);},del:editable?()=>{changeIndex(x=>{x.assets.splice(i,1);});setEdit(null);}:undefined});
 const editSector=(r:Row,i:number)=>setEdit({title:'Sector '+r.code,defs:sectorDefs,initial:r,save:v=>{changeIndex(x=>{x.sectors[i]=v;});setEdit(null);},del:editable?()=>{changeIndex(x=>{x.sectors.splice(i,1);});setEdit(null);}:undefined});
 return <div className='space-y-3'>
  <div className='flex gap-2 overflow-x-auto' role='tablist'>{(['assemblies','assets','sectors','standards'] as const).map(t=><button key={t} role='tab' aria-selected={tab===t} type='button' onClick={()=>setTab(t)} className={'min-h-11 shrink-0 rounded-xl px-4 text-sm font-semibold '+(tab===t?'bg-brand text-onbrand':'border border-line text-ink')}>{t==='assemblies'?'Assemblies ('+(head.assemblies||[]).length+')':t==='assets'?'Assets ('+(index.assets||[]).length+')':t==='sectors'?'Sectors ('+(index.sectors||[]).length+')':'Standards'}</button>)}</div>
  {tab==='assemblies'&&<RichTable id='admin.ael.assemblies' title='Assemblies' columns={asmCols} rows={[...(head.assemblies||[])].sort((x:Row,y:Row)=>(x.status==='AUTHORED'?0:1)-(y.status==='AUTHORED'?0:1)||String(x.code).localeCompare(String(y.code)))} rowKey={r=>r.code} onRowClick={r=>open(r.code)} fileName='ael-assemblies' height='h-[calc(100dvh-24rem)]'
   actions={editable?<><Button type='button' onClick={newAssembly}><Plus className='h-4 w-4'/>Assembly</Button></>:undefined} mobileRecordFields={['code','name','family','act','coverage']}/>}
  {tab==='assemblies'&&editable&&<details className='rounded-xl border border-line p-3 text-sm'><summary className='min-h-11 cursor-pointer py-2 font-semibold text-ink'>Delete an assembly</summary><div className='mt-2'><SearchSelect value='' options={asmOpts} onChange={c=>{if(c&&window.confirm('Delete assembly '+c+' from the draft? Assets must not use it.'))deleteAssembly(c);}} placeholder='Choose the assembly to delete'/></div></details>}
  {tab==='assets'&&<RichTable id='admin.ael.assets' title='Assets' columns={assetCols} rows={index.assets||[]} rowKey={r=>r.code} onRowClick={r=>editable?editAsset(r,(index.assets||[]).indexOf(r)):setEdit({title:'Asset '+r.code,defs:assetDefs,initial:r,save:()=>setEdit(null)})} fileName='ael-assets' height='h-[calc(100dvh-24rem)]'
   actions={editable?<Button type='button' onClick={()=>setEdit({title:'New asset',defs:assetDefs,initial:{sectors:[],assemblies:[{}],aliases:[]},save:v=>{changeIndex(x=>{x.assets.push(v);});setEdit(null);}})}><Plus className='h-4 w-4'/>Asset</Button>:undefined} mobileRecordFields={['code','name','group','asm']}/>}
  {tab==='sectors'&&<RichTable id='admin.ael.sectors' title='Sectors' columns={sectorCols} rows={index.sectors||[]} rowKey={r=>r.code} onRowClick={r=>editable?editSector(r,(index.sectors||[]).indexOf(r)):undefined} fileName='ael-sectors' height='h-[calc(100dvh-24rem)]'
   actions={editable?<Button type='button' onClick={()=>setEdit({title:'New sector',defs:sectorDefs,initial:{},save:v=>{changeIndex(x=>{x.sectors.push(v);});setEdit(null);}})}><Plus className='h-4 w-4'/>Sector</Button>:undefined}/>}
  {tab==='standards'&&<StandardsTab index={index} editable={editable} opts={opts} setEdit={setEdit} changeIndex={changeIndex}/>}
  {editable&&tab==='assemblies'&&<p className='text-xs text-muted'>Open an assembly to edit its components, failure modes, activities, tasks and risks. Sectors, assets, workflow defaults and references are saved together with “Save library header”.</p>}
 </div>;
}

function Facts({rows}:{rows:Array<[string,ReactNode]>}){return <dl className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm'>{rows.filter(([,v])=>v!==''&&v!==undefined&&v!==null).map(([k,v])=><div key={k} className='contents'><dt className='text-muted'>{k}</dt><dd className='min-w-0 break-words text-ink'>{v}</dd></div>)}</dl>;}

function coverageText(c?:Row){if(!c)return '';return c.complete?'Complete':(c.missing||[]).length+' missing';}
function coverageBadge(c?:Row){if(!c)return '';return <Badge tone={c.complete?'brand':'danger'}>{c.complete?'19/19 · '+c.covered+' covered · '+c.notApplicable+' n/a':(c.missing||[]).length+' subcategories missing'}</Badge>;}
const exclusionDefs:FieldDef[]=[{key:'reason',label:'Engineering reason this subcategory does not apply',type:'textarea',required:true,min:30,maxLength:600}];
/** One row per maintenance subcategory: covered by activities, declared not applicable with a reason, or missing. */
function CoverageSection({asm,editable,opts,setEdit,change}:{asm:Row;editable:boolean;opts:OptsFn;setEdit:EditFn;change:(fn:(a:Row)=>void)=>void}){
 const subs=opts('subcategories');
 const ex=new Map<string,Row>((asm.subcategoryExclusions||[]).map((x:Row)=>[x.subcategoryCode,x]));
 const rows=subs.map(o=>{const n=(asm.activities||[]).filter((a:Row)=>a.subcategoryCode===o.code).length;const x=ex.get(o.code);return {code:o.code,name:o.label,activities:n,state:n?'Covered':x?'Not applicable':'Missing',reason:x?.reason||''};});
 const cols:Column<Row>[]=[{key:'code',label:'Subcategory',value:r=>r.code,render:r=>codeCell(r.code)},{key:'name',label:'Name',value:r=>r.name},{key:'state',label:'Coverage',value:r=>r.state,render:r=><Badge tone={r.state==='Covered'?'brand':r.state==='Missing'?'danger':'muted'}>{r.state}</Badge>},{key:'acts',label:'Activities',type:'number',value:r=>r.activities},{key:'reason',label:'Not-applicable reason',value:r=>r.reason}];
 const edit=(r:Row)=>{
  if(r.activities)return; // covered: open the activities below filtered by subcategory instead
  if(!editable&&r.state==='Missing')return;
  setEdit({title:(r.state==='Missing'?'Declare ':'Edit ')+r.code+' not applicable',defs:exclusionDefs,initial:{reason:r.reason},
   save:editable?v=>{change(a=>{const list=(a.subcategoryExclusions=a.subcategoryExclusions||[]);const i=list.findIndex((x:Row)=>x.subcategoryCode===r.code);const row={subcategoryCode:r.code,reason:String(v.reason||'').trim()};if(i>=0)list[i]=row;else list.push(row);});setEdit(null);}:()=>setEdit(null),
   del:editable&&r.state==='Not applicable'?()=>{change(a=>{a.subcategoryExclusions=(a.subcategoryExclusions||[]).filter((x:Row)=>x.subcategoryCode!==r.code);});setEdit(null);}:undefined});
 };
 const c=asm.statistics?.coverage;
 return <Section title={'Coverage (19 subcategories)'}>
  {c&&!c.complete&&<p className='text-sm text-danger'>An authored assembly must have activities or a justified not-applicable reason for every subcategory. Missing: {(c.missing||[]).join(', ')}.</p>}
  <RichTable id='admin.ael.coverage' title='Subcategory coverage' columns={cols} rows={rows} rowKey={r=>r.code} onRowClick={edit} fileName={'ael-coverage-'+asm.code} height='h-[24rem]' mobileRecordFields={['code','name','state','reason']}/>
 </Section>;
}
function AssemblyLevel({asm,editable,opts,index,setEdit,change,openActivity}:{asm:Row;editable:boolean;opts:OptsFn;index:Row|null;setEdit:EditFn;change:(fn:(a:Row)=>void)=>void;openActivity:(i:number)=>void}){
 const [sub,setSub]=useState('');
 const fmDefs:FieldDef[]=[{key:'component',label:'Component',type:'text',required:true,min:2,maxLength:120},{key:'failureMode',label:'Failure mode',type:'text',required:true,min:4,maxLength:200},
  {key:'failureMasterCode',label:'Universal failure mode',type:'select',options:opts('failureModes')},{key:'mechanism',label:'Failure mechanism',type:'textarea',required:true,min:4,maxLength:400},{key:'causes',label:'Causes',type:'list'},
  {key:'localEffect',label:'Local effect',type:'textarea',required:true,min:4,maxLength:300},{key:'endEffect',label:'End effect',type:'textarea',required:true,min:4,maxLength:300},{key:'detectionMethods',label:'Detection methods',type:'list'},
  {key:'severity',label:'Severity (1–10)',type:'int',required:true,min:1,max:10},{key:'occurrence',label:'Occurrence (1–10)',type:'int',required:true,min:1,max:10},{key:'detection',label:'Detection (1–10)',type:'int',required:true,min:1,max:10}];
 const toInt=(v:Row,keys:string[])=>{for(const k of keys)if(v[k]!==undefined&&v[k]!=='')v[k]=Number(v[k]);return v;};
 const actDefs=activityDefs(opts,asm);
 const fmCols:Column<Row>[]=[{key:'code',label:'Code',value:r=>r.code,render:r=>codeCell(r.code)},{key:'component',label:'Component',value:r=>r.component},{key:'mode',label:'Failure mode',value:r=>r.failureMode},{key:'rpn',label:'RPN',type:'number',value:r=>r.rpn},
  {key:'crit',label:'Criticality',value:r=>r.criticality,render:r=><Badge tone={r.criticality==='High'?'danger':r.criticality==='Medium'?'warn':'muted'}>{r.criticality}</Badge>},{key:'S',label:'S',type:'number',value:r=>r.severity,hidden:true},{key:'O',label:'O',type:'number',value:r=>r.occurrence,hidden:true},{key:'D',label:'D',type:'number',value:r=>r.detection,hidden:true},
  {key:'mech',label:'Mechanism',value:r=>r.mechanism,hidden:true},{key:'acts',label:'Activities',type:'number',value:r=>(r.recommendedActions||[]).length}];
 const actRows=(asm.activities||[]).map((a:Row,i:number)=>({...a,_i:i})).filter((a:Row)=>!sub||a.subcategoryCode===sub);
 const actCols:Column<Row>[]=[{key:'code',label:'Code',value:r=>r.code,render:r=>codeCell(r.code||'new')},{key:'sub',label:'Subcategory',value:r=>(r.subcategoryCode||'')+' '+(r.subcategoryName||'')},{key:'name',label:'Activity',value:r=>r.name},{key:'type',label:'Activity type',value:r=>r.activityTypeName},{key:'nature',label:'Nature',value:r=>r.nature},{key:'src',label:'Source',value:r=>r.source?'v2 catalogue':'Authored',hidden:true},
  {key:'tasks',label:'Tasks',type:'number',value:r=>(r.tasks||[]).length},{key:'class',label:'Governing class',value:r=>r.governingClass},{key:'freq',label:'Frequency',value:r=>r.frequencyLabel,hidden:true},{key:'res',label:'Max residual',type:'number',value:r=>r.maxResidualScore,hidden:true}];
 const subs=[...new Set((asm.activities||[]).map((a:Row)=>a.subcategoryCode))].sort() as string[];
 return <div className='space-y-4'>
  <section className='space-y-2 rounded-xl border border-line p-3'>
   <div className='flex items-start gap-2'><div className='min-w-0 flex-1'><p className='font-mono text-xs text-muted'>{asm.code}</p><h3 className='font-semibold text-ink'>{asm.name}</h3><p className='text-sm text-soft'>{asm.family} · {asm.status}</p></div>
    {editable&&<Button variant='secondary' type='button' onClick={()=>setEdit({title:'Assembly '+asm.code,defs:assemblyDefs(opts,index),initial:asm,save:v=>{change(a=>Object.assign(a,v,{code:String(v.code).toUpperCase()}));setEdit(null);}})}><Pencil className='h-4 w-4'/>Edit</Button>}</div>
   <Facts rows={[['Function',asm.function],['Standard',asm.performanceStandard],['Context',asm.operatingContext],['Description',asm.description],['Energy',(asm.energySourceLabels||[]).join(', ')],['Statistics',asm.statistics?asm.statistics.failureModes+' failure modes · '+asm.statistics.activities+' activities · '+asm.statistics.tasks+' tasks · '+asm.statistics.risks+' risks':''],['Coverage',coverageBadge(asm.statistics?.coverage)]]}/>
  </section>
  <Section title={'Components ('+(asm.components||[]).length+')'}>
   <div className='flex flex-wrap gap-2'>{(asm.components||[]).map((c:Row,i:number)=><button key={i} type='button' disabled={!editable} onClick={()=>setEdit({title:'Component',defs:[{key:'name',label:'Name',type:'text',required:true,min:2,maxLength:120},{key:'function',label:'Function',type:'textarea',maxLength:300}],initial:c,save:v=>{change(a=>{a.components[i]={...a.components[i],...v};});setEdit(null);},del:()=>{change(a=>{a.components.splice(i,1);});setEdit(null);}})} className='min-h-11 rounded-xl border border-line px-3 text-left text-sm text-ink disabled:opacity-100'>{c.name}</button>)}
    {editable&&<Button variant='secondary' type='button' onClick={()=>setEdit({title:'New component',defs:[{key:'name',label:'Name',type:'text',required:true,min:2,maxLength:120},{key:'function',label:'Function',type:'textarea',maxLength:300}],initial:{},save:v=>{change(a=>{a.components.push(v);});setEdit(null);}})}><Plus className='h-4 w-4'/>Component</Button>}</div>
  </Section>
  <CoverageSection asm={asm} editable={editable} opts={opts} setEdit={setEdit} change={change}/>
  <Section title={'FMEA ('+(asm.failureModes||[]).length+')'}>
   <RichTable id='admin.ael.fmea' title='Failure modes' columns={fmCols} rows={asm.failureModes||[]} rowKey={r=>r.code||r.failureMode} fileName={'ael-fmea-'+asm.code} height='h-[24rem]'
    onRowClick={r=>{const i=asm.failureModes.indexOf(r);setEdit({title:'Failure mode '+(r.code||''),defs:fmDefs,initial:r,save:v=>{if(editable){change(a=>{a.failureModes[i]=toInt({...a.failureModes[i],...v},['severity','occurrence','detection']);});}setEdit(null);},del:editable?()=>{change(a=>{const c=a.failureModes[i].code;a.failureModes.splice(i,1);for(const x of a.activities)x.addressesFailureModes=(x.addressesFailureModes||[]).filter((k:string)=>k!==c);});setEdit(null);}:undefined});}}
    actions={editable?<Button type='button' onClick={()=>setEdit({title:'New failure mode',defs:fmDefs,initial:{causes:[],detectionMethods:[]},save:v=>{change(a=>{a.failureModes.push(toInt(v,['severity','occurrence','detection']));});setEdit(null);}})}><Plus className='h-4 w-4'/>Failure mode</Button>:undefined} mobileRecordFields={['code','mode','rpn','crit']}/>
  </Section>
  <Section title={'Activities ('+(asm.activities||[]).length+')'}>
   <div className='flex gap-2 overflow-x-auto pb-1'>{['',...subs].map(x=><button key={x||'all'} type='button' onClick={()=>setSub(x)} className={'min-h-11 shrink-0 rounded-xl px-3 text-xs font-semibold '+(sub===x?'bg-brand text-onbrand':'border border-line text-ink')}>{x||'All'}</button>)}</div>
   <RichTable id='admin.ael.activities' title='Activities' columns={actCols} rows={actRows} rowKey={r=>String(r._i)} onRowClick={r=>openActivity(r._i)} fileName={'ael-activities-'+asm.code} height='h-[28rem]'
    actions={editable?<Button type='button' onClick={()=>setEdit({title:'New activity',defs:actDefs,initial:{addressesFailureModes:[],tasks:[]},save:v=>{change(a=>{a.activities.push({...v,tasks:[]});});setEdit(null);}})}><Plus className='h-4 w-4'/>Activity</Button>:undefined} mobileRecordFields={['sub','name','tasks','class']}/>
  </Section>
 </div>;
}
const activityDefs=(opts:OptsFn,asm:Row):FieldDef[]=>[
 {key:'name',label:'Activity name',type:'text',required:true,min:4,maxLength:160},
 {key:'subcategoryCode',label:'Maintenance subcategory',type:'select',required:true,options:opts('subcategories')},
 {key:'activityTypeCode',label:'Activity type',type:'select',required:true,options:opts('activityTypes')},
 {key:'nature',label:'Nature',type:'select',required:true,options:NATURES.map(c=>({code:c,label:c}))},
 {key:'objective',label:'Objective',type:'textarea',required:true,min:10,maxLength:600},{key:'trigger',label:'Trigger',type:'textarea',maxLength:400},
 {key:'frequencyCode',label:'Reference frequency',type:'select',options:opts('frequencies')},
 {key:'addressesFailureModes',label:'Failure modes addressed',type:'multi',required:true,options:(asm.failureModes||[]).filter((f:Row)=>f.code).map((f:Row)=>({code:f.code,label:f.failureMode}))},
 {key:'status',label:'Status',type:'select',options:['AUTHORED','PLANNED','RETIRED'].map(c=>({code:c,label:c}))},
];
function ActivityLevel({asm,ai,editable,opts,setEdit,change,openTask,onDeleted}:{asm:Row;ai:number;editable:boolean;opts:OptsFn;setEdit:EditFn;change:(fn:(a:Row)=>void)=>void;openTask:(i:number)=>void;onDeleted:()=>void}){
 const act=asm.activities[ai];
 const fm=(c:string)=>asm.failureModes.find((f:Row)=>f.code===c);
 return <div className='space-y-3'>
  <section className='space-y-2 rounded-xl border border-line p-3'>
   <div className='flex items-start gap-2'><div className='min-w-0 flex-1'><p className='font-mono text-xs text-muted'>{act.code||'New activity'}</p><h3 className='font-semibold text-ink'>{act.name}</h3><p className='text-sm text-soft'>{act.subcategoryCode} {act.subcategoryName} · {act.activityTypeName||'No activity type'} · {act.nature}</p></div>
    {editable&&<Button variant='secondary' type='button' onClick={()=>setEdit({title:'Activity',defs:activityDefs(opts,asm),initial:act,save:v=>{change(a=>{a.activities[ai]={...a.activities[ai],...v};});setEdit(null);},del:()=>{change(a=>{a.activities.splice(ai,1);});setEdit(null);onDeleted();}})}><Pencil className='h-4 w-4'/>Edit</Button>}</div>
   <Facts rows={[['Objective',act.objective],['Trigger',act.trigger],['Frequency',act.frequencyLabel],['Governing class',act.governingClass],['Permits',(act.permits||[]).join(', ')],['Energy',(act.energySourceLabels||[]).join(', ')],['Duration',act.durationMinutes?act.durationMinutes+' min':''],['Source',act.source?act.source.catalogue+' '+act.source.version:'']]}/>
  </section>
  <Section title='Failure modes addressed'>{(act.addressesFailureModes||[]).map((c:string)=><p key={c} className='rounded-xl border border-line p-2 text-sm text-ink'><span className='font-mono text-xs text-muted'>{c}</span> {fm(c)?.failureMode} <span className='text-muted'>· RPN {fm(c)?.rpn}</span></p>)}</Section>
  <Section title={'Tasks ('+(act.tasks||[]).length+')'}>
   {(act.tasks||[]).map((t:Row,i:number)=><button key={i} type='button' onClick={()=>openTask(i)} className='flex min-h-11 w-full items-center gap-2 rounded-xl border border-line p-3 text-left active:bg-page'>
    <span className='flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-page text-sm font-bold text-ink'>{i+1}</span>
    <span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-ink'>{t.name}</span><span className='block text-xs text-muted'>{stateLabel(opts,t.machineState)} · {t.durationMinutes} min · crew {t.crew}{(t.measurements||[]).length?' · '+t.measurements.length+' measurements':''}</span></span>
    {t.decision?.verdict?.code&&<Badge tone={t.decision.verdict.exception?'warn':'muted'}>{t.decision.verdict.code}</Badge>}</button>)}
   {editable&&<Button type='button' onClick={()=>setEdit({title:'New task',defs:taskDefs(opts,asm),initial:toTaskForm({steps:[{},{}],risks:[],nature:act.nature,crew:1,disciplineCodes:[],energySourceCodes:[],measurements:[],followUp:[],references:[]}),save:v=>{change(a=>{a.activities[ai].tasks.push(fromTaskForm(v,{risks:[]}));});setEdit(null);}})}><Plus className='h-4 w-4'/>Task</Button>}
  </Section>
 </div>;
}
const taskDefs=(opts:OptsFn,asm:Row,t?:Row):FieldDef[]=>[
 {key:'name',label:'Task name',type:'text',required:true,min:4,maxLength:160},{key:'nature',label:'Nature',type:'select',required:true,options:NATURES.map(c=>({code:c,label:c}))},
 {key:'machineState',label:'Machine state',type:'select',required:true,options:opts('machineStates').length?opts('machineStates'):STATES.map(c=>({code:c,label:words(c)}))},{key:'objective',label:'Objective',type:'textarea',maxLength:400},
 {key:'disciplineCodes',label:'Disciplines',type:'multi',required:true,options:opts('disciplines')},
 {key:'energySourceCodes',label:'Hazardous energy sources',type:'multi',options:opts('energy').filter(o=>(asm.energySourceCodes||[]).includes(o.code)),hint:'Only the assembly energy sources can be chosen'},
 {key:'steps',label:'Step',type:'rows',required:true,rows:[{key:'title',label:'Title',type:'text',maxLength:120},{key:'instruction',label:'Instruction',type:'textarea',required:true,min:6,maxLength:700},
  {key:'phase',label:'Phase',type:'select',options:opts('stepPhases')},{key:'minutes',label:'Minutes',type:'int',min:1,max:10080,hint:'Time every step or none; the task duration is then their sum'},{key:'crew',label:'Crew',type:'int',min:1,max:40},
  {key:'holdPoint',label:'Hold point',type:'bool'},{key:'critical',label:'Critical step (cannot be skipped)',type:'bool'},{key:'expectedResult',label:'Expected result',type:'text',maxLength:300},
  {key:'hazardCodes',label:'Hazards present at this step',type:'multi',options:(t?.risks||[]).map((r:Row)=>({code:r.hazardCode,label:r.hazardLabel||r.hazardCode}))},{key:'record',label:'Record',type:'text',maxLength:200}]},
 {key:'measurements',label:'Measurement',type:'rows',rows:[{key:'name',label:'Measurement',type:'text',required:true,min:2,maxLength:120},{key:'unit',label:'Unit',type:'text',maxLength:24},
  {key:'dataType',label:'Data type',type:'select',required:true,options:opts('measurementTypes').length?opts('measurementTypes'):['DECIMAL','INTEGER','TEXT','BOOLEAN','LIST','DATE'].map(c=>({code:c,label:c}))},
  {key:'method',label:'Method',type:'textarea',maxLength:400},{key:'asFoundAsLeft',label:'Capture as found and as left',type:'bool'},{key:'trend',label:'Trend this value',type:'bool'}]},
 {key:'acceptanceCriteria',label:'Acceptance criteria',type:'list'},{key:'expectedEndState',label:'Expected end state',type:'textarea',maxLength:300},
 {key:'tools',label:'Tools',type:'list'},{key:'spares',label:'Spares',type:'list'},{key:'competencies',label:'Competencies',type:'list'},
 {key:'apClasses',label:'Applies to equipment classes',type:'list'},{key:'apConditions',label:'Required conditions',type:'list'},{key:'apExclusions',label:'Exclusions',type:'list'},
 {key:'ppeCodes',label:'PPE',type:'multi',options:opts('ppe')},{key:'durationMinutes',label:'Duration (minutes)',type:'int',min:1,max:10080,hint:'Used only when steps are not timed'},{key:'crew',label:'Crew',type:'int',required:true,min:1,max:40},
 {key:'followUp',label:'Follow-up rule',type:'rows',rows:[{key:'trigger',label:'Trigger',type:'select',required:true,options:FOLLOW_TRIGGERS.map(c=>({code:c,label:words(c)}))},{key:'action',label:'Action',type:'select',required:true,options:FOLLOW_ACTIONS.map(c=>({code:c,label:words(c)}))},
  {key:'targetSubcategory',label:'Target subcategory',type:'select',options:opts('subcategories')},{key:'condition',label:'Condition',type:'text',maxLength:300}]},
 {key:'references',label:'Reference',type:'rows',rows:[{key:'title',label:'Title',type:'text',required:true,min:4,maxLength:300},{key:'url',label:'Link (https)',type:'text',maxLength:400},{key:'application',label:'Application',type:'text',maxLength:400}]},
 ...DECISION_KEYS.map(([k,q]):FieldDef=>({key:'q_'+k,label:'Decision tree: '+q,type:'select',options:[{code:'yes',label:'Yes'},{code:'no',label:'No'}]})),
 {key:'additionalClasses',label:'Additional SAF activity classes',type:'multi',options:opts('classes')},{key:'additionalPermits',label:'Additional permits',type:'multi',options:opts('permits')},
];
const toTaskForm=(t:Row):Row=>({...t,...Object.fromEntries(DECISION_KEYS.map(([k])=>['q_'+k,t.decision?.answers?.[k]||''])),additionalClasses:t.decision?.additionalClasses||[],additionalPermits:t.decision?.additionalPermits||[],
 apClasses:t.applicability?.equipmentClasses||[],apConditions:t.applicability?.conditions||[],apExclusions:t.applicability?.exclusions||[]});
const numOrNull=(x:unknown)=>x===''||x===undefined||x===null?null:Number(x);
const fromTaskForm=(v:Row,base:Row):Row=>{
 const answers=Object.fromEntries(DECISION_KEYS.map(([k])=>[k,v['q_'+k]]).filter(([,x])=>x==='yes'||x==='no'));
 const out:Row={...base,...v,durationMinutes:numOrNull(v.durationMinutes),crew:Number(v.crew),decision:{...(base.decision||{}),answers,additionalClasses:v.additionalClasses||[],additionalPermits:v.additionalPermits||[]},
  steps:(v.steps||[]).map((x:Row)=>({...x,minutes:numOrNull(x.minutes),crew:numOrNull(x.crew)})),
  applicability:{equipmentClasses:v.apClasses||[],conditions:v.apConditions||[],exclusions:v.apExclusions||[]}};
 for(const [k] of DECISION_KEYS)delete out['q_'+k];for(const k of ['additionalClasses','additionalPermits','apClasses','apConditions','apExclusions'])delete out[k];
 return out;
};
function TaskLevel({asm,ai,ti,editable,opts,setEdit,change,openRisk,onDeleted}:{asm:Row;ai:number;ti:number;editable:boolean;opts:OptsFn;setEdit:EditFn;change:(fn:(a:Row)=>void)=>void;openRisk:(i:number)=>void;onDeleted:()=>void}){
 const t=asm.activities[ai].tasks[ti],v=t.decision?.verdict||{};
 return <div className='space-y-3'>
  <section className='space-y-2 rounded-xl border border-line p-3'>
   <div className='flex items-start gap-2'><div className='min-w-0 flex-1'><p className='font-mono text-xs text-muted'>{t.code||'New task'}</p><h3 className='font-semibold text-ink'>{t.name}</h3><p className='text-sm text-soft'>{t.nature} · {stateLabel(opts,t.machineState)} · {t.durationMinutes} min{t.durationBasis==='SUM_OF_STEP_MINUTES'?' (sum of steps)':''} · crew {t.crew}</p></div>
    {editable&&<Button variant='secondary' type='button' onClick={()=>setEdit({title:'Task',defs:taskDefs(opts,asm,t),initial:toTaskForm(t),save:x=>{change(a=>{a.activities[ai].tasks[ti]=fromTaskForm(x,a.activities[ai].tasks[ti]);});setEdit(null);},del:()=>{change(a=>{a.activities[ai].tasks.splice(ti,1);});setEdit(null);onDeleted();}})}><Pencil className='h-4 w-4'/>Edit</Button>}</div>
   <Facts rows={[['Energy',(t.energySourceLabels||[]).join(', ')],['PPE',(t.ppeCodes||[]).map((c:string)=>opts('ppe').find(o=>o.code===c)?.label||c).join(', ')],['Tools',(t.tools||[]).join(', ')],['Spares',(t.spares||[]).join(', ')],['Competencies',(t.competencies||[]).join('; ')],
    ['Applies to',(t.applicability?.equipmentClasses||[]).join(', ')],['Conditions',(t.applicability?.conditions||[]).join('; ')],['Exclusions',(t.applicability?.exclusions||[]).join('; ')],['End state',t.expectedEndState],
    ['Source',t.source?t.source.catalogue+' '+t.source.version+' · task '+String(t.source.taskId||'').slice(0,8):'']]}/>
  </section>
  <section className='space-y-2 rounded-xl border border-line p-3'>
   <h4 className='text-sm font-semibold text-ink'>SAF decision tree</h4>
   {v.code?<p className='text-sm text-ink'><Badge tone={v.exception?'warn':'brand'}>{v.code} {v.label}</Badge> {v.reason}</p>:<p className='mems-warning rounded-lg p-2 text-sm'>Incomplete: answer the reachable questions and save.</p>}
   <ol className='space-y-1 text-sm'>{(t.decision?.path||[]).map((q:Row)=><li key={q.key} className='flex gap-2'><span className='min-w-0 flex-1 text-soft'>{q.question}</span><span className='font-semibold text-ink'>{q.answer}</span></li>)}</ol>
   {(t.decision?.permits||[]).length>0&&<p className='text-xs text-muted'>Permits: {t.decision.permits.map((c:string)=>opts('permits').find(o=>o.code===c)?.label||c).join(', ')}</p>}
  </section>
  <Section title={'Steps ('+(t.steps||[]).length+')'}><ol className='space-y-2'>{(t.steps||[]).map((s:Row,i:number)=><li key={i} className='flex gap-2 rounded-xl border border-line p-2 text-sm text-ink'><span className='font-bold text-muted'>{i+1}</span><span className='min-w-0 flex-1 space-y-1'>
    <span className='flex flex-wrap items-center gap-1 text-xs text-muted'>{s.phase&&<Badge tone='muted'>{words(s.phase)}</Badge>}{s.minutes?<span>{s.minutes} min{s.crew>1?' · crew '+s.crew:''}</span>:null}{s.critical&&<Badge tone='danger'>Critical</Badge>}{s.holdPoint&&<Badge tone='warn'>Hold point</Badge>}</span>
    {s.title&&<span className='block font-semibold'>{s.title}</span>}<span className='block'>{s.instruction}</span>
    {s.expectedResult&&<span className='block text-xs text-soft'>Expected: {s.expectedResult}</span>}
    {(s.hazardCodes||[]).length>0&&<span className='block text-xs text-muted'>Hazards: {s.hazardCodes.map((h:string)=>(t.risks||[]).find((r:Row)=>r.hazardCode===h)?.hazardLabel||h).join(', ')}</span>}</span></li>)}</ol></Section>
  {(t.measurements||[]).length>0&&<Section title={'Measurements ('+t.measurements.length+')'}><ul className='space-y-2'>{t.measurements.map((m:Row,i:number)=><li key={i} className='rounded-xl border border-line p-2 text-sm text-ink'><span className='font-semibold'>{m.name}</span>{m.unit&&<span className='text-muted'> ({m.unit})</span>} <Badge tone='muted'>{m.dataType}</Badge>{m.asFoundAsLeft&&<span className='text-xs text-muted'> · as found and as left</span>}{m.trend&&<span className='text-xs text-muted'> · trended</span>}
    {m.method&&<span className='block text-xs text-soft'>{m.method}</span>}<span className='block text-xs text-muted'>Limits: {m.limits?.min!==null&&m.limits?.min!==undefined?'min '+m.limits.min+' ':''}{m.limits?.max!==null&&m.limits?.max!==undefined?'max '+m.limits.max+' ':''}{m.limits?.source}</span></li>)}</ul></Section>}
  {(t.acceptanceCriteria||[]).length>0&&<Section title='Acceptance criteria'><ul className='list-disc space-y-1 pl-5 text-sm text-ink'>{t.acceptanceCriteria.map((c:string,i:number)=><li key={i}>{c}</li>)}</ul></Section>}
  {(t.followUp||[]).length>0&&<Section title='Follow-up rules'><ul className='space-y-1 text-sm text-ink'>{t.followUp.map((f:Row,i:number)=><li key={i} className='rounded-xl border border-line p-2'><span className='font-semibold'>{words(f.trigger)}</span> → {words(f.action)}{f.targetSubcategory?' ('+f.targetSubcategory+')':''}{f.condition&&<span className='block text-xs text-soft'>{f.condition}</span>}</li>)}</ul></Section>}
  {(t.references||[]).length>0&&<Section title='References'><ul className='space-y-1 text-sm'>{t.references.map((r:Row,i:number)=><li key={i} className='rounded-xl border border-line p-2 text-ink'>{r.url?<a className='font-semibold text-brand underline' href={r.url} target='_blank' rel='noopener noreferrer'>{r.title}</a>:<span className='font-semibold'>{r.title}</span>}{r.application&&<span className='block text-xs text-soft'>{r.application}</span>}</li>)}</ul></Section>}
  <Section title={'Risk assessment ('+(t.risks||[]).length+')'}>
   {(t.risks||[]).map((r:Row,i:number)=><button key={i} type='button' onClick={()=>openRisk(i)} className='w-full space-y-1 rounded-xl border border-line p-3 text-left active:bg-page'>
    <span className='block text-sm font-semibold text-ink'>{r.hazardLabel||r.hazardCode}</span><span className='block text-xs text-muted'>{r.energySourceLabel}</span>
    <span className='flex flex-wrap items-center gap-2 text-xs'>{r.initial?.score!==undefined&&<Badge tone={band(r.initial.band)}>Initial {r.initial.score} {r.initial.band}</Badge>}<span>→</span>{r.residual?.score!==undefined&&<Badge tone={band(r.residual.band)}>Residual {r.residual.score} {r.residual.band}</Badge>}<span className='text-muted'>{(r.mitigations||[]).length} mitigations</span></span></button>)}
   {editable&&<Button type='button' onClick={()=>setEdit({title:'New hazard risk',defs:riskDefs(opts,t),initial:{injuryCodes:[],mitigations:[{}],initial:{}},save:x=>{change(a=>{a.activities[ai].tasks[ti].risks.push(fromRiskForm(x,{}));});setEdit(null);}})}><Plus className='h-4 w-4'/>Hazard risk</Button>}
  </Section>
 </div>;
}
const riskDefs=(opts:OptsFn,t:Row):FieldDef[]=>[
 {key:'hazardCode',label:'SAF hazard',type:'select',required:true,options:opts('hazards')},
 {key:'energySourceCode',label:'Hazardous energy source',type:'select',options:opts('energy').filter(o=>(t.energySourceCodes||[]).includes(o.code))},
 {key:'exposure',label:'Exposure (who, how, when)',type:'textarea',required:true,min:8,maxLength:600},{key:'consequence',label:'Consequence',type:'textarea',required:true,min:4,maxLength:400},
 {key:'injuryCodes',label:'Injuries',type:'multi',required:true,options:opts('injuries')},{key:'impactCode',label:'Impact',type:'select',options:opts('impacts')},
 {key:'iP',label:'Initial probability (1–5)',type:'int',required:true,min:1,max:5},{key:'iS',label:'Initial severity (1–5)',type:'int',required:true,min:1,max:5},{key:'iE',label:'Initial exposure (1–5)',type:'int',required:true,min:1,max:5},{key:'iA',label:'People affected (1–2)',type:'int',required:true,min:1,max:2},
 {key:'mitigations',label:'Mitigation',type:'rows',required:true,rows:[{key:'controlCode',label:'SAF control (sets the hierarchy level)',type:'select',required:true,options:opts('mitigations').map(o=>({code:o.code,label:o.code.split('-')[2]+' · '+o.label}))},{key:'instruction',label:'Task-specific instruction',type:'textarea',required:true,min:8,maxLength:600},{key:'verification',label:'Verification',type:'text',maxLength:300},{key:'status',label:'Status',type:'select',options:['PROPOSED','OPEN','CLOSED'].map(c=>({code:c,label:c}))}]},
];
const toRiskForm=(r:Row):Row=>({...r,iP:r.initial?.P,iS:r.initial?.S,iE:r.initial?.E,iA:r.initial?.A});
const fromRiskForm=(v:Row,base:Row):Row=>{const {iP,iS,iE,iA,...rest}=v;return {...base,...rest,initial:{P:Number(iP),S:Number(iS),E:Number(iE),A:Number(iA)}};};
function RiskLevel({asm,ai,ti,ri,editable,opts,setEdit,change,onDeleted}:{asm:Row;ai:number;ti:number;ri:number;editable:boolean;opts:OptsFn;masters:Masters|null|undefined;setEdit:EditFn;change:(fn:(a:Row)=>void)=>void;onDeleted:()=>void}){
 const t=asm.activities[ai].tasks[ti],r=t.risks[ri];
 return <div className='space-y-3'>
  <section className='space-y-2 rounded-xl border border-line p-3'>
   <div className='flex items-start gap-2'><div className='min-w-0 flex-1'><p className='font-mono text-xs text-muted'>{r.code||'New risk'} · {r.hazardCode}</p><h3 className='font-semibold text-ink'>{r.hazardLabel||r.hazardCode}</h3><p className='text-sm text-soft'>{r.hazardCategory} · {r.energySourceLabel}</p></div>
    {editable&&<Button variant='secondary' type='button' onClick={()=>setEdit({title:'Hazard risk',defs:riskDefs(opts,t),initial:toRiskForm(r),save:x=>{change(a=>{a.activities[ai].tasks[ti].risks[ri]=fromRiskForm(x,a.activities[ai].tasks[ti].risks[ri]);});setEdit(null);},del:()=>{change(a=>{a.activities[ai].tasks[ti].risks.splice(ri,1);});setEdit(null);onDeleted();}})}><Pencil className='h-4 w-4'/>Edit</Button>}</div>
   <Facts rows={[['Exposure',r.exposure],['Consequence',r.consequence],['Injuries',(r.injuryLabels||r.injuryCodes||[]).join(', ')],['Impact',opts('impacts').find(o=>o.code===r.impactCode)?.label||'']]}/>
  </section>
  <section className='grid grid-cols-2 gap-2'>
   {[['Initial',r.initial],['Residual (all mitigations closed)',r.residual]].map(([l,x])=><div key={l as string} className='rounded-xl border border-line p-3'><p className='text-xs text-muted'>{l as string}</p>{x&&(x as Row).score!==undefined?<><p className='text-2xl font-bold text-ink'>{(x as Row).score}</p><Badge tone={band((x as Row).band)}>{(x as Row).band}</Badge><p className='mt-1 text-xs text-muted'>P{(x as Row).P} × S{(x as Row).S} × E{(x as Row).E} × A{(x as Row).A}</p></>:<p className='text-sm text-muted'>Calculated on save</p>}</div>)}
  </section>
  <Section title='Mitigations in hierarchy order'>
   <ol className='space-y-2'>{(r.mitigations||[]).map((m:Row,i:number)=><li key={i} className='space-y-1 rounded-xl border border-line p-3 text-sm'>
    <p className='flex flex-wrap items-center gap-2'><Badge tone='brand'>{m.hierarchyCode||m.controlCode?.split('-')[2]}</Badge><span className='font-mono text-xs text-muted'>{m.controlCode}</span>{m.scoreAfterClosure!==undefined&&<span className='text-xs text-muted'>Score when closed: <span className='font-semibold text-ink'>{m.scoreAfterClosure}</span> {m.bandAfterClosure}</span>}<Badge tone={m.status==='CLOSED'?'brand':'muted'}>{m.status||'PROPOSED'}</Badge></p>
    {m.controlLabel&&<p className='text-xs text-soft'>{m.controlLabel}</p>}<p className='text-ink'>{m.instruction}</p>{m.verification&&<p className='text-xs text-muted'>Verify: {m.verification}</p>}</li>)}</ol>
  </Section>
 </div>;
}
