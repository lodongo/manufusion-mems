/**
 * A project from idea to approved budget: the path by size and risk, the scores, the business case and its arithmetic.
 * No database access: shared by the server and the screens.
 */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Obj[] : []);
const txt = (v: unknown, n = 4000) => String(v ?? '').replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
export const r2 = (n: number) => Math.round(n * 100) / 100;
const fail = (m: string): never => { throw new Error(m); };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const IDEA_ID = /^IDEA_\d{4}_\d{6}$/;
export type IdeaStatus = 'draft' | 'head_review' | 'committee' | 'parked' | 'case' | 'case_technical' | 'case_finance' | 'approval' | 'funding' | 'approved' | 'rejected' | 'cancelled';
export const IDEA_STATUS: Record<IdeaStatus, [string, 'brand' | 'warn' | 'danger' | 'muted']> = {
    draft: ['Draft', 'muted'], head_review: ['Department head', 'warn'], committee: ['Project committee', 'warn'], parked: ['Parked', 'muted'], case: ['Business case', 'warn'], case_technical: ['Technical review', 'warn'],
    case_finance: ['Finance review', 'warn'], approval: ['Approval', 'warn'], funding: ['Waits for budget', 'warn'], approved: ['Active project', 'brand'], rejected: ['Rejected', 'danger'], cancelled: ['Cancelled', 'muted'],
};
export const STEPS: Array<{ label: string; at: IdeaStatus[] }> = [
    { label: 'Idea', at: ['draft'] }, { label: 'Department head', at: ['head_review'] }, { label: 'Committee', at: ['committee', 'parked'] }, { label: 'Business case', at: ['case', 'case_technical', 'case_finance'] }, { label: 'Approval', at: ['approval'] }, { label: 'Budget', at: ['funding'] }, { label: 'Active project', at: ['approved'] },
];
export const RISKS = { safety: 'Safety of people', legal: 'Legal or regulatory duty', environment: 'Environment', product: 'Product quality or food safety', supply: 'Continuity of operations' } as const;
/** These always take the full path, whatever the value. */
export const FULL_RISKS = ['safety', 'legal'];
export type Size = 'small' | 'medium' | 'large';
export const SIZE_LABEL: Record<Size, string> = { small: 'Small', medium: 'Medium', large: 'Large' };
export const SIZE_NOTE: Record<Size, string> = { small: 'One-page case, finance review, approval', medium: 'Options compared, finance review, approval', large: 'Options, technical assessment and review, finance review, approval' };

export interface Criterion { code: string; label: string; weight: number }
export type Treatment = 'share' | 'expense';
export interface ScopeItem { code: string; group: string; label: string; treatment: Treatment; active: boolean }
export interface IdeaRules { smallMax: number; largeFrom: number; studyCap: number; quorum: number; passMark: number; criteria: Criterion[]; scope: ScopeItem[] }
export const GROUPS = ['Design and engineering', 'Supply and logistics', 'Site and installation', 'Start-up and handover'] as const;
const S = (code: string, g: number, label: string, treatment: Treatment = 'share'): ScopeItem => ({ code, group: GROUPS[g], label, treatment, active: true });
export const DEFAULT_RULES: IdeaRules = {
    smallMax: 1_000_000, largeFrom: 20_000_000, studyCap: 500_000, quorum: 2, passMark: 60,
    criteria: [{ code: 'FIT', label: 'Fits the strategy', weight: 25 }, { code: 'NEED', label: 'Need and urgency', weight: 20 }, { code: 'VALUE', label: 'Value for money', weight: 25 }, { code: 'RISK', label: 'Safety, legal and environment', weight: 15 }, { code: 'DO', label: 'Can be done with our people and time', weight: 15 }],
    scope: [
        S('DE1', 0, 'Surveys and studies'), S('DE2', 0, 'Design and drawings'), S('DE3', 0, 'Permits and licences'), S('DE4', 0, 'Project supervision'),
        S('SL1', 1, 'Equipment'), S('SL2', 1, 'Project materials'), S('SL3', 1, 'Spare parts', 'expense'), S('SL4', 1, 'Shipping and freight'), S('SL5', 1, 'Transport insurance'), S('SL6', 1, 'Customs and clearing'), S('SL7', 1, 'Local transport and unloading'),
        S('SI1', 2, 'Civil works and foundations'), S('SI2', 2, 'Utility connections'), S('SI3', 2, 'Installation'), S('SI4', 2, 'Automation and controls'), S('SI5', 2, 'IT and software'), S('SI6', 2, 'Safety and environment measures'), S('SI7', 2, 'Removal of old equipment', 'expense'),
        S('SH1', 3, 'Testing and commissioning'), S('SH2', 3, 'Performance test'), S('SH3', 3, 'Training', 'expense'), S('SH4', 3, 'Manuals and as-built drawings'), S('SH5', 3, 'Warranty and support', 'expense'),
    ],
};
/** The one scope element that is the asset itself: its cost belongs to the asset directly. */
export const EQUIPMENT = 'SL1';

const amount = (v: unknown, what: string, min = 0) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= 1e13 ? r2(n) : fail(`${what}: enter an amount of ${min} or more.`); };
export function readRules(raw: unknown): IdeaRules {
    const o = obj(raw), smallMax = amount(o.smallMax, 'Small projects up to'), largeFrom = amount(o.largeFrom, 'Large projects from'), studyCap = amount(o.studyCap, 'Study budget'), quorum = Number(o.quorum), passMark = Number(o.passMark);
    if (largeFrom <= smallMax) fail('Large projects must start above the limit of small ones.');
    if (!Number.isInteger(quorum) || quorum < 2 || quorum > 9) fail('Committee scores needed: 2 to 9.');
    if (!Number.isInteger(passMark) || passMark < 1 || passMark > 100) fail('Pass mark: 1 to 100.');
    const seen = new Set<string>(), criteria = arr(o.criteria).map((c, i) => {
        const label = txt(c.label, 80), weight = Number(c.weight), code = txt(c.code, 12).toUpperCase().replace(/[^A-Z0-9]/g, '') || `C${i + 1}`;
        if (label.length < 3) fail(`Criterion ${i + 1}: enter a name.`);
        if (!Number.isInteger(weight) || weight < 1) fail(`${label}: the weight is a whole number from 1.`);
        if (seen.has(code)) fail(`${label}: its code is used twice.`);
        seen.add(code);
        return { code, label, weight };
    });
    if (criteria.length < 2 || criteria.length > 12) fail('Use 2 to 12 criteria.');
    const sum = criteria.reduce((a, c) => a + c.weight, 0);
    if (sum !== 100) fail(`The weights add up to ${sum}. They must add up to 100.`);
    const codes = new Set<string>(), scope = arr(o.scope).map((x, i): ScopeItem => {
        const label = txt(x.label, 80), group = txt(x.group, 60), code = txt(x.code, 8).toUpperCase().replace(/[^A-Z0-9]/g, '') || `X${i + 1}`;
        if (label.length < 3) fail(`Scope item ${i + 1}: enter a name.`);
        if (!(GROUPS as readonly string[]).includes(group)) fail(`${label}: choose its group.`);
        if (codes.has(code)) fail(`${label}: its code is used twice.`);
        codes.add(code);
        return { code, group, label, treatment: x.treatment === 'expense' ? 'expense' : 'share', active: x.active !== false };
    });
    if (scope.length < 4 || scope.length > 60) fail('Keep 4 to 60 scope items.');
    if (!scope.some((x) => x.code === EQUIPMENT && x.active)) fail('Equipment stays in the scope list.');
    return { smallMax, largeFrom, studyCap, quorum, passMark, criteria, scope };
}

/** Value and risk decide the path. Safety and legal risk always take the full one. */
export const sizeOf = (value: number, risks: string[], r: Pick<IdeaRules, 'smallMax' | 'largeFrom'>): Size => (risks.some((x) => FULL_RISKS.includes(x)) || value >= r.largeFrom ? 'large' : value > r.smallMax ? 'medium' : 'small');

// ----- The idea -----

export interface Idea { title: string; nodeId: string; problem: string; proposal: string; benefit: string; estimate: number; year: number; risks: string[]; assets: boolean; kind: string }
export const ideaGaps = (raw: unknown, thisYear: number): string[] => {
    const o = obj(raw), out: string[] = [];
    if (txt(o.title).length < 5) out.push('Give the idea a name of at least 5 characters.');
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(txt(o.nodeId))) out.push('Choose the cost center.');
    if (txt(o.problem).length < 20) out.push('Say what the problem or need is, in at least 20 characters.');
    if (txt(o.proposal).length < 20) out.push('Say what you propose, in at least 20 characters.');
    if (txt(o.benefit).length < 10) out.push('Say what it brings, in at least 10 characters.');
    if (!(Number(o.estimate) >= 0) || String(o.estimate ?? '').trim() === '' || Number(o.estimate) > 1e13) out.push('Enter a rough cost.');
    const y = Number(o.year);
    if (!Number.isInteger(y) || y < thisYear || y > thisYear + 20) out.push('Choose the year.');
    return out;
};
export function cleanIdea(raw: unknown, thisYear: number): Idea {
    const gap = ideaGaps(raw, thisYear)[0], o = obj(raw);
    if (gap) fail(gap);
    return { title: txt(o.title, 120), nodeId: txt(o.nodeId, 120), problem: txt(o.problem, 2000), proposal: txt(o.proposal, 3000), benefit: txt(o.benefit, 2000), estimate: r2(Number(o.estimate)), year: Number(o.year), risks: (Array.isArray(o.risks) ? o.risks.map(String) : []).filter((x) => x in RISKS), assets: o.assets === true, kind: /^[a-z]{2,20}$/.test(txt(o.kind)) ? txt(o.kind) : '' };
}

// ----- Committee scores -----

export function cleanMarks(raw: unknown, criteria: Criterion[]): Record<string, number> {
    const o = obj(raw), out: Record<string, number> = {};
    for (const c of criteria) { const v = Number(o[c.code]); if (!Number.isInteger(v) || v < 1 || v > 5) fail(`${c.label}: score it 1 to 5.`); out[c.code] = v; }
    return out;
}
export const markPct = (marks: Record<string, number>, criteria: Criterion[]) => r2(criteria.reduce((s, c) => s + ((Number(marks[c.code]) || 0) / 5) * c.weight, 0));
export const averagePct = (scores: Array<{ marks: Record<string, number> }>, criteria: Criterion[]) => (scores.length ? r2(scores.reduce((s, x) => s + markPct(x.marks, criteria), 0) / scores.length) : null);

// ----- The business case -----

export interface Option { name: string; capex: number; annualCost: number; annualBenefit: number; lifeYears: number; note: string }
export interface Benefit { code: string; description: string; measure: string; target: number | null; unit: string; dueDate: string }
export interface Technical { site: string; utilities: string; permits: string; safety: string; operation: string; feasible: 'yes' | 'conditions' | ''; conditions: string }
export interface Case {
    need: string; solution: string; outOfScope: string; risks: string; afterwards: string; costs: Array<{ code: string; amount: number; note: string }>; contingencyPct: number; start: string; finish: string; funding: string;
    sponsorUid: string; managerUid: string; benefits: Benefit[]; options: Option[]; chosen: number; optionReason: string; technical: Technical; method: string;
}
export const TECH_FIELDS: Array<[Exclude<keyof Technical, 'feasible' | 'conditions'>, string]> = [['site', 'Site, space and layout'], ['utilities', 'Power, water, air and other utilities'], ['permits', 'Standards, permits and licences'], ['safety', 'Safety and environment'], ['operation', 'Effect on production, operation and maintenance']];
const num = (v: unknown) => (Number.isFinite(Number(v)) ? r2(Number(v)) : 0);
/** Keeps what was typed, complete or not. What is missing is told by caseGaps. */
export function readCase(raw: unknown, scope: ScopeItem[]): Case {
    const o = obj(raw), known = new Set(scope.map((x) => x.code)), t = obj(o.technical), seen = new Set<string>();
    return {
        method: ['phases', 'sprints', 'mix'].includes(txt(o.method)) ? txt(o.method) : '', need: txt(o.need), solution: txt(o.solution), outOfScope: txt(o.outOfScope, 2000), risks: txt(o.risks), afterwards: txt(o.afterwards, 2000), funding: txt(o.funding, 200),
        costs: arr(o.costs).map((x) => ({ code: txt(x.code, 8), amount: Math.max(0, Math.min(1e13, num(x.amount))), note: txt(x.note, 300) })).filter((x) => known.has(x.code) && x.amount > 0 && !seen.has(x.code) && !!seen.add(x.code)),
        contingencyPct: Math.max(0, Math.min(50, num(o.contingencyPct))), start: DATE.test(txt(o.start)) ? txt(o.start) : '', finish: DATE.test(txt(o.finish)) ? txt(o.finish) : '', sponsorUid: txt(o.sponsorUid, 128), managerUid: txt(o.managerUid, 128),
        benefits: arr(o.benefits).slice(0, 20).map((b, i) => ({ code: `BEN-${String(i + 1).padStart(2, '0')}`, description: txt(b.description, 400), measure: txt(b.measure, 120), target: String(b.target ?? '').trim() === '' || !Number.isFinite(Number(b.target)) ? null : num(b.target), unit: txt(b.unit, 20), dueDate: DATE.test(txt(b.dueDate)) ? txt(b.dueDate) : '' })),
        options: arr(o.options).slice(0, 6).map((x) => ({ name: txt(x.name, 80), capex: Math.max(0, num(x.capex)), annualCost: Math.max(0, num(x.annualCost)), annualBenefit: Math.max(0, num(x.annualBenefit)), lifeYears: Math.max(0, Math.min(60, Math.round(num(x.lifeYears)))), note: txt(x.note, 400) })),
        chosen: Number.isInteger(Number(o.chosen)) ? Number(o.chosen) : -1, optionReason: txt(o.optionReason, 2000),
        technical: { site: txt(t.site, 2000), utilities: txt(t.utilities, 2000), permits: txt(t.permits, 2000), safety: txt(t.safety, 2000), operation: txt(t.operation, 2000), feasible: t.feasible === 'yes' || t.feasible === 'conditions' ? t.feasible : '', conditions: txt(t.conditions, 1000) },
    };
}
export interface CaseBudget { works: number; study: number; contingency: number; total: number }
export function caseBudget(c: Pick<Case, 'costs' | 'contingencyPct'>, study = 0): CaseBudget {
    const works = r2(c.costs.reduce((s, x) => s + x.amount, 0)), contingency = r2((works * c.contingencyPct) / 100);
    return { works, study: r2(study), contingency, total: r2(works + study + contingency) };
}
export function caseGaps(c: Case, size: Size): string[] {
    const out: string[] = [], need = (ok: boolean, m: string) => { if (!ok) out.push(m); };
    need(c.need.length >= 30, 'The need, in at least 30 characters');
    need(c.solution.length >= 30, 'The solution, in at least 30 characters');
    need(c.costs.length > 0, 'The scope with its costs');
    need(c.benefits.length > 0 && c.benefits.every((b) => b.description.length >= 10), 'At least one benefit, each in 10 characters or more');
    need(c.risks.length >= 20, 'The main risks, in at least 20 characters');
    need(!!c.start && !!c.finish && c.finish > c.start, 'A start and a later finish');
    need(c.funding.length >= 3, 'Where the money comes from');
    need(!!c.sponsorUid && !!c.managerUid, 'The sponsor and the project manager');
    need(!c.sponsorUid || c.sponsorUid !== c.managerUid, 'A sponsor who is not the project manager');
    if (size !== 'small') {
        need(c.options.length >= 2, 'At least two options, continuing as today included');
        need(c.options.every((x) => x.name.length >= 3 && x.lifeYears >= 1), 'A name and the years of use for each option');
        need(c.options.some((x) => x.capex === 0), 'Continuing as today, as an option without investment');
        const pick = c.options[c.chosen];
        need(!!pick, 'The option you recommend');
        need(!pick || Math.abs(pick.capex - caseBudget(c).works) < 1, 'The recommended option at the same cost as the scope');
        need(c.optionReason.length >= 30, 'Why that option, in at least 30 characters');
        need(c.afterwards.length >= 20, 'Who runs and maintains it afterwards');
    }
    if (size === 'large') {
        for (const [k, label] of TECH_FIELDS) need(c.technical[k].length >= 10, label);
        need(!!c.technical.feasible, 'Whether it is feasible');
        need(c.technical.feasible !== 'conditions' || c.technical.conditions.length >= 10, 'The conditions');
    }
    return out;
}
/** Whole-life cost, net present value and payback of one option. */
export function weigh(x: Option, ratePct: number): { cost: number; npv: number; payback: number | null } {
    const r = ratePct / 100; let cost = x.capex, npv = -x.capex;
    for (let t = 1; t <= x.lifeYears; t++) { const f = 1 / (1 + r) ** t; cost += x.annualCost * f; npv += (x.annualBenefit - x.annualCost) * f; }
    const net = x.annualBenefit - x.annualCost;
    return { cost: r2(cost), npv: r2(npv), payback: x.capex > 0 && net > 0 ? r2(x.capex / net) : null };
}

// ----- The scope package of an active project -----

export type PackageStatus = 'draft' | 'technical_review' | 'sponsor_review' | 'releasing' | 'released' | 'cancelled';
export const PACKAGE_STATUS: Record<PackageStatus, [string, 'brand' | 'warn' | 'danger' | 'muted']> = { draft: ['Draft', 'muted'], technical_review: ['Technical review', 'warn'], sponsor_review: ['With the sponsor', 'warn'], releasing: ['Being sent', 'warn'], released: ['With Procurement', 'brand'], cancelled: ['Cancelled', 'muted'] };
export interface SpecRow { name: string; value: string; unit: string }
export interface LotRfp { full: boolean; criteria: Criterion[]; qualification: string; submit: string; terms: string }
export interface Lot {
    no: number; name: string; covers: string[]; turnkey: boolean; wbs: string; form: string; method: string; completion: string; scope: string; exclusions: string; spec: SpecRow[]; standards: string; tests: string; documents: string; training: string; warranty: string; delivery: string;
    rfp: LotRfp; lines: Obj[]; requests: string[]; requirementId: string; problem: string;
}
const rows = (raw: unknown): SpecRow[] => arr(raw).slice(0, 80).map((x) => ({ name: txt(x.name, 120), value: txt(x.value, 300), unit: txt(x.unit, 30) })).filter((x) => x.name || x.value);
export const readSpec = rows;
export function readLot(raw: unknown, no: number): Lot {
    const o = obj(raw), f = obj(o.rfp);
    return {
        no, name: txt(o.name, 120), covers: Array.from(new Set(Array.isArray(o.covers) ? o.covers.map((x) => txt(x, 8)) : [])), turnkey: o.turnkey === true, wbs: txt(o.wbs, 12), form: txt(o.form, 20), method: txt(o.method, 20), completion: DATE.test(txt(o.completion)) ? txt(o.completion) : '',
        scope: txt(o.scope, 6000), exclusions: txt(o.exclusions, 2000), spec: rows(o.spec), standards: txt(o.standards, 2000), tests: txt(o.tests, 3000), documents: txt(o.documents, 2000), training: txt(o.training, 2000), warranty: txt(o.warranty, 1000), delivery: txt(o.delivery, 1000),
        rfp: { full: f.full === true, criteria: arr(f.criteria).slice(0, 15).map((c, i) => ({ code: txt(c.code, 12).toUpperCase().replace(/[^A-Z0-9_]/g, '') || `C${i + 1}`, label: txt(c.label, 80), weight: Math.round(num(c.weight)) })), qualification: txt(f.qualification, 3000), submit: txt(f.submit, 3000), terms: txt(f.terms, 3000) },
        lines: arr(o.lines).slice(0, 40), requests: Array.from(new Set(Array.isArray(o.requests) ? o.requests.map((x) => txt(x, 12)) : [])), requirementId: '', problem: '',
    };
}
export const lotBudget = (l: Pick<Lot, 'lines'>) => r2(l.lines.reduce((s, x) => s + (Number(x.budget) || 0), 0));
export function lotGaps(l: Lot): string[] {
    const out: string[] = [], need = (ok: boolean, m: string) => { if (!ok) out.push(m); };
    need(l.name.length >= 5, 'a name of 5 characters or more');
    need(l.covers.length > 0, 'the work it covers');
    need(!!l.wbs, 'its part of the project (WBS)');
    need(l.scope.length >= 30, 'the scope of work, in at least 30 characters');
    need(l.spec.filter((x) => x.name && x.value).length > 0 || l.requests.length > 0 || l.standards.length >= 20, 'technical specifications');
    need(l.tests.length >= 10, 'the tests and acceptance');
    need(!!l.form && !!l.method, 'the contract form and buying method');
    need(!!l.completion, 'the time for completion');
    need(l.lines.length > 0, 'what to buy');
    if (l.rfp.full) {
        const sum = l.rfp.criteria.reduce((s, c) => s + c.weight, 0);
        need(l.rfp.criteria.length >= 2 && l.rfp.criteria.every((c) => c.label.length >= 3) && sum === 100, `evaluation criteria that add up to 100 (now ${sum})`);
        need(l.rfp.qualification.length >= 10, 'what a supplier must prove');
        need(l.rfp.submit.length >= 10, 'what the offer must contain');
    }
    return out;
}
/** Every element of the scope is in a lot, or somebody said why it is not needed. */
export function scopeLeft(lots: Array<Pick<Lot, 'covers'>>, notNeeded: Record<string, string>, scope: ScopeItem[]): ScopeItem[] {
    const has = new Set(lots.flatMap((l) => l.covers));
    return scope.filter((x) => x.active && !has.has(x.code) && !((notNeeded[x.code] ?? '').trim().length >= 3));
}
/** Work already settled by the other packages that left the draft stage, so a further package asks only for the rest. */
export function scopeElsewhere(packages: Array<{ id: string; status: string; lots: Array<Pick<Lot, 'covers'>>; notNeeded: Record<string, string> }>, except: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const p of packages) if (p.id !== except && !['draft', 'cancelled'].includes(p.status)) { for (const c of p.lots.flatMap((l) => l.covers)) out[c] = 'In another package'; for (const [c, why] of Object.entries(p.notNeeded)) if (String(why).trim()) out[c] ??= String(why); }
    return out;
}

// ----- What becomes part of the assets -----

export type CostWay = 'share' | 'direct' | 'expense' | 'asset';
export const COST_WAY: Record<CostWay, string> = { share: 'Share over the assets', direct: 'Belongs to one asset', expense: 'Expense', asset: 'The asset itself' };
export interface CostRow { key: string; amount: number; way: CostWay; tag: string }
/** Shares the costs by the price of the assets, to the cent. What belongs to one asset goes there whole. */
export function shareCosts(costs: CostRow[], assets: Array<{ tag: string; price: number }>): { byAsset: Array<{ tag: string; price: number; shared: number; direct: number; total: number }>; perCost: Array<{ key: string; tag: string; amount: number }>; expensed: number } {
    const base = assets.reduce((s, a) => s + a.price, 0), perCost: Array<{ key: string; tag: string; amount: number }> = [];
    for (const c of costs) {
        if (c.way === 'direct') { if (!assets.some((a) => a.tag === c.tag)) fail('Choose the asset for each cost that belongs to one.'); perCost.push({ key: c.key, tag: c.tag, amount: r2(c.amount) }); }
        if (c.way !== 'share') continue;
        if (!assets.length || !(base > 0)) fail('There is no capitalized asset with a price to share the costs over.');
        let left = r2(c.amount);
        assets.forEach((a, i) => { const part = i === assets.length - 1 ? r2(left) : r2((c.amount * a.price) / base); left = r2(left - part); if (part) perCost.push({ key: c.key, tag: a.tag, amount: part }); });
    }
    const sum = (tag: string, way: CostWay) => r2(perCost.filter((p) => p.tag === tag && costs.find((c) => c.key === p.key)!.way === way).reduce((s, p) => s + p.amount, 0));
    return { byAsset: assets.map((a) => { const shared = sum(a.tag, 'share'), direct = sum(a.tag, 'direct'); return { tag: a.tag, price: a.price, shared, direct, total: r2(a.price + shared + direct) }; }), perCost, expensed: r2(costs.filter((c) => c.way === 'expense').reduce((s, c) => s + c.amount, 0)) };
}
