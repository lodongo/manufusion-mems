import { testMark } from './testRecords';
import { needClear } from './supplierScreening';
import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { bypass } from './testModeCore';
import { record } from './org';
import { requireProcurement } from './procurementSetup';
import { bankHands, bookedOf, decide, invoiceLock, leAllowed, loadOrder, openableOrder, postedOf, recNoOf, requirePostingVerified, toOrgCurrency, type PostingAccount } from './accountsPayable';
import { PAYABLE_INVOICE, PAY_METHODS, bookedPart, expectedFor, variancePct } from './apCore';
import { postedShare } from './finOps';
import { chartOf, entityOf, financeState, fxRate, leOf, mappingOf, post, roleAccount, unitsOf, withLock, type PostLine } from './finCore';
import { baseOf, ccOf, cleanText, oneLine, ownerOf } from './purchaseOrders';
import { cleanFile, storeFiles } from './poFinance';
import { bankVerified, vendorsPath } from './vendors';
import { rulesForLines } from './procurementRules';
import { chargesTotal } from '../src/shared/procurementCharges';
import { recoverableTax } from '../src/shared/procurementStandard';
import { day, fmt, kindPath, loadKind, o, objs, r2, reasonText, saveNew, startApproval, step } from './purchaseDocs';

// ---------------------------------------------------------------------------
// What a supplier owes us: secured advances and credit notes. Both are open balances that are set against supplier
// invoices before anything more is paid.
//
//   Advance      Dr advances to suppliers  Cr bank            when paid (SADV_PAY), after approval, by another person
//   Set against  Dr supplier payable       Cr advances        when an invoice of the same order posts (SADV_CLEAR)
//   Credit note  Dr supplier payable       Cr GR/IR, VAT      after approval (AP_CREDIT), for goods that went back
//
// Exchange differences between the two documents go to exchange gain or loss.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const invPath = (orgId: string, id: string) => `organizations/${orgId}/ap_invoices/${id}`;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SECURITY: Record<string, string> = { bank_guarantee: 'Bank guarantee', insurance_bond: 'Insurance bond', parent_guarantee: 'Parent company guarantee' };

export async function advancesOfOrder(orgId: string, poBase: string): Promise<Doc[]> {
    return (await listDocs(kindPath(orgId, 'advance'))).filter((d) => str(d.data.poBase) === poBase);
}
interface Balance { id: string; kind: 'advance' | 'credit'; data: Obj }
/** Open balances that must be used before these invoices are paid. */
export async function openBalances(orgId: string, invoices: Obj[]): Promise<Balance[]> {
    const [adv, cred] = await Promise.all([listDocs(kindPath(orgId, 'advance')), listDocs(kindPath(orgId, 'credit'))]);
    const hits: Balance[] = [];
    const fits = (d: Obj) => invoices.some((i) => str(i.vendorId) === str(d.vendorId) && str(i.currency) === str(d.currency) && str(i.legalEntityId) === str(d.legalEntityId));
    for (const d of cred) if (str(d.data.status) === 'posted' && Number(d.data.balance) > 0.005 && fits(d.data)) hits.push({ id: d.id, kind: 'credit', data: d.data });
    for (const d of adv) if (str(d.data.status) === 'paid' && Number(d.data.balance) > 0.005 && fits(d.data) && invoices.some((i) => str(i.poBase) === str(d.data.poBase))) hits.push({ id: d.id, kind: 'advance', data: d.data });
    return hits;
}
/** Sets one open balance against one posted invoice. Safe to repeat: the ledger key names both documents. */
async function applyOne(ctx: OrgContext, b: Balance, invoiceId: string): Promise<number> {
    return withLock(ctx.orgId, `ap_${invoiceId}`, () => withLock(ctx.orgId, `balance_${b.id}`, async () => {
        const [doc, inv] = await Promise.all([getDoc(kindPath(ctx.orgId, b.kind, b.id)), getDoc(invPath(ctx.orgId, invoiceId))]);
        if (!doc || !inv || !PAYABLE_INVOICE.includes(str(inv.data.status))) throw new HttpError(409, 'The invoice is not open.');
        const d = doc.data, i = inv.data;
        if (str(i.vendorId) !== str(d.vendorId) || str(i.currency) !== str(d.currency) || str(i.legalEntityId) !== str(d.legalEntityId)) throw new HttpError(409, 'The invoice is of another supplier, currency or legal entity.');
        if (b.kind === 'advance' && str(i.poBase) !== str(d.poBase)) throw new HttpError(409, 'An advance is only set against invoices of its own order.');
        const free = r2((Number(i.outstanding) || 0) - (Number(i.reserved) || 0));
        const amount = r2(Math.min(free, Number(d.balance) || 0));
        if (!(amount > 0)) return 0;
        const base = bookedPart(bookedOf(i), amount);
        const own = bookedPart({ amount: Number(d.amount) || 0, rate: Number(d.rate) || 1, settled: r2((Number(d.amount) || 0) - (Number(d.balance) || 0)), settledBase: Number(d.usedBase) || 0 }, amount);
        const fx = r2(base - own);
        const leId = str(d.legalEntityId), map = await mappingOf(ctx.orgId, leId);
        const acc = (role: string) => roleAccount(map, role, '', { event: 'SADV_CLEAR' });
        const lines: PostLine[] = [];
        // A credit note already sits on supplier payables, so only a rate difference is posted for it.
        if (b.kind === 'advance') lines.push({ side: 'D', glCode: acc('SUPPLIER_PAYABLE'), ccId: '', amount: base, docAmount: amount, description: `${b.id} set against ${invoiceId}` } as PostLine, { side: 'C', glCode: acc('SUPPLIER_ADVANCE'), ccId: '', amount: own, docAmount: amount, description: `${b.id} set against ${invoiceId}` } as PostLine);
        else if (fx) lines.push({ side: fx > 0 ? 'D' : 'C', glCode: acc('SUPPLIER_PAYABLE'), ccId: '', amount: Math.abs(fx), docAmount: 0, description: `Rate difference of ${b.id} on ${invoiceId}` } as PostLine);
        if (fx) lines.push({ side: fx > 0 ? 'C' : 'D', glCode: acc('FX_GAIN_LOSS'), ccId: str(i.varianceCc), amount: Math.abs(fx), docAmount: 0, description: `Exchange ${fx > 0 ? 'gain' : 'loss'} on ${b.id}` } as PostLine);
        let journalId = '';
        const seq = objs(d.applied).length + 1;
        if (lines.length) journalId = (await post(ctx, { leId, type: 'SADV_CLEAR', date: day(), docCurrency: str(d.currency), fxRate: Number(d.rate) || 1, lines, narrative: `${b.id} set against ${invoiceId} of ${str(d.vendorName)}`, source: { kind: 'supplier_balance', id: b.id, ref: invoiceId, route: `organization_home/fin_ap/invoices/${invoiceId}` }, trace: { invoiceId, balanceId: b.id, vendorId: str(d.vendorId) }, sourceKey: `BAL_${b.id}_${invoiceId}_${seq}`, approvalRef: b.id })).id;
        const at = nowIso(), credited = r2((Number(i.credited) || 0) + amount), outstanding = r2((Number(i.amount) || 0) - credited - (Number(i.paid) || 0));
        await writeDoc(invPath(ctx.orgId, invoiceId), { ...i, credited, settledBase: r2((Number(i.settledBase) || 0) + base), outstanding: Math.max(0, outstanding), status: outstanding <= 0.005 ? 'paid' : str(i.status), applied: [...objs(i.applied), { id: b.id, kind: b.kind, amount, at, journalId }], updatedAt: at, history: [...objs(i.history), { at, by: ctx.uid, byName: 'MEMS', action: `${b.kind === 'advance' ? 'advance' : 'credit note'} set against it`, note: `${b.id}: ${str(d.currency)} ${fmt(amount)}${journalId ? `; journal ${journalId}` : ''}` }] });
        await writeDoc(kindPath(ctx.orgId, b.kind, b.id), { ...d, balance: r2((Number(d.balance) || 0) - amount), usedBase: r2((Number(d.usedBase) || 0) + own), applied: [...objs(d.applied), { id: invoiceId, amount, at, journalId }], ...step(ctx, d, `set against ${invoiceId}`, `${str(d.currency)} ${fmt(amount)}`) });
        await record(ctx, 'org.ap.balance.apply', b.id, `${str(d.currency)} ${fmt(amount)} against ${invoiceId}${journalId ? `; journal ${journalId}` : ''}`);
        return amount;
    }));
}
/** Everything open for this supplier is set against a newly posted invoice. */
export async function applyOpenBalances(ctx: OrgContext, invoiceId: string): Promise<number> {
    let sum = 0;
    const first = await getDoc(invPath(ctx.orgId, invoiceId));
    if (!first) return 0;
    for (const b of await openBalances(ctx.orgId, [first.data])) sum = r2(sum + (await applyOne(ctx, b, invoiceId)));
    return sum;
}

/** The accounts an advance or a credit note posts to, for people to verify. */
async function accountsOf(orgId: string, leId: string, kind: 'advance' | 'credit'): Promise<PostingAccount[]> {
    const [map, chart] = await Promise.all([mappingOf(orgId, leId).catch(() => null), chartOf(orgId, leId).catch(() => null)]);
    const event = kind === 'advance' ? 'SADV_PAY' : 'AP_CREDIT';
    const row = (key: string, side: 'D' | 'C', label: string): PostingAccount => {
        let gl = '';
        try { gl = map ? roleAccount(map, key, '', { event }) : ''; } catch { gl = ''; }
        return { key, side, label, glCode: gl, glName: gl && chart ? str((chart.get(gl) as unknown as Obj | undefined)?.name) : '', costCenterId: '', costCenterCode: '', note: '' };
    };
    return kind === 'advance' ? [row('SUPPLIER_ADVANCE', 'D', 'Advance to the supplier'), row('BANK', 'C', 'Bank')] : [row('SUPPLIER_PAYABLE', 'D', 'Supplier payable reduced'), row('GRIR', 'C', 'GR/IR of the returned goods'), row('VAT_INPUT', 'C', 'Input VAT given back')];
}
/** What the supplier should credit for a return: goods and their share of the charges. */
async function expectedCredit(orgId: string, ret: Obj) {
    const po = await loadOrder(orgId, str(ret.poId));
    const d = po.data;
    const goods = r2(objs(ret.lines).reduce((s, l) => s + (Number(l.qty) || 0) * (Number(objs(d.lines).find((x) => Number(x.no) === Number(l.no))?.netUnitPrice) || 0), 0));
    const live = objs(d.charges).filter((c) => objs(d.lines).some((l) => str(l.requisitionId) === str(c.requisitionId)));
    return { po, ...expectedFor(goods, Number(d.total) || 0, chargesTotal(live), recoverableTax(live)) };
}

/** A project scope pays no more than the down payment both signed. */
const capOf = (d: Obj, max: number) => (isObj(d.agreement) ? Math.min(max, Number(o(d.agreement).advancePct) || 0) : max);
export const supplierBalanceRoutes = {
    // ===== Advances =====
    'POST /api/org/fin/ap/advances/options': [
        orgRoute('org.fin.ap.advances.options', 'PRC.advance.request', async (ctx) => {
            requireProcurement(ctx);
            const po = await openableOrder(ctx, str(ctx.body.poId));
            const rules = await rulesForLines(ctx.orgId, objs(po.data.lines));
            const total = Number(po.data.grandTotal) || Number(po.data.total) || 0;
            const taken = r2((await advancesOfOrder(ctx.orgId, baseOf(po.id))).filter((x) => ['pending_approval', 'approved', 'paid'].includes(str(x.data.status))).reduce((s, x) => s + (Number(x.data.amount) || 0), 0));
            return { poId: po.id, vendorName: str(po.data.vendorName), currency: str(po.data.currency), total, maxPct: capOf(po.data, rules.limits.maxAdvancePct), left: Math.max(0, r2((total * capOf(po.data, rules.limits.maxAdvancePct)) / 100 - taken)), scope: isObj(po.data.agreement), accepted: !!str(o(po.data.ack).at), publicEntity: rules.entities.some((e) => e.profile === 'public'), securities: Object.entries(SECURITY).map(([value, label]) => ({ value, label })) };
        }),
    ],
    'POST /api/org/fin/ap/advances/request': [
        orgRoute('org.fin.ap.advances.request', 'PRC.advance.request', async (ctx) => {
            requireProcurement(ctx);
            const reason = reasonText(ctx.body.reason, 20, 'Say why the supplier needs an advance');
            const amount = r2(Number(ctx.body.amount));
            if (!(amount > 0)) throw new HttpError(400, 'Enter the advance.');
            const secKind = str(ctx.body.securityKind), secRef = oneLine(ctx.body.securityRef, 80), secIssuer = oneLine(ctx.body.securityIssuer, 120), secExpiry = str(ctx.body.securityExpiry), secAmount = r2(Number(ctx.body.securityAmount));
            if (!SECURITY[secKind] || secRef.length < 3 || secIssuer.length < 3) throw new HttpError(400, 'Enter the security: its kind, number and who issued it.');
            if (!DATE.test(secExpiry) || secExpiry <= day()) throw new HttpError(400, 'The security must still be valid.');
            if (!(secAmount >= amount)) throw new HttpError(400, 'The security must cover the whole advance.');
            if (!ctx.body.file) throw new HttpError(400, 'Attach the security document.');
            const file = cleanFile({ ...o(ctx.body.file), kind: 'advance_security' }, ['advance_security']);
            const invRef = oneLine(ctx.body.invoiceRef, 60), invDate = str(ctx.body.invoiceDate), invFile = ctx.body.invoiceFile ? cleanFile({ ...o(ctx.body.invoiceFile), kind: 'advance_invoice' }, ['advance_invoice']) : null;
            const po = await openableOrder(ctx, str(ctx.body.poId));
            return withLock(ctx.orgId, `advance_${baseOf(po.id)}`, async () => {
                const d = po.data;
                if (!['open', 'sent'].includes(str(d.status)) || !str(d.approvedAt)) throw new HttpError(409, 'An advance is for an approved order that has not been delivered yet.');
                if (str(o(d.emergency).id)) throw new HttpError(409, 'An emergency purchase is not paid before it is ratified, so it takes no advance.');
                const rules = await rulesForLines(ctx.orgId, objs(d.lines));
                if (rules.locked) throw new HttpError(409, rules.locked);
                if (rules.entities.some((e) => e.profile === 'public') && ctx.body.exceptional !== true) throw new HttpError(400, 'A public entity pays an advance only in an exceptional case. Confirm that this is one and explain it.');
                const total = Number(d.grandTotal) || Number(d.total) || 0;
                const taken = r2((await advancesOfOrder(ctx.orgId, baseOf(po.id))).filter((x) => ['pending_approval', 'approved', 'paid'].includes(str(x.data.status))).reduce((s, x) => s + (Number(x.data.amount) || 0), 0));
                const most = capOf(d, rules.limits.maxAdvancePct), cap = r2((total * most) / 100);
                if (isObj(d.agreement)) {
                    if (!str(o(d.ack).at)) throw new HttpError(409, 'The supplier accepts the order before a down payment is asked.');
                    if (secKind !== 'bank_guarantee') throw new HttpError(400, 'A project scope takes a bank guarantee for the down payment.');
                    if (invRef.length < 2 || !DATE.test(invDate) || invDate > day() || !invFile) throw new HttpError(400, "Enter the number and date of the supplier's advance invoice and attach it.");
                }
                if (r2(taken + amount) > cap + 0.005) throw new HttpError(409, `Advances on this order stay within ${most}% (${str(d.currency)} ${fmt(cap)}). ${fmt(Math.max(0, r2(cap - taken)))} is left.`);
                const units = await unitsOf(ctx.orgId);
                const les = Array.from(new Set(objs(d.lines).map((l) => leOf(units, ccOf(l))?.id ?? '').filter(Boolean)));
                if (les.length !== 1) throw new HttpError(409, 'An advance needs an order of one legal entity.');
                const base = await toOrgCurrency(ctx, amount, str(d.currency));
                const approval = await startApproval(ctx, base, les[0]);
                const files = await storeFiles(ctx, po.id, invFile ? [file, invFile] : [file], secRef);
                const id = await saveNew(ctx, 'advance', {
                    status: 'pending_approval', approval, title: `Advance on ${po.id}`, poId: po.id, poBase: baseOf(po.id), vendorId: str(d.vendorId), vendorName: str(d.vendorName), currency: str(d.currency), amount, amountBase: base, legalEntityId: les[0], reason, files, balance: 0, usedBase: 0, applied: [],
                    security: { kind: secKind, ref: secRef, issuer: secIssuer, expiry: secExpiry, amount: secAmount }, invoice: invRef ? { ref: invRef, date: invDate } : null, conflictUids: [ownerOf(d)],
                    facts: [{ label: 'Order value', value: `${str(d.currency)} ${fmt(total)}` }, { label: 'Share of the order', value: `${Math.round((amount / total) * 1000) / 10}% (limit ${most}%)` }, ...(invRef ? [{ label: 'Advance invoice', value: `${invRef}, ${invDate}` }] : []), { label: 'Security', value: `${SECURITY[secKind]} ${secRef}, ${secIssuer}` }, { label: 'Security covers', value: `${str(d.currency)} ${fmt(secAmount)} until ${secExpiry}` }],
                }, `${str(d.vendorName)} ${str(d.currency)} ${fmt(amount)} on ${po.id}. ${reason}`);
                return { ok: true, id };
            });
        }),
    ],
    'POST /api/org/fin/ap/advances/decide': [
        orgRoute('org.fin.ap.advances.decide', 'FIN.advance.approve', async (ctx) => {
            const id = str(ctx.body.id);
            const doc = await loadKind(ctx, 'advance', id);
            if (str(ctx.body.action) === 'approve' && str(o(doc.data.security).expiry) <= day()) throw new HttpError(409, 'The security has expired. Reject this advance.');
            return decide(ctx, kindPath(ctx.orgId, 'advance', id), 'FIN.advance.approve', async () => ({ status: 'approved', approvedAt: nowIso() }), async () => ({}), 'Supplier advance');
        }),
    ],
    'POST /api/org/fin/ap/advances/pay': [
        orgRoute('org.fin.ap.advances.pay', 'FIN.ap.pay', async (ctx) => {
            const id = str(ctx.body.id), method = str(ctx.body.method), reference = oneLine(ctx.body.reference, 60);
            if (!PAY_METHODS[method] || reference.length < 3) throw new HttpError(400, 'Choose how it is paid and enter the bank reference.');
            return withLock(ctx.orgId, `balance_${id}`, async () => {
                const doc = await loadKind(ctx, 'advance', id);
                const d = doc.data, leId = str(d.legalEntityId);
                testMark(ctx, false, d, (await loadOrder(ctx.orgId, str(d.poId))).data);
                if (str(d.status) !== 'approved') throw new HttpError(409, 'Only an approved advance is paid.');
                if (!(await leAllowed(ctx, 'FIN.ap.pay', leId))) throw new HttpError(403, 'You do not prepare payments for this legal entity.');
                const involved = [str(d.createdBy), ...objs(o(d.approval).steps).map((s) => str(s.by))];
                if (involved.includes(ctx.uid) && !bypass(ctx, 'ap.advance_independence')) throw new HttpError(403, 'You asked for or approved this advance, so someone else must pay it.');
                const [vendor, po] = await Promise.all([getDoc(`${vendorsPath(ctx.orgId)}/${str(d.vendorId)}`), loadOrder(ctx.orgId, str(d.poId))]);
                if (!vendor || str(vendor.data.status) !== 'approved' || !bankVerified(vendor.data)) throw new HttpError(409, 'The supplier must be approved and its bank details verified before anything is paid.');
                await needClear(ctx.orgId, vendor);
                if ([ctx.uid, ...involved].some((u) => u && bankHands(vendor.data).includes(u)) && !bypass(ctx, 'ap.payment_bank_independence')) throw new HttpError(403, "Someone who asked for, approved or pays this advance changed or verified the supplier's bank details. Another person must do that step.");
                if (str(o(d.security).expiry) <= day()) throw new HttpError(409, 'The security has expired, so the advance cannot be paid.');
                if (!['open', 'sent', 'partial'].includes(str(po.data.status))) throw new HttpError(409, `The order is ${str(po.data.status)}, so the advance is not paid.`);
                if ((await financeState(ctx.orgId, leId)) !== 'live') throw new HttpError(409, 'Finance is not live for this legal entity, so an advance cannot be paid from MEMS.');
                await requirePostingVerified(ctx.body, await accountsOf(ctx.orgId, leId, 'advance'), 'advance');
                const entity = await entityOf(ctx.orgId, leId), rate = await fxRate(str(d.currency), entity.functionalCurrency || str(d.currency));
                const map = await mappingOf(ctx.orgId, leId), amount = Number(d.amount) || 0, value = r2(amount * rate);
                const line = (side: 'D' | 'C', role: string, text: string) => ({ side, glCode: roleAccount(map, role, '', { event: 'SADV_PAY' }), ccId: '', amount: value, docAmount: amount, description: text }) as PostLine;
                const posted = await post(ctx, { leId, type: 'SADV_PAY', date: day(), docCurrency: str(d.currency), fxRate: rate, lines: [line('D', 'SUPPLIER_ADVANCE', `Advance ${id} on ${str(d.poId)}`), line('C', 'BANK', `Paid from bank ${id}`)], narrative: `Advance ${id} to ${str(d.vendorName)} on ${str(d.poId)} (${PAY_METHODS[method]} ${reference})`, source: { kind: 'supplier_advance', id, ref: reference, route: `organization_home/fin_advances/${id}` }, trace: { poId: str(d.poId), advanceId: id, vendorId: str(d.vendorId) }, sourceKey: `SADV_${id}`, approvalRef: id });
                await writeDoc(kindPath(ctx.orgId, 'advance', id), { ...d, status: 'paid', balance: amount, rate, method, reference, paidBy: ctx.uid, paidAt: nowIso(), journals: [posted.id], ...step(ctx, d, 'paid', `${PAY_METHODS[method]} ${reference}; journal ${posted.id}`) });
                await record(ctx, 'org.ap.advance.pay', id, `${str(d.currency)} ${fmt(amount)}; journal ${posted.id}`);
                return { ok: true, id, status: 'paid', journalId: posted.id };
            });
        }),
    ],
    'POST /api/org/fin/ap/balances/accounts': [
        orgRoute('org.fin.ap.balances.accounts', 'FIN.ap.view', async (ctx) => {
            const kind = str(ctx.body.kind) === 'credit' ? 'credit' : 'advance';
            const doc = await loadKind(ctx, kind === 'credit' ? (str(ctx.body.id).startsWith('RTV_') ? 'return' : 'credit') : 'advance', str(ctx.body.id));
            if (!(await leAllowed(ctx, 'FIN.ap.view', str(doc.data.legalEntityId)))) throw new HttpError(404, 'Record not found.');
            const expected = str(ctx.body.id).startsWith('RTV_') ? await expectedCredit(ctx.orgId, doc.data) : null;
            return { accounts: await accountsOf(ctx.orgId, str(doc.data.legalEntityId), kind), expected: expected ? { total: expected.total, tax: expected.tax, currency: str(doc.data.currency) } : null, methods: Object.entries(PAY_METHODS).map(([value, label]) => ({ value, label })) };
        }),
    ],
    'POST /api/org/fin/ap/balances/apply': [
        orgRoute('org.fin.ap.balances.apply', 'FIN.ap.pay', async (ctx) => {
            const id = str(ctx.body.id), kind = id.startsWith('ADV_') ? 'advance' as const : 'credit' as const;
            const doc = await loadKind(ctx, kind, id);
            if (!(await leAllowed(ctx, 'FIN.ap.pay', str(doc.data.legalEntityId)))) throw new HttpError(403, 'You do not prepare payments for this legal entity.');
            const invoices = (await listDocs(`organizations/${ctx.orgId}/ap_invoices`)).filter((x) => PAYABLE_INVOICE.includes(str(x.data.status)) && str(x.data.vendorId) === str(doc.data.vendorId) && str(x.data.currency) === str(doc.data.currency) && str(x.data.legalEntityId) === str(doc.data.legalEntityId) && (kind === 'credit' || str(x.data.poBase) === str(doc.data.poBase))).sort((a, b) => a.id.localeCompare(b.id));
            if (!invoices.length) throw new HttpError(409, 'There is no open invoice of this supplier to set it against yet.');
            let sum = 0;
            for (const i of invoices) sum = r2(sum + (await applyOne(ctx, { id, kind, data: doc.data }, i.id)));
            if (!(sum > 0)) throw new HttpError(409, 'The open invoices are already reserved by payments in approval.');
            return { ok: true, id, applied: sum };
        }),
    ],

    // ===== Credit notes =====
    'POST /api/org/fin/ap/credits/create': [
        orgRoute('org.fin.ap.credits.create', 'FIN.ap.capture', async (ctx) => {
            const number = oneLine(ctx.body.number, 40), date = str(ctx.body.date), amount = r2(Number(ctx.body.amount)), tax = r2(Number(ctx.body.taxAmount ?? 0));
            if (number.length < 2 || !DATE.test(date) || date > day()) throw new HttpError(400, "Enter the supplier's credit note number and date.");
            if (!(amount > 0) || !(tax >= 0) || tax >= amount) throw new HttpError(400, 'Enter the credit including tax, and the tax in it.');
            if (!ctx.body.file) throw new HttpError(400, 'Attach the credit note.');
            const file = cleanFile({ ...o(ctx.body.file), kind: 'credit_note' }, ['credit_note']);
            const retId = str(ctx.body.returnId);
            return withLock(ctx.orgId, `credit_${retId}`, async () => {
                const ret = await loadKind(ctx, 'return', retId);
                const r = ret.data, leId = str(r.legalEntityId);
                if (str(r.status) !== 'returned' || !str(r.invoiceId)) throw new HttpError(409, 'A credit note belongs to an approved return of invoiced goods.');
                if (str(r.creditId)) throw new HttpError(409, `${str(r.creditId)} already credits this return.`);
                if (!(await leAllowed(ctx, 'FIN.ap.capture', leId))) throw new HttpError(403, 'You do not capture invoices for this legal entity.');
                if ((await listDocs(kindPath(ctx.orgId, 'credit'))).some((x) => str(x.data.vendorId) === str(r.vendorId) && str(x.data.status) !== 'rejected' && str(x.data.number).toLowerCase() === number.toLowerCase())) throw new HttpError(409, 'This credit note number is already recorded for this supplier.');
                const inv = await getDoc(invPath(ctx.orgId, str(r.invoiceId)));
                if (!inv) throw new HttpError(409, 'The invoice of the returned goods was not found.');
                const exp = await expectedCredit(ctx.orgId, r);
                const v = variancePct(amount, exp.total), rules = await rulesForLines(ctx.orgId, objs(exp.po.data.lines));
                const reason = cleanText(ctx.body.varianceReason).slice(0, 300);
                if (Math.abs(v) > rules.limits.maxTolerancePct) throw new HttpError(409, `The credit differs from the ${str(r.currency)} ${fmt(exp.total)} expected by ${v}%. Beyond ${rules.limits.maxTolerancePct}% ask the supplier for a corrected credit note.`);
                if (Math.abs(v) > 0.05 && reason.length < 20) throw new HttpError(400, `The credit differs from the ${str(r.currency)} ${fmt(exp.total)} expected. Give the reason (at least 20 characters).`);
                await requirePostingVerified(ctx.body, await accountsOf(ctx.orgId, leId, 'credit'), 'credit note');
                const base = await toOrgCurrency(ctx, amount, str(r.currency)), approval = await startApproval(ctx, base, leId);
                const files = await storeFiles(ctx, str(r.poId), [file], number);
                const units = await unitsOf(ctx.orgId), dv = objs(exp.po.data.deliveries).find((x) => str(x.id) === str(r.deliveryId)) ?? {};
                const { posted, rates } = await postedOf(ctx.orgId, exp.po.data, dv, units);
                const grir = new Map<string, number>(), docs = new Map<string, number>();
                for (const l of objs(r.lines)) {
                    const p = posted.find((x) => x.no === Number(l.no));
                    if (!p) continue;
                    const doc = postedShare(p, Number(l.qty) || 0);
                    grir.set(p.costCenterId, r2((grir.get(p.costCenterId) ?? 0) + r2(doc * (rates[p.leId] || 1))));
                    docs.set(p.costCenterId, r2((docs.get(p.costCenterId) ?? 0) + doc));
                }
                const id = await saveNew(ctx, 'credit', {
                    status: 'pending_approval', approval, title: `Credit note ${number} for ${retId}`, number, date, returnId: retId, invoiceId: str(r.invoiceId), poId: str(r.poId), vendorId: str(r.vendorId), vendorName: str(r.vendorName), currency: str(r.currency), amount, taxAmount: tax, amountBase: base, legalEntityId: leId, rate: Number(inv.data.postedRate) || 1, varianceCc: str(inv.data.varianceCc), reason, files, balance: 0, usedBase: 0, applied: [], grir: Array.from(grir, ([ccId, value]) => ({ ccId, amount: value, docAmount: docs.get(ccId) ?? 0 })), lines: objs(r.lines), expected: { total: exp.total, tax: exp.tax },
                    conflictUids: [str(r.createdBy)], facts: [{ label: 'Return', value: retId }, { label: 'Invoice', value: str(r.invoiceId) }, { label: 'Expected', value: `${str(r.currency)} ${fmt(exp.total)} (${v}% difference)` }, { label: 'Tax in it', value: `${str(r.currency)} ${fmt(tax)}` }],
                }, `${number} ${str(r.currency)} ${fmt(amount)} for ${retId} (${recNoOf(dv)})`);
                await writeDoc(kindPath(ctx.orgId, 'return', retId), { ...r, creditId: id, ...step(ctx, r, 'credit note recorded', id) });
                return { ok: true, id };
            });
        }),
    ],
    'POST /api/org/fin/ap/credits/decide': [
        orgRoute('org.fin.ap.credits.decide', 'FIN.ap.approve', async (ctx) => {
            const id = str(ctx.body.id);
            const doc = await loadKind(ctx, 'credit', id);
            if (str(ctx.body.action) === 'approve') await requirePostingVerified(ctx.body, await accountsOf(ctx.orgId, str(doc.data.legalEntityId), 'credit'), 'credit note');
            const out = await decide(ctx, kindPath(ctx.orgId, 'credit', id), 'FIN.ap.approve', async (d) => {
                const leId = str(d.legalEntityId), map = await mappingOf(ctx.orgId, leId), rate = Number(d.rate) || 1, amount = Number(d.amount) || 0;
                const acc = (role: string) => roleAccount(map, role, '', { event: 'AP_CREDIT' });
                const total = r2(amount * rate), vat = r2((Number(d.taxAmount) || 0) * rate);
                const lines: PostLine[] = [{ side: 'D', glCode: acc('SUPPLIER_PAYABLE'), ccId: '', amount: total, docAmount: amount, description: `Credit note ${str(d.number)} (${id})` } as PostLine];
                let grir = 0;
                for (const g of objs(d.grir)) if (Number(g.amount) > 0) { lines.push({ side: 'C', glCode: acc('GRIR'), ccId: str(g.ccId), amount: Number(g.amount), docAmount: Number(g.docAmount) || 0, description: `Returned goods credited by ${id}` } as PostLine); grir = r2(grir + Number(g.amount)); }
                if (vat > 0) lines.push({ side: 'C', glCode: acc('VAT_INPUT'), ccId: '', amount: vat, docAmount: Number(d.taxAmount) || 0, description: `Input VAT given back on ${id}` } as PostLine);
                const diff = r2(total - vat - grir);
                if (diff) lines.push({ side: diff > 0 ? 'C' : 'D', glCode: acc('PRICE_VARIANCE'), ccId: str(d.varianceCc), amount: Math.abs(diff), docAmount: r2(Math.abs(diff) / rate), description: `Difference on credit note ${id}` } as PostLine);
                const posted = await post(ctx, { leId, type: 'AP_CREDIT', date: day(), docCurrency: str(d.currency), fxRate: rate, lines, narrative: `Credit note ${str(d.number)} of ${str(d.vendorName)} for ${str(d.returnId)}`, source: { kind: 'supplier_credit', id, ref: str(d.number), route: `organization_home/fin_advances/${id}` }, trace: { creditId: id, returnId: str(d.returnId), invoiceId: str(d.invoiceId), poId: str(d.poId), vendorId: str(d.vendorId) }, sourceKey: `SCN_${id}`, approvalRef: id });
                // The returned quantity no longer counts as invoiced, so a replacement can be invoiced.
                await invoiceLock(ctx.orgId, str(d.invoiceId), async () => {
                    const inv = await getDoc(invPath(ctx.orgId, str(d.invoiceId)));
                    if (inv) await writeDoc(invPath(ctx.orgId, inv.id), { ...inv.data, returnedLines: [...objs(inv.data.returnedLines), ...objs(d.lines).map((l) => ({ no: Number(l.no), qty: Number(l.qty) || 0, creditId: id }))], updatedAt: nowIso() });
                });
                return { status: 'posted', balance: amount, journals: [posted.id], postedAt: nowIso() };
            }, async () => ({}), 'Supplier credit');
            const after = await loadKind(ctx, 'credit', id);
            if (str(after.data.status) === 'posted') {
                // First against its own invoice; anything left waits for the supplier's next invoice.
                try { await applyOne(ctx, { id, kind: 'credit', data: after.data }, str(after.data.invoiceId)); } catch (e) { if (!(e instanceof HttpError)) throw e; }
            } else if (str(after.data.status) === 'rejected') {
                const ret = await getDoc(kindPath(ctx.orgId, 'return', str(after.data.returnId)));
                if (ret) await writeDoc(kindPath(ctx.orgId, 'return', ret.id), { ...ret.data, creditId: '', ...step(ctx, ret.data, 'credit note rejected', id) });
            }
            return out;
        }),
    ],
};
