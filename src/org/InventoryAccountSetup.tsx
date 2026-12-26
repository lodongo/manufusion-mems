import { lazy, Suspense, useState } from 'react';
import { Button, Spinner, useLoad } from '../admin/kit';
import { Alert, SelectField } from '../components/ui';
import { Screen, useConfirm } from '../components/screen';
import { callBackend } from '../lib/backend';
import { changeInventoryCategory, inventoryReceiptSetting, type InventoryMapping } from '../shared/inventoryAccountSetup';
const FinanceApprovalDetail = lazy(() => import('./FinApprovals').then((module) => ({ default: module.FinanceApprovalDetail })));

export interface InventoryAccountContext {
    leId: string;
    leCode: string;
    leName: string;
    categoryCode: string;
    categoryName: string;
    costCenterId: string;
    costCenterName: string;
}

interface MappingData {
    mapping: InventoryMapping;
    accounts: Array<{ code: string; name: string; statement: string }>;
    categories: Array<{ code: string; name: string }>;
    pending: Array<{ id: string; title: string; makerName: string; next?: string }>;
    can: { mapping_manage?: boolean };
}

/** Focused view of the existing Finance mapping, keeping the purchase item open behind it. */
export default function InventoryAccountSetup({ context, onBack }: { context: InventoryAccountContext; onBack: () => void }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<MappingData>('/api/org/fin/mapping/get', { leId: context.leId }), [context.leId]);
    const [selected, setSelected] = useState<string | null>(null);
    const [approvalId, setApprovalId] = useState('');
    const [createdId, setCreatedId] = useState('');
    const confirm = useConfirm();
    if (approvalId) return <Suspense fallback={<Screen title='Finance approval' onBack={() => setApprovalId('')}><Spinner /></Screen>}><FinanceApprovalDetail id={approvalId} onBack={() => { setApprovalId(''); setSelected(null); reload(); }} /></Suspense>;
    if (loading && !data) return <Screen title='Inventory account' onBack={onBack}><Spinner /></Screen>;
    if (error || !data) return <Screen title='Inventory account' onBack={onBack}><Alert tone='error'>{error || 'Could not load the Finance mapping.'}</Alert></Screen>;

    const setting = inventoryReceiptSetting(data.mapping, context.categoryCode, context.costCenterId);
    const value = selected ?? setting.code;
    const accounts = data.accounts.filter((a) => a.statement === 'BS');
    const accountName = (code: string) => data.accounts.find((a) => a.code === code)?.name ?? '';
    const officeAccountForMro = /\b(mro|spares?|maintenance)\b/i.test(context.categoryName) && /\b(office|stationery)\b/i.test(accountName(setting.code));
    const suggested = accounts.filter((a) => /\b(mro|spares?|maintenance|rotable|repairable|lubricants?)\b/i.test(a.name));
    const other = accounts.filter((a) => !suggested.includes(a));
    const categoryAvailable = data.categories.some((c) => c.code === context.categoryCode);
    const selectable = accounts.some((a) => a.code === value);
    let changed = false;
    let mappingProblem = '';
    if (categoryAvailable && selectable) {
        try {
            const next = changeInventoryCategory(data.mapping, context.categoryCode, context.costCenterId, value);
            changed = JSON.stringify(next.byCategory) !== JSON.stringify(data.mapping.byCategory) || JSON.stringify(next.rules) !== JSON.stringify(data.mapping.rules);
        } catch (problem) {
            mappingProblem = problem instanceof Error ? problem.message : 'Could not prepare the inventory mapping.';
        }
    }

    const propose = () => {
        const next = changeInventoryCategory(data.mapping, context.categoryCode, context.costCenterId, value);
        confirm.ask({
            title: 'Change inventory account',
            message: `${context.categoryName}: ${setting.code || 'Not set'} ${accountName(setting.code)} → ${value} ${accountName(value)}. The category default and any necessary stock-receipt rule for this context will be proposed for Finance approval. Existing stock balances are not reclassified.`,
            confirmLabel: 'Propose change',
            reason: { label: 'Reason', minLength: 10, placeholder: 'Why the inventory account should change' },
        }, async (reason) => {
            const result = await callBackend<{ id: string }>('/api/org/fin/mapping/propose', { leId: context.leId, expectedVersion: data.mapping.version, mapping: next, reason });
            setCreatedId(result.id);
            setSelected(null);
            reload();
        });
    };

    return (
        <Screen title='Inventory account' subtitle={`${context.leCode} ${context.leName}`} onBack={onBack}>
            {createdId && <Alert tone='success'>Change {createdId} is waiting for Finance approval. The current account remains in use until approval.</Alert>}
            <section className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
                <h2 className='font-semibold text-ink'>Where this account is set</h2>
                <p className='text-sm text-soft'>{context.categoryName} · {context.costCenterName}</p>
                <div className='rounded-xl border border-line bg-page p-3'>
                    <p className='text-xs text-muted'>Current stock receipt account · {setting.source}</p>
                    <p className='break-words text-sm font-semibold text-ink'>{setting.code ? `${setting.code} ${accountName(setting.code)}` : 'Not set'}</p>
                </div>
                {officeAccountForMro && <Alert tone='warn'>The current account is for office supplies. Choose the appropriate MRO inventory account for this category.</Alert>}
                {!categoryAvailable && <Alert tone='error'>This material category is not available in Finance mapping. Ask the Finance administrator to check the material catalogue.</Alert>}
                {mappingProblem && <Alert tone='error'>{mappingProblem}</Alert>}
                {!data.can.mapping_manage && <Alert tone='info'>Finance mapping permission is needed to propose a change for this legal entity.</Alert>}
                <SelectField id='inventory-account-choice' label='Inventory account for this category' value={value} disabled={!data.can.mapping_manage || !categoryAvailable} onChange={(event) => setSelected(event.target.value)}>
                    <option value=''>Choose an inventory account</option>
                    {value && !selectable && <option value={value} disabled>{value} · Current account is not available</option>}
                    {suggested.length > 0 && <optgroup label='MRO and spare parts accounts'>{suggested.map((account) => <option key={account.code} value={account.code}>{account.code} · {account.name}</option>)}</optgroup>}
                    <optgroup label={suggested.length ? 'Other balance sheet accounts' : 'Available balance sheet accounts'}>{other.map((account) => <option key={account.code} value={account.code}>{account.code} · {account.name}</option>)}</optgroup>
                </SelectField>
                <p className='text-xs text-muted'>The category default applies across this legal entity. More specific transaction rules can still apply. Existing stock balances are not moved.</p>
                {data.can.mapping_manage && <Button disabled={selected === null || !changed || !selectable || !categoryAvailable || data.pending.length > 0} onClick={propose}>Review and propose</Button>}
            </section>
            {data.pending.length > 0 && <section className='space-y-2 rounded-2xl border border-line bg-panel p-4'>
                <h2 className='font-semibold text-ink'>Waiting for approval</h2>
                {data.pending.map((item) => <button key={item.id} type='button' onClick={() => setApprovalId(item.id)} className='flex min-h-11 w-full flex-col justify-center rounded-xl border border-line px-3 py-2 text-left text-sm text-ink'>
                    <span className='font-semibold'>{item.id} · {item.title}</span>
                    <span className='text-xs text-muted'>By {item.makerName}{item.next ? ` · ${item.next}` : ''} · Open approval</span>
                </button>)}
            </section>}
            {confirm.sheet}
        </Screen>
    );
}
