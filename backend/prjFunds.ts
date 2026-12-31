import { HttpError, getDoc, isObj, listDocs, str, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { isTest } from './testRecords';
import { fxRate } from './finCore';
import { budgetView, contractView } from './prjModel';
import { entriesOf } from './prj';
import { fundingOf } from './prjBudget';
import { purchases } from './prjTrail';
import { reviewsOf, lineLogsOf, scopeDocs } from './prjScopes';
import { itemMoney, readPlan, scopePurchases, type PlanItem } from '../src/shared/projectPlan';
import { lineTotal } from '../src/shared/projectScopes';
import { scopeCode, initialOf } from '../src/shared/scopeControl';
import { SOURCES, changeOf, missingAll, missingNow, orderAgainst, sourcesFor, type Change, type Funds, type OrderFunds } from '../src/shared/projectFunds';

// ---------------------------------------------------------------------------
// Money of a project, live, from its own records. One reading for the budget forms, the warnings and the order approval.
//   usable today = released by the yearly budget − approved orders, contracts and costs
// The approval of an order of a project is the only step that stops when the money is not there.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0), r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100, fmt = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 2 });
const PLACED = ['open', 'sent', 'partial', 'full', 'completed', 'closed'], WRITTEN = ['draft', 'validated', 'pending_approval', 'returned'];
const baseOf = (id: string) => id.replace(/-V\d+$/, ''), verOf = (id: string) => Number(/-V(\d+)$/.exec(id)?.[1] ?? 1), root = (org: string) => `organizations/${org}`;
const ofProject = (l: Obj, id = '') => str(o(l.investment).kind) === 'project' && (!id || str(o(l.investment).id) === id);
export const projectsIn = (d: Obj): string[] => [...new Set(objs(d.lines).filter((l) => ofProject(l)).map((l) => str(o(l.investment).id)).filter(Boolean))];
/** What an order costs one project, in the currency of the organization. Charges go along with the lines. */
function costTo(d: Obj, id: string, keep: (l: Obj) => boolean = () => true): number { const all = objs(d.lines), goods = all.reduce((s, l) => s + n(l.total), 0); return goods > 0 ? r2((n(d.baseTotal) / goods) * all.filter((l) => ofProject(l, id) && keep(l)).reduce((s, l) => s + n(l.total), 0)) : 0; }

interface Read extends Funds { rate: number; items: PlanItem[]; /** Share of each plan line that approved orders buy. */ bought: Map<string, number>; list: Awaited<ReturnType<typeof purchases>> }
/** `order` leaves one order out, in all its versions, so that it is measured against the money without itself. */
export async function fundsOf(orgId: string, orgCurrency: string, proj: Doc, order = '', scope = ''): Promise<Read> {
    const p = proj.data, id = proj.id, test = isTest(p), currency = str(p.currency), skip = order ? baseOf(order) : '';
    const [all, given, orders, rate, list] = await Promise.all([entriesOf(orgId, id), fundingOf(orgId, proj), listDocs(`${root(orgId)}/procurement_orders`), orgCurrency === currency || !orgCurrency ? Promise.resolve(1) : fxRate(orgCurrency, currency), purchases(orgId, str(p.currency), (x) => x === id, test)]);
    const v = budgetView(p, all), force = new Map<string, Doc>(); for (const x of orders) if (isTest(x.data) === test && PLACED.includes(str(x.data.status)) && baseOf(x.id) !== skip && objs(x.data.lines).some((l) => ofProject(l, id))) { const b = baseOf(x.id), had = force.get(b); if (!had || verOf(x.id) > verOf(had.id)) force.set(b, x); }
    // Contracts without an order count by themselves. A contract of an order adds only what its variations changed.
    const contracts = all.filter((e) => e.type === 'contract' && ['active', 'taken_over', 'performance_certified', 'closed'].includes(e.status)), own = contracts.filter((c) => !str(c.data.order)).reduce((s, c) => s + contractView(c, all).revisedSum, 0), more = contracts.filter((c) => str(c.data.order) && str(c.data.order) !== skip).reduce((s, c) => s + contractView(c, all).revisedSum - n(c.data.sum), 0);
    const committed = r2([...force.values()].reduce((s, x) => s + costTo(x.data, id) * rate, 0) + own + more + v.otherActual), ordered = (x: (typeof list)[number]) => !!x.orderId && force.has(baseOf(x.orderId));
    const items = isObj(p.plan) ? readPlan(p.plan).items.filter((i) => !i.off) : [], bought = new Map<string, number>(); for (const x of list) if (ordered(x)) for (const c of x.cover) bought.set(`${c.item}|${c.line}`, (bought.get(`${c.item}|${c.line}`) ?? 0) + c.qty);
    const waiting = list.filter((x) => !ordered(x) && !(skip && baseOf(x.orderId || '-') === skip) && !(scope && x.items.includes(scope)) && x.amount > 0).map((x) => ({ ref: x.ref, title: x.title, amount: r2(x.amount * (x.orderId ? rate : 1)), scope: x.items[0] ?? '' }));
    const approved = r2(v.base + v.added), rest = items.length ? restOf(items, bought) : Math.max(0, r2(approved - committed));
    return { project: id, name: str(p.name), currency, test, approved, allocated: given.allocated, released: given.released, later: given.laterThisYear, nextYear: given.nextYear, committed, free: r2(given.released - committed), waiting, coming: r2(waiting.reduce((s, x) => s + x.amount, 0)), rest, rate, items, bought, list };
}
/** What the plan still has to buy: every line less the share that is on an order. */
function restOf(items: PlanItem[], bought: Map<string, number>): number {
    return r2(items.reduce((s, i) => { const l = scopePurchases(i), done = l.reduce((t, x) => t + x.budget * Math.min(1, (bought.get(`${i.id}|${x.line}`) ?? 0) / (x.qty > 0 ? x.qty : 1)), 0); return s + Math.max(0, itemMoney(i) - done); }, 0));
}
const plain = (f: Read): Funds => { const { rate: _r, items: _i, bought: _b, list: _l, ...x } = f; void _r; void _i; void _b; void _l; return x; };
const how = (f: Funds, missing: number) => sourcesFor(f, missing).map((s) => `${SOURCES[s.key].label}: ${f.currency} ${fmt(s.amount)}`).join('. ');
/** The same figures as a warning, for every step before the order. Empty when the money is there. */
export async function fundsShort(orgId: string, orgCurrency: string, proj: Doc, ask: number, scope = ''): Promise<{ text: string; ask: string }> {
    const f = await fundsOf(orgId, orgCurrency, proj, '', scope), missing = r2(ask - f.free); if (missing <= 0.005) return { text: '', ask: '' };
    return { text: `This needs ${f.currency} ${fmt(ask)} and ${fmt(Math.max(0, f.free))} is usable now. ${f.currency} ${fmt(missing)} must be there before the purchase order is approved. ${how(f, missing)}.`, ask: SOURCES[sourcesFor(f, missing)[0].key].ask };
}
export const fundsWarning = async (...x: Parameters<typeof fundsShort>): Promise<string> => (await fundsShort(...x)).text;

// ----- The approval of an order -----

export interface Step { at: string; by: string; what: string; from: number | null; to: number | null; note: string; kind: 'plan' | 'approval' | 'request' | 'order' }
export interface ScopeStory { id: string; code: string; name: string; first: number; approved: number; requested: number; order: number; change: Change; lines: Array<{ no: number; name: string; first: number; approved: number; requested: number; order: number; change: Change }>; steps: Step[] }
export interface OrderMoney extends OrderFunds { funds: Funds; sources: ReturnType<typeof sourcesFor>; scopes: ScopeStory[]; /** Scopes whose order is above the first amount. */ above: number }
const APPROVED = /confirmed by|approved by|in force with the plan/;
export async function orderMoney(orgId: string, orgCurrency: string, id: string, d: Obj, story = true): Promise<OrderMoney[]> {
    const out: OrderMoney[] = [];
    for (const pid of projectsIn(d)) {
        const proj = await getDoc(`${root(orgId)}/prj_projects/${pid}`); if (!proj) throw new HttpError(409, `Project ${pid} of this order was not found.`);
        // A test order costs a real project nothing, and the other way round.
        if (isTest(proj.data) !== isTest(d)) continue;
        const f = await fundsOf(orgId, orgCurrency, proj, id), mine = objs(d.lines).filter((l) => ofProject(l, pid)), amount = r2(costTo(d, pid) * f.rate), after = new Map(f.bought);
        for (const l of mine) { const k = `${str(l.planItem) || str(o(l.investment).scope)}|${str(l.planLine) || str(o(l.investment).scopeLine)}`; after.set(k, (after.get(k) ?? 0) + n(l.quantity)); }
        for (const x of f.list) if (x.orderId && baseOf(x.orderId) === baseOf(id)) for (const c of x.cover) { const k = `${c.item}|${c.line}`; if ((after.get(k) ?? 0) === (f.bought.get(k) ?? 0)) after.set(k, (after.get(k) ?? 0) + c.qty); }
        const x = orderAgainst(f, amount, f.items.length ? restOf(f.items, after) : Math.max(0, r2(f.approved - f.committed - amount))), scopes = story ? await stories(orgId, proj, f, id, d, mine) : [];
        out.push({ ...x, funds: plain(f), sources: sourcesFor(f, x.missing), scopes, above: scopes.filter((s) => s.change.diff > 0.005 && s.first > 0).length });
    }
    return out;
}
/** From the first amount to the order: every change and approval in between, for each scope the order buys. */
async function stories(orgId: string, proj: Doc, f: Read, id: string, d: Obj, mine: Obj[]): Promise<ScopeStory[]> {
    const [docs, orders] = await Promise.all([scopeDocs(orgId, proj.id), listDocs(`${root(orgId)}/procurement_orders`)]), reqs = new Map<string, Doc | null>(), versions = orders.filter((x) => baseOf(x.id) === baseOf(id) && verOf(x.id) <= verOf(id)).map((x) => (x.id === id ? { ...x, data: d as Doc['data'] } : x)).sort((a, b) => verOf(a.id) - verOf(b.id));
    for (const l of mine) { const r = str(l.requirementId); if (r && !reqs.has(r)) reqs.set(r, await getDoc(`${root(orgId)}/procurement_requirements/${r}`)); }
    const need = (l: Obj) => objs(reqs.get(str(l.requirementId))?.data.lines).find((x) => Number(x.no) === Number(l.requirementLineNo ?? l.no)), scopeOf = (l: Obj) => str(l.planItem) || str(o(l.investment).scope) || str(need(l)?.planItem), lineOf = (l: Obj) => str(l.planLine) || str(o(l.investment).scopeLine) || str(need(l)?.planLine), out: ScopeStory[] = [];
    for (const sid of [...new Set(mine.map(scopeOf))]) {
        const own = mine.filter((l) => scopeOf(l) === sid), i = f.items.find((x) => x.id === sid), doc = docs.get(sid), parts = i ? scopePurchases(i) : [];
        const lines = own.map((l) => {
            const key = lineOf(l), part = parts.find((x) => x.line === key), whole = i?.scope?.lines ?? [], line = whole.find((x) => x.id === key), logs = lineLogsOf(doc, key), oldest = logs[logs.length - 1], q = need(l), share = n(q?.quantity) > 0 && n(l.quantity) > 0 ? Math.min(1, n(l.quantity) / n(q!.quantity)) : 1;
            const order = r2(costTo(d, proj.id, (x) => x === l) * f.rate), requested = r2(n(q?.budget ?? l.budget) * share), now = r2((part?.budget ?? 0) * share) || requested, start = oldest ? (oldest.action === 'added' ? oldest.to : oldest.from) : null;
            // Labor that belongs to the line keeps its approved value, because its own changes are logged on its own line.
            const first = start !== null && start > 0 && line && part ? r2((start + (part.budget - lineTotal(line, whole))) * share) : now;
            return { no: n(l.no), name: str(l.itemName) || str(l.requirement), first, approved: now, requested, order, change: changeOf(first, order) };
        });
        const sum = (k: 'first' | 'approved' | 'requested' | 'order') => r2(lines.reduce((s, l) => s + l[k], 0)), all = !!i && parts.length > 0 && parts.every((x) => own.some((l) => lineOf(l) === x.line)), begin = all ? initialOf(doc ? { initial: typeof doc.data.initial === 'number' ? doc.data.initial : null } as never : undefined, i, i) : 0, first = begin > 0 ? r2(begin) : sum('first');
        const steps: Step[] = [
            ...reviewsOf(doc).filter((h) => h.from !== null || h.to !== null || APPROVED.test(h.action)).map((h): Step => ({ at: h.at, by: h.byName, what: h.action, from: h.from, to: h.to, note: h.reason, kind: APPROVED.test(h.action) ? 'approval' : 'plan' })),
            ...[...reqs.values()].filter((r): r is Doc => !!r && own.some((l) => str(l.requirementId) === r.id)).map((r): Step => ({ at: str(r.data.approvedAt) || str(r.data.submittedAt), by: str(r.data.requesterName), what: `Request ${r.id} approved`, from: null, to: r2(objs(r.data.lines).filter((x) => own.some((l) => str(l.requirementId) === r.id && Number(l.requirementLineNo ?? l.no) === Number(x.no))).reduce((s, x) => s + n(x.budget), 0)), note: '', kind: 'request' })),
            ...versions.flatMap((v, k): Step[] => { const cost = (x: Doc) => r2(costTo(x.data, proj.id, (l) => scopeOf(l) === sid) * f.rate), before = k ? cost(versions[k - 1]) : null, to = cost(v), at = str(v.data.confirmedAt) || str(v.data.createdAt); return [{ at, by: str(v.data.confirmedByName) || str(v.data.createdByName) || str(v.data.ownerName), what: `Order ${str(v.data.number) || v.id}${versions.length > 1 ? `, version ${verOf(v.id)}` : ''}`, from: before, to, note: str(v.data.amendReason) || str(v.data.returnReason), kind: 'order' }, ...objs(o(v.data.approval).steps).filter((s) => str(s.status) === 'approved').map((s): Step => ({ at: str(s.at), by: str(s.byName), what: `Order approved at ${str(s.level)} ${str(s.positionTitle)}`.trim(), from: null, to, note: str(s.note), kind: 'approval' }))]; }),
        ].filter((s) => s.at).sort((a, b) => a.at.localeCompare(b.at)).slice(-60);
        out.push({ id: sid, code: sid ? scopeCode(proj.id, sid) : '', name: i?.name || str(own[0]?.itemName) || proj.data.name as string, first, approved: sum('approved'), requested: sum('requested'), order: sum('order'), change: changeOf(first, sum('order')), lines, steps });
    }
    return out;
}
/** Stops the approval of an order while the money of its project is not there. Test mode does not skip it. Returns what is kept with the approval. */
export async function needOrderFunds(ctx: OrgContext, id: string, d: Obj): Promise<Obj[]> {
    const list = projectsIn(d).length ? await orderMoney(ctx.orgId, str(ctx.org.data.currencyCode), id, d) : [];
    const no = list.filter((x) => !x.ok); if (no.length) throw new HttpError(409, no.map((x) => `${x.funds.name}: this order needs ${x.funds.currency} ${fmt(x.amount)} and ${fmt(Math.max(0, x.funds.free))} is usable now. ${x.funds.currency} ${fmt(x.missing)} is missing. ${how(x.funds, x.missing)}.`).join(' '));
    return list.map((x) => ({ project: x.funds.project, currency: x.funds.currency, usable: x.funds.free, order: x.amount, balance: x.balance, rest: x.rest, short: x.short, scopes: x.scopes.map((s) => ({ scope: s.code || s.name, first: s.first, order: s.order, pct: s.change.pct })) }));
}
export const fundsNote = (l: Obj[]) => l.flatMap((x) => [...(n(x.short) > 0 ? [`the rest of ${str(x.project)} is short of ${str(x.currency)} ${fmt(n(x.short))}`] : []), ...objs(x.scopes).filter((s) => n(s.pct) > 0).map((s) => `${str(s.scope)} is ${n(s.pct)}% above its first amount`)]).join('; ');

export const prjFundsRoutes = {
    // Live, for the forms that ask for money: what is usable, what waits for it, and where the rest can come from.
    'POST /api/org/prj/budget/funds': [
        orgRoute('org.prj.budget.funds', 'PRJ.idea', async (ctx) => {
            const { project } = await import('./prjPackages'), proj = await project(ctx, ctx.body.id, 'PRJ.budget.view', 'PRJ.budget.manage', 'PRJ.budget.approve', 'PRJ.finance', 'PRJ.approve'), f = plain(await fundsOf(ctx.orgId, str(ctx.org.data.currencyCode), proj));
            // Requests for early money that wait already are not asked for twice.
            const asked = (await listDocs(`${root(ctx.orgId)}/prj_budget_requests`)).filter((r) => str(r.data.status) === 'open' && ['early', 'allocation', 'unbudgeted'].includes(str(r.data.kind)) && JSON.stringify(o(r.data.data)).includes(`"${proj.id}"`)).map((r) => ({ id: r.id, kind: str(r.data.kind), title: str(r.data.title), amount: n(o(r.data.data).amount) }));
            const now = missingNow(f), all = missingAll(f); return { ...f, now, all, sources: sourcesFor(f, now || all), asked };
        }),
    ],
};
