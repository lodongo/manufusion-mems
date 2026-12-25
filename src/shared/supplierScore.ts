// How a supplier's performance is scored. Pure rules: every figure is a percentage where more is better, each has a target
// and a weight, and a figure with nothing to measure is left out instead of counting as zero.

export const KPI_KEYS = ['delivery', 'levels', 'quality', 'invoices', 'quotes', 'confirm', 'evaluation', 'hours'] as const;
export type KpiKey = (typeof KPI_KEYS)[number];
export const KPI: Record<KpiKey, { label: string; about: string; target: number; weight: number }> = {
    delivery: { label: 'Delivered when promised', about: 'Order lines fully delivered by the promised date, of all lines that fell due.', target: 95, weight: 25 },
    levels: { label: 'Service levels met', about: 'Response, arrival and finish times kept on closed jobs. Misses we caused do not count.', target: 95, weight: 20 },
    quality: { label: 'Quality accepted', about: 'Goods accepted at inspection and not sent back, and the rating of closed jobs.', target: 98, weight: 20 },
    invoices: { label: 'Invoices right first time', about: 'Invoices and service claims not rejected or cancelled for an error.', target: 95, weight: 10 },
    quotes: { label: 'Quotations answered', about: 'Invitations to quote that the supplier answered, also by declining.', target: 90, weight: 5 },
    confirm: { label: 'Orders confirmed in time', about: 'Orders the supplier confirmed within the agreed days.', target: 90, weight: 5 },
    evaluation: { label: 'Evaluation by our people', about: 'The latest approved supplier evaluation.', target: 80, weight: 10 },
    hours: { label: 'Hours claimed correctly', about: 'Value confirmed of the value claimed on timesheets.', target: 98, weight: 5 },
};
export interface KpiRule { on: boolean; target: number; weight: number }
export interface ScoreRules { kpis: Record<KpiKey, KpiRule>; good: number; watch: number; confirmDays: number; documentDays: number }
export const RULES_DEFAULT: ScoreRules = { kpis: Object.fromEntries(KPI_KEYS.map((k) => [k, { on: true, target: KPI[k].target, weight: KPI[k].weight }])) as Record<KpiKey, KpiRule>, good: 90, watch: 75, confirmDays: 2, documentDays: 30 };
export type Measure = { good: number; of: number; count: number };
export type Band = 'good' | 'watch' | 'poor' | 'none';
export interface ScoreKpi { key: KpiKey; label: string; about: string; pct: number | null; target: number; weight: number; count: number; band: Band }
export interface Score { score: number | null; band: Band; kpis: ScoreKpi[]; measured: number }

const r1 = (n: number) => Math.round(n * 10) / 10;
export const scoreBand = (n: number | null, r: Pick<ScoreRules, 'good' | 'watch'>): Band => (n === null ? 'none' : n >= r.good ? 'good' : n >= r.watch ? 'watch' : 'poor');
/** Reads saved rules. Anything missing or out of range falls back to the default. */
export function readRules(raw: unknown): ScoreRules {
    const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, k = (d.kpis && typeof d.kpis === 'object' ? d.kpis : {}) as Record<string, Partial<KpiRule>>;
    const n = (v: unknown, min: number, max: number, or: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : or);
    const good = n(d.good, 1, 100, 90), watch = n(d.watch, 0, 99, 75);
    return { kpis: Object.fromEntries(KPI_KEYS.map((key) => [key, { on: k[key]?.on !== false, target: n(k[key]?.target, 1, 100, KPI[key].target), weight: n(k[key]?.weight, 0, 100, KPI[key].weight) }])) as Record<KpiKey, KpiRule>, good: watch < good ? good : 90, watch: watch < good ? watch : 75, confirmDays: n(d.confirmDays, 1, 60, 2), documentDays: n(d.documentDays, 0, 180, 30) };
}
/** Problems with rules somebody wants to save. */
export function ruleProblems(raw: Record<string, unknown>): string[] {
    const out: string[] = [], k = (raw.kpis ?? {}) as Record<string, KpiRule>, num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
    for (const key of KPI_KEYS) { const x = k[key]; if (!x || typeof x.on !== 'boolean' || !num(x.target) || x.target < 1 || x.target > 100 || !num(x.weight) || x.weight < 0 || x.weight > 100) out.push(`${KPI[key].label}: target from 1 to 100 and weight from 0 to 100`); }
    if (!out.length && !KPI_KEYS.some((key) => k[key].on && k[key].weight > 0)) out.push('At least one measure with a weight');
    if (!num(raw.good) || !num(raw.watch) || !((raw.watch as number) < (raw.good as number)) || (raw.good as number) > 100 || (raw.watch as number) < 0) out.push('"Good" above "Watch", both up to 100');
    if (!num(raw.confirmDays) || (raw.confirmDays as number) < 1 || (raw.confirmDays as number) > 60) out.push('Days to confirm an order from 1 to 60');
    if (!num(raw.documentDays) || (raw.documentDays as number) < 0 || (raw.documentDays as number) > 180) out.push('Days before a document ends from 0 to 180');
    return out;
}
export const addMeasure = (a: Measure, good: number, of: number, count = 1) => { a.good += good; a.of += of; a.count += count; };
/** Each figure against its target (never more than 100%), weighted over the figures that could be measured. */
export function scoreOf(m: Record<KpiKey, Measure>, r: ScoreRules): Score {
    let sum = 0, weight = 0, measured = 0;
    const kpis = KPI_KEYS.filter((k) => r.kpis[k].on).map((key): ScoreKpi => {
        const x = m[key], rule = r.kpis[key], pct = x.of > 0 ? r1(Math.min(100, Math.max(0, (x.good / x.of) * 100))) : null, reach = pct === null ? null : Math.min(100, (pct / rule.target) * 100);
        if (reach !== null) { measured += 1; sum += reach * rule.weight; weight += rule.weight; }
        return { key, label: KPI[key].label, about: KPI[key].about, pct, target: rule.target, weight: rule.weight, count: x.count, band: scoreBand(reach, r) };
    });
    const score = weight > 0 ? r1(sum / weight) : null;
    return { score, band: scoreBand(score, r), kpis, measured };
}
