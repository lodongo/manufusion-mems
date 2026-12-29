/**
 * People, core settings and lists of a project before its business case. No database access: shared by server and screens.
 *
 * The all projects manager names the project manager, who names the sponsor. One of the two sets the core settings and the
 * other certifies them. The project manager plans the team, the sponsor picks the people, they accept, then their managers.
 */
import { AREAS } from './roleCatalog';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Obj[]) : []);
const txt = (v: unknown, n = 400) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
const fail = (m: string): never => { throw new Error(m); };
const whole = (v: unknown, lo: number, hi: number, d: number) => { const n = Number(v); return v === '' || v === null || v === undefined || !Number.isFinite(n) ? d : Math.max(lo, Math.min(hi, Math.round(n))); };

// ----- Lists people choose from -----

export interface Item { code: string; label: string; active: boolean }
export type ListKey = 'drivers' | 'benefits' | 'risks' | 'responses' | 'assumptions' | 'limits' | 'after' | 'techSite' | 'techUtilities' | 'techPermits' | 'techSafety' | 'techOperation' | 'techConditions';
export const LIST_LABEL: Record<ListKey, string> = { drivers: 'Reasons for a project', benefits: 'Benefits', risks: 'Risks', responses: 'Answers to a risk', assumptions: 'Assumptions', limits: 'Limits to respect', after: 'Afterwards', techSite: 'Technical: site and layout', techUtilities: 'Technical: utilities', techPermits: 'Technical: standards and permits', techSafety: 'Technical: safety and environment', techOperation: 'Technical: effect on operation', techConditions: 'Technical: conditions' };
const L = (...x: Array<[string, string]>): Item[] => x.map(([code, label]) => ({ code, label, active: true }));
export const DEFAULT_LISTS: Record<ListKey, Item[]> = {
    drivers: L(['OLD', 'Equipment at the end of its life'], ['CAP', 'More capacity is needed'], ['DOWN', 'Too many stops or breakdowns'], ['QUAL', 'Product quality or food safety'], ['SAFE', 'Danger to people'], ['LAW', 'Law, permit or audit finding'], ['ENV', 'Emissions, waste or water'], ['COST', 'Running costs are too high'], ['CUST', 'Customer or market demand'], ['DIG', 'Data, control or old software']),
    benefits: L(['OUT', 'More output'], ['SAVE', 'Lower running cost'], ['ENER', 'Less energy or water'], ['WASTE', 'Less waste or rework'], ['UP', 'Fewer stops'], ['SAFE', 'Fewer injuries'], ['QUAL', 'Fewer complaints or defects'], ['TIME', 'Faster work'], ['SELL', 'New sales'], ['RULE', 'Legal duty met'], ['PEOPLE', 'Better working conditions']),
    risks: L(['LATE', 'Late delivery or customs'], ['PRICE', 'Prices or exchange rate rise'], ['SITE', 'Site or ground not as expected'], ['UTIL', 'Not enough power, water or air'], ['STOP', 'Production stops longer than planned'], ['SAFE', 'Accident during the works'], ['PERM', 'Permit late or refused'], ['PERF', 'It does not reach its performance'], ['SUPP', 'Supplier fails or has no local service'], ['SKILL', 'People not trained in time'], ['CYBER', 'Data or control system attack'], ['MONEY', 'Funding late or withdrawn'], ['ENV', 'Harm to the environment']),
    responses: L(['AVOID', 'Avoid: change the plan'], ['REDUCE', 'Reduce: act before it happens'], ['SHARE', 'Share: contract, insurance or partner'], ['ACCEPT', 'Accept: keep money or time aside']),
    assumptions: L(['DEMAND', 'Demand stays as forecast'], ['RATE', 'Exchange rate stays near the budget rate'], ['PEOPLE', 'Our people are free on the planned dates'], ['UTIL', 'Utilities are enough'], ['SPACE', 'The space is free on time'], ['PERMIT', 'Permits come within the usual time'], ['PRICE', 'Quoted prices hold until the order']),
    limits: L(['STOP', 'Works only in planned stops'], ['BUDGET', 'The budget cannot grow'], ['DATE', 'The finish date cannot move'], ['SPACE', 'Existing building only'], ['LAW', 'Permits needed before the works'], ['BRAND', 'Must match our present equipment'], ['LOCAL', 'Local service must be available']),
    after: L(['OWN', 'Our maintenance team'], ['CONTRACT', 'Service contract with the supplier'], ['MIX', 'Our team, with the supplier for major work'], ['PARTNER', 'The owner or partner maintains it']),
    techSite: L(['OK', 'Assessed and available'], ['CLEAR', 'Space to be cleared first'], ['CHANGE', 'Layout has to change'], ['FLOOR', 'Floor or foundation to strengthen'], ['ACCESS', 'Access for delivery and lifting is limited'], ['BUILD', 'Building work is needed'], ['SURVEY', 'Site survey still to be done'], ['NONE', 'No site needed']),
    techUtilities: L(['OK', 'Assessed and enough'], ['POWER', 'More electrical power needed'], ['WATER', 'More water or treatment needed'], ['AIR', 'More compressed air needed'], ['STEAM', 'More steam or heat needed'], ['COOL', 'More cooling needed'], ['DRAIN', 'Drainage or waste water to extend'], ['DATA', 'Data network to extend'], ['CHECK', 'Load check still to be done'], ['NONE', 'No utilities needed']),
    techPermits: L(['OK', 'All in place'], ['BUILD', 'Building permit needed'], ['ENV', 'Environmental permit needed'], ['PRESS', 'Pressure or lifting inspection needed'], ['ELEC', 'Electrical certificate needed'], ['PRODUCT', 'Product or food safety standard applies'], ['MACHINE', 'Machine safety standard applies'], ['FOLLOW', 'To be followed up'], ['NONE', 'None needed']),
    techSafety: L(['OK', 'Assessed, no new danger'], ['GUARD', 'Guards and stops needed'], ['ISOLATE', 'Isolation points needed'], ['NOISE', 'Noise to control'], ['DUST', 'Dust, fumes or chemicals to control'], ['FIRE', 'Fire protection to extend'], ['WASTE', 'Waste or emissions to manage'], ['HEIGHT', 'Work at height or lifting'], ['STUDY', 'Risk study still to be done']),
    techOperation: L(['NONE', 'No stop of production'], ['PLANNED', 'Works in a planned stop'], ['STOP', 'Production stops during the works'], ['TRAIN', 'Operators need training'], ['SKILL', 'Maintenance needs new skills'], ['SPARES', 'New spare parts to keep'], ['PEOPLE', 'More people needed'], ['LESS', 'Less work for operators'], ['PLAN', 'Maintenance plan to change']),
    techConditions: L(['PERMIT', 'Permits before the works'], ['UTIL', 'Utilities extended first'], ['SITE', 'Site prepared first'], ['STUDY', 'Risk study closed first'], ['TRIAL', 'Trial or factory test passed'], ['TRAIN', 'People trained before the start'], ['STOP', 'Only in a planned stop'], ['SUPPORT', 'Local service agreed']),
};
export const readList = (raw: unknown, d: Item[], what: string): Item[] => {
    if (!Array.isArray(raw)) return d;
    const seen = new Set<string>(), out = arr(raw).slice(0, 60).map((x, i) => { const label = txt(x.label, 90), code = txt(x.code, 10).toUpperCase().replace(/[^A-Z0-9]/g, '') || `X${i + 1}`; if (label.length < 3) fail(`${what}: give every line a name.`); if (seen.has(code)) fail(`${what}: ${label} has a code that is used twice.`); seen.add(code); return { code, label, active: x.active !== false }; });
    if (!out.some((x) => x.active)) fail(`${what}: keep at least one line in use.`);
    return out;
};
export const labelIn = (l: Item[], code: string) => l.find((x) => x.code === code)?.label ?? code;

// ----- Team roles -----

export interface TeamRole { code: string; label: string; weight: number; /** Cost of a day, shown and never charged. */ day: number; active: boolean }
export const DEFAULT_ROLES: TeamRole[] = [['PROD', 'Production and use', 3], ['MAINT', 'Maintenance', 3], ['ENG', 'Engineering and design', 3], ['SAFE', 'Safety and environment', 3], ['QUAL', 'Quality', 2], ['PROC', 'Procurement', 2], ['FIN', 'Finance', 2], ['ASSET', 'Asset management', 2], ['IT', 'IT and automation', 2], ['PLAN', 'Planning', 1], ['HR', 'People and training', 1], ['LEGAL', 'Legal', 1]].map(([code, label, weight]) => ({ code: code as string, label: label as string, weight: weight as number, day: 0, active: true }));
/** Every work area of the universal roles, with the weight of its vote. The first twelve weigh as above, the others 1. */
export const TEAM_AREAS: TeamRole[] = Object.entries(AREAS).map(([code, label]) => DEFAULT_ROLES.find((x) => x.code === code) ?? { code, label, weight: 1, day: 0, active: true });
export type SizeKey = 'small' | 'medium' | 'large';
/** Who is usually needed for each kind of project. */
export const KIND_ROLES: Record<string, string[]> = { equipment: ['PROD', 'MAINT', 'ENG', 'SAFE'], replace: ['PROD', 'MAINT', 'ENG', 'ASSET'], building: ['ENG', 'SAFE', 'MAINT', 'PROD'], safety: ['SAFE', 'PROD', 'MAINT'], digital: ['IT', 'PROD', 'FIN'], product: ['PROD', 'QUAL', 'PLAN', 'PROC'], energy: ['ENG', 'MAINT', 'SAFE'], improve: ['PROD', 'QUAL'] };
/** The usual scope of each kind, ticked at the start. */
export const KIND_SCOPE: Record<string, string[]> = {
    equipment: ['DE2', 'SL1', 'SL3', 'SL4', 'SL5', 'SL6', 'SL7', 'SI1', 'SI2', 'SI3', 'SI6', 'SH1', 'SH2', 'SH3', 'SH4', 'SH5'], replace: ['DE2', 'SL1', 'SL3', 'SL4', 'SL5', 'SL6', 'SL7', 'SI2', 'SI3', 'SI6', 'SI7', 'SH1', 'SH2', 'SH3', 'SH4', 'SH5'], building: ['DE1', 'DE2', 'DE3', 'DE4', 'SL2', 'SI1', 'SI2', 'SI6', 'SH1', 'SH4', 'SH5'],
    safety: ['DE1', 'SL1', 'SI3', 'SI6', 'SH1', 'SH3', 'SH4'], digital: ['DE2', 'SI4', 'SI5', 'SH1', 'SH3', 'SH4', 'SH5'], product: ['DE1', 'SL1', 'SL2', 'SI3', 'SH1', 'SH2', 'SH3'], energy: ['DE1', 'DE2', 'SL1', 'SI2', 'SI3', 'SH1', 'SH2', 'SH4', 'SH5'], improve: ['DE1', 'SL2', 'SI3', 'SH3'],
};
export const KIND_DRIVERS: Record<string, string[]> = { equipment: ['CAP'], replace: ['OLD', 'DOWN'], building: ['CAP'], safety: ['SAFE'], digital: ['DIG'], product: ['CUST'], energy: ['ENV', 'COST'], improve: ['COST'] };
export const KIND_BENEFITS: Record<string, string[]> = { equipment: ['OUT'], replace: ['UP', 'SAVE'], building: ['OUT'], safety: ['SAFE'], digital: ['TIME'], product: ['SELL'], energy: ['ENER'], improve: ['WASTE'] };
export const KIND_RISKS: Record<string, string[]> = { equipment: ['LATE', 'PRICE', 'UTIL', 'PERF'], replace: ['LATE', 'STOP', 'PERF'], building: ['SITE', 'PERM', 'SAFE', 'PRICE'], safety: ['SAFE', 'PERM'], digital: ['CYBER', 'SKILL', 'SUPP'], product: ['PERF', 'SUPP', 'SKILL'], energy: ['PERF', 'PRICE', 'ENV'], improve: ['SKILL', 'STOP'] };

// ----- Rules of the organization -----

export interface Lead { nodeId: string; positionCode: string }
export type Evaluate = 'joint' | 'individual';
export interface TeamRules { leads: Lead[]; allowSkip: boolean; answerDays: number; minTeam: { small: number; medium: number; large: number }; evaluate: Evaluate; passMark: number; quotesBy: 'procurement' | 'team'; minQuotes: number; sponsorCostPct: number; sponsorDays: number; roles: TeamRole[]; /** Work areas that a team must have, by kind and size of project. */ must: Record<string, Record<SizeKey, string[]>>; lists: Record<ListKey, Item[]> }
const DEFAULT_MUST: Record<string, Record<SizeKey, string[]>> = Object.fromEntries(Object.entries(KIND_ROLES).map(([k, l]) => [k, { small: l.slice(0, 1), medium: l.slice(0, 3), large: l }]));
export const DEFAULT_TEAM: TeamRules = { leads: [], allowSkip: false, answerDays: 3, minTeam: { small: 1, medium: 3, large: 5 }, evaluate: 'individual', passMark: 60, quotesBy: 'procurement', minQuotes: 2, sponsorCostPct: 5, sponsorDays: 14, roles: TEAM_AREAS, must: DEFAULT_MUST, lists: DEFAULT_LISTS };
export function readTeamRules(raw: unknown): TeamRules {
    const o = obj(raw), D = DEFAULT_TEAM, m = obj(o.minTeam), l = obj(o.lists), nodes = new Set<string>();
    const set = new Map(arr(o.roles).map((x) => [txt(x.code, 10), x])), roles = TEAM_AREAS.map((a): TeamRole => { const x = set.get(a.code); return x ? { ...a, weight: whole(x.weight, 1, 5, a.weight), day: Math.max(0, Number(x.day) || 0), active: x.active !== false } : a; });
    if (!roles.some((x) => x.active)) fail('Keep at least one work area in use.');
    const minTeam = { small: whole(m.small, 1, 20, D.minTeam.small), medium: whole(m.medium, 1, 20, D.minTeam.medium), large: whole(m.large, 1, 20, D.minTeam.large) };
    if (minTeam.medium < minTeam.small || minTeam.large < minTeam.medium) fail('Larger projects need at least as many people as smaller ones.');
    const inUse = new Set(roles.filter((x) => x.active).map((x) => x.code)), given = obj(o.must), must = Object.fromEntries(Object.entries(DEFAULT_MUST).map(([k, d]) => { const g = obj(given[k]), one = (z: SizeKey) => (Array.isArray(g[z]) ? Array.from(new Set((g[z] as unknown[]).map((x) => txt(x, 10)))) : d[z]).filter((x) => inUse.has(x)).slice(0, 12); return [k, { small: one('small'), medium: one('medium'), large: one('large') }]; }));
    return {
        must, leads: arr(o.leads).slice(0, 100).map((x) => ({ nodeId: txt(x.nodeId, 120), positionCode: txt(x.positionCode, 40) })).filter((x) => x.nodeId && x.positionCode && !nodes.has(x.nodeId) && !!nodes.add(x.nodeId)), allowSkip: o.allowSkip === true, answerDays: whole(o.answerDays, 1, 30, D.answerDays), minTeam, evaluate: o.evaluate === 'joint' ? 'joint' : 'individual', passMark: whole(o.passMark, 1, 100, D.passMark),
        quotesBy: o.quotesBy === 'team' ? 'team' : 'procurement', minQuotes: whole(o.minQuotes, 1, 9, D.minQuotes), sponsorCostPct: Math.max(0, Math.min(25, Number(o.sponsorCostPct ?? D.sponsorCostPct) || 0)), sponsorDays: whole(o.sponsorDays, 0, 365, D.sponsorDays), roles,
        lists: Object.fromEntries((Object.keys(DEFAULT_LISTS) as ListKey[]).map((k) => [k, readList(l[k], D.lists[k], LIST_LABEL[k])])) as Record<ListKey, Item[]>,
    };
}

// ----- Core settings of one project -----

export type EstimateClass = 1 | 2 | 3 | 4 | 5;
export const ESTIMATE: Record<EstimateClass, { label: string; range: string; reserve: number }> = { 5: { label: 'First idea', range: '50% under to 100% over', reserve: 30 }, 4: { label: 'Study', range: '30% under to 50% over', reserve: 20 }, 3: { label: 'Budget', range: '20% under to 30% over', reserve: 15 }, 2: { label: 'Bids in hand', range: '15% under to 20% over', reserve: 10 }, 1: { label: 'Firm prices', range: '10% under to 15% over', reserve: 5 } };
export interface Core { evaluate: Evaluate; quotesBy: 'procurement' | 'team'; minQuotes: number; estimate: EstimateClass; reservePct: number; method: string; start: string; finish: string; life: number; models: string[]; replaces: string[]; sponsorCostPct: number; sponsorDays: number }
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export function readCore(raw: unknown, r: TeamRules, d: { method: string; models: string[]; replaces: string[] }): Core {
    const o = obj(raw), e = (Number.isInteger(Number(o.estimate)) && Number(o.estimate) >= 1 && Number(o.estimate) <= 5 ? Number(o.estimate) : 4) as EstimateClass, list = (v: unknown) => (Array.isArray(v) ? Array.from(new Set(v.map((x) => txt(x, 20)))) : null);
    return {
        evaluate: o.evaluate === 'joint' || o.evaluate === 'individual' ? o.evaluate : r.evaluate, quotesBy: o.quotesBy === 'team' || o.quotesBy === 'procurement' ? o.quotesBy : r.quotesBy, minQuotes: whole(o.minQuotes, 1, 9, r.minQuotes), estimate: e, reservePct: Math.max(0, Math.min(50, Number(o.reservePct ?? ESTIMATE[e].reserve) || 0)), method: ['phases', 'sprints', 'mix'].includes(txt(o.method)) ? txt(o.method) : d.method,
        start: DATE.test(txt(o.start)) ? txt(o.start) : '', finish: DATE.test(txt(o.finish)) ? txt(o.finish) : '', life: whole(o.life, 1, 60, 10), models: (list(o.models) ?? d.models).filter((x) => d.models.includes(x)), replaces: (list(o.replaces) ?? d.replaces).filter((x) => /^AST-\d{6}$/.test(x)).slice(0, 20),
        // A project may be stricter than the organization, never looser.
        sponsorCostPct: Math.min(r.sponsorCostPct, Math.max(0, Number(o.sponsorCostPct ?? r.sponsorCostPct) || 0)), sponsorDays: Math.min(r.sponsorDays, whole(o.sponsorDays, 0, 365, r.sponsorDays)),
    };
}
export function coreGaps(c: Core, replacement: boolean): string[] {
    const out: string[] = [];
    if (!c.start || !c.finish || c.finish <= c.start) out.push('A start and a later finish');
    if (!c.models.length) out.push('At least one funding model to compare');
    if (replacement && !c.replaces.length) out.push('The asset that is replaced');
    return out;
}

// ----- The team -----

export interface Need { id: string; role: string; nodeId: string; /** The job role of the organization, ROL_. */ position?: string; count: number; days: number }
export type Answer = 'asked' | 'accepted' | 'declined';
export interface Member { needId: string; role: string; nodeId: string; uid: string; name: string; status: Answer; askedAt: string; at: string; manager: { status: Answer; uids: string[]; title: string; upUids: string[]; upTitle: string; askedAt: string; by: string; byName: string; at: string } }
export function readNeeds(raw: unknown, r: TeamRules): Need[] {
    const known = new Set(r.roles.filter((x) => x.active).map((x) => x.code));
    return arr(raw).slice(0, 30).map((x, i) => ({ id: `T${i + 1}`, role: txt(x.role, 10), nodeId: txt(x.nodeId, 120), position: /^ROL_\w{1,12}$/.test(txt(x.position, 16)) ? txt(x.position, 16) : '', count: whole(x.count, 1, 10, 1), days: whole(x.days, 0, 400, 5) })).filter((x) => known.has(x.role) && x.nodeId);
}
/** Compulsory work areas that no line of the plan covers. */
export const missingAreas = (needs: Array<Pick<Need, 'role'>>, r: TeamRules, kind: string, size: string) => mustAreas(r, kind, size).filter((a) => !needs.some((n) => n.role === a));
export const mustAreas = (r: TeamRules, kind: string, size: string) => (r.must[kind] ?? r.must.equipment)?.[(size || 'small') as SizeKey] ?? [];
export const teamSize = (n: Need[]) => n.reduce((s, x) => s + x.count, 0);
const late = (since: string, days: number, now: string) => !!since && Date.parse(now) - Date.parse(since) >= days * 86_400_000;
export const complete = (m: Member) => m.status === 'accepted' && m.manager.status === 'accepted';
export const allIn = (needs: Need[], team: Member[]) => needs.length > 0 && needs.every((n) => team.filter((m) => m.needId === n.id && complete(m)).length >= n.count);
/** Places of the plan without a person, or whose person declined. */
export const openPlaces = (needs: Need[], team: Member[]) => needs.map((n) => ({ need: n, open: Math.max(0, n.count - team.filter((m) => m.needId === n.id && m.status !== 'declined' && m.manager.status !== 'declined').length) })).filter((x) => x.open > 0);
/** Who answers now for one person: the person, then the manager. After the set days the next level up answers. */
export function answers(m: Member, days: number, now: string): { who: 'member' | 'manager' | null; uids: string[]; title: string; late: boolean } {
    if (m.status === 'declined' || m.manager.status === 'declined' || complete(m)) return { who: null, uids: [], title: '', late: false };
    if (m.status === 'asked') { const l = late(m.askedAt, days, now); return { who: 'member', uids: l ? [m.uid, ...m.manager.uids] : [m.uid], title: m.name, late: l }; }
    const l = late(m.manager.askedAt || m.at, days, now), up = l && m.manager.upUids.length > 0;
    return { who: 'manager', uids: up ? [...m.manager.uids, ...m.manager.upUids] : m.manager.uids, title: up ? m.manager.upTitle : m.manager.title, late: l };
}
export const ownTime = (needs: Need[], roles: TeamRole[]) => Math.round(needs.reduce((s, n) => s + n.count * n.days * (roles.find((r) => r.code === n.role)?.day ?? 0), 0) * 100) / 100;

// ----- How the team judges the business case -----

export const QUESTIONS = [['need', 'The need is real and well described'], ['scope', 'The scope is complete and clear'], ['tech', 'It will work here: site, utilities, standards'], ['safety', 'Safety, law and environment are covered'], ['cost', 'Costs and dates are believable'], ['value', 'The benefits are worth the money'], ['run', 'We can run and maintain it']] as const;
export interface Judgement { uid: string; name: string; role: string; weight: number; marks: Record<string, number>; note: string; at: string }
export function cleanJudgement(raw: unknown): Record<string, number> { const o = obj(raw), out: Record<string, number> = {}; for (const [k, label] of QUESTIONS) { const v = Number(o[k]); if (!Number.isInteger(v) || v < 1 || v > 5) fail(`${label}: score it 1 to 5.`); out[k] = v; } return out; }
export const judgePct = (m: Record<string, number>) => Math.round((QUESTIONS.reduce((s, [k]) => s + (Number(m[k]) || 0), 0) / (QUESTIONS.length * 5)) * 10000) / 100;
/** Average of all scores, each with the weight of the role. */
export const teamPct = (l: Array<Pick<Judgement, 'marks' | 'weight'>>) => { const w = l.reduce((s, x) => s + x.weight, 0); return w ? Math.round((l.reduce((s, x) => s + judgePct(x.marks) * x.weight, 0) / w) * 100) / 100 : null; };
