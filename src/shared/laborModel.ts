/**
 * The labor model of a project: its calendar, shifts, overtime, rates and allowances, the crews that are planned, and the
 * arithmetic that turns a day of work into money. The estimate, the simulation and the attendance of contractors all use
 * the same sums, so a plan and what it really costs can be compared. No database access.
 */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Obj[]) : []);
const txt = (v: unknown, n = 120) => String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const fail = (m: string): never => { throw new Error(m); };
const DAY = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const goodDay = (v: unknown): v is string => typeof v === 'string' && DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
export const goodTime = (v: unknown): v is string => typeof v === 'string' && TIME.test(v);
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const weekDay = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** The Monday of the week a day is in. */
export const mondayOf = (d: string) => addDays(d, -((weekDay(d) + 6) % 7));
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Monday first, as people read a week. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const num = (v: unknown, what: string, min: number, max: number) => { const n = v === '' || v === null || v === undefined ? 0 : Number(v); if (!Number.isFinite(n) || n < min || n > max) fail(`${what}: use ${min} to ${max.toLocaleString('en-US')}.`); return r2(n); };

// ----- What a project configures -----

export const DAY_KIND = { full: 'Working day', half: 'Half day', off: 'Rest day' } as const;
export type DayKind = keyof typeof DAY_KIND;
/** One day of the week. `hours` are paid at the normal rate; the rest is overtime. `type` pays the whole day as this overtime. */
export interface WeekDayRule { kind: DayKind; hours: number; min: number; type: string }
export const SPECIAL_KIND = { holiday: 'Public holiday', closed: 'Site closed', half: 'Half day', work: 'Extra working day' } as const;
export type SpecialKind = keyof typeof SPECIAL_KIND;
export interface SpecialDay { id: string; date: string; name: string; kind: SpecialKind; /** Every year on this day. */ yearly: boolean; /** Hours at the normal rate on a half or extra working day. */ hours: number; /** Overtime type of people who work on it. */ type: string; /** Paid at the normal rate to people who do not work on it. */ paid: boolean }
export interface Shift { id: string; name: string; start: string; end: string; breakMin: number; /** Minutes before the start that people report. */ reportMin: number; /** Whether the reporting time is paid. */ reportPaid: boolean; /** Minutes late that are accepted. */ graceMin: number; /** Least hours paid when someone works it. */ minHours: number; days: number[] }
export const OT_WHEN = { hours: 'After normal hours', day: 'Rest days and holidays', window: 'Between two times' } as const;
export type OtWhen = keyof typeof OT_WHEN;
export const OT_HOW = { factor: 'Times the normal rate', add: 'Added to each hour', rate: 'Own rate per hour' } as const;
export type OtHow = keyof typeof OT_HOW;
export interface OvertimeType { code: string; name: string; when: OtWhen; /** Overtime hours of the day before this one starts. */ after: number; from: string; to: string; how: OtHow; value: number }
export const TRIGGER = { day: 'Hours of the day', week: 'Hours of the week', both: 'Day or week, whichever comes first' } as const;
export type Trigger = keyof typeof TRIGGER;
export const PAY_BY = { hour: 'Hour', day: 'Day', week: 'Week', month: 'Month' } as const;
export type PayBy = keyof typeof PAY_BY;
export interface Trade { id: string; name: string; by: PayBy; rate: number; /** Own rate per hour for an overtime type, in place of its general rule. */ over: Record<string, number>; minHours: number }
export const ALLOWANCE = { perdiem: 'Per diem', meal: 'Meals', hotel: 'Hotel', transfer: 'Transport to and from hotel', transport: 'Transport to site', mileage: 'Mileage', phone: 'Phone and data', safety: 'Safety wear', medical: 'Medical', visa: 'Travel papers', tools: 'Tools', night: 'Night work', height: 'Work at height', hazard: 'Hazardous work' } as const;
export type AllowanceKind = keyof typeof ALLOWANCE;
/** Where someone sleeps while they work here. It decides which allowances they get. */
export const STAY = { resident: 'Resident, goes home', visitor: 'Non-resident, hosted' } as const;
export type Stay = keyof typeof STAY;
export const PAID_TO = { all: 'Residents and non-residents', resident: 'Residents only', visitor: 'Non-residents only' } as const;
export type PaidTo = keyof typeof PAID_TO;
/** Who usually gets an allowance: people who drive home need no hotel, people in a hotel no mileage from home. */
export const usualFor = (k: AllowanceKind): PaidTo => (['hotel', 'transfer', 'perdiem', 'visa'].includes(k) ? 'visitor' : ['mileage', 'transport'].includes(k) ? 'resident' : 'all');
export const ALLOWANCE_PER = { day: 'Day worked', night: 'Night away', hour: 'Hour worked', week: 'Week worked', month: 'Month worked', once: 'Once for each person', km: 'Kilometre', trip: 'Trip' } as const;
export type AllowancePer = keyof typeof ALLOWANCE_PER;
/** `qty`: kilometres or trips a day. `least`: hours of the day from which it is paid. Empty lists mean everyone. */
export interface Allowance { id: string; kind: AllowanceKind; name: string; per: AllowancePer; amount: number; qty: number; least: number; trades: string[]; shifts: string[]; /** Missing: everyone. */ who?: PaidTo }
export interface Limits { day: number; week: number; /** Hours of rest between two shifts. */ rest: number }
export interface Crew { id: string; name: string; trade: string; shift: string; people: number; start: string; end: string; /** Contractor of this project. */ contractor: string; /** Scope that it works for. */ scope: string; /** Overtime planned on each working day. */ extra: number; /** Also works on rest days and on public holidays. */ rest: boolean; holidays: boolean; /** Share of the people expected on a normal day. */ present: number; /** Numbers of the people who are hosted, from 1. The others go home. */ hosted?: number[]; /** Days added to its usual days, and days taken out, as touched in the calendar. */ on?: string[]; off?: string[] }
/** A reason why people wait or do work again, with the part of the rate that is still paid. */
export const STOP_WHO = { us: 'Our delay', supplier: "Supplier's own", nobody: 'Nobody, such as weather' } as const;
export type StopWho = keyof typeof STOP_WHO;
export interface StopReason { id: string; name: string; who: StopWho; pct: number }
/** Minutes around a shift in which people can sign in and out: before its reporting time, after its start, and after its end. */
export interface Gate { early: number; late: number; out: number }
export interface LaborModel {
    start: string; end: string; week: WeekDayRule[]; special: SpecialDay[]; shifts: Shift[]; trigger: Trigger; /** Normal hours of a week, for a weekly trigger. */ weekHours: number; overtime: OvertimeType[];
    least: { hours: number; per: 'day' | 'week' }; limits: Limits; trades: Trade[]; allowances: Allowance[]; crews: Crew[]; /** Margin of the contractors and reserve, on labor and allowances. */ marginPct: number; reservePct: number;
    /** Days back that a contractor can still ask for a correction. */ backDays: number;
    stops: StopReason[]; /** Part of a usual day that a day of travel or mobilization pays. */ travelPct: number; gate: Gate;
}
const day = (kind: DayKind, hours: number, type = ''): WeekDayRule => ({ kind, hours, min: 0, type });
export const DEFAULT_LABOR: LaborModel = {
    start: '', end: '', week: [day('off', 0, 'REST'), ...[1, 2, 3, 4, 5].map(() => day('full', 8)), day('half', 4)], special: [],
    shifts: [{ id: 'S1', name: 'Day', start: '08:00', end: '17:00', breakMin: 60, reportMin: 15, reportPaid: false, graceMin: 10, minHours: 0, days: [1, 2, 3, 4, 5, 6] }],
    trigger: 'both', weekHours: 44, overtime: [{ code: 'OT1', name: 'Overtime', when: 'hours', after: 0, from: '', to: '', how: 'factor', value: 1.5 }, { code: 'REST', name: 'Rest day', when: 'day', after: 0, from: '', to: '', how: 'factor', value: 2 }, { code: 'HOL', name: 'Public holiday', when: 'day', after: 0, from: '', to: '', how: 'factor', value: 2 }],
    least: { hours: 0, per: 'day' }, limits: { day: 12, week: 60, rest: 11 }, trades: [], allowances: [], crews: [], marginPct: 0, reservePct: 0, backDays: 2,
    stops: [{ id: 'R1', name: 'Waiting for us: material, drawing, permit', who: 'us', pct: 100 }, { id: 'R2', name: 'Weather', who: 'nobody', pct: 50 }, { id: 'R3', name: "Supplier's own delay", who: 'supplier', pct: 0 }, { id: 'R4', name: 'Rework of own mistakes', who: 'supplier', pct: 0 }],
    travelPct: 100, gate: { early: 30, late: 60, out: 60 },
};
const dates = (v: unknown, a: string, b: string) => [...new Set((Array.isArray(v) ? v : []).filter(goodDay))].filter((d) => d >= a && d <= b).sort().slice(0, 1500);
const ids = (v: unknown, known: string[]) => [...new Set((Array.isArray(v) ? v : []).map((x) => txt(x, 12)))].filter((x) => known.includes(x));
const pick = <T extends object>(v: unknown, of: T, what: string): keyof T => { const k = String(v ?? ''); if (!Object.prototype.hasOwnProperty.call(of, k)) fail(`${what}.`); return k as keyof T; };
/** Hours of a shift that are worked: from start to end, less the break. */
export const shiftHours = (s: Pick<Shift, 'start' | 'end' | 'breakMin'>) => { const n = mins(s.end) - mins(s.start); return r2(((n > 0 ? n : n + 1440) - s.breakMin) / 60); };

/** Reads and checks a model. Throws an Error with the message to show. `loose` lets an unfinished draft be kept. */
export function readLabor(raw: unknown): LaborModel {
    const o = obj(raw), D = DEFAULT_LABOR, start = txt(o.start, 10), end = txt(o.end, 10);
    if ((start && !goodDay(start)) || (end && !goodDay(end)) || (start && end && end < start)) fail('Calendar: the last day comes after the first day.');
    if (start && end && daysBetween(start, end) > 3660) fail('Calendar: plan 10 years at most.');
    const seen = new Set<string>(), uniq = (id: string, what: string) => { if (!id || seen.has(id)) fail(`${what}: used twice.`); seen.add(id); return id; };
    const overtime = arr(o.overtime ?? D.overtime).slice(0, 30).map((x, i): OvertimeType => {
        const name = txt(x.name, 60), at = name || `Overtime ${i + 1}`; if (name.length < 2) fail(`${at}: enter a name.`);
        const when = pick(x.when, OT_WHEN, `${at}: choose when it applies`), how = pick(x.how, OT_HOW, `${at}: choose how it is paid`), from = txt(x.from, 5), to = txt(x.to, 5);
        if (when === 'window' && (!goodTime(from) || !goodTime(to) || from === to)) fail(`${at}: enter from and to.`);
        const value = num(x.value, `${at}, what is paid`, 0, how === 'factor' ? 10 : 1e9); if (how === 'factor' && value < 1) fail(`${at}: it cannot pay less than the normal rate.`); if (how === 'rate' && !(value > 0)) fail(`${at}: enter the rate.`);
        return { code: uniq(txt(x.code, 10).toUpperCase().replace(/[^A-Z0-9]/g, '') || `T${i + 1}`, at), name, when, after: when === 'hours' ? num(x.after, `${at}, starts after`, 0, 24) : 0, from: when === 'window' ? from : '', to: when === 'window' ? to : '', how, value };
    });
    const dayType = (v: unknown, at: string) => { const t = txt(v, 10); if (t && !overtime.some((x) => x.code === t && x.when === 'day')) fail(`${at}: choose an overtime type for rest days and holidays.`); return t; };
    const week = WEEK.map((name, i): WeekDayRule => { const x = obj((Array.isArray(o.week) ? o.week : D.week)[i]), kind = pick(x.kind, DAY_KIND, `${name}: choose how it is worked`); return { kind, hours: kind === 'off' ? 0 : num(x.hours, `${name}, normal hours`, kind === 'half' ? 0.5 : 1, 24), min: num(x.min, `${name}, least hours paid`, 0, 24), type: dayType(x.type, name) }; });
    if (week.every((d) => d.kind === 'off')) fail('Calendar: keep at least one working day in the week.');
    const special = arr(o.special ?? []).slice(0, 300).map((x, i): SpecialDay => { const name = txt(x.name, 80), at = name || 'Special day'; if (!goodDay(x.date)) fail(`${at}: choose the date.`); if (name.length < 2) fail(`${txt(x.date, 10)}: enter a name.`); const kind = pick(x.kind, SPECIAL_KIND, `${at}: choose what kind of day it is`); return { id: `D${i + 1}`, date: String(x.date), name, kind, yearly: x.yearly === true, hours: kind === 'half' || kind === 'work' ? num(x.hours, `${at}, normal hours`, 0.5, 24) : 0, type: dayType(x.type, at), paid: kind === 'holiday' && x.paid === true }; }).sort((a, b) => a.date.localeCompare(b.date));
    if (new Set(special.map((x) => x.date)).size !== special.length) fail('Calendar: a date is declared twice.');
    const shifts = arr(o.shifts ?? D.shifts).slice(0, 12).map((x, i): Shift => {
        const name = txt(x.name, 40), at = name ? `Shift ${name}` : `Shift ${i + 1}`; if (name.length < 2) fail(`${at}: enter a name.`); if (!goodTime(x.start) || !goodTime(x.end) || x.start === x.end) fail(`${at}: enter its start and end.`);
        const s: Shift = { id: uniq(txt(x.id, 6), at), name, start: String(x.start), end: String(x.end), breakMin: Math.round(num(x.breakMin, `${at}, break`, 0, 480)), reportMin: Math.round(num(x.reportMin, `${at}, reporting time`, 0, 240)), reportPaid: x.reportPaid === true, graceMin: Math.round(num(x.graceMin, `${at}, late minutes accepted`, 0, 240)), minHours: num(x.minHours, `${at}, least hours paid`, 0, 24), days: [...new Set((Array.isArray(x.days) ? x.days : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() };
        if (!(shiftHours(s) > 0)) fail(`${at}: the break is longer than the shift.`); if (!s.days.length) fail(`${at}: choose its days.`); return s;
    });
    if (!shifts.length) fail('Add at least one shift.');
    const trades = arr(o.trades ?? []).slice(0, 100).map((x, i): Trade => { const name = txt(x.name, 80), at = name || `Specialization ${i + 1}`; if (name.length < 2) fail(`${at}: enter a name.`); const over: Record<string, number> = {}; for (const [k, v] of Object.entries(obj(x.over))) if (overtime.some((t) => t.code === k) && Number(v) > 0) over[k] = num(v, `${at}, overtime rate`, 0, 1e9); return { id: uniq(txt(x.id, 6), at), name, by: pick(x.by, PAY_BY, `${at}: choose what the rate is for`), rate: num(x.rate, `${at}, rate`, 0, 1e10), over, minHours: num(x.minHours, `${at}, least hours paid`, 0, 24) }; });
    if (new Set(trades.map((x) => x.name.toLowerCase())).size !== trades.length) fail('A specialization is there twice.');
    const allowances = arr(o.allowances ?? []).slice(0, 60).map((x, i): Allowance => { const kind = pick(x.kind, ALLOWANCE, `Allowance ${i + 1}: choose its kind`), name = txt(x.name, 80) || ALLOWANCE[kind], per = pick(x.per, ALLOWANCE_PER, `${name}: choose how it is counted`), counted = per === 'km' || per === 'trip', a = { id: uniq(txt(x.id, 6), name), kind, name, per, amount: num(x.amount, `${name}, amount`, 0, 1e9), qty: counted ? num(x.qty, `${name}, ${per === 'km' ? 'kilometres' : 'trips'} a day`, 0, 5000) : 1, least: ['day', 'km', 'trip'].includes(per) ? num(x.least, `${name}, hours before it is paid`, 0, 24) : 0, trades: ids(x.trades, trades.map((t) => t.id)), shifts: ids(x.shifts, shifts.map((s) => s.id)), ...(x.who === 'resident' || x.who === 'visitor' ? { who: x.who as PaidTo } : {}) }; if (!(a.amount > 0)) fail(`${name}: enter the amount.`); return a; });
    const crews = arr(o.crews ?? []).slice(0, 200).map((x, i): Crew => {
        const name = txt(x.name, 80), at = name || `Crew ${i + 1}`, trade = txt(x.trade, 6), shift = txt(x.shift, 6), a = txt(x.start, 10), b = txt(x.end, 10); if (name.length < 2) fail(`${at}: enter a name.`);
        if (!trades.some((t) => t.id === trade)) fail(`${at}: choose the specialization.`); if (!shifts.some((s) => s.id === shift)) fail(`${at}: choose the shift.`); if (!goodDay(a) || !goodDay(b) || b < a) fail(`${at}: enter the first and the last day.`); if (daysBetween(a, b) > 3660) fail(`${at}: plan 10 years at most.`);
        const people = Number(x.people); if (!Number.isInteger(people) || people < 1 || people > 5000) fail(`${at}: enter 1 to 5,000 people.`);
        const hosted = [...new Set((Array.isArray(x.hosted) ? x.hosted : []).map(Number))].filter((k) => Number.isInteger(k) && k >= 1 && k <= people).sort((k, l) => k - l), on = dates(x.on, a, b), off = dates(x.off, a, b).filter((d) => !on.includes(d));
        return { id: uniq(txt(x.id, 6), at), name, trade, shift, people, start: a, end: b, contractor: txt(x.contractor, 60), scope: txt(x.scope, 20), extra: num(x.extra, `${at}, overtime a day`, 0, 16), rest: x.rest === true, holidays: x.holidays === true, present: x.present === undefined ? 100 : num(x.present, `${at}, people present`, 1, 100), ...(hosted.length ? { hosted } : {}), ...(on.length ? { on } : {}), ...(off.length ? { off } : {}) };
    });
    const gate = obj(o.gate ?? D.gate), stops = arr(o.stops ?? D.stops).slice(0, 30).map((x, i): StopReason => { const name = txt(x.name, 80); if (name.length < 3) fail(`Reason ${i + 1} for standby: enter a name.`); return { id: uniq(txt(x.id, 6) || `R${i + 1}`, name), name, who: pick(x.who, STOP_WHO, `${name}: choose who causes it`), pct: num(x.pct, `${name}, part of the rate`, 0, 100) }; });
    const least = obj(o.least ?? D.least), limits = obj(o.limits ?? D.limits), L = { day: num(limits.day, 'Longest working day', 1, 24), week: num(limits.week, 'Longest working week', 1, 168), rest: num(limits.rest, 'Rest between shifts', 0, 24) };
    if (L.week < L.day) fail('Limits: the hours of a week cannot be less than those of a day.');
    if (week.some((d) => d.hours > L.day)) fail(`Calendar: a day has more normal hours than the longest working day of ${L.day}.`);
    const trigger = pick(o.trigger ?? D.trigger, TRIGGER, 'Overtime: choose what starts it');
    return { start, end, week, special, shifts, trigger, weekHours: num(o.weekHours ?? D.weekHours, 'Normal hours of a week', trigger === 'day' ? 0 : 1, 168), overtime, least: { hours: num(least.hours, 'Least hours paid', 0, least.per === 'week' ? 168 : 24), per: least.per === 'week' ? 'week' : 'day' }, limits: L, trades, allowances, crews, marginPct: num(o.marginPct, 'Contractor margin', 0, 100), reservePct: num(o.reservePct, 'Reserve', 0, 100), backDays: Math.round(num(o.backDays ?? D.backDays, 'Days back for corrections', 0, 31)), stops, travelPct: num(o.travelPct ?? D.travelPct, 'Pay of a travel day', 0, 200), gate: { early: Math.round(num(gate.early, 'Sign-in before the shift', 0, 240)), late: Math.round(num(gate.late, 'Sign-in after the start', 0, 480)), out: Math.round(num(gate.out, 'Sign-out after the end', 0, 480)) } };
}
/** Overtime and least hours have one place each: the overtime types, and the least hours of the plan. Own values of a specialization or a shift, from before, are dropped when a plan is changed. With `agreed`, the terms of a supplier, the values it agreed stay as they are or are removed, never changed. */
export function oneRule(m: LaborModel, agreed?: LaborModel): LaborModel {
    const least = (v: number, had?: number) => (had && v === had ? v : 0);
    return { ...m, trades: m.trades.map((t) => { const was = agreed?.trades.find((x) => x.id === t.id); return { ...t, over: Object.fromEntries(Object.entries(t.over).filter(([k, v]) => was?.over[k] === v)), minHours: least(t.minHours, was?.minHours) }; }), shifts: m.shifts.map((s) => ({ ...s, minHours: least(s.minHours, agreed?.shifts.find((x) => x.id === s.id)?.minHours) })) };
}
/** What a plan needs before labor lines can be added: its dates, a specialization with its rate, and an overtime type. */
export function setupGaps(m: LaborModel): string[] {
    const out: string[] = [];
    if (!m.start || !m.end) out.push('Enter the first and the last day of the calendar.');
    if (!m.trades.length) out.push('Add the specializations and their rates.');
    for (const t of m.trades) if (!(t.rate > 0)) out.push(`${t.name}: enter the rate.`);
    if (!m.overtime.length) out.push('Add at least one overtime type.');
    return out;
}
/** What still stops a model from being approved. */
export function laborGaps(m: LaborModel): string[] {
    const out = setupGaps(m); if (!m.crews.length) out.push('Add at least one labor line.');
    for (const c of m.crews) if (m.start && m.end && (c.start < m.start || c.end > m.end)) out.push(`${c.name}: its days are outside the calendar.`);
    return out;
}

// ----- The calendar -----

export interface DayInfo { date: string; kind: DayKind | 'holiday' | 'closed'; hours: number; min: number; type: string; paid: boolean; name: string }
export const specialOf = (m: LaborModel, d: string) => m.special.find((x) => x.date === d) ?? m.special.find((x) => x.yearly && x.date.slice(5) === d.slice(5) && x.date < d);
export function dayInfo(m: LaborModel, d: string): DayInfo {
    const w = m.week[weekDay(d)], s = specialOf(m, d); if (!s) return { date: d, kind: w.kind, hours: w.hours, min: w.min, type: w.type, paid: false, name: '' };
    if (s.kind === 'half' || s.kind === 'work') return { date: d, kind: s.kind === 'half' ? 'half' : 'full', hours: s.hours, min: Math.min(w.min, s.hours), type: s.type, paid: false, name: s.name };
    // A holiday on a day of rest gives nobody a paid day.
    return { date: d, kind: s.kind, hours: w.hours, min: w.min, type: s.type || w.type, paid: s.paid && w.kind !== 'off', name: s.name };
}
export const works = (i: DayInfo) => i.kind === 'full' || i.kind === 'half';
/** Whether a crew comes on a day, by its shift, the calendar and what is planned for it. */
export function comes(m: LaborModel, c: Crew, i: DayInfo): boolean {
    const s = m.shifts.find((x) => x.id === c.shift); if (!s || i.date < c.start || i.date > c.end || i.kind === 'closed' || c.off?.includes(i.date)) return false; if (c.on?.includes(i.date)) return true;
    return i.kind === 'holiday' ? c.holidays : i.kind === 'off' ? c.rest : s.days.includes(weekDay(i.date)) || !!specialOf(m, i.date);
}
/** The days on which a crew works. */
export function daysOf(m: LaborModel, c: Crew): string[] { const out: string[] = []; if (c.start && c.end) for (let d = c.start; d <= c.end; d = addDays(d, 1)) if (comes(m, c, dayInfo(m, d))) out.push(d); return out; }
/** A crew that works on exactly these days: its first and last day follow, and only what differs from its usual days is kept. */
export function withDays(m: LaborModel, c: Crew, list: string[]): Crew {
    const want = [...new Set(list)].filter((d) => (!m.start || d >= m.start) && (!m.end || d <= m.end) && dayInfo(m, d).kind !== 'closed').sort(), { on: _on, off: _off, ...bare } = c; void _on; void _off; if (!want.length) return { ...bare, off: daysOf(m, bare) };
    const next: Crew = { ...bare, start: want[0], end: want[want.length - 1] }, usual = new Set(daysOf(m, next)), have = new Set(want), on = want.filter((d) => !usual.has(d)), off = [...usual].filter((d) => !have.has(d)); return { ...next, ...(on.length ? { on } : {}), ...(off.length ? { off } : {}) };
}
/** One planned person of a crew: a reference until a real person takes its place. */
export interface Seat { id: string; name: string; crew: string; no: number; trade: string; tradeName: string; shift: string; stay: Stay; start: string; end: string }
/** Every planned person, numbered through all lines of a specialization: Electrician 1, Electrician 2. */
export function seatsOf(m: LaborModel): Seat[] { const next = new Map<string, number>(); return m.crews.flatMap((c) => { const t = m.trades.find((x) => x.id === c.trade), from = next.get(c.trade) ?? 0; next.set(c.trade, from + c.people); return Array.from({ length: c.people }, (_, i): Seat => ({ id: `${c.id}-${i + 1}`, name: `${t?.name ?? c.name} ${from + i + 1}`, crew: c.id, no: i + 1, trade: c.trade, tradeName: t?.name ?? '', shift: c.shift, stay: c.hosted?.includes(i + 1) ? 'visitor' : 'resident', start: c.start, end: c.end })); }); }
const clockOf = (n: number) => { const t = ((Math.round(n) % 1440) + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

// ----- One person, day by day -----

/** Work of one person on one day. A shift over midnight belongs to the day it starts. */
export interface Worked { date: string; shift: string; start: string; end: string; breakMin: number; /** Real kilometres or trips, by allowance. */ qty?: Record<string, number>; /** Overtime hours that somebody approved. Missing: every hour counts, as in a plan. */ approved?: number; /** Hours of standby or rework in this shift, by reason. */ stops?: Array<{ id: string; hours: number }>; /** A day of travel or mobilization. */ travel?: boolean; /** Missing: only allowances for everyone are paid. */ stay?: Stay }
export interface PaidDay { date: string; hours: number; normal: number; /** Hours by overtime type. */ over: Record<string, number>; /** Hours paid and not worked: least hours and paid holidays. */ idle: number; labor: number; overtime: number; allowances: Record<string, number>; extra: number; total: number; notes: string[]; /** Overtime worked without an approval: shown, not paid. */ unpaid?: number; /** Hours of standby and rework. */ stopped?: number }
const span = (w: Worked): [number, number] => { const a = (Date.parse(`${w.date}T00:00:00Z`) / 60_000) + mins(w.start), n = mins(w.end) - mins(w.start); return [a, a + (n > 0 ? n : n + 1440)]; };
/** Normal hours of a usual week. Weekly and monthly rates are divided by it. */
export const usualWeek = (m: LaborModel) => (m.trigger !== 'day' && m.weekHours > 0 ? m.weekHours : m.week.reduce((s, d) => s + d.hours, 0));
export const usualDay = (m: LaborModel) => Math.max(...m.week.map((d) => d.hours), 1);
export const hourRate = (m: LaborModel, t: Trade) => (t.by === 'hour' ? t.rate : t.by === 'day' ? t.rate / usualDay(m) : t.by === 'week' ? t.rate / usualWeek(m) : t.rate / ((usualWeek(m) * 52) / 12));
export const overRate = (m: LaborModel, t: Trade, code: string) => { const o = m.overtime.find((x) => x.code === code), n = hourRate(m, t); return !o ? n : t.over[code] || (o.how === 'factor' ? n * o.value : o.how === 'add' ? n + o.value : o.value); };
/** Minutes of a shift that are normal on a day: none on a day of rest, fewer on a half day. */
export function normalMinutes(m: LaborModel, s: Shift | undefined, i: DayInfo): number { if (!s || !works(i) || !(s.days.includes(weekDay(i.date)) || specialOf(m, i.date))) return 0; const whole = Math.round(shiftHours(s) * 60); return i.kind === 'half' ? Math.min(whole, i.hours * 60) : whole; }
const inWindow = (t: number, a: number, b: number) => (a < b ? t >= a && t < b : t >= a || t < b);
/** Nights in a row between two days of work that still count as away from home. */
const AWAY = 4;
/**
 * Pays the days of one person. Where two overtime types meet, the one that pays more counts; they are never added up.
 * `within` is the time the person belongs to the project, for paid holidays and the least hours of a week.
 */
export function payDays(m: LaborModel, t: Trade, days: Worked[], within: { start: string; end: string }): PaidDay[] {
    const out: PaidDay[] = [], base = hourRate(m, t), list = [...days].sort((a, b) => span(a)[0] - span(b)[0]), dayUsed = new Map<string, number>(), overUsed = new Map<string, number>(), weekNormal = new Map<string, number>(), rows = new Map<string, PaidDay>();
    const tiers = m.overtime.filter((x) => x.when === 'hours').sort((a, b) => a.after - b.after), windows = m.overtime.filter((x) => x.when === 'window'), rate = new Map(m.overtime.map((x) => [x.code, overRate(m, t, x.code)]));
    const blank = (date: string): PaidDay => ({ date, hours: 0, normal: 0, over: {}, idle: 0, labor: 0, overtime: 0, allowances: {}, extra: 0, total: 0, notes: [] }), rowOf = (date: string) => { let x = rows.get(date); if (!x) { x = blank(date); rows.set(date, x); out.push(x); } return x; };
    let lastEnd = -Infinity; const away = new Set<string>();
    for (const w of list) {
        const info = dayInfo(m, w.date), row = rowOf(w.date), wk = mondayOf(w.date), s = m.shifts.find((x) => x.id === w.shift);
        if (w.travel) { const h = (usualDay(m) * m.travelPct) / 100; row.idle += h; row.labor += h * base; row.notes.push('Travel or mobilization'); away.add(w.date); continue; }
        const [a0, b0] = span(w), a = a0; let b = b0, len = b - a - w.breakMin; if (len <= 0) continue;
        // Without an approval the day ends for pay where its normal hours end.
        if (w.approved !== undefined) { const top = normalMinutes(m, s, info) + Math.round(w.approved * 60); if (len > top) { if (len - top > 15) row.unpaid = (row.unpaid ?? 0) + (len - top) / 60; if (len - top > 15) row.notes.push(`${r2((len - top) / 60)} hours of overtime not approved`); len = Math.max(0, top); b = a + len + w.breakMin; if (!len) continue; } }
        if (m.limits.rest > 0 && a - lastEnd < m.limits.rest * 60 && a - lastEnd >= 0) row.notes.push(`Less than ${m.limits.rest} hours of rest before this shift`); lastEnd = Math.max(lastEnd, b);
        // The break is taken in the middle of the shift.
        const half = Math.floor(len / 2), parts: Array<[number, number]> = w.breakMin > 0 ? [[a, a + half], [a + half + w.breakMin, b]] : [[a, b]];
        for (const [from, to] of parts) for (let at = from; at < to;) {
            const used = dayUsed.get(w.date) ?? 0, ot = overUsed.get(w.date) ?? 0, wn = weekNormal.get(wk) ?? 0, clock = ((at % 1440) + 1440) % 1440; let step = to - at;
            const cut = (n: number) => { if (n > 0 && n < step) step = n; };
            // A rest day or holiday with its own overtime has the length of a usual day before the later tiers start.
            const dayLeft = m.trigger === 'week' && !info.type ? Infinity : (info.type ? usualDay(m) : info.hours) * 60 - used, weekLeft = m.trigger === 'day' || info.type ? Infinity : m.weekHours * 60 - wn, late = dayLeft <= 0 || weekLeft <= 0; if (!late) { cut(dayLeft); cut(weekLeft); }
            let code = '', pay = base; const offer = (c: string) => { const v = rate.get(c); if (v !== undefined && (v > pay || (!code && v >= pay))) { code = c; pay = v; } };
            if (info.type) offer(info.type);
            if (late) { const now = tiers.filter((x) => ot >= x.after * 60).pop(); if (now) offer(now.code); const next = tiers.find((x) => x.after * 60 > ot); if (next) cut(next.after * 60 - ot); }
            for (const x of windows) { const f = mins(x.from), g = mins(x.to), on = inWindow(clock, f, g), edge = on ? g : f; if (on) offer(x.code); cut(((edge - clock + 1440) % 1440) || 1440); }
            const money = (step / 60) * pay;
            if (code) { row.over[code] = (row.over[code] ?? 0) + step / 60; row.overtime += money; } else { row.normal += step / 60; row.labor += money; }
            row.hours += step / 60; dayUsed.set(w.date, used + step); if (late) overUsed.set(w.date, ot + step); else if (!info.type) weekNormal.set(wk, wn + step); at += step;
        }
        if (s?.reportPaid && s.reportMin > 0) { row.idle += s.reportMin / 60; row.labor += (s.reportMin / 60) * base; }
        const least = Math.max(info.min, s?.minHours ?? 0, t.minHours, m.least.per === 'day' ? m.least.hours : 0); if (row.hours + 1e-9 < least) { const top = least - row.hours; row.idle += top; row.labor += top * base; row.notes.push(`Paid for the least of ${least} hours`); }
        for (const x of w.stops ?? []) { const why = m.stops.find((y) => y.id === x.id), h = Math.min(x.hours, row.hours - (row.stopped ?? 0)); if (!why || !(h > 0)) continue; const cut = h * base * (1 - why.pct / 100), here = Math.min(cut, row.labor); row.labor -= here; row.overtime = Math.max(0, row.overtime - (cut - here)); row.stopped = (row.stopped ?? 0) + h; row.notes.push(`${r2(h)} hours: ${why.name}, paid ${why.pct}%`); }
        if (row.hours > m.limits.day + 1e-9) row.notes.push(`${r2(row.hours)} hours, more than ${m.limits.day} in a day`);
    }
    const weeks = new Map<string, PaidDay[]>(); for (const x of rows.values()) if (x.hours > 0) weeks.set(mondayOf(x.date), [...(weeks.get(mondayOf(x.date)) ?? []), x]);
    for (const [wk, l] of weeks) {
        const hours = l.reduce((s, x) => s + x.hours, 0); l.sort((x, y) => x.date.localeCompare(y.date)); const last = l[l.length - 1]; if (hours > m.limits.week + 1e-9) last.notes.push(`${r2(hours)} hours, more than ${m.limits.week} in a week`);
        for (let i = 0; i < 7; i++) { const d = addDays(wk, i), info = dayInfo(m, d); if (info.paid && info.hours > 0 && d >= within.start && d <= within.end && !(rows.get(d)?.hours)) { const x = rowOf(d); x.idle += info.hours; x.labor += info.hours * base; x.notes.push(`${info.name}: paid day off`); } }
        // A week that the person joined or left in the middle counts for the part that it has.
        if (m.least.per === 'week' && m.least.hours > 0) { let all = 0, mine = 0; for (let i = 0; i < 7; i++) { const d = addDays(wk, i), n = m.week[weekDay(d)].hours; all += n; if (d >= within.start && d <= within.end) mine += n; } const least = all > 0 ? (m.least.hours * mine) / all : m.least.hours, paid = hours + [...rows.values()].filter((x) => mondayOf(x.date) === wk).reduce((s, x) => s + x.idle, 0); if (paid + 1e-9 < least) { last.idle += least - paid; last.labor += (least - paid) * base; last.notes.push(`Paid for the least of ${r2(least)} hours in the week`); } }
    }
    // Allowances: once for each day, night, week, month or person, whatever the number of shifts of the day.
    const byDate = [...rows.values()].filter((x) => x.hours > 0 || away.has(x.date)).sort((x, y) => x.date.localeCompare(y.date)), shiftsOf = (d: string) => list.filter((w) => w.date === d);
    for (const al of m.allowances) {
        if (al.trades.length && !al.trades.includes(t.id)) continue; const seen = new Set<string>(), give = (x: PaidDay, n: number) => { if (n > 0) x.allowances[al.id] = (x.allowances[al.id] ?? 0) + n * al.amount; }; let before = '';
        for (const x of byDate) {
            const mine = shiftsOf(x.date); if (al.who && al.who !== 'all' && !mine.some((w) => w.stay === al.who)) continue; if (al.shifts.length && !mine.some((w) => al.shifts.includes(w.shift))) continue;
            if (al.per === 'day') { if (x.hours >= al.least) give(x, 1); } else if (al.per === 'hour') give(x, x.hours);
            else if (al.per === 'km' || al.per === 'trip') { const real = mine.map((w) => w.qty?.[al.id]).filter((v): v is number => typeof v === 'number'); if (real.length) give(x, real.reduce((s, v) => s + v, 0)); else if (x.hours >= al.least) give(x, al.qty); }
            else if (al.per === 'night') { const gap = before ? daysBetween(before, x.date) : 1; give(x, gap <= AWAY ? gap : 1); before = x.date; }
            else { const k = al.per === 'once' ? 'x' : al.per === 'week' ? mondayOf(x.date) : x.date.slice(0, 7); if (!seen.has(k)) { seen.add(k); give(x, 1); } }
        }
    }
    for (const x of out) { x.extra = Object.values(x.allowances).reduce((s, v) => s + v, 0); x.total = x.labor + x.overtime + x.extra; }
    return out.sort((x, y) => x.date.localeCompare(y.date));
}

// ----- The estimate -----

export interface Sum { hours: number; normal: number; over: Record<string, number>; idle: number; labor: number; overtime: number; allowances: Record<string, number>; extra: number; net: number; margin: number; reserve: number; total: number }
export const noSum = (): Sum => ({ hours: 0, normal: 0, over: {}, idle: 0, labor: 0, overtime: 0, allowances: {}, extra: 0, net: 0, margin: 0, reserve: 0, total: 0 });
export function addTo(s: Sum, x: Pick<PaidDay, 'hours' | 'normal' | 'over' | 'idle' | 'labor' | 'overtime' | 'allowances' | 'extra' | 'total'>, times: number, marginPct = 0, reservePct = 0): Sum {
    s.hours += x.hours * times; s.normal += x.normal * times; s.idle += x.idle * times; s.labor += x.labor * times; s.overtime += x.overtime * times; s.extra += x.extra * times; for (const [k, v] of Object.entries(x.over)) s.over[k] = (s.over[k] ?? 0) + v * times; for (const [k, v] of Object.entries(x.allowances)) s.allowances[k] = (s.allowances[k] ?? 0) + v * times;
    const net = x.total * times, margin = (net * marginPct) / 100, reserve = ((net + margin) * reservePct) / 100; s.net += net; s.margin += margin; s.reserve += reserve; s.total += net + margin + reserve; return s;
}
export interface DayPlan { date: string; people: number; hours: number; total: number }
export interface CrewCost { crew: Crew; days: number; sum: Sum; notes: string[] }
export interface Estimate { sum: Sum; crews: CrewCost[]; /** By specialization. */ trades: Array<{ id: string; name: string; people: number; sum: Sum }>; days: DayPlan[]; peak: number; finish: string; notes: string[] }
/** What a crew does on its days: its shift, a shorter one on a half day, and its planned overtime on a full day. */
export function plannedDays(m: LaborModel, c: Crew): Worked[] {
    const s = m.shifts.find((x) => x.id === c.shift), out: Worked[] = []; if (!s || !c.start || !c.end) return out; const whole = Math.round(shiftHours(s) * 60);
    for (let d = c.start; d <= c.end; d = addDays(d, 1)) { const i = dayInfo(m, d); if (!comes(m, c, i)) continue; const short = i.kind === 'half' && i.hours * 60 < whole, net = short ? i.hours * 60 : whole, brk = short && net <= 300 ? 0 : s.breakMin, len = Math.min(1439, net + brk + (short ? 0 : Math.round(c.extra * 60))); out.push({ date: d, shift: s.id, start: s.start, end: clockOf(mins(s.start) + len), breakMin: brk }); }
    return out;
}
/** Why the planned hours of a crew are too long, or empty. Nothing over the longest day, the longest week or the least rest can be planned. */
export function excessOf(m: LaborModel, c: Crew): string {
    let last = -Infinity; const weeks = new Map<string, number>();
    for (const w of plannedDays(m, c)) {
        const [a, b] = span(w), h = r2((b - a - w.breakMin) / 60), wk = mondayOf(w.date), all = (weeks.get(wk) ?? 0) + h; weeks.set(wk, all);
        if (h > m.limits.day + 1e-9) return `${c.name}: ${h} hours in a day. The longest is ${m.limits.day}.`; if (all > m.limits.week + 1e-9) return `${c.name}: ${r2(all)} hours in the week of ${wk}. The longest is ${m.limits.week}.`;
        if (m.limits.rest > 0 && a - last < m.limits.rest * 60) return `${c.name}: only ${r2((a - last) / 60)} hours of rest between two shifts. The least is ${m.limits.rest}.`; last = b;
    }
    return '';
}
/** The first crew that is planned over the limits, or on no day at all. With `had`, only crews that changed are looked at. */
export const excess = (m: LaborModel, had?: LaborModel): string => { for (const c of m.crews) { if (had?.crews.some((x) => JSON.stringify(x) === JSON.stringify(c))) continue; const e = daysOf(m, c).length ? excessOf(m, c) : `${c.name}: choose at least one working day.`; if (e) return e; } return ''; };
/** The model of one person: the crew it belongs to, with this person alone. Without a planned place, its specialization and shift count. */
export interface OnePerson { trade: string; shift: string; seat?: string; stay?: Stay | ''; from: string; to: string }
export function onePerson(m: LaborModel, p: OnePerson, until = ''): LaborModel {
    const own = m.crews.filter((c) => (p.seat ? c.id === p.seat.split('-')[0] : c.trade === p.trade && c.shift === p.shift)), base: Crew[] = own.length ? own : [{ id: 'C1', name: 'Extra person', trade: p.trade, shift: p.shift, people: 1, start: p.from, end: p.to || until || m.end || p.from, contractor: '', scope: '', extra: 0, rest: false, holidays: false, present: 100 }], last = [p.to, until].filter(Boolean).sort()[0] ?? '';
    // Two lines of one specialization can cover one day: a person counts once.
    let after = ''; const crews = base.map((c): Crew => { const { hosted: _h, ...x } = c; void _h; const start = [c.start, p.from, after].sort().pop()!, end = last && last < c.end ? last : c.end; if (end >= start) after = addDays(end, 1); return { ...x, trade: p.trade, shift: p.shift, people: 1, present: 100, start, end, ...(p.stay === 'visitor' ? { hosted: [1] } : {}) }; }).filter((c) => c.end >= c.start);
    return { ...m, crews };
}
/** The most overtime a day that still fits, in half hours. */
export function mostExtra(m: LaborModel, c: Crew): number { if (excessOf(m, { ...c, extra: 0 })) return 0; let lo = 0, hi = 32; while (lo < hi) { const k = Math.ceil((lo + hi) / 2); if (excessOf(m, { ...c, extra: k / 2 })) hi = k - 1; else lo = k; } return lo / 2; }
export function estimate(m: LaborModel): Estimate {
    const sum = noSum(), byDay = new Map<string, DayPlan>(), trades = new Map<string, { id: string; name: string; people: number; sum: Sum }>(), notes = new Set<string>(); let finish = '';
    const crews = m.crews.map((c): CrewCost => {
        const own = noSum(), t = m.trades.find((x) => x.id === c.trade); if (!t) return { crew: c, days: 0, sum: own, notes: [] };
        const plan = plannedDays(m, c), hosted = c.hosted?.length ?? 0, split = m.allowances.some((a) => a.who && a.who !== 'all'), groups = (split ? [['resident', c.people - hosted], ['visitor', hosted]] as Array<[Stay, number]> : [[undefined, c.people]] as Array<[undefined, number]>).filter(([, k]) => k > 0).map(([stay, k]) => ({ k, list: payDays(m, t, stay ? plan.map((w) => ({ ...w, stay })) : plan, c) })), list = groups[0].list, said = new Map<string, number>(), g = trades.get(t.id) ?? { id: t.id, name: t.name, people: 0, sum: noSum() }; g.people += c.people; trades.set(t.id, g);
        for (const { k, list: l } of groups) for (const x of l) { const n = (k * c.present) / 100; addTo(own, x, n, m.marginPct, m.reservePct); addTo(sum, x, n, m.marginPct, m.reservePct); addTo(g.sum, x, n, m.marginPct, m.reservePct); const d = byDay.get(x.date) ?? { date: x.date, people: 0, hours: 0, total: 0 }; if (x.hours > 0) { d.people += k; if (x.date > finish) finish = x.date; } d.hours += x.hours * n; d.total += x.total * n * (1 + m.marginPct / 100) * (1 + m.reservePct / 100); byDay.set(x.date, d); if (l === list) for (const y of x.notes) if (/more than|rest before/.test(y)) said.set(y, (said.get(y) ?? 0) + 1); }
        const words = [...said].map(([k, v]) => `${k}${v > 1 ? `, ${v} times` : ''}`); for (const w of words) notes.add(`${c.name}: ${w}`); return { crew: c, days: list.filter((x) => x.hours > 0).length, sum: own, notes: words };
    });
    const days = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)); return { sum, crews, trades: [...trades.values()].sort((a, b) => b.sum.total - a.sum.total), days, peak: days.reduce((p, d) => Math.max(p, d.people), 0), finish, notes: [...notes] };
}

// ----- Simulation -----

/** What people try. `asIs` leaves a weekday as it is. `keepWork` holds the hours of work and moves the last day. */
export interface Knobs { people: number; extra: number; present: number; ratePct: number; allowancePct: number; saturday: 'asIs' | DayKind; sunday: 'asIs' | DayKind; keepWork: boolean }
export const NO_KNOBS: Knobs = { people: 0, extra: 0, present: 0, ratePct: 0, allowancePct: 0, saturday: 'asIs', sunday: 'asIs', keepWork: true };
export function readKnobs(raw: unknown): Knobs { const o = obj(raw), n = (v: unknown, a: number, b: number) => Math.max(a, Math.min(b, Number(v) || 0)), d = (v: unknown): Knobs['saturday'] => (v === 'full' || v === 'half' || v === 'off' ? v : 'asIs'); return { people: n(o.people, -90, 300), extra: n(o.extra, -8, 8), present: n(o.present, -90, 90), ratePct: n(o.ratePct, -90, 300), allowancePct: n(o.allowancePct, -100, 300), saturday: d(o.saturday), sunday: d(o.sunday), keepWork: o.keepWork !== false }; }
const daily = (m: LaborModel, c: Crew) => { const t = m.trades.find((x) => x.id === c.trade); return t ? plannedDays(m, c).map((w) => { const [a, b] = span(w); return { date: w.date, hours: ((b - a - w.breakMin) / 60) * ((c.people * c.present) / 100) }; }) : []; };
const firstOf = (n: number) => Array.from({ length: Math.max(0, n) }, (_, i) => i + 1);
export function simulate(m: LaborModel, k: Knobs): LaborModel {
    const usual = usualDay(m), as = (i: number, v: Knobs['saturday']): WeekDayRule => { const w = m.week[i]; return v === 'asIs' || v === w.kind ? w : v === 'off' ? { ...w, kind: 'off', hours: 0 } : { ...w, kind: v, hours: v === 'half' ? Math.max(0.5, usual / 2) : usual }; }, week = m.week.map((w, i) => (i === 6 ? as(6, k.saturday) : i === 0 ? as(0, k.sunday) : w));
    const open = (v: Knobs['saturday'], i: number, l: number[]) => (v === 'full' || v === 'half' ? [...new Set([...l, i])].sort() : l), next: LaborModel = { ...m, week, shifts: m.shifts.map((s) => ({ ...s, days: open(k.sunday, 0, open(k.saturday, 6, s.days)) })), trades: m.trades.map((t) => ({ ...t, rate: r2(t.rate * (1 + k.ratePct / 100)), over: Object.fromEntries(Object.entries(t.over).map(([c, v]) => [c, r2(v * (1 + k.ratePct / 100))])) })), allowances: k.allowancePct <= -100 ? [] : m.allowances.map((a) => ({ ...a, amount: r2(a.amount * (1 + k.allowancePct / 100)) })) };
    next.crews = m.crews.map((c) => {
        const x: Crew = { ...c, people: Math.max(1, Math.round(c.people * (1 + k.people / 100))), ...(c.hosted?.length ? { hosted: firstOf(Math.round((c.hosted.length * Math.max(1, Math.round(c.people * (1 + k.people / 100)))) / c.people)) } : {}), extra: Math.max(0, r2(c.extra + k.extra)), present: Math.max(1, Math.min(100, c.present + k.present)) }; if (!k.keepWork) return x;
        const want = daily(m, c).reduce((s, d) => s + d.hours, 0), far = { ...x, end: addDays(c.start, Math.min(3660, (daysBetween(c.start, c.end) + 1) * 12 + 60)) }; if (!(want > 0)) return x; let got = 0, end = x.start; for (const d of daily(next, far)) { got += d.hours; end = d.date; if (got + 1e-6 >= want) break; } return { ...x, end };
    });
    const last = next.crews.map((c) => c.end).sort().pop(); if (last && next.end && last > next.end) next.end = last; return next;
}

// ----- Attendance -----

export const PRESENCE = { present: 'Present', travel: 'Travel', absent: 'Absent', sick: 'Sick', leave: 'Leave' } as const;
export type Presence = keyof typeof PRESENCE;
export interface AttendanceRow { worker: string; name: string; trade: string; shift: string; scope: string; presence: Presence; start: string; end: string; breakMin: number; qty: Record<string, number>; note: string; approved?: number; stops?: Array<{ id: string; hours: number }>; stay?: Stay }
export interface AllowedWorker { id: string; name: string; trade: string; shift: string; scope: string; from: string; to: string }
/** Reads a day that a contractor sent. Only people allowed on site on that day can be on it. */
export function readDay(raw: unknown, m: LaborModel, date: string, allowed: AllowedWorker[], sending: boolean): AttendanceRow[] {
    const seen = new Set<string>(), out: AttendanceRow[] = [], moving = m.allowances.filter((a) => a.per === 'km' || a.per === 'trip');
    for (const x of arr(raw).slice(0, 1000)) {
        const id = txt(x.worker, 20), w = allowed.find((y) => y.id === id); if (!w || date < w.from || (w.to && date > w.to)) fail('Only people allowed on site on this day can be entered. Reload the page.'); const who = w!; if (seen.has(id)) fail(`${who.name} is entered twice.`); seen.add(id);
        const presence = pick(x.presence, PRESENCE, `${who.name}: choose present or absent`), here = presence === 'present', shift = m.shifts.find((s) => s.id === txt(x.shift, 6)) ?? fail(`${who.name}: choose the shift.`), start = txt(x.start, 5), end = txt(x.end, 5), breakMin = here ? Math.round(num(x.breakMin, `${who.name}, break`, 0, 480)) : 0;
        if (here) { if (!goodTime(start)) fail(`${who.name}: enter the time in.`); if (end && (!goodTime(end) || end === start)) fail(`${who.name}: check the time out.`); if (sending && !end) fail(`${who.name}: enter the time out.`); if (end) { const [a, b] = span({ date, shift: shift.id, start, end, breakMin }); if (b - a - breakMin <= 0) fail(`${who.name}: the break is longer than the time on site.`); if (b - a > 1080) fail(`${who.name}: more than 18 hours on site. Check the times.`); } }
        const qty: Record<string, number> = {}; if (here) for (const a of moving) { const v = obj(x.qty)[a.id]; if (v !== undefined && v !== '' && v !== null) qty[a.id] = num(v, `${who.name}, ${a.name}`, 0, 5000); }
        out.push({ worker: id, name: who.name, trade: who.trade, shift: shift.id, scope: who.scope, presence, start: here ? start : '', end: here ? end : '', breakMin, qty, note: txt(x.note, 200) });
    }
    if (sending && !out.length) fail('Enter who was on site.'); return out;
}
/** What a time says against the shift: late, or gone early. */
export function lateBy(m: LaborModel, r: Pick<AttendanceRow, 'shift' | 'start' | 'presence'>): number { const s = m.shifts.find((x) => x.id === r.shift); if (!s || r.presence !== 'present' || !r.start) return 0; const n = mins(r.start) - mins(s.start); return n > s.graceMin && n < 720 ? n : 0; }

export interface DaySheet { contractor: string; date: string; status: 'open' | 'sent' | 'returned' | 'confirmed'; rows: AttendanceRow[] }
export interface Version { rev: number; from: string; model: LaborModel }
/** The model in force on a day. A new one starts on a Monday, so days already paid keep their rates. */
export const versionOn = (l: Version[], d: string): Version | undefined => [...l].sort((a, b) => a.from.localeCompare(b.from) || a.rev - b.rev).filter((v) => v.from <= d).pop() ?? [...l].sort((a, b) => a.rev - b.rev)[0];
export interface PaidRow extends PaidDay { contractor: string; worker: string; name: string; trade: string; tradeName: string; scope: string; confirmed: boolean; rev: number; cost: number; allowanceNames: Record<string, string>; overNames: Record<string, string> }
/** Every day of attendance as money. A person with two days sheets, also of two contractors, is paid as one person. */
export function actualCost(versions: Version[], sheets: DaySheet[], workers: Array<{ id: string; from: string; to: string; person: string; stay?: Stay }>): PaidRow[] {
    type Item = Worked & { row: AttendanceRow; sheet: DaySheet }; const groups = new Map<string, Item[]>(), out: PaidRow[] = [], last = sheets.map((s) => s.date).sort().pop() ?? '';
    for (const s of sheets) for (const r of s.rows) { const travel = r.presence === 'travel'; if (!travel && (r.presence !== 'present' || !r.end)) continue; const v = versionOn(versions, s.date); if (!v) continue; const w = workers.find((x) => x.id === r.worker), k = `${w?.person || r.worker}|${r.trade}|${v.rev}`; groups.set(k, [...(groups.get(k) ?? []), { date: s.date, shift: r.shift, start: r.start, end: r.end, breakMin: r.breakMin, qty: r.qty, row: r, sheet: s, travel, ...((r.stay ?? w?.stay) ? { stay: r.stay ?? w!.stay } : {}), ...(r.approved !== undefined ? { approved: r.approved } : {}), ...(r.stops?.length ? { stops: r.stops } : {}) }]); }
    for (const [k, list] of groups) {
        const v = versions.find((x) => x.rev === Number(k.split('|').pop()))!, m = v.model, t = m.trades.find((x) => x.id === list[0].row.trade); if (!t) continue; const w = workers.find((x) => x.id === list[0].row.worker), names = Object.fromEntries(m.allowances.map((a) => [a.id, a.name])), overs = Object.fromEntries(m.overtime.map((x) => [x.code, x.name]));
        const start = [w?.from ?? '', v.from].sort().pop() || list[0].date, end = w?.to && w.to < last ? w.to : last;
        for (const x of payDays(m, t, list, { start, end })) { const from = list.find((y) => y.date === x.date) ?? list[0]; out.push({ ...x, contractor: from.sheet.contractor, worker: from.row.worker, name: from.row.name, trade: t.id, tradeName: t.name, scope: from.row.scope, confirmed: from.sheet.status === 'confirmed', rev: v.rev, cost: x.total * (1 + m.marginPct / 100), allowanceNames: names, overNames: overs }); }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}
/** Who a person is, whatever the spelling: the document number when there is one, else the name. */
export const personKey = (name: string, badge: string) => (badge.replace(/[^\p{L}\p{N}]/gu, '') || name.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '')).toLowerCase();

// ----- The plan of one labor line, and the terms of its supplier -----

/** The overtime that the approved plan already holds for a day, so that nobody asks for it again. */
export function plannedExtra(m: LaborModel, trade: string, shift: string, date: string): number {
    const i = dayInfo(m, date), s = m.shifts.find((x) => x.id === shift), l = m.crews.filter((c) => c.trade === trade && c.shift === shift && comes(m, c, i)); if (!l.length || !s) return 0;
    // A crew that is planned on a day of rest, or on a day that is not one of its shift, works its whole shift there.
    const normal = normalMinutes(m, s, i) / 60, whole = shiftHours(s); return Math.max(0, ...l.map((c) => (i.kind === 'half' && i.hours < whole ? i.hours : whole + c.extra) - normal));
}
/** What a supplier is asked to price: the days, shifts and people, never our rates, amounts, margin or reserve. */
export const askOf = (m: LaborModel): LaborModel => ({ ...m, trades: m.trades.map((t) => ({ ...t, rate: 0, over: {} })), allowances: m.allowances.map((a) => ({ ...a, amount: 0 })), marginPct: 0, reservePct: 0 });
export interface LaborAnswer { trades: Array<{ id: string; by: string; rate: number; minHours: number }>; overtime: Array<{ code: string; how: string; value: number }>; allowances: Array<{ id: string; per: string; amount: number }>; crews: Array<{ id: string; people: number; start: string; end: string; extra: number; /** How many of them are hosted. */ hosted?: number }>; note: string }
/** The terms of a supplier: what was asked, with its people, rates and amounts. An allowance without an amount is in its rates. */
export function quotedModel(ask: LaborModel, raw: unknown): LaborModel {
    const a = obj(raw), of = (k: string, id: string, by = 'id') => obj(arr(a[k]).find((x) => x[by] === id)), model = readLabor({ ...ask, marginPct: 0, reservePct: 0, overtime: ask.overtime.map((x) => { const y = of('overtime', x.code, 'code'); return { ...x, how: y.how ?? x.how, value: y.value ?? x.value }; }), trades: ask.trades.map((x) => { const y = of('trades', x.id); return { ...x, over: {}, by: y.by ?? x.by, rate: y.rate ?? 0 }; }), allowances: ask.allowances.flatMap((x) => { const y = of('allowances', x.id); return Number(y.amount) > 0 ? [{ ...x, per: y.per ?? x.per, amount: y.amount }] : []; }), crews: ask.crews.map((x) => { const y = of('crews', x.id); return { ...x, people: y.people ?? x.people, start: y.start || x.start, end: y.end || x.end, extra: y.extra ?? x.extra, ...(y.hosted !== undefined && y.hosted !== null ? { hosted: firstOf(Math.min(5000, Math.round(Number(y.hosted) || 0))) } : {}) }; }) });
    for (const t of model.trades) if (model.crews.some((c) => c.trade === t.id) && !(t.rate > 0)) fail(`${t.name}: enter the rate.`);
    return model;
}
export const answerOf = (m: LaborModel): LaborAnswer => ({ trades: m.trades.map(({ id, by, rate, minHours }) => ({ id, by, rate, minHours })), overtime: m.overtime.map(({ code, how, value }) => ({ code, how, value })), allowances: m.allowances.map(({ id, per, amount }) => ({ id, per, amount })), crews: m.crews.map(({ id, people, start, end, extra, hosted }) => ({ id, people, start, end, extra, hosted: hosted?.length ?? 0 })), note: '' });

// ----- The gate: time and place -----

export interface Place { name: string; lat: number; lng: number; radius: number; tz: string }
export function readPlace(raw: unknown): Place | null {
    if (!raw || typeof raw !== 'object') return null; const o = obj(raw), name = txt(o.name, 80), lat = Number(o.lat), lng = Number(o.lng), radius = Math.round(Number(o.radius)), tz = txt(o.tz, 60);
    if (name.length < 2) fail('Place: enter a name.'); if (o.lat === '' || o.lng === '' || o.lat === null || o.lng === null || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) fail('Place: enter its position.'); if (!(radius >= 50 && radius <= 1000)) fail('Place: the radius is 50 to 1,000 m.');
    try { new Intl.DateTimeFormat('en', { timeZone: tz || 'x' }); } catch { fail('Place: choose its time zone.'); } return { name, lat, lng, radius, tz };
}
/** Metres between two points on the earth. */
export function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number { const r = Math.PI / 180, x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2; return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(x))); }
/** Empty when a phone is at the place. A position that is not exact is not accepted, and helps by 50 m at most. */
export function placeGap(p: Place, at: { lat: number; lng: number; accuracy: number }): { why: string; metres: number } {
    const metres = Math.round(metresBetween(p, at)); if (!(at.accuracy > 0) || at.accuracy > 200) return { why: 'The position of your phone is not exact enough. Go outside, wait a moment and try again.', metres };
    return { why: metres > p.radius + Math.min(at.accuracy, 50) ? `You are about ${metres.toLocaleString('en-US')} m from ${p.name}.` : '', metres };
}
/** The date and the minute of the day at a place. */
export function clockAt(tz: string, at: number): { date: string; min: number; time: string } { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at)).map((x) => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute), time: `${p.hour}:${p.minute}` }; }
export interface Window { date: string; from: number; to: number; /** Last minute to sign out. All are minutes from the start of `date`. */ out: number; start: string; end: string }
/** When people of a shift sign in and out on a day. `approved`: overtime hours that somebody approved. */
export function windowOf(m: LaborModel, shift: string, date: string, approved: number): Window | null {
    const s = m.shifts.find((x) => x.id === shift); if (!s) return null; const normal = normalMinutes(m, s, dayInfo(m, date)); if (normal + approved * 60 <= 0) return null;
    const start = mins(s.start), n = mins(s.end) - start, len = n > 0 ? n : n + 1440; return { date, from: start - s.reportMin - m.gate.early, to: start + Math.max(m.gate.late, s.graceMin), out: start + (normal > 0 ? len : 0) + Math.round(approved * 60) + (normal > 0 ? 0 : s.breakMin) + m.gate.out, start: s.start, end: clockOf(start + len) };
}
export const minuteOn = (date: string, c: { date: string; min: number }) => daysBetween(date, c.date) * 1440 + c.min;
export const clockText = (n: number) => clockOf(n);
