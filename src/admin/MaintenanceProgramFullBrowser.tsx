import {useState} from 'react';
import {callBackend} from '../lib/backend';
import {downloadBlob} from '../lib/xlsx';
import {Card,Spinner,useLoad} from './kit';
type Row=Record<string,any>;
type Status={version:string;loaded:boolean;completeBatches:string[];counts:Row;expected:Row;plan:Row[];subcategories:Row[]};
const api='/api/admin/mnt/program-v2/full-',btn='rounded-xl border border-line px-3 py-2 text-sm font-medium';
export default function MaintenanceProgramFullBrowser({canWrite}:{canWrite:boolean}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<Status>(api+'status',{}),[]);
 const [busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[problem,setProblem]=useState(''),[section,setSection]=useState<Row|null>(null),[detail,setDetail]=useState<Row|null>(null),[activity,setActivity]=useState(''),[search,setSearch]=useState(''),[nature,setNature]=useState(''),[edit,setEdit]=useState(false),[json,setJson]=useState('');
 async function seedBundled(){
  setBusy(true);setProblem('');setProgress('Loading bundled comprehensive master…');
  try{
   const st=await callBackend<Status>(api+'status',{}),completed=new Set(st.completeBatches);
   for(const p of st.plan){if(completed.has(p.id))continue;setProgress('Seeding '+p.id+' · '+(completed.size+1)+'/30');await callBackend(api+'seed-bundled-batch',{id:p.id});completed.add(p.id);}
   setProgress('Verifying full catalogue…');const r=await callBackend<Status>(api+'finish',{});if(!r.loaded)throw Error('Seed verification incomplete.');
   setProgress('Verified: 941 activities, 1,019 tasks and 7,258 steps. Draft only.');
  }catch(e){setProblem(e instanceof Error?e.message:String(e));setProgress('Import paused; resume the bundled seed.');}finally{setBusy(false);reload();}
 }
 async function upload(file:File){
  setBusy(true);setProblem('');setProgress('Reading comprehensive master JSON…');
  try{
   if(file.size>80000000)throw Error('Select the 65 MB consolidated master JSON, not the ZIP.');
   const p=JSON.parse(await file.text());
   if(p.catalogueVersion!=='2026.12.10-draft.1'||p.publicationStatus!=='DRAFT_REVIEW'||p.statistics?.subcategorySpecificTasks!==1019)throw Error('Select MEMS_Universal_Maintenance_Program_v2.json (1,019 tasks).');
   const groups=p.maintenanceTypes as Row[],header={...p,maintenanceTypes:groups.map(g=>({...g,subcategories:g.subcategories.map((s:Row)=>({...s,activities:[]}))}))};
   const st=await callBackend<Status>(api+'begin',{header});const completed=new Set(st.completeBatches);
   for(const g of groups)for(const s of g.subcategories){
    let list:Row[]=[],n=0,i=1;
    async function flush(){if(!list.length)return;const id=s.code+'-'+String(i++).padStart(2,'0');if(!completed.has(id)){setProgress('Seeding '+id+' · '+(completed.size+1)+'/30');await callBackend(api+'batch',{id,activities:list});completed.add(id);}list=[];n=0;}
    for(const a of s.activities){if(n+a.tasks.length>50)await flush();list.push(a);n+=a.tasks.length;}await flush();
   }
   setProgress('Verifying all 30 batch receipts…');const r=await callBackend<Status>(api+'finish',{});if(!r.loaded)throw Error('Seed verification incomplete.');
   setProgress('Verified: 941 activities, 1,019 tasks and 7,258 steps. Draft only.');
  }catch(e){setProblem(e instanceof Error?e.message:String(e));setProgress('Import paused. Select the same JSON to resume verified batches.');}finally{setBusy(false);reload();}
 }
 async function run(action:string,body:Row){
  setBusy(true);setProblem('');
  try{const r=await callBackend<Row>(api+action,body);if(action==='section'){setSection(r);setDetail(null);setSearch('');}else{setDetail(r);setJson(JSON.stringify(r.task,null,2));setEdit(false);}}
  catch(e){setProblem(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 return <div className="space-y-3"><Card><h2 className="font-semibold text-ink">Universal Maintenance Program V2 — Comprehensive metadata</h2><p className="text-sm text-soft">3 categories · 19 subcategories · 941 activities · 1,019 tasks · 7,258 steps. Development draft only; no operational maintenance data is deleted.</p>
 {loading&&<Spinner/>}{error&&<p role="alert" className="text-red-400">{String(error)}</p>}{problem&&<p role="alert" className="text-red-400">{problem}</p>}{progress&&<p className="text-sm my-2" role="status">{progress}</p>}
 {data&&<><p className="font-semibold my-2">{data.loaded?'Full catalogue verified in database':'Comprehensive draft seed incomplete'} · {data.version}</p><div className="grid grid-cols-2 sm:grid-cols-4 gap-2 my-2">{[['Batches',data.completeBatches.length,30],['Activities',data.counts.activities,941],['Tasks',data.counts.tasks,1019],['Steps',data.counts.steps,7258]].map(([n,v,total])=><div key={n} className="rounded-xl border border-line p-3"><p className="text-xs text-soft">{n}</p><p className="text-xl font-semibold">{v}/{total}</p></div>)}</div>
 {canWrite&&!data.loaded&&<button className={btn+' my-2'} disabled={busy} onClick={()=>void seedBundled()}>{busy?'Processing…':'Seed / resume bundled comprehensive catalogue'}</button>}
 {canWrite&&!data.loaded&&<label className="block border border-line rounded-xl p-3 my-3"><span className="font-medium">Select comprehensive master JSON to seed / resume</span><p className="text-xs text-soft">MEMS_Universal_Maintenance_Program_v2.json. Do not select the ZIP. The original file is validated in 30 resumable batches.</p><input type="file" accept=".json,application/json" disabled={busy} className="block w-full mt-2 text-sm" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void upload(f);}}/></label>}
 <div className="grid gap-2 sm:grid-cols-2">{data.subcategories.map(s=>{const ps=data.plan.filter(p=>p.code===s.code),count=ps.reduce((n,p)=>n+p.tasks,0);return <button key={s.code} disabled={busy||!data.loaded} className={btn+' text-left'} onClick={()=>void run('section',{code:s.code})}><span className="text-xs" style={{color:s.color}}>{s.code}</span><p className="font-semibold">{s.name}</p><p className="text-xs text-soft">{count} tasks · {ps.filter(p=>data.completeBatches.includes(p.id)).length}/{ps.length} batches</p></button>;})}</div></>}
 </Card>
 {section&&<Card><div className="flex justify-between"><h3 className="font-semibold">{section.code} · Activities</h3><button className={btn} onClick={()=>{setSection(null);setDetail(null);}}>Close</button></div><input className="w-full border border-line rounded p-2 my-2 bg-transparent" placeholder="Search activity or task" value={search} onChange={e=>setSearch(e.target.value)}/><div className="flex gap-2 flex-wrap">{['','CHECK','DO','CHECK_AND_DO'].map(n=><button key={n} className={btn+(nature===n?' border-brand':'')} onClick={()=>setNature(n)}>{n||'All'}</button>)}</div>
 {section.activities.filter((a:Row)=>(!nature||a.nature===nature)&&(a.name+' '+a.activityType+' '+a.tasks.map((t:Row)=>t.name).join(' ')).toLowerCase().includes(search.toLowerCase())).map((a:Row)=><details key={a.id} className="border-b border-line py-2"><summary>{a.name} · {a.nature}</summary>{a.tasks.map((t:Row)=><button key={t.id} className={btn+' w-full text-left my-1'} disabled={busy} onClick={()=>{setActivity(a.id);void run('task',{activityId:a.id,taskId:t.id});}}>{t.name}<p className="text-xs text-soft">{t.duration} min · {t.steps} steps</p></button>)}</details>)}
 </Card>}
 {detail&&<Card><div className="flex justify-between"><h3 className="font-semibold">{detail.task.name}</h3><button className={btn} onClick={()=>setDetail(null)}>Close</button></div><p className="text-sm text-soft">Draft revision {detail.revision} · {detail.task.nature} · {detail.task.executionRequirements.duration.standardDurationMinutes} min</p><p className="text-sm my-2">{detail.task.objective}</p>
 <h4 className="font-semibold">Main hazards and mitigations</h4>{detail.task.safety.hazards.map((h:Row)=><details key={h.hazardCode} className="border-b border-line py-2"><summary>{h.hazardName} · {h.hazardCode}</summary>{h.mitigations.map((m:Row)=><p key={m.mitigationCode} className="text-sm py-1">{m.criticalControl?'Critical · ':''}{m.activitySpecificInstruction}<span className="block text-xs text-soft">{m.mitigationCode}</span></p>)}</details>)}
 <h4 className="font-semibold mt-3">Execution steps</h4>{detail.task.executionSteps.map((s:Row)=><details key={s.stepId} className="border-b border-line py-2"><summary>{s.sequence}. {s.title} · {s.estimatedMinutes} min{s.unforgivable?' · Mandatory gate':''}</summary><p className="text-sm">{s.instruction}</p><p className="text-xs text-soft">{s.safetyBrief}</p><p className="text-sm">Expected: {s.expectedResult}</p></details>)}
 <h4 className="font-semibold mt-3">Expected end state</h4><p className="text-sm">{detail.task.expectedEndState}</p><details><summary>Full task metadata</summary><pre className="text-xs whitespace-pre-wrap break-words">{JSON.stringify(detail.task,null,2)}</pre></details>
 <div className="flex flex-wrap gap-2"><button className={btn} onClick={()=>downloadBlob(new Blob([JSON.stringify(detail.task,null,2)],{type:'application/json'}),detail.task.id+'.json')}>Download task JSON</button>{canWrite&&<button className={btn} onClick={()=>setEdit(!edit)}>{edit?'Cancel':'Revise task draft'}</button>}</div>{edit&&canWrite&&<><textarea className="w-full rounded border border-line bg-transparent p-2 font-mono text-xs my-2" rows={14} value={json} onChange={e=>setJson(e.target.value)}/><button className={btn} disabled={busy} onClick={()=>void run('save-task-draft',{activityId:activity,taskId:detail.task.id,expectedRevision:detail.revision,json})}>Validate and save draft</button></>}
 </Card>}
 </div>;
}
