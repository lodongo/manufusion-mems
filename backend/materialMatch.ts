import { HttpError, getDoc, isObj, listDocs, nowIso, writeDoc, type Doc } from './core';
import type { OrgContext } from './guards';
import { record } from './org';
import { withLock } from './finCore';
import { restrictionCodesOf } from './restrictionRules';
import { warehouseRestrictionMaster } from './stockMasters';
import { PROCUREMENT_UNITS } from './procurementUnits';
import { unitOf } from '../src/shared/unitRules';

// ---------------------------------------------------------------------------
// Every material that is bought is in the master data, and is received as that same material.
//
//   technical attributes filled in  ->  compared with every registered material of the same catalogue entry
//   more than 99% the same          ->  that material is used; there is no other choice
//   less                            ->  a new material is requested (PRC-001); a warehouse that does not hold the material
//                                       yet needs an extension (PRC-002). The purchase waits for the approval.
//
// Nothing about the match is typed by a person. It is worked out again each time a requirement is saved, opened for
// change or submitted, and when goods are received.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
export const SAME = 99;
const ENDED = ['rejected', 'cancelled', 'workflow_terminated', 'deleted'];

/** Published materials and where they are stocked. */
export const isPublished = (m: Doc) => !!str(m.data.materialNumber) && ['approved', 'active'].includes(str(m.data.status).toLowerCase());
export function linkedTo(m: Doc, warehouseId: string, exts: Doc[]): boolean {
    if ((Array.isArray(m.data.warehouseIds) ? m.data.warehouseIds.map(str) : []).includes(warehouseId)) return true;
    if (str(m.data.pushedAt) && str(m.data.warehouseId) === warehouseId) return true;
    return exts.some((e) => str(e.data.sourceId) === m.id && str(e.data.warehouseId) === warehouseId && str(e.data.status) === 'approved');
}

/** One value as text, so 30, "30" and "30.0" are the same, and the order of a list does not matter. */
export function valueText(v: unknown): string {
    if (Array.isArray(v)) return v.map(valueText).filter(Boolean).sort().join(',');
    const s = str(v).trim().toLowerCase().replace(/\s+/g, ' ');
    if (s !== '' && /^[+-]?[\d,]*\.?\d+$/.test(s) && Number.isFinite(Number(s.replace(/,/g, '')))) return String(Number(s.replace(/,/g, '')));
    return s.includes(',') ? s.split(',').map((x) => x.trim()).filter(Boolean).sort().join(',') : s;
}
/** How much two specifications of one catalogue entry agree, over every attribute that either of them fills in. */
export function agreement(a: Obj, b: Obj): { score: number; differ: string[] } {
    const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)])).filter((k) => valueText(a[k]) || valueText(b[k]));
    const differ = keys.filter((k) => valueText(a[k]) !== valueText(b[k]));
    return { score: keys.length ? (100 * (keys.length - differ.length)) / keys.length : 0, differ };
}

export interface Master { materials: Doc[]; exts: Doc[]; warehouses: Map<string, Doc> }
export async function loadMaster(orgId: string): Promise<Master> {
    const root = `organizations/${orgId}`;
    const [materials, exts, whs] = await Promise.all([listDocs(`${root}/materials`), listDocs(`${root}/material_extensions`), listDocs(`${root}/warehouses`)]);
    return { materials, exts, warehouses: new Map(whs.map((w): [string, Doc] => [w.id, w])) };
}
export interface Hit { id: string; number: string; name: string; state: 'registered' | 'waiting'; score: number; stocked: boolean; differ: string[] }
/** Registered materials, and requests in approval, of one catalogue entry: the closest first. */
export function hitsFor(master: Master, itemCode: string, attributes: Obj, warehouseId = ''): Hit[] {
    if (!itemCode) return [];
    return master.materials
        .filter((m) => str(m.data.materialCode) === itemCode && (isPublished(m) || str(m.data.status) === 'pending_approval'))
        .map((m): Hit => {
            const a = agreement(attributes, o(m.data.attributes));
            return { id: m.id, number: str(m.data.materialNumber), name: str(m.data.name) || str(m.data.shortText), state: isPublished(m) ? 'registered' : 'waiting', score: a.score, stocked: !!warehouseId && isPublished(m) && linkedTo(m, warehouseId, master.exts), differ: a.differ };
        })
        .sort((x, y) => Number(y.score > SAME) - Number(x.score > SAME) || Number(y.state === 'registered') - Number(x.state === 'registered') || Number(y.stocked) - Number(x.stocked) || y.score - x.score || x.id.localeCompare(y.id));
}
const attributesReady = (l: Obj) => objs(l.requiredAttrs).every((a) => valueText(o(l.attributes)[str(a.code)]) !== '');
const openExtension = (master: Master, materialId: string, warehouseId: string) => master.exts.find((e) => str(e.data.sourceId) === materialId && str(e.data.warehouseId) === warehouseId && !ENDED.includes(str(e.data.status)));

/** Ties one item to its material: by its number when it was picked, by its specification when it came from the catalogue. */
export function settleLine(master: Master, l: Obj): Obj {
    if (str(l.type) !== 'material' || isObj(l.maintenanceSource)) return l;
    const next: Obj = { ...l, masterWait: null, unitGap: '' }, wh = master.warehouses.has(str(l.costCenterId)) ? str(l.costCenterId) : '';
    let m: Doc | null = null;
    if (str(l.source) === 'catalogue') {
        const hit = str(l.itemCode) && attributesReady(l) ? hitsFor(master, str(l.itemCode), o(l.attributes), wh)[0] : undefined;
        if (hit && hit.score > SAME) {
            if (hit.state === 'registered') m = master.materials.find((x) => x.id === hit.id) ?? null;
            else next.masterWait = { kind: 'creation', id: hit.id, number: '' };
        }
        if (!m) { Object.assign(next, { materialId: '', materialNumber: '', warehouseId: '', warehouseCode: '', warehouseName: '', ...(str(l.itemCode) && str(l.entryName) ? { itemName: str(l.entryName), master: { code: str(l.itemCode), name: str(l.entryName) } } : {}) }); return next; }
    } else if (str(l.materialId)) m = master.materials.find((x) => x.id === str(l.materialId) && isPublished(x)) ?? null;
    if (!m) return next;
    const number = str(m.data.materialNumber), name = (str(m.data.name) || str(m.data.shortText)).slice(0, 160);
    Object.assign(next, { materialId: m.id, materialNumber: number, itemName: name, master: { code: number, name } });
    // Stock is counted in the unit of the material, so it is bought in that unit too.
    const kept = unitOf(PROCUREMENT_UNITS, '', str(m.data.uom));
    next.unitGap = kept && str(l.uomCode) && kept.code !== str(l.uomCode) ? `Quantity in ${kept.symbol}, the unit of ${number}` : '';
    if (str(l.source) !== 'warehouse') Object.assign(next, wh ? { warehouseId: wh, warehouseCode: str(l.costCenterCode), warehouseName: str(l.costCenterName) } : { warehouseId: '', warehouseCode: '', warehouseName: '' });
    if (wh && !linkedTo(m, wh, master.exts)) next.masterWait = { kind: 'extension', id: openExtension(master, m.id, wh)?.id ?? '', number };
    return next;
}
export async function settleLines(orgId: string, lines: Obj[]): Promise<Obj[]> {
    if (!lines.some((l) => str(l.type) === 'material' && !isObj(l.maintenanceSource))) return lines;
    const master = await loadMaster(orgId);
    return lines.map((l) => settleLine(master, l));
}
/** What the master data still asks of an item ('' when nothing). */
export function masterGap(l: Obj): string {
    if (str(l.type) !== 'material') return '';
    const w = o(l.masterWait);
    if (str(w.kind) === 'creation') return `Approval of the new material ${str(w.id)}`;
    if (str(w.kind) === 'extension') return str(w.id) ? `Approval of ${str(w.number)} for this warehouse (${str(w.id)})` : `Material ${str(w.number)} in the delivery warehouse`;
    return str(l.materialId) ? str(l.unitGap) : 'Material from the master data';
}

// ----- Requests -----

/** Where a new material will be kept, and the storage conditions it may have. */
export async function requestChoices(orgId: string, categoryCode: string, subcategoryCode: string, warehouseId: string) {
    const root = `organizations/${orgId}`, [whs, nodes, rules] = await Promise.all([listDocs(`${root}/warehouses`), listDocs(`${root}/structure`), warehouseRestrictionMaster()]), byId = new Map(nodes.map((n) => [n.id, n.data]));
    const holds = (w: Doc) => (Array.isArray(w.data.materialCategoryCodes) ? w.data.materialCategoryCodes.map(str) : [str(w.data.materialCategoryCode)]).includes(categoryCode);
    const warehouses = whs.filter((w) => holds(w) && (!warehouseId || w.id === warehouseId)).map((w) => ({ id: w.id, name: `${str(byId.get(w.id)?.name) || str(w.data.name) || w.id} (${str(byId.get(w.id)?.code) || w.id})` })).sort((a, b) => a.name.localeCompare(b.name));
    const conditions = rules.filter((r) => r.active).map((r) => ({ code: r.code, label: r.label }));
    // The storage condition of the place that already holds this kind of material is proposed.
    let proposed = conditions.length === 1 ? conditions[0].code : '';
    if (!proposed && warehouses.length === 1) for (const c of await listDocs(`${root}/warehouses/${warehouses[0].id}/clusters`)) {
        const subs = Array.isArray(c.data.subcategories) ? objs(c.data.subcategories).map((x) => str(x.code)) : [str(c.data.materialSubcategoryCode)], code = restrictionCodesOf(c.data.restrictionCodes, str(c.data.restrictionCode))[0];
        if (subs.includes(subcategoryCode) && conditions.some((x) => x.code === code)) { proposed = code; break; }
    }
    return { warehouses, conditions, proposed };
}

export interface NewMaterial { itemCode: string; name: string; categoryCode: string; subcategoryCode: string; familyCode: string; attributes: Obj; uomCode: string; warehouseId: string; condition: string; from: string }
/** Requests a material for a purchase and sends it to the approvers of the creation workflow. Never makes a second one. */
export async function requestNewMaterial(ctx: OrgContext, a: NewMaterial): Promise<{ id: string; state: 'registered' | 'waiting' | 'requested' }> {
    if (a.condition === '') throw new HttpError(400, 'Choose the storage condition.');
    if (a.warehouseId === '') throw new HttpError(400, 'Choose the warehouse that will keep this material.');
    return withLock(ctx.orgId, `material_request_${a.itemCode.replace(/[^A-Za-z0-9_-]/g, '_')}`, async () => {
        const { createMaterialDraft, submitMaterialDraft } = await import('./procurement');
        const master = await loadMaster(ctx.orgId), hit = hitsFor(master, a.itemCode, a.attributes, a.warehouseId)[0];
        if (hit && hit.score > SAME) return { id: hit.id, state: hit.state };
        // Repeating the same request with no comparable attributes does not create a second approval.
        const pending = master.materials.find(m => str(m.data.materialCode) === a.itemCode && str(m.data.status) === 'pending_approval' && str(m.data.requestedFrom) === a.from && Object.keys(a.attributes).length === 0 && Object.keys(o(m.data.attributes)).length === 0);
        if (pending) return { id: pending.id, state: 'waiting' };
        const attributes = Object.fromEntries(Object.entries(a.attributes).map(([k, v]) => [k, Array.isArray(v) ? v.map(str).join(',') : str(v).trim()]).filter(([, v]) => v));
        // A request the approvers returned is corrected and sent again under its own number.
        const mine = master.materials.find((m) => str(m.data.materialCode) === a.itemCode && str(m.data.status) === 'draft' && str(m.data.createdBy) === ctx.uid && str(m.data.requestedFrom) === a.from);
        const id = mine?.id ?? str((await createMaterialDraft({ ...ctx, permissions: [...ctx.permissions, 'PRC.create'], body: { materialCode: a.itemCode, categoryCode: a.categoryCode, subcategoryCode: a.subcategoryCode, familyCode: a.familyCode, name: a.name.slice(0, 160), attributes } })).id);
        const path = `organizations/${ctx.orgId}/materials/${id}`, doc = await getDoc(path);
        if (!doc) throw new HttpError(409, 'The material request could not be opened. Try again.');
        if (!(await writeDoc(path, { ...doc.data, attributes, uom: a.uomCode, supplyType: 'BIDDED', warehouseId: a.warehouseId, warehouseRestrictionCodes: [a.condition], warehouseRestriction: a.condition, requestedFrom: a.from, updatedBy: ctx.uid, updatedAt: nowIso() } as Doc['data'], { updateTime: doc.updateTime }))) throw new HttpError(409, 'The material request changed meanwhile. Try again.');
        await submitMaterialDraft(ctx, id, true);
        await record(ctx, 'org.procurement.req.material.request', id, `${a.name} for ${a.from}`.slice(0, 400));
        return { id, state: 'requested' };
    });
}
export async function requestExtension(ctx: OrgContext, materialId: string, warehouseId: string, from: string): Promise<{ id: string }> {
    return withLock(ctx.orgId, `material_extension_${materialId}_${warehouseId}`.replace(/[^A-Za-z0-9_-]/g, '_'), async () => {
        const open = openExtension(await loadMaster(ctx.orgId), materialId, warehouseId);
        if (open) return { id: open.id };
        const { requestMaterialExtension } = await import('./procurement');
        const { id } = await requestMaterialExtension(ctx, { sourceId: materialId, warehouseId, justification: `Bought for this warehouse on ${from}` }, true);
        await record(ctx, 'org.procurement.req.material.extend', id, `${materialId} to ${warehouseId} for ${from}`);
        return { id };
    });
}

// ----- At receipt -----

export interface LineMaterial { material: Doc | null; why: string; fix: '' | 'create' | 'extend' | 'identify'; waiting: string; candidate: Doc | null; spec: Obj | null }
/** The one material an order line may be received as in a warehouse. The receiver has no choice. */
export function materialOfLine(master: Master, line: Obj, requirementLine: Obj | null, warehouseId: string): LineMaterial {
    const none = (why: string, more: Partial<LineMaterial> = {}): LineMaterial => ({ material: null, why, fix: '', waiting: '', candidate: null, spec: null, ...more });
    const place = (m: Doc): LineMaterial => {
        if (linkedTo(m, warehouseId, master.exts)) return { material: m, why: '', fix: '', waiting: '', candidate: m, spec: null };
        const ext = openExtension(master, m.id, warehouseId);
        return none(ext ? `${str(m.data.materialNumber)} waits for approval in this warehouse (${ext.id}).` : `${str(m.data.materialNumber)} is not set up in this warehouse yet.`, { fix: ext ? '' : 'extend', waiting: ext?.id ?? '', candidate: m });
    };
    const id = str(line.materialId) || str(requirementLine?.materialId), code = str(line.itemCode);
    const known = master.materials.find((m) => isPublished(m) && (id ? m.id === id : !!code && (m.id === code || str(m.data.materialNumber) === code || (Array.isArray(m.data.materialNumberAliases) && m.data.materialNumberAliases.map(str).includes(code)))));
    if (known) return place(known);
    const spec = str(requirementLine?.source) === 'catalogue' && str(requirementLine?.itemCode) && attributesReady(requirementLine!) ? requirementLine! : null;
    if (!spec) return none('This line was ordered without a material number. The buyer names the registered material first.', { fix: 'identify' });
    const hit = hitsFor(master, str(spec.itemCode), o(spec.attributes), warehouseId)[0];
    if (hit && hit.score > SAME) return hit.state === 'registered' ? place(master.materials.find((m) => m.id === hit.id)!) : none(`The new material ${hit.id} waits for approval.`, { waiting: hit.id });
    return none('No registered material has this specification. It must be created and approved first.', { fix: 'create', spec });
}
