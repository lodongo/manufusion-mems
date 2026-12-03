import { useMemo, useState } from 'react';
import { Alert, Field, SelectField } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import { Button, Spinner, TextArea, useLoad } from '../../admin/kit';
import { ClassChip, Panel, fmtDate, money } from '../astPlanning/common';
import { Bars, Tile } from '../prj/Dashboards';
import { navigate } from '../../lib/route';
import type { CareSettings } from '../../../backend/astCareSpec';
import { careCall, gradeLabel } from './types';

// Asset Lifecycle Dashboard › Value & care: carrying amounts, valuations, impairments, condition, custody and
// maintenance cost across the assets in scope. Asset Management Setup › Valuation & care settings.

interface Row { tag: string; name: string; className: string; cls: string; grade: number | null; conditionDate: string; custodian: string; open: number; maintenance12: number | null; cost: number | null; carrying: number | null; fairValue: number | null; valuationDate: string; verdict: string; impairmentLoss: number | null; revaluationDue: boolean | null; remainingLife: number | null }
interface Portfolio { currency: string; financial: boolean; costs: boolean; measurement: string; rows: Row[]; grades: Array<{ grade: number; count: number }>;
    totals: { assets: number; cost: number | null; carrying: number | null; fairValue: number | null; impairment: number | null; maintenance12: number | null; unassessed: number; noCustodian: number; impaired: number; valuationDue: number; noBasis: number | null } }

export function ValueCareView({ base }: { base: 'organization_home' | 'organization_admin' }) {
    const { data, error, loading } = useLoad(() => careCall<Portfolio>('portfolio'), []);
    const cur = data?.currency ?? '';
    const cols = useMemo<Array<Column<Row>>>(() => [
        { key: 'tag', label: 'Asset tag', value: (r) => r.tag, className: 'font-mono whitespace-nowrap' }, { key: 'name', label: 'Name', value: (r) => r.name },
        { key: 'cls', label: 'Criticality', value: (r) => r.cls, render: (r) => <ClassChip cls={r.cls} /> },
        { key: 'grade', label: 'Condition', type: 'number', value: (r) => r.grade, render: (r) => (r.grade ? `${r.grade} · ${gradeLabel(r.grade)}` : '—') },
        { key: 'conditionDate', label: 'Assessed', type: 'date', value: (r) => r.conditionDate, hidden: true },
        { key: 'custodian', label: 'Custodian', value: (r) => r.custodian },
        { key: 'maintenance12', label: `Maintenance 12 m (${cur})`, type: 'number', value: (r) => r.maintenance12, render: (r) => (r.maintenance12 === null ? '—' : money(r.maintenance12, cur)) },
        { key: 'cost', label: `Cost (${cur})`, type: 'number', value: (r) => r.cost, render: (r) => (r.cost === null ? '—' : money(r.cost, cur)), hidden: true },
        { key: 'carrying', label: `Carrying amount (${cur})`, type: 'number', value: (r) => r.carrying, render: (r) => (r.carrying === null ? '—' : money(r.carrying, cur)) },
        { key: 'fairValue', label: `Fair value (${cur})`, type: 'number', value: (r) => r.fairValue, render: (r) => (r.fairValue === null ? '—' : money(r.fairValue, cur)) },
        { key: 'valuationDate', label: 'Valued', type: 'date', value: (r) => r.valuationDate, hidden: true },
        { key: 'verdict', label: 'Impairment', value: (r) => r.verdict.replace(/_/g, ' ') },
        { key: 'revaluationDue', label: 'Valuation due', value: (r) => (r.revaluationDue === null ? '' : r.revaluationDue ? 'Yes' : 'No') },
        { key: 'remainingLife', label: 'Remaining life (y)', type: 'number', value: (r) => r.remainingLife, hidden: true },
        { key: 'open', label: 'Open records', type: 'number', value: (r) => r.open, hidden: true },
        { key: 'className', label: 'Class', value: (r) => r.className, hidden: true },
    ], [cur]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load value and care.'}</Alert>;
    const t = data.totals;
    return <div className='flex h-full min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain'>
        <div className='grid shrink-0 grid-cols-2 gap-2 md:grid-cols-4'>
            {data.financial && <>
                <Tile label='Carrying amount' value={money(t.carrying, cur, true)} sub={`Cost ${money(t.cost, cur, true)}${t.noBasis ? ` · ${t.noBasis} without a basis` : ''}`} />
                <Tile label='Fair value (valued assets)' value={money(t.fairValue, cur, true)} sub={`${t.valuationDue} valuations due · ${data.measurement} model`} rating={t.valuationDue ? 'warn' : 'good'} />
                <Tile label='Accumulated impairment' value={money(t.impairment, cur, true)} sub={`${t.impaired} assets impaired`} rating={t.impaired ? 'bad' : 'good'} />
            </>}
            {data.costs && <Tile label='Maintenance cost, 12 months' value={money(t.maintenance12, cur, true)} />}
            <Tile label='Condition not assessed' value={String(t.unassessed)} sub={`of ${t.assets} assets`} rating={t.unassessed ? 'warn' : 'good'} />
            <Tile label='Without custodian' value={String(t.noCustodian)} rating={t.noCustodian ? 'warn' : 'good'} />
        </div>
        <Panel title='Condition profile' note='Approved condition grades, 1 very good to 5 very poor'>
            <Bars rows={data.grades.map((g) => ({ label: `${g.grade} · ${gradeLabel(g.grade)}`, value: g.count, tone: g.grade >= 4 ? 'bg-danger' : g.grade === 3 ? 'bg-amber-500' : 'bg-brand' }))} />
        </Panel>
        {!data.financial && <p className='text-xs text-muted'>Carrying amounts, valuations and impairments are shown to holders of AST.value.view.</p>}
        <div className='h-[60dvh] shrink-0'>
            <RichTable id='ast.dashboard.valuecare' title='Value and care by asset' fileName='MEMS_asset_value_and_care' columns={cols} rows={data.rows} rowKey={(r) => r.tag} height='h-full'
                onRowClick={(r) => navigate(`${base}/assets/${r.tag}/dashboard`)} mobileRecordFields={['tag', 'name', 'grade', data.financial ? 'carrying' : 'custodian']} empty='No registered assets.' />
        </div>
    </div>;
}

export function CareSettingsPanel() {
    const { data, error, loading, reload } = useLoad(() => careCall<{ settings: CareSettings; canSetup: boolean; history: Array<{ version: number; at: string; by: string; reason: string }> }>('settings'), []);
    const [edit, setEdit] = useState<CareSettings | null>(null);
    const [reason, setReason] = useState('');
    const [ok, setOk] = useState(false);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the settings.'}</Alert>;
    const s = edit ?? data.settings;
    const set = (k: keyof CareSettings, x: unknown) => setEdit({ ...s, [k]: x } as CareSettings);
    const num = (k: keyof CareSettings, label: string) => <Field id={`cs-${k}`} label={label} type='number' inputMode='decimal' disabled={!edit} value={String(s[k] ?? '')} onChange={(e) => set(k, e.target.value)} />;
    const save = async () => {
        setErr('');
        if (reason.trim().length < 10) return setErr('Give the reason (at least 10 characters).');
        if (!ok) return setErr('Tick the confirmation.');
        setBusy(true);
        try { await careCall('settings', { action: 'save', settings: s, reason, confirmed: true }); setEdit(null); setReason(''); setOk(false); reload(); }
        catch (e) { setErr(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3 overflow-y-auto overscroll-contain'>
        <Panel title='Valuation & care settings' note={`Version ${data.settings.version}. Changes need AST.care.setup, a reason and are audited.`} action={data.canSetup && !edit ? <Button variant='secondary' onClick={() => setEdit({ ...data.settings })}>Change</Button> : undefined}>
            <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
                <SelectField id='cs-measure' label='Measurement model (IAS 16.29)' disabled={!edit} value={s.measurement} onChange={(e) => set('measurement', e.target.value)}><option value='cost'>Cost model</option><option value='revaluation'>Revaluation model (approved financial-reporting valuations reset the carrying amount)</option></SelectField>
                <SelectField id='cs-method' label='Default depreciation method' disabled={!edit} value={s.method} onChange={(e) => set('method', e.target.value)}><option value='straight_line'>Straight line</option><option value='reducing_balance'>Reducing balance (double declining)</option></SelectField>
                {num('revaluationMonths', 'Months between valuations')}{num('significantChangePct', 'Significant change in value %')}
                {num('discountRatePct', 'Default discount rate %')}{num('costsToSellPct', 'Default costs to sell %')}
                {num('floorPct', 'Minimum value in service % of replacement cost')}{num('scaleFactor', 'Capacity scale factor (economic obsolescence)')}
                {num('maintenanceRisePct', 'Maintenance cost rise flagged as an impairment indicator %')}
                <label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' disabled={!edit} checked={s.conditionLife} onChange={(e) => set('conditionLife', e.target.checked)} />Use the remaining life of approved condition assessments (IAS 16.51)</label>
            </div>
            <p className='text-xs font-semibold text-ink'>Physical deterioration by condition grade (%)</p>
            <div className='grid grid-cols-5 gap-2'>{s.conditionCurve.map((x, i) => <Field key={i} id={`cs-curve-${i}`} label={`Grade ${i + 1}`} type='number' inputMode='decimal' disabled={!edit} value={String(x)} onChange={(e) => set('conditionCurve', s.conditionCurve.map((y, j) => (j === i ? Number(e.target.value) : y)))} />)}</div>
            <p className='text-xs font-semibold text-ink'>Months between condition assessments by criticality class</p>
            <div className='grid grid-cols-4 gap-2'>{(['A', 'B', 'C', 'D'] as const).map((c) => <Field key={c} id={`cs-cm-${c}`} label={`Class ${c}`} type='number' inputMode='decimal' disabled={!edit} value={String(s.conditionMonths[c])} onChange={(e) => set('conditionMonths', { ...s.conditionMonths, [c]: Number(e.target.value) })} />)}</div>
            {edit && <div className='space-y-2'>
                <TextArea id='cs-reason' label='Reason for the change (required)' rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
                <label className='flex items-start gap-2 text-sm text-ink'><input type='checkbox' className='mt-1' checked={ok} onChange={(e) => setOk(e.target.checked)} />The new settings apply to carrying amounts, valuations and impairment tests from now on.</label>
                {err && <Alert tone='error'>{err}</Alert>}
                <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={save}>Save</Button><Button variant='secondary' onClick={() => { setEdit(null); setErr(''); }}>Cancel</Button></div>
            </div>}
        </Panel>
        {data.history.length > 0 && <Panel title='Changes'><ul className='space-y-1 text-xs text-soft'>{data.history.map((h) => <li key={h.version}>v{h.version} · {fmtDate(h.at)} · {h.by} · {h.reason}</li>)}</ul></Panel>}
    </div>;
}
