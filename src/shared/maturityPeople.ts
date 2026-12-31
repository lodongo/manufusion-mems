// People of Organization Maturity: the rules that the organization coordinator sets, key people with their backups,
// handovers, and the check of every appointment against the rules. Shared by the server and the screens.

type Row = Record<string, any>;
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});
const list = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && !!x))] : []);

export type TeamRole = 'site' | 'sponsor' | 'champion' | 'assessee' | 'assessor' | 'moderator';
/** From the top down, with who appoints them and for what place. */
export const TEAM_ROLES: Array<{ role: TeamRole; one: string; many: string; by: 'coordinator' | 'site'; per: string }> = [
    { role: 'site', one: 'Site coordinator', many: 'Site coordinators', by: 'coordinator', per: 'site' },
    { role: 'sponsor', one: 'Program sponsor', many: 'Program sponsors', by: 'site', per: 'site' },
    { role: 'champion', one: 'Champion', many: 'Champions', by: 'site', per: 'program in a cost center' },
    { role: 'assessee', one: 'Program owner', many: 'Program owners', by: 'site', per: 'program in a cost center' },
    { role: 'assessor', one: 'Assessor', many: 'Assessors', by: 'coordinator', per: 'assessment' },
    { role: 'moderator', one: 'Moderator', many: 'Moderators', by: 'coordinator', per: 'assessment' },
];
export const roleInfo = (role: string) => TEAM_ROLES.find((r) => r.role === role) ?? TEAM_ROLES[0];

export const RULE_MIN = 1, RULE_MAX = 3;
export const AUDIT_PERIODS = { month: 'Month', quarter: 'Quarter', half: 'Half-year', year: 'Year' } as const;
export type AuditPeriod = keyof typeof AUDIT_PERIODS;
export interface PeopleRules {
    counts: Record<TeamRole, { key: number; backup: number }>;
    championPrograms: number; assesseePrograms: number; auditPrograms: number;
    auditPeriod: AuditPeriod; oneAudit: boolean; higherInLower: boolean; auditeeAudits: boolean;
}
export const DEFAULT_RULES: PeopleRules = {
    counts: Object.fromEntries(TEAM_ROLES.map((r) => [r.role, { key: 1, backup: 1 }])) as PeopleRules['counts'],
    championPrograms: 1, assesseePrograms: 1, auditPrograms: 1, auditPeriod: 'quarter', oneAudit: true, higherInLower: false, auditeeAudits: false,
};
const LIMITS = ['championPrograms', 'assesseePrograms', 'auditPrograms'] as const, SWITCHES = ['oneAudit', 'higherInLower', 'auditeeAudits'] as const;
/** The rules as saved, or null when they are not set or not valid. */
export function readRules(value: unknown): PeopleRules | null {
    const v = obj(value), counts = obj(v.counts), ok = (n: unknown) => Number.isInteger(n) && (n as number) >= RULE_MIN && (n as number) <= RULE_MAX;
    if (!TEAM_ROLES.every((r) => ok(obj(counts[r.role]).key) && ok(obj(counts[r.role]).backup)) || !LIMITS.every((k) => ok(v[k])) || !SWITCHES.every((k) => typeof v[k] === 'boolean') || !Object.prototype.hasOwnProperty.call(AUDIT_PERIODS, v.auditPeriod)) return null;
    return { counts: Object.fromEntries(TEAM_ROLES.map((r) => [r.role, { key: counts[r.role].key, backup: counts[r.role].backup }])) as PeopleRules['counts'], championPrograms: v.championPrograms, assesseePrograms: v.assesseePrograms, auditPrograms: v.auditPrograms, auditPeriod: v.auditPeriod, oneAudit: v.oneAudit, higherInLower: v.higherInLower, auditeeAudits: v.auditeeAudits };
}

// ----- Key people, backups and handovers -----

export interface Handover { id: string; from: string; to: string; startsOn: string; endsOn: string; reason: string; by: string; at: string; endedAt?: string; endedBy?: string }
export interface Team { keys: string[]; backups: string[]; handovers: Handover[] }
export type Teams = Partial<Record<TeamRole, Team>>;
/**
 * The team of a role on the record that holds it: the site, the program of a cost center, or the assessment.
 * Appointments from before the rules had one field for each role, and assessees for the whole cost center (`section`).
 */
export function teamOf(record: unknown, role: TeamRole, section?: unknown): Team {
    const r = obj(record), t = obj(r.teams)[role];
    if (t) return { keys: list(obj(t).keys), backups: list(obj(t).backups), handovers: Array.isArray(obj(t).handovers) ? obj(t).handovers : [] };
    const keys = role === 'site' ? list(r.coordinators) : role === 'sponsor' ? list(r.sponsors) : role === 'assessee' ? list(obj(section).assessees) : list([r[role]]);
    return { keys, backups: [], handovers: [] };
}
export const everyone = (t: Team) => [...new Set([...t.keys, ...t.backups])];
export const isCurrent = (h: Handover, today: string) => !h.endedAt && h.startsOn <= today && today <= h.endsOn;
export const isOpenHandover = (h: Handover, today: string) => !h.endedAt && today <= h.endsOn;
/** Who does the work today: the key people, and during a handover the backup in place of the key person. */
export function acting(t: Team, today: string): string[] {
    return [...new Set(t.keys.map((k) => t.handovers.find((h) => h.from === k && t.backups.includes(h.to) && isCurrent(h, today))?.to ?? k))];
}
/** A program owner whom the sponsor named for a week, while nobody is appointed. */
export interface WeekOwner { uid: string; startsOn: string; endsOn: string; by: string; at: string }
export const weekOwners = (program: unknown): WeekOwner[] => (Array.isArray(obj(program).weekOwners) ? obj(program).weekOwners : []);
/** Who does the work of a role in a program today, with the owner of the week where nobody is appointed. */
export function actingIn(program: unknown, role: 'champion' | 'assessee', section: unknown, today: string): string[] {
    const own = acting(teamOf(program, role, section), today); if (own.length || role !== 'assessee') return own; const w = weekOwners(program).find((x) => x.startsOn <= today && today <= x.endsOn); return w ? [w.uid] : [];
}
/** Who stands in when a role is vacant: always the next one above. The sponsor never does, and never gets a stand-in. */
export const ABOVE: Record<TeamRole, Array<'champion' | 'site' | 'coordinator'>> = { assessee: ['champion', 'site', 'coordinator'], champion: ['site', 'coordinator'], site: ['coordinator'], assessor: ['coordinator'], moderator: ['coordinator'], sponsor: [] };
/** People still to be appointed. Without rules one key person is enough. */
export const missingKeys = (t: Team, role: TeamRole, rules: PeopleRules | null) => Math.max(0, (rules?.counts[role].key ?? 1) - t.keys.length);
export const missingBackups = (t: Team, role: TeamRole, rules: PeopleRules | null) => Math.max(0, (rules?.counts[role].backup ?? 0) - t.backups.length);

// ----- The rules against every appointment -----

export function periodOf(date: string, period: AuditPeriod): string {
    const year = date.slice(0, 4), month = Number(date.slice(5, 7)) || 1;
    return period === 'year' ? year : period === 'half' ? `${year} H${month > 6 ? 2 : 1}` : period === 'quarter' ? `${year} Q${Math.ceil(month / 3)}` : date.slice(0, 7);
}
type Rec = { id: string; data: Row };
export interface People { coordinators: string[]; sites: Rec[]; sections: Rec[]; runs: Rec[] }
export interface Post { uid: string; role: TeamRole | 'coordinator'; backup: boolean; siteId: string; sectionId: string; place: string; code: string; runId: string; status: string; date: string }
/** Every appointment, one line for each person, role and place. */
export function postsOf(p: People): Post[] {
    const out: Post[] = [], add = (role: TeamRole, t: Team, x: Partial<Post>) => { for (const [uids, backup] of [[t.keys, false], [t.backups, true]] as const) for (const uid of uids) out.push({ uid, role, backup, siteId: '', sectionId: '', place: '', code: '', runId: '', status: '', date: '', ...x }); };
    for (const uid of p.coordinators) out.push({ uid, role: 'coordinator', backup: false, siteId: '', sectionId: '', place: '', code: '', runId: '', status: '', date: '' });
    for (const s of p.sites) for (const role of ['site', 'sponsor'] as const) add(role, teamOf(s.data, role), { siteId: s.id });
    for (const s of p.sections) if (s.data.included === true && s.data.level === 'cost_center') for (const [code, v] of Object.entries(obj(s.data.programs))) if (obj(v).included === true)
        for (const role of ['champion', 'assessee'] as const) add(role, teamOf(v, role, s.data), { siteId: String(s.data.siteId ?? ''), sectionId: s.id, place: String(s.data.name ?? s.id), code });
    for (const r of p.runs) for (const role of ['assessor', 'moderator'] as const) add(role, teamOf(r.data, role), { siteId: String(r.data.siteId ?? ''), sectionId: String(r.data.sectionId ?? ''), place: String(r.data.sectionName ?? ''), code: String(r.data.programCode ?? ''), runId: r.id, status: String(r.data.status ?? ''), date: String(r.data.scheduledDate ?? '') });
    return out;
}
export interface Issue { key: string; uid: string; size: number; places: string[]; text: string }
/** The place of a higher role that covers a lower one: the whole organization, the site, or the cost center. */
const LOWER: Record<string, TeamRole[]> = { coordinator: ['site', 'sponsor', 'champion', 'assessee', 'assessor', 'moderator'], site: ['sponsor', 'champion', 'assessee', 'assessor', 'moderator'], sponsor: ['champion', 'assessee', 'assessor', 'moderator'], champion: ['assessee'] };
const ROLE_WORD = (role: string) => (role === 'coordinator' ? 'organization coordinator' : roleInfo(role).one.toLowerCase());
const programs = (n: number) => `${n} ${n === 1 ? 'program' : 'programs'}`;
/** Where the appointments break the rules. `text` follows the name of the person. */
export function issuesOf(posts: Post[], rules: PeopleRules): Issue[] {
    const out = new Map<string, Issue>(), put = (uid: string, key: string, size: number, at: Post[], text: string) => out.set(`${uid}|${key}`, { key: `${uid}|${key}`, uid, size, places: [...new Set(at.map((p) => p.sectionId || p.siteId).filter(Boolean))], text });
    const by = new Map<string, Post[]>(); for (const p of posts) by.set(p.uid, [...(by.get(p.uid) ?? []), p]);
    for (const [uid, mine] of by) {
        const open = mine.filter((p) => !p.runId || p.status !== 'archived'), key = mine.filter((p) => !p.backup);
        // Backups count only for who may hold what; the numbers count the key people.
        for (const [role, max, verb] of [['champion', rules.championPrograms, 'champions'], ['assessee', rules.assesseePrograms, 'answers for']] as const)
            for (const section of new Set(key.filter((p) => p.role === role).map((p) => p.sectionId))) {
                const at = key.filter((p) => p.role === role && p.sectionId === section), n = new Set(at.map((p) => p.code)).size;
                if (n > max) put(uid, `${role}|${section}`, n, at, `${verb} ${programs(n)} in ${at[0].place}. The rule allows ${max}.`);
            }
        const audits = key.filter((p) => p.role === 'assessor');
        for (const period of new Set(audits.map((p) => periodOf(p.date, rules.auditPeriod)))) {
            const at = audits.filter((p) => periodOf(p.date, rules.auditPeriod) === period), n = new Set(at.map((p) => p.code)).size;
            if (n > rules.auditPrograms) put(uid, `audits|${period}`, n, at, `assesses ${programs(n)} in ${period}. The rule allows ${rules.auditPrograms}.`);
        }
        const busy = audits.filter((p) => p.status === 'active');
        if (rules.oneAudit && busy.length > 1) put(uid, 'busy', busy.length, busy, `has ${busy.length} open assessments to score at the same time (${busy.map((p) => p.place).join(', ')}). The rule allows 1.`);
        for (const a of open) for (const b of open) {
            if (a === b) continue;
            const site = a.siteId === b.siteId, section = !!a.sectionId && a.sectionId === b.sectionId, where = b.place ? ` in ${b.place}` : '';
            if (LOWER[a.role]?.includes(b.role as TeamRole) && !rules.higherInLower && (a.role === 'coordinator' || (a.role === 'champion' ? section : site)))
                put(uid, `higher|${a.role}|${b.role}|${b.sectionId || b.siteId}`, 1, [b], `is ${ROLE_WORD(a.role)} and cannot also be ${ROLE_WORD(b.role)}${where}. The rules do not let a higher role act in a lower one.`);
            if (b.role === 'assessor' && a.role === 'assessee' && (!rules.auditeeAudits || a.code === b.code))
                put(uid, `auditee|${b.runId}`, 1, [b], rules.auditeeAudits ? `answers for the same program, so cannot assess it${where}.` : `is a program owner, so cannot be assessor${where}. The rules do not allow both.`);
            if (section && ((b.role === 'assessor' && a.role === 'champion' && a.code === b.code) || (b.role === 'moderator' && ['champion', 'assessee'].includes(a.role))))
                put(uid, `independent|${b.role}|${b.runId}`, 1, [b], `is ${ROLE_WORD(a.role)} there, so cannot be ${ROLE_WORD(b.role)}${where}.`);
            if (a.role === 'assessor' && b.role === 'moderator' && a.runId === b.runId)
                put(uid, `two|${b.runId}`, 1, [b], `cannot be both assessor and moderator of the same assessment${where}.`);
        }
    }
    return [...out.values()];
}
/** What a change makes worse. What was already over a limit stays and is only shown. */
export const newIssues = (before: Issue[], after: Issue[]) => { const had = new Map(before.map((i) => [i.key, i.size])); return after.filter((i) => i.size > (had.get(i.key) ?? 0)); };
