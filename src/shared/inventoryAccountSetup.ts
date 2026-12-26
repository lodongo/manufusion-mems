import { resolveAccountRule, type AccountRule } from '../../backend/finAccountRules';

export interface InventoryMapping {
    roles: Record<string, string>;
    byCategory: Record<string, { INVENTORY?: string; CONSUMPTION?: string }>;
    rules: AccountRule[];
    version: number;
}

/** Resolve the same stock-receipt account and precedence as Finance posting. */
export function inventoryReceiptSetting(mapping: InventoryMapping, categoryCode: string, costCenterId: string) {
    const rule = resolveAccountRule(mapping.rules ?? [], 'INVENTORY', { event: 'GR_STOCK', categoryCode, costCenterId });
    const category = mapping.byCategory[categoryCode]?.INVENTORY ?? '';
    return {
        code: rule?.account || category || mapping.roles.INVENTORY || '',
        source: rule ? 'transaction rule' : category ? 'category default' : 'overall inventory default',
        rule,
    };
}

/** Change one category without modifying another category or an unrelated transaction. */
export function changeInventoryCategory(mapping: InventoryMapping, categoryCode: string, costCenterId: string, account: string): InventoryMapping {
    if (!categoryCode || !costCenterId || !account) throw new Error('Choose the category, warehouse and inventory account.');
    const current = inventoryReceiptSetting(mapping, categoryCode, costCenterId);
    const next: InventoryMapping = {
        ...mapping,
        roles: { ...mapping.roles },
        byCategory: { ...mapping.byCategory, [categoryCode]: { ...(mapping.byCategory[categoryCode] ?? {}), INVENTORY: account } },
        rules: (mapping.rules ?? []).map((rule) => ({ ...rule })),
    };
    if (current.rule && current.rule.account !== account) {
        if (current.rule.categoryCode === categoryCode) {
            // This rule is already limited to the selected category (and possibly the warehouse).
            const index = mapping.rules.indexOf(current.rule);
            next.rules[index] = { ...next.rules[index], account };
        } else {
            // A broader rule wins over category defaults. Add a narrower rule; never change the broad rule itself.
            const center = current.rule.costCenterId ? costCenterId : '';
            const used = new Set(next.rules.filter((rule) => rule.event === 'GR_STOCK' && rule.role === 'INVENTORY' && rule.categoryCode === categoryCode && rule.costCenterId === center).map((rule) => rule.priority));
            const priority = [...Array.from({ length: 900 }, (_, i) => i + 100), ...Array.from({ length: 99 }, (_, i) => i + 1)].find((n) => !used.has(n));
            if (!priority) throw new Error('No unused priority is available for this inventory rule. Open Finance mapping for review.');
            let suffix = next.rules.length + 1;
            while (next.rules.some((rule) => rule.id === `inventory-category-${suffix}`)) suffix++;
            next.rules.push({ id: `inventory-category-${suffix}`, event: 'GR_STOCK', role: 'INVENTORY', account, categoryCode, costCenterId: center, priority, enabled: true });
        }
    }
    if (inventoryReceiptSetting(next, categoryCode, costCenterId).code !== account) throw new Error('A more specific inventory rule still overrides this account. Open Finance mapping for review.');
    return next;
}
