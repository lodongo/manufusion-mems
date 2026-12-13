/**
 * The maintenance path of a corrective (non-scheduled) work order, from the work request to financial settlement.
 * Pure: the server gathers the facts, this decides each stage's state and the next step, so every screen and test
 * reads the same path.
 */
export type StageState = 'done' | 'current' | 'blocked' | 'pending' | 'skipped' | 'warning';
export type StageKey = 'request' | 'conversion' | 'assessment' | 'cost' | 'planning' | 'scheduling' | 'spares' | 'execution' | 'reconciliation' | 'safety' | 'technical' | 'settlement';
export type PathStage = { key: StageKey; label: string; state: StageState; detail: string; at: string; by: string; ref: string };
export type NextStep = { stage: StageKey; label: string; owner: string; action: '' | 'assessment' | 'planning' | 'schedule' | 'siv' | 'execution' | 'closure' | 'finance' };

export type PathFacts = {
    status: string;
    request: { code: string; status: string; at: string; by: string } | null;
    created: { at: string; by: string };
    assessment: { tasks: number; review: string; at: string; by: string };
    cost: { status: string; current: boolean; requestId: string; at: string; by: string };
    planning: { allocated: number; tasks: number; riskReviewed: boolean; readinessAt: string; readinessBy: string };
    windows: Array<{ id: string; status: string; start: string; end: string }>;
    spares: { lines: number; vouchersOpen: number; vouchersIssued: number; reservedLeft: number; goodsIssues: number; journals: number; notPosted: number };
    execution: { tasks: number; started: number; finished: number; reconciled: number };
    safety: { signedAt: string; signedBy: string; incidentsOpen: number };
    technical: { required: boolean; pendingAt: string; at: string; by: string };
    settlement: { status: '' | 'posted' | 'not_posted' | 'nothing'; at: string; journalId: string; reason: string; amount: number; currency: string };
};

export const STAGE_LABELS: Record<StageKey, string> = {
    request: 'Work request', conversion: 'Work order', assessment: 'Assessment', cost: 'Cost approval (CoA)', planning: 'Planning & readiness',
    scheduling: 'Maintenance window', spares: 'Spares issue', execution: 'Execution', reconciliation: 'Feedback & reconciliation',
    safety: 'Safety sign-off', technical: 'Technical closure', settlement: 'Financial settlement',
};

const NEXT: Record<StageKey, Omit<NextStep, 'stage'>> = {
    request: { label: 'Approve and convert the work request', owner: 'Work request reviewer', action: '' },
    conversion: { label: 'Convert the request to a work order', owner: 'Work request reviewer', action: '' },
    assessment: { label: 'Assess the tasks, spares, services and risks', owner: 'Assessor / planner', action: 'assessment' },
    cost: { label: 'Approve the estimate under the Chart of Authority', owner: 'Cost approvers', action: 'planning' },
    planning: { label: 'Allocate people, reserve spares, review risk and confirm readiness', owner: 'Planner', action: 'planning' },
    scheduling: { label: 'Create or attach a maintenance window', owner: 'Scheduler', action: 'schedule' },
    spares: { label: 'Raise the stores issue voucher (confirm cost center, GL account and amount)', owner: 'Planner / stores', action: 'siv' },
    execution: { label: 'Start the tasks and tick each step with its time', owner: 'Technicians', action: 'execution' },
    reconciliation: { label: 'Record task feedback and reconcile spares', owner: 'Technicians / planner', action: 'execution' },
    safety: { label: 'Safety sign-off', owner: 'Safety officer', action: 'closure' },
    technical: { label: 'Independent technical closure approval', owner: 'Technical approver', action: 'closure' },
    settlement: { label: 'Finance: map the maintenance labour accounts and post the settlement', owner: 'Finance', action: 'finance' },
};

const LIVE_WINDOW = (s: string) => !['cancelled', 'superseded', 'rejected'].includes(s);
const AFTER_RELEASE = ['released', 'scheduled', 'in_progress', 'completed', 'verified', 'closed'];
const AFTER_SCHEDULE = ['scheduled', 'in_progress', 'completed', 'verified', 'closed'];

export function maintenancePath(f: PathFacts): { stages: PathStage[]; next: NextStep | null; progress: number } {
    const s: PathStage[] = [];
    const add = (key: StageKey, state: StageState, detail: string, at = '', by = '', ref = '') => s.push({ key, label: STAGE_LABELS[key], state, detail, at, by, ref });
    const closed = f.status === 'closed', cancelled = f.status === 'cancelled';

    add('request', f.request ? 'done' : 'skipped', f.request ? `${f.request.code} · ${f.request.status.replaceAll('_', ' ')}` : 'Raised directly as a work order', f.request?.at, f.request?.by, f.request?.code);
    add('conversion', 'done', 'Work order created', f.created.at, f.created.by);

    const assessed = f.assessment.review === 'approved' || (f.assessment.tasks > 0 && f.status !== 'planning');
    add('assessment', assessed ? 'done' : 'current', assessed ? `${f.assessment.tasks} task${f.assessment.tasks === 1 ? '' : 's'} assessed` : f.assessment.tasks ? (f.assessment.review === 'pending' ? 'Waiting for the assessment review' : `${f.assessment.tasks} task(s) drafted`) : 'No tasks assessed yet', f.assessment.at, f.assessment.by);

    const costDone = (f.cost.status === 'approved' && f.cost.current) || f.cost.status === 'not_required';
    add('cost', f.cost.status === 'not_required' ? 'skipped' : costDone ? 'done' : f.cost.status === 'pending' ? 'current' : f.cost.status === 'rejected' ? 'blocked' : 'pending',
        f.cost.status === 'not_required' ? 'Not required by policy' : costDone ? 'Approved' : f.cost.status === 'pending' ? 'Waiting for approval' : f.cost.status === 'rejected' ? 'Rejected: revise the estimate' : f.cost.status === 'approved' ? 'Approved estimate is out of date: resubmit' : 'Submit the estimate', f.cost.at, f.cost.by, f.cost.requestId);

    const ready = !!f.planning.readinessAt || AFTER_RELEASE.includes(f.status);
    add('planning', ready ? 'done' : 'pending', ready ? 'Readiness confirmed' : `${f.planning.allocated}/${f.planning.tasks} tasks allocated${f.planning.riskReviewed ? ' · risk reviewed' : ' · risk review open'}`, f.planning.readinessAt, f.planning.readinessBy);

    const windows = f.windows.filter((w) => LIVE_WINDOW(w.status));
    const scheduled = windows.length > 0 && AFTER_SCHEDULE.includes(f.status);
    add('scheduling', scheduled ? 'done' : ready ? 'current' : 'pending', scheduled ? windows.map((w) => w.id).join(', ') : ready ? 'Create or attach a maintenance window' : 'After readiness', windows[0]?.start || '', '', windows[0]?.id || '');

    const sp = f.spares;
    const sparesDone = sp.lines === 0 || (sp.reservedLeft === 0 && sp.vouchersOpen === 0 && sp.goodsIssues > 0);
    add('spares', sp.lines === 0 ? 'skipped' : sp.notPosted > 0 ? 'warning' : sparesDone ? 'done' : scheduled ? 'current' : 'pending',
        sp.lines === 0 ? 'No spares on this work' : `${sp.vouchersIssued} voucher(s) issued · ${sp.vouchersOpen} open · ${sp.goodsIssues} goods issue(s) · ${sp.journals} journal(s)${sp.notPosted ? ` · ${sp.notPosted} not posted` : ''}`);

    const ex = f.execution, executed = ex.tasks > 0 && ex.finished >= ex.tasks;
    add('execution', executed ? 'done' : ex.started > 0 ? 'current' : 'pending', `${ex.finished}/${ex.tasks} tasks finished${ex.started > ex.finished ? ` · ${ex.started - ex.finished} in progress` : ''}`);
    const reconciled = ex.tasks > 0 && ex.reconciled >= ex.tasks;
    add('reconciliation', reconciled ? 'done' : executed || ex.reconciled > 0 ? 'current' : 'pending', `${ex.reconciled}/${ex.tasks} tasks reconciled`);

    add('safety', f.safety.signedAt ? 'done' : f.safety.incidentsOpen ? 'blocked' : reconciled ? 'current' : 'pending', f.safety.signedAt ? 'Signed off' : f.safety.incidentsOpen ? `${f.safety.incidentsOpen} incident(s) to clear` : 'After reconciliation', f.safety.signedAt, f.safety.signedBy);
    add('technical', f.technical.at ? 'done' : !f.technical.required ? (closed ? 'skipped' : 'pending') : f.technical.pendingAt ? 'current' : 'pending',
        f.technical.at ? 'Approved' : !f.technical.required ? 'Not required: closes at safety sign-off' : f.technical.pendingAt ? 'Waiting for independent approval' : 'After safety sign-off', f.technical.at, f.technical.by);

    const st = f.settlement;
    add('settlement', st.status === 'posted' ? 'done' : st.status === 'nothing' ? 'done' : st.status === 'not_posted' ? 'warning' : 'pending',
        st.status === 'posted' ? `Labour ${st.currency} ${st.amount.toFixed(2)} · ${st.journalId}` : st.status === 'nothing' ? 'No internal labour to settle' : st.status === 'not_posted' ? st.reason : 'At closure', st.at, '', st.journalId);

    if (cancelled) for (const x of s) if (x.state !== 'done' && x.state !== 'skipped') { x.state = 'skipped'; x.detail = 'Work order cancelled'; }
    // Stages are in order: the earliest stage needing action is the next step; warnings come after open work.
    const now = s.find((x) => x.state === 'blocked' || x.state === 'current') || s.find((x) => x.state === 'warning') || s.find((x) => x.state === 'pending');
    const done = s.filter((x) => x.state === 'done' || x.state === 'skipped').length;
    return { stages: s, next: cancelled || !now ? null : { stage: now.key, ...NEXT[now.key] }, progress: Math.round((100 * done) / s.length) };
}
