import { HttpError, isObj, fieldEq, getDoc, listDocs, nowIso, runQuery, str, writeDoc, updateFields, type Doc, type Fields } from './core';
import { loadMaster, materialOfLine, type LineMaterial } from './materialMatch';
import { lineRules } from './unitRules';
import { orgRoute, type OrgContext } from './guards';
import { bypass } from './testModeCore';
import { record, orgUsers } from './org';
import {
    P,
    activePositions, workOrderAccount, linkedWorkOrderGl,
    cents,
    createRequest,
    entityOf,
    financeState,
    fxRate,
    hashKey,
    issueValue,
    leOf,
    mappingOf,
    materialIn,
    nameOf,
    needEntity,
    nextCounter,
    o,
    objs,
    oneLine,
    permAt,
    physicalOf,
    post,
    reasonOf,
    registerHandler,
    roleAccount,
    round2,
    round4,
    scopeOf,
    stockValOf,
    strs,
    today,
    unitsOf,
    ccFinOf,
    chartOf,
    type Obj,
    type PostLine,
    type StockMove,
    type Unit,
    type Write,
} from './finCore';
import { fin } from './finRoutes';
import {commit, withLock} from './finCore';
import {reservationForIssue,verifyMaintenanceStockLedger} from './maintenanceInventory';
import { resolveAccountRule } from './finAccountRules';
import {OPENING_STOCK_BATCH_LIMIT,openingStockValue,openingStockBatchWrites} from '../src/shared/openingStockValuation';
import { normalizeSplit, splitAmount, splitProblems } from '../src/shared/costSplit';
import { workOrderSplit, checkedExpense } from './maintenancePostingPlan';
import { standardCostContext } from './materialStandardCost';
import {migrationQuantities,migrationKey,openingEligibility,openingBatch} from './openingBalanceManagement';
import { mroFinancialContext, originalMroIssueAccounts } from './mroGlDetermination';
import {externalCostNature} from './maintenanceExternalProcurement';
import { landedByLine, landedForReceipt, type LandedBasis } from '../src/shared/procurementStandard';

// ---------------------------------------------------------------------------
// Operational events that post to the journal of a legal entity:
//   goods receipt (purchase order delivery)   GR_STOCK / GR_DIRECT / GR_ASSET   Dr inventory, line account or asset clearing / Cr GR/IR
//   service accepted by the cost center owner  SVC_ACCEPT                       Dr line account / Cr GR/IR
//   goods issue to a cost center or work order GI_CC / GI_WO                    Dr consumption / Cr inventory (moving average)
//   stock take difference                      ST_ADJ                           inventory against stock differences
//   opening stock valuation (approved)         STK_OPEN                         Dr inventory / Cr opening balance
//
// Before a legal entity goes live in finance, the events still happen (stock quantities move) but nothing is posted:
// stock that exists at go-live is valued once through the approved opening valuation. After go-live every event MUST
// post; if it cannot (closed period, missing mapping, blocked account or cost center) the event itself is refused.
// ---------------------------------------------------------------------------

const ccOfLine = (l: Obj) => str(l.costCenterId) || str(l.costCenterCode);
const mjPath = (orgId: string, id: string) => `organizations/${orgId}/material_journal/${id}`;
const safeId = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 140);

async function isWarehouse(orgId: string, ccId: string): Promise<boolean> {
    return !!ccId && !!(await getDoc(`organizations/${orgId}/warehouses/${ccId}`));
}
function mjEntry(materialId: string, warehouseId: string, materialNumber: string, type: string, qty: number, reference: string, by: string, extra: Obj): Obj {
    const at = nowIso();
    return { materialId, warehouseId, materialNumber, type, status: 'posted', reconciled: true, balancesDelta: { physicalStock: qty }, reference, createdAt: at, postedAt: at, postedBy: by, version: 1, ...extra };
}

interface LeInfo {
    le: Unit;
    state: 'not_live' | 'live' | 'blocked';
    currency: string;
}
async function leInfo(orgId: string, units: Map<string, Unit>, ccId: string, cache: Map<string, LeInfo>): Promise<LeInfo> {
    const le = leOf(units, ccId);
    if (!le) throw new HttpError(409, `Cost center ${units.get(ccId)?.code ?? ccId} is not under a legal entity.`);
    const hit = cache.get(le.id);
    if (hit) return hit;
    const e = await entityOf(orgId, le.id);
    const state = await financeState(orgId, le.id);
    const info: LeInfo = { le, state, currency: e.functionalCurrency || str(le.attributes.currencyCode) };
    if (state === 'blocked') throw new HttpError(409, `Finance for ${le.code} ${le.name} is ${e.status === 'closed' ? 'closed' : 'blocked for posting'}, so this cannot be recorded now.`);
    cache.set(le.id, info);
    return info;
}

// ===== Goods receipt =====

export interface ReceiptLine {
    no: number;
    qty: number;
    materialId?: string;
    /** Posting aligned at receipt (not for warehouse stock): checked by the caller (same legal entity, approved GL). */
    costCenterId?: string;
    glCode?: string;
    /** Goods that must pass inspection: they enter the warehouse in quarantine and cannot be issued. */
    hold?: boolean;
}
/** What receiving each line of an order will do: warehouse or not, the material it lands as, and the finance state. */
/** The registered material of each order line, from its number or from the specification of the requirement it came from. */
export async function lineMaterials(orgId: string, lines: Obj[]): Promise<(line: Obj, warehouseId: string) => LineMaterial> {
    const stock = lines.filter((l) => str(l.type) === 'material');
    if (!stock.length) return () => ({ material: null, why: '', fix: '', waiting: '', candidate: null, spec: null });
    const ids = Array.from(new Set(stock.map((l) => str(l.requirementId)).filter((x) => /^REQ\d{9}$/.test(x)))), [master, reqs] = await Promise.all([loadMaster(orgId), Promise.all(ids.map((x) => getDoc(`organizations/${orgId}/procurement_requirements/${x}`)))]);
    const from = (l: Obj) => objs(reqs.find((r) => r?.id === str(l.requirementId))?.data.lines).find((x) => Number(x.no) === (Number(l.requirementLineNo) || Number(l.no))) ?? null;
    return (l, warehouseId) => materialOfLine(master, l, from(l), warehouseId);
}
export async function receiptPlan(orgId: string, po: Obj): Promise<Obj[]> {
    const units = await unitsOf(orgId);
    const cache = new Map<string, LeInfo>();
    const maps = new Map<string, Awaited<ReturnType<typeof mappingOf>> | null>(), charts = new Map<string, Awaited<ReturnType<typeof chartOf>> | null>();
    const out: Obj[] = [], match = await lineMaterials(orgId, objs(po.lines));
    for (const l of objs(po.lines)) {
        const cc = ccOfLine(l);
        const wh = str(l.type) === 'material' && (await isWarehouse(orgId, cc));
        const found = wh ? match(l, cc) : null, linked: Doc | null = found?.material ?? null;
        let state = 'not_live';
        try {
            state = (await leInfo(orgId, units, cc, cache)).state;
        } catch {
            state = 'blocked';
        }
        const le = leOf(units, cc);
        // Where the receipt posts, for the receiver to verify: the debit account (inventory for stock, asset clearing for
        // assets, the line's GL otherwise), the GR/IR credit, and a direct maintenance line's work order split.
        const asset = str(l.type) === 'asset', event = wh ? 'GR_STOCK' : asset ? 'GR_ASSET' : 'GR_DIRECT';
        let debitGlCode = wh || asset ? '' : str(l.glCode), creditGlCode = '';
        let split: Array<{ ccId: string; pct: number; code: string; name: string }> | null = null;
        if (state === 'live' && le) {
            if (!maps.has(le.id)) maps.set(le.id, await mappingOf(orgId, le.id).catch(() => null));
            if (!charts.has(le.id)) charts.set(le.id, await chartOf(orgId, le.id).catch(() => null));
            const map = maps.get(le.id);
            if (map) {
                const cat = str(l.categoryCode) || str(linked?.data.categoryCode);
                try { if (wh && cat) debitGlCode = roleAccount(map, 'INVENTORY', cat, { event, costCenterId: cc }); else if (asset) debitGlCode = roleAccount(map, 'ASSET_CLEARING', '', { event, costCenterId: cc }); } catch { debitGlCode = ''; }
                try { creditGlCode = roleAccount(map, 'GRIR', '', { event }); } catch { creditGlCode = ''; }
            }
            const sp = !wh && !asset ? await lineWorkOrderSplit(orgId, l, le.id, units) : null;
            if (sp) split = sp.map((x) => ({ ...x, code: units.get(x.ccId)?.code ?? x.ccId, name: units.get(x.ccId)?.name ?? '' }));
        }
        const chart = le ? charts.get(le.id) : null;
        const glName = (code: string) => (code && chart ? str((chart.get(code) as unknown as Obj | undefined)?.name) : '');
        out.push({ postingEvent: event, debitGlCode, debitGlName: glName(debitGlCode) || (debitGlCode === str(l.glCode) ? str(l.glName) : ''), creditGlCode, creditGlName: glName(creditGlCode), split, no: Number(l.no), type: str(l.type), costCenterId: cc, costCenterCode: units.get(cc)?.code ?? cc, costCenterName: units.get(cc)?.name ?? '', glCode: str(l.glCode), glName: str(l.glName), legalEntityId: le?.id ?? '', unit: str(l.unit), uomCode: str(l.uomCode), warehouse: wh, materialId: linked?.id ?? '', materialNumber: str(linked?.data.materialNumber), materialName: str(linked?.data.name) || str(linked?.data.shortText), materialWhy: found?.why ?? '', materialFix: found?.fix ?? '', materialWaiting: found?.waiting ?? '', candidate: found?.candidate ? { id: found.candidate.id, number: str(found.candidate.data.materialNumber), name: str(found.candidate.data.name) } : null, finance: state });
    }
    // How each line may arrive: its unit, or the material when that is delivered in full only.
    const ruleOf = await lineRules(orgId, out, (l) => (str(l.materialId) ? { id: str(l.materialId), warehouseId: str(l.costCenterId) } : null));
    return out.map((x) => { const r = ruleOf(x); return { ...x, rule: { partial: r.partial, whole: r.whole, receive: r.receive, why: r.why } }; });
}

/**
 * Posts a delivery of materials or assets. Call it inside the order lock, after the quantities were checked.
 * Idempotent: the same delivery id never posts twice.
 */
export async function receiveGoods(ctx: OrgContext, a: { po: Obj; poId: string; deliveryId: string; date: string; ref: string; lines: ReceiptLine[]; landedBasis?: LandedBasis }): Promise<{ journals: string[]; note: string; rates: Record<string, number>; posted: Array<{ no: number; leId: string; costCenterId: string; glCode: string; type: string; warehouse: boolean; materialId: string; qty: number; value: number; docValue: number; landed: number }> }> {
    const units = await unitsOf(ctx.orgId);
    const cache = new Map<string, LeInfo>();
    const rates: Record<string, number> = {};
    const postedLines: Array<{ no: number; leId: string; costCenterId: string; glCode: string; type: string; warehouse: boolean; materialId: string; qty: number; value: number; docValue: number; landed: number }> = [];
    // Freight, duty, clearing and the like belong to the cost of the goods: each receipt takes its share.
    const goodsLines = objs(a.po.lines).filter((x) => str(x.type) !== 'service');
    const liveRq = new Set(goodsLines.map((x) => str(x.requisitionId)));
    const landedOf = landedByLine(goodsLines.map((x) => ({ no: Number(x.no), quantity: Number(x.quantity) || 0, total: Number(x.total) || (Number(x.quantity) || 0) * (Number(x.netUnitPrice) || 0) })), objs(a.po.charges).filter((c) => liveRq.has(str(c.requisitionId))), a.landedBasis ?? 'value');
    type Item = { l: Obj; landed: number; hold: boolean; qty: number; cc: string; wh: boolean; material: Doc | null; le: LeInfo; docValue: number; realigned: boolean; orderedGl:boolean; split: Array<{ ccId: string; pct: number }> | null };
    const items: Item[] = [], match = await lineMaterials(ctx.orgId, objs(a.po.lines).filter((x) => a.lines.some((g) => g.no === Number(x.no))));
    for (const g of a.lines) {
        const l = objs(a.po.lines).find((x) => Number(x.no) === g.no);
        if (!l) throw new HttpError(400, `Line ${g.no} does not exist on this order.`);
        const planned = ccOfLine(l);
        const whPlanned = str(l.type) === 'material' && (await isWarehouse(ctx.orgId, planned));
        const cc = !whPlanned && g.costCenterId ? g.costCenterId : planned;
        const le = await leInfo(ctx.orgId, units, cc, cache);
        const wh = whPlanned;
        let material: Doc | null = null;
        if (wh) {
            // Goods are received as the material that was ordered. What the receiver sends cannot change it.
            const found = match(l, cc);
            material = found.material;
            if (!material) throw new HttpError(409, `Line ${g.no}: ${found.why}`);
            if (g.materialId && g.materialId !== material.id) throw new HttpError(409, `Line ${g.no} was ordered as ${str(material.data.materialNumber)} and can only be received as that material.`);
        }
        // Direct (non-stock) goods bought for a corrective work order follow its verified cost center split, unless the
        // posting was realigned at receipt. The GL account never splits; GR/IR stays on the line's cost center.
        const realigned = !wh && (!!g.costCenterId || !!g.glCode);
        const split = !wh && str(l.type) !== 'asset' && !realigned && le.state !== 'not_live' ? await lineWorkOrderSplit(ctx.orgId, l, le.le.id, units) : null;
        const landed = str(l.type) === 'service' ? 0 : landedForReceipt(landedOf.get(Number(l.no)) ?? 0, Number(l.quantity) || 0, Number(l.receivedQty) || 0, g.qty);
        items.push({ landed, hold: wh && g.hold === true, l: !wh && g.glCode ? { ...l, glCode: g.glCode } : l, qty: g.qty, cc, wh, material, le, docValue: round2(g.qty * (Number(l.netUnitPrice) || 0) + landed), realigned, orderedGl:!wh&&!realigned&&await linkedWorkOrderGl(ctx.orgId,l),split });
    }
    // Stock quantities move in every case. They are written with the posting when finance is live.
    const mj = (it: Item, i: number) => ({ id: safeId(`GR_${a.deliveryId}_${Number(it.l.no)}_${i}`), data: mjEntry(it.material!.id, it.cc, str(it.material!.data.materialNumber), 'GOODS_RECEIPT', it.qty, a.poId, ctx.uid, { deliveryId: a.deliveryId, deliveryNote: a.ref, source: 'purchase_order', ...(it.hold ? { balancesDelta: { physicalStock: it.qty, quarantinedStock: it.qty } } : {}) }) });
    const journals: string[] = [];
    const notLive: string[] = [];
    const byLe = new Map<string, Item[]>();
    for (const it of items) byLe.set(it.le.le.id, [...(byLe.get(it.le.le.id) ?? []), it]);
    for (const [leId, list] of byLe) {
        const info = list[0].le;
        if (info.state === 'not_live') {
            if (ctx.testRecord !== true) for (const [i, it] of list.entries()) if (it.material) await writeDoc(mjPath(ctx.orgId, mj(it, i).id), { ...mj(it, i).data, journalId: '', financeNote: 'Finance not live: not posted' } as unknown as Fields, { exists: false });
            notLive.push(info.le.code);
            for (const it of list) postedLines.push({ no: Number(it.l.no), leId, costCenterId: it.cc, glCode: str(it.l.glCode), type: str(it.l.type), warehouse: it.wh, materialId: it.material?.id ?? '', qty: it.qty, value: 0, docValue: it.docValue, landed: it.landed });
            continue;
        }
        const rate = await fxRate(str(a.po.currency), info.currency);
        rates[leId] = rate;
        for (const it of list) postedLines.push({ no: Number(it.l.no), leId, costCenterId: it.cc, glCode: it.wh ? '' : str(it.l.glCode), type: str(it.l.type), warehouse: it.wh, materialId: it.material?.id ?? '', qty: it.qty, value: round2(it.docValue * rate), docValue: it.docValue, landed: it.landed, ...(it.split ? { split: it.split } : {}) });
        const map = await mappingOf(ctx.orgId, leId);
        const grirFor=(event:'GR_STOCK'|'GR_DIRECT'|'GR_ASSET')=>roleAccount(map,'GRIR','',{event});
        const groups: Record<string, { lines: PostLine[]; stock: StockMove[]; extra: Write[] }> = {};
        const add = (t: string) => (groups[t] ??= { lines: [], stock: [], extra: [] });
        const stockAgg = new Map<string, StockMove>();
        for (const [i, it] of list.entries()) {
            const value = round2(it.docValue * rate);
            if (!(value > 0)) throw new HttpError(409, `Line ${Number(it.l.no)} has no value to post.`);
            const desc = `${a.poId} line ${Number(it.l.no)}: ${str(it.l.itemName) || str(it.l.requirement)}`.slice(0, 200);
            if (it.wh) {
                const g = add('GR_STOCK');
                const gl = roleAccount(map, 'INVENTORY', str(it.l.categoryCode) || str(it.material!.data.categoryCode),{event:'GR_STOCK',costCenterId:it.cc});
                g.lines.push({ side: 'D', glCode: gl, ccId: it.cc, amount: value, docAmount: it.docValue, description: desc, materialId: it.material!.id, qty: it.qty });
                g.lines.push({ side: 'C', glCode: grirFor('GR_STOCK'), ccId: it.cc, amount: value, docAmount: it.docValue, description: `GR/IR ${a.poId} delivery ${a.ref}`.slice(0, 200) });
                const k = `${it.cc}|${it.material!.id}`;
                const cur = stockAgg.get(k);
                if (cur) {
                    cur.qty = round4(cur.qty + it.qty);
                    cur.value = round2(cur.value + value);
                } else {
                    const v = await stockValOf(ctx.orgId, it.cc, it.material!.id);
                    stockAgg.set(k, { warehouseId: it.cc, materialId: it.material!.id, materialNumber: str(it.material!.data.materialNumber), qty: it.qty, value, expectedUpdateTime: v.updateTime, glCode: gl } as StockMove);
                }
                const m = mj(it, i);
                g.extra.push({ path: mjPath(ctx.orgId, m.id), exists: false, fields: m.data });
            } else if (str(it.l.type) === 'asset') {
                const g = add('GR_ASSET');
                g.lines.push({ side: 'D', glCode: roleAccount(map, 'ASSET_CLEARING','',{event:'GR_ASSET',costCenterId:it.cc}), ccId: it.cc, amount: value, docAmount: it.docValue, description: desc, qty: it.qty });
                g.lines.push({ side: 'C', glCode: grirFor('GR_ASSET'), ccId: it.cc, amount: value, docAmount: it.docValue, description: `GR/IR ${a.poId} delivery ${a.ref}`.slice(0, 200) });
            } else {
                const g = add('GR_DIRECT');
                if (it.split) {
                    const base = splitAmount(value, it.split), docs = splitAmount(it.docValue, it.split);
                    base.forEach((part, k) => { if (part.amount !== 0) g.lines.push({ side: 'D', glCode: str(it.l.glCode), [workOrderAccount]:it.orderedGl, ccId: part.ccId, amount: part.amount, docAmount: docs[k].amount, description: `${desc} · ${it.split![k].pct}%`.slice(0, 200) }); });
                } else g.lines.push({ side: 'D', glCode: str(it.l.glCode), [workOrderAccount]:it.orderedGl, ccId: it.cc, amount: value, docAmount: it.docValue, description: desc, qty: it.qty });
                g.lines.push({ side: 'C', glCode: grirFor('GR_DIRECT'), ccId: it.cc, amount: value, docAmount: it.docValue, description: `GR/IR ${a.poId} delivery ${a.ref}`.slice(0, 200) });
            }
        }
        if (groups.GR_STOCK) groups.GR_STOCK.stock = Array.from(stockAgg.values());
        for (const [type, g] of Object.entries(groups)) {
            const p = await post(ctx, {
                leId,
                type,
                docCurrency: str(a.po.currency),
                fxRate: rate,
                lines: g.lines,
                narrative: `Delivery ${a.ref} on ${a.poId} from ${str(a.po.vendorName)}`,
                source: { kind: 'purchase_order', id: a.poId, ref: a.deliveryId, route: `organization_home/procurement_orders/${a.poId}` },
                trace: { poId: a.poId, deliveryId: a.deliveryId, deliveryNote: a.ref, vendorName: str(a.po.vendorName), requisitionIds: Array.from(new Set(list.map((x) => str(x.l.requisitionId)).filter(Boolean))), requirementIds: Array.from(new Set(list.map((x) => str(x.l.requirementId)).filter(Boolean))), quotationIds: Array.from(new Set(list.map((x) => str(x.l.quotationId)).filter(Boolean))) },
                sourceKey: `GR_${a.deliveryId}_${leId}_${type}`,
                stock: g.stock,
                extra: g.extra,
            });
            journals.push(p.id);
        }
    }
    return { journals, rates, posted: postedLines, note: notLive.length ? `Finance is not live for ${notLive.join(', ')}: quantities were recorded, nothing was posted.` : '' };
}

/** Preserve maintenance provenance on external-service actuals. PO GL remains unchanged. */
async function maintenanceServiceProvenance(orgId:string,poLine:Obj,amount:number):Promise<Obj|null>{
    const reqId=str(poLine.requirementId),lineNo=Number(poLine.requirementLineNo);
    if(!/^[A-Za-z0-9_-]{1,90}$/.test(reqId)||!Number.isInteger(lineNo)||lineNo<1)return null;
    const requirement=await getDoc(`organizations/${orgId}/procurement_requirements/${reqId}`);
    if(!requirement)return null;
    const prior=objs(requirement.data.lines).find(l=>Number(l.no)===lineNo);
    const reference=o(prior?.maintenanceSource || requirement.data.maintenanceSource);
    const woId=str(reference.woCode),taskId=str(reference.taskId);
    if(!/^WO\d{8}(?:_[1-9]\d{0,8})?$/.test(woId)||!taskId)return null;
    const wo=await getDoc(`organizations/${orgId}/work_orders/${woId}`);
    const strategy=wo?mroFinancialContext(wo.data,taskId,{}):null;
    return {
        purchaseOrderLineNo:Number(poLine.no),requirementId:reqId,requirementLineNo:lineNo,
        workOrderId:woId,taskId,maintenanceTypeCode:strategy?.maintenanceTypeCode||'',
        maintenanceTypeSource:strategy?.source||'UNCLASSIFIED',
        costNatureCode:externalCostNature(str(reference.resourceKind)),expenseGlCode:str(poLine.glCode),
        amount,classificationAsOf:'SERVICE_ACCEPTANCE'
    };
}

// ===== Service acceptance =====

/**
 * Where accepting a service receipt posts, for the cost center owner to verify: each line's cost center and GL account
 * (Dr, Cr GR/IR), and the verified work order split a maintenance service follows (not under strict budget control).
 */
export async function servicePostingPreview(orgId: string, po: Obj, receipt: Obj): Promise<Obj[]> {
    const units = await unitsOf(orgId);
    const out: Obj[] = [];
    for (const x of objs(receipt.lines)) {
        const l = objs(po.lines).find((y) => Number(y.no) === Number(x.no));
        if (!l) continue;
        const cc = ccOfLine(l), le = leOf(units, cc);
        const sp = le && po.budgetControlled !== true ? await lineWorkOrderSplit(orgId, l, le.id, units) : null;
        out.push({ no: Number(l.no), item: str(l.itemName) || str(l.requirement), amount: Number(x.amount) || 0, costCenterId: cc, costCenterCode: units.get(cc)?.code ?? cc, costCenterName: units.get(cc)?.name ?? '', glCode: str(l.glCode), glName: str(l.glName), split: sp ? sp.map((y) => ({ ...y, code: units.get(y.ccId)?.code ?? y.ccId, name: units.get(y.ccId)?.name ?? '' })) : null });
    }
    return out;
}

export async function acceptService(ctx: OrgContext, a: { po: Obj; poId: string; receiptId: string; invoiceNo: string; lines: Array<{ no: number; qty: number; amount: number }>; strictBudget?: {postingDate:string;extraForJournal:(journalId:string,accepted:Array<{costCenterId:string;amountMinor:number}>,leId:string,fxRate:number,leCurrency:string)=>Promise<Write[]> } }): Promise<{ journals: string[]; note: string }> {
    const units = await unitsOf(ctx.orgId);
    const cache = new Map<string, LeInfo>();
    const byLe = new Map<string, Array<{ l: Obj; amount: number; info: LeInfo }>>();
    for (const x of a.lines) {
        const l = objs(a.po.lines).find((q) => Number(q.no) === x.no);
        if (!l) throw new HttpError(400, `Line ${x.no} does not exist.`);
        const info = await leInfo(ctx.orgId, units, ccOfLine(l), cache);
        byLe.set(info.le.id, [...(byLe.get(info.le.id) ?? []), { l, amount: x.amount, info }]);
    }
    const journals: string[] = [];
    const notLive: string[] = [];
    if(a.strictBudget&&byLe.size!==1)throw new HttpError(409,'Budget-controlled service receipts must belong to exactly one legal entity.');
    for (const [leId, list] of byLe) {
        const info = list[0].info;
        if (info.state === 'not_live') {
            if(a.strictBudget)throw new HttpError(409,'Budget-controlled service acceptance requires Finance to be live, or actual spending cannot be recognized.');
            notLive.push(info.le.code);
            continue;
        }
        const rate = await fxRate(str(a.po.currency), info.currency);
        const map = await mappingOf(ctx.orgId, leId);
        const grir = roleAccount(map, 'GRIR','',{event:'SVC_ACCEPT'});
        const lines: PostLine[] = [];
        const acceptedBudgetCosts:Array<{costCenterId:string;amountMinor:number}>=[];
        const maintenanceServiceLines:Obj[]=[];
        for (const x of list) {
            const value = round2(x.amount * rate);
            const cc = ccOfLine(x.l);
            acceptedBudgetCosts.push({costCenterId:cc,amountMinor:cents(value)});
            const maintenanceSource=await maintenanceServiceProvenance(ctx.orgId,x.l,value);
            const orderedGl=!!maintenanceSource&&await linkedWorkOrderGl(ctx.orgId,x.l);
            if(maintenanceSource)maintenanceServiceLines.push(maintenanceSource);
            // Maintenance services follow the work order's verified cost center split (GL unchanged). Budget-controlled
            // receipts stay on the committed cost center, whose budget the commitment was checked against.
            const woSplit = maintenanceSource && !a.strictBudget ? await workOrderSplit(ctx.orgId, str(maintenanceSource.workOrderId)) : null;
            const splitOk = !!woSplit && woSplit.length > 0 && value > 0 && woSplit.every((sh) => leOf(units, sh.ccId)?.id === leId);
            const desc = `${a.poId} line ${Number(x.l.no)}: ${str(x.l.itemName) || str(x.l.requirement)}`;
            if (splitOk) {
                const doc = splitAmount(x.amount, woSplit!), base = splitAmount(value, woSplit!);
                base.forEach((part, i) => { if (part.amount !== 0) lines.push({ side: 'D', glCode: str(x.l.glCode), [workOrderAccount]:orderedGl, ccId: part.ccId, amount: part.amount, docAmount: doc[i].amount, description: `${desc} · ${woSplit![i].pct}%`.slice(0, 200) }); });
            } else lines.push({ side: 'D', glCode: str(x.l.glCode), [workOrderAccount]:orderedGl, ccId: cc, amount: value, docAmount: x.amount, description: desc.slice(0, 200) });
            lines.push({ side: 'C', glCode: grir, ccId: cc, amount: value, docAmount: x.amount, description: `GR/IR ${a.poId} service ${a.receiptId}, invoice ${a.invoiceNo}`.slice(0, 200) });
        }
        const p = await post(ctx, {
            leId,
            type: 'SVC_ACCEPT',
            ...(a.strictBudget?{date:a.strictBudget.postingDate}:{}),
            docCurrency: str(a.po.currency),
            fxRate: rate,
            lines,
            narrative: `Service ${a.receiptId} on ${a.poId} from ${str(a.po.vendorName)}, invoice ${a.invoiceNo}`,
            source: { kind: 'purchase_order', id: a.poId, ref: a.receiptId, route: `organization_home/procurement_orders/${a.poId}` },
            trace: { poId: a.poId, receiptId: a.receiptId, invoiceNo: a.invoiceNo, vendorName: str(a.po.vendorName), requisitionIds: Array.from(new Set(list.map((x) => str(x.l.requisitionId)).filter(Boolean))), requirementIds: Array.from(new Set(list.map((x) => str(x.l.requirementId)).filter(Boolean))), quotationIds: Array.from(new Set(list.map((x) => str(x.l.quotationId)).filter(Boolean))), ...(maintenanceServiceLines.length?{maintenanceServiceLines}:{}) },
            sourceKey: `SVC_${a.receiptId}_${leId}`,
            ...(a.strictBudget?{extraForJournal:(journalId:string)=>a.strictBudget!.extraForJournal(journalId,acceptedBudgetCosts,leId,rate,info.currency)}:{}),
        });
        journals.push(p.id);
    }
    return { journals, note: notLive.length ? `Finance is not live for ${notLive.join(', ')}: the service was accepted, nothing was posted.` : '' };
}

// ===== Stock take =====

/** Values a posted stock count: losses at moving average, gains at the moving (or last known) average cost. */
export async function postStockTake(ctx: OrgContext, warehouseId: string, sessionId: string, deltas: Array<{ materialId: string; delta: number }>): Promise<string> {
    const moves = deltas.filter((d) => d.delta !== 0);
    if (!moves.length) return '';
    const units = await unitsOf(ctx.orgId);
    const info = await leInfo(ctx.orgId, units, warehouseId, new Map());
    if (info.state === 'not_live') return '';
    const map = await mappingOf(ctx.orgId, info.le.id);
    const diff = roleAccount(map, 'STOCK_DIFF','',{event:'ST_ADJ'});
    const lines: PostLine[] = [];
    const stock: StockMove[] = [];
    const agg = new Map<string, number>();
    for (const d of moves) agg.set(d.materialId, round4((agg.get(d.materialId) ?? 0) + d.delta));
    for (const [materialId, delta] of agg) {
        if (!delta) continue;
        const [v, m] = await Promise.all([stockValOf(ctx.orgId, warehouseId, materialId), getDoc(`organizations/${ctx.orgId}/materials/${materialId}`)]);
        const sdoc = await getDoc(P(ctx.orgId).stock(warehouseId, materialId));
        const gl = str(sdoc?.data.glCode) || roleAccount(map, 'INVENTORY', str(m?.data.categoryCode),{event:'ST_ADJ',costCenterId:warehouseId});
        let value: number;
        if (delta < 0) {
            if(-delta>v.qty+1e-9)throw new HttpError(409, `Material ${str(m?.data.materialNumber)||materialId}: ${v.qty} units valued in Finance; ${-delta} units needed for stock count loss. Resolve the warehouse stock valuation before posting.`);
            value = issueValue(v, -delta);
        }
        else {
            if (!(v.avg > 0)) throw new HttpError(409, `Material ${str(m?.data.materialNumber) || materialId} has no cost in finance, so a counted gain cannot be valued. Value its stock first (Finance > Cost Centers > warehouse > Stock).`);
            value = round2(v.avg * delta);
        }
        if (!(value > 0)) continue;
        const label = `${str(m?.data.materialNumber) || materialId}: count ${delta > 0 ? 'gain' : 'loss'} ${Math.abs(delta)}`;
        lines.push({ side: delta < 0 ? 'D' : 'C', glCode: diff, ccId: warehouseId, amount: value, description: label, materialId, qty: delta });
        lines.push({ side: delta < 0 ? 'C' : 'D', glCode: gl, ccId: warehouseId, amount: value, description: label, materialId, qty: delta });
        stock.push({ warehouseId, materialId, materialNumber: str(m?.data.materialNumber), qty: delta, value: delta < 0 ? -value : value, expectedUpdateTime: v.updateTime, glCode: gl } as StockMove);
    }
    if (!lines.length) return '';
    const key = hashKey(JSON.stringify(Array.from(agg.entries()).sort()));
    const p = await post(ctx, { leId: info.le.id, type: 'ST_ADJ', docCurrency: info.currency, fxRate: 1, lines, narrative: `Stock take ${sessionId} at ${units.get(warehouseId)?.code ?? warehouseId}`, source: { kind: 'stock_take', id: sessionId, ref: sessionId, route: '' }, trace: { sessionId, warehouseId }, sourceKey: `ST_${sessionId}_${key}`, stock });
    return p.id;
}

// ===== Opening stock valuation (approved) =====

async function unvalued(orgId: string, warehouseId: string, currency = ''): Promise<Array<{ materialId: string; materialNumber: string; name: string; categoryCode: string; physical: number; valuedQty: number; value: number; avg: number; gap: number; standardUnitCost: number | null; standardValue: number | null }>> {
    const [mj, stocks, mats] = await Promise.all([
        runQuery({ from: [{ collectionId: 'material_journal' }], where: fieldEq('warehouseId', warehouseId) }, `organizations/${orgId}`),
        runQuery({ from: [{ collectionId: 'fin_stock' }], where: fieldEq('warehouseId', warehouseId) }, `organizations/${orgId}`),
        listDocs(`organizations/${orgId}/materials`),
    ]);
    const phys = new Map<string, number>();
    for (const d of mj) if (str(d.data.status) === 'posted') phys.set(str(d.data.materialId), (phys.get(str(d.data.materialId)) ?? 0) + (Number(o(d.data.balancesDelta).physicalStock) || 0));
    const val = new Map(stocks.map((s) => [str(s.data.materialId), { qty: (Number(s.data.qtyM) || 0) / 10000, value: (Number(s.data.valueC) || 0) / 100 }]));
    const mm = new Map(mats.map((m) => [m.id, m]));
    const ids = new Set([...phys.keys(), ...val.keys()]);
    const [prices, resolveCost] = currency ? await Promise.all([listDocs(`organizations/${orgId}/procurement_material_info`), standardCostContext()]) : [[], null] as const;
    const priceMap = new Map<string, Obj>(prices.map(d=>[d.id,d.data] as [string, Obj]));
    return Array.from(ids)
        .map((id) => {
            const p = round4(phys.get(id) ?? 0);
            const v = val.get(id) ?? { qty: 0, value: 0 };
            const m = mm.get(id);
            const standardUnitCost=resolveCost?resolveCost(priceMap.get(id+'_'+warehouseId),str(m?.data.uom),currency):null;
            return { materialId: id, materialNumber: str(m?.data.materialNumber), name: str(m?.data.name) || str(m?.data.shortText), categoryCode: str(m?.data.categoryCode), physical: p, valuedQty: round4(v.qty), value: round2(v.value), avg: v.qty > 0 ? round4(v.value / v.qty) : 0, gap: round4(p - v.qty), standardUnitCost, standardValue:standardUnitCost===null?null:round2(p*standardUnitCost) };
        })
        .sort((a, b) => a.materialNumber.localeCompare(b.materialNumber));
}

type OpeningCandidate=Awaited<ReturnType<typeof unvalued>>[number]&{warehouseId:string;warehouseCode:string;warehouseName:string;status:'ready'|'missing'|'valued'|'exception';reason:string;glCode:string;openingQty:number;postedOpeningQty:number};
async function openingPlan(ctx:OrgContext,le:Unit,units:Map<string,Unit>){
 const e=await entityOf(ctx.orgId,le.id),state=await financeState(ctx.orgId,le.id);
 const currency=e.functionalCurrency||str(le.attributes.currencyCode),cutoff=e.goLiveAt;
 const [warehouses,journals,requests,map]=await Promise.all([listDocs(`organizations/${ctx.orgId}/warehouses`),runQuery({from:[{collectionId:'fin_journal'}],where:fieldEq('leId',le.id)},`organizations/${ctx.orgId}`),runQuery({from:[{collectionId:'fin_requests'}],where:fieldEq('leId',le.id)},`organizations/${ctx.orgId}`),mappingOf(ctx.orgId,le.id)]);
 const pending=requests.filter(r=>r.data.type==='stock.opening'&&r.data.status==='pending').map(r=>({id:r.id,title:str(r.data.title)}));
 const items:OpeningCandidate[]=[],issues:string[]=[];
 let clearing='';try{clearing=roleAccount(map,'OPENING_BALANCE','',{event:'STK_OPEN'});}catch(e){issues.push(e instanceof Error?e.message:String(e));}
 if(!cutoff||!Number.isFinite(Date.parse(cutoff)))issues.push('Activate Finance to establish the authoritative migration cut-off.');
 const whs=warehouses.map(w=>units.get(w.id)).filter((w):w is Unit=>!!w&&w.level==='cost_center'&&leOf(units,w.id)?.id===le.id).sort((a,b)=>a.code.localeCompare(b.code));
 for(const w of whs){
  const [current,mj,cc]=await Promise.all([unvalued(ctx.orgId,w.id,currency),runQuery({from:[{collectionId:'material_journal'}],where:fieldEq('warehouseId',w.id)},`organizations/${ctx.orgId}`),ccFinOf(ctx.orgId,w.id)]);
  const history=cutoff&&Number.isFinite(Date.parse(cutoff))?migrationQuantities(cutoff,w.id,mj.map(d=>d.data),journals.map(d=>d.data)):null;
  for(const row of current){
   const k=migrationKey(w.id,row.materialId),opening=history?.opening.get(k)??0,posted=history?.posted.get(k)??0;
   let {status,reason}=openingEligibility(row,opening,posted,!history||history.uncertain.has(k));
   let glCode='';
   if(status==='ready'){
    try{glCode=roleAccount(map,'INVENTORY',row.categoryCode,{event:'STK_OPEN',costCenterId:w.id});if(cc.status!=='open'||w.status==='inactive')throw Error('Warehouse cost center is not open for posting.');}
    catch(e){status='exception';reason=e instanceof Error?e.message:String(e);}
   }
   items.push({...row,warehouseId:w.id,warehouseCode:w.code,warehouseName:w.name,status,reason,glCode,openingQty:opening/10000,postedOpeningQty:posted/10000});
  }
 }
 const ready=items.filter(i=>i.status==='ready');
 const batch=clearing?openingBatch(ready,clearing):[];
 const total=round2(batch.reduce((n,i)=>n+(openingStockValue(i)??0),0));
 return {currency,cutoff,finance:state,warehouses:whs.length,items,issues,pending,readyCount:ready.length,batch,total,clearing};
}
async function openingAccess(ctx:OrgContext){
 const [units,scope]=await Promise.all([unitsOf(ctx.orgId),scopeOf(ctx)]);
 const le=needEntity(units,scope,str(ctx.body.leId));
 const canPropose=permAt(ctx,'FIN.close.run',le.id,units,scope);
 if(!canPropose&&!['FIN.view','FIN.post.approve','FIN.setup.manage'].some(p=>permAt(ctx,p,le.id,units,scope)))throw new HttpError(403,'Legal entity Finance access required.');
 return {units,le,canPropose};
}

registerHandler('stock.opening', {
    label: 'Opening stock valuation',
    approvePerm: 'FIN.post.approve',
    valued: true,
    atomicFinalization:true,
    apply: async (ctx, req, id) => {
        const leId = str(req.leId);
        const p = o(req.payload);
        const wh = str(p.warehouseId),consolidated=p.consolidated===true;
        const requestDoc=await getDoc(P(ctx.orgId).request(id));
        const final=o(req._finalApproval);
        if(!requestDoc||requestDoc.data.status!=='pending'||!Array.isArray(final.steps)||!Array.isArray(final.history))throw new HttpError(409,'Opening valuation approval is no longer pending.');
        const finalFields=(journalId:string):Obj=>({status:'approved',steps:final.steps,history:final.history,decidedAt:str(final.at),decidedBy:ctx.uid,result:{journalId}});
        const existing=await getDoc(P(ctx.orgId).postkey(hashKey(`STKOPEN_${id}`)));
        if(existing){
            const journalId=str(existing.data.journalId),journal=await getDoc(P(ctx.orgId).journal(journalId));
            if(!journal||str(journal.data.approvalRef)!==id)throw new HttpError(409,'An existing opening journal requires reconciliation.');
            if(!await writeDoc(P(ctx.orgId).request(id),{...requestDoc.data,...finalFields(journalId)} as Fields,{updateTime:requestDoc.updateTime}))throw new HttpError(409,'Opening request changed; reload.');
            return {journalId};
        }
        const e = await entityOf(ctx.orgId, leId);
        const units=await unitsOf(ctx.orgId),le=units.get(leId);
        if(!le||le.level!=='legal_entity')throw new HttpError(409,'Legal entity not found.');
        if(!consolidated&&(leOf(units,wh)?.id!==leId||!await isWarehouse(ctx.orgId,wh)))throw new HttpError(409,'Warehouse no longer belongs to this legal entity.');
        const plan=consolidated?await openingPlan(ctx,le,units):null;
        if(plan&&(plan.cutoff!==p.cutoff||plan.issues.length||plan.finance!=='live'))throw new HttpError(409,'Opening balance readiness or cut-off changed. Reject and prepare again.');
        const now=consolidated?[]:await unvalued(ctx.orgId,wh,e.functionalCurrency);
        const map = await mappingOf(ctx.orgId, leId);
        const ob = roleAccount(map, 'OPENING_BALANCE','',{event:'STK_OPEN'});
        const lines: PostLine[] = [];
        const stock: StockMove[] = [];
        const requested=objs(p.items);
        if(!requested.length||requested.length>OPENING_STOCK_BATCH_LIMIT||new Set(requested.map(it=>migrationKey(consolidated?str(it.warehouseId):wh,str(it.materialId)))).size!==requested.length)throw new HttpError(400,'Invalid opening valuation batch.');
        let totalCents=0;
        for (const it of requested) {
            const warehouse=consolidated?str(it.warehouseId):wh;
            const cur=plan?plan.items.find(x=>x.warehouseId===warehouse&&x.materialId===str(it.materialId)&&x.status==='ready'&&x.glCode===it.glCode):now.find(x=>x.materialId===str(it.materialId));
            if (!cur || cur.gap !== Number(it.qty)) throw new HttpError(409, `The unvalued quantity of ${str(it.materialNumber)} changed. Reject and propose again.`);
            if(cur.standardUnitCost===null||cur.standardUnitCost<=0||cur.standardUnitCost!==Number(it.unitCost))throw new HttpError(409, `${cur.materialNumber}: Procurement Information standard cost changed or is unavailable. Reject and propose again.`);
            const value = openingStockValue(cur);
            if(value===null)throw new HttpError(409,`${cur.materialNumber}: opening value is not positive.`);
            totalCents+=cents(value);
            const gl = roleAccount(map, 'INVENTORY', cur.categoryCode,{event:'STK_OPEN',costCenterId:warehouse});
            const v = await stockValOf(ctx.orgId, warehouse, cur.materialId);
            if(round4(v.qty)!==cur.valuedQty||round2(v.value)!==cur.value)throw new HttpError(409,`${cur.materialNumber}: posted valuation changed during preparation. Reload and review.`);
            lines.push({ side: 'D', glCode: gl, ccId: warehouse, amount: value, description: `Opening stock ${cur.materialNumber}: ${cur.gap} at ${Number(it.unitCost)}`, materialId: cur.materialId, qty: cur.gap });
            stock.push({ warehouseId: warehouse, materialId: cur.materialId, materialNumber: cur.materialNumber, qty: cur.gap, value, expectedUpdateTime: v.updateTime, glCode: gl } as StockMove);
        }
        if(cents(Number(req.amount))!==totalCents)throw new HttpError(409,'Opening valuation no longer matches the approved total.');
        lines.push({side:'C',glCode:ob,ccId:wh,amount:totalCents/100,description:`Warehouse opening stock · ${requested.length} materials`});
        if(consolidated?(4+stock.length+new Set(lines.map(l=>l.glCode)).size+new Set(lines.map(l=>JSON.stringify([l.ccId,l.glCode]))).size>480):openingStockBatchWrites(stock.length,new Set(lines.map(l=>l.glCode)).size)>490)throw new HttpError(409,'Too many distinct inventory accounts for one atomic batch. Select a smaller batch.');
        const posted = await post(ctx, { leId, type: 'STK_OPEN', docCurrency: e.functionalCurrency, fxRate: 1, lines, narrative: consolidated?'Consolidated legal entity opening stock valuation':`Opening stock valuation ${str(p.warehouseCode)}`, source: { kind: 'stock_valuation', id, ref: id, route: '' }, trace: { request: id, warehouseId: wh,materialCount:stock.length,...(consolidated?{consolidated:true,cutoff:p.cutoff}:{}) }, sourceKey: `STKOPEN_${id}`, approvalRef: id, stock, extraForJournal:async journalId=>[{path:P(ctx.orgId).request(id),fields:finalFields(journalId),mask:Object.keys(finalFields(journalId)),updateTime:requestDoc.updateTime}] });
        return { journalId: posted.id };
    },
});

// ===== Goods issue =====

const ISSUE_STATUSES = ['released', 'scheduled', 'in_progress'];
/** Goods issue belongs to inventory: it works whether or not the Finance module is enabled (then it only moves quantities). */
const inv = (name: string, fn: (ctx: OrgContext) => Promise<unknown>) => orgRoute(name, null, fn);

export async function issueWarehouses(ctx: OrgContext, units: Map<string, Unit>) {
    const scope = await scopeOf(ctx);
    const whs = await listDocs(`organizations/${ctx.orgId}/warehouses`);
    return whs.filter((w) => units.get(w.id) && permAt(ctx, 'INV.issue', w.id, units, scope)).map((w) => ({ id: w.id, code: units.get(w.id)!.code, name: units.get(w.id)!.name || str(w.data.name) }));
}

/**
 * Posts one goods issue (GI + 8 digits). Callers MUST hold the 'maintenance_operations' and 'inventory_movements'
 * locks. Used by the goods issue screen and by Stores Issue Vouchers (one issue per voucher task group).
 */
export interface IssuePostingPreview {
    finance: 'not_live' | 'live' | 'blocked';
    currency: string;
    costCenter: { id: string; code: string; name: string; open: boolean };
    lines: Array<{ key: string; materialId: string; warehouseId: string; qty: number; unitCost: number; value: number; expenseGlCode: string; expenseGlName: string; valuedQty?:number; valuationShortfall?:number }>;
    total: number;
    problems: string[];
}
/**
 * What a goods issue to a work order will post, before it is posted: the work order cost center, the expense GL
 * account of each line (the same account determination as the goods issue) and its value at moving average.
 * Nothing is written. Stores issue vouchers ask the planner to confirm this, and stores re-check it at issue.
 */
export async function goodsIssuePostingPreview(ctx: OrgContext, wo: Doc, lines: Array<{ key: string; warehouseId: string; materialId: string; taskId: string; qty: number }>,applyPlan=true): Promise<IssuePostingPreview> {
    const units = await unitsOf(ctx.orgId);
    const ccId = str(wo.data.costCenterId), cc = units.get(ccId);
    const out: IssuePostingPreview = { finance: 'not_live', currency: '', costCenter: { id: ccId, code: cc?.code ?? '', name: cc?.name ?? '', open: false }, lines: [], total: 0, problems: [] };
    if (!cc || cc.level !== 'cost_center' || cc.status === 'inactive') { out.problems.push('The work order has no active cost center to issue to.'); return out; }
    out.costCenter.open = (await ccFinOf(ctx.orgId, ccId)).status === 'open';
    const cache = new Map<string, LeInfo>(), maps = new Map<string, Awaited<ReturnType<typeof mappingOf>>>(), charts = new Map<string, Awaited<ReturnType<typeof chartOf>>>();
    for (const l of lines.slice(0, 60)) {
        let info: LeInfo;
        try { info = await leInfo(ctx.orgId, units, l.warehouseId, cache); } catch (e) { out.problems.push(e instanceof Error ? e.message : 'Finance is not available for this warehouse.'); continue; }
        if (leOf(units, ccId)?.id !== info.le.id) out.problems.push('Stock can only be issued to a cost center of the same legal entity as the warehouse.');
        out.finance = info.state; out.currency = info.currency;
        const m = await materialIn(ctx.orgId, l.materialId, l.warehouseId);
        let gl = '', name = '', value = 0, unitCost = 0, valuedQty:number|undefined, valuationShortfall:number|undefined;
        if (info.state === 'live' && m) {
            if (!maps.has(info.le.id)) { maps.set(info.le.id, await mappingOf(ctx.orgId, info.le.id)); charts.set(info.le.id, await chartOf(ctx.orgId, info.le.id)); }
            const map = maps.get(info.le.id)!, mro = mroFinancialContext(wo.data, l.taskId, m.data);
            const context = { event: 'GI_WO', costCenterId: ccId, categoryCode: str(m.data.categoryCode), maintenanceTypeCode: mro.maintenanceTypeCode || '', costNatureCode: mro.costNatureCode || '' };
            try { gl = (applyPlan?await checkedExpense(ctx.orgId,wo,l.taskId,l.warehouseId,l.materialId):'') || roleAccount(map, 'MAINT_CONSUMPTION', str(m.data.categoryCode), context); name = charts.get(info.le.id)!.get(gl)?.name ?? ''; } catch (e) { if(applyPlan)out.problems.push(e instanceof Error ? e.message : 'The expense account is not mapped.'); }
            const v = await stockValOf(ctx.orgId, l.warehouseId, m.id);
            unitCost = round4(v.avg);
            valuedQty=round4(v.qty);valuationShortfall=Math.max(0,round4(l.qty-v.qty));
            value = v.qty + 1e-9 >= l.qty ? issueValue(v, l.qty) : round2(v.avg * l.qty);
        }
        out.lines.push({ key: l.key, materialId: l.materialId, warehouseId: l.warehouseId, qty: l.qty, unitCost, value, expenseGlCode: gl, expenseGlName: name, ...(valuedQty===undefined?{}:{valuedQty,valuationShortfall}) });
    }
    if (out.finance === 'live' && !out.costCenter.open) out.problems.push(`Cost center ${cc.code} is not open for posting.`);
    out.total = round2(out.lines.reduce((n, x) => n + x.value, 0));
    return out;
}

export async function postGoodsIssue(ctx: OrgContext, body: Record<string, unknown>): Promise<{ ok: true; id: string; journalId: string; finance?: string; reused?: boolean }> {
        const units = await unitsOf(ctx.orgId);
        const wh = str(body.warehouseId);
        const warehouses = await issueWarehouses(ctx, units);
        if (!warehouses.some((w) => w.id === wh)) throw new HttpError(403, 'You cannot issue from this warehouse (INV.issue).');
        if (body.acknowledge !== true) throw new HttpError(400, 'Confirm that the quantities were physically handed over.');
        const woId = str(body.workOrderId);
        let ccId = str(body.ccId);
        let wo: Doc | null = null;
        if (woId) {
            if (!/^WO\d{8}(?:_[1-9]\d{0,8})?$/.test(woId)) throw new HttpError(400, 'Choose the work order.');
            wo = await getDoc(`organizations/${ctx.orgId}/work_orders/${woId}`);
            if (!wo || !ISSUE_STATUSES.includes(str(wo.data.status))) throw new HttpError(409, 'The work order is not released, scheduled or in progress.');
            ccId = str(wo.data.costCenterId);
        }
        const taskId = str(body.taskId);
        if (wo && objs(wo.data.assessmentTasks).length && !objs(wo.data.assessmentTasks).some(t=>t.id===taskId)) throw new HttpError(400,'Select the assessed task receiving these materials.');
        if (wo && (isClosedTask(wo,taskId))) throw new HttpError(409,'This task is already completed.');
        const cc = units.get(ccId);
        const whLe = leOf(units, wh);
        if (!cc || cc.level !== 'cost_center' || cc.status === 'inactive') throw new HttpError(400, 'Choose the cost center the stock is issued to.');
        if (!whLe || leOf(units, ccId)?.id !== whLe.id) throw new HttpError(400, 'Stock can only be issued to a cost center of the same legal entity as the warehouse.');
        if ((await ccFinOf(ctx.orgId, ccId)).status !== 'open') throw new HttpError(409, `Cost center ${cc.code} is not open for posting.`);
        // Work order issues may split the expense across cost centers by percentage (the GL account never splits).
        const charge=woId?(body.ccSplit??await workOrderSplit(ctx.orgId,woId)):null;
        const split = Array.isArray(charge) ? normalizeSplit(charge, ccId) : null;
        if (split) {
            const problems = splitProblems(charge, (id) => { const u = units.get(id); return !!u && u.level === 'cost_center' && u.status !== 'inactive' && leOf(units, id)?.id === whLe.id; });
            if (problems.length) throw new HttpError(400, problems.join(' '));
            for (const x of split) if ((await ccFinOf(ctx.orgId, x.ccId)).status !== 'open') throw new HttpError(409, `Cost center ${units.get(x.ccId)?.code ?? x.ccId} of the split is not open for posting.`);
        }
        const receivedBy = str(body.receivedBy);
        if (!receivedBy || (receivedBy === ctx.uid && !bypass(ctx, 'inv.issue.receiver_independence'))) throw new HttpError(400, 'Choose the person who received the stock. It cannot be you.');
        const receiver = await getDoc(`users/${receivedBy}`);
        if (!receiver || str(receiver.data.orgId) !== ctx.orgId || str(receiver.data.status) === 'disabled') throw new HttpError(400, 'Choose an active person of your organization as the receiver.');
        const ref = oneLine(body.ref, 60);
        const note = oneLine(body.note, 300);
        if (ref.length < 3) throw new HttpError(400, 'Enter the issue slip or reference (at least 3 characters).');
        if(wo&&taskId){const old=(await listDocs(`organizations/${ctx.orgId}/goods_issues`)).find(d=>d.data.workOrderId===woId&&d.data.taskId===taskId&&d.data.ref===ref);if(old)return {ok:true,id:old.id,journalId:str(old.data.journalId),reused:true};}
        const want = objs(body.lines).slice(0, 31).map((l) => ({ materialId: str(l.materialId), qty: Number(l.qty) }));
        if (!want.length || want.length > 30) throw new HttpError(400, 'Issue 1 to 30 materials at a time.');
        if (new Set(want.map((w) => w.materialId)).size !== want.length) throw new HttpError(400, 'A material is listed twice.');
        const info = await leInfo(ctx.orgId, units, wh, new Map());
        const map = info.state === 'live' ? await mappingOf(ctx.orgId, info.le.id) : null;
        // Every line is checked before a number is taken, so issue numbers have no gaps from refused issues.
        const checked: Array<{ m: Doc; qty: number }> = [];
        for (const [i, w] of want.entries()) {
            if (!(w.qty > 0) || w.qty > 1e9) throw new HttpError(400, `Line ${i + 1}: enter a quantity above zero.`);
            const m = await materialIn(ctx.orgId, w.materialId, wh);
            if (!m) throw new HttpError(400, `Line ${i + 1}: the material is not held in this warehouse.`);
            if(wo&&taskId){if(!['active','approved'].includes(str(m.data.status)))throw new HttpError(409,'Maintenance stock issues require approved, active materials.');await verifyMaintenanceStockLedger(ctx.orgId,wh,w.materialId);}
            const { available } = await physicalOf(ctx.orgId, wh, w.materialId);
            const reservation=woId&&taskId?await reservationForIssue(ctx.orgId,woId,taskId,w.materialId,wh,w.qty,''): {reserved:0,writes:[]};
            if (w.qty > available + reservation.reserved + 1e-9) throw new HttpError(409, `${str(m.data.materialNumber)}: only ${available} is available to issue.`);
            if (map) {
                const valuation=await stockValOf(ctx.orgId, wh, m.id);
                if(w.qty>valuation.qty+1e-9)throw new HttpError(409,`${str(m.data.materialNumber)}: ${round4(valuation.qty)} financially valued, ${round4(w.qty)} required in ${units.get(wh)?.code||wh}. Resolve the warehouse stock valuation before issuing. Use opening valuation only for genuine opening stock; reconcile missing later postings with Finance.`);
            }
            checked.push({ m, qty: w.qty });
        }
        const n = await nextCounter(ctx.orgId, 'issues', 'seq');
        const gid = `GI${String(n).padStart(8, '0')}`;
        const lines: PostLine[] = [];
        const stock: StockMove[] = [];
        const extra: Write[] = [];
        const out: Obj[] = [];
        for (const [i, c] of checked.entries()) {
            const m = c.m;
            const w = { materialId: m.id, qty: c.qty };
            if(woId&&taskId) extra.push(...(await reservationForIssue(ctx.orgId,woId,taskId,m.id,wh,w.qty,gid)).writes);
            const mroContext=wo?mroFinancialContext(wo.data,taskId,m.data):null;
            const entry = mjEntry(m.id, wh, str(m.data.materialNumber), 'GOODS_ISSUE', -w.qty, gid, ctx.uid, { issueId: gid, costCenterId: ccId, workOrderId: woId, taskId, receivedBy, source: 'goods_issue',
                ...(mroContext?{maintenanceTypeCode:mroContext.maintenanceTypeCode,storesCostNatureCode:mroContext.costNatureCode,maintenanceTypeSource:mroContext.source}:{}) });
            const mjId = safeId(`GI_${gid}_${i + 1}`);
            let value = 0;
            let expenseGlCode='',inventoryGlCode='',mroRuleId='';
            if (map) {
                const v = await stockValOf(ctx.orgId, wh, m.id);
                value = issueValue(v, w.qty);
                const sdoc = await getDoc(P(ctx.orgId).stock(wh, m.id));
                const inv = str(sdoc?.data.glCode) || roleAccount(map, 'INVENTORY', str(m.data.categoryCode),{event:woId?'GI_WO':'GI_CC',costCenterId:ccId});
                const context={event:woId?'GI_WO':'GI_CC',costCenterId:ccId,categoryCode:str(m.data.categoryCode),
                    maintenanceTypeCode:mroContext?.maintenanceTypeCode||'',costNatureCode:mroContext?.costNatureCode||''};
                const override=wo?await checkedExpense(ctx.orgId,wo,taskId,wh,m.id,split):'';
                const exp = override||roleAccount(map, woId ? 'MAINT_CONSUMPTION' : 'CONSUMPTION', str(m.data.categoryCode),context);
                const matched=mroContext&&!override?resolveAccountRule(map.rules,'MAINT_CONSUMPTION',context):null;
                expenseGlCode=exp;inventoryGlCode=inv;mroRuleId=matched?.id||'';
                entry.expenseGlCode=exp;entry.inventoryGlCode=inv;
                if(mroContext)entry.accountDeterminationRuleId=mroRuleId;
                const desc = `${str(m.data.materialNumber)} ${str(m.data.name)}: ${w.qty}`.slice(0, 200);
                if (value > 0) {
                    if (split && split.length > 1 && value > 0) for (const part of splitAmount(value, split).filter((x) => x.amount !== 0)) lines.push({ side: 'D', glCode: exp, [workOrderAccount]:!!override, ccId: part.ccId, amount: part.amount, description: `${desc} · ${split.find((x) => x.ccId === part.ccId)!.pct}%`.slice(0, 200), materialId: m.id });
                    else lines.push({ side: 'D', glCode: exp, [workOrderAccount]:!!override, ccId: split?.[0]?.ccId || ccId, amount: value, description: desc, materialId: m.id, qty: w.qty });
                    lines.push({ side: 'C', glCode: inv, ccId: wh, amount: value, description: desc, materialId: m.id, qty: -w.qty });
                }
                stock.push({ warehouseId: wh, materialId: m.id, materialNumber: str(m.data.materialNumber), qty: -w.qty, value: -value, expectedUpdateTime: v.updateTime, glCode: inv } as StockMove);
                extra.push({ path: mjPath(ctx.orgId, mjId), exists: false, fields: entry });
            } else extra.push({path:mjPath(ctx.orgId,mjId),fields:{...entry,financeNote:'Finance not live: not posted'},exists:false});
            out.push({ no: i + 1, materialId: m.id, materialNumber: str(m.data.materialNumber), name: str(m.data.name), qty: w.qty, uom: str(m.data.baseUom) || str(m.data.uom), value, unitCost: w.qty ? round4(value / w.qty) : 0,
                ...(map?{expenseGlCode,inventoryGlCode}:{}),
                ...(mroContext?{maintenanceTypeCode:mroContext.maintenanceTypeCode,maintenanceTypeLabel:mroContext.maintenanceTypeLabel,
                   storesCostNatureCode:mroContext.costNatureCode,accountDeterminationRuleId:mroRuleId,maintenanceTypeSource:mroContext.source}:{}),
            });
        }
        let journalId = '';
        const at = nowIso();
        const issueRecord: Obj = { ...(split && (split.length>1||split[0].ccId!==ccId) ? { ccSplit: split as unknown as Obj[] } : {}), id: gid, leId: info.le.id, warehouseId: wh, costCenterId: ccId, workOrderId: woId, taskId, ref, note, lines: out as unknown as Fields[keyof Fields], total: round2(out.reduce((s, x) => s + (Number(x.value) || 0), 0)), journalId:'', finance: info.state, issuedBy: ctx.uid, issuedByName: nameOf(ctx.me), receivedBy, receivedByName: nameOf(receiver), at };
        extra.push({path:`organizations/${ctx.orgId}/goods_issues/${gid}`,fields:issueRecord,exists:false});
        if (map && lines.length) {
            const p = await post(ctx, { leId: info.le.id, type: woId ? 'GI_WO' : 'GI_CC', docCurrency: info.currency, fxRate: 1, lines, narrative: `Goods issue ${gid} from ${units.get(wh)?.code} to ${cc.code}${woId ? ` for ${woId}` : ''}`, source: { kind: 'goods_issue', id: gid, ref: ref, route: woId ? `organization_home/work_orders/${woId}` : '' }, trace: { issueId: gid, warehouseId: wh, costCenterId: ccId, workOrderId: woId, taskId, receivedBy: nameOf(receiver),
                ...(wo?{maintenanceTypeCode:str(wo.data.maintenanceTypeCode),
                  mroLines:out.map(x=>({materialId:str(x.materialId),expenseGlCode:str(x.expenseGlCode),inventoryGlCode:str(x.inventoryGlCode),
                    maintenanceTypeCode:str(x.maintenanceTypeCode),storesCostNatureCode:str(x.storesCostNatureCode),accountDeterminationRuleId:str(x.accountDeterminationRuleId)}))}:{}) }, sourceKey: `GI_${gid}`, stock, extra });
            journalId = p.id;
        } else {
            const zeroStock:Write[]=[];
            if(map)for(const move of stock){const path=P(ctx.orgId).stock(move.warehouseId,move.materialId),doc=await getDoc(path);zeroStock.push({path,fields:{...(doc?.data||{}),warehouseId:move.warehouseId,materialId:move.materialId,materialNumber:move.materialNumber,qtyM:(Number(doc?.data.qtyM)||0)+Math.round(move.qty*10000),valueC:Number(doc?.data.valueC)||0,glCode:move.glCode||'',updatedAt:at},...(doc?{updateTime:doc.updateTime}:{exists:false})});}
            await commit([...extra,...zeroStock]);
        }
        if(journalId) await updateFields(`organizations/${ctx.orgId}/goods_issues/${gid}`,{journalId});
        if (wo && !objs(wo.data.assessmentTasks).length) {
            const fresh = await getDoc(`organizations/${ctx.orgId}/work_orders/${woId}`);
            if (fresh) {
                const used = [...objs(fresh.data.sparesUsed), ...out.map((x) => ({ id: `${gid}_${x.no}`, description: `${str(x.materialNumber)} ${str(x.name)}`.trim(), qty: Number(x.qty), uom: str(x.uom) || 'EA', unitCost: Number(x.unitCost) || 0, uid: ctx.uid, name: nameOf(ctx.me), at, source: 'goods_issue', issueId: gid, journalId }))];
                await writeDoc(`organizations/${ctx.orgId}/work_orders/${woId}`, { ...fresh.data, sparesUsed: used as unknown as Fields[keyof Fields], updatedAt: at } as unknown as Fields);
            }
        }
        await record(ctx, 'org.inv.issue.post', gid, `${out.length} material(s) from ${units.get(wh)?.code} to ${cc.code}${woId ? ` (${woId})` : ''}, received by ${nameOf(receiver)}${journalId ? `, journal ${journalId}` : ', not posted (finance not live)'}`.slice(0, 400));
        return { ok: true, id: gid, journalId, finance: info.state };
}

export const finOpsRoutes = {
    'POST /api/org/inv/issue/options': [
        inv('org.inv.issue.options', async (ctx) => {
            const units = await unitsOf(ctx.orgId);
            const warehouses = await issueWarehouses(ctx, units);
            const wh = str(ctx.body.warehouseId);
            if (!wh) return { warehouses };
            if (!warehouses.some((w) => w.id === wh)) throw new HttpError(403, 'You cannot issue from this warehouse (INV.issue).');
            const le = leOf(units, wh);
            if (!le) throw new HttpError(409, 'The warehouse is not under a legal entity.');
            const [stock, wos, users, state] = await Promise.all([unvalued(ctx.orgId, wh), listDocs(`organizations/${ctx.orgId}/work_orders`), orgUsers(ctx.orgId), financeState(ctx.orgId, le.id)]);
            const avail = new Map<string, number>();
            const taskReservations=(await listDocs(`organizations/${ctx.orgId}/inventory_reservations`)).filter(r=>r.data.warehouseId===wh&&Number(r.data.qty)>0);
            for (const s of stock) if (s.physical > 0) avail.set(s.materialId, (await physicalOf(ctx.orgId, wh, s.materialId)).available);
            const ccs = Array.from(units.values()).filter((u) => u.level === 'cost_center' && u.status !== 'inactive' && leOf(units, u.id)?.id === le.id);
            return {
                warehouses,
                finance: state,
                leCode: le.code,
                materials: stock.filter((s) => (avail.get(s.materialId) ?? 0)>0||taskReservations.some(r=>r.data.materialId===s.materialId)).map((s) => ({ ...s, available: avail.get(s.materialId) ?? 0,reservations:taskReservations.filter(r=>r.data.materialId===s.materialId).map(r=>({workOrderId:r.data.workOrderId,taskId:r.data.taskId,qty:r.data.qty})) })),
                costCenters: ccs.map((u) => ({ id: u.id, code: u.code, name: u.name })),
                workOrders: wos.filter((w) => ISSUE_STATUSES.includes(str(w.data.status)) && ccs.some((c) => c.id === str(w.data.costCenterId))).map((w) => ({ id: w.id, title: str(w.data.title), costCenterId: str(w.data.costCenterId), status: str(w.data.status),tasks:objs(w.data.assessmentTasks).map(t=>({id:str(t.id),description:str(t.description)})) })),
                people: users.filter((u) => (u.id !== ctx.uid || ctx.testMode === true) && str(u.data.status) !== 'disabled').map((u) => ({ uid: u.id, name: nameOf(u) })).sort((a, b) => a.name.localeCompare(b.name)),
            };
        }),
    ],
    'POST /api/org/inv/issue/post': [
        inv('org.inv.issue.post', async (ctx) => withLock(ctx.orgId,'maintenance_operations',()=>withLock(ctx.orgId,'inventory_movements', () => postGoodsIssue(ctx, ctx.body)))),
    ],
    'POST /api/org/inv/issue/list': [
        inv('org.inv.issue.list', async (ctx) => {
            const units = await unitsOf(ctx.orgId);
            const whs = new Set((await issueWarehouses(ctx, units)).map((w) => w.id));
            const docs = await listDocs(`organizations/${ctx.orgId}/goods_issues`);
            return {
                issues: docs
                    .filter((d) => whs.has(str(d.data.warehouseId)) || str(d.data.issuedBy) === ctx.uid || str(d.data.receivedBy) === ctx.uid)
                    .map((d) => ({ id: d.id, at: str(d.data.at), warehouse: units.get(str(d.data.warehouseId))?.code ?? '', costCenter: units.get(str(d.data.costCenterId))?.code ?? '', workOrderId: str(d.data.workOrderId), ref: str(d.data.ref), items: objs(d.data.lines).length, total: Number(d.data.total) || 0, journalId: str(d.data.journalId), issuedByName: str(d.data.issuedByName), receivedByName: str(d.data.receivedByName) }))
                    .sort((a, b) => b.at.localeCompare(a.at))
                    .slice(0, 2000),
            };
        }),
    ],

    // ----- Opening balance management across a legal entity -----
    'POST /api/org/fin/opening-balances/preview':[fin('org.fin.opening-balances.preview',async ctx=>{
        const {le,units,canPropose}=await openingAccess(ctx);
        const plan=await openingPlan(ctx,le,units);
        const {batch,clearing,...summary}=plan;
        return {...summary,batchCount:batch.length,canPropose,token:hashKey(JSON.stringify([plan.cutoff,clearing,batch.map(i=>[i.warehouseId,i.materialId,i.gap,i.standardUnitCost,i.glCode])]))};
    })],
    'POST /api/org/fin/opening-balances/propose':[fin('org.fin.opening-balances.propose',async ctx=>{
        const {le,units,canPropose}=await openingAccess(ctx);
        if(!canPropose)throw new HttpError(403,'Opening valuation needs FIN.close.run.');
        if(ctx.body.acknowledge!==true)throw new HttpError(400,'Confirm the migration quantity and valuation basis.');
        const reason=reasonOf(ctx.body,15);
        return withLock(ctx.orgId,'stockopen_entity_'+le.id,async()=>{
            const plan=await openingPlan(ctx,le,units),{batch,clearing}=plan;
            if(plan.finance!=='live'||plan.issues.length||plan.pending.length||!batch.length)throw new HttpError(409,'Resolve opening balance readiness or pending approvals before submission.');
            if(str(ctx.body.token)!==hashKey(JSON.stringify([plan.cutoff,clearing,batch.map(i=>[i.warehouseId,i.materialId,i.gap,i.standardUnitCost,i.glCode])])))throw new HttpError(409,'Opening valuation changed. Refresh and review again.');
            const items=batch.map(i=>({warehouseId:i.warehouseId,warehouseCode:i.warehouseCode,materialId:i.materialId,materialNumber:i.materialNumber,name:i.name,qty:i.gap,unitCost:i.standardUnitCost,value:openingStockValue(i),glCode:i.glCode,costSource:'Procurement Information'}));
            return createRequest(ctx,{leId:le.id,type:'stock.opening',title:le.code+' consolidated opening stock · '+items.length+' materials',summary:items.length+' materials across '+new Set(items.map(i=>i.warehouseId)).size+' warehouses · '+plan.currency+' '+plan.total+' · Go-live migration cut-off '+plan.cutoff,payload:{consolidated:true,cutoff:plan.cutoff,currency:plan.currency,materialCount:items.length,items},reason,amount:plan.total,scopeKey:'stockopen_entity_'+le.id});
        });
    })],

    // ----- Stock valuation of a warehouse cost center -----

    'POST /api/org/fin/stock/list': [
        fin('org.fin.stock.list', async (ctx) => {
            const [units, scope] = await Promise.all([unitsOf(ctx.orgId), scopeOf(ctx)]);
            const le = needEntity(units, scope, str(ctx.body.leId));
            const wh = str(ctx.body.warehouseId);
            if (leOf(units, wh)?.id !== le.id || !(await isWarehouse(ctx.orgId, wh))) throw new HttpError(404, 'Warehouse not found in this legal entity.');
            if (!['FIN.view', 'FIN.close.run', 'FIN.journal.view', 'FIN.post.approve'].some((p) => permAt(ctx, p, wh, units, scope))) throw new HttpError(403, 'Stock valuation needs finance access here.');
            const e = await entityOf(ctx.orgId, le.id);
            const items = await unvalued(ctx.orgId, wh, e.functionalCurrency || str(le.attributes.currencyCode));
            const pending=(await runQuery({from:[{collectionId:'fin_requests'}],where:fieldEq('leId',le.id)},`organizations/${ctx.orgId}`)).find(d=>d.data.status==='pending'&&d.data.type==='stock.opening'&&(d.data.scopeKey===`stockopen_${wh}`||o(d.data.payload).consolidated===true));
            return { items, pendingRequestId:pending?.id??'', batchLimit:OPENING_STOCK_BATCH_LIMIT, standardTotal:round2(items.reduce((s,x)=>s+(x.standardValue??0),0)), total: round2(items.reduce((s, x) => s + x.value, 0)), canPropose: permAt(ctx, 'FIN.close.run', le.id, units, scope), finance: await financeState(ctx.orgId, le.id) };
        }),
    ],
    'POST /api/org/fin/stock/opening/propose': [
        fin('org.fin.stock.opening.propose', async (ctx) => {
            const [units, scope] = await Promise.all([unitsOf(ctx.orgId), scopeOf(ctx)]);
            const le = needEntity(units, scope, str(ctx.body.leId));
            if (!permAt(ctx, 'FIN.close.run', le.id, units, scope)) throw new HttpError(403, 'Valuing stock needs FIN.close.run.');
            if ((await financeState(ctx.orgId, le.id)) !== 'live') throw new HttpError(409, `${le.code} must be live in finance before stock is valued (the valuation is posted).`);
            const wh = str(ctx.body.warehouseId);
            if (leOf(units, wh)?.id !== le.id || !(await isWarehouse(ctx.orgId, wh))) throw new HttpError(404, 'Warehouse not found in this legal entity.');
            const reason = reasonOf(ctx.body, 15);
            const e = await entityOf(ctx.orgId, le.id);
            const now = await unvalued(ctx.orgId, wh, e.functionalCurrency);
            const items=objs(ctx.body.items);
            if (!items.length) throw new HttpError(400, 'Select at least one material with a configured Procurement Information unit price.');
            if(items.length>OPENING_STOCK_BATCH_LIMIT)throw new HttpError(400,`Select at most ${OPENING_STOCK_BATCH_LIMIT} materials per atomic opening valuation batch. No materials were submitted.`);
            if(new Set(items.map(x=>str(x.materialId))).size!==items.length)throw new HttpError(400,'Duplicate material selection.');
            const map=await mappingOf(ctx.orgId,le.id);
            const accounts=new Set([roleAccount(map,'OPENING_BALANCE','',{event:'STK_OPEN'})]);
            const current=new Map(now.map(x=>[x.materialId,x]));
            const payload: Obj[] = [];
            let total = 0;
            for (const it of items) {
                const cur = current.get(str(it.materialId));
                if (!cur || !(cur.gap > 0)) throw new HttpError(400, 'Only stock that is not yet valued can be valued.');
                const value=openingStockValue(cur);
                if(value===null)throw new HttpError(400, `${cur.materialNumber}: configure a positive Unit Price, compatible units and currency in Procurement Information.`);
                if((it.qty!==undefined&&Number(it.qty)!==cur.gap)||(it.unitCost!==undefined&&Number(it.unitCost)!==cur.standardUnitCost))throw new HttpError(409,`${cur.materialNumber}: price or quantity changed. Refresh and review the batch before submitting.`);
                accounts.add(roleAccount(map,'INVENTORY',cur.categoryCode,{event:'STK_OPEN',costCenterId:wh}));
                payload.push({ materialId: cur.materialId, materialNumber: cur.materialNumber,name:cur.name, qty: cur.gap, unitCost: cur.standardUnitCost,value,costSource:'Procurement Information' });
                total += value;
            }
            if(openingStockBatchWrites(payload.length,accounts.size)>490)throw new HttpError(400,'Too many distinct inventory accounts for one atomic batch. Select a smaller batch.');
            total = round2(total);
            const w = units.get(wh)!;
            return withLock(ctx.orgId,`stockopen_entity_${le.id}`,async()=>{
                const competing=(await runQuery({from:[{collectionId:'fin_requests'}],where:fieldEq('leId',le.id)},`organizations/${ctx.orgId}`)).find(d=>d.data.status==='pending'&&d.data.type==='stock.opening'&&o(d.data.payload).consolidated===true);
                if(competing)throw new HttpError(409,'Consolidated opening valuation '+competing.id+' is already pending.');
                return createRequest(ctx, { leId: le.id, type: 'stock.opening', title: `${w.code} ${w.name}: opening stock · ${payload.length} materials`, summary: `${payload.length} materials · ${e.functionalCurrency} ${total} · Procurement Information standard cost`, payload: { warehouseId: wh, warehouseCode: w.code, currency:e.functionalCurrency, materialCount:payload.length, items: payload as unknown as Obj }, reason, amount: total, scopeKey: `stockopen_${wh}` });
            });
        }),
    ],
};

export { activePositions, cents };


function isClosedTask(wo:Doc,taskId:string){const e=isObj(wo.data.taskExecution)&&isObj(wo.data.taskExecution[taskId])?wo.data.taskExecution[taskId]:{};if(wo.data.source==='preventive_maintenance'&&['completed','partial','not_executed'].includes(str(e.status)))return true;return objs(wo.data.taskExecution&&typeof wo.data.taskExecution==='object'?Object.values(wo.data.taskExecution):[]).some(t=>t.taskId===taskId&&t.status==='completed');}

/** Return against the original task issue. Uses the existing finance posting and material journal. */
export async function postMaintenanceReturn(ctx:OrgContext,issue:Doc,line:Obj,qty:number,key:string){
 return withLock(ctx.orgId,'inventory_movements',async()=>{
  const wh=str(issue.data.warehouseId), units=await unitsOf(ctx.orgId);
  if(!(await issueWarehouses(ctx,units)).some(w=>w.id===wh))throw new HttpError(403,'Stores issue permission is required to confirm returned stock.');
  const path=mjPath(ctx.orgId,'MRET_'+key);if(await getDoc(path))return;
  const info=await leInfo(ctx.orgId,units,wh,new Map());
  const materialId=str(line.materialId),value=round2((Number(line.unitCost)||0)*qty);
  const entry=mjEntry(materialId,wh,str(line.materialNumber),'MAINTENANCE_RETURN',qty,issue.id,ctx.uid,{issueId:issue.id,taskId:str(issue.data.taskId),workOrderId:str(issue.data.workOrderId),returnKey:key});
  const extra:Write[]=[{path,fields:entry,exists:false}];
  if(info.state==='live'){
   const mapping=await mappingOf(ctx.orgId,info.le.id),material=await materialIn(ctx.orgId,materialId,wh);
   if(!material)throw new HttpError(409,'Returned material is not linked to the warehouse.');
   const context={event:'GI_WO',costCenterId:str(issue.data.costCenterId),categoryCode:str(material.data.categoryCode),
      maintenanceTypeCode:str(line.maintenanceTypeCode),costNatureCode:str(line.storesCostNatureCode)};
   // A return must not re-resolve an originally posted account against a newer mapping.
   const defaults={
      inventoryGlCode:str(line.inventoryGlCode)?'':roleAccount(mapping,'INVENTORY',str(material.data.categoryCode),context),
      expenseGlCode:str(line.expenseGlCode)?'':roleAccount(mapping,'MAINT_CONSUMPTION',str(material.data.categoryCode),context)
   };
   const original=originalMroIssueAccounts(line,defaults.expenseGlCode,defaults.inventoryGlCode);
   const inv=original.inventoryGlCode,exp=original.expenseGlCode;
   const v=await stockValOf(ctx.orgId,wh,materialId);
   if(value>0)await post(ctx,{leId:info.le.id,type:'GI_WO',docCurrency:info.currency,fxRate:1,lines:[{side:'D',glCode:inv,ccId:wh,amount:value,description:'Unused maintenance material return',materialId,qty},{side:'C',glCode:exp,[workOrderAccount]:!!str(line.expenseGlCode),ccId:str(issue.data.costCenterId),amount:value,description:'Unused maintenance material return',materialId,qty:-qty}],narrative:'Return from '+str(issue.data.workOrderId),source:{kind:'goods_return',id:key,ref:issue.id,route:''},trace:{issueId:issue.id,taskId:str(issue.data.taskId),maintenanceTypeCode:str(line.maintenanceTypeCode),storesCostNatureCode:str(line.storesCostNatureCode),
      originalExpenseGlCode:exp,originalInventoryGlCode:inv,usedOriginalIssueAccount:original.historicalExpenseAccount},sourceKey:'MRET_'+key,stock:[{warehouseId:wh,materialId,materialNumber:str(line.materialNumber),qty,value,expectedUpdateTime:v.updateTime,glCode:inv}],extra});
   else {const path=P(ctx.orgId).stock(wh,materialId),doc=await getDoc(path);await commit([...extra,{path,fields:{...(doc?.data||{}),warehouseId:wh,materialId,qtyM:(Number(doc?.data.qtyM)||0)+Math.round(qty*10000),valueC:Number(doc?.data.valueC)||0,glCode:inv,updatedAt:nowIso()},...(doc?{updateTime:doc.updateTime}:{exists:false})}]);}
  }else await commit(extra);
 });
}

// ===== Receipt reversal and re-posting (approved receipt adjustment requests) =====

/** The receipt value of part of a posted line, freight and duty included. */
export const postedShare = (p: Pick<PostedLine, 'qty' | 'docValue'>, qty: number, fallbackPrice = 0) => (p.qty > 0 && p.docValue > 0 ? round2((p.docValue * qty) / p.qty) : round2(qty * fallbackPrice));
/** Moves accepted goods out of quarantine (stock on hand does not change). Safe to repeat. */
export async function releaseQuarantine(ctx: OrgContext, a: { inspectionId: string; lines: Array<{ no: number; warehouseId: string; materialId: string; materialNumber: string; qty: number }> }): Promise<void> {
    for (const l of a.lines) if (l.qty > 0) await writeDoc(mjPath(ctx.orgId, safeId(`QIN_${a.inspectionId}_${l.no}`)), mjEntry(l.materialId, l.warehouseId, l.materialNumber, 'INSPECTION_RELEASE', 0, a.inspectionId, ctx.uid, { balancesDelta: { quarantinedStock: -l.qty }, source: 'goods_inspection' }) as unknown as Fields, { exists: false });
}
export interface PostedLine { no: number; leId: string; costCenterId: string; glCode: string; type: string; warehouse: boolean; materialId: string; qty: number; value: number; docValue: number; split?: Array<{ ccId: string; pct: number }> }

/** The expense side of a posted direct line: the whole value on its cost center, or its shares when it was split. */
function splitParts(p: PostedLine, value: number, doc: number) {
    if (!p.split || p.split.length < 2) return [{ ccId: p.costCenterId, amount: value, docAmount: doc, pct: 100 }];
    const base = splitAmount(value, p.split), docs = splitAmount(doc, p.split);
    return base.map((x, i) => ({ ccId: x.ccId, amount: x.amount, docAmount: docs[i].amount, pct: p.split![i].pct })).filter((x) => x.amount !== 0);
}

/**
 * The verified cost center split of the corrective work order a purchase order line was bought for (maintenance
 * purchases only), when every share is in the posting legal entity; otherwise null (the line posts to its own cost center).
 */
async function lineWorkOrderSplit(orgId: string, l: Obj, leId: string, units: Map<string, Unit>) {
    const src = await maintenanceServiceProvenance(orgId, l, 0);
    if (!src) return null;
    const split = await workOrderSplit(orgId, str(src.workOrderId));
    return split && split.length > 0 && split.every((sh) => leOf(units, sh.ccId)?.id === leId) ? split : null;
}

/**
 * Reverses received quantities of one delivery: Dr GR/IR, Cr inventory (stock leaves the warehouse), the line account
 * or asset clearing, at the value they were received at. Stock must still be available in the warehouse.
 */
export async function reverseGoods(ctx: OrgContext, a: { po: Obj; poId: string; recNo: string; posted: PostedLine[]; rates: Record<string, number>; lines: Array<{ no: number; qty: number; fromQuarantine?: number }>; key: string; supplierReturn?: boolean }): Promise<{ journals: string[]; note: string }> {
    const units = await unitsOf(ctx.orgId);
    const journals: string[] = [];
    const notLive: string[] = [];
    const byLe = new Map<string, Array<{ p: PostedLine; qty: number; quarantine: number; l: Obj }>>();
    for (const g of a.lines) {
        const p = a.posted.find((x) => x.no === g.no);
        const l = objs(a.po.lines).find((x) => Number(x.no) === g.no);
        if (!p || !l) throw new HttpError(400, `Line ${g.no} is not on ${a.recNo}.`);
        byLe.set(p.leId, [...(byLe.get(p.leId) ?? []), { p, qty: g.qty, quarantine: Math.min(g.qty, g.fromQuarantine ?? 0), l }]);
    }
    for (const [leId, list] of byLe) {
        for (const it of list) {
            if (!it.p.warehouse) continue;
            const ph = await physicalOf(ctx.orgId, it.p.costCenterId, it.p.materialId);
            if (ph.available + 1e-9 < it.qty - it.quarantine) throw new HttpError(409, `Line ${it.p.no}: only ${ph.available} is available in warehouse ${units.get(it.p.costCenterId)?.code ?? it.p.costCenterId}; ${it.qty} cannot be reversed.`);
        }
        const state = await financeState(ctx.orgId, leId);
        if (state === 'blocked') throw new HttpError(409, `Finance for ${units.get(leId)?.code ?? leId} is blocked, so nothing can be reversed now.`);
        const mjFor = (it: { p: PostedLine; qty: number; quarantine: number; l: Obj }, i: number) => ({ id: safeId(`GRX_${a.key}_${it.p.no}_${i}`), data: mjEntry(it.p.materialId, it.p.costCenterId, str(it.l.itemCode), a.supplierReturn ? 'SUPPLIER_RETURN' : 'GOODS_RECEIPT_REVERSAL', -it.qty, a.poId, ctx.uid, { receiptNo: a.recNo, source: a.supplierReturn ? 'supplier_return' : 'receipt_adjustment', adjustmentId: a.key, ...(it.quarantine > 0 ? { balancesDelta: { physicalStock: -it.qty, quarantinedStock: -it.quarantine } } : {}) }) });
        if (state === 'not_live' || !a.rates[leId]) {
            for (const [i, it] of list.entries()) if (it.p.warehouse) await writeDoc(mjPath(ctx.orgId, mjFor(it, i).id), { ...mjFor(it, i).data, journalId: '', financeNote: 'Finance not live: not posted' } as unknown as Fields, { exists: false });
            notLive.push(units.get(leId)?.code ?? leId);
            continue;
        }
        const rate = a.rates[leId];
        const map = await mappingOf(ctx.orgId, leId);
        const groups: Record<string, { lines: PostLine[]; stock: StockMove[]; extra: Write[] }> = {};
        const add = (t: string) => (groups[t] ??= { lines: [], stock: [], extra: [] });
        for (const [i, it] of list.entries()) {
            const doc = postedShare(it.p, it.qty, Number(it.l.netUnitPrice) || 0);
            const value = round2(doc * rate);
            if (!(value > 0)) continue;
            const desc = `Reversal of ${a.recNo} line ${it.p.no}`.slice(0, 200);
            if (it.p.warehouse) {
                const g = add('GR_STOCK');
                const gl = roleAccount(map, 'INVENTORY', str(it.l.categoryCode), { event: 'GR_STOCK', costCenterId: it.p.costCenterId });
                g.lines.push({ side: 'D', glCode: roleAccount(map, 'GRIR', '', { event: 'GR_STOCK' }), ccId: it.p.costCenterId, amount: value, docAmount: doc, description: desc });
                g.lines.push({ side: 'C', glCode: gl, ccId: it.p.costCenterId, amount: value, docAmount: doc, description: desc, materialId: it.p.materialId, qty: -it.qty });
                const v = await stockValOf(ctx.orgId, it.p.costCenterId, it.p.materialId);
                g.stock.push({ warehouseId: it.p.costCenterId, materialId: it.p.materialId, materialNumber: str(it.l.itemCode), qty: -it.qty, value: -value, expectedUpdateTime: v.updateTime, glCode: gl } as StockMove);
                const m = mjFor(it, i);
                g.extra.push({ path: mjPath(ctx.orgId, m.id), exists: false, fields: m.data });
            } else if (it.p.type === 'asset') {
                const g = add('GR_ASSET');
                g.lines.push({ side: 'D', glCode: roleAccount(map, 'GRIR', '', { event: 'GR_ASSET' }), ccId: it.p.costCenterId, amount: value, docAmount: doc, description: desc });
                g.lines.push({ side: 'C', glCode: roleAccount(map, 'ASSET_CLEARING', '', { event: 'GR_ASSET', costCenterId: it.p.costCenterId }), ccId: it.p.costCenterId, amount: value, docAmount: doc, description: desc, qty: -it.qty });
            } else {
                const g = add('GR_DIRECT');
                g.lines.push({ side: 'D', glCode: roleAccount(map, 'GRIR', '', { event: 'GR_DIRECT' }), ccId: it.p.costCenterId, amount: value, docAmount: doc, description: desc });
                for (const part of splitParts(it.p, value, doc)) g.lines.push({ side: 'C', glCode: it.p.glCode || str(it.l.glCode), ccId: part.ccId, amount: part.amount, docAmount: part.docAmount, description: it.p.split ? `${desc} · ${part.pct}%`.slice(0, 200) : desc, ...(it.p.split ? {} : { qty: -it.qty }) });
            }
        }
        for (const [type, g] of Object.entries(groups)) {
            const p = await post(ctx, { leId, type: a.supplierReturn ? 'RTV' : type, docCurrency: str(a.po.currency), fxRate: rate, lines: g.lines, narrative: `${a.supplierReturn ? 'Return to supplier of' : 'Reversal of'} receipt ${a.recNo} on ${a.poId} (${a.key})`, source: { kind: a.supplierReturn ? 'supplier_return' : 'receipt_adjustment', id: a.key, ref: a.recNo, route: a.supplierReturn ? `organization_home/procurement_returns/${a.key}` : `organization_home/fin_ap/adjustments/${a.key}` }, trace: { poId: a.poId, receiptNo: a.recNo, adjustmentId: a.key }, sourceKey: `GRX_${a.key}_${leId}_${type}`, approvalRef: a.key, stock: g.stock, extra: g.extra });
            journals.push(p.id);
        }
    }
    return { journals, note: notLive.length ? `Finance is not live for ${notLive.join(', ')}: quantities were reversed, nothing was posted.` : '' };
}

/**
 * Moves what a delivery posted for non-stock lines to another cost center (same legal entity) and GL account:
 * Dr the new account and cost center, Cr the old ones (asset lines move asset clearing between cost centers).
 */
export async function repostGoods(ctx: OrgContext, a: { po: Obj; poId: string; recNo: string; posted: PostedLine[]; rates: Record<string, number>; changes: Array<{ no: number; qty: number; costCenterId: string; glCode: string }>; key: string }): Promise<{ journals: string[]; note: string }> {
    const units = await unitsOf(ctx.orgId);
    const journals: string[] = [];
    const byLe = new Map<string, Array<{ p: PostedLine; c: { no: number; qty: number; costCenterId: string; glCode: string }; l: Obj }>>();
    for (const c of a.changes) {
        const p = a.posted.find((x) => x.no === c.no);
        const l = objs(a.po.lines).find((x) => Number(x.no) === c.no);
        if (!p || !l) throw new HttpError(400, `Line ${c.no} is not on ${a.recNo}.`);
        if (p.warehouse) throw new HttpError(400, `Line ${c.no} is warehouse stock and posts to its warehouse.`);
        if (leOf(units, c.costCenterId)?.id !== p.leId) throw new HttpError(400, `Line ${c.no}: the cost center must stay in the same legal entity.`);
        byLe.set(p.leId, [...(byLe.get(p.leId) ?? []), { p, c, l }]);
    }
    for (const [leId, list] of byLe) {
        const state = await financeState(ctx.orgId, leId);
        if (state !== 'live' || !a.rates[leId]) continue;
        const rate = a.rates[leId];
        const map = await mappingOf(ctx.orgId, leId);
        const groups: Record<string, PostLine[]> = {};
        for (const it of list) {
            const doc = postedShare(it.p, it.c.qty, Number(it.l.netUnitPrice) || 0);
            const value = round2(doc * rate);
            if (!(value > 0)) continue;
            const desc = `${a.recNo} line ${it.p.no} re-posted`.slice(0, 200);
            if (it.p.type === 'asset') {
                const fromGl = roleAccount(map, 'ASSET_CLEARING', '', { event: 'GR_ASSET', costCenterId: it.p.costCenterId });
                const toGl = roleAccount(map, 'ASSET_CLEARING', '', { event: 'GR_ASSET', costCenterId: it.c.costCenterId });
                (groups.GR_ASSET ??= []).push({ side: 'D', glCode: toGl, ccId: it.c.costCenterId, amount: value, docAmount: doc, description: desc }, { side: 'C', glCode: fromGl, ccId: it.p.costCenterId, amount: value, docAmount: doc, description: desc });
            } else {
                // Re-posting moves the whole line to the new cost center: the original expense is credited as posted (by share when split).
                (groups.GR_DIRECT ??= []).push({ side: 'D', glCode: it.c.glCode, ccId: it.c.costCenterId, amount: value, docAmount: doc, description: desc }, ...splitParts(it.p, value, doc).map((part) => ({ side: 'C' as const, glCode: it.p.glCode || str(it.l.glCode), ccId: part.ccId, amount: part.amount, docAmount: part.docAmount, description: it.p.split ? `${desc} · ${part.pct}%`.slice(0, 200) : desc })));
            }
        }
        for (const [type, lines] of Object.entries(groups)) {
            const p = await post(ctx, { leId, type, docCurrency: str(a.po.currency), fxRate: rate, lines, narrative: `Re-posting of receipt ${a.recNo} on ${a.poId} (${a.key})`, source: { kind: 'receipt_adjustment', id: a.key, ref: a.recNo, route: `organization_home/fin_ap/adjustments/${a.key}` }, trace: { poId: a.poId, receiptNo: a.recNo, adjustmentId: a.key }, sourceKey: `GRP_${a.key}_${leId}_${type}`, approvalRef: a.key });
            journals.push(p.id);
        }
    }
    return { journals, note: '' };
}
