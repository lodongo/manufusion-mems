import { useMemo, useState } from 'react';
import {eligiblePeriodNumbers,type BulkPeriodAction} from '../../backend/calendarPeriodSelection';
import {closeThrough} from '../../backend/periodCloseChain';
import {calendarYearDisplayStatus,calendarBudgetDisplay,budgetPeriodEnabled} from '../../backend/calendarYearControls';
import { CalendarCheck, ChevronRight, ClipboardCheck, Ellipsis, Coins, Lock, Plus, RefreshCw, Table2 } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, Field, SelectField } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { restoredTableTab } from '../lib/tableTabs';
import { Button, Spinner, useLoad } from '../admin/kit';
import { fmtDate } from '../admin/format';
import { useConfirm } from '../components/screen';
import { Balance, Card, FIN_API, FinScreen, Facts, Pending, Pill, errText, fmt, go, useEntity, type Entity } from './finKit';

// Financial calendar of a legal entity: financial years from last year up to five years ahead, their periods generated
// from the approved setup (calendar months, 4-4-5, 4-5-4, 5-4-4 or 13 x 4 weeks), the active period, and the life of
// each period: not yet open, open, closing (period-end work), closed and locked. Inside a period: the trial balance,
// the inventory and GR/IR reconciliation, cost reallocation, the year-end close, and the requests to close and lock it.

interface PeriodRow {
    no: number;
    name: string;
    start: string;
    end: string;
    special: boolean;
    weeks: number | null;
    status: string;
    statusLabel: string;
    history: Array<{ at: string; from: string; to: string; byName: string; note?: string }>;
    budgetEnabled?:boolean;
}
interface YearRow {
    fy: number;
    label: string;
    status: string;
    start: string;
    end: string;
    weeks: number | null;
    calendarType: string;
    yearEndJournal: string;
    mismatch?:string;ruleId?:string;ruleVersion?:number;budgetEnabled?:boolean;budgetHistory?:Array<{at:string;byName:string;no:number;enabled:boolean;reason:string}>;
    periods: PeriodRow[];
}
type CloseRoutineRow={code:string;label:string;status:'done'|'resolved'|'failed';detail:string};
type CloseAdjustment={total:number;lines:Array<{ccId:string;ccCode:string;glCode:string;amount:number}>};
type CloseReadiness={ready:boolean;adjustmentTotal?:number;periods:Array<{no:number;name:string;problems:string[];deferred?:boolean;routines?:CloseRoutineRow[];adjustment?:CloseAdjustment|null}>};
type StatusResult={id?:string;ok?:boolean;ready?:boolean;periods?:CloseReadiness['periods']};
interface CalData {
    settings: unknown;
    timeZone?:string;
    defaultRule?:{id:string;name:string;version:number}|null;
    canResetYear?:boolean;
    status: string;
    years: YearRow[];
    active: { fy: number; no: number; name: string; status: string } | null;
    canAdd: number[];
    pending: Array<{ id: string; typeLabel: string; title: string; makerName: string }>;
    can: Record<string, boolean>;
}

const CAL_LABEL:Record<string,string>={active:'Active',open:'Open',closing:'Transitioning',closed:'Closed',periods_closed:'Periods closed',locked:'Locked',future:'Not yet open',draft:'Not initialized'};
const calendarTone=(status:string)=>['open','active'].includes(status)?'open':status==='closing'?'closing':['closed','periods_closed','locked'].includes(status)?'closed':'future';
function CalendarStatus({status,label,budgetable}:{status:string;label?:string;budgetable?:boolean}){
 const tone=calendarTone(status);
 return <span className={'cal-status cal-status-'+tone+(budgetable?' cal-budget-border':'')} title={budgetable?'Budgetable':undefined}>{status==='closing'?'Transitioning':label??CAL_LABEL[status]??status}</span>;
}
function BudgetLabel({enabled}:{enabled:boolean}){return <span className={'cal-budget-label'+(enabled?' cal-budget-border':'')}>{enabled?'Budgetable':'Not budgetable'}</span>}
function CalendarGuide(){return <details className='rounded-xl border border-line bg-panel p-3 text-sm text-ink'><summary className='cursor-pointer font-semibold'>Period statuses and closing guide</summary><div className='mt-3 space-y-3'>{[['future','Created; financial postings are not permitted.'],['open','Authorized financial postings dated in this period are permitted.'],['closing','Previous periods transition automatically at local midnight. Routine postings stop; approved period-end corrections can still post. If the current period was put into Transitioning, an authorized accountant can reopen it to Open.'],['closed','Posting is blocked. Reports and historical actuals remain available; reopening requires approval.'],['locked','Final closure; cannot be reopened normally.']].map(([status,description])=><div key={status} className='flex flex-wrap items-center gap-2'><CalendarStatus status={status}/><span>{description}</span></div>)}<p><BudgetLabel enabled={true}/> Year card background shows posting status; a blue outline on the card indicates planning eligibility. Period badges retain their blue outline when budgetable.</p><p className='font-semibold'>Before closing</p><p>Complete transaction cut-off; reconcile inventory, GR/IR, supplier/customer and bank accounts; post accruals, depreciation and allocations; reconcile intercompany balances; review trial balance and budget variance; obtain approval.</p><p>MEMS currently enforces sequential closure, clean or adjusted inventory reconciliation, balanced recorded trial balance and no relevant pending adjustment requests. Year-end closure is required before locking the last period. Other checks are recommended, not automatically enforced here.</p></div></details>}

function YearCard({ le, y, active, can, onDone }: { le: Entity; y: YearRow; active: CalData['active']; can: Record<string, boolean>; onDone: (m: string) => void }) {
    const [pick, setPick] = useState<number[]>([]);
    const [manage,setManage]=useState(false);
    const [mode,setMode]=useState<BulkPeriodAction>(()=>can.close_run&&y.periods.some(p=>['open','closing'].includes(p.status))?'closed':can.calendar_manage?'open':'closed');
    const [review,setReview]=useState<CloseReadiness|null>(null),[checking,setChecking]=useState(false);
    const [autoResolve,setAutoResolve]=useState(true);
    const [preview, setPreview] = useState<null | { start: string; end: string; label: string; weeks: number | null; calendarType: string; calendarNote: string; periods: Array<{ no: number; name: string; start: string; end: string; weeks: number | null; special: boolean }> }>(null);
    const [err, setErr] = useState('');
    const [typeOk, setTypeOk] = useState(false);
    const [datesOk, setDatesOk] = useState(false);
    const confirm = useConfirm();
    const permitted=mode==='open'?can.calendar_manage:can.close_run;
    const eligible=permitted?eligiblePeriodNumbers(y.periods,mode):[];
    const selected=pick.filter(no=>eligible.includes(no));
    const verb=mode==='open'?'Open':mode==='reopen'?'Reopen':mode==='closed'?'Close':'Lock';
    const changePick=(nos:number[])=>{setPick(nos);setReview(null);setErr('')};
    // Closing is consecutive: ticking a period selects every earlier period not yet closed; unticking drops later ones.
    const toggle=(no:number)=>mode==='closed'?changePick(selected.includes(no)?selected.filter(n=>n<no):closeThrough(y.periods,no).filter(n=>eligible.includes(n))):changePick(selected.includes(no)?selected.filter(n=>n!==no):[...selected,no].sort((a,b)=>a-b));
    const inspect=async()=>{setChecking(true);setReview(null);setErr('');try{setReview(await callBackend<NonNullable<typeof review>>(FIN_API+'/calendar/period/preview-status',{leId:le.id,fy:y.fy,nos:selected,to:mode,autoResolve}));}catch(e){setErr(errText(e))}finally{setChecking(false)}};
    const submit=()=>confirm.ask({title:verb+' '+selected.length+' periods',message:'Selected periods: '+selected.map(no=>'P'+String(no).padStart(2,'0')).join(', ')+'. '+(mode==='closed'?'MEMS closes them in order and runs every routine automatically: starting balances carried forward from the previous closing balance, inventory reconciled at period end and the trial balance recorded.'+(autoResolve?' Inventory differences become one calculated adjustment per period, approved with the close under the chart of authority and posted on approval.':'')+' MEMS stops only at a problem it cannot resolve. One approval request then closes all selected periods.':'One approval request applies the changes together.'),confirmLabel:mode==='closed'?'Run checks & request approval':'Propose '+verb.toLowerCase(),reason:{label:'Reason',minLength:10}},async reason=>{setChecking(true);setErr('');try{const result=await callBackend<StatusResult>(FIN_API+'/calendar/period/status',{leId:le.id,fy:y.fy,nos:selected,to:mode,reason,returnReadiness:true,autoResolve});if(result.ready===false){setReview({ready:false,periods:result.periods??[]});return;}changePick([]);setManage(false);onDone('Proposed '+verb.toLowerCase()+' for approval.');}catch(e){setErr(errText(e));throw e;}finally{setChecking(false);}});
    if (y.status === 'draft')
        return (
            <Card title={`${y.label}: not initialised`} right={<CalendarStatus status='draft'/>}>
                {err && <Alert tone='error'>{err}</Alert>}
                {!preview ? (
                    <Button variant='secondary' onClick={() => callBackend<typeof preview>(`${FIN_API}/calendar/year/preview`, { leId: le.id, fy: y.fy }).then((p) => { setPreview(p); setErr(''); }).catch((e) => setErr(errText(e)))}>
                        Generate the periods
                    </Button>
                ) : (
                    <div className='space-y-2'>
                        <Facts rows={[['Calendar type', preview.calendarType], ['Year', `${preview.start} to ${preview.end}${preview.weeks ? ` · ${preview.weeks} weeks` : ''}`], ['Periods', String(preview.periods.length)]]} />
                        <p className='text-xs text-muted'>{preview.calendarNote}</p>
                        <div className='max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-line'>
                            <table className='w-full text-sm'>
                                <thead className='sticky top-0 bg-panel text-xs text-muted'>
                                    <tr>
                                        <th className='p-2 text-left'>Period</th>
                                        <th className='p-2 text-left'>From</th>
                                        <th className='p-2 text-left'>To</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {preview.periods.map((p) => (
                                        <tr key={p.no} className='border-t border-line'>
                                            <td className='p-2 text-ink'>{p.name}</td>
                                            <td className='p-2 font-mono text-xs'>{p.start}</td>
                                            <td className='p-2 font-mono text-xs'>{p.end}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {can.calendar_manage && (
                            <>
                                <label className='flex min-h-11 items-start gap-3 rounded-xl border border-line p-3 text-sm text-soft'>
                                    <input type='checkbox' className='mt-0.5 h-5 w-5 accent-emerald-500' checked={typeOk} onChange={(e) => setTypeOk(e.target.checked)} />
                                    <span>I confirm the calendar type in use: {preview.calendarType}.</span>
                                </label>
                                <label className='flex min-h-11 items-start gap-3 rounded-xl border border-line p-3 text-sm text-soft'>
                                    <input type='checkbox' className='mt-0.5 h-5 w-5 accent-emerald-500' checked={datesOk} onChange={(e) => setDatesOk(e.target.checked)} />
                                    <span>I have checked every period's dates above.</span>
                                </label>
                                <Button disabled={!typeOk || !datesOk} onClick={() => confirm.ask({ title: `Initialise ${preview.label}`, message: `${preview.periods.length} periods from ${preview.start} to ${preview.end}. A person with FIN.calendar.approve must approve it. Periods are then opened through approval.`, confirmLabel: 'Propose', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${FIN_API}/calendar/year/init`, { leId: le.id, fy: y.fy, reason, confirmType: true, confirmDates: true }); setPreview(null); onDone('Proposed for approval.'); })}>
                                    Propose initialisation
                                </Button>
                            </>
                        )}
                    </div>
                )}
                {confirm.sheet}
            </Card>
        );
    return (
        <Card title={`${y.label} · ${y.start} to ${y.end}`} right={<CalendarStatus status={calendarYearDisplayStatus(y)} budgetable={calendarBudgetDisplay(y)}/>}>
            {(can.calendar_manage||can.close_run)&&<div className='flex justify-end'><button type='button' className='flex h-11 w-11 items-center justify-center rounded-xl border border-line text-ink' aria-label='Period management menu' aria-expanded={manage} onClick={()=>{setManage(!manage);if(manage)changePick([])}}><Ellipsis className='h-5 w-5'/></button></div>}
            {manage&&(can.calendar_manage||can.close_run)&&<div className='space-y-2 rounded-xl border border-line bg-panel p-3'>
                <SelectField label='Period management action' value={mode} disabled={checking} onChange={e=>{setMode(e.target.value as BulkPeriodAction);changePick([])}}>{can.close_run&&<option value='closed'>Close periods</option>}{can.calendar_manage&&<option value='open'>Open eligible periods</option>}{can.close_run&&<><option value='reopen'>Reopen to Transitioning</option><option value='locked'>Lock closed periods</option></>}</SelectField>
                <p className='text-sm text-ink'>{selected.length} selected · {eligible.length} eligible for {verb.toLowerCase()}</p>
                <div className='flex flex-wrap gap-2'><Button variant='secondary' disabled={checking||!eligible.length} onClick={()=>changePick(eligible)}>Select all eligible</Button><Button variant='secondary' disabled={checking||!selected.length} onClick={()=>changePick([])}>Clear selection</Button></div>
                {mode==='closed'&&eligible.length>0&&<SelectField label='Close consecutively through' value={selected.length?String(selected[selected.length-1]):''} disabled={checking} onChange={e=>changePick(e.target.value?closeThrough(y.periods,Number(e.target.value)).filter(n=>eligible.includes(n)):[])}><option value=''>Choose the last period to close</option>{eligible.map(no=><option key={no} value={no}>{y.periods.find(p=>p.no===no)?.name??'P'+no}</option>)}</SelectField>}
                {mode==='closed'&&<label className='flex min-h-11 items-start gap-3 rounded-xl border border-line p-3 text-sm text-ink'><input type='checkbox' className='mt-0.5 h-5 w-5 accent-emerald-500' checked={autoResolve} disabled={checking} onChange={e=>{setAutoResolve(e.target.checked);setReview(null)}}/><span>Resolve routines automatically: carry starting balances forward and calculate inventory adjustments for approval with the close.</span></label>}
                <p className='text-xs text-muted'>Periods close consecutively from the first period not yet closed. MEMS runs the closure routines automatically, then requests approval.</p>
            </div>}
            <ul className='divide-y divide-line overflow-hidden rounded-xl border border-line'>
                {y.periods.map((p) => {
                    const isActive = active?.fy === y.fy && active.no === p.no;
                    return (
                        <li key={p.no} className={'flex items-center gap-2 px-2'+(isActive?' cal-current-row':'')}>
                            {manage&&eligible.includes(p.no) && <label className='-m-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center'><input type='checkbox' aria-label={`${verb} ${p.name}`} className='h-5 w-5 accent-emerald-500' checked={selected.includes(p.no)} disabled={checking} onChange={() => toggle(p.no)} /></label>}
                            <button type='button' onClick={() => go(`fin_calendar/${y.fy}/${p.no}`)} className='flex min-h-12 min-w-0 flex-1 items-center gap-2 text-left'>
                                <span className='min-w-0 flex-1'>
                                    <span className='block break-words text-sm text-ink'>
                                        {p.name}
                                        {isActive && <span className='block text-xs font-semibold text-ink'>Current date period</span>}
                                    </span>
                                    <span className='block font-mono text-[11px] text-muted'>
                                        {p.start} to {p.end}
                                        {p.weeks ? ` · ${p.weeks} weeks` : ''}
                                    </span>
                                </span>
                                <span className='flex shrink-0 flex-col items-end gap-1'><CalendarStatus status={p.status} label={p.statusLabel} budgetable={y.budgetEnabled!==false&&budgetPeriodEnabled(p)}/>{y.budgetEnabled!==false&&budgetPeriodEnabled(p)&&<span className='text-[10px] font-medium text-ink'>Budgetable</span>}</span>
                                {p.status === 'locked' && <Lock className='h-4 w-4 shrink-0 text-muted'/>}
                                <ChevronRight className='h-4 w-4 text-muted' />
                            </button>
                        </li>
                    );
                })}
            </ul>
            {y.yearEndJournal && (
                <button type='button' className='min-h-11 text-sm text-brand' onClick={() => go(`fin_journal/${y.yearEndJournal}`)}>
                    Year-end close posted: {y.yearEndJournal}
                </button>
            )}
            {err&&<Alert tone='error'>{err}</Alert>}
            {review&&<div className='max-h-[60vh] space-y-2 overflow-y-auto overscroll-contain rounded-xl border border-line p-3'><p className='font-semibold text-sm text-ink'>Period readiness{review.adjustmentTotal?' · adjustments '+fmt(review.adjustmentTotal):''}</p>{review.periods.some(p=>p.deferred)&&<Alert tone='info'>MEMS stopped at a problem it cannot resolve automatically. Resolve it and run the same selection again; {review.periods.filter(p=>p.deferred).length} later period(s) are waiting, not failed.</Alert>}{review.periods.filter(p=>!p.deferred).map(p=><div key={p.no} className={p.problems.length?'mems-warning rounded-lg p-2 text-sm':'rounded-lg border border-line p-2 text-sm text-ink'}><p className='font-medium'>{p.name} · {p.problems.length?'Action required':p.adjustment?'Ready with adjustment':'Ready'}</p>{(p.routines??[]).map(r=><p key={r.code} className='mt-1 flex items-start gap-2'><span aria-hidden className={'mt-0.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full '+(r.status==='failed'?'bg-red-500':r.status==='resolved'?'bg-amber-500':'bg-emerald-500')}/><span><span className='font-medium'>{r.label}</span>: {r.detail}</span></p>)}{p.adjustment&&<div className='mt-1 rounded-lg border border-line p-2'><p className='text-xs font-semibold'>Adjustment posted on approval · {fmt(p.adjustment.total)}</p>{p.adjustment.lines.map(l=><p key={l.ccId+l.glCode} className='font-mono text-[11px]'>{l.ccCode} · {l.glCode} · {l.amount>0?'+':''}{fmt(l.amount)}</p>)}</div>}{p.problems.map((problem,i)=><p key={i} className='mt-1'>{problem}</p>)}{p.problems.length>0&&<button type='button' className='min-h-11 text-ink underline' onClick={()=>go('fin_calendar/'+y.fy+'/'+p.no)}>Open period checks →</button>}</div>)}</div>}
            {manage&&permitted&&selected.length>0&&<div className='flex flex-wrap gap-2 rounded-xl border border-line bg-panel p-3'><Button variant='secondary' disabled={checking} onClick={inspect}>{checking?'Checking…':'Check readiness (optional)'}</Button><Button disabled={checking} onClick={submit}><CalendarCheck className='h-4 w-4'/> {checking?'Checking…':mode==='closed'?'Close '+selected.length+' periods':'Propose '+verb.toLowerCase()+' '+selected.length+' periods'}</Button></div>}
            {confirm.sheet}
        </Card>
    );
}

// Administrative calendar actions live in Finance Setup; financial year navigation remains in the calendar.
export function FinancialYearSetup({le}:{le:Entity}){
    const {data,error,loading,reload}=useLoad(()=>callBackend<CalData>(FIN_API+'/calendar/get',{leId:le.id}),[le.id]);
    const [add,setAdd]=useState(''),[adding,setAdding]=useState(false),[msg,setMsg]=useState(''),[err,setErr]=useState('');
    if(loading&&!data)return <Spinner/>;
    if(error||!data)return <Alert tone='error'>{error||'Could not load the calendar.'}</Alert>;
    const done=(m:string)=>{setMsg(m);reload();};
    return <div className='space-y-3'>
        {msg&&<Alert tone='success'>{msg}</Alert>}{err&&<Alert tone='error'>{err}</Alert>}
        {!data.settings&&<Alert tone='warn'>Approve calendar rules before initialising financial years.</Alert>}
            <Card title='Current date period'><p className='text-sm text-ink'>Automatic rollover at midnight ({data.timeZone??'Africa/Nairobi'}). Previous periods transition until Finance approves closure.</p>
                {data.active ? (
                    <p className='text-sm text-ink'>
                        {data.active.name} of FY {data.active.fy} <CalendarStatus status={data.active.status} budgetable={data.years.some(y=>y.fy===data.active!.fy&&y.budgetEnabled!==false&&y.periods.some(p=>p.no===data.active!.no&&budgetPeriodEnabled(p)))}/>
                        <button className='block min-h-11 text-ink underline' onClick={()=>go('fin_calendar/'+data.active!.fy+'/'+data.active!.no)}>Manage current date period →</button>
                    </p>
                ) : (
                    <p className='text-sm text-soft'>No initialised year covers today.</p>
                )}
            </Card>
            {data.can.calendar_manage && data.canAdd.length > 0 && (
                <Card title='Add a financial year'>
                    <div className='flex items-end gap-2'>
                        <div className='min-w-0 flex-1'>
                            <SelectField id='fc-add' label='Financial year' value={add} onChange={(e) => setAdd(e.target.value)} hint='From last year up to five years ahead.'>
                                <option value=''>Choose</option>
                                {data.canAdd.map((y) => (
                                    <option key={y} value={y}>
                                        FY {y}
                                    </option>
                                ))}
                            </SelectField>
                        </div>
                        <Button disabled={!add||adding} onClick={async () => {setAdding(true);setErr('');try{await callBackend(`${FIN_API}/calendar/year/add`, { leId: le.id, fy: Number(add) });setAdd('');done(`FY ${add} added. Generate and propose its periods.`);}catch(e){setErr(errText(e));}finally{setAdding(false);}}}>
                            <Plus className='h-4 w-4' /> {adding?'Adding…':'Add'}
                        </Button>
                    </div>
                </Card>
            )}

        <Button variant='secondary' onClick={()=>go('fin_calendar')}>View financial calendar <ChevronRight className='h-4 w-4'/></Button>
    </div>;
}

export function FinancialYears({ le, selectedFy }: { le: Entity; selectedFy?:number }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<CalData>(`${FIN_API}/calendar/get`, { leId: le.id }), [le.id]);
    const [msg, setMsg] = useState('');
    const confirm=useConfirm();
    const [periodNo,setPeriodNo]=useState('');
    type Dependency={category:string;id:string;title:string;fy:number;period:number|null;status:string;at:string;byName:string;forceDeletable:boolean};
    type DeletionPreview={records:Dependency[];blockers:string[];warnings?:string[];token:string;canForce:boolean};
    const [deletion,setDeletion]=useState<DeletionPreview|null>(null),[depBusy,setDepBusy]=useState(false),[depError,setDepError]=useState('');
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the calendar.'}</Alert>;
    const done = (m: string) => {
        setMsg(m);
        reload();
    };
    const selected=data.years.find(y=>y.fy===selectedFy);
    const inspectDeletion=async(y:YearRow)=>{setDepBusy(true);setDepError('');setDeletion(null);try{setDeletion(await callBackend<DeletionPreview>(FIN_API+'/calendar/year/dependencies',{leId:le.id,fy:y.fy}));}catch(e){setDepError(errText(e));}finally{setDepBusy(false);}};
    const forceDelete=(y:YearRow,p:DeletionPreview)=>confirm.ask({title:'Force delete '+y.label,message:'Permanently remove the financial year, its periods and '+p.records.length+' listed Finance records, irrespective of their status. Later financial years remain. This is a destructive test-data reset, not a reversal of operational transactions. A high-priority audit snapshot of each record is retained.',testOverride:true,tone:'danger',confirmLabel:'Force delete year & records',phrase:'FORCE DELETE FY '+y.fy,acknowledge:'I reviewed all listed records and understand they will be deleted.',reason:{label:'Reason',minLength:15}},async reason=>{await callBackend(FIN_API+'/calendar/year/reset',{leId:le.id,fy:y.fy,action:'delete',force:true,dependencyToken:p.token,confirm:'FORCE DELETE FY '+y.fy,reason});go('fin_calendar');});
    const reset=(y:YearRow,action:'delete'|'align')=>confirm.ask({title:(action==='delete'?'Delete ':'Align ')+y.label,message:action==='delete'?'Permanently remove this year and its periods, including open periods. Dependent financial records block deletion. A high-priority snapshot remains in audit.':'Regenerate unused periods using the approved default. Existing period statuses reset to Not yet open; the previous configuration remains in audit.',testOverride:true,tone:'danger',confirmLabel:action==='delete'?'Delete year':'Align to default',phrase:(action==='delete'?'DELETE FY ':'ALIGN FY ')+y.fy,reason:{label:'Reason',minLength:15}},async reason=>{await callBackend(FIN_API+'/calendar/year/reset',{leId:le.id,fy:y.fy,action,reason,confirm:(action==='delete'?'DELETE FY ':'ALIGN FY ')+y.fy});if(action==='delete')go('fin_calendar');else done('Calendar aligned to the approved default.');});
    const budgeting=(y:YearRow,no:number,enabled:boolean)=>confirm.ask({title:(enabled?'Enable':'Disable')+' budgeting',message:'This changes planning eligibility only, not posting status. Applies on Finance approval.',confirmLabel:'Propose',reason:{label:'Reason',minLength:10}},async reason=>{await callBackend(FIN_API+'/calendar/year/budget',{leId:le.id,fy:y.fy,no,enabled,reason});done('Budget eligibility proposed.');});
    if(selectedFy!==undefined)return <div className='space-y-3'>{msg&&<Alert tone='success'>{msg}</Alert>}<Pending items={data.pending}/>{!selected?<Alert tone='warn'>Financial year not found.</Alert>:<>
      <Card title='Year configuration'><Facts rows={[['Default rule',data.defaultRule?data.defaultRule.name+' · v'+data.defaultRule.version:'Not configured'],['Recorded rule',selected.ruleId?selected.ruleId+' · v'+selected.ruleVersion:'Legacy / not recorded'],['Budgeting',<BudgetLabel enabled={calendarBudgetDisplay(selected)}/>]]}/>{selected.mismatch&&<div className='mems-warning rounded-xl p-3 text-sm'>{selected.mismatch}</div>}<Button variant='secondary' onClick={()=>go('fin_setup/calendar'+(data.defaultRule?'/'+data.defaultRule.id:''))}>Review default calendar rule</Button>{data.canResetYear&&selected.mismatch&&selected.status!=='draft'&&<Button testOverride onClick={()=>reset(selected,'align')}>Align to default rule</Button>}{data.canResetYear&&<Button variant='danger' testOverride disabled={depBusy} onClick={()=>inspectDeletion(selected)}>{depBusy?'Checking records…':'Review & delete financial year'}</Button>}</Card>
      {depError&&<Alert tone='error'>{depError}</Alert>}{deletion&&data.canResetYear&&<Card title={'Deletion review · '+deletion.records.length+' dependent record(s)'}><p className='text-sm text-ink'>Review the records below. Test Mode Super Admin force deletion ignores calendar order and Finance record status. Later financial years are retained. Related operational records outside the listed Finance scope are not reset.</p>{(deletion.warnings??[]).map(w=><p key={w} className='mems-warning rounded-lg p-2 text-sm'>{w}</p>)}{deletion.blockers.map(b=><p key={b} className='mems-error rounded-lg p-2 text-sm'>{b}</p>)}{deletion.records.map(r=><div key={r.category+':'+r.id} className='rounded-lg border border-line p-3 text-sm text-ink'><p className='font-semibold'>{r.title.replaceAll('_',' ')} · {r.category}</p><p className='break-all font-mono text-xs'>{r.id}</p><p>FY {r.fy}{r.period?' · P'+r.period:''}{r.status?' · '+r.status:''}</p>{r.at&&<p>{fmtDate(r.at)}{r.byName?' · '+r.byName:''}</p>}<p className='font-medium'>{r.forceDeletable?'Eligible for force deletion':'Separate resolution required'}</p>{r.category==='Finance requests'&&<Button variant='secondary' onClick={()=>go('fin_approvals/'+r.id)}>Open request</Button>}</div>)}{!deletion.records.length&&<p className='text-sm'>No dependent records found.</p>}<Button variant='secondary' disabled={depBusy} onClick={()=>inspectDeletion(selected)}>Refresh records</Button>{deletion.canForce&&<Button variant='danger' testOverride onClick={()=>forceDelete(selected,deletion)}>Force delete year &amp; {deletion.records.length} records</Button>}<Button variant='secondary' onClick={()=>setDeletion(null)}>Cancel deletion review</Button></Card>}
      {selected.status!=='draft'&&<Card title='Budgeting eligibility'><p className='text-sm text-muted'>Existing ordinary periods inherit enabled until explicitly disabled. Only future ordinary periods can be changed; adjustment periods are excluded.</p>{data.can.calendar_manage&&selected.periods.some(p=>p.status==='future'&&!p.special)&&<><Button variant='secondary' onClick={()=>budgeting(selected,0,selected.budgetEnabled===false)}>{selected.budgetEnabled===false?'Enable year for budgeting':'Disable year for budgeting'}</Button><SelectField label='Future period' value={periodNo} onChange={e=>setPeriodNo(e.target.value)}><option value=''>Choose period</option>{selected.periods.filter(p=>p.status==='future'&&!p.special).map(p=><option key={p.no} value={p.no}>{p.name} · {p.budgetEnabled===false?'Disabled':'Enabled'}</option>)}</SelectField>{selected.periods.some(p=>String(p.no)===periodNo&&p.status==='future'&&!p.special)&&<Button variant='secondary' onClick={()=>budgeting(selected,Number(periodNo),selected.periods.find(p=>String(p.no)===periodNo)?.budgetEnabled===false)}>Toggle selected period budgeting</Button>}</>}{(selected.budgetHistory??[]).map((h,i)=><p key={i} className='text-xs text-ink'>{fmtDate(h.at)} · {h.byName} · {h.no?'P'+h.no:'Year'} {h.enabled?'enabled':'disabled'} · {h.reason}</p>)}</Card>}
      <YearCard key={selected.fy} le={le} y={selected} active={data.active} can={data.can} onDone={done}/>
      {selected.periods.length>0&&<Card title='Period status changes'>{selected.periods.map(p=><details key={p.no} className='rounded-xl border border-line p-2'><summary className='text-sm text-ink'>{p.name} · {p.statusLabel} · {selected.budgetEnabled!==false&&budgetPeriodEnabled(p)?'Budgetable':'Not budgetable'}</summary>{!p.history.length?<p className='text-sm text-muted'>No status changes recorded.</p>:p.history.map((h,i)=><p key={i} className='text-xs text-ink'>{fmtDate(h.at)} · {h.from} → {h.to} · {h.byName} {h.note?'· '+h.note:''}</p>)}</details>)}</Card>}
    </>}{confirm.sheet}</div>;
    return (
        <>
            {msg && <Alert tone='success'>{msg}</Alert>}
            {!data.settings && <Alert tone='warn'>Finance setup is not approved yet. Approve the calendar rules in Finance &gt; Setup before initialising years.</Alert>}
            <Pending items={data.pending} />
            <CalendarGuide/>
            {[...data.years].reverse().map((y) => (
                <section key={y.fy} className={'cal-year-card cal-year-'+calendarTone(calendarYearDisplayStatus(y))+(calendarBudgetDisplay(y)?' cal-year-budgetable':'')} aria-label={y.label+' · '+(calendarBudgetDisplay(y)?'Budgetable':'Not budgetable')}>
                    <div className='flex items-center gap-2'>
                        <h2 className='min-w-0 flex-1 text-sm font-semibold text-ink'>{y.label}</h2>
                        <span className='text-xs font-semibold'>{CAL_LABEL[calendarYearDisplayStatus(y)]??calendarYearDisplayStatus(y)}</span>
                        <button type='button' className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-panel text-ink' aria-label={'View financial year '+y.fy} title={'View financial year '+y.fy} onClick={()=>go('fin_calendar/'+y.fy)}><ChevronRight className='h-5 w-5' aria-hidden='true'/></button>
                    </div>
                    <p className='text-sm text-ink'>{y.status==='draft'?'Not initialized':y.start+' to '+y.end+' · '+y.periods.length+' periods'}</p>
                    {data.active?.fy===y.fy&&<p className='text-sm font-semibold text-ink'>Current financial year</p>}
                    <div className='flex flex-wrap items-center gap-2 text-sm'><span className='font-medium'>{calendarBudgetDisplay(y)?'Budgetable':'Not budgetable'}</span><span className='text-ink'>{y.periods.filter(p=>p.status==='open').length} open · {y.periods.filter(p=>['closed','locked'].includes(p.status)).length} closed/locked</span></div>
                    {y.mismatch&&<p className='mems-warning rounded-lg p-2 text-sm'>{y.mismatch}</p>}
                </section>
            ))}
            {!data.years.length && <p className='text-sm text-muted'>No financial years yet.</p>}
        </>
    );
}

// ----- One period: period-end work -----

interface CloseStatus {
    period: { fy: number; no: number; name: string; label: string; status: string; start: string; end: string; special: boolean; last: boolean; canResumePosting?:boolean; budgetEnabled?:boolean;history?:PeriodRow['history'] };
    yearEndJournal: string;
    yearEndNotNeeded: boolean;
    runs: Array<{ id: string; kind: string; at: string; byName: string; balanced: boolean; clean: boolean; status: string; journalId: string; lines: Array<{ ccCode: string; ccName: string; glCode: string; ledger: number; stock: number; diff: number }>; grir: Array<{ po: string; amount: number; since: string; ageDays: number }> }>;
    requests: Array<{ id: string; typeLabel: string; title: string; status: string; result: Record<string, unknown>; next: string }>;
    can: { run: boolean; journal: boolean;calendar?:boolean };
}
interface TbRow {
    glCode: string;
    glName: string;
    statement: string;
    ccCode: string;
    ccName: string;
    open: number;
    dr: number;
    cr: number;
    close: number;
}
const TB_COLS: Array<Column<TbRow>> = [
    { key: 'gl', label: 'Account', value: (r) => r.glCode, render: (r) => <span className='font-mono text-xs'>{r.glCode}</span> },
    { key: 'name', label: 'Name', value: (r) => r.glName },
    { key: 'st', label: 'BS / PL', value: (r) => r.statement },
    { key: 'cc', label: 'Cost center', value: (r) => `${r.ccCode} ${r.ccName}`.trim(), hidden: true },
    { key: 'open', label: 'Opening', type: 'number', value: (r) => r.open, render: (r) => <Balance value={r.open} /> },
    { key: 'dr', label: 'Debits', type: 'number', value: (r) => r.dr, render: (r) => <span className='font-mono text-sky-300'>{fmt(r.dr)}</span> },
    { key: 'cr', label: 'Credits', type: 'number', value: (r) => r.cr, render: (r) => <span className='font-mono text-amber-300'>{fmt(r.cr)}</span> },
    { key: 'close', label: 'Closing', type: 'number', value: (r) => r.close, render: (r) => <Balance value={r.close} /> },
];

function Trial({ le, fy, no }: { le: Entity; fy: number; no: number }) {
    const [byCc, setByCc] = useState(() => { try { return !!sessionStorage.getItem('mems.table.open.fin.tb.cc'); } catch { return false; } });
    const { data, error, loading } = useLoad(() => callBackend<{ rows: TbRow[]; totals: { open: number; dr: number; cr: number; close: number }; balanced: boolean }>(`${FIN_API}/close/tb`, { leId: le.id, fy, no, byCc }), [le.id, fy, no, byCc]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the trial balance.'}</Alert>;
    return (
        <div className='space-y-2'>
            <div className='flex flex-wrap items-center gap-2'>
                <Pill status={data.balanced ? 'clean' : 'failed'} label={data.balanced ? 'Balanced' : 'Does not balance'} />
                <span className='text-xs text-muted'>
                    Debits {fmt(data.totals.dr)} · Credits {fmt(data.totals.cr)}
                </span>
                <Button variant='secondary' onClick={() => setByCc(!byCc)}>
                    {byCc ? 'By account' : 'By account and cost center'}
                </Button>
            </div>
            <p className='text-xs text-muted'>The trial balance is recorded automatically when closure is requested.</p>
            <RichTable id={`fin.tb.${byCc ? 'cc' : 'gl'}`} tabKey='tb' columns={byCc ? TB_COLS.map((c) => (c.key === 'cc' ? { ...c, hidden: false } : c)) : TB_COLS} rows={data.rows} rowKey={(r) => `${r.glCode}|${r.ccCode}`} empty='No balances in this period.' fileName={`trial-balance-${le.code}-${fy}-P${no}`} height='h-96' />
        </div>
    );
}

function Realloc({ le, fy, no, onDone }: { le: Entity; fy: number; no: number; onDone: (m: string) => void }) {
    const [sender, setSender] = useState('');
    const [ccQ, setCcQ] = useState('');
    const prev = useLoad(() => (sender ? callBackend<{ accounts: Array<{ code: string; name: string; amount: number }>; receivers: Array<{ id: string; code: string; name: string }> }>(`${FIN_API}/close/realloc/preview`, { leId: le.id, fy, no, senderCc: sender }) : Promise.resolve(null)), [sender]);
    const all = useLoad(() => callBackend<{ costCenters: Array<{ id: string; code: string; name: string }> }>(`${FIN_API}/cc/list`, { leId: le.id }), [le.id]);
    const [gls, setGls] = useState<string[]>([]);
    const [recv, setRecv] = useState<Array<{ ccId: string; pct: string }>>([{ ccId: '', pct: '100' }]);
    const [note, setNote] = useState('');
    const confirm = useConfirm();
    const total = recv.reduce((s, r) => s + (Number(r.pct) || 0), 0);
    const ccs = (all.data?.costCenters ?? []).filter((c) => `${c.code} ${c.name}`.toLowerCase().includes(ccQ.toLowerCase()));
    const ok = sender && gls.length && recv.every((r) => r.ccId && Number(r.pct) > 0) && Math.abs(total - 100) < 0.001;
    return (
        <div className='space-y-2'>
            <Field id='ra-q' label='Find the sending cost center' value={ccQ} onChange={(e) => setCcQ(e.target.value)} />
            <SelectField id='ra-s' label='Sending cost center' value={sender} onChange={(e) => { setSender(e.target.value); setGls([]); }}>
                <option value=''>Choose</option>
                {ccs.map((c) => (
                    <option key={c.id} value={c.id}>
                        {c.code} {c.name}
                    </option>
                ))}
            </SelectField>
            {prev.loading && sender && <Spinner />}
            {prev.error && <Alert tone='error'>{prev.error}</Alert>}
            {prev.data && (
                <>
                    {!prev.data.accounts.length && <p className='text-sm text-muted'>No debit balance on profit and loss accounts in this period.</p>}
                    {prev.data.accounts.map((a) => (
                        <label key={a.code} className='flex min-h-11 items-center gap-3 rounded-xl border border-line px-3 text-sm'>
                            <input type='checkbox' className='h-5 w-5 accent-emerald-500' checked={gls.includes(a.code)} onChange={() => setGls(gls.includes(a.code) ? gls.filter((x) => x !== a.code) : [...gls, a.code])} />
                            <span className='min-w-0 flex-1 truncate text-ink'>
                                {a.code} {a.name}
                            </span>
                            <span className='font-mono text-sky-300'>{fmt(a.amount)}</span>
                        </label>
                    ))}
                    <p className='text-xs text-muted'>Receiving cost centers and their share (must add up to 100%).</p>
                    {recv.map((r, i) => (
                        <div key={i} className='flex items-end gap-2'>
                            <div className='min-w-0 flex-1'>
                                <SelectField id={`ra-r-${i}`} label={`Receiver ${i + 1}`} value={r.ccId} onChange={(e) => setRecv(recv.map((x, k) => (k === i ? { ...x, ccId: e.target.value } : x)))}>
                                    <option value=''>Choose</option>
                                    {prev.data!.receivers.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.code} {c.name}
                                        </option>
                                    ))}
                                </SelectField>
                            </div>
                            <div className='w-24'>
                                <Field id={`ra-p-${i}`} label='%' inputMode='decimal' value={r.pct} onChange={(e) => setRecv(recv.map((x, k) => (k === i ? { ...x, pct: e.target.value.replace(/[^\d.]/g, '') } : x)))} />
                            </div>
                        </div>
                    ))}
                    <div className='flex gap-2'>
                        <Button variant='secondary' onClick={() => setRecv([...recv, { ccId: '', pct: '' }])}>
                            Add receiver
                        </Button>
                        {recv.length > 1 && (
                            <Button variant='secondary' onClick={() => setRecv(recv.slice(0, -1))}>
                                Remove last
                            </Button>
                        )}
                    </div>
                    <p className={`text-xs ${Math.abs(total - 100) < 0.001 ? 'text-muted' : 'text-amber-300'}`}>Total {fmt(total)}%</p>
                    <Field id='ra-n' label='Basis of the reallocation (e.g. headcount, floor area)' value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} />
                    <Button disabled={!ok} onClick={() => confirm.ask({ title: 'Propose the reallocation', message: 'The system computes the amounts from the balances of this period; they are checked again at approval. Approval follows the finance chart of authority.', confirmLabel: 'Propose', reason: { label: 'Reason', minLength: 15 } }, async (reason) => { await callBackend(`${FIN_API}/close/realloc/propose`, { leId: le.id, fy, no, senderCc: sender, glCodes: gls, receivers: recv.map((r) => ({ ccId: r.ccId, pct: Number(r.pct) })), note, reason }); onDone('Reallocation proposed for approval.'); })}>
                        Propose reallocation
                    </Button>
                </>
            )}
            {confirm.sheet}
        </div>
    );
}

type PeriodTab = 'checklist' | 'tb' | 'recon' | 'realloc';
function PeriodView({ le, fy, no, tab, onTab }: { le: Entity; fy: number; no: number; tab: PeriodTab; onTab:(tab:PeriodTab)=>void }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<CloseStatus>(`${FIN_API}/close/status`, { leId: le.id, fy, no }), [le.id, fy, no]);
    const [msg, setMsg] = useState('');
    const [err, setErr] = useState('');
    const confirm = useConfirm();
    const [blocked,setBlocked]=useState<string[]>([]);
    const lastRecon = useMemo(() => data?.runs.find((r) => r.kind === 'inventory'), [data]);
    const lastTb = useMemo(() => data?.runs.find((r) => r.kind === 'trial_balance'), [data]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the period.'}</Alert>;
    const p = data.period;
    const done = (m: string) => {
        setMsg(m);
        setErr('');
        setBlocked([]);
        reload();
    };
    const act = (to: string, title: string, message: string, url = 'calendar/period/status') =>
        confirm.ask({ title, message, confirmLabel: 'Confirm', tone: to === 'locked' ? 'danger' : 'primary', reason: { label: 'Reason', minLength: 10 }, ...(to === 'locked' ? { phrase: 'LOCK' } : {}) }, async (reason) => {
            const result=await callBackend<StatusResult>(`${FIN_API}/${url}`, { leId: le.id, fy, no, to, reason,returnReadiness:true });
            if(result.ready===false){
                const problems=(result.periods??[]).flatMap(p=>p.problems);
                setMsg('');setErr('');setBlocked(problems);reload();
                if(problems.some(s=>/inventory reconciliation/i.test(s)))onTab('recon');else onTab('checklist');
                return;
            }
            done(to === 'closing' ? 'Period-end work started: operational postings into this period stop.' : to === 'reopen_from_closing' ? 'The period is open again.' : 'Proposed for approval.');
        });
    const work = ['open', 'closing'].includes(p.status);
    const differences=lastRecon?.status==='differences'?lastRecon.lines.filter(l=>l.diff!==0):[];
    const pendingAdjustment=data.requests.find(r=>r.status==='pending'&&r.typeLabel==='Inventory reconciliation adjustment');
    return (
        <>
            {msg && <Alert tone='success'>{msg}</Alert>}
            {err && <Alert tone='error'>{err}</Alert>}
            {blocked.length>0&&<Card title='Closure exceptions' tone='warn'><p className='text-sm text-ink'>The period remains unchanged. Resolve the following items before requesting closure again.</p>{blocked.map((problem,i)=><p className='text-sm' key={i}>{problem}</p>)}<Button variant='secondary' onClick={()=>onTab('checklist')}>View checklist</Button></Card>}
            <Card title={`${p.name} · ${p.label}`} right={<CalendarStatus status={p.status} budgetable={p.budgetEnabled===true}/>}>
                <Facts rows={[['Dates', `${p.start} to ${p.end}`], ['Kind', p.special ? 'Year-end adjustment period' : 'Normal period'], ['Last trial balance', lastTb ? `${fmtDate(lastTb.at)}, ${lastTb.balanced ? 'balanced' : 'NOT balanced'}` : 'Not run'], ['Last inventory reconciliation', lastRecon ? `${fmtDate(lastRecon.at)}, ${lastRecon.status}` : 'Not run']]} />
                <div><BudgetLabel enabled={p.budgetEnabled===true}/></div><CalendarGuide/>
                {data.can.calendar&&p.status==='future'&&<Button onClick={()=>act('open','Propose opening period','Open the period for posting through Finance approval. Earlier periods must be opened in order.')}>Propose open period</Button>}
                {p.status==='closing'&&<Alert tone='warn'>{p.canResumePosting?'This is the current financial period, but routine posting is paused. Reopen to Open to resume normal posting.':'This period is Transitioning: routine posting is paused; approved period-end corrections remain available.'}</Alert>}
                {data.can.run&&p.canResumePosting&&<Button onClick={()=>act('reopen_from_closing','Reopen current period','Resume normal authorized postings in the current financial period. The reason and status change will be recorded in the audit history.')}>Reopen to Open</Button>}
                {p.canResumePosting&&!data.can.run&&<p className='text-sm text-muted'>Ask a Finance period-end accountant (FIN.close.run) to reopen this period.</p>}
                {data.can.run&&p.status==='closed'&&<Button variant='secondary' onClick={()=>act('reopen','Propose reopening','Reopening returns this period to Transitioning for approved corrections and period-end routines, not unrestricted posting. Periods closed after it must be reopened with it, and the Financial Controller approves.')}>Propose reopen to Transitioning</Button>}
                {data.can.run && (
                    <div className='flex flex-wrap gap-2'>
                        {p.status === 'open' && <Button variant='secondary' onClick={() => act('closing', 'Start period-end work', 'Routine postings stop; approved period-end corrections can still be posted.')}>Start period-end</Button>}
                        
                        {work && <Button onClick={() => act('closed', 'Propose closing the period', 'MEMS carries the starting balances forward, reconciles inventory and records the trial balance automatically. Inventory differences become a calculated adjustment approved with the close. Earlier periods not yet closed must be closed first or together.')}>Propose close</Button>}
                        {p.status === 'closed' && <Button variant='danger' onClick={() => act('locked', 'Propose locking the period', 'A locked period can never be reopened. Earlier periods must be locked first; the last period of the year needs the year-end close.')}>Propose lock</Button>}
                        
                    </div>
                )}
            </Card>
            {tab === 'checklist' && (
                <>
                    <Card title='Before closing'>
                        <ul className='space-y-1 text-sm'>
                            <li className={lastTb?.balanced ? 'cal-check-ok' : 'mems-warning rounded-lg p-2'}>{lastTb?.balanced ? '✓' : '•'} Trial balance recorded and balanced</li>
                            <li className={lastRecon && (lastRecon.clean || lastRecon.status === 'adjusted') ? 'cal-check-ok' : 'mems-warning rounded-lg p-2'}>{lastRecon && (lastRecon.clean || lastRecon.status === 'adjusted') ? '✓' : '•'} Inventory agrees with the ledger (or the difference is approved and posted)</li>
                            <li className={data.requests.some((r) => r.status === 'pending') ? 'mems-warning rounded-lg p-2' : 'cal-check-ok'}>{data.requests.some((r) => r.status === 'pending') ? '•' : '✓'} No period-end request waiting</li>
                            {p.last && <li className={data.yearEndJournal || data.yearEndNotNeeded ? 'cal-check-ok' : 'mems-warning rounded-lg p-2'}>{data.yearEndJournal || data.yearEndNotNeeded ? '✓' : '•'} Year-end close posted (needed before locking the last period)</li>}
                        </ul>
                        {differences.length>0&&<Button variant='secondary' onClick={()=>onTab('recon')}>Resolve inventory differences ({differences.length})</Button>}
                        {p.last && !data.yearEndJournal && !data.yearEndNotNeeded && data.can.run && work && (
                            <Button onClick={() => confirm.ask({ title: 'Propose the year-end close', message: 'Every profit and loss balance of the year is closed to retained earnings in this period. Earlier periods must be closed. Approval follows the finance chart of authority.', confirmLabel: 'Propose', reason: { label: 'Reason', minLength: 15 } }, async (reason) => { await callBackend(`${FIN_API}/close/yearend/propose`, { leId: le.id, fy, reason }); done('Year-end close proposed for approval.'); })}>
                                Propose year-end close
                            </Button>
                        )}
                        {data.yearEndJournal && (
                            <button type='button' className='min-h-11 text-sm text-brand' onClick={() => go(`fin_journal/${data.yearEndJournal}`)}>
                                Year-end close: {data.yearEndJournal}
                            </button>
                        )}
                    </Card>
                    <Card title='Requests for this period'>
                        {!data.requests.length && <p className='text-sm text-muted'>None.</p>}
                        {data.requests.map((r) => (
                            <button key={r.id} type='button' onClick={() => go(`fin_approvals/${r.id}`)} className='block min-h-11 w-full py-1 text-left text-sm'>
                                <span className='flex items-center gap-2'>
                                    <span className='font-mono text-xs text-muted'>{r.id}</span>
                                    <span className='min-w-0 flex-1 truncate text-ink'>{r.title}</span>
                                    <Pill status={r.status} />
                                </span>
                                {r.status === 'pending' && r.next && <span className='mt-0.5 block text-xs text-amber-200'>Next to approve: {r.next}</span>}
                            </button>
                        ))}
                    </Card>
                    <Card title='Period status changes'>{!(p.history??[]).length&&<p className='text-sm text-muted'>No status changes recorded.</p>}{(p.history??[]).map((h,i)=><p key={i} className='text-sm text-ink'>{fmtDate(h.at)} · {h.from} → {h.to} · {h.byName} {h.note?'· '+h.note:''}</p>)}</Card>
                    <Card title='Period-end routine history'>
                        {!data.runs.length && <p className='text-sm text-muted'>No routines run yet.</p>}
                        {data.runs.map((r) => (
                            <p key={r.id} className='text-xs text-soft'>
                                {fmtDate(r.at)} · {r.kind === 'inventory' ? 'Inventory reconciliation' : 'Trial balance'} by {r.byName}: {r.kind === 'inventory' ? r.status : r.balanced ? 'balanced' : 'not balanced'}
                                {r.journalId ? ` · ${r.journalId}` : ''}
                            </p>
                        ))}
                    </Card>
                </>
            )}
            {tab === 'tb' && <Trial le={le} fy={fy} no={no} />}
            {tab === 'recon' && (
                <Card title='Inventory and GR/IR'>
                    <p className='text-xs text-muted'>Reconciliation runs automatically when closure is requested.</p>
                    {!lastRecon && <p className='text-sm text-muted'>Not run for this period.</p>}
                    {lastRecon && (
                        <div className='space-y-2'>
                            <p className='text-xs text-muted'>
                                {fmtDate(lastRecon.at)} by {lastRecon.byName} · <Pill status={lastRecon.status} />
                            </p>
                            {differences.length>0&&<div className='space-y-2 rounded-xl border border-line p-3'><p className='font-semibold text-sm text-ink'>{differences.length} inventory difference(s) · Gross difference {fmt(differences.reduce((sum,l)=>sum+Math.abs(l.diff),0))} {le.functionalCurrency}</p><p className='text-sm text-muted'>These are period-end values. Check the source transactions and opening valuation before proposing any adjustment. A difference alone is not proof that the ledger is wrong.</p><Button variant='secondary' onClick={()=>go('fin_setup/opening')}>Review opening balances</Button>{pendingAdjustment&&<Button variant='secondary' onClick={()=>go('fin_approvals/'+pendingAdjustment.id)}>Review pending adjustment {pendingAdjustment.id}</Button>}</div>}
                            <RichTable
                                id='fin.recon'
                                tabKey='recon'
                                columns={[
                                    { key: 'cc', label: 'Warehouse', value: (l: CloseStatus['runs'][number]['lines'][number]) => `${l.ccCode} ${l.ccName}` },
                                    { key: 'gl', label: 'Account', value: (l) => l.glCode },
                                    { key: 'led', label: 'Ledger', type: 'number', value: (l) => l.ledger, render: (l) => fmt(l.ledger) },
                                    { key: 'stk', label: 'Stock valuation', type: 'number', value: (l) => l.stock, render: (l) => fmt(l.stock) },
                                    { key: 'diff', label: 'Difference', type: 'number', value: (l) => l.diff, render: (l) => <span className={l.diff ? 'font-semibold text-red-300' : 'text-emerald-300'}>{fmt(l.diff)}</span> },
                                ]}
                                rows={differences.length?differences:lastRecon.lines}
                                rowKey={(l) => `${l.ccCode}|${l.glCode}`}
                                empty='No inventory in the ledger or in stock.'
                                fileName={`inventory-reconciliation-${le.code}-${fy}-P${no}`}
                                height='h-64'
                            />
                            {lastRecon.status === 'differences' && data.can.run && work && !pendingAdjustment && (
                                <Button onClick={() => confirm.ask({ title: 'Propose the adjustment', message: 'Only proceed when the historical stock value is verified and the cause of the difference is understood. The proposed ledger adjustment goes to the reconciliation differences account and requires Finance approval. Correct source or opening balance errors instead of using an adjustment to hide them.', confirmLabel: 'Request approval', acknowledge:'I verified the period-end valuation and the cause of the difference.', reason: { label: 'Explanation of the difference', minLength: 15 } }, async (reason) => { await callBackend(`${FIN_API}/close/recon/propose`, { leId: le.id, runId: lastRecon.id, reason }); done('Adjustment proposed for approval.'); })}>
                                    Propose adjustment
                                </Button>
                            )}
                            <p className='text-sm font-semibold text-ink'>GR/IR: received or accepted, not yet invoiced</p>
                            <RichTable
                                id='fin.grir'
                                tabKey='recon'
                                columns={[
                                    { key: 'po', label: 'Purchase order', value: (g: CloseStatus['runs'][number]['grir'][number]) => g.po },
                                    { key: 'amt', label: 'Open amount', type: 'number', value: (g) => g.amount, render: (g) => <span className='font-mono text-amber-300'>{fmt(g.amount)}</span> },
                                    { key: 'since', label: 'Since', type: 'date', value: (g) => g.since },
                                    { key: 'age', label: 'Age (days)', type: 'number', value: (g) => g.ageDays },
                                ]}
                                rows={lastRecon.grir}
                                rowKey={(g) => g.po}
                                onRowClick={(g) => go(`procurement_orders/${g.po}`)}
                                empty='Nothing open.'
                                fileName={`grir-${le.code}-${fy}-P${no}`}
                                height='h-64'
                            />
                            <p className='text-xs text-muted'>GR/IR items are cleared by supplier invoices in Accounts Payable (not built yet).</p>
                        </div>
                    )}
                </Card>
            )}
            {tab === 'realloc' && (data.can.run && work ? <Card title='Reallocate costs between cost centers'><Realloc le={le} fy={fy} no={no} onDone={done} /></Card> : <Alert tone='info'>Reallocation needs FIN.close.run and an open or closing period.</Alert>)}
            {confirm.sheet}
        </>
    );
}

export default function FinCalendar({ fy, no }: { fy?: string; no?: string }) {
    const ent = useEntity();
    const year=fy&&/^\d{4}$/.test(fy);
    const period = year && no && /^\d{1,2}$/.test(no);
    const [tab, setTab] = useState<PeriodTab>(() => restoredTableTab<PeriodTab>(['checklist','tb','recon','realloc'], 'checklist'));
    return (
        <FinScreen
            title={period ? `Period ${no} of FY ${fy}` : year?`Financial year ${fy}`:'Financial calendar'}
            subtitle={period ? 'Period-end work' : 'Years, periods and the active period'}
            onBack={() => (period ? go('fin_calendar/'+fy) : year?go('fin_calendar'):go('module/FIN'))}
            entityState={ent}
            nav={period ? [{ value: 'checklist', label: 'Checklist', icon: ClipboardCheck }, { value: 'tb', label: 'Trial balance', icon: Table2 }, { value: 'recon', label: 'Reconciliation', icon: RefreshCw }, { value: 'realloc', label: 'Reallocation', icon: Coins }] : undefined}
            navValue={period ? tab : undefined}
            onNav={setTab}
        >
            {(le) => (period ? <PeriodView key={le.id+':'+fy+':'+no} le={le} fy={Number(fy)} no={Number(no)} tab={tab} onTab={setTab} /> : <FinancialYears key={le.id+':'+(fy??'list')} le={le} selectedFy={year?Number(fy):undefined}/>)}
        </FinScreen>
    );
}
