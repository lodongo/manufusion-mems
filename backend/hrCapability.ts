import { randomUUID } from 'node:crypto';
import { HttpError, commitChecked, fieldEq, getDoc, isObj, listDocs, nowIso, rateLimit, runQuery, str, type Doc, type Fields } from './core';
import { hasPerm, orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { withLock } from './finCore';
import { bypass } from './testModeCore';
import { hrSiteOf, managedRoots, underManagedRoot } from './hrHierarchy';
import { managerFor } from './hrEmployeeRoutes';
import { resolveRoleReportingManager } from './hrManagerResolver';
import { currentHrRules } from './hrRulesRoutes';
import { hrVisibleTabs, type HrScope } from './hrPrivacyRules';
import { hrAudit, hrAuditRead } from './hrAudit';
import { cascadeFor, guideFor, orgRoles, profilesOf, shown, standing } from './hrRoleCatalog';
import { skillBook } from './hrRoleVersions';
import { jobInputs, setupPath } from './hrPerformance';
import { EVERY, METHODS, MONTHS, NO_REVIEW, addMonths, carry, cleanAnswers, frameOf, isDay, kpiScore, latestOf, monthsOf, openUnits, scoreOf, type Answers, type Frame, type KpiResult, type Note, type Period, type PeriodState, type Review } from '../src/shared/capability';
import { maturityFrameKpis } from './maturityPersonal';
import { SECTION_NO } from '../src/shared/roleProfile';
import { unpackSkills } from '../src/shared/roleSkills';

// ---------------------------------------------------------------------------
// Capability assessment and performance review of one person.
//
//   organizations/{org}/hr_capability/{uid}                        the cycle that runs: assessor, month, state and latest score
//   organizations/{org}/hr_capability/{uid}/frames/{NNN}           what the person is assessed on, frozen
//   organizations/{org}/hr_capability/{uid}/periods/{CC}-{MM}      answers, KPI results and review of one period
//   organizations/{org}/hr_development_actions/{id}                actions agreed in a review, with owner and date
//
// The employee answers first and sends it. The assessor, the line manager or the person that HR named, confirms or
// corrects and closes the review. The employee signs or disagrees. Nobody confirms their own answers. Every step is
// audited, and a closed review changes only when HR reopens it with a reason.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const root = (org: string, uid: string) => `organizations/${org}/hr_capability/${uid}`;
const ACTIONS = (org: string) => `organizations/${org}/hr_development_actions`;
const json = <T,>(v: unknown, d: T): T => { const s = str(v); if (!s) return d; try { return JSON.parse(s) as T; } catch { throw new HttpError(500, 'This assessment could not be read.'); } };
const say = (d: Obj) => [str(d.firstName), str(d.lastName)].filter(Boolean).join(' ') || str(d.email), today = () => nowIso().slice(0, 10), text = (v: unknown, n = 2000) => str(v).trim().slice(0, n);
const reason = (v: unknown) => { const t = text(v, 500); if (t.length < 10) throw new HttpError(400, 'Give the reason, at least 10 characters.'); return t; };
const may = (ctx: OrgContext, p: string) => ctx.role === 'org_super_admin' || hasPerm(ctx.permissions, p);
const mainJobs = (d: Obj) => Array.from(new Set(list(d.assignments).filter((a) => str(a.type) === 'primary').map((a) => str(a.positionCode)).filter(Boolean)));
const placesOf = (d: Obj) => list(d.assignments).filter((a) => str(a.type) === 'primary').map((a) => str(a.nodeId)).filter(Boolean);

interface House { nodes: Map<string, Obj>; positions: Map<string, Obj>; users: Array<{ id: string; data: Obj }> }
async function house(org: string): Promise<House> { const [n, p, u] = await Promise.all([listDocs(`organizations/${org}/structure`), listDocs(`organizations/${org}/positions`), runQuery({ from: [{ collectionId: 'users' }], where: fieldEq('orgId', org) })]); return { nodes: new Map(n.map((d) => [d.id, d.data])), positions: new Map(p.map((d) => [d.id, d.data])), users: u }; }
/** The assessor: the person that HR named, else the holder of the role that this job role reports to, else the manager of the unit. */
async function assessorOf(ctx: OrgContext, uid: string, person: Obj, h: House, named: string): Promise<string> {
    const active = (id: string) => id && id !== uid && h.users.some((u) => u.id === id && str(u.data.status) !== 'disabled'); if (active(named)) return named;
    const r = resolveRoleReportingManager(uid, person, h.nodes, h.positions, h.users); if (active(r.uid)) return r.uid; const m = await managerFor(ctx, person, h.nodes, h.users); return active(m) ? m : '';
}
/** The manager of a person, for modules that ask for a decision about them. Empty when there is none. */
export async function managerOfPerson(orgId: string, uid: string): Promise<string> { const person = await getDoc(`users/${uid}`); if (!person || str(person.data.orgId) !== orgId) return ''; return assessorOf({ orgId } as OrgContext, uid, person.data, await house(orgId), ''); }
interface Access { uid: string; person: Doc; scope: HrScope; assessor: string; assessorName: string; self: boolean; rate: boolean; manage: boolean; house: House; main: Doc | null }
async function access(ctx: OrgContext, tab: 'capability' | 'roles', target = str(ctx.body.uid) || ctx.uid): Promise<Access> {
    if (!/^[\w-]{1,128}$/.test(target)) throw new HttpError(400, 'Choose an employee.');
    const person = target === ctx.uid ? ctx.me : await getDoc(`users/${target}`); if (!person || str(person.data.orgId) !== ctx.orgId || str(person.data.status) === 'disabled') throw new HttpError(404, 'Employee not found.');
    const [h, main, rules] = await Promise.all([house(ctx.orgId), getDoc(root(ctx.orgId, target)), currentHrRules(ctx.orgId)]), self = target === ctx.uid, chief = ctx.role === 'org_super_admin', assessor = await assessorOf(ctx, target, person.data, h, str(main?.data.named)), mine = placesOf(ctx.me.data), theirs = placesOf(person.data);
    const manager = assessor === ctx.uid || (await assessorOf(ctx, target, person.data, h, '')) === ctx.uid || (await managerFor(ctx, person.data, h.nodes, h.users)) === ctx.uid || (rules.managerIndirectReports && hasPerm(ctx.directPermissions, 'HRM.manager.hierarchy.read') && theirs.some((n) => underManagedRoot(n, managedRoots(ctx.uid, mine, h.nodes), h.nodes)));
    const sites = new Set(mine.map((n) => hrSiteOf(n, h.nodes)).filter(Boolean)), hr = hasPerm(ctx.directPermissions, 'HRM.employee.site.read') && theirs.some((n) => sites.has(hrSiteOf(n, h.nodes)));
    if (!self && !chief && !manager && !hr) throw new HttpError(403, 'This employee is outside your area.');
    const scope: HrScope = chief ? 'superadmin' : self ? 'self' : manager ? 'manager' : 'hr'; if (assessor !== ctx.uid && !hrVisibleTabs(scope, rules).includes(tab)) throw new HttpError(403, 'Your access rules do not show this part of the record.');
    await hrAuditRead(ctx, tab, target, scope); const a = h.users.find((u) => u.id === assessor);
    return { uid: target, person, scope, assessor, assessorName: a ? say(a.data) : '', self, rate: !self ? assessor === ctx.uid || (chief && ctx.testMode === true) : ctx.testMode === true && chief, manage: (chief || (hr && may(ctx, 'HRM.capability.manage'))) && (!self || ctx.testMode === true), house: h, main };
}
const pid = (cycle: number, month: number) => `${String(cycle).padStart(2, '0')}-${String(month).padStart(2, '0')}`, fid = (n: number) => String(n).padStart(3, '0');
interface Stored extends Period { cycle: number; frame: number }
const readPeriod = (d: Doc): Stored => ({ cycle: Number(d.data.cycle) || 1, frame: Number(d.data.frame) || 1, month: Number(d.data.month) || 0, state: (str(d.data.state) || 'open') as PeriodState, self: json<Answers>(d.data.self, {}), rater: json<Answers>(d.data.rater, {}), notes: json<Record<string, Note>>(d.data.notes, {}), kpis: json<Record<string, KpiResult>>(d.data.kpis, {}), review: json<Review>(d.data.review, NO_REVIEW), selfAt: str(d.data.selfAt), raterAt: str(d.data.raterAt), raterName: str(d.data.raterName), signedAt: str(d.data.signedAt), signNote: str(d.data.signNote), reopened: str(d.data.reopened) });
const packPeriod = (p: Stored): Fields => ({ cycle: p.cycle, frame: p.frame, month: p.month, state: p.state, self: JSON.stringify(p.self), rater: JSON.stringify(p.rater), notes: JSON.stringify(p.notes), kpis: JSON.stringify(p.kpis), review: JSON.stringify(p.review), selfAt: p.selfAt, raterAt: p.raterAt, raterName: p.raterName, signedAt: p.signedAt, signNote: p.signNote, reopened: p.reopened, updatedAt: nowIso() } as unknown as Fields);
const blank = (cycle: number, frame: number, month: number, from?: Stored): Stored => { const last = from ? (from.raterAt ? from.rater : from.self) : {}; return { cycle, frame, month, state: 'open', self: last, rater: from?.rater ?? {}, notes: {}, kpis: {}, review: NO_REVIEW, selfAt: '', raterAt: '', raterName: '', signedAt: '', signNote: '', reopened: '' }; };
async function frameDoc(org: string, uid: string, n: number): Promise<Frame> { const d = await getDoc(`${root(org, uid)}/frames/${fid(n)}`); if (!d) throw new HttpError(500, 'This assessment could not be read.'); return json<Frame>(d.data.frame, { roles: [], units: [], kpis: [], target: 85, every: 1 }); }
/** The frame that the person would have today. */
async function freshFrame(org: string, person: Obj): Promise<Frame> {
    const codes = mainJobs(person); if (!codes.length) throw new HttpError(409, 'This employee has no job role yet.'); const { jobs, lib } = await jobInputs(org, codes); if (!jobs.some((j) => j.roles.length)) throw new HttpError(409, 'The job role has no universal role yet. An administrator places it under Universal roles.'); return frameOf(lib, jobs.filter((j) => j.roles.length));
}
/** Fields of the main record that lists and to-dos read. */
function summary(frame: Frame, periods: Stored[], was: Obj): Obj {
    const l = latestOf(frame, periods), k = kpiScore(frame, [...periods].sort((a, b) => b.month - a.month).find((p) => Object.values(p.kpis).some((x) => x.actual !== null || x.self !== null))?.kpis ?? {});
    return { ...was, percent: l.score.percent, confirmed: l.confirmed, latestMonth: l.month, ok: l.score.ok, criteria: l.score.n, unitsDone: l.score.unitsDone, units: l.score.units.length, gates: l.score.gates, competent: l.confirmed && l.score.competent, unitScores: JSON.stringify(l.score.units.map((u) => ({ k: u.k, name: u.name, ok: u.ok, n: u.n, gate: u.gate, due: u.due }))), kpiPercent: k.percent, kpiGreen: k.green, kpiAmber: k.amber, kpiRed: k.red };
}
const trendWith = (was: unknown, month: number, self: number, rater: number | null) => JSON.stringify([...json<Array<{ month: number; self: number; rater: number | null }>>(was, []).filter((x) => x.month !== month), { month, self, rater }].sort((a, b) => a.month - b.month));
/** Adds the KPIs of the maturity roles that a person holds now. An open period shows the figures of today; a closed one keeps its own. */
async function withMaturity(org: string, uid: string, frame: Frame, list: Stored[]): Promise<{ frame: Frame; list: Stored[] }> {
    const extra = await maturityFrameKpis(org, uid, today()).catch((e) => { console.warn('Maturity KPIs are missing in this review', e); return { kpis: [], results: {} }; }), past = list.flatMap((p) => Object.keys(p.kpis)).filter((k) => k.startsWith('KPI-MAT-')); if (!extra.kpis.length && !past.length) return { frame, list };
    return { frame: { ...frame, kpis: [...frame.kpis, ...extra.kpis] }, list: list.map((p) => (['open', 'submitted'].includes(p.state) ? { ...p, kpis: { ...p.kpis, ...extra.results } } : p)) };
}
async function current(org: string, x: Access): Promise<{ main: Doc; frame: Frame; period: Stored; doc: Doc; all: Stored[]; cycle: number }> {
    const main = await getDoc(root(org, x.uid)); if (!main || str(main.data.status) !== 'running') throw new HttpError(409, 'No assessment runs. Start one first.');
    const cycle = Number(main.data.cycle), docs = await listDocs(`${root(org, x.uid)}/periods`), doc = docs.find((d) => d.id === pid(cycle, Number(main.data.month))), n = Number(main.data.frame); if (!doc) throw new HttpError(500, 'This assessment could not be read.');
    const plain = await frameDoc(org, x.uid, n), { frame, list: all } = await withMaturity(org, x.uid, plain, await toFrame(org, x.uid, plain, n, docs.map(readPeriod).filter((p) => p.cycle === cycle))); return { main, frame, doc, cycle, all, period: all.find((p) => p.month === Number(main.data.month))! };
}
/** Answers given on an earlier version of the frame, moved to the present one. The stored record stays as it was. */
async function toFrame(org: string, uid: string, frame: Frame, n: number, l: Stored[]): Promise<Stored[]> {
    const old = new Map<number, Frame>(); for (const p of l) if (p.frame !== n && !old.has(p.frame)) old.set(p.frame, await frameDoc(org, uid, p.frame)); return l.map((p) => { const f = old.get(p.frame); return f ? { ...p, frame: n, self: carry(f, frame, p.self), rater: carry(f, frame, p.rater) } : p; });
}
async function put(ctx: OrgContext, x: Access, main: Doc | null, data: Obj, writes: Array<{ path: string; data: Fields; precondition: { exists?: boolean; updateTime?: string } }>, action: string, what: string): Promise<void> {
    const ok = await commitChecked([{ path: root(ctx.orgId, x.uid), data: { ...data, updatedAt: nowIso() } as Fields, precondition: main ? { updateTime: main.updateTime! } : { exists: false } }, ...writes]); if (!ok) throw new HttpError(409, 'Someone else changed this at the same time. Open it again.');
    await record(ctx, `org.hr.capability.${action}`, say(x.person.data) || x.uid, what.slice(0, 900));
}
const own = (d: Doc) => ({ updateTime: d.updateTime! });
const actionOut = (d: Doc, me: string) => ({ id: d.id, mine: str(d.data.by) === me, unit: str(d.data.unit), duty: str(d.data.duty), title: str(d.data.title), action: str(d.data.action), start: str(d.data.start), due: str(d.data.due), status: str(d.data.status), result: str(d.data.result), closedAt: str(d.data.closedAt), byName: str(d.data.byName), returned: str(d.data.returned) });
const actionsOf = async (org: string, uid: string, me: string) => (await runQuery({ from: [{ collectionId: 'hr_development_actions' }], where: fieldEq('uid', uid) }, `organizations/${org}`)).map((d) => actionOut(d, me)).sort((a, b) => a.due.localeCompare(b.due));
const outMain = (d: Obj) => ({ cycle: Number(d.cycle) || 0, start: str(d.start), every: Number(d.every) || 1, month: Number(d.month) || 0, state: str(d.state), status: str(d.status), due: str(d.due), target: Number(d.target) || 85, percent: Number(d.percent) || 0, confirmed: d.confirmed === true, latestMonth: Number(d.latestMonth) || 0, ok: Number(d.ok) || 0, criteria: Number(d.criteria) || 0, unitsDone: Number(d.unitsDone) || 0, units: Number(d.units) || 0, gates: d.gates === true, competent: d.competent === true, unitScores: json<Array<{ k: string; name: string; ok: number; n: number; gate: boolean; due: number }>>(d.unitScores, []), kpiPercent: typeof d.kpiPercent === 'number' ? d.kpiPercent : null, kpiGreen: Number(d.kpiGreen) || 0, kpiAmber: Number(d.kpiAmber) || 0, kpiRed: Number(d.kpiRed) || 0, trend: json<Array<{ month: number; self: number; rater: number | null }>>(d.trend, []) });
async function whole(ctx: OrgContext, x: Access) {
    const jobs = mainJobs(x.person.data), number = str(x.person.data.employeeNumber), base = { person: { uid: x.uid, name: say(x.person.data), number, jobs: jobs.map((c) => str(x.house.positions.get(c)?.title) || c), places: placesOf(x.person.data).map((n) => str(x.house.nodes.get(n)?.name) || n) }, assessor: { uid: x.assessor, name: x.assessorName, named: !!str(x.main?.data.named) && str(x.main?.data.named) === x.assessor }, may: { self: x.self, rate: x.rate, manage: x.manage }, today: today(), actions: await actionsOf(ctx.orgId, x.uid, ctx.uid) };
    if (!x.main || !Number(x.main.data.cycle)) return { ...base, main: null, frame: null, periods: [], cycles: 0, renew: false };
    const n = Number(x.main.data.frame), cycle = Number(x.main.data.cycle), [plain, docs] = await Promise.all([frameDoc(ctx.orgId, x.uid, n), listDocs(`${root(ctx.orgId, x.uid)}/periods`)]), all = docs.map(readPeriod), { frame, list } = await withMaturity(ctx.orgId, x.uid, plain, await toFrame(ctx.orgId, x.uid, plain, n, all.filter((p) => p.cycle === cycle))), periods = list.sort((a, b) => a.month - b.month);
    // The assessor sees the self-assessment when it was sent, and the employee sees a review when it was closed.
    const hidden = (p: Stored): Stored => ({ ...p, ...(!x.self && p.state === 'open' && !(x.rate && ctx.testMode) ? { self: {}, notes: {}, kpis: {} } : {}), ...(x.self && !x.rate && ['open', 'submitted'].includes(p.state) ? { rater: p.state === 'open' ? p.rater : {}, notes: Object.fromEntries(Object.entries(p.notes).map(([k, v]) => [k, { ...v, rater: undefined }])), kpis: Object.fromEntries(Object.entries(p.kpis).map(([k, v]) => [k, { ...v, actual: null }])), review: { ...NO_REVIEW, comment: p.review.comment } } : {}) });
    const versions = (await Promise.all(jobs.map((c) => getDoc(setupPath(ctx.orgId, c))))).map((d) => str(d?.data.approvedAt)), renew = JSON.stringify(jobs) !== JSON.stringify(Array.from(new Set(frame.roles.map((r) => r.job)))) || versions.some((v) => v > str(x.main!.data.framedAt));
    return { ...base, main: outMain(x.main.data), frame, periods: periods.map(hidden), cycles: Math.max(...all.map((p) => p.cycle), 1), renew: renew && str(x.main.data.status) === 'running' };
}
const number = (v: unknown): number | null => { if (v === null || v === undefined || v === '') return null; const n = Number(v); if (!Number.isFinite(n) || Math.abs(n) > 1e12) throw new HttpError(400, 'Give KPI results as numbers.'); return Math.round(n * 1000) / 1000; };
const early = (due: string) => today() < new Date(Date.parse(due) - 7 * 86_400_000).toISOString().slice(0, 10);
const locked = <T,>(ctx: OrgContext, uid: string, fn: () => Promise<T>) => withLock(ctx.orgId, `hr-capability-${uid}`, fn);

export const hrCapabilityRoutes = {
    // The assessment of one person: what is adopted, every period, KPI results and actions.
    'POST /api/org/hr/capability/view': [orgRoute('org.hr.capability.view', 'HRM.shell.view', async (ctx) => whole(ctx, await access(ctx, 'capability')))],
    // The same for the Excel report. The download is on record.
    'POST /api/org/hr/capability/report': [
        orgRoute('org.hr.capability.report', 'HRM.shell.view', async (ctx) => {
            await rateLimit('hr-capability-report', ctx.uid, 60, 3600); const x = await access(ctx, 'capability'), v = await whole(ctx, x); if (!v.main) throw new HttpError(409, 'There is no assessment to report yet.');
            await hrAudit(ctx, 'capability.report', { type: 'employee', id: x.uid }, `cycle=${v.main.cycle} month=${v.main.month}`); return { ...v, organization: str(ctx.org.data.name), skills: await skillsOf(ctx, x) };
        }),
    ],
    // Everybody whose assessment the reader may see, with the latest score.
    'POST /api/org/hr/capability/list': [
        orgRoute('org.hr.capability.list', 'HRM.shell.view', async (ctx) => {
            const [h, docs, rules, actions] = await Promise.all([house(ctx.orgId), listDocs(`organizations/${ctx.orgId}/hr_capability`), currentHrRules(ctx.orgId), listDocs(ACTIONS(ctx.orgId))]), at = new Map(docs.map((d) => [d.id, d])), chief = ctx.role === 'org_super_admin', mine = placesOf(ctx.me.data), sites = new Set(mine.map((n) => hrSiteOf(n, h.nodes)).filter(Boolean)), hr = hasPerm(ctx.directPermissions, 'HRM.employee.site.read') && hrVisibleTabs('hr', rules).includes('capability'), lead = hrVisibleTabs('manager', rules).includes('capability'), roots = rules.managerIndirectReports && hasPerm(ctx.directPermissions, 'HRM.manager.hierarchy.read') ? managedRoots(ctx.uid, mine, h.nodes) : new Set<string>(), names = new Map(h.users.map((u) => [u.id, say(u.data)]));
            const rows = (await Promise.all(h.users.filter((u) => !['disabled', 'deleted'].includes(str(u.data.status)) && str(u.data.role) !== 'applicant').map(async (u) => {
                const d = at.get(u.id), assessor = await assessorOf(ctx, u.id, u.data, h, str(d?.data.named)), theirs = placesOf(u.data), rater = assessor === ctx.uid, seen = chief || u.id === ctx.uid || rater || (hr && theirs.some((n) => sites.has(hrSiteOf(n, h.nodes)))) || (lead && ((await assessorOf(ctx, u.id, u.data, h, '')) === ctx.uid || (await managerFor(ctx, u.data, h.nodes, h.users)) === ctx.uid || theirs.some((n) => underManagedRoot(n, roots, h.nodes)))); if (!seen) return null;
                const open = actions.filter((a) => str(a.data.uid) === u.id && ['open', 'done'].includes(str(a.data.status))), jobs = mainJobs(u.data); return { uid: u.id, name: say(u.data), number: str(u.data.employeeNumber), job: jobs.map((c) => str(h.positions.get(c)?.title) || c).join(', '), placed: jobs.some((c) => Array.isArray(h.positions.get(c)?.standardRoles) && (h.positions.get(c)!.standardRoles as unknown[]).length > 0), place: theirs.map((n) => str(h.nodes.get(n)?.name) || n).join(', '), assessor: names.get(assessor) ?? '', mine: rater, me: u.id === ctx.uid, main: d && Number(d.data.cycle) ? outMain(d.data) : null, actions: open.length, late: open.filter((a) => str(a.data.due) < today()).length };
            }))).filter((r) => r !== null);
            await hrAudit(ctx, 'read.capability_list', { type: 'directory', id: ctx.uid }, `rows=${rows.length}`); return { rows, today: today(), can: { manage: may(ctx, 'HRM.capability.manage'), setup: may(ctx, 'HRM.performance.manage') || may(ctx, 'HRM.performance.approve') } };
        }),
    ],
    'POST /api/org/hr/capability/start': [
        orgRoute('org.hr.capability.start', 'HRM.shell.view', async (ctx) => {
            const x = await access(ctx, 'capability'); if (!x.self && !x.rate && !x.manage) throw new HttpError(403, 'The employee, the assessor or HR starts an assessment.'); if (!x.assessor) throw new HttpError(409, 'There is no assessor yet. HR names one, or the job role gets a reporting line.');
            const start = str(ctx.body.start) || today(); if (!isDay(start) || start < addMonths(today(), -MONTHS) || start > addMonths(today(), 1)) throw new HttpError(400, 'Choose a start date in the last 12 months or the next month.');
            return locked(ctx, x.uid, async () => {
                const main = await getDoc(root(ctx.orgId, x.uid)); if (str(main?.data.status) === 'running') throw new HttpError(409, 'An assessment runs already.');
                const frame = await freshFrame(ctx.orgId, x.person.data), every = Number(ctx.body.every) || frame.every; if (!EVERY[every]) throw new HttpError(400, 'Choose how often the person is reviewed.');
                const cycle = (Number(main?.data.cycle) || 0) + 1, n = (Number(main?.data.frame) || 0) + 1; let prior: Stored | undefined; if (main && cycle > 1) { const f = Number(main.data.frame), docs = (await listDocs(`${root(ctx.orgId, x.uid)}/periods`)).map(readPeriod).filter((p) => p.cycle === cycle - 1).sort((a, b) => b.month - a.month); if (docs[0]) { const from = await frameDoc(ctx.orgId, x.uid, docs[0].frame || f); prior = { ...docs[0], self: carry(from, frame, docs[0].self), rater: carry(from, frame, docs[0].rater) }; } }
                const first = blank(cycle, n, 0, prior);
                await put(ctx, x, main, summary({ ...frame, every }, [first], { uid: x.uid, name: say(x.person.data), named: str(main?.data.named), assessorUid: x.assessor, cycle, start, every, target: frame.target, frame: n, framedAt: nowIso(), month: 0, state: 'open', status: 'running', due: start, trend: '[]', stamp: nowIso(), startedBy: ctx.uid }), [{ path: `${root(ctx.orgId, x.uid)}/frames/${fid(n)}`, data: { frame: JSON.stringify({ ...frame, every }), at: nowIso(), by: ctx.uid }, precondition: { exists: false } }, { path: `${root(ctx.orgId, x.uid)}/periods/${pid(cycle, 0)}`, data: packPeriod(first), precondition: { exists: false } }], 'start', `Cycle ${cycle} from ${start}, ${EVERY[every].toLowerCase()}, ${scoreOf(frame, {}).n} criteria, assessor ${x.assessorName}`);
                return { ok: true };
            });
        }),
    ],
    // Saves what one side has answered. Only what is sent changes.
    'POST /api/org/hr/capability/save': [
        orgRoute('org.hr.capability.save', 'HRM.shell.view', async (ctx) => {
            await rateLimit('hr-capability', ctx.uid, 1200, 3600); const x = await access(ctx, 'capability'), side = str(ctx.body.side) === 'rater' ? 'rater' : 'self'; if (side === 'self' ? !x.self : !x.rate) throw new HttpError(403, side === 'self' ? 'Only the employee answers the self-assessment.' : 'Only the assessor confirms the answers.');
            return locked(ctx, x.uid, async () => {
                const c = await current(ctx.orgId, x), p = c.period; if (Number(ctx.body.month) !== p.month) throw new HttpError(409, 'This review has moved on. Open it again.'); if (p.state !== (side === 'self' ? 'open' : 'submitted')) throw new HttpError(409, side === 'self' ? 'You have sent this assessment. The assessor has it now.' : 'The employee has not sent the self-assessment yet.');
                let a: Answers; try { a = cleanAnswers(ctx.body.answers, c.frame); } catch (e) { throw new HttpError(400, (e as Error).message); } const duties = new Set(c.frame.units.flatMap((u) => u.duties.map((d) => d.code))), kpis = new Set(c.frame.kpis.map((k) => k.code)), notes = { ...p.notes }, results = { ...p.kpis };
                for (const [k, v] of Object.entries(o(ctx.body.notes))) { if (!duties.has(k)) throw new HttpError(400, 'A note does not fit this assessment.'); const m = o(v), n = { ...notes[k] }; if (m.text !== undefined) n[side] = text(m.text); if (m.method !== undefined && side === 'rater') { if (!Object.prototype.hasOwnProperty.call(METHODS, str(m.method))) throw new HttpError(400, 'Choose the assessment method.'); n.method = str(m.method); } notes[k] = n; }
                for (const [k, v] of Object.entries(o(ctx.body.kpis))) { if (!kpis.has(k)) throw new HttpError(400, 'A KPI does not fit this assessment.'); if (k.startsWith('KPI-MAT-')) throw new HttpError(400, 'MEMS fills in this KPI from the maturity records.'); const m = o(v), was = results[k] ?? { self: null, actual: null, note: '' }; results[k] = side === 'self' ? { ...was, self: number(m.value), note: m.note === undefined ? was.note : text(m.note, 500) } : { ...was, actual: number(m.value), note: m.note === undefined ? was.note : text(m.note, 500) }; }
                const r = o(ctx.body.review), review = side === 'self' ? { ...p.review, ...(r.comment !== undefined ? { comment: text(r.comment) } : {}) } : { ...p.review, ...Object.fromEntries((['strengths', 'gaps', 'agreed'] as const).filter((k) => r[k] !== undefined).map((k) => [k, text(r[k])])) }, next: Stored = { ...p, [side]: { ...p[side], ...a }, notes, kpis: results, review };
                const ok = await commitChecked([{ path: `${root(ctx.orgId, x.uid)}/periods/${c.doc.id}`, data: packPeriod(next), precondition: own(c.doc) }, ...(side === 'self' ? [{ path: root(ctx.orgId, x.uid), data: { ...summary(c.frame, c.all.map((q) => (q.month === p.month ? next : q)), c.main.data), updatedAt: nowIso() } as Fields, precondition: own(c.main) }] : [])]); if (!ok) throw new HttpError(409, 'Someone else changed this at the same time. Open it again.');
                await hrAudit(ctx, 'capability.answers', { type: 'employee', id: x.uid }, `side=${side} month=${p.month} outcomes=${Object.keys(a).length} notes=${Object.keys(o(ctx.body.notes)).length} kpis=${Object.keys(o(ctx.body.kpis)).length}`); return { ok: true, savedAt: nowIso(), percent: scoreOf(c.frame, next[side]).percent };
            });
        }),
    ],
    'POST /api/org/hr/capability/submit': [
        orgRoute('org.hr.capability.submit', 'HRM.shell.view', async (ctx) => {
            const x = await access(ctx, 'capability'), take = !x.self && x.rate; if (!x.self && !take) throw new HttpError(403, 'Only the employee sends the self-assessment.');
            return locked(ctx, x.uid, async () => {
                const c = await current(ctx.orgId, x), p = c.period; if (p.state !== 'open') throw new HttpError(409, 'This assessment was sent already.');
                if (early(str(c.main.data.due)) && !bypass(ctx, 'org.hr.capability.early')) throw new HttpError(409, `This review opens for sending one week before ${str(c.main.data.due)}.`);
                // An assessor may go on alone only when the date of the review has passed by a week.
                if (take) { if (today() <= new Date(Date.parse(str(c.main.data.due)) + 7 * 86_400_000).toISOString().slice(0, 10) && !bypass(ctx, 'org.hr.capability.take')) throw new HttpError(409, 'The employee still has time. You can review without a self-assessment one week after the date.'); reason(ctx.body.note); }
                else { const left = scoreOf(c.frame, p.self).units.filter((u) => u.due <= p.month && u.ok + u.no < u.n); if (left.length) throw new HttpError(400, `Answer every criterion of ${left.map((u) => u.name).join(', ')} first.`); if (!Object.keys(p.self).length) throw new HttpError(400, 'Answer at least one responsibility first.'); }
                const next: Stored = { ...p, state: 'submitted', selfAt: nowIso(), ...(take ? { reopened: `Reviewed without a self-assessment: ${reason(ctx.body.note)}` } : {}) }; await put(ctx, x, c.main, { ...c.main.data, state: 'submitted', stamp: nowIso(), assessorUid: x.assessor, trend: trendWith(c.main.data.trend, p.month, scoreOf(c.frame, p.self).percent, null) }, [{ path: `${root(ctx.orgId, x.uid)}/periods/${c.doc.id}`, data: packPeriod(next), precondition: own(c.doc) }], 'submit', `Month ${p.month}: self-assessment ${scoreOf(c.frame, p.self).percent}%${take ? `, taken over by the assessor. ${reason(ctx.body.note)}` : ''}`); return { ok: true };
            });
        }),
    ],
    // The assessor closes the review. From here the confirmed answers count.
    'POST /api/org/hr/capability/close': [
        orgRoute('org.hr.capability.close', 'HRM.shell.view', async (ctx) => {
            const x = await access(ctx, 'capability'); if (!x.rate) throw new HttpError(403, 'Only the assessor closes a review.'); if (x.self) bypass(ctx, 'org.hr.capability.own_review');
            return locked(ctx, x.uid, async () => {
                const c = await current(ctx.orgId, x), p = c.period; if (p.state !== 'submitted') throw new HttpError(409, 'This review is not with the assessor.'); const left = openUnits(c.frame, p); if (left.length) throw new HttpError(400, `Confirm every criterion of ${left.map((u) => u.name).join(', ')} first.`); if (!Object.values(p.rater).some((s) => /[01]/.test(s))) throw new HttpError(400, 'Confirm at least one responsibility first.'); if (p.review.agreed.length < 10) throw new HttpError(400, 'Write what you agreed, at least 10 characters.');
                const next: Stored = { ...p, state: 'reviewed', raterAt: nowIso(), raterName: say(ctx.me.data) }, s = scoreOf(c.frame, next.rater); await put(ctx, x, c.main, summary(c.frame, c.all.map((q) => (q.month === p.month ? next : q)), { ...c.main.data, state: 'reviewed', stamp: nowIso(), trend: trendWith(c.main.data.trend, p.month, scoreOf(c.frame, p.self).percent, s.percent), ...(p.month === 0 ? { baseline: s.percent } : {}) }), [{ path: `${root(ctx.orgId, x.uid)}/periods/${c.doc.id}`, data: packPeriod(next), precondition: own(c.doc) }], 'close', `Month ${p.month}: confirmed ${s.percent}%, ${s.unitsDone} of ${s.units.length} units competent`); return { ok: true };
            });
        }),
    ],
    // The employee signs, and the next period opens, or disagrees, and the assessor looks again.
    'POST /api/org/hr/capability/sign': [
        orgRoute('org.hr.capability.sign', 'HRM.shell.view', async (ctx) => {
            const x = await access(ctx, 'capability'); if (!x.self) throw new HttpError(403, 'Only the employee signs the review.');
            return locked(ctx, x.uid, async () => {
                const c = await current(ctx.orgId, x), p = c.period, yes = ctx.body.agree !== false; if (p.state !== 'reviewed') throw new HttpError(409, 'There is nothing to sign now.'); const note = yes ? text(ctx.body.note, 1000) : reason(ctx.body.note), path = `${root(ctx.orgId, x.uid)}/periods/`;
                if (!yes) { const back: Stored = { ...p, state: 'submitted', reopened: `${say(ctx.me.data)}: ${note}`, raterAt: '' }; await put(ctx, x, c.main, summary(c.frame, c.all.map((q) => (q.month === p.month ? back : q)), { ...c.main.data, state: 'submitted', stamp: nowIso() }), [{ path: path + c.doc.id, data: packPeriod(back), precondition: own(c.doc) }], 'disagree', `Month ${p.month}: ${note}`); return { ok: true }; }
                const done: Stored = { ...p, state: 'signed', signedAt: nowIso(), signNote: note }, every = Number(c.main.data.every) || 1, month = monthsOf(every).find((m) => m > p.month), writes: Parameters<typeof put>[4] = [{ path: path + c.doc.id, data: packPeriod(done), precondition: own(c.doc) }]; let data: Obj = { ...c.main.data, state: 'signed', status: 'finished', stamp: nowIso() };
                if (month !== undefined) { const id = pid(c.cycle, month), prior = await getDoc(path + id), next = blank(c.cycle, Number(c.main.data.frame), month, done); data = { ...c.main.data, month, state: 'open', due: addMonths(str(c.main.data.start), month), stamp: nowIso() }; writes.push({ path: path + id, data: packPeriod(prior ? { ...next, self: { ...next.self, ...readPeriod(prior).self } } : next), precondition: prior ? own(prior) : { exists: false } }); }
                await put(ctx, x, c.main, data, writes, 'sign', `Month ${p.month} signed${month === undefined ? ', cycle finished' : `, month ${month} opened`}${note ? `. ${note}` : ''}`); return { ok: true };
            });
        }),
    ],
    // HR opens the last closed review again, with a reason.
    'POST /api/org/hr/capability/reopen': [
        orgRoute('org.hr.capability.reopen', 'HRM.capability.manage', async (ctx) => {
            const x = await access(ctx, 'capability'); if (!x.manage) throw new HttpError(403, 'HR of this site reopens a review.'); const note = reason(ctx.body.note);
            return locked(ctx, x.uid, async () => {
                const main = await getDoc(root(ctx.orgId, x.uid)); if (!main || !Number(main.data.cycle)) throw new HttpError(409, 'There is no review to reopen.'); if (str(main.data.state) === 'submitted') throw new HttpError(409, 'The assessor has this review already.');
                const cycle = Number(main.data.cycle), n = Number(main.data.frame), docs = (await listDocs(`${root(ctx.orgId, x.uid)}/periods`)).filter((d) => Number(d.data.cycle) === cycle), frame = await frameDoc(ctx.orgId, x.uid, n), all = await toFrame(ctx.orgId, x.uid, frame, n, docs.map(readPeriod)), last = all.filter((p) => ['reviewed', 'signed'].includes(p.state)).sort((a, b) => b.month - a.month)[0]; if (!last) throw new HttpError(409, 'No review was closed yet.');
                const back: Stored = { ...last, state: 'submitted', raterAt: '', signedAt: '', reopened: `${say(ctx.me.data)}: ${note}` }, doc = docs.find((d) => d.id === pid(cycle, last.month))!; await put(ctx, x, main, summary(frame, all.filter((p) => p.month <= last.month).map((q) => (q.month === last.month ? back : q)), { ...main.data, status: 'running', month: last.month, state: 'submitted', due: addMonths(str(main.data.start), last.month), stamp: nowIso() }), [{ path: `${root(ctx.orgId, x.uid)}/periods/${doc.id}`, data: packPeriod(back), precondition: own(doc) }], 'reopen', `Month ${last.month}: ${note}`); return { ok: true };
            });
        }),
    ],
    'POST /api/org/hr/capability/assessor': [
        orgRoute('org.hr.capability.assessor', 'HRM.capability.manage', async (ctx) => {
            const x = await access(ctx, 'capability'), to = str(ctx.body.assessor); if (!x.manage) throw new HttpError(403, 'HR of this site names the assessor.'); if (to === x.uid) throw new HttpError(400, 'Nobody assesses themselves.'); const u = to ? x.house.users.find((y) => y.id === to && !['disabled', 'suspended', 'deleted', 'invited'].includes(str(y.data.status)) && str(y.data.role) !== 'applicant') : null; if (to && !u) throw new HttpError(404, 'Choose an active employee.'); const note = reason(ctx.body.note);
            return locked(ctx, x.uid, async () => { const main = await getDoc(root(ctx.orgId, x.uid)), next = to || (await assessorOf(ctx, x.uid, x.person.data, x.house, '')); await put(ctx, x, main, { ...(main?.data ?? { uid: x.uid, name: say(x.person.data), cycle: 0, frame: 0, status: '', state: '' }), named: to, assessorUid: next, stamp: nowIso() }, [], 'assessor', `${to ? `Assessor is ${say(u!.data)}` : 'Assessor follows the reporting line'}. ${note}`); return { ok: true }; });
        }),
    ],
    /** People who can be named as an assessor. */
    'POST /api/org/hr/capability/people': [
        orgRoute('org.hr.capability.people', 'HRM.capability.manage', async (ctx) => { const h = await house(ctx.orgId); return { rows: h.users.filter((u) => !['disabled', 'suspended', 'deleted', 'invited'].includes(str(u.data.status)) && str(u.data.role) !== 'applicant').map((u) => ({ uid: u.id, name: say(u.data), job: mainJobs(u.data).map((c) => str(h.positions.get(c)?.title) || c).join(', ') })).sort((a, b) => a.name.localeCompare(b.name)) }; }),
    ],
    // Takes over a changed job role or set-up. Answers stay where a criterion still says the same.
    'POST /api/org/hr/capability/renew': [
        orgRoute('org.hr.capability.renew', 'HRM.shell.view', async (ctx) => {
            const x = await access(ctx, 'capability'); if (!x.rate && !x.manage) throw new HttpError(403, 'The assessor or HR takes over a change of the role.');
            return locked(ctx, x.uid, async () => {
                const c = await current(ctx.orgId, x), frame = { ...(await freshFrame(ctx.orgId, x.person.data)), every: Number(c.main.data.every) || 1 }, n = Number(c.main.data.frame) + 1, move = (p: Stored): Stored => ({ ...p, frame: n, self: carry(c.frame, frame, p.self), rater: carry(c.frame, frame, p.rater) }), all = c.all.map(move), mine = all.find((p) => p.month === c.period.month)!; if (['reviewed'].includes(mine.state)) throw new HttpError(409, 'The employee signs this review first.');
                await put(ctx, x, c.main, summary(frame, all, { ...c.main.data, frame: n, framedAt: nowIso(), target: frame.target }), [{ path: `${root(ctx.orgId, x.uid)}/frames/${fid(n)}`, data: { frame: JSON.stringify(frame), at: nowIso(), by: ctx.uid }, precondition: { exists: false } }, { path: `${root(ctx.orgId, x.uid)}/periods/${c.doc.id}`, data: packPeriod(mine), precondition: own(c.doc) }], 'renew', `Now ${scoreOf(frame, {}).n} criteria for ${frame.roles.map((r) => r.name).join(', ')}`); return { ok: true };
            });
        }),
    ],
    // ----- Development actions -----
    'POST /api/org/hr/capability/action-save': [
        orgRoute('org.hr.capability.action_save', 'HRM.shell.view', async (ctx) => {
            const x = await access(ctx, 'capability'), id = str(ctx.body.id), b = o(ctx.body.action); if (!x.self && !x.rate && !x.manage) throw new HttpError(403, 'The employee, the assessor or HR agrees actions.'); const prior = id ? await getDoc(`${ACTIONS(ctx.orgId)}/${id}`) : null; if (id && (!prior || str(prior.data.uid) !== x.uid)) throw new HttpError(404, 'This action was not found.'); if (prior && str(prior.data.status) !== 'open') throw new HttpError(409, 'This action is finished.'); if (prior && x.self && !x.rate && str(prior.data.by) !== ctx.uid) throw new HttpError(403, 'Your assessor agreed this action. Ask them to change it.');
            const what = text(b.action, 600), due = str(b.due), duty = str(b.duty); if (what.length < 10) throw new HttpError(400, 'Say what will be done, at least 10 characters.'); if (!isDay(due) || due < today() || due > addMonths(today(), 24)) throw new HttpError(400, 'Choose a date from today to 24 months ahead.'); const frame = x.main && Number(x.main.data.frame) ? await frameDoc(ctx.orgId, x.uid, Number(x.main.data.frame)) : null, unit = frame?.units.find((u) => u.duties.some((d) => d.code === duty)), d = unit?.duties.find((y) => y.code === duty); if (duty && !d) throw new HttpError(400, 'Choose a responsibility of this assessment.');
            const key = id || randomUUID(), ok = await commitChecked([{ path: `${ACTIONS(ctx.orgId)}/${key}`, data: { ...(prior?.data ?? {}), uid: x.uid, name: say(x.person.data), assessorUid: x.assessor, unit: unit?.name ?? '', duty, title: d?.title ?? '', action: what, start: str(prior?.data.start) || today(), due, status: 'open', result: '', returned: str(prior?.data.returned), by: str(prior?.data.by) || ctx.uid, byName: str(prior?.data.byName) || say(ctx.me.data), stamp: nowIso(), updatedAt: nowIso() } as Fields, precondition: prior ? own(prior) : { exists: false } }]); if (!ok) throw new HttpError(409, 'Someone else changed this at the same time. Open it again.');
            await record(ctx, `org.hr.capability.action_${id ? 'change' : 'add'}`, say(x.person.data), `Due ${due}: ${what}`.slice(0, 900)); return { ok: true, id: key };
        }),
    ],
    'POST /api/org/hr/capability/action-done': [
        orgRoute('org.hr.capability.action_done', 'HRM.shell.view', async (ctx) => {
            const d = await getDoc(`${ACTIONS(ctx.orgId)}/${str(ctx.body.id) || 'none'}`); if (!d || str(d.data.uid) !== ctx.uid) throw new HttpError(404, 'This action was not found.'); if (str(d.data.status) !== 'open') throw new HttpError(409, 'This action was reported already.'); const result = text(ctx.body.result, 1000); if (result.length < 10) throw new HttpError(400, 'Say what was done and where the proof is, at least 10 characters.');
            const x = await access(ctx, 'capability', ctx.uid); if (!(await commitChecked([{ path: `${ACTIONS(ctx.orgId)}/${d.id}`, data: { ...d.data, status: 'done', result, returned: '', assessorUid: x.assessor, doneAt: nowIso(), stamp: nowIso(), updatedAt: nowIso() } as Fields, precondition: own(d) }]))) throw new HttpError(409, 'Someone else changed this at the same time. Open it again.'); await record(ctx, 'org.hr.capability.action_done', str(d.data.name), `${str(d.data.action)}: ${result}`.slice(0, 900)); return { ok: true };
        }),
    ],
    'POST /api/org/hr/capability/action-decide': [
        orgRoute('org.hr.capability.action_decide', 'HRM.shell.view', async (ctx) => {
            const d = await getDoc(`${ACTIONS(ctx.orgId)}/${str(ctx.body.id) || 'none'}`); if (!d) throw new HttpError(404, 'This action was not found.'); const x = await access(ctx, 'capability', str(d.data.uid)), to = str(ctx.body.decision); if (!x.rate) throw new HttpError(403, 'Only the assessor closes an action.'); if (x.self) bypass(ctx, 'org.hr.capability.own_action'); if (!['close', 'return', 'cancel'].includes(to)) throw new HttpError(400, 'Choose what happens with this action.'); if (to === 'cancel' ? !['open', 'done'].includes(str(d.data.status)) : str(d.data.status) !== 'done') throw new HttpError(409, 'This action does not wait for you.');
            const note = to === 'close' ? text(ctx.body.note, 500) : reason(ctx.body.note); if (!(await commitChecked([{ path: `${ACTIONS(ctx.orgId)}/${d.id}`, data: { ...d.data, status: to === 'close' ? 'closed' : to === 'return' ? 'open' : 'cancelled', returned: to === 'return' ? note : '', closedAt: to === 'return' ? '' : nowIso(), closedByName: to === 'return' ? '' : say(ctx.me.data), closeNote: to === 'return' ? '' : note, stamp: nowIso(), updatedAt: nowIso() } as Fields, precondition: own(d) }]))) throw new HttpError(409, 'Someone else changed this at the same time. Open it again.'); await record(ctx, `org.hr.capability.action_${to}`, str(d.data.name), `${str(d.data.action)}${note ? `: ${note}` : ''}`.slice(0, 900)); return { ok: true };
        }),
    ],
    // ----- The roles that a person holds: responsibilities, KPIs and skills -----
    'POST /api/org/hr/capability/aligned': [
        orgRoute('org.hr.capability.aligned', 'HRM.shell.view', async (ctx) => {
            const x = await access(ctx, 'roles'), codes = mainJobs(x.person.data), [{ by, lib }, book] = await Promise.all([orgRoles(ctx.orgId, false), skillBook()]), places = codes.map((c) => { const s = x.house.positions.get(c)?.standardRoles; return Array.isArray(s) ? s.map(str).filter(Boolean) : []; }), profiles = await profilesOf(ctx.orgId, Array.from(new Set(places.flat())), by, lib);
            return { jobs: codes.map((c, i) => ({ code: c, title: str(x.house.positions.get(c)?.title) || c, description: str(x.house.positions.get(c)?.description), roles: places[i].filter((r) => profiles[r]).map((r) => ({ code: r, name: by.get(r)?.name ?? r, description: by.get(r)?.description ?? '', profile: shown(lib, r, profiles[r], by, book), cascade: standing(lib, profiles[r], by.get(r)?.name ?? '') })) })), skills: await skillsOf(ctx, x) };
        }),
    ],
    // Learning, questions and evidence of one outcome of an assessment.
    'POST /api/org/hr/capability/duty-guide': [
        orgRoute('org.hr.capability.duty_guide', 'HRM.shell.view', async (ctx) => {
            const x = await access(ctx, 'capability'), m = /^(\d{4}-(?:\d{3}|X\d{2,3})(?:-[A-V]\d{2})?)\.(\d{2})\.(\d{2,3})$/.exec(str(ctx.body.duty)), k = m && Object.keys(SECTION_NO).find((s) => SECTION_NO[s] === m[2]); if (!m || !k) throw new HttpError(404, 'This responsibility was not found.');
            const frame = x.main && Number(x.main.data.frame) ? await frameDoc(ctx.orgId, x.uid, Number(x.main.data.frame)) : null; if (!frame?.units.some((u) => u.duties.some((d) => d.code === m[0]))) throw new HttpError(404, 'This responsibility is not part of the assessment.'); const { by, lib } = await orgRoles(ctx.orgId, false); return guideFor(lib, m[1], (await profilesOf(ctx.orgId, [m[1]], by, lib))[m[1]] ?? null, `${k}${m[3]}`);
        }),
    ],
    'POST /api/org/hr/capability/guide': [orgRoute('org.hr.capability.guide', 'HRM.shell.view', async (ctx) => { const { lib, code, p } = await held(ctx); return guideFor(lib, code, p, str(ctx.body.item)); })],
    'POST /api/org/hr/capability/cascade': [orgRoute('org.hr.capability.cascade', 'HRM.shell.view', async (ctx) => { const { lib, code, p, by } = await held(ctx); return cascadeFor(lib, code, by.get(code)?.name ?? '', p, str(ctx.body.item), by); })],
};
/** A universal role that this person holds. Others are read through the role list with its own right. */
async function held(ctx: OrgContext) {
    const x = await access(ctx, 'roles'), code = str(ctx.body.code), { by, lib } = await orgRoles(ctx.orgId, false); if (!mainJobs(x.person.data).some((c) => { const s = x.house.positions.get(c)?.standardRoles; return Array.isArray(s) && s.map(str).includes(code); })) throw new HttpError(404, 'This role is not one of this employee.'); return { code, by, lib, p: (await profilesOf(ctx.orgId, [code], by, lib))[code] ?? null };
}
/** Skills that the roles of a person ask for. A skill without a decision is shown as unverified and blocks nothing. */
async function skillsOf(ctx: OrgContext, x: Access) {
    const codes = mainJobs(x.person.data), [{ by, lib }, book, asked] = await Promise.all([orgRoles(ctx.orgId, false), skillBook(), runQuery({ from: [{ collectionId: 'hr_skill_proposals' }], where: fieldEq('employeeUid', x.uid) }, `organizations/${ctx.orgId}`)]), jobs = codes.map((c) => x.house.positions.get(c) ?? {}), places = Array.from(new Set(jobs.flatMap((d) => (Array.isArray(d.standardRoles) ? d.standardRoles.map(str).filter(Boolean) : [])))), profiles = await profilesOf(ctx.orgId, places, by, lib);
    const own = Array.from(new Set(jobs.flatMap((d) => (Array.isArray(d.coreSkills) ? d.coreSkills.map(str).filter(Boolean) : [])))), all = Array.from(new Set([...own, ...places.flatMap((r) => unpackSkills(profiles[r]?.skills))])), state = new Map<string, string>(); for (const p of asked) { const c = str(p.data.skillCode), s = str(p.data.status); if (s === 'approved') state.set(c, 'verified'); else if (s === 'pending' && !state.has(c)) state.set(c, 'waiting'); }
    return all.flatMap((c) => { const s = book.by.get(c); return s ? [{ ...s, job: own.includes(c), state: state.get(c) ?? 'unverified' }] : []; });
}
