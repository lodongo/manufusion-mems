import { str } from './core';
import type { OrgContext } from './guards';
import { permAt, round2, scopeOf, unitsOf, type Scope, type Unit } from './finCore';
import { o, objs, turnOf, type Obj, type Turn } from './stockMovement';

// Who may take which step of a production order. The routes, the screens and the to-dos all ask here.

export const ORDER_STATUS: Record<string, string> = { pending_approval: 'Waits for approval', returned: 'Returned to the planner', released: 'Released', in_progress: 'In production', cost_review: 'Cost difference to approve', closed: 'Closed', cancelled: 'Cancelled' };
export const ORDER_OPEN = ['pending_approval', 'returned', 'released', 'in_progress', 'cost_review'];
const RUNNING = ['released', 'in_progress'];

export interface Eye { units: Map<string, Unit>; scope: Scope }
export const eyeOf = async (ctx: OrgContext): Promise<Eye> => { const [units, scope] = await Promise.all([unitsOf(ctx.orgId), scopeOf(ctx)]); return { units, scope }; };
export const at = (ctx: OrgContext, e: Eye, perm: string, node: string) => permAt(ctx, perm, node, e.units, e.scope);
export const store = (d: Obj) => Array.from(new Set(objs(d.components).map((c) => str(c.warehouseId)).filter(Boolean)));
const RIGHTS = ['PLN.orders.plan', 'PLN.orders.release', 'PLN.orders.output', 'PLN.orders.close', 'PLN.orders.view'];
export const sees = (ctx: OrgContext, e: Eye, d: Obj) => str(d.createdBy) === ctx.uid || RIGHTS.some((p) => at(ctx, e, p, str(d.centreId))) || store(d).some((w) => at(ctx, e, 'INV.production.issue', w));
export const seesMoney = (ctx: OrgContext, e: Eye, d: Obj) => ['PLN.orders.plan', 'PLN.orders.release', 'PLN.orders.close', 'FIN.journal.view'].some((p) => at(ctx, e, p, str(d.centreId)));
export const wipOf = (d: Obj) => round2(objs(d.components).reduce((t, c) => t + (Number(c.issuedValue) || 0), 0) - (Number(d.doneValue) || 0) - (Number(d.differencePosted) || 0));
export const hands = (d: Obj) => [...objs(d.issues), ...objs(d.outputs)].map((x) => str(x.by));

/** Where the cost difference of an order comes from. */
export function differenceOf(d: Obj) {
    const qty = Number(d.qty) || 1, done = Number(d.done) || 0, issued = objs(d.components).reduce((t, c) => t + (Number(c.issuedValue) || 0), 0);
    const price = objs(d.components).reduce((t, c) => t + (Number(c.issuedValue) || 0) - (Number(c.issued) || 0) * (Number(c.unitCost) || 0), 0);
    const total = issued - (Number(d.doneValue) || 0), base = (Number(d.planCost) || 0) * (done / qty);
    return { issued: round2(issued), output: round2(Number(d.doneValue) || 0), total: round2(total), price: round2(price), use: round2(total - price), pct: base > 0 ? Math.round((total / base) * 1000) / 10 : 0 };
}
export function orderTurn(ctx: OrgContext, e: Eye, d: Obj): Turn {
    const right = at(ctx, e, 'PLN.orders.release', str(d.centreId)), s = str(d.status);
    if (s === 'cost_review') return turnOf(ctx, { waiting: true, right, steps: o(d.closing).steps, amount: Math.abs(Number(o(d.closing).difference) || 0), makers: [str(o(d.closing).by), ...hands(d)], makerWhy: 'You worked on this order, so someone else must approve its cost difference.' });
    return turnOf(ctx, { waiting: s === 'pending_approval', right, steps: d.steps, amount: Number(d.planCost) || 0, makers: [str(d.createdBy)], makerWhy: 'You prepared this order, so someone else must approve it.' });
}
/** What this person can do now. The screens and the to-dos use the same answer as the routes. */
export function orderCan(ctx: OrgContext, e: Eye, d: Obj) {
    const s = str(d.status), cc = str(d.centreId), run = RUNNING.includes(s), test = ctx.testMode === true, turn = orderTurn(ctx, e, d), worked = hands(d).includes(ctx.uid);
    const moved = objs(d.components).some((c) => Number(c.issued) > 0) || Number(d.done) > 0;
    return {
        edit: s === 'returned' && str(d.createdBy) === ctx.uid, decide: turn.ok, issue: run && store(d).some((w) => at(ctx, e, 'INV.production.issue', w)), output: run && at(ctx, e, 'PLN.orders.output', cc),
        takeBack: run && Number(d.done) > 0 && at(ctx, e, 'PLN.orders.close', cc), close: s === 'in_progress' && at(ctx, e, 'PLN.orders.close', cc) && (test || !worked),
        cancel: !moved && ['pending_approval', 'returned', 'released', 'in_progress'].includes(s) && (str(d.createdBy) === ctx.uid || at(ctx, e, 'PLN.orders.release', cc)),
        why: turn.why || (s === 'in_progress' && worked && at(ctx, e, 'PLN.orders.close', cc) ? 'You issued material or recorded output, so someone else must close this order.' : ''),
    };
}
/** The scope of a person over an organization that is already loaded. */
export const productionEye = async (ctx: OrgContext, units: Eye['units']): Promise<Eye> => ({ units, scope: await scopeOf(ctx) });
