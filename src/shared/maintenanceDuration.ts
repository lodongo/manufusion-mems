// Controlled maintenance duration units. Codes match the GitHub-seeded MNT
// "maintenanceDurations" list (DUR-001 Minutes, DUR-002 Hours, DUR-003 Days).
// Live labels may be edited in GitHub; the code-to-minutes factor is fixed.
export const MAINTENANCE_DURATION_UNITS = [
    { code: 'DUR-001', label: 'Minutes', minutes: 1 },
    { code: 'DUR-002', label: 'Hours', minutes: 60 },
    { code: 'DUR-003', label: 'Days', minutes: 1440 },
] as const;

export type DurationBasis = 'source' | 'task_sum' | 'apportioned' | 'standard_estimate';
export type DurationDetermination = {
    unitCode: string;
    unit: string;
    quantity: number;
    minutes: number;
    basis: DurationBasis;
    reviewRequired: boolean;
};

const MAX_MINUTES = 100000 * 1440;

/** Minutes per unit for a code or a label (Minutes/Hours/Days); 0 when unknown. */
export function unitMinutes(unit: unknown): number {
    const u = String(unit ?? '').trim().toLowerCase();
    if (!u) return 0;
    const hit = MAINTENANCE_DURATION_UNITS.find(
        (x) => x.code.toLowerCase() === u || x.label.toLowerCase() === u || x.label.toLowerCase().replace(/s$/, '') === u || (u === 'min' && x.code === 'DUR-001') || (['hr', 'hrs', 'h'].includes(u) && x.code === 'DUR-002'),
    );
    return hit ? hit.minutes : 0;
}

/** Converts a quantity in a unit to whole minutes; 0 when invalid. */
export function minutesFromQuantity(quantity: unknown, unit: unknown): number {
    const q = Number(quantity), f = unitMinutes(unit);
    if (!Number.isFinite(q) || q <= 0 || !f) return 0;
    return Math.min(MAX_MINUTES, Math.round(q * f));
}

/**
 * Chooses the largest unit that represents the duration exactly in quarter steps:
 * Days from two days in quarter-day steps, Hours from two hours in quarter-hour
 * steps, otherwise Minutes. quantity × unit factor always equals minutes.
 */
export function durationFromMinutes(minutes: number, basis: DurationBasis): DurationDetermination {
    const m = Math.min(MAX_MINUTES, Math.max(1, Math.round(Number(minutes) || 0)));
    const unit = m >= 2880 && m % 360 === 0 ? MAINTENANCE_DURATION_UNITS[2] : m >= 120 && m % 15 === 0 ? MAINTENANCE_DURATION_UNITS[1] : MAINTENANCE_DURATION_UNITS[0];
    return { unitCode: unit.code, unit: unit.label, quantity: m / unit.minutes, minutes: m, basis, reviewRequired: basis !== 'source' && basis !== 'task_sum' };
}

/** A duration is valid when its unit is controlled and quantity × factor equals its minutes. */
export function validDuration(d: unknown): d is DurationDetermination {
    if (!d || typeof d !== 'object') return false;
    const x = d as Record<string, unknown>;
    const f = unitMinutes(x.unitCode);
    const q = Number(x.quantity), m = Number(x.minutes);
    return f > 0 && String(x.unitCode).startsWith('DUR-') && Number.isFinite(q) && q > 0 && Number.isInteger(m) && m > 0 && Math.round(q * f) === m;
}

/** Display text such as "1.5 Hours" or "45 Minutes"; falls back to minutes. */
export function durationText(d: unknown, fallbackMinutes?: unknown): string {
    if (validDuration(d)) {
        const q = Number(d.quantity);
        return (Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/0$/, '')) + ' ' + (d.unit || MAINTENANCE_DURATION_UNITS.find((u) => u.code === d.unitCode)?.label || d.unitCode);
    }
    const m = Number(fallbackMinutes);
    return Number.isFinite(m) && m > 0 ? m + ' min' : 'Not determined';
}
