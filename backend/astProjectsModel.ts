// ---------------------------------------------------------------------------
// Asset Acquisition & Projects (AST): project lifecycle rules (pure, no database).
//
// Stage-gate lifecycle (PMI / PRINCE2 / AACE), eight stages with fixed codes PST-01..PST-08:
//   bucket · technical_review · rfp · evaluation · execution_planning · execution · commissioning · handover
// Every option list (types, impacts, benefit types, stages, deliverables, review sections, feasibility, estimate
// classes, option types, RAID types, severity, cost categories, resource types, RAG, status dimensions) is MEMS
// Asset Management metadata, codified, maintained in MEMS admin. The code validates every value against it.
//
// Project management (modelled on Primavera P6 / MS Project / PPM practice):
//   - schedule: tasks with finish-to-start predecessors and lag, milestones, budgets and resource assignments;
//     critical path (CPM forward/backward pass, total float); named baselines and variance against the baseline.
//   - cost: budget by cost category, commitments and actuals (reversible, never deleted), earned value
//     (PV, EV, AC, SPI, CPI, EAC, ETC, VAC).
//   - resources: weekly load per resource against capacity; overload weeks flagged.
//   - transparency: RAID log (risks, assumptions, issues, decisions, actions, dependencies) and RAG status reports.
//   - benefits register: benefit points with measure, baseline and target, verified by an independent person.
// ---------------------------------------------------------------------------
import { analyseOption, type CaseOption } from './astPlanningModel';

export type Obj = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim();
const r2 = (n: number) => Math.round(n * 100) / 100;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Obj[] : []);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const fail = (m: string): never => { throw new Error(m); };

export const STAGE_KEYS = ['bucket', 'technical_review', 'rfp', 'evaluation', 'execution_planning', 'execution', 'commissioning', 'handover'] as const;
export type StageKey = (typeof STAGE_KEYS)[number];
export const stageCode = (k: string) => `PST-0${STAGE_KEYS.indexOf(k as StageKey) + 1}`;
export const stageKey = (code: string) => STAGE_KEYS[Number(code.slice(4)) - 1] as StageKey | undefined;
export const stageIndex = (k: string) => STAGE_KEYS.indexOf(k as StageKey);
export const nextStage = (k: string) => STAGE_KEYS[stageIndex(k) + 1] as StageKey | undefined;
/** The gate that commits money: finance review and chart-of-authority approval. */
export const FINANCIAL_GATE: StageKey = 'technical_review';
/** Number given when an idea passes its first gate and becomes a project. */
export const ideaNumber = (year: number, seq: number) => `IDEA_${year}_${String(seq).padStart(6, '0')}`;
export const projectNumber = (year: number, seq: number) => `PRJ_${year}_${String(seq).padStart(6, '0')}`;
export const PROJECT_ID = /^(IDEA_\d{4}_\d{6}|PRJ-\d{6})$/;

export interface Item { code: string; label: string; category: string; description: string; color: string; selectable: boolean }
export type ListKey = 'projectTypes' | 'projectImpacts' | 'projectBenefits' | 'projectStages' | 'projectDeliverables' | 'projectReviewSections' | 'projectFeasibility'
    | 'projectEstimateClasses' | 'projectOptionTypes' | 'projectRaidTypes' | 'projectSeverity' | 'projectCostCategories' | 'projectResourceTypes' | 'projectRag' | 'projectStatusDimensions';
export const LIST_KEYS: ListKey[] = ['projectTypes', 'projectImpacts', 'projectBenefits', 'projectStages', 'projectDeliverables', 'projectReviewSections', 'projectFeasibility',
    'projectEstimateClasses', 'projectOptionTypes', 'projectRaidTypes', 'projectSeverity', 'projectCostCategories', 'projectResourceTypes', 'projectRag', 'projectStatusDimensions'];
export type Lists = Record<ListKey, Item[]>;

/** Active, selectable entries only. */
export const usable = (list: Item[]) => list.filter((x) => x.selectable);
function pick(list: Item[], code: unknown, what: string): Item {
    const c = s(code);
    return usable(list).find((x) => x.code === c) ?? fail(`Choose ${what} from the list.`);
}
export const stageLabel = (lists: Lists, k: string) => lists.projectStages.find((x) => x.code === stageCode(k))?.label || k;
export const deliverablesOf = (lists: Lists, k: string) => usable(lists.projectDeliverables).filter((x) => x.category === stageCode(k));

// ----- Benefits register -----

export const BENEFIT_STATUS = { claimed: 'PBS-001', verified: 'PBS-002', notAchieved: 'PBS-003' } as const;
export interface Benefit { code: string; type: string; typeLabel: string; description: string; measure: string; baseline: number | null; target: number | null; unit: string; dueDate: string; status: string; actual: number | null; evidence: string; verifiedBy: string; verifiedByName: string; verifiedAt: string; addedBy: string; addedByName: string; addedAt: string }

const optNum = (v: unknown, what: string) => {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? r2(n) : fail(`${what} must be a number.`);
};

/** Cleans the benefit points; verified or assessed points are kept exactly as they were. */
export function cleanBenefits(raw: unknown, previous: Benefit[], lists: Lists, by: { uid: string; name: string; at: string }): Benefit[] {
    const list = arr(raw);
    if (!list.length) fail('Add at least one benefit point.');
    if (list.length > 20) fail('Up to 20 benefit points.');
    const prev = new Map(previous.map((b) => [b.code, b]));
    const codes = new Set<string>();
    let next = previous.reduce((m, b) => Math.max(m, Number(b.code.slice(4)) || 0), 0);
    const out = list.map((o, i) => {
        const old = prev.get(s(o.code));
        if (old && old.status !== BENEFIT_STATUS.claimed) { codes.add(old.code); return old; }
        const at = `Benefit ${i + 1}`;
        const type = pick(lists.projectBenefits, o.type, `the benefit type for ${at.toLowerCase()}`);
        const description = s(o.description), measure = s(o.measure), unit = s(o.unit), dueDate = s(o.dueDate);
        if (description.length < 10 || description.length > 400) fail(`${at}: describe it in 10 to 400 characters.`);
        if (measure.length > 120) fail(`${at}: the measure can be up to 120 characters.`);
        if (unit.length > 20) fail(`${at}: the unit can be up to 20 characters.`);
        if (dueDate && !DATE.test(dueDate)) fail(`${at}: choose a valid date for verification.`);
        const code = old?.code ?? `BEN-${String(++next).padStart(2, '0')}`;
        codes.add(code);
        return { code, type: type.code, typeLabel: type.label, description, measure, baseline: optNum(o.baseline, `${at} baseline`), target: optNum(o.target, `${at} target`), unit, dueDate,
            status: BENEFIT_STATUS.claimed, actual: null, evidence: '', verifiedBy: '', verifiedByName: '', verifiedAt: '',
            addedBy: old?.addedBy || by.uid, addedByName: old?.addedByName || by.name, addedAt: old?.addedAt || by.at };
    });
    for (const b of previous) if (b.status !== BENEFIT_STATUS.claimed && !codes.has(b.code)) fail(`${b.code} is ${b.status === BENEFIT_STATUS.verified ? 'verified' : 'assessed'} and cannot be removed.`);
    return out;
}

// ----- Stage 1: the idea -----

export interface Idea { name: string; nodeId: string; assetGroup: string; assetCategory: string; projectType: string; impact: string; description: string; estimate: number; desiredYear: number; replacesAsset: string; notes: string }
export function cleanIdea(raw: unknown, lists: Lists, thisYear: number): Idea & { projectTypeLabel: string; impactLabel: string } {
    const o = obj(raw);
    const name = s(o.name), description = s(o.description), notes = s(o.notes);
    if (name.length < 5 || name.length > 120) fail('Give the project a name of 5 to 120 characters.');
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(s(o.nodeId))) fail('Choose the cost center.');
    if (!s(o.assetCategory) && !s(o.assetGroup)) fail('Choose the asset type.');
    const type = pick(lists.projectTypes, o.projectType, 'the project type (capex classification)');
    const impact = pick(lists.projectImpacts, o.impact, 'the impact');
    if (description.length < 30 || description.length > 3000) fail('Describe the project in 30 to 3,000 characters.');
    if (notes.length > 1000) fail('Other information can be up to 1,000 characters.');
    const estimate = Number(o.estimate);
    if (!Number.isFinite(estimate) || estimate < 0 || estimate > 1e13) fail('Enter a rough cost estimate (0 or more).');
    const desiredYear = Number(o.desiredYear);
    if (!Number.isInteger(desiredYear) || desiredYear < thisYear || desiredYear > thisYear + 20) fail(`Choose the year you would like it done (${thisYear} or later).`);
    const replacesAsset = s(o.replacesAsset).toUpperCase();
    if (replacesAsset && !/^AST-\d{6}$/.test(replacesAsset)) fail('Choose a valid asset to replace (AST-000123).');
    const group = lists.projectTypes.find((x) => x.code === type.category);
    return { name, nodeId: s(o.nodeId), assetGroup: s(o.assetGroup), assetCategory: s(o.assetCategory), projectType: type.code, projectTypeLabel: group ? `${group.label} › ${type.label}` : type.label,
        impact: impact.code, impactLabel: impact.label, description, estimate: r2(estimate), desiredYear, replacesAsset, notes };
}

// ----- Stage 2: technical review -----

export interface Review { sections: Record<string, string>; feasibility: string; conditions: string; options: CaseOption[]; recommended: string; recommendationReason: string; estimateClass: string; contingencyPct: number; durationMonths: number }

export function cleanProjectOptions(raw: unknown, lists: Lists): CaseOption[] {
    const list = arr(raw);
    if (list.length < 2 || list.length > 6) fail('Compare 2 to 6 options, including continuing as is.');
    const base = usable(lists.projectOptionTypes).filter((x) => x.category === 'base').map((x) => x.code);
    const out = list.map((o, i) => {
        const at = `Option ${i + 1}`;
        const type = pick(lists.projectOptionTypes, o.type, `the type of ${at.toLowerCase()}`);
        const label = s(o.label) || type.label;
        if (label.length > 80) fail(`${at}: the name can be up to 80 characters.`);
        const money = (k: string, what: string) => { const n = Number(o[k]); return Number.isFinite(n) && n >= 0 && n <= 1e13 ? r2(n) : fail(`${at}: ${what} must be 0 or more.`); };
        const lifeYears = Number(o.lifeYears);
        if (!Number.isInteger(lifeYears) || lifeYears < 1 || lifeYears > 60) fail(`${at}: life must be 1 to 60 years.`);
        const riskAfter = Number(o.riskAfter);
        if (!Number.isInteger(riskAfter) || riskAfter < 1 || riskAfter > 25) fail(`${at}: risk after must be 1 to 25.`);
        const capex = money('capex', 'capital cost');
        if (base.includes(type.code) && capex > 0) fail(`${at}: continuing as is has no capital cost.`);
        return { code: `OPT-${i + 1}`, type: type.code, label, capex, annualOpex: money('annualOpex', 'annual running cost'), annualBenefit: money('annualBenefit', 'annual benefit'), lifeYears, residualValue: money('residualValue', 'residual value'), riskAfter, notes: s(o.notes).slice(0, 500) };
    });
    if (!out.some((x) => base.includes(x.type))) fail('Include "Continue as is" as the base option so the others can be compared with it.');
    return out;
}

export function cleanReview(raw: unknown, lists: Lists): Review {
    const o = obj(raw);
    const sec = obj(o.sections);
    const sections: Record<string, string> = {};
    for (const x of usable(lists.projectReviewSections)) {
        const t = s(sec[x.code]);
        if (t.length < 10 || t.length > 3000) fail(`${x.label}: write 10 to 3,000 characters (write "Not applicable" and why, if it does not apply).`);
        sections[x.code] = t;
    }
    const feas = pick(lists.projectFeasibility, o.feasibility, 'the feasibility conclusion');
    const conditions = s(o.conditions);
    if (feas.category === 'conditions' && conditions.length < 10) fail('State the conditions for feasibility.');
    const options = cleanProjectOptions(o.options, lists);
    const recommended = s(o.recommended);
    if (!options.some((x) => x.code === recommended)) fail('Choose the recommended option.');
    const recommendationReason = s(o.recommendationReason);
    if (recommendationReason.length < 30 || recommendationReason.length > 2000) fail('Explain the recommendation in 30 to 2,000 characters.');
    const ec = pick(lists.projectEstimateClasses, o.estimateClass, 'the estimate class');
    const contingencyPct = Number(o.contingencyPct);
    if (!Number.isFinite(contingencyPct) || contingencyPct < 0 || contingencyPct > 100) fail('Contingency must be 0 to 100 percent.');
    const durationMonths = Number(o.durationMonths);
    if (!Number.isInteger(durationMonths) || durationMonths < 1 || durationMonths > 120) fail('Estimated duration must be 1 to 120 months.');
    return { sections, feasibility: feas.code, conditions, options, recommended, recommendationReason, estimateClass: ec.code, contingencyPct: r2(contingencyPct), durationMonths };
}

export function reviewBudget(r: Review, ratePct: number) {
    const rec = r.options.find((x) => x.code === r.recommended);
    const capex = rec?.capex ?? 0;
    const contingency = r2((capex * (Number(r.contingencyPct) || 0)) / 100);
    return { capex, contingency, budget: r2(capex + contingency), analysis: r.options.map((x) => analyseOption(x, ratePct)) };
}

// ----- Schedule -----

export interface Assignment { type: string; name: string; hours: number }
export interface Task { id: string; name: string; stage: string; start: string; end: string; progress: number; owner: string; milestone: boolean; budget: number; category: string; predecessors: Array<{ id: string; lag: number }>; resources: Assignment[] }
export interface StagePlan { stage: string; start: string; end: string }
export interface Schedule { stages: StagePlan[]; tasks: Task[] }

export function cleanSchedule(raw: unknown, lists: Lists): Schedule {
    const o = obj(raw);
    const stages: StagePlan[] = [];
    for (const v of arr(o.stages)) {
        const stage = s(v.stage), start = s(v.start), end = s(v.end);
        if (!STAGE_KEYS.includes(stage as StageKey)) fail('Unknown stage in the plan.');
        if (!start && !end) continue;
        if (!DATE.test(start) || !DATE.test(end) || end < start) fail(`${stageLabel(lists, stage)}: give a start and an end date on or after it.`);
        stages.push({ stage, start, end });
    }
    stages.sort((a, b) => stageIndex(a.stage) - stageIndex(b.stage));
    for (let i = 1; i < stages.length; i++) if (stages[i].start < stages[i - 1].start) fail(`${stageLabel(lists, stages[i].stage)} cannot start before ${stageLabel(lists, stages[i - 1].stage)}.`);
    const raw2 = arr(o.tasks);
    if (raw2.length > 400) fail('A project can hold up to 400 tasks.');
    const ids = new Set<string>();
    const cats = usable(lists.projectCostCategories), rtypes = usable(lists.projectResourceTypes);
    const tasks: Task[] = raw2.map((v, i) => {
        const id = s(v.id);
        if (!/^T-\d{3}$/.test(id) || ids.has(id)) fail(`Task ${i + 1}: invalid or duplicate id.`);
        ids.add(id);
        const name = s(v.name), stage = s(v.stage), start = s(v.start), owner = s(v.owner).slice(0, 80);
        const milestone = v.milestone === true;
        const end = milestone ? start : s(v.end);
        if (name.length < 3 || name.length > 120) fail(`Task ${i + 1}: name of 3 to 120 characters.`);
        if (!STAGE_KEYS.includes(stage as StageKey)) fail(`${name}: choose its stage.`);
        if (!DATE.test(start) || !DATE.test(end) || end < start) fail(`${name}: give a start and an end date on or after it.`);
        const progress = Number(v.progress);
        if (!Number.isInteger(progress) || progress < 0 || progress > 100) fail(`${name}: progress must be 0 to 100.`);
        const budget = Number(v.budget ?? 0);
        if (!Number.isFinite(budget) || budget < 0) fail(`${name}: the budget must be 0 or more.`);
        const category = s(v.category);
        if (category && !cats.some((x) => x.code === category)) fail(`${name}: choose a cost category from the list.`);
        const predecessors = arr(v.predecessors).map((p) => {
            const lag = Number(p.lag ?? 0);
            if (!Number.isInteger(lag) || lag < -365 || lag > 365) fail(`${name}: lag must be a whole number of days (-365 to 365).`);
            return { id: s(p.id), lag };
        });
        const resources = arr(v.resources).slice(0, 20).map((r) => {
            const type = s(r.type), rn = s(r.name).slice(0, 80), hours = Number(r.hours);
            if (!rtypes.some((x) => x.code === type)) fail(`${name}: choose the resource type from the list.`);
            if (rn.length < 2) fail(`${name}: name each resource (person, crew or company).`);
            if (!Number.isFinite(hours) || hours <= 0 || hours > 100000) fail(`${name}: give the hours for ${rn}.`);
            return { type, name: rn, hours: r2(hours) };
        });
        return { id, name, stage, start, end, progress, owner, milestone, budget: r2(budget), category, predecessors, resources };
    });
    for (const t of tasks) for (const p of t.predecessors) if (p.id === t.id || !ids.has(p.id)) fail(`${t.name}: each predecessor must be another task in the list.`);
    topoOrder(tasks); // throws on a loop
    return { stages, tasks };
}

/** Tasks ordered so every predecessor comes first; a dependency loop is an error. */
export function topoOrder(tasks: Task[]): Task[] {
    const by = new Map(tasks.map((t) => [t.id, t]));
    const state = new Map<string, number>();
    const out: Task[] = [];
    const visit = (t: Task, path: string[]) => {
        const st = state.get(t.id);
        if (st === 2) return;
        if (st === 1) fail(`Dependency loop: ${[...path, t.id].join(' → ')}.`);
        state.set(t.id, 1);
        for (const p of t.predecessors) visit(by.get(p.id)!, [...path, t.id]);
        state.set(t.id, 2);
        out.push(t);
    };
    for (const t of tasks) visit(t, []);
    return out;
}

const DAY = 86_400_000;
const dnum = (d: string) => Math.round(Date.parse(d + 'T00:00:00Z') / DAY);
const dstr = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

export interface CpmRow { id: string; es: string; ef: string; ls: string; lf: string; float: number; critical: boolean; pushedDays: number }
/** Critical path method: early dates respect each task's planned start and its predecessors (finish-to-start + lag). */
export function cpm(tasks: Task[]): { rows: CpmRow[]; finish: string; criticalIds: string[] } {
    if (!tasks.length) return { rows: [], finish: '', criticalIds: [] };
    const order = topoOrder(tasks);
    const dur = new Map(tasks.map((t) => [t.id, t.milestone ? 0 : dnum(t.end) - dnum(t.start) + 1]));
    const es = new Map<string, number>(), ef = new Map<string, number>();
    for (const t of order) {
        let start = dnum(t.start);
        for (const p of t.predecessors) start = Math.max(start, ef.get(p.id)! + (dur.get(p.id)! === 0 ? 0 : 1) + p.lag);
        es.set(t.id, start);
        ef.set(t.id, start + Math.max(0, dur.get(t.id)! - 1));
    }
    const finish = Math.max(...[...ef.values()]);
    const succ = new Map<string, Array<{ id: string; lag: number }>>();
    for (const t of tasks) for (const p of t.predecessors) succ.set(p.id, [...(succ.get(p.id) ?? []), { id: t.id, lag: p.lag }]);
    const ls = new Map<string, number>(), lf = new Map<string, number>();
    for (const t of [...order].reverse()) {
        let late = finish;
        for (const sx of succ.get(t.id) ?? []) late = Math.min(late, ls.get(sx.id)! - (dur.get(t.id)! === 0 ? 0 : 1) - sx.lag);
        lf.set(t.id, late);
        ls.set(t.id, late - Math.max(0, dur.get(t.id)! - 1));
    }
    const rows = tasks.map((t) => {
        const float = ls.get(t.id)! - es.get(t.id)!;
        return { id: t.id, es: dstr(es.get(t.id)!), ef: dstr(ef.get(t.id)!), ls: dstr(ls.get(t.id)!), lf: dstr(lf.get(t.id)!), float, critical: float <= 0, pushedDays: es.get(t.id)! - dnum(t.start) };
    });
    return { rows, finish: dstr(finish), criticalIds: rows.filter((r) => r.critical).map((r) => r.id) };
}

// ----- Baselines -----

export interface Baseline { code: string; name: string; at: string; byName: string; tasks: Array<{ id: string; start: string; end: string; budget: number }>; budget: number; finish: string }
export function makeBaseline(name: string, tasks: Task[], budget: number, previous: Baseline[], by: { name: string; at: string }): Baseline {
    const n = s(name);
    if (n.length < 3 || n.length > 60) fail('Name the baseline in 3 to 60 characters.');
    if (!tasks.length) fail('Plan the tasks before setting a baseline.');
    if (previous.length >= 20) fail('A project keeps up to 20 baselines.');
    const c = cpm(tasks);
    return { code: `BL-${String(previous.length + 1).padStart(2, '0')}`, name: n, at: by.at, byName: by.name, tasks: tasks.map((t) => ({ id: t.id, start: t.start, end: t.end, budget: t.budget })), budget: r2(budget), finish: c.finish };
}
export function baselineVariance(tasks: Task[], b: Baseline | undefined) {
    if (!b) return [];
    const by = new Map(b.tasks.map((t) => [t.id, t]));
    return tasks.map((t) => { const x = by.get(t.id); return { id: t.id, inBaseline: !!x, startVar: x ? dnum(t.start) - dnum(x.start) : null, finishVar: x ? dnum(t.end) - dnum(x.end) : null, budgetVar: x ? r2(t.budget - x.budget) : null }; });
}

// ----- Cost: plan, commitments, actuals, earned value -----

export interface CostLine { category: string; amount: number; note: string }
export function cleanCostPlan(raw: unknown, lists: Lists): CostLine[] {
    const list = arr(raw);
    if (list.length > 40) fail('Up to 40 cost plan lines.');
    const seen = new Set<string>();
    return list.map((o) => {
        const cat = pick(lists.projectCostCategories, o.category, 'the cost category');
        if (seen.has(cat.code)) fail(`${cat.label} appears twice; give one line per category.`);
        seen.add(cat.code);
        const amount = Number(o.amount);
        if (!Number.isFinite(amount) || amount < 0 || amount > 1e13) fail(`${cat.label}: the amount must be 0 or more.`);
        return { category: cat.code, amount: r2(amount), note: s(o.note).slice(0, 200) };
    });
}

export interface CostEntry { code: string; kind: 'commitment' | 'actual'; category: string; amount: number; date: string; reference: string; description: string; byName: string; at: string; reverses: string; reversedBy: string }
export function cleanCostEntry(raw: unknown, lists: Lists, existing: CostEntry[]): Omit<CostEntry, 'code' | 'byName' | 'at' | 'reversedBy'> {
    const o = obj(raw);
    const kind = s(o.kind);
    if (kind !== 'commitment' && kind !== 'actual') fail('Choose commitment or actual.');
    const cat = pick(lists.projectCostCategories, o.category, 'the cost category');
    const amount = Number(o.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e13) fail('The amount must be more than 0.');
    const date = s(o.date), reference = s(o.reference), description = s(o.description);
    if (!DATE.test(date)) fail('Choose the date.');
    if (reference.length < 3 || reference.length > 60) fail('Give the document reference (PO, invoice, contract) in 3 to 60 characters.');
    if (description.length < 5 || description.length > 300) fail('Describe the entry in 5 to 300 characters.');
    if (existing.some((e) => e.reference.toLowerCase() === reference.toLowerCase() && e.kind === kind && !e.reversedBy && !e.reverses)) fail(`${reference} is already recorded as a ${kind}. Reverse it first if it was wrong.`);
    return { kind: kind as CostEntry['kind'], category: cat.code, amount: r2(amount), date, reference, description, reverses: '' };
}
const signed = (e: CostEntry) => (e.reverses ? -e.amount : e.amount);
export function costTotals(entries: CostEntry[]) {
    const t = { committed: 0, actual: 0, byCategory: {} as Record<string, { committed: number; actual: number }> };
    for (const e of entries) {
        const v = signed(e);
        const c = (t.byCategory[e.category] ??= { committed: 0, actual: 0 });
        if (e.kind === 'commitment') { t.committed += v; c.committed += v; } else { t.actual += v; c.actual += v; }
    }
    t.committed = r2(t.committed); t.actual = r2(t.actual);
    for (const k of Object.keys(t.byCategory)) t.byCategory[k] = { committed: r2(t.byCategory[k].committed), actual: r2(t.byCategory[k].actual) };
    return t;
}

/** Earned value at a date. Planned value spreads each baseline task budget evenly over its baseline dates. */
export function earnedValue(tasks: Task[], baseline: Baseline | undefined, actualCost: number, today: string) {
    const bTasks = baseline?.tasks ?? tasks.map((t) => ({ id: t.id, start: t.start, end: t.end, budget: t.budget }));
    const bac = r2(bTasks.reduce((a, t) => a + t.budget, 0));
    const now = dnum(today);
    let pv = 0;
    for (const t of bTasks) {
        const a = dnum(t.start), b = dnum(t.end);
        const share = now < a ? 0 : now >= b ? 1 : (now - a + 1) / (b - a + 1);
        pv += t.budget * share;
    }
    const budgetOf = new Map(bTasks.map((t) => [t.id, t.budget]));
    const ev = tasks.reduce((a, t) => a + (budgetOf.get(t.id) ?? t.budget) * (t.progress / 100), 0);
    const ac = actualCost;
    const spi = pv > 0 ? ev / pv : null, cpi = ac > 0 ? ev / ac : null;
    const eac = cpi && cpi > 0 ? ac + (bac - ev) / cpi : bac;
    const round = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
    return { bac, pv: r2(pv), ev: r2(ev), ac: r2(ac), sv: r2(ev - pv), cv: r2(ev - ac), spi: round(spi), cpi: round(cpi), eac: r2(eac), etc: r2(Math.max(0, eac - ac)), vac: r2(bac - eac), percentComplete: bac > 0 ? Math.round((ev / bac) * 1000) / 10 : 0, baselined: !!baseline };
}

// ----- Resources -----

/** Weekly hours per resource (hours spread evenly over each task's days); weeks over capacity are flagged. */
export function resourceLoad(tasks: Task[], capacityHoursPerWeek = 40) {
    const weekOf = (n: number) => { const d = new Date(n * DAY); const day = (d.getUTCDay() + 6) % 7; return dstr(n - day); };
    const load = new Map<string, { key: string; name: string; type: string; weeks: Map<string, number>; total: number }>();
    for (const t of tasks) {
        const a = dnum(t.start), b = Math.max(a, dnum(t.end));
        const days = b - a + 1;
        for (const r of t.resources) {
            const key = `${r.type}|${r.name.toLowerCase()}`;
            const row = load.get(key) ?? { key, name: r.name, type: r.type, weeks: new Map(), total: 0 };
            for (let d = a; d <= b; d++) { const w = weekOf(d); row.weeks.set(w, (row.weeks.get(w) ?? 0) + r.hours / days); }
            row.total += r.hours;
            load.set(key, row);
        }
    }
    return [...load.values()].map((r) => {
        const weeks = [...r.weeks.entries()].sort().map(([week, hours]) => ({ week, hours: r2(hours), over: hours > capacityHoursPerWeek + 0.01 }));
        return { name: r.name, type: r.type, total: r2(r.total), peak: weeks.reduce((m, w) => Math.max(m, w.hours), 0), overWeeks: weeks.filter((w) => w.over).length, weeks };
    }).sort((a, b) => b.overWeeks - a.overWeeks || b.total - a.total);
}

// ----- RAID log and status reports -----

export interface Raid { code: string; type: string; title: string; description: string; severity: string; owner: string; dueDate: string; mitigation: string; status: 'open' | 'closed'; closedNote: string; byName: string; at: string; updatedAt: string }
export function cleanRaid(raw: unknown, lists: Lists) {
    const o = obj(raw);
    const type = pick(lists.projectRaidTypes, o.type, 'the entry type');
    const severity = pick(lists.projectSeverity, o.severity, 'the severity');
    const title = s(o.title), description = s(o.description), owner = s(o.owner), dueDate = s(o.dueDate), mitigation = s(o.mitigation);
    if (title.length < 5 || title.length > 120) fail('Give the entry a title of 5 to 120 characters.');
    if (description.length < 10 || description.length > 1000) fail('Describe it in 10 to 1,000 characters.');
    if (owner.length < 2 || owner.length > 80) fail('Name the owner.');
    if (dueDate && !DATE.test(dueDate)) fail('Choose a valid due date.');
    if (mitigation.length > 1000) fail('The response can be up to 1,000 characters.');
    return { type: type.code, severity: severity.code, title, description, owner, dueDate, mitigation };
}

export interface StatusReport { code: string; date: string; overall: string; dimensions: Record<string, string>; summary: string; achievements: string; nextSteps: string; escalations: string; byName: string; at: string }
export function cleanStatusReport(raw: unknown, lists: Lists) {
    const o = obj(raw);
    const overall = pick(lists.projectRag, o.overall, 'the overall health');
    const dims = obj(o.dimensions);
    const dimensions: Record<string, string> = {};
    for (const d of usable(lists.projectStatusDimensions)) dimensions[d.code] = pick(lists.projectRag, dims[d.code], `the health of ${d.label.toLowerCase()}`).code;
    const summary = s(o.summary), achievements = s(o.achievements), nextSteps = s(o.nextSteps), escalations = s(o.escalations);
    if (summary.length < 20 || summary.length > 2000) fail('Write the summary in 20 to 2,000 characters.');
    for (const [v, w] of [[achievements, 'Achievements'], [nextSteps, 'Next steps'], [escalations, 'Escalations']] as const) if (v.length > 2000) fail(`${w} can be up to 2,000 characters.`);
    const red = lists.projectRag.find((x) => /red/i.test(x.label))?.code;
    if (red && (overall.code === red || Object.values(dimensions).includes(red)) && escalations.length < 10) fail('A red rating needs an escalation: say what help is needed.');
    return { overall: overall.code, dimensions, summary, achievements, nextSteps, escalations };
}

// ----- Budget view -----

export function budgetOf(p: Obj) {
    const b = obj(p.budget);
    const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const totals = costTotals(arr(p.costEntries) as unknown as CostEntry[]);
    const approved = n(b.approved);
    const plan = arr(p.costPlan).reduce((a, x) => a + n(x.amount), 0);
    return { rough: n(b.rough), technical: n(b.technical), approved, plan: r2(plan), committed: totals.committed, actual: totals.actual, remaining: r2(approved - totals.committed - totals.actual), consumedPct: approved > 0 ? Math.round(((totals.committed + totals.actual) / approved) * 1000) / 10 : 0, byCategory: totals.byCategory };
}

/** Top-level fields that a version restore brings back. Financial records, verified benefits, history and identity are never rolled back. */
export const RESTORABLE = ['name', 'nodeId', 'nodeCode', 'nodeName', 'nodePath', 'assetGroup', 'assetCategory', 'assetTypeLabel', 'projectType', 'projectTypeLabel', 'impact', 'impactLabel',
    'description', 'estimate', 'desiredYear', 'replacesAsset', 'notes', 'review', 'schedule', 'raid', 'costPlan'] as const;
