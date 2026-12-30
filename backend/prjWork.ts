import { HttpError, fieldEq, getDoc, isObj, nowIso, rateLimit, runQuery, str, writeDoc, type Doc, type Fields } from './core';
import { orgRoute, type OrgContext } from './guards';
import { orgUsers, record } from './org';
import { bypass } from './testModeCore';
import { isTest, solo, testMark } from './testRecords';
import { can } from './procurementSetup';
import { allowedAt } from './scopeGuard';
import { fxRate, leOf, unitsOf } from './finCore';
import { canSee, loadProject, requirePrj, rights } from './prj';
import { bad, nameOfUser, reason, sure } from './prjIdeas';
import { budgetTurn, levelSteps, pendingBudgetStep } from './prjBudget';
import { maskEmail, newToken, publicBase } from './supplierAccess';
import { esc, mailerReady } from './purchaseOrders';
import { sendSupplierEmail } from './supplierQuote';
import { scopeDocs, statusOf } from './prjScopes';
import { cleanFile } from './poFinance';
import { gateView, limitOf } from './prjWorkTeams';
import { planNow, type PlanNow } from './prjLaborPlan';
import { approvedOn, paidRows, reportOf, spentOf, type Extra, type Unit } from './prjLaborReport';
import { DEFAULT_LABOR, PRESENCE, STAY, addDays, askOf, excess, plannedExtra, normalMinutes, seatsOf, type Stay, quotedModel, dayInfo, estimate, goodDay, goodTime, mondayOf, oneRule, personKey, r2, readKnobs, readLabor, readPlace, versionOn, works, type AttendanceRow, type DaySheet, type LaborModel, type Place, type Version } from '../src/shared/laborModel';
import { readPlan, type PlanItem } from '../src/shared/projectPlan';
import { laborTargets, scopeBreakdown, scopeLineMoney, type ScopeLine } from '../src/shared/projectScopes';
import { lineCode } from '../src/shared/scopeControl';

// ---------------------------------------------------------------------------
// Labor of a project, for each labor line of a scope.
//
//   the plan itself                                          inside the labor line of the scope, approved with the scope
//   organizations/{org}/prj_labor/{PRJ}                      the template of the project, its place, its safety papers, simulations
//   organizations/{org}/prj_work_contracts/{PRJ__I__L__K}    a supplier on a labor line: order, terms, limit, change that waits
//      …/versions/{rev}                                      the terms in force from a Monday, never changed
//   organizations/{org}/prj_work_people/{contract__W}        a specialist: papers, phone, allowed or not
//   organizations/{org}/prj_work_days/{contract__date}       who was on site, how each one signed in, corrections asked
//   organizations/{org}/prj_work_overtime/{id}               overtime that was asked for, and who decided
//   organizations/{org}/prj_work_files/{id}                  papers and photos
//   work_links/{hash}                                        the links of suppliers and specialists (hashes only)
//
// Terms come from the quotation of the supplier, or from the plan when it gave none. New terms and a higher limit go
// through the chart of authority. Nobody confirms a day in which they signed someone in. Confirmed days limit the invoice.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const n = (v: unknown) => Number(v) || 0;
export const run = <T>(fn: () => T): T => { try { return fn(); } catch (e) { return bad(e); } };
export const line = (v: unknown, max: number) => str(v).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export const today = () => nowIso().slice(0, 10), root = (org: string) => `organizations/${org}`, LINKS = 'work_links', EMAIL = /^[^\s@<>"'()]+@[^\s@<>"'()]+\.[a-z]{2,}$/i;
const fmt = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });
export const at = (org: string, coll: 'prj_labor' | 'prj_work_contracts' | 'prj_work_people' | 'prj_work_days' | 'prj_work_overtime' | 'prj_work_files', id: string) => `${root(org)}/${coll}/${id}`;
export const of = (org: string, collectionId: string, field: string, value: string) => runQuery({ from: [{ collectionId }], where: fieldEq(field, value) }, root(org));
const CONTRACT = /^PRJ_\d{4}_\d{6}__I\d{1,4}__L\d{1,4}__K\d{1,3}$/;
const by = (ctx: OrgContext) => ({ by: ctx.uid, byName: nameOfUser(ctx.me), at: nowIso() });
export const mail = (body: string) => `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:600px">${body}</div>`;
export const buyer = (org: Doc) => str(o(org.data.branding).displayName) || str(org.data.name) || 'The project';
const ORDERED = ['open', 'sent', 'partial', 'full', 'completed'];

// ----- Who -----

export interface WorkRights { edit: boolean; confirm: boolean; site: boolean; see: boolean; money: boolean; /** Sets how much of the budget may go to labor. */ limit: boolean }
async function rightsOn(ctx: OrgContext, p: Obj): Promise<WorkRights> {
    const rt = await rights(ctx, p), alone = solo(ctx, p), edit = (rt.manage && rt.onTeam) || alone, here = async (perm: string) => can(ctx, perm) && (await allowedAt(ctx, [perm], str(p.nodeId), 'write')), confirm = alone || rt.isManager || (await here('PRJ.labor.confirm'));
    return { limit: alone || (rt.sponsor && !rt.isManager) || (await here('PRJ.labor.limit')), edit, confirm, site: edit || confirm || (await here('PRJ.labor.site')), see: edit || rt.isManager || rt.sponsor || rt.onTeam || can(ctx, 'PRJ.view'), money: edit || confirm || rt.sponsor || rt.onTeam || can(ctx, 'PRJ.approve') || can(ctx, 'PRJ.finance') || can(ctx, 'PRJ.portfolio') };
}
export interface Open { doc: Doc; p: Obj; rt: WorkRights }
export async function open(ctx: OrgContext, id: unknown): Promise<Open> {
    requirePrj(ctx); const { doc } = await loadProject(ctx, str(id)), p = doc.data, rt = await rightsOn(ctx, p);
    if (!rt.see || !(await canSee(ctx, p))) throw new HttpError(404, 'Project not found.'); return { doc, p, rt };
}
export const may = (x: Open, ok: boolean, who: string) => { if (!ok) throw new HttpError(403, who); if (['closed', 'cancelled', 'rejected'].includes(str(x.p.status))) throw new HttpError(409, 'This project is closed.'); };
/** The change of terms that waits, seen as the approval step that every request uses. */
export const changeView = (d: Obj): Obj => { const c = o(d.change); return { ...d, ...c, nodeId: d.nodeId, status: str(c.status) === 'review' ? 'open' : str(c.status), createdBy: str(c.by), amount: n(c.orgAmount) }; };
export const changeTurn = (ctx: Parameters<typeof budgetTurn>[0], d: Obj, here: boolean) => budgetTurn(ctx, changeView(d), here);
export const changeStep = (d: Obj) => pendingBudgetStep(changeView(d));

// ----- Labor lines -----

export interface LaborLine { scope: string; line: string; name: string; scopeName: string; code: string; model: LaborModel; amount: number; targets: string[]; targetNames: string[]; item: PlanItem }
export const planLines = (projectId: string, p: Obj): LaborLine[] => (isObj(p.plan) ? readPlan(p.plan).items.filter((i) => !i.off && i.scope?.estimate === 'detailed').flatMap((i) => i.scope!.lines.filter((l): l is ScopeLine & { labor: LaborModel } => l.kind === 'labor' && !!l.labor).map((l) => { const t = laborTargets(l, i.scope!.lines); return { scope: i.id, line: l.id, name: l.name, scopeName: i.name, code: lineCode(projectId, i.id, l), model: l.labor, amount: r2(scopeLineMoney(l, i.scope!.lines)), targets: t.map((x) => x.id), targetNames: t.map((x) => x.name), item: i }; })) : []);
/** Every labor line: in force, or still in a draft. A line in force with a waiting change keeps what is in force and names the new amount. */
export interface LineNow extends LaborLine { state: 'live' | 'changed' | 'draft'; next: number; /** The state of its draft. */ draft: string }
export function linesNow(projectId: string, now: PlanNow): LineNow[] {
    const live = now.approved ? planLines(projectId, { plan: now.approved }) : [], next = now.plan ? planLines(projectId, { plan: now.plan }) : [], at = (l: LaborLine) => `${l.scope}|${l.line}`;
    return [...live.map((l): LineNow => { const n = next.find((y) => at(y) === at(l)), other = !!n && (n.amount !== l.amount || JSON.stringify(n.model) !== JSON.stringify(l.model)); return { ...l, state: other ? 'changed' : 'live', next: other ? n!.amount : l.amount, draft: other ? now.draftOf.get(l.scope) ?? '' : '' }; }), ...next.filter((l) => !live.some((y) => at(y) === at(l))).map((l): LineNow => ({ ...l, state: 'draft', next: l.amount, draft: now.draftOf.get(l.scope) ?? 'draft' }))];
}
/** What a line in a draft waits for, in plain words. */
const stageOf = (l: LineNow, scopeOk: boolean) => (l.state === 'live' ? '' : ['lead_review', 'sponsor_review', 'authority'].includes(l.draft) ? 'The plan waits for approval' : l.draft === 'returned' ? 'The plan was returned. Correct it and send it again' : !scopeOk ? 'Saved in the draft. The project manager and the sponsor confirm the scope next' : 'Scope confirmed. Send the plan for approval next');
const lineOf = (x: Open, scope: unknown, id: unknown) => { const l = planLines(x.doc.id, x.p).find((y) => y.scope === str(scope) && y.line === str(id)); if (!l) throw new HttpError(409, 'This labor plan is not in force yet. The scope is confirmed and the plan is approved first.'); return l; };

const lineNow = (id: string, now: PlanNow, scope: unknown, line_: unknown): LineNow => { const l = linesNow(id, now).find((y) => y.scope === str(scope) && y.line === str(line_)); if (!l) throw new HttpError(404, 'This labor line has no labor plan. Plan it in its scope first.'); return l; };

// ----- Template -----

export interface Paper { id: string; name: string }
export interface Setup { model: LaborModel; place: Place | null; papers: Paper[]; scenarios: Obj[] }
const PAPERS: Paper[] = [{ id: 'P1', name: 'Safety induction' }, { id: 'P2', name: 'Medical fitness' }];
export function setupOf(d: Obj | undefined, p?: Obj): Setup {
    let model = DEFAULT_LABOR; try { model = readLabor(isObj(d?.template) ? d!.template : isObj(d?.draft) ? d!.draft : DEFAULT_LABOR); } catch { /* an incomplete template starts from the usual one */ }
    const c = o(p?.charter), start = goodDay(c.start) ? c.start : '', end = goodDay(c.finish) && (!start || c.finish >= start) ? c.finish : ''; let place: Place | null = null; try { place = readPlace(d?.place); } catch { /* not set yet */ }
    return { model: { ...model, trades: [], allowances: [], crews: [], start: model.start || start, end: model.end || (start ? end : '') }, place, papers: Array.isArray(d?.papers) ? objs(d!.papers).map((x) => ({ id: str(x.id), name: str(x.name) })) : PAPERS, scenarios: objs(d?.scenarios) };
}
export const placeOf = (contract: Obj, s: Setup): Place | null => { try { return readPlace(contract.place) ?? s.place; } catch { return s.place; } };

// ----- Reading a supplier with its days -----

const modelOf = (v: unknown): LaborModel => run(() => readLabor(v));
export const versionsOf = async (orgId: string, contract: string): Promise<Version[]> => (await runQuery({ from: [{ collectionId: 'versions' }] }, at(orgId, 'prj_work_contracts', contract))).filter((v) => n(v.data.rev) > 0).map((v) => ({ rev: n(v.data.rev), from: str(v.data.from), model: modelOf(v.data.model) })).sort((a, b) => a.rev - b.rev);
export const sheetOf = (d: Doc): DaySheet => ({ contractor: str(d.data.contractId), date: str(d.data.date), status: str(d.data.status) as DaySheet['status'], rows: objs(d.data.rows) as unknown as AttendanceRow[] });
const extraOf = (d: Doc): Extra => ({ date: str(d.data.date), hours: n(d.data.hours), people: strs(d.data.people) });
export const manOf = (d: Doc) => ({ activities: strs(d.data.activities), id: str(d.data.workerId), contract: str(d.data.contractId), name: str(d.data.name), badge: str(d.data.badge), email: str(d.data.email), firm: str(d.data.firm), trade: str(d.data.trade), shift: str(d.data.shift), from: str(d.data.from), to: str(d.data.to), status: str(d.data.status), papers: objs(d.data.papers).map((x) => ({ id: str(x.id), until: str(x.until), file: str(x.file) })), phone: str(o(d.data.passkey).at), linkAt: str(d.data.linkAt), stay: (str(d.data.stay) in STAY ? str(d.data.stay) : '') as Stay | '', title: str(d.data.title), plate: str(d.data.plate), seat: str(d.data.seat), thumb: str(d.data.thumb), why: str(d.data.statusWhy) });
export type Man = ReturnType<typeof manOf>;
export const unitOf = async (orgId: string, c: Doc, days: Doc[], people: Doc[], extra: Doc[], versions?: Version[]): Promise<Unit> => ({ id: c.id, name: str(c.data.name), scope: str(c.data.scope), line: str(c.data.line), fx: n(c.data.fx) || 1, from: str(c.data.from), to: str(c.data.to), versions: versions ?? (await versionsOf(orgId, c.id)), sheets: days.filter((d) => str(d.data.contractId) === c.id).map(sheetOf), people: people.filter((d) => str(d.data.contractId) === c.id).map(manOf).map((p) => ({ id: p.id, name: p.name, badge: p.badge, from: p.from, to: p.to, ...(p.stay ? { stay: p.stay } : {}) })), extra: extra.filter((d) => str(d.data.contractId) === c.id && str(d.data.status) === 'approved').map(extraOf) });
/** What a supplier has cost so far, kept beside its limit so that the gate and the invoice need no long sum. */
export async function recount(orgId: string, contract: string): Promise<{ spent: number; confirmed: number }> {
    const [days, people, extra] = await Promise.all((['prj_work_days', 'prj_work_people', 'prj_work_overtime'] as const).map((c) => of(orgId, c, 'contractId', contract))), first = await getDoc(at(orgId, 'prj_work_contracts', contract)); if (!first) return { spent: 0, confirmed: 0 };
    const s = spentOf(paidRows(await unitOf(orgId, first, days, people, extra)));
    for (let i = 0; i < 5; i++) { const c = i ? await getDoc(at(orgId, 'prj_work_contracts', contract)) : first; if (c && (await writeDoc(at(orgId, 'prj_work_contracts', contract), { ...c.data, spent: s.all, spentConfirmed: s.confirmed, waiting: people.filter((p) => str(p.data.status) === 'asked').length }, { updateTime: c.updateTime }))) break; }
    return { spent: s.all, confirmed: s.confirmed };
}
/** Changes one day. Many people sign in at the same minute, so a change that met another one is tried again. */
export async function onDay(orgId: string, c: Doc, date: string, change: (rows: Obj[], day: Obj) => { patch: Obj; entry: Obj }): Promise<Obj> {
    const id = `${c.id}__${date}`, path = at(orgId, 'prj_work_days', id);
    for (let i = 0; i < 10; i++) {
        const prior = await getDoc(path), d: Obj = prior?.data ?? { contractId: c.id, contractName: str(c.data.name), projectId: str(c.data.projectId), projectName: str(c.data.projectName), nodeId: str(c.data.nodeId), scope: str(c.data.scope), line: str(c.data.line), lineName: str(c.data.lineName), dayKey: `${str(c.data.projectId)}|${date}`, date, status: 'open', rows: [], fixes: [], blocked: [], createdAt: nowIso(), ...(c.data.testRecord === true ? { testRecord: true, testTo: str(c.data.testTo) } : {}) };
        const { patch, entry } = change(objs(d.rows).map((r) => ({ ...r })), d), next = { ...d, ...patch, updatedAt: nowIso(), history: [...objs(d.history), { at: nowIso(), ...entry }].slice(-400) } as Fields;
        if (await writeDoc(path, next, prior ? { updateTime: prior.updateTime } : { exists: false })) return next; await new Promise((r) => setTimeout(r, 40 + Math.random() * 200));
    }
    throw new HttpError(409, 'Many people sign in now. Try again in a moment.');
}
export const notConfirmed = (d: Obj) => { if (str(d.status) === 'confirmed') throw new HttpError(409, 'This day is confirmed already. Open it again first.'); };
/** Why a person may not be on site on a day. The same rule at the gate and for the supervisor. */
export function barred(man: Man, papers: Paper[], c: Obj, date: string): string {
    if (man.status === 'restricted') return `${man.name} is restricted${man.why ? `: ${man.why}` : ''}.`; if (man.status !== 'allowed') return `${man.name} is not allowed on site.`; if (date < man.from || (man.to && date > man.to)) return `${man.name} is not allowed on site on this day.`;
    const p = papers.find((x) => !man.papers.some((y) => y.id === x.id && y.until >= date)); if (p) return `${man.name}: ${p.name} is missing or has expired.`;
    if (str(c.status) !== 'active' || date < str(c.from) || (str(c.to) && date > str(c.to))) return 'This supplier is not on site on this day.';
    if (n(c.limit) > 0 && n(c.spent) >= n(c.limit)) return 'The approved value of this work is used up. The project must approve more before anyone signs in.';
    return '';
}
/** A person is in one place at a time, whichever supplier or line they came with. */
export async function elsewhere(orgId: string, project: string, contract: string, man: Man, date: string): Promise<string> {
    const others = (await of(orgId, 'prj_work_days', 'dayKey', `${project}|${date}`)).filter((d) => d.id.split('__').slice(0, 4).join('__') !== contract), key = personKey(man.name, man.badge);
    for (const d of others) if (objs(d.data.rows).some((r) => str(r.person) === key && str(r.start) && !str(r.end))) return `${man.name} is still signed in for ${str(d.data.lineName)}. Sign out there first.`; return '';
}
export async function fileIn(orgId: string, c: Obj, contract: string, raw: unknown, who: Obj, what: string): Promise<string> {
    const f = cleanFile({ ...o(raw), kind: 'inspection' }, ['inspection']), id = newToken().token.replace(/[-_]/g, '').slice(0, 24);
    if (!(await writeDoc(at(orgId, 'prj_work_files', id), { projectId: str(c.projectId), contractId: contract, what, name: f.name, type: f.type, data: f.data, ...who, at: nowIso() } as Fields, { exists: false }))) throw new HttpError(409, 'The file could not be stored. Try again.'); return id;
}
export const longBreak = (m: LaborModel, shift: string, start: string, end: string) => { const s = m.shifts.find((x) => x.id === shift), a = Number(start.slice(0, 2)) * 60 + Number(start.slice(3)), b = Number(end.slice(0, 2)) * 60 + Number(end.slice(3)), len = b - a > 0 ? b - a : b - a + 1440; return len > 300 ? s?.breakMin ?? 0 : 0; };

/** Reads what a person is registered with. The same for a supplier and for the project. */
export async function readMan(orgId: string, c: Doc, raw: Obj, papers: Paper[], who: Obj, prior?: Doc): Promise<Obj> {
    const v = versionOn(await versionsOf(orgId, c.id), today()); if (!v) throw new HttpError(409, 'The terms of this supplier are not in force yet.');
    const m = v.model, name = line(raw.name, 80), badge = line(raw.badge, 40), email = line(raw.email, 120).toLowerCase(), trade = str(raw.trade), shift = str(raw.shift), from = str(raw.from), to = str(raw.to);
    if (name.length < 3) throw new HttpError(400, 'Enter the full name.'); if (badge.length < 3) throw new HttpError(400, `${name}: enter the badge or document number.`); if (email && !EMAIL.test(email)) throw new HttpError(400, `${name}: enter a valid email address, or none.`); if (!m.trades.some((t) => t.id === trade)) throw new HttpError(400, `${name}: choose the specialization.`); if (!m.shifts.some((s) => s.id === shift)) throw new HttpError(400, `${name}: choose the shift.`); if (!goodDay(from) || (to && (!goodDay(to) || to < from))) throw new HttpError(400, `${name}: check the first and the last day.`);
    const list = await of(orgId, 'prj_work_people', 'contractId', c.id), key = personKey(name, badge); if (list.some((x) => x.id !== prior?.id && ['asked', 'allowed', 'restricted'].includes(str(x.data.status)) && personKey(str(x.data.name), str(x.data.badge)) === key)) throw new HttpError(409, `${name} is on the list already.`);
    // One address belongs to one person: a colleague must not receive the code.
    if (email && list.some((x) => x.id !== prior?.id && str(x.data.status) !== 'refused' && str(x.data.email) === email)) throw new HttpError(409, `${email} is used by someone else on this list. Each person needs their own address.`);
    const stay = str(raw.stay), plate = line(raw.plate, 20).toUpperCase(), seat = str(raw.seat); if (!(stay in STAY)) throw new HttpError(400, `${name}: choose resident or non-resident.`); if (raw.drives === true && plate.length < 3) throw new HttpError(400, `${name}: enter the registration of the car.`);
    if (seat && seat !== str(prior?.data.seat)) { const x = seatsOf(m).find((y) => y.id === seat); if (!x || x.trade !== trade) throw new HttpError(400, `${name}: choose a planned place of this specialization.`); if (list.some((y) => y.id !== prior?.id && ['asked', 'allowed', 'restricted'].includes(str(y.data.status)) && str(y.data.seat) === seat)) throw new HttpError(409, `${x.name} is taken already.`); }
    const face = o(raw.photo), picture = isObj(raw.photo) ? { thumb: jpeg(face.small, 12_000, name), photo: await pictureIn(orgId, c, jpeg(face.big, 220_000, name), who, name) } : { thumb: str(prior?.data.thumb), photo: str(prior?.data.photo) };
    const had = objs(prior?.data.papers), given = objs(raw.papers), out: Obj[] = [];
    for (const p of papers) { const g = given.find((x) => str(x.id) === p.id), h = had.find((x) => str(x.id) === p.id), until = str(g?.until); if (!g || (!until && !g.file)) { if (h) out.push(h); continue; } if (!goodDay(until)) throw new HttpError(400, `${name}, ${p.name}: enter until when it is valid.`); const file = isObj(g.file) ? await fileIn(orgId, c.data, c.id, g.file, who, `${p.name}, ${name}`) : str(h?.file); if (!file) throw new HttpError(400, `${name}, ${p.name}: attach the document or a photo of it.`); out.push({ id: p.id, name: p.name, until, file }); }
    return { name, badge, email, firm: line(raw.firm, 80), trade, shift, from, to, papers: out, stay, title: line(raw.title, 60), plate: raw.drives === true ? plate : '', seat, ...picture };
}
/** A photo made by the page: a small JPEG, checked again here. */
const jpeg = (v: unknown, max: number, name: string) => { const s = str(v); if (s.length > max || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/.test(s)) throw new HttpError(400, `${name}: take the photo again.`); return s; };
async function pictureIn(orgId: string, c: Doc, data: string, who: Obj, name: string): Promise<string> { const id = newToken().token.replace(/[-_]/g, '').slice(0, 24); if (!(await writeDoc(at(orgId, 'prj_work_files', id), { projectId: str(c.data.projectId), contractId: c.id, what: `Photo, ${name}`, name: 'photo.jpg', type: 'image/jpeg', data, ...who, at: nowIso() } as Fields, { exists: false }))) throw new HttpError(409, 'The photo could not be stored. Try again.'); return id; }
export async function addMan(orgId: string, c: Doc, raw: Obj, papers: Paper[], who: Obj): Promise<string> {
    const data = await readMan(orgId, c, raw, papers, who), list = await of(orgId, 'prj_work_people', 'contractId', c.id); if (list.length >= 1000) throw new HttpError(409, 'A supplier can bring 1,000 people at most.'); const id = `W${Math.max(0, ...list.map((x) => n(str(x.data.workerId).slice(1)))) + 1}`, now = nowIso();
    if (!(await writeDoc(at(orgId, 'prj_work_people', `${c.id}__${id}`), { ...data, contractId: c.id, projectId: str(c.data.projectId), nodeId: str(c.data.nodeId), workerId: id, status: 'asked', askedBy: who, createdAt: now, ...(c.data.testRecord === true ? { testRecord: true, testTo: str(c.data.testTo) } : {}), history: [{ ...who, at: now, action: 'registered' }] } as Fields, { exists: false }))) throw new HttpError(409, 'Try again in a moment.');
    await recount(orgId, c.id); return id;
}
/** A correction of a paper needs a new look: a person whose papers changed waits again only when they were not allowed. */
export async function changeMan(orgId: string, c: Doc, man: Doc, raw: Obj, papers: Paper[], who: Obj): Promise<void> {
    const data = await readMan(orgId, c, raw, papers, who, man), same = ['name', 'badge', 'email', 'trade', 'stay', 'photo'].every((k) => str(man.data[k]) === str((data as Obj)[k])) && JSON.stringify(man.data.papers) === JSON.stringify(data.papers), kept = str(man.data.status), status = same || kept === 'restricted' ? kept : 'asked';
    if (!(await writeDoc(at(orgId, 'prj_work_people', man.id), { ...man.data, ...data, status, ...(same ? {} : { askedBy: who }), ...(str(man.data.email) !== str(data.email) ? { passkey: null } : {}), history: [...objs(man.data.history), { ...who, at: nowIso(), action: same ? 'changed' : 'changed, waits again' }].slice(-100) } as Fields, { updateTime: man.updateTime }))) throw new HttpError(409, 'Someone else changed this person. Reload the page.'); if (str(man.data.email) !== str(data.email)) await endLink(str(man.data.linkId)); await recount(orgId, c.id);
}
export async function endLink(id: string) { const l = id ? await getDoc(`${LINKS}/${id}`) : null; if (l) await writeDoc(`${LINKS}/${l.id}`, { ...l.data, status: 'ended', session: null, daily: null, challenge: null }); }
/** A new link ends the one before. It is shown once, and mailed when mail is set up. */
async function makeLink(ctx: OrgContext, data: Obj, old: string, to: { email: string; subject: string; html: (url: string) => string }, test: boolean) {
    const { token, id } = newToken(), base = publicBase(), url = base ? `${base}#/work/${token}` : ''; if (!(await writeDoc(`${LINKS}/${id}`, { ...data, orgId: ctx.orgId, status: 'active', createdBy: ctx.uid, createdAt: nowIso() } as Fields, { exists: false }))) throw new HttpError(409, 'Try again in a moment.');
    await endLink(old); let mailed = false; if (!test && url && to.email && (await mailerReady())) try { await sendSupplierEmail(to.email, to.subject, mail(to.html(esc(url)))); mailed = true; } catch { mailed = false; } return { token, id, url, mailed };
}

export async function put(ctx: OrgContext, coll: Parameters<typeof at>[1], id: string, prior: Doc | null, next: Obj, action: string, target: string, note: string, override = false): Promise<void> {
    const w = by(ctx), data = { ...next, updatedAt: w.at, version: n(prior?.data.version) + 1, history: [...objs(prior?.data.history), { ...w, action, note: note.slice(0, 600), override }].slice(-200) } as Fields;
    if (!(await writeDoc(at(ctx.orgId, coll, id), data, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed this. Reload and try again.');
    await record(ctx, `org.prj.work.${action.replace(/[^a-z]+/gi, '_').toLowerCase()}`, target, `${override ? '[test-mode override] ' : ''}${note}`.slice(0, 400));
}
export async function contractAt(ctx: OrgContext, x: Open, id: unknown): Promise<Doc> { const k = str(id), d = CONTRACT.test(k) && k.startsWith(`${x.doc.id}__`) ? await getDoc(at(ctx.orgId, 'prj_work_contracts', k)) : null; if (!d) throw new HttpError(404, 'Choose a supplier of this labor line.'); return d; }
export const manAt = async (ctx: OrgContext, c: Doc, id: unknown): Promise<Doc> => { const d = /^W\d{1,6}$/.test(str(id)) ? await getDoc(at(ctx.orgId, 'prj_work_people', `${c.id}__${str(id)}`)) : null; if (!d) throw new HttpError(404, 'This person is not on the list any more.'); return d; };

// ----- Orders and quotations -----

/** Orders in force of a supplier for the things that a labor line belongs to. */
async function ordersFor(ctx: OrgContext, x: Open, l: LaborLine, vendor?: string): Promise<Array<{ id: string; number: string; vendorId: string; vendorName: string; currency: string; value: number; doc: Doc }>> {
    const newest = new Map<string, Doc>(); for (const d of await runQuery({ from: [{ collectionId: 'procurement_orders' }], ...(vendor ? { where: fieldEq('vendorId', vendor) } : {}) }, root(ctx.orgId))) { if (!ORDERED.includes(str(d.data.status))) continue; const b = d.id.replace(/-V\d+$/, ''), had = newest.get(b); if (!had || d.id.localeCompare(had.id, undefined, { numeric: true }) > 0) newest.set(b, d); }
    return [...newest.values()].flatMap((d) => { const own = objs(d.data.lines).filter((y) => { const i = o(y.investment), at = str(i.scopeLine) || str(y.planLine); return str(i.kind) === 'project' && str(i.id) === x.doc.id && (str(i.scope) || str(y.planItem)) === l.scope && (!at || l.targets.includes(at)); }); return own.length ? [{ id: d.id, number: str(d.data.number) || d.id, vendorId: str(d.data.vendorId), vendorName: str(d.data.vendorName), currency: str(d.data.currency), value: r2(own.reduce((s, y) => s + n(y.total), 0)), doc: d }] : []; });
}
/** The labor terms that the supplier gave in the quotation behind an order. */
async function quotedFor(ctx: OrgContext, po: Doc, key: string): Promise<LaborModel | null> {
    for (const q of new Set(objs(po.data.lines).map((l) => str(l.quotationId)).filter(Boolean))) { const c = await getDoc(`${root(ctx.orgId)}/procurement_quotations/${q}`), quote = objs(c?.data.quotes).find((y) => str(y.id) === str(o(c?.data.recommendation).quoteId)), l = objs(quote?.labor).find((y) => str(y.key) === key); if (l && str(quote?.vendorId) === str(po.data.vendorId)) return modelOf(l.model); } return null;
}
/** What the suppliers of a request are asked to price: the labor that belongs to its lines, without our rates and amounts. */
export async function laborAsk(orgId: string, d: Obj): Promise<Array<{ key: string; name: string; code: string; items: string[]; nos: number[]; model: LaborModel }>> {
    const out = new Map<string, { key: string; name: string; code: string; items: string[]; nos: number[]; model: LaborModel }>(), lines = objs(d.lines).filter((l) => str(o(l.investment).kind) === 'project');
    for (const id of new Set(lines.map((l) => str(o(l.investment).id)))) {
        const p = /^PRJ_\d{4}_\d{6}$/.test(id) ? await getDoc(`${root(orgId)}/prj_projects/${id}`) : null; if (!p) continue; const plan = planLines(id, p.data);
        for (const l of lines.filter((y) => str(o(y.investment).id) === id)) for (const w of plan) { const i = o(l.investment), on = str(i.scopeLine) || str(l.planLine); if (w.scope !== (str(i.scope) || str(l.planItem)) || (on && !w.targets.includes(on)) || !w.model.crews.length) continue; const key = `${id}|${w.scope}|${w.line}`, had = out.get(key) ?? { key, name: w.name, code: w.code, items: [], nos: [], model: askOf(w.model) }; had.items.push(str(l.itemName) || str(l.requirement)); had.nos.push(n(l.no)); out.set(key, had); }
    }
    return [...out.values()];
}
/** The labor terms in a quotation, checked against what was asked and against the price that they are part of. */
export async function laborQuote(orgId: string, d: Obj, raw: unknown, lines: Obj[]): Promise<Obj[]> {
    const out: Obj[] = [];
    for (const a of await laborAsk(orgId, d)) {
        const bid = lines.filter((l) => a.nos.includes(n(l.no)) && l.bid !== false); if (!bid.length) continue; const g = objs(raw).find((x) => str(x.key) === a.key); if (!g) throw new HttpError(400, `${a.name}: enter your labor rates.`);
        const model = run(() => quotedModel(a.model, g)), over = excess(a.model) ? '' : excess(model), total = r2(estimate(model).sum.total), price = bid.reduce((s, l) => s + n(l.unitPrice) * n(l.quantity), 0); if (over) throw new HttpError(400, `${a.name}, ${over}`); if (!(total > 0)) throw new HttpError(400, `${a.name}: check the people and the rates.`); if (total > price + 0.01) throw new HttpError(400, `${a.name}: the labor comes to ${fmt(total)}, more than the price of the items it is part of, ${fmt(price)}.`);
        out.push({ key: a.key, name: a.name, code: a.code, total, note: line(g.note, 600), model });
    }
    return out;
}
const inCurrency = (m: LaborModel, f: number): LaborModel => (Math.abs(f - 1) < 1e-9 ? m : { ...m, trades: m.trades.map((t) => ({ ...t, rate: r2(t.rate * f), over: Object.fromEntries(Object.entries(t.over).map(([k, v]) => [k, r2(v * f)])) })), allowances: m.allowances.map((a) => ({ ...a, amount: Math.max(0.01, r2(a.amount * f)) })), overtime: m.overtime.map((t) => (t.how === 'factor' ? t : { ...t, value: r2(t.value * f) })) });
/** What an order may be invoiced for: everything but its labor, and of the labor only what was confirmed on site. Null: no labor is linked. */
export async function laborCap(orgId: string, order: string): Promise<{ cap: number; labor: number; confirmed: number } | null> {
    const base = order.replace(/-V\d+$/, ''), l = await of(orgId, 'prj_work_contracts', 'poBase', base); if (!l.length) return null;
    const po = await getDoc(`${root(orgId)}/procurement_orders/${order}`), value = r2(objs(po?.data.lines).reduce((s, y) => s + n(y.total), 0)), labor = Math.min(value, r2(l.reduce((s, c) => s + n(c.data.ordered), 0))); let confirmed = 0; for (const c of l) confirmed += (await recount(orgId, c.id)).confirmed; return { cap: r2(value - labor + Math.min(confirmed, Math.max(labor, l.reduce((s, c) => s + n(c.data.limit), 0)))), labor, confirmed: r2(confirmed) };
}
export const capText = (c: { cap: number; labor: number; confirmed: number }, cur: string) => `This order holds ${cur} ${fmt(c.labor)} of labor. Confirmed attendance is worth ${cur} ${fmt(c.confirmed)}, so at most ${cur} ${fmt(c.cap)} can be invoiced now.`;

// ----- Routes -----

const conOut = (c: Doc, money: boolean) => ({ id: c.id, scope: str(c.data.scope), line: str(c.data.line), vendorId: str(c.data.vendorId), name: str(c.data.name), person: str(c.data.person), email: str(c.data.email), status: str(c.data.status), from: str(c.data.from), to: str(c.data.to), until: str(c.data.until), order: str(c.data.poNumber), orderId: str(c.data.poId), source: str(c.data.source), currency: str(c.data.currency), fx: n(c.data.fx) || 1, limit: money ? n(c.data.limit) : 0, spent: money ? n(c.data.spent) : 0, confirmed: money ? n(c.data.spentConfirmed) : 0, used: n(c.data.limit) > 0 ? Math.round((n(c.data.spent) / n(c.data.limit)) * 1000) / 10 : 0, waiting: n(c.data.waiting), linkAt: str(c.data.linkAt), openedAt: str(c.data.openedAt), place: isObj(c.data.place) ? c.data.place : null, endReason: str(c.data.endReason) });
export const all = async (orgId: string, project: string) => Promise.all((['prj_work_contracts', 'prj_work_days', 'prj_work_people', 'prj_work_overtime'] as const).map((c) => of(orgId, c, 'projectId', project)));
export const prjWorkRoutes = {
    // Every labor line of the project with its cost, and what waits.
    'POST /api/org/prj/work/get': [
        orgRoute('org.prj.work.get', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id), id = x.doc.id, now = await planNow(ctx.orgId, x.doc), lines = linesNow(id, now), [[cons, days, people, extra], set, scopes] = await Promise.all([all(ctx.orgId, id), getDoc(at(ctx.orgId, 'prj_labor', id)), scopeDocs(ctx.orgId, id)]), setup = setupOf(set?.data, x.p), day = today(), plan = now.plan, confirmed = (l: LineNow) => statusOf(scopes, l.item, l.state === 'draft' ? undefined : l.item, now.approved?.rev) === 'confirmed';
            const units = await Promise.all(cons.map((c) => unitOf(ctx.orgId, c, days, people, extra))), whole = units.length ? reportOf(units, day) : null, brief = (l: Unit[]) => { if (!l.length) return null; const { rows: _r, days: _d, ...r } = reportOf(l, day); void _r; void _d; return r; };
            const todo = (key: string) => { const mine = (l: Doc[]) => l.filter((d) => str(d.data.contractId).startsWith(`${key}__`)); return { people: mine(people).filter((p) => str(p.data.status) === 'asked').length, days: mine(days).filter((d) => str(d.data.status) === 'open' && objs(d.data.rows).length && str(d.data.date) < day).length, overtime: mine(extra).filter((e) => str(e.data.status) === 'asked').length, fixes: mine(days).reduce((s, d) => s + objs(d.data.fixes).filter((f) => str(f.status) === 'asked').length, 0) }; };
            return {
                id, name: str(x.p.name), currency: str(x.p.currency), today: day, test: isTest(x.p), rights: x.rt, setup: { ...setup, scenarios: undefined, saved: !!set, gate: x.rt.confirm ? gateView(set?.data) : null }, limit: x.rt.money ? await limitOf(ctx.orgId, x.doc) : null,
                lines: lines.map((l) => ({ scope: l.scope, line: l.line, name: l.name, scopeName: l.scopeName, code: l.code, amount: x.rt.money ? l.amount : 0, targets: l.targetNames, start: l.model.start, end: l.model.end, ready: l.state !== 'draft' && confirmed(l), state: l.state, next: x.rt.money ? l.next : 0, stage: stageOf(l, l.state === 'changed' ? true : confirmed(l)), suppliers: cons.filter((c) => str(c.data.scope) === l.scope && str(c.data.line) === l.line).map((c) => conOut(c, x.rt.money)), report: x.rt.money ? brief(units.filter((u) => u.scope === l.scope && u.line === l.line)) : null, todo: todo(`${id}__${l.scope}__${l.line}`) })),
                unplanned: plan ? plan.items.filter((i) => !i.off && i.scope?.estimate === 'detailed').flatMap((i) => i.scope!.lines.filter((l) => l.kind === 'labor' && !l.labor).map((l) => ({ scope: i.id, line: l.id, name: l.name || 'Labor', scopeName: i.name, amount: x.rt.money ? r2(scopeLineMoney(l, i.scope!.lines)) : 0 }))) : [],
                scopeLabor: x.rt.money && plan ? r2(plan.items.filter((i) => !i.off && i.scope?.estimate === 'detailed').reduce((s, i) => s + scopeBreakdown(i.scope!).labor, 0)) : 0, report: x.rt.money && whole ? (({ rows: _r, ...r }) => (void _r, r))(whole) : null,
            };
        }),
    ],
    'POST /api/org/prj/work/line': [
        orgRoute('org.prj.work.line', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id), id = x.doc.id, l = lineNow(id, await planNow(ctx.orgId, x.doc), ctx.body.scope, ctx.body.line), key = `${id}__${l.scope}__${l.line}`, [[cons0, days0, people0, extra0], set, scopes] = await Promise.all([all(ctx.orgId, id), getDoc(at(ctx.orgId, 'prj_labor', id)), scopeDocs(ctx.orgId, id)]), setup = setupOf(set?.data, x.p), pick = (d: Doc[]) => d.filter((y) => str(y.data.contractId).startsWith(`${key}__`)), cons = cons0.filter((c) => c.id.startsWith(`${key}__`)), days = pick(days0), people = pick(people0), extra = pick(extra0), here = can(ctx, 'PRJ.approve') && (await allowedAt(ctx, ['PRJ.approve'], str(x.p.nodeId), 'write')), rev = isObj(x.p.plan) ? readPlan(x.p.plan).rev : 0;
            const from = goodDay(ctx.body.from) ? ctx.body.from : addDays(today(), -30), to = goodDay(ctx.body.to) ? ctx.body.to : addDays(today(), 1), versions = new Map(await Promise.all(cons.map(async (c) => [c.id, await versionsOf(ctx.orgId, c.id)] as const))), units = await Promise.all(cons.map((c) => unitOf(ctx.orgId, c, days, people, extra, versions.get(c.id)))), rep = x.rt.money && units.length ? reportOf(units, today()) : null, orders = x.rt.edit ? await ordersFor(ctx, x, l) : [], blind = (m: LaborModel) => (x.rt.money ? m : { ...m, trades: m.trades.map((t) => ({ ...t, rate: 0, over: {} })), allowances: m.allowances.map((a) => ({ ...a, amount: 0 })), marginPct: 0, reservePct: 0 });
            const vendors = x.rt.edit ? (solo(ctx, x.p) ? (await runQuery({ from: [{ collectionId: 'vendors' }], where: fieldEq('status', 'approved') }, root(ctx.orgId))).map((v) => ({ id: v.id, name: str(v.data.legalName) || str(v.data.tradingName) || v.id, email: str(o(v.data.contact).email) })) : await Promise.all([...new Map(orders.map((y) => [y.vendorId, y.vendorName])).entries()].map(async ([v, name]) => ({ id: v, name, email: str(o((await getDoc(`${root(ctx.orgId)}/vendors/${v}`))?.data.contact).email) })))) : [];
            return {
                id, name: str(x.p.name), currency: str(x.p.currency), today: today(), test: isTest(x.p), solo: solo(ctx, x.p), rights: x.rt, scope: l.scope, line: l.line, lineName: l.name, scopeName: l.scopeName, code: l.code, amount: x.rt.money ? l.amount : 0, targets: l.targetNames, ready: l.state !== 'draft' && statusOf(scopes, l.item, l.item, rev) === 'confirmed', state: l.state, next: x.rt.money ? l.next : 0, stage: stageOf(l, l.state === 'changed' || statusOf(scopes, l.item, undefined, isObj(x.p.plan) ? rev : undefined) === 'confirmed'), model: blind(l.model), place: setup.place, papers: setup.papers, scenarios: setup.scenarios.filter((s) => str(s.on) === `${l.scope}|${l.line}`).map((s) => ({ id: str(s.id), name: str(s.name), knobs: readKnobs(s.knobs), byName: str(s.byName), at: str(s.at) })),
                orders: orders.map(({ doc: _d, ...y }) => (void _d, y)), vendors,
                suppliers: cons.map((c) => { const v = versions.get(c.id)!, turn = changeTurn(ctx, c.data, here), ch = o(c.data.change); return { ...conOut(c, x.rt.money), terms: v.length ? { rev: v[v.length - 1].rev, from: v[v.length - 1].from, model: blind(v[v.length - 1].model) } : null, versions: v.map((y) => ({ rev: y.rev, from: y.from })), change: str(ch.status) ? { status: str(ch.status), from: str(ch.from), why: str(ch.why), limit: x.rt.money ? n(ch.limit) : 0, model: isObj(ch.model) ? blind(modelOf(ch.model)) : null, byName: str(ch.byName), returnReason: str(ch.returnReason), steps: objs(ch.steps).map((s) => ({ label: `${str(s.level)} ${str(s.positionTitle)}`.trim(), status: str(s.status), byName: str(s.byName) })), turn: { ok: turn.ok, override: turn.override, why: turn.why } } : null, history: objs(c.data.history).slice(-60).reverse().map((h) => ({ at: str(h.at), byName: str(h.byName), action: str(h.action), note: str(h.note), override: h.override === true })) }; }),
                people: people.map(manOf).map((p) => ({ ...p, stop: barred({ ...p, status: 'allowed' }, setup.papers, { status: 'active' }, today()) })).sort((a, b) => a.name.localeCompare(b.name)),
                days: days.sort((a, b) => str(b.data.date).localeCompare(str(a.data.date))).slice(0, 300).map((d) => { const u = units.find((y) => y.id === str(d.data.contractId)), m = u && versionOn(u.versions, str(d.data.date))?.model; return { id: d.id, contract: str(d.data.contractId), date: str(d.data.date), status: str(d.data.status), rows: objs(d.data.rows).map((r) => ({ ...r, approved: u && m ? approvedOn(u, m, str(d.data.date), r as never) : 0 })), blocked: objs(d.data.blocked), fixes: objs(d.data.fixes), decidedByName: str(o(d.data.decided).byName), mine: objs(d.data.rows).some((r) => objs(r.marks).some((k) => str(k.by) === ctx.uid)) && !solo(ctx, d.data) }; }),
                overtime: extra.map((e) => ({ id: e.id, contract: str(e.data.contractId), date: str(e.data.date), hours: n(e.data.hours), people: strs(e.data.people), why: str(e.data.why), status: str(e.data.status), byName: str(o(e.data.asked).byName), late: e.data.late === true, decidedByName: str(o(e.data.decided).byName), mine: str(o(e.data.asked).by) === ctx.uid && !solo(ctx, e.data) })).sort((a, b) => b.date.localeCompare(a.date)),
                report: rep ? { at: nowIso(), from, to, ...rep, rows: rep.rows.filter((w) => w.date >= from && w.date <= to).slice(-5000).map((w) => ({ date: w.date, name: w.name, contractor: w.unit.name, trade: w.tradeName, hours: r2(w.hours), normal: r2(w.normal), overtime: r2(Object.values(w.over).reduce((s, v) => s + v, 0)), unpaid: r2(w.unpaid ?? 0), stopped: r2(w.stopped ?? 0), idle: r2(w.idle), labor: r2(w.labor), overtimePay: r2(w.overtime), allowances: r2(w.extra), cost: r2(w.cost), confirmed: w.confirmed, notes: w.notes })) } : null,
            };
        }),
    ],
    // The template for new labor plans, the place where people sign in, and the papers they need.
    'POST /api/org/prj/work/setup': [
        orgRoute('org.prj.work.setup', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id); if (ctx.body.read === true) { const s = setupOf((await getDoc(at(ctx.orgId, 'prj_labor', x.doc.id)))?.data, x.p); return { model: s.model, place: s.place, papers: s.papers, limit: x.rt.money ? await limitOf(ctx.orgId, x.doc) : null }; }
            const onlyLimit = ctx.body.laborPct !== undefined && ['model', 'place', 'papers'].every((k) => ctx.body[k] === undefined); if (ctx.body.laborPct !== undefined && !x.rt.limit) throw new HttpError(403, 'The sponsor, or whoever sets the labor limit, does this. Never the project manager.'); may(x, x.rt.edit || onlyLimit, 'The project manager and the project team do this.'); const set = await getDoc(at(ctx.orgId, 'prj_labor', x.doc.id)), now = setupOf(set?.data, x.p), b = ctx.body, said: string[] = [], patch: Obj = {};
            if (b.model !== undefined) { const m = oneRule(run(() => readLabor({ ...o(b.model), trades: [], allowances: [], crews: [] }))); patch.template = m; said.push('template for labor plans'); }
            if (b.place !== undefined) { const p = run(() => readPlace(b.place)); patch.place = p; said.push(p ? `place ${p.name}, ${p.radius} m, before ${now.place ? `${now.place.name}, ${now.place.radius} m` : 'none'}` : 'place removed'); }
            if (b.papers !== undefined) { const l = objs(b.papers).slice(0, 12).map((p, i) => ({ id: /^P\d{1,3}$/.test(str(p.id)) ? str(p.id) : `P${100 + i}`, name: line(p.name, 60) })); if (l.some((p) => p.name.length < 3) || new Set(l.map((p) => p.id)).size !== l.length) throw new HttpError(400, 'Enter a name for every paper.'); patch.papers = l; said.push(`papers: ${l.map((p) => p.name).join(', ') || 'none'}`); }
            if (b.laborPct !== undefined) { const p = b.laborPct === null || b.laborPct === '' ? null : r2(Number(b.laborPct)), why = reason(b, 'Give the reason'), was = Number(set?.data.laborPct) || 0; if (p !== null && !(p > 0 && p <= 100)) throw new HttpError(400, 'Enter 1 to 100% of the budget, or nothing for no limit.'); patch.laborPct = p; said.push(`labor limit ${was ? `${was}%` : 'none'} to ${p === null ? 'none' : `${p}%`} of the budget: ${why}`); }
            if (!said.length) throw new HttpError(400, 'Nothing has changed.'); await put(ctx, 'prj_labor', x.doc.id, set, { ...set?.data, ...testMark(ctx, false, x.p), projectId: x.doc.id, projectName: str(x.p.name), nodeId: str(x.p.nodeId), ...patch }, 'labor setup changed', x.doc.id, said.join('. ')); return { ok: true };
        }),
    ],
    'POST /api/org/prj/work/scenario': [
        orgRoute('org.prj.work.scenario', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id); may(x, x.rt.edit, 'The project manager and the project team do this.'); const l = lineNow(x.doc.id, await planNow(ctx.orgId, x.doc), ctx.body.scope, ctx.body.line), set = await getDoc(at(ctx.orgId, 'prj_labor', x.doc.id)), had = objs(set?.data.scenarios), drop = str(ctx.body.remove), base = { ...set?.data, ...testMark(ctx, false, x.p), projectId: x.doc.id, projectName: str(x.p.name), nodeId: str(x.p.nodeId) };
            if (drop) { const s = had.find((y) => str(y.id) === drop); if (!s) throw new HttpError(404, 'This simulation is not there any more.'); await put(ctx, 'prj_labor', x.doc.id, set, { ...base, scenarios: had.filter((y) => y !== s) }, 'simulation removed', x.doc.id, str(s.name)); return { ok: true }; }
            const name = line(ctx.body.name, 60), on = `${l.scope}|${l.line}`; if (name.length < 3) throw new HttpError(400, 'Enter a name for this simulation.'); if (had.filter((y) => str(y.on) === on).length >= 12) throw new HttpError(409, 'Keep 12 simulations at most. Remove one first.');
            await put(ctx, 'prj_labor', x.doc.id, set, { ...base, scenarios: [...had, { id: `Q${Math.max(0, ...had.map((y) => n(str(y.id).slice(1)))) + 1}`, on, name, knobs: readKnobs(ctx.body.knobs), byName: nameOfUser(ctx.me), at: nowIso() }] }, 'simulation kept', x.doc.id, `${l.code} ${name}`); return { ok: true };
        }),
    ],
    // A supplier on a labor line: added with its order and terms, its link, its end.
    'POST /api/org/prj/work/supplier': [
        orgRoute('org.prj.work.supplier', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id); may(x, x.rt.edit, 'The project manager and the project team do this.'); const b = ctx.body, act = str(b.action), pid = x.doc.id, alone = solo(ctx, x.p);
            const contact = async () => { const person = line(b.person, 80), email = line(b.email, 120).toLowerCase(), until = str(b.until); if (person.length < 3) throw new HttpError(400, 'Enter the person at the supplier.'); if (!EMAIL.test(email)) throw new HttpError(400, 'Enter a valid email address.'); if (!goodDay(until) || until < today()) throw new HttpError(400, 'Enter until when the link works: today or later.'); if (!alone && (await orgUsers(ctx.orgId)).some((u) => str(u.data.email).toLowerCase() === email)) throw new HttpError(400, 'This address belongs to someone of your organization. Enter the address of the supplier.'); return { person, email, until }; };
            if (act === 'add') {
                const l = lineOf(x, b.scope, b.line), plan = readPlan(x.p.plan), who = await contact(), from = str(b.from), vendor = /^[A-Za-z0-9_-]{1,40}$/.test(str(b.vendorId)) ? await getDoc(`${root(ctx.orgId)}/vendors/${str(b.vendorId)}`) : null; if (!vendor || str(vendor.data.status) !== 'approved') throw new HttpError(400, 'Choose an approved supplier.'); if (!goodDay(from)) throw new HttpError(400, 'Enter the first day of this supplier.');
                if (statusOf(await scopeDocs(ctx.orgId, pid), l.item, l.item, plan.rev) !== 'confirmed') throw new HttpError(409, `${l.scopeName} waits for the project manager and the sponsor. Its labor plan is approved with it.`);
                const po = (await ordersFor(ctx, x, l, vendor.id)).find((y) => y.id === str(b.poId)); if (!po && (str(b.poId) || !alone)) throw new HttpError(409, 'Choose an order in force of this supplier for this scope. People come on site only after the order.');
                const cons = (await of(ctx.orgId, 'prj_work_contracts', 'projectId', pid)).filter((c) => str(c.data.scope) === l.scope && str(c.data.line) === l.line); if (cons.some((c) => str(c.data.vendorId) === vendor.id && str(c.data.status) === 'active')) throw new HttpError(409, 'This supplier is on this labor line already.');
                const currency = po?.currency || str(x.p.currency), fx = currency === str(x.p.currency) ? 1 : await fxRate(currency, str(x.p.currency)), quoted = po ? await quotedFor(ctx, po.doc, `${pid}|${l.scope}|${l.line}`) : null, terms = quoted ?? inCurrency({ ...l.model, reservePct: 0 }, 1 / fx), worth = r2(estimate(terms).sum.total), asked = b.limit === undefined || b.limit === '' ? worth : r2(n(b.limit)); if (!(asked > 0)) throw new HttpError(400, 'Enter the value of the labor in this order.');
                if (po && asked > po.value + 0.005) throw new HttpError(409, `The labor cannot be worth more than the order lines it is part of, ${currency} ${fmt(po.value)}. Two suppliers or orders share the labor: enter the part of this one.`); if (asked > worth * 1.0001 + 0.01) throw new HttpError(409, `The approved terms come to ${currency} ${fmt(worth)}. More than that needs an approved change.`);
                const id = `${pid}__${l.scope}__${l.line}__K${Math.max(0, ...cons.map((c) => n(c.id.split('__K')[1]))) + 1}`, name = str(vendor.data.legalName) || str(vendor.data.tradingName) || vendor.id;
                if (!(await writeDoc(`${at(ctx.orgId, 'prj_work_contracts', id)}/versions/1`, { rev: 1, from: mondayOf(from), model: terms as unknown as Fields, currency, source: quoted ? 'quotation' : 'plan', ...by(ctx) }, { exists: false }))) throw new HttpError(409, 'Try again in a moment.');
                await put(ctx, 'prj_work_contracts', id, null, { ...testMark(ctx, false, x.p), projectId: pid, projectName: str(x.p.name), nodeId: str(x.p.nodeId), scope: l.scope, line: l.line, lineName: l.name, code: l.code, vendorId: vendor.id, name, ...who, poId: po?.id ?? '', poBase: po ? po.id.replace(/-V\d+$/, '') : '', poNumber: po?.number ?? '', currency, fx, source: quoted ? 'quotation' : 'plan', ordered: asked, limit: asked, from, to: '', status: 'active', rev: 1, spent: 0, spentConfirmed: 0, waiting: 0, createdAt: nowIso() }, 'supplier added', pid, `${l.code} ${name}${po ? `, ${po.number}` : ''}, terms of the ${quoted ? 'quotation' : 'plan'}, labor ${currency} ${fmt(asked)}, from ${from}`, !po); return { ok: true, contract: id };
            }
            const c = await contractAt(ctx, x, b.contract), name = str(c.data.name);
            if (act === 'edit') { const who = await contact(), moved = who.email !== str(c.data.email); await put(ctx, 'prj_work_contracts', c.id, c, { ...c.data, ...who, ...(moved ? { linkId: '', linkAt: '' } : {}) }, 'supplier changed', pid, `${name}, ${who.person}, ${maskEmail(who.email)}, until ${who.until}`); if (moved) await endLink(str(c.data.linkId)); return { ok: true }; }
            if (act === 'place') { const p = run(() => readPlace(b.place)); await put(ctx, 'prj_work_contracts', c.id, c, { ...c.data, place: p as unknown as Fields }, 'own place', pid, `${name}: ${p ? `${p.name}, ${p.radius} m` : 'the place of the project'}`); return { ok: true }; }
            if (act === 'end') { const why = reason(b, 'Give the reason'), to = str(b.to); if (!goodDay(to) || to < str(c.data.from)) throw new HttpError(400, 'Enter the last day of this supplier.'); if (str(o(c.data.change).status) === 'review') throw new HttpError(409, 'A change of its terms waits for approval. Take it back first.'); const late = (await of(ctx.orgId, 'prj_work_days', 'contractId', c.id)).find((d) => str(d.data.date) > to && objs(d.data.rows).length); if (late) throw new HttpError(409, `People were on site on ${str(late.data.date)}. The last day cannot be before it.`); await put(ctx, 'prj_work_contracts', c.id, c, { ...c.data, to, endReason: why, ...(to < today() ? { status: 'ended', linkId: '' } : {}) }, 'supplier ends', pid, `${name}, last day ${to}: ${why}`); if (to < today()) { await endLink(str(c.data.linkId)); for (const p of await of(ctx.orgId, 'prj_work_people', 'contractId', c.id)) await endLink(str(p.data.linkId)); } return { ok: true }; }
            if (act === 'seen') { await put(ctx, 'prj_work_contracts', c.id, c, { ...c.data, seenAt80: n(c.data.limit) }, 'cost warning seen', pid, `${name}: ${fmt(n(c.data.spent))} of ${fmt(n(c.data.limit))}`); return { ok: true }; }
            if (act !== 'link') throw new HttpError(400, 'Unknown action.'); if (str(c.data.status) !== 'active') throw new HttpError(409, 'This supplier has ended.');
            const r = await makeLink(ctx, { kind: 'supplier', projectId: pid, contractId: c.id }, str(c.data.linkId), { email: str(c.data.email), subject: `People on site for ${str(x.p.name)}`, html: (url) => `<p>Dear ${esc(str(c.data.person))},</p><p>${esc(buyer(ctx.org))} asks ${esc(name)} to register the people for ${esc(str(c.data.lineName))}, ${esc(str(x.p.name))}.</p><p><a href="${url}">Open the page</a></p><p>You need a code each time. It is sent to this address. The page works until ${esc(str(c.data.until))}.</p>` }, isTest(x.p));
            const fresh = (await getDoc(at(ctx.orgId, 'prj_work_contracts', c.id)))!; await put(ctx, 'prj_work_contracts', c.id, fresh, { ...fresh.data, linkId: r.id, linkAt: nowIso() }, 'supplier link made', pid, `${name}, ${maskEmail(str(c.data.email))}`); return { ok: true, token: r.token, url: r.url, mailed: r.mailed };
        }),
    ],
    // New terms from a Monday, or a higher limit: asked by the team, decided by the chart of authority.
    'POST /api/org/prj/work/change': [
        orgRoute('org.prj.work.change', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id), b = ctx.body, act = str(b.action), c = await contractAt(ctx, x, b.contract), ch = o(c.data.change), name = str(c.data.name), pid = x.doc.id;
            if (act === 'send') {
                may(x, x.rt.edit, 'The project manager and the project team do this.'); if (str(c.data.status) !== 'active') throw new HttpError(409, 'This supplier has ended.'); if (str(ch.status) === 'review') throw new HttpError(409, 'A change waits for approval already.'); sure(b, 'the new terms and the value are right'); const why = reason(b, 'Say what changes and why'), limit = r2(n(b.limit)), versions = await versionsOf(ctx.orgId, c.id), last = versions[versions.length - 1], from = str(b.from), model = isObj(b.model) ? oneRule(run(() => readLabor(b.model)), last.model) : null, fresh = model && JSON.stringify(model) !== JSON.stringify(last.model) ? model : null;
                if (!fresh && Math.abs(limit - n(c.data.limit)) < 0.005) throw new HttpError(400, 'Nothing has changed.'); if (!(limit > 0) || limit < n(c.data.spent)) throw new HttpError(400, `The value cannot be less than what was used, ${fmt(n(c.data.spent))}.`);
                if (fresh) { if (!goodDay(from) || mondayOf(from) !== from || from <= last.from) throw new HttpError(400, `The new terms start on a Monday after ${last.from}.`); const held = (await of(ctx.orgId, 'prj_work_days', 'contractId', c.id)).filter((d) => str(d.data.status) === 'confirmed' && str(d.data.date) >= from).map((d) => str(d.data.date)).sort().pop(); if (held) throw new HttpError(409, `Attendance is confirmed until ${held}. Choose a later Monday.`); for (const t of last.model.trades) if (!fresh.trades.some((y) => y.id === t.id)) throw new HttpError(400, `${t.name} stays in the terms, because people may be registered with it.`); }
                const more = Math.max(0, limit - n(c.data.limit)), own = str(ctx.org.data.currencyCode), orgAmount = r2(more * (str(c.data.currency) === own ? 1 : await fxRate(str(c.data.currency), own))), units = await unitsOf(ctx.orgId), alone = solo(ctx, x.p) && ctx.role === 'org_super_admin', steps = await levelSteps(ctx, ctx.uid, orgAmount, leOf(units, str(x.p.nodeId))?.id, str(x.p.nodeId), alone, 'PRJ.approve');
                if (fresh) { const over = excess(fresh, last.model); if (over) throw new HttpError(400, over); }
                await put(ctx, 'prj_work_contracts', c.id, c, { ...c.data, change: { status: 'review', ...by(ctx), why, limit, from: fresh ? from : '', model: fresh as unknown as Fields, steps, orgAmount } }, 'change of terms sent', pid, `${name}: ${fresh ? `new terms from ${from}, ` : ''}value ${fmt(n(c.data.limit))} to ${fmt(limit)} ${str(c.data.currency)}. ${why}`, !!ctx.bypassed?.length); return { ok: true };
            }
            if (act === 'back') { if (str(ch.status) !== 'review' || (str(ch.by) !== ctx.uid && !x.rt.edit)) throw new HttpError(409, 'There is nothing to take back.'); await put(ctx, 'prj_work_contracts', c.id, c, { ...c.data, change: null }, 'change of terms taken back', pid, name); return { ok: true }; }
            const here = can(ctx, 'PRJ.approve') && (await allowedAt(ctx, ['PRJ.approve'], str(x.p.nodeId), 'write')), turn = changeTurn(ctx, c.data, here); if (!turn.ok || !changeStep(c.data)) throw new HttpError(403, turn.why || 'Nothing waits for your decision here.'); if (turn.override) bypass(ctx, 'prj.work.change');
            if (act === 'return') { const why = reason(b, 'Say what must change'); await put(ctx, 'prj_work_contracts', c.id, c, { ...c.data, change: { ...ch, status: 'returned', returnReason: why, steps: [] } }, 'change of terms returned', pid, `${name}: ${why}`, turn.override); return { ok: true }; }
            if (act !== 'approve') throw new HttpError(400, 'Unknown action.'); sure(b, 'you checked the terms and the value'); let done = false; const steps = objs(ch.steps).map((y) => { if (done || str(y.status) !== 'pending') return y; done = true; return { ...y, status: 'approved', ...by(ctx) }; });
            if (steps.some((y) => str(y.status) !== 'approved')) { await put(ctx, 'prj_work_contracts', c.id, c, { ...c.data, change: { ...ch, steps } }, 'change of terms, level approved', pid, name, turn.override); return { ok: true }; }
            let rev = n(c.data.rev); if (isObj(ch.model)) { rev++; if (!(await writeDoc(`${at(ctx.orgId, 'prj_work_contracts', c.id)}/versions/${rev}`, { rev, from: str(ch.from), model: ch.model, currency: str(c.data.currency), source: 'change', why: str(ch.why), ...by(ctx) } as Fields, { exists: false }))) throw new HttpError(409, 'Someone else decided this. Reload the page.'); }
            await put(ctx, 'prj_work_contracts', c.id, c, { ...c.data, rev, limit: n(ch.limit), change: null, seenAt80: 0 }, 'change of terms approved', pid, `${name}: ${isObj(ch.model) ? `version ${rev} from ${str(ch.from)}, ` : ''}value ${fmt(n(ch.limit))} ${str(c.data.currency)}. ${str(ch.why)}`, turn.override); return { ok: true, active: true };
        }),
    ],
    'POST /api/org/prj/work/people': [
        orgRoute('org.prj.work.people', 'PRJ.view', async (ctx) => {
            await rateLimit('prj-work', ctx.uid, 900, 3600); const x = await open(ctx, ctx.body.id), b = ctx.body, act = str(b.action), c = await contractAt(ctx, x, b.contract), pid = x.doc.id, setup = setupOf((await getDoc(at(ctx.orgId, 'prj_labor', pid)))?.data); may(x, x.rt.edit || x.rt.confirm, 'The project team decides who comes on site.');
            if (act === 'save') { if (str(b.worker)) { const man = await manAt(ctx, c, b.worker); await changeMan(ctx.orgId, c, man, o(b.man), setup.papers, by(ctx)); await record(ctx, 'org.prj.work.person_changed', pid, `${str(c.data.name)}, ${line(o(b.man).name, 80)}`); return { ok: true }; } const w = await addMan(ctx.orgId, c, o(b.man), setup.papers, by(ctx)); await record(ctx, 'org.prj.work.person_added', pid, `${str(c.data.name)}, ${line(o(b.man).name, 80)}`); return { ok: true, worker: w }; }
            if (act === 'link' || act === 'phone') {
                const man = await manAt(ctx, c, b.worker), m = manOf(man); if (m.status !== 'allowed') throw new HttpError(409, 'Allow this person on site first.'); if (!m.email) throw new HttpError(409, `${m.name} has no email address. The site supervisor signs them in.`); if (!placeOf(c.data, setup)) throw new HttpError(409, 'Set the place of the project first. People sign in only there.');
                const r = await personLink(ctx, x, c, man, act === 'phone'); return { ok: true, ...r };
            }
            const next = ({ allow: 'allowed', refuse: 'refused', stop: 'stopped', restrict: 'restricted' } as Record<string, string>)[act]; if (!next) throw new HttpError(400, 'Unknown action.'); const why = act === 'allow' ? str(b.note).slice(0, 300) : reason(b, 'Give the reason'), ids = [...new Set(strs(b.workers))].slice(0, 100); if (!ids.length) throw new HttpError(400, 'Choose at least one person.'); if (act === 'allow') sure(b, 'you checked the papers of these people');
            const men = await Promise.all(ids.map((w) => manAt(ctx, c, w))), out: Obj[] = []; for (const d of men) { const m = manOf(d); if (act === 'allow') { const gap = barred({ ...m, status: 'allowed', from: '', to: '' }, setup.papers, { status: 'active' }, today()); if (gap) throw new HttpError(409, gap); if (str(o(d.data.askedBy).by) === ctx.uid) { if (!solo(ctx, d.data)) throw new HttpError(403, `You registered ${m.name}, so someone else allows them.`); bypass(ctx, 'prj.work.allow_own'); } } }
            for (const d of men) { const s = str(d.data.status); if (act === 'allow' ? s === 'allowed' : act === 'stop' ? !['allowed', 'restricted'].includes(s) : act === 'restrict' ? s !== 'allowed' : s !== 'asked') continue; await put(ctx, 'prj_work_people', d.id, d, { ...d.data, status: next, statusWhy: act === 'allow' ? '' : why, ...(act === 'stop' ? { to: today(), linkId: '', passkey: null } : {}), ...(act === 'allow' && s === 'stopped' ? { to: '' } : {}) }, `person ${next}`, pid, `${str(d.data.name)}, ${str(c.data.name)}${why ? `: ${why}` : ''}`, !!ctx.bypassed?.length); if (act === 'stop') await endLink(str(d.data.linkId)); else if (act === 'allow' && s !== 'restricted' && str(d.data.email) && placeOf(c.data, setup)) out.push({ name: str(d.data.name), ...(await personLink(ctx, x, c, (await getDoc(at(ctx.orgId, 'prj_work_people', d.id)))!, false)) }); }
            await recount(ctx.orgId, c.id); return { ok: true, links: out.filter((l) => l.mailed !== true) };
        }),
    ],
    // The site supervisor signs someone in or out who cannot do it, enters standby, rework and travel, or corrects a time.
    'POST /api/org/prj/work/mark': [
        orgRoute('org.prj.work.mark', 'PRJ.view', async (ctx) => {
            await rateLimit('prj-work', ctx.uid, 900, 3600); const x = await open(ctx, ctx.body.id), b = ctx.body, c = await contractAt(ctx, x, b.contract), man = manOf(await manAt(ctx, c, b.worker)), date = str(b.date), why = reason(b, 'Say why you enter this'), pid = x.doc.id; may(x, x.rt.site, 'The site supervisor or the project team does this.');
            const setup = setupOf((await getDoc(at(ctx.orgId, 'prj_labor', pid)))?.data), v = versionOn(await versionsOf(ctx.orgId, c.id), date); if (!v) throw new HttpError(409, 'The terms of this supplier are not in force yet.'); const m = v.model, presence = str(b.presence) || 'present', start = str(b.start), end = str(b.end), shift = str(b.shift) || man.shift, s = m.shifts.find((y) => y.id === shift); if (!goodDay(date) || date > addDays(today(), 1)) throw new HttpError(400, 'Choose today or an earlier day.'); if (!(presence in PRESENCE)) throw new HttpError(400, 'Choose present, travel, absent, sick or leave.'); if (!s) throw new HttpError(400, 'Choose the shift.');
            const here = presence === 'present'; if (here && (!goodTime(start) || (end && !goodTime(end)) || start === end)) throw new HttpError(400, 'Check the time in and the time out.'); const brk = here ? (b.breakMin === undefined || b.breakMin === '' ? (end ? longBreak(m, shift, start, end) : 0) : Math.round(n(b.breakMin))) : 0; if (brk < 0 || brk > 480) throw new HttpError(400, 'Check the break.');
            const stops = here ? objs(b.stops).filter((y) => n(y.hours) > 0).map((y) => { if (!m.stops.some((z) => z.id === str(y.id)) || n(y.hours) > 24) throw new HttpError(400, 'Check the standby and rework hours.'); return { id: str(y.id), hours: r2(n(y.hours)) }; }) : [], qty: Obj = {}; for (const a of m.allowances) if ((a.per === 'km' || a.per === 'trip') && str(o(b.qty)[a.id]) !== '') { const q = n(o(b.qty)[a.id]); if (q < 0 || q > 5000) throw new HttpError(400, `${a.name}: check the number.`); qty[a.id] = q; }
            const day = await getDoc(at(ctx.orgId, 'prj_work_days', `${c.id}__${date}`)), had = objs(day?.data.rows).find((r) => str(r.worker) === man.id), coming = (here || presence === 'travel') && !had; if (coming) { const stop = barred(man.status === 'stopped' ? { ...man, status: 'allowed' } : man, setup.papers, c.data, date) || (here && !end ? await elsewhere(ctx.orgId, pid, c.id, man, date) : ''); if (stop) throw new HttpError(409, stop); }
            // Someone who did not sign in themselves is seen: a photo shows who came.
            if (here && !had && !b.photo) throw new HttpError(400, `Take a photo of ${man.name}.`); const photo = b.photo ? await fileIn(ctx.orgId, c.data, c.id, b.photo, by(ctx), `On site ${date}, ${man.name}`) : '', mark = { ...by(ctx), what: had ? 'corrected by the project' : 'signed in by the project', reason: why, photo, start, end };
            await onDay(ctx.orgId, c, date, (rows, d) => { notConfirmed(d); const was = rows.find((r) => str(r.worker) === man.id), row = { ...(was ?? { worker: man.id, name: man.name, trade: man.trade, person: personKey(man.name, man.badge), ...(man.stay ? { stay: man.stay } : {}), scope: str(c.data.scope), note: '', marks: [] }), presence, shift, start: here ? start : '', end: here ? end : '', breakMin: brk, stops, qty, marks: [...objs(was?.marks), mark].slice(-20) }; return { patch: { rows: was ? rows.map((r) => (r === was ? row : r)) : [...rows, row] }, entry: { ...by(ctx), action: mark.what, note: `${man.name}: ${was ? `${str(was.presence)} ${str(was.start)}-${str(was.end)} to ` : ''}${presence} ${start}-${end}. ${why}`.slice(0, 400) } }; });
            await record(ctx, 'org.prj.work.marked', pid, `${str(c.data.name)}, ${man.name}, ${date}: ${mark.what}, ${presence} ${start}-${end}. ${why}`.slice(0, 400)); await recount(ctx.orgId, c.id); return { ok: true };
        }),
    ],
    'POST /api/org/prj/work/days': [
        orgRoute('org.prj.work.days', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id), b = ctx.body, act = str(b.action), ids = [...new Set(strs(b.days))].slice(0, 60), touched = new Set<string>(); may(x, x.rt.confirm, 'The project manager or whoever confirms attendance does this.'); if (!['confirm', 'reopen'].includes(act)) throw new HttpError(400, 'Unknown action.'); if (!ids.length) throw new HttpError(400, 'Choose at least one day.'); const why = act === 'reopen' ? reason(b, 'Give the reason') : ''; if (act === 'confirm') sure(b, 'these people were on site at these times');
            const docs = await Promise.all(ids.map((d) => (d.startsWith(`${x.doc.id}__`) && /^[A-Z0-9_]+__\d{4}-\d{2}-\d{2}$/.test(d) ? getDoc(at(ctx.orgId, 'prj_work_days', d)) : null)));
            for (const d of docs) { if (!d || str(d.data.projectId) !== x.doc.id) throw new HttpError(404, 'A day is not there any more. Reload the page.'); const t = `${str(d.data.contractName)}, ${str(d.data.date)}`, rows = objs(d.data.rows); if (str(d.data.status) !== (act === 'reopen' ? 'confirmed' : 'open')) throw new HttpError(409, `${t}: this day was decided already.`); if (act === 'reopen') continue; const still = rows.filter((r) => str(r.presence) === 'present' && !str(r.end)); if (still.length) throw new HttpError(409, `${t}: ${still.slice(0, 3).map((r) => str(r.name)).join(', ')} did not sign out. The supervisor enters the time first.`); if (objs(d.data.fixes).some((f) => str(f.status) === 'asked')) throw new HttpError(409, `${t}: decide the correction that the supplier asked for first.`); if (!rows.length) throw new HttpError(409, `${t}: nobody was on site.`); if (rows.some((r) => objs(r.marks).some((k) => str(k.by) === ctx.uid))) { if (!solo(ctx, d.data)) throw new HttpError(403, `${t}: you signed someone in, so someone else confirms this day.`); bypass(ctx, 'prj.work.confirm_own'); } }
            for (const d of docs) { await put(ctx, 'prj_work_days', d!.id, d, { ...d!.data, status: act === 'confirm' ? 'confirmed' : 'open', decided: act === 'confirm' ? by(ctx) : null }, act === 'confirm' ? 'day confirmed' : 'day opened again', x.doc.id, `${str(d!.data.contractName)}, ${str(d!.data.lineName)}, ${str(d!.data.date)}${why ? `: ${why}` : ''}`, !!ctx.bypassed?.length); touched.add(str(d!.data.contractId)); }
            for (const c of touched) await recount(ctx.orgId, c); return { ok: true, count: docs.length };
        }),
    ],
    // A correction that the supplier asked for.
    'POST /api/org/prj/work/fix': [
        orgRoute('org.prj.work.fix', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id), b = ctx.body, yes = b.accept === true, c = await contractAt(ctx, x, b.contract), date = str(b.date); may(x, x.rt.confirm, 'The project manager or whoever confirms attendance does this.'); const why = yes ? str(b.note).slice(0, 300) : reason(b, 'Give the reason'); if (!goodDay(date)) throw new HttpError(400, 'Choose the day.'); if (yes) sure(b, 'the correction is right'); const m = versionOn(await versionsOf(ctx.orgId, c.id), date)?.model;
            await onDay(ctx.orgId, c, date, (rows, d) => { const f = objs(d.fixes).find((y) => str(y.id) === str(b.fix) && str(y.status) === 'asked'); if (!f || !m) throw new HttpError(409, 'This correction was decided already.'); if (yes) notConfirmed(d); const mark = { ...by(ctx), what: 'correction of the supplier accepted', reason: str(f.why), start: str(f.start), end: str(f.end) }; return { patch: { fixes: objs(d.fixes).map((y) => (y === f ? { ...y, status: yes ? 'accepted' : 'refused', decided: by(ctx), answer: why } : y)), ...(yes ? { rows: rows.map((r) => (str(r.worker) === str(f.worker) ? { ...r, presence: 'present', start: str(f.start), end: str(f.end), breakMin: longBreak(m, str(r.shift), str(f.start), str(f.end)), marks: [...objs(r.marks), mark].slice(-20) } : r)) } : {}) }, entry: { ...by(ctx), action: yes ? 'correction accepted' : 'correction refused', note: `${str(f.name)} ${str(f.start)}-${str(f.end)}. ${why}` } }; });
            await record(ctx, 'org.prj.work.fix', x.doc.id, `${str(c.data.name)}, ${date}: ${yes ? 'accepted' : `refused, ${why}`}`); await recount(ctx.orgId, c.id); return { ok: true };
        }),
    ],
    'POST /api/org/prj/work/overtime': [
        orgRoute('org.prj.work.overtime', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id), b = ctx.body, act = str(b.action); if (act === 'ask') { may(x, x.rt.site, 'The site supervisor or the project team does this.'); const c = await contractAt(ctx, x, b.contract), id = await askOvertime(ctx.orgId, c, b, by(ctx)); await record(ctx, 'org.prj.work.overtime_asked', x.doc.id, `${str(c.data.name)}, ${str(b.date)}, ${n(b.hours)} h: ${line(b.note, 200)}`); return { ok: true, id }; }
            may(x, x.rt.confirm, 'The project manager or whoever confirms attendance does this.'); const d = str(b.overtime).startsWith(`${x.doc.id}__`) && /^[A-Za-z0-9_-]+$/.test(str(b.overtime)) ? await getDoc(at(ctx.orgId, 'prj_work_overtime', str(b.overtime))) : null; if (!d || str(d.data.status) !== 'asked') throw new HttpError(409, 'This overtime was decided already.'); if (!['approve', 'refuse'].includes(act)) throw new HttpError(400, 'Unknown action.'); const why = act === 'refuse' ? reason(b, 'Give the reason') : str(b.note).slice(0, 300); if (str(o(d.data.asked).by) === ctx.uid) { if (!solo(ctx, d.data)) throw new HttpError(403, 'You asked for it, so someone else decides.'); bypass(ctx, 'prj.work.overtime_own'); }
            const day = await getDoc(at(ctx.orgId, 'prj_work_days', `${str(d.data.contractId)}__${str(d.data.date)}`)); if (act === 'approve' && str(day?.data.status) === 'confirmed') throw new HttpError(409, 'This day is confirmed already. Open it again first.');
            await put(ctx, 'prj_work_overtime', d.id, d, { ...d.data, status: act === 'approve' ? 'approved' : 'refused', decided: by(ctx), answer: why }, `overtime ${act === 'approve' ? 'approved' : 'refused'}`, x.doc.id, `${str(d.data.contractName)}, ${str(d.data.date)}, ${n(d.data.hours)} h${d.data.late === true ? ', after it was worked' : ''}${why ? `: ${why}` : ''}`, !!ctx.bypassed?.length); await recount(ctx.orgId, str(d.data.contractId)); return { ok: true };
        }),
    ],
    'POST /api/org/prj/work/file': [
        orgRoute('org.prj.work.file', 'PRJ.view', async (ctx) => {
            const x = await open(ctx, ctx.body.id), k = str(ctx.body.file), f = /^[A-Za-z0-9]{10,40}$/.test(k) ? await getDoc(at(ctx.orgId, 'prj_work_files', k)) : null; if (!x.rt.site || !f || str(f.data.projectId) !== x.doc.id) throw new HttpError(404, 'File not found.'); await record(ctx, 'org.prj.work.file_view', x.doc.id, str(f.data.what)); return { name: str(f.data.name), type: str(f.data.type), data: str(f.data.data) };
        }),
    ],
};
export async function askOvertime(orgId: string, c: Doc, b: Obj, who: Obj): Promise<string> {
    const date = str(b.date), hours = r2(n(b.hours)), why = line(b.note, 300), people = [...new Set(strs(b.people))].slice(0, 500), v = versionOn(await versionsOf(orgId, c.id), date); if (!goodDay(date) || date < addDays(today(), -14) || date > addDays(today(), 60)) throw new HttpError(400, 'Choose a day up to 2 weeks back or 60 days ahead.'); if (!(hours > 0) || hours > 16) throw new HttpError(400, 'Enter the overtime hours of each person, 16 at most.'); if (why.length < 10) throw new HttpError(400, 'Say why, in at least 10 characters.'); if (!v || str(c.data.status) !== 'active') throw new HttpError(409, 'This supplier is not on site.');
    if (hours > v.model.limits.day) throw new HttpError(400, `The longest working day is ${v.model.limits.day} hours.`); const known = await of(orgId, 'prj_work_people', 'contractId', c.id); if (people.some((p) => !known.some((k) => str(k.data.workerId) === p))) throw new HttpError(400, 'Choose people of this supplier.'); const day = await getDoc(at(orgId, 'prj_work_days', `${c.id}__${date}`)); if (str(day?.data.status) === 'confirmed') throw new HttpError(409, 'This day is confirmed already.');
    // Nobody is asked to work longer than the longest day, whatever the reason.
    const team = known.filter((k) => str(k.data.status) === 'allowed' && (!people.length || people.includes(str(k.data.workerId)))), m = v.model, top = Math.max(0, ...team.map((k) => normalMinutes(m, m.shifts.find((s) => s.id === str(k.data.shift)), dayInfo(m, date)) / 60 + plannedExtra(m, str(k.data.trade), str(k.data.shift), date))), had = (await of(orgId, 'prj_work_overtime', 'contractId', c.id)).filter((e) => str(e.data.date) === date && ['asked', 'approved'].includes(str(e.data.status)) && (!people.length || !strs(e.data.people).length || strs(e.data.people).some((p) => people.includes(p)))).reduce((s, e) => s + n(e.data.hours), 0);
    if (top + had + hours > m.limits.day + 1e-9) throw new HttpError(400, `This would be ${r2(top + had + hours)} hours in the day. The longest is ${m.limits.day}, so at most ${Math.max(0, r2(m.limits.day - top - had))} more.`);
    const id = `${c.id}__${date}__${newToken().token.replace(/[-_]/g, '').slice(0, 8)}`; if (!(await writeDoc(at(orgId, 'prj_work_overtime', id), { contractId: c.id, contractName: str(c.data.name), projectId: str(c.data.projectId), projectName: str(c.data.projectName), nodeId: str(c.data.nodeId), lineName: str(c.data.lineName), date, hours, people, why, status: 'asked', late: date < today(), rest: !works(dayInfo(v.model, date)), asked: { ...who, at: nowIso() }, createdAt: nowIso(), ...(c.data.testRecord === true ? { testRecord: true, testTo: str(c.data.testTo) } : {}), history: [{ ...who, at: nowIso(), action: 'asked', note: why }] } as Fields, { exists: false }))) throw new HttpError(409, 'Try again in a moment.'); return id;
}
/** The personal link of a specialist. A new phone needs a new link, and the old phone stops at once. */
async function personLink(ctx: OrgContext, x: Open, c: Doc, man: Doc, phone: boolean) {
    const m = manOf(man), r = await makeLink(ctx, { kind: 'person', projectId: x.doc.id, contractId: c.id, workerId: m.id }, str(man.data.linkId), { email: m.email, subject: `Your sign-in for ${str(x.p.name)}`, html: (url) => `<p>Dear ${esc(m.name)},</p><p>You are allowed on site for ${esc(str(x.p.name))}. Open this link on your own phone and register your fingerprint. Do it once, before your first day.</p><p><a href="${url}">Open my sign-in</a></p><p>Each working day you receive a code. Do not share the link or the code.</p>` }, isTest(x.p));
    await put(ctx, 'prj_work_people', man.id, man, { ...man.data, linkId: r.id, linkAt: nowIso(), ...(phone ? { passkey: null } : {}) }, phone ? 'phone reset' : 'personal link made', x.doc.id, `${m.name}, ${maskEmail(m.email)}`); return { token: r.token, url: r.url, mailed: r.mailed };
}
