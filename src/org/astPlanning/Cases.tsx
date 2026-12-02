import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { Alert, Field, SelectField } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import { Button, Spinner, TextArea, useLoad } from '../../admin/kit';
import { Decision, History, Panel, StatusBadge, fmtDate, money, type HistoryRow, type Overview } from './common';
import type { Need } from './Needs';

// Business cases: options appraisal of an accepted need on whole-life cost (ISO 15663), NPV, equivalent annual cost,
// payback and residual risk; then finance review and approval level by level through the chart of authority.
// Approved cases form the capital plan.

interface Option { code?: string; type: string; label: string; capex: number; annualOpex: number; annualBenefit: number; lifeYears: number; residualValue: number; riskAfter: number; notes: string }
interface Analysis { code: string; lcc: number; npv: number; eac: number; paybackYears: number | null; riskAfter: number }
interface Step { level: string; title: string; positionTitle: string; status: string; byName: string; at: string; note: string }
interface CaseRow { id: string; title: string; needId: string; status: string; amount: number; currency: string; plannedYear: number | null; recommended: string; nodeCode: string; priorityBand: string; preparedByName: string; approvedAt: string; step: string }
interface CaseDoc {
    id: string; title: string; needId: string; needType: string; assetTag: string; nodeCode: string; nodeName: string; status: string; options: Option[]; recommended: string; recommendationReason: string;
    plannedYear: number; amount: number; currency: string; discountRatePct: number; suggested: string; priorityBand: string; criticalityClass: string; createdBy: string; createdByName: string; createdAt: string;
    returnReason?: string; finance?: { byName: string; at: string; outcome: string; note: string } | null; approval?: { steps: Step[]; authorityVersion: number } | null; history: HistoryRow[];
}
interface CaseGet { case: CaseDoc; analysis: Analysis[]; can: { edit: boolean; submit: boolean; withdraw: boolean; finance: boolean; approve: boolean; approveWhy: string; cancel: boolean }; myUid: string }

const loadCases = () => callBackend<{ cases: CaseRow[] }>('/api/org/ast/planning/cases/list');

/** Same arithmetic as the server, for a live preview while the options are entered. */
function analyse(o: Option, ratePct: number): Analysis {
    const r = ratePct / 100;
    let pvOpex = 0, pvBen = 0;
    for (let t = 1; t <= o.lifeYears; t++) { pvOpex += o.annualOpex / (1 + r) ** t; pvBen += o.annualBenefit / (1 + r) ** t; }
    const pvRes = o.residualValue / (1 + r) ** o.lifeYears;
    const lcc = o.capex + pvOpex - pvRes;
    const ann = r === 0 ? 1 / o.lifeYears : r / (1 - (1 + r) ** -o.lifeYears);
    const net = o.annualBenefit - o.annualOpex;
    return { code: o.code ?? '', lcc, npv: -o.capex + pvBen - pvOpex + pvRes, eac: lcc * ann, paybackYears: o.capex > 0 && net > 0 ? o.capex / net : null, riskAfter: o.riskAfter };
}

export function CasesList({ overview, onOpen, capital }: { overview: Overview; onOpen: (id: string) => void; capital: boolean }) {
    const { data, error, loading } = useLoad(loadCases, []);
    const cur = overview.currency;
    const columns = useMemo<Array<Column<CaseRow>>>(() => [
        { key: 'id', label: 'Case', value: (r) => r.id, className: 'font-mono whitespace-nowrap' },
        { key: 'title', label: 'Title', value: (r) => r.title },
        { key: 'year', label: 'Year', type: 'number', value: (r) => r.plannedYear },
        { key: 'amount', label: `Capital (${cur})`, type: 'number', value: (r) => r.amount, render: (r) => money(r.amount, r.currency || cur) },
        { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => <StatusBadge status={r.status} /> },
        { key: 'recommended', label: 'Recommended option', value: (r) => r.recommended },
        { key: 'step', label: 'Waiting for', value: (r) => (r.status === 'pending_approval' ? r.step : r.status === 'finance_review' ? 'Finance review' : '') },
        { key: 'priority', label: 'Priority', value: (r) => r.priorityBand, hidden: true },
        { key: 'need', label: 'Need', value: (r) => r.needId, hidden: true },
        { key: 'location', label: 'Location', value: (r) => r.nodeCode, hidden: true },
        { key: 'preparedBy', label: 'Prepared by', value: (r) => r.preparedByName, hidden: true },
        { key: 'approvedAt', label: 'Approved', type: 'date', value: (r) => r.approvedAt.slice(0, 10), hidden: true },
    ], [cur]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the business cases.'}</Alert>;
    if (!capital) return <RichTable id='ast.planning.cases' title='Business cases' fileName='MEMS_asset_business_cases' columns={columns} rows={data.cases} rowKey={(r) => r.id} onRowClick={(r) => onOpen(r.id)}
        mobileRecordFields={['id', 'title', 'amount', 'status', 'step']} empty='No business cases yet. Prepare one from an accepted need.' height='h-full' />;
    const approved = data.cases.filter((c) => c.status === 'approved');
    const years = [...new Set(approved.map((c) => c.plannedYear ?? 0))].sort();
    const total = approved.reduce((a, c) => a + c.amount, 0);
    const max = Math.max(1, ...years.map((y) => approved.filter((c) => c.plannedYear === y).reduce((a, c) => a + c.amount, 0)));
    return <div className='flex h-full min-h-0 flex-col gap-2'>
        <div className='shrink-0 space-y-1 rounded-xl border border-line bg-panel p-3'>
            <p className='text-sm text-ink'>Approved capital plan: <b>{money(total, cur)}</b> in {approved.length} case{approved.length === 1 ? '' : 's'}</p>
            {years.map((y) => { const v = approved.filter((c) => c.plannedYear === y).reduce((a, c) => a + c.amount, 0); return <div key={y} className='text-xs text-ink'>
                <div className='flex justify-between'><span>{y || 'No year'}</span><span className='tabular-nums'>{money(v, cur, true)}</span></div>
                <div className='mt-0.5 h-1.5 rounded-full bg-page' aria-hidden><div className='h-full rounded-full bg-brand' style={{ width: `${Math.max(2, (v / max) * 100)}%` }} /></div>
            </div>; })}
        </div>
        <div className='min-h-0 flex-1'>
            <RichTable id='ast.planning.capital' title='Capital plan' fileName='MEMS_asset_capital_plan' columns={columns} rows={approved} rowKey={(r) => r.id} onRowClick={(r) => onOpen(r.id)}
                mobileRecordFields={['id', 'title', 'year', 'amount']} empty='No approved business cases yet.' height='h-full' />
        </div>
    </div>;
}

const blank = (type: string, label: string): Option => ({ type, label, capex: 0, annualOpex: 0, annualBenefit: 0, lifeYears: 10, residualValue: 0, riskAfter: 9, notes: '' });

export function CaseForm({ overview, need, existing, onDone, onCancel }: { overview: Overview; need?: Need; existing?: CaseDoc; onDone: (id: string) => void; onCancel: () => void }) {
    const thisYear = new Date().getFullYear();
    const [options, setOptions] = useState<Option[]>(existing?.options ?? [blank('do_nothing', 'Continue as is'), blank(need?.type === 'capacity' ? 'new' : 'replace', need?.type === 'capacity' ? 'New asset' : 'Replace like for like')]);
    const [recommended, setRecommended] = useState(existing?.recommended ?? '');
    const [reason, setReason] = useState(existing?.recommendationReason ?? '');
    const [year, setYear] = useState(String(existing?.plannedYear ?? Number((need?.targetDate ?? '').slice(0, 4) || thisYear)));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const rate = overview.settings.discountRatePct;
    const cur = overview.currency;
    const codes = options.map((_, i) => `OPT-${i + 1}`);
    const live = options.map((o, i) => analyse({ ...o, code: codes[i] }, rate));
    const best = live.length ? [...live].sort((a, b) => a.eac - b.eac || a.riskAfter - b.riskAfter)[0].code : '';
    const set = (i: number, k: keyof Option, v: string | number) => setOptions((x) => x.map((o, j) => (j === i ? { ...o, [k]: v } : o)));
    const save = async () => {
        setError('');
        if (!options.some((o) => o.type === 'do_nothing')) return setError('Keep "Continue as is" as the base option.');
        if (!recommended) return setError('Choose the recommended option.');
        if (reason.trim().length < 30) return setError('Explain the recommendation in at least 30 characters.');
        setBusy(true);
        try {
            const r = await callBackend<{ id: string }>('/api/org/ast/planning/cases/save', { id: existing?.id ?? '', needId: need?.id ?? existing?.needId ?? '', options, recommended, recommendationReason: reason.trim(), plannedYear: Number(year) });
            onDone(r.id);
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title={existing ? `Edit ${existing.id}` : `Business case for ${need?.id}`} note={`${existing?.title ?? need?.title ?? ''} · amounts in ${cur} · discount rate ${rate}%`} />
        {options.map((o, i) => { const a = live[i]; return <Panel key={i} title={`Option ${i + 1}${codes[i] === best ? ' · lowest equivalent annual cost' : ''}`}
            action={o.type !== 'do_nothing' && options.length > 2 ? <button type='button' aria-label={`Remove option ${i + 1}`} onClick={() => { setOptions((x) => x.filter((_, j) => j !== i)); if (recommended === codes[i]) setRecommended(''); }} className='flex h-11 w-11 items-center justify-center rounded-lg text-danger'><Trash2 className='h-4 w-4' /></button> : undefined}>
            <SelectField id={`opt-type-${i}`} label='Type' value={o.type} disabled={o.type === 'do_nothing' && options.filter((x) => x.type === 'do_nothing').length === 1}
                onChange={(e) => { set(i, 'type', e.target.value); set(i, 'label', overview.reference.optionTypes.find((t) => t.code === e.target.value)?.label ?? ''); }}>
                {overview.reference.optionTypes.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
            </SelectField>
            <Field id={`opt-label-${i}`} label='Name' maxLength={80} value={o.label} onChange={(e) => set(i, 'label', e.target.value)} />
            <div className='grid grid-cols-2 gap-2'>
                {o.type !== 'do_nothing' && <Field id={`opt-capex-${i}`} label='Capital cost' type='number' inputMode='decimal' min={0} value={String(o.capex)} onChange={(e) => set(i, 'capex', Number(e.target.value) || 0)} />}
                <Field id={`opt-opex-${i}`} label='Running cost a year' type='number' inputMode='decimal' min={0} value={String(o.annualOpex)} onChange={(e) => set(i, 'annualOpex', Number(e.target.value) || 0)} />
                <Field id={`opt-benefit-${i}`} label='Benefit a year' type='number' inputMode='decimal' min={0} value={String(o.annualBenefit)} onChange={(e) => set(i, 'annualBenefit', Number(e.target.value) || 0)} hint='Savings or added margin' />
                <Field id={`opt-life-${i}`} label='Life (years)' type='number' inputMode='numeric' min={1} max={60} value={String(o.lifeYears)} onChange={(e) => set(i, 'lifeYears', Math.max(1, Math.round(Number(e.target.value) || 1)))} />
                <Field id={`opt-res-${i}`} label='Residual value' type='number' inputMode='decimal' min={0} value={String(o.residualValue)} onChange={(e) => set(i, 'residualValue', Number(e.target.value) || 0)} />
                <Field id={`opt-risk-${i}`} label='Risk after (1–25)' type='number' inputMode='numeric' min={1} max={25} value={String(o.riskAfter)} onChange={(e) => set(i, 'riskAfter', Math.min(25, Math.max(1, Math.round(Number(e.target.value) || 1))))} hint='Consequence × likelihood' />
            </div>
            <TextArea id={`opt-notes-${i}`} label='Notes (optional)' rows={2} maxLength={500} value={o.notes} onChange={(e) => set(i, 'notes', e.target.value)} />
            <p className='text-xs text-ink'>Whole-life cost {money(a.lcc, cur)} · NPV {money(a.npv, cur)} · per year {money(a.eac, cur)} · payback {a.paybackYears === null ? '—' : `${a.paybackYears.toFixed(1)} years`}</p>
        </Panel>; })}
        {options.length < 6 && <Button variant='secondary' onClick={() => setOptions((x) => [...x, blank('refurbish', 'Refurbish or life-extend')])}><Plus className='h-4 w-4' />Add option</Button>}
        <Panel title='Recommendation'>
            <SelectField id='case-rec' label='Recommended option' value={recommended} onChange={(e) => setRecommended(e.target.value)}>
                <option value=''>Choose…</option>
                {options.map((o, i) => <option key={i} value={codes[i]}>Option {i + 1} · {o.label}</option>)}
            </SelectField>
            <Field id='case-year' label='Year the money is needed' type='number' inputMode='numeric' min={thisYear} value={year} onChange={(e) => setYear(e.target.value)} />
            <TextArea id='case-why' label='Why this option' rows={4} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} hint='Whole-life cost, risk reduction, objectives it serves and what was rejected and why.' />
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={save}>Save draft</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}

export function CaseDetail({ id, overview, onEdit, onClose }: { id: string; overview: Overview; onEdit: (c: CaseDoc) => void; onClose: () => void }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<CaseGet>('/api/org/ast/planning/cases/get', { id }), [id]);
    const [budgetFit, setBudgetFit] = useState('');
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Business case not found.'}</Alert>;
    const c = data.case, can = data.can, cur = c.currency;
    const run = async (action: string, body: Record<string, unknown>) => { await callBackend('/api/org/ast/planning/cases/action', { id, action, ...body }); reload(); };
    const actions = [
        ...(can.submit ? [{ key: 'submit', label: 'Submit for finance review', confirm: 'The options, costs and recommendation are complete and correct.' }] : []),
        ...(can.withdraw ? [{ key: 'withdraw', label: 'Withdraw', variant: 'secondary' as const }] : []),
        ...(can.finance ? [
            { key: 'finance_confirm', label: 'Confirm finance review', reason: 'required' as const, confirm: 'Costs, accounting treatment (capital or expense) and funding are checked.',
                extra: <SelectField id='case-budget' label='Capital budget' value={budgetFit} onChange={(e) => setBudgetFit(e.target.value)}>
                    <option value=''>Choose…</option><option value='in_budget'>In the approved capital budget</option><option value='needs_budget'>Not yet budgeted: needs budget provision</option>
                </SelectField>, extraValue: () => ({ budgetFit }), valid: () => (budgetFit ? '' : 'Say whether it is in the capital budget.') },
            { key: 'finance_return', label: 'Return to preparer', variant: 'danger' as const, reason: 'required' as const },
        ] : []),
        ...(can.approve ? [
            { key: 'approve', label: `Approve level ${c.approval?.steps.find((s) => s.status === 'pending')?.level ?? ''}`, reason: 'optional' as const, confirm: 'I have reviewed the options, whole-life costs, risk and the finance review.' },
            { key: 'return', label: 'Return', variant: 'secondary' as const, reason: 'required' as const },
            { key: 'reject', label: 'Reject', variant: 'danger' as const, reason: 'required' as const },
        ] : []),
        ...(can.cancel ? [{ key: 'cancel', label: 'Cancel case', variant: 'danger' as const, reason: 'required' as const }] : []),
    ];
    return <div className='space-y-3'>
        <Panel title={`${c.id} · ${c.title}`} note={`Need ${c.needId} · ${c.nodeCode} ${c.nodeName} · prepared by ${c.createdByName} on ${fmtDate(c.createdAt)}`} action={<StatusBadge status={c.status} />}>
            <p className='text-sm text-ink'>Capital requested: <b>{money(c.amount, cur)}</b> in {c.plannedYear} · priority {c.priorityBand || '—'}</p>
            {c.returnReason && ['returned', 'rejected'].includes(c.status) && <Alert tone={c.status === 'rejected' ? 'error' : 'warn'}>{c.status === 'rejected' ? 'Rejected' : 'Returned'}: {c.returnReason}</Alert>}
            {can.approveWhy && <p className='text-xs text-muted'>{can.approveWhy}</p>}
        </Panel>
        <Panel title='Options appraisal' note={`Discounted at ${c.discountRatePct}% a year. Lowest equivalent annual cost: option ${c.suggested.replace('OPT-', '')}.`}>
            {c.options.map((o, i) => { const a = data.analysis[i]; const rec = o.code === c.recommended; return <div key={o.code ?? i} className={`rounded-lg border p-2 text-sm ${rec ? 'border-brand' : 'border-line'}`}>
                <p className='font-semibold text-ink'>Option {i + 1} · {o.label}{rec ? ' · recommended' : ''}</p>
                <p className='text-xs text-soft'>Capital {money(o.capex, cur)} · running {money(o.annualOpex, cur)}/yr · benefit {money(o.annualBenefit, cur)}/yr · {o.lifeYears} years · residual {money(o.residualValue, cur)} · risk after {o.riskAfter}</p>
                {a && <p className='text-xs text-ink'>Whole-life cost {money(a.lcc, cur)} · NPV {money(a.npv, cur)} · per year {money(a.eac, cur)} · payback {a.paybackYears === null ? '—' : `${a.paybackYears} years`}</p>}
                {o.notes && <p className='text-xs text-muted'>{o.notes}</p>}
            </div>; })}
            <p className='whitespace-pre-line text-sm text-ink'><b>Why:</b> {c.recommendationReason}</p>
        </Panel>
        {(c.finance || c.approval) && <Panel title='Review and approval'>
            {c.finance && <p className='text-sm text-ink'>Finance: {c.finance.outcome === 'in_budget' ? 'in the capital budget' : c.finance.outcome === 'needs_budget' ? 'needs budget provision' : 'returned'} · {c.finance.byName} · {fmtDate(c.finance.at)} · {c.finance.note}</p>}
            {c.approval?.steps.map((s) => <p key={s.level} className='text-sm text-ink'>{s.level} · {s.positionTitle}: {s.status === 'approved' ? `approved by ${s.byName} on ${fmtDate(s.at)}${s.note ? ` · ${s.note}` : ''}` : 'waiting'}</p>)}
            {c.approval && <p className='text-xs text-muted'>Route from the chart of authority, version {c.approval.authorityVersion}.</p>}
        </Panel>}
        {can.edit && <Button variant='secondary' onClick={() => onEdit(c)}>Edit</Button>}
        <Decision actions={actions} run={run} />
        <History rows={c.history} />
        <Button variant='secondary' onClick={onClose}>Back to the list</Button>
    </div>;
}
