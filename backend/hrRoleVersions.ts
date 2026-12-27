import { getDoc, isObj, str } from './core';
import { HR_SKILL_EXPANDED } from './hrSkillsExpanded';
import { industrySectionOf } from './industryCatalog';
import type { StdRole } from '../src/shared/roleCatalog';
import type { Library } from '../src/shared/roleGuide';
import { baseOf, fitsIndustry, functionsOf, industryOf, versionCode, versionName } from '../src/shared/roleIndustry';
import type { SkillView } from '../src/shared/roleSkills';

// ---------------------------------------------------------------------------
// Industry versions of senior roles, and the skills that a role may name.
//
//   src/shared/roleIndustry.ts                                 how a general profile becomes the one of an industry
//   hr_role_library/industries, functions                      what it is put together from
//   module_workspaces/HRM/metadata/skillsMaster                the only source of core skills (backend/hrSkillsExpanded.ts in GitHub)
// ---------------------------------------------------------------------------

/** A version as a role of the list: it follows the general role in everything but its name and its field. */
export const versionRole = (lib: Library, g: StdRole, ind: string): StdRole => ({ ...g, code: versionCode(lib, g.code, ind), name: versionName(lib, g.name, ind), description: `${g.description.replace(/\.$/, '')}. Field: ${lib.industries[ind].title}.`, alt: g.alt.slice(0, 4).map((x) => `${x} ${lib.industries[ind].title}`.replace(/[,;]/g, '')), local: false, versions: false });
/** Roles by code. A version is made when it is asked for, so nobody has to store tens of thousands of them. */
export class RoleMap extends Map<string, StdRole> {
    private lib: Library = {};
    static of(list: StdRole[], lib: Library): RoleMap { const m = new RoleMap(list.map((r) => [r.code, r])); m.lib = lib; return m; }
    get(code: string): StdRole | undefined {
        const r = super.get(code), base = baseOf(code); if (r || base === code) return r;
        const g = super.get(base), ind = industryOf(code); return g && !g.own && fitsIndustry(this.lib, base, ind) ? versionRole(this.lib, g, ind) : undefined;
    }
    has(code: string): boolean { return this.get(code) !== undefined; }
}
/** General roles that have industry versions say so. */
export const markVersions = (l: StdRole[], lib: Library): StdRole[] => { const f = functionsOf(lib); return l.map((r) => (f.has(r.code) ? { ...r, versions: true } : r)); };
/** The industry of an organization as the library knows it: its own entry, or only its section. */
export function ownIndustry(lib: Library, code: string): { key: string; section: string } {
    const m = /^IND-([A-V])-(\d{3})$/.exec(code), key = m ? `${m[1]}${m[2].slice(1)}` : ''; return { key: m?.[2][0] === '0' && Object.prototype.hasOwnProperty.call(lib.industries ?? {}, key) ? key : '', section: industrySectionOf(code).slice(-1) };
}

export interface SkillBook { by: Map<string, SkillView>; /** Skills that may be chosen now. */ open: Set<string> }
let kept: { at: number; book: SkillBook } | null = null;
/** The HR skills master in use. A skill that HR switched off stays in the profile and is not shown. */
export async function skillBook(): Promise<SkillBook> {
    if (kept && Date.now() - kept.at < 60_000) return kept.book;
    const by = new Map<string, SkillView>(HR_SKILL_EXPANDED.map((s) => [s.code, { code: s.code, label: s.label, category: s.category, subcategory: s.subcategory }])), doc = await getDoc('module_workspaces/HRM/metadata/skillsMaster'), saved = (Array.isArray(doc?.data.items) ? doc.data.items : []).filter(isObj), open = new Set<string>(saved.length ? [] : by.keys());
    for (const x of saved) { const code = str(x.code); if (x.active === false || x.selectable === false) { by.delete(code); continue; } by.set(code, { code, label: str(x.label) || by.get(code)?.label || code, category: str(x.category) || by.get(code)?.category || '', subcategory: str(x.subcategory) || by.get(code)?.subcategory || '' }); open.add(code); }
    const book = { by, open }; kept = { at: Date.now(), book }; return book;
}
