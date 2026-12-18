import {useState} from 'react';
import {ArrowLeft,Boxes,ClipboardList,Database,GitMerge,Wrench} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {Card,Badge,Button,Spinner,useLoad} from './kit';
import {Alert} from '../components/ui';
import RichTable,{type Column} from '../components/RichTable';
import AssetToolReconciliation from './AssetToolReconciliation';

// Read-only MEMS Admin view of the merged Asset Engineering Library: the asset dictionary (classes, attributes and
// mapped assemblies), the candidate assemblies merged from the earlier V3 catalogue with their activities and tasks,
// the tools reconciliation and the status of the one-time migration. Data is served from the active verified release.

type Row=Record<string,any>;
type Tab='classes'|'candidates'|'tools'|'migration';
const API='/api/admin/asset/engineering/';
const call=<T,>(p:string,b:Record<string,unknown>={})=>callBackend<T>(API+p,b);
const codeCell=(c:string)=><span className='font-mono text-xs text-soft'>{c}</span>;
const MODE:Record<string,string>={assemblies:'Assemblies',whole_asset:'Whole asset',specialist:'Specialist review'};
const TABS:Array<{key:Tab;label:string;icon:typeof Boxes}>=[{key:'classes',label:'Asset classes',icon:Database},{key:'candidates',label:'Candidate assemblies',icon:Boxes},{key:'tools',label:'Tools reconciliation',icon:Wrench},{key:'migration',label:'Migration',icon:GitMerge}];

export default function AssetLibraryDictionary(){
 const [tab,setTab]=useState<Tab>('classes');
 const [cls,setCls]=useState('');
 const [cand,setCand]=useState('');
 if(tab==='tools')return <AssetToolReconciliation onBack={()=>setTab('classes')}/>;
 if(cls)return <ClassDetail code={cls} onBack={()=>setCls('')} openCandidate={c=>{setCls('');setTab('candidates');setCand(c);}}/>;
 if(cand)return <CandidateDetail code={cand} onBack={()=>setCand('')}/>;
 return <div className='flex min-h-0 flex-col gap-3'>
  <details className='rounded-xl border border-line px-3 text-sm'>
   <summary className='min-h-11 cursor-pointer py-3 font-semibold text-ink'>Asset catalogue · Engineering library</summary>
   <p className='pb-3 text-soft'>One reference for asset classes, attributes, assemblies, activities, tasks and task safety. Classes and candidate assemblies were merged from the earlier V3 catalogue without loss; authored assemblies are edited in AST · Engineering library. Changes come from GitHub and are approved before they apply.</p>
  </details>
  <div className='sticky top-0 z-10 flex gap-2 overflow-x-auto bg-page py-1' role='tablist'>{TABS.map(t=><button key={t.key} role='tab' aria-selected={tab===t.key} type='button' onClick={()=>setTab(t.key)} className={'flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-semibold '+(tab===t.key?'bg-brand text-onbrand':'border border-line text-soft')}><t.icon className='h-4 w-4'/>{t.label}</button>)}</div>
  {tab==='classes'&&<Classes open={setCls}/>}
  {tab==='candidates'&&<Candidates open={setCand}/>}
  {tab==='migration'&&<Migration/>}
 </div>;
}

function Classes({open}:{open:(c:string)=>void}){
 const d=useLoad(()=>call<{libraryVersion:string;classes:Row[];summary:Row}>('classes'),[]);
 const cols:Column<Row>[]=[{key:'code',label:'Code',value:r=>r.code,render:r=>codeCell(r.code)},{key:'name',label:'Asset class',value:r=>r.name},{key:'group',label:'Group',value:r=>r.group},{key:'category',label:'Category',value:r=>r.category},{key:'subcategory',label:'Subcategory',value:r=>r.subcategory},
  {key:'mode',label:'Maintained by',value:r=>MODE[r.maintenanceMode]||'',render:r=><Badge tone={r.maintenanceMode==='specialist'?'warn':'brand'}>{MODE[r.maintenanceMode]||'—'}</Badge>},{key:'asset',label:'Engineering asset',value:r=>r.engineeringAssetCode},{key:'asm',label:'Assemblies',type:'number',value:r=>r.assemblies},{key:'attrs',label:'Attributes',type:'number',value:r=>r.attributes},{key:'req',label:'Required',type:'number',value:r=>r.requiredAttributes},{key:'life',label:'Useful life (years)',type:'number',value:r=>r.usefulLifeYears??''}];
 if(d.loading&&!d.data)return <Spinner/>;
 if(d.error)return <Alert tone='error'>{d.error}</Alert>;
 const s=d.data?.summary;
 return <div className='flex min-h-0 flex-col gap-2'>
  {s&&<div className='flex gap-2 overflow-x-auto text-xs' aria-label='Class coverage'>{([['Assemblies',s.assemblies,'brand'],['Whole asset',s.wholeAsset,'brand'],['Specialist review',s.specialist,s.specialist?'warn':'brand'],['Linked to asset type',s.linkedToAssetType,'brand']] as Array<[string,number,'brand'|'warn']>).map(([k,v,t])=><span key={k} className='shrink-0 whitespace-nowrap'><Badge tone={t}>{k} {v}/{s.classes}</Badge></span>)}</div>}
  <RichTable id='admin.ael.classes' title={'Asset classes · '+(d.data?.libraryVersion||'')} columns={cols} rows={d.data?.classes||[]} rowKey={r=>r.code} onRowClick={r=>open(r.code)} fileName='ael-asset-classes' height='h-[calc(100dvh-16rem)]' mobileRecordFields={['code','name','mode','asm']}/>
 </div>;
}

function Candidates({open}:{open:(c:string)=>void}){
 const d=useLoad(()=>call<Row>('release'),[]);
 const cols:Column<Row>[]=[{key:'code',label:'Code',value:r=>r.code,render:r=>codeCell(r.code)},{key:'name',label:'Assembly type',value:r=>r.name},{key:'family',label:'Technical family',value:r=>r.family},
  {key:'act',label:'Activities',type:'number',value:r=>r.statistics?.activities??0},{key:'tasks',label:'Tasks',type:'number',value:r=>r.statistics?.tasks??0},
  {key:'cov',label:'Coverage',value:r=>r.statistics?.coverage?.complete?'Complete':'Incomplete',render:r=><Badge tone={r.statistics?.coverage?.complete?'brand':'danger'}>{r.statistics?.coverage?.complete?'19/19 · '+r.statistics.coverage.notApplicable+' n/a':'Incomplete'}</Badge>}];
 if(d.loading&&!d.data)return <Spinner/>;
 if(d.error)return <Alert tone='error'>{d.error}</Alert>;
 return <RichTable id='admin.ael.candidates' title='Candidate assemblies' columns={cols} rows={d.data?.candidates||[]} rowKey={r=>r.code} onRowClick={r=>open(r.code)} fileName='ael-candidate-assemblies' height='h-[calc(100dvh-14rem)]' mobileRecordFields={['code','name','act','cov']}/>;
}

function ClassDetail({code,onBack,openCandidate}:{code:string;onBack:()=>void;openCandidate:(c:string)=>void}){
 const d=useLoad(()=>call<{assetClass:Row;attributes:Row[];assemblies:Row[];maintenanceMode:string}>('class',{code}),[code]);
 const c=d.data?.assetClass;
 const asmCols:Column<Row>[]=[{key:'seq',label:'#',type:'number',value:r=>r.sequence},{key:'name',label:'Assembly',value:r=>r.name},{key:'type',label:'Assembly type',value:r=>r.assemblyCode,render:r=>codeCell(r.assemblyCode)},{key:'family',label:'Family',value:r=>r.technicalFamilyCode},{key:'req',label:'Required',value:r=>r.required?'Yes':'No'},{key:'basis',label:'Basis',value:r=>r.mappingBasis}];
 const attrCols:Column<Row>[]=[{key:'code',label:'Code',value:r=>r.code,render:r=>codeCell(r.code)},{key:'name',label:'Attribute',value:r=>r.name},{key:'type',label:'Type',value:r=>r.dataType},{key:'unit',label:'Unit',value:r=>r.unit},{key:'req',label:'Required',value:r=>r.required?'Yes':'No'}];
 return <div className='flex min-h-0 flex-col gap-3'>
  <div className='sticky top-0 z-10 bg-page py-1'><Button variant='secondary' type='button' onClick={onBack}><ArrowLeft className='h-4 w-4'/>Asset classes</Button></div>
  {d.loading&&!d.data&&<Spinner/>}{d.error&&<Alert tone='error'>{d.error}</Alert>}
  {c&&<><Card className='space-y-1'><p className='font-mono text-xs text-soft'>{c.code}</p><h3 className='font-semibold text-ink'>{c.name}</h3>{c.description&&<p className='text-sm text-soft'>{c.description}</p>}
   <p className='text-xs text-muted'>{MODE[d.data?.maintenanceMode||'']||''} · {c.engineeringAssetCode?'Engineering asset '+c.engineeringAssetCode+' · ':''}{(d.data?.assemblies||[]).length} {(d.data?.assemblies||[]).length===1?'assembly':'assemblies'} · {(d.data?.attributes||[]).length} attributes</p>
   {d.data?.maintenanceMode==='specialist'&&<Alert tone='warn'>No assemblies or whole-asset activities: this class needs a specialist maintenance scope.</Alert>}</Card>
   <RichTable id='admin.ael.class.assemblies' title='Mapped assemblies' columns={asmCols} rows={d.data?.assemblies||[]} rowKey={r=>r.code} onRowClick={r=>openCandidate(r.assemblyCode)} fileName={'ael-class-assemblies-'+code} height='h-[22rem]' mobileRecordFields={['seq','name','type']}/>
   <RichTable id='admin.ael.class.attributes' title='Attributes' columns={attrCols} rows={d.data?.attributes||[]} rowKey={r=>r.code} fileName={'ael-class-attributes-'+code} height='h-[22rem]' mobileRecordFields={['name','type','req']}/></>}
 </div>;
}

function CandidateDetail({code,onBack}:{code:string;onBack:()=>void}){
 const d=useLoad(()=>call<{assembly:Row;activities:Row[]}>('candidate',{code}),[code]);
 const [act,setAct]=useState<Row|null>(null);
 const actCols:Column<Row>[]=[{key:'code',label:'Code',value:r=>r.code,render:r=>codeCell(r.code)},{key:'name',label:'Activity',value:r=>r.name},{key:'sub',label:'Subcategory',value:r=>r.maintenanceSubcategoryCode},{key:'freq',label:'Frequency',value:r=>r.frequency?('Every '+(r.frequency.cycleLength>1?r.frequency.cycleLength+' ':'')+r.frequency.unit+(r.frequency.cycleLength>1?'s':'')):'On condition'},
  {key:'dur',label:'Minutes',type:'number',value:r=>Number(r.durationDetermination?.minutes??r.estimatedDurationMinutes)||0},{key:'tasks',label:'Tasks',type:'number',value:r=>(r.tasks||[]).length},{key:'risk',label:'Risk level',value:r=>r.riskLevelCode||''}];
 const taskCols:Column<Row>[]=[{key:'code',label:'Code',value:r=>r.code,render:r=>codeCell(r.code)},{key:'name',label:'Task',value:r=>r.name},{key:'stage',label:'Stage',value:r=>r.stage||''},{key:'skills',label:'Skills',value:r=>(r.requiredSkills||[]).join(', ')},{key:'risks',label:'Risk scenarios',value:r=>(r.riskProfileRefs||[]).join(', ')},{key:'dur',label:'Minutes',type:'number',value:r=>Number(r.durationDetermination?.minutes??r.estimatedDurationMinutes)||0}];
 const a=d.data?.assembly;
 return <div className='flex min-h-0 flex-col gap-3'>
  <div className='sticky top-0 z-10 bg-page py-1'><Button variant='secondary' type='button' onClick={()=>act?setAct(null):onBack()}><ArrowLeft className='h-4 w-4'/>{act?'Activities':'Candidate assemblies'}</Button></div>
  {d.loading&&!d.data&&<Spinner/>}{d.error&&<Alert tone='error'>{d.error}</Alert>}
  {a&&!act&&<><Card className='space-y-1'><p className='font-mono text-xs text-soft'>{a.code}</p><h3 className='font-semibold text-ink'>{a.name}</h3>{a.description&&<p className='text-sm text-soft'>{a.description}</p>}
   <p className='text-xs text-muted'>Candidate · review required before use · {(a.subcategoryExclusions||[]).length} subcategories declared not applicable</p></Card>
   <RichTable id='admin.ael.candidate.activities' title='Activities' columns={actCols} rows={d.data?.activities||[]} rowKey={r=>r.code} onRowClick={setAct} fileName={'ael-candidate-activities-'+code} height='h-[calc(100dvh-16rem)]' mobileRecordFields={['name','sub','freq','tasks']}/>
   {(a.subcategoryExclusions||[]).length>0&&<RichTable id='admin.ael.candidate.na' title='Not applicable subcategories' columns={[{key:'sub',label:'Subcategory',value:(r:Row)=>r.subcategoryCode},{key:'reason',label:'Engineering reason',value:(r:Row)=>r.reason}]} rows={a.subcategoryExclusions} rowKey={r=>r.subcategoryCode} fileName={'ael-candidate-na-'+code} height='h-[20rem]'/>}</>}
  {act&&<><Card className='space-y-1'><p className='font-mono text-xs text-soft'>{act.code}</p><h3 className='font-semibold text-ink'>{act.name}</h3>{act.expectedEndState&&<p className='text-sm text-soft'>{act.expectedEndState}</p>}</Card>
   <RichTable id='admin.ael.candidate.tasks' title='Tasks' columns={taskCols} rows={act.tasks||[]} rowKey={r=>r.code} fileName={'ael-candidate-tasks-'+act.code} height='h-[calc(100dvh-16rem)]' mobileRecordFields={['name','skills','dur']}/></>}
 </div>;
}

function Migration(){
 const d=useLoad(()=>call<Row>('migration'),[]);
 if(d.loading&&!d.data)return <Spinner/>;
 if(d.error)return <Alert tone='error'>{d.error}</Alert>;
 const m=d.data||{},t=m.totals||{};
 const items:Array<[string,unknown]>=[['Organizations',m.organizations],['Equipment asset types set',t.equipmentAssetSet],['Assemblies relinked exactly',t.relinked],['Assemblies matched (score ≥ 50)',t.matched],['Assemblies left unlinked',t.leftUnlinked],['PM schedules deleted',t.schedulesDeleted],['PM preferences deleted',t.preferencesDeleted],['Site activity setups deleted',t.siteSetupsDeleted],['Work orders deleted',t.workOrdersDeleted],['Work orders kept (execution records)',t.workOrdersKept]];
 return <Card className='space-y-3'>
  <div className='flex items-center gap-2'><ClipboardList className='h-5 w-5 text-brand'/><h3 className='font-semibold text-ink'>One-time migration to the library</h3><Badge tone={m.verified?'brand':'warn'}>{m.verified?'Complete':String(m.state||'pending')}</Badge></div>
  <p className='text-sm text-soft'>{m.v3Removed?'The earlier V3 catalogue stores have been deleted.':'The earlier V3 catalogue stores are still present; they are deleted after every organization is migrated.'}{m.completedAt?' Completed '+new Date(m.completedAt).toLocaleString()+'.':''}</p>
  <dl className='grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-sm'>{items.map(([k,v])=><div key={k} className='contents'><dt className='text-muted'>{k}</dt><dd className='text-right font-semibold text-ink'>{v===undefined||v===null?'—':String(v)}</dd></div>)}</dl>
  <Button variant='secondary' type='button' onClick={()=>d.reload()}>Refresh</Button>
 </Card>;
}
