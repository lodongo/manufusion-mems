import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ArrowLeft,BadgeCheck,Boxes,ChevronRight,Cog,FolderTree,Layers,Link2,ListChecks,Search,ShieldAlert,Tag,Undo2,Wrench,X} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {Badge,Button,Spinner,useLoad} from './kit';
import {Alert,TextArea} from '../components/ui';
import Sheet from '../components/Sheet';
import SelectionSheet from '../components/SelectionSheet';

// MEMS Admin, PRC · Asset catalog · Browse. Drill down the engineering library one level at a time with cards:
// group → category → subcategory → asset class → assembly → activity → task. Where a level holds more than one kind of
// content (a class has standard assemblies, its asset type's assemblies, attributes and its link; an assembly has
// activities and failure modes or not-applicable subcategories; a task has steps and risks), tabs separate them.
// The action bar (back, path, search, tabs, actions) stays on top; only the content area scrolls, and long lists load
// as you scroll. Admin changes (asset type link, standard type acceptance) apply directly with a reason and are audited.

type Row=Record<string,any>;
type Frame={kind:'groups'|'categories'|'subcategories'|'classes'|'class'|'generic'|'authored'|'activity'|'task';code:string;label:string;data?:Row};
const API='/api/admin/asset/engineering/';
const call=<T,>(p:string,b:Record<string,unknown>={})=>callBackend<T>(API+p,b);
const MODE:Record<string,{label:string;tone:'brand'|'warn'|'muted'|'danger'}>={assemblies:{label:'Assemblies',tone:'brand'},whole_asset:{label:'Whole asset',tone:'brand'},outside_engineering:{label:'Outside engineering',tone:'muted'},specialist_plan:{label:'Specialist plan',tone:'warn'},unassigned:{label:'Unassigned',tone:'danger'}};
const PAGE=30;
const minutes=(r:Row)=>Number(r.durationMinutes??r.durationDetermination?.minutes??r.estimatedDurationMinutes)||0;
const plural=(n:number,one:string,many=one+'s')=>n+' '+(n===1?one:many);
const life=(v:unknown)=>{if(typeof v==='number')return 'Useful life '+v+' years';const o=v&&typeof v==='object'?v as Row:null;if(!o||(!o.min&&!o.max))return '';return 'Useful life '+(o.min&&o.max&&o.min!==o.max?o.min+'–'+o.max:o.max||o.min)+' years'+(o.depreciable===false?' (not depreciated)':'');};

export default function AssetLibraryBrowse({canWrite}:{canWrite:boolean}){
 const classes=useLoad(()=>call<{libraryVersion:string;classes:Row[]}>('classes'),[]);
 const [stack,setStack]=useState<Frame[]>([{kind:'groups',code:'',label:'Asset groups'}]);
 const [query,setQuery]=useState('');
 const [tab,setTab]=useState('');
 const scroller=useRef<HTMLDivElement>(null),path=useRef<HTMLElement>(null);
 const top=stack[stack.length-1];
 const go=(f:Frame)=>{setStack(s=>[...s,f]);setQuery('');setTab('');};
 const jump=(i:number)=>{setStack(s=>s.slice(0,i+1));setQuery('');setTab('');};
 useEffect(()=>{scroller.current?.scrollTo({top:0});},[stack.length,tab]);
 useEffect(()=>{const p=path.current;if(p)p.scrollLeft=p.scrollWidth;},[stack.length]);

 const all=classes.data?.classes||[];
 const ctx=(k:Frame['kind'])=>stack.find(f=>f.kind===k)?.code||'';
 const searchable=['groups','categories','subcategories','classes'].includes(top.kind);

 const body=(()=>{
  if(classes.loading&&!classes.data)return <Spinner/>;
  if(classes.error)return <Alert tone='error'>{classes.error}</Alert>;
  const g=ctx('categories'),c=ctx('subcategories'),s=ctx('classes');
  if(top.kind==='groups')return <Groups rows={all} keyOf={r=>r.groupCode} nameOf={r=>r.group} query={query} childLabel='category' childPlural='categories' childKey={r=>r.categoryCode} onOpen={(code,label)=>go({kind:'categories',code,label})}/>;
  if(top.kind==='categories')return <Groups rows={all.filter(r=>r.groupCode===g)} keyOf={r=>r.categoryCode} nameOf={r=>r.category} query={query} childLabel='subcategory' childPlural='subcategories' childKey={r=>r.subcategoryCode} onOpen={(code,label)=>go({kind:'subcategories',code,label})}/>;
  if(top.kind==='subcategories')return <Groups rows={all.filter(r=>r.categoryCode===c)} keyOf={r=>r.subcategoryCode} nameOf={r=>r.subcategory} query={query} childLabel='class' childPlural='classes' childKey={r=>r.code} onOpen={(code,label)=>go({kind:'classes',code,label})}/>;
  if(top.kind==='classes')return <Lazy items={all.filter(r=>r.subcategoryCode===s&&match(query,r.name,r.code))} empty='No asset classes match.' render={r=>
   <NodeCard key={r.code} icon={<Tag className='h-5 w-5'/>} title={r.name} code={r.code} onOpen={()=>go({kind:'class',code:r.code,label:r.name})}
    badges={<><Badge tone={MODE[r.maintenanceMode]?.tone||'muted'}>{MODE[r.maintenanceMode]?.label||r.maintenanceMode}</Badge>{r.engineeringAssetCode?<Badge tone='brand'>Full asset type</Badge>:null}<Badge tone='muted'>{plural(r.assemblies,'assembly','assemblies')}</Badge></>}/>}/>;
  if(top.kind==='class')return <ClassLevel key={top.code} code={top.code} tab={tab} setTab={setTab} canWrite={canWrite} onChanged={()=>classes.reload()}
   openGeneric={(code,label)=>go({kind:'generic',code,label})} openAuthored={(code,label)=>go({kind:'authored',code,label})}/>;
  if(top.kind==='generic')return <GenericLevel key={top.code} code={top.code} tab={tab} setTab={setTab} canWrite={canWrite} openActivity={a=>go({kind:'activity',code:a.code,label:a.name,data:{...a,generic:true}})}/>;
  if(top.kind==='authored')return <AuthoredLevel code={top.code} tab={tab} setTab={setTab} openActivity={a=>go({kind:'activity',code:a.code,label:a.name,data:a})}/>;
  if(top.kind==='activity')return <ActivityLevel a={top.data||{}} openTask={t=>go({kind:'task',code:t.code,label:t.name,data:{...t,generic:top.data?.generic===true}})}/>;
  return <TaskLevel t={top.data||{}} tab={tab} setTab={setTab}/>;
 })();

 return <div className='flex h-[calc(100dvh-13rem)] min-h-[26rem] flex-col rounded-2xl border border-line bg-panel'>
  <div className='shrink-0 space-y-2 border-b border-line p-3' data-browse-action-bar>
   <div className='flex items-center gap-2'>
    <button type='button' aria-label='Back' disabled={stack.length<2} onClick={()=>jump(stack.length-2)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-ink active:bg-page disabled:opacity-40'><ArrowLeft className='h-5 w-5'/></button>
    <nav ref={path} aria-label='Path' className='flex min-w-0 flex-1 gap-1 overflow-x-auto text-xs'>
     {stack.map((f,i)=><button key={i} type='button' onClick={()=>jump(i)} aria-current={i===stack.length-1?'page':undefined} className={'flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 '+(i===stack.length-1?'font-semibold text-ink':'text-soft')}>{i>0&&<ChevronRight className='h-3 w-3 text-muted'/>}<span className='max-w-[11rem] truncate'>{f.label}</span></button>)}
    </nav>
   </div>
   {searchable&&<label className='flex min-h-11 items-center gap-2 rounded-xl border border-line px-3'><Search className='h-4 w-4 shrink-0 text-muted'/><span className='sr-only'>Search this level</span>
    <input value={query} onChange={e=>setQuery(e.target.value)} placeholder={'Search '+top.label.toLowerCase()} className='min-w-0 flex-1 bg-transparent py-2 text-sm text-ink outline-none'/>
    {query&&<button type='button' aria-label='Clear search' onClick={()=>setQuery('')} className='flex h-9 w-9 items-center justify-center text-muted'><X className='h-4 w-4'/></button>}</label>}
   <div id='browse-tabs'/>
  </div>
  <div ref={scroller} className='min-h-0 flex-1 overflow-y-auto overscroll-contain p-3'>{body}</div>
 </div>;
}

function match(q:string,...v:unknown[]){const t=q.trim().toLowerCase();return !t||v.some(x=>String(x??'').toLowerCase().includes(t));}

/** Cards for one level of the class taxonomy (groups, categories or subcategories), with class counts. */
function Groups({rows,keyOf,nameOf,childKey,childLabel,childPlural,query,onOpen}:{rows:Row[];keyOf:(r:Row)=>string;nameOf:(r:Row)=>string;childKey:(r:Row)=>string;childLabel:string;childPlural?:string;query:string;onOpen:(code:string,label:string)=>void}){
 const items=useMemo(()=>{
  const m=new Map<string,{code:string;name:string;classes:number;full:number;children:Set<string>}>();
  for(const r of rows){const k=keyOf(r),x=m.get(k)||{code:k,name:nameOf(r)||k,classes:0,full:0,children:new Set<string>()};x.classes++;if(r.engineeringAssetCode)x.full++;x.children.add(childKey(r));m.set(k,x);}
  return [...m.values()].sort((a,b)=>a.code.localeCompare(b.code));
 },[rows,keyOf,nameOf,childKey]);
 return <Lazy items={items.filter(i=>match(query,i.name,i.code))} empty='Nothing matches.' render={i=>
  <NodeCard key={i.code} icon={<FolderTree className='h-5 w-5'/>} title={i.name} code={i.code} onOpen={()=>onOpen(i.code,i.name)}
   badges={<><Badge tone='muted'>{plural(i.children.size,childLabel,childPlural)}</Badge><Badge tone='muted'>{plural(i.classes,'class','classes')}</Badge>{i.full?<Badge tone='brand'>{i.full} on full asset type</Badge>:null}</>}/>}/>;
}

/** Renders a long list in pages as the user scrolls (only the content area scrolls). */
function Lazy<T>({items,render,empty}:{items:T[];render:(t:T)=>ReactNode;empty:string}){
 const [limit,setLimit]=useState(PAGE);
 const end=useRef<HTMLLIElement>(null);
 useEffect(()=>{setLimit(PAGE);},[items.length]);
 useEffect(()=>{
  const el=end.current;
  if(!el||limit>=items.length)return;
  if(typeof IntersectionObserver==='undefined'){setLimit(items.length);return;}
  const watch=new IntersectionObserver(seen=>{if(seen.some(s=>s.isIntersecting))setLimit(n=>n+PAGE);},{rootMargin:'240px'});
  watch.observe(el);return()=>watch.disconnect();
 },[limit,items.length]);
 if(!items.length)return <p className='rounded-xl border border-line p-3 text-sm text-muted'>{empty}</p>;
 return <ul className='space-y-2'>{items.slice(0,limit).map((t,i)=><li key={i}>{render(t)}</li>)}{limit<items.length&&<li ref={end} className='py-2 text-center text-xs text-muted'>Loading more…</li>}</ul>;
}

function NodeCard({icon,title,code,badges,detail,onOpen}:{icon:ReactNode;title:string;code?:string;badges?:ReactNode;detail?:ReactNode;onOpen?:()=>void}){
 const inner=<><span className='mt-0.5 shrink-0 text-brand'>{icon}</span>
  <span className='min-w-0 flex-1'><span className='block break-words text-sm font-semibold text-ink'>{title}</span>{code&&<span className='block font-mono text-xs text-soft'>{code}</span>}
   {detail&&<span className='mt-1 block text-xs text-soft'>{detail}</span>}{badges&&<span className='mt-2 flex flex-wrap gap-1 text-xs'>{badges}</span>}</span>
  {onOpen&&<ChevronRight className='mt-1 h-4 w-4 shrink-0 text-muted'/>}</>;
 const cls='flex w-full items-start gap-3 rounded-xl border border-line bg-panel p-3 text-left';
 return onOpen?<button type='button' onClick={onOpen} className={cls+' min-h-14 active:bg-page'}>{inner}</button>:<div className={cls}>{inner}</div>;
}

/** Tabs shown only where a level has more than one kind of content; rendered into the fixed action bar. */
function Tabs({tabs,tab,setTab}:{tabs:Array<{key:string;label:string;count?:number}>;tab:string;setTab:(t:string)=>void}){
 const [host,setHost]=useState<HTMLElement|null>(null);
 useEffect(()=>{setHost(document.getElementById('browse-tabs'));},[]);
 const current=tabs.some(t=>t.key===tab)?tab:tabs[0]?.key;
 useEffect(()=>{if(current&&current!==tab)setTab(current);},[current,tab,setTab]);
 if(tabs.length<2||!host)return null;
 return <Portal host={host}><div className='flex gap-2 overflow-x-auto' role='tablist' aria-label='Sections'>{tabs.map(t=><button key={t.key} role='tab' type='button' aria-selected={current===t.key} onClick={()=>setTab(t.key)} className={'min-h-11 shrink-0 whitespace-nowrap rounded-xl px-4 text-sm font-semibold '+(current===t.key?'bg-brand text-onbrand':'border border-line text-soft')}>{t.label}{t.count!==undefined?' ('+t.count+')':''}</button>)}</div></Portal>;
}
function Portal({host,children}:{host:HTMLElement;children:ReactNode}){return createPortal(children,host);}

function Header({title,code,lines,badges}:{title:string;code:string;lines?:Array<ReactNode>;badges?:ReactNode}){
 return <div className='mb-3 space-y-1 rounded-xl border border-line p-3'><p className='font-mono text-xs text-soft'>{code}</p><h3 className='break-words font-semibold text-ink'>{title}</h3>
  {(lines||[]).filter(Boolean).map((l,i)=><p key={i} className='text-sm text-soft'>{l}</p>)}{badges&&<div className='flex flex-wrap gap-1 pt-1 text-xs'>{badges}</div>}</div>;
}

/** A reason sheet for a direct admin change (no approval step): verified reason of 10–500 characters, audited. */
function ReasonSheet({title,summary,verb,onClose,onRun}:{title:string;summary:ReactNode;verb:string;onClose:()=>void;onRun:(reason:string)=>Promise<void>}){
 const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const r=reason.trim(),ok=r.length>=10&&r.length<=500;
 return <Sheet title={title} onClose={onClose} footer={<><Button type='button' variant='secondary' onClick={onClose}>Cancel</Button><Button type='button' busy={busy} disabled={busy||!ok} onClick={async()=>{setBusy(true);setError('');try{await onRun(r);onClose();}catch(e){setError(e instanceof Error?e.message:'The change failed.');}finally{setBusy(false);}}}>{verb}</Button></>}>
  <div className='space-y-3'>{summary}<TextArea label='Reason *' value={reason} maxLength={500} onChange={e=>setReason(e.target.value)} error={r.length>0&&r.length<10?'Enter at least 10 characters.':undefined} hint='Applies immediately. Recorded in the audit trail.'/>{error&&<Alert tone='error'>{error}</Alert>}</div>
 </Sheet>;
}

function ClassLevel({code,tab,setTab,canWrite,onChanged,openGeneric,openAuthored}:{code:string;tab:string;setTab:(t:string)=>void;canWrite:boolean;onChanged:()=>void;openGeneric:(code:string,label:string)=>void;openAuthored:(code:string,label:string)=>void}){
 const d=useLoad(()=>call<Row>('class',{code}),[code]);
 const [picking,setPicking]=useState(false),[target,setTarget]=useState<string|null>(null),[msg,setMsg]=useState('');
 if(d.loading&&!d.data)return <Spinner/>;
 if(d.error||!d.data)return <Alert tone='error'>{d.error||'Class unavailable.'}</Alert>;
 const x=d.data,c=x.assetClass,asm:Row[]=x.assemblies||[],attrs:Row[]=x.attributes||[],type:Row|null=x.assetType;
 const tabs=[...(type?[{key:'type',label:'Asset type',count:(type.assemblies||[]).length}]:[]),...(asm.length?[{key:'standard',label:'Standard assemblies',count:asm.length}]:[]),
  ...(attrs.length?[{key:'attributes',label:'Attributes',count:attrs.length}]:[]),...(x.scopeBasis?[{key:'scope',label:'Scope'}]:[]),{key:'link',label:'Asset type link'}];
 const cur=tabs.some(t=>t.key===tab)?tab:tabs[0].key;
 const mode=MODE[x.maintenanceMode]||{label:x.maintenanceMode,tone:'muted' as const};
 return <>
  <Tabs tabs={tabs} tab={tab} setTab={setTab}/>
  <Header title={c.name} code={c.code} lines={[c.description,life(c.usefulLifeYears)]} badges={<><Badge tone={mode.tone}>{mode.label}</Badge>{type?<Badge tone='brand'>{type.name}</Badge>:null}</>}/>
  {msg&&<div className='mb-3'><Alert tone='info'>{msg}</Alert></div>}
  {cur==='type'&&type&&<Lazy items={type.assemblies as Row[]} empty='No assemblies.' render={a=><NodeCard icon={<Cog className='h-5 w-5'/>} title={a.name||a.assemblyCode} code={a.assemblyCode} detail={[a.role,a.quantity?'Qty '+a.quantity:''].filter(Boolean).join(' · ')} badges={<Badge tone='brand'>Fully written</Badge>} onOpen={()=>openAuthored(a.assemblyCode,a.name||a.assemblyCode)}/>}/>}
  {cur==='standard'&&<>{type&&<p className='mb-2 text-xs text-soft'>Equipment of this class uses the asset type's fully written assemblies; the standard assemblies stay as reference.</p>}
   <Lazy items={asm} empty='No assemblies.' render={a=><NodeCard icon={<Boxes className='h-5 w-5'/>} title={a.name} code={a.assemblyCode} detail={a.mappingBasis} onOpen={()=>openGeneric(a.assemblyCode,a.name)}
    badges={<><Badge tone={a.reviewStatus==='approved'?'brand':'warn'}>{a.reviewStatus==='approved'?'Accepted':'Not yet accepted'}</Badge>{a.required?<Badge tone='muted'>Required</Badge>:null}{a.wholeAsset?<Badge tone='muted'>Whole asset</Badge>:null}</>}/>}/></>}
  {cur==='attributes'&&<Lazy items={attrs} empty='No attributes.' render={a=><NodeCard icon={<ListChecks className='h-5 w-5'/>} title={a.name||a.code} code={a.code} detail={[a.dataType,a.unit].filter(Boolean).join(' · ')} badges={a.required?<Badge tone='warn'>Required</Badge>:undefined}/>}/>}
  {cur==='scope'&&x.scopeBasis&&<NodeCard icon={<ShieldAlert className='h-5 w-5'/>} title={x.scopeBasis.basisName} detail={<>{x.scopeBasis.reason}<br/>Managed by {x.scopeBasis.managedBy}.</>}/>}
  {cur==='link'&&<div className='space-y-2'>
   <NodeCard icon={<Link2 className='h-5 w-5'/>} title={type?type.name:'No asset type linked'} code={type?.code} detail={type?'Equipment of this class loads this asset type\'s fully written assemblies.':'Equipment of this class loads its standard assemblies.'}/>
   {x.proposal&&x.proposal.assetCode!==c.engineeringAssetCode&&<NodeCard icon={<BadgeCheck className='h-5 w-5'/>} title={'Proposed: '+x.proposal.assetName} code={x.proposal.assetCode} detail={x.proposal.reason} badges={<Badge tone={x.proposal.confidence==='high'?'brand':'warn'}>{x.proposal.confidence==='high'?'High confidence':'Medium confidence'}</Badge>}/>}
   {canWrite&&<div className='flex flex-wrap gap-2'>
    {x.proposal&&x.proposal.assetCode!==c.engineeringAssetCode&&<Button type='button' onClick={()=>setTarget(x.proposal.assetCode)}><BadgeCheck className='h-4 w-4'/>Apply proposal</Button>}
    <Button type='button' variant='secondary' onClick={()=>setPicking(true)}><Link2 className='h-4 w-4'/>Change link</Button>
    {type&&<Button type='button' variant='secondary' onClick={()=>setTarget('')}><Undo2 className='h-4 w-4'/>Remove link</Button>}</div>}
  </div>}
  {picking&&<SelectionSheet title='Asset type for this class' options={(x.assets as Row[]).map(a=>({value:a.code,label:a.name+' · '+a.code,group:a.assetGroup,disabled:a.code===c.engineeringAssetCode}))} selected={c.engineeringAssetCode||''} onCancel={()=>setPicking(false)} onConfirm={v=>{setPicking(false);setTarget(v);}}/>}
  {target!==null&&<ReasonSheet title={target?'Link asset type':'Remove asset type link'} verb={target?'Apply link':'Remove link'} onClose={()=>setTarget(null)}
   summary={<p className='text-sm text-soft'>{c.name} → {target?((x.assets as Row[]).find(a=>a.code===target)?.name||target):'no asset type (standard assemblies)'}. Existing equipment switches from its page in Organization design.</p>}
   onRun={async reason=>{const r=await call<{applied:number;failures:string[]}>('class-links/apply',{items:[{classCode:c.code,assetCode:target}],reason});if(r.failures.length)throw new Error(r.failures.join('; '));setMsg(target?'Link applied.':'Link removed.');d.reload();onChanged();}}/>}
 </>;
}

function GenericLevel({code,tab,setTab,canWrite,openActivity}:{code:string;tab:string;setTab:(t:string)=>void;canWrite:boolean;openActivity:(a:Row)=>void}){
 const d=useLoad(()=>call<{assembly:Row;activities:Row[]}>('standard-type',{code}),[code]);
 const [action,setAction]=useState<'approve'|'revoke'|null>(null),[msg,setMsg]=useState('');
 if(d.loading&&!d.data)return <Spinner/>;
 if(d.error||!d.data)return <Alert tone='error'>{d.error||'Assembly unavailable.'}</Alert>;
 const a=d.data.assembly,acts=d.data.activities||[],na:Row[]=a.subcategoryExclusions||[],fms:Row[]=a.failureModes||[],accepted=a.reviewStatus?.state==='approved';
 const tabs=[{key:'activities',label:'Activities',count:acts.length},...(fms.length?[{key:'fmea',label:'Failure modes',count:fms.length}]:[]),...(na.length?[{key:'na',label:'Not applicable',count:na.length}]:[])];
 const cur=tabs.some(t=>t.key===tab)?tab:'activities';
 return <>
  <Tabs tabs={tabs} tab={tab} setTab={setTab}/>
  <Header title={a.name} code={a.code} lines={[a.function||a.description,accepted?'Accepted by '+a.reviewStatus.approvedBy:'']} badges={<><Badge tone='muted'>Standard type</Badge><Badge tone={accepted?'brand':'warn'}>{accepted?'Accepted':'Not yet accepted'}</Badge></>}/>
  {canWrite&&<div className='mb-3 flex flex-wrap gap-2'>{accepted?<Button type='button' variant='secondary' onClick={()=>setAction('revoke')}><Undo2 className='h-4 w-4'/>Revoke acceptance</Button>:<Button type='button' onClick={()=>setAction('approve')}><BadgeCheck className='h-4 w-4'/>Accept</Button>}</div>}
  {msg&&<div className='mb-3'><Alert tone='info'>{msg}</Alert></div>}
  {cur==='activities'&&<Lazy items={acts} empty='No activities.' render={x=><NodeCard icon={<Wrench className='h-5 w-5'/>} title={x.name} code={x.code} onOpen={()=>openActivity(x)}
   detail={[x.maintenanceSubcategoryCode,x.frequency?('Every '+(x.frequency.cycleLength>1?x.frequency.cycleLength+' ':'')+x.frequency.unit+(x.frequency.cycleLength>1?'s':'')):'On condition',minutes(x)?minutes(x)+' min':''].filter(Boolean).join(' · ')}
   badges={<><Badge tone='muted'>{plural((x.tasks||[]).length,'task')}</Badge>{x.riskLevelCode?<Badge tone='warn'>{x.riskLevelCode}</Badge>:null}</>}/>}/>}
  {cur==='fmea'&&<Lazy items={fms} empty='None.' render={x=><NodeCard icon={<ShieldAlert className='h-5 w-5'/>} title={x.failureMode} code={x.code} detail={[x.mechanism,x.endEffect,x.failureMasterLabel].filter(Boolean).join(' · ')} badges={<><Badge tone='warn'>RPN {x.rpn}</Badge><Badge tone={x.criticality==='High'?'danger':'muted'}>{x.criticality}</Badge></>}/>}/>}
  {cur==='na'&&<Lazy items={na} empty='None.' render={x=><NodeCard icon={<X className='h-5 w-5'/>} title={x.subcategoryCode} detail={x.reason}/>}/>}
  {action&&<ReasonSheet title={action==='approve'?'Accept standard type':'Revoke acceptance'} verb={action==='approve'?'Accept':'Revoke'} onClose={()=>setAction(null)}
   summary={<p className='text-sm text-soft'>{a.name} · {plural(acts.length,'activity','activities')}. Acceptance never authorizes execution; sites still adopt activities under their own review.</p>}
   onRun={async reason=>{const r=await call<{changed:number;failures:string[]}>('standard-types/set',{codes:[a.code],action,reason});if(r.failures.length)throw new Error(r.failures.join('; '));setMsg(action==='approve'?'Accepted.':'Acceptance revoked.');d.reload();}}/>}
 </>;
}

function AuthoredLevel({code,tab,setTab,openActivity}:{code:string;tab:string;setTab:(t:string)=>void;openActivity:(a:Row)=>void}){
 const d=useLoad(()=>call<{assembly:Row}>('assembly',{code}),[code]);
 if(d.loading&&!d.data)return <Spinner/>;
 if(d.error||!d.data)return <Alert tone='error'>{d.error||'Assembly unavailable.'}</Alert>;
 const a=d.data.assembly,acts:Row[]=a.activities||[],fms:Row[]=a.failureModes||[],comps:Row[]=Array.isArray(a.components)?a.components.map((c:unknown)=>typeof c==='string'?{name:c}:c as Row):[],na:Row[]=a.subcategoryExclusions||[];
 const tabs=[{key:'activities',label:'Activities',count:acts.length},...(fms.length?[{key:'fmea',label:'Failure modes',count:fms.length}]:[]),...(comps.length?[{key:'components',label:'Components',count:comps.length}]:[]),...(na.length?[{key:'na',label:'Not applicable',count:na.length}]:[])];
 const cur=tabs.some(t=>t.key===tab)?tab:'activities';
 return <>
  <Tabs tabs={tabs} tab={tab} setTab={setTab}/>
  <Header title={a.name} code={a.code} lines={[a.function||a.description]} badges={<><Badge tone='brand'>Fully written</Badge>{a.family?<Badge tone='muted'>{a.family}</Badge>:null}</>}/>
  {cur==='activities'&&<Lazy items={acts} empty='No activities.' render={x=><NodeCard icon={<Wrench className='h-5 w-5'/>} title={x.name} code={x.code} onOpen={()=>openActivity(x)}
   detail={[x.subcategoryName||x.subcategoryCode,x.frequencyLabel,minutes(x)?minutes(x)+' min':''].filter(Boolean).join(' · ')}
   badges={<><Badge tone='muted'>{plural((x.tasks||[]).length,'task')}</Badge>{x.maxResidualScore?<Badge tone='warn'>Residual {x.maxResidualScore}</Badge>:null}</>}/>}/>}
  {cur==='fmea'&&<Lazy items={fms} empty='None.' render={x=><NodeCard icon={<ShieldAlert className='h-5 w-5'/>} title={x.failureMode||x.failureMasterLabel} code={x.code} detail={[x.component,x.mechanism,x.endEffect].filter(Boolean).join(' · ')} badges={<>{x.rpn?<Badge tone='warn'>RPN {x.rpn}</Badge>:null}{x.criticality?<Badge tone='muted'>{x.criticality}</Badge>:null}</>}/>}/>}
  {cur==='components'&&<Lazy items={comps} empty='None.' render={x=><NodeCard icon={<Layers className='h-5 w-5'/>} title={String(x.name||x.code||'')} code={x.code}/>}/>}
  {cur==='na'&&<Lazy items={na} empty='None.' render={x=><NodeCard icon={<X className='h-5 w-5'/>} title={x.subcategoryCode||x.code} detail={x.reason}/>}/>}
 </>;
}

function ActivityLevel({a,openTask}:{a:Row;openTask:(t:Row)=>void}){
 const tasks:Row[]=[...(a.tasks||[])].sort((x,y)=>Number(x.sequence||0)-Number(y.sequence||0));
 return <>
  <Header title={a.name} code={a.code} lines={[a.objective||a.description||a.expectedEndState,[a.subcategoryName||a.maintenanceSubcategoryCode,a.frequencyLabel,minutes(a)?minutes(a)+' min':'',a.trigger].filter(Boolean).join(' · ')]}
   badges={<>{a.generic?<Badge tone='muted'>Standard</Badge>:<Badge tone='brand'>Fully written</Badge>}{(a.permits||[]).map((p:string)=><Badge key={p} tone='warn'>{p}</Badge>)}</>}/>
  <Lazy items={tasks} empty='No tasks.' render={t=><NodeCard icon={<ListChecks className='h-5 w-5'/>} title={(t.sequence?t.sequence+'. ':'')+t.name} code={t.code} onOpen={()=>openTask(t)}
   detail={[t.stage,minutes(t)?minutes(t)+' min':'',(t.requiredSkills||t.competencies||[]).slice(0,3).join(', ')].filter(Boolean).join(' · ')}
   badges={<>{Array.isArray(t.steps)?<Badge tone='muted'>{plural(t.steps.length,'step')}</Badge>:null}{Array.isArray(t.risks)?<Badge tone='muted'>{plural(t.risks.length,'risk')}</Badge>:Array.isArray(t.riskProfileRefs)?<Badge tone='muted'>{plural(t.riskProfileRefs.length,'risk scenario')}</Badge>:null}</>}/>}/>
 </>;
}

/** Lowest level: a task. Fully written tasks have steps and assessed risks (tabs); standard tasks show their scope. */
function TaskLevel({t,tab,setTab}:{t:Row;tab:string;setTab:(t:string)=>void}){
 const steps:Row[]=Array.isArray(t.steps)?t.steps:[],risks:Row[]=Array.isArray(t.risks)?t.risks:[];
 const tabs=[{key:'details',label:'Details'},...(steps.length?[{key:'steps',label:'Steps',count:steps.length}]:[]),...(risks.length?[{key:'risks',label:'Risks',count:risks.length}]:[])];
 const cur=tabs.some(x=>x.key===tab)?tab:'details';
 const facts:Array<[string,unknown]>=[['Stage',t.stage],['Machine state',t.machineState],['Safety class',t.decision?.verdict?[t.decision.verdict.code,t.decision.verdict.label].filter(Boolean).join(' · ')+(t.decision.verdict.reason?' — '+t.decision.verdict.reason:''):''],['Permits',(t.permitCodes||[]).join(', ')],['Duration',minutes(t)?minutes(t)+' minutes':''],['Duration basis',t.durationBasis],['Skills',(t.requiredSkills||t.competencies||[]).join(', ')],['Crew',Array.isArray(t.crew)?t.crew.map((c:Row)=>c.role||c.name||c).join(', '):t.crew],
  ['Tools',Array.isArray(t.tools)?t.tools.map((x:Row)=>x.name||x).join(', '):''],['PPE',(t.ppeCodes||[]).join(', ')],['Risk scenarios',(t.riskProfileRefs||[]).join(', ')],['Scope',t.scope],['Acceptance criteria',Array.isArray(t.acceptanceCriteria)?t.acceptanceCriteria.join('; '):t.acceptanceCriteria],['Expected end state',t.expectedEndState],['Completion evidence',t.completionEvidence],['Safety',t.safetyApplicability]];
 return <>
  <Tabs tabs={tabs} tab={tab} setTab={setTab}/>
  <Header title={t.name} code={t.code} lines={[t.objective]} badges={t.generic?<Badge tone='muted'>Standard</Badge>:<Badge tone='brand'>Fully written</Badge>}/>
  {cur==='details'&&<dl className='space-y-2 text-sm'>{facts.filter(([,v])=>v!==undefined&&v!==null&&String(v).trim()).map(([k,v])=><div key={k} className='rounded-xl border border-line p-3'><dt className='text-xs text-muted'>{k}</dt><dd className='break-words text-ink'>{typeof v==='object'?JSON.stringify(v):String(v)}</dd></div>)}</dl>}
  {cur==='steps'&&<Lazy items={steps} empty='No steps.' render={s=><NodeCard icon={<span className='flex h-5 w-5 items-center justify-center rounded-full border border-line text-[11px] font-semibold'>{s.step}</span>} title={s.title||s.instruction} detail={[s.title?s.instruction:'',s.expectedResult?'Expect: '+s.expectedResult:'',[s.phase,s.minutes?s.minutes+' min':''].filter(Boolean).join(' · ')].filter(Boolean).join(' — ')}
   badges={<>{s.critical?<Badge tone='danger'>Critical</Badge>:null}{s.holdPoint?<Badge tone='warn'>Hold point</Badge>:null}{s.record?<Badge tone='muted'>Record</Badge>:null}</>}/>}/>}
  {cur==='risks'&&<Lazy items={risks} empty='No risks.' render={r=><NodeCard icon={<ShieldAlert className='h-5 w-5'/>} title={r.hazardLabel||r.hazardCode} code={r.code}
   detail={<>{[r.hazardCategory,r.energySourceLabel].filter(Boolean).join(' · ')}{r.exposure?<span className='mt-1 block'>Exposure: {r.exposure}</span>:null}{r.consequence?<span className='mt-1 block'>Consequence: {r.consequence}</span>:null}
    {Array.isArray(r.mitigations)&&r.mitigations.length>0&&<span className='mt-2 block'><span className='block font-semibold text-ink'>Controls</span>{r.mitigations.map((m:Row,i:number)=><span key={i} className='mt-1 block'>{(m.sequence||i+1)+'. '}{m.controlLabel||m.label||m.controlCode}{m.critical?' (critical)':''}{m.instruction?' — '+m.instruction:''}</span>)}</span>}</>}
   badges={<>{r.initial?<Badge tone='warn'>Initial {r.initial.score}{r.initial.band?' · '+r.initial.band:''}</Badge>:null}{r.residual?<Badge tone='brand'>Residual {r.residual.score}{r.residual.band?' · '+r.residual.band:''}</Badge>:null}</>}/>}/>}
 </>;
}
