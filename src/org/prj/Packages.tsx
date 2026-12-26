import { Alert } from '../../components/ui';
import { Spinner, useLoad } from '../../admin/kit';
import { PurchasesView, type Bought } from '../InvestmentBuying';
import { prjCall, type Detail, type Reference } from './types';
import Tenders from './Tender';

// What a project has bought. Its lots are written and released in Scope packages; Procurement runs the one tender process,
// and the contract comes back when the order is approved.

export default function Packages({ refData, d, reload }: { refData: Reference; d: Detail; reload: () => void }) {
    const { data, error, loading } = useLoad(() => prjCall<{ purchases: Bought; currency: string }>('package', { id: d.project.id }), [d.project.id]);
    return (
        <div className='space-y-3'>
            {error && <Alert tone='error'>{error}</Alert>}
            {loading && !data ? <Spinner /> : data && <PurchasesView b={data.purchases} currency={data.currency} />}
            {d.entries.some((e) => e.type === 'tender') && <Tenders refData={refData} d={d} reload={reload} />}
        </div>
    );
}
