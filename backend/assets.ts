import {libraryDictionary,classMaintenanceDefaults,classAssemblyMappings,classScopeBasis,type LibraryDictionary} from './libraryDictionary';
import {candidateAssemblyDefaults} from './libraryCandidateCatalogue';
import {equipmentDefaultsPending} from './equipmentDefaultAssemblies';
import {compareAssetTools} from './assetToolReconciliation.mjs';
import {publishedToolCatalogueForReconciliation} from './maintenanceToolCatalogue';
import {catalogueFinanceSummary,catalogueFinanceDetail,catalogueFinanceErrors} from './catalogueFinanceView';
import {integratedReleaseProblems} from './catalogueReleaseGuard';
import { industryAdoptionRecommendation } from './industryCatalog';

import { createHash } from 'crypto';
import { catalogueGuidance } from './catalogueGuidance';
import {
    HttpError,
    DOCUMENT_NAME_ROOT,
    encodeFields,
    googleRequest,
    deleteDoc,
    getDoc,
    isObj,
    listDocs,
    nowIso,
    num,
    str,
    text,
    updateFields,
    writeDoc,
    type Doc,
    type Fields,
    type Obj,
    type Plain,
} from './core';
import { audit } from './audit';
import { hasPerm, orgRoute, staff, type OrgContext, type SecureContext } from './guards';
import { allowedNodeIds, nextOrgCounter } from './positions';
import { allowedAt } from './scopeGuard';
import { assertUtilitySourceUnlinked } from './astUtilities';
import { identicalAssetEquipmentClass, assetIsAssignable, unitIsAssignable } from './assetEquipmentRules';
import { allowedTargets, lifecycleOf } from './astLifecycleModel';

// ---------------------------------------------------------------------------
// Asset Management (AST)
//
// 1. Asset master dictionary: the asset classes, attributes and taxonomy of the active verified Asset Engineering
//    Library release (libraryDictionary.ts). It is edited in GitHub and approved in MEMS Admin; there is no separate
//    upload. Classes map to library assemblies, which carry the activities, tasks and task safety.
//
// 2. Organization asset register:
//    organizations/{orgId}/assets/{AST-000001}
//    Maker-checker workflow: draft -> pending_approval -> active; changes and disposals of active assets
//    also need approval. The approver can never be the person who submitted (segregation of duties).
//    Users only see and use assets inside their assigned organization scope.
// ---------------------------------------------------------------------------

const AST_ROOT = 'module_workspaces/AST';
const DATA_TYPES = ['text', 'integer', 'decimal', 'boolean', 'date', 'enum', 'multi_select', 'country', 'currency', 'file'];
const TAG_RE = /^AST-\d{6}$/;
const NODE_ID_RE = /^[A-Za-z0-9_-]{1,120}$/;
const LOCATION_LEVELS = ['site', 'department', 'cost_center', 'work_center'];

/** Any sensible code: letters, digits and common separators. No codification format is imposed on the catalog. */
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._ \/-]{0,59}$/;
function rec(ctx: SecureContext, category: string, action: string, target: string, details = '', orgId = '') {
    return audit([{ category, action, actor: ctx.actor, meta: ctx.meta, target: { label: target }, details, orgId }]);
}

const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

// ----- Dictionary loading (cached per warm instance) -----

type Loaded = LibraryDictionary;

/** The asset dictionary is the active verified engineering library release (one reference for every module). */
export async function activeDictionary(): Promise<Loaded> {
    return libraryDictionary();
}

/** Asset classes under one category and subcategory, for the purchase requirement dropdowns. Null when the catalog is not loaded. */
export async function assetClassTree(categoryCode: string, subcategoryCode: string): Promise<{ families: Array<{ code: string; name: string }>; items: Array<{ code: string; name: string; familyCode: string }> } | null> {
    let d: Loaded;
    try {
        d = await activeDictionary();
    } catch {
        return null;
    }
    const items = Array.from(d.classes.values())
        .filter((c) => str(c.categoryCode) === categoryCode && str(c.subcategoryCode) === subcategoryCode)
        .map((c) => ({ code: str(c.code), name: str(c.name), familyCode: '' }))
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, 1500);
    return { families: [], items };
}

/** The technical attributes of one asset class (mandatory ones flagged, files left out). Null when missing. */
export async function assetClassSpec(code: string): Promise<{
    code: string;
    name: string;
    categoryCode: string;
    subcategoryCode: string;
    familyCode: string;
    attributes: Array<{ code: string; name: string; dataType: string; unit: string; options: Array<{ code: string; label: string }>; validation: Record<string, unknown>; required: boolean }>;
} | null> {
    let d: Loaded;
    try {
        d = await activeDictionary();
    } catch {
        return null;
    }
    if (!d.classes.has(code)) return null;
    const o = classOut(d, code);
    return {
        code: o.code,
        name: o.name,
        categoryCode: o.categoryCode,
        subcategoryCode: o.subcategoryCode,
        familyCode: '',
        attributes: o.attributes
            .filter((a) => a.dataType !== 'file' && a.code !== 'ATT-IDN-001')
            .map((a) => ({ code: a.code, name: a.name, dataType: a.dataType, unit: a.unit, options: a.options, validation: a.validation as Record<string, unknown>, required: a.required })),
    };
}

/** Categories, subcategories and classes of the published asset catalog, for procurement. Null when not loaded. */
export async function assetCatalogSummary(): Promise<{
    categories: Array<{ code: string; name: string; subcategories: Array<{ code: string; name: string }> }>;
    items: Array<{ code: string; name: string; categoryCode: string; subcategoryCode: string; industryScope?: string; industryCodes?: string[] }>;
} | null> {
    let d: Loaded;
    try {
        d = await activeDictionary();
    } catch {
        return null;
    }
    return {
        categories: d.categories
            .map((c) => ({
                code: str(c.code),
                name: str(c.name),
                subcategories: d.subcategories
                    .filter((s) => str(s.categoryCode) === str(c.code))
                    .map((s) => ({ code: str(s.code), name: str(s.name) }))
                    .sort((a, b) => a.code.localeCompare(b.code)),
            }))
            .filter((c) => c.code)
            .sort((a, b) => a.code.localeCompare(b.code)),
        items: Array.from(d.classes.values()).map((i) => ({ code: str(i.code), name: str(i.name), categoryCode: str(i.categoryCode), subcategoryCode: str(i.subcategoryCode), industryScope: str(i.industryScope) || 'COMMON', industryCodes: strs(i.industryCodes) })),
    };
}

/** Organizations read the asset dictionary straight from the active engineering library release. */
async function orgDictionary(ctx: OrgContext): Promise<Loaded> {
    void ctx;
    return activeDictionary();
}

const canAdministerAssets = (ctx: OrgContext) => ctx.role === 'org_super_admin' || hasPerm(ctx.permissions, 'AST.admin');

/** The catalog is read by asset users and by organization designers (to classify equipment units). */
function needCatalogAccess(ctx: OrgContext) {
    if (!hasPerm(ctx.permissions, 'AST.view') && !hasPerm(ctx.permissions, 'ADM.structure')) throw new HttpError(403, 'You do not have permission to do this.');
}

function treeOut(d: Loaded,registeredIndustry='') {
    return {
        version: d.version,
        vid: d.vid,
        name: str(d.header.dictionaryName),
        codingScheme: d.header.codingScheme ?? null,
        domains: d.domains.map((x) => ({ code: str(x.code), name: str(x.name) })),
        groups: d.groups.map((g) => ({ code: str(g.code), name: str(g.name), description: str(g.description), profiles: strs(g.profiles) })),
        categories: d.categories.map((c) => ({ code: str(c.code), groupCode: str(c.groupCode), name: str(c.name), description: str(c.description), profiles: strs(c.profiles), usefulLifeYears: c.usefulLifeYears ?? null })),
        subcategories: d.subcategories.map((s) => ({ code: str(s.code), categoryCode: str(s.categoryCode), name: str(s.name), description: str(s.description), profiles: strs(s.profiles) })),
        classes: Array.from(d.classes.values()).map((c) => ({
            code: str(c.code),
            subcategoryCode: str(c.subcategoryCode),
            categoryCode: str(c.categoryCode),
            groupCode: str(c.groupCode),
            name: str(c.name),
            description: str(c.description),
            synonyms: strs(c.synonyms),
            attributeCount: strs(c.attributes).length,
            requiredCount: strs(c.requiredAttributes).length,
            usefulLifeYears: c.usefulLifeYears ?? null,
            financial: {...catalogueFinanceSummary(c),...(registeredIndustry?{industryRecommended:industryAdoptionRecommendation({industryScope:str(c.industryScope),industryCodes:strs(c.industryCodes)},registeredIndustry).recommended}:{})},
        })),
    };
}

function classOut(d: Loaded, code: string,registeredIndustry='') {
    const c = d.classes.get(code);
    if (!c) throw new HttpError(404, 'Asset class not found in the active dictionary.');
    const required = new Set(strs(c.requiredAttributes));
    const specific = new Set(strs(c.specificAttributes));
    const domainName = new Map(d.domains.map((x) => [str(x.code), str(x.name)]));
    return {
        code,
        name: str(c.name),
        description: str(c.description),
        groupCode: str(c.groupCode),
        categoryCode: str(c.categoryCode),
        subcategoryCode: str(c.subcategoryCode),
        profiles: strs(c.profiles).map((p) => ({ code: p, name: str(d.profiles.get(p)?.name) })),
        synonyms: strs(c.synonyms),
        usefulLifeYears: c.usefulLifeYears ?? null,
        financial: {...catalogueFinanceDetail(c),...(registeredIndustry?{industryRecommended:industryAdoptionRecommendation({industryScope:str(c.industryScope),industryCodes:strs(c.industryCodes)},registeredIndustry).recommended}:{})},
        attributes: strs(c.attributes)
            .map((a) => d.attributes.get(a))
            .filter((a): a is Obj => !!a)
            .map((a) => ({
                code: str(a.code),
                key: str(a.key),
                name: str(a.name),
                description: str(a.description),
                domain: str(a.domain),
                domainName: domainName.get(str(a.domain)) ?? str(a.domain),
                dataType: str(a.dataType),
                unit: str(a.unit),
                options: arr(a.options).map((o) => ({ code: str(o.code), label: str(o.label) })),
                validation: isObj(a.validation) ? a.validation : {},
                required: required.has(str(a.code)),
                specific: specific.has(str(a.code)),
                example: str(a.example),
            })),
        // Set-up guidance and usual service route come from the dictionary file itself (setupGuidance).
        guidance: catalogueGuidance(c),
    };
}

// ----- Asset attribute validation -----

type ClassInfo = ReturnType<typeof classOut>;

async function refCodes() {
    const [c, cur] = await Promise.all([getDoc('reference/countries'), getDoc('reference/currencies')]);
    const items = (doc: Doc | null) => (Array.isArray(doc?.data.items) ? (doc?.data.items as Plain[]).filter(isObj) : []);
    return { countries: new Set(items(c).map((x) => str(x.iso2))), currencies: new Set(items(cur).map((x) => str(x.code))) };
}

async function readAssetAttributes(info: ClassInfo, raw: unknown, enforceRequired: boolean): Promise<Obj> {
    const input = isObj(raw) ? raw : {};
    const out: Obj = {};
    let refs: Awaited<ReturnType<typeof refCodes>> | null = null;
    for (const a of info.attributes) {
        if (a.code === 'ATT-IDN-001' || a.dataType === 'file') continue;
        const v = input[a.code];
        const blank = v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
        if (blank) {
            if (enforceRequired && a.required) throw new HttpError(400, `${a.name} is required for this asset class.`);
            continue;
        }
        const val = a.validation as Obj;
        const min = num(val.minimum);
        const max = num(val.maximum);
        switch (a.dataType) {
            case 'integer':
            case 'decimal': {
                const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
                if (!Number.isFinite(n) || (a.dataType === 'integer' && !Number.isInteger(n))) throw new HttpError(400, `${a.name} must be a ${a.dataType === 'integer' ? 'whole number' : 'number'}.`);
                if (min !== null && n < min) throw new HttpError(400, `${a.name} must be at least ${min}.`);
                if (max !== null && n > max) throw new HttpError(400, `${a.name} must be at most ${max}.`);
                if (Math.abs(n) > 1e15) throw new HttpError(400, `${a.name} is too large.`);
                out[a.code] = n;
                break;
            }
            case 'boolean':
                if (v !== true && v !== false && v !== 'true' && v !== 'false') throw new HttpError(400, `${a.name} must be yes or no.`);
                out[a.code] = v === true || v === 'true';
                break;
            case 'date': {
                const s = str(v);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new HttpError(400, `Enter a valid date for ${a.name}.`);
                out[a.code] = s;
                break;
            }
            case 'enum': {
                const s = str(v);
                if (!a.options.some((o) => o.code === s)) throw new HttpError(400, `Choose a valid option for ${a.name}.`);
                out[a.code] = s;
                break;
            }
            case 'multi_select': {
                const list = Array.isArray(v) ? v.map(str) : [];
                if (!list.length || new Set(list).size !== list.length || list.some((s) => !a.options.some((o) => o.code === s))) throw new HttpError(400, `Choose valid options for ${a.name}.`);
                out[a.code] = list;
                break;
            }
            case 'country':
            case 'currency': {
                refs ??= await refCodes();
                const s = str(v);
                if (!(a.dataType === 'country' ? refs.countries : refs.currencies).has(s)) throw new HttpError(400, `Choose a valid ${a.dataType} for ${a.name}.`);
                out[a.code] = s;
                break;
            }
            default: {
                const s = str(v).trim();
                const maxLength = num(val.maxLength) ?? 500;
                if (s.length > Math.min(maxLength, 2000)) throw new HttpError(400, `${a.name} can be up to ${maxLength} characters.`);
                const pattern = str(val.pattern);
                if (pattern) {
                    let re: RegExp | null = null;
                    try {
                        re = new RegExp(pattern);
                    } catch {
                        re = null;
                    }
                    if (re && !re.test(s)) throw new HttpError(400, `${a.name} is not in the expected format.`);
                }
                out[a.code] = s;
            }
        }
    }
    return out;
}

// ----- Organization helpers -----

const assetCol = (orgId: string) => `organizations/${orgId}/assets`;
const structPath = (orgId: string, id: string) => `organizations/${orgId}/structure/${id}`;

/** Asset rights count where the asset sits: a job-role right only at its node and below, a direct right within scope. */
async function requireAssetRight(ctx: OrgContext, perms: string[], nodeId: string): Promise<void> {
    if (!(await allowedAt(ctx, perms, nodeId, 'write'))) throw new HttpError(403, 'You do not hold this asset right at the asset\'s location.');
}

function requireAst(ctx: OrgContext) {
    const map = isObj(ctx.org.data.modules) ? ctx.org.data.modules : {};
    if (map.AST !== true) throw new HttpError(403, 'Asset Management (AST) is not enabled for your organization. Adopt and enable it under Modules.');
}

function displayName(ctx: OrgContext) {
    return `${str(ctx.me.data.firstName)} ${str(ctx.me.data.lastName)}`.trim() || ctx.actor.email;
}

async function scopeOf(ctx: OrgContext): Promise<Set<string> | 'all'> {
    if (ctx.role === 'org_super_admin') return 'all';
    return allowedNodeIds(ctx.orgId, ctx.me);
}

const inScope = (scope: Set<string> | 'all', nodeId: string) => scope === 'all' || scope.has(nodeId);

/** Walks up the organization design to find the site and legal entity of a unit. */
async function lineage(orgId: string, nodeId: string) {
    const chain: Doc[] = [];
    let id = nodeId;
    for (let i = 0; i < 15 && id && id !== 'root'; i++) {
        const doc = NODE_ID_RE.test(id) ? await getDoc(structPath(orgId, id)) : null;
        if (!doc) break;
        chain.push(doc);
        id = str(doc.data.parentId);
    }
    const site = chain.find((d) => str(d.data.level) === 'site');
    const le = chain.find((d) => str(d.data.level) === 'legal_entity');
    return { node: chain[0] ?? null, siteId: site?.id ?? '', legalEntityId: le?.id ?? '' };
}

function assetOut(doc: Doc, full = false) {
    const d = doc.data;
    const base = {
        tag: doc.id,
        name: str(d.name),
        classCode: str(d.classCode),
        className: str(d.className),
        groupCode: str(d.groupCode),
        categoryCode: str(d.categoryCode),
        subcategoryCode: str(d.subcategoryCode),
        dictionaryVersion: str(d.dictionaryVersion),
        nodeId: str(d.nodeId),
        nodeCode: str(d.nodeCode),
        nodeName: str(d.nodeName),
        nodeLevel: str(d.nodeLevel),
        siteId: str(d.siteId),
        workCenterId: str(d.workCenterId),
        workCenterCode: str(d.workCenterCode),
        status: str(d.status) || 'draft',
        lifecycleStatus: str(d.lifecycleStatus),
        createdAt: str(d.createdAt),
        createdByName: str(d.createdByName),
        updatedAt: str(d.updatedAt),
        submittedByName: str(d.submittedByName),
        approvedByName: str(d.approvedByName),
        approvedAt: str(d.approvedAt),
        completeness: num(d.completeness) ?? 0,
    };
    if (!full) return base;
    return {
        ...base,
        description: str(d.description),
        maintenanceDefaults: isObj(d.maintenanceDefaults) ? d.maintenanceDefaults : {},
        attributes: isObj(d.attributes) ? d.attributes : {},
        pending: isObj(d.pending) ? d.pending : null,
        pendingNote: str(d.pendingNote),
        submittedBy: str(d.submittedBy),
        createdBy: str(d.createdBy),
        attributesConfirmedByName: str(d.attributesConfirmedByName),
        attributesConfirmedAt: str(d.attributesConfirmedAt),
        history: (Array.isArray(d.history) ? d.history : []).filter(isObj).slice(-50),
    };
}

async function getAsset(ctx: OrgContext, tag: string, scope?: Set<string> | 'all'): Promise<Doc> {
    const doc = TAG_RE.test(tag) ? await getDoc(`${assetCol(ctx.orgId)}/${tag}`) : null;
    if (!doc) throw new HttpError(404, 'Asset not found.');
    const s = scope ?? (await scopeOf(ctx));
    if (!inScope(s, str(doc.data.nodeId))) throw new HttpError(403, 'This asset is outside your assigned scope.');
    return doc;
}

/** The asset for the care, value and retirement records (Asset Register › asset), inside the user's scope. */
export async function assetForCare(ctx: OrgContext, tag: string): Promise<Doc> {
    return getAsset(ctx, tag);
}

/** Retires an asset once its disposal record is confirmed (independent confirmation after chart-of-authority approval). */
export async function retireAssetFromDisposal(ctx: OrgContext, tag: string, note: string): Promise<void> {
    const doc = await getAsset(ctx, tag);
    const status = str(doc.data.status);
    if (status !== 'active') throw new HttpError(409, `${tag} has a register change waiting for approval (${status.replace(/_/g, ' ')}). Have it decided first.`);
    await assertUtilitySourceUnlinked(ctx.orgId, tag);
    await unlinkFromWorkCenter(ctx, doc);
    const now = nowIso();
    const ok = await writeDoc(`${assetCol(ctx.orgId)}/${tag}`, { ...doc.data, status: 'disposed', lifecycleStatus: 'ALS-013', lifecycleStatusAt: now, workCenterId: '', workCenterCode: '', disposedAt: now, pending: null, pendingNote: '', approvedBy: ctx.uid, approvedByName: displayName(ctx), approvedAt: now, updatedAt: now, history: withHistory(doc, ctx, 'disposal_approved', note) } as Fields, { updateTime: doc.updateTime });
    if (!ok) throw new HttpError(409, 'The asset changed. Reload and try again.');
    await rec(ctx, 'data', 'org.assets.disposal_approved', `${tag} ${str(doc.data.name)}`, note, ctx.orgId);
}

/** Moves an asset when its transfer is received at the destination. The transfer was released, accepted and, where it
 *  carries value between cost centers, sites or legal entities, approved through the chart of authority. */
/** Asset validation: a label installed on the asset and scanned back once (or the super administrator's audited
 *  override). A newly approved asset is activated by it; an asset already in service records it. */
export async function validateAssetFromLabel(ctx: OrgContext, tag: string, v: { method: 'scan' | 'override'; labelVersion: number; note: string; override: boolean }): Promise<{ activated: boolean; name: string }> {
    const path = `${assetCol(ctx.orgId)}/${tag}`;
    const doc = await getDoc(path);
    if (!doc) throw new HttpError(404, `${tag} was not found.`);
    const status = str(doc.data.status);
    if (!['validation_pending', 'active', 'change_pending', 'lifecycle_pending', 'disposal_pending'].includes(status)) throw new HttpError(409, `${tag} is not an approved asset.`);
    const now = nowIso(), activated = status === 'validation_pending';
    const validation = { at: now, by: ctx.uid, byName: displayName(ctx), method: v.method, labelVersion: v.labelVersion, override: v.override, note: v.note.slice(0, 300) };
    const ok = await writeDoc(path, { ...doc.data, validation, ...(activated ? { status: 'active', activatedAt: now } : {}), updatedAt: now,
        history: withHistory(doc, ctx, activated ? 'validated_activated' : 'validated', `${v.method === 'scan' ? `label v${v.labelVersion} installed and scanned back` : 'validated without scan-back (override)'}${v.note ? `: ${v.note}` : ''}`) } as Fields, { updateTime: doc.updateTime });
    if (!ok) throw new HttpError(409, `${tag} changed at the same time. Try again.`);
    await rec(ctx, v.override ? 'security' : 'data', 'org.assets.validated', `${tag} ${str(doc.data.name)}`, `${v.method}${activated ? '; activated' : ''}${v.override ? ' (override)' : ''}`, ctx.orgId);
    return { activated, name: str(doc.data.name) };
}

export async function relocateAssetFromTransfer(ctx: OrgContext, tag: string, toNodeId: string, note: string): Promise<{ from: string; to: string }> {
    const doc = await getDoc(`${assetCol(ctx.orgId)}/${tag}`);
    if (!doc) throw new HttpError(404, `${tag} was not found.`);
    if (str(doc.data.status) !== 'active') throw new HttpError(409, `${tag} has a register change waiting for approval. Have it decided first.`);
    if (str(doc.data.workCenterId)) throw new HttpError(409, `${tag} is installed on an equipment unit; unlink it in the register before moving it.`);
    const { node, siteId, legalEntityId } = await lineage(ctx.orgId, toNodeId);
    if (!node || !['site', 'department', 'cost_center'].includes(str(node.data.level))) throw new HttpError(400, 'Assets move to a site, department or cost center.');
    const now = nowIso(), from = `${str(doc.data.nodeCode)} ${str(doc.data.nodeName)}`.trim(), to = `${str(node.data.code)} ${str(node.data.name)}`.trim();
    const ok = await writeDoc(`${assetCol(ctx.orgId)}/${tag}`, { ...doc.data, nodeId: toNodeId, nodeCode: str(node.data.code), nodeName: str(node.data.name), nodeLevel: str(node.data.level), siteId, legalEntityId, updatedAt: now,
        history: withHistory(doc, ctx, 'transferred', `${from} → ${to}: ${note}`) } as Fields, { updateTime: doc.updateTime });
    if (!ok) throw new HttpError(409, 'The asset changed. Reload and try again.');
    await rec(ctx, 'data', 'org.assets.transferred', `${tag} ${str(doc.data.name)}`, `${from} → ${to}: ${note}`, ctx.orgId);
    return { from, to };
}

/** Sets the lifecycle status when a decommissioning record is verified (the record itself was independently approved). */
export async function setLifecycleFromCare(ctx: OrgContext, tag: string, code: string, label: string, note: string): Promise<void> {
    const doc = await getAsset(ctx, tag);
    if (str(doc.data.status) !== 'active') throw new HttpError(409, `${tag} has a register change waiting for approval. Have it decided first.`);
    const now = nowIso();
    const ok = await writeDoc(`${assetCol(ctx.orgId)}/${tag}`, { ...doc.data, lifecycleStatus: code, lifecycleStatusAt: now, updatedAt: now, history: withHistory(doc, ctx, 'lifecycle_approved', `${label}: ${note}`) } as Fields, { updateTime: doc.updateTime });
    if (!ok) throw new HttpError(409, 'The asset changed. Reload and try again.');
    await rec(ctx, 'data', 'org.assets.lifecycle_approved', `${tag} ${str(doc.data.name)}`, `→ ${code}: ${note}`, ctx.orgId);
}

function withHistory(doc: Doc, ctx: OrgContext, action: string, note = ''): Plain[] {
    const prev = (Array.isArray(doc.data.history) ? doc.data.history : []).filter(isObj) as Plain[];
    const entry: Obj = { at: nowIso(), by: ctx.uid, byName: displayName(ctx), action, note: note.slice(0, 300) };
    return [...prev, entry].slice(-50);
}

function completeness(info: ClassInfo, attrs: Obj): number {
    const req = info.attributes.filter((a) => a.required && a.dataType !== 'file' && a.code !== 'ATT-IDN-001');
    if (!req.length) return 100;
    return Math.round((req.filter((a) => attrs[a.code] !== undefined).length / req.length) * 100);
}

/** Maintenance view of the canonical asset master. Technical assessment fields exclude instance/accounting records. */
export async function maintenanceAssetCatalogue(){
 const d=await activeDictionary();
 const groups=new Map(d.groups.map(g=>[str(g.code),str(g.name)])),cats=new Map(d.categories.map(g=>[str(g.code),str(g.name)])),subs=new Map(d.subcategories.map(g=>[str(g.code),str(g.name)]));
 const items=Array.from(d.classes.values()).filter(c=>!['LP','IA','XX'].includes(str(c.groupCode))&&c.active!==false).map(c=>{
 const groupCode=str(c.groupCode),categoryCode=str(c.categoryCode),subcategoryCode=str(c.subcategoryCode);
 const kind=groupCode==='TW'&&categoryCode!=='TW-WSE'?'Tools':'Equipment';
 return {code:str(c.code),name:str(c.name),kind,discipline:groups.get(groupCode)||groupCode,category:cats.get(categoryCode)||categoryCode,family:subs.get(subcategoryCode)||subcategoryCode,familyCode:subcategoryCode,categoryCode,groupCode,synonyms:strs(c.synonyms)};
 });
 return {version:d.version,items};
}
export async function maintenanceAssetSpecification(code:string){
 const d=await activeDictionary(),c=d.classes.get(code);if(!c||c.active===false)throw new HttpError(400,'Choose an active asset class.');
 const all=await maintenanceAssetCatalogue(),item=all.items.find(i=>i.code===code);if(!item)throw new HttpError(400,'Choose a physical tool or equipment class.');
 const info=classOut(d,code),use=isObj(c.maintenanceUse)?c.maintenanceUse:{},configured=strs(use.assessmentAttributes);
 const technical=info.attributes.filter(a=>!['IDN','FIN','MNT'].includes(a.domain)&&!['file','date','country','currency'].includes(a.dataType));
 const selected=configured.length?technical.filter(a=>configured.includes(a.code)):technical.filter(a=>a.specific||a.required);
 const defs=(selected.length?selected:technical.slice(0,6)).slice(0,30).map(a=>({key:a.code,label:a.name+(a.unit?' ('+a.unit+')':''),required:configured.length?a.required||configured.includes(a.code):a.required,dataType:a.dataType,options:a.options,unit:a.unit}));
 return {...item,attributes:defs,variants:strs(use.examples)};
}
function unitClassification(ctx: OrgContext, classCode: string): Promise<{ classCode: string; categoryCode: string; subcategoryCode: string }> {
    return orgDictionary(ctx).then((dict) => {
        const cls = dict.classes.get(classCode);
        if (!cls) throw new HttpError(400, 'The selected equipment class is missing from the active asset catalogue.');
        return { classCode, categoryCode: str(cls.categoryCode), subcategoryCode: str(cls.subcategoryCode) };
    });
}

async function matchingEquipmentClass(ctx: OrgContext, unit: Doc, asset: Doc): Promise<void> {
    const attrs = isObj(unit.data.attributes) ? unit.data.attributes : {};
    const code = str(attrs.equipmentClass);
    if (!code) throw new HttpError(409, 'Choose an equipment class before linking an asset.');
    const equipment = await unitClassification(ctx, code);
    if (!identicalAssetEquipmentClass(asset.data, equipment)) {
        throw new HttpError(409, 'The asset and equipment must match in category, subcategory and class. Select another compatible record.');
    }
}

/** Use a conditional atomic commit to avoid one-to-many mappings when two users click Save together. */
async function commitAssetEquipmentWrites(writes: Array<{ path: string; fields: Fields; updateTime?: string; create?: boolean }>): Promise<void> {
    const request = writes.map((w) => ({
        update: { name: `${DOCUMENT_NAME_ROOT}/${w.path}`, fields: encodeFields(w.fields) },
        ...(w.create ? { currentDocument: { exists: false } } : {
            updateMask: { fieldPaths: Object.keys(w.fields) },
            currentDocument: { updateTime: w.updateTime },
        }),
    }));
    const result = await googleRequest(`https://firestore.googleapis.com/v1/${DOCUMENT_NAME_ROOT}:commit`, 'POST', { writes: request });
    if (!result.ok) {
        if ([400, 409, 412].includes(result.status)) throw new HttpError(409, 'This asset or equipment changed while you were configuring it. Refresh to see the current mapping and try again.');
        throw new HttpError(503, `Asset/equipment mapping was not saved (HTTP ${result.status}). Please retry.`);
    }
}

/** Also inspect the reverse pointer, to catch legacy or interrupted mappings. */
async function assertNoConflictingReverseLinks(ctx: OrgContext, unitId: string, tag: string) {
    const [units, assets] = await Promise.all([
        listDocs(`organizations/${ctx.orgId}/structure`), listDocs(assetCol(ctx.orgId)),
    ]);
    const otherUnit = units.find((u) => u.id !== unitId && str(u.data.level) === 'work_center'
        && isObj(u.data.attributes) && str(u.data.attributes.assetTag) === tag);
    if (otherUnit) throw new HttpError(409, `Asset ${tag} is already referenced by equipment ${str(otherUnit.data.code)}. Resolve that mapping first.`);
    const anotherAsset = assets.find((a) => a.id !== tag && str(a.data.workCenterId) === unitId
        && !['disposed', 'deleted'].includes(str(a.data.status)));
    if (anotherAsset) throw new HttpError(409, `Equipment is already referenced by asset ${anotherAsset.id}. Resolve that mapping first.`);
}

/** Validates that an asset can be linked to a work center. Returns the asset name. */
export async function checkWorkCenterAsset(ctx: OrgContext, parentId: string, workCenterId: string, tag: string): Promise<string> {
    if (!TAG_RE.test(tag)) throw new HttpError(400, 'Choose an asset from the list.');
    const asset = await getDoc(`${assetCol(ctx.orgId)}/${tag}`);
    if (!asset) throw new HttpError(404, 'Asset not found. Refresh the list.');
    if (!assetIsAssignable(asset.data, workCenterId)) throw new HttpError(409, `${tag} is already assigned to another equipment unit or not available.`);
    const unit = await getDoc(structPath(ctx.orgId, workCenterId));
    if (!unit || str(unit.data.level) !== 'work_center') throw new HttpError(404, 'The equipment unit no longer exists.');
    const wcAttrs = isObj(unit.data.attributes) ? unit.data.attributes : {};
    if (!unitIsAssignable(wcAttrs, tag)) throw new HttpError(409, 'The equipment unit is already mapped to another asset.');
    await matchingEquipmentClass(ctx, unit, asset);
    await assertNoConflictingReverseLinks(ctx, workCenterId, tag);
    const { siteId } = await lineage(ctx.orgId, parentId);
    if (str(asset.data.siteId) && siteId && str(asset.data.siteId) !== siteId) throw new HttpError(409, 'Asset and equipment must be located at the same site.');
    return str(asset.data.name);
}

/** Updates both sides of a one-to-one mapping in the same optimistic Firestore commit.
 * Existing approved assets are never silently replaced with new draft assets.
 */
export async function linkWorkCenterAsset(ctx: OrgContext, workCenter: { id: string; code: string; parentId: string }, previousTag: string, tag: string): Promise<string> {
    const unitPath = structPath(ctx.orgId, workCenter.id);
    const unit = await getDoc(unitPath);
    if (!unit) throw new HttpError(404, 'Equipment no longer exists.');
    const attrs: Obj = isObj(unit.data.attributes) ? { ...unit.data.attributes } : {};
    const currentTag = str(attrs.assetTag);
    if (currentTag && currentTag !== previousTag) throw new HttpError(409, 'Equipment mapping changed. Refresh and try again.');
    if (tag && previousTag && previousTag !== tag) throw new HttpError(409, 'Unlink the previous asset before selecting another.');
    const now = nowIso();
    const writes: Array<{ path: string; fields: Fields; updateTime?: string }> = [];
    let name = '';
    if (tag) {
        name = await checkWorkCenterAsset(ctx, workCenter.parentId, workCenter.id, tag);
        const asset = await getDoc(`${assetCol(ctx.orgId)}/${tag}`);
        if (!asset) throw new HttpError(404, 'Asset no longer exists.');
        attrs.assetTag = tag;
        attrs.assetTagName = name;
        if (str(asset.data.workCenterId) !== workCenter.id || str(asset.data.workCenterCode) !== workCenter.code) {
            writes.push({ path: `${assetCol(ctx.orgId)}/${tag}`,
                fields: { workCenterId: workCenter.id, workCenterCode: workCenter.code,
                    history: withHistory(asset, ctx, 'linked', `Linked to equipment unit ${workCenter.code}`),
                    updatedAt: now }, updateTime: asset.updateTime });
        }
    } else {
        if (!previousTag) throw new HttpError(400, 'Nothing to unlink.');
        const asset = await getDoc(`${assetCol(ctx.orgId)}/${previousTag}`);
        if (asset && str(asset.data.workCenterId) === workCenter.id) {
            writes.push({ path: `${assetCol(ctx.orgId)}/${previousTag}`,
                fields: { workCenterId: '', workCenterCode: '',
                    history: withHistory(asset, ctx, 'unlinked', `Unlinked from equipment unit ${workCenter.code}`), updatedAt: now },
                updateTime: asset.updateTime });
        }
        delete attrs.assetTag;
        delete attrs.assetTagName;
    }
    writes.push({ path: unitPath, fields: { attributes: attrs, updatedAt: now }, updateTime: unit.updateTime });
    await commitAssetEquipmentWrites(writes);
    await rec(ctx, 'data', tag ? 'org.assets.linked' : 'org.assets.unlinked',
        tag || previousTag, `Equipment ${workCenter.code}; one asset per unit`, ctx.orgId);
    return name;
}

async function unlinkFromWorkCenter(ctx: OrgContext, asset: Doc) {
    const wcId = str(asset.data.workCenterId);
    if (!wcId || !NODE_ID_RE.test(wcId)) return;
    const wc = await getDoc(structPath(ctx.orgId, wcId));
    if (!wc || !isObj(wc.data.attributes) || str(wc.data.attributes.assetTag) !== asset.id) return;
    const attributes = { ...wc.data.attributes };
    delete attributes.assetTag;
    delete attributes.assetTagName;
    await updateFields(structPath(ctx.orgId, wcId), { attributes, updatedAt: nowIso() });
}

async function renameOnWorkCenter(ctx: OrgContext, wcId: string, tag: string, name: string) {
    if (!NODE_ID_RE.test(wcId)) return;
    const wc = await getDoc(structPath(ctx.orgId, wcId));
    if (!wc || !isObj(wc.data.attributes) || str(wc.data.attributes.assetTag) !== tag || str(wc.data.attributes.assetTagName) === name) return;
    await updateFields(structPath(ctx.orgId, wcId), { attributes: { ...wc.data.attributes, assetTagName: name }, updatedAt: nowIso() });
}

/** Equipment units are classified from the organization's asset catalog. Returns null when no class applies. */
export async function readUnitClass(ctx: OrgContext, code: string, required: boolean): Promise<{ code: string; name: string; categoryCode: string; subcategoryCode: string } | null> {
    const modules = isObj(ctx.org.data.modules) ? ctx.org.data.modules : {};
    if (modules.AST !== true) {
        if (code) throw new HttpError(400, 'Enable Asset Management (AST) under Modules to classify equipment units.');
        return null;
    }
    if (!code) {
        if (required) throw new HttpError(400, 'Choose the equipment class from the asset catalog.');
        return null;
    }
    if (!CODE_RE.test(code)) throw new HttpError(400, 'Choose an equipment class from the asset catalog.');
    const dict = await orgDictionary(ctx);
    const c = dict.classes.get(code);
    if (!c) throw new HttpError(400, 'Choose an equipment class from the asset catalog.');
    return { code, name: str(c.name), categoryCode: str(c.categoryCode), subcategoryCode: str(c.subcategoryCode) };
}

/** Creates the draft asset that represents a new equipment unit, so its attributes can be configured and confirmed. */
export async function createUnitAsset(ctx: OrgContext, unit: { id: string; code: string; name: string }, classCode: string): Promise<string> {
    const dict = await orgDictionary(ctx);
    const c = dict.classes.get(classCode);
    if (!c) throw new HttpError(400, 'Choose an equipment class from the asset catalog.');
    const info = classOut(dict, classCode);
    const { siteId, legalEntityId } = await lineage(ctx.orgId, unit.id);
    const seq = await nextOrgCounter(ctx.orgId, 'assetSeq');
    if (seq > 999999) throw new HttpError(400, 'Asset numbering is exhausted.');
    const tag = `AST-${String(seq).padStart(6, '0')}`;
    const now = nowIso();
    const attributes: Obj = { 'ATT-IDN-001': unit.name };
    const data: Fields = {
        name: unit.name,
        description: '',
        classCode,
        className: str(c.name),
        groupCode: str(c.groupCode),
        categoryCode: str(c.categoryCode),
        subcategoryCode: str(c.subcategoryCode),
        dictionaryVersion: dict.version,
        maintenanceDefaults: classMaintenanceDefaults(dict,classCode),
        attributes,
        nodeId: unit.id,
        nodeCode: unit.code,
        nodeName: unit.name,
        nodeLevel: 'work_center',
        siteId,
        legalEntityId,
        workCenterId: unit.id,
        workCenterCode: unit.code,
        status: 'draft',
        completeness: completeness(info, attributes),
        createdAt: now,
        createdBy: ctx.uid,
        createdByName: displayName(ctx),
        updatedAt: now,
        history: [{ at: now, by: ctx.uid, byName: displayName(ctx), action: 'created', note: `Created with equipment unit ${unit.code}` }],
    };
    const unitDoc = await getDoc(structPath(ctx.orgId, unit.id));
    if (!unitDoc) throw new HttpError(404, 'Equipment unit not found.');
    const unitAttrs: Obj = isObj(unitDoc.data.attributes) ? { ...unitDoc.data.attributes } : {};
    if (!unitIsAssignable(unitAttrs)) throw new HttpError(409, 'The equipment is already mapped to an asset.');
    await commitAssetEquipmentWrites([
        { path: `${assetCol(ctx.orgId)}/${tag}`, fields: data, create: true },
        { path: structPath(ctx.orgId, unit.id), fields: { attributes: { ...unitAttrs, assetTag: tag, assetTagName: unit.name }, updatedAt: now }, updateTime: unitDoc.updateTime },
    ]);
    await rec(ctx, 'data', 'org.assets.create', `${tag} ${unit.name}`, `${classCode} ${str(c.name)} for equipment unit ${unit.code}`, ctx.orgId);
    return tag;
}

/** When an equipment unit is deleted: a never-approved draft asset goes with it, an approved asset is only unlinked. */
export async function releaseUnitAsset(ctx: OrgContext, unit: Doc): Promise<void> {
    const tag = isObj(unit.data.attributes) ? str(unit.data.attributes.assetTag) : '';
    if (!TAG_RE.test(tag)) return;
    const asset = await getDoc(`${assetCol(ctx.orgId)}/${tag}`);
    if (!asset) return;
    const status = str(asset.data.status);
    if (['pending_approval', 'change_pending', 'disposal_pending', 'lifecycle_pending'].includes(status)) throw new HttpError(400, `${tag} is waiting for approval. Have it decided before deleting the equipment unit.`);
    if (['draft', 'rejected'].includes(status) && !str(asset.data.approvedAt)) {
        await deleteDoc(`${assetCol(ctx.orgId)}/${tag}`);
        await rec(ctx, 'data', 'org.assets.delete', `${tag} ${str(asset.data.name)}`, `Draft removed with equipment unit ${str(unit.data.code)}`, ctx.orgId);
        return;
    }
    await linkWorkCenterAsset(ctx, { id: unit.id, code: str(unit.data.code), parentId: str(unit.data.parentId) }, tag, '');
}

async function getWorkCenter(ctx: OrgContext, id: string, scope: Set<string> | 'all'): Promise<Doc> {
    const wc = NODE_ID_RE.test(id) ? await getDoc(structPath(ctx.orgId, id)) : null;
    if (!wc || str(wc.data.level) !== 'work_center') throw new HttpError(404, 'Equipment unit not found.');
    if (!inScope(scope, wc.id)) throw new HttpError(403, 'This equipment unit is outside your assigned scope.');
    return wc;
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const assetRoutes = {
    // Read-only reconciliation of library asset classes against the published tools catalogue. No changes.
    'POST /api/admin/assets/catalog/tool-reconciliation': [
        staff('admin.assets.catalog.tool_reconciliation', 'read', async () => {
            const d = await activeDictionary();
            const tools = await publishedToolCatalogueForReconciliation();
            if (!tools.version || !tools.items.length) throw new HttpError(409, 'Publish the maintenance tools and equipment catalogue before running reconciliation.');
            const classes = Array.from(d.classes.values()).map(c=>({code:str(c.code),name:str(c.name),synonyms:strs(c.synonyms)}));
            const rows = compareAssetTools(classes,tools.items);
            const counts:Record<string,number>={};
            for(const row of rows)counts[row.status]=(counts[row.status]||0)+1;
            return {assetVersion:d.version,assetCount:classes.length,toolVersion:tools.version,toolCount:tools.items.length,counts,rows};
        }),
    ],
    // ----- Organization: dictionary (read only) -----
    'POST /api/org/assets/dictionary/tree': [
        orgRoute('org.assets.dictionary.tree', null, async (ctx) => {
            requireAst(ctx);
            needCatalogAccess(ctx);
            const o=await getDoc('organizations/'+ctx.orgId);return treeOut(await orgDictionary(ctx),str(o?.data.industry));
        }),
    ],

    'POST /api/org/assets/dictionary/class': [
        orgRoute('org.assets.dictionary.class', null, async (ctx) => {
            requireAst(ctx);
            needCatalogAccess(ctx);
            const o=await getDoc('organizations/'+ctx.orgId);return classOut(await orgDictionary(ctx),str(ctx.body.code),str(o?.data.industry));
        }),
    ],

    // ----- Organization: asset register -----
    'POST /api/org/assets/defaults': [
        orgRoute('org.assets.defaults','AST.view',async ctx=>{
            requireAst(ctx);
            const tag=str(ctx.body.tag);
            let classCode=str(ctx.body.classCode);
            if(tag)classCode=str((await getAsset(ctx,tag)).data.classCode);
            else if(!hasPerm(ctx.permissions,'AST.create'))throw new HttpError(403,'Asset creation permission is required to preview defaults.');
            const dict=await orgDictionary(ctx);
            if(!dict.classes.has(classCode))return {available:false,version:'',pinned:false,assemblies:[],coverage:null,executionAuthorized:false};
            const assemblies=classAssemblyMappings(dict,classCode),c=dict.classes.get(classCode)!;
            const basis=classScopeBasis(c);
            const base={available:true,source:'ael',scopeBasis:basis,version:'Engineering library '+dict.version,libraryVersion:dict.version,releaseId:dict.releaseId,pinned:false,assemblies,coverage:isObj(c.maintenanceScope)?c.maintenanceScope:null,engineeringAssetCode:str(c.engineeringAssetCode),executionAuthorized:false};
            const mappingCode=str(ctx.body.mappingCode);
            if(!mappingCode)return base;
            const selected=assemblies.find(a=>str(a.code)===mappingCode);
            if(!selected)throw new HttpError(400,'Choose an assembly mapped to this asset class.');
            return {...await candidateAssemblyDefaults({source:'ael',assemblyCode:str(selected.assemblyCode),classCode,mappingCode}),assemblies,selectedMappingCode:mappingCode};
        }),
    ],
    'POST /api/org/assets/hierarchy': [
        orgRoute('org.assets.hierarchy','AST.view',async ctx=>{
            requireAst(ctx);
            const id=str(ctx.body.id)||'root';
            const scope=await scopeOf(ctx);
            const docs=await listDocs(`organizations/${ctx.orgId}/structure`);
            const byId=new Map(docs.map(d=>[d.id,d]));
            const visible=new Set<string>();
            for(const d of docs){
                if(!inScope(scope,d.id)||!['group','legal_entity','site','department','cost_center','work_center','equipment','assembly'].includes(str(d.data.level)))continue;
                let at=d.id;
                for(let i=0;i<15&&at&&at!=='root';i++){
                    if(visible.has(at))break;
                    const n=byId.get(at);if(!n)break;visible.add(at);at=str(n.data.parentId);
                }
            }
            if(id!=='root'&&!visible.has(id))throw new HttpError(403,'This unit is outside your assigned asset scope.');
            const node=byId.get(id);
            const compact=(d:Doc)=>({id:d.id,parentId:str(d.data.parentId),code:str(d.data.code),name:str(d.data.name),level:str(d.data.level),status:str(d.data.status),catalogueAssembly:isObj(d.data.catalogueAssembly)?d.data.catalogueAssembly:null,defaultAssemblyPending:equipmentDefaultsPending(d.data),inScope:inScope(scope,d.id)});
            const ancestors:ReturnType<typeof compact>[]=[];
            let parent=str(node?.data.parentId);
            for(let i=0;i<15&&parent&&parent!=='root';i++){const d=byId.get(parent);if(!d)break;ancestors.unshift(compact(d));parent=str(d.data.parentId);}
            const canCreateEquipment=!!node&&str(node.data.level)==='cost_center'&&str(node.data.status)!=='inactive'&&inScope(scope,node.id)&&hasPerm(ctx.permissions,'AST.create')&&hasPerm(ctx.permissions,'ADM.structure')&&await allowedAt(ctx,['AST.create'],node.id,'write')&&await allowedAt(ctx,['ADM.structure'],node.id,'write');
            const attrs=isObj(node?.data.attributes)?node.data.attributes:{};
            const children=docs.filter(d=>visible.has(d.id)&&str(d.data.parentId)===id);
            const pendingAssemblyIds:string[]=[];
            if(hasPerm(ctx.permissions,'ADM.structure')){
                const candidates=(node&&str(node.data.level)==='work_center'?[node]:node&&str(node.data.level)==='cost_center'?children:[]).filter(d=>inScope(scope,d.id)&&equipmentDefaultsPending(d.data));
                for(const d of candidates)if(await allowedAt(ctx,['ADM.structure'],d.id,'write'))pendingAssemblyIds.push(d.id);
            }
            return {node:node?compact(node):null,ancestors,pendingAssemblyIds,children:children.map(compact).sort((a,b)=>a.code.localeCompare(b.code)),canCreateEquipment,canCreateAsset:!!node&&inScope(scope,node.id)&&str(node.data.status)!=='inactive'&&['site','department','cost_center'].includes(str(node.data.level))&&hasPerm(ctx.permissions,'AST.create')&&await allowedAt(ctx,['AST.create'],node.id,'write'),canLoadAssemblies:!!node&&str(node.data.level)==='work_center'&&str(node.data.status)!=='inactive'&&!!str(attrs.equipmentClass)&&inScope(scope,node.id)&&hasPerm(ctx.permissions,'ADM.structure')&&await allowedAt(ctx,['ADM.structure'],node.id,'write'),attributes:canCreateEquipment?attrs:{},equipmentClass:str(attrs.equipmentClass),equipmentClassName:str(attrs.equipmentClassName),assetTag:node&&inScope(scope,node.id)?str(attrs.assetTag):'',canAssignEquipment:!!node&&str(node.data.level)==='work_center'&&str(node.data.status)!=='inactive'&&inScope(scope,node.id)&&!str(attrs.assetTag)&&!!str(attrs.equipmentClass)&&hasPerm(ctx.permissions,'AST.create')&&hasPerm(ctx.permissions,'ADM.structure')&&await allowedAt(ctx,['AST.create'],node.id,'write')};
        }),
    ],

    'POST /api/org/assets/list': [
        orgRoute('org.assets.list', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const scope = await scopeOf(ctx);
            const docs = await listDocs(assetCol(ctx.orgId));
            const assets = docs.filter((d) => inScope(scope, str(d.data.nodeId))).map((d) => assetOut(d));
            return {
                assets,
                scope: scope === 'all' ? 'all' : 'assigned',
                can: {
                    create: hasPerm(ctx.permissions, 'AST.create'),
                    edit: hasPerm(ctx.permissions, 'AST.edit'),
                    approve: hasPerm(ctx.permissions, 'AST.approve'),
                    remove: hasPerm(ctx.permissions, 'AST.delete'),
                },
            };
        }),
    ],

    'POST /api/org/assets/get': [
        orgRoute('org.assets.get', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const doc = await getAsset(ctx, str(ctx.body.tag));
            return {
                asset: assetOut(doc, true),
                myUid: ctx.uid,
                can: {
                    create: hasPerm(ctx.permissions, 'AST.create'),
                    edit: hasPerm(ctx.permissions, 'AST.edit'),
                    approve: hasPerm(ctx.permissions, 'AST.approve'),
                    remove: hasPerm(ctx.permissions, 'AST.delete'),
                },
            };
        }),
    ],

    'POST /api/org/assets/locations': [
        orgRoute('org.assets.locations', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const scope = await scopeOf(ctx);
            const nodes = (await listDocs(`organizations/${ctx.orgId}/structure`))
                .filter((n) => LOCATION_LEVELS.includes(str(n.data.level)) && str(n.data.status) !== 'inactive' && inScope(scope, n.id))
                .map((n) => ({ id: n.id, code: str(n.data.code), name: str(n.data.name), level: str(n.data.level) }))
                .sort((a, b) => a.code.localeCompare(b.code));
            return { locations: nodes };
        }),
    ],

    'POST /api/org/assets/save': [
        orgRoute('org.assets.save', null, async (ctx) => {
            requireAst(ctx);
            const tag = str(ctx.body.tag);
            const isNew = !tag;
            if (!hasPerm(ctx.permissions, isNew ? 'AST.create' : 'AST.edit')) throw new HttpError(403, 'You do not have permission to do this.');
            const scope = await scopeOf(ctx);
            const name = text(ctx.body, 'name', 2, 80, 'Enter the asset name (2 to 80 characters).');
            const description = text(ctx.body, 'description', 0, 500, 'Description can be up to 500 characters.');
            const forWorkCenter = isNew ? str(ctx.body.workCenterId) : '';
            const nodeId = forWorkCenter || str(ctx.body.nodeId);
            if (!NODE_ID_RE.test(nodeId)) throw new HttpError(400, 'Choose where the asset is located.');
            if (!inScope(scope, nodeId)) throw new HttpError(403, 'You can only place assets inside your assigned scope.');
            await requireAssetRight(ctx, [isNew ? 'AST.create' : 'AST.edit'], nodeId);
            const { node, siteId, legalEntityId } = await lineage(ctx.orgId, nodeId);
            if (!node || !LOCATION_LEVELS.includes(str(node.data.level))) throw new HttpError(400, 'Assets are located at a site, department, cost center or equipment unit.');
            if (!forWorkCenter && str(node.data.level) === 'work_center' && isNew) throw new HttpError(400, 'An asset at an equipment unit must be linked through the one-to-one equipment selector.');
            if (forWorkCenter) {
                if (str(node.data.level) !== 'work_center') throw new HttpError(400, 'Choose an equipment unit.');
                if (str(node.data.status) === 'inactive') throw new HttpError(409, 'Inactive equipment cannot accept a new asset.');
                if (!hasPerm(ctx.permissions, 'ADM.structure')) throw new HttpError(403, 'You need the organization design permission to attribute an asset to an equipment unit.');
                if (isObj(node.data.attributes) && str(node.data.attributes.assetTag)) throw new HttpError(409, 'This equipment unit already has an asset. Unlink it first.');
            }
            const dict = await orgDictionary(ctx);
            const existing = isNew ? null : await getAsset(ctx, tag, scope);
            if (existing && str(existing.data.workCenterId) && nodeId !== str(existing.data.nodeId)) throw new HttpError(400, `This asset belongs to equipment unit ${str(existing.data.workCenterCode)}. Unlink it there before moving it.`);
            const classCode = existing ? str(existing.data.classCode) : str(ctx.body.classCode);
            if (existing && str(ctx.body.classCode) && str(ctx.body.classCode) !== classCode) throw new HttpError(400, 'The asset class cannot be changed after creation. Create a new asset instead.');
            const info = classOut(dict, classCode);
            if (forWorkCenter) {
                const wcAttrs = isObj(node.data.attributes) ? node.data.attributes : {};
                if (!unitIsAssignable(wcAttrs)) throw new HttpError(409, 'This equipment already has an asset. Refresh before creating another.');
                const claimed = (await listDocs(assetCol(ctx.orgId))).find((a) => str(a.data.workCenterId) === forWorkCenter
                    && !['disposed', 'deleted'].includes(str(a.data.status)));
                if (claimed) throw new HttpError(409, `Equipment is already referenced by asset ${claimed.id}.`);
                const equipment = await unitClassification(ctx, str(wcAttrs.equipmentClass));
                const cls = dict.classes.get(classCode);
                if (!cls || !identicalAssetEquipmentClass(
                    { classCode, categoryCode: str(cls.categoryCode), subcategoryCode: str(cls.subcategoryCode) }, equipment)) {
                    throw new HttpError(409, 'Asset class must match the chosen equipment category, subcategory and class.');
                }
            }
            const attributes = await readAssetAttributes(info, ctx.body.attributes, false);
            attributes['ATT-IDN-001'] = name;
            const now = nowIso();
            const location = { nodeId, nodeCode: str(node.data.code), nodeName: str(node.data.name), nodeLevel: str(node.data.level), siteId, legalEntityId };
            if (existing) {
                if(siteId!==str(existing.data.siteId))await assertUtilitySourceUnlinked(ctx.orgId,tag);
                const status = str(existing.data.status);
                if (status === 'pending_approval' || status === 'change_pending' || status === 'disposal_pending' || status === 'lifecycle_pending') throw new HttpError(400, 'This asset is waiting for approval and cannot be changed now.');
                if (status === 'validation_pending') throw new HttpError(400, 'This asset is approved and waits for its label to be installed and scanned back. Changes can be requested once it is validated.');
                if (status === 'disposed') throw new HttpError(400, 'Disposed assets cannot be changed.');
                if (status === 'active') {
                    // Changes to an approved asset are held for approval and applied only when approved.
                    const note = text(ctx.body, 'note', 5, 300, 'Give the reason for the change (5 to 300 characters).');
                    if (ctx.body.confirmed !== true) throw new HttpError(400, 'Confirm the changed attributes before sending them for approval.');
                    await readAssetAttributes(info, attributes, true);
                    const pending: Obj = { name, description, attributes, ...location, completeness: completeness(info, attributes) };
                    await updateFields(`${assetCol(ctx.orgId)}/${tag}`, {
                        status: 'change_pending',
                        pending,
                        pendingNote: note,
                        submittedBy: ctx.uid,
                        submittedByName: displayName(ctx),
                        submittedAt: now,
                        updatedAt: now,
                        history: withHistory(existing, ctx, 'change_requested', note),
                    });
                    await rec(ctx, 'data', 'org.assets.change_requested', `${tag} ${name}`, note, ctx.orgId);
                    return { tag, status: 'change_pending' };
                }
                await updateFields(`${assetCol(ctx.orgId)}/${tag}`, {
                    name,
                    description,
                    attributes,
                    ...location,
                    completeness: completeness(info, attributes),
                    updatedAt: now,
                    updatedBy: ctx.uid,
                    history: withHistory(existing, ctx, 'edited'),
                });
                if (str(existing.data.workCenterId)) await renameOnWorkCenter(ctx, str(existing.data.workCenterId), tag, name);
                await rec(ctx, 'data', 'org.assets.update', `${tag} ${name}`, `${Object.keys(attributes).length} attributes`, ctx.orgId);
                return { tag, status };
            }
            const seq = await nextOrgCounter(ctx.orgId, 'assetSeq');
            if (seq > 999999) throw new HttpError(400, 'Asset numbering is exhausted.');
            const newTag = `AST-${String(seq).padStart(6, '0')}`;
            const c = dict.classes.get(classCode) as Obj;
            const data: Fields = {
                name,
                description,
                classCode,
                className: str(c.name),
                groupCode: str(c.groupCode),
                categoryCode: str(c.categoryCode),
                subcategoryCode: str(c.subcategoryCode),
                dictionaryVersion: dict.version,
                maintenanceDefaults: classMaintenanceDefaults(dict,classCode),
                attributes,
                ...location,
                workCenterId: forWorkCenter,
                workCenterCode: forWorkCenter ? str(node.data.code) : '',
                status: 'draft',
                completeness: completeness(info, attributes),
                createdAt: now,
                createdBy: ctx.uid,
                createdByName: displayName(ctx),
                updatedAt: now,
                history: [{ at: now, by: ctx.uid, byName: displayName(ctx), action: 'created', note: '' }],
            };
            if (forWorkCenter) {
                const wcAttrs: Obj = isObj(node.data.attributes) ? { ...node.data.attributes } : {};
                if (!unitIsAssignable(wcAttrs)) throw new HttpError(409, 'This equipment is already mapped. Refresh before continuing.');
                await commitAssetEquipmentWrites([
                    { path: `${assetCol(ctx.orgId)}/${newTag}`, fields: data, create: true },
                    { path: structPath(ctx.orgId, forWorkCenter),
                        fields: { attributes: { ...wcAttrs, assetTag: newTag, assetTagName: name }, updatedAt: now },
                        updateTime: node.updateTime },
                ]);
                await rec(ctx, 'data', 'org.structure.asset_linked', `Equipment unit ${str(node.data.code)}`, `${newTag} created for this equipment unit`, ctx.orgId);
            } else if (!(await writeDoc(`${assetCol(ctx.orgId)}/${newTag}`, data, { exists: false }))) throw new HttpError(409, 'Please try again.');
            await rec(ctx, 'data', 'org.assets.create', `${newTag} ${name}`, `${classCode} at ${location.nodeCode}`, ctx.orgId);
            return { tag: newTag, status: 'draft' };
        }),
    ],

    'POST /api/org/assets/action': [
        orgRoute('org.assets.action', null, async (ctx) => {
            requireAst(ctx);
            const action = str(ctx.body.action);
            const doc = await getAsset(ctx, str(ctx.body.tag));
            const tag = doc.id;
            const status = str(doc.data.status) || 'draft';
            const note = str(ctx.body.note).trim().slice(0, 300);
            const now = nowIso();
            const path = `${assetCol(ctx.orgId)}/${tag}`;
            const need = (perm: string) => requireAssetRight(ctx, [perm], str(doc.data.nodeId));
            const label = `${tag} ${str(doc.data.name)}`;

            if (action === 'submit') {
                await requireAssetRight(ctx, ['AST.create', 'AST.edit'], str(doc.data.nodeId));
                if (status !== 'draft' && status !== 'rejected') throw new HttpError(400, 'Only drafts or rejected assets can be submitted.');
                if (ctx.body.confirmed !== true) throw new HttpError(400, 'Review the attributes and tick the confirmation before submitting.');
                const info = classOut(await orgDictionary(ctx), str(doc.data.classCode));
                await readAssetAttributes(info, isObj(doc.data.attributes) ? doc.data.attributes : {}, true);
                await updateFields(path, { status: 'pending_approval', attributesConfirmedBy: ctx.uid, attributesConfirmedByName: displayName(ctx), attributesConfirmedAt: now, submittedBy: ctx.uid, submittedByName: displayName(ctx), submittedAt: now, updatedAt: now, history: withHistory(doc, ctx, 'submitted', note) });
                await rec(ctx, 'data', 'org.assets.submitted', label, 'Sent for approval', ctx.orgId);
                return { status: 'pending_approval' };
            }

            if (action === 'request_disposal') {
                // Disposals are now raised on the asset (Disposal & retirement): carrying amount, proceeds, chart of
                // authority and independent confirmation. Requests already waiting are still decided below.
                throw new HttpError(409, 'Raise disposals in the asset\'s Disposal & retirement section: it goes through the chart of authority and records the gain or loss.');
            }

            if (action === 'request_lifecycle') {
                // Lifecycle changes are maker-checker: proposed here, applied only when another approver agrees.
                await need('AST.edit');
                if (status !== 'active') throw new HttpError(400, 'Only approved assets with nothing waiting for approval can change lifecycle status.');
                if (note.length < 10) throw new HttpError(400, 'Give the reason for the lifecycle change (at least 10 characters).');
                if (ctx.body.confirmed !== true) throw new HttpError(400, 'Confirm the lifecycle change before sending it for approval.');
                const { lifecycleStatuses } = await import('./astLifecycle');
                const { statuses } = await lifecycleStatuses();
                const current = lifecycleOf(doc.data, statuses);
                const targetCode = str(ctx.body.lifecycleStatus).toUpperCase();
                const target = allowedTargets(current, statuses).find((x) => x.code === targetCode);
                if (!target) throw new HttpError(400, `This asset cannot move from ${current?.label ?? 'its current status'} to that status. Choose one of the allowed next statuses.`);
                await updateFields(path, { status: 'lifecycle_pending', pending: { lifecycleStatus: target.code, lifecycleLabel: target.label, lifecycleFrom: current?.code ?? '', lifecycleFromLabel: current?.label ?? '' }, pendingNote: note, submittedBy: ctx.uid, submittedByName: displayName(ctx), submittedAt: now, updatedAt: now, history: withHistory(doc, ctx, 'lifecycle_requested', `${current?.label ?? ''} → ${target.label}: ${note}`) });
                await rec(ctx, 'data', 'org.assets.lifecycle_requested', label, `${current?.code ?? ''} → ${target.code}: ${note}`, ctx.orgId);
                return { status: 'lifecycle_pending' };
            }

            if (action === 'withdraw') {
                if (str(doc.data.submittedBy) !== ctx.uid) throw new HttpError(403, 'Only the person who submitted can withdraw.');
                const back = status === 'pending_approval' ? 'draft' : status === 'change_pending' || status === 'disposal_pending' || status === 'lifecycle_pending' ? 'active' : '';
                if (!back) throw new HttpError(400, 'Nothing is waiting for approval.');
                await updateFields(path, { status: back, pending: null, pendingNote: '', updatedAt: now, history: withHistory(doc, ctx, 'withdrawn', note) });
                await rec(ctx, 'data', 'org.assets.withdrawn', label, `Back to ${back}`, ctx.orgId);
                return { status: back };
            }

            if (action === 'approve' || action === 'reject') {
                await need('AST.approve');
                if (!['pending_approval', 'change_pending', 'disposal_pending', 'lifecycle_pending'].includes(status)) throw new HttpError(400, 'Nothing is waiting for approval.');
                // Segregation of duties: nobody approves their own submission or an asset they created.
                if (str(doc.data.submittedBy) === ctx.uid || (status === 'pending_approval' && str(doc.data.createdBy) === ctx.uid)) {
                    throw new HttpError(403, 'You cannot approve or reject your own submission. Another approver must decide.');
                }
                if (action === 'reject') {
                    if (note.length < 5) throw new HttpError(400, 'Give the reason for rejecting (at least 5 characters).');
                    const back = status === 'pending_approval' ? 'rejected' : 'active';
                    await updateFields(path, { status: back, pending: null, updatedAt: now, history: withHistory(doc, ctx, 'rejected', note) });
                    await rec(ctx, 'data', 'org.assets.rejected', label, note, ctx.orgId);
                    return { status: back };
                }
                if (status === 'lifecycle_pending') {
                    const p = isObj(doc.data.pending) ? doc.data.pending : {};
                    const { lifecycleStatuses } = await import('./astLifecycle');
                    const { statuses } = await lifecycleStatuses();
                    const current = lifecycleOf({ ...doc.data, status: 'active' }, statuses);
                    const target = allowedTargets(current, statuses).find((x) => x.code === str(p.lifecycleStatus));
                    if (!target) throw new HttpError(409, 'The requested lifecycle status is no longer allowed for this asset. Reject the request so it can be raised again.');
                    await updateFields(path, { status: 'active', lifecycleStatus: target.code, lifecycleStatusAt: now, pending: null, pendingNote: '', approvedBy: ctx.uid, approvedByName: displayName(ctx), approvedAt: now, updatedAt: now, history: withHistory(doc, ctx, 'lifecycle_approved', `${current?.label ?? ''} → ${target.label}${note ? ': ' + note : ''}`) });
                    await rec(ctx, 'data', 'org.assets.lifecycle_approved', label, `${current?.code ?? ''} → ${target.code}`, ctx.orgId);
                    return { status: 'active', lifecycleStatus: target.code };
                }
                if (status === 'pending_approval') {
                    // Approved, not yet active: the asset is activated once its label is installed and scanned back (asset validation).
                    const validated = isObj(doc.data.validation) && str(doc.data.validation.at);
                    await updateFields(path, { status: validated ? 'active' : 'validation_pending', approvedBy: ctx.uid, approvedByName: displayName(ctx), approvedAt: now, updatedAt: now, history: withHistory(doc, ctx, 'approved', `${note}${validated ? '' : `${note ? ' · ' : ''}awaiting label installation and scan-back`}`) });
                    await rec(ctx, 'data', 'org.assets.approved', label, validated ? 'pending approval' : 'pending approval; awaiting label validation', ctx.orgId);
                    return { status: validated ? 'active' : 'validation_pending' };
                } else if (status === 'change_pending') {
                    const p = isObj(doc.data.pending) ? doc.data.pending : null;
                    if (!p) throw new HttpError(400, 'The pending change is missing.');
                    const fields: Fields = {};
                    for (const k of ['name', 'description', 'attributes', 'nodeId', 'nodeCode', 'nodeName', 'nodeLevel', 'siteId', 'legalEntityId', 'completeness']) if (p[k] !== undefined) fields[k] = p[k];
                    if(str(p.siteId)!==str(doc.data.siteId))await assertUtilitySourceUnlinked(ctx.orgId,tag);
                    if (str(p.siteId) !== str(doc.data.siteId) && str(doc.data.workCenterId)) {
                        await unlinkFromWorkCenter(ctx, doc);
                        fields.workCenterId = '';
                        fields.workCenterCode = '';
                    }
                    if (str(doc.data.workCenterId) && fields.name) await renameOnWorkCenter(ctx, str(doc.data.workCenterId), tag, str(fields.name));
                    await updateFields(path, { ...fields, status: 'active', pending: null, pendingNote: '', approvedBy: ctx.uid, approvedByName: displayName(ctx), approvedAt: now, updatedAt: now, history: withHistory(doc, ctx, 'change_approved', note) });
                } else {
                    await assertUtilitySourceUnlinked(ctx.orgId,tag);
                    await unlinkFromWorkCenter(ctx, doc);
                    await updateFields(path, { status: 'disposed', workCenterId: '', workCenterCode: '', disposedAt: now, approvedBy: ctx.uid, approvedByName: displayName(ctx), approvedAt: now, updatedAt: now, history: withHistory(doc, ctx, 'disposal_approved', note) });
                }
                await rec(ctx, 'data', 'org.assets.approved', label, status.replace(/_/g, ' '), ctx.orgId);
                return { status: status === 'disposal_pending' ? 'disposed' : 'active' };
            }

            throw new HttpError(400, 'Unknown action.');
        }),
    ],

    'POST /api/org/assets/delete': [
        orgRoute('org.assets.delete', 'AST.delete', async (ctx) => {
            requireAst(ctx);
            const doc = await getAsset(ctx, str(ctx.body.tag));
            await requireAssetRight(ctx, ['AST.delete'], str(doc.data.nodeId));
            if (str(ctx.body.confirm) !== doc.id) throw new HttpError(400, 'Type the asset tag exactly to confirm.');
            if (!['draft', 'rejected'].includes(str(doc.data.status)) || str(doc.data.approvedAt)) throw new HttpError(400, 'Only drafts that were never approved can be deleted. Approved assets are disposed through approval.');
            await assertUtilitySourceUnlinked(ctx.orgId,doc.id);
            await unlinkFromWorkCenter(ctx, doc);
            await deleteDoc(`${assetCol(ctx.orgId)}/${doc.id}`);
            await rec(ctx, 'data', 'org.assets.delete', `${doc.id} ${str(doc.data.name)}`, 'Draft deleted', ctx.orgId);
            return { ok: true };
        }),
    ],

    // ----- Organization: its own saved copy of the asset master data -----
    'POST /api/org/assets/dictionary/status': [
        orgRoute('org.assets.dictionary.status', 'AST.view', async (ctx) => {
            requireAst(ctx);
            let d: Loaded | null = null;
            try { d = await activeDictionary(); } catch { d = null; }
            return {
                imported: !!d,
                version: d?.version || '',
                importedAt: '',
                importedByName: 'MEMS engineering library',
                stats: d ? { groups: d.groups.length, assetClasses: d.classes.size, attributes: d.attributes.size, categories: d.categories.length, subcategories: d.subcategories.length } : {},
                memsVersion: d?.version || '',
                releaseId: d?.releaseId || '',
                source: 'ael',
                updateAvailable: false,
                canImport: false,
            };
        }),
    ],

    // ----- Organization: the asset attributed to a work center -----
    'POST /api/org/assets/work-center': [
        orgRoute('org.assets.work_center', null, async (ctx) => {
            if (!hasPerm(ctx.permissions, 'ADM.structure') && !hasPerm(ctx.permissions, 'AST.view')) throw new HttpError(403, 'You do not have permission to do this.');
            const scope = await scopeOf(ctx);
            const wc = await getWorkCenter(ctx, str(ctx.body.workCenterId), scope);
            const modules = isObj(ctx.org.data.modules) ? ctx.org.data.modules : {};
            const meta = isObj(ctx.org.data.assetDictionary) ? ctx.org.data.assetDictionary : {};
            const can = {
                create: hasPerm(ctx.permissions, 'AST.create'),
                edit: hasPerm(ctx.permissions, 'AST.edit'),
                approve: hasPerm(ctx.permissions, 'AST.approve'),
                link: hasPerm(ctx.permissions, 'ADM.structure') && hasPerm(ctx.permissions, 'AST.create'),
            };
            const unitMeta = isObj(wc.data.attributes) ? wc.data.attributes : {};
            const out = { workCenter: { id: wc.id, code: str(wc.data.code), name: str(wc.data.name),
                classCode: str(unitMeta.equipmentClass), className: str(unitMeta.equipmentClassName) },
                astEnabled: modules.AST === true, dictionaryImported: await activeDictionary().then(()=>true,()=>false), can };
            if (modules.AST !== true) return { ...out, asset: null, candidates: [] };
            const tag = isObj(wc.data.attributes) ? str(wc.data.attributes.assetTag) : '';
            const asset = TAG_RE.test(tag) ? await getDoc(`${assetCol(ctx.orgId)}/${tag}`) : null;
            let candidates: Array<{ tag: string; name: string; className: string; nodeCode: string }> = [];
            if (!asset) {
                const { siteId } = await lineage(ctx.orgId, wc.id);
                const wcAttrs = isObj(wc.data.attributes) ? wc.data.attributes : {};
                const unitClass = str(wcAttrs.equipmentClass)
                    ? await unitClassification(ctx, str(wcAttrs.equipmentClass)) : null;
                const units = await listDocs(`organizations/${ctx.orgId}/structure`);
                const previouslyClaimed = new Set(units.filter((u) => u.id !== wc.id && str(u.data.level) === 'work_center' && isObj(u.data.attributes))
                    .map((u) => str((u.data.attributes as Obj).assetTag)).filter(Boolean));
                candidates = (await listDocs(assetCol(ctx.orgId)))
                    .filter((d) => ['active', 'draft', 'validation_pending'].includes(str(d.data.status))
                        && assetIsAssignable(d.data) && !previouslyClaimed.has(d.id)
                        && unitClass !== null && identicalAssetEquipmentClass(d.data, unitClass)
                        && (!siteId || !str(d.data.siteId) || str(d.data.siteId) === siteId)
                        && inScope(scope, str(d.data.nodeId)))
                    .map((d) => ({ tag: d.id, name: str(d.data.name), className: str(d.data.className),
                        nodeCode: str(d.data.nodeCode), status: str(d.data.status) }))
                    .sort((a, b) => a.tag.localeCompare(b.tag));
            }
            return { ...out, asset: asset ? assetOut(asset, true) : null, candidates };
        }),
    ],

    'POST /api/org/assets/link': [
        orgRoute('org.assets.link', 'ADM.structure', async (ctx) => {
            requireAst(ctx);
            if (!hasPerm(ctx.permissions, 'AST.create')) throw new HttpError(403, 'You need Asset Management create rights to attribute an asset.');
            const scope = await scopeOf(ctx);
            const wc = await getWorkCenter(ctx, str(ctx.body.workCenterId), scope);
            const attrs: Obj = isObj(wc.data.attributes) ? { ...wc.data.attributes } : {};
            const previous = str(attrs.assetTag);
            const tag = str(ctx.body.tag);
            if (str(ctx.body.confirm) !== (tag || previous)) throw new HttpError(400, 'Type the asset tag exactly to confirm.');
            if (!tag && !previous) throw new HttpError(400, 'Nothing to unlink.');
            if (tag && previous && tag !== previous) throw new HttpError(409, 'Unlink the current asset first.');
            if (tag) await getAsset(ctx, tag, scope);
            const code = str(wc.data.code);
            const name = await linkWorkCenterAsset(ctx, { id: wc.id, code, parentId: str(wc.data.parentId) }, previous, tag);
            // linkWorkCenterAsset has already committed both sides with update-time
            // preconditions. Never apply a second unconditional write here.
            await rec(ctx, 'data', tag ? 'org.structure.asset_linked' : 'org.structure.asset_unlinked', `Equipment unit ${code}`, tag || previous, ctx.orgId);
            return { ok: true };
        }),
    ],

    /** Choose a compatible existing asset while creating an equipment unit. */
    'POST /api/org/assets/eligible-for-equipment': [
        orgRoute('org.assets.eligible_for_equipment', 'ADM.structure', async (ctx) => {
            requireAst(ctx);
            if (!hasPerm(ctx.permissions, 'AST.create')) throw new HttpError(403, 'Asset creation or mapping rights are required.');
            const parentId = str(ctx.body.parentId);
            const classCode = str(ctx.body.classCode);
            if (!NODE_ID_RE.test(parentId)) throw new HttpError(400, 'Choose the equipment parent cost center.');
            const parent = await getDoc(structPath(ctx.orgId, parentId));
            if (!parent || str(parent.data.level) !== 'cost_center') throw new HttpError(400, 'Equipment must be created under a cost center.');
            const scope = await scopeOf(ctx);
            if (!inScope(scope, parentId)) throw new HttpError(403, 'The selected parent is outside your permitted scope.');
            const equipment = await unitClassification(ctx, classCode);
            const { siteId } = await lineage(ctx.orgId, parentId);
            const occupied = new Set((await listDocs(`organizations/${ctx.orgId}/structure`))
                .filter((u) => str(u.data.level) === 'work_center' && isObj(u.data.attributes))
                .map((u) => str((u.data.attributes as Obj).assetTag)).filter(Boolean));
            const candidates = (await listDocs(assetCol(ctx.orgId)))
                .filter((a) => ['active', 'draft', 'validation_pending'].includes(str(a.data.status))
                    && assetIsAssignable(a.data) && !occupied.has(a.id)
                    && identicalAssetEquipmentClass(a.data, equipment)
                    && (!siteId || !str(a.data.siteId) || siteId === str(a.data.siteId))
                    && inScope(scope, str(a.data.nodeId)))
                .map((a) => ({ tag: a.id, name: str(a.data.name), classCode: str(a.data.classCode),
                    categoryCode: str(a.data.categoryCode), subcategoryCode: str(a.data.subcategoryCode),
                    status: str(a.data.status), nodeCode: str(a.data.nodeCode) }))
                .sort((a, b) => a.tag.localeCompare(b.tag));
            return { candidates };
        }),
    ],
    /** Choose compatible, unassigned equipment when creating an asset. */
    'POST /api/org/assets/eligible-equipment': [
        orgRoute('org.assets.eligible_equipment', 'AST.create', async (ctx) => {
            requireAst(ctx);
            if (!hasPerm(ctx.permissions, 'ADM.structure')) throw new HttpError(403, 'Organization design permission is required to assign equipment.');
            const classCode = str(ctx.body.classCode);
            const nodeId = str(ctx.body.nodeId);
            if (!NODE_ID_RE.test(nodeId)) throw new HttpError(400, 'Choose a location before assigning equipment.');
            const node = await getDoc(structPath(ctx.orgId, nodeId));
            const scope = await scopeOf(ctx);
            if (!node || !inScope(scope, nodeId)) throw new HttpError(403, 'Location outside your permitted scope.');
            const equipment = await unitClassification(ctx, classCode);
            const { siteId } = await lineage(ctx.orgId, nodeId);
            const occupiedEquipment = new Set((await listDocs(assetCol(ctx.orgId)))
                .filter((a) => !['disposed','deleted'].includes(str(a.data.status)))
                .map((a) => str(a.data.workCenterId)).filter(Boolean));
            const units = (await listDocs(`organizations/${ctx.orgId}/structure`))
                .filter((n) => str(n.data.level) === 'work_center' && !occupiedEquipment.has(n.id) && str(n.data.status) !== 'inactive'
                    && inScope(scope, n.id) && unitIsAssignable(isObj(n.data.attributes) ? n.data.attributes : {})
                    && str(isObj(n.data.attributes) ? n.data.attributes.equipmentClass : '') === equipment.classCode);
            const candidates = (await Promise.all(units.map(async (wc) => {
                const location = await lineage(ctx.orgId, wc.id);
                return (!siteId || location.siteId === siteId) ? { id: wc.id, code: str(wc.data.code),
                    name: str(wc.data.name), classCode, categoryCode: equipment.categoryCode,
                    subcategoryCode: equipment.subcategoryCode } : null;
            }))).filter((item): item is NonNullable<typeof item> => item !== null);
            return { candidates };
        }),
    ],

    // Assets a work center can be linked to: active, at the same site, not linked elsewhere.
    'POST /api/org/assets/options': [
        orgRoute('org.assets.options', 'ADM.structure', async (ctx) => {
            const map = isObj(ctx.org.data.modules) ? ctx.org.data.modules : {};
            if (map.AST !== true) return { enabled: false, assets: [] };
            const parentId = str(ctx.body.parentId);
            const nodeId = str(ctx.body.nodeId);
            const classCode = str(ctx.body.classCode);
            if (!NODE_ID_RE.test(parentId)) throw new HttpError(400, 'Invalid location.');
            const { siteId } = await lineage(ctx.orgId, parentId);
            const cls = classCode ? await unitClassification(ctx, classCode) : null;
            const docs = await listDocs(assetCol(ctx.orgId));
            const assets = docs
                .filter((d) => ['active','draft','validation_pending'].includes(str(d.data.status)) &&
                    (!siteId || !str(d.data.siteId) || str(d.data.siteId) === siteId) &&
                    assetIsAssignable(d.data, nodeId) &&
                    (!cls || identicalAssetEquipmentClass(d.data, cls)))
                .map((d) => ({ tag: d.id, name: str(d.data.name), className: str(d.data.className), nodeCode: str(d.data.nodeCode) }))
                .sort((a, b) => a.tag.localeCompare(b.tag));
            return { enabled: true, assets };
        }),
    ],
};
