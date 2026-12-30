import { getDoc, isObj, str, type Doc } from './core';
import { readPlan, type Plan, type PlanItem } from '../src/shared/projectPlan';

// The plan as it is written now: what is in force, with the drafts that are not in force yet laid over it.
// Labor pages show both, and say which is which. Only the plan in force lets a supplier start.

export interface PlanNow { plan: Plan | null; approved: Plan | null; /** The state of the draft that an item comes from. Missing: it is in force as it stands. */ draftOf: Map<string, string> }
const DEAD = ['applied', 'rejected', 'withdrawn', ''];
export async function planNow(orgId: string, project: Doc): Promise<PlanNow> {
    const read = (v: unknown): Plan | null => { try { return isObj(v) ? readPlan(v) : null; } catch { return null; } }, approved = read(project.data.plan), at = (k: string) => getDoc(`organizations/${orgId}/prj_plans/${k}`), first = await at(project.id), main = first && !DEAD.includes(str(first.data.status)) ? read(first.data.plan) : null, draftOf = new Map<string, string>();
    const items = new Map<string, PlanItem>((approved?.items ?? []).map((i) => [i.id, i])), lay = (p: Plan | null, status: string) => { for (const i of p?.items ?? []) { const was = approved?.items.find((y) => y.id === i.id); if (was && JSON.stringify(was.scope ?? null) === JSON.stringify(i.scope ?? null) && !!was.off === !!i.off) continue; items.set(i.id, i); draftOf.set(i.id, status); } };
    lay(main, str(first?.data.status)); const phases = [...new Set([...(approved?.phases ?? []), ...(main?.phases ?? [])].map((f) => f.id))];
    for (const d of await Promise.all(phases.map((f) => at(`${project.id}__${f}`)))) if (d && !DEAD.includes(str(d.data.status))) lay(read(d.data.plan), str(d.data.status));
    const base = approved ?? main; return { approved, draftOf, plan: base ? { ...base, items: [...items.values()] } : null };
}
