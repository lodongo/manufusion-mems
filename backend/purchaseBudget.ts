import { isTest } from './testRecords';
import { HttpError, getDoc, isObj, listDocs, nowIso, str, type Doc } from './core';
import { orgRoute } from './guards';
import { commit, entityOf, fxRate, leOf, periodAt, unitsOf, yearsOf, type Write } from './finCore';
import { BUDGET_CLASSES, checkBudget, majorFromMinor, minorFactor, type BudgetClass, type BudgetException, type BudgetPlan } from './corporateBudget';
import { transitionCommitment, type CommitmentLine, type SourceCommitment } from './corporateCommitment';
import { commitmentRecordPath, planDocumentPath } from './corporateCommitmentPersistence';
import { parsePoGatePolicy, PO_GATE_PATH } from './corporatePoBudget';

// ---------------------------------------------------------------------------
// Money set aside for a purchase, on the budget of the cost centers it is charged to.
//
//   approved requirement    its estimate is reserved, in the same write as the approval
//   approved order          the reservation of the lines it orders becomes the order value
//   cancelled, returned,    released
//   rejected or not bought
//
// One reservation belongs to one requirement (or to one order that has no requirement), so an amount is never counted
// twice. Where a legal entity has no approved budget for the year nothing can be reserved, and the requirement says so.
// Where it has one, a cost center without enough left stops the approval until Finance changes the budget.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const PLACED = ['open', 'sent', 'partial', 'full', 'completed', 'closed'];
const HELD = ['approved', 'acknowledged'];
const baseOf = (id: string) => id.replace(/-V\d+$/, '');
export interface Ask { kind: 'purchase_requirement' | 'purchase_order'; key: string; lines: Array<{ cc: string; cls: BudgetClass; amount: number; currency: string }> }
const clsOf = (type: unknown): BudgetClass => (str(type) === 'asset' ? 'CAPEX' : 'OPEX');

/** What a requirement needs now: the order value of lines already ordered, the estimate of the rest. */
export function askOf(id: string, r: Obj, orders: Doc[], currency: string, bought = true): Ask {
    if (!HELD.includes(str(r.status)) || !bought || isTest(r)) return { kind: 'purchase_requirement', key: id, lines: [] };
    const lines = objs(r.lines).flatMap((l) => {
        const no = Number(l.no), hits = orders.flatMap((p) => objs(p.data.lines).filter((x) => str(x.requirementId) === id && Number(x.requirementLineNo || x.no) === no && str(x.status) !== 'cancelled').map((x) => ({ cc: str(x.costCenterId) || str(l.costCenterId), cls: clsOf(x.type || l.type), amount: Number(x.heldTotal ?? x.total) || 0, currency: str(p.data.currency) || currency })));
        return hits.length ? hits : [{ cc: str(l.costCenterId), cls: clsOf(l.type), amount: Number(l.budget) || 0, currency }];
    });
    return { kind: 'purchase_requirement', key: id, lines: lines.filter((x) => x.cc && x.amount > 0) };
}

export interface Reserved { writes: Write[]; note: Record<string, { reserved: number; currency: string; missing: string[]; at: string; short?: string }> }
/** Works out every budget change together, so several requirements of one order share one consistent write. */
export async function reserve(orgId: string, asks: Ask[], at = nowIso()): Promise<Reserved> {
    const out: Reserved = { writes: [], note: {} };
    if (!asks.length) return out;
    const gate = parsePoGatePolicy((await getDoc(PO_GATE_PATH(orgId)))?.data ?? null), units = await unitsOf(orgId), day = at.slice(0, 10);
    const plans = new Map<string, { path: string; doc: Doc | null; plan: BudgetPlan | null; changed: boolean }>(), years = new Map<string, number>(), money = new Map<string, string>(), rates = new Map<string, number>();
    const planOf = async (le: string, fy: number) => { const k = `${le}|${fy}`; if (!plans.has(k)) { const path = planDocumentPath(orgId, le, fy), doc = await getDoc(path), plan = doc ? (doc.data as unknown as BudgetPlan) : null; plans.set(k, { path, doc, plan: plan && plan.status === 'approved' ? plan : null, changed: false }); } return plans.get(k)!; };
    let exceptions: BudgetException[] | null = null;
    for (const ask of asks) {
        const path = commitmentRecordPath(orgId, ask.kind, ask.key), before = await getDoc(path), prior = before ? (before.data as unknown as SourceCommitment) : null, sum = new Map<string, CommitmentLine>(), missing = new Set<string>();
        for (const l of ask.lines) {
            const le = leOf(units, l.cc), cc = units.get(l.cc);
            if (!le || !cc || gate?.legalEntityId === le.id) continue;
            if (!years.has(le.id)) { const p = periodAt(await yearsOf(orgId, le.id), day); years.set(le.id, p ? p.year.fy : 0); money.set(le.id, (await entityOf(orgId, le.id)).functionalCurrency || l.currency); }
            // An order placed next year keeps drawing on the year in which the money was set aside.
            const fy = prior?.lines.find((x) => x.legalEntityId === le.id)?.fy ?? years.get(le.id)!, p = fy ? await planOf(le.id, fy) : null;
            if (!p?.plan) { missing.add(le.name || le.id); continue; }
            const cur = p.plan.currency, rk = `${l.currency}|${cur}`;
            if (!rates.has(rk)) rates.set(rk, l.currency === cur ? 1 : await fxRate(l.currency, cur));
            const minor = Math.ceil(l.amount * rates.get(rk)! * minorFactor(cur) - 1e-6), k = `${le.id}|${fy}|${l.cc}|${l.cls}`, was = sum.get(k);
            sum.set(k, { legalEntityId: le.id, fy, currency: cur, costCenterId: l.cc, category: l.cls, amountMinor: minor + (was?.amountMinor ?? 0) });
        }
        const lines = Array.from(sum.values());
        out.note[ask.key] = { reserved: lines.reduce((s, l) => s + majorFromMinor(l.amountMinor, l.currency), 0), currency: lines[0]?.currency ?? '', missing: Array.from(missing), at };
        if (!lines.length && (!prior || prior.status === 'released')) continue;
        if (prior && lines.length === prior.lines.length && lines.every((l) => prior.lines.some((x) => x.legalEntityId === l.legalEntityId && x.fy === l.fy && x.costCenterId === l.costCenterId && x.category === l.category && x.amountMinor === l.amountMinor))) continue;
        for (const l of prior?.lines ?? []) await planOf(l.legalEntityId, l.fy);
        exceptions ??= (await listDocs(`organizations/${orgId}/corp_budget_exceptions`)).map((d) => ({ ...(d.data as unknown as BudgetException), id: d.id })).filter((e) => e.status === 'approved' && e.expiresOn >= day);
        const mine = exceptions.filter((e) => e.sourceDocumentId === ask.key && lines.some((l) => l.costCenterId === e.costCenterId && l.category === e.category));
        const keys = new Set([...lines, ...(prior?.lines ?? [])].map((l) => `${l.legalEntityId}|${l.fy}`)), used = Array.from(keys, (k) => plans.get(k)!).filter((p) => p.plan);
        for (const l of lines) {
            const p = plans.get(`${l.legalEntityId}|${l.fy}`)!.plan!, freed = (prior?.lines ?? []).filter((x) => x.legalEntityId === l.legalEntityId && x.fy === l.fy && x.costCenterId === l.costCenterId && x.category === l.category).reduce((s, x) => s + x.amountMinor, 0);
            const view: BudgetPlan = { ...p, lines: p.lines.map((x) => (x.costCenterId === l.costCenterId && x.category === l.category ? { ...x, committedMinor: x.committedMinor - freed } : x)) };
            const left = checkBudget(view, l.costCenterId, l.category, l.amountMinor, mine.find((e) => e.costCenterId === l.costCenterId && e.category === l.category) ?? null, day, ask.key);
            if (left.status === 'within_budget') continue;
            const cc = units.get(l.costCenterId), name = cc ? `${cc.code} ${cc.name}`.trim() : l.costCenterId, cls = BUDGET_CLASSES.find((c) => c.code === l.category)?.label ?? l.category, f = (n: number) => `${l.currency} ${majorFromMinor(n, l.currency).toLocaleString('en', { maximumFractionDigits: 2 })}`;
            throw new HttpError(409, left.status === 'no_approved_budget' ? `Cost center ${name} has no approved budget for ${cls.toLowerCase()} in ${l.fy}. Finance must add it before ${ask.key} can go on.` : `Cost center ${name} has ${f(Math.max(0, left.availableMinor))} left for ${cls.toLowerCase()} in ${l.fy}, and ${ask.key} needs ${f(l.amountMinor)}. Finance must raise the budget or approve an exception for ${ask.key}.`);
        }
        const next: SourceCommitment = { sourceKind: ask.kind, sourceKey: ask.key, sourceDocumentId: ask.key, version: (prior?.version ?? 0) + 1, status: lines.length ? 'reserved' : 'released', lines, exceptionIds: lines.length ? mine.map((e) => e.id) : [] };
        let t;
        try { t = transitionCommitment(used.map((p) => p.plan!), prior, next, mine, day); } catch (e) { throw new HttpError(409, e instanceof Error ? e.message : 'The budget could not be reserved.'); }
        for (const p of t.plans) { const held = plans.get(`${p.legalEntityId}|${p.fy}`)!; if (t.changedPlans.includes(`${p.legalEntityId}|${p.fy}`)) held.changed = true; held.plan = p; }
        out.writes.push({ path, fields: next as unknown as Write['fields'], ...(before ? { updateTime: before.updateTime } : { exists: false }) });
    }
    for (const p of plans.values()) if (p.changed) out.writes.push({ path: p.path, fields: { ...(p.plan as unknown as Write['fields']), version: (Number(p.doc!.data.version) || 0) + 1 }, updateTime: p.doc!.updateTime });
    return out;
}

/** For a project, missing money of a cost center is kept as a note until the order. Its approval still needs the budget. */
async function told(r: Obj, id: string, run: () => Promise<Reserved>): Promise<Reserved> {
    try { return await run(); } catch (e) { if (str(o(r.investment).kind) !== 'project' || !(e instanceof HttpError) || e.status !== 409) throw e; return { writes: [], note: { [id]: { reserved: 0, currency: '', missing: [], at: nowIso(), short: e.message } } }; }
}
/** The change that belongs to the next state of a requirement. */
export async function requirementReserve(orgId: string, id: string, next: Obj, currency: string): Promise<Reserved> {
    const orders = HELD.includes(str(next.status)) ? await placedOrders(orgId) : [];
    return told(next, id, () => reserve(orgId, [askOf(id, next, orders, currency)]));
}
async function placedOrders(orgId: string, without = ''): Promise<Doc[]> {
    return (await listDocs(`organizations/${orgId}/procurement_orders`)).filter((p) => PLACED.includes(str(p.data.status)) && !isTest(p.data) && baseOf(p.id) !== without);
}
/** The change that belongs to the approval of an order: its value replaces the estimates of the lines it orders. */
export async function orderReserve(orgId: string, poId: string, po: Obj, currency: string): Promise<Reserved> {
    const base = baseOf(poId), orders = [...(await placedOrders(orgId, base)), { id: poId, data: po } as unknown as Doc], ids = Array.from(new Set(objs(po.lines).map((l) => str(l.requirementId)).filter(Boolean))), asks: Ask[] = [];
    for (const id of ids) { const r = await getDoc(`organizations/${orgId}/procurement_requirements/${id}`); if (r) asks.push(askOf(id, r.data, orders, currency)); }
    const own = objs(po.lines).filter((l) => !str(l.requirementId) && (Number(l.heldTotal ?? l.total) || 0) > 0).map((l) => ({ cc: str(l.costCenterId), cls: clsOf(l.type), amount: Number(l.heldTotal ?? l.total), currency: str(po.currency) || currency }));
    if (own.length) asks.push({ kind: 'purchase_order', key: base, lines: own });
    return reserve(orgId, asks);
}
/** Sourcing starts (again): the budget must still be there. */
export async function rebook(orgId: string, id: string, currency: string): Promise<void> {
    const r = await getDoc(`organizations/${orgId}/procurement_requirements/${id}`);
    if (!r) return;
    const placed = await placedOrders(orgId), x = await told(r.data, id, () => reserve(orgId, [askOf(id, r.data, placed, currency)]));
    if (x.writes.length) await commit(x.writes);
}
/** Brings reservations back in line after a cancellation. It only follows what already happened, so it never blocks it. */
export async function settle(orgId: string, currency: string, requirementIds: string[], orderId = ''): Promise<string> {
    for (let i = 0; i < 3; i++) {
        try {
            const orders = await placedOrders(orgId), asks: Ask[] = [], cases = await listDocs(`organizations/${orgId}/procurement_quotations`);
            for (const id of new Set(requirementIds.filter(Boolean))) {
                const r = await getDoc(`organizations/${orgId}/procurement_requirements/${id}`);
                if (!r) continue;
                const mine = cases.filter((c) => str(c.data.requirementId) === id), ordered = orders.some((p) => objs(p.data.lines).some((l) => str(l.requirementId) === id));
                asks.push(askOf(id, r.data, orders, currency, ordered || !mine.length || mine.some((c) => str(c.data.status) !== 'cancelled')));
            }
            if (orderId && !orders.some((p) => baseOf(p.id) === baseOf(orderId))) asks.push({ kind: 'purchase_order', key: baseOf(orderId), lines: [] });
            const r = await reserve(orgId, asks);
            if (r.writes.length) await commit(r.writes);
            return '';
        } catch (e) { if (i === 2) { console.warn('Budget reservation not updated', orgId, e instanceof Error ? e.message : ''); return 'The budget reservation could not be updated. Finance can check it on the budget page.'; } }
    }
    return '';
}

export const purchaseBudgetRoutes = {
    // What is reserved for one purchase, for people who can open it.
    'POST /api/org/procurement/budget/reserved': [
        orgRoute('org.procurement.budget.reserved', 'PRC.case.view', async (ctx) => {
            const id = str(ctx.body.requirementId);
            if (!/^[A-Z0-9]{6,20}$/.test(id)) throw new HttpError(404, 'Requirement not found.');
            const { runAs } = await import('./guards'), { purchaseRequirementRoutes } = await import('./purchaseRequirements');
            await runAs(ctx, purchaseRequirementRoutes['POST /api/org/procurement/req/get'], { id });
            const d = (await getDoc(commitmentRecordPath(ctx.orgId, 'purchase_requirement', id)))?.data, note = o((await getDoc(`organizations/${ctx.orgId}/procurement_requirements/${id}`))?.data.budgetReserve), units = await unitsOf(ctx.orgId);
            return { status: str(d?.status) || 'none', missing: Array.isArray(note.missing) ? note.missing.map(str) : [], lines: objs(d?.lines).map((l) => ({ costCenter: `${units.get(str(l.costCenterId))?.code ?? ''} ${units.get(str(l.costCenterId))?.name ?? ''}`.trim(), cls: BUDGET_CLASSES.find((c) => c.code === str(l.category))?.label ?? '', fy: Number(l.fy), currency: str(l.currency), amount: majorFromMinor(Number(l.amountMinor) || 0, str(l.currency)) })) };
        }),
    ],
};
