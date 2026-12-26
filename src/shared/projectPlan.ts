/**
 * The plan of a project: phases, cost milestones, control milestones, activities and items. No database access: shared by
 * the server and the screens, so both work out the same money and dates.
 *
 *   phase               has a reason, dates and a person responsible; phases may overlap
 *   cost milestone      carries money, shared over the phases by percentage or amount, always adding up
 *   control milestone   a step to reach (RFP, PO approval, handover), never with money
 *   activity            under a milestone, in one or more phases, with money only where it is needed
 *   item                an asset, material or service in a procurement category, under one cost milestone
 *
 * The steps of a purchase are never typed here. They are read from the purchase itself.
 */
import { attrsOf, entryOf, type CheckKey, type ItemKind, type Lists, type BuyStep } from './projectItems';
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Obj[]) : []);
const txt = (v: unknown, n = 200) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const pos = (v: unknown, max = 1e13) => { const n = Number(v); return Number.isFinite(n) ? r2(Math.max(0, Math.min(max, n))) : 0; };
const qtyOf = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? Math.round(Math.max(0, Math.min(1e12, n)) * 1000) / 1000 : 0; };
const pctOf = (v: unknown) => Math.round(Math.max(0, Math.min(100, Number(v) || 0)) * 100) / 100;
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
export interface Phase { id: string; reason: string; name: string; note: string; start: string; end: string; owner: Owner | null; /** Money by budget year. Empty follows the dates. */ years: Record<string, number>; yearsTyped: boolean; status: 'open' | 'closing' | 'closed'; closing: { by: string; byName: string; at: string; note: string } | null; closedAt: string; closedByName: string }
export interface Part { phase: string; pct: number; amount: number; start: string; end: string; /** Share of the phase progress, when the lead sets it. */ weight: number | null; /** Typed only when the milestone has no activities. */ progress: number }
export interface Cost { id: string; /** The number the purchases and registers know it by. */ wbs: string; category: string; code: string; name: string; note: string; total: number; how: 'pct' | 'amount'; parts: Part[]; must: boolean }
export interface Control { id: string; phase: string; category: string; code: string; name: string; step: BuyStep | ''; check: CheckKey | ''; date: string; must: boolean; done: { at: string; byName: string; note: string } | null }
export interface ActPart { phase: string; start: string; end: string; amount: number; progress: number }
export interface Activity { id: string; milestone: string; code: string; name: string; note: string; owner: { uid: string; name: string } | null; after: string[]; parts: ActPart[] }
export interface ItemPart { phase: string; qty: number }
export interface PlanItem { id: string; kind: ItemKind; category: string; categoryName: string; subcategory: string; subcategoryName: string; milestone: string; name: string; note: string; uom: string; unit: string; price: number; parts: ItemPart[]; /** The scope line it came from. */ line: string; /** No group of the lists fits: what is asked for. */ ask: string }
export interface Plan { rev: number; phases: Phase[]; costs: Cost[]; controls: Control[]; activities: Activity[]; items: PlanItem[] }
export const EMPTY: Plan = { rev: 0, phases: [], costs: [], controls: [], activities: [], items: [] };
export const MAX = { phases: 12, costs: 60, controls: 200, activities: 300, items: 300 };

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
export const itemMoney = (i: PlanItem, phase?: string) => sum(i.parts.filter((x) => !phase || x.phase === phase).map((x) => r2(x.qty * i.price)));
export const itemsMoney = (p: Plan, milestone: string, phase: string) => sum(p.items.filter((i) => i.milestone === milestone).map((i) => itemMoney(i, phase)));
export const placed = (i: PlanItem) => !!i.category && !!i.subcategory && !!i.milestone && !i.ask;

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
    const phases = once(arr(o.phases).slice(0, MAX.phases).map((x): Phase => { const c = obj(x.closing), y = obj(x.years); return { id: /^F\d{1,3}$/.test(txt(x.id)) ? txt(x.id) : '', reason: txt(x.reason, 12), name: txt(x.name, 90), note: txt(x.note, 600), start: date(x.start), end: date(x.end), owner: who(x.owner), years: Object.fromEntries(Object.entries(y).filter(([k]) => /^\d{4}$/.test(k)).map(([k, v]) => [k, pos(v)])), yearsTyped: x.yearsTyped === true, status: x.status === 'closing' || x.status === 'closed' ? x.status : 'open', closing: txt(c.by, 128) ? { by: txt(c.by, 128), byName: txt(c.byName, 120), at: txt(c.at, 30), note: txt(c.note, 600) } : null, closedAt: txt(x.closedAt, 30), closedByName: txt(x.closedByName, 120) }; })), known = new Set(phases.map((x) => x.id));
    const inPhase = <T extends { phase: string }>(l: T[]) => { const s = new Set<string>(); return l.filter((x) => known.has(x.phase) && !s.has(x.phase) && !!s.add(x.phase)); };
    const costs = once(arr(o.costs).slice(0, MAX.costs).map((x): Cost => settleCost({ id: /^M\d{1,3}$/.test(txt(x.id)) ? txt(x.id) : '', wbs: /^\d{1,3}(\.\d{1,3}){0,3}$/.test(txt(x.wbs, 12)) ? txt(x.wbs, 12) : txt(x.id).slice(1), category: txt(x.category, 12), code: txt(x.code, 12), name: txt(x.name, 120), note: txt(x.note, 1000), total: pos(x.total), how: x.how === 'amount' ? 'amount' : 'pct', must: x.must === true, parts: inPhase(arr(x.parts).map((q): Part => ({ phase: txt(q.phase, 6), pct: pctOf(q.pct), amount: pos(q.amount), start: date(q.start), end: date(q.end), weight: q.weight === null || q.weight === undefined || q.weight === '' ? null : pctOf(q.weight), progress: Math.round(pctOf(q.progress)) }))) })));
    const controls = once(arr(o.controls).slice(0, MAX.controls).map((x): Control => { const d = obj(x.done); return { id: /^K\d{1,3}$/.test(txt(x.id)) ? txt(x.id) : '', phase: known.has(txt(x.phase, 6)) ? txt(x.phase, 6) : '', category: txt(x.category, 12), code: txt(x.code, 12), name: txt(x.name, 120), step: txt(x.step, 12) as Control['step'], check: txt(x.check, 16) as Control['check'], date: date(x.date), must: x.must === true, done: txt(d.at, 30) ? { at: txt(d.at, 30), byName: txt(d.byName, 120), note: txt(d.note, 600) } : null }; })).filter((x) => x.phase);
    const marks = new Set([...costs.map((x) => x.id), ...controls.map((x) => x.id)]);
    const activities = once(arr(o.activities).slice(0, MAX.activities).map((x): Activity => { const w = obj(x.owner), money = txt(x.milestone, 6).startsWith('M'); return { id: /^T-\d{3}$/.test(txt(x.id)) ? txt(x.id) : '', milestone: txt(x.milestone, 6), code: txt(x.code, 12), name: txt(x.name, 120), note: txt(x.note, 1000), owner: txt(w.uid, 128) ? { uid: txt(w.uid, 128), name: txt(w.name, 120) } : null, after: (Array.isArray(x.after) ? x.after : []).map((y) => txt(y, 6)).filter(Boolean).slice(0, 20), parts: inPhase(arr(x.parts).map((q): ActPart => ({ phase: txt(q.phase, 6), start: date(q.start), end: date(q.end), amount: money ? pos(q.amount) : 0, progress: Math.round(pctOf(q.progress)) }))) }; })).filter((x) => marks.has(x.milestone)), acts = new Set(activities.map((x) => x.id));
    for (const a of activities) a.after = a.after.filter((x) => acts.has(x) && x !== a.id);
    const items = once(arr(o.items).slice(0, MAX.items).map((x): PlanItem => ({ id: /^I\d{1,3}$/.test(txt(x.id)) ? txt(x.id) : '', kind: (['asset', 'material', 'service'].includes(txt(x.kind)) ? txt(x.kind) : 'service') as ItemKind, category: txt(x.category, 40), categoryName: txt(x.categoryName, 120), subcategory: txt(x.subcategory, 40), subcategoryName: txt(x.subcategoryName, 120), milestone: costs.some((c) => c.id === txt(x.milestone, 6)) ? txt(x.milestone, 6) : '', name: txt(x.name, 160), note: txt(x.note, 2000), uom: txt(x.uom, 20), unit: txt(x.unit, 40), price: pos(x.price), parts: inPhase(arr(x.parts).map((q): ItemPart => ({ phase: txt(q.phase, 6), qty: qtyOf(q.qty) }))), line: txt(x.line, 12), ask: txt(x.ask, 300) })));
    return { rev: Math.max(0, Math.round(Number(o.rev) || 0)), phases: [...phases].sort((a, b) => (a.start || '9').localeCompare(b.start || '9') || a.id.localeCompare(b.id, undefined, { numeric: true })), costs, controls, activities, items };
}
export const nextId = (l: Array<{ id: string }>, p: string, pad = 1) => { const n = Math.max(0, ...l.map((x) => Number(x.id.replace(/\D/g, '')) || 0)) + 1; return `${p}${String(n).padStart(pad, '0')}`; };
export const newPhase = (p: Plan, x: Partial<Phase>): Phase => ({ id: nextId(p.phases, 'F'), reason: '', name: '', note: '', start: '', end: '', owner: null, years: {}, yearsTyped: false, status: 'open', closing: null, closedAt: '', closedByName: '', ...x });
/** Names and settings always come from the lists, whatever the browser sent. An entry in use before may stay. */
export function settlePlan(lists: Lists, p: Plan, had: Plan): void {
    const fail = (m: string): never => { throw new Error(m); }, ok = (l: Lists['costs'], code: string, was: boolean, what: string) => { const e = entryOf(l, code); if (!e || (!was && (!e.active || (e.category && !entryOf(l, e.category)?.active)))) fail(`${what}: choose it from the list.`); return e!; };
    for (const f of p.phases) ok(lists.reasons, f.reason, had.phases.some((x) => x.reason === f.reason), f.name || 'Phase');
    for (const c of p.costs) { if (!c.code && had.costs.some((x) => x.id === c.id && !x.code)) continue; const e = ok(lists.costs, c.code, had.costs.some((x) => x.code === c.code), c.name || 'Cost milestone'); c.category = e.category || e.code; c.name ||= e.name; }
    for (const k of p.controls) { const was = had.controls.find((x) => x.id === k.id), e = ok(lists.controls, k.code, had.controls.some((x) => x.code === k.code), k.name || 'Control milestone'), a = attrsOf(lists.controls, k.code); if (!e.category) fail(`${e.name}: choose the milestone, not only its group.`); k.category = e.category; k.name = e.name; k.step = was?.code === k.code ? was.step : ((a.step ?? '') as Control['step']); k.check = was?.code === k.code ? was.check : ((a.check ?? '') as Control['check']); }
    for (const a of p.activities) { if (!a.code) continue; const e = ok(lists.activities, a.code, had.activities.some((x) => x.code === a.code), a.name || 'Activity'); a.name ||= e.name; }
}

// ----- Checks -----

/** Everything that must be right before a plan is sent. */
export function planGaps(p: Plan, x: { startMonth: number }): string[] {
    const out: string[] = [], name = (id: string) => p.phases.find((f) => f.id === id)?.name || 'phase', inside = (a: string, b: string, f: Phase) => a >= f.start && b <= f.end && b >= a;
    if (!p.phases.length) out.push('Add at least one phase');
    if (!p.costs.length) out.push('Add at least one cost milestone');
    for (const f of p.phases) {
        const at = f.name || 'A phase';
        if (!f.reason) out.push(`${at}: the reason for the phase`); if (f.name.length < 3) out.push(`${at}: a name`);
        if (!f.start || !f.end || f.end < f.start) out.push(`${at}: a start and a later end`);
        if (!f.owner) out.push(`${at}: the person responsible`);
        const money = phaseMoney(p, f.id), typed = f.yearsTyped ? sum(Object.values(f.years)) : money;
        if (!same(typed, money)) out.push(`${at}: the years add up to ${fmt(typed)} and the phase has ${fmt(money)}`);
        const w = p.costs.map((c) => partOf(c, f.id)).filter((q): q is Part => !!q && q.amount > 0), set = w.filter((q) => q.weight !== null);
        if (set.length && (set.length !== w.length || Math.abs(set.reduce((s, q) => s + q.weight!, 0) - 100) >= 0.005)) out.push(`${at}: progress weights for every milestone that add up to 100% (now ${fmt(set.reduce((s, q) => s + q.weight!, 0))}%)`);
        if (!p.costs.some((c) => partOf(c, f.id)) && !p.controls.some((k) => k.phase === f.id)) out.push(`${at}: at least one milestone`);
        for (const k of p.controls.filter((y) => y.phase === f.id && y.date && !(y.date >= f.start && y.date <= f.end))) out.push(`${k.name}: a date inside ${at}`);
    }
    for (const c of p.costs) {
        if (c.name.length < 3) out.push('A name for every cost milestone');
        if (!(c.total > 0)) out.push(`${c.name}: its total cost`);
        if (!c.parts.length) out.push(`${c.name}: the phase it belongs to`);
        const left = unplaced(c); if (c.parts.length && !same(left, 0)) out.push(`${c.name}: ${c.how === 'pct' ? `its phases add up to ${fmt(c.parts.reduce((s, q) => s + q.pct, 0))}%` : `${fmt(Math.abs(left))} ${left > 0 ? 'is not in a phase yet' : 'too much in its phases'}`}`);
        for (const q of c.parts) { const f = p.phases.find((y) => y.id === q.phase)!; if (!(q.start && q.end && inside(q.start, q.end, f))) out.push(`${c.name}: dates inside ${name(q.phase)}`); const acts = sum(p.activities.filter((a) => a.milestone === c.id).flatMap((a) => a.parts.filter((y) => y.phase === q.phase).map((y) => y.amount))), its = itemsMoney(p, c.id, q.phase); if (acts > q.amount + 0.005) out.push(`${c.name}: activities of ${fmt(acts)} in ${name(q.phase)}, which has ${fmt(q.amount)}`); if (its > q.amount + 0.005) out.push(`${c.name}: items of ${fmt(its)} in ${name(q.phase)}, which has ${fmt(q.amount)}`); }
    }
    for (const a of p.activities) {
        if (a.name.length < 3) out.push('A name for every activity'); if (!a.parts.length) out.push(`${a.name}: at least one phase`);
        const c = p.costs.find((y) => y.id === a.milestone), k = p.controls.find((y) => y.id === a.milestone);
        for (const q of a.parts) { const f = p.phases.find((y) => y.id === q.phase)!; if (!(q.start && q.end && inside(q.start, q.end, f))) out.push(`${a.name}: dates inside ${name(q.phase)}`); if (c && !partOf(c, q.phase)) out.push(`${a.name}: ${c.name} is not in ${name(q.phase)}`); }
        if (!c && !k) out.push(`${a.name}: its milestone`);
        for (const b of a.after) { const y = p.activities.find((z) => z.id === b), end = y?.parts.map((q) => q.end).sort().pop() ?? '', start = a.parts.map((q) => q.start).sort()[0] ?? ''; if (end && start && start <= end) out.push(`${a.name} starts before ${y!.name} ends`); }
    }
    for (const i of p.items) { if (i.name.length < 3) out.push('A name for every item'); for (const q of i.parts) { const c = p.costs.find((y) => y.id === i.milestone); if (c && q.qty > 0 && !partOf(c, q.phase)) out.push(`${i.name}: ${c.name} is not in ${name(q.phase)}`); } }
    void x; return Array.from(new Set(out));
}
/** Allowed, but worth knowing. */
export function planNotes(p: Plan): string[] {
    const out: string[] = [], l = p.phases.filter((f) => f.start && f.end);
    l.forEach((a, i) => l.slice(i + 1).forEach((b) => { if (b.start <= a.end && a.start <= b.end) out.push(`${a.name} and ${b.name} overlap by ${days(b.start > a.start ? b.start : a.start, a.end < b.end ? a.end : b.end)} days`); }));
    for (const a of p.activities) { const c = p.costs.find((y) => y.id === a.milestone); for (const q of a.parts) { const m = partOf(c, q.phase); if (m?.start && m.end && q.start && q.end && (q.start < m.start || q.end > m.end)) { out.push(`${a.name} runs outside the dates of ${c!.name}`); break; } } }
    const open = p.items.filter((i) => !placed(i)).length; if (open) out.push(open === 1 ? 'One item has no category yet, so it cannot be bought' : `${open} items have no category yet, so they cannot be bought`);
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
    const l = p.activities.filter((a) => a.milestone === c.id).flatMap((a) => a.parts.filter((q) => q.phase === phase)), d = l.reduce((s, q) => s + Math.max(1, days(q.start, q.end)), 0);
    return l.length ? Math.round(l.reduce((s, q) => s + q.progress * Math.max(1, days(q.start, q.end)), 0) / d) : partOf(c, phase)?.progress ?? 0;
}
export const weightOf = (p: Plan, c: Cost, phase: string): number => { const q = partOf(c, phase), all = phaseMoney(p, phase); return q ? q.weight ?? (all > 0 ? Math.round((q.amount / all) * 10000) / 100 : 0) : 0; };
export function phaseProgress(p: Plan, phase: string): number {
    const l = p.costs.filter((c) => partOf(c, phase)), w = l.reduce((s, c) => s + weightOf(p, c, phase), 0);
    return l.length && w > 0 ? Math.round(l.reduce((s, c) => s + milestoneProgress(p, c, phase) * weightOf(p, c, phase), 0) / w) : 0;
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
        for (const f of next.phases) { const w = now.phases.find((x) => x.id === f.id); if (!w) at('sponsor', `New phase ${f.name}`); else if (w.start !== f.start || w.end !== f.end) at('sponsor', `${f.name} runs from ${f.start} to ${f.end}`); if (w && !same(phaseMoney(now, f.id), phaseMoney(next, f.id))) at('sponsor', `${f.name}: ${fmt(phaseMoney(now, f.id))} becomes ${fmt(phaseMoney(next, f.id))}`); if (w && w.owner?.uid !== f.owner?.uid) why.push(`${f.owner?.name ?? 'Nobody'} is responsible for ${f.name}`); }
        for (const w of now.phases) if (!next.phases.some((f) => f.id === w.id)) at('sponsor', `${w.name} is taken out`);
        if (!same(planTotal(now), total)) at('sponsor', `The plan changes from ${fmt(planTotal(now))} to ${fmt(total)}`);
        for (const w of now.costs) { const c = next.costs.find((x) => x.id === w.id); if (!c) { at(w.must ? 'sponsor' : 'lead', `${w.name} is taken out`); continue; } for (const f of next.phases) if (!same(partOf(w, f.id)?.amount ?? 0, partOf(c, f.id)?.amount ?? 0)) at('lead', `${c.name} in ${f.name}: ${fmt(partOf(w, f.id)?.amount ?? 0)} becomes ${fmt(partOf(c, f.id)?.amount ?? 0)}`); }
        for (const c of next.costs) if (!now.costs.some((x) => x.id === c.id)) at('lead', `New milestone ${c.name}, ${fmt(c.total)}`);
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
        const w = next.phases.find((x) => x.id === f.id), cut = (p: Plan) => JSON.stringify([p.costs.map((c) => [c.id, partOf(c, f.id)?.amount ?? 0, partOf(c, f.id)?.start ?? '', partOf(c, f.id)?.end ?? '']).filter((x) => x[1] || x[2]), p.activities.flatMap((a) => a.parts.filter((q) => q.phase === f.id).map((q) => [a.id, q.start, q.end, q.amount])), p.controls.filter((k) => k.phase === f.id).map((k) => k.id)]);
        if (!w || w.start !== f.start || w.end !== f.end || cut(now) !== cut(next)) return `${f.name} is closed. Its dates, money and milestones stay as they are.`;
    }
    return '';
}
/** The person responsible for one phase changes only that phase. */
export function outsidePhase(now: Plan, next: Plan, phase: string): string {
    const cut = (p: Plan) => JSON.stringify([p.phases.map((f) => [f.id, f.reason, f.name, f.start, f.end, f.owner?.uid ?? '', f.yearsTyped, f.years]), p.costs.flatMap((c) => c.parts.filter((q) => q.phase !== phase).map((q) => [c.id, c.name, q.phase, q.amount, q.start, q.end, q.weight])), p.controls.filter((k) => k.phase !== phase), p.activities.flatMap((a) => a.parts.filter((q) => q.phase !== phase).map((q) => [a.id, q.phase, q.start, q.end, q.amount])), p.items.flatMap((i) => i.parts.filter((q) => q.phase !== phase && q.qty > 0).map((q) => [i.id, q.phase, q.qty, i.price]))]);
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
        const acts = p.activities.filter((a) => a.milestone === c.id && a.parts.length);
        if (!acts.length) { const q = c.parts.filter((x) => x.start && x.end); if (q.length) out.push({ id: `T-9${c.id.slice(1).padStart(3, '0')}`, name: c.name, wbs: c.wbs, start: q.map((x) => x.start).sort()[0], end: q.map((x) => x.end).sort().pop()!, progress: Math.round(q.reduce((s, x) => s + x.progress * (x.amount || 1), 0) / q.reduce((s, x) => s + (x.amount || 1), 0)), owner: p.phases.find((f) => f.id === q[0].phase)?.owner?.name ?? '', milestone: false, budget: c.total, predecessors: [], resources: [], phases: q.map((x) => x.phase) }); continue; }
        const typed = sum(acts.flatMap((a) => a.parts.map((q) => q.amount))), span = (a: Activity) => a.parts.reduce((s, q) => s + Math.max(1, days(q.start, q.end)), 0), all = acts.reduce((s, a) => s + span(a), 0); let rest = r2(Math.max(0, c.total - typed));
        const spare = rest; acts.forEach((a, i) => { const share = i === acts.length - 1 ? rest : r2((spare * span(a)) / all); rest = r2(rest - share); out.push(taskOf(p, a, c.wbs, r2(share + sum(a.parts.map((q) => q.amount))))); });
    }
    for (const a of p.activities.filter((x) => x.milestone.startsWith('K') && x.parts.length)) out.push(taskOf(p, a, first, 0));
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
export interface RoughPhase { reason: string; name: string; start: string; finish: string; pct: number }
export const readRough = (raw: unknown): RoughPhase[] => arr(raw).slice(0, MAX.phases).map((x) => ({ reason: txt(x.reason, 12), name: txt(x.name, 90), start: date(x.start), finish: date(x.finish), pct: pctOf(x.pct) }));
export function roughGaps(l: RoughPhase[], start: string, finish: string): string[] {
    if (!l.length) return []; const out: string[] = [], all = l.reduce((s, x) => s + x.pct, 0);
    if (l.some((x) => !x.reason || x.name.length < 3)) out.push('A reason and a name for every phase');
    if (l.some((x) => !x.start || !x.finish || x.finish < x.start || (start && x.start < start) || (finish && x.finish > finish))) out.push('Dates for every phase, inside the start and finish of the project');
    if (Math.abs(all - 100) >= 0.005) out.push(`Phase money that adds up to 100% (now ${fmt(all)}%)`);
    return out;
}
/** One phase for each budget year between two dates, with money by days. */
export function phasesByYear(start: string, finish: string, startMonth: number, reason: string, label: (fy: number) => string): RoughPhase[] {
    const out: RoughPhase[] = []; if (!start || !finish || finish < start) return out; const all = days(start, finish); let from = start;
    for (let i = 0; i < MAX.phases && from <= finish; i++) { const fy = yearOf(from, startMonth), end = i === MAX.phases - 1 || yearEnd(fy, startMonth) > finish ? finish : yearEnd(fy, startMonth); out.push({ reason, name: `Year ${label(fy)}`, start: from, finish: end, pct: pctOf((days(from, end) / all) * 100) }); from = addDays(end, 1); }
    if (out.length) out[out.length - 1].pct = pctOf(100 - out.slice(0, -1).reduce((s, x) => s + x.pct, 0)); return out;
}
export interface StartLine { code: string; label: string; part: string; amount: number; note: string }
/** The first plan of an approved project, ready to complete: the rough phases, its scope lines under their milestones, the usual steps. */
export function starterPlan(x: { lists: Lists; lines: StartLine[]; rough: RoughPhase[]; start: string; finish: string; name: string; checks: string[]; must: Must[] }): Plan {
    const rough = x.rough.length ? x.rough : [{ reason: x.lists.reasons.find((e) => e.category && e.active)?.code ?? '', name: x.name.slice(0, 80) || 'Phase 1', start: x.start, finish: x.finish, pct: 100 }], p: Plan = { ...EMPTY, phases: [], costs: [], controls: [], activities: [], items: [] };
    for (const f of rough) p.phases.push(newPhase(p, { reason: f.reason, name: f.name, start: f.start, end: f.finish }));
    const cats = x.lists.costs.filter((e) => !e.category), catOf = (part: string) => cats.find((c) => (c.attrs.takes ?? '').split(',').includes(part)) ?? cats.find((c) => c.active)!, by = new Map<string, StartLine[]>();
    for (const l of x.lines.filter((y) => y.amount > 0)) { const c = catOf(l.part).code; by.set(c, [...(by.get(c) ?? []), l]); }
    for (const c of cats.filter((y) => by.has(y.code))) {
        const own = by.get(c.code)!, id = nextId(p.costs, 'M'), kind = ((c.attrs.item as ItemKind) || 'service');
        p.costs.push(settleCost({ id, wbs: id.slice(1), category: c.code, code: c.code, name: c.name, note: '', total: sum(own.map((l) => l.amount)), how: 'pct', must: false, parts: rough.map((f, i) => ({ phase: p.phases[i].id, pct: f.pct, amount: 0, start: f.start, end: f.finish, weight: null, progress: 0 })).filter((q) => q.pct > 0) }));
        for (const l of own) p.items.push({ id: nextId(p.items, 'I'), kind, category: '', categoryName: '', subcategory: '', subcategoryName: '', milestone: id, name: l.label.slice(0, 160), note: l.note.slice(0, 2000), uom: '', unit: '', price: l.amount, parts: share(rough.map((f) => f.pct)).map((qty, i) => ({ phase: p.phases[i].id, qty })).filter((q) => q.qty > 0), line: l.code, ask: '' });
    }
    for (const f of p.phases) p.controls.push(...usualControls(p, x.lists, f.id, x.checks));
    return withMust(p, x.lists, x.must);
}
/** Parts of one, in thousandths, that add up to one. Rounded down so that no phase gets more than its money. */
const share = (pcts: number[]) => { const out = pcts.map((x) => Math.floor(x * 10 + 1e-9) / 1000); return pcts.filter((x) => x > 0).length === 1 ? pcts.map((x) => (x > 0 ? 1 : 0)) : out; };
/** A project that runs already, as a plan with one phase: its budget lines, its schedule and the steps it has passed. */
export function planOf(p: Obj, lists: Lists, checks: string[]): Plan {
    const ch = obj(p.charter), tasks = arr(obj(p.schedule).tasks), dates = tasks.flatMap((t) => [date(t.start), date(t.end)]).filter(Boolean).sort(), start = date(ch.start) || dates[0] || date(txt(p.createdAt, 10)), end = [date(ch.finish), dates[dates.length - 1] ?? '', start].sort().pop()!, from = dates[0] && dates[0] < start ? dates[0] : start;
    const plan: Plan = { ...EMPTY, phases: [], costs: [], controls: [], activities: [], items: [] }, w = obj(p.manager); plan.phases.push(newPhase(plan, { reason: lists.reasons.find((e) => e.category && e.active)?.code ?? '', name: txt(p.name, 80) || 'Phase 1', start: from, end, owner: txt(w.uid, 128) ? { uid: txt(w.uid, 128), name: txt(w.name, 120), status: 'accepted', askedAt: '', at: '', note: '', manager: { uids: [], title: '', status: 'accepted', byName: '', at: '' } } : null }));
    const top = arr(p.wbs).filter((x) => !txt(x.parent, 12) && !txt(x.code, 12).includes('.')), cat = (name: string) => lists.costs.find((e) => !e.category && name.toLowerCase().split(/\W+/).some((s) => s.length > 4 && e.name.toLowerCase().includes(s.slice(0, 6)))) ?? null;
    for (const x of top) { const c = cat(txt(x.name, 120)); plan.costs.push({ id: `M${txt(x.code, 4)}`, wbs: txt(x.code, 12), category: c?.code ?? '', code: c?.code ?? '', name: txt(x.name, 120), note: '', total: pos(x.budget), how: 'pct', must: false, parts: [{ phase: 'F1', pct: 100, amount: pos(x.budget), start: from, end, weight: null, progress: 0 }] }); }
    for (const t of tasks.filter((x) => x.milestone !== true && date(x.start) && date(x.end))) { const c = plan.costs.find((y) => y.wbs === txt(t.wbs, 12).split('.')[0]) ?? plan.costs[0]; if (c && plan.activities.length < MAX.activities) plan.activities.push({ id: /^T-\d{3}$/.test(txt(t.id)) ? txt(t.id) : nextId(plan.activities, 'T-', 3), milestone: c.id, code: '', name: txt(t.name, 120), note: '', owner: null, after: arr(t.predecessors).map((y) => txt(y.id, 6)), parts: [{ phase: 'F1', start: date(t.start), end: date(t.end), amount: 0, progress: Math.round(pctOf(t.progress)) }] }); }
    plan.controls = usualControls(plan, lists, 'F1', checks); const at = checks.indexOf(txt(p.phase, 20)), dt = obj(p.phaseDates);
    for (const k of plan.controls) if (k.check && checks.indexOf(k.check) < at) k.done = { at: txt(obj(dt[k.check]).end, 30) || from, byName: '', note: '' };
    return readPlan(plan);
}
/** Cuts one phase into a phase for each budget year. Milestones and activities follow their own days, and money still adds up. */
export function splitByYear(p: Plan, id: string, startMonth: number, reason: string, label: (fy: number) => string, lists: Lists, checks: string[]): Plan {
    const f = p.phases.find((x) => x.id === id), years = f ? phasesByYear(f.start, f.end, startMonth, reason, label) : []; if (!f || years.length < 2) return p;
    const made: Phase[] = []; let n = Math.max(0, ...p.phases.map((x) => Number(x.id.slice(1)) || 0)); years.forEach((y, i) => made.push({ ...f, id: i ? `F${++n}` : f.id, reason, name: p.phases.length > 1 ? `${f.name}, ${label(yearOf(y.start, startMonth))}`.slice(0, 90) : y.name, start: y.start, end: y.finish, years: {}, yearsTyped: false }));
    const cut = (a: string, b: string) => made.map((m) => ({ phase: m.id, start: a > m.start ? a : m.start, end: b < m.end ? b : m.end })).filter((x) => x.start <= x.end), next: Plan = { ...p, phases: [...p.phases.filter((x) => x.id !== id), ...made].sort((a, b) => a.start.localeCompare(b.start)) };
    next.costs = p.costs.map((c) => { const q = partOf(c, id); if (!q) return c; const l = cut(q.start || f.start, q.end || f.end), all = l.reduce((s, x) => s + days(x.start, x.end), 0) || 1, w = l.map((x) => Math.round((days(x.start, x.end) / all) * 10000) / 100); if (w.length) w[w.length - 1] = Math.round((100 - w.slice(0, -1).reduce((s, x) => s + x, 0)) * 100) / 100; const money = sharePct(q.amount, w), one = c.parts.length === 1 && c.how === 'pct', got = l.map((x, i): Part => ({ ...x, pct: one ? w[i] : 0, amount: money[i], weight: null, progress: q.progress })); return settleCost({ ...c, how: one ? 'pct' : 'amount', parts: c.parts.flatMap((x) => (x === q ? got : [x])) }); });
    next.activities = p.activities.map((a) => ({ ...a, parts: a.parts.flatMap((q) => { if (q.phase !== id) return [q]; const l = cut(q.start || f.start, q.end || f.end), all = l.reduce((s, x) => s + days(x.start, x.end), 0) || 1, m = sharePct(q.amount, l.map((x) => (days(x.start, x.end) / all) * 100)); return l.map((x, i): ActPart => ({ ...x, amount: m[i] ?? 0, progress: q.progress })); }) }));
    // Items stay whole in the first year with enough money; the project manager shares them where needed.
    next.items = p.items.map((i) => { const q = i.parts.find((x) => x.phase === id), c = next.costs.find((x) => x.id === i.milestone); if (!q || !c) return i; const parts = c.parts.filter((x) => made.some((m) => m.id === x.phase)), all = sum(parts.map((x) => x.amount)); if (parts.length < 2 || !(all > 0)) return parts[0] ? { ...i, parts: [...i.parts.filter((x) => x !== q), { phase: parts[0].phase, qty: q.qty }] } : i; let left = q.qty; const got = parts.map((x, k) => { const v = k === parts.length - 1 ? qtyOf(left) : Math.floor(((q.qty * x.amount) / all) * 1000) / 1000; left -= v; return { phase: x.phase, qty: v }; }); return { ...i, parts: [...i.parts.filter((x) => x !== q), ...got.filter((x) => x.qty > 0)] }; });
    const lastId = made[made.length - 1].id; next.controls = p.controls.map((k) => (k.phase !== id || k.done ? k : { ...k, phase: k.check === 'closeout' || (k.must && !k.check && !k.step) ? lastId : k.date ? made.find((m) => k.date >= m.start && k.date <= m.end)?.id ?? k.phase : k.phase }));
    for (const m of made) next.controls = [...next.controls, ...usualControls(next, lists, m.id, checks)];
    return next;
}
/** Moves the open work of a phase to another one: what is not done, with the money that is not used yet. */
export function moveOpen(p: Plan, from: string, to: string, used: (milestone: string) => number): Plan {
    const t = p.phases.find((x) => x.id === to), a = p.phases.find((x) => x.id === from); if (!t || !a || from === to) return p; const inTo = (d: string, end: boolean) => (d >= t.start && d <= t.end ? d : end ? t.end : t.start);
    const next: Plan = { ...p, costs: p.costs.map((c) => { const q = partOf(c, from); if (!q || milestoneProgress(p, c, from) >= 100) return c; const spent = Math.min(q.amount, used(c.id)), move = r2(q.amount - spent), had = partOf(c, to), rest = c.parts.filter((x) => x !== q && x !== had); return settleCost({ ...c, how: 'amount', parts: [...rest, ...(spent > 0 ? [{ ...q, amount: spent, weight: null, progress: 100 }] : []), had ? { ...had, amount: r2(had.amount + move), weight: null } : { phase: to, pct: 0, amount: move, start: inTo(q.start, false), end: inTo(q.end, true), weight: null, progress: spent > 0 ? 0 : q.progress }] }); }),
        controls: p.controls.filter((k) => !(k.phase === from && !k.done && !k.step && p.controls.some((y) => y !== k && y.phase === to && y.code === k.code))).map((k) => (k.phase === from && !k.done && !k.step ? { ...k, phase: to, date: k.date ? inTo(k.date, true) : '' } : k)) };
    next.activities = p.activities.map((x) => { const q = x.parts.find((y) => y.phase === from); if (!q || q.progress >= 100) return x; const had = x.parts.find((y) => y.phase === to), rest = x.parts.filter((y) => y !== q && y !== had); return { ...x, parts: [...rest, had ? { ...had, amount: r2(had.amount + q.amount) } : { ...q, phase: to, start: inTo(q.start, false), end: inTo(q.end, true) }] }; });
    next.items = p.items.map((i) => { const c = p.costs.find((x) => x.id === i.milestone), q = i.parts.find((y) => y.phase === from); if (!c || !q || milestoneProgress(p, c, from) >= 100 || used(c.id) > 0) return i; const had = i.parts.find((y) => y.phase === to); return { ...i, parts: [...i.parts.filter((y) => y !== q && y !== had), { phase: to, qty: qtyOf(q.qty + (had?.qty ?? 0)) }] }; });
    return next;
}
