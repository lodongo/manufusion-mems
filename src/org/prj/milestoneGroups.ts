import { entryOf, type Entry } from '../../shared/projectItems';
import { itemOn, marksInOrder, splitOf, workInOrder, type Control, type Plan, type PlanItem } from '../../shared/projectPlan';

export function categoryName(code: string, list: Entry[]): string {
    const category = code ? entryOf(list, code) : null;
    return category && !category.category ? category.name : code ? `Category ${code}` : 'Other milestones';
}

/** Use the saved category, falling back to the list for older milestones without one. */
export function milestoneCategory(milestone: Control, list: Entry[]): { code: string; name: string } {
    const code = milestone.category || entryOf(list, milestone.code)?.category || '';
    return { code, name: categoryName(code, list) };
}

/** Move only this category's milestones in one phase; all other records keep their slots and phase. */
export function moveCategoryMilestone(p: Plan, list: Entry[], category: string, phase: string, from: number, to: number): Plan {
    const matches = (k: Control) => k.phase === phase && milestoneCategory(k, list).code === category;
    const own = p.controls.filter(matches);
    if (from < 0 || to < 0 || from >= own.length || to >= own.length || from === to) return p;
    const [one] = own.splice(from, 1); own.splice(to, 0, one); let at = 0;
    return { ...p, controls: p.controls.map((k) => (matches(k) ? own[at++] : k)) };
}

/** The category is a view of existing records, including only the parts of shared lines linked here. */
export function categoryContents(p: Plan, list: Entry[], category: string, phase = '') {
    const milestones = marksInOrder(p).filter((k) => (!phase || k.phase === phase) && milestoneCategory(k, list).code === category);
    const marks = new Set(milestones.map((k) => k.id));
    const activities = workInOrder(p).filter((a) => marks.has(a.milestone));
    const activityIds = new Set(activities.map((a) => a.id));
    const costs = new Set(p.costs.filter((c) => !!c.activity && activityIds.has(c.activity)).map((c) => c.id));
    const lines = p.items.filter((i) => splitOf(i).some((s) => costs.has(s.on)));
    return { milestones, activities, costs, lines };
}

export function categoryLineAmount(item: PlanItem, costs: Set<string>): number {
    return Math.round(splitOf(item).filter((s) => costs.has(s.on)).reduce((sum, s) => sum + itemOn(item, s.on), 0) * 100) / 100;
}

/** Match a stored WBS and its phase; use the activity phase only when none was recorded. */
export function categoryHasWbs(p: Plan, costs: Set<string>, wbs: string, phase: string, within = ''): boolean {
    if (!wbs) return false;
    const cost = p.costs.find((c) => c.wbs === wbs) ?? p.costs.find((c) => c.wbs === wbs.split('.')[0]);
    return !!cost && costs.has(cost.id) && (!within || (phase || cost.parts[0]?.phase || '') === within);
}

export interface OrderInvestment { id?: string; wbs?: string; phase?: string; shares?: Array<{ wbs?: string; phase?: string; pct?: number }> }
/** Percentage of a real purchase-order line allocated to this project category and phase. */
export function categoryOrderShare(p: Plan, costs: Set<string>, project: string, investment: OrderInvestment | undefined, within = ''): number {
    if (!investment || investment.id !== project) return 0;
    const shares = Array.isArray(investment.shares) && investment.shares.length ? investment.shares : [{ wbs: investment.wbs, phase: investment.phase, pct: 100 }];
    return shares.reduce((sum, q) => { if (!q || typeof q !== 'object') return sum; const pct = Number(q.pct), wbs = typeof q.wbs === 'string' ? q.wbs : '', phase = typeof q.phase === 'string' ? q.phase : ''; return sum + (categoryHasWbs(p, costs, wbs, phase, within) && Number.isFinite(pct) && pct > 0 ? pct : 0); }, 0);
}

/** Categories follow the configured list; milestones keep their existing sequence inside each category. */
export function groupMilestones(milestones: Control[], list: Entry[]): Array<{ code: string; name: string; milestones: Control[] }> {
    const groups = new Map<string, { code: string; name: string; milestones: Control[] }>();
    for (const milestone of milestones) {
        const category = milestoneCategory(milestone, list);
        let group = groups.get(category.code);
        if (!group) { group = { ...category, milestones: [] }; groups.set(category.code, group); }
        group.milestones.push(milestone);
    }
    const order = new Map(list.filter((entry) => !entry.category).map((entry, index) => [entry.code, index]));
    return [...groups.values()].sort((a, b) => (order.get(a.code) ?? (a.code ? order.size : order.size + 1)) - (order.get(b.code) ?? (b.code ? order.size : order.size + 1)) || a.name.localeCompare(b.name));
}
