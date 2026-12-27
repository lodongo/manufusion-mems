/**
 * The profile of a universal role: its level, its technical classification, its objective, its responsibilities by
 * section, how its success is measured, and where it stands: reports to, works with, oversees.
 *
 * GitHub keeps profiles as text, one block for each role (backend/roleCatalog/profiles/{category}.txt):
 *
 *   =7233-018|EXE|MAIN|3122-031;1321-024|7233-019;7411-001|7233-019     code, level, classification, up, peers, down
 *   O|To install, align and fit machine parts ...                       objective
 *   D|Overhaul bearings, seals and couplings                            one responsibility, with the letter of its section
 *
 * A place in the reporting line is a role code, or ~words where no role of the list fits.
 */
export const LEVELS: Record<string, { name: string; rank: number; about: string }> = {
    TRN: { name: 'Training and internship', rank: 0, about: 'Learns under guidance and is assessed' },
    SUP: { name: 'Support', rank: 1, about: 'Does simple and routine tasks under direct supervision' },
    CLR: { name: 'Clerical and administrative', rank: 2, about: 'Keeps records, serves people and supports decisions' },
    EXE: { name: 'Skilled execution', rank: 2, about: 'Does skilled work and answers for own results' },
    TEC: { name: 'Technical', rank: 3, about: 'Solves technical problems and guides others in the method' },
    PRO: { name: 'Professional and specialist', rank: 3, about: 'Gives expert judgement and answers for sound advice' },
    SUV: { name: 'Supervisory', rank: 4, about: 'Leads a team and its daily results' },
    MGT: { name: 'Managerial', rank: 5, about: 'Answers for people, budget and results of an area' },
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
    D: 'Key duties', S: 'Safety and health', Q: 'Quality', V: 'Delivery and quantity', C: 'Cost control', E: 'Efficiency and improvement', P: 'People and morale', N: 'Environment and sustainability', G: 'Compliance, records and ethics', L: 'Leadership, risk and strategy', W: 'Learning and growth', K: 'Measures of success',
};
export const MIN_SECTIONS = 5;
export const TIES = { up: 'Reports to', peer: 'Works with', down: 'Oversees' } as const;
export type Tie = keyof typeof TIES;
export interface RoleProfile { level: string; cls: string; objective: string; parts: Record<string, string[]>; up: string[]; peer: string[]; down: string[] }
/** A place in the reporting line with its name. The code is empty where words were given. */
export interface TiePlace { code: string; name: string }
export type ProfileView = Omit<RoleProfile, Tie> & Record<Tie, TiePlace[]>;

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
export const levelName = (k: string | undefined) => (k && own(LEVELS, k) ? LEVELS[k].name : '');
export const className = (k: string | undefined) => (k && own(CLASSES, k) ? CLASSES[k] : '');
export const sectionsOf = (p: Pick<RoleProfile, 'parts'>) => Object.keys(SECTIONS).filter((k) => p.parts[k]?.length);
const ties = (s: string) => s.split(';').filter(Boolean);
export const isTie = (s: string) => /^\d{4}-(\d{3}|X\d{2,3})$/.test(s) || (s.startsWith('~') && s.length > 3);

/** Reads the profiles of one category. */
export function parseProfiles(text: string): Array<[string, RoleProfile]> {
    const out: Array<[string, RoleProfile]> = []; let p: RoleProfile | null = null;
    text.split('\n').forEach((l, i) => {
        if (!l) return;
        const bad = () => new Error(`Role profiles, line ${i + 1} is not readable.`);
        if (l[0] === '=') { const [code, level, cls, up, peer, down] = l.slice(1).split('|'); if (!/^\d{4}-\d{3}$/.test(code) || !own(LEVELS, level) || !own(CLASSES, cls) || down === undefined) throw bad(); p = { level, cls, objective: '', parts: {}, up: ties(up), peer: ties(peer), down: ties(down) }; out.push([code, p]); return; }
        const k = l[0], t = l.slice(2); if (!p || l[1] !== '|' || !t) throw bad();
        if (k === 'O') p.objective = t; else if (own(SECTIONS, k)) (p.parts[k] ??= []).push(t); else throw bad();
    });
    return out;
}
const txt = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001F\u007F|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
/** What a person typed for a profile, checked. `known` gives the level of a role that may be named. */
export function cleanProfile(raw: unknown, code: string, known: (c: string) => { name: string; level: string } | null): RoleProfile {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, level = txt(o.level, 3), cls = txt(o.cls, 4), objective = txt(o.objective, 600), given = (o.parts && typeof o.parts === 'object' ? o.parts : {}) as Record<string, unknown>;
    if (!own(LEVELS, level)) throw new Error('Choose the level.');
    if (!own(CLASSES, cls)) throw new Error('Choose the technical classification.');
    if (objective.length < 20) throw new Error('Describe the objective in at least 20 characters.');
    const parts: Record<string, string[]> = {};
    for (const k of Object.keys(SECTIONS)) {
        const l = Array.from(new Set((Array.isArray(given[k]) ? (given[k] as unknown[]) : []).map((x) => txt(x, 260)).filter((x) => x.length > 0)));
        if (l.length > 15) throw new Error(`${SECTIONS[k]}: keep it to 15 lines.`);
        if (l.some((x) => x.length < 5)) throw new Error(`${SECTIONS[k]}: each line needs at least 5 characters.`);
        if (l.length) parts[k] = l;
    }
    if (!parts.D) throw new Error('Give the key duties.');
    if (Object.keys(parts).filter((k) => k !== 'K').length < MIN_SECTIONS) throw new Error(`Fill at least ${MIN_SECTIONS} sections of responsibilities.`);
    const line = (k: Tie, most: number) => {
        const l = Array.from(new Set((Array.isArray(o[k]) ? (o[k] as unknown[]) : []).map((x) => { const v = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>, s = typeof x === 'string' ? x : txt(v.code, 12) || `~${txt(v.name, 120)}`; return s.startsWith('~') ? `~${txt(s.slice(1), 120).replace(/;/g, ',')}` : s; }).filter((s) => s.length > 1)));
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
    return { level, cls, objective, parts, up, peer, down };
}
/** The same profile with names in its reporting line. */
export const viewProfile = (p: RoleProfile, name: (c: string) => string): ProfileView => { const l = (x: string[]) => x.map((c) => (c[0] === '~' ? { code: '', name: c.slice(1) } : { code: c, name: name(c) })); return { level: p.level, cls: p.cls, objective: p.objective, parts: p.parts, up: l(p.up), peer: l(p.peer), down: l(p.down) }; };
