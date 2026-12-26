import { HttpError, getDoc, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { bypass } from './testModeCore';
import { record } from './org';
import { KIND_LABEL, LINE_KINDS, adopted, can, requireProcurement } from './procurementSetup';
import { loadOrder, openableOrder, postedOf, recNoOf, decide, toOrgCurrency } from './accountsPayable';
import { LIVE_INVOICE, receiptLive } from './apCore';
import { postedShare, releaseQuarantine, reverseGoods, type PostedLine } from './finOps';
import { unitsOf, withLock } from './finCore';
import { cleanText, mutate, nameOfUser, oneLine, outstanding, ownerOf, round } from './purchaseOrders';
import { cleanFile, storeFiles } from './poFinance';
import { metaList } from './vendors';
import { PROCUREMENT_UNITS } from './procurementUnits';
import { unitSetup } from './unitRules';
import { findUnit, registryFactor, type LandedBasis } from '../src/shared/procurementStandard';
import { day, fmt, kindPath, loadKind, nextNo, o, objs, r2, reasonText, saveNew, startApproval, step } from './purchaseDocs';

// ---------------------------------------------------------------------------
// Goods at the door: inspection and quarantine, another unit than ordered, and returns to the supplier.
//
//   organizations/{org}/procurement_setup/receiving      what is inspected (category, supplier risk), freight allocation
//
// Goods that need inspection enter the warehouse in quarantine: on hand, never available to issue, and not payable.
// Somebody who did not receive or buy them accepts or refuses them. Refused goods leave only through an approved return.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const setupPath = (orgId: string) => `organizations/${orgId}/procurement_setup/receiving`;

export interface Receiving { categories: string[]; risks: string[]; highRisk: boolean; landedBasis: LandedBasis; version: number }
export async function receivingSetup(orgId: string): Promise<Receiving> {
    const d = (await getDoc(setupPath(orgId)))?.data ?? {};
    const list = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
    return { categories: list(d.categories), risks: list(d.risks), highRisk: d.highRisk !== false, landedBasis: str(d.landedBasis) === 'quantity' ? 'quantity' : 'value', version: Number(d.version) || 0 };
}
/** Which received lines must be inspected, and why. Goods only. */
export function linesToInspect(s: Receiving, vendor: Obj, lines: Obj[]): Map<number, string> {
    const out = new Map<number, string>();
    const risk = str(vendor.riskCode), label = str(vendor.riskLabel);
    const byRisk = (risk && s.risks.includes(risk)) || (s.highRisk && /high|critical|severe/i.test(`${risk} ${label}`));
    for (const l of lines) {
        if (str(l.type) === 'service') continue;
        if (s.categories.includes(str(l.categoryCode))) out.set(Number(l.no), `Category ${str(l.categoryName) || str(l.categoryCode)}`);
        else if (byRisk) out.set(Number(l.no), `Supplier risk ${label || risk}`);
    }
    return out;
}
/** Opens the inspection of a delivery. Called inside the order lock, right after the goods were posted in quarantine. */
export async function openInspection(ctx: OrgContext, a: { po: Obj; poId: string; recNo: string; deliveryId: string; ref: string; reasons: Map<number, string>; posted: Array<Obj | PostedLine> }): Promise<Obj> {
    const id = await nextNo(ctx.orgId, 'inspection'), at = nowIso();
    const lines = (a.posted as Obj[]).filter((p) => a.reasons.has(Number(p.no))).map((p) => {
        const l = objs(a.po.lines).find((x) => Number(x.no) === Number(p.no)) ?? {};
        return { no: Number(p.no), item: str(l.itemName) || str(l.requirement), unit: str(l.unit), qty: Number(p.qty) || 0, reason: a.reasons.get(Number(p.no)) ?? '', warehouse: p.warehouse === true, warehouseId: p.warehouse === true ? str(p.costCenterId) : '', materialId: str(p.materialId), materialNumber: str(l.itemCode), accepted: null, rejected: null, note: '' };
    });
    await writeDoc(kindPath(ctx.orgId, 'inspection', id), {
        id, status: 'waiting', title: `${a.recNo} on ${str(a.po.number) || a.poId}`, poId: a.poId, recNo: a.recNo, deliveryId: a.deliveryId, vendorId: str(a.po.vendorId), vendorName: str(a.po.vendorName), lines,
        legalEntityId: str((a.posted as Obj[])[0]?.leId), conflictUids: [ctx.uid, ownerOf(a.po), str(a.po.createdBy)].filter(Boolean),
        facts: [{ label: 'Delivery note', value: a.ref }, { label: 'Received by', value: nameOfUser(ctx.me) }, { label: 'Why', value: [...new Set(lines.map((l) => l.reason))].join(', ') }],
        createdBy: ctx.uid, createdByName: nameOfUser(ctx.me), createdAt: at, updatedAt: at, history: [{ at, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'held for inspection', note: '' }],
    }, { exists: false });
    await record(ctx, 'org.procurement.inspection.open', id, `${a.recNo}: line ${lines.map((l) => l.no).join(', ')} in quarantine`);
    return { id, status: 'waiting' };
}

// ----- Units -----

const itemKey = (l: Obj) => (str(l.itemCode) || str(l.itemName) || str(l.requirement)).toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 160);
const unitName = (u: string) => findUnit(PROCUREMENT_UNITS, u)?.symbol || u;
/** The conversion of one delivered unit into ordered units: from the unit registry, or approved for this item. */
export async function conversionFor(orgId: string, l: Obj, delivered: string): Promise<{ factor: number; source: string } | null> {
    const known = registryFactor(PROCUREMENT_UNITS, delivered, str(l.unit));
    if (known) return { factor: known, source: 'Unit registry' };
    const key = itemKey(l);
    const hit = (await listDocs(kindPath(orgId, 'unit'))).filter((d) => str(d.data.status) === 'approved' && str(d.data.itemKey) === key && unitName(str(d.data.fromUnit)) === unitName(delivered) && unitName(str(d.data.toUnit)) === unitName(str(l.unit))).sort((a, b) => b.id.localeCompare(a.id))[0];
    return hit ? { factor: Number(hit.data.factor), source: hit.id } : null;
}

// ----- Reversal shared by returns -----

/** Takes returned quantities off the delivery and the order, so the supplier can replace them. */
async function takeOff(ctx: OrgContext, poId: string, deliveryId: string, lines: Array<{ no: number; qty: number }>, id: string, note: string) {
    await mutate(ctx, 'po', poId, 'return', async (d) => {
        const deliveries = objs(d.deliveries).map((x) => {
            if (str(x.id) !== deliveryId) return x;
            const nx = { ...x, lines: objs(x.lines).map((y) => { const r = lines.find((q) => q.no === Number(y.no)); return r ? { ...y, reversedQty: round((Number(y.reversedQty) || 0) + r.qty, 4) } : y; }), adjustments: [...(Array.isArray(x.adjustments) ? x.adjustments : []), id] };
            return { ...nx, status: receiptLive(nx) ? 'part_reversed' : 'reversed' };
        });
        const poLines = objs(d.lines).map((l) => { const r = lines.find((q) => q.no === Number(l.no)); return r ? { ...l, receivedQty: Math.max(0, round((Number(l.receivedQty) || 0) - r.qty, 4)) } : l; });
        const full = poLines.every((l) => outstanding(l) <= 0), any = poLines.some((l) => (Number(l.receivedQty) || 0) > 0);
        const status = full ? 'full' : any ? 'partial' : str(d.sentAt) ? 'sent' : 'open';
        return { patch: { deliveries, lines: poLines, status, ...(full ? {} : { deliveredAt: '' }) }, event: 'goods returned to the supplier', note: `${id}: ${note}`.slice(0, 380), label: `${id} returned` };
    });
}
const rejectedLeft = (dv: Obj, no: number) => {
    const q = o(dv.inspection);
    const refused = Number(objs(q.rejected).find((r) => Number(r.no) === no)?.qty) || 0;
    return Math.max(0, round(refused - (Number(objs(dv.lines).find((l) => Number(l.no) === no)?.reversedQty) || 0), 4));
};
async function invoiceOf(orgId: string, dv: Obj): Promise<Doc | null> {
    const id = str(dv.invoiceId);
    const inv = id ? await getDoc(`organizations/${orgId}/ap_invoices/${id}`) : null;
    return inv && LIVE_INVOICE.includes(str(inv.data.status)) ? inv : null;
}

export const goodsControlRoutes = {
    // ----- Setup -----
    'POST /api/org/procurement/receiving/get': [
        orgRoute('org.procurement.receiving.get', 'PRC.setup.view', async (ctx) => {
            requireProcurement(ctx);
            const [cur, risks, kinds] = await Promise.all([receivingSetup(ctx.orgId), metaList('vendorRiskRatings').catch(() => []), Promise.all(LINE_KINDS.filter((k) => k !== 'service').map(async (k) => ({ kind: KIND_LABEL[k], categories: (await adopted(ctx.orgId, k)).categories.map((c) => ({ code: c.code, name: c.name })) })))]);
            return { ...cur, riskOptions: risks.map((r) => ({ code: r.code, label: r.label })), kinds, canSave: can(ctx, 'PRC.setup.manage') };
        }),
    ],
    'POST /api/org/procurement/receiving/save': [
        orgRoute('org.procurement.receiving.save', 'PRC.setup.manage', async (ctx) => {
            requireProcurement(ctx);
            const reason = reasonText(ctx.body.reason, 10, 'Give the reason for the change');
            const cur = await receivingSetup(ctx.orgId);
            if (Number(ctx.body.version) !== cur.version) throw new HttpError(409, 'The setup changed meanwhile. Open it again.');
            const list = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map((x) => str(x).slice(0, 80)).filter(Boolean))].slice(0, 500);
            const next = { categories: list(ctx.body.categories), risks: list(ctx.body.risks), highRisk: ctx.body.highRisk !== false, landedBasis: str(ctx.body.landedBasis) === 'quantity' ? 'quantity' : 'value', version: cur.version + 1 };
            await writeDoc(setupPath(ctx.orgId), { ...next, updatedAt: nowIso(), updatedBy: ctx.uid });
            await writeDoc(`${setupPath(ctx.orgId)}/versions/${next.version}`, { ...next, reason, at: nowIso(), by: ctx.uid }, { exists: false });
            await record(ctx, 'org.procurement.receiving.save', 'Receiving setup', `Version ${next.version}: ${next.categories.length} category(ies), ${next.risks.length} risk level(s), high risk ${next.highRisk ? 'inspected' : 'not inspected'}, freight by ${next.landedBasis}. ${reason}`.slice(0, 400));
            return { ok: true, version: next.version };
        }),
    ],

    // ----- Inspection -----
    'POST /api/org/procurement/inspections/decide': [
        orgRoute('org.procurement.inspections.decide', 'PRC.inspect', async (ctx) => {
            requireProcurement(ctx);
            const id = str(ctx.body.id);
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you inspected the goods yourself.');
            const files = objs(ctx.body.files).slice(0, 5).map((f) => cleanFile({ ...f, kind: 'inspection' }, ['inspection']));
            return withLock(ctx.orgId, `inspection_${id}`, async () => {
                const doc = await loadKind(ctx, 'inspection', id);
                const d = doc.data;
                if (str(d.status) !== 'waiting') throw new HttpError(409, 'This inspection is already done.');
                if ((Array.isArray(d.conflictUids) ? d.conflictUids.map(str) : []).includes(ctx.uid) && !bypass(ctx, 'prc.inspect.independence')) throw new HttpError(403, 'You received or bought these goods, so someone else must inspect them.');
                const given = objs(ctx.body.lines);
                const lines = objs(d.lines).map((l) => {
                    const g = given.find((x) => Number(x.no) === Number(l.no));
                    const accepted = Number(g?.accepted), rejected = Number(g?.rejected);
                    if (!g || !(accepted >= 0) || !(rejected >= 0) || Math.abs(accepted + rejected - Number(l.qty)) > 1e-6) throw new HttpError(400, `Line ${Number(l.no)}: accepted and refused must add up to ${Number(l.qty)} ${str(l.unit)}.`);
                    const note = cleanText(g.note).slice(0, 300);
                    if (rejected > 0 && note.length < 10) throw new HttpError(400, `Line ${Number(l.no)}: say what is wrong with the refused goods (at least 10 characters).`);
                    return { ...l, accepted, rejected, note } as Obj;
                });
                const refused = lines.filter((l) => Number(l.rejected) > 0);
                if (refused.length && !files.length) throw new HttpError(400, 'Attach a photo or report of the refused goods.');
                const stored = files.length ? await storeFiles(ctx, str(d.poId), files, id) : [];
                await releaseQuarantine(ctx, { inspectionId: id, lines: lines.filter((l) => l.warehouse === true).map((l) => ({ no: Number(l.no), warehouseId: str(l.warehouseId), materialId: str(l.materialId), materialNumber: str(l.materialNumber), qty: Number(l.accepted) })) });
                await mutate(ctx, 'po', str(d.poId), 'inspect', async (po) => ({ patch: { deliveries: objs(po.deliveries).map((x) => (str(x.id) === str(d.deliveryId) ? { ...x, inspection: { id, status: 'done', by: ctx.uid, byName: nameOfUser(ctx.me), at: nowIso(), rejected: refused.map((l) => ({ no: Number(l.no), qty: Number(l.rejected) })) } } : x)) }, event: refused.length ? 'inspection: goods refused' : 'inspection passed', note: `${id} on ${str(d.recNo)}${refused.length ? `: line ${refused.map((l) => `${l.no} (${l.rejected} refused)`).join(', ')}` : ''}`, label: `${id} done` }));
                await writeDoc(kindPath(ctx.orgId, 'inspection', id), { ...d, status: 'done', lines, files: stored, inspectedBy: ctx.uid, inspectedByName: nameOfUser(ctx.me), inspectedAt: nowIso(), ...step(ctx, d, refused.length ? 'refused goods' : 'accepted', refused.map((l) => `Line ${l.no}: ${l.rejected} refused. ${l.note}`).join(' ')) });
                await record(ctx, 'org.procurement.inspection.decide', id, `${str(d.recNo)}: ${lines.map((l) => `line ${l.no} ${l.accepted} accepted, ${l.rejected} refused`).join('; ')}`.slice(0, 400));
                return { ok: true, id, status: 'done', refused: refused.length };
            });
        }),
    ],

    // ----- Units -----
    'POST /api/org/procurement/units/request': [
        orgRoute('org.procurement.units.request', 'PRC.case.view', async (ctx) => {
            requireProcurement(ctx);
            if (!can(ctx, 'PRC.po.receive') && !can(ctx, 'INV.receive')) throw new HttpError(403, 'Only people who receive goods ask for a unit conversion.');
            const po = await openableOrder(ctx, str(ctx.body.poId));
            const l = objs(po.data.lines).find((x) => Number(x.no) === Number(ctx.body.no));
            if (!l || str(l.type) === 'service') throw new HttpError(400, 'Choose a goods line of the order.');
            const from = oneLine(ctx.body.fromUnit, 40), factor = Number(ctx.body.factor);
            if (!from || from === str(l.unit)) throw new HttpError(400, 'Choose the unit the goods were delivered in.');
            if (!(factor > 0) || factor > 1e9) throw new HttpError(400, `Enter how many ${str(l.unit)} one ${from} holds.`);
            if (await conversionFor(ctx.orgId, l, from)) throw new HttpError(409, 'MEMS already knows this conversion. Record the receipt in the delivered unit.');
            const key = itemKey(l);
            if ((await listDocs(kindPath(ctx.orgId, 'unit'))).some((d) => str(d.data.status) === 'waiting' && str(d.data.itemKey) === key && str(d.data.fromUnit) === from)) throw new HttpError(409, 'This conversion is already waiting for a second person.');
            const reason = reasonText(ctx.body.reason, 10, 'Say how you know (pack label, delivery note)');
            const id = await saveNew(ctx, 'unit', {
                status: 'waiting', itemKey: key, fromUnit: from, toUnit: str(l.unit), factor, title: `${str(l.itemName) || str(l.requirement)}: 1 ${from} = ${factor} ${str(l.unit)}`, poId: po.id, vendorName: str(po.data.vendorName), reason,
                facts: [{ label: 'Item', value: str(l.itemName) || str(l.requirement) }, { label: 'Conversion', value: `1 ${from} = ${factor} ${str(l.unit)}` }, { label: 'Order', value: `${po.id} line ${Number(l.no)}` }],
            }, `1 ${from} = ${factor} ${str(l.unit)} for ${str(l.itemName)}. ${reason}`);
            return { ok: true, id };
        }),
    ],
    'POST /api/org/procurement/units/decide': [
        orgRoute('org.procurement.units.decide', 'PRC.unit.approve', async (ctx) => {
            requireProcurement(ctx);
            const id = str(ctx.body.id), approve = str(ctx.body.action) === 'approve';
            if (!approve && str(ctx.body.action) !== 'reject') throw new HttpError(400, 'Approve or reject.');
            const note = approve ? cleanText(ctx.body.reason).slice(0, 300) : reasonText(ctx.body.reason, 10, 'Give the reason for rejecting');
            return withLock(ctx.orgId, `unit_${id}`, async () => {
                const doc = await loadKind(ctx, 'unit', id);
                if (str(doc.data.status) !== 'waiting') throw new HttpError(409, 'This conversion is already decided.');
                if (str(doc.data.createdBy) === ctx.uid && !bypass(ctx, 'prc.unit.independence')) throw new HttpError(403, 'You asked for this conversion, so someone else must approve it.');
                await writeDoc(kindPath(ctx.orgId, 'unit', id), { ...doc.data, status: approve ? 'approved' : 'rejected', rejectReason: approve ? '' : note, decidedBy: ctx.uid, decidedAt: nowIso(), ...step(ctx, doc.data, approve ? 'approved' : 'rejected', note) });
                await record(ctx, `org.procurement.unit.${approve ? 'approve' : 'reject'}`, id, `${str(doc.data.title)}. ${note}`.slice(0, 400));
                return { ok: true, id, status: approve ? 'approved' : 'rejected' };
            });
        }),
    ],
    'POST /api/org/procurement/units/options': [
        orgRoute('org.procurement.units.options', 'PRC.case.view', async (ctx) => {
            requireProcurement(ctx);
            return { units: (await unitSetup(ctx.orgId)).units.filter((u) => u.rule.materials).map((u) => ({ value: u.symbol, label: `${u.label} (${u.symbol})`, group: u.category })) };
        }),
    ],

    // ----- Returns -----
    'POST /api/org/procurement/returns/options': [
        orgRoute('org.procurement.returns.options', 'PRC.return.request', async (ctx) => {
            requireProcurement(ctx);
            const po = await openableOrder(ctx, str(ctx.body.poId));
            const receipts: Obj[] = [];
            for (const dv of objs(po.data.deliveries)) {
                if (str(dv.kind) === 'service' || !receiptLive(dv)) continue;
                const inv = await invoiceOf(ctx.orgId, dv);
                receipts.push({
                    id: str(dv.id), recNo: recNoOf(dv), date: str(dv.date), ref: str(dv.ref), invoiceId: inv?.id ?? '', invoiceStatus: str(inv?.data.status),
                    lines: objs(dv.lines).map((l) => { const pl = objs(po.data.lines).find((x) => Number(x.no) === Number(l.no)) ?? {}; return { no: Number(l.no), item: str(pl.itemName) || str(pl.requirement), unit: str(pl.unit), left: round((Number(l.qty) || 0) - (Number(l.reversedQty) || 0), 4), refused: rejectedLeft(dv, Number(l.no)) }; }).filter((l) => l.left > 0),
                });
            }
            return { poId: po.id, vendorName: str(po.data.vendorName), receipts };
        }),
    ],
    'POST /api/org/procurement/returns/request': [
        orgRoute('org.procurement.returns.request', 'PRC.return.request', async (ctx) => {
            requireProcurement(ctx);
            const reason = reasonText(ctx.body.reason, 20, 'Say why the goods go back');
            const po = await openableOrder(ctx, str(ctx.body.poId));
            const d = po.data;
            const dv = objs(d.deliveries).find((x) => str(x.id) === str(ctx.body.deliveryId));
            if (!dv || str(dv.kind) === 'service' || !receiptLive(dv)) throw new HttpError(409, 'Choose a goods receipt that is still in force.');
            const inspection = o(dv.inspection);
            if (str(inspection.id) && str(inspection.status) !== 'done') throw new HttpError(409, `Inspect the goods first (${str(inspection.id)}).`);
            const inv = await invoiceOf(ctx.orgId, dv);
            if (inv && ['on_hold', 'pending_approval'].includes(str(inv.data.status))) throw new HttpError(409, `The receipt is on ${inv.id}, which is not posted yet. Withdraw that invoice first.`);
            if ((await listDocs(kindPath(ctx.orgId, 'return'))).some((x) => str(x.data.deliveryId) === str(dv.id) && str(x.data.status) === 'pending_approval')) throw new HttpError(409, 'A return of this receipt is already in approval.');
            const units = await unitsOf(ctx.orgId);
            const { posted } = await postedOf(ctx.orgId, d, dv, units);
            let value = 0;
            const lines = objs(ctx.body.lines).filter((l) => Number(l.qty) > 0).map((w) => {
                const no = Number(w.no), qty = round(Number(w.qty), 4);
                const g = objs(dv.lines).find((x) => Number(x.no) === no), pl = objs(d.lines).find((x) => Number(x.no) === no);
                const left = round((Number(g?.qty) || 0) - (Number(g?.reversedQty) || 0), 4);
                if (!g || !pl || qty > left + 1e-9) throw new HttpError(400, `Line ${no}: only ${left} can go back.`);
                const p = posted.find((x) => x.no === no);
                value += p ? postedShare(p, qty, Number(pl.netUnitPrice) || 0) : r2(qty * (Number(pl.netUnitPrice) || 0));
                return { no, item: str(pl.itemName) || str(pl.requirement), unit: str(pl.unit), qty };
            });
            if (!lines.length) throw new HttpError(400, 'Enter the quantity that goes back on at least one line.');
            const files = objs(ctx.body.files).slice(0, 5).map((f) => cleanFile({ ...f, kind: 'inspection' }, ['inspection']));
            const base = await toOrgCurrency(ctx, r2(value), str(d.currency)), leId = str(posted[0]?.leId);
            const approval = await startApproval(ctx, base, leId);
            const stored = files.length ? await storeFiles(ctx, po.id, files, 'RTV') : [];
            const id = await saveNew(ctx, 'return', {
                status: 'pending_approval', approval, title: `${recNoOf(dv)} on ${po.id}`, poId: po.id, deliveryId: str(dv.id), recNo: recNoOf(dv), vendorId: str(d.vendorId), vendorName: str(d.vendorName), currency: str(d.currency), amount: r2(value), amountBase: base, legalEntityId: leId, lines, reason, files: stored, invoiceId: inv?.id ?? '',
                conflictUids: Array.from(new Set([ownerOf(d), str(dv.by)].filter(Boolean))), facts: [{ label: 'Receipt', value: `${recNoOf(dv)}, delivery note ${str(dv.ref)}` }, { label: 'Invoice', value: inv ? `${inv.id}: a credit note follows` : 'Not invoiced' }, ...(str(inspection.id) ? [{ label: 'Inspection', value: str(inspection.id) }] : [])],
            }, `${recNoOf(dv)}: ${lines.map((l) => `line ${l.no} × ${l.qty}`).join(', ')}, ${str(d.currency)} ${fmt(r2(value))}. ${reason}`);
            return { ok: true, id };
        }),
    ],
    'POST /api/org/procurement/returns/decide': [
        orgRoute('org.procurement.returns.decide', 'PRC.return.approve', async (ctx) => {
            requireProcurement(ctx);
            const id = str(ctx.body.id);
            await loadKind(ctx, 'return', id);
            const out = await decide(ctx, kindPath(ctx.orgId, 'return', id), 'PRC.return.approve', async (a) => {
                const po = await loadOrder(ctx.orgId, str(a.poId));
                const dv = objs(po.data.deliveries).find((x) => str(x.id) === str(a.deliveryId));
                if (!dv || !receiptLive(dv)) throw new HttpError(409, 'The receipt is no longer in force.');
                const inv = await invoiceOf(ctx.orgId, dv);
                if (inv && ['on_hold', 'pending_approval'].includes(str(inv.data.status))) throw new HttpError(409, `The receipt is now on ${inv.id}, which is not posted yet. Withdraw that invoice first.`);
                const units = await unitsOf(ctx.orgId);
                const { posted, rates } = await postedOf(ctx.orgId, po.data, dv, units);
                const lines = objs(a.lines).map((l) => ({ no: Number(l.no), qty: Number(l.qty) || 0, fromQuarantine: Math.min(Number(l.qty) || 0, rejectedLeft(dv, Number(l.no))) }));
                for (const l of lines) {
                    const g = objs(dv.lines).find((x) => Number(x.no) === l.no);
                    if (l.qty > (Number(g?.qty) || 0) - (Number(g?.reversedQty) || 0) + 1e-9) throw new HttpError(409, `Line ${l.no}: less is left on the receipt than this return takes back.`);
                }
                const res = await reverseGoods(ctx, { po: po.data, poId: po.id, recNo: str(a.recNo), posted, rates, lines, key: id, supplierReturn: true });
                await takeOff(ctx, po.id, str(a.deliveryId), lines, id, `${str(a.recNo)}${res.journals.length ? `; journal ${res.journals.join(', ')}` : ''}`);
                return { status: 'returned', journals: res.journals, financeNote: res.note, returnedOn: day(), invoiceId: inv?.id ?? '' };
            }, async () => ({}), 'Supplier return');
            const doc = await getDoc(kindPath(ctx.orgId, 'return', id));
            if (doc && str(doc.data.status) === 'returned') {
                const { logBenefitsAfterPosting } = await import('./agreementBenefits');
                await logBenefitsAfterPosting(ctx, str(doc.data.poId));
            }
            return out;
        }),
    ],
};
