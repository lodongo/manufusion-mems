/**
 * The plan of a project: phases, the milestones of each phase, the activities of each milestone and the purchase lines. No database access: shared by
 * the server and the screens, so both work out the same money and dates.
 *
 *   phase               has a name, dates and a person responsible; phases may overlap
 *   milestone           a step to reach in one phase (RFP, PO approval, handover), never with money
 *   activity            the work under a milestone
 *   purchase line       an asset, material or service in a procurement category, on one activity
 *
 * Money is only on purchase lines. Each activity has one money entry (`costs`), worked out from its lines: purchases, budget lines
 * and dashboards know it by its number.
 *
 * The steps of a purchase are never typed here. They are read from the purchase itself.
 */
import { attrsOf, entryOf, type CheckKey, type ItemKind, type Lists, type BuyStep } from './projectItems';
import { costLines, inOrder, laborTarget, lineTaxMoney, readScope, readWorkSetup, scopeBreakdown, scopeLineMoney, scopeTotal, type ProjectWorkSetup, type ScopeDetails, type ScopeLine } from './projectScopes';
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Obj[]) : []);
const txt = (v: unknown, n = 200) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const pos = (v: unknown, max = 1e13) => { const n = Number(v); return Number.isFinite(n) ? r2(Math.max(0, Math.min(max, n))) : 0; };
const qtyOf = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? Math.round(Math.max(0, Math.min(1e12, n)) * 1000) / 1000 : 0; };
const pctOf = (v: unknown) => Math.round(Math.max(0, Math.min(100, Number(v) || 0)) * 100) / 100;
const count = (v: unknown) => Math.max(0, Math.min(7300, Math.round(Number(v) || 0)));
const sum = (l: number[]) => r2(l.reduce((a, b) => a + b, 0));
const DATE = /^\d{4}-\d{2}-\d{2}$/, DAY = 86_400_000;
const date = (v: unknown) => { const d = txt(v, 10); return DATE.test(d) && !Number.isNaN(Date.parse(d)) ? d : ''; };
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + Math.round(n) * DAY).toISOString().slice(0, 10);
/** Days from the first to the last day, both counted. */
export const days = (a: string, b: string) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / DAY) + 1 : 0);
export const same = (a: number, b: number) => Math.abs(a - b) < 0.005;

export type Answer = 'none' | 'asked' | 'accepted' | 'declined';
export interface Owner { uid: string; name: string; status: Answer; askedAt: string; at: string; manager: { uids: string[]; title: string; status: Answer; byName: string; at: string }; note: string }
export interface Phase { id: string; name: string; note: string; start: string; end: string; owner: Owner | null; /** Money by budget year. Empty follows the dates. */ years: Record<string, number>; yearsTyped: boolean; status: 'open' | 'closing' | 'closed'; closing: { by: string; byName: string; at: string; note: string } | null; closedAt: string; closedByName: string }
export interface Part { phase: string; pct: number; amount: number; start: string; end: string; /** Share of the phase progress, when the lead sets it. */ weight: number | null; /** Typed only when the milestone has no activities. */ progress: number }
export interface Cost { id: string; /** The activity this money belongs to. Worked out, never typed. */ activity?: string; /** The number the purchases and registers know it by. */ wbs: string; category: string; code: string; name: string; note: string; total: number; how: 'pct' | 'amount'; parts: Part[]; must: boolean }
export interface Control { /** Days it takes when it has no activity. */ days?: number; id: string; phase: string; category: string; code: string; name: string; step: BuyStep | ''; check: CheckKey | ''; date: string; must: boolean; done: { at: string; byName: string; note: string } | null }
export interface ActPart { phase: string; start: string; end: string; amount: number; progress: number }
export interface Activity { /** The confirmed scope and step it was added for. */ auto?: string; days?: number; /** It may run alongside the activity before it. */ overlap?: boolean; id: string; milestone: string; code: string; name: string; note: string; owner: { uid: string; name: string } | null; after: string[]; parts: ActPart[] }
export interface ItemPart { phase: string; qty: number }
export interface Split { /** The money entry of an activity. */ on: string; pct: number; /** Typed when the share is an amount; the percentage is then worked out. */ amount?: number }
export interface PlanItem { /** Which activities carry its cost, by percentage. */ split?: Split[]; /** Optional detailed estimate. The original estimate remains intact until deliberately replaced. */ scope?: ScopeDetails; id: string; kind: ItemKind; category: string; categoryName: string; subcategory: string; subcategoryName: string; milestone: string; name: string; note: string; uom: string; unit: string; price: number; parts: ItemPart[]; /** The scope line it came from. */ line: string; /** No group of the lists fits: what is asked for. */ ask: string; /** Not needed any more: its cost is out of the plan, the scope and its history stay. */ off?: ScopeOff }
export interface ScopeOff { reason: string; by: string; byName: string; at: string }
export interface Plan { /** Dates follow the sequence and the durations. */ sequenced?: boolean; workSetup?: ProjectWorkSetup; rev: number; phases: Phase[]; costs: Cost[]; controls: Control[]; activities: Activity[]; items: PlanItem[] }
export const EMPTY: Plan = { rev: 0, phases: [], costs: [], controls: [], activities: [], items: [] };
export const MAX = { phases: 12, costs: 600, controls: 200, activities: 600, items: 600 };

// ----- Money -----

/** Shares an amount by percentage. The last part takes what rounding leaves, so the parts always add up. */
export function sharePct(total: number, pcts: number[]): number[] {
    const full = Math.abs(pcts.reduce((a, b) => a + b, 0) - 100) < 0.005; let left = r2(total);
    const last = pcts.reduce((l, p, i) => (p > 0 ? i : l), -1);
    return pcts.map((p, i) => { const v = full && i === last ? r2(left) : r2((total * p) / 100); left = r2(left - v); return v; });
}
/** The money of a milestone, worked out again from how it was entered. */
export function settleCost(c: Cost): Cost {
    const parts = c.parts.map((p) => ({ ...p }));
    if (c.how === 'pct') sharePct(c.total, parts.map((p) => p.pct)).forEach((v, i) => { parts[i].amount = v; });
    else { const shares = parts.map((p) => (c.total > 0 ? Math.round((p.amount / c.total) * 10000) / 100 : 0)); parts.forEach((p, i) => { p.pct = shares[i]; }); }
    return { ...c, parts };
}
/** What is still to be placed: above zero is missing, below zero is too much. */
export const unplaced = (c: Cost) => (c.how === 'pct' ? (c.parts.length === 0 || Math.abs(c.parts.reduce((s, p) => s + p.pct, 0) - 100) >= 0.005 ? r2(c.total * (1 - c.parts.reduce((s, p) => s + p.pct, 0) / 100)) : 0) : r2(c.total - sum(c.parts.map((p) => p.amount))));
export const planTotal = (p: Plan) => sum(p.costs.map((c) => c.total));
export const phaseMoney = (p: Plan, phase: string) => sum(p.costs.flatMap((c) => c.parts.filter((x) => x.phase === phase).map((x) => x.amount)));
export const partOf = (c: Cost | undefined, phase: string) => c?.parts.find((x) => x.phase === phase);
export const itemQty = (i: PlanItem) => i.parts.reduce((s, x) => s + x.qty, 0);
export const itemMoney = (i: PlanItem, phase?: string) => {
    if (i.off) return 0;
    if (i.scope?.estimate !== 'detailed') return sum(i.parts.filter((x) => !phase || x.phase === phase).map((x) => r2(x.qty * i.price)));
    const total = scopeTotal(i.scope), qty = itemQty(i);
    return !phase ? total : qty > 0 ? r2(total * i.parts.filter((x) => x.phase === phase).reduce((s, x) => s + x.qty, 0) / qty) : 0;
};
/** The cost inputs of a scope; activity allocation and progress are deliberately excluded. */
/** The key before attributes had one order. Only to recognise what was signed with it. */
export const oldBudgetKey = (i: PlanItem) => JSON.stringify([i.price, itemQty(i), i.scope ?? null, ...(i.off ? ['off'] : [])]);
export const scopeBudgetKey = (i: PlanItem) => oldBudgetKey(i.scope ? { ...i, scope: { ...i.scope, lines: i.scope.lines.map((l) => ({ ...l, attributes: inOrder(l.attributes ?? {}) })) } } : i);
/** What a scope costs, also when it is disabled. */
export const fullMoney = (i: PlanItem) => itemMoney({ ...i, off: undefined });
/** The estimate a scope started with, before its lines were written. */
export const firstMoney = (i: PlanItem) => itemMoney({ ...i, off: undefined, scope: undefined });
export const splitOf = (i: PlanItem): Split[] => (i.split?.length ? i.split : i.milestone ? [{ on: i.milestone, pct: 100 }] : []);
/** What each linked activity carries of a purchase line, to the cent: a typed amount, or a percentage. */
export function sharesIn(i: PlanItem): number[] {
    const l = splitOf(i), total = itemMoney(i); if (i.off) return l.map(() => 0); if (l.every((x) => x.amount === undefined)) return sharePct(total, l.map((x) => x.pct));
    const out = l.map((x) => (x.amount !== undefined ? r2(x.amount) : r2((total * x.pct) / 100))), typed = l.filter((x) => x.amount === undefined).length, off = r2(total - sum(out)), last = l.reduce((k, x, n) => (x.amount === undefined ? n : k), -1);
    if (last >= 0 && off && Math.abs(off) <= 0.005 * typed + 0.005) out[last] = r2(out[last] + off);
    return out;
}
export function itemOn(i: PlanItem, on: string): number { const k = splitOf(i).findIndex((x) => x.on === on); return k < 0 ? 0 : sharesIn(i)[k]; }
/** Money of a purchase line no activity carries yet; below zero is too much. */
export const leftOf = (i: PlanItem) => r2(itemMoney(i) - sum(sharesIn(i)));
export const attached = (i: PlanItem) => { const total = itemMoney(i); return splitOf(i).every((x) => x.amount === undefined) || !(total > 0) ? r2(splitOf(i).reduce((s, x) => s + x.pct, 0)) : r2((sum(sharesIn(i)) / total) * 100); };
export const linked = (i: PlanItem) => !!i.off || (itemMoney(i) > 0 ? same(leftOf(i), 0) : same(attached(i), 100));
export const placed = (i: PlanItem) => !i.off && !!i.milestone && (i.scope?.estimate === 'detailed' ? i.scope.lines.some((l) => !!l.category && !!l.subcategory) : !!i.category && !!i.subcategory && !i.ask);
/** Purchasable lines of the chosen estimate. Included costs are not bought twice. */
export function scopePurchases(i: PlanItem): Array<{ line: string; kind: ItemKind; category: string; subcategory: string; name: string; note: string; qty: number; uom: string; budget: number; familyCode: string; itemCode: string; materialId: string; materialName: string; attributes: Record<string, unknown>; relevant?: string[]; entryGaps: string[] }> {
    if (i.off) return [];
    if (i.scope?.estimate !== 'detailed') return i.category && i.subcategory && !i.ask ? [{ line: '', kind: i.kind, category: i.category, subcategory: i.subcategory, name: i.name, note: i.note, qty: itemQty(i), uom: i.uom, budget: itemMoney(i), familyCode: '', itemCode: '', materialId: '', materialName: '', attributes: {}, entryGaps: [] }] : [];
    const lines = i.scope.lines;
    // A linked labor estimate is part of its requirement, not a second purchase line. Previously saved unlinked labor remains visible as its own line until it is attached.
    const roots = lines.filter((l) => l.kind !== 'labor' || !laborTarget(l, lines));
    const net = roots.map((l) => {
        const attachedLabor = l.kind === 'labor' ? 0 : sum(lines.filter((a) => a.kind === 'labor' && a.parentId === l.id).map((a) => scopeLineMoney(a, lines)));
        return r2(scopeLineMoney(l, lines) + attachedLabor);
    });
    const subtotal = sum(net), own = (l: ScopeLine) => r2(lineTaxMoney(l, lines) + (l.kind === 'labor' ? 0 : sum(lines.filter((a) => a.kind === 'labor' && a.parentId === l.id).map((a) => lineTaxMoney(a, lines))))), tax = r2(scopeBreakdown(i.scope).taxes - sum(roots.map(own))), taxShares = subtotal > 0 ? sharePct(tax, net.map((x) => x * 100 / subtotal)) : roots.map(() => 0);
    return roots.flatMap((l: ScopeLine, n) => { const budget = r2(net[n] + taxShares[n] + own(l)); if (!l.category || !l.subcategory || !(budget > 0)) return []; const labor = lines.filter((a) => a.kind === 'labor' && a.parentId === l.id); return [{ line: l.id, kind: l.kind === 'labor' ? 'service' : l.kind, category: l.category, subcategory: l.subcategory, name: l.name, note: [l.note, ...l.extraAttributes.filter((a) => a.name && a.value).map((a) => `${a.name}: ${a.value}${a.unit ? ` ${a.unit}` : ''}`), ...labor.flatMap(costLines).map((a) => `Labor: ${a.specialization || a.name}${a.mode === 'hours' ? ` (${a.normalHours} normal, ${a.overtimeHours} overtime, ${a.doubleHours} double overtime hours)` : ''}`)].filter(Boolean).join('\n').slice(0, 2000), qty: l.mode === 'fixed' ? l.quantity : 1, uom: l.unit, budget, familyCode: l.familyCode, itemCode: l.itemCode, materialId: l.materialId, materialName: l.materialName, attributes: l.attributes, ...(l.relevant ? { relevant: l.relevant } : {}), entryGaps: l.entryGaps }]; });
}

const yearOf = (d: string, m: number) => (Number(d.slice(5, 7)) >= m ? Number(d.slice(0, 4)) : Number(d.slice(0, 4)) - 1);
const yearEnd = (fy: number, m: number) => addDays(`${fy + 1}-${String(m).padStart(2, '0')}-01`, -1);
/** The money of a phase by budget year: each milestone over its own days. Adds up to the phase, to the cent. */
export function suggestYears(p: Plan, ph: Phase, startMonth: number): Record<string, number> {
    const out: Record<string, number> = {}, total = phaseMoney(p, ph.id);
    if (!ph.start || !ph.end || ph.end < ph.start) return out;
    for (const c of p.costs) { const x = partOf(c, ph.id); if (!x?.amount) continue; let from = x.start || ph.start; const to = x.end || ph.end, all = Math.max(1, days(from, to)); for (let i = 0; i < 40 && from <= to; i++) { const fy = yearOf(from, startMonth), stop = yearEnd(fy, startMonth) < to ? yearEnd(fy, startMonth) : to; out[fy] = r2((out[fy] ?? 0) + (x.amount * days(from, stop)) / all); from = addDays(stop, 1); } }
    const keys = Object.keys(out).sort(), off = r2(total - sum(Object.values(out))); if (keys.length && off) out[keys[keys.length - 1]] = r2(out[keys[keys.length - 1]] + off);
    return out;
}
export const yearsOf = (p: Plan, ph: Phase, startMonth: number) => (ph.yearsTyped ? ph.years : suggestYears(p, ph, startMonth));

// ----- Reading what a browser sent or the database holds -----

const who = (v: unknown): Owner | null => { const o = obj(v), uid = txt(o.uid, 128), m = obj(o.manager), st = (x: unknown): Answer => (['asked', 'accepted', 'declined'].includes(String(x)) ? (x as Answer) : 'none'); return uid ? { uid, name: txt(o.name, 120), status: st(o.status), askedAt: txt(o.askedAt, 30), at: txt(o.at, 30), note: txt(o.note, 500), manager: { uids: (Array.isArray(m.uids) ? m.uids : []).map((x) => txt(x, 128)).filter(Boolean).slice(0, 20), title: txt(m.title, 160), status: st(m.status), byName: txt(m.byName, 120), at: txt(m.at, 30) } } : null; };
export function readPlan(raw: unknown): Plan {
    const o = obj(raw), once = <T extends { id: string }>(l: T[]) => { const s = new Set<string>(); return l.filter((x) => x.id && !s.has(x.id) && !!s.add(x.id)); };
    const phases = once(arr(o.phases).slice(0, MAX.phases).map((x): Phase => { const c = obj(x.closing), y = obj(x.years); return { id: /^F\d{1,3}$/.test(txt(x.id)) ? txt(x.id) : '', name: txt(x.name, 90), note: txt(x.note, 600), start: date(x.start), end: date(x.end), owner: who(x.owner), years: Object.fromEntries(Object.entries(y).filter(([k]) => /^\d{4}$/.test(k)).map(([k, v]) => [k, pos(v)])), yearsTyped: x.yearsTyped === true, status: x.status === 'closing' || x.status === 'closed' ? x.status : 'open', closing: txt(c.by, 128) ? { by: txt(c.by, 128), byName: txt(c.byName, 120), at: txt(c.at, 30), note: txt(c.note, 600) } : null, closedAt: txt(x.closedAt, 30), closedByName: txt(x.closedByName, 120) }; })), known = new Set(phases.map((x) => x.id));
    const inPhase = <T extends { phase: string }>(l: T[]) => { const s = new Set<string>(); return l.filter((x) => known.has(x.phase) && !s.has(x.phase) && !!s.add(x.phase)); };
    const costs = once(arr(o.costs).slice(0, MAX.costs).map((x): Cost => settleCost({ id: /^M\d{1,3}$/.test(txt(x.id)) ? txt(x.id) : '', activity: /^T-\d{3}$/.test(txt(x.activity)) ? txt(x.activity) : '', wbs: /^\d{1,3}(\.\d{1,3}){0,3}$/.test(txt(x.wbs, 12)) ? txt(x.wbs, 12) : txt(x.id).slice(1), category: txt(x.category, 12), code: txt(x.code, 12), name: txt(x.name, 120), note: txt(x.note, 1000), total: pos(x.total), how: x.how === 'amount' ? 'amount' : 'pct', must: x.must === true, parts: inPhase(arr(x.parts).map((q): Part => ({ phase: txt(q.phase, 6), pct: pctOf(q.pct), amount: pos(q.amount), start: date(q.start), end: date(q.end), weight: q.weight === null || q.weight === undefined || q.weight === '' ? null : pctOf(q.weight), progress: Math.round(pctOf(q.progress)) }))) })));
    const controls = once(arr(o.controls).slice(0, MAX.controls).map((x): Control => { const d = obj(x.done); return { days: count(x.days), id: /^K\d{1,3}$/.test(txt(x.id)) ? txt(x.id) : '', phase: known.has(txt(x.phase, 6)) ? txt(x.phase, 6) : '', category: txt(x.category, 12), code: txt(x.code, 12), name: txt(x.name, 120), step: txt(x.step, 12) as Control['step'], check: txt(x.check, 16) as Control['check'], date: date(x.date), must: x.must === true, done: txt(d.at, 30) ? { at: txt(d.at, 30), byName: txt(d.byName, 120), note: txt(d.note, 600) } : null }; })).filter((x) => x.phase);
    const marks = new Set([...costs.map((x) => x.id), ...controls.map((x) => x.id)]);
    const activities = once(arr(o.activities).slice(0, MAX.activities).map((x): Activity => { const w = obj(x.owner), money = txt(x.milestone, 6).startsWith('M'); return { days: count(x.days) || Math.max(0, days(date(obj(arr(x.parts)[0]).start), date(obj(arr(x.parts)[0]).end))), overlap: x.overlap === true, ...(/^I\d{1,3}:[a-z]{2,12}$/.test(txt(x.auto)) ? { auto: txt(x.auto) } : {}), id: /^T-\d{3}$/.test(txt(x.id)) ? txt(x.id) : '', milestone: txt(x.milestone, 6), code: txt(x.code, 12), name: txt(x.name, 120), note: txt(x.note, 1000), owner: txt(w.uid, 128) ? { uid: txt(w.uid, 128), name: txt(w.name, 120) } : null, after: (Array.isArray(x.after) ? x.after : []).map((y) => txt(y, 6)).filter(Boolean).slice(0, 20), parts: inPhase(arr(x.parts).map((q): ActPart => ({ phase: txt(q.phase, 6), start: date(q.start), end: date(q.end), amount: money ? pos(q.amount) : 0, progress: Math.round(pctOf(q.progress)) }))) }; })).map((x) => (marks.has(x.milestone) ? x : { ...x, milestone: '' })), acts = new Set(activities.map((x) => x.id));
    for (const a of activities) a.after = a.after.filter((x) => acts.has(x) && x !== a.id);
    const items = once(arr(o.items).slice(0, MAX.items).map((x): PlanItem => ({ id: /^I\d{1,3}$/.test(txt(x.id)) ? txt(x.id) : '', kind: (['asset', 'material', 'service'].includes(txt(x.kind)) ? txt(x.kind) : 'service') as ItemKind, category: txt(x.category, 40), categoryName: txt(x.categoryName, 120), subcategory: txt(x.subcategory, 40), subcategoryName: txt(x.subcategoryName, 120), milestone: costs.some((c) => c.id === txt(x.milestone, 6)) ? txt(x.milestone, 6) : '', name: txt(x.name, 160), note: txt(x.note, 2000), uom: txt(x.uom, 20), unit: txt(x.unit, 40), price: pos(x.price), parts: inPhase(arr(x.parts).map((q): ItemPart => ({ phase: txt(q.phase, 6), qty: qtyOf(q.qty) }))), line: txt(x.line, 12), ask: txt(x.ask, 300), ...(readScope(x.scope) ? { scope: readScope(x.scope) } : {}), ...(x.off && typeof x.off === 'object' ? { off: { reason: txt(obj(x.off).reason, 600), by: txt(obj(x.off).by, 128), byName: txt(obj(x.off).byName, 120), at: txt(obj(x.off).at, 30) } } : {}), split: arr(x.split).slice(0, 20).map((q): Split => ({ on: costs.some((c) => c.id === txt(q.on, 6)) ? txt(q.on, 6) : '', pct: pctOf(q.pct), ...(pos(q.amount) > 0 ? { amount: pos(q.amount) } : {}) })).filter((q, k, l) => q.on && (q.pct > 0 || q.amount !== undefined) && l.findIndex((y) => y.on === q.on) === k) })));
    return rollUp({ rev: Math.max(0, Math.round(Number(o.rev) || 0)), sequenced: o.sequenced === true, ...(readWorkSetup(o.workSetup) ? { workSetup: readWorkSetup(o.workSetup) } : {}), phases: [...phases].sort((a, b) => (a.start || '9').localeCompare(b.start || '9') || a.id.localeCompare(b.id, undefined, { numeric: true })), costs, controls, activities, items });
}
/** The milestone of a phase that work goes under when none was chosen: the execution step where there is one. */
export const homeMark = (controls: Control[], phase: string): string => { const l = controls.filter((k) => k.phase === phase); return (l.find((k) => k.check === 'execution') ?? l.find((k) => !k.step && !k.check) ?? l.find((k) => k.check !== 'closeout') ?? l[0])?.id ?? ''; };

/**
 * Gives every activity its money entry, worked out from its purchase lines. A plan from before, where a milestone carried
 * typed money, is turned into the same shape: that milestone becomes an activity, keeps its number, and money no line
 * explains stays visible as one line that still has to be itemised.
 */
export function rollUp(p: Plan): Plan {
    const activities = p.activities.map((a) => ({ ...a })), items = [...p.items], kept: Cost[] = [], taken = new Set(p.costs.map((c) => c.id));
    for (const c of p.costs) {
        if (c.activity) { if (!kept.some((x) => x.activity === c.activity)) kept.push(c); continue; }
        const q = c.parts[0], phase = q?.phase ?? p.phases[0]?.id ?? '', home = homeMark(p.controls, phase), progress = milestoneProgress(p, c, phase), id = nextId(activities, 'T-', 3);
        for (const a of activities) if (a.milestone === c.id) a.milestone = home;
        activities.push({ id, days: days(q?.start ?? '', q?.end ?? ''), overlap: false, milestone: home, code: '', name: c.name, note: c.note, owner: null, after: [], parts: phase ? [{ phase, start: q?.start ?? '', end: q?.end ?? '', amount: 0, progress }] : [] });
        const rest = r2(c.total - sum(items.map((i) => itemOn(i, c.id))));
        if (rest > 0.005 && phase && items.length < MAX.items) items.push({ id: nextId(items, 'I'), kind: 'service', category: '', categoryName: '', subcategory: '', subcategoryName: '', milestone: c.id, name: `${c.name}, not yet itemised`.slice(0, 160), note: '', uom: '', unit: '', price: rest, parts: [{ phase, qty: 1 }], line: '', ask: '' });
        kept.push({ ...c, activity: id });
    }
    for (const a of activities) if (!kept.some((c) => c.activity === a.id)) {
        let n = Number(a.id.replace(/\D/g, '')) || 1; while (taken.has(`M${n}`)) n = (n % 999) + 1;
        const id = `M${n}`, q = a.parts[0]; taken.add(id);
        kept.push({ id, activity: a.id, wbs: String(n), category: '', code: '', name: a.name, note: '', total: 0, how: 'pct', must: false, parts: q ? [{ phase: q.phase, pct: 100, amount: 0, start: q.start, end: q.end, weight: null, progress: q.progress }] : [] });
    }
    const live = kept.filter((c) => activities.some((a) => a.id === c.activity)), phaseAt = new Map(live.map((c) => [c.id, activities.find((a) => a.id === c.activity)!.parts[0]?.phase ?? '']));
    const lines = items.map((i): PlanItem => {
        const money = itemMoney(i), split = splitOf(i).filter((x) => phaseAt.has(x.on)).map((x) => (x.amount === undefined ? x : { ...x, pct: money > 0 ? pctOf((x.amount / money) * 100) : 0 })), main = split.reduce((b, x) => (x.pct > (b?.pct ?? 0) ? x : b), split[0])?.on ?? '', phase = phaseAt.get(main);
        return { ...i, split, milestone: main, parts: phase ? [{ phase, qty: itemQty(i) }] : i.parts };
    });
    const costs = live.map((c) => {
        const a = activities.find((x) => x.id === c.activity)!, q = a.parts[0], total = sum(lines.map((i) => itemOn(i, c.id)));
        return settleCost({ ...c, name: a.name, total, how: 'pct', parts: q ? [{ phase: q.phase, pct: 100, amount: total, start: q.start, end: q.end, weight: null, progress: q.progress }] : [] });
    });
    return { ...p, costs, activities, items: lines };
}
/**
 * Dates from the sequence. In each phase the milestones follow each other in their order, the activities of a milestone
 * follow each other too, unless one may overlap, and nothing starts before what it comes after has ended. The first
 * activity starts when the phase starts, and a phase with activities ends with its last one. Closed phases and finished
 * work keep their dates. `only` keeps the work to one phase.
 */
export function scheduled(p: Plan, only = ''): Plan {
    if (!p.sequenced) return p;
    const span = new Map<string, { start: string; end: string }>(), dates = new Map<string, { start: string; end: string }>(), marks = new Map<string, string>(), ends = new Map<string, string>(), later = (a: string, b: string) => (a > b ? a : b);
    const phases = p.phases.map((f) => {
        const mine = p.activities.filter((a) => a.parts.some((q) => q.phase === f.id));
        if (!f.start || f.status === 'closed' || (only && only !== f.id)) { for (const a of mine) { const q = a.parts.find((y) => y.phase === f.id)!; span.set(a.id, q); } return f; }
        let cursor = f.start, finish = '';
        const place = (l: Activity[], begin: string) => {
            let prev: { start: string; end: string } | null = null, last = '';
            for (const a of l) {
                const q = a.parts.find((y) => y.phase === f.id)!, waits = a.after.map((id) => span.get(id)?.end ?? '').sort().pop() ?? '';
                const before: { start: string; end: string } | null = prev; let start: string = before ? (a.overlap ? before.start : addDays(before.end, 1)) : begin;
                if (waits && !a.overlap) start = later(start, addDays(waits, 1));
                const at: { start: string; end: string } = q.progress >= 100 && q.start && q.end ? { start: q.start, end: q.end } : { start, end: addDays(start, Math.max(1, a.days || days(q.start, q.end)) - 1) };
                span.set(a.id, at); dates.set(a.id, at); prev = at; last = later(last, at.end);
            }
            return last;
        };
        const own = p.controls.filter((k) => k.phase === f.id);
        for (const k of own) {
            const l = mine.filter((a) => a.milestone === k.id), length = k.days ?? 0;
            const end = l.length ? place(l, cursor) : length ? addDays(cursor, length - 1) : later(ends.get(f.id) ?? '', f.start);
            marks.set(k.id, end); ends.set(f.id, end);
            if (l.length || length) { cursor = addDays(end, 1); finish = later(finish, end); }
        }
        const loose = mine.filter((a) => !own.some((k) => k.id === a.milestone)); if (loose.length) finish = later(finish, place(loose, cursor));
        return mine.length && finish ? { ...f, end: finish } : f;
    });
    return { ...p, phases,
        controls: p.controls.map((k) => (!k.done && marks.has(k.id) ? { ...k, date: marks.get(k.id)! } : k)),
        activities: p.activities.map((a) => (dates.has(a.id) ? { ...a, parts: a.parts.map((q) => ({ ...q, ...dates.get(a.id)! })) } : a)) };
}
/** Whether `a` already waits for `b`, directly or through others, so that the reverse would go round in a circle. */
export function waitsFor(p: Plan, a: string, b: string, seen = new Set<string>()): boolean {
    if (seen.has(a)) return false; seen.add(a);
    return (p.activities.find((x) => x.id === a)?.after ?? []).some((x) => x === b || waitsFor(p, x, b, seen));
}
/** Puts an activity under a milestone, and so in its phase. Without a milestone it waits in the list, with no dates. */
export function mapTo(p: Plan, a: Activity, mark: string): Activity {
    const k = p.controls.find((x) => x.id === mark), f = p.phases.find((x) => x.id === k?.phase), q = a.parts[0]; if (!k || !f) return { ...a, milestone: '', parts: [] };
    return { ...a, milestone: k.id, parts: [{ phase: f.id, amount: 0, progress: q?.progress ?? 0, start: q?.phase === f.id ? q.start : f.start, end: q?.phase === f.id ? q.end : f.start && a.days ? addDays(f.start, a.days - 1) : f.end }] };
}
/** Takes a milestone out of its phase; its activities go back to the list. */
export const unmap = (p: Plan, mark: string): Plan => ({ ...p, controls: p.controls.filter((k) => k.id !== mark), activities: p.activities.map((a) => (a.milestone === mark ? mapTo(p, a, '') : a)) });
/** An own milestone may be placed in a configured category. */
export const ownMark = (name: string, phase: string, id: string, category = ''): Control => ({ id, phase, category, code: '', name, step: '', check: '', date: '', must: false, done: null, days: 0 });

// ----- First to last: the lists over the whole project, and moving one entry in them -----

export const marksInOrder = (p: Plan): Control[] => p.phases.flatMap((f) => p.controls.filter((k) => k.phase === f.id));
export const workInOrder = (p: Plan): Activity[] => { const l = marksInOrder(p).flatMap((k) => p.activities.filter((a) => a.milestone === k.id)); return [...l, ...p.activities.filter((a) => !l.includes(a))]; };
const placeAt = <T>(l: T[], from: number, to: number, x: T): T[] => { const out = l.filter((_, i) => i !== from); out.splice(to, 0, x); return out; };
/** `fixed` says why a phase or an entry cannot change; empty when it can. */
type Fixed = (kind: 'phase' | 'mark' | 'work', id: string) => string;
/** Moves a milestone to another place. Placed among those of another phase, it goes to that phase with its activities. */
export function moveMark(p: Plan, from: number, to: number, fixed: Fixed): Plan | string {
    const l = marksInOrder(p), a = l[from], b = l[to]; if (!a || !b || from === to) return p;
    const no = fixed('phase', a.phase) || fixed('phase', b.phase); if (no) return no;
    if (a.phase === b.phase) return { ...p, controls: placeAt(l, from, to, a) };
    if (fixed('mark', a.id)) return fixed('mark', a.id);
    if (a.code && l.some((k) => k !== a && k.phase === b.phase && k.code === a.code)) return `${p.phases.find((f) => f.id === b.phase)?.name} has ${a.name} already.`;
    const next = { ...p, controls: placeAt(l, from, to, { ...a, phase: b.phase, date: '' }) };
    return { ...next, activities: p.activities.map((x) => (x.milestone === a.id ? mapTo(next, x, a.id) : x)) };
}
/** Moves an activity to another place. Placed among those of another milestone, it goes to that milestone. */
export function moveWork(p: Plan, from: number, to: number, fixed: Fixed): Plan | string {
    const l = workInOrder(p), a = l[from], b = l[to]; if (!a || !b || from === to) return p;
    const at = (x: Activity) => p.controls.find((k) => k.id === x.milestone)?.phase ?? x.parts[0]?.phase ?? '', no = fixed('phase', at(a)) || fixed('phase', at(b)) || (at(a) !== at(b) ? fixed('work', a.id) : ''); if (no) return no;
    return { ...p, activities: placeAt(l, from, to, a.milestone === b.milestone ? a : mapTo(p, a, b.milestone)) };
}

// ----- Removing -----

export const removeWork = (p: Plan, id: string): Plan => { const gone = p.costs.find((c) => c.activity === id)?.id; return { ...p, costs: p.costs.filter((c) => c.activity !== id), activities: p.activities.filter((a) => a.id !== id).map((a) => ({ ...a, after: a.after.filter((x) => x !== id) })), items: p.items.map((i) => { if (!gone || !splitOf(i).some((x) => x.on === gone)) return i; const split = splitOf(i).filter((x) => x.on !== gone); return { ...i, split, milestone: split[0]?.on ?? '' }; }) }; };
/** Takes a phase out. Its milestones go; its activities, with their cost, go back to the list. One phase always stays. */
export function removePhase(p: Plan, id: string): Plan {
    const home = p.phases.find((f) => f.id !== id); if (!home) return p;
    return { ...p, phases: p.phases.filter((f) => f.id !== id), controls: p.controls.filter((k) => k.phase !== id), activities: p.activities.map((a) => (a.parts.some((q) => q.phase === id) ? mapTo(p, a, '') : a)), items: p.items.map((i) => (i.parts.some((q) => q.phase === id) ? { ...i, parts: [{ phase: home.id, qty: itemQty(i) }] } : i)) };
}

// ----- What was done, in words, for the history -----

export function planDiff(a: Plan, b: Plan): string[] {
    const out: string[] = [], phase = (p: Plan, id?: string) => p.phases.find((f) => f.id === id)?.name || 'no phase', mark = (p: Plan, id: string) => p.controls.find((k) => k.id === id)?.name || 'no milestone', work = (p: Plan, on: string) => p.costs.find((c) => c.id === on)?.name ?? '';
    const each = <T extends { id: string; name: string }>(what: string, x: T[], y: T[], facts: (e: T, p: Plan) => Array<[string, string]>) => {
        for (const e of y) if (!x.some((z) => z.id === e.id)) out.push(`Added ${what} ${e.name}`);
        for (const e of x) { const n = y.find((z) => z.id === e.id); if (!n) { out.push(`Removed ${what} ${e.name}`); continue; } const was = facts(e, a), now = facts(n, b), l = now.flatMap(([k, v], i) => (v !== was[i][1] ? [`${k} from ${was[i][1] || 'none'} to ${v || 'none'}`] : [])); if (l.length) out.push(`Changed ${what} ${n.name}: ${l.join(', ')}`); }
        const both = (l: T[], m: T[]) => l.filter((e) => m.some((z) => z.id === e.id)).map((e) => e.id).join(); if (both(x, y) !== both(y, x)) out.push(`New order of ${what === 'activity' ? 'activities' : `${what}s`}`);
    };
    each('phase', a.phases, b.phases, (f) => [['name', f.name], ['start', f.start], ['responsible', f.owner?.name ?? ''], ['notes', f.note], ['money by year', f.yearsTyped ? JSON.stringify(f.years) : '']]);
    each('milestone', marksInOrder(a), marksInOrder(b), (k, p) => [['name', k.name], ['phase', phase(p, k.phase)], ['category', k.category], ['days', String(k.days ?? 0)]]);
    each('activity', workInOrder(a), workInOrder(b), (x, p) => [['name', x.name], ['milestone', mark(p, x.milestone)], ['days', String(x.days ?? 0)], ['person', x.owner?.name ?? ''], ['overlap', x.overlap ? 'yes' : 'no'], ['comes after', x.after.map((y) => p.activities.find((z) => z.id === y)?.name ?? '').join(' and ')], ['notes', x.note]]);
    each('scope', a.items, b.items, (i, p) => [['name', i.name], ['kind', i.kind], ['category', [i.categoryName || i.category, i.subcategoryName || i.subcategory].filter(Boolean).join(' / ')], ['price', fmt(i.price)], ['quantity', `${itemQty(i)} ${i.unit}`.trim()], ['links', splitOf(i).map((x) => `${work(p, x.on)} ${x.amount === undefined ? `${fmt(x.pct)}%` : fmt(x.amount)}`).join(' and ')], ['what exactly', i.note], ['use', i.off ? `disabled: ${i.off.reason}` : 'in use']]);
    for (const i of b.items) { const prev = a.items.find((x) => x.id === i.id); if (prev && JSON.stringify(prev.scope ?? null) !== JSON.stringify(i.scope ?? null)) out.push(`Changed the detailed estimate of scope ${i.name}, ${fmt(itemMoney(prev))} to ${fmt(itemMoney(i))}`); }
    if (JSON.stringify(a.workSetup ?? null) !== JSON.stringify(b.workSetup ?? null)) out.push('Changed the project working calendar and overtime basis');
    return out;
}
export const nextId = (l: Array<{ id: string }>, p: string, pad = 1) => { const n = Math.max(0, ...l.map((x) => Number(x.id.replace(/\D/g, '')) || 0)) + 1; return `${p}${String(n).padStart(pad, '0')}`; };
export const newPhase = (p: Plan, x: Partial<Phase>): Phase => ({ id: nextId(p.phases, 'F'), name: '', note: '', start: '', end: '', owner: null, years: {}, yearsTyped: false, status: 'open', closing: null, closedAt: '', closedByName: '', ...x });
/** Names and settings always come from the lists, whatever the browser sent. An entry in use before may stay. */
export function settlePlan(lists: Lists, p: Plan, had: Plan, previousDraft?: Plan): void {
    const fail = (m: string): never => { throw new Error(m); }, ok = (l: Lists['costs'], code: string, was: boolean, what: string) => { const e = entryOf(l, code); if (!e || (!was && (!e.active || (e.category && !entryOf(l, e.category)?.active)))) fail(`${what}: choose it from the list.`); return e!; };
    for (const c of p.costs) if (c.parts.length > 1) fail(`${c.name || 'A milestone'}: it belongs to one phase.`);
    for (const c of p.costs) { if (!c.code) continue; const e = ok(lists.costs, c.code, had.costs.some((x) => x.code === c.code), c.name || 'Cost milestone'); c.category = e.category || e.code; c.name ||= e.name; }
    for (const k of p.controls) { const was = had.controls.find((x) => x.id === k.id); if (!k.code) { if (k.name.length < 3) fail('A name for every milestone.'); if (was?.code) fail(`${was.name}: a milestone from the list stays one.`); const group = k.category ? entryOf(lists.controls, k.category) : null; if (k.category && ((group && !!group.category) || ((!group || !group.active) && was?.category !== k.category))) fail(`${k.name}: choose an active milestone category.`); k.step = ''; k.check = ''; k.must = false; continue; } const e = ok(lists.controls, k.code, had.controls.some((x) => x.code === k.code), k.name || 'Control milestone'), a = attrsOf(lists.controls, k.code); if (!e.category) fail(`${e.name}: choose the milestone, not only its group.`); k.category = e.category; k.step = was?.code === k.code ? was.step : ((a.step ?? '') as Control['step']); k.check = was?.code === k.code ? was.check : ((a.check ?? '') as Control['check']); if (k.step || k.check || k.must || k.name.length < 3) k.name = e.name; }
    for (const a of p.activities) { if (!a.code) continue; const e = ok(lists.activities, a.code, had.activities.some((x) => x.code === a.code), a.name || 'Activity'); a.name ||= e.name; }
    for (const i of p.items) for (const l of i.scope?.lines ?? []) if (l.kind === 'labor' && !laborTarget(l, i.scope!.lines)) {
        const unchangedLegacy = [had, previousDraft].some((plan) => { const oldScope = plan?.items.find((x) => x.id === i.id)?.scope, old = oldScope?.lines.find((x) => x.id === l.id && x.kind === 'labor'); return !!old && !laborTarget(old, oldScope!.lines) && JSON.stringify(old) === JSON.stringify(l); });
        if (!unchangedLegacy) fail(`${l.name || l.specialization || 'Labor'}: attach it to a material, asset or service in ${i.name}.`);
    }
}

// ----- Checks -----

/** Everything that must be right before a plan is sent. */
export function planGaps(p: Plan, x: { startMonth: number }): string[] {
    const out: string[] = [], name = (id: string) => p.phases.find((f) => f.id === id)?.name || 'phase', inside = (a: string, b: string, f: Phase) => a >= f.start && b <= f.end && b >= a;
    if (!p.phases.length) out.push('Add at least one phase');
    if (!p.activities.length) out.push('Add at least one activity');
    if (p.activities.length && !(planTotal(p) > 0)) out.push('Add the purchase lines with their cost');
    for (const f of p.phases) {
        const at = f.name || 'A phase';
        if (f.name.length < 3) out.push(`${at}: a name`);
        if (!f.start || !f.end || f.end < f.start) out.push(`${at}: a start and a later end`);
        if (p.workSetup?.start && p.workSetup.end && (f.start < p.workSetup.start || f.end > p.workSetup.end)) out.push(`${at}: dates within the project start and stop`);
        if (!f.owner) out.push(`${at}: the person responsible`);
        const money = phaseMoney(p, f.id), typed = f.yearsTyped ? sum(Object.values(f.years)) : money;
        if (!same(typed, money)) out.push(`${at}: the years add up to ${fmt(typed)} and the phase has ${fmt(money)}`);
        if (!p.controls.some((k) => k.phase === f.id)) out.push(`${at}: at least one milestone`);
        for (const k of p.controls.filter((y) => y.phase === f.id && y.date && !(y.date >= f.start && y.date <= f.end))) out.push(`${k.name}: a date inside ${at}`);
    }
    for (const c of p.costs) if (c.must && !(c.total > 0)) out.push(`${c.name}: its purchase lines`);
    for (const a of p.activities) {
        if (a.name.length < 3) out.push('A name for every activity');
        const k = p.controls.find((y) => y.id === a.milestone);
        if (!k && !a.parts.length && !(p.costs.find((c) => c.activity === a.id)?.total ?? 0)) continue;
        for (const q of a.parts) { const f = p.phases.find((y) => y.id === q.phase)!; if (!(q.start && q.end && inside(q.start, q.end, f))) out.push(`${a.name}: dates inside ${name(q.phase)}`); }
        if (!k || !a.parts.some((q) => q.phase === k.phase)) out.push(`${a.name}: a milestone of its phase`);
        for (const b of a.after) { const y = p.activities.find((z) => z.id === b), end = y?.parts.map((q) => q.end).sort().pop() ?? '', start = a.parts.map((q) => q.start).sort()[0] ?? ''; if (!a.overlap && end && start && start <= end) out.push(`${a.name} starts before ${y!.name} ends`); }
    }
    for (const i of p.items) { if (i.off) continue; if (i.name.length < 3) out.push('A name for every scope'); if (itemMoney(i) > 0 && !linked(i)) out.push(`${i.name}: link its whole cost to activities, 100% in all (now ${fmt(attached(i))}%)`); if (i.scope?.estimate === 'detailed') { for (const l of i.scope.lines.filter((l) => l.kind === 'labor' && !laborTarget(l, i.scope!.lines))) out.push(`${i.name}: attach ${l.name || 'labor'} to a requirement`); if ((i.scope.taxes ?? []).some((t) => !t.name || !(t.value > 0))) out.push(`${i.name}: complete the tax estimates`); if (scopeBreakdown(i.scope).taxes > 0 && !(scopeBreakdown(i.scope).subtotal > 0)) out.push(`${i.name}: add a cost before estimating taxes`); } }
    void x; return Array.from(new Set(out));
}
/** Allowed, but worth knowing. */
export function planNotes(p: Plan): string[] {
    const out: string[] = [], l = p.phases.filter((f) => f.start && f.end);
    l.forEach((a, i) => l.slice(i + 1).forEach((b) => { if (b.start <= a.end && a.start <= b.end) out.push(`${a.name} and ${b.name} overlap by ${days(b.start > a.start ? b.start : a.start, a.end < b.end ? a.end : b.end)} days`); }));
    const waits = p.activities.filter((x) => !x.parts.length).length; if (waits) out.push(waits === 1 ? 'One activity is not in a milestone yet' : `${waits} activities are not in a milestone yet`);
    const open = p.items.filter((i) => i.scope?.estimate === 'detailed' ? i.scope.lines.some((l) => l.kind !== 'labor' && (l.mode !== 'included' || i.scope!.lines.some((a) => a.kind === 'labor' && a.parentId === l.id && scopeLineMoney(a, i.scope!.lines) > 0)) && (!l.category || !l.subcategory)) : !i.category || !i.subcategory || !!i.ask).length; if (open) out.push(open === 1 ? 'One scope has a line without a category, so that line cannot be bought yet' : `${open} scopes have lines without a category, so those lines cannot be bought yet`);
    return out;
}

// ----- Moving a phase -----

export interface Move { plan: Plan; delta: number; moved: Array<{ name: string; from: string; to: string }>; finishBefore: string; finishAfter: string }
export const finishOf = (p: Plan) => p.phases.map((f) => f.end).filter(Boolean).sort().pop() ?? '';
/** Moves a phase and everything open inside it by the same days. What is finished stays. Dates never leave the new phase. */
export function movePhase(p: Plan, id: string, start: string, end: string): Move {
    const f = p.phases.find((x) => x.id === id)!, delta = f.start && start ? Math.round((Date.parse(start) - Date.parse(f.start)) / DAY) : 0, moved: Move['moved'] = [], keep = (d: string) => (d < start ? start : d > end ? end : d);
    const span = (name: string, a: string, b: string, done: boolean): [string, string] => { if (!a || !b || done) return [a, b]; const x = keep(addDays(a, delta)), y = keep(addDays(b, delta)); if (x !== a || y !== b) moved.push({ name, from: `${a} to ${b}`, to: `${x} to ${y}` }); return [x, y]; };
    const plan: Plan = { ...p, phases: p.phases.map((x) => (x.id === id ? { ...x, start, end } : x)),
        costs: p.costs.map((c) => ({ ...c, parts: c.parts.map((q) => { if (q.phase !== id) return q; const [a, b] = span(c.name, q.start, q.end, milestoneProgress(p, c, id) >= 100); return { ...q, start: a, end: b }; }) })),
        controls: p.controls.map((k) => { if (k.phase !== id || !k.date || k.done) return k; const [a] = span(k.name, k.date, k.date, false); return { ...k, date: a }; }),
        activities: p.activities.map((x) => ({ ...x, parts: x.parts.map((q) => { if (q.phase !== id) return q; const [a, b] = span(x.name, q.start, q.end, q.progress >= 100); return { ...q, start: a, end: b }; }) })) };
    return { plan, delta, moved, finishBefore: finishOf(p), finishAfter: finishOf(plan) };
}

// ----- Progress -----

/** Progress of a milestone in one phase: its activities by their days, or what was typed when it has none. */
export function milestoneProgress(p: Plan, c: Cost, phase: string): number {
    const l = p.activities.filter((a) => a.id === c.activity || a.milestone === c.id).flatMap((a) => a.parts.filter((q) => q.phase === phase)), d = l.reduce((s, q) => s + Math.max(1, days(q.start, q.end)), 0);
    return l.length ? Math.round(l.reduce((s, q) => s + q.progress * Math.max(1, days(q.start, q.end)), 0) / d) : partOf(c, phase)?.progress ?? 0;
}
export const weightOf = (p: Plan, c: Cost, phase: string): number => { const q = partOf(c, phase), all = phaseMoney(p, phase); return q ? q.weight ?? (all > 0 ? Math.round((q.amount / all) * 10000) / 100 : 0) : 0; };
export function phaseProgress(p: Plan, phase: string): number {
    const l = p.costs.filter((c) => partOf(c, phase)), w = l.reduce((s, c) => s + weightOf(p, c, phase), 0);
    if (l.length && w > 0) return Math.round(l.reduce((s, c) => s + milestoneProgress(p, c, phase) * weightOf(p, c, phase), 0) / w);
    // No money yet: the activities count by their days.
    const q = p.activities.flatMap((a) => a.parts.filter((x) => x.phase === phase)), d = q.reduce((s, x) => s + Math.max(1, days(x.start, x.end)), 0);
    return q.length ? Math.round(q.reduce((s, x) => s + x.progress * Math.max(1, days(x.start, x.end)), 0) / d) : 0;
}
export const planProgress = (p: Plan): number => { const t = planTotal(p); return t > 0 ? Math.round(p.phases.reduce((s, f) => s + phaseProgress(p, f.id) * phaseMoney(p, f.id), 0) / t) : 0; };
/** What should be done by a day, when every milestone moves evenly over its days. */
export function plannedProgress(p: Plan, phase: string, today: string): number {
    const l = p.costs.filter((c) => partOf(c, phase)), w = l.reduce((s, c) => s + weightOf(p, c, phase), 0);
    return l.length && w > 0 ? Math.round(l.reduce((s, c) => { const q = partOf(c, phase)!; return s + (q.start && q.end ? Math.max(0, Math.min(1, today < q.start ? 0 : days(q.start, today) / days(q.start, q.end))) * 100 : 0) * weightOf(p, c, phase); }, 0) / w) : 0;
}

// ----- What a change needs -----

export type Level = 'now' | 'lead' | 'sponsor' | 'authority';
export interface Change { level: Level; why: string[]; /** Above what the project may spend. */ over: number }
/** Who must agree. Work inside the phases goes on at once; money and dates of the phases do not. */
export function changeOf(now: Plan | null, next: Plan, working: number): Change {
    const why: string[] = [], total = planTotal(next), over = r2(Math.max(0, total - working)); let level: Level = 'now';
    const at = (l: Level, m: string) => { const o: Level[] = ['now', 'lead', 'sponsor', 'authority']; if (o.indexOf(l) > o.indexOf(level)) level = l; why.push(m); };
    if (!now) at('sponsor', 'The first plan of the project');
    else {
        const bounds = (p: Plan) => [p.workSetup?.start || p.phases.map((f) => f.start).filter(Boolean).sort()[0] || '', p.workSetup?.end || p.phases.map((f) => f.end).filter(Boolean).sort().pop() || ''];
        if (JSON.stringify(bounds(now)) !== JSON.stringify(bounds(next))) at('sponsor', 'The project start or stop changes');
        for (const f of next.phases) { const w = now.phases.find((x) => x.id === f.id); if (!w) at('sponsor', `New phase ${f.name}`); else if (w.start !== f.start || w.end !== f.end) at('sponsor', `${f.name} runs from ${f.start} to ${f.end}`); if (w && !same(phaseMoney(now, f.id), phaseMoney(next, f.id))) at('sponsor', `${f.name}: ${fmt(phaseMoney(now, f.id))} becomes ${fmt(phaseMoney(next, f.id))}`); if (w && w.owner?.uid !== f.owner?.uid) why.push(`${f.owner?.name ?? 'Nobody'} is responsible for ${f.name}`); }
        for (const w of now.phases) if (!next.phases.some((f) => f.id === w.id)) at('sponsor', `${w.name} is taken out`);
        if (!same(planTotal(now), total)) at('sponsor', `The plan changes from ${fmt(planTotal(now))} to ${fmt(total)}`);
        for (const w of now.costs) { const c = next.costs.find((x) => x.id === w.id); if (!c) { if (w.must || w.total > 0) at(w.must ? 'sponsor' : 'lead', `${w.name} is taken out`); continue; } for (const f of next.phases) if (!same(partOf(w, f.id)?.amount ?? 0, partOf(c, f.id)?.amount ?? 0)) at('lead', `${c.name} in ${f.name}: ${fmt(partOf(w, f.id)?.amount ?? 0)} becomes ${fmt(partOf(c, f.id)?.amount ?? 0)}`); }
        for (const c of next.costs) if (!now.costs.some((x) => x.id === c.id) && c.total > 0) at('lead', `New activity ${c.name}, ${fmt(c.total)}`);
        for (const w of now.controls) if ((w.must || w.check) && !next.controls.some((x) => x.id === w.id || (x.code === w.code && x.phase === w.phase))) at('sponsor', `${w.name} is taken out`);
    }
    if (over > 0.005) at('authority', `${fmt(over)} above what the project may spend`);
    return { level, why, over };
}
/** A plan that was written while work went on keeps what happened meanwhile: progress, steps reached, answers and closed phases. */
export function carry(next: Plan, now: Plan | null): Plan {
    if (!now) return { ...next, phases: next.phases.map((f) => ({ ...f, status: 'open', closing: null, closedAt: '', closedByName: '', owner: f.owner ? fresh(f.owner) : null })), controls: next.controls.map((k) => ({ ...k, done: null })) };
    return { ...next,
        phases: next.phases.map((f) => { const w = now.phases.find((x) => x.id === f.id); return { ...f, status: w?.status ?? 'open', closing: w?.closing ?? null, closedAt: w?.closedAt ?? '', closedByName: w?.closedByName ?? '', owner: f.owner ? (w?.owner?.uid === f.owner.uid ? w.owner : fresh(f.owner)) : null }; }),
        costs: next.costs.map((c) => { const w = now.costs.find((x) => x.id === c.id); return { ...c, wbs: w?.wbs ?? c.wbs, must: w?.must ?? c.must, parts: c.parts.map((q) => ({ ...q, progress: partOf(w, q.phase)?.progress ?? 0 })) }; }),
        controls: next.controls.map((k) => { const w = now.controls.find((x) => x.id === k.id && x.code === k.code); return { ...k, done: w?.done ?? null, must: w?.must ?? k.must }; }),
        activities: next.activities.map((a) => { const w = now.activities.find((x) => x.id === a.id); return { ...a, parts: a.parts.map((q) => ({ ...q, progress: w?.parts.find((y) => y.phase === q.phase)?.progress ?? 0 })) }; }) };
}
const fresh = (o: Owner): Owner => ({ uid: o.uid, name: o.name, status: 'none', askedAt: '', at: '', note: '', manager: { uids: [], title: '', status: 'none', byName: '', at: '' } });
/** What closed work holds can no longer change. */
export function closedTouched(now: Plan, next: Plan): string {
    for (const f of now.phases.filter((x) => x.status === 'closed')) {
        const w = next.phases.find((x) => x.id === f.id), cut = (p: Plan) => JSON.stringify([p.costs.map((c) => [c.id, partOf(c, f.id)?.amount ?? 0, partOf(c, f.id)?.start ?? '', partOf(c, f.id)?.end ?? '']).filter((x) => x[1] || x[2]), p.activities.flatMap((a) => a.parts.filter((q) => q.phase === f.id).map((q) => [a.id, q.start, q.end, q.amount])), p.controls.filter((k) => k.phase === f.id).map((k) => [k.id, k.code ? '' : k.category]), p.items.filter((i) => splitOf(i).some((s) => p.costs.some((c) => c.id === s.on && !!partOf(c, f.id)))).map((i) => [i.id, i.scope ?? null, !!i.off])]);
        if (!w || w.start !== f.start || w.end !== f.end || cut(now) !== cut(next)) return `${f.name} is closed. Its dates, money and milestones stay as they are.`;
    }
    return '';
}
/** The person responsible for one phase changes only that phase. */
export function outsidePhase(now: Plan, next: Plan, phase: string): string {
    const cut = (p: Plan) => JSON.stringify([p.workSetup ?? null, p.phases.map((f) => [f.id, f.name, f.start, next.sequenced && f.id === phase ? '' : f.end, f.owner?.uid ?? '', f.yearsTyped, f.years]), p.costs.flatMap((c) => c.parts.filter((q) => q.phase !== phase).map((q) => [c.id, c.name, q.phase, q.amount, q.start, q.end, q.weight])), p.controls.filter((k) => k.phase !== phase), p.activities.flatMap((a) => a.parts.filter((q) => q.phase !== phase).map((q) => [a.id, q.phase, q.start, q.end, q.amount])), p.items.flatMap((i) => i.parts.filter((q) => q.phase !== phase && q.qty > 0).map((q) => [i.id, q.phase, q.qty, i.price, i.scope ?? null, !!i.off]))]);
    return cut(now) === cut(next) ? '' : 'You are responsible for one phase, so you can change only that phase.';
}

// ----- The steps a phase still has to close -----

export const checksIn = (p: Plan) => p.phases.map((f) => ({ phase: f, open: p.controls.filter((k) => k.phase === f.id && k.check && !k.done).sort((a, b) => a.code.localeCompare(b.code)) }));
/** The step the project stands at: the first one still open, phase by phase. */
export function nextCheck(p: Plan, except = ''): { phase: string; control: string; check: CheckKey } | null {
    for (const x of checksIn(p)) { const k = x.open.find((y) => y.id !== except); if (k && x.phase.status !== 'closed') return { phase: x.phase.id, control: k.id, check: k.check as CheckKey }; }
    return null;
}

// ----- What the schedule, the budget lines and the registers read -----

export interface Task { id: string; name: string; wbs: string; start: string; end: string; progress: number; owner: string; milestone: boolean; budget: number; predecessors: Array<{ id: string; lag: number }>; resources: []; phases: string[] }
/** One line for each activity, one for each milestone without activities, one for each dated step. Money adds up to the plan. */
export function tasksOf(p: Plan): Task[] {
    const out: Task[] = [], first = p.costs[0]?.wbs ?? '';
    for (const c of p.costs) {
        const acts = p.activities.filter((a) => (a.id === c.activity || a.milestone === c.id) && a.parts.length);
        if (!acts.length) { const q = c.parts.filter((x) => x.start && x.end); if (q.length) out.push({ id: `T-9${c.id.slice(1).padStart(3, '0')}`, name: c.name, wbs: c.wbs, start: q.map((x) => x.start).sort()[0], end: q.map((x) => x.end).sort().pop()!, progress: Math.round(q.reduce((s, x) => s + x.progress * (x.amount || 1), 0) / q.reduce((s, x) => s + (x.amount || 1), 0)), owner: p.phases.find((f) => f.id === q[0].phase)?.owner?.name ?? '', milestone: false, budget: c.total, predecessors: [], resources: [], phases: q.map((x) => x.phase) }); continue; }
        const typed = sum(acts.flatMap((a) => a.parts.map((q) => q.amount))), span = (a: Activity) => a.parts.reduce((s, q) => s + Math.max(1, days(q.start, q.end)), 0), all = acts.reduce((s, a) => s + span(a), 0); let rest = r2(Math.max(0, c.total - typed));
        const spare = rest; acts.forEach((a, i) => { const share = i === acts.length - 1 ? rest : r2((spare * span(a)) / all); rest = r2(rest - share); out.push(taskOf(p, a, c.wbs, r2(share + sum(a.parts.map((q) => q.amount))))); });
    }
    for (const k of p.controls.filter((x) => x.date)) out.push({ id: `T-8${k.id.slice(1).padStart(3, '0')}`, name: k.name, wbs: first, start: k.date, end: k.date, progress: k.done ? 100 : 0, owner: '', milestone: true, budget: 0, predecessors: [], resources: [], phases: [k.phase] });
    const ids = new Set(out.map((t) => t.id)); for (const t of out) t.predecessors = t.predecessors.filter((x) => ids.has(x.id));
    return out;
}
function taskOf(p: Plan, a: Activity, wbs: string, budget: number): Task {
    const d = a.parts.reduce((s, q) => s + Math.max(1, days(q.start, q.end)), 0);
    return { id: a.id, name: a.name, wbs, start: a.parts.map((q) => q.start).sort()[0], end: a.parts.map((q) => q.end).sort().pop()!, progress: Math.round(a.parts.reduce((s, q) => s + q.progress * Math.max(1, days(q.start, q.end)), 0) / d), owner: a.owner?.name ?? p.phases.find((f) => f.id === a.parts[0].phase)?.owner?.name ?? '', milestone: false, budget, predecessors: a.after.map((id) => ({ id, lag: 0 })), resources: [], phases: a.parts.map((q) => q.phase) };
}

// ----- Starting a plan -----

/** Which milestones an organization asks for, by kind and size of project. */
export interface Must { list: 'costs' | 'controls'; code: string; kinds: string[]; sizes: string[] }
export const readMust = (raw: unknown, lists: Lists): Must[] => { const seen = new Set<string>(); return arr(raw).slice(0, 200).map((x): Must => ({ list: x.list === 'controls' ? 'controls' : 'costs', code: txt(x.code, 12), kinds: (Array.isArray(x.kinds) ? x.kinds : []).map((y) => txt(y, 20)).filter(Boolean), sizes: (Array.isArray(x.sizes) ? x.sizes : []).map((y) => txt(y, 10)).filter((y) => ['small', 'medium', 'large'].includes(y)) })).filter((x) => { const k = `${x.list}${x.code}`; return !seen.has(k) && !!entryOf(lists[x.list], x.code) && !!seen.add(k); }); };
export const mustFor = (l: Must[], kind: string, size: string) => l.filter((x) => (!x.kinds.length || x.kinds.includes(kind)) && (!x.sizes.length || x.sizes.includes(size)));
/** Adds what the organization asks for and marks it. Cost milestones it adds still need their money. */
export function withMust(p: Plan, lists: Lists, must: Must[]): Plan {
    const costs = p.costs.map((c) => ({ ...c, must: must.some((m) => m.list === 'costs' && (m.code === c.code || m.code === c.category)) })), last = p.phases[p.phases.length - 1]; let controls = [...p.controls];
    for (const m of must.filter((x) => x.list === 'costs')) if (last && !costs.some((c) => c.code === m.code || c.category === m.code)) { const e = entryOf(lists.costs, m.code)!, id = nextId(costs, 'M'); costs.push({ id, wbs: id.slice(1), category: e.category || e.code, code: e.code, name: e.name, note: '', total: 0, how: 'pct', must: true, parts: [{ phase: last.id, pct: 100, amount: 0, start: last.start, end: last.end, weight: null, progress: 0 }] }); }
    controls = controls.map((k) => ({ ...k, must: k.must || must.some((m) => m.list === 'controls' && m.code === k.code) }));
    for (const m of must.filter((x) => x.list === 'controls')) if (last && !controls.some((k) => k.code === m.code)) { const e = entryOf(lists.controls, m.code)!; if (e.category) controls.push(controlOf(lists, e.code, last.id, nextId(controls, 'K'), true)); }
    return { ...p, costs, controls };
}
export function controlOf(lists: Lists, code: string, phase: string, id: string, must = false): Control { const e = entryOf(lists.controls, code)!, a = attrsOf(lists.controls, code); return { id, phase, category: e.category, code, name: e.name, step: (a.step ?? '') as Control['step'], check: (a.check ?? '') as Control['check'], date: '', must, done: null }; }
/** The usual steps of a phase: Initiation only in the first, Close-out only in the last. */
export function usualControls(p: Plan, lists: Lists, phase: string, checks: string[]): Control[] {
    const at = p.phases.findIndex((f) => f.id === phase), out: Control[] = []; let n = Math.max(0, ...p.controls.map((k) => Number(k.id.slice(1)) || 0));
    for (const e of lists.controls.filter((x) => x.category && x.active && entryOf(lists.controls, x.category)?.active)) {
        const a = attrsOf(lists.controls, e.code); if (a.start !== '1' || p.controls.some((k) => k.phase === phase && k.code === e.code)) continue;
        if (a.check && (!checks.includes(a.check) || (a.check === 'initiation' && at > 0) || (a.check === 'closeout' && at < p.phases.length - 1))) continue;
        out.push(controlOf(lists, e.code, phase, `K${++n}`));
    }
    return out;
}
export interface RoughPhase { name: string; start: string; finish: string; pct: number }
export const readRough = (raw: unknown): RoughPhase[] => arr(raw).slice(0, MAX.phases).map((x) => ({ name: txt(x.name, 90), start: date(x.start), finish: date(x.finish), pct: pctOf(x.pct) }));
export function roughGaps(l: RoughPhase[], start: string, finish: string): string[] {
    if (!l.length) return []; const out: string[] = [], all = l.reduce((s, x) => s + x.pct, 0);
    if (l.some((x) => x.name.length < 3)) out.push('A name for every phase');
    if (l.some((x) => !x.start || !x.finish || x.finish < x.start || (start && x.start < start) || (finish && x.finish > finish))) out.push('Dates for every phase, inside the start and finish of the project');
    if (Math.abs(all - 100) >= 0.005) out.push(`Phase money that adds up to 100% (now ${fmt(all)}%)`);
    return out;
}
export interface StartLine { code: string; label: string; part: string; amount: number; note: string }
/** The first plan of an approved project, ready to complete: the rough phases, the milestones of each, its scope lines and the usual steps. */
export function starterPlan(x: { lists: Lists; lines: StartLine[]; rough: RoughPhase[]; start: string; finish: string; name: string; checks: string[]; must: Must[] }): Plan {
    const rough = x.rough.length ? x.rough : [{ name: x.name.slice(0, 80) || 'Phase 1', start: x.start, finish: x.finish, pct: 100 }], p: Plan = { ...EMPTY, phases: [], costs: [], controls: [], activities: [], items: [] };
    for (const f of rough) p.phases.push(newPhase(p, { name: f.name, start: f.start, end: f.finish }));
    const cats = x.lists.costs.filter((e) => !e.category), catOf = (part: string) => cats.find((c) => (c.attrs.takes ?? '').split(',').includes(part)) ?? cats.find((c) => c.active)!, by = new Map<string, StartLine[]>();
    for (const l of x.lines.filter((y) => y.amount > 0)) { const c = catOf(l.part).code; by.set(c, [...(by.get(c) ?? []), l]); }
    const pcts = rough.map((f) => f.pct);
    for (const c of cats.filter((y) => by.has(y.code))) {
        const own = by.get(c.code)!, kind = ((c.attrs.item as ItemKind) || 'service'), shares = own.map((l) => sharePct(l.amount, pcts));
        rough.forEach((f, i) => {
            const total = sum(shares.map((s) => s[i])); if (!(total > 0)) return;
            const id = nextId(p.costs, 'M'), phase = p.phases[i].id;
            p.costs.push(settleCost({ id, wbs: id.slice(1), category: c.code, code: c.code, name: c.name, note: '', total, how: 'pct', must: false, parts: [{ phase, pct: 100, amount: total, start: f.start, end: f.finish, weight: null, progress: 0 }] }));
            own.forEach((l, k) => { if (shares[k][i] > 0) p.items.push({ id: nextId(p.items, 'I'), kind, category: '', categoryName: '', subcategory: '', subcategoryName: '', milestone: id, name: l.label.slice(0, 160), note: l.note.slice(0, 2000), uom: '', unit: '', price: shares[k][i], parts: [{ phase, qty: 1 }], line: l.code, ask: '' }); });
        });
    }
    for (const f of p.phases) p.controls.push(...usualControls(p, x.lists, f.id, x.checks));
    return rollUp(withMust(p, x.lists, x.must));
}
/** A project that runs already, as a plan with one phase: its budget lines, its schedule and the steps it has passed. */
export function planOf(p: Obj, lists: Lists, checks: string[]): Plan {
    const ch = obj(p.charter), tasks = arr(obj(p.schedule).tasks), dates = tasks.flatMap((t) => [date(t.start), date(t.end)]).filter(Boolean).sort(), start = date(ch.start) || dates[0] || date(txt(p.createdAt, 10)), end = [date(ch.finish), dates[dates.length - 1] ?? '', start].sort().pop()!, from = dates[0] && dates[0] < start ? dates[0] : start;
    const plan: Plan = { ...EMPTY, phases: [], costs: [], controls: [], activities: [], items: [] }, w = obj(p.manager); plan.phases.push(newPhase(plan, { name: txt(p.name, 80) || 'Phase 1', start: from, end, owner: txt(w.uid, 128) ? { uid: txt(w.uid, 128), name: txt(w.name, 120), status: 'accepted', askedAt: '', at: '', note: '', manager: { uids: [], title: '', status: 'accepted', byName: '', at: '' } } : null }));
    const top = arr(p.wbs).filter((x) => !txt(x.parent, 12) && !txt(x.code, 12).includes('.')), cat = (name: string) => lists.costs.find((e) => !e.category && name.toLowerCase().split(/\W+/).some((s) => s.length > 4 && e.name.toLowerCase().includes(s.slice(0, 6)))) ?? null;
    for (const x of top) { const c = cat(txt(x.name, 120)); plan.costs.push({ id: `M${txt(x.code, 4)}`, wbs: txt(x.code, 12), category: c?.code ?? '', code: c?.code ?? '', name: txt(x.name, 120), note: '', total: pos(x.budget), how: 'pct', must: false, parts: [{ phase: 'F1', pct: 100, amount: pos(x.budget), start: from, end, weight: null, progress: 0 }] }); }
    for (const t of tasks.filter((x) => x.milestone !== true && date(x.start) && date(x.end))) { const c = plan.costs.find((y) => y.wbs === txt(t.wbs, 12).split('.')[0]) ?? plan.costs[0]; if (c && plan.activities.length < MAX.activities) plan.activities.push({ id: /^T-\d{3}$/.test(txt(t.id)) ? txt(t.id) : nextId(plan.activities, 'T-', 3), milestone: c.id, code: '', name: txt(t.name, 120), note: '', owner: null, after: arr(t.predecessors).map((y) => txt(y.id, 6)), parts: [{ phase: 'F1', start: date(t.start), end: date(t.end), amount: 0, progress: Math.round(pctOf(t.progress)) }] }); }
    plan.controls = usualControls(plan, lists, 'F1', checks); const at = checks.indexOf(txt(p.phase, 20)), dt = obj(p.phaseDates);
    for (const k of plan.controls) if (k.check && checks.indexOf(k.check) < at) k.done = { at: txt(obj(dt[k.check]).end, 30) || from, byName: '', note: '' };
    return readPlan(plan);
}
/** Moves the open work of a phase to another one. An activity with money already used stays where its purchases are. */
export function moveOpen(p: Plan, from: string, to: string, used: (milestone: string) => number): Plan {
    const t = p.phases.find((x) => x.id === to), a = p.phases.find((x) => x.id === from); if (!t || !a || from === to) return p; const inTo = (d: string, end: boolean) => (d >= t.start && d <= t.end ? d : end ? t.end : t.start);
    const moving = new Set(p.costs.filter((c) => partOf(c, from) && milestoneProgress(p, c, from) < 100 && !(used(c.id) > 0)).map((c) => c.activity));
    const stays = new Set(p.activities.filter((x) => !moving.has(x.id) && x.parts.some((q) => q.phase === from)).map((x) => x.milestone));
    const open = (k: Control) => k.phase === from && !k.done && !k.step && !stays.has(k.id), twin = (k: Control) => p.controls.find((y) => y !== k && y.phase === to && !!k.code && y.code === k.code);
    const controls = p.controls.filter((k) => !(open(k) && twin(k))).map((k) => (open(k) ? { ...k, phase: to, date: k.date ? inTo(k.date, true) : '' } : k));
    const mark = (id: string) => { const k = p.controls.find((y) => y.id === id); if (!k) return homeMark(controls, to); const now = controls.find((y) => y.id === id); return now?.phase === to ? id : controls.find((y) => y.phase === to && !!k.code && y.code === k.code)?.id ?? homeMark(controls, to); };
    return rollUp({ ...p, controls, activities: p.activities.map((x) => (moving.has(x.id) ? { ...x, milestone: mark(x.milestone), parts: x.parts.map((q) => ({ ...q, phase: to, start: inTo(q.start, false), end: inTo(q.end, true) })) } : x)) });
}
