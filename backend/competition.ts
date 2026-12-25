import { listDocs, str, type Doc } from './core';
import type { OrgContext } from './guards';
import { requirementsPath } from './procurementSetup';
import { METHODS, getAuthority, resolveAuthority, type Authority } from './procurementPolicy';
import { ccOf, casesPath, o, objs, ordersPath, PLACED } from './purchaseOrders';
import { withKinds } from './purchaseKinds';
import { entityOfLines } from './procurementRules';
import { isTest } from './testRecords';
import { STANDARD } from '../src/shared/procurementStandard';
import { classOf, sourceOf } from '../src/shared/purchaseKinds';

// ---------------------------------------------------------------------------
// How much competition a purchase really needs.
//
// The value that counts is the highest of the estimate, the item budgets and the price about to be accepted, plus what
// was bought on demand for the same cost center and category shortly before. So a low estimate or a need cut into small
// purchases never leads to less competition: every gap needs an approved exception from the chart of authority.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
export const COMPETITION: Record<string, number> = { direct: 0, single_source: 0, rfq: 1, rfp: 1, rft: 2, open_tender: 3 };
/** Sealed, scored in two envelopes and opened by several people, a full proposal is as strict as an invited tender. */
export const strengthOf = (d: Obj, mode = str(o(d.review).mode)) => (mode === 'rfp' && Object.keys(o(d.rfp)).length ? 2 : COMPETITION[mode] ?? 0);

export interface Need { value: number; related: number; relatedIds: string[]; minQuotes: number; minSigns: number; gaps: string[] }

/** Pure: what the chart asks for at this value, and where this quotation falls short. */
export function needAt(authority: Authority, d: Obj, value: number, related: number, relatedIds: string[], lockedQuotes: number): Need {
    const at = resolveAuthority(authority, value + related), review = o(d.review), received = objs(d.quotes).length, gaps: string[] = [];
    const minQuotes = Math.max(lockedQuotes, at.sourcing.minQuotes, Number(review.minQuotes) || 0);
    if (received < minQuotes) gaps.push(`${received} of ${minQuotes} quotes`);
    if (strengthOf(d) < (COMPETITION[at.sourcing.method] ?? 0)) gaps.push(`${METHODS.find((m) => m.code === str(review.mode))?.label ?? 'This method'} instead of ${at.sourcing.methodLabel}`);
    if (at.requires.sealed && review.sealed !== true) gaps.push('prices were not sealed');
    return { value, related, relatedIds, minQuotes, minSigns: Math.max(Number(review.minEvaluators) || 0, at.sourcing.minEvaluators, at.requires.tenderCommittee), gaps };
}

/** What was bought on demand for the same cost center and category within the split window, leaving this purchase out. */
export async function relatedSpend(ctx: OrgContext, d: Obj, id: string, days: number): Promise<{ total: number; ids: string[] }> {
    if (!(days > 0)) return { total: 0, ids: [] };
    const [reqs, cases, orders] = await Promise.all([listDocs(requirementsPath(ctx.orgId)), listDocs(casesPath(ctx.orgId)), listDocs(ordersPath(ctx.orgId))]);
    const source = new Map(reqs.map((r) => [r.id, sourceOf(r.data)]));
    if (source.get(str(d.requirementId)) !== 'demand') return { total: 0, ids: [] };
    const from = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10), keys = new Set(objs(d.lines).map((l) => `${ccOf(l)}|${str(l.categoryCode)}`));
    const near = (x: Obj) => isTest(x) === isTest(d) && (str(x.originAt) || str(x.createdAt)).slice(0, 10) >= from && objs(x.lines).some((l) => keys.has(`${ccOf(l)}|${str(l.categoryCode)}`));
    const ownOrder = (p: Doc) => objs(p.data.lines).some((l) => str(l.quotationId) === id), latest = new Map<string, Doc>();
    for (const p of orders) {
        if (ownOrder(p) || !near(p.data) || !['pending_approval', 'approved', ...PLACED].includes(str(p.data.status))) continue;
        const key = str(p.data.baseNumber) || p.id;
        if (!latest.has(key) || p.id > latest.get(key)!.id) latest.set(key, p);
    }
    const bought = (await withKinds(ctx.orgId, Array.from(latest.values()))).filter((p) => classOf(p.data).source === 'demand');
    const ordered = new Set(orders.filter((p) => !['cancelled', 'superseded', 'rejected'].includes(str(p.data.status))).flatMap((p) => objs(p.data.lines).map((l) => str(l.quotationId))));
    const chosen = cases.filter((c) => c.id !== id && str(c.data.status) === 'recommended' && !ordered.has(c.id) && near(c.data) && source.get(str(c.data.requirementId)) === 'demand');
    const total = bought.reduce((s, p) => s + (Number(p.data.baseTotal) || 0), 0) + chosen.reduce((s, c) => s + (Number(o(c.data.recommendation).base) || 0), 0);
    return { total: Math.round(total * 100) / 100, ids: [...bought, ...chosen].map((x) => x.id) };
}

/** The competition this quotation needs for each possible award value. */
export async function competitionFor(ctx: OrgContext, d: Obj, id: string, estimate: number | null, award: number): Promise<{ authority: Authority; at: (award: number) => Need }> {
    const authority = await getAuthority(ctx.orgId, await entityOfLines(ctx.orgId, objs(d.lines)));
    const near = await relatedSpend(ctx, d, id, authority.controls.splitOrderDays), locked = Math.max(STANDARD.private.minQuotes, Number(o(o(d.rules).limits).minQuotes) || 0);
    return { authority, at: (v) => needAt(authority, d, Math.max(estimate ?? 0, v, award), near.total, near.ids, locked) };
}
/** The highest value of an order already made from this quotation, taxes and charges included. */
export async function orderedValue(orgId: string, id: string): Promise<number> {
    return Math.max(0, ...(await listDocs(ordersPath(orgId))).filter((p) => !['cancelled', 'superseded'].includes(str(p.data.status)) && objs(p.data.lines).some((l) => str(l.quotationId) === id)).map((p) => Math.max(Number(p.data.baseTotal) || 0, Number(o(p.data.validation).baseTotal) || 0)));
}
