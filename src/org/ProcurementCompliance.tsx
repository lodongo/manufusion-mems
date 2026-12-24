import { useMemo, useState } from 'react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, SelectField } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from '../admin/kit';
import { Screen } from '../components/screen';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import { Facts } from './PoExtras';

// For an auditor: the requirement, the control that answers it, and what the live records show now.

interface Row { id: string; control: string; framework: string; standard: string; clause: string; name: string; how: string; link: string; mark: 'ok' | 'attention' | 'none'; evidence: string; gaps: number }
interface Data { organization: string; asOf: string; note: string; frameworks: Array<{ key: string; name: string; group: string; about: string }>; rows: Row[] }
const MARK = { ok: ['Working', 'brand'], attention: ['Needs attention', 'warn'], none: ['Not used yet', 'muted'] } as const;
const COLS: Array<Column<Row>> = [
    { key: 'standard', label: 'Standard', value: (r) => r.standard, render: (r) => <span className='font-semibold text-ink'>{r.standard}</span> },
    { key: 'clause', label: 'Reference', value: (r) => r.clause },
    { key: 'name', label: 'Control', value: (r) => r.name, className: 'min-w-64 whitespace-normal' },
    { key: 'mark', label: 'State', value: (r) => MARK[r.mark][0], render: (r) => <Badge tone={MARK[r.mark][1]}>{MARK[r.mark][0]}</Badge> },
    { key: 'evidence', label: 'What the records show', value: (r) => r.evidence, className: 'min-w-56 whitespace-normal' },
    { key: 'gaps', label: 'Open points', type: 'number', value: (r) => r.gaps },
    { key: 'how', label: 'How it works', value: (r) => r.how, className: 'min-w-64 whitespace-normal', hidden: true },
    { key: 'control', label: 'Control no.', value: (r) => r.control, hidden: true },
];
export default function ProcurementCompliance() {
    const { data, error, loading } = useLoad(() => callBackend<Data>('/api/org/procurement/compliance/get'));
    const [pick, setPick] = useState('');
    const [sel, setSel] = useState<Row | null>(null);
    const rows = useMemo(() => (data?.rows ?? []).filter((r) => !pick || r.framework === pick).sort((a, b) => a.standard.localeCompare(b.standard) || a.control.localeCompare(b.control)), [data, pick]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'The compliance view could not be loaded.'}</Alert>;
    const open = new Set(rows.filter((r) => r.mark === 'attention').map((r) => r.control)).size;
    return (
        <Screen title='Compliance' eyebrow='Procurement' subtitle={`${open ? `${open} control(s) need attention` : 'No open point'}. Counted ${new Date(data.asOf).toLocaleString()}`} bodyClassName='flex flex-col'
            toolbar={<SelectField label='Standard' value={pick} onChange={(e) => setPick(e.target.value)}><option value=''>All standards</option>{data.frameworks.map((f) => <option key={f.key} value={f.key}>{f.name}, {f.about}</option>)}</SelectField>}>
            <p className='text-xs text-muted'>{data.note}</p>
            <RichTable id='prc.compliance' mobileRecordFields={['name', 'standard', 'clause', 'mark', 'evidence']} columns={COLS} rows={rows} rowKey={(r) => r.id} onRowClick={setSel} empty='Nothing to show.' fileName='procurement-compliance' height='min-h-0 flex-1' />
            {sel && <Sheet title={sel.name} onClose={() => setSel(null)} footer={<Button className='flex-1' onClick={() => navigate(`organization_home/${sel.link}`)}>Open the records</Button>}>
                <Badge tone={MARK[sel.mark][1]}>{MARK[sel.mark][0]}</Badge>
                <p className='text-sm text-soft'>{sel.how}</p>
                <Facts rows={[['Records show', sel.evidence], ...data.rows.filter((r) => r.control === sel.control).map((r): [string, string] => [r.standard, r.clause])]} />
            </Sheet>}
        </Screen>
    );
}
