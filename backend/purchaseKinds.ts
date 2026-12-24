import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute } from './guards';
import { record } from './org';
import { can, requireProcurement, requirementsPath } from './procurementSetup';
import { METHODS } from './procurementPolicy';
import { BUY_SOURCES, DEFAULT_BUY_TYPES, classOf, readBuyTypes, sourceOf, typeFor, type BuyType } from '../src/shared/purchaseKinds';

// ---------------------------------------------------------------------------
// The type, source and method of every purchase.
//
//   organizations/{org}/procurement_setup/purchase_types           the types of this organization, versioned
//
// Each order line carries where its need began (buySource), its type and how it was bought. The source is read from the
// requirement, so nobody can present an unplanned purchase as a planned one.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const path = (orgId: string) => `organizations/${orgId}/procurement_setup/purchase_types`;

export async function buyTypes(orgId: string): Promise<{ types: BuyType[]; version: number }> {
    const d = (await getDoc(path(orgId)))?.data;
    try { return d ? { types: readBuyTypes(d.types), version: Number(d.version) || 1 } : { types: DEFAULT_BUY_TYPES, version: 0 }; } catch { return { types: DEFAULT_BUY_TYPES, version: Number(d?.version) || 0 }; }
}
/** What goes on each line when a requirement becomes a requisition or an order. */
export async function stampOf(orgId: string, req: Obj | null | undefined, mode = '', source = ''): Promise<Obj> {
    const src = source || sourceOf(req), t = typeFor((await buyTypes(orgId)).types, src);
    return { buySource: src, buyTypeCode: t?.code ?? '', buyTypeLabel: t?.label ?? '', buyMethod: METHODS.find((m) => m.code === mode)?.label ?? mode };
}
/** Fills in what a line does not carry yet, from its requirement. Nothing is written. */
export async function withKinds(orgId: string, orders: Doc[]): Promise<Doc[]> {
    const lacks = (d: Obj) => !str(o(d.emergency).id) && objs(d.lines).some((l) => !str(l.buySource));
    if (!orders.some((d) => lacks(d.data))) return orders;
    const [reqs, t] = await Promise.all([listDocs(requirementsPath(orgId)), buyTypes(orgId)]), by = new Map(reqs.map((r) => [r.id, r.data]));
    return orders.map((d) => (!lacks(d.data) ? d : { ...d, data: { ...d.data, lines: objs(d.data.lines).map((l) => {
        if (str(l.buySource)) return l;
        const s = sourceOf(by.get(str(l.requirementId))), k = typeFor(t.types, s);
        return { ...l, buySource: s, buyTypeCode: k?.code ?? '', buyTypeLabel: k?.label ?? '' };
    }) } as Doc['data'] }));
}
const reasonOf = (b: Obj) => { const r = str(b.reason).replace(/\s+/g, ' ').trim(); if (r.length < 10 || r.length > 400) throw new HttpError(400, 'Give a reason of 10 to 400 characters.'); return r; };

export const purchaseKindRoutes = {
    'POST /api/org/procurement/types/get': [
        orgRoute('org.procurement.types.get', null, async (ctx) => {
            requireProcurement(ctx);
            const t = await buyTypes(ctx.orgId);
            return { ...t, sources: BUY_SOURCES, canManage: can(ctx, 'PRC.setup.manage') };
        }),
    ],
    'POST /api/org/procurement/types/save': [
        orgRoute('org.procurement.types.save', 'PRC.setup.manage', async (ctx) => {
            requireProcurement(ctx);
            const reason = reasonOf(ctx.body), before = await getDoc(path(ctx.orgId)), cur = await buyTypes(ctx.orgId);
            if (Number(ctx.body.expectedVersion) !== cur.version) throw new HttpError(409, 'Someone else changed the procurement types. Reload and apply your changes again.');
            let types: BuyType[];
            try { types = readBuyTypes(ctx.body.types); } catch (e) { throw new HttpError(400, e instanceof Error ? e.message : 'Check the procurement types.'); }
            // A code that was used stays in the list (switched off), so old orders keep their meaning.
            const gone = cur.types.filter((t) => !types.some((x) => x.code === t.code));
            if (gone.length) throw new HttpError(409, `Switch off ${gone.map((t) => t.label).join(', ')} instead of removing it, because orders may carry it.`);
            const version = cur.version + 1, data = { types: types as unknown as Obj[], version, updatedAt: nowIso(), updatedBy: ctx.uid };
            if (!(await writeDoc(path(ctx.orgId), data as Doc['data'], before ? { updateTime: before.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed the procurement types. Reload and apply your changes again.');
            await writeDoc(`${path(ctx.orgId)}/versions/${version}`, { ...data, reason } as Doc['data'], { exists: false });
            await record(ctx, 'org.procurement.types.save', 'Procurement types', `Version ${version}: ${types.filter((t) => t.active).map((t) => t.label).join(', ')}. Reason: ${reason}`.slice(0, 400));
            return { ok: true, version };
        }),
    ],
    // The buyer corrects the type while the order can still change. The source stays as MEMS recorded it.
    'POST /api/org/procurement/orders/classify': [
        orgRoute('org.procurement.orders.classify', 'PRC.po.manage', async (ctx) => {
            const { editable, loadPo, needOwner, ordersPath } = await import('./purchaseOrders');
            const reason = reasonOf(ctx.body), doc = await loadPo(ctx, str(ctx.body.id));
            needOwner(ctx, doc.data);
            if (!editable(doc.data)) throw new HttpError(409, 'The type can be changed only while the order is a draft.');
            const t = (await buyTypes(ctx.orgId)).types.find((x) => x.active && x.code === str(ctx.body.code));
            if (!t) throw new HttpError(400, 'Choose a procurement type from the list.');
            const was = classOf((await withKinds(ctx.orgId, [doc]))[0].data), at = nowIso(), byName = [str(ctx.me.data.firstName), str(ctx.me.data.lastName)].filter(Boolean).join(' ');
            const next = { ...doc.data, buyType: { code: t.code, label: t.label, by: ctx.uid, byName, at, reason }, rev: (Number(doc.data.rev) || 0) + 1, version: (Number(doc.data.version) || 1) + 1, updatedAt: at,
                history: [...objs(doc.data.history), { at, by: ctx.uid, byName, action: 'procurement type changed', note: `${was.typeLabel || 'Not set'} to ${t.label}. ${reason}`.slice(0, 380), from: str(doc.data.status), to: str(doc.data.status) }] };
            if (!(await writeDoc(`${ordersPath(ctx.orgId)}/${doc.id}`, next as Doc['data'], { updateTime: doc.updateTime }))) throw new HttpError(409, 'This order changed meanwhile. Open it again.');
            await record(ctx, 'org.procurement.order.classify', doc.id, `${was.typeLabel} to ${t.label} (source ${was.sourceLabel}). ${reason}`.slice(0, 400));
            return { ok: true };
        }),
    ],
};
