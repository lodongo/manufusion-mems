import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { nextOrgCounter } from './positions';
import { onRecord } from './recordLock';
import { can, requireProcurement } from './procurementSetup';
import { bypass } from './testModeCore';
import { isTest, testMark } from './testRecords';
import { metaList, vendorsPath } from './vendors';
import { cleanFile, storeFiles } from './poFinance';
import { goodDay, readTerms, type Terms } from '../src/shared/serviceRates';

// ---------------------------------------------------------------------------
// Service terms agreed with a supplier: rate card, overtime rules, service levels and payment terms.
//
//   organizations/{org}/service_terms/STM_########     draft, pending_approval, returned, approved, ended
//
// One person prepares them from the signed agreement, another approves them. Approved terms never change: new rates are
// new terms. A service order freezes the terms it was approved with, so a later rate never reaches an earlier order.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
export const o = (v: unknown): Obj => (isObj(v) ? v : {});
export const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
export const TERMS_ID = /^STM_\d{8}$/;
export const termsPath = (orgId: string) => `organizations/${orgId}/service_terms`;
const today = () => nowIso().slice(0, 10);
const line = (v: unknown, max: number) => str(v).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const nameOf = (ctx: OrgContext) => [str(ctx.me.data.firstName), str(ctx.me.data.lastName)].filter(Boolean).join(' ') || str(ctx.me.data.email);
const reasonOf = (b: Obj) => { const r = line(b.reason, 400); if (r.length < 10) throw new HttpError(400, 'Give a reason of at least 10 characters.'); return r; };
const SEES = ['PRC.vendors.sla', 'PRC.terms.approve', 'PRC.po.view', 'PRC.po.manage', 'PRC.po.approve'];
export const seesTerms = (ctx: OrgContext) => SEES.some((p) => can(ctx, p));
/** Approved and inside its dates. */
export const inForce = (d: Obj, day = today()) => str(d.status) === 'approved' && str(d.validFrom) <= day && str(d.validTo) >= day;
const stateOf = (d: Obj) => (str(d.status) !== 'approved' ? str(d.status) : str(d.validTo) < today() ? 'expired' : str(d.validFrom) > today() ? 'upcoming' : 'active');
const LABEL: Record<string, string> = { draft: 'Draft', pending_approval: 'Waits for approval', returned: 'Returned', active: 'In force', upcoming: 'Starts later', expired: 'Expired', ended: 'Ended' };
const touched = (d: Obj) => [str(d.createdBy), ...(Array.isArray(d.editors) ? d.editors.map(str) : [])];
export function termsCan(ctx: OrgContext, d: Obj) {
    const s = str(d.status), manage = can(ctx, 'PRC.vendors.sla'), mine = touched(d).includes(ctx.uid);
    return { edit: manage && ['draft', 'returned'].includes(s), submit: manage && ['draft', 'returned'].includes(s), decide: s === 'pending_approval' && can(ctx, 'PRC.terms.approve') && (!mine || ctx.testMode === true), why: s === 'pending_approval' && can(ctx, 'PRC.terms.approve') && mine ? 'You prepared these terms, so someone else must approve them.' : '', end: s === 'approved' && can(ctx, 'PRC.terms.approve') && stateOf(d) !== 'expired', renew: s === 'approved' && manage };
}
async function load(ctx: OrgContext, id: string): Promise<Doc> {
    requireProcurement(ctx);
    const doc = TERMS_ID.test(id) ? await getDoc(`${termsPath(ctx.orgId)}/${id}`) : null;
    if (!doc || !seesTerms(ctx)) throw new HttpError(404, 'Service terms not found.');
    return doc;
}
async function change(ctx: OrgContext, id: string, action: string, run: (d: Obj) => Promise<{ patch: Obj; event: string; note?: string }>) {
    await load(ctx, id);
    return onRecord(`organizations/${ctx.orgId}/service_locks/${id}`, ctx.uid, 'These terms', async () => {
        const doc = (await getDoc(`${termsPath(ctx.orgId)}/${id}`))!, d = doc.data, c = await run(d), at = nowIso();
        const next: Obj = { ...d, ...c.patch, ...testMark(ctx, false, d), updatedAt: at, version: (Number(d.version) || 1) + 1, history: [...objs(d.history), { at, by: ctx.uid, byName: nameOf(ctx), action: c.event, note: (c.note ?? '').slice(0, 380) }] };
        if (!(await writeDoc(`${termsPath(ctx.orgId)}/${id}`, next as Doc['data'], { updateTime: doc.updateTime }))) throw new HttpError(409, 'Someone else just changed these terms. Load them again.');
        await record(ctx, `org.procurement.terms.${action}`, id, `${str(d.vendorName)}: ${c.event}${c.note ? `. ${c.note}` : ''}`.slice(0, 400));
        return { ok: true, id, status: str(next.status) };
    });
}
/** The approved terms of a supplier that cover a category today, newest first. */
export async function termsFor(orgId: string, vendorId: string, categories: string[], currency: string, day = today()): Promise<Doc[]> {
    return (await listDocs(termsPath(orgId))).filter((x) => str(x.data.vendorId) === vendorId && inForce(x.data, day) && str(o(x.data.terms).currency) === currency && (() => { const k = Array.isArray(x.data.categoryKeys) ? x.data.categoryKeys.map(str) : []; return !k.length || categories.every((c) => k.includes(`service|${c}`)); })()).sort((a, b) => str(b.data.validFrom).localeCompare(str(a.data.validFrom)));
}
/** How each rate moved against the terms these replace. */
function moves(now: Terms, before: Terms | null) {
    if (!before || before.currency !== now.currency) return [];
    return now.rates.map((r) => { const was = before.rates.find((x) => x.unit === r.unit && x.name.toLowerCase() === r.name.toLowerCase()); return { name: r.name, was: was?.normal ?? null, now: r.normal, pct: was ? Math.round(((r.normal - was.normal) / was.normal) * 1000) / 10 : null }; });
}
const row = (x: Doc, ctx: OrgContext) => { const d = x.data, t = o(d.terms) as unknown as Terms, s = stateOf(d); return { id: x.id, title: str(d.title), vendorId: str(d.vendorId), vendorName: str(d.vendorName), ref: str(d.ref), state: s, stateLabel: LABEL[s] ?? s, validFrom: str(d.validFrom), validTo: str(d.validTo), currency: t.currency, rates: t.rates.length, levels: t.levels.length, test: isTest(d), canDecide: termsCan(ctx, d).decide }; };

export const serviceTermRoutes = {
    'POST /api/org/procurement/terms/list': [
        orgRoute('org.procurement.terms.list', 'PRC.case.view', async (ctx) => {
            requireProcurement(ctx);
            if (!seesTerms(ctx)) return { rows: [], allowed: false, can: { create: false } };
            const vendorId = str(ctx.body.vendorId), docs = (await listDocs(termsPath(ctx.orgId))).filter((x) => !vendorId || str(x.data.vendorId) === vendorId);
            return { rows: docs.map((x) => row(x, ctx)).sort((a, b) => b.id.localeCompare(a.id)), allowed: true, can: { create: can(ctx, 'PRC.vendors.sla') } };
        }),
    ],
    'POST /api/org/procurement/terms/options': [
        orgRoute('org.procurement.terms.options', 'PRC.vendors.sla', async (ctx) => {
            requireProcurement(ctx);
            const [vendors, payment, cur] = await Promise.all([listDocs(vendorsPath(ctx.orgId)), metaList('vendorPaymentTerms'), getDoc('reference/currencies')]);
            return {
                currency: str(ctx.org.data.currencyCode), currencies: objs(cur?.data.items).filter((c) => c.enabled !== false).map((c) => str(c.code)), paymentTerms: payment.map((p) => ({ code: p.code, label: p.label })),
                vendors: vendors.filter((v) => str(v.data.status) === 'approved' && objs(v.data.scopes).some((s) => str(s.kind) === 'service')).map((v) => ({ id: v.id, name: str(v.data.legalName), currency: str(v.data.currencyCode), paymentTermsCode: str(v.data.paymentTermsCode), categories: Array.from(new Map(objs(v.data.scopes).filter((s) => str(s.kind) === 'service').map((s) => [`service|${str(s.categoryCode)}`, str(s.categoryName)])).entries()).map(([key, label]) => ({ key, label })) })),
            };
        }),
    ],
    'POST /api/org/procurement/terms/get': [
        orgRoute('org.procurement.terms.get', 'PRC.case.view', async (ctx) => {
            const doc = await load(ctx, str(ctx.body.id)), d = doc.data, prev = TERMS_ID.test(str(d.replaces)) ? await getDoc(`${termsPath(ctx.orgId)}/${str(d.replaces)}`) : null;
            await record(ctx, 'org.procurement.terms.view', doc.id, str(d.vendorName));
            return { ...row(doc, ctx), terms: d.terms, categoryKeys: d.categoryKeys ?? [], paymentTermsCode: str(d.paymentTermsCode), paymentTermsLabel: str(d.paymentTermsLabel), notes: str(d.notes), files: objs(d.files), replaces: str(d.replaces), moves: moves(d.terms as unknown as Terms, prev ? (prev.data.terms as unknown as Terms) : null), returnReason: str(d.status) === 'returned' ? str(d.returnReason) : '', endReason: str(d.endReason), preparedBy: str(d.createdByName), approvedByName: str(d.approvedByName), approvedAt: str(d.approvedAt), history: objs(d.history), can: termsCan(ctx, d) };
        }),
    ],
    // Creates a draft or saves one. `replaces` starts new terms from approved ones.
    'POST /api/org/procurement/terms/save': [
        orgRoute('org.procurement.terms.save', 'PRC.vendors.sla', async (ctx) => {
            requireProcurement(ctx);
            const b = ctx.body, title = line(b.title, 120), validFrom = str(b.validFrom), validTo = str(b.validTo);
            if (title.length < 3) throw new HttpError(400, 'Give the terms a title (at least 3 characters).');
            if (!goodDay(validFrom) || !goodDay(validTo) || validTo < validFrom || validTo < today()) throw new HttpError(400, 'Enter a start date and a later end date that has not passed.');
            if (Date.parse(validTo) - Date.parse(validFrom) > 5 * 366 * 86_400_000) throw new HttpError(400, 'Terms run for at most five years.');
            let terms: Terms;
            try { terms = readTerms(o(b.terms)); } catch (e) { throw new HttpError(400, e instanceof Error ? e.message : 'Check the terms.'); }
            const vendor = await getDoc(`${vendorsPath(ctx.orgId)}/${str(b.vendorId)}`);
            if (!vendor || str(vendor.data.status) !== 'approved') throw new HttpError(409, 'Terms are agreed with an approved supplier.');
            const scopes = new Set(objs(vendor.data.scopes).filter((s) => str(s.kind) === 'service').map((s) => `service|${str(s.categoryCode)}`)), keys = Array.from(new Set((Array.isArray(b.categoryKeys) ? b.categoryKeys : []).map(str)));
            if (!scopes.size) throw new HttpError(409, 'This supplier is not approved for services.');
            if (keys.some((k) => !scopes.has(k))) throw new HttpError(400, 'Choose only services the supplier is approved for.');
            const pay = (await metaList('vendorPaymentTerms')).find((p) => p.code === str(b.paymentTermsCode));
            if (!pay) throw new HttpError(400, 'Choose the payment terms.');
            const id = str(b.id), files = b.file ? [cleanFile({ ...o(b.file), kind: 'service_terms' }, ['service_terms'])] : [];
            const patch: Obj = { title, ref: line(b.ref, 60), validFrom, validTo, terms, categoryKeys: keys, paymentTermsCode: pay.code, paymentTermsLabel: pay.label, notes: line(b.notes, 600) };
            if (id) return change(ctx, id, 'save', async (d) => {
                if (!termsCan(ctx, d).edit) throw new HttpError(409, 'These terms can no longer be changed.');
                if (str(d.vendorId) !== vendor.id) throw new HttpError(400, 'The supplier of existing terms does not change.');
                const stored = files.length ? await storeFiles(ctx, id, files, id) : [];
                return { patch: { ...patch, editors: Array.from(new Set([...touched(d), ctx.uid])).filter(Boolean), ...(stored.length ? { files: stored } : {}) }, event: 'changed' };
            });
            const replaces = str(b.replaces), old = replaces ? await load(ctx, replaces) : null;
            if (old && (str(old.data.status) !== 'approved' || str(old.data.vendorId) !== vendor.id)) throw new HttpError(409, 'New terms can only follow approved terms of the same supplier.');
            const newId = `STM_${String(await nextOrgCounter(ctx.orgId, 'stmDocSeq')).padStart(8, '0')}`, at = nowIso(), stored = files.length ? await storeFiles(ctx, newId, files, newId) : [];
            if (!(await writeDoc(`${termsPath(ctx.orgId)}/${newId}`, { id: newId, vendorId: vendor.id, vendorName: str(vendor.data.legalName), status: 'draft', replaces, ...patch, files: stored, ...testMark(ctx, true, vendor.data), createdBy: ctx.uid, createdByName: nameOf(ctx), editors: [ctx.uid], createdAt: at, updatedAt: at, version: 1, history: [{ at, by: ctx.uid, byName: nameOf(ctx), action: 'prepared', note: title }] } as Doc['data'], { exists: false }))) throw new HttpError(409, 'Try again in a moment.');
            await record(ctx, 'org.procurement.terms.create', newId, `${str(vendor.data.legalName)}: ${title}`);
            return { ok: true, id: newId, status: 'draft' };
        }),
    ],
    'POST /api/org/procurement/terms/submit': [
        orgRoute('org.procurement.terms.submit', 'PRC.vendors.sla', async (ctx) => {
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that the rates and times equal the signed agreement.');
            return change(ctx, str(ctx.body.id), 'submit', async (d) => {
                if (!termsCan(ctx, d).submit) throw new HttpError(409, 'These terms cannot be sent for approval now.');
                if (!objs(d.files).length) throw new HttpError(400, 'Attach the signed agreement.');
                return { patch: { status: 'pending_approval', submittedAt: nowIso(), submittedBy: ctx.uid, returnReason: '', editors: Array.from(new Set([...touched(d), ctx.uid])).filter(Boolean) }, event: 'sent for approval' };
            });
        }),
    ],
    'POST /api/org/procurement/terms/decide': [
        orgRoute('org.procurement.terms.decide', 'PRC.terms.approve', async (ctx) => {
            const action = str(ctx.body.action);
            if (!['approve', 'return'].includes(action)) throw new HttpError(400, 'Approve or return.');
            const reason = action === 'return' ? reasonOf(ctx.body) : line(ctx.body.reason, 400);
            if (action === 'approve' && ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you compared the terms with the signed agreement.');
            return change(ctx, str(ctx.body.id), action, async (d) => {
                if (str(d.status) !== 'pending_approval') throw new HttpError(409, 'These terms are not waiting for approval.');
                if (touched(d).includes(ctx.uid) && !bypass(ctx, 'prc.terms.independence')) throw new HttpError(403, 'You prepared these terms, so someone else must approve them.');
                if (action === 'return') return { patch: { status: 'returned', returnReason: reason }, event: 'returned', note: reason };
                const v = await getDoc(`${vendorsPath(ctx.orgId)}/${str(d.vendorId)}`);
                if (str(v?.data.status) !== 'approved') throw new HttpError(409, 'The supplier is not approved any more.');
                return { patch: { status: 'approved', approvedAt: nowIso(), approvedBy: ctx.uid, approvedByName: nameOf(ctx) }, event: 'approved', note: reason };
            });
        }),
    ],
    'POST /api/org/procurement/terms/end': [
        orgRoute('org.procurement.terms.end', 'PRC.terms.approve', async (ctx) => {
            const reason = reasonOf(ctx.body);
            return change(ctx, str(ctx.body.id), 'end', async (d) => {
                if (!termsCan(ctx, d).end) throw new HttpError(409, 'Only terms in force can be ended.');
                return { patch: { status: 'ended', endedAt: nowIso(), endReason: reason }, event: 'ended', note: reason };
            });
        }),
    ],
    'POST /api/org/procurement/terms/file': [
        orgRoute('org.procurement.terms.file', 'PRC.case.view', async (ctx) => {
            const doc = await load(ctx, str(ctx.body.id)), f = objs(doc.data.files).find((x) => str(x.id) === str(ctx.body.fileId)), file = f ? await getDoc(`organizations/${ctx.orgId}/procurement_files/${str(f.id)}`) : null;
            if (!file) throw new HttpError(404, 'File not found.');
            await record(ctx, 'org.procurement.terms.file', doc.id, str(file.data.name));
            return { name: str(file.data.name), type: str(file.data.type), data: str(file.data.data) };
        }),
    ],
};
