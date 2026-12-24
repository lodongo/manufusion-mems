/**
 * When a purchase needs the full request for proposal, and the arithmetic of its two envelopes.
 * No database access: shared by the server and the screens.
 */
export interface Criterion { code: string; label: string; weight: number }
export interface RfpRules {
    /** Full process from this value in the organization currency; 0 switches the value test off. */
    fromValue: number;
    /** Purchasing categories that always need it: `asset|CODE` or `service|CODE`. */
    categories: string[];
    /** Assets marked critical, or replacing an asset of criticality class A. */
    criticalAssets: boolean;
    techWeight: number;
    passMark: number;
    /** Suppliers may ask until this many days before closing; a later answer or change moves the closing time. */
    questionDays: number;
    criteria: Criterion[];
}
export const DEFAULT_RFP: RfpRules = {
    fromValue: 5_000_000, categories: [], criticalAssets: true, techWeight: 60, passMark: 70, questionDays: 3,
    criteria: [
        { code: 'SPEC', label: 'Meets the specification', weight: 35 }, { code: 'METHOD', label: 'Method, delivery plan and team', weight: 20 },
        { code: 'RECORD', label: 'Experience with similar work', weight: 15 }, { code: 'SUPPORT', label: 'Support, spares and training', weight: 15 }, { code: 'HSEQ', label: 'Quality, safety and environment', weight: 15 },
    ],
};
const text = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export function readCriteria(raw: unknown): Criterion[] {
    if (!Array.isArray(raw) || raw.length < 2 || raw.length > 15) throw new Error('Use 2 to 15 technical criteria.');
    const seen = new Set<string>(), out = raw.map((x, i): Criterion => {
        const v = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>, label = text(v.label, 80), weight = Number(v.weight), code = text(v.code, 12).toUpperCase().replace(/[^A-Z0-9_]/g, '') || `C${i + 1}`;
        if (label.length < 3) throw new Error(`Criterion ${i + 1}: enter a name.`);
        if (!Number.isInteger(weight) || weight < 1 || weight > 100) throw new Error(`${label}: the weight is a whole number from 1 to 100.`);
        if (seen.has(code)) throw new Error(`${label}: its code is used twice.`);
        seen.add(code);
        return { code, label, weight };
    });
    const sum = out.reduce((s, c) => s + c.weight, 0);
    if (sum !== 100) throw new Error(`The technical criteria add up to ${sum}. They must add up to 100.`);
    return out;
}
export function readRfpRules(raw: unknown): RfpRules {
    const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const whole = (k: string, label: string, min: number, max: number) => { const n = Number(v[k]); if (v[k] === '' || v[k] === null || !Number.isInteger(n) || n < min || n > max) throw new Error(`${label}: enter a whole number from ${min} to ${max}.`); return n; };
    const fromValue = Number(v.fromValue);
    if (!Number.isFinite(fromValue) || fromValue < 0 || fromValue > 1e13) throw new Error('Enter the value from which the full process applies, or zero.');
    const categories = Array.from(new Set((Array.isArray(v.categories) ? v.categories : []).map(String).filter((c) => /^(asset|service)\|[A-Za-z0-9_-]{1,40}$/.test(c)))).slice(0, 200);
    const criticalAssets = v.criticalAssets === true;
    if (!fromValue && !categories.length && !criticalAssets) throw new Error('Keep at least one trigger: a value, a category or critical assets.');
    return { fromValue: Math.round(fromValue * 100) / 100, categories, criticalAssets, techWeight: whole('techWeight', 'Technical weight', 20, 90), passMark: whole('passMark', 'Pass mark', 40, 95), questionDays: whole('questionDays', 'Question period', 1, 30), criteria: readCriteria(v.criteria) };
}
/** Every reason why these lines need the full process; empty when none applies. */
export function rfpReasons(rules: RfpRules, lines: Array<{ type?: unknown; categoryCode?: unknown; categoryName?: unknown; critical?: unknown }>, estimate: number): string[] {
    const out: string[] = [];
    if (rules.fromValue > 0 && estimate >= rules.fromValue) out.push(`The value is ${rules.fromValue.toLocaleString('en-US')} or more`);
    if (rules.criticalAssets && lines.some((l) => l.type === 'asset' && l.critical === true)) out.push('A critical asset is bought');
    for (const c of new Set(lines.filter((l) => rules.categories.includes(`${l.type}|${l.categoryCode}`)).map((l) => String(l.categoryName || l.categoryCode)))) out.push(`${c} always needs it`);
    return out;
}
/** Weighted average of the evaluators' marks (0 to 10 each), as a percentage. */
export function technicalScore(criteria: Criterion[], scores: Record<string, Record<string, number>>): number {
    const people = Object.values(scores);
    if (!people.length) return 0;
    return Math.round(people.reduce((s, p) => s + criteria.reduce((t, c) => t + ((Number(p[c.code]) || 0) / 10) * c.weight, 0), 0) / people.length * 10) / 10;
}
export const combinedScore = (tech: number, price: number, techWeight: number) => Math.round((tech * techWeight + price * (100 - techWeight)) / 10) / 10;
