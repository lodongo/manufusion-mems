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
    verifyView: 'AST.verify.view', verifyManage: 'AST.verify.manage', verifyApprove: 'AST.verify.approve', scan: 'AST.verify.scan', label: 'AST.label.issue', install: 'AST.label.install',
    transferRequest: 'AST.transfer.request', transferApprove: 'AST.transfer.approve', transferExecute: 'AST.transfer.execute',
} as const;

// ----- Verification: configurations → sessions → count documents (the stock-take structure) -----
//
// A configuration holds the kind of count, its scope, sampling, documents and frequency. A session is planned from a
// configuration, approved independently and started (the sample is frozen). The sample is split into count documents
// by register location; each document has 1–3 independent sheets counted by different counters. A document is printed,
// confirmed printed, counted by scanning, submitted with the signed sheet, then accepted by a supervisor: lines picked
// for recount (and lines whose sheets disagree) go to a recount document; the rest is posted, through the chart of
// authority when assets are missing. Posting provides for every asset that was not seen (no count, no verification:
// the asset is treated as not existing) and releases the provision of any asset found again. The session closes by
// itself once every document is closed.

export const SESSION_STATUS: Record<string, [string, 'brand' | 'warn' | 'danger' | 'muted']> = {
    draft: ['Draft', 'muted'], submitted: ['Awaiting approval of the plan', 'warn'], approved: ['Approved, not started', 'brand'], in_progress: ['Counting', 'brand'],
    closed: ['Closed', 'muted'], rejected: ['Rejected', 'danger'], cancelled: ['Cancelled', 'muted'],
    // Earlier single-document counts.
    counted: ['Counting closed (earlier format)', 'warn'], reported: ['Report awaiting approval (earlier format)', 'warn'], pending_approval: ['At the chart of authority (earlier format)', 'warn'],
};
/** Kept for screens and adapters written against the earlier name. */
export const CAMPAIGN_STATUS = SESSION_STATUS;
export const DOC_STATUS: Record<string, [string, 'brand' | 'warn' | 'danger' | 'muted']> = {
    created: ['Created', 'muted'], printed: ['Printed', 'brand'], counting: ['Counting', 'brand'], submitted: ['Counted, awaiting acceptance', 'warn'], pending_approval: ['At the chart of authority', 'warn'],
    approved: ['Approved, posting failed', 'danger'], posted: ['Posted and closed', 'muted'], recounted: ['Recounted', 'muted'], cancelled: ['Cancelled', 'muted'],
};
export const DOC_CLOSED = ['posted', 'recounted', 'cancelled'];
export const ITEM_STATUS: Record<string, [string, 'brand' | 'warn' | 'danger' | 'muted']> = {
    pending: ['Not counted yet', 'muted'], found: ['Found as recorded', 'brand'], found_elsewhere: ['Found at another location', 'warn'], found_no_label: ['Found, label missing or unreadable', 'warn'],
    condition: ['Found, condition worse than recorded', 'warn'], unexpected: ['Found, not on this document', 'warn'], recount: ['Sheets disagree: recount', 'warn'], missing: ['Not counted: provided for', 'danger'],
};
/** Item results that need a supervisor's resolution before the document is accepted (missing assets are provided for instead). */
export const EXCEPTIONS = ['found_elsewhere', 'found_no_label', 'condition', 'unexpected'];
export const FOUND = ['found', 'found_elsewhere', 'found_no_label', 'condition'];

export const FREQUENCY_MONTHS: Record<string, number> = { none: 0, monthly: 1, quarterly: 3, semiannual: 6, annual: 12 };
export interface VerifyConfig {
    name: string; type: string; scopeNodes: string[]; classes: string[]; criticality: string[]; sampling: 'all' | 'random' | 'criticality'; samplePct: number;
    blind: boolean; photo: 'every_scan' | 'exceptions'; geo: boolean; assetsPerDoc: number; sheets: number; docsCreation: 'automatic' | 'manual'; durationDays: number;
    frequency: 'none' | 'monthly' | 'quarterly' | 'semiannual' | 'annual'; objective: string; counters: string[]; supervisors: string[]; active: boolean;
}
export interface CampaignPlan extends Omit<VerifyConfig, 'name' | 'durationDays' | 'frequency' | 'active'> {
    title: string; start: string; end: string; config: string; configName: string;
}
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const s = (v: unknown) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const arr = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(s).filter(Boolean))] : []);
const int = (v: unknown, lo: number, hi: number, dflt: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : dflt; };
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** The next session date of a periodic configuration: the last start plus its frequency ('' when not periodic). */
export function nextDue(frequency: string, lastStart: string, created: string): string {
    const m = FREQUENCY_MONTHS[frequency] ?? 0;
    if (!m) return '';
    const base = lastStart || created.slice(0, 10);
    if (!DATE.test(base)) return '';
    const d = new Date(`${base}T00:00:00Z`);
    if (!lastStart) return base;
    d.setUTCMonth(d.getUTCMonth() + m);
    return d.toISOString().slice(0, 10);
}

export interface TeamRules { users: Set<string>; superAdmins: Set<string>; sheets: number }
/** Counters and supervisors. Only the organization super administrator may be both on the same count (audited); each sheet of a document needs a different counter. */
export function cleanTeam(counters: string[], supervisors: string[], ok: TeamRules) {
    if (!counters.length || counters.length > 30 || counters.some((u) => !ok.users.has(u))) throw new Error('Name 1 to 30 counters.');
    if (!supervisors.length || supervisors.length > 10 || supervisors.some((u) => !ok.users.has(u))) throw new Error('Name 1 to 10 supervisors.');
    const both = counters.filter((u) => supervisors.includes(u));
    if (both.some((u) => !ok.superAdmins.has(u))) throw new Error('Only the organization super administrator may be both a counter and a supervisor; the supervisor accepts the counters\' work.');
    if (counters.length < ok.sheets) throw new Error(`Each sheet of a document is counted by a different person: name at least ${ok.sheets} counters.`);
    return { dual: both };
}

/** Validates a configuration (ISO 19011: objective, scope, criteria; COSO: periodic count). */
export function cleanConfig(raw: Record<string, unknown>, ok: { types: string[]; users: Set<string>; nodes: Set<string>; superAdmins: Set<string> }): VerifyConfig {
    const c: VerifyConfig = {
        name: s(raw.name).trim(), type: s(raw.type), scopeNodes: arr(raw.scopeNodes), classes: arr(raw.classes), criticality: arr(raw.criticality).filter((x) => ['A', 'B', 'C', 'D', 'unrated'].includes(x)),
        sampling: (['all', 'random', 'criticality'].includes(s(raw.sampling)) ? s(raw.sampling) : 'all') as VerifyConfig['sampling'], samplePct: Number(raw.samplePct) || 0,
        blind: raw.blind === true, photo: s(raw.photo) === 'exceptions' ? 'exceptions' : 'every_scan', geo: raw.geo === true,
        assetsPerDoc: int(raw.assetsPerDoc, 5, 200, 0), sheets: int(raw.sheets, 1, 3, 0), docsCreation: s(raw.docsCreation) === 'manual' ? 'manual' : 'automatic', durationDays: int(raw.durationDays, 1, 60, 0),
        frequency: (Object.keys(FREQUENCY_MONTHS).includes(s(raw.frequency)) ? s(raw.frequency) : 'none') as VerifyConfig['frequency'], objective: s(raw.objective).trim(),
        counters: arr(raw.counters), supervisors: arr(raw.supervisors), active: raw.active !== false,
    };
    if (c.name.length < 5 || c.name.length > 120) throw new Error('Name the configuration (5 to 120 characters).');
    if (!ok.types.includes(c.type)) throw new Error('Choose the type of verification.');
    if (c.objective.length < 20 || c.objective.length > 2000) throw new Error('State the objective and criteria (20 to 2,000 characters).');
    if (!c.scopeNodes.length || c.scopeNodes.length > 40 || c.scopeNodes.some((n) => !ok.nodes.has(n))) throw new Error('Choose 1 to 40 locations inside your scope.');
    if (c.sampling !== 'all' && (c.samplePct < 5 || c.samplePct > 100)) throw new Error('The sample must be 5% to 100%.');
    if (!c.assetsPerDoc) throw new Error('Assets per count document: 5 to 200.');
    if (!c.sheets) throw new Error('Sheets per count document: 1 to 3.');
    if (!c.durationDays) throw new Error('Duration: 1 to 60 days.');
    cleanTeam(c.counters, c.supervisors, { users: ok.users, superAdmins: ok.superAdmins, sheets: c.sheets });
    return c;
}

/** A session plan from a configuration: the window follows the duration; the team may be changed for the session. */
export function planFromConfig(code: string, c: VerifyConfig, raw: Record<string, unknown>, ok: { users: Set<string>; superAdmins: Set<string>; today: string }): CampaignPlan {
    const start = s(raw.start).slice(0, 10);
    if (!DATE.test(start)) throw new Error('Choose the start date.');
    if (start < ok.today) throw new Error('The session cannot start in the past.');
    const counters = arr(raw.counters).length ? arr(raw.counters) : c.counters, supervisors = arr(raw.supervisors).length ? arr(raw.supervisors) : c.supervisors;
    cleanTeam(counters, supervisors, { users: ok.users, superAdmins: ok.superAdmins, sheets: c.sheets });
    const title = s(raw.title).trim() || `${c.name} · ${start}`;
    if (title.length < 5 || title.length > 140) throw new Error('Give the session a title (5 to 140 characters).');
    const { name, durationDays, frequency, active, ...rest } = c;
    void active; void frequency;
    return { ...rest, counters, supervisors, title, start, end: addDays(start, durationDays - 1), config: code, configName: name };
}

/** Earlier single-document plans (kept so they can be read). */
export function cleanPlan(raw: Record<string, unknown>, ok: { types: string[]; users: Set<string>; nodes: Set<string>; today: string; superAdmins?: Set<string> }): CampaignPlan {
    const c = cleanConfig({ ...raw, name: raw.title, assetsPerDoc: raw.assetsPerDoc ?? 50, sheets: raw.sheets ?? 1, durationDays: 1 }, { ...ok, superAdmins: ok.superAdmins ?? new Set() });
    const start = s(raw.start).slice(0, 10), end = s(raw.end).slice(0, 10);
    if (!DATE.test(start) || !DATE.test(end) || end < start) throw new Error('Choose the counting window (start and end dates).');
    if (end < ok.today) throw new Error('The counting window has already ended.');
    const { name, durationDays, frequency, active, ...rest } = c;
    void durationDays; void frequency; void active;
    return { ...rest, title: name, start, end, config: '', configName: '' };
}

export interface DocPlan { code: string; seq: number; nodeId: string; location: string; tags: string[]; sheets: Array<{ key: string; counter: string }> }
/** Splits the frozen sample into count documents by register location, `perDoc` assets each, and gives each sheet a different counter (round robin). */
export function planDocs(items: Array<{ tag: string; nodeId: string; location: string }>, perDoc: number, sheets: number, counters: string[], session: string, firstSeq = 1): DocPlan[] {
    const byNode = new Map<string, { location: string; tags: string[] }>();
    for (const i of [...items].sort((a, b) => a.location.localeCompare(b.location) || a.tag.localeCompare(b.tag))) {
        const g = byNode.get(i.nodeId) ?? { location: i.location, tags: [] };
        g.tags.push(i.tag); byNode.set(i.nodeId, g);
    }
    const out: DocPlan[] = [];
    let seq = firstSeq, slot = 0;
    for (const [nodeId, g] of byNode) for (let k = 0; k < g.tags.length; k += perDoc) {
        const keys = ['A', 'B', 'C'].slice(0, Math.max(1, Math.min(3, sheets)));
        out.push({ code: `${session}_D${String(seq).padStart(3, '0')}`, seq, nodeId, location: g.location, tags: g.tags.slice(k, k + perDoc),
            sheets: keys.map((key, j) => ({ key, counter: counters[(slot + j) % counters.length] })) });
        seq++; slot += keys.length;
    }
    return out;
}

const WORST = ['condition', 'found_elsewhere', 'found_no_label', 'found'];
/** The result of an item on its document from the independent sheets: agreed result, not seen (missing, or found on another document), or a mandatory recount when the sheets disagree. */
export function evaluateItem(item: { expected: boolean; doc: string; scans: Record<string, { result: string }> }, docCode: string, sheetKeys: string[]): { status: string; recount: boolean } {
    const keys = Object.keys(item.scans);
    if (!item.expected) return { status: 'unexpected', recount: false };
    const own = sheetKeys.map((k) => item.scans[`${docCode}:${k}`]?.result ?? '');
    const seen = own.filter(Boolean);
    const elsewhere = keys.some((k) => !k.startsWith(`${docCode}:`));
    if (!seen.length) return { status: elsewhere ? 'found_elsewhere' : 'missing', recount: false };
    if (seen.length < sheetKeys.length) return { status: 'recount', recount: true };
    return { status: WORST.find((w) => seen.includes(w)) ?? seen[0], recount: false };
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
    const located = items.filter((i) => FOUND.includes(i.status)).length;
    const exceptions = items.filter((i) => EXCEPTIONS.includes(i.status));
    const missingValue = by('missing').reduce((a, i) => a + (i.carrying ?? 0), 0);
    return {
        expected, located, pending: by('pending').length, found: by('found').length, elsewhere: by('found_elsewhere').length, noLabel: by('found_no_label').length, condition: by('condition').length,
        unexpected: by('unexpected').length, recount: by('recount').length, missing: by('missing').length, missingValue: Math.round(missingValue * 100) / 100,
        exceptions: exceptions.length, unresolved: exceptions.filter((i) => !i.resolution).length,
        // Existence: share of the expected assets physically seen. Accuracy: share seen exactly as recorded.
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
