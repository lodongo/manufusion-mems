import {Layers,Send,CalendarClock,Smartphone,ClipboardCheck,ClipboardList,ShieldCheck,TriangleAlert,Clock,RefreshCw,ChevronRight,Gauge,ChartNoAxesCombined,Users,type LucideIcon} from 'lucide-react';
import {DashboardPanel,DashboardMetric,DashboardBars} from '../components/DashboardUI';
import {Alert,SelectField} from '../components/ui';
import {Spinner} from '../admin/kit';
import {pmFunnel,type PmTone} from '../shared/pmWorkspace';
import {PM_TONE_CLASS,PmStatusPill} from './mntPmUi';
import type {PmWorkspace,PmSummary,PmScheduleLite,PmOption,PmGo} from './mntPmTypes';

type Action={key:string;Icon:LucideIcon;title:string;detail:string;count?:number|null;tone:PmTone;go:()=>void};

/** Command centre: what needs attention this maintenance week, in lifecycle order, limited to the signed-in user's duties. */
export default function MntPmOverview({ws,summary,loading,error,reload,groupId,setGroupId,schedules,types,disciplines,go}:{ws:PmWorkspace;summary:PmSummary|null;loading:boolean;error:string;reload:()=>void;groupId:string;setGroupId:(id:string)=>void;schedules:PmScheduleLite[]|null;types:PmOption[];disciplines:PmOption[];go:PmGo}){
 const c=ws.capabilities,m=summary?.metrics,n=(k:string)=>m&&Number.isFinite(m[k])?m[k]:null;
 const drafts=schedules?schedules.filter(s=>s.status==='draft').length:null;
 const actions:Action[]=[
  ...(c.stage?[{key:'stage',Icon:Layers,title:'Stage next week',detail:'Matures '+ws.cycle.nextMaturesOn+' · '+ws.cycle.calling+' calling',tone:(ws.cycle.today>=ws.cycle.nextMaturesOn?'warn':'neutral') as PmTone,go:()=>go('staging')}]:[]),
  ...(c.call&&(n('notCalled')||0)>0?[{key:'call',Icon:Send,title:'Call staged work',detail:'Current-week obligations without a work order',count:n('notCalled'),tone:'warn' as PmTone,go:()=>go('calling')}]:[]),
  ...(c.plan?[{key:'plan',Icon:CalendarClock,title:'Plan called schedules',detail:'Plan each schedule once; windows are booked for every occurrence',count:n('awaitingPlanning'),tone:((n('awaitingPlanning')||0)>0?'warn':'success') as PmTone,go:()=>go('scheduling')}]:[]),
  ...(c.execute?[{key:'mine',Icon:Smartphone,title:'My PM tasks',detail:'Assigned work, machine state and safety prerequisites',tone:'progress' as PmTone,go:()=>go('my_tasks')}]:[]),
  ...(c.close?[{key:'close',Icon:ClipboardCheck,title:'Close returned work',detail:'Reconcile feedback, time and resources, then close',count:n('awaitingClosure'),tone:((n('awaitingClosure')||0)>0?'warn':'success') as PmTone,go:()=>go('closing')}]:[]),
  ...(c.scheduleEdit&&drafts?[{key:'drafts',Icon:ClipboardList,title:'Activate draft schedules',detail:'Drafts never generate work until activated',count:drafts,tone:'warn' as PmTone,go:()=>go('schedules','draft')}]:[]),
  ...(c.approve?[{key:'approve',Icon:ShieldCheck,title:'PM approvals',detail:'Independent maker-checker decisions',tone:'info' as PmTone,go:()=>go('governance')}]:[]),
 ];
 const funnel=pmFunnel(m);
 const overdue:[string,string,string][]= [['overdueHour','Hourly overdue','execution'],['overdueShift','Shift overdue','execution'],['overdueDay','Daily overdue','execution'],['overdueLast','Last week overdue','execution'],['notCalled','Not called','calling'],['unverifiedDeadline','Unverified deadlines','closing']];
 const byStatus=(s:string)=>schedules?schedules.filter(x=>x.status===s).length:0;
 const discipline=schedules?[...schedules.reduce((map,s)=>map.set(s.discipline,(map.get(s.discipline)||0)+1),new Map<string,number>())].sort((a,b)=>b[1]-a[1]).map(([code,value])=>{const o=disciplines.find(d=>d.code===code);return {key:code,label:o?.label||code||'Unclassified',value,display:String(value),color:o?.color&&/^#[0-9a-f]{6}$/i.test(o.color)?o.color:undefined};}):[];
 const am=schedules?schedules.filter(s=>(s.maintenanceTypeCode||'MAI-001')==='MAI-005').length:0;
 const execute=schedules?schedules.filter(s=>s.pmActivityMode==='execute').length:0;
 const groups=groupId?summary?.equipment||[]:summary?.groups||[];
 return <div className='space-y-3'>
  <div className='flex items-end gap-2'>
   <div className='min-w-0 flex-1'><p className='text-xs text-soft'>Maintenance week · {ws.cycle.timeZone}</p><p className='text-sm font-semibold tabular-nums text-ink'>{summary?.week||ws.cycle.current} – {summary?.weekEnd||ws.cycle.currentEnd}</p></div>
   <button type='button' aria-label='Refresh overview' title='Refresh' onClick={reload} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-panel text-ink hover:bg-page focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><RefreshCw size={18} className={loading?'animate-spin':''}/></button>
  </div>
  {summary&&(summary.groups.length>1||groupId)&&<SelectField label='Work Group' value={groupId} onChange={e=>setGroupId(e.target.value)}><option value=''>All Work Groups</option>{summary.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</SelectField>}
  <div className='flex flex-wrap gap-1.5' aria-label='Your PM duties'>{ws.roles.map(r=><span key={r} className='rounded-full border border-line bg-panel px-2 py-0.5 text-xs text-soft'>{r}</span>)}</div>
  {actions.length>0&&<DashboardPanel title='Your next actions' icon={<ChevronRight size={18}/>}>
   <div className='grid gap-2 sm:grid-cols-2'>{actions.map(a=><button key={a.key} type='button' onClick={a.go} className='flex min-h-16 items-center gap-3 rounded-xl border border-line bg-panel p-3 text-left hover:bg-page focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>
    <span className={'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border '+PM_TONE_CLASS[a.tone]}><a.Icon aria-hidden size={19}/></span>
    <span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-ink'>{a.title}{a.count!=null&&<b className='ml-2 tabular-nums'>{a.count}</b>}</span><span className='block text-xs text-soft'>{a.detail}</span></span>
    <ChevronRight aria-hidden size={18} className='shrink-0 text-muted'/></button>)}</div>
  </DashboardPanel>}
  {error?<Alert tone='error'>{error}</Alert>:loading&&!summary?<Spinner/>:summary&&<>
   <DashboardPanel title='This week’s pipeline' icon={<ChartNoAxesCombined size={18}/>} description='Occurrences of the current maintenance week, as a share of called occurrences. Tap a step to open its stage.'>
    <DashboardBars items={funnel.map(f=>({key:f.key,label:f.label,value:f.value,display:String(f.value),note:f.share===null?undefined:f.share+'%'}))} onPick={k=>go(k==='called'?'calling':k==='planned'?'scheduling':'closing')} empty='No called occurrences this week.'/>
    <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
     <DashboardMetric label='Issued now' value={String(n('issued')??'—')} description={(n('mobile')??0)+' mobile · '+(n('paperIssued')??0)+' paper'} onClick={()=>go('execution')}/>
     <DashboardMetric label='Awaiting planning' value={String(n('awaitingPlanning')??'—')} description='Within your planning scope' onClick={()=>go('scheduling')}/>
     <DashboardMetric label='Returned, not closed' value={String(n('awaitingClosure')??'—')} onClick={()=>go('closing')}/>
     <DashboardMetric label='Overdue this week' value={String(n('overdueCurrent')??'—')} danger={(n('overdueCurrent')||0)>0} onClick={()=>go('execution','overdueCurrent')}/>
    </div>
   </DashboardPanel>
   <DashboardPanel title='Needs attention' icon={<TriangleAlert size={18}/>}>
    <div className='grid grid-cols-2 gap-2 sm:grid-cols-3'>{overdue.map(([key,label,stage])=>{const v=n(key)||0;return <button key={key} type='button' onClick={()=>go(stage as 'execution'|'calling'|'closing',key)} className={'flex min-h-16 flex-col justify-between rounded-xl border p-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand '+(v?PM_TONE_CLASS[key==='notCalled'||key==='unverifiedDeadline'?'warn':'danger']:'border-line bg-panel text-soft')}>
     <span className='flex items-center gap-1 text-xs font-medium'>{key==='overdueLast'?<Clock aria-hidden size={14}/>:<TriangleAlert aria-hidden size={14}/>}{label}</span><b className='text-xl tabular-nums'>{v}</b></button>;})}</div>
   </DashboardPanel>
   <DashboardPanel title={groupId?'Equipment in work group':'Work Group breakdown'} icon={<Users size={18}/>} actions={groupId?<button type='button' className='min-h-11 rounded-lg px-2 text-xs font-medium text-brand' onClick={()=>setGroupId('')}>All Work Groups</button>:undefined}>
    {groups.length?<div className='space-y-1.5'>{groups.map(g=><button key={g.id} type='button' onClick={()=>groupId?go('execution'):setGroupId(g.id)} className='flex min-h-11 w-full items-center gap-2 rounded-xl border border-line p-2 text-left hover:bg-page focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>
     <span className='min-w-0 flex-1'><span className='block truncate text-sm font-medium text-ink'>{g.name}</span><span className='mt-1 flex flex-wrap gap-1'><PmStatusPill compact tone='info' label='Called' count={g.metrics.called}/><PmStatusPill compact tone='progress' label='Planned' count={g.metrics.planned}/><PmStatusPill compact tone='success' label='Returned' count={g.metrics.returned}/>{(g.metrics.overdueCurrent||0)>0&&<PmStatusPill compact tone='danger' label='Overdue' count={g.metrics.overdueCurrent}/>}</span></span><ChevronRight aria-hidden size={16} className='shrink-0 text-muted'/></button>)}</div>:<p className='text-sm text-soft'>No recorded PM obligations in the two weeks.</p>}
   </DashboardPanel>
  </>}
  {schedules&&<DashboardPanel title='Schedule portfolio' icon={<Gauge size={18}/>} description='Definitions visible in your scope. Counts are schedules, not occurrences.'>
   <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>{([['active','Active','success'],['draft','Draft','warn'],['suspended','Suspended','warn'],['inactive','Inactive','danger']] as const).map(([k,label,tone])=><button key={k} type='button' onClick={()=>go('schedules',k)} className={'flex min-h-16 flex-col justify-between rounded-xl border p-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand '+(byStatus(k)?PM_TONE_CLASS[tone]:'border-line bg-panel text-soft')}><span className='text-xs font-medium'>{label}</span><b className='text-xl tabular-nums'>{byStatus(k)}</b></button>)}</div>
   <p className='text-xs text-soft'>{schedules.length} schedules · preventive {schedules.length-am} · autonomous {am} · EXECUTE {execute} · CHECK or unclassified {schedules.length-execute}</p>
   {discipline.length>0&&<><h3 className='text-xs font-semibold text-soft'>By technical discipline</h3><DashboardBars items={discipline} mobileLimit={5}/></>}
  </DashboardPanel>}
 </div>;
}
