// What was really done in an area, and what it changed. Taps back and forth do not count: for each criterion only the level
// at the start and at the end of the time counts, with new proof, plans, closed actions and suggestions.

export type Kind = 'level' | 'proof' | 'plan' | 'done' | 'idea';
/** t time, u person, c criterion, k kind, f level before, o level after */
export interface Event { t: string; u: string; c: string; k: Kind; f?: number | null; o?: number | null }
export interface Area { sectionId: string; programCode: string; total: number; events: Event[] }
export const KEEP_DAYS = 35, KEEP_EVENTS = 600;
/** Adds an event. Several taps of one person on one criterion within ten minutes stay one event, from the first level to the last. */
export function addEvent(list: Event[], e: Event, now = Date.parse(e.t)): Event[] {
    const fresh = list.filter((x) => now - Date.parse(x.t) < KEEP_DAYS * 86_400_000), at = e.k === 'level' ? fresh.reduce((n, x, i) => (x.k === 'level' && x.c === e.c ? i : n), -1) : -1, last = fresh[at];
    if (last && last.u === e.u && now - Date.parse(last.t) < 600_000) return [...fresh.filter((_, i) => i !== at), { ...e, f: last.f ?? null }].slice(-KEEP_EVENTS);
    return [...fresh, e].slice(-KEEP_EVENTS);
}
export interface Effect { raised: number; lowered: number; proof: number; plans: number; done: number; ideas: number; count: number; /** Change of the score of the area, in points of 5. */ impact: number; people: number }
export const NO_EFFECT: Effect = { raised: 0, lowered: 0, proof: 0, plans: 0, done: 0, ideas: 0, count: 0, impact: 0, people: 0 };
export function effectOf(area: Area, from: string, only?: (u: string) => boolean): Effect {
    const l = area.events.filter((e) => e.t >= from && (!only || only(e.u))), first = new Map<string, Event>(), last = new Map<string, Event>(), out = { ...NO_EFFECT };
    for (const e of [...l].sort((a, b) => a.t.localeCompare(b.t))) if (e.k === 'level') { if (!first.has(e.c)) first.set(e.c, e); last.set(e.c, e); } else out[e.k === 'proof' ? 'proof' : e.k === 'plan' ? 'plans' : e.k === 'done' ? 'done' : 'ideas']++;
    let sum = 0; for (const [c, e] of last) { const f = first.get(c)!.f, o = e.o; if (typeof o !== 'number' || typeof f !== 'number' || o === f) continue; sum += o - f; if (o > f) out.raised++; else out.lowered++; }
    out.count = out.raised + out.lowered + out.proof + out.plans + out.done + out.ideas; out.impact = area.total ? Math.round((sum / area.total) * 1000) / 1000 : 0; out.people = new Set(l.map((e) => e.u)).size; return out;
}
/** Several areas together: work adds up, the impact is the average of the areas. */
export function together(list: Effect[]): Effect {
    const out = { ...NO_EFFECT }; for (const e of list) for (const k of ['raised', 'lowered', 'proof', 'plans', 'done', 'ideas', 'count', 'people'] as const) out[k] += e[k];
    out.impact = list.length ? Math.round((list.reduce((n, e) => n + e.impact, 0) / list.length) * 1000) / 1000 : 0; return out;
}
export type Range = 'day' | 'month' | 'since';
export const RANGES: Record<Range, string> = { day: '24 hours', month: 'Last month', since: 'Since the last assessment' };
/** From when a time counts. The month never goes back before the last closed assessment. */
export function startOf(range: Range, now: string, lastClosed: string): string {
    const back = (days: number) => new Date(Date.parse(now) - days * 86_400_000).toISOString(); if (range === 'day') return back(1);
    const month = back(30); return range === 'month' ? (lastClosed > month ? lastClosed : month) : lastClosed || back(KEEP_DAYS);
}
export interface Ranked { id: string; name: string; effect: Effect }
/** The three with most work, the three with most gain in score, and the three with least work. Nobody is in the last list who is in the first. */
export function podium(list: Ranked[]) {
    const active = [...list].sort((a, b) => b.effect.count - a.effect.count || b.effect.impact - a.effect.impact), top = active.filter((x) => x.effect.count > 0).slice(0, 3), ids = new Set(top.map((x) => x.id));
    return { active: top, progress: [...list].filter((x) => x.effect.impact > 0).sort((a, b) => b.effect.impact - a.effect.impact).slice(0, 3), quiet: active.reverse().filter((x) => !ids.has(x.id)).slice(0, 3) };
}
