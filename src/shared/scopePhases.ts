import { lineAmounts, mapTo, marksOf, nextId, purchaseShares, r2, sharePct, shareRow, type Activity, type Control, type Plan, type PlanItem, type Shares } from './projectPlan';

// A scope is in one or more phases, and each of its milestones in exactly one of them. A milestone that is needed in several
// phases is there once for each, with the phase behind its name, and the people say what part of the money each one carries.

/** The phases a scope is in, first to last. */
export const phasesOf = (p: Plan, i: PlanItem): string[] => p.phases.filter((f) => i.phases?.includes(f.id)).map((f) => f.id);
/** The same milestone in the phases it was split over, or the milestone alone. */
export const groupOf = (p: Plan, k: Control): Control[] => (k.split ? marksOf(p, k.scope ?? '').filter((x) => x.split === k.split) : [k]);
/** What part of the money of a scope each of its phases carries, in percent. */
export function phaseSplit(p: Plan, i: PlanItem): Record<string, number> {
    const own = marksOf(p, i.id), lines = lineAmounts(i), whole = lines.reduce((s, l) => s + l.amount, 0), out: Record<string, number> = {};
    for (const f of phasesOf(p, i)) out[f] = r2(own.filter((k) => k.phase === f).reduce((s, k) => s + (whole > 0 ? lines.reduce((t, l) => t + (l.amount / whole) * (shareRow(i, l.id)[k.id] ?? 0), 0) : shareRow(i, '*')[k.id] ?? 0), 0));
    return out;
}
export const sameSplit = (a: Record<string, number> | undefined, b: Record<string, number>) => !!a && Object.keys(a).length === Object.keys(b).length && Object.entries(b).every(([k, v]) => Math.abs((a[k] ?? -1) - v) < 0.005);
/** Empty when the parts can be used; otherwise what is wrong. */
export const ratioGap = (ratio: Record<string, number>): string => { const l = Object.values(ratio), all = r2(l.reduce((a, b) => a + b, 0)); return !l.length ? 'Choose at least one phase.' : l.some((x) => !(x >= 0)) ? 'Enter the percentage of each phase.' : Math.abs(all - 100) >= 0.005 ? `The phases must make 100%, now ${all}%.` : ''; };
const setRow = (shares: Shares | undefined, change: (row: Record<string, number>) => Record<string, number>): Shares => Object.fromEntries(Object.entries(shares ?? {}).map(([l, row]) => [l, Object.fromEntries(Object.entries(change({ ...row })).filter(([, v]) => v > 0))]));
/** Gives the work of one milestone to another. What is done there already is not there twice. */
function takeWork(p: Plan, l: Activity[], from: string, to: string): Activity[] {
    const phaseAt = (m: string) => p.controls.find((k) => k.id === m)?.phase;
    let out = l; const key = (a: Activity) => a.auto?.split(':').slice(0, 2).join(':'), loose = (a: Activity) => (a.auto?.split(':').length ?? 0) > 2 && !a.parts.some((q) => q.progress > 0);
    for (const a of l.filter((x) => x.milestone === from)) { const twin = key(a) ? out.find((x) => x.id !== a.id && x.milestone !== from && phaseAt(x.milestone) === phaseAt(to) && key(x) === key(a)) : undefined; if (twin && loose(a)) { out = out.filter((x) => x.id !== a.id); continue; } if (twin && loose(twin)) out = out.filter((x) => x.id !== twin.id); out = out.map((x) => (x.id === a.id ? mapTo(p, x, to) : x)); }
    return out;
}
/**
 * Puts one milestone in every phase of `ratio`, with that part of the money it carries. `Delivered` in two phases becomes
 * `Delivered_Phase 1` and `Delivered_Phase 2`, and each of its activities stays where it is until
 * someone says in which phases it is done. A phase left out loses its copy.
 */
export function spreadMark(p: Plan, id: string, ratio: Record<string, number>): Plan {
    const k = p.controls.find((x) => x.id === id), i = p.items.find((x) => x.id === k?.scope), wanted = p.phases.map((f) => f.id).filter((f) => f in ratio); if (!k || !i || !wanted.length) return p;
    const group = groupOf(p, k), base = (k.split || k.name).slice(0, 90), many = wanted.length > 1, stay = group.filter((x) => wanted.includes(x.phase)), src = stay[0] ?? group[0];
    let controls = p.controls.map((x) => { if (!group.includes(x)) return x; const { split: _s, ...rest } = x; void _s; return { ...rest, name: base, ...(many ? { split: base } : {}), ...(!stay.length && x === src ? { phase: wanted[0], date: '' } : {}) }; }), next: Plan = { ...p, controls };
    const at = new Map<string, string>(stay.length ? stay.map((x) => [x.phase, x.id]) : [[wanted[0], src.id]]), gone = group.filter((x) => ![...at.values()].includes(x.id));
    for (const f of wanted) {
        if (at.has(f)) continue;
        const mark: Control = { ...controls.find((x) => x.id === src.id)!, id: nextId(controls, 'K'), phase: f, date: '', sent: null, done: null }, n = controls.findIndex((x) => x.id === src.id) + at.size;
        controls = [...controls.slice(0, n), mark, ...controls.slice(n)]; at.set(f, mark.id); next = { ...next, controls };
    }
    const out = new Set(gone.map((x) => x.id)), home = at.get(src.phase) ?? [...at.values()][0]; let activities = next.activities; for (const x of gone) activities = takeWork(next, activities, x.id, home); if (!stay.length) activities = activities.map((a) => (a.milestone === src.id ? mapTo(next, a, src.id) : a));
    const ids = new Set(activities.map((a) => a.id)), shares = setRow(i.shares, (row) => { const sum = group.reduce((s, x) => s + (row[x.id] ?? 0), 0); let left = sum; group.forEach((x) => { delete row[x.id]; }); const last = [...wanted].reverse().find((f) => ratio[f] > 0); wanted.forEach((f) => { const v = f === last ? left : Math.round(((sum * ratio[f]) / 100) * 1e8) / 1e8; left -= v; row[at.get(f)!] = Math.round(v * 1e8) / 1e8; }); return row; });
    return { ...next, controls: controls.filter((x) => !out.has(x.id)), activities: activities.map((a) => ({ ...a, after: a.after.filter((x) => ids.has(x) && x !== a.id) })), items: p.items.map((x) => (x === i ? { ...x, shares, phases: [...new Set([...(x.phases ?? []), ...wanted])] } : x)) };
}
/** Puts a milestone of a scope in one more phase, without money, so that work can be done there. */
export function addCopy(p: Plan, id: string, phase: string): Plan {
    const k = p.controls.find((x) => x.id === id); if (!k?.scope || k.phase === phase || groupOf(p, k).some((x) => x.phase === phase)) return p;
    const base = (k.split || k.name).slice(0, 90), n = p.controls.indexOf(k) + 1, twin: Control = { ...k, id: nextId(p.controls, 'K'), split: base, phase, date: '', sent: null, done: null };
    return { ...p, controls: [...p.controls.slice(0, n).map((x) => (x === k ? { ...x, split: base } : x)), twin, ...p.controls.slice(n)], items: p.items.map((i) => (i.id === k.scope ? { ...i, phases: [...new Set([...(i.phases ?? []), phase])] } : i)) };
}
/** The open milestone that carries most of the money of a scope. */
export const payingMark = (p: Plan, i: PlanItem): Control | undefined => marksOf(p, i.id).filter((k) => !k.done && !k.sent).reduce<Control | undefined>((b, k) => (!b || (shareRow(i, '*')[k.id] ?? 0) > (shareRow(i, '*')[b.id] ?? 0) ? k : b), undefined);
/**
 * Puts a scope in the phases of `ratio` and shares its money over them. A phase that gets money and has no milestone of the
 * scope yet takes a copy of the one that carries most. Lines with their own percentages keep them.
 */
export function spreadScope(p: Plan, id: string, ratio: Record<string, number>): Plan {
    const wanted = p.phases.map((f) => f.id).filter((f) => f in ratio), i = p.items.find((x) => x.id === id); if (!i || !wanted.length) return p;
    let next: Plan = { ...p, items: p.items.map((x) => (x === i ? { ...x, phases: wanted } : x)) }; const now = () => next.items.find((x) => x.id === id)!;
    if (!marksOf(p, id).length) return next;
    const bare = wanted.filter((f) => ratio[f] > 0 && !marksOf(next, id).some((k) => k.phase === f)), pays = payingMark(next, i);
    if (pays) for (const f of bare) next = addCopy(next, pays.id, f);
    const row = now().shares?.['*'] ?? {}, own = marksOf(next, id), last = [...wanted].reverse().find((f) => ratio[f] > 0), out: Record<string, number> = {}; let left = 100;
    for (const f of wanted) {
        const l = own.filter((k) => k.phase === f), part = f === last ? Math.round(left * 1e8) / 1e8 : ratio[f], had = l.reduce((s, k) => s + (row[k.id] ?? 0), 0); left -= part; let rest = part; if (!l.length || !(part > 0)) continue;
        l.forEach((k, n) => { const v = n === l.length - 1 ? rest : had > 0 ? Math.round(((row[k.id] ?? 0) / had) * part * 1e8) / 1e8 : 0; rest = Math.round((rest - v) * 1e8) / 1e8; if (v > 0) out[k.id] = v; });
    }
    return { ...next, items: next.items.map((x) => (x.id === id ? { ...x, shares: { ...x.shares, '*': out }, phases: [...new Set([...wanted])] } : x)) };
}
/** Before the open milestones of one phase go to another: a copy that is there already takes the money and the work of its twin. */
export function joinCopies(p: Plan, from: string, to: string): Plan {
    let next = p;
    for (const k of p.controls.filter((x) => x.split && x.phase === from && !x.done && !x.sent)) {
        const twin = groupOf(next, k).find((x) => x.phase === to); if (!twin || twin.done || next.activities.some((a) => a.milestone === k.id && a.parts.some((q) => q.progress > 0))) continue;
        next = { ...next, controls: next.controls.filter((x) => x.id !== k.id), activities: takeWork(next, next.activities, k.id, twin.id), items: next.items.map((i) => (i.id === k.scope ? { ...i, shares: setRow(i.shares, (row) => { row[twin.id] = Math.round(((row[twin.id] ?? 0) + (row[k.id] ?? 0)) * 1e8) / 1e8; delete row[k.id]; return row; }) } : i)) };
    }
    return next;
}
/** The phases a scope is ordered in, each with the phases whose money its order carries: its own and those until the next order. */
export function orderPhases(p: Plan, i: PlanItem): Map<string, string[]> {
    const po = p.activities.filter((a) => a.auto === `${i.id}:po` || a.auto?.startsWith(`${i.id}:po:`)).map((a) => a.milestone), at = new Set((po.length ? po : i.homes?.po ?? []).map((m) => p.controls.find((k) => k.id === m)?.phase)), all = phasesOf(p, i), buys = all.filter((f) => at.has(f)), out = new Map<string, string[]>(buys.map((f) => [f, []]));
    if (buys.length) for (const f of all) out.get([...buys].reverse().find((b) => all.indexOf(b) <= all.indexOf(f)) ?? buys[0])!.push(f);
    return out;
}
/**
 * What can be bought of one line of a scope. Ordered in several phases, the line comes once for each of them with the money that
 * order carries. Things that cannot be divided evenly, such as one machine, stay one purchase that all its phases pay.
 */
export function purchaseParts(p: Plan, i: PlanItem, l: { line: string; kind: string; qty: number; budget: number }): Array<{ phase: string; qty: number; budget: number; pct: number }> {
    const by = new Map<string, number>(); for (const s of purchaseShares(p, i, l.line)) by.set(s.phase, (by.get(s.phase) ?? 0) + s.pct);
    const orders = [...orderPhases(p, i)].map(([phase, l]) => ({ phase, pct: l.reduce((s, f) => s + (by.get(f) ?? 0), 0) })).filter((x) => x.pct > 0);
    const whole = [{ phase: '', qty: l.qty, budget: l.budget, pct: 100 }]; if (orders.length < 2) return whole;
    const one = l.kind === 'service' && l.qty === 1, list = orders.map(({ phase, pct }) => ({ phase, pct, qty: one ? 1 : Math.round(l.qty * pct * 10) / 1000 })); if (!one && list.some((x) => Math.abs(x.qty - Math.round(x.qty)) > 0.0005 || !(x.qty > 0))) return whole;
    const money = sharePct(l.budget, list.map((x) => x.pct)); return list.map((x, n) => ({ ...x, qty: one ? 1 : Math.round(x.qty), budget: money[n], pct: r2(x.pct) }));
}
