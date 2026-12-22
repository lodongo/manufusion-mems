import MntExternalProcurement from './MntExternalProcurement';
import MntSpareRisk from './MntSpareRisk';
import MntExpectedDates from './MntExpectedDates';
import { useState } from 'react';
import { CheckCircle2, Circle, ClipboardCheck, Lock, ShieldCheck, Wallet } from 'lucide-react';
import { Alert, Field, TextArea } from '../components/ui';
import { Badge, Button, Card } from '../admin/kit';
import { workspaceNavigate as navigate } from '../lib/route';
import { mntApi, type MntData } from './MntWorkOrder';
import { ReadinessLink, type JumpToPlan, type Blocker } from './MntReadinessLinks';
import MntGateHint from './MntGateHint';

// The planner's readiness checklist on a work order: spares, services and people come from the task tabs; the
// schedule is locked here, the assessment risks reviewed, and the estimated cost sent for Chart of Authority approval
// (someone other than the planner approves it). Readiness can be confirmed only when every item is done; the work
// order then waits for a maintenance window. The server recomputes everything on each read and on confirmation.

const money = (n: number, currency: string) => `${currency} ${Number(n || 0).toLocaleString('en', { maximumFractionDigits: 2 })}`;
const COST_LABEL: Record<string, string> = { none: 'Not submitted', pending: 'Waiting for approval', approved: 'Approved', stale: 'Changed since approval: submit again', rejected: 'Rejected: submit again', withdrawn: 'Withdrawn', superseded: 'Dates moved to another period: submit again' };

export default function MntReadiness({ code, wo, cycle, checklist, canPlan, canConfirm, onGo, onOpenWindow, currency, onDone, onReadinessConfirmed, testModeOverride = false }: { code: string; wo: MntData; cycle?:MntData; checklist: MntData; canPlan: boolean; canConfirm:boolean; onGo:JumpToPlan; onOpenWindow?:()=>void; currency: string; onReadinessConfirmed?: () => void; onDone: () => void; testModeOverride?: boolean }) {
    const [specialist,setSpecialist]=useState<Record<string,MntData>>({});
    const [start, setStart] = useState<string>(wo.scheduledStart || '');
    const [end, setEnd] = useState<string>(wo.scheduledEnd || '');
    const [dateNote, setDateNote] = useState('');
    const [riskNote, setRiskNote] = useState('');
    const [allowance, setAllowance] = useState<string>(String(checklist.estimate?.allowance ?? 0));
    const [reason, setReason] = useState('');
    const [justification, setJustification] = useState('');
    const [busy, setBusy] = useState('');
    const [failure, setFailure] = useState('');
    const [info, setInfo] = useState('');
    const items: MntData[] = checklist.items || [];
    const blockers:Blocker[]=checklist.blockers||[];
    const done = (key: string) => !!items.find((i) => i.key === key)?.done;
    const est = checklist.estimate || {};
    const cost = checklist.cost || {};
    const budget = checklist.budget || {};
    const expectedBudget=checklist.expectedBudget;
    const datesChanged = start !== (wo.scheduledStart || '') || end !== (wo.scheduledEnd || '');
    const minNewStart=cycle?.restrictedTypes?.includes(wo.maintenanceTypeCode)?cycle.nextStart:cycle?.today;
    const moves=Math.max(Number(wo.startDateMoves)||0,(wo.dateChanges||[]).filter((x:MntData)=>x.fromStart&&x.fromStart!==x.toStart).length);
    const invalidNewStart=start!==wo.scheduledStart&&(moves>=2||!!minNewStart&&start<minNewStart);
    const allowanceNum = Number(allowance) || 0;
    const total = Number(est.total || 0) - Number(est.allowance || 0) + allowanceNum;
    const overBudget = budget.available === null || budget.available === undefined || total > Number(budget.available);
    const editable = canPlan && ['planning', 'plan_ready'].includes(wo.status);
    const spareCount=(wo.assessmentTasks||[]).reduce((n:number,t:MntData)=>n+(t.spares||[]).length,0);

    const act = async (action: string, body: MntData, ok: string) => {
        setBusy(action);
        setFailure('');
        setInfo('');
        try {
            const r = await mntApi({ code, action, ...body });
            setInfo(r.requestId ? `${ok} (${r.requestId}).` : ok);
            onDone();
            // Plan confirmed: go straight to creating or attaching the maintenance window.
            if (action === 'confirm_readiness') onReadinessConfirmed?.();
        } catch (e) {
            setFailure(e instanceof Error ? e.message : 'Could not save.');
        } finally {
            setBusy('');
        }
    };

    if (!['planning', 'plan_ready'].includes(wo.status))
        return wo.readiness?.at ? (
            <Card className='space-y-1 text-sm'>
                <p className='flex items-center gap-2 font-semibold text-ink'><CheckCircle2 className='h-4 w-4 text-brand' />Ready · confirmed by {wo.readiness.name}</p>
                <p className='text-soft'>Estimate {money(wo.readiness.estimate, currency)} · cost approved {wo.costApproval?.approvedByName ? `by ${wo.costApproval.approvedByName}` : ''}</p>
                {wo.windowStart ? <p className='text-soft'>Window {new Date(wo.windowStart).toLocaleString()} to {new Date(wo.windowEnd).toLocaleString()}</p> : onOpenWindow&&<Button variant='secondary' onClick={onOpenWindow}>Put it in a maintenance window</Button>}
            </Card>
        ) : null;

    return (
        <Card className='space-y-4'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
                <div>
                    <p className='text-xs font-semibold uppercase tracking-wide text-brand'>Planning</p>
                    <h2 className='text-lg font-semibold text-ink'>Readiness checklist</h2>
                </div>
                <Badge tone={checklist.ready ? 'brand' : 'warn'}>{items.filter((i) => i.done).length} of {items.length} done</Badge>
            </div>
            <ul className='space-y-1.5'>
                {items.map((i) => {
                    const issue=blockers.find(b=>b.key===i.key);
                    return (
                    <li key={i.key} id={!editable?'mnt-plan-'+i.key:undefined} tabIndex={-1} className='flex flex-wrap items-start gap-2 text-sm'>
                        {i.done ? <CheckCircle2 className='mt-0.5 h-4 w-4 shrink-0 text-brand' /> : <Circle className='mt-0.5 h-4 w-4 shrink-0 text-muted' />}
                        <span className='min-w-0 flex-1 basis-40'><span className='text-ink'>{i.label}</span>{i.detail ? <span className='block text-xs text-soft'>{i.detail}</span> : null}</span>
                        {issue&&editable&&<ReadinessLink issue={issue} onGo={onGo}/>}
                    </li>
                );})}
            </ul>
            {editable && (
                <>
                    {(wo.assessmentTasks||[]).filter((t:MntData)=>t.externalResource?.type).map((t:MntData)=>{const saved=wo.taskPlanning?.[t.id]?.externalSpecialist,form=specialist[t.id]||{};const set=(key:string,value:string)=>setSpecialist(old=>({...old,[t.id]:{...old[t.id],[key]:value}}));return <section key={t.id} id={'mnt-specialist-'+t.id} tabIndex={-1} className='scroll-mt-28 space-y-2 rounded-xl border border-line p-3'><p className='font-semibold'>External specialist · {t.title||t.description}</p><p className='text-sm text-soft'>{t.externalResource.persons} required · {t.externalResource.hours??'—'} hours per person</p><p className='text-sm text-soft'>{t.externalResource.notes}</p>{t.externalResource.skillRequirements?.map((r:MntData)=><p key={r.skillCode} className='text-xs text-soft'>{r.skillLabel||r.skillCode} · {r.level}</p>)}{saved?.at&&<p className='text-sm'>Confirmed: {saved.provider} · {saved.availableDate} · {saved.reference}</p>}<MntExternalProcurement code={code} taskId={t.id} kind='specialist' entry={saved} canPlan={!saved?.at} defaultDate={wo.scheduledStart} onDone={onDone}/>{saved?.status==='secured'&&!saved?.at&&<>{[['persons','Number of specialists','number'],['availableDate','Confirmed availability','date'],['note','Confirmation evidence','text']].map(([key,label,type])=><Field key={key} label={label} className='mt-1' type={type} value={form[key]||''} onChange={e=>set(key,e.target.value)}/>)}<Button testOverride={testModeOverride} variant='secondary' busy={busy==='confirm_external_specialist'} disabled={!form.persons||!form.availableDate||!form.note} onClick={()=>act('confirm_external_specialist',{taskId:t.id,...form},'External specialist confirmed')}>Confirm external specialist</Button></>}</section>;})}
                    <section id='mnt-plan-schedule' tabIndex={-1} className='scroll-mt-28 space-y-2 rounded-xl border border-line p-3'>
                        <MntExpectedDates start={wo.expectedStart} end={wo.expectedEnd} source={wo.expectedDateSource}/><div className='rounded-xl border border-line p-3 space-y-2'><p className='font-semibold text-sm'>Spare availability & scheduling analysis</p><p className='text-xs text-soft'>Analyse all submitted task spare requirements together, using current issuable stock, this order’s reservations, and 13 weeks of lead-time history. Expected dates are locked risk targets; only scheduled dates may be changed.</p>{spareCount>0?<MntSpareRisk code={code} spareCount={spareCount} expectedStart={wo.expectedStart} onRecommend={(s,e)=>{setStart(s);setEnd(e);setDateNote('');setInfo('Recommended scheduled dates loaded. Review, add a reason and lock dates to apply.');}}/>:<p className='text-xs text-soft'>No spares required for this work order.</p>}</div><p className='flex items-center gap-2 text-sm font-semibold text-ink'><Lock className='h-4 w-4' />Schedule dates {done('schedule') && <Badge tone='brand'>Locked</Badge>}</p>
                        <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                            <Field label='Scheduled start' type='date' disabled={moves>=2} min={start===wo.scheduledStart?undefined:minNewStart} value={start} onChange={(e) => setStart(e.target.value)}/>
                            <Field label='Scheduled end' type='date' min={start} value={end} onChange={(e) => setEnd(e.target.value)}/>
                        </div>
                        {cycle?.restrictedTypes?.includes(wo.maintenanceTypeCode)&&<p className='text-xs text-soft'>New start dates must be in the next weekly cycle or later ({minNewStart}). Previously accepted start dates remain valid.</p>}
                        <p className="text-xs text-soft">Scheduled start date changes: {moves}/2 {moves>=2?'· locked':''}</p>
                        {datesChanged && <Field label='Why do the dates change? *' value={dateNote} onChange={(e) => setDateNote(e.target.value)}/>}
                        <Button testOverride={testModeOverride} variant='secondary' busy={busy === 'lock_schedule'} disabled={!start || !end || end < start || invalidNewStart || (datesChanged && dateNote.trim().length < 10)}
                            onClick={() => act('lock_schedule', { scheduledStart: start, scheduledEnd: end, note: dateNote.trim() }, 'Dates locked')}>{done('schedule') && !datesChanged ? 'Locked' : 'Lock dates'}</Button>
                    </section>

                    <section id='mnt-plan-risk' tabIndex={-1} className='scroll-mt-28 space-y-2 rounded-xl border border-line p-3'>
                        <p className='flex items-center gap-2 text-sm font-semibold text-ink'><ShieldCheck className='h-4 w-4' />Risk assessment {done('risk') && <Badge tone='brand'>Reviewed</Badge>}</p>
                        <p className='text-xs text-soft'>Review each task's hazards, machine status, LOTO and permits on the Risk assessment tab, then record the review.</p>
                        {!done('risk')&&(wo.assessmentTasks||[]).map((task:MntData)=><Button key={task.id} variant="secondary" className="h-auto min-h-11 whitespace-normal py-2" onClick={()=>onGo('mnt-task-section',task.id,'Risk assessment')}>Review risks · {task.title}</Button>)}
                        {!done('risk') && <TextArea label='Review notes *' rows={2} value={riskNote} onChange={(e) => setRiskNote(e.target.value)}/>}
                        {!done('risk') && <Button testOverride={testModeOverride} variant='secondary' busy={busy === 'review_risk'} disabled={riskNote.trim().length < 10} onClick={() => act('review_risk', { note: riskNote.trim() }, 'Risk review recorded')}>Confirm risk review</Button>}
                    </section>

                    <section id='mnt-plan-cost' tabIndex={-1} className='scroll-mt-28 space-y-2 rounded-xl border border-line p-3'>
                        {expectedBudget&&<p className='rounded-lg border border-line p-2 text-xs text-soft'>Expected resource funding target · {expectedBudget.period}: {expectedBudget.budget==null?'Budget not set':money(expectedBudget.available,currency)+' available'} · {wo.expectedStart||'—'}</p>}<p className='flex items-center gap-2 text-sm font-semibold text-ink'><Wallet className='h-4 w-4' />Cost and budget <Badge tone={cost.current ? 'brand' : cost.status === 'pending' ? 'warn' : 'muted'}>{COST_LABEL[cost.status] || cost.status}</Badge></p>
                        <dl className='grid grid-cols-2 gap-x-3 gap-y-1 text-sm'>
                            <dt className='text-soft'>Labour</dt><dd className='text-right text-ink'>{money(est.labour, currency)}</dd>
                            <dt className='text-soft'>Spares</dt><dd className='text-right text-ink'>{money(est.spares, currency)}</dd>
                            <dt className='text-soft'>Services</dt><dd className='text-right text-ink'>{money(est.services, currency)}</dd>
                            <dt className='text-soft'>Allowance</dt><dd className='text-right text-ink'>{money(allowanceNum, currency)}</dd>
                            <dt className='font-semibold text-ink'>Estimate</dt><dd className='text-right font-semibold text-ink'>{money(total, currency)}</dd>
                        </dl>
                        <p className='text-xs text-soft'>
                            Scheduled execution budget · {wo.costCenterCode} · {budget.period}: {budget.budget === null || budget.budget === undefined ? 'not set' : `${money(budget.budget, currency)} · committed ${money(budget.committed, currency)} · available ${money(budget.available, currency)}`}
                        </p>
                        {(est.uncosted || []).length > 0 && (
                            <p className='rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-ink'>No cost yet for: {est.uncosted.map((u: MntData) => u.item).join(', ')}. Cover them with the allowance.</p>
                        )}
                        {cost.status !== 'pending' && !cost.current && (
                            <>
                                <Field label='Allowance for items without a cost' type='number' inputMode='decimal' min={0} value={allowance} onChange={(e) => setAllowance(e.target.value)}/>
                                {overBudget && <TextArea label={budget.budget === null || budget.budget === undefined ? 'No budget is set for this period: why must the work go ahead? *' : 'Over budget: why? *'} rows={2} value={justification} onChange={(e) => setJustification(e.target.value)}/>}
                                <Field label='Reason for the request *' value={reason} onChange={(e) => setReason(e.target.value)}/>
                                <Button testOverride={testModeOverride} busy={busy === 'submit_cost'} disabled={reason.trim().length < 10 || (overBudget && justification.trim().length < 20) || allowanceNum < 0}
                                    onClick={() => act('submit_cost', { allowance: allowanceNum, reason: reason.trim(), justification: justification.trim() }, 'Sent for Chart of Authority approval')}>Submit cost for approval</Button>
                            </>
                        )}
                        {cost.status === 'pending' && <p className='text-xs text-soft'>{cost.requestId} is with the Chart of Authority approvers (Maintenance › Budgets & cost approvals).</p>}
                        {cost.status==='pending'&&<Button variant="secondary" onClick={()=>navigate('organization_admin/mnt_budgets')}>Go to cost approvals</Button>}
                        {cost.current&&budget.budget==null&&<p className="text-xs text-soft">The cost check has passed. The missing budget does not block readiness.</p>}
                    </section>
                </>
            )}
            {failure && <MntGateHint message={failure} />}
            {info && <Alert tone='success'>{info}</Alert>}
            <div id="mnt-readiness-actions" tabIndex={-1} className="scroll-mt-28 space-y-3">
                {(blockers.length>0||datesChanged)&&<section aria-label="Readiness blockers" className="space-y-2 rounded-xl border border-line p-3">
                    <h3 className="font-semibold">What’s blocking readiness</h3>
                    {datesChanged&&<div className="space-y-2 text-sm">
                        <p>Lock your changed dates or restore the saved dates.</p>
                        <Button variant="secondary" onClick={()=>onGo('mnt-plan-schedule')}>Go to schedule dates</Button>
                    </div>}
                    {blockers.map((b,i)=><div key={i} className="space-y-2 border-t border-line pt-2 text-sm">
                        {b.taskTitle&&<p className="font-medium">{b.taskTitle}</p>}
                        <p>{b.message}</p>
                        {(!editable&&b.key==='external_specialist')?<p className="text-soft">A planner must secure this specialist.</p>:<ReadinessLink issue={b} onGo={onGo}/>}
                    </div>)}
                </section>}
                {!canConfirm&&<Alert tone="warn">A planner with work order release permission must confirm readiness.</Alert>}
                {editable&&<Button testOverride={testModeOverride} className='w-full' busy={busy === 'confirm_readiness'} disabled={!checklist.ready||!canConfirm||!!busy||datesChanged} onClick={() => act('confirm_readiness', {}, 'Readiness confirmed. Add the order to a maintenance window.')}>
                    <ClipboardCheck className='h-4 w-4' />Confirm readiness
                </Button>}
            </div>
        </Card>
    );
}
