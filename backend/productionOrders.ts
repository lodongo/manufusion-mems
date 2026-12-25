import { HttpError, getDoc, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { orgUsers, record } from './org';
import { nextOrgCounter } from './positions';
import { bypass } from './testModeCore';
import { isTest, testMark } from './testRecords';
import { lensOf } from './currencyView';
import { suggestedSplitRule } from '../src/shared/bomSplitRule';
import { skuUnitConversion } from './mfgSkuModel';
import { componentKind } from './plnPlanningModel';
import { planningSetup, skuMasters, supplyMasters } from './plnPlanning';
import { positionsOf, unitInfo } from './plnRequirements';
import { ccFinOf, leOf, materialIn, nameOf, physicalOf, round2, round4, stockValOf, withLock, type Unit, type Write } from './finCore';
import { day, entityFor, limitsView, logLine, moveRules, moveStock, o, objs, outValue, sign, stepsFor, type Entity, type Move, type Obj } from './stockMovement';
import { ORDER_OPEN, ORDER_STATUS, at, differenceOf, eyeOf, hands, orderCan, orderTurn, sees, seesMoney, wipOf, type Eye } from './productionOrderRights';

// ---------------------------------------------------------------------------
// Production orders: from a planned product to finished stock, with the cost of the order in the ledger at every step.
//
//   prepared from the released recipe -> approved along the chart of authority -> released, its materials are reserved
//   materials issued      Dr work in progress          Cr inventory (moving average)      unused material comes back the same way
//   output to stock       Dr inventory (planned cost)  Cr work in progress
//   closed                Dr/Cr production cost difference, the balance of work in progress, so that nothing stays behind
//
// An intermediate product that is kept in stock is issued like a material. One that is not kept in stock is replaced by its
// own recipe. Utilities are listed and not posted: their cost arrives with the supplier invoice.
//
//   organizations/{org}/production_orders/{MO00000001}
// ---------------------------------------------------------------------------

const col = (orgId: string) => `organizations/${orgId}/production_orders`, pathOf = (orgId: string, id: string) => `${col(orgId)}/${id}`, routeOf = (id: string) => `organization_home/production_orders/${id}`;
const OID = /^MO\d{8}$/, KEY = /^[A-Za-z0-9_-]{1,120}$/, DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Plans whose customer needs were firmed by a second person. */
const FIRM = ['firmed', 'purchase_review', 'approved', 'pushed'];
async function load(ctx: OrgContext, raw: unknown, version?: unknown): Promise<{ doc: Doc; e: Eye }> {
    const id = str(raw), e = await eyeOf(ctx), doc = OID.test(id) ? await getDoc(pathOf(ctx.orgId, id)) : null;
    if (!doc || !sees(ctx, e, doc.data)) throw new HttpError(404, 'Production order not found.');
    if (version !== undefined && Number(version) !== Number(doc.data.version)) throw new HttpError(409, 'This order changed since you opened it. Open it again.');
    return { doc, e };
}

// ----- The recipe of an order -----

export interface Part { no: number; materialId: string; number: string; name: string; uom: string; warehouseId: string; warehouseName: string; planned: number; unitCost: number; available: number; issued: number; issuedValue: number; reserved: number }
interface Recipe { bomId: string; bomName: string; skuName: string; skuUom: string; materialId: string; stockUom: string; factor: number; components: Part[]; utilities: Obj[]; planCost: number; problems: string[] }
/** Every stock material one order needs, from the recipes that are released today for this site. */
async function recipeOf(ctx: OrgContext, e: Eye, entity: Entity, a: { siteId: string; skuId: string; qty: number; storeId: string; outputId: string }): Promise<Recipe> {
    const { setup } = await planningSetup(ctx.orgId), skus = await skuMasters(ctx.orgId, setup), info = skus.get(a.skuId), item = KEY.test(a.skuId) ? await getDoc(`organizations/${ctx.orgId}/mfg_items/${a.skuId}`) : null;
    if (!info || !item || !['FINISHED', 'INTERMEDIATE'].includes(info.category)) throw new HttpError(400, 'Choose the product to make.');
    if (!(a.qty > 0) || a.qty > 1e9) throw new HttpError(400, 'Enter how much to make.');
    if (suggestedSplitRule(info.uom) === 'WHOLE' && !Number.isInteger(a.qty)) throw new HttpError(400, `${info.name} is made in whole units.`);
    const m = await supplyMasters(ctx.orgId, a.siteId, day(), setup, skus), items = new Map((await listDocs(`organizations/${ctx.orgId}/mfg_items`)).map((x) => [x.id, x.data])), problems: string[] = [], need = new Map<string, { materialId: string; warehouseId: string; list: Array<{ qty: number; uom: string }> }>(), utilities = new Map<string, Obj>();
    const materialId = str(item.data.inventoryMaterialId), output = materialId ? await materialIn(ctx.orgId, materialId, a.outputId) : null;
    if (!materialId) problems.push(`${info.name} is not linked to a stock material. Link it in Master data.`);
    else if (a.outputId && !output) problems.push(`${info.name} is not set up in the warehouse that receives it.`);
    const stockUom = str(output?.data.baseUom) || str(output?.data.uom) || info.uom, factor = skuUnitConversion(info.uom, stockUom) ?? 0;
    if (!(factor > 0)) problems.push(`${info.name}: ${unitInfo(info.uom).label} cannot be converted to the stock unit ${unitInfo(stockUom).label}.`);
    const walk = (sku: string, qty: number, trail: string[]) => {
        const bom = m.bomOf(sku), name = skus.get(sku)?.name ?? sku, basis = bom ? skuUnitConversion(skus.get(sku)?.uom ?? bom.outputUom, bom.outputUom) : null;
        if (!bom) { problems.push(`${name} has no released recipe for this site today.`); return; }
        if (trail.includes(sku) || trail.length > 15) { problems.push(`${name} contains itself in its recipe.`); return; }
        if (!basis) { problems.push(`${name}: its unit cannot be converted to the unit of its recipe.`); return; }
        for (const c of bom.components) {
            const kind = componentKind(c); let q = ((qty * basis) / bom.outputQty) * c.quantity * (1 + (Number(c.scrapPct) || 0) / 100);
            if (c.splitRule === 'WHOLE') { const pack = Number(c.packSize) > 0 ? Number(c.packSize) : 1; q = Math.ceil(q / pack - 1e-9) * pack; }
            if (kind === 'utility') { const k = str(c.supplyUtilityCode) || str(c.utilityCode), was = utilities.get(k); utilities.set(k, { code: k, uom: unitInfo(c.uom).label, qty: round4((Number(was?.qty) || 0) + q) }); continue; }
            const linked = kind === 'sku' ? str(items.get(str(c.skuId))?.inventoryMaterialId) : str(c.materialId);
            if (kind === 'sku' && !linked) { walk(str(c.skuId), q * (skuUnitConversion(c.uom, skus.get(str(c.skuId))?.uom ?? c.uom) ?? 1), [...trail, sku]); continue; }
            const warehouseId = str(c.warehouseId) || a.storeId, k = `${linked}|${warehouseId}`, row = need.get(k) ?? { materialId: linked, warehouseId, list: [] };
            row.list.push({ qty: q, uom: c.uom }); need.set(k, row);
        }
    };
    walk(a.skuId, a.qty, []);
    const rows = Array.from(need.values()), costs = await positionsOf(ctx.orgId, rows.filter((r) => r.warehouseId), entity.currency), components: Part[] = [];
    for (const r of rows) {
        const u = e.units.get(r.warehouseId), mat = r.warehouseId ? await materialIn(ctx.orgId, r.materialId, r.warehouseId) : null, label = str(mat?.data.materialNumber) || str((await getDoc(`organizations/${ctx.orgId}/materials/${r.materialId}`))?.data.materialNumber) || r.materialId;
        if (!r.warehouseId) { problems.push(`${label}: choose the store that supplies the materials.`); continue; }
        if (!mat || !u) { problems.push(`${label} is not set up in ${u ? `${u.code} ${u.name}` : 'the warehouse of its recipe'}.`); continue; }
        if (leOf(e.units, u.id)?.id !== entity.leId) { problems.push(`${label} comes from ${u.code}, a warehouse of another legal entity.`); continue; }
        const uom = str(mat.data.baseUom) || str(mat.data.uom); let planned = 0, bad = false;
        for (const x of r.list) { const f = skuUnitConversion(x.uom, uom); if (!f) bad = true; else planned += x.qty * f; }
        if (bad) { problems.push(`${label}: the unit of the recipe cannot be converted to the stock unit ${unitInfo(uom).label}.`); continue; }
        const v = entity.live ? await stockValOf(ctx.orgId, r.warehouseId, mat.id) : null, unitCost = round4(v && v.avg > 0 ? v.avg : costs.get(`${r.materialId}|${r.warehouseId}`)?.unitCost ?? 0);
        if (!(unitCost > 0) && entity.live) problems.push(`${label} has no cost. Value its stock or set its standard cost in Procurement information.`);
        components.push({ no: (components.length + 1) * 10, materialId: mat.id, number: str(mat.data.materialNumber), name: str(mat.data.shortText) || str(mat.data.name), uom, warehouseId: u.id, warehouseName: `${u.code} ${u.name}`, planned: round4(planned), unitCost, available: (await physicalOf(ctx.orgId, u.id, mat.id)).available, issued: 0, issuedValue: 0, reserved: 0 });
    }
    if (!components.length && !problems.length) problems.push('This recipe needs no stock material, so there is nothing to issue.');
    const bom = m.bomOf(a.skuId);
    return { bomId: bom?.id ?? '', bomName: bom?.name ?? '', skuName: info.name, skuUom: info.uom, materialId, stockUom, factor, components, utilities: Array.from(utilities.values()), planCost: round2(components.reduce((t, c) => t + c.planned * c.unitCost, 0)), problems };
}
/** The places of an order, checked: one site, one legal entity, a cost center that is open. */
async function placesOf(ctx: OrgContext, e: Eye, b: Obj) {
    const centre = e.units.get(str(b.centreId)), le = centre ? leOf(e.units, centre.id) : null; let site = centre;
    while (site && site.level !== 'site') site = e.units.get(site.parentId);
    if (!centre || centre.level !== 'cost_center' || centre.status === 'inactive' || !le || !site) throw new HttpError(400, 'Choose the production cost center.');
    if (!at(ctx, e, 'PLN.orders.plan', centre.id)) throw new HttpError(403, 'You cannot prepare production orders for this cost center.');
    for (const w of [str(b.outputId), str(b.storeId)]) if (w && (!KEY.test(w) || leOf(e.units, w)?.id !== le.id || !(await getDoc(`organizations/${ctx.orgId}/warehouses/${w}`)))) throw new HttpError(400, 'Choose warehouses of the same legal entity.');
    const entity = await entityFor(ctx, e.units, centre.id);
    if (entity.live && (await ccFinOf(ctx.orgId, centre.id)).status !== 'open') throw new HttpError(409, `Cost center ${centre.code} is not open for posting.`);
    return { centre, site, entity };
}

export function view(ctx: OrgContext, e: Eye, d: Obj, id: string) {
    const money = seesMoney(ctx, e, d), hide = (n: unknown) => (money ? Number(n) || 0 : null), turn = orderTurn(ctx, e, d), uom = unitInfo(str(d.skuUom)).label, diff = differenceOf(d);
    return {
        id, status: str(d.status), statusLabel: ORDER_STATUS[str(d.status)] ?? str(d.status), version: Number(d.version) || 0, test: isTest(d), skuId: str(d.skuId), skuName: str(d.skuName), uom, stockUom: unitInfo(str(d.stockUom)).label, qty: Number(d.qty) || 0, done: Number(d.done) || 0, scrap: Number(d.scrap) || 0,
        siteName: str(d.siteName), centreId: str(d.centreId), centreName: str(d.centreName), outputId: str(d.outputId), outputName: str(d.outputName), storeId: str(d.storeId), start: str(d.start), end: str(d.end), bomName: str(d.bomName), note: str(d.note), planId: str(o(d.source).setId), currency: str(d.currency), createdByName: str(d.createdByName), createdAt: str(d.createdAt), updatedAt: str(d.updatedAt), returnReason: str(d.returnReason),
        planCost: hide(d.planCost), wip: hide(wipOf(d)), difference: money ? diff : null,
        components: objs(d.components).map((c) => ({ no: Number(c.no), number: str(c.number), name: str(c.name), uom: unitInfo(str(c.uom)).label, warehouseId: str(c.warehouseId), warehouseName: str(c.warehouseName), planned: Number(c.planned) || 0, issued: Number(c.issued) || 0, reserved: Number(c.reserved) || 0, left: Math.max(0, round4((Number(c.planned) || 0) - (Number(c.issued) || 0))), mine: at(ctx, e, 'INV.production.issue', str(c.warehouseId)), issuedValue: hide(c.issuedValue), plannedValue: money ? round2((Number(c.planned) || 0) * (Number(c.unitCost) || 0)) : null })),
        utilities: objs(d.utilities).map((u) => ({ code: str(u.code), uom: str(u.uom), qty: Number(u.qty) || 0 })),
        issues: objs(d.issues).map((x) => ({ no: Number(x.no), kind: str(x.kind), at: str(x.at), byName: str(x.byName), receiverName: str(x.receiverName), items: objs(x.lines).length, value: hide(x.value), note: str(x.note), journalId: str(x.journalId) })),
        outputs: objs(d.outputs).map((x) => ({ no: Number(x.no), at: str(x.at), byName: str(x.byName), qty: Number(x.qty) || 0, scrap: Number(x.scrap) || 0, batch: str(x.batch), expiry: str(x.expiry), value: hide(x.value), note: str(x.note), journalId: str(x.journalId), takenBack: Number(x.takenBack) || 0 })),
        steps: objs(str(d.status) === 'cost_review' ? o(d.closing).steps : d.steps).map((s) => ({ level: str(s.level), title: str(s.positionTitle), status: str(s.status), byName: str(s.byName), at: str(s.at) })),
        closing: d.closing ? { note: str(o(d.closing).note), byName: str(o(d.closing).byName), at: str(o(d.closing).at), difference: hide(o(d.closing).difference), journalId: str(o(d.closing).journalId) } : null,
        waitingFor: turn.step ? `${turn.step.level} ${turn.step.positionTitle}` : '', can: orderCan(ctx, e, d),
    };
}
const bumped = (ctx: OrgContext, doc: Doc, patch: Obj, action: string, note: string): Obj => ({ ...doc.data, ...patch, version: (Number(doc.data.version) || 0) + 1, updatedAt: nowIso(), history: [...objs(doc.data.history), logLine(ctx, action, note, str(doc.data.status), str(patch.status) || str(doc.data.status))].slice(-200) });
async function save(ctx: OrgContext, doc: Doc, patch: Obj, action: string, note = '') {
    if (!(await writeDoc(pathOf(ctx.orgId, doc.id), bumped(ctx, doc, patch, action, note) as unknown as Doc['data'], { updateTime: doc.updateTime }))) throw new HttpError(409, 'This order changed meanwhile. Open it again.');
    await record(ctx, `org.pln.orders.${action.replace(/ /g, '_')}`, doc.id, note || action);
}
const finalWrite = (ctx: OrgContext, doc: Doc, patch: (journalId: string) => Obj, action: string, note: string) => (journalId: string): Write[] => [{ path: pathOf(ctx.orgId, doc.id), updateTime: doc.updateTime, fields: bumped(ctx, doc, patch(journalId), action, `${note}${journalId ? ` Journal ${journalId}` : ''}`.trim()) }];
const partMaterial = async (ctx: OrgContext, c: Obj): Promise<Doc> => { const m = await materialIn(ctx.orgId, str(c.materialId), str(c.warehouseId)); if (!m) throw new HttpError(409, `${str(c.number)} is no longer set up in ${str(c.warehouseName)}.`); return m; };
/** Gives back what an order still holds reserved. */
const freeMoves = async (ctx: OrgContext, d: Obj): Promise<Move[]> => { const out: Move[] = []; for (const c of objs(d.components)) if (Number(c.reserved) > 0) out.push({ material: await partMaterial(ctx, c), warehouseId: str(c.warehouseId), qty: 0, reserved: -Number(c.reserved), type: 'PRODUCTION_RESERVATION' }); return out; };
const noReserve = (d: Obj) => objs(d.components).map((c) => ({ ...c, reserved: 0 }));

export const productionOrderRoutes = {
    'POST /api/org/pln/orders/list': [
        orgRoute('org.pln.orders.list', 'PLN.orders.view', async (ctx: OrgContext) => {
            const [e, docs, rules, lens] = await Promise.all([eyeOf(ctx), listDocs(col(ctx.orgId)), moveRules(ctx.orgId), lensOf(ctx)]), rows = docs.filter((d) => sees(ctx, e, d.data)).map((d) => ({ d: d.data, v: view(ctx, e, d.data, d.id) })), real = rows.filter((r) => !r.v.test);
            const late = (d: Obj) => ORDER_OPEN.includes(str(d.status)) && str(d.end) < day(), sum = (f: (r: (typeof rows)[number]) => number | null) => round2(real.reduce((t, r) => t + (f(r) ? lens.to(f(r)!, r.v.currency, r.v.updatedAt.slice(0, 10)) : 0), 0));
            return {
                rows: rows.map(({ d, v }) => ({ ...v, late: late(d) })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), limits: limitsView(ctx, 'production', rules), can: { plan: Array.from(e.units.values()).some((u) => u.level === 'cost_center' && at(ctx, e, 'PLN.orders.plan', u.id)) },
                totals: { open: real.filter((r) => ORDER_OPEN.includes(r.v.status)).length, late: real.filter((r) => late(r.d)).length, wip: sum((r) => (r.v.status === 'closed' ? 0 : r.v.wip)), difference: sum((r) => (r.v.status === 'closed' ? r.v.difference?.total ?? 0 : 0)), money: rows.some((r) => r.v.wip !== null) }, view: lens.view(),
            };
        }),
    ],
    'POST /api/org/pln/orders/options': [
        orgRoute('org.pln.orders.options', 'PLN.orders.plan', async (ctx: OrgContext) => {
            const e = await eyeOf(ctx), { setup } = await planningSetup(ctx.orgId), skus = await skuMasters(ctx.orgId, setup), whs = new Set((await listDocs(`organizations/${ctx.orgId}/warehouses`)).map((w) => w.id)), cc = Array.from(e.units.values()).filter((u) => u.level === 'cost_center' && u.status !== 'inactive');
            const sets = (await listDocs(`organizations/${ctx.orgId}/pln_requirements`)).filter((s) => FIRM.includes(str(s.data.status))), row = (u: Unit) => ({ id: u.id, name: `${u.code} ${u.name}`, le: leOf(e.units, u.id)?.id ?? '' });
            return {
                products: Array.from(skus).filter(([, s]) => ['FINISHED', 'INTERMEDIATE'].includes(s.category)).map(([id, s]) => ({ id, name: s.name, uom: unitInfo(s.uom).label })).sort((a, b) => a.name.localeCompare(b.name)),
                centres: cc.filter((u) => !whs.has(u.id) && at(ctx, e, 'PLN.orders.plan', u.id)).map(row), warehouses: cc.filter((u) => whs.has(u.id)).map(row),
                plans: sets.flatMap((s) => objs(s.data.lines).map((l) => ({ setId: s.id, title: str(s.data.title), skuId: str(l.skuId), qty: Number(l.quantity) || 0, end: str(l.needDate) }))).slice(0, 500),
            };
        }),
    ],
    // What an order would need and cost. Saves nothing.
    'POST /api/org/pln/orders/preview': [
        orgRoute('org.pln.orders.preview', 'PLN.orders.plan', async (ctx: OrgContext) => {
            const e = await eyeOf(ctx), b = ctx.body, { site, entity } = await placesOf(ctx, e, b), r = await recipeOf(ctx, e, entity, { siteId: site.id, skuId: str(b.skuId), qty: Number(b.qty), storeId: str(b.storeId), outputId: str(b.outputId) });
            return { ...r, stockUom: unitInfo(r.stockUom).label, skuUom: unitInfo(r.skuUom).label, components: r.components.map((c) => ({ ...c, uom: unitInfo(c.uom).label, short: Math.max(0, round4(c.planned - c.available)) })), currency: entity.currency, live: entity.live };
        }),
    ],
    'POST /api/org/pln/orders/get': [orgRoute('org.pln.orders.get', 'PLN.orders.view', async (ctx: OrgContext) => {
        const { doc, e } = await load(ctx, ctx.body.id), c = orderCan(ctx, e, doc.data), rules = await moveRules(ctx.orgId);
        const staff = c.issue ? (await orgUsers(ctx.orgId)).filter((u) => str(u.data.status) !== 'disabled' && (u.id !== ctx.uid || ctx.testMode === true)).map((u) => ({ uid: u.id, name: nameOf(u) })).sort((a, b) => a.name.localeCompare(b.name)) : [];
        return { order: view(ctx, e, doc.data, doc.id), staff, overUsePct: rules.overUsePct, overOutputPct: rules.overOutputPct };
    })],
    'POST /api/org/pln/orders/save': [
        orgRoute('org.pln.orders.save', 'PLN.orders.plan', async (ctx: OrgContext) => {
            const b = ctx.body, old = str(b.id) ? await load(ctx, b.id, b.version ?? -1) : null, e = old?.e ?? (await eyeOf(ctx));
            if (old && !orderCan(ctx, e, old.doc.data).edit) throw new HttpError(403, 'Only the planner changes a returned order.');
            const { centre, site, entity } = await placesOf(ctx, e, b), start = str(b.start), end = str(b.end), note = str(b.note).trim().slice(0, 300), outputId = str(b.outputId), out = e.units.get(outputId), planId = str(b.planId);
            if (!out) throw new HttpError(400, 'Choose the warehouse that receives the product.');
            if (!DAY.test(start) || !DAY.test(end) || end < start || end < day()) throw new HttpError(400, 'Finish on or after the start, and not before today.');
            const set = /^CMR\d{9}$/.test(planId) ? await getDoc(`organizations/${ctx.orgId}/pln_requirements/${planId}`) : null;
            if (planId && (!set || !FIRM.includes(str(set.data.status)))) throw new HttpError(400, 'The plan was not found or is no longer valid.');
            const r = await recipeOf(ctx, e, entity, { siteId: site.id, skuId: str(b.skuId), qty: Number(b.qty), storeId: str(b.storeId), outputId });
            if (r.problems.length) throw new HttpError(409, r.problems.slice(0, 4).join(' '));
            const rules = await moveRules(ctx.orgId), steps = await stepsFor(ctx, entity.leId, r.planCost, rules.productionFrom, 'pln.order.authority_route'), mark = old ? testMark(ctx, false, old.doc.data) : testMark(ctx, true);
            const body: Obj = {
                status: 'pending_approval', title: r.skuName, siteId: site.id, siteName: `${site.code} ${site.name}`, centreId: centre.id, centreName: `${centre.code} ${centre.name}`, legalEntityId: entity.leId, currency: entity.currency, skuId: str(b.skuId), skuName: r.skuName, skuUom: r.skuUom, materialId: r.materialId, stockUom: r.stockUom, factor: r.factor,
                qty: Number(b.qty), outputId, outputName: `${out.code} ${out.name}`, storeId: str(b.storeId), start, end, note, bomId: r.bomId, bomName: r.bomName, components: r.components.map(({ available: _a, ...c }) => c), utilities: r.utilities, planCost: r.planCost, source: planId ? { setId: planId } : null, steps, approvedBy: '', returnReason: '', submittedAt: nowIso(),
            };
            if (old) { await save(ctx, old.doc, body, 'sent again', note); return { ok: true, id: old.doc.id }; }
            const id = `MO${String(await nextOrgCounter(ctx.orgId, 'productionOrderSeq')).padStart(8, '0')}`, now = nowIso();
            const data = { ...body, ...mark, number: id, done: 0, scrap: 0, doneValue: 0, differencePosted: 0, issues: [], outputs: [], closing: null, createdBy: ctx.uid, createdByName: nameOf(ctx.me), createdAt: now, updatedAt: now, version: 1, history: [logLine(ctx, 'prepared', note, '', 'pending_approval')] };
            if (!(await writeDoc(pathOf(ctx.orgId, id), data as unknown as Doc['data'], { exists: false }))) throw new HttpError(409, 'Try again.');
            await record(ctx, 'org.pln.orders.prepare', id, `${Number(b.qty)} ${unitInfo(r.skuUom).label} of ${r.skuName}${planId ? ` for ${planId}` : ''}`);
            return { ok: true, id };
        }),
    ],
    // Approve or return an order, and approve the cost difference of an order that is being closed.
    'POST /api/org/pln/orders/decide': [
        orgRoute('org.pln.orders.decide', 'PLN.orders.release', async (ctx: OrgContext) => withLock(ctx.orgId, 'inventory_movements', async () => {
            const { doc, e } = await load(ctx, ctx.body.id, ctx.body.version ?? -1), d = doc.data, turn = orderTurn(ctx, e, d), action = str(ctx.body.action), note = str(ctx.body.note).trim().slice(0, 400), review = str(d.status) === 'cost_review';
            if (!turn.ok) throw new HttpError(403, turn.why || 'Nothing waits for your decision here.');
            if (turn.skip) bypass(ctx, 'pln.order.approver');
            testMark(ctx, false, d);
            if (action === 'return') {
                if (note.length < 10) throw new HttpError(400, 'Give the reason (at least 10 characters).');
                await save(ctx, doc, review ? { status: 'in_progress', closing: null, returnReason: note } : { status: 'returned', returnReason: note }, review ? 'cost difference returned' : 'returned', note);
                return { ok: true, status: review ? 'in_progress' : 'returned' };
            }
            if (action !== 'approve') throw new HttpError(400, 'Approve or return.');
            const s = sign(ctx, review ? o(d.closing).steps : d.steps, turn, note);
            if (!s.done) { await save(ctx, doc, review ? { closing: { ...o(d.closing), steps: s.steps } } : { steps: s.steps }, `approved level ${turn.step?.level ?? ''}`, note); return { ok: true, status: str(d.status) }; }
            if (review) return closeNow(ctx, e, doc, { ...o(d.closing), steps: s.steps });
            // Released: what is in stock now is kept for this order, so nobody else uses it.
            const components: Obj[] = [], moves: Move[] = [], entity = await entityFor(ctx, e.units, str(d.centreId));
            for (const c of objs(d.components)) {
                const m = await partMaterial(ctx, c), hold = round4(Math.max(0, Math.min(Number(c.planned), (await physicalOf(ctx.orgId, str(c.warehouseId), m.id)).available)));
                components.push({ ...c, reserved: hold });
                if (hold > 0) moves.push({ material: m, warehouseId: str(c.warehouseId), qty: 0, reserved: hold, type: 'PRODUCTION_RESERVATION', note: { orderId: doc.id } });
            }
            await moveStock(ctx, { entity, event: 'MFG_ISSUE', ref: doc.id, key: `${doc.id}_H${d.version}`, kind: 'production_order', route: routeOf(doc.id), narrative: '', moves, counters: [], final: finalWrite(ctx, doc, () => ({ steps: s.steps, components, status: 'released', approvedBy: ctx.uid, approvedAt: nowIso() }), 'released', note) });
            await record(ctx, 'org.pln.orders.release', doc.id, `Released, ${moves.length} of ${components.length} material(s) reserved`);
            return { ok: true, status: 'released' };
        })),
    ],
    // Material to production, or unused material back to the store.
    'POST /api/org/pln/orders/issue': [
        orgRoute('org.pln.orders.issue', 'INV.production.issue', async (ctx: OrgContext) => withLock(ctx.orgId, 'inventory_movements', async () => {
            const { doc, e } = await load(ctx, ctx.body.id, ctx.body.version ?? -1), d = doc.data, back = str(ctx.body.kind) === 'return', note = str(ctx.body.note).trim().slice(0, 300), rules = await moveRules(ctx.orgId);
            if (!orderCan(ctx, e, d).issue) throw new HttpError(403, 'This order is not released, or you do not work in its warehouse.');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that the quantities were handed over.');
            const receivedBy = str(ctx.body.receivedBy), receiver = KEY.test(receivedBy) ? await getDoc(`users/${receivedBy}`) : null;
            if (!receiver || str(receiver.data.orgId) !== ctx.orgId || str(receiver.data.status) === 'disabled' || (receivedBy === ctx.uid && !bypass(ctx, 'pln.order.receiver'))) throw new HttpError(400, `Choose the person who ${back ? 'brought the material back' : 'received the material'}. It cannot be you.`);
            testMark(ctx, false, d);
            const entity = await entityFor(ctx, e.units, str(d.centreId)), given = new Map(objs(ctx.body.lines).map((l) => [Number(l.no), round4(Number(l.qty))])), moves: Move[] = [], lines: Obj[] = [], components: Obj[] = []; let over = '';
            for (const c of objs(d.components)) {
                const qty = given.get(Number(c.no)) ?? 0;
                if (!(qty >= 0) || qty > 1e9) throw new HttpError(400, `${str(c.number)}: enter a quantity above zero.`);
                if (!qty) { components.push(c); continue; }
                if (!at(ctx, e, 'INV.production.issue', str(c.warehouseId))) throw new HttpError(403, `${str(c.number)} is handled by ${str(c.warehouseName)}.`);
                const m = await partMaterial(ctx, c), issued = Number(c.issued) || 0, held = Number(c.reserved) || 0;
                if (back) {
                    if (qty > issued + 1e-9) throw new HttpError(409, `${str(c.number)}: only ${issued} was issued.`);
                    const value = Math.abs(qty - issued) < 1e-9 ? round2(Number(c.issuedValue) || 0) : round2(((Number(c.issuedValue) || 0) * qty) / issued);
                    moves.push({ material: m, warehouseId: str(c.warehouseId), qty, value, type: 'PRODUCTION_RETURN', note: { orderId: doc.id } }); lines.push({ no: c.no, qty: -qty, value: -value });
                    components.push({ ...c, issued: round4(issued - qty), issuedValue: round2((Number(c.issuedValue) || 0) - value) });
                } else {
                    const { available } = await physicalOf(ctx.orgId, str(c.warehouseId), m.id);
                    if (qty > available + held + 1e-9) throw new HttpError(409, `${str(c.number)}: only ${round4(available + held)} is available for this order.`);
                    if (issued + qty > Number(c.planned) * (1 + rules.overUsePct / 100) + 1e-9) over = str(c.number);
                    const value = await outValue(ctx.orgId, entity, str(c.warehouseId), m, qty), use = round4(Math.min(held, qty));
                    moves.push({ material: m, warehouseId: str(c.warehouseId), qty: -qty, value, reserved: use ? -use : 0, type: 'PRODUCTION_ISSUE', note: { orderId: doc.id, costCenterId: str(d.centreId) } }); lines.push({ no: c.no, qty, value });
                    components.push({ ...c, issued: round4(issued + qty), issuedValue: round2((Number(c.issuedValue) || 0) + value), reserved: round4(held - use) });
                }
            }
            if (!moves.length) throw new HttpError(400, 'Enter at least one quantity.');
            if ((over || back) && note.length < 10) throw new HttpError(400, back ? 'Say why the material comes back (at least 10 characters).' : `${over} goes more than ${rules.overUsePct}% over the recipe. Give the reason (at least 10 characters).`);
            const value = round2(moves.reduce((t, m) => t + (m.value ?? 0), 0)), no = objs(d.issues).length + 1;
            const journalId = await moveStock(ctx, {
                entity, event: 'MFG_ISSUE', ref: doc.id, key: `${doc.id}_M${d.version}`, kind: 'production_order', route: routeOf(doc.id), narrative: `${back ? 'Material back from' : 'Material to'} production order ${doc.id}, ${str(d.skuName)}`, trace: { orderId: doc.id, skuId: str(d.skuId) }, moves,
                counters: [{ role: 'WIP', ccId: str(d.centreId), amount: value, side: back ? 'C' : 'D', description: `Material of ${doc.id}` }],
                final: finalWrite(ctx, doc, (j) => ({ components, status: 'in_progress', issues: [...objs(d.issues), { no, kind: back ? 'return' : 'issue', at: nowIso(), by: ctx.uid, byName: nameOf(ctx.me), receivedBy, receiverName: nameOf(receiver), lines, value: back ? -value : value, note, journalId: j }] }), back ? 'material returned' : 'material issued', note || `${moves.length} material(s)`),
            });
            await record(ctx, `org.pln.orders.${back ? 'return_material' : 'issue_material'}`, doc.id, `${moves.length} material(s)${note ? `. ${note}` : ''}${journalId ? `. Journal ${journalId}` : ''}`.slice(0, 400));
            return { ok: true, journalId };
        })),
    ],
    'POST /api/org/pln/orders/output': [
        orgRoute('org.pln.orders.output', 'PLN.orders.output', async (ctx: OrgContext) => withLock(ctx.orgId, 'inventory_movements', async () => {
            const { doc, e } = await load(ctx, ctx.body.id, ctx.body.version ?? -1), d = doc.data, b = ctx.body, qty = round4(Number(b.qty)), scrap = round4(Number(b.scrap ?? 0)), note = str(b.note).trim().slice(0, 300), rules = await moveRules(ctx.orgId), no = objs(d.outputs).length + 1;
            if (!orderCan(ctx, e, d).output) throw new HttpError(403, 'This order is not released, or you do not work in its cost center.');
            testMark(ctx, false, d);
            const batch = str(b.batch).trim().toUpperCase() || `${doc.id}-${no}`, expiry = str(b.expiry), done = Number(d.done) || 0, planned = Number(d.qty), whole = suggestedSplitRule(str(d.skuUom)) === 'WHOLE';
            if (b.confirm !== true) throw new HttpError(400, 'Confirm that you counted the output.');
            if (!(qty >= 0) || !(scrap >= 0) || !(qty + scrap > 0)) throw new HttpError(400, 'Enter the good quantity, the rejected quantity, or both.');
            if (whole && (!Number.isInteger(qty) || !Number.isInteger(scrap))) throw new HttpError(400, `${str(d.skuName)} is made in whole units.`);
            if (!/^[A-Z0-9][A-Z0-9 ._/-]{1,39}$/.test(batch)) throw new HttpError(400, 'Batch number: 2 to 40 letters, digits, spaces, dots, dashes or slashes.');
            if (expiry && (!DAY.test(expiry) || expiry <= day())) throw new HttpError(400, 'Use before: a date after today.');
            if (done + qty > planned * (1 + rules.overOutputPct / 100) + 1e-9) throw new HttpError(409, `This order is for ${planned}. At most ${round4(planned * (1 + rules.overOutputPct / 100) - done)} more can be recorded. Prepare another order for the rest.`);
            const entity = await entityFor(ctx, e.units, str(d.centreId)), issued = objs(d.components).reduce((t, c) => t + (Number(c.issuedValue) || 0), 0);
            if (!objs(d.components).some((c) => Number(c.issued) > 0)) throw new HttpError(409, 'No material was issued to this order yet. The store issues it first.');
            const unit = Number(d.planCost) / planned, value = entity.live ? round2(unit * qty) : 0;
            if (entity.live && (Number(d.doneValue) || 0) + value > issued * (1 + rules.overUsePct / 100) + 0.005 && note.length < 20) throw new HttpError(400, 'The material issued so far does not cover this output. Issue the rest first, or explain in at least 20 characters.');
            if (scrap > 0 && note.length < 10) throw new HttpError(400, 'Say why units were rejected (at least 10 characters).');
            const material = await materialIn(ctx.orgId, str(d.materialId), str(d.outputId));
            if (!material) throw new HttpError(409, `${str(d.skuName)} is no longer set up in ${str(d.outputName)}.`);
            const stockQty = round4(qty * Number(d.factor)), moves: Move[] = qty > 0 ? [{ material, warehouseId: str(d.outputId), qty: stockQty, value, type: 'PRODUCTION_OUTPUT', note: { orderId: doc.id, batchNumber: batch, ...(expiry ? { expiryDate: expiry } : {}) } }] : [];
            const journalId = await moveStock(ctx, {
                entity, event: 'MFG_OUTPUT', ref: doc.id, key: `${doc.id}_P${d.version}`, kind: 'production_order', route: routeOf(doc.id), narrative: `Output of ${doc.id}: ${qty} ${unitInfo(str(d.skuUom)).label} ${str(d.skuName)}, batch ${batch}`, trace: { orderId: doc.id, skuId: str(d.skuId), batch }, moves,
                counters: [{ role: 'WIP', ccId: str(d.centreId), amount: value, side: 'C', description: `Output of ${doc.id}, batch ${batch}` }],
                final: finalWrite(ctx, doc, (j) => ({ status: 'in_progress', done: round4(done + qty), scrap: round4((Number(d.scrap) || 0) + scrap), doneValue: round2((Number(d.doneValue) || 0) + value), outputs: [...objs(d.outputs), { no, at: nowIso(), by: ctx.uid, byName: nameOf(ctx.me), qty, scrap, stockQty, batch, expiry, value, note, journalId: j }] }), 'output recorded', `${qty} good, ${scrap} rejected, batch ${batch}.`),
            });
            await record(ctx, 'org.pln.orders.output', doc.id, `${qty} good, ${scrap} rejected, batch ${batch}${journalId ? `. Journal ${journalId}` : ''}`);
            return { ok: true, journalId, batch };
        })),
    ],
    // Corrects an output recorded by mistake. The person who recorded it cannot take it back alone.
    'POST /api/org/pln/orders/output/take-back': [
        orgRoute('org.pln.orders.output_back', 'PLN.orders.close', async (ctx: OrgContext) => withLock(ctx.orgId, 'inventory_movements', async () => {
            const { doc, e } = await load(ctx, ctx.body.id, ctx.body.version ?? -1), d = doc.data, x = objs(d.outputs).find((y) => Number(y.no) === Number(ctx.body.no)), qty = round4(Number(ctx.body.qty)), note = str(ctx.body.note).trim().slice(0, 300), left = round4((Number(x?.qty) || 0) - (Number(x?.takenBack) || 0));
            if (!orderCan(ctx, e, d).takeBack || !x) throw new HttpError(403, 'There is no output you can take back here.');
            if (str(x.by) === ctx.uid && !bypass(ctx, 'pln.order.output_back')) throw new HttpError(403, 'You recorded this output, so someone else must correct it.');
            testMark(ctx, false, d);
            if (!(qty > 0) || qty > left + 1e-9) throw new HttpError(400, `Enter 0 to ${left}.`);
            if (note.length < 20) throw new HttpError(400, 'Explain the correction in at least 20 characters.');
            const entity = await entityFor(ctx, e.units, str(d.centreId)), material = await materialIn(ctx.orgId, str(d.materialId), str(d.outputId)), stockQty = round4(qty * Number(d.factor));
            if (!material) throw new HttpError(409, `${str(d.skuName)} is no longer set up in ${str(d.outputName)}.`);
            const { available } = await physicalOf(ctx.orgId, str(d.outputId), material.id);
            if (stockQty > available + 1e-9) throw new HttpError(409, `Only ${available} is still in stock.`);
            const value = await outValue(ctx.orgId, entity, str(d.outputId), material, stockQty);
            const journalId = await moveStock(ctx, {
                entity, event: 'MFG_OUTPUT', ref: doc.id, key: `${doc.id}_P${d.version}`, kind: 'production_order', route: routeOf(doc.id), narrative: `Correction of the output of ${doc.id}, batch ${str(x.batch)}`, trace: { orderId: doc.id, skuId: str(d.skuId), batch: str(x.batch) }, moves: [{ material, warehouseId: str(d.outputId), qty: -stockQty, value, type: 'PRODUCTION_OUTPUT_BACK', note: { orderId: doc.id, batchNumber: str(x.batch) } }],
                counters: [{ role: 'WIP', ccId: str(d.centreId), amount: value, side: 'D', description: `Output of ${doc.id} taken back` }],
                final: finalWrite(ctx, doc, () => ({ done: round4(Number(d.done) - qty), doneValue: round2(Number(d.doneValue) - value), outputs: objs(d.outputs).map((y) => (y === x ? { ...y, takenBack: round4((Number(y.takenBack) || 0) + qty), takenBackBy: nameOf(ctx.me), takenBackNote: note } : y)) }), 'output taken back', `${qty}, batch ${str(x.batch)}. ${note}`),
            });
            await record(ctx, 'org.pln.orders.output_back', doc.id, `${qty} of batch ${str(x.batch)}. ${note}`.slice(0, 400));
            return { ok: true, journalId };
        })),
    ],
    'POST /api/org/pln/orders/close': [
        orgRoute('org.pln.orders.close', 'PLN.orders.close', async (ctx: OrgContext) => withLock(ctx.orgId, 'inventory_movements', async () => {
            const { doc, e } = await load(ctx, ctx.body.id, ctx.body.version ?? -1), d = doc.data, c = orderCan(ctx, e, d), note = str(ctx.body.note).trim().slice(0, 400), diff = differenceOf(d), rules = await moveRules(ctx.orgId);
            if (!c.close) throw new HttpError(403, (str(d.status) === 'in_progress' && c.why) || 'This order cannot be closed now, or you do not hold the right.');
            if (hands(d).includes(ctx.uid)) bypass(ctx, 'pln.order.closer');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that unused material went back to the store.');
            if ((Number(d.done) < Number(d.qty) || Math.abs(diff.pct) > rules.overUsePct || !Number(d.done)) && note.length < 20) throw new HttpError(400, 'Explain the difference to the plan in at least 20 characters.');
            const review = diff.total !== 0 && Math.abs(diff.total) >= rules.varianceFrom, closing: Obj = { by: ctx.uid, byName: nameOf(ctx.me), at: nowIso(), note, difference: diff.total, steps: review ? await stepsFor(ctx, str(d.legalEntityId), Math.abs(diff.total), rules.varianceFrom, 'pln.order.difference_route') : [] };
            testMark(ctx, false, d);
            if (objs(closing.steps).length) { await save(ctx, doc, { status: 'cost_review', closing }, 'cost difference sent for approval', note); return { ok: true, status: 'cost_review' }; }
            return closeNow(ctx, e, doc, closing);
        })),
    ],
    'POST /api/org/pln/orders/cancel': [
        orgRoute('org.pln.orders.cancel', 'PLN.orders.view', async (ctx: OrgContext) => withLock(ctx.orgId, 'inventory_movements', async () => {
            const { doc, e } = await load(ctx, ctx.body.id, ctx.body.version ?? -1), d = doc.data, note = str(ctx.body.note).trim().slice(0, 300);
            if (!orderCan(ctx, e, d).cancel) throw new HttpError(403, 'Only the planner or an approver can cancel it, and only while no material is in production.');
            if (note.length < 10) throw new HttpError(400, 'Give the reason (at least 10 characters).');
            testMark(ctx, false, d);
            await moveStock(ctx, { entity: await entityFor(ctx, e.units, str(d.centreId)), event: 'MFG_ISSUE', ref: doc.id, key: `${doc.id}_X${d.version}`, kind: 'production_order', route: routeOf(doc.id), narrative: '', moves: await freeMoves(ctx, d), counters: [], final: finalWrite(ctx, doc, () => ({ components: noReserve(d), status: 'cancelled' }), 'cancelled', note) });
            await record(ctx, 'org.pln.orders.cancel', doc.id, note);
            return { ok: true };
        })),
    ],
};
/** Moves the balance of work in progress to the cost difference and closes the order. */
async function closeNow(ctx: OrgContext, e: Eye, doc: Doc, closing: Obj) {
    const d = doc.data, wip = wipOf(d), entity = await entityFor(ctx, e.units, str(d.centreId)), amount = Math.abs(wip), cc = str(d.centreId);
    const journalId = await moveStock(ctx, {
        entity, event: 'MFG_VAR', ref: doc.id, key: `${doc.id}_C`, kind: 'production_order', route: routeOf(doc.id), narrative: `Cost difference of production order ${doc.id}, ${str(d.skuName)}`, trace: { orderId: doc.id, skuId: str(d.skuId) }, moves: await freeMoves(ctx, d),
        counters: [{ role: 'PRODUCTION_VARIANCE', ccId: cc, amount, side: wip > 0 ? 'D' : 'C', description: `Cost difference of ${doc.id}` }, { role: 'WIP', ccId: cc, amount, side: wip > 0 ? 'C' : 'D', description: `Balance of ${doc.id}` }],
        final: finalWrite(ctx, doc, (j) => ({ components: noReserve(d), status: 'closed', differencePosted: wip, closing: { ...closing, difference: wip, closedAt: nowIso(), closedBy: ctx.uid, journalId: j } }), 'closed', str(closing.note)),
    });
    await record(ctx, 'org.pln.orders.close', doc.id, `Cost difference ${wip} ${entity.currency}${journalId ? `, journal ${journalId}` : ''}`);
    return { ok: true, status: 'closed', journalId };
}
