import { HttpError, fieldEq, getDoc, listDocs, nowIso, runQuery, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { nextOrgCounter } from './positions';
import { bypass } from './testModeCore';
import { isTest, testMark } from './testRecords';
import { lensOf } from './currencyView';
import { PROCUREMENT_UNITS } from './procurementUnits';
import { leOf, materialIn, nameOf, permAt, physicalOf, round2, round4, scopeOf, stockValOf, unitsOf, withLock, type Scope, type Unit, type Write } from './finCore';
import { day, entityFor, limitsView, logLine, moveRules, moveStock, o, objs, outValue, sign, stepsFor, turnOf, type Move, type Obj, type Turn } from './stockMovement';

// ---------------------------------------------------------------------------
// Transfers between warehouses of one legal entity.
//
//   request -> approved along the chart of authority -> dispatched -> received, in one or more receipts
//                                                    Dr in transit    Dr inventory of the receiving warehouse
//                                                    Cr inventory     Cr in transit
//   what never arrives is decided by an approver who neither sent nor received it: lost (Dr stock differences, Cr in transit)
//   or back in the sending warehouse. Goods on the way always keep the value they left with.
//
//   organizations/{org}/stock_transfers/{TRF00000001}
// ---------------------------------------------------------------------------

const col = (orgId: string) => `organizations/${orgId}/stock_transfers`, pathOf = (orgId: string, id: string) => `${col(orgId)}/${id}`;
const UNIT = new Map(PROCUREMENT_UNITS.map((u) => [u.code, u.label])), unitName = (code: string) => UNIT.get(code) ?? code;
const TID = /^TRF\d{8}$/;
export const TRANSFER_STATUS: Record<string, string> = { pending_approval: 'Waits for approval', returned: 'Returned to the requester', approved: 'Ready to send', in_transit: 'On the way', short: 'Missing goods to decide', received: 'Received', cancelled: 'Cancelled' };
export const TRANSFER_OPEN = ['pending_approval', 'returned', 'approved', 'in_transit', 'short'];

interface Eye { units: Map<string, Unit>; scope: Scope }
const eyeOf = async (ctx: OrgContext): Promise<Eye> => { const [units, scope] = await Promise.all([unitsOf(ctx.orgId), scopeOf(ctx)]); return { units, scope }; };
const at = (ctx: OrgContext, e: Eye, perm: string, node: string) => permAt(ctx, perm, node, e.units, e.scope);
const RIGHTS = ['INV.transfer.view', 'INV.transfer.request', 'INV.transfer.approve', 'INV.transfer.dispatch', 'INV.transfer.receive'];
const sees = (ctx: OrgContext, e: Eye, d: Obj) => str(d.createdBy) === ctx.uid || [str(d.fromId), str(d.toId)].some((w) => RIGHTS.some((p) => at(ctx, e, p, w)));
const seesMoney = (ctx: OrgContext, e: Eye, d: Obj) => ['INV.transfer.approve', 'FIN.journal.view'].some((p) => at(ctx, e, p, str(d.fromId)));
const people = (d: Obj) => ({ sender: str(o(d.dispatch).by), receivers: objs(d.receipts).map((r) => str(r.by)) });

export function transferTurn(ctx: OrgContext, e: Eye, d: Obj): Turn {
    const right = at(ctx, e, 'INV.transfer.approve', str(d.fromId)), who = people(d);
    if (str(d.status) === 'short') return turnOf(ctx, { waiting: true, right, steps: o(d.shortage).steps, amount: Number(o(d.shortage).value) || 0, makers: [who.sender, ...who.receivers], makerWhy: 'You sent or received these goods, so someone else must decide.' });
    return turnOf(ctx, { waiting: str(d.status) === 'pending_approval', right, steps: d.steps, amount: Number(d.value) || 0, makers: [str(d.createdBy)], makerWhy: 'You asked for this transfer, so someone else must approve it.' });
}
/** What this person can do now. The screens and the to-dos use the same answer as the routes. */
export function transferCan(ctx: OrgContext, e: Eye, d: Obj) {
    const s = str(d.status), test = ctx.testMode === true, turn = transferTurn(ctx, e, d), approvers = objs(d.steps).map((x) => str(x.by)).concat(str(d.approvedBy));
    return {
        edit: s === 'returned' && str(d.createdBy) === ctx.uid,
        decide: turn.ok,
        dispatch: s === 'approved' && at(ctx, e, 'INV.transfer.dispatch', str(d.fromId)) && (test || !approvers.includes(ctx.uid)),
        receive: s === 'in_transit' && at(ctx, e, 'INV.transfer.receive', str(d.toId)) && (test || people(d).sender !== ctx.uid),
        cancel: ['pending_approval', 'returned', 'approved'].includes(s) && (str(d.createdBy) === ctx.uid || at(ctx, e, 'INV.transfer.approve', str(d.fromId))),
        why: turn.why || (s === 'approved' && approvers.includes(ctx.uid) ? 'You approved this transfer, so someone else must send it.' : s === 'in_transit' && people(d).sender === ctx.uid ? 'You sent these goods, so someone else must receive them.' : ''),
    };
}
async function load(ctx: OrgContext, raw: unknown, version?: unknown): Promise<{ doc: Doc; e: Eye }> {
    const id = str(raw), e = await eyeOf(ctx), doc = TID.test(id) ? await getDoc(pathOf(ctx.orgId, id)) : null;
    if (!doc || !sees(ctx, e, doc.data)) throw new HttpError(404, 'Transfer not found.');
    if (version !== undefined && Number(version) !== Number(doc.data.version)) throw new HttpError(409, 'This transfer changed since you opened it. Open it again.');
    return { doc, e };
}
const left = (l: Obj) => round4((Number(l.sent) || 0) - (Number(l.got) || 0) - (Number(l.lost) || 0) - (Number(l.back) || 0));
const leftValue = (l: Obj) => round2((Number(l.sentValue) || 0) - (Number(l.gotValue) || 0) - (Number(l.lostValue) || 0) - (Number(l.backValue) || 0));
/** The value of a part of what is on the way. The last part takes what is left, so nothing stays behind. */
const share = (l: Obj, qty: number) => (Math.abs(qty - left(l)) < 1e-6 ? leftValue(l) : round2((leftValue(l) * qty) / left(l)));

export function view(ctx: OrgContext, e: Eye, d: Obj, id: string) {
    const money = seesMoney(ctx, e, d), hide = (n: unknown) => (money ? Number(n) || 0 : null), turn = transferTurn(ctx, e, d);
    return {
        id, status: str(d.status), statusLabel: TRANSFER_STATUS[str(d.status)] ?? str(d.status), version: Number(d.version) || 0, test: isTest(d), fromId: str(d.fromId), fromName: str(d.fromName), toId: str(d.toId), toName: str(d.toName), reason: str(d.reason), neededOn: str(d.neededOn), currency: str(d.currency),
        value: hide(d.value), onTheWay: money ? round2(objs(d.lines).reduce((t, l) => t + leftValue(l), 0)) : null, createdByName: str(d.createdByName), createdAt: str(d.createdAt), updatedAt: str(d.updatedAt), returnReason: str(d.returnReason),
        lines: objs(d.lines).map((l) => ({ no: Number(l.no), materialId: str(l.materialId), number: str(l.number), name: str(l.name), uom: unitName(str(l.uom)), asked: Number(l.asked) || 0, sent: Number(l.sent) || 0, got: Number(l.got) || 0, lost: Number(l.lost) || 0, back: Number(l.back) || 0, left: left(l), value: hide(l.sentValue || l.askedValue) })),
        steps: objs(o(d.shortage).steps ?? d.steps).length ? objs(str(d.status) === 'short' ? o(d.shortage).steps : d.steps).map((s) => ({ level: str(s.level), title: str(s.positionTitle), status: str(s.status), byName: str(s.byName), at: str(s.at) })) : [],
        dispatch: d.dispatch ? { byName: str(o(d.dispatch).byName), at: str(o(d.dispatch).at), ref: str(o(d.dispatch).ref), journalId: str(o(d.dispatch).journalId) } : null,
        receipts: objs(d.receipts).map((r) => ({ no: Number(r.no), byName: str(r.byName), at: str(r.at), note: str(r.note), journalId: str(r.journalId) })),
        shortage: d.shortage ? { note: str(o(d.shortage).note), value: hide(o(d.shortage).value), outcome: str(o(d.shortage).outcome), journalId: str(o(d.shortage).journalId) } : null,
        waitingFor: turn.step ? `${turn.step.level} ${turn.step.positionTitle}` : '', can: transferCan(ctx, e, d),
    };
}

/** Saves a change without a stock movement. */
async function save(ctx: OrgContext, doc: Doc, patch: Obj, action: string, note = '') {
    const next = { ...doc.data, ...patch, version: (Number(doc.data.version) || 0) + 1, updatedAt: nowIso(), history: [...objs(doc.data.history), logLine(ctx, action, note, str(doc.data.status), str(patch.status) || str(doc.data.status))] };
    if (!(await writeDoc(pathOf(ctx.orgId, doc.id), next as unknown as Doc['data'], { updateTime: doc.updateTime }))) throw new HttpError(409, 'This transfer changed meanwhile. Open it again.');
    await record(ctx, `org.inv.transfers.${action.replace(/ /g, '_')}`, doc.id, note || action);
}
const finalWrite = (ctx: OrgContext, doc: Doc, patch: (journalId: string) => Obj, action: string, note: string, to: string) => (journalId: string): Write[] => [{
    path: pathOf(ctx.orgId, doc.id), updateTime: doc.updateTime,
    fields: { ...doc.data, ...patch(journalId), status: to, version: (Number(doc.data.version) || 0) + 1, updatedAt: nowIso(), history: [...objs(doc.data.history), logLine(ctx, action, `${note}${journalId ? ` Journal ${journalId}` : ''}`.trim(), str(doc.data.status), to)] },
}];
const materialOf = async (ctx: OrgContext, l: Obj, wh: string): Promise<Doc> => {
    const m = await materialIn(ctx.orgId, str(l.materialId), wh);
    if (!m) throw new HttpError(409, `${str(l.number)} is not set up in ${wh}. Extend the material to that warehouse first.`);
    return m;
};

export const stockTransferRoutes = {
    'POST /api/org/inv/transfers/list': [
        orgRoute('org.inv.transfers.list', 'INV.transfer.view', async (ctx: OrgContext) => {
            const [e, docs, rules, lens] = await Promise.all([eyeOf(ctx), listDocs(col(ctx.orgId)), moveRules(ctx.orgId), lensOf(ctx)]), rows = docs.filter((d) => sees(ctx, e, d.data)).map((d) => ({ d: d.data, v: view(ctx, e, d.data, d.id) }));
            const real = rows.filter((r) => !r.v.test), late = (d: Obj) => ['in_transit', 'short'].includes(str(d.status)) && Date.now() - Date.parse(str(o(d.dispatch).at)) > rules.transitDays * 86_400_000;
            const onTheWay = real.reduce((t, r) => t + (r.v.onTheWay ? lens.to(r.v.onTheWay, r.v.currency, str(o(r.d.dispatch).at).slice(0, 10)) : 0), 0);
            const may = (p: string) => Array.from(e.units.values()).some((u) => u.level === 'cost_center' && at(ctx, e, p, u.id));
            return {
                rows: rows.map(({ d, v }) => ({ ...v, late: late(d), items: v.lines.length })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), totals: { open: real.filter((r) => TRANSFER_OPEN.includes(r.v.status)).length, late: real.filter((r) => late(r.d)).length, onTheWay: round2(onTheWay), money: rows.some((r) => r.v.value !== null) },
                view: lens.view(), limits: limitsView(ctx, 'transfer', rules), can: { request: may('INV.transfer.request') },
            };
        }),
    ],
    // Warehouses to choose from and, once both are chosen, the materials that can move between them.
    'POST /api/org/inv/transfers/options': [
        orgRoute('org.inv.transfers.options', 'INV.transfer.request', async (ctx: OrgContext) => {
            const e = await eyeOf(ctx), whs = (await listDocs(`organizations/${ctx.orgId}/warehouses`)).filter((w) => e.units.get(w.id) && e.units.get(w.id)!.status !== 'inactive');
            const list = whs.map((w) => ({ id: w.id, name: `${e.units.get(w.id)!.code} ${e.units.get(w.id)!.name || str(w.data.name)}`.trim(), le: leOf(e.units, w.id)?.id ?? '', mine: at(ctx, e, 'INV.transfer.request', w.id) }));
            const from = list.find((w) => w.id === str(ctx.body.fromId)), to = list.find((w) => w.id === str(ctx.body.toId));
            if (!from || !to || from.id === to.id) return { warehouses: list, materials: [] };
            const [mats, exts] = await Promise.all([listDocs(`organizations/${ctx.orgId}/materials`), listDocs(`organizations/${ctx.orgId}/material_extensions`)]);
            const held = (m: Doc, w: string) => (Array.isArray(m.data.warehouseIds) && m.data.warehouseIds.map(str).includes(w)) || (!!str(m.data.pushedAt) && str(m.data.warehouseId) === w) || exts.some((x) => str(x.data.sourceId) === m.id && str(x.data.warehouseId) === w && str(x.data.status) === 'approved');
            const both = mats.filter((m) => str(m.data.materialNumber) && held(m, from.id) && held(m, to.id)).slice(0, 1000), journal = await runQuery({ from: [{ collectionId: 'material_journal' }], where: fieldEq('warehouseId', from.id) }, `organizations/${ctx.orgId}`), free = new Map<string, number>();
            for (const j of journal) if (str(j.data.status) === 'posted' && str(j.data.warehouseId) === from.id) { const b = o(j.data.balancesDelta), n = Number(b.physicalStock || 0) - ['reservedStock', 'quarantinedStock', 'damagedStock', 'expiredStock', 'other'].reduce((t, k) => t + (Number(b[k]) || 0), 0); free.set(str(j.data.materialId), (free.get(str(j.data.materialId)) ?? 0) + n); }
            return { warehouses: list, materials: both.map((m) => ({ id: m.id, number: str(m.data.materialNumber), name: str(m.data.shortText) || str(m.data.name), uom: unitName(str(m.data.baseUom) || str(m.data.uom)), available: round4(free.get(m.id) ?? 0) })).filter((m) => m.available > 0).sort((a, b) => a.name.localeCompare(b.name)) };
        }),
    ],
    'POST /api/org/inv/transfers/get': [
        orgRoute('org.inv.transfers.get', 'INV.transfer.view', async (ctx: OrgContext) => {
            const { doc, e } = await load(ctx, ctx.body.id);
            return { transfer: view(ctx, e, doc.data, doc.id), currency: str(doc.data.currency) };
        }),
    ],
    // A new request, or a returned one sent again.
    'POST /api/org/inv/transfers/save': [
        orgRoute('org.inv.transfers.save', 'INV.transfer.request', async (ctx: OrgContext) => {
            const b = ctx.body, old = str(b.id) ? await load(ctx, b.id, b.version ?? -1) : null, e = old?.e ?? (await eyeOf(ctx)), fromId = old ? str(old.doc.data.fromId) : str(b.fromId), toId = old ? str(old.doc.data.toId) : str(b.toId), from = e.units.get(fromId), to = e.units.get(toId);
            if (old && !transferCan(ctx, e, old.doc.data).edit) throw new HttpError(403, 'Only the requester changes a returned transfer.');
            const whs = await Promise.all([fromId, toId].map((x) => (/^[A-Za-z0-9_-]{1,120}$/.test(x) ? getDoc(`organizations/${ctx.orgId}/warehouses/${x}`) : null)));
            if (!from || !to || !whs[0] || !whs[1] || fromId === toId) throw new HttpError(400, 'Choose two different warehouses.');
            if (!at(ctx, e, 'INV.transfer.request', fromId) && !at(ctx, e, 'INV.transfer.request', toId)) throw new HttpError(403, 'You can ask for transfers only from or to a warehouse you work in.');
            if (leOf(e.units, fromId)?.id !== leOf(e.units, toId)?.id) throw new HttpError(409, 'These warehouses belong to different legal entities. Stock between legal entities is a sale and a purchase, not a transfer.');
            const reason = str(b.reason).trim().slice(0, 300), neededOn = str(b.neededOn), want = objs(b.lines).slice(0, 41);
            if (reason.length < 5) throw new HttpError(400, 'Say why the stock must move (at least 5 characters).');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(neededOn) || neededOn < day()) throw new HttpError(400, 'Needed on: today or later.');
            if (!want.length || want.length > 40) throw new HttpError(400, 'Move 1 to 40 materials in one transfer.');
            if (new Set(want.map((l) => str(l.materialId))).size !== want.length) throw new HttpError(400, 'A material is listed twice.');
            const entity = await entityFor(ctx, e.units, fromId), lines: Obj[] = [];
            for (const [i, l] of want.entries()) {
                const m = await materialIn(ctx.orgId, str(l.materialId), fromId), qty = round4(Number(l.qty));
                if (!m || !(await materialIn(ctx.orgId, str(l.materialId), toId))) throw new HttpError(400, `Line ${i + 1}: the material is not set up in both warehouses.`);
                if (!(qty > 0) || qty > 1e9) throw new HttpError(400, `Line ${i + 1}: enter a quantity above zero.`);
                const { available } = await physicalOf(ctx.orgId, fromId, m.id);
                if (qty > available + 1e-9) throw new HttpError(409, `${str(m.data.materialNumber)}: only ${available} is available in ${from.code}.`);
                const v = entity.live ? await stockValOf(ctx.orgId, fromId, m.id) : { avg: 0 };
                lines.push({ no: (i + 1) * 10, materialId: m.id, number: str(m.data.materialNumber), name: str(m.data.shortText) || str(m.data.name), uom: str(m.data.baseUom) || str(m.data.uom), asked: qty, askedValue: round2(v.avg * qty), sent: 0, sentValue: 0, got: 0, gotValue: 0, lost: 0, lostValue: 0, back: 0, backValue: 0 });
            }
            const rules = await moveRules(ctx.orgId), value = round2(lines.reduce((t, l) => t + Number(l.askedValue), 0)), steps = await stepsFor(ctx, entity.leId, value, rules.transferFrom, 'inv.transfer.authority_route');
            const mark = old ? testMark(ctx, false, old.doc.data) : testMark(ctx, true), body: Obj = { lines, value, steps, approvedBy: '', reason, neededOn, status: 'pending_approval', returnReason: '', submittedAt: nowIso() };
            if (old) { await save(ctx, old.doc, body, 'sent again', reason); return { ok: true, id: old.doc.id }; }
            const id = `TRF${String(await nextOrgCounter(ctx.orgId, 'stockTransferSeq')).padStart(8, '0')}`, now = nowIso();
            const data = { ...body, ...mark, number: id, title: `${from.code} to ${to.code}`, fromId, toId, fromName: `${from.code} ${from.name}`, toName: `${to.code} ${to.name}`, legalEntityId: entity.leId, currency: entity.currency, receipts: [], createdBy: ctx.uid, createdByName: nameOf(ctx.me), createdAt: now, updatedAt: now, version: 1, history: [logLine(ctx, 'requested', reason, '', 'pending_approval')] };
            if (!(await writeDoc(pathOf(ctx.orgId, id), data as unknown as Doc['data'], { exists: false }))) throw new HttpError(409, 'Try again.');
            await record(ctx, 'org.inv.transfers.request', id, `${lines.length} material(s) from ${from.code} to ${to.code}. ${reason}`.slice(0, 400));
            return { ok: true, id };
        }),
    ],
    // Approve or return a request, and decide what happens with goods that never arrived.
    'POST /api/org/inv/transfers/decide': [
        orgRoute('org.inv.transfers.decide', 'INV.transfer.approve', async (ctx: OrgContext) => withLock(ctx.orgId, 'inventory_movements', async () => {
            const { doc, e } = await load(ctx, ctx.body.id, ctx.body.version ?? -1), d = doc.data, turn = transferTurn(ctx, e, d), action = str(ctx.body.action), note = str(ctx.body.note).trim().slice(0, 400);
            if (!turn.ok) throw new HttpError(403, turn.why || 'Nothing waits for your decision here.');
            if (turn.skip) bypass(ctx, 'inv.transfer.approver');
            testMark(ctx, false, d);
            if (str(d.status) === 'pending_approval') {
                if (action === 'return') { if (note.length < 10) throw new HttpError(400, 'Give the reason (at least 10 characters).'); await save(ctx, doc, { status: 'returned', returnReason: note }, 'returned', note); return { ok: true, status: 'returned' }; }
                if (action !== 'approve') throw new HttpError(400, 'Approve or return.');
                const s = sign(ctx, d.steps, turn, note), to = s.done ? 'approved' : 'pending_approval';
                await save(ctx, doc, { steps: s.steps, status: to, ...(s.done ? { approvedBy: ctx.uid, approvedAt: nowIso() } : {}) }, turn.step ? `approved level ${turn.step.level}` : 'approved', note);
                return { ok: true, status: to };
            }
            const short = o(d.shortage), outcome = str(short.outcome) || action;
            if (action === 'wait') { if (note.length < 10) throw new HttpError(400, 'Say what is still expected (at least 10 characters).'); await save(ctx, doc, { status: 'in_transit', shortage: null }, 'still expected', note); return { ok: true, status: 'in_transit' }; }
            if (!['lost', 'back'].includes(action)) throw new HttpError(400, 'Choose what happened with the missing goods.');
            if (action !== outcome) throw new HttpError(409, 'An earlier level decided otherwise. Set it back to "still expected" to start again.');
            if (note.length < 20) throw new HttpError(400, 'Explain the decision in at least 20 characters.');
            const s = sign(ctx, short.steps, turn, note);
            if (!s.done) { await save(ctx, doc, { shortage: { ...short, steps: s.steps, outcome } }, `approved level ${turn.step?.level ?? ''} for missing goods`, note); return { ok: true, status: 'short' }; }
            const entity = await entityFor(ctx, e.units, str(d.fromId)), open = objs(d.lines).filter((l) => left(l) > 0), value = round2(open.reduce((t, l) => t + leftValue(l), 0)), moves: Move[] = [];
            if (action === 'back') for (const l of open) moves.push({ material: await materialOf(ctx, l, str(d.fromId)), warehouseId: str(d.fromId), qty: left(l), value: leftValue(l), type: 'TRANSFER_BACK' });
            const lines = objs(d.lines).map((l) => (left(l) > 0 ? { ...l, [action]: round4((Number(l[action]) || 0) + left(l)), [`${action}Value`]: round2((Number(l[`${action}Value`]) || 0) + leftValue(l)) } : l));
            const journalId = await moveStock(ctx, {
                entity, event: action === 'back' ? 'TRF_BACK' : 'TRF_LOSS', ref: doc.id, key: `${doc.id}_E${d.version}`, kind: 'stock_transfer', route: `organization_home/stock_transfers/${doc.id}`, narrative: `${action === 'back' ? 'Goods back from' : 'Goods lost on'} transfer ${doc.id}`, trace: { transferId: doc.id }, moves,
                counters: [...(action === 'lost' ? [{ role: 'STOCK_DIFF', ccId: str(d.fromId), amount: value, side: 'D' as const, description: `Lost on transfer ${doc.id}` }] : []), { role: 'IN_TRANSIT', ccId: str(d.fromId), amount: value, side: 'C', description: `Transfer ${doc.id}` }],
                final: finalWrite(ctx, doc, (j) => ({ lines, shortage: { ...short, steps: s.steps, outcome, decidedBy: ctx.uid, decidedAt: nowIso(), decision: note, journalId: j } }), action === 'back' ? 'missing goods back in stock' : 'missing goods written off', note, 'received'),
            });
            await record(ctx, 'org.inv.transfers.missing', doc.id, `${action === 'back' ? 'Back in stock' : 'Lost'}. ${note}${journalId ? ` Journal ${journalId}` : ''}`.slice(0, 400));
            return { ok: true, status: 'received', journalId };
        })),
    ],
    'POST /api/org/inv/transfers/dispatch': [
        orgRoute('org.inv.transfers.dispatch', 'INV.transfer.dispatch', async (ctx: OrgContext) => withLock(ctx.orgId, 'inventory_movements', async () => {
            const { doc, e } = await load(ctx, ctx.body.id, ctx.body.version ?? -1), d = doc.data, c = transferCan(ctx, e, d), ref = str(ctx.body.ref).trim().slice(0, 60), from = str(d.fromId);
            if (!c.dispatch) throw new HttpError(403, (str(d.status) === 'approved' && c.why) || 'This transfer is not ready to send, or you do not work in the sending warehouse.');
            if (objs(d.steps).some((s) => str(s.by) === ctx.uid) || str(d.approvedBy) === ctx.uid) bypass(ctx, 'inv.transfer.sender');
            testMark(ctx, false, d);
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that the goods left the warehouse.');
            if (ref.length < 3) throw new HttpError(400, 'Enter the vehicle, driver or delivery note (at least 3 characters).');
            const entity = await entityFor(ctx, e.units, from), given = new Map(objs(ctx.body.lines).map((l) => [Number(l.no), Number(l.qty)])), moves: Move[] = [], lines: Obj[] = [];
            for (const l of objs(d.lines)) {
                const qty = round4(given.has(Number(l.no)) ? given.get(Number(l.no))! : Number(l.asked));
                if (!(qty >= 0) || qty > Number(l.asked) + 1e-9) throw new HttpError(400, `${str(l.number)}: send 0 to ${Number(l.asked)}, the approved quantity.`);
                if (!qty) { lines.push(l); continue; }
                const m = await materialOf(ctx, l, from); await materialOf(ctx, l, str(d.toId));
                const { available } = await physicalOf(ctx.orgId, from, m.id);
                if (qty > available + 1e-9) throw new HttpError(409, `${str(l.number)}: only ${available} is available.`);
                const value = await outValue(ctx.orgId, entity, from, m, qty);
                moves.push({ material: m, warehouseId: from, qty: -qty, value, type: 'TRANSFER_OUT', note: { transferId: doc.id, toWarehouseId: str(d.toId) } });
                lines.push({ ...l, sent: qty, sentValue: value });
            }
            if (!moves.length) throw new HttpError(400, 'Send at least one material, or cancel the transfer.');
            const total = round2(moves.reduce((t, m) => t + (m.value ?? 0), 0));
            const journalId = await moveStock(ctx, {
                entity, event: 'TRF_OUT', ref: doc.id, key: `${doc.id}_S`, kind: 'stock_transfer', route: `organization_home/stock_transfers/${doc.id}`, narrative: `Transfer ${doc.id} from ${str(d.fromName)} to ${str(d.toName)}`, trace: { transferId: doc.id }, moves,
                counters: [{ role: 'IN_TRANSIT', ccId: from, amount: total, side: 'D', description: `Transfer ${doc.id} to ${str(d.toName)}` }],
                final: finalWrite(ctx, doc, (j) => ({ lines, dispatch: { by: ctx.uid, byName: nameOf(ctx.me), at: nowIso(), ref, journalId: j } }), 'sent', ref, 'in_transit'),
            });
            await record(ctx, 'org.inv.transfers.dispatch', doc.id, `${moves.length} material(s), ${ref}${journalId ? `, journal ${journalId}` : ''}`);
            return { ok: true, journalId };
        })),
    ],
    'POST /api/org/inv/transfers/receive': [
        orgRoute('org.inv.transfers.receive', 'INV.transfer.receive', async (ctx: OrgContext) => withLock(ctx.orgId, 'inventory_movements', async () => {
            const { doc, e } = await load(ctx, ctx.body.id, ctx.body.version ?? -1), d = doc.data, c = transferCan(ctx, e, d), note = str(ctx.body.note).trim().slice(0, 300), last = ctx.body.last === true, to = str(d.toId);
            if (!c.receive) throw new HttpError(403, (str(d.status) === 'in_transit' && c.why) || 'Nothing can be received here now, or you do not work in the receiving warehouse.');
            if (people(d).sender === ctx.uid) bypass(ctx, 'inv.transfer.receiver');
            testMark(ctx, false, d);
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you counted the goods.');
            const entity = await entityFor(ctx, e.units, to), given = new Map(objs(ctx.body.lines).map((l) => [Number(l.no), Number(l.qty)])), moves: Move[] = [];
            const lines: Obj[] = [];
            for (const l of objs(d.lines)) {
                const qty = round4(given.get(Number(l.no)) ?? 0);
                if (!(qty >= 0) || qty > left(l) + 1e-9) throw new HttpError(400, `${str(l.number)}: receive 0 to ${left(l)}, what is still on the way.`);
                if (!qty) { lines.push(l); continue; }
                const value = share(l, qty);
                moves.push({ material: await materialOf(ctx, l, to), warehouseId: to, qty, value, type: 'TRANSFER_IN', note: { transferId: doc.id, fromWarehouseId: str(d.fromId) } });
                lines.push({ ...l, got: round4((Number(l.got) || 0) + qty), gotValue: round2((Number(l.gotValue) || 0) + value) });
            }
            const open = lines.filter((l) => left(l) > 0), missing = last && open.length > 0;
            if (!moves.length && !missing) throw new HttpError(400, 'Enter what arrived.');
            if (missing && note.length < 20) throw new HttpError(400, 'Goods are missing. Explain what you found in at least 20 characters.');
            let shortage: Obj | null = null;
            if (missing) { const value = round2(open.reduce((t, l) => t + leftValue(l), 0)); shortage = { note, value, by: ctx.uid, byName: nameOf(ctx.me), at: nowIso(), outcome: '', steps: await stepsFor(ctx, entity.leId, value, 0, 'inv.transfer.missing_route') }; testMark(ctx, false, d); }
            const status = missing ? 'short' : open.length ? 'in_transit' : 'received', total = round2(moves.reduce((t, m) => t + (m.value ?? 0), 0)), no = objs(d.receipts).length + 1;
            const journalId = await moveStock(ctx, {
                entity, event: 'TRF_IN', ref: doc.id, key: `${doc.id}_R${d.version}`, kind: 'stock_transfer', route: `organization_home/stock_transfers/${doc.id}`, narrative: `Transfer ${doc.id} received in ${str(d.toName)}`, trace: { transferId: doc.id }, moves,
                counters: [{ role: 'IN_TRANSIT', ccId: str(d.fromId), amount: total, side: 'C', description: `Transfer ${doc.id} received` }],
                final: finalWrite(ctx, doc, (j) => ({ lines, shortage, receipts: [...objs(d.receipts), { no, by: ctx.uid, byName: nameOf(ctx.me), at: nowIso(), note, journalId: j, lines: moves.map((m) => ({ materialId: m.material.id, qty: m.qty })) }] }), missing ? 'received with goods missing' : status === 'received' ? 'received' : 'partly received', note, status),
            });
            await record(ctx, 'org.inv.transfers.receive', doc.id, `${moves.length} material(s)${missing ? ', goods missing' : ''}${journalId ? `, journal ${journalId}` : ''}`);
            return { ok: true, status, journalId };
        })),
    ],
    'POST /api/org/inv/transfers/cancel': [
        orgRoute('org.inv.transfers.cancel', 'INV.transfer.view', async (ctx: OrgContext) => {
            const { doc, e } = await load(ctx, ctx.body.id, ctx.body.version ?? -1), note = str(ctx.body.note).trim();
            if (!transferCan(ctx, e, doc.data).cancel) throw new HttpError(403, 'Only the requester or an approver can cancel it, and only before the goods leave.');
            if (note.length < 10) throw new HttpError(400, 'Give the reason (at least 10 characters).');
            testMark(ctx, false, doc.data);
            await save(ctx, doc, { status: 'cancelled' }, 'cancelled', note);
            return { ok: true };
        }),
    ],
};
/** Used by the to-dos, which ask for another person. */
export const transferEye = async (ctx: OrgContext, units: Eye['units']): Promise<Eye> => ({ units, scope: await scopeOf(ctx) });
