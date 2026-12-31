import { judgesOf, orderHands, supplierGaps } from './purchaseHands';
import { receivedPart, type PartRule } from '../src/shared/unitRules';
import { onRecord } from './recordLock';
import { awayFromFinance } from './accountAdvice';
import { isTest, mailSubject, mailTo, needRealSupplier, solo, testMark } from './testRecords';
import { testSwitch } from './testPurchase';
import { stampOf, withKinds } from './purchaseKinds';
import { classOf } from '../src/shared/purchaseKinds';
import { needClear, needClearId, needDeliverable } from './supplierScreening';
import { agreementNote, needAgreed } from './sourcing';
import { needConduct } from './supplierConduct';
import { orderReserve, settle } from './purchaseBudget';
import { needNoComplaint } from './publicTenders';
import { secrets } from './platform/sdk';
import { HttpError, deleteDoc, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { effectiveAccess, hasPerm, normalizeOrgRole, orgRoute, type OrgContext } from './guards';
import { bypass } from './testModeCore';
import { orgUsers, record } from './org';
import { allowedNodeIds, nextOrgCounter } from './positions';
import { col as structureCol } from './structure';
import { can, requireProcurement, requirementsPath } from './procurementSetup';
import { covers, deskScope, lineKeyOf, ownersOf, type DeskScope } from './buyerGroups';
import { METHODS, buyingPolicy, getAuthority, resolveAuthority, type Authority } from './procurementPolicy';
import { bankVerified, vendorsPath } from './vendors';
import { rulesForLines, entityOfLines } from './procurementRules';
import { amendmentProblems, convertQty } from '../src/shared/procurementStandard';
import { delegatesFor, type Delegate } from './approvalCover';
import { agreedLine, approvalDays, daysUntil, pricesEnd, pricesExpired, supplierSync, versionDiff, versionUnconfirmed } from '../src/shared/purchaseTiming';
import { receiveGoods, receiptPlan } from './finOps';
import { lineRules } from './unitRules';
import { checkChosenGl, checkWorkOrderGl, linkedWorkOrderGl, commit, withLock, type Write } from './finCore';
import { chargesTotal, rescaleCharges, type Charge } from '../src/shared/procurementCharges';
import {preparePoApprovalBudget,preparePoCancellationBudget,parsePoGatePolicy,PO_GATE_PATH} from './corporatePoBudget';
import { agreementLinker, loadLinkData } from './agreementPerformance';
import { orderDateOf } from './vendorPerformanceModel';
import { RESPONSIBILITY_VERSION, verificationProblems } from '../src/shared/postingVerification';
import { samePurchaseScope } from '../src/shared/projectScopes';

// Purchase requisitions (PRQ + 9 digits) and purchase orders (PO + 9 digits).
//   organizations/{org}/procurement_requisitions/{PRQ000000001}   one per recommended quotation
//   organizations/{org}/procurement_orders/{PO000000001}          the order, its lines, validation, approval, deliveries
//   organizations/{org}/procurement_setup/orders                  order settings (send approved orders automatically)
// Flow: recommended quotation -> requisition (Draft) -> confirmed by the requester -> new order or consolidated into a
// matching draft order -> validated -> confirmed -> approved level by level (chart of authority) -> open -> sent
// (automatic email or print) -> delivered partially / in full. Everything is audited, versioned and checked on the server.

type Obj = Record<string, unknown>;
export const RQ_ID = /^PRQ\d{9}$/;
// New orders are PO + 8 digits with a version, PO00000012-V1. Older orders keep their nine-digit number (no version suffix).
export const PO_ID = /^PO(\d{8}|\d{9})(-V\d{1,3})?$/;
export const BASE_ID = /^PO(\d{8}|\d{9})$/;
const MAX_LINES = 200;
const MAX_DELIVERIES = 60;
const MAX_VERSIONS = 50;

export const baseOf = (id: string) => id.replace(/-V\d+$/, '');
export const verOf = (id: string) => {
    const m = /-V(\d+)$/.exec(id);
    return m ? Number(m[1]) : 1;
};

export const reqsPath = (orgId: string) => `organizations/${orgId}/procurement_requisitions`;
export const ordersPath = (orgId: string) => `organizations/${orgId}/procurement_orders`;
export const casesPath = (orgId: string) => `organizations/${orgId}/procurement_quotations`;

/**
 * Why a recommended quotation cannot go on to a requisition and purchase order yet, or ''. A recommendation with fewer
 * quotes than the chart of authority asks for (it carries a shortfall reason) needs its waiver approved first.
 */
export function waiverBlock(q: Obj): string {
    const rec = o(q.recommendation);
    if (!str(rec.shortfallReason)) return '';
    const w = o(rec.waiver);
    if (str(w.status) === 'approved') return '';
    return isObj(rec.waiver) ? 'The exception for less competition is waiting for approval on the quotation.' : 'This quotation has less competition than the chart of authority asks for: request the exception on the quotation and have it approved first.';
}
const settingsPath = (orgId: string) => `organizations/${orgId}/procurement_setup/orders`;
const visibilityPath = (orgId: string) => `organizations/${orgId}/procurement_setup/po_visibility`;

export const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
export const o = (v: unknown): Obj => (isObj(v) ? v : {});
export const today = () => new Date().toISOString().slice(0, 10);
export const nameOfUser = (u: Doc | null | undefined) => (u ? [str(u.data.firstName), str(u.data.lastName)].filter(Boolean).join(' ') || str(u.data.email) : '');
export const cleanText = (v: unknown) => str(v).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
export const oneLine = (v: unknown, max: number) => cleanText(v).replace(/\s+/g, ' ').slice(0, max);
export const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const addDays = (iso: string, n: number) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
};
export const reasonOf = (b: Obj, min = 10) => {
    const r = cleanText(b.reason);
    if (r.length < min || r.length > 400) throw new HttpError(400, `Give a reason of ${min} to 400 characters.`);
    return r;
};

export const PO_STATUS: Record<string, string> = {
    draft: 'Draft',
    validated: 'Validated',
    pending_approval: 'Confirmed, in approval',
    open: 'Approved, open',
    sent: 'Sent to supplier',
    partial: 'Delivered partially',
    full: 'Delivered in full',
    rejected: 'Rejected',
    cancelled: 'Cancelled',
    returned: 'Returned, replaced by a new version',
    superseded: 'Superseded by a newer version',
};
export const RQ_STATUS: Record<string, string> = {
    draft: 'Draft: waiting for the requester',
    confirmed: 'Confirmed by the requester',
    returned: 'Returned by the requester',
    converted: 'Converted to a purchase order',
    suspended: 'Suspended: being revised',
    cancelled: 'Cancelled',
};
export const PLACED = ['open', 'sent', 'partial', 'full'];
export const DELIVERING = ['open', 'sent', 'partial'];
export const TYPE_LABEL: Record<string, string> = { material: 'Materials', service: 'Services', asset: 'Assets', mixed: 'Project scope' };
/** One supplier delivers a whole project scope on one order, whatever kinds of items it holds. */
export const wholeScope = (lines: Obj[]) => lines.length > 0 && lines.every((l) => o(l.investment).rfp === true && str(o(l.investment).package) === str(o(lines[0].investment).package));

// ----- Rates, prices and items -----

/** Latest conversion of each currency to the organization currency, from the platform currency list. */
export async function ratesOf(orgCurrency: string) {
    const doc = await getDoc('reference/currencies');
    const per = new Map<string, number>([['USD', 1]]);
    for (const c of objs(doc?.data.items)) {
        const u = Number(c.unitsPerUsd);
        if (c.enabled !== false && /^[A-Z]{3}$/.test(str(c.code)) && u > 0) per.set(str(c.code), u);
    }
    const rate = (code: string): number | null => {
        if (!code) return null;
        if (code === orgCurrency) return 1;
        const q = per.get(code);
        const b = per.get(orgCurrency);
        return q && b ? Math.round((b / q) * 1e6) / 1e6 : null;
    };
    return { rate, asOf: str(doc?.data.ratesUpdatedAt) || str(doc?.data.loadedAt) };
}

/** Two lines are the same material when they carry the same catalogue code, or the same name when there is no code. */
export const itemKey = (l: Obj) => {
    const code = str(l.itemCode);
    return code ? `${str(l.type)}:${code}` : `${str(l.type)}:n:${str(l.itemName).trim().toLowerCase()}`;
};
const netPrice = (ql: Obj | undefined, q: Obj) => {
    if (!ql) return 0;
    return round((Number(ql.unitPrice) || 0) * (1 - (Number(ql.discountPct) || 0) / 100) * (1 - (Number(q.discountPct) || 0) / 100), 4);
};

export interface LastPrice {
    unitPrice: number;
    currency: string;
    fxRate: number | null;
    vendorName: string;
    date: string;
    ref: string;
    source: string;
}

/** The last price paid or agreed for each item of a quotation: from placed orders, else from earlier recommended quotations. */
export async function lastPricesFor(orgId: string, orgCurrency: string, lines: Obj[], excludeCaseId = ''): Promise<Map<number, LastPrice>> {
    const want = new Map<string, number[]>();
    for (const l of lines) want.set(itemKey(l), [...(want.get(itemKey(l)) ?? []), Number(l.no)]);
    const found = new Map<string, LastPrice>();
    const [pos, cases] = await Promise.all([listDocs(ordersPath(orgId)), listDocs(casesPath(orgId))]);
    const offer = (k: string, p: LastPrice) => {
        const cur = found.get(k);
        if (!cur || p.date > cur.date) found.set(k, p);
    };
    for (const p of pos) {
        if (!PLACED.includes(str(p.data.status))) continue;
        const date = (str(p.data.approvedAt) || str(p.data.createdAt)).slice(0, 10);
        for (const l of objs(p.data.lines)) {
            const k = itemKey(l);
            const price = Number(l.netUnitPrice);
            if (want.has(k) && price > 0) offer(k, { unitPrice: price, currency: str(p.data.currency), fxRate: Number(p.data.fxRate) || null, vendorName: str(p.data.vendorName), date, ref: str(p.data.number) || p.id, source: 'Purchase order' });
        }
    }
    for (const c of cases) {
        if (c.id === excludeCaseId) continue;
        const rec = o(c.data.recommendation);
        const q = objs(c.data.quotes).find((x) => str(x.id) === str(rec.quoteId));
        if (!q) continue;
        const date = str(rec.at).slice(0, 10);
        for (const cl of objs(c.data.lines)) {
            const k = itemKey(cl);
            if (!want.has(k)) continue;
            const price = netPrice(objs(q.lines).find((x) => Number(x.no) === Number(cl.no) && x.bid !== false), q);
            if (price > 0) offer(k, { unitPrice: price, currency: str(q.currency), fxRate: str(q.currency) === orgCurrency ? 1 : Number(q.fxRate) || null, vendorName: str(q.vendorName), date, ref: str(c.data.number) || c.id, source: 'Recommended quotation' });
        }
    }
    const out = new Map<number, LastPrice>();
    for (const [k, nos] of want) {
        const p = found.get(k);
        if (p) for (const n of nos) out.set(n, p);
    }
    return out;
}

// ----- People and positions -----

interface Pos {
    title: string;
    parentCode: string;
}
export async function positionsMap(orgId: string): Promise<Map<string, Pos>> {
    return new Map((await listDocs(`organizations/${orgId}/positions`)).map((p): [string, Pos] => [p.id, { title: str(p.data.title), parentCode: str(p.data.parentCode) }]));
}
export function activeAssignments(user: Doc | null | undefined): Obj[] {
    const t = today();
    return objs(user?.data.assignments).filter((a) => str(a.positionCode) && (!str(a.startsOn) || str(a.startsOn) <= t) && (!str(a.endsOn) || str(a.endsOn) >= t));
}
export const myPositions = (user: Doc | null | undefined) => activeAssignments(user).map((a) => str(a.positionCode));
function primaryPosition(user: Doc | null | undefined): string {
    const list = activeAssignments(user);
    return str((list.find((a) => str(a.type) === 'primary') ?? list[0])?.positionCode);
}

export interface Step {
    level: string;
    title: string;
    positionCode: string;
    positionTitle: string;
    viaReportingLine: boolean;
    status: 'pending' | 'approved';
    by: string;
    byName: string;
    at: string;
    note: string;
    /** The individual declaration made as this approval was given. Older approvals may not have one. */
    interestDeclaration?: { value: 'none'; uid: string; name: string; at: string; rev: number };
    /** People a holder of this job role named to act for them, in date and up to a value. */
    delegates?: Delegate[];
    /** The next authority level that may also act after the step waited too long. */
    escalatedTo?: string;
    escalatedAt?: string;
}
/** May this person act on a step: they hold its job role, are a delegate in date and within the limit, or it escalated to them. */
export function holdsStep(ctx: Pick<OrgContext, 'uid' | 'me'>, step: Pick<Step, 'positionCode' | 'delegates' | 'escalatedTo'>, amount: number): boolean {
    const mine = myPositions(ctx.me), t = today();
    if (mine.includes(step.positionCode) || (!!step.escalatedTo && mine.includes(step.escalatedTo))) return true;
    return (step.delegates ?? []).some((x) => x.uid === ctx.uid && x.from <= t && x.to >= t && amount <= x.maxAmount);
}

/** Who must approve an amount: each level of the chart of authority resolved to the job role that holds it. */
export async function approvalRoute(orgId: string, creator: Doc | null, amount: number, authority: Authority, testMode = false) {
    // Platform testing override: an unresolved level becomes a test-mode step the organization super admin approves.
    // The problem is still reported so validation shows it as a warning and the bypass is audited.
    const testStep = (lv: string, title: string): Step => ({ level: lv, title, positionCode: 'TEST_MODE', positionTitle: 'Test mode: organization super admin', viaReportingLine: false, status: 'pending', by: '', byName: '', at: '', note: '' });
    const resolved = resolveAuthority(authority, amount);
    const [pos, users] = await Promise.all([positionsMap(orgId), orgUsers(orgId)]);
    const problems: string[] = [];
    const steps: Step[] = [];
    for (const lv of resolved.approval.levels) {
        const def = authority.levels.find((l) => l.code === lv);
        const title = def?.title ?? lv;
        let position = def?.positionCode ?? '';
        let viaLine = false;
        if (!position && lv === 'L1') {
            position = pos.get(primaryPosition(creator))?.parentCode ?? '';
            viaLine = true;
            if (!position) {
                problems.push(`Level ${lv} (${title}) follows the reporting line, but the preparer has no job role with a manager. Assign the job role or map ${lv} in the chart of authority.`);
                if (testMode) steps.push(testStep(lv, title));
                continue;
            }
        }
        if (!position) {
            problems.push(`Level ${lv} (${title}) is not mapped to a job role. Ask the chart of authority administrator to map it.`);
            if (testMode) steps.push(testStep(lv, title));
            continue;
        }
        const holders = users.filter((u) => str(u.data.status) !== 'disabled' && u.id !== (creator?.id ?? '') && myPositions(u).includes(position)).length;
        const positionTitle = pos.get(position)?.title ?? position;
        if (!holders) problems.push(`Nobody other than the preparer holds ${positionTitle}, which approves level ${lv} (${title}).`);
        steps.push({ level: lv, title, positionCode: position, positionTitle, viaReportingLine: viaLine, status: 'pending', by: '', byName: '', at: '', note: '' });
    }
    const cover = await delegatesFor(orgId, steps, users);
    steps.forEach((s, i) => { if (cover[i].length) s.delegates = cover[i]; });
    return { amount, steps, problems, authorityVersion: authority.version, resolved };
}

// ----- Cost centers, owners and who may see an order -----

export interface Unit {
    id: string;
    code: string;
    name: string;
    level: string;
    parentId: string;
    managerRoleCode: string;
    managerUid: string;
    status: string;
}
/** The organization structure: legal entities, sites, departments and cost centers. A cost center's code is its id. */
export async function unitsOf(orgId: string): Promise<Map<string, Unit>> {
    return new Map(
        (await listDocs(structureCol(orgId))).map((n): [string, Unit] => [
            n.id,
            { id: n.id, code: str(n.data.code) || n.id, name: str(n.data.name) || n.id, level: str(n.data.level), parentId: str(n.data.parentId), managerRoleCode: str(n.data.managerRoleCode), managerUid: str(n.data.managerUid), status: str(n.data.status) || 'active' },
        ])
    );
}
/** The unit and every unit above it, nearest first. */
export function chainOf(units: Map<string, Unit>, id: string): Unit[] {
    const out: Unit[] = [];
    let cur = units.get(id);
    for (let i = 0; cur && i < 12; i++) {
        out.push(cur);
        cur = units.get(cur.parentId);
    }
    return out;
}
export const ccOf = (l: Obj) => str(l.costCenterId) || str(l.costCenterCode);
/** Cost centers a person owns: they hold the cost center's manager job role at its site (or a unit above), or are named on it. */
export function ownedCostCenters(units: Map<string, Unit>, user: Doc | null | undefined): Set<string> {
    const out = new Set<string>();
    if (!user) return out;
    const mine = activeAssignments(user);
    for (const u of units.values()) {
        if (u.level !== 'cost_center') continue;
        if (u.managerUid && u.managerUid === user.id) {
            out.add(u.id);
            continue;
        }
        if (!u.managerRoleCode) continue;
        const chain = new Set(chainOf(units, u.id).map((x) => x.id));
        if (mine.some((a) => str(a.positionCode) === u.managerRoleCode && chain.has(str(a.nodeId)))) out.add(u.id);
    }
    return out;
}
/** People who own one cost center, for the check that the person accepting a service is the owner. */
export function isCostCenterOwner(units: Map<string, Unit>, user: Doc | null | undefined, ccId: string): boolean {
    return ownedCostCenters(units, user).has(ccId);
}
export async function userHolds(orgId: string, user: Doc, perm: string): Promise<boolean> {
    const access = await effectiveAccess(orgId, normalizeOrgRole(str(user.data.role)), user);
    return access.permissions.includes('*') || hasPerm(access.permissions, perm);
}

// ----- Access and locking -----

export const canViewReq = (ctx: OrgContext) => can(ctx, 'PRC.prq.view') || can(ctx, 'PRC.prq.manage') || can(ctx, 'PRC.prq.approve');
export const canViewPo = (ctx: OrgContext) => can(ctx, 'PRC.po.view') || can(ctx, 'PRC.po.manage') || can(ctx, 'PRC.po.approve') || can(ctx, 'PRC.po.receive');
/** Buyers see their groups' orders; approvers and receivers see every order they may be asked to act on. */
export async function poScope(ctx: OrgContext): Promise<DeskScope> {
    const s = await deskScope(ctx);
    return !s.all && (can(ctx, 'PRC.po.approve') || can(ctx, 'PRC.po.receive')) ? { ...s, all: true } : s;
}

export const ownerOf = (d: Obj) => str(d.ownerUid) || str(d.createdBy);
export const isOwner = (ctx: OrgContext, d: Obj) => ownerOf(d) === ctx.uid;
export const requesterIds = (d: Obj) => (Array.isArray(d.requesterUids) ? (d.requesterUids as unknown[]).map(str) : []);

export interface Access {
    owner: boolean;
    creator: boolean;
    ccOwner: boolean;
    requester: boolean;
    approver: boolean;
    viewer: boolean;
    any: boolean;
}
/** Why a person may open an order: they are responsible for it, own a cost center in it, asked for something in it, approve it, or hold the permission and the buyer group. */
export function accessFlags(ctx: OrgContext, d: Obj, scope: DeskScope, owned: Set<string>): Access {
    const lines = objs(d.lines);
    const a = {
        owner: ownerOf(d) === ctx.uid,
        creator: str(d.createdBy) === ctx.uid,
        // Platform testing override: the organization super admin also acts as requester and cost center owner
        // (the mutations record the bypass).
        ccOwner: lines.some((l) => owned.has(ccOf(l))) || ctx.testMode === true,
        requester: requesterIds(d).includes(ctx.uid) || ctx.testMode === true,
        approver: steps(d).some((s) => holdsStep(ctx, s, Number(o(d.approval).amount) || 0)) && can(ctx, 'PRC.po.approve'),
        viewer: canViewPo(ctx) && covers(scope, scopeLinesOf(d)),
    };
    return { ...a, any: Object.values(a).some(Boolean) };
}

/** An order by its number. A number without a version (PO00000012) opens the newest version. */
export async function resolvePo(orgId: string, id: string): Promise<Doc | null> {
    if (!PO_ID.test(id)) return null;
    if (BASE_ID.test(id)) {
        const siblings = (await listDocs(ordersPath(orgId))).filter((p) => baseOf(p.id) === id);
        return siblings.sort((a, b) => verOf(b.id) - verOf(a.id))[0] ?? null;
    }
    return getDoc(`${ordersPath(orgId)}/${id}`);
}
export async function versionsOf(orgId: string, base: string): Promise<Doc[]> {
    return (await listDocs(ordersPath(orgId))).filter((p) => baseOf(p.id) === base).sort((a, b) => verOf(a.id) - verOf(b.id));
}

export async function lock<T>(ctx: OrgContext, id: string, fn: () => Promise<T>): Promise<T> {
    return onRecord(`organizations/${ctx.orgId}/procurement_order_locks/${id}`, ctx.uid, 'This record', fn);
}

export interface Change {
    patch: Obj;
    label: string;
    event?: string;
    note?: string;
    result?: Obj;
    /** Additional budget CAS writes committed atomically alongside the PO mutation. */
    atomicWrites?: Write[];
    /** One strictly atomic Finance service journal that saves the PO and budget. */
    atomicJournal?: (next:Obj,fresh:Doc)=>Promise<void>;
}
/** One change to a requisition or order under a lock, re-read, checked, added to its history and audited. */
export async function mutate(ctx: OrgContext, col: 'req' | 'po', id: string, action: string, run: (d: Obj) => Promise<Change>) {
    const path = `${col === 'req' ? reqsPath(ctx.orgId) : ordersPath(ctx.orgId)}/${id}`;
    const runLocked=()=>lock(ctx, id, async () => {
        const fresh = await getDoc(path);
        if (!fresh) throw new HttpError(404, col === 'req' ? 'Requisition not found.' : 'Purchase order not found.');
        const d = fresh.data;
        testMark(ctx, false, d);
        if(col==='po'&&['confirm','approve','send'].includes(action)){
            if(o(d.maintenanceCancellationRequest).at)throw new HttpError(409,'Maintenance has requested cancellation. Do not release or send this order.');
            const ids=[...new Set([str(d.requirementId),...(Array.isArray(d.requirementIds)?d.requirementIds.map(str):[]),...objs(d.lines).map(l=>str(l.requirementId))].filter(Boolean))];
            for(const reqId of ids){
                const req=await getDoc(requirementsPath(ctx.orgId)+'/'+reqId);
                if(req?.data.status==='cancelled')throw new HttpError(409,'Purchase requirement '+reqId+' has been cancelled.');
                const woId=str(o(req?.data.maintenanceSource).woCode);
                if(req?.data.source==='maintenance'&&woId){
                    const wo=await getDoc('organizations/'+ctx.orgId+'/work_orders/'+woId);
                    if(wo&&(['closed','cancelled'].includes(str(wo.data.status))||o(wo.data.earlyClosureRequest).at))throw new HttpError(409,'Maintenance work order '+woId+' is closed or closing. Remove its requirement from the purchase order.');
                }
            }
        }
        const c = await run(d);
        const at = nowIso();
        const next: Obj = { ...d, ...c.patch, ...testMark(ctx, false, d), updatedAt: at, version: (Number(d.version) || 1) + 1 };
        if (c.event) next.history = [...objs(d.history), { at, by: ctx.uid, byName: nameOfUser(ctx.me), action: c.event, note: c.note ?? '', from: str(d.status), to: str(next.status) }];
        if(c.atomicJournal){
            if(col!=='po'||c.atomicWrites)throw new HttpError(500,'Unsupported mixed source commit method.');
            if(!fresh.updateTime)throw new HttpError(409,'Service receipt source precondition is missing.');
            await c.atomicJournal(next,fresh);
        }else if(c.atomicWrites){
            if(!fresh.updateTime)throw new HttpError(409,'A current PO version is required for atomic budget approval.');
            await commit([...c.atomicWrites,{path,fields:next,updateTime:fresh.updateTime}]);
        }else await writeDoc(path, next);
        try {
            await record(ctx, `org.procurement.${col === 'req' ? 'requisition' : 'order'}.${action}`, id, `${c.label}${c.note ? `. ${c.note}` : ''}`.slice(0, 400));
        } catch(e) {
            if(!c.atomicJournal)throw e;
            console.error('Atomic PO+GL operation committed; separate audit record failed and must be reconciled',id,e instanceof Error?e.message:'unknown');
        }
        const linked=[str(next.requirementId),...objs(next.lines).map(l=>str(l.requirementId)),...objs(d.lines).map(l=>str(l.requirementId))].filter(Boolean);
        if(linked.length)try{const {syncProcurementOrderStates}=await import('./maintenanceOperations');await syncProcurementOrderStates(ctx,linked,'procurement.'+col+'.'+action);}catch(e){console.error('Maintenance status observation failed',id,e);}
        return { ok: true, id, status: str(next.status), ...(c.result ?? {}) } as { ok: boolean; id: string; status: string; done?: boolean; [k: string]: unknown };
    });
    return col==='po'&&['confirm','approve','send','cancel'].includes(action)?withLock(ctx.orgId,'maintenance_po_commitment',runLocked):runLocked();
}

// ----- Requisitions -----

async function loadReq(ctx: OrgContext, id: string): Promise<Doc> {
    requireProcurement(ctx);
    if (!RQ_ID.test(id)) throw new HttpError(404, 'Requisition not found.');
    const [doc, scope, units] = await Promise.all([getDoc(`${reqsPath(ctx.orgId)}/${id}`), deskScope(ctx), unitsOf(ctx.orgId)]);
    if (!doc) throw new HttpError(404, 'Requisition not found.');
    const mine = str(doc.data.requesterUid) === ctx.uid;
    const lines = objs(doc.data.lines);
    const owned = ownedCostCenters(units, ctx.me);
    const ccOwner = lines.some((l) => owned.has(ccOf(l)));
    if (!mine && !ccOwner && !(canViewReq(ctx) && covers(scope, lines))) throw new HttpError(404, 'Requisition not found.');
    return doc;
}

function reqRow(d: Obj, id: string) {
    return {
        id,
        number: str(d.number) || id,
        status: str(d.status),
        statusLabel: RQ_STATUS[str(d.status)] ?? str(d.status),
        quotationNumber: str(d.quotationNumber),
        requirementId: str(d.requirementId),
        requirementTitle: str(d.requirementTitle),
        requesterName: str(d.requesterName),
        vendorName: str(d.vendorName),
        currency: str(d.currency),
        total: Number(d.total) || 0,
        items: objs(d.lines).length,
        groups: str(d.groupLabel),
        orderNumber: str(d.orderNumber),
        poType: str(d.poType),
        poTypeLabel: TYPE_LABEL[str(d.poType)] ?? '',
        rqRev: Number(d.rqRev) || 1,
        validUntil: str(d.validUntil),
        expired: !!str(d.validUntil) && str(d.validUntil) < today() && !['converted', 'cancelled'].includes(str(d.status)),
        createdAt: str(d.createdAt),
        updatedAt: str(d.updatedAt),
    };
}

// ----- Orders -----

export type PoDoc = Doc & { acc: Access };
/** Opens an order for someone who is responsible for it, owns a cost center in it, asked for something in it, approves it or holds the permission and buyer group. */
export async function loadPo(ctx: OrgContext, id: string): Promise<PoDoc> {
    requireProcurement(ctx);
    if (!PO_ID.test(id)) throw new HttpError(404, 'Purchase order not found.');
    const [doc, scope, units] = await Promise.all([resolvePo(ctx.orgId, id), poScope(ctx), unitsOf(ctx.orgId)]);
    if (!doc) throw new HttpError(404, 'Purchase order not found.');
    const acc = accessFlags(ctx, doc.data, scope, ownedCostCenters(units, ctx.me));
    if (!acc.any) throw new HttpError(404, 'Purchase order not found.');
    return { ...doc, acc };
}
/** Changes to an order are made only by the person responsible for it. */
export function needOwner(ctx: OrgContext, d: Obj) {
    if (!isOwner(ctx, d)) throw new HttpError(403, `Only ${str(d.ownerName) || 'the person responsible for this order'} can do this. If they are away, someone holding the reassign right can hand the order over.`);
}
export const poTypeOf = (lines: Obj[]): string => {
    const t = Array.from(new Set(lines.map((l) => str(l.type)).filter(Boolean)));
    return t.length === 1 ? t[0] : t.length ? 'mixed' : '';
};
const financePath = (orgId: string) => `organizations/${orgId}/procurement_setup/finance`;
const inForce = (s: string) => ['draft', 'validated', 'pending_approval', ...PLACED].includes(s);

export const steps = (d: Obj): Step[] => objs(o(d.approval).steps) as unknown as Step[];
const currentStep = (d: Obj): Step | undefined => steps(d).find((s) => s.status === 'pending');
export const editable = (d: Obj) => ['draft', 'validated'].includes(str(d.status));
export const outstanding = (l: Obj) => Math.max(0, round((Number(l.quantity) || 0) - (Number(l.receivedQty) || 0), 4)); // a service part may carry six decimals; the balance is read to four

/** May this person approve the current level of this order now, and if not, why not. */
export function approverCheck(ctx: OrgContext, d: Obj): { ok: boolean; why: string; testMode?: boolean } {
    if (str(d.status) !== 'pending_approval') return { ok: false, why: '' };
    const step = currentStep(d);
    if (!step) return { ok: false, why: '' };
    if (!can(ctx, 'PRC.po.approve')) return { ok: false, why: '' };
    if (objs(d.interestConflicts).some((entry) => str(entry.uid) === ctx.uid && str(entry.value) === 'declared')) {
        return { ok: false, why: 'You declared an interest in this order. Another eligible person must make the approval decision.' };
    }
    const strict = approverIdentity(ctx, d, step);
    // Platform testing override: the organization super admin may act at every level; callers record the bypass.
    if (!strict.ok && ctx.testMode === true) return { ok: true, why: '', testMode: true };
    return strict;
}
/** A decision belongs to the exact order version and approval level shown to the person. */
function needCurrentApproval(ctx: OrgContext, d: Obj, id: string, step: Step) {
    if (str(ctx.body.approvalOrderId) !== id || str(ctx.body.approvalLevel) !== step.level ||
        Number(ctx.body.approvalRev) !== (Number(d.rev) || 0) || str(ctx.body.approvalStartedAt) !== str(o(d.approval).startedAt)) {
        throw new HttpError(409, 'The order or approval level changed. Refresh it and make your declaration again.');
    }
}
function approverIdentity(ctx: OrgContext, d: Obj, step: Step): { ok: boolean; why: string } {
    if (!holdsStep(ctx, step, Number(o(d.approval).amount) || 0)) return { ok: false, why: `Level ${step.level} is approved by ${step.positionTitle}.` };
    if (ctx.uid === str(d.createdBy) || ctx.uid === str(d.confirmedBy) || ctx.uid === ownerOf(d)) return { ok: false, why: 'You prepared or confirmed this order, so someone else must approve it.' };
    if ((Array.isArray(d.judgeUids) ? d.judgeUids.map(str) : []).includes(ctx.uid)) return { ok: false, why: 'You evaluated or recommended the quotation behind this order, or declared a conflict of interest, so someone else must approve it.' };
    const requesters = Array.isArray(d.requesterUids) ? (d.requesterUids as unknown[]).map(str) : [];
    if (requesters.includes(ctx.uid)) return { ok: false, why: 'You raised a requirement in this order, so someone else must approve it.' };
    if (steps(d).some((s) => s.status === 'approved' && s.by === ctx.uid)) return { ok: false, why: 'You approved an earlier level, so a different person must approve this one.' };
    return { ok: true, why: '' };
}

/** The supplier as it is today, not as it was when the order was checked. */
async function needSupplier(ctx: OrgContext, d: Obj) {
    const v = await getDoc(`${vendorsPath(ctx.orgId)}/${str(d.vendorId)}`), gap = supplierGaps(v?.data, !!v && (isTest(d) || bankVerified(v.data)), today());
    if (gap) throw new HttpError(409, gap);
}
/** Read again from the quotations: whoever judged the offers never approves the order. */
async function needIndependent(ctx: OrgContext, d: Obj) {
    const ids = Array.from(new Set(objs(d.lines).map((l) => str(l.quotationId)).filter(Boolean)));
    for (const id of ids) {
        const c = await getDoc(`${casesPath(ctx.orgId)}/${id}`);
        if (c && judgesOf(c.data).includes(ctx.uid) && !bypass(ctx, 'prc.po.evaluator_independence')) throw new HttpError(403, `You evaluated or recommended ${str(c.data.number) || id}, or declared a conflict of interest, so someone else must approve this order.`);
    }
}
/** Goods are received by people who neither bought nor approved them. */
export const mayReceive = (ctx: OrgContext, d: Obj) => ctx.testMode === true || !orderHands(d).includes(ctx.uid);

/** Who may see the quotes behind an order and its prices. The cost center owner always sees everything. */
export interface Visibility {
    quotes: string[];
    prices: string[];
}
export const DEFAULT_VISIBILITY: Visibility = { quotes: ['owner', 'approver', 'viewer'], prices: ['owner', 'approver', 'viewer', 'requester'] };
export const VIS_ROLES = ['owner', 'approver', 'viewer', 'requester'];
export async function visibilityOf(orgId: string): Promise<Visibility> {
    const doc = await getDoc(visibilityPath(orgId));
    const pick = (v: unknown, dflt: string[]) => (Array.isArray(v) ? (v as unknown[]).map(str).filter((x) => VIS_ROLES.includes(x)) : dflt);
    return { quotes: pick(doc?.data.quotes, DEFAULT_VISIBILITY.quotes), prices: pick(doc?.data.prices, DEFAULT_VISIBILITY.prices) };
}
export function sees(ctx: OrgContext, acc: Access, vis: Visibility, what: 'quotes' | 'prices'): boolean {
    if (acc.ccOwner || ctx.role === 'org_super_admin') return true;
    if (what === 'quotes' && can(ctx, 'PRC.po.viewquotes')) return true;
    return vis[what].some((r) => (acc as unknown as Record<string, boolean>)[r]);
}
export const daysBetween = (fromIso: string, toIso: string) => Math.max(0, Math.floor((Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000));
const isExpired = (d: Obj) => pricesExpired(d, today());
/** Nobody can bind the organization to a price the supplier no longer offers. */
function needLivePrices(ctx: OrgContext, d: Obj, doing: string) {
    if (isExpired(d) && !bypass(ctx, 'prc.po.price_validity')) throw new HttpError(409, `The supplier's prices ended on ${pricesEnd(d)}, so the order cannot be ${doing}. Ask the supplier to keep them (Prices on the order); approvals already given stay valid when the prices do not change.`);
}

function poRow(d: Obj, id: string, ctx: OrgContext, acc?: Access, priceOk = true) {
    const step = currentStep(d);
    const lines = objs(d.lines);
    const sent = str(d.sentAt) || str(d.approvedAt);
    const quoted = Math.max(0, ...lines.map((l) => Number(l.leadTimeDays) || 0));
    const live = PLACED.includes(str(d.status));
    const done = str(d.deliveredAt);
    const ageFrom = str(d.originAt) || str(d.createdAt);
    const ageTo = live && !done ? nowIso() : done || str(d.updatedAt) || nowIso();
    const dueOn = sent && quoted ? addDays(sent.slice(0, 10), quoted) : '';
    const ack = o(d.ack);
    return {
        id,
        number: str(d.number) || id,
        baseNumber: baseOf(id),
        ver: verOf(id),
        poType: str(d.poType) || poTypeOf(lines),
        poTypeLabel: TYPE_LABEL[str(d.poType) || poTypeOf(lines)] ?? 'Mixed',
        buy: classOf(d),
        test: isTest(d),
        testSwitch: testSwitch(ctx, d),
        status: str(d.status),
        statusLabel: PO_STATUS[str(d.status)] ?? str(d.status),
        vendorName: str(d.vendorName),
        currency: str(d.currency),
        total: priceOk ? Number(d.total) || 0 : null,
        baseTotal: priceOk ? Number(d.baseTotal) || 0 : null,
        lines: lines.length,
        groups: str(d.groupLabel),
        maintenanceCancellationRequest: ['open','sent'].includes(str(d.status))?o(d.maintenanceCancellationRequest):{},
        waitingFor: ['open','sent'].includes(str(d.status))&&o(d.maintenanceCancellationRequest).at?'Procurement cancellation':str(d.status) === 'pending_approval' && step ? `${step.level} ${step.positionTitle}` : '',
        mine: ownerOf(d) === ctx.uid,
        ownerName: str(d.ownerName) || str(d.createdByName),
        canApprove: approverCheck(ctx, d).ok,
        createdByName: str(d.createdByName),
        createdAt: str(d.createdAt),
        approvedAt: str(d.approvedAt),
        sentAt: str(d.sentAt),
        updatedAt: str(d.updatedAt),
        acknowledged: !!str(ack.at),
        acknowledgedAt: str(ack.at),
        expired: isExpired(d),
        pricesEnd: ['draft', 'validated', 'pending_approval', 'open'].includes(str(d.status)) && !str(d.sentAt) ? pricesEnd(d) : '',
        supplier: supplierSync(d, verOf(id)),
        ageDays: daysBetween(ageFrom, ageTo),
        leadQuotedDays: quoted,
        dueOn,
        overdue: live && !done && !!dueOn && dueOn < today(),
        access: acc ? { owner: acc.owner, ccOwner: acc.ccOwner, requester: acc.requester, approver: acc.approver } : undefined,
    };
}

// ----- Validation -----

interface Check {
    code: string;
    group: string;
    label: string;
    result: 'pass' | 'warn' | 'fail' | 'info';
    detail: string;
}

const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

async function runChecks(ctx: OrgContext, po: Obj, id: string) {
    const checks: Check[] = [];
    const add = (group: string, code: string, label: string, result: Check['result'], detail: string) => checks.push({ code, group, label, result, detail });
    const orgCurrency = str(ctx.org.data.currencyCode);
    const currency = str(po.currency);
    const lines = objs(po.lines);
    const base = baseOf(id);
    const [vendorDoc, authority, fx, allOrders, users, caseDocs, units, finance, rqDocs] = await Promise.all([
        getDoc(`${vendorsPath(ctx.orgId)}/${str(po.vendorId)}`),
        entityOfLines(ctx.orgId, lines).then((le) => getAuthority(ctx.orgId, le)),
        ratesOf(orgCurrency),
        listDocs(ordersPath(ctx.orgId)),
        orgUsers(ctx.orgId),
        Promise.all(Array.from(new Set(lines.map((l) => str(l.quotationId)))).filter(Boolean).map((cid) => getDoc(`${casesPath(ctx.orgId)}/${cid}`))),
        unitsOf(ctx.orgId),
        getDoc(financePath(ctx.orgId)),
        Promise.all(Array.from(new Set(lines.map((l) => str(l.requisitionId)))).filter(Boolean).map((rid) => getDoc(`${reqsPath(ctx.orgId)}/${rid}`))),
    ]);
    // Other versions of this same order are not "other orders".
    const orders = allOrders.filter((p) => baseOf(p.id) !== base);
    const v = vendorDoc?.data ?? null;
    const c = authority.controls;
    const rules = await rulesForLines(ctx.orgId, lines);

    // Value in the organization currency: at the latest rate, compared with the rate on the quotes.
    // The chart of authority approves the discounted goods plus taxes and charges (never the price before discounts).
    const total = round(lines.reduce((s, l) => s + (Number(l.total) || 0), 0));
    const charges = liveCharges(po);
    const overheads = chargesTotal(charges);
    const grandTotal = round(total + overheads);
    const latest = fx.rate(currency);
    const quoteBase = round(lines.reduce((s, l) => s + (Number(l.total) || 0) * (Number(l.quoteFxRate) || 0), 0));
    const fxRate = latest ?? (quoteBase > 0 && total > 0 ? round(quoteBase / total, 6) : null);
    const baseTotal = fxRate ? round(grandTotal * fxRate) : 0;
    const grossGoods = round(lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || Number(l.netUnitPrice) || 0), 0));

    // ----- Procurement standards -----
    const kinds = Array.from(new Set(lines.map((l) => str(l.type))));
    const cats = Array.from(new Set(lines.map((l) => str(l.categoryCode))));
    add('Procurement', 'type.category', 'One category per order', cats.length <= 1 || wholeScope(lines) ? 'pass' : 'fail', wholeScope(lines) && cats.length > 1 ? 'One order for a whole project scope.' : cats.length <= 1 ? `Every line is in ${str(lines[0]?.categoryName) || cats[0] || 'the same category'}.` : `An order holds one category. This one has ${Array.from(new Set(lines.map((l) => str(l.categoryName) || str(l.categoryCode)))).join(', ')}. Remove the requisitions of the other categories and order them separately.`);
    add('Cost', 'cost.overheads', 'Taxes and charges', 'info', charges.length ? `${charges.map((c) => `${str(c.label)} ${fmt(Number(c.amount) || 0)}`).join('; ')}: ${currency} ${fmt(overheads)} on goods of ${currency} ${fmt(total)}${grossGoods > total ? ` (${currency} ${fmt(grossGoods)} before discounts)` : ''}. Approved amount ${currency} ${fmt(grandTotal)}.` : `No taxes or charges were quoted. Approved amount ${currency} ${fmt(grandTotal)}${grossGoods > total ? ` after discounts (${currency} ${fmt(grossGoods)} before)` : ''}.`);
    add('Procurement', 'type.pure', 'One kind of purchase per order', (kinds.length === 1 && TYPE_LABEL[kinds[0]]) || wholeScope(lines) ? 'pass' : 'fail', wholeScope(lines) && kinds.length > 1 ? 'One order for a whole project scope.' : kinds.length === 1 && TYPE_LABEL[kinds[0]] ? `The whole order is ${TYPE_LABEL[kinds[0]].toLowerCase()}.` : `An order is entirely materials, entirely services or entirely assets. This one mixes ${kinds.map((k) => TYPE_LABEL[k] ?? (k || 'unknown')).join(', ')}. Drop the lines of the other kind and order them separately.`);
    const noCc = lines.filter((l) => !ccOf(l) || !str(l.glCode) || !units.get(ccOf(l)) || units.get(ccOf(l))!.status === 'inactive');
    add('Procurement', 'cost.centers', 'Cost center and GL account on every line', noCc.length ? 'fail' : 'pass', noCc.length ? `Line ${noCc.map((l) => l.no).join(', ')} has no active cost center or no GL account, so the cost cannot be charged.` : 'Every line is charged to an active cost center and a GL account.');
    const overQty = lines.filter((l) => Number(l.reqQuantity) > 0 && Number(l.quantity) > Number(l.reqQuantity) + 1e-9);
    const rqBad = rqDocs.filter((r) => !r || str(r.data.status) !== 'converted' || baseOf(str(r.data.orderId)) !== base);
    add('Procurement', 'requisition.link', 'Lines match their confirmed requisitions', overQty.length || rqBad.length ? 'fail' : 'pass', overQty.length ? `Line ${overQty.map((l) => l.no).join(', ')} is for more than the requisition allows.` : rqBad.length ? 'A requisition behind this order is no longer confirmed and attached to it.' : 'Every line is within the quantity of a requisition confirmed by its requester.');
    if (str(po.amendOf)) {
        const prev = allOrders.find((p) => p.id === str(po.amendOf));
        const short = lines.filter((l) => { const pl = objs(prev?.data.lines).find((x) => Number(x.no) === Number(l.no)); return pl && Number(l.quantity) < (Number(pl.receivedQty) || 0); });
        const gone = objs(prev?.data.lines).filter((pl) => (Number(pl.receivedQty) || 0) > 0 && !lines.some((l) => Number(l.no) === Number(pl.no)));
        add('Procurement', 'amend.received', 'Amendment keeps what was already received', short.length || gone.length ? 'fail' : 'pass', short.length || gone.length ? 'An amended line cannot be for less than was already received, and a received line cannot be removed.' : 'Nothing already received is reduced.');
    }
    // Every line must use an account approved in the chart of its cost center's legal entity (and allowed for the cost center).
    const glBad: string[] = [];
    for (const l of lines) {
        try {
            const validateGl=await linkedWorkOrderGl(ctx.orgId,l)?checkWorkOrderGl:checkChosenGl;
            await validateGl(ctx.orgId, ccOf(l), str(l.glCode), `Line ${Number(l.no)}: `, { type: str(l.type), categoryCode: str(l.categoryCode) });
        } catch (e) {
            glBad.push(e instanceof Error ? e.message : `Line ${Number(l.no)}: GL account not allowed.`);
        }
    }
    add('Finance', 'finance.gl', 'GL accounts approved for the cost centers', glBad.length ? 'fail' : 'pass', glBad.length ? glBad.slice(0, 3).join(' ') : "Every line uses an approved, open GL account of its cost center's legal entity. Receipts post to GR/IR through the approved mapping.");

    const away = await awayFromFinance(ctx.orgId, lines.map((l) => ({ ...l, costCenterId: ccOf(l) }))), strictGl = away.length > 0 && (await buyingPolicy(ctx.orgId)).accountRule === 'require';
    add('Finance', 'finance.rule', "Accounts follow Finance's rules", away.length ? (strictGl ? 'fail' : 'warn') : 'pass', away.length ? away.slice(0, 3).map((x) => `Line ${x.no} uses ${x.code}; Finance set ${x.rule}.`).join(' ') : 'Every line uses the account Finance set for its category, or Finance set none.');

    if (rules.locked) add('Procurement', 'rules.verified', 'Legal additions verified', 'fail', rules.locked);
    for (const a of rules.additions.filter((x) => x.kind === 'note')) add('Procurement', `rules.note.${a.title.slice(0, 40)}`, 'Legal requirement to check', 'info', `${a.title} (${a.source}).`);
    const firstApproved = allOrders.filter((p) => baseOf(p.id) === base && p.id !== id && str(p.data.approvedAt)).sort((a, b) => verOf(a.id) - verOf(b.id))[0];
    if (firstApproved) {
        const over = amendmentProblems(
            { lines: objs(firstApproved.data.lines).map((l) => ({ no: Number(l.no), quantity: Number(l.quantity) || 0 })), total: Number(firstApproved.data.grandTotal) || Number(firstApproved.data.total) || 0 },
            { lines: lines.map((l) => ({ no: Number(l.no), quantity: Number(l.quantity) || 0 })), total: grandTotal }, rules.limits);
        add('Procurement', 'amend.limits', 'Amendment stays within the standard', over.length ? 'fail' : 'pass', over.length ? `${over.join(' ')} Raise a new purchase for the rest.` : `Within ${rules.limits.maxLineIncreasePct}% per line and ${rules.limits.maxTotalIncreasePct}% in total of the version first approved.`);
    }

    // ----- Supplier -----
    if (!v) add('Supplier', 'vendor.found', 'Supplier is on record', 'fail', 'The supplier could not be found.');
    else {
        const status = str(v.status);
        add('Supplier', 'vendor.approved', 'Supplier is approved', status === 'approved' ? 'pass' : 'fail', status === 'approved' ? `${str(v.legalName)} is an approved supplier.` : `${str(v.legalName)} is ${status || 'not approved'}. Only approved suppliers can be bought from.`);
        add('Supplier', 'vendor.bank', 'Supplier bank details verified', bankVerified(v) ? 'pass' : isTest(po) ? 'warn' : 'fail', bankVerified(v) ? `Verified by ${str(o(v.bankVerification).byName)} on ${str(o(v.bankVerification).at).slice(0, 10)}.` : 'A second person must verify the bank details with the supplier before anything is ordered (Vendors, Verify bank details).');
        const docs = objs(v.documents);
        const expired = docs.filter((x) => x.expires === true && str(x.expiry) && str(x.expiry) < today());
        const overrides = objs(v.overrides).filter((x) => x.resolved !== true && str(x.expiresAt) >= today());
        if (expired.length) add('Supplier', 'vendor.documents', 'Supplier documents are current', 'fail', `Expired: ${expired.map((x) => str(x.typeName)).join(', ')}.`);
        else if (overrides.length) add('Supplier', 'vendor.documents', 'Supplier documents are current', 'warn', `Documents still outstanding under a temporary override: ${overrides.map((x) => `${str(x.typeName)} (until ${str(x.expiresAt)})`).join(', ')}.`);
        else add('Supplier', 'vendor.documents', 'Supplier documents are current', 'pass', 'No document has expired.');
        const scopes = objs(v.scopes);
        const uncovered = lines.filter((l) => !scopes.some((s) => str(s.kind) === str(l.type) && str(s.categoryCode) === str(l.categoryCode) && (!str(s.subcategoryCode) || str(s.subcategoryCode) === str(l.subcategoryCode))));
        add('Supplier', 'vendor.scope', 'Supplier is registered for these categories', uncovered.length ? 'warn' : 'pass', uncovered.length ? `Not in the supplier's categories: ${Array.from(new Set(uncovered.map((l) => str(l.categoryName)))).join(', ')}.` : 'Every item is in a category the supplier is registered for.');
        if (str(v.conflict) === 'declared') add('Supplier', 'vendor.conflict', 'Supplier conflict of interest', baseTotal >= c.conflictDeclarationFrom ? 'fail' : 'warn', `A conflict of interest is declared on this supplier${baseTotal >= c.conflictDeclarationFrom ? ` and the order is above ${fmt(c.conflictDeclarationFrom)}, so it cannot proceed until the supplier record is cleared` : ''}.`);
        else add('Supplier', 'vendor.conflict', 'Supplier conflict of interest', 'pass', 'No conflict is declared on the supplier record.');
    }

    add('Approval', 'approval.interest', 'Approvers’ declarations of interest', 'info', 'Each approver declares their own interest when they make their approval decision. These declarations are not required before submission.');

    // ----- Cost -----
    const badLines = lines.filter((l) => !(Number(l.quantity) > 0) || !(Number(l.netUnitPrice) > 0));
    add('Cost', 'cost.lines', 'Every line has a quantity and a price', lines.length && !badLines.length ? 'pass' : 'fail', lines.length ? (badLines.length ? `Lines without quantity or price: ${badLines.map((l) => l.no).join(', ')}.` : `${lines.length} line(s), ${currency} ${fmt(total)}.`) : 'The order has no lines.');
    if (!fxRate) add('Cost', 'cost.rate', 'Exchange rate', 'fail', `No rate to ${orgCurrency} is available for ${currency}.`);
    else if (currency === orgCurrency) add('Cost', 'cost.rate', 'Exchange rate', 'pass', `Order in ${orgCurrency}.`);
    else {
        const moved = quoteBase > 0 ? Math.abs(baseTotal - quoteBase) / quoteBase : 0;
        add('Cost', 'cost.rate', 'Exchange rate', moved > 0.05 ? 'warn' : 'pass', `${currency} ${fmt(total)} is ${orgCurrency} ${fmt(baseTotal)} at the latest rate${fx.asOf ? ` (${fx.asOf.slice(0, 10)})` : ''} and ${orgCurrency} ${fmt(quoteBase)} at the rate on the quotes${moved > 0.05 ? `. The rate has moved ${(moved * 100).toFixed(1)}%.` : '.'}`);
    }
    const stale = lines.filter((l) => !agreedLine(l) && str(l.quoteValidUntil) && str(l.quoteValidUntil) < today());
    add('Cost', 'cost.validity', 'Quotes are still valid', stale.length ? 'fail' : 'pass', stale.length ? `The quote expired on ${Array.from(new Set(stale.map((l) => str(l.quoteValidUntil)))).join(', ')}. An order cannot be submitted on an expired price. Ask the supplier to keep the prices, or to give new ones (Prices on the order).` : 'Every quote is within its validity.');
    const end = pricesEnd(po);
    if (end && !stale.length) {
        const need = approvalDays(resolveAuthority(authority, baseTotal).approval.levels.length, c.escalateAfterHours), left = daysUntil(end, today());
        add('Cost', 'cost.validity_time', 'Enough time to approve', left < need ? 'warn' : 'pass', left < need ? `Prices end on ${end}, in ${left} day(s). Approval may take up to ${need}. Ask the supplier to keep the prices first; otherwise late approvals move up sooner.` : `Prices hold until ${end}, approval takes at most ${need} day(s).`);
    }
    const drift: string[] = [];
    const revised: string[] = [];
    for (const l of lines) {
        const cd = caseDocs.find((x) => x && x.id === str(l.quotationId));
        const quote = objs(cd?.data.quotes).find((q) => str(q.id) === str(o(cd?.data.recommendation).quoteId));
        const qp = quote ? netPrice(objs(quote.lines).find((x) => Number(x.no) === Number(l.requirementLineNo || l.no) && x.bid !== false), quote) : Number(l.quotePrice) || 0;
        const net = Number(l.netUnitPrice) || 0;
        if (l.priceRevised === true) revised.push(`line ${l.no}`);
        else if (qp > 0 && net > qp * (1 + c.matchTolerancePct / 100) + 1e-9) drift.push(`line ${l.no} is ${fmt(net)} against ${fmt(qp)} quoted`);
    }
    add('Cost', 'cost.pricematch', 'Order price equals the quoted price', drift.length ? 'fail' : revised.length ? 'warn' : 'pass', drift.length ? `The price is above the quotation (tolerance ${c.matchTolerancePct}%): ${drift.join('; ')}.` : revised.length ? `Prices on ${revised.join(', ')} were revised after the quote and confirmed by the requester. Check them with the supplier.` : 'Every price equals the recommended quotation.');
    const notRec = caseDocs.filter((d) => d && str(d.data.status) !== 'recommended');
    add('Cost', 'cost.recommended', 'Price is from a recommended quotation', notRec.length ? 'fail' : 'pass', notRec.length ? `${notRec.map((d) => str(d!.data.number)).join(', ')} is no longer recommended.` : 'Prices are those of the recommended quotation(s).');
    const budgeted = lines.filter((l) => typeof l.budget === 'number' && (l.budget as number) > 0);
    const over = budgeted.filter((l) => fxRate && (Number(l.total) || 0) * fxRate > (l.budget as number) * (1 + c.matchTolerancePct / 100));
    const unbudgeted = lines.filter((l) => !budgeted.includes(l));
    const extra = o(po.budgetApproval);
    const covered = Number(extra.amount) > 0 && baseTotal <= Number(extra.amount) + 0.005;
    const budgetGap = over.length > 0 || unbudgeted.length > 0;
    // Missing money of a project is a warning until the approval of the order, which checks the funds of the project itself.
    const byProject = (l: Obj) => str(o(l.investment).kind) === 'project', gapped = [...over, ...unbudgeted], soft = gapped.length > 0 && gapped.every(byProject);
    if (soft && !covered) add('Cost', 'cost.budget', 'Within budget', 'warn', `Above the budget of the request, or without one: line ${gapped.map((l) => l.no).join(', ')}. The approver sees what changed, and the order is approved only when the project has the money.`);
    else if (budgetGap && covered) add('Cost', 'cost.budget', 'Within budget', 'pass', `Budget of ${orgCurrency} ${fmt(Number(extra.amount))} approved for this order (${str(extra.id)}).`);
    else if (unbudgeted.length) add('Cost', 'cost.budget', 'Within budget', 'fail', `Line ${unbudgeted.map((l) => l.no).join(', ')} has no budget. Request budget for this order; it stays blocked until the budget is approved.`);
    else add('Cost', 'cost.budget', 'Within budget', over.length ? 'fail' : 'pass', over.length ? 'Request more budget for this order; it stays blocked until the budget is approved. ' + (over.length ? `Above the item budget (tolerance ${c.matchTolerancePct}%): line ${over.map((l) => l.no).join(', ')}.` : '') : 'Every line is within its budget.');
    const sourcing = resolveAuthority(authority, baseTotal);
    const shorts: string[] = [];
    const { COMPETITION, strengthOf } = await import('./competition');
    const unwaived: string[] = [];
    const lessCompetition: string[] = [];
    const waived: string[] = [];
    const waiverFails: string[] = [];
    for (const d of caseDocs) {
        if (!d) continue;
        const received = objs(d.data.quotes).length;
        if (received < sourcing.sourcing.minQuotes && !isObj(o(d.data.recommendation).waiver) && !str(o(d.data.recommendation).shortfallReason)) shorts.push(`${str(d.data.number)} has ${received} quote(s)`);
        const waiver = o(o(d.data.recommendation).waiver);
        if (waiverBlock(d.data)) waiverFails.push(`${str(d.data.number)}: ${waiverBlock(d.data)}`);
        else if (str(waiver.status) === 'approved') waived.push(`${str(d.data.number)} went ahead (${Array.isArray(waiver.gaps) && waiver.gaps.length ? waiver.gaps.map(str).join('; ') : `${Number(waiver.received) || received} of ${Number(waiver.required) || sourcing.sourcing.minQuotes} quotes`}) on an exception approved by ${str(waiver.approvedByName) || 'the chart of authority'}`);
        const mode = str(o(d.data.review).mode);
        if (strengthOf(d.data) < (COMPETITION[sourcing.sourcing.method] ?? 0)) { lessCompetition.push(`${str(d.data.number)} was sourced by ${METHODS.find((m) => m.code === mode)?.label ?? mode}`); if (str(waiver.status) !== 'approved') unwaived.push(str(d.data.number)); }
    }
    if (shorts.length) waiverFails.push(`${shorts.join('; ')}. The standard asks for ${sourcing.sourcing.minQuotes}; request the exception on the quotation`);
    if (waiverFails.length) add('Cost', 'cost.waiver', 'Exception to the chart of authority', 'fail', `${waiverFails.join('; ')}.`);
    else if (waived.length) add('Cost', 'cost.waiver', 'Exception to the chart of authority', 'warn', `${waived.join('; ')}.`);
    add('Cost', 'cost.sourcing', 'Sourcing follows the chart of authority', lessCompetition.length ? (unwaived.length ? 'fail' : 'warn') : 'pass', lessCompetition.length ? `For ${orgCurrency} ${fmt(baseTotal)} the chart asks for ${sourcing.sourcing.methodLabel} and ${sourcing.sourcing.minQuotes} quote(s). ${lessCompetition.join('; ')}.${unwaived.length ? ` Request the exception on ${unwaived.join(', ')} and have it approved first.` : ''}` : `${sourcing.sourcing.methodLabel} with ${sourcing.sourcing.minQuotes} quote(s) is met.`);
    if (baseTotal >= c.contractThreshold) add('Cost', 'cost.contract', 'Written contract', str(po.contractRef) ? 'pass' : 'fail', str(po.contractRef) ? `Contract reference ${str(po.contractRef)}.` : `Orders from ${orgCurrency} ${fmt(c.contractThreshold)} need a written contract. Enter its reference on the order.`);
    const since = addDays(today(), -c.splitOrderDays);
    const recent = orders.filter((p) => p.id !== id && str(p.data.vendorId) === str(po.vendorId) && ['pending_approval', ...PLACED].includes(str(p.data.status)) && (str(p.data.createdAt).slice(0, 10) >= since));
    const recentBase = recent.reduce((s, p) => s + (Number(p.data.baseTotal) || 0), 0);
    // Orders that together need more approvers are approved on their combined value, so splitting gains nothing.
    let routeAmount = baseTotal;
    if (c.splitOrderDays > 0 && recent.length) {
        const own = resolveAuthority(authority, baseTotal).approval.approvers;
        const combined = resolveAuthority(authority, baseTotal + recentBase).approval.approvers;
        if (combined > own) routeAmount = round(baseTotal + recentBase);
        add('Cost', 'cost.split', 'Not a split order', combined > own ? 'warn' : 'pass', `${recent.length} other order(s) to this supplier in the last ${c.splitOrderDays} days total ${orgCurrency} ${fmt(recentBase)}. ${combined > own ? `Together they need ${combined} approver(s) instead of ${own}, so this order is approved on the combined value of ${orgCurrency} ${fmt(baseTotal + recentBase)}.` : 'The approval band does not change.'}`);
    } else add('Cost', 'cost.split', 'Not a split order', 'pass', `No other order to this supplier in the last ${c.splitOrderDays} days.`);
    // The same need shared out between suppliers. Planned, stock and maintenance purchases repeat for good reasons; what people ask for on demand does not.
    const onDemand = (d: Obj) => classOf(d).source === 'demand', kinds2 = (await withKinds(ctx.orgId, [{ id, data: po } as unknown as Doc]))[0].data;
    if (c.splitOrderDays > 0 && onDemand(kinds2)) {
        const from = addDays(today(), -c.splitOrderDays), ccs = new Set(lines.map(ccOf)), latest = new Map<string, Doc>();
        for (const p of orders) if (str(p.data.vendorId) !== str(po.vendorId) && isTest(p.data) === isTest(po) && ['pending_approval', 'approved', ...PLACED].includes(str(p.data.status)) && (str(p.data.originAt) || str(p.data.createdAt)).slice(0, 10) >= from && objs(p.data.lines).some((l) => str(l.categoryCode) === cats[0] && ccs.has(ccOf(l)))) latest.set(baseOf(p.id), p);
        const near = (await withKinds(ctx.orgId, Array.from(latest.values()))).filter((p) => onDemand(p.data)), nearBase = near.reduce((s, p) => s + (Number(p.data.baseTotal) || 0), 0);
        const own = resolveAuthority(authority, baseTotal).approval.approvers, combined = resolveAuthority(authority, baseTotal + nearBase).approval.approvers;
        if (combined > own) routeAmount = Math.max(routeAmount, round(baseTotal + nearBase));
        add('Cost', 'cost.split_need', 'Same need not shared between suppliers', combined > own ? 'warn' : 'pass', near.length ? `${near.length} other on-demand order(s) of this category for the same cost center in the last ${c.splitOrderDays} days, with other suppliers, total ${orgCurrency} ${fmt(nearBase)}. ${combined > own ? `Together they need ${combined} approver(s) instead of ${own}, so this order is approved on the combined value.` : 'The approval band does not change.'}` : 'No similar on-demand order with another supplier.');
    }

    // ----- Service level agreements -----
    const today0 = today();
    const slas = objs(v?.slas).filter((s) => str(s.status) !== 'ended' && (!str(s.validFrom) || str(s.validFrom) <= today0) && (!str(s.validTo) || str(s.validTo) >= today0));
    const lead = Math.max(0, ...lines.map((l) => Number(l.leadTimeDays) || 0));
    const warranty = Math.min(...lines.map((l) => (Number(l.warrantyMonths) > 0 ? Number(l.warrantyMonths) : Infinity)));
    if (!slas.length) add('Service level', 'sla.none', 'Supplier SLA', 'info', 'No active SLA is on file for this supplier, so there is nothing to compare.');
    for (const s of slas) {
        const applies = !Array.isArray(s.categoryKeys) || !(s.categoryKeys as unknown[]).length || lines.some((l) => (s.categoryKeys as unknown[]).map(str).includes(`${str(l.type)}|${str(l.categoryCode)}`));
        if (!applies) continue;
        const name = `SLA ${str(s.ref) || str(s.title)}`;
        const max = Number(s.maxLeadTimeDays) || 0;
        if (max > 0) add('Service level', `sla.${str(s.id)}.lead`, `${name}: lead time`, lead > max ? 'warn' : 'pass', `Quoted lead time ${lead} day(s) against an agreed maximum of ${max}.`);
        const minW = Number(s.minWarrantyMonths) || 0;
        if (minW > 0) add('Service level', `sla.${str(s.id)}.warranty`, `${name}: warranty`, warranty === Infinity ? 'warn' : warranty < minW ? 'warn' : 'pass', warranty === Infinity ? `No warranty is quoted; the SLA asks for ${minW} month(s).` : `Quoted warranty ${warranty} month(s) against an agreed minimum of ${minW}.`);
        if (str(s.paymentTermsCode)) add('Service level', `sla.${str(s.id)}.terms`, `${name}: payment terms`, str(po.paymentTermsCode) === str(s.paymentTermsCode) ? 'pass' : 'warn', `Order terms ${str(po.paymentTermsLabel) || '-'} against SLA terms ${str(s.paymentTermsLabel) || str(s.paymentTermsCode)}.`);
    }

    // ----- Rate card -----
    if (str(o(po.servicePlan).termsId)) {
        const { balanceOf, planCheck, workOf } = await import('./serviceOrders'), plan = await planCheck(ctx.orgId, po);
        if (plan) add('Service level', 'service.plan', 'Rate card and period', plan.ok ? 'pass' : 'fail', plan.text);
        if (str(po.amendOf)) {
            const w = await workOf(ctx.orgId, base), live = allOrders.find((p) => p.id === str(po.amendOf)), short = lines.filter((l) => { const b = balanceOf(live?.data ?? {}, Number(l.no), w.jobs, w.sheets); return (Number(l.total) || 0) + 0.005 < b.accepted + b.waiting + b.confirmed + b.reserved; });
            add('Service level', 'service.used', 'The order still covers the released work', short.length ? 'fail' : 'pass', short.length ? `Line ${short.map((l) => l.no).join(', ')} is below what is spent or released to jobs.` : 'Every line covers what is spent and released.');
        }
    }

    // ----- Deliveries -----
    const pending = orders.filter((p) => p.id !== id && ['pending_approval', ...DELIVERING].includes(str(p.data.status)));
    let anyOpen = false;
    const byKey = new Map<string, Obj>();
    for (const l of lines) if (!byKey.has(itemKey(l))) byKey.set(itemKey(l), l);
    for (const [k, l] of byKey) {
        const hits: string[] = [];
        for (const p of pending) {
            for (const pl of objs(p.data.lines)) {
                if (itemKey(pl) !== k) continue;
                const left = str(p.data.status) === 'pending_approval' ? Number(pl.quantity) || 0 : outstanding(pl);
                if (left <= 0) continue;
                const base = (str(p.data.sentAt) || str(p.data.approvedAt)).slice(0, 10);
                const due = base ? addDays(base, Number(pl.leadTimeDays) || 0) : '';
                hits.push(`${fmt(left)} ${str(pl.unit)} on ${str(p.data.number) || p.id} (${str(p.data.vendorName)}${str(p.data.status) === 'pending_approval' ? ', awaiting approval' : due ? `, due ${due}` : ''})`);
            }
        }
        if (hits.length) {
            anyOpen = true;
            add('Deliveries', `open.${k}`, `Open deliveries: ${str(l.itemName)}`, 'warn', `Already on order: ${hits.join('; ')}.`);
        }
    }
    if (!anyOpen) add('Deliveries', 'open.none', 'Open deliveries of the same material', 'pass', 'No other order, from any supplier, has this material still to be delivered.');
    {
        const settings = await orderSettings(ctx.orgId);
        const w = consolidationWindow(lines, settings.consolidationWindowDays);
        const cand = editable(po) ? await consolidationCandidates(ctx, po, id) : { ready: [], pipeline: [] };
        const waiting = cand.ready.length + cand.pipeline.length;
        if (!w.enabled) add('Deliveries', 'consolidation.window', 'Time to consolidate', 'info', 'The consolidation window is switched off in the order settings.');
        else if (!w.known) add('Deliveries', 'consolidation.window', 'Time to consolidate', 'info', 'No line has a date required, so the time left to consolidate is unknown.');
        else if (w.pressed) add('Deliveries', 'consolidation.window', 'Time to consolidate', 'pass', `Line ${w.urgent?.no} (needed ${w.urgent?.dateRequired}, lead time ${w.urgent?.leadTimeDays} days) must be ordered by ${w.latestOrderDate}${w.slackDays !== null && w.slackDays < 0 ? `, ${-w.slackDays} day(s) ago` : ''}: the order should go now.${cand.ready.length ? ` ${cand.ready.length} requisition(s) fit it and can be added first.` : ''}`);
        else add('Deliveries', 'consolidation.window', 'Time to consolidate', 'warn', `Nothing is pressed: the most urgent line (${w.urgent?.no}, needed ${w.urgent?.dateRequired}, lead time ${w.urgent?.leadTimeDays} days) must be ordered by ${w.latestOrderDate}, ${w.slackDays} day(s) from now. The order could wait until ${w.canWaitUntil} to consolidate${waiting ? `: ${cand.ready.length} requisition(s) fit now and ${cand.pipeline.length} item(s) for this vendor and categories are on the way` : ''}. Releasing it now needs your reason.`);
    }
    const late = lines.filter((l) => str(l.dateRequired) && addDays(today0, Number(l.leadTimeDays) || 0) > str(l.dateRequired));
    add('Deliveries', 'delivery.timing', 'Delivery meets the date required', late.length ? 'warn' : 'pass', late.length ? `Expected after the date required: ${late.map((l) => `line ${l.no} (needed ${str(l.dateRequired)}, lead time ${Number(l.leadTimeDays) || 0} days)`).join('; ')}.` : 'Every line can arrive by the date required.');

    // ----- Approval -----
    const creator = users.find((u) => u.id === str(po.createdBy)) ?? null;
    const route = baseTotal > 0 ? await approvalRoute(ctx.orgId, creator, routeAmount, authority, ctx.testMode === true) : null;
    if (route) add('Approval', 'approval.route', 'Approval route exists', route.problems.length ? (ctx.testMode === true ? 'warn' : 'fail') : 'pass', route.problems.length ? `${ctx.testMode === true ? 'Test mode: the organization super admin approves the unresolved levels. ' : ''}${route.problems.join(' ')}` : `${route.steps.map((s) => `${s.level} ${s.positionTitle}`).join(' then ')} will approve ${orgCurrency} ${fmt(baseTotal)}${routeAmount > baseTotal ? `, at the level of the combined ${orgCurrency} ${fmt(routeAmount)}` : ''}.`);
    // Someone besides the people who bought, asked for or judged the offers must hold every approval level.
    const taken = new Set([...caseDocs.flatMap((c) => (c ? judgesOf(c.data) : [])), str(po.createdBy), ownerOf(po), ...requesterIds(po)]);
    const stuck = (route?.steps ?? []).filter((s) => s.positionCode !== 'TEST_MODE' && !(s.delegates ?? []).some((x) => !taken.has(x.uid)) && !users.some((u) => str(u.data.status) !== 'disabled' && !taken.has(u.id) && myPositions(u).includes(s.positionCode)));
    if (stuck.length) add('Approval', 'approval.independent', 'An independent approver at every level', 'warn', `Everyone who holds ${stuck.map((s) => `${s.positionTitle} (level ${s.level})`).join(', ')} evaluated the offers, asked for or prepared this purchase. Appoint a delegate for that level, or it moves up when the time to approve runs out.`);
    else if (route) add('Approval', 'approval.independent', 'An independent approver at every level', 'pass', 'Every level can be approved by someone who took no part in the purchase.');
    const unconfirmed = Array.from(new Set(lines.map((l) => str(l.requisitionId)))).length;
    add('Approval', 'approval.requisitions', 'Requisitions confirmed by their requesters', 'pass', `${unconfirmed} requisition(s), each confirmed by the person who raised the requirement.`);

    return { checks, judges: Array.from(new Set(caseDocs.flatMap((c) => (c ? judgesOf(c.data) : [])))), total, baseTotal, routeAmount, budgetGap: budgetGap && !covered, rules: { standard: rules.standard, entities: rules.entities }, fxRate, fxAsOf: fx.asOf, quoteBase, chargesTotal: overheads, grandTotal, grossGoods };
}

// ----- Sending -----

export async function secret(name: string): Promise<string> {
    try {
        return String((await secrets.readSecret(name)) ?? '').trim();
    } catch {
        return '';
    }
}
export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m] as string);

export async function mailerReady(): Promise<boolean> {
    return !!((await secret('RESEND_API_KEY')) && (await secret('PO_FROM_EMAIL')));
}

async function emailOrder(ctx: OrgContext, d: Obj, id: string): Promise<void> {
    const [key, from] = await Promise.all([secret('RESEND_API_KEY'), secret('PO_FROM_EMAIL')]);
    if (!key || !from) throw new HttpError(409, 'Automatic email is not set up. Print the order and send it, or ask the administrator to connect an email service.');
    const vendor = await getDoc(`${vendorsPath(ctx.orgId)}/${str(d.vendorId)}`);
    const to = mailTo(d, str(o(vendor?.data.contact).email));
    if (!to) throw new HttpError(409, 'The supplier has no contact email on record.');
    const orgName = str(ctx.org.data.name) || str(ctx.org.data.legalName) || 'Our organization';
    const rows = objs(d.lines)
        .map((l) => `<tr><td>${esc(l.no)}</td><td>${esc(l.itemName)}</td><td style="text-align:right">${esc(l.quantity)} ${esc(l.unit)}</td><td style="text-align:right">${esc(fmt(Number(l.netUnitPrice) || 0))}</td><td style="text-align:right">${esc(fmt(Number(l.total) || 0))}</td><td>${esc(l.dateRequired)}</td></tr>`)
        .join('');
    // A later version says what it replaces and what changed, so the supplier never works from two versions.
    const replaces = Number(d.supplierHas) || 0, before = replaces && str(d.amendOf) ? await getDoc(`${ordersPath(ctx.orgId)}/${str(d.amendOf)}`) : null;
    const changed = before ? versionDiff(before.data, d, str(d.currency)).map((c) => `Line ${c.no}, ${c.item}: ${c.what === 'removed' ? 'removed' : c.what === 'added' ? `added, ${c.changes.map((x) => x.to).join(' at ')}` : c.changes.map((x) => `${x.label.toLowerCase()} ${x.from} to ${x.to}`).join('; ')}`) : [];
    const { publicBase } = await import('./supplierAccess');
    const link = publicBase() ? await (await import('./supplierDesk')).orderLink(ctx.orgId, d, id, ctx.uid) : null;
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111"><p>Dear ${esc(str(v(vendor)))},</p>${replaces ? `<p><strong>This version replaces V${replaces}. Please stop using V${replaces}.</strong></p>` : ''}<p>Please find purchase order <strong>${esc(d.number)}</strong> from ${esc(orgName)}.</p>${changed.length ? `<p>What changed:</p><ul>${changed.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}<table cellpadding="6" cellspacing="0" border="1" style="border-collapse:collapse;border-color:#ccc"><thead><tr><th>No</th><th>Item</th><th>Quantity</th><th>Unit price (${esc(d.currency)})</th><th>Total (${esc(d.currency)})</th><th>Required by</th></tr></thead><tbody>${rows}</tbody></table><p><strong>Order total: ${esc(d.currency)} ${esc(fmt(Number(d.total) || 0))}</strong><br/>Payment terms: ${esc(d.paymentTermsLabel)}</p>${str(d.notes) ? `<p>${esc(d.notes)}</p>` : ''}${link ? `<p>Please confirm this version on the secure page. The page always shows the version in force.</p>${link.html}` : `<p>Please confirm receipt of this order and the delivery date by replying to this email, quoting ${esc(d.number)}.</p>`}</div>`;
    let sent = false;
    try {
        const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ from, to: [to], subject: mailSubject(d, replaces ? `Changed purchase order ${str(d.number)} from ${orgName}, replaces V${replaces}` : `Purchase order ${str(d.number)} from ${orgName}`), html, reply_to: str(ctx.me.data.email) || undefined }),
        });
        sent = res.ok;
        if (!res.ok) throw new HttpError(502, `The email service refused the message (${res.status}). The order stays open; print it or try again.`);
    } finally { if (!sent) await link?.drop(); }
}
const v = (vendor: Doc | null) => str(vendor?.data.legalName) || 'Supplier';

async function sendOrder(ctx: OrgContext, id: string, method: 'email' | 'print', auto: boolean) {
    return mutate(ctx, 'po', id, 'send', async (d) => {
        if (!(str(d.status) === 'open' || (str(d.status) === 'partial' && !!str(d.amendOf) && !str(d.sentAt)))) throw new HttpError(409, 'Only an approved order that has not been sent can be sent.');
        needLivePrices(ctx, d, 'sent');
        await needSupplier(ctx, d);
        if (method === 'email') await emailOrder(ctx, d, id);
        const at = nowIso();
        return {
            patch: { status: str(d.status) === 'open' ? 'sent' : str(d.status), sentAt: at, sentBy: auto ? 'system' : ctx.uid, sentByName: auto ? 'Automatic' : nameOfUser(ctx.me), sentMethod: method, sendError: '' },
            event: method === 'email' ? (auto ? 'sent by email (automatic)' : 'sent by email') : 'printed and sent',
            label: method === 'email' ? 'Sent to the supplier by email' : 'Recorded as printed and sent',
        };
    });
}

// ----- Order settings -----

async function orderSettings(orgId: string) {
    const doc = await getDoc(settingsPath(orgId));
    const w = Number(doc?.data.consolidationWindowDays);
    const days = (v: unknown, dflt: number, max: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max ? (v as number) : dflt);
    return { autoSend: doc?.data.autoSend === true, quoteValidityDays: days(doc?.data.quoteValidityDays, 30, 365), askPriceDays: days(doc?.data.askPriceDays, 0, 30), consolidationWindowDays: Number.isInteger(w) && w >= 0 && w <= 90 ? w : 7, version: Number(doc?.data.version) || 0, data: doc?.data ?? {} };
}

// ----- Order specification and consolidation -----
// An order can be opened empty with a specification: vendor, kind of purchase, currency and the categories and
// subcategories it is for (chosen from those the vendor is registered for). Confirmed requisitions that fit are then
// attached to it. Every order aims to consolidate: a separate new order needs a reason when a matching one exists, and
// confirming warns while there is still time to wait for more (no line is pressed on its date required).

/** Invoiced against received: none, partial or full (every ordered quantity invoiced). */
export const invoiceStatusOf = (lines: Obj[]) => {
    const inv = lines.reduce((s, l) => s + (Number(l.invoicedQty) || 0), 0);
    if (!(inv > 0)) return 'none';
    return lines.every((l) => (Number(l.invoicedQty) || 0) + 1e-9 >= (Number(l.quantity) || 0)) ? 'full' : 'partial';
};

/**
 * Posting aligned at receipt: a line that does not go into warehouse stock may post to another cost center of the same
 * legal entity and another approved GL account of that cost center. Needs PRC.po.receive_posting and a reason.
 */
async function alignPosting(ctx: OrgContext, po: Obj, given: Array<{ no: number; qty: number; materialId: string; costCenterId: string; glCode: string }>, body: Obj) {
    const { unitsOf: finUnits, leOf: finLeOf, checkChosenGl } = await import('./finCore');
    const units = await finUnits(ctx.orgId);
    const changes: string[] = [];
    const lines: Array<{ no: number; qty: number; materialId?: string; costCenterId?: string; glCode?: string }> = [];
    for (const g of given) {
        const l = objs(po.lines).find((x) => Number(x.no) === g.no);
        if (!l) throw new HttpError(400, 'A line does not exist on this order.');
        const cc0 = ccOf(l);
        const cc = g.costCenterId || cc0;
        const gl = g.glCode || str(l.glCode);
        if (cc === cc0 && gl === str(l.glCode)) {
            lines.push({ no: g.no, qty: g.qty, materialId: g.materialId });
            continue;
        }
        if (!can(ctx, 'PRC.po.receive_posting')) throw new HttpError(403, `Line ${g.no}: changing the cost center or GL account at receipt needs the receipt posting permission.`);
        if (str(l.type) === 'material' && (await getDoc(`organizations/${ctx.orgId}/warehouses/${cc0}`))) throw new HttpError(400, `Line ${g.no} goes into warehouse stock, so it posts to the warehouse and its inventory account.`);
        const unit = units.get(cc);
        if (!unit || unit.level !== 'cost_center' || unit.status === 'inactive') throw new HttpError(400, `Line ${g.no}: choose an active cost center.`);
        const le0 = finLeOf(units, cc0);
        const le1 = finLeOf(units, cc);
        if (!le0 || !le1 || le0.id !== le1.id) throw new HttpError(400, `Line ${g.no}: the cost center must be in the same legal entity (${le0?.code ?? '-'}) as the order line.`);
        if (str(l.type) !== 'asset') await checkChosenGl(ctx.orgId, cc, gl, `Line ${g.no}: `, { type: str(l.type), categoryCode: str(l.categoryCode) });
        changes.push(`line ${g.no} ${units.get(cc0)?.code ?? cc0}/${str(l.glCode)} → ${unit.code}/${gl}`);
        lines.push({ no: g.no, qty: g.qty, materialId: g.materialId, costCenterId: cc, glCode: gl });
    }
    const reason = cleanText(body.postingReason).slice(0, 300);
    if (changes.length && reason.length < 10) throw new HttpError(400, 'Give the reason for changing the cost center or GL account (at least 10 characters).');
    return { lines, changes, reason: changes.length ? reason : '' };
}

/**
 * Records one delivery (a goods receipt, REC_ + 8 digits) against an approved order: quantities within what is
 * outstanding, the supplier's delivery note attached, stock and the ledger posted (Dr inventory, the line account or
 * asset clearing, Cr GR/IR). Used by Procurement and by Inventory > Pending POs (the warehouse view, which never
 * realigns posting). The receipt is also written to the receipts register for Inventory, Accounts Payable and audit.
 */
export async function recordDelivery(ctx: OrgContext, doc: Doc, body: Obj, via: 'procurement' | 'inventory', onlyLines?: Set<number>) {
    await needDeliverable(ctx.orgId, str(doc.data.vendorId), baseOf(doc.id));
    if (orderHands(doc.data).includes(ctx.uid) && !bypass(ctx, 'prc.po.receiver_independence')) throw new HttpError(403, 'You bought or approved this order, so someone else must receive the goods.');
    if ((str(doc.data.poType) || poTypeOf(objs(doc.data.lines))) === 'service') throw new HttpError(409, 'Services are received by the requester and accepted by the cost center owner, not as a delivery.');
    if ((await versionsOf(ctx.orgId, baseOf(doc.id))).some((p) => p.id !== doc.id && str(p.data.status) === 'pending_approval')) throw new HttpError(409, 'An amendment of this order is in approval. Deliveries wait for its decision.');
    // The supplier may still be delivering against the version before: the receiver compares the goods with this one.
    if (versionUnconfirmed(doc.data) && body.versionChecked !== true) throw new HttpError(409, `The supplier has not confirmed V${verOf(doc.id)}, which replaced V${Number(doc.data.supplierHas)}. Compare the goods with V${verOf(doc.id)} and confirm it before recording the delivery.`);
    const ref = oneLine(body.ref, 40);
    if (ref.length < 2) throw new HttpError(400, 'Enter the delivery note number.');
    const date = str(body.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) throw new HttpError(400, 'Enter the delivery date. It cannot be in the future.');
    const { cleanFile, storeFiles } = await import('./poFinance');
    if (!body.deliveryNote) throw new HttpError(400, "Attach the supplier's delivery note (PDF, JPEG or PNG).");
    const noteFile = cleanFile({ ...o(body.deliveryNote), kind: 'delivery_note' }, ['delivery_note']);
    const given = objs(body.lines).map((l) => ({ no: Number(l.no), qty: Number(l.qty) || 0, pct: Number(l.pct) || 0, deliveredUnit: oneLine(l.deliveredUnit, 40), deliveredQty: Number(l.deliveredQty), materialId: str(l.materialId).slice(0, 120), costCenterId: via === 'procurement' ? str(l.costCenterId).slice(0, 120) : '', glCode: via === 'procurement' ? str(l.glCode).slice(0, 40) : '' })).filter((l) => l.qty > 0 || l.pct > 0 || (!!l.deliveredUnit && l.deliveredQty > 0));
    // Delivered in another unit than ordered: a known conversion is applied, a new one needs a second person first.
    const quality = await import('./goodsControl');
    const converted = new Map<number, Obj>();
    for (const g of given) {
        const l = objs(doc.data.lines).find((x) => Number(x.no) === g.no);
        if (!l || !g.deliveredUnit || g.deliveredUnit === str(l.unit)) continue;
        if (!(g.deliveredQty > 0)) throw new HttpError(400, `Line ${g.no}: enter the quantity delivered in ${g.deliveredUnit}.`);
        const c = await quality.conversionFor(ctx.orgId, l, g.deliveredUnit);
        if (!c) throw new HttpError(409, `Line ${g.no}: MEMS has no approved conversion from ${g.deliveredUnit} to ${str(l.unit)} for this item. Ask for one; another person approves it, then record the receipt.`);
        g.qty = convertQty(g.deliveredQty, c.factor); g.pct = 0;
        converted.set(g.no, { deliveredQty: g.deliveredQty, deliveredUnit: g.deliveredUnit, orderedUnit: str(l.unit), factor: c.factor, source: c.source });
    }
    if (!given.length) throw new HttpError(400, 'Enter the quantity received for at least one line.');
    if (given.some((g) => str(objs(doc.data.lines).find((l) => Number(l.no) === g.no)?.type) === 'service')) throw new HttpError(409, 'A service line is recorded by the person who asked for it and accepted by the cost center owner, not as a delivery.');
    if (onlyLines && given.some((g) => !onlyLines.has(g.no))) throw new HttpError(403, 'A line is not received through a warehouse you work in.');
    if (given.some((g) => !Number.isFinite(g.qty) || g.qty > 1e9)) throw new HttpError(400, 'Enter valid quantities.');
    if (objs(doc.data.lines).some((l) => given.some((g) => g.no === Number(l.no)) && str(l.materialNamedBy) === ctx.uid) && !bypass(ctx, 'prc.po.receiver_independence')) throw new HttpError(403, 'You named the material of a line, so someone else must receive it.');
    // The unit decides whether a line may arrive in parts, and how a part is stated.
    const plan = await receiptPlan(ctx.orgId, doc.data);
    for (const g of given) {
        const l = objs(doc.data.lines).find((x) => Number(x.no) === g.no), rule = o(plan.find((x) => Number(x.no) === g.no)?.rule);
        if (!l) throw new HttpError(400, 'A line does not exist on this order.');
        try { g.qty = receivedPart({ partial: (str(rule.partial) || 'absolute') as PartRule, whole: rule.whole === true }, str(l.unit), { ordered: Number(l.quantity) || 0, outstanding: outstanding(l), qty: g.qty, pct: g.pct }); }
        catch (e) { throw new HttpError(400, `Line ${g.no}: ${e instanceof Error ? e.message : 'check the quantity.'}`); }
    }
    const aligned = await alignPosting(ctx, doc.data, given, body);
    // Mandatory: the receiver verifies the cost center and the GL account each received line posts to, as they stand now
    // (warehouse and inventory account for stock, asset clearing for assets, the line account otherwise).
    if (body.postingVerified !== true) throw new HttpError(400, 'Verify the cost center and GL account each line posts to before recording the receipt.');
    const verified = aligned.lines.map((g) => {
        const p = plan.find((x) => Number(x.no) === g.no) ?? {};
        const fixed = p.warehouse === true || str(p.type) === 'asset';
        return { key: String(g.no), costCenterId: g.costCenterId || str(p.costCenterId), glCode: fixed ? str(p.debitGlCode) : g.glCode || str(p.glCode) };
    });
    const verifyGaps = verificationProblems(verified, body.posting);
    if (verifyGaps.length) throw new HttpError(409, verifyGaps.join(' '));
    const { docNoFor } = await import('./accountsPayable');
    const recNo = await docNoFor(ctx.orgId, 'REC');
    const [receiving, vendorDoc] = await Promise.all([quality.receivingSetup(ctx.orgId), getDoc(`${vendorsPath(ctx.orgId)}/${str(doc.data.vendorId)}`)]);
    const toInspect = quality.linesToInspect(receiving, vendorDoc?.data ?? {}, objs(doc.data.lines).filter((l) => given.some((g) => g.no === Number(l.no))));
    let register: Obj | null = null;
    const out = await mutate(ctx, 'po', doc.id, 'receive', async (d) => {
        if (!DELIVERING.includes(str(d.status))) throw new HttpError(409, 'Deliveries can only be recorded on an approved order.');
        if (date < str(d.approvedAt).slice(0, 10)) throw new HttpError(400, 'The delivery cannot be before the order was approved.');
        if (objs(d.deliveries).length >= MAX_DELIVERIES) throw new HttpError(400, `An order can have up to ${MAX_DELIVERIES} deliveries.`);
        const lines = objs(d.lines).map((l) => {
            const g = given.find((x) => x.no === Number(l.no));
            if (!g) return l;
            if (g.qty > outstanding(l) + 1e-9) throw new HttpError(400, `Line ${Number(l.no)}: only ${outstanding(l)} ${str(l.unit)} is still to be delivered.`);
            return { ...l, receivedQty: round((Number(l.receivedQty) || 0) + g.qty, 4) };
        });
        if (given.some((g) => !lines.some((l) => Number(l.no) === g.no))) throw new HttpError(400, 'A line does not exist on this order.');
        const full = lines.every((l) => outstanding(l) <= 0);
        const seq = (Number(d.deliverySeq) || 0) + 1;
        const at = nowIso();
        const deliveryId = `${doc.id}_D${seq}`;
        const posted = await receiveGoods(ctx, { po: d, poId: doc.id, deliveryId, date, ref, lines: aligned.lines.map((x) => ({ ...x, hold: toInspect.has(x.no) })), landedBasis: receiving.landedBasis });
        const inspection = toInspect.size ? await quality.openInspection(ctx, { po: d, poId: doc.id, recNo, deliveryId, ref, reasons: toInspect, posted: posted.posted }) : null;
        const [noteStored] = await storeFiles(ctx, doc.id, [noteFile], ref);
        const files = [{ id: str(noteStored.id), kind: 'delivery_note', name: str(noteStored.name) }];
        const entry = { postingVerification: { at, by: ctx.uid, lines: verified }, ...(versionUnconfirmed(d) ? { versionChecked: verOf(doc.id) } : {}), id: deliveryId, recNo, status: 'posted', kind: 'goods', via, at, date, ref, by: ctx.uid, byName: nameOfUser(ctx.me), note: cleanText(body.note).slice(0, 300), ...(inspection ? { inspection } : {}), lines: aligned.lines.map((x) => ({ ...x, ...(given.find((g) => g.no === x.no)?.pct ? { pct: given.find((g) => g.no === x.no)!.pct } : {}), ...(converted.has(x.no) ? { uom: converted.get(x.no) } : {}) })), realigned: aligned.changes, postingReason: aligned.reason, files, invoiceId: '', journals: posted.journals, financeNote: posted.note, rates: posted.rates, posted: posted.posted };
        register = { recNo, poId: doc.id, poNumber: str(d.number) || doc.id, vendorId: str(d.vendorId), vendorName: str(d.vendorName), currency: str(d.currency), deliveryId, kind: 'goods', via, date, ref, status: 'posted', lines: posted.posted.map((x) => ({ ...x, itemName: str(objs(d.lines).find((l) => Number(l.no) === x.no)?.itemName) || str(objs(d.lines).find((l) => Number(l.no) === x.no)?.requirement), unit: str(objs(d.lines).find((l) => Number(l.no) === x.no)?.unit) })), warehouseIds: Array.from(new Set(posted.posted.filter((x) => x.warehouse).map((x) => x.costCenterId))), legalEntityIds: Array.from(new Set(posted.posted.map((x) => x.leId))), journals: posted.journals, invoiceId: '', by: ctx.uid, byName: nameOfUser(ctx.me), at };
        return {
            patch: { lines, deliveries: [...objs(d.deliveries), entry], deliverySeq: seq, status: full ? 'full' : 'partial', ...(full ? { deliveredAt: at } : {}), ...(!str(d.firstDeliveryAt) ? { firstDeliveryAt: at } : {}) },
            event: full ? 'delivered in full' : 'delivered partially',
            note: `${recNo}, delivery note ${ref}, ${given.length} line(s)${inspection ? `; waiting for inspection ${inspection.id}` : ''}${converted.size ? `; converted: ${[...converted].map(([no, c]) => `line ${no} ${c.deliveredQty} ${c.deliveredUnit} = ${convertQty(Number(c.deliveredQty), Number(c.factor))} ${c.orderedUnit}`).join(', ')}` : ''}${via === 'inventory' ? ' (received in the warehouse)' : ''}${aligned.changes.length ? `; posting aligned: ${aligned.changes.join('; ')} (${aligned.reason})` : ''}${posted.journals.length ? `; journal ${posted.journals.join(', ')}` : ''}${posted.note ? `; ${posted.note}` : ''}`.slice(0, 380),
            label: `${recNo}: ${full ? 'delivered in full' : 'delivered partially'}`,
            result: { recNo, inspectionId: inspection?.id ?? '', journals: posted.journals, financeNote: posted.note },
        };
    });
    if (register) {
        const { writeReceipt } = await import('./accountsPayable');
        await writeReceipt(ctx, register);
        // After posting: the saving on lines bought under a purchase agreement is logged on the agreement (Actual Benefits).
        const { logBenefitsAfterPosting } = await import('./agreementBenefits');
        await logBenefitsAfterPosting(ctx, doc.id);
    }
    return out;
}

/** Taxes and charges of the requisitions still on the order. */
export const liveCharges = (d: Obj) => objs(d.charges).filter((c) => objs(d.lines).some((l) => str(l.requisitionId) === str(c.requisitionId)));
const chargesFromRq = (rq: Obj, rqId: string) => objs(rq.charges).map((c) => ({ ...c, requisitionId: rqId }));

/** The specification scopes of an order opened empty (kind, category, subcategory; an empty subcategory is the whole category). */
export const specOf = (d: Obj) => objs(o(d.spec).scopes);
/** The lines an order is judged by for buyer groups: its lines, or its specification while it has none. */
export const scopeLinesOf = (d: Obj) => (objs(d.lines).length ? objs(d.lines) : specOf(d).map((x) => ({ type: str(x.kind), categoryCode: str(x.categoryCode), subcategoryCode: str(x.subcategoryCode) })));
export function specCovers(spec: Obj[], key: string): boolean {
    const [k, c, sub] = key.split('|');
    return spec.some((x) => str(x.kind) === k && str(x.categoryCode) === c && (str(x.subcategoryCode) === '' || str(x.subcategoryCode) === sub));
}

/**
 * Is there still time to consolidate? For each line with a date required, the latest day to order is the date required
 * less the lead time. When even the most urgent line has at least the window (days) left, nothing is pressed and the
 * order could wait for more requisitions; otherwise it should go now.
 */
const daysSigned = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
export function consolidationWindow(lines: Obj[], windowDays: number, on = today()) {
    const dated = lines
        .filter((l) => /^\d{4}-\d{2}-\d{2}$/.test(str(l.dateRequired)))
        .map((l) => {
            const latestOrderDate = addDays(str(l.dateRequired), -(Number(l.leadTimeDays) || 0));
            return { no: Number(l.no) || 0, item: str(l.itemName), dateRequired: str(l.dateRequired), leadTimeDays: Number(l.leadTimeDays) || 0, latestOrderDate, slackDays: daysSigned(on, latestOrderDate) };
        })
        .sort((a, b) => a.slackDays - b.slackDays);
    if (!dated.length || windowDays <= 0) return { known: dated.length > 0, enabled: windowDays > 0, windowDays, pressed: true, slackDays: null as number | null, latestOrderDate: '', canWaitUntil: '', urgent: null as (typeof dated)[number] | null, lines: dated, undated: lines.length - dated.length };
    const urgent = dated[0];
    const pressed = urgent.slackDays < windowDays;
    return { known: true, enabled: true, windowDays, pressed, slackDays: urgent.slackDays, latestOrderDate: urgent.latestOrderDate, canWaitUntil: pressed ? '' : addDays(urgent.latestOrderDate, -windowDays), urgent, lines: dated, undated: lines.length - dated.length };
}

/** Confirmed requisitions that fit an order now, and work on its way (draft requisitions, recommended quotations) for the same vendor and categories. */
async function consolidationCandidates(ctx: OrgContext, po: Obj, poId: string) {
    const [reqs, cases, scope] = await Promise.all([listDocs(reqsPath(ctx.orgId)), listDocs(casesPath(ctx.orgId)), deskScope(ctx)]);
    const keysOk = (keys: string[]) => {
        const spec = specOf(po);
        if (spec.length) return keys.every((k) => specCovers(spec, k));
        const have = new Set(scopeKeysOf(objs(po.lines)));
        return keys.some((k) => have.has(k));
    };
    const ready = reqs
        .filter((r) => str(r.data.status) === 'confirmed' && !(str(r.data.validUntil) && str(r.data.validUntil) < today()) && covers(scope, objs(r.data.lines)) && matches(po, r.data, scopeKeysOf(objs(r.data.lines))))
        .map((r) => ({ id: r.id, number: str(r.data.number) || r.id, title: str(r.data.requirementTitle), items: objs(r.data.lines).length, total: Number(r.data.total) || objs(r.data.lines).reduce((x, l) => x + (Number(l.total) || 0), 0), currency: str(r.data.currency), requester: str(r.data.requesterName), dateRequired: objs(r.data.lines).map((l) => str(l.dateRequired)).filter(Boolean).sort()[0] ?? '' }));
    const pipeline: Array<{ kind: string; ref: string; title: string; items: number; dateRequired: string; status: string }> = [];
    for (const r of reqs) {
        if (!['draft', 'returned'].includes(str(r.data.status)) || str(r.data.vendorId) !== str(po.vendorId) || !keysOk(scopeKeysOf(objs(r.data.lines))) || !samePurchaseScope(objs(po.lines), objs(r.data.lines))) continue;
        pipeline.push({ kind: 'Requisition waiting for the requester', ref: str(r.data.number) || r.id, title: str(r.data.requirementTitle), items: objs(r.data.lines).length, dateRequired: objs(r.data.lines).map((l) => str(l.dateRequired)).filter(Boolean).sort()[0] ?? '', status: str(r.data.status) });
    }
    const taken = new Set(reqs.filter((r) => str(r.data.status) !== 'cancelled').map((r) => str(r.data.quotationId)));
    for (const c of cases) {
        const rec = o(c.data.recommendation);
        const status = str(c.data.status);
        if (status === 'recommended' && taken.has(c.id)) continue;
        const vendorHere = status === 'recommended' ? str(rec.vendorId) === str(po.vendorId) : status === 'sourcing' && objs(c.data.invites).some((i) => str(i.vendorId) === str(po.vendorId));
        if (!vendorHere || !keysOk(scopeKeysOf(objs(c.data.lines))) || !samePurchaseScope(objs(po.lines), objs(c.data.lines))) continue;
        pipeline.push({ kind: status === 'recommended' ? (waiverBlock(c.data) ? 'Recommended quotation (waiver pending)' : 'Recommended quotation, no requisition yet') : 'Quotation collecting quotes (vendor invited)', ref: str(c.data.number) || c.id, title: str(c.data.requirementTitle), items: objs(c.data.lines).length, dateRequired: objs(c.data.lines).map((l) => str(l.dateRequired)).filter(Boolean).sort()[0] ?? '', status });
    }
    return { ready: ready.filter((r) => !objs(po.lines).some((l) => str(l.requisitionId) === r.id)), pipeline: pipeline.slice(0, 50), poId };
}

// ----- Building order lines from a requisition -----

function poLinesFrom(rq: Obj, rqId: string, firstNo: number): Obj[] {
    return objs(rq.lines).map((l, i) => ({
        no: firstNo + i * 10,
        type: str(l.type),
        itemCode: str(l.itemCode),
        itemName: str(l.itemName),
        requirement: str(l.requirement),
        technical: str(l.technical),
        categoryCode: str(l.categoryCode),
        categoryName: str(l.categoryName),
        subcategoryCode: str(l.subcategoryCode),
        subcategoryName: str(l.subcategoryName),
        familyCode: str(l.familyCode),
        attributes: o(l.attributes),
        attributeView: objs(l.attributeView),
        planItem: str(l.planItem),
        planLine: str(l.planLine),
        quantity: Number(l.quantity) || 0,
        unit: str(l.unit),
        uomCode: str(l.uomCode),
        partRule: str(l.partRule),
        unitPrice: Number(l.unitPrice) || 0,
        discountPct: Number(l.discountPct) || 0,
        netUnitPrice: Number(l.netUnitPrice) || 0,
        total: Number(l.total) || 0,
        quoteFxRate: Number(rq.quoteFxRate) || 0,
        quoteValidUntil: str(rq.validUntil),
        dateRequired: str(l.dateRequired),
        budget: typeof l.budget === 'number' ? l.budget : null,
        costCenterId: str(l.costCenterId),
        costCenterCode: str(l.costCenterCode),
        costCenterName: str(l.costCenterName),
        glCode: str(l.glCode),
        glName: str(l.glName),
        reqQuantity: Number(l.reqQuantity) || Number(l.quantity) || 0,
        quotePrice: Number(l.quotePrice) || Number(l.netUnitPrice) || 0,
        priceRevised: l.priceRevised === true,
        priceNote: str(l.priceNote),
        warehouseName: str(l.warehouseName),
        // Which stock item and warehouse the line buys, kept so the order can be tied to a purchase agreement.
        materialId: str(l.materialId),
        materialNumber: str(l.materialNumber),
        warehouseId: str(l.warehouseId),
        warehouseCode: str(l.warehouseCode),
        // The project or acquisition it is bought for: its contract, costs and assets follow from the order.
        ...(str(o(l.investment).id) ? { investment: o(l.investment) } : {}),
        leadTimeDays: Number(l.leadTimeDays) || 0,
        warrantyMonths: Number(l.warrantyMonths) || 0,
        requisitionId: rqId,
        quotationId: str(rq.quotationId),
        requirementId: str(rq.requirementId),
        requirementLineNo: Number(l.requirementLineNo) || 0,
        receivedQty: 0,
    }));
}
const scopeKeysOf = (lines: Obj[]) => Array.from(new Set(lines.map(lineKeyOf))).sort();
const sumTotal = (lines: Obj[]) => round(lines.reduce((s, l) => s + (Number(l.total) || 0), 0));

/** A new version of an order (PO00000012-V2): a copy to correct and approve again. The earlier version is closed by the caller. */
async function forkVersion(ctx: OrgContext, src: Obj, srcId: string, kind: 'return' | 'amend', reason: string): Promise<string> {
    const base = baseOf(srcId);
    const versions = await versionsOf(ctx.orgId, base);
    const next = Math.max(1, ...versions.map((p) => verOf(p.id))) + 1;
    if (next > MAX_VERSIONS) throw new HttpError(400, `An order can have up to ${MAX_VERSIONS} versions.`);
    const id = `${base}-V${next}`;
    const at = nowIso();
    const amend = kind === 'amend';
    const data: Obj = {
        ...src,
        number: id,
        baseNumber: base,
        ver: next,
        status: 'draft',
        validation: null,
        approval: null,
        confirmedAt: '',
        confirmedBy: '',
        confirmedByName: '',
        approvedAt: '',
        sentAt: '',
        sentBy: '',
        sentByName: '',
        sentMethod: '',
        sendError: '',
        ack: null,
        returnReason: amend ? '' : reason,
        returnedBy: '',
        returnedByName: '',
        rejectReason: '',
        nextVersion: '',
        supersededBy: '',
        prevId: srcId,
        amendOf: amend ? srcId : '',
        amendReason: amend ? reason : '',
        baseTotal: 0,
        rev: 1,
        // What the supplier already agreed to, and the last version it received.
        lines: objs(src.lines).map((l) => (amend ? { ...l, agreedPrice: Number(l.netUnitPrice) || 0, agreedQty: Number(l.quantity) || 0 } : { ...l, receivedQty: 0 })),
        supplierHas: str(src.sentAt) ? verOf(srcId) : Number(src.supplierHas) || 0,
        supplierQuery: null,
        ...(amend ? {} : { deliveries: [], deliverySeq: 0, firstDeliveryAt: '', deliveredAt: '' }),
        originAt: str(src.originAt) || str(src.createdAt),
        createdAt: at,
        updatedAt: at,
        version: 1,
        history: [{ at, by: ctx.uid, byName: nameOfUser(ctx.me), action: amend ? 'amendment version created' : 'version created after return', note: `${id} from ${srcId}: ${reason}`.slice(0, 380), from: '', to: 'draft' }],
    };
    if (!(await writeDoc(`${ordersPath(ctx.orgId)}/${id}`, data, { exists: false }))) throw new HttpError(409, 'That version already exists. Please try again.');
    await record(ctx, 'org.procurement.order.version', id, `${kind} of ${srcId}: ${reason}`.slice(0, 380));
    return id;
}

/** Takes an order out of approval because the supplier changed its price: this version is closed and a new draft is made. */
export async function recallForPrice(ctx: OrgContext, id: string, reason: string): Promise<string> {
    let newId = '';
    await mutate(ctx, 'po', id, 'recall', async (d) => {
        if (str(d.status) !== 'pending_approval') throw new HttpError(409, 'The order is no longer in approval.');
        newId = await forkVersion(ctx, d, id, 'return', reason);
        return { patch: { status: 'returned', returnReason: reason, returnedBy: ctx.uid, returnedByName: nameOfUser(ctx.me), nextVersion: newId }, event: 'taken back, price changed', note: `${reason} (new version ${newId})`.slice(0, 380), label: 'Taken back from approval: the supplier changed its price' };
    });
    return newId;
}

// ----- Routes -----

export const purchaseOrderRoutes = {
    // ===== Requisitions =====

    'POST /api/org/procurement/requisitions/list': [
        orgRoute('org.procurement.requisitions.list', null, async (ctx) => {
            requireProcurement(ctx);
            const [scope, units] = await Promise.all([deskScope(ctx), unitsOf(ctx.orgId)]);
            const owned = ownedCostCenters(units, ctx.me);
            const view = canViewReq(ctx);
            const docs = (await listDocs(reqsPath(ctx.orgId))).filter((r) => str(r.data.requesterUid) === ctx.uid || objs(r.data.lines).some((l) => owned.has(ccOf(l))) || (view && covers(scope, objs(r.data.lines))));
            const views: Record<string, Doc[]> = {
                confirm: docs.filter((r) => str(r.data.status) === 'draft' && (str(r.data.requesterUid) === ctx.uid || ctx.testMode === true)),
                draft: docs.filter((r) => ['draft', 'returned', 'suspended'].includes(str(r.data.status))),
                ready: docs.filter((r) => str(r.data.status) === 'confirmed'),
                all: docs,
            };
            const which = str(ctx.body.view) || 'all';
            if (!(which in views)) throw new HttpError(400, 'Choose a view.');
            let waiting: Obj[] = [];
            if (can(ctx, 'PRC.prq.manage')) {
                const taken = new Set(docs.filter((r) => str(r.data.status) !== 'cancelled').map((r) => str(r.data.quotationId)));
                waiting = (await listDocs(casesPath(ctx.orgId)))
                    .filter((c) => str(c.data.status) === 'recommended' && !waiverBlock(c.data) && covers(scope, objs(c.data.lines)))
                    .map((c) => {
                        const kinds = Array.from(new Set(objs(c.data.lines).map((l) => str(l.type))));
                        if (wholeScope(objs(c.data.lines))) return { c, open: agreementNote(c.data) && !taken.has(c.id) ? [kinds.length > 1 ? 'mixed' : kinds[0]] : [] };
                        const open = kinds.filter((k) => Array.from(new Set(objs(c.data.lines).filter((l) => str(l.type) === k).map((l) => (str(o(l.investment).package) ? Number(o(l.investment).lot) || 0 : 0)))).some((item) => !docs.some((r) => str(r.data.quotationId) === c.id && str(r.data.poType) === k && str(r.data.status) !== 'cancelled' && (!item || Number(r.data.itemNo) === item))) && !(taken.has(c.id) && !docs.some((r) => str(r.data.quotationId) === c.id && str(r.data.poType))));
                        return { c, open };
                    })
                    .filter((x) => x.open.length)
                    .map(({ c, open }) => ({ id: c.id, number: str(c.data.number) || c.id, requirementTitle: str(c.data.requirementTitle), vendorName: str(o(c.data.recommendation).vendorName), total: Number(o(c.data.recommendation).total) || 0, items: objs(c.data.lines).length, kinds: open.map((k) => TYPE_LABEL[k] ?? k), recommendedAt: str(o(c.data.recommendation).at) }));
            }
            return {
                rows: views[which].sort((a, b) => b.id.localeCompare(a.id)).slice(0, 2000).map((r) => reqRow(r.data, r.id)),
                counts: Object.fromEntries(Object.entries(views).map(([k, x]) => [k, x.length])),
                waiting,
                can: { manage: can(ctx, 'PRC.prq.manage'), convert: can(ctx, 'PRC.po.manage') },
            };
        }),
    ],

    'POST /api/org/procurement/requisitions/get': [
        orgRoute('org.procurement.requisitions.get', null, async (ctx) => {
            const doc = await loadReq(ctx, str(ctx.body.id));
            const d = doc.data;
            const status = str(d.status);
            const mine = str(d.requesterUid) === ctx.uid || ctx.testMode === true;
            const rates = await ratesOf(str(ctx.org.data.currencyCode));
            const latest = rates.rate(str(d.currency));
            const row = reqRow(d, doc.id);
            return {
                ...row,
                test: isTest(d),
                testSwitch: testSwitch(ctx, d),
                quotationId: str(d.quotationId),
                quoteRef: str(d.quoteRef),
                vendorId: str(d.vendorId),
                paymentTermsLabel: str(d.paymentTermsLabel),
                leadTimeDays: Number(d.leadTimeDays) || 0,
                categoryName: str(d.categoryName),
                charges: objs(d.charges),
                chargesTotal: Number(d.chargesTotal) || 0,
                grandTotal: Number(d.grandTotal) || (Number(d.total) || 0) + (Number(d.chargesTotal) || 0),
                quoteFxRate: Number(d.quoteFxRate) || null,
                latestRate: latest,
                latestBase: latest ? round((Number(d.total) || 0) * latest) : null,
                quoteBase: Number(d.quoteFxRate) ? round((Number(d.total) || 0) * Number(d.quoteFxRate)) : null,
                ratesAsOf: rates.asOf,
                orgCurrency: str(ctx.org.data.currencyCode),
                orderId: str(d.orderId),
                returnReason: str(d.returnReason),
                suspendReason: str(d.suspendReason),
                lines: objs(d.lines),
                history: objs(d.history).map((h) => ({ at: str(h.at), byName: str(h.byName), action: str(h.action), note: str(h.note) })),
                can: {
                    confirm: mine && status === 'draft',
                    cancel: can(ctx, 'PRC.prq.manage') && ['draft', 'returned', 'confirmed', 'suspended'].includes(status),
                    reopen: can(ctx, 'PRC.prq.manage') && status === 'returned',
                    convert: can(ctx, 'PRC.po.manage') && status === 'confirmed' && !row.expired,
                    suspend: can(ctx, 'PRC.prq.manage') && ['confirmed', 'converted', 'draft'].includes(status),
                    revise: can(ctx, 'PRC.prq.manage') && status === 'suspended',
                },
                mine,
            };
        }),
    ],

    // A recommended quotation becomes requisitions in Draft: one for each kind of purchase (materials, services, assets).
    'POST /api/org/procurement/requisitions/create': [
        orgRoute('org.procurement.requisitions.create', 'PRC.prq.manage', async (ctx) => {
            requireProcurement(ctx);
            const qid = str(ctx.body.quotationId);
            if (!/^QTN\d{9}$/.test(qid)) throw new HttpError(404, 'Quotation not found.');
            const [qdoc, scope, existing] = await Promise.all([getDoc(`${casesPath(ctx.orgId)}/${qid}`), deskScope(ctx), listDocs(reqsPath(ctx.orgId))]);
            if (!qdoc || !covers(scope, objs(qdoc.data.lines))) throw new HttpError(404, 'Quotation not found.');
            const d = qdoc.data;
            if (str(d.status) !== 'recommended') throw new HttpError(409, 'Only a recommended quotation can become a requisition.');
            const blocked = waiverBlock(d);
            if (blocked) throw new HttpError(409, blocked);
            await needNoComplaint(ctx.orgId, [qid]);
            const wait = (await import('./quotations')).standstillOf(d);
            if (wait > 0) {
                const told = Date.parse(str(o(d.awardNotice).at));
                if (!Number.isFinite(told)) throw new HttpError(409, 'Tell every supplier that quoted about the outcome first (Quotations, Analysis).');
                if (Date.now() < told + wait * 86_400_000 && !(solo(ctx, d) && bypass(ctx, 'prc.quotes.standstill'))) throw new HttpError(409, `The law asks for ${wait} days between the award notice and the contract. This purchase can continue on ${new Date(told + wait * 86_400_000).toISOString().slice(0, 10)}.`);
            }
            await needAgreed(ctx, d);
            const rec = o(d.recommendation);
            const quote = objs(d.quotes).find((q) => str(q.id) === str(rec.quoteId));
            if (!quote) throw new HttpError(409, 'The recommended quote could not be found.');
            if (str(quote.validUntil) && str(quote.validUntil) < today()) throw new HttpError(409, `The recommended quote expired on ${str(quote.validUntil)}. Ask the supplier for a new quote before raising requisitions.`);
            const vendor = await getDoc(`${vendorsPath(ctx.orgId)}/${str(quote.vendorId)}`);
            if (!vendor || str(vendor.data.status) !== 'approved') throw new HttpError(409, 'The recommended vendor is not an approved vendor.');
            await needClear(ctx.orgId, vendor);
            if (!isTest(d)) await needConduct(ctx.orgId, vendor);
            needRealSupplier(d, vendor.data);
            const req = await getDoc(`${requirementsPath(ctx.orgId)}/${str(d.requirementId)}`);
            if (!req) throw new HttpError(409, 'The purchase requirement could not be found.');
            const owners = await ownersOf(ctx.orgId);
            const kindStamp = await stampOf(ctx.orgId, req.data, str(o(d.review).mode));
            const caseLines = objs(d.lines);
            const kinds = Array.from(new Set(caseLines.map((l) => str(l.type)))).filter((k) => TYPE_LABEL[k]);
            if (!kinds.length || kinds.length !== Array.from(new Set(caseLines.map((l) => str(l.type)))).length) throw new HttpError(409, 'Every item must be a material, a service or an asset.');
            // One requisition for each kind of purchase and category: an order is one kind and one category.
            // Each item of a project request for proposal has its own order, so also its own requisition.
            const itemOf = (l: Obj) => (str(o(l.investment).package) ? Number(o(l.investment).lot) || 0 : 0);
            const whole = wholeScope(caseLines), wholeKind = kinds.length > 1 ? 'mixed' : kinds[0], signed = agreementNote(d);
            const groupsOf = whole ? [`${wholeKind}||1`] : Array.from(new Set(caseLines.map((l) => `${str(l.type)}|${str(l.categoryCode)}|${itemOf(l)}`)));
            const todoGroups = groupsOf.filter((g) => {
                const [k, c, item] = g.split('|');
                return !existing.some((r) => str(r.data.quotationId) === qid && str(r.data.status) !== 'cancelled' && (!str(r.data.poType) || (str(r.data.poType) === k && (!str(r.data.categoryCode) || str(r.data.categoryCode) === c) && (!Number(item) || Number(r.data.itemNo) === Number(item)))));
            });
            if (!todoGroups.length) throw new HttpError(409, 'This quotation already has its requisitions.');
            const orgCurrency = str(ctx.org.data.currencyCode);
            const made: string[] = [];
            // Taxes and charges of the quote are shared out by goods value between the requisitions.
            const quoteCharges = objs(quote.charges) as unknown as Charge[];
            const goodsOf = (ls: Obj[]) => ls.reduce((sum, cl) => {
                const ql = objs(quote.lines).find((x) => Number(x.no) === Number(cl.no) && x.bid !== false);
                return sum + (Number(ql?.quantity) || Number(cl.quantity) || 0) * netPrice(ql, quote);
            }, 0);
            const allGoods = goodsOf(caseLines) || 1;
            for (const group of todoGroups) {
                const [kind, categoryCode, item] = group.split('|');
                const mine = whole ? caseLines : caseLines.filter((l) => str(l.type) === kind && str(l.categoryCode) === categoryCode && itemOf(l) === Number(item));
                const lines = mine.map((cl) => {
                    const ql = objs(quote.lines).find((x) => Number(x.no) === Number(cl.no) && x.bid !== false);
                    const net = netPrice(ql, quote);
                    const qty = Number(ql?.quantity) || Number(cl.quantity) || 0;
                    if (!ql || !(net > 0) || !(qty > 0)) throw new HttpError(409, `The recommended quote has no price for item ${Number(cl.no)}.`);
                    return {
                        ...cl,
                        ...kindStamp,
                        requirementLineNo: Number(cl.no),
                        quantity: qty,
                        reqQuantity: qty,
                        unitPrice: Number(ql.unitPrice) || 0,
                        discountPct: Number(ql.discountPct) || 0,
                        netUnitPrice: net,
                        quotePrice: net,
                        total: round(qty * net),
                        leadTimeDays: Number(ql.leadTimeDays) || Number(quote.leadTimeDays) || 0,
                        warrantyMonths: Number(ql.warrantyMonths) || Number(quote.warrantyMonths) || 0,
                        no: Number(cl.no),
                    };
                });
                const groupMap = new Map<string, { id: string; number: string; name: string }>();
                for (const l of mine) {
                    const g = owners.get(lineKeyOf(l));
                    if (g && g.id) groupMap.set(g.id, g);
                }
                const groups = Array.from(groupMap.values());
                const n = await nextOrgCounter(ctx.orgId, 'requisitionSeq');
                if (n > 999_999_999) throw new HttpError(500, 'The requisition number range is exhausted.');
                const id = `PRQ${String(n).padStart(9, '0')}`;
                const at = nowIso();
                const goods = sumTotal(lines);
                const charges = rescaleCharges(quoteCharges, goods, goodsOf(mine) / allGoods).map((c) => ({ ...c, quotationId: qid }));
                const data: Obj = {
                    number: id,
                    status: 'draft',
                    poType: kind,
                    categoryCode,
                    categoryName: whole ? str(o(mine[0]?.investment).name) : str(mine[0]?.categoryName),
                    ...(signed ? { agreement: signed } : {}),
                    ...(Number(item) ? { itemNo: Number(item), itemName: str(o(mine[0]?.investment).name) } : {}),
                    charges,
                    chargesTotal: chargesTotal(charges),
                    grandTotal: round(goods + chargesTotal(charges)),
                    rqRev: 1,
                    quotationId: qid,
                    quotationNumber: str(d.number) || qid,
                    requirementId: str(d.requirementId),
                    requirementTitle: str(d.requirementTitle),
                    requesterUid: str(req.data.requesterUid),
                    requesterName: str(req.data.requesterName),
                    vendorId: str(quote.vendorId),
                    vendorName: str(quote.vendorName) || str(vendor.data.legalName),
                    quoteId: str(quote.id),
                    quoteRef: str(quote.ref),
                    currency: str(quote.currency),
                    quoteFxRate: str(quote.currency) === orgCurrency ? 1 : Number(quote.fxRate) || 0,
                    paymentTermsCode: str(quote.paymentTermsCode),
                    paymentTermsLabel: str(quote.paymentTermsLabel),
                    leadTimeDays: Number(quote.leadTimeDays) || 0,
                    validUntil: str(quote.validUntil),
                    groupKey: groups.map((g) => g.id).sort().join('+'),
                    groupLabel: groups.map((g) => g.name).join(', '),
                    lines,
                    total: sumTotal(lines),
                    ...testMark(ctx, true, d),
                    createdBy: ctx.uid,
                    createdByName: nameOfUser(ctx.me),
                    createdAt: at,
                    updatedAt: at,
                    version: 1,
                    history: [{ at, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'created from recommended quotation', note: `${str(d.number) || qid}, ${str(quote.vendorName)}, ${TYPE_LABEL[kind]}, ${str(mine[0]?.categoryName) || categoryCode}${charges.length ? `, taxes and charges ${chargesTotal(charges)}` : ''}`, from: '', to: 'draft' }],
                };
                if (!(await writeDoc(`${reqsPath(ctx.orgId)}/${id}`, data, { exists: false }))) throw new HttpError(409, 'That requisition number is already in use. Please try again.');
                await record(ctx, 'org.procurement.requisition.create', id, `From ${str(d.number) || qid}, ${str(quote.vendorName)}, ${TYPE_LABEL[kind]}, ${str(mine[0]?.categoryName) || categoryCode}`);
                made.push(id);
            }
            return { ok: true, id: made[0], ids: made };
        }),
    ],

    // The person who raised the purchase requirement confirms the requisition made from it.
    'POST /api/org/procurement/requisitions/confirm': [
        orgRoute('org.procurement.requisitions.confirm', null, async (ctx) => {
            const doc = await loadReq(ctx, str(ctx.body.id));
            if (str(doc.data.requesterUid) !== ctx.uid && !bypass(ctx, 'prc.requisition.requester_confirmation')) throw new HttpError(403, 'Only the person who raised the purchase requirement can confirm this requisition.');
            if (ctx.body.acknowledge !== true) throw new HttpError(400, 'Confirm that the items, quantities, prices and vendor are what you asked for.');
            return mutate(ctx, 'req', doc.id, 'confirm', async (d) => {
                if (str(d.status) !== 'draft') throw new HttpError(409, 'This requisition is no longer waiting for confirmation.');
                if (str(d.validUntil) && str(d.validUntil) < today()) throw new HttpError(409, `The quote expired on ${str(d.validUntil)}. Ask procurement to revise the requisition with a current price.`);
                // Mandatory: the requester verifies the cost center and GL account of every line as it stands now.
                if (ctx.body.postingVerified !== true) throw new HttpError(400, 'Verify the cost center and GL account of every line before confirming.');
                const rqLines = objs(d.lines).map((l, i) => ({ key: String(i + 1), costCenterId: str(l.costCenterId), glCode: str(l.glCode) }));
                const verifyGaps = verificationProblems(rqLines, ctx.body.posting);
                if (verifyGaps.length) throw new HttpError(409, verifyGaps.join(' '));
                const at = nowIso();
                return { patch: { status: 'confirmed', confirmedAt: at, confirmedBy: ctx.uid, postingVerification: { at, by: ctx.uid, lines: rqLines } }, event: 'confirmed by the requester', note: Number(d.rqRev) > 1 ? `Revision ${Number(d.rqRev)}` : '', label: 'Requisition confirmed by the requester' };
            });
        }),
    ],

    'POST /api/org/procurement/requisitions/return': [
        orgRoute('org.procurement.requisitions.return', null, async (ctx) => {
            const doc = await loadReq(ctx, str(ctx.body.id));
            if (str(doc.data.requesterUid) !== ctx.uid && !bypass(ctx, 'prc.requisition.requester_confirmation')) throw new HttpError(403, 'Only the person who raised the purchase requirement can return this requisition.');
            const reason = reasonOf(ctx.body);
            return mutate(ctx, 'req', doc.id, 'return', async (d) => {
                if (str(d.status) !== 'draft') throw new HttpError(409, 'This requisition is no longer waiting for confirmation.');
                return { patch: { status: 'returned', returnReason: reason }, event: 'returned by the requester', note: reason, label: 'Returned by the requester' };
            });
        }),
    ],

    'POST /api/org/procurement/requisitions/reopen': [
        orgRoute('org.procurement.requisitions.reopen', 'PRC.prq.manage', async (ctx) => {
            const doc = await loadReq(ctx, str(ctx.body.id));
            const reason = reasonOf(ctx.body);
            return mutate(ctx, 'req', doc.id, 'reopen', async (d) => {
                if (str(d.status) !== 'returned') throw new HttpError(409, 'Only a returned requisition can be sent back to the requester.');
                return { patch: { status: 'draft', returnReason: '' }, event: 'sent back to the requester', note: reason, label: 'Sent back to the requester' };
            });
        }),
    ],

    'POST /api/org/procurement/requisitions/cancel': [
        orgRoute('org.procurement.requisitions.cancel', 'PRC.prq.manage', async (ctx) => {
            const doc = await loadReq(ctx, str(ctx.body.id));
            const reason = reasonOf(ctx.body);
            return mutate(ctx, 'req', doc.id, 'cancel', async (d) => {
                if (!['draft', 'returned', 'confirmed', 'suspended'].includes(str(d.status))) throw new HttpError(409, 'This requisition can no longer be cancelled.');
                return { patch: { status: 'cancelled', cancelReason: reason }, event: 'cancelled', note: reason, label: 'Cancelled' };
            });
        }),
    ],

    // Suspend a requisition whose price has expired or must change. If it sits in a draft order its lines leave that order.
    'POST /api/org/procurement/requisitions/suspend': [
        orgRoute('org.procurement.requisitions.suspend', 'PRC.prq.manage', async (ctx) => {
            const doc = await loadReq(ctx, str(ctx.body.id));
            const reason = reasonOf(ctx.body);
            const poId = str(doc.data.orderId);
            if (str(doc.data.status) === 'converted' && poId) {
                const po = await resolvePo(ctx.orgId, poId);
                if (!po) throw new HttpError(409, 'The order could not be found.');
                if (!editable(po.data)) throw new HttpError(409, 'The order is already submitted or approved. Return or cancel the order first; a submitted order cannot be changed.');
                await mutate(ctx, 'po', po.id, 'requisition.suspend', async (p) => {
                    if (!editable(p)) throw new HttpError(409, 'The order is no longer a draft.');
                    const lines = objs(p.lines).filter((l) => str(l.requisitionId) !== doc.id);
                    if (!lines.length) return { patch: { status: 'cancelled', cancelReason: `Requisition ${doc.id} suspended: ${reason}`, lines: [], total: 0, baseTotal: 0 }, event: 'cancelled', note: `Its only requisition ${doc.id} was suspended`, label: 'Cancelled: no lines left' };
                    return { patch: { lines, total: sumTotal(lines), baseTotal: 0, status: 'draft', validation: null, rev: (Number(p.rev) || 1) + 1 }, event: 'requisition suspended', note: `${doc.id}: ${reason}`, label: `Requisition ${doc.id} left the order` };
                });
            }
            return mutate(ctx, 'req', doc.id, 'suspend', async (d) => {
                if (!['confirmed', 'converted', 'draft'].includes(str(d.status))) throw new HttpError(409, 'This requisition cannot be suspended now.');
                return { patch: { status: 'suspended', suspendReason: reason, orderId: '', orderNumber: '' }, event: 'suspended', note: reason, label: 'Requisition suspended' };
            });
        }),
    ],

    // Revise a suspended requisition: new price, validity, quantity. The requester must confirm it again, then it goes back into an order and the approval starts afresh.
    'POST /api/org/procurement/requisitions/revise': [
        orgRoute('org.procurement.requisitions.revise', 'PRC.prq.manage', async (ctx) => {
            const doc = await loadReq(ctx, str(ctx.body.id));
            const reason = reasonOf(ctx.body);
            const validUntil = str(ctx.body.validUntil);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil) || validUntil < today()) throw new HttpError(400, 'Enter the new quote validity date. It cannot be in the past.');
            const given = objs(ctx.body.lines);
            return mutate(ctx, 'req', doc.id, 'revise', async (d) => {
                if (str(d.status) !== 'suspended') throw new HttpError(409, 'Only a suspended requisition can be revised.');
                const notes: string[] = [];
                const lines = objs(d.lines).map((l) => {
                    const g = given.find((x) => Number(x.no) === Number(l.no));
                    if (!g) return l;
                    const unitPrice = Number(g.unitPrice);
                    const disc = Number(g.discountPct) || 0;
                    const qty = Number(g.quantity);
                    const lead = Number(g.leadTimeDays);
                    if (!(unitPrice > 0) || unitPrice > 1e12 || disc < 0 || disc > 100 || !(qty > 0)) throw new HttpError(400, `Line ${Number(l.no)}: enter a price above zero, a discount of 0 to 100 and a quantity above zero.`);
                    if (qty > (Number(l.reqQuantity) || Number(l.quantity)) + 1e-9) throw new HttpError(400, `Line ${Number(l.no)}: the quantity cannot exceed what was asked for (${Number(l.reqQuantity) || Number(l.quantity)}).`);
                    const net = round(unitPrice * (1 - disc / 100), 4);
                    if (Math.abs(net - (Number(l.netUnitPrice) || 0)) > 1e-9 || qty !== Number(l.quantity)) notes.push(`line ${Number(l.no)} ${fmt(Number(l.netUnitPrice) || 0)}→${fmt(net)}, qty ${Number(l.quantity)}→${qty}`);
                    return { ...l, unitPrice, discountPct: disc, netUnitPrice: net, quantity: qty, total: round(qty * net), leadTimeDays: lead >= 0 && lead <= 3650 ? Math.floor(lead) : Number(l.leadTimeDays) || 0, priceRevised: true, priceNote: reason.slice(0, 200) };
                });
                return {
                    patch: { status: 'draft', lines, total: sumTotal(lines), ...(() => { const ch = rescaleCharges(objs(d.charges) as unknown as Charge[], sumTotal(lines)).map((c, i) => ({ ...objs(d.charges)[i], ...c })); return { charges: ch, chargesTotal: chargesTotal(ch), grandTotal: round(sumTotal(lines) + chargesTotal(ch)) }; })(), validUntil, rqRev: (Number(d.rqRev) || 1) + 1, suspendReason: '', returnReason: '' },
                    event: 'revised',
                    note: `${reason}${notes.length ? `. ${notes.join('; ')}` : ''}`.slice(0, 380),
                    label: 'Requisition revised: the requester must confirm it again',
                };
            });
        }),
    ],

    // Draft orders of mine a confirmed requisition can be consolidated into.
    'POST /api/org/procurement/requisitions/targets': [
        orgRoute('org.procurement.requisitions.targets', 'PRC.po.manage', async (ctx) => {
            const doc = await loadReq(ctx, str(ctx.body.id));
            const rq = doc.data;
            if (str(rq.status) !== 'confirmed') throw new HttpError(409, 'Only a confirmed requisition can be turned into an order.');
            const scope = await deskScope(ctx);
            const keys = scopeKeysOf(objs(rq.lines));
            const all = await listDocs(ordersPath(ctx.orgId));
            const newest = new Map<string, number>();
            for (const p of all) newest.set(baseOf(p.id), Math.max(newest.get(baseOf(p.id)) ?? 0, verOf(p.id)));
            const items = all
                .filter((p) => editable(p.data) && ownerOf(p.data) === ctx.uid && verOf(p.id) === newest.get(baseOf(p.id)) && !str(p.data.amendOf) && covers(scope, scopeLinesOf(p.data)) && matches(p.data, rq, keys))
                .map((p) => ({ id: p.id, number: str(p.data.number) || p.id, lines: objs(p.data.lines).length, total: Number(p.data.total) || 0, currency: str(p.data.currency), createdByName: str(p.data.createdByName), status: str(p.data.status), spec: specOf(p.data).map((x) => [str(x.categoryName), str(x.subcategoryName)].filter(Boolean).join(' › ')).join(', ') }));
            return { items };
        }),
    ],

    // ===== Orders =====

    'POST /api/org/procurement/orders/options': [
        orgRoute('org.procurement.orders.options', null, async (ctx) => {
            requireProcurement(ctx);
            const s = await orderSettings(ctx.orgId);
            const fin = await getDoc(financePath(ctx.orgId));
            return {
                currency: str(ctx.org.data.currencyCode),
                autoSend: s.autoSend,
                consolidationWindowDays: s.consolidationWindowDays,
                quoteValidityDays: s.quoteValidityDays,
                askPriceDays: s.askPriceDays,
                emailReady: can(ctx, 'PRC.setup.manage') || can(ctx, 'PRC.po.manage') ? await mailerReady() : false,
                payableGlCode: str(fin?.data.payableGlCode),
                can: { manage: can(ctx, 'PRC.po.manage'), approve: can(ctx, 'PRC.po.approve'), receive: can(ctx, 'PRC.po.receive'), settings: can(ctx, 'PRC.setup.manage'), reassign: can(ctx, 'PRC.po.reassign'), journals: can(ctx, 'PRC.journal.view') },
            };
        }),
    ],

    'POST /api/org/procurement/orders/settings': [
        orgRoute('org.procurement.orders.settings', 'PRC.setup.manage', async (ctx) => {
            requireProcurement(ctx);
            const reason = reasonOf(ctx.body);
            const cur = await orderSettings(ctx.orgId);
            const autoSend = ctx.body.autoSend === undefined ? cur.autoSend : ctx.body.autoSend;
            if (typeof autoSend !== 'boolean') throw new HttpError(400, 'Choose on or off.');
            const windowDays = ctx.body.consolidationWindowDays === undefined ? cur.consolidationWindowDays : Number(ctx.body.consolidationWindowDays);
            if (!Number.isInteger(windowDays) || windowDays < 0 || windowDays > 90) throw new HttpError(400, 'The consolidation window is a whole number of days from 0 (off) to 90.');
            if (autoSend && !cur.autoSend && !(await mailerReady())) throw new HttpError(409, 'Automatic email needs an email service. Ask the MEMS administrator to connect one first.');
            const whole = (v: unknown, now: number, what: string, max: number) => { if (v === undefined) return now; const x = Number(v); if (!Number.isInteger(x) || x < 0 || x > max) throw new HttpError(400, `${what}: enter whole days from 0 to ${max}.`); return x; };
            const quoteValidityDays = whole(ctx.body.quoteValidityDays, cur.quoteValidityDays, 'Validity asked from suppliers', 365), askPriceDays = whole(ctx.body.askPriceDays, cur.askPriceDays, 'Ask before prices end', 30);
            if (askPriceDays > 0 && !cur.askPriceDays && !(await mailerReady())) throw new HttpError(409, 'Asking suppliers automatically needs an email service. Ask the MEMS administrator to connect one first.');
            if (cur.autoSend === autoSend && cur.consolidationWindowDays === windowDays && cur.quoteValidityDays === quoteValidityDays && cur.askPriceDays === askPriceDays) throw new HttpError(400, 'Nothing has changed.');
            await writeDoc(settingsPath(ctx.orgId), { ...cur.data, autoSend, consolidationWindowDays: windowDays, quoteValidityDays, askPriceDays, version: cur.version + 1, updatedAt: nowIso(), updatedBy: ctx.uid });
            await record(ctx, 'org.procurement.orders.settings', 'Purchase order settings', `Send automatically: ${autoSend ? 'on' : 'off'}; consolidation window: ${windowDays} day(s); validity asked: ${quoteValidityDays} day(s); suppliers asked ${askPriceDays ? `${askPriceDays} day(s) before prices end` : 'by a buyer only'}. Reason: ${reason}`.slice(0, 400));
            return { ok: true };
        }),
    ],

    // Who may see the quotes behind an order and its prices (the cost center owner always sees everything).
    'POST /api/org/procurement/orders/visibility': [
        orgRoute('org.procurement.orders.visibility', null, async (ctx) => {
            requireProcurement(ctx);
            const vis = await visibilityOf(ctx.orgId);
            const canSet = can(ctx, 'PRC.setup.manage');
            if (ctx.body.set !== true) return { ...vis, roles: VIS_ROLES, canSet };
            if (!canSet) throw new HttpError(403, 'You cannot change who sees order details.');
            const reason = reasonOf(ctx.body);
            const pick = (v: unknown) => {
                if (!Array.isArray(v)) throw new HttpError(400, 'Choose who can see.');
                const out = Array.from(new Set((v as unknown[]).map(str)));
                if (out.some((x) => !VIS_ROLES.includes(x))) throw new HttpError(400, 'Unknown audience.');
                return out;
            };
            const next = { quotes: pick(ctx.body.quotes), prices: pick(ctx.body.prices) };
            if (!next.quotes.includes('owner') || !next.prices.includes('owner')) throw new HttpError(400, 'The person responsible for the order must always see its quotes and prices.');
            await writeDoc(visibilityPath(ctx.orgId), { ...next, updatedAt: nowIso(), updatedBy: ctx.uid });
            await record(ctx, 'org.procurement.orders.visibility', 'Order visibility', `Quotes: ${next.quotes.join(', ')}. Prices: ${next.prices.join(', ')}. Reason: ${reason}`.slice(0, 400));
            return { ok: true };
        }),
    ],

    'POST /api/org/procurement/orders/list': [
        orgRoute('org.procurement.orders.list', null, async (ctx) => {
            requireProcurement(ctx);
            const [scope, units, vis, all] = await Promise.all([poScope(ctx), unitsOf(ctx.orgId), visibilityOf(ctx.orgId), listDocs(ordersPath(ctx.orgId))]);
            const owned = ownedCostCenters(units, ctx.me);
            const newest = new Map<string, number>();
            for (const p of all) newest.set(baseOf(p.id), Math.max(newest.get(baseOf(p.id)) ?? 0, verOf(p.id)));
            const withAcc = (await withKinds(ctx.orgId, all)).map((p) => ({ p, acc: accessFlags(ctx, p.data, scope, owned) })).filter((x) => x.acc.any);
            const showAll = ctx.body.versions === true;
            const docs = withAcc.filter((x) => showAll || !['superseded', 'returned'].includes(str(x.p.data.status)) || verOf(x.p.id) === newest.get(baseOf(x.p.id)));
            const views: Record<string, typeof docs> = {
                approvals: docs.filter((x) => approverCheck(ctx, x.p.data).ok),
                mine: docs.filter((x) => x.acc.owner),
                draft: docs.filter((x) => ['draft', 'validated'].includes(str(x.p.data.status))),
                inapproval: docs.filter((x) => str(x.p.data.status) === 'pending_approval'),
                cancellations: docs.filter(x=>['open','sent'].includes(str(x.p.data.status))&&!!o(x.p.data.maintenanceCancellationRequest).at),
                open: docs.filter((x) => DELIVERING.includes(str(x.p.data.status))),
                acknowledged: docs.filter((x) => !!str(o(x.p.data.ack).at)),
                unacknowledged: docs.filter((x) => ['sent', 'partial'].includes(str(x.p.data.status)) && !str(o(x.p.data.ack).at)),
                expired: docs.filter((x) => isExpired(x.p.data)),
                all: docs,
            };
            const view = str(ctx.body.view) || 'all';
            if (!(view in views)) throw new HttpError(400, 'Choose a view.');
            return {
                rows: views[view].sort((a, b) => b.p.id.localeCompare(a.p.id)).slice(0, 2000).map((x) => poRow(x.p.data, x.p.id, ctx, x.acc, sees(ctx, x.acc, vis, 'prices'))),
                counts: Object.fromEntries(Object.entries(views).map(([k, x]) => [k, x.length])),
            };
        }),
    ],

    'POST /api/org/procurement/orders/get': [
        orgRoute('org.procurement.orders.get', null, async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const d = doc.data;
            const acc = doc.acc;
            const mine = acc.owner;
            const status = str(d.status);
            const ap = approverCheck(ctx, d);
            const val = o(d.validation);
            const valid = status === 'validated' && Number(val.rev) === (Number(d.rev) || 0) && Number(val.fails) === 0;
            const deliveries = objs(d.deliveries);
            const [s, vis, versions, fin] = await Promise.all([orderSettings(ctx.orgId), visibilityOf(ctx.orgId), versionsOf(ctx.orgId, baseOf(doc.id)), getDoc(financePath(ctx.orgId))]);
            const orgCurrency = str(ctx.org.data.currencyCode);
            const rates = await ratesOf(orgCurrency);
            const latest = rates.rate(str(d.currency));
            const priceOk = sees(ctx, acc, vis, 'prices');
            const quotesOk = sees(ctx, acc, vis, 'quotes');
            // Lines bought under a purchase agreement carry its number (and whether the price is above the agreed one).
            const linker = agreementLinker(await loadLinkData(ctx.orgId, str(d.vendorId)), rates.rate);
            const orderDay = orderDateOf(d);
            const ruleOf = await lineRules(ctx.orgId, objs(d.lines));
            const lines = objs(d.lines).map((l) => {
                const ag = linker(d, l, orderDay);
                const r = ruleOf(l);
                const x: Obj = { ...l, outstanding: outstanding(l), rule: { partial: r.partial, whole: r.whole, receive: r.receive, why: r.why }, agreementId: ag?.id ?? '', agreementNumber: ag?.number ?? '', agreedPrice: priceOk ? ag?.agreedPrice ?? null : null, agreedCurrency: ag?.agreedCurrency ?? '', aboveAgreed: priceOk && ag?.aboveAgreed === true };
                if (!priceOk) for (const k of ['unitPrice', 'discountPct', 'netUnitPrice', 'total', 'quotePrice', 'budget']) delete x[k];
                return x;
            });
            const poType = str(d.poType) || poTypeOf(objs(d.lines));
            const newerInForce = versions.some((p) => verOf(p.id) > verOf(doc.id) && inForce(str(p.data.status)));
            const locked = versions.some((p) => p.id !== doc.id && str(p.data.status) === 'pending_approval');
            const mgr = can(ctx, 'PRC.po.manage') && acc.owner;
            const ack = o(d.ack);
            const myOwn = ownedCostCenters(await unitsOf(ctx.orgId), ctx.me);
            const { orderMoney, projectsIn } = await import('./prjFunds');
            return {
                projectMoney: priceOk && projectsIn(d).length ? await orderMoney(ctx.orgId, orgCurrency, doc.id, d).catch((e) => { console.error('Project money of the order not read', doc.id, e); return []; }) : [],
                ...poRow((await withKinds(ctx.orgId, [doc]))[0].data, doc.id, ctx, acc, priceOk),
                vendorId: str(d.vendorId),
                vendorEmail: str(d.vendorEmail),
                paymentTermsLabel: str(d.paymentTermsLabel),
                contractRef: str(d.contractRef),
                notes: str(d.notes),
                fxRate: priceOk ? Number(d.fxRate) || null : null,
                fxAsOf: str(d.fxAsOf),
                latestRate: priceOk ? latest : null,
                latestBase: priceOk && latest ? round((Number(d.total) || 0) * latest) : null,
                ratesAsOf: rates.asOf,
                orgCurrency,
                rev: Number(d.rev) || 0,
                ownerUid: ownerOf(d),
                amendOf: str(d.amendOf),
                emergencyId: str(o(d.emergency).id),
                servicePlan: str(o(d.servicePlan).termsId) ? { kind: str(o(d.servicePlan).kind), termsId: str(o(d.servicePlan).termsId), termsTitle: str(o(d.servicePlan).termsTitle), start: str(o(d.servicePlan).start), end: str(o(d.servicePlan).end), entry: str(o(d.servicePlan).entry), terms: priceOk ? o(o(d.servicePlan).terms) : null } : null,
                amendReason: str(d.amendReason),
                changes: str(d.amendOf) && priceOk ? versionDiff(versions.find((p) => p.id === str(d.amendOf))?.data ?? d, d, str(d.currency)) : [],
                supplierQuery: str(o(d.supplierQuery).at) ? { at: str(o(d.supplierQuery).at), byName: str(o(d.supplierQuery).byName), note: str(o(d.supplierQuery).note) } : null,
                versionUnconfirmed: versionUnconfirmed(d),
                supplierHas: Number(d.supplierHas) || 0,
                prevId: str(d.prevId),
                payableReady: !!str(fin?.data.payableGlCode),
                lines,
                requisitions: Array.from(new Set(objs(d.lines).map((l) => str(l.requisitionId)))).filter(Boolean),
                versions: versions.map((p) => ({ id: p.id, ver: verOf(p.id), status: str(p.data.status), statusLabel: PO_STATUS[str(p.data.status)] ?? str(p.data.status), createdAt: str(p.data.createdAt), approvedAt: str(p.data.approvedAt), reason: str(p.data.amendReason) || str(p.data.returnReason), current: p.id === doc.id })),
                validation: { at: str(val.at), byName: str(val.byName), rev: Number(val.rev) || 0, current: Number(val.rev) === (Number(d.rev) || 0), fails: Number(val.fails) || 0, warns: Number(val.warns) || 0, checks: objs(val.checks), ackReason: str(val.ackReason) },
                approval: { amount: priceOk ? Number(o(d.approval).amount) || 0 : 0, steps: steps(d), declarations: objs(d.interestConflicts), startedAt: str(o(d.approval).startedAt), authorityVersion: Number(o(d.approval).authorityVersion) || 0 },
                approveWhy: ap.why,
                deliveries: deliveries.map((x) => ({ id: str(x.id), recNo: str(x.recNo) || str(x.id), status: str(x.status) || 'posted', inspection: { id: str(o(x.inspection).id), status: str(o(x.inspection).status), refused: objs(o(x.inspection).rejected).length }, kind: str(x.kind) || 'goods', via: str(x.via) || 'procurement', journals: Array.isArray(x.journals) ? x.journals.map(String) : [], financeNote: str(x.financeNote), at: str(x.at), date: str(x.date), ref: str(x.ref), byName: str(x.byName), note: str(x.note), lines: objs(x.lines).map((y) => ({ no: Number(y.no), qty: Number(y.qty) || 0, reversedQty: Number(y.reversedQty) || 0 })), posted: objs(x.posted).map((y) => ({ no: Number(y.no), costCenterId: str(y.costCenterId), glCode: str(y.glCode), warehouse: y.warehouse === true, type: str(y.type), leId: str(y.leId) })), files: objs(x.files).map((f) => ({ id: str(f.id), kind: str(f.kind), name: str(f.name) })), invoiceId: str(x.invoiceId), realigned: Array.isArray(x.realigned) ? x.realigned.map(String) : [], postingReason: str(x.postingReason) })),
                charges: priceOk ? liveCharges(d) : [],
                chargesTotal: priceOk ? chargesTotal(liveCharges(d)) : null,
                grandTotal: priceOk ? round((Number(d.total) || 0) + chargesTotal(liveCharges(d))) : null,
                grossGoods: priceOk ? Number(d.grossGoods) || null : null,
                invoiceStatus: str(d.invoiceStatus) || 'none',
                ap: await (await import('./accountsPayable')).apSummaryForPo(ctx, doc.id, priceOk),
                invoiceTolerancePct: (await getAuthority(ctx.orgId)).controls.matchTolerancePct,
                receipts: objs(d.receipts).map((r) => ({ id: str(r.id), status: str(r.status), periodFrom: str(r.periodFrom), periodTo: str(r.periodTo), renderedByName: str(r.renderedByName), renderedAt: str(r.renderedAt), invoiceNo: str(r.invoiceNo), invoiceAmount: Number(r.invoiceAmount) || 0, amount: Number(r.amount) || 0, journalId: str(r.journalId), lines: objs(r.lines), files: objs(r.files).map((f) => ({ id: str(f.id), kind: str(f.kind), name: str(f.name) })), decidedByName: str(r.decidedByName), decidedAt: str(r.decidedAt), decisionNote: str(r.decisionNote), mine: str(r.renderedBy) === ctx.uid })),
                ack: { at: str(ack.at), byName: str(ack.byName), ref: str(ack.ref), date: str(ack.date), note: str(ack.note), fileName: str(ack.fileName), fileId: str(ack.fileId), source: str(ack.source) },
                history: objs(d.history).map((h) => ({ at: str(h.at), byName: str(h.byName), action: str(h.action), note: str(h.note), from: str(h.from), to: str(h.to) })),
                returnReason: str(d.returnReason),
                rejectReason: str(d.rejectReason),
                sendError: str(d.sendError),
                sentMethod: str(d.sentMethod),
                sentByName: str(d.sentByName),
                autoSend: s.autoSend,
                emailReady: can(ctx, 'PRC.po.manage') ? await mailerReady() : false,
                seesQuotes: quotesOk,
                spec: specOf(d).length ? { scopes: specOf(d), byName: str(o(d.spec).byName), at: str(o(d.spec).at) } : null,
                seesPrices: priceOk,
                ownsCostCenter: acc.ccOwner,
                myCostCenters: Array.from(myOwn),
                can: {
                    edit: mgr && editable(d),
                    validate: mgr && editable(d) && objs(d.lines).length > 0,
                    confirm: mgr && valid && !isExpired(d),
                    reopen: mgr && status === 'validated',
                    approve: ap.ok,
                    send: mgr && !o(d.maintenanceCancellationRequest).at && (status === 'open' || (status === 'partial' && !!str(d.amendOf) && !str(d.sentAt))),
                    receive: can(ctx, 'PRC.po.receive') && DELIVERING.includes(status) && poType !== 'service' && !locked && mayReceive(ctx, d),
                    cancel: (mgr && ['draft', 'validated', 'rejected'].includes(status)) || (can(ctx, 'PRC.po.approve') && ['open', 'sent'].includes(status) && !deliveries.length && !acc.owner && !newerInForce),
                    amend: mgr && ['open', 'sent', 'partial'].includes(status) && !newerInForce && !objs(d.receipts).some((r) => str(r.status) === 'submitted'),
                    reassign: (acc.owner || can(ctx, 'PRC.po.reassign')) && inForce(status) && !newerInForce,
                    acknowledge: acc.owner && can(ctx, 'PRC.po.manage') && ['sent', 'partial'].includes(status) && !str(ack.at),
                    renderService: (poType === 'service' || poType === 'mixed') && DELIVERING.includes(status) && acc.requester && !locked,
                    acceptService: (poType === 'service' || poType === 'mixed') && DELIVERING.includes(status) && acc.ccOwner && can(ctx, 'PRC.service.accept') && !locked,
                    budget: mgr && editable(d) && val.budgetGap === true,
                    advance: can(ctx, 'PRC.advance.request') && ['open', 'sent'].includes(status) && !str(o(d.emergency).id),
                    returnGoods: can(ctx, 'PRC.return.request') && poType !== 'service' && deliveries.some((x) => str(x.status) !== 'reversed'),
                    milestones: mgr && editable(d) && poType === 'service' && !str(o(d.servicePlan).termsId),
                    servicePlan: mgr && ['draft', 'validated'].includes(status) && poType === 'service',
                },
                mine: acc.owner,
            };
        }),
    ],

    // A confirmed requisition becomes a new order (PO + 8 digits, version V1), or is consolidated into a matching draft order of mine.
    'POST /api/org/procurement/orders/create': [
        orgRoute('org.procurement.orders.create', 'PRC.po.manage', async (ctx) => {
            requireProcurement(ctx);
            const rqId = str(ctx.body.requisitionId);
            const rqDoc = await loadReq(ctx, rqId);
            const mode = str(ctx.body.mode);
            if (!['new', 'consolidate'].includes(mode)) throw new HttpError(400, 'Choose a new order or an existing order.');
            if (str(rqDoc.data.status) !== 'confirmed') throw new HttpError(409, 'Only a requisition confirmed by its requester can be turned into an order.');
            // Mandatory: the buyer verifies the cost center and GL account of every line the order takes over.
            if (ctx.body.postingVerified !== true) throw new HttpError(400, 'Verify the cost center and GL account of every line before creating the order.');
            const verify = verificationProblems(objs(rqDoc.data.lines).map((l, i) => ({ key: String(i + 1), costCenterId: str(l.costCenterId), glCode: str(l.glCode) })), ctx.body.posting);
            if (verify.length) throw new HttpError(409, verify.join(' '));
            if (str(rqDoc.data.validUntil) && str(rqDoc.data.validUntil) < today()) throw new HttpError(409, `The quote expired on ${str(rqDoc.data.validUntil)}. Suspend the requisition and revise it with a current price first.`);
            const vendor = await getDoc(`${vendorsPath(ctx.orgId)}/${str(rqDoc.data.vendorId)}`);
            if (!vendor || str(vendor.data.status) !== 'approved') throw new HttpError(409, 'The vendor is not an approved vendor.');
            await needClear(ctx.orgId, vendor);

            let bypassNote = '';
            const attach = async (poId: string, build: (rq: Obj) => Obj) =>
                lock(ctx, rqId, async () => {
                    const fresh = await getDoc(`${reqsPath(ctx.orgId)}/${rqId}`);
                    if (!fresh || str(fresh.data.status) !== 'confirmed') throw new HttpError(409, 'This requisition has already been turned into an order.');
                    const out = build(fresh.data);
                    const at = nowIso();
                    await writeDoc(`${reqsPath(ctx.orgId)}/${rqId}`, {
                        ...fresh.data,
                        status: 'converted',
                        orderId: baseOf(poId),
                        orderNumber: baseOf(poId),
                        updatedAt: at,
                        version: (Number(fresh.data.version) || 1) + 1,
                        history: [...objs(fresh.data.history), { at, by: ctx.uid, byName: nameOfUser(ctx.me), action: mode === 'new' ? 'turned into a new order' : 'consolidated into an existing order', note: poId, from: 'confirmed', to: 'converted' }],
                    });
                    return out;
                });

            if (mode === 'new') {
                // Aim to consolidate: a separate order while a matching draft order exists needs a written reason.
                const keys = scopeKeysOf(objs(rqDoc.data.lines));
                const scopeNow = await deskScope(ctx);
                const all = await listDocs(ordersPath(ctx.orgId));
                const newestV = new Map<string, number>();
                for (const p of all) newestV.set(baseOf(p.id), Math.max(newestV.get(baseOf(p.id)) ?? 0, verOf(p.id)));
                const open = all.filter((p) => editable(p.data) && ownerOf(p.data) === ctx.uid && verOf(p.id) === newestV.get(baseOf(p.id)) && !str(p.data.amendOf) && covers(scopeNow, scopeLinesOf(p.data)) && matches(p.data, rqDoc.data, keys));
                const separate = cleanText(ctx.body.separateReason).slice(0, 400);
                if (open.length && separate.length < 20) throw new HttpError(409, `${open.map((p) => str(p.data.number) || p.id).join(', ')} already fit${open.length === 1 ? 's' : ''} this requisition. Add it there, or give the reason for a separate order (at least 20 characters).`);
                if (open.length) bypassNote = `Separate order although ${open.map((p) => p.id).join(', ')} fit: ${separate}`;
                const n = await nextOrgCounter(ctx.orgId, 'orderSeq');
                if (n > 99_999_999) throw new HttpError(500, 'The order number range is exhausted.');
                const base = `PO${String(n).padStart(8, '0')}`;
                const id = `${base}-V1`;
                const at = nowIso();
                const data = await attach(id, (rq) => {
                    const lines = poLinesFrom(rq, rqId, 10);
                    return {
                        number: id,
                        baseNumber: base,
                        ver: 1,
                        poType: str(rq.poType) || poTypeOf(lines),
                        status: 'draft',
                        vendorId: str(rq.vendorId),
                        vendorName: str(rq.vendorName),
                        vendorEmail: str(o(vendor.data.contact).email),
                        currency: str(rq.currency),
                        paymentTermsCode: str(rq.paymentTermsCode),
                        paymentTermsLabel: str(rq.paymentTermsLabel),
                        groupKey: str(rq.groupKey),
                        groupLabel: str(rq.groupLabel),
                        contractRef: str(o(rq.agreement).ref),
                        ...(isObj(rq.agreement) ? { agreement: rq.agreement } : {}),
                        notes: isObj(rq.agreement) ? `The scope agreement ${str(o(rq.agreement).ref)} is part of this order. It was signed line by line by ${str(o(o(rq.agreement).buyer).name)} on ${str(o(o(rq.agreement).buyer).at).slice(0, 10)} and by ${str(o(o(rq.agreement).supplier).name)} on ${str(o(o(rq.agreement).supplier).at).slice(0, 10)}.` : '',
                        lines,
                        total: sumTotal(lines),
                        charges: chargesFromRq(rq, rqId),
                        baseTotal: 0,
                        rev: 1,
                        deliveries: [],
                        deliverySeq: 0,
                        ...testMark(ctx, true, rq),
                        requesterUids: [str(rq.requesterUid)],
                        ownerUid: ctx.uid,
                        ownerName: nameOfUser(ctx.me),
                        createdBy: ctx.uid,
                        createdByName: nameOfUser(ctx.me),
                        createdAt: at,
                        originAt: at,
                        updatedAt: at,
                        version: 1,
                        history: [{ at, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'created', note: `${id} from ${rqId}, ${lines.length} line(s)`, from: '', to: 'draft' }],
                    };
                });
                if (!(await writeDoc(`${ordersPath(ctx.orgId)}/${id}`, data, { exists: false }))) throw new HttpError(409, 'That order number is already in use. Please try again.');
                await record(ctx, 'org.procurement.order.create', id, `From ${rqId}${bypassNote ? `. ${bypassNote}` : ''}`.slice(0, 400));
                return { ok: true, id };
            }

            const targetId = str(ctx.body.orderId);
            if (!PO_ID.test(targetId)) throw new HttpError(404, 'Purchase order not found.');
            await lock(ctx, targetId, async () => {
                const target = await getDoc(`${ordersPath(ctx.orgId)}/${targetId}`);
                const scope = await deskScope(ctx);
                if (!target || !covers(scope, scopeLinesOf(target.data))) throw new HttpError(404, 'Purchase order not found.');
                needOwner(ctx, target.data);
                if (str(target.data.amendOf)) throw new HttpError(409, 'An amendment cannot take lines from other requisitions.');
                if (!editable(target.data)) throw new HttpError(409, 'Only a draft or validated order can take more lines.');
                if (!matches(target.data, rqDoc.data, scopeKeysOf(objs(rqDoc.data.lines)))) throw new HttpError(409, 'This requisition does not match that order: it needs the same kind of purchase, vendor, currency, payment terms, buyer group and the one category the order holds (materials, services or assets of a single category).');
                const cur = objs(target.data.lines);
                if (cur.length + objs(rqDoc.data.lines).length > MAX_LINES) throw new HttpError(400, `An order can have up to ${MAX_LINES} lines.`);
                const next = await attach(targetId, (rq) => {
                    const lastNo = cur.reduce((m, l) => Math.max(m, Number(l.no) || 0), 0);
                    const added = poLinesFrom(rq, rqId, lastNo + 10);
                    const lines = [...cur, ...added];
                    const at = nowIso();
                    const uids = Array.from(new Set([...requesterIds(target.data), str(rq.requesterUid)]));
                    // The first requisition in an order opened with a specification sets its payment terms and buyer group.
                    const adopt = cur.length ? {} : { paymentTermsCode: str(rq.paymentTermsCode), paymentTermsLabel: str(rq.paymentTermsLabel), groupKey: str(rq.groupKey), groupLabel: str(rq.groupLabel), poType: str(rq.poType) || str(target.data.poType) };
                    return {
                        ...target.data,
                        ...adopt,
                        lines,
                        charges: [...liveCharges(target.data), ...chargesFromRq(rq, rqId)],
                        total: sumTotal(lines),
                        baseTotal: 0,
                        status: 'draft',
                        validation: null,
                        rev: (Number(target.data.rev) || 1) + 1,
                        requesterUids: uids,
                        updatedAt: at,
                        version: (Number(target.data.version) || 1) + 1,
                        history: [...objs(target.data.history), { at, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'requisition consolidated', note: `${rqId}: ${added.length} line(s) added`, from: str(target.data.status), to: 'draft' }],
                    };
                });
                await writeDoc(`${ordersPath(ctx.orgId)}/${targetId}`, next);
            });
            await record(ctx, 'org.procurement.order.consolidate', targetId, `Added ${rqId}`);
            return { ok: true, id: targetId };
        }),
    ],

    // ===== Orders opened with a specification, and consolidation =====

    // Approved vendors with the categories and subcategories they are registered for, to open an order with a specification.
    'POST /api/org/procurement/orders/spec-options': [
        orgRoute('org.procurement.orders.spec_options', 'PRC.po.manage', async (ctx) => {
            requireProcurement(ctx);
            const [vendors, scope, currencyMaster] = await Promise.all([listDocs(vendorsPath(ctx.orgId)), deskScope(ctx), getDoc('reference/currencies')]);
            const currencies = objs(currencyMaster?.data.items)
                .filter((c) => c.enabled !== false && /^[A-Z]{3}$/.test(str(c.code)))
                .map((c) => ({ code: str(c.code), name: str(c.name) || str(c.currencyName) || str(c.code) }))
                .sort((a, b) => a.code.localeCompare(b.code));
            const localCurrency = str(ctx.org.data.currencyCode).toUpperCase();
            if (localCurrency && !currencies.some((c) => c.code === localCurrency)) currencies.unshift({ code: localCurrency, name: localCurrency });
            const mine = (x: Obj) => scope.all || (str(x.subcategoryCode) ? scope.keys.has(lineKeyOf({ type: str(x.kind), categoryCode: str(x.categoryCode), subcategoryCode: str(x.subcategoryCode) })) : [...scope.keys].some((k) => k.startsWith(`${str(x.kind)}|${str(x.categoryCode)}|`)));
            return {
                currency: localCurrency,
                currencies,
                vendors: vendors
                    .filter((v) => str(v.data.status) === 'approved')
                    .map((v) => ({ id: v.id, number: str(v.data.number) || v.id, name: str(v.data.legalName), currency: str(v.data.currencyCode) || str(v.data.currency) || str(ctx.org.data.currencyCode), scopes: objs(v.data.scopes).filter(mine).map((x) => ({ kind: str(x.kind), categoryCode: str(x.categoryCode), categoryName: str(x.categoryName), subcategoryCode: str(x.subcategoryCode), subcategoryName: str(x.subcategoryName) })) }))
                    .filter((v) => v.scopes.length)
                    .sort((a, b) => a.name.localeCompare(b.name)),
            };
        }),
    ],

    'POST /api/org/procurement/orders/create-spec': [
        orgRoute('org.procurement.orders.create_spec', 'PRC.po.manage', async (ctx) => {
            requireProcurement(ctx);
            const vendorId = str(ctx.body.vendorId);
            if (!/^[A-Za-z0-9_-]{1,40}$/.test(vendorId)) throw new HttpError(400, 'Choose the vendor.');
            const kind = str(ctx.body.poType);
            if (!TYPE_LABEL[kind] || kind === 'mixed') throw new HttpError(400, 'Choose materials, services or assets.');
            const currency = str(ctx.body.currency).toUpperCase();
            if (!/^[A-Z]{3}$/.test(currency)) throw new HttpError(400, 'Choose the currency.');
            const currencyMaster = await getDoc('reference/currencies');
            const enabledCurrencies = objs(currencyMaster?.data.items).filter((c) => c.enabled !== false).map((c) => str(c.code));
            if (currency !== str(ctx.org.data.currencyCode).toUpperCase() && !enabledCurrencies.includes(currency)) throw new HttpError(400, 'Choose an enabled currency from the currency master.');
            const picked = objs(ctx.body.scopes);
            if (!picked.length || picked.length > 30) throw new HttpError(400, 'Choose 1 to 30 categories or subcategories.');
            const [vendor, scope] = await Promise.all([getDoc(`${vendorsPath(ctx.orgId)}/${vendorId}`), deskScope(ctx)]);
            if (!vendor || str(vendor.data.status) !== 'approved') throw new HttpError(409, 'Choose an approved vendor.');
            await needClear(ctx.orgId, vendor);
            await needConduct(ctx.orgId, vendor);
            if (ctx.testMode !== true) needRealSupplier(null, vendor.data);
            const registered = objs(vendor.data.scopes);
            const scopes = picked.map((p) => {
                const hit = registered.find((x) => str(x.kind) === str(p.kind) && str(x.categoryCode) === str(p.categoryCode) && str(x.subcategoryCode) === str(p.subcategoryCode));
                if (!hit) throw new HttpError(400, `${str(vendor.data.legalName)} is not registered for one of the categories chosen.`);
                if (str(hit.kind) !== kind) throw new HttpError(400, `An order is entirely ${TYPE_LABEL[kind].toLowerCase()}: choose only ${TYPE_LABEL[kind].toLowerCase()} categories.`);
                return { kind: str(hit.kind), categoryCode: str(hit.categoryCode), categoryName: str(hit.categoryName), subcategoryCode: str(hit.subcategoryCode), subcategoryName: str(hit.subcategoryName) };
            });
            if (new Set(scopes.map((x) => x.categoryCode)).size > 1) throw new HttpError(400, 'An order holds one category: choose subcategories of a single category.');
            const pseudo = { spec: { scopes } };
            if (!covers(scope, scopeLinesOf(pseudo))) throw new HttpError(403, 'These categories are outside your buyer groups.');
            const notes = oneLine(ctx.body.notes, 400);
            const n = await nextOrgCounter(ctx.orgId, 'orderSeq');
            if (n > 99_999_999) throw new HttpError(500, 'The order number range is exhausted.');
            const base = `PO${String(n).padStart(8, '0')}`;
            const id = `${base}-V1`;
            const at = nowIso();
            const byName = nameOfUser(ctx.me);
            const label = scopes.map((x) => [x.categoryName, x.subcategoryName || 'all subcategories'].join(' › ')).join(', ');
            const data = {
                number: id,
                baseNumber: base,
                ver: 1,
                poType: kind,
                status: 'draft',
                vendorId,
                vendorName: str(vendor.data.legalName),
                vendorEmail: str(o(vendor.data.contact).email),
                currency,
                paymentTermsCode: '',
                paymentTermsLabel: '',
                groupKey: '',
                groupLabel: '',
                contractRef: '',
                notes,
                spec: { scopes, by: ctx.uid, byName, at },
                lines: [],
                total: 0,
                baseTotal: 0,
                rev: 1,
                deliveries: [],
                deliverySeq: 0,
                ...testMark(ctx, true),
                requesterUids: [],
                ownerUid: ctx.uid,
                ownerName: byName,
                createdBy: ctx.uid,
                createdByName: byName,
                createdAt: at,
                originAt: at,
                updatedAt: at,
                version: 1,
                history: [{ at, by: ctx.uid, byName, action: 'created with a specification', note: `${str(vendor.data.legalName)}, ${TYPE_LABEL[kind]}, ${currency}: ${label}`.slice(0, 380), from: '', to: 'draft' }],
            };
            if (!(await writeDoc(`${ordersPath(ctx.orgId)}/${id}`, data, { exists: false }))) throw new HttpError(409, 'That order number is already in use. Please try again.');
            await record(ctx, 'org.procurement.order.create_spec', id, `${str(vendor.data.legalName)}, ${TYPE_LABEL[kind]}, ${currency}: ${label}`.slice(0, 400));
            return { ok: true, id };
        }),
    ],

    // What fits this order now, what is on its way, and whether there is still time to wait for it.
    'POST /api/org/procurement/orders/consolidation': [
        orgRoute('org.procurement.orders.consolidation', 'PRC.po.view', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const d = doc.data;
            const settings = await orderSettings(ctx.orgId);
            const window = consolidationWindow(objs(d.lines), settings.consolidationWindowDays);
            const cand = editable(d) ? await consolidationCandidates(ctx, d, doc.id) : { ready: [], pipeline: [] };
            return { window, ready: cand.ready, pipeline: cand.pipeline, canAttach: editable(d) && ownerOf(d) === ctx.uid && can(ctx, 'PRC.po.manage') && !str(d.amendOf), spec: specOf(d) };
        }),
    ],

    'POST /api/org/procurement/orders/update': [
        orgRoute('org.procurement.orders.update', 'PRC.po.manage', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const contractRef = oneLine(ctx.body.contractRef, 60);
            const notes = cleanText(ctx.body.notes).slice(0, 600);
            return mutate(ctx, 'po', doc.id, 'update', async (d) => {
                needOwner(ctx, d);
                if (!editable(d)) throw new HttpError(409, 'A submitted order cannot be changed. Ask an approver to return it, or wait for the decision.');
                return { patch: { contractRef, notes, status: 'draft', validation: null, rev: (Number(d.rev) || 1) + 1 }, event: 'edited', note: contractRef ? `Contract ${contractRef}` : '', label: 'Order details changed. Validate it again' };
            });
        }),
    ],

    // Quantity, date required and (with a reason) price of lines of a draft order. Every change is logged and the validation lapses.
    'POST /api/org/procurement/orders/lines/edit': [
        orgRoute('org.procurement.orders.lines.edit', 'PRC.po.manage', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const given = objs(ctx.body.lines);
            if (!given.length) throw new HttpError(400, 'Nothing to change.');
            const reason = reasonOf(ctx.body);
            return mutate(ctx, 'po', doc.id, 'lines.edit', async (d) => {
                needOwner(ctx, d);
                if (!editable(d)) throw new HttpError(409, 'A submitted order cannot be changed.');
                const notes: string[] = [];
                const lines = objs(d.lines).map((l) => {
                    const g = given.find((x) => Number(x.no) === Number(l.no));
                    if (!g) return l;
                    const x: Obj = { ...l };
                    if (g.quantity !== undefined) {
                        const q = Number(g.quantity);
                        if (!(q > 0) || q > (Number(l.reqQuantity) || Number(l.quantity)) + 1e-9) throw new HttpError(400, `Line ${Number(l.no)}: the quantity must be above zero and not more than the requisition (${Number(l.reqQuantity) || Number(l.quantity)}).`);
                        if (q < (Number(l.receivedQty) || 0)) throw new HttpError(400, `Line ${Number(l.no)}: ${Number(l.receivedQty)} has already been received.`);
                        if (q !== Number(l.quantity)) notes.push(`line ${Number(l.no)} qty ${Number(l.quantity)}→${q}`);
                        x.quantity = q;
                    }
                    if (g.dateRequired !== undefined) {
                        const dt = str(g.dateRequired);
                        if (dt && !/^\d{4}-\d{2}-\d{2}$/.test(dt)) throw new HttpError(400, `Line ${Number(l.no)}: enter a valid date.`);
                        if (dt !== str(l.dateRequired)) notes.push(`line ${Number(l.no)} date ${str(l.dateRequired) || '-'}→${dt || '-'}`);
                        x.dateRequired = dt;
                    }
                    if (g.netUnitPrice !== undefined) {
                        const p = Number(g.netUnitPrice);
                        if (!(p > 0) || p > 1e12) throw new HttpError(400, `Line ${Number(l.no)}: enter a price above zero.`);
                        if (Math.abs(p - (Number(l.netUnitPrice) || 0)) > 1e-9) {
                            notes.push(`line ${Number(l.no)} price ${fmt(Number(l.netUnitPrice) || 0)}→${fmt(p)}`);
                            x.netUnitPrice = round(p, 4);
                            x.unitPrice = round(p, 4);
                            x.discountPct = 0;
                            x.priceRevised = true;
                            x.priceNote = reason.slice(0, 200);
                        }
                    }
                    x.total = round((Number(x.quantity) || 0) * (Number(x.netUnitPrice) || 0));
                    return x;
                });
                if (!notes.length) throw new HttpError(400, 'Nothing has changed.');
                return { patch: { lines, total: sumTotal(lines), baseTotal: 0, status: 'draft', validation: null, rev: (Number(d.rev) || 1) + 1 }, event: 'lines edited', note: `${reason}. ${notes.join('; ')}`.slice(0, 380), label: 'Lines changed. Validate the order again' };
            });
        }),
    ],

    // Take all lines of one requisition out of a draft order; the requisition goes back to Confirmed.
    'POST /api/org/procurement/orders/lines/drop': [
        orgRoute('org.procurement.orders.lines.drop', 'PRC.po.manage', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const rqId = str(ctx.body.requisitionId);
            const reason = reasonOf(ctx.body);
            let emptied = false;
            const out = await mutate(ctx, 'po', doc.id, 'lines.drop', async (d) => {
                needOwner(ctx, d);
                if (!editable(d)) throw new HttpError(409, 'A submitted order cannot be changed.');
                const gone = objs(d.lines).filter((l) => str(l.requisitionId) === rqId);
                if (!gone.length) throw new HttpError(404, 'That requisition is not in this order.');
                if (gone.some((l) => (Number(l.receivedQty) || 0) > 0)) throw new HttpError(409, 'Something on these lines has already been received.');
                const lines = objs(d.lines).filter((l) => str(l.requisitionId) !== rqId);
                emptied = !lines.length;
                if (emptied) return { patch: { lines: [], total: 0, baseTotal: 0, status: 'cancelled', cancelReason: `All lines removed: ${reason}` }, event: 'cancelled', note: `Last requisition ${rqId} removed: ${reason}`, label: 'Cancelled: no lines left' };
                return { patch: { lines, total: sumTotal(lines), baseTotal: 0, status: 'draft', validation: null, rev: (Number(d.rev) || 1) + 1 }, event: 'requisition removed', note: `${rqId}: ${reason}`, label: `Requisition ${rqId} left the order` };
            });
            if (!str(doc.data.amendOf)) {
                await mutate(ctx, 'req', rqId, 'release', async (r) => {
                    if (str(r.status) !== 'converted' || baseOf(str(r.orderId)) !== baseOf(doc.id)) throw new HttpError(409, 'skip');
                    return { patch: { status: 'confirmed', orderId: '', orderNumber: '' }, event: 'released', note: `${doc.id}: ${reason}`, label: `Released from ${doc.id}` };
                }).catch(() => undefined);
            }
            return out;
        }),
    ],

    // Opens a validated order that has not been submitted, so it can be edited again.
    'POST /api/org/procurement/orders/reopen': [
        orgRoute('org.procurement.orders.reopen', 'PRC.po.manage', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const reason = reasonOf(ctx.body);
            return mutate(ctx, 'po', doc.id, 'reopen', async (d) => {
                needOwner(ctx, d);
                if (str(d.status) !== 'validated') throw new HttpError(409, 'Only a validated order that has not been submitted can be reopened.');
                return { patch: { status: 'draft', validation: null, rev: (Number(d.rev) || 1) + 1 }, event: 'reopened before submission', note: reason, label: 'Reopened for editing' };
            });
        }),
    ],

    // An approved order is changed by a new version (V2, V3...) that goes through validation and approval again.
    'POST /api/org/procurement/orders/amend': [
        orgRoute('org.procurement.orders.amend', 'PRC.po.manage', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const reason = reasonOf(ctx.body, 15);
            let newId = '';
            const out = await mutate(ctx, 'po', doc.id, 'amend', async (d) => {
                needOwner(ctx, d);
                if (str(o(d.emergency).id)) throw new HttpError(409, 'An emergency order is not amended. Raise a normal purchase for anything more.');
                if (!['open', 'sent', 'partial'].includes(str(d.status))) throw new HttpError(409, 'Only an approved order can be amended. A draft is edited directly; a submitted order waits for its decision.');
                if ((await versionsOf(ctx.orgId, baseOf(doc.id))).some((p) => verOf(p.id) > verOf(doc.id) && inForce(str(p.data.status)))) throw new HttpError(409, 'A newer version of this order is already open.');
                if (objs(d.receipts).some((r) => str(r.status) === 'submitted')) throw new HttpError(409, 'A service receipt is waiting for acceptance. Decide it first.');
                if(d.budgetControlled===true||parsePoGatePolicy((await getDoc(PO_GATE_PATH(ctx.orgId)))?.data||null))
                    throw new HttpError(409,'PO amendment in budget pilot requires verified budget/actual transfer integration. It is blocked rather than creating a new version.');
                newId = await forkVersion(ctx, d, doc.id, 'amend', reason);
                return { patch: { nextVersion: newId }, event: 'amendment started', note: `${newId}: ${reason}`, label: `Amendment ${newId} started` };
            });
            return { ...out, id: newId };
        }),
    ],

    // Hands an order over to someone else: the owner, or a person holding the reassign right when the owner is away.
    'POST /api/org/procurement/orders/owners': [
        orgRoute('org.procurement.orders.owners', null, async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            if (!isOwner(ctx, doc.data) && !can(ctx, 'PRC.po.reassign')) throw new HttpError(403, 'You cannot reassign this order.');
            const users = await orgUsers(ctx.orgId);
            const out: Obj[] = [];
            for (const u of users) {
                if (str(u.data.status) === 'disabled' || u.id === ownerOf(doc.data)) continue;
                if (await userHolds(ctx.orgId, u, 'PRC.po.manage')) out.push({ uid: u.id, name: nameOfUser(u) });
            }
            return { items: out };
        }),
    ],

    'POST /api/org/procurement/orders/reassign': [
        orgRoute('org.procurement.orders.reassign', null, async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const reason = reasonOf(ctx.body);
            const toUid = str(ctx.body.toUid);
            const users = await orgUsers(ctx.orgId);
            const target = users.find((u) => u.id === toUid && str(u.data.status) !== 'disabled');
            if (!target) throw new HttpError(400, 'Choose an active colleague.');
            if (!(await userHolds(ctx.orgId, target, 'PRC.po.manage'))) throw new HttpError(400, 'That person cannot manage purchase orders.');
            const family = (await versionsOf(ctx.orgId, baseOf(doc.id))).filter((p) => inForce(str(p.data.status)));
            if (!family.length) throw new HttpError(409, 'This order is closed and cannot be reassigned.');
            let result: Obj = {};
            for (const p of family) {
                result = await mutate(ctx, 'po', p.id, 'reassign', async (d) => {
                    if (!isOwner(ctx, d) && !can(ctx, 'PRC.po.reassign')) throw new HttpError(403, 'You cannot reassign this order.');
                    if (ownerOf(d) === toUid) throw new HttpError(409, 'That person is already responsible for this order.');
                    if (objs(d.deliveries).some((x) => str(x.by) === toUid)) throw new HttpError(409, 'That person received goods of this order, so cannot also be responsible for it.');
                    if (steps(d).some((s) => s.status === 'approved' && s.by === toUid)) throw new HttpError(409, 'That person has approved this order, so cannot also be responsible for it.');
                    return { patch: { ownerUid: toUid, ownerName: nameOfUser(target) }, event: 'reassigned', note: `${str(d.ownerName) || str(d.createdByName)} to ${nameOfUser(target)}: ${reason}`.slice(0, 380), label: `Reassigned to ${nameOfUser(target)}` };
                });
            }
            return result;
        }),
    ],

    // Runs every check and keeps the result. The order is Validated only when nothing fails.
    'POST /api/org/procurement/orders/validate': [
        orgRoute('org.procurement.orders.validate', 'PRC.po.manage', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            return mutate(ctx, 'po', doc.id, 'validate', async (d) => {
                needOwner(ctx, d);
                if (!editable(d)) throw new HttpError(409, 'Only a draft order can be validated.');
                if (!objs(d.lines).length) throw new HttpError(400, 'Add at least one line first.');
                const r = await runChecks(ctx, d, doc.id);
                const fails = r.checks.filter((c) => c.result === 'fail').length;
                const warns = r.checks.filter((c) => c.result === 'warn').length;
                const at = nowIso();
                const validation = { routeAmount: r.routeAmount, budgetGap: r.budgetGap, rules: r.rules, at, by: ctx.uid, byName: nameOfUser(ctx.me), rev: Number(d.rev) || 1, fails, warns, checks: r.checks, ackReason: '' };
                return {
                    patch: { status: fails ? 'draft' : 'validated', validation, total: r.total, chargesTotal: r.chargesTotal, grandTotal: r.grandTotal, grossGoods: r.grossGoods, baseTotal: r.baseTotal, fxRate: r.fxRate, fxAsOf: r.fxAsOf, poType: poTypeOf(objs(d.lines)) },
                    event: fails ? 'validation failed' : 'validated',
                    note: `${fails} failure(s), ${warns} warning(s)`,
                    label: fails ? `Validation found ${fails} failure(s)` : `Validated with ${warns} warning(s)`,
                    result: { fails, warns },
                };
            });
        }),
    ],

    // Confirming sends a validated order into approval. Warnings need a written reason.
    'POST /api/org/procurement/orders/confirm': [
        orgRoute('org.procurement.orders.confirm', 'PRC.po.manage', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const reason = cleanText(ctx.body.reason).slice(0, 600);
            return mutate(ctx, 'po', doc.id, 'confirm', async (d) => {
                needOwner(ctx, d);
                const val = o(d.validation);
                if (str(d.status) !== 'validated' || Number(val.rev) !== (Number(d.rev) || 0)) throw new HttpError(409, 'Validate the order again first. It has changed since it was validated.');
                if (Number(val.fails) > 0) throw new HttpError(409, 'The order has failed checks.');
                if (isExpired(d)) throw new HttpError(409, 'A quote behind this order has expired. It cannot be submitted.');
                // Money of a project that is missing is told here. The approval of the order stops for it.
                const told = objs(d.lines).some((l) => str(o(l.investment).kind) === 'project') ? await (await import('./prjPlan')).needPlanPrice(ctx.orgId, str(ctx.org.data.currencyCode), { ...doc, data: d as Doc['data'] }) : [];
                // Checked again now: a supplier suspended, a document expired or a quote withdrawn since validation blocks it.
                const again = await runChecks(ctx, d, doc.id);
                const recheck = again.checks.filter((c) => c.result === 'fail');
                if (recheck.length) throw new HttpError(409, `Something changed since validation: ${recheck.map((c) => c.label).join(', ')}. Validate the order again.`);
                const warns = Number(val.warns) || 0;
                if (warns > 0 && (ctx.body.acknowledge !== true || reason.length < 20)) throw new HttpError(400, `${warns} warning(s) need your written reason (at least 20 characters) before you confirm.`);
                // Mandatory: every line's cost center and GL account verified, as they stand now, before approval starts.
                if (ctx.body.postingVerified !== true) throw new HttpError(400, 'Verify the cost center and GL account of every line before confirming the order.');
                const verify = verificationProblems(objs(d.lines).map((l) => ({ key: String(Number(l.no)), costCenterId: str(l.costCenterId), glCode: str(l.glCode) })), ctx.body.posting);
                if (verify.length) throw new HttpError(409, verify.join(' '));
                // The approval route is worked out again now, on the value and the people of today.
                const authority = await getAuthority(ctx.orgId, await entityOfLines(ctx.orgId, objs(d.lines)));
                const users = await orgUsers(ctx.orgId);
                const creator = users.find((u) => u.id === ownerOf(d)) ?? null;
                // Split purchases are approved on their combined value (worked out again now with the other checks).
                const base = Math.max(Number(d.baseTotal) || 0, again.routeAmount);
                const route = await approvalRoute(ctx.orgId, creator, base, authority, ctx.testMode === true);
                if (route.problems.length && !bypass(ctx, 'prc.po.authority_route')) throw new HttpError(409, route.problems.join(' '));
                const at = nowIso();
                return {
                    patch: {
                        status: 'pending_approval',
                        confirmedAt: at,
                        confirmedBy: ctx.uid,
                        confirmedByName: nameOfUser(ctx.me),
                        judgeUids: again.judges,
                        validation: { ...val, ackReason: reason },
                        postingVerification: { at, by: ctx.uid, byName: nameOfUser(ctx.me), lines: objs(d.lines).map((l) => ({ no: Number(l.no), costCenterId: str(l.costCenterId), costCenterCode: str(l.costCenterCode), glCode: str(l.glCode) })) },
                        approval: { amount: base, steps: route.steps, authorityVersion: route.authorityVersion, startedAt: at },
                    },
                    event: 'submitted for approval',
                    note: `${route.steps.map((s) => `${s.level} ${s.positionTitle}`).join(' then ')} to approve ${str(ctx.org.data.currencyCode)} ${fmt(base)}${reason ? `. ${reason}` : ''}${told.length ? `. ${told.join('. ')}` : ''}`.slice(0, 380),
                    label: 'Submitted for approval',
                };
            });
        }),
    ],

    // An approver with an interest records it and stands aside; the current level stays pending.
    'POST /api/org/procurement/orders/interest': [
        orgRoute('org.procurement.orders.interest', 'PRC.po.approve', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const note = oneLine(ctx.body.note, 300);
            if (note.length < 10) throw new HttpError(400, 'Describe the interest (at least 10 characters).');
            return mutate(ctx, 'po', doc.id, 'interest', async (d) => {
                const chk = approverCheck(ctx, d);
                if (!chk.ok) throw new HttpError(403, chk.why || 'You cannot make the decision at this level now.');
                if (chk.testMode) bypass(ctx, 'prc.po.approver_authority');
                const cur = currentStep(d)!;
                needCurrentApproval(ctx, d, doc.id, cur);
                const entry = { uid: ctx.uid, name: nameOfUser(ctx.me), at: nowIso(), orderId: doc.id, level: cur.level, rev: Number(d.rev) || 0, value: 'declared', note };
                // A new version of the same order carries this recusal forward.
                return { patch: { interestConflicts: [...objs(d.interestConflicts), entry] }, event: `interest declared at ${cur.level}`, note, label: 'Interest declared; another approver is needed' };
            });
        }),
    ],

    'POST /api/org/procurement/orders/approve': [
        orgRoute('org.procurement.orders.approve', 'PRC.po.approve', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            if (ctx.body.acknowledge !== true) throw new HttpError(400, 'Confirm that you have reviewed the order, its validation results and the amount.');
            // The approver accepts the notice of personal responsibility (versioned and recorded with the approval).
            if (ctx.body.responsibilityAcknowledged !== true || Number(ctx.body.responsibilityVersion) !== RESPONSIBILITY_VERSION) throw new HttpError(400, 'Read the notice of responsibility and accept it before approving.');
            if (ctx.body.interest !== 'none') throw new HttpError(400, 'Declare your interest before approving. If you have an interest, record it and let another person decide.');
            const note = oneLine(ctx.body.note, 300);
            let prevId = '', toSupplier = false;
            const result = await mutate(ctx, 'po', doc.id, 'approve', async (d) => {
                const chk = approverCheck(ctx, d);
                if (!chk.ok) throw new HttpError(403, chk.why || 'You cannot approve this order now.');
                needLivePrices(ctx, d, 'approved');
                await needSupplier(ctx, d);
                await needIndependent(ctx, d);
                await needClearId(ctx.orgId, str(d.vendorId));
                await needNoComplaint(ctx.orgId, objs(d.lines).map((l) => str(l.quotationId)));
                if (chk.testMode) bypass(ctx, 'prc.po.approver_authority');
                const cur = currentStep(d)!;
                needCurrentApproval(ctx, d, doc.id, cur);
                // The one gate for the money of a project: nobody approves an order that its project cannot pay today. Test mode does not skip it.
                const { needOrderFunds, fundsNote } = await import('./prjFunds'), funds = await needOrderFunds(ctx, doc.id, d);
                const at = nowIso();
                const interestDeclaration = { value: 'none' as const, uid: ctx.uid, name: nameOfUser(ctx.me), at, rev: Number(d.rev) || 0 };
                const list = steps(d).map((s) => (s.level === cur.level ? { ...s, status: 'approved' as const, by: ctx.uid, byName: nameOfUser(ctx.me), at, note, interestDeclaration, responsibility: { version: RESPONSIBILITY_VERSION, acceptedAt: at }, ...(funds.length ? { funds } : {}) } : s));
                const done = list.every((s) => s.status === 'approved');
                const patch: Obj = { approval: { ...o(d.approval), steps: list } };
                if (done) {
                    patch.status = 'open';
                    patch.approvedAt = at;
                    if (str(d.amendOf)) {
                        // The amendment takes over from the version it replaces, including what has been received and accepted.
                        const prev = await getDoc(`${ordersPath(ctx.orgId)}/${str(d.amendOf)}`);
                        if (prev) {
                            prevId = prev.id;
                            // The supplier got the version before by email, so it gets this one the same way at once.
                            toSupplier = str(prev.data.sentMethod) === 'email';
                            const lines = objs(d.lines).map((l) => {
                                const pl = objs(prev.data.lines).find((x) => Number(x.no) === Number(l.no));
                                const got = Number(pl?.receivedQty) || 0;
                                if (Number(l.quantity) < got) throw new HttpError(409, `Line ${Number(l.no)} is for less than the ${got} already received.`);
                                return { ...l, receivedQty: got };
                            });
                            const full = lines.every((l) => outstanding(l) <= 0);
                            const any = objs(prev.data.deliveries).length > 0 || objs(prev.data.receipts).some((r) => str(r.status) === 'accepted');
                            Object.assign(patch, { lines, deliveries: objs(prev.data.deliveries), deliverySeq: Number(prev.data.deliverySeq) || 0, receipts: objs(prev.data.receipts), receiptSeq: Number(prev.data.receiptSeq) || 0, firstDeliveryAt: str(prev.data.firstDeliveryAt), status: any ? (full ? 'full' : 'partial') : 'open', ...(full && any ? { deliveredAt: at } : {}) });
                        }
                    }
                }
                const budget=done?await preparePoApprovalBudget(ctx,doc.id,d,at):null;
                if(budget)Object.assign(patch,budget.summary);
                const reserved = done && !budget && !isTest(d) ? await orderReserve(ctx.orgId, doc.id, { ...d, ...patch }, str(ctx.org.data.currencyCode)) : null;
                return { patch,atomicWrites:budget?.writes ?? (reserved?.writes.length ? reserved.writes : undefined),event: `approved ${cur.level} (${cur.positionTitle})`, note: `${note ? note + ' · ' : ''}No interest declared · Responsibility notice v${RESPONSIBILITY_VERSION} accepted${fundsNote(funds) ? `. ${fundsNote(funds)}` : ''}`.slice(0, 380), label: done ? 'Fully approved' : `Approved level ${cur.level}`, result: { done } };
            });
            if (result.done === true) {
                // The commitment and the contract of a managed project follow the approved order by themselves.
                if (objs(doc.data.lines).some((l) => str(o(l.investment).kind) === 'project')) try { await (await import('./prj')).contractFromOrder(ctx, doc.id); } catch (e) { console.error('Project contract from order failed', doc.id, e); }
                if (prevId) {
                    await mutate(ctx, 'po', prevId, 'supersede', async () => ({ patch: { status: 'superseded', supersededBy: doc.id }, event: 'superseded', note: `Replaced by ${doc.id}`, label: `Superseded by ${doc.id}` })).catch(() => undefined);
                }
                const s = await orderSettings(ctx.orgId);
                if ((s.autoSend && str(result.status) === 'open') || (toSupplier && ['open', 'partial'].includes(str(result.status)))) {
                    try {
                        await sendOrder(ctx, doc.id, 'email', true);
                    } catch (e) {
                        const msg = e instanceof Error ? e.message : 'The email could not be sent.';
                        await mutate(ctx, 'po', doc.id, 'send.failed', async () => ({ patch: { sendError: msg }, event: 'automatic email failed', note: msg.slice(0, 200), label: 'Automatic email failed' })).catch(() => undefined);
                    }
                }
            }
            return result;
        }),
    ],

    // An approver sends the order back with a reason: this version is closed and a new draft version is made for the owner to correct.
    'POST /api/org/procurement/orders/return': [
        orgRoute('org.procurement.orders.return', 'PRC.po.approve', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const reason = reasonOf(ctx.body);
            let newId = '';
            const out = await mutate(ctx, 'po', doc.id, 'return', async (d) => {
                const chk = approverCheck(ctx, d);
                if (!chk.ok) throw new HttpError(403, chk.why || 'You cannot return this order now.');
                if (chk.testMode) bypass(ctx, 'prc.po.approver_authority');
                newId = await forkVersion(ctx, d, doc.id, 'return', reason);
                return { patch: { status: 'returned', returnReason: reason, returnedBy: ctx.uid, returnedByName: nameOfUser(ctx.me), nextVersion: newId }, event: 'returned for correction', note: `${reason} (new version ${newId})`, label: 'Returned to the owner' };
            });
            return { ...out, id: newId };
        }),
    ],

    'POST /api/org/procurement/orders/reject': [
        orgRoute('org.procurement.orders.reject', 'PRC.po.approve', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const reason = reasonOf(ctx.body);
            const out = await mutate(ctx, 'po', doc.id, 'reject', async (d) => {
                const chk = approverCheck(ctx, d);
                if (!chk.ok) throw new HttpError(403, chk.why || 'You cannot reject this order now.');
                if (chk.testMode) bypass(ctx, 'prc.po.approver_authority');
                return { patch: { status: 'rejected', rejectReason: reason, rejectedBy: ctx.uid, rejectedByName: nameOfUser(ctx.me) }, event: 'rejected', note: reason, label: 'Rejected' };
            });
            await releaseRequisitions(ctx, doc.data, doc.id, 'order rejected');
            return out;
        }),
    ],

    'POST /api/org/procurement/orders/cancel': [
        orgRoute('org.procurement.orders.cancel', null, async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const reason = reasonOf(ctx.body);
            const out = await mutate(ctx, 'po', doc.id, 'cancel', async (d) => {
                const status = str(d.status);
                const owner = isOwner(ctx, d);
                const early = can(ctx, 'PRC.po.manage') && owner && ['draft', 'validated', 'rejected'].includes(status);
                const late = can(ctx, 'PRC.po.approve') && ['open', 'sent'].includes(status) && !objs(d.deliveries).length && !owner;
                if (!early && !late) throw new HttpError(403, 'You cannot cancel this order now.');
                if (late && (await (await import('./supplierBalances')).advancesOfOrder(ctx.orgId, baseOf(doc.id))).some((x) => ['pending_approval', 'approved', 'paid'].includes(str(x.data.status)) && (str(x.data.status) !== 'paid' || Number(x.data.balance) > 0))) throw new HttpError(409, 'An advance on this order is open. Recover or withdraw it before cancelling.');
                const request=o(d.maintenanceCancellationRequest);
                if(request.at){
                    if(objs(d.deliveries).length||objs(d.receipts).length||objs(d.lines).some(l=>Number(l.receivedQty)>0||Number(l.invoicedQty)>0)||str(d.firstDeliveryAt)||str(d.deliveredAt)||['partial','full'].includes(str(d.invoiceStatus)))throw new HttpError(409,'Goods, services or invoices exist. Resolve the commitment through normal procurement and maintenance reconciliation.');
                    if((status==='sent'||str(d.sentAt)||o(d.ack).at)&&ctx.body.supplierNotProcessedConfirmed!==true)throw new HttpError(400,'Confirm the supplier has not processed the order and cancellation is accepted.');
                }
                if (late && (await versionsOf(ctx.orgId, baseOf(doc.id))).some((p) => verOf(p.id) > verOf(doc.id) && inForce(str(p.data.status)))) throw new HttpError(409, 'A newer version is open. Cancel that first.');
                const budget=await preparePoCancellationBudget(ctx,doc.id,d,nowIso());
                return { patch: { status: 'cancelled', cancelReason: reason,...(request.at?{maintenanceCancellationAcknowledgement:{at:nowIso(),by:ctx.uid,byName:nameOfUser(ctx.me),reason,supplierNotProcessedConfirmed:ctx.body.supplierNotProcessedConfirmed===true}}:{}),...(budget?.summary||{}) },atomicWrites:budget?.writes,event: 'cancelled', note: reason, label: 'Cancelled' };
            });
            await releaseRequisitions(ctx, doc.data, doc.id, 'order cancelled');
            await settle(ctx.orgId, str(ctx.org.data.currencyCode), objs(doc.data.lines).map((l) => str(l.requirementId)), doc.id);
            const untold = await (await import('./supplierDesk')).tellCancelled(ctx.org, doc.data, doc.id);
            if (untold) await mutate(ctx, 'po', doc.id, 'cancel.notice', async () => ({ patch: { sendError: untold }, event: 'supplier not told of the cancellation', note: untold, label: untold })).catch(() => undefined);
            const cancelled=await getDoc(ordersPath(ctx.orgId)+'/'+doc.id);
            const request=o(cancelled?.data.maintenanceCancellationRequest);
            if(request.at&&str(request.woCode)){const {finalizeProcurementEarlyClosure}=await import('./maintenanceOperations');try{const closure=await finalizeProcurementEarlyClosure(ctx,str(request.woCode));return {...out,maintenanceClosure:closure||null};}catch(e){console.error('PO cancelled; maintenance closure requires retry',doc.id,e);return {...out,maintenanceClosurePending:true,maintenanceClosureNote:'PO cancelled. Maintenance must retry the final closure checks.'};}}
            return out;
        }),
    ],

    'POST /api/org/procurement/orders/send': [
        orgRoute('org.procurement.orders.send', 'PRC.po.manage', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            needOwner(ctx, doc.data);
            const method = str(ctx.body.method);
            if (!['email', 'print'].includes(method)) throw new HttpError(400, 'Choose email or print.');
            if (method === 'print' && ctx.body.acknowledge !== true) throw new HttpError(400, 'Confirm that you have printed the order and sent it to the supplier.');
            await needClearId(ctx.orgId, str(doc.data.vendorId));
            await needNoComplaint(ctx.orgId, objs(doc.data.lines).map((l) => str(l.quotationId)));
            return sendOrder(ctx, doc.id, method as 'email' | 'print', false);
        }),
    ],

    // A delivery of materials or assets against an order. Services are received by the requester and accepted by the cost center owner instead.
    // What receiving each line will do: into which warehouse material it lands, and whether finance posts it.
    'POST /api/org/procurement/orders/receive/prepare': [
        orgRoute('org.procurement.orders.receive.prepare', 'PRC.po.receive', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const lines = await receiptPlan(ctx.orgId, doc.data);
            // Cost centers a receipt may post to: the active cost centers of the same legal entity as the line.
            const { unitsOf: finUnits, leOf: finLeOf } = await import('./finCore');
            const units = await finUnits(ctx.orgId);
            const les = new Set(lines.map((l) => str(l.legalEntityId)).filter(Boolean));
            const costCenters: Record<string, Array<{ id: string; code: string; name: string }>> = {};
            for (const u of units.values()) {
                if (u.level !== 'cost_center' || u.status === 'inactive') continue;
                const le = finLeOf(units, u.id);
                if (!le || !les.has(le.id)) continue;
                (costCenters[le.id] ??= []).push({ id: u.id, code: u.code, name: u.name });
            }
            for (const k of Object.keys(costCenters)) costCenters[k].sort((a, b) => a.code.localeCompare(b.code));
            return { lines, costCenters, canAlign: can(ctx, 'PRC.po.receive_posting'), invoiceTolerancePct: (await getAuthority(ctx.orgId)).controls.matchTolerancePct, charges: liveCharges(doc.data), goodsTotal: Number(doc.data.total) || 0 };
        }),
    ],
    // Ties a stock line to the master data before its goods arrive: request the material, ask for it in the warehouse, or name the
    // registered one for a line that was ordered without a number. The person who names it cannot receive the line.
    'POST /api/org/procurement/orders/line/material': [
        orgRoute('org.procurement.orders.line.material', 'PRC.case.view', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id)), no = Number(ctx.body.no), action = str(ctx.body.action);
            if (!['PRC.po.manage', 'PRC.po.receive'].some((x) => can(ctx, x))) throw new HttpError(403, 'Buyers and receivers of this order do this.');
            if (!DELIVERING.includes(str(doc.data.status)) || !objs(doc.data.lines).some((l) => Number(l.no) === no && outstanding(l) > 0)) throw new HttpError(409, 'Nothing more is delivered on this line.');
            const line = objs(doc.data.lines).find((l) => Number(l.no) === no)!, cc = ccOf(line), { lineMaterials } = await import('./finOps'), master = await import('./materialMatch');
            if (str(line.type) !== 'material' || !(await getDoc(`organizations/${ctx.orgId}/warehouses/${cc}`))) throw new HttpError(409, 'Only goods that go into a warehouse need a material number.');
            const now = (await lineMaterials(ctx.orgId, [line]))(line, cc), from = `${doc.id} line ${no}`;
            if (now.material) return { ok: true, materialNumber: str(now.material.data.materialNumber) };
            if (!action) return { ok: true, why: now.why, fix: now.fix, waiting: now.waiting, choices: now.fix === 'create' ? await master.requestChoices(ctx.orgId, str(line.categoryCode), str(line.subcategoryCode), cc) : null };
            if (action !== now.fix) throw new HttpError(409, now.why);
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you compared the item with the master data.');
            if (action === 'create') {
                const s = now.spec!, made = await master.requestNewMaterial(ctx, { itemCode: str(s.itemCode), name: str(s.entryName) || str(s.itemName) || str(line.itemName), categoryCode: str(s.categoryCode), subcategoryCode: str(s.subcategoryCode), familyCode: str(s.familyCode), attributes: o(s.attributes), uomCode: str(s.uomCode), warehouseId: cc, condition: str(ctx.body.condition), from });
                return { ok: true, id: made.id };
            }
            if (action === 'extend') return { ok: true, ...(await master.requestExtension(ctx, now.candidate!.id, cc, from)) };
            if (!can(ctx, 'PRC.po.manage')) throw new HttpError(403, 'The buyer names the material of this line.');
            const reason = cleanText(ctx.body.reason).slice(0, 300), m = await getDoc(`organizations/${ctx.orgId}/materials/${/^[A-Za-z0-9_-]{1,80}$/.test(str(ctx.body.materialId)) ? str(ctx.body.materialId) : '_'}`);
            if (reason.length < 10) throw new HttpError(400, 'Say how you know it is this material (at least 10 characters).');
            if (!m || !master.isPublished(m) || str(m.data.categoryCode) !== str(line.categoryCode) || (str(line.subcategoryCode) && str(m.data.subcategoryCode) !== str(line.subcategoryCode))) throw new HttpError(400, 'Choose a registered material of the category that was ordered.');
            const number = str(m.data.materialNumber);
            return mutate(ctx, 'po', doc.id, 'line.material', async (d) => ({
                patch: { lines: objs(d.lines).map((l) => (Number(l.no) === no ? { ...l, materialId: m.id, materialNumber: number, materialNamedBy: ctx.uid } : l)) },
                event: 'material number added', note: `Line ${no}: ${number}. ${reason}`.slice(0, 380), label: `Line ${no} is ${number}`, result: { materialNumber: number },
            }));
        }),
    ],
    'POST /api/org/procurement/orders/receive': [
        orgRoute('org.procurement.orders.receive', 'PRC.po.receive', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            return recordDelivery(ctx, doc, ctx.body, 'procurement');
        }),
    ],

    // The quotes and quotation analysis behind an order. Only those the visibility rules allow; every view is audited.
    'POST /api/org/procurement/orders/quotes': [
        orgRoute('org.procurement.orders.quotes', null, async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const vis = await visibilityOf(ctx.orgId);
            if (!sees(ctx, doc.acc, vis, 'quotes')) throw new HttpError(403, 'You are not allowed to see the quotes behind this order.');
            const lines = objs(doc.data.lines);
            const ids = Array.from(new Set(lines.map((l) => str(l.quotationId)))).filter(Boolean);
            const cases = (await Promise.all(ids.map((i) => getDoc(`${casesPath(ctx.orgId)}/${i}`)))).filter((x): x is Doc => !!x);
            await record(ctx, 'org.procurement.order.quotes.view', doc.id, `${cases.length} quotation(s)`);
            return {
                cases: cases.map((c) => {
                    const quotes = objs(c.data.quotes);
                    const rec = o(c.data.recommendation);
                    const recQuote = quotes.find((q) => str(q.id) === str(rec.quoteId));
                    const caseLines = objs(c.data.lines);
                    const qLine = (q: Obj, no: number) => objs(q.lines).find((x) => Number(x.no) === no && x.bid !== false);
                    return {
                        id: c.id,
                        number: str(c.data.number) || c.id,
                        requirementTitle: str(c.data.requirementTitle),
                        mode: str(o(c.data.review).mode),
                        recommendation: { vendorName: str(rec.vendorName), at: str(rec.at), reason: str(rec.reason) || str(rec.justification) || str(rec.notes), shortfallReason: str(rec.shortfallReason) },
                        quotes: quotes.map((q) => ({
                            id: str(q.id),
                            vendorName: str(q.vendorName),
                            ref: str(q.ref),
                            currency: str(q.currency),
                            validUntil: str(q.validUntil),
                            leadTimeDays: Number(q.leadTimeDays) || 0,
                            paymentTermsLabel: str(q.paymentTermsLabel),
                            recommended: str(q.id) === str(rec.quoteId),
                            bids: caseLines.filter((cl) => qLine(q, Number(cl.no))).length,
                            total: round(caseLines.reduce((s, cl) => { const ql = qLine(q, Number(cl.no)); return s + (ql ? netPrice(ql, q) * (Number(ql.quantity) || Number(cl.quantity) || 0) : 0); }, 0)),
                        })),
                        comparison: caseLines.map((cl) => ({
                            no: Number(cl.no),
                            itemName: str(cl.itemName) || str(cl.requirement),
                            quantity: Number(cl.quantity) || 0,
                            unit: str(cl.unit),
                            prices: quotes.map((q) => { const ql = qLine(q, Number(cl.no)); return { quoteId: str(q.id), net: ql ? netPrice(ql, q) : null }; }),
                        })),
                        orderPrices: lines
                            .filter((l) => str(l.quotationId) === c.id)
                            .map((l) => {
                                const quoted = recQuote ? netPrice(qLine(recQuote, Number(l.requirementLineNo || l.no)), recQuote) : Number(l.quotePrice) || 0;
                                const net = Number(l.netUnitPrice) || 0;
                                return { no: Number(l.no), itemName: str(l.itemName) || str(l.requirement), orderNet: net, quotedNet: quoted, variancePct: quoted > 0 ? round(((net - quoted) / quoted) * 100, 2) : null, revised: l.priceRevised === true, validUntil: str(l.quoteValidUntil) };
                            }),
                    };
                }),
            };
        }),
    ],

    // From the requirement to the order: every step, who did it, and how long each took.
    'POST /api/org/procurement/orders/trace': [
        orgRoute('org.procurement.orders.trace', null, async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id));
            const d = doc.data;
            const versionDocs = await versionsOf(ctx.orgId, baseOf(doc.id));
            const lines = objs(d.lines);
            const reqIds = Array.from(new Set(lines.map((l) => str(l.requirementId)))).filter(Boolean);
            const caseIds = Array.from(new Set(lines.map((l) => str(l.quotationId)))).filter(Boolean);
            const rqIds = Array.from(new Set(lines.map((l) => str(l.requisitionId)))).filter(Boolean);
            const [reqs, cases, rqs] = await Promise.all([
                Promise.all(reqIds.map((i) => getDoc(`${requirementsPath(ctx.orgId)}/${i}`))),
                Promise.all(caseIds.map((i) => getDoc(`${casesPath(ctx.orgId)}/${i}`))),
                Promise.all(rqIds.map((i) => getDoc(`${reqsPath(ctx.orgId)}/${i}`))),
            ]);
            interface Ev {
                at: string;
                stage: string;
                ref: string;
                title: string;
                byName: string;
                note: string;
            }
            const events: Ev[] = [];
            const take = (stage: string, ref: string, x: Doc | null) => {
                for (const h of objs(x?.data.history)) events.push({ at: str(h.at), stage, ref, title: str(h.action), byName: str(h.byName), note: str(h.note) });
            };
            reqs.forEach((x, i) => take('Requirement', reqIds[i], x));
            cases.forEach((x, i) => take('Quotation', caseIds[i], x));
            rqs.forEach((x, i) => take('Requisition', rqIds[i], x));
            for (const vd of versionDocs) take('Purchase order', vd.id, vd);
            for (const r of objs(d.receipts)) events.push({ at: str(r.renderedAt), stage: 'Service', ref: str(r.id), title: `service rendered ${str(r.periodFrom)} to ${str(r.periodTo)}`, byName: str(r.renderedByName), note: '' });
            for (const x of objs(d.deliveries)) events.push({ at: str(x.at), stage: 'Delivery', ref: str(x.ref), title: `delivery recorded (${str(x.date)})`, byName: str(x.byName), note: str(x.note) });
            events.sort((a, b) => a.at.localeCompare(b.at));
            const t0 = events.length ? Date.parse(events[0].at) : 0;
            const timeline = events.map((e, i) => ({ ...e, hoursSincePrevious: i ? round((Date.parse(e.at) - Date.parse(events[i - 1].at)) / 3_600_000, 1) : 0, hoursSinceStart: round((Date.parse(e.at) - t0) / 3_600_000, 1) }));

            // Milestones and the time between them.
            const r0 = reqs[0]?.data ?? {};
            const c0 = cases[0]?.data ?? {};
            const q0 = rqs[0]?.data ?? {};
            const ms = [
                { key: 'raised', label: 'Requirement raised', at: str(r0.createdAt) },
                { key: 'submitted', label: 'Submitted to the manager', at: str(r0.submittedAt) },
                { key: 'approved', label: 'Approved by the manager', at: str(r0.approvedAt) },
                { key: 'acknowledged', label: 'Acknowledged by procurement', at: str(o(objs(r0.history).find((h) => str(h.action).startsWith('acknowledged')) ?? {}).at) },
                { key: 'quotation', label: 'Quotation opened', at: str(c0.createdAt) },
                { key: 'recommended', label: 'Quote recommended', at: str(o(c0.recommendation).at) },
                { key: 'waiver', label: 'Fewer-quotes waiver approved', at: str(o(o(c0.recommendation).waiver).approvedAt) },
                { key: 'requisition', label: 'Requisition created', at: str(q0.createdAt) },
                { key: 'reqConfirmed', label: 'Requisition confirmed by requester', at: str(q0.confirmedAt) },
                { key: 'poCreated', label: 'Order created', at: str(d.originAt) || str(d.createdAt) },
                { key: 'validated', label: 'Order validated', at: str(o(d.validation).at) },
                { key: 'confirmed', label: 'Order confirmed', at: str(d.confirmedAt) },
                ...steps(d).filter((s) => s.status === 'approved').map((s) => ({ key: `ap${s.level}`, label: `Approved ${s.level} (${s.positionTitle}) by ${s.byName}`, at: s.at })),
                { key: 'open', label: 'Fully approved', at: str(d.approvedAt) },
                { key: 'sent', label: 'Sent to the supplier', at: str(d.sentAt) },
                { key: 'ack', label: 'Acknowledged by the supplier', at: str(o(d.ack).at) },
                { key: 'first', label: 'First delivery', at: str(d.firstDeliveryAt) },
                { key: 'full', label: 'Delivered in full', at: str(d.deliveredAt) },
            ]
                .filter((m) => m.at)
                .sort((a, b) => a.at.localeCompare(b.at));
            const milestones = ms.map((m, i) => ({ ...m, hoursFromPrevious: i ? round((Date.parse(m.at) - Date.parse(ms[i - 1].at)) / 3_600_000, 1) : 0 }));
            // Each step between two milestones, who it waited on, and its share of the whole elapsed time (the pie chart).
            const PARTY: Record<string, string> = { submitted: 'Requester', approved: 'Manager', acknowledged: 'Procurement', quotation: 'Procurement', recommended: 'Procurement (sourcing)', waiver: 'Approvers', requisition: 'Procurement', reqConfirmed: 'Requester', poCreated: 'Procurement', validated: 'Procurement', confirmed: 'Procurement', open: 'Approvers', sent: 'Procurement', ack: 'Supplier', first: 'Supplier', full: 'Supplier' };
            const spanHours = milestones.length > 1 ? (Date.parse(milestones[milestones.length - 1].at) - Date.parse(milestones[0].at)) / 3_600_000 : 0;
            const stepRows = milestones.slice(1).map((m, i) => {
                const hours = Math.max(0, m.hoursFromPrevious);
                return { from: milestones[i].label, to: m.label, key: m.key, party: PARTY[m.key] ?? (m.key.startsWith('ap') ? 'Approvers' : 'Procurement'), hours, days: round(hours / 24, 2), pct: spanHours > 0 ? round((hours / spanHours) * 100, 1) : 0 };
            });
            const byParty = Object.values(
                stepRows.reduce<Record<string, { party: string; hours: number; pct: number }>>((acc, x) => {
                    const cur = acc[x.party] ?? { party: x.party, hours: 0, pct: 0 };
                    cur.hours = round(cur.hours + x.hours, 1);
                    cur.pct = round(cur.pct + x.pct, 1);
                    acc[x.party] = cur;
                    return acc;
                }, {})
            ).sort((a, b) => b.hours - a.hours);

            const quoted = Math.max(0, ...lines.map((l) => Number(l.leadTimeDays) || 0));
            const start = str(d.sentAt) || str(d.approvedAt);
            const end = str(d.deliveredAt);
            const actual = start && end ? Math.ceil((Date.parse(end) - Date.parse(start)) / 86_400_000) : null;
            const elapsed = start ? Math.floor((Date.now() - Date.parse(start)) / 86_400_000) : null;
            return {
                chain: {
                    requirements: reqIds.map((i, k) => ({ id: i, title: str(reqs[k]?.data.title) })),
                    quotations: caseIds.map((i, k) => ({ id: i, number: str(cases[k]?.data.number) || i })),
                    requisitions: rqIds.map((i, k) => ({ id: i, number: str(rqs[k]?.data.number) || i })),
                },
                timeline,
                milestones,
                totalHours: milestones.length > 1 ? round((Date.parse(milestones[milestones.length - 1].at) - Date.parse(milestones[0].at)) / 3_600_000, 1) : 0,
                steps: stepRows,
                byParty,
                leadTime: { quotedDays: quoted, actualDays: actual, elapsedDays: elapsed, onTime: actual === null ? null : actual <= quoted, since: start },
            };
        }),
    ],
};

/** Requisitions go back to Confirmed when their order is cancelled or rejected, so they can be used again. */
async function releaseRequisitions(ctx: OrgContext, po: Obj, poId: string, why: string) {
    // Another version of the same order still in force keeps the requisitions.
    const siblings = (await versionsOf(ctx.orgId, baseOf(poId))).filter((p) => p.id !== poId && inForce(str(p.data.status)));
    if (siblings.length) return;
    for (const rqId of Array.from(new Set(objs(po.lines).map((l) => str(l.requisitionId)))).filter(Boolean)) {
        try {
            await mutate(ctx, 'req', rqId, 'release', async (d) => {
                if (str(d.status) !== 'converted' || baseOf(str(d.orderId)) !== baseOf(poId)) throw new HttpError(409, 'skip');
                return { patch: { status: 'confirmed', orderId: '', orderNumber: '' }, event: 'released', note: `${poId}: ${why}`, label: `Released from ${poId}` };
            });
        } catch {
            /* a requisition that is not tied to this order is left as it is */
        }
    }
}

/** A requisition matches an order when vendor, currency, payment terms, buyer group and categories agree. */
function matches(po: Obj, rq: Obj, keys: string[]): boolean {
    if (isTest(po) !== isTest(rq)) return false;
    if (!samePurchaseScope(objs(po.lines), objs(rq.lines)) || wholeScope(objs(po.lines)) || wholeScope(objs(rq.lines))) return false;
    const pt = str(po.poType) || poTypeOf(objs(po.lines));
    if (pt && str(rq.poType) && pt !== str(rq.poType)) return false;
    // One category per order: the requisition is in one category, the same as the order's.
    const rqCats = new Set(keys.map((k) => k.split('|')[1]));
    const spec = specOf(po);
    const poCats = new Set(spec.length ? spec.map((x) => str(x.categoryCode)) : objs(po.lines).map((l) => str(l.categoryCode)));
    if (rqCats.size > 1 || poCats.size > 1 || (poCats.size && ![...rqCats].every((c) => poCats.has(c)))) return false;
    if (spec.length) {
        // An order opened with a specification: same vendor and currency, every category of the requisition in the
        // specification; payment terms and buyer group are taken from the first requisition attached.
        if (str(po.vendorId) !== str(rq.vendorId) || str(po.currency) !== str(rq.currency)) return false;
        if (objs(po.lines).length && (str(po.paymentTermsCode) !== str(rq.paymentTermsCode) || str(po.groupKey) !== str(rq.groupKey))) return false;
        return keys.length > 0 && keys.every((k) => specCovers(spec, k));
    }
    if (str(po.vendorId) !== str(rq.vendorId) || str(po.currency) !== str(rq.currency) || str(po.paymentTermsCode) !== str(rq.paymentTermsCode) || str(po.groupKey) !== str(rq.groupKey)) return false;
    return true;
}
