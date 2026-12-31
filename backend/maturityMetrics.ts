// ---------------------------------------------------------------------------
// Figures that Organization Maturity reads from the records of other modules, for a site or one cost center.
// Nothing is typed in: the same records always give the same figure. Values are kept for five minutes in
//   maturity_metric_values/{site}__{cost center}
// ---------------------------------------------------------------------------
import { getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { METRICS, type MetricKey } from '../src/shared/maturityAssess';

export interface Measured { value: number | null; count: number; at: string }
export type Measures = Record<MetricKey, Measured>;
const DAYS = 90, KEEP = 5 * 60_000, texts = (v: unknown) => (Array.isArray(v) ? v.map(str) : []), ms = (v: unknown) => Date.parse(str(v)), isDay = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(str(v));
const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : null), mean = (l: number[]) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 10) / 10 : null);

/** Pure: the figures from the records of one place. */
export function measure(x: { actions: Doc[]; tasks: Doc[]; orders: Doc[]; requests: Doc[]; incidents: Doc[] }, today: string, now = Date.now()): Record<MetricKey, { value: number | null; count: number }> {
    const since = now - DAYS * 86_400_000, first = new Date(since).toISOString().slice(0, 10), recent = (v: unknown) => ms(v) >= since;
    const due = x.actions.filter((d) => isDay(d.data.dueDate) && str(d.data.dueDate) >= first && (str(d.data.dueDate) < today || d.data.status === 'closed')), inTime = due.filter((d) => d.data.status === 'closed' && str(d.data.submittedAt || d.data.verifiedAt).slice(0, 10) <= str(d.data.dueDate));
    const openActions = x.actions.filter((d) => d.data.status !== 'closed'), done = x.tasks.filter((d) => d.data.status === 'closed' && str(d.data.closedBy) && recent(d.data.closedAt)), timed = done.filter((d) => str(d.data.dueAt));
    const end = (d: Doc) => str(d.data.scheduledEnd) || str(d.data.dueDate), closed = x.orders.filter((d) => d.data.status === 'closed' && recent(d.data.closedAt) && isDay(end(d))), open = x.orders.filter((d) => !['closed', 'cancelled'].includes(str(d.data.status)) && isDay(end(d)));
    const answered = x.requests.filter((d) => recent(d.data.createdAt) && Number.isFinite(ms(d.data.analyticsConvertedAt || d.data.convertedAt))), waiting = x.incidents.filter((d) => d.data.status !== 'cleared');
    const n = (value: number | null, count: number) => ({ value, count });
    return {
        action_on_time: n(share(inTime.length, due.length), due.length), action_overdue: n(x.actions.length ? openActions.filter((d) => isDay(d.data.dueDate) && str(d.data.dueDate) < today).length : null, openActions.length),
        task_on_time: n(share(timed.filter((d) => ms(d.data.closedAt) <= ms(d.data.dueAt)).length, timed.length), timed.length), task_hours: n(mean(done.map((d) => (ms(d.data.closedAt) - ms(d.data.createdAt)) / 3_600_000).filter((h) => h >= 0)), done.length),
        order_on_time: n(share(closed.filter((d) => str(d.data.closedAt).slice(0, 10) <= end(d)).length, closed.length), closed.length), order_overdue: n(share(open.filter((d) => end(d) < today).length, open.length), open.length),
        request_hours: n(mean(answered.map((d) => (ms(d.data.analyticsConvertedAt || d.data.convertedAt) - ms(d.data.createdAt)) / 3_600_000).filter((h) => h >= 0)), answered.length), incident_open: n(x.orders.length ? waiting.length : null, waiting.length),
    };
}
type Records = { structure: Doc[]; actions: Doc[]; tasks: Doc[]; orders: Doc[]; requests: Doc[]; incidents: Doc[]; users: Doc[] };
async function recordsOf(orgId: string): Promise<Records> {
    const root = `organizations/${orgId}`, none = () => [] as Doc[], [structure, actions, tasks, orders, requests, incidents, users] = await Promise.all([listDocs(`${root}/structure`), listDocs(`${root}/maturity_actions`), listDocs(`${root}/workflow_tasks`).catch(none), listDocs(`${root}/work_orders`).catch(none), listDocs(`${root}/work_requests`).catch(none), listDocs(`${root}/safety_incidents`).catch(none), listDocs('users')]);
    return { structure, actions, tasks, orders, requests, incidents, users: users.filter((u) => u.data.orgId === orgId) };
}
function measuresAt(x: Records, siteId: string, sectionId: string, today: string, at: string): Measures {
    const parent = new Map(x.structure.map((d) => [d.id, str(d.data.parentId)])), place = sectionId || siteId, inside = (id: string) => { for (let n = id, i = 0; n && i < 20; n = parent.get(n) ?? '', i++) if (n === place) return true; return false; };
    const here = (d: Doc) => str(d.data.costCenterId) === place || str(d.data.siteId) === place || texts(d.data.path).includes(place), staff = new Set(x.users.filter((u) => Array.isArray(u.data.assignments) && u.data.assignments.some((a) => isObj(a) && inside(str(a.nodeId)))).map((u) => u.id)), mine = x.orders.filter(here), codes = new Set(mine.map((d) => d.id));
    const values = measure({ actions: x.actions.filter((d) => str(d.data.sectionId) && (sectionId ? d.data.sectionId === sectionId : d.data.siteId === siteId)), tasks: x.tasks.filter((d) => staff.has(str(d.data.closedBy))), orders: mine, requests: x.requests.filter(here), incidents: x.incidents.filter((d) => codes.has(str(d.data.woCode))) }, today);
    return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { ...v, at }])) as Measures;
}
export async function measuresFor(orgId: string, siteId: string, sectionId: string, today: string): Promise<Measures> { return (await measuresForMany(orgId, [{ siteId, sectionId }], today)).get(sectionId || siteId)!; }
/** Several places at once. The records are read one time only, and only when a value is older than five minutes. */
export async function measuresForMany(orgId: string, places: Array<{ siteId: string; sectionId: string }>, today: string): Promise<Map<string, Measures>> {
    const out = new Map<string, Measures>(), at = nowIso(), path = (p: { siteId: string; sectionId: string }) => `organizations/${orgId}/maturity_metric_values/${p.siteId}__${p.sectionId || 'site'}`, stale: typeof places = [];
    await Promise.all(places.map(async (p) => { const kept = await getDoc(path(p)), values = kept && isObj(kept.data.values) ? kept.data.values : null; if (values && Date.now() - ms(kept!.data.at) < KEEP && METRICS.every((m) => isObj(values[m.key]))) out.set(p.sectionId || p.siteId, values as unknown as Measures); else stale.push(p); }));
    if (!stale.length) return out; const records = await recordsOf(orgId);
    await Promise.all(stale.map(async (p) => { const m = measuresAt(records, p.siteId, p.sectionId, today, at); out.set(p.sectionId || p.siteId, m); await writeDoc(path(p), { values: m as unknown as Record<string, never>, at }).catch(() => null); })); return out;
}
