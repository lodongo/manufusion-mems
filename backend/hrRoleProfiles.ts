import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { HttpError, commitChecked, getDoc, isObj, listDocs, nowIso, str, type Doc } from './core';
import { subOf } from '../src/shared/roleCatalog';
import { parseProfiles, type RoleProfile } from '../src/shared/roleProfile';

// ---------------------------------------------------------------------------
// Profiles of the universal roles.
//
//   backend/roleCatalog/profiles/{category}.txt                where they start, in GitHub
//   hr_role_profiles/{subcategory}                             what everybody uses, one document for each subcategory
//   hr_role_catalog/{category}.levels                          level and classification of each role, for lists and filters
//   organizations/{org}/hr_role_profiles/{role}                profile of an organization's own role, or its own copy of a standard role or industry version
//
// The same rule as for the roles: a GitHub release adds what is new and never overwrites a change of MEMS Admin.
// ---------------------------------------------------------------------------

export interface StoredProfile extends RoleProfile { base: string; edited: boolean; offer: RoleProfile | null }
/** Level and classification by role code. */
export type Levels = Record<string, [string, string]>;
export const profilePath = (sub: string) => `hr_role_profiles/${sub}`;
export const ownProfilePath = (orgId: string, code: string) => `organizations/${orgId}/hr_role_profiles/${code}`;
export const bare = (p: RoleProfile): RoleProfile => ({ level: p.level, cls: p.cls, objective: p.objective, parts: Object.fromEntries(Object.keys(p.parts).sort().map((k) => [k, p.parts[k]])), up: p.up, peer: p.peer, down: p.down, ...(p.skills ? { skills: p.skills } : {}), ...(p.words ? { words: p.words } : {}), ...(p.guides ? { guides: p.guides } : {}), ...(p.last ? { last: p.last } : {}) });
export const stamp = (p: RoleProfile) => createHash('sha256').update(JSON.stringify(bare(p))).digest('hex').slice(0, 12);

export const profileText = (cat: string) => readFileSync(new URL(`./roleCatalog/profiles/${cat}.txt`, import.meta.url), 'utf8');
/** Brings a GitHub release into the stored profiles of a subcategory. */
export function mergeProfiles(stored: Record<string, StoredProfile>, github: Record<string, RoleProfile>): { items: Record<string, StoredProfile>; changed: number; offered: number } {
    const items = { ...stored }; let changed = 0, offered = 0;
    for (const [code, g] of Object.entries(github)) {
        const m = stamp(g), had = items[code];
        if (!had) { items[code] = { ...bare(g), base: m, edited: false, offer: null }; changed++; continue; }
        if (had.base === m) continue;
        if (!had.edited || stamp(had) === m) { items[code] = { ...bare(g), base: m, edited: false, offer: null }; changed++; } else { items[code] = { ...had, base: m, offer: bare(g) }; offered++; }
    }
    return { items, changed, offered };
}
export const unpackProfiles = (d: Doc | null): Record<string, StoredProfile> => { try { const x = JSON.parse(str(d?.data.profiles) || '{}') as unknown; return isObj(x) ? (x as unknown as Record<string, StoredProfile>) : {}; } catch { throw new HttpError(500, 'The role profiles could not be read.'); } };
export const packProfiles = (items: Record<string, StoredProfile>) => ({ profiles: JSON.stringify(Object.fromEntries(Object.keys(items).sort().map((k) => [k, items[k]]))), count: Object.keys(items).length, updatedAt: nowIso() });
export const levelsOf = (items: Record<string, StoredProfile>): Levels => Object.fromEntries(Object.entries(items).map(([c, p]) => [c, [p.level, p.cls]]));

/** Streams the profiles of a release into the database, a few subcategories at a time, and returns every level. */
export async function streamProfiles(cats: string[]): Promise<{ levels: Record<string, Levels>; changed: number; offered: number }> {
    const docs = new Map((await listDocs('hr_role_profiles')).map((d) => [d.id, d])), levels: Record<string, Levels> = Object.fromEntries(cats.map((c) => [c, {}])), writes: Array<{ path: string; data: Record<string, unknown>; precondition: { updateTime: string } | { exists: boolean } }> = [];
    let changed = 0, offered = 0; const seen = new Set<string>();
    const take = (sub: string, github: Record<string, RoleProfile>) => {
        const d = docs.get(sub) ?? null, m = mergeProfiles(unpackProfiles(d), github); seen.add(sub); changed += m.changed; offered += m.offered; Object.assign(levels[sub.slice(0, 2)] ??= {}, levelsOf(m.items));
        if (m.changed + m.offered) writes.push({ path: profilePath(sub), data: packProfiles(m.items), precondition: d ? { updateTime: d.updateTime! } : { exists: false } });
    };
    for (const c of cats) { const by: Record<string, Record<string, RoleProfile>> = {}; for (const [code, p] of parseProfiles(profileText(c))) (by[subOf(code)] ??= {})[code] = p; for (const [sub, l] of Object.entries(by)) take(sub, l); }
    for (const sub of docs.keys()) if (!seen.has(sub)) take(sub, {});
    for (let i = 0; i < writes.length; i += 80) { const done = await Promise.all([0, 20, 40, 60].map((k) => writes.slice(i + k, i + k + 20)).filter((w) => w.length).map((w) => commitChecked(w))); if (done.includes(false)) throw new HttpError(409, 'The role profiles are being updated. Try again in a moment.'); }
    return { levels, changed, offered };
}
export const storedProfile = async (code: string): Promise<{ doc: Doc | null; items: Record<string, StoredProfile>; item: StoredProfile | null }> => { const doc = await getDoc(profilePath(subOf(code))), items = unpackProfiles(doc); return { doc, items, item: items[code] ?? null }; };
