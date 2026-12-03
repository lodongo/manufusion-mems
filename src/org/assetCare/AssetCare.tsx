import { useMemo } from 'react';
import { Alert } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import { Spinner, useLoad } from '../../admin/kit';
import { Panel, fmtDate } from '../astPlanning/common';
import { RecordRegister } from './Records';
import AssetOverview from './Overview';
import MaintenanceSection from './Maintenance';
import ValuationSection from './Valuation';
import ImpairmentSection from './Impairment';
import { loadCare, loadCareReference, type CareReference, type CareView } from './types';

// Sections kept on each asset (Asset Register › asset). Moved here from the Asset Management menu: custody, condition,
// maintenance and reliability (with performance), modifications and life extension, valuation (with valuation review
// and new valuation), impairment, decommissioning, disposal and the lifecycle history.

export type Section = 'dashboard' | 'custody' | 'condition' | 'maintenance' | 'modification' | 'valuation' | 'impairment' | 'decommission' | 'disposal' | 'history';
export const CARE_SECTIONS: Array<{ key: Section; label: string }> = [
    { key: 'dashboard', label: 'Asset dashboard' }, { key: 'custody', label: 'Custody & assignment' }, { key: 'condition', label: 'Condition assessment' },
    { key: 'maintenance', label: 'Maintenance & reliability' }, { key: 'modification', label: 'Modifications & life extension' }, { key: 'valuation', label: 'Valuation' },
    { key: 'impairment', label: 'Impairment assessment' }, { key: 'decommission', label: 'Decommissioning' }, { key: 'disposal', label: 'Disposal & retirement' }, { key: 'history', label: 'Lifecycle history' },
];
export const isCareSection = (s: string): s is Section => CARE_SECTIONS.some((x) => x.key === s);

type H = CareView['history'][number];
function History({ v }: { v: CareView }) {
    const cols = useMemo<Array<Column<H>>>(() => [
        { key: 'at', label: 'When', type: 'date', value: (r) => r.at.slice(0, 10), render: (r) => new Date(r.at).toLocaleString() },
        { key: 'source', label: 'Source', value: (r) => r.source }, { key: 'ref', label: 'Record', value: (r) => r.ref, className: 'font-mono whitespace-nowrap' },
        { key: 'action', label: 'Event', value: (r) => r.action.replace(/_/g, ' ') }, { key: 'byName', label: 'By', value: (r) => r.byName }, { key: 'note', label: 'Note', value: (r) => r.note },
    ], []);
    return <div className='h-[70dvh]'><RichTable id='ast.care.history' title='Lifecycle history' fileName={`MEMS_${v.asset.tag}_lifecycle_history`} columns={cols} rows={v.history} rowKey={(r) => `${r.at}-${r.ref}-${r.action}`} height='h-full'
        mobileRecordFields={['at', 'source', 'action', 'byName']} empty='No events yet.' /></div>;
}

const intro = (text: string) => <p className='shrink-0 text-xs text-soft'>{text}</p>;

export default function AssetCare({ tag, section, onSection }: { tag: string; section: Section; onSection: (s: Section) => void }) {
    const { data, error, loading, reload } = useLoad(() => loadCare(tag), [tag]);
    const ref = useLoad(loadCareReference, []);
    if ((loading && !data) || (ref.loading && !ref.data)) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the asset.'}</Alert>;
    if (ref.error || !ref.data) return <Alert tone='error'>{ref.error || 'Could not load the lists.'}</Alert>;
    const v = data, r: CareReference = ref.data;
    const props = { v, refData: r, reload };
    return <div className='space-y-3'>
        {!r.lists.loaded && <p className='text-[11px] text-muted'>Lists are the MEMS defaults until MEMS admin loads the Asset Management metadata.</p>}
        {v.testMode && <p className='rounded-lg border-2 border-blue-500 p-2 text-xs text-ink'>Test mode: blue-outlined actions are overrides and are logged.</p>}
        {section === 'dashboard' && <AssetOverview v={v} go={onSection} />}
        {section === 'custody' && <RecordRegister type='custody' {...props} intro={intro(v.custody ? `Custodian: ${v.custody.custodian} since ${fmtDate(v.custody.from)} · ${v.custody.location}` : 'No custodian assigned. Handing over needs the custodian to accept; returns are confirmed by someone else.')} />}
        {section === 'condition' && <RecordRegister type='condition' {...props} intro={intro(v.condition ? `Approved grade ${v.condition.grade} on ${fmtDate(v.condition.date)}, ${v.condition.rul} years remaining. The approved remaining life updates depreciation; grades feed valuation and impairment.` : 'No approved condition assessment yet.')} />}
        {section === 'maintenance' && <MaintenanceSection v={v} />}
        {section === 'modification' && <RecordRegister type='modification' {...props} intro={intro('Approved through the chart of authority on the estimate. Capitalised work, once verified, adds to the cost and life of the asset (IAS 16.13); expensed work that extends life changes the remaining life.')} />}
        {section === 'valuation' && <ValuationSection {...props} />}
        {section === 'impairment' && <ImpairmentSection {...props} />}
        {section === 'decommission' && <RecordRegister type='decommission' {...props} intro={intro('Verified decommissioning moves the asset to Decommissioned (or Mothballed when temporary). A restoration cost goes through the chart of authority.')} />}
        {section === 'disposal' && (v.rights.valueView ? <RecordRegister type='disposal' {...props} intro={intro('Approved through the chart of authority on the higher of the carrying amount and the proceeds. Independent confirmation retires the asset and records the gain or loss.')} />
            : <Alert tone='info'>Disposals show carrying amounts and proceeds: they need AST.value.view at this asset's location.</Alert>)}
        {section === 'history' && <Panel title='Lifecycle history' note='Register changes, every record on the asset and closed maintenance work'><History v={v} /></Panel>}
    </div>;
}
