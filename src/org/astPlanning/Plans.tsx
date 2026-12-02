import { useMemo, useState } from 'react';
import { callBackend } from '../../lib/backend';
import { Alert, Field, SelectField } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import { Button, Spinner, TextArea, useLoad } from '../../admin/kit';
import { Decision, Panel, StatusBadge, fmtDate, type Overview } from './common';

// Lifecycle plan per asset class: expected useful life, when renewal is planned (age or condition), the care strategy
// for each criticality class, inspection interval and usual disposal route. Approved by someone other than the preparer.

type Cls = 'A' | 'B' | 'C' | 'D';
interface PlanBody { usefulLifeYears: number; renewalAtLifePct: number; renewalConditionRating: number; strategyByClass: Record<Cls, string>; inspectionMonths: number; disposalRoute: string; notes: string }
interface Row { classCode: string; className: string; assets: number; catalogLife: number | null; status: string; approved: (PlanBody & { approvedAt: string; approvedByName: string }) | null; draft: Partial<PlanBody>; returnReason: string; preparedBy: string; submittedBy: string }
interface Data { plans: Row[]; defaults: PlanBody; myUid: string }

const DISPOSAL: Record<string, string> = { sell: 'Sell', trade_in: 'Trade in', scrap: 'Scrap', donate: 'Donate', return_to_lessor: 'Return to lessor', redeploy: 'Redeploy elsewhere' };

export function PlansList({ overview, onOpen }: { overview: Overview; onOpen: (code: string) => void }) {
    const { data, error, loading } = useLoad(() => callBackend<Data>('/api/org/ast/planning/plans/list'), []);
    const strat = useMemo(() => new Map(overview.reference.strategies.map((s) => [s.code, s.label])), [overview]);
    const columns = useMemo<Array<Column<Row>>>(() => [
        { key: 'className', label: 'Asset class', value: (r) => r.className },
        { key: 'assets', label: 'Assets', type: 'number', value: (r) => r.assets },
        { key: 'status', label: 'Plan', value: (r) => r.status, render: (r) => <StatusBadge status={r.status} /> },
        { key: 'life', label: 'Useful life (years)', type: 'number', value: (r) => r.approved?.usefulLifeYears ?? r.catalogLife },
        { key: 'renew', label: 'Renew at % of life', type: 'number', value: (r) => r.approved?.renewalAtLifePct ?? null },
        { key: 'stratA', label: 'Class A care', value: (r) => (r.approved ? strat.get(r.approved.strategyByClass.A) ?? '' : '') },
        { key: 'stratB', label: 'Class B care', value: (r) => (r.approved ? strat.get(r.approved.strategyByClass.B) ?? '' : ''), hidden: true },
        { key: 'stratC', label: 'Class C care', value: (r) => (r.approved ? strat.get(r.approved.strategyByClass.C) ?? '' : ''), hidden: true },
        { key: 'stratD', label: 'Class D care', value: (r) => (r.approved ? strat.get(r.approved.strategyByClass.D) ?? '' : ''), hidden: true },
        { key: 'catalogLife', label: 'Catalog life (years)', type: 'number', value: (r) => r.catalogLife, hidden: true },
        { key: 'code', label: 'Class code', value: (r) => r.classCode, hidden: true },
    ], [strat]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the plans.'}</Alert>;
    return <RichTable id='ast.planning.plans' title='Lifecycle plans by asset class' fileName='MEMS_asset_lifecycle_plans' columns={columns} rows={data.plans} rowKey={(r) => r.classCode}
        onRowClick={(r) => onOpen(r.classCode)} mobileRecordFields={['className', 'assets', 'status', 'life']} empty='No asset classes in use yet.' height='h-full' />;
}

export function PlanEditor({ code, overview, onClose }: { code: string; overview: Overview; onClose: () => void }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<Data>('/api/org/ast/planning/plans/list'), [code]);
    if (loading && !data) return <Spinner />;
    const row = data?.plans.find((p) => p.classCode === code);
    if (error || !data || !row) return <Alert tone='error'>{error || 'Asset class not found.'}</Alert>;
    return <PlanForm key={row.status + (row.approved?.approvedAt ?? '')} row={row} data={data} overview={overview} reload={reload} onClose={onClose} />;
}

function PlanForm({ row, data, overview, reload, onClose }: { row: Row; data: Data; overview: Overview; reload: () => void; onClose: () => void }) {
    const start: PlanBody = { ...data.defaults, ...(row.approved ?? {}), ...(row.status !== 'approved' ? row.draft : {}), ...(row.catalogLife && !row.approved && !row.draft.usefulLifeYears ? { usefulLifeYears: row.catalogLife } : {}) } as PlanBody;
    const [p, setP] = useState<PlanBody>(start);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
    const editable = overview.can.manage && row.status !== 'pending_approval';
    const set = <K extends keyof PlanBody>(k: K, v: PlanBody[K]) => setP((x) => ({ ...x, [k]: v }));
    const save = async () => {
        setMsg(null);
        if (!(p.usefulLifeYears >= 1 && p.usefulLifeYears <= 100)) return setMsg({ tone: 'error', text: 'Useful life must be 1 to 100 years.' });
        if (p.strategyByClass.A === 'run_to_failure') return setMsg({ tone: 'error', text: 'Class A assets cannot be run to failure.' });
        setBusy(true);
        try { await callBackend('/api/org/ast/planning/plans/save', { classCode: row.classCode, plan: p }); setMsg({ tone: 'success', text: 'Draft saved.' }); reload(); }
        catch (err) { setMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Could not save.' }); } finally { setBusy(false); }
    };
    const run = async (action: string, body: Record<string, unknown>) => { await callBackend('/api/org/ast/planning/plans/action', { classCode: row.classCode, action, ...body }); reload(); };
    const s = row.status;
    const maker = [row.preparedBy, row.submittedBy].includes(data.myUid);
    const actions = [
        ...(overview.can.manage && ['draft', 'returned'].includes(s) ? [{ key: 'submit', label: 'Submit for approval', confirm: 'The useful life, renewal trigger and care strategies are right for every asset of this class.' }] : []),
        ...(s === 'pending_approval' && row.submittedBy === data.myUid ? [{ key: 'withdraw', label: 'Withdraw', variant: 'secondary' as const }] : []),
        ...(s === 'pending_approval' && overview.can.approve && !maker ? [
            { key: 'approve', label: 'Approve plan', reason: 'optional' as const, confirm: 'The plan applies to every asset of this class. I did not prepare it.' },
            { key: 'return', label: 'Return', variant: 'danger' as const, reason: 'required' as const },
        ] : []),
    ];
    return <div className='space-y-3'>
        <Panel title={row.className} note={`${row.assets} asset${row.assets === 1 ? '' : 's'} in your scope · catalog life ${row.catalogLife ?? '—'} years`} action={<StatusBadge status={s} />}>
            {row.approved && <p className='text-sm text-soft'>Approved by {row.approved.approvedByName} on {fmtDate(row.approved.approvedAt)}.{s !== 'approved' ? ' A new version is in progress below.' : ''}</p>}
            {s === 'returned' && row.returnReason && <Alert tone='warn'>Returned: {row.returnReason}</Alert>}
        </Panel>
        <Panel title='Life and renewal'>
            <Field id='plan-life' label='Expected useful life (years)' type='number' inputMode='decimal' min={1} max={100} value={String(p.usefulLifeYears)} disabled={!editable} onChange={(e) => set('usefulLifeYears', Number(e.target.value))} />
            <Field id='plan-pct' label='Plan renewal at this % of useful life' type='number' inputMode='numeric' min={50} max={150} value={String(p.renewalAtLifePct)} disabled={!editable} onChange={(e) => set('renewalAtLifePct', Number(e.target.value))}
                hint='Below 100% renews early (critical assets); above 100% runs on beyond nominal life where condition allows.' />
            <SelectField id='plan-cond' label='Renew earlier when condition is rated' value={String(p.renewalConditionRating)} disabled={!editable} onChange={(e) => set('renewalConditionRating', Number(e.target.value))}>
                <option value='3'>3 · Fair or worse</option><option value='4'>4 · Poor or worse</option><option value='5'>5 · Very poor only</option>
            </SelectField>
        </Panel>
        <Panel title='Care strategy by criticality class' note='What maintenance approach each criticality class of this asset class gets.'>
            {(['A', 'B', 'C', 'D'] as Cls[]).map((c) => <SelectField key={c} id={'plan-strat-' + c} label={`Class ${c}`} value={p.strategyByClass[c]} disabled={!editable}
                onChange={(e) => set('strategyByClass', { ...p.strategyByClass, [c]: e.target.value })}>
                {overview.reference.strategies.filter((x) => !(c === 'A' && x.code === 'run_to_failure')).map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}
            </SelectField>)}
            <Field id='plan-insp' label='Inspection interval (months)' type='number' inputMode='numeric' min={1} max={60} value={String(p.inspectionMonths)} disabled={!editable} onChange={(e) => set('inspectionMonths', Number(e.target.value))} />
            <SelectField id='plan-disposal' label='Usual disposal route' value={p.disposalRoute} disabled={!editable} onChange={(e) => set('disposalRoute', e.target.value)}>
                {overview.reference.disposalRoutes.map((d) => <option key={d} value={d}>{DISPOSAL[d] ?? d}</option>)}
            </SelectField>
            <TextArea id='plan-notes' label='Notes (optional)' rows={3} maxLength={1000} value={p.notes} disabled={!editable} onChange={(e) => set('notes', e.target.value)} />
        </Panel>
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        {editable && <Button className='w-full' busy={busy} onClick={save}>Save draft</Button>}
        <Decision actions={actions} run={run} />
        <Button variant='secondary' onClick={onClose}>Back to the list</Button>
    </div>;
}
