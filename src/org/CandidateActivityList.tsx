import {useState} from 'react';
import {Alert} from '../components/ui';
import {Button,Card,Spinner,useLoad} from '../admin/kit';
import RichTable,{type Column} from '../components/RichTable';
type Row=Record<string,unknown>;
const DURATION_BASIS:Record<string,string>={source:'Catalogue',task_sum:'Sum of tasks',apportioned:'Split across tasks',standard_estimate:'Standard estimate — confirm'};
export type CandidateActivity={id:string;assemblyId:string;assemblyName:string;activityCode:string;name:string;category:string;subcategory:string;nature:string;duration:number;durationUnitCode?:string;durationQuantity?:number;durationText?:string;durationBasis?:string;energyFamilies?:string[];determinationComplete?:boolean;metadataIssues?:string[];taskCount:number;riskCount:number;executionAuthorized:false};
export type CandidateDetail={activity:Row;risks:Row[];hazards:Row[];version:string;executionAuthorized:false};
const rows=(v:unknown):Row[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)) as Row[]:[];
const codes=(v:unknown):string[]=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):[];
const str=(v:unknown)=>v==null?'':String(v);
const obj=(v:unknown):Row=>v&&typeof v==='object'&&!Array.isArray(v)?v as Row:{};
const title=(r:Row)=>str(r.name||r.label||r.title||r.code||r.profileCode);
const label=(k:string)=>k.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/_/g,' ');
function Fields({value}:{value:unknown}){
 if(value==null)return <span className='text-soft'>Not specified</span>;
 if(Array.isArray(value))return value.length?<div className='space-y-1'>{value.map((v,i)=><div key={i}><Fields value={v}/></div>)}</div>:<span className='text-soft'>None recorded</span>;
 if(typeof value==='object')return <dl className='space-y-1'>{Object.entries(value as Row).map(([k,v])=><div key={k}><dt className='text-xs font-medium text-soft'>{label(k)}</dt><dd><Fields value={v}/></dd></div>)}</dl>;
 return <span className='break-words whitespace-pre-wrap'>{String(value)}</span>;
}
type RiskRow={key:string;task:Row;risk:Row;hazard:Row;injuries:Row[];controls:Row[]};
function CandidateAssessment({entry,load,onBack}:{entry:CandidateActivity;load:(a:CandidateActivity)=>Promise<CandidateDetail>;onBack:()=>void}){
 const state=useLoad(()=>load(entry),[entry.id]);
 const [selected,setSelected]=useState<RiskRow|null>(null);
 const d=state.data;
 const tasks=rows(d?.activity.tasks).sort((a,b)=>Number(a.sequence)-Number(b.sequence));
 const riskRows:RiskRow[]=tasks.flatMap((task,ti)=>codes(task.riskProfileRefs).flatMap((id,ri)=>{
  const risk=d?.risks.find(r=>r.code===id);
  if(!risk)return [];
  const hazard=d?.hazards.find(h=>h.profileCode===risk.hazardProfileRef)||{};
  return [{key:ti+'|'+ri,task,risk,hazard,injuries:rows(hazard.candidateInjuries).filter(i=>codes(risk.injuryCodes).includes(str(i.injuryCode))),controls:rows(hazard.candidateMitigations).filter(c=>codes(risk.mitigationCodes).includes(str(c.mitigationCode)))}];
 }));
 const score=(r:RiskRow,key:string)=>{const n=obj(r.risk[key]).score;return typeof n==='number'?n:null;};
 const columns:Column<RiskRow>[]=[
  {key:'task',label:'Task',value:r=>str(r.task.sequence)+'. '+title(r.task)},
  {key:'hazard',label:'Hazard',value:r=>title(r.hazard)||str(r.risk.hazardProfileRef)},
  {key:'injury',label:'Injuries / impacts',value:r=>r.injuries.map(title).join('; ')||codes(r.risk.injuryCodes).join('; ')},
  {key:'before',label:'Initial risk',type:'number',value:r=>score(r,'initialRisk')},
  {key:'controls',label:'Mitigations',value:r=>r.controls.map(title).join('; ')||codes(r.risk.mitigationCodes).join('; ')},
  {key:'after',label:'Residual if verified',type:'number',value:r=>score(r,'residualRiskIfControlsVerified')},
  {key:'unverified',label:'Residual if unverified',type:'number',value:r=>score(r,'effectiveResidualRiskIfNotVerified')}
 ];
 return <div className='space-y-3'>
 <Button variant='secondary' onClick={onBack}>Back to activities</Button>
 <Card className='space-y-2'><h3 className='font-semibold'>{entry.name}</h3><p className='text-xs text-soft'>{entry.assemblyName} · {entry.category} / {entry.subcategory} · {entry.durationText||entry.duration+' min'}</p><Alert tone='warn'>Inherited candidate risk assessment. Scores use the source catalogue assumptions; site risk matrix, actual hazards and implemented controls must be verified. Not approved for execution.</Alert></Card>
 {state.loading?<Spinner/>:state.error||!d?<><Alert tone='error'>{state.error||'Activity unavailable.'}</Alert><Button variant='secondary' onClick={state.reload}>Retry</Button></>:<>
 <Card className='space-y-2'><h4 className='font-semibold'>Activity and ordered tasks</h4><p className='text-sm'>{str(d.activity.description)}</p><p className='text-sm'><strong>Expected end state:</strong> {str(d.activity.expectedEndState)||'Not specified'}</p>{tasks.map((t,i)=><details key={str(t.code)||i} className='rounded-lg border border-line p-2 text-sm'><summary>{str(t.sequence)}. {title(t)} · {str(t.estimatedDurationMinutes)} min</summary><Fields value={t}/></details>)}</Card>
 <RichTable id='v3.activity.candidate.risk' title='Activity-based risk assessment — candidate' columns={columns} rows={riskRows} rowKey={r=>r.key} onRowClick={setSelected} empty='No risk scenarios linked to the activity tasks.' fileName='candidate-activity-risk' mobileRecordFields={['task','hazard','before','after']}/>
 {selected&&<Card className='space-y-2 text-sm'><Button variant='secondary' onClick={()=>setSelected(null)}>Close risk details</Button><h4 className='font-semibold'>{title(selected.hazard)||str(selected.risk.hazardProfileRef)}</h4><p>{str(selected.risk.exposureScenario)}</p><h5 className='font-semibold'>Potential injuries</h5><Fields value={selected.injuries}/><h5 className='font-semibold'>Mitigations</h5><Fields value={selected.controls}/>{[['Before mitigation',selected.risk.initialRisk],['After verified mitigation',selected.risk.residualRiskIfControlsVerified],['If controls not verified',selected.risk.effectiveResidualRiskIfNotVerified]].map(([name,v],i)=><div className='border border-line rounded-lg p-2' key={i}><p className='font-semibold'>{str(name)}</p><Fields value={v}/></div>)}<details><summary>Full source risk record</summary><Fields value={selected.risk}/></details></Card>}
 </>}
 </div>;
}
export default function CandidateActivityList({items,load,riskMode=false}:{items:CandidateActivity[];load:(a:CandidateActivity)=>Promise<CandidateDetail>;riskMode?:boolean}){
 const [entry,setEntry]=useState<CandidateActivity|null>(null);
 const columns:Column<CandidateActivity>[]=[
 {key:'name',label:'Activity',value:r=>r.name},
 {key:'assembly',label:'Assembly',value:r=>r.assemblyName},
 {key:'category',label:'Category',value:r=>r.category},
 {key:'subcategory',label:'Subcategory',value:r=>r.subcategory},
 {key:'nature',label:'Check / Do',value:r=>r.nature},
 {key:'durationText',label:'Duration',value:r=>r.durationText||r.duration+' min'},
 {key:'duration',label:'Duration (min)',type:'number',value:r=>r.duration},
 {key:'durationBasis',label:'Duration basis',value:r=>DURATION_BASIS[r.durationBasis||'']||'Not determined'},
 {key:'energy',label:'Hazardous energy',value:r=>(r.energyFamilies||[]).map(f=>f[0].toUpperCase()+f.slice(1)).join(', ')||'Not determined'},
 {key:'determination',label:'Metadata',value:r=>r.determinationComplete?'Complete':'Review: '+((r.metadataIssues||[]).length||1)+' gap(s)'},
 {key:'tasks',label:'Tasks',type:'number',value:r=>r.taskCount},
 {key:'risks',label:'Risk scenarios',type:'number',value:r=>r.riskCount},
 {key:'status',label:'Status',value:()=> 'Candidate — review required'}
 ];
 if(entry)return <CandidateAssessment key={entry.id} entry={entry} load={load} onBack={()=>setEntry(null)}/>;
 return <div className='space-y-2'><p className='text-xs text-soft'>{items.length} inherited activities · candidate definitions, not site-approved.</p><RichTable id={riskMode?'v3.saf.activity.defaults':'v3.mnt.activity.defaults'} title={riskMode?'Activity-based risk assessment':'Preloaded activities'} columns={columns} rows={items} rowKey={r=>r.id} onRowClick={setEntry} mobileRecordFields={['name','assembly','category','durationText','energy','determination']} empty='No inherited catalogue activities for this equipment or assembly.' fileName='inherited-candidate-activities' /></div>;
}
