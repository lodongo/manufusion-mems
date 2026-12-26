import { strategyLockedByCriticality } from './criticality';
import { materialUnits, mayOrder, unitSetup } from './unitRules';
import { levelsLockedByForecast } from './forecasting';
import { catalogueGuidance, type CatalogueGuidance } from './catalogueGuidance';
import {catalogueFinanceSummary,catalogueFinanceDetail,catalogueFinanceErrors} from './catalogueFinanceView';
import {integratedReleaseProblems} from './catalogueReleaseGuard';
import { industryAdoptionRecommendation } from './industryCatalog';

import { approveWithMasterIdentity, conformingStoresNumber, createNumberedMaterialRequest, materialNumberKeys, storesNumberPlan, synchroniseMaterialIdentity, validMaterialRequestId } from './materialLifecycleIds';
import { createHash } from 'crypto';
import {MATERIAL_STOCK_DIMENSIONS,UNIVERSAL_STOCK_METADATA,STOCK_META_BY_KEY,stockedPolicyToMrp} from './stockPolicyConfig';
import {METHODS as REPLENISHMENT_METHODS,factorsOf,methodOf,routeFor} from './replenishmentPlan';
import {stockMasterItems,warehouseRestrictionMaster} from './stockMasters';
import {SEGREGATED_RESTRICTIONS,binningBlock,effectiveRestriction,locationBlock,restrictionCodesOf} from './restrictionRules';
import {materialPhotos,vendorsForMaterial} from './materialMedia';
import {unitPricePerStockUnit,procurementStandardCost,inventoryNumericField} from './inventoryValuation';
import {summarizeInventoryDashboard, type DashboardStockItem} from './inventoryDashboardSummary';
// Numeric replenishment strategy parameters and their allowed ranges (material and warehouse, Inventory section).
const REPLENISHMENT_LIMITS:Record<string,{min:number;max:number;integer?:boolean;message:string}>={
    annualDemand:{min:0,max:1e12,message:'Annual demand must be 0 or more.'},
    orderCost:{min:0,max:1e9,message:'Cost per order must be 0 or more.'},
    holdingCostRate:{min:0,max:1000,message:'Holding cost must be 0 to 1000 percent per year.'},
    demandLookbackDays:{min:7,max:730,integer:true,message:'Usage look-back must be a whole number of 7 to 730 days.'},
    coverageDays:{min:0,max:3650,integer:true,message:'Coverage must be a whole number of 0 to 3650 days.'},
    emergencyLevel:{min:0,max:1e12,message:'Emergency level must be 0 or more.'},
    strategicLevel:{min:0,max:1e12,message:'Strategic buffer level must be 0 or more.'},
    rotablesInRepair:{min:0,max:1e9,message:'Units out for repair must be 0 or more.'},
    binQuantity:{min:0,max:1e12,message:'Bin quantity must be 0 or more.'},
    kanbanCardQuantity:{min:0,max:1e12,message:'Quantity per kanban card must be 0 or more.'},
    kanbanCards:{min:1,max:1000,integer:true,message:'Kanban cards must be a whole number of 1 to 1000.'},
    reviewPeriodDays:{min:1,max:365,integer:true,message:'Review period must be a whole number of 1 to 365 days.'},
    forecastMonthlyDemand:{min:0,max:1e12,message:'Forecast monthly demand must be 0 or more.'},
};
const REPLENISHMENT_NUMBER_FIELDS=Object.keys(REPLENISHMENT_LIMITS);
import { HttpError, deleteDoc, getDoc, isObj, listDocs, nowIso, num, str, writeDoc, type Obj, type Plain } from './core';
import { audit } from './audit';
import { allowedNodeIds } from './positions';
import { audited, requireAt } from './scopeGuard';
import { hasPerm, orgRoute, staff, type OrgContext, type SecureContext } from './guards';
import { bypass } from './testModeCore';
import { materialApprovalNotStarted, materialDraftCan, materialMakerCheckerConflict, materialMakerIds } from './materialDraftSecurity';
import { materialMasterDashboard } from './materialMasterDashboard';

// ---------------------------------------------------------------------------
// Material approval delegation: validated on save, dated, audited. Undated or malformed entries grant nothing.
// One person may decide at most one level of the same approval.
// ---------------------------------------------------------------------------
const DELEGATION_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DELEGATION_DAYS = 90;
type MaterialDelegation = { role: string; uid: string; start: string; end: string };

/** True only for a complete delegation of `role` to `uid` that is in force today. */
function activeDelegation(list: unknown, role: string, uid: string): boolean {
    if (!Array.isArray(list) || !role || !uid) return false;
    const today = nowIso().slice(0, 10);
    return list.some((x) => isObj(x) && str(x.role) === role && str(x.uid) === uid
        && DELEGATION_DATE.test(str(x.start)) && DELEGATION_DATE.test(str(x.end))
        && str(x.start) <= today && str(x.end) >= today);
}

/** True when `uid` already approved an earlier level of this record. */
function approvedEarlierLevel(history: unknown, uid: string): boolean {
    return Array.isArray(history) && history.some((h) => isObj(h) && str(h.by) === uid && str(h.decision) === 'approve');
}

/** Checks every delegation before it is stored: existing job role, active colleague, not yourself, dated, at most 90 days. */
async function validMaterialDelegations(ctx: OrgContext, raw: unknown): Promise<MaterialDelegation[]> {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw)) throw new HttpError(400, 'Delegations must be a list.');
    if (raw.length > 20) throw new HttpError(400, 'Up to 20 delegations are allowed.');
    if (!raw.length) return [];
    const positions = new Set((await listDocs('organizations/' + ctx.orgId + '/positions')).map((d) => d.id));
    const today = nowIso().slice(0, 10);
    const seen = new Set<string>();
    const out: MaterialDelegation[] = [];
    for (const item of raw) {
        if (!isObj(item)) throw new HttpError(400, 'Each delegation needs a job role, an employee and start and end dates.');
        const role = str(item.role), uid = str(item.uid), start = str(item.start), end = str(item.end);
        if (!positions.has(role)) throw new HttpError(400, 'Choose the delegated job role from the list.');
        if (!/^[A-Za-z0-9]{6,128}$/.test(uid)) throw new HttpError(400, 'Choose the employee who receives the delegation.');
        if (uid === ctx.uid) throw new HttpError(403, 'You cannot delegate approval authority to yourself.');
        const person = await getDoc('users/' + uid);
        if (!person || str(person.data.orgId) !== ctx.orgId || str(person.data.status) === 'disabled')
            throw new HttpError(400, 'The delegate must be an active employee of your organization.');
        if (!DELEGATION_DATE.test(start) || !DELEGATION_DATE.test(end) || Number.isNaN(Date.parse(start + 'T00:00:00Z')) || Number.isNaN(Date.parse(end + 'T00:00:00Z')))
            throw new HttpError(400, 'Every delegation needs a valid start and end date.');
        if (end < start) throw new HttpError(400, 'A delegation cannot end before it starts.');
        if (end < today) throw new HttpError(400, 'A delegation cannot end in the past.');
        if ((Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 86400000 > MAX_DELEGATION_DAYS)
            throw new HttpError(400, 'A delegation can last at most ' + MAX_DELEGATION_DAYS + ' days.');
        const key = role + '|' + uid;
        if (seen.has(key)) throw new HttpError(400, 'Each job role can be delegated to the same person only once.');
        seen.add(key);
        out.push({ role, uid, start, end });
    }
    return out;
}

// ---------------------------------------------------------------------------
// Module master data catalogs (module lists)
//
// MEMS-wide reference catalogs kept in the database, one per kind:
//   materials    PRC  MEMS Universal Material Master Catalog (MEMS-UMMC)
//   services     PRC  MEMS Universal Service Master Catalog  (MEMS-USMC)
//   gl_accounts  FIN  MEMS Universal General Ledger Account Master (MEMS-UGLAM)
//
//   module_workspaces/{module}/catalogs/{kind}                     catalog record (file name, checksum, stats, header)
//   module_workspaces/{module}/catalogs/{kind}/parts/{section}_{i} sections stored as JSON text (< 700 KB each)
//   module_workspaces/{module}/catalog_staging/{kind}/upload/{nnn} raw upload chunks, deleted after processing
//
// Every catalog has four levels (level 1 > level 2 > level 3 > item) plus a reusable attribute library and profiles.
// Each file uses its own section names (e.g. accountClasses / accounts); they are stored under generic names.
// MEMS admins upload a file; it is checked (structure, codes, references, SHA-256 checksum) and replaces the
// catalog straight away. Organizations with the module enabled read it. Uploads, rejections and downloads are audited.
// ---------------------------------------------------------------------------

type Kind = 'materials' | 'services' | 'gl_accounts';

interface KindDef {
    module: 'PRC' | 'FIN';
    area: 'procurement' | 'finance';
    label: string;
    item: string;
    levels: [string, string, string];
    keys: { l1: string; l2: string; l3: string; items: string };
    parent: { l2: string; l3: string; item: string };
    itemL1: string;
    itemL2: string;
    perms: string[];
    extra: string[];
}

const KINDS: Record<Kind, KindDef> = {
    materials: {
        module: 'PRC',
        area: 'procurement',
        label: 'Materials Master',
        item: 'Material',
        levels: ['Category', 'Subcategory', 'Family'],
        keys: { l1: 'categories', l2: 'subcategories', l3: 'families', items: 'materials' },
        parent: { l2: 'categoryCode', l3: 'subcategoryCode', item: 'familyCode' },
        itemL1: 'categoryCode',
        itemL2: 'subcategoryCode',
        perms: ['PRC.view', 'INV.view', 'ADM.structure', 'PRC.create',
            'PRC.materials.manage', 'PRC.admin',
            'PRC.materials.draft.edit.own', 'PRC.materials.draft.edit.any',
            'PRC.materials.draft.delete.own', 'PRC.materials.draft.delete.any',
            'PRC.materials.draft.submit.own', 'PRC.materials.draft.submit.any'],
        extra: [],
    },
    services: {
        module: 'PRC',
        area: 'procurement',
        label: 'Service catalog',
        item: 'Service',
        levels: ['Category', 'Subcategory', 'Family'],
        keys: { l1: 'categories', l2: 'subcategories', l3: 'families', items: 'services' },
        parent: { l2: 'categoryCode', l3: 'subcategoryCode', item: 'familyCode' },
        itemL1: 'categoryCode',
        itemL2: 'subcategoryCode',
        perms: ['PRC.view', 'INV.view', 'ADM.structure'],
        extra: [],
    },
    gl_accounts: {
        module: 'FIN',
        area: 'finance',
        label: 'GL account master',
        item: 'GL account',
        levels: ['Account class', 'Account category', 'Account group'],
        keys: { l1: 'accountClasses', l2: 'accountCategories', l3: 'accountGroups', items: 'accounts' },
        parent: { l2: 'classCode', l3: 'categoryCode', item: 'groupCode' },
        itemL1: 'classCode',
        itemL2: 'categoryCode',
        perms: ['FIN.view', 'ADM.structure'],
        extra: ['normalBalance', 'accountRole', 'accountType', 'postingMode'],
    },
};

// Internal section names (kept for catalogs already stored).
const SECTIONS = ['attributeDomains', 'attributes', 'profiles', 'categories', 'subcategories', 'families', 'items'] as const;
type Section = (typeof SECTIONS)[number];
const DATA_TYPES = ['text', 'integer', 'decimal', 'boolean', 'date', 'enum', 'multi_select', 'country', 'currency', 'file'];
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._ /-]{0,59}$/;
const MAX_UPLOAD_BYTES = 48_000_000;
const MAX_CHUNKS = 140;
const PART_BYTES = 700_000;

const base = (kind: Kind) => `module_workspaces/${KINDS[kind].module}/catalogs/${kind}`;
const staging = (kind: Kind) => `module_workspaces/${KINDS[kind].module}/catalog_staging/${kind}`;
const stagedUpload = (kind:Kind,id:string) => `${staging(kind)}/uploads/${id}`;
const stagedChunk = (kind:Kind,id:string,index:number) =>
    `${stagedUpload(kind,id)}/chunks/${String(index).padStart(3,'0')}`;
const uploadIdOf = (value:unknown) => {
    const id=str(value);
    if(!/^[a-f0-9]{32}$/.test(id))throw new HttpError(400,'Invalid or missing upload session. Start a new upload.');
    return id;
};
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

function kindOf(v: unknown, allowed: Kind[]): Kind {
    const k = str(v) as Kind;
    if (!allowed.includes(k)) throw new HttpError(400, 'Choose a catalog.');
    return k;
}

function rec(ctx: SecureContext, action: string, target: string, details = '') {
    return audit([{ category: 'admin', action, actor: ctx.actor, meta: ctx.meta, target: { label: target }, details, orgId: '' }]);
}

// ----- Validation -----

type Catalog = Record<Section, Obj[]> & { header: Obj };

function validate(kind: Kind, raw: unknown) {
    const def = KINDS[kind];
    const errors: string[] = [];
    const warnings: string[] = [];
    const err = (m: string) => {
        if (errors.length < 60) errors.push(m);
    };
    if (!isObj(raw)) throw new HttpError(400, 'The file is not a catalog object.');
    const declared = str(raw.catalogType);
    if (declared && declared !== kind) {
        const other = KINDS[declared as Kind]?.label ?? declared;
        err(`This file is a ${other} file. Upload it to the ${other} instead.`);
    }
    const itemsKey = Array.isArray(raw[def.keys.items]) ? def.keys.items : Array.isArray(raw.items) ? 'items' : def.keys.items;
    const cat: Catalog = {
        header: {},
        attributeDomains: arr(raw.attributeDomains),
        attributes: arr(raw.attributes),
        profiles: arr(raw.profiles),
        categories: arr(raw[def.keys.l1]),
        subcategories: arr(raw[def.keys.l2]),
        families: arr(raw[def.keys.l3]),
        items: arr(raw[itemsKey]),
    };
    const skip = new Set<string>(['attributeDomains', 'attributes', 'profiles', def.keys.l1, def.keys.l2, def.keys.l3, itemsKey]);
    for (const [k, v] of Object.entries(raw)) if (!skip.has(k)) cat.header[k] = v as Plain;

    // Older material imports placed hundreds of debit/credit posting templates in
    // the catalogue header. That exceeds the 300 KB header document limit.
    // Preserve every full rule beside its family instead of rejecting a valid JSON master.
    if (kind === 'materials' && Array.isArray(raw.familyPostingRules)) {
        const rules = arr(raw.familyPostingRules);
        const families = new Map(cat.families.map(f => [str(f.code), f]));
        const seen = new Set<string>();
        for (const rule of rules) {
            const code = str(rule.familyCode);
            if (!families.has(code) || seen.has(code)) {
                err(`Family posting rule has an unknown or duplicate family code: ${code.slice(0, 60)}.`);
                continue;
            }
            seen.add(code);
            const family = families.get(code)!;
            family.postingRule = rule;
            family.financialPostingRuleId = str(rule.ruleId);
        }
        if (rules.length !== cat.families.length)
            err(`Material posting rules cover ${rules.length} of ${cat.families.length} families.`);
        delete cat.header.familyPostingRules;
        cat.header.postingRulesLayout = {
            version: str(raw.schemaVersion),
            location: 'families[].postingRule',
            familyCount: rules.length,
            note: 'Full debit/credit templates are stored with each family to stay within the import header limit.',
        };
    }

    const unique = (list: Obj[], label: string) => {
        const seen = new Set<string>();
        for (const item of list) {
            const code = str(item.code);
            if (!CODE_RE.test(code)) err(`${label}: invalid code "${code.slice(0, 40)}".`);
            else if (seen.has(code)) err(`${label}: duplicate code ${code}.`);
            seen.add(code);
            if (str(item.name).trim().length < 2) err(`${label} ${code}: name is missing.`);
            if (str(item.name).length > 200) err(`${label} ${code}: name is too long.`);
            if (str(item.description).length > 4000) err(`${label} ${code}: description is too long.`);
        }
        return seen;
    };
    const domains = unique(cat.attributeDomains, 'Attribute domain');
    const attrs = unique(cat.attributes, 'Attribute');
    for (const a of cat.attributes) {
        const code = str(a.code);
        if (domains.size && !domains.has(str(a.domain))) err(`Attribute ${code}: unknown domain ${str(a.domain)}.`);
        if (!DATA_TYPES.includes(str(a.dataType))) err(`Attribute ${code}: unknown data type ${str(a.dataType)}.`);
        if (str(a.dataType) === 'enum' || str(a.dataType) === 'multi_select') {
            const opts = arr(a.options);
            if (!opts.length) err(`Attribute ${code}: options are missing.`);
            if (new Set(opts.map((o) => str(o.code))).size !== opts.length) err(`Attribute ${code}: duplicate option codes.`);
        }
        const pattern = isObj(a.validation) ? str(a.validation.pattern) : '';
        if (pattern) {
            try {
                if (pattern.length > 200) throw new Error('long');
                new RegExp(pattern);
            } catch {
                err(`Attribute ${code}: invalid validation pattern.`);
            }
        }
    }
    const profiles = unique(cat.profiles, 'Profile');
    for (const p of cat.profiles) for (const a of arr(p.attributes)) if (!attrs.has(str(a.code))) err(`Profile ${str(p.code)}: unknown attribute ${str(a.code)}.`);
    const checkProfiles = (label: string, o: Obj) => {
        for (const p of strs(o.profiles)) if (!profiles.has(p)) err(`${label} ${str(o.code)}: unknown profile ${p}.`);
    };
    const [L1, L2, L3] = def.levels;
    const l1 = unique(cat.categories, L1);
    cat.categories.forEach((c) => checkProfiles(L1, c));
    const l2 = unique(cat.subcategories, L2);
    for (const s of cat.subcategories) {
        if (!l1.has(str(s[def.parent.l2]))) err(`${L2} ${str(s.code)}: unknown ${L1.toLowerCase()} ${str(s[def.parent.l2])}.`);
        checkProfiles(L2, s);
    }
    const l3 = unique(cat.families, L3);
    for (const f of cat.families) if (!l2.has(str(f[def.parent.l3]))) err(`${L3} ${str(f.code)}: unknown ${L2.toLowerCase()} ${str(f[def.parent.l3])}.`);
    unique(cat.items, def.item);
    for (const it of cat.items) {
        const code = str(it.code);
        if (!l3.has(str(it[def.parent.item]))) err(`${def.item} ${code}: unknown ${L3.toLowerCase()} ${str(it[def.parent.item])}.`);
        checkProfiles(def.item, it);
        const list = strs(it.attributes);
        for (const a of list) if (!attrs.has(a)) err(`${def.item} ${code}: unknown attribute ${a}.`);
        const listSet = new Set(list);
        for (const a of strs(it.requiredAttributes)) if (!listSet.has(a)) err(`${def.item} ${code}: required attribute ${a} is not in its attribute list.`);
        if (!list.length && warnings.length < 30) warnings.push(`${def.item} ${code} has no attributes.`);
    }
    for(const message of catalogueFinanceErrors(kind,cat.items,isObj(raw.financialIntegration),isObj(raw.industryIntegration),isObj(raw.transactionIntegration)))err(message);
    if (!cat.items.length) err(`No ${def.keys.items} found in the file.`);
    if (!cat.attributes.length) err('No attributes found in the file.');
    const stats = {
        categories: cat.categories.length,
        subcategories: cat.subcategories.length,
        families: cat.families.length,
        items: cat.items.length,
        attributes: cat.attributes.length,
        profiles: cat.profiles.length,
        attributeDomains: cat.attributeDomains.length,
    };
    return { cat, errors, warnings, stats };
}

/** Upload checks for a catalogue file without saving anything (used to verify generated catalogue files). */
export function checkCatalogueFile(kind: 'materials' | 'services', raw: unknown) {
    const { errors, warnings, stats } = validate(kind, raw);
    return { errors, warnings, stats, releaseProblems: integratedReleaseProblems(kind, raw) };
}

function splitParts(items: Obj[]): string[] {
    const parts: string[] = [];
    let current: string[] = [];
    let bytes = 2;
    for (const item of items) {
        const s = JSON.stringify(item);
        const b = Buffer.byteLength(s, 'utf8') + 1;
        if (b > PART_BYTES) throw new HttpError(400, `Entry ${str(item.code)} is too large.`);
        if (bytes + b > PART_BYTES && current.length) {
            parts.push(`[${current.join(',')}]`);
            current = [];
            bytes = 2;
        }
        current.push(s);
        bytes += b;
    }
    parts.push(`[${current.join(',')}]`);
    return parts;
}

// ----- Loading (cached per warm instance, refreshed when a new file is loaded) -----

interface Loaded {
    kind: Kind;
    stamp: string;
    version: string;
    header: Obj;
    domains: Obj[];
    attributes: Map<string, Obj>;
    profiles: Map<string, Obj>;
    categories: Obj[];
    subcategories: Obj[];
    families: Obj[];
    items: Map<string, Obj>;
}

const cache = new Map<Kind, Loaded>();

async function load(kind: Kind): Promise<Loaded> {
    const doc = await getDoc(base(kind));
    if (!doc || str(doc.data.status) !== 'active') throw new HttpError(404, `The ${KINDS[kind].label.toLowerCase()} has not been loaded by MEMS yet.`);
    const stamp = `${str(doc.data.loadedAt)}|${str(doc.data.sha256)}`;
    const hit = cache.get(kind);
    if (hit && hit.stamp === stamp) return hit;
    const counts = isObj(doc.data.sections) ? doc.data.sections : {};
    // Release-specific, immutable part sets: changing the pointer is atomic,
    // and a failed upload cannot corrupt the previous active release.
    const activePartsBase = str(doc.data.activeRelease)
        ? `${base(kind)}/releases/${str(doc.data.activeRelease)}`
        : base(kind);
    const read = async (section: Section): Promise<Obj[]> => {
        const n = num(counts[section]) ?? 0;
        const docs = await Promise.all(Array.from({ length: n }, (_, i) => getDoc(`${activePartsBase}/parts/${section}_${i}`)));
        return docs.flatMap((d) => {
            try {
                return arr(JSON.parse(str(d?.data.json) || '[]'));
            } catch {
                return [];
            }
        });
    };
    const [domains, attributes, profiles, categories, subcategories, families, items] = await Promise.all(SECTIONS.map(read));
    let header: Obj = {};
    try {
        header = JSON.parse(str(doc.data.headerJson) || '{}') as Obj;
    } catch {
        header = {};
    }
    const loaded: Loaded = {
        kind,
        stamp,
        version: str(doc.data.version),
        header,
        domains,
        attributes: new Map(attributes.map((a) => [str(a.code), a])),
        profiles: new Map(profiles.map((p) => [str(p.code), p])),
        categories,
        subcategories,
        families,
        items: new Map(items.map((c) => [str(c.code), c])),
    };
    cache.set(kind, loaded);
    return loaded;
}

// Shape used by the catalog browser (four levels mapped to group > category > subcategory > class).
function treeOut(d: Loaded,registeredIndustry='') {
    const def = KINDS[d.kind];
    return {
        version: d.version,
        vid: d.kind,
        name: str(d.header.catalogName) || def.label,
        codingScheme: d.header.codingScheme ?? null,
        domains: d.domains.map((x) => ({ code: str(x.code), name: str(x.name) })),
        groups: d.categories.map((c) => ({ code: str(c.code), name: str(c.name), description: str(c.description), profiles: strs(c.profiles) })),
        categories: d.subcategories.map((s) => ({ code: str(s.code), groupCode: str(s[def.parent.l2]), name: str(s.name), description: str(s.description), profiles: strs(s.profiles), usefulLifeYears: null })),
        subcategories: d.families.map((f) => ({ code: str(f.code), categoryCode: str(f[def.parent.l3]), name: str(f.name), description: str(f.description), profiles: strs(f.profiles) })),
        classes: Array.from(d.items.values()).map((c) => ({
            code: str(c.code),
            subcategoryCode: str(c[def.parent.item]),
            categoryCode: str(c[def.itemL2]),
            groupCode: str(c[def.itemL1]),
            name: str(c.name),
            description: str(c.description),
            synonyms: strs(c.synonyms),
            attributeCount: strs(c.attributes).length,
            requiredCount: strs(c.requiredAttributes).length,
            usefulLifeYears: null,
            extra: Object.fromEntries(def.extra.map((k) => [k, str(c[k])])),
            financial: {...catalogueFinanceSummary(c),...(registeredIndustry?{industryRecommended:industryAdoptionRecommendation({industryScope:str(c.industryScope),industryCodes:strs(c.industryCodes)},registeredIndustry).recommended}:{})},
        })),
    };
}

function itemOut(d: Loaded, code: string,registeredIndustry='') {
    const def = KINDS[d.kind];
    const c = d.items.get(code);
    if (!c) throw new HttpError(404, 'Not found in the catalog.');
    const required = new Set(strs(c.requiredAttributes));
    const specific = new Set(strs(c.specificAttributes));
    const domainName = new Map(d.domains.map((x) => [str(x.code), str(x.name)]));
    const props = isObj(c.properties) ? c.properties : {};
    return {
        code,
        name: str(c.name),
        description: str(c.description),
        groupCode: str(c[def.itemL1]),
        categoryCode: str(c[def.itemL2]),
        subcategoryCode: str(c[def.parent.item]),
        profiles: strs(c.profiles).map((p) => ({ code: p, name: str(d.profiles.get(p)?.name) })),
        synonyms: strs(c.synonyms),
        usefulLifeYears: null,
        legacyCodes: strs(c.legacyCodes),
        properties: Object.entries(props).map(([label, value]) => ({ label: label.slice(0, 80), value: str(value).slice(0, 400) })),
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
        // Set-up guidance and usual supply route come from the catalogue file itself (setupGuidance).
        guidance: catalogueGuidance(c),
    };
}

function exportOut(d: Loaded) {
    const def = KINDS[d.kind];
    // Export exactly what was uploaded.
    return {
        ...d.header,
        attributeDomains: d.domains,
        attributes: Array.from(d.attributes.values()),
        profiles: Array.from(d.profiles.values()),
        [def.keys.l1]: d.categories,
        [def.keys.l2]: d.subcategories,
        [def.keys.l3]: d.families,
        [def.keys.items]: Array.from(d.items.values()),
    };
}

// ----- Organization access -----

function requireModule(ctx: OrgContext, kind: Kind) {
    const def = KINDS[kind];
    const map = isObj(ctx.org.data.modules) ? ctx.org.data.modules : {};
    const names: Record<string, string> = { PRC: 'Procurement (PRC)', FIN: 'Finance & Accounting (FIN)' };
    if (map[def.module] !== true) throw new HttpError(403, `${names[def.module]} is not enabled for your organization. Adopt and enable it under Modules.`);
    if (!def.perms.some((p) => hasPerm(ctx.permissions, p))) throw new HttpError(403, 'You do not have permission to do this.');
}

// ----- Routes -----

function catalogRoutes(area: 'procurement' | 'finance', allowed: Kind[]) {
    const first = allowed[0];
    const pick = (v: unknown) => kindOf(v ?? first, allowed);
    return {
        [`POST /api/admin/${area}/catalog/status`]: [
            staff(`admin.${area}.catalog.status`, 'read', async ({ body }) => {
                const kind = pick(body.kind);
                const doc = await getDoc(base(kind));
                const loaded = !!doc && str(doc.data.status) === 'active';
                return {
                    kind,
                    loaded,
                    version: str(doc?.data.version),
                    name: str(doc?.data.catalogName),
                    fileName: str(doc?.data.fileName),
                    loadedAt: str(doc?.data.loadedAt),
                    loadedBy: str(doc?.data.loadedBy),
                    size: num(doc?.data.size) ?? 0,
                    sha256: str(doc?.data.sha256),
                    stats: isObj(doc?.data.stats) ? doc?.data.stats : {},
                };
            }),
        ],

        [`POST /api/admin/${area}/catalog/begin`]: [
            staff(`admin.${area}.catalog.begin`, 'write', async (ctx) => {
                const kind = pick(ctx.body.kind);
                const size = Number(ctx.body.size);
                const totalChunks = Number(ctx.body.totalChunks);
                const sha256 = str(ctx.body.sha256);
                const fileName = str(ctx.body.fileName).replace(/[^\w .()-]/g, '').slice(0, 120);
                const uploadId=uploadIdOf(ctx.body.uploadId);
                if (!Number.isInteger(size) || size < 100 || size > MAX_UPLOAD_BYTES) throw new HttpError(400, 'The file must be between 100 bytes and 48 MB.');
                if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > MAX_CHUNKS) throw new HttpError(400, 'Invalid number of parts.');
                if (!/^[a-f0-9]{64}$/.test(sha256)) throw new HttpError(400, 'Invalid checksum.');
                // Unique upload IDs isolate concurrent attempts and avoid cross-session chunk deletion.
                const exists=await getDoc(stagedUpload(kind,uploadId));
                if(exists)throw new HttpError(409,'This upload session already exists. Start a new upload.');
                await writeDoc(stagedUpload(kind,uploadId),
                    {status:'uploading',size,sha256,totalChunks,fileName,uploadedBy:ctx.actor.email,createdAt:nowIso()});
                return {ok:true,uploadId};
            }),
        ],

        [`POST /api/admin/${area}/catalog/chunk`]: [
            staff(`admin.${area}.catalog.chunk`, 'write', async (ctx) => {
                const kind = pick(ctx.body.kind);
                const index = Number(ctx.body.index);
                const data = str(ctx.body.data);
                const uploadId=uploadIdOf(ctx.body.uploadId);
                const s = await getDoc(stagedUpload(kind,uploadId));
                if (!s || str(s.data.status) !== 'uploading' || str(s.data.uploadedBy) !== ctx.actor.email) throw new HttpError(400, 'Start the upload again.');
                const total = num(s.data.totalChunks) ?? 0;
                if (!Number.isInteger(index) || index < 0 || index >= total) throw new HttpError(400, 'Invalid part number.');
                const bytes=Buffer.from(data,'utf8');
                if(!data||bytes.length>900_000)throw new HttpError(400,'Each part must be under 900 KB.');
                const expectedHash=str(ctx.body.sha256);
                const chunkHash=createHash('sha256').update(bytes).digest('hex');
                if(expectedHash&&expectedHash!==chunkHash)throw new HttpError(400,'Chunk checksum mismatch. Retry this part.');
                const path=stagedChunk(kind,uploadId,index);
                await writeDoc(path,{index,data,sha256:chunkHash,byteCount:bytes.length});
                const verified=await getDoc(path);
                if(!verified||str(verified.data.sha256)!==chunkHash||num(verified.data.byteCount)!==bytes.length)
                    throw new HttpError(503,'Part was not verified in storage. Retry this part.');
                return {ok:true,index,sha256:chunkHash};
            }),
        ],

        [`POST /api/admin/${area}/catalog/finish`]: [
            staff(`admin.${area}.catalog.finish`, 'write', async (ctx) => {
                const kind = pick(ctx.body.kind);
                const def = KINDS[kind];
                const uploadId=uploadIdOf(ctx.body.uploadId);
                const s = await getDoc(stagedUpload(kind,uploadId));
                if (!s || str(s.data.status) !== 'uploading' || str(s.data.uploadedBy) !== ctx.actor.email) throw new HttpError(400, 'Start the upload again.');
                const total = num(s.data.totalChunks) ?? 0;
                // Retrieve every part by its expected index; do not rely on a collection listing.
                // Missing parts remain staged and are returned to the browser for targeted retry.
                const chunks:Array<Awaited<ReturnType<typeof getDoc>>>=Array(total).fill(null);
                for(let offset=0;offset<total;offset+=12){
                    const batch=await Promise.all(Array.from({length:Math.min(12,total-offset)},(_,i)=>
                        getDoc(stagedChunk(kind,uploadId,offset+i))));
                    batch.forEach((chunk,i)=>{chunks[offset+i]=chunk;});
                }
                const missing=chunks.flatMap((d,i)=>!d||num(d.data.index)!==i?[i]:[]);
                if(missing.length)return {ok:false,retryable:true,missingChunks:missing,
                    errors:[`Upload is missing ${missing.length} part(s): ${missing.slice(0,20).map(n=>n+1).join(', ')}. Retry only these parts.`],
                    warnings:[],stats:{}};
                const verifiedChunks=chunks.filter((d):d is NonNullable<typeof d>=>!!d);
                const cleanup=async()=>{
                    for(let offset=0;offset<verifiedChunks.length;offset+=12)
                        await Promise.allSettled(verifiedChunks.slice(offset,offset+12).map(chunk=>
                            deleteDoc(stagedChunk(kind,uploadId,num(chunk.data.index)??0))));
                    await deleteDoc(stagedUpload(kind,uploadId)).catch(()=>undefined);
                };
                const target = `${def.label}: ${str(s.data.fileName) || def.label}`;
                const reject = async (errors: string[], warnings: string[] = []) => {
                    await cleanup();
                    await rec(ctx, `${area}.catalog.rejected`, target, errors.slice(0, 3).join(' | '));
                    return { ok: false, errors, warnings, stats: {} };
                };
                const textAll=verifiedChunks.map((part,i)=>{
                    const content=str(part.data.data);
                    const hash=createHash('sha256').update(Buffer.from(content,'utf8')).digest('hex');
                    if(str(part.data.sha256)!==hash)
                        throw new HttpError(409,`Part ${i+1} failed storage checksum verification. Restart the upload.`);
                    return content;
                }).join('');
                const bytes = Buffer.from(textAll, 'utf8');
                if (bytes.length !== num(s.data.size)) return reject([`The file arrived incomplete (${bytes.length} of ${num(s.data.size)} bytes). Upload it again.`]);
                if (createHash('sha256').update(bytes).digest('hex') !== str(s.data.sha256)) return reject(['The file was altered or corrupted during upload. Upload it again.']);
                let parsed: unknown;
                try {
                    parsed = JSON.parse(textAll);
                } catch {
                    return reject(['The file is not valid JSON.']);
                }
                const { cat, errors, warnings, stats } = validate(kind, parsed);
                if (errors.length) return reject(errors, warnings);
                // Integrated catalogues are a coordinated accounting release, never
                // an ordinary "upload to replace" operation while Finance review is open.
                const integrated = isObj(parsed) && isObj(parsed.financialIntegration);
                if(integrated){
                    const releaseProblems=integratedReleaseProblems(kind,parsed);
                    if(releaseProblems.length)return reject(releaseProblems);
                }
                if (integrated && kind !== 'gl_accounts') {
                    const glDoc=await getDoc(base('gl_accounts'));
                    const expected=str(((parsed as Obj).financialIntegration as Obj).referenceGLVersion);
                    if (!glDoc || str(glDoc.data.status)!=='active' || str(glDoc.data.version)!==expected)
                        return reject(['Integrated catalogue needs the matching approved GL master '+expected+' uploaded first.']);
                    const registered=await load('gl_accounts');
                    const unknown=new Set<string>();
                    for(const item of cat.items){
                        const accounting=isObj(item.accounting)?item.accounting:{};
                        const resolution=isObj(accounting.glResolution)?accounting.glResolution:{};
                        for(const route of arr(resolution.transactionRoutes)) {
                            const code=str(route.glCode);
                            if(code&&!registered.items.has(code)) unknown.add(code);
                        }
                    }
                    if(unknown.size) return reject(['The active GL master is missing mapped account codes: '+[...unknown].slice(0,15).join(', ')+'.']);
                    const notApproved=cat.items.filter(item=>isObj(item.accounting)&&isObj(item.accounting.glResolution)&&str(item.accounting.glResolution.mappingStatus)!=='approved');
                    if(notApproved.length)return reject([notApproved.length+' catalogue entries still have unresolved Finance-review GL routes.']);
                }
                const headerJson = JSON.stringify(cat.header);
                if (Buffer.byteLength(headerJson, 'utf8') > 300_000) return reject(['The catalog header is too large.']);
                // Every upload, not only Finance-integrated releases, is staged immutably.
                // The active pointer only changes after all part writes and validation succeed.
                const release=str(s.data.sha256).slice(0,32);
                const destination=`${base(kind)}/releases/${release}`;
                const before:Awaited<ReturnType<typeof listDocs>>=[];
                const previous = await getDoc(base(kind));
                const written = new Set<string>();
                const sections: Record<string, number> = {};
                for (const section of SECTIONS) {
                    const parts = splitParts(cat[section]);
                    sections[section] = parts.length;
                    for(let offset=0;offset<parts.length;offset+=8){
                        await Promise.all(parts.slice(offset,offset+8).map(async(part,j)=>{
                            const i=offset+j,id=`${section}_${i}`;
                            await writeDoc(`${destination}/parts/${id}`,{section,index:i,json:part});
                            written.add(id);
                        }));
                    }
                }
                for (const p of before) if (!written.has(p.id)) await deleteDoc(`${base(kind)}/parts/${p.id}`);
                const now = nowIso();
                if (release) await writeDoc(destination,{
                    kind, status: 'validated', version: str(cat.header.version)||str(cat.header.schemaVersion),
                    fileName: str(s.data.fileName), size: num(s.data.size) ?? 0,
                    sha256: str(s.data.sha256), sections, headerJson, stats, stagedAt: now
                });
                await writeDoc(base(kind), {
                    activeRelease: release,
                    kind,
                    module: def.module,
                    status: 'active',
                    version: (str(cat.header.version)||str(cat.header.schemaVersion)).slice(0, 40),
                    catalogName: str(cat.header.catalogName).slice(0, 160),
                    catalogCode: str(cat.header.catalogCode).slice(0, 40),
                    fileName: str(s.data.fileName),
                    size: num(s.data.size) ?? 0,
                    sha256: str(s.data.sha256),
                    stats,
                    sections,
                    headerJson,
                    warnings,
                    loadedAt: now,
                    loadedBy: ctx.actor.email,
                    previousLoadedAt: str(previous?.data.loadedAt),
                    previousSha256: str(previous?.data.sha256),
                    previousRelease: str(previous?.data.activeRelease),
                });
                cache.delete(kind);
                await cleanup();
                await rec(
                    ctx,
                    `${area}.catalog.loaded`,
                    target,
                    `${stats.items} ${def.keys.items}, ${stats.attributes} attributes, ${stats.profiles} profiles saved to the database${previous ? `, replacing the file loaded ${str(previous.data.loadedAt)} by ${str(previous.data.loadedBy)}` : ''}`
                );
                return { ok: true, errors: [], warnings, stats };
            }),
        ],

        [`POST /api/admin/${area}/catalog/export`]: [
            staff(`admin.${area}.catalog.export`, 'read', async (ctx) => {
                const kind = pick(ctx.body.kind);
                const d = await load(kind);
                await rec(ctx, `${area}.catalog.exported`, KINDS[kind].label, 'Downloaded');
                return exportOut(d);
            }),
        ],

        [`POST /api/admin/${area}/catalog/tree`]: [staff(`admin.${area}.catalog.tree`, 'read', async ({ body }) => treeOut(await load(pick(body.kind))))],

        [`POST /api/admin/${area}/catalog/item`]: [staff(`admin.${area}.catalog.item`, 'read', async ({ body }) => itemOut(await load(pick(body.kind)), str(body.code)))],

        [`POST /api/org/${area}/catalog/tree`]: [
            orgRoute(`org.${area}.catalog.tree`, null, async (ctx) => {
                const kind = pick(ctx.body.kind);
                requireModule(ctx, kind);
                const o=await getDoc('organizations/'+ctx.orgId);return treeOut(await load(kind),str(o?.data.industry));
            }),
        ],

        [`POST /api/org/${area}/catalog/item`]: [
            orgRoute(`org.${area}.catalog.item`, null, async (ctx) => {
                const kind = pick(ctx.body.kind);
                requireModule(ctx, kind);
                const code = str(ctx.body.code);
                if (!CODE_RE.test(code)) throw new HttpError(400, 'Invalid code.');
                const o=await getDoc('organizations/'+ctx.orgId);return itemOut(await load(kind),code,str(o?.data.industry));
            }),
        ],
    };
}

/** Material categories with their subcategories (storage locations for warehouses). Returns [] when not loaded. */
export async function materialCategories(): Promise<Array<{ code: string; name: string; subcategories: Array<{ code: string; name: string }> }>> {
    let d: Loaded;
    try {
        d = await load('materials');
    } catch {
        return [];
    }
    const def = KINDS.materials;
    return d.categories
        .map((c) => ({
            code: str(c.code),
            name: str(c.name),
            subcategories: d.subcategories
                .filter((s) => str(s[def.parent.l2]) === str(c.code))
                .map((s) => ({ code: str(s.code), name: str(s.name) }))
                .sort((a, b) => a.code.localeCompare(b.code)),
        }))
        .sort((a, b) => a.code.localeCompare(b.code));
}

/** Categories, subcategories and item list of a published master, for procurement setup and purchase requirements. Null when not loaded. */
export async function catalogSummary(kind: 'materials' | 'services' | 'gl_accounts'): Promise<{
    categories: Array<{ code: string; name: string; subcategories: Array<{ code: string; name: string }> }>;
    items: Array<{ code: string; name: string; categoryCode: string; subcategoryCode: string; industryScope?: string; industryCodes?: string[] }>;
} | null> {
    let d: Loaded;
    try {
        d = await load(kind);
    } catch {
        return null;
    }
    const def = KINDS[kind];
    return {
        categories: d.categories
            .map((c) => ({
                code: str(c.code),
                name: str(c.name),
                subcategories: d.subcategories
                    .filter((s) => str(s[def.parent.l2]) === str(c.code))
                    .map((s) => ({ code: str(s.code), name: str(s.name) }))
                    .sort((a, b) => a.code.localeCompare(b.code)),
            }))
            .filter((c) => c.code)
            .sort((a, b) => a.code.localeCompare(b.code)),
        items: Array.from(d.items.values()).map((i) => ({ code: str(i.code), name: str(i.name), categoryCode: str(i[def.itemL1]), subcategoryCode: str(i[def.itemL2]), industryScope: str(i.industryScope) || 'COMMON', industryCodes: strs(i.industryCodes) })),
    };
}

/** The GL account master for finance: every level and every active account with all of its parameters. Null when not loaded. */
export async function glMaster(): Promise<{ version: string; classes: Obj[]; categories: Obj[]; groups: Obj[]; accounts: Obj[] } | null> {
    let d: Loaded;
    try {
        d = await load('gl_accounts');
    } catch {
        return null;
    }
    const def = KINDS.gl_accounts;
    const cls = new Map(d.categories.map((c) => [str(c.code), str(c.name)]));
    const cat = new Map(d.subcategories.map((c) => [str(c.code), str(c.name)]));
    const grp = new Map(d.families.map((c) => [str(c.code), str(c.name)]));
    const scalar = (v: unknown) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
    return {
        version: d.version,
        classes: d.categories.map((c) => ({ code: str(c.code), name: str(c.name), description: str(c.description) })),
        categories: d.subcategories.map((s) => ({ code: str(s.code), name: str(s.name), description: str(s.description), classCode: str(s[def.parent.l2]) })),
        groups: d.families.map((f) => ({ code: str(f.code), name: str(f.name), description: str(f.description), categoryCode: str(f[def.parent.l3]) })),
        accounts: Array.from(d.items.values())
            .filter((i) => i.active !== false && !/^(inactive|retired|deprecated|closed|blocked)$/i.test(str(i.status)))
            .map((i) => {
                const classCode = str(i[def.itemL1]);
                const categoryCode = str(i[def.itemL2]);
                const groupCode = str(i[def.parent.item]);
                const props = isObj(i.properties) ? i.properties : {};
                const params = [...Object.entries(i).filter(([, v]) => scalar(v)).map(([k, v]) => ({ key: k, value: String(v) })), ...Object.entries(props).filter(([, v]) => scalar(v)).map(([k, v]) => ({ key: k, value: String(v) }))].slice(0, 80);
                return { code: str(i.code), name: str(i.name), description: str(i.description), classCode, className: cls.get(classCode) ?? '', categoryCode, categoryName: cat.get(categoryCode) ?? '', groupCode, groupName: grp.get(groupCode) ?? '', normalBalance: str(i.normalBalance), accountRole: str(i.accountRole), accountType: str(i.accountType), postingMode: str(i.postingMode),
                    ...(typeof i.usedInProcurement === 'boolean' ? {usedInProcurement:i.usedInProcurement} : {}),
                    ...(typeof i.usedInBudget === 'boolean' ? {usedInBudget:i.usedInBudget} : {}),
                    ...(typeof i.usedInProcurementPosting === 'boolean' ? {usedInProcurementPosting:i.usedInProcurementPosting} : {}),
                    pendingFinanceApproval:i.pendingFinanceApproval===true,
                    params };
            }),
    };
}

/** One GL master account with all its parameters and attributes. */
export async function glMasterItem(code: string) {
    return itemOut(await load('gl_accounts'), code);
}
/** Full original catalog record, including nested fields, for authorized GL configuration information. */
export async function glMasterRawItem(code:string){
 const d=await load('gl_accounts');const item=d.items.get(code);if(!item)throw new HttpError(404,'GL account not found.');return item;
}

export interface AttrSpec {
    code: string;
    name: string;
    dataType: string;
    unit: string;
    options: Array<{ code: string; label: string }>;
    validation: Record<string, unknown>;
    required: boolean;
    description?: string;
    example?: string;
    domainName?: string;
}
export interface ItemSpec {
    code: string;
    name: string;
    categoryCode: string;
    subcategoryCode: string;
    familyCode: string;
    attributes: AttrSpec[];
    /** Set-up guidance for this entry from the catalogue file (type, plain help, usual supply / provider route). */
    guidance?: CatalogueGuidance | null;
}
export interface TreeOut {
    families: Array<{ code: string; name: string }>;
    items: Array<{ code: string; name: string; familyCode: string }>;
}

/** Families and entries under one category and subcategory, for the purchase requirement dropdowns. Null when the catalog is not loaded. */
export async function catalogTree(kind: 'materials' | 'services', categoryCode: string, subcategoryCode: string): Promise<TreeOut | null> {
    let d: Loaded;
    try {
        d = await load(kind);
    } catch {
        return null;
    }
    const def = KINDS[kind];
    const families = d.families
        .filter((f) => str(f[def.parent.l3]) === subcategoryCode)
        .map((f) => ({ code: str(f.code), name: str(f.name) }))
        .sort((a, b) => a.name.localeCompare(b.name));
    const items: Array<{ code: string; name: string; familyCode: string }> = [];
    for (const c of d.items.values()) {
        if (str(c[def.itemL1]) === categoryCode && str(c[def.itemL2]) === subcategoryCode) items.push({ code: str(c.code), name: str(c.name), familyCode: str(c[def.parent.item]) });
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    return { families, items: items.slice(0, 1500) };
}

/** The technical attributes of one catalog entry (mandatory ones flagged). Null when the catalog or the entry is missing. */
export async function catalogItemSpec(kind: 'materials' | 'services', code: string): Promise<ItemSpec | null> {
    let d: Loaded;
    try {
        d = await load(kind);
    } catch {
        return null;
    }
    if (!d.items.has(code)) return null;
    const o = itemOut(d, code);
    return {
        code: o.code,
        name: o.name,
        categoryCode: o.groupCode,
        subcategoryCode: o.categoryCode,
        familyCode: o.subcategoryCode,
        attributes: o.attributes
            .filter((a) => a.dataType !== 'file')
            .map((a) => ({ code: a.code, name: a.name, dataType: a.dataType, unit: a.unit, options: a.options, validation: a.validation as Record<string, unknown>, required: a.required, description: a.description, example: a.example, domainName: a.domainName })),
        guidance: o.guidance,
    };
}

/** Catalog lookup used by maintenance planning (spares and services). Returns [] when the catalog is not loaded. */
/** Read-only hierarchy used by maintenance assessors; no procurement rights implied. */
export async function serviceCatalogHierarchy(){
 try {
  const loaded=await load('services');
  return {
   categories:loaded.categories.map(c=>({code:str(c.code),name:str(c.name)})),
   subcategories:loaded.subcategories.map(c=>({code:str(c.code),name:str(c.name),categoryCode:str(c.categoryCode)})),
   families:loaded.families.map(c=>({code:str(c.code),name:str(c.name),subcategoryCode:str(c.subcategoryCode)}))
  };
 }catch{return {categories:[],subcategories:[],families:[]};}
}

export async function searchCatalog(kind: 'materials' | 'services', q: string, limit = 25, categoryCode = ''): Promise<Array<{ code: string; name: string; family: string }>> {
    let d: Loaded;
    try {
        d = await load(kind);
    } catch {
        return [];
    }
    const def = KINDS[kind];
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    const familyName = new Map(d.families.map((f) => [str(f.code), str(f.name)]));
    const words = needle.split(/\s+/).filter(Boolean);
    const out: Array<{ code: string; name: string; family: string; score: number }> = [];
    for (const c of d.items.values()) {
        if (categoryCode && str(c[def.itemL1]) !== categoryCode) continue;
        const code = str(c.code);
        const name = str(c.name);
        const hay = `${code} ${name} ${strs(c.synonyms).join(' ')}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) continue;
        const score = code.toLowerCase() === needle ? 0 : name.toLowerCase().startsWith(needle) ? 1 : code.toLowerCase().startsWith(needle) ? 2 : 3;
        out.push({ code, name, family: familyName.get(str(c[def.parent.item])) ?? '', score });
    }
    return out
        .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
        .slice(0, Math.max(1, Math.min(50, limit)))
        .map(({ code, name, family }) => ({ code, name, family }));
}

export /** The published PRC master is authoritative for material identity and required attributes.
 * Existing drafts are not changed automatically when MEMS Admin replaces the catalogue. */
async function validatePublishedMaterialSelection(draft:Record<string,unknown>):Promise<void>{
    const master=await load('materials');
    const materialCode=str(draft.materialCode);
    const item=master.items.get(materialCode);
    if(!item)throw new HttpError(409,
        'The selected material is no longer in the active MEMS Materials Master. Refresh the catalogue and select a current material.');
    const codes=['categoryCode','subcategoryCode','familyCode'] as const;
    for(const key of codes){
        if(str(draft[key])!==str(item[key]))
            throw new HttpError(409,
                'Material '+materialCode+' no longer matches its '+key.replace('Code','')+
                ' in the active MEMS Materials Master. Re-select the hierarchy before submitting.');
    }
    const values=isObj(draft.attributes)?draft.attributes:{};
    const allowed=new Set(strs(item.attributes));
    for(const [key,value] of Object.entries(values)){
        if(!allowed.has(key))
            throw new HttpError(400,'Attribute '+key+' is not defined for '+materialCode+' in the active Materials Master.');
        if(str(value).length>500)throw new HttpError(400,'Attribute '+key+' exceeds 500 characters.');
    }
    for(const key of strs(item.requiredAttributes)){
        if(!str(values[key]).trim()){
            const definition=master.attributes.get(key);
            throw new HttpError(400,'Required material attribute '+str(definition?.name||key)+
                ' is missing. Complete the attributes for '+materialCode+'.');
        }
    }
    for(const key of allowed){
        const raw=str(values[key]).trim();
        if(!raw)continue;
        const definition=master.attributes.get(key);
        if(!definition)throw new HttpError(409,'Attribute '+key+' is missing from the active Materials Master.');
        const kind=str(definition.dataType);
        const options=arr(definition.options).map(x=>str(x.code));
        if(kind==='enum'&&!options.includes(raw))
            throw new HttpError(400,'Attribute '+str(definition.name||key)+' must use an option from the active Materials Master.');
        if(kind==='multi_select'&&raw.split(',').some(x=>!options.includes(x)))
            throw new HttpError(400,'Attribute '+str(definition.name||key)+' contains an option not defined in the active Materials Master.');
        if(['integer','decimal'].includes(kind)){
            const numeric=Number(raw.replace(/,/g,''));
            if(!Number.isFinite(numeric)||(kind==='integer'&&!Number.isInteger(numeric)))
                throw new HttpError(400,'Attribute '+str(definition.name||key)+' must be a valid '+kind+'.');
            const validation=isObj(definition.validation)?definition.validation:{};
            if(typeof validation.minimum==='number'&&numeric<validation.minimum||
                typeof validation.maximum==='number'&&numeric>validation.maximum)
                throw new HttpError(400,'Attribute '+str(definition.name||key)+' is outside the permitted range.');
        }
    }
}

/**
 * BIDDED means a supplier is deliberately not nominated in the material master.
 * GENERAL remains readable as a legacy alias for old material drafts.
 * A vendor may only be selected later through the authorised procurement workflow.
 */
/** Every master-level restriction remains mandatory even when Stock Control adds a warehouse override. */
function materialRequiredRestrictions(info:Record<string,unknown>|undefined,material:Record<string,unknown>):string[]{
    return restrictionCodesOf([
        ...restrictionCodesOf(material.warehouseRestrictionCodes,material.warehouseRestriction),
        effectiveRestriction(info,material),
    ]);
}

/** Material-to-cluster association is classification-only until approved and physically allocated in Inventory. */
async function synchronizeMaterialCluster(ctx:OrgContext,data:Record<string,unknown>,forPurchase=false):Promise<Record<string,unknown>>{
    const orgId=ctx.orgId;
    const warehouseId=str(data.warehouseId),clusterCode=str(data.clusterCode);
    const selected=restrictionCodesOf(data.warehouseRestrictionCodes,data.warehouseRestriction);
    if(!warehouseId){
        if(clusterCode)throw new HttpError(400,'Choose a warehouse before assigning a cluster.');
        return {...data,warehouseRestrictionCodes:selected,warehouseRestriction:selected[0]||''};
    }
    const [warehouse,user]=await Promise.all([
        getDoc('organizations/'+orgId+'/warehouses/'+warehouseId),getDoc('users/'+ctx.uid),
    ]);
    const allowed=ctx.role==='org_super_admin'||forPurchase?'all':user?
        await allowedNodeIds(orgId,user,true):new Set<string>();
    if(!warehouse||(allowed!=='all'&&!allowed.has(warehouseId)))
        throw new HttpError(403,'The selected warehouse is not configured or accessible.');
    const categories=Array.isArray(warehouse.data.materialCategoryCodes)
        ?warehouse.data.materialCategoryCodes.map(str):[str(warehouse.data.materialCategoryCode)];
    if(str(data.categoryCode)&&!categories.includes(str(data.categoryCode)))
        throw new HttpError(400,'The warehouse is not configured for this material category.');
    let codes=selected;
    if(clusterCode){
        if(!/^CL-\d{4}$/.test(clusterCode))throw new HttpError(400,'Choose a valid warehouse cluster.');
        const doc=await getDoc('organizations/'+orgId+'/warehouses/'+warehouseId+'/clusters/'+clusterCode);
        if(!doc)throw new HttpError(409,'The selected cluster does not exist. Refresh warehouse clusters.');
        const d=doc.data;
        const locations=Array.isArray(warehouse.data.storageLocations)?warehouse.data.storageLocations.filter(isObj):[];
        const location=locations.find(x=>str(x.code)===str(d.locationCode));
        if(!location||location.active===false)throw new HttpError(409,'The selected cluster storage location is not active.');
        const subcodes=Array.isArray(d.subcategories)?d.subcategories.filter(isObj).map(x=>str(x.code)):
            [str(d.materialSubcategoryCode)];
        if(!subcodes.includes(str(data.subcategoryCode)))
            throw new HttpError(409,'This cluster belongs to another material subcategory. Choose a matching cluster.');
        if(str(location.materialCategoryCode)&&str(location.materialCategoryCode)!==str(data.categoryCode))
            throw new HttpError(409,'This cluster belongs to another material category.');
        codes=restrictionCodesOf(d.restrictionCodes,str(d.restrictionCode)||str(location.restrictionCode));
    }
    if(codes.length>20)throw new HttpError(400,'Select at most 20 warehouse restrictions.');
    const issue=locationBlock(codes,await warehouseRestrictionMaster(),clusterCode?'cluster '+clusterCode:'this material');
    // Incomplete autosaved drafts may have no restrictions before reaching Warehouse step.
    if(codes.length&&issue)throw new HttpError(400,issue);
    return {...data,warehouseRestrictionCodes:codes,warehouseRestriction:codes[0]||'',
        clusterCode,clusterAssignmentStatus:clusterCode?'assigned_pending_material_approval':'unassigned'};
}

export function materialSourcingPolicy(data:Obj):Obj{
    const relationship=str(data.supplyType);
    // Proprietary supplier is a selection-only supply relationship, not a
    // vendor registration or a disclosure of confidential supply details.
    // Strip stale fields as well, including when switching from an OEM/OCM draft.
    if(relationship==='PROPRIETARY_SUPPLIER')return {...data,
        supplyType:'PROPRIETARY_SUPPLIER',partyEntryMode:'none',
        vendorId:'',partyName:'',oemPartNumber:'',ocmPartNumber:'',
        generalPartNumber:'',model:'',versionNumber:'',
        proprietaryPartNumber:str(data.proprietaryPartNumber).trim(),
        costCenterId:'',assetId:'',assemblyId:'',assemblyIds:[]};
    if(relationship!=='BIDDED'&&relationship!=='GENERAL')
        return {...data,proprietaryPartNumber:''};
    return {...data,supplyType:'BIDDED',partyEntryMode:'none',vendorId:'',partyName:'',generalPartNumber:'',proprietaryPartNumber:''};
}

export async function createMaterialDraft(ctx: OrgContext) {
        requireModule(ctx, 'materials');
        if (!['org_super_admin'].includes(ctx.role) && !['PRC.create', 'PRC.materials.manage', 'PRC.admin'].some(p => hasPerm(ctx.permissions, p))) throw new HttpError(403, 'Material creation permission is required.');
        const d = await load('materials');
        const materialCode = str(ctx.body.materialCode);
        const cls = d.items.get(materialCode);
        if (!cls) throw new HttpError(400, 'Select a valid material from the reference catalogue.');
        const categoryCode = str(ctx.body.categoryCode), subcategoryCode = str(ctx.body.subcategoryCode), familyCode = str(ctx.body.familyCode);
        if (categoryCode !== str(cls.categoryCode) || subcategoryCode !== str(cls.subcategoryCode) || familyCode !== str(cls.familyCode)) throw new HttpError(400, 'Material classification does not match the selected catalogue entry.');
        const name = str(ctx.body.name).trim();
        if (name.length < 2 || name.length > 160) throw new HttpError(400, 'Enter a material name between 2 and 160 characters.');
        const raw = isObj(ctx.body.attributes) ? ctx.body.attributes : {};
        const allowed = new Set(strs(cls.attributes));
        const values: Record<string, string> = {};
        for (const [key, value] of Object.entries(raw)) {
            if (!allowed.has(key)) throw new HttpError(400, 'Unknown material attribute: ' + key);
            const val = str(value).trim();
            if (val.length > 500) throw new HttpError(400, 'Attribute value is too long: ' + key);
            values[key] = val;
        }
        for (const key of strs(cls.requiredAttributes)) if (!values[key]) throw new HttpError(400, 'A required material attribute is missing: ' + key);
        const specifics = strs(cls.specificAttributes).map(k => values[k]).filter(Boolean);
        const shortText = [name, ...specifics].join(' · ').slice(0, 120);
        // A database sequence issues the request identity when the record is first created.
        // Carry the approved reference material classification into the tenant record.
        // Technical material identity is independent from the maintenance strategy used on a WO.
        const catalogueClassification=isObj(cls.accounting)&&isObj(cls.accounting.catalogueClassification)?cls.accounting.catalogueClassification:{};
        const storesClassCode=str(catalogueClassification.storesClassCode);
        const majorMaterialBranch=str(catalogueClassification.majorBranch);
        const id=await createNumberedMaterialRequest({orgId:ctx.orgId,kind:'NWREQ',collection:'materials',actorUid:ctx.uid,
            data:{ name, shortText, materialCode, categoryCode, subcategoryCode, familyCode, attributes: values,
                ...(storesClassCode?{storesClassCode}:{}),...(majorMaterialBranch?{majorMaterialBranch}:{}),
                status:'draft',approvalLevel:0,createdAt:nowIso(),createdBy:ctx.uid,makerUids:[ctx.uid] }});
        await audit([{ category: 'data', action: 'org.material.create', actor: ctx.actor, meta: ctx.meta, target: { label: id }, details: name, orgId: ctx.orgId }]);
        return { ok: true, id, shortText };
    }


/** Material approvals use only the configured PRC-001 and PRC-002 workflow registry snapshots. */
type MaterialWorkflowStep={mode:'role'|'user'|'manager';role:string;uid:string;managerLevel:number;action:'review'|'approve'};
type MaterialWorkflowDefinition={code:string;name:string;version:number;approvalMode:'sequential'|'parallel';approvalRule:'all'|'any';steps:MaterialWorkflowStep[]};
function workflowStageName(step:MaterialWorkflowStep,index:number,total:number):string{
    const action=step.action||((index===total-1)?'approve':'review');
    const role=step.mode==='user'?'Named employee':step.mode==='manager'?
        'Reporting manager ('+step.managerLevel+')':step.role;
    return (action==='approve'?'Approval':'Review')+' · '+role;
}
async function configuredMaterialWorkflow(orgId:string,code:'PRC-001'|'PRC-002'):Promise<MaterialWorkflowDefinition>{
    const configured=await getDoc('organizations/'+orgId+'/workflow_registry/'+code);
    if(!configured||configured.data.enabled!==true)throw new HttpError(409,
        'Enable and configure '+(code==='PRC-001'?'Material master creation (PRC-001)':'Material warehouse extension (PRC-002)')+
        ' under Administration → Workflow configuration before submitting.');
    const data=configured.data;
    const steps=Array.isArray(data.steps)?data.steps:[];
    if(!steps.length||steps.length>20||steps.some(x=>!isObj(x)||
        !['role','user','manager'].includes(str(x.mode))||
        (str(x.mode)==='role'&&!str(x.role))||
        (str(x.mode)==='user'&&!str(x.uid))||
        (str(x.mode)==='manager'&&(!Number.isInteger(Number(x.managerLevel))||
            Number(x.managerLevel)<1||Number(x.managerLevel)>20))||
        (str(x.action)&&!['review','approve'].includes(str(x.action)))))
        throw new HttpError(409,'Workflow '+code+' has incomplete or invalid approval steps. Configure it before submitting.');
    const final=steps[steps.length-1] as Obj;
    if(str(data.approvalMode)!=='parallel'&&str(final?.action)&&str(final.action)!=='approve')
        throw new HttpError(409,'The final material workflow stage must be an approval, not only a review.');
    if(!steps.some((x,i)=>str((x as Obj).action)==='approve'||(!str((x as Obj).action)&&i===steps.length-1)))
        throw new HttpError(409,'At least one material workflow stage must approve the request.');

    return {code,name:str(data.name)||(code==='PRC-001'?'Material master creation':'Material warehouse extension'),
        version:Number(data.version)||1,
        approvalMode:str(data.approvalMode)==='parallel'?'parallel':'sequential',
        approvalRule:str(data.approvalRule)==='any'?'any':'all',
        steps:steps.map((raw,i)=>{const x=raw as Obj;return {
            mode:str(x.mode) as MaterialWorkflowStep['mode'],role:str(x.role),uid:str(x.uid),
            managerLevel:Number(x.managerLevel)||1,
            action:(str(x.action)|| (i===steps.length-1?'approve':'review')) as MaterialWorkflowStep['action']};})};
}
/** A snapshot retains the exact approver definition under which a request was submitted. */
export function materialWorkflowSnapshot(record:Obj):MaterialWorkflowDefinition|null{
    if(!isObj(record.workflowSnapshot))return null;
    const d=record.workflowSnapshot;
    if(!Array.isArray(d.steps)||!d.steps.length||!['PRC-001','PRC-002'].includes(str(d.code)))return null;
    return {code:str(d.code),name:str(d.name),version:Number(d.version)||1,
        approvalMode:str(d.approvalMode)==='parallel'?'parallel':'sequential',
        approvalRule:str(d.approvalRule)==='any'?'any':'all',
        steps:d.steps.filter(isObj).map(raw=>{const x=raw as Obj;return {
            mode:str(x.mode) as MaterialWorkflowStep['mode'],
            role:str(x.role),uid:str(x.uid),managerLevel:Number(x.managerLevel)||1,
            action:str(x.action)==='review'?'review':'approve'};})};
}
function materialStageLabel(record:Obj,workflow:MaterialWorkflowDefinition):string{
    if(workflow.approvalMode==='parallel'){
        const n=Array.isArray(record.approvalHistory)?record.approvalHistory.filter(x=>isObj(x)&&str(x.decision)==='approve').length:0;
        return 'Parallel approval · '+n+'/'+workflow.steps.length+' decisions';
    }
    const index=Math.max(0,Math.min(workflow.steps.length-1,(Number(record.approvalLevel)||1)-1));
    return workflowStageName(workflow.steps[index],index,workflow.steps.length);
}
export async function materialApproverCanAct(ctx:OrgContext,record:Obj,workflow:MaterialWorkflowDefinition):Promise<boolean>{
    // Read-only permission checks must not record a bypass just by rendering a list.
    // Actual approval actions call bypass() below so only executed overrides are audited.
    if(ctx.testMode===true&&ctx.role==='org_super_admin')return true;
    if(materialMakerCheckerConflict(record,ctx.uid)||
        approvedEarlierLevel(record.approvalHistory,ctx.uid))return false;
    const user=await getDoc('users/'+ctx.uid);
    if(!user||str(user.data.status)==='disabled')return false;
    const assignments=Array.isArray(user.data.assignments)?user.data.assignments.filter(isObj):[];
    const roleSet=new Set([ctx.role,...assignments.flatMap(x=>[str(x.positionCode),str(x.roleCode)])]);
    const history=Array.isArray(record.approvalHistory)?record.approvalHistory.filter(isObj):[];
    const eligibleIndices=workflow.approvalMode==='parallel'?
        workflow.steps.map((_,i)=>i).filter(i=>!history.some(h=>Number(h.stepIndex)===i&&str(h.decision)==='approve')):
        [Math.max(0,(Number(record.approvalLevel)||1)-1)];
    const requester=await getDoc('users/'+str(record.submittedBy||record.createdBy));
    const requesterAssign=Array.isArray(requester?.data.assignments)?requester.data.assignments.filter(isObj):[];
    const original=str(requesterAssign[0]?.positionCode);
    let parents:Map<string,string>|null=null;
    for(const i of eligibleIndices){
        const step=workflow.steps[i];if(!step)continue;
        if(step.mode==='user'&&step.uid===ctx.uid)return true;
        if(step.mode==='role'&&roleSet.has(step.role))return true;
        if(step.mode==='manager'){
            if(!parents){const docs=await listDocs('organizations/'+ctx.orgId+'/positions');
                parents=new Map(docs.flatMap(x=>[[x.id,str(x.data.parentCode)],[str(x.data.code),str(x.data.parentCode)]]));}
            let position=original;
            for(let k=0;k<step.managerLevel;k++)position=parents.get(position)||'';
            if(position&&roleSet.has(position))return true;
        }
    }
    return false;
}
const materialNumberSyncAllowed=(ctx:OrgContext)=>ctx.role==='org_super_admin'||hasPerm(ctx.permissions,'PRC.materials.manage')||hasPerm(ctx.permissions,'PRC.admin');
/** Test-only controlled recovery of pre-registry approval records. */
const materialTestOverride=(ctx:OrgContext):boolean=>ctx.testMode===true&&ctx.role==='org_super_admin';
function materialTestRecoveryWorkflow(ctx:OrgContext,code:'PRC-001'|'PRC-002'):MaterialWorkflowDefinition{
    return {code,name:'Development test-mode recovery · '+code,version:1,
        approvalMode:'sequential',approvalRule:'all',
        steps:[{mode:'user',uid:ctx.uid,role:'',managerLevel:1,action:'approve'}]};
}
/** Sends a material draft into the creation workflow (PRC-001). `forPurchase`: raised from a purchase, so the person needs no
 *  catalogue right and no access to the warehouse; the approvers of the workflow decide exactly as always. */
export async function submitMaterialDraft(ctx:OrgContext,id:string,forPurchase=false):Promise<{ok:true}>{requireModule(forPurchase?{...ctx,permissions:[...ctx.permissions,'PRC.create']}:ctx,'materials');const path='organizations/'+ctx.orgId+'/materials/'+id;const doc=await getDoc(path);if(!doc)throw new HttpError(404,'Material not found.');if(!materialApprovalNotStarted(doc.data))throw new HttpError(409,'Material cannot be submitted because approval has already started.');if(forPurchase?str(doc.data.createdBy)!==ctx.uid:!materialDraftCan(doc.data,ctx.uid,ctx.permissions,'submit',ctx.role==='org_super_admin'))throw new HttpError(403,'You are not designated to submit this material draft.');const d=await synchronizeMaterialCluster(ctx,materialSourcingPolicy(doc.data),forPurchase);await validatePublishedMaterialSelection(d);const warehouse=await getDoc('organizations/'+ctx.orgId+'/warehouses/'+str(d.warehouseId));const user=await getDoc('users/'+ctx.uid);const allowed=ctx.role==='org_super_admin'||forPurchase?'all':user?await allowedNodeIds(ctx.orgId,user,true):new Set<string>();if(!warehouse||(allowed!=='all'&&!allowed.has(str(d.warehouseId))))throw new HttpError(400,'Choose a warehouse you have access to.');const whCats=Array.isArray(warehouse.data.materialCategoryCodes)?warehouse.data.materialCategoryCodes.map(str):[str(warehouse.data.materialCategoryCode)];if(!whCats.includes(str(d.categoryCode)))throw new HttpError(400,'Warehouse is not configured for this material category.');if(!str(d.uom)||!str(d.supplyType))throw new HttpError(400,'Complete stage 2 mandatory fields.');if(!['OEM','OCM','BIDDED','PROPRIETARY_SUPPLIER'].includes(str(d.supplyType)))throw new HttpError(400,'Select a valid supply relationship.');const partField=str(d.supplyType)==='OEM'?'oemPartNumber':str(d.supplyType)==='OCM'?'ocmPartNumber':str(d.supplyType)==='PROPRIETARY_SUPPLIER'?'proprietaryPartNumber':'';if(['OEM','OCM'].includes(str(d.supplyType))&&!str(d[partField]))throw new HttpError(400,'Enter the applicable part number.');if(['OEM','OCM'].includes(str(d.supplyType))&&str(d.partyEntryMode)==='manual'){if(str(d.partyName).trim().length<2||str(d.partyName).length>160)throw new HttpError(400,'Enter a valid OEM, OCM or supplier name (2–160 characters).');}else if(['OEM','OCM'].includes(str(d.supplyType))){if(!str(d.vendorId)||!(await getDoc('organizations/'+ctx.orgId+'/vendors/'+str(d.vendorId))))throw new HttpError(400,'Select an existing registered vendor or enter the name manually.');}const uomDoc=await getDoc('module_workspaces/PRC/metadata/unitsOfMeasure');if(!Array.isArray(uomDoc?.data.items)||!uomDoc.data.items.some(x=>isObj(x)&&str(x.code)===str(d.uom)&&x.active!==false))throw new HttpError(400,'Choose an enabled UOM from MEMS metadata.');if(!mayOrder((await unitSetup(ctx.orgId)).units.find(x=>x.code===str(d.uom)),'material'))throw new HttpError(400,'Materials are not ordered in this unit. Choose another one, or change it in Procurement setup, Units.');const restrictionIssue=locationBlock(restrictionCodesOf(d.warehouseRestrictionCodes,d.warehouseRestriction),await warehouseRestrictionMaster(),'this material');if(restrictionIssue)throw new HttpError(400,'Choose enabled warehouse restrictions in Step 3: '+restrictionIssue);if(str(d.supplyType)==='OEM'){if(!str(d.oemPartNumber)||!str(d.costCenterId)||!str(d.assetId))throw new HttpError(400,'OEM part number, cost center and asset are required.');const nodes=await listDocs('organizations/'+ctx.orgId+'/structure');const byId=new Map(nodes.map(x=>[x.id,x.data]));const cc=byId.get(str(d.costCenterId));const asset=byId.get(str(d.assetId));if(!cc||str(cc.level)!=='cost_center'||(allowed!=='all'&&!allowed.has(str(d.costCenterId)))||!asset||str(asset.level)!=='work_center'||str(asset.parentId)!==str(d.costCenterId))throw new HttpError(400,'Select a valid asset in an accessible cost center.');const selected=Array.isArray(d.assemblyIds)?d.assemblyIds.map(x=>str(x)).filter(Boolean):(str(d.assemblyId)?[str(d.assemblyId)]:[]);if(new Set(selected).size!==selected.length)throw new HttpError(400,'Duplicate assembly selection.');for(const assemblyId of selected){const assembly=byId.get(assemblyId);if(!assembly||str(assembly.level)!=='assembly'||str(assembly.parentId)!==str(d.assetId))throw new HttpError(400,'Every selected assembly must belong to the selected asset.');}}const peers=await listDocs('organizations/'+ctx.orgId+'/materials');const normalize=(v:unknown)=>str(v).trim().toLowerCase().replace(/[^a-z0-9]+/g,'');const a=isObj(d.attributes)?d.attributes:{};const keys=Object.keys(a).filter(k=>str(a[k]).trim());for(const peer of peers){if(peer.id===id||['rejected','cancelled','deleted'].includes(str(peer.data.status).toLowerCase()))continue;const p=peer.data;const peerSource=str(p.supplyType)==='GENERAL'?'BIDDED':str(p.supplyType);const pk=peerSource==='OEM'?'oemPartNumber':peerSource==='OCM'?'ocmPartNumber':peerSource==='PROPRIETARY_SUPPLIER'?'proprietaryPartNumber':'';if(!partField||!pk||peerSource!==str(d.supplyType)||!normalize(d[partField])||normalize(d[partField])!==normalize(p[pk]))continue;const pa=isObj(p.attributes)?p.attributes:{};const attributeScore=keys.length?keys.filter(k=>normalize(a[k])===normalize(pa[k])).length/keys.length*25:0;const score=Math.round((normalize(d.categoryCode)===normalize(p.categoryCode)?10:0)+(normalize(d.subcategoryCode)===normalize(p.subcategoryCode)?15:0)+(normalize(d.familyCode)===normalize(p.familyCode)?20:0)+(normalize(d.materialCode)===normalize(p.materialCode)?25:0)+attributeScore+(normalize(d.name)===normalize(p.name)?5:0));if(score>90)throw new HttpError(409,'REPEAT MATERIAL: '+peer.id+' matches the same part number at '+score+'% similarity. Extend the existing material instead.');}const workflow=await configuredMaterialWorkflow(ctx.orgId,'PRC-001');
if(!await writeDoc(path,{...d,status:'pending_approval',approvalLevel:1,approvalHistory:[],
    workflowCode:workflow.code,workflowVersion:workflow.version,workflowSnapshot:workflow,
    workflowStage:materialStageLabel({approvalLevel:1,approvalHistory:[]},workflow),
    makerUids:materialMakerIds({...d,submittedBy:ctx.uid}),
    submittedBy:ctx.uid,submittedAt:nowIso()},{updateTime:doc.updateTime}))
    throw new HttpError(409,'Draft changed during submission. Reload and review before submitting.');
await audited(ctx,'procurement.material.submit','Material '+id,
    {warehouseId:str(d.warehouseId),categoryCode:str(d.categoryCode),submittedBy:ctx.uid,
        createdBy:str(d.createdBy),makerUids:materialMakerIds({...d,submittedBy:ctx.uid}),
        workflowCode:workflow.code});return {ok:true};}

/** Asks for an existing material in one more warehouse (PRC-002). `forPurchase` as above. */
export async function requestMaterialExtension(ctx:OrgContext,input:{sourceId:string;warehouseId:string;justification:string},forPurchase=false):Promise<{ok:true;id:string;stageLabel:string}>{
        requireModule(forPurchase?{...ctx,permissions:[...ctx.permissions,'PRC.create']}:ctx,'materials');
        if(!forPurchase&&ctx.role!=='org_super_admin'&&!['PRC.create','PRC.materials.manage','PRC.admin'].some(p=>hasPerm(ctx.permissions,p)))
            throw new HttpError(403,'Material extension request permission required.');
        const {sourceId,warehouseId}=input;
        if(!sourceId||!warehouseId)throw new HttpError(400,'Select an existing organization material and a target warehouse.');
        const root='organizations/'+ctx.orgId;
        const [source,warehouse,user]=await Promise.all([
            getDoc(root+'/materials/'+sourceId),getDoc(root+'/warehouses/'+warehouseId),getDoc('users/'+ctx.uid),
        ]);
        if(!source||!['approved','active'].includes(str(source.data.status)))
            throw new HttpError(409,'Only approved or active organization materials can be extended. MEMS Admin catalogue templates cannot be extended.');
        const allowed=ctx.role==='org_super_admin'||forPurchase?'all':user?await allowedNodeIds(ctx.orgId,user,true):new Set<string>();
        if(!warehouse||(allowed!=='all'&&!allowed.has(warehouseId)))
            throw new HttpError(403,'Target warehouse is not accessible.');
        const categories=Array.isArray(warehouse.data.materialCategoryCodes)?
            warehouse.data.materialCategoryCodes.map(str):[str(warehouse.data.materialCategoryCode)];
        if(!categories.includes(str(source.data.categoryCode)))
            throw new HttpError(409,'The warehouse must first be configured for this material category.');
        const already=new Set([str(source.data.warehouseId),
            ...(Array.isArray(source.data.warehouseIds)?source.data.warehouseIds.map(str):[])]);
        if(already.has(warehouseId))throw new HttpError(409,'This material is already available in the target warehouse.');
        const prior=await listDocs(root+'/material_extensions');
        if(prior.some(x=>str(x.data.sourceId)===sourceId&&str(x.data.warehouseId)===warehouseId&&
            !['rejected','cancelled','workflow_terminated'].includes(str(x.data.status))))
            throw new HttpError(409,'An extension for this material and warehouse already exists or awaits approval.');
        const workflow=await configuredMaterialWorkflow(ctx.orgId,'PRC-002');
        const stamp=nowIso();
        const justification=input.justification.trim();
        if(justification.length<10||justification.length>600)throw new HttpError(400,'Say why the material is needed in this warehouse (10 to 600 characters).');
        const record={sourceId,warehouseId,materialName:str(source.data.name),shortText:str(source.data.shortText),
            materialNumber:str(source.data.materialNumber),categoryCode:str(source.data.categoryCode),
            sourceRequestId:str(source.data.requestId)||sourceId,sourceMasterDataId:str(source.data.masterDataId),justification,
            status:'pending_approval',approvalLevel:1,approvalHistory:[],workflowSnapshot:workflow,
            workflowCode:workflow.code,workflowVersion:workflow.version,
            workflowStage:materialStageLabel({approvalLevel:1,approvalHistory:[]},workflow),
            createdBy:ctx.uid,submittedBy:ctx.uid,createdAt:stamp,submittedAt:stamp,
            verifiedBy:ctx.uid,verifiedAt:stamp};
        const id=await createNumberedMaterialRequest({
            orgId:ctx.orgId,kind:'EXREQ',collection:'material_extensions',
            actorUid:ctx.uid,data:record,
        });
        await audited(ctx,'procurement.material_extension.submit','Extend material '+sourceId+' to warehouse '+warehouseId,
            {id,workflowCode:workflow.code,workflowVersion:workflow.version});
        return {ok:true,id,stageLabel:record.workflowStage};
}

async function makeMaterialDecision(ctx:OrgContext,kind:'creation'|'extension'):Promise<{ok:true;status:string;stageLabel:string}>{
    requireModule(ctx,'materials');
    const id=str(ctx.body.id),extension=kind==='extension',root='organizations/'+ctx.orgId;
    const path=root+(extension?'/material_extensions/':'/materials/')+id;
    const doc=await getDoc(path);
    if(!doc||str(doc.data.status)!=='pending_approval')throw new HttpError(409,'No pending material workflow approval.');
    const expectedCode=extension?'PRC-002':'PRC-001';
    const previous=doc.data;
    const savedWorkflow=materialWorkflowSnapshot(previous);
    const missingSnapshot=!savedWorkflow||savedWorkflow.code!==expectedCode;
    const testOverride=materialTestOverride(ctx);
    if(missingSnapshot&&!testOverride)
        throw new HttpError(409,'This request has no valid workflow snapshot. A configured workflow is required outside authorized development test mode.');
    // Explicitly recover the legacy request only while an authorized test-mode superadmin
    // executes an action; neither list nor dashboard reads mutate workflow records.
    const workflow=missingSnapshot?materialTestRecoveryWorkflow(ctx,expectedCode):savedWorkflow!;
    const data:Obj=missingSnapshot?{
        ...previous,
        legacyApprovalHistory:Array.isArray(previous.approvalHistory)?previous.approvalHistory:[],
        legacyApprovalLevel:Number(previous.approvalLevel)||0,
        approvalHistory:[],approvalLevel:1,workflowCode:expectedCode,
        workflowSnapshot:workflow,workflowVersion:workflow.version,
        workflowRecoveryMode:'development_test_override',
        workflowRecoveredBy:ctx.uid,workflowRecoveredAt:nowIso(),
    }:previous;
    // Say why: a creator, editor or submitter is refused for that reason, not as if someone else were assigned.
    if(!(ctx.testMode===true&&ctx.role==='org_super_admin')&&materialMakerCheckerConflict(data,ctx.uid))
        throw new HttpError(403,'You created, edited or submitted this request, so you cannot approve your own material request. Another authorized approver must decide.');
    if(!await materialApproverCanAct(ctx,data,workflow))
        throw new HttpError(403,'This workflow stage is assigned to a different authorized reviewer or approver.');
    if(missingSnapshot)bypass(ctx,'material.workflow.missing_snapshot_test_recovery');
    if(ctx.testMode===true&&ctx.role==='org_super_admin')
        bypass(ctx,'material.workflow.assignment_and_maker_checker');
    const decision=str(ctx.body.decision);
    if(!['approve','reject','return'].includes(decision))throw new HttpError(400,'Choose approve, return or reject.');
    if(decision!=='approve'&&str(ctx.body.comment).trim().length<10)
        throw new HttpError(400,'Give a '+(decision==='return'?'reason for returning':'rejection reason')+' of at least 10 characters.');
    const oldHistory=Array.isArray(data.approvalHistory)?data.approvalHistory.filter(isObj):[];
    const priorSteps=new Set(oldHistory.filter(x=>str(x.decision)==='approve').map(x=>Number(x.stepIndex)));
    let stepIndex=workflow.approvalMode==='parallel'?
        workflow.steps.findIndex((_,i)=>!priorSteps.has(i)):(Number(data.approvalLevel)||1)-1;
    if(workflow.approvalMode==='parallel'){
        // Pick the first remaining step this employee is authorized for, never another step's vote.
        stepIndex=-1;
        for(let i=0;i<workflow.steps.length;i++){
            if(priorSteps.has(i))continue;
            const scoped={...data,approvalLevel:i+1};
            if(await materialApproverCanAct(ctx,scoped,{...workflow,approvalMode:'sequential'})){stepIndex=i;break;}
        }
    }
    if(stepIndex<0||stepIndex>=workflow.steps.length)throw new HttpError(409,'No undecided workflow stage is assigned to you.');
    const step=workflow.steps[stepIndex];
    const history=[...oldHistory,{stepIndex,level:stepIndex+1,action:step.action,role:step.mode==='role'?step.role:step.mode==='user'?step.uid:'manager '+step.managerLevel,
        decision,by:ctx.uid,at:nowIso(),comment:str(ctx.body.comment)}];
    if(decision==='return'){
        // Back to the requester for correction. The round is archived and a resubmission starts the workflow again.
        const at=nowIso();
        const round={workflowCode:workflow.code,workflowVersion:workflow.version,submittedBy:str(data.submittedBy),submittedAt:str(data.submittedAt),
            history,outcome:'returned',closedAt:at};
        const returned:Obj={...data,
            workflowRounds:[...(Array.isArray(data.workflowRounds)?data.workflowRounds.filter(isObj):[]),round].slice(-20),
            returnHistory:[...(Array.isArray(data.returnHistory)?data.returnHistory.filter(isObj):[]),{by:ctx.uid,at,stepIndex,level:stepIndex+1,comment:str(ctx.body.comment).slice(0,600)}].slice(-20),
            returnCount:(Number(data.returnCount)||0)+1,returnedAt:at,returnedBy:ctx.uid,returnReason:str(ctx.body.comment).slice(0,600),
            approvalHistory:[],approvalLevel:extension?1:0,workflowStage:'Returned for correction',
            ...(extension?{status:'returned'}:{status:'draft',returned:true,submittedAt:'',workflowCode:'',workflowSnapshot:null,workflowVersion:0}),
        };
        if(!await writeDoc(path,returned,{updateTime:doc.updateTime}))throw new HttpError(409,'Workflow request changed during review. Reload before retrying.');
        await audited(ctx,extension?'procurement.material_extension.return':'procurement.material.return',(extension?'Material extension ':'Material ')+id,
            {workflowCode:workflow.code,workflowVersion:workflow.version,stepIndex,requestedBy:str(data.submittedBy||data.createdBy),comment:str(ctx.body.comment).slice(0,300)});
        return {ok:true,status:str(returned.status),stageLabel:'Returned for correction'};
    }
    const complete=decision==='approve'&&(workflow.approvalMode==='parallel'?
        (workflow.approvalRule==='any'?
            step.action==='approve':priorSteps.size+1>=workflow.steps.length):
        stepIndex+1>=workflow.steps.length);
    const next=decision==='reject'?'rejected':complete?'approved':'pending_approval';
    const nextLevel=workflow.approvalMode==='parallel'?Number(data.approvalLevel)||1:next==='pending_approval'?stepIndex+2:stepIndex+1;
    const approvedAt=next==='approved'?nowIso():null;
    const changed={...data,status:next,approvalLevel:nextLevel,approvalHistory:history,
        workflowStage:next==='approved'?'Approved':next==='rejected'?'Rejected':
            materialStageLabel({...data,approvalLevel:nextLevel,approvalHistory:history},workflow),
        approvedAt,approvedBy:next==='approved'?ctx.uid:null,
        // Successful creation approval also publishes the master to its original warehouse.
        ...(!extension&&next==='approved'?{warehouseIds:[...new Set([
            ...(Array.isArray(data.warehouseIds)?data.warehouseIds.map(str):[]),str(data.warehouseId),
        ].filter(Boolean))],pushedAt:approvedAt,pushedBy:ctx.uid}:{})};
    // The approved extension record is the authoritative authorization. Persist its
    // approval before reflecting warehouse IDs on the existing source material, so
    // a failed second write can never expose a warehouse before approval is recorded.
    let sourceSync:{path:string;data:Obj}|null=null;
    if(extension&&next==='approved'){
        const sourcePath=root+'/materials/'+str(data.sourceId),source=await getDoc(sourcePath);
        if(!source||!['approved','active'].includes(str(source.data.status)))
            throw new HttpError(409,'The source material is no longer approved. Resolve its status before granting warehouse access.');
        const linked=Array.isArray(source.data.warehouseIds)?source.data.warehouseIds.map(str):[];
        const original=str(source.data.warehouseId),target=str(data.warehouseId);
        sourceSync={path:sourcePath,data:{...source.data,
            warehouseIds:[...new Set([...linked,original,target].filter(Boolean))],updatedAt:nowIso()}};
    }
    let masterDataId='',materialNumber='';
    if(!extension&&next==='approved'){
        // Status and master ID must be committed together; never expose an approved
        // master record without a unique MSTD_ identity.
        const plan=storesNumberPlan(data,(await load('materials')).items.get(str(data.materialCode)) as Obj|undefined);
        const issued=await approveWithMasterIdentity({
            orgId:ctx.orgId,requestId:id,changed,updateTime:doc.updateTime,actorUid:ctx.uid,plan,
        });
        masterDataId=issued.masterDataId;materialNumber=issued.materialNumber;
    }else if(!await writeDoc(path,changed,{updateTime:doc.updateTime})){
        throw new HttpError(409,'Workflow request changed during review. Reload before retrying.');
    }
    if(sourceSync){
        try{await writeDoc(sourceSync.path,sourceSync.data);}
        catch(e){
            await audited(ctx,'procurement.material_extension.source_sync_pending','Approved extension '+id,
                {sourceId:str(data.sourceId),warehouseId:str(data.warehouseId),
                reason:e instanceof Error?e.message:String(e)});
            // The approved extension document itself is included by warehouse material
            // availability checks; source IDs can be reconciled without re-approval.
        }
    }
    await audited(ctx,extension?'procurement.material_extension.'+decision:'procurement.material.'+decision,
        (extension?'Material extension ':'Material ')+id,{workflowCode:workflow.code,workflowVersion:workflow.version,
            action:step.action,stepIndex,status:next,masterDataId,materialNumber,requestId:id,
            comment:str(ctx.body.comment).slice(0,300)});
    if(!extension&&(next==='approved'||next==='rejected')){
        const {maintenanceMaterialDecided}=await import('./maintenanceMaterialHook');
        await maintenanceMaterialDecided(ctx,id,next);
    }
    return {ok:true,status:next,stageLabel:str(changed.workflowStage),...(masterDataId?{masterDataId,materialNumber}:{})};
}

/** Shared, permission-scoped inventory snapshot used by the dashboard and stock table. */
async function inventoryOnHandSnapshot(ctx: OrgContext) {
        if(ctx.role!=='org_super_admin'&&!hasPerm(ctx.permissions,'INV.view')&&!hasPerm(ctx.permissions,'INV.')&&!hasPerm(ctx.permissions,'PRC.view'))
            throw new HttpError(403,'Inventory viewing permission required.');
        const root='organizations/'+ctx.orgId;
        const [user,warehouses,materials,extensions,nodes,journal,inventoryInfo,procurementInfo,occupancies,org,legalEntities,uomDoc,currencyDoc]=await Promise.all([
            getDoc('users/'+ctx.uid),listDocs(root+'/warehouses'),listDocs(root+'/materials'),
            listDocs(root+'/material_extensions'),listDocs(root+'/structure'),
            listDocs(root+'/material_journal'),listDocs(root+'/inventory_material_info'),
            listDocs(root+'/procurement_material_info'),listDocs(root+'/warehouse_bin_occupancy'),
            getDoc(root),listDocs(root+'/legal_entities'),getDoc('module_workspaces/PRC/metadata/unitsOfMeasure'),getDoc('reference/currencies'),
        ]);
        const allowed=ctx.role==='org_super_admin'?'all':user?await allowedNodeIds(ctx.orgId,user,true):new Set<string>();
        const nodeMap=new Map(nodes.map(x=>[x.id,x]));
        const visible=warehouses.filter(x=>allowed==='all'||allowed.has(x.id));
        const warehouseById=new Map(visible.map(x=>[x.id,x.data]));
        const entityById=new Map(legalEntities.map(x=>[x.id,x.data]));
        const customUnits=Array.isArray(uomDoc?.data.items)?uomDoc.data.items.filter(isObj):[];
        const configuredUnits=customUnits.length?customUnits:undefined;
        // An entity's currency is normally stored on the Organization Design
        // legal_entity structure node (attributes.currencyCode). Legacy
        // installations may also have standalone legal_entities records.
        const legalCurrency=(entityId:string):string=>{
            const node=nodeMap.get(entityId)?.data;
            const attr=isObj(node?.attributes)?node.attributes:{};
            const legacy=entityById.get(entityId);
            const legacyAttr=isObj(legacy?.attributes)?legacy.attributes:{};
            return (str(attr.currencyCode)||str(attr.localCurrency)||
                str(node?.currencyCode)||str(node?.localCurrency)||
                str(legacyAttr.currencyCode)||str(legacy?.localCurrency)||
                str(legacy?.currencyCode)).toUpperCase();
        };
        const owningLegalEntity=(warehouseId:string,materialEntityId:string):string=>{
            const warehouse=warehouseById.get(warehouseId);
            const explicit=str(warehouse?.legalEntityId)||materialEntityId;
            if(explicit && legalCurrency(explicit))return explicit;
            // Warehouses are attached to sites; follow the structure parents.
            let current=warehouseId;
            const seen=new Set<string>();
            for(let i=0;i<20&&current&&!seen.has(current);i++){
                seen.add(current);
                const node=nodeMap.get(current)?.data;
                if(str(node?.level)==='legal_entity')return current;
                current=str(node?.parentId)||str(current===warehouseId?warehouse?.parentId:'');
            }
            // An explicit entity ID is retained even if its currency has not
            // yet been entered. Never pick another entity's currency.
            return explicit;
        };
        const currencyEntries=(Array.isArray(currencyDoc?.data.items)?currencyDoc.data.items:[])
            .filter(isObj).map(c=>({code:str(c.code).toUpperCase(),rate:Number(c.unitsPerUsd),enabled:c.enabled!==false}))
            .filter(c=>/^[A-Z]{3}$/.test(c.code)&&c.enabled&&Number.isFinite(c.rate)&&c.rate>0);
        const rates=Object.fromEntries(currencyEntries.map(c=>[c.code,c.rate]));
        const whMap=new Map(visible.map(w=>[w.id,{
            id:w.id,name:str(nodeMap.get(w.id)?.data.name)||str(w.data.name)||w.id,
            code:str(nodeMap.get(w.id)?.data.code)||str(w.data.code)||w.id,
        }]));
        // Never present a zero or a financial value when the journal is missing or
        // any stock movement has not been posted and reconciled.
        type Balance={physical:number;reserved:number;quarantined:number;damaged:number;expired:number;other:number;seen:boolean;valid:boolean};
        const balances=new Map<string,Balance>();
        const ledgerKey=(materialId:string,warehouseId:string)=>JSON.stringify([materialId,warehouseId]);
        for(const row of journal){
            const d=row.data,materialId=str(d.materialId),warehouseId=str(d.warehouseId);
            if(!materialId||!whMap.has(warehouseId))continue;
            const key=ledgerKey(materialId,warehouseId);
            const b=balances.get(key)||{physical:0,reserved:0,quarantined:0,damaged:0,expired:0,other:0,seen:false,valid:true};
            b.seen=true;
            if(str(d.status)!=='posted'||d.reconciled!==true)b.valid=false;
            else {
                const delta=isObj(d.balancesDelta)?d.balancesDelta:{};
                for(const [field,source] of [
                    ['physical','physicalStock'],['reserved','reservedStock'],['quarantined','quarantinedStock'],
                    ['damaged','damagedStock'],['expired','expiredStock'],['other','other'],
                ] as const){
                    if(delta[source]!==undefined&&(!Number.isFinite(Number(delta[source])))){
                        b.valid=false;continue;
                    }
                    b[field]+=Number(delta[source])||0;
                }
            }
            balances.set(key,b);
        }
        const inv=new Map(inventoryInfo.map(x=>[x.id,x.data]));
        const purchasing=new Map(procurementInfo.map(x=>[x.id,x.data]));
        const occupied=new Set(occupancies.filter(x=>whMap.has(str(x.data.warehouseId))&&
            !!str(x.data.materialId)).map(x=>ledgerKey(str(x.data.materialId),str(x.data.warehouseId))));
        // Firestore stores Unit Price and stock levels as numbers. core.str()
        // returns '' for a number, causing every valid price to look missing.
        const level=inventoryNumericField;
        const items:Array<DashboardStockItem & Record<string,unknown>>=[];
        const unique=new Set<string>();
        for(const m of materials){
            if(!['active','approved'].includes(str(m.data.status))||!str(m.data.materialNumber))continue;
            const linked=Array.isArray(m.data.warehouseIds)?m.data.warehouseIds.map(str):[];
            if(str(m.data.pushedAt)&&str(m.data.warehouseId))linked.push(str(m.data.warehouseId));
            for(const ex of extensions)if(str(ex.data.sourceId)===m.id&&str(ex.data.status)==='approved')
                linked.push(str(ex.data.warehouseId));
            for(const warehouseId of new Set(linked)){
                const wh=whMap.get(warehouseId),key=ledgerKey(m.id,warehouseId);
                if(!wh||unique.has(key))continue;
                unique.add(key);
                const stock=balances.get(key);
                const ready=!!stock&&stock.seen&&stock.valid;
                const physical=ready?stock.physical:null;
                const net=ready?stock.physical-stock.reserved-stock.quarantined-
                    stock.damaged-stock.expired-stock.other:null;
                const settings=inv.get(m.id+'_'+warehouseId);
                const min=level(settings?.minimumLevel)??level(settings?.reorderPoint);
                const max=level(settings?.maximumLevel);
                const emptyBin=occupied.has(key)&&ready&&physical===0;
                const stockStatus=!stock?.seen?'Not yet tracked':
                    !ready?'Unreconciled':emptyBin?'Empty bin':
                    max!==null&&physical!==null&&physical>max?'Overstock':
                    min!==null&&net!==null&&net<min?'Understock':'Within limits';
                const purchase=purchasing.get(m.id+'_'+warehouseId),unitPrice=level(purchase?.unitPrice);
                const stockUom=str(m.data.uom);
                // Material registration defines its UoM as stocked, issued AND ordered.
                // Procurement can override the purchase UoM; without an override
                // the source UoM is the material's registered ordering unit.
                const priceUom=str(purchase?.purchaseUom)||stockUom;
                const entityId=owningLegalEntity(warehouseId,str(m.data.legalEntityId));
                const localCurrency=(legalCurrency(entityId)||
                    str(org?.data.localCurrency)||str(org?.data.currencyCode)).toUpperCase();
                // The detail page already defaults an unspecified supplier currency
                // to the legal-entity currency. Preserve that same interpretation.
                const priceCurrency=(str(purchase?.priceCurrency)||localCurrency).toUpperCase();
                const unitCost=unitPrice!==null?unitPricePerStockUnit(unitPrice,priceUom,stockUom,configuredUnits):null;
                const unitCostLocal=procurementStandardCost(purchase,stockUom,localCurrency,rates,configuredUnits);
                const netStockValue=ready&&net!==null&&unitCostLocal!==null?net*unitCostLocal:null;
                const valuationReason=!ready?'Stock journal must be posted and reconciled':
                    unitPrice===null?'Set Unit Price in Procurement Information':
                    !priceUom||!stockUom?'Configure the purchase and stock units of measure':
                    unitCost===null?'Purchase and stock units need a compatible enabled conversion':
                    !localCurrency?'Configure local currency in Organization Design → Legal entity':
                    !priceCurrency?'Configure the supplier price currency':
                    unitCostLocal===null?'Configure the exchange rate for '+priceCurrency+' → '+localCurrency:'';
                items.push({
                    id:m.id,materialNumber:str(m.data.materialNumber),name:str(m.data.name),
                    shortText:str(m.data.shortText),categoryCode:str(m.data.categoryCode),
                    subcategoryCode:str(m.data.subcategoryCode),familyCode:str(m.data.familyCode),
                    materialCode:str(m.data.materialCode),uom:stockUom,
                    supplyType:str(m.data.supplyType),
                    partNumber:str(m.data.oemPartNumber)||str(m.data.ocmPartNumber)||
                        str(m.data.proprietaryPartNumber)||str(m.data.generalPartNumber),
                    warehouseId,warehouseName:wh.name,warehouseCode:wh.code,
                    status:str(m.data.status),quantityOnHand:physical,netAvailable:net,
                    netStockValue,stockCurrency:localCurrency,unitCostLocal,priceCurrency,priceUom,
                    purchaseUnitPrice:unitPrice,valuationReason,valuationSource:'Procurement Information',
                    valuationUnitSource:purchase?.purchaseUom?'procurement':'material master default',
                    priceCurrencyDefaulted:!str(purchase?.priceCurrency),
                    stockLedgerAvailable:ready,stockStatus,emptyBin,hasLinkedBin:occupied.has(key),
                    minimumLevel:min,maximumLevel:max,createdAt:str(m.data.createdAt),
                });
            }
        }
        return {warehouses:Array.from(whMap.values()),currencies:currencyEntries.map(({code,rate})=>({code,rate})),items};
}

export const procurementRoutes = {
    // Wire the shared platform catalog endpoints. The MEMS Admin menu uses these
    // routes for Material catalog, Service catalog and GL account master.
    // The handlers were previously defined by catalogRoutes but never mounted,
    // causing all three status calls to return HTTP 404 ("Not found").
    ...catalogRoutes('procurement', ['materials', 'services']),
    ...catalogRoutes('finance', ['gl_accounts']),
    'POST /api/org/inventory/material/metadata': [orgRoute('org.inventory.material.metadata', null, async ctx => {
        const root='organizations/'+ctx.orgId;
        const incoterms=[['EXW','Ex Works'],['FCA','Free Carrier'],['CPT','Carriage Paid To'],['CIP','Carriage and Insurance Paid To'],['DAP','Delivered at Place'],['DPU','Delivered at Place Unloaded'],['DDP','Delivered Duty Paid'],['FAS','Free Alongside Ship'],['FOB','Free on Board'],['CFR','Cost and Freight'],['CIF','Cost Insurance and Freight']].map(([code,description])=>({code,description,enabled:true}));
        const path='module_workspaces/PRC/metadata/incoterms';
        const existing=await getDoc(path);
        if(!existing&&ctx.role==='org_super_admin')await writeDoc(path,{items:incoterms,version:1,updatedAt:nowIso()},{exists:false});
        const [termDoc,uomDoc,stockDoc,paymentDoc]=await Promise.all([getDoc(path),getDoc('module_workspaces/PRC/metadata/unitsOfMeasure'),getDoc('module_workspaces/PRC/metadata/stockingPolicies'),getDoc('module_workspaces/PRC/metadata/paymentTerms')]);const defaultStock=[['STOCK','Stock held'],['NONSTOCK','Non-stock'],['ONDEMAND','Order on demand'],['CONSIGN','Consignment'],['MINMAX','Min/max replenishment'],['REORDER','Reorder point'],['JIT','Just in time']].map(([code,description])=>({code,description,enabled:true}));const defaultPayment=[['NET0','Due on receipt'],['NET7','Net 7 days'],['NET14','Net 14 days'],['NET15','Net 15 days'],['NET30','Net 30 days'],['NET45','Net 45 days'],['NET60','Net 60 days'],['NET90','Net 90 days'],['PREPAID','Payment in advance'],['COD','Cash on delivery'],['MILESTONE','Milestone payment'],['LC','Letter of credit']].map(([code,description])=>({code,description,enabled:true}));if(ctx.role==='org_super_admin')await Promise.all([stockDoc?Promise.resolve():writeDoc('module_workspaces/PRC/metadata/stockingPolicies',{items:defaultStock,version:1,updatedAt:nowIso()},{exists:false}),paymentDoc?Promise.resolve():writeDoc('module_workspaces/PRC/metadata/paymentTerms',{items:defaultPayment,version:1,updatedAt:nowIso()},{exists:false})]);
        // Newest master: the saved administration list plus any shipped code it does not hold yet.
        const stockDimensions=await Promise.all(UNIVERSAL_STOCK_METADATA.map(async def=>{
            const items=(await stockMasterItems(def.key)).filter(x=>x.selectable);
            return {key:def.key,title:def.title,description:def.description,items:items.map(x=>({code:x.code,label:x.label,description:x.description,enabled:x.active,category:x.category}))};
        }));
        const raw=Array.isArray(uomDoc?.data.items)?uomDoc.data.items:[];const uoms=raw.filter(isObj).map(x=>({code:str(x.code)||str(x.id),name:str(x.name)||str(x.label)||str(x.title)||str(x.unitName)||str(x.description)||str(x.code),description:str(x.description)||str(x.name)||str(x.label)||str(x.code),categoryCode:str(x.categoryCode)||str(x.categoryId)||str(x.category),categoryName:str(x.categoryName)||str(x.categoryLabel)||str(x.category),subcategoryCode:str(x.subcategoryCode)||str(x.subCategoryCode)||str(x.subcategoryId)||str(x.subcategory),subcategoryName:str(x.subcategoryName)||str(x.subCategoryName)||str(x.subcategoryLabel)||str(x.subcategory),enabled:x.active!==false&&x.enabled!==false}));const setup=await unitSetup(ctx.orgId),order=new Map(setup.units.map((u,i)=>[u.code,i]));for(const x of uoms)x.enabled=x.enabled&&mayOrder(setup.units.find(u=>u.code===x.code),'material');uoms.sort((a,b)=>(order.get(a.code)??999)-(order.get(b.code)??999));return {incoterms:Array.isArray(termDoc?.data.items)?termDoc.data.items:incoterms,uoms,stockingPolicies:Array.isArray(stockDoc?.data.items)?stockDoc.data.items:defaultStock,paymentTerms:Array.isArray(paymentDoc?.data.items)?paymentDoc.data.items:defaultPayment,stockDimensions};
    })],
    'POST /api/org/inventory/material/bin/link': [orgRoute('org.inventory.material.bin.link', null, async ctx => {
        if(ctx.role!=='org_super_admin'&&!['INV.edit','INV.bin.link','WHS.bin.link','WMS.bin.link'].some(p=>hasPerm(ctx.permissions,p)))throw new HttpError(403,'Bin link permission required.');
        const root='organizations/'+ctx.orgId,id=str(ctx.body.id),warehouseId=str(ctx.body.warehouseId),binId=str(ctx.body.binId);
        const [user,warehouse,material,extensions]=await Promise.all([getDoc('users/'+ctx.uid),getDoc(root+'/warehouses/'+warehouseId),getDoc(root+'/materials/'+id),listDocs(root+'/material_extensions')]);
        const allowed=ctx.role==='org_super_admin'?'all':user?await allowedNodeIds(ctx.orgId,user,true):new Set<string>();
        if(!warehouse||(allowed!=='all'&&!allowed.has(warehouseId))||!material)throw new HttpError(403,'Warehouse or material not accessible.');
        await requireAt(ctx,['INV.edit','INV.bin.link','WHS.bin.link','WMS.bin.link'],warehouseId,'write','You can link bins only in warehouses where you hold the bin link right.');
        const linked=Array.isArray(material.data.warehouseIds)?material.data.warehouseIds.map(str):[];
        if(str(material.data.pushedAt))linked.push(str(material.data.warehouseId));
        if(extensions.some(x=>str(x.data.sourceId)===id&&str(x.data.warehouseId)===warehouseId&&str(x.data.status)==='approved'))linked.push(warehouseId);
        if(!linked.includes(warehouseId))throw new HttpError(403,'Material is not mapped to this warehouse.');
        const bins=Array.isArray(warehouse.data.bins)?warehouse.data.bins.filter(isObj):[];const storageLocations=Array.isArray(warehouse.data.storageLocations)?warehouse.data.storageLocations.filter(isObj):[];const clusterDocs=await listDocs(root+'/warehouses/'+warehouseId+'/clusters');for(const cluster of clusterDocs){const d=cluster.data;const layout=isObj(warehouse.data.layout)&&Array.isArray(warehouse.data.layout.floors)?warehouse.data.layout.floors:[];const floor=Number(d.floorFrom)||1,f=isObj(layout[floor-1])?layout[floor-1] as Record<string,unknown>:null;if(!f||str(d.kind)!=='run')continue;const racks=f.racking===true?Number(f.racks)||1:1,cols=f.racking===true?Number(f.columns)||1:1,positions=Number(f.positions)||1;const loc=storageLocations.find(x=>str(x.code)===str(d.locationCode));if(!loc||loc.active===false)continue;const restrictionCodes=restrictionCodesOf(d.restrictionCodes,
    str(d.restrictionCode)||str(loc?.restrictionCode));const locationLabel='cluster '+cluster.id+(loc?' · '+str(loc.name):'');for(let i=0;i<Math.min(Number(d.count)||0,5000);i++){const o=(Number(d.startOrd)||0)+i,p=o%positions+1,c=Math.floor(o/positions)%cols+1,k=Math.floor(o/(positions*cols))%racks+1,r=Math.floor(o/(positions*cols*racks))+1;const code=String.fromCharCode(64+floor)+String.fromCharCode(64+r)+'_'+String(k).padStart(2,'0')+'_'+String.fromCharCode(64+c)+'_'+String(p).padStart(2,'0');bins.push({id:cluster.id+'__'+code,code,restrictionCodes,locationLabel,subcategoryCodes:Array.isArray(d.subcategories)?d.subcategories.filter(isObj).map(x=>str(x.code)):[],enabled:true});}}
        const bin=bins.find(x=>str(x.id)===binId||str(x.code)===binId);
        if(!bin)throw new HttpError(409,'Selected bin does not exist in warehouse configuration.');
        // The material's effective per-warehouse Stock Control restriction must be one of the
        // enabled restrictions selected by the cluster (legacy single-code fallback supported).
        const restrictionMaster=await warehouseRestrictionMaster();
        const restrictionInfo=await getDoc(root+'/inventory_material_info/'+id+'_'+warehouseId);
        const classification=effectiveRestriction(restrictionInfo?.data,material.data);
        const requiredCodes=materialRequiredRestrictions(restrictionInfo?.data,material.data);
        const restrictionBlock=binningBlock(requiredCodes,restrictionCodesOf(bin.restrictionCodes,str(bin.restrictionCode)),restrictionMaster,str(bin.locationLabel)||'this cluster');
        if(restrictionBlock){await audited(ctx,'inventory.bin.link.blocked','Bin '+binId+' · '+str(material.data.materialNumber),{warehouseId,binId,materialId:id,materialRestriction:classification,clusterRestrictions:restrictionCodesOf(bin.restrictionCodes,str(bin.restrictionCode)),reason:restrictionBlock});throw new HttpError(409,restrictionBlock);}if(Array.isArray(bin.subcategoryCodes)&&!bin.subcategoryCodes.map(str).includes(str(material.data.subcategoryCode)))throw new HttpError(409,'This cluster does not permit the material subcategory.');
        if(bin.enabled===false||str(bin.status)==='disabled')throw new HttpError(409,'Bin is disabled.');
        const infoPath=root+'/inventory_material_info/'+id+'_'+warehouseId;const info=await getDoc(infoPath);const allOccupancy=await listDocs(root+'/warehouse_bin_occupancy');if(str(info?.data.binLocation)||allOccupancy.some(x=>str(x.data.materialId)===id))throw new HttpError(409,'This material is already linked to a bin. Delink it before assigning another.');const reservation=root+'/warehouse_bin_occupancy/'+warehouseId+'_'+binId;const stamp=nowIso();const snapshot={materialId:id,materialNumber:str(material.data.materialNumber),name:str(material.data.name),shortText:str(material.data.shortText),classification,subcategoryCode:str(material.data.subcategoryCode),minimum:info?.data.minimumLevel??null,maximum:info?.data.maximumLevel??null,actual:info?.data.actualStock??info?.data.onHandQuantity??null,cost:info?.data.stockValue??null};const eventId=stamp.replace(/[^0-9]/g,'')+'_'+ctx.uid;const event={event:'LINK',warehouseId,binId,materialId:id,at:stamp,by:ctx.uid,snapshot};const locked=await writeDoc(root+'/material_bin_locks/'+id,{by:ctx.uid,at:stamp},{exists:false});if(!locked)throw new HttpError(409,'Material bin allocation is being updated. Try again.');try{const current=await listDocs(root+'/warehouse_bin_occupancy');if(current.some(x=>str(x.data.materialId)===id))throw new HttpError(409,'Material already linked to a bin.');const ok=await writeDoc(reservation,{materialId:id,materialNumber:snapshot.materialNumber,warehouseId,binId,classification,
    restrictionCode:classification,clusterRestrictionCodes:restrictionCodesOf(bin.restrictionCodes,str(bin.restrictionCode)),
    occupiedAt:stamp,occupiedBy:ctx.uid,snapshot},{exists:false});if(!ok)throw new HttpError(409,'Bin is already linked to another material.');try{await writeDoc(infoPath,{...(info?.data||{}),materialId:id,warehouseId,binLocation:binId,binLinkedAt:stamp,binLinkedBy:ctx.uid});await writeDoc(root+'/material_bin_events/'+eventId,event);await writeDoc(root+'/bin_material_events/'+eventId,event);}catch(err){await deleteDoc(reservation);throw err;}await audited(ctx,'inventory.bin.link','Bin '+binId+' · '+snapshot.materialNumber,{warehouseId,binId,materialId:id,restrictionCode:classification});return {ok:true};}finally{await deleteDoc(root+'/material_bin_locks/'+id);}
    })],
    'POST /api/org/inventory/material/bin/unlink': [orgRoute('org.inventory.material.bin.unlink',null,async ctx=>{if(ctx.role!=='org_super_admin'&&!['INV.edit','INV.bin.unlink','WHS.bin.unlink','WMS.bin.unlink'].some(p=>hasPerm(ctx.permissions,p)))throw new HttpError(403,'Bin unlink permission required.');const root='organizations/'+ctx.orgId,id=str(ctx.body.id),warehouseId=str(ctx.body.warehouseId);const [user,material,warehouse]=await Promise.all([getDoc('users/'+ctx.uid),getDoc(root+'/materials/'+id),getDoc(root+'/warehouses/'+warehouseId)]);const allowed=ctx.role==='org_super_admin'?'all':user?await allowedNodeIds(ctx.orgId,user,true):new Set<string>();if(!material||!warehouse||(allowed!=='all'&&!allowed.has(warehouseId)))throw new HttpError(403,'Material or warehouse not accessible.');await requireAt(ctx,['INV.edit','INV.bin.unlink','WHS.bin.unlink','WMS.bin.unlink'],warehouseId,'write','You can delink bins only in warehouses where you hold the bin delink right.');const unlinkReason=str(ctx.body.reason).trim();if(unlinkReason.length<5)throw new HttpError(400,'Give the reason for delinking the bin (at least 5 characters).');const lock=root+'/material_bin_locks/'+id;if(!await writeDoc(lock,{by:ctx.uid,at:nowIso()},{exists:false}))throw new HttpError(409,'Material allocation is being updated.');try{const records=await listDocs(root+'/warehouse_bin_occupancy');const linked=records.find(x=>str(x.data.materialId)===id&&str(x.data.warehouseId)===warehouseId);if(!linked)throw new HttpError(409,'No linked bin found for this material in this warehouse.');const binId=str(linked.data.binId),infoPath=root+'/inventory_material_info/'+id+'_'+warehouseId,info=await getDoc(infoPath);const stamp=nowIso();const snapshot={materialId:id,materialNumber:str(material.data.materialNumber),name:str(material.data.name),shortText:str(material.data.shortText),classification:str(material.data.materialClassification),subcategoryCode:str(material.data.subcategoryCode),minimum:info?.data.minimumLevel??null,maximum:info?.data.maximumLevel??null,actual:info?.data.actualStock??info?.data.onHandQuantity??null,cost:info?.data.stockValue??null};const eventId=stamp.replace(/[^0-9]/g,'')+'_'+ctx.uid;const event={event:'UNLINK',warehouseId,binId,materialId:id,at:stamp,by:ctx.uid,reason:unlinkReason.slice(0,300),snapshot};await writeDoc(root+'/material_bin_events/'+eventId,event);await writeDoc(root+'/bin_material_events/'+eventId,event);await writeDoc(infoPath,{...(info?.data||{}),binLocation:'',binUnlinkedAt:stamp,binUnlinkedBy:ctx.uid,binLinkedAt:'',binLinkedBy:''});await deleteDoc(root+'/warehouse_bin_occupancy/'+linked.id);await audited(ctx,'inventory.bin.unlink','Bin '+binId+' · '+snapshot.materialNumber,{warehouseId,binId,materialId:id,reason:unlinkReason.slice(0,300)});return {ok:true};}finally{await deleteDoc(lock);}})],
    'POST /api/org/inventory/material/bin/candidates': [orgRoute('org.inventory.material.bin.candidates',null,async ctx=>{if(ctx.role!=='org_super_admin'&&!['INV.edit','INV.bin.link','WHS.bin.link','WMS.bin.link'].some(p=>hasPerm(ctx.permissions,p)))throw new HttpError(403,'Bin link permission required.');const root='organizations/'+ctx.orgId,warehouseId=str(ctx.body.warehouseId),binId=str(ctx.body.binId);const [wh,materials,occupancy,extensions]=await Promise.all([getDoc(root+'/warehouses/'+warehouseId),listDocs(root+'/materials'),listDocs(root+'/warehouse_bin_occupancy'),listDocs(root+'/material_extensions')]);if(!wh)throw new HttpError(404,'Warehouse not found.');const user=await getDoc('users/'+ctx.uid);const allowed=ctx.role==='org_super_admin'?'all':user?await allowedNodeIds(ctx.orgId,user,true):new Set<string>();if(allowed!=='all'&&!allowed.has(warehouseId))throw new HttpError(403,'Warehouse not accessible.');const clusters=await listDocs(root+'/warehouses/'+warehouseId+'/clusters');const cluster=clusters.find(x=>binId.startsWith(x.id+'__'));if(!cluster)throw new HttpError(409,'Choose a configured cluster bin.');const subs=Array.isArray(cluster.data.subcategories)?cluster.data.subcategories.filter(isObj).map(x=>str(x.code)):[];const occupied=new Set(occupancy.map(x=>str(x.data.materialId)));const locs=Array.isArray(wh.data.storageLocations)?wh.data.storageLocations.filter(isObj):[];const loc=locs.find(x=>str(x.code)===str(cluster.data.locationCode));const clusterRestrictions=loc&&loc.active!==false?restrictionCodesOf(cluster.data.restrictionCodes,
    str(cluster.data.restrictionCode)||str(loc?.restrictionCode)):[];const restrictionMaster=await warehouseRestrictionMaster();
    const locationLabel='cluster '+cluster.id+(loc?' · '+str(loc.name):'');
    const blockedReason=locationBlock(clusterRestrictions,restrictionMaster,locationLabel);
    if(blockedReason)return {materials:[],blockedReason,restrictionCodes:clusterRestrictions};const infos=new Map((await listDocs(root+'/inventory_material_info')).filter(x=>str(x.data.warehouseId)===warehouseId||x.id.endsWith('_'+warehouseId)).map(x=>[x.id,x.data]));return {restrictionCodes:clusterRestrictions,
    restrictionLabels:clusterRestrictions.map(code=>restrictionMaster.find(x=>x.code===code)?.label||code),
    blockedReason:'',materials:materials.filter(x=>!occupied.has(x.id)&&!binningBlock(materialRequiredRestrictions(infos.get(x.id+'_'+warehouseId),x.data),clusterRestrictions,restrictionMaster,locationLabel)&&subs.includes(str(x.data.subcategoryCode))&&!!str(x.data.materialNumber)&&(['approved','active'].includes(str(x.data.status).toLowerCase()))&&((Array.isArray(x.data.warehouseIds)&&x.data.warehouseIds.map(str).includes(warehouseId))||(str(x.data.pushedAt)&&str(x.data.warehouseId)===warehouseId)||extensions.some(e=>str(e.data.sourceId)===x.id&&str(e.data.warehouseId)===warehouseId&&str(e.data.status)==='approved'))).map(x=>({id:x.id,materialNumber:str(x.data.materialNumber),name:str(x.data.name),shortText:str(x.data.shortText)}))};})],
    'POST /api/org/inventory/material/detail': [orgRoute('org.inventory.material.detail', null, async ctx => {
        if(ctx.role!=='org_super_admin'&&!hasPerm(ctx.permissions,'INV.view')&&!hasPerm(ctx.permissions,'INV.')&&!hasPerm(ctx.permissions,'PRC.view'))throw new HttpError(403,'Inventory access required.');
        const root='organizations/'+ctx.orgId,id=str(ctx.body.id),warehouseId=str(ctx.body.warehouseId);
        const [user,warehouse,material,extensions,org]=await Promise.all([getDoc('users/'+ctx.uid),getDoc(root+'/warehouses/'+warehouseId),getDoc(root+'/materials/'+id),listDocs(root+'/material_extensions'),getDoc(root)]);
        const allowed=ctx.role==='org_super_admin'?'all':user?await allowedNodeIds(ctx.orgId,user,true):new Set<string>();
        if(!warehouse||(allowed!=='all'&&!allowed.has(warehouseId)))throw new HttpError(403,'Warehouse access denied.');
        if(!material||!str(material.data.materialNumber)||!['approved','active'].includes(str(material.data.status)))throw new HttpError(404,'Published material not found.');
        const links=Array.isArray(material.data.warehouseIds)?material.data.warehouseIds.map(str):[];
        if(str(material.data.pushedAt))links.push(str(material.data.warehouseId));
        if(extensions.some(x=>str(x.data.sourceId)===id&&str(x.data.warehouseId)===warehouseId&&str(x.data.status)==='approved'))links.push(warehouseId);
        if(!links.includes(warehouseId))throw new HttpError(403,'Material is not mapped to this warehouse.');
        const info=await getDoc(root+'/inventory_material_info/'+id+'_'+warehouseId);
        const procurement=await getDoc(root+'/procurement_material_info/'+id+'_'+warehouseId);
        const entityId=str(warehouse.data.legalEntityId)||str(material.data.legalEntityId);
        const entity=entityId?await getDoc(root+'/legal_entities/'+entityId):null;
        const localCurrency=str(entity?.data.localCurrency)||str(entity?.data.currencyCode)||str(org?.data.localCurrency)||str(org?.data.currencyCode);
        const currencyDoc=await getDoc('reference/currencies');const currencies=(Array.isArray(currencyDoc?.data.items)?currencyDoc.data.items:[]).filter(isObj).map(x=>({code:str(x.code),rate:Number(x.unitsPerUsd)||0,enabled:x.enabled!==false})).filter(x=>x.code&&x.enabled);
        const journal=await listDocs(root+'/material_journal');const materialJournal=journal.filter(x=>str(x.data.materialId)===id&&str(x.data.warehouseId)===warehouseId&&str(x.data.status)==='posted'&&x.data.reconciled===true);const journalAll=journal.filter(x=>str(x.data.materialId)===id&&str(x.data.warehouseId)===warehouseId);const statusKeys=['physicalStock','reservedStock','quarantinedStock','damagedStock','expiredStock','onOrder','onRequisition','inTransit','allocatedStock','other','availableStock'];const journalReady=journalAll.length>0&&journalAll.every(x=>str(x.data.status)==='posted'&&x.data.reconciled===true);const totals:Record<string,number>={};if(journalReady)for(const key of statusKeys)totals[key]=0;if(journalReady)for(const row of materialJournal){const changes=isObj(row.data.balancesDelta)?row.data.balancesDelta:{};for(const key of statusKeys){const n=Number(changes[key]);if(Number.isFinite(n))totals[key]=(totals[key]||0)+n;}}if(journalReady)totals.availableStock=(totals.physicalStock||0)-(totals.reservedStock||0)-(totals.quarantinedStock||0)-(totals.damagedStock||0)-(totals.expiredStock||0)-(totals.other||0);const materialMovements=journalAll.sort((a,b)=>str(b.data.postedAt||b.data.createdAt).localeCompare(str(a.data.postedAt||a.data.createdAt))).slice(0,100).map(x=>({id:x.id,type:str(x.data.type),status:str(x.data.status),reconciled:x.data.reconciled===true,postedAt:str(x.data.postedAt||x.data.createdAt),postedBy:str(x.data.postedBy),reference:str(x.data.reference),balancesDelta:isObj(x.data.balancesDelta)?x.data.balancesDelta:{}}));const isolationRequests=(await listDocs(root+'/material_isolation_requests')).filter(x=>str(x.data.materialId)===id&&str(x.data.warehouseId)===warehouseId).map(x=>({id:x.id,reason:str(x.data.reason),quantity:Number(x.data.quantity)||0,status:str(x.data.status),moveToBin:x.data.moveToBin===true,createdAt:str(x.data.createdAt)}));const currentStatus={isolationRequests,canInitialize:journalAll.length===0&&(ctx.role==='org_super_admin'||hasPerm(ctx.permissions,'INV.edit')),reconciled:journalReady,entryCount:materialJournal.length,balances:journalReady?totals:{},reason:journalReady?'Balances derived from posted reconciled material journal entries.':'No complete posted and reconciled material journal is available. Balances are intentionally not displayed.'};const structure=await listDocs(root+'/structure');const structureNames=new Map(structure.map(x=>[x.id,str(x.data.name)||str(x.data.code)||x.id]));const assetIds=Array.from(new Set([...(Array.isArray(material.data.assemblyIds)?material.data.assemblyIds.map(str):[]),str(material.data.assetId),str(material.data.assemblyId)].filter(Boolean)));const associatedAssets=assetIds.map(assetId=>({id:assetId,name:structureNames.get(assetId)||assetId}));const ids=Array.from(new Set(Object.entries(material.data).filter(([k,v])=>/(By|UserId|OwnerId|AssessorId|ApproverId)$/i.test(k)&&typeof v==='string').map(([,v])=>str(v)).filter(Boolean)));const identities:Record<string,string>={};for(const uid of ids){const account=await getDoc('users/'+uid);const name=[str(account?.data.firstName),str(account?.data.lastName)].filter(Boolean).join(' ');identities[uid]=[name,str(account?.data.email)].filter(Boolean).join(' · ')||uid;}const catalogNames:Record<string,string>={};try{const {classifications}=await import('./inventoryMeta');for(const c of await classifications())catalogNames[c.code]=c.label;}catch{}try{const master=await load('materials');for(const entry of [...master.categories,...master.subcategories,...master.families,...Array.from(master.items.values())]){const code=str(entry.code);if(code)catalogNames[code]=str(entry.name)||str(entry.description)||code;}}catch{}const legacyBins=Array.isArray(warehouse.data.bins)?warehouse.data.bins.filter(isObj):[];const storageLocations=Array.isArray(warehouse.data.storageLocations)?warehouse.data.storageLocations.filter(isObj):[];const clusterDocs=await listDocs(root+'/warehouses/'+warehouseId+'/clusters');const binRecords:Record<string,unknown>[]=[...legacyBins];for(const cluster of clusterDocs){const d=cluster.data;const floor=Number(d.floorFrom)||1;const layout=isObj(warehouse.data.layout)&&Array.isArray(warehouse.data.layout.floors)?warehouse.data.layout.floors:[];const f=isObj(layout[floor-1])?layout[floor-1] as Record<string,unknown>:null;if(!f)continue;const racks=f.racking===true?Number(f.racks)||1:1,cols=f.racking===true?Number(f.columns)||1:1,positions=Number(f.positions)||1;const start=Number(d.startOrd)||0,n=Math.min(Number(d.count)||0,5000);const loc=storageLocations.find(x=>str(x.code)===str(d.locationCode));const restrictionCode=str(loc?.restrictionCode);const subs=Array.isArray(d.subcategories)?d.subcategories.filter(isObj).map(x=>str(x.code)):[];if(str(d.kind)!=='run'||loc?.active===false)continue;for(let i=0;i<n;i++){const o=start+i,p=o%positions+1,c=Math.floor(o/positions)%cols+1,k=Math.floor(o/(positions*cols))%racks+1,r=Math.floor(o/(positions*cols*racks))+1;const code=String.fromCharCode(64+floor)+String.fromCharCode(64+r)+'_'+String(k).padStart(2,'0')+'_'+String.fromCharCode(64+c)+'_'+String(p).padStart(2,'0');binRecords.push({id:cluster.id+'__'+code,code,name:code+' · '+str(d.name||cluster.id),restrictionCode,subcategoryCodes:subs,enabled:true,clusterCode:cluster.id});}}const restrictionMaster=await warehouseRestrictionMaster();const activeRestrictions=new Set(restrictionMaster.filter(x=>x.active).map(x=>x.code));const classification=effectiveRestriction(info?.data,material.data);const occupied=await listDocs(root+'/warehouse_bin_occupancy');const occupiedIds=new Set(occupied.filter(x=>str(x.data.warehouseId)===warehouseId).map(x=>str(x.data.binId)));const recommendedBins=binRecords.filter(x=>{return !!classification&&activeRestrictions.has(classification)&&str(x.restrictionCode)===classification&&(!Array.isArray(x.subcategoryCodes)||x.subcategoryCodes.map(str).includes(str(material.data.subcategoryCode)))&&x.enabled!==false&&str(x.status)!=='disabled'&&!occupiedIds.has(str(x.id)||str(x.code));}).map(x=>({id:str(x.id)||str(x.code),name:str(x.name)||str(x.code)||str(x.id),batch:str(x.batch)||str(x.batchCode)}));const [supplierOptions,photos]=await Promise.all([vendorsForMaterial(ctx.orgId,material.data),materialPhotos(ctx.orgId,id)]);return {supplierOptions,photos,canPhoto:ctx.role==='org_super_admin'||hasPerm(ctx.permissions,'INV.edit'),material:material.data,inventory:info?.data||{},procurement:procurement?.data||{},currentStatus,materialMovements,associatedAssets,identities,catalogNames,structureNames:Object.fromEntries(structureNames),recommendedBins,binDiagnostics:{configured:binRecords.length,matchingClassification:binRecords.filter(x=>!!classification&&str(x.restrictionCode)===classification).length,unalignedBins:binRecords.filter(x=>!activeRestrictions.has(str(x.restrictionCode))).length,occupied:occupiedIds.size,classification,restrictionLabel:restrictionMaster.find(x=>x.code===classification)?.label??'',restrictionSource:str(info?.data.warehouseRestriction)?'stock-control':classification?'material-master':'',warehouseId,linkedBin:str(info?.data.binLocation),required:['Material warehouse restriction set (Stock Control or material master)','Storage location aligned to the same restriction master','Matching restriction and subcategory','Enabled and unoccupied bin']},warehouse:{id:warehouseId,name:str(warehouse.data.name)||warehouseId},currency:{local:localCurrency,alternatives:currencies},canEdit:ctx.role==='org_super_admin'||hasPerm(ctx.permissions,'INV.edit')||hasPerm(ctx.permissions,'PRC.edit')};
    })],
    'POST /api/org/inventory/material/isolation/request': [orgRoute('org.inventory.material.isolation.request',null,async ctx=>{if(ctx.role!=='org_super_admin'&&!hasPerm(ctx.permissions,'INV.edit'))throw new HttpError(403,'Inventory isolation permission required.');const root='organizations/'+ctx.orgId,id=str(ctx.body.id),warehouseId=str(ctx.body.warehouseId),reason=str(ctx.body.reason),explanation=str(ctx.body.explanation).trim(),quantity=Number(ctx.body.quantity),moveToBin=ctx.body.moveToBin===true;if(!['quarantinedStock','damagedStock','expiredStock','other'].includes(reason)||!Number.isFinite(quantity)||quantity<=0||explanation.length<10)throw new HttpError(400,'Valid reason, positive quantity and explanation of at least 10 characters required.');const [warehouse,material,user,journal,requests]=await Promise.all([getDoc(root+'/warehouses/'+warehouseId),getDoc(root+'/materials/'+id),getDoc('users/'+ctx.uid),listDocs(root+'/material_journal'),listDocs(root+'/material_isolation_requests')]);const allowed=ctx.role==='org_super_admin'?'all':user?await allowedNodeIds(ctx.orgId,user,true):new Set<string>();if(!warehouse||(allowed!=='all'&&!allowed.has(warehouseId)))throw new HttpError(403,'Warehouse access denied.');await requireAt(ctx,['INV.edit'],warehouseId,'write','You can request stock isolation only in warehouses where you hold inventory edit rights.');if(!material||!str(material.data.materialNumber))throw new HttpError(404,'Material not found.');const posted=journal.filter(x=>str(x.data.materialId)===id&&str(x.data.warehouseId)===warehouseId&&str(x.data.status)==='posted'&&x.data.reconciled===true);if(!posted.length)throw new HttpError(409,'Reconciled opening stock required.');const totals:Record<string,number>={};for(const j of posted){const d=isObj(j.data.balancesDelta)?j.data.balancesDelta:{};for(const k of ['physicalStock','reservedStock','quarantinedStock','damagedStock','expiredStock','other'])totals[k]=(totals[k]||0)+(Number(d[k])||0);}const available=(totals.physicalStock||0)-(totals.reservedStock||0)-(totals.quarantinedStock||0)-(totals.damagedStock||0)-(totals.expiredStock||0)-(totals.other||0);const pending=requests.filter(x=>str(x.data.materialId)===id&&str(x.data.warehouseId)===warehouseId&&str(x.data.status)==='pending_approval').reduce((s,x)=>s+(Number(x.data.quantity)||0),0);if(quantity>available-pending)throw new HttpError(409,'Quantity exceeds available stock after pending isolation requests.');const requestId='ISO_'+Date.now()+'_'+Math.random().toString(36).slice(2,9);const record={materialId:id,warehouseId,materialNumber:str(material.data.materialNumber),reason,explanation,quantity,moveToBin,status:'pending_approval',createdBy:ctx.uid,createdAt:nowIso(),snapshot:{...totals,availableStock:available},safetyAcknowledged:ctx.body.safetyAcknowledged===true,qualityAcknowledged:ctx.body.qualityAcknowledged===true,workflowType:'INV_STOCK_ISOLATION'};if(moveToBin&&(!record.safetyAcknowledged||!record.qualityAcknowledged))throw new HttpError(400,'Safety and quality acknowledgements required for designated-bin transfer.');await writeDoc(root+'/material_isolation_requests/'+requestId,record,{exists:false});await audited(ctx,'inventory.isolation.request','Stock isolation '+requestId,{materialNumber:record.materialNumber,warehouseId,reason,quantity,moveToBin,explanation:explanation.slice(0,300)});return {ok:true,requestId,status:'pending_approval',message:'Isolation request saved for approval. No stock or bin movement has occurred.'};})],
    'POST /api/org/inventory/material/isolation/approve': [orgRoute('org.inventory.material.isolation.approve',null,async ctx=>{const root='organizations/'+ctx.orgId,id=str(ctx.body.id),path=root+'/material_isolation_requests/'+id;const req=await getDoc(path);if(!req||!['pending_approval','approved_pending_posting'].includes(str(req.data.status)))throw new HttpError(409,'No pending stock adjustment.');if(str(req.data.createdBy)===ctx.uid)throw new HttpError(403,'You cannot approve or post your own stock adjustment request.');if(str(req.data.status)==='approved_pending_posting'&&ctx.role!=='org_super_admin'&&str(req.data.approvedBy)!==ctx.uid)throw new HttpError(403,'Only the final approver or super administrator can reconcile this approved adjustment.');const flow=await getDoc(root+'/workflow_registry/INV-003');if(!flow||flow.data.enabled!==true)throw new HttpError(409,'Enable and configure Stock adjustment workflow INV-003.');if(str(req.data.status)==='approved_pending_posting'){const journalPath=root+'/material_journal/ISO_'+id;if(req.data.moveToBin===true)throw new HttpError(409,'Physical location transfer is required and must be completed through a controlled movement before journal reconciliation.');const existing=await getDoc(journalPath);if(existing)return {ok:true,status:'posted',message:'Journal entry already exists.'};const entries=(await listDocs(root+'/material_journal')).filter(x=>str(x.data.materialId)===str(req.data.materialId)&&str(x.data.warehouseId)===str(req.data.warehouseId));if(entries.some(x=>str(x.data.status)!=='posted'||x.data.reconciled!==true))throw new HttpError(409,'Unreconciled journal entries prevent posting.');const totals:Record<string,number>={};for(const row of entries){const delta=isObj(row.data.balancesDelta)?row.data.balancesDelta:{};for(const key of ['physicalStock','reservedStock','quarantinedStock','damagedStock','expiredStock','other'])totals[key]=(totals[key]||0)+(Number(delta[key])||0);}const available=(totals.physicalStock||0)-(totals.reservedStock||0)-(totals.quarantinedStock||0)-(totals.damagedStock||0)-(totals.expiredStock||0)-(totals.other||0);const quantity=Number(req.data.quantity);if(!Number.isFinite(quantity)||quantity<=0||quantity>available)throw new HttpError(409,'Insufficient available stock for reconciliation.');const reason=str(req.data.reason);if(!['quarantinedStock','damagedStock','expiredStock','other'].includes(reason))throw new HttpError(400,'Invalid adjustment classification.');const at=nowIso();const posted=await writeDoc(journalPath,{materialId:str(req.data.materialId),warehouseId:str(req.data.warehouseId),materialNumber:str(req.data.materialNumber),type:'STOCK_ISOLATION',status:'posted',reconciled:true,balancesDelta:{[reason]:quantity},reason:str(req.data.explanation),reference:id,createdAt:str(req.data.createdAt),postedAt:at,postedBy:ctx.uid,source:'approved_stock_adjustment',version:1},{exists:false});if(!posted)throw new HttpError(409,'Adjustment was already posted.');await writeDoc(path,{...req.data,status:'posted',postedAt:at,postedBy:ctx.uid,journalId:'ISO_'+id});await audited(ctx,'inventory.isolation.post','Stock isolation '+id,{materialNumber:str(req.data.materialNumber),warehouseId:str(req.data.warehouseId),reason,quantity});return {ok:true,status:'posted',message:'Approved adjustment reconciled to inventory journal.'};}const step=(Array.isArray(flow.data.steps)?flow.data.steps:[])[(Number(req.data.approvalLevel)||1)-1];const user=await getDoc('users/'+ctx.uid);const assignments=Array.isArray(user?.data.assignments)?user.data.assignments:[];const roles=[ctx.role,...assignments.filter(isObj).map(x=>str(x.positionCode))];if(!isObj(step)||!(str(step.mode)==='user'&&str(step.uid)===ctx.uid||str(step.mode)==='role'&&roles.includes(str(step.role))))throw new HttpError(403,'Not mapped to current approval step.');const steps=Array.isArray(flow.data.steps)?flow.data.steps:[];const history=Array.isArray(req.data.approvalHistory)?req.data.approvalHistory:[];const next=(Number(req.data.approvalLevel)||1)+1;if(next<=steps.length){await writeDoc(path,{...req.data,approvalLevel:next,approvalHistory:[...history,{by:ctx.uid,at:nowIso(),decision:'approved'}]});await audited(ctx,'inventory.isolation.approve','Stock isolation '+id,{level:next-1,of:steps.length});return {ok:true,status:'pending_approval',approvalLevel:next};}await writeDoc(path,{...req.data,status:'approved_pending_posting',approvalHistory:[...history,{by:ctx.uid,at:nowIso(),decision:'approved'}],approvedBy:ctx.uid,approvedAt:nowIso()});await audited(ctx,'inventory.isolation.approve','Stock isolation '+id,{level:steps.length,of:steps.length,final:true});return {ok:true,status:'approved_pending_posting',message:'Approved. Reconcile this request to post the stock journal; location transfers require separate controlled movement.'};})],
    'POST /api/org/inventory/material/opening-stock': [orgRoute('org.inventory.material.opening-stock', null, async ctx => {
        if(ctx.role!=='org_super_admin'&&!hasPerm(ctx.permissions,'INV.edit'))throw new HttpError(403,'Inventory stock initialization permission required.');
        const id=str(ctx.body.id),warehouseId=str(ctx.body.warehouseId),root='organizations/'+ctx.orgId;
        if(!id||!warehouseId)throw new HttpError(400,'Material and warehouse required.');
        await requireAt(ctx,['INV.edit'],warehouseId,'write','You can post opening stock only in warehouses where you hold inventory edit rights.');
        const [user,warehouse,material,extensions]=await Promise.all([getDoc('users/'+ctx.uid),getDoc(root+'/warehouses/'+warehouseId),getDoc(root+'/materials/'+id),listDocs(root+'/material_extensions')]);
        const allowed=ctx.role==='org_super_admin'?'all':user?await allowedNodeIds(ctx.orgId,user,true):new Set<string>();
        if(!warehouse||(allowed!=='all'&&!allowed.has(warehouseId)))throw new HttpError(403,'Warehouse access denied.');
        if(!material||!str(material.data.materialNumber)||!['approved','active'].includes(str(material.data.status)))throw new HttpError(404,'Approved material required.');
        const mapped=Array.isArray(material.data.warehouseIds)&&material.data.warehouseIds.map(str).includes(warehouseId)||str(material.data.pushedAt)&&str(material.data.warehouseId)===warehouseId||extensions.some(x=>str(x.data.sourceId)===id&&str(x.data.warehouseId)===warehouseId&&str(x.data.status)==='approved');
        if(!mapped)throw new HttpError(403,'Material is not mapped to this warehouse.');
        const keys=['physicalStock','reservedStock','quarantinedStock','damagedStock','expiredStock','onOrder','onRequisition','inTransit','allocatedStock'];
        const delta:Record<string,number>={};
        for(const key of keys){const raw=ctx.body[key];const value=raw==null||raw===''?0:Number(raw);if(!Number.isFinite(value)||value<0||value>1000000000000)throw new HttpError(400,'Invalid opening quantity for '+key);delta[key]=value;}
        if(delta.reservedStock+delta.quarantinedStock+delta.damagedStock+delta.expiredStock>delta.physicalStock)throw new HttpError(400,'Restricted quantities cannot exceed physical stock.');
        if(delta.allocatedStock>delta.physicalStock)throw new HttpError(400,'Allocated stock cannot exceed physical stock.');
        const reason=str(ctx.body.reason).trim();if(reason.length<8)throw new HttpError(400,'Provide an opening stock reconciliation reference or explanation (at least 8 characters).');
        const journalPath=root+'/material_journal';
        const prior=(await listDocs(journalPath)).some(x=>str(x.data.materialId)===id&&str(x.data.warehouseId)===warehouseId);
        if(prior)throw new HttpError(409,'Stock journal already initialized; opening stock can only be posted once.');
        const eventId='OPEN_'+encodeURIComponent(warehouseId)+'_'+encodeURIComponent(id);
        const event={materialId:id,warehouseId,materialNumber:str(material.data.materialNumber),type:'OPENING_BALANCE',status:'posted',reconciled:true,balancesDelta:delta,reason,reference:reason,createdAt:nowIso(),postedAt:nowIso(),postedBy:ctx.uid,source:'manual_initial_stock',version:1};
        const created=await writeDoc(journalPath+'/'+eventId,event,{exists:false});
        if(!created)throw new HttpError(409,'Opening stock has already been recorded.');
        await audited(ctx,'inventory.material.opening_stock','Opening stock '+str(material.data.materialNumber)+' · '+warehouseId,{journalId:eventId,materialId:id,warehouseId,balancesDelta:delta,reason:reason.slice(0,300)});
        return {ok:true,journalId:eventId};
    })],
    'POST /api/org/inventory/material/update': [orgRoute('org.inventory.material.update', null, async ctx => {
        const section=str(ctx.body.section),id=str(ctx.body.id),warehouseId=str(ctx.body.warehouseId);
        if(!['inventory','procurement'].includes(section))throw new HttpError(400,'Invalid editable section.');
        if(ctx.role!=='org_super_admin'&&!hasPerm(ctx.permissions,section==='inventory'?'INV.edit':'PRC.edit'))throw new HttpError(403,'Editing permission required.');
        if(!id||!warehouseId)throw new HttpError(400,'Material and warehouse required.');
        await requireAt(ctx,[section==='inventory'?'INV.edit':'PRC.edit'],warehouseId,'write','You can change these settings only in warehouses where you hold the edit right.');
        const root='organizations/'+ctx.orgId;
        const [user,warehouse,material,extensions]=await Promise.all([getDoc('users/'+ctx.uid),getDoc(root+'/warehouses/'+warehouseId),getDoc(root+'/materials/'+id),listDocs(root+'/material_extensions')]);
        const allowed=ctx.role==='org_super_admin'?'all':user?await allowedNodeIds(ctx.orgId,user,true):new Set<string>();
        if(!warehouse||(allowed!=='all'&&!allowed.has(warehouseId))||!material)throw new HttpError(403,'Warehouse or material inaccessible.');
        const links=Array.isArray(material.data.warehouseIds)?material.data.warehouseIds.map(str):[];
        if(str(material.data.pushedAt))links.push(str(material.data.warehouseId));
        if(extensions.some(x=>str(x.data.sourceId)===id&&str(x.data.warehouseId)===warehouseId&&str(x.data.status)==='approved'))links.push(warehouseId);
        if(!links.includes(warehouseId))throw new HttpError(403,'Material not mapped to warehouse.');
        // Bins are linked and delinked only through the controlled bin link flow, never edited here.
        const numberFields=section==='inventory'?['reorderPoint','minimumLevel','maximumLevel','safetyStock','reorderQuantity','leadTimeDays','internalLeadTimeDays',...REPLENISHMENT_NUMBER_FIELDS]:['minimumOrderQuantity','orderMultiple','leadTimeDays','unitPrice'];
        const textFields=section==='inventory'?['stockingPolicy','remarks','seasonalFactors','criticalityClass',...MATERIAL_STOCK_DIMENSIONS.map(([field])=>field)]:['preferredVendor','vendorPartNumber','purchaseUom','partialDelivery','priceCurrency','paymentTerms','incoterms','remarks'];
        const updates=isObj(ctx.body.values)?ctx.body.values:{};
        const has=(key:string)=>Object.prototype.hasOwnProperty.call(updates,key);
        const clean:Obj={};
        for(const key of numberFields)if(has(key)){const raw=updates[key];if(raw===''||raw===null){clean[key]='';continue;}const n=Number(raw);if(!Number.isFinite(n)||n<0||n>1e12)throw new HttpError(400,key+' must be a number of 0 or more.');if(key==='leadTimeDays'&&(!Number.isInteger(n)||n>3650))throw new HttpError(400,'Lead time must be a whole number of days up to 3650.');if(key==='internalLeadTimeDays'&&(!Number.isInteger(n)||n>365))throw new HttpError(400,'Internal lead time must be a whole number of days up to 365.');const limit=REPLENISHMENT_LIMITS[key];if(limit&&(n<limit.min||n>limit.max||(limit.integer&&!Number.isInteger(n))))throw new HttpError(400,limit.message);clean[key]=n;}
        for(const key of textFields)if(has(key)){const v=updates[key];if(v!==null&&typeof v!=='string'&&typeof v!=='number')throw new HttpError(400,'Invalid '+key+'.');const s=str(v).trim();if(s.length>(key==='remarks'?1000:120))throw new HttpError(400,key+' is too long.');clean[key]=s;}
        if(section==='inventory'&&has('criticalityClass')&&!['','A','B','C','D'].includes(str(clean.criticalityClass)))throw new HttpError(400,'Criticality class must be A, B, C or D.');
        if(section==='inventory'&&has('seasonalFactors')&&str(clean.seasonalFactors)&&!factorsOf(clean.seasonalFactors))throw new HttpError(400,'Seasonal factors must be 12 comma-separated numbers from 0 to 10 (January to December).');
        if(section==='inventory'&&has('seasonalFactors')&&str(clean.seasonalFactors))clean.seasonalFactors=factorsOf(clean.seasonalFactors)!.join(',');
        if(section==='inventory'){
            const before=(await getDoc(root+'/inventory_material_info/'+id+'_'+warehouseId))?.data||{};
            for(const [field,key] of MATERIAL_STOCK_DIMENSIONS){
                // Only a value being changed is checked against the current master: an unchanged older code never blocks a save.
                if(!has(field)||!str(clean[field])||str(clean[field])===str(before[field]))continue;
                const options=await stockMasterItems(key);
                const selected=options.find(v=>v.code===str(clean[field]));
                if(!selected||!selected.active||!selected.selectable)
                    throw new HttpError(400,field+' must use an enabled code from MEMS Admin → Procurement metadata.');
            }
            // The criticality class comes only from an approved criticality assessment.
            if(has('criticalityClass')&&str(clean.criticalityClass)!==str(before.criticalityClass))
                throw new HttpError(409,'The criticality class comes from the criticality assessment (Material detail → Criticality Analysis).');
            // A strategy set by the criticality analysis (on demand below the cutoff) cannot be changed by hand.
            if(has('replenishmentStrategy')&&str(clean.replenishmentStrategy)!==str(before.replenishmentStrategy)){
                const lock=await strategyLockedByCriticality(ctx.orgId,before);
                if(lock)throw new HttpError(409,lock);
            }
            // Levels derived from the forecast (forecasting setup or the material's switch) are changed only through an
            // approved forecast proposal, never typed here.
            const levelChanges=['minimumLevel','maximumLevel','reorderQuantity','safetyStock','reorderPoint'].filter(k=>has(k)&&str(clean[k])!==str(before[k]));
            if(levelChanges.length){
                const lock=await levelsLockedByForecast(ctx.orgId,id,warehouseId,before,levelChanges);
                if(lock)throw new HttpError(409,lock);
            }
            if(has('replenishmentStrategy')){
                // Preserve the MRP engine's existing stockingPolicy index and
                // change tracker. The strategy is the canonical code for new records.
                const newStrategy=str(clean.replenishmentStrategy);
                const effective=stockedPolicyToMrp(newStrategy);
                clean.stockingPolicy=effective||newStrategy;
            }
            if(has('replenishmentStrategy')&&str(clean.replenishmentStrategy)&&!REPLENISHMENT_METHODS[str(clean.replenishmentStrategy)])
                throw new HttpError(400,'Choose a replenishment strategy from the list.');
            if(has('stockingPolicy')&& !has('replenishmentStrategy')){
                const stockCode=str(clean.stockingPolicy).toUpperCase();
                if(!['','MINMAX','REORDER','STOCK','NONSTOCK','ONDEMAND','CONSIGN','JIT',...UNIVERSAL_STOCK_METADATA.find(x=>x.key==='replenishmentStrategies')!.items.map(x=>x.code)].includes(stockCode))
                    throw new HttpError(400,'Choose an enabled replenishment policy from Procurement metadata.');
                // Do not overwrite any separately adopted strategy if only the
                // original legacy stocking policy is being updated.
            }
        }
        const path=root+'/'+(section==='inventory'?'inventory_material_info':'procurement_material_info')+'/'+id+'_'+warehouseId;
        const old=await getDoc(path);
        if(section==='procurement'&&has('partialDelivery')&&!['','FULL'].includes(str(clean.partialDelivery)))throw new HttpError(400,'Choose whether the material may be delivered in parts.');
        if(section==='procurement'&&str(clean.purchaseUom)&&str(clean.purchaseUom)!==str(old?.data.purchaseUom)&&!mayOrder((await unitSetup(ctx.orgId)).units.find(x=>x.code===str(clean.purchaseUom)),'material'))
            throw new HttpError(400,'Materials are not ordered in this unit. Choose another one, or change it in Procurement setup, Units.');
        if(section==='procurement'&&has('preferredVendor')&&str(clean.preferredVendor)!==str(old?.data.preferredVendor)){
            // The preferred supplier comes from the approved vendor list: the vendor must supply this material's
            // category (whole category or this subcategory). Clearing it is always allowed.
            const chosen=str(clean.preferredVendor);
            if(chosen){
                const options=await vendorsForMaterial(ctx.orgId,material.data);
                const vendor=options.find(v=>v.id===chosen);
                if(!vendor)throw new HttpError(400,'Choose an approved supplier that supplies this material category'+(str(material.data.subcategoryCode)?' and subcategory':'')+'. Suppliers are maintained in Procurement → Vendors.');
                clean.preferredVendorName=vendor.number+' · '+vendor.name;
            }else clean.preferredVendorName='';
        }
        const merged:Record<string,unknown>={...(old?.data||{}),...clean};
        if(section==='inventory'&&(has('replenishmentStrategy')||has('stockOwnership')||has('supplyArrangement'))){
            const method=methodOf(merged.replenishmentStrategy,merged.stockingPolicy);
            if(REPLENISHMENT_METHODS[method]?.automated){
                const owner=str(merged.stockOwnership);
                const arrangement=str(merged.supplyArrangement);
                // Automated replenishment needs a deliberate ownership and supply profile: it decides whether the
                // engine raises a purchase requirement (company-owned standard buying) or a signal to the supplier or owner.
                if(!owner||!arrangement)
                    throw new HttpError(409,'Automatic replenishment needs the stock ownership and the supply arrangement. Choose both in Stock Control: they decide whether replenishment raises a purchase requirement or a signal to the supplier or owner.');
                const route=routeFor(owner,arrangement,method);
                if(route.kind==='blocked')throw new HttpError(409,route.reason);
            }
        }
        const numOf=(k:string)=>merged[k]===''||merged[k]===null||merged[k]===undefined?null:Number(merged[k]);
        if(section==='inventory'){const min=numOf('minimumLevel'),max=numOf('maximumLevel'),safety=numOf('safetyStock'),reorder=numOf('reorderPoint');if(min!==null&&max!==null&&min>max)throw new HttpError(400,'Minimum level cannot be above maximum level.');if(safety!==null&&max!==null&&safety>max)throw new HttpError(400,'Safety stock cannot be above maximum level.');if(reorder!==null&&max!==null&&reorder>max)throw new HttpError(400,'Reorder point cannot be above maximum level.');}
        const changed=Object.keys(clean).filter(k=>JSON.stringify(old?.data?.[k]??null)!==JSON.stringify(clean[k]));
        if(!changed.length)return {ok:true,changed:0};
        // Change control (Inventory › Setup): manual changes to Stock Control, Replenishment or Procurement Information
        // may be switched off for the organization.
        {const {manualChangeBlocked}=await import('./materialAudit');
        const blockedWhy=await manualChangeBlocked(ctx.orgId,section,changed,{stockControl:[...MATERIAL_STOCK_DIMENSIONS.map(([field])=>field as string),'stockingPolicy'],replenishment:[...REPLENISHMENT_NUMBER_FIELDS,'seasonalFactors']});
        if(blockedWhy)throw new HttpError(409,blockedWhy);}
        // An active purchase agreement controls some Procurement Information fields; they change through the agreement only.
        if(section==='procurement'){const {agreementLock}=await import('./purchaseAgreementModel');
        const held=agreementLock(old?.data,changed);if(held)throw new HttpError(409,held);}
        let occupancyRestrictionChange:{id:string;data:Record<string,unknown>;code:string}|null=null;
        if(section==='inventory'&&changed.includes('warehouseRestriction')){
            // The material's effective per-warehouse restriction must remain allowed in the selected
            // cluster. Multiple restrictions are valid; no unnecessary delinking is required.
            const nextRestriction=effectiveRestriction(merged,material.data);
            const held=(await listDocs(root+'/warehouse_bin_occupancy'))
                .find(x=>str(x.data.materialId)===id&&str(x.data.warehouseId)===warehouseId);
            if(held){
                const binId=str(held.data.binId),[clusterId]=binId.split('__');
                const [wh,cluster]=await Promise.all([
                    getDoc(root+'/warehouses/'+warehouseId),
                    /^[A-Za-z0-9_-]{1,80}$/.test(clusterId)?
                        getDoc(root+'/warehouses/'+warehouseId+'/clusters/'+clusterId):Promise.resolve(null),
                ]);
                const loc=(Array.isArray(wh?.data.storageLocations)?wh!.data.storageLocations.filter(isObj):[])
                    .find(x=>str(x.code)===str(cluster?.data.locationCode));
                const codes=restrictionCodesOf(cluster?.data.restrictionCodes,
                    str(cluster?.data.restrictionCode)||str(loc?.restrictionCode));
                const issue=binningBlock(nextRestriction,codes,await warehouseRestrictionMaster(),'cluster '+clusterId);
                if(issue)throw new HttpError(409,'This material is already stored at '+binId+
                    '. '+issue+' Update the cluster selection or delink the material first.');
                occupancyRestrictionChange={id:held.id,data:held.data,code:nextRestriction};
            }
        }
        await writeDoc(path,{...merged,materialId:id,warehouseId,updatedBy:ctx.uid,updatedAt:nowIso()});
        if(occupancyRestrictionChange){
            const {id:recordId,data,code:restrictionCode}=occupancyRestrictionChange;
            await writeDoc(root+'/warehouse_bin_occupancy/'+recordId,{
                ...data,restrictionCode,classification:restrictionCode,
                snapshot:isObj(data.snapshot)?{...data.snapshot,classification:restrictionCode}:data.snapshot,
            });
        }
        await audited(ctx,'inventory.material.'+section+'_settings',str(material.data.materialNumber||id)+' · '+warehouseId,Object.fromEntries(changed.map(k=>[k,{from:old?.data?.[k]??null,to:clean[k]}])));
        // Accepted level changes are logged with their impact on stock holding (Audit tab).
        if(section==='inventory'&&changed.some(k=>['minimumLevel','maximumLevel','reorderQuantity','safetyStock','reorderPoint'].includes(k))){
            const {logLevelChange}=await import('./materialAudit');
            await logLevelChange(ctx.orgId,id,warehouseId,old?.data??null,clean,{source:'manual',by:ctx.uid});
        }
        return {ok:true,changed:changed.length};
    })],
    'POST /api/org/inventory/operations': [orgRoute('org.inventory.operations',null,async ctx=>{
      if(ctx.role!=='org_super_admin'&&!hasPerm(ctx.permissions,'INV.view')&&!hasPerm(ctx.permissions,'INV.')&&!hasPerm(ctx.permissions,'PRC.view'))throw new HttpError(403,'Inventory viewing permission required.');
      const root='organizations/'+ctx.orgId;
      const [user,warehouses,materials,entries,infos]=await Promise.all([getDoc('users/'+ctx.uid),listDocs(root+'/warehouses'),listDocs(root+'/materials'),listDocs(root+'/material_journal'),listDocs(root+'/inventory_material_info')]);
      const allowed=ctx.role==='org_super_admin'?'all':user?await allowedNodeIds(ctx.orgId,user,true):new Set<string>();
      const visible=warehouses.filter(w=>allowed==='all'||allowed.has(w.id));
      const ids=new Set(visible.map(w=>w.id));
      const warehouseNames=new Map(visible.map(w=>[w.id,str(w.data.name)||w.id]));
      const materialNames=new Map(materials.map(m=>[m.id,{number:str(m.data.materialNumber)||str(m.data.number)||m.id,name:str(m.data.shortText)||str(m.data.name)||'Material'}]));
      const settings=new Map(infos.map(x=>[x.id,x.data]));
      const movements=entries.filter(e=>ids.has(str(e.data.warehouseId))).map(e=>{
        const d=e.data,materialId=str(d.materialId),warehouseId=str(d.warehouseId),m=materialNames.get(materialId);
        return {id:e.id,materialId,warehouseId,warehouse:warehouseNames.get(warehouseId),materialNumber:m?.number||materialId,materialName:m?.name||'Material',type:str(d.type)||'Movement',status:str(d.status)||'Unknown',reconciled:d.reconciled===true,reference:str(d.reference)||str(d.referenceNumber)||'',date:str(d.postedAt)||str(d.createdAt)||'',physicalDelta:Number(isObj(d.balancesDelta)?d.balancesDelta.physicalStock:0)||0,reservedDelta:Number(isObj(d.balancesDelta)?d.balancesDelta.reservedStock:0)||0};
      }).sort((x,y)=>y.date.localeCompare(x.date));
      const balances=new Map<string,{quantity:number;reserved:number;valid:boolean;seen:boolean}>();
      for(const m of movements){const key=m.materialId+'_'+m.warehouseId,b=balances.get(key)||{quantity:0,reserved:0,valid:true,seen:false};b.seen=true;if(m.status!=='posted'||!m.reconciled)b.valid=false;else {b.quantity+=m.physicalDelta;b.reserved+=m.reservedDelta;}balances.set(key,b);}
      const alerts:any[]=[];
      for(const [key,b] of balances){const sep=key.lastIndexOf('_'),materialId=key.slice(0,sep),warehouseId=key.slice(sep+1),info=settings.get(key),m=materialNames.get(materialId);
        const base={id:key,materialId,warehouseId,warehouse:warehouseNames.get(warehouseId)||warehouseId,materialNumber:m?.number||materialId,materialName:m?.name||'Material',quantity:b.quantity,available:b.quantity-b.reserved};
        if(!b.valid){alerts.push({...base,kind:'Unreconciled',message:'Unreconciled journal entries require review'});continue;}
        const min=info?.minimumLevel,max=info?.maximumLevel;
        if(min!==undefined&&min!==null&&str(min)!==''&&Number.isFinite(Number(min))&&b.quantity<Number(min))alerts.push({...base,kind:'Below Minimum',limit:Number(min),message:'Stock below configured minimum'});
        if(max!==undefined&&max!==null&&str(max)!==''&&Number.isFinite(Number(max))&&b.quantity>Number(max))alerts.push({...base,kind:'Overstock',limit:Number(max),message:'Stock exceeds configured maximum'});
        if(b.quantity-b.reserved<0)alerts.push({...base,kind:'Negative Available',message:'Reservations exceed physical stock'});
      }
      return {warehouses:visible.map(w=>({id:w.id,name:warehouseNames.get(w.id)})),movements:movements.slice(0,1000),alerts,journalDiagnostics:{accessibleWarehouses:visible.length,visibleJournalEntries:movements.length}};
    })],
    'POST /api/org/inventory/dashboard': [orgRoute('org.inventory.dashboard',null,async ctx=>{
        const snapshot=await inventoryOnHandSnapshot(ctx);
        const warehouseId=str(ctx.body.warehouseId);
        const displayCurrency=str(ctx.body.displayCurrency).toUpperCase();
        if(warehouseId&&warehouseId!=='all'&&!snapshot.warehouses.some(w=>w.id===warehouseId))
            throw new HttpError(403,'Selected warehouse is not accessible.');
        if(displayCurrency&&!snapshot.currencies.some(c=>c.code===displayCurrency))
            throw new HttpError(400,'Choose a configured, enabled display currency.');
        return summarizeInventoryDashboard(snapshot,warehouseId,displayCurrency);
    })],
    'POST /api/org/inventory/on-hand': [orgRoute('org.inventory.onhand', null, inventoryOnHandSnapshot)],
    'POST /api/org/procurement/materials/options': [orgRoute('org.procurement.materials.options', null, async ctx => {requireModule(ctx,'materials');const [u,c,v,assemblies,warehouseDocs,user]=await Promise.all([getDoc('module_workspaces/PRC/metadata/unitsOfMeasure'),getDoc('module_workspaces/INV/metadata/materialClassifications'),listDocs('organizations/'+ctx.orgId+'/vendors'),listDocs('organizations/'+ctx.orgId+'/structure'),listDocs('organizations/'+ctx.orgId+'/warehouses'),getDoc('users/'+ctx.uid)]);const allowed=ctx.role==='org_super_admin'?'all':user?await allowedNodeIds(ctx.orgId,user,true):new Set<string>();const nodes=new Map(assemblies.map(x=>[x.id,x]));const costCenters=assemblies.filter(x=>str(x.data.level)==='cost_center'&&(allowed==='all'||allowed.has(x.id))&&str(x.data.status)!=='inactive').map(x=>({id:x.id,name:str(x.data.name)||x.id,code:str(x.data.code)||x.id}));const assets=assemblies.filter(x=>str(x.data.level)==='work_center'&&str(x.data.status)!=='inactive').map(x=>({id:x.id,name:str(x.data.name)||x.id,code:str(x.data.code)||x.id,parentId:str(x.data.parentId)}));const scopedAssemblies=assemblies.filter(x=>str(x.data.level)==='assembly'&&str(x.data.status)!=='inactive').map(x=>({id:x.id,name:str(x.data.name)||x.id,parentId:str(x.data.parentId)}));const warehouses=warehouseDocs.filter(x=>allowed==='all'||allowed.has(x.id)).map(x=>({id:x.id,name:str(nodes.get(x.id)?.data.name)||str(x.data.name)||x.id,code:str(nodes.get(x.id)?.data.code)||x.id,categoryCodes:Array.isArray(x.data.materialCategoryCodes)?x.data.materialCategoryCodes.map(str):str(x.data.materialCategoryCode)?[str(x.data.materialCategoryCode)]:[]}));return {warehouses,costCenters,assets,scopedAssemblies,uoms:materialUnits(await unitSetup(ctx.orgId),(Array.isArray(u?.data.items)?u.data.items:[]).filter(isObj).filter(x=>x.active!==false).map(x=>({...x,code:str(x.code)}))),classifications:(Array.isArray(c?.data.items)?c.data.items:[]).filter(x=>isObj(x)&&x.active!==false),restrictions:(await warehouseRestrictionMaster()).filter(x=>x.active),vendors:v.filter(x=>x.data.active!==false).map(x=>({id:x.id,name:str(x.data.name)||str(x.data.legalName)||x.id})),assemblies:assemblies.filter(x=>str(x.data.level)==='assembly').map(x=>({id:x.id,name:str(x.data.name)||x.id}))};})],
    'POST /api/org/procurement/materials/clusters': [orgRoute('org.procurement.materials.clusters',null,async ctx=>{
        requireModule(ctx,'materials');
        const warehouseId=str(ctx.body.warehouseId),categoryCode=str(ctx.body.categoryCode),
            subcategoryCode=str(ctx.body.subcategoryCode);
        if(!warehouseId)return {clusters:[],warehouseConfigured:false};
        const root='organizations/'+ctx.orgId;
        const [warehouse,user,clusterDocs]=await Promise.all([
            getDoc(root+'/warehouses/'+warehouseId),getDoc('users/'+ctx.uid),
            listDocs(root+'/warehouses/'+warehouseId+'/clusters'),
        ]);
        const access=ctx.role==='org_super_admin'?'all':user?await allowedNodeIds(ctx.orgId,user,true):new Set<string>();
        if(!warehouse||(access!=='all'&&!access.has(warehouseId)))throw new HttpError(403,'Warehouse is not accessible.');
        const categories=Array.isArray(warehouse.data.materialCategoryCodes)?warehouse.data.materialCategoryCodes.map(str):[];
        if(categoryCode&&!categories.includes(categoryCode))throw new HttpError(400,'Warehouse is not configured for this material category.');
        const locs=Array.isArray(warehouse.data.storageLocations)?warehouse.data.storageLocations.filter(isObj):[];
        const selected=restrictionCodesOf(ctx.body.restrictionCodes);
        const master=await warehouseRestrictionMaster();
        const clusters=clusterDocs.filter(x=>/^CL-\d{4}$/.test(x.id)).map(x=>{
            const d=x.data;
            const loc=locs.find(l=>str(l.code)===str(d.locationCode));
            const codes=restrictionCodesOf(d.restrictionCodes,str(d.restrictionCode)||str(loc?.restrictionCode));
            const subcodes=Array.isArray(d.subcategories)?d.subcategories.filter(isObj).map(y=>str(y.code)):[str(d.materialSubcategoryCode)];
            const mappedSubcategories=Array.isArray(d.subcategories)?d.subcategories.filter(isObj):[];
            const existingCategory=str(d.materialCategoryCode)||str(mappedSubcategories[0]?.categoryCode);
            const compatibleCategory=(!categoryCode||!str(loc?.materialCategoryCode)||str(loc?.materialCategoryCode)===categoryCode)&&
                (!categoryCode||!existingCategory||existingCategory===categoryCode)&&
                mappedSubcategories.every(sc=>!str(sc.categoryCode)||str(sc.categoryCode)===categoryCode);
            const compatibleSubcategory=!!subcategoryCode&&subcodes.includes(subcategoryCode);
            const compatibleRestrictions=selected.every(code=>codes.includes(code));
            const restrictionIssue=locationBlock(codes,master,'cluster '+x.id);
            const segregatedSubcategory= !compatibleSubcategory&&codes.some(code=>SEGREGATED_RESTRICTIONS.has(code));
            const adoptable=!!loc&&loc.active!==false&&compatibleCategory&&!!subcategoryCode&&
                !restrictionIssue&&!segregatedSubcategory&&!!subcodes.length;
            const reason=!loc||loc.active===false?'Storage location inactive':
                !compatibleCategory?'Different material category':
                restrictionIssue?'Cluster restrictions need attention':
                segregatedSubcategory?'Segregated cluster: a different subcategory cannot be added':
                !compatibleSubcategory?'Different material subcategory — can be added':
                !compatibleRestrictions?'Not all selected restrictions are allowed':'';
            return {code:x.id,name:str(d.name)||x.id,locationCode:str(d.locationCode),
                locationName:str(loc?.name)||'',subcategoryCodes:subcodes,
                restrictionCodes:codes,restrictionLabels:codes.map(code=>master.find(m=>m.code===code)?.label||code),
                storageTypeCode:str(d.storageTypeCode),compatible:!reason,reason,adoptable,
                requiresSubcategoryExtension:adoptable&&!compatibleSubcategory};
        }).sort((a,b)=>Number(b.compatible)-Number(a.compatible)||a.code.localeCompare(b.code));
        return {clusters,warehouseConfigured:true};
    })],
    'POST /api/org/procurement/materials/similar': [orgRoute('org.procurement.materials.similar', null, async ctx => {
        requireModule(ctx,'materials');
        const q=isObj(ctx.body.material)?ctx.body.material:{};
        const docs=await listDocs('organizations/'+ctx.orgId+'/materials');
        const norm=(v:unknown)=>str(v).trim().toLowerCase().replace(/[^a-z0-9]+/g,'');
        const qa=isObj(q.attributes)?q.attributes:{};
        const keys=Object.keys(qa).filter(k=>str(qa[k]).trim());
        const weights=[['categoryCode',10],['subcategoryCode',15],['familyCode',20],['materialCode',25]] as const;
        const scored=docs.filter(d=>d.id!==str(ctx.body.excludeId)&&!(str(d.data.status).toLowerCase()==='draft'&&str(d.data.createdBy)===ctx.uid&&str(d.data.materialCode)===str(q.materialCode)&&str(d.data.name).trim().toLowerCase()===str(q.name).trim().toLowerCase())&&!['deleted','cancelled','rejected'].includes(str(d.data.status).toLowerCase())).map(d=>{
            const matched=weights.map(([k,w])=>({field:k,match:!!norm(q[k])&&norm(q[k])===norm(d.data[k]),weight:w}));
            const attrs=isObj(d.data.attributes)?d.data.attributes:{};
            const attrMatches=keys.filter(k=>norm(qa[k])===norm(attrs[k])).length;
            const attrScore=keys.length?attrMatches/keys.length*25:0;
            const nameMatch=norm(q.name)===norm(d.data.name)&&!!norm(q.name);
            const partKey=str(q.supplyType)==='OEM'?'oemPartNumber':str(q.supplyType)==='OCM'?'ocmPartNumber':str(q.supplyType)==='PROPRIETARY_SUPPLIER'?'proprietaryPartNumber':'generalPartNumber';
            const partMatch=!!norm(q[partKey])&&norm(q[partKey])===norm(d.data[partKey]);
            const score=Math.round(Math.min(100,matched.reduce((s,x)=>s+(x.match?x.weight:0),0)+attrScore+(nameMatch?5:0)));
            return {id:d.id,name:str(d.data.name),shortText:str(d.data.shortText),warehouseId:str(d.data.warehouseId),status:str(d.data.status),score,matchedFields:matched.filter(x=>x.match).map(x=>x.field),attributeMatches:attrMatches,attributeTotal:keys.length,partMatch};
        }).sort((x,y)=>y.score-x.score||Number(y.partMatch)-Number(x.partMatch)||x.name.localeCompare(y.name));
        return {items:scored.filter(x=>x.score>85).slice(0,20),hardDuplicates:scored.filter(x=>x.score>90&&x.partMatch),totalCompared:scored.length};
    })],
    'POST /api/org/procurement/workflows/inbox': [orgRoute('org.procurement.workflows.inbox',null,async ctx=>{
        const root='organizations/'+ctx.orgId;
        const registry=await listDocs(root+'/workflow_registry');
        const user=await getDoc('users/'+ctx.uid);
        const assignments=Array.isArray(user?.data.assignments)?user.data.assignments.filter(isObj):[];
        const roleCodes=new Set([ctx.role,...assignments.flatMap(x=>[str(x.positionCode),str(x.roleCode)])]);
        const items:Obj[]=[];
        for(const source of [
            {type:'creation',path:root+'/materials',label:'Material creation'},
            {type:'extension',path:root+'/material_extensions',label:'Material extension'},
        ]){
            for(const d of await listDocs(source.path)){
                if(str(d.data.status)!=='pending_approval')continue;
                const workflow=materialWorkflowSnapshot(d.data);
                const owner=str(d.data.submittedBy||d.data.createdBy);
                const self=owner===ctx.uid;
                const assigned=workflow?await materialApproverCanAct(ctx,d.data,workflow):materialTestOverride(ctx);
                if(!self&&!assigned)continue;
                const creator=await getDoc('users/'+owner);
                const creatorName=[str(creator?.data.firstName),str(creator?.data.lastName)]
                    .filter(Boolean).join(' ')||str(creator?.data.email)||owner;
                items.push({id:d.id,type:source.type,label:workflow?.name||source.label,
                    name:str(d.data.name||d.data.materialName||d.data.shortText),status:str(d.data.status),
                    approvalLevel:Number(d.data.approvalLevel)||1,
                    workflowStage:workflow?materialStageLabel(d.data,workflow):materialTestOverride(ctx)?'Test recovery · approve or reject':'Workflow snapshot missing · administrator review required',
                    submittedAt:str(d.data.submittedAt||d.data.createdAt),owner,creatorName,
                    creatorEmail:str(creator?.data.email),isMine:self,assigned,
                    canApprove:assigned&&(!self||(ctx.testMode===true&&ctx.role==='org_super_admin')),
                    testOverride:ctx.testMode===true&&ctx.role==='org_super_admin',
                    conflict:self&&assigned&&!materialTestOverride(ctx),configurationOnly:!workflow&&!materialTestOverride(ctx),
                    sourceId:str(d.data.sourceId),warehouseId:str(d.data.warehouseId)});
            }
        }
        const stockFlow=registry.find(x=>x.id==='INV-003'&&x.data.enabled===true);const stockSteps=Array.isArray(stockFlow?.data.steps)?stockFlow.data.steps:[];for(const req of await listDocs(root+'/material_isolation_requests')){const d=req.data;if(!['pending_approval','approved_pending_posting'].includes(str(d.status)))continue;const reconcile=str(d.status)==='approved_pending_posting';const owner=str(d.createdBy),level=Number(d.approvalLevel)||1,step=stockSteps[level-1];const assigned=isObj(step)&&(str(step.mode)==='user'&&str(step.uid)===ctx.uid||str(step.mode)==='role'&&roleCodes.has(str(step.role)));const self=owner===ctx.uid;if(!self&&!assigned&&!(reconcile&&(ctx.role==='org_super_admin'||str(d.approvedBy)===ctx.uid)))continue;const creator=await getDoc('users/'+owner);items.push({id:req.id,type:'stock_adjustment',label:'Stock adjustment',name:str(d.materialNumber)+' · '+str(d.reason)+' · '+str(d.quantity),approvalLevel:level,submittedAt:str(d.createdAt),owner,creatorName:[str(creator?.data.firstName),str(creator?.data.lastName)].filter(Boolean).join(' ')||str(creator?.data.email)||owner,creatorEmail:str(creator?.data.email),isMine:self,canApprove:reconcile?(ctx.role==='org_super_admin'||str(d.approvedBy)===ctx.uid)&&d.moveToBin!==true:assigned&&(!self||ctx.role==='org_super_admin'),conflict:!reconcile&&assigned&&self&&ctx.role!=='org_super_admin',configurationOnly:!stockFlow,needsReconciliation:reconcile,sourceId:str(d.materialId),warehouseId:str(d.warehouseId)});}for(const req of await listDocs(root+'/workflow_requests')){const d=req.data;if(str(d.status)!=='pending_approval')continue;const code=str(d.workflowCode),config=registry.find(x=>x.id===code&&x.data.enabled===true);const steps=Array.isArray(config?.data.steps)?config.data.steps:[];const level=Number(d.approvalLevel)||1,step=steps[level-1],owner=str(d.createdBy||d.submittedBy);const assigned=isObj(step)&&(str(step.mode)==='user'&&str(step.uid)===ctx.uid||str(step.mode)==='role'&&roleCodes.has(str(step.role)));const self=owner===ctx.uid;if(!self&&!assigned)continue;const creator=await getDoc('users/'+owner);items.push({id:req.id,type:'generic_workflow',label:str(config?.data.name||d.transactionName||code),name:str(d.description||d.name||d.reference||code),approvalLevel:level,submittedAt:str(d.submittedAt||d.createdAt),owner,creatorName:[str(creator?.data.firstName),str(creator?.data.lastName)].filter(Boolean).join(' ')||str(creator?.data.email)||owner,creatorEmail:str(creator?.data.email),isMine:self,canApprove:false,conflict:assigned&&self&&ctx.role!=='org_super_admin',configurationOnly:true,sourceId:str(d.sourceId||d.reference),warehouseId:str(d.warehouseId)});}return {items:items.sort((x,y)=>str(y.submittedAt).localeCompare(str(x.submittedAt))),uid:ctx.uid,warning:ctx.testMode===true&&ctx.role==='org_super_admin'?'Development test mode: authorized super-admin workflow bypasses are audited.':'Requester self-approval is prohibited. Assign a different approver or a valid alternate before the request can progress.'};})],
    'POST /api/org/procurement/workflows/registry': [orgRoute('org.procurement.workflows.registry', null, async ctx => {const admin=ctx.role==='org_super_admin'||hasPerm(ctx.permissions,'ADM.workflows');if(!admin)throw new HttpError(403,'Workflow administration permission required.');const path='organizations/'+ctx.orgId+'/workflow_registry';const existing=await listDocs(path);if(!existing.length){const templates=[{"code":"ORG-001","module":"ORG","name":"Tenant registration","transactionKey":"ORG.tenant_registration","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-002","module":"ORG","name":"Organization onboarding","transactionKey":"ORG.organization_onboarding","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-003","module":"ORG","name":"User invitation","transactionKey":"ORG.user_invitation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-004","module":"ORG","name":"User activation","transactionKey":"ORG.user_activation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-005","module":"ORG","name":"Role assignment","transactionKey":"ORG.role_assignment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-006","module":"ORG","name":"Permission escalation","transactionKey":"ORG.permission_escalation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-007","module":"ORG","name":"Delegation","transactionKey":"ORG.delegation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-008","module":"ORG","name":"Organization structure change","transactionKey":"ORG.organization_structure_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-009","module":"ORG","name":"Position change","transactionKey":"ORG.position_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-010","module":"ORG","name":"Cost center change","transactionKey":"ORG.cost_center_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-011","module":"ORG","name":"Module activation","transactionKey":"ORG.module_activation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-012","module":"ORG","name":"Organization suspension","transactionKey":"ORG.organization_suspension","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-001","module":"HR","name":"Employee recruitment","transactionKey":"HR.employee_recruitment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-002","module":"HR","name":"Employment offer","transactionKey":"HR.employment_offer","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-003","module":"HR","name":"Contract renewal","transactionKey":"HR.contract_renewal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-004","module":"HR","name":"Probation confirmation","transactionKey":"HR.probation_confirmation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-005","module":"HR","name":"Employee transfer","transactionKey":"HR.employee_transfer","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-006","module":"HR","name":"Promotion","transactionKey":"HR.promotion","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-007","module":"HR","name":"Salary adjustment","transactionKey":"HR.salary_adjustment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-008","module":"HR","name":"Overtime","transactionKey":"HR.overtime","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-009","module":"HR","name":"Leave","transactionKey":"HR.leave","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-010","module":"HR","name":"Training request","transactionKey":"HR.training_request","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-011","module":"HR","name":"Travel authorization","transactionKey":"HR.travel_authorization","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-012","module":"HR","name":"Expense claim","transactionKey":"HR.expense_claim","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-013","module":"HR","name":"Disciplinary action","transactionKey":"HR.disciplinary_action","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-014","module":"HR","name":"Separation","transactionKey":"HR.separation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-001","module":"PRC","name":"Material master creation","transactionKey":"PRC.material_master_creation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-002","module":"PRC","name":"Material warehouse extension","transactionKey":"PRC.material_warehouse_extension","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-003","module":"PRC","name":"Material master change","transactionKey":"PRC.material_master_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-004","module":"PRC","name":"Service master creation","transactionKey":"PRC.service_master_creation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-005","module":"PRC","name":"Supplier registration","transactionKey":"PRC.supplier_registration","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-006","module":"PRC","name":"Supplier change","transactionKey":"PRC.supplier_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-007","module":"PRC","name":"Supplier suspension","transactionKey":"PRC.supplier_suspension","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-008","module":"PRC","name":"Purchase requisition","transactionKey":"PRC.purchase_requisition","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-009","module":"PRC","name":"Purchase order","transactionKey":"PRC.purchase_order","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-010","module":"PRC","name":"Purchase order amendment","transactionKey":"PRC.purchase_order_amendment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-011","module":"PRC","name":"Single-source procurement","transactionKey":"PRC.single_source_procurement","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-012","module":"PRC","name":"Emergency procurement","transactionKey":"PRC.emergency_procurement","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-013","module":"PRC","name":"Contract award","transactionKey":"PRC.contract_award","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-014","module":"PRC","name":"Contract variation","transactionKey":"PRC.contract_variation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-015","module":"PRC","name":"Supplier invoice exception","transactionKey":"PRC.supplier_invoice_exception","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-016","module":"PRC","name":"Goods return","transactionKey":"PRC.goods_return","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-001","module":"INV","name":"Warehouse setup change","transactionKey":"INV.warehouse_setup_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-002","module":"INV","name":"Storage category removal","transactionKey":"INV.storage_category_removal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-003","module":"INV","name":"Stock adjustment","transactionKey":"INV.stock_adjustment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-004","module":"INV","name":"Stock transfer","transactionKey":"INV.stock_transfer","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-005","module":"INV","name":"Stock issue","transactionKey":"INV.stock_issue","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-006","module":"INV","name":"Stock return","transactionKey":"INV.stock_return","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-007","module":"INV","name":"Stock write-off","transactionKey":"INV.stock_write_off","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-008","module":"INV","name":"Stock disposal","transactionKey":"INV.stock_disposal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-009","module":"INV","name":"Stock count variance","transactionKey":"INV.stock_count_variance","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-010","module":"INV","name":"Inventory revaluation","transactionKey":"INV.inventory_revaluation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-011","module":"INV","name":"Stock reservation override","transactionKey":"INV.stock_reservation_override","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-012","module":"INV","name":"Obsolete stock disposal","transactionKey":"INV.obsolete_stock_disposal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-001","module":"MNT","name":"Maintenance work request","transactionKey":"MNT.maintenance_work_request","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-002","module":"MNT","name":"Maintenance work order","transactionKey":"MNT.maintenance_work_order","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-003","module":"MNT","name":"Emergency work order","transactionKey":"MNT.emergency_work_order","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-004","module":"MNT","name":"Preventive maintenance plan","transactionKey":"MNT.preventive_maintenance_plan","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-005","module":"MNT","name":"Maintenance schedule change","transactionKey":"MNT.maintenance_schedule_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-006","module":"MNT","name":"Maintenance deferral","transactionKey":"MNT.maintenance_deferral","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-007","module":"MNT","name":"Maintenance shutdown","transactionKey":"MNT.maintenance_shutdown","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-008","module":"MNT","name":"Major overhaul","transactionKey":"MNT.major_overhaul","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-009","module":"MNT","name":"Maintenance contractor engagement","transactionKey":"MNT.maintenance_contractor_engagement","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-010","module":"MNT","name":"RCA report","transactionKey":"MNT.rca_report","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-011","module":"MNT","name":"Corrective action closure","transactionKey":"MNT.corrective_action_closure","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-012","module":"MNT","name":"Maintenance strategy change","transactionKey":"MNT.maintenance_strategy_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-013","module":"MNT","name":"Equipment modification","transactionKey":"MNT.equipment_modification","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-014","module":"MNT","name":"Technical change control","transactionKey":"MNT.technical_change_control","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-015","module":"MNT","name":"Safety-critical maintenance override","transactionKey":"MNT.safety_critical_maintenance_override","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-001","module":"AST","name":"Asset acquisition","transactionKey":"AST.asset_acquisition","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-002","module":"AST","name":"Asset capitalization","transactionKey":"AST.asset_capitalization","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-003","module":"AST","name":"Asset transfer","transactionKey":"AST.asset_transfer","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-004","module":"AST","name":"Asset relocation","transactionKey":"AST.asset_relocation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-005","module":"AST","name":"Asset impairment","transactionKey":"AST.asset_impairment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-006","module":"AST","name":"Asset disposal","transactionKey":"AST.asset_disposal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-007","module":"AST","name":"Asset write-off","transactionKey":"AST.asset_write_off","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-008","module":"AST","name":"Asset commissioning","transactionKey":"AST.asset_commissioning","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-009","module":"AST","name":"Asset decommissioning","transactionKey":"AST.asset_decommissioning","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-010","module":"AST","name":"Asset lifecycle plan","transactionKey":"AST.asset_lifecycle_plan","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-001","module":"FIN","name":"General ledger journal","transactionKey":"FIN.general_ledger_journal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-002","module":"FIN","name":"Journal reversal","transactionKey":"FIN.journal_reversal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-003","module":"FIN","name":"Budget creation","transactionKey":"FIN.budget_creation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-004","module":"FIN","name":"Budget revision","transactionKey":"FIN.budget_revision","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-005","module":"FIN","name":"Budget transfer","transactionKey":"FIN.budget_transfer","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-006","module":"FIN","name":"Payment request","transactionKey":"FIN.payment_request","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-007","module":"FIN","name":"Payment release","transactionKey":"FIN.payment_release","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-008","module":"FIN","name":"Vendor payment","transactionKey":"FIN.vendor_payment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-009","module":"FIN","name":"Credit note","transactionKey":"FIN.credit_note","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-010","module":"FIN","name":"Debit note","transactionKey":"FIN.debit_note","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-011","module":"FIN","name":"Bank reconciliation exception","transactionKey":"FIN.bank_reconciliation_exception","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-012","module":"FIN","name":"Financial period close","transactionKey":"FIN.financial_period_close","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-013","module":"FIN","name":"Tax adjustment","transactionKey":"FIN.tax_adjustment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-014","module":"FIN","name":"Fixed asset depreciation override","transactionKey":"FIN.fixed_asset_depreciation_override","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-001","module":"OPS","name":"Production plan","transactionKey":"OPS.production_plan","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-002","module":"OPS","name":"Production schedule change","transactionKey":"OPS.production_schedule_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-003","module":"OPS","name":"Batch release","transactionKey":"OPS.batch_release","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-004","module":"OPS","name":"Quality deviation","transactionKey":"OPS.quality_deviation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-005","module":"OPS","name":"Product hold","transactionKey":"OPS.product_hold","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-006","module":"OPS","name":"Product release","transactionKey":"OPS.product_release","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-007","module":"OPS","name":"Nonconformance disposition","transactionKey":"OPS.nonconformance_disposition","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-008","module":"OPS","name":"Rework","transactionKey":"OPS.rework","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-009","module":"OPS","name":"Scrap","transactionKey":"OPS.scrap","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-010","module":"OPS","name":"Process parameter change","transactionKey":"OPS.process_parameter_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-011","module":"OPS","name":"Engineering change","transactionKey":"OPS.engineering_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-012","module":"OPS","name":"Operational deviation","transactionKey":"OPS.operational_deviation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-001","module":"SHEQ","name":"Incident report","transactionKey":"SHEQ.incident_report","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-002","module":"SHEQ","name":"Incident investigation","transactionKey":"SHEQ.incident_investigation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-003","module":"SHEQ","name":"Risk assessment","transactionKey":"SHEQ.risk_assessment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-004","module":"SHEQ","name":"Permit to work","transactionKey":"SHEQ.permit_to_work","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-005","module":"SHEQ","name":"Safety deviation","transactionKey":"SHEQ.safety_deviation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-006","module":"SHEQ","name":"Environmental incident","transactionKey":"SHEQ.environmental_incident","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-007","module":"SHEQ","name":"Waste disposal","transactionKey":"SHEQ.waste_disposal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-008","module":"SHEQ","name":"Regulatory submission","transactionKey":"SHEQ.regulatory_submission","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-009","module":"SHEQ","name":"Audit finding closure","transactionKey":"SHEQ.audit_finding_closure","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-010","module":"SHEQ","name":"CAPA closure","transactionKey":"SHEQ.capa_closure","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-011","module":"SHEQ","name":"Policy exception","transactionKey":"SHEQ.policy_exception","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-001","module":"IT","name":"System access request","transactionKey":"IT.system_access_request","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-002","module":"IT","name":"Privileged access","transactionKey":"IT.privileged_access","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-003","module":"IT","name":"Integration activation","transactionKey":"IT.integration_activation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-004","module":"IT","name":"Data import","transactionKey":"IT.data_import","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-005","module":"IT","name":"Bulk data deletion","transactionKey":"IT.bulk_data_deletion","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-006","module":"IT","name":"Data correction","transactionKey":"IT.data_correction","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-007","module":"IT","name":"System configuration change","transactionKey":"IT.system_configuration_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-008","module":"IT","name":"Security exception","transactionKey":"IT.security_exception","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-009","module":"IT","name":"Backup restore","transactionKey":"IT.backup_restore","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-010","module":"IT","name":"Data export","transactionKey":"IT.data_export","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1}];for(const t of templates)await writeDoc(path+'/'+t.code,{...t,createdAt:nowIso(),updatedAt:nowIso(),updatedBy:ctx.uid});return {items:templates};}const templates=[{"code":"ORG-001","module":"ORG","name":"Tenant registration","transactionKey":"ORG.tenant_registration","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-002","module":"ORG","name":"Organization onboarding","transactionKey":"ORG.organization_onboarding","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-003","module":"ORG","name":"User invitation","transactionKey":"ORG.user_invitation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-004","module":"ORG","name":"User activation","transactionKey":"ORG.user_activation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-005","module":"ORG","name":"Role assignment","transactionKey":"ORG.role_assignment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-006","module":"ORG","name":"Permission escalation","transactionKey":"ORG.permission_escalation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-007","module":"ORG","name":"Delegation","transactionKey":"ORG.delegation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-008","module":"ORG","name":"Organization structure change","transactionKey":"ORG.organization_structure_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-009","module":"ORG","name":"Position change","transactionKey":"ORG.position_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-010","module":"ORG","name":"Cost center change","transactionKey":"ORG.cost_center_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-011","module":"ORG","name":"Module activation","transactionKey":"ORG.module_activation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"ORG-012","module":"ORG","name":"Organization suspension","transactionKey":"ORG.organization_suspension","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-001","module":"HR","name":"Employee recruitment","transactionKey":"HR.employee_recruitment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-002","module":"HR","name":"Employment offer","transactionKey":"HR.employment_offer","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-003","module":"HR","name":"Contract renewal","transactionKey":"HR.contract_renewal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-004","module":"HR","name":"Probation confirmation","transactionKey":"HR.probation_confirmation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-005","module":"HR","name":"Employee transfer","transactionKey":"HR.employee_transfer","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-006","module":"HR","name":"Promotion","transactionKey":"HR.promotion","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-007","module":"HR","name":"Salary adjustment","transactionKey":"HR.salary_adjustment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-008","module":"HR","name":"Overtime","transactionKey":"HR.overtime","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-009","module":"HR","name":"Leave","transactionKey":"HR.leave","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-010","module":"HR","name":"Training request","transactionKey":"HR.training_request","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-011","module":"HR","name":"Travel authorization","transactionKey":"HR.travel_authorization","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-012","module":"HR","name":"Expense claim","transactionKey":"HR.expense_claim","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-013","module":"HR","name":"Disciplinary action","transactionKey":"HR.disciplinary_action","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"HR-014","module":"HR","name":"Separation","transactionKey":"HR.separation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-001","module":"PRC","name":"Material master creation","transactionKey":"PRC.material_master_creation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-002","module":"PRC","name":"Material warehouse extension","transactionKey":"PRC.material_warehouse_extension","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-003","module":"PRC","name":"Material master change","transactionKey":"PRC.material_master_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-004","module":"PRC","name":"Service master creation","transactionKey":"PRC.service_master_creation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-005","module":"PRC","name":"Supplier registration","transactionKey":"PRC.supplier_registration","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-006","module":"PRC","name":"Supplier change","transactionKey":"PRC.supplier_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-007","module":"PRC","name":"Supplier suspension","transactionKey":"PRC.supplier_suspension","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-008","module":"PRC","name":"Purchase requisition","transactionKey":"PRC.purchase_requisition","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-009","module":"PRC","name":"Purchase order","transactionKey":"PRC.purchase_order","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-010","module":"PRC","name":"Purchase order amendment","transactionKey":"PRC.purchase_order_amendment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-011","module":"PRC","name":"Single-source procurement","transactionKey":"PRC.single_source_procurement","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-012","module":"PRC","name":"Emergency procurement","transactionKey":"PRC.emergency_procurement","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-013","module":"PRC","name":"Contract award","transactionKey":"PRC.contract_award","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-014","module":"PRC","name":"Contract variation","transactionKey":"PRC.contract_variation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-015","module":"PRC","name":"Supplier invoice exception","transactionKey":"PRC.supplier_invoice_exception","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"PRC-016","module":"PRC","name":"Goods return","transactionKey":"PRC.goods_return","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-001","module":"INV","name":"Warehouse setup change","transactionKey":"INV.warehouse_setup_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-002","module":"INV","name":"Storage category removal","transactionKey":"INV.storage_category_removal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-003","module":"INV","name":"Stock adjustment","transactionKey":"INV.stock_adjustment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-004","module":"INV","name":"Stock transfer","transactionKey":"INV.stock_transfer","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-005","module":"INV","name":"Stock issue","transactionKey":"INV.stock_issue","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-006","module":"INV","name":"Stock return","transactionKey":"INV.stock_return","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-007","module":"INV","name":"Stock write-off","transactionKey":"INV.stock_write_off","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-008","module":"INV","name":"Stock disposal","transactionKey":"INV.stock_disposal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-009","module":"INV","name":"Stock count variance","transactionKey":"INV.stock_count_variance","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-010","module":"INV","name":"Inventory revaluation","transactionKey":"INV.inventory_revaluation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-011","module":"INV","name":"Stock reservation override","transactionKey":"INV.stock_reservation_override","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"INV-012","module":"INV","name":"Obsolete stock disposal","transactionKey":"INV.obsolete_stock_disposal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-001","module":"MNT","name":"Maintenance work request","transactionKey":"MNT.maintenance_work_request","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-002","module":"MNT","name":"Maintenance work order","transactionKey":"MNT.maintenance_work_order","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-003","module":"MNT","name":"Emergency work order","transactionKey":"MNT.emergency_work_order","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-004","module":"MNT","name":"Preventive maintenance plan","transactionKey":"MNT.preventive_maintenance_plan","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-005","module":"MNT","name":"Maintenance schedule change","transactionKey":"MNT.maintenance_schedule_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-006","module":"MNT","name":"Maintenance deferral","transactionKey":"MNT.maintenance_deferral","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-007","module":"MNT","name":"Maintenance shutdown","transactionKey":"MNT.maintenance_shutdown","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-008","module":"MNT","name":"Major overhaul","transactionKey":"MNT.major_overhaul","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-009","module":"MNT","name":"Maintenance contractor engagement","transactionKey":"MNT.maintenance_contractor_engagement","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-010","module":"MNT","name":"RCA report","transactionKey":"MNT.rca_report","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-011","module":"MNT","name":"Corrective action closure","transactionKey":"MNT.corrective_action_closure","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-012","module":"MNT","name":"Maintenance strategy change","transactionKey":"MNT.maintenance_strategy_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-013","module":"MNT","name":"Equipment modification","transactionKey":"MNT.equipment_modification","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-014","module":"MNT","name":"Technical change control","transactionKey":"MNT.technical_change_control","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"MNT-015","module":"MNT","name":"Safety-critical maintenance override","transactionKey":"MNT.safety_critical_maintenance_override","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-001","module":"AST","name":"Asset acquisition","transactionKey":"AST.asset_acquisition","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-002","module":"AST","name":"Asset capitalization","transactionKey":"AST.asset_capitalization","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-003","module":"AST","name":"Asset transfer","transactionKey":"AST.asset_transfer","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-004","module":"AST","name":"Asset relocation","transactionKey":"AST.asset_relocation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-005","module":"AST","name":"Asset impairment","transactionKey":"AST.asset_impairment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-006","module":"AST","name":"Asset disposal","transactionKey":"AST.asset_disposal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-007","module":"AST","name":"Asset write-off","transactionKey":"AST.asset_write_off","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-008","module":"AST","name":"Asset commissioning","transactionKey":"AST.asset_commissioning","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-009","module":"AST","name":"Asset decommissioning","transactionKey":"AST.asset_decommissioning","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"AST-010","module":"AST","name":"Asset lifecycle plan","transactionKey":"AST.asset_lifecycle_plan","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-001","module":"FIN","name":"General ledger journal","transactionKey":"FIN.general_ledger_journal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-002","module":"FIN","name":"Journal reversal","transactionKey":"FIN.journal_reversal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-003","module":"FIN","name":"Budget creation","transactionKey":"FIN.budget_creation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-004","module":"FIN","name":"Budget revision","transactionKey":"FIN.budget_revision","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-005","module":"FIN","name":"Budget transfer","transactionKey":"FIN.budget_transfer","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-006","module":"FIN","name":"Payment request","transactionKey":"FIN.payment_request","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-007","module":"FIN","name":"Payment release","transactionKey":"FIN.payment_release","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-008","module":"FIN","name":"Vendor payment","transactionKey":"FIN.vendor_payment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-009","module":"FIN","name":"Credit note","transactionKey":"FIN.credit_note","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-010","module":"FIN","name":"Debit note","transactionKey":"FIN.debit_note","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-011","module":"FIN","name":"Bank reconciliation exception","transactionKey":"FIN.bank_reconciliation_exception","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-012","module":"FIN","name":"Financial period close","transactionKey":"FIN.financial_period_close","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-013","module":"FIN","name":"Tax adjustment","transactionKey":"FIN.tax_adjustment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"FIN-014","module":"FIN","name":"Fixed asset depreciation override","transactionKey":"FIN.fixed_asset_depreciation_override","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-001","module":"OPS","name":"Production plan","transactionKey":"OPS.production_plan","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-002","module":"OPS","name":"Production schedule change","transactionKey":"OPS.production_schedule_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-003","module":"OPS","name":"Batch release","transactionKey":"OPS.batch_release","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-004","module":"OPS","name":"Quality deviation","transactionKey":"OPS.quality_deviation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-005","module":"OPS","name":"Product hold","transactionKey":"OPS.product_hold","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-006","module":"OPS","name":"Product release","transactionKey":"OPS.product_release","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-007","module":"OPS","name":"Nonconformance disposition","transactionKey":"OPS.nonconformance_disposition","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-008","module":"OPS","name":"Rework","transactionKey":"OPS.rework","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-009","module":"OPS","name":"Scrap","transactionKey":"OPS.scrap","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-010","module":"OPS","name":"Process parameter change","transactionKey":"OPS.process_parameter_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-011","module":"OPS","name":"Engineering change","transactionKey":"OPS.engineering_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"OPS-012","module":"OPS","name":"Operational deviation","transactionKey":"OPS.operational_deviation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-001","module":"SHEQ","name":"Incident report","transactionKey":"SHEQ.incident_report","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-002","module":"SHEQ","name":"Incident investigation","transactionKey":"SHEQ.incident_investigation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-003","module":"SHEQ","name":"Risk assessment","transactionKey":"SHEQ.risk_assessment","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-004","module":"SHEQ","name":"Permit to work","transactionKey":"SHEQ.permit_to_work","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-005","module":"SHEQ","name":"Safety deviation","transactionKey":"SHEQ.safety_deviation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-006","module":"SHEQ","name":"Environmental incident","transactionKey":"SHEQ.environmental_incident","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-007","module":"SHEQ","name":"Waste disposal","transactionKey":"SHEQ.waste_disposal","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-008","module":"SHEQ","name":"Regulatory submission","transactionKey":"SHEQ.regulatory_submission","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-009","module":"SHEQ","name":"Audit finding closure","transactionKey":"SHEQ.audit_finding_closure","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-010","module":"SHEQ","name":"CAPA closure","transactionKey":"SHEQ.capa_closure","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"SHEQ-011","module":"SHEQ","name":"Policy exception","transactionKey":"SHEQ.policy_exception","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-001","module":"IT","name":"System access request","transactionKey":"IT.system_access_request","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-002","module":"IT","name":"Privileged access","transactionKey":"IT.privileged_access","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-003","module":"IT","name":"Integration activation","transactionKey":"IT.integration_activation","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-004","module":"IT","name":"Data import","transactionKey":"IT.data_import","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-005","module":"IT","name":"Bulk data deletion","transactionKey":"IT.bulk_data_deletion","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-006","module":"IT","name":"Data correction","transactionKey":"IT.data_correction","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-007","module":"IT","name":"System configuration change","transactionKey":"IT.system_configuration_change","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-008","module":"IT","name":"Security exception","transactionKey":"IT.security_exception","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-009","module":"IT","name":"Backup restore","transactionKey":"IT.backup_restore","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1},{"code":"IT-010","module":"IT","name":"Data export","transactionKey":"IT.data_export","enabled":false,"approvalMode":"sequential","approvalRule":"all","steps":[{"mode":"role","role":"","managerLevel":1}],"version":1}];const found=new Set(existing.map(x=>x.id));const missing=templates.filter(x=>!found.has(x.code));for(const t of missing)await writeDoc(path+'/'+t.code,{...t,createdAt:nowIso(),updatedAt:nowIso(),updatedBy:ctx.uid});return {items:[...existing.map(x=>({id:x.id,...x.data})),...missing]};})],
    'POST /api/org/procurement/workflows/save': [orgRoute('org.procurement.workflows.save', null, async ctx => {if(ctx.role!=='org_super_admin'&&!hasPerm(ctx.permissions,'ADM.workflows'))throw new HttpError(403,'Workflow administration permission required.');const code=str(ctx.body.code);if(!/^[A-Z]{2,5}-[0-9]{3}$/.test(code))throw new HttpError(400,'Invalid workflow code.');const path='organizations/'+ctx.orgId+'/workflow_registry/'+code;const current=await getDoc(path);if(!current)throw new HttpError(404,'Workflow not found.');const steps=Array.isArray(ctx.body.steps)?ctx.body.steps:[];if(steps.length<1||steps.length>20||steps.some(x=>!isObj(x)||!['role','manager','user'].includes(str(x.mode))||(str(x.mode)==='role'&&!str(x.role))||(str(x.mode)==='user'&&!str(x.uid))||(str(x.mode)==='manager'&&(!Number.isInteger(Number(x.managerLevel))||Number(x.managerLevel)<1||Number(x.managerLevel)>20))||
        (str(x.action)&&!['review','approve'].includes(str(x.action)))))throw new HttpError(400,'Configure between 1 and 20 valid approval steps.');const approvalMode=str(ctx.body.approvalMode),approvalRule=str(ctx.body.approvalRule);if(!['sequential','parallel'].includes(approvalMode)||!['all','any'].includes(approvalRule))throw new HttpError(400,'Invalid execution or decision rule.');if(['PRC-001','PRC-002'].includes(code)){
    const actions=steps.map((x,i)=>str(x.action)||(i===steps.length-1?'approve':'review'));
    if(!actions.includes('approve'))
        throw new HttpError(400,'Material workflow must include an approval action.');
    if(approvalMode==='sequential'&&actions[actions.length-1]!=='approve')
        throw new HttpError(400,'The final sequential material workflow stage must approve the request.');
    if(approvalMode==='sequential'&&approvalRule==='any')
        throw new HttpError(400,'A sequential material workflow requires every configured stage. Choose All approvers required, or use parallel execution with Any.');
}
// Every assignee must exist now: a named user active in this organization, a position of this organization.
{const [positions,users]=await Promise.all([listDocs('organizations/'+ctx.orgId+'/positions'),(await import('./org')).orgUsers(ctx.orgId)]);
const positionCodes=new Set(positions.flatMap(x=>[x.id,str(x.data.code)]).filter(Boolean));
const activeUsers=new Set(users.filter(u=>str(u.data.status)!=='disabled').map(u=>u.id));
const named=new Set<string>();
for(const [i,raw] of steps.entries()){const x=raw as Obj;
    if(str(x.mode)==='role'&&!positionCodes.has(str(x.role))&&str(x.role)!=='org_super_admin')throw new HttpError(400,'Step '+(i+1)+': position '+str(x.role)+' does not exist in this organization.');
    if(str(x.mode)==='user'){if(!activeUsers.has(str(x.uid)))throw new HttpError(400,'Step '+(i+1)+': the named user is not an active user of this organization.');
        if(named.has(str(x.uid)))throw new HttpError(400,'Step '+(i+1)+': the same person cannot hold two steps of one workflow.');named.add(str(x.uid));}
}}
const changeReason=str(ctx.body.changeReason).trim();if(changeReason.length<10||changeReason.length>500)throw new HttpError(400,'Give the reason for this workflow change (10 to 500 characters).');
const enabled=ctx.body.enabled===true;const terminate=ctx.body.terminateActive===true;const reason=str(ctx.body.terminationReason).trim();const confirmation=str(ctx.body.terminationConfirmation).trim().replace(/\s+/g,' ').toUpperCase();const currentVersion=Number(current.data.version||1);if(Number(ctx.body.expectedVersion)!==currentVersion)throw new HttpError(409,'Workflow has changed. Reload before saving.');const root='organizations/'+ctx.orgId;const affectedCollections=str(current.data.name)==='Material master creation'?[root+'/materials']:str(current.data.name)==='Material warehouse extension'?[root+'/material_extensions']:[];const active=[] as Array<{path:string;data:Obj;id:string}>;for(const col of affectedCollections){for(const item of await listDocs(col)){if(str(item.data.status)==='pending_approval')active.push({path:col+'/'+item.id,data:item.data,id:item.id});}}if(terminate){if(confirmation!=='TERMINATE ACTIVE WORKFLOWS'||reason.length<20)throw new HttpError(400,'HIGH RISK: Type TERMINATE ACTIVE WORKFLOWS and provide a reason of at least 20 characters.');if(active.length>200)throw new HttpError(409,'More than 200 active requests; use a controlled migration.');}if(terminate&&active.length){await audit([{category:'security',action:'HIGH_RISK_WORKFLOW_TERMINATION_INITIATED',actor:ctx.actor,meta:ctx.meta,orgId:ctx.orgId,target:{label:code},details:JSON.stringify({severity:'HIGH',reason,oldVersion:currentVersion,newVersion:currentVersion+1,affected:active.map(x=>x.id)})}]);for(const item of active){const history=Array.isArray(item.data.approvalHistory)?item.data.approvalHistory:[];await writeDoc(item.path,{...item.data,status:'workflow_terminated',workflowTermination:{reason,by:ctx.uid,at:nowIso(),workflowCode:code,oldVersion:currentVersion,newVersion:currentVersion+1},approvalHistory:[...history,{action:'terminated',reason,by:ctx.uid,at:nowIso(),risk:'HIGH'}]});}}await writeDoc(path,{...current.data,steps:steps.map((x,i)=>({mode:str(x.mode),role:str(x.role),uid:str(x.uid),
        managerLevel:Number(x.managerLevel)||1,
        action:str(x.action)==='review'?'review':str(x.action)==='approve'?'approve':i===steps.length-1?'approve':'review'})),approvalMode,approvalRule,enabled,version:Number(current.data.version||0)+1,updatedAt:nowIso(),updatedBy:ctx.uid,changeReason});
await writeDoc(path+'/versions/'+currentVersion,{...current.data,supersededAt:nowIso(),supersededBy:ctx.uid,changeReason},{exists:false}).catch(()=>false);
await audit([{category:terminate?'security':'data',action:terminate?'HIGH_RISK_WORKFLOW_REPLACED':'workflow.configure',actor:ctx.actor,meta:ctx.meta,orgId:ctx.orgId,target:{label:code},details:('Version '+(currentVersion+1)+'; enabled: '+enabled+'; '+approvalMode+'/'+approvalRule+'; stages: '+steps.map((x,i)=>(i+1)+'.'+str((x as Obj).action||'')+':'+str((x as Obj).mode)+'='+(str((x as Obj).role)||str((x as Obj).uid)||'L'+str((x as Obj).managerLevel))).join(', ')+'; was: '+(Array.isArray(current.data.steps)?current.data.steps.length:0)+' stages, '+(current.data.enabled===true?'enabled':'disabled')+'; terminated: '+(terminate?active.length:0)+'; reason: '+changeReason+(terminate?' / termination: '+reason:'')).slice(0,1500)}]);return {ok:true,terminated:terminate?active.length:0};})],
    'POST /api/org/procurement/materials/autosave': [orgRoute('org.procurement.materials.autosave', null, async ctx => {
        requireModule(ctx,'materials');
        const data=isObj(ctx.body.data)?ctx.body.data:{};
        const suppliedId=str(ctx.body.id);
        if(suppliedId&&!validMaterialRequestId(suppliedId))
            throw new HttpError(400,'Invalid material draft request identifier.');
        let id=suppliedId;
        const path=id?'organizations/'+ctx.orgId+'/materials/'+id:'';
        const existing=id?await getDoc(path):null;
        if(existing){
            if(!materialApprovalNotStarted(existing.data))
                throw new HttpError(409,'Approval has already started. Material cannot be edited or deleted as a draft.');
            if(!materialDraftCan(existing.data,ctx.uid,ctx.permissions,'edit',ctx.role==='org_super_admin'))
                throw new HttpError(403,'You are not designated to edit this material draft.');
        }else if(ctx.role!=='org_super_admin'&&!['PRC.create','PRC.materials.manage','PRC.admin'].some(p=>hasPerm(ctx.permissions,p)))
            throw new HttpError(403,'Material creation permission required.');
        const allowed=['name','shortText','categoryCode','subcategoryCode','familyCode','materialCode','attributes','supplyType','vendorId','partyEntryMode','partyName','oemPartNumber','ocmPartNumber','generalPartNumber','proprietaryPartNumber','model','versionNumber','materialClassification','warehouseRestriction','warehouseRestrictionCodes','clusterCode','warehouseId','costCenterId','assetId','assemblyId','uom','assemblyIds'];
        const patch:Record<string,unknown>={};
        for(const key of allowed)if(key in data)patch[key]=data[key];
        if('attributes' in patch&&!isObj(patch.attributes))throw new HttpError(400,'Invalid attributes.');
        if('assemblyIds' in patch&&(!Array.isArray(patch.assemblyIds)||patch.assemblyIds.length>100))throw new HttpError(400,'Invalid assemblies.');
        if(str(patch.shortText).length>120||str(patch.name).length>160)throw new HttpError(400,'Text too long.');
        if(str(patch.proprietaryPartNumber).length>160)throw new HttpError(400,'Proprietary part number must be 160 characters or fewer.');
        const stamp=nowIso();
        const next=await synchronizeMaterialCluster(ctx,materialSourcingPolicy({
            ...existing?.data??{},...patch,status:'draft',
            createdBy:existing?.data.createdBy??ctx.uid,createdAt:existing?.data.createdAt??stamp,
            makerUids:materialMakerIds({...existing?.data??{},createdBy:existing?.data.createdBy??ctx.uid,updatedBy:ctx.uid}),
            updatedBy:ctx.uid,updatedAt:stamp,
        }));
        if(!id){
            id=await createNumberedMaterialRequest({
                orgId:ctx.orgId,kind:'NWREQ',collection:'materials',actorUid:ctx.uid,data:next,
            });
        }else if(!await writeDoc(path,next,existing?{updateTime:existing.updateTime}:{exists:false})){
            throw new HttpError(409,'Material draft changed during editing. Reload before saving.');
        }
        await audited(ctx,existing?'procurement.material.draft_autosave':'procurement.material.draft_create',
            'Material '+id,{fields:Object.keys(patch),createdBy:str(next.createdBy),editedBy:ctx.uid,
                delegated:!!existing&&str(existing.data.createdBy)!==ctx.uid});
        return {ok:true,id};
    })],
    'POST /api/org/procurement/materials/extension': [orgRoute('org.procurement.materials.extension',null,async ctx=>
        requestMaterialExtension(ctx,{sourceId:str(ctx.body.sourceId),warehouseId:str(ctx.body.warehouseId),justification:str(ctx.body.justification)}))],
    // Material numbers that do not conform: approved materials without a stores number, or showing a request or
    // master number in its place. Anyone who can see the Materials Master sees the count; synchronising is controlled.
    'POST /api/org/procurement/materials/numbers/check': [orgRoute('org.procurement.materials.numbers.check','PRC.view',async ctx=>{
        requireModule(ctx,'materials');
        const docs=await listDocs('organizations/'+ctx.orgId+'/materials');
        const items=docs.filter(d=>['approved','active','disabled'].includes(str(d.data.status))&&
            (!conformingStoresNumber(d.data.materialNumber)||!/^MSTD_\d{9}$/.test(str(d.data.masterDataId))))
            .map(d=>({id:d.id,name:str(d.data.name),materialNumber:str(d.data.materialNumber),masterDataId:str(d.data.masterDataId),
                problem:!str(d.data.materialNumber)?'No stores material number':!conformingStoresNumber(d.data.materialNumber)?'Request or master number used as the stores number':'No master data number'}));
        return {count:items.length,items:items.slice(0,500),canSync:materialNumberSyncAllowed(ctx)};
    })],
    'POST /api/org/procurement/materials/numbers/sync': [orgRoute('org.procurement.materials.numbers.sync','PRC.view',async ctx=>{
        requireModule(ctx,'materials');
        if(!materialNumberSyncAllowed(ctx))throw new HttpError(403,'Synchronising material numbers needs the Materials Master administration right (PRC.materials.manage).');
        if(str(ctx.body.confirm)!=='SYNCHRONISE')throw new HttpError(400,'Type SYNCHRONISE to confirm.');
        const root='organizations/'+ctx.orgId;
        const [docs,catalogue]=await Promise.all([listDocs(root+'/materials'),load('materials')]);
        const targets=docs.filter(d=>['approved','active','disabled'].includes(str(d.data.status))&&
            (!conformingStoresNumber(d.data.materialNumber)||!/^MSTD_\d{9}$/.test(str(d.data.masterDataId))||!str(d.data.requestId)));
        const done:Array<{materialId:string;from:string;materialNumber:string;masterDataId:string}>=[];const failed:Array<{materialId:string;reason:string}>=[];
        for(const t of targets.slice(0,200)){
            try{
                const plan=storesNumberPlan(t.data,catalogue.items.get(str(t.data.materialCode)) as Obj|undefined);
                const r=await synchroniseMaterialIdentity({orgId:ctx.orgId,materialId:t.id,plan,actorUid:ctx.uid});
                if(r)done.push(r);
            }catch(e){failed.push({materialId:t.id,reason:e instanceof Error?e.message:String(e)});}
        }
        // Live copies follow the new number; posted journals and documents keep the number they were posted under,
        // which stays searchable as an alias of the material.
        const changed=new Map(done.filter(x=>x.from!==x.materialNumber).map(x=>[x.materialId,x]));
        if(changed.size){
            const [occupancy,stock,extensions]=await Promise.all([listDocs(root+'/warehouse_bin_occupancy'),listDocs(root+'/fin_stock'),listDocs(root+'/material_extensions')]);
            for(const [collection,list] of [['warehouse_bin_occupancy',occupancy],['fin_stock',stock]] as const)for(const d of list){
                const c=changed.get(str(d.data.materialId));
                if(c&&str(d.data.materialNumber)!==c.materialNumber)await writeDoc(root+'/'+collection+'/'+d.id,{...d.data,materialNumber:c.materialNumber},{updateTime:d.updateTime}).catch(()=>false);
            }
            for(const d of extensions){
                const c=changed.get(str(d.data.sourceId));
                if(c)await writeDoc(root+'/material_extensions/'+d.id,{...d.data,materialNumber:c.materialNumber,sourceMasterDataId:c.masterDataId},{updateTime:d.updateTime}).catch(()=>false);
            }
        }
        await audited(ctx,'procurement.material.numbers.sync','Material numbers synchronised',
            {checked:targets.length,synchronised:done.length,failed:failed.length,changes:done.slice(0,100).map(x=>x.materialId+': '+(x.from||'none')+' → '+x.materialNumber+' / '+x.masterDataId)});
        return {ok:true,synchronised:done,failed,remaining:Math.max(0,targets.length-200)};
    })],
    // The requester corrects a returned extension and sends it again, or withdraws it.
    'POST /api/org/procurement/materials/extension/resubmit': [orgRoute('org.procurement.materials.extension.resubmit','PRC.view',async ctx=>{
        requireModule(ctx,'materials');
        const id=str(ctx.body.id),action=str(ctx.body.action)||'resubmit';
        if(!/^EXREQ_\d{9}$/.test(id))throw new HttpError(400,'Invalid extension request number.');
        if(!['resubmit','withdraw'].includes(action))throw new HttpError(400,'Choose resubmit or withdraw.');
        const path='organizations/'+ctx.orgId+'/material_extensions/'+id;
        const doc=await getDoc(path);
        if(!doc)throw new HttpError(404,'Extension request not found.');
        const d=doc.data;
        if(str(d.status)!=='returned')throw new HttpError(409,'Only a returned extension request can be resubmitted or withdrawn.');
        if(str(d.createdBy)!==ctx.uid&&ctx.role!=='org_super_admin')throw new HttpError(403,'Only the requester can resubmit or withdraw this extension request.');
        const note=str(ctx.body.note).trim();
        if(note.length<10||note.length>600)throw new HttpError(400,'Explain what changed or why it is withdrawn (10 to 600 characters).');
        const at=nowIso();
        if(action==='withdraw'){
            if(!await writeDoc(path,{...d,status:'cancelled',cancelledAt:at,cancelledBy:ctx.uid,cancelReason:note,workflowStage:'Withdrawn by the requester'},{updateTime:doc.updateTime}))
                throw new HttpError(409,'The request changed. Reload and try again.');
            await audited(ctx,'procurement.material_extension.withdraw','Material extension '+id,{note:note.slice(0,300)});
            return {ok:true,status:'cancelled'};
        }
        const source=await getDoc('organizations/'+ctx.orgId+'/materials/'+str(d.sourceId));
        if(!source||!['approved','active'].includes(str(source.data.status)))throw new HttpError(409,'The source material is no longer approved.');
        const workflow=await configuredMaterialWorkflow(ctx.orgId,'PRC-002');
        const next={...d,status:'pending_approval',approvalLevel:1,approvalHistory:[],workflowSnapshot:workflow,workflowCode:workflow.code,workflowVersion:workflow.version,
            workflowStage:materialStageLabel({approvalLevel:1,approvalHistory:[]},workflow),submittedAt:at,submittedBy:ctx.uid,resubmitNote:note,
            materialNumber:str(source.data.materialNumber),sourceMasterDataId:str(source.data.masterDataId)};
        if(!await writeDoc(path,next,{updateTime:doc.updateTime}))throw new HttpError(409,'The request changed. Reload and try again.');
        await audited(ctx,'procurement.material_extension.resubmit','Material extension '+id,{workflowCode:workflow.code,workflowVersion:workflow.version,note:note.slice(0,300)});
        return {ok:true,status:'pending_approval'};
    })],
    'POST /api/org/procurement/materials/extensions': [orgRoute('org.procurement.materials.extensions',null,async ctx=>{
        requireModule(ctx,'materials');
        const docs=await listDocs('organizations/'+ctx.orgId+'/material_extensions');
        const items=await Promise.all(docs.map(async d=>{
            const workflow=materialWorkflowSnapshot(d.data);
            return {id:d.id,...d.data,
                workflowStage:workflow?materialStageLabel(d.data,workflow):materialTestOverride(ctx)?'Test recovery · approve or reject':'Workflow snapshot missing · administrator review required',
                canApprove:str(d.data.status)==='pending_approval'&&
                    (materialTestOverride(ctx)||!!workflow&&await materialApproverCanAct(ctx,d.data,workflow)),
            };
        }));
        return {items};
    })],
    // Approvals dashboard for new materials and warehouse extensions. Materials Master administrators, workflow
    // administrators and auditors see everyone; other people see only requests they raised or decided.
    // PRC-001 (new material) and PRC-002 (warehouse extension): each level, what it does and who currently holds it.
    'POST /api/org/procurement/materials/workflow/overview': [orgRoute('org.procurement.materials.workflow.overview','PRC.view',async ctx=>{
        requireModule(ctx,'materials');
        const root='organizations/'+ctx.orgId;
        const {orgUsers}=await import('./org');
        const [registry,positions,users]=await Promise.all([Promise.all(['PRC-001','PRC-002'].map(c=>getDoc(root+'/workflow_registry/'+c))),listDocs(root+'/positions'),orgUsers(ctx.orgId)]);
        const nameOf=(u:{id:string;data:Obj})=>[str(u.data.firstName),str(u.data.lastName)].filter(Boolean).join(' ')||str(u.data.email)||u.id;
        const positionTitle=new Map(positions.flatMap(p=>[[p.id,str(p.data.title)||str(p.data.name)||p.id],[str(p.data.code),str(p.data.title)||str(p.data.name)||str(p.data.code)]]));
        const holders=(code:string)=>users.filter(u=>str(u.data.status)!=='disabled'&&(Array.isArray(u.data.assignments)?u.data.assignments:[]).some(a=>isObj(a)&&(str(a.positionCode)===code||str(a.roleCode)===code))).map(nameOf);
        const workflows=registry.map((d,i)=>{
            const code=i===0?'PRC-001':'PRC-002';
            const steps=Array.isArray(d?.data.steps)?d!.data.steps.filter(isObj):[];
            return {code,name:str(d?.data.name)||(i===0?'Material master creation':'Material warehouse extension'),configured:!!d,enabled:d?.data.enabled===true,
                version:Number(d?.data.version)||0,updatedAt:str(d?.data.updatedAt),changeReason:str(d?.data.changeReason),
                approvalMode:str(d?.data.approvalMode)||'sequential',approvalRule:str(d?.data.approvalRule)||'all',
                levels:steps.map((x,j)=>{const mode=str(x.mode);const action=str(x.action)||(j===steps.length-1?'approve':'review');
                    const people=mode==='user'?users.filter(u=>u.id===str(x.uid)).map(nameOf):mode==='role'?holders(str(x.role)):[];
                    return {level:j+1,action,mode,assignee:mode==='user'?(people[0]||'User no longer active'):mode==='role'?(positionTitle.get(str(x.role))||str(x.role))+' ('+str(x.role)+')':'Reporting manager, '+(Number(x.managerLevel)||1)+' level'+((Number(x.managerLevel)||1)>1?'s':'')+' above the requester',
                        people,gap:mode==='role'&&!people.length?'Nobody holds this position, so requests will wait here.':mode==='user'&&!people.length?'The named user is not active.':''};})};
        });
        return {workflows,canConfigure:ctx.role==='org_super_admin'||hasPerm(ctx.permissions,'ADM.workflows')};
    })],
    'POST /api/org/procurement/materials/approvals/analytics': [orgRoute('org.procurement.materials.approvals.analytics','PRC.view',async ctx=>{
        requireModule(ctx,'materials');
        const from=str(ctx.body.from),to=str(ctx.body.to);
        if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to)throw new HttpError(400,'Choose a valid date range.');
        if((Date.parse(to)-Date.parse(from))/864e5>731)throw new HttpError(400,'Choose a range of two years or less.');
        const everyone=ctx.role==='org_super_admin'||['PRC.materials.manage','PRC.admin','ADM.workflows','ADM.audit'].some(p=>hasPerm(ctx.permissions,p));
        const root='organizations/'+ctx.orgId;
        const {orgUsers}=await import('./org');
        const [materials,extensions,users,warehouses]=await Promise.all([listDocs(root+'/materials'),listDocs(root+'/material_extensions'),orgUsers(ctx.orgId),listDocs(root+'/warehouses')]);
        const names=new Map(users.map(u=>[u.id,[str(u.data.firstName),str(u.data.lastName)].filter(Boolean).join(' ')||str(u.data.email)||u.id]));
        const {materialApprovalAnalytics}=await import('./materialApprovalAnalytics');
        const result=materialApprovalAnalytics({materials,extensions,names,from,to,now:nowIso(),...(everyone?{}:{onlyUid:ctx.uid})});
        const whNames=Object.fromEntries(warehouses.map(w=>[w.id,str(w.data.name)||str(w.data.code)||w.id]));
        await audited(ctx,'procurement.material.approvals.analytics','Material approvals dashboard',{from,to,scope:everyone?'organization':'own'});
        return {...result,scope:everyone?'organization':'own',warehouseNames:whNames};
    })],
    'POST /api/org/procurement/materials/dashboard': [orgRoute('org.procurement.materials.dashboard',null,async ctx=>{
        requireModule(ctx,'materials');
        const result=await materialMasterDashboard(ctx,str(ctx.body.id),
            code=>catalogItemSpec('materials',code));
        const m=result.material;
        const workflow=str(m.status)==='pending_approval'?
            materialWorkflowSnapshot((await getDoc('organizations/'+ctx.orgId+'/materials/'+m.id))?.data||{}):null;
        const elevated=ctx.role==='org_super_admin';
        const lifecycle=elevated||['PRC.materials.manage','PRC.admin'].some(p=>hasPerm(ctx.permissions,p));
        const canExtend=elevated||['PRC.create','PRC.materials.manage','PRC.admin'].some(p=>hasPerm(ctx.permissions,p));
        const record=(await getDoc('organizations/'+ctx.orgId+'/materials/'+m.id))!.data;
        const extensionDocs=await listDocs('organizations/'+ctx.orgId+'/material_extensions');
        const extensionsById=new Map(extensionDocs.filter(x=>str(x.data.sourceId)===m.id).map(x=>[x.id,x.data]));
        const warehouseRows=await Promise.all(result.warehouses.map(async w=>{
            const extension=w.relation==='Extended'?extensionsById.get(w.requestId):null;
            const snapshot=extension?materialWorkflowSnapshot(extension):null;
            return {...w,canApprove:!!extension&&str(extension.status)==='pending_approval'&&
                (materialTestOverride(ctx)||!!snapshot&&await materialApproverCanAct(ctx,extension,snapshot))};
        }));
        const workflowData=materialWorkflowSnapshot(record);
        const {orgUsers}=await import('./org');
        const [people,positionDocs]=await Promise.all([orgUsers(ctx.orgId),listDocs('organizations/'+ctx.orgId+'/positions')]);
        const personName=new Map(people.map(u=>[u.id,[str(u.data.firstName),str(u.data.lastName)].filter(Boolean).join(' ')||str(u.data.email)||u.id]));
        const positionName=new Map(positionDocs.flatMap(p=>[[p.id,str(p.data.title)||p.id],[str(p.data.code),str(p.data.title)||str(p.data.code)]]));
        const who=(uid:string)=>personName.get(uid)||(uid?'Former user':'');
        const requestApprovals={
            requestId:m.id,masterDataId:str(record.masterDataId),
            code:workflowData?.code||'',
            name:workflowData?.name||'',
            approvalMode:workflowData?.approvalMode||'',
            approvalRule:workflowData?.approvalRule||'',
            steps:(workflowData?.steps||[]).map((step,i)=>({
                number:i+1,action:step.action,mode:step.mode,
                assignee:step.mode==='role'?(positionName.get(step.role)||step.role)+' ('+step.role+')':step.mode==='user'?who(step.uid):'Reporting manager, level '+step.managerLevel,
                decisions:(Array.isArray(record.approvalHistory)?record.approvalHistory:[])
                    .filter(isObj).filter(x=>Number(x.stepIndex)===i)
                    .map(x=>({decision:str(x.decision),by:who(str(x.by)),at:str(x.at),comment:str(x.comment)})),
            })),
            extensions:warehouseRows.filter(x=>x.relation==='Extended').map(w=>{
                const ex=extensionsById.get(w.requestId);
                const flow=ex?materialWorkflowSnapshot(ex):null;
                return {requestId:w.requestId,warehouseId:w.warehouseId,
                    warehouseName:w.warehouseName,status:w.status,canApprove:w.canApprove,
                    workflowCode:flow?.code||'',
                    workflowStage:str(ex?.status)==='returned'?'Returned for correction':ex&&flow?materialStageLabel(ex,flow):w.status,
                    justification:str(ex?.justification),returnReason:str(ex?.returnReason),requestedBy:who(str(ex?.createdBy)),
                    canResubmit:str(ex?.status)==='returned'&&(str(ex?.createdBy)===ctx.uid||ctx.role==='org_super_admin'),
                    decisions:(Array.isArray(ex?.approvalHistory)?ex.approvalHistory:[])
                        .filter(isObj).map(x=>({decision:str(x.decision),by:who(str(x.by)),at:str(x.at),
                            comment:str(x.comment),action:str(x.action),stepIndex:Number(x.stepIndex)||0})),
                };
            }),
        };
        return {...result,history:result.history.map(h=>({...h,by:personName.get(h.by)||h.by})),approvals:requestApprovals,warehouses:warehouseRows.map(w=>({...w,requestedBy:personName.get(w.requestedBy)||w.requestedBy})),material:{...m,
            createdByName:who(str(m.createdBy)),
            testOverride:ctx.testMode===true&&ctx.role==='org_super_admin',
            canEdit:materialDraftCan(record,ctx.uid,ctx.permissions,'edit',elevated),
            canDelete:materialDraftCan(record,ctx.uid,ctx.permissions,'delete',elevated),
            canSubmit:materialDraftCan(record,ctx.uid,ctx.permissions,'submit',elevated),
            canApprove:str(record.status)==='pending_approval'&&
                (materialTestOverride(ctx)||!!workflow&&await materialApproverCanAct(ctx,record,workflow)),
            canExtend:canExtend&&['approved','active'].includes(str(m.status)),
            canLifecycle:lifecycle,
        }};
    })],
    'POST /api/org/procurement/materials/list': [orgRoute('org.procurement.materials.list',null,async ctx=>{
        requireModule(ctx,'materials');
        const docs=await listDocs('organizations/'+ctx.orgId+'/materials');
        const items=await Promise.all(docs.filter(d=>str(d.data.status)!=='deleted').map(async d=>{
            const workflow=materialWorkflowSnapshot(d.data);
            const pending=str(d.data.status)==='pending_approval';
            const elevated=ctx.role==='org_super_admin';
            return {id:d.id,...d.data,workflowStage:pending?
                (workflow?materialStageLabel(d.data,workflow):materialTestOverride(ctx)?'Test recovery · approve or reject':'Workflow snapshot missing · administrator review required'):
                str(d.data.status)==='approved'||str(d.data.status)==='active'?'Approved':d.data.returned===true&&str(d.data.status)==='draft'?'Returned for correction':str(d.data.status).replaceAll('_',' '),
                canEdit:materialDraftCan(d.data,ctx.uid,ctx.permissions,'edit',elevated),
                canDelete:materialDraftCan(d.data,ctx.uid,ctx.permissions,'delete',elevated),
                canSubmit:materialDraftCan(d.data,ctx.uid,ctx.permissions,'submit',elevated),
                canApprove:pending&&(materialTestOverride(ctx)||!!workflow&&await materialApproverCanAct(ctx,d.data,workflow))};
        }));
        // A draft is private to its creator and to people designated to manage drafts; nobody else receives it.
        const visible=items.filter(x=>str((x as Obj).status)!=='draft'||str((x as Obj).createdBy)===ctx.uid||x.canEdit||x.canDelete||x.canSubmit);
        return {items:visible.sort((a,b)=>str((b as Obj).createdAt).localeCompare(str((a as Obj).createdAt))),
            testOverride:ctx.testMode===true&&ctx.role==='org_super_admin',
            isApprover:items.some(x=>x.canApprove),currentUserId:ctx.uid,
            canCreate:ctx.role==='org_super_admin'||['PRC.create','PRC.materials.manage','PRC.admin'].some(p=>hasPerm(ctx.permissions,p)),
            canExtend:ctx.role==='org_super_admin'||['PRC.create','PRC.materials.manage','PRC.admin'].some(p=>hasPerm(ctx.permissions,p))};
    })],
    'POST /api/org/procurement/materials/create': [orgRoute('org.procurement.materials.create', null, async ctx => {
        return createMaterialDraft(ctx);
    })],
    'POST /api/org/procurement/materials/update': [orgRoute('org.procurement.materials.update', null, async ctx => {
        requireModule(ctx,'materials');
        const id=str(ctx.body.id);
        if(!validMaterialRequestId(id))throw new HttpError(400,'Invalid material identifier.');
        const path='organizations/'+ctx.orgId+'/materials/'+id;
        const doc=await getDoc(path);
        if(!doc)throw new HttpError(404,'Material not found.');
        if(!materialApprovalNotStarted(doc.data))
            throw new HttpError(409,'Approval has already started. Draft editing is locked.');
        if(!materialDraftCan(doc.data,ctx.uid,ctx.permissions,'edit',ctx.role==='org_super_admin'))
            throw new HttpError(403,'You are not designated to edit this draft.');
        const data=isObj(ctx.body.data)?ctx.body.data:{};
        const allowed=['name','categoryCode','subcategoryCode','familyCode','materialCode','attributes','shortText','supplyType','vendorId','partyEntryMode','partyName','oemPartNumber','ocmPartNumber','generalPartNumber','proprietaryPartNumber','model','versionNumber','materialClassification','warehouseRestriction','warehouseRestrictionCodes','clusterCode','warehouseId','costCenterId','assetId','assemblyId','uom','assemblyIds'];
        const patch:Record<string,unknown>={};
        for(const k of allowed)if(k in data)patch[k]=data[k];
        if('shortText' in patch&&(typeof patch.shortText!=='string'||patch.shortText.length>120))
            throw new HttpError(400,'Short text must be at most 120 characters.');
        if(str(patch.proprietaryPartNumber).length>160)throw new HttpError(400,'Proprietary part number must be 160 characters or fewer.');
        const next=await synchronizeMaterialCluster(ctx,materialSourcingPolicy({
            ...doc.data,...patch,updatedAt:nowIso(),updatedBy:ctx.uid,
            makerUids:materialMakerIds({...doc.data,updatedBy:ctx.uid}),
        }));
        if(!await writeDoc(path,next,{updateTime:doc.updateTime}))
            throw new HttpError(409,'Draft changed during editing. Reload before saving.');
        await audited(ctx,'procurement.material.draft_update','Material draft '+id,
            {fields:Object.keys(patch),createdBy:str(doc.data.createdBy),editedBy:ctx.uid,
                delegated:str(doc.data.createdBy)!==ctx.uid});
        return {ok:true};
    })],
    'POST /api/org/procurement/materials/lifecycle': [orgRoute('org.procurement.materials.lifecycle', null, async ctx => {
        requireModule(ctx,'materials');
        if(ctx.role!=='org_super_admin'&&!hasPerm(ctx.permissions,'PRC.materials.manage')&&!hasPerm(ctx.permissions,'PRC.admin'))throw new HttpError(403,'Material lifecycle management permission required.');
        const id=str(ctx.body.id),action=str(ctx.body.action);
        const root='organizations/'+ctx.orgId, path=root+'/materials/'+id;
        const doc=await getDoc(path);if(!doc)throw new HttpError(404,'Material not found.');
        const d=doc.data;const status=str(d.status);
        if(!['approved','active','disabled'].includes(status))throw new HttpError(409,'Only approved materials can be managed here.');
        if(action==='disable'){await writeDoc(path,{...d,status:'disabled',disabledAt:nowIso(),disabledBy:ctx.uid});await audit([{category:'data',action:'org.material.disable',actor:ctx.actor,meta:ctx.meta,orgId:ctx.orgId,target:{label:id},details:'Disabled material'}]);return {ok:true};}
        if(action==='delete'){
            if(status==='active'||str(d.pushedAt))throw new HttpError(409,'Material already pushed to a warehouse cannot be deleted. Disable it instead.');
            await writeDoc(path,{...d,status:'deleted',deletedAt:nowIso(),deletedBy:ctx.uid});
            await audit([{category:'data',action:'org.material.delete.approved',actor:ctx.actor,meta:ctx.meta,orgId:ctx.orgId,target:{label:id},details:'Soft deleted approved material'}]);
            return {ok:true};
        }
        throw new HttpError(400,'Unknown lifecycle action.');
    })],
    'POST /api/org/procurement/materials/delete': [orgRoute('org.procurement.materials.delete', null, async ctx => {
        requireModule(ctx,'materials');
        const id=str(ctx.body.id);
        if(!validMaterialRequestId(id))throw new HttpError(400,'Invalid material identifier.');
        const path='organizations/'+ctx.orgId+'/materials/'+id;
        const doc=await getDoc(path);
        if(!doc)throw new HttpError(404,'Material not found.');
        if(!materialApprovalNotStarted(doc.data))
            throw new HttpError(409,'Approval has already started. Only unsubmitted drafts can be deleted.');
        if(!materialDraftCan(doc.data,ctx.uid,ctx.permissions,'delete',ctx.role==='org_super_admin'))
            throw new HttpError(403,'You are not designated to delete this material draft.');
        // Soft-delete preserves the original record, all makers and the immutable activity audit.
        if(!await writeDoc(path,{...doc.data,status:'deleted',deletedAt:nowIso(),
            deletedBy:ctx.uid,deleteReason:str(ctx.body.reason)}, {updateTime:doc.updateTime}))
            throw new HttpError(409,'Draft changed during deletion. Reload before trying again.');
        await audited(ctx,'procurement.material.draft_delete','Material draft '+id,
            {name:str(doc.data.name),createdBy:str(doc.data.createdBy),deletedBy:ctx.uid,
                delegated:str(doc.data.createdBy)!==ctx.uid});
        return {ok:true};
    })],
    'POST /api/org/procurement/materials/submit': [orgRoute('org.procurement.materials.submit', null, async ctx => submitMaterialDraft(ctx,str(ctx.body.id)))],
    'POST /api/org/procurement/materials/approve': [orgRoute('org.procurement.materials.approve',null,
        async ctx=>makeMaterialDecision(ctx,'creation'))],
    'POST /api/org/procurement/materials/extension/approve': [orgRoute('org.procurement.materials.extension.approve',null,
        async ctx=>makeMaterialDecision(ctx,'extension'))],
};

