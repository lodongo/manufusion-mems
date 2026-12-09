import { useMemo, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, ChevronDown, Hammer, Lock, Route, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Alert, TextArea } from '../components/ui';
import { Button, Spinner, useLoad } from '../admin/kit';
import { callBackend } from '../lib/backend';
import { workspaceNavigate as navigate } from '../lib/route';
import { activitySteps, localParts, type Scheduled } from '../shared/maintenanceWindowPlan';
import { clock, dayLabel, fmtH, STARTED, type InsightActivity, type Scenario, type WindowInsight } from './mntWindowTypes';
import { BreakInFields, breakInPayload, breakInProblems, emptyBreakIn, type BreakInState } from './MntPmFeedback';
import type { MntSetup } from './mntShared';
import { MntDialog, mntApi } from './MntWorkOrder';
import MntGateHint from './MntGateHint';

const FINISHED = ['completed', 'partial', 'not_executed'];
const STEP_TONES = ['bg-brand/80', 'bg-brand/55', 'bg-brand/35'];

type Row = { a: InsightActivity; s: Scheduled | null };

/**
 * Work order drill-down: its tasks in sequence (reorder, critical path, float, people), each task's activity steps
 * laid out in time, closure progress, role-authorized closure verification and break-in jobs.
 */
export default function MntWindowOrder({ insight, scenario, names, woCode, onBack, canReorder, onReorder, onVerify, onBookBreakIn, lockReason }: {
    insight: WindowInsight; scenario: Scenario; names: Record<string, string>; woCode: string; onBack: () => void;
    canReorder: boolean; onReorder: (woCode: string, taskIds: string[]) => void;
    onVerify: (a: InsightActivity, verified: boolean) => void; onBookBreakIn: (a: InsightActivity) => void;
    lockReason: (a: Scheduled) => string;
}) {
    const zone = insight.timeZone, order = insight.orders.find((o) => o.code === woCode);
    const [open, setOpen] = useState<string>('');
    const byKey = new Map(scenario.scheduled.map((s) => [s.key, s]));
    const rows: Row[] = insight.activities.filter((a) => a.woCode === woCode).map((a) => ({ a, s: byKey.get(a.key) || null }))
        .sort((x, y) => (x.s?.seq ?? 1e6 + x.a.seq) - (y.s?.seq ?? 1e6 + y.a.seq));
    if (!order) return <div className="p-3"><Button variant="secondary" onClick={onBack}><ArrowLeft size={16} />Back</Button><p className="mt-2 text-sm text-soft">This work order is not in the window.</p></div>;
    const timed = rows.filter((r) => r.s).map((r) => r.s!) as Scheduled[];
    const first = timed.length ? Math.min(...timed.map((s) => s.start)) : null, last = timed.length ? Math.max(...timed.map((s) => s.end)) : null;
    const critical = timed.filter((s) => scenario.critical.has(s.key));
    const ids = rows.map((r) => r.a.taskId);
    const move = (i: number, d: -1 | 1) => { const next = [...ids]; [next[i], next[i + d]] = [next[i + d], next[i]]; onReorder(woCode, next); };
    const pct = (n: number) => (order.tasks ? Math.round((100 * n) / order.tasks) : 0);
    const progress: Array<[string, number, string]> = [
        ['Executed', order.executed ?? order.done, 'bg-brand'],
        ['Reconciled', order.reconciled ?? 0, 'bg-emerald-600'],
        ['Closure verified', order.verified ?? 0, 'bg-amber-500'],
    ];
    const when = (ms: number) => `${dayLabel(localParts(ms, zone).day)} ${clock(ms, zone)}`;
    return (
        <div className="h-full space-y-3 overflow-y-auto overscroll-contain p-2">
            <div className="sticky -top-2 z-10 -mx-2 -mt-2 flex items-start gap-2 border-b border-line bg-page p-2">
                <button type="button" aria-label="Back to the chart" onClick={onBack} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line"><ArrowLeft size={18} /></button>
                <div className="min-w-0 flex-1">
                    <p className="font-mono text-xs text-brandsoft">{order.code} · {order.status.replaceAll('_', ' ')}{order.safetySigned ? ' · safety signed' : ''}</p>
                    <h2 className="break-words text-base font-semibold text-ink">{order.title}</h2>
                    <p className="text-xs text-soft">{rows.length} task{rows.length === 1 ? '' : 's'}{first !== null && last !== null ? ` · ${when(first)} → ${when(last)} · ${fmtH((last - first) / 3600000)}` : ''}</p>
                </div>
                <Button variant="secondary" onClick={() => navigate('organization_admin/work_orders/' + order.code)}>Open</Button>
            </div>
            <section aria-label="Closure progress" className="space-y-2 rounded-2xl border border-line bg-panel p-3">
                <h3 className="text-sm font-semibold">Closure progress</h3>
                {progress.map(([label, n, tone]) => (
                    <div key={label} className="text-xs">
                        <div className="flex justify-between"><span>{label}</span><span className="tabular-nums text-soft">{n}/{order.tasks} · {pct(n)}%</span></div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-line"><div className={'h-full ' + tone} style={{ width: pct(n) + '%' }} /></div>
                    </div>
                ))}
                {insight.settings.requireClosureVerification && <p className="text-xs text-amber-600">Window closure requires every executed task to be verified.</p>}
            </section>
            {critical.length > 0 && (
                <section aria-label="Critical path" className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
                    <h3 className="flex items-center gap-2 font-semibold"><Route size={16} aria-hidden className="text-amber-600" />On the window critical path</h3>
                    <p className="text-xs text-soft">{critical.map((s) => `#${s.seq + 1} ${s.title}`).join(' → ')} · any delay here moves the window finish.</p>
                </section>
            )}
            <ol className="space-y-2">
                {rows.map(({ a, s }, i) => {
                    const lock = s ? lockReason(s) : 'Not placed in time yet.';
                    const finished = FINISHED.includes(a.status), started = finished || STARTED.includes(a.status) || !!a.actualStart;
                    const crit = !!s && scenario.critical.has(s.key), float = s ? scenario.float[s.key] || 0 : 0, overlaps = s ? scenario.overlapKeys.get(s.key) || [] : [];
                    const steps = s ? activitySteps(s.start, s.hours, a.steps || [], a.stepHours || []) : (a.steps || []).map((t, j) => ({ index: j + 1, title: t, start: 0, end: 0, hours: 0 }));
                    const doneSteps = new Map((a.stepsDone || []).map((d) => [d.index, d]));
                    const mine = (a.performers || []).includes(insight.me || '');
                    const verifyBlock = !insight.canVerify ? 'Closure verification needs the technical closure approval role.' : order.safetySigned ? 'Locked after safety sign-off.' : !finished ? 'Verify after the task is finished.' : mine ? 'You performed this task; another authorized person verifies it.' : '';
                    const canMove = canReorder && !started;
                    // A task never moves ahead of a task it technically depends on (the window save levels by dependencies).
                    const prev = rows[i - 1]?.a, next = rows[i + 1]?.a;
                    const upBlock = !prev ? 'First task' : STARTED.includes(prev.status) || FINISHED.includes(prev.status) ? 'The task before has started' : (a.dependsOn || []).includes(prev.taskId) ? 'Depends on the task before' : '';
                    const downBlock = !next ? 'Last task' : (next.dependsOn || []).includes(a.taskId) ? 'The next task depends on this one' : '';
                    return (
                        <li key={a.key} className={'rounded-2xl border p-3 ' + (overlaps.length ? 'border-red-500/50' : crit ? 'border-amber-500/60' : 'border-line') + ' bg-panel'}>
                            <div className="flex items-start gap-2">
                                <div className="flex shrink-0 flex-col items-center gap-1">
                                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand/15 text-sm font-semibold text-brand">{i + 1}</span>
                                    {canReorder && <>
                                        <button type="button" aria-label={'Move ' + a.title + ' earlier'} title={upBlock || undefined} disabled={!canMove || !!upBlock} onClick={() => move(i, -1)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-line disabled:opacity-30"><ArrowUp size={16} /></button>
                                        <button type="button" aria-label={'Move ' + a.title + ' later'} title={downBlock || undefined} disabled={!canMove || !!downBlock} onClick={() => move(i, 1)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-line disabled:opacity-30"><ArrowDown size={16} /></button>
                                    </>}
                                </div>
                                <div className="min-w-0 flex-1 space-y-1">
                                    <p className="break-words text-sm font-semibold text-ink">{a.title}</p>
                                    <div className="flex flex-wrap gap-1 text-xs">
                                        <span className={'rounded-full border px-2 py-0.5 ' + (finished ? 'border-emerald-600/40 bg-emerald-600/10' : started ? 'border-brand/40 bg-brand/10' : 'border-line')}>{a.status.replaceAll('_', ' ')}</span>
                                        {crit && <span className="rounded-full border border-amber-500/50 bg-amber-500/10 px-2 py-0.5">Critical</span>}
                                        {!crit && s && <span className="rounded-full border border-line px-2 py-0.5">Float {float} min</span>}
                                        {overlaps.length > 0 && <span className="inline-flex items-center gap-1 rounded-full border border-red-500/50 bg-red-500/10 px-2 py-0.5 text-red-700"><TriangleAlert size={12} aria-hidden />Person overlap</span>}
                                        {lock && !finished && <span className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-soft" title={lock}><Lock size={12} aria-hidden />Locked</span>}
                                    </div>
                                    <p className="text-xs text-soft">{s ? `${when(s.start)} → ${clock(s.end, zone)} · ${fmtH(s.hours)}` : `Not placed in time · ${fmtH(a.hours)}`}{a.actualStart ? ` · actual ${when(Date.parse(a.actualStart))}${a.actualEnd ? ' → ' + clock(Date.parse(a.actualEnd), zone) : ''}` : ''}</p>
                                    <p className="truncate text-xs text-soft">{(s?.personnel || a.personnel).map((p) => names[p] || p).join(', ') || 'No people allocated'}</p>
                                    {(a.dependsOn || []).length > 0 && <p className="text-xs text-soft">After {(a.dependsOn || []).map((d) => '#' + (ids.indexOf(d) + 1 || d)).join(', ')}</p>}
                                </div>
                            </div>
                            {steps.length > 0 && (
                                <div className="mt-2">
                                    <button type="button" aria-expanded={open === a.key} onClick={() => setOpen((v) => (v === a.key ? '' : a.key))} className="flex min-h-11 w-full items-center gap-2 text-left">
                                        <span className="flex h-3 min-w-0 flex-1 overflow-hidden rounded-full bg-line" aria-hidden>
                                            {steps.map((st, j) => <span key={j} className={(doneSteps.has(j) ? 'bg-emerald-600' : STEP_TONES[j % 3]) + ' h-full border-r border-page'} style={{ width: (s && s.hours ? (100 * st.hours) / s.hours : 100 / steps.length) + '%' }} />)}
                                        </span>
                                        <span className="shrink-0 text-xs text-soft">{doneSteps.size ? `${doneSteps.size}/${steps.length} done` : `${steps.length} steps`}</span>
                                        <ChevronDown size={16} aria-hidden className={'shrink-0 transition-transform ' + (open === a.key ? 'rotate-180' : '')} />
                                    </button>
                                    {open === a.key && (
                                        <ol className="mt-1 space-y-1 border-l-2 border-brand/40 pl-3">
                                            {steps.map((st) => (
                                                <li key={st.index} className="text-xs">
                                                    <span className="font-semibold">{doneSteps.has(st.index - 1) ? '✓ ' : ''}{st.index}. {st.title}</span>
                                                    {s && <span className="block text-soft">Planned {clock(st.start, zone)} → {clock(st.end, zone)} · {Math.round(st.hours * 60)} min</span>}
                                                    {doneSteps.has(st.index - 1) && <span className="block text-emerald-700">Done by {doneSteps.get(st.index - 1)!.name || '—'} · {doneSteps.get(st.index - 1)!.minutes} min actual</span>}
                                                </li>
                                            ))}
                                        </ol>
                                    )}
                                </div>
                            )}
                            <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2">
                                <label className={'flex min-h-11 flex-1 items-center gap-2 text-sm ' + (verifyBlock && !a.verifiedAt ? 'text-soft' : '')}>
                                    <input type="checkbox" className="h-5 w-5" checked={!!a.verifiedAt} disabled={!!verifyBlock} onChange={(e) => onVerify(a, e.target.checked)} />
                                    <span className="min-w-0"><span className="flex items-center gap-1 font-medium"><ShieldCheck size={14} aria-hidden />Closure verified</span>
                                        <span className="block text-xs text-soft">{a.verifiedAt ? `${a.verifiedBy} · ${new Date(a.verifiedAt).toLocaleString()}` : verifyBlock || 'Tick after checking the task closure on site.'}</span></span>
                                </label>
                                {insight.canBookBreakIn && started && !order.safetySigned && ['scheduled', 'in_progress', 'completed'].includes(order.status) && (
                                    <Button variant="secondary" onClick={() => onBookBreakIn(a)}><Hammer size={16} />Book break-in</Button>
                                )}
                            </div>
                        </li>
                    );
                })}
            </ol>
            {(order.breakIns || []).length > 0 && (
                <section aria-label="Break-in jobs" className="space-y-1 rounded-2xl border border-line bg-panel p-3">
                    <h3 className="flex items-center gap-2 text-sm font-semibold"><Hammer size={16} aria-hidden />Break-in jobs</h3>
                    {order.breakIns!.map((b) => (
                        <button key={b.code} type="button" onClick={() => navigate('organization_admin/work_orders/' + b.code)} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line px-2 text-left text-sm">
                            <span className="min-w-0"><span className="block font-mono text-xs text-brandsoft">{b.code}{b.executed ? ' · executed' : ' · planned'}</span><span className="block truncate">{b.title}</span></span>
                            <span className="shrink-0 text-xs text-soft">{b.workflowLabel || b.status}</span>
                        </button>
                    ))}
                </section>
            )}
        </div>
    );
}

/** Books a break-in job done during a task as an executed sub-order (spares, people and time), from the Gantt. */
export function BreakInDialog({ activity, me, names, onClose, onBooked }: { activity: InsightActivity; me: string; names: Record<string, string>; onClose: () => void; onBooked: (code: string) => void }) {
    const setup = useLoad(() => callBackend<MntSetup>('/api/org/mnt/setup', {}), []);
    const [value, setValue] = useState<BreakInState>(() => emptyBreakIn(me));
    const [tried, setTried] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
    // One booking reference per opened form: a retried submit never books the job twice.
    const [bookingKey] = useState(() => (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40));
    const team = useMemo(() => {
        const out = new Map<string, string>([[me, names[me] || 'Me']]);
        for (const p of [...(activity.performers || []), ...activity.personnel]) out.set(p, names[p] || p);
        return [...out.entries()].map(([id, name]) => ({ id, name }));
    }, [activity, me, names]);
    const problems = breakInProblems(value, me);
    async function submit() {
        setTried(true); setError('');
        if (problems.length) return;
        setBusy(true);
        try {
            const r = await mntApi({ action: 'book_break_in', code: activity.woCode, taskId: activity.taskId, bookingKey, breakIn: breakInPayload(value) });
            onBooked(String(r.code || ''));
        } catch (e) { setError(e instanceof Error ? e.message : 'The break-in job could not be booked.'); } finally { setBusy(false); }
    }
    return (
        <MntDialog title="Book a break-in job" onClose={onClose}>
            <div className="max-h-[75dvh] space-y-3 overflow-y-auto overscroll-contain">
                <p className="text-sm text-soft"><span className="font-mono text-brandsoft">{activity.woCode}</span> · {activity.title}. Booked immediately as an executed sub-order: spares are issued against it, its cost follows the chart of authority and it closes with the parent order.</p>
                <Alert tone="info">Book only a break-in job you took part in; add your own time and the other people who worked on it.</Alert>
                {setup.loading && !setup.data ? <Spinner /> : setup.data?.lists ? <BreakInFields value={value} onChange={setValue} lists={setup.data.lists} team={team} tried={tried} /> : <Alert tone="error">{setup.error || 'Maintenance lists are not available.'}</Alert>}
                {tried && problems.length > 0 && <Alert tone="warn">{problems.join(' ')}</Alert>}
                {error && <MntGateHint message={error} />}
                <div className="flex flex-wrap gap-2">
                    <Button busy={busy} disabled={!setup.data?.lists} onClick={submit}><Hammer size={16} />Book break-in job</Button>
                    <Button variant="secondary" onClick={onClose}>Cancel</Button>
                </div>
            </div>
        </MntDialog>
    );
}

/** Withdraws a closure verification: a reason is required and audited. */
export function WithdrawVerificationDialog({ activity, busy, error, onClose, onConfirm }: { activity: InsightActivity; busy: boolean; error: string; onClose: () => void; onConfirm: (note: string) => void }) {
    const [note, setNote] = useState(''), trimmed = note.trim();
    const invalid = trimmed.length < 10 ? 'Give a reason of at least 10 characters.' : '';
    return (
        <MntDialog title="Withdraw closure verification" onClose={onClose}>
            <div className="space-y-3">
                <p className="text-sm text-soft"><span className="font-mono text-brandsoft">{activity.woCode}</span> · {activity.title} · verified by {activity.verifiedBy || 'another user'}</p>
                <TextArea label="Reason *" rows={3} maxLength={500} value={note} error={note ? invalid : undefined} hint={`${trimmed.length}/500`} onChange={(e) => setNote(e.target.value)} />
                {error && <MntGateHint message={error} />}
                <Button busy={busy} disabled={!!invalid} onClick={() => onConfirm(trimmed)}>Withdraw verification</Button>
            </div>
        </MntDialog>
    );
}
