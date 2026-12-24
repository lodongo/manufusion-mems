import { createHash } from 'node:crypto';
import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { orgUsers, record } from './org';
import { can, requireProcurement } from './procurementSetup';
import { VERY_CLOSE, screen, type Hit, type Subject } from '../src/shared/nameScreening';
import { SOURCES, listState, refreshList, screeningIndex } from './screeningLists';

// ---------------------------------------------------------------------------
// Every supplier, its owners and its directors are compared with the published sanctions and exclusion lists.
//
//   organizations/{org}/supplier_screenings/{vendorId}    the last comparison, every possible match and its decision,
//                                                         and what a senior person decided about orders already open
//
//   clear     nothing found, or every possible match was set aside with a reason
//   review    a possible match waits for a person: nothing new is awarded, ordered or paid until it is decided
//   blocked   a person confirmed the match: nothing new is awarded, ordered or paid, and nobody can switch that off
//
// A very close match, or one that was confirmed before, is set aside only when a second person agrees. Whoever registered
// or edited the supplier never decides. The supplier is never told. Changed names or a changed list compare again.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const nameOf = (d: Obj) => [str(d.firstName), str(d.lastName)].filter(Boolean).join(' ') || str(d.email);
export const screeningsPath = (orgId: string) => `organizations/${orgId}/supplier_screenings`;
export type State = 'clear' | 'review' | 'blocked' | 'unchecked';
export const WAITING = ['open', 'clearing'];
const OPEN_ORDERS = ['open', 'sent', 'partial', 'pending_approval', 'approved'];

export interface Owner { name: string; role: 'owner' | 'director'; kind: 'person' | 'company'; country: string; share: number | null }
export const ownersOf = (d: Obj): Owner[] => objs(d.owners).map((x) => ({ name: str(x.name), role: str(x.role) === 'director' ? 'director' : 'owner', kind: str(x.kind) === 'company' ? 'company' : 'person', country: str(x.country), share: Number.isFinite(Number(x.share)) && x.share !== null && x.share !== '' ? Number(x.share) : null }));
export function subjectsOf(d: Obj): Subject[] {
    const seen = new Set<string>(), out: Subject[] = [];
    const add = (name: string, kind: Subject['kind'], role: string) => { const k = name.toUpperCase().trim(); if (k.length > 1 && !seen.has(k)) { seen.add(k); out.push({ name, kind, role }); } };
    add(str(d.legalName), 'company', 'Legal name'); add(str(d.tradeName), 'company', 'Trading name'); add(str(o(d.bank).accountName), 'company', 'Bank account name');
    for (const x of ownersOf(d)) add(x.name, x.kind, x.role === 'director' ? 'Director' : 'Owner');
    return out;
}
const printOf = (s: Subject[]) => createHash('sha256').update(JSON.stringify(s)).digest('hex').slice(0, 16);

function stateOf(hits: Obj[]): Exclude<State, 'unchecked'> {
    if (hits.some((h) => str(h.status) === 'same' || (str(h.status) === 'clearing' && h.wasSame === true))) return 'blocked';
    return hits.some((h) => WAITING.includes(str(h.status))) ? 'review' : 'clear';
}
/** What a new comparison does to the decisions already made: they stay with their match; a confirmed one never disappears by itself. */
export function mergeHits(before: Obj[], found: Hit[], at: string): Obj[] {
    const out: Obj[] = found.map((h) => { const old = before.find((x) => str(x.key) === h.key); return old && (str(old.subject) === h.subject || str(old.status) !== 'different') ? { ...old, ...h, offList: false } : { ...h, status: 'open', foundAt: at, offList: false }; });
    for (const x of before) if (!out.some((h) => str(h.key) === str(x.key)) && (str(x.status) === 'same' || x.wasSame === true)) out.push({ ...x, offList: true });
    return out;
}

/** Compares one supplier now and keeps the result. */
export async function compare(orgId: string, vendor: Doc, version: string): Promise<Obj> {
    const subjects = subjectsOf(vendor.data), index = await screeningIndex(version), found = screen(index, subjects), at = nowIso(), path = `${screeningsPath(orgId)}/${vendor.id}`;
    for (let i = 0; i < 4; i++) {
        const old = await getDoc(path), d = old?.data ?? {}, hits = mergeHits(objs(d.hits), found, at), state = stateOf(hits), changed = state !== str(d.state) || hits.length !== objs(d.hits).length;
        const next: Obj = { ...d, vendorId: vendor.id, vendorName: str(vendor.data.legalName), state, hits, print: printOf(subjects), listVersion: version, checkedAt: at, checked: subjects.length, updatedAt: at,
            history: changed || !old ? [...objs(d.history), { at, by: 'mems', byName: 'MEMS', action: 'compared', note: hits.length ? `${hits.length} possible match(es)` : 'Nothing found' }].slice(-200) : objs(d.history) };
        if (await writeDoc(path, next as Doc['data'], old ? { updateTime: old.updateTime } : { exists: false })) return next;
    }
    throw new HttpError(409, 'This supplier is being compared by someone else. Try again in a moment.');
}

export interface Standing { state: State; why: string }
/** Where a supplier stands now. Compares first when its names or a list changed. */
export async function standing(orgId: string, vendor: Doc): Promise<Standing> {
    let lists = await listState();
    if (lists.missing.length === SOURCES.length) { for (const s of SOURCES) await refreshList(s.key); lists = await listState(); }
    if (lists.missing.length === SOURCES.length) return { state: 'unchecked', why: 'The official sanctions lists could not be read yet, so no supplier can be used. MEMS tries again every hour (Procurement, Supplier screening).' };
    let d = (await getDoc(`${screeningsPath(orgId)}/${vendor.id}`))?.data;
    if (!d || str(d.listVersion) !== lists.version || str(d.print) !== printOf(subjectsOf(vendor.data))) d = (await compare(orgId, vendor, lists.version)) as Doc['data'];
    const state = str(d.state) as State, name = str(vendor.data.legalName) || vendor.id;
    return { state, why: state === 'blocked' ? `${name} is blocked: it was confirmed on an official sanctions or exclusion list. Nothing new can be awarded, ordered or paid.` : state === 'review' ? `${name} is paused: a possible match with an official list waits for a decision (Procurement, Supplier screening).` : '' };
}
/** Refuses anything new with a supplier that is not clear. There is no way around it, not even while testing. */
export async function needClear(orgId: string, vendor: Doc): Promise<void> {
    const s = await standing(orgId, vendor);
    if (s.state !== 'clear') throw new HttpError(409, s.why);
}
/** The same for a supplier known by its number. */
export async function needClearId(orgId: string, vendorId: string): Promise<void> {
    const v = vendorId ? await getDoc(`organizations/${orgId}/vendors/${vendorId}`) : null;
    if (v) await needClear(orgId, v);
}
/** Goods already on their way are taken in only when a senior person allowed it; payment stays blocked. */
export async function needDeliverable(orgId: string, vendorId: string, base: string): Promise<void> {
    const v = await getDoc(`organizations/${orgId}/vendors/${vendorId}`);
    if (!v) return;
    const s = await standing(orgId, v);
    if (s.state === 'clear') return;
    const d = (await getDoc(`${screeningsPath(orgId)}/${vendorId}`))?.data;
    if (str(o(o(d?.orders)[base]).decision) !== 'deliver') throw new HttpError(409, `${s.why} Goods of this order are received only after a senior decision on it.`);
}

/** The daily work of one organization: compare every supplier whose names or lists changed. Returns false when time ran out. */
export async function screenOrg(orgId: string, deadline: number): Promise<{ done: boolean; compared: number; waiting: number }> {
    const lists = await listState();
    let compared = 0, waiting = 0;
    if (lists.missing.length === SOURCES.length) return { done: true, compared, waiting };
    const [vendors, kept] = await Promise.all([listDocs(`organizations/${orgId}/vendors`), listDocs(screeningsPath(orgId))]), by = new Map(kept.map((k) => [k.id, k.data]));
    for (const v of vendors) {
        if (!['approved', 'suspended', 'pending_approval'].includes(str(v.data.status))) continue;
        if (Date.now() > deadline) return { done: false, compared, waiting };
        const d = by.get(v.id);
        if (d && str(d.listVersion) === lists.version && str(d.print) === printOf(subjectsOf(v.data))) { if (str(d.state) === 'review') waiting++; continue; }
        const r = await compare(orgId, v, lists.version);
        compared++; if (str(r.state) === 'review') waiting++;
    }
    return { done: true, compared, waiting };
}

const baseOf = (id: string) => id.replace(/-V\d+$/, '');
async function openOrders(orgId: string, vendorId: string) {
    const latest = new Map<string, Doc>();
    for (const p of await listDocs(`organizations/${orgId}/procurement_orders`)) if (str(p.data.vendorId) === vendorId && OPEN_ORDERS.includes(str(p.data.status))) latest.set(baseOf(p.id), p);
    return Array.from(latest, ([base, p]) => ({ id: p.id, base, status: str(p.data.status), total: Number(p.data.total) || 0, currency: str(p.data.currency), received: objs(p.data.lines).some((l) => Number(l.receivedQty) > 0) }));
}
const mayView = (ctx: OrgContext) => ['PRC.screening.decide', 'PRC.screening.senior', 'PRC.vendors.view', 'PRC.vendors.manage', 'PRC.vendors.approve'].some((p) => can(ctx, p));
function needView(ctx: OrgContext) { requireProcurement(ctx); if (!mayView(ctx)) throw new HttpError(403, 'You do not have permission to see supplier screening.'); }
const tied = (ctx: OrgContext, v: Obj) => str(v.createdBy) === ctx.uid || strs(v.editors).includes(ctx.uid);
/** Which matches this person may decide, from the same rule the decision enforces. */
export function mayDecide(ctx: OrgContext, vendor: Obj, h: Obj): string {
    if (!can(ctx, 'PRC.screening.decide')) return 'Only a supplier screening officer decides.';
    if (tied(ctx, vendor)) return 'You registered or edited this supplier, so someone else must decide.';
    if (str(h.status) === 'clearing' && str(o(h.first).by) === ctx.uid) return 'You set this aside first, so a second person must agree.';
    return '';
}
const reasonOf = (v: unknown, min: number) => { const r = str(v).replace(/\s+/g, ' ').trim().slice(0, 600); if (r.length < min) throw new HttpError(400, `Explain the decision (at least ${min} characters).`); return r; };
const COMPARED = ['Date of birth or registration', 'Country and address', 'Registration or identity number', 'Owners and directors', 'Business activity', 'Asked the supplier for proof'];
const STATUS: Record<string, string> = { open: 'Waiting for a decision', clearing: 'Waiting for a second person', different: 'Not the same party', same: 'Confirmed match' };

async function change(ctx: OrgContext, vendorId: string, run: (d: Obj, vendor: Doc) => Promise<{ patch: Obj; action: string; note: string }>) {
    const vendor = /^[A-Za-z0-9_-]{1,40}$/.test(vendorId) ? await getDoc(`organizations/${ctx.orgId}/vendors/${vendorId}`) : null, path = `${screeningsPath(ctx.orgId)}/${vendorId}`, doc = vendor ? await getDoc(path) : null;
    if (!vendor || !doc) throw new HttpError(404, 'This supplier has not been compared yet.');
    const c = await run(doc.data, vendor), at = nowIso();
    const next: Obj = { ...doc.data, ...c.patch, updatedAt: at, history: [...objs(doc.data.history), { at, by: ctx.uid, byName: nameOf(ctx.me?.data ?? {}), action: c.action, note: c.note }].slice(-200) };
    if (!(await writeDoc(path, next as Doc['data'], { updateTime: doc.updateTime }))) throw new HttpError(409, 'Someone else just changed this. Open it again.');
    await record(ctx, `org.procurement.screening.${c.action.replace(/ /g, '_')}`, vendorId, c.note.slice(0, 400));
    return next;
}

export const supplierScreeningRoutes = {
    'POST /api/org/procurement/screening/list': [
        orgRoute('org.procurement.screening.list', 'PRC.case.view', async (ctx) => {
            needView(ctx);
            const [vendors, kept, lists] = await Promise.all([listDocs(`organizations/${ctx.orgId}/vendors`), listDocs(screeningsPath(ctx.orgId)), listState()]), by = new Map(kept.map((k) => [k.id, k.data]));
            const rows = vendors.filter((v) => ['approved', 'suspended', 'pending_approval'].includes(str(v.data.status))).map((v) => {
                const d = by.get(v.id), hits = objs(d?.hits), owners = ownersOf(v.data);
                return { id: v.id, name: str(v.data.legalName), country: str(o(v.data.address).country), state: d ? str(d.state) : 'unchecked', waiting: hits.filter((h) => WAITING.includes(str(h.status))).length, topScore: Math.round(Math.max(0, ...hits.filter((h) => str(h.status) !== 'different').map((h) => Number(h.score) || 0)) * 100), owners: owners.length, checkedAt: str(d?.checkedAt), vendorStatus: str(v.data.status) };
            }).sort((a, b) => 'blocked,review,unchecked,clear'.indexOf(a.state) - 'blocked,review,unchecked,clear'.indexOf(b.state) || a.name.localeCompare(b.name));
            return { rows: rows.slice(0, 5000), lists: lists.sources, can: { decide: can(ctx, 'PRC.screening.decide'), senior: can(ctx, 'PRC.screening.senior'), run: can(ctx, 'PRC.screening.decide') || can(ctx, 'PRC.vendors.manage') } };
        }),
    ],
    'POST /api/org/procurement/screening/get': [
        orgRoute('org.procurement.screening.get', 'PRC.case.view', async (ctx) => {
            needView(ctx);
            const id = str(ctx.body.vendorId), v = /^[A-Za-z0-9_-]{1,40}$/.test(id) ? await getDoc(`organizations/${ctx.orgId}/vendors/${id}`) : null;
            if (!v) throw new HttpError(404, 'Supplier not found.');
            const d = (await getDoc(`${screeningsPath(ctx.orgId)}/${id}`))?.data ?? {}, state = str(d.state) || 'unchecked', decisions = o(d.orders);
            await record(ctx, 'org.procurement.screening.view', id, state);
            return {
                id, name: str(v.data.legalName), state, checkedAt: str(d.checkedAt), subjects: subjectsOf(v.data), ownersMissing: !ownersOf(v.data).length,
                hits: objs(d.hits).map((h) => ({ key: str(h.key), source: SOURCES.find((s) => s.key === str(h.source))?.name ?? '', page: SOURCES.find((s) => s.key === str(h.source))?.page ?? '', ref: str(h.ref), kind: str(h.kind), listed: str(h.listed), note: str(h.note), subject: str(h.subject), role: str(h.role), score: Math.round((Number(h.score) || 0) * 100), status: str(h.status), statusLabel: STATUS[str(h.status)] ?? '', offList: h.offList === true, wasSame: h.wasSame === true, second: (Number(h.score) || 0) >= VERY_CLOSE || str(h.status) === 'same',
                    first: { byName: str(o(h.first).byName), at: str(o(h.first).at), reason: str(o(h.first).reason) }, decided: { byName: str(h.byName), at: str(h.at), reason: str(h.reason), compared: strs(h.compared) }, why: mayDecide(ctx, v.data, h) })),
                orders: state === 'blocked' && can(ctx, 'PRC.screening.senior') || state === 'blocked' && can(ctx, 'PRC.po.view') ? (await openOrders(ctx.orgId, id)).map((x) => ({ ...x, decision: str(o(decisions[x.base]).decision), byName: str(o(decisions[x.base]).byName), at: str(o(decisions[x.base]).at), reason: str(o(decisions[x.base]).reason) })) : [],
                senior: can(ctx, 'PRC.screening.senior') && !tied(ctx, v.data), compared: COMPARED, history: objs(d.history).slice().reverse(),
            };
        }),
    ],
    'POST /api/org/procurement/screening/run': [
        orgRoute('org.procurement.screening.run', 'PRC.case.view', async (ctx) => {
            needView(ctx);
            if (!can(ctx, 'PRC.screening.decide') && !can(ctx, 'PRC.vendors.manage')) throw new HttpError(403, 'You do not run supplier screening.');
            const id = str(ctx.body.vendorId), key = str(ctx.body.list);
            if (key) {
                if (!SOURCES.some((s) => s.key === key)) throw new HttpError(400, 'Choose a list.');
                const { rateLimit } = await import('./core');
                await rateLimit('screening-list', key, 6, 3600);
                const r = await refreshList(key, true);
                await record(ctx, 'org.procurement.screening.list_load', key, r);
                return { ok: r !== 'failed', result: r };
            }
            const v = /^[A-Za-z0-9_-]{1,40}$/.test(id) ? await getDoc(`organizations/${ctx.orgId}/vendors/${id}`) : null;
            if (!v) throw new HttpError(404, 'Supplier not found.');
            const lists = await listState();
            if (lists.missing.length === SOURCES.length) throw new HttpError(409, 'The official lists are not loaded yet. Load them first.');
            const d = await compare(ctx.orgId, v, lists.version);
            await record(ctx, 'org.procurement.screening.run', id, str(d.state));
            return { ok: true, state: str(d.state) };
        }),
    ],
    'POST /api/org/procurement/screening/decide': [
        orgRoute('org.procurement.screening.decide', 'PRC.screening.decide', async (ctx) => {
            needView(ctx);
            const keys = strs(ctx.body.keys).slice(0, 40), verdict = str(ctx.body.verdict), reason = reasonOf(ctx.body.reason, 20), compared = strs(ctx.body.compared).filter((x) => COMPARED.includes(x));
            if (!keys.length || !['same', 'different'].includes(verdict)) throw new HttpError(400, 'Choose the matches and your decision.');
            if (!compared.length) throw new HttpError(400, 'Tick what you compared.');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you compared the details yourself.');
            let blocked = false;
            const next = await change(ctx, str(ctx.body.vendorId), async (d, vendor) => {
                const at = nowIso(), byName = nameOf(ctx.me?.data ?? {}), hits = objs(d.hits);
                for (const k of keys) {
                    const h = hits.find((x) => str(x.key) === k);
                    if (!h) throw new HttpError(409, 'A match is no longer there. Open the supplier again.');
                    const why = mayDecide(ctx, vendor.data, h);
                    if (why) throw new HttpError(403, why);
                    if (verdict === 'same' ? str(h.status) === 'same' : str(h.status) === 'different') throw new HttpError(409, 'That match was already decided.');
                }
                const out = hits.map((h): Obj => {
                    if (!keys.includes(str(h.key))) return h;
                    const mark = { by: ctx.uid, byName, at, reason, compared };
                    if (verdict === 'same') return { ...h, ...mark, status: 'same', wasSame: true, first: null };
                    if (str(h.status) === 'clearing') return { ...h, ...mark, status: 'different', wasSame: false };
                    if ((Number(h.score) || 0) >= VERY_CLOSE || str(h.status) === 'same') return { ...h, status: 'clearing', first: mark };
                    return { ...h, ...mark, status: 'different' };
                });
                const state = stateOf(out); blocked = state === 'blocked';
                return { patch: { hits: out, state, ...(blocked ? { openOrders: (await openOrders(ctx.orgId, vendor.id)).map((x) => x.base) } : { openOrders: [], orders: {} }) }, action: verdict === 'same' ? 'match confirmed' : 'match set aside', note: `${keys.length} match(es). ${reason}` };
            });
            return { ok: true, state: str(next.state) };
        }),
    ],
    // Orders that were already open when the match was confirmed. Payment stays blocked whatever is decided here.
    'POST /api/org/procurement/screening/order': [
        orgRoute('org.procurement.screening.order', 'PRC.screening.senior', async (ctx) => {
            needView(ctx);
            const base = baseOf(str(ctx.body.order)), decision = str(ctx.body.decision), reason = reasonOf(ctx.body.reason, 20);
            if (!['stop', 'deliver'].includes(decision)) throw new HttpError(400, 'Choose what happens to the order.');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you checked what the law allows.');
            const next = await change(ctx, str(ctx.body.vendorId), async (d, vendor) => {
                if (str(d.state) !== 'blocked') throw new HttpError(409, 'This supplier is not blocked.');
                if (tied(ctx, vendor.data)) throw new HttpError(403, 'You registered or edited this supplier, so someone else must decide.');
                if (objs(d.hits).some((h) => str(h.status) === 'same' && str(h.by) === ctx.uid)) throw new HttpError(403, 'You confirmed the match, so a different senior person decides about its orders.');
                const orders = await openOrders(ctx.orgId, vendor.id);
                if (!orders.some((x) => x.base === base)) throw new HttpError(409, 'That order is not open.');
                return { patch: { openOrders: orders.map((x) => x.base), orders: { ...o(d.orders), [base]: { decision, reason, by: ctx.uid, byName: nameOf(ctx.me?.data ?? {}), at: nowIso() } } }, action: 'order decided', note: `${base}: ${decision === 'stop' ? 'stop and cancel' : 'take in goods already on their way'}. ${reason}` };
            });
            if (decision === 'stop') {
                const po = (await openOrders(ctx.orgId, str(ctx.body.vendorId))).find((x) => x.base === base), doc = po && await getDoc(`organizations/${ctx.orgId}/procurement_orders/${po.id}`);
                const owner = str(doc?.data.ownerUid) || str(doc?.data.createdBy), user = (await orgUsers(ctx.orgId)).find((u) => u.id === owner);
                return { ok: true, state: str(next.state), next: `The buyer${user ? `, ${nameOf(user.data)},` : ''} cancels the order.` };
            }
            return { ok: true, state: str(next.state), next: 'Goods already on their way can be received. Nothing is paid.' };
        }),
    ],
};
