import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc, type Fields } from './core';
import { orgRoute, type OrgContext } from './guards';
import { bypass } from './testModeCore';
import { isTest, solo, testMark } from './testRecords';
import { orgUsers, record } from './org';
import { can } from './procurementSetup';
import { allowedAt } from './scopeGuard';
import { getAuthority } from './procurementPolicy';
import { approvalRoute, holdsStep, type Step } from './purchaseOrders';
import { nameOfUser } from './prjIdeas';
import { byProject, money, planCheck, planned, project } from './prjPackages';
import { planLines, raiseForInvestment } from './investmentPurchases';
import { confirmedIds, scopeDocs } from './prjScopes';
import type { Share } from '../src/shared/projectIdeas';
import { costByWbs, readPlan, type Plan, type PlanItem } from '../src/shared/projectPlan';
import { scopeCode, scopeShort } from '../src/shared/scopeControl';
import { codify, keepCodes, rfpCode, itemRef } from '../src/shared/rfpCodes';
import { mayOrder, unitGroups, unitSetup, type UnitSetup } from './unitRules';
import { briefFixes, criteriaOf, followScope, readBrief, startBrief, type AskLine, type Brief, type Fix, type RfpStatus } from '../src/shared/scopeRfp';

// ---------------------------------------------------------------------------
// The request for proposal of one scope.
//
//   organizations/{org}/prj_rfps/{PRJ}__{I1}__{n}    the brief: questions, targets, weights, days; its approvals and history
//
// Project team  ->  technical reviewer  ->  project manager  ->  sponsor  ->  chart of authority  ->  one requirement in
// Procurement. The weights, the days to answer and every attribute are complete before it leaves the project, and they do
// not change afterwards. A project manager who sends it has confirmed it; nobody takes two of the other steps.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {}), objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []), strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const r2 = (n: number) => Math.round(n * 100) / 100, fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 }), day = () => nowIso().slice(0, 10), root = (orgId: string) => `organizations/${orgId}`;
export const RFP_ID = /^PRJ_\d{4}_\d{6}__I\d{1,3}__\d{1,3}$/;
export const rfpPath = (orgId: string, id: string) => `${root(orgId)}/prj_rfps/${id}`;
const why = (b: Obj, what: string) => { const r = str(b.note).trim(); if (r.length < 10 || r.length > 1000) throw new HttpError(400, `${what}, in at least 10 characters.`); return r; };
interface Item { id: string; line: string; scopeName: string; scopeCode: string; code: string; phase: string; wbs: string; shares: Share[]; planPhase?: string; kind: 'asset' | 'material' | 'service'; category: string; subcategory: string; name: string; note: string; qty: number; uom: string; budget: number; needed: string; familyCode: string; itemCode: string; materialId: string; attributes: Obj; relevant?: string[] }

/** What the supplier is asked about: every item of the scope with the attributes that were chosen for it. */
export async function askLines(item: PlanItem): Promise<AskLine[]> {
    const { readAttrs, specOf } = await import('./purchaseRequirements'), lines = item.scope?.estimate === 'detailed' ? item.scope.lines : [];
    if (!lines.length) return [{ key: 'ALL', name: item.name, type: item.kind, qty: item.parts.reduce((s, x) => s + x.qty, 0) || 1, unit: item.uom, attributes: [] }];
    return Promise.all(lines.filter((l) => l.mode !== 'included' || l.kind !== 'labor').map(async (l): Promise<AskLine> => {
        let attributes: AskLine['attributes'] = [];
        if (l.itemCode && l.kind !== 'labor') try { const spec = await specOf(l.kind as 'asset', l.itemCode); if (spec) attributes = readAttrs(spec, l.attributes).view.filter((a) => !l.relevant || l.relevant.includes(a.code)).map((a) => ({ name: a.name, value: a.value, unit: a.unit })); } catch { /* the catalogue changed: what the scope still says is used */ }
        return { key: l.id, name: l.name || l.categoryName, type: l.kind, qty: l.quantity || 1, unit: l.unitName || l.unit, attributes: [...attributes, ...(l.extraAttributes ?? []).map((a) => ({ name: a.name, value: a.value, unit: a.unit }))] };
    }));
}

// ----- Who -----

export type Turn = 'technical' | 'manager' | 'sponsor' | 'authority' | 'send' | null;
const pending = (k: Obj) => objs(k.steps).find((s) => str(s.status) === 'pending');
/** The same rule for the page, the to-do list and the server. */
export function rfpTurn(ctx: Pick<OrgContext, 'uid' | 'testMode'> & OrgContext, k: Obj, p: Obj, here: { technical: boolean; approve: boolean }): { turn: Turn; why: string; override: boolean } {
    const s = str(k.status) as RfpStatus, me = ctx.uid, early = [...strs(k.authors), ...objs(k.passed).map((x) => str(x.by))], sponsor = str(o(p.sponsor).uid), manager = str(o(p.manager).uid), yes = (turn: Exclude<Turn, null>, ok: boolean, text: string) => (ok ? { turn, why: '', override: false } : solo(ctx, p) ? { turn, why: '', override: true } : { turn: null, why: text, override: false });
    if (s === 'technical') return yes('technical', here.technical && !early.includes(me) && me !== sponsor && me !== manager, 'Waits for a technical reviewer who did not write it.');
    if (s === 'manager') return yes('manager', me === manager, `Waits for the project manager, ${str(o(p.manager).name)}.`);
    if (s === 'sponsor') return yes('sponsor', me === sponsor && !early.includes(me), `Waits for the sponsor, ${str(o(p.sponsor).name)}.`);
    if (s === 'authority') { const x = pending(k); return yes('authority', !!x && here.approve && !early.includes(me) && holdsStep(ctx, x as unknown as Step, Number(k.valueBase) || 0), `Level ${str(x?.level)} is approved by ${str(x?.positionTitle)}.`); }
    if (s === 'sending') return yes('send', me === manager || early.includes(me), 'Waits for the project manager to send it again.');
    return { turn: null, why: '', override: false };
}
export const rfpHere = async (ctx: OrgContext, node: string) => ({ technical: can(ctx, 'PRJ.technical') && (await allowedAt(ctx, ['PRJ.technical'], node, 'write')), approve: can(ctx, 'PRJ.approve') && (await allowedAt(ctx, ['PRJ.approve'], node, 'write')) });
/** The project manager, the owner of the scope, and team members who manage the project. */
async function writes(ctx: OrgContext, p: Obj, item: PlanItem | undefined): Promise<boolean> {
    if (solo(ctx, p) || str(o(p.manager).uid) === ctx.uid || item?.owner?.uid === ctx.uid) return true;
    return objs(p.team).some((t) => str(t.uid) === ctx.uid) && can(ctx, 'PRJ.manage') && (await allowedAt(ctx, ['PRJ.manage'], str(p.nodeId), 'write'));
}
export async function rfpFiles(ctx: OrgContext, id: string): Promise<{ edit: boolean; add: boolean }> {
    const k = await getDoc(rfpPath(ctx.orgId, id)); if (!k) throw new HttpError(404, 'This request was not found.'); const proj = await project(ctx, k.data.projectId), edit = str(k.data.status) === 'draft' && (await writes(ctx, proj.data, itemOf(proj, str(k.data.scope))));
    return { edit, add: edit };
}
const planOf = (proj: Doc): Plan => { if (!isObj(proj.data.plan)) throw new HttpError(409, 'The phase plan is approved first. Then its scopes can be bought.'); return readPlan(proj.data.plan); };
const itemOf = (proj: Doc, scope: string) => (isObj(proj.data.plan) ? readPlan(proj.data.plan).items.find((i) => i.id === scope && !i.off) : undefined);
/** The newest request of a scope that was not cancelled. */
export async function rfpOf(orgId: string, projectId: string, scope: string): Promise<Doc | null> { return (await byProject(orgId, 'prj_rfps', projectId)).filter((k) => str(k.data.scope) === scope && str(k.data.status) !== 'cancelled').sort((a, b) => str(b.data.createdAt).localeCompare(str(a.data.createdAt)))[0] ?? null; }

async function put(ctx: OrgContext, id: string, prior: Doc | null, next: Obj, action: string, note: string, p: Obj, override = false): Promise<void> {
    const at = nowIso(), data = { ...next, ...testMark(ctx, false, p), updatedAt: at, history: [...objs(prior?.data.history), { at, by: ctx.uid, byName: nameOfUser(ctx.me), action, note: note.slice(0, 400), override }].slice(-200) } as Fields;
    if (!(await writeDoc(rfpPath(ctx.orgId, id), data, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed this meanwhile. Open it again.');
    await record(ctx, `org.prj.rfp.${action.replace(/[^a-z]+/gi, '_').toLowerCase()}`, id, `${override ? '[test-mode override] ' : ''}${note}`.slice(0, 400));
}
const itemsOf = async (ctx: OrgContext, proj: Doc, scope: string): Promise<Item[]> => (objs((await planned(ctx, proj)).planItems) as unknown as Item[]).filter((i) => i.id === scope);
// ----- Units: an item whose scope names no unit it can be ordered in gets one here -----

const unitKey = (line: string) => line || 'ALL';
const unitOk = (s: UnitSetup, i: Item, code: string) => { const u = s.units.find((x) => x.code === code); return !!u && mayOrder(u, i.kind) && !(u.rule.whole && !Number.isInteger(i.qty)); };
/** Work without a unit is one job, so it needs none. */
const unitMissing = (s: UnitSetup, i: Item) => !(i.kind === 'service' && !i.uom) && !unitOk(s, i, i.uom);
const withUnits = (s: UnitSetup, items: Item[], units: Obj): Item[] => items.map((i) => (unitMissing(s, i) && unitOk(s, i, str(units[unitKey(i.line)])) ? { ...i, uom: str(units[unitKey(i.line)]) } : i));
const nameUnits = (s: UnitSetup, asks: AskLine[], units: Obj): AskLine[] => asks.map((a) => { const u = s.units.find((x) => x.code === str(units[a.key])); return u && !a.unit ? { ...a, unit: u.label } : a; });
/** An item that is bought in parts for several phases has one unit. */
const oneEach = (l: Item[]) => l.filter((i, n) => l.findIndex((x) => x.line === i.line) === n);
const nameOfItem = (i: Item) => { const ref = /-([A-Z]{2}\d{2,})$/.exec(i.code)?.[1]; return `${ref ? `${ref} ` : ''}${i.name.slice(0, 80)}`; };
const TAB = (m: string): Fix['tab'] => (/quantity|budget|unit|cost/i.test(m) ? 'costs' : /describe|name|notes/i.test(m) ? 'basic' : 'attributes');
/** What stands between this brief and Procurement, each with the place where it is put right. */
async function open(ctx: OrgContext, proj: Doc, item: PlanItem, brief: Brief, asks: AskLine[], items: Item[], gl: Obj, setup: UnitSetup): Promise<Fix[]> {
    const out = briefFixes(brief, asks, day()), docs = await scopeDocs(ctx.orgId, proj.id);
    if (!confirmedIds(docs, planOf(proj)).includes(item.id)) out.push({ to: 'confirm', text: 'The project manager and the sponsor confirm the scope' });
    if (!items.length) out.push({ to: 'costs', text: 'Lines with a quantity, a cost and a milestone that pays them' });
    if (!str(o(proj.data.manager).uid)) out.push({ to: 'team', text: 'A project manager' }); if (!str(o(proj.data.sponsor).uid)) out.push({ to: 'team', text: 'A sponsor' });
    const { adviseAccount } = await import('./accountAdvice'), noAccount = new Set<string>();
    for (const c of new Map(items.map((i) => [`${i.kind}|${i.category}`, i])).values()) { const key = `${c.kind}|${c.category}`; if (str(gl[key])) continue; const a = await adviseAccount(ctx.orgId, { costCenterId: str(proj.data.nodeId), categoryCode: c.category, type: c.kind, previous: true }).catch(() => null); if (!a?.code) { noAccount.add(key); out.push({ to: 'account', id: key, text: `The account for ${c.name}` }); } }
    for (const i of oneEach(items.filter((x) => unitMissing(setup, x)))) out.push({ to: 'unit', id: unitKey(i.line), text: `The unit of ${nameOfItem(i)}` });
    // The same check as Procurement makes, now and for every item, instead of one refusal at a time when it is sent.
    const tryThem = items.filter((i) => !noAccount.has(`${i.kind}|${i.category}`) && !unitMissing(setup, i)), when = { ...brief, needBy: brief.needBy > day() ? brief.needBy : new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) };
    const refused = async (l: Item[]) => { try { await linesFor(ctx, proj, l, gl, when); return ''; } catch (e) { if (!(e instanceof HttpError)) throw e; return e.message.replace(/^Item \d+: /, ''); } };
    if (tryThem.length && (await refused(tryThem))) for (let n = 0; n < tryThem.length; n += 6) for (const [k, m] of (await Promise.all(tryThem.slice(n, n + 6).map((i) => refused([i])))).entries()) if (m) { const i = tryThem[n + k]; out.push({ to: 'line', id: i.line, tab: TAB(m), text: `${nameOfItem(i)}: ${m.replace(/\.$/, '')}` }); }
    return out;
}
const goBody = (items: Item[], gl: Obj, brief: Brief): Obj[] => items.map((i) => ({ type: i.kind, categoryCode: i.category, subcategoryCode: i.subcategory, requirement: i.name.slice(0, 150), technical: i.note.trim().length >= 10 ? i.note : `As specified in the request for proposal of ${i.scopeName}.`, quantity: i.qty, uomCode: i.uom, budget: i.budget, dateRequired: brief.needBy || i.needed, glCode: str(gl[`${i.kind}|${i.category}`]), materialId: i.materialId, itemCode: i.itemCode, familyCode: i.familyCode, attributes: i.attributes, relevant: i.relevant, urgency: 'medium', source: i.kind === 'material' ? 'master' : i.itemCode ? 'catalogue' : 'description', planItem: i.id, planLine: i.line, ...(i.planPhase ? { planPhase: i.planPhase } : {}) }));
/** The lines exactly as a requirement would take them, so that a problem shows before the approvals and not after. */
async function linesFor(ctx: OrgContext, proj: Doc, items: Item[], gl: Obj, brief: Brief): Promise<Obj[]> {
    const raw = goBody(items, gl, brief), out: Obj[] = [];
    for (let i = 0; i < raw.length; i += 40) { const part = raw.slice(i, i + 40), made = await planLines(ctx, part, str(proj.data.nodeId), 1e13, ['asset', 'material', 'service'], (l) => items.find((x) => x.line === str(l.planLine))?.relevant); out.push(...made.map((m, n) => ({ ...m, planItem: str(part[n].planItem), planLine: str(part[n].planLine), askKey: str(part[n].planLine) || 'ALL', ...(str(part[n].planPhase) ? { planPhase: str(part[n].planPhase) } : {}) }))); }
    return out;
}
async function toProcurement(ctx: OrgContext, id: string): Promise<{ ok: true; requirement: string; problem: string }> {
    const k = (await getDoc(rfpPath(ctx.orgId, id)))!, proj = (await getDoc(`${root(ctx.orgId)}/prj_projects/${str(k.data.projectId)}`))!, p = proj.data, item = itemOf(proj, str(k.data.scope)); let made = '', problem = '';
    try {
        if (!item) throw new HttpError(409, 'This scope is no longer in the plan.');
        const brief = k.data.brief as unknown as Brief, items = withUnits(await unitSetup(ctx.orgId), await itemsOf(ctx, proj, item.id), o(k.data.units)), had = (await listDocs(`${root(ctx.orgId)}/procurement_requirements`)).find((r) => str(r.data.packageLot) === `${id}#all`);
        if (had) made = had.id; else {
            await needMoney(ctx, proj, items);
            if (Number(k.data.contingency) > 0 && !str(k.data.drawnAt)) { await (await import('./prj')).drawContingency(ctx, proj, Number(k.data.contingency), `Released by the sponsor for ${id}`); await put(ctx, id, k, { ...k.data, drawnAt: nowIso() }, 'reserve released', fmt(Number(k.data.contingency)), p); }
            const lines = await linesFor(ctx, proj, items, o(k.data.gl), brief), users = await orgUsers(ctx.orgId), who = users.find((u) => u.id === str(o(p.manager).uid)) ?? ctx.me, wbsName = (w: string) => str(objs(p.wbs).find((x) => str(x.code) === w)?.name), phaseName = (f: string) => str(objs(o(p.plan).phases).find((x) => str(x.id) === f)?.name);
            const inv = (q: { wbs: string; phase: string }) => ({ kind: 'project' as const, id: proj.id, name: item.name, wbs: q.wbs, wbsName: wbsName(q.wbs), ...(q.phase ? { phase: q.phase, phaseName: phaseName(q.phase) } : {}), completion: brief.needBy, package: id, lot: 1, turnkey: false, pay: 'milestone' as const, rfp: true, scope: item.id, scopeCode: scopeCode(proj.id, item.id) });
            const full = lines.map((l, i) => { const src = items[i], pays = src.shares.length ? src.shares : [{ wbs: src.wbs, phase: src.phase, pct: 100 }]; return { ...l, no: (i + 1) * 10, requirement: `${str(l.requirement).slice(0, 158 - src.code.length)} [${src.code}]`, investment: { ...inv(pays[0]), scopeLine: src.line, code: src.code, ...(pays.length > 1 ? { shares: pays } : {}) } }; }), last = objs(k.data.passed).filter((x) => str(x.step) === 'sponsor').pop();
            made = await raiseForInvestment(ctx, inv(items[0].shares[0] ?? items[0]), full, who, { uid: str(last?.by), name: `${str(last?.byName)}, sponsor of ${proj.id}` }, { parent: p, packageLot: `${id}#all`, rfp: { criteria: criteriaOf(brief), brief: codify(brief, objs(k.data.asks) as unknown as AskLine[]) as unknown as Obj, asks: k.data.asks, files: objs(k.data.files), rfpId: id } });
        }
    } catch (e) { if (!(e instanceof HttpError)) console.error('Scope proposal not sent', id, e); problem = e instanceof HttpError ? e.message : 'It could not be sent. Try again.'; }
    const again = (await getDoc(rfpPath(ctx.orgId, id)))!;
    await put(ctx, id, again, { ...again.data, status: made ? 'sent' : 'sending', requirementId: made, problem, ...(made ? { sentAt: nowIso() } : {}) }, made ? 'sent to procurement' : 'not sent to procurement', made || problem, p);
    return { ok: true, requirement: made, problem };
}
/** The money of the scope: what is missing is told, and the part of the reserve that the sponsor may release. Only the order stops for money. */
async function needMoney(ctx: OrgContext, proj: Doc, items: Item[]): Promise<{ reserve: number; told: string[] }> {
    const sum = r2(items.reduce((s, i) => s + i.budget, 0)), m = await money(ctx, proj), over = r2(Math.max(0, sum - m.available)), short = await (await import('./prjFunds')).fundsWarning(ctx.orgId, str(ctx.org.data.currencyCode), proj, sum, items[0]?.id ?? '');
    const plan = await planCheck(ctx, proj, { lots: [{ name: items[0]?.scopeName ?? '', alloc: 'scope', shares: [], requirementId: '', lines: items.map((i) => ({ type: i.kind, categoryCode: i.category, subcategoryCode: i.subcategory, budget: i.budget, planItem: i.id, planLine: i.line, ...(i.planPhase ? { planPhase: i.planPhase } : {}) })) }] });
    return { reserve: over > 0.005 ? r2(Math.min(over, m.contingencyLeft)) : 0, told: [...(short ? [short] : []), ...plan] };
}
/** Lines of this scope that a requirement or an older package already buys. */
async function bought(orgId: string, proj: Doc, scope: string, except: string): Promise<string> {
    const { purchases } = await import('./prjTrail'), plan = planOf(proj), scopes = (b: { items: string[]; milestone: string; split?: Array<{ milestone: string }> }) => (b.items.length ? b.items : (b.split?.length ? b.split : [b]).map((q) => plan.controls.find((x) => x.id === costByWbs(plan, q.milestone)?.mark)?.scope ?? '')); return (await purchases(orgId, str(proj.data.currency), (x) => x === proj.id, isTest(proj.data))).find((b) => scopes(b).includes(scope) && b.adapter !== 'prj_rfps' && b.requirementId !== except)?.ref ?? '';
}

export const prjScopeRfpRoutes = {
    'POST /api/org/prj/rfp/get': [
        orgRoute('org.prj.rfp.get', 'PRJ.idea', async (ctx) => {
            const proj = await project(ctx, ctx.body.id, 'PRJ.approve', 'PRJ.technical'), p = proj.data, scope = str(ctx.body.scope), item = itemOf(proj, scope); if (!item) throw new HttpError(404, isObj(p.plan) ? 'This scope is not in the plan in force.' : 'The phase plan is approved first. Then its scopes can be bought.');
            const k = await rfpOf(ctx.orgId, proj.id, scope), d = k?.data ?? {}, status = (str(d.status) || 'draft') as RfpStatus, setup = await unitSetup(ctx.orgId), units = o(d.units), items = await itemsOf(ctx, proj, scope), fresh = nameUnits(setup, await askLines(item), units), asks = status === 'draft' ? fresh : (objs(d.asks) as unknown as AskLine[]), brief = codify(k ? (status === 'draft' ? followScope(d.brief as unknown as Brief, fresh) : (d.brief as unknown as Brief)) : startBrief(fresh, items.map((i) => i.needed).filter((x) => x > day()).sort()[0] ?? ''), asks), value = r2(items.reduce((s, i) => s + i.budget, 0)), turn = k ? rfpTurn(ctx, d, p, await rfpHere(ctx, str(p.nodeId))) : { turn: null, why: '', override: false }, mine = await writes(ctx, p, item), elsewhere = k ? '' : await bought(ctx.orgId, proj, scope, ''), needUnit = items.filter((i) => unitMissing(setup, i)), groups = needUnit.length ? unitGroups(setup) : [];
            const { sourcingFor } = await import('./sourcing');
            return {
                id: k?.id ?? '', rev: k?.updateTime ?? '', status, scope, code: rfpCode(scopeCode(proj.id, scope), k?.id ?? `__${(await byProject(ctx.orgId, 'prj_rfps', proj.id)).filter((x) => str(x.data.scope) === scope).length + 1}`), items: asks.map((a) => ({ key: a.key, ref: itemRef(a) })),
                units, needUnits: oneEach(needUnit).map((i) => ({ line: unitKey(i.line), name: nameOfItem(i), qty: i.qty, groups: groups.map((g) => ({ name: g.name, units: g.units.filter((u) => needUnit.every((x) => x.line !== i.line || unitOk(setup, x, u.code))).map((u) => ({ code: u.code, label: u.label })) })).filter((g) => g.units.length) })), name: item.name, brief, asks, value: status === 'draft' ? value : Number(d.value) || value, currency: str(p.currency), nodeId: str(p.nodeId), today: day(), gl: o(d.gl), categories: [...new Map(items.map((i) => [`${i.kind}|${i.category}`, { key: `${i.kind}|${i.category}`, kind: i.kind, code: i.category, name: i.name }])).values()],
                gaps: status === 'draft' ? await open(ctx, proj, item, brief, asks, withUnits(setup, items, units), o(d.gl), setup) : [], files: objs(d.files), returnReason: str(d.returnReason), problem: str(d.problem), requirementId: str(d.requirementId), elsewhere,
                passed: objs(d.passed).map((x) => ({ step: str(x.step), byName: str(x.byName), at: str(x.at), note: str(x.note) })), steps: objs(d.steps).map((s) => ({ level: str(s.level), positionTitle: str(s.positionTitle), status: str(s.status), byName: str(s.byName) })), history: objs(d.history).slice(-60).reverse(), names: { manager: str(o(p.manager).name), sponsor: str(o(p.sponsor).name) },
                contingency: Number(d.contingency) || 0, short: status === 'sent' || status === 'cancelled' || !items.length || str(p.status) !== 'active' ? { text: '', ask: '' } : await (await import('./prjFunds')).fundsShort(ctx.orgId, str(ctx.org.data.currencyCode), proj, value, scope), turn: turn.turn, why: turn.why, override: turn.override, edit: status === 'draft' && mine && str(p.status) === 'active' && !elsewhere, takeBack: ['technical', 'manager', 'sponsor', 'authority'].includes(status) && mine, test: isTest(p), sourcing: str(d.requirementId) ? await sourcingFor(ctx, str(d.requirementId), mine) : null,
            };
        }),
    ],
    'POST /api/org/prj/rfp/save': [
        orgRoute('org.prj.rfp.save', 'PRJ.idea', async (ctx) => {
            const proj = await project(ctx, ctx.body.id), p = proj.data, scope = str(ctx.body.scope), item = itemOf(proj, scope); if (!item) throw new HttpError(404, 'This scope is not in the plan in force.');
            if (str(p.status) !== 'active') throw new HttpError(409, 'Scopes are bought while the project is active.'); if (!(await writes(ctx, p, item))) throw new HttpError(403, 'The project team writes the request.');
            const prior = await rfpOf(ctx.orgId, proj.id, scope); if (prior && str(prior.data.status) !== 'draft') throw new HttpError(409, 'This request can no longer be changed.'); if (prior && str(ctx.body.rev) !== prior.updateTime) throw new HttpError(409, 'Someone else changed this meanwhile. Open it again.');
            if (!prior) { const ref = await bought(ctx.orgId, proj, scope, ''); if (ref) throw new HttpError(409, `${ref} already buys this scope.`); }
            const asks = await askLines(item); const before = codify(prior ? followScope(prior.data.brief as unknown as Brief, asks) : startBrief(asks, ''), asks); let brief: Brief; try { brief = keepCodes(followScope(readBrief(ctx.body.brief, asks.map((l) => l.key)), asks), before, asks); } catch (e) { throw new HttpError(400, e instanceof Error ? e.message : 'Check the request.'); }
            const n = (await byProject(ctx.orgId, 'prj_rfps', proj.id)).filter((k) => str(k.data.scope) === scope).length + 1, id = prior?.id ?? `${proj.id}__${scope}__${n}`, gl = Object.fromEntries(Object.entries(o(ctx.body.gl)).filter(([k, v]) => /^(asset|material|service)\|[A-Za-z0-9_-]{1,40}$/.test(k) && /^[A-Za-z0-9._-]{1,40}$/.test(str(v))).slice(0, 40).map(([k, v]) => [k, str(v)]));
            const setup = await unitSetup(ctx.orgId), items = await itemsOf(ctx, proj, scope), units: Record<string, string> = {}; for (const i of items) { const u = str(o(ctx.body.units)[unitKey(i.line)]); if (!u || !unitMissing(setup, i)) continue; if (!unitOk(setup, i, u)) throw new HttpError(400, `${nameOfItem(i)}: choose one of the units it can be ordered in.`); units[unitKey(i.line)] = u; }
            const was = o(prior?.data.units), changed = [...new Set(items.filter((i) => units[unitKey(i.line)] && units[unitKey(i.line)] !== str(was[unitKey(i.line)])).map((i) => `${nameOfItem(i)} in ${setup.units.find((u) => u.code === units[unitKey(i.line)])?.label ?? ''}`))];
            const keep = (Array.isArray(ctx.body.files) ? ctx.body.files : []).map(str).slice(0, 10), { bindFiles, filesOf } = await import('./prjFiles'), had = new Map((await filesOf(ctx.orgId, id)).map((f) => [f.id, f])), fresh = keep.filter((f) => !had.has(f)); if (fresh.length) await bindFiles(ctx, fresh, id); const all = new Map((fresh.length ? await filesOf(ctx.orgId, id) : [...had.values()]).map((f) => [f.id, f]));
            await put(ctx, id, prior, { ...(prior?.data ?? { projectId: proj.id, projectName: str(p.name), nodeId: str(p.nodeId), scope, scopeName: item.name, status: 'draft', passed: [], steps: [], createdBy: ctx.uid, createdByName: nameOfUser(ctx.me), createdAt: nowIso() }), brief: brief as unknown as Fields, gl, units, files: keep.flatMap((f) => (all.has(f) ? [{ id: f, name: all.get(f)!.name }] : [])), authors: Array.from(new Set([...strs(prior?.data.authors), ctx.uid])) }, prior ? 'saved' : 'started', `${scopeShort(scope)} ${item.name}, ${brief.questions.length} questions${changed.length ? `. Unit: ${changed.join('; ')}` : ''}`, p);
            return { ok: true, id };
        }),
    ],
    'POST /api/org/prj/rfp/act': [
        orgRoute('org.prj.rfp.act', 'PRJ.idea', async (ctx) => {
            const id = str(ctx.body.rfp), k = RFP_ID.test(id) ? await getDoc(rfpPath(ctx.orgId, id)) : null; if (!k) throw new HttpError(404, 'This request was not found.');
            const proj = await project(ctx, k.data.projectId, 'PRJ.approve', 'PRJ.technical'), p = proj.data, d = k.data, b = ctx.body, act = str(b.action), s = str(d.status) as RfpStatus, item = itemOf(proj, str(d.scope)), mine = await writes(ctx, p, item), t = rfpTurn(ctx, d, p, await rfpHere(ctx, str(p.nodeId))), now = nowIso(), me = { by: ctx.uid, byName: nameOfUser(ctx.me), at: now }, passed = objs(d.passed);
            if (str(p.status) !== 'active') throw new HttpError(409, 'The project is not active.');
            const save = (patch: Obj, action: string, note = '') => put(ctx, id, k, { ...d, returnReason: '', ...patch }, action, note, p, t.override);
            if (act === 'send') {
                if (s !== 'draft' || !mine) throw new HttpError(403, 'The project team sends the request.'); if (!item) throw new HttpError(409, 'This scope is no longer in the plan.'); if (b.confirm !== true) throw new HttpError(400, 'Confirm that the questions, targets and weights are complete.');
                const setup = await unitSetup(ctx.orgId), asks = nameUnits(setup, await askLines(item), o(d.units)), brief = codify(followScope(d.brief as unknown as Brief, asks), asks), items = withUnits(setup, await itemsOf(ctx, proj, item.id), o(d.units)), gaps = await open(ctx, proj, item, brief, asks, items, o(d.gl), setup); if (gaps.length) throw new HttpError(409, `Still needed. ${gaps.slice(0, 10).map((g) => g.text).join('. ')}.`);
                const need = await needMoney(ctx, proj, items); await linesFor(ctx, proj, items, o(d.gl), brief); const value = r2(items.reduce((x, i) => x + i.budget, 0)), byManager = str(o(p.manager).uid) === ctx.uid;
                await save({ status: 'technical', brief: brief as unknown as Fields, asks: asks as unknown as Fields[], value, contingency: need.reserve, warnings: need.told, submittedAt: now, submittedBy: ctx.uid, steps: [], passed: byManager ? [{ step: 'manager', ...me, note: 'Confirmed by sending it' }] : [], authors: Array.from(new Set([...strs(d.authors), ctx.uid])) }, 'sent for technical review', `${fmt(value)} ${str(p.currency)}`);
            } else if (act === 'take_back') { if (!['technical', 'manager', 'sponsor', 'authority'].includes(s) || !mine) throw new HttpError(403, 'The project team takes it back.'); await save({ status: 'draft', passed: [], steps: [] }, 'taken back'); }
            else if (act === 'cancel') { if (s !== 'draft' || !mine) throw new HttpError(403, 'The project team cancels a draft.'); const note = why(b, 'Give the reason'); await save({ status: 'cancelled', returnReason: note }, 'cancelled', note); }
            else if (act === 'return') { if (!t.turn || t.turn === 'send') throw new HttpError(403, t.why || 'This step is not yours.'); const note = why(b, 'Say what must change'); if (t.override) bypass(ctx, `prj.rfp.${t.turn}`); await save({ status: 'draft', returnReason: note, returnedByName: me.byName, passed: [], steps: [] }, 'returned', note); }
            else if (act === 'finish') { if (t.turn !== 'send' && !mine) throw new HttpError(403, t.why || 'The project manager sends it again.'); if (s !== 'sending') throw new HttpError(409, 'It is not waiting to be sent.'); return toProcurement(ctx, id); }
            else if (act === 'approve') {
                if (!t.turn || t.turn === 'send') throw new HttpError(403, t.why || 'This step is not yours.'); if (t.override) bypass(ctx, `prj.rfp.${t.turn}`); if (b.confirm !== true) throw new HttpError(400, 'Confirm that you checked it.');
                const note = str(b.note).trim().slice(0, 600); if (t.turn === 'technical' && note.length < 10) throw new HttpError(400, 'Give your conclusion, in at least 10 characters.');
                const done = [...passed, { step: t.turn, ...me, note }], has = (x: string) => done.some((y) => str(o(y).step) === x);
                if (t.turn === 'technical') { await save({ status: has('manager') ? 'sponsor' : 'manager', passed: done }, 'technical review passed', note); return { ok: true }; }
                if (t.turn === 'manager') { await save({ status: 'sponsor', passed: done }, 'confirmed by the project manager', note); return { ok: true }; }
                if (t.turn === 'sponsor') {
                    // Without this confirmation the reserve stays, and the order waits for the money.
                    if (Number(d.contingency) > 0 && b.contingency !== true) d.contingency = 0;
                    const { lensOf } = await import('./currencyView'), own = str(ctx.org.data.currencyCode), base = own === str(p.currency) ? Number(d.value) || 0 : r2((await lensOf(ctx, own)).to(Number(d.value) || 0, str(p.currency))), who = (await orgUsers(ctx.orgId)).find((u) => u.id === str(o(p.manager).uid)) ?? null, route = await approvalRoute(ctx.orgId, who, base, await getAuthority(ctx.orgId), ctx.testMode === true);
                    if (route.problems.length && !bypass(ctx, 'prj.rfp.authority_route')) throw new HttpError(409, route.problems.join(' '));
                    if (route.steps.some((x) => str((x as unknown as Obj).status) === 'pending')) { await save({ status: 'authority', passed: done, steps: route.steps as unknown as Fields[], valueBase: base }, 'approved by the sponsor', note); return { ok: true }; }
                    await save({ status: 'sending', passed: done, steps: [] }, 'approved by the sponsor', note); return toProcurement(ctx, id);
                }
                const cur = pending(d)!, steps = objs(d.steps).map((x) => (x === cur ? { ...x, status: 'approved', ...me, note } : x)), more = steps.some((x) => str(x.status) === 'pending');
                await save({ status: more ? 'authority' : 'sending', passed: done, steps: steps as Fields[] }, `approved at level ${str(cur.level)}`, note); return more ? { ok: true } : toProcurement(ctx, id);
            } else throw new HttpError(400, 'Unknown action.');
            return { ok: true };
        }),
    ],
};
