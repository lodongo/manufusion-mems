import { needRealSupplier, testMark } from './testRecords';
import { stampOf } from './purchaseKinds';
import { needClear } from './supplierScreening';
import { HttpError, getDoc, listDocs, nowIso, randomId, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { bypass } from './testModeCore';
import { orgUsers, record } from './org';
import { nextOrgCounter } from './positions';
import { KIND_LABEL, adopted, can, requireProcurement } from './procurementSetup';
import { getAuthority } from './procurementPolicy';
import { decide, toOrgCurrency } from './accountsPayable';
import { bankVerified, vendorsPath } from './vendors';
import { checkChosenGl, choosableAccounts, entityOf, financeState, leOf, mappingOf, post, roleAccount, unitsOf, withLock, type PostLine } from './finCore';
import { cleanText, loadPo, mutate, nameOfUser, needOwner, oneLine, ordersPath, userHolds } from './purchaseOrders';
import { cleanFile, storeFiles } from './poFinance';
import { unitSetup } from './unitRules';
import { rulesForLines } from './procurementRules';
import { day, fmt, kindPath, loadKind, o, objs, r2, reasonText, saveNew, startApproval, step } from './purchaseDocs';

// ---------------------------------------------------------------------------
// The exceptions to the normal purchase, each with its own locked limits:
//
//   Emergency   declared before buying, capped, from an approved supplier with verified bank details. It opens an order at
//               once and goes for ratification. Nothing is paid until it is ratified, and a cost center with an emergency
//               that is not ratified cannot declare another.
//   Budget      an order over its budget waits until the budget is approved under the chart of authority.
//   Petty cash  small non-stock spending without an order: approved before the cash leaves the fund, then receipts,
//               checked by a second person before anything is posted.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const fundsPath = (orgId: string, id = '') => `organizations/${orgId}/petty_cash_funds${id ? `/${id}` : ''}`;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function costCenter(orgId: string, id: string) {
    const units = await unitsOf(orgId), u = units.get(id), le = u ? leOf(units, id) : null;
    if (!u || u.level !== 'cost_center' || u.status === 'inactive' || !le) throw new HttpError(400, 'Choose an active cost center.');
    return { u, le };
}
const costCenters = async (orgId: string) => Array.from((await unitsOf(orgId)).values()).filter((u) => u.level === 'cost_center' && u.status !== 'inactive').map((u) => ({ value: u.id, label: `${u.code} ${u.name}` })).sort((a, b) => a.label.localeCompare(b.label));
const unratified = async (orgId: string, ccId: string) => (await listDocs(kindPath(orgId, 'emergency'))).filter((d) => str(d.data.costCenterId) === ccId && str(d.data.status) !== 'ratified');

export const purchaseExceptionRoutes = {
    // GL accounts open to a cost center, by search.
    'POST /api/org/procurement/control/gl': [
        orgRoute('org.procurement.control.gl', 'PRC.case.view', async (ctx) => {
            requireProcurement(ctx);
            const q = str(ctx.body.q).trim().toLowerCase().slice(0, 60);
            await costCenter(ctx.orgId, str(ctx.body.costCenterId));
            const { accounts } = await choosableAccounts(ctx.orgId, str(ctx.body.costCenterId));
            return { items: accounts.filter((a) => !q || `${a.code} ${a.name}`.toLowerCase().includes(q)).slice(0, 300).map((a) => ({ value: a.code, label: `${a.code} ${a.name}` })) };
        }),
    ],

    // ===== Emergency purchases =====
    'POST /api/org/procurement/emergency/options': [
        orgRoute('org.procurement.emergency.options', 'PRC.emergency.declare', async (ctx) => {
            requireProcurement(ctx);
            const [authority, vendors, ccs, kinds] = await Promise.all([getAuthority(ctx.orgId), listDocs(vendorsPath(ctx.orgId)), costCenters(ctx.orgId), Promise.all((['material', 'service'] as const).map(async (k) => ({ kind: k, label: KIND_LABEL[k], categories: (await adopted(ctx.orgId, k)).categories.map((c) => ({ value: c.code, label: c.name })) })))]);
            const units = await unitSetup(ctx.orgId);
            return {
                currency: str(ctx.org.data.currencyCode), ceiling: authority.controls.emergencyCeiling, ratifyDays: authority.controls.emergencyRatifyDays, costCenters: ccs, kinds,
                vendors: vendors.filter((v) => str(v.data.status) === 'approved' && bankVerified(v.data)).map((v) => ({ value: v.id, label: str(v.data.legalName) || v.id, currency: str(v.data.currencyCode) })).sort((a, b) => a.label.localeCompare(b.label)),
                units: units.units.filter((u) => u.rule.materials || u.rule.services).map((u) => ({ value: u.symbol, label: `${u.label} (${u.symbol})`, materials: u.rule.materials, services: u.rule.services })),
            };
        }),
    ],
    'POST /api/org/procurement/emergency/declare': [
        orgRoute('org.procurement.emergency.declare', 'PRC.emergency.declare', async (ctx) => {
            requireProcurement(ctx);
            const b = ctx.body;
            const reason = reasonText(b.reason, 30, 'Describe the emergency');
            const danger = reasonText(b.danger, 20, 'Say what happens if you wait for the normal process');
            if (b.confirm !== true) throw new HttpError(400, 'Confirm that nothing has been ordered or bought yet and that this cannot wait.');
            const ccId = str(b.costCenterId), { u, le } = await costCenter(ctx.orgId, ccId);
            const kind = str(b.kind) === 'service' ? 'service' as const : 'material' as const;
            const cat = (await adopted(ctx.orgId, kind)).categories.find((c) => c.code === str(b.categoryCode));
            if (!cat) throw new HttpError(400, 'Choose the category.');
            const gl = await checkChosenGl(ctx.orgId, ccId, str(b.glCode));
            if (kind === 'material' && (await getDoc(`organizations/${ctx.orgId}/warehouses/${ccId}`))) throw new HttpError(400, 'An emergency is bought for the cost center that needs it, not into warehouse stock.');
            const kindStamp = await stampOf(ctx.orgId, null, 'Declared emergency', 'emergency');
            const lines = objs(b.lines).slice(0, 20).map((l, i) => {
                const name = oneLine(l.name, 160), quantity = Number(l.quantity), price = r2(Number(l.unitPrice)), unit = str(l.unit).slice(0, 40);
                if (name.length < 3 || !(quantity > 0) || quantity > 1e9 || !(price > 0) || !unit) throw new HttpError(400, `Item ${i + 1}: enter what it is, the quantity, unit and price.`);
                return { no: (i + 1) * 10, ...kindStamp, type: kind, itemCode: '', itemName: name, requirement: name, categoryCode: cat.code, categoryName: cat.name, subcategoryCode: '', subcategoryName: '', quantity, unit, unitPrice: price, discountPct: 0, netUnitPrice: price, total: r2(quantity * price), costCenterId: ccId, costCenterCode: u.code, costCenterName: u.name, glCode: gl.code, glName: gl.name, dateRequired: day(), budget: null, reqQuantity: quantity, quotePrice: price, requisitionId: '', quotationId: '', requirementId: '', receivedQty: 0 };
            });
            if (!lines.length) throw new HttpError(400, 'Add at least one item.');
            const vendor = await getDoc(`${vendorsPath(ctx.orgId)}/${/^[A-Za-z0-9_-]{1,120}$/.test(str(b.vendorId)) ? str(b.vendorId) : '_'}`);
            if (!vendor || str(vendor.data.status) !== 'approved' || !bankVerified(vendor.data)) throw new HttpError(409, 'An emergency is bought only from an approved supplier with verified bank details.');
            await needClear(ctx.orgId, vendor);
            if (ctx.testMode !== true) needRealSupplier(null, vendor.data);
            const rules = await rulesForLines(ctx.orgId, lines);
            if (rules.locked) throw new HttpError(409, rules.locked);
            return withLock(ctx.orgId, `emergency_${ccId}`, async () => {
                const open = await unratified(ctx.orgId, ccId);
                if (open.length) throw new HttpError(409, `${open.map((x) => x.id).join(', ')} of ${u.code} is not ratified, so this cost center cannot declare another emergency.`);
                const currency = str(vendor.data.currencyCode) || str(ctx.org.data.currencyCode), total = r2(lines.reduce((s, l) => s + l.total, 0));
                const charges: Obj[] = [];
                const tax = r2(Number(b.taxAmount ?? 0));
                if (!(tax >= 0) || tax >= total) throw new HttpError(400, 'Enter the tax, or zero.');
                if (tax > 0) charges.push({ code: 'VAT', label: 'VAT', kind: 'tax', basis: 'amount', value: tax, amount: tax, requisitionId: '' });
                const grand = r2(total + tax), base = await toOrgCurrency(ctx, grand, currency), authority = await getAuthority(ctx.orgId, le.id);
                if (base > authority.controls.emergencyCeiling) throw new HttpError(409, `An emergency is capped at ${str(ctx.org.data.currencyCode)} ${fmt(authority.controls.emergencyCeiling)}. This one is ${fmt(base)}; use the normal purchase.`);
                const approval = await startApproval(ctx, base, le.id), at = nowIso(), ratifyBy = addDays(day(), authority.controls.emergencyRatifyDays);
                const n = await nextOrgCounter(ctx.orgId, 'orderSeq'), poBase = `PO${String(n).padStart(8, '0')}`, poId = `${poBase}-V1`;
                if (await getDoc(`${ordersPath(ctx.orgId)}/${poId}`)) throw new HttpError(409, 'That order number is already in use. Declare it again.');
                const id = await saveNew(ctx, 'emergency', {
                    status: 'pending_approval', approval, title: lines[0].itemName + (lines.length > 1 ? ` and ${lines.length - 1} more` : ''), poId, vendorId: vendor.id, vendorName: str(vendor.data.legalName), currency, amount: grand, amountBase: base, legalEntityId: le.id, costCenterId: ccId, reason, danger, ratifyBy, conflictUids: [],
                    lines: lines.map((l) => ({ no: l.no, item: l.itemName, qty: l.quantity, unit: l.unit, unitPrice: l.unitPrice, total: l.total })),
                    facts: [{ label: 'Cost center', value: `${u.code} ${u.name}` }, { label: 'If it waits', value: danger }, { label: 'Ratify by', value: ratifyBy }, { label: 'Order', value: poId }],
                }, `${str(vendor.data.legalName)} ${currency} ${fmt(grand)} for ${u.code}. ${reason}`);
                const opened = await writeDoc(`${ordersPath(ctx.orgId)}/${poId}`, {
                    number: poId, baseNumber: poBase, ver: 1, ...testMark(ctx, true), poType: kind, status: 'open', emergency: { id, declaredBy: ctx.uid }, vendorId: vendor.id, vendorName: str(vendor.data.legalName), vendorEmail: str(o(vendor.data.contact).email), currency, paymentTermsCode: str(vendor.data.paymentTermsCode), paymentTermsLabel: str(vendor.data.paymentTermsLabel), groupKey: '', groupLabel: '', contractRef: '', notes: `Emergency ${id}: ${reason}`.slice(0, 600),
                    lines, total, charges, chargesTotal: tax, grandTotal: grand, grossGoods: total, baseTotal: base, rev: 1, deliveries: [], deliverySeq: 0, requesterUids: [ctx.uid], ownerUid: ctx.uid, ownerName: nameOfUser(ctx.me), createdBy: ctx.uid, createdByName: nameOfUser(ctx.me), createdAt: at, originAt: at, approvedAt: at, updatedAt: at, version: 1,
                    history: [{ at, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'opened under a declared emergency', note: id, from: '', to: 'open' }],
                }, { exists: false });
                if (!opened) throw new HttpError(409, 'The order could not be opened. Declare the emergency again.');
                await record(ctx, 'org.procurement.order.create', poId, `Declared emergency ${id}`);
                return { ok: true, id, poId, ratifyBy };
            });
        }),
    ],
    'POST /api/org/procurement/emergency/decide': [
        orgRoute('org.procurement.emergency.decide', 'PRC.emergency.ratify', async (ctx) => {
            requireProcurement(ctx);
            const id = str(ctx.body.id);
            await loadKind(ctx, 'emergency', id);
            return decide(ctx, kindPath(ctx.orgId, 'emergency', id), 'PRC.emergency.ratify', async (d) => ({ status: 'ratified', ratifiedAt: nowIso(), late: day() > str(d.ratifyBy) }), async () => ({}), 'Emergency');
        }),
    ],

    // An emergency that was refused is explained again and goes through the chart of authority from the start.
    'POST /api/org/procurement/emergency/resubmit': [
        orgRoute('org.procurement.emergency.resubmit', 'PRC.emergency.declare', async (ctx) => {
            requireProcurement(ctx);
            const id = str(ctx.body.id), reason = reasonText(ctx.body.reason, 30, 'Explain what was missing');
            return withLock(ctx.orgId, kindPath(ctx.orgId, 'emergency', id).replace(/\//g, '_'), async () => {
                const doc = await loadKind(ctx, 'emergency', id), d = doc.data;
                if (str(d.status) !== 'rejected') throw new HttpError(409, 'Only a refused emergency is explained again.');
                if (str(d.createdBy) !== ctx.uid && !bypass(ctx, 'prc.emergency.declarer')) throw new HttpError(403, 'Only the person who declared it explains it again.');
                await writeDoc(kindPath(ctx.orgId, 'emergency', id), { ...d, status: 'pending_approval', rejectReason: '', approval: await startApproval(ctx, Number(d.amountBase) || 0, str(d.legalEntityId)), reason: `${str(d.reason)}\n${reason}`.slice(0, 1200), ...step(ctx, d, 'explained again', reason) });
                await record(ctx, 'org.procurement.emergency.resubmit', id, reason);
                return { ok: true, id, status: 'pending_approval' };
            });
        }),
    ],

    // ===== Budget for an order =====
    'POST /api/org/procurement/budget/request': [
        orgRoute('org.procurement.budget.request', 'PRC.po.manage', async (ctx) => {
            requireProcurement(ctx);
            const reason = reasonText(ctx.body.reason, 20, 'Say why the budget must cover this order');
            const doc = await loadPo(ctx, str(ctx.body.poId));
            needOwner(ctx, doc.data);
            const d = doc.data;
            if (!['draft', 'validated'].includes(str(d.status)) || o(d.validation).budgetGap !== true) throw new HttpError(409, 'Validate the order first. Budget is asked for only when the order is over or without budget.');
            if ((await listDocs(kindPath(ctx.orgId, 'budget'))).some((x) => str(x.data.poId) === doc.id && str(x.data.status) === 'pending_approval')) throw new HttpError(409, 'Budget for this order is already in approval.');
            const base = r2(Number(d.baseTotal) || 0), units = await unitsOf(ctx.orgId), leId = leOf(units, str(objs(d.lines)[0]?.costCenterId))?.id ?? '';
            if (!(base > 0)) throw new HttpError(409, 'The order has no value yet.');
            const planned = r2(objs(d.lines).reduce((s, l) => s + (Number(l.budget) || 0), 0));
            const id = await saveNew(ctx, 'budget', { status: 'pending_approval', approval: await startApproval(ctx, base, leId), title: `Budget for ${doc.id}`, poId: doc.id, vendorId: str(d.vendorId), vendorName: str(d.vendorName), currency: str(ctx.org.data.currencyCode), amount: base, amountBase: base, legalEntityId: leId, reason, conflictUids: [], facts: [{ label: 'Budget on the items', value: `${str(ctx.org.data.currencyCode)} ${fmt(planned)}` }, { label: 'Order value', value: `${str(ctx.org.data.currencyCode)} ${fmt(base)}` }, { label: 'Cost centers', value: [...new Set(objs(d.lines).map((l) => str(l.costCenterCode)))].join(', ') }] }, `${doc.id}: ${str(ctx.org.data.currencyCode)} ${fmt(base)}. ${reason}`);
            return { ok: true, id };
        }),
    ],
    'POST /api/org/procurement/budget/decide': [
        orgRoute('org.procurement.budget.decide', 'PRC.budget.approve', async (ctx) => {
            requireProcurement(ctx);
            const id = str(ctx.body.id);
            await loadKind(ctx, 'budget', id);
            return decide(ctx, kindPath(ctx.orgId, 'budget', id), 'PRC.budget.approve', async (d) => {
                await mutate(ctx, 'po', str(d.poId), 'budget', async (po) => {
                    if (!['draft', 'validated'].includes(str(po.status))) throw new HttpError(409, `The order is ${str(po.status)}, so its budget is not changed.`);
                    return { patch: { budgetApproval: { id, amount: Number(d.amount) || 0, at: nowIso() }, status: 'draft', validation: null }, event: 'budget approved', note: `${id}: ${fmt(Number(d.amount) || 0)}`, label: `Budget ${id} approved` };
                });
                return { status: 'approved', approvedAt: nowIso() };
            }, async () => ({}), 'Budget request');
        }),
    ],

    // ===== Petty cash =====
    'POST /api/org/procurement/petty/options': [
        orgRoute('org.procurement.petty.options', 'PRC.case.view', async (ctx) => {
            requireProcurement(ctx);
            const setup = can(ctx, 'PRC.petty.setup');
            if (!setup && !can(ctx, 'PRC.petty.request') && !can(ctx, 'PRC.petty.custody') && !can(ctx, 'PRC.petty.check') && !can(ctx, 'PRC.petty.approve')) throw new HttpError(403, 'You do not work with petty cash.');
            const [funds, authority, units, users] = await Promise.all([listDocs(fundsPath(ctx.orgId)), getAuthority(ctx.orgId), unitsOf(ctx.orgId), setup ? orgUsers(ctx.orgId) : Promise.resolve([] as Doc[])]);
            const people: Array<{ value: string; label: string }> = [];
            for (const u of users) if (str(u.data.status) !== 'disabled' && (await userHolds(ctx.orgId, u, 'PRC.petty.custody'))) people.push({ value: u.id, label: [str(u.data.firstName), str(u.data.lastName)].filter(Boolean).join(' ') || str(u.data.email) });
            return {
                orgCurrency: str(ctx.org.data.currencyCode), limit: authority.controls.pettyCashLimit, costCenters: await costCenters(ctx.orgId), custodians: people,
                legalEntities: Array.from(units.values()).filter((u) => u.level === 'legal_entity').map((u) => ({ value: u.id, label: `${u.code} ${u.name}` })),
                funds: funds.filter((f) => setup || str(f.data.status) === 'active').map((f) => ({ id: f.id, name: str(f.data.name), legalEntityId: str(f.data.legalEntityId), currency: str(f.data.currency), float: Number(f.data.float) || 0, custodianUid: str(f.data.custodianUid), custodianName: str(f.data.custodianName), status: str(f.data.status), mine: str(f.data.custodianUid) === ctx.uid, ...(setup || str(f.data.custodianUid) === ctx.uid || can(ctx, 'PRC.petty.check') ? { balance: Number(f.data.balance) || 0 } : {}) })),
                can: { request: can(ctx, 'PRC.petty.request'), setup, custody: can(ctx, 'PRC.petty.custody') },
            };
        }),
    ],
    'POST /api/org/procurement/petty/funds/save': [
        orgRoute('org.procurement.petty.funds.save', 'PRC.petty.setup', async (ctx) => {
            requireProcurement(ctx);
            const reason = reasonText(ctx.body.reason, 10, 'Give the reason');
            const id = str(ctx.body.id), name = oneLine(ctx.body.name, 80), float = r2(Number(ctx.body.float)), custodianUid = str(ctx.body.custodianUid), active = ctx.body.active !== false;
            if (name.length < 3 || !(float > 0) || float > 1e9) throw new HttpError(400, 'Enter the name of the fund and the cash it holds when full.');
            if (custodianUid === ctx.uid && !bypass(ctx, 'prc.petty.setup_independence')) throw new HttpError(403, 'You set up the fund, so someone else must hold the cash.');
            const person = /^[A-Za-z0-9_-]{1,128}$/.test(custodianUid) ? await getDoc(`users/${custodianUid}`) : null;
            if (!person || str(person.data.orgId) !== ctx.orgId || str(person.data.status) === 'disabled' || !(await userHolds(ctx.orgId, person, 'PRC.petty.custody'))) throw new HttpError(400, 'Choose a custodian who holds the petty cash custody right.');
            return withLock(ctx.orgId, `petty_${id || name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`, async () => {
                const cur = id ? (/^PCF[A-Za-z0-9_-]{4,40}$/.test(id) ? await getDoc(fundsPath(ctx.orgId, id)) : null) : null;
                if (id && !cur) throw new HttpError(404, 'Fund not found.');
                if (cur && Number(cur.data.balance) > 0.005 && (str(cur.data.custodianUid) !== custodianUid || !active)) throw new HttpError(409, `${fmt(Number(cur.data.balance))} is still in the fund. It must be spent or handed in before the custodian changes or the fund closes.`);
                const leId = cur ? str(cur.data.legalEntityId) : str(ctx.body.legalEntityId), le = (await unitsOf(ctx.orgId)).get(leId);
                if (!le || le.level !== 'legal_entity') throw new HttpError(400, 'Choose the legal entity.');
                const e = await entityOf(ctx.orgId, leId), currency = cur ? str(cur.data.currency) : e.functionalCurrency || str(o((le as unknown as Obj).attributes).currencyCode) || str(ctx.org.data.currencyCode);
                const fid = cur?.id ?? `PCF${randomId(8)}`, at = nowIso();
                await writeDoc(fundsPath(ctx.orgId, fid), { ...(cur?.data ?? { balance: 0, createdAt: at, createdBy: ctx.uid }), name, float, custodianUid, custodianName: nameOfUser(person), legalEntityId: leId, currency, status: active ? 'active' : 'closed', updatedAt: at });
                await record(ctx, `org.procurement.petty.fund.${cur ? 'update' : 'create'}`, fid, `${name}, ${currency} ${fmt(float)}, held by ${nameOfUser(person)}, ${active ? 'active' : 'closed'}. ${reason}`.slice(0, 400));
                return { ok: true, id: fid };
            });
        }),
    ],
    'POST /api/org/procurement/petty/vouchers/request': [
        orgRoute('org.procurement.petty.vouchers.request', 'PRC.petty.request', async (ctx) => {
            requireProcurement(ctx);
            const b = ctx.body, purpose = reasonText(b.purpose, 10, 'Say what the money is for'), payee = oneLine(b.payee, 120), amount = r2(Number(b.amount));
            if (!(amount > 0)) throw new HttpError(400, 'Enter the amount.');
            if (payee.length < 2) throw new HttpError(400, 'Enter who is paid.');
            if (b.nonStock !== true) throw new HttpError(400, 'Petty cash never buys stock. Confirm that this is not a stock item.');
            const fund = /^PCF[A-Za-z0-9_-]{4,40}$/.test(str(b.fundId)) ? await getDoc(fundsPath(ctx.orgId, str(b.fundId))) : null;
            if (!fund || str(fund.data.status) !== 'active') throw new HttpError(400, 'Choose an active petty cash fund.');
            const ccId = str(b.costCenterId), { u, le } = await costCenter(ctx.orgId, ccId);
            if (le.id !== str(fund.data.legalEntityId)) throw new HttpError(400, 'The cost center belongs to another legal entity than the fund.');
            if (await getDoc(`organizations/${ctx.orgId}/warehouses/${ccId}`)) throw new HttpError(400, 'Petty cash never buys stock. Choose the cost center that uses it, not a warehouse.');
            const gl = await checkChosenGl(ctx.orgId, ccId, str(b.glCode));
            return withLock(ctx.orgId, `petty_request_${ctx.uid}`, async () => {
                const authority = await getAuthority(ctx.orgId, le.id), limit = authority.controls.pettyCashLimit;
                const base = await toOrgCurrency(ctx, amount, str(fund.data.currency));
                const all = await listDocs(kindPath(ctx.orgId, 'voucher'));
                const late = all.find((x) => str(x.data.createdBy) === ctx.uid && str(x.data.status) === 'paid_out' && str(x.data.paidAt) < new Date(Date.now() - 7 * 86_400_000).toISOString());
                if (late) throw new HttpError(409, `Hand in the receipts of ${late.id} first. The cash was given more than 7 days ago.`);
                // Several small requests for one purchase count together: same day, and the same person or payee.
                const near = all.filter((x) => str(x.data.createdAt).slice(0, 10) === day() && !['rejected', 'withdrawn'].includes(str(x.data.status)) && (str(x.data.createdBy) === ctx.uid || str(x.data.payee).toLowerCase() === payee.toLowerCase()));
                const sum = r2(base + near.reduce((s, x) => s + (Number(x.data.amountBase) || 0), 0));
                if (sum > limit) throw new HttpError(409, `Petty cash is limited to ${str(ctx.org.data.currencyCode)} ${fmt(limit)}${near.length ? `, counting ${near.map((x) => x.id).join(', ')} of today` : ''}. Use the normal purchase.`);
                const id = await saveNew(ctx, 'voucher', { status: 'pending_approval', approval: await startApproval(ctx, base, le.id), title: purpose.slice(0, 120), payee, vendorName: payee, fundId: fund.id, fundName: str(fund.data.name), custodianUid: str(fund.data.custodianUid), currency: str(fund.data.currency), amount, amountBase: base, legalEntityId: le.id, costCenterId: ccId, glCode: gl.code, reason: purpose, conflictUids: [str(fund.data.custodianUid)], facts: [{ label: 'Paid to', value: payee }, { label: 'Fund', value: `${str(fund.data.name)}, held by ${str(fund.data.custodianName)}` }, { label: 'Cost center', value: `${u.code} ${u.name}` }, { label: 'GL account', value: `${gl.code} ${gl.name}` }] }, `${payee} ${str(fund.data.currency)} ${fmt(amount)}. ${purpose}`);
                return { ok: true, id };
            });
        }),
    ],
    'POST /api/org/procurement/petty/vouchers/decide': [
        orgRoute('org.procurement.petty.vouchers.decide', 'PRC.petty.approve', async (ctx) => {
            requireProcurement(ctx);
            const id = str(ctx.body.id);
            await loadKind(ctx, 'voucher', id);
            return decide(ctx, kindPath(ctx.orgId, 'voucher', id), 'PRC.petty.approve', async () => ({ status: 'approved', approvedAt: nowIso() }), async () => ({}), 'Petty cash request');
        }),
    ],
    // The custodian gives the cash, only after approval and only up to what is in the fund.
    'POST /api/org/procurement/petty/vouchers/pay': [
        orgRoute('org.procurement.petty.vouchers.pay', 'PRC.petty.custody', async (ctx) => {
            requireProcurement(ctx);
            const id = str(ctx.body.id);
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you gave the cash to the person who asked.');
            const first = await loadKind(ctx, 'voucher', id);
            return withLock(ctx.orgId, `petty_${str(first.data.fundId)}`, async () => {
                const doc = await loadKind(ctx, 'voucher', id), fund = await getDoc(fundsPath(ctx.orgId, str(doc.data.fundId)));
                if (str(doc.data.status) !== 'approved' || !fund) throw new HttpError(409, 'Cash is given only for an approved request.');
                if (str(fund.data.custodianUid) !== ctx.uid && !bypass(ctx, 'prc.petty.custodian')) throw new HttpError(403, 'Only the custodian of the fund gives cash.');
                if (str(doc.data.createdBy) === ctx.uid && !bypass(ctx, 'prc.petty.independence')) throw new HttpError(403, 'You cannot give yourself cash.');
                const amount = Number(doc.data.amount) || 0, balance = Number(fund.data.balance) || 0;
                if (amount > balance + 0.005) throw new HttpError(409, `Only ${str(fund.data.currency)} ${fmt(balance)} is in the fund. Ask for a top-up first.`);
                await writeDoc(fundsPath(ctx.orgId, fund.id), { ...fund.data, balance: r2(balance - amount), out: r2((Number(fund.data.out) || 0) + amount), updatedAt: nowIso() });
                await writeDoc(kindPath(ctx.orgId, 'voucher', id), { ...doc.data, status: 'paid_out', paidOut: amount, paidBy: ctx.uid, paidAt: nowIso(), ...step(ctx, doc.data, 'cash given', `${str(fund.data.currency)} ${fmt(amount)}`) });
                await record(ctx, 'org.procurement.petty.pay', id, `${str(fund.data.name)}: ${str(fund.data.currency)} ${fmt(amount)}`);
                return { ok: true, id, status: 'paid_out' };
            });
        }),
    ],
    'POST /api/org/procurement/petty/vouchers/settle': [
        orgRoute('org.procurement.petty.vouchers.settle', 'PRC.petty.request', async (ctx) => {
            requireProcurement(ctx);
            const id = str(ctx.body.id), spent = r2(Number(ctx.body.spent)), note = cleanText(ctx.body.note).slice(0, 300);
            const files = objs(ctx.body.files).slice(0, 6).map((f) => cleanFile({ ...f, kind: 'petty_receipt' }, ['petty_receipt']));
            return withLock(ctx.orgId, `voucher_${id}`, async () => {
                const doc = await loadKind(ctx, 'voucher', id);
                if (str(doc.data.status) !== 'paid_out') throw new HttpError(409, 'Receipts are handed in after the cash was given.');
                if (str(doc.data.createdBy) !== ctx.uid && !bypass(ctx, 'prc.petty.requester')) throw new HttpError(403, 'The person who received the cash hands in the receipts.');
                if (!(spent >= 0) || spent > (Number(doc.data.paidOut) || 0) + 0.005) throw new HttpError(400, `Enter what was spent, up to ${fmt(Number(doc.data.paidOut) || 0)}.`);
                if (spent > 0 && !files.length) throw new HttpError(400, 'Attach the receipts.');
                const stored = files.length ? await storeFiles(ctx, id, files, id) : [];
                await writeDoc(kindPath(ctx.orgId, 'voucher', id), { ...doc.data, status: 'receipts', spent, files: stored, ...step(ctx, doc.data, 'receipts handed in', `Spent ${fmt(spent)}, back ${fmt(r2((Number(doc.data.paidOut) || 0) - spent))}. ${note}`) });
                await record(ctx, 'org.procurement.petty.settle', id, `Spent ${fmt(spent)} of ${fmt(Number(doc.data.paidOut) || 0)}`);
                return { ok: true, id, status: 'receipts' };
            });
        }),
    ],
    // A second person checks the receipts and the change; only then the expense is posted.
    'POST /api/org/procurement/petty/vouchers/check': [
        orgRoute('org.procurement.petty.vouchers.check', 'PRC.petty.check', async (ctx) => {
            requireProcurement(ctx);
            const id = str(ctx.body.id), ok = str(ctx.body.action) === 'approve';
            if (!ok && str(ctx.body.action) !== 'reject') throw new HttpError(400, 'Accept the receipts or send them back.');
            const note = ok ? cleanText(ctx.body.reason).slice(0, 300) : reasonText(ctx.body.reason, 10, 'Say what is wrong with the receipts');
            if (ok && ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that the receipts match and that the change is back in the fund.');
            const first = await loadKind(ctx, 'voucher', id);
            return withLock(ctx.orgId, `petty_${str(first.data.fundId)}`, async () => {
                const doc = await loadKind(ctx, 'voucher', id), d = doc.data;
                if (str(d.status) !== 'receipts') throw new HttpError(409, 'No receipts are waiting to be checked.');
                if ([str(d.createdBy), str(d.custodianUid), str(d.paidBy)].includes(ctx.uid) && !bypass(ctx, 'prc.petty.checker_independence')) throw new HttpError(403, 'You asked for or gave this cash, so someone else must check the receipts.');
                if (!ok) {
                    await writeDoc(kindPath(ctx.orgId, 'voucher', id), { ...d, status: 'paid_out', ...step(ctx, d, 'receipts sent back', note) });
                    await record(ctx, 'org.procurement.petty.return', id, note);
                    return { ok: true, id, status: 'paid_out' };
                }
                const leId = str(d.legalEntityId), spent = Number(d.spent) || 0, state = await financeState(ctx.orgId, leId);
                if (state === 'blocked') throw new HttpError(409, 'Finance is blocked for this legal entity, so the receipts cannot be posted now.');
                let journals: string[] = [];
                if (state === 'live' && spent > 0) {
                    const map = await mappingOf(ctx.orgId, leId);
                    const posted = await post(ctx, { leId, type: 'PTC_SPEND', date: day(), docCurrency: str(d.currency), fxRate: 1, lines: [{ side: 'D', glCode: str(d.glCode), ccId: str(d.costCenterId), amount: spent, docAmount: spent, description: `${id}: ${str(d.reason)}`.slice(0, 200) }, { side: 'C', glCode: roleAccount(map, 'PETTY_CASH', '', { event: 'PTC_SPEND' }), ccId: '', amount: spent, docAmount: spent, description: `Petty cash ${id}` }] as PostLine[], narrative: `Petty cash ${id}, ${str(d.payee)}: ${str(d.reason)}`.slice(0, 300), source: { kind: 'petty_cash', id, ref: id, route: `organization_home/petty_cash/${id}` }, trace: { voucherId: id, fundId: str(d.fundId) }, sourceKey: `PCV_${id}`, approvalRef: id });
                    journals = [posted.id];
                }
                const fund = (await getDoc(fundsPath(ctx.orgId, str(d.fundId))))!, paid = Number(d.paidOut) || 0;
                await writeDoc(fundsPath(ctx.orgId, fund.id), { ...fund.data, balance: r2((Number(fund.data.balance) || 0) + r2(paid - spent)), out: Math.max(0, r2((Number(fund.data.out) || 0) - paid)), updatedAt: nowIso() });
                await writeDoc(kindPath(ctx.orgId, 'voucher', id), { ...d, status: 'closed', journals, checkedBy: ctx.uid, checkedAt: nowIso(), ...step(ctx, d, 'receipts checked', `${note}${journals.length ? ` Journal ${journals[0]}` : state === 'not_live' ? ' Finance not live: not posted' : ''}`.trim()) });
                await record(ctx, 'org.procurement.petty.check', id, `Spent ${fmt(spent)}, back ${fmt(r2(paid - spent))}${journals.length ? `; journal ${journals[0]}` : ''}`);
                return { ok: true, id, status: 'closed', journalId: journals[0] ?? '' };
            });
        }),
    ],
    'POST /api/org/procurement/petty/topups/request': [
        orgRoute('org.procurement.petty.topups.request', 'PRC.petty.custody', async (ctx) => {
            requireProcurement(ctx);
            const fundId = str(ctx.body.fundId), reason = reasonText(ctx.body.reason, 10, 'Give the reason');
            return withLock(ctx.orgId, `petty_topup_${fundId}`, async () => {
                const fund = /^PCF[A-Za-z0-9_-]{4,40}$/.test(fundId) ? await getDoc(fundsPath(ctx.orgId, fundId)) : null;
                if (!fund || str(fund.data.status) !== 'active') throw new HttpError(404, 'Fund not found.');
                if (str(fund.data.custodianUid) !== ctx.uid && !bypass(ctx, 'prc.petty.custodian')) throw new HttpError(403, 'Only the custodian of the fund asks for a top-up.');
                if ((await listDocs(kindPath(ctx.orgId, 'topup'))).some((x) => str(x.data.fundId) === fundId && str(x.data.status) === 'pending_approval')) throw new HttpError(409, 'A top-up of this fund is already in approval.');
                // Cash given and not yet accounted for still belongs to the fund, so it is never refilled twice.
                const amount = r2((Number(fund.data.float) || 0) - (Number(fund.data.balance) || 0) - (Number(fund.data.out) || 0));
                if (!(amount > 0)) throw new HttpError(409, 'The fund is full. Cash given out counts until its receipts are checked.');
                const base = await toOrgCurrency(ctx, amount, str(fund.data.currency));
                const id = await saveNew(ctx, 'topup', { status: 'pending_approval', approval: await startApproval(ctx, base, str(fund.data.legalEntityId)), title: `Top-up of ${str(fund.data.name)}`, fundId, fundName: str(fund.data.name), currency: str(fund.data.currency), amount, amountBase: base, legalEntityId: str(fund.data.legalEntityId), reason, conflictUids: [str(fund.data.custodianUid)], facts: [{ label: 'Full fund', value: fmt(Number(fund.data.float) || 0) }, { label: 'In the box', value: fmt(Number(fund.data.balance) || 0) }, { label: 'Given out, receipts due', value: fmt(Number(fund.data.out) || 0) }] }, `${str(fund.data.name)}: ${str(fund.data.currency)} ${fmt(amount)}. ${reason}`);
                return { ok: true, id };
            });
        }),
    ],
    'POST /api/org/procurement/petty/topups/decide': [
        orgRoute('org.procurement.petty.topups.decide', 'PRC.petty.approve', async (ctx) => {
            requireProcurement(ctx);
            const id = str(ctx.body.id);
            const first = await loadKind(ctx, 'topup', id);
            return withLock(ctx.orgId, `petty_${str(first.data.fundId)}`, () => decide(ctx, kindPath(ctx.orgId, 'topup', id), 'PRC.petty.approve', async (d) => {
                const leId = str(d.legalEntityId), amount = Number(d.amount) || 0, state = await financeState(ctx.orgId, leId);
                if (state === 'blocked') throw new HttpError(409, 'Finance is blocked for this legal entity.');
                let journals: string[] = [];
                if (state === 'live') {
                    const map = await mappingOf(ctx.orgId, leId), acc = (r: string) => roleAccount(map, r, '', { event: 'PTC_TOPUP' });
                    const posted = await post(ctx, { leId, type: 'PTC_TOPUP', date: day(), docCurrency: str(d.currency), fxRate: 1, lines: [{ side: 'D', glCode: acc('PETTY_CASH'), ccId: '', amount, docAmount: amount, description: `Top-up ${id}` }, { side: 'C', glCode: acc('BANK'), ccId: '', amount, docAmount: amount, description: `Top-up ${id}` }] as PostLine[], narrative: `Petty cash top-up ${id} of ${str(d.fundName)}`, source: { kind: 'petty_cash', id, ref: id, route: `organization_home/petty_cash/${id}` }, trace: { topupId: id, fundId: str(d.fundId) }, sourceKey: `PCT_${id}`, approvalRef: id });
                    journals = [posted.id];
                }
                const fund = await getDoc(fundsPath(ctx.orgId, str(d.fundId)));
                if (!fund) throw new HttpError(409, 'The fund was not found.');
                await writeDoc(fundsPath(ctx.orgId, fund.id), { ...fund.data, balance: r2((Number(fund.data.balance) || 0) + amount), updatedAt: nowIso() });
                return { status: 'posted', journals, postedAt: nowIso() };
            }, async () => ({}), 'Petty cash top-up'));
        }),
    ],
};
