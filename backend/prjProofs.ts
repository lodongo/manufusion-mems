import { HttpError, getDoc, isObj, nowIso, randomId, rateLimit, str, writeDoc, type Doc, type Fields } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { bypass } from './testModeCore';
import { testMark } from './testRecords';
import { allowedAt } from './scopeGuard';
import { can } from './procurementSetup';
import { nameOfUser, reason } from './prjIdeas';
import { fileFor } from './prjFiles';
import { of } from './prjWork';
import { listsFor } from './projectLists';
import { purchases } from './prjTrail';
import { confirmedIds, scopeDocs } from './prjScopes';
import { followProject, knownOf } from './prjFollow';
import { membersOf, openPlan } from './prjPlan';
import { isTest } from './testRecords';
import { standings, WAITS, type Fact, type ProofKey } from '../src/shared/planTrack';
import { scopeShort } from '../src/shared/scopeControl';
import type { Plan } from '../src/shared/projectPlan';

// ---------------------------------------------------------------------------
// What people prove once: the daily site log (quantity done, with a photo) and the documents and approvals of milestones and activities.
//   organizations/{org}/prj_proofs/{PRJ}__E{…}    waiting → confirmed or returned; confirmed ones can be opened again
//
// A second person confirms every site entry and every document. Papers of a supplier are asked for only once that supplier is there. An approval is one step by a person with that right, and money that hangs on it
// is released by somebody else. From there MEMS works out the percentages and closes activities and milestones.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const LOG = /^PRJ_\d{4}_\d{6}__E[a-z0-9]{8,40}$/;
export const LOG_ID = LOG;
export const proofPath = (orgId: string, id: string) => `organizations/${orgId}/prj_proofs/${id}`;
export interface LogRow { id: string; name: string; /** Done with this entry. */ qty: number; /** The whole work. */ total: number; unit: string; /** Percent that was recorded before the first entry. */ had: number; phase: string; /** The activity of the lists, and the days it was planned to take. */ code?: string; plan?: number }
export interface Paper { way: 'document' | 'acceptance' | 'approval'; no: string; date: string; issuer: string; amount: number; currency: string; expiry: string }
export interface Log { id: string; kind: ProofKey; status: 'waiting' | 'confirmed' | 'returned' | 'withdrawn' | 'reopened'; date: string; note: string; rows: LogRow[]; files: Array<{ id: string; name: string }>; /** Core particulars of a document. */ paper?: Paper; by: string; byName: string; at: string; decidedByName: string; decidedAt: string; why: string }
export function readLog(d: Doc): Log {
    const x = d.data, w = o(x.decided);
    return { id: d.id, kind: str(x.kind) === 'doc' ? 'doc' : str(x.kind) === 'paper' ? 'paper' : 'site', status: str(x.status) as Log['status'], date: str(x.date), note: str(x.note), rows: objs(x.rows).map((r) => ({ id: str(r.id), name: str(r.name), qty: Number(r.qty) || 0, total: Number(r.total) || 0, unit: str(r.unit), had: Number(r.had) || 0, phase: str(r.phase), ...(str(r.code) ? { code: str(r.code), plan: Number(r.plan) || 0 } : {}) })), files: objs(x.files).map((f) => ({ id: str(f.id), name: str(f.name) })), ...(isObj(x.paper) ? { paper: x.paper as unknown as Paper } : {}), by: str(x.by), byName: str(x.byName), at: str(x.at), decidedByName: str(w.byName), decidedAt: str(w.at), why: str(w.note) };
}
export const logsOf = async (orgId: string, project: string): Promise<Log[]> => (await of(orgId, 'prj_proofs', 'projectId', project)).map(readLog).sort((a, b) => b.at.localeCompare(a.at));

/** What finished site work teaches: the days with a confirmed entry against the days that were planned, by activity of the lists. No project is named. */
export function learned(logs: Array<Log & { project: string }>): Record<string, { ratio: number; n: number }> {
    const jobs = new Map<string, { code: string; plan: number; total: number; done: number; had: number; days: Set<string> }>(), by = new Map<string, number[]>(), out: Record<string, { ratio: number; n: number }> = {};
    for (const l of [...logs].sort((a, b) => a.at.localeCompare(b.at))) if (l.kind === 'site' && l.status === 'confirmed') for (const r of l.rows) if (r.code && r.plan) { const k = `${l.project}|${r.id}`, j = jobs.get(k) ?? { code: r.code, plan: r.plan, total: 0, done: 0, had: r.had, days: new Set<string>() }; j.total = r.total; j.done += r.qty; j.days.add(l.date); jobs.set(k, j); }
    // Only whole jobs that were followed from their start.
    for (const j of jobs.values()) if (!j.had && j.total > 0 && j.done >= j.total - 0.0005) by.set(j.code, [...(by.get(j.code) ?? []), j.days.size / j.plan]);
    for (const [code, l] of by) { const s = l.sort((a, b) => a - b), m = s.length >> 1; out[code] = { ratio: Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 100) / 100, n: s.length }; }
    return out;
}

export interface Sum { kind: ProofKey; total: number; unit: string; done: number; waiting: number; had: number }
/** Quantities by milestone or activity. The newest confirmed entry says how much the whole work is. */
export function sumsOf(logs: Log[]): Record<string, Sum> {
    const out: Record<string, Sum> = {};
    for (const l of [...logs].sort((a, b) => a.at.localeCompare(b.at))) for (const r of l.rows) {
        const s = (out[r.id] ??= { kind: l.kind, total: 0, unit: '', done: 0, waiting: 0, had: r.had }); s.kind = l.kind;
        if (l.status === 'confirmed') { s.done = r3(s.done + r.qty); s.total = r.total; s.unit = r.unit; } else if (l.status === 'waiting') { s.waiting = r3(s.waiting + r.qty); if (!s.total) { s.total = r.total; s.unit = r.unit; } }
    }
    return out;
}
/** Percent of each milestone or activity. A document that waits for its approval counts half; work on site counts only when it is confirmed. */
export function proofFacts(logs: Log[]): Record<string, Fact> {
    const sums = sumsOf(logs), last = new Map<string, string>(); for (const l of logs) if (l.status === 'confirmed') for (const r of l.rows) { const at = l.kind === 'site' ? l.date : l.decidedAt; if (at > (last.get(r.id) ?? '')) last.set(r.id, at); }
    return Object.fromEntries(Object.entries(sums).map(([id, s]) => {
        const pct = s.kind !== 'site' ? (s.done > 0 ? 100 : s.waiting > 0 ? Math.max(50, s.had) : s.had) : s.total > 0 ? s.had + ((100 - s.had) * s.done) / s.total : s.had;
        return [id, pct >= 99.999 ? { pct: 100, at: last.get(id) ?? '' } : { pct: Math.max(0, Math.min(99, Math.floor(pct * 10) / 10)), at: '' }];
    }));
}

type Open = Awaited<ReturnType<typeof openPlan>>;
const hereHas = async (ctx: OrgContext, p: Obj, perm: string) => can(ctx, perm) && (await allowedAt(ctx, [perm], str(p.nodeId), 'write'));
/** The people of the project enter; the project manager, the sponsor, whoever leads the phases, or a work checker confirms. Never the same person. */
async function rolesOf(ctx: OrgContext, x: Open) { const log = membersOf(x.p).includes(ctx.uid) || x.plan.activities.some((a) => a.owner?.uid === ctx.uid) || x.mine.length > 0 || x.alone || (await hereHas(ctx, x.p, 'PRJ.work.log')), check = await hereHas(ctx, x.p, 'PRJ.work.confirm'), boss = [str(o(x.p.manager).uid), str(o(x.p.sponsor).uid)].includes(ctx.uid); return { log, check, boss }; }
const mayConfirm = (ctx: OrgContext, x: Open, l: Log, r: { check: boolean; boss: boolean }) => l.by !== ctx.uid && (r.check || r.boss || (l.rows.length > 0 && l.rows.every((y) => x.mine.includes(y.phase))));
/** Where this person approves: everywhere for the project manager, the sponsor and work checkers, else in the phases they lead. */
export async function approvePhases(ctx: OrgContext, x: Pick<Open, 'p' | 'plan' | 'mine' | 'alone' | 'written'>): Promise<string[]> { if (!x.written || str(x.p.status) !== 'active') return []; const all = x.alone || [str(o(x.p.manager).uid), str(o(x.p.sponsor).uid)].includes(ctx.uid) || (await hereHas(ctx, x.p, 'PRJ.work.confirm')); return x.plan.phases.filter((f) => f.status !== 'closed' && (all || x.mine.includes(f.id))).map((f) => f.id); }
const markOfItem = (p: Plan, id: string) => p.controls.find((k) => k.id === id) ?? p.controls.find((k) => k.id === p.activities.find((a) => a.id === id)?.milestone);
async function put(ctx: OrgContext, x: Open, id: string, prior: Doc | null, patch: Obj, action: string, note: string) {
    const now = nowIso(), entry = { at: now, by: ctx.uid, byName: nameOfUser(ctx.me), action, note: note.slice(0, 600) }, d = { ...(prior?.data ?? {}), ...patch, updatedAt: now, updatedBy: ctx.uid, history: [...objs(prior?.data.history), entry].slice(-100) } as Fields;
    if (!(await writeDoc(proofPath(ctx.orgId, id), d, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed this meanwhile. Open it again.');
    await record(ctx, `org.prj.proof.${action.replace(/[^a-z]+/gi, '_')}`, `${x.doc.id} ${str(x.p.name)}`, `${id}. ${note}`.slice(0, 600));
}
const planLive = (x: Open) => { if (!x.written) throw new HttpError(409, 'Approve the plan of phases first.'); if (str(x.p.status) !== 'active') throw new HttpError(409, 'The project is not active.'); };
const say = (l: { rows: LogRow[]; kind: string }) => l.rows.map((r) => (l.kind !== 'site' ? r.name : `${r.name}: ${r.qty} of ${r.total} ${r.unit}`)).join('; ').slice(0, 500);

/** A document is filed once with its core particulars. */
function readPaper(raw: unknown, files: number, need: string[], today: string): Fields {
    const p = isObj(raw) ? raw : {}, DATE = /^\d{4}-\d{2}-\d{2}$/, t = (v: unknown, n: number) => str(v).replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, n), no = t(p.no, 60), date = str(p.date), issuer = t(p.issuer, 120), expiry = str(p.expiry), amount = str(p.amount) === '' ? 0 : Number(p.amount);
    if (!files) throw new HttpError(400, 'Attach the document.'); if (no.length < 2) throw new HttpError(400, 'Enter the number of the document.'); if (!DATE.test(date) || date > new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10)) throw new HttpError(400, 'Enter the date of the document. It cannot be in the future.'); if (issuer.length < 2) throw new HttpError(400, 'Enter who issued the document.');
    if (!Number.isFinite(amount) || amount < 0 || amount > 1e13) throw new HttpError(400, 'Enter an amount, or leave it empty.'); if (need.includes('amount') && !(amount > 0)) throw new HttpError(400, 'Enter the amount.');
    if (need.includes('expiry') && !expiry) throw new HttpError(400, 'Enter until when it is valid.'); if (expiry && (!DATE.test(expiry) || expiry < date)) throw new HttpError(400, 'The document expires after its date.'); if (need.includes('expiry') && expiry < today) throw new HttpError(400, 'This document is not valid any more.');
    return { way: 'document', no, date, issuer, amount, currency: /^[A-Z]{3}$/.test(str(p.currency)) ? str(p.currency) : '', expiry };
}
/** How long finished work of this organization really took. */
export const pastOf = async (orgId: string, test: boolean) => learned((await of(orgId, 'prj_proofs', 'status', 'confirmed')).filter((d) => isTest(d.data) === test).map((d) => ({ ...readLog(d), project: str(d.data.projectId) })));
export const prjProofRoutes = {
    'POST /api/org/prj/plan/past': [
        orgRoute('org.prj.plan.past', 'PRJ.idea', async (ctx) => {
            await rateLimit('prj-plan-past', ctx.uid, 300, 3600); const x = await openPlan(ctx, ctx.body.id);
            return { past: await pastOf(ctx.orgId, isTest(x.p)) };
        }),
    ],
    'POST /api/org/prj/proof/list': [
        orgRoute('org.prj.proof.list', 'PRJ.idea', async (ctx) => {
            const x = await openPlan(ctx, ctx.body.id), [logs, r] = await Promise.all([logsOf(ctx.orgId, x.doc.id), rolesOf(ctx, x)]), live = x.written && str(x.p.status) === 'active';
            return { today: nowIso().slice(0, 10), may: { log: live && r.log }, logs: logs.slice(0, 300).map((l) => ({ ...l, mine: l.by === ctx.uid, confirm: live && l.status === 'waiting' && (mayConfirm(ctx, x, l, r) || x.alone), back: live && ['waiting', 'returned'].includes(l.status) && l.by === ctx.uid, open: live && l.status === 'confirmed' && (r.boss || x.alone) })) };
        }),
    ],
    'POST /api/org/prj/proof/send': [
        orgRoute('org.prj.proof.send', 'PRJ.idea', async (ctx) => {
            await rateLimit('prj-proof', ctx.uid, 200, 3600);
            const x = await openPlan(ctx, ctx.body.id), b = ctx.body, kind = str(b.kind) as ProofKey, asked = objs(b.rows), files = (Array.isArray(b.files) ? b.files.map(str) : []).slice(0, 10), today = nowIso().slice(0, 10), date = kind === 'paper' ? today : str(b.date), note = str(b.note).trim().slice(0, 1000); planLive(x);
            if (!(await rolesOf(ctx, x)).log) throw new HttpError(403, 'The project team enters the work done.');
            if (kind !== 'site' && kind !== 'paper') throw new HttpError(400, 'This closes with an approval. Reload the page.'); if (b.confirm !== true) throw new HttpError(400, 'Confirm that the entry is right.');
            if (!asked.length || asked.length > 40) throw new HttpError(400, 'Choose 1 to 40 activities.'); if (new Set(asked.map((r) => str(r.id))).size !== asked.length) throw new HttpError(400, 'Each activity once.');
            // The phone of the site can be a day ahead of the server.
            const far = (n: number) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || date > far(1) || date < far(-31)) throw new HttpError(400, 'Choose a day of the last month.');
            const lists = await listsFor(ctx.orgId), [buys, logs, scopes] = await Promise.all([purchases(ctx.orgId, str(x.p.currency), (id) => id === x.doc.id, isTest(x.p)), logsOf(ctx.orgId, x.doc.id), scopeDocs(ctx.orgId, x.doc.id)]), at = standings(x.plan, lists.lists, buys, await knownOf(ctx.orgId, x.doc, x.plan, true)), sums = sumsOf(logs), sure = new Set(confirmedIds(scopes, x.plan));
            const rows = asked.map((r): LogRow => {
                const id = str(r.id), a = x.plan.activities.find((y) => y.id === id), m = markOfItem(x.plan, id), i = x.plan.items.find((y) => y.id === m?.scope), s = at[id], name = (a ?? x.plan.controls.find((y) => y.id === id))?.name ?? ''; if (!name || !m || !i) throw new HttpError(404, 'An activity is no longer in the plan. Open the plan again.');
                if (s?.key !== kind) throw new HttpError(409, `${name} is not proven this way.`); if (i.off) throw new HttpError(409, `${name}: its scope is disabled.`); if (!sure.has(i.id)) throw new HttpError(409, `${name}: the project manager and the sponsor confirm ${scopeShort(i.id)} ${i.name} first.`);
                const f = x.plan.phases.find((y) => y.id === m.phase); if (!f || f.status === 'closed') throw new HttpError(409, `${name}: its phase is closed.`);
                const had = sums[id], before = had?.had ?? Math.min(99, Math.max(0, s.pct >= 100 ? 0 : s.pct)); if (s.pct >= 100) throw new HttpError(409, `${name} is done already.`);
                if (s.wait) throw new HttpError(409, `${name}: ${WAITS[s.wait].toLowerCase()}.`); if (kind === 'paper') { if (had?.waiting) throw new HttpError(409, `${name}: a document waits for its approval already.`); return { id, name, qty: 1, total: 1, unit: '', had: before, phase: m.phase }; }
                const qty = r3(Number(r.qty)), total = r3(Number(r.total)), unit = str(r.unit).trim().slice(0, 20), taken = r3((had?.done ?? 0) + (had?.waiting ?? 0));
                if (!(qty > 0) || !(total > 0) || total > 1e9 || !unit) throw new HttpError(400, `${name}: enter the quantity done, the whole quantity and the unit.`);
                if (had?.total && (Math.abs(had.total - total) > 0.0005 || had.unit !== unit) && note.length < 10) throw new HttpError(400, `${name}: the whole quantity was ${had.total} ${had.unit}. Say in the note why it changed.`);
                if (had?.waiting && had.unit !== unit) throw new HttpError(409, `${name}: an entry in ${had.unit} still waits.`);
                if (taken + qty > total + 0.0005) throw new HttpError(409, `${name}: ${r3(Math.max(0, total - taken))} ${unit} are left.`);
                return { id, name, qty, total, unit, had: before, phase: m.phase, ...(a?.code ? { code: a.code, plan: a.days ?? 0 } : {}) };
            });
            const paper = kind === 'paper' ? readPaper(b.paper, files.length, [...new Set(rows.flatMap((r) => at[r.id]?.need ?? []))], today) : null; if (!files.length) throw new HttpError(400, 'Add at least one photo.');
            const id = `${x.doc.id}__E${Date.now().toString(36)}${randomId(5)}`, named: Array<{ id: string; name: string }> = []; for (const f of files) named.push({ id: f, name: await fileFor(ctx, f, [id, ...logs.map((l) => l.id)]) });
            if (kind === 'site' && !(await Promise.all(files.map((f) => getDoc(`organizations/${ctx.orgId}/prj_files/${f}`)))).some((f) => str(f?.data.mime).startsWith('image/'))) throw new HttpError(400, 'Add at least one photo.');
            await put(ctx, x, id, null, { projectId: x.doc.id, projectName: str(x.p.name), nodeId: str(x.p.nodeId), kind, date, note, rows, files: named, ...(paper ? { paper } : {}), status: 'waiting', decided: null, by: ctx.uid, byName: nameOfUser(ctx.me), at: nowIso(), ...testMark(ctx, false, x.p) }, kind === 'site' ? 'site log sent' : 'document sent', say({ rows, kind }));
            // The corrected entry takes the place of the one that came back.
            const old = str(b.from), was = LOG.test(old) && old.startsWith(`${x.doc.id}__`) ? await getDoc(proofPath(ctx.orgId, old)) : null; if (was && str(was.data.status) === 'returned' && str(was.data.by) === ctx.uid) await put(ctx, x, old, was, { status: 'withdrawn' }, 'entered again', id);
            await followProject(ctx.orgId, x.doc); return { ok: true, id };
        }),
    ],
    // One approval closes a milestone or an activity. No document is asked for.
    'POST /api/org/prj/proof/approve': [
        orgRoute('org.prj.proof.approve', 'PRJ.idea', async (ctx) => {
            await rateLimit('prj-proof', ctx.uid, 200, 3600);
            const x = await openPlan(ctx, ctx.body.id), ids = Array.from(new Set((Array.isArray(ctx.body.items) ? ctx.body.items : []).map(str))), note = str(ctx.body.note).trim().slice(0, 600); planLive(x);
            if (!ids.length || ids.length > 40) throw new HttpError(400, 'Choose 1 to 40.'); if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you checked it.');
            const mine = new Set(await approvePhases(ctx, x)), lists = await listsFor(ctx.orgId), [buys, logs, scopes] = await Promise.all([purchases(ctx.orgId, str(x.p.currency), (id) => id === x.doc.id, isTest(x.p)), logsOf(ctx.orgId, x.doc.id), scopeDocs(ctx.orgId, x.doc.id)]), at = standings(x.plan, lists.lists, buys, await knownOf(ctx.orgId, x.doc, x.plan, true)), sums = sumsOf(logs), sure = new Set(confirmedIds(scopes, x.plan));
            const rows = ids.map((id): LogRow => {
                const m = markOfItem(x.plan, id), i = x.plan.items.find((y) => y.id === m?.scope), name = (x.plan.activities.find((y) => y.id === id) ?? x.plan.controls.find((y) => y.id === id))?.name ?? '', f = x.plan.phases.find((y) => y.id === m?.phase), s = at[id]; if (!name || !m || !i || !f) throw new HttpError(404, 'It is no longer in the plan. Open the plan again.');
                if (s?.key !== 'doc') throw new HttpError(409, `${name} ${s?.key === 'paper' ? 'needs its document first' : 'closes from its records, not with an approval'}.`); if (s.wait) throw new HttpError(409, `${name}: ${WAITS[s.wait].toLowerCase()}.`); if (s.pct >= 100) throw new HttpError(409, `${name} is done already.`); if (f.status === 'closed') throw new HttpError(409, `${name}: its phase is closed.`); if (i.off) throw new HttpError(409, `${name}: its scope is disabled.`); if (!sure.has(i.id)) throw new HttpError(409, `${name}: the project manager and the sponsor confirm ${scopeShort(i.id)} ${i.name} first.`);
                if (!mine.has(f.id)) throw new HttpError(403, `${name}: the project manager, the sponsor, the phase lead or a work checker approves it.`);
                return { id, name, qty: 1, total: 1, unit: '', had: sums[id]?.had ?? Math.min(99, Math.max(0, s.pct)), phase: f.id };
            });
            if (x.alone && ![str(o(x.p.manager).uid), str(o(x.p.sponsor).uid)].includes(ctx.uid)) bypass(ctx, 'prj.proof.approve');
            const id = `${x.doc.id}__E${Date.now().toString(36)}${randomId(5)}`, now = nowIso(), me = { by: ctx.uid, byName: nameOfUser(ctx.me), at: now };
            await put(ctx, x, id, null, { projectId: x.doc.id, projectName: str(x.p.name), nodeId: str(x.p.nodeId), kind: 'doc', date: now.slice(0, 10), note, rows, files: [], paper: { way: 'approval', no: '', date: now.slice(0, 10), issuer: '', amount: 0, currency: '', expiry: '' }, status: 'confirmed', decided: { ...me, note }, ...me, ...testMark(ctx, false, x.p) }, 'approved', say({ rows, kind: 'doc' }));
            // Entries from before that waited for exactly this are settled by it.
            const done = new Set([...ids, ...Object.entries(at).filter(([, s]) => s.pct >= 100).map(([k]) => k)]); for (const l of logs) if (l.kind === 'doc' && ['waiting', 'returned'].includes(l.status) && l.rows.every((r) => done.has(r.id))) { const old = await getDoc(proofPath(ctx.orgId, l.id)); if (old && ['waiting', 'returned'].includes(str(old.data.status))) await put(ctx, x, l.id, old, { status: 'withdrawn' }, 'settled by an approval', id); }
            await followProject(ctx.orgId, x.doc); return { ok: true, id };
        }),
    ],
    'POST /api/org/prj/proof/decide': [
        orgRoute('org.prj.proof.decide', 'PRJ.idea', async (ctx) => {
            await rateLimit('prj-proof', ctx.uid, 200, 3600);
            const b = ctx.body, id = str(b.log), act = str(b.action), prior = LOG.test(id) ? await getDoc(proofPath(ctx.orgId, id)) : null; if (!prior || id.split('__')[0] !== str(b.id)) throw new HttpError(404, 'This entry was not found.');
            const x = await openPlan(ctx, b.id), l = readLog(prior), r = await rolesOf(ctx, x), decided = (note: string) => ({ by: ctx.uid, byName: nameOfUser(ctx.me), at: nowIso(), note }); planLive(x);
            const phases = l.rows.map((y) => x.plan.phases.find((f) => f.id === (markOfItem(x.plan, y.id)?.phase ?? y.phase))); if (act !== 'take_back' && phases.some((f) => f?.status === 'closed')) throw new HttpError(409, 'Its phase is closed.');
            if (act === 'take_back') { if (!['waiting', 'returned'].includes(l.status) || l.by !== ctx.uid) throw new HttpError(403, 'The person who entered it takes it back before it is confirmed.'); await put(ctx, x, id, prior, { status: 'withdrawn' }, 'taken back', say(l)); }
            else if (act === 'confirm' || act === 'return') {
                if (l.status !== 'waiting') throw new HttpError(409, 'This was decided already.');
                if (!mayConfirm(ctx, x, l, r)) { if (!x.alone) throw new HttpError(403, l.by === ctx.uid ? 'You entered it, so someone else confirms it.' : 'The project manager, the phase lead or a work checker confirms it.'); bypass(ctx, 'prj.proof.confirm'); }
                if (act === 'return') { const why = reason(b, 'Say what must change'); await put(ctx, x, id, prior, { status: 'returned', decided: decided(why) }, 'returned', why); }
                else {
                    if (b.confirm !== true) throw new HttpError(400, 'Confirm that you checked it.');
                    const sums = sumsOf(await logsOf(ctx.orgId, x.doc.id)); if (l.kind === 'site') for (const y of l.rows) if ((sums[y.id]?.done ?? 0) + y.qty > y.total + 0.0005) throw new HttpError(409, `${y.name}: more than the whole quantity would be done. Return it.`);
                    await put(ctx, x, id, prior, { status: 'confirmed', decided: decided(str(b.note).trim().slice(0, 600)) }, 'confirmed', say(l));
                }
            } else if (act === 'open') {
                if (l.status !== 'confirmed') throw new HttpError(409, 'It is not confirmed.'); if (!r.boss && !x.alone) throw new HttpError(403, 'The project manager or the sponsor opens it again.'); if (!r.boss) bypass(ctx, 'prj.proof.open');
                const paid = l.rows.map((y) => markOfItem(x.plan, y.id)).find((k) => k?.done && !k.done.hold && (x.plan.costs.find((c) => c.mark === k.id)?.total ?? 0) > 0); if (paid) throw new HttpError(409, `The money of ${paid.name} is released already.`);
                const why = reason(b, 'Give the reason'); await put(ctx, x, id, prior, { status: 'reopened', decided: decided(why) }, 'opened again', why);
            } else throw new HttpError(400, 'Unknown action.');
            const fresh = await getDoc(x.path); if (fresh) await followProject(ctx.orgId, fresh); return { ok: true };
        }),
    ],
};
