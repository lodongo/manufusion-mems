/**
 * Maintenance window planning model shared by the Gantt and its tests. Pure: no I/O, no authorization.
 * Every apply goes through the backend (window_reschedule), which re-validates personnel, PM intervals,
 * equipment overlap, safety and capacity before anything is saved.
 */
export type GanttSettings = {
    /** order: each activity of a work order follows the previous one (finish-to-start). free: planned starts only. */
    sequence: 'order' | 'free';
    /** flag: same-person overlaps are shown in red. serialize: the scenario pushes the later activity after the earlier one. */
    personOverlap: 'flag' | 'serialize';
    lagMinutes: number;
    /** Snapping for edited start times (minutes): 15, 30 or 60, so every start stays on a quarter hour. */
    snapMinutes: number;
    /** Fallback when no workforce shift rule is configured for a person (hours per day). */
    shiftHours: number;
    /** Fallback equipment availability per day when no shift rule applies (hours). */
    equipmentHoursPerDay: number;
    /** Day timeline axis (local hours). */
    axisStartHour: number;
    axisEndHour: number;
    /** People registered by the planner as critical resources for this window. */
    criticalPeople: string[];
};

export const DEFAULT_GANTT_SETTINGS: GanttSettings = {
    sequence: 'order', personOverlap: 'flag', lagMinutes: 0, snapMinutes: 15, shiftHours: 8, equipmentHoursPerDay: 24,
    axisStartHour: 0, axisEndHour: 24, criticalPeople: [],
};

const clamp = (n: unknown, lo: number, hi: number, fallback: number) => {
    const v = Number(n);
    return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
};

/** Validates untrusted settings (request body or stored record) into a safe, complete object. */
export function normalizeGanttSettings(raw: unknown, allowedPeople?: readonly string[]): GanttSettings {
    const v = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const d = DEFAULT_GANTT_SETTINGS;
    const axisStartHour = Math.round(clamp(v.axisStartHour, 0, 23, d.axisStartHour));
    const axisEndHour = Math.round(clamp(v.axisEndHour, axisStartHour + 1, 24, d.axisEndHour));
    const people = Array.isArray(v.criticalPeople) ? v.criticalPeople.filter((x): x is string => typeof x === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(x)) : [];
    return {
        sequence: v.sequence === 'free' ? 'free' : 'order',
        personOverlap: v.personOverlap === 'serialize' ? 'serialize' : 'flag',
        lagMinutes: Math.round(clamp(v.lagMinutes, 0, 240, d.lagMinutes)),
        snapMinutes: [15, 30, 60].includes(Number(v.snapMinutes)) ? Number(v.snapMinutes) : d.snapMinutes,
        shiftHours: clamp(v.shiftHours, 1, 24, d.shiftHours),
        equipmentHoursPerDay: clamp(v.equipmentHoursPerDay, 1, 24, d.equipmentHoursPerDay),
        axisStartHour, axisEndHour,
        criticalPeople: [...new Set(people)].filter(p => !allowedPeople || allowedPeople.includes(p)).slice(0, 50),
    };
}

export type PlanActivity = {
    key: string; woCode: string; taskId: string; title: string;
    /** Planned duration in hours. */
    hours: number;
    /** Planned start (epoch ms) or null when not yet scheduled. */
    start: number | null;
    personnel: string[];
    /** Position of the activity inside its work order (sequence order). */
    seq: number;
    status: string;
    windowId: string;
};
export type Scheduled = PlanActivity & { start: number; end: number; moved: boolean; pushedBy: string };

const MIN = 60000, HOUR = 3600000;
export const snap = (ms: number, minutes: number) => Math.round(ms / (minutes * MIN)) * minutes * MIN;

/**
 * Builds the scenario: edited starts override planned starts, then the selected sequence and overlap rules apply.
 * Unscheduled activities without an edit are left out (they have no position in time).
 */
export function scheduleActivities(activities: readonly PlanActivity[], settings: GanttSettings, edits: Record<string, number> = {}): Scheduled[] {
    const lag = settings.lagMinutes * MIN;
    // Pushed starts land on the next snap step so every applied start stays on a quarter hour.
    const up = (ms: number) => Math.ceil(ms / (settings.snapMinutes * MIN)) * settings.snapMinutes * MIN;
    const base = activities
        .map(a => ({ ...a, desired: edits[a.key] ?? a.start }))
        .filter((a): a is PlanActivity & { desired: number } => a.desired !== null && Number.isFinite(a.desired) && a.hours > 0);
    const out = new Map<string, Scheduled>();
    const byOrder = new Map<string, typeof base>();
    for (const a of base) byOrder.set(a.woCode, [...(byOrder.get(a.woCode) || []), a]);
    for (const list of byOrder.values()) {
        list.sort((x, y) => x.seq - y.seq || x.desired - y.desired);
        let prevEnd = -Infinity, prevKey = '';
        for (const a of list) {
            const chained = settings.sequence === 'order' && prevEnd > -Infinity ? up(prevEnd + lag) : -Infinity;
            const start = Math.max(a.desired, chained);
            const end = start + a.hours * HOUR;
            out.set(a.key, { ...a, start, end, moved: edits[a.key] !== undefined || start !== a.start, pushedBy: start > a.desired ? prevKey : '' });
            prevEnd = end; prevKey = a.key;
        }
    }
    if (settings.personOverlap === 'serialize') {
        // Repeat until stable: push later activities of the same person after the earlier one, then re-chain orders.
        for (let pass = 0; pass < 50; pass++) {
            let changed = false;
            const sorted = [...out.values()].sort((x, y) => x.start - y.start || x.key.localeCompare(y.key));
            const free = new Map<string, { at: number; key: string }>();
            for (const a of sorted) {
                const blocker = a.personnel.map(p => free.get(p)).filter((x): x is { at: number; key: string } => !!x).sort((x, y) => y.at - x.at)[0];
                if (blocker && blocker.at > a.start) {
                    const start = up(blocker.at), end = start + a.hours * HOUR;
                    out.set(a.key, { ...a, start, end, moved: true, pushedBy: blocker.key });
                    changed = true;
                    break;
                }
                for (const p of a.personnel) free.set(p, { at: Math.max(free.get(p)?.at ?? -Infinity, a.end), key: a.key });
            }
            if (!changed) break;
            if (settings.sequence === 'order') {
                for (const list of byOrder.values()) {
                    const items = list.map(a => out.get(a.key)!).filter(Boolean).sort((x, y) => x.seq - y.seq);
                    for (let i = 1; i < items.length; i++) {
                        const min = up(items[i - 1].end + lag);
                        if (items[i].start < min) out.set(items[i].key, { ...items[i], start: min, end: min + items[i].hours * HOUR, moved: true, pushedBy: items[i - 1].key });
                    }
                }
            }
        }
    }
    return [...out.values()].sort((x, y) => x.start - y.start || x.woCode.localeCompare(y.woCode) || x.seq - y.seq);
}

export type Overlap = { person: string; a: string; b: string; minutes: number };
/** Same-person overlaps. Each pair is reported once. */
export function personOverlaps(items: readonly Scheduled[]): Overlap[] {
    const out: Overlap[] = [];
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j], minutes = (Math.min(a.end, b.end) - Math.max(a.start, b.start)) / MIN;
        if (minutes <= 0) continue;
        for (const p of a.personnel) if (b.personnel.includes(p)) out.push({ person: p, a: a.key, b: b.key, minutes: Math.round(minutes) });
    }
    return out;
}

export type CriticalResult = { finish: number; start: number; float: Record<string, number>; critical: Set<string>; criticalPeople: string[]; chain: string[] };
/**
 * Resource-aware critical path: precedence is the order sequence (when enabled) plus each person's
 * activity sequence. Float is measured against the scenario finish.
 */
export function criticalPath(items: readonly Scheduled[], settings: GanttSettings): CriticalResult {
    if (!items.length) return { finish: 0, start: 0, float: {}, critical: new Set(), criticalPeople: [], chain: [] };
    const succ = new Map<string, Set<string>>(), pred = new Map<string, Set<string>>();
    const link = (from: string, to: string) => { if (from === to) return; (succ.get(from) || succ.set(from, new Set()).get(from)!).add(to); (pred.get(to) || pred.set(to, new Set()).get(to)!).add(from); };
    if (settings.sequence === 'order') {
        const byOrder = new Map<string, Scheduled[]>();
        for (const a of items) byOrder.set(a.woCode, [...(byOrder.get(a.woCode) || []), a]);
        for (const list of byOrder.values()) { list.sort((x, y) => x.seq - y.seq); for (let i = 1; i < list.length; i++) link(list[i - 1].key, list[i].key); }
    }
    const people = [...new Set(items.flatMap(a => a.personnel))];
    for (const p of people) { const list = items.filter(a => a.personnel.includes(p)).sort((x, y) => x.start - y.start); for (let i = 1; i < list.length; i++) link(list[i - 1].key, list[i].key); }
    const finish = Math.max(...items.map(a => a.end)), start = Math.min(...items.map(a => a.start));
    const byKey = new Map(items.map(a => [a.key, a]));
    const lateFinish = new Map<string, number>();
    const order = [...items].sort((x, y) => y.end - x.end);
    // Backward pass on a DAG ordered by end time (successors always end later than their predecessors start).
    const visit = (key: string, depth = 0): number => {
        const known = lateFinish.get(key); if (known !== undefined) return known;
        if (depth > items.length + 1) return finish;
        const next = [...(succ.get(key) || [])];
        const lf = next.length ? Math.min(...next.map(k => visit(k, depth + 1) - byKey.get(k)!.hours * HOUR)) : finish;
        lateFinish.set(key, lf); return lf;
    };
    for (const a of order) visit(a.key);
    const float: Record<string, number> = {}, critical = new Set<string>();
    for (const a of items) { const f = Math.max(0, (lateFinish.get(a.key)! - a.end) / MIN); float[a.key] = Math.round(f); if (f < 1) critical.add(a.key); }
    // Longest critical chain from the earliest critical activity to the finish.
    const chain: string[] = [];
    let cur = [...critical].map(k => byKey.get(k)!).filter(a => ![...(pred.get(a.key) || [])].some(p => critical.has(p))).sort((x, y) => x.start - y.start)[0];
    const guard = new Set<string>();
    while (cur && !guard.has(cur.key)) { guard.add(cur.key); chain.push(cur.key); cur = [...(succ.get(cur.key) || [])].filter(k => critical.has(k)).map(k => byKey.get(k)!).sort((x, y) => x.start - y.start)[0]; }
    const criticalPeople = people.filter(p => items.some(a => critical.has(a.key) && a.personnel.includes(p)));
    return { finish, start, float, critical, criticalPeople, chain };
}

/** Merged busy hours (overlaps counted once) for spans clipped to [from,to). */
export function busyHours(spans: readonly { start: number; end: number }[], from = -Infinity, to = Infinity): number {
    const clipped = spans.map(s => ({ start: Math.max(s.start, from), end: Math.min(s.end, to) })).filter(s => s.end > s.start).sort((a, b) => a.start - b.start);
    let total = 0, end = -Infinity;
    for (const s of clipped) { if (s.end <= end) continue; total += s.end - Math.max(s.start, end); end = s.end; }
    return total / HOUR;
}

/** Sum of planned hours (overlaps counted twice: a person working two jobs at once is over-loaded). */
export function plannedHours(spans: readonly { start: number; end: number }[], from = -Infinity, to = Infinity): number {
    return spans.reduce((n, s) => n + Math.max(0, Math.min(s.end, to) - Math.max(s.start, from)), 0) / HOUR;
}

export const loadingPercent = (planned: number, available: number | null) => available && available > 0 ? Math.round((1000 * planned) / available) / 10 : null;
export type LoadTone = 'neutral' | 'success' | 'warn' | 'danger';
export const loadTone = (pct: number | null): LoadTone => pct === null ? 'neutral' : pct > 100 ? 'danger' : pct >= 85 ? 'warn' : 'success';

/** Local calendar day (YYYY-MM-DD) and minute of day of an instant in a time zone. */
export function localParts(ms: number, zone: string): { day: string; minute: number } {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
    const p = (k: string) => parts.find(x => x.type === k)?.value || '00';
    return { day: `${p('year')}-${p('month')}-${p('day')}`, minute: Number(p('hour')) * 60 + Number(p('minute')) };
}

/** Instant of a local day and minute of day in a time zone (DST-safe for whole and quarter hours). */
export function zonedEpoch(day: string, minute: number, zone: string): number {
    const [y, m, d] = day.split('-').map(Number);
    const guess = Date.UTC(y, m - 1, d, 0, minute);
    const offset = (at: number) => { const l = localParts(at, zone), [ly, lm, ld] = l.day.split('-').map(Number); return Date.UTC(ly, lm - 1, ld, 0, l.minute) - at; };
    const first = guess - offset(guess);
    return guess - offset(first);
}

/** Hours of a span falling inside one local day. */
export function hoursInDay(span: { start: number; end: number }, day: string, zone: string): number {
    const from = zonedEpoch(day, 0, zone), to = zonedEpoch(addDays(day, 1), 0, zone);
    return Math.max(0, Math.min(span.end, to) - Math.max(span.start, from)) / HOUR;
}

export function addDays(day: string, n: number): string {
    const x = new Date(day + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10);
}

/** Planned person hours per day (overlaps count twice) and merged busy hours, for the loading views. */
export function personDayLoad(items: readonly Scheduled[], person: string, day: string, zone: string) {
    const from = zonedEpoch(day, 0, zone), to = zonedEpoch(addDays(day, 1), 0, zone);
    const spans = items.filter(a => a.personnel.includes(person)).map(a => ({ start: a.start, end: a.end }));
    return { planned: plannedHours(spans, from, to), busy: busyHours(spans, from, to) };
}
