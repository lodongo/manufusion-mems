import { figures, functionOf, kpisOf, lightOf, tierOf, TIERS, kpiView, type Light } from './roleCascade';
import { dutyText, guideOf, type Library } from './roleGuide';
import { SECTIONS, dutiesOf, dutyCode, sectionsOf, two, type RoleProfile } from './roleProfile';

/**
 * Capability assessment of one person against the roles that the person holds.
 *
 *   section of responsibilities    unit standard          US03 Safety and health
 *   responsibility                 specific outcome       7233-018.03.02
 *   assessment criterion           okay or not okay       7233-018.03.02.A1
 *
 * A cycle runs for twelve months: a baseline (month 0) and one review for each period. The person answers first, the
 * assessor confirms. The answers of one outcome are kept as a string with one sign for each criterion: 1 okay, 0 not
 * okay, - not answered. The role set-up of a job role says what is adopted, by when each unit is due, how it is
 * assessed, which units are gates and which KPIs count with which target.
 */
export const METHODS: Record<string, string> = { OBS: 'Observation at work', QST: 'Questions and answers', REC: 'Check of records and results', TST: 'Practical test', KPI: 'KPI result' };
/** Usual method, month by which the unit is complete, and whether it is a gate. */
export const UNIT_PLAN: Record<string, [method: string, due: number, gate: boolean]> = { S: ['OBS', 1, true], M: ['REC', 1, false], G: ['REC', 3, false], D: ['OBS', 6, false], Q: ['OBS', 3, false], V: ['REC', 6, false], T: ['TST', 6, false], B: ['OBS', 6, false], N: ['OBS', 6, false], X: ['QST', 9, false], C: ['REC', 9, false], P: ['OBS', 9, false], R: ['QST', 9, false], E: ['REC', 12, false], L: ['OBS', 12, false], W: ['REC', 12, false], H: ['OBS', 6, false] };
const planOf = (k: string) => UNIT_PLAN[k] ?? ['OBS', 12, false];
export const EVERY: Record<number, string> = { 1: 'Every month', 3: 'Every 3 months', 6: 'Every 6 months' };
export const TARGET = 85, MONTHS = 12;
export const UNIT_KEYS = Object.keys(SECTIONS).filter((k) => k !== 'K');

// ----- Role set-up -----

export interface UnitSetup { on: boolean; gate: boolean; due: number; method: string }
export interface KpiSetup { on: boolean; variant: string; target: string; amber: string; weight: number }
/** What a job role adopts. Only what differs from the usual is kept. `off` holds codes of responsibilities and of criteria. */
export interface RoleSetup { off: string[]; units: Record<string, UnitSetup>; kpis: Record<string, KpiSetup>; target: number; every: number }
export const NO_SETUP: RoleSetup = { off: [], units: {}, kpis: {}, target: TARGET, every: 1 };
export const usualUnit = (k: string): UnitSetup => { const [method, due, gate] = planOf(k); return { on: true, gate, due, method }; };
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v), text = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** A set-up from a form. Wrong values are refused with words that say what to do. */
export function cleanSetup(raw: unknown, known: { items: Set<string>; kpis: Set<string> }): RoleSetup {
    const b = isObj(raw) ? raw : {}, off = Array.from(new Set((Array.isArray(b.off) ? b.off : []).map(String))); if (off.length > 6000 || off.some((c) => !known.items.has(c))) throw new Error('A responsibility or criterion is not part of this role. Open the set-up again.');
    const target = Number(b.target), every = Number(b.every); if (!Number.isInteger(target) || target < 50 || target > 100) throw new Error('Set the target between 50 and 100 percent.'); if (!EVERY[every]) throw new Error('Choose how often people are reviewed.');
    const units: Record<string, UnitSetup> = {}; for (const [k, v] of Object.entries(isObj(b.units) ? b.units : {})) { if (!UNIT_KEYS.includes(k) || !isObj(v)) throw new Error('Choose a unit of this role.'); const due = Number(v.due), method = String(v.method); if (!Number.isInteger(due) || due < 0 || due > MONTHS) throw new Error(`${SECTIONS[k]}: choose a month from 0 to ${MONTHS}.`); if (!Object.prototype.hasOwnProperty.call(METHODS, method)) throw new Error(`${SECTIONS[k]}: choose the assessment method.`); units[k] = { on: v.on !== false, gate: v.gate === true, due, method }; }
    const S = units.S ?? usualUnit('S'); if (!S.on || !S.gate) throw new Error('Safety and health stays adopted and stays a gate.');
    const kpis: Record<string, KpiSetup> = {}; for (const [c, v] of Object.entries(isObj(b.kpis) ? b.kpis : {})) { if (!known.kpis.has(c) || !isObj(v)) throw new Error('Choose KPIs from the list.'); const t = text(v.target, 40), a = text(v.amber, 40), w = Number(v.weight ?? 1), on = v.on !== false; if (on && !figures(t).length) throw new Error(`${c}: give the target as a number, or as “low to high”.`); if (on && a && !figures(a).length) throw new Error(`${c}: give the warning limit as a number.`); if (!Number.isInteger(w) || w < 1 || w > 5) throw new Error(`${c}: choose a weight from 1 to 5.`); const variant = String(v.variant ?? ''); if (variant && !known.kpis.has(variant.split('.')[0])) throw new Error(`${c}: choose a variant of the list.`); kpis[c] = { on, variant, target: t, amber: a, weight: w }; }
    return { off: off.sort(), units, kpis, target, every };
}

// ----- What a person is assessed against -----

export interface FrameDuty { code: string; role: number; title: string; detail: string; method: string; a: Array<{ code: string; text: string }> }
export interface FrameUnit { k: string; code: string; name: string; gate: boolean; due: number; duties: FrameDuty[] }
export interface FrameKpi { code: string; variant: string; name: string; area: string; unit: string; dir: string; target: string; amber: string; freq: string; how: string; weight: number; scope: string; parent: string; parentName: string }
export interface FrameRole { code: string; name: string; level: string; tier: string; job: string; jobTitle: string }
export interface Frame { roles: FrameRole[]; units: FrameUnit[]; kpis: FrameKpi[]; target: number; every: number }
export interface FrameInput { job: string; jobTitle: string; setup: RoleSetup; roles: Array<{ code: string; name: string; p: RoleProfile }> }
/** Puts the adopted responsibilities of all roles of a person together. A shared responsibility counts once. */
export function frameOf(lib: Library, jobs: FrameInput[], all = false): Frame {
    const roles: FrameRole[] = [], units = new Map<string, FrameUnit>(), kpis = new Map<string, FrameKpi>(), shared = new Set<string>();
    for (const j of jobs) for (const r of j.roles) {
        const at = roles.push({ code: r.code, name: r.name, level: r.p.level, tier: tierOf(r.p.level), job: j.job, jobTitle: j.jobTitle }) - 1, read = { lib, role: r.code, p: r.p }, off = new Set(all ? [] : j.setup.off);
        for (const k of sectionsOf(r.p)) {
            if (k === 'K') continue; const u = j.setup.units[k] ?? usualUnit(k); if (!u.on && !all) continue;
            const unit = units.get(k) ?? { k, code: '', name: SECTIONS[k], gate: u.gate, due: u.due, duties: [] }; unit.gate ||= u.gate; unit.due = Math.min(unit.due, u.due);
            for (const d of dutiesOf(r.p, k)) {
                const code = dutyCode(r.code, k, d.n); if (off.has(code) || (d.flag.startsWith('@') && shared.has(k + d.flag))) continue;
                const a = guideOf(read, k, d).a.map((t, i) => ({ code: `${code}.A${i + 1}`, text: t })).filter((x) => !off.has(x.code)); if (!a.length) continue; if (d.flag.startsWith('@')) shared.add(k + d.flag);
                unit.duties.push({ code, role: at, ...dutyText(read, k, d), method: u.method, a });
            }
            if (unit.duties.length) units.set(k, unit);
        }
        const tier = tierOf(r.p.level), extra = Object.entries(j.setup.kpis).filter(([, v]) => v.on).flatMap(([c]) => kpiView(lib, c) ?? []);
        for (const x of [...kpisOf(lib, r.p.level, r.p.cls, r.name), ...extra]) { const s = j.setup.kpis[x.code]; if (kpis.has(x.code) || (s && !s.on)) continue; const v = x.variants.find((y) => y.code === s?.variant); kpis.set(x.code, { code: x.code, variant: v?.code ?? '', name: v?.name ?? x.name, area: x.area, unit: x.unit, dir: x.dir, target: s?.target || v?.target || x.target, amber: s ? s.amber : v ? '' : x.amber, freq: x.freq, how: v?.how ?? x.how, weight: s?.weight ?? 1, scope: TIERS[tier].scope, parent: x.parent, parentName: x.parentName }); }
    }
    const order = Object.keys(SECTIONS), list = [...units.values()].sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k)); list.forEach((u, i) => { u.code = `US${two(i + 1)}`; });
    return { roles, units: list, kpis: [...kpis.values()], target: Math.max(...jobs.map((j) => j.setup.target), 50), every: Math.min(...jobs.map((j) => j.setup.every), 12) };
}
export const functionName = (p: { cls: string }, name: string) => functionOf(p.cls, name);

// ----- Answers -----

/** Answers by the code of the outcome. */
export type Answers = Record<string, string>;
export interface Note { self?: string; rater?: string; method?: string }
export interface KpiResult { self: number | null; actual: number | null; note: string }
export interface Review { strengths: string; gaps: string; agreed: string; comment: string }
export const NO_REVIEW: Review = { strengths: '', gaps: '', agreed: '', comment: '' };
export type PeriodState = 'open' | 'submitted' | 'reviewed' | 'signed';
export const PERIOD_STATES: Record<PeriodState, string> = { open: 'Self-assessment', submitted: 'With the assessor', reviewed: 'Waits for signature', signed: 'Closed' };
export interface Period { month: number; state: PeriodState; self: Answers; rater: Answers; notes: Record<string, Note>; kpis: Record<string, KpiResult>; review: Review; selfAt: string; raterAt: string; raterName: string; signedAt: string; signNote: string; reopened: string }
export const answer = (a: Answers, d: FrameDuty) => { const s = a[d.code] ?? ''; return d.a.map((_, i) => (s[i] === '1' || s[i] === '0' ? s[i] : '-')).join(''); };
/** Answers from a form: known outcomes only, the right length, known signs. */
export function cleanAnswers(raw: unknown, frame: Frame): Answers {
    const out: Answers = {}, by = new Map(frame.units.flatMap((u) => u.duties.map((d) => [d.code, d.a.length] as const)));
    for (const [c, v] of Object.entries(isObj(raw) ? raw : {})) { const n = by.get(c); if (n === undefined || typeof v !== 'string' || v.length !== n || !/^[01-]+$/.test(v)) throw new Error('An answer does not fit this assessment. Open it again.'); out[c] = v; }
    return out;
}
export interface Tally { ok: number; no: number; n: number }
export interface UnitScore extends Tally { k: string; code: string; name: string; gate: boolean; due: number; done: boolean }
export interface Score extends Tally { percent: number; units: UnitScore[]; gates: boolean; competent: boolean; unitsDone: number }
const pct = (a: number, b: number) => (b ? Math.floor((a / b) * 1000) / 10 : 0);
/** Okay criteria against all adopted criteria. A unit is competent when every criterion is okay. */
export function scoreOf(frame: Frame, a: Answers): Score {
    const units = frame.units.map((u) => { let ok = 0, no = 0, n = 0; for (const d of u.duties) for (const c of answer(a, d)) { n++; if (c === '1') ok++; else if (c === '0') no++; } return { k: u.k, code: u.code, name: u.name, gate: u.gate, due: u.due, ok, no, n, done: n > 0 && ok === n }; });
    const sum = (f: (u: UnitScore) => number) => units.reduce((t, u) => t + f(u), 0), ok = sum((u) => u.ok), n = sum((u) => u.n), gates = units.filter((u) => u.gate).every((u) => u.done);
    return { ok, no: sum((u) => u.no), n, percent: pct(ok, n), units, gates, unitsDone: units.filter((u) => u.done).length, competent: n > 0 && gates && units.every((u) => u.done) };
}
export const unitPercent = (u: Tally) => pct(u.ok, u.n);
/** The months in which a cycle is reviewed: 0 is the baseline. */
export const monthsOf = (every: number) => Array.from({ length: MONTHS / every + 1 }, (_, i) => i * every);
export const addMonths = (day: string, n: number) => { const [y, m, d] = day.split('-').map(Number), last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10); };
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
/** The state of the person as it counts: what an assessor last confirmed, and until then the own answers. */
export function latestOf(frame: Frame, periods: Period[]): { score: Score; confirmed: boolean; month: number; answers: Answers } {
    const l = [...periods].sort((a, b) => b.month - a.month), done = l.find((p) => p.state === 'reviewed' || p.state === 'signed'); if (done) return { score: scoreOf(frame, done.rater), confirmed: true, month: done.month, answers: done.rater };
    const mine = l[0]; return { score: scoreOf(frame, mine?.self ?? {}), confirmed: false, month: mine?.month ?? 0, answers: mine?.self ?? {} };
}
/** What the assessor must still answer before the review can be closed: every unit that is due by this month. */
export const openUnits = (frame: Frame, p: Period): UnitScore[] => scoreOf(frame, p.rater).units.filter((u) => u.due <= p.month && u.ok + u.no < u.n);
/** Moves answers to a new version of the assessment. An answer stays where the criterion still says the same. */
export function carry(from: Frame, to: Frame, a: Answers): Answers {
    const was = new Map(from.units.flatMap((u) => u.duties.flatMap((d) => { const s = answer(a, d); return d.a.map((c, i) => [`${d.code}|${c.text}`, s[i]] as const); }))), out: Answers = {};
    for (const u of to.units) for (const d of u.duties) { const s = d.a.map((c) => was.get(`${d.code}|${c.text}`) ?? '-').join(''); if (/[01]/.test(s)) out[d.code] = s; } return out;
}
export const kpiLight = (k: FrameKpi, r: KpiResult | undefined): Light => lightOf(k.dir, k.target, k.amber, r?.actual ?? r?.self ?? null);
/** KPIs on target by weight. Empty while no KPI has both a target in figures and a result. */
export function kpiScore(frame: Frame, r: Record<string, KpiResult>): { percent: number | null; green: number; amber: number; red: number; open: number } {
    const t = { green: 0, amber: 0, red: 0, open: 0 }; let all = 0, good = 0; for (const k of frame.kpis) { const l = kpiLight(k, r[k.code]); if (!l) { t.open++; continue; } t[l]++; all += k.weight; if (l === 'green') good += k.weight; } return { ...t, percent: all ? pct(good, all) : null };
}
