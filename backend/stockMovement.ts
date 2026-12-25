import { HttpError, getDoc, isObj, nowIso, str, writeDoc, type Doc } from './core';
import { hasPerm, orgRoute, type OrgContext } from './guards';
import { orgUsers, record } from './org';
import { bypass } from './testModeCore';
import { getAuthority } from './procurementPolicy';
import { approvalRoute, holdsStep, type Step } from './purchaseOrders';
import { commit, entityOf, financeState, issueValue, leOf, mappingOf, nameOf, post, roleAccount, round2, round4, stockValOf, P, type PostLine, type StockMove, type Unit, type Write } from './finCore';

// ---------------------------------------------------------------------------
// One way to move stock and money together, shared by transfers between warehouses and production orders.
//
// The stock journal, the value of the stock, the ledger entry and the document that caused it are saved in one commit: all of
// them or none. While Finance is not live for the legal entity, quantities move and nothing is posted. A test document
// changes itself only. Callers hold the 'inventory_movements' lock.
// ---------------------------------------------------------------------------

export type Obj = Record<string, unknown>;
export const o = (v: unknown): Obj => (isObj(v) ? v : {});
export const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
export const day = () => nowIso().slice(0, 10);
const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 140);

export interface Entity { leId: string; leCode: string; live: boolean; currency: string }
export async function entityFor(ctx: OrgContext, units: Map<string, Unit>, nodeId: string): Promise<Entity> {
    const le = leOf(units, nodeId);
    if (!le) throw new HttpError(409, `${units.get(nodeId)?.code ?? nodeId} belongs to no legal entity.`);
    const [e, state] = await Promise.all([entityOf(ctx.orgId, le.id), financeState(ctx.orgId, le.id)]);
    if (state === 'blocked') throw new HttpError(409, `Finance for ${le.code} ${le.name} is closed or blocked for posting, so stock cannot move now.`);
    return { leId: le.id, leCode: le.code, live: state === 'live', currency: e.functionalCurrency || str(le.attributes.currencyCode) || str(ctx.org.data.currencyCode) };
}

export interface Move {
    material: Doc;
    warehouseId: string;
    /** Change in the stock unit: above zero comes in, below zero goes out. */
    qty: number;
    /** Value that comes in, in the currency of the legal entity. Outgoing stock is valued here, at moving average. */
    value?: number;
    type: string;
    /** Reserved stock this movement uses up. */
    reserved?: number;
    note?: Obj;
}
export interface Counter { role: string; ccId: string; amount: number; side: 'D' | 'C'; description: string; categoryCode?: string }

/** What the stock that goes out is worth now. Zero while Finance is not live. */
export async function outValue(orgId: string, entity: Entity, warehouseId: string, material: Doc, qty: number): Promise<number> {
    if (!entity.live) return 0;
    try { return issueValue(await stockValOf(orgId, warehouseId, material.id), qty); }
    catch (e) { throw e instanceof HttpError ? new HttpError(409, `${str(material.data.materialNumber)}: ${e.message} Finance must value the opening stock first.`) : e; }
}

/**
 * Posts one movement document. `counters` are the other side of the ledger entry; both sides must be equal.
 * `final` gives the writes of the document itself, once the journal number is known.
 */
export async function moveStock(ctx: OrgContext, a: {
    entity: Entity; event: string; ref: string; key: string; narrative: string; kind: string; route: string; trace?: Obj; approvalRef?: string;
    moves: Move[]; counters: Counter[]; final: (journalId: string) => Write[];
}): Promise<string> {
    const at = nowIso(), extra: Write[] = [], lines: PostLine[] = [], stock: StockMove[] = [], map = a.entity.live ? await mappingOf(ctx.orgId, a.entity.leId) : null;
    if (new Set(a.moves.map((m) => `${m.warehouseId}|${m.material.id}`)).size !== a.moves.length) throw new HttpError(400, 'A material is listed twice for the same warehouse.');
    for (const [i, m] of a.moves.entries()) {
        const number = str(m.material.data.materialNumber), cat = str(m.material.data.categoryCode), value = round2(m.value ?? 0);
        extra.push({ path: `organizations/${ctx.orgId}/material_journal/${safe(`${a.key}_${i + 1}`)}`, exists: false, fields: {
            materialId: m.material.id, warehouseId: m.warehouseId, materialNumber: number, type: m.type, status: 'posted', reconciled: true,
            balancesDelta: { ...(m.qty ? { physicalStock: round4(m.qty) } : {}), ...(m.reserved ? { reservedStock: round4(m.reserved) } : {}) },
            reference: a.ref, source: a.kind, createdAt: at, postedAt: at, postedBy: ctx.uid, version: 1, ...(a.entity.live ? {} : { financeNote: 'Finance not live: not posted' }), ...(m.note ?? {}),
        } });
        if (!map || !m.qty) continue;
        const v = await stockValOf(ctx.orgId, m.warehouseId, m.material.id), held = await getDoc(P(ctx.orgId).stock(m.warehouseId, m.material.id));
        const gl = str(held?.data.glCode) || roleAccount(map, 'INVENTORY', cat, { event: a.event, costCenterId: m.warehouseId });
        if (value > 0) lines.push({ side: m.qty > 0 ? 'D' : 'C', glCode: gl, ccId: m.warehouseId, amount: value, description: `${number} ${str(m.material.data.name)}: ${round4(Math.abs(m.qty))}`.slice(0, 200), materialId: m.material.id, qty: round4(m.qty) });
        stock.push({ warehouseId: m.warehouseId, materialId: m.material.id, materialNumber: number, qty: round4(m.qty), value: m.qty > 0 ? value : -value, expectedUpdateTime: v.updateTime, glCode: gl });
    }
    if (map) for (const c of a.counters) if (round2(c.amount) > 0) lines.push({ side: c.side, glCode: roleAccount(map, c.role, c.categoryCode ?? '', { event: a.event, costCenterId: c.ccId }), ccId: c.ccId, amount: round2(c.amount), description: c.description.slice(0, 200) });
    if (map && lines.length) {
        return (await post(ctx, {
            leId: a.entity.leId, type: a.event, docCurrency: a.entity.currency, fxRate: 1, lines, narrative: a.narrative, source: { kind: a.kind, id: a.ref, ref: a.ref, route: a.route }, trace: a.trace, sourceKey: a.key, approvalRef: a.approvalRef, stock, extra,
            extraForJournal: async (id) => a.final(ctx.testRecord === true ? '' : id),
        })).id;
    }
    // Stock without any value still moves in Finance, so that quantities agree.
    for (const s of stock) {
        const doc = await getDoc(P(ctx.orgId).stock(s.warehouseId, s.materialId));
        extra.push({ path: P(ctx.orgId).stock(s.warehouseId, s.materialId), fields: { leId: a.entity.leId, warehouseId: s.warehouseId, materialId: s.materialId, materialNumber: s.materialNumber, glCode: s.glCode, updatedAt: at }, mask: ['leId', 'warehouseId', 'materialId', 'materialNumber', 'glCode', 'updatedAt'], increments: { qtyM: Math.round(s.qty * 10000), valueC: 0 }, ...(doc ? { updateTime: doc.updateTime } : { exists: false }) });
    }
    await commit([...(ctx.testRecord === true ? [] : extra), ...a.final('')]);
    return '';
}

// ----- Approval along the chart of authority, shared by both documents -----

/** The people who must approve a value. Below the limit of the organization, one independent person is enough. */
export async function stepsFor(ctx: OrgContext, leId: string, amount: number, from: number, rule: string): Promise<Step[]> {
    if (amount < from) return [];
    const me = (await orgUsers(ctx.orgId)).find((u) => u.id === ctx.uid) ?? null, route = await approvalRoute(ctx.orgId, me, amount, await getAuthority(ctx.orgId, leId), ctx.testMode === true);
    if (route.problems.length && !bypass(ctx, rule)) throw new HttpError(409, route.problems.join(' '));
    return route.steps;
}
export interface Turn { ok: boolean; why: string; step: Step | null; skip: boolean }
/** Who may decide now, from the same rule that the decision enforces. */
export function turnOf(ctx: OrgContext, a: { waiting: boolean; right: boolean; steps: unknown; amount: number; makers: string[]; makerWhy: string }): Turn {
    const no = (why: string, step: Step | null = null): Turn => ({ ok: false, why, step, skip: false });
    if (!a.waiting) return no('');
    if (!a.right) return no('You do not hold the right to approve this here.');
    const steps = objs(a.steps) as unknown as Step[], step = steps.find((s) => s.status === 'pending') ?? null;
    const against = a.makers.includes(ctx.uid) ? a.makerWhy : steps.some((s) => s.status === 'approved' && s.by === ctx.uid) ? 'You approved an earlier level, so a different person must approve this one.' : step && !holdsStep(ctx, step, a.amount) ? `Level ${step.level} is approved by ${step.positionTitle}.` : '';
    if (against && ctx.testMode !== true) return no(against, step);
    return { ok: true, why: '', step, skip: !!against };
}
/** Signs the level that waits. `done` is true when no level is left. */
export function sign(ctx: OrgContext, steps: unknown, turn: Turn, note: string): { steps: Obj[]; done: boolean } {
    const next = objs(steps).map((s) => (turn.step && str(s.level) === turn.step.level && str(s.status) === 'pending' ? { ...s, status: 'approved', by: ctx.uid, byName: nameOf(ctx.me), at: nowIso(), note } : s));
    return { steps: next, done: next.every((s) => str(s.status) === 'approved') };
}
export const logLine = (ctx: OrgContext, action: string, note: string, from = '', to = ''): Obj => ({ at: nowIso(), by: ctx.uid, byName: nameOf(ctx.me), action, note: note.slice(0, 400), from, to });

// ----- Limits set by the organization -----

export interface MoveRules { transferFrom: number; transitDays: number; productionFrom: number; overUsePct: number; overOutputPct: number; varianceFrom: number }
export const MOVE_RULES: MoveRules = { transferFrom: 0, transitDays: 5, productionFrom: 0, overUsePct: 5, overOutputPct: 5, varianceFrom: 0 };
export const MOVE_RULE_LABEL: Record<keyof MoveRules, string> = {
    transferFrom: 'Transfers follow the chart of authority from this value', transitDays: 'Days a transfer may be on the way', productionFrom: 'Production orders follow the chart of authority from this value',
    overUsePct: 'Material use above the recipe without a reason, %', overOutputPct: 'Output above the order, %', varianceFrom: 'Cost differences follow the chart of authority from this value',
};
const rulesPath = (orgId: string) => `organizations/${orgId}/inventory_setup/movement_rules`;
const TRANSFER_KEYS: Array<keyof MoveRules> = ['transferFrom', 'transitDays'];
export async function moveRules(orgId: string): Promise<MoveRules & { version: number }> {
    const d = (await getDoc(rulesPath(orgId)))?.data ?? {}, r = o(d.rules);
    return { ...(Object.fromEntries((Object.keys(MOVE_RULES) as Array<keyof MoveRules>).map((k) => [k, typeof r[k] === 'number' && (r[k] as number) >= 0 ? r[k] : MOVE_RULES[k]])) as unknown as MoveRules), version: Number(d.version) || 0 };
}
const keysOf = (part: 'transfer' | 'production') => (Object.keys(MOVE_RULES) as Array<keyof MoveRules>).filter((k) => TRANSFER_KEYS.includes(k) === (part === 'transfer'));
/** What the limits screen of one part shows. */
export const limitsView = (ctx: OrgContext, part: 'transfer' | 'production', rules: MoveRules & { version: number }) => ({
    version: rules.version, canEdit: ctx.role === 'org_super_admin' || hasPerm(ctx.permissions, part === 'transfer' ? 'INV.controls.setup' : 'PLN.configure'), items: keysOf(part).map((k) => ({ key: k, label: MOVE_RULE_LABEL[k], value: rules[k] })),
});
async function saveRules(ctx: OrgContext, part: 'transfer' | 'production') {
    const now = await moveRules(ctx.orgId), raw = o(ctx.body.rules), reason = str(ctx.body.reason).trim(), { version: _v, ...next } = now, changed: string[] = [];
    if (reason.length < 10 || reason.length > 300) throw new HttpError(400, 'Give a reason of 10 to 300 characters.');
    if (Number(ctx.body.expectedVersion) !== now.version) throw new HttpError(409, 'Someone else changed the limits. Reload and try again.');
    for (const k of keysOf(part)) {
        const n = typeof raw[k] === 'number' ? (raw[k] as number) : NaN, low = k === 'transitDays' ? 1 : 0, top = k === 'transitDays' ? 180 : /Pct$/.test(k) ? 100 : 1e12;
        if (!Number.isFinite(n) || n < low || n > top) throw new HttpError(400, `${MOVE_RULE_LABEL[k]}: ${low} to ${top.toLocaleString('en-US')}.`);
        if (n !== now[k]) changed.push(`${MOVE_RULE_LABEL[k]}: ${now[k]} to ${n}`);
        next[k] = n;
    }
    if (!changed.length) throw new HttpError(400, 'Nothing changed.');
    const doc = await getDoc(rulesPath(ctx.orgId)), data = { rules: { ...next }, version: now.version + 1, updatedAt: nowIso(), updatedBy: ctx.uid, reason };
    if (!(await writeDoc(rulesPath(ctx.orgId), data, doc ? { updateTime: doc.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed the limits. Reload and try again.');
    await writeDoc(`${rulesPath(ctx.orgId)}/versions/${data.version}`, data, { exists: false });
    await record(ctx, `org.${part === 'transfer' ? 'inv.transfers' : 'pln.orders'}.limits`, part === 'transfer' ? 'Transfer limits' : 'Production limits', `Version ${data.version}. ${changed.join('. ')}. ${reason}`.slice(0, 400));
    return { ok: true, version: data.version };
}
export const movementRuleRoutes = {
    'POST /api/org/inv/transfers/limits': [orgRoute('org.inv.transfers.limits', 'INV.controls.setup', (ctx: OrgContext) => saveRules(ctx, 'transfer'))],
    'POST /api/org/pln/orders/limits': [orgRoute('org.pln.orders.limits', 'PLN.configure', (ctx: OrgContext) => saveRules(ctx, 'production'))],
};
