import type { Library } from './roleGuide';
import { SECTIONS, TIES, two, type RoleProfile, type Tie } from './roleProfile';
import { packSkills, unpackSkills } from './roleSkills';

/**
 * Industry versions of senior roles.
 *
 * A general role, such as 1120-002 Chief executive officer, names no industry. Its version for one industry adds what
 * that industry asks for: 1120-002-H21 is the chief executive officer of airport operations. H21 is the industry, by
 * the section and number of the MEMS industry list (IND-H-021). Versions are put together when they are read, from
 *
 *   functions    duties of a senior function, such as finance or operations, with places for the words of an industry
 *   industries   what each industry runs, whom it serves, its dangers, quality, losses, rules, risks and core skills
 *
 * so every senior role has a version for every industry, and a change in the library reaches all of them. The
 * responsibilities of a version start at number 61, after the ones of the general role. A new line of a function goes
 * to the end of its section, so that the numbers of the others stay.
 */
export const VERSION = /^(\d{4}-\d{3})-([A-V]\d{2})$/;
export const baseOf = (code: string) => VERSION.exec(code)?.[1] ?? code;
export const industryOf = (code: string) => VERSION.exec(code)?.[2] ?? '';
export const FIRST = 61, FUNCTION_FIRST = 71;

const list = (l: string[] | undefined) => (l ?? []).join(',').split(',').map((x) => x.trim()).filter(Boolean);
const indexes = new WeakMap<Library, Map<string, string>>();
/** The function of each senior role. */
export function functionsOf(lib: Library): Map<string, string> {
    let m = indexes.get(lib); if (!m) { m = new Map(); for (const f of Object.values(lib.functions ?? {})) for (const c of list(f.f.roles)) if (!m.has(c)) m.set(c, f.key); indexes.set(lib, m); } return m;
}
export const fitsIndustry = (lib: Library, role: string, ind: string) => { const k = functionsOf(lib).get(role); if (!k || !Object.prototype.hasOwnProperty.call(lib.industries ?? {}, ind)) return false; const only = list(lib.functions[k].f.in); return !only.length || only.includes(ind[0]); };
export const versionCode = (lib: Library, role: string, ind: string) => (fitsIndustry(lib, role, ind) ? `${role}-${ind}` : '');
export const versionName = (lib: Library, name: string, ind: string) => `${name}, ${lib.industries[ind].title}`;
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) && !/^(HVAC|SaaS|Internet of Things)/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
/** The version of a general profile for one industry. */
export function versionOf(lib: Library, role: string, p: RoleProfile, ind: string): RoleProfile {
    const e = lib.industries[ind], f = lib.functions[functionsOf(lib).get(role) ?? ''], word = (k: string) => (k === 'ind' ? lower(e.title) : e.f[k]?.[0] ?? ''), parts: Record<string, string[]> = {};
    const fill = (s: string) => { const t = s.replace(/\{(\w+)\}/g, (_, k: string) => word(k)); return t.charAt(0).toUpperCase() + t.slice(1); };
    for (const k of Object.keys(SECTIONS)) {
        const more = [...(lib.functions.ALL?.f[k] ?? []).map((s, i) => [FIRST + i, s] as const), ...(f?.f[k] ?? []).map((s, i) => [FUNCTION_FIRST + i, s] as const)].map(([n, s]) => { const [t, d, kind = ''] = s.split('|'), detail = fill(d ?? ''); return `${two(n)}|${fill(t)}${detail ? `|${detail}|=${kind}` : ''}`; });
        const l = [...more, ...(p.parts[k] ?? [])]; if (l.length) parts[k] = l;
    }
    const place = (c: string) => (c[0] === '~' ? c : versionCode(lib, c, ind) || c), ties = Object.fromEntries((Object.keys(TIES) as Tie[]).map((t) => [t, p[t].map(place)])) as Record<Tie, string[]>, w = (k: string) => word(k);
    return { ...p, ...ties, objective: `${p.objective.replace(/\.$/, '')}. The field is ${lower(e.title)}: ${w('ops')}.`, parts, words: { ...(p.words ?? {}), haz: w('haz'), qual: w('qual'), loss: w('loss'), cost: w('cost'), env: w('env'), ppl: w('cust') }, skills: packSkills(Array.from(new Set([...unpackSkills(p.skills), ...unpackSkills(e.f.sk?.[0])]))) };
}
/** Industries and general roles that a search such as “ceo airport” means together. */
export function splitSearch(lib: Library, q: string, plain: (s: string) => string): Array<{ rest: string; words: string[]; industries: string[] }> {
    const w = plain(q).split(' ').filter(Boolean), titles = Object.values(lib.industries ?? {}).map((e) => ({ key: e.key, words: ` ${plain(e.title)}` })), out: Array<{ rest: string; words: string[]; industries: string[] }> = [];
    if (w.length < 2) return out;
    const cut = (a: string[], b: string[]) => { const hit = titles.filter((t) => b.every((x) => x.length > 2 && t.words.includes(` ${x.replace(/s$/, '')}`))).sort((x, y) => x.words.length - y.words.length).map((t) => t.key); if (a.length && b.length && hit.length) out.push({ rest: a.join(' '), words: b, industries: hit }); };
    for (let i = 1; i < w.length; i++) { cut(w.slice(0, i), w.slice(i).filter((x) => !['of', 'in', 'for', 'the'].includes(x))); cut(w.slice(i).filter((x) => !['of', 'in', 'for', 'the'].includes(x)), w.slice(0, i)); }
    return out.sort((a, b) => a.industries.length - b.industries.length);
}
