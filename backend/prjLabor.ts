import { HttpError, fieldEq, getDoc, isObj, nowIso, rateLimit, runQuery, str, writeDoc, type Doc, type Fields, type RequestMeta } from './core';
import { orgRoute, publicRoute, type OrgContext } from './guards';
import { audit } from './audit';
import { orgUsers, record } from './org';
import { bypass } from './testModeCore';
import { isTest, solo, testMark } from './testRecords';
import { can } from './procurementSetup';
import { allowedAt } from './scopeGuard';
import { fxRate, leOf, unitsOf } from './finCore';
import { canSee, loadProject, requirePrj, rights } from './prj';
import { bad, nameOfUser, reason, sure } from './prjIdeas';
import { budgetTurn, levelSteps, pendingBudgetStep } from './prjBudget';
import { linkOf, issueCode, maskEmail, needSession, newToken, openSession, publicBase } from './supplierAccess';
import { esc, mailerReady } from './purchaseOrders';
import { sendSupplierEmail } from './supplierQuote';
import { DEFAULT_LABOR, addDays, estimate, goodDay, laborGaps, mondayOf, personKey, r2, readDay, readKnobs, readLabor, versionOn, type AllowedWorker, type AttendanceRow, type DaySheet, type LaborModel, type Version } from '../src/shared/laborModel';
import { reportOf } from './prjLaborReport';
import { readPlan } from '../src/shared/projectPlan';
import { scopeBreakdown, scopeLineMoney } from '../src/shared/projectScopes';

// ---------------------------------------------------------------------------
// Labor of a project: calendar, shifts, overtime, rates and allowances, the planned crews, and the attendance of contractors.
//
//   organizations/{org}/prj_labor/{PRJ}                     the draft, where it stands, and which version is in force
//   organizations/{org}/prj_labor/{PRJ}/versions/{rev}      each approved version, never changed. It starts on a Monday.
//   organizations/{org}/prj_labor_contractors/{PRJ__K1}     a contractor on this project and its secure link
//   organizations/{org}/prj_labor_workers/{PRJ__W1}         a person that a contractor asked to bring, allowed or not
//   organizations/{org}/prj_labor_days/{PRJ__K1__date}      who was on site on one day, entered by the contractor
//   labor_links/{hash}                                      the link of a contractor (hashes only)
//
// The project team prepares, the chart of authority approves. The contractor opens its link with a code sent to its address,
// and never sees rates, costs or other contractors. Someone of the project confirms every day; never the person who entered it.
// Costs here are for planning and control. Paying a contractor keeps its own route: order, confirmed hours, invoice.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const n = (v: unknown) => Number(v) || 0;
const run = <T>(fn: () => T): T => { try { return fn(); } catch (e) { return bad(e); } };
const line = (v: unknown, max: number) => str(v).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const today = () => nowIso().slice(0, 10), root = (org: string) => `organizations/${org}`, LINKS = 'labor_links', EMAIL = /^[^\s@<>"'()]+@[^\s@<>"'()]+\.[a-z]{2,}$/i, SESSION = 12 * 60;
const fmt = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });
const setPath = (org: string, id: string) => `${root(org)}/prj_labor/${id}`, coPath = (org: string, id: string) => `${root(org)}/prj_labor_contractors/${id}`, manPath = (org: string, id: string) => `${root(org)}/prj_labor_workers/${id}`, dayPath = (org: string, id: string) => `${root(org)}/prj_labor_days/${id}`;
const of = (org: string, collectionId: string, project: string) => runQuery({ from: [{ collectionId }], where: fieldEq('projectId', project) }, root(org));
const by = (ctx: OrgContext) => ({ by: ctx.uid, byName: nameOfUser(ctx.me), at: nowIso() });

// ----- Who -----

export interface LaborRights { edit: boolean; confirm: boolean; see: boolean }
async function rightsOn(ctx: OrgContext, p: Obj): Promise<LaborRights> {
    const rt = await rights(ctx, p), alone = solo(ctx, p), edit = (rt.manage && rt.onTeam) || alone;
    return { edit, confirm: alone || rt.isManager || (can(ctx, 'PRJ.labor.confirm') && (await allowedAt(ctx, ['PRJ.labor.confirm'], str(p.nodeId), 'write'))), see: edit || rt.isManager || rt.sponsor || rt.onTeam || can(ctx, 'PRJ.view') || can(ctx, 'PRJ.labor.confirm') };
}
async function open(ctx: OrgContext, id: unknown): Promise<{ doc: Doc; p: Obj; rt: LaborRights }> {
    requirePrj(ctx); const { doc } = await loadProject(ctx, str(id)), p = doc.data, rt = await rightsOn(ctx, p);
    if (!rt.see || !(await canSee(ctx, p))) throw new HttpError(404, 'Project not found.');
    return { doc, p, rt };
}
const needEdit = (x: { rt: LaborRights; p: Obj }) => { if (!x.rt.edit) throw new HttpError(403, 'The project manager and the project team do this.'); if (['closed', 'cancelled', 'rejected'].includes(str(x.p.status))) throw new HttpError(409, 'This project is closed.'); };
/** The approval step of a labor plan, by the same rule for the screen, the to-do list and the server. */
export const laborView = (d: Obj): Obj => ({ ...d, status: str(d.status) === 'review' ? 'open' : str(d.status), createdBy: str(d.sentBy), amount: n(d.orgAmount) });
export const laborTurn = (ctx: Parameters<typeof budgetTurn>[0], d: Obj, here: boolean) => budgetTurn(ctx, laborView(d), here);

// ----- Reading -----

const modelOf = (v: unknown): LaborModel => { try { return isObj(v) ? readLabor(v) : DEFAULT_LABOR; } catch { return DEFAULT_LABOR; } };
export async function versionsOf(orgId: string, id: string): Promise<Version[]> { return (await runQuery({ from: [{ collectionId: 'versions' }] }, setPath(orgId, id))).filter((v) => n(v.data.rev) > 0).map((v) => ({ rev: n(v.data.rev), from: str(v.data.from), model: modelOf(v.data.model) })).sort((a, b) => a.rev - b.rev); }
const firstDraft = (p: Obj): LaborModel => {
    const c = o(p.charter), w = o(o(p.plan).workSetup), days = Array.isArray(w.workingDays) ? w.workingDays.map(Number) : [], start = goodDay(c.start) ? c.start : '', end = goodDay(c.finish) && (!start || c.finish >= start) ? c.finish : '', hours = n(w.weeklyHours);
    // What was set for the work of the project before is the first proposal.
    return { ...DEFAULT_LABOR, start, end: start ? end : '', ...(days.length ? { week: DEFAULT_LABOR.week.map((d, i) => (days.includes(i) ? (d.kind === 'off' ? { kind: 'full' as const, hours: 8, min: 0, type: '' } : d) : { kind: 'off' as const, hours: 0, min: 0, type: 'REST' })), shifts: DEFAULT_LABOR.shifts.map((s) => ({ ...s, days: [...days].sort() })) } : {}), ...(hours > 0 && hours <= 168 ? { weekHours: hours } : {}) };
};
const sheetOf = (d: Doc): DaySheet => ({ contractor: str(d.data.contractorId), date: str(d.data.date), status: str(d.data.status) as DaySheet['status'], rows: objs(d.data.rows) as unknown as AttendanceRow[] });
const manOut = (d: Doc) => ({ id: str(d.data.workerId), contractor: str(d.data.contractorId), name: str(d.data.name), badge: str(d.data.badge), trade: str(d.data.trade), shift: str(d.data.shift), scope: str(d.data.scope), from: str(d.data.from), to: str(d.data.to), status: str(d.data.status), note: str(d.data.note), askedAt: str(d.data.createdAt) });
const coOut = (d: Doc) => ({ id: str(d.data.contractorId), vendorId: str(d.data.vendorId), name: str(d.data.name), person: str(d.data.person), email: str(d.data.email), status: str(d.data.status), until: str(d.data.until), sentAt: str(d.data.sentAt), openedAt: str(d.data.openedAt), waiting: n(d.data.waiting) });
/** People who may be on a day. Someone stopped stays on the days until then. */
const allowedOf = (men: Doc[], contractor: string): AllowedWorker[] => men.filter((m) => str(m.data.contractorId) === contractor && ['allowed', 'stopped'].includes(str(m.data.status))).map((m) => ({ id: str(m.data.workerId), name: str(m.data.name), trade: str(m.data.trade), shift: str(m.data.shift), scope: str(m.data.scope), from: str(m.data.from), to: str(m.data.to) }));
/** Scopes of the project with the labor that their estimate holds. */
const scopesOf = (p: Obj) => (isObj(p.plan) ? readPlan(p.plan).items.filter((i) => !i.off).map((i) => ({ id: i.id, name: i.name, labor: i.scope?.estimate === 'detailed' ? r2(scopeBreakdown(i.scope).labor) : 0, lines: i.scope?.estimate === 'detailed' ? i.scope.lines.filter((l) => l.kind === 'labor').map((l) => ({ id: l.id, name: l.name, amount: r2(scopeLineMoney(l, i.scope!.lines)) })) : [] })) : []);

/** Writes a document of labor with its history, and its audit record. */
async function put(ctx: OrgContext, path: string, prior: Doc | null, next: Obj, action: string, target: string, note: string, override = false): Promise<void> {
    const w = by(ctx), data = { ...next, updatedAt: w.at, version: n(prior?.data.version) + 1, history: [...objs(prior?.data.history), { ...w, action, note: note.slice(0, 600), override }].slice(-200) } as Fields;
    if (!(await writeDoc(path, data, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed this. Reload and try again.');
    await record(ctx, `org.prj.labor.${action.replace(/[^a-z]+/gi, '_').toLowerCase()}`, target, `${override ? '[test-mode override] ' : ''}${note}`.slice(0, 400));
}
/** In plain words, what is different between two models. */
export function changesOf(a: LaborModel, b: LaborModel): string {
    const out: string[] = [], json = (v: unknown) => JSON.stringify(v), list = <T extends object>(name: string, was: T[], now: T[], key: (x: T) => string, label: (x: T) => string) => { const add = now.filter((x) => !was.some((y) => key(y) === key(x))), gone = was.filter((x) => !now.some((y) => key(y) === key(x))), diff = now.filter((x) => { const y = was.find((z) => key(z) === key(x)); return y && json(y) !== json(x); }); for (const [word, l] of [['added', add], ['changed', diff], ['removed', gone]] as Array<[string, T[]]>) if (l.length) out.push(`${name} ${word}: ${l.slice(0, 6).map(label).join(', ')}${l.length > 6 ? ` and ${l.length - 6} more` : ''}`); };
    if (a.start !== b.start || a.end !== b.end) out.push(`calendar ${b.start} to ${b.end}`); if (json(a.week) !== json(b.week)) out.push('working week');
    list('special days', a.special, b.special, (x) => x.date, (x) => `${x.date} ${x.name}`); list('shifts', a.shifts, b.shifts, (x) => x.id, (x) => x.name); list('overtime', a.overtime, b.overtime, (x) => x.code, (x) => x.name); list('specializations', a.trades, b.trades, (x) => x.id, (x) => `${x.name} ${fmt(x.rate)}`); list('allowances', a.allowances, b.allowances, (x) => x.id, (x) => `${x.name} ${fmt(x.amount)}`); list('crews', a.crews, b.crews, (x) => x.id, (x) => `${x.name} (${x.people})`);
    if (a.trigger !== b.trigger || a.weekHours !== b.weekHours) out.push('what starts overtime'); if (json(a.least) !== json(b.least)) out.push('least hours paid'); if (json(a.limits) !== json(b.limits)) out.push('longest working time'); if (a.marginPct !== b.marginPct || a.reservePct !== b.reservePct) out.push(`margin ${b.marginPct}%, reserve ${b.reservePct}%`); if (a.backDays !== b.backDays) out.push(`attendance ${b.backDays} days back`);
    return out.join('. ');
}

// ----- The contractor -----

interface Site { org: Doc; orgId: string; link: Doc; project: Doc; co: Doc; coId: string; test: boolean }
const DEAD = 'This link is not in use any more. Ask your contact at the project for a new one.';
async function siteOf(body: Obj, meta: RequestMeta, signed: boolean): Promise<Site> {
    const link = await linkOf(LINKS, body.token, meta, DEAD), l = link.data, orgId = str(l.orgId), coId = str(l.contractorId), [org, project, co] = await Promise.all([getDoc(root(orgId)), getDoc(`${root(orgId)}/prj_projects/${str(l.projectId)}`), getDoc(coPath(orgId, `${str(l.projectId)}__${coId}`))]);
    if (!org || !project || !co || str(org.data.status) !== 'active' || str(co.data.status) !== 'active' || str(co.data.linkId) !== link.id || (str(co.data.until) && str(co.data.until) < today()) || ['closed', 'cancelled'].includes(str(project.data.status))) throw new HttpError(404, DEAD);
    if (signed) needSession(link, body.session);
    return { org, orgId, link, project, co, coId, test: isTest(project.data) };
}
const buyer = (org: Doc) => str(o(org.data.branding).displayName) || str(org.data.name) || 'The project';
const said = (x: Site, meta: RequestMeta, action: string, details: string, outcome: 'success' | 'denied' = 'success') => audit([{ category: 'projects', action: `site.attendance.${action}`, outcome, orgId: x.orgId, meta, actor: { uid: `contractor:${x.coId}`, email: str(x.co.data.email) }, target: { type: 'project', id: x.project.id }, details: `${str(x.co.data.name)}: ${details}`.slice(0, 400) }]);
const mail = (body: string) => `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:600px">${body}</div>`;
/** Days that can still be entered: today where the contractor is, and the days back that the project allows. */
const openDay = (m: LaborModel, d: string) => goodDay(d) && d <= addDays(today(), 1) && d >= addDays(today(), -m.backDays);
async function inForce(orgId: string, id: string, d = today()): Promise<LaborModel> { const v = versionOn(await versionsOf(orgId, id), d); if (!v) throw new HttpError(409, 'The labor plan of this project is not approved yet, so attendance cannot be entered.'); return v.model; }
/** Saves a day of attendance. Confirmed days stay as they are until someone of the project opens them again. */
async function saveDay(orgId: string, project: Doc, co: Doc, x: { date: string; rows: unknown; send: boolean; who: Obj; note: string; late: boolean }): Promise<{ status: string; people: number }> {
    const coId = str(co.data.contractorId), id = `${project.id}__${coId}__${x.date}`, m = await inForce(orgId, project.id, x.date), prior = await getDoc(dayPath(orgId, id)), men = await of(orgId, 'prj_labor_workers', project.id);
    if (prior && ['confirmed'].includes(str(prior.data.status))) throw new HttpError(409, 'This day is confirmed already. Ask the project to open it again.');
    if (!openDay(m, x.date) && !(x.late && goodDay(x.date) && x.date <= today()) && str(prior?.data.status) !== 'returned') throw new HttpError(409, `Attendance is entered for today and ${m.backDays} day${m.backDays === 1 ? '' : 's'} back. Ask the project to enter an older day.`);
    const rows = run(() => readDay(x.rows, m, x.date, allowedOf(men, coId), x.send)), at = nowIso(), status = x.send ? 'sent' : 'open', data = { projectId: project.id, projectName: str(project.data.name), nodeId: str(project.data.nodeId), contractorId: coId, contractorName: str(co.data.name), date: x.date, rows, note: x.note, ...(isTest(project.data) ? { testRecord: true, testTo: str(project.data.testTo) } : {}), status, ...(x.send ? { sentAt: at, sentBy: x.who } : {}), enteredBy: x.who, returnReason: '', createdAt: str(prior?.data.createdAt) || at, updatedAt: at, history: [...objs(prior?.data.history), { ...x.who, at, action: x.send ? 'sent' : 'saved', note: `${rows.filter((r) => r.presence === 'present').length} present` }].slice(-60) };
    if (!(await writeDoc(dayPath(orgId, id), data as unknown as Fields, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed this day. Reload and try again.');
    return { status, people: rows.filter((r) => r.presence === 'present').length };
}
async function askWorker(orgId: string, project: Doc, co: Doc, b: Obj, who: Obj): Promise<string> {
    const m = await inForce(orgId, project.id), men = await of(orgId, 'prj_labor_workers', project.id), coId = str(co.data.contractorId), name = line(b.name, 80), badge = line(b.badge, 40), trade = str(b.trade), shift = str(b.shift), from = str(b.from), to = str(b.to), scope = str(b.scope), mine = men.filter((x) => str(x.data.contractorId) === coId);
    if (name.length < 3) throw new HttpError(400, 'Enter the full name.'); if (badge.length < 3) throw new HttpError(400, `${name}: enter the badge or document number, so that two people of one name stay apart.`); if (!m.trades.some((t) => t.id === trade)) throw new HttpError(400, `${name}: choose the specialization.`); if (!m.shifts.some((s) => s.id === shift)) throw new HttpError(400, `${name}: choose the shift.`); if (!goodDay(from) || (to && (!goodDay(to) || to < from))) throw new HttpError(400, `${name}: check the first and the last day.`); if (scope && !scopesOf(project.data).some((s) => s.id === scope)) throw new HttpError(400, `${name}: choose a scope of this project.`);
    if (mine.length >= 1000) throw new HttpError(409, 'A contractor can bring 1,000 people at most.'); if (mine.some((x) => personKey(str(x.data.name), str(x.data.badge)) === personKey(name, badge) && ['asked', 'allowed'].includes(str(x.data.status)))) throw new HttpError(409, `${name} is on the list already.`);
    const workerId = `W${Math.max(0, ...men.map((x) => n(str(x.data.workerId).slice(1)))) + 1}`, at = nowIso();
    if (!(await writeDoc(manPath(orgId, `${project.id}__${workerId}`), { projectId: project.id, nodeId: str(project.data.nodeId), contractorId: coId, workerId, name, badge, trade, shift, scope, from, to, note: line(b.note, 200), ...(isTest(project.data) ? { testRecord: true, testTo: str(project.data.testTo) } : {}), status: 'asked', askedBy: who as Fields, createdAt: at, history: [{ ...who, at, action: 'asked' }] } as unknown as Fields, { exists: false }))) throw new HttpError(409, 'Try again in a moment.');
    await countWaiting(orgId, project.id, coId); return workerId;
}
async function countWaiting(orgId: string, project: string, coId: string) { const co = await getDoc(coPath(orgId, `${project}__${coId}`)), l = (await of(orgId, 'prj_labor_workers', project)).filter((x) => str(x.data.contractorId) === coId && str(x.data.status) === 'asked'); if (co) await writeDoc(coPath(orgId, co.id), { ...co.data, waiting: l.length, waitingAt: l.map((x) => str(x.data.createdAt)).sort().pop() ?? '' }); }

/** What a contractor sees: its own people and days. No rate, no cost, no other contractor. */
async function siteView(x: Site) {
    const m = await inForce(x.orgId, x.project.id).catch((e) => { if (e instanceof HttpError && e.status === 409) return null; throw e; }), [men, days] = await Promise.all([of(x.orgId, 'prj_labor_workers', x.project.id), of(x.orgId, 'prj_labor_days', x.project.id)]);
    const mine = days.filter((d) => str(d.data.contractorId) === x.coId).sort((a, b) => str(b.data.date).localeCompare(str(a.data.date)));
    return { buyer: buyer(x.org), project: str(x.project.data.name), place: `${str(x.project.data.nodeCode)} ${str(x.project.data.nodeName)}`.trim(), contractor: str(x.co.data.name), person: str(x.co.data.person), ready: !!m, today: today(), backDays: m?.backDays ?? 0, week: m?.week.map((d) => ({ kind: d.kind })) ?? [], special: m?.special.map(({ date, name, kind, yearly }) => ({ date, name, kind, yearly })) ?? [], limits: m?.limits ?? null,
        trades: m?.trades.map(({ id, name }) => ({ id, name })) ?? [], shifts: m?.shifts.map(({ id, name, start, end, breakMin, reportMin, graceMin, days }) => ({ id, name, start, end, breakMin, reportMin, graceMin, days })) ?? [], moving: m?.allowances.filter((a) => a.per === 'km' || a.per === 'trip').map(({ id, name, per, qty, trades }) => ({ id, name, per, qty, trades })) ?? [], scopes: scopesOf(x.project.data).map(({ id, name }) => ({ id, name })),
        workers: men.filter((w) => str(w.data.contractorId) === x.coId).map(manOut).map(({ askedAt: _a, contractor: _c, ...w }) => (void _a, void _c, w)).sort((a, b) => a.name.localeCompare(b.name)), days: mine.slice(0, 62).map((d) => ({ date: str(d.data.date), status: str(d.data.status), rows: objs(d.data.rows), note: str(d.data.note), returnReason: str(d.data.returnReason) })) };
}

const siteRoutes = {
    'POST /api/supplier/site/info': [publicRoute(async (body, meta) => { const x = await siteOf(body, meta, false); return { buyer: buyer(x.org), project: str(x.project.data.name), contractor: str(x.co.data.name), sentTo: maskEmail(str(x.co.data.email)), test: x.test }; })],
    'POST /api/supplier/site/code': [publicRoute(async (body, meta) => {
        const x = await siteOf(body, meta, false), code = await issueCode(LINKS, x.link);
        if (!x.test) await sendSupplierEmail(str(x.co.data.email), `Your code for site attendance, ${str(x.project.data.name)}`, mail(`<p>Your one-time code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>It works for 10 minutes. ${esc(buyer(x.org))} will never ask you for this code.</p>`));
        await said(x, meta, 'code', 'Asked for a code'); return { sentTo: maskEmail(str(x.co.data.email)), code: x.test ? code : '' };
    })],
    'POST /api/supplier/site/verify': [publicRoute(async (body, meta) => {
        const x = await siteOf(body, meta, false), session = await openSession(LINKS, x.link, str(body.code), { minutes: SESSION, wrong: (k) => said(x, meta, 'signin', `Wrong code, attempt ${k}`, 'denied') });
        const co = (await getDoc(coPath(x.orgId, x.co.id)))!; await writeDoc(coPath(x.orgId, co.id), { ...co.data, openedAt: nowIso() }); await said(x, meta, 'signin', 'Signed in'); return { session };
    })],
    'POST /api/supplier/site/load': [publicRoute(async (body, meta) => siteView(await siteOf(body, meta, true)))],
    'POST /api/supplier/site/day': [publicRoute(async (body, meta) => {
        const x = await siteOf(body, meta, true), name = line(body.name, 80), send = body.send === true; await rateLimit('labor-day', x.link.id, 300, 3600);
        if (name.length < 3) throw new HttpError(400, 'Enter your name.'); if (send && body.confirm !== true) throw new HttpError(400, 'Confirm that these people were on site at these times.');
        const r = await saveDay(x.orgId, x.project, x.co, { date: str(body.date), rows: body.rows, send, who: { by: `contractor:${x.coId}`, byName: name }, note: line(body.note, 400), late: false });
        await said(x, meta, send ? 'day_sent' : 'day_saved', `${str(body.date)}, ${r.people} present, by ${name}`); return siteView(x);
    })],
    'POST /api/supplier/site/worker': [publicRoute(async (body, meta) => {
        const x = await siteOf(body, meta, true), name = line(body.byName, 80); await rateLimit('labor-worker', x.link.id, 300, 3600); if (name.length < 3) throw new HttpError(400, 'Enter your name.');
        const id = await askWorker(x.orgId, x.project, x.co, o(body.worker), { by: `contractor:${x.coId}`, byName: name }); await said(x, meta, 'worker_asked', `${id} ${line(o(body.worker).name, 80)}`); return siteView(x);
    })],
    'POST /api/supplier/site/signout': [publicRoute(async (body, meta) => { const x = await siteOf(body, meta, true); await writeDoc(`${LINKS}/${x.link.id}`, { ...x.link.data, session: null }); await said(x, meta, 'signout', 'Signed out'); return { ok: true }; })],
};

// ----- The project -----

async function contractorAt(ctx: OrgContext, project: string, id: unknown): Promise<Doc> { const d = /^K\d{1,4}$/.test(str(id)) ? await getDoc(coPath(ctx.orgId, `${project}__${str(id)}`)) : null; if (!d) throw new HttpError(404, 'Choose a contractor of this project.'); return d; }
export const prjLaborRoutes = {
    ...siteRoutes,
    'POST /api/org/prj/labor/get': [
        orgRoute('org.prj.labor.get', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id), id = x.doc.id, [set, versions, cos, men, days] = await Promise.all([getDoc(setPath(ctx.orgId, id)), versionsOf(ctx.orgId, id), of(ctx.orgId, 'prj_labor_contractors', id), of(ctx.orgId, 'prj_labor_workers', id), of(ctx.orgId, 'prj_labor_days', id)]), d = set?.data ?? {}, here = can(ctx, 'PRJ.approve') && (await allowedAt(ctx, ['PRJ.approve'], str(x.p.nodeId), 'write')), turn = laborTurn(ctx, d, here), step = pendingBudgetStep(laborView(d)), active = versions[versions.length - 1];
            const vendors = x.rt.edit ? (await runQuery({ from: [{ collectionId: 'vendors' }], where: fieldEq('status', 'approved') }, root(ctx.orgId))).map((v) => ({ id: v.id, name: str(v.data.legalName) || str(v.data.tradingName) || v.id, email: str(o(v.data.contact).email) })).sort((a, b) => a.name.localeCompare(b.name)) : [];
            return {
                id, name: str(x.p.name), currency: str(x.p.currency), today: today(), test: isTest(x.p), rights: x.rt, draft: set && isObj(d.draft) ? modelOf(d.draft) : firstDraft(x.p), saved: !!set, version: n(d.version), status: str(d.status) || 'draft', returnReason: str(d.returnReason), why: str(d.why), from: str(d.from), sentByName: str(d.sentByName), amount: n(d.amount),
                active: active ? { rev: active.rev, from: active.from, model: active.model } : null, versions: versions.map((v) => ({ rev: v.rev, from: v.from })), steps: objs(d.steps).map((s) => ({ label: `${str(s.level)} ${str(s.positionTitle)}`.trim(), status: str(s.status), byName: str(s.byName), at: str(s.at), note: str(s.note) })), turn: { ok: turn.ok, override: turn.override, why: turn.why, step: step ? str(step.positionTitle) : '' },
                scenarios: objs(d.scenarios).map((s) => ({ id: str(s.id), name: str(s.name), knobs: readKnobs(s.knobs), byName: str(s.byName), at: str(s.at) })), history: objs(d.history).slice(-80).reverse().map((h) => ({ at: str(h.at), byName: str(h.byName), action: str(h.action), note: str(h.note), override: h.override === true })),
                scopes: scopesOf(x.p), vendors, contractors: cos.map(coOut).sort((a, b) => a.name.localeCompare(b.name)), workers: men.map(manOut).sort((a, b) => a.name.localeCompare(b.name)),
                sheets: days.map((s) => ({ id: s.id, contractor: str(s.data.contractorId), date: str(s.data.date), status: str(s.data.status), rows: objs(s.data.rows) as unknown as AttendanceRow[], note: str(s.data.note), byName: str(o(s.data.enteredBy).byName), sentAt: str(s.data.sentAt), decidedByName: str(o(s.data.decided).byName), returnReason: str(s.data.returnReason), mine: str(o(s.data.enteredBy).by) === ctx.uid && !solo(ctx, s.data) })).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 400),
            };
        }),
    ],
    // The live cost report. The day by day rows cover the asked period.
    'POST /api/org/prj/labor/report': [
        orgRoute('org.prj.labor.report', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id), id = x.doc.id, [versions, cos, men, days] = await Promise.all([versionsOf(ctx.orgId, id), of(ctx.orgId, 'prj_labor_contractors', id), of(ctx.orgId, 'prj_labor_workers', id), of(ctx.orgId, 'prj_labor_days', id)]); if (!versions.length) return { ready: false };
            const from = goodDay(ctx.body.from) ? ctx.body.from : addDays(today(), -30), to = goodDay(ctx.body.to) ? ctx.body.to : addDays(today(), 1), { rows, ...r } = reportOf(versions, days.map(sheetOf), men.map((m) => ({ id: str(m.data.workerId), from: str(m.data.from), to: str(m.data.to), name: str(m.data.name), badge: str(m.data.badge) })), cos.map((c) => ({ id: str(c.data.contractorId), name: str(c.data.name) })), today()), scopes = scopesOf(x.p), now = days.filter((d) => str(d.data.date) >= addDays(today(), -1)).flatMap((d) => objs(d.data.rows).filter((w) => str(w.presence) === 'present' && !str(w.end)).map((w) => ({ name: str(w.name), contractor: str(d.data.contractorName), since: str(w.start), date: str(d.data.date) })));
            const list = rows.filter((w) => w.date >= from && w.date <= to);
            return { ready: true, currency: str(x.p.currency), at: nowIso(), from, to, ...r, scopes: r.scopes.map((s) => ({ ...s, name: scopes.find((y) => y.id === s.key)?.name ?? 'Without a scope' })), scopeLabor: r2(scopes.reduce((s, y) => s + y.labor, 0)), onSite: now, more: list.length > 5000, rows: list.slice(-5000).map((w) => ({ date: w.date, name: w.name, contractor: w.contractor, trade: w.tradeName, scope: w.scope, hours: r2(w.hours), normal: r2(w.normal), overtime: r2(Object.values(w.over).reduce((s, v) => s + v, 0)), idle: r2(w.idle), labor: r2(w.labor), overtimePay: r2(w.overtime), allowances: r2(w.extra), cost: r2(w.cost), confirmed: w.confirmed, notes: w.notes })) };
        }),
    ],
    'POST /api/org/prj/labor/save': [
        orgRoute('org.prj.labor.save', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id); needEdit(x); const set = await getDoc(setPath(ctx.orgId, x.doc.id)), d = set?.data ?? {};
            if (str(d.status) === 'review') throw new HttpError(409, 'This plan waits for approval. Take it back before you change it.'); if (n(ctx.body.version) !== n(d.version)) throw new HttpError(409, 'Someone else changed this plan. Reload and try again.');
            const next = run(() => readLabor(ctx.body.model)), was = isObj(d.draft) ? modelOf(d.draft) : firstDraft(x.p), known = scopesOf(x.p), cos = await of(ctx.orgId, 'prj_labor_contractors', x.doc.id);
            for (const c of next.crews) { if (c.scope && !known.some((s) => s.id === c.scope)) throw new HttpError(400, `${c.name}: choose a scope of this project.`); if (c.contractor && !cos.some((k) => str(k.data.contractorId) === c.contractor)) throw new HttpError(400, `${c.name}: choose a contractor of this project.`); }
            const what = changesOf(was, next); await put(ctx, setPath(ctx.orgId, x.doc.id), set, { ...d, ...testMark(ctx, false, x.p), projectId: x.doc.id, projectName: str(x.p.name), nodeId: str(x.p.nodeId), currency: str(x.p.currency), status: str(d.status) || 'draft', draft: next as unknown as Fields, createdAt: str(d.createdAt) || nowIso() }, 'plan saved', x.doc.id, what || 'No change');
            return { ok: true, version: n(d.version) + 1 };
        }),
    ],
    'POST /api/org/prj/labor/scenario': [
        orgRoute('org.prj.labor.scenario', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id); needEdit(x); const set = await getDoc(setPath(ctx.orgId, x.doc.id)); if (!set) throw new HttpError(409, 'Save the labor plan first.');
            const had = objs(set.data.scenarios), drop = str(ctx.body.remove); if (drop) { const s = had.find((y) => str(y.id) === drop); if (!s) throw new HttpError(404, 'This simulation is not there any more.'); await put(ctx, setPath(ctx.orgId, x.doc.id), set, { ...set.data, scenarios: had.filter((y) => y !== s) }, 'simulation removed', x.doc.id, str(s.name)); return { ok: true }; }
            const name = line(ctx.body.name, 60); if (name.length < 3) throw new HttpError(400, 'Enter a name for this simulation.'); if (had.length >= 12) throw new HttpError(409, 'Keep 12 simulations at most. Remove one first.');
            await put(ctx, setPath(ctx.orgId, x.doc.id), set, { ...set.data, scenarios: [...had, { id: `Q${Math.max(0, ...had.map((y) => n(str(y.id).slice(1)))) + 1}`, name, knobs: readKnobs(ctx.body.knobs), byName: nameOfUser(ctx.me), at: nowIso() }] }, 'simulation kept', x.doc.id, name); return { ok: true };
        }),
    ],
    // Send for approval, take back, approve, return.
    'POST /api/org/prj/labor/act': [
        orgRoute('org.prj.labor.act', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id), id = x.doc.id, path = setPath(ctx.orgId, id), set = await getDoc(path), b = ctx.body, act = str(b.action); if (!set) throw new HttpError(409, 'Save the labor plan first.'); const d = set.data, s = str(d.status), model = modelOf(d.draft);
            if (act === 'send') {
                needEdit(x); if (s === 'review') throw new HttpError(409, 'This plan waits for approval already.'); sure(b, 'the calendar, the rates and the crews are right'); const why = reason(b, 'Say what this plan is for, or what changes'), gaps = laborGaps(model); if (gaps.length) throw new HttpError(400, gaps.join(' '));
                const versions = await versionsOf(ctx.orgId, id), last = versions[versions.length - 1], from = last ? str(b.from) : mondayOf(model.start), total = r2(estimate(model).sum.total); if (!(total > 0)) throw new HttpError(400, 'The crews have no working day yet.');
                if (last) { if (!goodDay(from) || mondayOf(from) !== from) throw new HttpError(400, 'The new plan starts on a Monday. Choose the date.'); if (from <= last.from) throw new HttpError(400, `Choose a Monday after ${last.from}, when the present plan started.`); const held = (await of(ctx.orgId, 'prj_labor_days', id)).filter((y) => str(y.data.status) === 'confirmed' && str(y.data.date) >= from).map((y) => str(y.data.date)).sort().pop(); if (held) throw new HttpError(409, `Attendance is confirmed until ${held}. Start the new plan on a later Monday.`); }
                const own = str(ctx.org.data.currencyCode), rate = str(x.p.currency) === own ? 1 : await fxRate(str(x.p.currency), own), orgAmount = r2(total * rate), units = await unitsOf(ctx.orgId), alone = solo(ctx, x.p) && ctx.role === 'org_super_admin', steps = await levelSteps(ctx, ctx.uid, orgAmount, leOf(units, str(x.p.nodeId))?.id, str(x.p.nodeId), alone, 'PRJ.approve');
                await put(ctx, path, set, { ...d, status: 'review', steps, from, amount: total, orgAmount, why, sentBy: ctx.uid, sentByName: nameOfUser(ctx.me), sentAt: nowIso(), returnReason: '' }, 'plan sent for approval', id, `${fmt(total)} ${str(x.p.currency)}, from ${from}. ${why}`, ctx.bypassed?.length ? true : false); return { ok: true };
            }
            if (act === 'back') { if (s !== 'review' || (str(d.sentBy) !== ctx.uid && !x.rt.edit)) throw new HttpError(409, 'There is nothing to take back.'); await put(ctx, path, set, { ...d, status: 'draft', steps: [] }, 'plan taken back', id, ''); return { ok: true }; }
            const here = can(ctx, 'PRJ.approve') && (await allowedAt(ctx, ['PRJ.approve'], str(x.p.nodeId), 'write')), turn = laborTurn(ctx, d, here), step = pendingBudgetStep(laborView(d)); if (!turn.ok || !step) throw new HttpError(403, turn.why || 'Nothing waits for your decision here.'); if (turn.override) bypass(ctx, 'prj.labor.approve');
            if (act === 'return') { const why = reason(b, 'Say what must change'); await put(ctx, path, set, { ...d, status: 'returned', returnReason: why, steps: [] }, 'plan returned', id, why, turn.override); return { ok: true }; }
            if (act !== 'approve') throw new HttpError(400, 'Unknown action.'); sure(b, 'you checked the calendar, the rates and the cost');
            let done = false; const steps = objs(d.steps).map((y) => { if (done || str(y.status) !== 'pending') return y; done = true; return { ...y, status: 'approved', ...by(ctx), note: str(b.note).slice(0, 300) }; }), all = steps.every((y) => str(y.status) === 'approved');
            if (all) {
                const rev = Math.max(0, ...(await versionsOf(ctx.orgId, id)).map((v) => v.rev)) + 1, w = by(ctx);
                if (!(await writeDoc(`${path}/versions/${rev}`, { rev, from: str(d.from), model: model as unknown as Fields, total: n(d.amount), currency: str(d.currency), why: str(d.why), approvedBy: ctx.uid, approvedByName: w.byName, approvedAt: w.at }, { exists: false }))) throw new HttpError(409, 'Someone else decided this. Reload the page.');
                await put(ctx, path, set, { ...d, status: 'active', steps, rev, approvedAt: w.at }, 'plan approved', id, `Version ${rev}, ${fmt(n(d.amount))} ${str(d.currency)}, from ${str(d.from)}. ${str(b.note)}`, turn.override); return { ok: true, active: true };
            }
            await put(ctx, path, set, { ...d, steps }, 'approval level passed', id, str(b.note), turn.override); return { ok: true, active: false };
        }),
    ],
    // A contractor on this project and its secure link. The link is shown once, and a new one ends the one before.
    'POST /api/org/prj/labor/contractor': [
        orgRoute('org.prj.labor.contractor', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id); needEdit(x); const b = ctx.body, id = x.doc.id, act = str(b.action), all = await of(ctx.orgId, 'prj_labor_contractors', id);
            if (act === 'save') {
                const had = str(b.contractor) ? await contractorAt(ctx, id, b.contractor) : null, vendor = /^[A-Za-z0-9_-]{1,40}$/.test(str(b.vendorId)) ? await getDoc(`${root(ctx.orgId)}/vendors/${str(b.vendorId)}`) : null, email = line(b.email, 120).toLowerCase(), person = line(b.person, 80), until = str(b.until);
                if (!vendor || str(vendor.data.status) !== 'approved') throw new HttpError(400, 'Choose an approved supplier.'); if (all.some((c) => c.id !== had?.id && str(c.data.vendorId) === vendor.id)) throw new HttpError(409, 'This contractor is on the project already.'); if (person.length < 3) throw new HttpError(400, 'Enter the person who sends the attendance.'); if (!EMAIL.test(email)) throw new HttpError(400, 'Enter a valid email address.'); if (!goodDay(until) || until < today()) throw new HttpError(400, 'Enter until when the link works: today or later.');
                // The contractor enters and the project confirms. One person must not be on both sides.
                if (!solo(ctx, x.p) && (await orgUsers(ctx.orgId)).some((u) => str(u.data.email).toLowerCase() === email)) throw new HttpError(400, 'This address belongs to someone of your organization. Enter the address of the contractor.');
                const contractorId = had ? str(had.data.contractorId) : `K${Math.max(0, ...all.map((c) => n(str(c.data.contractorId).slice(1)))) + 1}`, moved = !!had && str(had.data.email) !== email, link = moved && str(had!.data.linkId) ? await getDoc(`${LINKS}/${str(had!.data.linkId)}`) : null;
                await put(ctx, coPath(ctx.orgId, `${id}__${contractorId}`), had, { ...had?.data, ...testMark(ctx, false, x.p), projectId: id, projectName: str(x.p.name), nodeId: str(x.p.nodeId), contractorId, vendorId: vendor.id, name: str(vendor.data.legalName) || str(vendor.data.tradingName) || vendor.id, person, email, until, status: str(had?.data.status) || 'active', ...(moved ? { linkId: '', sentAt: '' } : {}) }, had ? 'contractor changed' : 'contractor added', id, `${str(vendor.data.legalName)}, ${person}, ${maskEmail(email)}, until ${until}`);
                // A new address never inherits the link of the old one.
                if (link) await writeDoc(`${LINKS}/${link.id}`, { ...link.data, status: 'ended', session: null }); return { ok: true, contractor: contractorId };
            }
            const co = await contractorAt(ctx, id, b.contractor), old = str(co.data.linkId) ? await getDoc(`${LINKS}/${str(co.data.linkId)}`) : null, end = async () => { if (old) await writeDoc(`${LINKS}/${old.id}`, { ...old.data, status: 'ended', session: null }); };
            if (act === 'stop') { const why = reason(b, 'Give the reason'); await put(ctx, coPath(ctx.orgId, co.id), co, { ...co.data, status: 'stopped', linkId: '' }, 'contractor stopped', id, `${str(co.data.name)}: ${why}`); await end(); return { ok: true }; }
            if (act === 'start') { await put(ctx, coPath(ctx.orgId, co.id), co, { ...co.data, status: 'active' }, 'contractor started again', id, str(co.data.name)); return { ok: true }; }
            if (act !== 'link') throw new HttpError(400, 'Unknown action.'); if (str(co.data.status) !== 'active') throw new HttpError(409, 'This contractor is stopped.');
            const { token, id: hash } = newToken(), base = publicBase(), url = base ? `${base}#/site-attendance/${token}` : ''; if (!(await writeDoc(`${LINKS}/${hash}`, { orgId: ctx.orgId, projectId: id, contractorId: str(co.data.contractorId), status: 'active', createdBy: ctx.uid, createdAt: nowIso() }, { exists: false }))) throw new HttpError(409, 'Try again in a moment.');
            let mailed = false; await put(ctx, coPath(ctx.orgId, co.id), co, { ...co.data, linkId: hash, sentAt: nowIso() }, 'attendance link made', id, `${str(co.data.name)}, ${maskEmail(str(co.data.email))}`); await end();
            if (!isTest(x.p) && url && (await mailerReady())) try { await sendSupplierEmail(str(co.data.email), `Site attendance for ${str(x.p.name)}`, mail(`<p>Dear ${esc(str(co.data.person))},</p><p>${esc(buyer(ctx.org))} asks ${esc(str(co.data.name))} to enter every day who is on site for ${esc(str(x.p.name))}.</p><p><a href="${esc(url)}">Open site attendance</a></p><p>You need a code each time you sign in. It is sent to this address. Keep this link; it works until ${esc(str(co.data.until))}.</p>`)); mailed = true; } catch { mailed = false; }
            return { ok: true, token, url, mailed };
        }),
    ],
    // People that a contractor may bring on site.
    'POST /api/org/prj/labor/workers': [
        orgRoute('org.prj.labor.workers', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id), b = ctx.body, id = x.doc.id, act = str(b.action); if (!x.rt.edit && !x.rt.confirm) throw new HttpError(403, 'The project team decides who comes on site.');
            if (act === 'add') { const co = await contractorAt(ctx, id, b.contractor), w = await askWorker(ctx.orgId, x.doc, co, o(b.worker), by(ctx)); await record(ctx, 'org.prj.labor.worker_added', id, `${w} ${line(o(b.worker).name, 80)}, ${str(co.data.name)}`); return { ok: true, worker: w }; }
            const next = ({ allow: 'allowed', refuse: 'refused', stop: 'stopped' } as Record<string, string>)[act]; if (!next) throw new HttpError(400, 'Unknown action.'); const ids = [...new Set((Array.isArray(b.workers) ? b.workers : []).map(str))].slice(0, 200), why = act === 'allow' ? str(b.note).slice(0, 300) : reason(b, 'Give the reason'); if (!ids.length) throw new HttpError(400, 'Choose at least one person.'); if (act === 'allow') sure(b, 'these people may come on site');
            const cos = new Set<string>(); let count = 0;
            for (const w of ids) { const d = /^W\d{1,6}$/.test(w) ? await getDoc(manPath(ctx.orgId, `${id}__${w}`)) : null; if (!d) throw new HttpError(404, 'A person is not on the list any more. Reload the page.'); const s = str(d.data.status); if (act === 'stop' ? s !== 'allowed' : act === 'allow' ? s === 'allowed' : s !== 'asked') continue; if (act === 'allow' && str(o(d.data.askedBy).by) === ctx.uid && !solo(ctx, d.data)) throw new HttpError(403, `You added ${str(d.data.name)}, so someone else allows it.`); await put(ctx, manPath(ctx.orgId, d.id), d, { ...d.data, status: next, ...(act === 'stop' ? { to: str(d.data.to) && str(d.data.to) < today() ? str(d.data.to) : today() } : {}), ...(act === 'allow' && s === 'stopped' ? { to: '' } : {}) }, `worker ${next}`, id, `${str(d.data.name)}${why ? `: ${why}` : ''}`); cos.add(str(d.data.contractorId)); count++; }
            for (const c of cos) await countWaiting(ctx.orgId, id, c); return { ok: true, count };
        }),
    ],
    // Attendance entered by the project for a contractor that could not. Someone else confirms it.
    'POST /api/org/prj/labor/day': [
        orgRoute('org.prj.labor.day', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id), b = ctx.body; if (!x.rt.edit && !x.rt.confirm) throw new HttpError(403, 'The project team does this.'); const co = await contractorAt(ctx, x.doc.id, b.contractor), why = reason(b, 'Say why the project enters this day'), r = await saveDay(ctx.orgId, x.doc, co, { date: str(b.date), rows: b.rows, send: b.send !== false, who: by(ctx), note: why, late: true });
            await record(ctx, 'org.prj.labor.day_entered', x.doc.id, `${str(co.data.name)}, ${str(b.date)}, ${r.people} present: ${why}`); return { ok: true, ...r };
        }),
    ],
    'POST /api/org/prj/labor/decide': [
        orgRoute('org.prj.labor.decide', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id), b = ctx.body, act = str(b.action), ids = [...new Set((Array.isArray(b.sheets) ? b.sheets : []).map(str))].slice(0, 60); if (!x.rt.confirm) throw new HttpError(403, 'The project manager or whoever confirms attendance does this.');
            if (!['confirm', 'return', 'reopen'].includes(act)) throw new HttpError(400, 'Unknown action.'); if (!ids.length) throw new HttpError(400, 'Choose at least one day.'); const why = act === 'confirm' ? str(b.note).slice(0, 300) : reason(b, act === 'return' ? 'Say what must change' : 'Give the reason'); if (act === 'confirm') sure(b, 'these people were on site');
            const docs = await Promise.all(ids.map((s) => (s.startsWith(`${x.doc.id}__`) && /^[A-Z0-9_]+__K\d+__\d{4}-\d{2}-\d{2}$/.test(s) ? getDoc(dayPath(ctx.orgId, s)) : null)));
            for (const d of docs) { if (!d) throw new HttpError(404, 'A day is not there any more. Reload the page.'); if (str(d.data.status) !== (act === 'reopen' ? 'confirmed' : 'sent')) throw new HttpError(409, `${str(d.data.contractorName)}, ${str(d.data.date)}: this day was decided already. Reload the page.`); if (act === 'confirm' && str(o(d.data.enteredBy).by) === ctx.uid) { if (!solo(ctx, d.data)) throw new HttpError(403, `You entered ${str(d.data.date)}, so someone else confirms it.`); bypass(ctx, 'prj.labor.confirm_own'); } }
            for (const d of docs) { await put(ctx, dayPath(ctx.orgId, d!.id), d, { ...d!.data, status: act === 'confirm' ? 'confirmed' : 'returned', returnReason: act === 'confirm' ? '' : why, decided: by(ctx) }, act === 'confirm' ? 'day confirmed' : act === 'return' ? 'day returned' : 'day opened again', x.doc.id, `${str(d!.data.contractorName)}, ${str(d!.data.date)}${why ? `: ${why}` : ''}`, !!ctx.bypassed?.length);
                const co = act === 'confirm' || isTest(x.p) ? null : await getDoc(coPath(ctx.orgId, `${x.doc.id}__${str(d!.data.contractorId)}`)); if (co && str(co.data.status) === 'active' && (await mailerReady())) try { await sendSupplierEmail(str(co.data.email), `Please correct the attendance of ${str(d!.data.date)}`, mail(`<p>Dear ${esc(str(co.data.person))},</p><p>${esc(buyer(ctx.org))} returned the attendance of ${esc(str(d!.data.date))} for ${esc(str(x.p.name))}.</p><p>${esc(why)}</p><p>Open your attendance link, correct the day and send it again.</p>`)); } catch { /* the day shows as returned on the page of the contractor */ } }
            return { ok: true, count: docs.length };
        }),
    ],
};
