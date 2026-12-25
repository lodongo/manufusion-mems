import type { OrgContext } from './guards';

/** The modules that asked for a purchase register here what they do when it stops, so purchasing knows none of them. */
export type PlanHandler = (ctx: OrgContext, setId: string, requirementId: string, why: string) => Promise<number>;
const handlers: { plan: PlanHandler | null } = { plan: null };
export const onPlannedPurchaseStopped = (fn: PlanHandler) => { handlers.plan = fn; };
export const plannedPurchaseStopped: PlanHandler = async (...a) => (handlers.plan ? handlers.plan(...a) : 0);
