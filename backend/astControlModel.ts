// ---------------------------------------------------------------------------
// Asset control: physical verification and audit, transfers and movements, and the scanning rules they share.
// Pure rules (no database).
//
// Standards applied:
//   ISO 55001 7.5/7.6 (asset information), 8.1 (operational control), 9.1 (monitoring), 9.2 (internal audit)
//   ISO 19011 (audit programme, scope, criteria, findings), ISA 530 (audit sampling), COSO 2013 (physical control over
//   assets, periodic count and reconciliation, segregation of duties), IIA Standards (independence of the verifier)
//   IAS 16 (existence; transfers between cost centers carry the asset at its carrying amount)
//   ISO/IEC 18004 (QR) and ISO/IEC 15417 (Code 128) labels; GS1 asset identification practice (one identifier per asset)
// ---------------------------------------------------------------------------

export type ControlListKey = 'astVerificationTypes' | 'astVarianceResolutions' | 'astTransferReasons' | 'astLabelReasons';
export const CONTROL_LIST_KEYS: ControlListKey[] = ['astVerificationTypes', 'astVarianceResolutions', 'astTransferReasons', 'astLabelReasons'];

export const CONTROL_PERM = {
    verifyView: 'AST.verify.view', verifyManage: 'AST.verify.manage', verifyApprove: 'AST.verify.approve', scan: 'AST.verify.scan', label: 'AST.label.issue',
    transferRequest: 'AST.transfer.request', transferApprove: 'AST.transfer.approve', transferExecute: 'AST.transfer.execute',
} as const;

// ----- Verification campaigns -----

export const CAMPAIGN_STATUS: Record<string, [string, 'brand' | 'warn' | 'danger' | 'muted']> = {
    draft: ['Draft', 'muted'], submitted: ['Awaiting approval of the plan', 'warn'], approved: ['Approved, not started', 'brand'], in_progress: ['Counting', 'brand'],
    counted: ['Counting closed, reconciling', 'warn'], reported: ['Report awaiting approval', 'warn'], pending_approval: ['Report at the chart of authority', 'warn'],
    closed: ['Closed', 'muted'], rejected: ['Rejected', 'danger'], cancelled: ['Cancelled', 'muted'],
};
export const ITEM_STATUS: Record<string, [string, 'brand' | 'warn' | 'danger' | 'muted']> = {
    pending: ['Not yet found', 'muted'], found: ['Found as recorded', 'brand'], found_elsewhere: ['Found at another location', 'warn'], found_no_label: ['Found, label missing or unreadable', 'warn'],
    condition: ['Found, condition worse than recorded', 'warn'], unexpected: ['Found, not in this count', 'warn'], missing: ['Missing', 'danger'],
};
/** Item results that need a supervisor's resolution before the count can be reported. */
export const EXCEPTIONS = ['found_elsewhere', 'found_no_label', 'condition', 'unexpected', 'missing'];

export interface CampaignPlan {
    title: string; type: string; scopeNodes: string[]; classes: string[]; criticality: string[]; sampling: 'all' | 'random' | 'criticality'; samplePct: number;
    blind: boolean; photo: 'every_scan' | 'exceptions'; geo: boolean; start: string; end: string; counters: string[]; supervisors: string[]; objective: string;
}
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const s = (v: unknown) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const arr = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(s).filter(Boolean))] : []);

/** Validates a verification plan (ISO 19011: objective, scope, criteria, team, timing). */
export function cleanPlan(raw: Record<string, unknown>, ok: { types: string[]; users: Set<string>; nodes: Set<string>; today: string }): CampaignPlan {
    const p: CampaignPlan = {
        title: s(raw.title).trim(), type: s(raw.type), scopeNodes: arr(raw.scopeNodes), classes: arr(raw.classes), criticality: arr(raw.criticality).filter((c) => ['A', 'B', 'C', 'D', 'unrated'].includes(c)),
        sampling: (['all', 'random', 'criticality'].includes(s(raw.sampling)) ? s(raw.sampling) : 'all') as CampaignPlan['sampling'], samplePct: Number(raw.samplePct) || 0,
        blind: raw.blind === true, photo: s(raw.photo) === 'exceptions' ? 'exceptions' : 'every_scan', geo: raw.geo === true, start: s(raw.start).slice(0, 10), end: s(raw.end).slice(0, 10),
        counters: arr(raw.counters), supervisors: arr(raw.supervisors), objective: s(raw.objective).trim(),
    };
    if (p.title.length < 5 || p.title.length > 120) throw new Error('Give the count a title (5 to 120 characters).');
    if (!ok.types.includes(p.type)) throw new Error('Choose the type of verification.');
    if (p.objective.length < 20 || p.objective.length > 2000) throw new Error('State the objective and criteria (20 to 2,000 characters).');
    if (!p.scopeNodes.length || p.scopeNodes.length > 40 || p.scopeNodes.some((n) => !ok.nodes.has(n))) throw new Error('Choose 1 to 40 locations inside your scope.');
    if (!DATE.test(p.start) || !DATE.test(p.end) || p.end < p.start) throw new Error('Choose the counting window (start and end dates).');
    if (p.end < ok.today) throw new Error('The counting window has already ended.');
    if (p.sampling !== 'all' && (p.samplePct < 5 || p.samplePct > 100)) throw new Error('The sample must be 5% to 100%.');
    if (!p.counters.length || p.counters.length > 30 || p.counters.some((u) => !ok.users.has(u))) throw new Error('Name 1 to 30 counters.');
    if (!p.supervisors.length || p.supervisors.length > 10 || p.supervisors.some((u) => !ok.users.has(u))) throw new Error('Name 1 to 10 supervisors.');
    if (p.counters.some((u) => p.supervisors.includes(u))) throw new Error('A supervisor cannot also count: the supervisor resolves the counters\' findings.');
    return p;
}

/** A repeatable pseudo-random number from a seed (the sample can be re-derived and checked). */
export function seeded(seed: string) {
    let h = 2166136261;
    for (const ch of seed) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 1_000_000) / 1_000_000; };
}
export interface Candidate { tag: string; cls: string; classCode: string }
/** The assets to count: every asset in scope, a random sample (ISA 530), or every class A and B asset plus a sample of the rest. */
export function selectSample(c: Candidate[], plan: Pick<CampaignPlan, 'sampling' | 'samplePct' | 'classes' | 'criticality'>, seed: string): string[] {
    let pool = c.filter((x) => (!plan.classes.length || plan.classes.includes(x.classCode)) && (!plan.criticality.length || plan.criticality.includes(x.cls || 'unrated')));
    pool = [...pool].sort((a, b) => a.tag.localeCompare(b.tag));
    if (plan.sampling === 'all') return pool.map((x) => x.tag);
    const rnd = seeded(seed);
    const pick = (list: Candidate[]) => { const n = Math.max(1, Math.ceil((list.length * plan.samplePct) / 100)); return [...list].map((x) => ({ x, r: rnd() })).sort((a, b) => a.r - b.r).slice(0, Math.min(n, list.length)).map((y) => y.x.tag); };
    if (plan.sampling === 'random') return pick(pool).sort();
    const high = pool.filter((x) => x.cls === 'A' || x.cls === 'B').map((x) => x.tag);
    const rest = pool.filter((x) => x.cls !== 'A' && x.cls !== 'B');
    return [...high, ...(rest.length ? pick(rest) : [])].sort();
}

/** The result of one scan against the count: as recorded, elsewhere, worse condition, or not in this count. */
export function scanResult(x: { expected: boolean; assetNode: string; atNodeChain: string[]; assetChainHasAt: boolean; grade: number | null; recordedGrade: number | null }): string {
    if (!x.expected) return 'unexpected';
    if (!x.assetChainHasAt) return 'found_elsewhere';
    if (x.grade !== null && x.recordedGrade !== null && x.grade > x.recordedGrade) return 'condition';
    return 'found';
}

export interface ItemLite { status: string; carrying: number | null; resolution: unknown }
export function campaignSummary(items: ItemLite[]) {
    const by = (st: string) => items.filter((i) => i.status === st);
    const expected = items.filter((i) => i.status !== 'unexpected').length;
    const located = items.filter((i) => !['pending', 'missing', 'unexpected'].includes(i.status)).length;
    const exceptions = items.filter((i) => EXCEPTIONS.includes(i.status));
    const missingValue = by('missing').reduce((a, i) => a + (i.carrying ?? 0), 0);
    return {
        expected, located, pending: by('pending').length, found: by('found').length, elsewhere: by('found_elsewhere').length, noLabel: by('found_no_label').length, condition: by('condition').length,
        unexpected: by('unexpected').length, missing: by('missing').length, missingValue: Math.round(missingValue * 100) / 100,
        exceptions: exceptions.length, unresolved: exceptions.filter((i) => !i.resolution).length,
        // Existence rate: share of the expected assets that were physically seen. Accuracy: share seen exactly as recorded.
        existencePct: expected ? Math.round((1000 * located) / expected) / 10 : null, accuracyPct: expected ? Math.round((1000 * by('found').length) / expected) / 10 : null,
    };
}

// ----- Transfers and movements -----

export type TransferKind = 'move' | 'loan' | 'repair';
/** Type code from where the asset goes (ATT codes are fixed; their labels are MEMS metadata). */
export function transferType(kind: TransferKind, from: { cc: string; site: string; le: string; node: string }, to: { cc: string; site: string; le: string; node: string } | null): string {
    if (kind === 'loan') return 'ATT-005';
    if (kind === 'repair') return 'ATT-006';
    if (!to) throw new Error('Choose the destination.');
    if (to.le && from.le && to.le !== from.le) return 'ATT-004';
    if (to.site && from.site && to.site !== from.site) return 'ATT-003';
    if (to.cc !== from.cc || to.node !== from.node) return to.cc === from.cc ? 'ATT-001' : 'ATT-002';
    return 'ATT-001';
}
export const TRANSFER_TYPES: Record<string, string> = { 'ATT-001': 'Relocation within the cost center', 'ATT-002': 'Transfer to another cost center', 'ATT-003': 'Transfer to another site', 'ATT-004': 'Transfer to another legal entity', 'ATT-005': 'Loan (temporary)', 'ATT-006': 'Sent out for repair' };
/** Transfers that move the asset between cost centers, sites or legal entities carry its value: chart of authority. */
export const needsAuthority = (type: string) => ['ATT-002', 'ATT-003', 'ATT-004'].includes(type);

export interface Leg { key: string; label: string; at: 'source' | 'destination'; after: string }
/** The custody chain of each kind of transfer: every leg is a scan of every asset by someone at that end. */
export const LEGS: Record<TransferKind, Leg[]> = {
    move: [{ key: 'dispatch', label: 'Dispatch scan at the source', at: 'source', after: 'in_transit' }, { key: 'receive', label: 'Receipt scan at the destination', at: 'destination', after: 'completed' }],
    loan: [{ key: 'dispatch', label: 'Dispatch scan at the source', at: 'source', after: 'in_transit' }, { key: 'receive', label: 'Receipt scan at the borrower', at: 'destination', after: 'on_loan' },
        { key: 'return_dispatch', label: 'Return dispatch scan at the borrower', at: 'destination', after: 'returning' }, { key: 'return_receive', label: 'Return receipt scan at the source', at: 'source', after: 'completed' }],
    repair: [{ key: 'dispatch', label: 'Dispatch scan to the repairer', at: 'source', after: 'on_loan' }, { key: 'return_receive', label: 'Receipt scan when it comes back', at: 'source', after: 'completed' }],
};
export const TRANSFER_STATUS: Record<string, [string, 'brand' | 'warn' | 'danger' | 'muted']> = {
    draft: ['Draft', 'muted'], pending_release: ['Awaiting release at the source', 'warn'], pending_acceptance: ['Awaiting acceptance at the destination', 'warn'], pending_approval: ['At the chart of authority', 'warn'],
    approved: ['Approved, ready to dispatch', 'brand'], in_transit: ['In transit', 'brand'], on_loan: ['Out (on loan or at the repairer)', 'brand'], returning: ['Returning', 'brand'],
    completed: ['Completed', 'muted'], rejected: ['Rejected', 'danger'], cancelled: ['Cancelled', 'muted'],
};
export const MOVING = ['approved', 'in_transit', 'on_loan', 'returning'];
/** The leg that is due now: the first after `approved`, then the one after the status the last leg reached. */
export function currentLeg(kind: TransferKind, status: string): Leg | null {
    if (!MOVING.includes(status)) return null;
    const legs = LEGS[kind];
    const i = status === 'approved' ? 0 : legs.findIndex((l) => l.after === status) + 1;
    return i > 0 || status === 'approved' ? legs[i] ?? null : null;
}
/** Status after scanning `done` assets of `total` on a leg. */
export const statusAfterLeg = (kind: TransferKind, leg: string, done: number, total: number, status: string) => (done >= total ? LEGS[kind].find((l) => l.key === leg)!.after : status);
