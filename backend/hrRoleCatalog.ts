import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { HttpError, commitChecked, getDoc, isObj, listDocs, nowIso, rateLimit, str, type Doc, type Fields } from './core';
import { hasPerm, orgRoute, staff, type OrgContext, type StaffContext } from './guards';
import { audit } from './audit';
import { orgUsers, record } from './org';
import { INDUSTRY_CATEGORIES } from './industryCatalog';
import { chainOf, unitsOf, type Unit } from './finCore';
import { bypass } from './testModeCore';
import { AREAS, MAX_PLACES, NO_LIST, ROLE_CODE, catOf, cleanRole, findRoles, fitsCompany, generalOf, isAdopted, loses, parseGroups, parseRoles, placesOf, plain, subOf, suggest, type Group, type OrgRoleList, type Placed, type StdRole } from '../src/shared/roleCatalog';
import { LEVELS, CLASSES, GUIDE, SECTIONS, cleanProfile, dutiesOf, dutyCode, sectionsOf, two, viewProfile, type ProfileView, type RoleProfile } from '../src/shared/roleProfile';
import { KINDS, SHAPE, cleanEntry, dutyText, guideLines, guideOf, parseLibrary, type Entry, type Library } from '../src/shared/roleGuide';
import { entryStamp, libraryOf, libraryPath, libraryRelease, libraryText, packLibrary, plainEntry, storedLibrary } from './hrRoleLibrary';
import { checkKpiParents, githubKpis, kpiPackage, publishGithubKpis, readKpiPackage, reconcileKpis, storedKpis, type KpiEntries, type KpiSource } from './hrKpiMaster';
import { FUNCTIONS, TIERS, TIER_KEYS, allKpis, functionOf, kpisOf, laddersOf, threadOf, tierOf, tierText } from '../src/shared/roleCascade';
import { KPI_LINKS } from '../src/shared/kpiLinks';
import { VERSION, baseOf, fitsIndustry, industryOf, splitSearch, versionCode, versionOf } from '../src/shared/roleIndustry';
import { MAX_SKILLS, packSkills, skillGroups, unpackSkills } from '../src/shared/roleSkills';
import { RoleMap, markVersions, ownIndustry, skillBook, versionRole, type SkillBook } from './hrRoleVersions';
import { bare, ownProfilePath, packProfiles, profilePath, profileText, stamp, storedProfile, streamProfiles, unpackProfiles, type Levels, type StoredProfile } from './hrRoleProfiles';

// ---------------------------------------------------------------------------
// Universal roles.
//
//   backend/roleCatalog/{groups,01..96}.txt                    where they start, in GitHub (see SOURCES.md there)
//   hr_role_catalog/{category}                                 what everybody uses, one document for each category
//   hr_role_profiles/{subcategory}                             level, objective, responsibilities and reporting line (hrRoleProfiles.ts)
//   hr_role_library/{kind}                                     assessment criteria, learning, guided questions and evidence (hrRoleLibrary.ts)
//   1120-002-H21                                               industry version of a senior role, put together when it is read (hrRoleVersions.ts)
//   hr_role_catalog/index                                      version, GitHub release, who changed it last
//   hr_role_catalog/index/changes/{NNNNNN}                     every change: old and new values, who, when, why
//   organizations/{org}/hr_settings/roles                      adopted subcategories, roles switched off, own roles
//   organizations/{org}/hr_settings/roles_{legal entity}       what one company does not use, and its open proposal
//   organizations/{org}/hr_role_changes/{id}                   every change of an organization or company
//   organizations/{org}/positions/{ROL_}.standardRoles         the main standard role of a job role, then the others
//
// The organization administrator (ADM.structure) adopts and places. HR of a company (HRM.roles.narrow) proposes what its
// company does not use, and an administrator who did not propose it confirms. Nothing that a job role or a person holds can
// be switched off. A GitHub release adds what is new and keeps what MEMS Admin changed.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const has = (x: object, k: string) => Object.prototype.hasOwnProperty.call(x, k);
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
interface Stored extends StdRole { base: string; edited: boolean; from: 'github' | 'admin'; offer: StdRole | null }
const core = (r: StdRole): StdRole => ({ code: r.code, name: r.name, description: r.description, alt: r.alt, area: r.area, edu: r.edu, licence: r.licence, hazard: r.hazard, ref: r.ref, active: r.active });
const mark = (r: StdRole) => createHash('sha256').update(JSON.stringify(core(r))).digest('hex').slice(0, 12);

let shipped: { groups: Group[]; by: Map<string, Group>; cats: string[]; roles: Record<string, StdRole[]>; release: string } | null = null;
export function fromGithub() {
    if (shipped) return shipped;
    const read = (n: string) => readFileSync(new URL(`./roleCatalog/${n}.txt`, import.meta.url), 'utf8'), g = read('groups'), groups = parseGroups(g), cats = groups.filter((x) => x.code.length === 2).map((x) => x.code), hash = createHash('sha256').update(g), roles: Record<string, StdRole[]> = {};
    for (const c of cats) { const t = read(c); hash.update(t); roles[c] = parseRoles(t); hash.update(profileText(c)); }
    for (const k of Object.keys(KINDS)) hash.update(libraryText(k));
    return (shipped = { groups, by: new Map(groups.map((x) => [x.code, x])), cats, roles, release: hash.digest('hex').slice(0, 16) });
}
/** Brings a GitHub release into the stored roles of a category. Changes made in MEMS Admin are kept. */
export function mergeRoles(stored: Stored[], github: StdRole[]): { items: Stored[]; added: number; updated: number; offered: number } {
    const items = stored.map((x) => ({ ...x })), by = new Map(items.map((x) => [x.code, x])); let added = 0, updated = 0, offered = 0;
    for (const g of github) {
        const m = mark(g), had = by.get(g.code);
        if (!had) { items.push({ ...core(g), base: m, edited: false, from: 'github', offer: null }); added++; continue; }
        if (had.from === 'admin' || had.base === m) continue;
        if (!had.edited || mark(had) === m) { Object.assign(had, core(g), { base: m, edited: false, offer: null }); updated++; } else { had.base = m; had.offer = core(g); offered++; }
    }
    return { items: items.sort((a, b) => a.code.localeCompare(b.code)), added, updated, offered };
}
const INDEX = 'hr_role_catalog/index', at = (c: string) => `hr_role_catalog/${c}`;
const unpack = (d: Doc | null): Stored[] => { try { return JSON.parse(str(d?.data.roles) || '[]') as Stored[]; } catch { throw new HttpError(500, 'The universal roles could not be read.'); } };
interface Master { at: number; version: number; roles: StdRole[]; by: Map<string, StdRole>; stored: Record<string, Stored[]>; levels: Record<string, Levels>; docs: Record<string, Doc | null>; index: Doc | null }
let kept: Master | null = null;
const readLevels = (d: Doc | null): Levels => { try { return JSON.parse(str(d?.data.levels) || '{}') as Levels; } catch { return {}; } };
const build = (index: Doc | null, stored: Record<string, Stored[]>, docs: Record<string, Doc | null>): Master => { const levels = Object.fromEntries(Object.keys(stored).map((c) => [c, readLevels(docs[c])])), roles = Object.entries(stored).flatMap(([c, l]) => l.map((x) => ({ ...core(x), level: levels[c][x.code]?.[0] ?? '', cls: levels[c][x.code]?.[1] ?? '' }))); return { levels, at: Date.now(), version: Number(index?.data.version) || 0, roles, by: new Map(roles.map((r) => [r.code, r])), stored, docs, index }; };
/** The stored roles, after the release of this server was brought in once. */
export async function masterRoles(now = false): Promise<Master> {
    if (!now && kept && Date.now() - kept.at < 60_000) return kept;
    const g = fromGithub();
    for (let i = 0; i < 3; i++) {
        const index = await getDoc(INDEX);
        if (!now && kept && str(index?.data.release) === g.release && Number(index?.data.version) === kept.version) { kept.at = Date.now(); return kept; }
        const all = await Promise.all(g.cats.map((c) => getDoc(at(c)))), docs = Object.fromEntries(g.cats.map((c, k) => [c, all[k]])), stored = Object.fromEntries(g.cats.map((c) => [c, unpack(docs[c])]));
        if (str(index?.data.release) === g.release) return (kept = build(index, stored, docs));
        const lib = await libraryRelease(), p = await streamProfiles(g.cats).catch((e) => { if (e instanceof HttpError && e.status === 409) return null; throw e; }); if (!p) continue;
        let a = 0, u = 0, f = 0; const next: Record<string, Stored[]> = {}, touched: string[] = [];
        for (const c of g.cats) { const m = mergeRoles(stored[c], g.roles[c]); a += m.added; u += m.updated; f += m.offered; next[c] = m.items; if (m.added + m.updated + m.offered || JSON.stringify(p.levels[c]) !== JSON.stringify(readLevels(docs[c]))) touched.push(c); }
        await change(index, docs, next, p.levels, touched, { uid: 'github', name: 'GitHub' }, { action: 'release', note: `${a} added, ${u} updated, ${f} waiting beside a change of MEMS Admin; profiles: ${p.changed} brought in, ${p.offered} waiting; library: ${lib.changed} brought in, ${lib.offered} waiting` }, g.release, lib.writes).catch((e) => { if (!(e instanceof HttpError && e.status === 409)) throw e; });
    }
    throw new HttpError(503, 'The universal roles are being updated. Try again in a moment.');
}
async function change(index: Doc | null, docs: Record<string, Doc | null>, next: Record<string, Stored[]>, levels: Record<string, Levels>, touched: string[], who: { uid: string; name: string }, what: { action: string; note: string; code?: string; before?: unknown; after?: unknown }, release: string, more: Array<{ path: string; data: Obj; precondition: { updateTime: string } | { exists: boolean } }> = []): Promise<void> {
    const version = (Number(index?.data.version) || 0) + 1, now = nowIso();
    const ok = await commitChecked([
        ...touched.map((c) => ({ path: at(c), data: { roles: JSON.stringify(next[c]), levels: JSON.stringify(levels[c] ?? {}), count: next[c].length, updatedAt: now }, precondition: docs[c] ? { updateTime: docs[c]!.updateTime } : { exists: false } })),
        { path: INDEX, data: { version, release, updatedAt: now, updatedBy: who.uid, updatedByName: who.name }, precondition: index ? { updateTime: index.updateTime } : { exists: false } },
        { path: `${INDEX}/changes/${String(version).padStart(6, '0')}`, data: { ...what, code: what.code ?? '', before: (what.before ?? null) as Fields[string], after: (what.after ?? null) as Fields[string], version, at: now, by: who.uid, byName: who.name }, precondition: { exists: false } }, ...more,
    // All categories belong together, and there are more than 50 of them.
    ], 500);
    kept = null;
    if (!ok) throw new HttpError(409, 'Someone else changed the roles. Open them again.');
}

// ----- For an organization -----

export const orgRolesPath = (orgId: string) => `organizations/${orgId}/hr_settings/roles`;
export const companyPath = (orgId: string, entity: string) => `organizations/${orgId}/hr_settings/roles_${entity}`;
const localRolesPath = (orgId: string) => `organizations/${orgId}/hr_role_metadata`;
const ownRole = (x: Obj): StdRole => ({ level: str(x.level), cls: str(x.cls), code: str(x.code), name: str(x.name), description: str(x.description), alt: strs(x.alt), area: str(x.area), edu: str(x.edu), licence: x.licence === true, hazard: x.hazard === true, ref: 'own', active: x.active !== false, own: true });
const listOf = (d: Doc | null): OrgRoleList => (d ? { on: strs(d.data.on), off: strs(d.data.off), own: objs(d.data.own).map(ownRole), version: Number(d.data.version) || 0 } : { ...NO_LIST });
/** A read-only view for organization edits: never triggers the global GitHub-to-MEMS synchronization. */
async function masterReadOnly(): Promise<Master> {
    const index = await getDoc(INDEX);
    if (kept && Number(index?.data.version) === kept.version) return kept;
    const g = fromGithub(), found = await Promise.all(g.cats.map((c) => getDoc(at(c)))), docs = Object.fromEntries(g.cats.map((c, i) => [c, found[i]])), stored = Object.fromEntries(g.cats.map((c) => [c, unpack(docs[c])]));
    return build(index, stored, docs);
}
export async function orgRoles(orgId: string, sync = true): Promise<{ list: OrgRoleList; doc: Doc | null; all: StdRole[]; by: Map<string, StdRole>; masterVersion: number; release: number; lib: Library }> {
    const [doc, m, local] = await Promise.all([getDoc(orgRolesPath(orgId)), sync ? masterRoles() : masterReadOnly(), listDocs(localRolesPath(orgId))]), list = listOf(doc), overrides = new Map(local.filter((d) => d.data.deleted !== true).map((d) => [d.id, d.data])), lib = await libraryOf(m.version);
    const ours = (r: StdRole, d: Obj | undefined): StdRole => { if (!d) return r; const x = o(d.role); return { ...r, name: str(x.name) || r.name, description: str(x.description) || r.description, alt: Array.isArray(x.alt) ? strs(x.alt) : r.alt, area: str(x.area) || r.area, edu: str(x.edu) || r.edu, licence: x.licence === true, hazard: x.hazard === true, level: str(d.level) || r.level, cls: str(d.cls) || r.cls, local: true }; }, all = [...markVersions(m.roles, lib).map((r) => ours(r, overrides.get(r.code))), ...list.own], by = RoleMap.of(all, lib);
    // Our own copies of industry versions stand beside the general roles.
    for (const [code, d] of overrides) if (VERSION.test(code)) { const r = by.get(code); if (r) { const mine = ours(r, d); by.set(code, mine); all.push(mine); } }
    return { list, doc, all, by, masterVersion: m.version, release: m.version, lib };
}
const ownProfile = (d: Doc | null): RoleProfile | null => { const p = o(d?.data.profile); return d?.data.deleted !== true && str(p.objective) ? { level: str(p.level), cls: str(p.cls), objective: str(p.objective), parts: Object.fromEntries(Object.entries(o(p.parts)).map(([k, l]) => [k, strs(l)])), up: strs(p.up), peer: strs(p.peer), down: strs(p.down), ...(str(p.skills) ? { skills: str(p.skills) } : {}), ...(isObj(p.words) ? { words: p.words as Record<string, string> } : {}), ...(isObj(p.guides) ? { guides: p.guides as unknown as RoleProfile['guides'] } : {}), ...(isObj(p.last) ? { last: p.last as Record<string, number> } : {}) } : null; };
/** Expand the shared library without changing it. */
export const shown = (lib: Library, code: string, p: RoleProfile, by: Map<string, StdRole>, book?: SkillBook): ProfileView => ({ ...viewProfile(code, p, (c) => by.get(c)?.name ?? c, (k, d) => dutyText({ lib, role: code, p }, k, d)), ...(book ? { skills: skillsIn(p, book) } : {}) });
export const skillsIn = (p: RoleProfile, book: SkillBook) => unpackSkills(p.skills).flatMap((c) => book.by.get(c) ?? []);
/** Core skills by category and subcategory, in words. */
const saySkills = (p: RoleProfile, book: SkillBook) => skillGroups(skillsIn(p, book)).map((g) => `${g.category}, ${g.subcategory}: ${g.skills.map((x) => x.name).join(', ')}`).join('\n');
/** Profiles of many roles at once: our own copy first, then the stored one, then the version of an industry. */
export async function profilesOf(orgId: string, codes: string[], by: Map<string, StdRole>, lib: Library): Promise<Record<string, RoleProfile>> {
    const mine = (c: string) => { const r = by.get(c); return r?.own || r?.local; }, need = Array.from(new Set(codes.flatMap((c) => (mine(c) ? [c] : [c, baseOf(c)])))), subs = Array.from(new Set(need.filter((c) => !by.get(c)?.own).map(subOf))), out: Record<string, RoleProfile> = {};
    const [docs, own] = await Promise.all([Promise.all(subs.map((s) => getDoc(profilePath(s)))), Promise.all(need.filter(mine).map(async (c) => [c, ownProfile(await getDoc(ownProfilePath(orgId, c)))] as const))]), stored: Record<string, RoleProfile> = Object.assign({}, ...docs.map(unpackProfiles)), ours = new Map(own);
    for (const c of codes) { const p = ours.get(c); if (p) { out[c] = p; continue; } const g = baseOf(c), x = ours.get(g) ?? (has(stored, g) ? stored[g] : undefined); if (x) out[c] = g === c ? x : versionOf(lib, g, x, industryOf(c)); }
    return out;
}
/** A profile from a form, checked against the roles that may be named. */
const profileIn = (raw: unknown, code: string, by: Map<string, StdRole>, before: RoleProfile | null, book: SkillBook): RoleProfile => {
    const p = profileFrom(raw, code, by, before), given = o(raw).skills; if (given === undefined) return p;
    const was = unpackSkills(before?.skills), l = Array.from(new Set(Array.isArray(given) ? given.map((x) => str(isObj(x) ? x.code : x)) : [])), odd = l.find((c) => !book.open.has(c) && !was.includes(c)); if (odd !== undefined) throw new HttpError(400, 'Choose core skills from the HR skills catalog.');
    // Skills that HR switched off are not shown, so a form cannot send them. They stay.
    const all = [...l, ...was.filter((c) => !book.by.has(c))]; if (all.length > MAX_SKILLS) throw new HttpError(400, `Keep it to ${MAX_SKILLS} core skills.`);
    const { skills: _was, ...rest } = p; return all.length ? { ...rest, skills: packSkills(all) } : rest;
};
const profileFrom = (raw: unknown, code: string, by: Map<string, StdRole>, before: RoleProfile | null): RoleProfile => { try { return cleanProfile(raw, code, (c) => { const r = by.get(c); return r ? { name: r.name, level: r.level ?? '' } : null; }, before); } catch (e) { throw new HttpError(400, (e as Error).message); } };
export const positionsOf = async (orgId: string): Promise<Array<Placed & { doc: Doc }>> => (await listDocs(`organizations/${orgId}/positions`)).map((d) => ({ code: d.id, title: str(d.data.title), places: placesOf(d.data.standardRoles), doc: d })).sort((a, b) => a.title.localeCompare(b.title));
/** What a standard role says about itself where a job role is shown. */
export function facts(code: string, by: Map<string, StdRole>) {
    const r = by.get(code), g = fromGithub().by; return { code, name: r?.name ?? code, area: r?.area ?? '', level: r?.level ?? '', cls: r?.cls ?? '', edu: r?.edu ?? '', licence: r?.licence === true, hazard: r?.hazard === true, versions: r?.versions === true, sub: subOf(code), subName: g.get(subOf(code))?.name ?? '', cat: catOf(code), catName: g.get(catOf(code))?.name ?? '' };
}
/** The standard roles of a job role as sent from a form: adopted, active, one main and up to four more. */
export async function readPlaces(ctx: OrgContext, raw: unknown, before: string[]): Promise<string[]> {
    if (!Array.isArray(raw) || !raw.length) throw new HttpError(400, 'Choose the standard role of this job role.');
    if (raw.length > MAX_PLACES || new Set(raw.map(str)).size !== raw.length) throw new HttpError(400, `Choose one main standard role and up to ${MAX_PLACES - 1} different others.`);
    const { list, by } = await orgRoles(ctx.orgId);
    return raw.map(str).map((c) => { const r = by.get(c); if (!ROLE_CODE.test(c) || !r) throw new HttpError(400, 'Choose a standard role from the list.'); if (!before.includes(c) && (!r.active || !isAdopted(c, list))) throw new HttpError(409, `${r.name} is not adopted. Adopt it in the universal roles first.`); return c; });
}
/** The company of a place in the organization. */
const entityOf = (units: Map<string, Unit>, nodeId: string) => chainOf(units, nodeId).find((u) => u.level === 'legal_entity')?.id ?? '';
/** A person cannot newly get a job role whose main standard role their company does not use. */
export async function needCompanyRole(orgId: string, title: string, places: string[], nodeId: string): Promise<void> {
    if (!places.length) return;
    const entity = entityOf(await unitsOf(orgId), nodeId), off = entity ? strs((await getDoc(companyPath(orgId, entity)))?.data.off) : [];
    if (off.length && !fitsCompany(places[0], off)) throw new HttpError(409, `${title} is not used in this company. Its universal role is switched off there.`);
}
const reason = (b: Obj) => { const t = str(b.note).trim(); if (t.length < 10) throw new HttpError(400, 'Give the reason, at least 10 characters.'); return t.slice(0, 500); };
const any = (ctx: OrgContext, l: string[]) => ctx.role === 'org_super_admin' || l.some((p) => hasPerm(ctx.permissions, p));
const nameOf = (ctx: OrgContext) => [str(ctx.me.data.firstName), str(ctx.me.data.lastName)].filter(Boolean).join(' ') || str(ctx.me.data.email);
const some = (l: string[], n = 6) => `${l.slice(0, n).join(', ')}${l.length > n ? ` and ${l.length - n} more` : ''}`;
/** Companies where this person proposes: the ones their HR right reaches. */
function companies(ctx: OrgContext, units: Map<string, Unit>): Unit[] {
    const all = [...units.values()].filter((u) => u.level === 'legal_entity' && u.status !== 'inactive'); if (any(ctx, ['ADM.structure'])) return all;
    const mine = new Set(objs(ctx.me.data.assignments).map((a) => entityOf(units, str(a.nodeId))).filter(Boolean)); return any(ctx, ['HRM.roles.narrow', 'HRM.shell.view']) ? all.filter((u) => mine.has(u.id)) : [];
}
/** Saves a change with its history and its audit line, together. */
async function keep(ctx: OrgContext, path: string, prior: Doc | null, data: Obj, action: string, what: string, note: string, more: Array<{ path: string; data: Fields; precondition: { updateTime: string } | { exists: boolean } }> = []): Promise<void> {
    const version = (Number(prior?.data.version) || 0) + 1, now = nowIso(), id = `${path.split('/').pop()}_${String(version).padStart(6, '0')}`;
    const ok = await commitChecked([
        { path, data: { ...data, version, updatedAt: now, updatedBy: ctx.uid, updatedByName: nameOf(ctx) } as Fields, precondition: prior ? { updateTime: prior.updateTime! } : { exists: false } },
        { path: `organizations/${ctx.orgId}/hr_role_changes/${id}`, data: { action, what: what.slice(0, 1500), note, before: { on: strs(prior?.data.on), off: strs(prior?.data.off) }, after: { on: strs(data.on), off: strs(data.off) }, entity: str(data.entity), at: now, by: ctx.uid, byName: nameOf(ctx) } as Fields, precondition: { exists: false } }, ...more,
    ]);
    if (!ok) throw new HttpError(409, 'Someone else changed this at the same time. Open it again.');
    await record(ctx, `org.roles.${action}`, str(data.entity) || 'Universal roles', `${what}${note ? `. ${note}` : ''}`.slice(0, 1000));
}
/** Holders of each job role by company, from the people of the organization. */
async function heldBy(orgId: string, units: Map<string, Unit>, entity: string): Promise<Set<string>> {
    const { readAssignments } = await import('./positions'), today = nowIso().slice(0, 10), out = new Set<string>();
    for (const u of await orgUsers(orgId)) if (!['disabled', 'suspended', 'deleted', 'inactive'].includes(str(u.data.status))) for (const a of readAssignments(u.data.assignments)) if ((a.type === 'primary' || a.endsOn >= today) && entityOf(units, a.nodeId) === entity) out.add(a.positionCode);
    return out;
}
const codesIn = (v: unknown, known: (c: string) => boolean): string[] => { const l = Array.from(new Set(strs(v))); if (l.length > 4000 || l.some((c) => !known(c))) throw new HttpError(400, 'Choose roles from the list.'); return l; };

/** Words that many industries share. Alone they do not name one. */
const LOOSE = new Set(['operation', 'operations', 'service', 'services', 'management', 'production', 'manufacturing', 'manufacture', 'general', 'public', 'other', 'support', 'activities', 'products', 'development', 'sales', 'trade', 'and', 'processing', 'technical', 'supply', 'research', 'office']);
/** Industry versions that a search such as “ceo airport” means, before the other finds. */
function versionsFor(pool: StdRole[], q: string, by: Map<string, StdRole>, lib: Library, sure: (rest: string) => StdRole[]): StdRole[] {
    const direct = q.trim().toUpperCase(); if (VERSION.test(direct)) return [by.get(direct) ?? []].flat();
    for (const s of splitSearch(lib, q, plain)) { if (s.words.every((w) => LOOSE.has(w))) continue; const l = sure(s.rest).flatMap((r) => s.industries.slice(0, 12).filter((i) => fitsIndustry(lib, r.code, i)).map((i) => by.get(versionCode(lib, r.code, i)) ?? versionRole(lib, r, i))); if (l.length) return l.slice(0, 12); }
    return [];
}
const withVersions = (pool: StdRole[], found: StdRole[], q: string, by: Map<string, StdRole>, lib: Library): StdRole[] => { const senior = pool.filter((r) => r.versions), l = versionsFor(pool, q, by, lib, (rest) => findRoles(senior, rest, 3)); return [...l, ...found.filter((r) => !l.some((x) => x.code === r.code))]; };
/** Suggestions for a job title. A version is offered beside the others and never as a sure match, so that a person looks at it. */
function suggestIn(pool: StdRole[], title: string, by: Map<string, StdRole>, lib: Library): Array<{ role: StdRole; sure: number }> {
    const senior = pool.filter((r) => r.versions), l = versionsFor(senior, title, by, lib, (rest) => suggest(senior, rest, 1).filter((x) => x.sure >= 85).map((x) => x.role)).slice(0, 2).map((role) => ({ role, sure: 84 })); return [...suggest(pool, title), ...l].sort((a, b) => b.sure - a.sure).slice(0, 4);
}
/** The role that was asked for, with its profile and the library. */
async function one(ctx: OrgContext) {
    const code = str(ctx.body.code), { by, lib } = await orgRoles(ctx.orgId, ctx.body.localOnly !== true), r = ROLE_CODE.test(code) ? by.get(code) : undefined; if (!r) throw new HttpError(404, 'This role was not found.');
    return { code, r, by, p: (await profilesOf(ctx.orgId, [code], by, lib))[code] ?? null, lib };
}
/** `item` is the section letter and the number, S02. */
export function guideFor(lib: Library, code: string, p: RoleProfile | null, item: string) {
    const m = /^([A-Z])(\d{2,3})$/.exec(item), d = p && m ? dutiesOf(p, m[1]).find((x) => x.n === Number(m[2])) : undefined; if (!p || !m || !d || m[1] === 'K') throw new HttpError(404, 'This responsibility was not found.');
    const at = dutyCode(code, m[1], d.n), read = { lib, role: code, p }; return { code: at, ...dutyText(read, m[1], d), own: Boolean(p.guides?.[`${m[1]}${two(d.n)}`]), lines: guideLines(at, guideOf(read, m[1], d)) };
}
/** Where a role stands: its tier, its function and the KPIs that it carries. */
export const standing = (lib: Library, p: RoleProfile, name: string) => { const tier = tierOf(p.level), fn = functionOf(p.cls, name); return { tier, fn, fnName: FUNCTIONS[fn], kpis: kpisOf(lib, p.level, p.cls, name) }; };
/** The level that stands for a tier when the criteria of that tier are read. */
const LEVEL_FOR: Record<string, string> = { CHF: 'EXC', DIR: 'SNR', REG: 'REG', MGR: 'MGT', SEC: 'SEC', SUP: 'SUV', SPC: 'PRO', EXE: 'EXE' };
export function cascadeFor(lib: Library, code: string, name: string, p: RoleProfile | null, item: string, by: Map<string, StdRole>) {
    const m = /^([A-Z])(\d{2,3})$/.exec(item), d = p && m ? dutiesOf(p, m[1]).find((x) => x.n === Number(m[2])) : undefined; if (!p || !m || !d) throw new HttpError(404, 'This responsibility was not found.');
    const t = d.flag.startsWith('@') ? threadOf(lib, d.flag.slice(1)) : undefined; if (!t?.f.CHF) throw new HttpError(404, 'This responsibility belongs to this role alone.');
    const fn = functionOf(p.cls, name), ladder = lib.ladders?.[fn] ?? lib.ladders?.GEN, mine = tierOf(p.level);
    return { code: dutyCode(code, m[1], d.n), title: t.title, fn, fnName: FUNCTIONS[fn], tier: mine, steps: TIER_KEYS.map((k) => { const q = k === mine ? p : { ...p, level: LEVEL_FOR[k], guides: undefined }, read = { lib, role: code, p: q }, role = k === mine ? code : (lib.ladders?.[fn] || ['CHF', 'DIR', 'REG', 'MGR', 'SEC'].includes(k)) ? ladder?.f[k]?.[0] ?? '' : ''; return { tier: k, name: TIERS[k].name, scope: TIERS[k].scope, role, roleName: role ? by.get(role)?.name ?? '' : '', ...dutyText(read, m[1], d), a: guideOf(read, m[1], d).a.slice(0, 5) }; }) };
}
export function hierarchyOf(lib: Library, by: Map<string, StdRole>) {
    const plainText = (s: string) => s.replace(/\{job\}/g, 'the main work').replace(/\{(\w+)\}/g, (_, k: string) => ({ haz: 'the main hazards', qual: 'the agreed standard', loss: 'losses', cost: 'the main costs', env: 'waste and energy', ppl: 'customers and users' } as Record<string, string>)[k] ?? 'the work'), rows = (l: Record<string, Entry> | undefined, kind: string) => Object.values(l ?? {}).filter((e) => e.f.CHF).map((e) => ({ key: e.key, kind, fn: kind === 'core' ? e.key.slice(0, 3) : '', title: e.title, steps: Object.fromEntries(TIER_KEYS.map((k) => { const x = tierText(e, k); return [k, x ? { title: plainText(x.title), detail: plainText(x.detail) } : { title: '', detail: '' }]; })) }));
    return { tiers: TIER_KEYS.map((k) => ({ key: k, ...TIERS[k] })), functions: FUNCTIONS, ladders: laddersOf(lib, (c) => by.get(c)?.name ?? c), duties: [...rows(lib.cascades, 'core'), ...rows(lib.themes, 'shared')], kpis: allKpis(lib) };
}
function assessmentRows(lib: Library, code: string, p: RoleProfile, book: SkillBook) {
    const read = { lib, role: code, p }, skills = skillsIn(p, book).map((s) => ({ code: s.code, section: 'Core skills', duty: '', title: `${s.category}, ${s.subcategory}`, kind: 'Core skill', text: s.label }));
    return [...sectionsOf(p).filter((k) => k !== 'K').flatMap((k) => dutiesOf(p, k).flatMap((d) => { const at = dutyCode(code, k, d.n), { title } = dutyText(read, k, d); return guideLines(at, guideOf(read, k, d)).map((x) => ({ code: x.code, section: SECTIONS[k], duty: at, title, kind: GUIDE[x.kind].name, text: x.text })); })), ...skills];
}
/** What the administrator and HR both read, each through a route with its own right. */
const reading = {
    async home(ctx: OrgContext) {
        const [{ list, all, by }, units, positions] = await Promise.all([orgRoles(ctx.orgId), unitsOf(ctx.orgId), positionsOf(ctx.orgId)]), mine = companies(ctx, units), narrowed = await Promise.all(mine.map((u) => getDoc(companyPath(ctx.orgId, u.id)))), admin = any(ctx, ['ADM.structure']);
        const total: Record<string, number> = {}, used: Record<string, number> = {}, placed: Record<string, number> = {};
        for (const r of all) if (r.active) { const s = subOf(r.code); total[s] = (total[s] ?? 0) + 1; if (isAdopted(r.code, list)) used[s] = (used[s] ?? 0) + 1; }
        for (const p of positions) for (const c of p.places) { const s = subOf(c); placed[s] = (placed[s] ?? 0) + 1; }
        return {
            groups: fromGithub().groups.map((g) => ({ code: g.code, name: g.name, ...(g.code.length === 4 ? { total: total[g.code] ?? 0, used: used[g.code] ?? 0, placed: placed[g.code] ?? 0, on: list.on.includes(g.code) } : {}) })), version: list.version, count: all.filter((r) => r.active).length, adopted: all.filter((r) => r.active && isAdopted(r.code, list)).length, own: list.own.length,
            jobRoles: positions.map((p) => ({ code: p.code, title: p.title, places: p.places.map((c) => facts(c, by)) })), waiting: positions.filter((p) => !p.places.length).length,
            companies: mine.map((u, i) => { const d = narrowed[i]?.data ?? {}, x = o(d.proposal); return { id: u.id, name: u.name, off: strs(d.off), version: Number(d.version) || 0, proposal: str(x.by) ? { off: strs(x.off), byName: str(x.byName), at: str(x.at), note: str(x.note), mine: str(x.by) === ctx.uid } : null, returned: str(d.returned) }; }),
            can: { adopt: admin, narrow: any(ctx, ['HRM.roles.narrow']), decide: admin },
        };
    },
    async list(ctx: OrgContext) {
        const b = ctx.body, { list, all, by, lib } = await orgRoles(ctx.orgId, b.localOnly !== true), group = str(b.group), q = str(b.q).slice(0, 80), area = str(b.area), level = str(b.level), cls = str(b.cls), pool = all.filter((r) => r.active && (b.adopted !== true || isAdopted(r.code, list)) && (!group || r.code.startsWith(group)) && (!area || r.area === area) && (!level || r.level === level) && (!cls || r.cls === cls));
        if (group && !/^\d{1,4}$/.test(group)) throw new HttpError(400, 'Choose a category.');
        const rows = q ? withVersions(pool, findRoles(pool, q, 80), q, by, lib) : pool.slice(0, 400);
        return { rows: rows.map((r) => ({ ...r, on: isAdopted(r.code, list) })), more: q ? false : pool.length > rows.length, version: list.version };
    },
    async table(ctx: OrgContext) {
        const { list, all, by } = await orgRoles(ctx.orgId); return { rows: all.filter((r) => r.active && (ctx.body.adopted !== true || isAdopted(r.code, list))).map((r) => ({ ...facts(r.code, by), description: r.description, alt: r.alt.join('; '), on: isAdopted(r.code, list), ref: r.ref })) };
    },
    /** One role with its whole profile. */
    async profile(ctx: OrgContext) {
        const [{ code, r, by, p, lib }, book] = await Promise.all([one(ctx), skillBook()]), base = by.get(baseOf(code)), ind = industryOf(code);
        return { role: { ...r, ...facts(code, by), ...(ind ? { general: { code: baseOf(code), name: base?.name ?? '' }, industry: { key: ind, title: lib.industries?.[ind]?.title ?? '' } } : {}) }, profile: p ? shown(lib, code, p, by, book) : null, ...(p ? { cascade: standing(lib, p, r.name) } : {}) };
    },
    /** One responsibility on every level of its function, in brief and in detail, with the criteria of each level. */
    async cascade(ctx: OrgContext) { const { code, r, by, p, lib } = await one(ctx); return cascadeFor(lib, code, r.name, p, str(ctx.body.item), by); },
    /** The hierarchy of every function: its roles from chief to execution, the responsibilities and the KPIs on each level. */
    async hierarchy(ctx: OrgContext) { const { by, lib } = await orgRoles(ctx.orgId, ctx.body.localOnly !== true); return hierarchyOf(lib, by); },
    /** The industries in which a senior role has a version, the ones of this organization first. */
    async versions(ctx: OrgContext) {
        const code = baseOf(str(ctx.body.code)), { by, lib } = await orgRoles(ctx.orgId, ctx.body.localOnly !== true), r = ROLE_CODE.test(code) ? by.get(code) : undefined; if (!r) throw new HttpError(404, 'This role was not found.');
        const mine = ownIndustry(lib, str(ctx.org.data.industry)), sector = (k: string) => INDUSTRY_CATEGORIES.find((x) => x.isicSection === k[0])?.legacyLabel ?? k[0];
        const rows = Object.values(lib.industries ?? {}).filter((e) => fitsIndustry(lib, code, e.key)).map((e) => ({ code: versionCode(lib, code, e.key), title: e.title, about: e.f.ops?.[0] ?? '', sector: sector(e.key), mine: e.key === mine.key ? 2 : e.key[0] === mine.section ? 1 : 0 }));
        return { role: { code, name: r.name }, rows: rows.sort((a, b) => b.mine - a.mine || a.code.localeCompare(b.code)) };
    },
    /** The guide of one responsibility: assessment criteria, learning, guided questions and evidence, each with its code. */
    async guide(ctx: OrgContext) { const { code, p, lib } = await one(ctx); return guideFor(lib, code, p, str(ctx.body.item)); },
    /** Everything needed to assess one role, a line for each criterion, learning step, question and piece of evidence. */
    async assessment(ctx: OrgContext) {
        await rateLimit('role-profiles', ctx.uid, 120, 3600); const [{ code, p, lib }, book] = await Promise.all([one(ctx), skillBook()]); return { rows: p ? assessmentRows(lib, code, p, book) : [] };
    },
    /** The profiles of a category or subcategory as rows, one column for each section. */
    async profiles(ctx: OrgContext) {
        await rateLimit('role-profiles', ctx.uid, 120, 3600);
        const group = str(ctx.body.group), g = fromGithub(); if (!/^\d{2,4}$/.test(group) || !g.by.has(group)) throw new HttpError(400, 'Choose a category.');
        const [{ list, all, by, lib }, book] = await Promise.all([orgRoles(ctx.orgId), skillBook()]), roles = all.filter((r) => r.active && r.code.startsWith(group) && (ctx.body.adopted !== true || isAdopted(r.code, list))), items = await profilesOf(ctx.orgId, roles.map((r) => r.code), by, lib);
        const line = (l: string[]) => l.map((c) => (c[0] === '~' ? c.slice(1) : by.get(c)?.name ?? c)).join('; ');
        return { rows: roles.map((r) => { const p = items[r.code]; return { ...facts(r.code, by), objective: p?.objective ?? '', up: p ? line(p.up) : '', peer: p ? line(p.peer) : '', down: p ? line(p.down) : '', skills: p ? saySkills(p, book) : '', parts: p ? Object.fromEntries(sectionsOf(p).map((k) => [k, dutiesOf(p, k).map((d) => `${dutyCode(r.code, k, d.n)} ${dutyText({ lib, role: r.code, p }, k, d).title}`).join('\n')])) : {} }; }) };
    },
    /** One consolidated, paged directory of adopted or actually selected roles and their responsibilities. */
    async directory(ctx: OrgContext) {
        const b = ctx.body, [{ list, all, by, masterVersion, lib }, book] = await Promise.all([orgRoles(ctx.orgId, false), skillBook()]), positions = await positionsOf(ctx.orgId), group = str(b.group), q = plain(str(b.q).slice(0, 80)), selected = b.scope === 'selected';
        if (group && (!/^\d{2,4}$/.test(group) || !fromGithub().by.has(group))) throw new HttpError(400, 'Choose a category from the list.');
        if (b.version !== undefined && Number(b.version) !== list.version) throw new HttpError(409, 'The adopted roles changed. Refresh the directory.');
        if (b.masterVersion !== undefined && Number(b.masterVersion) !== masterVersion) throw new HttpError(409, 'The universal roles changed. Refresh the directory.');
        const positionVersion = createHash('sha256').update(JSON.stringify(positions.map((p) => [p.code, p.title, p.places]))).digest('hex').slice(0, 16);
        if (b.positionVersion !== undefined && str(b.positionVersion) !== positionVersion) throw new HttpError(409, 'The selected job roles changed. Refresh the directory.');
        const placed = new Map<string, string[]>(); for (const p of positions) for (const c of p.places) placed.set(c, [...(placed.get(c) ?? []), p.title]);
        const inUse = [...placed.keys()].filter((c) => VERSION.test(c) && !all.some((r) => r.code === c)).flatMap((c) => by.get(c) ?? []);
        const roles = [...all, ...inUse].filter((r) => r.active && isAdopted(r.code, list) && (!selected || placed.has(r.code)) && (!group || r.code.startsWith(group)) && (!q || plain(`${r.code} ${r.name} ${r.alt.join(' ')} ${r.description}`).includes(q))).sort((a, b) => a.code.localeCompare(b.code));
        const offset = Math.max(0, Math.min(roles.length, Math.floor(Number(b.offset) || 0))), limit = Math.max(1, Math.min(250, Math.floor(Number(b.limit) || 150))), page = roles.slice(offset, offset + limit), profiles = await profilesOf(ctx.orgId, page.map((r) => r.code), by, lib);
        return { rows: page.map((r) => ({ ...r, ...facts(r.code, by), jobRoles: placed.get(r.code) ?? [], skillNames: profiles[r.code] ? saySkills(profiles[r.code], book) : '', profile: profiles[r.code] ? shown(lib, r.code, profiles[r.code], by) : null })), total: roles.length, next: offset + page.length < roles.length ? offset + page.length : null, version: list.version, masterVersion, positionVersion, organization: str(ctx.org.data.name) || 'Organization' };
    },
    async history(ctx: OrgContext) {
        const mine = new Set(companies(ctx, await unitsOf(ctx.orgId)).map((u) => u.id)), rows = (await listDocs(`organizations/${ctx.orgId}/hr_role_changes`)).map((d) => ({ id: d.id, action: str(d.data.action), what: str(d.data.what), note: str(d.data.note), at: str(d.data.at), byName: str(d.data.byName), entity: str(d.data.entity) }));
        return { rows: rows.filter((r) => !r.entity || mine.has(r.entity)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200) };
    },
};

export const roleCatalogRoutes = {
    // Groups, what is adopted, the companies and what waits. The roles themselves come by category or by search.
    'POST /api/org/standard-roles/home': [orgRoute('org.standard_roles.home', 'ADM.structure', (ctx) => reading.home(ctx))],
    'POST /api/org/hr/standard-roles/home': [orgRoute('org.hr.standard_roles.home', 'HRM.shell.view', (ctx) => reading.home(ctx))],
    'POST /api/org/standard-roles/list': [orgRoute('org.standard_roles.list', 'ADM.structure', (ctx) => reading.list(ctx))],
    'POST /api/org/hr/standard-roles/list': [orgRoute('org.hr.standard_roles.list', 'HRM.shell.view', (ctx) => reading.list(ctx))],
    // Everything as a table, for the download and for the auditor.
    'POST /api/org/standard-roles/table': [orgRoute('org.standard_roles.table', 'ADM.structure', (ctx) => reading.table(ctx))],
    'POST /api/org/hr/standard-roles/table': [orgRoute('org.hr.standard_roles.table', 'HRM.shell.view', (ctx) => reading.table(ctx))],
    // Level, classification, objective, responsibilities and reporting line of one role, or of a category as a table.
    'POST /api/org/standard-roles/profile': [orgRoute('org.standard_roles.profile', 'ADM.structure', (ctx) => reading.profile(ctx))],
    'POST /api/org/hr/standard-roles/profile': [orgRoute('org.hr.standard_roles.profile', 'HRM.shell.view', (ctx) => reading.profile(ctx))],
    // A senior role in each industry.
    'POST /api/org/standard-roles/versions': [orgRoute('org.standard_roles.versions', 'ADM.structure', (ctx) => reading.versions(ctx))],
    'POST /api/org/hr/standard-roles/versions': [orgRoute('org.hr.standard_roles.versions', 'HRM.shell.view', (ctx) => reading.versions(ctx))],
    // The hierarchy of each function, and one responsibility on all its levels.
    'POST /api/org/standard-roles/hierarchy': [orgRoute('org.standard_roles.hierarchy', 'ADM.structure', (ctx) => reading.hierarchy(ctx))],
    'POST /api/org/hr/standard-roles/hierarchy': [orgRoute('org.hr.standard_roles.hierarchy', 'HRM.shell.view', (ctx) => reading.hierarchy(ctx))],
    'POST /api/org/standard-roles/cascade': [orgRoute('org.standard_roles.cascade', 'ADM.structure', (ctx) => reading.cascade(ctx))],
    'POST /api/org/hr/standard-roles/cascade': [orgRoute('org.hr.standard_roles.cascade', 'HRM.shell.view', (ctx) => reading.cascade(ctx))],
    // The guide of one responsibility, and the whole assessment of a role as a table.
    'POST /api/org/standard-roles/guide': [orgRoute('org.standard_roles.guide', 'ADM.structure', (ctx) => reading.guide(ctx))],
    'POST /api/org/hr/standard-roles/guide': [orgRoute('org.hr.standard_roles.guide', 'HRM.shell.view', (ctx) => reading.guide(ctx))],
    'POST /api/org/standard-roles/assessment': [orgRoute('org.standard_roles.assessment', 'ADM.structure', (ctx) => reading.assessment(ctx))],
    'POST /api/org/hr/standard-roles/assessment': [orgRoute('org.hr.standard_roles.assessment', 'HRM.shell.view', (ctx) => reading.assessment(ctx))],
    'POST /api/org/standard-roles/profiles': [orgRoute('org.standard_roles.profiles', 'ADM.structure', (ctx) => reading.profiles(ctx))],
    'POST /api/org/hr/standard-roles/profiles': [orgRoute('org.hr.standard_roles.profiles', 'HRM.shell.view', (ctx) => reading.profiles(ctx))],
    'POST /api/org/standard-roles/directory': [orgRoute('org.standard_roles.directory', 'ADM.structure', (ctx) => reading.directory(ctx))],
    'POST /api/org/hr/standard-roles/directory': [orgRoute('org.hr.standard_roles.directory', 'HRM.shell.view', (ctx) => reading.directory(ctx))],
    'POST /api/org/standard-roles/history': [orgRoute('org.standard_roles.history', 'ADM.structure', (ctx) => reading.history(ctx))],
    'POST /api/org/hr/standard-roles/history': [orgRoute('org.hr.standard_roles.history', 'HRM.roles.narrow', (ctx) => reading.history(ctx))],
    // Adopt or leave categories and subcategories, switch single roles off or on.
    'POST /api/org/standard-roles/adopt': [
        orgRoute('org.standard_roles.adopt', 'ADM.structure', async (ctx) => {
            const b = ctx.body, { list, doc, by } = await orgRoles(ctx.orgId), g = fromGithub(), subs = g.groups.filter((x) => x.code.length === 4).map((x) => x.code), group = (c: string) => /^\d{2,4}$/.test(c) && g.by.has(c), wide = (v: unknown) => codesIn(v, group).flatMap((c) => subs.filter((s) => s.startsWith(c)));
            if (Number(b.version) !== list.version) throw new HttpError(409, 'Someone else changed the adopted roles. Open them again.');
            const add = wide(b.add), drop = wide(b.drop), offNew = codesIn(b.off, (c) => by.has(c)), back = codesIn(b.on, (c) => by.has(c)), on = Array.from(new Set([...list.on.filter((s) => !drop.includes(s)), ...add])).sort(), off = Array.from(new Set([...list.off.filter((c) => !back.includes(c)), ...offNew])).filter((c) => on.includes(subOf(c))).sort(), next = { ...list, on, off };
            if (JSON.stringify([on, off]) === JSON.stringify([list.on, list.off])) throw new HttpError(400, 'Nothing has changed.');
            const lost = loses(await positionsOf(ctx.orgId), (c) => isAdopted(c, list) && !isAdopted(c, next));
            if (lost.length) throw new HttpError(409, `Still used by your job roles: ${some(lost.map((x) => x.title))}. Place them elsewhere first.`);
            const less = drop.length + offNew.length > 0, note = less ? reason(b) : str(b.note).slice(0, 500), name = (c: string) => by.get(c)?.name ?? g.by.get(c)?.name ?? c;
            await keep(ctx, orgRolesPath(ctx.orgId), doc, { on, off, own: list.own }, 'adopt', [add.length && `Adopted ${some(strs(b.add).map(name))}`, drop.length && `Left ${some(strs(b.drop).map(name))}`, offNew.length && `Switched off ${some(offNew.map(name))}`, back.length && `Switched on ${some(back.map(name))}`].filter(Boolean).join('. '), note);
            return { ok: true };
        }),
    ],
    // A role that the universal list does not have, under a standard subcategory.
    'POST /api/org/standard-roles/own': [
        orgRoute('org.standard_roles.own', 'ADM.structure', async (ctx) => {
            const b = ctx.body, { list, doc, all, by } = await orgRoles(ctx.orgId, false), raw = o(b.role), code = str(raw.code), had = list.own.find((x) => x.code === code), sub = had ? subOf(code) : str(b.sub);
            if (Number(b.version) !== list.version) throw new HttpError(409, 'Someone else changed the adopted roles. Open them again.');
            if (code && !had) throw new HttpError(404, 'Only roles of your organization can be changed here.');
            if (!/^\d{4}$/.test(sub) || !fromGithub().by.has(sub)) throw new HttpError(400, 'Choose the subcategory.');
            let r: ReturnType<typeof cleanRole>; try { r = cleanRole(raw); } catch (e) { throw new HttpError(400, (e as Error).message); }
            const twin = all.find((x) => x.code !== code && plain(x.name) === plain(r.name)); if (twin) throw new HttpError(409, `${twin.name} is already in the list, code ${twin.code}.`);
            const active = raw.active !== false; if (had && had.active && !active) { const lost = loses(await positionsOf(ctx.orgId), (c) => c === code); if (lost.length) throw new HttpError(409, `Still used by your job roles: ${some(lost.map((x) => x.title))}.`); }
            const reserved = code ? [] : await listDocs(`organizations/${ctx.orgId}/hr_role_profiles`), top = Math.max(0, ...list.own.filter((x) => subOf(x.code) === sub).map((x) => Number(x.code.slice(6))), ...reserved.filter((x) => x.id.startsWith(`${sub}-X`)).map((x) => Number(x.id.slice(6)) || 0));
            if (!code && top >= 999) throw new HttpError(400, 'This subcategory has reached its limit of organization role codes.');
            const newCode = code || `${sub}-X${String(top + 1).padStart(2, '0')}`, prior = await getDoc(ownProfilePath(ctx.orgId, newCode)), p = profileIn(b.profile, newCode, by, ownProfile(prior), await skillBook()), next: StdRole = { ...r, code: newCode, ref: 'own', active, own: true, level: p.level, cls: p.cls };
            await keep(ctx, orgRolesPath(ctx.orgId), doc, { on: Array.from(new Set([...list.on, sub])).sort(), off: list.off, own: [...list.own.filter((x) => x.code !== next.code), next].sort((x, y) => x.code.localeCompare(y.code)) }, 'own', `${had ? 'Changed' : 'Added'} ${next.code} ${next.name}: ${next.description}${active ? '' : ', switched off'}. ${LEVELS[p.level].name}, ${CLASSES[p.cls]}. ${p.objective}${had ? `. ${profileChange(ownProfile(prior), p)}` : ''}`, str(b.note).slice(0, 500), [{ path: ownProfilePath(ctx.orgId, newCode), data: { code: newCode, profile: p, before: ownProfile(prior), updatedAt: nowIso(), updatedBy: ctx.uid, updatedByName: nameOf(ctx) } as unknown as Fields, precondition: prior ? { updateTime: prior.updateTime! } : { exists: false } }]);
            return { ok: true, code: next.code };
        }),
    ],
    // Organization-local role and responsibility changes. The MEMS and GitHub catalogues are read only here.
    'POST /api/org/standard-roles/local': [
        orgRoute('org.standard_roles.local', 'ADM.structure', async (ctx) => {
            const b = ctx.body, code = str(b.code), action = str(b.action), { list, doc, all, by, lib } = await orgRoles(ctx.orgId, false), role = ROLE_CODE.test(code) ? by.get(code) : undefined;
            if (Number(b.version) !== list.version) throw new HttpError(409, 'Someone else changed the adopted roles. Open them again.');
            if (!role || !role.active || !isAdopted(code, list)) throw new HttpError(404, 'Choose an adopted role.');
            const path = ownProfilePath(ctx.orgId, code), metadataPath = `${localRolesPath(ctx.orgId)}/${code}`, [prior, meta] = await Promise.all([getDoc(path), getDoc(metadataPath)]), condition = (d: Doc | null) => d ? { updateTime: d.updateTime! } : { exists: false }, now = nowIso();
            let own = list.own, more: Array<{ path: string; data: Fields; precondition: { updateTime: string } | { exists: boolean } }> = [], what = '', note = str(b.note).trim().slice(0, 500);
            if (action === 'save') {
                let value: ReturnType<typeof cleanRole>; try { value = cleanRole(b.role); } catch (e) { throw new HttpError(400, (e as Error).message); }
                const twin = all.find((x) => x.code !== code && plain(x.name) === plain(value.name)); if (twin) throw new HttpError(409, `${twin.name} is already in the list, code ${twin.code}.`);
                const before = ownProfile(prior) ?? (role.own ? null : (await profilesOf(ctx.orgId, [code], by, lib))[code] ?? null), profile = profileIn(b.profile, code, by, before, await skillBook());
                if (role.own) own = list.own.map((x) => x.code === code ? { ...x, ...value, level: profile.level, cls: profile.cls } : x);
                else more.push({ path: metadataPath, data: { code, role: value, level: profile.level, cls: profile.cls, deleted: false, updatedAt: now, updatedBy: ctx.uid } as unknown as Fields, precondition: condition(meta) });
                more.push({ path, data: { code, profile, before: ownProfile(prior), deleted: false, updatedAt: now, updatedBy: ctx.uid, updatedByName: nameOf(ctx) } as unknown as Fields, precondition: condition(prior) });
                what = `Changed our ${code} ${value.name}: ${profileChange(ownProfile(prior), profile)}`;
            } else if (action === 'reset') {
                if (role.own || !role.local) throw new HttpError(409, 'There is no organization copy of this universal role to reset.');
                more = [{ path: metadataPath, data: { code, deleted: true, updatedAt: now, updatedBy: ctx.uid } as unknown as Fields, precondition: condition(meta) }, { path, data: { code, deleted: true, before: ownProfile(prior), updatedAt: now, updatedBy: ctx.uid } as unknown as Fields, precondition: condition(prior) }];
                what = `Removed our copy of ${code} ${role.name}; the universal profile is shown again`;
            } else if (action === 'delete') {
                if (!role.own) throw new HttpError(400, 'A universal role can be switched off or its organization copy reset.');
                note = reason(b); const used = loses(await positionsOf(ctx.orgId), (c) => c === code); if (used.length) throw new HttpError(409, `Still used by your job roles: ${some(used.map((x) => x.title))}.`);
                const refs = (await listDocs(`organizations/${ctx.orgId}/hr_role_profiles`)).filter((x) => x.id !== code).filter((x) => { const p = ownProfile(x); return p && [...p.up, ...p.peer, ...p.down].includes(code); });
                if (refs.length) throw new HttpError(409, `Other organization profiles refer to this role: ${some(refs.map((x) => by.get(x.id)?.name ?? x.id))}.`);
                own = list.own.filter((x) => x.code !== code); more = [{ path, data: { code, deleted: true, before: ownProfile(prior), updatedAt: now, updatedBy: ctx.uid } as unknown as Fields, precondition: condition(prior) }]; what = `Removed our role ${code} ${role.name}`;
            } else throw new HttpError(400, 'Choose how to change this role.');
            await keep(ctx, orgRolesPath(ctx.orgId), doc, { on: list.on, off: list.off.filter((x) => action !== 'delete' || x !== code), own }, `local_${action}`, what, note, more);
            return { ok: true, code };
        }),
    ],
    // Likely standard roles for job roles without one, or for a title being typed.
    'POST /api/org/standard-roles/suggest': [
        orgRoute('org.standard_roles.suggest', 'ADM.structure', async (ctx) => {
            await rateLimit('role-suggest', ctx.uid, 300, 3600);
            const { list, all, by, lib } = await orgRoles(ctx.orgId), pool = all.filter((r) => r.active && !list.off.includes(r.code)), out = (title: string) => suggestIn(pool, title, by, lib).map((x) => ({ ...facts(x.role.code, by), sure: x.sure, adopted: isAdopted(x.role.code, list) })), title = str(ctx.body.title).slice(0, 80);
            if (title) return { rows: [{ code: '', title, best: out(title) }], version: list.version };
            return { rows: (await positionsOf(ctx.orgId)).filter((p) => !p.places.length).slice(0, 200).map((p) => ({ code: p.code, title: p.title, best: out(p.title) })), version: list.version };
        }),
    ],
    // Places job roles. Subcategories that are not adopted yet are adopted with it, by the same administrator.
    'POST /api/org/standard-roles/place': [
        orgRoute('org.standard_roles.place', 'ADM.structure', async (ctx) => {
            const b = ctx.body, { list, doc, by } = await orgRoles(ctx.orgId), positions = await positionsOf(ctx.orgId), items = objs(b.items).map((x) => ({ code: str(x.code), roles: strs(x.roles) })), now = nowIso();
            if (Number(b.version) !== list.version) throw new HttpError(409, 'Someone else changed the adopted roles. Open them again.');
            if (!items.length || items.length > 200 || new Set(items.map((x) => x.code)).size !== items.length) throw new HttpError(400, 'Choose the job roles to place.');
            if (b.sure !== true) throw new HttpError(400, 'Confirm that you checked them.');
            const more = items.map((x) => {
                const p = positions.find((y) => y.code === x.code); if (!p) throw new HttpError(404, 'Job role not found.');
                if (!x.roles.length || x.roles.length > MAX_PLACES || new Set(x.roles).size !== x.roles.length || x.roles.some((c) => !by.get(c)?.active || list.off.includes(c) || list.off.includes(generalOf(c)))) throw new HttpError(400, `${p.title}: choose one main standard role and up to ${MAX_PLACES - 1} others that are in use.`);
                return { path: `organizations/${ctx.orgId}/positions/${p.code}`, data: { ...p.doc.data, standardRoles: x.roles, updatedAt: now, updatedBy: ctx.uid } as Fields, precondition: { updateTime: p.doc.updateTime! } };
            }), on = Array.from(new Set([...list.on, ...items.flatMap((x) => x.roles.map(subOf))])).sort();
            await keep(ctx, orgRolesPath(ctx.orgId), doc, { on, off: list.off, own: list.own }, 'place', items.map((x) => `${positions.find((y) => y.code === x.code)!.title}: ${x.roles.map((c) => `${c} ${by.get(c)!.name}`).join(' + ')}`).join('; '), str(b.note).slice(0, 500), more);
            return { ok: true, adopted: on.length - list.on.length };
        }),
    ],
    // One company: HR proposes what it does not use, an administrator confirms.
    'POST /api/org/standard-roles/narrow': [
        orgRoute('org.standard_roles.narrow', 'HRM.roles.narrow', async (ctx) => {
            const b = ctx.body, units = await unitsOf(ctx.orgId), u = companies(ctx, units).find((x) => x.id === str(b.entity)); if (!u) throw new HttpError(403, 'You can only narrow the roles of your own company.');
            const { list, by } = await orgRoles(ctx.orgId), doc = await getDoc(companyPath(ctx.orgId, u.id)), was = strs(doc?.data.off), note = reason(b);
            if ((Number(doc?.data.version) || 0) !== Number(b.version)) throw new HttpError(409, 'Someone else changed this company. Open it again.');
            if (str(o(doc?.data.proposal).by) && str(o(doc?.data.proposal).by) !== ctx.uid) throw new HttpError(409, 'Another proposal of this company waits for a decision.');
            const off = codesIn(b.off, (c) => (/^\d{4}$/.test(c) ? list.on.includes(c) : by.has(c))).sort(); if (JSON.stringify(off) === JSON.stringify([...was].sort())) throw new HttpError(400, 'Nothing has changed.');
            await needFree(ctx, units, u, off);
            await keep(ctx, companyPath(ctx.orgId, u.id), doc, { entity: u.id, off: was, returned: '', proposal: { off, by: ctx.uid, byName: nameOf(ctx), at: nowIso(), note } }, 'narrow_proposed', `${u.name}: not used ${some(off.filter((c) => !was.includes(c)).map((c) => by.get(c)?.name ?? fromGithub().by.get(c)?.name ?? c)) || 'nothing more'}; used again ${some(was.filter((c) => !off.includes(c)).map((c) => by.get(c)?.name ?? fromGithub().by.get(c)?.name ?? c)) || 'nothing'}`, note);
            return { ok: true };
        }),
    ],
    'POST /api/org/standard-roles/decide': [
        orgRoute('org.standard_roles.decide', 'ADM.structure', async (ctx) => {
            const b = ctx.body, units = await unitsOf(ctx.orgId), u = units.get(str(b.entity)), doc = u ? await getDoc(companyPath(ctx.orgId, u.id)) : null, p = o(doc?.data.proposal), yes = b.approve === true; if (!u || !doc || !str(p.by)) throw new HttpError(404, 'No proposal waits here.');
            if (Number(doc.data.version) !== Number(b.version)) throw new HttpError(409, 'This proposal has changed. Open it again.');
            if (str(p.by) === ctx.uid) { if (ctx.testMode !== true) throw new HttpError(403, 'You proposed this, so another administrator decides.'); bypass(ctx, 'org.roles.narrow_own'); }
            const note = yes ? str(b.note).slice(0, 500) : reason(b), off = strs(p.off); if (yes) await needFree(ctx, units, u, off);
            await keep(ctx, companyPath(ctx.orgId, u.id), doc, { entity: u.id, off: yes ? off : strs(doc.data.off), proposal: null, returned: yes ? '' : note }, yes ? 'narrow_confirmed' : 'narrow_returned', `${u.name}, proposed by ${str(p.byName)}: ${off.length} not used`, note);
            return { ok: true };
        }),
    ],
    // ----- MEMS Admin -----
    'POST /api/admin/hr/roles/get': [staff('admin.hr.roles.get', 'read', async (ctx) => roleAdmin.get(ctx))],
    'POST /api/admin/hr/roles/history': [staff('admin.hr.roles.history', 'read', async (ctx) => roleAdmin.history(ctx))],
    'POST /api/admin/hr/roles/profile': [staff('admin.hr.roles.profile', 'read', async (ctx) => roleAdmin.profile(ctx))],
    'POST /api/admin/hr/roles/profile-save': [staff('admin.hr.roles.profile_save', 'write', async (ctx) => roleAdmin.saveProfile(ctx))],
    'POST /api/admin/hr/roles/guide': [staff('admin.hr.roles.guide', 'read', async (ctx) => roleAdmin.guide(ctx))],
    'POST /api/admin/hr/roles/skills': [staff('admin.hr.roles.skills', 'read', async () => roleAdmin.skills())],
    'POST /api/admin/hr/roles/library': [staff('admin.hr.roles.library', 'read', async (ctx) => roleAdmin.library(ctx))],
    'POST /api/admin/hr/roles/library-save': [staff('admin.hr.roles.library_save', 'write', async (ctx) => roleAdmin.saveLibrary(ctx))],
    'POST /api/admin/hr/roles/kpi-master': [staff('admin.hr.roles.kpi_master', 'read', async (ctx) => roleAdmin.kpiMaster(ctx))],
    'POST /api/admin/hr/roles/kpi-master-save': [staff('admin.hr.roles.kpi_master_save', 'write', async (ctx) => roleAdmin.saveKpiMaster(ctx))],
    'POST /api/admin/hr/roles/save': [staff('admin.hr.roles.save', 'write', async (ctx) => roleAdmin.save(ctx))],
};
/** Which parts of a profile a change touched, in words for the history. */
function profileChange(a: RoleProfile | null, b: RoleProfile): string {
    if (!a) return 'Profile added'; const same = (x: unknown, y: unknown) => JSON.stringify(x ?? []) === JSON.stringify(y ?? []);
    const l = [a.level !== b.level && 'level', a.cls !== b.cls && 'classification', a.objective !== b.objective && 'objective', ...Object.keys(SECTIONS).map((k) => !same(a.parts[k], b.parts[k]) && SECTIONS[k].toLowerCase()), !same(a.guides, b.guides) && 'guides', !same(a.skills ?? '', b.skills ?? '') && 'core skills', !same([a.up, a.peer, a.down], [b.up, b.peer, b.down]) && 'reporting line'].filter(Boolean);
    return l.length ? `Profile changed: ${l.join(', ')}` : 'Profile unchanged';
}
/** A company keeps every standard role that its people hold. */
async function needFree(ctx: OrgContext, units: Map<string, Unit>, u: Unit, off: string[]): Promise<void> {
    const [positions, held] = await Promise.all([positionsOf(ctx.orgId), heldBy(ctx.orgId, units, u.id)]), lost = loses(positions.filter((p) => held.has(p.code)), (c) => !fitsCompany(c, off));
    if (lost.length) throw new HttpError(409, `People of ${u.name} hold these job roles: ${some(lost.map((x) => x.title))}. Their universal roles stay in use.`);
}

type Staff = Pick<StaffContext, 'uid' | 'body' | 'actor' | 'meta'>;

/** Reject deletion of KPIs that the maturity master, personal duties or other KPI parents use. */
async function protectKpiRemovals(before: KpiEntries, after: KpiEntries): Promise<void> {
    const removed = Object.keys(before).filter((key) => !after[key]); if (!removed.length) return;
    const { publishedMaturityCatalog } = await import('./maturityMaster');
    const { KPIS_OF } = await import('./maturityPersonal');
    const catalog = (await publishedMaturityCatalog()).catalog;
    const used = new Set([...catalog.programs.flatMap((p) => p.criteria.flatMap((c) => c.kpis ?? [])), ...Object.values(KPIS_OF).flat(), ...KPI_LINKS.filter((x) => x.state === 'linked').map((x) => x.kpi), ...Object.values(after).map((e) => e.f.parent?.[0] ?? '')]);
    const orgs = await listDocs('organizations');
    for (let i = 0; i < orgs.length; i += 20) {
        const programs = (await Promise.all(orgs.slice(i, i + 20).map((org) => listDocs(`organizations/${org.id}/maturity_own_programs`)))).flat();
        for (const doc of programs) {
            try {
                const raw = doc.data.programPack ? gunzipSync(Buffer.from(str(doc.data.programPack), 'base64')).toString('utf8') : str(doc.data.programJson);
                const program = JSON.parse(raw) as { criteria?: Array<{ kpis?: string[] }> };
                for (const criterion of program.criteria ?? []) for (const key of criterion.kpis ?? []) used.add(key);
            } catch { throw new HttpError(409, 'An organization program could not be checked. No KPIs were removed.'); }
        }
    }
    const blocked = removed.filter((key) => used.has(key));
    if (blocked.length) throw new HttpError(409, `These KPIs are still linked to maturity, a module or another KPI: ${blocked.slice(0, 20).join(', ')}. Remove the links first.`);
}

async function saveKpiCatalog(ctx: Staff, m: Master, s: Awaited<ReturnType<typeof storedLibrary>>[string], source: KpiSource, chosen: KpiEntries, mode: 'update' | 'replace' | 'clear' | 'sync', note: string) {
    const plan = reconcileKpis(source.entries, s.items, chosen);
    const entries = mode === 'replace' || mode === 'clear' ? chosen : plan.entries;
    if (mode === 'replace' || mode === 'clear') {
        const missingEdits = Object.entries(s.items).filter(([key, value]) => value.edited && !entries[key]).map(([key]) => key);
        if (missingEdits.length) throw new HttpError(409, `Resolve existing Admin edits first: ${missingEdits.slice(0, 20).join(', ')}.`);
        await protectKpiRemovals(source.entries, entries);
    }
    checkKpiParents(entries);
    const pending = mode === 'replace' || mode === 'clear' ? [] : plan.pending;
    const saved = await publishGithubKpis(source, entries);
    const items = storedKpis(entries, s.items, pending, true);
    const changedKeys = [...new Set([...Object.keys(source.entries), ...Object.keys(entries)])].filter((key) => !source.entries[key] || !entries[key] || entryStamp(source.entries[key]) !== entryStamp(entries[key]));
    const recorded = changedKeys.slice(0, 20);
    try {
        await change(m.index, m.docs, m.stored, m.levels, [], { uid: ctx.uid, name: str(ctx.actor.email) || 'MEMS Admin' },
            { action: `kpi_master_${mode}`, note: `${Object.keys(entries).length} KPIs; ${changedKeys.length} changed; ${pending.length} older edits need a decision. ${note}`.trim(), before: { sha: source.sha, entries: recorded.map((key) => source.entries[key] ?? null) }, after: { sha: saved.sha, entries: recorded.map((key) => entries[key] ?? null) } },
            str(m.index?.data.release), [{ path: libraryPath('kpis'), data: { ...packLibrary(items), githubMaster: true, githubSha: saved.sha }, precondition: s.doc ? { updateTime: s.doc.updateTime! } : { exists: false } }]);
    } catch (e) {
        if (saved.changed) {
            await audit([{ category: 'hr', action: 'kpi_master.sync_failed', actor: ctx.actor, meta: ctx.meta, details: `GitHub revision ${saved.sha} was saved; database synchronization failed.` }]).catch(() => undefined);
            throw new HttpError(409, 'The KPI master was saved to GitHub, but the database changed before synchronization. Use Sync from GitHub.');
        }
        throw e;
    }
    await audit([{ category: 'hr', action: `kpi_master.${mode}`, actor: ctx.actor, meta: ctx.meta, target: { type: 'role_library', id: 'kpis', label: 'KPI master' }, details: `${Object.keys(entries).length} KPIs; ${pending.length} pending; GitHub ${saved.sha}. ${note}`.slice(0, 1000) }]);
    return { ok: true, count: Object.keys(entries).length, pending, sha: saved.sha };
}

export const roleAdmin = {
    async get(ctx: Staff) {
        const m = await masterRoles(ctx.body.fresh === true), group = str(ctx.body.group), q = str(ctx.body.q).slice(0, 80), stored = Object.values(m.stored).flat(), waiting = stored.filter((x) => x.offer), pool = ctx.body.waiting === true ? waiting : group ? stored.filter((x) => x.code.startsWith(group)) : stored;
        const count: Record<string, number> = {}; for (const r of stored) count[subOf(r.code)] = (count[subOf(r.code)] ?? 0) + 1;
        return { groups: fromGithub().groups.map((g) => ({ ...g, total: g.code.length === 4 ? count[g.code] ?? 0 : 0 })), rows: (q ? findRoles(pool, q, 100) : group || ctx.body.waiting === true ? pool.slice(0, 400) : []).map((x) => ({ ...x, level: m.by.get(x.code)?.level ?? '', cls: m.by.get(x.code)?.cls ?? '' })), noProfile: m.roles.filter((x) => !x.level).length, total: stored.length, waiting: waiting.length, version: m.version, updatedAt: str(m.index?.data.updatedAt), updatedByName: str(m.index?.data.updatedByName) };
    },
    async history(ctx: Staff) {
        const code = str(ctx.body.code); return { changes: (await listDocs(`${INDEX}/changes`)).map((d) => d.data).filter((d) => !code || str(d.code) === code).sort((a, b) => Number(b.version) - Number(a.version)).slice(0, 100) };
    },
    async save(ctx: Staff) {
        await rateLimit('role-catalog', ctx.uid, 300, 3600);
        const m = await masterRoles(true), raw = o(ctx.body.role), code = str(raw.code), act = str(ctx.body.action), sub = code ? subOf(code) : str(ctx.body.sub), cat = catOf(sub), items = m.stored[cat], had = items?.find((x) => x.code === code) ?? null, note = str(ctx.body.note).trim().slice(0, 300);
        if (Number(ctx.body.version) !== m.version) throw new HttpError(409, 'Someone else changed the roles. Open them again.');
        if (!items || !/^\d{4}$/.test(sub) || !fromGithub().by.has(sub)) throw new HttpError(400, 'Choose the subcategory.');
        if (code && !had) throw new HttpError(404, 'This role was not found.');
        let next: Stored, what = act;
        if (act === 'accept' || act === 'keep') { if (!had?.offer) throw new HttpError(409, 'No GitHub version waits here.'); next = act === 'accept' ? { ...had, ...had.offer, edited: false, offer: null } : { ...had, offer: null }; } else if (act === 'save') {
            let r: ReturnType<typeof cleanRole>; try { r = cleanRole(raw); } catch (e) { throw new HttpError(400, (e as Error).message); }
            const used = [...items, ...fromGithub().roles[cat]].filter((x) => subOf(x.code) === sub).map((x) => Number(x.code.slice(5))), twin = m.roles.find((x) => x.code !== code && subOf(x.code) === sub && plain(x.name) === plain(r.name)); if (twin) throw new HttpError(409, `${twin.name} is already in this subcategory.`);
            next = had ? { ...had, ...r, active: raw.active !== false, edited: had.from === 'github' } : { ...r, code: `${sub}-${String(Math.max(0, ...used) + 1).padStart(3, '0')}`, ref: 'mems', active: true, base: '', edited: false, from: 'admin', offer: null }; what = had ? 'changed' : 'added';
            if (had && mark(had) === mark(next)) throw new HttpError(400, 'Nothing has changed.');
        } else throw new HttpError(400, 'Unknown action.');
        await change(m.index, m.docs, { ...m.stored, [cat]: [...items.filter((x) => x.code !== next.code), next].sort((a, b) => a.code.localeCompare(b.code)) }, m.levels, [cat], { uid: ctx.uid, name: str(ctx.actor.email) || 'MEMS Admin' }, { action: what, note, code: next.code, before: had ? core(had) : null, after: core(next) }, str(m.index?.data.release));
        const say = (r: StdRole) => `${r.name} | ${AREAS[r.area]} | ${r.description} | ${r.active ? 'on' : 'off'}`;
        await audit([{ category: 'hr', action: `role_catalog.${what}`, actor: ctx.actor, meta: ctx.meta, target: { type: 'standard_role', id: next.code, label: next.name }, details: `${had ? say(had) : 'new'} -> ${say(next)}${note ? `. ${note}` : ''}`.slice(0, 1000) }]);
        return { ok: true, code: next.code };
    },
    async profile(ctx: Staff) {
        const code = str(ctx.body.code), m = await masterRoles(true), r = m.by.get(code); if (!r) throw new HttpError(404, 'This role was not found.');
        const [{ item }, lib, book] = await Promise.all([storedProfile(code), libraryOf(m.version), skillBook()]);
        return { code, name: r.name, version: m.version, edited: item?.edited === true, profile: item ? shown(lib, code, item, m.by, book) : null, offer: item?.offer ? shown(lib, code, item.offer, m.by, book) : null };
    },
    /** The HR skills catalog, to choose from. */
    async skills() { const b = await skillBook(); return { skills: [...b.by.values()].filter((s) => b.open.has(s.code)) }; },
    async guide(ctx: Staff) {
        const code = str(ctx.body.code), m = await masterRoles(); if (!m.by.has(code)) throw new HttpError(404, 'This role was not found.');
        const [{ item }, lib] = await Promise.all([storedProfile(code), libraryOf(m.version)]); return guideFor(lib, code, item, str(ctx.body.item));
    },
    /** The library behind the guides: the kinds, and the entries of one kind. */
    async library(ctx: Staff) {
        const m = await masterRoles(true), all = await storedLibrary(), kind = str(ctx.body.kind), s = has(all, kind) ? all[kind] : undefined;
        if (kind === 'kpis') await audit([{ category: 'hr', action: 'kpi_master.read', actor: ctx.actor, meta: ctx.meta, details: 'Opened the KPI library.' }]);
        return { version: m.version, kinds: Object.entries(KINDS).map(([key, name]) => ({ key, name, total: Object.keys(all[key].items).length, waiting: Object.values(all[key].items).filter((x) => x.offer).length })), rows: s ? Object.values(s.items).map((x) => ({ ...plainEntry(x), edited: x.edited, offer: x.offer })) : [] };
    },
    async kpiMaster(ctx: Staff) {
        const [m, source] = await Promise.all([masterRoles(true), githubKpis()]), all = await storedLibrary();
        const plan = reconcileKpis(source.entries, all.kpis.items), pending = plan.pending;
        const carried = Object.keys(plan.entries).filter((key) => source.entries[key] && entryStamp(plan.entries[key]) !== entryStamp(source.entries[key]));
        const first = Object.values(source.entries)[0] ?? Object.values(parseLibrary(libraryText('kpis')))[0];
        const purpose = ['view', 'export', 'sample'].includes(str(ctx.body.purpose)) ? str(ctx.body.purpose) : 'view';
        await audit([{ category: 'hr', action: `kpi_master.${purpose}`, actor: ctx.actor, meta: ctx.meta, details: `Read GitHub KPI master ${source.sha}.` }]);
        return { version: m.version, sha: source.sha, json: kpiPackage(source.entries), sample: kpiPackage(first ? { [first.key]: first } : {}), pending, carried };
    },
    async saveKpiMaster(ctx: Staff) {
        await rateLimit('role-catalog', ctx.uid, 300, 3600);
        const b = ctx.body, mode = str(b.mode), note = str(b.note).trim().slice(0, 300), m = await masterRoles(true), s = (await storedLibrary()).kpis;
        if (!['update', 'replace', 'clear', 'sync'].includes(mode)) throw new HttpError(400, 'Choose how to update the KPI master.');
        if (Number(b.version) !== m.version) throw new HttpError(409, 'The KPI library changed. Open it again.');
        const source = await githubKpis();
        if (str(b.sha) !== source.sha) throw new HttpError(409, 'The KPI master changed in GitHub. Download it again.');
        if (mode === 'replace' && b.confirm !== 'REPLACE KPIS') throw new HttpError(400, 'Type REPLACE KPIS to confirm.');
        if (mode === 'clear' && b.confirm !== 'CLEAR KPIS') throw new HttpError(400, 'Type CLEAR KPIS to confirm.');
        let entries: KpiEntries = {};
        if (mode === 'update' || mode === 'replace') {
            const json = str(b.json); if (!json || Buffer.byteLength(json) > 1_000_000) throw new HttpError(400, 'Choose a KPI JSON file under 1 MB.');
            entries = readKpiPackage(json); if (!Object.keys(entries).length) throw new HttpError(400, 'The file must contain at least one KPI.');
        }
        return saveKpiCatalog(ctx, m, s, source, entries, mode as 'update' | 'replace' | 'clear' | 'sync', note);
    },
    async saveLibrary(ctx: Staff) {
        await rateLimit('role-catalog', ctx.uid, 300, 3600);
        const b = ctx.body, kind = str(b.kind), key = str(b.key), act = str(b.action), note = str(b.note).trim().slice(0, 300), m = await masterRoles(true), s = has(SHAPE, kind) ? (await storedLibrary())[kind] : undefined, had = s && has(s.items, key) ? s.items[key] : undefined; if (!s || !had) throw new HttpError(404, 'This entry was not found.');
        if (Number(b.version) !== m.version) throw new HttpError(409, 'Someone else changed the roles. Open them again.');
        let next = had;
        if (act === 'accept' || act === 'keep') { if (!had.offer) throw new HttpError(409, 'No GitHub version waits here.'); next = act === 'accept' ? { ...had.offer, base: had.base, edited: false, offer: null } : { ...had, offer: null }; } else if (act === 'save') {
            try { next = { ...plainEntry(cleanEntry(kind, had, b.entry)), base: had.base, edited: true, offer: had.offer }; } catch (e) { throw new HttpError(400, (e as Error).message); }
            if (kind === 'industries') { const book = await skillBook(), was = unpackSkills(had.f.sk?.[0]); if (unpackSkills(next.f.sk[0]).some((c) => !book.open.has(c) && !was.includes(c))) throw new HttpError(400, 'Choose core skills from the HR skills catalog.'); }
            if (entryStamp(next) === entryStamp(had) && !(kind === 'kpis' && had.edited)) throw new HttpError(400, 'Nothing has changed.');
        } else throw new HttpError(400, 'Unknown action.');
        const said = `${KINDS[kind]}, ${had.title}`;
        if (kind === 'kpis') {
            if (next.f.area?.[0] !== key.slice(0, 3)) throw new HttpError(400, `${key}: the area must agree with its code.`);
            const source = await githubKpis(), remote = source.entries[key];
            if ((!remote && !(had.edited && act === 'save')) || (remote && (had.offer ? entryStamp(had.offer) !== entryStamp(remote) : had.base !== entryStamp(remote)))) throw new HttpError(409, 'The KPI in GitHub changed. Sync from GitHub and review it first.');
            return saveKpiCatalog(ctx, m, s, source, { [key]: plainEntry(next) }, 'update', [said, note].filter(Boolean).join('. '));
        }
        await change(m.index, m.docs, m.stored, m.levels, [], { uid: ctx.uid, name: str(ctx.actor.email) || 'MEMS Admin' }, { action: `library_${act}`, note: [said, note].filter(Boolean).join('. '), code: key, before: plainEntry(had), after: plainEntry(next) }, str(m.index?.data.release), [{ path: libraryPath(kind), data: packLibrary({ ...s.items, [key]: next }), precondition: { updateTime: s.doc!.updateTime! } }]);
        await audit([{ category: 'hr', action: `role_library.${act}`, actor: ctx.actor, meta: ctx.meta, target: { type: 'role_library', id: `${kind}/${key}`, label: next.title }, details: `${said}${note ? `. ${note}` : ''}`.slice(0, 1000) }]);
        return { ok: true };
    },
    async saveProfile(ctx: Staff) {
        await rateLimit('role-catalog', ctx.uid, 300, 3600);
        const b = ctx.body, code = str(b.code), act = str(b.action), note = str(b.note).trim().slice(0, 300), m = await masterRoles(true), r = m.by.get(code); if (!r) throw new HttpError(404, 'This role was not found.');
        if (Number(b.version) !== m.version) throw new HttpError(409, 'Someone else changed the roles. Open them again.');
        const { doc, items, item } = await storedProfile(code), cat = catOf(code); let next: StoredProfile;
        if (act === 'accept' || act === 'keep') { if (!item?.offer) throw new HttpError(409, 'No GitHub version waits here.'); next = act === 'accept' ? { ...item.offer, base: item.base, edited: false, offer: null } : { ...item, offer: null }; } else if (act === 'save') {
            const p = profileIn(b.profile, code, m.by, item, await skillBook()); if (item && stamp(item) === stamp(p)) throw new HttpError(400, 'Nothing has changed.');
            next = { ...bare(p), base: item?.base ?? '', edited: true, offer: item?.offer ?? null };
        } else throw new HttpError(400, 'Unknown action.');
        const said = `${act === 'save' ? profileChange(item, next) : act === 'accept' ? 'GitHub version used' : 'Kept as it is'}`, levels = { ...m.levels, [cat]: { ...m.levels[cat], [code]: [next.level, next.cls] as [string, string] } };
        await change(m.index, m.docs, m.stored, levels, [cat], { uid: ctx.uid, name: str(ctx.actor.email) || 'MEMS Admin' }, { action: `profile_${act}`, note: [said, note].filter(Boolean).join('. '), code, before: item ? bare(item) : null, after: bare(next) }, str(m.index?.data.release), [{ path: profilePath(subOf(code)), data: packProfiles({ ...items, [code]: next }), precondition: doc ? { updateTime: doc.updateTime! } : { exists: false } }]);
        await audit([{ category: 'hr', action: `role_profile.${act}`, actor: ctx.actor, meta: ctx.meta, target: { type: 'standard_role', id: code, label: r.name }, details: `${said}. ${LEVELS[next.level].name}, ${CLASSES[next.cls]}. ${next.objective}${note ? `. ${note}` : ''}`.slice(0, 1000) }]);
        return { ok: true, code };
    },
};
