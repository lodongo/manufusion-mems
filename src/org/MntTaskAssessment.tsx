import {saveReportFile} from '../lib/reportDownload';
import EquipmentLoto from './EquipmentLoto';
import {currentEnergyPlan,taskUsesEnergyPlan,pendingEnergyDecisions,energyDecisionPrompt} from '../../backend/safTaskDecision';
import {assessmentRead} from './assessmentRead';
import {assessmentEquipment,adoptLatestSafetyRevision,assessmentSectionStep} from './mntSafetyRevision';
import EquipmentSafetyDevices from './EquipmentSafetyDevices';
import {assembleTaskRiskReport,type ReportData,type ReportRow} from './taskBasedRiskReport';
import EquipmentTasks,{type EquipmentTaskData,type EquipmentRegistryTask,type AssemblySafetyProposal} from './EquipmentTasks';
import {MntAssetResourceRequirements} from './MntAssetResourceRequirements';
import {MntToolRequirements,ToolRequirementReview,toolRequirementProblems} from './MntToolCatalogue';
import type {ToolRequirement} from '../../backend/maintenanceToolRequirements';
import MntOrderedSteps,{legacySteps,OrderedStepReview} from './MntOrderedSteps';
import type {ResourceRole,ResourceSkill,AssetActivityReference} from '../../backend/maintenanceTaskAssessment';
import {RequirementItems,itemList} from './MntServiceRequirementItems';
import GenericTaskPicker,{taskReference,familyReference,type CatalogueReference} from './MntGenericTaskPicker';
import MntSelect from './MntSelect';
import {ASSESSMENT_EXPECTED_DATE_NOTICE} from './MntExpectedDates';
import {useEffect,useRef,useState} from 'react';
import {commitmentMetrics,commitmentElapsed} from '../../backend/maintenanceCommitment';
import {callBackend} from '../lib/backend';
import { Alert, Field, SearchField, TextArea } from '../components/ui';
import {ChevronRight,ClipboardList,Clock,LogOut,Package,Save,ShieldAlert,Trash2,Users,Wrench} from 'lucide-react';
import {ActionMenu,WarnChip,type MenuAction} from './MntReference';
import {subcategoryName} from '../shared/maintenanceReference';
import {ChoiceChip,ConfirmBox,OpenItems,StepSection} from './materialCreateUi';
import {Button,Card,useLoad} from '../admin/kit';
import {unitLabel,UnitOfMeasureSelect,AddSpare,Attachments,ServiceEditor,SOURCE_LABEL,freeTextProblems,newService,serviceProblems,serviceJustificationLabels,type ServiceHierarchy} from './mntSourcing';
import StepNav from '../components/StepNav';
import { useSafetyBypass } from './MntSafetyBypass';
import { TASK_LIMITS, quarterHours, rangeProblem } from '../shared/taskResourceLimits';

type Spare={estimateUnitPrice?:number|null;estimateCurrency?:string;estimatePurchaseUom?:string;estimateUomMatches?:boolean;id:string;source:'warehouse'|'material'|'catalog'|'description';materialId:string;warehouseId:string;catalogCode:string;description:string;qty:number;uom:string;unitCost:number|null;photoPath?:string;specifications?:string;attributes?:Record<string,string>;function?:string;categoryCode?:string;subcategoryCode?:string;familyCode?:string;requiredDate?:string;attachments?:string[];searchReceiptId?:string;noMatchConfirmed?:boolean;noMatchReason?:string};
type Service={deliverableItems?:string[];certificationItems?:string[];catalogueReference?:CatalogueReference;missingToolRequirements?:ToolRequirement[];scopeSteps?:string[];missingSkillCodes?:string[];justificationReasons?:string[];justification?:string;specialistRequired?:boolean;skillRequirements?:ResourceSkill[];id:string;categoryCode:string;subcategoryCode:string;classCode:string;catalogCode:string;description:string;attributes:Record<string,string>;proposedVendorIds:string[];scope?:string;deliverables?:string;quantity?:number;qualifications?:string;expectedCost?:number|null;acceptanceCriteria?:string;instructions?:string;certifications?:string;personnel?:number;durationHours?:number;executionDate?:string;supplierCategory?:string;attachments?:string[]};
type Risk={registryInherited?:boolean;hazard:string;impact:string;controls:string;before:string;after:string;permit:string;energyCode?:string;beforeRatings?:Record<string,number>;afterRatings?:Record<string,number>;exposedPersonnel?:string;responsiblePerson?:string;precautions?:string};
type RiskMatrix={version:number;formula:'multiply'|'add';factors:Array<{code:string;label:string;max:number;enabled:boolean}>;bands:Array<{label:string;min:number;max:number;color:string}>};
type SafetyOption={code:string;label:string;category:string;subcategory:string;description?:string};
type Options={executionRoles?:{code:string;label:string;groupTitle:string}[];workGroupConfigured?:boolean;currency?:string;maintenanceTypes?:Array<{code:string;label:string}>;serviceHierarchy?:ServiceHierarchy;vendors:Array<{id:string;name:string}>;riskMatrix:RiskMatrix;hazardousEnergy:SafetyOption[];safetyPermits:SafetyOption[];machineStatuses?:SafetyOption[];safetyHazards?:SafetyOption[];safetyImpacts?:SafetyOption[];safetyControls?:SafetyOption[];photos:Record<string,string>;skills:Array<{code:string;label:string;category:string;subcategory:string}>;equipmentId:string;equipmentOptions:Array<{id:string;name:string;code:string}>};
export type TaskAssessment={assetActivityReference?:AssetActivityReference;registryTaskId?:string;registryVersion?:number;registrySafety?:Record<string,unknown>;expectedOutcomes?:string[];catalogueReference?:CatalogueReference;toolboxSufficient?:boolean;toolRequirements?:ToolRequirement[];subtasks?:string[];subtaskRoles?:ResourceRole[][];subtaskDurations?:number[];overheadRoles?:ResourceRole[];assessmentSetup?:{spares:boolean;services:boolean;tools:boolean;equipment?:boolean};internalRoleRequirements?:ResourceRole[];attachments?:string[];id:string;code?:string;description:string;disciplineCode:string;resourceTypeCode:string;persons:number;hours:number;rate:number;tools:string;spares:Spare[];services:Service[];risk:Risk[];templateStatus:'pending_validation'|'existing';maintenanceTypeCode?:string;maintenanceTypeLabel?:string;skillCodes?:string[];title?:string;equipmentId?:string;assemblyId?:string;instructions?:string;skills?:string;priority?:string;dependencies?:string[];isolation?:string;completionCriteria?:string;documentation?:string;safetyEquipment?:string;internalRoles?:string[];externalResource?:{type:string;persons:number;notes:string;hours?:number;skillRequirements?:ResourceSkill[]};machineStatus?:MachineStatus;lotoRequired?:boolean;liveEquipment?:boolean;energySourceCodes?:string[];permitCodes?:string[]};
function TaskCompetencies({codes,skills,onChange}:{codes:string[];skills:Options['skills']|undefined;onChange:(codes:string[])=>void}){
 const [search,setSearch]=useState('');
 const available=skills||[],byCode=new Map(available.map(s=>[s.code,s])),query=search.trim().toLowerCase();
 const matches=query?available.filter(s=>!codes.includes(s.code)&&[s.label,s.code,s.category,s.subcategory].some(v=>v.toLowerCase().includes(query))).slice(0,50):[];
 return <details open={skills?codes.some(c=>!byCode.has(c))||undefined:undefined} className='rounded-xl border border-line p-3 space-y-3'><summary className='cursor-pointer font-semibold'>Required competencies · {codes.length}</summary><p className='text-xs text-soft'>Catalogue competencies are retained. These requirements support role-based allocation in planning, not individual personnel approval.</p>{!skills?<p className='text-sm text-soft'>Current HRM Skills Master not loaded.</p>:<>{codes.map(c=>{const s=byCode.get(c);return <div key={c} className={'flex items-center justify-between gap-2 rounded-lg border p-2 text-sm '+(s?'border-line':'border-amber-500')}><div><b>{s?.label||c}</b><p className='text-xs text-soft'>{s?s.category+' · '+s.subcategory:'Unavailable in current Skills Master — enable in HR or replace with applicable competency.'}</p></div><button type='button' className='min-h-11 text-rose-600' onClick={()=>{if(window.confirm('Remove this competency only if it is not required, or add an appropriate replacement. Continue?'))onChange(codes.filter(x=>x!==c));}}>Remove</button></div>})}{!codes.length&&<p className='text-xs text-soft'>No additional task-specific competencies recorded; execution roles still apply.</p>}<SearchField label='Search active HRM skills' placeholder='Search active HRM skills' value={search} onChange={e=>setSearch(e.target.value)}/>{query&&<MntSelect label='Add required competency' value='' onChange={e=>{if(e.target.value){onChange([...new Set([...codes,e.target.value])]);setSearch('');}}}><option value=''>{matches.length?'Choose matching competency':'No matching active skills'}</option>{matches.map(s=><option key={s.code} value={s.code}>{s.label} · {s.category} / {s.subcategory}</option>)}</MntSelect>}</>}</details>;
}
export type MachineStatus='total_shutdown'|'live'|'full_loto'|'partial_isolation';
export const MACHINE_STATUS:Array<[MachineStatus,string,string]>=[
 ['total_shutdown','Total shutdown','Equipment is stopped. Shutdown alone is not verified hazardous energy isolation.'],
 ['full_loto','Full LOTO','Every hazardous energy source is isolated, locked, tagged and proven at zero.'],
 ['partial_isolation','Partial isolation','Only the listed energy sources are isolated; the rest stays energised.'],
 ['live','Work on live equipment','The equipment stays running or energised during the work.'],
];
export const machineOf=(t:{machineStatus?:MachineStatus;liveEquipment?:boolean;lotoRequired?:boolean}):MachineStatus=>t.machineStatus||(t.liveEquipment?'live':t.lotoRequired?'full_loto':'total_shutdown');
export const machineLabel=(t:{machineStatus?:MachineStatus;liveEquipment?:boolean;lotoRequired?:boolean})=>MACHINE_STATUS.find(x=>x[0]===machineOf(t))?.[1]||'';
const id=()=>Math.random().toString(36).slice(2,10);
const newRisk=():Risk=>({hazard:'',impact:'',controls:'',before:'',after:'',permit:'',beforeRatings:{},afterRatings:{}});
const aggregateRoles=(rows:ResourceRole[])=>{const m=new Map<string,ResourceRole>();for(const r of rows){const p=m.get(r.roleCode),persons=Math.max(p?.persons||0,r.persons);m.set(r.roleCode,{...r,persons,hours:((p?p.persons*p.hours:0)+r.persons*r.hours)/persons});}return [...m.values()];};
const directRoles=(t:TaskAssessment)=>t.subtaskRoles?aggregateRoles(t.subtaskRoles.flat()):t.internalRoleRequirements||[];
const formatHours=(n:number)=>n.toFixed(1);
const seed=():TaskAssessment=>({assessmentSetup:{spares:false,services:false,tools:false,equipment:false},id:'task_'+id(),description:'',subtasks:[],disciplineCode:'',resourceTypeCode:'',persons:1,hours:1,rate:0,tools:'',toolRequirements:[],spares:[],services:[],risk:[newRisk()],templateStatus:'pending_validation',internalRoles:[],internalRoleRequirements:[],externalResource:undefined,machineStatus:'total_shutdown',lotoRequired:false,liveEquipment:false,energySourceCodes:[],permitCodes:[]});
const label='block text-sm text-soft';
const roles=[['operator','Operator'],['technician','Technician'],['specialist','Specialist'],['engineer','Engineer']] as const;
const externals=[['external_specialist','External specialist'],['OEM','OEM'],['OCM','OCM'],['verified_supplier','Verified external supplier'],['other','Other external resource']] as const;
const newSpare=():Spare=>({id:'sp_'+id(),source:'warehouse',materialId:'',warehouseId:'',catalogCode:'',description:'',qty:1,uom:'EA',unitCost:null});
export function WarehouseSparePicker({onSelect}:{onSelect:(item:{materialId:string;warehouseId:string;materialNumber:string;name:string;uom:string;available:number|null;stockVerified:boolean;warehouseName:string})=>void}){
 const {data:warehouseData,error:warehouseError}=useLoad(()=>callBackend<{warehouses:Array<{id:string;name:string}>}>('/api/org/mnt/warehouse-spares/search',{mode:'warehouses'}));
 const [warehouse,setWarehouse]=useState(''),[query,setQuery]=useState(''),[items,setItems]=useState<Array<{materialId:string;warehouseId:string;materialNumber:string;name:string;uom:string;available:number|null;stockVerified:boolean;warehouseName:string}>>([]),[busy,setBusy]=useState(false);
 useEffect(()=>{if(!warehouse||query.trim().length<2){setItems([]);return;}
 let alive=true;const timer=setTimeout(async()=>{setBusy(true);
 try{const result=await callBackend<{items:typeof items}>('/api/org/mnt/warehouse-spares/search',{warehouseId:warehouse,q:query.trim()});if(alive)setItems(result.items);}
 catch{if(alive)setItems([]);}finally{if(alive)setBusy(false);}},300);
 return()=>{alive=false;clearTimeout(timer);};},[warehouse,query]);
 return <div className='space-y-2 rounded-xl border border-line p-3'>
  <p className='text-sm font-semibold text-ink'>1. Choose warehouse, then a material</p>
  <MntSelect label='Warehouse' value={warehouse} onChange={e=>{setWarehouse(e.target.value);setQuery('');setItems([]);}}>
   <option value=''>Select warehouse first</option>{warehouseData?.warehouses?.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
  </MntSelect>
  {warehouseError&&<Alert tone='error'>{warehouseError}</Alert>}
  {warehouse&&<SearchField label='Search the selected warehouse' value={query} placeholder='Material number or name' onChange={e=>setQuery(e.target.value)}/>}
  {busy&&<p className='text-xs text-muted'>Checking available stock…</p>}
  <div className='max-h-52 space-y-1 overflow-y-auto'>{items.map(x=><button key={x.materialId+':'+x.warehouseId} type='button'
   className='w-full rounded-lg border border-line p-3 text-left text-sm text-ink' onClick={()=>{onSelect(x);setQuery('');setItems([]);}}>
   <span className='text-xs text-brand'>{x.materialNumber}</span> · {x.name}
   <span className='block text-xs text-muted'>{x.stockVerified?'Available '+x.available+' '+unitLabel(x.uom):'Quantity not verified'} · {x.warehouseName}</span>
  </button>)}</div>
 </div>;
}
export function CatalogPicker({kind,onSelect}:{kind:'materials'|'services';onSelect:(item:{code:string;name:string;family:string})=>void}){
 const [q,setQ]=useState(''),[rows,setRows]=useState<Array<{code:string;name:string;family:string}>>([]),[loading,setLoading]=useState(false);
 useEffect(()=>{if(q.trim().length<2){setRows([]);return;}let active=true;
 const t=setTimeout(async()=>{setLoading(true);try{const result=await callBackend<{items:typeof rows}>('/api/org/mnt/catalog-search',{kind,q:q.trim()});if(active)setRows(result.items||[]);}catch{if(active)setRows([]);}finally{if(active)setLoading(false);}},320);
 return()=>{active=false;clearTimeout(t);};},[q,kind]);
 return <div className='space-y-2 rounded-xl border border-line p-3'><SearchField label='Search MEMS technical catalogue' value={q} onChange={e=>setQ(e.target.value)} placeholder='Search name or code'/>{loading&&<p className='text-sm text-muted'>Searching…</p>}
 <div className='max-h-52 space-y-1 overflow-y-auto'>{rows.map(x=><button type='button' key={x.code} className='w-full rounded-lg border border-line p-3 text-left text-sm text-ink' onClick={()=>{onSelect(x);setQ('');setRows([]);}}>
  {x.name}<span className='block text-xs text-muted'>{x.code} · {x.family}</span></button>)}</div></div>;
}
const categories=(opts:SafetyOption[])=>[...new Set(opts.map(x=>x.category||'Other'))];
function ReviewAssessment({tasks,options}:{tasks:TaskAssessment[];options?:Options|null}){
 return <Card className='space-y-3'><h3 className='font-semibold text-ink'>Work assessment — read-only review</h3>
  <p className='text-sm text-muted'>Review the submitted details. Approval or return does not alter the assessment.</p>
  {!tasks.length&&<p className='text-sm text-soft'>No tasks assessed.</p>}
  {tasks.map((t,i)=><section key={t.id} className='space-y-2 rounded-xl border border-line p-3 text-sm'>
   <h4 className='font-semibold text-ink'>Task {i+1}: {t.title||t.description}</h4>
   {t.registryVersion!=null&&<p className='text-xs text-soft'>Recorded equipment safety revision {t.registryVersion} · historical assessment</p>}
   <OrderedStepReview label='Tasks' values={legacySteps(t.subtasks,t.description)}/>
   {!!t.attachments?.length&&<div className='grid grid-cols-2 gap-2'>{t.attachments.map((path,i)=>options?.photos?.[path]?<a key={path} href={options.photos[path]} target='_blank' rel='noreferrer' className='rounded-lg border border-line p-2 text-xs text-brand'>{/\.(jpg|png)$/i.test(path)?<img src={options.photos[path]} alt={'Assessment photo '+(i+1)} className='mb-1 aspect-video w-full rounded-md object-cover'/>:null}View assessment evidence {i+1}</a>:<p key={path} className='text-xs text-soft'>Evidence {i+1} attached</p>)}</div>}
   <p className='text-xs text-brand'>Maintenance strategy: {t.maintenanceTypeCode?((options?.maintenanceTypes||[]).find(m=>m.code===t.maintenanceTypeCode)?.label||t.maintenanceTypeLabel||t.maintenanceTypeCode):'Inherit Work Order type'}</p>
   <p>Internal: {t.internalRoleRequirements!==undefined?t.internalRoleRequirements.map(r=>(r.roleLabel||options?.executionRoles?.find(x=>x.code===r.roleCode)?.label||r.roleCode)+' · '+r.persons+' × '+formatHours(r.hours)+' h').join('; ')||'None':(t.internalRoles||[]).map(c=>roles.find(x=>x[0]===c)?.[1]||c).join(', ')||'None'}{t.internalRoleRequirements===undefined?' · '+t.persons+' people · '+t.hours+' hours':''}</p>
   {t.externalResource?.type&&<p>External: {externals.find(x=>x[0]===t.externalResource?.type)?.[1]||t.externalResource.type} · {t.externalResource.persons} people · {t.externalResource.notes}</p>}
   {!!t.externalResource?.skillRequirements?.length&&<p>External skills: {t.externalResource.skillRequirements.map(r=>(r.skillLabel||r.skillCode)+' · '+r.level).join('; ')}</p>}
   {t.toolboxSufficient!==undefined&&<p>Assigned toolbox sufficient: {t.toolboxSufficient?'Yes':'No'}</p>}<ToolRequirementReview values={t.toolRequirements} legacyNotes={t.tools}/>
   <p className='font-medium text-ink'>Spares ({t.spares?.length||0})</p>
   {t.spares?.map(sp=><div key={sp.id} className='rounded-lg bg-page p-2'>
    {sp.description} · {sp.qty} {unitLabel(sp.uom)} · {SOURCE_LABEL[sp.source]||sp.source}{sp.warehouseId?' · warehouse '+sp.warehouseId:''}
    {sp.estimateUnitPrice!=null&&<span className='block text-xs text-soft'>Configured price: {sp.estimateCurrency} {sp.estimateUnitPrice.toLocaleString()} / {unitLabel(sp.estimatePurchaseUom||'')}{sp.estimateUomMatches?' · Estimated total '+(sp.qty*sp.estimateUnitPrice).toLocaleString():''}</span>}
    {sp.source==='description'&&<span className='block text-xs text-muted'>Function: {sp.function||'—'} · {sp.specifications||'No specification'}{sp.requiredDate?' · by '+sp.requiredDate:''}</span>}
    {sp.photoPath&&<div>{options?.photos?.[sp.photoPath]?<a href={options.photos[sp.photoPath]} target='_blank' rel='noreferrer' className='text-brand underline'>View spare photo</a>:<span>Photo attached</span>}</div>}
   </div>)}
   <p className='font-medium text-ink'>External services ({t.services?.length||0})</p>
   {t.services?.map(sv=><div key={sv.id} className='rounded-lg bg-page p-2'>
    {sv.description} · {sv.personnel??'—'} people · {sv.durationHours??'—'} h
    {!!sv.missingToolRequirements?.length&&<ToolRequirementReview values={sv.missingToolRequirements}/>}<OrderedStepReview label='Certifications' values={itemList(sv.certificationItems,sv.certifications)}/><span className='block text-xs text-muted'>Acceptance: {sv.acceptanceCriteria}</span><OrderedStepReview label='Scope' values={legacySteps(sv.scopeSteps,sv.scope,sv.instructions)}/>{!!sv.skillRequirements?.length&&<span className='block text-xs text-soft'>Required skills · {sv.skillRequirements?.map(r=>(r.skillLabel||r.skillCode)+' · '+r.level).join('; ')}</span>}{!sv.skillRequirements?.length&&sv.qualifications&&<span className='block text-xs text-soft'>Competencies: {sv.qualifications}</span>}{(sv.justification||sv.justificationReasons?.length)?<div className='mt-1 space-y-1 text-xs'><p className='font-medium'>External service justification: {serviceJustificationLabels(sv.justificationReasons)||'—'}</p><p className='whitespace-pre-wrap break-words'>{sv.justification}</p>{!!sv.missingSkillCodes?.length&&<p>Missing skills: {sv.skillRequirements?.filter(r=>sv.missingSkillCodes?.includes(r.skillCode)).map(r=>r.skillLabel||r.skillCode).join('; ')}</p>}</div>:<p className='text-xs text-muted'>Justification not recorded</p>}{sv.expectedCost!=null&&<span className='block text-xs text-soft'>Previously recorded indicative cost: {options?.currency||''} {Number(sv.expectedCost).toLocaleString()}</span>}
   </div>)}
   <p>Machine status: {machineLabel(t)}{t.lotoRequired?' · LOTO: '+(t.energySourceCodes||[]).length+' energy source(s)':''}</p>
   {!!t.energySourceCodes?.length&&<p>Hazardous energy: {t.energySourceCodes.map(code=>options?.hazardousEnergy.find(x=>x.code===code)?.label||code).join(', ')}</p>}
   {!!t.permitCodes?.length&&<p>Permits: {t.permitCodes.map(code=>options?.safetyPermits.find(x=>x.code===code)?.label||code).join(', ')}</p>}
   <p className='font-medium text-ink'>Safety and risk assessment</p>
   {t.risk?.map((risk,j)=><div key={j} className='rounded-lg bg-page p-2'>
    <p>Hazard: {risk.hazard} · Impact: {risk.impact}</p><p>Controls: {risk.controls}</p>
    <p>Initial: {risk.before||'Pending'} · Residual: {risk.after||'Pending'}</p>
   </div>)}
  </section>)}
 </Card>;
}
function TaskEnergySummary({data,task}:{data:EquipmentTaskData;task:EquipmentRegistryTask}){
 if(!taskUsesEnergyPlan(task.classCodes[0]))return null;
 const points=data.energy,plan=currentEnergyPlan(points,task.energyPlan);
 const pending=points.length-plan.length;
 return <div className="space-y-1 break-words rounded-lg border border-line p-2 text-sm">
  <p className="font-medium">{data.equipmentName} · Energy register{data.controlPrograms&&' v'+data.controlPrograms.versions.energyVersion}</p>
  <p>{points.length} registered {points.length===1?'point':'points'} · {points.filter(p=>p.status==='documented').length} documented</p>
  {points.length===1&&<p className="text-soft">{points[0].label} · {points[0].tag||'Tag pending'}</p>}
  {!!points.length&&<p className="text-xs text-soft">Task plan · {plan.filter(p=>p.state==='isolate').length} to isolate · {plan.filter(p=>p.state==='retained').length} retained
   {plan.some(p=>p.state==='not_applicable')&&' · '+plan.filter(p=>p.state==='not_applicable').length+' not applicable'}
   {pending>0&&' · '+pending+' pending'}</p>}
 </div>;
}
function assessmentSafetyScope(tasks:TaskAssessment[],data?:EquipmentTaskData|null){
 const records=tasks.flatMap(t=>{const record=data?.tasks.find(r=>r.taskId===t.registryTaskId);return record?[{task:t,record}]:[];});
 const loto=records.filter(({record:r})=>r.classCodes.some(c=>['AC03','AC06'].includes(c))||r.energyPlan?.some(p=>p.state==='isolate')||r.permitCodes.includes('SAF_08_01_003'));
 const short=records.filter(({record:r})=>r.classCodes.includes('AC02'));
 const rows=records.flatMap(({task,record})=>data?assembleTaskRiskReport({...data,tasks:[record]} as unknown as ReportData).map(r=>({...r,id:task.id+'-'+r.id,assessmentTaskId:task.id,task:task.title||task.description})):[]);
 return {records,loto,short,rows,pointIds:[...new Set(loto.flatMap(({record:r})=>r.energyPlan.map(p=>p.pointId)))],deviceIds:[...new Set(short.flatMap(({record:r})=>r.safetyDeviceIds||[]))]};
}
const readableRisk=(r:ReportRow['initial'])=>r?[r.score,r.band,r.tolerability].join(' · '):'Not rated';
function SafetyReview({tasks,data,workCenterId,refreshKey=0}:{tasks:TaskAssessment[];data?:EquipmentTaskData|null;workCenterId:string;refreshKey?:number}){
 const [tab,setTab]=useState('risk'),scope=assessmentSafetyScope(tasks,data);
 const tabs=[['risk','Task risk assessment'],...(scope.loto.length?[['loto','LOTO Program']]:[]),...(scope.short.length?[['short','Short Intervention Program']]:[])];
 const active=tabs.some(([k])=>k===tab)?tab:'risk';
 const permitNames=(r:EquipmentRegistryTask)=>r.permitCodes.map(c=>data?.reportReferences?.permits.find(x=>x.code===c)?.label||data?.permits.find(p=>p.code===c)?.label||'Permit description unavailable');
 return <section className='min-w-0 space-y-3'><Card className='space-y-3'><h2 className='font-semibold'>Safety Review</h2><p className='text-xs text-soft'>Only tasks in this assessment · current equipment data · not authorization to execute.</p><div role='tablist' className='flex flex-wrap gap-2'>{tabs.map(([id,label])=><Button key={id} variant={active===id?'primary':'secondary'} onClick={()=>setTab(id)}>{label}</Button>)}</div>{tasks.map(task=>{const record=scope.records.find(x=>x.task.id===task.id)?.record;const names=record?permitNames(record):(task.permitCodes||[]).map(c=>data?.reportReferences?.permits.find(x=>x.code===c)?.label||data?.permits.find(p=>p.code===c)?.label||'Permit description unavailable');return names.length?<div key={task.id} className='rounded-lg border border-line p-3 text-sm'><b>Required permits · {task.title||task.description}</b><ul className='list-disc pl-5'>{names.map((p,i)=><li key={i}>{p}</li>)}</ul></div>:null;})}</Card>{active==='risk'&&<>{tasks.map(t=>{const r=scope.records.find(x=>x.task.id===t.id)?.record;return <Card key={t.id} className='space-y-2'><h3 className='font-semibold'>{t.title||t.description}</h3>{r?<><p className='text-sm'>{r.classCodes.map(c=>data?.classes.find(x=>x.code===c)?.label||c).join(' · ')} · Revision {r.version}</p><p className='text-xs text-soft'>{r.assessmentVerifiedAt?'Safety verified':'Pending Safety verification'}</p>{r.version!==t.registryVersion&&<Alert tone='warn'>Refreshing the latest equipment safety revision before commitment.</Alert>}<details className='rounded-lg border border-line p-2'><summary>Classification decisions</summary>{r.classificationVerdict?.questions.map(q=><p key={q.key} className='text-sm'>{q.question} — {q.answer}</p>)}</details></>:<Alert tone='warn'>Equipment safety record not linked.</Alert>}{scope.rows.filter(x=>x.assessmentTaskId===t.id).map(row=><div key={row.id} className='space-y-2 rounded-xl border border-line p-3 text-sm'><p className='text-xs text-soft'>{row.source}</p><b>{row.hazards}</b><p>Potential injuries: {row.injuries}</p><div className={'rounded-lg p-2 '+(row.initial?.tolerability==='Intolerable'?'bg-red-100 text-red-900':'bg-slate-100 text-slate-900')}>Initial: {readableRisk(row.initial)}</div><div><b>Controls / mitigation</b><ul className='mt-1 list-disc space-y-1 pl-5'>{row.mitigation.map((m,i)=><li key={i}>{m}</li>)}</ul></div><div className={'rounded-lg p-2 '+(row.residual?.tolerability==='Intolerable'?'bg-red-100 text-red-900':row.residual?.tolerability==='Tolerable'?'bg-green-100 text-green-900':'bg-slate-100 text-slate-900')}>Residual: {readableRisk(row.residual)}</div>{row.review.map((m,i)=><p key={i} className='text-xs text-soft'>{m}</p>)}</div>)}{t.risk.filter(x=>!x.registryInherited&&(x.hazard||x.impact||x.controls)).map((x,i)=><div key={i} className='rounded-lg border border-line p-2 text-sm'><b>{x.hazard} · Previously recorded work-specific risk</b><p>{x.impact}</p><p className='whitespace-pre-line'>{x.controls}</p><p>Initial: {x.before||'Not rated'} · Residual: {x.after||'Not rated'}</p></div>)}</Card>})}</>}{active==='loto'&&<>{scope.loto.map(({task,record})=><Card key={task.id} className='space-y-1'><b>{task.title||task.description}</b>{record.energyPlan.map(p=><p key={p.pointId} className='text-sm'>{data?.energy.find(e=>e.pointId===p.pointId)?.tag||'Isolation point not found'} · {p.state.replaceAll('_',' ')}{p.reason?' · '+p.reason:''}</p>)}</Card>)}<EquipmentLoto workCenterId={workCenterId} embedded pointIds={scope.pointIds} refreshKey={refreshKey} onBack={()=>{}} onConfigure={()=>{}}/></>}{active==='short'&&<>{scope.short.map(({task,record})=><Card key={task.id}><b>{task.title||task.description}</b><p className='text-sm'>{(record.safetyDeviceIds||[]).map(id=>data?.devices?.find(d=>d.deviceId===id)?.tag||'Device not found').join('; ')||'No applicable devices selected'}</p></Card>)}<EquipmentSafetyDevices workCenterId={workCenterId} program embedded deviceIds={scope.deviceIds} refreshKey={refreshKey} onBack={()=>{}} onConfigure={()=>{}}/></>}</section>;
}
function FinalAssessmentSummary({tasks,options,stock,problems}:{tasks:TaskAssessment[];options?:Options|null;stock:Record<string,{estimateUnitPrice?:number|null;estimateCurrency?:string;estimateUomMatches?:boolean}>;problems:(t:TaskAssessment)=>string[]}){
 const duration=(t:TaskAssessment)=>t.subtaskDurations?.length?t.subtaskDurations.reduce((n,h)=>n+h,0):Number(t.hours)||0;
 const internal=(t:TaskAssessment)=>directRoles(t).reduce((n,r)=>n+r.persons*r.hours,0);
 const external=(t:TaskAssessment)=>t.services.reduce((n,s)=>n+(Number(s.personnel)||0)*(Number(s.durationHours)||0),0);
 const sum=(fn:(t:TaskAssessment)=>number)=>tasks.reduce((n,t)=>n+fn(t),0);
 const roleTotals=new Map<string,number>(),costs=new Map<string,{spares:number;services:number;labour:number}>();let unpriced=0,unrated=0;
 const priced=(s:Spare)=>{const q=stock[s.warehouseId+'|'+s.materialId]||s;return q.estimateUomMatches&&q.estimateCurrency&&q.estimateUnitPrice!=null&&Number.isFinite(q.estimateUnitPrice)?{currency:q.estimateCurrency,value:q.estimateUnitPrice*s.qty}:null;};
 const add=(currency:string,kind:'spares'|'services'|'labour',value:number)=>{const old=costs.get(currency)||{spares:0,services:0,labour:0};old[kind]+=value;costs.set(currency,old);};
 for(const t of tasks){for(const r of directRoles(t)){const k=r.roleLabel||r.roleCode;roleTotals.set(k,(roleTotals.get(k)||0)+r.persons*r.hours);}for(const s of t.spares){const p=priced(s);if(p)add(p.currency,'spares',p.value);else unpriced++;}for(const s of t.services){if(s.expectedCost!=null&&options?.currency)add(options.currency,'services',s.expectedCost);else unpriced++;}if(t.rate>0&&options?.currency)add(options.currency,'labour',internal(t)*t.rate);else if(internal(t)>0)unrated++;}
 const max=Math.max(1,...roleTotals.values()),maxDuration=Math.max(1,...tasks.map(duration));
 return <div className='space-y-3'><Card className='space-y-3'><h2 className='font-semibold'>Assessment totals</h2><div className='grid grid-cols-2 gap-2 text-sm'>{[['Sequential internal task duration',formatHours(sum(duration))+' h'],['Direct internal labour',formatHours(sum(internal))+' person-hours'],['External labour (known)',formatHours(sum(external))+' person-hours'],['Spares / services',sum(t=>t.spares.length)+' / '+sum(t=>t.services.length)],['Tools / equipment lines',sum(t=>(t.toolRequirements||[]).filter(r=>r.kind==='Tools').length)+' / '+sum(t=>(t.toolRequirements||[]).filter(r=>r.kind==='Equipment').length)],['Tasks complete',tasks.filter(t=>!problems(t).length).length+' / '+tasks.length]].map(([k,v])=><div key={k} className='rounded-xl border border-line p-3'><p className='text-xs text-soft'>{k}</p><b>{v}</b></div>)}</div><p className='text-xs text-soft'>Sequential internal duration is an estimate, not scheduled downtime. External service concurrency and overhead are determined during planning.</p><h3 className='font-medium'>Duration by task</h3>{tasks.map(t=><div key={t.id} className='space-y-1 text-sm'><div className='flex justify-between gap-2'><span>{t.title||t.description}</span><b className='shrink-0'>{formatHours(duration(t))} h</b></div><div className='h-2 rounded-full bg-page'><div className='h-2 rounded-full bg-sky-600' style={{width:(duration(t)/maxDuration*100)+'%'}}/></div></div>)}<h3 className='font-medium'>Internal person-hours by role</h3>{[...roleTotals].map(([k,v])=><div key={k} className='space-y-1 text-sm'><div className='flex justify-between gap-2'><span>{k}</span><b>{formatHours(v)} h</b></div><div className='h-2 rounded-full bg-page'><div className='h-2 rounded-full bg-emerald-600' style={{width:(v/max*100)+'%'}}/></div></div>)}<h3 className='font-medium'>Known indicative cost by currency</h3>{[...costs].map(([currency,v])=>{const total=v.spares+v.services+v.labour;return <div key={currency} className='space-y-2 rounded-xl border border-line p-3'><b>{currency} {total.toLocaleString(undefined,{maximumFractionDigits:2})}</b>{(['spares','services','labour'] as const).map(k=><div key={k} className='text-sm'><div className='flex justify-between capitalize'><span>{k}</span><span>{v[k].toLocaleString(undefined,{maximumFractionDigits:2})}</span></div><div className='h-2 rounded-full bg-page'><div className='h-2 rounded-full bg-sky-600' style={{width:(total>0?v[k]/total*100:0)+'%'}}/></div></div>)}</div>})}{!costs.size&&<p className='text-sm text-soft'>No reliable priced estimates yet.</p>}<p className='text-xs text-soft'>{unpriced} spare/service lines unpriced; {unrated} tasks with internal labour but no rate. Planning overhead excluded. Currencies are not combined; amounts are indicative only.</p></Card>{tasks.map(t=>{const gaps=problems(t);return <Card key={t.id} className={'space-y-3 '+(!gaps.length?'border-emerald-500':'border-amber-500')}><h3 className='font-semibold'>{t.title||t.description}</h3><p className={gaps.length?'font-medium text-ink text-sm':'text-brand text-sm'}>{gaps.length?gaps.length+' outstanding requirements':'Assessment requirements complete'}</p>{gaps.map(g=><p key={g} className='text-xs text-soft'>{g}</p>)}<OrderedStepReview label='Subtasks and sequence' values={legacySteps(t.subtasks,t.description).map((s,i)=>s+' · '+(t.subtaskDurations?.[i]!=null?formatHours(t.subtaskDurations[i])+' h':'Duration not specified'))}/><p className='text-sm'>Sequential duration: {formatHours(duration(t))} h · Internal labour: {formatHours(internal(t))} person-hours</p>{directRoles(t).map(x=><p key={x.roleCode} className='text-sm'>{x.roleLabel||x.roleCode} · {x.persons} peak people · {formatHours(x.persons*x.hours)} person-hours</p>)}<OrderedStepReview label='Expected outcomes' values={t.expectedOutcomes||[]}/><h4 className='font-medium'>Spares</h4>{!t.spares.length&&<p className='text-xs text-soft'>None required</p>}{t.spares.map(s=>{const p=priced(s);return <p key={s.id} className='text-sm'>{s.description} · {s.qty} {unitLabel(s.uom)} · {p?p.currency+' '+p.value.toLocaleString():'Price unavailable'}</p>})}<h4 className='font-medium'>External services</h4>{!t.services.length&&<p className='text-xs text-soft'>None required</p>}{t.services.map(s=><div key={s.id} className='rounded-lg border border-line p-2 text-sm'><b>{s.description}</b><p>{s.personnel??'—'} people · {s.durationHours??'—'} h · {s.expectedCost!=null?(options?.currency||'')+' '+s.expectedCost:'Cost pending'}</p><OrderedStepReview label='Scope' values={legacySteps(s.scopeSteps,s.scope,s.instructions)}/><OrderedStepReview label='Certifications' values={itemList(s.certificationItems,s.certifications)}/><p>Justification: {serviceJustificationLabels(s.justificationReasons)||'—'} · {s.justification||'—'}</p>{s.missingToolRequirements?.length?<ToolRequirementReview values={s.missingToolRequirements}/>:null}</div>)}<p className='text-sm'>Assigned toolbox: {t.toolboxSufficient===true?'Sufficient':t.toolboxSufficient===false?'Additional tools required':'Not applicable / not recorded'}</p><ToolRequirementReview values={t.toolRequirements} legacyNotes={t.tools}/></Card>})}</div>;
}
type CommitmentDates={expectedStart:string;expectedEnd:string;scheduledStart:string;scheduledEnd:string;expectedDatesLocked:boolean;startDateMoves:number;earliestStart?:string;commit?:{metrics?:ReturnType<typeof commitmentMetrics>;elapsedHours?:number;overlapHours?:number;hoursPerDay?:number;expectedStart?:string;expectedEnd?:string;scheduledStart?:string;scheduledEnd?:string;overlapBasis?:string}};
type AssetActivitySummary={taskPreview?:Array<{sequence:number;name:string;durationMinutes:number}>;activityCode:string;name:string;duration:number;taskCount:number;disciplineCode:string;skillCodes:string[];expectedEndState:string;category:string;subcategory:string};
type LibraryTaskFacts={instructions?:string;acceptanceCriteria?:string[];tools?:string[];machineState?:string;energySourceCodes?:string[];permitCodes?:string[];crew?:number};
type AssetActivityDetail={configuredSafety:AssemblySafetyProposal;assetActivityReference:AssetActivityReference;version:string;libraryVersion?:string;activity:{code:string;name?:string;title?:string;expectedEndState?:string;primaryDisciplineCode?:string;requiredSkills?:string[];objective?:string;tasks?:Array<{name?:string;title?:string;label?:string;action?:string;taskName?:string;estimatedDurationMinutes?:number;requiredSkills?:string[]}&LibraryTaskFacts>}};
type OtherLibraryActivity={activityCode:string;name:string;subcategoryCode:string;subcategory:string;taskCount:number;duration:number};
type LibraryCopy={activityCode:string;name:string;objective:string;subcategoryCode:string;expectedEndState:string;version:string;tasks:Array<{name:string;estimatedDurationMinutes:number}&LibraryTaskFacts>};
/** Safety and method facts carried from engineering library tasks into an assessment activity (reviewed by the assessor). */
export function libraryTaskFacts(tasks:LibraryTaskFacts[]){
 const states=tasks.map(t=>t.machineState||'');
 const energy=[...new Set(tasks.flatMap(t=>t.energySourceCodes||[]))];
 const machineStatus:MachineStatus|undefined=!states.some(Boolean)?undefined:states.includes('STOPPED_ISOLATED')&&energy.length?'full_loto':states.every(s=>s==='RUNNING'||s==='NO_INTERVENTION')?'live':'total_shutdown';
 const outcomes=[...new Set(tasks.flatMap(t=>t.acceptanceCriteria||[]).map(x=>x.trim().slice(0,500)).filter(Boolean))].slice(0,12);
 const tools=[...new Set(tasks.flatMap(t=>t.tools||[]))];
 const instructions=tasks.map((t,i)=>t.instructions?'Task '+(i+1)+'\n'+t.instructions:'').filter(Boolean).join('\n\n');
 return {...(machineStatus?{machineStatus,lotoRequired:machineStatus==='full_loto',liveEquipment:machineStatus==='live'}:{}),...(machineStatus==='full_loto'?{energySourceCodes:energy}:energy.length?{energySourceCodes:energy}:{}),
  permitCodes:[...new Set(tasks.flatMap(t=>t.permitCodes||[]))],outcomes,tools:tools.join('; ').slice(0,1000),instructions,persons:Math.max(1,...tasks.map(t=>t.crew||1))};
}
export default function MntTaskAssessment({code,workOrderUnitId,initial,onSaved,editable,recordType='wr',onCancel,onDirtyChange,context,breakIn=false,hasSavedDraft=false,initialCommit='',commitmentDates}:{workOrderUnitId?:string;commitmentDates?:CommitmentDates;initialCommit?:string;hasSavedDraft?:boolean;breakIn?:boolean;context?:{asset:string;assembly:string;equipment:string};code:string;initial:TaskAssessment[];onSaved:()=>void;editable:boolean;recordType?:'wr'|'wo';onCancel?:()=>void;onDirtyChange?:(dirty:boolean)=>void}){
 const safetyBypass=useSafetyBypass();
 const [tasks,setTasks]=useState<TaskAssessment[]>(()=>initial.map(original=>{const t=original.subtaskRoles?{...original,internalRoleRequirements:directRoles(original),persons:directRoles(original).reduce((n,r)=>n+r.persons,0)}:original;if(!editable||!t.externalResource?.type)return t;const e=t.externalResource;return {...t,externalResource:undefined,assessmentSetup:{spares:!!t.spares.length,services:true,tools:!!t.tools||!!t.toolRequirements?.length},services:[...t.services,{...(newService() as Service),description:'External specialist support',scope:e.notes,qualifications:e.skillRequirements?.map(k=>k.skillLabel||k.skillCode).join('; ')||'',specialistRequired:true,skillRequirements:e.skillRequirements||[],personnel:e.persons,durationHours:e.hours||t.hours} as Service]};}));
 const [dirty,setDirty]=useState(false),[savedDraft,setSavedDraft]=useState(hasSavedDraft),[reviewAll,setReviewAll]=useState(false),[ack,setAck]=useState(false),[commitSignature,setCommitSignature]=useState(initialCommit?JSON.stringify(tasks):''),[committedAt,setCommittedAt]=useState(initialCommit);
 const commitCurrent=!!committedAt&&commitSignature===JSON.stringify(tasks);
 const [commitDialog,setCommitDialog]=useState(false),[committedSchedule,setCommittedSchedule]=useState(commitmentDates?.commit),[commitError,setCommitError]=useState(''),[commitSchedule,setCommitSchedule]=useState({expectedStart:commitmentDates?.expectedStart||'',expectedEnd:commitmentDates?.expectedEnd||'',overlapHours:0,hoursPerDay:8,overlapBasis:''});
 const [exporting,setExporting]=useState(false),[exportStatus,setExportStatus]=useState('');
 const options=useLoad(()=>assessmentRead<Options>('/api/org/mnt/assessment/options',{code},'Assessment details'),[code]);
 const library=useLoad(()=>callBackend<{items:Array<{id:string;version:number;task:TaskAssessment}>}>('/api/org/mnt/tasks/library',{code}),[code]);
 const activities=useLoad(()=>recordType==='wo'&&editable?callBackend<{items:AssetActivitySummary[];otherItems?:OtherLibraryActivity[];catalogueSource?:string;reason:string;solution:string;assemblyId:string;assemblyName?:string;solutionNameMatch?:boolean;subcategoryCode:string}>('/api/org/mnt/assessment/activities',{code,includeOther:true}):Promise.resolve({items:[],reason:'',solution:'',assemblyId:'',assemblyName:'',solutionNameMatch:undefined,subcategoryCode:''}),[code,recordType,editable]);
 const [adopting,setAdopting]=useState(''),[activityError,setActivityError]=useState('');
 const [current,setCurrent]=useState<number|null>(null),[step,setStep]=useState(0),[saving,setSaving]=useState(false),[message,setMessage]=useState(''),[photoUrls,setPhotoUrls]=useState<Record<string,string>>({});
 const [adding,setAdding]=useState(false),[draft,setDraft]=useState<{title:string;description:string;subtasks:string[];catalogueReference?:CatalogueReference}|null>(null),[spareWarehouse,setSpareWarehouse]=useState(''),[openService,setOpenService]=useState<number|null>(null),[energySearch,setEnergySearch]=useState(''),[permitSearch,setPermitSearch]=useState('');
 const hasUnsaved=dirty||!!draft&&(!!draft.title.trim()||!!draft.description.trim());
 useEffect(()=>{onDirtyChange?.(hasUnsaved);return()=>onDirtyChange?.(false);},[hasUnsaved,onDirtyChange]);
 const task=tasks[current??0]||seed();
 const configuredSafety=useLoad(()=>recordType==='wo'&&editable&&current!==null&&task.assetActivityReference?assessmentRead<AssetActivityDetail>('/api/org/mnt/assessment/activities',{code,activityCode:task.assetActivityReference.activityCode},'Assembly safety'):Promise.resolve(null),[code,recordType,editable,current,task.assetActivityReference?.activityCode]);
 const equipment=assessmentEquipment(workOrderUnitId,options,code);
 const equipmentId=equipment.id;
 const [registryReload,setRegistryReload]=useState(0),[registryEditor,setRegistryEditor]=useState<string|null>(null),[registryError,setRegistryError]=useState(''),[registryBusy,setRegistryBusy]=useState(false);
 // Scope both results and failures to the exact assessment and refresh.
 // A late poll must never overwrite the result of a save or a different work order.
 const registryKey=JSON.stringify([recordType,code,equipmentId,registryReload]);
 const [loaded,setLoaded]=useState<{key:string;data:EquipmentTaskData|null;error:string}|null>(null);
 const refreshRegistry=useRef<()=>void>(()=>{});
 useEffect(()=>{
  if(recordType!=='wo'||!equipmentId)return;
  let active=true,busy=false;
  const read=async()=>{
   if(!active||busy)return;
   busy=true;
   try{
    const data=await assessmentRead<EquipmentTaskData>('/api/org/saf/equipment-tasks/read',{workCenterId:equipmentId,assessmentCode:code,includeRiskReport:true},'Equipment safety');
    if(active)setLoaded({key:registryKey,data,error:''});
   }catch(e){
    if(active)setLoaded({key:registryKey,data:null,error:e instanceof Error?e.message:String(e)});
   }finally{busy=false;}
  };
  refreshRegistry.current=read;
  void read();
  return()=>{active=false;};
 },[registryKey]);
 const result=loaded?.key===registryKey?loaded:null;
 const registryData=result?.data||null,registryLoadError=equipment.error||result?.error||'';
 const registry={data:registryData,loading:recordType==='wo'&&!registryLoadError&&!registryData,error:registryLoadError};
 const loadingMessage=equipmentId?'Checking the equipment safety register…':'Loading the equipment linked to '+code+'…';
 const registered=registry.data?.tasks.find(t=>t.taskId===task.registryTaskId);
 const matchRegistry=(t:TaskAssessment,r:EquipmentRegistryTask)=>r.name.trim().toLowerCase()===(t.title||'').trim().toLowerCase()&&(t.catalogueReference?.taskCode?!!r.catalogueSource&&r.catalogueSource.code===t.catalogueReference.taskCode&&r.catalogueSource.releaseId===t.catalogueReference.releaseId&&r.catalogueSource.version===t.catalogueReference.version:!r.catalogueSource);
 // Refresh every editable task, not just the task currently open. Submitted history is immutable.
 useEffect(()=>{
  if(!registryData||registryLoadError)return;
  const next=adoptLatestSafetyRevision(tasks,registryData.tasks,editable&&recordType==='wo',matchRegistry);
  if(next===tasks)return;
  setTasks(next);setDirty(true);setAck(false);setCommitSignature('');setCommittedAt('');
 },[registryData,registryLoadError,tasks,editable,recordType]);
 const registryCandidate=(t:TaskAssessment,r:EquipmentRegistryTask)=>matchRegistry(t,r)||r.name.trim().toLowerCase()===(t.title||'').trim().toLowerCase()||!!r.catalogueSource&&r.catalogueSource.code===t.catalogueReference?.taskCode;
 const savedRegistryReady=(r:EquipmentRegistryTask)=>!!(r.assessmentCompletedAt||r.assessmentVerifiedAt)&&r.status==='review_required'&&r.devicesReviewed&&r.deviceVersion===registry.data?.deviceVersion&&!r.assessmentOutstanding?.length;
 const registryReady=(t:TaskAssessment)=>!!registry.data?.tasks.some(r=>r.taskId===t.registryTaskId&&r.version===t.registryVersion&&savedRegistryReady(r)&&matchRegistry(t,r));
 // Test-mode safety bypass (super admin, test mode, in force): equipment safety gaps do not block; the server relaxes
 // the same gates, records the bypassed snapshot on the task and audits each one.
 const registryGaps=(t:TaskAssessment):string[]=>{
  if(safetyBypass.applies)return [];
  if(registry.error)return [registry.error];
  if(registryReady(t))return [];
  if(registry.loading)return [loadingMessage];
  const r=registry.data?.tasks.find(x=>x.taskId===t.registryTaskId);
  if(!r)return ['Add or select the task in the equipment safety register, then save its safety data.'];
  if(!matchRegistry(t,r))return ['Align the equipment task name and catalogue revision.'];
  const gaps=[...(r.assessmentOutstanding||[])];
  if((!r.devicesReviewed||r.deviceVersion!==registry.data?.deviceVersion)&&!gaps.some(g=>g===r.safeguardReviewGap||g.startsWith('Under Safety equipment and safeguards')))gaps.push(r.safeguardReviewGap||'Review applicable safety equipment and safeguards for the current device register.');
  if(r.status==='task_assessment_pending'&&!r.assessmentOutstanding?.length)gaps.push('Under Add hazard / injury, record applicable task risks or review existing inherited risk coverage.');
  if(r.status==='energy_register_incomplete'&&!r.assessmentOutstanding?.length)gaps.push('Review and save the applicable equipment control program for this task.');
  if(r.status==='intolerable')gaps.push('Residual risk is intolerable. Review controls; do not execute.');
  return [...new Set(gaps.length?gaps:[savedRegistryReady(r)&&r.version!==t.registryVersion?'Refreshing to the latest equipment safety revision…':'Save the completed equipment task safety data.'])];
 };
 const taskTools=(task.toolRequirements||[]).filter(r=>r.kind==='Tools'),taskEquipment=(task.toolRequirements||[]).filter(r=>r.kind==='Equipment');
 const setup={spares:task.assessmentSetup?.spares??!!task.spares.length,services:task.assessmentSetup?.services??!!task.services.length,tools:task.assessmentSetup?.tools===true&&(!taskEquipment.length||taskTools.length>0||task.assessmentSetup?.equipment!==undefined)||!!task.tools||!!taskTools.length,equipment:task.assessmentSetup?.equipment===true||!!taskEquipment.length};
 const allSections=['Assessment setup','Internal Task','Spares','Services','Resources','Tools','Equipment','Safety','Safety Review','Review'];
 const sections=allSections.filter(n=>n==='Assessment setup'||n==='Internal Task'||n==='Resources'||n==='Safety'||recordType==='wo'&&['Safety Review','Review'].includes(n)||n==='Spares'&&setup.spares||n==='Services'&&setup.services||n==='Tools'&&setup.tools||n==='Equipment'&&setup.equipment);
 const safetySectionOpen=recordType==='wo'&&registryEditor===null&& (current===null||['Safety','Safety Review','Review'].includes(sections[step]));
 useEffect(()=>{if(!equipmentId||recordType!=='wo')return;const refresh=()=>{if(document.visibilityState==='visible'&&safetySectionOpen)refreshRegistry.current();};const interval=window.setInterval(refresh,15000);window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);return()=>{window.clearInterval(interval);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};},[safetySectionOpen,registryKey,registryReload]);
 const analysisSpares=tasks.flatMap(t=>t.spares||[]);
 const stockKey=JSON.stringify([...new Set(analysisSpares.filter(s=>s.materialId&&s.warehouseId).map(s=>s.warehouseId+'|'+s.materialId))].sort());
 const [priceRefresh,setPriceRefresh]=useState(0),[pricesLoading,setPricesLoading]=useState(false);
 const [stock,setStock]=useState<Record<string,{physical:number|null;available:number|null;stockVerified:boolean;unitCost?:number|null;estimateUnitPrice?:number|null;estimateCurrency?:string;estimatePurchaseUom?:string;estimateUomMatches?:boolean}>>({});
 useEffect(()=>{let alive=true;const keys:string[]=JSON.parse(stockKey),groups=new Map<string,string[]>();for(const k of keys){const [w,m]=k.split('|');groups.set(w,[...(groups.get(w)||[]),m]);}setPricesLoading(groups.size>0);setStock({});void Promise.all([...groups].map(async ([warehouseId,materialIds])=>{try{const r=await callBackend<{items:({materialId:string;physical:number|null;available:number|null;stockVerified:boolean;unitCost?:number|null;estimateUnitPrice?:number|null;estimateCurrency?:string;estimatePurchaseUom?:string;estimateUomMatches?:boolean})[]}>('/api/org/mnt/warehouse-spares/search',{warehouseId,materialIds});if(alive)setStock(old=>({...old,...Object.fromEntries(r.items.map(x=>[warehouseId+'|'+x.materialId,x]))}));}catch{/* Unverified stock is never shown as zero. */}})).finally(()=>{if(alive)setPricesLoading(false);});return()=>{alive=false;};},[stockKey,priceRefresh]);
 const urls={...(options.data?.photos||{}),...photoUrls};
 // The same ranges the server enforces (shared limits), listed in the section where each value is entered, so nothing
 // is refused at commit with a message the user cannot act on.
 const limitIssues=(t:TaskAssessment)=>{
  const p=rangeProblem,blank=(v:unknown)=>v===undefined||v===null||v==='';
  const steps=legacySteps(t.subtasks,t.description);
  const spares=t.spares.flatMap((sp,j)=>{const n='Spare '+(j+1)+' “'+(sp.description||'Spare')+'”: ';return [p(sp.qty,TASK_LIMITS.spareQty,n+'quantity'),(sp.source==='warehouse'||sp.source==='material')&&!blank(sp.unitCost)?p(sp.unitCost,TASK_LIMITS.spareUnitCost,n+'unit cost'):''];}).filter(Boolean);
  const services=t.services.flatMap((sv,j)=>{const n='Service '+(j+1)+' “'+(sv.description||'Service')+'”: ';return [p(sv.quantity??1,TASK_LIMITS.serviceQty,n+'quantity'),blank(sv.expectedCost)?'':p(sv.expectedCost,TASK_LIMITS.serviceCost,n+'expected cost'),blank(sv.durationHours)?'':p(sv.durationHours,TASK_LIMITS.serviceHours,n+'duration'),blank(sv.personnel)?'':p(sv.personnel,TASK_LIMITS.servicePersonnel,n+'specialist headcount')];}).filter(Boolean);
  const resources=[
   ...(t.subtaskDurations||[]).map((h,k)=>p(h,TASK_LIMITS.subtaskHours,'Subtask '+(k+1)+(steps[k]?' “'+steps[k].slice(0,40)+'”':'')+': duration')),
   ...(t.subtaskDurations===undefined?(t.internalRoleRequirements||[]).flatMap(r=>[p(r.persons,TASK_LIMITS.rolePersons,(r.roleLabel||r.roleCode)+': people'),p(r.hours,TASK_LIMITS.roleHours,(r.roleLabel||r.roleCode)+': hours')]):[]),
   ...(t.externalResource?.type?[p(t.externalResource.persons??1,TASK_LIMITS.externalPersons,'External resource: people'),...(blank(t.externalResource.hours)?[]:[p(t.externalResource.hours,TASK_LIMITS.externalHours,'External resource: hours')])]:[]),
   ...(t.internalRoleRequirements===undefined?[p(t.hours??1,TASK_LIMITS.taskHours,'Task hours'),...((t.internalRoles||[]).length?[p(t.persons??1,TASK_LIMITS.taskPersons,'Task people')]:[])]:[]),
   p(t.rate??0,TASK_LIMITS.taskRate,'Labour rate'),
  ].filter(Boolean);
  return {spares,services,resources};
 };
 const resourceIssues=(t:TaskAssessment)=>[...limitIssues(t).resources,...(t.internalRoleRequirements!==undefined&&!(t.internalRoleRequirements.length||t.externalResource||t.services.length)?['Select an execution job role or external resource']:[]),...(t.internalRoleRequirements||[]).filter(r=>!Number.isInteger(r.persons)||r.persons<1||!(r.hours>=.25)).map(r=>(r.roleLabel||r.roleCode)+': headcount and hours required'), ];
 const externalIssues=(t:TaskAssessment)=>t.externalResource?.type?[...(!t.externalResource.skillRequirements?.length?['Select external skills and proficiency']:[]),...(!Number.isInteger(t.externalResource.persons)||t.externalResource.persons<1?['External specialist headcount required']:[]),...(!(Number(t.externalResource.hours)>=.25)?['External resource hours required']:[]),...(!t.externalResource.notes.trim()?['External technical scope required']:[])]:[];
 const toolsIssues=(t:TaskAssessment)=>[...(t.assessmentSetup?.tools&&t.assessmentSetup?.equipment!==undefined&&t.toolboxSufficient===undefined?['Confirm assigned toolbox sufficiency']:[]),...toolRequirementProblems(t.toolRequirements?.filter(r=>r.kind==='Tools'),!!t.assessmentSetup?.tools&&t.toolboxSufficient!==true&&!(t.assessmentSetup?.equipment===undefined&&t.toolRequirements?.some(r=>r.kind==='Equipment')),t.toolRequirements===undefined?t.tools:'')];
 const equipmentIssues=(t:TaskAssessment)=>toolRequirementProblems(t.toolRequirements?.filter(r=>r.kind==='Equipment'),!!t.assessmentSetup?.equipment);
 const competencyIssues=(t:TaskAssessment):string[]=>{if(!t.skillCodes?.length)return [];if(!options.data)return ['Current HRM Skills Master not loaded; refresh assessment options.'];const active=new Set(options.data.skills.map(s=>s.code));return t.skillCodes.filter(c=>!active.has(c)).map(c=>'Internal Task → Required competencies: '+c+' is unavailable in the current HRM Skills Master.');};
 const taskProblems=(t:TaskAssessment)=>[...competencyIssues(t),...(recordType==='wo'?registryGaps(t):[]),...toolsIssues(t),...equipmentIssues(t),...(!legacySteps(t.subtasks,t.description).length||legacySteps(t.subtasks,t.description).some(x=>x.trim().length<3||x.trim().length>500)?['Enter valid tasks']:[]),...(t.assessmentSetup?.spares&&!t.spares.length?['Add required spares']:[]),...(t.assessmentSetup?.services&&!t.services.length?['Add required services']:[]),...resourceIssues(t),...externalIssues(t),...t.spares.filter(sp=>sp.source==='description').flatMap(sp=>freeTextProblems(sp,recordType!=='wo').map(x=>(sp.description||'New material')+': '+x)),...t.services.flatMap(sv=>serviceProblems(sv).map(x=>(sv.description||'Service')+': '+x)),...limitIssues(t).spares,...limitIssues(t).services];
 // Open items per section, shown on the section progress and before leaving the task (verification).
 const sectionIssues=(t:TaskAssessment):string[][]=>[
  [...(t.assessmentSetup?.spares&&!t.spares.length?['Add required spares']:[]),...(t.assessmentSetup?.services&&!t.services.length?['Add required services']:[])],
  [...competencyIssues(t),...(!(t.title||'').trim()?['Activity name']:[]),...((!legacySteps(t.subtasks,t.description).length||legacySteps(t.subtasks,t.description).some(x=>x.trim().length<3))?['Enter tasks (at least 3 characters each)']:[])],
  [...limitIssues(t).spares,...t.spares.filter(sp=>sp.source==='description').flatMap(sp=>freeTextProblems(sp,recordType!=='wo').map(x=>(sp.description||'New material')+': '+x))],
  [...externalIssues(t),...t.services.flatMap(sv=>serviceProblems(sv).map(x=>(sv.description||'Service')+': '+x)),...limitIssues(t).services],
  resourceIssues(t),
  toolsIssues(t),
  equipmentIssues(t),
  [...(recordType==='wo'?registryGaps(t):t.lotoRequired&&!(t.energySourceCodes||[]).length&&!safetyBypass.applies?['Choose the hazardous energy sources to isolate']:[]),...t.risk.filter(r=>(recordType!=='wo'||r.hazard||r.impact||r.controls)&&(!r.hazard.trim()||!r.controls.trim())).map((r,i)=>'Hazard '+(i+1)+': hazard and mitigations')],
 ];
 const canReuseSafety=(t:TaskAssessment)=>{
  if(recordType!=='wo'||!editable||safetyBypass.applies||registry.error||!registry.data||!registryReady(t))return false;
  const linked=registry.data.tasks.find(r=>r.taskId===t.registryTaskId);
  return !!linked&&Array.isArray(linked.assessmentOutstanding)&&!linked.safeguardReviewGap&&
   !pendingEnergyDecisions(linked.classCodes[0],registry.data.energy,linked.energyPlan).length&&
   !sectionIssues(t)[allSections.indexOf('Safety')].length;
 };
 const roleEditor=(rows:ResourceRole[],change:(rows:ResourceRole[])=>void,duration?:number)=><div className='space-y-2'>{rows.map((r,i)=><div key={r.roleCode} className='rounded-xl border border-line p-3 space-y-2'><b>{r.roleLabel||r.roleCode}</b><div className='flex flex-wrap items-end gap-3'><div><span className='block text-xs text-soft'>People</span><div className='flex items-center gap-1'><button type='button' aria-label={'Decrease '+(r.roleLabel||r.roleCode)+' headcount'} disabled={r.persons<=1} className='min-h-11 min-w-11 rounded-lg border border-line disabled:opacity-40' onClick={()=>change(rows.map((x,j)=>j===i?{...x,persons:Math.max(1,x.persons-1)}:x))}>&lt;</button><span className='min-w-9 text-center font-semibold tabular-nums'>{r.persons}</span><button type='button' aria-label={'Increase '+(r.roleLabel||r.roleCode)+' headcount'} disabled={r.persons>=50} className='min-h-11 min-w-11 rounded-lg border border-line disabled:opacity-40' onClick={()=>change(rows.map((x,j)=>j===i?{...x,persons:Math.min(50,x.persons+1)}:x))}>&gt;</button></div></div><div className='text-sm'><span className='block text-xs text-soft'>Hours per person</span><b>{formatHours(duration??r.hours)} h</b></div></div><div className='flex justify-between items-center text-sm'><span>{formatHours(r.persons*(duration??r.hours))} person-hours</span><button type='button' className='min-h-11 text-rose-500' onClick={()=>change(rows.filter((_,j)=>i!==j))}>Remove</button></div></div>)}<MntSelect label='Add work group role' value='' onChange={e=>{const r=options.data?.executionRoles?.find(x=>x.code===e.target.value);if(r)change([...rows,{roleCode:r.code,roleLabel:r.label,persons:1,hours:duration??1}]);}}><option value=''>Select role</option>{options.data?.executionRoles?.filter(r=>!rows.some(x=>x.roleCode===r.code)).map(r=><option key={r.code} value={r.code}>{r.label}</option>)}</MntSelect></div>;
 const patch=(next:Partial<TaskAssessment>)=>{setDirty(true);setTasks(old=>old.map((t,i)=>{if(i!==current)return t;const x={...t,...next};if(x.internalRoleRequirements!==undefined){x.persons=x.internalRoleRequirements.reduce((n,r)=>n+r.persons,0);x.hours=Math.max(.25,...x.internalRoleRequirements.map(r=>r.hours),x.externalResource?.hours||0,...x.services.map(s=>s.durationHours||0));}return x;}));};
 const patchSpare=(i:number,next:Partial<Spare>)=>patch({spares:task.spares.map((sp,j)=>i===j?{...sp,...next}:sp)});
 const addSpare=(sp:Spare)=>patch({spares:[...task.spares,sp]});
 const permitFor=(pattern:RegExp)=>options.data?.safetyPermits.find(x=>pattern.test(x.label))?.code;
 const newEnergyRisk=(code:string):Risk=>({ ...newRisk(),energyCode:code,hazard:code==='LIVE_EQUIPMENT'?'Working on live equipment':options.data?.hazardousEnergy.find(x=>x.code===code)?.label||code,controls:code==='LIVE_EQUIPMENT'?'Confirm authorized live-work procedure, guarding, exclusion zone and emergency stop readiness.':'Identify all isolation points; isolate, lock, tag and prove zero energy before work.'});
 const toggleEnergy=(code:string,checked:boolean)=>{
   const codes=checked?[...(task.energySourceCodes||[]),code]:(task.energySourceCodes||[]).filter(x=>x!==code);
   const risk=checked?[...task.risk.filter(x=>x.hazard||x.impact||x.controls),newEnergyRisk(code)]:task.risk.filter(x=>x.energyCode!==code);
   patch({energySourceCodes:codes,risk:risk.length?risk:[newRisk()]});
 };
 /** Machine status during execution decides isolation (LOTO with energy sources) or live work, with their permits and hazards. */
 const setMachine=(ms:MachineStatus)=>{
   const loto=ms==='full_loto'||ms==='partial_isolation',live=ms==='live';
   const lotoPermit=permitFor(/loto|lock.?out|isolation/i),livePermit=permitFor(/live/i);
   const permitCodes=(task.permitCodes||[]).filter(x=>x!==lotoPermit&&x!==livePermit);
   if(loto&&lotoPermit)permitCodes.push(lotoPermit);
   if(live&&livePermit)permitCodes.push(livePermit);
   let risk=task.risk.filter(x=>x.energyCode!=='LIVE_EQUIPMENT');
   if(!loto)risk=risk.filter(x=>!(task.energySourceCodes||[]).includes(x.energyCode||''));
   if(live)risk=[...risk.filter(x=>x.hazard||x.impact||x.controls),newEnergyRisk('LIVE_EQUIPMENT')];
   patch({machineStatus:ms,lotoRequired:loto,liveEquipment:live,permitCodes,risk:risk.length?risk:[newRisk()],...(loto?{}:{energySourceCodes:[]})});
 };
 const saveDraft=async(exit=false)=>{
  if(recordType!=='wo'||saving)return;
  setSaving(true);setMessage('');try{
   const pending=draft&&(draft.title.trim()||draft.description.trim())?[...tasks,{...seed(),code:nextCode(),title:draft.title,description:draft.description,subtasks:draft.subtasks}]:tasks;
   await callBackend('/api/org/mnt/wo/action',{code,action:'save_assessment_draft',tasks:pending});
   setTasks(pending);setCommitSignature('');setCommittedAt('');setAck(false);setDraft(null);setDirty(false);setSavedDraft(true);setMessage('Draft saved. You can return to this assessment later. It has not been submitted.');if(exit)onCancel?.();
  }catch(e){setMessage(e instanceof Error?e.message:'Draft could not be saved.');}finally{setSaving(false);}
 };
 const metrics=commitmentMetrics(tasks.map(t=>({...t,spares:t.spares.map(s=>({...s,...(stock[s.warehouseId+'|'+s.materialId]||{})}))})),options.data?.currency||'');
 const elapsed=(()=>{try{return commitmentElapsed(metrics,commitSchedule.overlapHours,commitSchedule.hoursPerDay);}catch{return null;}})();
 const metricsFingerprint=JSON.stringify(metrics);
 useEffect(()=>{setAck(false);},[metricsFingerprint]);
 const scheduleInvalid=!elapsed||!commitSchedule.expectedStart||!commitSchedule.expectedEnd||commitSchedule.expectedEnd<commitSchedule.expectedStart||commitSchedule.overlapHours>0&&commitSchedule.overlapBasis.trim().length<10;
 const openCommit=()=>{const base=committedSchedule||commitmentDates;const overlap=Math.min(committedSchedule?.overlapHours||0,metrics.maxOverlapHours),capacity=committedSchedule?.hoursPerDay||8;setCommitSchedule({expectedStart:base?.expectedStart||commitmentDates?.expectedStart||'',expectedEnd:base?.expectedEnd||commitmentDates?.expectedEnd||'',overlapHours:overlap,hoursPerDay:capacity,overlapBasis:committedSchedule?.overlapBasis||''});setAck(false);setCommitError('');setCommitDialog(true);};
 const exportAssessment=async()=>{if(exporting||!registry.data||registry.loading||registry.error||!tasks.length)return;setExporting(true);setExportStatus('');try{const {buildAssessmentSummaryPdf}=await import('./assessmentSummaryPdf');const blob=await buildAssessmentSummaryPdf({code,equipmentId,context,tasks,data:registry.data,scope:assessmentSafetyScope(tasks,registry.data),currency:options.data?.currency,stock,state:commitCurrent?'Committed assessment':'Draft assessment preview',commitment:commitCurrent&&committedSchedule?.metrics?committedSchedule:undefined,gaps:taskProblems});const result=await saveReportFile(blob,'Assessment-'+code.replace(/[^a-zA-Z0-9_-]/g,'-')+'.pdf');setExportStatus(result==='saved'?'Assessment PDF saved.':result==='cancelled'?'Save cancelled.':'PDF download requested. Check Downloads.');}catch(e){setExportStatus(e instanceof Error?e.message:String(e));}finally{setExporting(false);}};
 const commitAssessment=async()=>{const problems=tasks.flatMap(t=>taskProblems(t));if(!ack||scheduleInvalid||pricesLoading||problems.length||draft||!tasks.length)return;setSaving(true);setCommitError('');setMessage('');try{const result=await callBackend<{committedAt:string}>('/api/org/mnt/wo/action',{code,action:'commit_task_assessment',tasks,acknowledged:true,commitment:{...commitSchedule,reviewedMetrics:metrics}});setCommitDialog(false);setCommittedSchedule({...commitSchedule,metrics,elapsedHours:elapsed?.elapsedHours});setCommittedAt(result.committedAt);setCommitSignature(JSON.stringify(tasks));setDirty(false);setSavedDraft(true);setMessage('Assessment committed. Submit for planning when ready.');}catch(e){setCommitError(e instanceof Error?e.message:'Unable to commit assessment.');}finally{setSaving(false);}};
 const save=async()=>{
  const problems=tasks.flatMap((t,i)=>taskProblems(t).map(x=>'Task '+(i+1)+' — '+x));
  if(problems.length){setMessage('Complete before saving: '+problems.slice(0,4).join('; ')+(problems.length>4?' …':''));return;}
  if(recordType==='wo'&&!commitCurrent){setMessage('Commit the reviewed assessment first.');return;}
  setSaving(true);setMessage('');try{
   await callBackend(recordType==='wo'?'/api/org/mnt/wo/action':'/api/org/mnt/wr/action',{code,action:recordType==='wo'?'submit_committed_assessment':'save_task_assessment',tasks,...(recordType==='wo'?{committedAt}:{})});
   setDirty(false);setSavedDraft(false);setCurrent(null);setMessage('Assessment submitted.');onSaved();
  }catch(e){setMessage(e instanceof Error?e.message:'Assessment could not be saved.');if(recordType==='wo'&&e instanceof Error&&/recommit|committed assessment is missing or has changed/i.test(e.message)){setCommitSignature('');setCommittedAt('');}}finally{setSaving(false);}
 };
 const openTask=(i:number)=>{setAck(false);setRegistryEditor(null);setRegistryError('');setCurrent(i);setStep(0);setMessage('');setAdding(false);setOpenService(null);setSpareWarehouse(tasks[i]?.spares.find(sp=>sp.warehouseId)?.warehouseId||'');};
 const warehouses=useLoad(()=>callBackend<{warehouses:Array<{id:string;name:string}>}>('/api/org/mnt/warehouse-spares/search',{mode:'warehouses'}),[]);
 const nextCode=()=>'ASSMTASK_'+(Math.max(0,...tasks.map(t=>Number(/^ASSMTASK_(\d+)$/.exec(t.code||'')?.[1]||0)))+1);
 const codeOf=(t:TaskAssessment,i:number)=>t.code||'ASSMTASK_'+(i+1);
 const adoptActivity=async(a:AssetActivitySummary)=>{
   if(adopting||!editable)return;
   setAdopting(a.activityCode);setActivityError('');
   try{
     const detail=await callBackend<AssetActivityDetail>('/api/org/mnt/assessment/activities',{code,activityCode:a.activityCode});
     const activity=detail.activity,source=activity.tasks||[];
     const subtasks=source.map(t=>String(t.name||t.title||t.label||t.action||t.taskName||'').trim());
     if(!subtasks.length||subtasks.some(x=>x.length<3||x.length>500))throw Error('Catalogue task descriptions are incomplete. Review the activity metadata.');
     const durations=source.map(t=>quarterHours(Number(t.estimatedDurationMinutes)||0));
     if(durations.some(x=>!Number.isFinite(x)||x<=0))throw Error('Catalogue task durations are incomplete.');
     const skillCodes=[...new Set([...(activity.requiredSkills||[]),...source.flatMap(t=>t.requiredSkills||[])])];
     const facts=libraryTaskFacts(source);
     const sourceLine=(detail.libraryVersion?'Engineering library '+detail.libraryVersion:'Asset catalogue '+detail.version)+' / '+a.activityCode+'; verify site-specific risks, controls and task requirements before submission.';
     setTasks(old=>[...old,{...seed(),code:nextCode(),title:activity.name||a.name,assetActivityReference:detail.assetActivityReference,description:subtasks.join('\n'),subtasks,subtaskDurations:durations,disciplineCode:a.disciplineCode||activity.primaryDisciplineCode||'',hours:durations.reduce((sum,x)=>sum+x,0),skillCodes,
      expectedOutcomes:[...new Set([...(activity.expectedEndState?[activity.expectedEndState]:[]),...facts.outcomes])].slice(0,12),instructions:(sourceLine+(facts.instructions?'\n\n'+facts.instructions:'')).slice(0,3000),
      ...(facts.tools?{tools:facts.tools}:{}),...(facts.machineStatus?{machineStatus:facts.machineStatus,lotoRequired:facts.lotoRequired,liveEquipment:facts.liveEquipment}:{}),...(facts.energySourceCodes?{energySourceCodes:facts.energySourceCodes}:{}),...(facts.permitCodes.length?{permitCodes:facts.permitCodes}:{}),persons:facts.persons}]);
     setDirty(true);setMessage('Activity adopted. Review task resources and safety before submission.');
   }catch(e){setActivityError(e instanceof Error?e.message:'Could not adopt activity.');}finally{setAdopting('');}
 };
 // Copies an activity of the same assembly from another maintenance subcategory as an additional local activity.
 // It carries no catalogue reference (the order's classification stays authoritative); its safety is assessed in the equipment register.
 const copyLibraryActivity=async(o:OtherLibraryActivity)=>{
   if(adopting||!editable)return;
   setAdopting('copy:'+o.activityCode);setActivityError('');
   try{
     const r=await callBackend<{copy:LibraryCopy}>('/api/org/mnt/assessment/activities',{code,copyActivityCode:o.activityCode});
     const c=r.copy,subtasks=c.tasks.map(t=>t.name.trim()),durations=c.tasks.map(t=>quarterHours(t.estimatedDurationMinutes||0));
     if(!subtasks.length||subtasks.some(x=>x.length<3||x.length>500)||durations.some(x=>!Number.isFinite(x)||x<=0))throw Error('Library task names or durations are incomplete for this activity.');
     const facts=libraryTaskFacts(c.tasks);
     setTasks(old=>[...old,{...seed(),code:nextCode(),title:c.name.slice(0,120),description:subtasks.join('\n'),subtasks,subtaskDurations:durations,hours:durations.reduce((n,x)=>n+x,0),
      expectedOutcomes:[...new Set([...(c.expectedEndState?[c.expectedEndState.slice(0,500)]:[]),...facts.outcomes])].slice(0,12),
      instructions:('Copied from engineering library activity '+c.activityCode+' ('+c.subcategoryCode+'); additional to the classified scope. Verify against site conditions.'+(facts.instructions?'\n\n'+facts.instructions:'')).slice(0,3000),
      ...(facts.tools?{tools:facts.tools}:{}),...(facts.machineStatus?{machineStatus:facts.machineStatus,lotoRequired:facts.lotoRequired,liveEquipment:facts.liveEquipment}:{}),...(facts.energySourceCodes?{energySourceCodes:facts.energySourceCodes}:{}),...(facts.permitCodes.length?{permitCodes:facts.permitCodes}:{}),persons:facts.persons}]);
     setDraft(null);setDirty(true);setMessage('Library activity copied as an additional activity. Review resources and complete its safety before submission.');
   }catch(e){setActivityError(e instanceof Error?e.message:'Could not copy the library activity.');}finally{setAdopting('');}
 };
 const otherLibrary=activities.data?.otherItems||[];
 const [otherQuery,setOtherQuery]=useState('');
 const otherShown=otherLibrary.filter(o=>!otherQuery.trim()||(o.name+' '+o.subcategoryCode+' '+o.subcategory).toLowerCase().includes(otherQuery.trim().toLowerCase()));
 // A new task starts with only its name and description; it is then opened to configure the five sections.
 const addTask=()=>{
   if(!editable||!draft)return;
   const title=draft.title.trim(),description=draft.description.trim();
   if(title.length<3||!draft.subtasks.length||draft.subtasks.some(x=>x.trim().length<3)){setMessage('Enter an activity name and tasks (at least 3 characters each).');return;}
   setTasks(old=>[...old,{...seed(),code:nextCode(),title,description,subtasks:draft.subtasks,...(draft.catalogueReference?{catalogueReference:draft.catalogueReference}:{})}]);
   setDraft(null);setDirty(true);setMessage('Activity added. Open it to add spares, services, people and safety, then save the assessment.');
 };
 // One location line for every assessment screen: asset — equipment › assembly. Same text the request and work order use.
 const locationLine=context?[context.asset,[context.equipment,context.assembly].filter(Boolean).join(' › ')].filter(Boolean).join(' — '):'';
 const exitMenu:MenuAction[]=editable&&recordType==='wo'&&onCancel?[{key:'exit',label:'Save & exit',icon:<LogOut className='h-4 w-4'/>,disabled:saving,onClick:()=>hasUnsaved?void saveDraft(true):onCancel()}]:[];
 const listMenu:MenuAction[]=editable&&recordType==='wo'?[{key:'draft',label:'Save draft',icon:<Save className='h-4 w-4'/>,disabled:saving||(!dirty&&!draft),onClick:()=>void saveDraft()},...exitMenu]:[];
 const allSafetyCurrent=reviewAll&&tasks.length>0&&tasks.every(canReuseSafety);
 const safetyReport=<SafetyReview tasks={tasks} data={registry.data} workCenterId={equipmentId} refreshKey={registryReload}/>;
 const safetySummary=allSafetyCurrent?<details className="rounded-xl border border-line bg-panel p-3">
  <summary className="min-h-11 cursor-pointer text-sm font-semibold text-ink">
   Saved safety assessments applied · View details
   {tasks.some(t=>!registry.data?.tasks.find(r=>r.taskId===t.registryTaskId)?.assessmentVerifiedAt)&&
    <span className="mt-1 block text-xs font-normal text-soft">Independent Safety verification pending</span>}
  </summary>
  {safetyReport}
 </details>:safetyReport;
 if(reviewAll&&editable&&recordType==='wo')return <div className='space-y-3'><div className='sticky top-0 z-10 rounded-xl border border-line bg-panel p-3'><Button variant='secondary' onClick={()=>{setReviewAll(false);setAck(false);}}>← All activities</Button><h2 className='mt-2 font-semibold'>Final assessment review</h2><Button variant='secondary' busy={exporting} disabled={exporting||!registry.data||registry.loading||!!registry.error||!tasks.length} onClick={()=>void exportAssessment()}>Download assessment summary PDF</Button>{exportStatus&&<p role='status' className='text-xs text-soft'>{exportStatus}</p>}</div>{message&&<Alert tone='info'>{message}</Alert>}<FinalAssessmentSummary tasks={tasks} options={options.data} stock={stock} problems={taskProblems}/>{safetySummary}<Card className='space-y-3'><h3 className='font-semibold'>Assessment commitment and planning handoff</h3><p className='text-sm text-soft'>The existing independent approval workflow remains applicable. Commitment is not authorization to execute.</p>{tasks.flatMap(t=>taskProblems(t).map(g=><p key={t.id+g} className='mems-warning rounded-lg px-2 py-1 text-sm'>{t.title}: {g}</p>))}<Button disabled={saving||commitCurrent||!tasks.length||tasks.some(t=>taskProblems(t).length>0)} onClick={openCommit}>{commitCurrent?'Assessment committed':'Commit assessment'}</Button>{commitCurrent&&<Button variant='secondary' disabled={saving} onClick={()=>{setCommitSignature('');setCommittedAt('');openCommit();}}>Review and recommit</Button>}{commitDialog&&<div className='fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-2' role='dialog' aria-modal='true' aria-label='Commit assessment'><div className='max-h-[94dvh] w-full max-w-xl overflow-y-auto rounded-2xl bg-panel p-4 shadow-xl space-y-3'><div className='flex items-center justify-between gap-2'><h2 className='text-lg font-semibold'>Commit assessment</h2><Button variant='secondary' disabled={saving} onClick={()=>setCommitDialog(false)}>Close</Button></div><p className='text-sm text-soft'>Review the resource load, time and visible costs before committing. Scheduling belongs to planning; commitment is not authorization to execute.</p><div className='grid grid-cols-2 gap-2'>{[['Internal man-hours',metrics.internalManHours],['External man-hours (known)',metrics.externalManHours],['Total known man-hours',metrics.totalManHours],['Sequential work hours',metrics.sequentialHours],['Expected concurrent / overlapped hours',commitSchedule.overlapHours],['Expected elapsed hours',elapsed?.elapsedHours??0]].map(([k,v])=><div className='rounded-xl border border-line p-3' key={k}><p className='text-xs text-soft'>{k}</p><b>{Number(v).toFixed(1)} h</b></div>)}</div><Field label='Expected overlap (hours)' type='number' min={0} max={metrics.maxOverlapHours} step={0.1} value={commitSchedule.overlapHours} onChange={e=>{setAck(false);setCommitSchedule(s=>({...s,overlapHours:Number(e.target.value)}));}}/><p className='text-xs text-soft'>Default: sequential. Only enter overlap where resources, task dependencies, and safety conditions allow concurrent work. Maximum mathematical overlap: {metrics.maxOverlapHours.toFixed(1)} h; planning must confirm feasibility.</p>{commitSchedule.overlapHours>0&&<Field label='Basis for concurrent work' value={commitSchedule.overlapBasis} onChange={e=>{setAck(false);setCommitSchedule(s=>({...s,overlapBasis:e.target.value}));}}/>}<Field label='Available execution hours per calendar day (estimate)' type='number' min={0.25} max={24} step={0.25} value={commitSchedule.hoursPerDay} onChange={e=>{setAck(false);setCommitSchedule(s=>({...s,hoursPerDay:Number(e.target.value)}));}}/>{metrics.unknownServiceTime>0&&<Alert tone='warn'>{metrics.unknownServiceTime} external service duration(s) not recorded; elapsed time is a known minimum.</Alert>}<h3 className='font-semibold'>Expected dates</h3><Alert tone='info'>{ASSESSMENT_EXPECTED_DATE_NOTICE}</Alert><div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>{(['expectedStart','expectedEnd'] as const).map(k=><Field key={k} label={k==='expectedStart'?'Expected start':'Expected end'} type='date' disabled={saving||!!commitmentDates?.expectedDatesLocked||!!committedSchedule?.expectedStart} value={commitSchedule[k]} onChange={e=>{setAck(false);setCommitSchedule(s=>({...s,[k]:e.target.value}));}}/>)}</div><p className='text-sm'>Estimated execution duration: {elapsed?.days??'—'} calendar day(s) at the selected daily capacity. Planning will determine the scheduled dates.</p><h3 className='font-semibold'>Visible indicative costs</h3><Button variant='secondary' busy={pricesLoading} disabled={saving||pricesLoading} onClick={()=>{setAck(false);setCommitError('');setPriceRefresh(v=>v+1);}}>Refresh cost estimates</Button>{metrics.knownCosts.map(c=><div key={c.currency} className='rounded-xl border border-line p-3 text-sm space-y-1'><b>{c.currency} {(c.spares+c.services+c.labour).toLocaleString(undefined,{maximumFractionDigits:2})}</b><p>Spares: {c.spares.toLocaleString()} · Services: {c.services.toLocaleString()} · Labour: {c.labour.toLocaleString()}</p></div>)}{!metrics.knownCosts.length&&<p className='text-sm text-soft'>No priced estimates available.</p>}<p className='text-xs text-soft'>{metrics.unpriced} unpriced spare/service lines; {metrics.unrated} tasks with unpriced internal labour. Costs do not include planning overhead. Daily capacity is an assumption, not a booked shift or holiday calendar.</p>{scheduleInvalid&&<Alert tone='warn'>Check expected dates, available hours and the reason for concurrent work.</Alert>}{commitError&&<Alert tone='error'>{commitError}</Alert>}<label className='flex items-start gap-2 rounded-xl border border-line p-3 text-sm'><input type='checkbox' checked={ack} disabled={saving} onChange={e=>setAck(e.target.checked)}/>I understand and accept the assessed resources, estimated time, expected dates, visible costs and outstanding price estimates.</label><Button busy={saving} disabled={!ack||scheduleInvalid||saving||pricesLoading||tasks.some(t=>taskProblems(t).length>0)} onClick={()=>void commitAssessment()}>Confirm and commit assessment</Button></div></div>}{commitCurrent&&<p className='rounded-lg border border-emerald-500 bg-emerald-500/10 p-3 text-sm text-emerald-700'>Committed assessment · {new Date(committedAt).toLocaleString()}</p>}<Button disabled={saving||!commitCurrent||tasks.some(t=>taskProblems(t).length>0)} onClick={()=>void save()}>Submit for planning</Button></Card></div>;
 const suggested=(editable&&recordType==='wo'&&!draft)?<Card className='space-y-2'><h3 className='font-semibold'>Suggested activities</h3><p className='text-xs text-soft'>Filtered to the confirmed assembly and maintenance subcategory. Most relevant to the confirmed solution first.</p>{activities.data?.assemblyName&&<p className='text-sm font-medium'><span className='text-xs font-normal text-muted'>Assembly: </span>{activities.data.assemblyName}</p>}{subcategoryName(activities.data?.subcategoryCode)&&<p className='text-sm font-medium'><span className='text-xs font-normal text-muted'>Maintenance subcategory: </span>{subcategoryName(activities.data?.subcategoryCode)}</p>}{activities.data?.solution&&<p className='text-sm font-medium'><span className='text-xs font-normal text-muted'>Confirmed solution: </span>{activities.data.solution}</p>}{activities.data?.solution&&!!activities.data.items.length&&activities.data.solutionNameMatch===false&&<Alert tone='warn'>No activity name matches the confirmed solution. Verify the selected assembly and scope before adopting an activity.</Alert>}{activities.loading&&<p className='text-sm text-soft'>Loading asset activities…</p>}{(activities.error||activityError)&&<Alert tone='error'>{activityError||String(activities.error)}</Alert>}{activities.data?.reason&&<p className='text-sm text-soft'>{activities.data.reason}</p>}{activities.data?.items.map(a=><button key={a.activityCode} type='button' disabled={!!adopting||tasks.some(t=>t.assetActivityReference?.activityCode===a.activityCode)} onClick={()=>void adoptActivity(a)} className='w-full rounded-xl border border-line p-3 text-left text-sm disabled:opacity-50'><b>{a.name}</b><p className='text-xs text-soft'>{a.activityCode} · {a.taskCount} tasks · {a.duration} min</p>{!!a.taskPreview?.length&&<ol className='mt-2 space-y-1 text-xs text-ink' aria-label='Catalogue tasks'>{a.taskPreview.map(t=><li key={t.sequence}>{t.sequence}. {t.name}{t.durationMinutes>0?' · '+t.durationMinutes+' min':''}</li>)}</ol>}<p className='mt-2 text-xs text-brand'>{tasks.some(t=>t.assetActivityReference?.activityCode===a.activityCode)?'Adopted':adopting===a.activityCode?'Adopting…':'Adopt activity'}</p></button>)}</Card>:null;
 if(current===null)return <div className='min-w-0 space-y-3'>
  <div data-assessment-header className='sticky top-0 z-10 -mx-1 min-w-0 space-y-2 rounded-2xl border border-line bg-panel/95 p-3 backdrop-blur'>
   <div className='flex min-w-0 items-center gap-2'>
    <div className='min-w-0 flex-1'>
     <h3 className='flex items-center gap-2 text-base font-semibold text-ink'><ClipboardList className='h-4 w-4 shrink-0 text-brand'/>Activities <span className='text-sm font-normal text-muted'>({tasks.length})</span></h3>
     {locationLine&&<p data-place-line title={locationLine} className='truncate text-xs text-muted'>{locationLine}</p>}
    </div>
    {dirty&&<WarnChip>Unsaved</WarnChip>}
    {listMenu.length>0&&<ActionMenu actions={listMenu}/>}
   </div>
   {(editable&&(!draft||tasks.length>0))&&<div className={'grid gap-2 '+(recordType==='wo'&&!draft&&tasks.length>0?'grid-cols-2':'grid-cols-1')}>
    {editable&&!draft&&<Button variant='secondary' onClick={()=>{setDraft({title:recordType==='wo'&&!tasks.length?(activities.data?.solution||'').slice(0,120):'',description:'',subtasks:[]});setMessage('');}}>+ Add activity</Button>}
    {editable&&tasks.length>0&&<Button busy={saving} disabled={saving||(recordType!=='wo'&&!dirty&&!savedDraft)||!!draft} onClick={()=>recordType==='wo'?(setAck(false),setReviewAll(true),setMessage('')):void save()}>{recordType==='wo'?'Review assessment':'Save assessment for review'}</Button>}
   </div>}
  </div>
  {message&&<Alert tone='info'>{message}</Alert>}
  {editable&&!draft&&recordType!=='wo'&&<GenericTaskPicker directSelect endpoint='/api/org/mnt/tasks/generic' context={{code}} onSelect={(t,releaseId)=>{const subtasks=t.subtasks.map(s=>s.name);setTasks(old=>[...old,{...seed(),code:nextCode(),title:t.name,description:subtasks.join('\n'),subtasks,subtaskDurations:t.subtasks.map(s=>quarterHours(Number(s.estimatedMinutes)||0)),expectedOutcomes:t.expectedOutcomes||[],catalogueReference:taskReference(t,releaseId),hours:t.durationMinutes/60,skillCodes:t.skillCodes,maintenanceTypeCode:t.primaryMaintenanceTypeCode,permitCodes:t.permitCodes,lotoRequired:t.classCodes.includes('AC03'),instructions:'Generic reference '+t.code+' v'+t.version+'; verify source and situational assessment.'}]);setDirty(true);setMessage('Generic task copied. Confirm roles, safety and applicable checkpoints before submission.')}} onNew={(family,releaseId)=>{setDraft({title:'',description:'',subtasks:[],catalogueReference:familyReference(family,releaseId)});setMessage('New local task under '+family.name+' ('+family.code+').')}}/>}
  {!tasks.length&&suggested}
  {draft&&<StepSection title={'New activity · '+nextCode()} hint='Review the proposed activity name and add its tasks in execution order.'>
   <div className='space-y-3'>
    <Field label='Activity name *' autoFocus maxLength={120} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})} placeholder='e.g. Replace drive-end bearing'/>
    <MntOrderedSteps label='Tasks' itemLabel='task' values={draft.subtasks} onChange={subtasks=>setDraft({...draft,subtasks,description:subtasks.join('\n')})}/>
    <div className='flex gap-2'>
     <Button disabled={draft.title.trim().length<3||!draft.subtasks.length||draft.subtasks.some(x=>x.trim().length<3)} onClick={addTask}>Save activity</Button>
     <Button variant='secondary' onClick={()=>setDraft(null)}>Cancel</Button>
    </div>
    {recordType==='wo'&&otherLibrary.length>0&&<details data-library-copy className='rounded-xl border border-line p-3'><summary className='flex min-h-9 cursor-pointer items-center text-sm text-soft'>Or copy another activity of this assembly from the engineering library ({otherLibrary.length})</summary>
     <p className='mt-2 text-xs text-soft'>Copies the library tasks, steps, outcomes, machine state and energy as an additional activity. Its safety is still completed in the equipment register.</p>
     <div className='mt-2'><Field label='Search library activities' value={otherQuery} onChange={e=>setOtherQuery(e.target.value)} placeholder='Name or subcategory'/></div>
     <div className='mt-2 max-h-80 space-y-1 overflow-y-auto overscroll-contain'>{otherShown.slice(0,60).map(o=><button type='button' key={o.activityCode} disabled={!!adopting} className='flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line bg-page p-2 text-left text-sm text-ink active:bg-panel disabled:opacity-60' onClick={()=>void copyLibraryActivity(o)}>
      <span className='min-w-0'><span className='block break-words font-medium'>{o.name}</span><span className='block text-xs text-soft'>{o.subcategoryCode} · {o.subcategory} · {o.taskCount} tasks · {o.duration} min</span></span>
      <span className='shrink-0 text-xs text-brand'>{adopting==='copy:'+o.activityCode?'Copying…':'Copy'}</span></button>)}
      {!otherShown.length&&<p className='text-sm text-soft'>No library activity matches.</p>}</div>
    </details>}
    {recordType!=='wo'&&library.data?.items.length?<details className='rounded-xl border border-line p-3'><summary className='flex min-h-9 cursor-pointer items-center text-sm text-soft'>Or reuse an approved equipment/assembly task ({library.data.items.length})</summary>
     <div className='mt-2 space-y-1'>{library.data.items.map(x=><button type='button' key={x.id} className='flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line bg-page p-2 text-left text-sm text-ink active:bg-panel' onClick={()=>{if(tasks.some(t=>t.id===x.id)){setMessage('Task already selected.');return;}setTasks(old=>[...old,{...x.task,id:x.id,code:nextCode(),templateStatus:'existing'}]);setDraft(null);setDirty(true);}}><span className='min-w-0 break-words'>{x.task.title||x.task.description}</span><span className='shrink-0 text-xs text-muted'>v{x.version}</span></button>)}</div>
    </details>:null}
   </div>
  </StepSection>}
  {!tasks.length&&!draft&&<div className='rounded-2xl border border-dashed border-line bg-panel px-4 py-8 text-center'>
   <p className='font-semibold text-ink'>No activities added yet</p>
   <p className='mt-1 text-sm text-muted'>{editable?'Adopt a suggested activity or add a local activity to start the assessment.':'The assessor has not saved any activities yet.'}</p>
  </div>}
  {tasks.length>0&&<p className='px-1 text-xs text-muted'>{editable?'Open an activity to review its tasks, spares, services, people, time, tools and safety.':'Open an activity to inspect the saved assessment (read-only).'}</p>}
  <div className='space-y-2'>{tasks.map((t,i)=>{const open=sectionIssues(t).flat().length;return <button key={t.id} type='button' onClick={()=>openTask(i)}
   className={'flex w-full min-w-0 items-start gap-3 rounded-2xl border p-3 text-left active:bg-page '+(open||taskProblems(t).length?'border-line bg-panel':'border-brand bg-brand/10')}>
    <span className={'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold '+(open?'mems-warning':'bg-brand/15 text-brand')}>{i+1}</span>
    <span className='min-w-0 flex-1'>
     <span className='block font-mono text-xs font-semibold tracking-wide text-brand'>{codeOf(t,i)}{t.templateStatus==='existing'?' · approved template':''}</span>
     <strong className='block break-words text-sm text-ink'>{t.title||t.description||'Untitled task'}</strong>
     <span className='mt-2 flex flex-wrap gap-1 text-xs text-soft'>
      <span className='inline-flex items-center gap-1 rounded-lg bg-page px-2 py-1'><Clock className='h-3 w-3'/>{t.hours||0}h</span>
      <span className='inline-flex items-center gap-1 rounded-lg bg-page px-2 py-1'><Users className='h-3 w-3'/>{t.persons||0}</span>
      <span className='inline-flex items-center gap-1 rounded-lg bg-page px-2 py-1'><Package className='h-3 w-3'/>{t.spares?.length||0} spares</span>
      <span className='inline-flex items-center gap-1 rounded-lg bg-page px-2 py-1'><Wrench className='h-3 w-3'/>{t.services?.length||0} services</span>
      {t.maintenanceTypeCode&&<span className='rounded-lg bg-brand/10 px-2 py-1 text-brand'>Strategy {t.maintenanceTypeCode}</span>}
      {t.lotoRequired&&<WarnChip icon={<ShieldAlert aria-hidden className='h-3 w-3 shrink-0'/>}>LOTO</WarnChip>}
      {editable&&open>0&&<WarnChip>{open} open</WarnChip>}
     </span>
    </span>
    <ChevronRight className='mt-2 h-5 w-5 shrink-0 text-muted' aria-hidden='true'/>
   </button>;})}</div>
  {tasks.length>0&&suggested}
 </div>;
 if(!editable)return <div className='min-w-0 space-y-3'>
   <button type='button' className='flex min-h-11 items-center text-sm text-brand' onClick={()=>setCurrent(null)}>← All activities</button>
   <ReviewAssessment tasks={[task]} options={options.data??undefined}/>
 </div>;
 const issues=sections.map(n=>n==='Review'?taskProblems(task):n==='Safety Review'?registryGaps(task):sectionIssues(task)[allSections.indexOf(n)]||[]);
 const activeSection=sections[step]||'Assessment setup';
 const reuseSafety=canReuseSafety(task);
 const safetyStep=recordType==='wo'&&activeSection==='Safety';
 const openSafety=(id:string)=>{setRegistryError('');setMessage('');setRegistryEditor(id);};
 const retryRegister=()=>{setMessage('');if(!equipmentId)options.reload();else setRegistryReload(n=>n+1);};
 const registerNotice=registry.error?<div className="space-y-2"><Alert tone="error">{registry.error}</Alert><Button variant="secondary" onClick={retryRegister}>Retry equipment safety</Button></div>:
  registry.loading?<p role="status">{loadingMessage}</p>:null;
 const pending=registered&&registry.data?.controlPrograms?.lotoReady?
  pendingEnergyDecisions(registered.classCodes[0],registry.data.energy,registered.energyPlan):[];
 const decisionPrompt=energyDecisionPrompt(pending);
 const otherIssues=safetyStep?issues[step]?.filter(g=>g!==decisionPrompt&&g!==registry.error&&g!==loadingMessage):issues[step];
 // The nested editor owns its own save. Do not display the parent draft
 // controls or the old saved gaps while the assessor is making changes.
 if(safetyStep&&registryEditor!==null&&equipmentId){
  if(task.assetActivityReference&&configuredSafety.loading)return <div className="space-y-2"><p role="status">Loading configured assembly safety…</p><Button variant="secondary" onClick={()=>setRegistryEditor(null)}>Back to Safety</Button></div>;
  return <EquipmentTasks key={registryEditor+':'+equipmentId} workCenterId={equipmentId} initialTaskId={registryEditor} assessmentCode={code} assemblySafety={configuredSafety.data?.assetActivityReference.activityCode===task.assetActivityReference?.activityCode?configuredSafety.data?.configuredSafety:undefined} initialName={task.title||task.description} initialSkills={task.skillCodes||[]} initialDuration={Math.max(1,Math.round(task.hours*60))} onBack={()=>{setRegistryEditor(null);setRegistryReload(n=>n+1)}} onSaved={taskId=>{
   patch({registryTaskId:taskId,registryVersion:undefined,registrySafety:undefined,risk:task.risk.filter(r=>!r.registryInherited&&(r.hazard||r.impact||r.controls))});
   setRegistryReload(n=>n+1);setRegistryEditor(null);
   setMessage('Task safety saved. Check the updated requirements below.');
  }}/>;
 }
 return <div className='min-w-0 space-y-3'>
   <div data-assessment-header className='sticky top-0 z-10 -mx-1 space-y-1.5 rounded-2xl border border-line bg-panel/95 p-2 backdrop-blur sm:p-3'>
    <div className='flex items-center gap-2'>
     <button type='button' aria-label='All tasks' className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-soft active:bg-page' onClick={()=>setCurrent(null)}>←</button>
     <div className='min-w-0 flex-1'>
      <p className='truncate text-xs text-muted'><span className='font-mono font-semibold text-brand'>{['Safety','Safety Review','Review'].includes(activeSection)?(registered?.displayCode||registered?.catalogueSource?.code||registered?.taskId||task.catalogueReference?.taskCode||codeOf(task,current)):codeOf(task,current)}</span>{locationLine&&<span data-place-line title={locationLine} className='hidden sm:inline'> · {locationLine}</span>}</p>
      <h3 className='truncate text-base font-semibold text-ink'>{task.title||'Configure task'}</h3>
     </div>
     {recordType==='wo'&&<Button variant='secondary' className='w-11 shrink-0 px-0 sm:w-auto sm:px-4' busy={saving} disabled={!dirty||saving} onClick={()=>void saveDraft()}>{!saving&&<Save aria-hidden className='h-4 w-4 sm:hidden'/>}<span className='sr-only sm:not-sr-only'>Save draft</span></Button>}
     <Button className='shrink-0' onClick={()=>{
      if(!(task.title||task.description).trim()||task.description.trim().length<3){setStep(sections.indexOf('Internal Task'));setMessage('Enter the task name and a work description before returning.');return;}
      const problems=taskProblems(task);
      if(problems.length){setMessage('Complete before returning: '+problems.slice(0,4).join('; ')+(problems.length>4?' …':''));return;}
      setMessage('');setCurrent(null);
     }}><span className='sm:hidden'>Done</span><span className='hidden sm:inline'>Done — back to activities</span></Button>
     {exitMenu.length>0&&<div className='hidden sm:block'><ActionMenu actions={exitMenu}/></div>}
    </div>
    <StepNav compact label='Task sections' current={String(step)} onChange={k=>setStep(Number(k))} steps={sections.map((name,i)=>({key:String(i),label:name,state:issues[i].length?'open':'done'}))} trailing={exitMenu.length>0?<ActionMenu actions={exitMenu}/>:undefined}/>
   </div>
   {message&&<Alert tone='info'>{message}</Alert>}
   {options.error&&equipmentId&&<div className="space-y-2"><Alert tone="error">Assessment details could not load. {options.error}</Alert><Button variant="secondary" onClick={options.reload}>Retry assessment details</Button></div>}
   {activeSection==='Assessment setup'&&<StepSection title='Assessment setup' hint='Select what this task requires. Resources and Safety are mandatory.'><div className='space-y-2'>{([['spares','Spares',task.spares.length],['services','External services / specialists',task.services.length],['tools','Tools',taskTools.length],['equipment','Equipment',taskEquipment.length]] as const).map(([k,label,n])=><label key={k} className='flex items-center gap-3 rounded-xl border border-line p-3 text-sm'><input type='checkbox' checked={setup[k]} disabled={n>0} onChange={e=>patch({assessmentSetup:{...setup,[k]:e.target.checked},...(k==='tools'&&!e.target.checked?{toolboxSufficient:undefined}:{})})}/><span>{label}{n>0?' · '+n+' recorded':''}</span></label>)}{['Resources','Safety'].map(n=><div key={n} className='flex items-center gap-3 rounded-xl border border-line p-3 text-sm'><input type='checkbox' checked disabled readOnly/>{n} · mandatory</div>)}<p className='text-xs text-soft'>Remove existing requirements before switching a section off.</p></div></StepSection>}
   {activeSection==='Internal Task'&&<StepSection title='Activity and tasks' hint='Define work performed by internal resources and its maintenance strategy.'>
    <div className='space-y-3'>
     {editable&&recordType!=='wo'&&<GenericTaskPicker directSelect endpoint='/api/org/mnt/tasks/generic' context={{code}} onSelect={(t,releaseId)=>{const subtasks=t.subtasks.map(s=>s.name);patch({title:t.name,subtasks,subtaskDurations:t.subtasks.map(s=>quarterHours(Number(s.estimatedMinutes)||0)),subtaskRoles:subtasks.map(()=>[]),internalRoleRequirements:[],internalRoles:[],description:subtasks.join('\n'),expectedOutcomes:t.expectedOutcomes||[],catalogueReference:taskReference(t,releaseId),hours:t.durationMinutes/60,skillCodes:t.skillCodes,permitCodes:[...new Set([...(task.permitCodes||[]),...t.permitCodes])],lotoRequired:task.lotoRequired||t.classCodes.includes('AC03')});}} onNew={(f,releaseId)=>patch({catalogueReference:familyReference(f,releaseId)})}/>} {task.catalogueReference&&<p className='text-xs text-soft'>Organization-local copy · {task.catalogueReference.familyCode}{task.catalogueReference.taskCode?' / '+task.catalogueReference.taskCode:''}</p>}
     <Field label='Activity name' value={task.title||''} onChange={e=>patch({title:e.target.value})}/><TaskCompetencies key={task.id} codes={task.skillCodes||[]} skills={options.data?.skills} onChange={skillCodes=>patch({skillCodes})}/>
     <div className='space-y-3'><b>Tasks and internal resources</b>{legacySteps(task.subtasks,task.description).map((step,i,steps)=>{const allocations=steps.map((_,j)=>task.subtaskRoles?.[j]||(!task.subtaskRoles&&j===0?task.internalRoleRequirements||[]:[]));const durations=steps.map((_,j)=>task.subtaskDurations?.[j]??task.subtaskRoles?.[j]?.[0]?.hours??Math.max(.25,task.hours/Math.max(1,steps.length)));const update=(ss:string[],rr:ResourceRole[][],dd=durations)=>{rr=rr.map((rows,j)=>rows.map(r=>({...r,hours:dd[j]})));patch({subtaskDurations:dd,subtasks:ss,description:ss.join('\n'),subtaskRoles:rr,internalRoleRequirements:aggregateRoles(rr.flat()),internalRoles:[]});};const move=(j:number)=>{const ss=[...steps],rr=[...allocations];[ss[i],ss[j]]=[ss[j],ss[i]];[rr[i],rr[j]]=[rr[j],rr[i]];const dd=[...durations];[dd[i],dd[j]]=[dd[j],dd[i]];update(ss,rr,dd);};return <div key={i} className='rounded-xl border border-line p-3 space-y-2'><TextArea label={(i+1)+'. Task'} rows={2} value={step} onChange={e=>update(steps.map((x,j)=>j===i?e.target.value:x),allocations)}/><Field label='Suggested duration (hours)' type='number' min={.25} step={.25} value={durations[i]} onChange={e=>update(steps,allocations,durations.map((x,j)=>j===i?Math.max(.25,Number(e.target.value)||.25):x))}/>{roleEditor(allocations[i],rows=>update(steps,allocations.map((x,j)=>j===i?rows:x)),durations[i])}<div className='flex gap-3'><button type='button' disabled={i===0} onClick={()=>move(i-1)}>↑ Up</button><button type='button' disabled={i===steps.length-1} onClick={()=>move(i+1)}>↓ Down</button><button type='button' onClick={()=>update(steps.filter((_,j)=>i!==j),allocations.filter((_,j)=>i!==j),durations.filter((_,j)=>i!==j))}>Remove</button></div></div>;})}<Button variant='secondary' onClick={()=>{const ss=legacySteps(task.subtasks,task.description);patch({subtasks:[...ss,''],subtaskDurations:[...ss.map((_,i)=>task.subtaskDurations?.[i]??task.subtaskRoles?.[i]?.[0]?.hours??1),1],subtaskRoles:[...ss.map((_,i)=>task.subtaskRoles?.[i]||(!task.subtaskRoles&&i===0?task.internalRoleRequirements||[]:[])),[]]});}}>+ Add task</Button></div><RequirementItems code={code} kind='deliverables' reference={task.catalogueReference} values={task.expectedOutcomes||[]} onChange={expectedOutcomes=>patch({expectedOutcomes})}/><div className='rounded-xl border border-line p-2'><p className='text-xs text-soft'>Assessment photos (optional)</p><Attachments code={code} files={task.attachments||[]} urls={urls} onChange={(files,u)=>{patch({attachments:files});setPhotoUrls(old=>({...old,...u}));}}/></div>
       <MntSelect label='Maintenance strategy for this task (Finance reporting)' hint='Override only when this task follows a different maintenance strategy. Changes require the existing assessment review.' disabled={breakIn} value={breakIn?'':task.maintenanceTypeCode||''} onChange={e=>{
         const type=options.data?.maintenanceTypes?.find(t=>t.code===e.target.value);
         patch({maintenanceTypeCode:type?.code||'',maintenanceTypeLabel:type?.label||''});
       }}>
         <option value=''>{breakIn?'Break-in Maintenance (inherited)':'Inherit the Work Order maintenance type'}</option>
         {!breakIn&&options.data?.maintenanceTypes?.map(t=><option key={t.code} value={t.code}>{t.code} · {t.label}</option>)}
       </MntSelect>
     {context&&<dl className='grid gap-2 rounded-xl border border-line bg-page p-3 text-sm sm:grid-cols-3'>
      {([['Asset',context.asset],['Assembly',context.assembly],['Equipment',context.equipment]] as const).map(([k,v])=><div key={k} className='min-w-0'><dt className='text-xs text-muted'>{k}</dt><dd className='break-words text-ink'>{v||'—'}</dd></div>)}
      <p className='text-xs text-muted sm:col-span-3'>Adopted from the work assessment.</p>
     </dl>}
    </div>
   </StepSection>}
   {activeSection==='Spares'&&<StepSection title='Spares for this task' hint='Choose the warehouse, then add each spare from stock, the material catalogue or as free text, with its quantity.'>
    <div className='space-y-3'>{recordType==='wo'&&<p className='text-xs text-soft'>Identify the required spares and quantities. Availability risk, lead times, reservation, procurement and scheduling are handled during planning.</p>}
     <MntSelect label='Warehouse (select first) *' value={spareWarehouse} onChange={e=>{setSpareWarehouse(e.target.value);setAdding(false);}}>
      <option value=''>Choose the warehouse</option>{warehouses.data?.warehouses.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</MntSelect>
     {task.spares.map((sp,i)=>{const problems=sp.source==='description'?freeTextProblems(sp,recordType!=='wo'):[];return <div key={sp.id} className='min-w-0 space-y-2 rounded-xl border border-line bg-page p-3'>
       <div className='flex items-start justify-between gap-2'>
        <p className='min-w-0 text-xs text-muted'><span className='mr-1 rounded bg-panel px-1.5 py-0.5 font-mono text-xs text-brand'>{i+1}</span>{SOURCE_LABEL[sp.source]||sp.source}</p>
        <button type='button' className='min-h-11 shrink-0 px-3 text-xs text-red-500' onClick={()=>patch({spares:task.spares.filter((_,j)=>j!==i)})}>Remove</button>
       </div>
       {sp.source==='description'?<>
        <Field label='Material name and technical description' value={sp.description} onChange={e=>patchSpare(i,{description:e.target.value})}/>
        <Field label='Intended function' value={sp.function||''} placeholder='What the part does on this equipment' onChange={e=>patchSpare(i,{function:e.target.value})}/>
        <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
         <Field label='Category (if known)' value={sp.categoryCode||''} onChange={e=>patchSpare(i,{categoryCode:e.target.value})}/>
         <Field label='Subcategory (if known)' value={sp.subcategoryCode||''} onChange={e=>patchSpare(i,{subcategoryCode:e.target.value})}/>
        </div>
        <TextArea label='Detailed specifications and attributes' rows={3} value={sp.specifications||''} placeholder='Dimensions, material, rating, part or drawing number…' onChange={e=>patchSpare(i,{specifications:e.target.value})}/>
       </>:<p className='break-words text-sm font-medium text-ink'>{sp.description}{sp.source==='catalog'&&sp.attributes&&Object.keys(sp.attributes).length>0&&<span className='block text-xs font-normal text-muted'>{Object.entries(sp.attributes).map(([k,v])=>k+': '+v).join(' · ')}</span>}<span className='block text-xs font-normal text-muted'>{(()=>{const wh=warehouses.data?.warehouses.find(w=>w.id===sp.warehouseId)?.name||sp.warehouseId;return sp.source==='catalog'?'Catalogue '+sp.catalogCode+' · new material, approved before purchase'+(wh?' · for '+wh:''):sp.source==='material'?'Registered material · purchased for '+(wh||'a warehouse the planner chooses'):(wh||'Warehouse')+' · reserved by the planner';})()}</span></p>}
       {(!sp.materialId||!sp.warehouseId)&&<p className='rounded-lg border border-line p-2 text-xs text-soft'>Stock not verified for this material and warehouse.</p>}{sp.materialId&&sp.warehouseId&&(()=>{const q=stock[sp.warehouseId+'|'+sp.materialId];return <div className='grid grid-cols-2 gap-2 text-sm'><div className='rounded-lg border border-line p-2'><p className='text-xs text-soft'>Physical stock</p><b>{q?.stockVerified?q.physical??'—':'Unverified'}</b></div><div className='rounded-lg border border-line p-2'><p className='text-xs text-soft'>Available / issuable</p><b>{q?.stockVerified?q.available??'—':'Unverified'}</b></div></div>;})()}
       <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
        <Field label='Quantity' type='number' inputMode='decimal' min='0.001' step='any' value={sp.qty} onChange={e=>patchSpare(i,{qty:Number(e.target.value)})}/>
        {sp.source==='warehouse'||sp.source==='material'?<Field label='Unit of measure' value={unitLabel(sp.uom)} readOnly/>:<UnitOfMeasureSelect value={sp.uom} onChange={v=>patchSpare(i,{uom:v})}/>}
        {recordType!=='wo'&&<Field label='Required by' type='date' value={sp.requiredDate||''} min={new Date().toISOString().slice(0,10)} onChange={e=>patchSpare(i,{requiredDate:e.target.value})}/>}
       </div>
       {(()=>{const q=stock[sp.warehouseId+'|'+sp.materialId],cost=q?.estimateUnitPrice;return <p className='rounded-lg border border-line p-2 text-xs text-soft'>{cost!=null?<><span>Configured unit price: {q.estimateCurrency} {cost.toLocaleString(undefined,{maximumFractionDigits:2})} / {unitLabel(q.estimatePurchaseUom||'')}</span><br/>{q.estimateUomMatches?<b>Estimated total: {q.estimateCurrency} {(cost*sp.qty).toLocaleString(undefined,{maximumFractionDigits:2})}</b>:<b>Stock and purchase units differ. Total requires a verified conversion.</b>}<br/>Indicative procurement master price; not a quotation.</>:'Configured unit price unavailable'}</p>;})()}
       {recordType!=='wo'&&sp.photoPath&&<a className='text-sm text-brand underline' href={urls[sp.photoPath]||'#'} target='_blank' rel='noreferrer noopener'>View attached photo</a>}
       {recordType!=='wo'&&<Attachments code={code} files={sp.attachments||[]} urls={urls} onChange={(files,u)=>{patchSpare(i,{attachments:files});setPhotoUrls(old=>({...old,...u}));}}/>}
       {problems.length>0&&<p className='mems-warning rounded-lg px-2 py-1 text-xs'>Still needed: {problems.join(', ')}.</p>}
     </div>;})}
     {adding&&spareWarehouse?<AddSpare code={code} warehouseId={spareWarehouse} warehouseName={warehouses.data?.warehouses.find(w=>w.id===spareWarehouse)?.name||spareWarehouse} onClose={()=>setAdding(false)} onAdd={x=>{addSpare({...newSpare(),...x});setAdding(false);setMessage('Spare added. Add more from the warehouse, the catalogue or free text.');}}/>
      :<Button variant='secondary' disabled={!spareWarehouse} onClick={()=>{setAdding(true);setMessage('');}}>+ Add spare</Button>}
    </div>
   </StepSection>}
   {activeSection==='Services'&&<><StepSection title='External services for this task' hint='Define technical scope, resource load, competencies and acceptance. Commercial sourcing and execution dates are set in planning.'>
    <div className='space-y-2'>
     {task.services.map((sv,i)=>{const problems=serviceProblems(sv);const editing=openService===i;return <div key={sv.id} className='min-w-0 space-y-2 rounded-xl border border-line bg-page p-3'>
       <button type='button' className='flex min-h-11 w-full items-start justify-between gap-2 text-left' onClick={()=>setOpenService(editing?null:i)} aria-expanded={editing}>
        <span className='min-w-0'><span className='block break-words text-sm font-medium text-ink'>{sv.description||'New service'}</span>
         <span className={'block text-xs '+(problems.length?'font-medium text-ink':'text-muted')}>{problems.length?'Incomplete: '+problems.slice(0,3).join(', '):'Technical requirements complete'}</span></span>
        <span className='shrink-0 text-lg text-muted' aria-hidden='true'>{editing?'−':'+'}</span>
       </button>
       {editing&&<ServiceEditor code={code} value={sv} skills={options.data?.skills||[]} hierarchy={options.data?.serviceHierarchy} urls={urls} onUrls={u=>setPhotoUrls(old=>({...old,...u}))} onChange={next=>patch({services:task.services.map((x,j)=>j===i?next as Service:x)})}/>}
       {editing&&<button type='button' className='min-h-11 px-2 text-xs text-red-500' onClick={()=>{patch({services:task.services.filter((_,j)=>j!==i)});setOpenService(null);}}>Remove service</button>}
     </div>;})}
     <Button variant='secondary' onClick={()=>{patch({services:[...task.services,newService() as Service]});setOpenService(task.services.length);}}>+ Add external service</Button>
    </div>
   </StepSection></>}
   {activeSection==='Resources'&&<>
    <StepSection title='Resources' hint='Internal work group execution job roles, headcount and time only. Named people are allocated during planning.'>
     <div className='space-y-3'>
      <p className='text-sm font-medium'>Internal execution roles</p>
       {directRoles(task).map(r=>{const breakdown=legacySteps(task.subtasks,task.description).flatMap((name,i)=>(task.subtaskRoles?.[i]||[]).filter(x=>x.roleCode===r.roleCode).map(x=>({name,i,...x})));return <details key={r.roleCode} className='rounded-xl border border-line bg-page p-3'><summary className='cursor-pointer min-h-11 list-none'><div className='flex items-center justify-between gap-2'><b className='min-w-0 break-words'>{r.roleLabel||r.roleCode}</b><ChevronRight className='h-5 w-5 shrink-0'/></div><div className='mt-2 flex flex-wrap gap-3 text-sm text-soft'><span>Peak: {r.persons} {r.persons===1?'person':'people'}</span><span className='font-semibold tabular-nums'>{formatHours(r.persons*r.hours)} person-hours</span></div></summary><div className='mt-2 space-y-2 border-t border-line pt-2'>{breakdown.length?breakdown.map(x=><div key={x.i} className='rounded-lg border border-line p-2 text-sm'><p className='font-medium break-words'>{x.i+1}. {x.name}</p><p className='text-xs text-soft'>{x.persons} × {formatHours(x.hours)} h · {formatHours(x.persons*x.hours)} person-hours</p></div>):<p className='text-sm text-soft'>Legacy role allocation — align to subtasks in Internal Task.</p>}</div></details>})}
       {!directRoles(task).length&&<p className='text-sm text-soft'>Assign execution roles in Internal Task. External resources are recorded under Services.</p>}
       <Button variant='secondary' onClick={()=>setStep(sections.indexOf('Internal Task'))}>Edit subtask resources</Button>
      <p className='text-xs text-soft'>Internal labour: {formatHours(directRoles(task).reduce((n,r)=>n+r.persons*r.hours,0))} person-hours. Additional overhead and named personnel are allocated during planning.</p>
     </div>
    </StepSection>
   </>}
   {activeSection==='Tools'&&<StepSection title='Tools' hint='Confirm the assigned toolbox or specify additional tools.'><MntSelect label='Is the assigned toolbox sufficient?' value={task.toolboxSufficient===undefined?'':String(task.toolboxSufficient)} onChange={e=>patch({toolboxSufficient:e.target.value===''?undefined:e.target.value==='true',assessmentSetup:setup})}><option value=''>Choose</option><option value='true'>Yes — toolbox sufficient</option><option value='false'>No — additional tools required</option></MntSelect>{(task.toolboxSufficient!==true||taskTools.length>0)&&<MntAssetResourceRequirements kind='Tools' code={code} values={taskTools} onChange={v=>patch({toolRequirements:[...v,...taskEquipment],assessmentSetup:setup})}/>}</StepSection>}
   {activeSection==='Equipment'&&<StepSection title='Equipment' hint='Select required equipment from the asset catalogue or identify registered equipment.'><MntAssetResourceRequirements kind='Equipment' code={code} values={taskEquipment} onChange={v=>patch({toolRequirements:[...taskTools,...v],assessmentSetup:setup})}/></StepSection>}
   {activeSection==='Safety'&&safetyBypass.applies&&<Alert tone='error'>Test-mode safety bypass is on: equipment task safety is not required to save this assessment. The bypass is recorded on the task and audited; it is not valid for real work.</Alert>}
   {activeSection==='Safety'&&recordType==='wo'&&<StepSection title='Equipment task safety' hint={registered||registerNotice?'':'Select the matching task or add it to the register.'}>
    {registerNotice||<>{registryError&&<Alert tone='error'>{registryError}</Alert>}<div className='space-y-3'>{registered?<Card className={'space-y-2 '+(registryReady(task)?'border-emerald-500 bg-emerald-500/10':'')}><b>{registered.displayCode||registered.catalogueSource?.code||registered.taskId} · {registered.name}</b><p className={'text-sm font-semibold '+(registryReady(task)?'text-brand':'text-ink')}>{registryReady(task)?'Equipment safety assessment complete · '+(registered.assessmentVerifiedAt?'Safety verified':'Pending Safety verification'):registered.status==='energy_register_incomplete'?'Task safety assessment pending':registered.status.replaceAll('_',' ')+' · safety assessment pending'}</p><p className='text-xs text-soft'>{registered.classCodes.map(c=>c+' · '+(registry.data?.classes.find(x=>x.code===c)?.label||c)).join(' / ')} · {registered.permitCodes.length} {registered.permitCodes.length===1?'permit':'permits'} · {registered.safetyDeviceIds?.length||0} additional safety {registered.safetyDeviceIds?.length===1?'device':'devices'}</p>
     {registry.data&&<TaskEnergySummary data={registry.data} task={registered}/>}
     {!matchRegistry(task,registered)&&<Alert tone='warn'>Task name or catalogue revision differs from the equipment definition. Align the task identity.</Alert>}{pending.length>0?<div className="space-y-2 rounded-xl border border-line bg-page p-3">
      <p className="font-semibold">Task decision needed</p>
      <p className="break-words text-sm">{pending[0].tag} is documented in the equipment register. {registry.data?.canEdit?'Review how this point applies to the task and save the decision.':'Ask an authorized Safety assessor to record the decision for this task.'}</p>
      <Button className="w-full min-w-0" onClick={()=>openSafety(registered.taskId)}><span className="truncate">{registry.data?.canEdit?'Review':'View'} {pending[0].tag||pending[0].label}</span><ChevronRight size={16} aria-hidden/></Button>
     </div>:<Button variant='secondary' onClick={()=>openSafety(registered.taskId)}>{registryReady(task)?'Review / enrich task safety':registry.data?.canEdit?'Complete safety assessment':'View safety assessment'}</Button>}<div className='rounded-lg border border-line p-2 text-sm'><b>{registered.assessmentVerifiedAt?'Safety verification complete':'Safety verification pending'}</b><p className='text-xs text-soft'>Independent Safety review is separate from assessment completion. Not authorization to execute.</p></div><p className='text-xs text-soft'>Task safety revision {registered.version}</p><Button variant='secondary' onClick={()=>patch({registryTaskId:undefined,registryVersion:undefined,registrySafety:undefined,risk:task.risk.filter(r=>!r.registryInherited)})}>Change registry task</Button></Card>:<><p className='font-medium'>Add equipment task</p>{registry.data?.tasks.filter(r=>registryCandidate(task,r)).map(r=><button key={r.taskId} type='button' className='block w-full rounded-xl border border-line p-3 text-left' onClick={()=>{patch({registryTaskId:r.taskId,registryVersion:r.version,registrySafety:undefined,risk:task.risk.filter(x=>!x.registryInherited)});if(!(r.assessmentCompletedAt||r.assessmentVerifiedAt)||!r.devicesReviewed||!matchRegistry(task,r))setRegistryEditor(r.taskId)}}><b>{r.displayCode||r.catalogueSource?.code||r.taskId} · {r.name}</b><p className='text-xs text-soft'>{(r.assessmentCompletedAt||r.assessmentVerifiedAt)?'Safety assessment complete':r.status.replaceAll('_',' ')}</p></button>)}{!registry.data?.tasks.some(r=>registryCandidate(task,r))&&<Alert tone='warn'>No matching equipment task was found. Add it to the registry before completing safety.</Alert>}{registry.data?.canCreate&&<Button busy={registryBusy} onClick={async()=>{if(task.catalogueReference?.taskCode){setRegistryBusy(true);setRegistryError('');try{const r=await callBackend<{taskId:string}>('/api/org/saf/equipment-tasks/adopt',{workCenterId:equipmentId,assessmentCode:code,releaseId:task.catalogueReference.releaseId,taskCode:task.catalogueReference.taskCode});patch({registryTaskId:r.taskId,registryVersion:undefined});setRegistryReload(n=>n+1);setRegistryEditor(r.taskId);}catch(e){setRegistryError((e as Error).message)}finally{setRegistryBusy(false)}}else setRegistryEditor('new')}}>+ Add task to equipment registry</Button>}{!registry.data?.canCreate&&<p className='text-xs text-soft'>An authorized equipment task assessor must add missing tasks.</p>}</>}</div></>}</StepSection>}
   {activeSection==='Safety'&&recordType==='wo'&&task.assetActivityReference&&<Card className='space-y-2'><h3 className='font-semibold'>Configured assembly safety</h3>{configuredSafety.loading&&<p className='text-xs text-soft'>Loading the activity's safety configuration…</p>}{configuredSafety.error&&<Alert tone='error'>{String(configuredSafety.error)}</Alert>}{configuredSafety.data?.configuredSafety&&<><p className='text-xs text-soft'>Revision {configuredSafety.data.configuredSafety.revision} · {configuredSafety.data.configuredSafety.tasks.length} configured tasks. Open the equipment safety editor to adopt and review these proposals.</p>{configuredSafety.data.configuredSafety.tasks.map(t=><div key={t.id} className='rounded-lg border border-line p-2 text-sm'><b>{t.name}</b><p>{t.decisionTree?.draftReview?.proposedClassCode||t.decisionTree?.recommendedClassCode||'Review required'} · {t.risks.length} risk records</p></div>)}</>}</Card>}
   {activeSection==='Safety'&&recordType==='wo'&&registryReady(task)&&registryEditor===null&&task.risk.some(r=>!r.registryInherited&&(r.hazard||r.impact||r.controls))&&<Card className='space-y-2'><h3 className='font-semibold'>Previously recorded work risks</h3><p className='text-xs text-soft'>Retained from older assessments. Review reusable findings in the shared equipment Safety editor before removing duplicate records here.</p>{task.risk.map((r,i)=>!r.registryInherited&&(r.hazard||r.impact||r.controls)?<div key={i} className='rounded-lg border border-line p-2 text-sm'><p>{r.hazard} · {r.impact}</p><p>{r.controls}</p><button type='button' className='min-h-11 text-brand' onClick={()=>{if(window.confirm('Confirm this risk has been reviewed and transferred to the shared Safety assessment before removing the old duplicate.'))patch({risk:task.risk.filter((_,j)=>i!==j)})}}>Remove after review and transfer</button></div>:null)}</Card>}
   {activeSection==='Safety'&&recordType!=='wo'&&<>
    <StepSection title='Machine status during execution' hint='Sets isolation or live work, and adds the required permits and hazards automatically.'>
     <div role='radiogroup' aria-label='Machine status during execution' className='grid gap-2 sm:grid-cols-2'>
      {MACHINE_STATUS.filter(([value])=>!options.data?.machineStatuses||options.data.machineStatuses.some(x=>x.code===value)).map(([value,defaultTitle,defaultDetail])=>{const master=options.data?.machineStatuses?.find(x=>x.code===value);const title=master?.label||defaultTitle,detail=master?.description||defaultDetail;const on=machineOf(task)===value;return <button key={value} type='button' role='radio' aria-checked={on} onClick={()=>setMachine(value)}
        className={'min-h-16 rounded-xl border p-3 text-left '+(on?'border-brand bg-brand/10':'border-line bg-page')}>
        <span className='block text-sm font-semibold text-ink'>{title}</span><span className='mt-0.5 block text-xs text-soft'>{detail}</span></button>;})}
     </div>
     <div className='mt-2 space-y-2'>
      {options.data?.machineStatuses&&!options.data.machineStatuses.some(x=>x.code===machineOf(task))&&<Alert tone='error'>The current machine status is disabled by organization Safety. Select an adopted status before saving.</Alert>}
      {task.lotoRequired&&<div className='space-y-2 rounded-xl border border-line border-l-4 border-l-amber-500 bg-page p-3'>
        <p className='text-sm font-semibold text-ink'>LOTO: hazardous energy sources to isolate (SAF master)</p>
        <SearchField label='Filter SAF energy sources (optional)' placeholder='Filter SAF energy sources (optional)' value={energySearch} onChange={e=>setEnergySearch(e.target.value)}/>
        {categories(options.data?.hazardousEnergy||[]).map(cat=><div key={cat}>
         <p className='mt-3 text-xs font-semibold uppercase tracking-wide text-brand'>{cat}</p>
         <div className='mt-1 grid gap-1.5 sm:grid-cols-2'>{options.data?.hazardousEnergy.filter(x=>(x.category||'Other')===cat&&(x.label.toLowerCase().includes(energySearch.toLowerCase())||x.code.toLowerCase().includes(energySearch.toLowerCase()))).map(x=><ChoiceChip key={x.code} checked={(task.energySourceCodes||[]).includes(x.code)} onToggle={()=>toggleEnergy(x.code,!(task.energySourceCodes||[]).includes(x.code))}>{x.label}</ChoiceChip>)}</div>
        </div>)}
        {options.data?.hazardousEnergy.length===0&&<Alert tone='error'>No hazardous energy sources adopted in organization Safety. Contact your Safety administrator.</Alert>}
       </div>}
      {task.liveEquipment&&<p className='mems-warning rounded-xl p-3 text-sm'>Live work requires an independent hazard assessment and SAF-authorized live-work permit. Confirm controls before execution.</p>}
     </div>
    </StepSection>
    <StepSection title={'Permits ('+(task.permitCodes?.length||0)+' selected)'} hint='From the SAF permit master. Permits required by LOTO or live work are locked on.'>
     <SearchField label='Filter permits' placeholder='Filter permits' value={permitSearch} onChange={e=>setPermitSearch(e.target.value)}/>
     <div className='mt-2 max-h-64 space-y-1.5 overflow-y-auto overscroll-contain'>{options.data?.safetyPermits.filter(x=>x.label.toLowerCase().includes(permitSearch.toLowerCase())||x.category.toLowerCase().includes(permitSearch.toLowerCase())).map(x=>{
      const locked=(task.lotoRequired&&x.code===permitFor(/loto|lock.?out|isolation/i))||(task.liveEquipment&&x.code===permitFor(/live/i));
      const on=(task.permitCodes||[]).includes(x.code);
      return <ChoiceChip key={x.code} checked={on} onToggle={()=>{if(locked)return;patch({permitCodes:on?(task.permitCodes||[]).filter(code=>code!==x.code):[...(task.permitCodes||[]),x.code]});}}>{x.label}{locked?' (required)':''}</ChoiceChip>;
     })}</div>
    </StepSection>
    <StepSection title='Task hazards and mitigation (SAF risk matrix)' hint='Adopted SAF master hazards and impacts are offered as suggestions. Assess actual hazards and complete controls and ratings before saving.'>
     <datalist id='saf-task-hazards'>{options.data?.safetyHazards?.map(x=><option key={x.code} value={x.label}/>)}</datalist><datalist id='saf-task-impacts'>{options.data?.safetyImpacts?.map(x=><option key={x.code} value={x.label}/>)}</datalist>
     <div className='space-y-2'>
      {task.risk.map((risk,i)=><div key={i} className='space-y-2 rounded-xl border border-line bg-page p-3'>
        <Field label='Hazard' list='saf-task-hazards' value={risk.hazard} readOnly={!!risk.energyCode} onChange={e=>patch({risk:task.risk.map((x,j)=>i===j?{...x,hazard:e.target.value}:x)})}/>
        <Field label='Potential impact' list='saf-task-impacts' value={risk.impact} onChange={e=>patch({risk:task.risk.map((x,j)=>i===j?{...x,impact:e.target.value}:x)})}/>
        <TextArea label='Mitigations' rows={2} value={risk.controls} onChange={e=>patch({risk:task.risk.map((x,j)=>i===j?{...x,controls:e.target.value}:x)})}/>
        {(['beforeRatings','afterRatings'] as const).map(kind=><div key={kind}>
         <p className='text-xs font-semibold text-ink'>{kind==='beforeRatings'?'Before mitigation':'After mitigation'}</p>
         <div className='grid grid-cols-2 gap-2'>{options.data?.riskMatrix?.factors.filter(x=>x.enabled).map(f=><div key={f.code} className={label}>{f.label}
          <MntSelect label={f.label} hideLabel value={risk[kind]?.[f.code]||''} onChange={e=>patch({risk:task.risk.map((x,j)=>i===j?{...x,[kind]:{...(x[kind]||{}),[f.code]:Number(e.target.value)||0}}:x)})}>
           <option value=''>Choose</option>{Array.from({length:f.max},(_,n)=><option key={n+1} value={n+1}>{n+1}</option>)}</MntSelect></div>)}</div></div>)}
        {!risk.energyCode&&task.risk.length>1&&<button type='button' className='min-h-11 px-2 text-xs text-red-500' onClick={()=>patch({risk:task.risk.filter((_,j)=>j!==i)})}>Remove hazard</button>}
       </div>)}
      <Button variant='secondary' onClick={()=>patch({risk:[...task.risk,newRisk()]})}>+ Add activity hazard</Button>
     </div>
    </StepSection>
   </>}
   {activeSection==='Safety Review'&&(registerNotice||<SafetyReview tasks={[task]} data={registry.data} workCenterId={equipmentId} refreshKey={registryReload}/>)}{activeSection==='Review'&&<>{reuseSafety&&<Card className="space-y-2">
    <p className="text-sm font-semibold">Saved safety assessment applied · Revision {registered?.version}</p>
    {!registered?.assessmentVerifiedAt&&<p className="text-xs text-soft">Independent Safety verification pending</p>}
    <Button variant="secondary" onClick={()=>setStep(sections.indexOf('Safety'))}>View or edit safety</Button>
   </Card>}<FinalAssessmentSummary tasks={[task]} options={options.data} stock={stock} problems={taskProblems}/><Button disabled={taskProblems(task).length>0} onClick={()=>{setCurrent(null);setReviewAll(true);setAck(false);}}>Review all tasks and commit</Button></>}
   <OpenItems issues={otherIssues||[]}/>
   <div className='grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2' role='group' aria-label='Task assessment navigation'>
     <Button type='button' variant='secondary' className='justify-self-start' disabled={step===0} onClick={()=>setStep(i=>assessmentSectionStep(sections,i,-1,reuseSafety))}>Back</Button>
     <Button type='button' variant='danger' className='min-w-11' aria-label='Delete task' title='Delete task' onClick={()=>{setDirty(true);setTasks(old=>old.filter((_,i)=>i!==current));setCurrent(null);}}><Trash2 className='h-5 w-5' aria-hidden='true'/></Button>
     <Button type='button' variant='secondary' className='justify-self-end' disabled={step===sections.length-1} onClick={()=>setStep(i=>assessmentSectionStep(sections,i,1,reuseSafety))}>Next</Button>
   </div>
  </div>;
}
