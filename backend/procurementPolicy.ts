import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { orgUsers, record } from './org';
import { can, requireProcurement } from './procurementSetup';
import { MIN_SPLIT_DAYS, STANDARD } from '../src/shared/procurementStandard';

// ---------------------------------------------------------------------------
// Procurement policy and the chart of authority (amount tiers).
//
//   organizations/{org}/procurement_setup/policy              buying rules (can materials be bought for any cost center?)
//   organizations/{org}/procurement_setup/authority           the tiers: sourcing method, quotes, approvers
//   ... each has /versions/{n}: every earlier version with its reason
//
// Both are versioned, need a reason, are audited, and refuse a save made on top of someone else's change.
// Defaults apply (version 0) until the organization saves its own tiers; amounts are in the organization currency.
// The policy needs PRC.setup.manage. The authority tiers need PRC.authority.manage, which is kept apart from
// anyone who approves purchase orders.
// ---------------------------------------------------------------------------

const policyPath = (orgId: string) => `organizations/${orgId}/procurement_setup/policy`;
const authorityPath = (orgId: string, leId = '') => `organizations/${orgId}/procurement_setup/${leId ? `authority_${leId}` : 'authority'}`;
const LOCKED = STANDARD.private;

export interface BuyingPolicy {
    /** true: materials may be bought for any cost center. false: only for warehouses that hold that material type. */
    directToCostCenters: boolean;
    /**
     * Immediate-manager step for purchase requirements.
     * approve (default): every requirement waits for the manager's approval.
     * review_below: a requirement whose lines are all budgeted and total at most `threshold` goes straight to
     * procurement; the manager is still shown it and can return it until procurement acknowledges it.
     * Purchase orders are approved under the chart of authority on their real value either way.
     */
    requirementApproval: RequirementApproval;
    /** Whether the account Finance set for a category is proposed, or the only one allowed. */
    accountRule: 'suggest' | 'require';
    version: number;
    updatedAt: string;
    updatedBy: string;
}

export interface RequirementApproval {
    mode: 'approve' | 'review_below';
    threshold: number;
}
const REQUIREMENT_APPROVAL_DEFAULT: RequirementApproval = { mode: 'approve', threshold: 0 };
/** Anything not exactly a valid review rule reads as the strict default. */
export function readRequirementApproval(v: unknown): RequirementApproval {
    const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
    const threshold = Number(o.threshold);
    if (o.mode === 'review_below' && Number.isFinite(threshold) && threshold > 0) return { mode: 'review_below', threshold: Math.round(threshold * 100) / 100 };
    return { ...REQUIREMENT_APPROVAL_DEFAULT };
}
/** Does this requirement need the immediate manager's approval under the policy? Unbudgeted lines always do. */
export function requirementNeedsApproval(rule: RequirementApproval, budgets: Array<number | null>): boolean {
    if (rule.mode !== 'review_below' || !budgets.length) return true;
    if (budgets.some((b) => b === null || !Number.isFinite(b) || b <= 0)) return true;
    return budgets.reduce<number>((a, b) => a + (b as number), 0) > rule.threshold;
}

export async function buyingPolicy(orgId: string): Promise<BuyingPolicy> {
    const doc = await getDoc(policyPath(orgId));
    return {
        directToCostCenters: doc?.data.directToCostCenters === true,
        requirementApproval: readRequirementApproval(doc?.data.requirementApproval),
        accountRule: doc?.data.accountRule === 'require' ? 'require' : 'suggest',
        version: Number(doc?.data.version) || 0,
        updatedAt: str(doc?.data.updatedAt),
        updatedBy: str(doc?.data.updatedBy),
    };
}

// ----- Chart of authority tiers -----

export const METHODS = [
    { code: 'direct', label: 'Direct purchase', note: 'Compare prices without a formal request. The minimum number of quotes still applies.' },
    { code: 'single_source', label: 'Single or sole source', note: 'Negotiate with the one capable supplier. A written justification is required.' },
    { code: 'rfq', label: 'Request for quotation (RFQ)', note: 'Invite priced quotations for a clearly specified item.' },
    { code: 'rfp', label: 'Request for proposal (RFP)', note: 'Invite proposals where the solution or method is part of the evaluation, usually services.' },
    { code: 'rft', label: 'Request for tender (RFT or ITT)', note: 'Invite sealed bids from selected suppliers, opened and evaluated by a committee.' },
    { code: 'open_tender', label: 'Open tender', note: 'Advertise publicly. Any qualified supplier may bid.' },
];
const METHOD_CODES = METHODS.map((m) => m.code);

interface Level {
    code: string;
    title: string;
    /** The job role (ROL_ code in Organization design) whose holders approve at this level. L1 may stay empty: it then means the requester's immediate manager. */
    positionCode: string;
}
interface Sourcing {
    from: number;
    to: number | null;
    method: string;
    minQuotes: number;
    minEvaluators: number;
    justification: boolean;
    /** The supplier's own document must be attached before a quotation is ranked. */
    document: boolean;
    /** Figures the buyer types in for a supplier are checked by a second person before they are ranked. */
    secondCheck: boolean;
}
interface Approval {
    from: number;
    to: number | null;
    levels: string[];
}
interface Controls {
    requireApprovedVendor: boolean;
    budgetRequired: boolean;
    splitOrderDays: number;
    matchTolerancePct: number;
    emergencyCeiling: number;
    emergencyRatifyDays: number;
    contractThreshold: number;
    conflictDeclarationFrom: number;
    tenderCommitteeMin: number;
    /** Quotations estimated at or above this amount are sealed until closing. */
    sealedFrom: number;
    /** Largest single petty cash request. */
    pettyCashLimit: number;
    /** Hours an approval may wait before the next authority level may also act. */
    escalateAfterHours: number;
}
export interface Authority {
    /** The legal entity these limits belong to; empty for the organization's own limits. */
    legalEntityId?: string;
    levels: Level[];
    sourcing: Sourcing[];
    approval: Approval[];
    controls: Controls;
    version: number;
    updatedAt: string;
    updatedBy: string;
}

const DEFAULT_LEVELS: Level[] = [
    { code: 'L1', title: 'Immediate manager', positionCode: '' },
    { code: 'L2', title: 'Head of department', positionCode: '' },
    { code: 'L3', title: 'Procurement manager', positionCode: '' },
    { code: 'L4', title: 'Finance director', positionCode: '' },
    { code: 'L5', title: 'Chief executive', positionCode: '' },
    { code: 'L6', title: 'Board', positionCode: '' },
];
const DEFAULT_SOURCING: Sourcing[] = [
    { from: 0, to: 10_000, method: 'direct', minQuotes: 3, minEvaluators: 1, justification: false, document: false, secondCheck: true },
    { from: 10_000, to: 100_000, method: 'rfq', minQuotes: 3, minEvaluators: 2, justification: false, document: false, secondCheck: true },
    { from: 100_000, to: 1_000_000, method: 'rft', minQuotes: 3, minEvaluators: 3, justification: false, document: false, secondCheck: true },
    { from: 1_000_000, to: null, method: 'open_tender', minQuotes: 3, minEvaluators: 5, justification: false, document: false, secondCheck: true },
];
const DEFAULT_APPROVAL: Approval[] = [
    { from: 0, to: 10_000, levels: ['L1'] },
    { from: 10_000, to: 100_000, levels: ['L1', 'L2'] },
    { from: 100_000, to: 1_000_000, levels: ['L1', 'L2', 'L3'] },
    { from: 1_000_000, to: 10_000_000, levels: ['L1', 'L2', 'L3', 'L4'] },
    { from: 10_000_000, to: null, levels: ['L1', 'L2', 'L3', 'L4', 'L5'] },
];
const DEFAULT_CONTROLS: Controls = {
    requireApprovedVendor: true,
    budgetRequired: true,
    splitOrderDays: 30,
    matchTolerancePct: 2,
    emergencyCeiling: 50_000,
    emergencyRatifyDays: 3,
    contractThreshold: 500_000,
    conflictDeclarationFrom: 100_000,
    tenderCommitteeMin: 3,
    sealedFrom: 100_000,
    pettyCashLimit: 5_000,
    escalateAfterHours: 48,
};

/** The locked minimum of the MEMS standard applied to limits saved by an organization. It only ever tightens. */
export function lockedControls(c: Partial<Controls>): Controls {
    const n = (v: unknown, d: number) => (Number.isFinite(Number(v)) && v !== undefined && v !== null && v !== '' ? Number(v) : d);
    return {
        requireApprovedVendor: true,
        budgetRequired: true,
        splitOrderDays: Math.max(MIN_SPLIT_DAYS, n(c.splitOrderDays, DEFAULT_CONTROLS.splitOrderDays)),
        matchTolerancePct: Math.min(LOCKED.maxTolerancePct, Math.max(0, n(c.matchTolerancePct, DEFAULT_CONTROLS.matchTolerancePct))),
        emergencyCeiling: n(c.emergencyCeiling, DEFAULT_CONTROLS.emergencyCeiling),
        emergencyRatifyDays: Math.min(LOCKED.maxRatifyDays, Math.max(1, n(c.emergencyRatifyDays, DEFAULT_CONTROLS.emergencyRatifyDays))),
        contractThreshold: n(c.contractThreshold, DEFAULT_CONTROLS.contractThreshold),
        conflictDeclarationFrom: n(c.conflictDeclarationFrom, DEFAULT_CONTROLS.conflictDeclarationFrom),
        tenderCommitteeMin: Math.max(LOCKED.minCommittee, n(c.tenderCommitteeMin, DEFAULT_CONTROLS.tenderCommitteeMin)),
        sealedFrom: n(c.sealedFrom, DEFAULT_CONTROLS.sealedFrom),
        pettyCashLimit: n(c.pettyCashLimit, DEFAULT_CONTROLS.pettyCashLimit),
        escalateAfterHours: n(c.escalateAfterHours, DEFAULT_CONTROLS.escalateAfterHours),
    };
}
/** Limits below the locked minimum, in words, so a save is refused instead of silently changed. */
function lockedProblems(c: Record<string, unknown>): string[] {
    const out: string[] = [];
    if (c.requireApprovedVendor === false) out.push('Buying only from approved suppliers cannot be switched off');
    if (c.budgetRequired === false) out.push('The budget check cannot be switched off');
    if (Number(c.splitOrderDays) < MIN_SPLIT_DAYS) out.push(`The split order window is at least ${MIN_SPLIT_DAYS} days`);
    if (Number(c.matchTolerancePct) > LOCKED.maxTolerancePct) out.push(`The invoice tolerance is at most ${LOCKED.maxTolerancePct}%`);
    if (Number(c.emergencyRatifyDays) > LOCKED.maxRatifyDays) out.push(`An emergency is ratified within ${LOCKED.maxRatifyDays} days at most`);
    if (Number(c.tenderCommitteeMin) < LOCKED.minCommittee) out.push(`A tender committee has at least ${LOCKED.minCommittee} people`);
    return out;
}

const objs = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter(isObj) : []);

function money(v: unknown, at: string, nullable = false): number | null {
    if (nullable && (v === null || v === undefined || String(v).trim() === '')) return null;
    const n = Number(String(v).replace(/,/g, ''));
    if (!Number.isFinite(n) || n < 0 || n > 1e13) throw new HttpError(400, `${at}: enter an amount of zero or more.`);
    return Math.round(n * 100) / 100;
}
function whole(v: unknown, at: string, min: number, max: number): number {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${at}: enter a whole number from ${min} to ${max}.`);
    return n;
}

function checkBands(rows: Array<{ from: number; to: number | null }>, what: string) {
    if (rows.length < 1 || rows.length > 12) throw new HttpError(400, `${what}: use 1 to 12 amount bands.`);
    rows.forEach((r, i) => {
        if (i === 0 && r.from !== 0) throw new HttpError(400, `${what}: the first band must start at 0.`);
        if (i > 0 && r.from !== rows[i - 1].to) throw new HttpError(400, `${what}: band ${i + 1} must start where band ${i} ends, with no gap or overlap.`);
        if (i < rows.length - 1 && (r.to === null || r.to <= r.from)) throw new HttpError(400, `${what}: band ${i + 1} must end above where it starts.`);
        if (i === rows.length - 1 && r.to !== null) throw new HttpError(400, `${what}: the last band must have no upper limit.`);
    });
}

function readAuthority(body: Record<string, unknown>): Omit<Authority, 'version' | 'updatedAt' | 'updatedBy'> {
    const levels = objs(body.levels).map((l): Level => ({ code: str(l.code), title: str(l.title).trim().slice(0, 60), positionCode: str(l.positionCode).trim().slice(0, 40) }));
    if (levels.length !== DEFAULT_LEVELS.length || levels.some((l, i) => l.code !== DEFAULT_LEVELS[i].code)) throw new HttpError(400, 'The approval levels L1 to L6 must all be present.');
    for (const l of levels) if (l.title.length < 3) throw new HttpError(400, `Give level ${l.code} a title of at least 3 characters.`);
    const known = new Set(levels.map((l) => l.code));

    const sourcing = objs(body.sourcing).map((r, i): Sourcing => {
        const at = `Sourcing band ${i + 1}`;
        const method = str(r.method);
        if (!METHOD_CODES.includes(method)) throw new HttpError(400, `${at}: choose a sourcing method.`);
        return {
            from: money(r.from, at) as number,
            to: money(r.to, at, true),
            method,
            minQuotes: whole(r.minQuotes, `${at} quotes`, 1, 20),
            minEvaluators: whole(r.minEvaluators, `${at} evaluators`, 1, 20),
            justification: r.justification === true || method === 'single_source',
            document: r.document === true,
            secondCheck: r.secondCheck !== false,
        };
    });
    checkBands(sourcing, 'Sourcing');
    // A higher amount is never checked less than a lower one.
    sourcing.forEach((b, i) => {
        const low = sourcing[i - 1];
        if (low && ((low.document && !b.document) || (low.secondCheck && !b.secondCheck))) throw new HttpError(400, `Sourcing band ${i + 1}: a higher amount cannot have fewer checks than the band below.`);
    });

    const approval = objs(body.approval).map((r, i): Approval => {
        const at = `Approval band ${i + 1}`;
        const lv = (Array.isArray(r.levels) ? (r.levels as unknown[]).map(str) : []).filter((x, k, a) => a.indexOf(x) === k);
        if (!lv.length || lv.length > 6) throw new HttpError(400, `${at}: choose 1 to 6 approval levels.`);
        if (lv.some((x) => !known.has(x))) throw new HttpError(400, `${at}: unknown approval level.`);
        const order = lv.map((x) => levels.findIndex((l) => l.code === x));
        if (order.some((o, k) => k > 0 && o <= order[k - 1])) throw new HttpError(400, `${at}: levels must go up in order (L1 first).`);
        return { from: money(r.from, at) as number, to: money(r.to, at, true), levels: lv };
    });
    checkBands(approval, 'Cost approval');
    // A higher amount never needs fewer approvers.
    approval.forEach((a, i) => {
        if (i > 0 && a.levels.length < approval[i - 1].levels.length) throw new HttpError(400, `Cost approval band ${i + 1}: a higher amount cannot need fewer approvers than the band below.`);
    });

    const c: Record<string, unknown> = isObj(body.controls) ? body.controls : {};
    const below = lockedProblems(c);
    if (below.length) throw new HttpError(400, `The MEMS standard does not allow this: ${below.join('; ')}.`);
    const controls: Controls = {
        requireApprovedVendor: true,
        budgetRequired: true,
        splitOrderDays: whole(c.splitOrderDays, 'Split order window', MIN_SPLIT_DAYS, 90),
        matchTolerancePct: Math.round((Number(c.matchTolerancePct) || 0) * 100) / 100,
        emergencyCeiling: money(c.emergencyCeiling, 'Emergency ceiling') as number,
        emergencyRatifyDays: whole(c.emergencyRatifyDays, 'Emergency ratification days', 1, LOCKED.maxRatifyDays),
        contractThreshold: money(c.contractThreshold, 'Written contract threshold') as number,
        conflictDeclarationFrom: money(c.conflictDeclarationFrom, 'Conflict of interest threshold') as number,
        tenderCommitteeMin: whole(c.tenderCommitteeMin, 'Tender committee size', LOCKED.minCommittee, 20),
        sealedFrom: money(c.sealedFrom ?? DEFAULT_CONTROLS.sealedFrom, 'Sealed prices from') as number,
        pettyCashLimit: money(c.pettyCashLimit ?? DEFAULT_CONTROLS.pettyCashLimit, 'Petty cash limit') as number,
        escalateAfterHours: whole(c.escalateAfterHours ?? DEFAULT_CONTROLS.escalateAfterHours, 'Hours before an approval escalates', 4, 336),
    };
    if (controls.matchTolerancePct < 0 || controls.matchTolerancePct > LOCKED.maxTolerancePct) throw new HttpError(400, `Invoice matching tolerance can be 0 to ${LOCKED.maxTolerancePct} percent.`);
    return { levels, sourcing, approval, controls };
}

/** The limits exactly as saved for a legal entity (its own currency), or null when it follows the organization's. */
export async function entityAuthority(orgId: string, leId: string): Promise<Authority | null> {
    const doc = leId && /^[A-Za-z0-9_-]{1,120}$/.test(leId) ? await getDoc(authorityPath(orgId, leId)) : null;
    if (!doc) return null;
    const d = doc.data;
    const parsed = readAuthority({ levels: d.levels, sourcing: d.sourcing, approval: d.approval, controls: lockedControls(isObj(d.controls) ? d.controls : {}) });
    return { ...parsed, legalEntityId: leId, version: Number(d.version) || 1, updatedAt: str(d.updatedAt), updatedBy: str(d.updatedBy) };
}
/**
 * The limits a purchase is checked against, in the organization currency. A legal entity with its own limits is
 * judged by them (converted at the latest rate); any other follows the organization's.
 */
export async function getAuthority(orgId: string, leId = ''): Promise<Authority> {
    const own = leId ? await entityAuthority(orgId, leId) : null;
    if (own) {
        const { entityOf, fxRate } = await import('./finCore');
        const [org, entity, le] = await Promise.all([getDoc(`organizations/${orgId}`), entityOf(orgId, leId), getDoc(`organizations/${orgId}/structure/${leId}`)]);
        const orgCurrency = str(org?.data.currencyCode);
        const attrs: Record<string, unknown> = isObj(le?.data.attributes) ? le!.data.attributes : {};
        const cur = entity.functionalCurrency || str(attrs.currencyCode) || orgCurrency;
        if (!orgCurrency || cur === orgCurrency) return own;
        const rate = await fxRate(cur, orgCurrency);
        const m = (n: number) => Math.round(n * rate * 100) / 100;
        const band = <T extends { from: number; to: number | null }>(b: T): T => ({ ...b, from: m(b.from), to: b.to === null ? null : m(b.to) });
        const c = own.controls;
        return { ...own, sourcing: own.sourcing.map(band), approval: own.approval.map(band), controls: { ...c, emergencyCeiling: m(c.emergencyCeiling), contractThreshold: m(c.contractThreshold), conflictDeclarationFrom: m(c.conflictDeclarationFrom), sealedFrom: m(c.sealedFrom), pettyCashLimit: m(c.pettyCashLimit) } };
    }
    const doc = await getDoc(authorityPath(orgId));
    if (!doc) return { levels: DEFAULT_LEVELS, sourcing: DEFAULT_SOURCING, approval: DEFAULT_APPROVAL, controls: lockedControls({}), version: 0, updatedAt: '', updatedBy: '' };
    const d = doc.data;
    const base = { levels: d.levels, sourcing: d.sourcing, approval: d.approval, controls: lockedControls(isObj(d.controls) ? d.controls : {}) };
    const parsed = readAuthority(base);
    return { ...parsed, version: Number(d.version) || 1, updatedAt: str(d.updatedAt), updatedBy: str(d.updatedBy) };
}

function bandOf<T extends { from: number; to: number | null }>(rows: T[], amount: number): T {
    return rows.find((r) => amount >= r.from && (r.to === null || amount < r.to)) ?? rows[rows.length - 1];
}

/** What the chart of authority requires for an amount. */
export function resolveAuthority(a: Authority, amount: number) {
    const s = bandOf(a.sourcing, amount);
    const p = bandOf(a.approval, amount);
    const title = new Map(a.levels.map((l) => [l.code, l.title]));
    const c = a.controls;
    return {
        amount,
        // The locked standard: at least three quotations at every value. Fewer always needs an approved waiver.
        sourcing: { ...s, minQuotes: Math.max(LOCKED.minQuotes, s.minQuotes), methodLabel: METHODS.find((m) => m.code === s.method)?.label ?? s.method },
        approval: { ...p, approvers: p.levels.length, titles: p.levels.map((x) => ({ code: x, title: title.get(x) ?? x })) },
        requires: {
            writtenContract: amount >= c.contractThreshold,
            conflictDeclaration: amount >= c.conflictDeclarationFrom,
            tenderCommittee: ['rft', 'open_tender'].includes(s.method) ? c.tenderCommitteeMin : 0,
            emergencyAllowed: amount <= c.emergencyCeiling,
            sealed: ['rft', 'open_tender'].includes(s.method) || amount >= c.sealedFrom,
        },
    };
}

/** Who approves at each level of an amount: the mapped job role and how many people hold it today. */
export async function describeApproval(orgId: string, a: Authority, resolved: ReturnType<typeof resolveAuthority>) {
    const [positions, users] = await Promise.all([listDocs(`organizations/${orgId}/positions`), orgUsers(orgId)]);
    const title = new Map(positions.map((p): [string, string] => [p.id, str(p.data.title)]));
    const day = nowIso().slice(0, 10);
    const holders = (code: string) =>
        users.filter((u) => str(u.data.status) !== 'disabled' && objs(u.data.assignments).some((x) => str(x.positionCode) === code && (!str(x.startsOn) || str(x.startsOn) <= day) && (!str(x.endsOn) || str(x.endsOn) >= day))).length;
    const mapped = new Map(a.levels.map((l): [string, string] => [l.code, l.positionCode]));
    return resolved.approval.titles.map((t) => {
        const positionCode = mapped.get(t.code) ?? '';
        return { ...t, positionCode, positionTitle: title.get(positionCode) ?? '', holders: positionCode ? holders(positionCode) : 0, viaReportingLine: t.code === 'L1' && !positionCode };
    });
}

function canViewPolicy(ctx: OrgContext) {
    return can(ctx, 'PRC.setup.view') || can(ctx, 'PRC.setup.manage') || can(ctx, 'PRC.authority.manage') || can(ctx, 'ADM.roles');
}

const reasonOf = (body: Record<string, unknown>) => {
    const r = str(body.reason).trim();
    if (r.length < 10 || r.length > 300) throw new HttpError(400, 'Give the reason for this change (10 to 300 characters).');
    return r;
};

export const procurementPolicyRoutes = {
    'POST /api/org/procurement/policy/get': [
        orgRoute('org.procurement.policy.get', null, async (ctx) => {
            requireProcurement(ctx);
            return { policy: await buyingPolicy(ctx.orgId), canManage: can(ctx, 'PRC.setup.manage'), canManageApproval: can(ctx, 'PRC.setup.manage') && can(ctx, 'PRC.authority.manage') };
        }),
    ],

    'POST /api/org/procurement/policy/save': [
        orgRoute('org.procurement.policy.save', 'PRC.setup.manage', async (ctx) => {
            requireProcurement(ctx);
            if (typeof ctx.body.directToCostCenters !== 'boolean') throw new HttpError(400, 'Choose whether materials can be bought for cost centers that are not warehouses.');
            const reason = reasonOf(ctx.body);
            const current = await buyingPolicy(ctx.orgId);
            if (Number(ctx.body.expectedVersion) !== current.version) throw new HttpError(409, 'Someone else changed the buying rules. Reload and try again.');
            let requirementApproval = current.requirementApproval;
            if (ctx.body.requirementApproval !== undefined) {
                const raw = (ctx.body.requirementApproval ?? {}) as Record<string, unknown>;
                if (!['approve', 'review_below'].includes(String(raw.mode))) throw new HttpError(400, 'Choose how purchase requirements reach procurement.');
                if (raw.mode === 'review_below') {
                    const t = Number(raw.threshold);
                    if (!Number.isFinite(t) || t <= 0 || t > 1e12) throw new HttpError(400, 'Enter the review limit as an amount greater than zero.');
                }
                requirementApproval = readRequirementApproval(raw);
            }
            const approvalChanged = JSON.stringify(requirementApproval) !== JSON.stringify(current.requirementApproval);
            // Relaxing or tightening an approval step is a chart-of-authority decision, kept apart from buying setup.
            if (approvalChanged && !can(ctx, 'PRC.authority.manage')) throw new HttpError(403, 'Changing the manager approval of purchase requirements needs the chart of authority permission.');
            const accountRule = ctx.body.accountRule === undefined ? current.accountRule : ctx.body.accountRule === 'require' ? 'require' : 'suggest';
            if (ctx.body.directToCostCenters === current.directToCostCenters && !approvalChanged && accountRule === current.accountRule) throw new HttpError(400, 'Nothing has changed.');
            const version = current.version + 1;
            const data = { directToCostCenters: ctx.body.directToCostCenters, requirementApproval: { ...requirementApproval }, accountRule, version, updatedAt: nowIso(), updatedBy: ctx.uid };
            await writeDoc(`${policyPath(ctx.orgId)}/versions/${version}`, { ...data, reason, previous: { directToCostCenters: current.directToCostCenters, requirementApproval: { ...current.requirementApproval }, accountRule: current.accountRule } }, { exists: false });
            await writeDoc(policyPath(ctx.orgId), data);
            const approvalText = requirementApproval.mode === 'approve' ? 'every purchase requirement needs the immediate manager\'s approval' : `requirements fully budgeted at or below ${requirementApproval.threshold} go to procurement with manager review; larger or unbudgeted ones need approval`;
            await record(ctx, 'org.procurement.policy.save', 'Buying rules', `Version ${version}: materials can be bought ${data.directToCostCenters ? 'for any cost center' : 'only for matching warehouses'}; ${approvalText}; the account Finance set for a category is ${accountRule === 'require' ? 'the only one allowed' : 'proposed'}. Reason: ${reason}`);
            return { ok: true, version };
        }),
    ],

    'POST /api/org/procurement/authority/tiers': [
        orgRoute('org.procurement.authority.tiers', null, async (ctx) => {
            requireProcurement(ctx);
            if (!canViewPolicy(ctx)) throw new HttpError(403, 'You do not have permission to view the chart of authority.');
            const entities = (await listDocs(`organizations/${ctx.orgId}/structure`)).filter((n) => str(n.data.level) === 'legal_entity' && str(n.data.status) !== 'inactive');
            const leId = str(ctx.body.legalEntityId);
            const le = leId ? entities.find((n) => n.id === leId) : null;
            if (leId && !le) throw new HttpError(404, 'Legal entity not found.');
            const own = le ? await entityAuthority(ctx.orgId, leId) : null;
            const attrs: Record<string, unknown> = isObj(le?.data.attributes) ? le!.data.attributes : {};
            const leCurrency = le ? (await (await import('./finCore')).entityOf(ctx.orgId, leId)).functionalCurrency || str(attrs.currencyCode) : '';
            // A legal entity without its own limits opens on the organization's bands, at version 0, ready to be set in its currency.
            const base = await getAuthority(ctx.orgId);
            return {
                authority: own ?? (le ? { ...base, legalEntityId: leId, version: 0 } : base), own: !!own, legalEntityId: leId, methods: METHODS, currency: leCurrency || str(ctx.org.data.currencyCode), canManage: can(ctx, 'PRC.authority.manage'),
                entities: await Promise.all(entities.map(async (n) => ({ id: n.id, code: str(n.data.code) || n.id, name: str(n.data.name) || n.id, own: !!(await getDoc(authorityPath(ctx.orgId, n.id))) }))),
                locked: { minQuotes: LOCKED.minQuotes, maxTolerancePct: LOCKED.maxTolerancePct, maxRatifyDays: LOCKED.maxRatifyDays, minCommittee: LOCKED.minCommittee, minSplitDays: MIN_SPLIT_DAYS },
            };
        }),
    ],

    'POST /api/org/procurement/authority/resolve': [
        orgRoute('org.procurement.authority.resolve', null, async (ctx) => {
            requireProcurement(ctx);
            if (!canViewPolicy(ctx) && !can(ctx, 'PRC.req.acknowledge') && !can(ctx, 'PRC.quotes.manage')) throw new HttpError(403, 'You do not have permission to check the chart of authority.');
            const amount = money(ctx.body.amount, 'Amount') as number;
            const authority = await getAuthority(ctx.orgId, str(ctx.body.legalEntityId));
            const resolved = resolveAuthority(authority, amount);
            return { ...resolved, approvers: await describeApproval(ctx.orgId, authority, resolved) };
        }),
    ],

    // Job roles of Organization design, to map each approval level to one.
    'POST /api/org/procurement/authority/positions': [
        orgRoute('org.procurement.authority.positions', null, async (ctx) => {
            requireProcurement(ctx);
            if (!canViewPolicy(ctx)) throw new HttpError(403, 'You do not have permission to view the chart of authority.');
            const list = await listDocs(`organizations/${ctx.orgId}/positions`);
            return { positions: list.map((p) => ({ code: p.id, title: str(p.data.title) || p.id, parentCode: str(p.data.parentCode) })).sort((a, b) => a.title.localeCompare(b.title)) };
        }),
    ],

    'POST /api/org/procurement/authority/save': [
        orgRoute('org.procurement.authority.save', 'PRC.authority.manage', async (ctx) => {
            requireProcurement(ctx);
            const reason = reasonOf(ctx.body);
            const next = readAuthority(ctx.body);
            const known = new Set((await listDocs(`organizations/${ctx.orgId}/positions`)).map((p) => p.id));
            for (const l of next.levels) if (l.positionCode && !known.has(l.positionCode)) throw new HttpError(400, `Level ${l.code}: the chosen job role does not exist in Organization design.`);
            const used = new Set(next.approval.flatMap((b) => b.levels));
            const unmapped = next.levels.filter((l) => used.has(l.code) && l.code !== 'L1' && !l.positionCode).map((l) => l.code);
            const leId = str(ctx.body.legalEntityId);
            if (leId) {
                const le = await getDoc(`organizations/${ctx.orgId}/structure/${leId}`);
                if (!le || str(le.data.level) !== 'legal_entity' || str(le.data.status) === 'inactive') throw new HttpError(404, 'Legal entity not found.');
            }
            const current = leId ? (await entityAuthority(ctx.orgId, leId)) ?? { ...(await getAuthority(ctx.orgId)), version: 0 } : await getAuthority(ctx.orgId);
            if (Number(ctx.body.expectedVersion) !== current.version) throw new HttpError(409, 'Someone else changed the chart of authority. Reload and apply your changes again.');
            const before = JSON.stringify({ l: current.levels, s: current.sourcing, a: current.approval, c: current.controls });
            const after = JSON.stringify({ l: next.levels, s: next.sourcing, a: next.approval, c: next.controls });
            if (before === after && current.version > 0) throw new HttpError(400, 'Nothing has changed.');
            const version = current.version + 1;
            const data = { ...next, version, updatedAt: nowIso(), updatedBy: ctx.uid, ...(leId ? { legalEntityId: leId } : {}) };
            await writeDoc(`${authorityPath(ctx.orgId, leId)}/versions/${version}`, { ...data, reason }, { exists: false });
            await writeDoc(authorityPath(ctx.orgId, leId), data);
            await record(ctx, 'org.procurement.authority.save', leId ? `Chart of authority of ${leId}` : 'Chart of authority', `Version ${version}: ${next.sourcing.length} sourcing bands, ${next.approval.length} cost approval bands. Reason: ${reason}`);
            return { ok: true, version, unmapped };
        }),
    ],
};
