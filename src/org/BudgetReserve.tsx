import { callBackend } from '../lib/backend';
import { Alert } from '../components/ui';
import { useLoad } from '../admin/kit';

interface Data { status: string; missing: string[]; lines: Array<{ costCenter: string; cls: string; fy: number; currency: string; amount: number }> }
/** What the approval of a requirement set aside on the budget of its cost centers. */
export default function BudgetLine({ id }: { id: string }) {
    const { data } = useLoad(() => callBackend<Data>('/api/org/procurement/budget/reserved', { requirementId: id }), [id]);
    if (!data || (data.status !== 'reserved' && !data.missing.length)) return null;
    return (
        <section className='space-y-1 rounded-2xl border border-line bg-panel p-3'>
            <h2 className='text-sm font-semibold text-ink'>Budget</h2>
            {data.lines.map((l, i) => <p key={i} className='flex justify-between gap-3 text-sm'><span className='min-w-0 text-soft'>{l.costCenter}, {l.cls.toLowerCase()}, {l.fy}</span><span className='shrink-0 text-ink'>{l.currency} {l.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span></p>)}
            {data.lines.length > 0 && <p className='text-xs text-muted'>Reserved until the order replaces it, or released if the purchase stops.</p>}
            {data.missing.length > 0 && <Alert tone='info'>No budget is approved this year for {data.missing.join(', ')}, so nothing was reserved there.</Alert>}
        </section>
    );
}
