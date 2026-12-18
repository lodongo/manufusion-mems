import {useState} from 'react';
import {ArrowLeft,Boxes,Check,ClipboardList,Database,GitMerge,Link2,Send,Undo2,Wrench,X} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {Card,Badge,Button,Spinner,useLoad} from './kit';
import {Alert,TextArea} from '../components/ui';
import Sheet from '../components/Sheet';
import SelectionSheet from '../components/SelectionSheet';
import RichTable,{type Column} from '../components/RichTable';
import AssetToolReconciliation from './AssetToolReconciliation';

// Read-only MEMS Admin view of the merged Asset Engineering Library: the asset dictionary (classes, attributes and
// mapped assemblies), the candidate assemblies merged from the earlier V3 catalogue with their activities and tasks,
// the tools reconciliation and the status of the one-time migration. Data is served from the active verified release.

type Row=Record<string,any>;
type Tab='classes'|'links'|'candidates'|'tools'|'migration';
const API='/api/admin/asset/engineering/';
const call=<T,>(p:string,b:Record<string,unknown>={})=>callBackend<T>(API+p,b);
const codeCell=(c:string)=><span className='font-mono text-xs text-soft'>{c}</span>;
const MODE:Record<string,string>={assemblies:'Assemblies',whole_asset:'Whole asset',outside_engineering:'Outside engineering',specialist_plan:'Specialist plan',unassigned:'Unassigned'};
const TABS:Array<{key:Tab;label:string;icon:typeof Boxes}>=[{key:'classes',label:'Asset classes',icon:Database},{key:'links',label:'Class links',icon:Link2},{key:'candidates',label:'Candidate assemblies',icon:Boxes},{key:'tools',label:'Tools reconciliation',icon:Wrench},{key:'migration',label:'Migration',icon:GitMerge}];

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
  {tab==='links'&&<ClassLinks/>}
  {tab==='candidates'&&<Candidates open={setCand}/>}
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

type LinkRow={classCode:string;className:string;category:string;releaseAssetCode:string;currentAssetCode:string;currentAssetName:string;proposedAssetCode:string;proposedAssetName:string;confidence:string;proposalReason:string;state:string;pendingAssetCode:string;pendingAssetName:string;pendingBy:string;pendingByUid:string;pendingAt:string;pendingReason:string;approvedBy:string;approvedAt:string;dismissedReason:string};
type LinkData={libraryVersion:string;rows:LinkRow[];assets:Array<{code:string;name:string;assetGroup:string}>;uid:string;canWrite:boolean;canApprove:boolean;summary:Record<string,number>};
type Action={kind:'submit'|'dismiss'|'withdraw'|'approve'|'return';rows:LinkRow[];assetCode?:string};
const STATE:Record<string,{label:string;tone:'brand'|'warn'|'muted'|'danger'}>={proposed:{label:'To review',tone:'warn'},pending:{label:'Waiting approval',tone:'warn'},approved:{label:'Approved',tone:'brand'},dismissed:{label:'Dismissed',tone:'muted'},linked:{label:'Linked',tone:'brand'}};
const ACTION:Record<Action['kind'],{title:string;verb:string;path:string}>={submit:{title:'Submit links for approval',verb:'Submit',path:'class-links/submit'},dismiss:{title:'Dismiss proposals',verb:'Dismiss',path:'class-links/dismiss'},withdraw:{title:'Withdraw changes',verb:'Withdraw',path:'class-links/withdraw'},approve:{title:'Approve links',verb:'Approve',path:'class-links/decide'},return:{title:'Return changes',verb:'Return',path:'class-links/decide'}};

/** Review proposed class → asset type links: a MEMS administrator submits, a different super administrator approves. */
function ClassLinks(){
 const d=useLoad(()=>call<LinkData>('class-links'),[]);
 const [view,setView]=useState<'review'|'pending'|'all'>('review');
 const [selected,setSelected]=useState<string[]>([]);
 const [action,setAction]=useState<Action|null>(null);
 const [picking,setPicking]=useState(false);
 const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[msg,setMsg]=useState<{tone:'info'|'error';text:string}|null>(null);
 if(d.loading&&!d.data)return <Spinner/>;
 if(d.error||!d.data)return <Alert tone='error'>{d.error||'Class links are unavailable.'}</Alert>;
 const x=d.data,s=x.summary;
 const rows=x.rows.filter(r=>view==='all'||(view==='review'?r.state==='proposed':r.state==='pending'));
 const chosen=rows.filter(r=>selected.includes(r.classCode));
 const mine=(r:LinkRow)=>r.pendingByUid===x.uid;
 const can={submit:x.canWrite&&chosen.length>0&&chosen.every(r=>r.state!=='pending'&&!!r.proposedAssetCode),dismiss:x.canWrite&&chosen.length>0&&chosen.every(r=>r.state==='proposed'),
  withdraw:x.canWrite&&chosen.length>0&&chosen.every(r=>r.state==='pending'&&(mine(r)||x.canApprove)),decide:x.canApprove&&chosen.length>0&&chosen.every(r=>r.state==='pending'&&!mine(r)),change:x.canWrite&&chosen.length===1&&chosen[0].state!=='pending'};
 const run=async()=>{
  if(!action||busy)return;
  const r=reason.trim();if(action.kind!=='withdraw'&&(r.length<10||r.length>500))return;
  setBusy(true);setMsg(null);
  try{
   const codes=action.rows.map(z=>z.classCode);
   const body=action.kind==='submit'?{items:action.rows.map(z=>({classCode:z.classCode,assetCode:action.assetCode??z.proposedAssetCode})),reason:r}:action.kind==='approve'||action.kind==='return'?{classCodes:codes,approve:action.kind==='approve',reason:r}:{classCodes:codes,reason:r};
   const out=await call<{failures:string[]}&Record<string,number>>(ACTION[action.kind].path,body);
   const done=out.submitted??out.dismissed??out.withdrawn??out.decided??0;
   setMsg({tone:out.failures.length?'error':'info',text:ACTION[action.kind].verb+': '+done+' class'+(done===1?'':'es')+(out.failures.length?'. Not done: '+out.failures.slice(0,6).join('; '):'.')});
   setAction(null);setReason('');setSelected([]);d.reload();
  }catch(e){setMsg({tone:'error',text:e instanceof Error?e.message:'The action failed.'});}finally{setBusy(false);}
 };
 const cols:Column<LinkRow>[]=[{key:'code',label:'Class code',value:r=>r.classCode,render:r=>codeCell(r.classCode)},{key:'name',label:'Asset class',value:r=>r.className},{key:'category',label:'Category',value:r=>r.category},
  {key:'proposed',label:'Proposed asset type',value:r=>r.proposedAssetName?r.proposedAssetName+' · '+r.proposedAssetCode:''},
  {key:'conf',label:'Confidence',value:r=>r.confidence,render:r=>r.confidence?<Badge tone={r.confidence==='high'?'brand':'warn'}>{r.confidence==='high'?'High':'Medium'}</Badge>:''},
  {key:'state',label:'Status',value:r=>STATE[r.state]?.label||r.state,render:r=><Badge tone={STATE[r.state]?.tone||'muted'}>{STATE[r.state]?.label||r.state}</Badge>},
  {key:'current',label:'Current asset type',value:r=>r.currentAssetName?r.currentAssetName+' · '+r.currentAssetCode:''},
  {key:'pending',label:'Waiting approval',value:r=>r.state==='pending'?(r.pendingAssetName||'No link')+' · '+r.pendingBy:''},
  {key:'why',label:'Proposal reason',value:r=>r.proposalReason},{key:'note',label:'Submitted reason',value:r=>r.pendingReason||r.dismissedReason}];
 const pick=(kind:Action['kind'],assetCode?:string)=>{setMsg(null);setReason('');setAction({kind,rows:chosen,assetCode});};
 const reasonOk=action?.kind==='withdraw'||(reason.trim().length>=10&&reason.trim().length<=500);
 return <div className='flex min-h-0 flex-col gap-2'>
  <div className='flex gap-2 overflow-x-auto text-xs' aria-label='Class link summary'>{([['Proposals',s.proposals],['High',s.high],['Medium',s.medium],['To review',s.proposed],['Waiting approval',s.pending],['Approved',s.approved],['Dismissed',s.dismissed],['Classes linked',s.linkedClasses]] as Array<[string,number]>).map(([k,v])=><span key={k} className='shrink-0 whitespace-nowrap'><Badge tone='muted'>{k} {v}</Badge></span>)}</div>
  <div className='sticky top-0 z-10 space-y-2 bg-page py-1'>
   <div className='flex gap-2 overflow-x-auto' role='tablist' aria-label='Class link view'>{([['review','To review'],['pending','Waiting approval'],['all','All']] as const).map(([k,l])=><button key={k} role='tab' aria-selected={view===k} type='button' onClick={()=>{setView(k);setSelected([]);}} className={'min-h-11 shrink-0 rounded-xl px-4 text-sm font-semibold '+(view===k?'bg-brand text-onbrand':'border border-line text-soft')}>{l}</button>)}</div>
   <div className='flex gap-2 overflow-x-auto' aria-label='Actions for selected classes'>
    {x.canWrite&&<Button className='shrink-0 whitespace-nowrap' type='button' disabled={!can.submit} onClick={()=>pick('submit')}><Send className='h-4 w-4'/>Submit ({chosen.length})</Button>}
    {x.canWrite&&<Button className='shrink-0 whitespace-nowrap' type='button' variant='secondary' disabled={!can.change} onClick={()=>setPicking(true)}><Link2 className='h-4 w-4'/>Change link</Button>}
    {x.canWrite&&<Button className='shrink-0 whitespace-nowrap' type='button' variant='secondary' disabled={!can.dismiss} onClick={()=>pick('dismiss')}><X className='h-4 w-4'/>Dismiss</Button>}
    {x.canApprove&&<Button className='shrink-0 whitespace-nowrap' type='button' disabled={!can.decide} onClick={()=>pick('approve')}><Check className='h-4 w-4'/>Approve</Button>}
    {x.canApprove&&<Button className='shrink-0 whitespace-nowrap' type='button' variant='secondary' disabled={!can.decide} onClick={()=>pick('return')}><Undo2 className='h-4 w-4'/>Return</Button>}
    {x.canWrite&&<Button className='shrink-0 whitespace-nowrap' type='button' variant='secondary' disabled={!can.withdraw} onClick={()=>pick('withdraw')}><Undo2 className='h-4 w-4'/>Withdraw</Button>}
   </div>
  </div>
  {msg&&<Alert tone={msg.tone}>{msg.text}</Alert>}
  <details className='text-xs text-soft'><summary className='cursor-pointer py-1'>How approval works</summary><p className='pb-1'>A link takes effect only after a super administrator who did not submit it approves it. New equipment of a linked class then uses the full asset type; existing equipment switches from its page in Organization design, with a reason.</p></details>
  <RichTable id='admin.ael.class_links' title={'Class links · '+x.libraryVersion} columns={cols} rows={rows} rowKey={r=>r.classCode} fileName='ael-class-links' height='h-[calc(100dvh-22rem)]' mobileRecordFields={['code','name','proposed','conf','state']}
   selection={{keys:selected,onChange:setSelected,canSelect:()=>x.canWrite||x.canApprove}}/>
  {picking&&<SelectionSheet title='Asset type for this class' options={[{value:'__none__',label:'No asset type (remove the link)',group:'Remove',disabled:false},...x.assets.map(a=>({value:a.code,label:a.name+' · '+a.code,group:a.assetGroup,disabled:false}))]} selected={chosen[0]?.proposedAssetCode||''} onCancel={()=>setPicking(false)} onConfirm={v=>{setPicking(false);pick('submit',v==='__none__'?'':v);}}/>}
  {action&&<Sheet title={ACTION[action.kind].title} onClose={()=>setAction(null)} footer={<><Button type='button' variant='secondary' onClick={()=>setAction(null)}>Cancel</Button><Button type='button' busy={busy} disabled={busy||!reasonOk} onClick={()=>void run()}>{ACTION[action.kind].verb} {action.rows.length}</Button></>}>
   <div className='space-y-3'>
    <ul className='max-h-56 space-y-1 overflow-y-auto overscroll-contain text-sm'>{action.rows.map(r=><li key={r.classCode} className='rounded-lg border border-line p-2'><span className='font-mono text-xs text-soft'>{r.classCode}</span> {r.className}{action.kind==='submit'&&<span className='block text-xs text-soft'>→ {(action.assetCode??r.proposedAssetCode)?x.assets.find(a=>a.code===(action.assetCode??r.proposedAssetCode))?.name:'No asset type'}</span>}{(action.kind==='approve'||action.kind==='return')&&<span className='block text-xs text-soft'>→ {r.pendingAssetName||'No asset type'} · submitted by {r.pendingBy}: {r.pendingReason}</span>}</li>)}</ul>
    {action.kind!=='withdraw'&&<TextArea label='Reason *' value={reason} maxLength={500} onChange={e=>setReason(e.target.value)} error={reason.trim().length>0&&reason.trim().length<10?'Enter at least 10 characters.':undefined} hint='Recorded in the audit trail and the link history.'/>}
   </div>
  </Sheet>}
 </div>;
}
