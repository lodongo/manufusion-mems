import { findUnit, type UnitDef } from './procurementStandard';

// ---------------------------------------------------------------------------
// Units a purchase may be ordered in, and how each one is received. The registry says what a unit is; the organization
// says in Procurement setup whether it orders in it, how it is received, whether in parts, and where it stands in a list.
// ---------------------------------------------------------------------------

export type PartRule = 'none' | 'absolute' | 'percent' | 'either';
export type ReceiveBy = 'count' | 'weigh' | 'measure' | 'time' | 'reading' | 'accept';
export interface UnitRule { materials: boolean; services: boolean; receive: ReceiveBy; partial: PartRule; whole: boolean; priority: number }
export const RECEIVE_LABEL: Record<ReceiveBy, string> = { count: 'Count', weigh: 'Weigh', measure: 'Measure', time: 'Signed timesheet', reading: 'Meter or statement', accept: 'Acceptance of the work' };
export const PART_LABEL: Record<PartRule, string> = { none: 'In full only', absolute: 'In parts, by value', percent: 'In parts, by percentage', either: 'In parts, by value or percentage' };

export interface OrderUnit extends UnitDef { category: string; categoryCode: string }
/** Units of work that no physical unit covers. Each stands alone: one is never converted into another. */
export const WORK_UNITS: OrderUnit[] = [['SRV-01-001', 'Job', 'job'], ['SRV-01-002', 'Visit', 'visit'], ['SRV-01-003', 'Trip', 'trip'], ['SRV-01-004', 'Month', 'month']].map(([code, label, symbol]) => ({ code, label, symbol, category: 'Work', categoryCode: 'SRV-01', baseUnit: code, multiplier: 1 }));
export const JOB = WORK_UNITS[0];

const kind = (materials: boolean, services: boolean, receive: ReceiveBy, partial: PartRule = 'absolute'): Omit<UnitRule, 'whole' | 'priority'> => ({ materials, services, receive, partial });
const CATEGORY: Record<string, Omit<UnitRule, 'whole' | 'priority'>> = {
    'SRV-01': kind(false, true, 'accept'), 'UOM-01': kind(true, true, 'weigh'), 'UOM-02': kind(true, true, 'measure'), 'UOM-03': kind(true, true, 'measure'), 'UOM-04': kind(true, true, 'measure'), 'UOM-05': kind(false, true, 'time'),
    'UOM-08': kind(true, true, 'reading'), 'UOM-19': kind(false, true, 'reading'), 'UOM-20': kind(true, true, 'count'), 'UOM-21': kind(true, false, 'measure'),
};
/** Everything else describes a property (pressure, voltage, speed), so it is off until somebody orders in it. */
const PROPERTY = kind(false, false, 'measure');
const WHOLE = ['SRV-01-002', 'SRV-01-003', 'UOM-20-001', 'UOM-20-007', 'UOM-20-008'];
const FIRST = ['UOM-20-001', 'SRV-01-001', 'UOM-01-002', 'UOM-02-001', 'UOM-04-001', 'UOM-05-005', 'UOM-05-006', 'SRV-01-002', 'UOM-03-001', 'UOM-04-008', 'UOM-01-003', 'UOM-20-007', 'UOM-20-002', 'UOM-01-001', 'UOM-04-002', 'SRV-01-004', 'SRV-01-003', 'UOM-02-004', 'UOM-20-005', 'UOM-20-006', 'UOM-08-006', 'UOM-19-004'];
export function defaultRule(u: { code: string; categoryCode: string }): UnitRule {
    const at = FIRST.indexOf(u.code);
    return { ...(CATEGORY[u.categoryCode] ?? PROPERTY), ...(u.code === JOB.code ? { partial: 'either' as const } : {}), whole: WHOLE.includes(u.code), priority: at >= 0 ? (at + 1) * 10 : 500 };
}
/** One rule as entered by a person. Throws an Error with the message to show. */
export function readRule(raw: Record<string, unknown>): UnitRule {
    const receive = String(raw.receive) as ReceiveBy, partial = String(raw.partial) as PartRule, priority = Number(raw.priority);
    if (!(receive in RECEIVE_LABEL)) throw new Error('choose how it is received.');
    if (!(partial in PART_LABEL)) throw new Error('choose whether it may arrive in parts.');
    if (!Number.isInteger(priority) || priority < 1 || priority > 999) throw new Error('give a priority from 1 to 999.');
    return { materials: raw.materials === true, services: raw.services === true, receive, partial, whole: raw.whole === true, priority };
}
export const ruleText = (r: UnitRule) => `${PART_LABEL[r.partial]}${r.whole ? ', whole numbers' : ''}`;

/** Finds a unit by its code or by what older lines carry: a symbol, a name, EA for each, Service for one job. */
export function unitOf<T extends UnitDef>(units: T[], code: string, text = ''): T | null {
    const v = text.trim();
    return units.find((u) => !!code && u.code === code) ?? (v ? units.find((u) => u.code === (v.toUpperCase() === 'EA' ? 'UOM-20-001' : v === 'Service' ? JOB.code : '')) ?? (findUnit(units, v) as T | null) : null);
}

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
export interface PartAsk { ordered: number; outstanding: number; qty?: number; pct?: number }
/** The quantity one receipt stands for, or an Error saying why this unit cannot be received that way. */
export function receivedPart(rule: Pick<UnitRule, 'partial' | 'whole'>, unit: string, a: PartAsk): number {
    const byPct = Number(a.pct) > 0;
    if (byPct && Number(a.pct) > 100) throw new Error('enter a percentage up to 100.');
    let qty = byPct ? r4((a.ordered * Number(a.pct)) / 100) : Number(a.qty) || 0;
    // Percentages of an odd quantity miss the balance by a hair; that belongs to the last part.
    if (byPct && Math.abs(qty - a.outstanding) <= Math.max(2e-4, a.ordered * 1e-6)) qty = a.outstanding;
    if (Math.abs(qty - a.outstanding) < 1e-6) return a.outstanding;
    if (qty > a.outstanding) throw new Error(`only ${a.outstanding} ${unit} is still to be delivered.`);
    if (rule.partial === 'none') throw new Error(`this is received in full only. Receive all ${a.outstanding} ${unit}, or wait until everything is here.`);
    if (byPct && rule.partial === 'absolute') throw new Error(`parts are received by quantity in ${unit}, not by percentage.`);
    if (!byPct && rule.partial === 'percent') throw new Error('parts are received by percentage of the ordered quantity.');
    if (rule.whole && Math.abs(qty - Math.round(qty)) > 1e-6) throw new Error(`${unit} is received in whole numbers, and this is ${qty}.`);
    return qty;
}
/** Whether a part of a service line may be recorded this way. Hours, amounts and quantities are values; a milestone is a percentage. */
export function servicePartProblem(rule: Pick<UnitRule, 'partial' | 'whole'>, unit: string, basis: 'quantity' | 'amount' | 'percent' | 'milestone', qty: number, isRest: boolean): string {
    if (isRest) return '';
    if (rule.partial === 'none') return 'this is received in full only. Record it when all of it is done.';
    if (['percent', 'milestone'].includes(basis)) return rule.partial === 'absolute' ? `parts are received by quantity or amount, not by percentage.` : '';
    if (rule.partial === 'percent') return 'parts are received by percentage of the line.';
    return basis === 'quantity' && rule.whole && Math.abs(qty - Math.round(qty)) > 1e-6 ? `${unit} is received in whole numbers, and this is ${qty}.` : '';
}
