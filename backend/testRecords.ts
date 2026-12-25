import { HttpError, isObj, str } from './core';
import type { OrgContext } from './guards';

// ---------------------------------------------------------------------------
// Purchases made while testing stay test purchases for good.
//
// While test mode is on, the organization super admin can take every step of a purchase alone, but only of a purchase that
// was started as a test, or that they chose to go on with as a test (testPurchase.ts). A new purchase started in test mode carries `testRecord` and `testTo` (the tester's own email) and
// passes them on to every document made from it. A test purchase runs to the end, but nothing of it leaves MEMS or counts:
//   suppliers get no message (it goes to the tester), nothing is posted to the ledger or to stock, no budget is used,
//   and it never mixes with a real purchase. The mark is never removed.
// On a real purchase no control can be skipped: a second person must act, exactly as when test mode is off.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
type Ctx = Pick<OrgContext, 'actor'> & { testMode?: boolean; bypassed?: string[]; testRecord?: boolean };
export const isTest = (d: unknown) => isObj(d) && d.testRecord === true;

const REAL = 'This is a real purchase, so no step of it can be skipped in test mode. Another authorized person must do this. To take every step yourself, tap Continue as test on the purchase.';
/**
 * The mark a document gets now. `made`: this person is creating it. `from`: the purchase documents it is made from, or the
 * document itself when it only changes. Refuses to skip a control on a real purchase.
 */
export function testMark(ctx: Ctx, made: boolean, ...from: Array<Obj | null | undefined>): Obj {
    const parents = from.filter((d): d is Obj => isObj(d)), src = parents.find(isTest);
    if (src && parents.some((d) => !isTest(d))) throw new HttpError(409, 'A test purchase and a real purchase cannot be combined.');
    if (!src && !(made && !parents.length && ctx.testMode === true)) {
        if (ctx.testMode === true && ctx.bypassed?.length) throw new HttpError(409, REAL);
        return {};
    }
    ctx.testRecord = true;
    return { testRecord: true, testTo: str(src?.testTo) || ctx.actor.email };
}
/** The organization super admin working alone on a test purchase: people, waiting times and the supplier's side do not stop the test. */
export const solo = (ctx: { testMode?: boolean }, d: unknown) => ctx.testMode === true && isTest(d);
/** For a step taken only because test mode is on. */
export function needTestPurchase(d: unknown): void { if (!isTest(d)) throw new HttpError(409, REAL); }
/** A supplier approved by one person alone serves test purchases only. */
export function needRealSupplier(purchase: unknown, vendor: unknown): void { if (isTest(vendor) && !isTest(purchase)) throw new HttpError(409, 'This supplier was approved in test mode, so it is only for test purchases.'); }
/** Where a message about this document goes: to the supplier, or to the tester when it is a test. */
export const mailTo = (d: unknown, supplierEmail: string) => (isTest(d) ? str((d as Obj).testTo) : supplierEmail);
export const mailSubject = (d: unknown, subject: string) => (isTest(d) ? `[TEST] ${subject}` : subject);
