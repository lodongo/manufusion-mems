import { AREAS_KPI, DIRECTION, FREQUENCY, TIERS, TIER_KEYS, altitude, threadOf, tierOf, tierText } from './roleCascade';
import { GUIDE, GUIDE_KEYS, two, type Duty, type Guide, type RoleProfile } from './roleProfile';

/**
 * The guide of a responsibility: assessment criteria, learning, guided questions and evidence.
 *
 * Guides are put together when they are read, from the library and from the role itself, so they also exist for a
 * role that an organization adds and for a responsibility that somebody writes tomorrow:
 *
 *   actions     what the responsibility asks for: repair, inspect, advise. Found by the first word of its title
 *   themes      responsibilities that every role has, such as working safely, with a text for each group of levels
 *   cascades    the core duties of each function, with a text for each tier (roleCascade.ts, also ladders and kpis)
 *   levels      what is expected on top at this level, from trainee to executive
 *   knowledge   the guide for technical expertise
 *   fields      responsibilities of a technical classification
 *   work        the words of each subcategory: its hazards, quality, costs, losses, environment, people
 *   industries  the same words for each industry, with its core skills, and
 *   functions   the duties of senior functions, for the industry versions of senior roles (roleIndustry.ts)
 *
 * GitHub keeps it in backend/roleCatalog/library, one file for each kind. `=KEY|title`, then `letter|line`.
 */
export const KINDS: Record<string, string> = { actions: 'Kinds of duty', themes: 'Shared responsibilities', levels: 'Levels', knowledge: 'Technical expertise', fields: 'Technical classifications', work: 'Words of each subcategory', industries: 'Industries', functions: 'Duties of senior functions in an industry', cascades: 'Core duties of each function, level by level', ladders: 'Role on each level of a function', kpis: 'Measures (KPIs)' };
export interface Entry { key: string; title: string; f: Record<string, string[]> }
export type Library = Record<string, Record<string, Entry>>;
/** The words that a library text may take from a role. */
export const SLOTS: Record<string, string> = { job: 'the duty itself', know: 'the subject of the expertise', out: 'What the work delivers', meas: 'How the result is measured', haz: 'Hazards', qual: 'Quality', cost: 'Cost', loss: 'Losses', env: 'Environment', ppl: 'People served and worked with' };
export const TEXTS: Record<string, string> = { ...Object.fromEntries(TIER_KEYS.map((t) => [t, TIERS[t].name])), at: 'Assessment criteria at the top', am: 'Assessment criteria for people who lead', cls: 'Technical classifications', k: 'Kind of duty on each level, from chief to execution', area: 'Area', unit: 'Unit', dir: 'Direction: hi, lo or in', target: 'Typical target', amber: 'Warning limit', freq: 'Frequency', fn: 'Functions', tiers: 'Levels that carry it', parent: 'Drives this KPI', how: 'Formula', about: 'What it shows', roles: 'Codes of the general roles', in: 'Only in these industry sections', sk: 'Core skills, short form', do: 'For trainees, support, clerical and skilled work', kn: 'For technical and professional roles', le: 'For supervisors and managers', he: 'For senior management and governance', d: 'Explanation', v: 'First words of a title', w: 'Subjects that lead here after a general first word' };
/** What an entry of a kind has to hold: the letters and the least number of lines. */
export const SHAPE: Record<string, Record<string, number>> = { actions: { v: 1, d: 1, a: 5, l: 2, q: 2, e: 2 }, themes: { ...Object.fromEntries(TIER_KEYS.map((t) => [t, 1])), at: 5, am: 5, do: 1, kn: 1, le: 1, he: 1, a: 5, l: 2, q: 2, e: 2 }, levels: { v: 1, a: 1, l: 1, q: 1, e: 1 }, knowledge: { a: 5, l: 2, q: 2, e: 2 }, fields: { S: 1, Q: 1, C: 1, E: 1, P: 1, N: 1, G: 1 }, work: { out: 1, meas: 1, haz: 1, qual: 1, cost: 1, loss: 1, env: 1, ppl: 1 }, industries: { ops: 1, cust: 1, haz: 1, qual: 1, loss: 1, rule: 1, risk: 1, cost: 1, env: 1, tech: 1, sk: 1 }, functions: { D: 0, X: 0, S: 0, Q: 0, V: 0, C: 0, E: 0, T: 0, R: 0, B: 0, P: 0, N: 0, G: 0, L: 0, K: 0 }, cascades: { cls: 1, k: 1, ...Object.fromEntries(TIER_KEYS.map((t) => [t, 1])) }, ladders: { w: 1, ...Object.fromEntries(TIER_KEYS.map((t) => [t, 0])) }, kpis: { area: 1, unit: 1, dir: 1, target: 1, amber: 1, freq: 1, fn: 1, tiers: 1, parent: 1, how: 1, about: 1, v: 1 } };
/** The words of an industry that a duty of a function may take. */
export const FUNCTION_SLOTS: Record<string, string> = { ind: 'The industry', ops: 'What it runs', cust: 'Whom it serves', haz: 'Hazards', qual: 'Quality', loss: 'Losses', rule: 'Laws and approvals', risk: 'Large risks', cost: 'Costs', env: 'Environment', tech: 'Systems' };

export function parseLibrary(text: string): Record<string, Entry> {
    const out: Record<string, Entry> = {}; let e: Entry | null = null;
    text.split('\n').forEach((l, i) => {
        if (!l) return;
        if (l[0] === '=') { const [key, title] = l.slice(1).split('|'); if (!key || !title || out[key]) throw new Error(`Role library, line ${i + 1} is not readable.`); e = out[key] = { key, title, f: {} }; return; }
        const p = l.indexOf('|'); if (!e || p < 1 || p === l.length - 1) throw new Error(`Role library, line ${i + 1} is not readable.`);
        (e.f[l.slice(0, p)] ??= []).push(l.slice(p + 1));
    });
    return out;
}
const clean = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
/** An entry that a person changed, checked against the shape of its kind. */
export function cleanEntry(kind: string, was: Entry, raw: unknown): Entry {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, given = (o.f && typeof o.f === 'object' ? o.f : {}) as Record<string, unknown>, title = clean(o.title, 120).replace(/\|/g, ' '), f: Record<string, string[]> = {}; if (title.length < 3) throw new Error('Give a title.');
    for (const k of Array.from(new Set([...Object.keys(SHAPE[kind]), ...Object.keys(was.f)]))) {
        const name = (kind === 'industries' ? FUNCTION_SLOTS[k] : undefined) ?? TEXTS[k] ?? SLOTS[k] ?? GUIDE[k as keyof Guide]?.name ?? k, l = Array.from(new Set((Array.isArray(given[k]) ? (given[k] as unknown[]) : []).map((x) => clean(x, 700)).filter(Boolean))), least = SHAPE[kind][k] ?? 0;
        if (l.length < least) throw new Error(`${name}: give at least ${least} ${least === 1 ? 'line' : 'lines'}.`);
        if (l.length > 20) throw new Error(`${name}: keep it to 20 lines.`);
        for (const x of l) for (const m of x.matchAll(/\{([^}]*)\}/g)) if (kind === 'functions' ? !Object.prototype.hasOwnProperty.call(FUNCTION_SLOTS, m[1]) : !SLOTS[m[1]] || kind === 'work' || kind === 'industries') throw new Error(`${name}: {${m[1]}} is not known. Use ${Object.keys(kind === 'functions' ? FUNCTION_SLOTS : SLOTS).map((s) => `{${s}}`).join(', ')}.`);
        if (!['fields', 'functions'].includes(kind) && !['w', 'v', ...TIER_KEYS].includes(k) && l.some((x) => x.includes('|'))) throw new Error(`${name}: leave out the sign |.`);
        if (l.length) f[k] = l;
    }
    if (kind === 'kpis') {
        const v = (k: string) => f[k][0], wrong = !Object.prototype.hasOwnProperty.call(AREAS_KPI, v('area')) ? 'area' : !Object.prototype.hasOwnProperty.call(DIRECTION, v('dir')) ? 'dir' : !Object.prototype.hasOwnProperty.call(FREQUENCY, v('freq')) ? 'freq' : v('tiers').split(/[ ,]+/).some((t) => !TIER_KEYS.includes(t)) ? 'tiers' : v('parent') === was.key ? 'parent' : '';
        if (wrong) throw new Error(`${TEXTS[wrong]}: this is not known.`);
    }
    if (kind === 'cascades' && !/^[A-Z]{3}(,[A-Z]{3}){7}$/.test(f.k[0])) throw new Error('Give eight kinds of duty, one for each level.');
    return { key: was.key, title, f };
}

// ----- Reading -----

const bandOf: Record<string, string> = { TRN: 'do', SUP: 'do', CLR: 'do', EXE: 'do', TEC: 'kn', PRO: 'kn', SUV: 'le', SEC: 'le', MGT: 'le', REG: 'he', SNR: 'he', EXC: 'he', GOV: 'he' };
const plainVerb = (w: string) => w.toLowerCase().replace(/is(e|ing)$/, 'iz$1').replace(/yz(e|ing)$/, 'ys$1');
const words = (s: string | undefined) => (s ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
/** First words that say little by themselves. The subject of the title decides then. */
const GENERAL = new Set(['perform', 'conduct', 'carry', 'provide', 'apply', 'use', 'make', 'ensure', 'do', 'execute', 'undertake', 'handle', 'give', 'keep', 'implement', 'support', 'assist', 'take', 'work', 'set', 'maintain', 'follow', 'have', 'offer', 'participate', 'help', 'develop', 'obtain', 'complete', 'attend', 'address', 'build', 'control', 'deliver', 'raise', 'hold', 'create', 'shape', 'integrate', 'conclude', 'utilize', 'establish', 'deal', 'employ', 'run']);
/** Subjects are looked up in this order, so that safety comes before a report about safety. */
const ORDER = ['SAF', 'CLN', 'REP', 'CAR', 'INS', 'TCH', 'RES', 'NEG', 'FIN', 'REC', 'ANL', 'ADV', 'SEL', 'PLN', 'RUL', 'COM', 'SFT', 'LEA', 'SRV', 'ANI', 'IMP'];
interface Index { verb: Map<string, string>; subject: Array<[RegExp, string]> }
const indexes = new WeakMap<Library, Index>();
function indexOf(lib: Library): Index {
    const had = indexes.get(lib); if (had) return had;
    const verb = new Map<string, string>(), subject: Index['subject'] = [], a = lib.actions ?? {};
    for (const e of Object.values(a)) for (const w of words(e.f.v?.join(','))) if (!verb.has(plainVerb(w))) verb.set(plainVerb(w), e.key);
    for (const k of [...ORDER, ...Object.keys(a).filter((x) => !ORDER.includes(x))]) { const w = words(a[k]?.f.w?.join(',')); if (w.length) subject.push([new RegExp(`\\b(?:${w.map((x) => x.replace(/[^a-z0-9 -]/g, '')).join('|')})\\b`, 'i'), k]); }
    const x = { verb, subject }; indexes.set(lib, x); return x;
}
/** The kind of duty that a title describes. */
export function actionOf(lib: Library, title: string): string {
    const x = indexOf(lib), t = title.replace(/^help to /i, ''), first = plainVerb(t.split(/[\s,]+/)[0] ?? ''), k = x.verb.get(first);
    if (!k || k === 'PRF' || GENERAL.has(first)) for (const [r, s] of x.subject) if (r.test(t)) return s;
    return k ?? 'PRF';
}
/** At these levels hands-on work is directed, not done. */
const DIRECTS = new Set(['SEC', 'MGT', 'REG', 'SNR', 'EXC', 'GOV']), HANDS = new Set(['BLD', 'MAK', 'MOV', 'OPR', 'CLN', 'REP', 'PRF', 'CAR', 'ANI']), CRAFT: Record<string, string[]> = { SFT: ['TECH'], DSG: ['TECH', 'ENGI', 'CREA', 'SCIE'] };
/** The guide of a duty: the one it names, `=SAF`, or the one its title asks for at this level. */
const actionFor = (r: Reader, title: string, flag = '') => { const named = /^=([A-Z]{3})$/.exec(flag)?.[1]; if (named && r.lib.actions?.[named]) return named; const k = actionOf(r.lib, title); return DIRECTS.has(r.p.level) && (HANDS.has(k) || (CRAFT[k] && !CRAFT[k].includes(r.p.cls))) && r.lib.actions?.MNG ? 'MNG' : k; };
export interface Reader { lib: Library; role: string; p: RoleProfile }
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) || /^[A-Z] /.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const MOST = 80;
function fill(r: Reader, s: string, job: string, know: string): string {
    const w = r.lib.work?.[r.role.slice(0, 4)]?.f ?? {}, put = (k: string) => (k === 'job' ? job : k === 'know' ? know : r.p.words?.[k] ?? w[k]?.[0] ?? '');
    const t = s.replace(/\{(\w+)\}/g, (_, k: string) => put(k) || 'the work').replace(/\s+/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1);
}
/** A key duty of the role to speak about inside a shared text. Another one for each responsibility. */
function dutyFor(r: Reader, seed: string): string {
    const l = (r.p.parts.D ?? []).map((s) => /^\d{2,3}\|([^|]*)/.exec(s)?.[1] ?? s).filter((t) => t && t.length <= 64 && !t.startsWith('@')).slice(0, 8); if (!l.length) return 'do the work';
    let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0; return lower(l[h % l.length]);
}
const themeOf = (r: Reader, flag: string) => (flag.startsWith('@') ? threadOf(r.lib, flag.slice(1)) : undefined);
/** Title and explanation of a responsibility, with the texts of the library in place. */
export function dutyText(r: Reader, k: string, d: Duty): { title: string; detail: string } {
    if (d.title && (d.flag || k === 'K')) return { title: d.title, detail: d.detail };
    if (d.title) {
        if (k === 'X') return { title: d.title, detail: d.detail };
        const help = d.title.startsWith('Help to '), a = r.lib.actions?.[actionFor(r, d.title)]?.f.d?.[0] ?? ''; return { title: d.title, detail: [help ? 'Learn this under the guidance of a mentor.' : '', d.detail, a, k === 'D' && !d.detail ? fill(r, 'Meet the standard for {qual}, and control {haz}.', '', '') : ''].filter(Boolean).join(' ') };
    }
    const t = themeOf(r, d.flag), seed = `${k}${d.n}`;
    const at = tierText(t, tierOf(r.p.level)); if (at) return { title: fill(r, at.title, dutyFor(r, seed), ''), detail: (r.p.level === 'TRN' ? 'Learn this under the guidance of a mentor. ' : '') + fill(r, at.detail, dutyFor(r, seed), at.title.toLowerCase()) };
    if (t) return { title: t.title, detail: (r.p.level === 'TRN' ? 'Learn this under the guidance of a mentor. ' : '') + fill(r, t.f[bandOf[r.p.level] ?? 'do']?.[0] ?? '', dutyFor(r, seed), t.title.toLowerCase()) };
    const [title = d.flag.slice(1), detail = ''] = (r.lib.fields?.[d.flag.slice(1)]?.f[k]?.[0] ?? '').split('|'); return { title, detail: fill(r, detail, dutyFor(r, seed), '') };
}
/** The guide of a responsibility: the one written for it, or the one put together from the library. */
export function guideOf(r: Reader, k: string, d: Duty): Guide {
    const mine = r.p.guides?.[`${k}${two(d.n)}`]; if (mine) return mine;
    const { title } = dutyText(r, k, d), named = themeOf(r, d.flag), theme = named?.f.a ? named : undefined, tier = tierOf(r.p.level), e = named && !theme ? r.lib.actions?.[(named.f.k?.[0] ?? '').split(',')[TIER_KEYS.indexOf(tier)] ?? ''] ?? r.lib.actions?.PRF : k === 'X' ? r.lib.knowledge?.KNW : theme ?? r.lib.actions?.[actionFor(r, title, d.flag)], lv = Object.values(r.lib.levels ?? {}).find((x) => words(x.f.v?.join(',')).includes(r.p.level.toLowerCase()));
    const own = title.replace(/^Help to /, ''), job = theme ? dutyFor(r, `${k}${d.n}`) : own.length <= MOST ? lower(own) : 'do this work', know = lower(title);
    return Object.fromEntries(GUIDE_KEYS.map((g) => [g, Array.from(new Set([...((g === 'a' && theme?.f[altitude(tier)]) || e?.f[g] || []), ...(lv?.f[g] ?? [])].map((s) => fill(r, s, job, know))))])) as unknown as Guide;
}
/** The guide as lines, each with its code. */
export const guideLines = (code: string, g: Guide) => GUIDE_KEYS.flatMap((k) => g[k].map((text, i) => ({ code: `${code}.${GUIDE[k].letter}${i + 1}`, kind: k, text })));
