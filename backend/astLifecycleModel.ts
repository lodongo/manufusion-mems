// ---------------------------------------------------------------------------
// Asset Management (AST): asset lifecycle model.
//
// Pure functions only (no database), so the rules can be tested on their own.
//
// The lifecycle statuses are universal: MEMS admin manages them in
//   module_workspaces/AST/metadata/lifecycleStatuses
// and every organization uses the same list. Each status belongs to one lifecycle phase
// aligned to ISO 55000/55001/55002 and IEC 60300-1 (plan, acquire, commission, operate,
// maintain, renew, preserve, decommission, dispose).
//
// An asset's lifecycle status is separate from its register workflow status
// (draft, pending_approval, active, ...). Only approved assets count in the asset base.
// Changing the lifecycle status of an asset needs approval (maker-checker).
// ---------------------------------------------------------------------------

export type Obj = Record<string, unknown>;

export const LIFECYCLE_PHASES = [
    { code: 'plan', label: 'Plan', iso: 'ISO 55001 6.2 · ISO 55002 lifecycle planning', hint: 'Need identified; options and whole-life cost being assessed.' },
    { code: 'acquire', label: 'Acquire', iso: 'ISO 55001 8.1 · IEC 60300-1 acquisition', hint: 'Bought, built or being received; not yet in use.' },
    { code: 'commission', label: 'Install & commission', iso: 'ISO 55001 8.1 · 8.2 management of change', hint: 'Installed, tested and accepted before handover to operations.' },
    { code: 'operate', label: 'Operate', iso: 'ISO 55001 8.1 · 9.1 performance', hint: 'Available to deliver value: in use, on standby or idle.' },
    { code: 'maintain', label: 'Maintain', iso: 'ISO 55001 8.1 · 10.2 preventive action', hint: 'Temporarily out of service for maintenance or repair.' },
    { code: 'renew', label: 'Renew & modify', iso: 'ISO 55001 8.2 management of change', hint: 'Upgraded, refurbished or life-extended.' },
    { code: 'preserve', label: 'Preserve', iso: 'ISO 55002 lifecycle · risk 6.2.2', hint: 'Mothballed or laid up and preserved for later use.' },
    { code: 'decommission', label: 'Decommission', iso: 'ISO 55001 8.1 · 8.2', hint: 'Safely withdrawn, isolated and made safe.' },
    { code: 'dispose', label: 'Dispose', iso: 'ISO 55001 8.1 · IEC 60300-1 disposal', hint: 'Awaiting disposal, or sold, scrapped or retired.' },
] as const;
export const PHASE_CODES: readonly string[] = LIFECYCLE_PHASES.map((p) => p.code);

/** Register workflow statuses an organization can hold. A lifecycle status may name some as its defaults. */
export const REGISTER_STATUSES = ['active', 'change_pending', 'disposal_pending', 'lifecycle_pending', 'validation_pending', 'disposed'] as const;

export interface LifecycleStatus {
    code: string;
    label: string;
    phase: string;
    description: string;
    color: string;
    active: boolean;
    /** Counts in the asset base (quantity and value). */
    inAssetBase: boolean;
    /** Set only by the system (for example by an approved disposal), never by a lifecycle change request. */
    systemOnly: boolean;
    /** Register workflow statuses that take this lifecycle status when none was approved for the asset. */
    registerDefaults: string[];
    /** Lifecycle statuses an asset may move to from this one. */
    allowedNext: string[];
    iso: string;
    sort: number;
}

const S = (code: string, label: string, phase: string, color: string, inAssetBase: boolean, allowedNext: string[], description: string, iso: string, extra: Partial<LifecycleStatus> = {}): LifecycleStatus => ({
    code, label, phase, description, color, active: true, inAssetBase, systemOnly: false, registerDefaults: [], allowedNext, iso, sort: Number(code.slice(4)) * 10, ...extra,
});

/** MEMS default lifecycle statuses. Codes are permanent: they can be disabled, never removed or renumbered. */
export const DEFAULT_LIFECYCLE_STATUSES: LifecycleStatus[] = [
    S('ALS-001', 'Planned', 'plan', '#64748B', false, ['ALS-002', 'ALS-013'], 'Need identified and approved for planning; no commitment yet.', 'ISO 55001 6.2.2 asset management plans'),
    S('ALS-002', 'Under acquisition', 'acquire', '#2563EB', true, ['ALS-003', 'ALS-004', 'ALS-013'], 'Ordered, being built or being received (capital work in progress).', 'ISO 55001 8.1 · 8.3 outsourcing'),
    S('ALS-003', 'Received, awaiting installation', 'acquire', '#0EA5E9', true, ['ALS-004', 'ALS-012'], 'On site and accepted from the supplier, not yet installed.', 'ISO 55001 8.1 operational control'),
    S('ALS-004', 'Installation & commissioning', 'commission', '#7C3AED', true, ['ALS-005', 'ALS-006', 'ALS-003'], 'Being installed, tested and commissioned before handover.', 'ISO 55001 8.1 · 8.2 management of change', { registerDefaults: ['validation_pending'] }),
    S('ALS-005', 'In service (active use)', 'operate', '#16A34A', true, ['ALS-006', 'ALS-007', 'ALS-008', 'ALS-009', 'ALS-010', 'ALS-011', 'ALS-012'], 'Operating and delivering value.', 'ISO 55001 8.1 · 9.1 monitoring and measurement', { registerDefaults: ['active', 'change_pending', 'disposal_pending', 'lifecycle_pending'] }),
    S('ALS-006', 'Standby (operational reserve)', 'operate', '#059669', true, ['ALS-005', 'ALS-007', 'ALS-008', 'ALS-010', 'ALS-011'], 'Ready to run on demand as a duty or redundancy backup.', 'ISO 55001 6.2.2 · risk-based redundancy'),
    S('ALS-007', 'Idle (available, not used)', 'operate', '#CA8A04', true, ['ALS-005', 'ALS-006', 'ALS-008', 'ALS-010', 'ALS-011', 'ALS-012'], 'Serviceable but not needed by operations; review for redeployment or disposal.', 'ISO 55001 9.1 · ISO 55000 value'),
    S('ALS-008', 'Under maintenance or repair', 'maintain', '#EA580C', true, ['ALS-005', 'ALS-006', 'ALS-007', 'ALS-011'], 'Temporarily out of service for maintenance, repair or overhaul.', 'ISO 55001 8.1 · 10.1 nonconformity and corrective action'),
    S('ALS-009', 'Under modification or refurbishment', 'renew', '#DB2777', true, ['ALS-004', 'ALS-005', 'ALS-011'], 'Being upgraded, rebuilt or life-extended.', 'ISO 55001 8.2 management of change'),
    S('ALS-010', 'Mothballed (preserved)', 'preserve', '#475569', true, ['ALS-004', 'ALS-005', 'ALS-011', 'ALS-012'], 'Laid up and preserved for possible later use, with a preservation plan.', 'ISO 55002 lifecycle · ISO 55001 6.1 risk'),
    S('ALS-011', 'Decommissioned', 'decommission', '#B91C1C', true, ['ALS-012', 'ALS-004'], 'Withdrawn, isolated and made safe; no longer able to operate.', 'ISO 55001 8.1 · 8.2'),
    S('ALS-012', 'Held for disposal', 'dispose', '#9F1239', true, ['ALS-005', 'ALS-007'], 'Approved for sale or scrapping and awaiting disposal. Raise the disposal in the Disposal & retirement section of the asset to retire it.', 'ISO 55001 8.1 · IEC 60300-1 disposal'),
    S('ALS-013', 'Disposed or retired', 'dispose', '#1F2937', false, [], 'Sold, scrapped, cancelled or retired. Set only by an approved disposal or a cancelled plan.', 'ISO 55001 8.1 · 7.6 documented information', { systemOnly: true, registerDefaults: ['disposed'] }),
];

export interface Principle { code: string; label: string; group: string; description: string; iso: string; active: boolean; sort: number }
const P = (code: string, group: string, label: string, iso: string, description: string): Principle => ({ code, group, label, iso, description, active: true, sort: Number(code.slice(4)) * 10 });

/** Internationally recognized asset management principles embedded in AST (MEMS admin can edit the wording). */
export const DEFAULT_AM_PRINCIPLES: Principle[] = [
    P('AMP-001', 'ISO 55000 fundamentals', 'Value', 'ISO 55000:2024 clause 2.4.2', 'Assets exist to provide value to the organization and its stakeholders. Decisions balance cost, risk and performance over the whole life.'),
    P('AMP-002', 'ISO 55000 fundamentals', 'Alignment', 'ISO 55000:2024 clause 2.4.2', 'Organizational objectives are translated into asset management decisions, plans and activities.'),
    P('AMP-003', 'ISO 55000 fundamentals', 'Leadership', 'ISO 55000:2024 clause 2.4.2', 'Leadership and workplace culture are key to realizing value; roles, responsibilities and authorities are clear.'),
    P('AMP-004', 'ISO 55000 fundamentals', 'Assurance', 'ISO 55000:2024 clause 2.4.2', 'Assets fulfil their required purpose; this is evidenced through monitoring, audit and review.'),
    P('AMP-005', 'ISO 55001 requirements', 'Context of the organization', 'ISO 55001 clause 4', 'Stakeholder needs, the scope of the asset management system and the strategic asset management plan (SAMP).'),
    P('AMP-006', 'ISO 55001 requirements', 'Leadership and policy', 'ISO 55001 clause 5', 'Top management commitment, the asset management policy and assigned roles and authorities (chart of authority).'),
    P('AMP-007', 'ISO 55001 requirements', 'Planning, risk and objectives', 'ISO 55001 clause 6', 'Risk and opportunity, measurable asset management objectives and plans for each lifecycle stage.'),
    P('AMP-008', 'ISO 55001 requirements', 'Support and asset information', 'ISO 55001 clause 7 (7.5, 7.6)', 'Resources, competence, communication and controlled, accurate asset information and records.'),
    P('AMP-009', 'ISO 55001 requirements', 'Operation and management of change', 'ISO 55001 clause 8', 'Operational control of lifecycle activities, management of change and control of outsourced work.'),
    P('AMP-010', 'ISO 55001 requirements', 'Performance evaluation', 'ISO 55001 clause 9', 'Monitoring, measurement, internal audit and management review of asset and system performance.'),
    P('AMP-011', 'ISO 55001 requirements', 'Improvement', 'ISO 55001 clause 10', 'Nonconformity, corrective and preventive action, and continual improvement.'),
    P('AMP-012', 'Related standards', 'Whole-life lifecycle management', 'ISO 55002 · IEC 60300-1 · ISO 15663', 'Each asset is managed through plan, acquire, operate and maintain, renew and dispose, with whole-life cost in view.'),
    P('AMP-013', 'Related standards', 'Risk-based decisions', 'ISO 31000', 'Risk is identified, assessed and treated consistently when choosing between asset options.'),
    P('AMP-014', 'Related standards', 'Asset value and accounting', 'IAS 16 · IAS 36 · IFRS 5', 'Recorded value, impairment and held-for-sale classification are coordinated with Finance.'),
];

// ----- Validation of an edited status list (MEMS admin) -----

const CODE_RE = /^ALS-\d{3}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim();
const list = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map(s).filter(Boolean))];

/** Checks an edited lifecycle status list against the stored one. Returns the clean list or throws an Error with the reason. */
export function cleanLifecycleStatuses(raw: unknown, previous: LifecycleStatus[]): LifecycleStatus[] {
    if (!Array.isArray(raw) || !raw.length) throw new Error('Keep at least one lifecycle status.');
    if (raw.length > 60) throw new Error('A lifecycle has at most 60 statuses.');
    const out: LifecycleStatus[] = [];
    const seen = new Set<string>();
    for (const r of raw) {
        const o = (r && typeof r === 'object' ? r : {}) as Obj;
        const code = s(o.code).toUpperCase();
        if (!CODE_RE.test(code)) throw new Error(`Invalid status code "${code}". Codes run ALS-001, ALS-002 and so on.`);
        if (seen.has(code)) throw new Error(`Duplicate status code ${code}.`);
        seen.add(code);
        const label = s(o.label);
        if (label.length < 2 || label.length > 60) throw new Error(`${code}: the name must be 2 to 60 characters.`);
        const phase = s(o.phase);
        if (!PHASE_CODES.includes(phase)) throw new Error(`${code}: choose a lifecycle phase.`);
        const description = s(o.description);
        if (description.length < 10 || description.length > 300) throw new Error(`${code}: the description must be 10 to 300 characters.`);
        const iso = s(o.iso);
        if (iso.length > 120) throw new Error(`${code}: the ISO reference can be up to 120 characters.`);
        const registerDefaults = list(o.registerDefaults);
        if (registerDefaults.some((x) => !(REGISTER_STATUSES as readonly string[]).includes(x))) throw new Error(`${code}: unknown register status in defaults.`);
        const sort = Number(o.sort);
        out.push({
            code, label, phase, description, iso,
            color: COLOR_RE.test(s(o.color)) ? s(o.color) : '#64748B',
            active: o.active !== false,
            inAssetBase: o.inAssetBase === true,
            systemOnly: o.systemOnly === true,
            registerDefaults,
            allowedNext: list(o.allowedNext).map((x) => x.toUpperCase()),
            sort: Number.isFinite(sort) ? Math.max(0, Math.min(9999, Math.round(sort))) : out.length * 10,
        });
    }
    const missing = previous.map((p) => p.code).filter((c) => !seen.has(c));
    if (missing.length) throw new Error(`Statuses cannot be removed, only disabled: ${missing.slice(0, 8).join(', ')}.`);
    for (const st of out) {
        const bad = st.allowedNext.filter((n) => n === st.code || !seen.has(n));
        if (bad.length) throw new Error(`${st.code}: next statuses must be other statuses in this list (${bad.join(', ')}).`);
    }
    for (const reg of REGISTER_STATUSES) {
        const owners = out.filter((x) => x.registerDefaults.includes(reg));
        if (owners.length > 1) throw new Error(`Only one status can be the default for register status "${reg}" (${owners.map((x) => x.code).join(', ')}).`);
        if (owners.length && !owners[0].active) throw new Error(`${owners[0].code} is the default for "${reg}" and cannot be disabled.`);
    }
    for (const reg of ['active', 'disposed']) if (!out.some((x) => x.registerDefaults.includes(reg))) throw new Error(`Choose the status that approved assets take for register status "${reg}".`);
    return out.sort((a, b) => a.sort - b.sort || a.code.localeCompare(b.code));
}

export function cleanPrinciples(raw: unknown, previous: Principle[]): Principle[] {
    if (!Array.isArray(raw) || !raw.length) throw new Error('Keep at least one principle.');
    if (raw.length > 60) throw new Error('Up to 60 principles.');
    const seen = new Set<string>();
    const out = raw.map((r, i) => {
        const o = (r && typeof r === 'object' ? r : {}) as Obj;
        const code = s(o.code).toUpperCase();
        if (!/^AMP-\d{3}$/.test(code) || seen.has(code)) throw new Error(`Invalid or duplicate principle code "${code}".`);
        seen.add(code);
        const label = s(o.label), group = s(o.group), description = s(o.description), iso = s(o.iso);
        if (label.length < 2 || label.length > 80) throw new Error(`${code}: the name must be 2 to 80 characters.`);
        if (group.length < 2 || group.length > 60) throw new Error(`${code}: the group must be 2 to 60 characters.`);
        if (description.length < 10 || description.length > 400) throw new Error(`${code}: the description must be 10 to 400 characters.`);
        if (iso.length > 120) throw new Error(`${code}: the reference can be up to 120 characters.`);
        const sort = Number(o.sort);
        return { code, label, group, description, iso, active: o.active !== false, sort: Number.isFinite(sort) ? Math.round(sort) : i * 10 };
    });
    const missing = previous.map((p) => p.code).filter((c) => !seen.has(c));
    if (missing.length) throw new Error(`Principles cannot be removed, only disabled: ${missing.slice(0, 8).join(', ')}.`);
    return out.sort((a, b) => a.sort - b.sort);
}

// ----- Reading the stored lists -----

export function storedStatuses(items: unknown): LifecycleStatus[] {
    if (!Array.isArray(items) || !items.length) return DEFAULT_LIFECYCLE_STATUSES;
    try { return cleanLifecycleStatuses(items, []); } catch { return DEFAULT_LIFECYCLE_STATUSES; }
}
export function storedPrinciples(items: unknown): Principle[] {
    if (!Array.isArray(items) || !items.length) return DEFAULT_AM_PRINCIPLES;
    try { return cleanPrinciples(items, []); } catch { return DEFAULT_AM_PRINCIPLES; }
}

/** The lifecycle status an asset is in: an approved one, else the default for its register status. Empty = not in the asset base yet. */
export function lifecycleOf(asset: Obj, statuses: LifecycleStatus[]): LifecycleStatus | null {
    const reg = s(asset.status) || 'draft';
    const byDefault = statuses.find((x) => x.registerDefaults.includes(reg)) || null;
    if (reg === 'disposed') return byDefault;
    if (!(REGISTER_STATUSES as readonly string[]).includes(reg)) return null; // draft, pending_approval, rejected: not registered yet
    // Approved, awaiting label validation: commissioning until the label is installed and scanned back.
    if (reg === 'validation_pending') return byDefault || statuses.find((x) => x.code === 'ALS-004') || null;
    const own = statuses.find((x) => x.code === s(asset.lifecycleStatus));
    return own || byDefault;
}

/** Statuses an asset may be moved to by request (approval needed). */
export function allowedTargets(current: LifecycleStatus | null, statuses: LifecycleStatus[]): LifecycleStatus[] {
    if (!current) return [];
    return current.allowedNext.map((c) => statuses.find((x) => x.code === c)).filter((x): x is LifecycleStatus => !!x && x.active && !x.systemOnly);
}

// ----- Asset value -----

export interface ValueAttributes { value: string[]; currency: string[] }

const VALUE_NAME = /(acquisition|purchase|original|historic(al)?|capitali[sz]ed|book|replacement|initial|gross).*(cost|value|price)|^(asset )?(cost|value)$/i;
const VALUE_RANK = [/acquisition/i, /capitali[sz]/i, /purchase/i, /original|historic|initial|gross/i, /book/i, /replacement/i];

/** Picks the catalog attributes that hold an asset's recorded value and its currency. */
export function detectValueAttributes(attrs: Array<{ code: string; name: string; domain: string; dataType: string }>): ValueAttributes {
    const money = attrs.filter((a) => ['decimal', 'integer'].includes(a.dataType) && VALUE_NAME.test(a.name) && !/rate|percent|%|life|year|hour|depreciation|residual|salvage|tax/i.test(a.name));
    const rank = (n: string) => { const i = VALUE_RANK.findIndex((r) => r.test(n)); return i < 0 ? 99 : i; };
    const value = money.sort((a, b) => (a.domain === 'FIN' ? 0 : 1) - (b.domain === 'FIN' ? 0 : 1) || rank(a.name) - rank(b.name) || a.code.localeCompare(b.code)).map((a) => a.code);
    const currency = attrs.filter((a) => a.dataType === 'currency').sort((a, b) => (a.domain === 'FIN' ? 0 : 1) - (b.domain === 'FIN' ? 0 : 1) || a.code.localeCompare(b.code)).map((a) => a.code);
    return { value, currency };
}

/** The recorded value of an asset in its own currency; null when none is recorded. */
export function assetValue(attributes: Obj, cfg: ValueAttributes, fallbackCurrency: string): { amount: number; currency: string; attribute: string } | null {
    for (const code of cfg.value) {
        const n = Number(attributes[code]);
        if (attributes[code] !== undefined && attributes[code] !== null && attributes[code] !== '' && Number.isFinite(n) && n >= 0) {
            const cur = cfg.currency.map((c) => s(attributes[c]).toUpperCase()).find((c) => /^[A-Z]{3}$/.test(c)) || fallbackCurrency;
            return { amount: n, currency: cur, attribute: code };
        }
    }
    return null;
}

// ----- Aggregation -----

export interface DashAsset { tag: string; name: string; groupCode: string; categoryCode: string; status: string; lifecycle: LifecycleStatus | null; lifecyclePending: string; value: { amount: number; currency: string } | null; siteId: string }
export interface Totals { count: number; valued: number; unconverted: number; local: number; reporting: number }

const zero = (): Totals => ({ count: 0, valued: 0, unconverted: 0, local: 0, reporting: 0 });
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Adds up quantity and value. rate(code) converts one unit of code into the target currency (null when unknown). */
export function summarize(assets: DashAsset[], localRate: (c: string) => number | null, reportRate: (c: string) => number | null) {
    const base = zero();
    const byGroup = new Map<string, Totals>();
    const byStatus = new Map<string, Totals>();
    const byPhase = new Map<string, Totals>();
    const add = (t: Totals, a: DashAsset, local: number | null, rep: number | null) => {
        t.count += 1;
        if (a.value) {
            t.valued += 1;
            if (local === null || rep === null) t.unconverted += 1;
            t.local += local ?? 0;
            t.reporting += rep ?? 0;
        }
    };
    const get = (m: Map<string, Totals>, k: string) => { let t = m.get(k); if (!t) { t = zero(); m.set(k, t); } return t; };
    for (const a of assets) {
        if (!a.lifecycle) continue;
        const lr = a.value ? localRate(a.value.currency) : null;
        const rr = a.value ? reportRate(a.value.currency) : null;
        const local = a.value && lr !== null ? a.value.amount * lr : null;
        const rep = a.value && rr !== null ? a.value.amount * rr : null;
        add(get(byStatus, a.lifecycle.code), a, local, rep);
        add(get(byPhase, a.lifecycle.phase), a, local, rep);
        if (!a.lifecycle.inAssetBase) continue;
        add(base, a, local, rep);
        add(get(byGroup, a.groupCode || '—'), a, local, rep);
    }
    const round = (t: Totals): Totals => ({ ...t, local: r2(t.local), reporting: r2(t.reporting) });
    const entries = (m: Map<string, Totals>) => [...m.entries()].map(([key, t]) => ({ key, ...round(t) }));
    return { base: round(base), byGroup: entries(byGroup), byStatus: entries(byStatus), byPhase: entries(byPhase) };
}
