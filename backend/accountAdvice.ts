import { HttpError, listDocs, str, type Doc } from './core';
import { can } from './procurementSetup';
import { orgRoute } from './guards';
import { chartOf, choosableAccounts, leOf, mappingOf, objs, receiptAccount, unitsOf, workOrderChart, type Mapping } from './finCore';
import { resolveAccountRule } from './finAccountRules';

// ---------------------------------------------------------------------------
// Which account a purchase is charged to. Finance decides it once, by category and cost center, in the account mapping
// (Finance > GL Accounts > Mapping, transaction "Purchase line") through its own proposal and approval. Every way into
// purchasing asks here: people, maintenance, stock replenishment, production planning and investments.
// ---------------------------------------------------------------------------

export type AccountBasis = 'finance' | 'previous' | '';
/** `fixed`: receipts post there whatever is chosen. `open`: how many accounts a person could choose from. */
export interface AccountAdvice { code: string; name: string; basis: AccountBasis; why: string; fixed?: boolean; open?: number; leId?: string; leCode?: string; leName?: string }
const NONE: AccountAdvice = { code: '', name: '', basis: '', why: '' };

/** The account Finance approved for this category and cost center, or none. */
export const financeAccount = (m: Mapping, categoryCode: string, costCenterId: string) => resolveAccountRule(m.rules, 'PURCHASE', { event: 'PUR_LINE', categoryCode, costCenterId })?.account ?? '';

/** The account last approved for the same category, first on the same cost center. */
export function previousAccount(orders: Doc[], categoryCode: string, costCenterId: string, allowed: Set<string>): string {
    let other = '';
    for (const p of orders.filter((x) => str(x.data.approvedAt) && x.data.testRecord !== true).sort((a, b) => str(b.data.approvedAt).localeCompare(str(a.data.approvedAt)))) {
        for (const l of objs(p.data.lines)) {
            if (str(l.categoryCode) !== categoryCode || !allowed.has(str(l.glCode))) continue;
            if (str(l.costCenterId) === costCenterId) return str(l.glCode);
            other ||= str(l.glCode);
        }
    }
    return other;
}

export async function adviseAccount(orgId: string, q: { costCenterId: string; categoryCode: string; type?: string; workOrder?: boolean; previous?: boolean }): Promise<AccountAdvice> {
    if (!q.costCenterId || !q.categoryCode) return NONE;
    const { le, accounts } = q.workOrder ? await workOrderChart(orgId, [q.costCenterId]) : await choosableAccounts(orgId, q.costCenterId, q.categoryCode), by = new Map(accounts.map((a) => [a.code, a.name])), map = await mappingOf(orgId, le.id), open = accounts.length;
    const fixed = q.type && !q.workOrder ? await receiptAccount(orgId, { costCenterId: q.costCenterId, type: q.type, categoryCode: q.categoryCode }, map) : '';
    if (fixed) return { code: fixed, name: (await chartOf(orgId, le.id)).get(fixed)?.name ?? '', basis: 'finance', fixed: true, open, leId: le.id, leCode: le.code, leName: le.name, why: q.type === 'asset' ? 'Account for received assets, set by Finance.' : 'Stock account, set by Finance.' };
    const rule = financeAccount(map, q.categoryCode, q.costCenterId);
    if (rule && by.has(rule)) return { code: rule, name: by.get(rule)!, basis: 'finance', open, why: 'Set by Finance for this category.' };
    if (q.previous !== false) {
        const code = previousAccount(await listDocs(`organizations/${orgId}/procurement_orders`), q.categoryCode, q.costCenterId, new Set(by.keys()));
        if (code) return { code, name: by.get(code)!, basis: 'previous', open, why: 'Used on the last approved order of this category.' };
    }
    return { ...NONE, open, why: rule ? `Finance set account ${rule}, which is not active any more.` : open ? '' : 'Finance has not set the account for this category yet.' };
}

/** Lines charged to another account than the one Finance set, for the checks of an order. */
export async function awayFromFinance(orgId: string, lines: Array<Record<string, unknown>>): Promise<Array<{ no: number; code: string; rule: string }>> {
    const units = await unitsOf(orgId), maps = new Map<string, Mapping>(), out: Array<{ no: number; code: string; rule: string }> = [];
    for (const l of lines) {
        const le = leOf(units, str(l.costCenterId));
        if (!le) continue;
        if (!maps.has(le.id)) maps.set(le.id, await mappingOf(orgId, le.id));
        const rule = financeAccount(maps.get(le.id)!, str(l.categoryCode), str(l.costCenterId));
        if (rule && rule !== str(l.glCode) && str(l.glCode) !== (await receiptAccount(orgId, { costCenterId: str(l.costCenterId), type: str(l.type), categoryCode: str(l.categoryCode) }, maps.get(le.id)!))) out.push({ no: Number(l.no), code: str(l.glCode), rule });
    }
    return out;
}

export const accountAdviceRoutes = {
    'POST /api/org/procurement/req/account': [
        orgRoute('org.procurement.req.account', 'PRC.case.view', async (ctx) => {
            const costCenterId = str(ctx.body.costCenterId), categoryCode = str(ctx.body.categoryCode).slice(0, 60), workOrder = ctx.body.workOrder === true, type = ['material', 'service', 'asset'].includes(str(ctx.body.type)) ? str(ctx.body.type) : '';
            if (!/^[A-Za-z0-9_-]{1,128}$/.test(costCenterId)) throw new HttpError(400, 'Choose the cost center first.');
            const a = await adviseAccount(ctx.orgId, { costCenterId, categoryCode, type, workOrder });
            return { ...a, finance: a.basis === 'finance', canSet: can(ctx, 'FIN.mapping.manage') };
        }),
    ],
};
