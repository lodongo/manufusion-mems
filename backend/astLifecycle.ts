// ---------------------------------------------------------------------------
// Asset Management (AST): lifecycle statuses, ISO 55000 principles and the Asset Lifecycle Dashboard.
//
// MEMS admin (universal, every organization uses the same lists):
//   module_workspaces/AST/metadata/lifecycleStatuses       statuses, each with an ISO-aligned lifecycle phase
//   module_workspaces/AST/metadata/amPrinciples            ISO 55000 / 55001 principles shown in the module
//   module_workspaces/AST/metadata/lifecycleValuation      catalog attributes that hold an asset's recorded value
// Each save needs a reason, raises the version, keeps a short history and is audited. Codes are never removed.
// Until MEMS admin loads the lists, the shipped MEMS defaults are used (read-only).
//
// Organizations read the lists and see a dashboard of their own assets only, inside their scope.
// ---------------------------------------------------------------------------
import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Plain } from './core';
import { audit } from './audit';
import { orgRoute, staff, type OrgContext, type SecureContext, type StaffContext } from './guards';
import { allowedNodeIds } from './positions';
import { activeDictionary } from './assets';
import {
    DEFAULT_AM_PRINCIPLES, DEFAULT_LIFECYCLE_STATUSES, LIFECYCLE_PHASES,
    assetValue, cleanLifecycleStatuses, cleanPrinciples, detectValueAttributes, lifecycleOf, storedPrinciples, storedStatuses, summarize,
    type DashAsset, type LifecycleStatus, type Principle, type ValueAttributes,
} from './astLifecycleModel';

const META = 'module_workspaces/AST/metadata';
const PATHS = { statuses: `${META}/lifecycleStatuses`, principles: `${META}/amPrinciples`, valuation: `${META}/lifecycleValuation` } as const;
type Kind = keyof typeof PATHS;
const TITLES: Record<Kind, string> = { statuses: 'Asset lifecycle statuses', principles: 'Asset management principles (ISO 55000)', valuation: 'Asset value attributes' };
/** Lists that only the dedicated lifecycle screen may change (the generic metadata editor would drop their fields). */
export const AST_PROTECTED_METADATA = ['lifecycleStatuses', 'amPrinciples', 'lifecycleValuation'];

const objs = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

function record(ctx: SecureContext, action: string, target: string, details: string, orgId = '') {
    return audit([{ category: orgId ? 'data' : 'admin', action, actor: ctx.actor, meta: ctx.meta, target: { label: target }, details, orgId }]);
}

export async function lifecycleStatuses(): Promise<{ statuses: LifecycleStatus[]; loaded: boolean; version: number }> {
    const doc = await getDoc(PATHS.statuses);
    return { statuses: storedStatuses(doc?.data.items), loaded: !!doc, version: Number(doc?.data.version) || 0 };
}
async function principles(): Promise<{ principles: Principle[]; loaded: boolean; version: number }> {
    const doc = await getDoc(PATHS.principles);
    return { principles: storedPrinciples(doc?.data.items), loaded: !!doc, version: Number(doc?.data.version) || 0 };
}

type AttrInfo = { code: string; name: string; domain: string; dataType: string };
export async function catalogAttributes(): Promise<AttrInfo[]> {
    try {
        const d = await activeDictionary();
        return [...d.attributes.values()].map((a) => ({ code: str(a.code), name: str(a.name), domain: str(a.domain), dataType: str(a.dataType) }));
    } catch {
        return [];
    }
}

/** Configured value attributes, or detected ones when MEMS admin has not chosen yet. */
export async function valuation(attrs?: AttrInfo[]): Promise<{ cfg: ValueAttributes; configured: boolean; detected: ValueAttributes }> {
    const all = attrs ?? (await catalogAttributes());
    const detected = detectValueAttributes(all);
    const doc = await getDoc(PATHS.valuation);
    const value = strs(doc?.data.value), currency = strs(doc?.data.currency);
    return value.length ? { cfg: { value, currency }, configured: true, detected } : { cfg: detected, configured: false, detected };
}

function cleanValuation(raw: unknown, attrs: AttrInfo[]): ValueAttributes {
    const o = isObj(raw) ? raw : {};
    const byCode = new Map(attrs.map((a) => [a.code, a]));
    const value = [...new Set(strs(o.value))], currency = [...new Set(strs(o.currency))];
    if (!value.length || value.length > 5) throw new HttpError(400, 'Choose 1 to 5 value attributes, in priority order.');
    if (currency.length > 5) throw new HttpError(400, 'Choose up to 5 currency attributes.');
    for (const c of value) if (!['decimal', 'integer'].includes(byCode.get(c)?.dataType || '')) throw new HttpError(400, `${c} is not a number attribute in the active asset catalog.`);
    for (const c of currency) if (byCode.get(c)?.dataType !== 'currency') throw new HttpError(400, `${c} is not a currency attribute in the active asset catalog.`);
    return { value, currency };
}

// ----- Currencies -----

export async function currencyTable() {
    const doc = await getDoc('reference/currencies');
    const per = new Map<string, number>([['USD', 1]]);
    const names = new Map<string, string>([['USD', 'US Dollar']]);
    for (const c of objs(doc?.data.items)) {
        const code = str(c.code).toUpperCase();
        const u = Number(c.unitsPerUsd);
        if (c.enabled !== false && /^[A-Z]{3}$/.test(code) && u > 0) { per.set(code, u); names.set(code, str(c.name) || code); }
    }
    /** Converts one unit of `from` into `to`; null when either rate is unknown. */
    const rateTo = (to: string) => (from: string): number | null => {
        if (!from) return null;
        if (from === to) return 1;
        const f = per.get(from), t = per.get(to);
        return f && t ? t / f : null;
    };
    return { per, names, rateTo, asOf: str(doc?.data.ratesUpdatedAt) || str(doc?.data.loadedAt) };
}

// ----- Helpers for organization routes -----

export function requireAst(ctx: OrgContext) {
    const map = isObj(ctx.org.data.modules) ? ctx.org.data.modules : {};
    if (map.AST !== true) throw new HttpError(403, 'Asset Management (AST) is not enabled for your organization. Adopt and enable it under Modules.');
}

export async function scopeOf(ctx: OrgContext): Promise<Set<string> | 'all'> {
    return ctx.role === 'org_super_admin' ? 'all' : allowedNodeIds(ctx.orgId, ctx.me);
}

const reference = (statuses: LifecycleStatus[], list: Principle[]) => ({
    phases: LIFECYCLE_PHASES,
    statuses: statuses.map((x) => ({ code: x.code, label: x.label, phase: x.phase, description: x.description, color: x.color, active: x.active, inAssetBase: x.inAssetBase, systemOnly: x.systemOnly, registerDefaults: x.registerDefaults, allowedNext: x.allowedNext, iso: x.iso })),
    principles: list.filter((p) => p.active).map((p) => ({ code: p.code, label: p.label, group: p.group, description: p.description, iso: p.iso })),
});

async function saveList(ctx: StaffContext, kind: Kind, items: Plain, reason: string, extra: Record<string, Plain> = {}) {
    const path = PATHS[kind];
    const prior = await getDoc(path);
    const version = (Number(prior?.data.version) || 0) + 1;
    const now = nowIso();
    const history = [{ version, at: now, by: ctx.actor.email, reason }, ...objs(prior?.data.history)].slice(0, 20);
    const data = { title: TITLES[kind], items, ...extra, version, source: 'MEMS admin', history: history as unknown as Plain, createdAt: str(prior?.data.createdAt) || now, updatedAt: now, updatedBy: ctx.actor.email };
    const ok = prior ? await writeDoc(path, data, { updateTime: prior.updateTime }) : await writeDoc(path, data, { exists: false });
    if (!ok) throw new HttpError(409, 'Someone else changed this list. Reload and try again.');
    return version;
}

export const astLifecycleRoutes = {
    // ----- MEMS admin -----
    'POST /api/admin/assets/lifecycle': [
        staff('admin.assets.lifecycle', 'read', async () => {
            const attrs = await catalogAttributes();
            const [st, pr, val, sDoc, pDoc, vDoc] = await Promise.all([lifecycleStatuses(), principles(), valuation(attrs), getDoc(PATHS.statuses), getDoc(PATHS.principles), getDoc(PATHS.valuation)]);
            const meta = (d: Awaited<ReturnType<typeof getDoc>>) => ({ loaded: !!d, version: Number(d?.data.version) || 0, updatedAt: str(d?.data.updatedAt), updatedBy: str(d?.data.updatedBy), history: objs(d?.data.history).slice(0, 10) });
            return {
                phases: LIFECYCLE_PHASES,
                registerStatuses: ['active', 'change_pending', 'disposal_pending', 'lifecycle_pending', 'validation_pending', 'disposed'],
                statuses: st.statuses, principles: pr.principles,
                valuation: { ...val.cfg, configured: val.configured, detected: val.detected },
                candidates: {
                    value: attrs.filter((a) => ['decimal', 'integer'].includes(a.dataType)).map((a) => ({ code: a.code, name: a.name, domain: a.domain })),
                    currency: attrs.filter((a) => a.dataType === 'currency').map((a) => ({ code: a.code, name: a.name, domain: a.domain })),
                },
                catalogLoaded: attrs.length > 0,
                meta: { statuses: meta(sDoc), principles: meta(pDoc), valuation: meta(vDoc) },
            };
        }),
    ],
    'POST /api/admin/assets/lifecycle/save': [
        staff('admin.assets.lifecycle.save', 'write', async (ctx) => {
            const kind = str(ctx.body.kind) as Kind;
            if (!(kind in PATHS)) throw new HttpError(400, 'Choose what to save.');
            const reason = str(ctx.body.reason).trim();
            if (reason.length < 10 || reason.length > 300) throw new HttpError(400, 'Give the reason for the change (10 to 300 characters).');
            if (ctx.body.confirmed !== true) throw new HttpError(400, 'Confirm that the change applies to every organization.');
            let items: Plain;
            let extra: Record<string, Plain> = {};
            let summary = '';
            try {
                if (kind === 'statuses') {
                    const prev = await getDoc(PATHS.statuses);
                    const clean = cleanLifecycleStatuses(ctx.body.items, prev ? storedStatuses(prev.data.items) : []);
                    items = clean as unknown as Plain;
                    summary = `${clean.filter((x) => x.active).length}/${clean.length} statuses enabled`;
                } else if (kind === 'principles') {
                    const prev = await getDoc(PATHS.principles);
                    const clean = cleanPrinciples(ctx.body.items, prev ? storedPrinciples(prev.data.items) : []);
                    items = clean as unknown as Plain;
                    summary = `${clean.filter((x) => x.active).length}/${clean.length} principles enabled`;
                } else {
                    const attrs = await catalogAttributes();
                    if (!attrs.length) throw new HttpError(400, 'Load the asset catalog first.');
                    const v = cleanValuation(ctx.body.items, attrs);
                    items = [] as Plain;
                    extra = { value: v.value, currency: v.currency };
                    summary = `value ${v.value.join(', ')}; currency ${v.currency.join(', ') || 'organization currency'}`;
                }
            } catch (err) {
                if (err instanceof HttpError) throw err;
                throw new HttpError(400, err instanceof Error ? err.message : 'The list is not valid.');
            }
            const version = await saveList(ctx, kind, items, reason, extra);
            await record(ctx, `admin.assets.lifecycle.${kind}.save`, `AST ${TITLES[kind]} v${version}`, `${summary}. Reason: ${reason}`);
            return { ok: true, version };
        }),
    ],
    'POST /api/admin/assets/lifecycle/defaults': [
        staff('admin.assets.lifecycle.defaults', 'write', async (ctx) => {
            const kind = str(ctx.body.kind) as Kind;
            if (kind !== 'statuses' && kind !== 'principles') throw new HttpError(400, 'Choose the statuses or the principles.');
            const existing = await getDoc(PATHS[kind]);
            const defaults: Array<{ code: string; active: boolean }> = kind === 'statuses' ? DEFAULT_LIFECYCLE_STATUSES : DEFAULT_AM_PRINCIPLES;
            let items: Array<{ code: string; active: boolean }> = defaults;
            if (existing) {
                // Restoring defaults replaces the MEMS wording; codes added since stay, disabled, so no reference is lost.
                if (ctx.role !== 'super_admin') throw new HttpError(403, 'Only a MEMS super admin can restore the defaults.');
                if (str(ctx.body.confirm) !== 'RESTORE DEFAULTS') throw new HttpError(400, 'Type RESTORE DEFAULTS to confirm.');
                const codes = new Set(defaults.map((x) => x.code));
                const added = objs(existing.data.items).filter((x) => !codes.has(str(x.code))).map((x) => ({ ...x, active: false })) as unknown as Array<{ code: string; active: boolean }>;
                items = [...defaults, ...added];
            }
            const version = await saveList(ctx, kind, items as unknown as Plain, existing ? 'Restored MEMS defaults' : 'Loaded MEMS defaults');
            await record(ctx, `admin.assets.lifecycle.${kind}.defaults`, `AST ${TITLES[kind]} v${version}`, existing ? 'Restored MEMS defaults; added codes kept and disabled' : 'Loaded MEMS defaults');
            return { ok: true, version };
        }),
    ],

    // ----- Organizations -----
    'POST /api/org/assets/lifecycle/reference': [
        orgRoute('org.assets.lifecycle.reference', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const [st, pr] = await Promise.all([lifecycleStatuses(), principles()]);
            return { ...reference(st.statuses, pr.principles), loaded: st.loaded, version: st.version };
        }),
    ],
    'POST /api/org/assets/lifecycle/dashboard': [
        orgRoute('org.assets.lifecycle.dashboard', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const local = (str(ctx.org.data.currencyCode) || 'USD').toUpperCase();
            const fx = await currencyTable();
            const askedFor = str(ctx.body.reportingCurrency).toUpperCase();
            if (askedFor && !fx.per.has(askedFor)) throw new HttpError(400, 'Choose an enabled currency for reporting.');
            const reporting = askedFor || (local === 'USD' ? 'EUR' : 'USD');
            const [st, pr, val, scope, docs] = await Promise.all([lifecycleStatuses(), principles(), valuation(), scopeOf(ctx), listDocs(`organizations/${ctx.orgId}/assets`)]);
            let groups = new Map<string, string>(), categories = new Map<string, string>();
            try {
                const d = await activeDictionary();
                groups = new Map(d.groups.map((g) => [str(g.code), str(g.name)]));
                categories = new Map(d.categories.map((c) => [str(c.code), str(c.name)]));
            } catch { /* catalog not loaded: codes are shown */ }
            const visible = docs.filter((d) => scope === 'all' || scope.has(str(d.data.nodeId)));
            const assets: DashAsset[] = visible.map((d) => {
                const attrs = isObj(d.data.attributes) ? d.data.attributes : {};
                const v = assetValue(attrs, val.cfg, local);
                const pending = isObj(d.data.pending) ? str(d.data.pending.lifecycleStatus) : '';
                return {
                    tag: d.id, name: str(d.data.name), groupCode: str(d.data.groupCode), categoryCode: str(d.data.categoryCode),
                    status: str(d.data.status) || 'draft', lifecycle: lifecycleOf(d.data, st.statuses),
                    lifecyclePending: str(d.data.status) === 'lifecycle_pending' ? pending : '',
                    value: v ? { amount: v.amount, currency: v.currency } : null, siteId: str(d.data.siteId),
                };
            });
            const toLocal = fx.rateTo(local), toReport = fx.rateTo(reporting);
            const sum = summarize(assets, toLocal, toReport);
            const registered = assets.filter((a) => a.lifecycle);
            const inBase = registered.filter((a) => a.lifecycle!.inAssetBase);
            const round = (n: number) => Math.round(n * 100) / 100;
            return {
                currency: { local, reporting, asOf: fx.asOf, localName: fx.names.get(local) || local, reportingName: fx.names.get(reporting) || reporting,
                    options: [...fx.names.entries()].map(([code, name]) => ({ code, name })).sort((a, b) => a.code.localeCompare(b.code)) },
                scope: scope === 'all' ? 'all' : 'assigned',
                lifecycleListLoaded: st.loaded,
                valueBasis: { attributes: val.cfg.value, configured: val.configured },
                base: sum.base,
                byGroup: sum.byGroup.map((g) => ({ ...g, name: groups.get(g.key) || (g.key === '—' ? 'Not classified' : g.key) })).sort((a, b) => b.local - a.local || b.count - a.count),
                byStatus: st.statuses.map((x) => ({ code: x.code, ...(sum.byStatus.find((s) => s.key === x.code) || { key: x.code, count: 0, valued: 0, unconverted: 0, local: 0, reporting: 0 }) }))
                    .filter((x) => x.count > 0 || st.statuses.find((s) => s.code === x.code)!.active),
                byPhase: LIFECYCLE_PHASES.map((p) => ({ ...(sum.byPhase.find((s) => s.key === p.code) || { key: p.code, count: 0, valued: 0, unconverted: 0, local: 0, reporting: 0 }) })),
                quality: {
                    awaitingRegistration: assets.filter((a) => ['draft', 'pending_approval', 'rejected'].includes(a.status)).length,
                    lifecyclePending: assets.filter((a) => a.lifecyclePending).length,
                    withoutValue: inBase.filter((a) => !a.value).length,
                    unconverted: sum.base.unconverted,
                    defaultStatus: registered.filter((a) => a.status !== 'disposed' && !st.statuses.some((x) => x.code === str(visible.find((d) => d.id === a.tag)?.data.lifecycleStatus))).length,
                },
                assets: registered.slice(0, 5000).map((a) => {
                    const lr = a.value ? toLocal(a.value.currency) : null, rr = a.value ? toReport(a.value.currency) : null;
                    return {
                        tag: a.tag, name: a.name, group: groups.get(a.groupCode) || a.groupCode, category: categories.get(a.categoryCode) || a.categoryCode,
                        status: a.lifecycle!.code, pending: a.lifecyclePending, inAssetBase: a.lifecycle!.inAssetBase,
                        amount: a.value?.amount ?? null, currency: a.value?.currency ?? '',
                        local: a.value && lr !== null ? round(a.value.amount * lr) : null, reporting: a.value && rr !== null ? round(a.value.amount * rr) : null,
                    };
                }),
                truncated: registered.length > 5000,
                ...reference(st.statuses, pr.principles),
            };
        }),
    ],
};
