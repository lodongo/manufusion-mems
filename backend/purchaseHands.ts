import { isObj, str } from './core';

// Who took part in a purchase. Read from the records themselves, so nobody approves, evaluates or receives their own work
// even when their job role holds both rights.

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const unique = (v: string[]) => Array.from(new Set(v.filter(Boolean)));

/** The people who run a quotation: they opened it, chose the method, or entered a supplier's figures. */
export const buyersOf = (d: Obj) => unique([str(d.createdBy), str(o(d.review).reviewedBy), ...objs(d.quotes).filter((q) => str(q.source) === 'buyer').flatMap((q) => [str(q.enteredBy), str(q.createdBy)])]);
/** The people who judged the offers or chose the supplier, and those who declared a conflict of interest. */
export const judgesOf = (d: Obj) => unique([str(o(d.recommendation).by), ...objs(d.signs).map((s) => str(s.uid)), ...objs(d.quotes).map((q) => str(o(q.tech).by)), ...objs(o(d.rfp).scores).map((s) => str(s.uid)), ...objs(d.conflicts).map((c) => str(c.uid))]);
export const conflictedIn = (d: Obj, uid: string) => objs(d.conflicts).some((x) => str(x.uid) === uid);

/** The people who bought or approved an order. None of them receives its goods. */
export const orderHands = (d: Obj) => unique([str(d.ownerUid) || str(d.createdBy), str(d.createdBy), str(d.confirmedBy), ...objs(o(d.approval).steps).map((s) => str(s.by))]);

/** Why a supplier cannot be bought from today, or ''. Checked again at every approval level and when the order is sent. */
export function supplierGaps(v: Obj | null | undefined, bankOk: boolean, day: string): string {
    if (!v) return 'The supplier could not be found.';
    const name = str(v.legalName) || 'The supplier', expired = objs(v.documents).filter((x) => x.expires === true && str(x.expiry) && str(x.expiry) < day).map((x) => str(x.typeName));
    return str(v.status) !== 'approved' ? `${name} is ${str(v.status).replace(/_/g, ' ') || 'not approved'}, so nothing can be ordered from it.`
        : !bankOk ? `The bank details of ${name} changed or are not verified. A second person verifies them with the supplier first.`
        : expired.length ? `${name} has an expired document: ${expired.join(', ')}.` : '';
}
