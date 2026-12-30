import { getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc, type Fields } from './core';
import { audit } from './audit';
import { isTest } from './testRecords';
import { listsFor } from './projectLists';
import { purchases } from './prjTrail';
import { fundingOf } from './prjBudget';
import { confirmedIds, scopeDocs } from './prjScopes';
import { of } from './prjWork';
import { entriesOf } from './prj';
import { logsOf, proofFacts } from './prjProofs';
import { readPlan, type Plan } from '../src/shared/projectPlan';
import { BY, followed, standings, type Fact, type Known, type Standing } from '../src/shared/planTrack';
import { daysOf } from '../src/shared/laborModel';

// ---------------------------------------------------------------------------
// The plan in force follows the records by itself: requirements, quotations, orders, receipts, inspections, invoices, payments,
// asset records, scope confirmations, budgets and the days on site. No route writes these figures and no role may: this file is
// the only place. It runs when a project is opened, before an invoice reads its milestones, and every ten minutes.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const yes = (at = ''): Fact => ({ pct: 100, at }), no: Fact = { pct: 0, at: '' };
type Buys = Awaited<ReturnType<typeof purchases>>;

/** What the registers of the project say. Without any open point on record there is no answer here, and the signed list counts. */
type Entry = { type: string; status: string; createdAt?: string; updatedAt?: string; data: Obj };
export function registerFacts(all: Entry[], allowed: number): Known['project'] {
    const l = (type: string, pick: (e: Entry) => boolean = () => true) => all.filter((e) => e.type === type && !['cancelled', 'rejected', 'void'].includes(e.status) && pick(e)), any = (x: Entry[]) => (x.length ? yes(x.map((e) => str(e.data.date) || str(e.data.periodEnd) || str(e.createdAt)).sort()[0] ?? '') : no), punch = l('punch'), shut = punch.filter((e) => e.status === 'closed').length, heard = l('training', (e) => str(e.data.kind) === 'induction'), n = heard.reduce((s, e) => s + (Number(e.data.attendees) || 0), 0);
    return { risk: any(l('raid')), report: any(l('report')), lessons: any(l('lesson', (e) => e.status === 'endorsed')), drill: any(l('training', (e) => str(e.data.kind) === 'drill')), induction: !heard.length ? no : n >= allowed ? any(heard) : { pct: Math.min(99, Math.floor((n / allowed) * 100)), at: '' }, ...(punch.length ? { punch: shut === punch.length ? yes(punch.map((e) => str(e.updatedAt)).sort().pop() ?? '') : { pct: Math.min(99, Math.floor((shut / punch.length) * 100)), at: '' } } : {}) };
}
/** What is known of a project without a purchase. A scope without labor has no labor source, and people record it. */
export async function knownOf(orgId: string, doc: Doc, plan: Plan, written: boolean): Promise<Known> {
    const [logs, entries, scopes, funding, contracts, people, days] = await Promise.all([logsOf(orgId, doc.id), entriesOf(orgId, doc.id), scopeDocs(orgId, doc.id), fundingOf(orgId, doc), of(orgId, 'prj_work_contracts', 'projectId', doc.id), of(orgId, 'prj_work_people', 'projectId', doc.id), of(orgId, 'prj_work_days', 'projectId', doc.id)]);
    const sure = new Set(confirmedIds(scopes, plan)), today = nowIso().slice(0, 10), out: Known = { project: { plan_ok: written ? yes(str(o(doc.data.plan).approvedAt)) : no, case_ok: doc.data.planNeeded === true || str(o(doc.data.source).kind) === 'idea' ? yes(str(doc.data.createdAt)) : no, budget: funding.funded ? yes() : no, ...registerFacts(entries as unknown as Entry[], people.filter((p) => str(p.data.status) === 'allowed').length) }, scopes: {}, proof: proofFacts(logs) };
    for (const i of plan.items) {
        const labor = (i.scope?.lines ?? []).flatMap((l) => (l.labor ? [l.labor] : [])), mine = contracts.filter((c) => str(c.data.scope) === i.id), row: Known['scopes'][string] = { scope_ok: sure.has(i.id) ? yes(str(scopes.get(i.id)?.data.updatedAt)) : no };
        if (labor.length || mine.length) {
            const ids = new Set(mine.map((c) => c.id)), seats = labor.reduce((s, m) => s + m.crews.reduce((t, c) => t + c.people, 0), 0), team = people.filter((p) => ids.has(str(p.data.contractId))), allowed = team.filter((p) => str(p.data.status) === 'allowed').length, sheets = days.filter((d) => ids.has(str(d.data.contractId)) && objs(d.data.rows).length), sure2 = sheets.filter((d) => str(d.data.status) === 'confirmed'), planned = new Set(labor.flatMap((m) => m.crews.flatMap((c) => daysOf(m, c)))).size, dates = new Set(sure2.map((d) => str(d.data.date))), first = sheets.map((d) => str(d.data.date)).sort()[0] ?? '', last = sure2.map((d) => str(d.data.date)).sort().pop() ?? '';
            const ended = mine.length > 0 && mine.every((c) => str(c.data.status) === 'ended' || (str(c.data.to) && str(c.data.to) < today)), closed = ended && sheets.length > 0 && sure2.length === sheets.length;
            const pct = (n: number, all: number) => (all > 0 ? Math.min(100, Math.floor((n / all) * 100)) : 0);
            row.team = seats > 0 && allowed >= seats ? yes() : { pct: Math.min(99, pct(allowed, seats || team.length)), at: '' }; row.onsite = first ? yes(first) : no; row.hours = closed || (planned > 0 && dates.size >= planned) ? yes(last) : { pct: Math.min(99, pct(dates.size, planned)), at: '' }; row.sheets = closed ? yes(last) : { pct: Math.min(99, pct(sure2.length, Math.max(sheets.length, planned))), at: '' };
        }
        out.scopes[i.id] = row;
    }
    return out;
}
/** Writes what changed in the records into the plan in force. A project that is not active, and a plan that is not approved, stay. */
export async function followProject(orgId: string, doc: Doc, ready?: { buys: Buys; lists?: Awaited<ReturnType<typeof listsFor>> }): Promise<{ doc: Doc; at: Record<string, Standing>; changed: number }> {
    if (!isObj(doc.data.plan) || str(doc.data.status) !== 'active') return { doc, at: {}, changed: 0 };
    const plan = readPlan(doc.data.plan), [lists, buys, known] = await Promise.all([ready?.lists ?? listsFor(orgId), ready?.buys ?? purchases(orgId, str(doc.data.currency), (id) => id === doc.id, isTest(doc.data)), knownOf(orgId, doc, plan, true)]), at = standings(plan, lists.lists, buys, known), now = nowIso(), next = followed(plan, at, now);
    if (!next.changes.length) return { doc, at, changed: 0 };
    const { followPlan } = await import('./prjPlan'), path = `organizations/${orgId}/prj_projects/${doc.id}`, version = (Number(doc.data.version) || 0) + 1, note = next.changes.join('. ').slice(0, 400), entry = { at: now, by: BY, byName: 'MEMS', action: 'followed the records', note, version, override: false };
    const data = { ...doc.data, ...(await followPlan(doc.data, next.plan)), version, updatedAt: now, history: [...objs(doc.data.history), entry].slice(-400) } as Fields;
    // Someone else wrote meanwhile: the next look brings it in.
    if (!(await writeDoc(path, data, { updateTime: doc.updateTime }))) return { doc: (await getDoc(path)) ?? doc, at, changed: 0 };
    const { history: _h, ...snapshot } = data; void _h; await writeDoc(`${path}/versions/${String(version).padStart(6, '0')}`, { ...entry, phase: str(data.phase), status: str(data.status), snapshot } as Fields, { exists: false });
    await audit([{ category: 'projects', action: 'org.prj.plan.followed_the_records', actor: { uid: BY, email: 'mems@mems.local', role: 'system', orgId }, target: { type: 'project', id: doc.id, label: str(doc.data.name) }, details: next.changes.join('. ').slice(0, 1000) }]);
    return { doc: (await getDoc(path)) ?? doc, at, changed: next.changes.length };
}
const STATE = 'system/project_follow_state';
export const followDue = async (at: string | Date): Promise<boolean> => { const s = (await getDoc(STATE))?.data ?? {}; return !!str(s.cursor) || Date.parse(String(at instanceof Date ? at.toISOString() : at)) - (Date.parse(str(s.startedAt)) || 0) >= 10 * 60_000; };
/** Every active project, so that dashboards and reminders are right also when nobody opened the project. */
export async function sweepFollow(deadline: number): Promise<{ looked: number; changed: number; failed: number; cursor: string }> {
    const prior = (await getDoc(STATE))?.data ?? {}, r = { looked: 0, changed: 0, failed: 0, cursor: '' }, started = str(prior.cursor) ? str(prior.startedAt) : nowIso();
    for (const org of (await listDocs('organizations')).sort((a, b) => a.id.localeCompare(b.id))) {
        if (r.cursor) break; if (str(org.data.status) !== 'active' || o(org.data.modules).PRJ !== true || (str(prior.cursor) && org.id < str(prior.cursor))) continue; if (Date.now() > deadline) { r.cursor = org.id; break; }
        const list = (await listDocs(`organizations/${org.id}/prj_projects`)).filter((d) => str(d.data.status) === 'active' && isObj(d.data.plan)); if (!list.length) continue;
        const cur = str(org.data.currencyCode), [real, tests, lists] = await Promise.all([purchases(org.id, cur, () => true), list.some((d) => isTest(d.data)) ? purchases(org.id, cur, () => true, true) : Promise.resolve([] as Buys), listsFor(org.id)]);
        for (const d of list) { if (Date.now() > deadline) { r.cursor = org.id; break; } try { r.looked++; r.changed += (await followProject(org.id, d, { buys: (isTest(d.data) ? tests : real).filter((b) => b.project === d.id), lists })).changed ? 1 : 0; } catch (e) { r.failed++; console.warn('Plan did not follow its records', org.id, d.id, e instanceof Error ? e.message : e); } }
    }
    await writeDoc(STATE, { startedAt: started, cursor: r.cursor, finishedAt: nowIso(), looked: r.looked, changed: r.changed, failed: r.failed } as Fields);
    return r;
}
