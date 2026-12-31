import { isObj, nowIso, str, type Doc } from './core';
import { purchases } from './prjTrail';
import { knownOf } from './prjFollow';
import { listsFor } from './projectLists';
import { accepted, draftsOf, scopeNow } from './prjPlan';
import { confirmedIds, scopeDocs } from './prjScopes';
import { logsOf, sumsOf } from './prjProofs';
import { isTest } from './testRecords';
import { itemMoney, readPlan } from '../src/shared/projectPlan';
import { standings } from '../src/shared/planTrack';

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const SOON = 14, MOST = 8;
export interface StepDue { id: string; kind: 'doc' | 'paper'; name: string; scope: string; phase: string; date: string; uids: string[] }

/** Steps of confirmed scopes that wait for a person now: an approval, or a document that exists already. */
export async function stepsDue(orgId: string, id: string, data: Obj): Promise<StepDue[]> {
    const doc = { id, data } as unknown as Doc, plan = readPlan(data.plan), [lists, buys, known, logs, scopes] = await Promise.all([listsFor(orgId), purchases(orgId, str(data.currency), (k) => k === id, isTest(doc.data)), knownOf(orgId, doc, plan, true), logsOf(orgId, id), scopeDocs(orgId, id)]);
    const at = standings(plan, lists.lists, buys, known), sums = sumsOf(logs), sure = new Set(confirmedIds(scopes, plan)), until = new Date(Date.parse(nowIso()) + SOON * 86_400_000).toISOString().slice(0, 10), manager = str(o(data.manager).uid), sponsor = str(o(data.sponsor).uid), out: StepDue[] = [];
    for (const k of plan.controls) {
        const s = at[k.id], i = plan.items.find((y) => y.id === k.scope), f = plan.phases.find((y) => y.id === k.phase);
        if (!s || (s.key !== 'doc' && s.key !== 'paper') || s.wait || s.pct >= 100 || k.done || k.sent || !i || i.off || !f || f.status === 'closed' || !sure.has(i.id) || !k.date || k.date > until || sums[k.id]?.waiting) continue;
        const lead = accepted(f) ? f.owner!.uid : '';
        out.push({ id: k.id, kind: s.key, name: k.name, scope: i.name, phase: k.phase, date: k.date, uids: [s.key === 'paper' ? i.owner?.uid || manager : lead || manager || sponsor].filter(Boolean) });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, MOST);
}
/** The cost of a scope as its signers see it now: in the draft that waits, else in the plan in force. */
export async function scopeMoneyNow(orgId: string, proj: Doc, item: string): Promise<number | null> {
    const x = { plan: readPlan(proj.data.plan), written: isObj(proj.data.plan) };
    const i = scopeNow(x, await draftsOf(orgId, proj.id, x.plan), item); return i ? itemMoney(i) : null;
}
