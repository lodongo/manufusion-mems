import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc, type Fields } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { nextOrgCounter } from './positions';
import { can } from './procurementSetup';
import { allowedAt } from './scopeGuard';
import { bypass } from './testModeCore';
import { isTest, mailSubject, mailTo, solo, testMark } from './testRecords';
import { fxRate } from './finCore';
import { ideaRules, load, nameOfUser, reason, save, sure } from './prjIdeas';
import { financeRules } from './prjFinance';
import { caseBudget, readCase, sizeOf } from '../src/shared/projectIdeas';
import type { QuoteRow } from '../src/shared/projectItems';

// ---------------------------------------------------------------------------
// Budgetary quotes for the scope of a business case: a price idea, never a commitment.
//   organizations/{org}/prj_price_requests/{PRQ_YYYY_NNNNNN}     items asked, suppliers asked, prices received
// Procurement or the project team collects them, as the certified settings say. The project manager chooses what goes into
// the scope. The purchase itself follows the full buying process later.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const root = (orgId: string) => `organizations/${orgId}`;
const at = (orgId: string, id: string) => `${root(orgId)}/prj_price_requests/${id}`;
const ID = /^PRQ_\d{4}_\d{6}$/, DATE = /^\d{4}-\d{2}-\d{2}$/, r2 = (n: number) => Math.round(n * 100) / 100, line = (v: unknown, n: number) => str(v).replace(/[\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, n);
const today = () => nowIso().slice(0, 10);

const inTeam = (uid: string, d: Obj) => str(d.managerUid) === uid || (Array.isArray(d.teamUids) && d.teamUids.includes(uid));
/** Who collects the prices of a request. */
export async function mayCollect(ctx: OrgContext, d: Obj): Promise<boolean> { return str(d.by) === 'procurement' ? can(ctx, 'PRC.quotes.manage') && (await allowedAt(ctx, ['PRC.quotes.manage'], str(d.nodeId), 'write')) : inTeam(ctx.uid, d); }
const view = (x: Doc) => { const d = x.data; return { id: x.id, ideaId: str(d.ideaId), title: str(d.title), status: str(d.status), by: str(d.by), needBy: str(d.needBy), note: str(d.note), currency: str(d.currency), minQuotes: Number(d.minQuotes) || 1, items: objs(d.items), suppliers: objs(d.suppliers), prices: objs(d.prices), askedByName: str(d.createdByName), createdAt: str(d.createdAt), used: d.used ?? null, test: isTest(d) }; };
export async function requestsOf(orgId: string, ideaId: string) { return (await listDocs(`${root(orgId)}/prj_price_requests`)).filter((x) => str(x.data.ideaId) === ideaId).map(view).sort((a, b) => b.id.localeCompare(a.id)); }
export async function openRequest(ctx: OrgContext, id: unknown): Promise<Doc> {
    const doc = ID.test(str(id)) ? await getDoc(at(ctx.orgId, str(id))) : null;
    if (!doc || !(inTeam(ctx.uid, doc.data) || (await mayCollect(ctx, doc.data)) || solo(ctx, doc.data))) throw new HttpError(404, 'This price request was not found.');
    return doc;
}
async function put(ctx: OrgContext, doc: Doc, patch: Obj, action: string, note: string): Promise<void> {
    const now = nowIso();
    if (!(await writeDoc(at(ctx.orgId, doc.id), { ...doc.data, ...patch, updatedAt: now, history: [...objs(doc.data.history), { at: now, by: ctx.uid, byName: nameOfUser(ctx.me), action, note: note.slice(0, 300) }].slice(-200) } as Fields, { updateTime: doc.updateTime }))) throw new HttpError(409, 'Someone else changed this request. Open it again.');
    await record(ctx, `org.prj.quotes.${action.replace(/[^a-z]+/gi, '_')}`, `${doc.id} ${str(doc.data.title)}`, note);
}
async function collector(ctx: OrgContext, doc: Doc): Promise<void> {
    if (str(doc.data.status) !== 'open') throw new HttpError(409, 'This request is closed.');
    if (await mayCollect(ctx, doc.data)) return;
    if (!solo(ctx, doc.data)) throw new HttpError(403, str(doc.data.by) === 'procurement' ? 'Procurement collects these prices.' : 'The project team collects these prices.');
    bypass(ctx, 'prj.quotes.collector');
}

export const prjQuoteRoutes = {
    'POST /api/org/prj/quotes/list': [
        orgRoute('org.prj.quotes.list', 'PRJ.idea', async (ctx) => {
            const rows = []; for (const x of await listDocs(`${root(ctx.orgId)}/prj_price_requests`)) if (inTeam(ctx.uid, x.data) || (await mayCollect(ctx, x.data)) || solo(ctx, x.data)) rows.push({ ...view(x), mine: str(x.data.status) === 'open' && ((await mayCollect(ctx, x.data)) || solo(ctx, x.data)) });
            return { rows: rows.sort((a, b) => b.id.localeCompare(a.id)) };
        }),
    ],
    'POST /api/org/prj/quotes/get': [
        orgRoute('org.prj.quotes.get', 'PRJ.idea', async (ctx) => { const doc = await openRequest(ctx, ctx.body.id), { mailerReady } = await import('./purchaseOrders'); return { request: { ...view(doc), history: objs(doc.data.history).slice(-200).reverse() }, collect: str(doc.data.status) === 'open' && ((await mayCollect(ctx, doc.data)) || solo(ctx, doc.data)), use: str(doc.data.managerUid) === ctx.uid || solo(ctx, doc.data), emailReady: await mailerReady() }; }),
    ],
    'POST /api/org/prj/quotes/vendors': [
        orgRoute('org.prj.quotes.vendors', 'PRJ.idea', async (ctx) => {
            const doc = await openRequest(ctx, ctx.body.id), q = str(ctx.body.q).trim().toLowerCase().slice(0, 60); await collector(ctx, doc);
            if (q.length < 2) return { items: [] };
            return { items: (await listDocs(`${root(ctx.orgId)}/vendors`)).filter((v) => str(v.data.status) === 'approved' && (!isTest(v.data) || isTest(doc.data)) && `${str(v.data.number)} ${str(v.data.legalName)} ${str(v.data.tradeName)}`.toLowerCase().includes(q)).slice(0, 30).map((v) => ({ id: v.id, name: str(v.data.legalName), number: str(v.data.number) || v.id, email: !!str(o(v.data.contact).email) })) };
        }),
    ],
    // The project manager asks for the prices of scope items.
    'POST /api/org/prj/quotes/ask': [
        orgRoute('org.prj.quotes.ask', 'PRJ.idea', async (ctx) => {
            const doc = await load(ctx, ctx.body.ideaId), d = doc.data, b = ctx.body, [{ rules }, { rules: fin }] = await Promise.all([ideaRules(ctx.orgId), financeRules(ctx.orgId)]);
            if (str(d.status) !== 'case' || (str(o(d.owner).uid) !== ctx.uid && !solo(ctx, d))) throw new HttpError(403, 'The project manager asks for prices, while the business case is written.');
            const c = readCase(d.case, rules.scope, fin), wanted = Array.isArray(b.codes) ? b.codes.map(str) : [], busy = new Set((await requestsOf(ctx.orgId, doc.id)).filter((r) => r.status === 'open').flatMap((r) => r.items.map((i) => str(i.code)))), items = c.proposals.flatMap((p) => p.lines.map((l) => ({ code: `${p.id}.${l.code}`, label: `${p.name}: ${l.label}`, detail: l.note || p.description, qty: l.part === 'SL1' ? p.qty : 0, unit: p.unit }))).filter((x) => wanted.includes(x.code));
            if (!items.length) throw new HttpError(400, 'Choose the scope lines.');
            if (items.some((i) => busy.has(i.code))) throw new HttpError(409, 'One of these lines is already asked for.');
            const thin = items.find((i) => i.detail.length < 10); if (thin) throw new HttpError(409, `${thin.label}: describe what is needed, in at least 10 characters. Suppliers can only price what they understand.`);
            if (!DATE.test(str(b.needBy)) || str(b.needBy) <= today()) throw new HttpError(400, 'Choose a day in the future.');
            const by = str(o(d.core).quotesBy) === 'team' ? 'team' : 'procurement', now = nowIso(), id = `PRQ_${now.slice(0, 4)}_${String(await nextOrgCounter(ctx.orgId, `prjQuote${now.slice(0, 4)}`)).padStart(6, '0')}`;
            const fields = { ...testMark(ctx, false, d), ideaId: doc.id, title: str(d.title), nodeId: str(d.nodeId), currency: str(d.currency), by, minQuotes: Number(o(d.core).minQuotes) || 1, managerUid: str(o(d.owner).uid), teamUids: Array.from(new Set(objs(d.team).map((m) => str(m.uid)))), items, needBy: str(b.needBy), note: line(b.note, 600), status: 'open', suppliers: [], prices: [], createdBy: ctx.uid, createdByName: nameOfUser(ctx.me), createdAt: now, history: [{ at: now, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'asked', note: '' }] };
            await writeDoc(at(ctx.orgId, id), fields as unknown as Fields, { exists: false });
            await record(ctx, 'org.prj.quotes.asked', `${id} ${str(d.title)}`, `${items.length} item(s), by ${by}`);
            return { id };
        }),
    ],
    'POST /api/org/prj/quotes/supplier': [
        orgRoute('org.prj.quotes.supplier', 'PRJ.idea', async (ctx) => {
            const doc = await openRequest(ctx, ctx.body.id), d = doc.data; await collector(ctx, doc);
            const v = /^[A-Za-z0-9_-]{1,60}$/.test(str(ctx.body.vendorId)) ? await getDoc(`${root(ctx.orgId)}/vendors/${str(ctx.body.vendorId)}`) : null, list = objs(d.suppliers);
            if (!v || str(v.data.status) !== 'approved') throw new HttpError(400, 'Choose an approved supplier.');
            await (await import('./supplierScreening')).needClear(ctx.orgId, v);
            if (list.some((x) => str(x.vendorId) === v.id)) throw new HttpError(409, 'This supplier was asked already.');
            if (list.length >= 12) throw new HttpError(400, 'Ask up to 12 suppliers.');
            let told = false; const { mailerReady, esc } = await import('./purchaseOrders'), to = mailTo(d, str(o(v.data.contact).email));
            if (ctx.body.email === true && to && (await mailerReady())) try {
                const { sendSupplierEmail } = await import('./supplierQuote'), org = str(ctx.org.data.name);
                await sendSupplierEmail(to, mailSubject(d, `${org}: request for a budgetary price, ${doc.id}`), `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:600px"><p>Dear ${esc(str(v.data.legalName))},</p><p>${esc(org)} is planning a project and asks for your budgetary price, for planning only. This is not an order and does not commit either side.</p><ul>${objs(d.items).map((i) => `<li><b>${esc(str(i.label))}</b>${Number(i.qty) ? `, ${esc(String(i.qty))} ${esc(str(i.unit))}` : ''}<br>${esc(str(i.detail))}</li>`).join('')}</ul>${str(d.note) ? `<p>${esc(str(d.note))}</p>` : ''}<p>Please reply to your contact at ${esc(org)} by ${esc(str(d.needBy))} with the price, the currency, how long it is valid and the delivery time. Quote ${esc(doc.id)}.</p><p>${esc(nameOfUser(ctx.me))}</p></div>`);
                told = true;
            } catch { told = false; }
            await put(ctx, doc, { suppliers: [...list, { vendorId: v.id, name: str(v.data.legalName), askedAt: nowIso(), byName: nameOfUser(ctx.me), emailed: told }] as unknown as Fields[] }, 'supplier asked', str(v.data.legalName));
            return { ok: true, emailed: told };
        }),
    ],
    'POST /api/org/prj/quotes/price': [
        orgRoute('org.prj.quotes.price', 'PRJ.idea', async (ctx) => {
            const doc = await openRequest(ctx, ctx.body.id), d = doc.data, b = ctx.body; await collector(ctx, doc);
            const s = objs(d.suppliers).find((x) => str(x.vendorId) === str(b.vendorId)), currency = str(b.currency).toUpperCase(), reference = line(b.reference, 80), validUntil = str(b.validUntil), leadDays = Math.round(Number(b.leadDays) || 0);
            if (!s) throw new HttpError(400, 'Choose a supplier that was asked.'); if (!/^[A-Z]{3}$/.test(currency)) throw new HttpError(400, 'Choose the currency.'); if (reference.length < 2) throw new HttpError(400, 'Enter the reference of the quote or the email.');
            if (!DATE.test(validUntil) || validUntil < today()) throw new HttpError(400, 'Enter until when the price holds: today or later.'); if (leadDays < 0 || leadDays > 2000) throw new HttpError(400, 'Enter the delivery time in days.');
            const rate = currency === str(d.currency) ? 1 : await fxRate(currency, str(d.currency)), lines: Obj[] = objs(b.lines).map((x) => ({ code: str(x.code), price: r2(Number(x.price)) })).filter((x) => objs(d.items).some((i) => str(i.code) === x.code) && Number(x.price) > 0).map((x) => ({ ...x, amount: r2(Number(x.price) * rate) }));
            if (!lines.length) throw new HttpError(400, 'Enter at least one price.'); sure(b, 'the prices agree with what the supplier sent');
            const file = str(b.file), fileName = file ? await (await import('./prjFiles')).fileFor(ctx, file, [doc.id]) : '';
            const prices = objs(d.prices).filter((p) => str(p.vendorId) !== str(s.vendorId));
            await put(ctx, doc, { prices: [...prices, { vendorId: s.vendorId, name: s.name, currency, rate, reference, validUntil, leadDays, lines, file, fileName, note: line(b.note, 300), byName: nameOfUser(ctx.me), by: ctx.uid, at: nowIso() }] as unknown as Fields[] }, 'price recorded', `${str(s.name)}, ${reference}`);
            return { ok: true };
        }),
    ],
    // What goes into the scope: the middle of the prices, or the price of one supplier.
    'POST /api/org/prj/quotes/use': [
        orgRoute('org.prj.quotes.use', 'PRJ.idea', async (ctx) => {
            const doc = await openRequest(ctx, ctx.body.id), d = doc.data, b = ctx.body, idea = await load(ctx, d.ideaId), x = idea.data;
            if (str(d.status) !== 'open') throw new HttpError(409, 'This request is closed.');
            if (str(d.managerUid) !== ctx.uid) { if (!solo(ctx, d)) throw new HttpError(403, 'The project manager puts prices into the scope.'); bypass(ctx, 'prj.quotes.use'); }
            if (str(x.status) !== 'case') throw new HttpError(409, 'The business case is not being written now.');
            const [{ rules }, { rules: fin }] = await Promise.all([ideaRules(ctx.orgId), financeRules(ctx.orgId)]), c = readCase(x.case, rules.scope, fin), used: Obj[] = []; let few = false;
            for (const i of objs(d.items)) {
                const all = objs(d.prices).flatMap((p) => objs(p.lines).filter((l) => str(l.code) === str(i.code)).map((l) => ({ vendorId: str(p.vendorId), amount: Number(l.amount), price: Number(l.price), p }))), pick = str(o(b.picks)[str(i.code)]) || 'middle';
                if (!all.length) throw new HttpError(409, `${str(i.label)} has no price yet.`);
                few ||= all.length < (Number(d.minQuotes) || 1);
                const sorted = all.map((a) => a.amount).sort((p, q) => p - q), mid = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : r2((sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2), one = all.find((a) => a.vendorId === pick);
                if (pick !== 'middle' && !one) throw new HttpError(400, `${str(i.label)}: choose one of its prices.`);
                const amount = pick === 'middle' ? mid : one!.amount, [pid, code] = str(i.code).split('.'), row = c.proposals.find((y) => y.id === pid)?.lines.find((l) => l.code === code);
                // Every price stays on the scope line as an option. The one chosen gives the amount.
                if (row) { const got = all.map((a, k): QuoteRow => ({ id: `r${doc.id.slice(-6)}${k + 1}`, supplier: str(a.p.name), reference: str(a.p.reference), price: a.price, currency: str(a.p.currency), rate: Number(a.p.rate) || 1, amount: a.amount, validUntil: str(a.p.validUntil), leadDays: Number(a.p.leadDays) || 0, file: str(a.p.file), fileName: str(a.p.fileName), byName: str(a.p.byName), request: doc.id })); row.quotes = [...row.quotes, ...got].slice(-12); row.quote = true; row.amount = amount; row.pick = pick === 'middle' ? (all.length > 1 ? 'middle' : got[0].id) : got[all.indexOf(one!)].id; if (row.pick === 'middle' && row.quotes.length > got.length) row.quotes = got; }
                used.push({ code: str(i.code), amount, pick, prices: all.length });
            }
            const why = few ? reason(b, `Fewer than ${Number(d.minQuotes) || 1} prices came in. Say why that is enough`) : '';
            sure(b, 'these prices fit the scope');
            const money = caseBudget(readCase(c, rules.scope, fin), 0);
            await save(ctx, idea.id, idea, { ...x, case: readCase(c, rules.scope, fin) as unknown as Fields, budget: { ...o(x.budget), ...money, study: Number(o(x.budget).study) || 0, total: r2(money.total + (Number(o(x.budget).study) || 0)) }, size: sizeOf(money.total, Array.isArray(x.risks) ? x.risks.map(str) : [], rules) }, 'budgetary prices used', `${doc.id}${why ? `: ${why}` : ''}`);
            await put(ctx, (await getDoc(at(ctx.orgId, doc.id)))!, { status: 'done', used: used as unknown as Fields[] }, 'prices used', why);
            return { ok: true };
        }),
    ],
    'POST /api/org/prj/quotes/cancel': [
        orgRoute('org.prj.quotes.cancel', 'PRJ.idea', async (ctx) => {
            const doc = await openRequest(ctx, ctx.body.id);
            if (str(doc.data.status) !== 'open' || (str(doc.data.managerUid) !== ctx.uid && !solo(ctx, doc.data))) throw new HttpError(403, 'The project manager cancels an open request.');
            const why = reason(ctx.body, 'Give the reason'); await put(ctx, doc, { status: 'cancelled' }, 'cancelled', why); return { ok: true };
        }),
    ],
};
