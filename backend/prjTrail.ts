import { byPhase } from '../src/shared/projectIdeas';
import { isObj, listDocs, str, type Doc } from './core';
import { isTest } from './testRecords';
import { requirementsPath } from './procurementSetup';
import { ordersPath } from './purchaseOrders';
import { envFor, type Adapter, type Env } from './workflowActions';
import type { OrgContext } from './guards';
import { BUY_STEPS, type BuyStep } from '../src/shared/projectItems';
import type { Cover, Fact, FactKey } from '../src/shared/planTrack';

// ---------------------------------------------------------------------------
// Every purchase of a project, step by step, read from the purchase itself: requirement, RFP or RFQ, offers, award, order,
// approval, delivery, invoice and payment, with the person whose turn it is. Nothing is typed or stored here.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const r2 = (n: number) => Math.round(n * 100) / 100;
const baseOf = (id: string) => id.replace(/-V\d+$/, '');
export const STEP_KEYS = Object.keys(BUY_STEPS) as BuyStep[];
const DEAD = ['cancelled', 'rejected', 'discarded'];
export interface Purchase { split?: Array<{ milestone: string; phase: string; part: number }>; id: string; project: string; phase: string; milestone: string; title: string; /** The step it waits at. Empty when it is paid. */ step: BuyStep | ''; reached: number; amount: number; currency: string; supplier: string; next: string; who: string; mine: boolean; since: string; ref: string; link: string; test: boolean; requirementId: string; orderId: string; kind: string; items: string[]; /** The lines of scopes it buys. */ cover: Cover[]; /** What its records say of each step. */ facts: Partial<Record<FactKey, Fact>>; /** Status of the order itself. */ state: string }
/** The part of a purchase that each milestone and phase pays, when its lines do not all share one. */
function splitOf(lines: Array<Record<string, unknown>>, weight: (l: Record<string, unknown>) => number): Array<{ milestone: string; phase: string; part: number }> {
    const list = byPhase(lines.map((l) => ({ ...(l.investment as Record<string, unknown>), value: weight(l) })), (l) => Number((l as Record<string, unknown>).value) || 0), total = list.reduce((s, x) => s + x.amount, 0);
    return total > 0 ? list.map((x) => ({ milestone: x.wbs, phase: x.phase, part: x.amount / total })) : [];
}
// ----- What the records say, step by step -----

const yes = (at: unknown): Fact => ({ pct: 100, at: str(at) }), no: Fact = { pct: 0, at: '' }, part = (pct: number, at: unknown): Fact => (pct >= 99.999 ? yes(at) : { pct: Math.max(0, Math.min(99, Math.round(pct * 10) / 10)), at: '' }), WRITING = ['draft', 'validated', 'returned'], first = (l: unknown[]) => l.map(str).filter(Boolean).sort()[0] ?? '', last = (l: unknown[]) => l.map(str).filter(Boolean).sort().pop() ?? '';
function needFacts(d: Obj): Purchase['facts'] { const s = str(d.status), open = ['draft', 'returned_user', 'unverified'].includes(s); return { spec: yes(d.createdAt), need: open ? { pct: 50, at: '' } : yes(str(d.submittedAt) || str(d.createdAt)), need_ok: open || s === 'pending_approval' ? no : yes(str(d.approvedAt) || str(d.updatedAt)) }; }
function quoteFacts(q: Obj): Purchase['facts'] {
    const s = str(q.status), invites = objs(q.invites), quotes = objs(q.quotes), rec = o(q.recommendation), over = !['reviewing', 'researching', 'consulting', 'sourcing'].includes(s), answered = invites.filter((i) => !['', 'invited'].includes(str(i.status))).length;
    return { rfp: invites.length || over ? yes(first(invites.map((i) => i.invitedAt)) || q.updatedAt) : no, offers: over ? yes(last(quotes.map((x) => x.receivedAt || x.createdAt)) || q.updatedAt) : part(invites.length ? Math.min(99, (answered / invites.length) * 100) : 0, ''), award: over && str(o(rec.waiver).status) !== 'pending' ? yes(str(rec.at) || q.updatedAt) : no };
}
/** An amendment that is still being approved never takes back what the version in force already reached. */
function orderFacts(versions: Doc[], bills: Doc[], registered: number, posted: number, mine: (l: Obj) => boolean): Purchase['facts'] {
    const l = versions.map((v) => v.data), good = l.filter((d) => ![...WRITING, 'pending_approval'].includes(str(d.status))), sent = l.filter((d) => str(d.sentAt)), acked = l.filter((d) => str(o(d.ack).at)), written = l.filter((d) => !WRITING.includes(str(d.status)));
    const got = (d: Obj) => { const own = objs(d.lines).filter(mine), w = (x: Obj) => Math.max(Number(x.total) || 0, 0.01), all = own.reduce((s, x) => s + w(x), 0); return all ? (own.reduce((s, x) => s + w(x) * Math.min(1, (Number(x.quantity) || 0) > 0 ? ((Number(x.receivedQty) || 0) + 0.0005) / Number(x.quantity) : 0), 0) / all) * 100 : 0; };
    const best = [...(good.length ? good : l)].sort((a, b) => got(b) - got(a))[0] ?? {}, drops = objs(best.deliveries).filter((x) => str(x.status) !== 'reversed'), came = drops.length ? got(best) : 0, at = str(best.deliveredAt) || last(drops.map((x) => x.at)), waits = drops.some((x) => str(o(x.inspection).status) === 'waiting');
    const base = Number(best.baseTotal) || 0, value = (b: Doc) => Number(b.data.amountBase) || 0, okay = bills.filter((b) => !['pending_approval', 'on_hold'].includes(str(b.data.status))), settled = (b: Doc) => (str(b.data.postedAt) && (Number(b.data.amount) || 0) > 0 ? value(b) * Math.max(0, 1 - (Number(b.data.outstanding) || 0) / Number(b.data.amount)) : 0), pct = (n: number) => (base > 0 ? Math.min(99, (n / base) * 100) : 0), sum = (x: Doc[], f: (b: Doc) => number) => x.reduce((s, b) => s + f(b), 0);
    const billed = came >= 99.999 && bills.length > 0 && drops.every((x) => str(x.invoiceId) || str(x.kind) === 'service'), passed = billed && okay.length === bills.length, paid = passed && bills.every((b) => str(b.data.postedAt) && (Number(b.data.outstanding) || 0) <= 0.005), units = objs(best.lines).filter((x) => mine(x) && str(x.type) === 'asset').reduce((s, x) => s + (Number(x.quantity) || 0), 0), start = first(l.map((d) => d.createdAt));
    return { spec: yes(start), need: yes(start), need_ok: yes(start), rfp: yes(start), offers: yes(start), award: yes(start), po: written.length ? yes(first(written.map((d) => d.submittedAt || d.approvedAt || d.createdAt))) : { pct: 50, at: '' }, po_ok: good.length ? yes(first(good.map((d) => d.approvedAt || d.updatedAt))) : no, sent: sent.length ? yes(first(sent.map((d) => d.sentAt))) : no, accepted: acked.length ? yes(first(acked.map((d) => o(d.ack).at))) : came > 0 ? yes(first(drops.map((x) => x.at))) : no,
        delivered: part(came, at), inspected: part(waits ? Math.min(99, came) : came, last([at, ...drops.map((x) => o(x.inspection).at)])), assets: units ? part((registered / units) * 100, at) : no, capital: units ? part((posted / units) * 100, at) : no, invoiced: billed ? yes(last(bills.map((b) => b.data.createdAt))) : part(pct(sum(bills, value)), ''), invoice_ok: passed ? yes(last(bills.map((b) => b.data.postedAt || b.data.updatedAt))) : part(pct(sum(okay, value)), ''), paid: paid ? yes(last(bills.map((b) => b.data.updatedAt))) : part(pct(sum(okay, settled)), '') };
}

interface Found extends Purchase { adapter: string; doc: Doc | null; fallback: string }

/** Requirements of projects with everything that followed them. `keep` limits it to projects the reader may see. */
export async function purchases(orgId: string, currency: string, keep: (project: string) => boolean, tests = false): Promise<Found[]> {
    const root = `organizations/${orgId}`, [reqs, cases, pos, invoices, packs, regs] = await Promise.all([listDocs(requirementsPath(orgId)), listDocs(`${root}/procurement_quotations`), listDocs(ordersPath(orgId)), listDocs(`${root}/ap_invoices`), listDocs(`${root}/prj_packages`), listDocs(`${root}/asset_receipts`)]), out: Found[] = [];
    const caseOf = new Map<string, Doc>(); for (const c of cases) if (str(c.data.status) !== 'cancelled') { const k = str(c.data.requirementId), was = caseOf.get(k); if (!was || str(c.data.createdAt) > str(was.data.createdAt)) caseOf.set(k, c); }
    const newest = new Map<string, Doc>(); for (const p of pos) if (!DEAD.includes(str(p.data.status))) { const b = baseOf(p.id), was = newest.get(b); if (!was || p.id.localeCompare(was.id, undefined, { numeric: true }) > 0) newest.set(b, p); }
    const versions = new Map<string, Doc[]>(); for (const p of pos) if (!DEAD.includes(str(p.data.status))) versions.set(baseOf(p.id), [...(versions.get(baseOf(p.id)) ?? []), p]);
    const orderOf = new Map<string, Doc[]>(); for (const p of newest.values()) for (const id of new Set(objs(p.data.lines).map((l) => str(l.requirementId)).filter(Boolean))) orderOf.set(id, [...(orderOf.get(id) ?? []), p]);
    const invoiceOf = new Map<string, Doc[]>(); for (const i of invoices) if (!DEAD.includes(str(i.data.status)) && str(i.data.status) !== 'reversed') { const b = baseOf(str(i.data.poBase) || str(i.data.poId)); invoiceOf.set(b, [...(invoiceOf.get(b) ?? []), i]); }
    /** Units with an asset record, and those whose cost Finance posted to the asset. */
    const registered = (p: Doc, mine: Obj[]): [number, number] => { const l = regs.filter((g) => baseOf(str(g.data.poId)) === baseOf(p.id) && mine.some((x) => Number(x.no) === Number(g.data.lineNo))), n = (x: Doc[]) => x.reduce((s, g) => s + objs(g.data.tags).length, 0); return [n(l), n(l.filter((g) => str(o(g.data.capital).status) === 'posted'))]; };
    for (const r of reqs) {
        const d = r.data, inv = o(d.investment), project = str(inv.id); if (str(inv.kind) !== 'project' || !project || !keep(project) || DEAD.includes(str(d.status)) || (isTest(d) && !tests)) continue;
        const lines = objs(d.lines), budget = r2(lines.reduce((s, l) => s + (Number(l.budget) || 0), 0)), base = { project, phase: str(inv.phase), milestone: str(inv.wbs), requirementId: r.id, test: isTest(d), next: '', who: '', mine: false, kind: str(lines[0]?.type), items: Array.from(new Set(lines.map((l) => str(l.planItem)).filter(Boolean))), split: splitOf(lines, (l) => Number(l.budget) || 0) }, title = str(d.title) || str(inv.name) || r.id, need = needFacts(d), coverOf = (l: Obj[], qty = (x: Obj) => Number(x.quantity) || 0): Cover[] => l.flatMap((x) => (str(x.planItem) ? [{ item: str(x.planItem), line: str(x.planLine), kind: str(x.type), qty: qty(x) }] : []));
        const add = (step: BuyStep | '', x: Partial<Found>) => out.push({ ...base, id: `${r.id}${x.orderId ? `__${x.orderId}` : ''}`, title, step, reached: step ? STEP_KEYS.indexOf(step) : STEP_KEYS.length, amount: budget, currency, supplier: '', since: str(d.updatedAt), ref: r.id, link: `purchase_requirements/${r.id}`, orderId: '', adapter: '', doc: null, fallback: '', cover: coverOf(lines), facts: need, state: str(d.status), ...x });
        const orders = orderOf.get(r.id) ?? [], quote = caseOf.get(r.id), s = str(d.status);
        // Items not ordered yet still hold their budget while the other items of the same request have orders.
        const ordered = new Set(orders.flatMap((p) => objs(p.data.lines).filter((l) => str(l.requirementId) === r.id).map((l) => Number(l.requirementLineNo ?? l.no)))), rest = orders.length ? lines.filter((l) => !ordered.has(Number(l.no))) : [];
        if (rest.length && inv.package) add('po', { id: `${r.id}__rest`, amount: r2(rest.reduce((a, l) => a + (Number(l.budget) || 0), 0)), split: splitOf(rest, (l) => Number(l.budget) || 0), cover: coverOf(rest), fallback: 'Buyer' });
        if (orders.length) for (const p of orders) {
            const all = objs(p.data.lines), mine = all.filter((l) => str(l.requirementId) === r.id), goods = all.reduce((a, l) => a + (Number(l.total) || 0), 0) || 1, part = mine.reduce((a, l) => a + (Number(l.total) || 0), 0) / goods, st = str(p.data.status), bills = invoiceOf.get(baseOf(p.id)) ?? [], more = { orderId: p.id, split: splitOf(mine, (l) => Number(l.total) || 0), amount: r2((Number(p.data.baseTotal) || 0) * part) || budget, supplier: str(p.data.vendorName), since: str(p.data.updatedAt) || str(p.data.createdAt), ref: str(p.data.number) || p.id, link: `procurement_orders/${p.id}`, adapter: 'procurement_orders', doc: p, state: st, cover: coverOf(mine.flatMap((l) => { const from = lines.find((y) => Number(y.no) === Number(l.requirementLineNo ?? l.no)); return from ? [{ ...from, quantity: l.quantity }] : [l]; })), facts: orderFacts(versions.get(baseOf(p.id)) ?? [p], bills, ...registered(p, mine), (l) => str(l.requirementId) === r.id) };
            const buyer = str(p.data.ownerName) || str(p.data.createdByName) || 'Buyer', full = mine.length > 0 && mine.every((l) => (Number(l.receivedQty) || 0) >= (Number(l.quantity) || 0) - 0.0005), some = mine.some((l) => (Number(l.receivedQty) || 0) > 0);
            const wait = bills.find((b) => str(b.data.status) === 'pending_approval'), held = bills.find((b) => str(b.data.status) === 'on_hold'), open = bills.find((b) => ['posted', 'approved'].includes(str(b.data.status)) && (Number(b.data.outstanding) || 0) > 0.005), paid = bills.length > 0 && !wait && !held && !open;
            if (['draft', 'validated', 'returned'].includes(st)) add('po', { ...more, fallback: buyer });
            else if (st === 'pending_approval') add('po_ok', { ...more, fallback: 'Approver' });
            else if (st === 'open' && !str(p.data.sentAt)) add('sent', { ...more, fallback: buyer });
            else if (!some && !str(o(p.data.ack).at) && !bills.length) add('accepted', { ...more, fallback: more.supplier || 'Supplier' });
            else if (wait) add('invoice_ok', { ...more, adapter: 'ap_invoices', doc: wait, ref: wait.id, link: 'fin_ap', fallback: 'Finance' });
            else if (held) add('invoice_ok', { ...more, ref: held.id, link: 'fin_ap', adapter: '', doc: null, next: 'Clear the invoice on hold', fallback: 'Accounts payable' });
            else if (!full) add('delivered', { ...more, fallback: more.supplier || 'Supplier' });
            else if (open) add('paid', { ...more, adapter: '', doc: null, ref: open.id, link: 'fin_ap', fallback: 'Accounts payable' });
            else if (paid) add('', more);
            else add('invoiced', { ...more, fallback: more.supplier || 'Supplier' });
        } else if (quote) {
            const q = quote.data, st = str(q.status), more = { adapter: 'procurement_quotations', doc: quote, facts: { ...need, ...quoteFacts(q) }, state: st, ref: str(q.number) || quote.id, link: `procurement_quotations/${quote.id}`, since: str(q.updatedAt) || str(q.createdAt), supplier: str(o(q.recommendation).vendorName), fallback: str(q.createdByName) || 'Buyer' }, w = str(o(o(q.recommendation).waiver).status);
            add(st === 'recommended' ? (w === 'pending' ? 'award' : 'po') : st === 'sourcing' && objs(q.invites).length ? 'offers' : 'rfp', more);
        } else add(['draft', 'returned_user', 'unverified'].includes(s) ? 'need' : s === 'pending_approval' ? 'need_ok' : 'rfp', { adapter: 'procurement_requirements', doc: r, fallback: s === 'draft' || s === 'returned_user' ? str(d.requesterName) : 'Procurement' });
    }
    // Shown against the milestone and phase that pay the largest part of it.
    for (const x of out) { const main = [...(x.split ?? [])].sort((a, b) => b.part - a.part)[0]; if (main) { x.milestone = main.milestone; x.phase = main.phase; } }
    // Items that the project still prepares, before a requirement exists.
    for (const k of packs) { const project = str(k.data.projectId); if (!keep(project) || (isTest(k.data) && !tests) || !['draft', 'technical_review', 'sponsor_review', 'releasing'].includes(str(k.data.status))) continue; for (const l of objs(k.data.lots)) if (!str(l.requirementId)) out.push({ id: `${k.id}#${Number(l.no)}`, project, phase: str(l.phase), milestone: str(l.wbs), title: str(l.name) || str(k.data.title), step: 'need', reached: 0, amount: r2(objs(l.lines).reduce((s, x) => s + (Number(x.budget) || 0), 0)), currency, supplier: '', next: '', who: '', mine: false, since: str(k.data.updatedAt), ref: `${k.id.replace('__', ' ')} item ${Number(l.no)}`, link: `prj_projects/${project}`, test: isTest(k.data), requirementId: '', orderId: '', kind: str(objs(l.lines)[0]?.type), items: objs(l.lines).map((x) => str(x.planItem)).filter(Boolean), cover: objs(l.lines).flatMap((x) => (str(x.planItem) ? [{ item: str(x.planItem), line: str(x.planLine), kind: str(x.type), qty: Number(x.quantity) || 0 }] : [])), facts: { spec: { pct: str(k.data.status) === 'draft' ? 25 : str(k.data.status) === 'technical_review' ? 50 : 90, at: '' } }, state: str(k.data.status), adapter: 'prj_packages', doc: k, fallback: str(k.data.status) === 'draft' ? str(k.data.createdByName) || 'Project team' : 'Reviewer' }); }
    return out;
}
/** Names the person whose turn it is, from the same rule that decides it. */
export async function withTurns(ctx: OrgContext, list: Found[], ready?: Env): Promise<Purchase[]> {
    const env = ready ?? (await envFor(ctx.orgId, ctx.org, ctx)), { ADAPTERS } = await import('./workflowAdapters'), org = ctx.orgId, by = new Map<string, Adapter>(), memo = new Map<string, Promise<{ next: string; who: string; mine: boolean } | null>>();
    for (const a of ADAPTERS) { const c = a.collection(org).split('/').pop()!; if (!by.has(c)) by.set(c, a); }
    const ask = (coll: string, doc: Doc) => { const k = `${coll}/${doc.id}`; if (!memo.has(k)) memo.set(k, (async () => { const a = by.get(coll); if (!a || (a.statuses && !a.statuses.includes(str(doc.data.status)))) return null; try { const s = await a.stage(env, doc.id, doc.data); if (!s) return null; const l = await s.eligible(), people = l.filter((p) => !p.superAdmin || l.length === 1), names = (people.length ? people : l).map((p) => env.byUid.get(p.uid)?.name ?? '').filter(Boolean); return { next: s.label, who: names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', '), mine: l.some((p) => p.uid === ctx.uid && (!p.superAdmin || l.length === 1)) }; } catch (e) { console.error('Next step not read', k, e); return null; } })()); return memo.get(k)!; };
    const out: Purchase[] = [];
    for (let i = 0; i < list.length; i += 10) out.push(...(await Promise.all(list.slice(i, i + 10).map(async (x): Promise<Purchase> => { const { adapter, doc, fallback, ...rest } = x, t = adapter && doc ? await ask(adapter, doc) : null; return { ...rest, next: t?.next || rest.next || (rest.step ? BUY_STEPS[rest.step] : 'Finished'), who: t?.who || (rest.step ? fallback : ''), mine: t?.mine ?? false }; }))));
    return out;
}
/** Money already used by milestone and phase: orders at their price, requirements on their way at their budget. */
export function usedMoney(list: Purchase[], home: (milestone: string, phase: string) => string, except: { requirement?: string; order?: string } = {}): Record<string, number> {
    const out: Record<string, number> = {};
    for (const x of list) { if ((except.requirement && x.requirementId === except.requirement) || (except.order && x.orderId && baseOf(x.orderId) === baseOf(except.order)) || (!x.requirementId && x.step === 'need')) continue; for (const q of x.split?.length ? x.split : [{ milestone: x.milestone, phase: x.phase, part: 1 }]) { const k = home(q.milestone, q.phase); out[k] = r2((out[k] ?? 0) + x.amount * q.part); } }
    return out;
}
