// Service terms: the rate card, the rules for overtime and the service levels agreed with a supplier, and the arithmetic
// that turns hours worked into money. Used by the server, the buyer's screens and the supplier's page, so everybody sees
// the same figure. The server always works it out again.

type Obj = Record<string, unknown>;
const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === 'object') : []);
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/, TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const goodDay = (v: string) => DAY_RE.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

export type HourClass = 'normal' | 'overtime' | 'double';
export const CLASS_LABEL: Record<HourClass, string> = { normal: 'Normal', overtime: 'Overtime', double: 'Double overtime' };
export type RateUnit = 'hour' | 'day' | 'visit' | 'km' | 'month' | 'unit';
export const UNIT_LABEL: Record<RateUnit, string> = { hour: 'Hour', day: 'Day', visit: 'Call-out or visit', km: 'Kilometre', month: 'Month', unit: 'Piece' };
export interface Rate { code: string; name: string; unit: RateUnit; normal: number; overtime: number; double: number; minHours: number }
export interface WorkRules { from: string; to: string; restDays: number[]; restClass: HourClass; holidays: string[]; holidayClass: HourClass; dayHours: number; overtimeHours: number; weekHours: number; outsideIsOvertime: boolean; roundMin: number }
export interface Level { code: string; name: string; respond: number; arrive: number; finish: number }
export interface Terms { currency: string; rates: Rate[]; work: WorkRules; levels: Level[]; clock: 'always' | 'working'; targetPct: number; materialPct: number }

export const WORK_DEFAULT: WorkRules = { from: '08:00', to: '17:00', restDays: [0, 6], restClass: 'double', holidays: [], holidayClass: 'double', dayHours: 8, overtimeHours: 4, weekHours: 0, outsideIsOvertime: true, roundMin: 15 };
export const LEVELS_DEFAULT: Level[] = [{ code: 'P1', name: 'Critical', respond: 1, arrive: 4, finish: 24 }, { code: 'P2', name: 'Urgent', respond: 4, arrive: 24, finish: 72 }, { code: 'P3', name: 'Normal', respond: 24, arrive: 72, finish: 240 }];
export const WEEK_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const CLASSES: HourClass[] = ['normal', 'overtime', 'double'];
const number = (v: unknown, what: string, min: number, max: number, whole = false) => {
    const n = v === '' || v === null || v === undefined ? 0 : Number(v);
    if (!Number.isFinite(n) || n < min || n > max || (whole && !Number.isInteger(n))) throw new Error(`${what} must be ${whole ? 'a whole number ' : ''}from ${min} to ${max}.`);
    return n;
};
/** Reads and checks terms. Throws an Error with the message to show. */
export function readTerms(raw: Obj): Terms {
    const currency = text(raw.currency, 3).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Choose the currency of the rates.');
    const rates = list(raw.rates).map((x, i): Rate => {
        const name = text(x.name, 80), unit = String(x.unit) as RateUnit, at = name || `Rate ${i + 1}`;
        if (name.length < 2) throw new Error(`Rate ${i + 1}: enter what is paid for, for example Electrician.`);
        if (!(unit in UNIT_LABEL)) throw new Error(`${at}: choose how it is counted.`);
        const normal = r2(number(x.normal, `${at}: the rate`, 0, 1e9)), overtime = unit === 'hour' ? r2(number(x.overtime, `${at}: the overtime rate`, 0, 1e9)) : 0, double = unit === 'hour' ? r2(number(x.double, `${at}: the double overtime rate`, 0, 1e9)) : 0;
        if (!(normal > 0)) throw new Error(`${at}: enter a rate above zero.`);
        if (unit === 'hour' && (overtime < normal || double < overtime)) throw new Error(`${at}: overtime cannot be below the normal rate, nor double overtime below overtime.`);
        return { code: `R${i + 1}`, name, unit, normal, overtime, double, minHours: unit === 'hour' ? number(x.minHours, `${at}: the least hours paid`, 0, 24) : 0 };
    });
    if (!rates.length || rates.length > 60) throw new Error('Enter 1 to 60 rates.');
    if (new Set(rates.map((x) => `${x.name.toLowerCase()}|${x.unit}`)).size !== rates.length) throw new Error('A rate is listed twice.');
    const w = (raw.work && typeof raw.work === 'object' ? raw.work : {}) as Obj, from = text(w.from, 5), to = text(w.to, 5), cls = (v: unknown): HourClass => (CLASSES.includes(v as HourClass) ? (v as HourClass) : 'double');
    if (!TIME_RE.test(from) || !TIME_RE.test(to) || from >= to) throw new Error('Enter the working day: a start time before the end time.');
    const restDays = Array.from(new Set((Array.isArray(w.restDays) ? w.restDays : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort();
    if (restDays.length > 6) throw new Error('At least one day of the week is a working day.');
    const holidays = Array.from(new Set((Array.isArray(w.holidays) ? w.holidays : []).map(String))).sort();
    if (holidays.length > 60 || holidays.some((d) => !goodDay(d))) throw new Error('Enter up to 60 valid holiday dates.');
    const roundMin = Number(w.roundMin);
    if (![1, 5, 10, 15, 30].includes(roundMin)) throw new Error('Choose how time is rounded.');
    const work: WorkRules = { from, to, restDays, restClass: cls(w.restClass), holidays, holidayClass: cls(w.holidayClass), dayHours: number(w.dayHours, 'Normal hours a day', 1, 24), overtimeHours: number(w.overtimeHours, 'Overtime hours before double overtime', 0, 24), weekHours: number(w.weekHours, 'Normal hours a week', 0, 168), outsideIsOvertime: w.outsideIsOvertime === true, roundMin };
    const levels = list(raw.levels).map((x, i): Level => {
        const name = text(x.name, 40), at = name || `Service level ${i + 1}`;
        if (name.length < 2) throw new Error(`Service level ${i + 1}: enter its name, for example Critical.`);
        const l = { code: `P${i + 1}`, name, respond: number(x.respond, `${at}: hours to respond`, 0, 8760), arrive: number(x.arrive, `${at}: hours to arrive`, 0, 8760), finish: number(x.finish, `${at}: hours to finish`, 0, 8760) };
        if (!l.respond && !l.arrive && !l.finish) throw new Error(`${at}: agree at least one time.`);
        const set = [l.respond, l.arrive, l.finish].filter((n) => n > 0);
        if (set.some((n, k) => k > 0 && n < set[k - 1])) throw new Error(`${at}: the supplier responds first, then arrives, then finishes.`);
        return l;
    });
    if (!levels.length || levels.length > 6) throw new Error('Agree 1 to 6 service levels.');
    return { currency, rates, work, levels, clock: raw.clock === 'working' ? 'working' : 'always', targetPct: number(raw.targetPct, 'The share of service levels to meet', 1, 100), materialPct: number(raw.materialPct, 'The addition on materials', 0, 100) };
}

// ----- Hours -----

export interface TimeRow { date: string; person: string; rate: string; start: string; end: string; breakMin: number }
export interface OtherRow { rate: string; date: string; quantity: number }
export interface MaterialRow { name: string; cost: number }
export interface Split { normal: number; overtime: number; double: number }
export interface PricedTime extends TimeRow { minutes: Split; paid: number; amount: number }
export interface Priced { time: PricedTime[]; other: Array<OtherRow & { amount: number }>; materials: Array<MaterialRow & { amount: number }>; hours: Split; totalHours: number; labour: number; otherTotal: number; materialTotal: number; total: number }

const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const nextDay = (d: string, n = 1) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekDay = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** The Monday of the week a day is in. */
export const weekOf = (d: string) => nextDay(d, -((weekDay(d) + 6) % 7));
export const personKey = (p: string) => p.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
/** Start and end of a row as minutes since the epoch, so shifts over midnight compare correctly. */
export const spanOf = (r: Pick<TimeRow, 'date' | 'start' | 'end'>): [number, number] => { const a = Date.parse(`${r.date}T00:00:00Z`) / 60_000 + mins(r.start), n = mins(r.end) - mins(r.start); return [a, a + (n > 0 ? n : n + 1440)]; };

/** Reads what was entered on a timesheet. Throws an Error with the message to show. */
export function readEntry(raw: Obj, terms: Terms): { time: TimeRow[]; other: OtherRow[]; materials: MaterialRow[] } {
    const rate = (v: unknown, hourly: boolean, at: string) => { const r = terms.rates.find((x) => x.code === String(v)); if (!r || (r.unit === 'hour') !== hourly) throw new Error(`${at}: choose a rate from the rate card.`); return r.code; };
    const time = list(raw.time).map((x, i): TimeRow => {
        const at = `Hours ${i + 1}`, person = text(x.person, 80), date = String(x.date ?? ''), start = String(x.start ?? ''), end = String(x.end ?? ''), breakMin = Number(x.breakMin) || 0;
        if (person.length < 3) throw new Error(`${at}: enter the full name of the person.`);
        if (!goodDay(date)) throw new Error(`${at}: enter the date.`);
        if (!TIME_RE.test(start) || !TIME_RE.test(end) || start === end) throw new Error(`${at}: enter the start and end time.`);
        const row = { date, person, rate: rate(x.rate, true, at), start, end, breakMin }, [a, b] = spanOf(row);
        if (!Number.isInteger(breakMin) || breakMin < 0 || breakMin >= b - a) throw new Error(`${at}: the break must be shorter than the time worked.`);
        if (b - a - breakMin > 960) throw new Error(`${at}: nobody works more than 16 hours in one shift. Check the times.`);
        return row;
    });
    const other = list(raw.other).map((x, i): OtherRow => {
        const at = `Other cost ${i + 1}`, quantity = Number(x.quantity), date = String(x.date ?? '');
        if (!goodDay(date)) throw new Error(`${at}: enter the date.`);
        if (!(quantity > 0) || quantity > 1e6) throw new Error(`${at}: enter a quantity above zero.`);
        return { rate: rate(x.rate, false, at), date, quantity: r2(quantity) };
    });
    const materials = list(raw.materials).map((x, i): MaterialRow => { const name = text(x.name, 120), cost = Number(x.cost); if (name.length < 3 || !(cost > 0) || cost > 1e10) throw new Error(`Material ${i + 1}: enter what it is and its cost.`); return { name, cost: r2(cost) }; });
    if (time.length > 200 || other.length > 60 || materials.length > 60) throw new Error('This timesheet is too long. Split it.');
    if (!time.length && !other.length && !materials.length) throw new Error('Enter the hours or costs of the work.');
    for (let i = 0; i < time.length; i++) for (let k = 0; k < i; k++) if (personKey(time[i].person) === personKey(time[k].person)) { const [a, b] = spanOf(time[i]), [c, d] = spanOf(time[k]); if (a < d && c < b) throw new Error(`${time[i].person} is entered twice for the same time on ${time[i].date}.`); }
    return { time, other, materials };
}

/**
 * What the entry is worth. `prior` is what the same people already had on other timesheets that count, so that a second
 * sheet for the same day or week never starts at the normal rate again. A shift belongs to the day it starts; a break
 * comes out of normal working time first.
 */
export function priceEntry(terms: Terms, entry: { time: TimeRow[]; other: OtherRow[]; materials: MaterialRow[] }, prior: Array<{ person: string; date: string; minutes: Split }> = []): Priced {
    const w = terms.work, open = mins(w.from), shut = mins(w.to), dayMin = w.dayHours * 60, overMin = w.overtimeHours * 60, weekMin = w.weekHours * 60;
    const dayUsed = new Map<string, number>(), weekUsed = new Map<string, number>();
    const bump = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);
    for (const p of prior) { const k = personKey(p.person); bump(dayUsed, `${k}|${p.date}`, p.minutes.normal + p.minutes.overtime + p.minutes.double); bump(weekUsed, `${k}|${weekOf(p.date)}`, p.minutes.normal); }
    const time = entry.time.map((x, i) => ({ x, i })).sort((a, b) => spanOf(a.x)[0] - spanOf(b.x)[0]).map(({ x, i }) => {
        const [a, b] = spanOf(x), who = personKey(x.person), dk = `${who}|${x.date}`, wk = `${who}|${weekOf(x.date)}`, rate = terms.rates.find((r) => r.code === x.rate)!, split: Split = { normal: 0, overtime: 0, double: 0 };
        const special: HourClass | null = w.holidays.includes(x.date) ? w.holidayClass : w.restDays.includes(weekDay(x.date)) ? w.restClass : null;
        // Rounding to the agreed step happens once, on the time paid for the shift.
        const worked = Math.round((b - a - x.breakMin) / w.roundMin) * w.roundMin, first = mins(x.start), inside = (m: number) => { const t = (first + m) % 1440; return t >= open && t < shut; };
        let rest = x.breakMin; const paid: boolean[] = [];
        for (let m = 0; m < b - a; m++) { const at = inside(m); if (rest > 0 && at) { rest--; continue; } paid.push(at); }
        if (rest > 0) paid.splice(0, rest);
        while (paid.length > worked) paid.pop();
        while (paid.length < worked) paid.push(paid.at(-1) ?? true);
        for (const at of paid) {
            const used = dayUsed.get(dk) ?? 0;
            const byHours: HourClass = used >= dayMin + overMin ? 'double' : used >= dayMin || (weekMin > 0 && (weekUsed.get(wk) ?? 0) >= weekMin) ? 'overtime' : 'normal';
            const c: HourClass = special ? (CLASSES.indexOf(byHours) > CLASSES.indexOf(special) ? byHours : special) : byHours === 'normal' && w.outsideIsOvertime && !at ? 'overtime' : byHours;
            split[c]++; bump(dayUsed, dk, 1); if (c === 'normal') bump(weekUsed, wk, 1);
        }
        const money = (split.normal * rate.normal + split.overtime * rate.overtime + split.double * rate.double) / 60, least = Math.max(0, rate.minHours * 60 - worked);
        // The least hours agreed are topped up at the normal rate; they are not hours worked.
        return { i, row: { ...x, minutes: split, paid: worked + least, amount: r2(money + (least * rate.normal) / 60) } as PricedTime };
    }).sort((p, q) => p.i - q.i).map((p) => p.row);
    const other = entry.other.map((x) => ({ ...x, amount: r2(x.quantity * terms.rates.find((r) => r.code === x.rate)!.normal) })), materials = entry.materials.map((x) => ({ ...x, amount: r2(x.cost * (1 + terms.materialPct / 100)) }));
    const sum = (n: number[]) => r2(n.reduce((s, v) => s + v, 0)), hours = { normal: 0, overtime: 0, double: 0 } as Split;
    for (const t of time) for (const c of CLASSES) hours[c] += t.minutes[c];
    const labour = sum(time.map((t) => t.amount)), otherTotal = sum(other.map((t) => t.amount)), materialTotal = sum(materials.map((t) => t.amount));
    return { time, other, materials, hours: { normal: r2(hours.normal / 60), overtime: r2(hours.overtime / 60), double: r2(hours.double / 60) }, totalHours: r2((hours.normal + hours.overtime + hours.double) / 60), labour, otherTotal, materialTotal, total: sum([labour, otherTotal, materialTotal]) };
}

// ----- Service levels -----

/** Local date and minute of an instant in a time zone. */
function localOf(ms: number, zone: string): { day: string; minute: number } {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return { day: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}
/** Hours between two instants on the agreed clock: around the clock, or working time only. */
export function slaHours(terms: Pick<Terms, 'clock' | 'work'>, from: string, to: string, zone = 'UTC'): number {
    const a = Date.parse(from), b = Date.parse(to);
    if (!(b > a)) return 0;
    if (terms.clock !== 'working') return Math.round(((b - a) / 3_600_000) * 100) / 100;
    const open = mins(terms.work.from), shut = mins(terms.work.to), s = localOf(a, zone), e = localOf(b, zone);
    let total = 0;
    for (let d = s.day, n = 0; d <= e.day && n < 800; d = nextDay(d), n++) {
        if (terms.work.restDays.includes(weekDay(d)) || terms.work.holidays.includes(d)) continue;
        total += Math.max(0, Math.min(shut, d === e.day ? e.minute : 1440) - Math.max(open, d === s.day ? s.minute : 0));
    }
    return Math.round((total / 60) * 100) / 100;
}
export interface JobTimes { calledAt: string; respondedAt?: string; arrivedAt?: string; finishedAt?: string }
export type LevelKey = 'respond' | 'arrive' | 'finish';
export const LEVEL_LABEL: Record<LevelKey, string> = { respond: 'Respond', arrive: 'Arrive', finish: 'Finish' };
export interface LevelResult { key: LevelKey; target: number; actual: number; state: 'met' | 'missed' | 'running' }
/** Every agreed time of a job: met, missed, or still running. A time that already ran out counts as missed at once. */
export function levelResults(terms: Terms, priority: string, t: JobTimes, now: string, zone = 'UTC'): LevelResult[] {
    const l = terms.levels.find((x) => x.code === priority);
    if (!l) return [];
    // A later step proves the earlier one: a supplier that is on site has responded.
    const at: Record<LevelKey, string> = { respond: t.respondedAt || t.arrivedAt || t.finishedAt || '', arrive: t.arrivedAt || t.finishedAt || '', finish: t.finishedAt || '' };
    return (['respond', 'arrive', 'finish'] as LevelKey[]).filter((k) => l[k] > 0).map((k) => { const actual = slaHours(terms, t.calledAt, at[k] || now, zone); return { key: k, target: l[k], actual, state: actual > l[k] ? 'missed' : at[k] ? 'met' : 'running' }; });
}
