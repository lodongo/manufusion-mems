import { itemMoney, type PlanItem } from './projectPlan';
import { costLines, lineTaxes, scopeBreakdown, scopeLineMoney, scopeTaxMoney, type ScopeKind, type ScopeLine } from './projectScopes';

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const kinds: ScopeKind[] = ['asset', 'service', 'material', 'labor'];
export interface ApprovedRequirement { line: ScopeLine; amount: number; share: number | null }
export interface ApprovedTax { key: string; label: string; amount: number; held: boolean }

/** Only a server-selected, approved item may be passed here. Line amounts exclude tax. */
export function approvedRequirements(item: PlanItem | undefined) {
    const detailed = !!item && !item.off && item.scope?.estimate === 'detailed', scope = detailed ? item!.scope! : undefined;
    const total = item ? itemMoney(item) : null, breakdown = scope ? scopeBreakdown(scope) : null;
    const groups = kinds.map((kind) => ({ kind, rows: (scope?.lines ?? []).filter((l) => l.kind === kind).map((line): ApprovedRequirement => {
        const amount = scopeLineMoney(line, scope!.lines);
        return { line, amount, share: total && total > 0 ? round(amount * 100 / total) : null };
    }) }));
    const taxes = new Map<string, ApprovedTax>();
    const add = (key: string, label: string, amount: number, held = false) => {
        const prior = taxes.get(key);
        taxes.set(key, { key, label, held, amount: round((prior?.amount ?? 0) + amount) });
    };
    if (scope && breakdown) {
        for (const line of scope.lines) for (const tax of lineTaxes(line, scope.lines))
            add(`finance:${tax.code}:${tax.rate}:${tax.on}:${tax.held}`, `${tax.name} (${tax.rate}%)`, tax.amount, tax.held);
        for (const tax of scope.taxes ?? [])
            add(`legacy:${tax.name}:${tax.basis}:${tax.value}`, `${tax.name}${tax.basis === 'percent' ? ` (${tax.value}%)` : ''}`, scopeTaxMoney(tax, breakdown.subtotal));
    }
    const taxComplete = !!scope && (!!scope.taxes?.length || scope.lines.flatMap(costLines).every((line) => !!line.taxes || !(scopeLineMoney(line, scope.lines) > 0)));
    return { groups, taxes: [...taxes.values()].sort((a, b) => Number(a.held) - Number(b.held)), taxTotal: breakdown?.taxes ?? (item?.off ? 0 : null), taxComplete, subtotal: breakdown?.subtotal ?? (item?.off ? 0 : null), total, detailed, disabled: !!item?.off };
}
