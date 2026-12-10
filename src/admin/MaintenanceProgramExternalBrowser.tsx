import {useState} from 'react';
import {callBackend} from '../lib/backend';
import {Card,Spinner,useLoad} from './kit';
import {downloadBlob} from '../lib/xlsx';

type Row=Record<string,any>;
const api='/api/admin/mnt/program-v2/external';
const button='rounded-xl border border-line px-3 py-2 text-sm font-medium disabled:opacity-50';
const tile=button+' text-left p-4 hover:border-current min-w-0';
const grid='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3';
const natureNames:Record<string,string>={CHECK:'Check',DO:'Do',CHECK_AND_DO:'Check & Do'};
const tabs=['Overview','Safety','Steps','Metadata'] as const;
type Tab=typeof tabs[number];
const sum=(rows:Row[],key:string)=>rows.reduce((n,r)=>n+Number(r[key]||0),0);
const labelNature=(n:string)=>natureNames[n]||n;
export default function MaintenanceProgramExternalBrowser({canWrite}:{canWrite:boolean}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<Row>(api+'/status'),[]);
 const [groupCode,setGroupCode]=useState(''),[code,setCode]=useState(''),[activityType,setActivityType]=useState(''),[nature,setNature]=useState(''),[items,setItems]=useState<Row[]>([]),[query,setQuery]=useState(''),[detail,setDetail]=useState<Row|null>(null),[taskId,setTaskId]=useState(''),[tab,setTab]=useState<Tab>('Overview'),[page,setPage]=useState(0);
 const [taskEdit,setTaskEdit]=useState<Row|null>(null),[taskJson,setTaskJson]=useState('');
 const [busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[progress,setProgress]=useState('');
 const groups:Row[]=data?.header?.maintenanceTypes||[];
 const group=groups.find(g=>g.code===groupCode);
 const sub:Row|undefined=group?.subcategories.find((s:Row)=>s.code===code);
 const task:Row|undefined=detail?.tasks.find((t:Row)=>t.id===taskId);
 const types=[...new Set(items.map(a=>String(a.activityType)))].sort();
 const typed=items.filter(a=>a.activityType===activityType);
 const visible=typed.filter(a=>(!nature||a.nature===nature)&&(a.name+' '+a.activityType+' '+a.nature).toLowerCase().includes(query.toLowerCase()));
 const pageSize=18;
 const resetActivity=()=>{setDetail(null);setTaskId('');setTaskEdit(null);setTaskJson('');setTab('Overview');};
 function navigate(level:number){if(busy)return;if(taskEdit&&!window.confirm('Discard unsaved task draft?'))return;setIssue('');setQuery('');setPage(0);if(level<6){setTaskId('');setTaskEdit(null);setTaskJson('');setTab('Overview');}if(level<5)setDetail(null);if(level<4)setNature('');if(level<3)setActivityType('');if(level<2){setCode('');setItems([]);}if(level<1)setGroupCode('');}
 async function seed(){
  setBusy(true);setIssue('');setProgress('Checking bundled release…');
  try{
   const plan=await callBackend<{chunks:Row[]}>(api+'/plan'),state=await callBackend<Row>(api+'/begin');
   if(state.status==='DRAFT_REVIEW'){setProgress('This draft is already seeded.');reload();return;}
   const done=new Set(state.receipts);let complete=done.size;
   for(const c of plan.chunks){if(done.has(c.key))continue;setProgress('Seeding '+c.code+' · '+complete+'/'+plan.chunks.length+' verified chunks');await callBackend(api+'/batch',{code:c.code,index:c.index});complete++;}
   const result=await callBackend<Row>(api+'/finish');setProgress('Verified '+result.totals.tasks+' detailed tasks in draft review.');reload();
  }catch(e){setIssue(e instanceof Error?e.message:String(e));reload();}finally{setBusy(false);}
 }
 async function open(c:string){
  setBusy(true);setIssue('');resetActivity();setActivityType('');setNature('');setQuery('');setPage(0);
  try{const r=await callBackend<{items:Row[]}>(api+'/list',{code:c});setItems(r.items);setCode(c);}catch(e){setIssue(String(e));}finally{setBusy(false);}
 }
 async function select(id:string){
  setBusy(true);setIssue('');resetActivity();
  try{setDetail((await callBackend<Row>(api+'/activity',{id})).activity);}catch(e){setIssue(String(e));}finally{setBusy(false);}
 }
 async function save(){if(!detail||!taskEdit)return;setBusy(true);setIssue('');try{const r=await callBackend<Row>(api+'/save-task-draft',{activityId:detail.id,taskId:taskEdit.id,expectedRevision:taskEdit.draftRevision,json:taskJson});setDetail(r.activity);setTaskEdit(null);setTaskJson('');setProgress('Controlled draft revision saved.');}catch(e){setIssue(e instanceof Error?e.message:String(e));}finally{setBusy(false);}}
 const crumbs=[{name:'Categories',level:0},...(group?[{name:group.name,level:1}]:[]),...(sub?[{name:sub.name,level:2}]:[]),...(activityType?[{name:activityType,level:3}]:[]),...(nature?[{name:labelNature(nature),level:4}]:[]),...(detail?[{name:detail.name,level:5}]:[]),...(task?[{name:task.name,level:6}]:[])];
 const current=crumbs[crumbs.length-1].level;
 const exportJson=(r:Row)=>downloadBlob(new Blob([JSON.stringify(r,null,2)],{type:'application/json'}),r.id+'.json');
 return <Card>
  <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="font-semibold text-ink">Universal maintenance program</h2><p className="text-sm text-soft">Controlled draft catalogue · not authorized for execution</p></div>{data&&<span className="rounded-lg border border-line px-2 py-1 text-xs">{data.version}</span>}</div>
  {loading&&<Spinner/>}{error&&<p role="alert" className="text-red-400">{String(error)}</p>}{issue&&<p role="alert" className="text-red-400 break-words">{issue}</p>}{progress&&<p role="status" className="text-sm">{progress}</p>}
  {data&&<><div className="my-3 grid grid-cols-3 gap-2">{[['Activities',data.totals.activities],['Tasks',data.totals.tasks],['Steps',data.totals.steps]].map(([name,n])=><div key={name} className="rounded-xl border border-line p-2"><p className="text-xs text-soft">{name}</p><p className="font-semibold">{Number(n).toLocaleString()}</p></div>)}</div>
  <p className="text-sm text-soft">{data.status==='DRAFT_REVIEW'?'Seeded and verified — draft review':data.status==='IMPORTING'?'Import incomplete — resume bundled seed':'Not yet imported'}</p>
  {canWrite&&data.status!=='DRAFT_REVIEW'&&<button className={button+' my-3'} disabled={busy} onClick={()=>void seed()}>{busy?'Processing…':'Load / resume complete JSON seed'}</button>}
  {data.status==='DRAFT_REVIEW'&&<>
   <nav aria-label="Maintenance catalogue breadcrumb" className="flex flex-wrap items-center gap-1 my-4 text-sm">{crumbs.map((c,i)=><span key={c.level} className="flex items-center gap-1 min-w-0">{i>0&&<span aria-hidden="true" className="text-soft">›</span>}<button disabled={busy||c.level===current} aria-current={c.level===current?'page':undefined} className="rounded-md px-2 py-1 text-left break-words disabled:font-semibold" onClick={()=>navigate(c.level)}>{c.name}</button></span>)}</nav>
   {current>0&&<button className={button+' mb-3'} disabled={busy} onClick={()=>navigate(crumbs[crumbs.length-2].level)}>← Back</button>}
   {busy&&<Spinner/>}
   {current===0&&<><h3 className="font-semibold mb-2">Choose a maintenance category</h3><div className={grid}>{groups.map(g=><button key={g.code} className={tile} style={{borderLeft:'4px solid '+g.color}} disabled={busy} onClick={()=>setGroupCode(g.code)}><span className="text-xs text-soft">{g.code}</span><p className="font-semibold">{g.name} →</p><p className="text-xs text-soft">{g.subcategories.length} subcategories · {sum(g.subcategories.map((s:Row)=>s.statistics),'tasks')} tasks</p></button>)}</div></>}
   {current===1&&group&&<><h3 className="font-semibold mb-2">Choose a subcategory</h3><div className={grid}>{group.subcategories.map((s:Row)=><button key={s.code} className={tile} disabled={busy} onClick={()=>void open(s.code)}><span className="text-xs" style={{color:group.color}}>{s.code}</span><p className="font-semibold">{s.name} →</p><p className="text-xs text-soft">{s.statistics.activities} activities · {s.statistics.tasks} tasks</p></button>)}</div></>}
   {current===2&&<><h3 className="font-semibold mb-2">Choose an activity type</h3><div className={grid}>{types.map(t=>{const rows=items.filter(a=>a.activityType===t);return <button key={t} className={tile} disabled={busy} onClick={()=>setActivityType(t)}><p className="font-semibold">{t} →</p><p className="text-xs text-soft">{rows.length} activities · {sum(rows,'tasks')} tasks</p></button>;})}</div>{!types.length&&<p className="text-soft">No activity types available.</p>}</>}
   {current===3&&<><h3 className="font-semibold mb-2">Choose work nature</h3><div className={grid}>{Object.entries(natureNames).map(([n,name])=>{const rows=typed.filter(a=>a.nature===n);return <button key={n} className={tile} disabled={busy||!rows.length} onClick={()=>{setNature(n);setPage(0);}}><p className="font-semibold">{name} →</p><p className="text-xs text-soft">{rows.length} activities · {sum(rows,'tasks')} tasks</p></button>;})}</div></>}
   {current===4&&<><h3 className="font-semibold">Choose an activity</h3><input aria-label="Search activities" className="w-full rounded-xl border border-line bg-transparent p-3 my-3" placeholder="Search activities in this group" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/><p className="text-xs text-soft mb-2">{visible.length} matching activities</p><div className={grid}>{visible.slice(page*pageSize,(page+1)*pageSize).map(a=><button key={a.id} className={tile} disabled={busy} onClick={()=>void select(a.id)}><p className="font-semibold break-words">{a.name} →</p><p className="text-xs text-soft">{a.tasks} tasks · {a.steps} steps</p></button>)}</div>{!visible.length&&<p className="text-soft">No matching activities.</p>}{visible.length>pageSize&&<div className="flex items-center justify-between gap-2 mt-3"><button className={button} disabled={page===0||busy} onClick={()=>setPage(p=>p-1)}>Previous</button><span className="text-sm">{page+1} / {Math.ceil(visible.length/pageSize)}</span><button className={button} disabled={(page+1)*pageSize>=visible.length||busy} onClick={()=>setPage(p=>p+1)}>Next</button></div>}</>}
   {current===5&&detail&&<><div className="flex flex-wrap items-center justify-between gap-2 mb-3"><h3 className="font-semibold">Choose a task</h3><button className={button} onClick={()=>exportJson(detail)}>Export activity JSON</button></div><div className={grid}>{detail.tasks.map((t:Row)=><button key={t.id} className={tile} disabled={busy} onClick={()=>{setTaskId(t.id);setTab('Overview');}}><p className="font-semibold break-words">{t.name} →</p><p className="text-xs text-soft">{labelNature(t.nature)} · {t.executionRequirements.duration.standardDurationMinutes} min · {t.executionSteps.length} steps</p></button>)}</div></>}
   {current===6&&task&&<div className="space-y-3"><h3 className="font-semibold break-words">{task.name}</h3><p className="text-sm text-soft">{labelNature(task.nature)} · {task.executionRequirements.duration.standardDurationMinutes} min · Draft revision {task.draftRevision||0}</p><div className="flex flex-wrap gap-2" role="group" aria-label="Task sections">{tabs.map(t=><button key={t} className={button+(tab===t?' font-bold ring-1 ring-current':'')} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}{t==='Steps'?' ('+task.executionSteps.length+')':''}</button>)}</div>
    {tab==='Overview'&&<><div className="rounded-xl border border-line p-3"><h4 className="font-semibold">Objective</h4><p className="text-sm">{task.objective}</p></div><div className="rounded-xl border border-line p-3"><h4 className="font-semibold">Expected end state</h4><p className="text-sm">{task.expectedEndState}</p></div><div className="rounded-xl border border-line p-3"><h4 className="font-semibold">Acceptance criteria</h4>{(task.acceptanceCriteria||[]).map((x:unknown,i:number)=><p className="text-sm break-words" key={i}>{typeof x==='string'?x:JSON.stringify(x)}</p>)}</div></>}
    {tab==='Safety'&&<><p className="text-sm font-medium">Candidate controls only — site risk review required.</p>{task.safety.hazards.map((h:Row)=><details key={h.hazardCode} className="rounded-xl border border-line p-3"><summary className="font-medium">{h.hazardName} · {h.hazardCode}</summary>{h.mitigations.map((m:Row)=><p key={m.mitigationCode} className="text-sm my-2">{m.criticalControl?'Critical — ':''}{m.activitySpecificInstruction}</p>)}</details>)}</>}
    {tab==='Steps'&&task.executionSteps.map((s:Row)=><details key={s.stepId} className="rounded-xl border border-line p-3"><summary className="font-medium">{s.sequence}. {s.title} · {s.estimatedMinutes} min</summary><p className="text-xs text-soft">{s.unforgivable?'Unforgivable · ':''}{s.mandatory?'Mandatory':''}</p><p className="text-sm my-2">{s.instruction}</p><p className="text-sm text-soft">{s.safetyBrief}</p><p className="text-sm mt-2">Expected: {s.expectedResult}</p></details>)}
    {tab==='Metadata'&&<><button className={button} onClick={()=>exportJson(task)}>Export task JSON</button><details className="rounded-xl border border-line p-3"><summary>Full task metadata</summary><pre className="whitespace-pre-wrap break-words text-xs">{JSON.stringify(task,null,2)}</pre></details></>}
    {canWrite&&!taskEdit&&<button className={button} disabled={busy} onClick={()=>{setTaskEdit(task);setTaskJson(JSON.stringify(task,null,2));}}>Revise controlled task draft</button>}
    {taskEdit&&<div className="border border-line rounded-xl p-3"><h4 className="font-semibold">Revise draft: {taskEdit.name}</h4><textarea aria-label="Task draft JSON" className="w-full rounded border border-line bg-transparent p-2 font-mono text-xs" rows={15} value={taskJson} onChange={e=>setTaskJson(e.target.value)}/><div className="flex flex-wrap gap-2"><button className={button} disabled={busy} onClick={()=>void save()}>Validate and save draft revision</button><button className={button} disabled={busy} onClick={()=>{setTaskEdit(null);setTaskJson('');}}>Cancel</button></div></div>}
   </div>}
  </>}
  </>}
 </Card>;
}
