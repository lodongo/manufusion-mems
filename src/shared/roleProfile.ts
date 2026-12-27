/**
 * The profile of a universal role: its level, its technical classification, its objective, its responsibilities by
 * section, how its success is measured, and where it stands: reports to, works with, oversees.
 *
 * Every responsibility has a code that never changes: role, section, number. 7233-018.03.02 is the second
 * responsibility in section 03, Safety and health, of role 7233-018. Its guide goes one step further (roleGuide.ts):
 * A assessment criteria, L learning, Q guided questions, E evidence, so 7233-018.03.02.A1 is its first criterion.
 *
 * GitHub keeps profiles as text, one block for each role (backend/roleCatalog/profiles/{category}.txt):
 *
 *   =7233-018|EXE|MAIN|3122-031;1321-024|7233-019;7411-001|7233-019     code, level, classification, up, peers, down
 *   O|To install, align and fit machine parts ...                       objective
 *   ~qual=alignment, clearance and test run|loss=...                    words of this role for its guides, where the subcategory does not fit
 *   *|N063:19,20;N070:1,2                                              core skills, codes of the HR skills master (roleSkills.ts)
 *   ^D16;X07                                                            numbers that were given once and are not used again
 *   D02|Overhaul bearings, seals and couplings|Strip, clean ...         section, number, title, explanation
 *   S01|@S1                                                             a responsibility kept in the library
 *
 * In the database one responsibility is the same text without its section: 02|title|explanation|flag. The flag says
 * which library entry guides it, or = where a person wrote the explanation, with the kind of duty as in =SAF where it is fixed. A place in the reporting line is a role
 * code, or ~words where no role of the list fits.
 */
import type { SkillView } from './roleSkills';

export const LEVELS: Record<string, { name: string; rank: number; about: string }> = {
    TRN: { name: 'Training and internship', rank: 0, about: 'Learns under guidance and is assessed' },
    SUP: { name: 'Support', rank: 1, about: 'Does simple and routine tasks under direct supervision' },
    CLR: { name: 'Clerical and administrative', rank: 2, about: 'Keeps records, serves people and supports decisions' },
    EXE: { name: 'Skilled execution', rank: 2, about: 'Does skilled work and answers for own results' },
    TEC: { name: 'Technical', rank: 3, about: 'Solves technical problems and guides others in the method' },
    PRO: { name: 'Professional and specialist', rank: 3, about: 'Gives expert judgement and answers for sound advice' },
    SUV: { name: 'Supervisory', rank: 4, about: 'Leads a team and its daily results' },
    MGT: { name: 'Managerial', rank: 5, about: 'Answers for people, budget and results of an area' },
    SEC: { name: 'Section management', rank: 4.5, about: 'Answers for one section and its daily results' },
    REG: { name: 'Regional management', rank: 5.5, about: 'Leads several sites and compares their results' },
    SNR: { name: 'Senior management', rank: 6, about: 'Directs several areas or a whole site' },
    EXC: { name: 'Executive', rank: 7, about: 'Sets strategy and answers for the whole organization' },
    GOV: { name: 'Governance', rank: 8, about: 'Oversees on behalf of owners, members or citizens' },
};
export const CLASSES: Record<string, string> = {
    GOVN: 'Leadership and governance', STRA: 'Strategy and policy', PROJ: 'Projects and programmes', AUDI: 'Audit and assurance', FINA: 'Finance and accounting', PEOP: 'People and training', LEGA: 'Legal and compliance', PROC: 'Procurement', SUPP: 'Supply chain and logistics', COMM: 'Commercial and marketing', CUST: 'Customer service', ADMI: 'Administration and records',
    TECH: 'Technology and data', ENGI: 'Engineering and design', MAIN: 'Maintenance and reliability', OPER: 'Production operations', QUAL: 'Quality and inspection', SAFE: 'Safety, health and environment', SECU: 'Security and emergency services', DEFE: 'Defence', CONS: 'Construction', UTIL: 'Energy, water and utilities', EXTR: 'Mining, oil and gas', TRAN: 'Transport operations',
    AGRI: 'Agriculture, forestry and fishing', HEAL: 'Health care', SOCI: 'Community and social care', EDUC: 'Education', SCIE: 'Science and research', HOSP: 'Hospitality and travel', CREA: 'Arts, media and sport', PUBL: 'Public service and regulation', FACI: 'Facilities and property', CRAF: 'Crafts', PERS: 'Personal services',
};
/** The sections of the responsibilities, in the order in which they are read. */
export const SECTIONS: Record<string, string> = {
    D: 'Key duties', X: 'Technical expertise', S: 'Safety and health', Q: 'Quality', V: 'Delivery and quantity', C: 'Cost control', E: 'Efficiency and improvement', T: 'Tools, technology and information', R: 'Problem solving, risk and decisions', B: 'Customers, partners and communication', P: 'People and morale', N: 'Environment and sustainability', G: 'Compliance, records and ethics', L: 'Direction and leadership', W: 'Learning and growth', M: 'Self-management', K: 'Measures of success',
};
/** The number of a section inside a code. Fixed for good: a new section takes the next number. */
export const SECTION_NO: Record<string, string> = { D: '01', X: '02', S: '03', Q: '04', V: '05', C: '06', E: '07', T: '08', R: '09', B: '10', P: '11', N: '12', G: '13', L: '14', W: '15', K: '16', M: '17' };
export const MAX_DUTIES = 45;
export const two = (n: number) => String(n).padStart(2, '0');
export const dutyCode = (role: string, k: string, n: number) => `${role}.${SECTION_NO[k]}.${two(n)}`;
export const MIN_SECTIONS = 5;
export const TIES = { up: 'Reports to', peer: 'Works with', down: 'Oversees' } as const;
export type Tie = keyof typeof TIES;
/** What proves and builds the ability to carry one responsibility. */
export interface Guide { a: string[]; l: string[]; q: string[]; e: string[] }
export const GUIDE: Record<keyof Guide, { name: string; letter: string; least: number }> = { a: { name: 'Assessment criteria', letter: 'A', least: 5 }, l: { name: 'Learning', letter: 'L', least: 2 }, q: { name: 'Guided questions', letter: 'Q', least: 2 }, e: { name: 'Evidence', letter: 'E', least: 2 } };
export const GUIDE_KEYS = Object.keys(GUIDE) as Array<keyof Guide>;
/** How well a person meets one criterion. */
export const SCALE = ['Not okay', 'Okay'];
export interface RoleProfile {
    level: string; cls: string; objective: string; parts: Record<string, string[]>; up: string[]; peer: string[]; down: string[];
    /** Core skills in their short form. */ skills?: string;
    /** Words of this role for its guides. */ words?: Record<string, string>;
    /** Guides written for one responsibility, by section letter and number. */ guides?: Record<string, Guide>;
    /** The highest number ever given in a section, where it is above the ones in use. Numbers are not used twice. */ last?: Record<string, number>;
}
export interface Duty { n: number; title: string; detail: string; flag: string }
/** One responsibility as it is shown. `raw` is the stored text, sent back untouched where nobody changed it. */
export interface DutyView { n: number; code: string; title: string; detail: string; raw: string; own?: Guide }
/** A place in the reporting line with its name. The code is empty where words were given. */
export interface TiePlace { code: string; name: string }
export type ProfileView = Omit<RoleProfile, Tie | 'parts' | 'guides' | 'skills'> & Record<Tie, TiePlace[]> & { parts: Record<string, DutyView[]>; skills?: SkillView[] };

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
export const levelName = (k: string | undefined) => (k && own(LEVELS, k) ? LEVELS[k].name : '');
export const className = (k: string | undefined) => (k && own(CLASSES, k) ? CLASSES[k] : '');
export const sectionsOf = (p: Pick<RoleProfile, 'parts'>) => Object.keys(SECTIONS).filter((k) => p.parts[k]?.length);
/** Reads one stored responsibility. Text without a number takes its place in the list. */
export function readDuty(s: string, at: number): Duty {
    const m = /^(\d{2,3})\|(.*)$/.exec(s); if (!m) return { n: at + 1, title: s, detail: '', flag: '' };
    const [title, detail = '', flag = ''] = m[2].split('|'); return title.startsWith('@') ? { n: Number(m[1]), title: '', detail: '', flag: title } : { n: Number(m[1]), title, detail, flag };
}
export const writeDuty = (d: Duty) => (!d.title ? `${two(d.n)}|${d.flag}` : `${two(d.n)}|${d.title}${d.flag ? `|${d.detail}|${d.flag}` : d.detail ? `|${d.detail}` : ''}`);
export const dutiesOf = (p: Pick<RoleProfile, 'parts'>, k: string) => (p.parts[k] ?? []).map(readDuty);
const ties = (s: string) => s.split(';').filter(Boolean);
export const isTie = (s: string) => /^\d{4}-(\d{3}(-[A-V]\d{2})?|X\d{2,3})$/.test(s) || (s.startsWith('~') && s.length > 3);

/** Reads the profiles of one category. */
export function parseProfiles(text: string): Array<[string, RoleProfile]> {
    const out: Array<[string, RoleProfile]> = []; let p: RoleProfile | null = null;
    text.split('\n').forEach((l, i) => {
        if (!l) return;
        const bad = () => new Error(`Role profiles, line ${i + 1} is not readable.`);
        if (l[0] === '=') { const [code, level, cls, up, peer, down] = l.slice(1).split('|'); if (!/^\d{4}-\d{3}$/.test(code) || !own(LEVELS, level) || !own(CLASSES, cls) || down === undefined) throw bad(); p = { level, cls, objective: '', parts: {}, up: ties(up), peer: ties(peer), down: ties(down) }; out.push([code, p]); return; }
        if (!p) throw bad();
        if (l[0] === '~') { p.words = Object.fromEntries(l.slice(1).split('|').map((x) => x.split('=') as [string, string])); return; }
        if (l.startsWith('*|')) { p.skills = l.slice(2); return; }
        if (l[0] === '^') { p.last = Object.fromEntries(l.slice(1).split(';').map((x) => { if (!own(SECTIONS, x[0]) || !/^.\d{2,3}$/.test(x)) throw bad(); return [x[0], Number(x.slice(1))]; })); return; }
        if (l.startsWith('O|')) { p.objective = l.slice(2); return; }
        if (!own(SECTIONS, l[0]) || !/^.\d{2,3}\|./.test(l)) throw bad(); (p.parts[l[0]] ??= []).push(l.slice(1));
    });
    return out;
}
const txt = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001F\u007F|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
/** A guide that a person wrote, checked: enough criteria, learning, questions and evidence. */
export function cleanGuide(raw: unknown, about: string): Guide {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    return Object.fromEntries(GUIDE_KEYS.map((k) => {
        const l = Array.from(new Set((Array.isArray(o[k]) ? (o[k] as unknown[]) : []).map((x) => txt(x, 300)).filter(Boolean)));
        if (l.length < GUIDE[k].least) throw new Error(`${about}: give at least ${GUIDE[k].least} lines for ${GUIDE[k].name.toLowerCase()}.`);
        if (l.length > 15) throw new Error(`${about}: keep ${GUIDE[k].name.toLowerCase()} to 15 lines.`);
        if (l.some((x) => x.length < 8)) throw new Error(`${about}: each line of ${GUIDE[k].name.toLowerCase()} needs at least 8 characters.`);
        return [k, l];
    })) as unknown as Guide;
}
/** What a person typed for a profile, checked. `known` gives the level of a role that may be named. */
export function cleanProfile(raw: unknown, code: string, known: (c: string) => { name: string; level: string } | null, before: RoleProfile | null = null): RoleProfile {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, level = txt(o.level, 3), cls = txt(o.cls, 4), objective = txt(o.objective, 600), given = (o.parts && typeof o.parts === 'object' ? o.parts : {}) as Record<string, unknown>;
    if (!own(LEVELS, level)) throw new Error('Choose the level.');
    if (!own(CLASSES, cls)) throw new Error('Choose the technical classification.');
    if (objective.length < 20) throw new Error('Describe the objective in at least 20 characters.');
    const parts: Record<string, string[]> = {}, guides: Record<string, Guide> = {}, last: Record<string, number> = {};
    for (const k of Object.keys(SECTIONS)) {
        const l = (Array.isArray(given[k]) ? (given[k] as unknown[]) : []).slice(0, MAX_DUTIES + 1), was = before ? dutiesOf(before, k) : [], used = new Set<number>(), out: Duty[] = [], names = new Set<string>(); let top = Math.max(0, before?.last?.[k] ?? 0, ...was.map((x) => x.n));
        if (l.length > MAX_DUTIES) throw new Error(`${SECTIONS[k]}: keep it to ${MAX_DUTIES} responsibilities.`);
        for (const x of l) {
            const v = (x && typeof x === 'object' ? x : { title: x }) as Record<string, unknown>, raw = typeof v.raw === 'string' && v.raw ? readDuty(String(v.raw).slice(0, 1200), 0) : null, title = txt(v.title, 260), detail = txt(v.detail, 700);
            if (!title && !raw) continue;
            const flag = raw && /^@[A-Z][A-Z0-9]{1,4}$/.test(raw.flag) ? raw.flag : '';
            // Untouched text comes back as it was stored, so that it keeps following the library.
            const d: Duty = raw && !title ? { n: 0, title: txt(raw.title, 260), detail: txt(raw.detail, 700), flag: flag || (/^=([A-Z]{3})?$/.test(raw.flag) ? raw.flag : '') } : { n: 0, title, detail, flag: flag || (detail ? '=' : '') };
            if (!d.title && !flag) continue;
            if (d.title && d.title.length < 5) throw new Error(`${SECTIONS[k]}: each responsibility needs at least 5 characters.`);
            const id = (d.title || flag).toLowerCase(); if (names.has(id)) throw new Error(`${SECTIONS[k]}: “${d.title || flag}” is there twice.`); names.add(id);
            const n = Number(v.n) || 0; if (n && was.some((y) => y.n === n) && !used.has(n)) { d.n = n; used.add(n); }
            if (v.own && typeof v.own === 'object') { const g = cleanGuide(v.own, d.title || SECTIONS[k]); if (!d.n) d.n = ++top; guides[`${k}${two(d.n)}`] = g; } else if (!d.n) d.n = ++top;
            out.push(d);
        }
        if (out.length) parts[k] = out.map(writeDuty);
        if (top > Math.max(0, ...out.map((d) => d.n))) last[k] = top;
    }
    if (!parts.D) throw new Error('Give the key duties.');
    if (Object.keys(parts).filter((k) => k !== 'K').length < MIN_SECTIONS) throw new Error(`Fill at least ${MIN_SECTIONS} sections of responsibilities.`);
    const line = (k: Tie, most: number) => {
        const l = Array.from(new Set((Array.isArray(o[k]) ? (o[k] as unknown[]) : []).map((x) => { const v = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>, s = typeof x === 'string' ? x : txt(v.code, 16) || `~${txt(v.name, 120)}`; return s.startsWith('~') ? `~${txt(s.slice(1), 120).replace(/;/g, ',')}` : s; }).filter((s) => s.length > 1)));
        if (l.length > most) throw new Error(`${TIES[k]}: at most ${most}.`);
        for (const s of l) {
            if (!isTie(s)) throw new Error(`${TIES[k]}: choose a role from the list or write at least 3 letters.`);
            if (s.startsWith('~')) continue;
            if (s === code) throw new Error(`${TIES[k]}: a role cannot stand beside itself.`);
            const r = known(s); if (!r) throw new Error(`${TIES[k]}: ${s} is not in the list.`);
            const there = LEVELS[r.level]?.rank; if (there === undefined) continue;
            if (k === 'up' && there < LEVELS[level].rank) throw new Error(`${r.name} stands below this level, so this role cannot report to it.`);
            if (k === 'down' && there > LEVELS[level].rank) throw new Error(`${r.name} stands above this level, so this role cannot oversee it.`);
        }
        return l;
    };
    const up = line('up', 3), peer = line('peer', 8), down = line('down', 10);
    if (!up.length) throw new Error('Give whom this role reports to.');
    if (up.some((c) => c[0] !== '~' && down.includes(c))) throw new Error('A role cannot both lead and report to the same role.');
    return { level, cls, objective, parts, up, peer, down, ...(before?.skills ? { skills: before.skills } : {}), ...(before?.words ? { words: before.words } : {}), ...(Object.keys(guides).length ? { guides } : {}), ...(Object.keys(last).length ? { last } : {}) };
}
/** The same profile with names in its reporting line and the texts of the library in place. `say` is `dutyText` of roleGuide.ts. */
export const viewProfile = (code: string, p: RoleProfile, name: (c: string) => string, say: (k: string, d: Duty) => { title: string; detail: string }): ProfileView => {
    const l = (x: string[]) => x.map((c) => (c[0] === '~' ? { code: '', name: c.slice(1) } : { code: c, name: name(c) }));
    return { level: p.level, cls: p.cls, objective: p.objective, parts: Object.fromEntries(sectionsOf(p).map((k) => [k, dutiesOf(p, k).map((d) => { const g = p.guides?.[`${k}${two(d.n)}`]; return { n: d.n, code: dutyCode(code, k, d.n), ...say(k, d), raw: writeDuty(d), ...(g ? { own: g } : {}) }; })])), up: l(p.up), peer: l(p.peer), down: l(p.down) };
};
