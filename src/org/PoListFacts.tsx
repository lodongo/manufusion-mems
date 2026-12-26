import { useEffect, useState } from 'react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import type { Column } from '../components/RichTable';

/** The order endpoint applies the same order and price permissions used by Procurement. */
export interface PoListFact {
    id: string; number: string; currency: string; lineCount: number; categories: string; subcategories: string;
    totalCost: number | null; validationResult: string; waitingFor: string; canApprove: boolean;
}

export function usePoListFacts(enabled: boolean) {
    const [facts, setFacts] = useState<Map<string, PoListFact>>(() => new Map());
    useEffect(() => {
        if (!enabled) { setFacts(new Map()); return; }
        let active = true;
        const refresh = () => callBackend<{ rows: PoListFact[] }>('/api/org/procurement/orders/list', { view: 'all', versions: true })
            .then(({ rows }) => { if (!active) return; const next = new Map<string, PoListFact>(); for (const row of rows) { next.set(row.id, row); next.set(row.number, row); } setFacts(next); })
            .catch(() => { if (active) setFacts(new Map()); });
        void refresh();
        const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 60_000);
        return () => { active = false; window.clearInterval(timer); };
    }, [enabled]);
    return facts;
}

const price = (f: PoListFact | undefined) => !f ? '' : f.totalCost === null ? 'Restricted' : `${f.currency} ${f.totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export function PoDecision({ fact }: { fact: PoListFact | undefined }) {
    if (!fact?.canApprove) return null;
    return <div className='flex flex-wrap gap-x-3'><button type='button' className='min-h-11 font-semibold text-brand' onClick={e => { e.stopPropagation(); navigate(`organization_home/procurement_orders/${fact.id}/approve`); }}>Approve</button><button type='button' className='min-h-11 font-semibold text-danger' onClick={e => { e.stopPropagation(); navigate(`organization_home/procurement_orders/${fact.id}/reject`); }}>Reject</button></div>;
}

/** Columns for other lists which contain POs alongside other types of records. */
export function poFactColumns<T>(of: (row: T) => PoListFact | undefined): Array<Column<T>> {
    return [
        { key: 'poLines', label: 'PO lines', type: 'number', value: r => of(r)?.lineCount ?? null },
        { key: 'poCategory', label: 'Category', value: r => of(r)?.categories ?? '' },
        { key: 'poSubcategory', label: 'Subcategory', value: r => of(r)?.subcategories ?? '' },
        { key: 'poCost', label: 'Total cost', type: 'number', value: r => of(r)?.totalCost ?? null, render: r => price(of(r)) },
        { key: 'poValidation', label: 'Validation', value: r => of(r)?.validationResult ?? '' },
        { key: 'poWaiting', label: 'Waiting for', value: r => of(r)?.waitingFor ?? '' },
        { key: 'poDecision', label: 'Decision', value: r => of(r)?.canApprove ? 'Approve or reject' : '', render: r => <PoDecision fact={of(r)}/> },
    ];
}

export function PoFactsSummary({ fact }: { fact: PoListFact | undefined }) {
    if (!fact) return <p className='text-xs text-muted'>Order details are unavailable for this account.</p>;
    return <div className='space-y-2'><dl className='grid grid-cols-2 gap-x-3 gap-y-1 text-xs'>
        {([['Lines', String(fact.lineCount)], ['Category', fact.categories], ['Subcategory', fact.subcategories], ['Total cost', price(fact)], ['Validation', fact.validationResult], ['Waiting for', fact.waitingFor]] as Array<[string, string]>).map(([label, value]) => <div key={label} className='min-w-0'><dt className='text-muted'>{label}</dt><dd className='break-words font-medium text-ink'>{value || '—'}</dd></div>)}
    </dl><PoDecision fact={fact}/></div>;
}
