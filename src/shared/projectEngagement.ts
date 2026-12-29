import type { Plan } from './projectPlan';

// How quickly people answer in a project, and what runs late. Everything is worked out from the records; nobody types it.

const HOUR = 3_600_000, DAY = 86_400_000;
export const hoursBetween = (from: string, to: string) => { const h = (Date.parse(to) - Date.parse(from)) / HOUR; return Number.isFinite(h) ? Math.max(0, Math.round(h * 10) / 10) : 0; };
export const daysLate = (due: string, on: string) => { const n = (Date.parse(on.slice(0, 10)) - Date.parse(due)) / DAY; return Number.isFinite(n) ? Math.round(n) : 0; };

export interface Decision { uid: string; name: string; what: string; from: string; at: string; hours: number }
export interface Waiting { id: string; uid: string; name: string; what: string; step: string; since: string; hours: number; link: string }
interface Entry { at: string; by: string; byName: string; action: string }
const DECIDED = /^(scope confirmed by|price increase approved by|cost rejected)/, CHANGED = /^(scope added|scope changed|scope enabled again|scope checked again|price increased)/;
/** Answers on one scope. The clock of the first person starts with the last change, and that of the second with the first answer. */
export function scopeDecisions(history: Entry[], name: string, started: string): Decision[] {
    let since = started; const out: Decision[] = [];
    for (const h of history) {
        if (DECIDED.test(h.action)) { out.push({ uid: h.by, name: h.byName, what: `${name}: ${h.action}`, from: since || h.at, at: h.at, hours: hoursBetween(since || h.at, h.at) }); since = h.at; }
        else if (CHANGED.test(h.action)) since = h.at;
    }
    return out;
}
/** When a scope began to wait for the answer it waits for now. */
export const scopeSince = (history: Entry[], started: string) => [...history].reverse().find((h) => DECIDED.test(h.action) || CHANGED.test(h.action))?.at || started;

export interface PersonStats { uid: string; name: string; roles: string[]; answered: number; onTime: number; average: number | null; longest: number | null; open: number; openLate: number; oldest: number | null; milestonesLate: number; latest: Decision[] }
/** One row for each person: answers given, how many within the target, what waits and how long. */
export function peopleStats(done: Decision[], open: Waiting[], targetHours: number, late: Delay[], roles: Map<string, { name: string; roles: string[] }>): PersonStats[] {
    const ids = new Set([...roles.keys(), ...done.map((x) => x.uid), ...open.map((x) => x.uid)].filter(Boolean)), max = (l: number[]) => (l.length ? Math.max(...l) : null);
    return [...ids].map((uid) => {
        const d = done.filter((x) => x.uid === uid), w = open.filter((x) => x.uid === uid), hours = d.map((x) => x.hours);
        return { uid, name: roles.get(uid)?.name || d[0]?.name || w[0]?.name || 'Former user', roles: roles.get(uid)?.roles ?? [], answered: d.length, onTime: d.filter((x) => x.hours <= targetHours).length, average: d.length ? Math.round((hours.reduce((a, b) => a + b, 0) / d.length) * 10) / 10 : null, longest: max(hours), open: w.length, openLate: w.filter((x) => x.hours > targetHours).length, oldest: max(w.map((x) => x.hours)), milestonesLate: late.filter((x) => x.uid === uid && !x.done).length, latest: [...d].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30) };
    }).sort((a, b) => b.openLate - a.openLate || b.open - a.open || b.answered - a.answered || a.name.localeCompare(b.name));
}

export interface Delay { kind: 'phase' | 'milestone' | 'activity'; id: string; name: string; phase: string; due: string; days: number; /** Reached, but after its date. */ done: boolean; uid: string; who: string }
export interface Delivery { milestones: { total: number; dated: number; onTime: number; doneLate: number; late: number; ahead: number }; delays: Delay[] }
/** Dates of the plan against what was reached. `bought`: the purchases of the milestone passed its step. */
export function deliveryOf(p: Plan, bought: (k: Plan['controls'][number]) => boolean, today: string, manager: { uid: string; name: string }): Delivery {
    const delays: Delay[] = [], m = { total: p.controls.length, dated: 0, onTime: 0, doneLate: 0, late: 0, ahead: 0 };
    const boss = { uid: manager.uid, who: manager.name }, ofScope = (k: Plan['controls'][number]) => { const w = p.items.find((i) => i.id === k.scope)?.owner; return k.sent ? boss : w ? { uid: w.uid, who: w.name } : holder(k.phase); };
    const holder = (id: string) => { const w = p.phases.find((f) => f.id === id)?.owner; return w && w.status === 'accepted' ? { uid: w.uid, who: w.name } : { uid: manager.uid, who: manager.name }; }, phase = (id: string) => p.phases.find((f) => f.id === id)?.name ?? '';
    for (const k of p.controls) {
        if (!k.date) continue; m.dated++;
        // A milestone that follows purchases has no day of its own, so it only counts as reached.
        const done = !!k.done || (!!k.step && bought(k)), days = daysLate(k.date, k.done ? k.done.at : done ? k.date : today);
        if (done && days <= 0) m.onTime++; else if (done) m.doneLate++; else if (days > 0) m.late++; else m.ahead++;
        if (days > 0) delays.push({ kind: 'milestone', id: k.id, name: k.name, phase: phase(k.phase), due: k.date, days, done, ...ofScope(k) });
    }
    for (const f of p.phases) { const done = f.status === 'closed'; if (!f.end || (done && !f.closedAt)) continue; const days = daysLate(f.end, done ? f.closedAt : today); if (days > 0) delays.push({ kind: 'phase', id: f.id, name: f.name, phase: f.name, due: f.end, days, done, ...holder(f.id) }); }
    for (const a of p.activities) { const last = [...a.parts].sort((x, y) => x.end.localeCompare(y.end)).pop(); if (!last?.end || a.parts.every((q) => q.progress >= 100)) continue; const days = daysLate(last.end, today); if (days > 0) delays.push({ kind: 'activity', id: a.id, name: a.name, phase: phase(last.phase), due: last.end, days, done: false, ...(a.owner?.uid ? { uid: a.owner.uid, who: a.owner.name } : holder(last.phase)) }); }
    return { milestones: m, delays: delays.sort((a, b) => Number(a.done) - Number(b.done) || b.days - a.days) };
}
