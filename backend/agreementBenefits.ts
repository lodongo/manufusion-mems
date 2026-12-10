import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { requireProcurement } from './procurementSetup';
import { record } from './org';
import { agreementLinker, loadLinkData, placedOrders, type LinkData } from './agreementPerformance';
import { PA_ID, converter, itemKey } from './purchaseAgreementModel';
import { orderDateOf, stockOf } from './vendorPerformanceModel';
import { ratesOf } from './purchaseOrders';

// ---------------------------------------------------------------------------
// Actual benefits of purchase agreements: the saving realised on every posted goods receipt line bought under an
// agreement, against the material's standard price (the price the agreement was measured against), at the price actually
// paid on the order. Logged straight after the receipt posts and updated when part of it is reversed; one record per
// agreement, receipt and line, so logging again never double counts. Shown on the agreement's Actual Benefits tab.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
export const benefitsPath = (orgId: string) => `organizations/${orgId}/purchase_agreement_benefits`;
const safeId = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 140);

export interface BenefitInput {
    pa: { id: string; number: string; vendorId: string; vendorName: string; currency: string };
    item: Obj;
    po: { id: string; number: string; currency: string };
    line: Obj;
    delivery: Obj;
    receivedQty: number;
    reversedQty: number;
    convert: (amount: number, from: string, to: string) => number | null;
    orgCurrency: string;
}

/**
 * The benefit of one received line: net quantity (received less reversed) × (standard price − price paid), in the
 * agreement currency and the organization currency. With no standard price the saving is not known (null).
 */
export function benefitOf(i: BenefitInput): Obj {
    const q = o(i.item.quote), std = o(i.item.standard);
    const cur = i.pa.currency || str(q.currency);
    const agreed = i.convert(num(q.unitPrice), str(q.currency) || cur, cur);
    const actual = i.convert(num(i.line.netUnitPrice), i.po.currency, cur);
    const sp = std.unitPrice === '' || std.unitPrice === null || std.unitPrice === undefined ? null : Number(std.unitPrice);
    const standard = sp !== null && Number.isFinite(sp) && sp > 0 ? i.convert(sp, str(std.currency) || cur, cur) : null;
    const netQty = r4(Math.max(0, i.receivedQty - i.reversedQty));
    const perUnit = standard !== null && actual !== null ? r4(standard - actual) : null;
    const benefit = perUnit !== null ? r2(netQty * perUnit) : null;
    const benefitOrg = benefit !== null ? i.convert(benefit, cur, i.orgCurrency) : null;
    const recNo = str(i.delivery.recNo);
    return {
        id: safeId(`${i.pa.id}_${recNo || str(i.delivery.id)}_${num(i.line.no)}`),
        paId: i.pa.id,
        paNumber: i.pa.number,
        vendorId: i.pa.vendorId,
        vendorName: i.pa.vendorName,
        poId: i.po.id,
        poNumber: i.po.number,
        lineNo: num(i.line.no),
        recNo,
        deliveryId: str(i.delivery.id),
        receivedOn: str(i.delivery.date),
        journals: Array.isArray(i.delivery.journals) ? (i.delivery.journals as unknown[]).map((j) => (isObj(j) ? str(j.id) : str(j))).filter(Boolean).slice(0, 10) : [],
        materialId: str(i.item.materialId),
        warehouseId: str(i.item.warehouseId),
        materialNumber: str(i.item.materialNumber),
        name: str(i.item.name) || str(i.line.itemName),
        unit: str(i.line.unit),
        receivedQty: r4(i.receivedQty),
        reversedQty: r4(i.reversedQty),
        netQty,
        currency: cur,
        standardPrice: standard === null ? null : r4(standard),
        agreedPrice: agreed === null ? null : r4(agreed),
        actualPrice: actual === null ? null : r4(actual),
        savingPerUnit: perUnit,
        benefit,
        orgCurrency: i.orgCurrency,
        benefitOrg: benefitOrg === null ? null : r2(benefitOrg),
        aboveAgreed: actual !== null && agreed !== null && actual > agreed * 1.0001,
    };
}

/** Benefit records for one purchase order's posted goods receipts (lines bought under an agreement only). */
export function benefitsOfOrder(poId: string, po: Obj, link: LinkData, convert: BenefitInput['convert'], orgCurrency: string): Obj[] {
    const linker = agreementLinker(link, () => 1);
    const date = orderDateOf(po);
    const out: Obj[] = [];
    for (const dv of objs(po.deliveries)) {
        if (str(dv.kind) && str(dv.kind) !== 'goods') continue;
        if (str(dv.status) && !['posted', 'part_reversed', 'reversed'].includes(str(dv.status))) continue;
        for (const g of objs(dv.lines)) {
            const line = objs(po.lines).find((l) => num(l.no) === num(g.no));
            if (!line) continue;
            const ref = linker(po, line, date);
            if (!ref) continue;
            const pa = link.agreements.find((a) => a.id === ref.id);
            const stock = stockOf(line, link.reqLines, link.byNumber);
            const item = pa && stock ? objs(pa.data.items).find((i) => itemKey(i) === `${stock.materialId}|${stock.warehouseId}`) : undefined;
            if (!pa || !item) continue;
            out.push(benefitOf({
                pa: { id: pa.id, number: str(pa.data.number) || pa.id, vendorId: str(pa.data.vendorId), vendorName: str(pa.data.vendorName), currency: str(pa.data.currency) },
                item, po: { id: poId, number: str(po.number) || poId, currency: str(po.currency) }, line, delivery: dv,
                receivedQty: num(g.qty), reversedQty: num(g.reversedQty), convert, orgCurrency,
            }));
        }
    }
    return out;
}

const SAME_KEYS = ['receivedQty', 'reversedQty', 'netQty', 'standardPrice', 'agreedPrice', 'actualPrice', 'benefit', 'benefitOrg'];

/**
 * Logs (or brings up to date) the actual benefits of an order's posted receipts. Called after a receipt posts and after
 * a receipt correction is approved; safe to call again (one record per agreement, receipt and line).
 */
export async function logAgreementBenefits(orgId: string, poId: string, by: string): Promise<{ logged: number; updated: number }> {
    const doc = await getDoc(`organizations/${orgId}/procurement_orders/${poId}`);
    if (!doc || !objs(doc.data.deliveries).length) return { logged: 0, updated: 0 };
    const link = await loadLinkData(orgId, str(doc.data.vendorId));
    if (!link.refs.length) return { logged: 0, updated: 0 };
    const org = await getDoc(`organizations/${orgId}`);
    const orgCurrency = str(org?.data.currencyCode);
    const { rate } = await ratesOf(orgCurrency);
    const rows = benefitsOfOrder(doc.id, doc.data, link, converter(rate), orgCurrency);
    let logged = 0, updated = 0;
    const at = nowIso();
    for (const b of rows) {
        const path = `${benefitsPath(orgId)}/${str(b.id)}`;
        const prev = await getDoc(path);
        if (prev && SAME_KEYS.every((k) => JSON.stringify(prev.data[k] ?? null) === JSON.stringify(b[k] ?? null))) continue;
        await writeDoc(path, { ...b, loggedAt: str(prev?.data.loggedAt) || at, loggedBy: str(prev?.data.loggedBy) || by, updatedAt: at, history: [...objs(prev?.data.history), { at, by, netQty: b.netQty, benefit: b.benefit }].slice(-20) });
        if (prev) updated++; else logged++;
    }
    return { logged, updated };
}

/** After a receipt posts: log its benefits without ever failing the receipt (a failure is audited and can be rebuilt). */
export async function logBenefitsAfterPosting(ctx: OrgContext, poId: string) {
    try {
        const r = await logAgreementBenefits(ctx.orgId, poId, ctx.uid);
        if (r.logged || r.updated) await record(ctx, 'org.procurement.agreements.benefits_logged', poId, `Actual benefits from ${poId}: ${r.logged} logged, ${r.updated} updated`);
    } catch (e) {
        await record(ctx, 'org.procurement.agreements.benefits_failed', poId, `Actual benefits of ${poId} not logged: ${e instanceof Error ? e.message.slice(0, 300) : 'unknown'}. Use Rebuild on the agreement.`).catch(() => undefined);
    }
}

const totalsOf = (rows: Obj[]) => {
    const known = rows.filter((r) => r.benefit !== null && r.benefit !== undefined);
    return {
        lines: rows.length,
        orders: new Set(rows.map((r) => str(r.poId))).size,
        receipts: new Set(rows.map((r) => str(r.recNo) || str(r.deliveryId))).size,
        netQty: r4(rows.reduce((s, r) => s + num(r.netQty), 0)),
        benefit: r2(known.reduce((s, r) => s + num(r.benefit), 0)),
        benefitOrg: r2(known.reduce((s, r) => s + num(r.benefitOrg), 0)),
        noStandardPrice: rows.length - known.length,
        aboveAgreed: rows.filter((r) => r.aboveAgreed === true).length,
    };
};

async function agreementOf(ctx: OrgContext, id: string): Promise<Doc> {
    requireProcurement(ctx);
    if (!PA_ID.test(id)) throw new HttpError(400, 'Choose an agreement.');
    const doc = await getDoc(`organizations/${ctx.orgId}/purchase_agreements/${id}`);
    if (!doc) throw new HttpError(404, 'Agreement not found.');
    return doc;
}

export const agreementBenefitRoutes = {
    // The Actual Benefits tab: every logged receipt line of the agreement, newest first, with totals.
    'POST /api/org/procurement/agreements/benefits': [
        orgRoute('org.procurement.agreements.benefits', 'PRC.agreements.view', async (ctx) => {
            const doc = await agreementOf(ctx, str(ctx.body.id));
            const rows: Obj[] = (await listDocs(benefitsPath(ctx.orgId))).filter((b) => str(b.data.paId) === doc.id).map((b) => ({ ...b.data, id: b.id }));
            rows.sort((a, b) => str(b.receivedOn).localeCompare(str(a.receivedOn)) || str(b.loggedAt).localeCompare(str(a.loggedAt)));
            const org = ctx.org.data;
            return { rows, totals: totalsOf(rows), currency: str(doc.data.currency), orgCurrency: str(org.currencyCode) };
        }),
    ],
    // Logs any posted receipt not yet logged (receipts posted before benefits were logged, or a logging failure).
    'POST /api/org/procurement/agreements/benefits/rebuild': [
        orgRoute('org.procurement.agreements.benefits_rebuild', 'PRC.agreements.manage', async (ctx) => {
            const doc = await agreementOf(ctx, str(ctx.body.id));
            let logged = 0, updated = 0;
            for (const po of await placedOrders(ctx.orgId, str(doc.data.vendorId))) {
                const r = await logAgreementBenefits(ctx.orgId, po.id, ctx.uid);
                logged += r.logged;
                updated += r.updated;
            }
            await record(ctx, 'org.procurement.agreements.benefits_rebuilt', doc.id, `Actual benefits rebuilt: ${logged} logged, ${updated} updated`);
            return { logged, updated };
        }),
    ],
};
