import { isTest, testMark } from './testRecords';
import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, runAs, type OrgContext } from './guards';
import { record } from './org';
import { allowedAt } from './scopeGuard';
import { bypass } from './testModeCore';
import { nextOrgCounter } from './positions';
import { can, requireProcurement, requirementsPath } from './procurementSetup';
import { getAuthority } from './procurementPolicy';
import { approvalRoute, holdsStep, ordersPath, type Step } from './purchaseOrders';
import { orgUsers } from './org';
import { requirementReserve } from './purchaseBudget';
import { commit, entityOf, financeState, fxRate, leOf, mappingOf, post, roleAccount, unitsOf, type Write } from './finCore';

// ---------------------------------------------------------------------------
// An approved investment buys by itself, and what it buys comes back to the asset register.
//
//   approved acquisition or project package  ->  purchase requirement (approved, budget reserved, source recorded)
//   order fully approved                     ->  commitment of the investment, and the contract of a project
//   goods receipt of an asset                ->  waits in "Assets received" until every unit has an asset record
//   approved asset records                   ->  capitalization: prepared by one person, approved along the chart of
//                                                authority by others, posted Dr fixed assets / Cr assets received
//
//   organizations/{org}/asset_receipts/{order__receipt__line}   the units registered, and the capitalization
//
// Costs are read from the orders, receipts and invoices themselves, so nobody types a purchase order number as proof.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const r2 = (n: number) => Math.round(n * 100) / 100;
const baseOf = (id: string) => id.replace(/-V\d+$/, '');
const day = () => nowIso().slice(0, 10);
const nameOf = (ctx: OrgContext) => [str(ctx.me.data.firstName), str(ctx.me.data.lastName)].filter(Boolean).join(' ') || str(ctx.me.data.email);
const PLACED = ['open', 'sent', 'partial', 'full', 'completed', 'closed'];
const DEAD = ['draft', 'cancelled', 'rejected', 'discarded'];
export interface Investment { kind: 'asset' | 'project' | 'study'; id: string; package?: string; lot?: number; turnkey?: boolean; name: string; wbs?: string; wbsName?: string; form?: string; method?: string; completion?: string; /** Paid when the milestones of the project scope are accepted. */ pay?: 'milestone' }

/** Checks the lines a person plans to buy for an investment, exactly like a purchase requirement. */
export async function planLines(ctx: OrgContext, raw: unknown, nodeId: string, limit: number, kinds: string[], /** The attributes the approved scope asks for; every mandatory one otherwise. */ relevantOf?: (l: Obj) => string[] | undefined): Promise<Obj[]> {
    const [{ missingOf, prepareItem }, { settleLines }] = await Promise.all([import('./purchaseRequirements'), import('./materialMatch')]), list = objs(raw);
    if (!list.length || list.length > 40) throw new HttpError(400, 'Add 1 to 40 items to buy.');
    const out: Obj[] = [];
    for (let i = 0; i < list.length; i++) {
        const l = list[i], no = (i + 1) * 10;
        if (!kinds.includes(str(l.type))) throw new HttpError(400, `Item ${no}: choose ${kinds.join(', ')}.`);
        const [made] = await settleLines(ctx.orgId, [await prepareItem(ctx, { ...l, costCenterId: str(l.costCenterId) || nodeId }, no)]), chosen = relevantOf?.(l), item: Obj = chosen ? { ...made, relevant: chosen, requiredAttrs: objs(made.requiredAttrs).filter((a) => chosen.includes(str(a.code))) } : made, gaps = missingOf(item);
        if (gaps.length) throw new HttpError(400, `Item ${no}: complete ${gaps.join(', ')}.`);
        if (!(Number(item.budget) > 0)) throw new HttpError(400, `Item ${no}: enter its budget.`);
        out.push({ ...item, critical: l.critical === true });
    }
    const total = r2(out.reduce((s, l) => s + Number(l.budget), 0));
    if (total > limit + 0.005) throw new HttpError(409, `The items add up to ${total.toLocaleString('en-US')}, over the ${limit.toLocaleString('en-US')} available. A higher budget must be approved first.`);
    return out;
}

/** Raises the requirement of an approved investment. It needs no second approval, because its budget was approved. */
export async function raiseForInvestment(ctx: OrgContext, inv: Investment, lines: Obj[], requester: Doc, approvedBy: { uid: string; name: string }, more: { parent?: Obj; rfp?: Obj; files?: Array<{ name: string; type: string; data: string }>; packageLot?: string } = {}): Promise<string> {
    requireProcurement(ctx);
    const at = nowIso(), id = `REQ${String(await nextOrgCounter(ctx.orgId, 'requirementSeq')).padStart(9, '0')}`, by = [str(requester.data.firstName), str(requester.data.lastName)].filter(Boolean).join(' ') || str(requester.data.email);
    const data: Obj = {
        number: id, title: inv.name.slice(0, 120), status: 'approved', approvalMode: 'investment', source: inv.kind === 'study' ? 'project' : inv.kind, ...(more.rfp ? { rfpDraft: more.rfp } : {}), ...(more.packageLot ? { packageLot: more.packageLot } : {}), investment: inv, requesterUid: requester.id, requesterName: by, requesterEmail: str(requester.data.email),
        lines: lines.map(({ assetTags, investment: own, ...l }) => ({ ...l, investment: Array.isArray(assetTags) && assetTags.length ? { ...(own ?? inv) as Obj, assets: assetTags } : own ?? inv, dateRequired: str(l.dateRequired) < day() ? day() : str(l.dateRequired) })), attachments: (more.files ?? []).map((f, i) => ({ id: `${id}_${i + 1}`, name: f.name, type: f.type, lineNo: null, size: Math.round((f.data.length * 3) / 4), uploadedAt: at, uploadedBy: by })), attachmentSeq: more.files?.length ?? 0, approvedBy: approvedBy.uid, approvedAt: at, submittedAt: at, createdAt: at, updatedAt: at, version: 1,
        history: [{ at, by: 'mems', byName: 'MEMS', action: 'raised from an approved investment', note: `${inv.id}, approved by ${approvedBy.name}`, from: '', to: 'approved' }],
    };
    Object.assign(data, more.parent ? testMark(ctx, false, more.parent) : testMark(ctx, true));
    const r = isTest(data) ? { writes: [], note: {} as Record<string, never> } : await requirementReserve(ctx.orgId, id, data, str(ctx.org.data.currencyCode));
    data.budgetReserve = r.note[id] ?? null;
    for (const [i, f] of (more.files ?? []).entries()) await writeDoc(`${requirementsPath(ctx.orgId)}/${id}/attachments/${id}_${i + 1}`, { name: f.name, type: f.type, data: f.data, lineNo: null, uploadedBy: requester.id, uploadedAt: at }, { exists: false });
    await commit([...r.writes, { path: `${requirementsPath(ctx.orgId)}/${id}`, fields: data as Write['fields'], exists: false }]);
    await record(ctx, 'org.procurement.req.investment.raise', id, `${inv.kind === 'project' ? 'Project' : inv.kind === 'study' ? 'Study for' : 'Acquisition'} ${inv.id}, ${lines.length} item(s)`);
    return id;
}

// ----- What an investment has bought so far -----

export interface Bought {
    requirements: Array<{ id: string; title: string; status: string; wbs: string; budget: number; ordered: boolean; package: string }>; quotations: Array<{ id: string; status: string; suppliers: number; offers: number; recommended: string }>;
    orders: Array<{ id: string; status: string; vendorId: string; vendorName: string; committed: number; received: number; invoiced: number; paid: boolean }>; committed: number; received: number; invoiced: number; planned: number; receipts: number; registered: number;
}
export async function boughtFor(orgId: string, kind: string, id: string): Promise<Bought> {
    const [reqs, cases, pos, regs, payments] = await Promise.all([listDocs(requirementsPath(orgId)), listDocs(`organizations/${orgId}/procurement_quotations`), listDocs(ordersPath(orgId)), listDocs(`organizations/${orgId}/asset_receipts`), listDocs(`organizations/${orgId}/ap_payments`)]);
    // A test purchase costs an investment nothing and counts as nothing bought.
    const mine = reqs.filter((r) => !isTest(r.data) && str(o(r.data.investment).kind) === kind && str(o(r.data.investment).id) === id && !DEAD.includes(str(r.data.status))), ids = new Set(mine.map((r) => r.id));
    const newest = new Map<string, Doc>();
    for (const p of pos) if (PLACED.includes(str(p.data.status)) && objs(p.data.lines).some((l) => ids.has(str(l.requirementId)))) { const b = baseOf(p.id), was = newest.get(b); if (!was || p.id > was.id) newest.set(b, p); }
    const orders = Array.from(newest.values()).map((p) => {
        const all = objs(p.data.lines), own = all.filter((l) => ids.has(str(l.requirementId))), goods = all.reduce((s, l) => s + (Number(l.total) || 0), 0) || 1, rate = (Number(p.data.baseTotal) || 0) / goods, sum = (q: string) => r2(own.reduce((s, l) => s + (Number(l.total) || 0) * Math.min(1, (Number(l[q]) || 0) / (Number(l.quantity) || 1)), 0) * rate);
        return { id: p.id, status: str(p.data.status), vendorId: str(p.data.vendorId), vendorName: str(p.data.vendorName), committed: r2(own.reduce((s, l) => s + (Number(l.total) || 0), 0) * rate), received: sum('receivedQty'), invoiced: sum('invoicedQty'), paid: payments.some((x) => str(x.data.status) === 'posted' && JSON.stringify(x.data).includes(baseOf(p.id))) };
    });
    const got = receiptsOf(orders.map((x) => newest.get(baseOf(x.id))!)).filter((x) => ids.has(x.requirementId)), reg = new Map(regs.map((x) => [x.id, x.data]));
    return {
        requirements: mine.map((r) => ({ id: r.id, title: str(r.data.title), status: str(r.data.status), wbs: str(o(r.data.investment).wbs), package: str(o(r.data.investment).package), budget: r2(objs(r.data.lines).reduce((s, l) => s + (Number(l.budget) || 0), 0)), ordered: Array.from(newest.values()).some((p) => objs(p.data.lines).some((l) => str(l.requirementId) === r.id)) })),
        quotations: cases.filter((c) => ids.has(str(c.data.requirementId)) && str(c.data.status) !== 'cancelled').map((c) => ({ id: c.id, status: str(c.data.status), suppliers: objs(c.data.invites).length, offers: objs(c.data.quotes).length, recommended: str(o(c.data.recommendation).vendorName) })),
        orders, committed: r2(orders.reduce((s, x) => s + x.committed, 0)), received: r2(orders.reduce((s, x) => s + x.received, 0)), invoiced: r2(orders.reduce((s, x) => s + x.invoiced, 0)), planned: r2(mine.reduce((s, r) => s + objs(r.data.lines).reduce((t, l) => t + (Number(l.budget) || 0), 0), 0)),
        receipts: got.reduce((s, x) => s + x.units, 0), registered: got.reduce((s, x) => s + objs(reg.get(x.id)?.tags).length, 0),
    };
}

/** For every project at once: received and invoiced on its orders, and requirements on their way to an order. */
export async function orderSums(orgId: string): Promise<Record<string, { received: number; invoiced: number; waiting: number }>> {
    const [reqs, pos] = await Promise.all([listDocs(requirementsPath(orgId)), listDocs(ordersPath(orgId))]), out: Record<string, { received: number; invoiced: number; waiting: number }> = {}, of = (id: string) => (out[id] ??= { received: 0, invoiced: 0, waiting: 0 }), newest = new Map<string, Doc>(), owner = new Map<string, string>(), ordered = new Set<string>();
    for (const r of reqs) if (str(o(r.data.investment).kind) === 'project' && !DEAD.includes(str(r.data.status))) owner.set(r.id, str(o(r.data.investment).id));
    for (const p of pos) if (PLACED.includes(str(p.data.status))) { const b = baseOf(p.id), was = newest.get(b); if (!was || p.id > was.id) newest.set(b, p); }
    for (const p of newest.values()) { const all = objs(p.data.lines), rate = (Number(p.data.baseTotal) || 0) / (all.reduce((s, l) => s + (Number(l.total) || 0), 0) || 1); for (const l of all) { const id = owner.get(str(l.requirementId)); if (!id) continue; ordered.add(str(l.requirementId)); const part = (q: string) => (Number(l.total) || 0) * Math.min(1, (Number(l[q]) || 0) / (Number(l.quantity) || 1)) * rate, s = of(id); s.received = r2(s.received + part('receivedQty')); s.invoiced = r2(s.invoiced + part('invoicedQty')); } }
    for (const r of reqs) { const id = owner.get(r.id); if (id && !ordered.has(r.id)) of(id).waiting = r2(of(id).waiting + objs(r.data.lines).reduce((s, l) => s + (Number(l.budget) || 0), 0)); }
    return out;
}

// ----- Assets received -----

interface Got { id: string; poId: string; recNo: string; lineNo: number; date: string; item: string; itemCode: string; categoryCode: string; quantity: number; units: number; unit: string; costCenterId: string; costCenterName: string; vendorName: string; currency: string; value: number; baseValue: number; ledgerValue: number; requirementId: string; investment: Obj; test: boolean }
/** Every posted receipt line of an asset, less what went back. A quantity below one, or not whole, is one asset. */
function receiptsOf(orders: Doc[]): Got[] {
    const out: Got[] = [];
    for (const p of orders) for (const x of objs(p.data.deliveries)) {
        // Goods still in quarantine belong to nobody's asset register yet.
        if (str(x.status) === 'reversed' || (str(o(x.inspection).id) && str(o(x.inspection).status) !== 'done')) continue;
        for (const dl of objs(x.lines)) {
            const l = objs(p.data.lines).find((y) => Number(y.no) === Number(dl.no));
            if (!l || str(l.type) !== 'asset') continue;
            const qty = (Number(dl.qty ?? dl.quantity) || 0) - (Number(dl.returnedQty) || 0);
            if (!(qty > 0)) continue;
            const value = r2(qty * (Number(l.netUnitPrice) || 0)), rate = (Number(p.data.baseTotal) || 0) / (Number(p.data.grandTotal) || Number(p.data.total) || 1);
            // What the receipt posted, landed cost included, is what leaves the clearing account later.
            const px = objs(x.posted).find((y) => Number(y.no) === Number(l.no)), part = Number(px?.qty) > 0 ? Math.min(1, qty / Number(px!.qty)) : 0, ledger = r2((Number(px?.value) || 0) * part), fx = Number(o(x.rates)[str(px?.leId)]) || 0;
            out.push({ id: `${baseOf(p.id)}__${str(x.recNo) || str(x.id)}__${Number(l.no)}`, poId: p.id, recNo: str(x.recNo) || str(x.id), lineNo: Number(l.no), date: str(x.date) || str(x.at).slice(0, 10), item: str(l.itemName) || str(l.requirement), itemCode: str(l.itemCode), categoryCode: str(l.categoryCode), quantity: qty, units: Number.isInteger(qty) ? qty : 1, unit: str(l.unit),
                costCenterId: str(dl.costCenterId) || str(l.costCenterId), costCenterName: str(l.costCenterName), vendorName: str(p.data.vendorName), currency: str(p.data.currency), value, ledgerValue: ledger, baseValue: ledger && fx ? r2((ledger / fx) * rate) : r2(value * rate), requirementId: str(l.requirementId), investment: o(l.investment), test: isTest(p.data) });
        }
    }
    return out;
}
async function newestOrders(orgId: string): Promise<Doc[]> {
    const m = new Map<string, Doc>();
    for (const p of await listDocs(ordersPath(orgId))) { if (!PLACED.includes(str(p.data.status)) || !objs(p.data.lines).some((l) => str(l.type) === 'asset')) continue; const was = m.get(baseOf(p.id)); if (!was || p.id > was.id) m.set(baseOf(p.id), p); }
    return Array.from(m.values());
}
const regPath = (orgId: string, id: string) => `organizations/${orgId}/asset_receipts/${id}`;
const RID = /^PO\d{8,9}__[A-Za-z0-9_-]{1,60}__\d{1,5}$/;
async function find(ctx: OrgContext, id: string): Promise<{ got: Got; doc: Doc | null }> {
    const got = RID.test(id) ? receiptsOf(await newestOrders(ctx.orgId)).find((x) => x.id === id) : undefined;
    if (!got) throw new HttpError(404, 'This receipt was not found, or it was reversed.');
    return { got, doc: await getDoc(regPath(ctx.orgId, id)) };
}
const needRealReceipt = (got: Got) => { if (got.test) throw new HttpError(409, 'This came from a test purchase, so it stays out of the asset register and fixed assets.'); };
const needAst = (ctx: OrgContext) => { if (o(ctx.org.data.modules).AST !== true) throw new HttpError(403, 'Asset Management is not enabled for your organization.'); };

/** Who may decide the capitalization now, from the same rule the decision enforces. */
export function capitalTurn(ctx: OrgContext, cap: Obj): { ok: boolean; why: string; step: Step | null } {
    if (str(cap.status) !== 'pending_approval') return { ok: false, why: '', step: null };
    if (!can(ctx, 'AST.value.approve')) return { ok: false, why: 'Approving needs the asset value approval right.', step: null };
    if (str(cap.preparedBy) === ctx.uid && ctx.testMode !== true) return { ok: false, why: 'You prepared this, so someone else must approve it.', step: null };
    const steps = objs(cap.steps) as unknown as Step[], step = steps.find((s) => s.status === 'pending') ?? null;
    if (step && steps.some((s) => s.status === 'approved' && s.by === ctx.uid) && ctx.testMode !== true) return { ok: false, why: 'You approved an earlier level, so a different person must approve this one.', step };
    if (step && !holdsStep(ctx, step, Number(cap.amount) || 0) && ctx.testMode !== true) return { ok: false, why: `Level ${step.level} is approved by ${step.positionTitle}.`, step };
    return { ok: true, why: '', step };
}

/** Units received on real orders, for the compliance page: how many have their record and their cost in fixed assets. */
export async function receiptFacts(orgId: string): Promise<{ units: number; registered: number; capitalized: number }> {
    const [orders, regs] = await Promise.all([newestOrders(orgId), listDocs(`organizations/${orgId}/asset_receipts`)]), by = new Map(regs.map((r) => [r.id, r.data])), out = { units: 0, registered: 0, capitalized: 0 };
    for (const g of receiptsOf(orders)) { if (g.test) continue; const d = by.get(g.id) ?? {}; out.units += g.units; out.registered += Math.min(g.units, objs(d.tags).length); if (str(o(d.capital).status) === 'posted') out.capitalized += g.units; }
    return out;
}

/** Received units that still have no asset record after the days allowed. */
export async function boughtUnitsWithoutRecord(orgId: string, days: number): Promise<{ checked: number; rows: Array<{ id: string; recNo: string; item: string; units: number; missing: number; date: string }> }> {
    const [orders, regs] = await Promise.all([newestOrders(orgId), listDocs(`organizations/${orgId}/asset_receipts`)]), by = new Map(regs.map((r) => [r.id, r.data])), got = receiptsOf(orders).filter((g) => !g.test);
    return { checked: got.length, rows: got.map((g) => ({ id: g.id, recNo: g.recNo, item: g.item, units: g.units, missing: Math.max(0, g.units - objs(by.get(g.id)?.tags).length), date: g.date })).filter((r) => r.missing > 0 && Date.now() - Date.parse(r.date) >= days * 86_400_000) };
}

export const investmentRoutes = {
    'POST /api/org/ast/received/list': [
        orgRoute('org.ast.received.list', 'AST.view', async (ctx) => {
            needAst(ctx);
            const [orders, regs, units] = await Promise.all([newestOrders(ctx.orgId), listDocs(`organizations/${ctx.orgId}/asset_receipts`), unitsOf(ctx.orgId)]), by = new Map(regs.map((r) => [r.id, r.data])), money = can(ctx, 'AST.value.view'), rows: Obj[] = [];
            for (const g of receiptsOf(orders)) {
                if (!(await allowedAt(ctx, ['AST.view'], g.costCenterId, 'read'))) continue;
                const d = by.get(g.id) ?? {}, tags = objs(d.tags), cap = o(d.capital), turn = capitalTurn(ctx, cap), u = units.get(g.costCenterId);
                rows.push({ ...g, costCenterName: u ? `${u.code} ${u.name}`.trim() : g.costCenterName, value: money ? g.value : null, baseValue: money ? g.baseValue : null, investment: str(g.investment.id), tags: tags.map((t) => ({ tag: str(t.tag), name: str(t.name) })), missing: Math.max(0, g.units - tags.length), planned: (Array.isArray(g.investment.assets) ? (g.investment.assets as unknown[]).map(str) : []).filter((t) => !tags.some((x) => str(x.tag) === t)),
                    capital: str(cap.status) ? { status: str(cap.status), amount: money ? Number(cap.amount) || 0 : null, waitingFor: turn.step ? `${turn.step.level} ${turn.step.positionTitle}` : '', journalId: str(cap.journalId), note: str(cap.note), returnReason: str(cap.returnReason), inService: str(cap.inService), life: Number(cap.life) || 0 } : null,
                    status: g.test ? 'Test purchase, no asset record' : str(cap.status) === 'posted' ? 'Capitalized' : str(cap.status) === 'pending_approval' ? 'Capitalization waits for approval' : tags.length >= g.units ? 'Registered, to capitalize' : tags.length ? 'Partly registered' : 'To register',
                    can: { register: !g.test && tags.length < g.units && can(ctx, 'AST.create'), capitalize: !g.test && tags.length >= g.units && can(ctx, 'AST.value.manage') && !['pending_approval', 'posted'].includes(str(cap.status)), decide: !g.test && turn.ok }, why: turn.why });
            }
            return { rows: rows.sort((a, b) => str(b.date).localeCompare(str(a.date))), currency: str(ctx.org.data.currencyCode) };
        }),
    ],
    'POST /api/org/ast/received/classes': [
        orgRoute('org.ast.received.classes', 'AST.create', async (ctx) => {
            needAst(ctx);
            const { got } = await find(ctx, str(ctx.body.id)), { activeDictionary } = await import('./assets'), dict = await activeDictionary();
            const all = Array.from(dict.classes.values()).map((c) => ({ code: str(c.code), name: str(c.name), cat: str(c.categoryCode) })).filter((c) => c.code), near = all.filter((c) => c.cat === got.categoryCode);
            return { classes: (near.length ? near : all).map(({ code, name }) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name)) };
        }),
    ],
    // One asset record for each unit received, made through the normal asset rules and approval.
    'POST /api/org/ast/received/register': [
        orgRoute('org.ast.received.register', 'AST.create', async (ctx) => {
            needAst(ctx);
            const { got, doc } = await find(ctx, str(ctx.body.id)); needRealReceipt(got);
            const tags = objs(doc?.data.tags), left = got.units - tags.length, count = Number(ctx.body.count);
            if (left <= 0) throw new HttpError(409, 'Every unit of this receipt already has an asset record.');
            if (!Number.isInteger(count) || count < 1 || count > Math.min(left, 20)) throw new HttpError(400, `Register 1 to ${Math.min(left, 20)} unit(s) at a time.`);
            const { assetRoutes } = await import('./assets'), made: Obj[] = [];
            // The place is taken before the records are made, so two people cannot register the same unit.
            const at = nowIso(), hold = tags.concat(Array.from({ length: count }, () => ({ tag: '', name: 'being registered', at, by: ctx.uid })));
            const write = async (list: Obj[], prior: Doc | null) => writeDoc(regPath(ctx.orgId, got.id), { ...(prior?.data ?? {}), poId: got.poId, recNo: got.recNo, lineNo: got.lineNo, item: got.item, costCenterId: got.costCenterId, investment: got.investment, units: got.units, tags: list, updatedAt: nowIso() } as Doc['data'], prior ? { updateTime: prior.updateTime } : { exists: false });
            if (!(await write(hold, doc))) throw new HttpError(409, 'Someone else is registering this receipt. Open it again.');
            let problem: unknown = null;
            try {
                // An asset planned for the project keeps its number and its specification.
                const planned = (Array.isArray(got.investment.assets) ? (got.investment.assets as unknown[]).map(str) : []).filter((t) => !tags.some((x) => str(x.tag) === t));
                if (planned.length) for (const t of await (await import('./prjPackages')).takePlanned(ctx.orgId, planned, count, { orderId: got.poId, receipt: got.recNo, line: got.lineNo, supplier: got.vendorName, receivedOn: got.date, investment: str(got.investment.id) }, { uid: ctx.uid, name: nameOf(ctx) })) made.push({ ...t, at: nowIso(), by: ctx.uid, byName: nameOf(ctx) });
                for (let i = made.length; i < count; i++) {
                    const name = `${str(ctx.body.name).trim() || got.item}${got.units > 1 ? ` ${tags.length + i + 1}` : ''}`.slice(0, 80);
                    const a = await runAs(ctx, assetRoutes['POST /api/org/assets/save'], { nodeId: str(ctx.body.nodeId) || got.costCenterId, classCode: str(ctx.body.classCode), name, description: `Received on ${got.recNo} from ${got.vendorName}, order ${got.poId}`.slice(0, 500), attributes: o(ctx.body.attributes) });
                    const path = `organizations/${ctx.orgId}/assets/${str(a.tag)}`, ad = await getDoc(path);
                    if (ad) await writeDoc(path, { ...ad.data, purchase: { orderId: got.poId, receipt: got.recNo, line: got.lineNo, supplier: got.vendorName, receivedOn: got.date, investment: str(got.investment.id) } }, { updateTime: ad.updateTime });
                    made.push({ tag: str(a.tag), name, at: nowIso(), by: ctx.uid, byName: nameOf(ctx) });
                }
            } catch (e) { problem = e; }
            const now = await getDoc(regPath(ctx.orgId, got.id));
            await write([...objs(now?.data.tags).filter((t) => !(str(t.tag) === '' && str(t.by) === ctx.uid && str(t.at) === at)), ...made], now);
            if (made.length) await record(ctx, 'org.ast.received.register', got.id, made.map((x) => str(x.tag)).join(', '));
            if (problem) throw problem;
            return { ok: true, tags: made.map((x) => str(x.tag)) };
        }),
    ],
    'POST /api/org/ast/received/capitalize': [
        orgRoute('org.ast.received.capitalize', 'AST.value.manage', async (ctx) => {
            needAst(ctx);
            const { got, doc } = await find(ctx, str(ctx.body.id)); needRealReceipt(got);
            const tags = objs(doc?.data.tags).filter((t) => str(t.tag)), b = ctx.body, inService = str(b.inService), life = Number(b.life), residual = Number(b.residualPct ?? 0), note = str(b.note).trim().slice(0, 500);
            if (!doc || tags.length < got.units) throw new HttpError(409, 'Register every unit received first.');
            if (['pending_approval', 'posted'].includes(str(o(doc.data.capital).status))) throw new HttpError(409, 'The capitalization of this receipt is already prepared.');
            const assets = await Promise.all(tags.map((t) => getDoc(`organizations/${ctx.orgId}/assets/${str(t.tag)}`)));
            if (assets.some((a) => !a || str(a.data.status) !== 'active')) throw new HttpError(409, 'Every asset record of this receipt must be approved and validated first.');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(inService) || inService < got.date || inService > day()) throw new HttpError(400, 'In service from: a date between the receipt and today.');
            if (!(life >= 0.5) || life > 100) throw new HttpError(400, 'Useful life: 0.5 to 100 years.');
            if (!(residual >= 0) || residual > 90) throw new HttpError(400, 'Residual value: 0 to 90%.');
            if (!['straight_line', 'reducing_balance'].includes(str(b.method))) throw new HttpError(400, 'Choose the depreciation method.');
            if (note.length < 20) throw new HttpError(400, 'Explain why this meets the test of an asset, in at least 20 characters.');
            const units = await unitsOf(ctx.orgId), le = leOf(units, got.costCenterId);
            if (!le) throw new HttpError(409, 'The cost center of this receipt belongs to no legal entity.');
            const amount = got.baseValue, me = (await orgUsers(ctx.orgId)).find((u) => u.id === ctx.uid) ?? null, route = await approvalRoute(ctx.orgId, me, amount, await getAuthority(ctx.orgId, le.id), ctx.testMode === true);
            if (route.problems.length && !bypass(ctx, 'ast.capital.authority_route')) throw new HttpError(409, route.problems.join(' '));
            const at = nowIso(), capital = { status: 'pending_approval', amount, ledgerValue: got.ledgerValue, value: got.value, currency: got.currency, inService, life, residualPct: residual, method: str(b.method), note, steps: route.steps, legalEntityId: le.id, preparedBy: ctx.uid, preparedByName: nameOf(ctx), preparedAt: at };
            if (!(await writeDoc(regPath(ctx.orgId, got.id), { ...doc.data, capital, history: [...objs(doc.data.history), { at, by: ctx.uid, byName: nameOf(ctx), action: 'capitalization prepared', note }], updatedAt: at } as unknown as Doc['data'], { updateTime: doc.updateTime }))) throw new HttpError(409, 'This receipt changed meanwhile. Open it again.');
            await record(ctx, 'org.ast.received.capitalize', got.id, `${amount} for ${tags.length} asset(s). ${note}`.slice(0, 400));
            return { ok: true };
        }),
    ],
    'POST /api/org/ast/received/decide': [
        orgRoute('org.ast.received.decide', 'AST.value.approve', async (ctx) => {
            needAst(ctx);
            const { got, doc } = await find(ctx, str(ctx.body.id));
            needRealReceipt(got); testMark(ctx, false, null);
            const cap = o(doc?.data.capital), turn = capitalTurn(ctx, cap), action = str(ctx.body.action), note = str(ctx.body.note).trim().slice(0, 400), at = nowIso();
            if (!doc || !turn.ok) throw new HttpError(403, turn.why || 'Nothing waits for your decision here.');
            if (str(cap.preparedBy) === ctx.uid || (turn.step && !holdsStep(ctx, turn.step, Number(cap.amount) || 0))) bypass(ctx, 'ast.capital.approver');
            const log = (a: string) => [...objs(doc.data.history), { at, by: ctx.uid, byName: nameOf(ctx), action: a, note }], path = regPath(ctx.orgId, got.id);
            const save = async (capital: Obj, a: string) => { if (!(await writeDoc(path, { ...doc.data, capital, history: log(a), updatedAt: at } as Doc['data'], { updateTime: doc.updateTime }))) throw new HttpError(409, 'This receipt changed meanwhile. Open it again.'); };
            if (action === 'return') {
                if (note.length < 10) throw new HttpError(400, 'Give the reason (at least 10 characters).');
                await save({ ...cap, status: 'returned', returnReason: note }, 'capitalization returned');
                await record(ctx, 'org.ast.received.return', got.id, note);
                return { ok: true, status: 'returned' };
            }
            if (action !== 'approve' || ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you checked the cost, the assets and the accounting treatment.');
            if (Math.abs(got.baseValue - (Number(cap.amount) || 0)) > 0.01) throw new HttpError(409, 'The value received changed since this was prepared. Return it so that it can be prepared again.');
            const steps = objs(cap.steps).map((s) => (turn.step && str(s.level) === turn.step.level ? { ...s, status: 'approved', by: ctx.uid, byName: nameOf(ctx), at, note } : s)), done = steps.every((s) => str(s.status) === 'approved');
            if (!done) { await save({ ...cap, steps }, `approved ${turn.step?.level ?? ''}`); await record(ctx, 'org.ast.received.approve', got.id, `Level ${turn.step?.level ?? ''}`); return { ok: true, status: 'pending_approval' }; }
            const leId = str(cap.legalEntityId), live = await financeState(ctx.orgId, leId), next: Obj = { ...cap, steps, status: 'posted', postedAt: at, approvedBy: ctx.uid, approvedByName: nameOf(ctx) }, amount = Number(cap.amount) || 0;
            const tags = objs(doc.data.tags).map((t) => str(t.tag)).filter(Boolean), share = Math.floor((amount / tags.length) * 100) / 100, year = Number(day().slice(0, 4)), writes: Write[] = [];
            for (let i = 0; i < tags.length; i++) {
                const cost = i === tags.length - 1 ? r2(amount - share * (tags.length - 1)) : share, code = `BVB_${year}_${String(await nextOrgCounter(ctx.orgId, `ast_BVB_${year}`)).padStart(6, '0')}`, node = str((await getDoc(`organizations/${ctx.orgId}/assets/${tags[i]}`))?.data.nodeId);
                writes.push({ path: `organizations/${ctx.orgId}/ast_records/${tags[i]}__${code}`, exists: false, fields: { assetTag: tags[i], nodeId: node, type: 'basis', code, status: 'approved', approval: null, createdBy: str(cap.preparedBy), createdByName: str(cap.preparedByName), createdAt: str(cap.preparedAt), updatedBy: ctx.uid, updatedByName: nameOf(ctx), updatedAt: at,
                    data: { cost, inService: str(cap.inService), life: Number(cap.life), residualPct: Number(cap.residualPct) || 0, method: str(cap.method), source: `Receipt ${got.recNo} on order ${got.poId} from ${got.vendorName}, capitalized through the chart of authority.` }, history: [{ at, by: ctx.uid, byName: nameOf(ctx), action: 'approved with the capitalization', note: got.id, status: 'approved', override: false }] } as Write['fields'] });
            }
            const final = (journalId: string): Write => ({ path, updateTime: doc.updateTime, fields: { ...doc.data, capital: { ...next, journalId }, history: log('capitalized'), updatedAt: at } as Write['fields'] });
            if (live === 'blocked') throw new HttpError(409, 'Finance is not open for this legal entity yet.');
            if (live === 'live') {
                const map = await mappingOf(ctx.orgId, leId), cur = (await entityOf(ctx.orgId, leId)).functionalCurrency || str(ctx.org.data.currencyCode), value = got.ledgerValue || r2(amount * (await fxRate(str(ctx.org.data.currencyCode), cur))), ctxOf = { event: 'AST_CAPITALIZE', categoryCode: got.categoryCode, costCenterId: got.costCenterId };
                const desc = `Capitalization of ${got.item}, ${got.recNo}`.slice(0, 200);
                await post(ctx, { leId, type: 'AST_CAPITALIZE', docCurrency: cur, fxRate: 1, narrative: `Capitalization of ${got.recNo} on ${got.poId}: ${tags.join(', ')}`.slice(0, 300), source: { kind: 'asset_receipt', id: got.id, ref: got.recNo, route: 'asset_received' }, sourceKey: `ast-cap|${got.id}`,
                    lines: [{ side: 'D', glCode: roleAccount(map, 'FIXED_ASSET', got.categoryCode, ctxOf), ccId: got.costCenterId, amount: value, docAmount: value, description: desc }, { side: 'C', glCode: roleAccount(map, 'ASSET_CLEARING', '', { event: 'GR_ASSET', costCenterId: got.costCenterId }), ccId: got.costCenterId, amount: value, docAmount: value, description: desc }],
                    extraForJournal: async (journalId) => [final(journalId), ...writes] });
            } else await commit([final(''), ...writes]);
            await record(ctx, 'org.ast.received.capitalized', got.id, `${amount}, ${tags.join(', ')}${live === 'live' ? '' : '. Finance is not live, so nothing was posted'}`.slice(0, 400));
            return { ok: true, status: 'posted', posted: live === 'live' };
        }),
    ],
};
