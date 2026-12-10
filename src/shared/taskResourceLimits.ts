/**
 * Allowed ranges of the quantities and costs of an assessed maintenance task. The server enforces them when an
 * assessment is saved or committed; the assessment form checks the same ranges so nothing is refused at commit time.
 */
export type ResourceLimit = { min: number; max: number; unit: string; integer?: boolean };

export const TASK_LIMITS = {
    spareQty: { min: 0.001, max: 1_000_000, unit: '' },
    spareUnitCost: { min: 0, max: 1_000_000_000, unit: '' },
    serviceQty: { min: 0.001, max: 1_000_000, unit: '' },
    serviceCost: { min: 0, max: 1_000_000_000, unit: '' },
    serviceHours: { min: 0.25, max: 10_000, unit: 'h' },
    servicePersonnel: { min: 1, max: 500, unit: '' },
    subtaskHours: { min: 0.25, max: 2000, unit: 'h' },
    roleHours: { min: 0.25, max: 2000, unit: 'h' },
    rolePersons: { min: 1, max: 50, unit: '', integer: true },
    externalHours: { min: 0.25, max: 2000, unit: 'h' },
    externalPersons: { min: 1, max: 50, unit: '' },
    taskHours: { min: 0.25, max: 2000, unit: 'h' },
    taskPersons: { min: 1, max: 50, unit: '' },
    taskRate: { min: 0, max: 1_000_000, unit: '' },
} as const satisfies Record<string, ResourceLimit>;

const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });
const entered = (v: unknown) => (v === undefined || v === null || v === '' ? 'nothing' : Number.isFinite(Number(v)) ? fmt(Number(v)) : String(v).slice(0, 40));

/** The problem with a value against its limit, in words (`what` names the item and field), or '' when it is allowed. */
export function rangeProblem(v: unknown, limit: ResourceLimit, what: string): string {
    const n = Number(v); // same reading as before: an empty value counts as 0 (allowed for costs and rates)
    const unit = limit.unit ? ' ' + limit.unit : '';
    if (!Number.isFinite(n) || n < limit.min || n > limit.max || (limit.integer && !Number.isInteger(n)))
        return `${what} must be ${limit.integer ? 'a whole number ' : ''}between ${fmt(limit.min)} and ${fmt(limit.max)}${unit} (entered: ${entered(v)}${entered(v) !== 'nothing' && Number.isFinite(n) && unit ? unit : ''}).`;
    return '';
}

/** Catalogue estimates in minutes become hours in whole quarter hours, at least 15 minutes (the planning minimum). */
export const quarterHours = (minutes: number) => (minutes > 0 ? Math.max(0.25, Math.ceil(minutes / 15) * 0.25) : 0);
