import {useState} from 'react';
import {ArrowLeft,BarChart3,Boxes,ClipboardList,Database,FolderTree,GitMerge,Link2,ShieldCheck,Undo2,Wrench,X} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {Card,Badge,Button,Spinner,useLoad} from './kit';
import {Alert,TextArea} from '../components/ui';
import Sheet from '../components/Sheet';
import SelectionSheet from '../components/SelectionSheet';
import RichTable,{type Column} from '../components/RichTable';
import AssetToolReconciliation from './AssetToolReconciliation';
import AssetLibraryBrowse from './AssetLibraryBrowse';

// MEMS Admin view of the merged Asset Engineering Library: a card browser down the hierarchy (group → task), coverage,
// the asset class register, class → asset type links, generic types, the tools reconciliation and the migration status.
// Data is served from the active verified release. Link and acceptance changes apply directly (no approval step) with
// a reason, and are audited.

type Row=Record<string,any>;
type Tab='browse'|'coverage'|'classes'|'links'|'candidates'|'tools'|'migration';
const API='/api/admin/asset/engineering/';
const call=<T,>(p:string,b:Record<string,unknown>={})=>callBackend<T>(API+p,b);
const codeCell=(c:string)=><span className='font-mono text-xs text-soft'>{c}</span>;
const MODE:Record<string,string>={assemblies:'Assemblies',whole_asset:'Whole asset',outside_engineering:'Outside engineering',specialist_plan:'Specialist plan',unassigned:'Unassigned'};
const TABS:Array<{key:Tab;label:string;icon:typeof Boxes}>=[{key:'browse',label:'Browse',icon:FolderTree},{key:'coverage',label:'Coverage',icon:BarChart3},{key:'classes',label:'Asset classes',icon:Database},{key:'links',label:'Class links',icon:Link2},{key:'candidates',label:'Generic types',icon:Boxes},{key:'tools',label:'Tools reconciliation',icon:Wrench},{key:'migration',label:'Migration',icon:GitMerge}];

export default function AssetLibraryDictionary({canWrite=false}:{canWrite?:boolean}){
 const [tab,setTab]=useState<Tab>('browse');
 const [cls,setCls]=useState('');
 const [cand,setCand]=useState('');
 if(tab==='tools')return <AssetToolReconciliation onBack={()=>setTab('classes')}/>;
 if(cls)return <ClassDetail code={cls} onBack={()=>setCls('')} openCandidate={c=>{setCls('');setTab('candidates');setCand(c);}}/>;
 if(cand)return <CandidateDetail code={cand} onBack={()=>setCand('')}/>;
 return <div className='flex min-h-0 flex-col gap-3'>
  <details className='rounded-xl border border-line px-3 text-sm'>
   <summary className='min-h-11 cursor-pointer py-3 font-semibold text-ink'>Asset catalogue · Engineering library</summary>
   <p className='pb-3 text-soft'>One reference for asset classes, attributes, assemblies, activities, tasks and task safety. Classes and candidate assemblies were merged from the earlier V3 catalogue without loss; authored assemblies are edited in AST · Engineering library. Content changes come from GitHub; links and generic type acceptance are changed here directly, with a reason.</p>
  </details>
  <div className='sticky top-0 z-10 flex gap-2 overflow-x-auto bg-page py-1' role='tablist'>{TABS.map(t=><button key={t.key} role='tab' aria-selected={tab===t.key} type='button' onClick={()=>setTab(t.key)} className={'flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-semibold '+(tab===t.key?'bg-brand text-onbrand':'border border-line text-soft')}><t.icon className='h-4 w-4'/>{t.label}</button>)}</div>
  {tab==='browse'&&<AssetLibraryBrowse canWrite={canWrite}/>}
  {tab==='classes'&&<Classes open={setCls}/>}
  {tab==='coverage'&&<Coverage/>}
  {tab==='links'&&<ClassLinks/>}
  {tab==='candidates'&&<GenericTypes open={setCand}/>}
  {tab==='migration'&&<Migration/>}
 </div>;
}

function Classes({open}:{open:(c:string)=>void}){
 const d=useLoad(()=>call<{libraryVersion:string;classes:Row[];summary:Row}>('classes'),[]);
 const cols:Column<Row>[]=[{key:'code',label:'Code',value:r=>r.code,render:r=>codeCell(r.code)},{key:'name',label:'Asset class',value:r=>r.name},{key:'group',label:'Group',value:r=>r.group},{key:'category',label:'Category',value:r=>r.category},{key:'subcategory',label:'Subcategory',value:r=>r.subcategory},
  {key:'mode',label:'Maintained by',value:r=>MODE[r.maintenanceMode]||'',render:r=><Badge tone={r.maintenanceMode==='unassigned'?'danger':r.maintenanceMode==='outside_engineering'?'muted':r.maintenanceMode==='specialist_plan'?'warn':'brand'}>{MODE[r.maintenanceMode]||'—'}</Badge>},{key:'basis',label:'Scope basis',value:r=>r.scopeBasis||''},{key:'asset',label:'Engineering asset',value:r=>r.engineeringAssetCode},{key:'asm',label:'Assemblies',type:'number',value:r=>r.assemblies},{key:'attrs',label:'Attributes',type:'number',value:r=>r.attributes},{key:'req',label:'Required',type:'number',value:r=>r.requiredAttributes},{key:'life',label:'Useful life (years)',type:'number',value:r=>r.usefulLifeYears??''}];
 if(d.loading&&!d.data)return <Spinner/>;
 if(d.error)return <Alert tone='error'>{d.error}</Alert>;
 const s=d.data?.summary;
 return <div className='flex min-h-0 flex-col gap-2'>
  {s&&<div className='flex gap-2 overflow-x-auto text-xs' aria-label='Class coverage'>{([['Assemblies',s.assemblies,'brand'],['Whole asset',s.wholeAsset,'brand'],['Outside engineering',s.outsideEngineering,'brand'],['Specialist plan',s.specialistPlan,'brand'],['Unassigned',s.unassigned,s.unassigned?'warn':'brand'],['Linked to asset type',s.linkedToAssetType,'brand']] as Array<[string,number,'brand'|'warn']>).map(([k,v,t])=><span key={k} className='shrink-0 whitespace-nowrap'><Badge tone={t}>{k} {v}/{s.classes}</Badge></span>)}</div>}
  <RichTable id='admin.ael.classes' title={'Asset classes · '+(d.data?.libraryVersion||'')} columns={cols} rows={d.data?.classes||[]} rowKey={r=>r.code} onRowClick={r=>open(r.code)} fileName='ael-asset-classes' height='h-[calc(100dvh-16rem)]' mobileRecordFields={['code','name','mode','asm']}/>
 </div>;
}

function ClassDetail({code,onBack,openCandidate}:{code:string;onBack:()=>void;openCandidate:(c:string)=>void}){
 const d=useLoad(()=>call<{assetClass:Row;attributes:Row[];assemblies:Row[];maintenanceMode:string;scopeBasis:Row|null}>('class',{code}),[code]);
 const c=d.data?.assetClass;
 const asmCols:Column<Row>[]=[{key:'seq',label:'#',type:'number',value:r=>r.sequence},{key:'name',label:'Assembly',value:r=>r.name},{key:'type',label:'Assembly type',value:r=>r.assemblyCode,render:r=>codeCell(r.assemblyCode)},{key:'family',label:'Family',value:r=>r.technicalFamilyCode},{key:'req',label:'Required',value:r=>r.required?'Yes':'No'},{key:'basis',label:'Basis',value:r=>r.mappingBasis}];
 const attrCols:Column<Row>[]=[{key:'code',label:'Code',value:r=>r.code,render:r=>codeCell(r.code)},{key:'name',label:'Attribute',value:r=>r.name},{key:'type',label:'Type',value:r=>r.dataType},{key:'unit',label:'Unit',value:r=>r.unit},{key:'req',label:'Required',value:r=>r.required?'Yes':'No'}];
 return <div className='flex min-h-0 flex-col gap-3'>
  <div className='sticky top-0 z-10 bg-page py-1'><Button variant='secondary' type='button' onClick={onBack}><ArrowLeft className='h-4 w-4'/>Asset classes</Button></div>
  {d.loading&&!d.data&&<Spinner/>}{d.error&&<Alert tone='error'>{d.error}</Alert>}
  {c&&<><Card className='space-y-1'><p className='font-mono text-xs text-soft'>{c.code}</p><h3 className='font-semibold text-ink'>{c.name}</h3>{c.description&&<p className='text-sm text-soft'>{c.description}</p>}
   <p className='text-xs text-muted'>{MODE[d.data?.maintenanceMode||'']||''} · {c.engineeringAssetCode?'Engineering asset '+c.engineeringAssetCode+' · ':''}{(d.data?.assemblies||[]).length} {(d.data?.assemblies||[]).length===1?'assembly':'assemblies'} · {(d.data?.attributes||[]).length} attributes</p>
   {d.data?.scopeBasis&&<div className='mt-2 space-y-1 rounded-xl border border-line p-3 text-sm'><p className='font-semibold'>{d.data.scopeBasis.basisName}</p><p className='text-soft'>{d.data.scopeBasis.reason}</p><p className='text-xs text-muted'>Managed by {d.data.scopeBasis.managedBy}.</p></div>}</Card>
   {(d.data?.assemblies||[]).length>0&&<RichTable id='admin.ael.class.assemblies' title='Mapped assemblies' columns={asmCols} rows={d.data?.assemblies||[]} rowKey={r=>r.code} onRowClick={r=>openCandidate(r.assemblyCode)} fileName={'ael-class-assemblies-'+code} height='h-[22rem]' mobileRecordFields={['seq','name','type']}/>}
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
  <div className='sticky top-0 z-10 bg-page py-1'><Button variant='secondary' type='button' onClick={()=>act?setAct(null):onBack()}><ArrowLeft className='h-4 w-4'/>{act?'Activities':'Generic types'}</Button></div>
  {d.loading&&!d.data&&<Spinner/>}{d.error&&<Alert tone='error'>{d.error}</Alert>}
  {a&&!act&&<><Card className='space-y-1'><p className='font-mono text-xs text-soft'>{a.code}</p><h3 className='font-semibold text-ink'>{a.name}</h3>{a.description&&<p className='text-sm text-soft'>{a.description}</p>}
   <p className='text-xs text-muted'>Generic type · {a.reviewStatus?.state==='approved'?'accepted by '+a.reviewStatus.approvedBy:'review required before use'} · {(a.subcategoryExclusions||[]).length} subcategories declared not applicable</p></Card>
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

type LinkRow={classCode:string;className:string;category:string;releaseAssetCode:string;currentAssetCode:string;currentAssetName:string;proposedAssetCode:string;proposedAssetName:string;confidence:string;proposalReason:string;state:string;appliedBy:string;appliedAt:string;appliedReason:string;dismissedReason:string};
type LinkData={libraryVersion:string;rows:LinkRow[];assets:Array<{code:string;name:string;assetGroup:string}>;canWrite:boolean;summary:Record<string,number>};
type Action={kind:'apply'|'dismiss';rows:LinkRow[];assetCode?:string};
const STATE:Record<string,{label:string;tone:'brand'|'warn'|'muted'|'danger'}>={proposed:{label:'To review',tone:'warn'},approved:{label:'Applied',tone:'brand'},dismissed:{label:'Dismissed',tone:'muted'},linked:{label:'Linked',tone:'brand'}};
const ACTION:Record<Action['kind'],{title:string;verb:string;path:string}>={apply:{title:'Apply links',verb:'Apply',path:'class-links/apply'},dismiss:{title:'Dismiss proposals',verb:'Dismiss',path:'class-links/dismiss'}};

/** Proposed class → asset type links: a MEMS administrator applies or dismisses them directly, with a reason. */
function ClassLinks(){
 const d=useLoad(()=>call<LinkData>('class-links'),[]);
 const [view,setView]=useState<'review'|'applied'|'all'>('review');
 const [selected,setSelected]=useState<string[]>([]);
 const [action,setAction]=useState<Action|null>(null);
 const [picking,setPicking]=useState(false);
 const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[msg,setMsg]=useState<{tone:'info'|'error';text:string}|null>(null);
 if(d.loading&&!d.data)return <Spinner/>;
 if(d.error||!d.data)return <Alert tone='error'>{d.error||'Class links are unavailable.'}</Alert>;
 const x=d.data,s=x.summary;
 const rows=x.rows.filter(r=>view==='all'||(view==='review'?r.state==='proposed':r.state==='approved'));
 const chosen=rows.filter(r=>selected.includes(r.classCode));
 const can={apply:x.canWrite&&chosen.length>0&&chosen.every(r=>!!r.proposedAssetCode&&r.proposedAssetCode!==r.currentAssetCode),dismiss:x.canWrite&&chosen.length>0&&chosen.every(r=>r.state==='proposed'),change:x.canWrite&&chosen.length===1};
 const run=async()=>{
  if(!action||busy)return;
  const r=reason.trim();if(r.length<10||r.length>500)return;
  setBusy(true);setMsg(null);
  try{
   const body=action.kind==='apply'?{items:action.rows.map(z=>({classCode:z.classCode,assetCode:action.assetCode??z.proposedAssetCode})),reason:r}:{classCodes:action.rows.map(z=>z.classCode),reason:r};
   const out=await call<{failures:string[]}&Record<string,number>>(ACTION[action.kind].path,body);
   const done=out.applied??out.dismissed??0;
   setMsg({tone:out.failures.length?'error':'info',text:ACTION[action.kind].verb+': '+done+' class'+(done===1?'':'es')+(out.failures.length?'. Not done: '+out.failures.slice(0,6).join('; '):'.')});
   setAction(null);setReason('');setSelected([]);d.reload();
  }catch(e){setMsg({tone:'error',text:e instanceof Error?e.message:'The action failed.'});}finally{setBusy(false);}
 };
 const cols:Column<LinkRow>[]=[{key:'code',label:'Class code',value:r=>r.classCode,render:r=>codeCell(r.classCode)},{key:'name',label:'Asset class',value:r=>r.className},{key:'category',label:'Category',value:r=>r.category},
  {key:'proposed',label:'Proposed asset type',value:r=>r.proposedAssetName?r.proposedAssetName+' · '+r.proposedAssetCode:''},
  {key:'conf',label:'Confidence',value:r=>r.confidence,render:r=>r.confidence?<Badge tone={r.confidence==='high'?'brand':'warn'}>{r.confidence==='high'?'High':'Medium'}</Badge>:''},
  {key:'state',label:'Status',value:r=>STATE[r.state]?.label||r.state,render:r=><Badge tone={STATE[r.state]?.tone||'muted'}>{STATE[r.state]?.label||r.state}</Badge>},
  {key:'current',label:'Current asset type',value:r=>r.currentAssetName?r.currentAssetName+' · '+r.currentAssetCode:''},
  {key:'by',label:'Applied by',value:r=>r.appliedBy},{key:'why',label:'Proposal reason',value:r=>r.proposalReason},{key:'note',label:'Change reason',value:r=>r.appliedReason||r.dismissedReason}];
 const pick=(kind:Action['kind'],assetCode?:string)=>{setMsg(null);setReason('');setAction({kind,rows:chosen,assetCode});};
 const reasonOk=reason.trim().length>=10&&reason.trim().length<=500;
 return <div className='flex min-h-0 flex-col gap-2'>
  <div className='flex gap-2 overflow-x-auto text-xs' aria-label='Class link summary'>{([['Proposals',s.proposals],['High',s.high],['Medium',s.medium],['To review',s.proposed],['Applied',s.applied],['Dismissed',s.dismissed],['Classes linked',s.linkedClasses]] as Array<[string,number]>).map(([k,v])=><span key={k} className='shrink-0 whitespace-nowrap'><Badge tone='muted'>{k} {v}</Badge></span>)}</div>
  <div className='sticky top-0 z-10 space-y-2 bg-page py-1'>
   <div className='flex gap-2 overflow-x-auto' role='tablist' aria-label='Class link view'>{([['review','To review'],['applied','Applied'],['all','All']] as const).map(([k,l])=><button key={k} role='tab' aria-selected={view===k} type='button' onClick={()=>{setView(k);setSelected([]);}} className={'min-h-11 shrink-0 rounded-xl px-4 text-sm font-semibold '+(view===k?'bg-brand text-onbrand':'border border-line text-soft')}>{l}</button>)}</div>
   {x.canWrite&&<div className='flex gap-2 overflow-x-auto' aria-label='Actions for selected classes'>
    <Button className='shrink-0 whitespace-nowrap' type='button' disabled={!can.apply} onClick={()=>pick('apply')}><Link2 className='h-4 w-4'/>Apply ({chosen.length})</Button>
    <Button className='shrink-0 whitespace-nowrap' type='button' variant='secondary' disabled={!can.change} onClick={()=>setPicking(true)}><Link2 className='h-4 w-4'/>Change link</Button>
    <Button className='shrink-0 whitespace-nowrap' type='button' variant='secondary' disabled={!can.dismiss} onClick={()=>pick('dismiss')}><X className='h-4 w-4'/>Dismiss</Button>
   </div>}
  </div>
  {msg&&<Alert tone={msg.tone}>{msg.text}</Alert>}
  <details className='text-xs text-soft'><summary className='cursor-pointer py-1'>How links work</summary><p className='pb-1'>A link applies as soon as it is saved, with a reason recorded in the audit trail. New equipment of a linked class then uses the full asset type; existing equipment switches from its page in Organization design, with a reason.</p></details>
  <RichTable id='admin.ael.class_links' title={'Class links · '+x.libraryVersion} columns={cols} rows={rows} rowKey={r=>r.classCode} fileName='ael-class-links' height='h-[calc(100dvh-22rem)]' mobileRecordFields={['code','name','proposed','conf','state']}
   selection={{keys:selected,onChange:setSelected,canSelect:()=>x.canWrite}}/>
  {picking&&<SelectionSheet title='Asset type for this class' options={[{value:'__none__',label:'No asset type (remove the link)',group:'Remove',disabled:false},...x.assets.map(a=>({value:a.code,label:a.name+' · '+a.code,group:a.assetGroup,disabled:false}))]} selected={chosen[0]?.proposedAssetCode||''} onCancel={()=>setPicking(false)} onConfirm={v=>{setPicking(false);pick('apply',v==='__none__'?'':v);}}/>}
  {action&&<Sheet title={ACTION[action.kind].title} onClose={()=>setAction(null)} footer={<><Button type='button' variant='secondary' onClick={()=>setAction(null)}>Cancel</Button><Button type='button' busy={busy} disabled={busy||!reasonOk} onClick={()=>void run()}>{ACTION[action.kind].verb} {action.rows.length}</Button></>}>
   <div className='space-y-3'>
    <ul className='max-h-56 space-y-1 overflow-y-auto overscroll-contain text-sm'>{action.rows.map(r=><li key={r.classCode} className='rounded-lg border border-line p-2'><span className='font-mono text-xs text-soft'>{r.classCode}</span> {r.className}{action.kind==='apply'&&<span className='block text-xs text-soft'>→ {(action.assetCode??r.proposedAssetCode)?x.assets.find(a=>a.code===(action.assetCode??r.proposedAssetCode))?.name:'No asset type'}</span>}</li>)}</ul>
    <TextArea label='Reason *' value={reason} maxLength={500} onChange={e=>setReason(e.target.value)} error={reason.trim().length>0&&reason.trim().length<10?'Enter at least 10 characters.':undefined} hint='Applies immediately. Recorded in the audit trail and the link history.'/>
   </div>
  </Sheet>}
 </div>;
}

type CovRow={groupCode:string;group:string;classes:number;full:number;generic_approved:number;generic_review:number;outside_engineering:number;specialist_plan:number;unassigned:number;fullPercent:number};
/** Coverage depth per asset group: full asset types, approved generic types, generic types awaiting review, recorded scopes. */
function Coverage(){
 const d=useLoad(()=>call<{libraryVersion:string;rows:CovRow[];total:Record<string,number>}>('coverage'),[]);
 if(d.loading&&!d.data)return <Spinner/>;
 if(d.error||!d.data)return <Alert tone='error'>{d.error||'Coverage is unavailable.'}</Alert>;
 const t=d.data.total,pct=(n:number)=>Math.round(100*n/Math.max(1,t.classes));
 const cols:Column<CovRow>[]=[{key:'group',label:'Asset group',value:r=>r.group},{key:'classes',label:'Classes',type:'number',value:r=>r.classes},{key:'full',label:'Full asset type',type:'number',value:r=>r.full},{key:'pct',label:'Full %',type:'number',value:r=>r.fullPercent},
  {key:'ga',label:'Generic approved',type:'number',value:r=>r.generic_approved},{key:'gr',label:'Generic, review required',type:'number',value:r=>r.generic_review},{key:'out',label:'Outside engineering',type:'number',value:r=>r.outside_engineering},{key:'sp',label:'Specialist plan',type:'number',value:r=>r.specialist_plan},{key:'un',label:'Unassigned',type:'number',value:r=>r.unassigned}];
 return <div className='flex min-h-0 flex-col gap-2'>
  <div className='flex gap-2 overflow-x-auto text-xs' aria-label='Coverage totals'>{([['Full asset type',t.full,'brand'],['Generic approved',t.generic_approved,'brand'],['Generic, review required',t.generic_review,'warn'],['Outside engineering',t.outside_engineering,'muted'],['Specialist plan',t.specialist_plan,'muted'],['Unassigned',t.unassigned,t.unassigned?'danger':'brand']] as Array<[string,number,'brand'|'warn'|'muted'|'danger']>).map(([k,v,tone])=><span key={k} className='shrink-0 whitespace-nowrap'><Badge tone={tone}>{k} {v} · {pct(v)}%</Badge></span>)}</div>
  <details className='text-xs text-soft'><summary className='cursor-pointer py-1'>What the columns mean</summary><p className='pb-1'>Full asset type: the class uses fully written assemblies (FMEA, step-by-step tasks, risk assessments). Generic: the class uses generic types merged from V3; approved means engineering reviewed and accepted them. Outside engineering and specialist plan: recorded scopes for classes without assemblies.</p></details>
  <RichTable id='admin.ael.coverage_groups' title={'Coverage by asset group · '+d.data.libraryVersion} columns={cols} rows={d.data.rows} rowKey={r=>r.groupCode} fileName='ael-coverage-by-group' height='h-[calc(100dvh-18rem)]' mobileRecordFields={['group','classes','full','gr']}/>
 </div>;
}

type GenRow={code:string;name:string;family:string;activities:number;tasks:number;coverageComplete:boolean;classes:number;classesOnFullType:number;state:string;approvedBy:string;approvedAt:string};
type GenData={libraryVersion:string;rows:GenRow[];canWrite:boolean;summary:Record<string,number>};
type GenAction={kind:'approve'|'revoke';rows:GenRow[]};
const GEN_STATE:Record<string,{label:string;tone:'brand'|'warn'|'muted'}>={approved:{label:'Accepted',tone:'brand'},review_required:{label:'Review required',tone:'muted'}};
const GEN_ACTION:Record<GenAction['kind'],{title:string;verb:string}>={approve:{title:'Accept generic types',verb:'Accept'},revoke:{title:'Revoke acceptance',verb:'Revoke'}};

/** Generic (V3) assembly types: browse, and accept or revoke directly with a reason (no approval step). */
function GenericTypes({open}:{open:(c:string)=>void}){
 const d=useLoad(()=>call<GenData>('generic-types'),[]);
 const [view,setView]=useState<'review'|'approved'|'all'>('review');
 const [selected,setSelected]=useState<string[]>([]);
 const [action,setAction]=useState<GenAction|null>(null);
 const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[msg,setMsg]=useState<{tone:'info'|'error';text:string}|null>(null);
 if(d.loading&&!d.data)return <Spinner/>;
 if(d.error||!d.data)return <Alert tone='error'>{d.error||'Generic types are unavailable.'}</Alert>;
 const x=d.data,s=x.summary;
 const rows=x.rows.filter(r=>view==='all'||(view==='review'?r.state==='review_required':r.state===view));
 const chosen=rows.filter(r=>selected.includes(r.code));
 const can={accept:x.canWrite&&chosen.length>0&&chosen.every(r=>r.state==='review_required'),revoke:x.canWrite&&chosen.length>0&&chosen.every(r=>r.state==='approved')};
 const pick=(kind:GenAction['kind'])=>{setMsg(null);setReason('');setAction({kind,rows:chosen});};
 const reasonOk=reason.trim().length>=10&&reason.trim().length<=500;
 const run=async()=>{
  if(!action||busy||!reasonOk)return;setBusy(true);setMsg(null);
  try{
   const out=await call<{changed:number;failures:string[]}>('generic-types/set',{codes:action.rows.map(r=>r.code),action:action.kind,reason:reason.trim()});
   setMsg({tone:out.failures.length?'error':'info',text:GEN_ACTION[action.kind].verb+': '+out.changed+' type'+(out.changed===1?'':'s')+(out.failures.length?'. Not done: '+out.failures.slice(0,6).join('; '):'.')});
   setAction(null);setReason('');setSelected([]);d.reload();
  }catch(e){setMsg({tone:'error',text:e instanceof Error?e.message:'The action failed.'});}finally{setBusy(false);}
 };
 const cols:Column<GenRow>[]=[{key:'code',label:'Code',value:r=>r.code,render:r=>codeCell(r.code)},{key:'name',label:'Generic type',value:r=>r.name},{key:'family',label:'Family',value:r=>r.family},
  {key:'state',label:'Status',value:r=>GEN_STATE[r.state]?.label||r.state,render:r=><Badge tone={GEN_STATE[r.state]?.tone||'muted'}>{GEN_STATE[r.state]?.label||r.state}</Badge>},
  {key:'classes',label:'Classes using it',type:'number',value:r=>r.classes},{key:'full',label:'Of which on full type',type:'number',value:r=>r.classesOnFullType},
  {key:'act',label:'Activities',type:'number',value:r=>r.activities},{key:'tasks',label:'Tasks',type:'number',value:r=>r.tasks},
  {key:'by',label:'Accepted by',value:r=>r.approvedBy}];
 return <div className='flex min-h-0 flex-col gap-2'>
  <div className='flex gap-2 overflow-x-auto text-xs' aria-label='Generic type summary'>{([['Types',s.types],['In use',s.inUse],['Accepted',s.approved],['Review required',s.reviewRequired]] as Array<[string,number]>).map(([k,v])=><span key={k} className='shrink-0 whitespace-nowrap'><Badge tone='muted'>{k} {v}</Badge></span>)}</div>
  <div className='sticky top-0 z-10 space-y-2 bg-page py-1'>
   <div className='flex gap-2 overflow-x-auto' role='tablist' aria-label='Generic type view'>{([['review','Review required'],['approved','Accepted'],['all','All']] as const).map(([k,l])=><button key={k} role='tab' aria-selected={view===k} type='button' onClick={()=>{setView(k);setSelected([]);}} className={'min-h-11 shrink-0 rounded-xl px-4 text-sm font-semibold '+(view===k?'bg-brand text-onbrand':'border border-line text-soft')}>{l}</button>)}</div>
   <div className='flex gap-2 overflow-x-auto' aria-label='Actions for selected generic types'>
    {x.canWrite&&<Button className='shrink-0 whitespace-nowrap' type='button' disabled={!can.accept} onClick={()=>pick('approve')}><ShieldCheck className='h-4 w-4'/>Accept ({chosen.length})</Button>}
    {x.canWrite&&<Button className='shrink-0 whitespace-nowrap' variant='secondary' type='button' disabled={!can.revoke} onClick={()=>pick('revoke')}><Undo2 className='h-4 w-4'/>Revoke</Button>}
    <Button className='shrink-0 whitespace-nowrap' variant='secondary' type='button' disabled={chosen.length!==1} onClick={()=>chosen[0]&&open(chosen[0].code)}><Boxes className='h-4 w-4'/>Open</Button>
   </div>
  </div>
  {msg&&<Alert tone={msg.tone}>{msg.text}</Alert>}
  <details className='text-xs text-soft'><summary className='cursor-pointer py-1'>What acceptance means</summary><p className='pb-1'>Acceptance records that engineering reviewed the generic activities and tasks and accepts them as the reference for classes without a full asset type. It applies immediately and is audited. It does not authorize execution: sites still adopt activities under their own review.</p></details>
  <RichTable id='admin.ael.generic_types' title={'Generic types · '+x.libraryVersion} columns={cols} rows={rows} rowKey={r=>r.code} fileName='ael-generic-types' height='h-[calc(100dvh-22rem)]' mobileRecordFields={['code','name','state','classes']}
   selection={{keys:selected,onChange:setSelected,canSelect:()=>true}}/>
  {action&&<Sheet title={GEN_ACTION[action.kind].title} onClose={()=>setAction(null)} footer={<><Button type='button' variant='secondary' onClick={()=>setAction(null)}>Cancel</Button><Button type='button' busy={busy} disabled={busy||!reasonOk} onClick={()=>void run()}>{GEN_ACTION[action.kind].verb} {action.rows.length}</Button></>}>
   <div className='space-y-3'>
    <ul className='max-h-56 space-y-1 overflow-y-auto overscroll-contain text-sm'>{action.rows.map(r=><li key={r.code} className='rounded-lg border border-line p-2'><span className='font-mono text-xs text-soft'>{r.code}</span> {r.name}<span className='block text-xs text-soft'>{r.activities} activities · {r.tasks} tasks · used by {r.classes} classes</span></li>)}</ul>
    <TextArea label='Reason *' value={reason} maxLength={500} onChange={e=>setReason(e.target.value)} error={reason.trim().length>0&&reason.trim().length<10?'Enter at least 10 characters.':undefined} hint='Applies immediately. Recorded in the audit trail and the review history.'/>
   </div>
  </Sheet>}
 </div>;
}
