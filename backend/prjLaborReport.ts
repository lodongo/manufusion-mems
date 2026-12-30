import { actualCost, addDays, addTo, estimate, noSum, personKey, plannedExtra, r2, versionOn, type AttendanceRow, type DaySheet, type PaidRow, type Stay, type Sum, type Version } from '../src/shared/laborModel';

// ----- The live cost of labor: one line, one scope or the whole project, in the currency of the project -----

export interface Extra { date: string; hours: number; people: string[] }
/** One supplier on one labor line, with everything that its cost needs. `fx` carries its currency to that of the project. */
export interface Unit { id: string; name: string; scope: string; line: string; fx: number; from: string; to: string; versions: Version[]; sheets: DaySheet[]; people: Array<{ id: string; name: string; badge: string; from: string; to: string; stay?: Stay }>; extra: Extra[] }
export interface Tally { key: string; name: string; people: number; hours: number; overtime: number; allowances: number; cost: number; waiting: number }

/** The rows of a supplier with the overtime that somebody approved: in the plan, or for that day. */
export function paidRows(u: Unit): PaidRow[] {
    const sheets = u.sheets.map((s) => { const m = versionOn(u.versions, s.date)?.model; return m ? { ...s, contractor: u.id, rows: s.rows.map((r): AttendanceRow => ({ ...r, approved: approvedOn(u, m, s.date, r) })) } : s; });
    return actualCost(u.versions, sheets, u.people.map((p) => ({ id: p.id, from: p.from, to: p.to, person: personKey(p.name, p.badge), ...(p.stay ? { stay: p.stay } : {}) })));
}
export const approvedOn = (u: Pick<Unit, 'extra'>, m: Version['model'], date: string, r: { worker: string; trade: string; shift: string }) => plannedExtra(m, r.trade, r.shift, date) + u.extra.filter((x) => x.date === date && (!x.people.length || x.people.includes(r.worker))).reduce((s, x) => s + x.hours, 0);
export const spentOf = (rows: PaidRow[]) => ({ all: r2(rows.reduce((s, r) => s + r.cost, 0)), confirmed: r2(rows.filter((r) => r.confirmed).reduce((s, r) => s + r.cost, 0)) });
const round = (s: Sum): Sum => { const out = { ...s } as unknown as Record<string, unknown>; for (const [k, v] of Object.entries(out)) out[k] = typeof v === 'number' ? r2(v) : Object.fromEntries(Object.entries(v as Record<string, number>).map(([a, b]) => [a, r2(b)])); return out as unknown as Sum; };
const scaled = (x: PaidRow, f: number): PaidRow => ({ ...x, labor: x.labor * f, overtime: x.overtime * f, extra: x.extra * f, total: x.total * f, cost: x.cost * f, allowances: Object.fromEntries(Object.entries(x.allowances).map(([k, v]) => [k, v * f])) });

export function reportOf(units: Unit[], day: string) {
    const sum = noSum(), names = { over: {} as Record<string, string>, allowances: {} as Record<string, string> }, rows: Array<PaidRow & { unit: Unit }> = [], planned = new Map<string, { people: number; hours: number; total: number }>(); let approved = 0;
    for (const u of units) {
        for (const x of paidRows(u)) {
            // Names, not codes: two suppliers may use one code for different things.
            const r = scaled(x, u.fx), named = (v: Record<string, number>, of: Record<string, string>) => Object.fromEntries(Object.entries(v).map(([k, n]) => [of[k] ?? k, n])); r.over = named(r.over, x.overNames); r.allowances = named(r.allowances, x.allowanceNames);
            addTo(sum, r, 1, u.versions.find((v) => v.rev === r.rev)!.model.marginPct); rows.push({ ...r, unit: u });
        }
        // The plan of a day is the plan that was in force on it, while this supplier was there.
        for (const v of u.versions) for (const d of estimate(v.model).days) if (versionOn(u.versions, d.date)?.rev === v.rev && d.date >= u.from && (!u.to || d.date <= u.to)) { const p = planned.get(d.date) ?? { people: 0, hours: 0, total: 0 }; p.people += d.people; p.hours += d.hours; p.total += d.total * u.fx; planned.set(d.date, p); approved += d.total * u.fx; }
    }
    for (const k of Object.keys(sum.over)) names.over[k] = k; for (const k of Object.keys(sum.allowances)) names.allowances[k] = k;
    const tally = (key: (r: (typeof rows)[number]) => string, name: (r: (typeof rows)[number]) => string): Tally[] => { const m = new Map<string, Tally & { who: Set<string> }>(); for (const r of rows) { const k = key(r), t = m.get(k) ?? { key: k, name: name(r), people: 0, hours: 0, overtime: 0, allowances: 0, cost: 0, waiting: 0, who: new Set<string>() }, up = 1 + r.unit.versions.find((x) => x.rev === r.rev)!.model.marginPct / 100; t.who.add(`${r.unit.id}|${r.worker}`); t.hours += r.hours; t.overtime += r.overtime * up; t.allowances += r.extra * up; t.cost += r.cost; if (!r.confirmed) t.waiting += r.cost; m.set(k, t); } return [...m.values()].map(({ who, ...t }) => ({ ...t, people: who.size, hours: r2(t.hours), overtime: r2(t.overtime), allowances: r2(t.allowances), cost: r2(t.cost), waiting: r2(t.waiting) })).sort((a, b) => b.cost - a.cost); };
    const last = rows.map((r) => r.date).sort().pop() ?? '', cut = last >= day ? day : addDays(day, -1), days = new Map<string, { date: string; plan: number; actual: number; hours: number; people: number; planPeople: number }>(), cost = (l: PaidRow[]) => r2(l.reduce((s, r) => s + r.cost, 0)), upTo = (f: (p: { hours: number; total: number }) => number, past: boolean) => r2([...planned].filter(([d]) => (d <= cut) === past).reduce((s, [, x]) => s + f(x), 0));
    for (const [date, p] of planned) days.set(date, { date, plan: p.total, actual: 0, hours: 0, people: 0, planPeople: p.people }); for (const r of rows) { const d = days.get(r.date) ?? { date: r.date, plan: 0, actual: 0, hours: 0, people: 0, planPeople: 0 }; d.actual += r.cost; d.hours += r.hours; if (r.hours > 0) d.people++; days.set(r.date, d); }
    const actual = cost(rows), confirmed = cost(rows.filter((r) => r.confirmed));
    return { cut, approved: r2(approved), planToDate: upTo((p) => p.total, true), planHours: upTo((p) => p.hours, true), actual, confirmed, waiting: r2(actual - confirmed), forecast: r2(actual + upTo((p) => p.total, false)), hours: r2(sum.hours), unpaid: r2(rows.reduce((s, r) => s + (r.unpaid ?? 0), 0)), stopped: r2(rows.reduce((s, r) => s + (r.stopped ?? 0), 0)), sum: round(sum), names,
        contractors: tally((r) => r.unit.id, (r) => r.unit.name), trades: tally((r) => r.tradeName.toLowerCase(), (r) => r.tradeName), scopes: tally((r) => r.unit.scope, (r) => r.unit.scope), lines: tally((r) => `${r.unit.scope}|${r.unit.line}`, (r) => r.unit.line),
        days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).map((d) => ({ ...d, plan: r2(d.plan), actual: r2(d.actual), hours: r2(d.hours) })), warnings: rows.flatMap((r) => r.notes.filter((x) => /more than|rest before|not approved/.test(x)).map((x) => ({ date: r.date, name: r.name, contractor: r.unit.name, note: x }))).slice(-200).reverse(), rows };
}
