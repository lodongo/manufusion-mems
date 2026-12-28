import { createHash } from 'node:crypto';
import { HttpError, fieldEq, isObj, nowIso, runQuery, str, writeDoc, type Doc, type Fields } from './core';
import type { OrgContext } from './guards';
import { record } from './org';
import { nameOfUser } from './prjIdeas';
import { testMark } from './testRecords';
import { itemMoney, scopeBudgetKey, type Plan, type PlanItem } from '../src/shared/projectPlan';
import { scopeCode, scopeStatus, type ScopeRecord, type ScopeSign, type ScopeStatus } from '../src/shared/scopeControl';

// ---------------------------------------------------------------------------
// The confirmation of the scopes of a project.
//
//   organizations/{org}/prj_scopes/{PRJ}__{I1}   who confirmed which amount, and what waits
//
// The project manager and the sponsor each confirm every scope. A price above the confirmed amount needs both again.
// It is kept apart from the plan, because the plan is written by the browser and a confirmation never is.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const root = (orgId: string) => `organizations/${orgId}`;
const pathOf = (orgId: string, project: string, item: string) => `${root(orgId)}/prj_scopes/${project}__${item}`;
export const scopeSignature = (i: PlanItem) => createHash('sha256').update(scopeBudgetKey(i)).digest('hex');
const sign = (v: unknown): ScopeSign | null => { const x = o(v); return str(x.uid) ? { uid: str(x.uid), name: str(x.name), at: str(x.at) } : null; };
export function readRecord(d: Obj): ScopeRecord {
    const p = isObj(d.pending) ? d.pending : null, r = isObj(d.returned) ? d.returned : null;
    return { amount: typeof d.amount === 'number' ? d.amount : null, signature: str(d.signature), manager: sign(d.manager), sponsor: sign(d.sponsor), pending: p ? { amount: Number(p.amount) || 0, signature: str(p.signature), manager: sign(p.manager), sponsor: sign(p.sponsor) } : null, returned: r ? { reason: str(r.reason), name: str(r.name), at: str(r.at), signature: str(r.signature) } : null };
}
export type ScopeDocs = Map<string, Doc>;
export async function scopeDocs(orgId: string, project: string): Promise<ScopeDocs> { return new Map((await runQuery({ from: [{ collectionId: 'prj_scopes' }], where: fieldEq('projectId', project) }, root(orgId))).map((d) => [str(d.data.item), d])); }
export const statusOf = (docs: ScopeDocs, i: PlanItem): ScopeStatus => { const d = docs.get(i.id); return scopeStatus(d ? readRecord(d.data) : undefined, itemMoney(i), scopeSignature(i)); };
export const confirmedIds = (docs: ScopeDocs, p: Plan) => p.items.filter((i) => { const d = docs.get(i.id); return d && typeof d.data.amount === 'number'; }).map((i) => i.id);

async function put(ctx: OrgContext, p: Obj, project: string, i: PlanItem, prior: Doc | undefined, patch: Obj, action: string, note: string, override = false): Promise<void> {
    const now = nowIso(), data = { ...(prior?.data ?? { projectId: project, item: i.id, createdAt: now }), code: scopeCode(project, i.id), name: i.name, projectName: str(p.name), nodeId: str(p.nodeId), currency: str(p.currency), ...testMark(ctx, false, p), ...patch, updatedAt: now, history: [...objs(prior?.data.history), { at: now, by: ctx.uid, byName: nameOfUser(ctx.me), action, note: note.slice(0, 1000), override }].slice(-200) } as Fields;
    if (!(await writeDoc(pathOf(ctx.orgId, project, i.id), data, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, `Someone else decided on ${i.name} just now. Open it again.`);
    await record(ctx, `org.prj.scope.${action.replace(/[^a-z]+/gi, '_').toLowerCase()}`, scopeCode(project, i.id), note.slice(0, 1000));
}
/** One person's confirmation of the amount as it stands. True when both have confirmed. */
export async function confirmScope(ctx: OrgContext, p: Obj, project: string, i: PlanItem, docs: ScopeDocs, side: 'manager' | 'sponsor', override: boolean): Promise<boolean> {
    const prior = docs.get(i.id), r = prior ? readRecord(prior.data) : null, amount = itemMoney(i), signature = scopeSignature(i), me: ScopeSign = { uid: ctx.uid, name: nameOfUser(ctx.me), at: nowIso() };
    const had = r?.pending?.signature === signature ? r.pending : { amount, signature, manager: null, sponsor: null }, next = { ...had, [side]: me }, both = !!next.manager && !!next.sponsor, up = r?.amount !== null && r?.amount !== undefined, who = side === 'manager' ? 'project manager' : 'sponsor';
    const note = `${i.name}, ${amount.toLocaleString('en-US')} ${str(p.currency)}${up ? `, before ${r!.amount!.toLocaleString('en-US')}` : ''}`;
    if (both) await put(ctx, p, project, i, prior, { status: 'confirmed', amount, signature, manager: next.manager as unknown as Fields, sponsor: next.sponsor as unknown as Fields, confirmedAt: me.at, pending: null, returned: null }, up ? `price increase approved by the ${who}` : `scope confirmed by the ${who}`, note, override);
    else await put(ctx, p, project, i, prior, { status: 'waiting', pending: next as unknown as Fields, returned: null }, up ? `price increase approved by the ${who}` : `scope confirmed by the ${who}`, note, override);
    return both;
}
export async function returnScope(ctx: OrgContext, p: Obj, project: string, i: PlanItem, docs: ScopeDocs, reason: string, override: boolean): Promise<void> {
    await put(ctx, p, project, i, docs.get(i.id), { status: 'returned', pending: null, returned: { reason, name: nameOfUser(ctx.me), at: nowIso(), signature: scopeSignature(i) } }, 'scope returned', `${i.name}: ${reason}`, override);
}
/** After a plan was written: a price that went up asks again, and a new scope never inherits what an old one with its number had. */
export async function syncScopes(ctx: OrgContext, p: Obj, project: string, next: Plan, before: Plan[], docs: ScopeDocs): Promise<void> {
    for (const i of next.items) {
        const d = docs.get(i.id); if (!d) continue;
        if (!before.some((x) => x.items.some((y) => y.id === i.id))) { if (d.data.amount !== null || d.data.pending) await put(ctx, p, project, i, d, { status: 'open', amount: null, signature: '', manager: null, sponsor: null, pending: null, returned: null }, 'new scope', `${i.name}: not confirmed yet`); continue; }
        const now = statusOf(docs, i); if (now === str(d.data.status) || now === 'open') continue;
        await put(ctx, p, project, i, d, { status: now }, now === 'increase' ? 'price increased' : now === 'confirmed' ? 'price within the confirmed amount' : 'scope changed', `${i.name}, ${itemMoney(i).toLocaleString('en-US')} ${str(p.currency)}`);
    }
}
