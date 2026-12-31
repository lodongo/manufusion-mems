// Turnaround time (TAT): how long a person needs for an approval or an action, in working hours. Pure rules, shared by the
// server, the screens and the tests. Weekends, public holidays and approved leave never count against anybody.

export interface Clock { days: number[]; from: string; to: string; holidays: string[]; zone: string }
export const CLOCK: Clock = { days: [1, 2, 3, 4, 5], from: '08:00', to: '17:00', holidays: [], zone: 'Etc/UTC' };
export type Away = Array<[string, string]>;
const H = 3_600_000, DAY = 86_400_000, mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const offs = new Map<string, Intl.DateTimeFormat>();
/** Minutes that the clocks of a zone are ahead of UTC at a moment. */
export function zoneOffset(zone: string, at: number): number {
    let f = offs.get(zone); if (!f) { try { f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch { return 0; } offs.set(zone, f); }
    const p = Object.fromEntries(f.formatToParts(new Date(at)).map((x) => [x.type, Number(x.value)])); return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000) / 60_000);
}
export const isZone = (z: string) => { try { new Intl.DateTimeFormat('en-GB', { timeZone: z }); return z.length > 2; } catch { return false; } };
const local = (c: Clock, ms: number) => ms + zoneOffset(c.zone, ms) * 60_000, dayOf = (l: number) => new Date(l).toISOString().slice(0, 10);
export const localDay = (c: Clock, ms: number) => dayOf(local(c, ms)), localMinute = (c: Clock, ms: number) => Math.floor((local(c, ms) % DAY) / 60_000);
const works = (c: Clock, day: string, away: Away) => c.days.includes(new Date(`${day}T00:00:00Z`).getUTCDay()) && !c.holidays.includes(day) && !away.some(([a, b]) => a <= day && day <= b);
export const isWorkDay = (c: Clock, ms: number, away: Away = []) => works(c, localDay(c, ms), away);
export const atWork = (c: Clock, ms: number, away: Away = []) => { const m = localMinute(c, ms); return isWorkDay(c, ms, away) && m >= mins(c.from) && m < mins(c.to); };
/** Working hours between two moments. */
export function workHours(from: string, to: string, c: Clock, away: Away = []): number {
    const a = local(c, Date.parse(from)), b = local(c, Date.parse(to)); if (!(b > a)) return 0; let sum = 0;
    for (let d = Date.parse(dayOf(a)), n = 0; d <= b && n < 800; d += DAY, n++) if (works(c, dayOf(d), away)) sum += Math.max(0, Math.min(b, d + mins(c.to) * 60_000) - Math.max(a, d + mins(c.from) * 60_000));
    return Math.round((sum / H) * 100) / 100;
}
/** The moment when so many working hours are over. */
export function dueAt(from: string, hours: number, c: Clock, away: Away = []): string {
    const a = local(c, Date.parse(from)); let left = hours * H;
    for (let d = Date.parse(dayOf(a)), n = 0; n < 800; d += DAY, n++) { if (!works(c, dayOf(d), away)) continue; const s = Math.max(a, d + mins(c.from) * 60_000), e = d + mins(c.to) * 60_000; if (e <= s) continue; if (left <= e - s) { const l = s + left; return new Date(l - zoneOffset(c.zone, l) * 60_000).toISOString(); } left -= e - s; }
    return new Date(Date.parse(from) + 365 * DAY).toISOString();
}

// ----- Time allowed -----

export const KINDS = { decision: 'Approval without money', money: 'Approval with money', review: 'Technical or finance review', fix: 'Correct and send again', site: 'Attendance, overtime and site log', work: 'Work to do' } as const;
export type Kind = keyof typeof KINDS;
/** Working hours that MEMS suggests. Each organization can change them. */
export const HOURS: Record<Kind, number> = { decision: 8, money: 16, review: 24, fix: 16, site: 4, work: 24 };
const DECIDE = /^(approve|confirm|accept|decide|certify|release|agree|sign|close|verify|answer|promote|issue|ratify|authori[sz]e)\b/i;
export function kindOf(x: { adapter: string; stageKey: string; label: string; money: boolean }): Kind {
    if (/^(returned|back)\b/.test(x.stageKey) || /^(correct|revise|enter it again|rework)/i.test(x.label)) return 'fix';
    if (/^mat\./.test(x.adapter) && !/^(review|verify|approve)\b/.test(x.stageKey)) return 'work';
    if (/work_day|work_overtime/.test(x.adapter) || /^confirm the work done/i.test(x.label)) return 'site';
    if (/\b(review|score|evaluate|inspect|assess)/i.test(x.label)) return 'review';
    return DECIDE.test(x.label) ? (x.money ? 'money' : 'decision') : 'work';
}
export const isDecision = (k: string) => k === 'decision' || k === 'money' || k === 'review' || k === 'site';

export interface TatRules { hours: Record<Kind, number>; own: Record<string, number>; clock: Clock; target: number; remind: number; escalate: number; morning: boolean; managers: Record<string, string[]> }
export const RULES: TatRules = { hours: HOURS, own: {}, clock: CLOCK, target: 90, remind: 2, escalate: 8, morning: true, managers: {} };
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}), num = (v: unknown, d: number, a: number, b: number) => { const n = Number(v); return v !== '' && v !== null && Number.isFinite(n) && n >= a && n <= b ? Math.round(n * 100) / 100 : d; };
/** `home` is the time zone of the organization, used until another one is chosen. */
export function readRules(raw: unknown, home = ''): TatRules {
    const r = rec(raw), h = rec(r.hours), c = rec(r.clock), time = (v: unknown, d: string) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : d), days = Array.isArray(c.days) ? [...new Set(c.days.map(Number))].filter((d) => d >= 0 && d <= 6).sort() : CLOCK.days; let from = time(c.from, CLOCK.from), to = time(c.to, CLOCK.to); if (mins(to) - mins(from) < 60) { from = CLOCK.from; to = CLOCK.to; }
    return {
        hours: Object.fromEntries((Object.keys(KINDS) as Kind[]).map((k) => [k, num(h[k], HOURS[k], 0.5, 400)])) as Record<Kind, number>, own: Object.fromEntries(Object.entries(rec(r.own)).filter(([k, v]) => /^[a-z]+\.[a-z_.]{2,60}$/.test(k) && Number(v) >= 0.5 && Number(v) <= 400).map(([k, v]) => [k, Number(v)])),
        clock: { days: days.length ? days : CLOCK.days, from, to, holidays: [...new Set((Array.isArray(c.holidays) ? c.holidays : []).map(String).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort().slice(0, 200), zone: isZone(String(c.zone ?? '')) ? String(c.zone) : isZone(home) ? home : CLOCK.zone },
        target: num(r.target, RULES.target, 1, 100), remind: num(r.remind, RULES.remind, 0.5, 40), escalate: num(r.escalate, RULES.escalate, 1, 200), morning: r.morning !== false, managers: Object.fromEntries(Object.entries(rec(r.managers)).map(([k, v]) => [k.slice(0, 60), (Array.isArray(v) ? v.map(String) : []).filter((u) => /^[A-Za-z0-9_-]{1,128}$/.test(u)).slice(0, 20)])),
    };
}
export const hoursFor = (r: TatRules, adapter: string, kind: Kind) => r.own[adapter] ?? r.hours[kind];

// ----- The report -----

export interface TatRow { id: string; uid: string; module: string; label: string; title: string; step: string; kind: Kind; project: string; from: string; to: string; /** Working hours used, until now while it is open. */ hours: number; allowed: number; open: boolean; link: string }
export const late = (r: { hours: number; allowed: number }) => r.hours > r.allowed + 0.001;
const r1 = (n: number) => Math.round(n * 10) / 10, middle = (l: number[]) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
export interface Part { name: string; done: number; onTime: number; pct: number; median: number; open: number; openLate: number }
export interface TatReport { done: number; onTime: number; pct: number | null; median: number; average: number; allowed: number; open: number; openLate: number; /** On time in a row, newest first. */ streak: number; change: number | null; weeks: Array<Part & { start: string }>; modules: Part[]; kinds: Part[]; spread: Array<{ name: string; n: number; pct: number }>; slow: TatRow[]; waiting: TatRow[] }
const part = (name: string, l: TatRow[]): Part => { const d = l.filter((r) => !r.open), ok = d.filter((r) => !late(r)).length, o = l.filter((r) => r.open); return { name, done: d.length, onTime: ok, pct: d.length ? r1((ok / d.length) * 100) : 0, median: r1(middle(d.map((r) => r.hours))), open: o.length, openLate: o.filter(late).length }; };
const monday = (day: string) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const by = (l: TatRow[], key: (r: TatRow) => string) => { const m = new Map<string, TatRow[]>(); for (const r of l) m.set(key(r), [...(m.get(key(r)) ?? []), r]); return [...m].map(([k, x]) => part(k, x)).sort((a, b) => b.done + b.open - a.done - a.open); };
export function reportOf(rows: TatRow[], today: string, weeks = 12): TatReport {
    const all = part('', rows), done = rows.filter((r) => !r.open).sort((a, b) => b.to.localeCompare(a.to)), this_ = monday(today), starts = Array.from({ length: weeks }, (_, i) => { const d = new Date(`${this_}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 7 * (weeks - 1 - i)); return d.toISOString().slice(0, 10); });
    const wk = starts.map((start, i) => ({ start, ...part(start, done.filter((r) => { const d = r.to.slice(0, 10); return d >= start && (i === weeks - 1 || d < starts[i + 1]); })) })), half = weeks >> 1, side = (l: typeof wk) => { const n = l.reduce((s, w) => s + w.done, 0); return n ? (l.reduce((s, w) => s + w.onTime, 0) / n) * 100 : null; }, was = side(wk.slice(0, half)), is = side(wk.slice(half));
    const edges: Array<[string, (q: number) => boolean]> = [['In half the time', (q) => q <= 0.5], ['On time', (q) => q > 0.5 && q <= 1], ['Up to 2 times', (q) => q > 1 && q <= 2], ['More than 2 times', (q) => q > 2]];
    return { done: all.done, onTime: all.onTime, pct: all.done ? all.pct : null, median: all.median, average: done.length ? r1(done.reduce((s, r) => s + r.hours, 0) / done.length) : 0, allowed: done.length ? r1(done.reduce((s, r) => s + r.allowed, 0) / done.length) : 0, open: all.open, openLate: all.openLate, streak: (() => { const i = done.findIndex(late); return i < 0 ? done.length : i; })(), change: was !== null && is !== null ? r1(is - was) : null, weeks: wk, modules: by(rows, (r) => r.module), kinds: by(rows, (r) => KINDS[r.kind]),
        spread: edges.map(([name, f]) => { const n = done.filter((r) => f(r.hours / Math.max(r.allowed, 0.01))).length; return { name, n, pct: done.length ? r1((n / done.length) * 100) : 0 }; }), slow: done.filter(late).sort((a, b) => b.hours / b.allowed - a.hours / a.allowed).slice(0, 50), waiting: rows.filter((r) => r.open).sort((a, b) => b.hours / b.allowed - a.hours / a.allowed).slice(0, 200) };
}

// ----- What people write to the reminder -----

export type Intent = { what: 'list' | 'late' | 'today' | 'report' | 'help' | 'thanks' } | { what: 'approve' | 'open' | 'snooze'; n: number; hours?: number } | { what: 'find'; text: string };
export function intentOf(raw: string): Intent {
    const t = raw.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim(), n = Number(/\b(\d{1,2})\b/.exec(t)?.[1] ?? 0);
    if (/\b(snooze|remind me|later)\b/.test(t)) { const m = /(\d{1,2})\s*(hour|hr|h|day)/.exec(t), at = /\b(?:snooze|number|no|item)\s+(\d{1,2})\b(?!\s*(?:hour|hr|h\b|day))/.exec(t); return { what: 'snooze', n: at ? Number(at[1]) : 0, hours: m ? Number(m[1]) * (m[2] === 'day' ? 24 : 1) : /tomorrow/.test(t) ? 24 : 4 }; }
    if (/\b(approve|accept|confirm)\b/.test(t) && !/\bwhat|which|how many\b/.test(t)) return { what: 'approve', n }; if (/^(open|show|go to)\s+(number |no )?\d/.test(t)) return { what: 'open', n };
    if (/\b(thanks|thank you|asante|merci|great|well done)\b/.test(t)) return { what: 'thanks' }; if (/\b(late|overdue|delayed|missed)\b/.test(t)) return { what: 'late' }; if (/\b(today|due|deadline)\b/.test(t)) return { what: 'today' };
    if (/\b(report|tat|turnaround|performance|how am i|score|kpi)\b/.test(t)) return { what: 'report' }; if (/\b(help|what can you)\b/.test(t) || !t) return { what: 'help' };
    if (/\b(all|everything|pending|waiting|open|list|to ?do|actions?|approvals?|what|next)\b/.test(t)) return { what: 'list' }; return { what: 'find', text: t.slice(0, 80) };
}
export const span = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 10 ? `${r1(h)} h` : `${Math.round(h)} h`);
export function timeZones(): string[] { try { return [...new Set(['Etc/UTC', ...(Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone')])]; } catch { return ['Etc/UTC']; } }
