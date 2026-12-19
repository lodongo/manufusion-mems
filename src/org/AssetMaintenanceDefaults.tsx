import { useState } from 'react';
import { ChevronRight, ShieldAlert, Wrench } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert } from '../components/ui';
import { Button, Card, Spinner, useLoad } from '../admin/kit';
import { durationText } from '../shared/maintenanceDuration';
type Row=Record<string,unknown>;
type Defaults={reviewStatus?:{state:string;approvedBy:string;approvedAt:string}|null;scopeBasis?:{basisName:string;managedBy:string;reason:string}|null;selectedMappingCode?:string;available:boolean;version:string;pinned:boolean;assemblies:Row[];coverage:Row|null;assembly?:Row;classification?:Row[];activities?:Row[];risks?:Row[];hazards?:Row[]};
const rows=(v:unknown):Row[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)) as Row[]:[];
const codes=(v:unknown):string[]=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):[];
const text=(v:unknown)=>v===null||v===undefined?'Not specified':String(v);
const code=(r:Row)=>text(r.code);
const title=(r:Row)=>text(r.name??r.label??r.code??r.profileCode);
const families=(v:unknown)=>codes(v).map(f=>f.charAt(0).toUpperCase()+f.slice(1)).join(', ')||'Not determined';
const draftOf=(r:Row|undefined):Row=>{const tree=r?.decisionTree;const d=tree&&typeof tree==='object'?(tree as Row).draftReview:null;return d&&typeof d==='object'?d as Row:{};};
const energyNote=(r:Row|undefined)=>{const e=r?.energyAlignment;return e&&typeof e==='object'?text((e as Row).basis):'Not determined';};
const label=(s:string)=>s.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
function Fields({value}:{value:unknown}){
 if(value===null||value===undefined)return <span className='text-soft'>Not specified</span>;
 if(Array.isArray(value))return value.length?<div className='space-y-2'>{value.map((v,i)=><div key={i} className='border-l border-line pl-2'><Fields value={v}/></div>)}</div>:<span className='text-soft'>None recorded</span>;
 if(typeof value==='object')return <dl className='space-y-2'>{Object.entries(value as Row).map(([k,v])=><div key={k} className='border-b border-line pb-2'><dt className='text-xs text-soft'>{label(k)}</dt><dd className='mt-1'><Fields value={v}/></dd></div>)}</dl>;
 return <span className='break-words whitespace-pre-wrap'>{text(value)}</span>;
}
function Tile({name,detail,onClick}:{name:string;detail?:string;onClick:()=>void}){return <button type='button' onClick={onClick} className='flex w-full items-center gap-2 rounded-xl border border-line p-3 text-left'><span className='min-w-0 flex-1'><span className='block text-sm font-semibold break-words'>{name}</span>{detail&&<span className='block text-xs text-soft break-words'>{detail}</span>}</span><ChevronRight className='h-4 w-4 shrink-0'/></button>}
const verdictOf=(t:Record<string,any>)=>{const v=t.decision&&typeof t.decision==='object'?(t.decision as Record<string,any>).verdict:null;return v?[v.code,v.label].filter(Boolean).join(' · '):'';};
export default function AssetMaintenanceDefaults({tag,classCode,assemblyId,assetScope=false}:{tag?:string;classCode?:string;assemblyId?:string;assetScope?:boolean}){
 const [selectedMapping,setMapping]=useState('');
 const [category,setCategory]=useState('');
 const [subcategory,setSubcategory]=useState('');
 const [activity,setActivity]=useState('');
 const [task,setTask]=useState('');
 const [risk,setRisk]=useState('');
 const source=useLoad(()=>assemblyId?callBackend<Defaults>(assetScope?'/api/org/structure/asset-assembly-defaults':'/api/org/structure/assembly-defaults',{assemblyId}):callBackend<Defaults>('/api/org/assets/defaults',{tag,classCode,mappingCode:selectedMapping}),[tag,classCode,assemblyId,assetScope,assemblyId?'':selectedMapping]);
 const reset=(m='',c='',s='',a='',t='',r='')=>{setMapping(m);setCategory(c);setSubcategory(s);setActivity(a);setTask(t);setRisk(r);};
 if(source.loading)return <Card><Spinner/></Card>;
 if(source.error||!source.data)return <Card className='space-y-2'><Alert tone='error'>{source.error||'Defaults unavailable.'}</Alert><Button type='button' variant='secondary' onClick={()=>source.reload()}>Retry</Button></Card>;
 const d=source.data;
 if(!d.available)return <Card><Alert tone='warn'>Maintenance reference is unavailable for this record. The existing asset registration workflow remains available.</Alert></Card>;
 if(!assemblyId&&!d.assemblies.length&&d.scopeBasis)return <Card className='space-y-2'><div className='flex items-center gap-2'><Wrench className='h-5 w-5 text-brand'/><h3 className='font-semibold'>Maintenance reference</h3></div><p className='text-sm font-semibold'>{d.scopeBasis.basisName}</p><p className='text-sm text-soft'>{d.scopeBasis.reason}</p><p className='text-xs text-soft'>Managed by {d.scopeBasis.managedBy}.</p></Card>;
 const mapping=assemblyId?(d.selectedMappingCode||''):selectedMapping;
 const map=d.assemblies.find(r=>code(r)===mapping);
 const cat=d.classification?.find(r=>code(r)===category);
 const sub=rows(cat?.subcategories).find(r=>code(r)===subcategory);
 const act=d.activities?.find(r=>code(r)===activity);
 const t=rows(act?.tasks).find(r=>code(r)===task);
 const r=d.risks?.find(r=>code(r)===risk);
 const hazard=d.hazards?.find(h=>h.profileCode===r?.hazardProfileRef);
 const crumbs=[...(!assemblyId?[{name:'Assemblies',click:()=>reset()}]:[]),...(map?[{name:title(map),click:()=>reset(mapping)}]:[]),...(cat?[{name:title(cat),click:()=>reset(mapping,category)}]:[]),...(sub?[{name:title(sub),click:()=>reset(mapping,category,subcategory)}]:[]),...(act?[{name:title(act),click:()=>reset(mapping,category,subcategory,activity)}]:[]),...(t?[{name:title(t),click:()=>reset(mapping,category,subcategory,activity,task)}]:[])];
 const detail=(value:Row,omit:string[]=[])=>Object.fromEntries(Object.entries(value).filter(([k])=>!omit.includes(k)));
 return <Card className='space-y-3'>
 <div className='flex items-center gap-2'><Wrench className='h-5 w-5 text-brand'/><h3 className='font-semibold'>Maintenance reference</h3></div>
 <p className='text-xs text-soft'>{d.version} · {d.assemblies.length} {d.assemblies.length===1?'assembly':'assemblies'}</p>
 {d.reviewStatus&&<p className='text-xs text-soft'>{d.reviewStatus.state==='approved'?'Standard type accepted by '+d.reviewStatus.approvedBy+'. Sites still adopt activities under their own review.':'Standard type: not yet accepted by engineering; confirm before relying on it.'}</p>}
 <Alert tone='warn'>Reference only: verify installed configuration, quantities, OEM method and site risk controls. Asset approval does not authorize these activities for execution.</Alert>
 <nav aria-label='Maintenance defaults breadcrumb' className='flex flex-wrap items-center gap-1 text-xs'>{crumbs.map((c,i)=><span key={i} className='flex gap-1 items-center'>{i>0&&<ChevronRight className='h-3 w-3'/>}<button type='button' onClick={c.click} className='rounded border border-line px-2 py-1 text-left'>{c.name}</button></span>)}</nav>
 {!mapping?<><h4 className='font-semibold text-sm'>Default assemblies</h4>{!d.assemblies.length&&<p className='text-sm text-soft'>No mapped default assemblies for this class. {text(d.coverage?.scope)}</p>}{d.assemblies.map(a=><Tile key={code(a)} name={title(a)} detail={code(a)+' · installed applicability not verified'} onClick={()=>reset(code(a))}/>)}</>:
 !category?<><h4 className='font-semibold text-sm'>Maintenance categories</h4>{d.assembly&&<details className='text-sm'><summary>Assembly technical details</summary><Fields value={detail(d.assembly,['maintenanceCategoryRefs','maintenanceActivityCodes','failureModes','depth'])}/></details>}{rows(d.assembly?.failureModes).length>0&&<details className='text-sm'><summary>Failure modes ({rows(d.assembly?.failureModes).length})</summary><ul className='space-y-2 pt-2'>{rows(d.assembly?.failureModes).map(f=><li key={code(f)} className='rounded-lg border border-line p-2'><p className='font-semibold'>{text(f.failureMode)}</p><p className='text-xs text-soft'>{text(f.mechanism)}</p><p className='text-xs text-soft'>{[text(f.failureMasterLabel),'RPN '+text(f.rpn),text(f.criticality)].filter(Boolean).join(' · ')}</p></li>)}</ul></details>}{(d.classification||[]).filter(c=>d.activities?.some(a=>a.maintenanceCategoryCode===c.code)).map(c=><Tile key={code(c)} name={title(c)} detail={code(c)} onClick={()=>reset(mapping,code(c))}/>)}</>:
 !subcategory?<><h4 className='font-semibold text-sm'>Maintenance subcategories</h4>{rows(cat?.subcategories).filter(s=>d.activities?.some(a=>a.maintenanceSubcategoryCode===s.code)).map(s=><Tile key={code(s)} name={title(s)} detail={code(s)} onClick={()=>reset(mapping,category,code(s))}/>)}</>:
 !activity?<><h4 className='font-semibold text-sm'>Activities</h4>{(d.activities||[]).filter(a=>a.maintenanceCategoryCode===category&&a.maintenanceSubcategoryCode===subcategory).map(a=><Tile key={code(a)} name={title(a)} detail={text(a.nature)+' · '+durationText(a.durationDetermination,a.estimatedDurationMinutes)+' · '+rows(a.tasks).length+' tasks · Energy: '+families(a.energyFamilies)} onClick={()=>reset(mapping,category,subcategory,code(a))}/>)}</>:
 !task&&act?<><h4 className='font-semibold text-sm'>Activity &amp; ordered tasks</h4><p className='text-sm'>{text(act.description)}</p><p className='text-sm'><strong>Expected end state:</strong> {text(act.expectedEndState)}</p><p className='text-sm'><strong>Estimated duration:</strong> {durationText(act.durationDetermination,act.estimatedDurationMinutes)}</p><p className='text-sm'><strong>Hazardous energy:</strong> {families(act.energyFamilies)}</p>{codes(act.metadataIssues).length>0&&<Alert tone='warn'>{codes(act.metadataIssues).join('; ')}</Alert>}<details className='text-sm'><summary>Activity details</summary><Fields value={detail(act,['tasks'])}/></details>{rows(act.tasks).sort((a,b)=>Number(a.sequence)-Number(b.sequence)).map(t=><Tile key={code(t)} name={text(t.sequence)+'. '+title(t)} detail={durationText(t.durationDetermination,t.estimatedDurationMinutes)+' · '+(text(draftOf(t).proposedClassCode||'Review'))} onClick={()=>reset(mapping,category,subcategory,activity,code(t))}/>)}</>:
 !risk&&t?<><h4 className='font-semibold text-sm'>Task &amp; safety scenarios</h4><p className='text-sm'>{text(t.scope)}</p><p className='text-sm'><strong>Completion evidence:</strong> {text(t.completionEvidence)}</p><p className='text-sm'><strong>Duration:</strong> {durationText(t.durationDetermination,t.estimatedDurationMinutes)}</p><p className='text-sm'><strong>SAF class:</strong> {text(verdictOf(t)||draftOf(t).proposedClassCode||'Review required')} · {energyNote(t)}</p>{rows(t.steps).length>0&&<details className='text-sm' open><summary className='font-semibold'>Steps ({rows(t.steps).length})</summary><ol className='space-y-1 pt-2'>{rows(t.steps).map((x,i)=><li key={i} className='rounded-lg border border-line p-2'><span className='font-semibold'>{i+1}.</span> {text(x.instruction)}{x.holdPoint?' (hold point)':''}<span className='block text-xs text-soft'>{[text(x.phase),x.minutes?text(x.minutes)+' min':'',text(x.expectedResult)].filter(Boolean).join(' · ')}</span></li>)}</ol></details>}<details className='text-sm'><summary>Task details</summary><Fields value={detail(t,['riskProfileRefs','steps','risks','instructions','decisionTree','decision'])}/></details>{(d.risks||[]).filter(r=>codes(t.riskProfileRefs).includes(code(r))).map(r=><Tile key={code(r)} name={title(d.hazards?.find(h=>h.profileCode===r.hazardProfileRef)||r)} detail={text(r.exposureScenario)} onClick={()=>reset(mapping,category,subcategory,activity,task,code(r))}/>)}</>:
 r?<div className='space-y-3 text-sm'><h4 className='font-semibold flex items-center gap-2'><ShieldAlert className='h-4 w-4'/>{title(hazard||r)}</h4><p>{text(r.exposureScenario)}</p>{[['Initial risk',r.initialRisk],['Residual risk if controls verified',r.residualRiskIfControlsVerified],['Residual risk if controls not verified',r.effectiveResidualRiskIfNotVerified]].map(([name,v],i)=><div key={i} className='rounded-lg border border-line p-2'><p className='font-semibold'>{text(name)}</p><Fields value={v}/></div>)}<h5 className='font-semibold'>Potential injuries</h5><Fields value={rows(hazard?.injuries).filter(i=>codes(r.injuryCodes).includes(text(i.injuryCode)))}/><h5 className='font-semibold'>Mitigation measures</h5><Fields value={rows(hazard?.mitigations).filter(i=>codes(r.mitigationCodes).includes(text(i.mitigationCode)))}/><details><summary>Complete risk record</summary><Fields value={r}/></details></div>:<Alert tone='warn'>The selected record could not be resolved. Return to the previous level.</Alert>}
 </Card>;
}
