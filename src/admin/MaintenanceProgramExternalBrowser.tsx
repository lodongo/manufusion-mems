import {useState} from 'react';
import {callBackend} from '../lib/backend';
import {Card,Spinner,useLoad} from './kit';
import {downloadBlob} from '../lib/xlsx';
type Row=Record<string,any>;
const api='/api/admin/mnt/program-v2/external';
const button='rounded-xl border border-line px-3 py-2 text-sm font-medium';
const digest=async(b:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
export default function MaintenanceProgramExternalBrowser({canWrite}:{canWrite:boolean}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<Row>(api+'/status'),[]);
 const [busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[progress,setProgress]=useState(''),[code,setCode]=useState(''),[items,setItems]=useState<Row[]>([]),[query,setQuery]=useState(''),[detail,setDetail]=useState<Row|null>(null);
 async function upload(file:File){
  setBusy(true);setIssue('');setProgress('Reading and validating file checksum…');
  try{
   if(file.size>75*1024*1024)throw Error('Choose the approved consolidated JSON, not the ZIP package.');
   const bytes=await file.arrayBuffer(),sourceSha256=await digest(bytes);
   if(sourceSha256!==data?.sourceSha256)throw Error('This is not the approved consolidated JSON. Select MEMS_Universal_Maintenance_Program_v2.json.');
   const source=JSON.parse(new TextDecoder().decode(bytes)),header={...source,maintenanceTypes:source.maintenanceTypes.map((g:Row)=>({...g,subcategories:g.subcategories.map(({activities,...s}:Row)=>s)}))};
   const state=await callBackend<Row>(api+'/begin',{sourceSha256,header});if(state.status==='DRAFT_REVIEW'){setProgress('This draft is already seeded.');reload();return;}
   const done=new Set(state.receipts);let completed=Number(state.totals.activities);
   for(const g of source.maintenanceTypes)for(const s of g.subcategories){
    for(let i=0;i<s.activities.length;i+=12){const index=i/12,key=s.code+'_'+String(index).padStart(3,'0');if(done.has(key))continue;
     const activities=s.activities.slice(i,i+12);setProgress('Seeding '+s.code+' — '+completed+'/941 activities');
     await callBackend(api+'/batch',{code:s.code,index,activities});completed+=activities.length;
    }
   }
   const result=await callBackend<Row>(api+'/finish');setProgress('Verified '+result.totals.tasks+' detailed tasks in draft review.');reload();
  }catch(e){setIssue(e instanceof Error?e.message:String(e));reload();}finally{setBusy(false);}
 }
 async function open(c:string){setBusy(true);setIssue('');setDetail(null);setCode(c);setItems([]);try{setItems((await callBackend<{items:Row[]}>(api+'/list',{code:c})).items);}catch(e){setIssue(String(e));}finally{setBusy(false);}}
 async function select(id:string){setBusy(true);setIssue('');try{setDetail((await callBackend<Row>(api+'/activity',{id})).activity);}catch(e){setIssue(String(e));}finally{setBusy(false);}}
 return <Card><h2 className="font-semibold text-ink">Comprehensive maintenance program — 1,019-task release</h2><p className="text-sm text-soft">Import the approved consolidated V2 JSON into controlled Maintenance metadata. Development only. All instructions remain draft; no operational cutover or work authorization.</p>
 {loading&&<Spinner/>}{error&&<p role="alert" className="text-red-400">{String(error)}</p>}{issue&&<p role="alert" className="text-red-400">{issue}</p>}{progress&&<p role="status" className="text-sm">{progress}</p>}
 {data&&<><p className="my-2 font-medium">{data.status==='DRAFT_REVIEW'?'Seeded and verified — draft review':data.status==='IMPORTING'?'Import incomplete — resume using same JSON':'Not yet imported'}</p><p className="text-sm text-soft">{data.totals.activities}/941 activities · {data.totals.tasks}/1,019 tasks · {data.totals.steps}/7,258 steps</p>
 {canWrite&&data.status!=='DRAFT_REVIEW'&&<label className={button+' block my-3'}>Upload / resume approved JSON<input type="file" accept=".json,application/json" disabled={busy} className="block w-full mt-2" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void upload(f);}}/></label>}
 {data.status==='DRAFT_REVIEW'&&<><div className="grid grid-cols-2 gap-2 my-3">{data.header.maintenanceTypes.flatMap((g:Row)=>g.subcategories.map((s:Row)=><button className={button+' text-left'} key={s.code} disabled={busy} onClick={()=>void open(s.code)}><span style={{color:g.color}}>{s.code}</span><p>{s.name}</p><p className="text-xs text-soft">{s.statistics.tasks} tasks</p></button>))}</div>
 {code&&<><h3 className="font-semibold">{code} activities</h3><input className="w-full rounded border border-line bg-transparent p-2 my-2" placeholder="Search activities or nature" value={query} onChange={e=>setQuery(e.target.value)}/>{items.filter(a=>(a.name+' '+a.activityType+' '+a.nature).toLowerCase().includes(query.toLowerCase())).map(a=><button key={a.id} className={button+' block w-full text-left my-1'} disabled={busy} onClick={()=>void select(a.id)}>{a.name}<p className="text-xs text-soft">{a.activityType} · {a.nature} · {a.tasks} tasks</p></button>)}</>}
 {detail&&<div className="border border-line rounded-xl p-3 mt-3"><h3 className="font-semibold">{detail.name}</h3><button className={button} onClick={()=>downloadBlob(new Blob([JSON.stringify(detail,null,2)],{type:'application/json'}),detail.id+'.json')}>Export activity JSON</button>{detail.tasks.map((t:Row)=><details key={t.id} className="border-b border-line py-2"><summary>{t.name} · {t.executionRequirements.duration.standardDurationMinutes} min</summary><p className="text-sm">{t.objective}</p><h4 className="font-semibold mt-2">Main hazards and mitigations</h4>{t.safety.hazards.map((h:Row)=><details key={h.hazardCode}><summary>{h.hazardName} · {h.hazardCode}</summary>{h.mitigations.map((m:Row)=><p key={m.mitigationCode} className="text-sm">{m.criticalControl?'Critical — ':''}{m.activitySpecificInstruction}</p>)}</details>)}<h4 className="font-semibold mt-2">Execution steps</h4>{t.executionSteps.map((s:Row)=><details key={s.stepId}><summary>{s.sequence}. {s.title} · {s.estimatedMinutes} min</summary><p className="text-sm">{s.instruction}</p><p className="text-sm text-soft">{s.safetyBrief}</p><p className="text-sm">Expected: {s.expectedResult}</p></details>)}<p className="font-medium mt-2">End state: {t.expectedEndState}</p><details><summary>Full task metadata</summary><pre className="whitespace-pre-wrap break-words text-xs">{JSON.stringify(t,null,2)}</pre></details></details>)}</div>}</>}
 </>}
 </Card>;
}
