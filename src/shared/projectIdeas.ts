/**
 * A project from idea to approved budget: the path by size and risk, the scores, the business case and its arithmetic.
 * No database access: shared by the server and the screens.
 */
import { exitCosts, oldAssets, planGaps, readPlan, readReplacement, running, DEFAULT_FINANCE, type Cost, type FinanceRules, type Plan, type Replacement } from './projectFinance';
import { DEFAULT_OPP, readOppRules, type OppRules } from './opportunity';
import { aspectsOf, benefitText, firstLines, itemGaps, lossYear, mustDo, mustQuote, needText, proposalText, readNeedItems, readOptions, readProposals, readRatings, roughOf, weighOption, type Lists, type NeedRow, type OptionRow, type ProposalRow, type QuoteRule, type Ratings, type Weighed } from './projectItems';
import { readRough, roughGaps, type RoughPhase } from './projectPlan';
import { DEFAULT_TEAM, KIND_BENEFITS, KIND_DRIVERS, KIND_RISKS, labelIn, readTeamRules, type Core, type Item, type ListKey, type TeamRules } from './projectSetup';
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Obj[] : []);
const txt = (v: unknown, n = 4000) => String(v ?? '').replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
export const r2 = (n: number) => Math.round(n * 100) / 100;
const fail = (m: string): never => { throw new Error(m); };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const IDEA_ID = /^IDEA_\d{4}_\d{6}$/;
export type IdeaStatus = 'draft' | 'head_review' | 'committee' | 'parked' | 'appoint' | 'core' | 'certify' | 'team_plan' | 'team_pick' | 'team_accept' | 'case' | 'case_team' | 'case_technical' | 'case_finance' | 'approval' | 'funding' | 'approved' | 'rejected' | 'cancelled';
export const IDEA_STATUS: Record<IdeaStatus, [string, 'brand' | 'warn' | 'danger' | 'muted']> = {
    draft: ['Draft', 'muted'], head_review: ['Department head', 'warn'], committee: ['Project committee', 'warn'], parked: ['Parked', 'muted'], appoint: ['Needs a project manager', 'warn'], core: ['Sponsor and core settings', 'warn'], certify: ['Settings to certify', 'warn'], team_plan: ['Team plan', 'warn'], team_pick: ['Team to choose', 'warn'], team_accept: ['Team answers', 'warn'], case: ['Business case', 'warn'], case_team: ['Team evaluation', 'warn'], case_technical: ['Technical review', 'warn'],
    case_finance: ['Finance review', 'warn'], approval: ['Approval', 'warn'], funding: ['Waits for budget', 'warn'], approved: ['Active project', 'brand'], rejected: ['Rejected', 'danger'], cancelled: ['Cancelled', 'muted'],
};
export const STEPS: Array<{ label: string; at: IdeaStatus[] }> = [
    { label: 'Idea', at: ['draft'] }, { label: 'Department head', at: ['head_review'] }, { label: 'Committee', at: ['committee', 'parked'] }, { label: 'People and settings', at: ['appoint', 'core', 'certify', 'team_plan', 'team_pick', 'team_accept'] }, { label: 'Business case', at: ['case', 'case_team', 'case_technical', 'case_finance'] }, { label: 'Approval', at: ['approval'] }, { label: 'Budget', at: ['funding'] }, { label: 'Active project', at: ['approved'] },
];
/** While the people and the core settings are put in place. */
export const SETUP_STATUS: IdeaStatus[] = ['appoint', 'core', 'certify', 'team_plan', 'team_pick', 'team_accept'];
export const RISKS = { safety: 'Safety of people', legal: 'Legal or regulatory duty', environment: 'Environment', product: 'Product quality or food safety', supply: 'Continuity of operations' } as const;
/** These always take the full path, whatever the value. */
export const FULL_RISKS = ['safety', 'legal'];
export type Size = 'small' | 'medium' | 'large';
export const SIZE_LABEL: Record<Size, string> = { small: 'Small', medium: 'Medium', large: 'Large' };
export const SIZE_NOTE: Record<Size, string> = { small: 'Short case, team evaluation, finance review', medium: 'Options and funding compared, team evaluation, finance review', large: 'Options, funding and technical assessment, team evaluation, independent technical review, finance review' };

export interface Criterion { code: string; label: string; weight: number }
export type Treatment = 'share' | 'expense';
export interface ScopeItem { code: string; group: string; label: string; treatment: Treatment; active: boolean }
export interface IdeaRules { smallMax: number; largeFrom: number; studyCap: number; quorum: number; passMark: number; criteria: Criterion[]; scope: ScopeItem[]; team: TeamRules; /** The kinds of losses and gains, and the usual period. */ opportunity: OppRules }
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
    team: DEFAULT_TEAM, opportunity: DEFAULT_OPP,
};
/** The one scope element that is the asset itself: its cost belongs to the asset directly. */
export const EQUIPMENT = 'SL1';
/** Taking out the old equipment. When a replaced asset is planned, its own costs take the place of this line. */
export const REMOVAL = 'SI7';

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
    return { smallMax, largeFrom, studyCap, quorum, passMark, criteria, scope, team: readTeamRules(o.team), opportunity: readOppRules(o.opportunity) };
}

/** Value and risk decide the path. Safety and legal risk always take the full one. */
export const sizeOf = (value: number, risks: string[], r: Pick<IdeaRules, 'smallMax' | 'largeFrom'>): Size => (risks.some((x) => FULL_RISKS.includes(x)) || value >= r.largeFrom ? 'large' : value > r.smallMax ? 'medium' : 'small');

// ----- The idea -----

export interface Idea { needItems: NeedRow[]; proposals: ProposalRow[]; title: string; nodeId: string; problem: string; proposal: string; benefit: string; estimate: number; year: number; risks: string[]; assets: boolean; kind: string; replaces: string[] }
export const ideaGaps = (raw: unknown, thisYear: number): string[] => {
    const o = obj(raw), out: string[] = [];
    if (txt(o.title).length < 5) out.push('Give the idea a name of at least 5 characters.');
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(txt(o.nodeId))) out.push('Choose the cost center.');
    out.push(...itemGaps(readNeedItems(o.needItems), readProposals(o.proposals)));
    const y = Number(o.year);
    if (!Number.isInteger(y) || y < thisYear || y > thisYear + 20) out.push('Choose the year.');
    if (txt(o.kind) === 'replace' && !(Array.isArray(o.replaces) && o.replaces.length)) out.push('Choose the asset that is replaced.');
    return out;
};
export function cleanIdea(raw: unknown, thisYear: number): Idea {
    const gap = ideaGaps(raw, thisYear)[0], o = obj(raw);
    if (gap) fail(gap);
    const needItems = readNeedItems(o.needItems), proposals = readProposals(o.proposals).map((p) => ({ ...p, lines: [] }));
    return { needItems, proposals, title: txt(o.title, 120), nodeId: txt(o.nodeId, 120), problem: needText(needItems).slice(0, 2000), proposal: proposalText(proposals).slice(0, 3000), benefit: benefitText(needItems).slice(0, 2000), estimate: roughOf(proposals), year: Number(o.year), risks: (Array.isArray(o.risks) ? o.risks.map(String) : []).filter((x) => x in RISKS), assets: o.assets === true, kind: /^[a-z]{2,20}$/.test(txt(o.kind)) ? txt(o.kind) : '', replaces: Array.from(new Set((Array.isArray(o.replaces) ? o.replaces.map((x) => txt(x, 12)) : []).filter((x) => /^AST-\d{6}$/.test(x)))).slice(0, 20) };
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
export interface Benefit { code: string; type: string; description: string; measure: string; today: number | null; target: number | null; uomCategory: string; uom: string; unit: string; yearly: number; dueDate: string }
export interface Technical { site: string; utilities: string; permits: string; safety: string; operation: string; feasible: 'yes' | 'conditions' | ''; conditions: string; /** Chosen from the lists of the organization. The texts beside them are details. */ picks?: Partial<Record<TechKey, string[]>> }
export type TechKey = 'site' | 'utilities' | 'permits' | 'safety' | 'operation' | 'conditions';
export const TECH_LIST: Record<TechKey, ListKey> = { site: 'techSite', utilities: 'techUtilities', permits: 'techPermits', safety: 'techSafety', operation: 'techOperation', conditions: 'techConditions' };
export const techSaid = (t: Technical, k: TechKey) => (t.picks?.[k] ?? []).length > 0 || t[k].length >= 10;
/** What was chosen, then the details. */
export const techText = (lists: Record<ListKey, Item[]>, t: Technical, k: TechKey) => [(t.picks?.[k] ?? []).map((x) => labelIn(lists[TECH_LIST[k]] ?? [], x)).join(', '), t[k]].filter(Boolean).join('. ')
export type Basis = 'estimate' | 'quote' | 'past' | 'list';
export const BASIS: Record<Basis, string> = { estimate: 'Estimate', quote: 'Budgetary quote', past: 'An earlier purchase', list: 'Price list or agreement' };
export interface ScopeCost { code: string; amount: number; note: string; qty: number; uomCategory: string; uom: string; unit: string; rate: number; basis: Basis; /** Prices are asked from suppliers before the case is sent. */ quote: boolean; expense: boolean; start: string; finish: string }
export interface RiskRow { type: string; detail: string; chance: number; effect: number; response: string; action: string; owner: string }
export interface Case {
    needItems: NeedRow[]; proposals: ProposalRow[]; optionSet: OptionRow[]; /** The option recommended: A, B, C. */ pick: string; ratings: Ratings; weighed: Weighed[];
    drivers: string[]; need: string; solution: string; outOfScope: string; assumptions: string[]; limits: string[]; risks: RiskRow[]; after: string; afterNode: string; afterwards: string; costs: ScopeCost[]; contingencyPct: number; start: string; finish: string; /** Rough phases with their share of the money. None means one phase. */ phases: RoughPhase[];
    sponsorUid: string; managerUid: string; benefits: Benefit[]; options: Option[]; chosen: number; optionReason: string; technical: Technical; method: string; plan: Plan; replacement: Replacement | null;
}
export const TECH_FIELDS: Array<[Exclude<TechKey, 'conditions'>, string]> = [['site', 'Site, space and layout'], ['utilities', 'Power, water, air and other utilities'], ['permits', 'Standards, permits and licences'], ['safety', 'Safety and environment'], ['operation', 'Effect on production, operation and maintenance']];
const num = (v: unknown) => (Number.isFinite(Number(v)) ? r2(Number(v)) : 0);
const codes = (v: unknown, n = 20) => (Array.isArray(v) ? Array.from(new Set(v.map((x) => txt(x, 10)).filter(Boolean))).slice(0, n) : []);
const date = (v: unknown) => (DATE.test(txt(v)) ? txt(v) : '');
const maybe = (v: unknown) => (String(v ?? '').trim() === '' || !Number.isFinite(Number(v)) ? null : num(v));
const level = (v: unknown) => { const n = Math.round(Number(v)); return n >= 1 && n <= 5 ? n : 0; };
export const riskScore = (r: Pick<RiskRow, 'chance' | 'effect'>) => r.chance * r.effect;
export const riskTone = (n: number): 'danger' | 'warn' | 'brand' => (n >= 15 ? 'danger' : n >= 6 ? 'warn' : 'brand');
/** Keeps what was typed, complete or not. What is missing is told by caseGaps. */
export function readCase(raw: unknown, scope: ScopeItem[], fin: FinanceRules = DEFAULT_FINANCE): Case {
    const o = obj(raw), known = new Map(scope.map((x) => [x.code, x])), t = obj(o.technical), seen = new Set<string>(), benefits = arr(o.benefits).slice(0, 20).map((b, i): Benefit => ({ code: `BEN-${String(i + 1).padStart(2, '0')}`, type: txt(b.type, 10), description: txt(b.description, 400), measure: txt(b.measure, 120), today: maybe(b.today), target: maybe(b.target), uomCategory: txt(b.uomCategory, 20), uom: txt(b.uom, 20), unit: txt(b.unit, 40), yearly: Math.max(0, Math.min(1e13, num(b.yearly))), dueDate: date(b.dueDate) }));
    const costs = arr(o.costs).map((x): ScopeCost => { const qty = Math.max(0, num(x.qty)), rate = Math.max(0, num(x.rate)), code = txt(x.code, 8); return { code, qty, rate, amount: Math.min(1e13, qty > 0 && rate > 0 ? r2(qty * rate) : Math.max(0, num(x.amount))), note: txt(x.note, 600), uomCategory: txt(x.uomCategory, 20), uom: txt(x.uom, 20), unit: txt(x.unit, 40), basis: (txt(x.basis) in BASIS ? txt(x.basis) : 'estimate') as Basis, quote: x.quote === true, expense: typeof x.expense === 'boolean' ? x.expense : known.get(code)?.treatment === 'expense', start: date(x.start), finish: date(x.finish) }; }).filter((x) => known.has(x.code) && !seen.has(x.code) && !!seen.add(x.code));
    const needItems = readNeedItems(o.needItems), proposals = readProposals(o.proposals), optionSet = readOptions(o.optionSet, proposals), pick = optionSet.some((x) => x.key === txt(o.pick)) ? txt(o.pick) : optionSet.length === 1 ? optionSet[0].key : '';
    const plan = readPlan(o.plan, fin), replacement = o.replacement && typeof o.replacement === 'object' ? readReplacement(o.replacement) : null;
    // The old asset has its own page, so its removal is not counted here a second time.
    const skip = replacement ? [REMOVAL] : [], weighed = optionSet.map((x) => weighOption(x, proposals, needItems, { life: plan.life, ratePct: plan.discountPct, skip })), mine = weighed.find((x) => x.key === pick) ?? null, items = proposals.length > 0;
    let list: Benefit[] = benefits, spent = costs, options: Option[] = arr(o.options).slice(0, 6).map((x) => ({ name: txt(x.name, 80), capex: Math.max(0, num(x.capex)), annualCost: Math.max(0, num(x.annualCost)), annualBenefit: Math.max(0, num(x.annualBenefit)), lifeYears: Math.max(0, Math.min(60, Math.round(num(x.lifeYears)))), note: txt(x.note, 400) })), chosen = Number.isInteger(Number(o.chosen)) ? Number(o.chosen) : -1;
    if (items) {
        const pct = (optionSet.find((x) => x.key === pick)?.solvesPct ?? 100) / 100, due = date(o.finish);
        list = needItems.map((n, i): Benefit => ({ code: `BEN-${String(i + 1).padStart(2, '0')}`, type: n.benefit, description: n.name, measure: n.notes.slice(0, 120), today: n.qty || n.target !== null ? n.qty : null, target: n.target, uomCategory: n.uomCategory, uom: n.uom, unit: n.unit, yearly: r2(n.yearly * pct), dueDate: due }));
        // The scope lines of the recommended option become the scope of the project, by the part they belong to.
        const lines = proposals.filter((p) => p.option === pick).flatMap((p) => p.lines.map((l) => ({ ...l, of: p.name }))).filter((l) => !l.repeat && !skip.includes(l.part));
        spent = scope.filter((s) => lines.some((l) => l.part === s.code)).map((s): ScopeCost => { const l = lines.filter((x) => x.part === s.code), was = costs.find((x) => x.code === s.code), amount = r2(l.reduce((a, x) => a + x.amount, 0)), exp = r2(l.filter((x) => x.expense).reduce((a, x) => a + x.amount, 0)); return { code: s.code, amount, note: l.map((x) => (x.note ? `${x.label}: ${x.note}` : x.label)).join('; ').slice(0, 600), qty: 0, uomCategory: '', uom: '', unit: '', rate: 0, basis: l.every((x) => x.pick) ? 'quote' : 'estimate', quote: l.some((x) => x.quote), expense: exp > amount / 2, start: was?.start ?? '', finish: was?.finish ?? '' }; });
        const now = lossYear(needItems);
        options = [{ name: 'Continue as today', capex: 0, annualCost: 0, annualBenefit: 0, lifeYears: plan.life, note: now ? `The needs go on costing about ${now.toLocaleString('en-US')} a year` : '' }, ...weighed.map((w) => ({ name: w.name, capex: w.invest, annualCost: w.running, annualBenefit: w.brings, lifeYears: plan.life, note: '' }))];
        chosen = pick ? 1 + optionSet.findIndex((x) => x.key === pick) : -1;
        plan.upkeep = mine?.runs.upkeep ?? 0; plan.energy = mine?.runs.energy ?? 0; plan.labour = mine?.runs.labour ?? 0; plan.other = mine?.runs.other ?? 0;
    }
    const brings = r2(list.reduce((s, b) => s + b.yearly, 0)), works = r2(spent.reduce((s, x) => s + x.amount, 0)); plan.benefit = brings;
    // The recommended option is this very project, so its figures come from the scope and the plan.
    options = options.map((x, i) => (i === chosen ? { ...x, capex: works, annualCost: r2(running(plan)), annualBenefit: brings, lifeYears: plan.life } : x));
    const drivers = Array.from(new Set([...codes(o.drivers), ...needItems.map((n) => n.driver).filter(Boolean)]));
    return {
        needItems, proposals, optionSet, pick, ratings: readRatings(o.ratings), weighed,
        method: ['phases', 'sprints', 'mix'].includes(txt(o.method)) ? txt(o.method) : '', drivers, need: items ? needText(needItems).slice(0, 4000) : txt(o.need), solution: items ? proposalText(proposals.filter((p) => !pick || p.option === pick)).slice(0, 4000) : txt(o.solution), outOfScope: txt(o.outOfScope, 2000), assumptions: codes(o.assumptions), limits: codes(o.limits), after: txt(o.after, 10), afterNode: txt(o.afterNode, 120), afterwards: txt(o.afterwards, 2000),
        risks: arr(o.risks).slice(0, 30).map((x) => ({ type: txt(x.type, 10), detail: txt(x.detail, 300), chance: level(x.chance), effect: level(x.effect), response: txt(x.response, 10), action: txt(x.action, 400), owner: txt(x.owner, 128) })), costs: spent, phases: readRough(o.phases),
        contingencyPct: Math.max(0, Math.min(50, num(o.contingencyPct))), start: date(o.start), finish: date(o.finish), sponsorUid: txt(o.sponsorUid, 128), managerUid: txt(o.managerUid, 128), benefits: list, plan, replacement, chosen,
        options, optionReason: txt(o.optionReason, 2000),
        technical: { site: txt(t.site, 2000), utilities: txt(t.utilities, 2000), permits: txt(t.permits, 2000), safety: txt(t.safety, 2000), operation: txt(t.operation, 2000), feasible: t.feasible === 'yes' || t.feasible === 'conditions' ? t.feasible : '', conditions: txt(t.conditions, 1000), picks: Object.fromEntries((Object.keys(TECH_LIST) as TechKey[]).map((k) => [k, codes(obj(t.picks)[k])] as const).filter(([, l]) => l.length)) },
    };
}
export interface CaseBudget { works: number; study: number; contingency: number; /** Taking out the old asset, when the project pays for it. */ removal: number; total: number }
export function caseBudget(c: Pick<Case, 'costs' | 'contingencyPct' | 'replacement'>, study = 0): CaseBudget {
    const works = r2(c.costs.reduce((s, x) => s + x.amount, 0)), contingency = r2((works * c.contingencyPct) / 100), removal = c.replacement?.costs === 'project' ? r2(c.replacement.assets.reduce((s, a) => { const x = a.options.find((y) => y.way === a.chosen); return s + (x ? exitCosts(x) : 0); }, 0)) : 0;
    return { works, study: r2(study), contingency, removal, total: r2(works + study + contingency + removal) };
}
/** What the project costs for the finance figures: the part that becomes an asset, the expense, and the old asset apart. */
export function caseCost(c: Case, study = 0): Cost {
    const b = caseBudget(c, study), k = 1 + c.contingencyPct / 100, mine = c.weighed.find((x) => x.key === c.pick), capital = r2((mine ? mine.capital : c.costs.filter((x) => !x.expense).reduce((s, x) => s + x.amount, 0)) * k + b.study), old = c.replacement ? oldAssets(c.replacement, c.plan.taxPct) : null;
    if (!old) return { total: b.total, capital, old: 0, oldGain: 0 };
    // Costs the project pays are in its total already, so they are not counted a second time here.
    return { total: b.total, capital, old: r2(old.proceeds - old.departmentCosts), oldGain: r2(old.gain + old.projectCosts) };
}
/** Prices that the scope still waits for. */
export const openQuotes = (c: Case): Array<{ proposal: string; code: string; label: string }> => c.proposals.filter((p) => p.option === c.pick).flatMap((p) => p.lines.filter((l) => l.quote && !l.pick).map((l) => ({ proposal: p.id, code: l.code, label: l.label })));
/** A quote that the rule asks for stays asked for. The project manager can only ask for more. */
export const enforceQuotes = (p: ProposalRow[], rule: QuoteRule | null) => { for (const x of p) for (const l of x.lines) if (mustQuote(rule, l.code, l.amount)) l.quote = true; };
/** The return is weak: the project is worth less than it costs. */
export const weakReturn = (c: Case) => { const w = c.weighed.find((x) => x.key === c.pick); return !!w && w.npv < 0; };
export function caseGaps(c: Case, size: Size): string[] {
    const out: string[] = [], need = (ok: boolean, m: string) => { if (!ok) out.push(m); };
    out.push(...itemGaps(c.needItems, c.proposals, true).map((x) => x.replace(/\.$/, '')));
    const mine = c.weighed.find((x) => x.key === c.pick), blank = c.weighed.reduce((s, x) => s + x.missing, 0);
    need(!c.proposals.length || !!mine, 'The option you recommend');
    need(!mine || mine.invest + mine.running > 0, 'Cost items with their amounts for the recommended option');
    need(!blank, `An amount for ${blank} cost item(s), or take them out`);
    need(openQuotes(c).length === 0, `Budgetary quotes for ${openQuotes(c).length} cost item(s)`);
    for (const k of aspectsOf(c.needItems)) need(!!c.ratings[k]?.before && !!c.ratings[k]?.after, `${{ safety: 'Safety and health', duty: 'Legal duties', quality: 'Quality', environment: 'Environment', people: 'People and community' }[k]}: today and after the project`);
    need(!mine || !weakReturn(c) || c.optionReason.length >= 30, mustDo(c.ratings).length ? 'Why it goes ahead with a weak return, in at least 30 characters' : 'Why it should go ahead although it earns less than it costs, in at least 30 characters');
    need(c.risks.length >= (size === 'large' ? 3 : 1), size === 'large' ? 'At least three risks' : 'At least one risk');
    need(c.risks.every((r) => (r.type || r.detail) && r.chance && r.effect && r.response), 'Chance, effect and answer for each risk');
    need(c.risks.every((r) => riskScore(r) < 6 || r.action.length >= 5), 'What we do about each medium and high risk');
    need(!!c.start && !!c.finish && c.finish > c.start, 'A start and a later finish');
    out.push(...roughGaps(c.phases, c.start, c.finish));
    need(!!c.sponsorUid && !!c.managerUid, 'The sponsor and the project manager');
    need(!c.sponsorUid || c.sponsorUid !== c.managerUid, 'A sponsor who is not the project manager');
    out.push(...planGaps(c.plan, c.replacement, size === 'small' || (c.needItems.length > 0 && c.needItems.every((n) => n.effect === 'none'))));
    const sale = c.plan.sources.find((s) => s.code === 'sale' && s.pct > 0), total = caseBudget(c).total, most = c.replacement ? oldAssets(c.replacement, c.plan.taxPct).toProject : 0;
    need(!sale || (total * sale.pct) / 100 <= most + 1, most ? 'A share from the sale of the old asset that is not above what the sale brings' : 'Permission to use the sale money, or no share from it');
    if (size !== 'small') {
        need(c.options.length >= 2, 'At least two options, continuing as today included');
        need(c.options.every((x) => x.name.length >= 3 && x.lifeYears >= 1), 'A name and the years of use for each option');
        need(c.options.some((x) => x.capex === 0), 'Continuing as today, as an option without investment');
        need(c.optionReason.length >= 30, 'Why that option, in at least 30 characters');
        need(!!c.after, 'Who maintains it afterwards');
    }
    if (size === 'large') {
        for (const [k, label] of TECH_FIELDS) need(techSaid(c.technical, k), label);
        need(!!c.technical.feasible, 'Whether it is feasible');
        need(c.technical.feasible !== 'conditions' || techSaid(c.technical, 'conditions'), 'The conditions');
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
export interface Share { wbs: string; phase: string; pct: number }
/** One item of the request for proposal: it becomes its own order and its line items are the order lines. */
export interface Lot {
    kind: 'asset' | 'service' | 'material'; categoryCode: string; /** scope: by the milestones of its project scope. The others are from requests written before. */ alloc: 'scope' | 'full' | 'percent' | 'line'; shares: Share[];
    no: number; name: string; covers: string[]; turnkey: boolean; /** Its cost milestone, and the phase that pays for it. */ wbs: string; phase: string; form: string; method: string; completion: string; scope: string; exclusions: string; spec: SpecRow[]; standards: string; tests: string; documents: string; training: string; warranty: string; delivery: string;
    rfp: LotRfp; lines: Obj[]; requests: string[]; requirementId: string; problem: string;
}
const rows = (raw: unknown): SpecRow[] => arr(raw).slice(0, 80).map((x) => ({ name: txt(x.name, 120), value: txt(x.value, 300), unit: txt(x.unit, 30) })).filter((x) => x.name || x.value);
export const readSpec = rows;
export function readLot(raw: unknown, no: number): Lot {
    const o = obj(raw), f = obj(o.rfp);
    const alloc = o.alloc === 'percent' || o.alloc === 'line' || o.alloc === 'scope' ? o.alloc : 'full', shares = alloc === 'percent' ? arr(o.shares).slice(0, 6).map((x) => ({ wbs: txt(x.wbs, 12), phase: txt(x.phase, 6), pct: r2(num(x.pct)) })) : [];
    const first = alloc === 'percent' ? shares[0] : alloc === 'line' ? obj(arr(o.lines)[0]) : alloc === 'scope' ? obj(arr(obj(arr(o.lines)[0]).shares)[0]) : o;
    return {
        kind: o.kind === 'service' || o.kind === 'material' ? o.kind : 'asset', categoryCode: txt(o.categoryCode, 40), alloc, shares,
        no, name: txt(o.name, 120), covers: Array.from(new Set(Array.isArray(o.covers) ? o.covers.map((x) => txt(x, 8)) : [])), turnkey: o.turnkey === true, wbs: txt(first?.wbs, 12), phase: txt(first?.phase, 6), form: txt(o.form, 20), method: txt(o.method, 20), completion: DATE.test(txt(o.completion)) ? txt(o.completion) : '',
        scope: txt(o.scope, 6000), exclusions: txt(o.exclusions, 2000), spec: rows(o.spec), standards: txt(o.standards, 2000), tests: txt(o.tests, 3000), documents: txt(o.documents, 2000), training: txt(o.training, 2000), warranty: txt(o.warranty, 1000), delivery: txt(o.delivery, 1000),
        rfp: { full: f.full === true, criteria: arr(f.criteria).slice(0, 15).map((c, i) => ({ code: txt(c.code, 12).toUpperCase().replace(/[^A-Z0-9_]/g, '') || `C${i + 1}`, label: txt(c.label, 80), weight: Math.round(num(c.weight)) })), qualification: txt(f.qualification, 3000), submit: txt(f.submit, 3000), terms: txt(f.terms, 3000) },
        lines: arr(o.lines).slice(0, 40), requests: Array.from(new Set(Array.isArray(o.requests) ? o.requests.map((x) => txt(x, 12)) : [])), requirementId: '', problem: '',
    };
}
/** The phases that pay for one line, with the part each pays. */
export function sharesOf(l: Pick<Lot, 'alloc' | 'shares' | 'wbs' | 'phase'>, line: Record<string, unknown>): Share[] {
    if (l.alloc === 'scope') return (Array.isArray(line.shares) ? line.shares : []) as Share[];
    return l.alloc === 'percent' ? l.shares : l.alloc === 'line' ? [{ wbs: String(line.wbs ?? ''), phase: String(line.phase ?? ''), pct: 100 }] : [{ wbs: l.wbs, phase: l.phase, pct: 100 }];
}
/** An amount for each milestone and phase of these lines, in the order met. Lines carry `shares`, or one `wbs` and `phase`. */
export function byPhase<T extends Record<string, unknown>>(lines: T[], amount: (l: T) => number, whole: { wbs: string; phase: string } = { wbs: '', phase: '' }): Array<{ wbs: string; phase: string; amount: number; lines: T[] }> {
    const out = new Map<string, { wbs: string; phase: string; amount: number; lines: T[] }>();
    for (const l of lines) {
        const own = l.shares as Share[] | undefined, list = own?.length ? own : [{ wbs: String(l.wbs ?? '') || whole.wbs, phase: String(l.phase ?? '') || whole.phase, pct: 100 }], value = amount(l);
        let left = r2(value);
        list.forEach((s, i) => { const part = i === list.length - 1 ? left : r2((value * s.pct) / 100), k = `${s.wbs}|${s.phase}`, row = out.get(k) ?? { wbs: s.wbs, phase: s.phase, amount: 0, lines: [] }; left = r2(left - part); row.amount = r2(row.amount + part); row.lines.push(l); out.set(k, row); });
    }
    return [...out.values()];
}
export const lotBudget = (l: Pick<Lot, 'lines'>) => r2(l.lines.reduce((s, x) => s + (Number(x.budget) || 0), 0));
export function lotGaps(l: Lot): string[] {
    const out: string[] = [], need = (ok: boolean, m: string) => { if (!ok) out.push(m); };
    need(l.name.length >= 5, 'a name of 5 characters or more');
    need(l.covers.length > 0, 'the work it covers');
    need(!!l.categoryCode, 'its category');
    if (l.alloc === 'scope') need(l.lines.length > 0 && l.lines.every((x) => !!x.planItem), 'its lines, taken from a scope of the plan');
    else if (l.alloc === 'percent') {
        const sum = r2(l.shares.reduce((s, x) => s + x.pct, 0));
        need(l.shares.length >= 2 && l.shares.every((x) => x.wbs && x.pct > 0) && sum === 100, `two or more phases that add up to 100% (now ${sum}%)`);
        need(new Set(l.shares.map((x) => `${x.wbs}|${x.phase}`)).size === l.shares.length, 'each phase once');
    } else if (l.alloc === 'line') need(l.lines.length > 0 && l.lines.every((x) => !!x.wbs), 'the phase of every line item');
    else need(!!l.wbs, 'its phase');
    need(l.scope.length >= 30, 'the scope of work, in at least 30 characters');
    need(l.spec.filter((x) => x.name && x.value).length > 0 || l.requests.length > 0 || l.standards.length >= 20, 'technical specifications');
    need(l.tests.length >= 10, 'the tests and acceptance');
    need(!!l.form && !!l.method, 'the contract form and buying method');
    need(!!l.completion, 'the time for completion');
    need(l.lines.length > 0, 'its line items');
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

// ----- The first business case, filled in from the kind of project and the certified settings -----

export function starterCase(d: Obj, rules: IdeaRules, core: Core, fin: FinanceRules, unitName: string, from?: { lists: Lists; rule: QuoteRule | null }): Case {
    const kind = txt(d.kind), had = obj(d.case), lists = rules.team.lists, use = (key: 'drivers' | 'benefits' | 'risks', by: Record<string, string[]>) => (by[kind] ?? by.equipment).filter((c) => lists[key].some((x) => x.code === c && x.active));
    const replacing = core.replaces.length > 0, chosen = 0;
    // Each proposal of the idea opens with its main purchase only; people add the rest. Its rough amount starts as the price of the asset.
    const ways = readProposals(arr(had.proposals).length ? had.proposals : d.proposals).map((p) => (from && !p.lines.length && p.code ? { ...p, lines: firstLines(from.lists, p.code, from.rule, p.rough).map((l) => ({ ...l, mark: { ...(p.mark ?? { by: txt(d.createdBy, 128), byName: txt(d.createdByName, 120), at: txt(d.createdAt, 30) }) } })) } : p));
    return readCase({
        needItems: arr(had.needItems).length ? had.needItems : d.needItems, proposals: ways, optionSet: had.optionSet, pick: had.pick, ratings: had.ratings,
        need: txt(had.need) || txt(d.problem), solution: txt(had.solution) || txt(d.proposal), outOfScope: had.outOfScope, afterwards: had.afterwards, technical: had.technical, optionReason: had.optionReason, method: core.method, sponsorUid: obj(d.sponsor).uid, managerUid: obj(d.owner).uid, start: core.start, finish: core.finish, contingencyPct: core.reservePct,
        drivers: Array.isArray(had.drivers) && had.drivers.length ? had.drivers : arr(d.needItems).length ? [] : use('drivers', KIND_DRIVERS), costs: had.costs, after: txt(had.after) || (lists.after.find((x) => x.active)?.code ?? ''), afterNode: txt(had.afterNode) || txt(d.nodeId),
        assumptions: Array.isArray(had.assumptions) ? had.assumptions : lists.assumptions.filter((x) => x.active).slice(0, 3).map((x) => x.code), limits: Array.isArray(had.limits) ? had.limits : [],
        benefits: arr(had.benefits).some((b) => txt(b.type) || txt(b.uom)) ? had.benefits : [...use('benefits', KIND_BENEFITS)].map((type, i) => ({ type, description: i === 0 ? txt(d.benefit, 400) : '', dueDate: core.finish })),
        risks: Array.isArray(had.risks) && had.risks.length ? had.risks : use('risks', KIND_RISKS).map((type) => ({ type, chance: 3, effect: 3, response: lists.responses.find((x) => x.code === 'REDUCE' && x.active)?.code ?? '', action: '', owner: '' })),
        phases: had.phases,
        options: arr(had.options).length ? had.options : [{ name: txt(d.title, 80) || 'This project' }, { name: 'Continue as today', capex: 0, lifeYears: core.life }, ...(replacing ? [{ name: 'Overhaul the present asset', capex: 0, lifeYears: Math.max(1, Math.round(core.life / 3)) }] : [])], chosen: arr(had.options).length ? had.chosen : chosen,
        plan: arr(obj(had.plan).sources).length ? had.plan : { life: core.life, sources: [{ code: 'cash', pct: 100 }] }, replacement: replacing ? (had.replacement ?? { assets: core.replaces.map((tag) => ({ tag, name: unitName })), costs: 'project', money: 'organization', date: core.finish }) : null,
    }, rules.scope, fin);
}
