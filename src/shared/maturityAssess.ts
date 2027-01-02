// How a criterion is answered in Organization Maturity: the tap that chooses or plans a level, the proof it needs, and the
// figures that MEMS measures by itself with a target for each level. Shared by the server and the screens.

type Row = Record<string, any>;
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});

// ----- The tap -----

/** `score` is green and counts. `hope` is yellow: a level that is projected, without proof or on purpose, and counts nowhere. `plan` is a level with an action. */
export interface Choice { score: number | null; plan: number | null; hope?: number | null }
/** Taps on the same level go round: green, then yellow, then nothing. Level 1 claims nothing, so it has no yellow. Clearing takes the plan away as well. */
export const tap = (now: Choice, level: number): Choice => (now.hope === level || (now.score === level && level === 1) ? { score: null, hope: null, plan: null } : now.score === level ? { score: null, hope: level, plan: now.plan } : { score: level, hope: null, plan: now.plan !== null && now.plan > level ? now.plan : null });
export type Mood = 'met' | 'hoped' | 'planned' | 'none';
export const moodOf = (c: Choice, level: number): Mood => (c.score !== null && level <= c.score ? 'met' : c.hope && level <= c.hope ? 'hoped' : c.plan !== null && level <= c.plan ? 'planned' : 'none');

// ----- Figures measured by MEMS -----

export type MetricKey = 'action_on_time' | 'action_overdue' | 'task_on_time' | 'task_hours' | 'order_on_time' | 'order_overdue' | 'request_hours' | 'incident_open' | 'pm_on_time' | 'breakdown_share' | 'fault_repeat' | 'request_open' | 'action_days' | 'idea_answered' | 'idea_used' | 'people_active' | 'assessment_on_time' | 'score_low' | 'score_fall' | 'stock_accuracy' | 'production_on_time' | 'am_on_time' | 'found_early' | 'machine_ready' | 'asset_ranked' | 'asset_state' | 'asset_seen' | 'asset_plan' | 'project_on_time';
export interface Metric { key: MetricKey; name: string; what: string; unit: '%' | 'hours' | 'days' | ''; better: 'above' | 'below'; levels: [number, number, number, number]; module: string; link: string }
/** Each one is read from the records of the last 90 days, results and dates of assessments from the last 12 months. The levels are the usual targets for levels 2 to 5. */
export const METRICS: Metric[] = [
    { key: 'action_on_time', name: 'Improvement actions closed on time', what: 'Verified by their due date, out of all that were due.', unit: '%', better: 'above', levels: [60, 75, 85, 95], module: 'Organization Maturity', link: 'maturity/actions' },
    { key: 'action_overdue', name: 'Overdue improvement actions', what: 'Open and past their due date now.', unit: '', better: 'below', levels: [6, 3, 1, 0], module: 'Organization Maturity', link: 'maturity/actions' },
    { key: 'task_on_time', name: 'Tasks and approvals done in time', what: 'Done within the time allowed, by the people of the place.', unit: '%', better: 'above', levels: [60, 75, 85, 95], module: 'Workflow', link: 'quick/todo' },
    { key: 'task_hours', name: 'Average turnaround of tasks', what: 'Hours from request to done, by the people of the place.', unit: 'hours', better: 'below', levels: [72, 48, 24, 12], module: 'Workflow', link: 'quick/todo' },
    { key: 'order_on_time', name: 'Work orders closed on time', what: 'Closed by the planned end, out of all closed with a planned end.', unit: '%', better: 'above', levels: [50, 70, 85, 95], module: 'Maintenance', link: 'work_requests' },
    { key: 'order_overdue', name: 'Overdue work orders', what: 'Share of the open orders that are past the planned end.', unit: '%', better: 'below', levels: [40, 25, 10, 5], module: 'Maintenance', link: 'work_requests' },
    { key: 'request_hours', name: 'Response to work requests', what: 'Hours from a work request to its confirmation.', unit: 'hours', better: 'below', levels: [72, 48, 24, 8], module: 'Maintenance', link: 'work_requests' },
    { key: 'incident_open', name: 'Safety incidents not cleared', what: 'Recorded on work orders and still open.', unit: '', better: 'below', levels: [5, 3, 1, 0], module: 'Safety', link: 'work_requests' },
    { key: 'pm_on_time', name: 'Planned care done on time', what: 'Preventive, predictive, routine and statutory work orders closed by the planned end, out of all that were closed.', unit: '%', better: 'above', levels: [60, 75, 90, 97], module: 'Maintenance', link: 'mnt_preventive_maintenance' },
    { key: 'breakdown_share', name: 'Share of sudden work', what: 'Breakdown and emergency orders, out of all work orders made.', unit: '%', better: 'below', levels: [40, 25, 15, 5], module: 'Maintenance', link: 'mnt_breakdown' },
    { key: 'fault_repeat', name: 'Machines that broke down again', what: 'Machines with two or more breakdowns.', unit: '', better: 'below', levels: [5, 3, 1, 0], module: 'Maintenance', link: 'mnt_breakdown' },
    { key: 'request_open', name: 'Work requests without an answer', what: 'Older than seven days and not confirmed yet.', unit: '', better: 'below', levels: [8, 4, 1, 0], module: 'Maintenance', link: 'work_requests' },
    { key: 'action_days', name: 'Time to close an improvement action', what: 'Average days from the finding to the verified solution.', unit: 'days', better: 'below', levels: [60, 30, 21, 14], module: 'Organization Maturity', link: 'maturity/actions' },
    { key: 'idea_answered', name: 'Ideas answered within two weeks', what: 'Suggestions on criteria that got a yes or a no in time, out of all that should have one.', unit: '%', better: 'above', levels: [50, 75, 90, 100], module: 'Organization Maturity', link: 'maturity/my' },
    { key: 'idea_used', name: 'Ideas that became an action', what: 'Suggestions made an action, out of all that were decided.', unit: '%', better: 'above', levels: [10, 25, 40, 60], module: 'Organization Maturity', link: 'maturity/my' },
    { key: 'people_active', name: 'People who take part', what: 'People of the place with an answer, proof, idea or action in the last five weeks, out of all people there.', unit: '%', better: 'above', levels: [10, 30, 60, 80], module: 'Organization Maturity', link: 'maturity/people' },
    { key: 'assessment_on_time', name: 'Assessments handed in on time', what: 'Submitted by the program owner by the due date, out of all that were due in 12 months.', unit: '%', better: 'above', levels: [60, 75, 90, 100], module: 'Organization Maturity', link: 'maturity/calendar' },
    { key: 'score_low', name: 'Lowest result in 12 months', what: 'The lowest closed result of any program here.', unit: '%', better: 'above', levels: [40, 60, 75, 85], module: 'Organization Maturity', link: 'maturity/dashboard' },
    { key: 'score_fall', name: 'Largest fall between two results', what: 'Points of 100, between two closed assessments of the same program in 12 months.', unit: '', better: 'below', levels: [15, 8, 5, 2], module: 'Organization Maturity', link: 'maturity/dashboard' },
    { key: 'stock_accuracy', name: 'Stock counts without a difference', what: 'Counted places that matched the records, in the stores of the site.', unit: '%', better: 'above', levels: [85, 92, 97, 99], module: 'Inventory', link: 'warehouse_overview' },
    { key: 'production_on_time', name: 'Production orders finished on time', what: 'Closed by their planned end, out of all closed.', unit: '%', better: 'above', levels: [60, 75, 90, 97], module: 'Production', link: 'production_orders' },
    { key: 'am_on_time', name: 'Care by operators done on time', what: 'Autonomous work orders closed by the planned end, out of all that were closed.', unit: '%', better: 'above', levels: [65, 90, 95, 98], module: 'Maintenance', link: 'mnt_preventive_maintenance' },
    { key: 'found_early', name: 'Faults found before a stop', what: 'Corrective orders, out of all corrective, breakdown and emergency orders.', unit: '%', better: 'above', levels: [45, 60, 75, 90], module: 'Maintenance', link: 'mnt_dashboard' },
    { key: 'machine_ready', name: 'Machines ready in planned hours', what: 'Hours of running, out of the planned hours, in the approved reliability records.', unit: '%', better: 'above', levels: [75, 85, 92, 96], module: 'Maintenance', link: 'mnt_dashboard' },
    { key: 'asset_ranked', name: 'Assets with a valid class', what: 'Assets in service with an approved criticality class that is not past its review, out of all in service.', unit: '%', better: 'above', levels: [50, 80, 95, 100], module: 'Asset Management', link: 'asset_planning' },
    { key: 'asset_state', name: 'Assets with a graded condition', what: 'Assets in service with an approved condition assessment from the last 12 months, out of all in service.', unit: '%', better: 'above', levels: [30, 60, 80, 95], module: 'Asset Management', link: 'assets' },
    { key: 'asset_seen', name: 'Assets seen in a count', what: 'Assets in service whose label was scanned in a verification in the last 12 months, out of all in service.', unit: '%', better: 'above', levels: [50, 80, 95, 99], module: 'Asset Management', link: 'asset_verification' },
    { key: 'asset_plan', name: 'Class A assets with a life cycle plan', what: 'Assets of class A in service whose asset class has an approved life cycle plan, out of all of class A.', unit: '%', better: 'above', levels: [20, 50, 80, 100], module: 'Asset Management', link: 'asset_planning' },
    { key: 'project_on_time', name: 'Project steps done when due', what: 'Steps of projects that were due in the last 90 days and are complete now, out of all that were due.', unit: '%', better: 'above', levels: [50, 70, 85, 95], module: 'Projects', link: 'prj_projects' },
];
export const metricOf = (key: unknown): Metric | undefined => METRICS.find((m) => m.key === key);
export const metricText = (m: Metric, value: number | null) => (value === null ? 'No records yet' : `${Math.round(value * 10) / 10}${m.unit === '%' ? '%' : m.unit === 'hours' ? ' h' : m.unit === 'days' ? ' days' : ''}`);
/** Criteria that MEMS links by itself. A site coordinator can change the targets, choose another figure, or switch it off. */
export const AUTOMATIC: Record<string, MetricKey> = {
    'MAT-CRI-5S-05-005': 'action_on_time', 'MAT-CRI-5S-08-013': 'action_overdue', 'MAT-CRI-AM-05-001': 'request_hours', 'MAT-CRI-AC-09-001': 'order_on_time',
    'MAT-CRI-AC-14-203': 'fault_repeat', 'MAT-CRI-AC-16-222': 'found_early', 'MAT-CRI-AC-18-242': 'project_on_time', 'MAT-CRI-AC-19-251': 'request_hours', 'MAT-CRI-AC-24-292': 'am_on_time', 'MAT-CRI-AC-24-295': 'machine_ready', 'MAT-CRI-AC-02-301': 'asset_seen', 'MAT-CRI-AC-03-302': 'asset_ranked', 'MAT-CRI-AC-06-308': 'order_overdue', 'MAT-CRI-AC-08-310': 'stock_accuracy', 'MAT-CRI-AC-10-319': 'asset_state', 'MAT-CRI-AC-10-320': 'asset_plan',
    'MAT-CRI-AC-05-172': 'breakdown_share', 'MAT-CRI-AC-05-173': 'pm_on_time',
    'MAT-CRI-5S-02-172': 'stock_accuracy', 'MAT-CRI-5S-02-177': 'production_on_time', 'MAT-CRI-5S-03-061': 'request_open', 'MAT-CRI-5S-03-184': 'pm_on_time', 'MAT-CRI-5S-03-185': 'breakdown_share', 'MAT-CRI-5S-03-187': 'fault_repeat',
    'MAT-CRI-5S-05-140': 'score_fall', 'MAT-CRI-5S-05-206': 'assessment_on_time', 'MAT-CRI-5S-05-208': 'action_days', 'MAT-CRI-5S-05-211': 'score_low', 'MAT-CRI-5S-07-115': 'people_active', 'MAT-CRI-5S-07-232': 'idea_answered', 'MAT-CRI-5S-07-235': 'people_active', 'MAT-CRI-5S-07-236': 'idea_used',
    'MAT-CRI-AM-01-013': 'people_active', 'MAT-CRI-AM-05-103': 'found_early', 'MAT-CRI-AM-05-104': 'request_open', 'MAT-CRI-AM-05-109': 'fault_repeat', 'MAT-CRI-AM-07-148': 'am_on_time', 'MAT-CRI-AM-08-170': 'pm_on_time',
    'MAT-CRI-AM-08-173': 'stock_accuracy', 'MAT-CRI-AM-09-193': 'breakdown_share', 'MAT-CRI-AM-09-194': 'machine_ready', 'MAT-CRI-AM-09-201': 'idea_used',
    'MAT-CRI-LDR-06-001': 'task_on_time', 'MAT-CRI-CI-05-001': 'action_on_time', 'MAT-CRI-OHS-25-228': 'incident_open', 'MAT-CRI-STW-07-001': 'order_overdue', 'MAT-CRI-TEA-08-546': 'action_on_time', 'MAT-CRI-RSK-04-021': 'action_on_time', 'MAT-CRI-RSK-24-144': 'action_on_time',
};
/** Targets that differ from the usual ones, because the text of the criterion names its own numbers for levels 2 to 5. */
const TARGETS: Record<string, [number, number, number, number]> = {
    'MAT-CRI-RSK-04-021': [60, 75, 85, 95], 'MAT-CRI-RSK-24-144': [60, 80, 90, 97],
    'MAT-CRI-5S-02-172': [85, 97, 98, 99], 'MAT-CRI-5S-02-177': [75, 90, 95, 97], 'MAT-CRI-5S-03-184': [60, 90, 95, 97], 'MAT-CRI-5S-03-185': [30, 15, 10, 5], 'MAT-CRI-5S-05-140': [15, 5, 3, 2], 'MAT-CRI-5S-05-206': [60, 90, 95, 100], 'MAT-CRI-5S-05-208': [60, 21, 14, 10],
    'MAT-CRI-5S-05-211': [50, 75, 85, 90], 'MAT-CRI-5S-07-115': [25, 50, 70, 85], 'MAT-CRI-5S-07-232': [50, 90, 97, 100], 'MAT-CRI-5S-07-235': [30, 60, 80, 90], 'MAT-CRI-5S-07-236': [10, 40, 60, 75],
    'MAT-CRI-AC-24-292': [40, 65, 90, 95],
    'MAT-CRI-AM-01-013': [30, 60, 80, 90], 'MAT-CRI-AM-05-109': [4, 2, 1, 0], 'MAT-CRI-AM-08-170': [65, 90, 95, 98], 'MAT-CRI-AM-08-173': [90, 97, 98, 99], 'MAT-CRI-AM-09-193': [33, 15, 10, 5], 'MAT-CRI-AM-09-201': [10, 40, 60, 75],
};
export interface Binding { metric: MetricKey; better: 'above' | 'below'; levels: number[] }
export type BindingSource = 'section' | 'site' | 'standard';
export function readBinding(value: unknown): Binding | null {
    const v = obj(value), m = metricOf(v.metric), l = Array.isArray(v.levels) ? v.levels : []; if (!m || !['above', 'below'].includes(v.better) || l.length !== 4 || !l.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100_000)) return null;
    return l.every((n, i) => i === 0 || (v.better === 'above' ? n >= l[i - 1] : n <= l[i - 1])) ? { metric: m.key, better: v.better, levels: l.map(Number) } : null;
}
/** The figure and targets of a criterion: those of the cost center, else of the site, else the automatic link. `off` ends a link. */
export function bindingFor(site: unknown, section: unknown, criterion: string): (Binding & { source: BindingSource }) | null {
    for (const [holder, source] of [[section, 'section'], [site, 'site']] as const) { const own = obj(obj(holder).metrics)[criterion]; if (own === undefined || own === null) continue; if (obj(own).off === true) return null; const b = readBinding(own); if (b) return { ...b, source }; }
    const m = metricOf(AUTOMATIC[criterion]); return m ? { metric: m.key, better: m.better, levels: [...(TARGETS[criterion] ?? m.levels)], source: 'standard' } : null;
}
/** The highest level whose target, and every target below it, is reached. */
export function measuredLevel(b: Binding, value: number | null): number | null {
    if (value === null) return null; let level = 1; for (const [i, t] of b.levels.entries()) { if (b.better === 'above' ? value >= t : value <= t) level = i + 2; else break; } return level;
}

// ----- Proof -----

export const fileKey = (id: string) => `f:${id}`, linkKeyOf = (l: { type: string; id: string }) => `l:${l.type}:${l.id}`;
export interface Mark { verdict: 'valid' | 'remove'; comment: string; by?: string; at?: string }
export const evidenceKeys = (r: Row): string[] => [...(r.attachments ?? []).map((a: Row) => fileKey(a.id)), ...(r.links ?? []).map(linkKeyOf)];
/** A photo, a file, a MEMS record or a figure measured by MEMS. A comment alone is no proof, and neither is what the assessor marked for removal. */
export const provenBy = (r: Row, accepted = false) => evidenceKeys(r).some((k) => !accepted || obj(r.marks)[k]?.verdict !== 'remove') || !!r.metric?.confirmed;
/** A level above 1 without proof is only a projection. It is shown in yellow, counts in no score, and is not carried into the next assessment. */
export const PROJECTED = 'projected';
export const standing = (status: string, score: number | null | undefined, proven: boolean): string => (status === 'assessed' && (score ?? 0) > 1 && !proven ? PROJECTED : status);
/** An answer of an open assessment as it counts now: what has no proof, or lost it, becomes a projection. A level that the moderator set stays. */
export function settle<T extends Row>(r: T): T {
    if (r.copied) return r; const self = obj(r.self), own = standing(String(self.status ?? ''), self.score, provenBy(r)), mine = r.moderatedBy ? r.status : standing(String(r.status ?? ''), r.score, provenBy(r, true));
    return (r.self && own !== self.status) || (r.status && mine !== r.status) ? { ...r, ...(r.self ? { self: { ...self, status: own } } : {}), ...(r.status ? { status: mine } : {}) } : r;
}
/** Whether the level of a closed assessment may go into the next one. */
export const stands = (r: Row): boolean => r.status === 'na' || (r.status === 'assessed' && ((r.score ?? 0) <= 1 || !!r.moderatedBy || provenBy(r, true)));
const levelOf = (r: Row | undefined, own: boolean): { status: string; score: number | null } => { const a = own ? obj(r?.self) : obj(r); return { status: String(a.status ?? ''), score: typeof a.score === 'number' ? a.score : null }; };
export type Lack = 'level' | 'proof' | 'marks';
/** What a criterion still needs before the program owner (`own`) or the assessor can submit. Level 1 says that nothing is in place, so it needs no proof. */
export function lacks(r: Row | undefined, own: boolean): Lack[] {
    const a = levelOf(r, own), out: Lack[] = a.status === PROJECTED ? ['proof'] : []; if (!['assessed', 'na', PROJECTED].includes(a.status) || (own && r?.copied)) return ['level'];
    if (a.status === 'assessed' && (a.score ?? 0) > 1 && !provenBy(r!, !own)) out.push('proof');
    if (!own && evidenceKeys(r!).some((k) => !obj(r!.marks)[k]?.comment)) out.push('marks');
    return out;
}
/** What is missing when someone submits anyway. The next person sees it. */
export interface Lacking { level: number; proof: number; marks: number; waits: number; advice: number }
export const lackingIn = (l: Partial<Lacking> | null | undefined): number => (l ? (l.level ?? 0) + (l.proof ?? 0) + (l.marks ?? 0) + (l.waits ?? 0) + (l.advice ?? 0) : 0);
export function lackingText(l: Partial<Lacking> | null | undefined): string[] {
    const n = (k: keyof Lacking, one: string, many: string) => (l?.[k] ? [`${l[k]} ${l[k] === 1 ? one : many}`] : []); return [...n('level', 'criterion without a level', 'criteria without a level'), ...n('proof', 'projection without valid proof', 'projections without valid proof'), ...n('marks', 'proof not checked', 'proofs not checked'), ...n('waits', 'answer of the team not confirmed', 'answers of the team not confirmed'), ...n('advice', 'disapproval not decided', 'disapprovals not decided')];
}
export const MAX_SNAPSHOTS = 5, WEEK_OWNER_DAYS = 7, WEEK_OWNER_PAUSE = 14;

// ----- Performance colours: below target red, at target green, at target but lower than before yellow -----

export type Performance = 'below' | 'reached' | 'slipped' | 'none';
export function performanceOf(score: number | null, target: number | null, before: number | null): Performance {
    if (score === null) return 'none'; if (target !== null && score < target - 0.005) return 'below'; return before !== null && score < before - 0.005 ? 'slipped' : 'reached';
}

// ----- The running score, worked out on the phone so that it moves with every tap -----

/** Each theme counts equally, and each criterion equally in its theme: the same rule as on the server. */
export function runningScore(criteria: Array<{ code: string; themeCode: string }>, level: (code: string) => number | null): number | null {
    const themes = new Map<string, number[]>(); for (const c of criteria) { const v = level(c.code); if (v !== null) themes.set(c.themeCode, [...(themes.get(c.themeCode) ?? []), v]); }
    const means = [...themes.values()].map((l) => l.reduce((a, b) => a + b, 0) / l.length); return means.length ? Math.round((means.reduce((a, b) => a + b, 0) / means.length) * 100) / 100 : null;
}

// ----- Where a photo or file comes from: hints for the assessor, never a refusal -----

export interface ProofFlag { /** Other criteria that use the same picture. */ also: string[]; /** Taken before the last assessment, or more than 90 days ago. */ old: boolean; /** Already there at the last assessment. */ before: boolean; /** The day it was taken, when the phone says so. */ date: string }
/** Files from before this check carry no mark and get no hint. */
export function proofFlags(results: Row[], previous: Row[], lastClosed: string, today: string): Record<string, ProofFlag> {
    const out: Record<string, ProofFlag> = {}, all = results.flatMap((r) => (r.attachments ?? []).map((a: Row) => ({ code: String(r.criterionCode), a }))), was = new Set(previous.flatMap((r) => (r.attachments ?? []).map((a: Row) => String(a.id)))), limit = new Date(Date.parse(`${today}T00:00:00Z`) - 90 * 86_400_000).toISOString().slice(0, 10), from = lastClosed > limit ? lastClosed : limit;
    for (const { code, a } of all) { if (!a.hash) continue; const date = String(a.takenAt ?? '').slice(0, 10); out[a.id] = { also: [...new Set(all.filter((o) => o.code !== code && (o.a.id === a.id || o.a.hash === a.hash || (a.origin && o.a.origin === a.origin))).map((o) => o.code))], old: !!date && date < from, before: was.has(String(a.id)), date }; }
    return out;
}
