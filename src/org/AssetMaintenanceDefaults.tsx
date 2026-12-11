import { useState } from 'react';
import { ChevronRight, ShieldAlert, Wrench, Layers } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert } from '../components/ui';
import { Button, Card, Spinner, useLoad } from '../admin/kit';
type Row=Record<string,unknown>;
type Defaults={selectedMappingCode?:string;available:boolean;version:string;pinned:boolean;assemblies:Row[];coverage:Row|null;assembly?:Row;classification?:Row[];activities?:Row[];risks?:Row[];hazards?:Row[]};
const rows=(v:unknown):Row[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)) as Row[]:[];
const codes=(v:unknown):string[]=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):[];
const text=(v:unknown)=>v===null||v===undefined?'Not specified':String(v);
const code=(r:Row)=>text(r.code);
const title=(r:Row)=>text(r.name??r.label??r.code??r.profileCode);
const label=(s:string)=>s.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
function Fields({value}:{value:unknown}){
 if(value===null||value===undefined)return <span className='text-soft'>Not specified</span>;
 if(Array.isArray(value))return value.length?<div className='space-y-2'>{value.map((v,i)=><div key={i} className='border-l border-line pl-2'><Fields value={v}/></div>)}</div>:<span className='text-soft'>None recorded</span>;
 if(typeof value==='object')return <dl className='space-y-2'>{Object.entries(value as Row).map(([k,v])=><div key={k} className='border-b border-line pb-2'><dt className='text-xs text-soft'>{label(k)}</dt><dd className='mt-1'><Fields value={v}/></dd></div>)}</dl>;
 return <span className='break-words whitespace-pre-wrap'>{text(value)}</span>;
}
function Tile({name,detail,onClick}:{name:string;detail?:string;onClick:()=>void}){return <button type='button' onClick={onClick} className='flex w-full items-center gap-2 rounded-xl border border-line p-3 text-left'><span className='min-w-0 flex-1'><span className='block text-sm font-semibold break-words'>{name}</span>{detail&&<span className='block text-xs text-soft break-words'>{detail}</span>}</span><ChevronRight className='h-4 w-4 shrink-0'/></button>}
export default function AssetMaintenanceDefaults({tag,classCode,assemblyId,assetScope=false,preview=false}:{tag?:string;classCode?:string;assemblyId?:string;assetScope?:boolean;preview?:boolean}){
 const [opened,setOpened]=useState(!preview);
 const [selectedMapping,setMapping]=useState('');
 const [category,setCategory]=useState('');
 const [subcategory,setSubcategory]=useState('');
 const [activity,setActivity]=useState('');
 const [task,setTask]=useState('');
 const [risk,setRisk]=useState('');
 const source=useLoad(()=>opened?assemblyId?callBackend<Defaults>(assetScope?'/api/org/structure/asset-assembly-defaults':'/api/org/structure/assembly-defaults',{assemblyId}):callBackend<Defaults>('/api/org/assets/defaults',{tag,classCode,mappingCode:selectedMapping}):Promise.resolve(null),[opened,tag,classCode,assemblyId,assetScope,assemblyId?'':selectedMapping]);
 const reset=(m='',c='',s='',a='',t='',r='')=>{setMapping(m);setCategory(c);setSubcategory(s);setActivity(a);setTask(t);setRisk(r);};
 if(!opened)return <Card className='space-y-2'><p className='font-semibold text-sm flex items-center gap-2'><Layers className='h-4 w-4 text-brand'/> Default assemblies, activities &amp; risks</p><p className='text-xs text-soft'>The selected class determines inherited candidate maintenance definitions. Actual installed assemblies, quantities and safety controls require verification.</p><Button type='button' variant='secondary' onClick={()=>setOpened(true)}>Preview catalogue defaults</Button></Card>;
 if(source.loading)return <Card><Spinner/></Card>;
 if(source.error||!source.data)return <Card className='space-y-2'><Alert tone='error'>{source.error||'Defaults unavailable.'}</Alert><Button type='button' variant='secondary' onClick={()=>source.reload()}>Retry</Button></Card>;
 const d=source.data;
 if(!d.available)return <Card><Alert tone='warn'>V3 maintenance defaults are unavailable. The existing asset registration workflow remains available.</Alert></Card>;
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
 <div className='flex items-center gap-2'><Wrench className='h-5 w-5 text-brand'/><h3 className='font-semibold'>Inherited maintenance defaults</h3></div>
 <p className='text-xs text-soft'>{d.version} · {d.pinned?'Version-pinned candidate defaults':'Current catalogue reference for an existing asset'} · {d.assemblies.length} candidate assemblies</p>
 <Alert tone='warn'>Reference only: verify installed configuration, quantities, OEM method and site risk controls. Asset approval does not authorize these activities for execution.</Alert>
 <nav aria-label='Maintenance defaults breadcrumb' className='flex flex-wrap items-center gap-1 text-xs'>{crumbs.map((c,i)=><span key={i} className='flex gap-1 items-center'>{i>0&&<ChevronRight className='h-3 w-3'/>}<button type='button' onClick={c.click} className='rounded border border-line px-2 py-1 text-left'>{c.name}</button></span>)}</nav>
 {!mapping?<><h4 className='font-semibold text-sm'>Candidate assemblies</h4>{!d.assemblies.length&&<p className='text-sm text-soft'>No mapped default assemblies for this class. {text(d.coverage?.scope)}</p>}{d.assemblies.map(a=><Tile key={code(a)} name={title(a)} detail={code(a)+' · installed applicability not verified'} onClick={()=>reset(code(a))}/>)}</>:
 !category?<><h4 className='font-semibold text-sm'>Maintenance categories</h4>{d.assembly&&<details className='text-sm'><summary>Assembly technical details</summary><Fields value={detail(d.assembly,['maintenanceCategoryRefs','maintenanceActivityCodes'])}/></details>}{(d.classification||[]).filter(c=>d.activities?.some(a=>a.maintenanceCategoryCode===c.code)).map(c=><Tile key={code(c)} name={title(c)} detail={code(c)} onClick={()=>reset(mapping,code(c))}/>)}</>:
 !subcategory?<><h4 className='font-semibold text-sm'>Maintenance subcategories</h4>{rows(cat?.subcategories).filter(s=>d.activities?.some(a=>a.maintenanceSubcategoryCode===s.code)).map(s=><Tile key={code(s)} name={title(s)} detail={code(s)} onClick={()=>reset(mapping,category,code(s))}/>)}</>:
 !activity?<><h4 className='font-semibold text-sm'>Activities</h4>{(d.activities||[]).filter(a=>a.maintenanceCategoryCode===category&&a.maintenanceSubcategoryCode===subcategory).map(a=><Tile key={code(a)} name={title(a)} detail={text(a.nature)+' · '+text(a.estimatedDurationMinutes)+' min · '+rows(a.tasks).length+' tasks'} onClick={()=>reset(mapping,category,subcategory,code(a))}/>)}</>:
 !task&&act?<><h4 className='font-semibold text-sm'>Activity &amp; ordered tasks</h4><p className='text-sm'>{text(act.description)}</p><p className='text-sm'><strong>Expected end state:</strong> {text(act.expectedEndState)}</p><p className='text-sm'><strong>Estimated duration:</strong> {text(act.estimatedDurationMinutes)} min</p><details className='text-sm'><summary>Activity details</summary><Fields value={detail(act,['tasks'])}/></details>{rows(act.tasks).sort((a,b)=>Number(a.sequence)-Number(b.sequence)).map(t=><Tile key={code(t)} name={text(t.sequence)+'. '+title(t)} detail={text(t.estimatedDurationMinutes)+' min'} onClick={()=>reset(mapping,category,subcategory,activity,code(t))}/>)}</>:
 !risk&&t?<><h4 className='font-semibold text-sm'>Task &amp; safety scenarios</h4><p className='text-sm'>{text(t.scope)}</p><p className='text-sm'><strong>Completion evidence:</strong> {text(t.completionEvidence)}</p><details className='text-sm'><summary>Task details</summary><Fields value={detail(t,['riskProfileRefs'])}/></details>{(d.risks||[]).filter(r=>codes(t.riskProfileRefs).includes(code(r))).map(r=><Tile key={code(r)} name={title(d.hazards?.find(h=>h.profileCode===r.hazardProfileRef)||r)} detail={text(r.exposureScenario)} onClick={()=>reset(mapping,category,subcategory,activity,task,code(r))}/>)}</>:
 r?<div className='space-y-3 text-sm'><h4 className='font-semibold flex items-center gap-2'><ShieldAlert className='h-4 w-4'/>{title(hazard||r)}</h4><p>{text(r.exposureScenario)}</p>{[['Initial risk',r.initialRisk],['Residual risk if controls verified',r.residualRiskIfControlsVerified],['Residual risk if controls not verified',r.effectiveResidualRiskIfNotVerified]].map(([name,v],i)=><div key={i} className='rounded-lg border border-line p-2'><p className='font-semibold'>{text(name)}</p><Fields value={v}/></div>)}<h5 className='font-semibold'>Potential injuries</h5><Fields value={rows(hazard?.candidateInjuries).filter(i=>codes(r.injuryCodes).includes(text(i.injuryCode)))}/><h5 className='font-semibold'>Mitigation measures</h5><Fields value={rows(hazard?.candidateMitigations).filter(i=>codes(r.mitigationCodes).includes(text(i.mitigationCode)))}/><details><summary>Complete risk record</summary><Fields value={r}/></details></div>:<Alert tone='warn'>The selected record could not be resolved. Return to the previous level.</Alert>}
 </Card>;
}
