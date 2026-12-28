import { itemMoney, itemQty, scopeBudgetKey, type Plan, type PlanItem } from './projectPlan';

export interface ScopeBudgetRevision { status: 'draft' | 'awaiting' | 'approved' | 'rejected' | 'returned'; previous: number; proposed: number; approved: number | null; reason?: string }
export interface ScopeRevisionRecord { id: string; draft: string; status: string; previous: number; proposed: number; reason: string }
interface BudgetContext { d: { plan: Plan; approved: boolean; written: boolean; drafts: Array<{ id: string; plan: Plan }>; scopeRevisions?: ScopeRevisionRecord[] }; editing: boolean; selectedDraft: string }

/** Selects the revision actually being viewed, while retaining the approved amount as its comparison. */
export function scopeBudgetView(c: BudgetContext, item: PlanItem): { item: PlanItem; revision?: ScopeBudgetRevision } {
    const original = c.d.plan.items.find((x) => x.id === item.id), recorded = c.d.scopeRevisions?.find((x) => x.id === item.id), draft = recorded && c.d.drafts.find((x) => x.id === recorded.draft), pending = recorded && ['draft', 'returned', 'lead_review', 'sponsor_review', 'authority'].includes(recorded.status), proposed = pending && draft?.plan.items.find((x) => x.id === item.id), shown = !c.editing && !c.selectedDraft && proposed ? proposed : item;
    const approved = c.d.approved && original ? itemMoney(original) : null, changed = c.editing && (original ? scopeBudgetKey(item) !== scopeBudgetKey(original) : !!item.scope?.lines.length);
    if (changed) return { item, revision: { status: recorded?.status === 'returned' ? 'returned' : 'draft', previous: c.d.written && original ? itemMoney(original) : recorded && ['draft', 'returned'].includes(recorded.status) ? recorded.previous : itemQty(item) * item.price, proposed: itemMoney(item), approved } };
    if (!recorded || (c.selectedDraft && c.selectedDraft !== recorded.draft)) return { item: shown };
    const statuses: Record<string, ScopeBudgetRevision['status']> = { draft: 'draft', returned: 'returned', lead_review: 'awaiting', sponsor_review: 'awaiting', authority: 'awaiting', applied: 'approved', rejected: 'rejected' };
    const status = statuses[recorded.status];
    return status ? { item: shown, revision: { status, previous: recorded.previous, proposed: recorded.proposed, approved, reason: recorded.reason } } : { item: shown };
}
