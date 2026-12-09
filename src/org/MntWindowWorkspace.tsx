import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
    BadgeCheck, ChartGantt, CircleCheck, ClipboardCheck, Download, ListChecks, OctagonAlert, Printer, RefreshCw, RotateCcw, Route, Save,
    Settings2, ShieldCheck, Sparkles, TriangleAlert, Users, Wallet, Wand2, Wrench,
} from 'lucide-react';
import { Screen } from '../components/screen';
import { Alert, Field, TextArea } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { Button, Spinner, useLoad } from '../admin/kit';
import { callBackend } from '../lib/backend';
import { track } from '../lib/audit';
import { workspaceNavigate as navigate } from '../lib/route';
import {
    addDays, criticalPath, hoursInDay, localParts, normalizeGanttSettings, optimizePlan, personDayLoad, personOverlaps, scheduleActivities, zonedEpoch,
    type GanttSettings, type OptimizeMode, type PlanActivity, type Scheduled,
} from '../shared/maintenanceWindowPlan';
import { MaintenanceResponsibility } from './mntShared';
import { MntDialog, mntApi, type MntData } from './MntWorkOrder';
import MntGateHint from './MntGateHint';
import MntSelect from './MntSelect';
import { PmSegments, PmStatusPill } from './mntPmUi';
import MntWindowGantt from './MntWindowGantt';
import MntWindowOrder, { BreakInDialog, WithdrawVerificationDialog } from './MntWindowOrder';
import { MntWindowEquipment, MntWindowResources } from './MntWindowLoading';
import { STARTED, clock, dayLabel, fmtH, type InsightActivity, type InsightOrder, type Scenario, type WindowInsight } from './mntWindowTypes';

type Tab = 'pre' | 'orders' | 'gantt' | 'resources' | 'equipment' | 'costs' | 'post';
const WINDOW_LOCKED = ['in_progress', 'completed', 'superseded', 'cancelled', 'rejected'];
const PAST = 'The start would be in the past.';

type Props = {
    kind: 'execution' | 'weekly';
    /** The execution window or weekly PM window record from the maintenance windows workspace. */
    record: MntData;
    windows: MntData[];
    testModeOverride: boolean;
    failure: string;
    onBack: () => void;
    onChanged: () => Promise<void> | void;
    onEditWindow?: () => void;
    onReport?: () => void;
    onSafety: (stepId: string) => void;
    onCloseWindow: () => void;
    onPaper: (code: string) => void;
    onOpenWindow: (id: string) => void;
    /** Paper checklist download, rendered by the windows screen (kept window scoped). */
    paper?: ReactNode;
};

/**
 * Maintenance window workspace: pre-maintenance checklist, mapped orders, Gantt chart, resources loading,
 * equipment loading, costs and post-maintenance checklist. Planning changes are a scenario until applied;
 * applying re-runs the governed window save (audit, authority, PM intervals, safety, capacity).
 */
export default function MntWindowWorkspace(props: Props) {
    const { kind, record, windows, testModeOverride, failure } = props;
    const insightLoad = useLoad<WindowInsight>(() => mntApi({ action: 'window_insight', kind, windowId: record.id }) as Promise<WindowInsight>, [kind, record.id, record.revision, record.updatedAt]);
    const insight = insightLoad.data;
    const [tab, setTab] = useState<Tab>(['in_progress', 'completed'].includes(String(record.status)) || record.finalClosure?.at ? 'post' : 'gantt');
    const [day, setDay] = useState('');
    const [edits, setEdits] = useState<Record<string, number>>({});
    const [draftSettings, setDraftSettings] = useState<GanttSettings | null>(null);
    const [dialog, setDialog] = useState<'' | 'settings' | 'apply' | 'optimize' | 'critical'>('');
    const [focusOrder, setFocusOrder] = useState('');
    const [breakInFor, setBreakInFor] = useState<InsightActivity | null>(null), [withdrawFor, setWithdrawFor] = useState<InsightActivity | null>(null);
    const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
    useEffect(() => { setEdits({}); setDraftSettings(null); setFocusOrder(''); }, [record.id]);

    const settings = draftSettings ?? insight?.settings ?? normalizeGanttSettings({});
    const settingsDirty = !!insight && !!draftSettings && JSON.stringify(draftSettings) !== JSON.stringify(insight.settings);
    const names = useMemo(() => Object.fromEntries((insight?.people || []).map(p => [p.id, p.name])), [insight]);
    const scenario: Scenario = useMemo(() => {
        const acts = insight?.activities || [];
        const scheduled = scheduleActivities(acts, settings, edits);
        const overlapKeys = new Map<string, { person: string; other: string; minutes: number }[]>();
        for (const o of personOverlaps(scheduled)) {
            overlapKeys.set(o.a, [...(overlapKeys.get(o.a) || []), { person: o.person, other: o.b, minutes: o.minutes }]);
            overlapKeys.set(o.b, [...(overlapKeys.get(o.b) || []), { person: o.person, other: o.a, minutes: o.minutes }]);
        }
        const cp = criticalPath(scheduled, settings), byKey = new Map(acts.map(a => [a.key, a]));
        const changes = scheduled.filter(s => { const a = byKey.get(s.key); return !!a && s.start !== a.start; });
        return { settings, scheduled, overlapKeys, critical: cp.critical, float: cp.float, criticalPeople: cp.criticalPeople, chain: cp.chain, finish: cp.finish, edits, changes };
    }, [insight, settings, edits]);

    const lockReason = (a: Pick<Scheduled, 'key' | 'windowId' | 'status'> & { start: number | null }) => {
        if (!insight) return 'Loading';
        const source = insight.activities.find(x => x.key === a.key), child = insight.childWindows.find(w => w.id === a.windowId);
        if (!insight.canSchedule) return 'View only: maintenance scheduling authority is required to move activities.';
        if (insight.kind === 'execution' && !insight.canReschedule) return 'This window can no longer be rescheduled (started, closed or replaced).';
        if (!a.windowId) return 'Not in an execution window yet: book it in Scheduling first.';
        if (child && WINDOW_LOCKED.includes(child.status)) return 'Its execution window is ' + child.status.replaceAll('_', ' ') + '.';
        if (STARTED.includes(a.status)) return 'Started or finished activities cannot move.';
        if (source?.fixedTime) return 'This PM occurrence has a fixed due time.';
        if (source?.start === null || a.start === null) return 'Not booked yet.';
        if (a.start < Date.now()) return PAST;
        return '';
    };
    const applicable = scenario.changes.filter(c => !lockReason(c));
    const blocked = scenario.changes.filter(c => !!lockReason(c));

    const openTab = (next: Tab) => {
        setTab(next);
        track('navigation', 'mnt.window.tab', 'maintenance_window', record.id, next);
    };
    const refresh = async () => { insightLoad.reload(); await props.onChanged(); };
    const edit = (key: string, start: number | null) => setEdits(old => {
        const next = { ...old };
        if (start === null) delete next[key]; else next[key] = start;
        return next;
    });
    const reorder = (woCode: string, taskIds: string[]) => {
        setDraftSettings(old => { const base = old ?? settings; return { ...base, taskOrder: { ...base.taskOrder, [woCode]: taskIds } }; });
        track('planning', 'mnt.window.task_order', 'maintenance_window', record.id, woCode);
    };
    async function verify(a: InsightActivity, verified: boolean, note = '') {
        if (!verified && !note) { setError(''); setWithdrawFor(a); return; }
        setBusy(true); setError('');
        try {
            await mntApi({ action: 'task_closure_verify', code: a.woCode, taskId: a.taskId, verified, note });
            setWithdrawFor(null);
            setNotice(verified ? `Closure of ${a.woCode} · ${a.title} verified.` : `Closure verification of ${a.woCode} · ${a.title} withdrawn.`);
            insightLoad.reload();
        } catch (e) { setError(e instanceof Error ? e.message : 'The closure verification was refused.'); } finally { setBusy(false); }
    }
    const toggleCritical = (id: string) => setDraftSettings(old => {
        const base = old ?? settings, on = base.criticalPeople.includes(id);
        return { ...base, criticalPeople: on ? base.criticalPeople.filter(p => p !== id) : [...base.criticalPeople, id] };
    });
    async function saveSettings(next: GanttSettings, keepDialog = false) {
        if (!insight) return false;
        setBusy(true); setError('');
        try {
            await mntApi({ action: 'window_gantt_settings', kind, windowId: record.id, settings: next, settingsVersion: insight.settingsVersion });
            setDraftSettings(null); if (!keepDialog) setDialog(''); setNotice('Plan settings saved for everyone using this window.');
            insightLoad.reload();
            return true;
        } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save the plan settings.'); return false; } finally { setBusy(false); }
    }
    async function apply(reason: string) {
        // The task sequence is part of the plan: save it first so the applied starts and the saved sequence agree.
        if (settingsDirty && insight?.canConfigure && !(await saveSettings(settings, true))) return;
        const groups = new Map<string, Scheduled[]>();
        for (const c of applicable) groups.set(c.windowId, [...(groups.get(c.windowId) || []), c]);
        setBusy(true); setError('');
        const done: string[] = [], failed: string[] = [];
        for (const [windowId, list] of groups) {
            try {
                await mntApi({ action: 'window_reschedule', windowId, reason, moves: list.map(c => ({ woCode: c.woCode, taskId: c.taskId, start: new Date(c.start).toISOString() })) });
                done.push(windowId);
            } catch (e) { failed.push(windowId + ': ' + (e instanceof Error ? e.message : 'refused')); }
        }
        setBusy(false);
        if (done.length) setEdits(old => Object.fromEntries(Object.entries(old).filter(([k]) => !applicable.some(c => c.key === k && done.includes(c.windowId)))));
        if (failed.length) setError(failed.join(' · ')); else setDialog('');
        if (done.length) { setNotice(`Saved ${done.length} window${done.length === 1 ? '' : 's'}. The window save re-levelled the plan and recorded the audit trail.`); await refresh(); }
    }

    /** Earliest start each activity may take: now, and for PM work the first day of its occurrence interval. */
    const floorOf = (a: PlanActivity) => {
        const o = insight?.orders.find(x => x.code === a.woCode);
        return o?.source === 'preventive_maintenance' && o.scheduledStart && insight ? zonedEpoch(o.scheduledStart, 0, insight.timeZone) : -Infinity;
    };
    const latestEnd = (a: PlanActivity) => {
        const o = insight?.orders.find(x => x.code === a.woCode);
        return o?.source === 'preventive_maintenance' && o.scheduledEnd && insight ? zonedEpoch(addDays(o.scheduledEnd, 1), 0, insight.timeZone) : Infinity;
    };
    const optimize = (mode: OptimizeMode) => {
        const current: PlanActivity[] = (insight?.activities || []).map(a => { const s = scenario.scheduled.find(x => x.key === a.key); return s ? { ...a, start: s.start } : a; });
        const starts = scenario.scheduled.filter(s => !lockReason(s) || lockReason(s) === PAST).map(s => s.start);
        const earliest = Math.max(Date.now(), starts.length ? Math.min(...starts) : Date.now());
        const result = optimizePlan(current, settings, { earliest, mode, floor: floorOf, locked: a => { const r = lockReason(a); return !!r && r !== PAST; } });
        const next = { ...edits, ...result }, scheduled = scheduleActivities(insight?.activities || [], settings, next);
        const cp = criticalPath(scheduled, settings), overlaps = personOverlaps(scheduled);
        const outside = scheduled.filter(s => result[s.key] !== undefined && s.end > latestEnd(s)).length;
        return { edits: next, moved: Object.keys(result).length, finish: cp.finish, overlaps: new Set(overlaps.map(o => o.person)).size, critical: cp.critical.size, outside };
    };

    const tabs = [
        { key: 'pre' as const, label: 'Pre-maintenance checklist', Icon: ClipboardCheck },
        { key: 'orders' as const, label: 'Mapped orders', Icon: ListChecks, count: insight?.orders.length ?? (record.workOrderIds || []).length },
        { key: 'gantt' as const, label: 'Gantt chart', Icon: ChartGantt, count: insight ? scenario.overlapKeys.size || null : null, tone: 'danger' as const },
        { key: 'resources' as const, label: 'Resources loading', Icon: Users, count: insight?.people.length ?? null },
        { key: 'equipment' as const, label: 'Equipment loading', Icon: Wrench },
        { key: 'costs' as const, label: 'Costs', Icon: Wallet },
        { key: 'post' as const, label: 'Post-maintenance checklist', Icon: BadgeCheck },
    ];
    const planningTab = tab === 'gantt' || tab === 'resources' || tab === 'equipment';
    const subtitle = kind === 'execution'
        ? `${record.equipmentCode ? record.equipmentCode + ' · ' + record.equipmentName : record.lineName || ''} · ${new Date(record.start).toLocaleString()} → ${new Date(record.end).toLocaleString()}${record.durationHours ? ' · ' + record.durationHours + ' h' : ''} · ${record.timeZone || ''}`
        : `${record.equipmentNumber || ''} · ${record.equipmentName || ''} · ${record.weekStart} – ${record.weekEnd} · ${record.timeZone || ''}`;
    const statusText = kind === 'execution' ? (record.finalClosure?.at ? 'closed' : String(record.status || '').replaceAll('_', ' ')) : 'weekly PM planning';

    return (
        <>
            <Screen
                title={record.title || record.id}
                eyebrow={kind === 'execution' ? `${record.id} · Revision ${record.revision ?? 0} · ${statusText}` : `Weekly preventive maintenance window · ${record.id}`}
                subtitle={subtitle}
                onBack={props.onBack}
                bodyFlush
                actions={<>
                    <Button variant='secondary' aria-label='Refresh window' onClick={refresh}><RefreshCw size={16} /></Button>
                    {insight && <Button variant='secondary' aria-label='Plan settings' onClick={() => setDialog('settings')}><Settings2 size={16} /></Button>}
                    {kind === 'execution' && record.model === 'equipment_v2' && ['scheduled', 'draft'].includes(record.status) && props.onEditWindow && <Button testOverride={testModeOverride} variant='secondary' onClick={props.onEditWindow}>Change window</Button>}
                    {kind === 'execution' && props.onReport && <Button variant='secondary' aria-label='Print consolidated risk assessment' onClick={props.onReport}><Printer size={16} /></Button>}
                </>}
                toolbar={<div className='space-y-2'>
                    <PmSegments label='Maintenance window sections' value={tab} onChange={openTab} items={tabs} />
                    {planningTab && insight && <ScenarioBar insight={insight} scenario={scenario} applicable={applicable.length} blocked={blocked.length} settingsDirty={settingsDirty} canConfigure={insight.canConfigure} busy={busy}
                        onReset={() => { setEdits({}); setDraftSettings(null); }} onApply={() => { setError(''); setDialog('apply'); }} onSaveSettings={() => saveSettings(settings)}
                        onOptimize={() => { setError(''); setDialog('optimize'); }} onCritical={() => setDialog('critical')} />}
                </div>}
            >
                <div className='flex h-full min-h-0 flex-col'>
                    {(failure || notice || (error && !dialog)) && <div className='shrink-0 space-y-1 p-2'>{failure && <MntGateHint message={failure} />}{error && !dialog && <MntGateHint message={error} />}{notice && <Alert tone='success'>{notice}</Alert>}</div>}
                    <div className='min-h-0 flex-1'>
                        {insightLoad.error && tab !== 'pre' && tab !== 'post' ? <div className='p-3'><Alert tone='error'>{insightLoad.error}</Alert></div>
                            : !insight && tab !== 'pre' && tab !== 'post' ? <Spinner />
                                : tab === 'gantt' && insight && focusOrder ? <MntWindowOrder insight={insight} scenario={scenario} names={names} woCode={focusOrder} onBack={() => setFocusOrder('')}
                                    canReorder={insight.canConfigure} onReorder={reorder} onVerify={(a, v) => verify(a, v)} onBookBreakIn={a => { setError(''); setBreakInFor(a); }} lockReason={lockReason} />
                                : tab === 'gantt' && insight ? <MntWindowGantt insight={insight} scenario={scenario} names={names} day={day} onDay={setDay} onEdit={edit} lockReason={lockReason} onFocusOrder={code => { setFocusOrder(code); track('navigation', 'mnt.window.order', 'maintenance_window', record.id, code); }} />
                                    : tab === 'resources' && insight ? <MntWindowResources insight={insight} scenario={scenario} names={names} onToggleCritical={toggleCritical} canConfigure={insight.canConfigure} />
                                        : tab === 'equipment' && insight ? <MntWindowEquipment insight={insight} scenario={scenario} />
                                            : tab === 'orders' && insight ? <MappedOrders insight={insight} scenario={scenario} names={names} onOpen={code => { setFocusOrder(code); openTab('gantt'); }} />
                                                : tab === 'costs' && insight ? <WindowCosts codes={insight.orders.map(o => o.code)} />
                                                    : tab === 'pre' ? <PreChecklist {...props} insight={insight} scenario={scenario} onTab={openTab} />
                                                        : <PostChecklist {...props} insight={insight} />}
                    </div>
                </div>
            </Screen>
            {dialog === 'settings' && insight && <SettingsDialog insight={insight} settings={settings} names={names} detected={scenario.criticalPeople} busy={busy} error={error}
                onClose={() => { setDialog(''); setError(''); }} onPreview={next => { setDraftSettings(next); setDialog(''); }} onSave={saveSettings} />}
            {dialog === 'optimize' && insight && <OptimizeDialog insight={insight} scenario={scenario} optimize={optimize} onClose={() => setDialog('')}
                onUse={(next, mode) => { setEdits(next); setDialog(''); setNotice('Optimized plan loaded as a scenario. Review it, then Apply to save it through the governed window save.'); track('planning', 'mnt.window.optimize', 'maintenance_window', record.id, mode); }} />}
            {dialog === 'critical' && insight && <CriticalPathDialog insight={insight} scenario={scenario} names={names} onClose={() => setDialog('')} onOpen={code => { setDialog(''); setFocusOrder(code); openTab('gantt'); }} />}
            {breakInFor && insight && <BreakInDialog activity={breakInFor} me={insight.me || ''} names={names} onClose={() => setBreakInFor(null)}
                onBooked={code => { setBreakInFor(null); setNotice(`Break-in job booked as executed sub-order ${code}. Issue its spares and confirm usage on the sub-order.`); insightLoad.reload(); }} />}
            {withdrawFor && <WithdrawVerificationDialog activity={withdrawFor} busy={busy} error={error} onClose={() => { setWithdrawFor(null); setError(''); }} onConfirm={note => verify(withdrawFor, false, note)} />}
            {dialog === 'apply' && insight && <ApplyDialog insight={insight} applicable={applicable} blocked={blocked} lockReason={lockReason} busy={busy} error={error} testModeOverride={testModeOverride}
                onClose={() => { setDialog(''); setError(''); }} onApply={apply} />}
        </>
    );
}

function ScenarioBar({ insight, scenario, applicable, blocked, settingsDirty, canConfigure, busy, onReset, onApply, onSaveSettings, onOptimize, onCritical }: { insight: WindowInsight; scenario: Scenario; applicable: number; blocked: number; settingsDirty: boolean; canConfigure: boolean; busy: boolean; onReset: () => void; onApply: () => void; onSaveSettings: () => void; onOptimize: () => void; onCritical: () => void }) {
    const conflicts = new Set([...scenario.overlapKeys.values()].flat().map(c => c.person)).size;
    const changed = applicable + blocked, edited = Object.keys(scenario.edits).length;
    return (
        <div className='flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel px-2 py-1.5 text-xs'>
            <span className='flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-soft'>
                {scenario.scheduled.length > 0 && <span>Finish <b className='text-ink tabular-nums'>{clock(scenario.finish, insight.timeZone)}</b> {dayLabel(localParts(scenario.finish, insight.timeZone).day)}</span>}
                <span className={conflicts ? 'font-semibold text-red-600' : ''}>{conflicts} {conflicts === 1 ? 'person' : 'people'} double-booked</span>
                <span>{scenario.critical.size} critical</span>
                {changed > 0 && <span className='font-semibold text-amber-600'>{changed} change{changed === 1 ? '' : 's'}{edited ? '' : ' from the sequence rule'}</span>}
            </span>
            {scenario.scheduled.length > 0 && <Button variant='secondary' onClick={onCritical} aria-label='Critical path'><Route size={16} /><span className='hidden sm:inline'>Critical path</span></Button>}
            {scenario.scheduled.length > 1 && insight.canSchedule && <Button variant='secondary' onClick={onOptimize}><Wand2 size={16} />Optimize</Button>}
            {(changed > 0 || settingsDirty) && <Button variant='secondary' onClick={onReset} aria-label='Reset scenario'><RotateCcw size={16} /></Button>}
            {settingsDirty && canConfigure && <Button variant='secondary' busy={busy} onClick={onSaveSettings}><Save size={16} />Save settings</Button>}
            {applicable > 0 && <Button busy={busy} onClick={onApply}>Apply {applicable}</Button>}
        </div>
    );
}

function Check({ ok, warn, label, detail, action }: { ok: boolean; warn?: boolean; label: string; detail?: string; action?: ReactNode }) {
    const Icon = ok ? CircleCheck : warn ? TriangleAlert : OctagonAlert;
    return (
        <li className='flex items-start gap-2 border-t border-line py-2 first:border-t-0'>
            <Icon size={18} aria-hidden className={'mt-0.5 shrink-0 ' + (ok ? 'text-emerald-600' : warn ? 'text-amber-600' : 'text-red-600')} />
            <div className='min-w-0 flex-1'><p className='text-sm font-medium text-ink'>{label}<span className='sr-only'>{ok ? ' — done' : ' — open'}</span></p>{detail && <p className='text-xs text-soft'>{detail}</p>}</div>
            {action}
        </li>
    );
}

function planChecks(insight: WindowInsight | null, scenario: Scenario) {
    if (!insight) return null;
    const zone = insight.timeZone;
    const unstaffed = insight.activities.filter(a => !a.personnel.length).length;
    const overloaded = insight.people.flatMap(p => insight.days.filter(d => {
        const shift = p.days[d]?.shiftHours ?? scenario.settings.shiftHours;
        const other = p.other.reduce((n, o) => n + hoursInDay({ start: Date.parse(o.start), end: Date.parse(o.end) }, d, zone), 0);
        return personDayLoad(scenario.scheduled, p.id, d, zone).planned + other > shift + 1e-6;
    })).length;
    const equipmentClash = insight.equipment.other.some(o => scenario.scheduled.some(a => Date.parse(o.start) < a.end && a.start < Date.parse(o.end)));
    const notReady = insight.orders.filter(o => !['scheduled', 'released', 'in_progress', 'completed', 'closed'].includes(o.status));
    const unplaced = insight.activities.filter(a => a.start === null).length;
    return { unstaffed, overloaded, equipmentClash, notReady, unplaced, overlaps: scenario.overlapKeys.size };
}

function PreChecklist({ kind, record, windows, testModeOverride, insight, scenario, onSafety, onPaper, onReport, onOpenWindow, paper, onTab }: Props & { insight: WindowInsight | null; scenario: Scenario; onTab: (t: Tab) => void }) {
    const checks = planChecks(insight, scenario);
    const steps: MntData[] = kind === 'execution' ? record.safetySteps || [] : [];
    const verified = steps.filter(s => s.completedAt).length;
    const children: MntData[] = kind === 'weekly' ? (insight?.childWindows || []).map(c => windows.find(w => w.id === c.id) || c) : [];
    const pmOrders = (insight?.orders || []).filter(o => o.source === 'preventive_maintenance');
    const link = (t: Tab, label: string) => <button type='button' onClick={() => onTab(t)} className='min-h-11 shrink-0 rounded-lg px-2 text-xs font-medium text-brand'>{label}</button>;
    return (
        <div className='h-full space-y-3 overflow-y-auto overscroll-contain p-2'>
            {kind === 'execution' && <MaintenanceResponsibility record={record} />}
            {kind === 'execution' && record.model !== 'equipment_v2' && ['draft', 'awaiting_approval'].includes(record.status) && <Alert tone='info'>This older production-line window was never authorized. Create an equipment window for its work orders; this one is then replaced.</Alert>}
            <section className='rounded-2xl border border-line bg-panel p-3'>
                <h2 className='flex items-center gap-2 text-sm font-semibold text-ink'><ClipboardCheck size={18} aria-hidden />Ready to start</h2>
                {!checks ? <Spinner /> : (
                    <ul className='mt-1'>
                        <Check ok={!checks.notReady.length} label='Work orders ready and scheduled' detail={checks.notReady.length ? checks.notReady.map(o => `${o.code} is ${o.status.replaceAll('_', ' ')}`).join('; ') : `${insight!.orders.length} work orders`} action={link('orders', 'Orders')} />
                        <Check ok={!checks.unplaced} warn label='Every activity placed in time' detail={checks.unplaced ? `${checks.unplaced} not placed yet` : `${insight!.activities.length} activities`} action={link('gantt', 'Gantt')} />
                        <Check ok={!checks.unstaffed} label='People allocated to every activity' detail={checks.unstaffed ? `${checks.unstaffed} activities without people` : undefined} action={link('gantt', 'Gantt')} />
                        <Check ok={!checks.overlaps} label='Nobody is in two activities at once' detail={checks.overlaps ? `${checks.overlaps} overlapping activities` : undefined} action={link('gantt', 'Gantt')} />
                        <Check ok={!checks.overloaded} warn label='People within shift hours' detail={checks.overloaded ? `${checks.overloaded} person-days over 100%` : undefined} action={link('resources', 'Loading')} />
                        <Check ok={!checks.equipmentClash} label='Equipment free of other maintenance windows' action={link('equipment', 'Equipment')} />
                        {kind === 'execution' && <Check ok={steps.length === verified} warn={!steps.length} label='Isolation and permit prerequisites verified' detail={steps.length ? `${verified}/${steps.length} verified` : 'No prerequisites identified'} />}
                    </ul>
                )}
            </section>
            {kind === 'execution' && (
                <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                    <h2 className='flex items-center gap-2 text-sm font-semibold text-ink'><ShieldCheck size={18} aria-hidden />Safety prerequisites before work starts</h2>
                    {steps.map(s => (
                        <div key={s.id} className='space-y-2 rounded-xl border border-line bg-page p-3'>
                            <p className='whitespace-pre-wrap text-sm'>{s.instruction}</p>
                            <p className='text-xs text-soft'>{s.completedAt ? 'Verified ' + new Date(s.completedAt).toLocaleString() + (s.completedByName ? ' · ' + s.completedByName : '') : 'To verify'}</p>
                            {!s.completedAt && ['authorized', 'scheduled', 'in_progress'].includes(record.status) && <Button testOverride={testModeOverride} variant='secondary' onClick={() => onSafety(s.id)}>Record verification</Button>}
                        </div>
                    ))}
                    {!steps.length && <p className='text-sm text-soft'>No isolation or permit prerequisites were identified for this window.</p>}
                    {onReport && <Button variant='secondary' onClick={onReport}><Printer size={16} />Print consolidated risk assessment</Button>}
                </section>
            )}
            {kind === 'execution' && pmOrders.length > 0 && (
                <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                    <h2 className='text-sm font-semibold text-ink'>PM paper checklists</h2>
                    {pmOrders.map(o => (
                        <div key={o.code} className='flex items-center justify-between gap-2 border-t border-line pt-2 first:border-t-0'>
                            <div className='min-w-0'><p className='font-mono text-sm font-medium'>{o.code}</p><p className='break-words text-xs text-soft'>{o.title}</p></div>
                            <button type='button' aria-label={'Open PM checklist download ' + o.code} title='Download PDF / paper register' className='flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line text-brand' onClick={() => onPaper(o.code)}><Download size={20} /></button>
                        </div>
                    ))}
                    {paper}
                </section>
            )}
            {kind === 'weekly' && (
                <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                    <h2 className='flex items-center gap-2 text-sm font-semibold text-ink'><ShieldCheck size={18} aria-hidden />Execution windows of this week</h2>
                    <p className='text-xs text-soft'>Isolation, permits and sign-off are recorded on each execution window.</p>
                    {children.map(w => {
                        const st: MntData[] = w.safetySteps || [];
                        return (
                            <button key={w.id} type='button' onClick={() => onOpenWindow(w.id)} className='flex min-h-14 w-full items-center justify-between gap-2 rounded-xl border border-line bg-page p-3 text-left'>
                                <span className='min-w-0'><span className='block font-mono text-xs text-brandsoft'>{w.id}</span><span className='block truncate text-sm text-ink'>{w.title || new Date(w.start).toLocaleString()}</span></span>
                                <span className='shrink-0 text-right text-xs text-soft'>{String(w.status || '').replaceAll('_', ' ')}<span className='block'>{st.length ? `${st.filter(s => s.completedAt).length}/${st.length} safety verified` : 'No prerequisites'}</span></span>
                            </button>
                        );
                    })}
                    {!children.length && <p className='text-sm text-soft'>No execution window is booked yet for this week.</p>}
                </section>
            )}
        </div>
    );
}

type OrderRow = InsightOrder & { activities: number; hours: number; people: string; first: number | null; overlaps: number };

function MappedOrders({ insight, scenario, names, onOpen }: { insight: WindowInsight; scenario: Scenario; names: Record<string, string>; onOpen: (code: string) => void }) {
    const rows: OrderRow[] = insight.orders.map(o => {
        const acts = scenario.scheduled.filter(a => a.woCode === o.code);
        return {
            ...o, activities: acts.length, hours: acts.reduce((n, a) => n + a.hours, 0), first: acts.length ? Math.min(...acts.map(a => a.start)) : null,
            people: [...new Set(acts.flatMap(a => a.personnel))].map(p => names[p] || p).join(', '), overlaps: acts.filter(a => scenario.overlapKeys.has(a.key)).length,
        };
    });
    const columns: Array<Column<OrderRow>> = [
        { key: 'code', label: 'Work order', value: r => r.code, render: r => <span className='font-mono text-xs font-semibold text-brandsoft'>{r.code}</span> },
        { key: 'title', label: 'Title', value: r => r.title, render: r => <span className='block min-w-[12rem] text-sm'>{r.title}</span> },
        { key: 'source', label: 'Type', value: r => (r.source === 'preventive_maintenance' ? 'Preventive' : r.source.replaceAll('_', ' ') || 'Corrective') },
        { key: 'priority', label: 'Priority', value: r => r.priority },
        { key: 'status', label: 'Status', value: r => r.status.replaceAll('_', ' '), render: r => <PmStatusPill tone={r.status === 'completed' || r.status === 'closed' ? 'success' : r.status === 'in_progress' ? 'progress' : 'info'} label={r.status.replaceAll('_', ' ')} compact /> },
        { key: 'tasks', label: 'Tasks', type: 'number', value: r => r.tasks },
        { key: 'done', label: 'Done', type: 'number', value: r => r.done },
        { key: 'progress', label: 'Progress %', type: 'number', value: r => (r.tasks ? Math.round((100 * r.done) / r.tasks) : 0) },
        { key: 'reconciled', label: 'Reconciled', type: 'number', value: r => r.reconciled ?? 0 },
        { key: 'verified', label: 'Closure verified', type: 'number', value: r => r.verified ?? 0 },
        { key: 'breakIns', label: 'Break-in jobs', type: 'number', value: r => (r.breakIns || []).length, hidden: true },
        { key: 'activities', label: 'Activities planned', type: 'number', value: r => r.activities },
        { key: 'hours', label: 'Planned hours', type: 'number', value: r => Math.round(r.hours * 100) / 100 },
        { key: 'first', label: 'First start', type: 'date', value: r => (r.first ? new Date(r.first).toISOString() : ''), render: r => (r.first ? new Date(r.first).toLocaleString() : '—') },
        { key: 'people', label: 'People', value: r => r.people },
        { key: 'overlaps', label: 'Overlapping activities', type: 'number', value: r => r.overlaps },
        { key: 'scheduledStart', label: 'Interval start', type: 'date', value: r => r.scheduledStart, hidden: true },
        { key: 'scheduledEnd', label: 'Interval end', type: 'date', value: r => r.scheduledEnd, hidden: true },
        { key: 'windows', label: 'Execution windows', value: r => r.windowIds.join(', '), hidden: true },
    ];
    return (
        <div className='h-full p-2'>
            <RichTable id='mnt-window-orders' title='Mapped work orders' fileName={'window_orders_' + insight.id} columns={columns} rows={rows} rowKey={r => r.code} height='h-full'
                onRowClick={r => onOpen(r.code)} rowClassName={r => (r.overlaps ? 'bg-red-500/5' : '')} empty='No work orders are mapped to this window.' />
        </div>
    );
}

type CostItem = { code: string; title: string; currency: string; costCenter: string; totals: { currency: string; posted: number; periodPosted: number; committed: number; estimated: number | null; operationalLabour: number; forecastKnown: number }[]; pending: string[]; budget: { amount: number | null; currency: string; period: string } | null };
type CostRow = { key: string; code: string; title: string; costCenter: string; currency: string; estimated: number | null; committed: number; posted: number; labour: number; forecast: number; pending: string; budget: number | null };
const money = (v: number | null, c: string) => (v === null ? 'N/A' : c + ' ' + v.toLocaleString(undefined, { maximumFractionDigits: 2 }));

function WindowCosts({ codes }: { codes: string[] }) {
    const load = useLoad(() => (codes.length ? callBackend<{ items: CostItem[]; coverage: string }>('/api/org/mnt/costing', { codes }) : Promise.resolve({ items: [] as CostItem[], coverage: '' })), [codes.join(',')]);
    if (load.loading && !load.data) return <Spinner />;
    if (load.error) return <div className='p-3'><Alert tone='error'>{load.error}</Alert></div>;
    const rows: CostRow[] = (load.data?.items || []).flatMap(i => (i.totals.length ? i.totals : [{ currency: i.currency, posted: 0, periodPosted: 0, committed: 0, estimated: null, operationalLabour: 0, forecastKnown: 0 }]).map(t => ({
        key: i.code + '_' + t.currency, code: i.code, title: i.title, costCenter: i.costCenter, currency: t.currency, estimated: t.estimated, committed: t.committed, posted: t.posted, labour: t.operationalLabour, forecast: t.forecastKnown,
        pending: i.pending.join('; '), budget: i.budget && i.budget.currency === t.currency ? i.budget.amount : null,
    })));
    // Totals per currency: different currencies are never added together.
    const byCurrency = [...new Set(rows.map(r => r.currency))].map(c => {
        const list = rows.filter(r => r.currency === c), est = list.filter(r => r.estimated !== null);
        return { c, estimated: est.length ? est.reduce((n, r) => n + (r.estimated || 0), 0) : null, committed: list.reduce((n, r) => n + r.committed, 0), posted: list.reduce((n, r) => n + r.posted, 0), forecast: list.reduce((n, r) => n + r.forecast, 0) };
    });
    const columns: Array<Column<CostRow>> = [
        { key: 'code', label: 'Work order', value: r => r.code },
        { key: 'title', label: 'Title', value: r => r.title, hidden: true },
        { key: 'currency', label: 'Currency', value: r => r.currency },
        { key: 'estimated', label: 'Estimate', type: 'number', value: r => r.estimated },
        { key: 'committed', label: 'Committed', type: 'number', value: r => r.committed },
        { key: 'posted', label: 'Posted', type: 'number', value: r => r.posted },
        { key: 'labour', label: 'Operational labour', type: 'number', value: r => r.labour },
        { key: 'forecast', label: 'Forecast (known)', type: 'number', value: r => r.forecast },
        { key: 'budget', label: 'Budget', type: 'number', value: r => r.budget, hidden: true },
        { key: 'costCenter', label: 'Cost centre', value: r => r.costCenter, hidden: true },
        { key: 'pending', label: 'Pending valuation', value: r => r.pending },
    ];
    return (
        <div className='flex h-full min-h-0 flex-col'>
            <div className='shrink-0 space-y-2 border-b border-line p-2'>
                <h2 className='flex items-center gap-2 text-sm font-semibold text-ink'><Wallet size={16} aria-hidden />Window costs</h2>
                <div className='grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3'>
                    {byCurrency.map(t => (
                        <div key={t.c} className='rounded-xl border border-line bg-panel p-2 text-xs'>
                            <p className='font-semibold text-ink'>{t.c}</p>
                            <p className='text-soft'>Estimate <b className='tabular-nums text-ink'>{money(t.estimated, t.c)}</b></p>
                            <p className='text-soft'>Committed <b className='tabular-nums text-ink'>{money(t.committed, t.c)}</b> · Posted <b className='tabular-nums text-ink'>{money(t.posted, t.c)}</b></p>
                            <p className='text-soft'>Forecast <b className='tabular-nums text-ink'>{money(t.forecast, t.c)}</b></p>
                        </div>
                    ))}
                    {!byCurrency.length && <p className='text-sm text-soft'>No cost records for these work orders yet.</p>}
                </div>
                <p className='text-xs text-soft'>Read only. Cost approval follows each work order's chart of authority. {load.data?.coverage}</p>
            </div>
            <div className='min-h-0 flex-1 p-2'>
                <RichTable id='mnt-window-costs' title='Costs by work order' fileName='window_costs' columns={columns} rows={rows} rowKey={r => r.key} height='h-full' onRowClick={r => navigate('organization_admin/work_orders/' + r.code)} empty='No cost records.' />
            </div>
        </div>
    );
}

function PostChecklist({ kind, record, windows, testModeOverride, insight, onCloseWindow, onOpenWindow }: Props & { insight: WindowInsight | null }) {
    const acts = insight?.activities || [];
    const finishedActs = acts.filter(a => ['completed', 'partial', 'not_executed'].includes(a.status)), finished = finishedActs.length;
    const verifiedCount = finishedActs.filter(a => a.verifiedAt).length, mustVerify = !!insight?.settings.requireClosureVerification;
    const summary: MntData | undefined = kind === 'execution' ? record.closureSummary : undefined;
    const children: MntData[] = kind === 'weekly' ? (insight?.childWindows || []).map(c => windows.find(w => w.id === c.id) || c) : [];
    return (
        <div className='h-full space-y-3 overflow-y-auto overscroll-contain p-2'>
            <section className='rounded-2xl border border-line bg-panel p-3'>
                <h2 className='flex items-center gap-2 text-sm font-semibold text-ink'><BadgeCheck size={18} aria-hidden />Close-out</h2>
                <div className='my-2 h-2 overflow-hidden rounded-full bg-line'><div className='h-full bg-emerald-600' style={{ width: (acts.length ? (100 * finished) / acts.length : record.progress || 0) + '%' }} /></div>
                <ul>
                    <Check ok={!!acts.length && finished === acts.length} warn label='Every activity executed and reported' detail={`${finished}/${acts.length} activities`} />
                    <Check ok={!!finished && verifiedCount === finished} warn={!mustVerify} label={mustVerify ? 'Closure verified on every executed task (required)' : 'Closure verified on executed tasks'} detail={`${verifiedCount}/${finished} verified${mustVerify ? ' · window closure waits for all of them' : ''}`} />
                    {kind === 'execution' && summary?.eligible && <Check ok={!!summary.ready} warn label='Tasks completed and reconciled' detail={summary.ready ? 'Ready for safety sign-off' : 'Complete and reconcile the tasks of every work order first'} />}
                    {kind === 'execution' && summary?.eligible && <Check ok={(summary.safety || 0) >= (summary.total || 0) && (summary.total || 0) > 0} warn label='Safety sign-off and incident declaration' detail={`${summary.safety || 0}/${summary.total || 0} work orders`} />}
                    {kind === 'execution' && <Check ok={!!record.finalClosure?.at} warn label='Window closed' detail={record.finalClosure?.at ? `Closed by ${record.finalClosure.name} · ${new Date(record.finalClosure.at).toLocaleString()}` : 'Open'} />}
                </ul>
                {kind === 'execution' && summary?.eligible && !record.finalClosure?.at && (
                    <div className='mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-page p-3'>
                        <span className='text-sm'>Safety sign-off closes the work orders in this window. Report and clear individual incidents on their work orders.</span>
                        <Button testOverride={testModeOverride} variant='secondary' disabled={!summary.ready} onClick={onCloseWindow}><ShieldCheck size={16} />Record sign-off</Button>
                    </div>
                )}
                {kind === 'execution' && record.status === 'completed' && !summary?.eligible && <Alert tone='info'>This window contains split work orders or older records. Complete their individual sign-offs on the work orders.</Alert>}
            </section>
            {(insight?.orders || []).map(o => {
                const list = acts.filter(a => a.woCode === o.code);
                return (
                    <section key={o.code} className='rounded-2xl border border-line bg-panel p-3'>
                        <button type='button' onClick={() => navigate('organization_admin/work_orders/' + o.code)} className='flex min-h-11 w-full items-start justify-between gap-2 text-left'>
                            <span className='min-w-0'><span className='block font-mono text-xs text-brandsoft'>{o.code}</span><span className='block break-words text-sm font-medium text-ink'>{o.title}</span></span>
                            <PmStatusPill tone={o.done >= o.tasks && o.tasks ? 'success' : o.done ? 'progress' : 'neutral'} label={`${o.done}/${o.tasks} done${o.verified ? ` · ${o.verified} verified` : ''}`} compact />
                        </button>
                        <ul className='mt-1 space-y-1'>
                            {list.map(a => (
                                <li key={a.key} className='flex items-center justify-between gap-2 border-t border-line pt-1 text-xs'>
                                    <span className='min-w-0 break-words'>{a.seq + 1}. {a.title}</span>
                                    <span className={'shrink-0 ' + (a.status === 'completed' ? 'text-emerald-600' : a.status === 'in_progress' ? 'text-brand' : 'text-soft')}>{a.status.replaceAll('_', ' ')}{a.verifiedAt ? ' · verified' : ''}</span>
                                </li>
                            ))}
                        </ul>
                    </section>
                );
            })}
            {kind === 'weekly' && children.map(w => (
                <button key={w.id} type='button' onClick={() => onOpenWindow(w.id)} className='flex min-h-14 w-full items-center justify-between gap-2 rounded-xl border border-line bg-panel p-3 text-left'>
                    <span className='min-w-0'><span className='block font-mono text-xs text-brandsoft'>{w.id}</span><span className='block text-sm text-ink'>{w.finalClosure?.at ? 'Closed' : String(w.status || '').replaceAll('_', ' ')}</span></span>
                    <span className='text-xs text-brand'>Open window</span>
                </button>
            ))}
            {!insight && <Spinner />}
        </div>
    );
}

function SettingsDialog({ insight, settings, names, detected, busy, error, onClose, onPreview, onSave }: { insight: WindowInsight; settings: GanttSettings; names: Record<string, string>; detected: string[]; busy: boolean; error: string; onClose: () => void; onPreview: (s: GanttSettings) => void; onSave: (s: GanttSettings) => void }) {
    const [f, setF] = useState({ ...settings, lagMinutes: String(settings.lagMinutes), shiftHours: String(settings.shiftHours), equipmentHoursPerDay: String(settings.equipmentHoursPerDay), axisStartHour: String(settings.axisStartHour), axisEndHour: String(settings.axisEndHour) });
    const num = (v: string) => (v.trim() === '' ? NaN : Number(v));
    const errors: Record<string, string> = {};
    if (!Number.isInteger(num(f.lagMinutes)) || num(f.lagMinutes) < 0 || num(f.lagMinutes) > 240) errors.lag = 'Whole minutes from 0 to 240.';
    if (!(num(f.shiftHours) >= 1 && num(f.shiftHours) <= 24)) errors.shift = 'From 1 to 24 hours.';
    if (!(num(f.equipmentHoursPerDay) >= 1 && num(f.equipmentHoursPerDay) <= 24)) errors.equipment = 'From 1 to 24 hours.';
    if (!Number.isInteger(num(f.axisStartHour)) || num(f.axisStartHour) < 0 || num(f.axisStartHour) > 23) errors.axisStart = 'A whole hour from 0 to 23.';
    if (!Number.isInteger(num(f.axisEndHour)) || num(f.axisEndHour) <= num(f.axisStartHour) || num(f.axisEndHour) > 24) errors.axisEnd = 'After the start, up to 24.';
    const valid = !Object.keys(errors).length;
    const allowedTasks: Record<string, string[]> = {};
    for (const a of insight.activities) allowedTasks[a.woCode] = [...(allowedTasks[a.woCode] || []), a.taskId];
    const value = (): GanttSettings => normalizeGanttSettings({ ...f, lagMinutes: num(f.lagMinutes), shiftHours: num(f.shiftHours), equipmentHoursPerDay: num(f.equipmentHoursPerDay), axisStartHour: num(f.axisStartHour), axisEndHour: num(f.axisEndHour) }, insight.people.map(p => p.id), allowedTasks);
    const choice = <T extends string>(label: string, current: T, options: [T, string, string][], set: (v: T) => void) => (
        <fieldset className='space-y-1'>
            <legend className='text-sm font-semibold text-ink'>{label}</legend>
            {options.map(([v, title, hint]) => (
                <label key={v} className={'flex min-h-11 items-start gap-2 rounded-xl border p-2 text-sm ' + (current === v ? 'border-brand bg-brand/5' : 'border-line')}>
                    <input type='radio' className='mt-1 h-4 w-4' checked={current === v} onChange={() => set(v)} />
                    <span><span className='block font-medium'>{title}</span><span className='block text-xs text-soft'>{hint}</span></span>
                </label>
            ))}
        </fieldset>
    );
    return (
        <MntDialog title='Gantt plan settings' onClose={onClose}>
            <div className='max-h-[75dvh] space-y-3 overflow-y-auto overscroll-contain'>
                {choice('Activity sequence', f.sequence, [['order', 'Order sequence (finish-to-start)', 'Each activity of a work order starts after the previous one ends.'], ['free', 'Planned starts', 'Activities keep their own starts; only people overlaps are checked.']], v => setF({ ...f, sequence: v }))}
                {choice('Same person overlaps', f.personOverlap, [['flag', 'Flag in red', 'Show overlaps so the planner decides.'], ['serialize', 'Resolve automatically', 'Push the later activity until the person is free.']], v => setF({ ...f, personOverlap: v }))}
                <div className='grid grid-cols-2 gap-2'>
                    <Field label='Gap between activities (min)' type='number' min={0} max={240} step={5} value={f.lagMinutes} error={errors.lag} onChange={e => setF({ ...f, lagMinutes: e.target.value })} />
                    <MntSelect label='Start time snapping' value={String(f.snapMinutes)} onChange={e => setF({ ...f, snapMinutes: Number(e.target.value) })}>
                        {[15, 30, 60].map(m => <option key={m} value={String(m)}>{m} minutes</option>)}
                    </MntSelect>
                    <Field label='Default shift hours (no rule)' type='number' min={1} max={24} step={0.5} value={f.shiftHours} error={errors.shift} onChange={e => setF({ ...f, shiftHours: e.target.value })} />
                    <Field label='Equipment hours per day (no calendar)' type='number' min={1} max={24} step={0.5} value={f.equipmentHoursPerDay} error={errors.equipment} onChange={e => setF({ ...f, equipmentHoursPerDay: e.target.value })} />
                    <Field label='Timeline from (hour)' type='number' min={0} max={23} value={f.axisStartHour} error={errors.axisStart} onChange={e => setF({ ...f, axisStartHour: e.target.value })} />
                    <Field label='Timeline to (hour)' type='number' min={1} max={24} value={f.axisEndHour} error={errors.axisEnd} onChange={e => setF({ ...f, axisEndHour: e.target.value })} />
                </div>
                <label className='flex min-h-11 items-start gap-2 rounded-xl border border-line p-2 text-sm'>
                    <input type='checkbox' className='mt-1 h-4 w-4' checked={f.requireClosureVerification} onChange={e => setF({ ...f, requireClosureVerification: e.target.checked })} />
                    <span><span className='block font-medium'>Require closure verification before window sign-off</span><span className='block text-xs text-soft'>Every executed task must be ticked as verified by an authorized technical approver (not the person who did it).</span></span>
                </label>
                <fieldset className='space-y-1'>
                    <legend className='flex w-full items-center justify-between gap-2 text-sm font-semibold text-ink'>Critical people register
                        {detected.some(p => !f.criticalPeople.includes(p)) && <button type='button' onClick={() => setF({ ...f, criticalPeople: [...new Set([...f.criticalPeople, ...detected])] })} className='flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-medium text-brand'><Sparkles size={14} aria-hidden />Add {detected.filter(p => !f.criticalPeople.includes(p)).length} on the critical path</button>}
                    </legend>
                    <p className='text-xs text-soft'>Registered people are starred on the Gantt and listed first in Resources loading.</p>
                    {insight.people.map(p => (
                        <label key={p.id} className='flex min-h-11 items-center gap-2 rounded-xl border border-line px-2 text-sm'>
                            <input type='checkbox' className='h-4 w-4' checked={f.criticalPeople.includes(p.id)} onChange={e => setF({ ...f, criticalPeople: e.target.checked ? [...f.criticalPeople, p.id] : f.criticalPeople.filter(x => x !== p.id) })} />
                            <span className='min-w-0 flex-1 truncate'>{names[p.id] || p.name}</span>
                            {detected.includes(p.id) && <span className='text-xs text-amber-600'>on critical path</span>}
                        </label>
                    ))}
                    {!insight.people.length && <p className='text-xs text-soft'>No people are allocated yet.</p>}
                </fieldset>
                {error && <MntGateHint message={error} />}
                {!insight.canConfigure && <Alert tone='info'>You can try settings for your own view. Saving them for everyone needs maintenance planning or scheduling authority.</Alert>}
                <div className='flex flex-wrap gap-2'>
                    <Button variant='secondary' disabled={!valid} onClick={() => onPreview(value())}>Use in my view</Button>
                    {insight.canConfigure && <Button busy={busy} disabled={!valid} onClick={() => onSave(value())}><Save size={16} />Save for this window</Button>}
                </div>
            </div>
        </MntDialog>
    );
}

function ApplyDialog({ insight, applicable, blocked, lockReason, busy, error, testModeOverride, onClose, onApply }: { insight: WindowInsight; applicable: Scheduled[]; blocked: Scheduled[]; lockReason: (a: Scheduled) => string; busy: boolean; error: string; testModeOverride: boolean; onClose: () => void; onApply: (reason: string) => void }) {
    const [reason, setReason] = useState('');
    const zone = insight.timeZone, trimmed = reason.trim(), invalid = trimmed.length < 10 ? 'Explain the change in at least 10 characters.' : trimmed.length > 500 ? 'Keep the reason under 500 characters.' : '';
    const original = (key: string) => insight.activities.find(a => a.key === key)?.start ?? null;
    const windows = [...new Set(applicable.map(a => a.windowId))];
    return (
        <MntDialog title='Apply the planning scenario' onClose={onClose}>
            <div className='max-h-[75dvh] space-y-3 overflow-y-auto overscroll-contain'>
                <p className='text-sm text-soft'>{applicable.length} activit{applicable.length === 1 ? 'y' : 'ies'} in {windows.length} execution window{windows.length === 1 ? '' : 's'}. Each window is saved through the governed window save: people, PM verified intervals, equipment overlap, capacity and safety are re-checked and the change is audited. If a window is refused, nothing of that window changes.</p>
                <ul className='space-y-1'>
                    {applicable.map(a => {
                        const was = original(a.key);
                        return <li key={a.key} className='rounded-lg border border-line p-2 text-xs'><b className='font-mono'>{a.woCode}</b> · {a.title}<span className='block text-soft'>{was !== null ? `${dayLabel(localParts(was, zone).day)} ${clock(was, zone)}` : '—'} → <b className='text-ink'>{dayLabel(localParts(a.start, zone).day)} {clock(a.start, zone)}</b> · {fmtH(a.hours)} · {a.windowId}</span></li>;
                    })}
                </ul>
                {blocked.length > 0 && <Alert tone='warn'>{blocked.length} change{blocked.length === 1 ? '' : 's'} cannot be applied: {[...new Set(blocked.map(lockReason))].join(' ')}</Alert>}
                <TextArea label='Reason for rescheduling *' value={reason} rows={3} maxLength={500} error={reason ? invalid : undefined} hint={`${trimmed.length}/500`} onChange={e => setReason(e.target.value)} />
                {error && <MntGateHint message={error} />}
                <Button testOverride={testModeOverride} busy={busy} disabled={!!invalid || !applicable.length} onClick={() => onApply(trimmed)}>Apply to {windows.length} window{windows.length === 1 ? '' : 's'}</Button>
            </div>
        </MntDialog>
    );
}

function OptimizeDialog({ insight, scenario, optimize, onClose, onUse }: { insight: WindowInsight; scenario: Scenario; optimize: (mode: OptimizeMode) => { edits: Record<string, number>; moved: number; finish: number; overlaps: number; critical: number; outside: number }; onClose: () => void; onUse: (edits: Record<string, number>, mode: OptimizeMode) => void }) {
    const [mode, setMode] = useState<OptimizeMode>('compress');
    const result = useMemo(() => optimize(mode), [mode]); // eslint-disable-line react-hooks/exhaustive-deps
    const zone = insight.timeZone, conflicts = new Set([...scenario.overlapKeys.values()].flat().map(c => c.person)).size;
    const when = (ms: number) => `${dayLabel(localParts(ms, zone).day)} ${clock(ms, zone)}`;
    const gain = scenario.finish - result.finish;
    const metric = (label: string, before: string, after: string, better: boolean) => (
        <div className='rounded-xl border border-line bg-page p-2 text-xs'>
            <p className='text-soft'>{label}</p>
            <p className='tabular-nums'><span className='text-soft'>{before}</span> → <b className={better ? 'text-emerald-600' : 'text-ink'}>{after}</b></p>
        </div>
    );
    return (
        <MntDialog title='Optimize the plan' onClose={onClose}>
            <div className='max-h-[75dvh] space-y-3 overflow-y-auto overscroll-contain'>
                <fieldset className='space-y-1'>
                    <legend className='text-sm font-semibold text-ink'>Goal</legend>
                    {([['compress', 'Shortest finish', 'Critical path first: each work order runs in its sequence as early as its people are free.'], ['resolve', 'Resolve clashes only', 'Keeps activities at or after their current start and moves them just enough to remove double-bookings.']] as [OptimizeMode, string, string][]).map(([v, title, hint]) => (
                        <label key={v} className={'flex min-h-11 items-start gap-2 rounded-xl border p-2 text-sm ' + (mode === v ? 'border-brand bg-brand/5' : 'border-line')}>
                            <input type='radio' className='mt-1 h-4 w-4' checked={mode === v} onChange={() => setMode(v)} />
                            <span><span className='block font-medium'>{title}</span><span className='block text-xs text-soft'>{hint}</span></span>
                        </label>
                    ))}
                </fieldset>
                <div className='grid grid-cols-2 gap-2'>
                    {metric('Window finish', scenario.scheduled.length ? when(scenario.finish) : '—', result.finish ? when(result.finish) : '—', gain > 0)}
                    {metric('People double-booked', String(conflicts), String(result.overlaps), result.overlaps < conflicts)}
                    {metric('Critical activities', String(scenario.critical.size), String(result.critical), result.critical < scenario.critical.size)}
                    {metric('Activities moved', '0', String(result.moved), false)}
                </div>
                {gain > 0 && <Alert tone='success'>Finishes {fmtH(gain / 3600000)} earlier.</Alert>}
                {result.outside > 0 && <Alert tone='warn'>{result.outside} PM activit{result.outside === 1 ? 'y would' : 'ies would'} end after its occurrence interval; the window save will refuse those moves.</Alert>}
                <p className='text-xs text-soft'>Started, finished, fixed-time and closed-window activities stay put and keep their people busy. Nothing is saved until you Apply the scenario with a reason.</p>
                <div className='flex flex-wrap gap-2'>
                    <Button disabled={!result.moved} onClick={() => onUse(result.edits, mode)}><Wand2 size={16} />Use this plan</Button>
                    <Button variant='secondary' onClick={onClose}>Cancel</Button>
                </div>
            </div>
        </MntDialog>
    );
}

function CriticalPathDialog({ insight, scenario, names, onClose, onOpen }: { insight: WindowInsight; scenario: Scenario; names: Record<string, string>; onClose: () => void; onOpen: (code: string) => void }) {
    const zone = insight.timeZone, byKey = new Map(scenario.scheduled.map(s => [s.key, s]));
    const chain = scenario.chain.map(k => byKey.get(k)).filter((s): s is Scheduled => !!s);
    const others = scenario.scheduled.filter(s => scenario.critical.has(s.key) && !scenario.chain.includes(s.key)).sort((a, b) => a.start - b.start);
    const item = (s: Scheduled, i?: number) => (
        <li key={s.key}>
            <button type='button' onClick={() => onOpen(s.woCode)} className='flex min-h-14 w-full items-start gap-2 rounded-xl border border-amber-500/40 bg-panel p-2 text-left'>
                {i !== undefined && <span className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-xs font-semibold text-amber-700'>{i + 1}</span>}
                <span className='min-w-0 flex-1'>
                    <span className='block font-mono text-xs text-brandsoft'>{s.woCode} · task {s.seq + 1}</span>
                    <span className='block break-words text-sm text-ink'>{s.title}</span>
                    <span className='block text-xs text-soft'>{dayLabel(localParts(s.start, zone).day)} {clock(s.start, zone)} → {clock(s.end, zone)} · {fmtH(s.hours)} · {s.personnel.map(p => names[p] || p).join(', ') || 'No people'}</span>
                </span>
            </button>
        </li>
    );
    return (
        <MntDialog title='Critical path' onClose={onClose}>
            <div className='max-h-[75dvh] space-y-3 overflow-y-auto overscroll-contain'>
                <p className='text-sm text-soft'>Zero-float activities: any delay moves the window finish ({scenario.scheduled.length ? `${dayLabel(localParts(scenario.finish, zone).day)} ${clock(scenario.finish, zone)}` : '—'}). Precedence is the work order sequence plus each person's next activity. Tap an activity to open its work order.</p>
                {chain.length > 0 && <section className='space-y-1'><h3 className='text-sm font-semibold'>Critical chain</h3><ol className='space-y-1'>{chain.map((s, i) => item(s, i))}</ol></section>}
                {others.length > 0 && <section className='space-y-1'><h3 className='text-sm font-semibold'>Other zero-float activities</h3><ul className='space-y-1'>{others.map(s => item(s))}</ul></section>}
                {scenario.criticalPeople.length > 0 && <p className='text-xs text-soft'>People on the critical path: {scenario.criticalPeople.map(p => names[p] || p).join(', ')}</p>}
                {!chain.length && <p className='text-sm text-soft'>No activities are placed in time yet.</p>}
            </div>
        </MntDialog>
    );
}
