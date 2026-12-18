// The asset dictionary (taxonomy, attributes, profiles and asset classes) read from the active verified release of
// the Asset Engineering Library. This replaced the separately uploaded V3 catalogue: there is one reference only.
// Releases are immutable, so the loaded dictionary is cached per release id; a new release is picked up on next read.
import {isObj,str,type Obj} from './core';
import {activeEngineeringRelease,readReleaseHeader,readReleasePart} from './assetEngineeringLibrary';
import {PART} from './assetEngineeringExtension';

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

export async function libraryDictionary(): Promise<LibraryDictionary> {
    const releaseId = await activeEngineeringRelease();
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
        assemblyCount: Array.isArray(c.assemblies) ? c.assemblies.length : 0,
        mode: 'library_candidate',
        executionAuthorized: false,
        reviewRequired: true,
    };
}

/** Class assemblies (mappings) as the defaults panel lists them. */
export function classAssemblyMappings(d: LibraryDictionary, classCode: string): Obj[] {
    const c = d.classes.get(classCode);
    return rows(c?.assemblies)
        .map((m): Obj => ({ ...m, assemblyTypeCode: str(m.assemblyCode), classCode }))
        .sort((a, b) => Number(a.sequence ?? 0) - Number(b.sequence ?? 0));
}
