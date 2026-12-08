/**
 * Preventive maintenance workspace model: lifecycle stages, status vocabulary and role-based view access.
 * Pure and shared by the backend (capability endpoint) and the frontend (navigation). It never grants an
 * action: every mutation is still authorized by the backend route (pmRole / pmAuthorize / canAt).
 */
export type PmStageId = 'schedules' | 'staging' | 'calling' | 'scheduling' | 'execution' | 'closing';
export type PmViewId = 'overview' | PmStageId | 'my_tasks' | 'hierarchy' | 'personnel' | 'meters' | 'metrics' | 'governance' | 'documentation';
export type PmTone = 'neutral' | 'info' | 'progress' | 'success' | 'warn' | 'danger';

/** Capabilities are menu-level ("anywhere") rights. Record access is still scoped per equipment by the backend. */
export type PmCapabilities = {
    dashboard: boolean;
    scheduleEdit: boolean;
    lifecycleEdit: boolean;
    stage: boolean;
    call: boolean;
    withdraw: boolean;
    plan: boolean;
    safety: boolean;
    execute: boolean;
    close: boolean;
    approve: boolean;
    governance: boolean;
    rota: boolean;
    safetyModule: boolean;
    testMode: boolean;
};

export const NO_PM_CAPABILITIES: PmCapabilities = {
    dashboard: false, scheduleEdit: false, lifecycleEdit: false, stage: false, call: false, withdraw: false, plan: false,
    safety: false, execute: false, close: false, approve: false, governance: false, rota: false, safetyModule: false, testMode: false,
};

export type PmStatus = { code: string; label: string; tone: PmTone };
export type PmStage = { id: PmStageId; step: number; label: string; short: string; purpose: string; owner: string; statuses: readonly PmStatus[] };

export const PM_STAGES: readonly PmStage[] = [
    { id: 'schedules', step: 1, label: 'Schedules', short: 'Schedules', owner: 'Schedule maker · checker',
        purpose: 'Define what is maintained, how often, in which machine state and with which default activity. Activate through lifecycle control.',
        statuses: [{ code: 'draft', label: 'Draft', tone: 'warn' }, { code: 'active', label: 'Active', tone: 'success' }, { code: 'suspended', label: 'Suspended', tone: 'warn' }, { code: 'inactive', label: 'Inactive', tone: 'danger' }] },
    { id: 'staging', step: 2, label: 'Staging', short: 'Staging', owner: 'PM controller',
        purpose: 'Freeze matured occurrences of next week (or catch up the current week) into stored batches. Nothing is executable yet.',
        statuses: [{ code: 'forecast', label: 'Forecast', tone: 'neutral' }, { code: 'staged', label: 'Staged', tone: 'info' }, { code: 'blocked', label: 'Blocked', tone: 'warn' }, { code: 'withdrawn', label: 'Withdrawn', tone: 'neutral' }] },
    { id: 'calling', step: 3, label: 'Calling', short: 'Calling', owner: 'PM controller',
        purpose: 'Convert staged batches into PM work orders, consolidated by equipment and week. Retries never duplicate work.',
        statuses: [{ code: 'staged', label: 'Ready to call', tone: 'info' }, { code: 'called', label: 'Called', tone: 'success' }, { code: 'blocked', label: 'Blocked', tone: 'warn' }] },
    { id: 'scheduling', step: 4, label: 'Planning & scheduling', short: 'Planning', owner: 'Planner · safety reviewer',
        purpose: 'Plan each called schedule once: common resources, named people, safety reference, then Maintenance Windows for every occurrence.',
        statuses: [{ code: 'awaitingPlanning', label: 'Awaiting planning', tone: 'warn' }, { code: 'planned', label: 'In a window', tone: 'info' }, { code: 'overdue', label: 'Overdue', tone: 'danger' }] },
    { id: 'execution', step: 5, label: 'Execution', short: 'Execution', owner: 'Technician · supervisor',
        purpose: 'Issued work on mobile or controlled paper. Technicians verify machine state, isolation and permits on the task before starting.',
        statuses: [{ code: 'mobile', label: 'On mobile', tone: 'progress' }, { code: 'paperIssued', label: 'On paper', tone: 'progress' }, { code: 'overdue', label: 'Overdue', tone: 'danger' }] },
    { id: 'closing', step: 6, label: 'Closing & compliance', short: 'Closing', owner: 'Supervisor · closer',
        purpose: 'Reconcile returned feedback, actual time and resources, then close. Compliance keeps the original due dates.',
        statuses: [{ code: 'awaitingClosure', label: 'Returned, not closed', tone: 'warn' }, { code: 'completed', label: 'Completed', tone: 'success' }, { code: 'closed', label: 'Closed', tone: 'neutral' }] },
] as const;

export const PM_VIEW_IDS: readonly PmViewId[] = ['overview', 'schedules', 'staging', 'calling', 'scheduling', 'execution', 'closing', 'my_tasks', 'hierarchy', 'personnel', 'meters', 'metrics', 'governance', 'documentation'];

/** Legacy tab identifiers (bookmarked as #…/mnt_preventive_maintenance/<tab>) mapped to the new views. */
const LEGACY_VIEWS: Record<string, PmViewId> = {
    dashboard: 'overview', generation: 'staging', portfolio: 'scheduling', my_execution: 'my_tasks', compliance: 'closing', configuration: 'schedules',
};

export function pmViewFromRoute(segment: string | undefined): PmViewId | null {
    const v = (segment || '').trim();
    if (!v) return null;
    if ((PM_VIEW_IDS as readonly string[]).includes(v)) return v as PmViewId;
    return LEGACY_VIEWS[v] ?? null;
}

/** Field technicians: may execute but neither plan nor govern. They land on their own task list. */
export function pmIsTechnicianOnly(c: PmCapabilities): boolean {
    return c.execute && !c.plan && !c.governance && !c.approve && !c.scheduleEdit && !c.lifecycleEdit && !c.stage && !c.call;
}

/** People who supervise the whole pipeline see every stage read-only even where they cannot act. */
export function pmHasOversight(c: PmCapabilities): boolean {
    return c.governance || c.approve || c.plan;
}

export type PmAccess = { view: boolean; act: boolean; reason: string };

export function pmViewAccess(c: PmCapabilities, view: PmViewId): PmAccess {
    const o = pmHasOversight(c);
    const r = (view: boolean, act: boolean, reason: string): PmAccess => ({ view, act: view && act, reason: view ? (act ? '' : reason) : reason });
    switch (view) {
        case 'overview': return r(c.dashboard, false, 'The PM dashboard is restricted by PM governance (MNT.PM.dashboard).');
        case 'schedules': return r(true, c.scheduleEdit || c.lifecycleEdit, 'Read only. Creating, revising and activating schedules needs PM schedule or lifecycle authority.');
        case 'staging': return r(c.stage || c.withdraw || o, c.stage || c.withdraw, 'Staging and withdrawal are reserved for the PM controller (organization super administrator) and delegated withdrawal authority.');
        case 'calling': return r(c.call || o, c.call, 'Calling is reserved for the PM controller (organization super administrator).');
        case 'scheduling': return r(c.plan || c.safety || o, c.plan || c.safety, 'Planning needs maintenance planning authority (MNT.WO.plan) at the equipment.');
        case 'execution': return r(c.execute || c.plan || o, c.execute, 'Executing PM tasks needs execution authority (MNT.WO.execute) and a named assignment.');
        case 'closing': return r(c.close || c.execute || o, c.close, 'Closing needs work order closure authority (MNT.WO.close). Technicians record returns on the task.');
        case 'my_tasks': return r(c.execute || c.plan || o, c.execute, 'Only tasks assigned to you are listed.');
        case 'hierarchy': return r(c.lifecycleEdit || o, c.lifecycleEdit, 'Lifecycle restrictions need PM lifecycle authority.');
        case 'personnel': return r(c.plan || c.rota || o, c.plan || c.rota, 'Personnel planning needs maintenance planning authority.');
        case 'meters': case 'metrics': return r(true, c.plan, 'Recording readings needs maintenance planning authority at the equipment.');
        case 'governance': return r(c.governance || c.approve, c.governance || c.approve, 'PM governance is managed by the organization super administrator and independent PM approvers.');
        case 'documentation': return r(true, false, '');
        default: return { view: false, act: false, reason: 'Unknown view.' };
    }
}

export function pmLandingView(c: PmCapabilities): PmViewId {
    if (pmIsTechnicianOnly(c)) return 'my_tasks';
    return c.dashboard ? 'overview' : 'schedules';
}

/** Human-readable separation of duties shown to the signed-in user. Order is the lifecycle order. */
export function pmRoleBadges(c: PmCapabilities): string[] {
    const out: string[] = [];
    if (c.scheduleEdit || c.lifecycleEdit) out.push('Schedule maker');
    if (c.stage || c.call) out.push('PM controller');
    if (c.plan) out.push('Planner');
    if (c.safety) out.push('Safety reviewer');
    if (c.execute) out.push('Technician');
    if (c.close) out.push('Closer');
    if (c.approve) out.push('Independent approver');
    if (!out.length) out.push('Viewer');
    return out;
}

export type PmStageCounts = Partial<Record<PmStageId, { value: number | null; note: string; tone: PmTone }>>;

/** Rail figures from dashboard metrics and schedule status counts. Never invents a figure: missing data stays null. */
export function pmStageCounts(metrics: Record<string, number> | null | undefined, schedules: { active: number; draft: number } | null, maturesOn: string): PmStageCounts {
    const m = metrics || null;
    const n = (k: string) => (m && Number.isFinite(m[k]) ? m[k] : null);
    const tone = (v: number | null, warn: PmTone = 'warn'): PmTone => (v === null ? 'neutral' : v > 0 ? warn : 'success');
    const overdue = n('overdueCurrent');
    return {
        schedules: { value: schedules ? schedules.active : null, note: schedules ? (schedules.draft ? schedules.draft + ' draft' : 'active') : '', tone: schedules && schedules.draft ? 'warn' : 'success' },
        staging: { value: null, note: maturesOn ? 'next wk · ' + maturesOn : '', tone: 'neutral' },
        calling: { value: n('notCalled'), note: 'not called', tone: tone(n('notCalled')) },
        scheduling: { value: n('awaitingPlanning'), note: 'to plan', tone: tone(n('awaitingPlanning')) },
        execution: { value: n('issued'), note: overdue ? overdue + ' overdue' : 'issued', tone: overdue ? 'danger' : n('issued') ? 'progress' : 'neutral' },
        closing: { value: n('awaitingClosure'), note: 'to close', tone: tone(n('awaitingClosure')) },
    };
}

/** Pipeline funnel for the current week: each step is a subset of the previous one. */
export function pmFunnel(m: Record<string, number> | null | undefined): { key: string; label: string; value: number; share: number | null }[] {
    if (!m) return [];
    const steps: [string, string][] = [['called', 'Called'], ['planned', 'Planned in a window'], ['returned', 'Returned'], ['completed', 'Completed'], ['closed', 'Closed']];
    const base = Number(m.called) || 0;
    return steps.map(([key, label]) => {
        const value = Number(m[key]) || 0;
        return { key, label, value, share: base > 0 ? Math.round((1000 * value) / base) / 10 : null };
    });
}
