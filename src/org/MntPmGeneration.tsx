import {useState} from 'react';
import MntTestDeletion from './MntTestDeletion';
import {workspaceNavigate} from '../lib/route';
import {callBackend} from '../lib/backend';
import {Button,Card,useLoad,Spinner} from '../admin/kit';
import {Alert,TextArea} from '../components/ui';
import {Layers,Send,RefreshCw,ChevronDown,ChevronUp,CalendarRange,Wrench} from 'lucide-react';
import {PmSegments,PmStatusPill,PmWeekSwitcher,useLazySlice} from './mntPmUi';
import type {PmTone} from '../shared/pmWorkspace';
type Occ={id:string;dueDate:string;dueAt:string|null;localTime:string|null;scheduledStart:string;scheduledEnd:string;originalDueDate?:string;attempt?:number};
type Row={id:string;taskName:string;equipmentNumber:string;windowName:string;durationMinutes:number;status:string;blocker:string;eligible:boolean;occurrences:Occ[];workOrderIds?:string[];kind?:string;meterThreshold?:number;meterTotal?:number};
type Data={windows?:{id:string;title:string;equipmentName:string;weekStart:string;weekEnd:string;workOrderIds:string[]}[];week:string;current:string;next:string;today:string;calling:string;timeZone:string;maturesOn:string;editable:boolean;canWithdraw?:boolean;canTestCleanup?:boolean;rows:Row[]};
type RowState='forecast'|'staged'|'called'|'blocked'|'withdrawn';
const rowState=(r:Row):RowState=>r.blocker&&r.status!=='called'?'blocked':r.status==='called'?'called':r.status==='staged'?'staged':r.status==='withdrawn'?'withdrawn':'forecast';
const STATE:Record<RowState,{label:string;tone:PmTone}>={forecast:{label:'Forecast',tone:'neutral'},staged:{label:'Staged',tone:'info'},called:{label:'Called',tone:'success'},blocked:{label:'Blocked',tone:'warn'},withdrawn:{label:'Withdrawn',tone:'neutral'}};
/** Which batch states each stage shows. Staging and calling share the batch store but never the same action. */
const MODE_STATES:Record<'staging'|'calling',readonly RowState[]>={staging:['forecast','staged','blocked','withdrawn'],calling:['staged','called','blocked']};
function add(d:string,n:number){const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);}
export default function MntPmGeneration({mode='staging'}:{mode?:'staging'|'calling'}){
 const [week,setWeek]=useState(''),[expanded,setExpanded]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[withdraw,setWithdraw]=useState(''),[reason,setReason]=useState(''),[filter,setFilter]=useState<'all'|RowState>('all');
 const {data,error,loading,reload}=useLoad(()=>callBackend<Data>('/api/org/mnt/pm/generation',{week}),[week]);
 async function stage(){if(!data)return;setBusy(true);setMessage('');let created=0,carried=0,skipped=0,blocked=0,complete=false;try{for(let pass=0;pass<12;pass++){const r=await callBackend<{created:number;skipped:number;blocked:number;carried?:number;complete:boolean}>('/api/org/mnt/pm/generation',{action:'stage',week:data.week});created+=r.created;carried+=r.carried||0;skipped=Math.max(skipped,r.skipped);blocked=Math.max(blocked,r.blocked);complete=r.complete;setMessage(created+' batches staged; '+carried+' carry-forward; '+(complete?'staging complete.':'Continuing staging…'));if(complete)break;}setMessage(created+' batches staged ('+carried+' carry-forward); at least '+skipped+' already staged; '+blocked+' blocked in the largest pass.'+(complete?'':' Staging paused at the processing limit. Review blockers and resume if needed.'));}catch(e){setMessage(created+' batches staged before interruption. '+(e instanceof Error?e.message:'Staging failed')+' Refresh or resume safely; existing batches are not duplicated.');}finally{reload();setBusy(false);}}
 async function withdrawBatch(id:string){if(!data)return;setBusy(true);try{await callBackend('/api/org/mnt/pm/generation',{action:'withdraw',week:data.week,id,reason});setWithdraw('');setReason('');setMessage('Uncalled batch withdrawn. Restage if eligible.');reload();}catch(e){setMessage(e instanceof Error?e.message:'Withdrawal failed');}finally{setBusy(false);}}
 async function call(){if(!data)return;setBusy(true);setMessage('');let called=0,orders=0,blocked=0,complete=false;const reasons=new Set<string>();try{for(let pass=0;pass<12;pass++){const r=await callBackend<{called:number;orders:number;blocked:number;complete:boolean;errors:{reason:string}[]}>('/api/org/mnt/pm/generation',{action:'call',week:data.week});called+=r.called;orders+=r.orders;blocked=Math.max(blocked,r.blocked);r.errors.forEach(e=>reasons.add(e.reason));complete=r.complete;setMessage(called+' batches called; '+orders+' work orders created. '+(complete?'Calling complete.':'Continuing calling…'));if(complete)break;}setMessage(called+' batches called; '+orders+' work orders created; '+blocked+' blocked in the largest pass. '+[...reasons].join('; ')+(complete?'':' Calling paused at the processing limit. Review blockers and resume if needed.'));}catch(e){setMessage(called+' batches called before interruption. '+(e instanceof Error?e.message:'Calling failed')+' Refresh or resume safely; existing work is not duplicated.');}finally{reload();setBusy(false);}}
 const states=MODE_STATES[mode],rows=(data?.rows||[]).filter(r=>states.includes(rowState(r))),shown=rows.filter(r=>filter==='all'||rowState(r)===filter);
 const count=(s:RowState)=>rows.filter(r=>rowState(r)===s).length,occ=(list:Row[])=>list.reduce((n,r)=>n+r.occurrences.length,0);
 const lazy=useLazySlice(shown,25);
 const weekOpen=!!data&&(data.week===data.current||data.week===data.next&&data.today>=data.maturesOn);
 const manual=!!data&&(data.week===data.current||data.calling==='manual');
 const primary=mode==='staging'
  ?data?.editable&&manual&&<Button className='w-full sm:w-auto' busy={busy} disabled={!weekOpen} onClick={stage}><Layers size={17}/>{data.week===data.current?'Stage current week':'Stage matured occurrences'}</Button>
  :data?.editable&&manual&&<Button className='w-full sm:w-auto' busy={busy} disabled={!weekOpen||!data.rows.some(r=>r.status==='staged')} onClick={call}><Send size={17}/>{data.week===data.current?'Call current week':'Call matured batches'}</Button>;
 const kpis=mode==='staging'
  ?[{label:'Forecast occurrences',n:occ(rows.filter(r=>rowState(r)==='forecast'))},{label:'Staged occurrences',n:occ(rows.filter(r=>rowState(r)==='staged'))},{label:'Blocked schedules',n:count('blocked')},{label:'Planned hours',n:Math.round(rows.reduce((n,r)=>n+r.occurrences.length*r.durationMinutes,0)/6)/10}]
  :[{label:'Ready to call',n:occ(rows.filter(r=>rowState(r)==='staged'))},{label:'Called occurrences',n:occ(rows.filter(r=>rowState(r)==='called'))},{label:'Work orders',n:new Set(rows.flatMap(r=>r.workOrderIds||[])).size},{label:'Blocked schedules',n:count('blocked')}];
 return <div className='space-y-3'>
 <Card className='space-y-3'>
  <PmWeekSwitcher from={data?.week||'—'} through={data?add(data.week,6):'—'} zone={data?.timeZone} disabled={busy||!data} isCurrent={!!data&&data.week===data.current} onCurrent={()=>data&&setWeek(data.current)} onPrev={()=>data&&setWeek(add(data.week,-7))} onNext={()=>data&&setWeek(add(data.week,7))}/>
  <div className='flex items-start gap-2'><div className='flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-xs text-soft'>{data&&<><PmStatusPill compact tone={data.today>=data.maturesOn?'success':'neutral'} label={'Matures '+data.maturesOn}/><PmStatusPill compact tone='neutral' label={data.calling==='automatic'?'Automatic calling':'Manual calling'}/></>}{data&&data.week!==data.next&&data.week!==data.current&&<span>Only the current week and the next matured week can be {mode==='staging'?'staged':'called'}.</span>}</div><button type='button' aria-label='Refresh' title='Refresh' onClick={reload} disabled={busy} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-panel focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><RefreshCw size={17} className={loading?'animate-spin':''}/></button></div>
  {primary}{data&&!data.editable&&<p className='text-xs text-soft'>View only · {mode==='staging'?'staging':'calling'} is performed by the PM controller.</p>}
  {message&&<Alert tone='info'>{message}</Alert>}
 </Card>
 {mode==='staging'&&data?.canTestCleanup&&<MntTestDeletion kind='pm_batch' onDeleted={reload}/>}
 {loading&&!data?<Spinner/>:error?<Alert tone='error'>{error}</Alert>:data&&<>
  <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>{kpis.map(k=><div key={k.label} className='rounded-xl border border-line bg-panel p-3'><p className='text-xs text-soft'>{k.label}</p><p className='text-xl font-semibold tabular-nums'>{k.n}</p></div>)}</div>
  <PmSegments label={mode==='staging'?'Staging statuses':'Calling statuses'} value={filter} onChange={setFilter} items={[{key:'all' as const,label:'All',count:rows.length},...states.map(s=>({key:s,label:mode==='calling'&&s==='staged'?'Ready to call':STATE[s].label,tone:STATE[s].tone,count:count(s)}))]}/>
  {mode==='calling'&&!!data.windows?.length&&<Card className='space-y-1'><h3 className='flex items-center gap-2 font-semibold text-sm'><CalendarRange size={16}/>Weekly PM maintenance windows</h3>{data.windows.map(w=><div key={w.id} className='border-t border-line py-2'><p className='text-sm font-medium'>{w.title}</p><p className='text-xs text-soft'>{w.equipmentName} · {w.weekStart} – {w.weekEnd} · {w.workOrderIds.length} work orders</p><div className='flex flex-wrap gap-x-3'>{w.workOrderIds.map(id=><button type='button' key={id} className='min-h-11 text-sm text-brand underline' onClick={()=>workspaceNavigate('organization_admin/work_orders/'+id)}>{id}</button>)}</div></div>)}</Card>}
  {lazy.visible.map(r=>{const st=rowState(r),open=expanded===r.id;return <article key={r.id} className='rounded-xl border border-line bg-panel p-3 space-y-2'>
   <button type='button' aria-expanded={open} className='w-full text-left' onClick={()=>setExpanded(open?'':r.id)}>
    <div className='flex items-start justify-between gap-2'><p className='min-w-0 break-words text-sm font-semibold'>{r.taskName}{r.kind==='carry_forward'?' · Carry-forward':''}</p><span className='flex shrink-0 items-center gap-1'><PmStatusPill compact tone={STATE[st].tone} label={mode==='calling'&&st==='staged'?'Ready to call':STATE[st].label}/>{open?<ChevronUp size={16}/>:<ChevronDown size={16}/>}</span></div>
    <p className='mt-1 flex flex-wrap items-center gap-x-2 text-xs text-soft'><Wrench aria-hidden size={12}/>{r.windowName}<span>· {r.occurrences.length} occurrences</span><span>· {r.durationMinutes} min each</span></p>
    {r.meterThreshold!==undefined&&<p className='text-xs text-soft'>Meter {r.meterTotal} h · Next threshold {r.meterThreshold} h</p>}
    {r.blocker&&<p className='mt-1 text-xs text-amber-600'>{r.blocker}</p>}
   </button>
   {!!r.workOrderIds?.length&&<div className='flex flex-wrap gap-x-3'>{r.workOrderIds.map(id=><button type='button' key={id} className='min-h-11 text-sm text-brand underline' onClick={()=>workspaceNavigate('organization_admin/work_orders/'+id)}>{id}</button>)}</div>}
   {mode==='staging'&&data.canWithdraw&&r.status==='staged'&&withdraw!==r.id&&<Button disabled={busy} variant='secondary' onClick={()=>{setWithdraw(r.id);setReason('');}}>Withdraw uncalled batch</Button>}
   {withdraw===r.id&&<div className='space-y-2 rounded-lg border border-line p-2'><TextArea label='Withdrawal reason (10+ characters)' value={reason} onChange={e=>setReason(e.target.value)}/><div className='flex gap-2'><Button variant='secondary' disabled={busy} onClick={()=>setWithdraw('')}>Cancel</Button><Button className='flex-1' disabled={busy||reason.trim().length<10} onClick={()=>withdrawBatch(r.id)}>Confirm withdrawal</Button></div></div>}
   {open&&<div className='max-h-80 overflow-y-auto overscroll-contain rounded-lg bg-page px-2'>{r.occurrences.map(o=><div className='border-t border-line py-2 text-sm first:border-t-0' key={o.id}>{o.dueDate}{o.localTime?' · '+o.localTime:''}{o.originalDueDate&&<p className='text-xs text-amber-600'>Original due {o.originalDueDate} · Retry {o.attempt}</p>}<p className='text-xs text-soft'>Scheduled: {o.scheduledStart} – {o.scheduledEnd}</p></div>)}</div>}
  </article>;})}
  {lazy.footer}
  {!shown.length&&<p className='rounded-xl border border-dashed border-line p-4 text-center text-sm text-soft'>{mode==='staging'?'No due schedules to stage in this week.':'Nothing staged or called in this week.'}</p>}
 </>}</div>;
}
