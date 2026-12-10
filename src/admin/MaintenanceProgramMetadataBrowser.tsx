import MaintenanceProgramExternalBrowser from './MaintenanceProgramExternalBrowser';
import {useState} from 'react';
import {callBackend} from '../lib/backend';
import {downloadBlob} from '../lib/xlsx';
import {Card,Spinner,useLoad} from './kit';
type Row=Record<string,any>;
type Status={loaded:boolean;version:string;statistics:Row;subcategories:Row[];seededSubcategories:string[];sha256:string};
const api='/api/admin/mnt/program-v2',btn='rounded-xl border border-line px-3 py-2 text-sm font-medium';
export default function MaintenanceProgramMetadataBrowser({canWrite}:{canWrite:boolean}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<Status>(api+'/status',{}),[]);
 const [busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[progress,setProgress]=useState(''),[section,setSection]=useState<Row|null>(null),[detail,setDetail]=useState<Row|null>(null),[search,setSearch]=useState(''),[category,setCategory]=useState(''),[edit,setEdit]=useState(false),[json,setJson]=useState('');
 async function run(action:string,code?:string,id?:string){
  setBusy(true);setIssue('');
  try{
   if(action==='seed'&&data){const done=new Set(data.seededSubcategories);for(const s of data.subcategories){if(done.has(s.code))continue;setProgress('Seeding '+s.code+' · '+s.label);await callBackend(api+'/seed-subcategory',{code:s.code});}await callBackend(api+'/finish',{});setProgress('All 19 draft subcategories verified.');reload();}
   if(action==='section'){setDetail(null);setEdit(false);setSearch('');setSection(await callBackend<Row>(api+'/subcategory',{code}));}
   if(action==='task'){const r=await callBackend<Row>(api+'/task',{code,id});setDetail(r);setJson(JSON.stringify(r.task,null,2));setEdit(false);}
   if(action==='export'){const r=await callBackend<{json:string}>(api+'/export',{});downloadBlob(new Blob([r.json],{type:'application/json'}),'MEMS_Maintenance_Program_v2_DRAFT.json');}
   if(action==='save'&&section&&detail){const r=await callBackend<Row>(api+'/save-task-draft',{code:section.code,id:detail.task.id,expectedRevision:detail.draftRevision,json});setDetail(r);setJson(JSON.stringify(r.task,null,2));setEdit(false);setProgress('Controlled task draft revision '+r.draftRevision+' saved.');}
  }catch(e){setIssue(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 return <div className="space-y-3">
 <MaintenanceProgramExternalBrowser canWrite={canWrite}/>
 <details><summary className="text-sm text-soft cursor-pointer">Earlier bundled draft catalogue (separate release)</summary>
 <Card><h2 className="font-semibold text-ink">Universal Maintenance Program v2</h2><p className="text-sm text-soft">Controlled global Maintenance metadata. Draft technical instructions and candidate SAF controls, never authorization to execute. No change to current operational records.</p>
 {loading&&<Spinner/>}{error&&<p className="text-red-400">{String(error)}</p>}{issue&&<p role="alert" className="text-red-400">{issue}</p>}{progress&&<p className="text-sm text-soft">{progress}</p>}
 {data&&<><p className="my-2 font-medium">{data.loaded?'Seeded and verified in database':'Draft seed not complete'} · {data.version}</p>
 <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 my-3">{[['Categories',data.statistics.categories],['Subcategories',data.statistics.subcategories],['Activity records',data.statistics.activities],['Detailed tasks',data.statistics.tasks],['Execution steps',data.statistics.steps],['Source task templates',data.statistics.sourceTaskTemplates]].map(([n,v])=><div key={n} className="rounded-xl border border-line p-3"><p className="text-xs text-soft">{n}</p><p className="text-xl font-semibold">{v}</p></div>)}</div>
 <p className="text-xs text-soft">{data.seededSubcategories.length}/19 subcategories seeded · all records remain draft</p><div className="flex flex-wrap gap-2 my-3">{canWrite&&!data.loaded&&<button className={btn} disabled={busy} onClick={()=>void run('seed')}>{busy?'Processing…':'Load / resume JSON seed'}</button>}<button className={btn} disabled={busy} onClick={()=>void run('export')}>Download expanded draft JSON</button></div>
 <div className="flex flex-wrap gap-2">{['','MT01','MT02','MT03'].map(c=><button key={c||'all'} className={btn+(category===c?' border-brand':'')} onClick={()=>{setCategory(c);setSection(null);setDetail(null);}}>{c||'All'}</button>)}</div>
 <div className="grid gap-2 sm:grid-cols-2 mt-3">{data.subcategories.filter(s=>!category||s.category===category).map(s=><button key={s.code} disabled={busy||!data.loaded} onClick={()=>void run('section',s.code)} className={btn+' text-left'}><span className="text-xs" style={{color:s.color}}>{s.code}</span><p className="font-semibold">{s.label}</p><p className="text-xs text-soft">{s.activityCount} activities · {s.taskCount} tasks</p></button>)}</div></>}
 </Card>
 {section&&<Card><div className="flex justify-between gap-2"><h3 className="font-semibold">{section.code} · {section.name}</h3><button className={btn} onClick={()=>{setSection(null);setDetail(null);}}>Close</button></div>
 <input className="w-full rounded-xl border border-line bg-transparent p-2 my-3" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search activity, task or discipline"/>
 {section.activities.map((a:Row)=>{const ts=a.tasks.filter((t:Row)=>(a.activityType+' '+a.name+' '+t.name+' '+t.disciplines.join(' ')).toLowerCase().includes(search.toLowerCase()));return ts.length>0&&<details key={a.id} className="border-b border-line py-2"><summary className="cursor-pointer"><span className="text-xs text-soft">{a.activityType} · </span>{a.name} ({ts.length})</summary>{ts.map((t:Row)=><button key={t.id} className={btn+' block w-full text-left my-2'} disabled={busy} onClick={()=>void run('task',section.code,t.id)}><strong>{t.name}</strong><p className="text-xs text-soft">{t.durationMinutes} min · {t.steps.length} steps · {t.disciplines.join(', ')}</p></button>)}</details>})}
 </Card>}
 {detail&&<Card><div className="flex justify-between gap-2"><div><p className="text-xs text-soft">{detail.activity}</p><h3 className="font-semibold">{detail.task.name}</h3><p className="text-xs text-soft">Draft revision {detail.draftRevision} · {detail.task.durationMinutes} min</p></div><button className={btn} onClick={()=>{setDetail(null);setEdit(false);}}>Close</button></div>
 <p className="text-sm my-2">{detail.task.objective}</p><h4 className="font-semibold mt-3">Main hazards & mitigations</h4>{detail.task.safety.hazards.map((h:Row)=><details key={h.hazardCode} className="border-b border-line py-2"><summary>{h.hazardLabel||h.hazardCode}</summary>{h.mitigations.map((c:Row)=><p className="text-sm py-1" key={c.mitigationCode}>{c.critical?'Critical · ':''}{c.instruction}<span className="block text-xs text-soft">{c.mitigationCode}</span></p>)}</details>)}
 <h4 className="font-semibold mt-3">Core steps</h4>{detail.task.steps.map((s:Row)=><details className="border-b border-line py-2" key={s.sequence}><summary>{s.sequence}. {s.title} · {s.estimatedMinutes} min{s.unforgivable?' · Mandatory gate':''}</summary><p className="text-sm">{s.instruction}</p><p className="text-sm mt-1">Expected: {s.expectedResult}</p>{s.controls.map((c:Row)=><p className="text-xs text-soft mt-1" key={c.hazardCode+c.mitigationCode}>{c.instruction}</p>)}</details>)}
 <h4 className="font-semibold mt-3">Expected end state</h4><p className="text-sm">{detail.task.expectedEndState}</p>
 <details className="mt-3"><summary>Resources, measurements, acceptance and references</summary><pre className="whitespace-pre-wrap break-words text-xs">{JSON.stringify({resources:detail.task.resources,measurements:detail.task.measurements,acceptanceCriteria:detail.task.acceptanceCriteria,technicalReferences:detail.task.technicalReferences,followUp:detail.task.followUp},null,2)}</pre></details>
 <div className="flex flex-wrap gap-2 mt-3"><button className={btn} onClick={()=>downloadBlob(new Blob([JSON.stringify(detail.task,null,2)],{type:'application/json'}),detail.task.id+'.json')}>Download task JSON</button>{canWrite&&<button className={btn} onClick={()=>setEdit(!edit)}>{edit?'Cancel edit':'Revise task draft'}</button>}</div>
 {edit&&canWrite&&<><textarea className="mt-3 w-full rounded border border-line bg-transparent p-2 font-mono text-xs" rows={15} value={json} onChange={e=>setJson(e.target.value)}/><button className={btn} disabled={busy} onClick={()=>void run('save')}>Validate and save draft revision</button></>}
 </Card>}
 </details>
 </div>;
}
