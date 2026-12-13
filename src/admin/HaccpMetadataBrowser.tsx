import {useState} from 'react';
import {callBackend} from '../lib/backend';
import {downloadBlob} from '../lib/xlsx';
import {Card,Spinner,useLoad} from './kit';
type Row=Record<string,any>;
type Status={loaded:boolean;version:string;sha256:string;status:string;loadedAt?:string;statistics?:Row;classificationSummaries?:Row[]};
const api='/api/admin/quality/haccp';
export default function HaccpMetadataBrowser({canWrite}:{canWrite:boolean}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<Status>(api+'/status',{}),[]);
 const [busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[selected,setSelected]=useState<Row|null>(null),[detail,setDetail]=useState<Row|null>(null),[sources,setSources]=useState<Row[]>([]),[search,setSearch]=useState(''),[risk,setRisk]=useState('');
 async function run(action:string,id?:string){
  setBusy(true);setIssue('');
  try{
   if(action==='publish'){await callBackend(api+'/publish',{});reload();}
   else if(action==='classification'){setDetail(null);setSelected(await callBackend<Row>(api+'/classification',{id}));}
   else if(action==='criterion'){setDetail(await callBackend<Row>(api+'/criterion',{id}));}
   else if(action==='sources'){const r=await callBackend<{sources:Row[]}>(api+'/sources',{});setSources(r.sources);}
   else if(action==='export'){const r=await callBackend<{json:string}>(api+'/export',{});downloadBlob(new Blob([r.json],{type:'application/json'}),'HACCP_Food_Safety_Maturity_Master_v1.json');}
  }catch(e){setIssue(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 const btn='rounded border border-slate-500 px-3 py-2 text-sm';
 return <div className="space-y-3"><Card>
 <h2 className="font-semibold">HACCP &amp; food safety maturity master</h2><p className="text-sm text-slate-400">Controlled global Quality metadata. Draft for site and source validation; not a certification checklist.</p>
 {loading&&<Spinner/>}{error&&<p className="text-red-400">{String(error)}</p>}{issue&&<p role="alert" className="text-red-400">{issue}</p>}
 {data&&<><p className="my-2 text-sm">{data.loaded?'Loaded and verified in database':'Not yet loaded in database'}</p>
 {data.loaded?<><p className="text-sm">Version {data.version} · {data.statistics?.total_criterion_count} criteria · {data.statistics?.source_count} sources · {data.statistics?.process_pack_count} process packs</p><p className="break-all text-xs text-slate-400">SHA-256: {data.sha256}</p><div className="flex flex-wrap gap-2 my-3"><button className={btn} disabled={busy} onClick={()=>void run('sources')}>Reference register</button><button className={btn} disabled={busy} onClick={()=>void run('export')}>Download JSON</button></div><div className="grid gap-2 sm:grid-cols-2">{data.classificationSummaries?.map(c=><button key={c.code} className={btn+' text-left'} disabled={busy} onClick={()=>void run('classification',c.code)}><strong>{c.code} · {c.label}</strong><p className="text-xs text-slate-400">{c.criterionCount} criteria · {c.weight}%</p></button>)}</div></>:canWrite&&<button className={btn} disabled={busy} onClick={()=>void run('publish')}>{busy?'Import in progress…':'Load into database'}</button>}</>}
 </Card>
 {selected&&<Card><h3 className="font-semibold">{selected.classification.title}</h3><div className="flex flex-wrap gap-2 my-2"><input className="rounded border border-slate-500 bg-transparent p-2 text-sm" placeholder="Search assessment criteria" value={search} onChange={e=>setSearch(e.target.value)}/><select className="rounded border border-slate-500 bg-slate-800 p-2 text-sm" value={risk} onChange={e=>setRisk(e.target.value)}><option value="">All criticalities</option>{['critical','high','medium','low','improvement'].map(x=><option key={x}>{x}</option>)}</select></div>
 {selected.items.map((item:Row)=>{const criteria=selected.criteria.filter((c:Row)=>c.item_id===item.item_id&&(!risk||c.default_criticality===risk)&&(!search||(c.title+' '+c.assessment_question+' '+c.criterion_id).toLowerCase().includes(search.toLowerCase())));return criteria.length>0&&<details key={item.item_id} className="border-b border-slate-600 py-2"><summary className="cursor-pointer">{item.item_id} · {item.title} ({criteria.length})</summary>{criteria.map((c:Row)=><button key={c.criterion_id} className="block w-full text-left rounded border border-slate-600 my-2 p-2 text-sm" disabled={busy} onClick={()=>void run('criterion',c.criterion_id)}><strong>{c.criterion_id} · {c.title}</strong><span className={'ml-2 text-xs '+(c.default_criticality==='critical'?'text-red-400':c.default_criticality==='high'?'text-orange-400':'text-slate-400')}>{c.default_criticality}</span><p>{c.assessment_question}</p></button>)}</details>})}</Card>}
 {detail&&<Card><div className="flex justify-between gap-2"><h3 className="font-semibold">{detail.criterion_id} · {detail.title}</h3><button className={btn} onClick={()=>setDetail(null)}>Close</button></div><p className="my-2">{detail.assessment_question}</p><p className="text-sm">{detail.control_expectation}</p><p className="text-sm text-slate-400">{detail.default_criticality} · weight {detail.criticality_weight} · {detail.requirement_type}</p><h4 className="font-semibold mt-3">Scoring definitions</h4>{detail.scoring_rubric.map((r:Row)=><div key={r.score} className="border-b border-slate-600 py-2 text-sm"><strong>{r.score} · {r.label}</strong><p>{r.definition}</p></div>)}<h4 className="font-semibold mt-3">Evidence, applicability and sources</h4><pre className="whitespace-pre-wrap break-words text-xs">{JSON.stringify({objective_evidence:detail.objective_evidence,applicability:detail.applicability,assessment_methods:detail.assessment_methods,sampling_guidance:detail.sampling_guidance,reference_mappings:detail.reference_mappings,critical_failure_response:detail.critical_failure_response},null,2)}</pre></Card>}
 {sources.length>0&&<Card><h3 className="font-semibold">Reference register</h3>{sources.map(s=><details className="py-2 border-b border-slate-600" key={s.source_id}><summary>{s.source_id} · {s.title}</summary><p className="text-sm">{s.edition} · {s.full_clause_reconciliation_status}</p><p className="text-xs">{s.scope_and_applicability}</p><a className="text-blue-400 break-all text-xs" href={s.url} target="_blank" rel="noreferrer">{s.url}</a></details>)}</Card>}
 </div>;
}
