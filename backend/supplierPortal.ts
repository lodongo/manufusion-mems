import { supplierTask } from './sourcing';
import { HttpError, deleteDoc, getDoc, isObj, listDocs, nowIso, rateLimit, str, writeDoc, type Doc, type RequestMeta } from './core';
import { orgRoute, publicRoute, type OrgContext } from './guards';
import { audit } from './audit';
import { record } from './org';
import { can, requireProcurement } from './procurementSetup';
import { issueCode, maskEmail, needSession, newToken, openSession, publicBase, sha } from './supplierAccess';
import { sendSupplierEmail } from './supplierQuote';
import { PO_STATUS, baseOf, casesPath, esc, mailerReady, ordersPath, verOf } from './purchaseOrders';
import { closingPassed } from './quotations';
import { conductPath, signedNow } from './supplierConduct';
import { portalId, portalOf } from './publicTenders';
import { vendorsPath } from './vendors';
import { jobsPath, sheetsPath, JOB_STATUS, SHEET_STATUS } from './serviceOrders';
import { booksOf, measuresOf, noMeasures, rulesOf } from './vendorPerformance';
import { isTest } from './testRecords';
import { INVOICE_STATUS } from './apCore';
import { scoreOf } from '../src/shared/supplierScore';

// ---------------------------------------------------------------------------
// The supplier portal: one sign-in for everything a supplier does with this organization, and only with this one.
//
//   organizations/{org}/supplier_access/{id}   a person the organization lets in for one supplier
//   supplier_portal_logins/{id}                the one-time code and the session of that person (hashes only)
//   organizations/{org}/procurement_setup/supplier_portal   whether the portal is open and what it shows
//
// The id is made from the organization and the email address, so the same address at another organization is another
// person with nothing in common. Two locks: a code to sign in, and a fresh code for every invitation or document opened.
// Opening makes a secure link of its own for this person; the pages behind it keep all their own rules (closing time,
// sealed prices, versions). Access ends at once when it is suspended, on every page. A person whose address is not the
// one on the supplier's approved record is let in only after a second person agreed.
// In test mode the organization super admin signs in as a supplier. That sign-in sees test purchases only.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const line = (v: unknown, n: number) => str(v).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const EMAIL = /^[^\s@<>"'()]+@[^\s@<>"'()]+\.[a-z]{2,}$/i, LOGINS = 'supplier_portal_logins', IDLE = 60, LONGEST = 8 * 60, MAX_PEOPLE = 10;
export const accessPath = (orgId: string) => `organizations/${orgId}/supplier_access`;
const portalSettings = (orgId: string) => `organizations/${orgId}/procurement_setup/supplier_portal`;
const idOf = (orgId: string, email: string) => sha(`${orgId}|${email.toLowerCase()}`).slice(0, 40);
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const LIVE = ['open', 'sent', 'partial', 'full'];
const orgName = (org: Doc) => str(o(org.data.branding).displayName) || str(org.data.name) || str(org.data.legalName) || 'The buyer';
const nameOf = (d: Obj) => [str(d.firstName), str(d.lastName)].filter(Boolean).join(' ') || str(d.email);
const mail = (body: string) => `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:600px">${body}</div>`;
const codeMail = (code: string, buyer: string) => mail(`<p>Your one-time code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>It works for 10 minutes. ${esc(buyer)} will never ask you for this code.</p>`);

export async function portalRules(orgId: string) { const d = (await getDoc(portalSettings(orgId)))?.data; return { open: d?.open !== false, performance: d?.performance !== false, version: Number(d?.version) || 0 }; }

/** Whether a link made by the portal still belongs to someone who is let in. Asked by every page the link opens. */
export async function portalLinkLives(link: Obj): Promise<boolean> {
    if (!str(link.access) || !(str(link.expiresAt) > nowIso())) return false;
    const orgId = str(link.orgId), a = await getDoc(`${accessPath(orgId)}/${str(link.access)}`);
    return !!a && str(a.data.status) === 'active' && str(a.data.vendorId) === str(link.vendorId) && (!str(a.data.endsAt) || str(a.data.endsAt) > nowIso()) && (await portalRules(orgId)).open;
}

interface Person { org: Doc; orgId: string; access: Doc; vendor: Doc; login: Doc; test: boolean }
const OUT = 'Your session has ended. Sign in again to continue.';
async function person(body: Obj, meta: RequestMeta): Promise<Person> {
    const { org, orgId } = await portalOf(body.portal, meta), id = idOf(orgId, line(body.email, 120));
    const [access, login, rules] = await Promise.all([getDoc(`${accessPath(orgId)}/${id}`), getDoc(`${LOGINS}/${id}`), portalRules(orgId)]);
    if (!rules.open || !access || !login || str(access.data.status) !== 'active' || (str(access.data.endsAt) && str(access.data.endsAt) <= nowIso())) throw new HttpError(401, OUT);
    try { needSession(login, body.session); } catch { throw new HttpError(401, OUT); }
    const vendor = await getDoc(`${vendorsPath(orgId)}/${str(access.data.vendorId)}`);
    if (!vendor || !['approved', 'suspended'].includes(str(vendor.data.status))) throw new HttpError(401, OUT);
    // Every visit keeps the session alive, up to one working day after signing in.
    const s = o(login.data.session), last = Date.parse(str(login.data.signedInAt)) + LONGEST * 60_000;
    if (Date.parse(str(s.until)) < Date.now() + (IDLE / 2) * 60_000 && Date.now() < last) await writeDoc(`${LOGINS}/${id}`, { ...login.data, session: { ...s, until: new Date(Math.min(last, Date.now() + IDLE * 60_000)).toISOString() } }, login.updateTime ? { updateTime: login.updateTime } : undefined);
    return { org, orgId, access, vendor, login, test: access.data.test === true };
}
async function said(orgId: string, meta: RequestMeta, vendorId: string, email: string, action: string, details: string, outcome: 'success' | 'denied' = 'success') {
    await audit([{ category: 'procurement', action: `supplier.portal.${action}`, outcome, orgId, meta, actor: { uid: `supplier:${vendorId}`, email }, target: { type: 'supplier', id: vendorId }, details: details.slice(0, 400) }]);
}

// ----- What a supplier sees -----

export interface Work { key: string; kind: 'quote' | 'order' | 'price' | 'conduct' | 'renew' | 'job' | 'hours' | 'invoice'; ref: string; label: string; title: string; status: string; date: string; due: string; todo: string; late: boolean; opens: '' | 'quote' | 'order' | 'price' | 'conduct' | 'renew'; amount: number | null; currency: string }
const LABEL: Record<Work['kind'], string> = { quote: 'Quotation', order: 'Purchase order', price: 'Prices', conduct: 'Code of conduct', renew: 'Documents', job: 'Service job', hours: 'Hours', invoice: 'Invoice' };
/** Everything between this supplier and the organization, in the supplier's words. Never other suppliers, ranks, budgets or notes. */
export async function workOf(orgId: string, vendor: Doc, test: boolean): Promise<Work[]> {
    const at = async (c: string) => (await listDocs(`organizations/${orgId}/${c}`)).filter((d) => isTest(d.data) === test), id = vendor.id, now = nowIso(), day = now.slice(0, 10), rows: Work[] = [];
    const [cases, orders, jobs, sheets, invoices] = await Promise.all([at('procurement_quotations'), at('procurement_orders'), listDocs(jobsPath(orgId)), listDocs(sheetsPath(orgId)), at('ap_invoices')]);
    const mine = (l: Doc[]) => l.filter((d) => str(d.data.vendorId) === id && isTest(d.data) === test);
    const add = (kind: Work['kind'], ref: string, title: string, status: string, date: string, x: Partial<Work> = {}) => rows.push({ key: `${kind}|${ref}`, kind, ref, label: LABEL[kind], title, status, date, due: '', todo: '', late: false, opens: '', amount: null, currency: '', ...x });
    const placed = new Set(orders.filter((p) => LIVE.includes(str(p.data.status)) && str(p.data.sentAt)).flatMap((p) => objs(p.data.lines).map((l) => `${str(l.quotationId)}|${str(p.data.vendorId)}`)));
    for (const c of cases) {
        const d = c.data, inv = objs(d.invites).find((i) => str(i.vendorId) === id), review = o(d.review), rec = o(d.recommendation), s = str(d.status);
        // An invitation shows once it was sent, never while the buyer still prepares it.
        if (!inv || !str(review.closingAt) || (!test && !str(inv.linkSentAt))) continue;
        const quoted = str(inv.status) === 'received' || objs(d.quotes).some((q) => str(q.vendorId) === id) || !!(review.sealed === true && (await getDoc(`${casesPath(orgId)}/${c.id}/sealed/${id}`)));
        const closed = closingPassed(d), open = s === 'sourcing' && !closed, told = !!str(o(d.awardNotice).at) || [...placed].some((k) => k.startsWith(`${c.id}|`)), won = str(rec.vendorId) === id;
        const status = s === 'cancelled' ? 'Cancelled by the buyer' : open ? (quoted ? 'Sent, you can still change it' : str(inv.status) === 'declined' ? 'You declined' : 'Waiting for your quotation') : told && quoted ? (won ? 'Awarded to you' : 'Not awarded') : quoted ? 'Being evaluated' : 'Closed without a quotation';
        const parts = objs(d.lines).map((l) => str(l.itemName) || str(l.requirement));
        const asked = s === 'sourcing' && closed && Object.keys(o(d.rfp)).length > 0 && await (async () => { const { messagesOf, waitingFor } = await import('./rfp'); return waitingFor(await messagesOf(orgId, c.id), id); })();
        add('quote', c.id, `${parts[0] ?? ''}${parts.length > 1 ? ` and ${parts.length - 1} more` : ''}`, asked ? 'The buyer asks a question' : status, str(inv.linkSentAt) || str(inv.invitedAt), { due: open ? str(review.closingAt) : '', todo: asked ? 'Answer the question' : open && !quoted && str(inv.status) !== 'declined' ? 'Send your quotation' : '', opens: open || asked ? 'quote' : '' });
        const task = supplierTask(d, id);
        if (task) { const last = rows[rows.length - 1]; Object.assign(last, { status: task === 'agree' ? 'Your offer was chosen' : 'The buyer wants to negotiate', todo: task === 'agree' ? 'Check and sign the scope agreement' : 'Answer the negotiation', due: task === 'negotiate' ? str(o(d.nego).until) : '', opens: 'quote' }); }
        const check = o(d.priceCheck);
        if (s === 'recommended' && won && str(check.status) === 'asked') add('price', c.id, `Keep your prices until ${str(check.wish)}`, 'Waiting for your answer', str(check.askedAt), { due: str(check.endedOn), todo: 'Confirm your prices', opens: 'price' });
    }
    const byBase = new Map<string, Doc[]>();
    for (const p of mine(orders)) if (str(p.data.sentAt)) byBase.set(baseOf(p.id), [...(byBase.get(baseOf(p.id)) ?? []), p]);
    for (const [base, list] of byBase) {
        list.sort((a, b) => verOf(b.id) - verOf(a.id));
        const p = list.find((x) => LIVE.includes(str(x.data.status))) ?? list[0], d = p.data, live = LIVE.includes(str(d.status)), dates = objs(d.lines).map((l) => str(l.dateRequired)).filter(Boolean).sort(), due = dates[0] ?? '', done = str(d.status) === 'full';
        const s = !live ? 'Not in force any more' : done ? 'Delivered' : str(d.status) === 'partial' ? 'Partly delivered' : str(o(d.ack).at) ? 'Confirmed' : str(o(d.supplierQuery).at) ? 'You asked for a change' : 'Waiting for your confirmation';
        add('order', base, objs(d.lines).map((l) => str(l.itemName) || str(l.requirement)).slice(0, 2).join(', '), live ? s : PO_STATUS[str(d.status)] && str(d.status) === 'cancelled' ? 'Cancelled' : s, str(d.sentAt), { due: live && !done ? due : '', late: live && !done && !!due && due < day, todo: live && !done && !str(o(d.ack).at) && !str(o(d.supplierQuery).at) ? `Confirm V${verOf(p.id)}` : '', opens: 'order', amount: Number(d.grandTotal) || Number(d.total) || 0, currency: str(d.currency) });
    }
    for (const j of mine(jobs)) { const d = j.data, s = str(d.status), base = str(d.poBase), t = o(d.times), out = s === 'released'; add('job', j.id, str(d.title), JOB_STATUS[s] ?? s, str(d.createdAt), { due: out ? str(d.neededBy) : '', late: out && !!str(d.neededBy) && str(d.neededBy).slice(0, 10) < day, todo: !out ? '' : !str(t.respondedAt) ? 'Answer the job' : !str(t.finishedAt) ? 'Do the job and record it' : '', opens: byBase.has(base) ? 'order' : '' }); }
    for (const t of mine(sheets)) { const s = str(t.data.status); add('hours', t.id, str(t.data.jobTitle), SHEET_STATUS[s] ?? s, str(t.data.createdAt), { todo: s === 'returned' ? 'Correct the hours' : '', opens: byBase.has(str(t.data.poBase)) ? 'order' : '', amount: Number(o(t.data.priced).total ?? o(t.data.claimed).total) || null, currency: str(t.data.currency) }); }
    for (const i of mine(invoices)) { const s = str(i.data.status); if (s !== 'draft') add('invoice', i.id, str(i.data.supplierInvoiceNo) || i.id, s === 'on_hold' ? 'Being checked' : INVOICE_STATUS[s] ?? s, str(i.data.supplierInvoiceDate) || str(i.data.createdAt), { due: ['posted', 'part_paid'].includes(s) ? str(i.data.dueDate) : '', amount: Number(i.data.total) || null, currency: str(i.data.currency) }); }
    if (!test) {
        const c = (await getDoc(`${conductPath(orgId)}/${id}`))?.data, renew = objs(vendor.data.renewals).filter((x) => ['asked', 'returned'].includes(str(x.status)));
        if (!signedNow(c)) add('conduct', id, 'Read and accept', 'Not signed yet', '', { todo: 'Sign the code of conduct', opens: 'conduct' });
        if (renew.length) add('renew', id, renew.map((x) => str(x.typeName)).join(', '), 'Waiting for new documents', str(renew[0].askedAt), { todo: 'Send new documents', opens: 'renew' });
    }
    return rows.sort((a, b) => Number(!!b.todo) - Number(!!a.todo) || b.date.localeCompare(a.date)).slice(0, 2000);
}

// ----- The organization's side -----

const sees = (ctx: OrgContext) => ['PRC.vendors.view', 'PRC.vendors.manage', 'PRC.vendors.approve', 'PRC.vendors.access', 'PRC.vendors.access_approve'].some((p) => can(ctx, p));
async function vendorAt(ctx: OrgContext, raw: unknown): Promise<Doc> {
    requireProcurement(ctx);
    const v = /^[A-Za-z0-9_-]{1,40}$/.test(str(raw)) ? await getDoc(`${vendorsPath(ctx.orgId)}/${str(raw)}`) : null;
    if (!v || !sees(ctx)) throw new HttpError(404, 'Supplier not found.');
    return v;
}
async function accessAt(ctx: OrgContext, raw: unknown): Promise<Doc> {
    requireProcurement(ctx);
    const a = /^[a-f0-9]{40}$/.test(str(raw)) ? await getDoc(`${accessPath(ctx.orgId)}/${str(raw)}`) : null;
    if (!a || a.data.test === true) throw new HttpError(404, 'This person has no access to change.');
    return a;
}
const address = async (orgId: string) => { const base = publicBase(); return base ? `${base}#/supplier-portal/${await portalId(orgId)}` : ''; };
async function save(ctx: OrgContext, a: Doc, patch: Obj, action: string, note: string) {
    const at = nowIso(), next = { ...a.data, ...patch, version: (Number(a.data.version) || 1) + 1, updatedAt: at, history: [...objs(a.data.history), { at, by: ctx.uid, byName: nameOf(ctx.me.data), action, note }].slice(-60) };
    if (!(await writeDoc(`${accessPath(ctx.orgId)}/${a.id}`, next, a.updateTime ? { updateTime: a.updateTime } : undefined))) throw new HttpError(409, 'This changed in the meantime. Look at it again.');
    if (str(patch.status) && str(patch.status) !== 'active') await deleteDoc(`${LOGINS}/${a.id}`);
    await record(ctx, `org.procurement.vendor.access.${action}`, str(a.data.vendorId), `${str(a.data.name)}, ${str(a.data.email)}${note ? `: ${note}` : ''}`);
}
/** Tells the person where to sign in. The address alone opens nothing. */
async function welcome(ctx: OrgContext, email: string, name: string): Promise<string> {
    const url = await address(ctx.orgId);
    if (!url || !(await mailerReady())) return 'No email was sent, because the email service is not set up. Give the person the portal address yourself.';
    try { await sendSupplierEmail(email, `Your supplier access to ${orgName(ctx.org)}`, mail(`<p>Dear ${esc(name)},</p><p>${esc(orgName(ctx.org))} gave you access to its supplier portal. You see your invitations, orders, jobs, invoices and performance there. Sign in with this email address; a new code is sent each time.</p><p><a href="${esc(url)}" style="display:inline-block;background:#0f766e;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">Open the supplier portal</a></p>`)); return ''; }
    catch { return 'The welcome email could not be sent. Send it again.'; }
}

export const supplierPortalRoutes = {
    // ----- Public -----
    'POST /api/supplier/portal/info': [publicRoute(async (body, meta) => { const p = await portalOf(body.portal, meta); return { buyer: orgName(p.org), open: (await portalRules(p.orgId)).open }; })],
    // The answer is the same whether or not the address has access, so nobody can find out who the suppliers are.
    'POST /api/supplier/portal/code': [
        publicRoute(async (body, meta) => {
            const { org, orgId } = await portalOf(body.portal, meta), email = line(body.email, 120).toLowerCase();
            if (!EMAIL.test(email)) throw new HttpError(400, 'Enter a valid email address.');
            await rateLimit('supplier-portal-code-ip', meta.ip, 20, 3600);
            await rateLimit('supplier-portal-code', idOf(orgId, email), 6, 3600);
            const id = idOf(orgId, email), a = await getDoc(`${accessPath(orgId)}/${id}`), rules = await portalRules(orgId);
            if (rules.open && a && str(a.data.status) === 'active' && a.data.test !== true) {
                const old = await getDoc(`${LOGINS}/${id}`);
                // A new code never ends a session that is in use; signing in with it does.
                await writeDoc(`${LOGINS}/${id}`, { ...(old?.data ?? {}), orgId, access: id, status: 'active' });
                const code = await issueCode(LOGINS, (await getDoc(`${LOGINS}/${id}`))!);
                try { await sendSupplierEmail(email, `Your sign-in code for ${orgName(org)}`, codeMail(code, orgName(org))); await said(orgId, meta, str(a.data.vendorId), email, 'code', 'Sign-in code sent'); }
                catch (e) { console.warn('Portal code not sent', orgId, e instanceof Error ? e.message : ''); await said(orgId, meta, str(a.data.vendorId), email, 'code_failed', 'The email service refused the message', 'denied'); }
            }
            return { ok: true };
        }),
    ],
    'POST /api/supplier/portal/verify': [
        publicRoute(async (body, meta) => {
            const { orgId } = await portalOf(body.portal, meta), email = line(body.email, 120).toLowerCase(), id = idOf(orgId, email), WRONG = 'That code is not right, or it has expired. Ask for a new one.';
            await rateLimit('supplier-portal-verify', meta.ip, 40, 3600);
            const [a, login] = await Promise.all([getDoc(`${accessPath(orgId)}/${id}`), getDoc(`${LOGINS}/${id}`)]);
            if (!a || !login || str(a.data.status) !== 'active') throw new HttpError(401, WRONG);
            let session = '';
            try { session = await openSession(LOGINS, login, str(body.code).replace(/\D/g, ''), { minutes: IDLE, wrong: (n) => said(orgId, meta, str(a.data.vendorId), email, 'code_wrong', `Wrong code, attempt ${n}`, 'denied') }); }
            catch (e) { throw e instanceof HttpError && e.status === 401 ? new HttpError(401, WRONG) : e; }
            const now = await getDoc(`${LOGINS}/${id}`);
            await writeDoc(`${LOGINS}/${id}`, { ...now!.data, signedInAt: nowIso(), opened: {} });
            await writeDoc(`${accessPath(orgId)}/${id}`, { ...a.data, lastSignInAt: nowIso() }, a.updateTime ? { updateTime: a.updateTime } : undefined);
            await said(orgId, meta, str(a.data.vendorId), email, 'signin', a.data.test === true ? 'Signed in for a test' : 'Signed in');
            return { session };
        }),
    ],
    'POST /api/supplier/portal/load': [
        publicRoute(async (body, meta) => {
            const x = await person(body, meta), [items, rules] = await Promise.all([workOf(x.orgId, x.vendor, x.test), portalRules(x.orgId)]);
            return { buyer: orgName(x.org), supplier: str(x.vendor.data.legalName), name: str(x.access.data.name), test: x.test, performance: rules.performance, items, paused: str(x.vendor.data.status) === 'suspended' };
        }),
    ],
    'POST /api/supplier/portal/performance': [
        publicRoute(async (body, meta) => {
            const x = await person(body, meta);
            if (!(await portalRules(x.orgId)).performance) throw new HttpError(403, 'The buyer does not share the performance score here.');
            const r = await rulesOf(x.orgId), b = await booksOf(x.orgId), day = nowIso().slice(0, 10), back = (n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
            const at = (from: string, to: string, on = day) => scoreOf(measuresOf(b, from, to, r, on).get(x.vendor.id) ?? noMeasures(), r);
            const trend = Array.from({ length: 6 }, (_, i) => { const a = new Date(`${day.slice(0, 7)}-01T00:00:00Z`); a.setUTCMonth(a.getUTCMonth() - (5 - i)); const from = a.toISOString().slice(0, 10), z = new Date(a); z.setUTCMonth(z.getUTCMonth() + 1); z.setUTCDate(0); const to = z.toISOString().slice(0, 10), last = to < day ? to : day; return { month: from.slice(0, 7), score: at(from, last, last).score }; });
            await said(x.orgId, meta, x.vendor.id, str(x.access.data.email), 'performance', 'Looked at its own performance');
            return { score: at(back(364), day), before: at(back(729), back(365), back(365)).score, trend };
        }),
    ],
    // Opens one engagement. It has its own fresh code, sent to the person who is signed in; once entered it holds for this session.
    'POST /api/supplier/portal/open': [
        publicRoute(async (body, meta) => {
            const x = await person(body, meta), item = (await workOf(x.orgId, x.vendor, x.test)).find((w) => w.key === str(body.key));
            if (!item?.opens) throw new HttpError(404, 'There is nothing to open here any more.');
            await rateLimit('supplier-portal-open', x.access.id, 60, 3600);
            const job = item.kind === 'job' || item.kind === 'hours' ? await getDoc(`${item.kind === 'job' ? jobsPath(x.orgId) : sheetsPath(x.orgId)}/${item.ref}`) : null;
            const ref = job ? str(job.data.poBase) : item.ref, col = item.opens === 'quote' ? 'supplier_quote_links' : 'supplier_desk_links', key = `${item.opens}|${ref}`, email = str(x.access.data.email), { token, id } = newToken();
            const about = item.opens === 'quote' ? { caseId: ref } : item.opens === 'order' ? { kind: 'order', base: ref } : item.opens === 'price' ? { kind: 'price', caseId: ref } : { kind: item.opens };
            const known = str(o(x.login.data.opened)[key]), was = known ? await getDoc(`${col}/${known}`) : null, trusted = !!was && Date.parse(str(o(was.data.session).until)) > Date.now(), session = trusted ? newToken() : null;
            const link: Obj = { orgId: x.orgId, vendorId: x.vendor.id, ...about, status: 'active', access: x.access.id, to: email, showCode: x.test, createdBy: `supplier:${x.vendor.id}`, createdAt: nowIso(), expiresAt: later(LONGEST), ...(session ? { session: { hash: session.id, until: later(IDLE) } } : {}) };
            await writeDoc(`${col}/${id}`, link, { exists: false });
            if (was) await deleteDoc(`${col}/${was.id}`);
            let code = '';
            if (!session) {
                code = await issueCode(col, (await getDoc(`${col}/${id}`))!);
                if (!x.test) try { await sendSupplierEmail(email, `Your code for ${item.label.toLowerCase()} ${ref === x.vendor.id ? '' : ref}`.trim(), codeMail(code, orgName(x.org))); } catch (e) { await deleteDoc(`${col}/${id}`); throw e; }
            }
            await writeDoc(`${LOGINS}/${x.login.id}`, { ...(await getDoc(`${LOGINS}/${x.login.id}`))!.data, opened: { ...o(x.login.data.opened), [key]: id } });
            await said(x.orgId, meta, x.vendor.id, email, 'open', `${item.label} ${ref}`);
            return { page: item.opens === 'quote' ? 'supplier-quote' : 'supplier', token, session: session?.token ?? '', code: x.test ? code : '', sentTo: maskEmail(email) };
        }),
    ],
    'POST /api/supplier/portal/signout': [
        publicRoute(async (body, meta) => {
            const x = await person(body, meta);
            for (const [k, id] of Object.entries(o(x.login.data.opened))) await deleteDoc(`${k.startsWith('quote|') ? 'supplier_quote_links' : 'supplier_desk_links'}/${str(id)}`);
            await deleteDoc(`${LOGINS}/${x.login.id}`);
            await said(x.orgId, meta, x.vendor.id, str(x.access.data.email), 'signout', 'Signed out');
            return { ok: true };
        }),
    ],

    // ----- Who may sign in -----
    'POST /api/org/procurement/vendors/access/get': [
        orgRoute('org.procurement.vendors.access.get', null, async (ctx) => {
            const v = await vendorAt(ctx, ctx.body.vendorId), rules = await portalRules(ctx.orgId), contact = o(v.data.contact), email = str(contact.email).toLowerCase(), may = can(ctx, 'PRC.vendors.access');
            const people = (await listDocs(accessPath(ctx.orgId))).filter((a) => str(a.data.vendorId) === v.id && a.data.test !== true && str(a.data.status) !== 'removed');
            return {
                url: await address(ctx.orgId), rules, contact: { name: str(contact.name), email, given: people.some((a) => str(a.data.email) === email) }, live: str(v.data.status) === 'approved',
                people: people.map((a) => ({ id: a.id, name: str(a.data.name), email: str(a.data.email), status: str(a.data.status), onRecord: str(a.data.email) === email, askedByName: str(a.data.askedByName), reason: str(a.data.reason), lastSignInAt: str(a.data.lastSignInAt), decide: str(a.data.status) === 'pending' && can(ctx, 'PRC.vendors.access_approve') && str(a.data.askedBy) !== ctx.uid })),
                can: { manage: may, settings: can(ctx, 'PRC.setup.manage'), test: ctx.testMode === true },
            };
        }),
    ],
    'POST /api/org/procurement/vendors/access/overview': [
        orgRoute('org.procurement.vendors.access.overview', 'PRC.setup.view', async (ctx) => {
            requireProcurement(ctx);
            const all = (await listDocs(accessPath(ctx.orgId))).filter((a) => a.data.test !== true), of = (s: string) => all.filter((a) => str(a.data.status) === s).length;
            return { url: await address(ctx.orgId), rules: await portalRules(ctx.orgId), canSave: can(ctx, 'PRC.setup.manage'), people: of('active'), waiting: of('pending') };
        }),
    ],
    'POST /api/org/procurement/vendors/access/grant': [
        orgRoute('org.procurement.vendors.access.grant', 'PRC.vendors.access', async (ctx) => {
            const v = await vendorAt(ctx, ctx.body.vendorId), email = line(ctx.body.email, 120).toLowerCase(), name = line(ctx.body.name, 80), reason = line(ctx.body.reason, 200);
            if (str(v.data.status) !== 'approved') throw new HttpError(409, 'Only an approved supplier gets access.');
            if (name.length < 3 || !EMAIL.test(email)) throw new HttpError(400, 'Enter the name and email address of the person.');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that this person works for the supplier.');
            const onRecord = email === str(o(v.data.contact).email).toLowerCase(), id = idOf(ctx.orgId, email), old = await getDoc(`${accessPath(ctx.orgId)}/${id}`);
            if (!onRecord && reason.length < 10) throw new HttpError(400, 'This is not the address on the supplier record. Say why this person needs access (at least 10 characters).');
            if (old && str(old.data.status) !== 'removed') throw new HttpError(409, str(old.data.vendorId) === v.id ? 'This person already has access or is waiting for approval.' : 'This address already belongs to another supplier.');
            if ((await listDocs(accessPath(ctx.orgId))).filter((a) => str(a.data.vendorId) === v.id && a.data.test !== true && str(a.data.status) !== 'removed').length >= MAX_PEOPLE) throw new HttpError(409, `At most ${MAX_PEOPLE} people of one supplier.`);
            const at = nowIso(), status = onRecord ? 'active' : 'pending', entry = { at, by: ctx.uid, byName: nameOf(ctx.me.data), action: onRecord ? 'granted' : 'asked', note: reason };
            const doc: Obj = { vendorId: v.id, vendorName: str(v.data.legalName), name, email, status, reason, askedBy: ctx.uid, askedByName: nameOf(ctx.me.data), askedAt: at, version: (Number(old?.data.version) || 0) + 1, updatedAt: at, history: [...objs(old?.data.history), entry].slice(-60) };
            if (!(await writeDoc(`${accessPath(ctx.orgId)}/${id}`, doc, old?.updateTime ? { updateTime: old.updateTime } : { exists: false }))) throw new HttpError(409, 'This changed in the meantime. Look at it again.');
            await record(ctx, 'org.procurement.vendor.access.grant', v.id, `${name}, ${email}: ${onRecord ? 'address on the approved record' : `waits for a second person. ${reason}`}`);
            return { status, warning: onRecord ? await welcome(ctx, email, name) : '' };
        }),
    ],
    'POST /api/org/procurement/vendors/access/decide': [
        orgRoute('org.procurement.vendors.access.decide', 'PRC.vendors.access_approve', async (ctx) => {
            const a = await accessAt(ctx, ctx.body.id), approve = ctx.body.approve === true, note = line(ctx.body.reason, 200);
            if (str(a.data.status) !== 'pending') throw new HttpError(409, 'This was already decided.');
            // Access for an outsider always takes two people, also in test mode.
            if (str(a.data.askedBy) === ctx.uid) throw new HttpError(403, 'You asked for this access, so someone else must decide.');
            if (!approve && note.length < 10) throw new HttpError(400, 'Say why (at least 10 characters).');
            await save(ctx, a, { status: approve ? 'active' : 'removed', decidedBy: ctx.uid, decidedByName: nameOf(ctx.me.data), decidedAt: nowIso() }, approve ? 'approve' : 'refuse', note);
            return { ok: true, warning: approve ? await welcome(ctx, str(a.data.email), str(a.data.name)) : '' };
        }),
    ],
    'POST /api/org/procurement/vendors/access/set': [
        orgRoute('org.procurement.vendors.access.set', 'PRC.vendors.access', async (ctx) => {
            const a = await accessAt(ctx, ctx.body.id), action = str(ctx.body.action), note = line(ctx.body.reason, 200), s = str(a.data.status);
            if (action === 'resend') { if (s !== 'active') throw new HttpError(409, 'Only a person with access gets the address.'); await rateLimit('supplier-access-mail', a.id, 5, 3600); const warning = await welcome(ctx, str(a.data.email), str(a.data.name)); await record(ctx, 'org.procurement.vendor.access.resend', str(a.data.vendorId), str(a.data.email)); return { ok: true, warning }; }
            const to = action === 'suspend' && s === 'active' ? 'suspended' : action === 'restore' && s === 'suspended' ? 'active' : action === 'remove' && s !== 'removed' ? 'removed' : '';
            if (!to) throw new HttpError(409, 'That is not possible now.');
            if (action !== 'restore' && note.length < 10) throw new HttpError(400, 'Say why (at least 10 characters).');
            await save(ctx, a, { status: to }, action, note);
            return { ok: true, warning: '' };
        }),
    ],
    'POST /api/org/procurement/vendors/access/settings': [
        orgRoute('org.procurement.vendors.access.settings', 'PRC.setup.manage', async (ctx) => {
            requireProcurement(ctx);
            const old = await getDoc(portalSettings(ctx.orgId)), was = await portalRules(ctx.orgId), open = ctx.body.open === true, performance = ctx.body.performance === true;
            if (Number(ctx.body.expectedVersion) !== was.version) throw new HttpError(409, 'These settings changed in the meantime. Look at them again.');
            await writeDoc(portalSettings(ctx.orgId), { ...(old?.data ?? {}), open, performance, version: was.version + 1, updatedAt: nowIso(), updatedBy: ctx.uid }, old?.updateTime ? { updateTime: old.updateTime } : { exists: false });
            await record(ctx, 'org.procurement.vendor.access.settings', 'Supplier portal', `Open: ${open ? 'yes' : 'no'}; performance shown: ${performance ? 'yes' : 'no'}`);
            return { ok: true };
        }),
    ],
    // The super admin plays a supplier in test mode: an address, a sign-in name and a code to type in, for test purchases only.
    'POST /api/org/procurement/vendors/access/test': [
        orgRoute('org.procurement.vendors.access.test', 'PRC.vendors.view', async (ctx) => {
            if (ctx.testMode !== true) throw new HttpError(403, 'Only the organization super admin can do this, while test mode is on.');
            const v = await vendorAt(ctx, ctx.body.vendorId);
            if (!['approved', 'suspended'].includes(str(v.data.status))) throw new HttpError(409, 'Only an approved supplier can sign in.');
            const email = `test.${v.id.toLowerCase().replace(/[^a-z0-9]/g, '')}@supplier.test`, id = idOf(ctx.orgId, email), portal = await portalId(ctx.orgId);
            await writeDoc(`${accessPath(ctx.orgId)}/${id}`, { vendorId: v.id, vendorName: str(v.data.legalName), name: 'Test supplier', email, status: 'active', test: true, askedBy: ctx.uid, askedAt: nowIso(), endsAt: later(LONGEST) });
            await writeDoc(`${LOGINS}/${id}`, { orgId: ctx.orgId, access: id, status: 'active' });
            const code = await issueCode(LOGINS, (await getDoc(`${LOGINS}/${id}`))!);
            ctx.testRecord = true;
            await record(ctx, 'org.procurement.vendor.access.test', v.id, 'Test sign-in to the supplier portal');
            return { portal, url: await address(ctx.orgId), email, code };
        }),
    ],
};
