import { entryOf, type Entry } from '../../shared/projectItems';
import type { Control } from '../../shared/projectPlan';

/** Use the saved category, falling back to the list for older milestones without one. */
export function milestoneCategory(milestone: Control, list: Entry[]): { code: string; name: string } {
    const code = milestone.category || entryOf(list, milestone.code)?.category || '';
    const category = code ? entryOf(list, code) : null;
    return { code, name: category && !category.category ? category.name : code ? `Category ${code}` : 'Other milestones' };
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
