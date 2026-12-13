import {useEffect,useRef,useState} from 'react';
import {appConfirm} from '../components/dialogs';
import {useQuickLeave} from './quickNavigation';
import {ArrowLeft,CalendarDays,CheckCircle2,ChevronDown,ChevronLeft,ChevronRight,ClipboardCheck,Info,Menu,Plus,RefreshCw,Settings,TrendingUp,X} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {navigate} from '../lib/route';
import {Card,Spinner,useLoad} from '../admin/kit';
import {Alert} from '../components/ui';
type Row=Record<string,any>;
type Dashboard={libraryVersion:string;sourceStatus:string;processPacks:Row[];scopes:Row[];programmes:Row[];assessments:Row[];today:string};
type Section={run:Row;revision:string;runRevision:string;classification:Row;items:Row[];criteria:Row[];results:Row[];canAssess:boolean;canReview:boolean};
const api='/api/org/quality/haccp/';
const frequencies=[['weekly','Weekly'],['monthly','Monthly'],['half_yearly','Half yearly'],['yearly','Yearly']];
const fmt=(v:unknown)=>typeof v==='number'?v.toFixed(1)+'%':'—';
const label=(s:string)=>String(s||'').replaceAll('_',' ');
const input='w-full min-h-11 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink';
const btn='min-h-11 rounded-lg border border-line px-3 py-2 text-sm font-medium text-ink disabled:opacity-50';
const primary='min-h-11 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const tone=(v:number|null)=>v===null?'#64748b':v<40?'#dc2626':v<60?'#ea580c':v<75?'#ca8a04':v<90?'#65a30d':'#15803d';
function Score({name,value,sub}:{name:string;value:string;sub?:string}){return <Card><p className="text-xs text-muted">{name}</p><p className="text-2xl font-semibold text-ink">{value}</p>{sub&&<p className="text-xs text-muted">{sub}</p>}</Card>}
function Trend({runs,target}:{runs:Row[];target:number}){
 const list=[...runs].sort((a,b)=>String(a.scheduledDate).localeCompare(String(b.scheduledDate))).filter(r=>typeof r.score?.maturity==='number');
 if(!list.length)return <p className="text-sm text-muted">Review the first assessment to establish a trend.</p>;
 const w=640,h=210,left=45,right=15,top=14,bottom=35,x=(i:number)=>left+(list.length===1?(w-left-right)/2:i*(w-left-right)/(list.length-1)),y=(v:number)=>top+(100-v)*(h-top-bottom)/100;
 return <div className="overflow-x-auto"><svg role="img" aria-label="Reviewed maturity and target trend" viewBox="0 0 640 210" className="w-full min-w-80">
 {[0,25,50,75,100].map(v=><g key={v}><line x1={left} y1={y(v)} x2={w-right} y2={y(v)} stroke="currentColor" opacity=".14"/><text x={left-6} y={y(v)+4} textAnchor="end" fontSize="10" fill="currentColor">{v}%</text></g>)}
 <polyline fill="none" stroke="#ca8a04" strokeWidth="2" strokeDasharray="6 4" points={list.map((r,i)=>x(i)+','+y(Number(r.targetScore??target))).join(' ')}/>
 <polyline fill="none" stroke="#0d9488" strokeWidth="3" points={list.map((r,i)=>x(i)+','+y(r.score.maturity)).join(' ')}/>
 {list.map((r,i)=><g key={r.id}><circle cx={x(i)} cy={y(r.score.maturity)} r="4.5" fill="#0d9488"/><title>{r.scheduledDate}: {fmt(r.score.maturity)}; target {fmt(r.targetScore)}</title>{(list.length<=6||i===0||i===list.length-1)&&<text x={x(i)} y={h-13} textAnchor="middle" fill="currentColor" fontSize="10">{r.scheduledDate}</text>}</g>)}</svg><p className="text-xs text-muted">Solid: reviewed maturity · dashed: target at each assessment. Only comparable scope and library versions should be interpreted as an improvement trend.</p></div>;
}
function Setup({data,existing,onCancel,onSave}:{data:Dashboard;existing?:Row;onCancel:()=>void;onSave:(b:Row)=>Promise<void>}){
 const [name,setName]=useState(existing?.name??''),[scopeId,setScope]=useState(existing?.scopeId??''),[frequency,setFrequency]=useState(existing?.frequency??'monthly'),[anchorDate,setAnchor]=useState(existing?.anchorDate??data.today),[target,setTarget]=useState(String(existing?.targetScore??80)),[packs,setPacks]=useState<string[]>(existing?.packs??[]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function save(){setBusy(true);setError('');try{await onSave({...(existing?{id:existing.id,revision:existing.revision}:{}),name,scopeId,frequency,anchorDate,targetScore:Number(target),packs});}catch(e){setError(String(e instanceof Error?e.message:e));}finally{setBusy(false)}}
 return <Card><h2 className="font-semibold text-ink">{existing?'Edit assessment programme':'Configure assessment programme'}</h2><p className="mb-4 text-sm text-muted">Every programme covers the universal 806 criteria plus selected beverage process packs. Scope and targets are captured in each assessment.</p>
 {error&&<Alert tone="error">{error}</Alert>}<form onSubmit={e=>{e.preventDefault();void save()}} className="space-y-3">
 <label className="block text-sm">Programme name<input className={input} required maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
 <label className="block text-sm">Organizational scope<select className={input} required value={scopeId} disabled={!!existing} onChange={e=>setScope(e.target.value)}><option value="">Select organization node</option>{data.scopes.filter(x=>x.canConfigure).map(x=><option key={x.id} value={x.id}>{x.path} ({label(x.level)})</option>)}</select></label>
 <div className="grid gap-3 sm:grid-cols-3"><label className="text-sm">Assessment frequency<select className={input} value={frequency} onChange={e=>setFrequency(e.target.value)}>{frequencies.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label className="text-sm">First scheduled assessment<input className={input} type="date" required value={anchorDate} onChange={e=>setAnchor(e.target.value)}/></label><label className="text-sm">Target maturity (%)<input className={input} type="number" required min="0" max="100" step="0.1" value={target} onChange={e=>setTarget(e.target.value)}/></label></div>
 <fieldset><legend className="font-semibold text-sm mb-2">Applicable process packs</legend><div className="grid gap-2 sm:grid-cols-2">{data.processPacks.map(p=><label key={p.pack_id} className="flex items-start gap-2 rounded-lg border border-line p-3 text-sm"><input type="checkbox" className="mt-1" checked={packs.includes(p.pack_id)} onChange={e=>setPacks(old=>e.target.checked?[...old,p.pack_id]:old.filter(x=>x!==p.pack_id))}/><span>{p.title??p.name??p.pack_id}<span className="block text-xs text-muted">{p.pack_id}</span></span></label>)}</div></fieldset>
 <div className="flex gap-2"><button type="submit" className={primary} disabled={busy}>Save programme</button><button type="button" className={btn} onClick={onCancel}>Cancel</button></div></form></Card>
}
const scoreNames=['Absent','Reactive','Developing','Established','Managed','Optimized'];
const scoreColors=['#b91c1c','#dc2626','#ea580c','#ca8a04','#65a30d','#15803d'];
type SavedSnapshot={score:Row;results?:Row[];revision?:string;runRevision?:string;run?:Row;refreshRequired?:boolean};
type Stats={maturity:number|null;total:number;completed:number;assessed:number;na:number;mandatory:number;conforming:number;critical:number};
const isDone=(r?:Row)=>r?.status==='assessed'||r?.status==='na';
// Mirrors backend calculateHaccpScore so the header updates on the tap, before the server confirms.
const isCritical=(c:Row,r:Row)=>r.critical==='yes'||(r.critical!=='no'&&c.critical_gate_candidate===true);
const isGap=(c:Row,r?:Row)=>!!r&&r.status==='assessed'&&isCritical(c,r)&&(r.score<3||r.compliance==='nonconforming'||r.criticalFailure===true);
function sectionStats(criteria:Row[],get:(id:string)=>Row|undefined):Stats{
 let w=0,s=0,completed=0,assessed=0,na=0,mandatory=0,conforming=0,critical=0;
 for(const c of criteria){const r=get(c.criterion_id);if(!r)continue;
  if(r.status==='na'){na++;completed++;continue}
  if(r.status!=='assessed')continue;
  completed++;assessed++;w+=c.criticality_weight;s+=r.score*c.criticality_weight;
  if(r.mandatory==='yes'&&['conforming','nonconforming'].includes(r.compliance)){mandatory++;if(r.compliance==='conforming')conforming++}
  if(isGap(c,r))critical++;
 }
 return {maturity:w?s/(w*5)*100:null,total:criteria.length,completed,assessed,na,mandatory,conforming,critical};
}
const payloadOf=(r:Row)=>({criterionId:r.criterionId,status:r.status,score:r.score??null,mandatory:r.mandatory??'',compliance:r.compliance==='not_mandatory'?'':r.compliance??'',critical:r.critical??'',criticalReason:r.criticalReason??'',criticalFailure:r.criticalFailure===true,evidence:r.evidence??'',finding:r.finding??'',naReason:r.naReason??''});
const errText=(e:unknown)=>e instanceof Error?e.message:String(e);
const chip=(on:boolean)=>'min-h-11 rounded-lg border px-3 text-sm font-semibold '+(on?'border-brand bg-brandsoft/20 text-brand':'border-line text-ink');
const field='w-full min-h-11 rounded-lg border border-line bg-page px-3 py-2 text-base text-ink';
function Metric({label,value,sub,color}:{label:string;value:string;sub?:string;color?:string}){
 return <div className="min-w-0 rounded-xl border border-line bg-page px-2 py-1.5"><p className="truncate text-[11px] leading-tight text-muted">{label}</p><p className="truncate text-lg font-bold leading-tight tabular-nums" style={color?{color}:undefined}>{value}</p>{sub&&<p className="truncate text-[11px] leading-tight text-muted">{sub}</p>}</div>;
}
function Bar({value,color}:{value:number;color?:string}){return <div className="h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-brand transition-[width] duration-300" style={{width:Math.max(0,Math.min(100,value))+'%',...(color?{background:color}:{})}}/></div>}
function Assessment({run,onBack,onChanged}:{run:Row;programme?:Row;onBack:()=>void;onChanged:()=>void}){
 const [runState,setRun]=useState<Row>(run);
 const startAreas=(run.score?.areas??[]) as Row[];
 const [sectionId,setSectionId]=useState<string>(startAreas.find(a=>a.completed<a.total)?.id??startAreas[0]?.id??'01');
 const cache=useRef(new Map<string,Section>()),local=useRef(new Map<string,Row>()),pending=useRef(new Map<string,string>());
 const [,setTick]=useState(0);const bump=()=>setTick(t=>t+1);
 const [selected,setSelected]=useState(''),[loading,setLoading]=useState(true),[error,setError]=useState(''),[saveState,setSaveState]=useState<'idle'|'saving'|'saved'|'error'>('idle');
 const [sheet,setSheet]=useState<''|'areas'|'items'>(''),[query,setQuery]=useState(''),[details,setDetails]=useState(false),[guide,setGuide]=useState(false),[levels,setLevels]=useState(false);
 const [note,setNote]=useState(''),[confirmed,setConfirmed]=useState(false),[naApproved,setNaApproved]=useState(false),[busy,setBusy]=useState(false);
 const running=useRef(false),textTimer=useRef(0),advanceTimer=useRef(0),entry=useRef<'open'|'last'>('open'),body=useRef<HTMLElement>(null),swipe=useRef<{x:number;y:number}|null>(null);
 const section=cache.current.get(sectionId)??null;
 const get=(id:string,s:Section|null=section)=>local.current.get(id)??s?.results.find(r=>r.criterionId===id);
 const status=String(runState.status??''),editable=['in_progress','returned'].includes(status)&&!!section?.canAssess;
 // Live metrics: cached categories are recomputed from local taps; the rest come from the last server rollup.
 const serverAreas=(runState.score?.areas??[]) as Row[];
 const areas=serverAreas.map(a=>{const s=cache.current.get(a.id);if(!s)return a;const results=new Map(s.results.map(r=>[r.criterionId,r]));return {...a,...sectionStats(s.criteria,id=>local.current.get(id)??results.get(id))}});
 let wSum=0,mSum=0;for(const a of areas)if(typeof a.maturity==='number'){wSum+=a.weight;mSum+=a.maturity*a.weight}
 const overall=wSum?mSum/wSum:null,done=areas.reduce((n,a)=>n+(a.completed??0),0),total=Number(runState.score?.total)||areas.reduce((n,a)=>n+(a.total??0),0),assessedAll=areas.reduce((n,a)=>n+(a.assessed??0),0);
 const perArea=areas.every(a=>typeof a.critical==='number');
 const criticalAll=perArea?areas.reduce((n,a)=>n+a.critical,0):Number(runState.score?.critical??0);
 const mand=perArea?areas.reduce((n,a)=>n+a.mandatory,0):Number(runState.score?.mandatory??0),conf=perArea?areas.reduce((n,a)=>n+a.conforming,0):Number(runState.score?.conforming??0);
 const area=areas.find(a=>a.id===sectionId),areaIndex=areas.findIndex(a=>a.id===sectionId);
 const criteria=section?.criteria??[],index=Math.max(0,criteria.findIndex(c=>c.criterion_id===selected)),criterion=criteria[index],result=criterion?get(criterion.criterion_id):undefined;
 const complete=total>0&&done===total&&assessedAll>0,target=Number(runState.targetScore);
 async function fetchSection(id:string){const s=await callBackend<Section>(api+'section',{id:run.id,classificationId:id});cache.current.set(id,s);setRun(r=>String(s.run.updatedAt??'')>=String(r.updatedAt??'')?s.run:r);return s}
 useEffect(()=>{let live=true;const pick=(s:Section)=>{const list=s.criteria,open=list.find(c=>!isDone(get(c.criterion_id,s)));setSelected((entry.current==='last'?list.at(-1):open??list[0])?.criterion_id??'');entry.current='open'};
  const cached=cache.current.get(sectionId);
  if(cached){pick(cached);setLoading(false);bump()}
  else{setLoading(true);setError('');fetchSection(sectionId).then(s=>{if(live){pick(s);bump()}}).catch(e=>{if(live)setError(errText(e))}).finally(()=>{if(live)setLoading(false)})}
  // Prefetch the next category so moving on is instant.
  const next=serverAreas[serverAreas.findIndex(a=>a.id===sectionId)+1];if(next&&!cache.current.has(next.id))void fetchSection(next.id).catch(()=>undefined);
  return()=>{live=false}},[sectionId]);
 useEffect(()=>{const prev=document.body.style.overflow;document.body.style.overflow='hidden';const unload=(e:BeforeUnloadEvent)=>{if(pending.current.size||running.current){e.preventDefault();e.returnValue=''}};window.addEventListener('beforeunload',unload);return()=>{document.body.style.overflow=prev;window.removeEventListener('beforeunload',unload);clearTimeout(textTimer.current);clearTimeout(advanceTimer.current)}},[]);
 useEffect(()=>{body.current?.scrollTo({top:0});setGuide(false);setLevels(false);setDetails(false)},[selected]);
 async function runQueue(){
  if(running.current)return true;running.current=true;setSaveState('saving');let ok=true,retries=0;
  try{while(pending.current.size){
   const sec=pending.current.values().next().value as string,ids=[...pending.current].filter(([,s])=>s===sec).map(([k])=>k).slice(0,100),s=cache.current.get(sec);
   ids.forEach(k=>pending.current.delete(k));if(!s)continue;
   const sent=new Map(ids.map(k=>[k,local.current.get(k)]));
   try{
    const saved=await callBackend<SavedSnapshot>(api+'save',{id:run.id,classificationId:sec,revision:s.revision,results:[...sent.values()].filter(Boolean).map(r=>payloadOf(r as Row))});
    retries=0;
    if(saved.results&&saved.revision&&saved.run){cache.current.set(sec,{...s,results:saved.results,revision:saved.revision,runRevision:saved.runRevision??s.runRevision,run:saved.run});setRun(saved.run)}else await fetchSection(sec);
    ids.forEach(k=>{if(!pending.current.has(k)&&local.current.get(k)===sent.get(k))local.current.delete(k)});bump();
   }catch(e){
    ids.forEach(k=>{if(!pending.current.has(k))pending.current.set(k,sec)});const m=errText(e);
    // Another assessor saved this category: take their revision and re-send only our taps.
    if(/reload|changed/i.test(m)&&retries<2){retries++;try{await fetchSection(sec)}catch{/* reported below if it keeps failing */}continue}
    setError(m);ok=false;break;
   }
  }}finally{running.current=false}
  setSaveState(ok?'saved':'error');if(ok)setError('');return ok;
 }
 async function flushAll(){clearTimeout(textTimer.current);for(let i=0;i<100&&(running.current||pending.current.size);i++){if(running.current)await new Promise(r=>setTimeout(r,100));else if(!await runQueue())return false}return !pending.current.size}
 function edit(c:Row,patch:Row,later=false){
  if(!editable)return;
  const base=get(c.criterion_id)??{criterionId:c.criterion_id,status:'unassessed'};
  local.current.set(c.criterion_id,{...base,...patch,criterionId:c.criterion_id});pending.current.set(c.criterion_id,c.classification_id);setSaveState('saving');bump();
  clearTimeout(textTimer.current);if(later)textTimer.current=window.setTimeout(()=>void runQueue(),700);else void runQueue();
 }
 function nextOpen(fromId:string){
  const i=criteria.findIndex(c=>c.criterion_id===fromId),open=(c:Row)=>!isDone(get(c.criterion_id));
  const after=criteria.slice(i+1).find(open)??criteria.slice(0,i).find(open);
  if(after){setSelected(after.criterion_id);return}
  const nextArea=[...areas.slice(areaIndex+1),...areas.slice(0,areaIndex)].find(a=>a.completed<a.total);
  if(nextArea){entry.current='open';setSectionId(nextArea.id);return}
  if(i<criteria.length-1)setSelected(criteria[i+1].criterion_id);
 }
 function tap(c:Row,n:number|'na'){
  if(!editable)return;clearTimeout(advanceTimer.current);
  const r=get(c.criterion_id);
  // Tapping the current answer again clears it, so a slip costs one tap.
  if(n==='na'?r?.status==='na':r?.status==='assessed'&&r.score===n){edit(c,{status:'unassessed',score:null});return}
  edit(c,n==='na'?{status:'na',score:null}:{status:'assessed',score:n,...(n<3&&r?.compliance==='conforming'?{compliance:'nonconforming'}:{})});
  if(!details)advanceTimer.current=window.setTimeout(()=>nextOpen(c.criterion_id),200);
 }
 function move(d:number){
  clearTimeout(advanceTimer.current);const t=criteria[index+d];if(t){setSelected(t.criterion_id);return}
  const a=areas[areaIndex+d];if(a){entry.current=d<0?'last':'open';setSectionId(a.id)}
 }
 async function leave(){if(await flushAll()||await appConfirm('Some taps are not saved yet. Leave anyway?'))onBack()}
 useQuickLeave(async()=>await flushAll()||await appConfirm('Some taps are not saved yet. Leave anyway?'));
 async function transition(action:string,decision?:string){
  if(action==='submit'&&!await appConfirm('Submit this assessment for independent review? Scores lock until it is returned.'))return;
  if(!await flushAll())return;setBusy(true);setError('');
  try{await callBackend(api+action,{id:run.id,decision,note,confirmReview:confirmed,approveNa:naApproved});cache.current.clear();await fetchSection(sectionId);bump();onChanged()}catch(e){setError(errText(e))}finally{setBusy(false)}
 }
 useEffect(()=>{const key=(e:KeyboardEvent)=>{const t=e.target as HTMLElement;if(sheet||/INPUT|TEXTAREA|SELECT/.test(t?.tagName??'')||e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key==='ArrowRight')move(1);else if(e.key==='ArrowLeft')move(-1);else if(criterion&&/^[0-5]$/.test(e.key))tap(criterion,Number(e.key));else if(criterion&&e.key.toLowerCase()==='n')tap(criterion,'na');else return;e.preventDefault()};
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)});
 const prev=result?.previous as Row|undefined,score=result?.status==='assessed'?Number(result.score):null,na=result?.status==='na';
 const shown=score??(typeof prev?.score==='number'&&!na?prev.score:null);
 const items=section?.items??[],item=items.find(i=>i.item_id===criterion?.item_id);
 const saveLabel=saveState==='saving'?'Saving…':saveState==='error'?'Not saved':saveState==='saved'?'Saved':'';
 const filtered=criteria.filter(c=>!query||(c.criterion_id+' '+c.title+' '+c.assessment_question).toLowerCase().includes(query.toLowerCase()));
 return <div className="fixed inset-0 z-[70] flex flex-col bg-page text-ink" style={{paddingTop:'env(safe-area-inset-top)'}}>
 <header className="shrink-0 border-b border-line bg-panel px-3 pb-2 pt-2">
  <div className="flex items-center gap-2">
   <button type="button" aria-label="Back to dashboard" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-line" onClick={()=>void leave()}><ArrowLeft className="h-5 w-5"/></button>
   <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{runState.scopeName} · {runState.scheduledDate}</p><p className="truncate text-xs text-muted">{label(status)}{saveLabel&&<> · <span className={saveState==='error'?'text-danger font-semibold':saveState==='saved'?'text-brand':''}>{saveState==='saved'&&<CheckCircle2 className="mr-0.5 inline h-3 w-3"/>}{saveLabel}</span></>}</p></div>
   <button type="button" aria-label="Categories" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-line" onClick={()=>setSheet('areas')}><Menu className="h-5 w-5"/></button>
  </div>
  <div className="mt-2 grid grid-cols-4 gap-1.5">
   <Metric label="Total" value={fmt(overall)} sub={Number.isFinite(target)?'Target '+target+'%':undefined} color={tone(overall)}/>
   <Metric label={'Cat '+sectionId} value={fmt(area?.maturity??null)} sub={(area?.completed??0)+'/'+(area?.total??0)} color={tone(area?.maturity??null)}/>
   <Metric label="Done" value={total?Math.floor(done/total*100)+'%':'—'} sub={done+'/'+total}/>
   <Metric label="Critical" value={String(criticalAll)} sub={mand?'Comply '+Math.round(conf/mand*100)+'%':'Comply —'} color={criticalAll?'rgb(var(--c-danger))':undefined}/>
  </div>
  <div className="mt-2 space-y-1"><Bar value={total?done/total*100:0}/><Bar value={area?.total?area.completed/area.total*100:0} color={tone(area?.maturity??null)}/></div>
 </header>
 <main ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3"
  onTouchStart={e=>{const el=e.target as HTMLElement;if(/INPUT|TEXTAREA/.test(el.tagName))return;const t=e.touches[0];swipe.current={x:t.clientX,y:t.clientY}}}
  onTouchEnd={e=>{const s=swipe.current,t=e.changedTouches[0];swipe.current=null;if(!s||!t)return;const dx=t.clientX-s.x,dy=t.clientY-s.y;if(Math.abs(dx)>70&&Math.abs(dx)>Math.abs(dy)*1.8)move(dx<0?1:-1)}}>
  <div className="mx-auto w-full max-w-3xl space-y-3">
  {error&&<div className="flex items-start gap-2 rounded-lg border border-danger/50 p-3 text-sm text-danger" role="alert"><span className="flex-1">{error}</span>{saveState==='error'&&<button type="button" className="min-h-9 rounded-lg border border-danger/50 px-3 font-semibold" onClick={()=>void runQueue()}>Retry</button>}</div>}
  {runState.reviewNote&&status==='returned'&&<p className="rounded-lg border border-line p-3 text-sm"><strong>Returned:</strong> {runState.reviewNote}</p>}
  {status==='submitted'&&section?.canReview&&<section className="space-y-2 rounded-2xl border border-brand bg-panel p-3"><h3 className="font-semibold">Independent review</h3><textarea className={field} rows={2} placeholder="Review comments / reasons for return" maxLength={2000} value={note} onChange={e=>setNote(e.target.value)}/><label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I reviewed evidence, scores, conformity and critical findings.</label>{Number(runState.score?.na)>0&&<label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={naApproved} onChange={e=>setNaApproved(e.target.checked)}/>I approve the {runState.score.na} N/A decisions.</label>}{Number(runState.score?.pendingCritical)>0&&<p className="text-xs text-muted">{runState.score.pendingCritical} critical candidates were not confirmed by the assessor and are counted as critical.</p>}<div className="grid grid-cols-2 gap-2"><button className={primary} disabled={busy||!note.trim()||!confirmed||(Number(runState.score?.na)>0&&!naApproved)} onClick={()=>void transition('review','approve')}>Approve</button><button className={btn} disabled={busy||!note.trim()} onClick={()=>void transition('review','return')}>Return</button></div></section>}
  {!editable&&!loading&&status!=='submitted'&&status!=='reviewed'&&<p className="text-xs text-muted">View only: you do not have assess permission at this scope.</p>}
  {loading&&!section?<Spinner/>:!criterion?<p className="py-10 text-center text-sm text-muted">No criteria in this category.</p>:<>
  <section className="rounded-2xl border border-line bg-panel p-3">
   <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted"><span className="font-mono">{criterion.criterion_id}</span>{criterion.critical_gate_candidate&&<span className="rounded-full border border-danger/60 px-2 py-0.5 font-semibold text-danger">Critical candidate</span>}<span className="rounded-full border border-line px-2 py-0.5">{criterion.default_criticality} · ×{criterion.criticality_weight}</span>{isDone(result)&&<span className="ml-auto font-semibold text-brand"><CheckCircle2 className="mr-0.5 inline h-3.5 w-3.5"/>{na?'N/A':score+'/5'}</span>}</div>
   {item&&<p className="mt-1 truncate text-xs text-muted">{item.title}</p>}
   <h2 className="mt-1 text-lg font-bold leading-snug">{criterion.title}</h2>
   <p className="mt-1 text-base leading-relaxed">{criterion.assessment_question}</p>
   <button type="button" className="mt-1 flex min-h-10 items-center gap-1 text-sm font-medium text-brand" aria-expanded={guide} onClick={()=>setGuide(g=>!g)}><Info className="h-4 w-4"/>{guide?'Hide guidance':'What good looks like'}</button>
   {guide&&<div className="space-y-2 border-t border-line pt-2 text-sm text-muted"><p>{criterion.control_expectation}</p>{Array.isArray(criterion.objective_evidence)&&<p><strong className="text-ink">Evidence:</strong> {criterion.objective_evidence.join('; ')}</p>}{criterion.sampling_guidance&&<p><strong className="text-ink">Sampling:</strong> {criterion.sampling_guidance}</p>}{criterion.applicability?.mandatory_when&&<p><strong className="text-ink">Mandatory when:</strong> {criterion.applicability.mandatory_when}</p>}{Array.isArray(criterion.reference_mappings)&&<p><strong className="text-ink">Sources (provisional):</strong> {criterion.reference_mappings.map((r:Row)=>r.source_id+' · '+r.locator).join('; ')}</p>}</div>}
  </section>
  <section aria-label="Score" className="space-y-2">
   <div className="grid grid-cols-3 gap-2">{scoreNames.map((name,n)=>{const on=score===n;return <button key={n} type="button" disabled={!editable} aria-pressed={on} aria-label={n+' '+name} onClick={()=>tap(criterion,n)}
    className="relative flex h-[68px] flex-col items-center justify-center rounded-xl border-2 transition-transform active:scale-95 disabled:opacity-60" style={{borderColor:scoreColors[n],background:on?scoreColors[n]:'transparent',color:on?'#fff':scoreColors[n]}}>
    <span className="text-2xl font-bold leading-none tabular-nums">{n}</span><span className="mt-1 text-xs font-semibold" style={on?undefined:{color:'rgb(var(--c-ink))'}}>{name}</span>
    {prev?.status==='assessed'&&prev.score===n&&!on&&<span className="absolute right-1 top-1 rounded bg-line px-1 text-[10px] font-semibold text-muted">last</span>}</button>})}</div>
   <button type="button" disabled={!editable} aria-pressed={na} onClick={()=>tap(criterion,'na')} className={'h-12 w-full rounded-xl border-2 text-sm font-semibold disabled:opacity-60 '+(na?'border-ink bg-ink text-page':'border-line text-muted')}>Not applicable{prev?.status==='na'&&!na?' · last time':''}</button>
   {shown!==null&&criterion.scoring_rubric?.[shown]&&<div className="rounded-xl border border-line border-l-4 bg-panel p-3" style={{borderLeftColor:scoreColors[shown]}}><p className="text-sm font-bold" style={{color:scoreColors[shown]}}>{score===null?'Last time · ':''}{shown} · {criterion.scoring_rubric[shown].label}</p><p className="mt-1 text-sm leading-relaxed">{criterion.scoring_rubric[shown].definition}</p></div>}
   {Array.isArray(criterion.scoring_rubric)&&<button type="button" className="min-h-10 text-sm font-medium text-brand" onClick={()=>setLevels(l=>!l)}>{levels?'Hide levels':'Compare all levels'}</button>}
   {levels&&<div className="space-y-1.5">{criterion.scoring_rubric.map((r:Row)=><button key={r.score} type="button" disabled={!editable} className="w-full rounded-xl border border-line bg-panel p-3 text-left" onClick={()=>{setLevels(false);tap(criterion,r.score)}}><strong style={{color:scoreColors[r.score]}}>{r.score} · {r.label}</strong><p className="mt-1 text-sm text-muted">{r.definition}</p></button>)}</div>}
  </section>
  {isGap(criterion,result)&&<p role="status" className="rounded-lg border border-danger/50 p-3 text-sm text-danger">Critical food-safety gap: start containment and competent review. A score never authorizes product release.</p>}
  <section className="rounded-2xl border border-line bg-panel">
   <button type="button" className="flex min-h-12 w-full items-center justify-between gap-2 px-3 text-left" aria-expanded={details} onClick={()=>setDetails(d=>!d)}><span><strong className="block text-sm">Details <span className="font-normal text-muted">· optional</span></strong><span className="block text-xs text-muted">{[result?.evidence&&'Evidence',result?.finding&&'Finding',result?.mandatory==='yes'&&'Mandatory',result?.critical==='yes'&&'Critical',result?.naReason&&'N/A reason'].filter(Boolean).join(' · ')||'Evidence, finding, compliance, criticality'}</span></span><ChevronDown className={'h-5 w-5 shrink-0 transition-transform '+(details?'rotate-180':'')}/></button>
   {details&&<fieldset disabled={!editable||!isDone(result)} className="space-y-3 border-t border-line p-3">
    {!isDone(result)&&<p className="text-xs text-muted">Tap a score or N/A first.</p>}
    {result?.status==='assessed'&&<>
     <div><p className="mb-1 text-xs font-semibold text-muted">Binding requirement</p><div className="grid grid-cols-2 gap-2">{[['yes','Mandatory'],['no','Not mandatory']].map(([k,v])=><button key={k} type="button" aria-pressed={result.mandatory===k} className={chip(result.mandatory===k)} onClick={()=>edit(criterion,{mandatory:result.mandatory===k?'':k,compliance:''})}>{v}</button>)}</div></div>
     {result.mandatory==='yes'&&<div><p className="mb-1 text-xs font-semibold text-muted">Compliance</p><div className="grid grid-cols-2 gap-2">{[['conforming','Conforming'],['nonconforming','Nonconforming']].map(([k,v])=><button key={k} type="button" disabled={k==='conforming'&&Number(result.score)<3} aria-pressed={result.compliance===k} className={chip(result.compliance===k)+' disabled:opacity-40'} onClick={()=>edit(criterion,{compliance:result.compliance===k?'':k})}>{v}</button>)}</div></div>}
     <div><p className="mb-1 text-xs font-semibold text-muted">Critical at this scope{!result.critical&&criterion.critical_gate_candidate?' (counted as critical until confirmed)':''}</p><div className="grid grid-cols-2 gap-2">{[['yes','Critical'],['no','Not critical']].map(([k,v])=><button key={k} type="button" aria-pressed={result.critical===k} className={chip(result.critical===k)} onClick={()=>edit(criterion,{critical:result.critical===k?'':k,...(k==='no'?{criticalFailure:false}:{})})}>{v}</button>)}</div></div>
     <button type="button" aria-pressed={result.criticalFailure===true} className={'min-h-11 w-full rounded-lg border px-3 text-left text-sm font-semibold '+(result.criticalFailure?'border-danger text-danger':'border-line')} onClick={()=>edit(criterion,result.criticalFailure?{criticalFailure:false}:{criticalFailure:true,critical:'yes'})}>{result.criticalFailure?'✓ Critical control failure flagged':'Flag critical control failure'}</button>
    </>}
    {result?.status==='na'&&<label className="block text-xs font-semibold text-muted">Why not applicable<textarea className={field+' mt-1'} rows={2} maxLength={500} value={result.naReason??''} onChange={e=>edit(criterion,{naReason:e.target.value},true)}/></label>}
    <label className="block text-xs font-semibold text-muted">Evidence<textarea className={field+' mt-1'} rows={2} maxLength={1000} placeholder="Observation or record number" value={result?.evidence??''} onChange={e=>edit(criterion,{evidence:e.target.value},true)}/></label>
    {prev?.evidence&&!result?.evidence&&<button type="button" className="min-h-10 text-left text-sm font-medium text-brand" onClick={()=>edit(criterion,{evidence:String(prev.evidence).slice(0,1000)})}>Reuse last evidence: “{String(prev.evidence).slice(0,60)}”</button>}
    {result?.status==='assessed'&&<label className="block text-xs font-semibold text-muted">Finding / gap<textarea className={field+' mt-1'} rows={2} maxLength={1000} value={result?.finding??''} onChange={e=>edit(criterion,{finding:e.target.value},true)}/></label>}
   </fieldset>}
  </section>
  </>}
  </div>
 </main>
 <footer className="shrink-0 border-t border-line bg-panel px-3 pt-2" style={{paddingBottom:'max(8px, env(safe-area-inset-bottom))'}}>
  {editable&&complete&&<button type="button" className="mb-2 min-h-12 w-full rounded-xl bg-brand px-4 text-base font-semibold text-onbrand disabled:opacity-50" disabled={busy||saveState==='saving'} onClick={()=>void transition('submit')}>Submit for independent review</button>}
  <div className="mx-auto flex max-w-3xl items-center gap-2">
   <button type="button" aria-label="Previous criterion" className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-line disabled:opacity-40" disabled={index===0&&areaIndex<=0} onClick={()=>move(-1)}><ChevronLeft className="h-6 w-6"/></button>
   <button type="button" className="min-h-12 min-w-0 flex-1 rounded-xl border border-line px-2 text-center" onClick={()=>setSheet('items')}><span className="block truncate text-sm font-semibold tabular-nums">{criteria.length?index+1:0} / {criteria.length} · {area?.title??section?.classification?.title??''}</span><span className="block truncate text-xs text-muted">{(area?.total??0)-(area?.completed??0)} left here · {total-done} left overall</span></button>
   <button type="button" aria-label="Next criterion" className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-line disabled:opacity-40" disabled={index>=criteria.length-1&&areaIndex>=areas.length-1} onClick={()=>move(1)}><ChevronRight className="h-6 w-6"/></button>
  </div>
 </footer>
 {sheet&&<div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 sm:items-center" role="presentation" onClick={()=>setSheet('')} onKeyDown={e=>{if(e.key==='Escape')setSheet('')}}>
  <div role="dialog" aria-modal="true" aria-label={sheet==='areas'?'Categories':'Criteria'} className="flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-2xl border border-line bg-panel sm:rounded-2xl" onClick={e=>e.stopPropagation()}>
   <div className="flex shrink-0 items-center gap-2 border-b border-line p-2">
    <div className="grid flex-1 grid-cols-2 gap-1">{([['areas','Categories'],['items','This category']] as const).map(([k,v])=><button key={k} type="button" className={chip(sheet===k)} onClick={()=>setSheet(k)}>{v}</button>)}</div>
    <button type="button" autoFocus aria-label="Close" className="grid h-11 w-11 place-items-center rounded-lg border border-line" onClick={()=>setSheet('')}><X className="h-5 w-5"/></button>
   </div>
   {sheet==='items'&&<div className="shrink-0 p-2"><input className={field} placeholder="Search this category" value={query} onChange={e=>setQuery(e.target.value)}/></div>}
   <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
    {sheet==='areas'?areas.map(a=><button key={a.id} type="button" className={'mb-1.5 block w-full rounded-xl border p-2.5 text-left '+(a.id===sectionId?'border-brand bg-brandsoft/10':'border-line')} onClick={()=>{setSheet('');if(a.id!==sectionId){entry.current='open';setSectionId(a.id)}}}>
     <span className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 truncate font-semibold">{a.id} · {a.title}</span><strong className="shrink-0 tabular-nums" style={{color:tone(a.maturity??null)}}>{fmt(a.maturity??null)}</strong></span>
     <span className="mt-1 flex items-center gap-2 text-xs text-muted"><span className="flex-1"><Bar value={a.total?a.completed/a.total*100:0}/></span><span className="tabular-nums">{a.completed}/{a.total}</span>{a.critical>0&&<span className="font-semibold text-danger">{a.critical} crit</span>}</span></button>)
    :filtered.map(c=>{const r=get(c.criterion_id),on=c.criterion_id===criterion?.criterion_id;return <button key={c.criterion_id} type="button" className={'mb-1 flex min-h-12 w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left '+(on?'border-brand':'border-line')} onClick={()=>{setSheet('');setQuery('');setSelected(c.criterion_id)}}>
     <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-sm font-bold" style={r?.status==='assessed'?{background:scoreColors[r.score],color:'#fff'}:{border:'1px solid rgb(var(--c-line))',color:'rgb(var(--c-muted))'}}>{r?.status==='assessed'?r.score:r?.status==='na'?'NA':'·'}</span>
     <span className="min-w-0 flex-1"><span className="block truncate text-sm">{c.title}</span><span className="block font-mono text-[11px] text-muted">{c.criterion_id}{isGap(c,r)?' · critical gap':''}</span></span></button>})}
   </div>
  </div>
 </div>}
 </div>;
}
export default function HaccpMaturityAssessment(){
 const {data,error,loading,reload}=useLoad(()=>callBackend<Dashboard>(api+'dashboard',{}),[]);
 const [selected,setSelected]=useState(''),[editing,setEditing]=useState<Row|'new'|null>(null),[opened,setOpened]=useState(''),[issue,setIssue]=useState(''),[busy,setBusy]=useState(false);
 if(loading&&!data)return <Spinner/>;
 if(error||!data)return <Alert tone="error">{String(error||'Could not load HACCP programmes.')}</Alert>;
 const programme=data.programmes.find(p=>p.id===selected)??data.programmes[0],programmeRuns=data.assessments.filter(r=>r.programmeId===programme?.id),reviewed=programmeRuns.filter(r=>r.status==='reviewed').sort((a,b)=>String(b.reviewedAt).localeCompare(String(a.reviewedAt))),latest=reviewed[0],active=programmeRuns.find(r=>r.id===programme?.activeRunId),run=data.assessments.find(r=>r.id===opened);
 async function start(){setBusy(true);setIssue('');try{const r=await callBackend<{id:string}>(api+'start',{programmeId:programme.id});setOpened(r.id);reload()}catch(e){setIssue(e instanceof Error?e.message:String(e))}finally{setBusy(false)}}
 if(run&&!editing)return <Assessment key={run.id} run={run} programme={programme} onBack={()=>{setOpened('');reload()}} onChanged={reload}/>;
 return <div className="space-y-3"><div className="flex flex-wrap items-center gap-2"><button className={btn} onClick={()=>navigate('organization_home/module/QLT')}><ArrowLeft className="inline h-4 w-4 mr-1"/>Quality</button><h1 className="flex-1 min-w-48 text-xl font-semibold text-ink">HACCP &amp; Food Safety Maturity Assessment</h1><button className={btn} onClick={reload}><RefreshCw className="inline h-4 w-4"/></button></div>
 <p className="text-xs text-muted">Master v{data.libraryVersion} · source and site validation pending. Internal maturity assessment, not a certification checklist.</p>
 {issue&&<Alert tone="error">{issue}</Alert>}
 {editing?<Setup data={data} existing={editing==='new'?undefined:editing} onCancel={()=>setEditing(null)} onSave={async b=>{const r=await callBackend<{id:string}>(api+'configure',b);setEditing(null);setSelected(r.id);reload()}}/>:<>
 <Card><div className="flex flex-wrap items-center gap-2"><select className={input+' flex-1 min-w-48'} value={programme?.id??''} onChange={e=>setSelected(e.target.value)}>{!programme&&<option value="">No programme configured</option>}{data.programmes.map(p=><option key={p.id} value={p.id}>{p.name} · {p.scopeName}</option>)}</select>{data.scopes.some(s=>s.canConfigure)&&<button className={primary} onClick={()=>setEditing('new')}><Plus className="inline h-4 w-4"/> Configure</button>}{programme?.canConfigure&&!active&&<button className={btn} onClick={()=>setEditing(programme)}><Settings className="inline h-4 w-4"/> Edit</button>}</div>
 {programme&&<div className="grid gap-2 sm:grid-cols-3 mt-3 text-sm"><div><CalendarDays className="inline h-4 w-4"/> {frequencies.find(f=>f[0]===programme.frequency)?.[1]}<p className="text-xs text-muted">Frequency</p></div><div>Next due: <strong>{programme.nextDue}</strong>{!active&&programme.nextDue<data.today&&<span className="ml-2 text-red-500">Overdue</span>}<p className="text-xs text-muted">{programme.scopeName}</p></div><div>Target: <strong>{fmt(programme.targetScore)}</strong><p className="text-xs text-muted">{programme.packs.length} process packs</p></div></div>}
 {programme&&<div className="mt-3 flex gap-2">{active?<button className={primary} onClick={()=>setOpened(active.id)}><ClipboardCheck className="inline h-4 w-4"/> {active.status==='submitted'?'Open for review':'Continue assessment'}</button>:programme.canAssess&&<button className={primary} disabled={busy} onClick={()=>void start()}><Plus className="inline h-4 w-4"/> Start {latest?'next assessment':'baseline assessment'}</button>}</div>}</Card>
 {programme&&<><div className="grid grid-cols-2 lg:grid-cols-4 gap-2"><Score name="Latest reviewed maturity" value={fmt(latest?.score?.maturity)} sub={latest?.scheduledDate}/><Score name="Current target" value={fmt(programme.targetScore)} sub={latest?'Gap: '+fmt(programme.targetScore-(latest.score?.maturity??0)):''}/><Score name="Mandatory compliance" value={fmt(latest?.score?.compliance)} sub="Independent of maturity"/><Score name="Critical gaps" value={latest?String(latest.score?.critical??0):'—'} sub={latest?.riskStatus?label(latest.riskStatus):undefined}/></div>
 {active&&<Card><p className="font-semibold">Current assessment · {label(active.status)}</p><p className="text-sm text-muted">Provisional score {fmt(active.score?.maturity)} · {fmt(active.score?.coverage)} coverage · {active.score?.critical??0} critical gaps</p><div className="mt-2 h-2 rounded-full bg-slate-500/20"><div className="h-2 rounded-full bg-brand" style={{width:(active.score?.coverage??0)+'%'}}/></div></Card>}
 <Card><h2 className="font-semibold"><TrendingUp className="inline h-4 w-4 mr-1"/>Maturity trend</h2><Trend runs={reviewed} target={programme.targetScore}/></Card>
 <Card><h2 className="font-semibold mb-3">Latest reviewed classification scores</h2>{!latest&&<p className="text-sm text-muted">No reviewed results yet.</p>}{latest?.score?.areas?.map((a:Row)=><div key={a.id} className="my-2"><div className="flex justify-between text-sm gap-2"><span>{a.id} · {a.title}</span><strong>{fmt(a.maturity)}</strong></div><div className="h-2 rounded-full bg-slate-500/20"><div className="h-2 rounded-full" style={{width:(a.maturity??0)+'%',background:tone(a.maturity)}}/></div></div>)}</Card>
 <Card><h2 className="font-semibold mb-2">Assessment history</h2>{programmeRuns.length===0&&<p className="text-sm text-muted">Start the baseline assessment.</p>}{programmeRuns.map(r=><button key={r.id} className="w-full text-left rounded-lg border border-line p-3 my-1 flex items-center justify-between gap-3" onClick={()=>setOpened(r.id)}><div><strong className="text-sm">{r.scheduledDate} · {label(r.status)}</strong><p className="text-xs text-muted">{r.previousAssessmentId?'Reassessment':'Baseline'} · coverage {fmt(r.score?.coverage)} · critical gaps {r.score?.critical??0}</p></div><span className="text-lg font-semibold" style={{color:tone(r.score?.maturity??null)}}>{r.status==='reviewed'&&<CheckCircle2 className="inline h-4 w-4 mr-1"/>}{fmt(r.score?.maturity)}</span></button>)}</Card></>}
 </>}</div>
}
