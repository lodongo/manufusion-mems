import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { can, requireProcurement } from './procurementSetup';
import { entityOf, leOf, mappingOf, ROLES, unitsOf } from './finCore';
import { financeAccount } from './accountAdvice';
import { ratesFrom } from './currencyView';
import { boughtUnitsWithoutRecord } from './investmentPurchases';
import { expectedDates } from './maintenanceExpectedDates';
import { checkTrail } from './auditSeal';
import { accessState } from './accessCoverage';
import { isTest } from './testRecords';
import { moveRules } from './stockMovement';

// ---------------------------------------------------------------------------
// Every place where one module hands a purchase to another, checked against the live records. A handover that lost its
// other end is shown with what is wrong and who puts it right, and becomes a to-do for them. Limits are set by the
// organization. Test purchases are left out.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const root = (orgId: string) => `organizations/${orgId}`;
const base = (id: string) => id.replace(/-V\d+$/, '');
const day = () => nowIso().slice(0, 10);
const age = (iso: string) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / 86_400_000) : 0);
const DEAD = ['cancelled', 'rejected', 'discarded'], PLACED = ['open', 'sent', 'partial', 'full'];

export interface Limits { releaseDays: number; invoiceDays: number; holdDays: number; registerDays: number; reviewDays: number }
export const DEFAULT_LIMITS: Limits = { releaseDays: 3, invoiceDays: 30, holdDays: 5, registerDays: 7, reviewDays: 180 };
export const LIMIT_LABEL: Record<keyof Limits, string> = { releaseDays: 'Days a requirement may wait for the stores', invoiceDays: 'Days between receipt and invoice', holdDays: 'Days an invoice may stay on hold', registerDays: 'Days to register a received asset', reviewDays: 'Days until a security role is confirmed again' };
const limitsPath = (orgId: string) => `${root(orgId)}/procurement_setup/connections`;
export async function limitsOf(orgId: string): Promise<Limits & { version: number }> {
    const d = (await getDoc(limitsPath(orgId)))?.data ?? {}, l = o(d.limits);
    return { ...(Object.fromEntries((Object.keys(DEFAULT_LIMITS) as Array<keyof Limits>).map((k) => [k, Number(l[k]) >= 1 ? Math.min(730, Math.round(Number(l[k]))) : DEFAULT_LIMITS[k]])) as unknown as Limits), version: Number(d.version) || 0 };
}

export interface Issue { ref: string; title: string; why: string; link: string }
export interface Check { id: string; from: string; to: string; name: string; who: string; perm: string; link: string; issues: Issue[]; checked: number }

export async function runChecks(orgId: string): Promise<Check[]> {
    const at = (c: string) => listDocs(`${root(orgId)}/${c}`), real = (d: Doc[]) => d.filter((x) => !isTest(x.data));
    const [limits, units, reqAll, orders, invoices, sets, wos, acq, contracts, rates, org] = await Promise.all([limitsOf(orgId), unitsOf(orgId), at('procurement_requirements'), at('procurement_orders'), at('ap_invoices'), at('pln_requirements'), at('work_orders'), at('ast_projects'), at('prj_entries'), getDoc('reference/currencies'), getDoc(root(orgId))]);
    const mods = o(org?.data.modules), reqs = real(reqAll), by = new Map(reqAll.map((r) => [r.id, r.data])), wo = new Map(wos.map((w) => [w.id, w.data])), set = new Map(sets.map((s) => [s.id, s.data])), out: Check[] = [];
    const open = reqs.filter((r) => ['unverified', 'pending_approval', 'approved', 'acknowledged', 'returned_user'].includes(str(r.data.status))), placed = real(orders).filter((p) => PLACED.includes(str(p.data.status)));
    const add = (c: Omit<Check, 'issues' | 'checked'>, checked: number, issues: Issue[]) => out.push({ ...c, checked, issues: issues.slice(0, 200) });
    const req = (r: { id: string; data: Obj }, why: string): Issue => ({ ref: r.id, title: str(r.data.title), why, link: `purchase_requirements/${r.id}` }), po = (p: Doc, why: string): Issue => ({ ref: p.id, title: str(p.data.vendorName), why, link: `procurement_orders/${p.id}` });

    // Maintenance
    const fromWo = open.filter((r) => str(o(r.data.maintenanceSource).woCode));
    add({ id: 'wo_closed', from: 'Maintenance', to: 'Procurement', name: 'Purchases for work orders that are still open', who: 'Buyers', perm: 'PRC.req.acknowledge', link: 'purchase_requirements' }, fromWo.length,
        fromWo.filter((r) => ['closed', 'cancelled'].includes(str(wo.get(str(o(r.data.maintenanceSource).woCode))?.status))).map((r) => req(r, `Work order ${str(o(r.data.maintenanceSource).woCode)} is ${str(wo.get(str(o(r.data.maintenanceSource).woCode))?.status)}, but its purchase goes on.`)));
    const forWo = placed.filter((p) => !str(p.data.deliveredAt)).map((p) => ({ p, w: Array.from(new Set(objs(p.data.lines).map((l) => str(o(by.get(str(l.requirementId))?.maintenanceSource).woCode)).filter(Boolean))) })).filter((x) => x.w.length);
    add({ id: 'wo_late', from: 'Procurement', to: 'Maintenance', name: 'Deliveries arrive before the work starts', who: 'Maintenance planners', perm: 'MNT.WO.plan', link: 'work_orders' }, forWo.length,
        forWo.flatMap(({ p, w }) => {
            const lead = Math.max(0, ...objs(p.data.lines).map((l) => Number(l.leadTimeDays) || 0)), from = str(p.data.sentAt) || str(p.data.approvedAt), due = from && lead ? new Date(Date.parse(from) + lead * 86_400_000).toISOString().slice(0, 10) : '', eta = due && due < day() ? day() : due;
            return w.flatMap((code) => { const start = expectedDates(wo.get(code) ?? {}).expectedStart; return eta && start && eta > start && !['closed', 'cancelled', 'completed'].includes(str(wo.get(code)?.status)) ? [{ ref: code, title: str(wo.get(code)?.title) || str(wo.get(code)?.description), why: `${p.id} is expected on ${eta}; the work starts on ${start}.`, link: `work_orders/${code}` }] : []; });
        }));
    // Production planning and MRP
    const pushed = sets.filter((s) => str(s.data.status) !== 'cancelled').flatMap((s) => objs(s.data.firmed).filter((f) => str(f.pushedTo) && str(f.pushedTo) !== 'PENDING').map((f) => ({ s, f })));
    add({ id: 'plan_stopped', from: 'Procurement', to: 'Production planning', name: 'Planned material is really being bought', who: 'Planners', perm: 'PLN.requirements.push', link: 'pln_planning' }, pushed.length,
        pushed.filter(({ f }) => { const r = by.get(str(f.pushedTo)); return !r || DEAD.includes(str(r.status)); }).map(({ s, f }) => ({ ref: s.id, title: `${str(f.number)} ${str(f.name)}`, why: `${str(f.pushedTo)} was ${str(by.get(str(f.pushedTo))?.status) || 'not found'}, so this line must be pushed again.`, link: 'pln_planning' })));
    const planned = open.filter((r) => str(o(r.data.planningSource).setId));
    add({ id: 'plan_cancelled', from: 'Production planning', to: 'Procurement', name: 'Purchases of plans that are still valid', who: 'Planners', perm: 'PLN.requirements.push', link: 'purchase_requirements' }, planned.length,
        planned.filter((r) => str(set.get(str(o(r.data.planningSource).setId))?.status) === 'cancelled').map((r) => req(r, `Plan ${str(o(r.data.planningSource).setId)} was cancelled, but its purchase goes on.`)));
    // Stores
    const waiting = open.filter((r) => ['approved'].includes(str(r.data.status)) && objs(r.data.lines).some((l) => str(l.materialId) && str(l.warehouseId)));
    add({ id: 'stores_release', from: 'Inventory', to: 'Procurement', name: 'Stock requirements are released in time', who: 'Stores', perm: 'INV.req.release', link: 'inventory_requirements' }, waiting.length,
        waiting.filter((r) => str(o(r.data.storesRelease).status) !== 'released' && age(str(r.data.approvedAt) || str(r.data.updatedAt)) >= limits.releaseDays).map((r) => ({ ...req(r, `Waits ${age(str(r.data.approvedAt) || str(r.data.updatedAt))} days for the stores.`), link: `inventory_requirements/${r.id}` })));
    // Finance
    const noGl = open.filter((r) => ['approved', 'acknowledged'].includes(str(r.data.status)));
    add({ id: 'no_account', from: 'Procurement', to: 'Finance', name: 'Every approved line has an account', who: 'Buyers', perm: 'PRC.req.acknowledge', link: 'purchase_requirements' }, noGl.length, noGl.filter((r) => objs(r.data.lines).some((l) => !str(l.glCode))).map((r) => req(r, 'A line has no GL account.')));
    const billed = new Set(invoices.filter((i) => !DEAD.includes(str(i.data.status))).flatMap((i) => (Array.isArray(i.data.deliveryIds) ? i.data.deliveryIds.map(str) : []).map((x) => `${base(str(i.data.poId))}|${x}`)));
    const drops = placed.flatMap((p) => objs(p.data.deliveries).filter((x) => str(x.status) !== 'reversed').map((x) => ({ p, x })));
    add({ id: 'not_invoiced', from: 'Receipts', to: 'Accounts payable', name: 'Receipts are invoiced in time', who: 'Accounts payable', perm: 'FIN.ap.capture', link: 'fin_ap' }, drops.length,
        drops.filter(({ p, x }) => !str(x.invoiceId) && !billed.has(`${base(p.id)}|${str(x.id)}`) && age(str(x.at) || str(x.date)) >= limits.invoiceDays).map(({ p, x }) => po(p, `${str(x.recNo) || str(x.id)} was received ${age(str(x.at) || str(x.date))} days ago and has no invoice.`)));
    const held = real(invoices).filter((i) => str(i.data.status) === 'on_hold');
    add({ id: 'on_hold', from: 'Accounts payable', to: 'Procurement', name: 'Invoices do not stay on hold', who: 'Accounts payable', perm: 'FIN.ap.capture', link: 'fin_ap/invoices' }, held.length, held.filter((i) => age(str(i.data.createdAt)) >= limits.holdDays).map((i) => ({ ref: i.id, title: str(i.data.vendorName), why: `On hold for ${age(str(i.data.createdAt))} days.`, link: `fin_ap/invoices/${i.id}` })));
    const entities = Array.from(units.values()).filter((u) => u.level === 'legal_entity' && u.status !== 'inactive'), roles = ['INVENTORY', 'GRIR', 'ASSET_CLEARING', 'FIXED_ASSET', 'SUPPLIER_PAYABLE', 'BANK', 'VAT_INPUT', 'PRICE_VARIANCE', 'WHT_PAYABLE', 'SUPPLIER_ADVANCE', 'FX_GAIN_LOSS', 'PETTY_CASH'], gaps: Issue[] = [], cats: Issue[] = [];
    const bought = new Map<string, { name: string; ccs: Set<string> }>();
    // Stock and assets use the stock and clearing accounts, which are checked above.
    const stores = new Set((await at('warehouses')).map((w) => w.id)), ownAccount = (l: Obj) => str(l.type) !== 'asset' && !(str(l.type) === 'material' && stores.has(str(l.costCenterId)));
    for (const l of [...placed, ...open].flatMap((x) => objs(x.data.lines))) if (str(l.categoryCode) && ownAccount(l)) { const c = bought.get(str(l.categoryCode)) ?? { name: str(l.categoryName), ccs: new Set<string>() }; c.ccs.add(str(l.costCenterId)); bought.set(str(l.categoryCode), c); }
    let live = 0; const stockRoles = ['IN_TRANSIT', 'WIP', 'PRODUCTION_VARIANCE', 'STOCK_DIFF'], stockGaps: Issue[] = [];
    for (const e of mods.FIN ? entities : []) {
        const [ent, map] = await Promise.all([entityOf(orgId, e.id), mappingOf(orgId, e.id)]);
        if (ent.status !== 'active') continue;
        live++;
        const missing = roles.filter((r) => !map.roles[r] && !map.rules.some((x) => x.enabled && x.role === r)).map((r) => ROLES.find((x) => x.code === r)?.label ?? r);
        if (missing.length) gaps.push({ ref: e.code, title: e.name, why: `No account for: ${missing.join(', ')}.`, link: 'fin_gl/mapping' });
        const lacking = mods.INV || mods.PLN ? stockRoles.filter((r) => !map.roles[r] && !map.rules.some((x) => x.enabled && x.role === r)).map((r) => ROLES.find((x) => x.code === r)?.label ?? r) : [];
        if (lacking.length) stockGaps.push({ ref: e.code, title: e.name, why: `No account for: ${lacking.join(', ')}.`, link: 'fin_gl/mapping' });
        const none = Array.from(bought).filter(([code, c]) => Array.from(c.ccs).some((cc) => leOf(units, cc)?.id === e.id && !financeAccount(map, code, cc))).map(([code, c]) => c.name || code);
        if (none.length) cats.push({ ref: e.code, title: e.name, why: `${none.length} category(ies) bought without an account set by Finance: ${none.slice(0, 6).join(', ')}.`, link: 'fin_gl/mapping' });
    }
    add({ id: 'mapping', from: 'Finance', to: 'Procurement', name: 'Every posting of a purchase has its account', who: 'Finance', perm: 'FIN.mapping.manage', link: 'fin_gl/mapping' }, live, gaps);
    add({ id: 'purchase_accounts', from: 'Finance', to: 'Procurement', name: 'Finance set an account for each category bought', who: 'Finance', perm: 'FIN.mapping.manage', link: 'fin_gl/mapping' }, live, cats);
    add({ id: 'stock_accounts', from: 'Finance', to: 'Inventory and production', name: 'Transfers and production have their accounts', who: 'Finance', perm: 'FIN.mapping.manage', link: 'fin_gl/mapping' }, live, stockGaps);
    const known = ratesFrom(rates?.data.items), used = placed.filter((p) => str(p.data.currency));
    add({ id: 'no_rate', from: 'Finance', to: 'Procurement', name: 'Every order currency has an exchange rate', who: 'Finance', perm: 'FIN.setup.manage', link: 'procurement_orders' }, used.length, used.filter((p) => !(known[str(p.data.currency)] > 0)).map((p) => po(p, `There is no rate for ${str(p.data.currency)}, so it cannot be received or paid.`)));
    // Service orders on a rate card
    const { planOf, balanceOf, JOB_STATUS } = await import('./serviceOrders'), [jobs, sheets] = await Promise.all([at('service_jobs'), at('service_timesheets')]), rated = placed.filter((p) => planOf(p.data) && str(p.data.status) !== 'full');
    add({ id: 'framework_end', from: 'Procurement', to: 'Cost center owners', name: 'Framework orders last until their end', who: 'Buyers', perm: 'PRC.po.manage', link: 'service_jobs' }, rated.length, rated.flatMap((p) => {
        const plan = planOf(p.data)!, left = Math.ceil((Date.parse(plan.end) - Date.parse(day())) / 86_400_000), j = jobs.filter((x) => str(x.data.poBase) === base(p.id)), t = sheets.filter((x) => str(x.data.poBase) === base(p.id)), b = objs(p.data.lines).map((l) => balanceOf(p.data, Number(l.no), j, t)), total = b.reduce((s, x) => s + x.total, 0), used = total ? Math.round(((total - b.reduce((s, x) => s + x.free, 0)) / total) * 100) : 0;
        const why = left < 0 ? 'The period has ended. Pay the last hours and end the order.' : plan.kind === 'framework' && used >= 80 && left > 30 ? `${used}% is used or released and ${left} days remain. Prepare an amendment or a new order.` : plan.kind === 'framework' && left <= 30 ? `It ends in ${left} days. Prepare the next one if the service goes on.` : '';
        return why ? [po(p, why)] : [];
    }));
    const confirmed = sheets.filter((t) => !isTest(t.data) && str(t.data.status) === 'confirmed'), claimedHours = new Set(orders.flatMap((p) => objs(p.data.receipts)).filter((r) => ['submitted', 'accepted'].includes(str(r.status))).flatMap((r) => (Array.isArray(r.timesheetIds) ? r.timesheetIds.map(str) : [])));
    add({ id: 'hours_unclaimedHours', from: 'Service jobs', to: 'Accounts payable', name: 'Confirmed hours are invoiced in time', who: 'Buyers', perm: 'PRC.po.manage', link: 'service_jobs' }, confirmed.length, confirmed.filter((t) => !claimedHours.has(t.id) && age(str(t.data.decidedAt)) > limits.invoiceDays).map((t) => ({ ref: t.id, title: `${str(t.data.vendorName)}, ${str(t.data.jobTitle)}`, why: `Confirmed ${age(str(t.data.decidedAt))} days ago and not invoiced yet.`, link: `service_jobs/${str(t.data.jobId)}` })));
    const openJobs = jobs.filter((j) => !isTest(j.data) && ['released', 'finished'].includes(str(j.data.status)));
    add({ id: 'job_late', from: 'Suppliers', to: 'Service supervisors', name: 'Jobs finish by the date needed', who: 'Service supervisors', perm: 'PRC.service.time', link: 'service_jobs' }, openJobs.length, openJobs.filter((j) => str(j.data.neededBy) && str(j.data.neededBy) < day()).map((j) => ({ ref: j.id, title: `${str(j.data.vendorName)}, ${str(j.data.title)}`, why: `Needed by ${str(j.data.neededBy)}. ${JOB_STATUS[str(j.data.status)]}.`, link: `service_jobs/${j.id}` })));
    // Assets and projects
    const late = await boughtUnitsWithoutRecord(orgId, limits.registerDays);
    add({ id: 'asset_record', from: 'Receipts', to: 'Asset management', name: 'Received assets get their record', who: 'Asset managers', perm: 'AST.create', link: 'asset_received' }, late.checked, late.rows.map((r) => ({ ref: r.recNo, title: r.item, why: `${r.missing} of ${r.units} unit(s) have no asset record after ${age(r.date)} days.`, link: `asset_received/${r.id}` })));
    const invest = acq.filter((a) => str(a.data.status) === 'active' && !isTest(a.data) && objs(o(a.data.purchasePlan).lines).length > 0 && Number(o(a.data.budget).approved) > 0);
    add({ id: 'investment', from: 'Asset management', to: 'Procurement', name: 'Approved investments are being bought', who: 'Asset project managers', perm: 'AST.projects.manage', link: 'asset_acquisition' }, invest.length, invest.filter((a) => str(a.data.purchaseProblem) || (str(a.data.purchaseRequirementId) && DEAD.includes(str(by.get(str(a.data.purchaseRequirementId))?.status)))).map((a) => ({ ref: a.id, title: str(a.data.name), why: str(a.data.purchaseProblem) || `${str(a.data.purchaseRequirementId)} was stopped. Send the list to Procurement again.`, link: `asset_acquisition/${a.id}` })));
    const works = placed.filter((p) => objs(p.data.lines).some((l) => str(o(l.investment).kind) === 'project')), signed = new Set(contracts.filter((c) => str(c.data.type) === 'contract').map((c) => str(o(c.data.data).order)));
    add({ id: 'contract', from: 'Procurement', to: 'Project management', name: 'Project orders have their contract', who: 'Commercial managers', perm: 'PRJ.commercial', link: 'prj_projects' }, works.length, works.filter((p) => !signed.has(base(p.id))).map((p) => po(p, 'The project has no contract from this order yet.')));
    // Production and stock on the move
    const [moves, making, rules] = await Promise.all([at('stock_transfers'), at('production_orders'), moveRules(orgId)]), way = real(moves).filter((t) => ['in_transit', 'short'].includes(str(t.data.status))), made = real(making), running = made.filter((m) => ['released', 'in_progress', 'cost_review'].includes(str(m.data.status)));
    add({ id: 'transfer_late', from: 'Inventory', to: 'Inventory', name: 'Transfers arrive in time', who: 'Stores', perm: 'INV.transfer.approve', link: 'stock_transfers' }, way.length, way.filter((t) => age(str(o(t.data.dispatch).at)) >= rules.transitDays).map((t) => ({ ref: t.id, title: str(t.data.title), why: str(t.data.status) === 'short' ? 'Goods are missing and nobody decided yet.' : `On the way for ${age(str(o(t.data.dispatch).at))} days.`, link: `stock_transfers/${t.id}` })));
    add({ id: 'production_late', from: 'Production planning', to: 'Finance', name: 'Production orders are closed in time', who: 'Production cost controllers', perm: 'PLN.orders.close', link: 'production_orders' }, running.length, running.filter((m) => str(m.data.end) < day()).map((m) => ({ ref: m.id, title: str(m.data.title), why: `Planned to finish on ${str(m.data.end)}. Its cost still stands in work in progress.`, link: `production_orders/${m.id}` })));
    const soon = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10), due = sets.filter((s) => ['firmed', 'purchase_review', 'approved', 'pushed'].includes(str(s.data.status))).flatMap((s) => objs(s.data.lines).map((l) => ({ s, l })));
    add({ id: 'plan_no_order', from: 'Production planning', to: 'Production planning', name: 'Firm customer needs have a production order', who: 'Production planners', perm: 'PLN.orders.plan', link: 'production_orders' }, due.length, due.filter(({ s, l }) => str(l.needDate) >= day() && str(l.needDate) <= soon && !made.some((m) => str(o(m.data.source).setId) === s.id && str(m.data.skuId) === str(l.skuId) && str(m.data.status) !== 'cancelled')).map(({ s, l }) => ({ ref: s.id, title: str(s.data.title), why: `Needed on ${str(l.needDate)}, but no production order was made.`, link: 'production_orders' })));
    // Control
    const seals = await checkTrail(orgId, new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10), day()), access = await accessState(orgId, limits.reviewDays);
    add({ id: 'audit', from: 'All modules', to: 'Audit trail', name: 'The audit trail is untouched', who: 'Auditors', perm: 'ADM.audit', link: 'control_center/audit' }, seals.length, seals.filter((s) => s.state === 'altered').map((s) => ({ ref: s.day, title: 'Audit trail', why: s.note, link: 'control_center/audit' })));
    add({ id: 'access', from: 'Administration', to: 'All modules', name: 'Security roles were confirmed on time', who: 'Role administrators', perm: 'ADM.roles', link: 'control_center/access' }, access.roles.length, access.roles.filter((r) => r.state !== 'confirmed').map((r) => ({ ref: r.name, title: `${r.people} person(s)`, why: r.why, link: 'control_center/access' })));
    return out;
}

const alertPath = (orgId: string, id: string) => `${root(orgId)}/connection_alerts/${id}`;
/** Keeps one to-do for each broken connection. It closes itself when the connection is whole again. */
export async function saveAlerts(orgId: string, checks: Check[]): Promise<number> {
    let open = 0;
    for (const c of checks) {
        const doc = await getDoc(alertPath(orgId, c.id)), was = str(doc?.data.status) === 'open', n = c.issues.length, at = nowIso();
        if (n) open++;
        if (!n && !was) continue;
        if (n && was && Number(doc!.data.count) === n) continue;
        await writeDoc(alertPath(orgId, c.id), { check: c.id, name: c.name, perm: c.perm, who: c.who, link: c.link, status: n ? 'open' : 'closed', count: n, example: n ? `${c.issues[0].ref}: ${c.issues[0].why}`.slice(0, 300) : '', openedAt: was ? str(doc!.data.openedAt) : at, updatedAt: at, updatedByName: 'MEMS' });
    }
    return open;
}
export const CONNECTION_STATE = 'system/connections_state';
export async function executeConnections(deadline: number): Promise<{ organizations: number; open: number }> {
    const orgs = (await listDocs('organizations')).filter((x) => str(x.data.status) === 'active' && o(x.data.modules).PRC).map((x) => x.id).sort(), st = (await getDoc(CONNECTION_STATE))?.data ?? {}, from = str(st.cursor);
    let done = 0, open = 0, cursor = '', last = from;
    for (const id of orgs.filter((x) => x > from)) {
        if (Date.now() > deadline - 15_000) { cursor = last; break; }
        try { open += await saveAlerts(id, await runChecks(id)); done++; } catch (e) { console.error('CONNECTIONS_FAILED', id, e instanceof Error ? e.message : e); }
        last = id;
    }
    await writeDoc(CONNECTION_STATE, { cursor, lastCompletedAt: cursor ? str(st.lastCompletedAt) : nowIso(), lastResult: { organizations: done, open } });
    return { organizations: done, open };
}

export const connectionRoutes = {
    'POST /api/org/procurement/connections': [
        orgRoute('org.procurement.connections', 'PRC.setup.view', async (ctx: OrgContext) => {
            requireProcurement(ctx);
            const [checks, limits] = await Promise.all([runChecks(ctx.orgId), limitsOf(ctx.orgId)]);
            await saveAlerts(ctx.orgId, checks);
            const see = (c: Check) => can(ctx, c.perm) || can(ctx, 'PRC.compliance.view') || can(ctx, 'ADM.audit');
            await record(ctx, 'org.procurement.connections.view', 'Connections', `${checks.filter((c) => c.issues.length).length} of ${checks.length} need attention`);
            // Everyone who may open the page sees the state of each connection; the records only when it is their work.
            return { at: nowIso(), checks: checks.map((c) => ({ ...c, count: c.issues.length, mine: can(ctx, c.perm), hidden: c.issues.length > 0 && !see(c), issues: see(c) ? c.issues : [] })), limits, labels: LIMIT_LABEL, canEdit: can(ctx, 'PRC.setup.manage') };
        }),
    ],
    'POST /api/org/procurement/connections/limits': [
        orgRoute('org.procurement.connections.limits', 'PRC.setup.manage', async (ctx: OrgContext) => {
            requireProcurement(ctx);
            const now = await limitsOf(ctx.orgId), reason = str(ctx.body.reason).trim(), raw = o(ctx.body.limits), next = {} as Limits;
            if (reason.length < 10 || reason.length > 300) throw new HttpError(400, 'Give a reason of 10 to 300 characters.');
            for (const k of Object.keys(DEFAULT_LIMITS) as Array<keyof Limits>) { const n = Number(raw[k]); if (!Number.isInteger(n) || n < 1 || n > 730) throw new HttpError(400, `${LIMIT_LABEL[k]}: 1 to 730.`); next[k] = n; }
            if (Number(ctx.body.expectedVersion) !== now.version) throw new HttpError(409, 'Someone else changed the limits. Reload and try again.');
            const doc = await getDoc(limitsPath(ctx.orgId)), data = { limits: { ...next }, version: now.version + 1, updatedAt: nowIso(), updatedBy: ctx.uid, reason };
            if (!(await writeDoc(limitsPath(ctx.orgId), data, doc ? { updateTime: doc.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed the limits. Reload and try again.');
            await writeDoc(`${limitsPath(ctx.orgId)}/versions/${data.version}`, { ...data, previous: { ...o((doc?.data ?? {}).limits) } as Doc['data'] }, { exists: false });
            await record(ctx, 'org.procurement.connections.limits', 'Connections', `Version ${data.version}: ${Object.entries(next).map(([k, v]) => `${k} ${v}`).join(', ')}. ${reason}`);
            return { ok: true, version: data.version };
        }),
    ],
};
