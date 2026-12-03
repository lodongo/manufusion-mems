import { useMemo, useState } from 'react';
import { Screen, Segmented } from '../components/screen';
import { CareSettingsPanel } from './assetCare/Portfolio';
import { Alert } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { Spinner, useLoad } from '../admin/kit';
import { loadLifecycleReference, type LifecycleStatusRef } from './AssetLifecycleControl';

// Asset Management Setup (organization view). The lifecycle statuses are universal and maintained by MEMS admin;
// organizations read them here with the allowed moves and the ISO 55000 reference of each.

export default function AssetLifecycleSetup() {
    const { data, error, loading } = useLoad(loadLifecycleReference, []);
    const [view, setView] = useState<'statuses' | 'care'>('statuses');
    const label = useMemo(() => new Map((data?.statuses ?? []).map((s) => [s.code, s.label])), [data]);
    const phase = useMemo(() => new Map((data?.phases ?? []).map((p) => [p.code, p.label])), [data]);
    const columns = useMemo<Array<Column<LifecycleStatusRef>>>(() => [
        { key: 'label', label: 'Lifecycle status', value: (r) => r.label, render: (r) => <span className='flex items-center gap-1.5'><span aria-hidden className='h-2.5 w-2.5 rounded-full' style={{ background: r.color }} />{r.label}</span> },
        { key: 'phase', label: 'ISO lifecycle phase', value: (r) => phase.get(r.phase) ?? r.phase },
        { key: 'base', label: 'In asset base', value: (r) => (r.inAssetBase ? 'Yes' : 'No') },
        { key: 'next', label: 'Can move to', value: (r) => r.allowedNext.map((c) => label.get(c) ?? c).join(', ') },
        { key: 'description', label: 'Meaning', value: (r) => r.description },
        { key: 'iso', label: 'ISO reference', value: (r) => r.iso },
        { key: 'how', label: 'How it is set', value: (r) => (r.systemOnly ? 'By approved disposal only' : r.registerDefaults.length ? 'Default when approved; change by request' : 'By approved request') },
        { key: 'enabled', label: 'Enabled', value: (r) => (r.active ? 'Yes' : 'No'), hidden: true },
        { key: 'code', label: 'Code', value: (r) => r.code, hidden: true },
    ], [label, phase]);
    const tabs = <Segmented<'statuses' | 'care'> label='Setup area' value={view} onChange={setView} options={[{ value: 'statuses', label: 'Lifecycle statuses' }, { value: 'care', label: 'Valuation & care settings' }]} />;
    return <Screen title='Asset Management Setup' subtitle='Lifecycle statuses (MEMS admin, ISO 55000) · valuation and care settings (organization)' toolbar={tabs} bodyFlush={view === 'statuses' && !!data}>
        {view === 'care' ? <CareSettingsPanel /> : loading && !data ? <Spinner /> : error || !data ? <Alert tone='error'>{error || 'Could not load the lifecycle statuses.'}</Alert> :
            <RichTable id='ast.setup.lifecycle' title='Lifecycle statuses' fileName='MEMS_asset_lifecycle_statuses' columns={columns} rows={data.statuses} rowKey={(r) => r.code}
                mobileRecordFields={['label', 'phase', 'base', 'next']} height='h-full' />}
    </Screen>;
}
