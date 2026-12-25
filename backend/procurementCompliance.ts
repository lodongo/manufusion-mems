import { judgesOf, orderHands } from './purchaseHands';
import { getDoc, isObj, listDocs, str, type Doc } from './core';
import { orgRoute } from './guards';
import { record } from './org';
import { requireProcurement } from './procurementSetup';
import { CONTROLS, FRAMEWORKS, LIMITS_NOTE, type Evidence } from '../src/shared/complianceMap';
import { SOD_RULES } from './permissionPolicy';
import { listState } from './screeningLists';
import { screeningsPath } from './supplierScreening';
import { conductPath, highRisk, signedNow } from './supplierConduct';
import { complaintsPath } from './publicTenders';
import { bankVerified } from './vendors';
import { isTest } from './testRecords';
import { withKinds } from './purchaseKinds';
import { classOf } from '../src/shared/purchaseKinds';
import { receiptFacts } from './investmentPurchases';

// ---------------------------------------------------------------------------
// Requirement, control, evidence. Every figure is counted from the live records of the organization when the page opens,
// so nobody can type a result. It names no supplier or person: the linked page shows those under its own access rules.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
export type Mark = 'ok' | 'attention' | 'none';
export interface Fact { mark: Mark; text: string; count: number; gaps: number }
const fact = (count: number, gaps: number, text: string, empty = 'No record yet'): Fact => ({ mark: gaps ? 'attention' : count ? 'ok' : 'none', text: count || gaps ? text : empty, count, gaps });

export async function evidence(orgId: string): Promise<Record<Evidence, Fact>> {
    const root = `organizations/${orgId}`, at = (c: string) => listDocs(`${root}/${c}`).then((d) => d.filter((x) => !isTest(x.data)));
    const [vendors, evals, screens, lists, conduct, insp, rets, orders, cases, notices, complaints, rules, copies, commits, reqs, entities] = await Promise.all([at('vendors'), at('srm_evaluations'), listDocs(screeningsPath(orgId)), listState(), listDocs(conductPath(orgId)), at('goods_inspections'), at('supplier_returns'), at('procurement_orders'), at('procurement_quotations'), at('tender_notices'), listDocs(complaintsPath(orgId)), at('procurement_rules'), at('signed_copies'), at('corp_budget_commitments'), at('procurement_requirements'), at('structure')]);
    const live = vendors.filter((v) => str(v.data.status) === 'approved'), by = (d: Doc[]) => new Map(d.map((x) => [x.id, x.data])), sc = by(screens), co = by(conduct), today = new Date().toISOString().slice(0, 10);
    const is = (d: Doc[], ...s: string[]) => d.filter((x) => s.includes(str(x.data.status))).length;
    const expired = live.filter((v) => objs(v.data.documents).some((x) => x.expires === true && str(x.expiry) && str(x.expiry) < today)).length;
    const scored = new Set(evals.filter((e) => str(e.data.status) === 'approved').map((e) => str(e.data.vendorId)));
    const bad = live.filter((v) => str(sc.get(v.id)?.state) !== 'clear').length, signed = live.filter((v) => signedNow(co.get(v.id))).length, high = live.filter((v) => highRisk(v.data)), reviewed = high.filter((v) => { const d = co.get(v.id); return str(d?.answersStatus) === 'reviewed' && str(d?.answersUntil) >= today; }).length;
    const placed = orders.filter((p) => ['open', 'sent', 'partial', 'full'].includes(str(p.data.status))), noStep = placed.filter((p) => !objs(o(p.data.approval).steps).length || objs(o(p.data.approval).steps).some((s) => str(s.status) !== 'approved')).length;
    const sent = placed.filter((p) => str(p.data.sentAt)), silent = sent.filter((p) => !str(o(p.data.ack).at)).length;
    const sealed = cases.filter((c) => o(c.data.review).sealed === true), opened = sealed.filter((c) => objs(o(c.data.opening).confirmations).length).length, told = cases.filter((c) => str(o(c.data.awardNotice).at)).length;
    const open = is(complaints, 'open'), held = reqs.filter((r) => ['approved', 'acknowledged'].includes(str(r.data.status))), none = held.filter((r) => Array.isArray(o(r.data.budgetReserve).missing) && (o(r.data.budgetReserve).missing as unknown[]).length).length, reserved = commits.filter((c) => str(c.data.status) === 'reserved').length;
    const les = entities.filter((e) => str(e.data.level) === 'legal_entity' && str(e.data.status) !== 'inactive').length, verified = rules.filter((r) => Number(r.data.version) > 0).length;
    const full = cases.filter((c) => isObj(c.data.rfp)), scoredOffers = full.filter((c) => str(o(c.data.rfp).techDoneAt)).length, got = await receiptFacts(orgId), untyped = (await withKinds(orgId, placed)).filter((p) => !classOf(p.data).typeLabel).length;
    const [{ checkTrail }, { accessState }, { limitsOf }, alerts] = await Promise.all([import('./auditSeal'), import('./accessCoverage'), import('./connections'), at('connection_alerts')]), from = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
    const trail = await checkTrail(orgId, from, today), broken = trail.filter((d) => d.state === 'altered').length, whole = trail.filter((d) => d.state === 'intact').length, rights = (await accessState(orgId, (await limitsOf(orgId)).reviewDays)).roles, kept = rights.filter((r) => r.state === 'confirmed').length, openLinks = is(alerts, 'open');
    // Orders where one person stood on two sides, read from the records: received by the buyer or an approver, or approved by someone who judged the offers.
    const judged = new Map(cases.map((c) => [c.id, judgesOf(c.data)])), twice = placed.filter((p) => { const hands = orderHands(p.data), judges = objs(p.data.lines).flatMap((l) => judged.get(str(l.quotationId)) ?? []); return objs(p.data.deliveries).some((x) => hands.includes(str(x.by))) || objs(o(p.data.approval).steps).some((s) => str(s.by) && judges.includes(str(s.by))); }).length;
    const excepted = cases.map((c) => str(o(o(c.data.recommendation).waiver).status)).filter(Boolean), pendingEx = excepted.filter((x) => x === 'pending').length;
    const tms = await at('service_timesheets'), jobsDone = is(await at('service_jobs'), 'closed'), self = tms.filter((t) => str(t.data.status) === 'confirmed' && str(t.data.decidedBy) === str(t.data.enteredBy)).length;
    return {
        hours: fact(is(tms, 'confirmed'), self, `${is(tms, 'confirmed')} confirmed, ${is(tms, 'submitted')} waiting, ${is(tms, 'returned')} returned`, 'No service hours yet'), performance: fact(placed.length, 0, `Measured from ${placed.length} orders and ${jobsDone} closed service jobs`),
        exceptions: fact(cases.length, 0, `${excepted.length - pendingEx} exception(s) approved, ${pendingEx} waiting, in ${cases.length} quotations`), separate: fact(placed.length, twice, twice ? `${twice} of ${placed.length} orders in force had one person on two sides` : `No person on two sides in ${placed.length} orders in force`),
        audit: fact(whole, broken, broken ? `${broken} day(s) of the last week were altered` : `${whole} day(s) of the last week sealed and unchanged`, 'First seal tonight'), links: fact(1, openLinks, openLinks ? `${openLinks} connection(s) need attention` : 'No open connection'), reviewed: fact(kept, rights.length - kept, `${kept} of ${rights.length} security roles confirmed`),
        proposals: fact(full.length, 0, `${full.length} full proposal(s), ${scoredOffers} scored before the prices`), assets: fact(got.units, got.units - got.registered, `${got.registered} of ${got.units} units received have an asset record, ${got.capitalized} are in fixed assets`),
        types: fact(placed.length, untyped, untyped ? `${untyped} of ${placed.length} orders in force without a type` : `All ${placed.length} orders in force have a type and a source`),
        vendors: fact(live.length, expired, `${live.length} approved, ${expired} with an expired document`), evaluations: fact(scored.size, 0, `${scored.size} of ${live.length} approved suppliers evaluated`),
        screening: fact(live.length, bad, bad ? `${live.length - bad} clear, ${bad} waiting, blocked or not compared` : `All ${live.length} approved suppliers are clear`), lists: fact(lists.sources.filter((s) => s.version).length, lists.sources.filter((s) => s.stale).length, `${lists.sources.filter((s) => !s.stale).length} of ${lists.sources.length} lists loaded in the last 3 days`),
        conduct: fact(signed, live.length - signed, `${signed} of ${live.length} approved suppliers signed`), questionnaire: fact(high.length, high.length - reviewed, `${reviewed} of ${high.length} high-risk suppliers reviewed`, 'No high-risk supplier'),
        inspections: fact(insp.length, 0, `${is(insp, 'done')} done, ${is(insp, 'waiting')} waiting`), returns: fact(rets.length, 0, `${is(rets, 'returned', 'credited', 'closed')} returned, ${is(rets, 'pending_approval')} in approval`),
        orders: fact(sent.length, silent, `${sent.length} sent, ${silent} not yet confirmed by the supplier`), steps: fact(placed.length, noStep, noStep ? `${noStep} of ${placed.length} orders in force without a complete approval` : `All ${placed.length} orders in force are fully approved`),
        budget: fact(reserved, none, `${reserved} reservations; ${none} requirements where no budget is approved for the year`), sealed: fact(sealed.length, 0, `${sealed.length} sealed, ${opened} opened together`), tenders: fact(notices.length, 0, `${notices.length} published`),
        awards: fact(told, 0, `${told} award notices recorded`), complaints: fact(complaints.length, open, `${complaints.length} received, ${open} waiting for a decision`), rules: fact(verified, 0, `${verified} of ${les} legal entities with verified legal additions`),
        copies: fact(copies.length, 0, `${copies.length} signed copies registered`), conflicts: fact(cases.length, 0, `${cases.reduce((s, c) => s + objs(c.data.conflicts).length, 0)} declared in ${cases.length} quotations`),
        bank: fact(live.length, live.filter((v) => !bankVerified(v.data)).length, `${live.filter((v) => bankVerified(v.data)).length} of ${live.length} approved suppliers verified`), access: fact(SOD_RULES.length, 0, `${SOD_RULES.length} pairs of rights that may not meet`), design: { mark: 'ok', text: 'Always on', count: 0, gaps: 0 },
    };
}

export const complianceRoutes = {
    'POST /api/org/procurement/compliance/get': [
        orgRoute('org.procurement.compliance.get', 'PRC.compliance.view', async (ctx) => {
            requireProcurement(ctx);
            const [ev, profile] = [await evidence(ctx.orgId), str((await getDoc(`organizations/${ctx.orgId}`))?.data.name)];
            await record(ctx, 'org.procurement.compliance.view', ctx.orgId, `${Object.values(ev).filter((f) => f.mark === 'attention').length} control(s) need attention`);
            return {
                organization: profile, asOf: new Date().toISOString(), note: LIMITS_NOTE, frameworks: FRAMEWORKS,
                rows: CONTROLS.flatMap((c) => c.answers.map(([key, clause]) => { const f = FRAMEWORKS.find((x) => x.key === key)!; return { id: `${c.id}|${key}`, control: c.id, framework: key, standard: f.name, clause, name: c.name, how: c.how, link: c.link, mark: ev[c.evidence].mark, evidence: ev[c.evidence].text, gaps: ev[c.evidence].gaps }; })),
            };
        }),
    ],
};
