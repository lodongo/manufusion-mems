import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { HttpError, getDoc, isObj, nowIso, str, type Doc } from './core';
import { KINDS, parseLibrary, type Entry, type Library } from '../src/shared/roleGuide';

// ---------------------------------------------------------------------------
// The library behind the guides of the universal roles (src/shared/roleGuide.ts says what is in it).
//
//   backend/roleCatalog/library/{kind}.txt       where it starts, in GitHub
//   hr_role_library/{kind}                       what everybody uses, one document for each kind
//
// The same rule as for roles and profiles: a GitHub release adds what is new and never overwrites a change of MEMS Admin.
// ---------------------------------------------------------------------------

export interface StoredEntry extends Entry { base: string; edited: boolean; offer: Entry | null }
export type StoredLibrary = Record<string, { doc: Doc | null; items: Record<string, StoredEntry> }>;
export const libraryPath = (kind: string) => `hr_role_library/${kind}`;
export const libraryText = (kind: string) => readFileSync(new URL(`./roleCatalog/library/${kind}.txt`, import.meta.url), 'utf8');
export const plainEntry = (e: Entry): Entry => ({ key: e.key, title: e.title, f: Object.fromEntries(Object.keys(e.f).sort().map((k) => [k, e.f[k]])) });
export const entryStamp = (e: Entry) => createHash('sha256').update(JSON.stringify(plainEntry(e))).digest('hex').slice(0, 12);

export function mergeLibrary(stored: Record<string, StoredEntry>, github: Record<string, Entry>): { items: Record<string, StoredEntry>; changed: number; offered: number } {
    const items = { ...stored }; let changed = 0, offered = 0;
    for (const [key, g] of Object.entries(github)) {
        const m = entryStamp(g), had = items[key]; if (had?.base === m) continue;
        if (!had || !had.edited || entryStamp(had) === m) { items[key] = { ...plainEntry(g), base: m, edited: false, offer: null }; changed++; } else { items[key] = { ...had, base: m, offer: plainEntry(g) }; offered++; }
    }
    return { items, changed, offered };
}
const unpack = (d: Doc | null): Record<string, StoredEntry> => { try { const x = JSON.parse(str(d?.data.entries) || '{}') as unknown; return isObj(x) ? (x as unknown as Record<string, StoredEntry>) : {}; } catch { throw new HttpError(500, 'The library of the role guides could not be read.'); } };
export const packLibrary = (items: Record<string, StoredEntry>) => ({ entries: JSON.stringify(items), count: Object.keys(items).length, updatedAt: nowIso() });
export async function storedLibrary(): Promise<StoredLibrary> {
    const kinds = Object.keys(KINDS), docs = await Promise.all(kinds.map((k) => getDoc(libraryPath(k)))); return Object.fromEntries(kinds.map((k, i) => [k, { doc: docs[i], items: unpack(docs[i]) }]));
}
/** What a release changes in the stored library, as writes for the same commit as its index. */
export async function libraryRelease(): Promise<{ changed: number; offered: number; writes: Array<{ path: string; data: Record<string, unknown>; precondition: { updateTime: string } | { exists: boolean } }> }> {
    const now = await storedLibrary(), writes = []; let changed = 0, offered = 0;
    for (const [k, s] of Object.entries(now)) {
        if (k === 'kpis' && s.doc?.data.githubMaster === true) {
            // An older server must never restore its bundled copy over a newer GitHub master.
            // A release reads the live master; a temporary GitHub failure leaves the database intact.
            const remote = await import('./hrKpiMaster').then((x) => x.githubKpis()).catch(() => null);
            if (!remote) continue;
            const pending = Object.entries(s.items).filter(([code, item]) => !remote.entries[code] || (item.edited && entryStamp(item) !== entryStamp(remote.entries[code]))).map(([code]) => code);
            const { storedKpis } = await import('./hrKpiMaster'), items = storedKpis(remote.entries, s.items, pending, true);
            if (JSON.stringify(items) !== JSON.stringify(s.items) || s.doc.data.githubSha !== remote.sha) {
                changed++; offered += pending.length;
                writes.push({ path: libraryPath(k), data: { ...packLibrary(items), githubMaster: true, githubSha: remote.sha }, precondition: { updateTime: s.doc.updateTime! } });
            }
            continue;
        }
        const m = mergeLibrary(s.items, parseLibrary(libraryText(k))); changed += m.changed; offered += m.offered; if (m.changed + m.offered) writes.push({ path: libraryPath(k), data: packLibrary(m.items), precondition: s.doc ? { updateTime: s.doc.updateTime! } : { exists: false } });
    }
    return { changed, offered, writes };
}
let kept: { version: number; lib: Library } | null = null;
/** The library in use. Every change of it gives the roles a new version, so it is read again only then. */
export async function libraryOf(version: number): Promise<Library> {
    if (kept?.version === version) return kept.lib;
    const lib = Object.fromEntries(Object.entries(await storedLibrary()).map(([k, s]) => [k, s.items as Record<string, Entry>])); kept = { version, lib }; return lib;
}
/** Only the KPIs: those in use, with the ones of this release that did not reach the database yet. */
export async function kpiLibrary(): Promise<Library> { const doc = await getDoc(libraryPath('kpis')), items = unpack(doc); return { kpis: doc?.data.githubMaster === true ? items : { ...parseLibrary(libraryText('kpis')), ...items } } as unknown as Library; }
