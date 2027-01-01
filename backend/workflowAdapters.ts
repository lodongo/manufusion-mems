// ---------------------------------------------------------------------------
// One adapter per workflow that waits on an employee. Each says which records are live, what the current step is (its
// key changes whenever the step changes or comes round again) and who must act, using the module's OWN rule for that
// step (exported from the module, evaluated for each employee's real access), so the action reaches exactly the people
// the module would let act. Modules are imported when used, so this file adds no load-order cycle.
// ---------------------------------------------------------------------------
import { createHash } from 'node:crypto';
import { getDoc, isObj, listDocs, str } from './core';
import type { Adapter, Env, Person, Stage } from './workflowActions';
import type { Candidate } from './workflowActionsCore';

type Obj = Record<string, unknown>;
const root = (o: string) => `organizations/${o}`;
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const short = (v: string) => createHash('sha256').update(v).digest('hex').slice(0, 10);
const money = (d: Obj, k = 'amount') => (Number(o(d.approval)[k] ?? d[k]) ? `${str(d.currency) || ''} ${Number(o(d.approval)[k] ?? d[k]).toLocaleString('en-US', { maximumFractionDigits: 2 })}`.trim() : '');
const pendingStep = (steps: unknown) => objs(steps).find((s) => str(s.status) === 'pending') ?? null;
const approvedBy = (steps: unknown) => objs(steps).filter((s) => str(s.status) === 'approved').map((s) => str(s.by));
const lastBy = (d: Obj) => {
    const h = objs(d.history);
    const pick = h.length ? (str(h[0].at) > str(h[h.length - 1].at) ? h[0] : h[h.length - 1]) : {};
    return str(pick.byName) || str(d.updatedByName) || str(d.decidedByName) || '';
};
const only = (env: Env, ...uids: string[]) => async () => env.uids(...uids.filter(Boolean));
const rule = (env: Env, fn: (p: Person) => boolean | Promise<boolean>) => () => env.who(fn);
const stage = (key: string, label: string, eligible: () => Promise<Candidate[]>, extra: Partial<Stage> = {}): Stage => ({ key, label, eligible, ...extra });

// ----- Procurement -----

const requirements: Adapter = {
    key: 'prc.requirement', module: 'Procurement', label: 'Purchase requirement',
    collection: (org) => `${root(org)}/procurement_requirements`, statuses: ['pending_approval', 'returned_user', 'approved'],
    routes: /^org\.(procurement\.req|procurement\.requirements|inventory\.requirements|mnt\.)/,
    link: 'purchase_requirements', linkLabel: 'Procurement › Purchase requirements',
    ref: (id) => id, title: (id, d) => `Purchase requirement ${id}${str(d.title) ? ` · ${str(d.title)}` : ''}`,
    by: lastBy,
    async stage(env, id, d) {
        const { flags, storesGate } = await import('./purchaseRequirements');
        const { can } = await import('./procurementSetup');
        const s = str(d.status);
        const lines = objs(d.lines).length;
        const details = [{ label: 'Requester', value: str(d.requesterName) }, { label: 'Items', value: String(lines) }];
        if (s === 'pending_approval') return stage(`approve|${str(d.submittedAt)}`, `Approve as ${str(d.approverTitle) || 'immediate manager'}`, rule(env, (p) => flags(p.ctx, d).approve), { details });
        if (s === 'returned_user') return stage(`returned|${short(str(d.returnReason))}|${str(d.updatedAt).slice(0, 10)}`, 'Revise the returned requirement and submit it again', only(env, str(d.requesterUid)), { details: [...details, { label: 'Reason', value: str(d.returnReason) }] });
        if (s === 'approved' && storesGate(d)) return stage(`stores|${str(d.approvedAt) || str(d.submittedAt)}`, 'Stores release: check stock and pipeline', rule(env, (p) => can(p.ctx, 'INV.req.release') && p.uid !== str(d.requesterUid)), { details, link: 'inventory_requirements', linkLabel: 'Inventory › Requirements' });
        if (s === 'approved') return stage(`acknowledge|${str(d.approvedAt) || str(d.submittedAt)}`, 'Acknowledge for sourcing (procurement desk)', rule(env, (p) => flags(p.ctx, d).acknowledge), { details });
        return null;
    },
};

/** A purchase waits for an account only Finance can set. Finance sees the category and cost center, not the private draft. */
const requirementAccounts: Adapter = {
    key: 'prc.requirement_account', module: 'Finance', label: 'Account for a purchase',
    collection: (org) => `${root(org)}/procurement_requirements`, statuses: ['draft', 'returned_user'],
    routes: /^org\.(procurement\.req|fin\.(mapping|cc|requests?|approvals?))/,
    link: 'fin_gl/mapping', linkLabel: 'Finance › GL accounts › Mapping',
    ref: (id) => id, title: (id) => `GL account needed for ${id}`, by: lastBy,
    async stage(env, id, d) {
        const waiting = objs(d.lines).filter((l) => !str(l.glCode) && !o(l.maintenanceSource).woCode && l.glResolutionRequired !== true);
        if (!waiting.length) return null;
        const { adviseAccount } = await import('./accountAdvice');
        const left: Obj[] = [];
        for (const l of waiting) { const a = await adviseAccount(env.orgId, { costCenterId: str(l.costCenterId), categoryCode: str(l.categoryCode), type: str(l.type) }).catch(() => null); if (!a?.code && !a?.open) left.push(l); }
        if (!left.length) return stage(`ready|${waiting.map((l) => str(l.no)).join(',')}`, 'The GL account is open. Complete and submit the requirement', only(env, str(d.requesterUid)), { link: 'purchase_requirements', linkLabel: 'Procurement › Purchase requirements' });
        const of = (l: Obj) => `${str(l.categoryName)} on ${str(l.costCenterCode)} ${str(l.costCenterName)}`.trim();
        return stage(`set|${Array.from(new Set(left.map((l) => `${str(l.categoryCode)}@${str(l.costCenterId)}`))).sort().join(',')}`.slice(0, 200), 'Set the account for this category, or open accounts for the cost center', async () => (await Promise.all(left.slice(0, 1).map((l) => env.who((p) => env.at(p, 'FIN.mapping.manage', str(l.costCenterId))))))[0], { details: Array.from(new Set(left.map(of))).slice(0, 6).map((value) => ({ label: 'Needed for', value })) });
    },
};

/** Goods whose material was still being approved: the requester goes on as soon as it is decided. */
const requirementMaterials: Adapter = {
    key: 'prc.requirement_material', module: 'Procurement', label: 'Material for a purchase',
    collection: (org) => `${root(org)}/procurement_requirements`, statuses: ['draft', 'returned_user'],
    routes: /^org\.procurement\.(req|materials)/,
    link: 'purchase_requirements', linkLabel: 'Procurement › Purchase requirements',
    ref: (id) => id, title: (id) => `Material decided for ${id}`, by: lastBy,
    async stage(env, id, d) {
        const asked = objs(d.lines).filter((l) => str(o(l.masterWait).id));
        if (!asked.length) return null;
        if (!env.memo.has('master')) env.memo.set('master', import('./materialMatch').then((x) => x.loadMaster(env.orgId)));
        const { settleLine } = await import('./materialMatch'), master = (await env.memo.get('master')) as Parameters<typeof settleLine>[0];
        const now = asked.map((l) => ({ l, w: o(settleLine(master, l).masterWait) })), open = now.filter((x) => str(x.w.id));
        if (open.length) return null;
        const refused = now.filter((x) => str(x.l.source) === 'catalogue' && !str(settleLine(master, x.l).materialId));
        return stage(`${refused.length ? 'refused' : 'ready'}|${asked.map((l) => str(o(l.masterWait).id)).join(',')}`.slice(0, 200), refused.length ? 'The new material was not approved. Correct the item' : 'The material is approved. Complete and submit the requirement', only(env, str(d.requesterUid)));
    },
};

const orders: Adapter = {
    key: 'prc.order', module: 'Procurement', label: 'Purchase order',
    collection: (org) => `${root(org)}/procurement_orders`, statuses: ['pending_approval', 'returned', 'open', 'sent', 'partial'],
    routes: /^org\.procurement\.(orders|prices|requisitions|quotations)/,
    link: 'procurement_orders', linkLabel: 'Procurement › Purchase orders',
    ref: (id, d) => str(d.number) || id, title: (id, d) => `Purchase order ${str(d.number) || id}${str(d.vendorName) ? ` · ${str(d.vendorName)}` : ''}`,
    by: lastBy,
    async stage(env, id, d) {
        const { approverCheck, ownerOf } = await import('./purchaseOrders');
        const { can } = await import('./procurementSetup');
        const { daysUntil, pricesEnd, supplierSync } = await import('../src/shared/purchaseTiming');
        const now = new Date().toISOString().slice(0, 10), end = pricesEnd(d), left = end ? daysUntil(end, now) : null;
        const details = [{ label: 'Supplier', value: str(d.vendorName) }, { label: 'Value', value: money(d) || (Number(d.baseTotal) ? String(d.baseTotal) : '') }];
        if (str(d.status) === 'pending_approval') {
            const step = pendingStep(o(d.approval).steps);
            if (!step) return null;
            if (left !== null && left < 0) return stage(`prices|${end}`, `The supplier's prices ended on ${end}. Ask the supplier to keep them`, only(env, ownerOf(d)), { details });
            const soon = left !== null && left <= 5;
            return stage(`level|${str(step.level)}|${str(step.escalatedTo)}|${str(o(d.approval).startedAt)}${soon ? '|soon' : ''}`, `Approve level ${str(step.level)} (${str(step.positionTitle)})${soon ? `. Prices end ${left === 0 ? 'today' : `in ${left} day${left === 1 ? '' : 's'}`}` : ''}`, rule(env, (p) => can(p.ctx, 'PRC.po.approve') && approverCheck(p.ctx, d).ok), { details: end ? [...details, { label: 'Prices end', value: end }] : details });
        }
        if (['open', 'sent', 'partial'].includes(str(d.status))) {
            const ver = Number(/-V(\d+)$/.exec(id)?.[1]) || 1, sync = supplierSync(d, ver);
            if (sync.state === 'question') return stage(`question|${str(o(d.supplierQuery).at)}`, 'Answer the supplier, who asks for a change', only(env, ownerOf(d)), { details: [...details, { label: 'Supplier says', value: str(o(d.supplierQuery).note) }] });
            if (sync.state === 'behind') return stage(`behind|${ver}`, `Send V${ver}. The supplier still works with V${Number(d.supplierHas)}`, only(env, ownerOf(d)), { details });
            // Lines ordered without a material number are settled before the goods arrive.
            const loose = objs(d.lines).filter((l) => str(l.type) === 'material' && !str(l.materialId) && (Number(l.receivedQty) || 0) < (Number(l.quantity) || 0));
            if (loose.length) {
                const { receiptPlan } = await import('./finOps'), open = (await receiptPlan(env.orgId, { ...d, lines: loose })).filter((x) => x.warehouse === true && str(x.materialFix));
                if (open.length) return stage(`material|${open.map((x) => String(x.no)).join(',')}`, 'Give the ordered goods their material number, so they can be received', only(env, ownerOf(d)), { details });
            }
            return null;
        }
        if (str(d.status) === 'returned' && !str(d.nextVersion)) return stage(`returned|${short(str(d.returnReason))}`, 'Correct the returned order', only(env, ownerOf(d)), { details: [...details, { label: 'Reason', value: str(d.returnReason) }] });
        return null;
    },
};

const requisitions: Adapter = {
    key: 'prc.requisition', module: 'Procurement', label: 'Purchase requisition',
    collection: (org) => `${root(org)}/procurement_requisitions`, statuses: ['draft'],
    routes: /^org\.procurement\.(requisitions|quotations|orders)/,
    link: 'procurement_requisitions', linkLabel: 'Procurement › Purchase requisitions',
    ref: (id, d) => str(d.number) || id, title: (id, d) => `Purchase requisition ${str(d.number) || id}`,
    async stage(env, id, d) {
        if (!str(d.requesterUid)) return null;
        return stage(`confirm|${str(d.createdAt)}`, 'Confirm the requisition raised from your requirement', only(env, str(d.requesterUid)));
    },
};

const screenings: Adapter = {
    key: 'prc.screening', module: 'Procurement', label: 'Supplier screening',
    collection: (org) => `${root(org)}/supplier_screenings`, live: (d) => ['review', 'blocked'].includes(str(d.state)),
    routes: /^org\.procurement\.(screening|vendors)/,
    link: 'supplier_screening', linkLabel: 'Procurement › Supplier screening',
    ref: (id) => id, title: (id, d) => `Possible match with an official list · ${str(d.vendorName) || id}`,
    by: lastBy,
    async stage(env, id, d) {
        const { mayDecide } = await import('./supplierScreening'), vendor = (await getDoc(`${root(env.orgId)}/vendors/${id}`))?.data ?? {}, hits = objs(d.hits);
        const wait = hits.filter((h) => ['open', 'clearing'].includes(str(h.status)));
        if (wait.length) return stage(`decide|${short(wait.map((h) => `${str(h.key)}${str(h.status)}`).join(','))}`, `Decide ${wait.length} possible match(es)`, rule(env, (p) => wait.some((h) => mayDecide(p.ctx, vendor, h) === '')));
        const left = ids(d.openOrders).filter((x) => !str(o(o(d.orders)[x]).decision));
        if (str(d.state) !== 'blocked' || !left.length) return null;
        return stage(`orders|${short(left.join(','))}`, `Decide what happens to ${left.length} open order(s)`, rule(env, (p) => env.holds(p, 'PRC.screening.senior') && !hits.some((h) => str(h.by) === p.uid)));
    },
};
/** A broken handover between modules: one to-do for the people whose work it is. */
const connections: Adapter = {
    key: 'prc.connection', module: 'Procurement', label: 'Connection between modules', link: 'control_center', linkLabel: 'Procurement › Control center',
    collection: (org) => `${root(org)}/connection_alerts`, statuses: ['open'], live: (d) => str(d.status) === 'open',
    routes: /^org\.procurement\.connections$/,
    ref: (id) => id, title: (id, d) => `${str(d.name)}: ${Number(d.count)} to put right`,
    by: () => 'MEMS',
    // The step stays the same while the number changes, so people are told once and not after every check.
    async stage(env, id, d) { return stage(`open|${str(d.openedAt)}`, str(d.example), rule(env, (p) => env.holds(p, str(d.perm)))); },
};
const assetReceipts: Adapter = {
    key: 'ast.asset_receipt', module: 'Assets', label: 'Capitalization of received assets', link: 'asset_received', linkLabel: 'Assets › Assets received',
    collection: (org) => `${root(org)}/asset_receipts`, live: (d) => ['pending_approval', 'returned'].includes(str(o(d.capital).status)),
    routes: /^org\.ast\.received/,
    ref: (id) => id, title: (id, d) => `${str(d.item)}, receipt ${str(d.recNo)}`,
    by: lastBy,
    async stage(env, id, d) {
        const cap = o(d.capital), { capitalTurn } = await import('./investmentPurchases');
        if (str(cap.status) === 'returned') return stage(`returned|${short(str(cap.returnReason))}`, 'Correct the capitalization and send it again', only(env, str(cap.preparedBy)));
        const step = pendingStep(cap.steps);
        return stage(`level|${str(step?.level)}|${str(cap.preparedAt)}`, `Approve the capitalization${step ? `, level ${str(step.level)} (${str(step.positionTitle)})` : ''}`, rule(env, (p) => capitalTurn(p.ctx, cap).ok));
    },
};
type UnitMap = Awaited<ReturnType<typeof import('./finCore').unitsOf>>;
async function unitsFor(env: Env): Promise<UnitMap> {
    if (!env.memo.has('fin.units')) env.memo.set('fin.units', import('./finCore').then((m) => m.unitsOf(env.orgId)));
    return (await env.memo.get('fin.units')) as UnitMap;
}
/** Transfers between warehouses and production orders: each step waits for the people who may take it. */
const stockTransfers: Adapter = {
    key: 'inv.transfer', module: 'Inventory', label: 'Stock transfer', link: 'stock_transfers', linkLabel: 'Inventory › Transfers',
    collection: (org) => `${root(org)}/stock_transfers`, statuses: ['pending_approval', 'returned', 'approved', 'in_transit', 'short'],
    routes: /^org\.inv\.transfers/, ref: (id) => id, title: (id, d) => `Transfer ${id}, ${str(d.title)}`, by: lastBy,
    async stage(env, id, d) {
        const { transferCan, transferEye } = await import('./stockTransfers'), s = str(d.status), may = (what: 'decide' | 'dispatch' | 'receive') => rule(env, async (p) => { const c = { ...p.ctx, testMode: false }; return transferCan(c, await transferEye(c, await unitsFor(env)), d)[what]; });
        if (s === 'returned') return stage(`returned|${short(str(d.returnReason))}`, 'Correct the transfer and send it again', only(env, str(d.createdBy)), { details: [{ label: 'Reason', value: str(d.returnReason) }] });
        if (s === 'approved') return stage(`send|${str(d.approvedAt)}`, `Send the goods, needed on ${str(d.neededOn)}`, may('dispatch'));
        if (s === 'in_transit') return stage(`receive|${objs(d.receipts).length}`, 'Count and receive the goods', may('receive'));
        const lost = s === 'short', step = pendingStep(lost ? o(d.shortage).steps : d.steps);
        return stage(`${s}|${str(step?.level)}|${str(lost ? o(d.shortage).at : d.submittedAt)}`, `${lost ? 'Decide on the missing goods' : 'Approve the transfer'}${step ? `, level ${str(step.level)} (${str(step.positionTitle)})` : ''}`, may('decide'));
    },
};
const productionOrders: Adapter = {
    key: 'pln.order', module: 'Production planning', label: 'Production order', link: 'production_orders', linkLabel: 'Production planning › Production orders',
    collection: (org) => `${root(org)}/production_orders`, statuses: ['pending_approval', 'returned', 'released', 'in_progress', 'cost_review'],
    routes: /^org\.pln\.orders/, ref: (id) => id, title: (id, d) => `Production order ${id}, ${str(d.title)}`, by: lastBy,
    async stage(env, id, d) {
        const { orderCan, productionEye } = await import('./productionOrderRights'), s = str(d.status), may = (what: 'decide' | 'issue' | 'close') => rule(env, async (p) => { const c = { ...p.ctx, testMode: false }; return orderCan(c, await productionEye(c, await unitsFor(env)), d)[what]; });
        if (s === 'returned') return stage(`returned|${short(str(d.returnReason))}`, 'Correct the production order and send it again', only(env, str(d.createdBy)), { details: [{ label: 'Reason', value: str(d.returnReason) }] });
        if (s === 'released') return stage(`issue|${str(d.approvedAt)}`, `Issue the material, production starts on ${str(d.start)}`, may('issue'));
        if (s === 'in_progress') return Number(d.done) >= Number(d.qty) ? stage('close', 'Everything is made. Close the order', may('close')) : null;
        const cost = s === 'cost_review', step = pendingStep(cost ? o(d.closing).steps : d.steps);
        return stage(`${s}|${str(step?.level)}|${str(cost ? o(d.closing).at : d.submittedAt)}`, `${cost ? 'Approve the cost difference' : 'Release the order'}${step ? `, level ${str(step.level)} (${str(step.positionTitle)})` : ''}`, may('decide'));
    },
};
/** Someone outside the approved supplier record asks to sign in: a second person decides. */
const supplierAccess: Adapter = {
    key: 'prc.supplier_access', module: 'Procurement', label: 'Supplier sign-in',
    collection: (org) => `${root(org)}/supplier_access`, statuses: ['pending'],
    routes: /^org\.procurement\.vendors\.access/,
    link: 'procurement_vendors', linkLabel: 'Procurement › Suppliers',
    ref: (id, d) => str(d.vendorId) || id, title: (_id, d) => `Supplier sign-in · ${str(d.vendorName)}`, by: lastBy,
    async stage(env, _id, d) {
        return stage(`decide|${str(d.askedAt)}`, `Decide whether ${str(d.name)} may sign in`, rule(env, async (p) => p.uid !== str(d.askedBy) && (await env.holds(p, 'PRC.vendors.access_approve'))), { link: `procurement_vendors/${str(d.vendorId)}` });
    },
};
const conduct: Adapter = {
    key: 'prc.conduct', module: 'Procurement', label: 'Supplier conduct',
    collection: (org) => `${root(org)}/supplier_conduct`, live: (d) => isObj(d.paper) || str(d.answersStatus) === 'answered' || objs(o(d.ownersDeclared).list).length > 0,
    routes: /^org\.procurement\.conduct/,
    link: 'supplier_conduct', linkLabel: 'Procurement › Supplier conduct',
    ref: (id) => id, title: (id, d) => `Supplier conduct · ${str(d.vendorName) || id}`,
    by: lastBy,
    async stage(env, id, d) {
        const v = (await getDoc(`${root(env.orgId)}/vendors/${id}`))?.data ?? {}, no = [str(v.createdBy), ...ids(v.editors)], paper = o(d.paper);
        if (str(paper.at)) return stage(`paper|${str(paper.at)}`, 'Accept or refuse the paper signature', rule(env, async (p) => !no.includes(p.uid) && p.uid !== str(paper.by) && (await env.holds(p, 'PRC.conduct.review'))));
        if (str(d.answersStatus) !== 'answered') return stage(`owners|${str(o(d.ownersDeclared).at)}`, 'Check and accept the owners the supplier declared', rule(env, (p) => env.holds(p, 'PRC.vendors.manage')));
        return stage(`answers|${str(d.answeredAt)}`, 'Review the answers of a high-risk supplier', rule(env, async (p) => !no.includes(p.uid) && (await env.holds(p, 'PRC.conduct.review'))));
    },
};
const tenders: Adapter = {
    key: 'prc.tender', module: 'Procurement', label: 'Open tender',
    collection: (org) => `${root(org)}/procurement_quotations`, live: (d) => str(d.status) === 'sourcing' && str(o(d.review).mode) === 'open_tender' && !str(o(d.tender).noticeId) && Number(o(o(d.rules).limits).tenderDays) > 0,
    routes: /^org\.procurement\.(tenders|quotes)/,
    link: 'tenders', linkLabel: 'Procurement › Tenders',
    ref: (id, d) => str(d.number) || id, title: (id, d) => `Tender to publish · ${str(d.number) || id}`,
    by: lastBy,
    async stage(env, id, d) {
        const { involvedIn } = await import('./publicTenders'), no = involvedIn(d);
        return stage(`publish|${str(o(d.review).at)}`, 'Check and publish the tender', rule(env, async (p) => !no.includes(p.uid) && (await env.holds(p, 'PRC.tender.publish'))));
    },
};
const tenderInterests: Adapter = {
    key: 'prc.tender_interest', module: 'Procurement', label: 'Company asks to take part',
    collection: (org) => `${root(org)}/tender_interests`, statuses: ['asked'],
    routes: /^org\.procurement\.tenders/,
    link: 'tenders', linkLabel: 'Procurement › Tenders',
    ref: (id, d) => str(d.number) || id, title: (id, d) => `${str(d.company)} asks to take part in ${str(d.number)}`,
    by: lastBy,
    async stage(env, id, d) { return stage(`answer|${str(d.askedAt)}`, 'Invite or refuse the company', only(env, str(d.ownerUid))); },
};
const complaints: Adapter = {
    key: 'prc.tender_complaint', module: 'Procurement', label: 'Supplier complaint',
    collection: (org) => `${root(org)}/tender_complaints`, statuses: ['open'],
    routes: /^org\.procurement\.tenders/,
    link: 'tenders', linkLabel: 'Procurement › Tenders',
    ref: (id) => id, title: (id, d) => `Complaint ${id} · ${str(d.number)}`,
    by: lastBy,
    async stage(env, id, d) {
        const { involvedIn } = await import('./publicTenders'), no = involvedIn((await getDoc(`${root(env.orgId)}/procurement_quotations/${str(d.caseId)}`))?.data ?? {});
        return stage(`decide|${str(d.receivedAt)}`, 'Decide the complaint', rule(env, async (p) => !no.includes(p.uid) && (await env.holds(p, 'PRC.complaint.decide'))), { details: [{ label: 'Answer before', value: str(d.dueAt).slice(0, 10) }, { label: 'Contract', value: d.holds === true ? 'On hold until decided' : 'Not on hold' }] });
    },
};
const vendors: Adapter = {
    key: 'prc.vendor', module: 'Procurement', label: 'Vendor registration',
    collection: (org) => `${root(org)}/vendors`, statuses: ['pending_approval', 'returned'],
    routes: /^org\.procurement\.vendors/,
    link: 'procurement_vendors', linkLabel: 'Procurement › Vendors',
    ref: (id) => id, title: (id, d) => `Vendor ${id} · ${str(d.name) || str(d.legalName)}`,
    by: lastBy,
    async stage(env, id, d) {
        const { flags, bankVerified } = await import('./vendors');
        if (str(d.status) === 'pending_approval' && !bankVerified(d)) return stage(`bank|${str(d.submittedAt) || str(d.updatedAt)}`, 'Verify the bank details with the supplier', rule(env, (p) => (flags(p.ctx, d) as { bankVerify?: boolean }).bankVerify === true));
        if (str(d.status) === 'pending_approval') return stage(`approve|${str(d.submittedAt) || str(d.updatedAt)}`, 'Approve, return or reject the vendor', rule(env, (p) => flags(p.ctx, d).decide));
        return stage(`returned|${short(str(d.returnReason) || str(d.updatedAt))}`, 'Correct the returned vendor and submit it again', only(env, str(d.createdBy)));
    },
};

/** Rates and service levels wait for a second person. */
const serviceTerms: Adapter = {
    key: 'prc.service_terms', module: 'Procurement', label: 'Service terms',
    collection: (org) => `${root(org)}/service_terms`, statuses: ['pending_approval', 'returned'],
    routes: /^org\.procurement\.terms/, link: 'service_terms', linkLabel: 'Procurement › Service terms',
    ref: (id) => id, title: (id, d) => `Service terms ${id} · ${str(d.vendorName)}`, by: lastBy,
    async stage(env, id, d) {
        const { termsCan } = await import('./serviceTerms'), details = [{ label: 'Supplier', value: str(d.vendorName) }, { label: 'Period', value: `${str(d.validFrom)} to ${str(d.validTo)}` }];
        if (str(d.status) === 'pending_approval') return stage(`approve|${str(d.submittedAt)}`, 'Compare the rates with the signed agreement and approve or return them', rule(env, (p) => termsCan(p.ctx, d).decide), { details });
        return stage(`returned|${short(str(d.returnReason))}`, 'Correct the returned service terms and send them again', only(env, str(d.createdBy)), { details: [...details, { label: 'Reason', value: str(d.returnReason) }] });
    },
};
const serviceJobs: Adapter = {
    key: 'prc.service_job', module: 'Procurement', label: 'Service job',
    collection: (org) => `${root(org)}/service_jobs`, statuses: ['finished'],
    routes: /^org\.procurement\.service\.jobs/, link: 'service_jobs', linkLabel: 'Procurement › Service jobs',
    ref: (id) => id, title: (id, d) => `Service job ${id} · ${str(d.title)}`, by: lastBy,
    async stage(env, _id, d) { return stage(`finished|${str(o(d.times).finishedAt)}`, 'Check the finished work and close the job', only(env, str(d.supervisorUid)), { details: [{ label: 'Supplier', value: str(d.vendorName) }, { label: 'Place', value: str(d.site) }] }); },
};
const serviceHours: Adapter = {
    key: 'prc.service_hours', module: 'Procurement', label: 'Service hours',
    collection: (org) => `${root(org)}/service_timesheets`, statuses: ['submitted'],
    routes: /^org\.procurement\.service\.time/, link: 'service_jobs', linkLabel: 'Procurement › Service jobs',
    ref: (id) => id, title: (id, d) => `Hours ${id} · ${str(d.jobTitle)}`, by: lastBy,
    async stage(env, id, d) {
        const { hoursDeciders } = await import('./serviceOrders'), people = await hoursDeciders(env.orgId, d);
        return stage(`confirm|${id}`, 'Confirm, correct or return the hours', rule(env, (p) => people.has(p.ctx.uid)), { details: [{ label: 'Supplier', value: str(d.vendorName) }, { label: 'Value', value: `${str(d.currency)} ${Number(o(d.priced).total).toLocaleString('en-US', { maximumFractionDigits: 2 })}` }] });
    },
};
const renewals: Adapter = {
    key: 'prc.vendor_document', module: 'Procurement', label: 'New supplier document',
    collection: (org) => `${root(org)}/vendors`, statuses: ['approved', 'suspended'],
    routes: /^org\.procurement\.vendors\.renew/, link: 'procurement_vendors', linkLabel: 'Procurement › Vendors',
    ref: (id) => id, title: (id, d) => `New document of ${str(d.legalName)} (${id})`, by: lastBy,
    async stage(env, _id, d) {
        const { can } = await import('./procurementSetup'), got = objs(d.renewals).filter((x) => str(x.status) === 'received');
        return got.length ? stage(`check|${got.map((x) => str(x.id)).join(',')}`, `Check ${got.map((x) => str(x.typeName)).join(', ')}`, rule(env, (p) => can(p.ctx, 'PRC.vendors.manage'))) : null;
    },
};
const invited: Adapter = {
    key: 'prc.vendor_invited', module: 'Procurement', label: 'Supplier registration',
    collection: (org) => `${root(org)}/vendors`, statuses: ['draft'],
    routes: /^org\.procurement\.vendors\.invite/, link: 'procurement_vendors', linkLabel: 'Procurement › Vendors',
    ref: (id) => id, title: (id, d) => `${str(d.legalName)} (${id})`, by: lastBy,
    async stage(env, _id, d) { return str(o(d.onboarding).status) === 'sent' ? stage(`complete|${str(o(d.onboarding).sentAt)}`, 'Check what the supplier sent, complete it and submit it', only(env, str(d.createdBy))) : null; },
};

const agreements: Adapter = {
    key: 'prc.agreement', module: 'Procurement', label: 'Purchase agreement',
    collection: (org) => `${root(org)}/purchase_agreements`, statuses: ['pending_approval', 'returned'],
    routes: /^org\.procurement\.agreements/,
    link: 'procurement_agreements', linkLabel: 'Procurement › Purchase agreements',
    ref: (id, d) => str(d.number) || id, title: (id, d) => `Purchase agreement ${str(d.number) || id}${str(d.vendorName) ? ` · ${str(d.vendorName)}` : ''}`,
    by: lastBy,
    async stage(env, id, d) {
        const { approverCheck } = await import('./purchaseAgreements');
        const { can } = await import('./procurementSetup');
        const details = [{ label: 'Supplier', value: str(d.vendorName) }, { label: 'Period', value: `${str(d.startDate)} to ${str(d.endDate)}` }, { label: 'Value', value: Number(o(d.approval).amount) ? `${str(d.orgCurrency)} ${Number(o(d.approval).amount).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : '' }];
        if (str(d.status) === 'pending_approval') {
            const step = pendingStep(o(d.approval).steps);
            if (!step) return null;
            return stage(`level|${str(step.level)}|${str(o(d.approval).startedAt)}`, `Approve level ${str(step.level)} (${str(step.positionTitle)})`, rule(env, (p) => can(p.ctx, 'PRC.agreements.approve') && approverCheck(p.ctx, d).ok), { details });
        }
        if (str(d.status) === 'returned') return stage(`returned|${short(str(d.returnReason))}|${str(o(d.approval).returnedAt)}`, 'Correct the returned purchase agreement and submit it again', only(env, str(d.ownerUid) || str(d.createdBy)), { details: [...details, { label: 'Reason', value: str(d.returnReason) }] });
        return null;
    },
};

const supplierEvaluations: Adapter = {
    key: 'prc.srm', module: 'Procurement', label: 'Supplier evaluation',
    collection: (org) => `${root(org)}/srm_evaluations`, statuses: ['submitted', 'returned'],
    routes: /^org\.procurement\.srm\.evaluations/,
    link: 'procurement_srm', linkLabel: 'Procurement › Supplier evaluation',
    ref: (id, d) => str(d.number) || id, title: (id, d) => `Supplier evaluation ${str(d.number) || id}${str(d.vendorName) ? ` · ${str(d.vendorName)}` : ''}`,
    by: lastBy,
    async stage(env, id, d) {
        const { srmApproverCheck } = await import('./supplierEvaluation');
        const { cardStatesOf, PROFILE_LABEL } = await import('./supplierEvaluationModel');
        const { can } = await import('./procurementSetup');
        // Each assessment (materials, services, assets and capital projects) is submitted and approved on its own.
        const states = Object.entries(cardStatesOf(d, objs(d.scorecards).map((c) => str(c.id))));
        const named = (list: typeof states) => list.map(([p]) => (PROFILE_LABEL as Record<string, string>)[p] ?? p).join(', ');
        const waiting = states.filter(([, x]) => x.status === 'submitted');
        const back = states.filter(([, x]) => x.status === 'returned');
        const details = [{ label: 'Supplier', value: str(d.vendorName) }, { label: 'Legal entity', value: str(d.legalEntityName) }, { label: 'Window', value: `${str(d.windowStart)} to ${str(d.windowEnd)}` }, { label: 'Score', value: String(Number(o(d.result).score) || 0) }];
        if (str(d.status) === 'submitted' && waiting.length) return stage(`approve|${short(waiting.map(([p, x]) => `${p}:${x.submittedAt}`).join(','))}`, `Approve or return the supplier evaluation: ${named(waiting)}`, rule(env, (p) => can(p.ctx, 'PRC.srm.approve') && srmApproverCheck(p.ctx, d).ok), { details: [...details, { label: 'Awaiting approval', value: named(waiting) }] });
        if (str(d.status) === 'returned' && back.length) {
            const who = back.map(([, x]) => x.submittedBy).filter(Boolean);
            return stage(`returned|${short(back.map(([p, x]) => `${p}:${x.returnReason}:${x.returnedAt}`).join('|'))}`, `Correct the returned supplier evaluation and submit it again: ${named(back)}`, only(env, ...(who.length ? who : [str(d.createdBy)])), { details: [...details, { label: 'Returned', value: named(back) }, { label: 'Reason', value: back.map(([, x]) => x.returnReason).filter(Boolean).join(' · ') }] });
        }
        return null;
    },
};

// ----- Finance -----

const apDoc = (key: string, coll: string, label: string, perm: string): Adapter => ({
    key, module: 'Finance', label,
    collection: (org) => `${root(org)}/${coll}`, statuses: ['pending_approval'],
    routes: /^org\.fin\.ap\./,
    link: 'fin_ap', linkLabel: 'Finance › Accounts payable',
    ref: (id) => id, title: (id, d) => `${label} ${id}${str(d.vendorName) ? ` · ${str(d.vendorName)}` : ''}`,
    by: lastBy,
    async stage(env, id, d) {
        const { decider } = await import('./accountsPayable');
        const step = pendingStep(o(d.approval).steps);
        if (!step) return null;
        return stage(`level|${str(step.level)}|${str(d.submittedAt) || str(d.createdAt)}${str(step.escalatedTo) ? `|${str(step.escalatedTo)}` : ''}`, `Approve level ${str(step.level)} (${str(step.positionTitle)})`, rule(env, (p) => decider(p.ctx, d, perm).ok), { details: [{ label: 'Value', value: money(d) }] });
    },
});

/** Controlled purchase documents: chart-of-authority approvals and the steps a second person must do. */
const purchaseDoc = (kind: 'emergency' | 'budget' | 'inspection' | 'unit' | 'return' | 'credit' | 'advance' | 'voucher' | 'topup', key: string, coll: string, label: string, link: string, linkLabel: string, live: string[], steps: Record<string, string> = {}): Adapter => ({
    key, module: 'Procurement', label,
    collection: (org) => `${root(org)}/${coll}`, statuses: live,
    routes: /^org\.(procurement\.(control|emergency|budget|petty|inspections|units|returns|orders)|fin\.ap)\b/,
    link, linkLabel, ref: (id) => id, title: (id, d) => `${label} ${id}${str(d.title) ? ` · ${str(d.title)}` : ''}`.slice(0, 160), by: lastBy,
    async stage(env, id, d) {
        const { summary } = await import('./purchaseDocs');
        const s = str(d.status), step = pendingStep(o(d.approval).steps);
        const need = s === 'pending_approval' ? 'decide' : steps[s]?.split('|')[0];
        if (!need || (s === 'pending_approval' && !step)) return null;
        const says = s === 'pending_approval' ? `${kind === 'emergency' ? 'Ratify' : 'Approve'} level ${str(step!.level)} (${str(step!.positionTitle)})` : steps[s].split('|')[1];
        return stage(s === 'pending_approval' ? `level|${str(step!.level)}|${str(step!.escalatedTo)}|${str(o(d.approval).startedAt)}` : `${s}|${objs(d.history).length}`, says, rule(env, (p) => summary({ ...p.ctx, testMode: false }, kind, id, d).actions.includes(need)), { details: [...(money(d) ? [{ label: 'Value', value: money(d) }] : []), ...(str(d.ratifyBy) ? [{ label: 'Ratify by', value: str(d.ratifyBy) }] : [])] });
    },
});
const quotationSteps: Adapter = {
    key: 'prc.quotation', module: 'Procurement', label: 'Quotation',
    collection: (org) => `${root(org)}/procurement_quotations`, statuses: ['sourcing', 'recommended'],
    routes: /^org\.procurement\.(quotes|prices|quotations)/,
    link: 'procurement_quotations', linkLabel: 'Procurement › Quotations', ref: (id, d) => str(d.number) || id, title: (id, d) => `Quotation ${str(d.number) || id}${str(d.requirementTitle) ? ` · ${str(d.requirementTitle)}` : ''}`.slice(0, 160), by: lastBy,
    async stage(env, id, d) {
        const q = await import('./quotations');
        const { can } = await import('./procurementSetup');
        const { holdsStep } = await import('./purchaseOrders');
        const review = o(d.review), opening = o(d.opening), waiver = o(o(d.recommendation).waiver);
        const involved = [...objs(o(d.rfp).scores).map((x) => str(x.uid)), str(d.createdBy), str(review.reviewedBy), ...objs(d.invites).map((i) => str(i.invitedByUid)), ...objs(d.signs).map((x) => str(x.uid)), ...objs(opening.confirmations).map((x) => str(x.uid)), ...objs(d.conflicts).map((x) => str(x.uid))];
        if (str(d.status) === 'recommended') {
            const step = str(waiver.status) === 'pending' ? pendingStep(waiver.steps) : null;
            const price = o(d.priceCheck), key = `${str(price.status)}|${str(price.answeredAt) || str(price.recordedAt)}`;
            if (!step && str(price.status) === 'to_verify') return stage(`price|${key}`, 'Verify the supplier letter that keeps the prices', rule(env, (p) => can(p.ctx, 'PRC.quotes.verify') && p.uid !== str(price.recordedBy)));
            if (!step && str(price.status) === 'changed') return stage(`price|${key}`, 'The supplier changed its prices. Use the new prices or source again', rule(env, (p) => can(p.ctx, 'PRC.prq.manage')));
            if (!step && str(price.status) === 'declined') return stage(`price|${key}`, 'The supplier no longer offers its prices. Reopen the quotation', rule(env, (p) => can(p.ctx, 'PRC.quotes.manage')));
            if (!step) return null;
            return stage(`waiver|${str(step.level)}|${str(step.escalatedTo)}|${str(waiver.requestedAt)}`, `Decide the exception for less competition, level ${str(step.level)} (${str(step.positionTitle)})`, rule(env, (p) => can(p.ctx, 'PRC.quotes.waiver') && holdsStep(p.ctx, step as never, Number(waiver.value) || 0) && !involved.includes(p.uid) && p.uid !== str(waiver.requestedBy)));
        }
        const { envelopeOf } = await import('./rfp'), rfp = o(d.rfp), minScorers = Math.max(2, Number(review.minEvaluators) || 0), scored = objs(rfp.scores).map((x) => str(x.uid)), runs = [str(d.createdBy), str(review.reviewedBy)];
        if (Number(d.openQuestions) > 0) return stage(`questions|${Number(d.openQuestions)}`, `Answer ${Number(d.openQuestions)} supplier question(s)`, rule(env, (p) => can(p.ctx, 'PRC.quotes.manage') && (runs.includes(p.uid) || !runs.some(Boolean))));
        if (envelopeOf(d) === 'scoring') return scored.length < minScorers ? stage(`score|${scored.length}`, 'Score the technical offers', rule(env, (p) => can(p.ctx, 'PRC.quotes.evaluate') && !scored.includes(p.uid) && !runs.includes(p.uid) && !objs(d.conflicts).some((x) => str(x.uid) === p.uid))) : stage(`finish|${scored.length}`, 'Finish the technical evaluation', rule(env, (p) => can(p.ctx, 'PRC.quotes.manage') && runs.includes(p.uid)));
        if (q.isSealed(d)) return q.closingPassed(d) ? stage(`open|${str(review.closingAt)}|${objs(opening.confirmations).length}`, 'Open the sealed prices together with the other officers', rule(env, (p) => can(p.ctx, 'PRC.quotes.open') && !involved.includes(p.uid))) : null;
        const { getAuthority } = await import('./procurementPolicy'), { entityOfLines } = await import('./procurementRules');
        const unchecked = objs(d.quotes).filter((x) => str(x.source) === 'buyer' && !str(o(x.verified).at));
        const chart = unchecked.length ? await getAuthority(env.orgId, await entityOfLines(env.orgId, objs(d.lines))) : null, cur = chart ? str((await getDoc(root(env.orgId)))?.data.currencyCode) : '';
        const entered = unchecked.filter((x) => q.entryRule(chart!, d, x, cur).secondCheck);
        return entered.length ? stage(`verify|${entered.map((x) => str(x.id)).join(',')}`, `Verify ${entered.length} quotation(s) the buyer entered`, rule(env, (p) => can(p.ctx, 'PRC.quotes.verify') && !entered.some((x) => [str(x.enteredBy), str(x.createdBy)].includes(p.uid)))) : null;
    },
};

const finRequests: Adapter = {
    key: 'fin.request', module: 'Finance', label: 'Finance change request',
    collection: (org) => `${root(org)}/fin_requests`, statuses: ['pending'],
    routes: /^org\.fin\.(?!ap\.)/,
    link: 'fin_approvals', linkLabel: 'Finance › Finance approvals',
    ref: (id) => id, title: (id, d) => `${str(d.typeLabel) || 'Finance request'} · ${str(d.title) || id}`,
    async stage(env, id, d) {
        const step = pendingStep(d.steps);
        if (!step) return null;
        const { nextApprovers, unitsOf } = await import('./finCore');
        const memoKey = 'fin.units';
        if (!env.memo.has(memoKey)) env.memo.set(memoKey, unitsOf(env.orgId));
        const next = await nextApprovers(env.base, [{ ...d, id }], (await env.memo.get(memoKey)) as Awaited<ReturnType<typeof unitsOf>>);
        const people = next.get(id)?.people ?? [];
        return stage(`step|${str(step.level)}|${str(d.createdAt)}`, `Approve ${str(step.level) === 'A' ? '' : `level ${str(step.level)} `}${str(step.title) || ''}`.trim(), async () => env.uids(...people.map((x) => x.uid)), { details: [{ label: 'Prepared by', value: str(d.makerName) }] });
    },
};

// ----- Inventory -----

const materialFlow = (key: string, coll: string, label: string): Adapter => ({
    key, module: 'Inventory', label,
    collection: (org) => `${root(org)}/${coll}`, statuses: ['pending_approval'],
    routes: /^org\.(procurement|inventory)\./,
    link: 'material_catalog', linkLabel: 'Materials Master',
    ref: (id, d) => str(d.requestNumber) || str(d.extensionNumber) || str(d.materialNumber) || id,
    title: (id, d) => `${label}: ${str(d.name) || str(d.shortText) || str(d.materialName) || id}`,
    by: lastBy,
    async stage(env, id, d) {
        const { materialWorkflowSnapshot, materialApproverCanAct } = await import('./procurement');
        const wf = materialWorkflowSnapshot(d as never);
        if (!wf) return null;
        const level = Number(d.approvalLevel) || 1;
        return stage(`level|${level}|${str(d.submittedAt) || str(d.createdAt)}`, `Approve level ${level}${wf.name ? ` · ${wf.name}` : ''}`, rule(env, (p) => materialApproverCanAct(p.ctx, d as never, wf)));
    },
});

/** Registry workflows (workflow_registry steps: mode user or role). */
function registryHolders(env: Env, step: Obj | undefined, exclude: string[]): Candidate[] {
    if (!step) return [];
    if (str(step.mode) === 'user') return env.uids(str(step.uid)).filter((c) => !exclude.includes(c.uid));
    if (str(step.mode) === 'role') {
        const role = str(step.role);
        return env.people.filter((p) => !exclude.includes(p.uid) && (p.ctx.role === role || objs(p.user.data.assignments).some((a) => str(a.positionCode) === role || str(a.roleCode) === role))).map((p) => ({ uid: p.uid, superAdmin: p.superAdmin }));
    }
    return [];
}
async function registry(env: Env) {
    if (!env.memo.has('registry')) env.memo.set('registry', listDocs(`${root(env.orgId)}/workflow_registry`));
    return (await env.memo.get('registry')) as Awaited<ReturnType<typeof listDocs>>;
}

const stockAdjustments: Adapter = {
    key: 'inv.stock_adjustment', module: 'Inventory', label: 'Stock adjustment',
    collection: (org) => `${root(org)}/material_isolation_requests`, statuses: ['pending_approval', 'approved_pending_posting'],
    routes: /^org\.(inventory|procurement)\./,
    link: 'inventory_on_hand', linkLabel: 'Inventory › On hand',
    ref: (id) => id, title: (id, d) => `Stock adjustment ${str(d.materialNumber)} · ${str(d.reason)}`,
    by: lastBy,
    async stage(env, id, d) {
        const owner = str(d.createdBy);
        if (str(d.status) === 'approved_pending_posting') return stage(`post|${str(d.approvedAt)}`, 'Post the approved adjustment', async () => [...env.uids(str(d.approvedBy)), ...env.superAdmins.map((u) => ({ uid: u, superAdmin: true }))]);
        const flow = (await registry(env)).find((x) => x.id === 'INV-003' && x.data.enabled === true);
        const level = Number(d.approvalLevel) || 1;
        const step = objs(flow?.data.steps)[level - 1];
        return stage(`level|${level}|${str(d.createdAt)}`, `Approve level ${level}`, async () => registryHolders(env, step, [owner]), { details: [{ label: 'Quantity', value: str(d.quantity) }, { label: 'Warehouse', value: str(d.warehouseId) }] });
    },
};

const genericRequests: Adapter = {
    key: 'wf.request', module: 'Workflow', label: 'Workflow request',
    collection: (org) => `${root(org)}/workflow_requests`, statuses: ['pending_approval'],
    routes: /^org\.(procurement\.workflows|workflow)/,
    link: 'my_workflow', linkLabel: 'My Workflow',
    ref: (id, d) => str(d.reference) || id, title: (id, d) => str(d.description) || str(d.name) || str(d.transactionName) || id,
    async stage(env, id, d) {
        const flow = (await registry(env)).find((x) => x.id === str(d.workflowCode) && x.data.enabled === true);
        const level = Number(d.approvalLevel) || 1;
        const step = objs(flow?.data.steps)[level - 1];
        return stage(`level|${level}|${str(d.submittedAt) || str(d.createdAt)}`, `Approve level ${level}${str(flow?.data.name) ? ` · ${str(flow?.data.name)}` : ''}`, async () => registryHolders(env, step, [str(d.createdBy || d.submittedBy)]));
    },
};

const countersOf = (d: Obj) => [...new Set([...ids(d.countedByAll), str(d.countedBy)].filter(Boolean))];
const stockTake: Adapter = {
    key: 'inv.stock_take', module: 'Inventory', label: 'Stock take (PI)',
    collection: (org) => `${root(org)}/stock_take_sessions`, statuses: ['verification', 'pending_post_approval'],
    routes: /^org\.inventory\.stocktake/,
    link: 'module/INV/feature/3', linkLabel: 'Inventory › Stock take',
    ref: (id) => id, title: (id, d) => `Stock take ${id}${str(d.warehouseName) ? ` · ${str(d.warehouseName)}` : ''}`,
    by: lastBy,
    async stage(env, id, d) {
        const wh = str(d.warehouseId);
        const counters = countersOf(d);
        const independent = (p: Person) => !counters.includes(p.uid) && p.uid !== str(d.countEditedBy);
        if (str(d.status) === 'verification') return stage(`verify|${str(d.countedAt)}`, 'Verify and accept the counts', rule(env, async (p) => independent(p) && (await env.at(p, 'INV_ST_020', wh))));
        const { myPositions } = await import('./purchaseOrders');
        const step = pendingStep(o(d.approval).steps);
        const requester = str(d.postingRequestedBy);
        const done = approvedBy(o(d.approval).steps);
        if (step) {
            const code = str(step.positionCode);
            return stage(`level|${str(step.level)}|${str(d.postingRequestedAt)}`, `Approve the variance, level ${str(step.level)} (${str(step.positionTitle)})`, rule(env, async (p) => independent(p) && p.uid !== requester && !done.includes(p.uid) && (code === 'TEST_MODE' ? p.superAdmin : myPositions(p.user).includes(code)) && (await env.at(p, 'INV_ST_027', wh))), { details: [{ label: 'Variance value', value: String(d.varianceValue ?? '') }] });
        }
        return stage(`approve|${str(d.postingRequestedAt)}`, 'Approve posting (independent approval)', rule(env, async (p) => independent(p) && p.uid !== requester && (await env.at(p, 'INV_ST_027', wh))));
    },
};

const forecastProposals: Adapter = {
    key: 'inv.forecast_levels', module: 'Inventory', label: 'Forecast levels proposal',
    collection: (org) => `${root(org)}/material_forecasts`, statuses: ['pending'], statusField: 'proposal.status',
    routes: /^org\.inventory\.(forecast|material)/,
    link: 'material_catalog', linkLabel: 'Inventory › Material forecasting',
    ref: (id) => id, title: (id, d) => `New stock levels for ${str(d.materialNumber) || id.split('_')[0]}`,
    async stage(env, id, d) {
        const { coaCheck } = await import('./forecasting');
        const p0 = o(d.proposal);
        const wh = str(d.warehouseId) || id.split('_').slice(1).join('_');
        const step = pendingStep(p0.steps);
        return stage(`level|${str(step?.level) || 'A'}|${str(p0.requestedAt)}`, step ? `Approve level ${str(step.level)} (${str(step.positionTitle)})` : 'Approve the proposed levels', rule(env, async (p) => p.uid !== str(p0.requestedBy) && (await env.at(p, 'INV.forecast.approve', wh)) && (await coaCheck(p.ctx, p0)).ok));
    },
};

const criticality: Adapter = {
    key: 'inv.criticality', module: 'Inventory', label: 'Criticality assessment',
    collection: (org) => `${root(org)}/criticality_assessments`, statuses: ['submitted', 'returned'],
    routes: /^org\.inventory\.criticality/,
    link: 'material_catalog', linkLabel: 'Inventory › Criticality analysis',
    ref: (id) => id, title: (id, d) => `Criticality of ${str(d.materialNumber) || id.split('_')[0]}`,
    by: lastBy,
    async stage(env, id, d) {
        const wh = str(d.warehouseId);
        const assessor = str(d.submittedBy) || str(d.createdBy);
        if (str(d.status) === 'returned') return stage(`returned|${str(d.updatedAt).slice(0, 16)}`, 'Revise the returned assessment', only(env, assessor));
        return stage(`approve|${str(d.submittedAt)}`, 'Approve or return the assessment', rule(env, async (p) => p.uid !== assessor && (await env.at(p, 'INV.criticality.approve', wh))));
    },
};

// ----- Production planning and manufacturing -----

const plnDemand: Adapter = {
    key: 'pln.demand', module: 'Production Planning', label: 'Demand line',
    collection: (org) => `${root(org)}/pln_demand`, statuses: ['pending_approval'],
    routes: /^org\.pln\.demand/,
    link: 'pln_planning', linkLabel: 'Production Planning › Demand register',
    ref: (id) => id, title: (id, d) => `Demand ${str(d.skuId)} ${str(d.needDate)} · ${str(d.quantity)}`,
    async stage(env, id, d) {
        return stage(`approve|${str(d.submittedAt)}`, 'Approve or reject the demand line', rule(env, async (p) => p.uid !== str(d.createdBy) && p.uid !== str(d.submittedBy) && (await env.at(p, 'PLN.configure', str(d.siteId)))));
    },
};

const mfgMaster = (kind: 'boms' | 'routings'): Adapter => ({
    key: `mfg.${kind}`, module: 'Manufacturing', label: kind === 'boms' ? 'BOM release' : 'Routing release',
    collection: (org) => `${root(org)}/mfg_${kind}`, statuses: ['pending_approval'],
    routes: /^org\.mfg\./,
    link: 'mfg_foundation', linkLabel: 'Materials, BOMs & routings',
    ref: (id) => id, title: (id, d) => `${kind === 'boms' ? 'BOM' : 'Routing'} ${id}${str(d.name) ? ` · ${str(d.name)}` : ''}`,
    async stage(env, id, d) {
        const perm = kind === 'boms' ? 'MFG.bom.approve' : 'MFG.routing.approve';
        return stage(`approve|${str(d.submittedAt)}`, 'Approve or reject the release', rule(env, async (p) => env.holds(p, perm) && p.uid !== str(d.createdBy) && p.uid !== str(d.submittedBy) && (await env.at(p, perm, str(d.siteId)))));
    },
});

const plnPlans: Adapter = {
    key: 'pln.plan', module: 'Production Planning', label: 'S&OP plan',
    collection: (org) => `${root(org)}/pln_plans`, statuses: ['draft', 'demand_review', 'supply_planning', 'sop_review', 'approved'],
    routes: /^org\.pln\.planning\./,
    link: 'pln_planning', linkLabel: 'Production Planning › S&OP planning cycle',
    ref: (id) => id, title: (id, d) => `S&OP plan ${id} · ${str(d.siteName)} · ${str(d.fyLabel)}`,
    by: lastBy,
    async stage(env, id, d) {
        const { transitionCheck } = await import('./plnPlanningModel');
        const { myPositions } = await import('./purchaseOrders');
        const site = str(d.siteId);
        const status = str(d.status) as 'draft';
        const coa = o(d.coa);
        const actors = { createdBy: str(d.createdBy), demandSubmittedBy: str(d.demandSubmittedBy), demandApprovedBy: str(d.demandApprovedBy), supplySubmittedBy: str(d.supplySubmittedBy), sopApprovers: approvedBy(coa.steps) };
        const may = (action: Parameters<typeof transitionCheck>[1], perm: string, extra: (p: Person) => boolean = () => true) =>
            rule(env, async (p) => extra(p) && !transitionCheck(status, action, p.uid, actors, { forecastRun: true, supplyRun: true }) && (await env.at(p, perm, site)));
        if (status === 'draft') return str(d.demandReturnReason) ? stage(`returned|${short(str(d.demandReturnReason))}`, 'Revise the returned demand plan', only(env, str(d.createdBy))) : null;
        if (status === 'demand_review') return stage(`demand|${str(d.demandSubmittedAt)}`, 'Review the demand plan (Demand Manager)', may('approve_demand', 'PLN.demand.approve'));
        if (status === 'supply_planning') return stage(`supply|${str(d.demandApprovedAt)}|${short(str(coa.returnReason))}`, 'Run supply planning and submit to S&OP', may('run_supply', 'PLN.supply.plan'));
        if (status === 'sop_review') {
            const step = pendingStep(coa.steps);
            if (!step) return null;
            const code = str(step.positionCode);
            return stage(`level|${str(step.level)}|${str(d.supplySubmittedAt)}`, `Approve S&OP level ${str(step.level)} (${str(step.positionTitle)})`, may('approve_sop', 'PLN.sop.approve', (p) => !code || myPositions(p.user).includes(code)), { details: [{ label: 'Planned purchases', value: String(coa.amount ?? '') }] });
        }
        if (status === 'approved') return stage(`release|${str(d.approvedAt)}`, 'Release the approved plan', may('release', 'PLN.mrp.release'));
        return null;
    },
};

const plnRequirements: Adapter = {
    key: 'pln.requirement', module: 'Production Planning', label: 'Commercial requirements',
    collection: (org) => `${root(org)}/pln_requirements`, statuses: ['draft', 'commercial_review', 'firmed', 'purchase_review', 'approved'],
    routes: /^org\.pln\.requirements\./,
    link: 'pln_planning', linkLabel: 'Production Planning › Commercial requirements',
    ref: (id) => id, title: (id, d) => `Requirements ${id} · ${str(d.title)} · ${str(d.siteName)}`,
    by: lastBy,
    async stage(env, id, d) {
        const { reqTransitionCheck } = await import('./plnRequirementsModel');
        const { myPositions } = await import('./purchaseOrders');
        const site = str(d.siteId);
        const status = str(d.status) as 'draft';
        const coa = o(d.coa);
        const actors = { createdBy: str(d.createdBy), commercialSubmittedBy: str(d.commercialSubmittedBy), firmedBy: str(d.firmedBy), purchaseSubmittedBy: str(d.purchaseSubmittedBy), approvers: approvedBy(coa.steps) };
        const may = (action: Parameters<typeof reqTransitionCheck>[1], perm: string, extra: (p: Person) => boolean = () => true) =>
            rule(env, async (p) => extra(p) && !reqTransitionCheck(status, action, p.uid, actors, { explosionRun: true, toBuy: 1 }) && (await env.at(p, perm, site)));
        if (status === 'draft') return str(d.returnReason) ? stage(`returned|${short(str(d.returnReason))}`, 'Revise the returned commercial requirements', only(env, str(d.createdBy))) : null;
        if (status === 'commercial_review') return stage(`firm|${str(d.commercialSubmittedAt)}`, 'Firm the commercial requirements (independent approver)', may('firm_commercial', 'PLN.commercial.firm'));
        if (status === 'firmed') return stage(`work|${str(d.firmedAt)}|${short(str(coa.returnReason))}`, 'Work back to the materials and submit the purchase requirements', may('submit_purchase', 'PLN.commercial.plan'));
        if (status === 'purchase_review') {
            const step = pendingStep(coa.steps);
            if (!step) return null;
            const code = str(step.positionCode);
            return stage(`level|${str(step.level)}|${str(d.purchaseSubmittedAt)}`, `Approve purchase level ${str(step.level)} (${str(step.positionTitle)})`, may('approve_purchase', 'PLN.requirements.approve', (p) => !code || code === 'TEST_MODE' || myPositions(p.user).includes(code)), { details: [{ label: 'Purchase value', value: String(coa.amount ?? '') }] });
        }
        if (status === 'approved') return stage(`push|${str(d.approvedAt)}`, 'Confirm the quantities and push to procurement', may('push', 'PLN.requirements.push'));
        return null;
    },
};

// ----- Maintenance -----

async function routing(env: Env) {
    if (!env.memo.has('mnt.routing')) env.memo.set('mnt.routing', import('./maintenanceResponsibility').then((m) => m.responsibilityData(env.base)));
    return env.memo.get('mnt.routing') as Promise<Awaited<ReturnType<typeof import('./maintenanceResponsibility').responsibilityData>>>;
}
const maintenance = (kind: 'wr' | 'wo'): Adapter => ({
    key: `mnt.${kind}`, module: 'Maintenance', label: kind === 'wr' ? 'Work request' : 'Work order',
    collection: (org) => `${root(org)}/${kind === 'wr' ? 'work_requests' : 'work_orders'}`,
    live: (d) => !(kind === 'wr' ? ['closed', 'cancelled', 'confirmed', 'rejected', 'declined'] : ['closed', 'cancelled']).includes(str(d.status)),
    routes: /^(org\.mnt\.|quick\.gemba)/,
    link: kind === 'wr' ? 'work_requests' : 'work_orders', linkLabel: kind === 'wr' ? 'Maintenance › Work requests' : 'Maintenance › Work orders',
    ref: (id, d) => str(d.code) || id, title: (id, d) => `${kind === 'wr' ? 'Work request' : 'Work order'} ${str(d.code) || id}${str(d.title) || str(d.description) ? ` · ${(str(d.title) || str(d.description)).slice(0, 80)}` : ''}`,
    by: lastBy,
    async stage(env, id, d) {
        const { responsibilityFor } = await import('./maintenanceResponsibility');
        const r = responsibilityFor(await routing(env), { ...d, code: str(d.code) || id }, kind).responsibility;
        if (!r.stage || r.stage === 'Completed' || !r.people.length) return null;
        const label = kind === 'wo' && str(d.workflowLabel) ? `${r.stage} · ${str(d.workflowLabel)}` : r.stage;
        return stage(`${str(d.status)}|${str(d.workflowCode)}|${r.stage}`, label, async () => env.uids(...r.people.map((x: { uid: string }) => x.uid)));
    },
});

// ----- Assets, documents, governance, HR -----

const assets: Adapter = {
    key: 'ast.asset', module: 'Assets', label: 'Asset register change',
    collection: (org) => `${root(org)}/assets`, statuses: ['pending_approval', 'change_pending', 'disposal_pending', 'lifecycle_pending'],
    routes: /^org\.assets\./,
    link: 'asset_approvals', linkLabel: 'Assets › Awaiting approval',
    ref: (id) => id, title: (id, d) => `${str(d.status) === 'disposal_pending' ? 'Disposal' : str(d.status) === 'change_pending' ? 'Change' : str(d.status) === 'lifecycle_pending' ? `Lifecycle change to ${str(o(d.pending).lifecycleLabel)}` : 'New asset'} ${id} · ${str(d.name)}`,
    by: lastBy,
    async stage(env, id, d) {
        const s = str(d.status);
        return stage(`${s}|${str(d.submittedAt)}`, 'Approve or reject', rule(env, async (p) => p.uid !== str(d.submittedBy) && !(s === 'pending_approval' && p.uid === str(d.createdBy)) && (await env.at(p, 'AST.approve', str(d.nodeId)))));
    },
};

// ----- Asset Strategy & Planning -----

const AST_LINK = { link: 'asset_planning', linkLabel: 'Assets › Asset Strategy & Planning' };
const astNeeds: Adapter = {
    key: 'ast.need', module: 'Assets', label: 'Asset need', ...AST_LINK,
    collection: (org) => `${root(org)}/ast_needs`, statuses: ['submitted', 'returned'],
    routes: /^org\.ast\.planning\.needs/,
    ref: (id) => id, title: (id, d) => `Asset need ${id} · ${str(d.title)}`,
    by: lastBy,
    async stage(env, id, d) {
        const details = [{ label: 'Type', value: str(d.type) }, { label: 'Priority', value: str(d.priorityBand) }, { label: 'Location', value: str(d.nodeCode) }];
        if (str(d.status) === 'returned') return stage(`returned|${str(d.updatedAt).slice(0, 16)}`, 'Revise the returned asset need', only(env, str(d.createdBy)), { details });
        return stage(`screen|${str(d.submittedAt)}`, 'Screen the asset need: accept, return or reject', rule(env, async (p) => p.uid !== str(d.submittedBy) && p.uid !== str(d.createdBy) && (await env.at(p, 'AST.planning.approve', str(d.nodeId)))), { details });
    },
};
const astCriticality: Adapter = {
    key: 'ast.criticality', module: 'Assets', label: 'Asset criticality assessment', ...AST_LINK,
    collection: (org) => `${root(org)}/ast_criticality`, statuses: ['pending_review', 'returned'],
    routes: /^org\.ast\.planning\.criticality/,
    ref: (id) => id, title: (id, d) => `Criticality of ${id} · ${str(d.assetName)}`,
    by: lastBy,
    async stage(env, id, d) {
        const details = [{ label: 'Class', value: str(o(d.result).cls) }, { label: 'Risk', value: String(o(d.result).risk ?? '') }];
        if (str(d.status) === 'returned') return stage(`returned|${str(d.updatedAt).slice(0, 16)}`, 'Re-rate the returned criticality assessment', only(env, str(d.assessedBy)), { details });
        return stage(`review|${str(d.submittedAt)}`, 'Review and approve the criticality assessment', rule(env, async (p) => p.uid !== str(d.submittedBy) && p.uid !== str(d.assessedBy) && (await env.at(p, 'AST.planning.approve', str(d.nodeId)))), { details });
    },
};
const astOrgWide = (key: string, label: string, coll: string, route: RegExp, title: (id: string, d: Obj) => string): Adapter => ({
    key, module: 'Assets', label, ...AST_LINK,
    collection: (org) => `${root(org)}/${coll}`, statuses: ['pending_approval', 'returned'], routes: route,
    ref: (id) => id, title, by: lastBy,
    async stage(env, id, d) {
        if (str(d.status) === 'returned') return stage(`returned|${str(d.updatedAt).slice(0, 16)}`, `Revise the returned ${label.toLowerCase()}`, only(env, str(d.preparedBy)));
        return stage(`approve|${str(d.submittedAt)}`, `Approve or return the ${label.toLowerCase()}`, rule(env, (p) => p.uid !== str(d.submittedBy) && p.uid !== str(d.preparedBy) && env.holds(p, 'AST.planning.approve')));
    },
});
const astPlans = astOrgWide('ast.lifecycle_plan', 'Asset lifecycle plan', 'ast_lifecycle_plans', /^org\.ast\.planning\.plans/, (id, d) => `Lifecycle plan ${id} · ${str(d.className)}`);
const astStrategy = astOrgWide('ast.strategy', 'Asset management strategy', 'ast_strategy', /^org\.ast\.planning\.strategy/, () => 'Asset management policy and objectives');
const astCases: Adapter = {
    key: 'ast.case', module: 'Assets', label: 'Asset business case', ...AST_LINK,
    collection: (org) => `${root(org)}/ast_cases`, statuses: ['finance_review', 'pending_approval', 'returned'],
    routes: /^org\.ast\.planning\.cases/,
    ref: (id) => id, title: (id, d) => `Business case ${id} · ${str(d.title)}`,
    by: lastBy,
    async stage(env, id, d) {
        const { caseApproverCheck, caseFinanceCheck } = await import('./astPlanning');
        const details = [{ label: 'Amount', value: `${str(d.currency)} ${(Number(d.amount) || 0).toLocaleString('en-US')}` }, { label: 'Year', value: String(d.plannedYear ?? '') }];
        const s = str(d.status);
        if (s === 'returned') return stage(`returned|${str(d.updatedAt).slice(0, 16)}`, 'Revise the returned business case', only(env, str(d.createdBy)), { details });
        if (s === 'finance_review') return stage(`finance|${str(d.submittedAt)}`, 'Finance review of the business case', rule(env, (p) => caseFinanceCheck(p.ctx, d)), { details });
        const step = pendingStep(o(d.approval).steps);
        if (!step) return null;
        return stage(`level|${str(step.level)}|${str(o(d.approval).startedAt)}`, `Approve level ${str(step.level)} (${str(step.positionTitle)})`, rule(env, (p) => caseApproverCheck(p.ctx, d).ok), { details });
    },
};

// ----- Project Management (PRJ) -----

const PRJ_LINK = { link: 'prj_projects', linkLabel: 'Projects › Project register' };
const prjIdeas: Adapter = {
    key: 'prj.idea', module: 'Projects', label: 'Project idea', link: 'prj_ideas', linkLabel: 'Projects › Ideas',
    collection: (org) => `${root(org)}/prj_ideas`, statuses: ['draft', 'head_review', 'committee', 'appoint', 'core', 'certify', 'team_plan', 'team_pick', 'team_accept', 'case', 'case_team', 'case_technical', 'case_finance', 'approval', 'funding'],
    routes: /^org\.prj\.(ideas|budget)/,
    ref: (id) => id, title: (id, d) => `Project idea ${id} · ${str(d.title)}`,
    by: lastBy,
    async stage(env, id, raw) {
        const { ideaTurn, studyTurn } = await import('./prjIdeas'), d = await (await import('./prjPeople')).fresh(env.orgId, raw), s = str(d.status), details = [{ label: 'Cost center', value: `${str(d.nodeCode)} ${str(d.nodeName)}` }, { label: 'Cost', value: `${str(d.currency)} ${(Number(o(d.budget).total) || Number(d.estimate) || 0).toLocaleString('en-US')}` }];
        if (s === 'draft') return str(d.returnReason) ? stage(`returned|${short(str(d.returnReason))}`, 'Correct the returned idea', only(env, str(d.createdBy)), { details }) : null;
        const RIGHTS = ['PRJ.portfolio', 'PRJ.committee', 'PRJ.technical', 'PRJ.finance', 'PRJ.approve'];
        const mine = (turns: string[]) => rule(env, async (p) => { const got = new Set<string>(); for (const r of RIGHTS) if (await env.at(p, r, str(d.nodeId))) got.add(r); const t = ideaTurn(p.ctx, d, (r) => got.has(r)); return !!t.turn && turns.includes(t.turn); });
        const study = o(d.study), step = pendingStep(study.steps);
        if (s === 'case' && str(study.status) === 'approval' && step) return stage(`study|${str(step.level)}|${str(study.at)}`, `Approve the study budget at level ${str(step.level)} (${str(step.positionTitle)})`, rule(env, async (p) => studyTurn(p.ctx, d, await env.at(p, 'PRJ.approve', str(d.nodeId))).ok), { details });
        if (s === 'funding') { const asked = (await (await import('./prjBudget')).asksFor(env.orgId)).has(id); return asked ? null : stage(`funding|${str(d.approvedAt)}`, 'Request the budget of this approved project', rule(env, async (p) => p.uid === str(o(d.owner).uid) || (await env.holds(p, 'PRJ.budget.manage'))), { details }); }
        const n = objs(d.scores).length, at = `${str(d.submittedAt)}|${str(d.caseAt)}`;
        if (s === 'head_review') return stage(`head|${at}`, 'Confirm that your department needs this', mine(['head']), { details });
        if (s === 'committee') return n >= (Number(d.quorum) || 2) ? stage(`chair|${at}`, 'Promote, park or reject the idea', mine(['chair']), { details }) : stage(`score|${at}`, 'Score the idea', mine(['score']), { details });
        const back = str(d.returnReason) ? `|${short(str(d.returnReason))}` : '';
        if (s === 'appoint') return stage(`appoint|${str(o(d.lead).title)}`, 'Name the project manager', mine(['lead']), { details });
        if (s === 'core') return stage(`core${back}|${str(o(d.owner).uid)}`, back ? 'Correct the core settings' : 'Name the sponsor and set the core settings', mine(['core']), { details });
        if (s === 'certify') return stage(`certify|${str(o(d.coreSet).at)}`, 'Certify the core settings of the project', mine(['certify']), { details });
        if (s === 'team_plan') return stage(`team_plan${back}`, back ? 'Correct the team plan' : 'Plan the project team', mine(['plan']), { details });
        if (s === 'team_pick') return stage(`team_pick${back}|${objs(d.team).length}`, back ? 'Choose another team member' : 'Choose the project team', mine(['pick']), { details });
        if (s === 'team_accept') return stage(`team_accept|${objs(d.team).map((m) => `${str(m.status)[0]}${str(o(m.manager).status)[0]}`).join('')}`, 'Answer for the project team', mine(['answer']), { details });
        if (s === 'case_team') return stage(`case_team|${str(d.caseAt)}`, 'Evaluate the business case', mine(['judge']), { details });
        if (s === 'case') return stage(`case|${str(o(d.owner).uid)}|${short(str(d.returnReason))}`, str(d.returnReason) ? 'Correct the returned business case' : 'Write the business case', mine(['case']), { details });
        if (s === 'case_technical') return stage(`technical|${at}`, 'Review the technical assessment', mine(['technical']), { details });
        if (s === 'case_finance') return stage(`finance|${at}`, 'Finance review of the business case', mine(['finance']), { details });
        const lv = pendingStep(o(d.approval).steps);
        return lv ? stage(`level|${str(lv.level)}|${str(o(d.approval).startedAt)}`, `Approve the project budget at level ${str(lv.level)} (${str(lv.positionTitle)})`, mine(['approve']), { details }) : null;
    },
};
const prjPrices: Adapter = {
    key: 'prj.quotes', module: 'Projects', label: 'Budgetary prices', link: 'prj_prices', linkLabel: 'Projects › Budgetary prices',
    collection: (org) => `${root(org)}/prj_price_requests`, statuses: ['open'],
    routes: /^org\.prj\.quotes/,
    ref: (id) => id, title: (id, d) => `${id} · ${str(d.title)}`,
    by: lastBy,
    async stage(env, id, d) {
        const details = [{ label: 'Items', value: objs(d.items).map((i) => str(i.label)).join(', ') }, { label: 'Needed by', value: str(d.needBy) }], enough = objs(d.items).every((i) => objs(d.prices).filter((p) => objs(p.lines).some((l) => str(l.code) === str(i.code))).length >= (Number(d.minQuotes) || 1));
        if (enough) return stage(`use|${objs(d.prices).length}`, 'Put the prices into the scope', only(env, str(d.managerUid)), { details });
        return stage(`collect|${str(d.createdAt)}`, 'Collect budgetary prices', str(d.by) === 'procurement' ? rule(env, (p) => env.at(p, 'PRC.quotes.manage', str(d.nodeId))) : only(env, str(d.managerUid)), { details });
    },
};
/** What other teams do for an active project: Finance arranges its funding, Asset Management releases what it replaced. */
const prjHandover: Adapter = {
    key: 'prj.handover', module: 'Projects', label: 'Project hand-over between teams', link: 'prj_projects', linkLabel: 'Projects › Project register',
    collection: (org) => `${root(org)}/prj_projects`, statuses: ['active', 'gate_review', 'closed'],
    routes: /^org\.(fin\.funding|prj\.finance|prj\.budget|ast\.received)/,
    ref: (id) => id, title: (id, d) => `${id} · ${str(d.name)}`,
    by: lastBy,
    async stage(env, id, d) {
        const codes = Array.isArray(d.fundingSources) ? d.fundingSources.map(str) : [], details = [{ label: 'Project', value: str(d.name) }];
        if (codes.length) { const { modelOf } = await import('../src/shared/projectFinance'), left: string[] = []; for (const c of codes) if (!(await getDoc(`${root(env.orgId)}/fin_funding_keys/${id}_${c}`))) left.push(c); if (left.length) return stage(`funding|${left.join()}`, `Arrange the funding: ${left.map((c) => modelOf(c)?.label ?? c).join(', ')}`, rule(env, (p) => env.at(p, 'FIN.funding.manage', str(d.nodeId))), { details }); }
        if (Array.isArray(d.replaces) && d.replaces.length && isObj(d.newInService) && !isObj(d.oldReleased)) return stage(`release|${str(o(d.newInService).at)}`, `Release the replaced asset ${d.replaces.map(str).join(', ')}`, rule(env, (p) => env.at(p, 'AST.disposal.manage', str(d.nodeId))), { details });
        return null;
    },
};
const prjBudgets: Adapter = {
    key: 'prj.budget', module: 'Projects', label: 'Project budget request', link: 'prj_budget', linkLabel: 'Projects › Budget',
    collection: (org) => `${root(org)}/prj_budget_requests`, statuses: ['open', 'returned'],
    routes: /^org\.prj\.budget/,
    ref: (id) => id, title: (id, d) => `${id} · ${str(d.title)}`,
    by: lastBy,
    async stage(env, id, d) {
        const details = [{ label: 'Amount', value: `${str(d.currency)} ${(Number(d.amount) || 0).toLocaleString('en-US')}` }, { label: 'Asked by', value: str(d.createdByName) }];
        if (str(d.status) === 'returned') return stage(`returned|${short(str(d.returnReason))}`, 'Correct the returned budget request', only(env, str(d.createdBy)), { details });
        const { budgetTurn, pendingBudgetStep } = await import('./prjBudget'), s = pendingBudgetStep(d);
        if (!s) return null;
        const does = { budget: 'Confirm the budget for this project', giver: 'Agree to give this money', need: 'Confirm that this is needed', head: 'Confirm that your department needs this', assets: 'Check the assets and plan their disposal', finance: 'Finance review of the budget request', level: `Approve the budget request at level ${str(s.level)} (${str(s.positionTitle)})` }[s.key];
        const at = str(s.nodeId);
        return stage(`${s.key}|${str(s.level)}|${str(d.createdAt)}|${objs(d.history).filter((h) => str(h.action) === 'request sent again').length}`, does, rule(env, async (p) => budgetTurn(p.ctx, d, !!s.perm && (at === 'org' || !at ? env.holds(p, s.perm) : await env.at(p, s.perm, at))).ok), { details });
    },
};
const prjPackages: Adapter = {
    key: 'prj.package', module: 'Projects', label: 'Project request for proposal', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_packages`, statuses: ['draft', 'technical_review', 'sponsor_review', 'releasing'],
    routes: /^org\.prj\.packages/,
    ref: (id) => id.replace('__', ' '), title: (id, d) => `${str(d.projectName)}: ${str(d.title)}`,
    by: lastBy,
    async stage(env, id, d) {
        const s = str(d.status), proj = await getDoc(`${root(env.orgId)}/prj_projects/${str(d.projectId)}`);
        if (!proj || (s === 'draft' && !str(d.returnReason))) return null;
        const details = [{ label: 'Project', value: `${proj.id} ${str(proj.data.name)}` }, { label: 'Items', value: String(objs(d.lots).length) }];
        if (s === 'draft') return stage(`returned|${short(str(d.returnReason))}`, 'Correct the returned package', only(env, str(o(proj.data.manager).uid), str(d.createdBy)), { details });
        const { packageTurn } = await import('./prjPackages');
        return stage(`${s}|${str(d.submittedAt)}`, s === 'technical_review' ? 'Review the specifications and proposal drafts' : s === 'releasing' ? 'Finish sending the package to Procurement' : 'Release the package to Procurement', rule(env, async (p) => !!packageTurn(p.ctx, d, proj.data, await env.at(p, 'PRJ.technical', str(proj.data.nodeId))).turn), { details });
    },
};
const prjRfps: Adapter = {
    key: 'prj.rfp', module: 'Projects', label: 'Request for proposal of a scope', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_rfps`, statuses: ['draft', 'technical', 'manager', 'sponsor', 'authority', 'sending'],
    routes: /^org\.prj\.rfp/,
    ref: (id) => id.split('__').slice(0, 2).join(' '), title: (_id, d) => `${str(d.projectName)}: ${str(d.scopeName)}`,
    by: lastBy,
    async stage(env, id, d) {
        const s = str(d.status), proj = await getDoc(`${root(env.orgId)}/prj_projects/${str(d.projectId)}`); void id;
        if (!proj || str(proj.data.status) !== 'active' || (s === 'draft' && !str(d.returnReason))) return null;
        const details = [{ label: 'Project', value: `${proj.id} ${str(proj.data.name)}` }, { label: 'Scope', value: str(d.scopeName) }, ...(Number(d.value) ? [{ label: 'Value', value: `${str(proj.data.currency)} ${Number(d.value).toLocaleString('en-US')}` }] : [])];
        if (s === 'draft') return stage(`returned|${short(str(d.returnReason))}`, 'Correct the returned request for proposal', only(env, str(d.submittedBy), str(d.createdBy)), { details });
        const { rfpTurn } = await import('./prjScopeRfp'), x = pendingStep(d.steps);
        return stage(`${s}|${str(d.submittedAt)}|${str(x?.level)}`, { technical: 'Review the questions and targets of the request', manager: 'Confirm the request for proposal', sponsor: 'Approve the request for proposal', authority: `Approve the request at level ${str(x?.level)} (${str(x?.positionTitle)})`, sending: 'Send the approved request to Procurement' }[s] ?? 'Decide', rule(env, async (p) => !!rfpTurn(p.ctx, d, proj.data, { technical: await env.at(p, 'PRJ.technical', str(proj.data.nodeId)), approve: await env.at(p, 'PRJ.approve', str(proj.data.nodeId)) }).turn), { details });
    },
};
/** The phase plan opens on its own page, also for a person who only holds a phase. */
const onPlan = (id: string) => (...x: Parameters<typeof stage>): Stage => ({ ...stage(...x), link: `prj_ideas/${id}`, linkLabel: 'Projects › Phase plan' });
const prjPlans: Adapter = {
    key: 'prj.plan', module: 'Projects', label: 'Phase plan', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_plans`, statuses: ['draft', 'returned', 'lead_review', 'sponsor_review', 'authority'],
    routes: /^org\.prj\.plan/,
    ref: (id) => id.split('__')[0], title: (id, d) => `Phase plan of ${str(d.projectName)}`,
    by: lastBy,
    async stage(env, id, d) {
        const at = onPlan(str(d.projectId));
        const proj = await getDoc(`${root(env.orgId)}/prj_projects/${str(d.projectId)}`), s = str(d.status);
        if (!proj || str(proj.data.status) !== 'active') return null;
        const details = [{ label: 'Project', value: `${proj.id} ${str(proj.data.name)}` }, ...(Array.isArray(d.why) && d.why.length ? [{ label: 'Change', value: d.why.map(str).join('; ').slice(0, 300) }] : [])];
        if (s === 'draft') return isObj(proj.data.plan) || proj.data.planNeeded !== true ? null : at('first', 'Complete the phases, milestones and money, then send the plan', only(env, str(o(proj.data.manager).uid)), { details });
        if (s === 'returned') return at(`returned|${short(str(d.returnReason))}`, 'Correct the returned phase plan', only(env, str(d.by)), { details });
        const { planTurn } = await import('./prjPlan'), x = pendingStep(d.steps);
        return at(`${s}|${str(d.sentAt)}|${str(x?.level)}`, s === 'lead_review' ? 'Confirm the change of a phase' : s === 'sponsor_review' ? 'Approve the phase plan' : `Approve the money above the project budget, level ${str(x?.level)} (${str(x?.positionTitle)})`, rule(env, async (p) => !!planTurn(p.ctx, d, proj.data, await env.at(p, 'PRJ.approve', str(proj.data.nodeId))).turn), { details: Number(d.over) > 0 ? [...details, { label: 'Above the budget', value: Number(d.over).toLocaleString('en-US') }] : details });
    },
};
const labors = (env: Env, manager: string, node: string, perm: string, not: string[] = []) => rule(env, async (p) => !not.includes(p.uid) && (p.uid === manager || (await env.at(p, perm, node))));
const laborProject = async (env: Env, d: Obj) => { const p = await getDoc(`${root(env.orgId)}/prj_projects/${str(d.projectId)}`); return p ? { manager: str(o(p.data.manager).uid), node: str(d.nodeId), link: `prj_projects/${str(d.projectId)}`, details: [{ label: 'Project', value: str(d.projectName) }] } : null; };
/** A supplier on a labor line: new terms, people who ask to come, and a cost that comes near its limit. */
const prjWorkContracts: Adapter = {
    key: 'prj.work', module: 'Projects', label: 'Labor of a supplier', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_work_contracts`, statuses: ['active'],
    routes: /^org\.prj\.work\.(supplier|change|people)/,
    ref: (_id, d) => str(d.code), title: (_id, d) => `${str(d.name)}, ${str(d.lineName)}, ${str(d.projectName)}`,
    by: lastBy,
    async stage(env, _id, d) {
        const x = await laborProject(env, d); if (!x) return null; const c = o(d.change), used = Number(d.limit) > 0 ? Number(d.spent) / Number(d.limit) : 0, waiting = Number(d.waiting) || 0;
        if (str(c.status) === 'review') { const { changeTurn, changeStep } = await import('./prjWork'), s = changeStep(d); return s ? stage(`change|${str(c.at)}|${str(s.level)}`, 'Approve the new labor terms or value', rule(env, async (p) => changeTurn(p.ctx, d, await env.at(p, 'PRJ.approve', x.node)).ok), { ...x, money: true, owner: str(c.by), details: [...x.details, { label: 'Value', value: `${str(d.currency)} ${(Number(c.limit) || 0).toLocaleString('en-US')}` }, { label: 'Before', value: `${str(d.currency)} ${(Number(d.limit) || 0).toLocaleString('en-US')}` }, { label: 'Reason', value: str(c.why).slice(0, 200) }] }) : null; }
        if (str(c.status) === 'returned') return stage(`returned|${short(str(c.returnReason))}`, 'Correct the returned labor terms', only(env, str(c.by)), x);
        if (used >= 0.8 && Number(d.seenAt80) !== Number(d.limit)) return stage(`limit|${Number(d.limit)}`, used >= 1 ? 'Labor value used up: ask for more or end the work' : 'Labor has used 80% of its approved value', only(env, x.manager), x);
        return waiting ? stage(`people|${waiting}`, `Decide who comes on site: ${waiting}`, labors(env, x.manager, x.node, 'PRJ.labor.confirm'), x) : null;
    },
};
/** A day on site: a missing time out, a correction asked by the supplier, or a day that is ready to confirm. */
const prjWorkDays: Adapter = {
    key: 'prj.work_day', module: 'Projects', label: 'Attendance on site', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_work_days`, statuses: ['open'],
    routes: /^org\.prj\.work\.(mark|days|fix)/,
    ref: (_id, d) => str(d.date), title: (_id, d) => `Attendance of ${str(d.contractName)}, ${str(d.date)}`,
    by: lastBy,
    async stage(env, _id, d) {
        const rows = objs(d.rows), date = str(d.date); if (!rows.length || date >= new Date().toISOString().slice(0, 10)) return null; const x = await laborProject(env, d); if (!x) return null; const still = rows.filter((r) => str(r.presence) === 'present' && !str(r.end)).length, signed = [...new Set(rows.flatMap((r) => objs(r.marks).map((m) => str(m.by))))].filter((u) => !u.includes(':'));
        if (still) return stage(`out|${still}`, `Enter the missing time out: ${still}`, labors(env, x.manager, x.node, 'PRJ.labor.site'), x);
        if (objs(d.fixes).some((f) => str(f.status) === 'asked')) return stage(`fix|${objs(d.fixes).length}`, 'Decide the correction of the supplier', labors(env, x.manager, x.node, 'PRJ.labor.confirm'), x);
        return stage(`confirm|${rows.length}|${signed.length}`, 'Confirm who was on site', labors(env, x.manager, x.node, 'PRJ.labor.confirm', signed), x);
    },
};
const prjWorkOvertime: Adapter = {
    key: 'prj.work_overtime', module: 'Projects', label: 'Overtime on site', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_work_overtime`, statuses: ['asked'],
    routes: /^org\.prj\.work\.overtime/,
    ref: (_id, d) => str(d.date), title: (_id, d) => `Overtime of ${str(d.contractName)}, ${str(d.date)}, ${Number(d.hours) || 0} h`,
    by: (d) => str(o(d.asked).byName),
    async stage(env, _id, d) { const x = await laborProject(env, d); return x ? stage(`asked|${str(o(d.asked).at)}`, 'Decide the overtime', labors(env, x.manager, x.node, 'PRJ.labor.confirm', [str(o(d.asked).by)]), { ...x, owner: str(o(d.asked).by), details: [...x.details, { label: 'Hours', value: `${Number(d.hours) || 0} h on ${str(d.date)}` }, { label: 'Reason', value: (str(d.reason) || str(d.why)).slice(0, 200) }] }) : null; },
};
/** Scopes: the project manager and the sponsor each confirm, and again when the price goes up. */
const prjScopes: Adapter = {
    key: 'prj.scope', module: 'Projects', label: 'Project scope', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_scopes`, statuses: ['waiting', 'increase', 'returned'],
    routes: /^org\.prj\.plan\.scope/,
    ref: (_id, d) => str(d.code), title: (_id, d) => `${str(d.name)}, ${str(d.projectName)}`,
    by: lastBy,
    async stage(env, _id, d) {
        const proj = await getDoc(`${root(env.orgId)}/prj_projects/${str(d.projectId)}`), s = str(d.status), at = onPlan(str(d.projectId)); if (!proj || str(proj.data.status) !== 'active') return null;
        const manager = str(o(proj.data.manager).uid), sponsor = str(o(proj.data.sponsor).uid), w = s === 'waiting' ? o(d.pending) : {}, { scopeMoneyNow } = await import('./prjSteps'), cost = await scopeMoneyNow(env.orgId, proj, str(d.item)), args = { item: str(d.item), amount: String(cost ?? '') }, details = [{ label: 'Project', value: `${proj.id} ${str(proj.data.name)}` }, { label: 'Scope', value: str(d.code) }, ...(cost ? [{ label: 'Cost', value: `${str(proj.data.currency)} ${cost.toLocaleString('en-US')}` }] : []), ...(str(o(w).reason) ? [{ label: 'Reason', value: str(o(w).reason).slice(0, 200) }] : [])];
        if (s === 'returned') return at(`returned|${short(str(o(d.returned).reason))}`, 'Correct the rejected scope cost', only(env, manager), { details });
        const up = typeof d.amount === 'number', open = [...(str(o(w.manager).uid) ? [] : [manager]), ...(str(o(w.sponsor).uid) ? [] : [sponsor])].filter(Boolean);
        return at(`${s}|${str(o(w).signature)}|${open.length}`, up ? 'Approve the higher price of a scope' : 'Confirm the scope and its cost', only(env, ...open), { details, args, money: true });
    },
};
/** Milestones of scopes that were reported: the project manager accepts, or the sponsor when the manager reported it. */
const prjMilestones: Adapter = {
    key: 'prj.milestone', module: 'Projects', label: 'Scope milestone', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_projects`, statuses: ['active'], live: (d) => str(d.status) === 'active' && isObj(d.plan),
    routes: /^org\.prj\.plan/,
    ref: (id) => id, title: (id, d) => `Milestones of ${id} · ${str(d.name)}`,
    by: lastBy,
    async stage(env, id, d) { return (await this.stages!(env, id, d))[0] ?? null; },
    async stages(env, id, d) {
        const { markTurn } = await import('./prjPlan'), { readPlan } = await import('../src/shared/projectPlan'), plan = readPlan(d.plan);
        return plan.controls.filter((k) => k.scope && k.sent && !k.done).slice(0, 40).map((k) => { const i = plan.items.find((y) => y.id === k.scope), worth = plan.costs.find((c) => c.mark === k.id)?.total ?? 0; return { ...onPlan(id)(`accept|${k.id}@${k.sent!.at}`, `Accept or return the milestone ${k.name}`, only(env, markTurn(d, k).uid), { details: [{ label: 'Project', value: `${id} ${str(d.name)}` }, { label: 'Scope', value: i?.name ?? '' }, { label: 'Reported by', value: k.sent!.byName }, { label: 'What was reached', value: k.sent!.note.slice(0, 200) }, ...(worth > 0 ? [{ label: 'Value', value: `${str(d.currency)} ${worth.toLocaleString('en-US')}` }] : [])] }), title: `${i ? `${i.name}, ` : ''}${str(d.name)}`, args: { phase: k.phase, item: k.id }, money: worth > 0, owner: k.sent!.by, project: id }; });
    },
};
/** A milestone that closed from the site log or a document: its money waits for one person. */
const prjMilestoneMoney: Adapter = {
    key: 'prj.milestone_money', module: 'Projects', label: 'Money of a milestone', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_projects`, statuses: ['active'], live: (d) => str(d.status) === 'active' && isObj(d.plan),
    routes: /^org\.prj\.(plan|proof)/,
    ref: (id) => id, title: (id, d) => `Milestones of ${id} · ${str(d.name)}`,
    by: lastBy,
    async stage(env, id, d) { return (await this.stages!(env, id, d))[0] ?? null; },
    async stages(env, id, d) {
        const { readPlan } = await import('../src/shared/projectPlan'), plan = readPlan(d.plan), l = plan.controls.filter((k) => k.done?.hold).slice(0, 40); if (!l.length) return [];
        const { payTurn } = await import('./prjPlan'), { logsOf } = await import('./prjProofs'), logs = await logsOf(env.orgId, id);
        return l.map((k) => { const i = plan.items.find((y) => y.id === k.scope), worth = plan.costs.find((c) => c.mark === k.id)?.total ?? 0; return { ...onPlan(id)(`money|${k.id}@${k.done!.at}`, `Accept the work and release its money: ${k.name}`, only(env, payTurn(d, plan, k, logs).uid), { details: [{ label: 'Project', value: `${id} ${str(d.name)}` }, { label: 'Scope', value: i?.name ?? '' }, { label: 'Value', value: `${str(d.currency)} ${worth.toLocaleString('en-US')}` }] }), title: `${i ? `${i.name}, ` : ''}${str(d.name)}`, args: { phase: k.phase, item: k.id }, money: true, project: id }; });
    },
};
/** An order that waits because its project has no money for it: the project manager asks for the money. Closes by itself when the money is there. */
const prjOrderFunds: Adapter = {
    key: 'prj.order_funds', module: 'Projects', label: 'Money for an order', link: 'prj_budget', linkLabel: 'Projects › Budget',
    collection: (org) => `${root(org)}/procurement_orders`, statuses: ['pending_approval'],
    live: (d) => str(d.status) === 'pending_approval' && Array.isArray(d.lines) && d.lines.some((l) => isObj(l) && isObj(l.investment) && str(l.investment.kind) === 'project'),
    routes: /^org\.(procurement\.orders|prj\.(budget|plan|rfp|action))/,
    ref: (id, d) => str(d.number) || id, title: (id, d) => `Money for order ${str(d.number) || id}`,
    by: lastBy,
    async stage(env, id, d) { return (await this.stages!(env, id, d))[0] ?? null; },
    async stages(env, id, d) {
        const { orderMoney } = await import('./prjFunds'), { SOURCES } = await import('../src/shared/projectFunds'), out: Stage[] = [], f = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 2 });
        for (const x of await orderMoney(env.orgId, str(env.org.data.currencyCode), id, d, false)) {
            if (x.ok) continue;
            const p = await getDoc(`${root(env.orgId)}/prj_projects/${x.funds.project}`), manager = isObj(p?.data.manager) ? str(p.data.manager.uid) : '', cur = x.funds.currency;
            out.push({ ...stage(`funds|${x.funds.project}`, `Ask for the missing ${cur} ${f(x.missing)}, order ${str(d.number) || id} waits for it`, only(env, manager), { details: [{ label: 'Project', value: `${x.funds.project} ${x.funds.name}` }, { label: 'This order', value: `${cur} ${f(x.amount)}` }, { label: 'Usable now', value: `${cur} ${f(Math.max(0, x.funds.free))}` }, { label: 'Missing', value: `${cur} ${f(x.missing)}` }] }), link: `prj_budget/ask-${SOURCES[x.sources[0].key].ask}-${x.funds.project}`, linkLabel: 'Projects › Budget' });
        }
        return out;
    },
};
/**
 * Steps of confirmed scopes that close with one approval, or that need a document: asked for when they are late or due
 * within two weeks, never while they wait for a supplier. The earliest eight of a project at a time, so nobody is flooded.
 */
const prjSteps: Adapter = {
    key: 'prj.step', module: 'Projects', label: 'Step of the plan', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_projects`, statuses: ['active'], live: (d) => str(d.status) === 'active' && isObj(d.plan),
    routes: /^org\.prj\.(plan|proof)\./,
    ref: (id) => id, title: (id, d) => `Plan of ${id} · ${str(d.name)}`,
    by: lastBy,
    async stage(env, id, d) { return (await this.stages!(env, id, d))[0] ?? null; },
    async stages(env, id, d) {
        const { stepsDue } = await import('./prjSteps');
        return (await stepsDue(env.orgId, id, d)).map((x) => ({ ...onPlan(id)(`${x.kind}|${x.id}`, `${x.kind === 'doc' ? 'Approve' : 'Attach the document'}: ${x.name}`, only(env, ...x.uids), { details: [{ label: 'Project', value: `${id} ${str(d.name)}` }, { label: 'Scope', value: x.scope }, { label: 'Planned date', value: x.date }] }), title: `${x.scope}, ${str(d.name)}`, args: { item: x.id, phase: x.phase, way: x.kind }, owner: str(o(d.manager).uid), project: id }));
    },
};
/** The daily site log and the documents: a second person confirms, or the first one corrects. */
const prjProofs: Adapter = {
    key: 'prj.proof', module: 'Projects', label: 'Site log or document', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_proofs`, statuses: ['waiting', 'returned'],
    routes: /^org\.prj\.proof/,
    ref: (_id, d) => str(d.date), title: (_id, d) => `${str(d.kind) === 'doc' ? 'Approval' : str(d.kind) === 'paper' ? 'Document' : 'Site log'}, ${str(d.projectName)}`,
    by: lastBy,
    async stage(env, id, d) {
        const p = await getDoc(`${root(env.orgId)}/prj_projects/${str(d.projectId)}`); if (!p || str(p.data.status) !== 'active') return null;
        const at = onPlan(p.id), names = objs(d.rows).map((r) => str(r.name)), what = `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`, details = [{ label: 'Project', value: str(d.projectName) }, { label: 'Entered by', value: str(d.byName) }];
        if (str(d.kind) === 'doc' && str(d.status) === 'returned') return null;
        if (str(d.status) === 'returned') return at(`returned|${short(str(o(d.decided).note))}`, `Enter it again: ${what}`, only(env, str(d.by)), { details });
        return at(`waiting|${id}`, `${str(d.kind) === 'doc' ? 'Approve' : str(d.kind) === 'paper' ? 'Approve the document' : 'Confirm the work done'}: ${what}`, labors(env, str(o(p.data.manager).uid) === str(d.by) ? str(o(p.data.sponsor).uid) : str(o(p.data.manager).uid), str(d.nodeId), 'PRJ.work.confirm', [str(d.by)]), { details });
    },
};
/** Phases: the person responsible and the manager answer, and the sponsor closes. */
const prjPhases: Adapter = {
    key: 'prj.phase', module: 'Projects', label: 'Project phase', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_projects`, statuses: ['active'], live: (d) => str(d.status) === 'active' && isObj(d.plan),
    routes: /^org\.prj\.plan/,
    ref: (id) => id, title: (id, d) => `Phases of ${id} · ${str(d.name)}`,
    by: lastBy,
    async stage(env, id, d) {
        const at = onPlan(id);
        if (!isObj(d.plan)) return null;
        const { ownerTurn } = await import('./prjPlan'), { ideaRules } = await import('./prjIdeas'), { readPlan } = await import('../src/shared/projectPlan'), plan = readPlan(d.plan), days = (await ideaRules(env.orgId)).rules.team.answerDays, details = [{ label: 'Project', value: `${id} ${str(d.name)}` }];
        const closing = plan.phases.find((f) => f.status === 'closing'); if (closing) return at(`close|${closing.id}|${closing.closing?.at}`, `Close ${closing.name}`, rule(env, (p) => p.uid === str(o(d.sponsor).uid) && p.uid !== closing.closing?.by), { details: [...details, { label: 'Delivered', value: str(closing.closing?.note).slice(0, 300) }], args: { phase: closing.id } });
        const asked = plan.phases.map((f) => ({ f, t: ownerTurn(f, days) })).filter((x) => x.t.who); if (asked.length) return at(`owner|${asked.map((x) => `${x.f.id}${x.t.who}`).join(',')}`, `Answer: ${asked.map((x) => `${x.t.title} is asked for ${x.f.name}`).join('; ')}`, only(env, ...new Set(asked.flatMap((x) => x.t.uids))), { details, args: asked.length === 1 ? { phase: asked[0].f.id } : {} });
        const no = plan.phases.filter((f) => f.status !== 'closed' && (f.owner?.status === 'declined' || f.owner?.manager.status === 'declined')); if (no.length) return at(`declined|${no.map((f) => f.id + f.owner?.uid).join(',')}`, `Name another person for ${no.map((f) => f.name).join(', ')}`, only(env, str(o(d.manager).uid)), { details });
        return null;
    },
};
const prjGroups: Adapter = {
    key: 'prj.group', module: 'Projects', label: 'Missing category for a purchase line', link: 'prj_setup', linkLabel: 'Projects › Setup',
    collection: (org) => `${root(org)}/prj_list_requests`, statuses: ['open', 'answered'],
    routes: /^org\.prj\.(plan|lists)/,
    ref: (id) => id.split('__')[0], title: (id, d) => `${str(d.name)} for ${str(d.projectName)}`,
    by: lastBy,
    async stage(env, id, d) {
        if (str(d.status) === 'answered') return stage(`answered|${str(d.updatedAt)}`, `Place ${str(d.name)} in its group: ${str(d.answer).slice(0, 120)}`, only(env, str(d.by)), PRJ_LINK);
        return stage(`ask|${str(d.createdAt)}`, 'Add the missing category, or say which one to use', rule(env, (p) => env.holds(p, 'PRJ.setup')), { details: [{ label: 'Asked', value: str(d.what) }, { label: 'By', value: str(d.byName) }] });
    },
};
const prjAssetRequests: Adapter = {
    key: 'prj.asset_request', module: 'Projects', label: 'Asset for a project', link: 'asset_planned', linkLabel: 'Assets › Planned assets',
    collection: (org) => `${root(org)}/prj_asset_requests`, statuses: ['requested', 'returned'],
    routes: /^org\.prj\.assets/,
    ref: (id) => id.replace('__', ' '), title: (id, d) => `${Number(d.quantity)} ${str(d.name)} for ${str(d.projectName)}`,
    by: lastBy,
    async stage(env, id, d) {
        if (str(d.status) === 'returned') return stage(`returned|${short(str(d.returnReason))}`, 'Correct the returned asset request', only(env, str(d.requestedBy)));
        return stage(`plan|${str(d.requestedAt)}`, 'Plan the asset with its technical specification', rule(env, (p) => env.at(p, 'AST.create', str(d.nodeId))), { details: [{ label: 'Cost center', value: str(d.nodeName) }, { label: 'Needed by', value: str(d.neededBy) }] });
    },
};
const prjCosts: Adapter = {
    key: 'prj.cost_share', module: 'Projects', label: 'Project costs of the assets', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_cost_shares`, statuses: ['approval'],
    routes: /^org\.prj\.costs/,
    ref: (id) => id, title: (id, d) => `Project costs of ${str(d.projectName) || id}`,
    by: lastBy,
    async stage(env, id, d) {
        const { shareTurn } = await import('./prjPackages'), step = pendingStep(d.steps);
        return step ? stage(`level|${str(step.level)}|${str(d.preparedAt)}`, `Approve the project costs that join the assets, level ${str(step.level)} (${str(step.positionTitle)})`, rule(env, (p) => shareTurn(p.ctx, d).ok), { details: [{ label: 'Amount', value: (Number(d.amount) || 0).toLocaleString('en-US') }] }) : null;
    },
};
const prjProjects: Adapter = {
    key: 'prj.project', module: 'Projects', label: 'Project', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_projects`, statuses: ['gate_review', 'restore_pending'],
    routes: /^org\.prj\./,
    ref: (id) => id, title: (id, d) => `Project ${id} · ${str(d.name)}`,
    by: lastBy,
    async stage(env, id, d) {
        const { projectFinanceCheck, projectGateCheck, projectRestoreCheck } = await import('./prj');
        const s = str(d.status);
        const details = [{ label: 'Cost center', value: str(d.nodeCode) }, { label: 'Phase', value: str(o(d.gate).phaseName) || str(d.phase) }];
        const approveAt = (p: Parameters<Parameters<typeof rule>[1]>[0]) => env.at(p, 'PRJ.approve', str(d.nodeId));
        if (s === 'charter_finance') return stage(`finance|${str(o(d.charterApproval).requestedAt)}`, 'Finance review of the project charter budget', rule(env, (p) => projectFinanceCheck(p.ctx, d).ok), { details });
        if (s === 'charter_approval') {
            const step = pendingStep(o(d.charterApproval).steps);
            if (!step) return null;
            return stage(`charter|${str(step.level)}|${str(o(d.charterApproval).requestedAt)}`, `Approve the project budget at level ${str(step.level)} (${str(step.positionTitle)})`, rule(env, async (p) => projectGateCheck(p.ctx, d, await approveAt(p)).ok), { details });
        }
        if (s === 'restore_pending') return stage(`restore|${str(o(d.restore).requestedAt)}`, `Approve going back to version ${str(o(d.restore).version)}`, rule(env, async (p) => projectRestoreCheck(p.ctx, d, await approveAt(p)).ok), { details });
        const g = o(d.gate);
        return stage(`gate|${str(g.from)}|${str(g.requestedAt)}`, str(g.stepName) ? `Decide: ${str(g.stepName)}, ${str(g.phaseName)}` : `Decide the end of ${str(g.from)}`, rule(env, async (p) => projectGateCheck(p.ctx, d, await approveAt(p)).ok), { details });
    },
};
const prjEntries: Adapter = {
    key: 'prj.entry', module: 'Projects', label: 'Project register entry', ...PRJ_LINK,
    collection: (org) => `${root(org)}/prj_entries`, statuses: ['pending_approval', 'proposed', 'pending', 'closed', 'technical_evaluation', 'open', 'done'],
    routes: /^org\.prj\./,
    ref: (id, d) => `${str(d.projectId)} ${str(d.code)}`, title: (id, d) => `${str(d.projectId)} · ${str(d.code)}`,
    by: lastBy,
    async stage(env, id, d) {
        const s = str(d.status), type = str(d.type);
        const proj = await getDoc(`${root(env.orgId)}/prj_projects/${str(d.projectId)}`);
        if (!proj) return null;
        const node = str(proj.data.nodeId);
        const details = [{ label: 'Project', value: `${proj.id} ${str(proj.data.name)}` }, { label: 'Entry', value: `${type} ${str(d.code)}` }];
        const entry = { status: s, createdBy: str(d.createdBy), updatedBy: str(d.updatedBy), approval: o(d.approval) };
        if (s === 'pending_approval') {
            const { entryApproverCheck } = await import('./prj');
            const step = pendingStep(o(d.approval).steps);
            if (!step) return null;
            return stage(`level|${str(step.level)}|${str(o(d.approval).requestedAt)}`, `Approve ${type} ${str(d.code)} at level ${str(step.level)} (${str(step.positionTitle)})`, rule(env, async (p) => entryApproverCheck(p.ctx, entry, await env.at(p, 'PRJ.approve', node)).ok), { details: [...details, { label: 'Amount', value: String(o(d.approval).amount ?? '') }] });
        }
        if (s === 'proposed' && (type === 'scorecard' || type === 'contractorScore')) {
            const { scoreCheck } = await import('./prj');
            return stage(`score|${str(d.updatedAt).slice(0, 16)}`, `Confirm or return the ${type === 'scorecard' ? 'project' : 'contractor'} scorecard ${str(d.code)}`, rule(env, async (p) => scoreCheck(p.ctx, entry, proj.data, await env.at(p, 'PRJ.score', node)).ok), { details });
        }
        if (type === 'action' && s === 'open') return stage(`action|${str(o(d.data).due)}|${str(d.updatedAt).slice(0, 10)}`, `Complete action ${str(d.code)} by ${str(o(d.data).due)}: ${str(o(d.data).title)}`, only(env, str(o(d.data).owner)), { details });
        if (type === 'action' && s === 'done') return stage(`verify|${str(d.updatedAt).slice(0, 16)}`, `Verify action ${str(d.code)}: ${str(o(d.data).title)}`, rule(env, async (p) => p.uid !== str(d.updatedBy) && p.uid !== str(o(d.data).owner) && (await env.at(p, 'PRJ.manage', node))), { details });
        if (s === 'pending' && type === 'certificate') return stage(`issue|${str(d.updatedAt).slice(0, 16)}`, `Issue or return completion certificate ${str(d.code)}`, rule(env, async (p) => p.uid !== str(d.createdBy) && p.uid !== str(d.updatedBy) && (await env.at(p, 'PRJ.approve', node))), { details });
        if ((s === 'closed' || s === 'technical_evaluation') && type === 'tender') {
            const data = o(d.data);
            const committee = ids(data.committee);
            const decl = o(data.declarations);
            const scored = new Set(objs(data.bids).flatMap((b) => Object.keys(o(b.scores))));
            const waiting = committee.filter((m) => !scored.has(m) && o(decl[m]).conflict !== true);
            if (!waiting.length) return null;
            return stage(`tender|${s}|${waiting.length}`, `Declare conflicts of interest and score the bids of tender ${str(d.code)}`, only(env, ...waiting), { details });
        }
        return null;
    },
};

// ----- Asset care, value and retirement records (Asset Register › asset) -----

const astRecords: Adapter = {
    key: 'ast.record', module: 'Assets', label: 'Asset care and value record', link: 'assets', linkLabel: 'Assets › Asset register',
    collection: (org) => `${root(org)}/ast_records`,
    statuses: ['pending_acceptance', 'return_requested', 'submitted', 'returned', 'pending_approval', 'in_review', 'completed'],
    routes: /^org\.ast\.care\./,
    ref: (id, d) => `${str(d.assetTag)} ${str(d.code)}`, title: (id, d) => `${str(d.assetTag)} · ${str(d.code)}`,
    by: lastBy,
    async stage(env, id, d) {
        const s = str(d.status), type = str(d.type), tag = str(d.assetTag), node = str(d.nodeId), data = o(d.data);
        const link = { link: `assets/${tag}/${type === 'basis' ? 'valuation' : type}`, linkLabel: `Assets › ${tag}` };
        const details = [{ label: 'Asset', value: tag }, { label: 'Record', value: `${type} ${str(d.code)}` }];
        const indep = (p: { uid: string }) => p.uid !== str(d.createdBy) && p.uid !== str(d.updatedBy);
        const { approverPermOf, careApproverCheck } = await import('./astCare');
        const { CARE_PERM } = await import('./astCareSpec');
        const permOf = (k: string) => CARE_PERM[k as keyof typeof CARE_PERM];
        if (s === 'pending_approval') {
            const step = pendingStep(o(d.approval).steps);
            if (!step) return null;
            const rec = { status: s, createdBy: str(d.createdBy), updatedBy: str(d.updatedBy), approval: o(d.approval) };
            return stage(`level|${str(step.level)}|${str(o(d.approval).requestedAt)}`, `Approve ${type} ${str(d.code)} at level ${str(step.level)} (${str(step.positionTitle)})`, rule(env, async (p) => careApproverCheck(p.ctx, rec, await env.at(p, permOf(approverPermOf(type)), node)).ok), { ...link, details: [...details, { label: 'Amount', value: String(o(d.approval).amount ?? '') }] });
        }
        if (type === 'custody' && s === 'pending_acceptance') return stage(`accept|${str(d.updatedAt).slice(0, 16)}`, `Accept custody of ${tag}`, only(env, str(data.custodian)), { ...link, details });
        if (type === 'custody' && s === 'return_requested') return stage(`return|${str(d.updatedAt).slice(0, 16)}`, `Confirm the return of ${tag}`, rule(env, async (p) => indep(p) && p.uid !== str(data.custodian) && (await env.at(p, 'AST.care.manage', node))), { ...link, details });
        if (s === 'returned') return stage(`returned|${str(d.updatedAt).slice(0, 16)}`, `Revise the returned ${type} ${str(d.code)}`, only(env, str(d.createdBy)), { ...link, details });
        if (s === 'submitted' && ['condition', 'decommission'].includes(type)) return stage(`review|${str(d.updatedAt).slice(0, 16)}`, `Approve or return the ${type === 'condition' ? 'condition assessment' : 'decommissioning'} ${str(d.code)}`, rule(env, async (p) => indep(p) && (await env.at(p, 'AST.care.approve', node))), { ...link, details });
        if (s === 'submitted' && type === 'basis') return stage(`basis|${str(d.updatedAt).slice(0, 16)}`, `Approve or return the book value basis ${str(d.code)}`, rule(env, async (p) => indep(p) && (await env.at(p, 'AST.value.approve', node))), { ...link, details });
        if (s === 'in_review') return stage(`review|${str(d.updatedAt).slice(0, 16)}`, `${type === 'valuation' ? 'Valuation review' : 'Impairment technical review'} of ${str(d.code)}`, rule(env, async (p) => indep(p) && (await env.at(p, 'AST.value.review', node))), { ...link, details });
        if (s === 'completed' && ['modification', 'decommission'].includes(type)) return stage(`verify|${str(d.updatedAt).slice(0, 16)}`, `Verify the completed ${type} ${str(d.code)}`, rule(env, async (p) => indep(p) && (await env.at(p, 'AST.care.approve', node))), { ...link, details });
        if (s === 'completed' && type === 'disposal') return stage(`confirm|${str(d.updatedAt).slice(0, 16)}`, `Confirm the disposal ${str(d.code)} and retire ${tag}`, rule(env, async (p) => indep(p) && (await env.at(p, 'AST.disposal.approve', node))), { ...link, details });
        return null;
    },
};

// ----- Asset verification counts and asset transfers -----

const astVerifications: Adapter = {
    key: 'ast.verification', module: 'Assets', label: 'Asset count session', link: 'asset_verification', linkLabel: 'Assets › Asset Verification & Audit',
    collection: (org) => `${root(org)}/ast_verifications`,
    statuses: ['submitted', 'approved'],
    routes: /^org\.ast\.verify\./,
    ref: (id, d) => str(d.code), title: (id, d) => `${str(d.code)} · ${str(o(d.plan).title)}`,
    by: lastBy,
    async stage(env, id, d) {
        const s = str(d.status), plan = o(d.plan), nodes = (Array.isArray(plan.scopeNodes) ? plan.scopeNodes : []).map(String);
        const sup = (Array.isArray(plan.supervisors) ? plan.supervisors : []).map(String);
        const link = { link: `asset_verification/${str(d.code)}`, linkLabel: `Assets › Verification › ${str(d.code)}` };
        type Who = Parameters<typeof env.at>[0];
        const atAll = async (p: Who, perm: string) => (await Promise.all(nodes.map((n) => env.at(p, perm, n)))).every(Boolean);
        if (s === 'submitted') return stage(`plan|${str(d.updatedAt).slice(0, 16)}`, `Approve the count session plan ${str(d.code)}`, rule(env, async (p) => p.uid !== str(d.createdBy) && p.uid !== str(d.submittedBy) && (await atAll(p, 'AST.verify.approve'))), link);
        if (s === 'approved') return stage(`start|${str(d.updatedAt).slice(0, 16)}`, `Start the count session ${str(d.code)} on ${str(plan.start)}`, only(env, ...sup), link);
        return null;
    },
};

// Count documents: print and confirm (supervisors), count (the counter of each open sheet), accept (a supervisor who
// did not count), chart of authority when assets are provided for (the last approval posts), post again after a failure.
const astVerifyDocs: Adapter = {
    key: 'ast.verification_doc', module: 'Assets', label: 'Asset count document', link: 'asset_verification', linkLabel: 'Assets › Asset Verification & Audit',
    collection: (org) => `${root(org)}/ast_verification_docs`,
    statuses: ['created', 'printed', 'counting', 'submitted', 'pending_approval', 'approved'],
    routes: /^org\.ast\.verify\./,
    ref: (id, d) => str(d.code), title: (id, d) => `${str(d.code)} · ${str(d.location)}`,
    by: lastBy,
    async stage(env, id, d) {
        const s = str(d.status), session = await getDoc(`${root(env.orgId)}/ast_verifications/${str(d.session)}`);
        if (!session || str(session.data.status) !== 'in_progress') return null;
        const plan = o(session.data.plan), nodes = (Array.isArray(plan.scopeNodes) ? plan.scopeNodes : []).map(String);
        const sup = (Array.isArray(plan.supervisors) ? plan.supervisors : []).map(String);
        const sheets = (Array.isArray(d.sheets) ? d.sheets : []).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
        const counters = sheets.map((x) => str(x.counter));
        const link = { link: `asset_verification/${str(d.code)}`, linkLabel: `Assets › Verification › ${str(d.code)}` };
        const { myPositions } = await import('./purchaseOrders');
        type Who = Parameters<typeof env.at>[0];
        const atAll = async (p: Who, perm: string) => (await Promise.all(nodes.map((n) => env.at(p, perm, n)))).every(Boolean);
        const superAdmin = (uid: string) => env.superAdmins.includes(uid);
        if (s === 'created' || s === 'printed') return stage(`print|${str(d.code)}|${s}`, `Print the count sheets of ${str(d.code)} and confirm printed`, only(env, ...sup), link);
        if (s === 'counting') {
            const open = sheets.filter((x) => str(x.status) === 'open').map((x) => str(x.counter));
            return open.length ? stage(`count|${str(d.countingAt).slice(0, 16)}|${open.join(',')}`, `Count ${str(d.code)} at ${str(d.location)} by ${str(plan.end)}: scan, then submit your signed sheet`, only(env, ...open), link) : null;
        }
        if (s === 'submitted') return stage(`accept|${str(d.submittedAt).slice(0, 16)}`, `Accept the count ${str(d.code)}: recount, post, or send for approval`,
            only(env, ...sup.filter((u) => !counters.includes(u) || superAdmin(u))), link);
        if (s === 'pending_approval') {
            const step = pendingStep(o(d.approval).steps);
            if (!step) return null;
            return stage(`level|${str(step.level)}|${str(o(d.approval).requestedAt)}`, `Approve ${str(d.code)}: assets not seen to provide for, level ${str(step.level)} (${str(step.positionTitle)})`,
                rule(env, async (p) => ![...counters, str(d.acceptedBy)].includes(p.uid) && myPositions(p.user).includes(str(step.positionCode)) && (await atAll(p, 'AST.verify.approve'))), link);
        }
        if (s === 'approved') return stage(`post|${str(d.updatedAt).slice(0, 16)}`, `Post ${str(d.code)} again: ${str(d.postError) || 'posting did not complete'}`, only(env, ...sup), link);
        return null;
    },
};

// Asset validation: a newly approved asset is activated once its label is issued, installed and scanned back.
const astValidation: Adapter = {
    key: 'ast.validation', module: 'Assets', label: 'Asset label validation', link: 'asset_verification', linkLabel: 'Assets › Asset Verification & Audit › Labels',
    collection: (org) => `${root(org)}/assets`, statuses: ['validation_pending'],
    routes: /^org\.(assets|ast\.labels)\./,
    ref: (id) => id, title: (id, d) => `Validate ${id} · ${str(d.name)}`,
    by: lastBy,
    async stage(env, id, d) {
        const label = await getDoc(`${root(env.orgId)}/ast_labels/${id}`);
        const node = str(d.nodeId);
        if (!label) return stage(`issue|${str(d.approvedAt)}`, `Issue and print the label of ${id}`, rule(env, async (p) => env.at(p, 'AST.label.issue', node)));
        return stage(`install|${Number(label.data.version)}`, `Install label v${Number(label.data.version)} on ${id} and scan it back`, rule(env, async (p) => p.uid !== str(label.data.issuedBy) && (await env.at(p, 'AST.label.install', node))));
    },
};

const astTransfers: Adapter = {
    key: 'ast.transfer', module: 'Assets', label: 'Asset transfer', link: 'asset_transfers', linkLabel: 'Assets › Asset Transfers & Movements',
    collection: (org) => `${root(org)}/ast_transfers`,
    statuses: ['pending_release', 'pending_acceptance', 'pending_approval', 'approved', 'in_transit', 'returning', 'on_loan'],
    routes: /^org\.ast\.transfers\./,
    ref: (id, d) => str(d.code), title: (id, d) => `${str(d.code)} · ${str(d.fromLabel)} → ${str(d.toLabel)}`,
    by: lastBy,
    async stage(env, id, d) {
        const s = str(d.status), from = str(d.fromNodeId), to = str(d.toNodeId), kind = str(d.kind);
        const link = { link: `asset_transfers/${str(d.code)}`, linkLabel: `Assets › Transfers › ${str(d.code)}` };
        const requesters = [str(d.createdBy), str(d.submittedBy)];
        const scansBy = (leg: string) => Object.values(o(o(d.scans)[leg])).map((x) => str(o(x).by));
        const { myPositions } = await import('./purchaseOrders');
        if (s === 'pending_release') return stage(`release|${str(d.updatedAt).slice(0, 16)}`, `Release ${str(d.code)} from ${str(d.fromLabel)}`, rule(env, async (p) => !requesters.includes(p.uid) && (await env.at(p, 'AST.transfer.approve', from))), link);
        if (s === 'pending_acceptance') return stage(`accept|${str(d.updatedAt).slice(0, 16)}`, `Accept ${str(d.code)} at ${str(d.toLabel)}`, rule(env, async (p) => ![...requesters, str(o(d.release).by)].includes(p.uid) && (await env.at(p, 'AST.transfer.approve', to))), link);
        if (s === 'pending_approval') {
            const step = pendingStep(o(d.approval).steps);
            if (!step) return null;
            return stage(`level|${str(step.level)}|${str(o(d.approval).requestedAt)}`, `Approve transfer ${str(d.code)} at level ${str(step.level)} (${str(step.positionTitle)})`,
                rule(env, async (p) => ![...requesters, str(o(d.release).by), str(o(d.acceptance).by)].includes(p.uid) && myPositions(p.user).includes(str(step.positionCode)) && ((await env.at(p, 'AST.transfer.approve', from)) || (await env.at(p, 'AST.transfer.approve', to)))), link);
        }
        if (s === 'approved') return stage(`dispatch|${str(d.updatedAt).slice(0, 16)}`, `Scan out the assets of ${str(d.code)} at ${str(d.fromLabel)}`, rule(env, async (p) => env.at(p, 'AST.transfer.execute', from)), link);
        if (s === 'in_transit' && kind !== 'repair') return stage(`receive|${str(d.updatedAt).slice(0, 16)}`, `Scan in the assets of ${str(d.code)} at ${str(d.toLabel)}`, rule(env, async (p) => !scansBy('dispatch').includes(p.uid) && (await env.at(p, 'AST.transfer.execute', to))), link);
        if (s === 'returning') return stage(`return|${str(d.updatedAt).slice(0, 16)}`, `Scan in the returned assets of ${str(d.code)} at ${str(d.fromLabel)}`, rule(env, async (p) => !scansBy('return_dispatch').includes(p.uid) && (await env.at(p, 'AST.transfer.execute', from))), link);
        if (s === 'on_loan' && str(d.returnDate) && str(d.returnDate) <= new Date().toISOString().slice(0, 10)) return stage(`due|${str(d.returnDate)}`, `${str(d.code)} is due back on ${str(d.returnDate)}`, rule(env, async (p) => env.at(p, 'AST.transfer.execute', kind === 'loan' ? to : from)), link);
        return null;
    },
};

const documents: Adapter = {
    key: 'doc.document', module: 'Documents', label: 'Controlled document',
    collection: (org) => `${root(org)}/drkms_documents`, statuses: ['in_review', 'technical_verified'],
    routes: /^drkms\./,
    link: 'doc_review', linkLabel: 'Documents › Review & approvals',
    ref: (id, d) => str(d.documentNumber) || str(d.code) || id, title: (id, d) => `Document ${str(d.documentNumber) || id} · ${str(d.title)}`,
    async stage(env, id, d) {
        const node = str(o(d.scope).nodeId);
        if (str(d.status) === 'in_review') return stage(`review|${str(d.submittedAt)}`, 'Review: verify, return or reject', rule(env, async (p) => p.uid !== str(d.createdBy) && p.uid !== str(d.submittedBy) && (await env.at(p, 'ADM.document_review', node))));
        const slots = await listDocs(`${root(env.orgId)}/drkms_documents/${id}/signature_slots`).catch(() => []);
        const waiting = slots.filter((s) => str(s.data.status) !== 'signed').map((s) => str(s.data.signerUid));
        if (!waiting.length) return null;
        return stage(`sign|${str(d.verifiedAt) || str(d.updatedAt).slice(0, 10)}`, 'Sign off the verified document', only(env, ...waiting), { link: 'doc_my_signatures', linkLabel: 'Documents › My signatures' });
    },
};

const governance: Adapter = {
    key: 'gov.approval', module: 'Governance', label: 'Transaction approval',
    collection: (org) => `${root(org)}/governance_approvals`, statuses: ['pending'],
    routes: /^org\.governance\./,
    link: 'my_workflow', linkLabel: 'My Workflow',
    ref: (id, d) => str(d.code) || id, title: (id, d) => `Approval for ${str(d.handlerName) || str(d.code)}`,
    async stage(env, id, d) {
        const voted = objs(d.votes).map((v) => str(v.uid));
        const eligible = [...new Set(objs(d.steps).flatMap((s) => ids(s.eligibleUserIds)))].filter((u) => !voted.includes(u) && u !== str(d.requestedBy));
        return stage(`pending|${str(d.createdAt)}`, 'Approve or reject the transaction', only(env, ...eligible), { details: [{ label: 'Reason', value: str(d.reason) }] });
    },
};

const hrRules: Adapter = {
    key: 'hr.access_rules', module: 'Human Resources', label: 'HR access rules change',
    collection: (org) => `${root(org)}/hr_access_rules`, live: (d) => !!str(d.proposedBy) && (str(d.status) || 'pending') === 'pending',
    routes: /^org\.hr\.access_rules/,
    link: 'my_workflow', linkLabel: 'Human Resources › Access rules',
    ref: () => 'HR access rules', title: () => 'Proposed HR access rules',
    async stage(env, id, d) {
        if (id !== 'pending') return null;
        return stage(`review|${str(d.proposedAt)}`, 'Review the proposed access rules', rule(env, (p) => p.uid !== str(d.proposedBy) && env.holds(p, 'HRM.rules.approve')));
    },
};

const hrSetups: Adapter = {
    key: 'hr.performance_setup', module: 'Human Resources', label: 'Assessment set-up of a job role',
    collection: (org) => `${root(org)}/hr_performance`, statuses: ['submitted'],
    routes: /^org\.hr\.performance/,
    link: 'hr/HR12', linkLabel: 'Human Resources › Performance',
    ref: (id) => id, title: (id, d) => `Assessment set-up, ${str(d.title) || id}`,
    stage: async (env, id, d) => stage(`approve|${str(d.submittedAt)}`, 'Approve or return the assessment set-up', rule(env, (p) => p.uid !== str(d.submittedBy) && env.holds(p, 'HRM.performance.approve')), { link: `hr/HR12/setup/${id}`, details: [{ label: 'Prepared by', value: str(d.submittedByName) }] }),
};
/** A review: the employee answers when it is due, the assessor confirms, the employee signs. */
const hrReviews: Adapter = {
    key: 'hr.capability', module: 'Human Resources', label: 'Capability review',
    collection: (org) => `${root(org)}/hr_capability`, live: (d) => str(d.status) === 'running' && (str(d.state) !== 'open' || str(d.due) <= new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)),
    routes: /^org\.hr\.capability/, statusField: 'state',
    link: 'hr/HR12', linkLabel: 'Human Resources › Performance',
    ref: (id, d) => `${str(d.name)}, month ${Number(d.month) || 0}`, title: (id, d) => `Capability review of ${str(d.name)}`,
    async stage(env, id, d) {
        const s = str(d.state), step: Record<string, [string, string]> = { open: ['Answer your self-assessment', id], submitted: ['Confirm the self-assessment and close the review', str(d.assessorUid)], reviewed: ['Read and sign your review', id] }, x = step[s]; if (!x || !x[1]) return null;
        return stage(`${s}|${Number(d.cycle)}|${Number(d.month)}|${s === 'open' ? str(d.due) : str(d.stamp)}`, x[0], only(env, x[1]), { link: `hr/HR12/person/${id}`, details: [{ label: 'Due', value: str(d.due) }] });
    },
};
const hrActions: Adapter = {
    key: 'hr.development_action', module: 'Human Resources', label: 'Development action',
    collection: (org) => `${root(org)}/hr_development_actions`, statuses: ['open', 'done'],
    routes: /^org\.hr\.capability/,
    link: 'hr/HR12', linkLabel: 'Human Resources › Performance',
    ref: (id, d) => str(d.name), title: (id, d) => str(d.action).slice(0, 120),
    stage: async (env, id, d) => stage(`${str(d.status)}|${str(d.status) === 'done' ? str(d.doneAt) : str(d.returned) ? str(d.stamp) : str(d.due)}`, str(d.status) === 'done' ? 'Check the result and close the action' : 'Do the action and report the result', only(env, str(d.status) === 'done' ? str(d.assessorUid) : str(d.uid)), { link: `hr/HR12/person/${str(d.uid)}`, details: [{ label: 'Due', value: str(d.due) }] }),
};

// ----- Organization maturity -----

const MAT_LINK = { module: 'Organization Maturity' };
const matPeople = async () => await import('../src/shared/maturityPeople');
/** Who does the work of a role today: the key people, or their backup during a handover. */
const matActing = async (env: Env, record: Obj, role: 'site' | 'sponsor' | 'champion' | 'assessee' | 'assessor' | 'moderator', section?: Obj) => { const m = await matPeople(); return m.acting(m.teamOf(record, role, section), await matToday(env)); };
const matSite = async (env: Env, id: string): Promise<Obj> => o((await getDoc(`${root(env.orgId)}/maturity_sites/${id}`))?.data);
const matToday = async (env: Env) => (await import('./maturity')).todayOf(env);
const addDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** The program owners of an area, or the next one above while nobody is appointed. */
const matOwners = async (env: Env, section: Obj, code: string, siteId: string): Promise<string[]> => { const m = await matPeople(), today = await matToday(env); for (const role of ['assessee', 'champion'] as const) { const l = m.actingIn(o(o(section.programs)[code]), role, section, today); if (l.length) return l; } const l = await matActing(env, await matSite(env, siteId), 'site'); return l.length ? l : (await (await import('./maturityAccess')).maturityCoordinators(env.orgId)).all; };
const maturityRuns: Adapter = {
    key: 'mat.assessment', ...MAT_LINK, label: 'Maturity assessment',
    collection: (org) => `${root(org)}/maturity_runs`, statuses: ['created', 'active', 'under_review'],
    // Saving one criterion is left to the sweep, so answering and scoring stay fast.
    routes: /^org\.maturity\.(team\.(propose|decide|confirm_all)|create|start|delete|assign|lock|submit|review|owner\.week|calendar\.save|section\.save|section\.appoint|site\.save|coordinators\.save|rules\.save|handover\.save|handover\.end)$/,
    link: 'maturity/assessments', linkLabel: 'Organization Maturity › Assessments',
    ref: (id, d) => `${str(d.programName)} · ${str(d.sectionName)}`, title: (id, d) => `${str(d.programName)}: ${str(d.sectionName)}, ${str(d.siteName)}`,
    stage: async (env, id, d) => (await maturityRuns.stages!(env, id, d))[0] ?? null,
    async stages(env, id, d) {
        const today = await matToday(env), due = str(d.scheduledDate) <= today, s = str(d.status), returned = str(d.returnedAt), out: Stage[] = [];
        const extra: Partial<Stage> = { link: `maturity/assessment/${id}`, owner: str(d.createdBy), details: [{ label: 'Cost center', value: str(d.sectionName) }, { label: 'Due', value: str(d.scheduledDate) }] };
        // It starts by itself on the opening day.
        if (s === 'created') return [];
        const assign = () => stage(`assign|${str(d.scheduledDate)}`, 'Name the assessor and the moderator', async () => env.uids(...(await (await import('./maturityAccess')).maturityCoordinators(env.orgId)).all), extra);
        const [assessors, moderators] = [await matActing(env, d, 'assessor'), await matActing(env, d, 'moderator')], m = await matPeople(), rules = m.readRules(o((await getDoc(`${root(env.orgId)}/maturity_settings/main`))?.data).peopleRules);
        if (rules && assessors.length && (['assessor', 'moderator'] as const).some((role) => m.missingBackups(m.teamOf(d, role), role, rules) > 0)) out.push({ ...assign(), key: 'backups', label: 'Name the backups of the assessor and the moderator' });
        if (s === 'under_review') return [...out, moderators.length ? stage(`review|${str(d.submittedAt)}`, 'Review the scores, then close or return the assessment', only(env, ...moderators), extra) : assign()];
        const section = o((await getDoc(`${root(env.orgId)}/maturity_sections/${str(d.sectionId)}`))?.data);
        // Nobody appointed: the next one above does it.
        const chain = () => matOwners(env, section, str(d.programCode), str(d.siteId));
        const grace = str(d.lockedAt) ? '' : str(d.graceUntil);
        if (!str(d.lockedAt) && Number(d.teamWaits) > 0) out.push(stage(grace ? 'team|last' : 'team', grace ? 'Last day: confirm what your team proposes, or it does not count' : 'Confirm what your team proposes', async () => env.uids(...await chain()), extra));
        if (!str(d.lockedAt) && !grace) out.push(stage('answer', 'Answer the criteria, add the proof and submit', async () => env.uids(...await chain()), extra));
        if ((due || str(d.lockedAt)) && (!assessors.length || !moderators.length)) out.push(assign());
        if (assessors.length && str(d.lockedAt)) out.push(returned ? stage(`returned|${returned}`, 'Correct the returned scores and submit them again', only(env, ...assessors), { ...extra, details: [...extra.details!, { label: 'Reason', value: str(d.reviewNote) }] }) : stage(`score|${assessors.join('+')}`, 'Finish the scores and submit them', only(env, ...assessors), extra));
        return out;
    },
};
/** The people of a cost center: whoever is missing is asked for. The assessments themselves are created by the calendar. */
const maturityPlans: Adapter = {
    key: 'mat.plan', ...MAT_LINK, label: 'Maturity people of a cost center',
    collection: (org) => `${root(org)}/maturity_sections`, live: (d) => d.included === true && str(d.level) === 'cost_center',
    routes: /^org\.maturity\.(create|discard|review|section\.save|section\.appoint|site\.save|calendar\.save|request\.decide|adopt|rules\.save|handover\.save|handover\.end)$/,
    link: 'maturity/setup', linkLabel: 'Organization Maturity › Cost centers',
    ref: (id, d) => str(d.name) || id, title: (id, d) => `Maturity of ${str(d.name)}, ${str(d.siteName)}`,
    stage: async (env, id, d) => (await maturityPlans.stages!(env, id, d))[0] ?? null,
    async stages(env, id, d) {
        const today = await matToday(env), out: Stage[] = [], settings = o((await getDoc(`${root(env.orgId)}/maturity_settings/main`))?.data), site = await matSite(env, str(d.siteId));
        const taking = Object.values(o(d.programs)).map(o).filter((p) => p.included === true), leads = await matActing(env, site, 'site'), lead = async () => env.uids(...leads);
        const { missingBackups, missingKeys, readRules, teamOf } = await matPeople(), rules = readRules(settings.peopleRules), lacks = (f: typeof missingKeys) => taking.some((p) => (['champion', 'assessee'] as const).some((role) => f(teamOf(p, role, d), role, rules) > 0));
        const appoint = lacks(missingKeys) ? ['people', 'Appoint the program owners and champions'] : lacks(missingBackups) ? ['backups', 'Appoint the backups of the program owners and champions'] : null;
        if (appoint) out.push(stage(appoint[0], appoint[1], lead, { link: `maturity/section_people/${id}`, linkLabel: 'Organization Maturity › People' }));
        return out;
    },
};
/** Another timing or KPI that a site asks for: someone else than the person who asked decides. */
const maturityRequests: Adapter = {
    key: 'mat.request', ...MAT_LINK, label: 'Maturity timing or KPI request',
    collection: (org) => `${root(org)}/maturity_requests`, statuses: ['pending'],
    routes: /^org\.maturity\.request\./,
    link: 'maturity/requests', linkLabel: 'Organization Maturity › Requests',
    ref: (id, d) => [str(d.programName), str(d.sectionName) || str(d.siteName)].filter(Boolean).join(' · ') || id, title: (id, d) => `${str(d.kind) === 'calendar' ? 'Own timing' : `KPI of ${str(d.programName)}`}: ${[str(d.sectionName), str(d.siteName)].filter(Boolean).join(', ')}`,
    stage: async (env, id, d) => stage(`approve|${str(d.at)}`, str(d.kind) === 'calendar' ? 'Approve or return the timing of the site' : 'Approve or return the KPI', async () => env.uids(...(await (await import('./maturityAccess')).maturityCoordinators(env.orgId)).all.filter((u) => u !== str(d.by))), { link: `maturity/requests/${id}`, owner: str(d.by), details: [{ label: 'Site', value: str(d.siteName) }, { label: 'Reason', value: str(d.reason) }] }),
};
/** The people of a site: the one above is asked for whoever is missing, a backup as well. */
const maturitySites: Adapter = {
    key: 'mat.site', ...MAT_LINK, label: 'Maturity people of a site',
    collection: (org) => `${root(org)}/maturity_sites`, live: () => true,
    routes: /^org\.maturity\.(site\.save|rules\.save|handover\.save|handover\.end)$/,
    link: 'maturity/people', linkLabel: 'Organization Maturity › People',
    ref: (id, d) => str(d.siteName) || id, title: (id, d) => `Maturity people of ${str(d.siteName) || id}`,
    stage: async (env, id, d) => (await maturitySites.stages!(env, id, d))[0] ?? null,
    async stages(env, id, d) {
        const m = await matPeople(), rules = m.readRules(o((await getDoc(`${root(env.orgId)}/maturity_settings/main`))?.data).peopleRules), out: Stage[] = []; if (!rules) return out;
        const lacks = (role: 'site' | 'sponsor') => m.missingKeys(m.teamOf(d, role), role, rules) + m.missingBackups(m.teamOf(d, role), role, rules) > 0, extra: Partial<Stage> = { link: `maturity/site_people/${id}` };
        if (lacks('site')) out.push(stage('site', 'Appoint the site coordinators and their backups', async () => env.uids(...(await (await import('./maturityAccess')).maturityCoordinators(env.orgId)).all), extra));
        if (lacks('sponsor')) out.push(stage('sponsor', 'Appoint the program sponsors and their backups', only(env, ...await matActing(env, d, 'site')), extra));
        return out;
    },
};
const maturityActions: Adapter = {
    key: 'mat.action', ...MAT_LINK, label: 'Improvement action',
    collection: (org) => `${root(org)}/maturity_actions`, statuses: ['open', 'verification'], live: (d) => !!str(d.sectionId),
    routes: /^org\.maturity\.(plan$|submit$|review$|suggestion\.decide$|action\.|handover\.|section\.appoint$|site\.save$)/,
    link: 'maturity/actions', linkLabel: 'Organization Maturity › Improvement actions',
    ref: (id, d) => str(d.criterionCode) || id, title: (id, d) => str(d.title).slice(0, 160),
    stage: async (env, id, d) => (await maturityActions.stages!(env, id, d))[0] ?? null,
    async stages(env, id, d) {
        const extra: Partial<Stage> = { link: `maturity/actions/${id}`, details: [{ label: 'Due', value: str(d.dueDate) }], owner: str(d.owner) || str(d.createdBy) }, site = await matSite(env, str(d.siteId));
        const out: Stage[] = [];
        if (str(d.status) === 'open') {
            const back = str(d.verificationNote);
            out.push(stage(back ? `returned|${str(d.verifiedAt)}` : 'do', back ? 'Correct the returned action and submit it again' : 'Do the action and submit the evidence', only(env, str(d.owner)), back ? { ...extra, details: [...extra.details!, { label: 'Reason', value: back }] } : extra));
        } else {
            const section = o((await getDoc(`${root(env.orgId)}/maturity_sections/${str(d.sectionId)}`))?.data), never = [str(d.owner), str(d.submittedBy)];
            out.push(stage(`verify|${str(d.submittedAt)}`, 'Verify the evidence and close the action', only(env, ...new Set([...await matActing(env, o(o(section.programs)[str(d.programCode)]), 'champion'), ...await matActing(env, site, 'site')].filter((u) => !never.includes(u)))), extra));
        }
        // The sponsors decide nothing; they are told at once of a danger to life, and when an action is late, until it closes.
        const sponsors = await matActing(env, site, 'sponsor');
        if (d.danger === true && sponsors.length) out.push(stage(`danger|${str(d.createdAt)}`, 'Danger to life: see that it is solved by the next day, and give what is needed', only(env, ...sponsors), extra));
        if (str(d.dueDate) < await matToday(env) && sponsors.length) out.push(stage(`late|${str(d.dueDate)}`, 'Overdue: follow it up with the owner', only(env, ...sponsors), extra));
        return out;
    },
};

/** What a visitor proposes waits for the program owner, who makes it an action or declines it with a reason. */
const maturitySuggestions: Adapter = {
    key: 'mat.suggestion', ...MAT_LINK, label: 'Maturity suggestion',
    collection: (org) => `${root(org)}/maturity_suggestions`, statuses: ['new'],
    routes: /^org\.maturity\.(suggestion\.|section\.appoint$|handover\.)/,
    link: 'maturity/assessments', linkLabel: 'Organization Maturity › Assessments',
    ref: (id, d) => str(d.criterionCode) || id, title: (id, d) => `Suggestion for ${str(d.programName)}, ${str(d.sectionName)}: ${str(d.text).slice(0, 100)}`,
    stage: async (env, id, d) => { const section = o((await getDoc(`${root(env.orgId)}/maturity_sections/${str(d.sectionId)}`))?.data); return stage('decide', 'Make it an action, or decline it with a reason', async () => env.uids(...await matOwners(env, section, str(d.programCode), str(d.siteId))), { link: `maturity/assessment/${str(d.runId)}`, owner: str(d.by), details: [{ label: 'Criterion', value: str(d.criterionTitle) }, { label: 'Suggestion', value: str(d.text) }] }); },
};
/** A closed assessment that was drawn for an independent second look. */
const maturityAssurance: Adapter = {
    key: 'mat.assurance', ...MAT_LINK, label: 'Maturity assurance review',
    collection: (org) => `${root(org)}/maturity_assurance`, statuses: ['open'],
    routes: /^org\.maturity\.(review$|assurance\.save$|setup\.save$)/,
    link: 'maturity/my', linkLabel: 'Organization Maturity › My maturity',
    ref: (id, d) => `${str(d.programName)} · ${str(d.sectionName)}`, title: (id, d) => `Assurance review: ${str(d.programName)}, ${str(d.sectionName)}, ${str(d.siteName)}`,
    stage: async (env, id, d) => { const settings = o((await getDoc(`${root(env.orgId)}/maturity_settings/main`))?.data), never = Array.isArray(d.never) ? d.never.map(str) : [], list = (Array.isArray(settings.assurers) ? settings.assurers.map(str) : []).filter((u) => !never.includes(u)); return stage('review', 'Score the sample again, without seeing the levels', only(env, ...list), { link: `maturity/assurance/${id}`, details: [{ label: 'Due', value: str(d.dueDate) }] }); },
};

/** Personal maturity KPIs count in the performance review once the person confirmed them; the manager decides on an objection. */
const maturityAgreements: Adapter = {
    key: 'mat.kpi', ...MAT_LINK, label: 'Maturity KPIs',
    collection: (org) => `${root(org)}/maturity_kpi_agreements`, statuses: ['open', 'objected'],
    routes: /^org\.maturity\.(kpi\.|assign$|review$|section\.appoint$|site\.save$|setup\.save$|coordinators\.save$|handover\.)/,
    link: 'maturity/my', linkLabel: 'Organization Maturity › My maturity',
    ref: (id) => id, title: () => 'KPIs of a maturity role',
    stage: async (env, id, d) => (await maturityAgreements.stages!(env, id, d))[0] ?? null,
    async stages(env, id, d) {
        const items = Object.entries(o(d.items)).map(([code, a]) => ({ code, ...o(a) })) as Obj[], open = items.filter((a) => a.state === 'open'), against = items.filter((a) => a.state === 'objected'), out: Stage[] = [];
        if (open.length) out.push(stage(`answer|${str(d.askedAt)}`, 'Confirm your maturity KPIs, or object', only(env, id), { details: [{ label: 'KPIs', value: `${open.length}` }] }));
        if (against.length) out.push(stage(`decide|${against.map((a) => str(a.at)).sort().at(-1)}`, 'Decide on the objection to a maturity KPI', async () => { const manager = await (await import('./hrCapability')).managerOfPerson(env.orgId, id); return env.uids(...(manager ? [manager] : (await (await import('./maturityAccess')).maturityCoordinators(env.orgId)).all.filter((u) => u !== id))); }, { owner: id, details: against.map((a) => ({ label: str(a.code), value: str(a.note) })) }));
        return out;
    },
};

/** A program owner asks a colleague to join the team; the person accepts or declines. */
const maturityTeams: Adapter = {
    key: 'mat.team', ...MAT_LINK, label: 'Maturity team',
    collection: (org) => `${root(org)}/maturity_team`, statuses: ['asked', 'moved'],
    routes: /^org\.maturity\.(team\.|section\.)/,
    link: 'maturity/my', linkLabel: 'Organization Maturity › My maturity',
    ref: (id, d) => `${str(d.programName)} · ${str(d.sectionName)}`, title: (id, d) => `Team for ${str(d.programName)}, ${str(d.sectionName)}, ${str(d.siteName)}`,
    stage: async (env, id, d) => str(d.status) === 'moved' ? stage(`moved|${str(d.endedAt)}`, 'Someone left your team. Read it, and ask someone else if you need to', async () => env.uids(...await matOwners(env, o((await getDoc(`${root(env.orgId)}/maturity_sections/${str(d.sectionId)}`))?.data), str(d.programCode), str(d.siteId))), { details: [{ label: 'Program', value: str(d.programName) }, { label: 'Cost center', value: str(d.sectionName) }, { label: 'Reason', value: str(d.reason) }] }) : stage(`answer|${str(d.at)}`, 'Accept or decline the request to join the team', only(env, str(d.uid)), { owner: str(d.by), details: [{ label: 'Program', value: str(d.programName) }, { label: 'Cost center', value: str(d.sectionName) }, ...(str(d.duty) ? [{ label: 'Your duty', value: str(d.duty) }] : [])] }),
};
/** A question on one criterion waits for the person who was asked, and the answer waits for the program owner. */
const maturityConsults: Adapter = {
    key: 'mat.consult', ...MAT_LINK, label: 'Maturity advice',
    collection: (org) => `${root(org)}/maturity_consults`, statuses: ['open', 'answered'],
    routes: /^org\.maturity\.(consult\.|review$|section\.appoint$|handover\.)/,
    link: 'maturity/assessments', linkLabel: 'Organization Maturity › Assessments',
    ref: (id, d) => str(d.criterionCode) || id, title: (id, d) => `Advice on "${str(d.criterionTitle)}", ${str(d.programName)}, ${str(d.sectionName)}`,
    stage: async (env, id, d) => {
        const last = (Array.isArray(d.messages) ? d.messages.map(o) : []).at(-1) ?? {}, extra: Partial<Stage> = { link: `maturity/consult/${id}`, owner: str(d.by), details: [{ label: 'Criterion', value: str(d.criterionTitle) }, { label: str(d.status) === 'open' ? 'Question' : 'Answer', value: [({ approve: 'Approves.', disapprove: 'Disapproves.', comment: '' } as Record<string, string>)[str(last.verdict)] ?? '', str(last.text)].filter(Boolean).join(' ') }, ...(str(d.status) === 'open' ? [{ label: 'Answer by', value: str(d.dueDate) }] : [])] };
        if (str(d.status) === 'open') return stage(`reply|${str(last.at)}`, 'Give your advice: approve, disapprove or comment', only(env, str(d.to)), extra);
        const section = o((await getDoc(`${root(env.orgId)}/maturity_sections/${str(d.sectionId)}`))?.data); return stage(`decide|${str(last.at)}`, 'Make the advice an action, ask again or close it', async () => env.uids(...await matOwners(env, section, str(d.programCode), str(d.siteId))), extra);
    },
};

export const ADAPTERS: Adapter[] = [
    maturityTeams, maturityConsults, maturitySuggestions, maturityAssurance, maturityAgreements,
    requirements, requirementAccounts, requirementMaterials, orders, requisitions, vendors, screenings, supplierAccess, conduct, connections, assetReceipts, tenders, tenderInterests, complaints, agreements, serviceTerms, serviceJobs, serviceHours, renewals, invited, supplierEvaluations,
    apDoc('fin.ap_invoice', 'ap_invoices', 'Supplier invoice', 'FIN.ap.approve'),
    apDoc('fin.ap_payment', 'ap_payments', 'Supplier payment', 'FIN.ap.payapprove'),
    apDoc('fin.receipt_adjustment', 'receipt_adjustments', 'Receipt adjustment', 'FIN.receipt.approve'),
    quotationSteps,
    purchaseDoc('emergency', 'prc.emergency', 'emergency_purchases', 'Emergency purchase', 'emergency_purchases', 'Procurement › Emergency purchases', ['pending_approval']),
    purchaseDoc('budget', 'prc.budget_request', 'purchase_budget_requests', 'Budget request', 'purchase_budgets', 'Procurement › Budget requests', ['pending_approval']),
    purchaseDoc('inspection', 'prc.inspection', 'goods_inspections', 'Goods inspection', 'goods_checks', 'Procurement › Goods checks', ['waiting'], { waiting: 'inspect|Inspect the goods in quarantine' }),
    purchaseDoc('unit', 'prc.unit_conversion', 'unit_conversions', 'Unit conversion', 'goods_checks', 'Procurement › Goods checks', ['waiting'], { waiting: 'approveUnit|Approve or reject the unit conversion' }),
    purchaseDoc('return', 'prc.supplier_return', 'supplier_returns', 'Return to supplier', 'supplier_returns', 'Procurement › Returns', ['pending_approval', 'returned'], { returned: 'credit|Record the credit note of the supplier' }),
    purchaseDoc('credit', 'fin.supplier_credit', 'supplier_credits', 'Supplier credit note', 'fin_advances', 'Finance › Advances and credit notes', ['pending_approval']),
    purchaseDoc('advance', 'fin.supplier_advance', 'supplier_advances', 'Supplier advance', 'fin_advances', 'Finance › Advances and credit notes', ['pending_approval', 'approved'], { approved: 'payAdvance|Pay the approved advance' }),
    purchaseDoc('voucher', 'prc.petty_cash', 'petty_cash_vouchers', 'Petty cash request', 'petty_cash', 'Procurement › Petty cash', ['pending_approval', 'approved', 'paid_out', 'receipts'], { approved: 'payCash|Give the approved cash', paid_out: 'settle|Hand in the receipts', receipts: 'checkReceipts|Check the receipts' }),
    purchaseDoc('topup', 'prc.petty_topup', 'petty_cash_topups', 'Petty cash top-up', 'petty_cash', 'Procurement › Petty cash', ['pending_approval']),
    finRequests,
    materialFlow('inv.material_creation', 'materials', 'Material creation'),
    materialFlow('inv.material_extension', 'material_extensions', 'Material extension'),
    stockAdjustments, stockTransfers, productionOrders, genericRequests, stockTake, forecastProposals, criticality,
    plnDemand, mfgMaster('boms'), mfgMaster('routings'), plnPlans, plnRequirements,
    maintenance('wr'), maintenance('wo'),
    assets, astNeeds, astCriticality, astPlans, astStrategy, astCases, prjIdeas, prjPrices, prjBudgets, prjHandover, prjPlans, prjWorkContracts, prjWorkDays, prjWorkOvertime, prjScopes, prjPhases, prjMilestones, prjMilestoneMoney, prjOrderFunds, prjSteps, prjProofs, prjGroups, prjPackages, prjRfps, prjAssetRequests, prjCosts, prjProjects, prjEntries, astRecords, astVerifications, astVerifyDocs, astValidation, astTransfers, documents, governance, hrRules, hrSetups, hrReviews, hrActions, maturityRuns, maturityPlans, maturityRequests, maturitySites, maturityActions,
];
/** Organization-level lookups used by adapters, exposed for tests. */
export const _internals = { pendingStep, approvedBy, countersOf, getDoc };
