import { HttpError, getDoc, listDocs, nowIso, str, writeDoc, type Doc, type Obj } from './core';
import { orgRoute, type OrgContext } from './guards';
import { orgUsers, record } from './org';
import { materialIn, nextCounter, unitsOf, withLock } from './finCore';
import { goodsIssuePostingPreview, issueWarehouses, postGoodsIssue, type IssuePostingPreview } from './finOps';
import { changedAccounts, postingDifferences } from '../src/shared/issuePosting';
import { checkedSplit, splitCostCenters, workOrderSplit } from './maintenancePostingPlan';
import { maintenancePath, maintenancePermission } from './maintenanceAccess';
import { canAt, scopeOf } from './access';

/**
 * Stores Issue Voucher (SIV + 8 digits): the maintenance document stores issues materials against, as in SAP
 * (reservation -> goods issue to the order) and the stores requisition/issue voucher of MRO practice.
 *
 *   1. The planner or technician raises a voucher from the work order's ACTIVE reservations (one voucher per
 *      warehouse), naming who will collect the materials and when they are needed.
 *   2. Stores (INV.issue at that warehouse) issues the voucher, fully or in part. Each task group posts a normal goods
 *      issue (GI + 8 digits) with its journal, consuming the task reservation. The person collecting must not be
 *      the person issuing (maker-checker).
 *   3. The voucher is issued when every line is issued; it can be cancelled (nothing issued) or short-closed.
 *   Raising confirms the posting: the work order cost center, the expense GL account of every line and the amount at
 *   moving average, recomputed on the server. Stores re-check the GL accounts before issuing; if finance changed the
 *   account determination meanwhile, the planner re-confirms the posting first. The journal posts at issue.
 *
 * Quantities, reservations, warehouse rights, work-order status and stock availability are always validated on the
 * server. Every change is recorded in the audit trail.
 */

const ID = /^SIV\d{8}$/;
const WO_ID = /^WO\d{8}(?:_[1-9]\d{0,8})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISSUABLE = ['released', 'scheduled', 'in_progress'];
const OPEN = ['open', 'partial'];
const col = (orgId: string) => `organizations/${orgId}/stores_issue_vouchers`;
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? (v as unknown[]).filter((x): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x)) : []);
const round4 = (n: number) => Math.round(n * 10000) / 10000;
const nameOf = (u: Doc | null | undefined) => `${str(u?.data.firstName)} ${str(u?.data.lastName)}`.trim() || str(u?.data.email);
const oneLine = (v: unknown, max: number) => str(v).replace(/\s+/g, ' ').trim().slice(0, max);

export const STATUS_LABEL: Record<string, string> = {
    open: 'Waiting for stores',
    partial: 'Partly issued',
    issued: 'Issued',
    closed: 'Short-closed',
    cancelled: 'Cancelled',
};

async function loadWo(ctx: OrgContext, code: string): Promise<Doc> {
    if (!WO_ID.test(code)) throw new HttpError(400, 'Choose the work order.');
    const wo = await getDoc(`organizations/${ctx.orgId}/work_orders/${code}`);
    if (!wo) throw new HttpError(404, 'Work order not found.');
    return wo;
}

/** Quantity of each reservation already requested on vouchers that are still open (minus what they issued). */
async function openRequested(orgId: string, woCode: string): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    for (const v of await listDocs(col(orgId))) {
        if (str(v.data.workOrderId) !== woCode || !OPEN.includes(str(v.data.status))) continue;
        for (const l of objs(v.data.lines)) {
            const left = Math.max(0, (Number(l.qty) || 0) - (Number(l.issuedQty) || 0));
            out.set(str(l.reservationId), (out.get(str(l.reservationId)) ?? 0) + left);
        }
    }
    return out;
}

/** What can still be put on a voucher: active reservation quantity not yet on an open voucher. */
async function available(ctx: OrgContext, wo: Doc) {
    const reservations = (await listDocs(`organizations/${ctx.orgId}/inventory_reservations`)).filter(
        (r) => str(r.data.workOrderId) === wo.id && Number(r.data.qty) > 0,
    );
    const requested = await openRequested(ctx.orgId, wo.id);
    const tasks = objs(wo.data.assessmentTasks);
    const rows: Obj[] = [];
    for (const r of reservations) {
        const left = round4((Number(r.data.qty) || 0) - (requested.get(r.id) ?? 0));
        if (left <= 0) continue;
        const wh = str(r.data.warehouseId);
        const m = await materialIn(ctx.orgId, str(r.data.materialId), wh);
        const task = tasks.find((t) => str(t.id) === str(r.data.taskId));
        rows.push({
            reservationId: r.id,
            taskId: str(r.data.taskId),
            taskName: str(task?.description) || str(task?.name) || str(r.data.taskId),
            spareId: str(r.data.spareId),
            materialId: str(r.data.materialId),
            materialNumber: str(m?.data.materialNumber),
            materialName: str(m?.data.name),
            uom: str(m?.data.baseUom) || str(m?.data.uom) || 'EA',
            warehouseId: wh,
            reserved: Number(r.data.qty) || 0,
            qty: left,
        });
    }
    return rows;
}

/** Posting of voucher lines, keyed by reservation (raise) or voucher line number (issue). */
async function previewOf(ctx: OrgContext, wo: Doc, lines: Obj[], key: (l: Obj) => string): Promise<IssuePostingPreview> {
    return goodsIssuePostingPreview(ctx, wo, lines.map((l) => ({ key: key(l), warehouseId: str(l.warehouseId), materialId: str(l.materialId), taskId: str(l.taskId), qty: Number(l.qty) || 0 })));
}
const postingRecord = (p: IssuePostingPreview, ctx: OrgContext, by: 'user' | 'system') => ({
    finance: p.finance, currency: p.currency, costCenterId: p.costCenter.id, costCenterCode: p.costCenter.code, costCenterName: p.costCenter.name,
    total: p.total, confirmedAt: nowIso(), confirmedBy: ctx.uid, confirmedByName: by === 'system' ? 'System (from the executed break-in booking)' : nameOf(ctx.me),
});

function out(d: Obj, id: string, flags?: Obj) {
    const lines = objs(d.lines);
    return {
        id,
        number: str(d.number) || id,
        status: str(d.status),
        statusLabel: STATUS_LABEL[str(d.status)] ?? str(d.status),
        workOrderId: str(d.workOrderId),
        workOrderTitle: str(d.workOrderTitle),
        warehouseId: str(d.warehouseId),
        warehouseCode: str(d.warehouseCode),
        warehouseName: str(d.warehouseName),
        costCenterId: str(d.costCenterId),
        posting: d.posting ? { ...(d.posting as Obj) } : null,
        requiredDate: str(d.requiredDate),
        requestedByName: str(d.requestedByName),
        receivedBy: str(d.receivedBy),
        receivedByName: str(d.receivedByName),
        note: str(d.note),
        createdAt: str(d.createdAt),
        updatedAt: str(d.updatedAt),
        version: Number(d.version) || 0,
        items: lines.length,
        outstanding: round4(lines.reduce((s, l) => s + Math.max(0, (Number(l.qty) || 0) - (Number(l.issuedQty) || 0)), 0)),
        lines: lines.map((l) => ({
            no: Number(l.no), taskId: str(l.taskId), taskName: str(l.taskName), materialId: str(l.materialId),
            materialNumber: str(l.materialNumber), materialName: str(l.materialName), uom: str(l.uom),
            qty: Number(l.qty) || 0, issuedQty: Number(l.issuedQty) || 0,
            expenseGlCode: str(l.expenseGlCode), expenseGlName: str(l.expenseGlName), unitCost: Number(l.unitCost) || 0, value: Number(l.value) || 0,
        })),
        issues: objs(d.issues).map((x) => ({ goodsIssueId: str(x.goodsIssueId), journalId: str(x.journalId), taskId: str(x.taskId), at: str(x.at), byName: str(x.byName), amount: Number(x.amount) || 0 })),
        history: objs(d.history).map((h) => ({ at: str(h.at), byName: str(h.byName), action: str(h.action), note: str(h.note) })),
        ...(flags ? { can: flags } : {}),
    };
}

async function issueRights(ctx: OrgContext) {
    const units = await unitsOf(ctx.orgId);
    return { units, warehouses: new Set((await issueWarehouses(ctx, units)).map((w) => w.id)) };
}

async function canRaise(ctx: OrgContext, wo: Doc): Promise<boolean> {
    const path = maintenancePath(wo.data);
    const scope = await scopeOf(ctx);
    return canAt(ctx, 'MNT.WO.plan', path, scope) || canAt(ctx, 'MNT.WO.execute', path, scope);
}

async function flagsOf(ctx: OrgContext, d: Obj, whs: Set<string>, wo: Doc | null) {
    const open = OPEN.includes(str(d.status));
    const stores = whs.has(str(d.warehouseId));
    const raiser = str(d.requestedBy) === ctx.uid || (wo ? await canRaise(ctx, wo) : false);
    const anyIssued = objs(d.lines).some((l) => Number(l.issuedQty) > 0);
    const waitingForRelease=open&&!!wo&&!ISSUABLE.includes(str(wo.data.status));
    return { waitingForRelease,issue: open && stores && !!wo && !waitingForRelease, cancel: open && !anyIssued && (raiser || stores), close: str(d.status) === 'partial' && (raiser || stores) };
}

const historyOf = (d: Obj | undefined, ctx: OrgContext, action: string, note = '') => [
    ...objs(d?.history),
    { at: nowIso(), by: ctx.uid, byName: nameOf(ctx.me), action, note: note.slice(0, 300) },
].slice(-100);


async function getVoucher(ctx: OrgContext) {
    const id = str(ctx.body.id);
    if (!ID.test(id)) throw new HttpError(404, 'Voucher not found.');
    const doc = await getDoc(`${col(ctx.orgId)}/${id}`);
    if (!doc) throw new HttpError(404, 'Voucher not found.');
    const { warehouses } = await issueRights(ctx);
    const wo = await getDoc(`organizations/${ctx.orgId}/work_orders/${str(doc.data.workOrderId)}`);
    const mine = [str(doc.data.requestedBy), str(doc.data.receivedBy)].includes(ctx.uid);
    const scope = await scopeOf(ctx);
    const viewer = wo ? canAt(ctx, 'MNT.view', maintenancePath(wo.data), scope) : false;
    if (!mine && !viewer && !warehouses.has(str(doc.data.warehouseId))) throw new HttpError(404, 'Voucher not found.');
    const flags=await flagsOf(ctx, doc.data, warehouses, wo);
    const result=out(doc.data,doc.id,flags);
    // Authorized stores staff and work-order viewers see live financial quantity, not a stale voucher estimate.
    if(!wo||!OPEN.includes(str(doc.data.status)))return result;
    const remaining=objs(doc.data.lines).map(l=>({...l,materialId:str(l.materialId),materialNumber:str(l.materialNumber),no:Number(l.no),taskId:str(l.taskId),warehouseId:str(doc.data.warehouseId),qty:Math.max(0,round4((Number(l.qty)||0)-(Number(l.issuedQty)||0)))})).filter(l=>l.qty>0);
    const preview=await previewOf(ctx,wo,remaining,l=>String(l.no));
    const grouped=new Map<string,{materialId:string;required:number;valued:number}>();
    for(const l of preview.lines){if(l.valuedQty===undefined)continue;const key=l.materialId,old=grouped.get(key);grouped.set(key,{materialId:key,required:round4((old?.required||0)+l.qty),valued:l.valuedQty});}
    return {...result,valuationChecks:[...grouped.values()].map(x=>({...x,shortfall:Math.max(0,round4(x.required-x.valued)),materialNumber:str(remaining.find(l=>l.materialId===x.materialId)?.materialNumber)}))};
}

async function cancelVoucher(ctx: OrgContext) {
    const id = str(ctx.body.id);
    if (!ID.test(id)) throw new HttpError(404, 'Voucher not found.');
    const doc = await getDoc(`${col(ctx.orgId)}/${id}`);
    if (!doc) throw new HttpError(404, 'Voucher not found.');
    const reason = oneLine(ctx.body.reason, 300);
    if (reason.length < 10) throw new HttpError(400, 'Give a reason of at least 10 characters.');
    const { warehouses } = await issueRights(ctx);
    const wo = await getDoc(`organizations/${ctx.orgId}/work_orders/${str(doc.data.workOrderId)}`);
    const f = await flagsOf(ctx, doc.data, warehouses, wo);
    const close = str(ctx.body.mode) === 'close';
    if (close ? !f.close : !f.cancel) throw new HttpError(403, close ? 'Only a partly issued voucher can be short-closed, by its requester or stores.' : 'Only a voucher with nothing issued can be cancelled, by its requester or stores.');
    const at = nowIso();
    const ok = await writeDoc(`${col(ctx.orgId)}/${id}`, {
        ...doc.data, status: close ? 'closed' : 'cancelled', closeReason: reason, closedBy: ctx.uid, closedAt: at,
        updatedAt: at, version: (Number(doc.data.version) || 0) + 1,
        history: historyOf(doc.data, ctx, close ? 'Short-closed' : 'Cancelled', reason),
    }, { updateTime: doc.updateTime });
    if (!ok) throw new HttpError(409, 'This voucher changed. Reload and try again.');
    await record(ctx, close ? 'org.mnt.siv.close' : 'org.mnt.siv.cancel', id, reason);
    return { ok: true };
}

/**
 * Raise vouchers from the work order's active reservations: one voucher per warehouse. Used by the voucher route and
 * by an executed break-in booking (its spares were reserved and must be issued by stores against the sub-order).
 * The caller holds the maintenance operations lock.
 */
export async function raiseIssueVouchers(ctx: OrgContext, wo: Doc, input: Record<string, unknown>,fromReservation=false): Promise<{ ok: true; ids: string[] }> {
    await maintenancePermission(ctx, 'MNT.view', maintenancePath(wo.data));
    if (!await canRaise(ctx, wo)) throw new HttpError(403, 'MNT.WO.plan or MNT.WO.execute is required at this location to raise a stores issue voucher.');
    if (!ISSUABLE.includes(str(wo.data.status))&&!(fromReservation&&['planning','plan_ready'].includes(str(wo.data.status)))) throw new HttpError(409, 'Stores issue vouchers are raised for released, scheduled or in-progress work orders.');
    if (input.confirm !== true) throw new HttpError(400, 'Confirm the materials, quantities and the person collecting them.');
    const requiredDate = str(input.requiredDate);
    const today = nowIso().slice(0, 10);
    if (!DATE.test(requiredDate) || requiredDate < today) throw new HttpError(400, 'Enter the date the materials are needed (today or later).');
    const receivedBy = str(input.receivedBy);
    const receiver = /^[A-Za-z0-9_-]{4,128}$/.test(receivedBy) ? await getDoc(`users/${receivedBy}`) : null;
    if (!receiver || str(receiver.data.orgId) !== ctx.orgId || str(receiver.data.status) === 'disabled') throw new HttpError(400, 'Choose an active person of your organization to collect the materials.');
    const note = oneLine(input.note, 300);
    const rows = await available(ctx, wo);
    if (!rows.length) throw new HttpError(409, 'There is no reserved material left to request. Reserve the task spares first.');
    const picked = objs(input.lines);
    if (picked.length > 60) throw new HttpError(400, 'Request up to 60 lines at a time.');
    const wanted = picked.length
        ? picked.map((p) => {
            const row = rows.find((r) => str(r.reservationId) === str(p.reservationId));
            if (!row) throw new HttpError(409, 'A selected line is no longer reserved or is already on an open voucher. Reload and try again.');
            const qty = Number(p.qty);
            if (!(qty > 0) || qty > (Number(row.qty) || 0) + 1e-9) throw new HttpError(400, `${str(row.materialNumber) || 'A line'}: request between 0 and ${Number(row.qty)} ${str(row.uom)}.`);
            return { ...row, qty: round4(qty) } as Obj;
        })
        : rows;
    if (new Set(wanted.map((w) => str(w.reservationId))).size !== wanted.length) throw new HttpError(400, 'A line is listed twice.');
    // The posting is confirmed by the person raising (internal callers confirm a booking already approved).
    const preview = await previewOf(ctx, wo, wanted, (l) => str(l.reservationId));
    if (preview.finance === 'live' && preview.problems.length) throw new HttpError(409, preview.problems.slice(0, 3).join(' '));
    const system = input.systemConfirm === true;
    if (!system) {
        const diff = postingDifferences(input.posting, { ...preview, lines: preview.lines.map((l) => ({ key: l.key, expenseGlCode: l.expenseGlCode, value: l.value })) });
        if (diff.length) throw new HttpError(409, 'Review the posting again: ' + diff.slice(0, 3).join(' '));
    }
    const posted = new Map(preview.lines.map((l) => [l.key, l]));
    // Cost center split (GL never splits): as confirmed, else the work order's verified planning split, else 100%.
    const woCc = str(wo.data.costCenterId);
    const split = await checkedSplit(ctx.orgId, woCc, input.split ?? (await workOrderSplit(ctx.orgId, wo.id)) ?? undefined);
    const ccNames = new Map((await splitCostCenters(ctx.orgId, woCc)).map((c) => [c.id, c]));
    const splitRecord = split.map((x) => ({ ccId: x.ccId, pct: x.pct, code: ccNames.get(x.ccId)?.code ?? '', name: ccNames.get(x.ccId)?.name ?? '' }));
    const units = await unitsOf(ctx.orgId);
    const byWarehouse = new Map<string, Obj[]>();
    for (const w of wanted) byWarehouse.set(str(w.warehouseId), [...(byWarehouse.get(str(w.warehouseId)) ?? []), w]);
    const ids: string[] = [];
    const at = nowIso();
    for (const [wh, list] of byWarehouse) {
        const n = await nextCounter(ctx.orgId, 'stores_issue_vouchers', 'seq');
        const id = `SIV${String(n).padStart(8, '0')}`;
        const unit = units.get(wh);
        const data: Obj = {
            number: id, status: 'open', fromReservation, workOrderId: wo.id, workOrderTitle: str(wo.data.title),
            costCenterId: str(wo.data.costCenterId), warehouseId: wh, warehouseCode: unit?.code ?? '', warehouseName: unit?.name ?? '',
            requiredDate, note, requestedBy: ctx.uid, requestedByName: nameOf(ctx.me),
            receivedBy, receivedByName: nameOf(receiver),
            posting: { ...postingRecord(preview, ctx, system ? 'system' : 'user'), ...(fromReservation?{confirmedByName:'Work order reservation · '+nameOf(ctx.me)}:{}),split: splitRecord, total: Math.round(list.reduce((n, l) => n + (posted.get(str(l.reservationId))?.value ?? 0), 0) * 100) / 100 },
            lines: list.map((l, i) => ({ ...(() => { const p = posted.get(str(l.reservationId)); return { expenseGlCode: p?.expenseGlCode ?? '', expenseGlName: p?.expenseGlName ?? '', unitCost: p?.unitCost ?? 0, value: p?.value ?? 0 }; })(), no: (i + 1) * 10, reservationId: str(l.reservationId), taskId: str(l.taskId), taskName: str(l.taskName), spareId: str(l.spareId), materialId: str(l.materialId), materialNumber: str(l.materialNumber), materialName: str(l.materialName), uom: str(l.uom), qty: Number(l.qty), issuedQty: 0 })),
            issues: [], issueSeq: 0, createdAt: at, updatedAt: at, version: 1,
            history: historyOf(undefined, ctx, 'Raised', note),
        };
        if (!await writeDoc(`${col(ctx.orgId)}/${id}`, data, { exists: false })) throw new HttpError(409, 'That voucher number is already in use. Please try again.');
        const total = (data.posting as Obj).total;
        await record(ctx, 'org.mnt.siv.create', id, `${wo.id}: ${list.length} line(s) from ${unit?.code ?? wh}, collected by ${nameOf(receiver)}, needed ${requiredDate} · posting confirmed: cost center ${preview.costCenter.code}, ${preview.finance === 'live' ? `${preview.currency} ${total}` : 'finance not live'}`.slice(0, 400));
        ids.push(id);
    }
    return { ok: true, ids };
}

// This runs inside the same organization lock as the reservation. Only the
// balance not already requested can produce a new voucher.
export async function slipForReservation(ctx:OrgContext,wo:Doc,key:string,collector:string,day:string){
    const line=(await available(ctx,wo)).find(l=>l.reservationId===key);
    if(!line)return (await listDocs(col(ctx.orgId))).filter(v=>v.data.workOrderId===wo.id&&OPEN.includes(str(v.data.status))&&objs(v.data.lines).some(l=>l.reservationId===key)).map(v=>v.id);
    const today=nowIso().slice(0,10);
    const input={confirm:true,systemConfirm:true,requiredDate:DATE.test(day)&&day>today?day:today,
        receivedBy:collector||ctx.uid,note:'Reserved for '+wo.id+'. Stores must confirm physical handover.',
        lines:[{reservationId:key,qty:line.qty}]};
    return (await raiseIssueVouchers(ctx,wo,input,true)).ids;
}

// A planner may change the GL or split between reservation and release. Use
// the same approved plan on open, untouched slips. Never rewrite issued lines.
export async function refreshPlannedSlips(ctx:OrgContext,wo:Doc,plan:Obj){
    const pending=(await listDocs(col(ctx.orgId))).filter(v=>v.data.workOrderId===wo.id&&v.data.fromReservation===true&&v.data.status==='open'&&!objs(v.data.lines).some(l=>Number(l.issuedQty)>0));
    for(const v of pending){
        const lines=objs(v.data.lines);
        const next=lines.map(l=>{
            const selected=objs(plan.spares).find(s=>s.taskId===l.taskId&&s.materialId===l.materialId&&s.warehouseId===v.data.warehouseId);
            return selected?{...l,expenseGlCode:str(selected.glCode),expenseGlName:str(selected.glName)}:l;
        });
        const posting={...(v.data.posting as Obj),split:plan.split,confirmedBy:ctx.uid,confirmedAt:plan.verifiedAt,confirmedByName:nameOf(ctx.me)};
        if(!await writeDoc(col(ctx.orgId)+'/'+v.id,{...v.data,posting,lines:next,updatedAt:nowIso(),version:Number(v.data.version)+1,
            history:historyOf(v.data,ctx,'Work order posting verified',next.map(l=>str(l.expenseGlCode)).join(', '))},{updateTime:v.updateTime}))
            throw new HttpError(409,'Issue slip changed during verification. Reopen the posting and verify again.');
    }
}
export const storesIssueVoucherRoutes = {
    /** Lines that can still go on a voucher for a work order, and the vouchers already raised. */
    'POST /api/org/mnt/siv/for-wo': [
        orgRoute('org.mnt.siv.for_wo', 'MNT.view', async (ctx) => {
            const wo = await loadWo(ctx, str(ctx.body.code));
            await maintenancePermission(ctx, 'MNT.view', maintenancePath(wo.data));
            const { units, warehouses } = await issueRights(ctx);
            const vouchers = (await listDocs(col(ctx.orgId))).filter((v) => str(v.data.workOrderId) === wo.id).sort((a, b) => b.id.localeCompare(a.id));
            const raise = ISSUABLE.includes(str(wo.data.status)) && await canRaise(ctx, wo);
            const lines = raise ? await available(ctx, wo) : [];
            const people = raise ? (await orgUsers(ctx.orgId)).filter((u) => str(u.data.status) !== 'disabled').map((u) => ({ uid: u.id, name: nameOf(u) })).sort((a, b) => a.name.localeCompare(b.name)) : [];
            return {
                people,
                workOrderStatus: str(wo.data.status),
                canRaise: raise,
                available: lines.map((l) => ({ ...l, warehouseCode: units.get(str(l.warehouseId))?.code ?? '' })),
                vouchers: await Promise.all(vouchers.map(async (v) => out(v.data, v.id, await flagsOf(ctx, v.data, warehouses, wo)))),
            };
        }),
    ],

    /** Raise vouchers from the work order's reservations: one voucher per warehouse. */
    'POST /api/org/mnt/siv/create': [
        orgRoute('org.mnt.siv.create', 'MNT.view', async (ctx) => withLock(ctx.orgId, 'maintenance_operations', async () => {
            const wo = await loadWo(ctx, str(ctx.body.code));
            return raiseIssueVouchers(ctx, wo, { ...ctx.body, systemConfirm: false });
        })),
    ],

    /** The posting a voucher would confirm: cost center, expense GL account per line and amount (nothing is written). */
    'POST /api/org/mnt/siv/posting-preview': [
        orgRoute('org.mnt.siv.posting_preview', 'MNT.view', async (ctx) => {
            const wo = await loadWo(ctx, str(ctx.body.code));
            await maintenancePermission(ctx, 'MNT.view', maintenancePath(wo.data));
            if (!await canRaise(ctx, wo)) throw new HttpError(403, 'MNT.WO.plan or MNT.WO.execute is required at this location.');
            const rows = await available(ctx, wo), picked = objs(ctx.body.lines).slice(0, 60);
            const lines = picked.map((p) => { const r = rows.find((x) => str(x.reservationId) === str(p.reservationId)); return r ? { ...r, qty: Number(p.qty) > 0 ? round4(Number(p.qty)) : Number(r.qty) } : null; }).filter((x) => x !== null) as Obj[];
            const woCc = str(wo.data.costCenterId);
            return { ...(await previewOf(ctx, wo, lines, (l) => str(l.reservationId))), split: (await workOrderSplit(ctx.orgId, wo.id)) ?? [{ ccId: woCc, pct: 100 }], costCenters: await splitCostCenters(ctx.orgId, woCc) };
        }),
    ],

    /** Re-confirm the posting of an open voucher after finance changed the account determination or prices moved. */
    'POST /api/org/mnt/siv/reconfirm': [
        orgRoute('org.mnt.siv.reconfirm', 'MNT.view', (ctx) => withLock(ctx.orgId, 'maintenance_operations', async () => {
            const id = str(ctx.body.id);
            if (!ID.test(id)) throw new HttpError(404, 'Voucher not found.');
            const doc = await getDoc(`${col(ctx.orgId)}/${id}`);
            if (!doc) throw new HttpError(404, 'Voucher not found.');
            const wo = await loadWo(ctx, str(doc.data.workOrderId));
            if (!await canRaise(ctx, wo)) throw new HttpError(403, 'MNT.WO.plan or MNT.WO.execute is required at this location.');
            if (!OPEN.includes(str(doc.data.status))) throw new HttpError(409, 'Only an open voucher can be re-confirmed.');
            if (Number(ctx.body.expectedVersion) !== (Number(doc.data.version) || 0)) throw new HttpError(409, 'This voucher changed since you opened it. Reload and try again.');
            const lines = objs(doc.data.lines).map((l) => ({ ...l, warehouseId: str(doc.data.warehouseId), qty: Math.max(0, (Number(l.qty) || 0) - (Number(l.issuedQty) || 0)) })).filter((l) => l.qty > 0);
            const preview = await previewOf(ctx, wo, lines, (l) => String(l.no));
            if (preview.finance === 'live' && preview.problems.length) throw new HttpError(409, preview.problems.slice(0, 3).join(' '));
            const diff = postingDifferences(ctx.body.posting, { ...preview, lines: preview.lines.map((l) => ({ key: l.key, expenseGlCode: l.expenseGlCode, value: l.value })) });
            if (diff.length) throw new HttpError(409, 'Review the posting again: ' + diff.slice(0, 3).join(' '));
            const by = new Map(preview.lines.map((l) => [l.key, l]));
            const at = nowIso();
            const ok = await writeDoc(`${col(ctx.orgId)}/${id}`, {
                ...doc.data, posting: { ...postingRecord(preview, ctx, 'user'), split: objs(((doc.data.posting && typeof doc.data.posting === 'object') ? (doc.data.posting as Obj) : {}).split) }, updatedAt: at, version: (Number(doc.data.version) || 0) + 1,
                lines: objs(doc.data.lines).map((l) => { const p = by.get(String(l.no)); return p ? { ...l, expenseGlCode: p.expenseGlCode, expenseGlName: p.expenseGlName, unitCost: p.unitCost, value: p.value } : l; }),
                history: historyOf(doc.data, ctx, 'Posting re-confirmed', `${preview.costCenter.code} · ${preview.currency} ${preview.total}`),
            }, { updateTime: doc.updateTime });
            if (!ok) throw new HttpError(409, 'The voucher changed meanwhile. Reload and try again.');
            await record(ctx, 'org.mnt.siv.reconfirm', id, `Posting re-confirmed: ${preview.costCenter.code} · ${preview.currency} ${preview.total}`);
            return { ok: true };
        })),
    ],

    /** Preview for re-confirmation of an open voucher's remaining lines. */
    'POST /api/org/mnt/siv/reconfirm-preview': [
        orgRoute('org.mnt.siv.reconfirm_preview', 'MNT.view', async (ctx) => {
            const doc = ID.test(str(ctx.body.id)) ? await getDoc(`${col(ctx.orgId)}/${str(ctx.body.id)}`) : null;
            if (!doc) throw new HttpError(404, 'Voucher not found.');
            const wo = await loadWo(ctx, str(doc.data.workOrderId));
            if (!await canRaise(ctx, wo)) throw new HttpError(403, 'MNT.WO.plan or MNT.WO.execute is required at this location.');
            const lines = objs(doc.data.lines).map((l) => ({ ...l, warehouseId: str(doc.data.warehouseId), qty: Math.max(0, (Number(l.qty) || 0) - (Number(l.issuedQty) || 0)) })).filter((l) => l.qty > 0);
            return previewOf(ctx, wo, lines, (l) => String(l.no));
        }),
    ],

    /** Stores queue: open vouchers of the warehouses this person may issue from (and their own). */
    'POST /api/org/mnt/siv/list': [
        orgRoute('org.mnt.siv.list', 'INV.issue', async (ctx) => {
            const { warehouses } = await issueRights(ctx);
            const view = str(ctx.body.view) || 'open';
            if (!['open', 'all'].includes(view)) throw new HttpError(400, 'Choose a view.');
            const docs = (await listDocs(col(ctx.orgId))).filter((v) =>
                warehouses.has(str(v.data.warehouseId)) || str(v.data.requestedBy) === ctx.uid || str(v.data.receivedBy) === ctx.uid);
            const rows = docs.filter((v) => view === 'all' || OPEN.includes(str(v.data.status))).sort((a, b) => str(a.data.requiredDate).localeCompare(str(b.data.requiredDate)) || a.id.localeCompare(b.id));
            return {
                rows: rows.slice(0, 2000).map((v) => { const o = out(v.data, v.id); return { ...o, lines: undefined, history: undefined, issues: undefined, canIssue: OPEN.includes(o.status) && warehouses.has(o.warehouseId) }; }),
                counts: { open: docs.filter((v) => OPEN.includes(str(v.data.status))).length, all: docs.length },
                canIssueAnywhere: warehouses.size > 0,
            };
        }),
    ],

    /** Open a voucher from the work order (maintenance) or from the stores queue (INV.issue). */
    'POST /api/org/mnt/siv/get': [orgRoute('org.mnt.siv.get', 'MNT.view', (ctx) => getVoucher(ctx))],
    'POST /api/org/mnt/siv/stores/get': [orgRoute('org.mnt.siv.stores.get', 'INV.issue', (ctx) => getVoucher(ctx))],

    /** Stores issues the voucher (all or part). Each task group posts a goods issue against its reservation. */
    'POST /api/org/mnt/siv/issue': [
        orgRoute('org.mnt.siv.issue', 'INV.issue', async (ctx) => withLock(ctx.orgId, 'maintenance_operations', () => withLock(ctx.orgId, 'inventory_movements', async () => {
            const id = str(ctx.body.id);
            if (!ID.test(id)) throw new HttpError(404, 'Voucher not found.');
            const doc = await getDoc(`${col(ctx.orgId)}/${id}`);
            if (!doc) throw new HttpError(404, 'Voucher not found.');
            const d = doc.data;
            if (Number(ctx.body.expectedVersion) !== (Number(d.version) || 0)) throw new HttpError(409, 'This voucher changed since you opened it. Reload and try again.');
            const { warehouses } = await issueRights(ctx);
            if (!warehouses.has(str(d.warehouseId))) throw new HttpError(403, 'You cannot issue from this warehouse (INV.issue).');
            if (!OPEN.includes(str(d.status))) throw new HttpError(409, 'This voucher is not waiting for stores.');
            const issueOrder=await loadWo(ctx,str(d.workOrderId));
            if(!ISSUABLE.includes(str(issueOrder.data.status)))throw new HttpError(409,'Wait for work order release before handing over stock.');
            if(d.fromReservation===true){
                const plan=issueOrder.data.postingPlan as Obj|undefined;
                if(plan?.verifiedAt&&str((d.posting as Obj)?.confirmedAt)<str(plan.verifiedAt)&&JSON.stringify(objs(plan.split).map(s=>[s.ccId,s.pct]))!==JSON.stringify(objs((d.posting as Obj)?.split).map(s=>[s.ccId,s.pct])))
                    throw new HttpError(409,'Cost centers changed. Review the work order posting again.');
            }
            if (ctx.body.acknowledge !== true) throw new HttpError(400, 'Confirm that the quantities were physically handed over to the person collecting them.');
            const note = oneLine(ctx.body.note, 300);
            const given = objs(ctx.body.lines).map((l) => ({ no: Number(l.no), qty: Number(l.qty) })).filter((l) => l.qty > 0);
            if (!given.length) throw new HttpError(400, 'Enter the quantity issued on at least one line.');
            const lines = objs(d.lines).map((l) => ({ ...l }));
            const groups = new Map<string, Map<string, number>>();
            for (const g of given) {
                const l = lines.find((x) => Number(x.no) === g.no);
                if (!l) throw new HttpError(400, 'A line does not exist on this voucher.');
                const left = round4((Number(l.qty) || 0) - (Number(l.issuedQty) || 0));
                if (g.qty > left + 1e-9) throw new HttpError(400, `Line ${g.no}: only ${left} ${str(l.uom)} is still to be issued.`);
                const task = groups.get(str(l.taskId)) ?? new Map<string, number>();
                task.set(str(l.materialId), round4((task.get(str(l.materialId)) ?? 0) + g.qty));
                groups.set(str(l.taskId), task);
            }
            // The confirmed posting still holds: the GL accounts finance determines now must be the ones confirmed.
            if (d.posting && str((d.posting as Obj).finance) === 'live') {
                const wo = await loadWo(ctx, str(d.workOrderId));
                const issuing = given.map((g) => { const l = lines.find((x) => Number(x.no) === g.no)!; return { ...l, warehouseId: str(d.warehouseId), qty: g.qty }; });
                const now = await previewOf(ctx, wo, issuing, (l) => String(l.no));
                const changed = changedAccounts(lines.map((l) => ({ key: String(l.no), expenseGlCode: str(l.expenseGlCode) })), now.lines);
                if (changed.length) throw new HttpError(409, `The GL account changed since the posting was confirmed (${changed.slice(0, 3).join('; ')}). The planner must re-confirm the voucher posting before stores issue it.`);
                if (now.costCenter.id !== str((d.posting as Obj).costCenterId)) throw new HttpError(409, 'The work order cost center changed since the posting was confirmed. The planner must re-confirm the voucher posting.');
            }
            let seq = Number(d.issueSeq) || 0;
            const issues = objs(d.issues);
            const at = nowIso();
            for (const [taskId, materials] of groups) {
                seq += 1;
                const confirmedSplit = objs(((d.posting && typeof d.posting === 'object') ? (d.posting as Obj) : {}).split).map((x) => ({ ccId: str(x.ccId), pct: Number(x.pct) }));
                const posted = await postGoodsIssue(ctx, {
                    ...(confirmedSplit.length ? { ccSplit: confirmedSplit } : {}),
                    warehouseId: str(d.warehouseId), workOrderId: str(d.workOrderId), taskId,
                    receivedBy: str(d.receivedBy), ref: `${id}-${seq}`, note: note || `Stores issue voucher ${id}`,
                    lines: [...materials].map(([materialId, qty]) => ({ materialId, qty })), acknowledge: true,
                });
                if (posted.reused) {
                    // A retry after an interrupted issue: the earlier goods issue stands only if it matches exactly.
                    const gi = await getDoc(`organizations/${ctx.orgId}/goods_issues/${posted.id}`);
                    const same = gi && objs(gi.data.lines).length === materials.size && objs(gi.data.lines).every((x) => Math.abs((materials.get(str(x.materialId)) ?? -1) - (Number(x.qty) || 0)) < 1e-9);
                    if (!same) throw new HttpError(409, `An earlier attempt already posted ${posted.id} for this voucher with different quantities. Reload the voucher and issue the remainder.`);
                }
                const gi = await getDoc(`organizations/${ctx.orgId}/goods_issues/${posted.id}`);
                issues.push({ goodsIssueId: posted.id, journalId: posted.journalId, taskId, at, by: ctx.uid, byName: nameOf(ctx.me), amount: Number(gi?.data.total) || 0, lines: [...materials].map(([materialId, qty]) => ({ materialId, qty })) });
            }
            for (const g of given) {
                const l = lines.find((x) => Number(x.no) === g.no)!;
                l.issuedQty = round4((Number(l.issuedQty) || 0) + g.qty);
            }
            const done = lines.every((l) => (Number(l.issuedQty) || 0) >= (Number(l.qty) || 0) - 1e-9);
            const status = done ? 'issued' : 'partial';
            const ok = await writeDoc(`${col(ctx.orgId)}/${id}`, {
                ...d, lines, issues, issueSeq: seq, status, updatedAt: at, version: (Number(d.version) || 0) + 1,
                ...(done ? { issuedAt: at } : {}), lastIssuedBy: ctx.uid,
                history: historyOf(d, ctx, done ? 'Issued in full' : 'Issued in part', issues.slice(-groups.size).map((x) => str(x.goodsIssueId)).join(', ')),
            }, { updateTime: doc.updateTime });
            if (!ok) throw new HttpError(409, 'The voucher changed while it was being issued. Reload it: the goods issues already posted are kept and will not be repeated.');
            await record(ctx, 'org.mnt.siv.issue', id, `${status === 'issued' ? 'Issued in full' : 'Issued in part'}: ${issues.slice(-groups.size).map((x) => `${str(x.goodsIssueId)}${str(x.journalId) ? ' journal ' + str(x.journalId) : ''}`).join(', ')} to ${str(d.receivedByName)}`.slice(0, 400));
            return { ok: true, status, goodsIssues: issues.slice(-groups.size).map((x) => str(x.goodsIssueId)) };
        }))),
    ],

    /** Cancel (nothing issued yet) or short-close (the rest is no longer needed): requester side or stores side. */
    'POST /api/org/mnt/siv/cancel': [orgRoute('org.mnt.siv.cancel', 'MNT.view', (ctx) => withLock(ctx.orgId, 'maintenance_operations', () => cancelVoucher(ctx)))],
    'POST /api/org/mnt/siv/stores/cancel': [orgRoute('org.mnt.siv.stores.cancel', 'INV.issue', (ctx) => withLock(ctx.orgId, 'maintenance_operations', () => cancelVoucher(ctx)))],
};
