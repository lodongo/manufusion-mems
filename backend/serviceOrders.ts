import { HttpError, getDoc, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { orgUsers, record } from './org';
import { nextOrgCounter } from './positions';
import { onRecord } from './recordLock';
import { can, requireProcurement } from './procurementSetup';
import { bypass } from './testModeCore';
import { isTest, testMark } from './testRecords';
import { accessFlags, baseOf, ccOf, cleanText, DELIVERING, loadPo, mutate, nameOfUser, needOwner, oneLine, ordersPath, ownedCostCenters, ownerOf, poScope, poTypeOf, requesterIds, resolvePo, unitsOf, userHolds, versionsOf, type Access } from './purchaseOrders';
import { inForce, o, objs, TERMS_ID, termsFor, termsPath } from './serviceTerms';
import { goodDay, levelResults, priceEntry, r2, readEntry, spanOf, personKey, type Priced, type PricedTime, type Terms } from '../src/shared/serviceRates';

// ---------------------------------------------------------------------------
// Service orders paid by rate card, for one job or as a framework that runs for months.
//
//   procurement_orders/{PO}.servicePlan          the terms frozen on the order: dates, who enters hours, rates, levels
//   organizations/{org}/service_jobs/SJB_########        one job released on the order, with its own limit and times
//   organizations/{org}/service_timesheets/TMS_########  hours and costs of a job: submitted, confirmed, returned
//
// The order is approved once for its highest value. The owner of the cost center releases each job with a limit taken
// from what is still free. Hours are entered by the supplier or by us, and somebody else confirms them. Confirmed hours
// are deducted from the job and the order. They are paid only through a service receipt, which the cost center owner accepts.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
export const jobsPath = (orgId: string) => `organizations/${orgId}/service_jobs`;
export const sheetsPath = (orgId: string) => `organizations/${orgId}/service_timesheets`;
export const JOB_ID = /^SJB_\d{8}$/;
const SHEET_ID = /^TMS_\d{8}$/;
export const JOB_STATUS: Record<string, string> = { released: 'Released', finished: 'Finished, to be checked', closed: 'Closed', cancelled: 'Cancelled' };
export const SHEET_STATUS: Record<string, string> = { submitted: 'Waits for confirmation', confirmed: 'Confirmed', returned: 'Returned', withdrawn: 'Withdrawn' };
const OPEN_JOB = ['released', 'finished'];
const COUNTS = ['submitted', 'confirmed'];
export type By = { uid: string; name: string };
export interface Plan { kind: 'framework' | 'job'; termsId: string; termsTitle: string; start: string; end: string; entry: 'supplier' | 'ours' | 'both'; terms: Terms }
export const planOf = (d: Obj): Plan | null => (str(o(d.servicePlan).termsId) ? (d.servicePlan as unknown as Plan) : null);
const today = () => nowIso().slice(0, 10);
const reasonOf = (b: Obj, min = 10) => { const r = cleanText(b.reason).slice(0, 400); if (r.length < min) throw new HttpError(400, `Give a reason of at least ${min} characters.`); return r; };
export const zoneOf = (org: Doc) => { const z = str(org.data.timeZone) || str(org.data.timezone) || 'UTC'; try { new Intl.DateTimeFormat('en', { timeZone: z }); return z; } catch { return 'UTC'; } };
export const push = (d: Obj, by: By, action: string, note = '') => [...objs(d.history), { at: nowIso(), by: by.uid, byName: by.name, action, note: note.slice(0, 380) }];
/** The version of an order the supplier works on. A draft amendment does not replace it. */
export async function liveOrder(orgId: string, base: string): Promise<Doc | null> { return (await versionsOf(orgId, base)).filter((p) => DELIVERING.includes(str(p.data.status))).at(-1) ?? null; }
/** All changes of jobs and hours of one supplier wait for each other, so a person's hours are never counted twice. */
export const serviceLock = <T>(orgId: string, vendorId: string, by: string, fn: () => Promise<T>) => onRecord(`organizations/${orgId}/service_locks/${vendorId}`, by, 'This work', fn);
export async function saveDoc(path: string, doc: Doc, next: Obj) { if (!(await writeDoc(path, { ...doc.data, ...next, updatedAt: nowIso(), version: (Number(doc.data.version) || 1) + 1 } as Doc['data'], { updateTime: doc.updateTime }))) throw new HttpError(409, 'Someone else just changed this. Load it again.'); }

export const receiptSheets = (po: Obj): Set<string> => new Set(objs(po.receipts).filter((r) => ['submitted', 'accepted'].includes(str(r.status))).flatMap((r) => (Array.isArray(r.timesheetIds) ? r.timesheetIds.map(str) : [])));
const valueOf = (t: Doc) => Number(o(t.data.priced).total) || 0;
export interface Balance { total: number; accepted: number; waiting: number; confirmed: number; reserved: number; free: number; hours: number }
/** Where the money of an order line stands. Every amount sits in exactly one place. */
export function balanceOf(po: Obj, lineNo: number, jobs: Doc[], sheets: Doc[]): Balance {
    const l = objs(po.lines).find((x) => Number(x.no) === lineNo) ?? {}, total = Number(l.total) || r2((Number(l.quantity) || 0) * (Number(l.netUnitPrice) || 0)), billed = receiptSheets(po);
    const on = (s: string) => r2(objs(po.receipts).filter((r) => str(r.status) === s).flatMap((r) => objs(r.lines)).filter((x) => Number(x.no) === lineNo).reduce((t, x) => t + (Number(x.amount) || 0), 0));
    const mine = sheets.filter((t) => Number(t.data.lineNo) === lineNo && str(t.data.status) === 'confirmed'), accepted = on('accepted'), waiting = on('submitted');
    const confirmed = r2(mine.filter((t) => !billed.has(t.id)).reduce((s, t) => s + valueOf(t), 0));
    const reserved = r2(jobs.filter((j) => Number(j.data.lineNo) === lineNo && OPEN_JOB.includes(str(j.data.status))).reduce((s, j) => s + Math.max(0, (Number(j.data.limitValue) || 0) - mine.filter((t) => str(t.data.jobId) === j.id).reduce((x, t) => x + valueOf(t), 0)), 0));
    return { total, accepted, waiting, confirmed, reserved, free: r2(total - accepted - waiting - confirmed - reserved), hours: r2(mine.reduce((s, t) => s + (Number(o(t.data.priced).totalHours) || 0), 0)) };
}
export async function workOf(orgId: string, base: string) {
    const [jobs, sheets] = await Promise.all([listDocs(jobsPath(orgId)), listDocs(sheetsPath(orgId))]);
    return { jobs: jobs.filter((j) => str(j.data.poBase) === base), sheets: sheets.filter((t) => str(t.data.poBase) === base), all: sheets };
}

// ----- Who may do what -----

/** One person alone may play every part of a test purchase, never of a real one. */
const solo = (ctx: OrgContext, po: Obj) => ctx.testMode === true && isTest(po);
interface Eye { solo: boolean; acc: Access; owned: Set<string>; requester: boolean }
async function eyeOf(ctx: OrgContext, po: Obj): Promise<Eye> { const owned = ownedCostCenters(await unitsOf(ctx.orgId), ctx.me), acc = accessFlags({ ...ctx, testMode: false }, po, await poScope(ctx), owned); return { solo: solo(ctx, po), acc, owned, requester: acc.requester }; }
const boughtIt = (ctx: OrgContext, po: Obj) => [ownerOf(po), str(po.createdBy)].includes(ctx.uid);
const mayRelease = (ctx: OrgContext, e: Eye, po: Obj, cc: string) => can(ctx, 'PRC.service.accept') && (e.solo || (e.owned.has(cc) && !boughtIt(ctx, po)));
const onJob = (ctx: OrgContext, e: Eye, j: Obj) => e.solo || str(j.supervisorUid) === ctx.uid || e.requester || e.owned.has(str(j.costCenterId));
export function sheetCan(ctx: OrgContext, e: Eye, po: Obj, j: Obj, t: Obj) {
    const part = onJob(ctx, e, j) && (can(ctx, 'PRC.service.time') || can(ctx, 'PRC.service.accept'));
    return { confirm: str(t.status) === 'submitted' && part && (e.solo || (str(t.enteredBy) !== ctx.uid && !boughtIt(ctx, po))), withdraw: str(t.status) === 'submitted' && str(t.enteredBy) === ctx.uid };
}
function jobCan(ctx: OrgContext, e: Eye, po: Obj, j: Obj, p: Plan) {
    const open = OPEN_JOB.includes(str(j.status)), part = onJob(ctx, e, j) && can(ctx, 'PRC.service.time'), rel = mayRelease(ctx, e, po, str(j.costCenterId));
    return { times: str(j.status) === 'released' && part, hours: open && part && p.entry !== 'supplier', close: str(j.status) === 'finished' && (part || rel), reopen: str(j.status) === 'finished' && (part || rel), raise: open && rel, cancel: str(j.status) === 'released' && rel };
}

// ----- Orders -----

export function planProblems(p: Plan, d: Obj, termsDoc: Doc | null): string[] {
    const out: string[] = [];
    if (!termsDoc || str(termsDoc.data.status) !== 'approved') out.push('The service terms are not in force any more. Choose others.');
    else if (str(termsDoc.data.validFrom) > p.start || str(termsDoc.data.validTo) < p.end) out.push(`The service terms hold from ${str(termsDoc.data.validFrom)} to ${str(termsDoc.data.validTo)}, which does not cover the order.`);
    if (p.terms.currency !== str(d.currency)) out.push(`The rates are in ${p.terms.currency}, the order is in ${str(d.currency)}.`);
    if (p.end < today()) out.push('The period of this order has ended.');
    return out;
}
export async function planCheck(orgId: string, d: Obj): Promise<{ ok: boolean; text: string } | null> {
    const p = planOf(d);
    if (!p) return null;
    const bad = planProblems(p, d, await getDoc(`${termsPath(orgId)}/${p.termsId}`));
    return { ok: !bad.length, text: bad.join(' ') || `${p.kind === 'framework' ? 'Framework order' : 'One job'} at the rates of ${p.termsId}, ${p.start} to ${p.end}. The order value is the most that can be spent.` };
}

// ----- Jobs and hours, shared by our people and the supplier's page -----

export async function jobAt(orgId: string, id: string) { const j = JOB_ID.test(id) ? await getDoc(`${jobsPath(orgId)}/${id}`) : null; if (!j) throw new HttpError(404, 'Job not found.'); return j; }
/** Stamps when the supplier responded, arrived or finished. Each step once, in order, never in the future. */
export async function stampJob(org: Doc, id: string, step: string, at: string, by: By, source: 'supplier' | 'ours', note: string) {
    const KEY: Record<string, string> = { respond: 'respondedAt', arrive: 'arrivedAt', finish: 'finishedAt' }, key = KEY[step], first = await jobAt(org.id, id);
    if (!key) throw new HttpError(400, 'Choose what happened.');
    return serviceLock(org.id, str(first.data.vendorId), by.uid, async () => {
        const j = await jobAt(org.id, id), t = o(j.data.times), when = Date.parse(at);
        if (str(j.data.status) !== 'released') throw new HttpError(409, 'This job is not open any more.');
        if (str(t[key])) throw new HttpError(409, 'This was already recorded.');
        const before = Math.max(...[t.calledAt, t.respondedAt, t.arrivedAt].map((x) => Date.parse(str(x)) || 0)), iso = new Date(when || 0).toISOString();
        if (!(when > 0) || when > Date.now() + 60_000 || when < before) throw new HttpError(400, 'Enter a time after the step before and not in the future.');
        if (step === 'finish' && note.length < 10) throw new HttpError(400, 'Say what was done (at least 10 characters).');
        await saveDoc(`${jobsPath(org.id)}/${id}`, j, { times: { ...t, [key]: iso }, timesBy: { ...o(j.data.timesBy), [key]: { by: by.uid, name: by.name, source } }, ...(step === 'finish' ? { status: 'finished', workDone: note } : {}), history: push(j.data, by, step === 'respond' ? 'accepted by the supplier' : step === 'arrive' ? 'supplier on site' : 'work finished', note) });
        return { ok: true, id };
    });
}
/** Hours of the same people that already count elsewhere at this supplier. */
function priorOf(all: Doc[], vendorId: string, people: Set<string>, without: string) {
    return all.filter((t) => t.id !== without && str(t.data.vendorId) === vendorId && COUNTS.includes(str(t.data.status))).flatMap((t) => (objs(o(t.data.priced).time) as unknown as PricedTime[]).filter((x) => people.has(personKey(x.person))).map((x) => ({ ...x, sheet: t.id })));
}
/** Reads and prices an entry against the order's frozen terms, the job, and every other timesheet of these people. */
function valued(raw: Obj, p: Plan, job: Obj, vendorId: string, all: Doc[], without: string): { entry: Obj; priced: Priced; from: string; to: string } {
    let entry;
    try { entry = readEntry(raw, p.terms); } catch (e) { throw new HttpError(400, e instanceof Error ? e.message : 'Check the hours.'); }
    const days = [...entry.time.map((t) => t.date), ...entry.other.map((t) => t.date)].sort(), started = str(o(job.times).calledAt).slice(0, 10), last = days.at(-1) ?? today(), first = days[0] ?? today();
    if (first < p.start || last > p.end) throw new HttpError(400, `The order covers work from ${p.start} to ${p.end}.`);
    if (last > today()) throw new HttpError(400, 'Work cannot be entered before it is done.');
    if (first < started) throw new HttpError(400, `The job was released on ${started}. Earlier work does not belong to it.`);
    const prior = priorOf(all, vendorId, new Set(entry.time.map((t) => personKey(t.person))), without);
    for (const t of entry.time) { const [a, b] = spanOf(t), hit = prior.find((x) => { const [c, d] = spanOf(x); return personKey(x.person) === personKey(t.person) && a < d && c < b; }); if (hit) throw new HttpError(409, `${t.person} is already on ${hit.sheet} for ${hit.date} ${hit.start} to ${hit.end}. The same time is paid once.`); }
    return { entry: entry as unknown as Obj, priced: priceEntry(p.terms, entry, prior), from: first, to: last };
}
function needRoom(job: Obj, jobId: string, sheets: Doc[], priced: Priced, without: string) {
    const mine = sheets.filter((t) => t.id !== without && str(t.data.jobId) === jobId && COUNTS.includes(str(t.data.status))), used = r2(mine.reduce((s, t) => s + valueOf(t), 0)), hours = r2(mine.reduce((s, t) => s + (Number(o(t.data.priced).totalHours) || 0), 0));
    if (r2(used + priced.total) > (Number(job.limitValue) || 0) + 0.01) throw new HttpError(409, `This is above the limit of the job: ${r2((Number(job.limitValue) || 0) - used).toLocaleString('en')} ${str(job.currency)} is left. The cost center owner can raise the limit first.`);
    if (Number(job.limitHours) > 0 && r2(hours + priced.totalHours) > Number(job.limitHours) + 0.01) throw new HttpError(409, `This is above the hours released: ${r2(Number(job.limitHours) - hours)} are left. The cost center owner can raise the limit first.`);
}
export async function submitSheet(org: Doc, jobId: string, body: Obj, by: By, source: 'supplier' | 'ours', mark: (po: Obj) => Obj, files: (id: string) => Promise<Obj[]>) {
    const first = await jobAt(org.id, jobId);
    return serviceLock(org.id, str(first.data.vendorId), by.uid, async () => {
        const job = await jobAt(org.id, jobId), base = str(job.data.poBase), po = await liveOrder(org.id, base), p = po ? planOf(po.data) : null;
        if (!po || !p) throw new HttpError(409, 'The order of this job is not in force.');
        if (!OPEN_JOB.includes(str(job.data.status))) throw new HttpError(409, 'This job is not open any more.');
        if (source === 'supplier' ? p.entry === 'ours' : p.entry === 'supplier') throw new HttpError(409, source === 'supplier' ? 'On this order the buyer enters the hours.' : 'On this order the supplier enters the hours.');
        if (!str(o(job.data.times).arrivedAt) && !str(o(job.data.times).finishedAt)) throw new HttpError(409, 'Record the arrival first. Hours count from then.');
        const { jobs, sheets, all } = await workOf(org.id, base); void jobs;
        const v = valued(body, p, job.data, str(job.data.vendorId), all, '');
        needRoom(job.data, jobId, sheets, v.priced, '');
        const id = `TMS_${String(await nextOrgCounter(org.id, 'tmsDocSeq')).padStart(8, '0')}`, at = nowIso(), stored = await files(id);
        const data = { id, jobId, jobTitle: str(job.data.title), poId: po.id, poBase: base, lineNo: Number(job.data.lineNo), vendorId: str(job.data.vendorId), vendorName: str(job.data.vendorName), costCenterId: str(job.data.costCenterId), currency: p.terms.currency, status: 'submitted', source, entry: v.entry, priced: v.priced, claimed: { total: v.priced.total, hours: v.priced.totalHours }, periodFrom: v.from, periodTo: v.to, note: cleanText(body.note).slice(0, 400), files: stored, enteredBy: by.uid, enteredByName: by.name, supervisorUid: str(job.data.supervisorUid), ...mark(po.data), createdBy: by.uid, createdByName: by.name, createdAt: at, updatedAt: at, version: 1, history: push({}, by, 'entered', `${v.priced.totalHours} h, ${v.priced.total}`) };
        if (!(await writeDoc(`${sheetsPath(org.id)}/${id}`, data as unknown as Doc['data'], { exists: false }))) throw new HttpError(409, 'Try again in a moment.');
        return { ok: true, id, total: v.priced.total };
    });
}
/** What an entry would cost now, before it is sent. */
export async function previewSheet(orgId: string, jobId: string, body: Obj) {
    const job = await jobAt(orgId, jobId), po = await liveOrder(orgId, str(job.data.poBase)), p = po ? planOf(po.data) : null;
    if (!p) throw new HttpError(409, 'The order of this job is not in force.');
    return valued(body, p, job.data, str(job.data.vendorId), await listDocs(sheetsPath(orgId)), str(body.without)).priced;
}
export function jobOut(j: Doc, p: { terms: Terms } | null, sheets: Doc[], zone: string) {
    const d = j.data, terms = p?.terms ?? null, times = o(d.times), mine = sheets.filter((t) => str(t.data.jobId) === j.id), done = mine.filter((t) => str(t.data.status) === 'confirmed');
    return {
        id: j.id, title: str(d.title), scope: str(d.scope), site: str(d.site), status: str(d.status), statusLabel: JOB_STATUS[str(d.status)] ?? str(d.status), priority: str(d.priority), priorityName: terms?.levels.find((l) => l.code === str(d.priority))?.name ?? '', poId: str(d.poId), poBase: str(d.poBase), lineNo: Number(d.lineNo), item: str(d.item), vendorName: str(d.vendorName), currency: str(d.currency), limitValue: Number(d.limitValue) || 0, limitHours: Number(d.limitHours) || 0,
        neededBy: str(d.neededBy), supervisorName: str(d.supervisorName), releasedByName: str(d.createdByName), releasedAt: str(d.createdAt), times, timesBy: o(d.timesBy), workDone: str(d.workDone), excused: d.excused === true, excuse: str(d.excuse), used: r2(done.reduce((s, t) => s + valueOf(t), 0)), usedHours: r2(done.reduce((s, t) => s + (Number(o(t.data.priced).totalHours) || 0), 0)), waiting: mine.filter((t) => str(t.data.status) === 'submitted').length,
        levels: terms && str(d.status) !== 'cancelled' ? levelResults(terms, str(d.priority), times as never, nowIso(), zone) : [],
    };
}
export function sheetOut(t: Doc) { const d = t.data; return { id: t.id, jobId: str(d.jobId), jobTitle: str(d.jobTitle), status: str(d.status), statusLabel: SHEET_STATUS[str(d.status)] ?? str(d.status), source: str(d.source), enteredByName: str(d.enteredByName), enteredAt: str(d.createdAt), periodFrom: str(d.periodFrom), periodTo: str(d.periodTo), currency: str(d.currency), entry: o(d.entry), priced: d.priced, claimed: o(d.claimed), note: str(d.note), files: objs(d.files), decidedByName: str(d.decidedByName), decidedAt: str(d.decidedAt), decisionNote: str(d.decisionNote) }; }
/** Emails the supplier about a job. A missing email service never blocks the work. */
async function tell(ctx: OrgContext, po: Doc, subject: string, text: string): Promise<string> {
    try {
        const { mailerReady, esc } = await import('./purchaseOrders'), { mailTo } = await import('./testRecords'), v = await getDoc(`organizations/${ctx.orgId}/vendors/${str(po.data.vendorId)}`), to = mailTo(po.data, str(o(v?.data.contact).email));
        if (!to || !(await mailerReady())) return 'The supplier was not told by email. Tell them directly.';
        const { orderLink } = await import('./supplierDesk'), { sendSupplierEmail } = await import('./supplierQuote'), link = await orderLink(ctx.orgId, po.data, po.id, ctx.uid);
        try { await sendSupplierEmail(to, subject, `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:600px"><p>Dear ${esc(str(v?.data.legalName))},</p><p>${esc(text)}</p>${link.html}</div>`); } catch (e) { await link.drop(); throw e; }
        return '';
    } catch { return 'The email to the supplier could not be sent. Tell them directly.'; }
}
const me = (ctx: OrgContext): By => ({ uid: ctx.uid, name: nameOfUser(ctx.me) });
async function sheetFiles(ctx: OrgContext, id: string) { const { cleanFile, storeFiles } = await import('./poFinance'), list = objs(ctx.body.files); if (list.length > 5) throw new HttpError(400, 'Attach up to 5 documents.'); const f = list.map((x) => cleanFile({ ...x, kind: 'timesheet' }, ['timesheet'])); return f.length ? storeFiles(ctx, id, f, id) : []; }

/** People who may confirm one timesheet: supervisor, requester and cost center owner, never whoever entered it or the buyer. */
export async function hoursDeciders(orgId: string, t: Obj): Promise<Set<string>> {
    const [po, units, users] = await Promise.all([liveOrder(orgId, str(t.poBase)), unitsOf(orgId), orgUsers(orgId)]), out = new Set<string>();
    if (!po) return out;
    const asked = new Set(requesterIds(po.data));
    for (const u of users) {
        if (str(u.data.status) === 'disabled' || [str(t.enteredBy), ownerOf(po.data), str(po.data.createdBy)].includes(u.id)) continue;
        if (str(t.supervisorUid) !== u.id && !asked.has(u.id) && !ownedCostCenters(units, u).has(str(t.costCenterId))) continue;
        if ((await userHolds(orgId, u, 'PRC.service.time')) || (await userHolds(orgId, u, 'PRC.service.accept'))) out.add(u.id);
    }
    return out;
}

export const serviceOrderRoutes = {
    // The terms a service order can use, and the plan it has.
    'POST /api/org/procurement/orders/service/plan/options': [
        orgRoute('org.procurement.orders.service.plan.options', 'PRC.po.manage', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id)), cats = Array.from(new Set(objs(doc.data.lines).map((l) => str(l.categoryCode)).filter(Boolean)));
            return { currency: str(doc.data.currency), terms: (await termsFor(ctx.orgId, str(doc.data.vendorId), cats, str(doc.data.currency))).map((x) => ({ id: x.id, title: str(x.data.title), validFrom: str(x.data.validFrom), validTo: str(x.data.validTo), terms: x.data.terms, paymentTermsLabel: str(x.data.paymentTermsLabel) })) };
        }),
    ],
    'POST /api/org/procurement/orders/service/plan': [
        orgRoute('org.procurement.orders.service.plan', 'PRC.po.manage', async (ctx) => {
            requireProcurement(ctx);
            const doc = await loadPo(ctx, str(ctx.body.id)), b = ctx.body, clear = b.clear === true, terms = clear || !TERMS_ID.test(str(b.termsId)) ? null : await getDoc(`${termsPath(ctx.orgId)}/${str(b.termsId)}`);
            if (!clear && (!terms || !inForce(terms.data))) throw new HttpError(400, 'Choose service terms that are in force.');
            const kind = str(b.kind) === 'framework' ? 'framework' as const : 'job' as const, start = str(b.start), end = str(b.end), entry = str(b.entry);
            if (!clear && (!goodDay(start) || !goodDay(end) || end < start || end < today())) throw new HttpError(400, 'Enter the period of the order.');
            if (!clear && Date.parse(end) - Date.parse(start) > 3 * 366 * 86_400_000) throw new HttpError(400, 'A framework order runs for at most three years.');
            if (!clear && !['supplier', 'ours', 'both'].includes(entry)) throw new HttpError(400, 'Choose who enters the hours.');
            return mutate(ctx, 'po', doc.id, 'service.plan', async (d) => {
                needOwner(ctx, d);
                if (!['draft', 'validated'].includes(str(d.status))) throw new HttpError(409, 'This is set before the order is confirmed for approval.');
                if ((str(d.poType) || poTypeOf(objs(d.lines))) !== 'service') throw new HttpError(409, 'Only a service order uses a rate card.');
                if (str(d.amendOf) && planOf(d) && (clear || (terms && terms.id !== planOf(d)!.termsId && (await workOf(ctx.orgId, baseOf(doc.id))).sheets.some((t) => COUNTS.includes(str(t.data.status)) && !receiptSheets(d).has(t.id))))) throw new HttpError(409, 'Hours of this order are not paid yet. Pay them before the rates change.');
                if (clear) return { patch: { status: 'draft', validation: null, rev: (Number(d.rev) || 0) + 1, servicePlan: null }, event: 'rate card removed', label: 'Rate card removed' };
                if (str(terms!.data.vendorId) !== str(d.vendorId)) throw new HttpError(400, 'These terms belong to another supplier.');
                const { lineRules } = await import('./unitRules'), ruleOf = await lineRules(ctx.orgId, objs(d.lines)), whole = objs(d.lines).find((l) => ruleOf(l).partial === 'none');
                if (whole) throw new HttpError(409, `Line ${Number(whole.no)} is ordered in ${str(whole.unit)}, which is received in full only. Hours are received in parts.`);
                if (objs(d.lines).some((l) => objs(l.milestones).length)) throw new HttpError(409, 'This order is paid by milestone. Remove the milestones first.');
                const plan: Plan = { kind, termsId: terms!.id, termsTitle: str(terms!.data.title), start, end, entry: entry as Plan['entry'], terms: terms!.data.terms as unknown as Terms }, bad = planProblems(plan, d, terms);
                if (bad.length) throw new HttpError(409, bad.join(' '));
                return { patch: { status: 'draft', validation: null, rev: (Number(d.rev) || 0) + 1, servicePlan: { ...plan, by: ctx.uid, at: nowIso() }, paymentTermsCode: str(terms!.data.paymentTermsCode), paymentTermsLabel: str(terms!.data.paymentTermsLabel) }, event: kind === 'framework' ? 'framework order set' : 'rate card set', note: `${terms!.id}, ${start} to ${end}, hours entered by ${entry === 'both' ? 'the supplier or us' : entry === 'ours' ? 'us' : 'the supplier'}`, label: 'Rate card set' };
            });
        }),
    ],
    // Everything about the work on one order.
    'POST /api/org/procurement/orders/service/work': [
        orgRoute('org.procurement.orders.service.work', 'PRC.case.view', async (ctx) => {
            const id = str(ctx.body.jobId) ? str((await jobAt(ctx.orgId, str(ctx.body.jobId))).data.poBase) : str(ctx.body.id), base = baseOf(id), po = (await liveOrder(ctx.orgId, base)) ?? (await resolvePo(ctx.orgId, id));
            if (!po) throw new HttpError(404, 'Purchase order not found.');
            const e = await eyeOf(ctx, po.data), { jobs, sheets } = await workOf(ctx.orgId, base), super_ = ctx.role === 'org_super_admin';
            if (!e.acc.any && !super_ && !jobs.some((j) => str(j.data.supervisorUid) === ctx.uid)) throw new HttpError(404, 'Purchase order not found.');
            const p = planOf(po.data);
            if (!p) return { plan: null };
            const zone = zoneOf(ctx.org), live = DELIVERING.includes(str(po.data.status)), lines = objs(po.data.lines).map((l) => ({ no: Number(l.no), item: str(l.itemName) || str(l.requirement), costCenterId: ccOf(l), balance: balanceOf(po.data, Number(l.no), jobs, sheets), canRelease: live && p.end >= today() && mayRelease(ctx, e, po.data, ccOf(l)) }));
            const own = e.acc.any || super_ ? jobs : jobs.filter((j) => str(j.data.supervisorUid) === ctx.uid), ids = new Set(own.map((j) => j.id)), billed = receiptSheets(po.data);
            await record(ctx, 'org.procurement.order.service.view', po.id, `${own.length} job(s)`);
            return {
                plan: { ...p, by: undefined }, orderId: po.id, status: str(po.data.status), currency: str(po.data.currency), live, daysLeft: Math.ceil((Date.parse(p.end) - Date.parse(today())) / 86_400_000), lines, finished: o(po.data.finished),
                jobs: own.map((j) => ({ ...jobOut(j, p, sheets, zone), can: jobCan(ctx, e, po.data, j.data, p) })).sort((a, b) => b.id.localeCompare(a.id)),
                sheets: sheets.filter((t) => ids.has(str(t.data.jobId))).map((t) => ({ ...sheetOut(t), billed: billed.has(t.id), can: sheetCan(ctx, e, po.data, jobs.find((j) => j.id === str(t.data.jobId))?.data ?? {}, t.data) })).sort((a, b) => b.id.localeCompare(a.id)),
                can: { finish: live && can(ctx, 'PRC.po.manage') && e.acc.owner },
            };
        }),
    ],
    'POST /api/org/procurement/service/supervisors': [
        orgRoute('org.procurement.service.supervisors', 'PRC.service.accept', async (ctx) => {
            requireProcurement(ctx);
            const out: Obj[] = [];
            for (const u of await orgUsers(ctx.orgId)) if (str(u.data.status) !== 'disabled' && (await userHolds(ctx.orgId, u, 'PRC.service.time'))) out.push({ uid: u.id, name: nameOfUser(u) });
            return { items: out.sort((a, b) => str(a.name).localeCompare(str(b.name))) };
        }),
    ],
    // The cost center owner releases a job within what is free on the order.
    'POST /api/org/procurement/service/jobs/release': [
        orgRoute('org.procurement.service.jobs.release', 'PRC.service.accept', async (ctx) => {
            requireProcurement(ctx);
            const b = ctx.body, base = baseOf(str(b.orderId)), first = await liveOrder(ctx.orgId, base);
            if (!first) throw new HttpError(409, 'Jobs are released on an approved order.');
            if (!str(first.data.sentAt)) throw new HttpError(409, 'Send the order to the supplier first.');
            const title = oneLine(b.title, 120), scope = cleanText(b.scope).slice(0, 1500), site = oneLine(b.site, 120), limitValue = r2(Number(b.limitValue)), limitHours = b.limitHours === '' || b.limitHours == null ? 0 : r2(Number(b.limitHours)), neededBy = str(b.neededBy);
            if (title.length < 3 || scope.length < 10) throw new HttpError(400, 'Enter a title and what must be done (at least 10 characters).');
            if (!(limitValue > 0)) throw new HttpError(400, 'Enter the most this job may cost.');
            if (!(limitHours >= 0) || limitHours > 100_000) throw new HttpError(400, 'Check the limit of hours.');
            if (b.confirm !== true) throw new HttpError(400, 'Confirm the release.');
            const sup = (await orgUsers(ctx.orgId)).find((u) => u.id === str(b.supervisorUid) && str(u.data.status) !== 'disabled');
            if (!sup || !(await userHolds(ctx.orgId, sup, 'PRC.service.time'))) throw new HttpError(400, 'Choose who supervises the work. That person needs the right to record and confirm hours.');
            const out = await serviceLock(ctx.orgId, str(first.data.vendorId), ctx.uid, async () => {
                const po = (await liveOrder(ctx.orgId, base))!, p = planOf(po.data), l = objs(po.data.lines).find((x) => Number(x.no) === Number(b.lineNo)), e = await eyeOf(ctx, po.data);
                if (!p || !l) throw new HttpError(409, 'This order has no rate card, or the line is not on it.');
                testMark(ctx, false, po.data);
                if (e.solo) bypass(ctx, 'prc.service.release_owner');
                if (!mayRelease(ctx, e, po.data, ccOf(l))) throw new HttpError(403, boughtIt(ctx, po.data) ? 'You prepared this order, so someone else must release its jobs.' : 'Only the owner of the cost center releases jobs.');
                if (!e.solo && [ownerOf(po.data), str(po.data.createdBy)].includes(sup.id)) throw new HttpError(400, 'The buyer of the order cannot supervise the work.');
                if (today() < p.start || today() > p.end) throw new HttpError(409, `The order covers work from ${p.start} to ${p.end}.`);
                if (neededBy && (!goodDay(neededBy) || neededBy < today() || neededBy > p.end)) throw new HttpError(400, `Enter a finish date between today and ${p.end}.`);
                if (!p.terms.levels.some((x) => x.code === str(b.priority))) throw new HttpError(400, 'Choose the service level.');
                const v = await getDoc(`organizations/${ctx.orgId}/vendors/${str(po.data.vendorId)}`), { needClear } = await import('./supplierScreening');
                if (!v || str(v.data.status) !== 'approved') throw new HttpError(409, 'The supplier is not approved now, so no job can start.');
                await needClear(ctx.orgId, v);
                const w = await workOf(ctx.orgId, base), bal = balanceOf(po.data, Number(l.no), w.jobs, w.sheets);
                if (limitValue > bal.free + 0.005) throw new HttpError(409, `Only ${bal.free.toLocaleString('en')} ${str(po.data.currency)} is free on this line. Close finished jobs, or ask for an amendment of the order.`);
                const id = `SJB_${String(await nextOrgCounter(ctx.orgId, 'sjbDocSeq')).padStart(8, '0')}`, at = nowIso(), by = me(ctx);
                if (!(await writeDoc(`${jobsPath(ctx.orgId)}/${id}`, { id, title, scope, site, poId: po.id, poBase: base, lineNo: Number(l.no), item: str(l.itemName) || str(l.requirement), requirementId: str(l.requirementId), vendorId: str(po.data.vendorId), vendorName: str(po.data.vendorName), currency: str(po.data.currency), costCenterId: ccOf(l), priority: str(b.priority), limitValue, limitHours, neededBy, supervisorUid: sup.id, supervisorName: nameOfUser(sup), status: 'released', times: { calledAt: at }, timesBy: {}, ...testMark(ctx, true, po.data), createdBy: by.uid, createdByName: by.name, createdAt: at, updatedAt: at, version: 1, history: push({}, by, 'released', `Up to ${limitValue} ${str(po.data.currency)}${limitHours ? `, ${limitHours} h` : ''}`) } as Doc['data'], { exists: false }))) throw new HttpError(409, 'Try again in a moment.');
                await record(ctx, 'org.procurement.service.job.release', id, `${title} on ${po.id}, up to ${limitValue} ${str(po.data.currency)}`);
                return { id, po, level: p.terms.levels.find((x) => x.code === str(b.priority))! };
            });
            const untold = await tell(ctx, out.po, `New job ${out.id} on order ${baseOf(out.po.id)}`, `Job ${out.id}, "${title}", is released on purchase order ${baseOf(out.po.id)}. Service level: ${out.level.name}${out.level.respond ? `, respond within ${out.level.respond} hour(s)` : ''}. Open the order to accept the job.`);
            return { ok: true, id: out.id, notice: untold };
        }),
    ],
    'POST /api/org/procurement/service/jobs/step': [
        orgRoute('org.procurement.service.jobs.step', 'PRC.service.time', async (ctx) => {
            const j = await jobAt(ctx.orgId, str(ctx.body.id)), po = await liveOrder(ctx.orgId, str(j.data.poBase));
            if (!po || !onJob(ctx, await eyeOf(ctx, po.data), j.data)) throw new HttpError(404, 'Job not found.');
            testMark(ctx, false, j.data);
            const out = await stampJob(ctx.org, j.id, str(ctx.body.step), str(ctx.body.at) || nowIso(), me(ctx), 'ours', cleanText(ctx.body.note).slice(0, 600));
            await record(ctx, 'org.procurement.service.job.step', j.id, `${str(ctx.body.step)} ${str(ctx.body.at)}`);
            return out;
        }),
    ],
    // Close, send back, raise the limit or cancel. A miss caused by us is excused, with a reason, and never counts against the supplier.
    'POST /api/org/procurement/service/jobs/act': [
        orgRoute('org.procurement.service.jobs.act', 'PRC.case.view', async (ctx) => {
            const b = ctx.body, action = str(b.action), first = await jobAt(ctx.orgId, str(b.id));
            const out = await serviceLock(ctx.orgId, str(first.data.vendorId), ctx.uid, async () => {
                const j = await jobAt(ctx.orgId, first.id), base = str(j.data.poBase), po = await liveOrder(ctx.orgId, base), p = po ? planOf(po.data) : null;
                if (!po || !p) throw new HttpError(409, 'The order of this job is not in force.');
                const e = await eyeOf(ctx, po.data), c = jobCan(ctx, e, po.data, j.data, p), w = await workOf(ctx.orgId, base), mine = w.sheets.filter((t) => str(t.data.jobId) === j.id), path = `${jobsPath(ctx.orgId)}/${j.id}`;
                if (!onJob(ctx, e, j.data)) throw new HttpError(404, 'Job not found.');
                testMark(ctx, false, j.data);
                const deny = () => { throw new HttpError(403, 'You cannot do this on the job now.'); };
                let patch: Obj, event: string, note = '';
                if (action === 'close') {
                    if (!c.close) deny();
                    if (mine.some((t) => str(t.data.status) === 'submitted')) throw new HttpError(409, 'Hours of this job still wait for confirmation. Decide on them first.');
                    if (b.confirm !== true) throw new HttpError(400, 'Confirm that the work is done and the times are right.');
                    const missed = levelResults(p.terms, str(j.data.priority), o(j.data.times) as never, nowIso(), zoneOf(ctx.org)).filter((x) => x.state === 'missed'), excused = b.excused === true;
                    if (excused && !missed.length) throw new HttpError(400, 'Nothing was missed on this job.');
                    note = excused ? reasonOf(b, 20) : cleanText(b.reason).slice(0, 400);
                    const quality = Number(b.quality);
                    if (![1, 2, 3, 4, 5].includes(quality)) throw new HttpError(400, 'Rate the work from 1 to 5.');
                    if (quality <= 2 && note.length < 10) throw new HttpError(400, 'Say what was wrong with the work (at least 10 characters).');
                    patch = { status: 'closed', closedAt: nowIso(), closedBy: ctx.uid, closedByName: nameOfUser(ctx.me), quality, qualityNote: note, excused, excuse: excused ? note : '', missed: missed.map((x) => x.key), levelsAgreed: levelResults(p.terms, str(j.data.priority), o(j.data.times) as never, nowIso(), zoneOf(ctx.org)).length }; event = 'closed';
                } else if (action === 'reopen') { if (!c.reopen) deny(); note = reasonOf(b); patch = { status: 'released', times: { ...o(j.data.times), finishedAt: '' } }; event = 'sent back to the supplier'; }
                else if (action === 'raise') {
                    if (!c.raise) deny();
                    note = reasonOf(b, 20);
                    const value = r2(Number(b.limitValue)), hours = b.limitHours === '' || b.limitHours == null ? 0 : r2(Number(b.limitHours)), bal = balanceOf(po.data, Number(j.data.lineNo), w.jobs, w.sheets), used = r2(mine.filter((t) => COUNTS.includes(str(t.data.status))).reduce((s, t) => s + valueOf(t), 0));
                    if (!(value >= used) || !(value > 0)) throw new HttpError(400, `The limit cannot be below the ${used} already used.`);
                    if (value - Number(j.data.limitValue) > bal.free + 0.005) throw new HttpError(409, `Only ${bal.free.toLocaleString('en')} ${str(j.data.currency)} more is free on the order.`);
                    if (!(hours >= 0)) throw new HttpError(400, 'Check the limit of hours.');
                    patch = { limitValue: value, limitHours: hours }; event = `limit changed from ${Number(j.data.limitValue)} to ${value}`;
                } else if (action === 'cancel') { if (!c.cancel) deny(); if (mine.some((t) => COUNTS.includes(str(t.data.status)))) throw new HttpError(409, 'Hours are recorded on this job. Finish and close it instead.'); note = reasonOf(b); patch = { status: 'cancelled' }; event = 'cancelled'; }
                else throw new HttpError(400, 'Choose what to do.');
                await saveDoc(path, j, { ...patch, history: push(j.data, me(ctx), event, note) });
                await record(ctx, `org.procurement.service.job.${action}`, j.id, `${event}. ${note}`.slice(0, 400));
                return { po, title: str(j.data.title), id: j.id };
            });
            const notice = action === 'cancel' ? await tell(ctx, out.po, `Job ${out.id} is cancelled`, `Job ${out.id}, "${out.title}", is cancelled. Please do not start it.`) : action === 'reopen' ? await tell(ctx, out.po, `Job ${out.id} is not finished yet`, `Job ${out.id}, "${out.title}", was checked and is not finished: ${str(ctx.body.reason)}`) : '';
            return { ok: true, id: out.id, notice };
        }),
    ],
    'POST /api/org/procurement/service/time/preview': [
        orgRoute('org.procurement.service.time.preview', 'PRC.service.time', async (ctx) => {
            const j = await jobAt(ctx.orgId, str(ctx.body.jobId)), po = await liveOrder(ctx.orgId, str(j.data.poBase));
            if (!po || !onJob(ctx, await eyeOf(ctx, po.data), j.data)) throw new HttpError(404, 'Job not found.');
            return previewSheet(ctx.orgId, j.id, ctx.body);
        }),
    ],
    'POST /api/org/procurement/service/time/enter': [
        orgRoute('org.procurement.service.time.enter', 'PRC.service.time', async (ctx) => {
            const j = await jobAt(ctx.orgId, str(ctx.body.jobId)), po = await liveOrder(ctx.orgId, str(j.data.poBase));
            if (!po || !onJob(ctx, await eyeOf(ctx, po.data), j.data)) throw new HttpError(404, 'Job not found.');
            if (!objs(ctx.body.files).length) throw new HttpError(400, 'Attach the timesheet signed by the supplier.');
            testMark(ctx, false, po.data);
            const out = await submitSheet(ctx.org, j.id, ctx.body, me(ctx), 'ours', (d) => testMark(ctx, true, d), (id) => sheetFiles(ctx, id));
            await record(ctx, 'org.procurement.service.time.enter', out.id, `${out.total} on ${j.id}`);
            return out;
        }),
    ],
    // Confirm as entered, confirm with corrections, or return. Only confirmed hours are deducted.
    'POST /api/org/procurement/service/time/decide': [
        orgRoute('org.procurement.service.time.decide', 'PRC.case.view', async (ctx) => {
            const b = ctx.body, action = str(b.action), first = SHEET_ID.test(str(b.id)) ? await getDoc(`${sheetsPath(ctx.orgId)}/${str(b.id)}`) : null;
            if (!first) throw new HttpError(404, 'Timesheet not found.');
            if (!['confirm', 'correct', 'return', 'withdraw'].includes(action)) throw new HttpError(400, 'Choose a decision.');
            return serviceLock(ctx.orgId, str(first.data.vendorId), ctx.uid, async () => {
                const t = (await getDoc(`${sheetsPath(ctx.orgId)}/${first.id}`))!, j = await jobAt(ctx.orgId, str(t.data.jobId)), po = await liveOrder(ctx.orgId, str(t.data.poBase)), p = po ? planOf(po.data) : null;
                if (!po || !p) throw new HttpError(409, 'The order of these hours is not in force.');
                const e = await eyeOf(ctx, po.data), c = sheetCan(ctx, e, po.data, j.data, t.data);
                if (!onJob(ctx, e, j.data) && str(t.data.enteredBy) !== ctx.uid) throw new HttpError(404, 'Timesheet not found.');
                if (str(t.data.status) !== 'submitted') throw new HttpError(409, 'These hours were already decided.');
                testMark(ctx, false, t.data);
                if (action === 'withdraw') { if (!c.withdraw) throw new HttpError(403, 'Only the person who entered these hours can withdraw them.'); await saveDoc(`${sheetsPath(ctx.orgId)}/${t.id}`, t, { status: 'withdrawn', history: push(t.data, me(ctx), 'withdrawn', reasonOf(b)) }); await record(ctx, 'org.procurement.service.time.withdraw', t.id, ''); return { ok: true, id: t.id, status: 'withdrawn' }; }
                if (e.solo) bypass(ctx, 'prc.service.time_independence');
                if (!c.confirm) throw new HttpError(403, str(t.data.enteredBy) === ctx.uid ? 'You entered these hours, so someone else must confirm them.' : 'You cannot confirm hours on this job.');
                const reason = action === 'confirm' ? cleanText(b.reason).slice(0, 400) : reasonOf(b), done = { decidedBy: ctx.uid, decidedByName: nameOfUser(ctx.me), decidedAt: nowIso(), decisionNote: reason };
                let patch: Obj;
                if (action === 'return') patch = { ...done, status: 'returned' };
                else {
                    if (b.confirm !== true) throw new HttpError(400, 'Confirm that this work was done.');
                    const w = await workOf(ctx.orgId, str(t.data.poBase)), v = valued(action === 'correct' ? o(b.entry) : o(t.data.entry), p, j.data, str(t.data.vendorId), w.all, t.id);
                    if (v.priced.total > (Number(o(t.data.claimed).total) || 0) + 0.01) throw new HttpError(400, 'A correction only lowers what was claimed. Return the hours if something is missing.');
                    needRoom(j.data, j.id, w.sheets, v.priced, t.id);
                    patch = { ...done, status: 'confirmed', entry: v.entry, priced: v.priced, periodFrom: v.from, periodTo: v.to };
                }
                await saveDoc(`${sheetsPath(ctx.orgId)}/${t.id}`, t, { ...patch, history: push(t.data, me(ctx), action === 'return' ? 'returned' : action === 'correct' ? 'confirmed with corrections' : 'confirmed', reason) });
                await record(ctx, `org.procurement.service.time.${action}`, t.id, `${str(j.data.title)}: ${Number(o(patch.priced ?? t.data.priced).total)} ${str(t.data.currency)}. ${reason}`.slice(0, 400));
                return { ok: true, id: t.id, status: str(patch.status) };
            });
        }),
    ],
    'POST /api/org/procurement/service/time/file': [
        orgRoute('org.procurement.service.time.file', 'PRC.case.view', async (ctx) => {
            const t = SHEET_ID.test(str(ctx.body.id)) ? await getDoc(`${sheetsPath(ctx.orgId)}/${str(ctx.body.id)}`) : null, po = t ? await resolvePo(ctx.orgId, str(t.data.poId)) : null, j = t ? await getDoc(`${jobsPath(ctx.orgId)}/${str(t.data.jobId)}`) : null;
            const ok = t && po && j && (ctx.role === 'org_super_admin' || (await eyeOf(ctx, po.data)).acc.any || str(j.data.supervisorUid) === ctx.uid), f = ok ? objs(t.data.files).find((x) => str(x.id) === str(ctx.body.fileId)) : null, file = f ? await getDoc(`organizations/${ctx.orgId}/procurement_files/${str(f.id)}`) : null;
            if (!file) throw new HttpError(404, 'File not found.');
            await record(ctx, 'org.procurement.service.time.file', t!.id, str(file.data.name));
            return { name: str(file.data.name), type: str(file.data.type), data: str(file.data.data) };
        }),
    ],
    // Jobs across orders: those I supervise, own or may follow.
    'POST /api/org/procurement/service/jobs/list': [
        orgRoute('org.procurement.service.jobs.list', 'PRC.case.view', async (ctx) => {
            requireProcurement(ctx);
            const [jobs, sheets, orders, scope, units] = await Promise.all([listDocs(jobsPath(ctx.orgId)), listDocs(sheetsPath(ctx.orgId)), listDocs(ordersPath(ctx.orgId)), poScope(ctx), unitsOf(ctx.orgId)]), owned = ownedCostCenters(units, ctx.me), zone = zoneOf(ctx.org), sees = new Map<string, { po: Doc; any: boolean }>();
            for (const x of orders) if (planOf(x.data) && !['draft', 'validated', 'superseded', 'returned'].includes(str(x.data.status))) sees.set(baseOf(x.id), { po: x, any: ctx.role === 'org_super_admin' || accessFlags({ ...ctx, testMode: false }, x.data, scope, owned).any });
            const mine = jobs.filter((j) => str(j.data.supervisorUid) === ctx.uid || sees.get(str(j.data.poBase))?.any);
            return {
                jobs: mine.map((j) => { const x = jobOut(j, planOf(sees.get(str(j.data.poBase))?.po.data ?? {}), sheets, zone); return { ...x, mine: str(j.data.supervisorUid) === ctx.uid, met: x.levels.filter((l) => l.state === 'met').length, missed: x.excused ? 0 : x.levels.filter((l) => l.state === 'missed').length }; }).sort((a, b) => b.id.localeCompare(a.id)),
                orders: Array.from(sees.entries()).filter(([, x]) => x.any && planOf(x.po.data)!.kind === 'framework').map(([base, x]) => { const p = planOf(x.po.data)!, j = jobs.filter((y) => str(y.data.poBase) === base), t = sheets.filter((y) => str(y.data.poBase) === base), b = objs(x.po.data.lines).map((l) => balanceOf(x.po.data, Number(l.no), j, t)), sum = (k: keyof Balance) => r2(b.reduce((s, y) => s + y[k], 0)); return { id: x.po.id, vendorName: str(x.po.data.vendorName), title: p.termsTitle, status: str(x.po.data.status), start: p.start, end: p.end, daysLeft: Math.ceil((Date.parse(p.end) - Date.parse(today())) / 86_400_000), currency: str(x.po.data.currency), total: sum('total'), spent: r2(sum('accepted') + sum('waiting') + sum('confirmed')), reserved: sum('reserved'), free: sum('free'), hours: sum('hours'), usedPct: sum('total') ? Math.round(((sum('total') - sum('free')) / sum('total')) * 100) : 0, openJobs: j.filter((y) => OPEN_JOB.includes(str(y.data.status))).length }; }),
            };
        }),
    ],
    // Ends an order that is not used up. What was never spent goes back to the budget.
    'POST /api/org/procurement/orders/service/finish': [
        orgRoute('org.procurement.orders.service.finish', 'PRC.po.manage', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id)), reason = reasonOf(ctx.body);
            const out = await serviceLock(ctx.orgId, str(doc.data.vendorId), ctx.uid, async () => mutate(ctx, 'po', doc.id, 'service.finish', async (d) => {
                needOwner(ctx, d);
                if (!planOf(d) || !DELIVERING.includes(str(d.status))) throw new HttpError(409, 'Only a service order in force with a rate card can be ended this way.');
                if ((await versionsOf(ctx.orgId, baseOf(doc.id))).some((x) => x.id !== doc.id && ['draft', 'validated', 'pending_approval'].includes(str(x.data.status)))) throw new HttpError(409, 'An amendment of this order is open. Finish or cancel it first.');
                const w = await workOf(ctx.orgId, baseOf(doc.id)), billed = receiptSheets(d);
                if (w.jobs.some((j) => OPEN_JOB.includes(str(j.data.status)))) throw new HttpError(409, 'Close or cancel the open jobs first.');
                if (w.sheets.some((t) => str(t.data.status) === 'submitted' || (str(t.data.status) === 'confirmed' && !billed.has(t.id)))) throw new HttpError(409, 'Some hours are not confirmed or not paid yet.');
                if (objs(d.receipts).some((r) => str(r.status) === 'submitted')) throw new HttpError(409, 'A service receipt waits for acceptance.');
                const spent = new Map(objs(d.lines).map((l) => [Number(l.no), balanceOf(d, Number(l.no), w.jobs, w.sheets).accepted])), unused = r2(objs(d.lines).reduce((s, l) => s + (Number(l.total) || 0), 0) - Array.from(spent.values()).reduce((s, n) => s + n, 0));
                return { patch: { status: 'full', deliveredAt: nowIso(), finished: { at: nowIso(), by: ctx.uid, byName: nameOfUser(ctx.me), unused, reason }, lines: objs(d.lines).map((l) => ({ ...l, heldTotal: spent.get(Number(l.no)) ?? 0 })) }, event: 'order ended', note: `${reason}. Not used: ${unused}`, label: `Order ended, ${unused} not used` };
            }));
            const { settle } = await import('./purchaseBudget');
            await settle(ctx.orgId, str(ctx.org.data.currencyCode), objs(doc.data.lines).map((l) => str(l.requirementId)), doc.id);
            return out;
        }),
    ],
};
