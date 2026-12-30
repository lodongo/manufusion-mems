import { randomBytes, randomInt } from 'node:crypto';
import { HttpError, getDoc, isObj, nowIso, rateLimit, str, writeDoc, type Doc, type Fields, type RequestMeta } from './core';
import { orgRoute, publicRoute, type OrgContext } from './guards';
import { audit } from './audit';
import { nameOfUser, reason } from './prjIdeas';
import { entriesOf, entryActions, newAction, projectBudget, rights } from './prj';
import { planNow, type PlanNow } from './prjLaborPlan';
import { scopeDocs, statusOf } from './prjScopes';
import { closureOf, progressOf, type LogRow, type PersonAction, type PersonActivity } from '../src/shared/laborPeople';
import { linkOf, newToken, publicBase, same, sha } from './supplierAccess';
import { all, at, barred, buyer, contractAt, endLink, line, manAt, linesNow, manOf, may, of, open, placeOf, put, setupOf, today, unitOf, versionsOf, type Man, type Open } from './prjWork';
import { paidRows } from './prjLaborReport';
import { addDays, clockAt, comes, dayInfo, onePerson, payDays, plannedDays, r2, seatsOf, versionOn, type LaborModel, type Place, type Version } from '../src/shared/laborModel';
import type { Plan } from '../src/shared/projectPlan';
import { scopeLabor } from '../src/shared/projectScopes';

// ---------------------------------------------------------------------------
// The teams of contractors, one page for each person, and the badge that a guard scans.
//
//   prj_work_people/{contract__W}.pass   the badge in force: its token, number, why it was made, and who scanned it
//   prj_labor/{PRJ}.gate                 the code that opens scanned badges of a project (hash only), until a day
//   prj_labor/{PRJ}.laborPct             the part of the budget that may go to labor
//   work_links/{hash}                    kind 'badge': the QR on a badge; kind 'gate': a guard who gave the code, for 12 hours
//
// The QR alone shows nothing. The status is read at the moment of the scan, so a printed badge can never be out of date.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const n = (v: unknown) => Number(v) || 0, LINKS = 'work_links', fmt = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });

// ----- How much of the budget may go to labor -----

const laborOf = (p: Plan) => r2(p.items.filter((i) => !i.off && i.scope).reduce((s, i) => s + scopeLabor(i.scope!), 0));
export interface LaborLimit { pct: number; budget: number; allowed: number; labor: number }
export async function limitOf(orgId: string, project: Doc): Promise<LaborLimit> {
    const set = await getDoc(at(orgId, 'prj_labor', project.id)), pct = n(set?.data.laborPct), budget = r2((await projectBudget(orgId, project)).working); return { pct, budget, allowed: r2((budget * pct) / 100), labor: await planNow(orgId, project).then((x) => (x.plan ? laborOf(x.plan) : 0)) };
}
/** Labor over its part of the budget is refused. What was over it before may stay or become less, never more. */
export async function checkLaborLimit(ctx: OrgContext, project: Doc, next: Plan, before: Plan[]): Promise<void> {
    if (!next.items.some((i) => i.scope?.lines.some((l) => l.kind === 'labor'))) return; const set = await getDoc(at(ctx.orgId, 'prj_labor', project.id)); if (!(n(set?.data.laborPct) > 0)) return;
    const { pct, allowed, budget } = await limitOf(ctx.orgId, project); if (!(budget > 0)) return; const last = before[before.length - 1], now = r2(laborOf(next) + laborOf({ ...last, items: last?.items.filter((i) => !next.items.some((y) => y.id === i.id)) ?? [] }));
    if (now > allowed + 0.01 && now > Math.max(0, ...before.map(laborOf)) + 0.01) throw new HttpError(400, `Labor would be ${fmt(now)} with its taxes. At most ${pct}% of the budget may go to labor: ${fmt(allowed)}. That is ${fmt(r2(now - allowed))} too much.`);
}
export const gateView = (d: Obj | undefined) => { const g = o(d?.gate); return str(g.hash) ? { until: str(g.until), byName: str(g.byName), at: str(g.at) } : null; };

// ----- One person today -----

export type TodayState = 'in' | 'out' | 'closed' | 'expected' | 'none' | 'travel' | 'absent' | 'sick' | 'leave';
const dayAt = (p: Place | null) => (p ? clockAt(p.tz, Date.now()).date : today());
const expected = (m: LaborModel | undefined, man: Man, d: string) => !!m && d >= man.from && (!man.to || d <= man.to) && (() => { const i = dayInfo(m, d), own = m.crews.filter((c) => (man.seat ? c.id === man.seat.split('-')[0] : c.trade === man.trade && c.shift === man.shift)); return own.some((c) => comes(m, c, i)); })();
function stateOf(day: Obj | undefined, man: Man, m: LaborModel | undefined, date: string): { state: TodayState; start: string; end: string } {
    const r = objs(day?.rows).find((x) => str(x.worker) === man.id), start = str(r?.start), end = str(r?.end); if (r && str(r.presence) !== 'present') return { state: str(r.presence) as TodayState, start: '', end: '' };
    return { state: r ? (!end ? 'in' : str(day?.status) === 'confirmed' ? 'closed' : 'out') : expected(m, man, date) ? 'expected' : 'none', start, end };
}
const standing = (man: Man, papers: Array<{ id: string; name: string }>, c: Obj, date: string) => { const why = man.status === 'asked' ? 'Waits for approval.' : barred(man, papers, c, date < man.from ? man.from : date); return { ok: !why, why }; };
const passNo = (c: Doc, man: Man) => `${str(c.data.code)}-${man.id}`;
const titleOf = (man: Man, m: LaborModel | undefined) => man.title || m?.trades.find((t) => t.id === man.trade)?.name || '';
const sees = (x: Open) => { if (!x.rt.site && !x.rt.money) throw new HttpError(403, 'The project team and the people of the site see this.'); };

export const prjWorkTeamRoutes = {
    // Everyone that contractors bring, with their standing and today, and the planned places that have no name yet.
    'POST /api/org/prj/work/teams': [
        orgRoute('org.prj.work.teams', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id); sees(x); const id = x.doc.id, [[cons, days, people], set, now, entries] = await Promise.all([all(ctx.orgId, id), getDoc(at(ctx.orgId, 'prj_labor', id)), planNow(ctx.orgId, x.doc), entriesOf(ctx.orgId, id)]), setup = setupOf(set?.data, x.p), lines = linesNow(id, now), acts = activitiesOf(now);
            const teams = await Promise.all(cons.map(async (c) => {
                const m = versionOn(await versionsOf(ctx.orgId, c.id), today())?.model, date = dayAt(placeOf(c.data, setup)), day = days.find((d) => d.id === `${c.id}__${date}`)?.data, men = people.filter((p) => str(p.data.contractId) === c.id).map((p) => ({ p, man: manOf(p) })), taken = new Set(men.filter(({ man }) => ['asked', 'allowed', 'restricted'].includes(man.status)).map(({ man }) => man.seat));
                return { contract: c.id, company: str(c.data.name), scope: str(c.data.scope), line: str(c.data.line), lineName: str(c.data.lineName), active: str(c.data.status) === 'active',
                    people: men.map(({ p, man }) => ({ id: man.id, name: man.name, title: titleOf(man, m), company: man.firm || str(c.data.name), thumb: man.thumb, stay: man.stay, plate: man.plate, status: man.status, pass: !!str(o(p.data.pass).token), actions: closureOf(actionsOf(entries, p.id).map(plain), date), progress: progressOf(acts.filter((a) => man.activities.includes(a.id)), date), ...standing(man, setup.papers, c.data, date), ...stateOf(day, man, m, date) })).sort((a, b) => a.name.localeCompare(b.name)),
                    seats: m && str(c.data.status) === 'active' ? seatsOf(m).filter((s) => !taken.has(s.id)).slice(0, 500) : [], trades: m?.trades.map(({ id: k, name }) => ({ id: k, name })) ?? [], shifts: m?.shifts.map(({ id: k, name }) => ({ id: k, name })) ?? [] };
            }));
            // A labor line without a contractor shows the people it plans.
            const planned = lines.filter((l) => !cons.some((c) => str(c.data.scope) === l.scope && str(c.data.line) === l.line)).map((l) => ({ contract: '', company: '', scope: l.scope, line: l.line, lineName: l.name, draft: l.state === 'draft', active: false, people: [], seats: seatsOf(l.model).slice(0, 500), trades: [], shifts: [] }));
            return { teams: [...teams, ...planned], rights: x.rt, papers: setup.papers, today: today(), gate: x.rt.confirm ? gateView(set?.data) : null, test: x.p.testRecord === true };
        }),
    ],
    'POST /api/org/prj/work/person': [
        orgRoute('org.prj.work.person', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id); sees(x); const c = await contractAt(ctx, x, ctx.body.contract), doc = await manAt(ctx, c, ctx.body.worker), man = manOf(doc), [versions, days, extra, set, face, now, entries, rt] = await Promise.all([versionsOf(ctx.orgId, c.id), of(ctx.orgId, 'prj_work_days', 'contractId', c.id), of(ctx.orgId, 'prj_work_overtime', 'contractId', c.id), getDoc(at(ctx.orgId, 'prj_labor', x.doc.id)), str(doc.data.photo) ? getDoc(at(ctx.orgId, 'prj_work_files', str(doc.data.photo))) : null, planNow(ctx.orgId, x.doc), entriesOf(ctx.orgId, x.doc.id), rights(ctx, x.p)]);
            const setup = setupOf(set?.data, x.p), date = dayAt(placeOf(c.data, setup)), m = versionOn(versions, date)?.model, day = days.find((d) => str(d.data.date) === date)?.data, mine = days.map((d): Doc => ({ ...d, data: { ...d.data, rows: objs(d.data.rows).filter((r) => str(r.worker) === man.id) } as Fields })).filter((d) => objs(d.data.rows).length), unit = await unitOf(ctx.orgId, c, mine, [doc], extra, versions), paid = paidRows(unit), one = m ? onePerson(m, man, str(c.data.to)) : null;
            const cal = calendarOf(versions, man, str(c.data.to), mine, date), money = x.rt.money && one ? moneyOf(paid, versions, man, str(c.data.to), date) : null, pass = o(doc.data.pass), acts = activitiesOf(now), own = actionsOf(entries, doc.id);
            const team = new Map([x.p.manager, x.p.sponsor, ...objs(x.p.team), { uid: ctx.uid, name: nameOfUser(ctx.me) }].map(o).filter((u) => str(u.uid)).map((u) => [str(u.uid), str(u.name)]));
            return {
                log: logOf(c, [doc], days), activities: acts.filter((a) => man.activities.includes(a.id)), choices: acts.map((a) => ({ id: a.id, name: a.name, scope: a.scope, mine: a.scopeId === str(c.data.scope) })), owners: [...team].map(([k, name]) => ({ id: k, name })),
                actions: own.map((e) => ({ ...plain(e), owner: team.get(str(e.data.owner)) || str(e.data.ownerName) || 'Someone of the organization', evidence: str(e.data.evidence), description: str(e.data.description), can: entryActions(ctx, x.p, e, rt).actions.filter((a) => a.key).map((a) => ({ key: a.key, label: a.label, override: a.override })) })).sort((a, b) => a.due.localeCompare(b.due)),
                man: { ...man, title: titleOf(man, m), ownTitle: man.title }, contract: c.id, company: str(c.data.name), buyer: buyer(ctx.org), project: str(x.p.name), lineName: str(c.data.lineName), number: passNo(c, man), trade: m?.trades.find((t) => t.id === man.trade)?.name ?? '', shift: m?.shifts.find((s) => s.id === man.shift)?.name ?? '', seat: m ? seatsOf(m).find((s) => s.id === man.seat)?.name ?? '' : '', picture: str(face?.data.data), papers: setup.papers, today: date, rights: x.rt, currency: str(c.data.currency), ...standing(man, setup.papers, c.data, date), ...stateOf(day, man, m, date), calendar: cal, money, model: money ? one : null,
                pass: str(pass.token) ? { url: `${publicBase()}#/badge/${str(pass.token)}`, token: str(pass.token), no: n(pass.no), at: str(pass.at), byName: str(pass.byName), reason: str(pass.reason), scans: objs(pass.scans).slice(-20).reverse().map((s) => ({ at: str(s.at), name: str(s.name), ok: s.ok === true })) } : null, history: objs(doc.data.history).slice(-30).reverse().map((h) => ({ at: str(h.at), byName: str(h.byName), action: str(h.action), note: str(h.note) })),
            };
        }),
    ],
    // A planned place before anybody has it: its days, its money, the work it falls on, and what is needed until it has a name.
    'POST /api/org/prj/work/seat': [
        orgRoute('org.prj.work.seat', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id); sees(x); const c = str(ctx.body.contract) ? await contractAt(ctx, x, ctx.body.contract) : null, now = await planNow(ctx.orgId, x.doc), l = linesNow(x.doc.id, now).find((y) => (c ? y.scope === str(c.data.scope) && y.line === str(c.data.line) : y.scope === str(ctx.body.scope) && y.line === str(ctx.body.line))), versions: Version[] = c ? await versionsOf(ctx.orgId, c.id) : l ? [{ rev: 1, from: l.model.start, model: l.model }] : [], date = today(), m = versionOn(versions, date)?.model, seat = m ? seatsOf(m).find((s) => s.id === str(ctx.body.seat)) : undefined; if (!m || !seat) throw new HttpError(404, 'This place is not planned any more. Reload the page.');
            const [set, scopes] = await Promise.all([getDoc(at(ctx.orgId, 'prj_labor', x.doc.id)), scopeDocs(ctx.orgId, x.doc.id)]), to = c ? str(c.data.to) : '', scope = c ? str(c.data.scope) : str(ctx.body.scope), man = manOf({ id: '', updateTime: '', data: { workerId: '', trade: seat.trade, shift: seat.shift, stay: seat.stay, seat: seat.id, from: seat.start, to: seat.end } as Fields }), one = onePerson(m, man, to), shift = m.shifts.find((s) => s.id === seat.shift), live = !!l && l.state !== 'draft', sure = !!l && (!!c || statusOf(scopes, l.item, live ? l.item : undefined, now.approved?.rev) === 'confirmed');
            return {
                seat, man: { ...man, name: seat.name, title: seat.tradeName }, contract: c?.id ?? '', company: c ? str(c.data.name) : '', project: str(x.p.name), lineName: c ? str(c.data.lineName) : l?.name ?? '', scope, scopeName: l?.scopeName ?? '', trade: seat.tradeName, shift: shift ? `${shift.name}, ${shift.start} to ${shift.end}` : '', papers: setupOf(set?.data, x.p).papers, today: date, rights: x.rt, currency: str(c?.data.currency) || str(x.p.currency), state: 'none',
                calendar: calendarOf(versions, man, to, [], '0000-00-00'), money: x.rt.money ? moneyOf([], versions, man, to, date) : null, model: x.rt.money ? one : null,
                activities: activitiesOf(now).filter((a) => a.scopeId === scope && (!a.end || a.end >= seat.start) && (!a.start || !seat.end || a.start <= seat.end)).slice(0, 300),
                steps: [{ key: 'scope', text: 'The project manager and the sponsor confirm the scope', done: sure }, { key: 'plan', text: 'The phase plan with this labor is approved', done: live }, { key: 'contract', text: 'The contractor starts on this labor line', done: !!c && str(c.data.status) === 'active' }, { key: 'name', text: 'The place gets a name', done: false }],
            };
        }),
    ],
    // Every entry, exit, correction, stop and badge scan of a period, for one labor line or the whole project.
    'POST /api/org/prj/work/log': [
        orgRoute('org.prj.work.log', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id); sees(x); const from = str(ctx.body.from), to = str(ctx.body.to), day = /^\d{4}-\d{2}-\d{2}$/; if (!day.test(from) || !day.test(to) || from > to || addDays(from, 366) < to) throw new HttpError(400, 'Choose a period of one year at most.');
            const [cons, days, people] = await all(ctx.orgId, x.doc.id), rows = cons.filter((c) => !str(ctx.body.scope) || (str(c.data.scope) === str(ctx.body.scope) && str(c.data.line) === str(ctx.body.line))).flatMap((c) => logOf(c, people.filter((p) => str(p.data.contractId) === c.id), days.filter((d) => str(d.data.contractId) === c.id))).filter((r) => r.date >= from && r.date <= to).sort((a, b) => b.at.localeCompare(a.at)); return { rows: rows.slice(0, 5000), more: rows.length > 5000 };
        }),
    ],
    // The activities of the plan that a person works on.
    'POST /api/org/prj/work/tag': [
        orgRoute('org.prj.work.tag', 'PRJ.view', async (ctx) => {
            await rateLimit('prj-work', ctx.uid, 900, 3600); const x = await open(ctx, ctx.body.id); may(x, x.rt.site || x.rt.edit, 'The project team or the site supervisor does this.'); const c = await contractAt(ctx, x, ctx.body.contract), doc = await manAt(ctx, c, ctx.body.worker), known = activitiesOf(await planNow(ctx.orgId, x.doc)), had = manOf(doc).activities, ids = [...new Set(Array.isArray(ctx.body.activities) ? ctx.body.activities.map(str) : [])];
            if (ids.length > 60) throw new HttpError(400, 'Choose 60 activities at most.'); if (ids.some((i) => !known.some((a) => a.id === i))) throw new HttpError(400, 'An activity is not in the plan any more. Reload the page.'); if (JSON.stringify([...ids].sort()) === JSON.stringify([...had].sort())) throw new HttpError(400, 'Nothing has changed.');
            const names = (l: string[]) => l.map((i) => known.find((a) => a.id === i)?.name ?? i).join(', ') || 'none'; await put(ctx, 'prj_work_people', doc.id, doc, { ...doc.data, activities: ids }, 'activities tagged', x.doc.id, `${str(doc.data.name)}: ${names(had)} to ${names(ids)}`); return { ok: true };
        }),
    ],
    // An action for a person of a contractor. It lives in the action register of the project and is closed there or here.
    'POST /api/org/prj/work/action': [
        orgRoute('org.prj.work.action', 'PRJ.view', async (ctx) => {
            await rateLimit('prj-work', ctx.uid, 900, 3600); const x = await open(ctx, ctx.body.id); may(x, x.rt.site || x.rt.edit, 'The project team or the site supervisor does this.'); const c = await contractAt(ctx, x, ctx.body.contract), doc = await manAt(ctx, c, ctx.body.worker); if (!['allowed', 'restricted'].includes(str(doc.data.status))) throw new HttpError(409, 'Only people who work here get actions.');
            const code = await newAction(ctx, x.doc, ctx.body.action, { worker: doc.id, workerName: str(doc.data.name), company: str(doc.data.firm) || str(c.data.name) }); return { ok: true, code };
        }),
    ],
    // The badge: one QR that stays the same until someone replaces it, with the reason.
    'POST /api/org/prj/work/badge': [
        orgRoute('org.prj.work.badge', 'PRJ.view', async (ctx) => {
            await rateLimit('prj-work', ctx.uid, 900, 3600); const x = await open(ctx, ctx.body.id); may(x, x.rt.confirm, 'The project manager, or whoever allows people on site, makes badges.'); const c = await contractAt(ctx, x, ctx.body.contract), doc = await manAt(ctx, c, ctx.body.worker), man = manOf(doc), had = o(doc.data.pass), renew = !!str(had.token), kind = str(ctx.body.kind);
            if (man.status !== 'allowed') throw new HttpError(409, 'Allow this person on site first.'); if (!man.thumb) throw new HttpError(409, `Add a photo of ${man.name} first.`); if (renew && !WHY.includes(kind)) throw new HttpError(400, 'Choose why the badge is replaced.'); const why = renew ? `${kind}: ${reason(ctx.body, 'Say what happened')}` : 'First badge';
            const { token, id } = newToken(); if (!(await writeDoc(`${LINKS}/${id}`, { kind: 'badge', orgId: ctx.orgId, projectId: x.doc.id, contractId: c.id, workerId: man.id, status: 'active', createdBy: ctx.uid, createdAt: nowIso() } as Fields, { exists: false }))) throw new HttpError(409, 'Try again in a moment.');
            try { await put(ctx, 'prj_work_people', doc.id, doc, { ...doc.data, pass: { token, linkId: id, no: n(had.no) + 1, at: nowIso(), byName: nameOfUser(ctx.me), reason: why, scans: [] } }, renew ? 'badge replaced' : 'badge made', x.doc.id, `${man.name}, ${passNo(c, man)}, badge ${n(had.no) + 1}. ${why}`); } catch (e) { await endLink(id); throw e; }
            await endLink(str(had.linkId)); return { ok: true };
        }),
    ],
    // The code that guards enter after scanning. A new one ends the one before, and every page that is open with it.
    'POST /api/org/prj/work/gate': [
        orgRoute('org.prj.work.gate', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id); may(x, x.rt.confirm, 'The project manager, or whoever allows people on site, makes the gate code.'); const set = await getDoc(at(ctx.orgId, 'prj_labor', x.doc.id)), base = { ...set?.data, projectId: x.doc.id, projectName: str(x.p.name), nodeId: str(x.p.nodeId), ...(x.p.testRecord === true ? { testRecord: true, testTo: str(x.p.testTo) } : {}) };
            if (ctx.body.action === 'end') { if (!gateView(set?.data)) throw new HttpError(409, 'There is no gate code.'); await put(ctx, 'prj_labor', x.doc.id, set, { ...base, gate: null }, 'gate code ended', x.doc.id, str(x.p.name)); return { ok: true }; }
            const until = str(ctx.body.until); if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || until < today() || until > addDays(today(), 92)) throw new HttpError(400, 'Choose until when it works: 3 months at most.');
            const code = String(randomInt(0, 100_000_000)).padStart(8, '0'), salt = randomBytes(16).toString('base64url'); await put(ctx, 'prj_labor', x.doc.id, set, { ...base, gate: { hash: sha(`${x.doc.id}|${salt}|${code}`), salt, until, byName: nameOfUser(ctx.me), at: nowIso() } }, 'gate code made', x.doc.id, `Works until ${until}`); return { ok: true, code, until };
        }),
    ],
    // ----- The scan, outside the sign-in of MEMS -----
    'POST /api/supplier/work/badge/open': [publicRoute(async (body, meta) => { const x = await badge(body, meta), g = await guard(x, body.session); if (!g) return { locked: true, buyer: buyer(x.org) }; return view(x, g, meta); })],
    'POST /api/supplier/work/badge/code': [publicRoute(async (body, meta) => {
        const x = await badge(body, meta), name = line(body.name, 80), g = o(x.set?.data.gate); if (name.length < 3) throw new HttpError(400, 'Enter your name.'); await rateLimit('badge-code', x.link.id, 10, 3600); await rateLimit('badge-code-project', x.project.id, 60, 3600);
        if (!str(g.hash) || str(g.until) < today()) throw new HttpError(403, 'There is no gate code in force. Ask the project for one.'); if (!same(str(g.hash), sha(`${x.project.id}|${str(g.salt)}|${str(body.code)}`))) { await said(x, meta, 'badge_code', `Wrong gate code, ${name}`, 'denied', name); throw new HttpError(401, 'That code is not right.'); }
        const session = randomBytes(32).toString('base64url'); await writeDoc(`${LINKS}/${sha(session)}`, { kind: 'gate', orgId: x.orgId, projectId: x.project.id, name, salt: str(g.salt), status: 'active', until: new Date(Date.now() + 12 * 3_600_000).toISOString(), createdAt: nowIso() } as Fields, { exists: false }); return { session, view: await view(x, name, meta) };
    })],
};
type Entries = Awaited<ReturnType<typeof entriesOf>>;
const actionsOf = (all: Entries, person: string) => all.filter((e) => e.type === 'action' && str(e.data.worker) === person);
const plain = (e: Entries[number]): PersonAction => { const last = (k: string) => str(objs(e.history).filter((h) => str(h.action) === k).pop()?.at); return { code: e.code, title: str(e.data.title), category: str(e.data.category), priority: str(e.data.priority), due: str(e.data.due), status: e.status, owner: str(e.data.owner), doneAt: ['done', 'verified'].includes(e.status) ? last('complete') : '', closedAt: e.status === 'verified' ? last('verify') : '' }; };
/** The activities of the plan, with the scope they belong to. Before the plan is in force nothing has progressed. */
function activitiesOf(now: PlanNow): Array<PersonActivity & { scopeId: string }> {
    const p = now.plan; return (p?.activities ?? []).map((a) => { const k = p!.controls.find((y) => y.id === a.milestone), i = p!.items.find((y) => y.id === k?.scope), all = a.parts.reduce((s, q) => s + span(q), 0); return { id: a.id, name: a.name, scope: i?.name ?? '', scopeId: i?.id ?? '', milestone: k?.name ?? '', start: a.parts.map((q) => q.start).filter(Boolean).sort()[0] ?? '', end: a.parts.map((q) => q.end).filter(Boolean).sort().pop() ?? '', progress: all ? Math.round(a.parts.reduce((s, q) => s + q.progress * span(q), 0) / all) : 0 }; });
}
const span = (q: { start: string; end: string }) => (q.start && q.end ? Math.max(1, Math.round((Date.parse(q.end) - Date.parse(q.start)) / 86_400_000) + 1) : 1);
/** What happened at the gate, from the marks of each day, the stops and the scans. */
function logOf(c: Doc, people: Doc[], days: Doc[]): LogRow[] {
    const out: LogRow[] = [], who = new Map(people.map((p) => [str(p.data.workerId), p])), row = (p: Doc, x: Partial<LogRow> & Pick<LogRow, 'at' | 'date' | 'what'>) => out.push({ id: `${p.id}|${x.at}|${x.what}|${out.length}`, name: str(p.data.name), worker: str(p.data.workerId), contract: c.id, company: str(p.data.firm) || str(c.data.name), time: '', how: '', by: '', metres: null, note: '', ok: true, ...x });
    for (const d of days) {
        const date = str(d.data.date);
        for (const r of objs(d.data.rows)) { const p = who.get(str(r.worker)); if (p) for (const m of objs(r.marks)) { const w = str(m.what), phone = w === 'signed in' || w === 'signed out', what = w === 'signed in' ? 'in' : w === 'signed out' ? 'out' : /^signed in by/.test(w) ? 'entered' : 'corrected'; row(p, { at: str(m.at), date, what, time: phone ? (what === 'in' ? str(r.start) : str(r.end)) : [str(m.start), str(m.end)].filter(Boolean).join(' to '), how: phone ? 'Phone, fingerprint or face' : 'Site supervisor or project', by: phone ? '' : str(m.byName), metres: m.metres === undefined ? null : n(m.metres), note: str(m.reason) }); } }
        for (const b of objs(d.data.blocked)) { const p = who.get(str(b.worker)); if (p) row(p, { at: str(b.at), date, what: 'stopped', time: str(b.time), how: 'Phone, fingerprint or face', metres: b.metres === undefined ? null : n(b.metres), note: str(b.why), ok: false }); }
    }
    for (const p of people) for (const s of objs(o(p.data.pass).scans)) row(p, { at: str(s.at), date: str(s.at).slice(0, 10), what: 'scan', how: 'Badge', by: str(s.name), note: s.ok === true ? 'Approved' : 'Restricted', ok: s.ok === true });
    return out.sort((a, b) => b.at.localeCompare(a.at));
}
const WHY = ['Security', 'Lost or stolen', 'Damaged', 'Details changed'];
interface Scan { orgId: string; org: Doc; link: Doc; project: Doc; c: Doc; doc: Doc; set: Doc | null }
async function badge(body: Obj, meta: RequestMeta): Promise<Scan> {
    const dead = 'This badge is not valid.', link = await linkOf(LINKS, body.token, meta, dead), l = link.data; if (str(l.kind) !== 'badge') throw new HttpError(404, dead); const orgId = str(l.orgId), [org, project, c, doc, set] = await Promise.all([getDoc(`organizations/${orgId}`), getDoc(`organizations/${orgId}/prj_projects/${str(l.projectId)}`), getDoc(at(orgId, 'prj_work_contracts', str(l.contractId))), getDoc(at(orgId, 'prj_work_people', `${str(l.contractId)}__${str(l.workerId)}`)), getDoc(at(orgId, 'prj_labor', str(l.projectId)))]);
    if (!org || str(org.data.status) !== 'active' || !project || !c || !doc || str(o(doc.data.pass).linkId) !== link.id) throw new HttpError(404, dead); return { orgId, org, link, project, c, doc, set };
}
/** The name of the guard, when the session belongs to this project and to the code that is in force. */
async function guard(x: Scan, session: unknown): Promise<string> { const s = str(session), d = /^[A-Za-z0-9_-]{43}$/.test(s) ? await getDoc(`${LINKS}/${sha(s)}`) : null, g = o(x.set?.data.gate); return d && str(d.data.kind) === 'gate' && str(d.data.projectId) === x.project.id && str(d.data.orgId) === x.orgId && Date.parse(str(d.data.until)) > Date.now() && str(g.salt) === str(d.data.salt) && str(g.until) >= today() ? str(d.data.name) : ''; }
const said = (x: Scan, meta: RequestMeta, action: string, details: string, outcome: 'success' | 'denied', name: string) => audit([{ category: 'projects', action: `work.${action}`, outcome, orgId: x.orgId, meta, actor: { uid: `gate:${x.project.id}`, email: name }, target: { type: 'project', id: x.project.id }, details: details.slice(0, 400) }]);
async function view(x: Scan, name: string, meta: RequestMeta) {
    const man = manOf(x.doc), setup = setupOf(x.set?.data), date = dayAt(placeOf(x.c.data, setup)), m = versionOn(await versionsOf(x.orgId, x.c.id), date)?.model, [day, face] = await Promise.all([getDoc(at(x.orgId, 'prj_work_days', `${x.c.id}__${date}`)), str(x.doc.data.photo) ? getDoc(at(x.orgId, 'prj_work_files', str(x.doc.data.photo))) : null]), closed = ['closed', 'cancelled'].includes(str(x.project.data.status)), s = closed ? { ok: false, why: 'This project is closed.' } : standing(man, setup.papers, x.c.data, date);
    // A person whose first day has not come yet is approved, and still not to be let in.
    const stand = s.ok && date < man.from ? { ok: false, why: `The first day is ${man.from}.` } : s; await said(x, meta, 'badge_scanned', `${man.name}, ${passNo(x.c, man)}, by ${name}: ${stand.ok ? 'approved' : `restricted, ${stand.why}`}`, stand.ok ? 'success' : 'denied', name);
    const fresh = await getDoc(at(x.orgId, 'prj_work_people', x.doc.id)); if (fresh) { const pass = o(fresh.data.pass); await writeDoc(at(x.orgId, 'prj_work_people', fresh.id), { ...fresh.data, pass: { ...pass, scans: [...objs(pass.scans), { at: nowIso(), name, ok: stand.ok }].slice(-50) } } as Fields, { updateTime: fresh.updateTime }); }
    return { locked: false, buyer: buyer(x.org), project: str(x.project.data.name), work: str(x.c.data.lineName), name: man.name, title: titleOf(man, m), company: man.firm || str(x.c.data.name), plate: man.plate, number: passNo(x.c, man), from: man.from, to: man.to, picture: str(face?.data.data), papers: setup.papers.map((p) => { const until = man.papers.find((y) => y.id === p.id)?.until ?? ''; return { name: p.name, until, ok: until >= date }; }), today: date, checkedAt: nowIso(), checkedBy: name, ...stand, ...stateOf(day?.data, man, m, date) };
}

// ----- The days and the money of one person -----

export interface PersonDay { date: string; kind: 'present' | 'travel' | 'absent' | 'sick' | 'leave' | 'expected'; start: string; end: string; how: '' | 'phone' | 'supervisor'; status: string; note: string }
function calendarOf(versions: Version[], man: Man, to: string, mine: Doc[], date: string): PersonDay[] {
    const out = new Map<string, PersonDay>(); for (const d of mine) { const r = objs(d.data.rows)[0], marks = objs(r.marks), kind = str(r.presence) as PersonDay['kind']; out.set(str(d.data.date), { date: str(d.data.date), kind, start: str(r.start), end: str(r.end), how: marks.some((k) => str(k.what) === 'signed in') ? 'phone' : 'supervisor', status: str(d.data.status), note: str(marks.filter((k) => str(k.reason)).pop()?.reason) }); }
    const last = [man.to, to, versions[versions.length - 1]?.model.end ?? ''].filter(Boolean).sort()[0] ?? man.from; let i = 0;
    for (let d = man.from; d <= last && i < 1100; d = addDays(d, 1), i++) if (!out.has(d) && expected(versionOn(versions, d)?.model, man, d)) out.set(d, { date: d, kind: d < date ? 'absent' : 'expected', start: '', end: '', how: '', status: '', note: '' });
    return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}
function moneyOf(paid: ReturnType<typeof paidRows>, versions: Version[], man: Man, to: string, date: string) {
    const sum = (l: typeof paid) => r2(l.reduce((s, r) => s + r.cost, 0)), cut = paid.some((r) => r.date >= date) ? date : addDays(date, -1), plan: Array<{ date: string; cost: number }> = [];
    for (const v of versions) { const one = onePerson(v.model, man, to); for (const c of one.crews) { const t = one.trades.find((x) => x.id === c.trade); if (!t) continue; for (const x of payDays(one, t, plannedDays(one, c).map((w) => ({ ...w, ...(man.stay ? { stay: man.stay } : {}) })), c)) if (versionOn(versions, x.date)?.rev === v.rev) plan.push({ date: x.date, cost: x.total * (1 + one.marginPct / 100) }); } }
    const total = (f: (d: string) => boolean) => r2(plan.filter((x) => f(x.date)).reduce((s, x) => s + x.cost, 0)), actual = sum(paid), up = (r: (typeof paid)[number], v: number) => (r.total > 0 ? (v / r.total) * r.cost : 0);
    return { actual, confirmed: sum(paid.filter((r) => r.confirmed)), planToDate: total((d) => d <= cut), ahead: total((d) => d > cut), plan: total(() => true), forecast: r2(actual + total((d) => d > cut)), hours: r2(paid.reduce((s, r) => s + r.hours, 0)), overtimeHours: r2(paid.reduce((s, r) => s + Object.values(r.over).reduce((a, b) => a + b, 0), 0)), labor: r2(paid.reduce((s, r) => s + up(r, r.labor), 0)), overtime: r2(paid.reduce((s, r) => s + up(r, r.overtime), 0)), allowances: r2(paid.reduce((s, r) => s + up(r, r.extra), 0)),
        days: paid.slice(-400).map((r) => ({ date: r.date, hours: r2(r.hours), overtime: r2(Object.values(r.over).reduce((a, b) => a + b, 0)), allowances: r2(up(r, r.extra)), cost: r2(r.cost), confirmed: r.confirmed })) };
}
