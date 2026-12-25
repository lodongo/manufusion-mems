import { HttpError, getDoc, isObj, listDocs, nowIso, str, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { commit, type Write } from './finCore';
import { askOf, reserve, type Ask } from './purchaseBudget';
import { isTest } from './testRecords';

// ---------------------------------------------------------------------------
// Going on with a purchase as a test.
//
// In test mode the organization super admin takes every step of a purchase alone, but only of a test purchase. A purchase that
// was started normally joins them here: the requirement and everything made from it become test documents together, in one
// write. Its budget is freed, supplier links stop working, and from then on nothing of it is posted, received into stock or
// sent to a supplier. It cannot be undone, so it is refused once an order is approved or a tender is published.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const KINDS = ['procurement_requirements', 'procurement_quotations', 'procurement_requisitions', 'procurement_orders'] as const;
const DEAD = ['cancelled', 'rejected', 'superseded'], OPEN_ORDER = ['draft', 'validated', 'pending_approval', 'returned'];
interface Part { kind: (typeof KINDS)[number]; doc: Doc }

/** Whether this person may turn this purchase into a test. */
export const testSwitch = (ctx: OrgContext, d: Obj) => ctx.testMode === true && !isTest(d) && ![...DEAD, 'unverified', 'converted'].includes(str(d.status)) && !(str(d.number).startsWith('PO') && !OPEN_ORDER.includes(str(d.status)));

/** The ids a document is tied to: its own, and those of the documents it was made from. */
const tiesOf = (p: Part) => [p.doc.id, ...[p.doc.data, ...objs(p.doc.data.lines)].flatMap((x) => [str(x.requirementId), str(x.quotationId), str(x.requisitionId)])].filter(Boolean);

async function chainOf(orgId: string, id: string): Promise<Part[]> {
    const all = (await Promise.all(KINDS.map(async (kind) => (await listDocs(`organizations/${orgId}/${kind}`)).map((doc): Part => ({ kind, doc }))))).flat().filter((p) => !DEAD.includes(str(p.doc.data.status)));
    const first = all.find((p) => p.doc.id === id);
    if (!first) throw new HttpError(404, 'Purchase not found.');
    const ids = new Set(tiesOf(first)), out = new Set<Part>([first]);
    for (let grew = true; grew; ) {
        grew = false;
        for (const p of all) if (!out.has(p) && tiesOf(p).some((x) => ids.has(x))) { out.add(p); tiesOf(p).forEach((x) => ids.add(x)); grew = true; }
    }
    return Array.from(out);
}
const linksOf = (d: Obj) => [...objs(d.invites).map((i) => str(i.linkId)).filter(Boolean).map((x) => `supplier_quote_links/${x}`), ...(str(o(d.priceCheck).linkId) ? [`supplier_desk_links/${str(o(d.priceCheck).linkId)}`] : [])];

export const testPurchaseRoutes = {
    // Without `confirm` it only says what would change.
    'POST /api/org/procurement/test/continue': [
        orgRoute('org.procurement.test.continue', 'PRC.case.view', async (ctx) => {
            if (ctx.testMode !== true) throw new HttpError(403, 'Only the organization super admin can do this, while test mode is on.');
            const id = str(ctx.body.id);
            if (!/^(REQ|QTN|RQ|PRQ|PO)[A-Z0-9-]{1,24}$/.test(id)) throw new HttpError(404, 'Purchase not found.');
            const chain = await chainOf(ctx.orgId, id), real = chain.filter((p) => !isTest(p.doc.data));
            if (!real.length) throw new HttpError(409, 'This is already a test purchase.');
            const placed = chain.find((p) => p.kind === 'procurement_orders' && !OPEN_ORDER.includes(str(p.doc.data.status)));
            if (placed) throw new HttpError(409, `${placed.doc.id} is already an approved order, so this purchase stays real. Start a new purchase to test the process.`);
            if (chain.some((p) => str(p.doc.data.amendOf))) throw new HttpError(409, 'This is a change to an approved order, so it stays real.');
            const tender = chain.find((p) => str(o(p.doc.data.tender).noticeId));
            if (tender) throw new HttpError(409, `${tender.doc.id} is a published tender that companies are answering. Cancel it first.`);
            const documents = real.map((p) => p.doc.id).sort(), suppliers = Array.from(new Set(real.flatMap((p) => objs(p.doc.data.invites).filter((i) => str(i.linkId)).map((i) => str(i.vendorName)))));
            const source = Array.from(new Set(real.filter((p) => p.kind === 'procurement_requirements').map((p) => str(p.doc.data.source)).filter((s) => s && s !== 'demand')));
            if (ctx.body.confirm !== true) return { documents, suppliers, planned: source.length > 0 };
            if (JSON.stringify(ctx.body.documents) !== JSON.stringify(documents)) throw new HttpError(409, 'This purchase changed in the meantime. Look at it again.');
            const at = nowIso(), byName = [str(ctx.me.data.firstName), str(ctx.me.data.lastName)].filter(Boolean).join(' ') || ctx.actor.email, writes: Write[] = [], freed: Ask[] = [];
            for (const p of real) {
                const d = p.doc.data;
                const next: Obj = { ...d, testRecord: true, testTo: ctx.actor.email, updatedAt: at, version: (Number(d.version) || 1) + 1, history: [...objs(d.history), { at, by: ctx.uid, byName, action: 'continued as a test purchase', note: '', from: str(d.status), to: str(d.status) }] };
                if (p.kind === 'procurement_quotations') {
                    next.invites = objs(d.invites).map((i) => ({ ...i, linkId: '', linkSentAt: '', linkSentTo: '' }));
                    if (isObj(d.priceCheck)) next.priceCheck = { ...d.priceCheck, linkId: '' };
                    for (const path of linksOf(d)) { const l = await getDoc(path); if (l?.updateTime) writes.push({ path, delete: true, updateTime: l.updateTime }); }
                }
                if (p.kind === 'procurement_requirements') {
                    next.budgetReserve = null;
                    freed.push(askOf(p.doc.id, next, [], str(ctx.org.data.currencyCode)));
                }
                writes.push({ path: `organizations/${ctx.orgId}/${p.kind}/${p.doc.id}`, fields: next as Write['fields'], updateTime: p.doc.updateTime });
            }
            // A test holds no budget: whatever was set aside is freed in the same write.
            writes.push(...(await reserve(ctx.orgId, freed, at)).writes);
            await commit(writes);
            ctx.testRecord = true;
            await record(ctx, 'org.procurement.test.continue', id, `Continued as a test purchase: ${documents.join(', ')}${suppliers.length ? `. Links withdrawn from ${suppliers.join(', ')}` : ''}`.slice(0, 400));
            return { ok: true, documents };
        }),
    ],
};
