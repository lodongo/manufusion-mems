import { HttpError, fieldEq, getDoc, isObj, listDocs, runQuery, str, type Doc } from './core';
import { hasPerm, orgRoute, type OrgContext } from './guards';
import { audit } from './audit';
import { byType, card, helpersFor, participantsOf, visibleFor } from './recordSearch';

// ---------------------------------------------------------------------------
// One thread through every module: where a need began, what was bought for it, received, invoiced and paid, and who did
// what. Anyone who may open a record may read its trail. A person who takes part in one record of the thread sees where
// the others stand, without amounts or content, so a maintenance planner can follow an order he may not open.
// Nothing here can be edited: it reads the records and the audit trail.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const base = (id: string) => id.replace(/-V\d+$/, '');
const verOf = (id: string) => Number(/-V(\d+)$/.exec(id)?.[1] ?? 1);
const MAX = 80;
/** The order in which a purchase travels; the screen groups the thread by it. */
export const PHASES = ['Need', 'Production', 'Transfer', 'Requirement', 'Sourcing', 'Order', 'Received', 'Invoice and payment', 'Asset'] as const;
const PHASE: Record<string, (typeof PHASES)[number]> = { MO: 'Production', TRF: 'Transfer', WR: 'Need', WA: 'Need', WO: 'Need', CMR: 'Need', SOP: 'Need', ACQ: 'Need', PRJ: 'Need', EMG: 'Need', MAT: 'Need', PR: 'Requirement', PBR: 'Requirement', QTN: 'Sourcing', TND: 'Sourcing', CMP: 'Sourcing', PRQ: 'Order', PO: 'Order', PA: 'Order', STM: 'Order', SJB: 'Received', TMS: 'Received', QIN: 'Received', UCN: 'Received', RTV: 'Received', INV: 'Invoice and payment', SCN: 'Invoice and payment', ADV: 'Invoice and payment', PAY: 'Invoice and payment', AST: 'Asset' };

/** Screens that open one record by its number. */
const OPENS = new Set(['PR', 'QTN', 'PRQ', 'PO', 'PA', 'QIN', 'RTV', 'EMG', 'WO', 'WR', 'ACQ', 'PRJ', 'MO', 'TRF', 'ADV', 'SCN', 'AST', 'VEN', 'STM', 'SJB']);
const pathOf = (type: string, link: string, id: string) => (type === 'INV' ? `fin_ap/invoices/${id}` : OPENS.has(type) ? `${link}/${id}` : link);
/** Until sealed offers are opened, the log says nothing about who answered. */
const sealedNow = (type: string, d: Obj) => type === 'QTN' && o(d.review).sealed === true && !str(o(d.opening).openedAt) && str(d.status) === 'sourcing';

export interface Store { get(type: string, id: string): Promise<Doc | null>; list(type: string): Promise<Doc[]>; receipts(): Promise<Doc[]> }
export function storeOf(orgId: string): Store {
    const lists = new Map<string, Promise<Doc[]>>(), root = `organizations/${orgId}`, coll = (t: string) => byType.get(t)!.coll;
    const list = (t: string) => { if (!lists.has(t)) lists.set(t, listDocs(`${root}/${coll(t)}`)); return lists.get(t)!; };
    return { list, get: async (t, id) => (lists.has(t) ? (await list(t)).find((x) => x.id === id) ?? null : getDoc(`${root}/${coll(t)}/${id}`)), receipts: () => listDocs(`${root}/asset_receipts`) };
}
const reqsOf = (d: Obj) => Array.from(new Set([str(d.requirementId), ...(Array.isArray(d.requirementIds) ? d.requirementIds.map(str) : []), ...objs(d.lines).map((l) => str(l.requirementId))].filter(Boolean)));
/** Newest version of each order. */
const newest = (docs: Doc[]) => { const m = new Map<string, Doc>(); for (const p of docs) { const w = m.get(base(p.id)); if (!w || verOf(p.id) > verOf(w.id)) m.set(base(p.id), p); } return Array.from(m.values()); };

/** Every record that belongs to the same purchase, found from the record given. First up to the need, then down from it. */
export async function threadOf(s: Store, type: string, id: string): Promise<Map<string, { type: string; doc: Doc }>> {
    const out = new Map<string, { type: string; doc: Doc }>();
    const add = (t: string, d: Doc | null | undefined) => { if (d && out.size < MAX && !out.has(`${t}:${d.id}`)) out.set(`${t}:${d.id}`, { type: t, doc: d }); };
    const start = await s.get(type, id);
    if (!start) return out;
    add(type, start);
    const reqs = new Set<string>(), orders = new Set<string>(), d = start.data;
    const order = (x: string) => { if (x) orders.add(base(x)); };
    // Up to the need.
    if (type === 'PR') reqs.add(id);
    if (['QTN', 'PRQ', 'EMG'].includes(type)) reqsOf(d).forEach((r) => reqs.add(r));
    if (type === 'PRQ') order(str(d.orderId));
    if (type === 'PO') order(id);
    if (['INV', 'QIN', 'RTV', 'ADV', 'SCN', 'UCN', 'SJB', 'TMS'].includes(type)) order(str(d.poBase) || str(d.poId));
    if (type === 'PAY') for (const i of objs(d.invoices)) { const inv = await s.get('INV', str(i.id)); add('INV', inv); order(str(inv?.data.poBase) || str(inv?.data.poId)); }
    // The plan an order was made for, and the orders made for a plan.
    if (type === 'MO' && str(o(d.source).setId)) { const set = str(o(d.source).setId); add('CMR', await s.get('CMR', set)); for (const r of await s.list('PR')) if (str(o(r.data.planningSource).setId) === set) reqs.add(r.id); }
    if (type === 'AST') order(str(o(d.purchase).orderId));
    if (orders.size) for (const p of (await s.list('PO')).filter((x) => orders.has(base(x.id)))) reqsOf(p.data).forEach((r) => reqs.add(r));
    if (['WO', 'WR', 'CMR', 'ACQ', 'PRJ', 'MAT'].includes(type)) {
        const wos = type === 'WO' ? [id] : type === 'WR' ? (await s.list('WO')).filter((w) => str(w.data.wrCode) === id).map((w) => w.id) : [];
        for (const w of wos) if (type === 'WR') add('WO', await s.get('WO', w));
        for (const r of await s.list('PR')) {
            const x = r.data, inv = o(x.investment);
            if ((wos.length && (wos.includes(str(o(x.maintenanceSource).woCode)) || objs(x.lines).some((l) => wos.includes(str(o(l.maintenanceSource).woCode))))) || (type === 'CMR' && str(o(x.planningSource).setId) === id) || (type === 'ACQ' && str(inv.kind) === 'asset' && str(inv.id) === id) || (type === 'PRJ' && str(inv.kind) === 'project' && str(inv.id) === id)
                || (type === 'MAT' && !['cancelled', 'rejected'].includes(str(x.status)) && objs(x.lines).some((l) => str(l.materialId) === id))) reqs.add(r.id);
        }
    }
    // Where each requirement came from.
    for (const r of Array.from(reqs).slice(0, 40)) {
        const x = await s.get('PR', r);
        if (!x) continue;
        add('PR', x);
        const wo = str(o(x.data.maintenanceSource).woCode), inv = o(x.data.investment), set = str(o(x.data.planningSource).setId);
        if (wo) { const w = await s.get('WO', wo); add('WO', w); if (str(w?.data.wrCode)) add('WR', await s.get('WR', str(w!.data.wrCode))); }
        if (str(inv.id)) add(str(inv.kind) === 'project' ? 'PRJ' : 'ACQ', await s.get(str(inv.kind) === 'project' ? 'PRJ' : 'ACQ', str(inv.id)));
        if (set) add('CMR', await s.get('CMR', set));
    }
    for (const c of Array.from(out.values()).filter((x) => x.type === 'CMR')) for (const p of await s.list('MO')) if (str(o(p.data.source).setId) === c.doc.id) add('MO', p);
    // Down from the requirements.
    if (reqs.size || orders.size) {
        const [cases, rqs, pos] = await Promise.all([s.list('QTN'), s.list('PRQ'), s.list('PO')]);
        for (const c of cases) if (reqs.has(str(c.data.requirementId))) add('QTN', c);
        for (const c of rqs) if (reqsOf(c.data).some((r) => reqs.has(r))) add('PRQ', c);
        for (const p of newest(pos)) if (orders.has(base(p.id)) || reqsOf(p.data).some((r) => reqs.has(r))) { add('PO', p); orders.add(base(p.id)); }
    }
    if (orders.size) {
        const of = (x: Doc) => orders.has(base(str(x.data.poBase) || str(x.data.poId) || str(o(x.data.purchase).orderId) || '-'));
        const [ins, rtv, scn, adv, inv, pay, recs] = await Promise.all([s.list('QIN'), s.list('RTV'), s.list('SCN'), s.list('ADV'), s.list('INV'), s.list('PAY'), s.receipts()]);
        for (const [t, docs] of [['QIN', ins], ['RTV', rtv], ['SCN', scn], ['ADV', adv], ['INV', inv]] as Array<[string, Doc[]]>) for (const x of docs) if (of(x)) add(t, x);
        for (const p of Array.from(out.values()).filter((x) => x.type === 'PO')) if (str(o(p.doc.data.servicePlan).termsId)) { add('STM', await s.get('STM', str(o(p.doc.data.servicePlan).termsId))); for (const t of ['SJB', 'TMS']) for (const x of await s.list(t)) if (of(x)) add(t, x); }
        const mine = new Set(Array.from(out.values()).filter((x) => x.type === 'INV').map((x) => x.doc.id));
        for (const p of pay) if (objs(p.data.invoices).some((i) => mine.has(str(i.id)))) add('PAY', p);
        for (const r of recs.filter(of)) for (const t of objs(r.data.tags)) if (str(t.tag)) add('AST', await s.get('AST', str(t.tag)));
    }
    return out;
}

export interface TrailEvent { at: string; type: string; ref: string; who: string; what: string; note: string; change: string; source: 'record' | 'log'; outcome: string }
const words = (s: string) => s.replace(/_/g, ' ');
function eventsOf(type: string, ref: string, d: Obj): TrailEvent[] {
    const out = objs(d.history).filter((h) => str(h.at)).map((h): TrailEvent => ({ at: str(h.at), type, ref, who: str(h.byName) || str(h.name), what: words(str(h.action) || str(h.event) || str(h.title)), note: (str(h.note) || str(h.details) || str(h.reason)).slice(0, 400), change: str(h.from) && str(h.to) && str(h.from) !== str(h.to) ? `${words(str(h.from))} → ${words(str(h.to))}` : '', source: 'record', outcome: 'success' }));
    for (const s of [...objs(o(d.approval).steps), ...objs(o(d.coa).steps)]) if (str(s.at) && !out.some((e) => e.at === str(s.at))) out.push({ at: str(s.at), type, ref, who: str(s.byName), what: `${str(s.status)} level ${str(s.level)}`, note: str(s.note).slice(0, 400), change: str(s.positionTitle), source: 'record', outcome: 'success' });
    return out;
}
async function logOf(orgId: string, type: string, ref: string, id: string, quiet = false): Promise<TrailEvent[]> {
    const docs = (await Promise.all(['targetLabel', 'targetId'].map((f) => runQuery({ from: [{ collectionId: 'audit_events' }], where: fieldEq(f, id), limit: 500 }, `organizations/${orgId}`)))).flat();
    return Array.from(new Map(docs.map((x) => [x.id, x])).values()).filter((x) => !quiet || !str(x.data.action).startsWith('supplier.')).map(({ data: a }) => ({ at: str(a.at), type, ref, who: str(a.actorEmail), what: str(a.action) === 'records.trail' ? 'read the history' : str(a.action).replace(/^org\./, '').replace(/[._]/g, ' '), note: str(a.details).slice(0, 400), change: '', source: 'log' as const, outcome: str(a.outcome) }));
}

export const recordTrailRoutes = {
    // The thread of a record and everything recorded about the parts this person may open. Body: { type, id, log? }.
    'POST /api/org/records/trail': [
        orgRoute('org.records.trail', 'ADM.records.search', async (ctx: OrgContext) => {
            const type = str(ctx.body.type).toUpperCase(), id = str(ctx.body.id), src = byType.get(type);
            if (!src || !/^[A-Za-z0-9_.-]{1,100}$/.test(id)) throw new HttpError(404, 'Record not found.');
            const thread = await threadOf(storeOf(ctx.orgId), type, id), first = thread.get(`${type}:${id}`);
            const h = await helpersFor(ctx);
            if (!first || !(await visibleFor(h, src, id, first.doc.data))) throw new HttpError(404, 'Record not found.');
            const reader = ctx.role === 'org_super_admin' || hasPerm(ctx.permissions, 'ADM.audit'), list = Array.from(thread.values());
            const seen = await Promise.all(list.map(async (x) => x === first || reader || visibleFor(h, byType.get(x.type)!, x.doc.id, x.doc.data)));
            const party = reader || list.some((x) => participantsOf(x.doc.data).has(ctx.uid));
            const records = list.flatMap((x, i) => {
                const s = byType.get(x.type)!, c = card(s, x.doc.id, x.doc.data), common = { phase: PHASE[x.type] ?? 'Need', open: seen[i], here: x === first };
                if (seen[i]) return [{ ...c, ...common, link: pathOf(x.type, s.link, x.doc.id) }];
                return party ? [{ ...c, ...common, title: '', sub: '', link: '', linkLabel: '', token: '' }] : [];
            });
            const mine = list.filter((_x, i) => seen[i]), full = ctx.body.log === true;
            const events = mine.flatMap((x) => eventsOf(x.type, byType.get(x.type)!.ref(x.doc.id, x.doc.data), x.doc.data));
            if (full) events.push(...(await Promise.all(mine.slice(0, 25).map((x) => logOf(ctx.orgId, x.type, byType.get(x.type)!.ref(x.doc.id, x.doc.data), x.doc.id, sealedNow(x.type, x.doc.data))))).flat());
            events.sort((a, b) => b.at.localeCompare(a.at));
            await audit([{ category: 'access', action: 'records.trail', actor: ctx.actor, meta: ctx.meta, orgId: ctx.orgId, target: { type, id, label: id }, details: `${records.length} linked record(s)${full ? ', with the system log' : ''}` }]);
            return { records: records.sort((a, b) => PHASES.indexOf(a.phase as (typeof PHASES)[number]) - PHASES.indexOf(b.phase as (typeof PHASES)[number]) || a.updatedAt.localeCompare(b.updatedAt)), hidden: list.length - records.length, events: events.slice(0, 2000), phases: PHASES, more: thread.size >= MAX };
        }),
    ],
};
