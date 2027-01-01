// ---------------------------------------------------------------------------
// Figures that Organization Maturity reads from the records of other modules, for a site or one cost center.
// Nothing is typed in: the same records always give the same figure. Values are kept for five minutes in
//   maturity_metric_values/{site}__{cost center}
// ---------------------------------------------------------------------------
import { getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { METRICS, type MetricKey } from '../src/shared/maturityAssess';
import { percentOf } from '../src/shared/maturity';
import { activityPath, areaOf } from './maturityEvents';

export interface Measured { value: number | null; count: number; at: string }
export type Measures = Record<MetricKey, Measured>;
const DAYS = 90, KEEP = 5 * 60_000, texts = (v: unknown) => (Array.isArray(v) ? v.map(str) : []), ms = (v: unknown) => (typeof v === 'number' ? v : Date.parse(str(v))), isDay = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(str(v));
const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : null), mean = (l: number[]) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 10) / 10 : null);

/** Kinds of maintenance: planned care, and work that could not be planned. Corrective work is in neither. */
const CARE = new Set(['MAI-001', 'MAI-003', 'MAI-004', 'MAI-005', 'MAI-008', 'MAI-011']), SUDDEN = new Set(['MAI-006', 'MAI-007']);

/** Pure: the figures from the records of one place. */
export function measure(x: { actions: Doc[]; tasks: Doc[]; orders: Doc[]; requests: Doc[]; incidents: Doc[]; ideas?: Doc[]; runs?: Doc[]; counts?: Doc[]; production?: Doc[]; /** People of the place, and those who did something. */ people?: number; active?: number }, today: string, now = Date.now()): Record<MetricKey, { value: number | null; count: number }> {
    const since = now - DAYS * 86_400_000, first = new Date(since).toISOString().slice(0, 10), recent = (v: unknown) => ms(v) >= since;
    const due = x.actions.filter((d) => isDay(d.data.dueDate) && str(d.data.dueDate) >= first && (str(d.data.dueDate) < today || d.data.status === 'closed')), inTime = due.filter((d) => d.data.status === 'closed' && str(d.data.submittedAt || d.data.verifiedAt).slice(0, 10) <= str(d.data.dueDate));
    const openActions = x.actions.filter((d) => d.data.status !== 'closed'), done = x.tasks.filter((d) => d.data.status === 'closed' && str(d.data.closedBy) && recent(d.data.closedAt)), timed = done.filter((d) => str(d.data.dueAt));
    // Work-order schedules can be stored as either a date or a local date and time.
    // These measures compare calendar dates, just as they do for closure dates.
    const dateOf = (v: unknown) => { const s = str(v); return /^\d{4}-\d{2}-\d{2}(?:$|T\d{2}:\d{2})/.test(s) && Number.isFinite(Date.parse(s)) ? s.slice(0, 10) : ''; };
    const end = (d: Doc) => dateOf(d.data.scheduledEnd) || dateOf(d.data.dueDate), closed = x.orders.filter((d) => d.data.status === 'closed' && recent(d.data.closedAt) && isDay(end(d))), open = x.orders.filter((d) => !['closed', 'cancelled'].includes(str(d.data.status)) && isDay(end(d)));
    const answered = x.requests.filter((d) => recent(d.data.createdAt) && Number.isFinite(ms(d.data.analyticsConvertedAt || d.data.convertedAt))), waiting = x.incidents.filter((d) => d.data.status !== 'cleared');
    const n = (value: number | null, count: number) => ({ value, count }), yearAgo = new Date(now - 365 * 86_400_000).toISOString().slice(0, 10), days = (a: unknown, b: unknown) => (ms(b) - ms(a)) / 86_400_000, twoWeeks = 14;
    const made = x.orders.filter((d) => recent(d.data.createdAt) && d.data.status !== 'cancelled'), sudden = made.filter((d) => SUDDEN.has(str(d.data.maintenanceTypeCode))), perMachine = new Map<string, number>(); for (const d of sudden) { const k = str(d.data.assetTag) || str(d.data.unitId); if (k) perMachine.set(k, (perMachine.get(k) ?? 0) + 1); }
    const care = closed.filter((d) => CARE.has(str(d.data.maintenanceTypeCode))), unanswered = x.requests.filter((d) => !str(d.data.analyticsConvertedAt || d.data.convertedAt) && !['rejected', 'cancelled', 'closed', 'converted', 'declined'].includes(str(d.data.status)) && days(d.data.createdAt, now) > 7), solved = x.actions.filter((d) => d.data.status === 'closed' && recent(d.data.verifiedAt || d.data.closedAt)).map((d) => days(d.data.createdAt, d.data.verifiedAt || d.data.closedAt)).filter((v) => v >= 0);
    const ideas = (x.ideas ?? []).filter((d) => recent(d.data.at)), decided = ideas.filter((d) => d.data.status !== 'new'), dueIdeas = ideas.filter((d) => d.data.status !== 'new' || days(d.data.at, now) > twoWeeks);
    const runs = (x.runs ?? []).filter((d) => isDay(d.data.scheduledDate) && str(d.data.scheduledDate) >= yearAgo), dueRuns = runs.filter((d) => d.data.status !== 'created' && (str(d.data.lockedAt) || str(d.data.scheduledDate) < today)), results = new Map<string, Array<{ at: string; v: number }>>();
    for (const d of x.runs ?? []) { const s = isObj(d.data.score) ? d.data.score.score : null, at = str(d.data.archivedAt); if (d.data.status !== 'archived' || typeof s !== 'number' || at.slice(0, 10) < yearAgo) continue; const k = `${str(d.data.sectionId)}__${str(d.data.programCode)}`; results.set(k, [...(results.get(k) ?? []), { at, v: percentOf(s) }]); }
    const lines = (x.counts ?? []).filter((d) => recent(d.data.createdAt) && d.data.status !== 'disregarded').flatMap((d) => (Array.isArray(d.data.lines) ? d.data.lines.filter(isObj) : [])).filter((l) => typeof l.counted === 'number' && l.verified === true), output = (x.production ?? []).filter((d) => d.data.status === 'closed' && isDay(str(d.data.end)) && recent(isObj(d.data.closing) ? d.data.closing.closedAt : ''));
    const all = [...results.values()].map((l) => l.sort((a, b) => a.at.localeCompare(b.at))), falls = all.flatMap((l) => l.slice(1).map((r, i) => Math.max(0, l[i].v - r.v))), round = (v: number) => Math.round(v * 10) / 10;
    return {
        action_on_time: n(share(inTime.length, due.length), due.length), action_overdue: n(x.actions.length ? openActions.filter((d) => isDay(d.data.dueDate) && str(d.data.dueDate) < today).length : null, openActions.length),
        task_on_time: n(share(timed.filter((d) => ms(d.data.closedAt) <= ms(d.data.dueAt)).length, timed.length), timed.length), task_hours: n(mean(done.map((d) => (ms(d.data.closedAt) - ms(d.data.createdAt)) / 3_600_000).filter((h) => h >= 0)), done.length),
        order_on_time: n(share(closed.filter((d) => str(d.data.closedAt).slice(0, 10) <= end(d)).length, closed.length), closed.length), order_overdue: n(share(open.filter((d) => end(d) < today).length, open.length), open.length),
        request_hours: n(mean(answered.map((d) => (ms(d.data.analyticsConvertedAt || d.data.convertedAt) - ms(d.data.createdAt)) / 3_600_000).filter((h) => h >= 0)), answered.length), incident_open: n(x.orders.length ? waiting.length : null, waiting.length),
        pm_on_time: n(share(care.filter((d) => str(d.data.closedAt).slice(0, 10) <= end(d)).length, care.length), care.length), breakdown_share: n(share(sudden.length, made.length), made.length), fault_repeat: n(made.length ? [...perMachine.values()].filter((v) => v > 1).length : null, sudden.length),
        request_open: n(x.requests.length ? unanswered.length : null, unanswered.length), action_days: n(mean(solved), solved.length), idea_answered: n(share(dueIdeas.filter((d) => d.data.status !== 'new' && days(d.data.at, d.data.decidedAt) <= twoWeeks).length, dueIdeas.length), dueIdeas.length), idea_used: n(share(decided.filter((d) => d.data.status === 'promoted').length, decided.length), decided.length),
        people_active: n(x.people && x.active !== undefined ? share(Math.min(x.active, x.people), x.people) : null, x.people ?? 0), assessment_on_time: n(share(dueRuns.filter((d) => str(d.data.lockedAt) && d.data.lockedLate !== true && str(d.data.lockedAt).slice(0, 10) <= str(d.data.scheduledDate)).length, dueRuns.length), dueRuns.length),
        score_low: n(all.length ? round(Math.min(...all.flat().map((r) => r.v))) : null, all.flat().length), score_fall: n(falls.length ? round(Math.max(...falls)) : null, falls.length), stock_accuracy: n(share(lines.filter((l) => Math.abs(Number(l.counted) - Number(l.expected)) < 1e-6).length, lines.length), lines.length), production_on_time: n(share(output.filter((d) => str((d.data.closing as { closedAt?: unknown }).closedAt).slice(0, 10) <= str(d.data.end)).length, output.length), output.length),
    };
}
type Records = { structure: Doc[]; actions: Doc[]; tasks: Doc[]; orders: Doc[]; requests: Doc[]; incidents: Doc[]; users: Doc[]; ideas: Doc[]; runs: Doc[]; counts: Doc[]; production: Doc[]; activity: Doc[]; stores: Doc[] };
async function recordsOf(orgId: string): Promise<Records> {
    const root = `organizations/${orgId}`, none = () => [] as Doc[], [structure, actions, tasks, orders, requests, incidents, users, ideas, runs, counts, production, activity, stores] = await Promise.all([listDocs(`${root}/structure`), listDocs(`${root}/maturity_actions`), listDocs(`${root}/workflow_tasks`).catch(none), listDocs(`${root}/work_orders`).catch(none), listDocs(`${root}/work_requests`).catch(none), listDocs(`${root}/safety_incidents`).catch(none), listDocs('users'), ...['maturity_suggestions', 'maturity_runs', 'stock_take_sessions', 'production_orders'].map((k) => listDocs(`${root}/${k}`).catch(none)), listDocs(activityPath(orgId)).catch(none), listDocs(`${root}/warehouses`).catch(none)]);
    return { structure, actions, tasks, orders, requests, incidents, ideas, runs, counts, production, activity, stores, users: users.filter((u) => u.data.orgId === orgId) };
}
function measuresAt(x: Records, siteId: string, sectionId: string, today: string, at: string): Measures {
    const parent = new Map(x.structure.map((d) => [d.id, str(d.data.parentId)])), place = sectionId || siteId, inside = (id: string) => { for (let n = id, i = 0; n && i < 20; n = parent.get(n) ?? '', i++) if (n === place) return true; return false; }, inSite = (id: string) => { for (let n = id, i = 0; n && i < 20; n = parent.get(n) ?? '', i++) if (n === siteId) return true; return false; };
    const here = (d: Doc) => str(d.data.costCenterId) === place || str(d.data.siteId) === place || texts(d.data.path).includes(place), staff = new Set(x.users.filter((u) => Array.isArray(u.data.assignments) && u.data.assignments.some((a) => isObj(a) && inside(str(a.nodeId)))).map((u) => u.id)), mine = x.orders.filter(here), codes = new Set(mine.map((d) => d.id));
    const own = (d: Doc) => !!str(d.data.sectionId) && (sectionId ? d.data.sectionId === sectionId : d.data.siteId === siteId), stores = new Set(x.stores.filter((d) => str(d.data.siteId) === siteId || texts(d.data.path).includes(siteId) || inSite(d.id)).map((d) => d.id));
    const values = measure({ actions: x.actions.filter(own), tasks: x.tasks.filter((d) => staff.has(str(d.data.closedBy))), orders: mine, requests: x.requests.filter(here), incidents: x.incidents.filter((d) => codes.has(str(d.data.woCode))), ideas: x.ideas.filter(own), runs: x.runs.filter(own), production: x.production.filter((d) => (sectionId ? str(d.data.centreId) === sectionId : str(d.data.siteId) === siteId)),
        // Stores belong to the site, so a cost center sees the figure of its site.
        counts: x.counts.filter((d) => stores.has(str(d.data.warehouseId))), people: staff.size, active: new Set([...x.activity.map(areaOf).filter((a) => inside(a.sectionId)).flatMap((a) => a.events.filter((e) => ms(e.t) >= Date.now() - 35 * 86_400_000).map((e) => e.u)), ...x.ideas.filter((d) => own(d) && ms(d.data.at) >= Date.now() - 35 * 86_400_000).map((d) => str(d.data.by))].filter((u) => staff.has(u))).size }, today);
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
