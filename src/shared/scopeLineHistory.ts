import { lineTotal, type ScopeDetails, type ScopeLine } from './projectScopes';

export interface LineChange {
    id: string; kind: ScopeLine['kind']; name: string; action: 'added' | 'updated' | 'removed';
    sections: string[]; from: number | null; to: number | null;
}
const sections: Array<[string, Array<keyof ScopeLine>]> = [
    ['Basic information', ['name', 'note']],
    ['Attributes', ['category', 'categoryName', 'subcategory', 'subcategoryName', 'familyCode', 'itemCode', 'materialId', 'materialName', 'attributes', 'relevant', 'entryGaps', 'extraAttributes']],
    ['Costs', ['quantity', 'unit', 'unitName', 'mode', 'unitPrice', 'percentage', 'percentageBase', 'baseAmount', 'currency', 'fx', 'fxAt']],
    ['Taxes', ['taxes']],
    ['Labor', ['parentId', 'serves', 'people', 'specialization', 'baseRate', 'overtimeFactor', 'doubleFactor', 'normalHours', 'overtimeHours', 'doubleHours', 'parts', 'labor']],
];
const different = (a: unknown, b: unknown) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
export const maxLineNumber = (...groups: Array<ScopeLine[] | undefined>) => Math.max(0, ...groups.flatMap((lines) => (lines ?? []).map((l) => /^L\d{1,4}$/.test(l.id) ? Number(l.id.slice(1)) : 0)));

/** Changes are computed from server-read plans, including calculated cost changes from other lines. */
export function scopeLineChanges(before: ScopeDetails | undefined, after: ScopeDetails | undefined): LineChange[] {
    const old = before?.lines ?? [], now = after?.lines ?? [], ids = [...new Set([...old, ...now].map((l) => l.id))];
    return ids.flatMap((id) => {
        const a = old.find((l) => l.id === id), b = now.find((l) => l.id === id), from = a ? lineTotal(a, old) : null, to = b ? lineTotal(b, now) : null;
        if (!a || !b) { const l = b ?? a!; return [{ id, kind: l.kind, name: l.name, action: b ? 'added' : 'removed', sections: [], from, to } as LineChange]; }
        const changed = sections.filter(([, keys]) => keys.some((key) => different(a[key], b[key]))).map(([name]) => name);
        if (a.kind !== b.kind) changed.unshift('Type');
        if (from !== to && !changed.includes('Costs') && !changed.includes('Taxes')) changed.push('Calculated cost');
        return changed.length ? [{ id, kind: b.kind, name: b.name, action: 'updated', sections: changed, from, to } as LineChange] : [];
    });
}
