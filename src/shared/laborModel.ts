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
export const ALLOWANCE_PER = { day: 'Day worked', night: 'Night away', hour: 'Hour worked', week: 'Week worked', month: 'Month worked', once: 'Once for each person', km: 'Kilometre', trip: 'Trip' } as const;
export type AllowancePer = keyof typeof ALLOWANCE_PER;
/** `qty`: kilometres or trips a day. `least`: hours of the day from which it is paid. Empty lists mean everyone. */
export interface Allowance { id: string; kind: AllowanceKind; name: string; per: AllowancePer; amount: number; qty: number; least: number; trades: string[]; shifts: string[] }
export interface Limits { day: number; week: number; /** Hours of rest between two shifts. */ rest: number }
export interface Crew { id: string; name: string; trade: string; shift: string; people: number; start: string; end: string; /** Contractor of this project. */ contractor: string; /** Scope that it works for. */ scope: string; /** Overtime planned on each working day. */ extra: number; /** Also works on rest days and on public holidays. */ rest: boolean; holidays: boolean; /** Share of the people expected on a normal day. */ present: number }
export interface LaborModel {
    start: string; end: string; week: WeekDayRule[]; special: SpecialDay[]; shifts: Shift[]; trigger: Trigger; /** Normal hours of a week, for a weekly trigger. */ weekHours: number; overtime: OvertimeType[];
    least: { hours: number; per: 'day' | 'week' }; limits: Limits; trades: Trade[]; allowances: Allowance[]; crews: Crew[]; /** Margin of the contractors and reserve, on labor and allowances. */ marginPct: number; reservePct: number;
    /** Days back that a contractor can still enter. */ backDays: number;
}
const day = (kind: DayKind, hours: number, type = ''): WeekDayRule => ({ kind, hours, min: 0, type });
export const DEFAULT_LABOR: LaborModel = {
    start: '', end: '', week: [day('off', 0, 'REST'), ...[1, 2, 3, 4, 5].map(() => day('full', 8)), day('half', 4)], special: [],
    shifts: [{ id: 'S1', name: 'Day', start: '08:00', end: '17:00', breakMin: 60, reportMin: 15, reportPaid: false, graceMin: 10, minHours: 0, days: [1, 2, 3, 4, 5, 6] }],
    trigger: 'both', weekHours: 44, overtime: [{ code: 'OT1', name: 'Overtime', when: 'hours', after: 0, from: '', to: '', how: 'factor', value: 1.5 }, { code: 'REST', name: 'Rest day', when: 'day', after: 0, from: '', to: '', how: 'factor', value: 2 }, { code: 'HOL', name: 'Public holiday', when: 'day', after: 0, from: '', to: '', how: 'factor', value: 2 }],
    least: { hours: 0, per: 'day' }, limits: { day: 12, week: 60, rest: 11 }, trades: [], allowances: [], crews: [], marginPct: 0, reservePct: 0, backDays: 2,
};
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
    const allowances = arr(o.allowances ?? []).slice(0, 60).map((x, i): Allowance => { const kind = pick(x.kind, ALLOWANCE, `Allowance ${i + 1}: choose its kind`), name = txt(x.name, 80) || ALLOWANCE[kind], per = pick(x.per, ALLOWANCE_PER, `${name}: choose how it is counted`), counted = per === 'km' || per === 'trip', a = { id: uniq(txt(x.id, 6), name), kind, name, per, amount: num(x.amount, `${name}, amount`, 0, 1e9), qty: counted ? num(x.qty, `${name}, ${per === 'km' ? 'kilometres' : 'trips'} a day`, 0, 5000) : 1, least: ['day', 'km', 'trip'].includes(per) ? num(x.least, `${name}, hours before it is paid`, 0, 24) : 0, trades: ids(x.trades, trades.map((t) => t.id)), shifts: ids(x.shifts, shifts.map((s) => s.id)) }; if (!(a.amount > 0)) fail(`${name}: enter the amount.`); return a; });
    const crews = arr(o.crews ?? []).slice(0, 200).map((x, i): Crew => {
        const name = txt(x.name, 80), at = name || `Crew ${i + 1}`, trade = txt(x.trade, 6), shift = txt(x.shift, 6), a = txt(x.start, 10), b = txt(x.end, 10); if (name.length < 2) fail(`${at}: enter a name.`);
        if (!trades.some((t) => t.id === trade)) fail(`${at}: choose the specialization.`); if (!shifts.some((s) => s.id === shift)) fail(`${at}: choose the shift.`); if (!goodDay(a) || !goodDay(b) || b < a) fail(`${at}: enter the first and the last day.`); if (daysBetween(a, b) > 3660) fail(`${at}: plan 10 years at most.`);
        const people = Number(x.people); if (!Number.isInteger(people) || people < 1 || people > 5000) fail(`${at}: enter 1 to 5,000 people.`);
        return { id: uniq(txt(x.id, 6), at), name, trade, shift, people, start: a, end: b, contractor: txt(x.contractor, 60), scope: txt(x.scope, 20), extra: num(x.extra, `${at}, overtime a day`, 0, 16), rest: x.rest === true, holidays: x.holidays === true, present: x.present === undefined ? 100 : num(x.present, `${at}, people present`, 1, 100) };
    });
    const least = obj(o.least ?? D.least), limits = obj(o.limits ?? D.limits), L = { day: num(limits.day, 'Longest working day', 1, 24), week: num(limits.week, 'Longest working week', 1, 168), rest: num(limits.rest, 'Rest between shifts', 0, 24) };
    if (L.week < L.day) fail('Limits: the hours of a week cannot be less than those of a day.');
    if (week.some((d) => d.hours > L.day)) fail(`Calendar: a day has more normal hours than the longest working day of ${L.day}.`);
    const trigger = pick(o.trigger ?? D.trigger, TRIGGER, 'Overtime: choose what starts it');
    return { start, end, week, special, shifts, trigger, weekHours: num(o.weekHours ?? D.weekHours, 'Normal hours of a week', trigger === 'day' ? 0 : 1, 168), overtime, least: { hours: num(least.hours, 'Least hours paid', 0, least.per === 'week' ? 168 : 24), per: least.per === 'week' ? 'week' : 'day' }, limits: L, trades, allowances, crews, marginPct: num(o.marginPct, 'Contractor margin', 0, 100), reservePct: num(o.reservePct, 'Reserve', 0, 100), backDays: Math.round(num(o.backDays ?? D.backDays, 'Days back for attendance', 0, 31)) };
}
/** What still stops a model from being approved. */
export function laborGaps(m: LaborModel): string[] {
    const out: string[] = [];
    if (!m.start || !m.end) out.push('Enter the first and the last day of the calendar.');
    if (!m.trades.length) out.push('Add the specializations and their rates.');
    for (const t of m.trades) if (!(t.rate > 0)) out.push(`${t.name}: enter the rate.`);
    if (!m.crews.length) out.push('Add at least one crew.');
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
    const s = m.shifts.find((x) => x.id === c.shift); if (!s || i.date < c.start || i.date > c.end || i.kind === 'closed') return false;
    return i.kind === 'holiday' ? c.holidays : i.kind === 'off' ? c.rest : s.days.includes(weekDay(i.date)) || !!specialOf(m, i.date);
}
const clockOf = (n: number) => { const t = ((Math.round(n) % 1440) + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

// ----- One person, day by day -----

/** Work of one person on one day. A shift over midnight belongs to the day it starts. */
export interface Worked { date: string; shift: string; start: string; end: string; breakMin: number; /** Real kilometres or trips, by allowance. */ qty?: Record<string, number> }
export interface PaidDay { date: string; hours: number; normal: number; /** Hours by overtime type. */ over: Record<string, number>; /** Hours paid and not worked: least hours and paid holidays. */ idle: number; labor: number; overtime: number; allowances: Record<string, number>; extra: number; total: number; notes: string[] }
const span = (w: Worked): [number, number] => { const a = (Date.parse(`${w.date}T00:00:00Z`) / 60_000) + mins(w.start), n = mins(w.end) - mins(w.start); return [a, a + (n > 0 ? n : n + 1440)]; };
/** Normal hours of a usual week. Weekly and monthly rates are divided by it. */
export const usualWeek = (m: LaborModel) => (m.trigger !== 'day' && m.weekHours > 0 ? m.weekHours : m.week.reduce((s, d) => s + d.hours, 0));
export const usualDay = (m: LaborModel) => Math.max(...m.week.map((d) => d.hours), 1);
export const hourRate = (m: LaborModel, t: Trade) => (t.by === 'hour' ? t.rate : t.by === 'day' ? t.rate / usualDay(m) : t.by === 'week' ? t.rate / usualWeek(m) : t.rate / ((usualWeek(m) * 52) / 12));
export const overRate = (m: LaborModel, t: Trade, code: string) => { const o = m.overtime.find((x) => x.code === code), n = hourRate(m, t); return !o ? n : t.over[code] || (o.how === 'factor' ? n * o.value : o.how === 'add' ? n + o.value : o.value); };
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
    let lastEnd = -Infinity;
    for (const w of list) {
        const info = dayInfo(m, w.date), row = rowOf(w.date), wk = mondayOf(w.date), [a0, b] = span(w), s = m.shifts.find((x) => x.id === w.shift), a = a0, len = b - a - w.breakMin; if (len <= 0) continue;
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
    const byDate = [...rows.values()].filter((x) => x.hours > 0).sort((x, y) => x.date.localeCompare(y.date)), shiftsOf = (d: string) => list.filter((w) => w.date === d);
    for (const al of m.allowances) {
        if (al.trades.length && !al.trades.includes(t.id)) continue; const seen = new Set<string>(), give = (x: PaidDay, n: number) => { if (n > 0) x.allowances[al.id] = (x.allowances[al.id] ?? 0) + n * al.amount; }; let before = '';
        for (const x of byDate) {
            const mine = shiftsOf(x.date); if (al.shifts.length && !mine.some((w) => al.shifts.includes(w.shift))) continue;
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
export function estimate(m: LaborModel): Estimate {
    const sum = noSum(), byDay = new Map<string, DayPlan>(), trades = new Map<string, { id: string; name: string; people: number; sum: Sum }>(), notes = new Set<string>(); let finish = '';
    const crews = m.crews.map((c): CrewCost => {
        const own = noSum(), t = m.trades.find((x) => x.id === c.trade); if (!t) return { crew: c, days: 0, sum: own, notes: [] };
        const list = payDays(m, t, plannedDays(m, c), c), n = (c.people * c.present) / 100, said = new Map<string, number>(), g = trades.get(t.id) ?? { id: t.id, name: t.name, people: 0, sum: noSum() }; g.people += c.people; trades.set(t.id, g);
        for (const x of list) { addTo(own, x, n, m.marginPct, m.reservePct); addTo(sum, x, n, m.marginPct, m.reservePct); addTo(g.sum, x, n, m.marginPct, m.reservePct); const d = byDay.get(x.date) ?? { date: x.date, people: 0, hours: 0, total: 0 }; if (x.hours > 0) { d.people += c.people; if (x.date > finish) finish = x.date; } d.hours += x.hours * n; d.total += x.total * n * (1 + m.marginPct / 100) * (1 + m.reservePct / 100); byDay.set(x.date, d); for (const y of x.notes) if (/more than|rest before/.test(y)) said.set(y, (said.get(y) ?? 0) + 1); }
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
export function simulate(m: LaborModel, k: Knobs): LaborModel {
    const usual = usualDay(m), as = (i: number, v: Knobs['saturday']): WeekDayRule => { const w = m.week[i]; return v === 'asIs' || v === w.kind ? w : v === 'off' ? { ...w, kind: 'off', hours: 0 } : { ...w, kind: v, hours: v === 'half' ? Math.max(0.5, usual / 2) : usual }; }, week = m.week.map((w, i) => (i === 6 ? as(6, k.saturday) : i === 0 ? as(0, k.sunday) : w));
    const open = (v: Knobs['saturday'], i: number, l: number[]) => (v === 'full' || v === 'half' ? [...new Set([...l, i])].sort() : l), next: LaborModel = { ...m, week, shifts: m.shifts.map((s) => ({ ...s, days: open(k.sunday, 0, open(k.saturday, 6, s.days)) })), trades: m.trades.map((t) => ({ ...t, rate: r2(t.rate * (1 + k.ratePct / 100)), over: Object.fromEntries(Object.entries(t.over).map(([c, v]) => [c, r2(v * (1 + k.ratePct / 100))])) })), allowances: k.allowancePct <= -100 ? [] : m.allowances.map((a) => ({ ...a, amount: r2(a.amount * (1 + k.allowancePct / 100)) })) };
    next.crews = m.crews.map((c) => {
        const x: Crew = { ...c, people: Math.max(1, Math.round(c.people * (1 + k.people / 100))), extra: Math.max(0, r2(c.extra + k.extra)), present: Math.max(1, Math.min(100, c.present + k.present)) }; if (!k.keepWork) return x;
        const want = daily(m, c).reduce((s, d) => s + d.hours, 0), far = { ...x, end: addDays(c.start, Math.min(3660, (daysBetween(c.start, c.end) + 1) * 12 + 60)) }; if (!(want > 0)) return x; let got = 0, end = x.start; for (const d of daily(next, far)) { got += d.hours; end = d.date; if (got + 1e-6 >= want) break; } return { ...x, end };
    });
    const last = next.crews.map((c) => c.end).sort().pop(); if (last && next.end && last > next.end) next.end = last; return next;
}

// ----- Attendance -----

export const PRESENCE = { present: 'Present', absent: 'Absent', sick: 'Sick', leave: 'Leave' } as const;
export type Presence = keyof typeof PRESENCE;
export interface AttendanceRow { worker: string; name: string; trade: string; shift: string; scope: string; presence: Presence; start: string; end: string; breakMin: number; qty: Record<string, number>; note: string }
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
export function actualCost(versions: Version[], sheets: DaySheet[], workers: Array<{ id: string; from: string; to: string; person: string }>): PaidRow[] {
    type Item = Worked & { row: AttendanceRow; sheet: DaySheet }; const groups = new Map<string, Item[]>(), out: PaidRow[] = [], last = sheets.map((s) => s.date).sort().pop() ?? '';
    for (const s of sheets) for (const r of s.rows) { if (r.presence !== 'present' || !r.end) continue; const v = versionOn(versions, s.date); if (!v) continue; const w = workers.find((x) => x.id === r.worker), k = `${w?.person || r.worker}|${r.trade}|${v.rev}`; groups.set(k, [...(groups.get(k) ?? []), { date: s.date, shift: r.shift, start: r.start, end: r.end, breakMin: r.breakMin, qty: r.qty, row: r, sheet: s }]); }
    for (const [k, list] of groups) {
        const v = versions.find((x) => x.rev === Number(k.split('|').pop()))!, m = v.model, t = m.trades.find((x) => x.id === list[0].row.trade); if (!t) continue; const w = workers.find((x) => x.id === list[0].row.worker), names = Object.fromEntries(m.allowances.map((a) => [a.id, a.name])), overs = Object.fromEntries(m.overtime.map((x) => [x.code, x.name]));
        const start = [w?.from ?? '', v.from].sort().pop() || list[0].date, end = w?.to && w.to < last ? w.to : last;
        for (const x of payDays(m, t, list, { start, end })) { const from = list.find((y) => y.date === x.date) ?? list[0]; out.push({ ...x, contractor: from.sheet.contractor, worker: from.row.worker, name: from.row.name, trade: t.id, tradeName: t.name, scope: from.row.scope, confirmed: from.sheet.status === 'confirmed', rev: v.rev, cost: x.total * (1 + m.marginPct / 100), allowanceNames: names, overNames: overs }); }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}
/** Who a person is, whatever the spelling: the document number when there is one, else the name. */
export const personKey = (name: string, badge: string) => (badge.replace(/[^\p{L}\p{N}]/gu, '') || name.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '')).toLowerCase();
