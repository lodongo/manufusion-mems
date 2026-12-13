import {useState} from 'react';
import {ArrowLeft,ChevronRight} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {Card,Spinner,Button,useLoad} from './kit';
import {downloadBlob} from '../lib/xlsx';
import {MAINTENANCE_PROGRAM_V2} from '../shared/maintenanceProgramClassification';
const API='/api/admin/mnt/program-v2/classification';
type State={verified:boolean;version:string;status:string;categories:number;subcategories:number;definitions:typeof MAINTENANCE_PROGRAM_V2};
export default function MaintenanceProgramMetadataBrowser({canWrite}:{canWrite:boolean}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<State>(API),[]);
 const [groupCode,setGroupCode]=useState(''),[subCode,setSubCode]=useState(''),[busy,setBusy]=useState(false),[issue,setIssue]=useState('');
 const groups=data?.definitions||MAINTENANCE_PROGRAM_V2;
 const group=groups.find(g=>g.code===groupCode),sub=group?.subcategories.find(s=>s.code===subCode);
 const seed=async()=>{setBusy(true);setIssue('');try{await callBackend(API+'/seed');reload();}catch(e){setIssue(e instanceof Error?e.message:String(e));}finally{setBusy(false);}};
 return <div className="space-y-3">
 <Card className="space-y-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="font-semibold text-ink">Maintenance Categories &amp; Subcategories</h2><p className="text-sm text-soft">Classification master · definitions only</p></div><Button variant="secondary" onClick={()=>downloadBlob(new Blob([JSON.stringify({version:data?.version||'2026.12.11-classification.1',categories:groups},null,2)],{type:'application/json'}),'maintenance-classification.json')}>Export JSON</Button></div>
 <div className="grid grid-cols-2 gap-2"><div className="rounded-xl border border-line p-3"><p className="text-xs text-soft">Categories</p><p className="text-xl font-semibold">{groups.length}</p></div><div className="rounded-xl border border-line p-3"><p className="text-xs text-soft">Subcategories</p><p className="text-xl font-semibold">{groups.reduce((n,g)=>n+g.subcategories.length,0)}</p></div></div>
 {loading&&<Spinner/>}{error&&<p role="alert" className="text-red-500 text-sm">{error}</p>}{issue&&<p role="alert" className="text-red-500 text-sm">{issue}</p>}
 {data&&<p className="text-xs text-soft">{data.verified?'Database verified · '+data.version:'Definitions available; database verification pending.'}</p>}
 {canWrite&&data&&!data.verified&&<Button busy={busy} onClick={()=>void seed()}>Seed classification master</Button>}
 </Card>
 <nav aria-label="Classification breadcrumb" className="flex flex-wrap items-center gap-2 text-sm"><button className="text-brand" onClick={()=>{setGroupCode('');setSubCode('');}}>Categories</button>{group&&<><ChevronRight size={14}/><button className="text-brand" onClick={()=>setSubCode('')}>{group.name}</button></>}{sub&&<><ChevronRight size={14}/><span aria-current="page">{sub.name}</span></>}</nav>
 {group&&<button className="flex min-h-11 items-center gap-2 text-sm text-brand" onClick={()=>sub?setSubCode(''):setGroupCode('')}><ArrowLeft size={16}/>Back</button>}
 {!group&&<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{groups.map(g=><button key={g.code} onClick={()=>setGroupCode(g.code)} className="rounded-2xl border border-line bg-panel p-4 text-left" style={{borderLeft:'4px solid '+g.color}}><p className="text-xs font-mono text-soft">{g.code}</p><p className="font-semibold">{g.name} →</p><p className="my-2 text-sm text-soft">{g.description}</p><p className="text-xs font-medium">{g.subcategories.length} subcategories</p></button>)}</div>}
 {group&&!sub&&<><Card><p className="text-xs font-mono text-soft">{group.code}</p><h3 className="font-semibold">{group.name}</h3><p className="mt-2 text-sm text-soft">{group.description}</p></Card><div className="grid gap-3 sm:grid-cols-2">{group.subcategories.map(s=><button key={s.code} onClick={()=>setSubCode(s.code)} className="rounded-xl border border-line bg-panel p-4 text-left" style={{borderLeft:'4px solid '+group.color}}><p className="text-xs font-mono text-soft">{s.code}</p><p className="font-semibold">{s.name} →</p><p className="mt-1 text-sm text-soft">{s.description}</p></button>)}</div></>}
 {group&&sub&&<Card><p className="text-xs font-mono text-soft">{sub.code}</p><h3 className="text-lg font-semibold">{sub.name}</h3><p className="mt-3 text-sm leading-relaxed">{sub.description}</p></Card>}
 </div>;
}
