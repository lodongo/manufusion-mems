/** What a person of a contractor did: entries at the gate, actions, and the activities they work on. No database access. */
const share = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
export interface PersonAction { code: string; title: string; category: string; priority: string; due: string; status: string; owner: string; doneAt: string; closedAt: string }
export interface Closure { all: number; closed: number; done: number; open: number; late: number; onTime: number; rate: number; onTimeRate: number }
/** Closed means that someone else checked it. Cancelled actions do not count. On time: done by its day, out of what is done. */
export function closureOf(list: PersonAction[], today: string): Closure {
    const l = list.filter((x) => x.status !== 'cancelled'), closed = l.filter((x) => x.status === 'verified').length, finished = l.filter((x) => x.status === 'done' || x.status === 'verified'), onTime = finished.filter((x) => x.doneAt && x.doneAt.slice(0, 10) <= x.due).length;
    return { all: l.length, closed, done: finished.length - closed, open: l.length - finished.length, late: l.filter((x) => x.status === 'open' && x.due < today).length, onTime, rate: share(closed, l.length), onTimeRate: share(onTime, finished.length) };
}
export interface PersonActivity { id: string; name: string; scope: string; milestone: string; start: string; end: string; progress: number }
export const daysOfActivity = (a: Pick<PersonActivity, 'start' | 'end'>) => (a.start && a.end ? Math.max(1, Math.round((Date.parse(a.end) - Date.parse(a.start)) / 86_400_000) + 1) : 1);
/** What an activity should have reached by the evening of a day, by its dates. */
export const plannedBy = (a: Pick<PersonActivity, 'start' | 'end'>, day: string) => (!a.start || !a.end || day < a.start ? 0 : day >= a.end ? 100 : Math.round((daysOfActivity({ start: a.start, end: day }) / daysOfActivity(a)) * 1000) / 10);
export interface Progress { count: number; finished: number; behind: number; rate: number; planned: number }
/** The progress of several activities. A long one weighs more than a short one. */
export function progressOf(list: PersonActivity[], today: string): Progress {
    const all = list.reduce((s, a) => s + daysOfActivity(a), 0), mean = (f: (a: PersonActivity) => number) => (all ? Math.round((list.reduce((s, a) => s + f(a) * daysOfActivity(a), 0) / all) * 10) / 10 : 0);
    return { count: list.length, finished: list.filter((a) => a.progress >= 100).length, behind: list.filter((a) => a.progress + 0.05 < plannedBy(a, today)).length, rate: mean((a) => a.progress), planned: mean((a) => plannedBy(a, today)) };
}
export const LOG = { in: 'Signed in', out: 'Signed out', entered: 'Entered by the site', corrected: 'Corrected', stopped: 'Stopped at the gate', scan: 'Badge scanned' } as const;
export type LogKind = keyof typeof LOG;
export interface LogRow { id: string; at: string; date: string; name: string; worker: string; contract: string; company: string; what: LogKind; time: string; how: string; by: string; metres: number | null; note: string; ok: boolean }
