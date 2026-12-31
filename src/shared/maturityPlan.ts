// The assessment calendar and the progressive KPIs of Organization Maturity. Dates and targets are always worked out from
// the calendar and the KPIs in force, never stored on a cost center, so a change reaches every place at once.

type Row = Record<string, any>;
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});
export const round2 = (n: number) => Math.round(n * 100) / 100;

// ----- Calendar -----

export const FREQUENCY = { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Half-yearly', yearly: 'Yearly' } as const;
export type Frequency = keyof typeof FREQUENCY;
export const isFrequency = (v: unknown): v is Frequency => typeof v === 'string' && Object.prototype.hasOwnProperty.call(FREQUENCY, v);
export interface Calendar {
    startDate: string; programs: Record<string, Frequency>;
    /** The time of day by which an assessment is due. */
    time: string;
    /** Days before the due date on which an assessment can start, and days after it to finish the review. */
    opens: number; closes: number;
}
export const DEFAULT_FREQUENCY: Frequency = 'quarterly', MAX_OPENS = 60, MAX_CLOSES = 60;
export const newCalendar = (startDate: string): Calendar => ({ startDate, programs: {}, time: '17:00', opens: 14, closes: 7 });
export const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
export function readCalendar(value: unknown): Calendar | null {
    const v = obj(value), days = (n: unknown, max: number) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max, programs = Object.entries(obj(v.programs));
    if (!isDay(v.startDate) || v.startDate < '2000-01-01' || v.startDate > '2100-01-01' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v.time)) || !days(v.opens, MAX_OPENS) || !days(v.closes, MAX_CLOSES) || programs.length > 200 || !programs.every(([code, f]) => /^[A-Za-z0-9_.-]{1,160}$/.test(code) && isFrequency(f))) return null;
    return { startDate: v.startDate, programs: Object.fromEntries(programs) as Calendar['programs'], time: v.time, opens: v.opens, closes: v.closes };
}
/** The calendar of a site: its own one when sites may have that and one is approved, otherwise the one of the organization. */
export function calendarFor(settings: unknown, site: unknown): { calendar: Calendar | null; own: boolean } {
    const s = obj(settings), own = s.siteCalendars === true ? readCalendar(obj(site).calendar) : null;
    return { calendar: own ?? readCalendar(s.calendar), own: !!own };
}
export const frequencyIn = (c: Calendar, code: string): Frequency => c.programs[code] ?? DEFAULT_FREQUENCY;
export const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
/** Date number `i` of a rhythm. Months keep the day of the start date, or their last day when they are shorter. */
export function dateAt(start: string, f: Frequency, i: number): string {
    if (f === 'weekly') return addDays(start, 7 * i);
    const d = new Date(start + 'T00:00:00Z'), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + (f === 'monthly' ? 1 : f === 'quarterly' ? 3 : f === 'half_yearly' ? 6 : 12) * i);
    d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.toISOString().slice(0, 10);
}
const STEP_DAYS: Record<Frequency, number> = { weekly: 7, monthly: 31, quarterly: 92, half_yearly: 184, yearly: 366 };
/** Index of the first date after `day`. It starts from a safe lower guess, so long rhythms stay quick. */
const indexAfter = (start: string, f: Frequency, day: string) => { let i = day < start ? 0 : Math.max(0, Math.floor((Date.parse(day) - Date.parse(start)) / 86_400_000 / STEP_DAYS[f]) - 1); while (dateAt(start, f, i) <= day) i++; return i; };
export const dateAfter = (start: string, f: Frequency, day: string) => dateAt(start, f, indexAfter(start, f, day));
/** All due dates of a program from one day to another, both included. */
export function datesBetween(c: Calendar, code: string, from: string, to: string): string[] {
    const f = frequencyIn(c, code), out: string[] = []; for (let i = indexAfter(c.startDate, f, addDays(from, -1)); out.length < 600; i++) { const d = dateAt(c.startDate, f, i); if (d > to) break; out.push(d); } return out;
}
/** The next due date of a program in a cost center: after its last result, and never before it was added there. `after` is the date of an open one. */
export function nextDue(c: Calendar, code: string, program: unknown, after = ''): string {
    const p = obj(program), latest = obj(p.latest), last = [after, String(latest.scheduledDate ?? ''), String(latest.at ?? '').slice(0, 10), String(p.skipped ?? '')].sort().at(-1)!, since = isDay(p.since) ? addDays(p.since, -1) : '';
    return dateAfter(c.startDate, frequencyIn(c, code), last || since || addDays(c.startDate, -1));
}

// ----- KPIs: each assessment aims a step above the last score, until the goal is reached -----

export interface Kpi { first: number; step: number; goal: number }
export const DEFAULT_KPI: Kpi = { first: 2, step: 0.3, goal: 4 };
export function readKpi(value: unknown): Kpi | null {
    const v = obj(value), n = (x: unknown, min: number, max: number) => typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;
    return n(v.first, 1, 5) && n(v.step, 0.05, 2) && n(v.goal, 1, 5) && v.first <= v.goal ? { first: round2(v.first), step: round2(v.step), goal: round2(v.goal) } : null;
}
export type KpiSource = 'section' | 'site' | 'organization' | 'standard';
/** The KPI in force: that of the cost center, else of its site, else of the organization, else the standard one. */
export function kpiFor(settings: unknown, site: unknown, program: unknown, code: string): Kpi & { source: KpiSource } {
    const own = readKpi(obj(program).kpi), bySite = readKpi(obj(obj(site).kpis)[code]), all = readKpi(obj(obj(settings).kpis)[code]);
    return own ? { ...own, source: 'section' } : bySite ? { ...bySite, source: 'site' } : all ? { ...all, source: 'organization' } : { ...DEFAULT_KPI, source: 'standard' };
}
export const targetAfter = (k: Kpi, score: unknown) => (typeof score === 'number' ? Math.min(k.goal, round2(score + k.step)) : k.first);

export interface Plan { frequency: Frequency | ''; nextDate: string; opensOn: string; target: number; kpi: Kpi & { source: KpiSource } }
/** When a program is next due in a cost center, and what it must reach. No date without a calendar. */
export function planFor(settings: unknown, site: unknown, program: unknown, code: string, openDate = ''): Plan {
    const { calendar } = calendarFor(settings, site), kpi = kpiFor(settings, site, program, code), nextDate = calendar ? nextDue(calendar, code, program, openDate) : '';
    return { frequency: calendar ? frequencyIn(calendar, code) : '', nextDate, opensOn: calendar ? addDays(nextDate, -calendar.opens) : '', target: targetAfter(kpi, obj(obj(program).latest).score), kpi };
}
/** The moment of a local date and time in a time zone. */
export function momentOf(day: string, time: string, zone: string): number {
    const utc = Date.parse(`${day}T${time}:00Z`), offset = (at: number) => { try { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(at)).map((x) => [x.type, Number(x.value)])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - at; } catch { return 0; } };
    return utc - offset(utc - offset(utc));
}

// ----- Changes that a site asks for -----

export type RequestKind = 'calendar' | 'kpi';
export const REQUEST_STATUS = { pending: 'Waiting for approval', approved: 'Approved', returned: 'Returned', withdrawn: 'Withdrawn' } as const;
