// ---------------------------------------------------------------------------
// Asset care, value and retirement on each asset (Asset Register › asset): custody, condition, maintenance and
// reliability, modifications and life extension, book value, valuations (with valuation review), IAS 36 impairment,
// decommissioning and disposal, and one lifecycle history.
//
// organizations/{org}/ast_records/{AST-000001}__{TYPE_YYYY_NNNNNN}   one record with its own history and approval route
// organizations/{org}/ast_care_settings/main                        measurement model, cycles, curves and rates (AST.care.setup)
//
// Maker-checker on every record; money decisions (modifications, valuations, impairments, disposals, restoration
// obligations) go through the chart of authority; valuations and impairments pass an independent technical review first.
// Amounts are in the organization currency. The carrying amount is a management figure computed here from the approved
// basis and records; journals belong to Fixed Asset Accounting. Test-mode relaxations are recorded (blue border).
// ---------------------------------------------------------------------------
import { HttpError, fieldEq, fieldIn, getDoc, isObj, listDocs, nowIso, runQuery, str, writeDoc, type Doc, type Fields, type Plain } from './core';
import { audit } from './audit';
import { orgRoute, type OrgContext } from './guards';
import { allowedAt } from './scopeGuard';
import { allowedNodeIds, nextOrgCounter } from './positions';
import { bypass } from './testModeCore';
import { can } from './procurementSetup';
import { getAuthority } from './procurementPolicy';
import { approvalRoute, myPositions } from './purchaseOrders';
import { orgUsers } from './org';
import { DEFAULT_MODULE_METADATA } from './moduleDefaults';
import { activeDictionary, assetForCare, retireAssetFromDisposal, setLifecycleFromCare } from './assets';
import { assertUtilitySourceUnlinked } from './astUtilities';
import { catalogAttributes, currencyTable, lifecycleStatuses, requireAst, valuation as valueAttributes } from './astLifecycle';
import { assetValue, lifecycleOf } from './astLifecycleModel';
import { detectServiceDateAttributes, lifeFromCatalog } from './astPlanningModel';
import { chartOf, yearsOf } from './finCore';
import { reliabilityMetrics, type Observation } from './maintenanceReliabilityCore';
import { CARE_LIST_KEYS, CARE_PERM, DEFAULT_CARE_SETTINGS, RECORD_CODE, SPEC, recordCode, type ActionSpec, type CarePerm, type CareSettings, type RecordSpec } from './astCareSpec';
import {
    bookValue, cleanField, cleanImpairmentInputs, cleanRecord, cleanValuationInputs, gradeOf, impairmentCalc, maintenanceView, r2, revaluationStatus, revenueShare, revenueWeight, systemEvidence,
    hfsCalc, valuationCalc, woCost, yearsBetween, type Basis, type BookValue, type CareLists, type Lookups, type ValueEvent,
} from './astCareModel';

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const today = () => nowIso().slice(0, 10);
const root = (org: string) => `organizations/${org}`;
const COL = 'ast_records';
const recPath = (org: string, tag: string, code: string) => `${root(org)}/${COL}/${tag}__${code}`;
const SETTINGS = (org: string) => `${root(org)}/ast_care_settings/main`;
const TAG = /^AST-\d{6}$/;
const nameOf = (ctx: OrgContext) => `${str(ctx.me.data.firstName)} ${str(ctx.me.data.lastName)}`.trim() || ctx.actor.email;
const record = (ctx: OrgContext, action: string, target: string, details = '', override = false) =>
    audit([{ category: 'data', action: `org.ast.care.${action}`, actor: ctx.actor, meta: ctx.meta, target: { label: target }, details: `${override ? '[test-mode override] ' : ''}${details}`.slice(0, 500), orgId: ctx.orgId }]);
const bad = (e: unknown): never => { if (e instanceof HttpError) throw e; throw new HttpError(400, e instanceof Error ? e.message : 'Invalid data.'); };
function reasonOf(body: Obj, what: string) {
    const r = str(body.reason ?? body.note).trim();
    if (r.length < 10 || r.length > 1000) throw new HttpError(400, `${what} (10 to 1,000 characters).`);
    return r;
}
const confirmed = (body: Obj, what: string) => { if (body.confirmed !== true) throw new HttpError(400, what); };
const LIVE_ASSET = ['active', 'change_pending', 'lifecycle_pending', 'disposal_pending'];

// ----- Lists and settings -----

export async function careLists(): Promise<CareLists & { loaded: boolean }> {
    const docs = await Promise.all(CARE_LIST_KEYS.map((k) => getDoc(`module_workspaces/AST/metadata/${k}`)));
    let loaded = true;
    const out = {} as CareLists;
    CARE_LIST_KEYS.forEach((k, i) => {
        const db = objs(docs[i]?.data.items);
        const fallback = ((DEFAULT_MODULE_METADATA.AST ?? []).find((l) => l.key === k)?.items ?? []) as unknown as Obj[];
        if (!db.length) loaded = false;
        out[k] = (db.length ? db : fallback).filter((x) => x.active !== false).map((x) => ({ code: str(x.code), label: str(x.label), category: str(x.category), description: str(x.description), color: str(x.color), selectable: x.selectable !== false }));
    });
    return { ...out, loaded };
}

export function cleanSettings(raw: unknown): CareSettings {
    const r = o(raw), d = DEFAULT_CARE_SETTINGS;
    const num = (v: unknown, lo: number, hi: number, label: string, dflt: number) => {
        if (v === undefined || v === null || v === '') return dflt;
        const x = Number(v);
        if (!Number.isFinite(x) || x < lo || x > hi) throw new HttpError(400, `${label} must be between ${lo} and ${hi}.`);
        return x;
    };
    const curve = Array.isArray(r.conditionCurve) ? r.conditionCurve.map((x, i) => num(x, 0, 95, `Deterioration for grade ${i + 1}`, d.conditionCurve[i])) : [...d.conditionCurve];
    if (curve.length !== 5 || curve.some((x, i) => i > 0 && x < curve[i - 1])) throw new HttpError(400, 'Physical deterioration must rise from grade 1 to grade 5.');
    const cm = o(r.conditionMonths);
    return {
        measurement: str(r.measurement) === 'revaluation' ? 'revaluation' : 'cost', method: str(r.method) === 'reducing_balance' ? 'reducing_balance' : 'straight_line',
        revaluationMonths: num(r.revaluationMonths, 6, 120, 'Months between valuations', d.revaluationMonths), significantChangePct: num(r.significantChangePct, 1, 50, 'Significant change %', d.significantChangePct),
        conditionCurve: curve as CareSettings['conditionCurve'], floorPct: num(r.floorPct, 0, 30, 'Minimum value in service %', d.floorPct), discountRatePct: num(r.discountRatePct, 1, 50, 'Discount rate %', d.discountRatePct),
        costsToSellPct: num(r.costsToSellPct, 0, 30, 'Costs to sell %', d.costsToSellPct), scaleFactor: num(r.scaleFactor, 0.3, 1, 'Scale factor', d.scaleFactor), conditionLife: r.conditionLife !== false,
        conditionMonths: { A: num(cm.A, 1, 60, 'Class A months', d.conditionMonths.A), B: num(cm.B, 1, 60, 'Class B months', d.conditionMonths.B), C: num(cm.C, 1, 72, 'Class C months', d.conditionMonths.C), D: num(cm.D, 1, 120, 'Class D months', d.conditionMonths.D) },
        maintenanceRisePct: num(r.maintenanceRisePct, 5, 200, 'Maintenance cost rise %', d.maintenanceRisePct), version: Number(r.version) || 0,
    };
}
export async function careSettings(orgId: string): Promise<CareSettings> {
    const doc = await getDoc(SETTINGS(orgId));
    if (!doc) return { ...DEFAULT_CARE_SETTINGS };
    try { return { ...cleanSettings(doc.data), version: Number(doc.data.version) || 0 }; } catch { return { ...DEFAULT_CARE_SETTINGS, version: Number(doc.data.version) || 0 }; }
}

// ----- Records -----

export interface Rec { code: string; type: string; status: string; assetTag: string; nodeId: string; data: Obj; approval: Obj | null; createdBy: string; createdByName: string; createdAt: string; updatedBy: string; updatedByName: string; updatedAt: string; history: Obj[]; updateTime: string }
const toRec = (d: Doc): Rec => ({
    code: str(d.data.code), type: str(d.data.type), status: str(d.data.status), assetTag: str(d.data.assetTag), nodeId: str(d.data.nodeId), data: o(d.data.data), approval: isObj(d.data.approval) ? d.data.approval : null,
    createdBy: str(d.data.createdBy), createdByName: str(d.data.createdByName), createdAt: str(d.data.createdAt), updatedBy: str(d.data.updatedBy), updatedByName: str(d.data.updatedByName), updatedAt: str(d.data.updatedAt), history: objs(d.data.history), updateTime: d.updateTime,
});
async function recordsOf(orgId: string, tag: string): Promise<Rec[]> {
    return (await runQuery({ from: [{ collectionId: COL }], where: fieldEq('assetTag', tag) }, root(orgId))).map(toRec).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
async function writeRec(ctx: OrgContext, r: Rec, prior: Rec | null, action: string, note = '', override = false) {
    const at = nowIso();
    const history = [...(prior?.history ?? []), { at, by: ctx.uid, byName: nameOf(ctx), action, note: note.slice(0, 400), status: r.status, override }].slice(-200);
    const data = { assetTag: r.assetTag, nodeId: r.nodeId, type: r.type, code: r.code, status: r.status, data: r.data as Plain, approval: (r.approval ?? null) as Plain, createdBy: r.createdBy, createdByName: r.createdByName, createdAt: r.createdAt,
        updatedBy: ctx.uid, updatedByName: nameOf(ctx), updatedAt: at, history: history as unknown as Plain } as Fields;
    const ok = prior ? await writeDoc(recPath(ctx.orgId, r.assetTag, r.code), data, { updateTime: prior.updateTime }) : await writeDoc(recPath(ctx.orgId, r.assetTag, r.code), data, { exists: false });
    if (!ok) throw new HttpError(409, 'Someone else changed this record. Reload and try again.');
    await record(ctx, `${r.type}.${action}`, `${r.assetTag} ${r.code}`, note, override);
}

// ----- Rights -----

type Rights = Record<Exclude<CarePerm, 'custodian'>, boolean>;
async function rights(ctx: OrgContext, nodeId: string): Promise<Rights> {
    const keys = Object.keys(CARE_PERM) as Array<keyof typeof CARE_PERM>;
    const vals = await Promise.all(keys.map(async (k) => can(ctx, CARE_PERM[k]) && (await allowedAt(ctx, [CARE_PERM[k]], nodeId, k === 'view' || k === 'valueView' ? 'read' : 'write'))));
    return Object.fromEntries(keys.map((k, i) => [k, vals[i]])) as Rights;
}
const holds = (ctx: OrgContext, rt: Rights, perm: CarePerm, r: Rec | null) => (perm === 'custodian' ? !!r && str(r.data.custodian) === ctx.uid : rt[perm]);
export const approverPermOf = (type: string): CarePerm => (['valuation', 'impairment', 'basis'].includes(type) ? 'valueApprove' : type === 'disposal' ? 'disposalApprove' : 'careApprove');
const pendingStep = (a: Obj | null | undefined) => objs(o(a).steps).find((s) => str(s.status) === 'pending');

/** Approving one level of a record waiting at the chart of authority: the job role of the level, never the preparer, the
 *  submitter (or reviewer) or an earlier approver. */
export function careApproverCheck(ctx: OrgContext, r: { status: string; createdBy: string; updatedBy: string; approval?: Obj | null }, approveHere: boolean): { ok: boolean; why: string; override: boolean } {
    if (r.status !== 'pending_approval' || !approveHere) return { ok: false, why: '', override: false };
    const step = pendingStep(r.approval);
    if (!step) return { ok: false, why: '', override: false };
    let why = '';
    if (!myPositions(ctx.me).includes(str(step.positionCode))) why = `Level ${str(step.level)} is approved by ${str(step.positionTitle)}.`;
    else if ([r.createdBy, r.updatedBy, str(o(r.approval).requestedBy)].includes(ctx.uid)) why = 'You prepared, reviewed or submitted this, so someone else must approve it.';
    else if (objs(o(r.approval).steps).some((s) => str(s.status) === 'approved' && str(s.by) === ctx.uid)) why = 'You approved an earlier level, so a different person must approve this one.';
    if (!why) return { ok: true, why: '', override: false };
    return ctx.testMode === true ? { ok: true, why: '', override: true } : { ok: false, why, override: false };
}

interface ActionFlag { key: string; label: string; override: boolean; why?: string }
function recordActions(ctx: OrgContext, r: Rec, rt: Rights, assetLive: boolean): { edit: boolean; editOverride: boolean; actions: ActionFlag[] } {
    const spec = SPEC[r.type];
    const out: ActionFlag[] = [];
    if (!spec || !assetLive) return { edit: false, editOverride: false, actions: [] };
    const test = ctx.testMode === true;
    const touched = [r.createdBy, r.updatedBy].includes(ctx.uid);
    if (r.status === 'pending_approval') {
        const chk = careApproverCheck(ctx, r, rt[approverPermOf(r.type) as keyof Rights]);
        if (chk.ok) out.push({ key: 'approve_step', label: `Approve level ${str(pendingStep(r.approval)?.level)}`, override: chk.override }, { key: 'return_approval', label: 'Return', override: chk.override }, { key: 'reject_approval', label: 'Reject', override: chk.override });
        else if (chk.why && rt[approverPermOf(r.type) as keyof Rights]) out.push({ key: '', label: '', override: false, why: chk.why });
    }
    for (const a of spec.actions) {
        if (!a.from.includes(r.status)) continue;
        let ok = holds(ctx, rt, a.perm, r), ov = false;
        // The custodian never confirms their own return; the preparer never reviews or approves their own record.
        const conflicted = (a.independent && touched) || (r.type === 'custody' && a.key === 'confirm_return' && str(r.data.custodian) === ctx.uid);
        if (ok && conflicted) { ok = false; if (test) { ok = true; ov = true; } }
        if (!ok && test && (a.perm === 'custodian' ? rt.care : rt[a.perm as keyof Rights])) { ok = true; ov = true; }
        if (ok) out.push({ key: a.key, label: a.label, override: ov });
    }
    let edit = spec.editIn.includes(r.status) && holds(ctx, rt, spec.edit, r), editOverride = false;
    if (!edit && spec.editIn.includes(r.status) && test && rt[spec.edit as keyof Rights]) { edit = true; editOverride = true; }
    return { edit, editOverride, actions: out };
}

// ----- Asset value context -----

interface Catalog { cfg: Awaited<ReturnType<typeof valueAttributes>>['cfg']; dateAttrs: string[]; classLife: Map<string, number | null>; plans: Map<string, Obj> }
async function catalogOf(orgId: string): Promise<Catalog> {
    const attrs = await catalogAttributes();
    const [val, plans] = await Promise.all([valueAttributes(attrs), listDocs(`${root(orgId)}/ast_lifecycle_plans`)]);
    let classLife = new Map<string, number | null>();
    try { const d = await activeDictionary(); classLife = new Map([...d.classes.values()].map((c) => [str(c.code), lifeFromCatalog(c.usefulLifeYears)])); } catch { /* catalog not loaded */ }
    return { cfg: val.cfg, dateAttrs: detectServiceDateAttributes(attrs), classLife, plans: new Map(plans.map((p) => [p.id, o(p.data.approved)])) };
}

type Fx = Awaited<ReturnType<typeof currencyTable>>;
/** The basis of the carrying amount: an approved book value basis, else the asset register (value attribute, in-service
 *  date attribute, useful life from the approved lifecycle plan or the catalog). */
function basisOf(asset: Doc, recs: Rec[], cat: Catalog, settings: CareSettings, local: string, fx: Fx): { basis: Basis | null; source: string; gaps: string[] } {
    const approved = recs.find((r) => r.type === 'basis' && r.status === 'approved');
    if (approved) return { basis: { cost: n(approved.data.cost), inService: str(approved.data.inService), life: n(approved.data.life), residualPct: n(approved.data.residualPct), method: str(approved.data.method) === 'reducing_balance' ? 'reducing_balance' : 'straight_line', source: str(approved.data.source), code: approved.code }, source: `Approved book value basis ${approved.code}`, gaps: [] };
    const gaps: string[] = [];
    const attrs = o(asset.data.attributes);
    const v = assetValue(attrs, cat.cfg, local);
    const rate = v ? fx.rateTo(local)(v.currency) : null;
    if (!v) gaps.push('No acquisition cost is recorded on the asset.');
    else if (rate === null) gaps.push(`No exchange rate from ${v.currency} to ${local}.`);
    let inService = '';
    for (const c of cat.dateAttrs) {
        const t = str(attrs[c]);
        if (/^\d{4}-\d{2}-\d{2}$/.test(t)) { inService = t; break; }
        if (/^\d{4}$/.test(t) || (Number.isInteger(attrs[c]) && Number(attrs[c]) > 1900)) { inService = `${t || String(attrs[c])}-07-01`; break; }
    }
    if (!inService) gaps.push('No in-service, commissioning or acquisition date is recorded on the asset.');
    const plan = cat.plans.get(str(asset.data.classCode)) ?? {};
    const life = plan.approvedAt ? n(plan.usefulLifeYears) : cat.classLife.get(str(asset.data.classCode)) ?? null;
    if (!life) gaps.push('No useful life: approve a lifecycle plan for the class or set it in the catalog.');
    if (gaps.length || !v || rate === null || !life) return { basis: null, source: '', gaps };
    return { basis: { cost: r2(v.amount * rate), inService: inService > today() ? today() : inService, life, residualPct: 0, method: settings.method, source: 'Asset register value and dates' }, source: plan.approvedAt ? 'Asset register value, lifecycle plan life' : 'Asset register value, catalog life', gaps };
}

function valueEvents(recs: Rec[], settings: CareSettings, asset?: Doc): ValueEvent[] {
    const ev: ValueEvent[] = [];
    // Provisions for assets not seen at a posted count, and their release when seen again.
    for (const pr of objs(asset?.data.provisionHistory)) {
        if (str(pr.date)) ev.push({ kind: 'missing', date: str(pr.date), ref: str(pr.code) });
        if (str(pr.releasedDate)) ev.push({ kind: 'found', date: str(pr.releasedDate), ref: str(pr.releaseRef) });
    }
    for (const r of recs) {
        const d = r.data, c = o(d.calc);
        if (r.type === 'modification' && r.status === 'verified') {
            const date = str(d.completedOn), life = n(d.actualLifeAdded ?? d.lifeAdded) || n(d.lifeAdded);
            if (d.treatment === 'capitalise') ev.push({ kind: 'addition', date, amount: n(d.actualCost), lifeAdded: life, ref: r.code });
            else if (life > 0) ev.push({ kind: 'extend', date, years: life, ref: r.code });
        }
        if (r.type === 'impairment' && r.status === 'approved') {
            if (n(c.loss) > 0) ev.push({ kind: 'impairment', date: str(d.assessmentDate), amount: n(c.loss), ref: r.code });
            if (n(c.reversal) > 0) ev.push({ kind: 'reversal', date: str(d.assessmentDate), amount: n(c.reversal), ref: r.code });
        }
        if (settings.measurement === 'revaluation' && ['approved', 'superseded'].includes(r.status) && r.type === 'valuation' && str(d.purpose) === 'AVP-001' && n(c.concluded) > 0)
            ev.push({ kind: 'revaluation', date: str(d.valuationDate), amount: n(c.concluded), ref: r.code });
        if (settings.conditionLife && r.type === 'condition' && r.status === 'approved' && str(d.date)) ev.push({ kind: 'life', date: str(d.date), remaining: n(d.rul), ref: r.code });
        if (r.type === 'held_for_sale' && ['classified', 'sold', 'withdrawn'].includes(r.status)) {
            ev.push({ kind: 'hfs', date: str(d.classificationDate), amount: n(d.fairValue) - n(d.costsToSell), ref: r.code });
            for (const m of objs(d.remeasurements)) ev.push({ kind: 'hfs_remeasure', date: str(m.date), amount: n(m.fairValue) - n(m.costsToSell), ref: r.code });
            if (r.status === 'withdrawn' && isObj(d.withdrawal)) ev.push({ kind: 'hfs_end', date: str(d.withdrawal.date), amount: n(d.withdrawal.recoverableAmount), ref: r.code });
        }
    }
    return ev;
}

interface ValueState { basis: Basis | null; basisSource: string; gaps: string[]; book: BookValue | null; bookAt: (date: string) => BookValue | null; condition: Rec | null; valuation: Rec | null; impairment: Rec | null; custody: Rec | null }
function valueState(asset: Doc, recs: Rec[], cat: Catalog, settings: CareSettings, local: string, fx: Fx): ValueState {
    const b = basisOf(asset, recs, cat, settings, local, fx);
    const ev = valueEvents(recs, settings, asset);
    const at = (date: string) => (b.basis ? bookValue(b.basis, ev, date < b.basis.inService ? b.basis.inService : date) : null);
    const latest = (type: string, statuses: string[]) => recs.filter((r) => r.type === type && statuses.includes(r.status)).sort((x, y) => str(y.data.date || y.data.valuationDate || y.data.assessmentDate || y.updatedAt).localeCompare(str(x.data.date || x.data.valuationDate || x.data.assessmentDate || x.updatedAt)))[0] ?? null;
    return { basis: b.basis, basisSource: b.source, gaps: b.gaps, book: at(today()), bookAt: at, condition: latest('condition', ['approved']), valuation: latest('valuation', ['approved']), impairment: latest('impairment', ['approved']),
        custody: recs.find((r) => r.type === 'custody' && ['active', 'pending_acceptance', 'return_requested'].includes(r.status)) ?? null };
}

/** Carrying amounts of the given assets today (null when no basis): used by verification (missing value) and transfers. */
export async function carryingOf(orgId: string, currency: string, assets: Doc[]): Promise<Map<string, number | null>> {
    const [recAll, settings, cat, fx] = await Promise.all([listDocs(`${root(orgId)}/${COL}`), careSettings(orgId), catalogOf(orgId), currencyTable()]);
    const recBy = new Map<string, Rec[]>();
    for (const d of recAll) { const r = toRec(d); recBy.set(r.assetTag, [...(recBy.get(r.assetTag) ?? []), r]); }
    return new Map(assets.map((a) => [a.id, valueState(a, recBy.get(a.id) ?? [], cat, settings, currency, fx).book?.carrying ?? null]));
}

/** Cost and depreciation of assets on a date, for the monthly entries of Finance. */
export async function depreciationAt(orgId: string, currency: string, assets: Doc[], date: string): Promise<Map<string, { cost: number; accumulated: number } | null>> {
    const [recAll, settings, cat, fx] = await Promise.all([listDocs(`${root(orgId)}/${COL}`), careSettings(orgId), catalogOf(orgId), currencyTable()]), recBy = new Map<string, Rec[]>();
    for (const d of recAll) { const r = toRec(d); recBy.set(r.assetTag, [...(recBy.get(r.assetTag) ?? []), r]); }
    return new Map(assets.map((a) => { const s = valueState(a, recBy.get(a.id) ?? [], cat, settings, currency, fx), b = s.basis && s.basis.inService <= date ? s.bookAt(date) : null; return [a.id, b ? { cost: b.cost, accumulated: b.accumulatedDepreciation } : null]; }));
}

// ----- Structure, revenue and peers -----

type Node = { id: string; parentId: string; level: string; code: string; name: string };
async function structureOf(orgId: string): Promise<Map<string, Node>> {
    return new Map((await listDocs(`${root(orgId)}/structure`)).map((d) => [d.id, { id: d.id, parentId: str(d.data.parentId), level: str(d.data.level), code: str(d.data.code), name: str(d.data.name) }]));
}
const chain = (nodes: Map<string, Node>, id: string) => { const out: Node[] = []; let cur = nodes.get(id); let guard = 0; while (cur && guard++ < 30) { out.push(cur); cur = nodes.get(cur.parentId); } return out; };
const REVENUE = /(revenue|sales|turnover|income from|operating income|fee income)/i;
const NOT_REVENUE = /(expense|cost of|costs|deduction|discount allowed|returns)/i;

/** Revenue posted to a cost center in the twelve months to date, from the ledger balances (credit less debit on revenue accounts). */
async function costCenterRevenue(orgId: string, ccId: string, leId: string): Promise<{ amount: number | null; periods: number; note: string }> {
    if (!ccId || !leId) return { amount: null, periods: 0, note: 'The asset is not under a cost center of a legal entity.' };
    try {
        const [chart, years, bals] = await Promise.all([chartOf(orgId, leId), yearsOf(orgId, leId), runQuery({ from: [{ collectionId: 'fin_bal' }], where: fieldEq('ccId', ccId) }, root(orgId))]);
        const rev = new Set([...chart.values()].filter((a) => a.statement === 'PL' && REVENUE.test(`${a.accountType} ${a.className} ${a.categoryName} ${a.groupName} ${a.name}`) && !NOT_REVENUE.test(`${a.accountType} ${a.categoryName} ${a.name}`)).map((a) => a.code));
        if (!rev.size) return { amount: null, periods: 0, note: 'No revenue accounts are adopted for the legal entity.' };
        const from = `${Number(today().slice(0, 4)) - 1}${today().slice(4)}`;
        const keys = new Set(years.flatMap((y) => y.periods.filter((p) => p.end >= from && p.start <= today()).map((p) => `${y.fy}_${p.no}`)));
        let cents = 0, used = 0;
        for (const b of bals) {
            if (str(b.data.leId) !== leId || !rev.has(str(b.data.glCode)) || !keys.has(`${n(b.data.fy)}_${n(b.data.period)}`)) continue;
            cents += n(b.data.crC) - n(b.data.drC); used++;
        }
        if (!used || cents <= 0) return { amount: null, periods: keys.size, note: 'No revenue is posted to the cost center in the last twelve months.' };
        return { amount: r2(cents / 100), periods: keys.size, note: `Revenue posted to the cost center over ${keys.size} periods (ledger balances).` };
    } catch { return { amount: null, periods: 0, note: 'The ledger could not be read for revenue.' }; }
}

// ----- The asset view -----

async function usersMap(orgId: string) {
    return new Map((await orgUsers(orgId)).filter((u) => str(u.data.status) !== 'disabled').map((u) => [u.id, `${str(u.data.firstName)} ${str(u.data.lastName)}`.trim() || str(u.data.email)]));
}
const obsOf = (d: Doc): Observation => ({ from: str(d.data.from), through: str(d.data.through), plannedHours: Number(d.data.plannedHours), operatingHours: Number(d.data.operatingHours), status: str(d.data.status),
    failures: objs(d.data.failures).map((f) => ({ id: str(f.id), orderCode: str(f.orderCode), startedAt: str(f.startedAt), restoredAt: str(f.restoredAt), repairHours: typeof f.repairHours === 'number' ? f.repairHours : null, mode: str(f.mode), strategy: str(f.strategy) })) });

async function bomsOfUnit(orgId: string, unitId: string, nodes: Map<string, Node>) {
    if (!unitId) return [];
    const under = [...nodes.values()].filter((x) => x.level === 'assembly' && chain(nodes, x.id).some((p) => p.id === unitId));
    const owners = new Map<string, string>([[unitId, `${nodes.get(unitId)?.code ?? ''} ${nodes.get(unitId)?.name ?? ''}`.trim()], ...under.map((x) => [x.id, `${x.code} ${x.name}`.trim()] as [string, string])]);
    const parent = root(orgId);
    const [own, ...asm] = await Promise.all([runQuery({ from: [{ collectionId: 'boms' }], where: fieldEq('equipmentId', unitId) }, parent),
        ...Array.from({ length: Math.ceil(under.length / 30) }, (_, i) => runQuery({ from: [{ collectionId: 'boms' }], where: fieldIn('assemblyId', under.slice(i * 30, i * 30 + 30).map((x) => x.id)) }, parent))]);
    return [...own, ...asm.flat()].filter((b) => str(b.data.status) !== 'deleted').map((b) => ({ id: b.id, data: b.data as Obj, owner: owners.get(str(b.data.equipmentId) || str(b.data.assemblyId)) ?? '' }));
}

interface Ctx360 {
    asset: Doc; recs: Rec[]; lists: CareLists & { loaded: boolean }; settings: CareSettings; rt: Rights; vs: ValueState; local: string; users: Map<string, string>;
    statuses: Awaited<ReturnType<typeof lifecycleStatuses>>['statuses']; crit: Obj; revenue: null | { costCenter: string; revenue: number | null; note: string; share: number; contribution: number | null; peers: number; weight: number; basis: string };
    maint: ReturnType<typeof maintenanceView> | null; maintNote: string; reliability: ReturnType<typeof reliabilityMetrics> | null; cguCarrying: number | null; assetShare: number | null;
}

async function build(ctx: OrgContext, tag: string, opts: { maintenance: boolean }): Promise<Ctx360> {
    requireAst(ctx);
    if (!TAG.test(tag)) throw new HttpError(400, 'Choose an asset.');
    const asset = await assetForCare(ctx, tag);
    const nodeId = str(asset.data.nodeId);
    const local = (str(ctx.org.data.currencyCode) || 'USD').toUpperCase();
    const [recs, lists, settings, rt, cat, fx, st, users, critDoc, nodes] = await Promise.all([recordsOf(ctx.orgId, tag), careLists(), careSettings(ctx.orgId), rights(ctx, nodeId), catalogOf(ctx.orgId), currencyTable(), lifecycleStatuses(), usersMap(ctx.orgId), getDoc(`${root(ctx.orgId)}/ast_criticality/${tag}`), structureOf(ctx.orgId)]);
    const vs = valueState(asset, recs, cat, settings, local, fx);
    const crit = o(critDoc?.data.approved);
    // Cost center, peers and revenue contribution (financial: AST.value.view only).
    const path = chain(nodes, nodeId);
    const cc = path.find((x) => x.level === 'cost_center') ?? null, le = path.find((x) => x.level === 'legal_entity') ?? null;
    let revenue: Ctx360['revenue'] = null, cguCarrying: number | null = null, assetShare: number | null = null;
    if (rt.valueView && cc) {
        const [all, critAll, recAll] = await Promise.all([listDocs(`${root(ctx.orgId)}/assets`), listDocs(`${root(ctx.orgId)}/ast_criticality`), listDocs(`${root(ctx.orgId)}/${COL}`)]);
        const critBy = new Map(critAll.map((c) => [c.id, o(c.data.approved)]));
        const peers = all.filter((a) => LIVE_ASSET.includes(str(a.data.status)) && chain(nodes, str(a.data.nodeId)).some((x) => x.id === cc.id));
        const weights = peers.map((a) => { const ap = critBy.get(a.id) ?? {}; return { tag: a.id, ...revenueWeight(o(ap.ratings), str(o(ap.result).cls) || str(o(a.data.criticality).cls)) }; });
        const rv = await costCenterRevenue(ctx.orgId, cc.id, le?.id ?? '');
        const sh = revenueShare(tag, weights, rv.amount);
        const mine = weights.find((w) => w.tag === tag);
        revenue = { costCenter: `${cc.code} ${cc.name}`.trim(), revenue: rv.amount, note: rv.note, share: sh.share, contribution: sh.contribution, peers: sh.peers, weight: mine?.weight ?? 1, basis: mine?.basis ?? 'none' };
        // Cash-generating unit: the carrying amounts of the cost center's assets (IAS 36.66–36.73).
        const recBy = new Map<string, Rec[]>();
        for (const d of recAll) { const r = toRec(d); recBy.set(r.assetTag, [...(recBy.get(r.assetTag) ?? []), r]); }
        let total = 0;
        for (const a of peers) { const v = a.id === tag ? vs : valueState(a, recBy.get(a.id) ?? [], cat, settings, local, fx); total += v.book?.carrying ?? 0; }
        cguCarrying = total > 0 ? r2(total) : null;
        assetShare = total > 0 && vs.book ? r2((100 * vs.book.carrying) / total) : null;
    }
    let maint: Ctx360['maint'] = null, maintNote = '', reliability: Ctx360['reliability'] = null;
    if (opts.maintenance) {
        if (o(ctx.org.data.modules).MNT !== true) maintNote = 'Maintenance Management is not enabled for the organization.';
        else {
            const parent = root(ctx.orgId);
            const [orders, requests, observations, boms] = await Promise.all([runQuery({ from: [{ collectionId: 'work_orders' }], where: fieldEq('assetTag', tag) }, parent), runQuery({ from: [{ collectionId: 'work_requests' }], where: fieldEq('assetTag', tag) }, parent),
                runQuery({ from: [{ collectionId: 'maintenance_reliability_observations' }], where: fieldEq('assetTag', tag) }, parent), bomsOfUnit(ctx.orgId, str(asset.data.workCenterId), nodes)]);
            const obs = observations.map(obsOf);
            const through = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), from = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
            reliability = reliabilityMetrics(obs, from, through);
            const rav = (vs.valuation ? n(o(o(vs.valuation.data.calc).cost).rcnTotal) : 0) || vs.book?.grossCost || null;
            maint = maintenanceView({ orders: orders.map((d) => ({ id: d.id, data: d.data as Obj })), requests: requests.map((d) => ({ id: d.id, data: d.data as Obj })), failures: obs.filter((x) => x.status === 'approved').flatMap((x) => x.failures), boms, today: today(), replacementValue: rav });
            // Costs are shown to holders of AST.value.view or MNT.view.
            if (!rt.valueView && !can(ctx, 'MNT.view')) {
                maintNote = 'Costs are shown to holders of AST.value.view or MNT.view.';
                maint = { ...maint, kpis: { ...maint.kpis, lifetimeCost: 0, cost12: 0, avgAnnual: null, costToRavPct: null, sparesValue: 0 }, costByYear: maint.costByYear.map((y) => ({ ...y, labour: 0, spares: 0, services: 0, total: 0 })), byType: maint.byType.map((t) => ({ ...t, cost: 0, last12: 0 })),
                    spares: maint.spares.map((l) => ({ ...l, unitCost: 0, value: 0 })), sparesByMaterial: maint.sparesByMaterial.map((m) => ({ ...m, value: 0 })), orders: maint.orders.map((w) => ({ ...w, labour: 0, spares: 0, services: 0, total: 0 })) };
            }
        }
    }
    return { asset, recs, lists, settings, rt, vs, local, users, statuses: st.statuses, crit, revenue, maint, maintNote, reliability, cguCarrying, assetShare };
}

/** The valuation context: carrying amount on the valuation date, condition, additions, revenue and maintenance. */
function valuationContext(c: Ctx360, valuationDate: string, excludeCode = '') {
    const b = c.vs.bookAt(valuationDate) ?? c.vs.book;
    const prev = c.recs.filter((r) => r.type === 'valuation' && ['approved', 'superseded'].includes(r.status) && r.code !== excludeCode).sort((x, y) => str(y.data.valuationDate).localeCompare(str(x.data.valuationDate)))[0];
    return {
        valuationDate, originalCost: c.vs.basis?.cost ?? 0, grossCost: b?.grossCost ?? c.vs.basis?.cost ?? 0, carrying: b?.carrying ?? 0, age: b?.age ?? 0, usefulLife: b?.usefulLife ?? c.vs.basis?.life ?? 0, remainingLife: b?.remainingLife ?? 0,
        conditionGrade: c.vs.condition ? gradeOf(str(c.vs.condition.data.grade)) : null, additions: b?.additionsList ?? [], revenueContribution: c.revenue?.contribution ?? null,
        avgMaintenance: c.maint?.kpis.avgAnnual ?? null, settings: c.settings, previous: prev ? { code: prev.code, concluded: n(o(prev.data.calc).concluded), date: str(prev.data.valuationDate) } : null,
    };
}
function impairmentContext(c: Ctx360, data: Obj) {
    const date = str(data.assessmentDate) || today();
    const b = c.vs.bookAt(date) ?? c.vs.book;
    const v = c.vs.valuation;
    return {
        trigger: str(data.trigger), unit: (str(data.unit) === 'cgu' ? 'cgu' : 'asset') as 'asset' | 'cgu', carrying: b?.carrying ?? 0, carryingNoImpairment: b?.carryingNoImpairment ?? 0, accumulatedImpairment: b?.accumulatedImpairment ?? 0,
        remainingLife: b?.remainingLife ?? 0, settings: c.settings, valuation: v ? { code: v.code, concluded: n(o(v.data.calc).concluded), fvlcd: n(o(v.data.calc).fvlcd), date: str(v.data.valuationDate) } : null,
        cguCarrying: c.cguCarrying, assetShare: c.assetShare,
    };
}
const lifecycleCode = (c: Ctx360) => lifecycleOf(c.asset.data, c.statuses);
function evidenceOf(c: Ctx360) {
    const lc = lifecycleCode(c);
    return systemEvidence({ grade: c.vs.condition ? gradeOf(str(c.vs.condition.data.grade)) : null, lifecycle: lc?.code ?? '', lifecycleLabel: lc?.label ?? '', costByYear: c.maint?.costByYear ?? [], carrying: c.vs.book?.carrying ?? 0,
        fairValue: c.vs.valuation ? n(o(c.vs.valuation.data.calc).concluded) : null, openRetirement: c.recs.some((r) => ['decommission', 'disposal'].includes(r.type) && SPEC[r.type].open.includes(r.status)), risePct: c.settings.maintenanceRisePct, thisYear: Number(today().slice(0, 4)) });
}
function lookups(c: Ctx360): Lookups { return { lists: c.lists, users: c.users, today: today() }; }

/** Computed figures stored on a record whenever it is saved or moves on. */
function computeFor(c: Ctx360, type: string, data: Obj, code = ''): Obj {
    if (type === 'valuation') {
        const inputs = cleanValuationInputs(data.inputs);
        return { ...data, inputs: inputs as unknown as Obj, calc: valuationCalc(inputs, valuationContext(c, str(data.valuationDate), code)) as unknown as Obj };
    }
    if (type === 'impairment') {
        const codes = c.lists.astImpairmentIndicators.filter((x) => x.selectable).map((x) => x.code);
        const inputs = cleanImpairmentInputs(data.inputs, codes);
        return { ...data, inputs: inputs as unknown as Obj, calc: impairmentCalc(inputs, impairmentContext(c, data)) as unknown as Obj, evidence: evidenceOf(c) as unknown as Obj };
    }
    if (type === 'held_for_sale') {
        // Measured once, at classification; later changes come from remeasurements, extensions or withdrawal.
        if (isObj(data.calc) && code && c.recs.find((r) => r.code === code)?.status !== 'draft') return { ...data, calc: { ...hfsCalc(data, n(data.calc.carrying), today()) } };
        const b = c.vs.bookAt(str(data.classificationDate) || today()) ?? c.vs.book;
        if (!b) throw new Error('The carrying amount cannot be computed: add a book value basis first.');
        return { ...data, calc: hfsCalc(data, b.carrying, today()) };
    }
    if (type === 'disposal') {
        const b = c.vs.bookAt(str(data.disposedOn) || today()) ?? c.vs.book;
        const carrying = b?.carrying ?? 0;
        const proceeds = data.actualProceeds !== undefined && data.actualProceeds !== '' ? n(data.actualProceeds) : n(data.estimatedProceeds);
        const costs = data.actualCosts !== undefined && data.actualCosts !== '' ? n(data.actualCosts) : n(data.costsOfDisposal);
        return { ...data, calc: { carrying, netProceeds: r2(proceeds - costs), gainLoss: r2(proceeds - costs - carrying), decisionAmount: r2(Math.max(carrying, n(data.estimatedProceeds))), knownBasis: !!c.vs.basis } };
    }
    return data;
}

function recordView(ctx: OrgContext, c: Ctx360, r: Rec) {
    const live = LIVE_ASSET.includes(str(c.asset.data.status));
    const fl = recordActions(ctx, r, c.rt, live);
    const calc = o(r.data.calc);
    const computed: Obj = r.type === 'valuation' ? { concluded: n(calc.concluded) } : r.type === 'impairment' ? { verdict: str(calc.verdict), loss: n(calc.loss), recoverable: calc.recoverable ?? null } : r.type === 'disposal' ? { carrying: n(calc.carrying), gainLoss: n(calc.gainLoss) }
        : r.type === 'held_for_sale' ? { carrying: n(calc.carrying), measured: n(calc.measured), writeDown: n(calc.writeDown) } : {};
    return { code: r.code, type: r.type, status: r.status, data: r.data, approval: r.approval, createdBy: r.createdBy, createdByName: r.createdByName, createdAt: r.createdAt, updatedByName: r.updatedByName, updatedAt: r.updatedAt, history: r.history.slice(-100), computed, ...fl };
}

function alertsOf(c: Ctx360) {
    const out: Array<{ tone: 'warn' | 'danger' | 'info'; text: string; tab: string }> = [];
    const cls = str(o(c.asset.data.criticality).cls) as 'A' | 'B' | 'C' | 'D' | '';
    const months = cls ? c.settings.conditionMonths[cls] : c.settings.conditionMonths.C;
    if (!c.vs.condition) out.push({ tone: 'warn', text: 'No approved condition assessment yet.', tab: 'condition' });
    else if (yearsBetween(str(c.vs.condition.data.date), today()) * 12 > months) out.push({ tone: 'warn', text: `The condition was last assessed on ${str(c.vs.condition.data.date)}; class ${cls || 'unrated'} assets are assessed every ${months} months.`, tab: 'condition' });
    const g = c.vs.condition ? gradeOf(str(c.vs.condition.data.grade)) : null;
    if (g !== null && g >= 4) out.push({ tone: 'danger', text: `Condition grade ${g}: consider repair, refurbishment, replacement and an impairment review.`, tab: 'condition' });
    if (!c.vs.custody) out.push({ tone: 'info', text: 'No custodian is assigned.', tab: 'custody' });
    const due = str(o(c.asset.data.criticality).reviewDue);
    if (due && due <= today()) out.push({ tone: 'warn', text: `The criticality review was due on ${due} (Asset Strategy & Planning).`, tab: 'dashboard' });
    if (c.rt.valueView) {
        if (!c.vs.basis) out.push({ tone: 'warn', text: `The carrying amount cannot be computed: ${c.vs.gaps.join(' ')}`, tab: 'valuation' });
        const v = c.vs.valuation;
        const rs = revaluationStatus(v ? { date: str(v.data.valuationDate), code: v.code, concluded: n(o(v.data.calc).concluded), carryingAtValuation: n(o(o(v.data.calc).vsCarrying).amount) } : null, { today: today(), settings: c.settings, carryingNow: c.vs.book?.carrying ?? 0, changesSince: [] });
        if (rs.due && c.settings.measurement === 'revaluation') out.push({ tone: 'warn', text: `Revaluation due: ${rs.reasons[0]}`, tab: 'valuation' });
        for (const h of c.recs.filter((r) => r.type === 'held_for_sale' && r.status === 'classified')) {
            const hc = hfsCalc(h.data, n(o(h.data.calc).carrying), today());
            if (hc.overdue) out.push({ tone: 'danger', text: `${h.code}: the expected sale date ${hc.expectedSaleDate} has passed. Extend it with the reasons (IFRS 5.9) or withdraw the classification.`, tab: 'held_for_sale' });
        }
        const ev = evidenceOf(c);
        const assessedThisYear = c.recs.some((r) => r.type === 'impairment' && r.status !== 'cancelled' && r.createdAt.slice(0, 4) === today().slice(0, 4));
        if (ev.length && !assessedThisYear) out.push({ tone: 'danger', text: `Possible impairment indicators: ${ev.map((x) => x.text).join(' ')}`, tab: 'impairment' });
    }
    return out;
}

function changesSince(c: Ctx360, date: string): string[] {
    const out: string[] = [];
    for (const r of c.recs) {
        if (r.type === 'modification' && r.status === 'verified' && str(r.data.completedOn) > date) out.push(`Modification ${r.code} completed on ${str(r.data.completedOn)}.`);
        if (r.type === 'impairment' && r.status === 'approved' && str(r.data.assessmentDate) > date && n(o(r.data.calc).loss) > 0) out.push(`Impairment ${r.code} recognised on ${str(r.data.assessmentDate)}.`);
        if (r.type === 'condition' && r.status === 'approved' && str(r.data.date) > date && (gradeOf(str(r.data.grade)) ?? 0) >= 4) out.push(`Condition fell to grade ${gradeOf(str(r.data.grade))} on ${str(r.data.date)}.`);
    }
    return out;
}

function historyOf(c: Ctx360) {
    const rows: Array<{ at: string; byName: string; action: string; note: string; source: string; ref: string }> = [];
    for (const h of objs(c.asset.data.history)) rows.push({ at: str(h.at), byName: str(h.byName), action: str(h.action), note: str(h.note), source: 'Asset register', ref: c.asset.id });
    for (const r of c.recs) {
        if (SPEC[r.type]?.financial && !c.rt.valueView) continue;
        for (const h of r.history) rows.push({ at: str(h.at), byName: str(h.byName), action: `${h.override ? '[override] ' : ''}${str(h.action)}`, note: str(h.note), source: SPEC[r.type]?.label ?? r.type, ref: r.code });
    }
    for (const w of c.maint?.orders ?? []) if (!w.open && w.date) rows.push({ at: `${w.date}T00:00:00.000Z`, byName: '', action: w.reactive ? 'breakdown or repair closed' : 'maintenance closed', note: `${w.type}: ${w.title}`, source: 'Maintenance', ref: w.id });
    return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 600);
}

function view(ctx: OrgContext, c: Ctx360) {
    const a = c.asset.data, fin = c.rt.valueView;
    const lc = lifecycleCode(c);
    const visible = c.recs.filter((r) => fin || !SPEC[r.type]?.financial);
    const g = c.vs.condition ? gradeOf(str(c.vs.condition.data.grade)) : null;
    const v = c.vs.valuation;
    const rs = revaluationStatus(v ? { date: str(v.data.valuationDate), code: v.code, concluded: n(o(v.data.calc).concluded), carryingAtValuation: 0 } : null, { today: today(), settings: c.settings, carryingNow: c.vs.book?.carrying ?? 0, changesSince: v ? changesSince(c, str(v.data.valuationDate)) : [] });
    const imp = c.vs.impairment;
    return {
        asset: { tag: c.asset.id, name: str(a.name), status: str(a.status), className: str(a.className), nodeId: str(a.nodeId), nodeName: str(a.nodeName), workCenterId: str(a.workCenterId), workCenterCode: str(a.workCenterCode), lifecycle: lc ? { code: lc.code, label: lc.label, color: lc.color } : null, criticality: o(a.criticality) },
        currency: c.local, rights: c.rt, testMode: ctx.testMode === true, myUid: ctx.uid, settings: c.settings, live: LIVE_ASSET.includes(str(a.status)),
        records: visible.map((r) => recordView(ctx, c, r)),
        condition: c.vs.condition ? { code: c.vs.condition.code, grade: g, date: str(c.vs.condition.data.date), rul: n(c.vs.condition.data.rul), action: str(c.vs.condition.data.action) } : null,
        conditionTrend: c.recs.filter((r) => r.type === 'condition' && r.status === 'approved').map((r) => ({ date: str(r.data.date), grade: gradeOf(str(r.data.grade)), rul: n(r.data.rul) })).sort((x, y) => x.date.localeCompare(y.date)),
        custody: c.vs.custody ? { code: c.vs.custody.code, status: c.vs.custody.status, custodian: c.users.get(str(c.vs.custody.data.custodian)) ?? str(c.vs.custody.data.custodian), from: str(c.vs.custody.data.from), until: str(c.vs.custody.data.until), location: str(c.vs.custody.data.location) } : null,
        criticality: { cls: str(o(a.criticality).cls), risk: o(a.criticality).risk ?? null, reviewDue: str(o(a.criticality).reviewDue), ratings: o(c.crit.ratings) },
        value: fin ? {
            basis: c.vs.basis, basisSource: c.vs.basisSource, gaps: c.vs.gaps, book: c.vs.book, measurement: c.settings.measurement,
            valuation: v ? { code: v.code, date: str(v.data.valuationDate), concluded: n(o(v.data.calc).concluded), fvlcd: n(o(v.data.calc).fvlcd), hierarchy: str(o(v.data.calc).hierarchy), purpose: str(v.data.purpose) } : null,
            valuations: c.recs.filter((r) => r.type === 'valuation' && ['approved', 'superseded'].includes(r.status)).map((r) => ({ code: r.code, date: str(r.data.valuationDate), concluded: n(o(r.data.calc).concluded) })).sort((x, y) => x.date.localeCompare(y.date)),
            revaluation: rs,
            impairment: imp ? { code: imp.code, date: str(imp.data.assessmentDate), verdict: str(o(imp.data.calc).verdict), text: str(o(imp.data.calc).verdictText), loss: n(o(imp.data.calc).loss), reversal: n(o(imp.data.calc).reversal) } : null,
            revenue: c.revenue, cgu: { carrying: c.cguCarrying, share: c.assetShare }, evidence: evidenceOf(c),
            newValuationContext: valuationContext(c, today()), newImpairmentContext: impairmentContext(c, { assessmentDate: today(), trigger: 'annual', unit: 'asset' }),
        } : null,
        maintenance: c.maint, maintenanceNote: c.maintNote, reliability: c.reliability,
        alerts: alertsOf(c), history: historyOf(c),
    };
}

// ----- After a record changes status -----

async function afterStatus(ctx: OrgContext, c: Ctx360, r: Rec) {
    const supersede = async (type: string) => {
        for (const x of c.recs.filter((y) => y.type === type && y.status === 'approved' && y.code !== r.code)) await writeRec(ctx, { ...x, status: 'superseded' }, x, 'superseded', `by ${r.code}`);
    };
    if (r.type === 'valuation' && r.status === 'approved') await supersede('valuation');
    if (r.type === 'basis' && r.status === 'approved') await supersede('basis');
    if (r.type === 'decommission' && r.status === 'verified') {
        const code = str(r.data.mode) === 'temporary' ? 'ALS-010' : 'ALS-011';
        const label = c.statuses.find((x) => x.code === code)?.label ?? code;
        await setLifecycleFromCare(ctx, c.asset.id, code, label, `${r.code} verified`);
    }
    if (r.type === 'held_for_sale' && r.status === 'classified') await setLifecycleFromCare(ctx, c.asset.id, 'ALS-012', c.statuses.find((x) => x.code === 'ALS-012')?.label ?? 'Held for disposal', `${r.code} classified as held for sale (IFRS 5)`);
    if (r.type === 'held_for_sale' && r.status === 'withdrawn') await setLifecycleFromCare(ctx, c.asset.id, 'ALS-005', c.statuses.find((x) => x.code === 'ALS-005')?.label ?? 'In service', `${r.code} withdrawn from sale (IFRS 5.26)`);
    if (r.type === 'disposal' && r.status === 'disposed') {
        for (const h of c.recs.filter((x) => x.type === 'held_for_sale' && x.status === 'classified')) await writeRec(ctx, { ...h, status: 'sold', data: { ...h.data, soldBy: r.code } }, h, 'sold', `by ${r.code}`);
    }
    if (r.type === 'disposal' && r.status === 'disposed') await retireAssetFromDisposal(ctx, c.asset.id, `${r.code}: ${str(r.data.documentRef)}; gain or loss ${n(o(r.data.calc).gainLoss)} ${c.local}`);
}

async function startApproval(ctx: OrgContext, r: Rec, a: ActionSpec, amount: number) {
    const route = await approvalRoute(ctx.orgId, ctx.me, amount, await getAuthority(ctx.orgId), ctx.testMode === true);
    if (route.problems.length && !bypass(ctx, 'ast.care.authority_route')) throw new HttpError(409, route.problems.join(' '));
    if (!route.steps.length) throw new HttpError(409, 'The chart of authority gives no approval level for this amount. Ask the chart of authority administrator to set the bands.');
    return { steps: route.steps, authorityVersion: route.authorityVersion, amount, to: a.to, from: r.status, requestedBy: ctx.uid, requestedByName: nameOf(ctx), requestedAt: nowIso() } as Obj;
}
const amountOf = (spec: RecordSpec, data: Obj) => Math.abs(n(o(data.calc)[spec.amount ?? 'amount'] ?? data[spec.amount ?? 'amount']));

// ----- Routes -----

export const astCareRoutes = {
    'POST /api/org/ast/care/asset': [
        orgRoute('org.ast.care.asset', 'AST.view', async (ctx) => {
            const c = await build(ctx, str(ctx.body.tag), { maintenance: true });
            const v = view(ctx, c), tag = c.asset.id, node = str(c.asset.data.nodeId);
            const { photosOf } = await import('./astLabels');
            const { locCode } = await import('./astLabelCodes');
            const [photos, label, verItems, transfers, canPhoto] = await Promise.all([photosOf(ctx.orgId, tag, 12), getDoc(`${root(ctx.orgId)}/ast_labels/${tag}`),
                runQuery({ from: [{ collectionId: 'ast_verification_items' }], where: fieldEq('tag', tag) }, root(ctx.orgId)), listDocs(`${root(ctx.orgId)}/ast_transfers`),
                (async () => (can(ctx, 'AST.care.manage') && (await allowedAt(ctx, ['AST.care.manage'], node, 'write'))) || (can(ctx, 'AST.edit') && (await allowedAt(ctx, ['AST.edit'], node, 'write'))))()]);
            // Every scan of the asset at counts (earlier counts kept one scan per item; documents keep one per sheet).
            const scans = verItems.flatMap((i) => [...(str(o(i.data.scan).at) ? [o(i.data.scan)] : []), ...Object.values(o(i.data.scans)).map(o)].map((sc) => ({ campaign: str(i.data.campaign), status: str(i.data.status), scan: sc })))
                .filter((x) => str(x.scan.at)).sort((a, b) => str(b.scan.at).localeCompare(str(a.scan.at)));
            const mine = transfers.map((t) => t.data).filter((t) => objs(t.assets).some((a) => str(a.tag) === tag));
            const history = [...v.history,
                ...scans.map((i) => ({ at: str(i.scan.at), byName: str(i.scan.byName), action: `counted: ${str(i.scan.result || i.status).replace(/_/g, ' ')}`, note: str(i.scan.atNode), source: 'Verification', ref: str(i.scan.doc) || i.campaign })),
                ...mine.flatMap((t) => objs(t.history).map((h) => ({ at: str(h.at), byName: str(h.byName), action: `transfer ${str(h.action)}`, note: str(h.note), source: 'Transfer', ref: str(t.code) })))].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 800);
            const moved = !!label && str(label.data.loc) !== locCode(str(c.asset.data.nodeCode));
            return { ...v, history, photos, canPhoto,
                label: label ? { version: Number(label.data.version), issuedAt: str(label.data.issuedAt), issuedByName: str(label.data.issuedByName), state: label.data.stale === true || moved ? 'replace' : label.data.installed === true ? 'current' : 'install', reason: moved ? 'The asset has moved since the label was issued.' : label.data.installed === true ? str(label.data.staleReason) : 'Issued, not yet installed and scanned back.',
                    installedAt: str(label.data.installedAt), installedByName: str(label.data.installedByName), installOverride: label.data.installOverride === true } : { version: 0, issuedAt: '', issuedByName: '', state: 'none', reason: 'No label issued yet.', installedAt: '', installedByName: '', installOverride: false },
                validation: (() => { const va = o(c.asset.data.validation); return { status: str(c.asset.data.status) === 'validation_pending' ? 'pending' : str(va.at) ? 'validated' : 'not_validated', at: str(va.at), byName: str(va.byName), method: str(va.method), override: va.override === true, labelVersion: Number(va.labelVersion) || 0 }; })(),
                provision: (() => { const p = o(c.asset.data.missingProvision); return str(p.code) ? { code: str(p.code), date: str(p.date), amount: can(ctx, 'AST.value.view') ? Number(p.amount) || 0 : null, ref: str(p.ref) } : null; })(),
                verification: (() => { const lv = o(c.asset.data.lastVerification); if (str(lv.at)) return { campaign: str(lv.session), doc: str(lv.doc), at: str(lv.at), byName: str(lv.byName), status: str(lv.result) };
                    return scans[0] ? { campaign: scans[0].campaign, doc: str(scans[0].scan.doc), at: str(scans[0].scan.at), byName: str(scans[0].scan.byName), status: scans[0].status } : null; })(),
                transfers: mine.filter((t) => !['completed', 'rejected', 'cancelled'].includes(str(t.status))).map((t) => ({ code: str(t.code), status: str(t.status), to: str(t.toLabel), kind: str(t.kind) })) };
        }),
    ],

    'POST /api/org/ast/care/reference': [
        orgRoute('org.ast.care.reference', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const [lists, settings, users] = await Promise.all([careLists(), careSettings(ctx.orgId), usersMap(ctx.orgId)]);
            return { lists, settings, users: [...users.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)), canSetup: can(ctx, CARE_PERM.setup), currency: (str(ctx.org.data.currencyCode) || 'USD').toUpperCase() };
        }),
    ],

    'POST /api/org/ast/care/save': [
        orgRoute('org.ast.care.save', 'AST.view', async (ctx) => {
            const c = await build(ctx, str(ctx.body.tag), { maintenance: ['valuation', 'impairment'].includes(str(ctx.body.type)) });
            const spec = SPEC[str(ctx.body.type)];
            if (!spec) throw new HttpError(400, 'Choose a record type.');
            if (!LIVE_ASSET.includes(str(c.asset.data.status))) throw new HttpError(409, 'Records are kept on approved assets that are not disposed.');
            if (spec.financial && !c.rt.valueView) throw new HttpError(403, 'Financial records need AST.value.view at the asset\'s location.');
            let data: Obj;
            try { data = cleanRecord(spec, ctx.body.data, lookups(c)); } catch (e) { return bad(e); }
            if (['valuation', 'impairment'].includes(spec.type)) data.inputs = o(ctx.body.inputs);
            const code = str(ctx.body.code);
            let override = false;
            if (code) {
                if (!RECORD_CODE.test(code)) throw new HttpError(400, 'Choose a record.');
                const prior = c.recs.find((r) => r.code === code && r.type === spec.type);
                if (!prior) throw new HttpError(404, 'Record not found.');
                const fl = recordActions(ctx, prior, c.rt, true);
                if (!fl.edit) throw new HttpError(403, `This ${spec.label.toLowerCase()} can no longer be changed, or you do not hold the right to change it.`);
                override = fl.editOverride;
                let next: Obj;
                try { next = computeFor(c, spec.type, { ...prior.data, ...data }, code); } catch (e) { return bad(e); }
                await writeRec(ctx, { ...prior, data: next }, prior, 'edited', spec.label, override);
                return { ok: true, code };
            }
            if (!holds(ctx, c.rt, spec.create, null)) {
                if (ctx.testMode === true && c.rt.view) { override = true; bypass(ctx, `ast.care.${spec.type}.create`); }
                else throw new HttpError(403, `Recording a ${spec.label.toLowerCase()} needs ${CARE_PERM[spec.create as keyof typeof CARE_PERM]} at the asset's location.`);
            }
            const openOf = (type: string) => c.recs.filter((r) => r.type === type && SPEC[type].open.includes(r.status));
            if (['custody', 'basis', 'valuation', 'impairment', 'decommission', 'disposal', 'held_for_sale'].includes(spec.type) && openOf(spec.type).length)
                throw new HttpError(409, `${openOf(spec.type)[0].code} is still open. Finish or cancel it first${spec.type === 'custody' ? ' (return the asset before a new custodian takes it)' : ''}.`);
            if (spec.type === 'disposal' && c.recs.some((r) => r.type === 'decommission' && ['in_progress', 'completed'].includes(r.status))) throw new HttpError(409, 'Finish the decommissioning first.');
            if (spec.type === 'valuation') {
                const based = str(ctx.body.basedOn);
                if (based) { const p = c.recs.find((r) => r.code === based && r.type === 'valuation'); if (!p) throw new HttpError(400, 'The valuation to start from was not found.'); data.basedOn = p.code; }
            }
            try { data = computeFor(c, spec.type, data); } catch (e) { return bad(e); }
            const year = Number(today().slice(0, 4));
            const newCode = recordCode(spec.prefix, year, await nextOrgCounter(ctx.orgId, `ast_${spec.prefix}_${year}`));
            const now = nowIso();
            const r: Rec = { code: newCode, type: spec.type, status: spec.initial, assetTag: c.asset.id, nodeId: str(c.asset.data.nodeId), data, approval: null, createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedBy: ctx.uid, updatedByName: nameOf(ctx), updatedAt: now, history: [], updateTime: '' };
            await writeRec(ctx, r, null, 'created', `${spec.label}${data.basedOn ? ` from ${str(data.basedOn)}` : ''}`, override);
            return { ok: true, code: newCode };
        }),
    ],

    'POST /api/org/ast/care/act': [
        orgRoute('org.ast.care.act', 'AST.view', async (ctx) => {
            const c = await build(ctx, str(ctx.body.tag), { maintenance: true });
            const r = c.recs.find((x) => x.code === str(ctx.body.code));
            if (!r) throw new HttpError(404, 'Record not found.');
            const spec = SPEC[r.type];
            if (spec.financial && !c.rt.valueView) throw new HttpError(403, 'Financial records need AST.value.view at the asset\'s location.');
            const key = str(ctx.body.action);
            const fl = recordActions(ctx, r, c.rt, LIVE_ASSET.includes(str(c.asset.data.status)));
            const flag = fl.actions.find((x) => x.key === key && x.key);
            if (!flag) throw new HttpError(403, fl.actions.find((x) => x.why)?.why || 'You cannot take this action on this record now.');
            const override = flag.override;
            if (override) bypass(ctx, `ast.care.${r.type}.${key}`);
            const now = nowIso();
            let next: Rec = { ...r, data: { ...r.data } }, note = '';
            if (key === 'approve_step' || key === 'return_approval' || key === 'reject_approval') {
                const ap = o(r.approval);
                if (key === 'approve_step') {
                    confirmed(ctx.body, 'Confirm you reviewed the amount, the evidence and the calculation.');
                    note = str(ctx.body.reason).slice(0, 300);
                    const step = pendingStep(ap)!;
                    const steps = objs(ap.steps).map((s) => (s === step ? { ...s, status: 'approved', by: ctx.uid, byName: nameOf(ctx), at: now, note, override } : s));
                    const done = steps.every((s) => str(s.status) === 'approved');
                    next = { ...next, approval: { ...ap, steps }, status: done ? str(ap.to) : 'pending_approval' };
                } else {
                    note = reasonOf(ctx.body, key === 'reject_approval' ? 'Give the reason for rejecting' : 'Say what must change');
                    const back = ['valuation', 'impairment'].includes(r.type) ? 'returned' : r.type === 'decommission' ? 'returned' : 'draft';
                    next = { ...next, approval: { ...ap, closed: key, closedBy: ctx.uid, closedAt: now, note }, status: key === 'reject_approval' ? (spec.statuses.rejected ? 'rejected' : 'cancelled') : back };
                }
            } else {
                const a = spec.actions.find((x) => x.key === key);
                if (!a) throw new HttpError(400, 'Unknown action.');
                if (a.reason === 'required') note = reasonOf(ctx.body, 'Give the reason');
                else note = str(ctx.body.reason).slice(0, 500);
                if (a.confirm) confirmed(ctx.body, a.confirm);
                if (a.fields?.length) {
                    const lk = lookups(c);
                    try { for (const f of a.fields) next.data[f.key] = cleanField(f, o(ctx.body.values)[f.key], lk); } catch (er) { return bad(er); }
                    if (r.type === 'modification' && key === 'complete' && str(next.data.completedOn) > today()) throw new HttpError(400, 'The completion date cannot be in the future.');
                    if (r.type === 'disposal' && key === 'complete' && str(next.data.disposedOn) > today()) throw new HttpError(400, 'The disposal date cannot be in the future.');
                    if (r.type === 'decommission' && key === 'complete' && str(next.data.completedOn) > today()) throw new HttpError(400, 'The completion date cannot be in the future.');
                }
                // Figures are recomputed on today's records before review, approval and disposal.
                if (['valuation', 'impairment', 'disposal', 'held_for_sale'].includes(r.type)) { try { next.data = computeFor(c, r.type, next.data, r.code); } catch (e) { return bad(e); } }
                if (r.type === 'held_for_sale' && ['remeasure', 'extend', 'withdraw'].includes(key)) {
                    const d = next.data, who = { by: ctx.uid, byName: nameOf(ctx), at: now };
                    const after = (k: string) => { if (str(d[k]) < str(d.classificationDate)) throw new HttpError(400, 'The date cannot be before the classification date.'); if (str(d[k]) > today()) throw new HttpError(400, 'The date cannot be in the future.'); };
                    if (key === 'remeasure') { after('remeasureDate'); d.remeasurements = [...objs(d.remeasurements), { date: d.remeasureDate, fairValue: d.newFairValue, costsToSell: d.newCostsToSell, note: d.remeasureNote, ...who }]; }
                    if (key === 'extend') { if (str(d.newExpectedDate) <= str(objs(d.extensions).slice(-1)[0]?.newExpectedDate ?? d.expectedSaleDate)) throw new HttpError(400, 'The new expected date must be later than the current one.'); d.extensions = [...objs(d.extensions), { newExpectedDate: d.newExpectedDate, reason: d.extensionReason, ...who }]; }
                    if (key === 'withdraw') { after('withdrawDate'); d.withdrawal = { date: d.withdrawDate, recoverableAmount: d.recoverableAmount, reason: d.withdrawReason, ...who }; }
                    for (const k of ['remeasureDate', 'newFairValue', 'newCostsToSell', 'remeasureNote', 'newExpectedDate', 'extensionReason', 'withdrawDate', 'recoverableAmount', 'withdrawReason']) delete d[k];
                }
                if (key === 'accept_review') next.data.review = { by: ctx.uid, byName: nameOf(ctx), at: now, findings: str(next.data.reviewFindings), override };
                if (r.type === 'impairment' && key === 'submit_review' && str(o(next.data.calc).verdict) === 'insufficient') throw new HttpError(409, 'The test cannot conclude: give a fair value or value-in-use cash flows.');
                // Retiring or decommissioning changes the asset itself: check it can change before recording the step.
                if ((r.type === 'disposal' && key === 'confirm') || (r.type === 'decommission' && key === 'verify')) {
                    if (str(c.asset.data.status) !== 'active') throw new HttpError(409, `${c.asset.id} has a register change waiting for approval. Have it decided first.`);
                    if (r.type === 'disposal') await assertUtilitySourceUnlinked(ctx.orgId, c.asset.id);
                }
                const amount = amountOf(spec, next.data);
                if (a.coa || (a.coaIfAmount && amount > 0)) next = { ...next, status: 'pending_approval', approval: await startApproval(ctx, r, a, amount) };
                else next = { ...next, status: a.to };
            }
            await writeRec(ctx, next, r, key, note, override);
            if (next.status !== r.status) await afterStatus(ctx, c, next);
            return { ok: true, status: next.status };
        }),
    ],

    'POST /api/org/ast/care/settings': [
        orgRoute('org.ast.care.settings', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const doc = await getDoc(SETTINGS(ctx.orgId));
            if (str(ctx.body.action) !== 'save') return { settings: await careSettings(ctx.orgId), canSetup: can(ctx, CARE_PERM.setup), history: objs(doc?.data.history).slice(0, 10) };
            if (!can(ctx, CARE_PERM.setup)) throw new HttpError(403, 'Changing the valuation and care settings needs AST.care.setup.');
            const reason = reasonOf(ctx.body, 'Give the reason for the change');
            confirmed(ctx.body, 'Confirm the new settings apply to carrying amounts, valuations and impairment tests from now on.');
            const clean = cleanSettings(ctx.body.settings);
            const version = (Number(doc?.data.version) || 0) + 1, now = nowIso();
            const data = { ...clean, version, updatedAt: now, updatedBy: ctx.uid, updatedByName: nameOf(ctx), history: [{ version, at: now, by: nameOf(ctx), reason }, ...objs(doc?.data.history)].slice(0, 20) } as unknown as Fields;
            const ok = doc ? await writeDoc(SETTINGS(ctx.orgId), data, { updateTime: doc.updateTime }) : await writeDoc(SETTINGS(ctx.orgId), data, { exists: false });
            if (!ok) throw new HttpError(409, 'Someone else changed the settings. Reload and try again.');
            await record(ctx, 'settings.save', `v${version}`, `${clean.measurement} model, ${clean.method}, revalue every ${clean.revaluationMonths} months: ${reason}`);
            return { ok: true, version };
        }),
    ],

    // Assets Held for Sale (AST › Assets Held for Sale): every IFRS 5 classification in scope.
    'POST /api/org/ast/care/held-for-sale': [
        orgRoute('org.ast.care.held_for_sale', 'AST.view', async (ctx) => {
            requireAst(ctx);
            if (!can(ctx, CARE_PERM.valueView)) throw new HttpError(403, 'Assets held for sale show carrying amounts and fair values: they need AST.value.view.');
            const scope = ctx.role === 'org_super_admin' ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me);
            const [recs, assets] = await Promise.all([runQuery({ from: [{ collectionId: COL }], where: fieldEq('type', 'held_for_sale') }, root(ctx.orgId)), listDocs(`${root(ctx.orgId)}/assets`)]);
            const byTag = new Map(assets.map((a) => [a.id, a]));
            const rows = recs.map(toRec).filter((r) => r.status !== 'cancelled' && (scope === 'all' || scope.has(r.nodeId))).map((r) => {
                const a = byTag.get(r.assetTag), c = hfsCalc(r.data, n(o(r.data.calc).carrying), today());
                return { code: r.code, tag: r.assetTag, name: str(a?.data.name), className: str(a?.data.className), status: r.status, classificationDate: str(r.data.classificationDate), expectedSaleDate: c.expectedSaleDate,
                    monthsHeld: c.monthsHeld, overdue: r.status === 'classified' && c.overdue, extended: c.extended, carrying: c.carrying, fvlcs: c.latestFvlcs, measured: Math.min(c.carrying, c.latestFvlcs), writeDown: c.writeDown,
                    askingPrice: n(r.data.askingPrice), channel: str(r.data.channel), soldBy: str(r.data.soldBy) };
            }).sort((a, b) => b.classificationDate.localeCompare(a.classificationDate));
            const live = rows.filter((r) => r.status === 'classified');
            const sum = (k: 'carrying' | 'measured' | 'writeDown' | 'askingPrice') => r2(live.reduce((t, r) => t + r[k], 0));
            return { currency: (str(ctx.org.data.currencyCode) || 'USD').toUpperCase(), rows, lists: (await careLists()).astSaleChannels,
                totals: { held: live.length, pending: rows.filter((r) => r.status === 'pending_approval').length, carrying: sum('carrying'), measured: sum('measured'), writeDown: sum('writeDown'), asking: sum('askingPrice'),
                    overdue: live.filter((r) => r.overdue).length, sold: rows.filter((r) => r.status === 'sold').length, withdrawn: rows.filter((r) => r.status === 'withdrawn').length } };
        }),
    ],

    // Value and care across the assets in scope (Asset Lifecycle Dashboard › Value & care).
    'POST /api/org/ast/care/portfolio': [
        orgRoute('org.ast.care.portfolio', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const local = (str(ctx.org.data.currencyCode) || 'USD').toUpperCase();
            const scope = ctx.role === 'org_super_admin' ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me);
            const [assets, recAll, settings, cat, fx, users, orders] = await Promise.all([listDocs(`${root(ctx.orgId)}/assets`), listDocs(`${root(ctx.orgId)}/${COL}`), careSettings(ctx.orgId), catalogOf(ctx.orgId), currencyTable(), usersMap(ctx.orgId),
                o(ctx.org.data.modules).MNT === true ? listDocs(`${root(ctx.orgId)}/work_orders`) : Promise.resolve([] as Doc[])]);
            const fin = can(ctx, CARE_PERM.valueView), costs = fin || can(ctx, 'MNT.view');
            const recBy = new Map<string, Rec[]>();
            for (const d of recAll) { const r = toRec(d); recBy.set(r.assetTag, [...(recBy.get(r.assetTag) ?? []), r]); }
            const yearAgo = `${Number(today().slice(0, 4)) - 1}${today().slice(4)}`;
            const cost12 = new Map<string, number>();
            for (const w of orders) { const t = str(w.data.assetTag); const date = (str(w.data.closedAt) || str(w.data.completedAt) || str(w.data.createdAt)).slice(0, 10); if (t && date >= yearAgo && str(w.data.status) !== 'cancelled') cost12.set(t, (cost12.get(t) ?? 0) + woCost(w.data as Obj).total); }
            const rows = assets.filter((a) => LIVE_ASSET.includes(str(a.data.status)) && (scope === 'all' || scope.has(str(a.data.nodeId)))).map((a) => {
                const recs = recBy.get(a.id) ?? [];
                const vs = valueState(a, recs, cat, settings, local, fx);
                const g = vs.condition ? gradeOf(str(vs.condition.data.grade)) : null;
                const v = vs.valuation, imp = vs.impairment;
                const rs = revaluationStatus(v ? { date: str(v.data.valuationDate), code: v.code, concluded: n(o(v.data.calc).concluded), carryingAtValuation: 0 } : null, { today: today(), settings, carryingNow: vs.book?.carrying ?? 0, changesSince: [] });
                return {
                    tag: a.id, name: str(a.data.name), className: str(a.data.className), cls: str(o(a.data.criticality).cls), grade: g, conditionDate: vs.condition ? str(vs.condition.data.date) : '',
                    custodian: vs.custody ? users.get(str(vs.custody.data.custodian)) ?? '' : '', open: recs.filter((r) => SPEC[r.type]?.open.includes(r.status) && (fin || !SPEC[r.type].financial)).length,
                    maintenance12: costs ? r2(cost12.get(a.id) ?? 0) : null,
                    cost: fin ? vs.book?.grossCost ?? null : null, carrying: fin ? vs.book?.carrying ?? null : null, fairValue: fin && v ? n(o(v.data.calc).concluded) : null, valuationDate: fin && v ? str(v.data.valuationDate) : '',
                    verdict: fin && imp ? str(o(imp.data.calc).verdict) : '', impairmentLoss: fin ? vs.book?.accumulatedImpairment ?? null : null, revaluationDue: fin ? rs.due : null, remainingLife: vs.book?.remainingLife ?? null,
                };
            });
            const sum = (k: 'cost' | 'carrying' | 'fairValue' | 'maintenance12' | 'impairmentLoss') => r2(rows.reduce((a, r) => a + (Number(r[k]) || 0), 0));
            const grades = [1, 2, 3, 4, 5].map((k) => ({ grade: k, count: rows.filter((r) => r.grade === k).length }));
            return {
                currency: local, financial: fin, costs, measurement: settings.measurement, rows,
                totals: { assets: rows.length, cost: fin ? sum('cost') : null, carrying: fin ? sum('carrying') : null, fairValue: fin ? sum('fairValue') : null, impairment: fin ? sum('impairmentLoss') : null, maintenance12: costs ? sum('maintenance12') : null,
                    unassessed: rows.filter((r) => r.grade === null).length, noCustodian: rows.filter((r) => !r.custodian).length, impaired: rows.filter((r) => r.verdict === 'impaired').length, valuationDue: rows.filter((r) => r.revaluationDue).length, noBasis: fin ? rows.filter((r) => r.carrying === null).length : null },
                grades,
            };
        }),
    ],
};

/** Ways to dispose of an asset, for the request in Projects › Budget. */
export async function disposalMethods(): Promise<Array<{ code: string; label: string }>> { return (await careLists()).astDisposalMethods.filter((x) => x.selectable).map((x) => ({ code: x.code, label: x.label })); }
/** Opens the disposal record of an asset after its request was approved. Its own approval and confirmation follow here, as always. */
export async function openDisposal(ctx: OrgContext, tag: string, raw: Obj, by: { uid: string; name: string }, ref: string): Promise<string> {
    const c = await build(ctx, tag, { maintenance: false }), spec = SPEC.disposal, had = c.recs.find((r) => r.type === 'disposal' && (str(r.data.requestRef) === ref || spec.open.includes(r.status)));
    if (had) return had.code;
    if (!LIVE_ASSET.includes(str(c.asset.data.status))) throw new HttpError(409, `${tag} is not an approved asset in use.`);
    let data: Obj; try { data = { ...computeFor(c, 'disposal', cleanRecord(spec, raw, lookups(c))), requestRef: ref }; } catch (e) { return bad(e); }
    const year = Number(today().slice(0, 4)), code = recordCode(spec.prefix, year, await nextOrgCounter(ctx.orgId, `ast_${spec.prefix}_${year}`)), now = nowIso();
    await writeRec(ctx, { code, type: 'disposal', status: spec.initial, assetTag: c.asset.id, nodeId: str(c.asset.data.nodeId), data, approval: null, createdBy: by.uid, createdByName: by.name, createdAt: now, updatedBy: by.uid, updatedByName: by.name, updatedAt: now } as unknown as Rec, null, 'created', `from ${ref}`);
    return code;
}
