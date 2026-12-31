import type { Entry, Library } from './roleGuide';

/**
 * One responsibility and one measure, all the way down.
 *
 * Every role stands on one of eight tiers. A shared responsibility says at each tier what it asks for there: the chief
 * sets the policy, the manager turns it into procedures, the operator follows it. The library keeps the texts:
 *
 *   themes      shared responsibilities, with a title and an explanation for each tier
 *   cascades    the three core duties of each function, tier by tier
 *   ladders     the role that stands on each tier of a function
 *   kpis        measures, each with its parent, the tiers that carry it, its variants and a typical target
 */
export const TIERS: Record<string, { name: string; scope: string; about: string }> = {
    CHF: { name: 'Chief', scope: 'Whole organization', about: 'Sets direction, policy and limits, and answers for the whole' },
    DIR: { name: 'Director', scope: 'Function or division', about: 'Turns strategy into rules, plans and money of a function' },
    REG: { name: 'Regional manager', scope: 'Region', about: 'Brings plan and policy to all sites and compares them' },
    MGR: { name: 'Manager', scope: 'Site or department', about: 'Runs a department by its plan, people and budget' },
    SEC: { name: 'Section manager', scope: 'Section', about: 'Runs a part of the department day by day' },
    SUP: { name: 'Supervisor or team leader', scope: 'Team and shift', about: 'Leads people at the place of work' },
    SPC: { name: 'Specialist', scope: 'Own field', about: 'Advises, designs and proves in own field' },
    EXE: { name: 'Execution', scope: 'Own work', about: 'Does the work and answers for the result' },
};
export const TIER_KEYS = Object.keys(TIERS);
const TIER_OF: Record<string, string> = { GOV: 'CHF', EXC: 'CHF', SNR: 'DIR', REG: 'REG', MGT: 'MGR', SEC: 'SEC', SUV: 'SUP', PRO: 'SPC', TEC: 'SPC', EXE: 'EXE', CLR: 'EXE', SUP: 'EXE', TRN: 'EXE' };
export const tierOf = (level: string | undefined) => (level && Object.prototype.hasOwnProperty.call(TIER_OF, level) ? TIER_OF[level] : 'EXE');
/** Which criteria a tier is measured by: `at` at the top, `am` for people who lead, `a` for people who do. */
export const altitude = (tier: string) => (['CHF', 'DIR', 'REG'].includes(tier) ? 'at' : ['MGR', 'SEC', 'SUP'].includes(tier) ? 'am' : 'a');

export const FUNCTIONS: Record<string, string> = { FIN: 'Finance', HRM: 'Human resources', COM: 'Commercial and sales', MKT: 'Marketing', CUS: 'Customer service', OPS: 'Manufacturing', MNT: 'Maintenance', QLT: 'Quality', HSE: 'Safety, health and environment', SCM: 'Supply chain', PRC: 'Procurement', ITC: 'Information technology', PRJ: 'Projects', RSK: 'Risk and audit', LEG: 'Legal and compliance', ADM: 'Administration', FAC: 'Property and facilities', RND: 'Research and development', STR: 'Strategy and policy', ENG: 'Engineering', GEN: 'General management', PRO: 'Primary production and crafts', TRA: 'Transport', SEQ: 'Security', SRV: 'Services to people' };
const OF_CLASS: Record<string, string> = { FINA: 'FIN', PEOP: 'HRM', CUST: 'CUS', OPER: 'OPS', MAIN: 'MNT', QUAL: 'QLT', SAFE: 'HSE', SUPP: 'SCM', PROC: 'PRC', TECH: 'ITC', PROJ: 'PRJ', AUDI: 'RSK', LEGA: 'LEG', ADMI: 'ADM', FACI: 'FAC', SCIE: 'RND', STRA: 'STR', ENGI: 'ENG', GOVN: 'GEN', CONS: 'PRJ', AGRI: 'PRO', EXTR: 'PRO', UTIL: 'PRO', CRAF: 'PRO', TRAN: 'TRA', SECU: 'SEQ', DEFE: 'SEQ', HEAL: 'SRV', EDUC: 'SRV', HOSP: 'SRV', PERS: 'SRV', SOCI: 'SRV', CREA: 'SRV', PUBL: 'SRV' };
const MARKETING = /market(ing| research)|\bbrand|advert|promot|communicat|public relation|\bmedia\b|publicity|campaign|copywriter|\bPR\b/i;
/** The function of a role, from its technical classification. Marketing stands beside sales. */
export const functionOf = (cls: string | undefined, name = '') => (cls === 'COMM' ? (MARKETING.test(name) ? 'MKT' : 'COM') : OF_CLASS[cls ?? ''] ?? 'GEN');

const own = (o: object | undefined, k: string) => !!o && Object.prototype.hasOwnProperty.call(o, k), one = (e: Entry | undefined, k: string) => e?.f[k]?.[0] ?? '', list = (s: string) => s.split(/[ ,]+/).filter(Boolean);
/** A shared responsibility or a core duty of a function. */
export const threadOf = (lib: Library, key: string): Entry | undefined => (own(lib.themes, key) ? lib.themes[key] : own(lib.cascades, key) ? lib.cascades[key] : undefined);
export const tierText = (e: Entry | undefined, tier: string): { title: string; detail: string } | null => { const s = one(e, tier); if (!s) return null; const i = s.indexOf('|'); return i < 0 ? { title: s, detail: '' } : { title: s.slice(0, i), detail: s.slice(i + 1) }; };

// ----- Measures -----

export const AREAS_KPI: Record<string, string> = { SAF: 'Safety', QUA: 'Quality', DEL: 'Delivery', EFF: 'Efficiency and assets', COS: 'Cost', SUS: 'Sustainability', MOR: 'People and morale', CUS: 'Customers and users', GRO: 'Growth and finance', GOV: 'Compliance and control', MAT: 'Organization maturity', SLF: 'Own performance' };
export const FREQUENCY: Record<string, string> = { day: 'Every day', week: 'Every week', month: 'Every month', quarter: 'Every quarter', year: 'Every year' };
export const DIRECTION: Record<string, string> = { hi: 'Higher is better', lo: 'Lower is better', in: 'Inside the range' };
export interface KpiVariant { code: string; name: string; how: string; target: string }
export interface KpiView { code: string; name: string; area: string; unit: string; dir: string; target: string; amber: string; freq: string; how: string; about: string; tiers: string[]; fn: string[]; /** The measure of the level above that this one drives. */ parent: string; parentName: string; /** The measures of the levels below that drive this one. */ drivers: Array<{ code: string; name: string; tiers: string[] }>; variants: KpiVariant[] }
export const kpiCode = (key: string) => `KPI-${key.slice(0, 3)}-${key.slice(3)}`;
const keyOf = (code: string) => code.replace(/^KPI-/, '').replace('-', '').slice(0, 5);
export function kpiView(lib: Library, key: string): KpiView | null {
    const k = keyOf(key), e = own(lib.kpis, k) ? lib.kpis[k] : undefined; if (!e) return null;
    const parent = one(e, 'parent').replace('-', '');
    return { code: kpiCode(k), name: e.title, area: one(e, 'area'), unit: one(e, 'unit'), dir: one(e, 'dir'), target: one(e, 'target'), amber: one(e, 'amber'), freq: one(e, 'freq'), how: one(e, 'how'), about: one(e, 'about'), tiers: list(one(e, 'tiers')), fn: list(one(e, 'fn')), parent: own(lib.kpis, parent) ? kpiCode(parent) : '', parentName: own(lib.kpis, parent) ? lib.kpis[parent].title : '', drivers: Object.values(lib.kpis).filter((x) => one(x, 'parent') === k).map((x) => ({ code: kpiCode(x.key), name: x.title, tiers: list(one(x, 'tiers')) })), variants: (e.f.v ?? []).map((s, i) => { const [name, how = '', target = ''] = s.split('|'); return { code: `${kpiCode(k)}.V${i + 1}`, name, how, target }; }) };
}
export const allKpis = (lib: Library): KpiView[] => Object.keys(lib.kpis ?? {}).flatMap((k) => kpiView(lib, k) ?? []);
/** The measures that a role carries: the ones of its function and the common ones, at its tier. */
export function kpisOf(lib: Library, level: string, cls: string, name = ''): KpiView[] {
    const tier = tierOf(level), fn = functionOf(cls, name), order = Object.keys(AREAS_KPI);
    return Object.values(lib.kpis ?? {}).filter((e) => { const f = list(one(e, 'fn')); return (f.includes('*') || f.includes(fn)) && list(one(e, 'tiers')).includes(tier); }).flatMap((e) => kpiView(lib, e.key) ?? []).sort((a, b) => order.indexOf(a.area) - order.indexOf(b.area) || a.code.localeCompare(b.code));
}
/** A target as numbers, where it is one: “95”, “0 to -2”. Words such as “standard” give nothing, so somebody sets the figure. */
export function figures(s: string): number[] { const t = s.replace(/−/g, '-').replace(/,/g, '').trim(); if (/^[+-]?\d+(\.\d+)?$/.test(t)) return [Number(t)]; const m = /^([+-]?\d+(?:\.\d+)?) to ([+-]?\d+(?:\.\d+)?)$/.exec(t); return m ? [Number(m[1]), Number(m[2])].sort((a, b) => a - b) : []; }
export type Light = 'green' | 'amber' | 'red' | '';
/** Green at the target, amber up to the warning limit, red beyond it. */
export function lightOf(dir: string, target: string, amber: string, actual: number | null): Light {
    const t = figures(target), a = figures(amber); if (actual === null || !Number.isFinite(actual) || !t.length) return '';
    if (dir === 'in' || t.length === 2) { const [lo, hi] = [t[0], t[t.length - 1]]; if (actual >= lo && actual <= hi) return 'green'; if (!a.length) return 'red'; const w = a.length === 2 ? a : [lo - Math.abs(a[0] - hi), a[0]]; return actual >= Math.min(...w) && actual <= Math.max(...w) ? 'amber' : 'red'; }
    const good = (x: number, y: number) => (dir === 'lo' ? x <= y : x >= y); return good(actual, t[0]) ? 'green' : a.length && good(actual, a[0]) ? 'amber' : 'red';
}

// ----- Ladders -----

export interface LadderView { key: string; name: string; steps: Array<{ tier: string; code: string; name: string }> }
export const laddersOf = (lib: Library, name: (code: string) => string): LadderView[] => Object.values(lib.ladders ?? {}).map((e) => ({ key: e.key, name: e.title, steps: TIER_KEYS.map((t) => { const code = one(e, t); return { tier: t, code, name: code ? name(code) : '' }; }) }));
