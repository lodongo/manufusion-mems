/**
 * Universal roles: categories and subcategories of the International Standard Classification of Occupations (ISCO-08),
 * with the occupations of the European Commission's ESCO list and roles added by MEMS under them. Separate from skills.
 *
 *   72          category
 *   7233        subcategory
 *   7233-018    standard role
 *   1120-002-H21  industry version of a senior role (roleIndustry.ts)
 *   7233-X01    role that an organization added itself
 *
 * An organization adopts subcategories, switches single roles off, and places each of its job roles (ROL_) under one main
 * standard role and up to four more. A company of the organization may narrow the adopted list.
 */
type Obj = Record<string, unknown>;
const txt = (v: unknown, n = 400) => String(v ?? '').replace(/[\u0000-\u001F\u007F|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x ?? '')).filter(Boolean) : []);

/** The kind of work a role belongs to. Projects, reports and filters use it across the standard groups. */
export const AREAS: Record<string, string> = {
    PROD: 'Production and use', MAINT: 'Maintenance', ENG: 'Engineering and design', SAFE: 'Safety and environment', QUAL: 'Quality', PROC: 'Procurement', FIN: 'Finance', ASSET: 'Asset management', IT: 'IT and automation', PLAN: 'Planning', HR: 'People and training', LEGAL: 'Legal',
    LEAD: 'Management and projects', LOG: 'Stores and logistics', TRANS: 'Transport', SALES: 'Sales and marketing', CUST: 'Customer service', ADMIN: 'Office and records', FACIL: 'Buildings and cleaning', SECUR: 'Security and defence', BUILD: 'Construction', ENER: 'Power, water and steam', MINE: 'Mining, oil and gas',
    AGRI: 'Farming, forestry and fishing', HEALTH: 'Health', EDU: 'Education', SCI: 'Science and research', HOSP: 'Food service and travel', MEDIA: 'Arts, media and sport', SOC: 'Community and faith', GOV: 'Government', CRAFT: 'Crafts', PERS: 'Personal services',
};
export const EDU: Record<string, string> = { '1': 'Primary school', '2': 'Secondary school or trade', '3': 'Certificate or diploma', '4': 'Degree or higher' };

export interface Group { code: string; name: string; description: string }
export interface StdRole { code: string; name: string; description: string; alt: string[]; area: string; edu: string; licence: boolean; hazard: boolean; /** ESCO reference, or `mems`. */ ref: string; active: boolean; own?: boolean; /** This organization has its own copy of a standard role. */ local?: boolean; /** Level and technical classification, from the profile of the role (roleProfile.ts). */ level?: string; cls?: string; /** This general role has industry versions. */ versions?: boolean }
export const ROLE_CODE = /^\d{4}-(\d{3}(-[A-V]\d{2})?|X\d{2,3})$/;
/** The general role behind an industry version (roleIndustry.ts). Every other code stands for itself. */
export const generalOf = (code: string) => (/^\d{4}-\d{3}-/.test(code) ? code.slice(0, 8) : code);
export const subOf = (code: string) => code.slice(0, 4);
export const catOf = (code: string) => code.slice(0, 2);
export const MAX_PLACES = 5;

export function parseGroups(text: string): Group[] {
    return text.split('\n').filter(Boolean).map((l, i) => { const [code, name, description] = l.split('|'); if (!/^\d{1,4}$/.test(code) || !name) throw new Error(`Role groups, line ${i + 1} is not readable.`); return { code, name, description: description ?? '' }; });
}
export function parseRoles(text: string): StdRole[] {
    return text.split('\n').filter(Boolean).map((l, i) => {
        const p = l.split('|'); if (p.length !== 8 || !/^\d{4}-\d{3}$/.test(p[0]) || !p[1] || !AREAS[p[2]] || !EDU[p[3]]) throw new Error(`Roles, line ${i + 1} (${p[0]}) is not readable.`);
        return { code: p[0], name: p[1], area: p[2], edu: p[3], licence: p[4].includes('L'), hazard: p[4].includes('H'), ref: p[5], alt: p[6].split(';').filter(Boolean), description: p[7], active: true };
    });
}
/** What a person typed for a role, checked. */
export function cleanRole(raw: unknown): Omit<StdRole, 'code' | 'ref' | 'active'> {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Obj, name = txt(o.name, 160), description = txt(o.description, 300), area = txt(o.area, 10), edu = txt(o.edu, 1);
    if (name.length < 3) throw new Error('Enter a name of at least 3 characters.');
    if (description.length < 5) throw new Error('Describe the work in at least 5 characters.');
    if (!Object.prototype.hasOwnProperty.call(AREAS, area)) throw new Error('Choose the work area.');
    if (!Object.prototype.hasOwnProperty.call(EDU, edu)) throw new Error('Choose the usual education.');
    const alt = Array.from(new Map((Array.isArray(o.alt) ? o.alt : String(o.alt ?? '').split(/[;,\n]/)).map((x) => txt(x, 120)).filter((x) => x && plain(x) !== plain(name)).map((x) => [plain(x), x])).values()).slice(0, 14);
    return { name, description, area, edu, alt, licence: o.licence === true, hazard: o.hazard === true };
}

// ----- What an organization uses -----

export interface OrgRoleList { /** Adopted subcategories. */ on: string[]; /** Single roles switched off. */ off: string[]; own: StdRole[]; version: number }
export const NO_LIST: OrgRoleList = { on: [], off: [], own: [], version: 0 };
/** What one company does not use: subcategories and roles. */
export interface Narrow { off: string[]; version: number }
export const isAdopted = (code: string, l: OrgRoleList) => l.on.includes(subOf(code)) && !l.off.includes(code) && !l.off.includes(generalOf(code));
export const fitsCompany = (code: string, off: string[]) => !off.includes(code) && !off.includes(generalOf(code)) && !off.includes(subOf(code));

export interface Placed { code: string; title: string; places: string[] }
export const placesOf = (v: unknown): string[] => Array.from(new Set(strs(v).filter((x) => ROLE_CODE.test(x)))).slice(0, MAX_PLACES);
/** Job roles that would lose a standard role by this change. */
export const loses = (roles: Placed[], gone: (code: string) => boolean) => roles.filter((r) => r.places.some(gone));

// ----- Search and suggestions -----

export const plain = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9+#]+/g, ' ').trim();
const one = (w: string) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const SMALL = new Set(['and', 'of', 'the', 'a', 'an', 'in', 'for', 'to', 'or', 'senior', 'junior', 'chief', 'deputy', 'assistant', 'lead', 'principal', 'acting', 'group', 'i', 'ii', 'iii', '1', '2', '3']);
const SHORT = new Map(Object.entries({ mgr: 'manager', eng: 'engineer', engr: 'engineer', tech: 'technician', sup: 'supervisor', asst: 'assistant', exec: 'executive', hr: 'human resources', it: 'information technology', qa: 'quality assurance', qc: 'quality control', mfg: 'manufacturing', prod: 'production', maint: 'maintenance', acct: 'accountant', admin: 'administrative' }));
export const words = (s: string) => plain(s).split(' ').flatMap((w) => (SHORT.get(w) ?? w).split(' ')).map(one).filter(Boolean);
/** Every word typed is found in the code, the name or another name. Better matches come first. */
export function findRoles<T extends Pick<StdRole, 'code' | 'name' | 'alt'>>(list: T[], q: string, most = 60): T[] {
    const p = plain(q), w = p.split(' ').filter(Boolean); if (!w.length) return [];
    if (/^\d{2,4}( ?x?\d*)?$/.test(p)) { const c = q.trim().toUpperCase(); return list.filter((r) => r.code.startsWith(c)).slice(0, most); }
    const hit: Array<[number, T]> = [];
    for (const r of list) {
        const n = plain(r.name), names = [n, ...r.alt.map(plain)]; let best = 0;
        names.forEach((x, i) => { if (!w.every((y) => ` ${x}`.includes(` ${y}`))) return; const s = (x === p ? 100 : x.startsWith(p) ? 60 : 40) - i * 0.2 - x.length / 20 + (i === 0 ? 10 : 0); if (s > best) best = s; });
        if (best > 0) hit.push([best, r]);
    }
    return hit.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name)).slice(0, most).map((x) => x[1]);
}
type Said = { plain: string; words: string; key: string[] };
/** The names of a role, prepared once: suggestions compare them with many titles. */
const said = new WeakMap<object, Said[]>();
const saidOf = (r: Pick<StdRole, 'name' | 'alt'>): Said[] => { let l = said.get(r); if (!l) { l = [r.name, r.name.split(',')[0], ...r.alt].map((x) => { const w = words(x); return { plain: plain(x), words: w.join(' '), key: w.filter((y) => !SMALL.has(y)) }; }); said.set(r, l); } return l; };
/** The likely standard roles of a job title, best first, with how sure the match is (0 to 100). A person confirms it. */
export function suggest<T extends Pick<StdRole, 'code' | 'name' | 'alt'>>(list: T[], title: string, most = 3): Array<{ role: T; sure: number }> {
    const p = plain(title), all = words(title), key = all.filter((w) => !SMALL.has(w)), whole = all.join(' '), out: Array<{ role: T; sure: number }> = []; if (!all.length) return [];
    for (const r of list) {
        let best = 0;
        saidOf(r).forEach((x, i) => {
            let s = 0;
            if (x.plain === p) s = i < 2 ? 100 - i : 96 - Math.min(i, 12) * 0.8;
            else if (x.words === whole) s = i < 2 ? 98 - i : 93 - Math.min(i, 12) * 0.8;
            else if (key.length && x.key.length) { const same = key.filter((w) => x.key.includes(w)).length; if (same) s = (same / new Set([...key, ...x.key]).size) * 85 - (key[key.length - 1] === x.key[x.key.length - 1] ? 0 : 12) - (i > 1 ? 3 : 0); }
            if (s > best) best = s;
        });
        if (best >= 45) out.push({ role: r, sure: Math.round(best) });
    }
    return out.sort((a, b) => b.sure - a.sure || a.role.name.length - b.role.name.length).slice(0, most);
}
