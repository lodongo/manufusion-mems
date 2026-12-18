// The asset dictionary (taxonomy, attributes, profiles and asset classes) read from the active verified release of
// the Asset Engineering Library. This replaced the separately uploaded V3 catalogue: there is one reference only.
// Releases are immutable, so the loaded dictionary is cached per release id; a new release is picked up on next read.
import {isObj,str,type Obj} from './core';
import {activeEngineeringRelease,readReleaseHeader,readReleasePart} from './assetEngineeringLibrary';
import {PART} from './assetEngineeringExtension';
import {approvedClassLinks,withApprovedLink} from './classAssetLinkStore';

export interface LibraryDictionary {
    vid: string;
    version: string;
    releaseId: string;
    header: Obj;
    attributes: Map<string, Obj>;
    domains: Obj[];
    profiles: Map<string, Obj>;
    groups: Obj[];
    categories: Obj[];
    subcategories: Obj[];
    classes: Map<string, Obj>;
}

const rows = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const cache = new Map<string, Promise<LibraryDictionary>>();

async function load(releaseId: string): Promise<LibraryDictionary> {
    const header = await readReleaseHeader(releaseId);
    const taxonomy = await readReleasePart(releaseId, PART.taxonomy);
    const categories = (Array.isArray(header.classCategories) ? header.classCategories : []).map(str);
    const classes = new Map<string, Obj>();
    // Read in small batches to bound concurrent reads.
    for (let i = 0; i < categories.length; i += 12) {
        const parts = await Promise.all(categories.slice(i, i + 12).map((c) => readReleasePart(releaseId, PART.classes(c))));
        for (const part of parts) for (const c of rows(part as unknown)) classes.set(str(c.code), c);
    }
    const libraryVersion = str(header.libraryVersion);
    const taxonomyHeader = isObj(taxonomy.header) ? taxonomy.header : {};
    return {
        vid: releaseId,
        version: libraryVersion,
        releaseId,
        header: { ...taxonomyHeader, version: libraryVersion, libraryReleaseId: releaseId, source: 'Asset Engineering Library' },
        domains: rows(taxonomy.attributeDomains),
        attributes: new Map(rows(taxonomy.attributes).map((a) => [str(a.code), a])),
        profiles: new Map(rows(taxonomy.profiles).map((p) => [str(p.code), p])),
        groups: rows(taxonomy.groups),
        categories: rows(taxonomy.categories),
        subcategories: rows(taxonomy.subcategories),
        classes,
    };
}

async function release(releaseId: string): Promise<LibraryDictionary> {
    let hit = cache.get(releaseId);
    if (!hit) {
        if (cache.size > 2) cache.clear();
        hit = load(releaseId).catch((e) => {
            cache.delete(releaseId);
            throw e;
        });
        cache.set(releaseId, hit);
    }
    return hit;
}

const overlaid = new Map<string, LibraryDictionary>();

/** The active release dictionary with the class links approved in MEMS Admin applied. */
export async function libraryDictionary(): Promise<LibraryDictionary> {
    const releaseId = await activeEngineeringRelease();
    const [base, approved] = await Promise.all([release(releaseId), approvedClassLinks()]);
    if (!approved.links.size) return base;
    const key = releaseId + '|' + approved.version;
    const hit = overlaid.get(key);
    if (hit) return hit;
    const classes = new Map(base.classes);
    for (const code of approved.links.keys()) {
        const c = classes.get(code);
        if (c) classes.set(code, withApprovedLink(c, approved.links));
    }
    const d = { ...base, classes };
    if (overlaid.size > 4) overlaid.clear();
    overlaid.set(key, d);
    return d;
}

/** The release dictionary without approved overlays (the GitHub values), for review screens. */
export async function releaseDictionary(): Promise<LibraryDictionary> {
    return release(await activeEngineeringRelease());
}

/** Class-level maintenance defaults marker stored on assets: library-linked, review required, never executable. */
export function classMaintenanceDefaults(d: LibraryDictionary, classCode: string): Obj {
    const c = d.classes.get(classCode);
    if (!c) return {};
    return {
        source: 'ael',
        libraryVersion: d.version,
        releaseId: d.releaseId,
        classCode,
        engineeringAssetCode: str(c.engineeringAssetCode),
        assemblyCount: classAssemblyMappings(d, classCode).length,
        maintenanceMode: classMaintenanceMode(c),
        mode: 'library_candidate',
        executionAuthorized: false,
        reviewRequired: true,
    };
}

export type MaintenanceMode = 'assemblies' | 'whole_asset' | 'outside_engineering' | 'specialist_plan' | 'unassigned' | '';
/**
 * How a class is maintained: by mapped assemblies, as one whole asset, outside engineering maintenance (intangibles,
 * software, land, biological assets, with a recorded basis), or by a specialist plan per item. 'unassigned' cannot pass
 * the library build.
 */
export function classMaintenanceMode(c: Obj | undefined): MaintenanceMode {
    if (!c) return '';
    if (rows(c.assemblies).length) return 'assemblies';
    const scope = isObj(c.maintenanceScope) ? c.maintenanceScope : {};
    if (str(scope.wholeAssetMaintenanceTypeCode)) return 'whole_asset';
    if (str(scope.scope) === 'OUTSIDE_ENGINEERING_MAINTENANCE') return 'outside_engineering';
    if (str(scope.scope) === 'SPECIALIST_PLAN') return 'specialist_plan';
    return 'unassigned';
}

/** The recorded basis of a class without assemblies (empty for classes with assemblies or a whole-asset type). */
export function classScopeBasis(c: Obj | undefined): { basisCode: string; basisName: string; managedBy: string; reason: string } | null {
    const scope = isObj(c?.maintenanceScope) ? (c!.maintenanceScope as Obj) : {};
    return str(scope.basisCode) ? { basisCode: str(scope.basisCode), basisName: str(scope.basisName), managedBy: str(scope.managedBy), reason: str(scope.reason) } : null;
}

/**
 * A class maintained as one unit (for example tools, moulds and dies) has no assemblies; its activities are defined on
 * one whole-asset assembly type. It is presented as a single mapping so every consumer loads it the same way.
 */
export function wholeAssetMapping(c: Obj): Obj | null {
    const scope = isObj(c.maintenanceScope) ? c.maintenanceScope : {};
    const code = str(scope.wholeAssetMaintenanceTypeCode);
    if (!code || rows(c.assemblies).length) return null;
    return {
        code: str(c.code) + '-WHOLE',
        name: str(c.name) + ' (whole asset)',
        assemblyCode: code,
        technicalFamilyCode: 'TOOL',
        sequence: 1,
        quantity: 1,
        repeatable: false,
        required: true,
        applicability: 'Maintained as one unit: activities and tasks apply to the whole asset.',
        mappingBasis: str(scope.mappingBasis) || 'WHOLE_ASSET',
        wholeAsset: true,
        reviewRequired: true,
    };
}

/** Class assemblies (mappings) as the defaults panel lists them; a whole-asset class has exactly one. */
export function classAssemblyMappings(d: LibraryDictionary, classCode: string): Obj[] {
    const c = d.classes.get(classCode);
    const whole = c ? wholeAssetMapping(c) : null;
    return (whole ? [whole] : rows(c?.assemblies))
        .map((m): Obj => ({ ...m, assemblyTypeCode: str(m.assemblyCode), classCode }))
        .sort((a, b) => Number(a.sequence ?? 0) - Number(b.sequence ?? 0));
}
