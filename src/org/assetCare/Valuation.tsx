import { useMemo, useState } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Segmented } from '../../components/screen';
import RichTable, { type Column } from '../../components/RichTable';
import { Button } from '../../admin/kit';
import { Panel, fmtDate, money } from '../astPlanning/common';
import { Lines, Tile } from '../prj/Dashboards';
import { SPEC } from '../../../backend/astCareSpec';
import { cleanValuationInputs, valuationCalc, type ValuationResult, type YearRow } from '../../../backend/astCareModel';
import { withValuations } from './Overview';
import { FieldInput, RecordDetail, RecordRegister, RecordStatus, missingOf, numberize } from './Records';
import { careCall, labelOf, type CareReference, type CareView, type RecordView } from './types';

// Valuation on the asset: the carrying amount (book value) and its schedule, the current valuation and revenue
// contribution, every valuation, the valuation review (review queue and whether a revaluation is due), a new valuation
// started from the previous one, and the book value basis. IVS 2024, IFRS 13, IAS 16.

type View = 'value' | 'valuations' | 'review' | 'new' | 'basis';
const pctText = (p: number | null | undefined) => (p === null || p === undefined ? '—' : `${p > 0 ? '+' : ''}${p}%`);

export default function ValuationSection({ v, refData, reload }: { v: CareView; refData: CareReference; reload: () => void }) {
    const [view, setView] = useState<View>('value');
    if (!v.value) return <Alert tone='info'>Carrying amounts, valuations and revenue contribution are shown to holders of AST.value.view at this asset's location.</Alert>;
    const recs = v.records.filter((r) => r.type === 'valuation');
    const inReview = recs.filter((r) => ['in_review', 'returned', 'pending_approval'].includes(r.status));
    return <div className='space-y-3'>
        <Segmented<View> label='Valuation views' value={view} onChange={setView} options={[
            { value: 'value', label: 'Current value' }, { value: 'valuations', label: 'Valuations', count: recs.length },
            { value: 'review', label: 'Valuation review', count: inReview.length }, { value: 'new', label: 'New valuation' }, { value: 'basis', label: 'Book value basis' },
        ]} />
        {view === 'value' && <CurrentValue v={v} />}
        {view === 'valuations' && <RecordRegister type='valuation' v={v} refData={refData} reload={reload} detailExtra={(r) => <ValuationDetail rec={r} v={v} refData={refData} />}
            formFor={(rec, back, open) => <ValuationForm v={v} refData={refData} rec={rec} onCancel={back} onDone={open} />} />}
        {view === 'review' && <ReviewView v={v} refData={refData} reload={reload} onNew={() => setView('new')} />}
        {view === 'new' && <NewValuation v={v} refData={refData} onDone={() => { reload(); setView('valuations'); }} onCancel={() => setView('value')} />}
        {view === 'basis' && <RecordRegister type='basis' v={v} refData={refData} reload={reload}
            intro={<p className='shrink-0 text-xs text-soft'>In use: {v.value.basisSource || 'none'}{v.value.gaps.length ? ` · ${v.value.gaps.join(' ')}` : ''}. An approved basis replaces the register figures.</p>} />}
    </div>;
}

function CurrentValue({ v }: { v: CareView }) {
    const val = v.value!, b = val.book, cur = v.currency, fv = val.valuation;
    const points = useMemo(() => (b ? withValuations(b.schedule, val.valuations, b.cost) : []), [b, val.valuations]);
    const cols = useMemo<Array<Column<YearRow>>>(() => [
        { key: 'year', label: 'Year', type: 'number', value: (r) => r.year },
        { key: 'opening', label: 'Opening', type: 'number', value: (r) => r.opening, render: (r) => money(r.opening, cur) },
        { key: 'additions', label: 'Additions', type: 'number', value: (r) => r.additions, render: (r) => money(r.additions, cur) },
        { key: 'depreciation', label: 'Depreciation', type: 'number', value: (r) => r.depreciation, render: (r) => money(r.depreciation, cur) },
        { key: 'impairment', label: 'Impairment (reversal)', type: 'number', value: (r) => r.impairment, render: (r) => money(r.impairment, cur) },
        { key: 'revaluation', label: 'Revaluation', type: 'number', value: (r) => r.revaluation, render: (r) => money(r.revaluation, cur) },
        { key: 'closing', label: 'Closing carrying amount', type: 'number', value: (r) => r.closing, render: (r) => money(r.closing, cur) },
    ], [cur]);
    const vsOrig = fv && b && b.grossCost > 0 ? { amount: fv.concluded - b.grossCost, pct: Math.round(((fv.concluded - b.grossCost) / b.grossCost) * 1000) / 10 } : null;
    const vsCa = fv && b && b.carrying > 0 ? { amount: fv.concluded - b.carrying, pct: Math.round(((fv.concluded - b.carrying) / b.carrying) * 1000) / 10 } : null;
    const rev = val.revenue;
    return <div className='space-y-3'>
        {!b && <Alert tone='warn'>The carrying amount cannot be computed: {val.gaps.join(' ')} Add a book value basis.</Alert>}
        {b && b.provision > 0 && <Alert tone='error'>Not seen at a posted count since {fmtDate(b.provisionSince)}: its carrying amount of {money(b.provision, cur)} is provided for and it is no longer depreciated. The provision is released when the asset is seen at a later posted count.</Alert>}
        <div className='grid grid-cols-2 gap-2 md:grid-cols-4'>
            <Tile label='Original cost' value={b ? money(b.cost, cur, true) : '—'} sub={b?.additions ? `+ ${money(b.additions, cur, true)} capital additions` : val.basisSource} />
            <Tile label='Carrying amount (book value)' value={b ? money(b.carrying, cur, true) : '—'} sub={b ? `${Math.round(b.consumedPct)}% of cost consumed` : undefined} />
            <Tile label='Current fair value' value={fv ? money(fv.concluded, cur, true) : '—'} sub={fv ? `${fv.code} · ${fmtDate(fv.date)} · ${fv.hierarchy}` : 'Not valued yet'} />
            <Tile label='Change on original cost' value={vsOrig ? pctText(vsOrig.pct) : '—'} sub={vsOrig ? `${vsOrig.amount >= 0 ? 'Appreciation' : 'Depreciation'} ${money(Math.abs(vsOrig.amount), cur, true)}` : undefined} rating={vsOrig ? (vsOrig.amount >= 0 ? 'good' : 'warn') : 'na'} />
            <Tile label='Fair value against book' value={vsCa ? pctText(vsCa.pct) : '—'} sub={vsCa ? `${vsCa.amount >= 0 ? 'Surplus' : 'Deficit'} ${money(Math.abs(vsCa.amount), cur, true)}` : undefined} rating={vsCa ? (vsCa.amount >= 0 ? 'good' : 'bad') : 'na'} />
            <Tile label='Accumulated depreciation' value={b ? money(b.accumulatedDepreciation, cur, true) : '—'} sub={b ? `${money(b.annualDepreciation, cur, true)} a year now` : undefined} />
            <Tile label='Accumulated impairment' value={b ? money(b.accumulatedImpairment, cur, true) : '—'} sub={val.impairment ? `${val.impairment.code}: ${val.impairment.verdict.replace(/_/g, ' ')}` : 'No impairment test'} rating={b?.accumulatedImpairment ? 'warn' : undefined} />
            <Tile label='Life' value={b ? `${b.remainingLife.toFixed(1)} of ${b.usefulLife.toFixed(1)} y` : '—'} sub={b ? `Remaining of useful life · age ${b.age.toFixed(1)} y` : undefined} />
        </div>
        <Panel title='Value over time' note={`Carrying amount, cost and valuations by year (${cur}). Measurement: ${val.measurement === 'revaluation' ? 'revaluation model (IAS 16.31)' : 'cost model (IAS 16.30)'}.`}>
            <Lines points={points} cur={cur} series={[{ key: 'cost', label: 'Cost incl. additions', cls: 'stroke-muted', dash: true }, { key: 'carrying', label: 'Carrying amount', cls: 'stroke-brand' }, { key: 'fair', label: 'Valuation', cls: 'stroke-amber-500' }]} />
        </Panel>
        <Panel title='Revenue contribution' note='The cost center revenue shared among its assets by criticality: production and downtime consequence, less the credit for a standby.'>
            {!rev ? <p className='text-xs text-muted'>The asset is not under a cost center.</p> : <dl className='grid grid-cols-2 gap-2 text-sm sm:grid-cols-3'>
                <div><dt className='text-xs text-muted'>Cost center</dt><dd className='text-ink'>{rev.costCenter}</dd></div>
                <div><dt className='text-xs text-muted'>Revenue, last 12 months</dt><dd className='text-ink'>{rev.revenue === null ? '—' : money(rev.revenue, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Criticality weight</dt><dd className='text-ink'>{rev.weight} of 5 · {rev.basis === 'ratings' ? 'from the approved ratings' : rev.basis === 'class' ? 'from the class' : 'not assessed'}</dd></div>
                <div><dt className='text-xs text-muted'>Share among {rev.peers} assets</dt><dd className='text-ink'>{rev.share}%</dd></div>
                <div><dt className='text-xs text-muted'>Revenue contribution</dt><dd className='font-semibold text-ink'>{rev.contribution === null ? '—' : money(rev.contribution, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Value to revenue</dt><dd className='text-ink'>{fv && rev.contribution ? `${Math.round((fv.concluded / rev.contribution) * 100) / 100}×` : '—'}</dd></div>
                <p className='col-span-full text-xs text-muted'>{rev.note}</p>
            </dl>}
        </Panel>
        {b && b.additionsList.length > 0 && <Panel title='Capital additions (added assets)'>
            <ul className='space-y-1 text-xs text-ink'>{b.additionsList.map((a) => <li key={a.ref}>{fmtDate(a.date)} · {a.ref} · {money(a.amount, cur)} · life then {a.lifeAtAddition} y</li>)}</ul>
        </Panel>}
        {b && <div className='h-[50dvh]'><RichTable id='ast.care.depreciation' title='Carrying amount by year' fileName={`MEMS_${v.asset.tag}_carrying_amount`} columns={cols} rows={b.schedule} rowKey={(r) => String(r.year)} height='h-full' mobileRecordFields={['year', 'depreciation', 'closing']} /></div>}
        <p className='text-[11px] text-muted'>A management carrying amount computed from the approved basis, capital additions, impairments and life changes; journals are posted by Fixed Asset Accounting.</p>
    </div>;
}

function ReviewView({ v, refData, reload, onNew }: { v: CareView; refData: CareReference; reload: () => void; onNew: () => void }) {
    const rs = v.value!.revaluation;
    const queue = v.records.filter((r) => r.type === 'valuation' && ['in_review', 'returned', 'pending_approval'].includes(r.status));
    const [open, setOpen] = useState('');
    const rec = queue.find((r) => r.code === open);
    if (rec) return <div className='space-y-3'><ValuationOpen rec={rec} v={v} refData={refData} reload={reload} /><Button variant='secondary' onClick={() => setOpen('')}>Back to the review</Button></div>;
    return <div className='space-y-3'>
        <Panel title={rs.due ? 'A valuation is due' : 'No valuation due'} note={`Cycle ${v.settings.revaluationMonths} months · next by ${fmtDate(rs.nextDue)}${rs.monthsSince !== null ? ` · ${rs.monthsSince} months since the last valuation` : ''}`}
            action={<Button onClick={onNew}><Plus className='h-4 w-4' />New valuation</Button>}>
            {rs.reasons.length ? <ul className='list-disc space-y-1 pl-5 text-sm text-ink'>{rs.reasons.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className='text-sm text-soft'>Nothing since the last valuation suggests the value has moved materially.</p>}
        </Panel>
        <Panel title='Valuations in review and approval' note='An independent reviewer checks the data, approaches, assumptions and calculations, then the chart of authority approves.'>
            {queue.length ? <ul className='space-y-2'>{queue.map((r) => <li key={r.code}><button type='button' onClick={() => setOpen(r.code)} className='flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line px-3 text-left text-sm'>
                <span className='min-w-0'><span className='font-mono text-xs text-brand'>{r.code}</span> · {fmtDate(String(r.data.valuationDate))} · {money(Number((r.data.calc as Record<string, number>)?.concluded ?? 0), v.currency)}</span>
                <RecordStatus spec={SPEC.valuation} status={r.status} /></button></li>)}</ul> : <p className='text-sm text-soft'>Nothing waiting.</p>}
        </Panel>
    </div>;
}

/** A valuation opened from the review list: the result, the record actions and history. Drafts are edited under Valuations. */
function ValuationOpen({ rec, v, refData, reload }: { rec: RecordView; v: CareView; refData: CareReference; reload: () => void }) {
    return <RecordDetail rec={{ ...rec, edit: false }} v={v} refData={refData} reload={reload} onEdit={() => undefined}><ValuationDetail rec={rec} v={v} refData={refData} /></RecordDetail>;
}

export function ValuationResultPanel({ r, cur }: { r: ValuationResult; cur: string }) {
    return <div className='space-y-3'>
        <div className='grid grid-cols-2 gap-2 md:grid-cols-4'>
            <Tile label='Concluded value' value={money(r.concluded, cur, true)} sub={`${r.hierarchy} (IFRS 13)`} />
            <Tile label='Fair value less costs to sell' value={money(r.fvlcd, cur, true)} sub={`Costs to sell ${r.costsToSellPct}%`} />
            <Tile label='Against original cost' value={pctText(r.vsOriginal.pct)} sub={money(r.vsOriginal.amount, cur, true)} rating={r.vsOriginal.amount >= 0 ? 'good' : 'warn'} />
            <Tile label='Against carrying amount' value={pctText(r.vsCarrying.pct)} sub={money(r.vsCarrying.amount, cur, true)} rating={r.vsCarrying.amount >= 0 ? 'good' : 'bad'} />
        </div>
        {r.vsPrevious && <p className='text-xs text-soft'>Against the previous valuation {r.vsPrevious.code} ({fmtDate(r.vsPrevious.date)}): {pctText(r.vsPrevious.pct)} ({money(r.vsPrevious.amount, cur)}).</p>}
        {r.cost && <Panel title={`Cost approach · ${money(r.cost.drc, cur)} · weight ${r.weights.cost}%`} note='Depreciated replacement cost (IVS 105.70–105.100)'>
            <dl className='grid grid-cols-2 gap-x-3 gap-y-1 text-xs sm:grid-cols-3'>
                {([['Replacement cost new', money(r.cost.rcn, cur)], ['Installation and on-costs', money(r.cost.onCost, cur)], ['Replacement cost (total)', money(r.cost.rcnTotal, cur)],
                    ['Physical deterioration', `${r.cost.physicalPct}% (age ${r.cost.effectiveAge} of ${r.cost.totalLife} y)`], ['Functional obsolescence', `${r.cost.functionalPct}%${r.cost.excessOpexPv ? ` and ${money(r.cost.excessOpexPv, cur)} excess operating cost` : ''}`],
                    ['Economic obsolescence', `${r.cost.economicPct}%`], ['Capital additions (depreciated)', money(r.cost.additionsDrc, cur)], ['Depreciated replacement cost', money(r.cost.drc, cur)]] as const)
                    .map(([l, x]) => <div key={l}><dt className='text-muted'>{l}</dt><dd className='text-ink'>{x}</dd></div>)}
            </dl>
        </Panel>}
        {r.market && <Panel title={`Market approach · ${money(r.market.indicated, cur)} · weight ${r.weights.market}%`} note='Median of the adjusted comparables (IVS 105.20–105.30)'>
            <p className='text-xs text-ink'>Adjusted: {r.market.adjusted.map((x) => money(x, cur, true)).join(' · ')} · range {money(r.market.min, cur, true)} to {money(r.market.max, cur, true)} · spread {r.market.spreadPct}%</p>
        </Panel>}
        {r.income && <Panel title={`Income approach · ${money(r.income.indicated, cur)} · weight ${r.weights.income}%`} note={`Discounted cash flow at ${r.income.rate}% over ${r.income.years} years (IVS 105.40–105.60)`}>
            <p className='text-xs text-ink'>Attributable revenue {money(r.income.revenue, cur)} a year · terminal value now {money(r.income.terminalPv, cur)}</p>
            <ol className='flex gap-1 overflow-x-auto pb-1 text-[11px]'>{r.income.flows.slice(0, 15).map((f) => <li key={f.year} className='min-w-[5.5rem] rounded border border-line p-1'><p className='text-muted'>Year {f.year}</p><p className='text-ink'>{money(f.cashFlow, cur, true)}</p><p className='text-muted'>PV {money(f.pv, cur, true)}</p></li>)}</ol>
        </Panel>}
        {r.revenueContribution !== null && <p className='text-xs text-soft'>Revenue contribution {money(r.revenueContribution, cur)} · value to revenue {r.valueToRevenue ?? '—'}×</p>}
        {r.warnings.length > 0 && <div className='space-y-1'>{r.warnings.map((w, i) => <p key={i} className='flex items-start gap-1 text-xs text-amber-700'><AlertTriangle aria-hidden className='mt-0.5 h-3.5 w-3.5 shrink-0' />{w}</p>)}</div>}
    </div>;
}

function ValuationDetail({ rec, v, refData }: { rec: RecordView; v: CareView; refData: CareReference }) {
    const calc = rec.data.calc as ValuationResult | undefined;
    const review = rec.data.review as { byName: string; at: string; findings: string; override?: boolean } | undefined;
    return <div className='space-y-3'>
        {rec.data.basedOn ? <p className='text-xs text-soft'>Started from {String(rec.data.basedOn)}.</p> : null}
        {calc && <ValuationResultPanel r={calc} cur={v.currency} />}
        {review && <Panel title='Valuation review' note={`${review.byName} · ${fmtDate(review.at)}`}><p className={`whitespace-pre-line text-sm text-ink ${review.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>{review.findings}</p></Panel>}
        <p className='text-[11px] text-muted'>{labelOf(refData.lists.astValuationPurposes, String(rec.data.purpose))} · {labelOf(refData.lists.astValueBases, String(rec.data.basis))} · {labelOf(refData.lists.astValuePremises, String(rec.data.premise))}</p>
    </div>;
}

function NewValuation({ v, refData, onDone, onCancel }: { v: CareView; refData: CareReference; onDone: () => void; onCancel: () => void }) {
    const previous = v.records.filter((r) => r.type === 'valuation' && ['approved', 'superseded'].includes(r.status)).sort((a, b) => String(b.data.valuationDate).localeCompare(String(a.data.valuationDate)))[0];
    const [start, setStart] = useState<'previous' | 'blank'>(previous ? 'previous' : 'blank');
    const open = v.records.find((r) => r.type === 'valuation' && SPEC.valuation.open.includes(r.status));
    if (open) return <Alert tone='info'>{open.code} is still open ({SPEC.valuation.statuses[open.status]?.[0]}). Finish or cancel it before starting a new valuation.</Alert>;
    return <div className='space-y-3'>
        {previous && <Segmented<'previous' | 'blank'> label='Start from' value={start} onChange={setStart} options={[{ value: 'previous', label: `From ${previous.code}` }, { value: 'blank', label: 'Blank' }]} />}
        {previous && start === 'previous' && <p className='text-xs text-soft'>Starts from {previous.code} of {fmtDate(String(previous.data.valuationDate))} ({money(Number((previous.data.calc as Record<string, number>)?.concluded ?? 0), v.currency)}): its approaches, inputs and assumptions are copied; update them to today. The valuer declaration must be given again.</p>}
        <ValuationForm key={start} v={v} refData={refData} from={start === 'previous' ? previous : undefined} onCancel={onCancel} onDone={onDone} />
    </div>;
}

type Comp = { description: string; source: string; date: string; price: string; ageAdjPct: string; conditionAdjPct: string; capacityAdjPct: string; marketAdjPct: string };
const blankComp = (): Comp => ({ description: '', source: '', date: '', price: '', ageAdjPct: '', conditionAdjPct: '', capacityAdjPct: '', marketAdjPct: '' });
type Inputs = { cost: Record<string, unknown>; market: { use: boolean; comps: Comp[] }; income: Record<string, unknown>; weights: Record<string, unknown>; costsToSellPct: unknown };

function ValuationForm({ v, refData, rec, from, onDone, onCancel }: { v: CareView; refData: CareReference; rec?: RecordView; from?: RecordView; onDone: (code: string) => void; onCancel: () => void }) {
    const spec = SPEC.valuation, ctx = v.value!.newValuationContext;
    const src = rec ?? from;
    const [vals, setVals] = useState<Record<string, unknown>>(() => Object.fromEntries(spec.fields.map((f) => {
        let x = src ? src.data[f.key] : f.dflt;
        if (from && f.key === 'valuationDate') x = new Date().toISOString().slice(0, 10);
        if (from && (f.key === 'independence' || f.key === 'inspectionDate')) x = f.kind === 'bool' ? false : '';
        return [f.key, x ?? (f.kind === 'bool' ? false : '')];
    })));
    const prior = (src?.data.inputs ?? {}) as Inputs;
    const [inp, setInp] = useState<Inputs>(() => ({
        cost: { use: true, rcnMethod: 'index', physicalMethod: v.condition ? 'condition' : 'age_life', functionalMethod: 'pct', economicMethod: 'pct', functionalPct: 0, economicPct: 0, onCostPct: 0, includeAdditions: true, effectiveAge: ctx.age || '', totalLife: ctx.usefulLife || '', ...prior.cost },
        market: { use: !!prior.market?.use, comps: (prior.market?.comps ?? []).map((c) => Object.fromEntries(Object.entries(c).map(([k, x]) => [k, String(x ?? '')])) as Comp) },
        income: { use: false, revenueSource: ctx.revenueContribution ? 'ledger' : 'entered', marginPct: '', annualMaintenance: ctx.avgMaintenance ?? '', otherCosts: 0, growthPct: 0, discountRatePct: v.settings.discountRatePct, years: Math.max(1, Math.round(ctx.remainingLife)) || '', terminalValue: 0, ...prior.income },
        weights: { cost: 100, market: 0, income: 0, ...prior.weights }, costsToSellPct: prior.costsToSellPct ?? v.settings.costsToSellPct,
    }));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const setC = (k: string, x: unknown) => setInp((p) => ({ ...p, cost: { ...p.cost, [k]: x } }));
    const setI = (k: string, x: unknown) => setInp((p) => ({ ...p, income: { ...p.income, [k]: x } }));
    const setW = (k: string, x: unknown) => setInp((p) => ({ ...p, weights: { ...p.weights, [k]: x } }));
    const setComp = (i: number, k: keyof Comp, x: string) => setInp((p) => ({ ...p, market: { ...p.market, comps: p.market.comps.map((c, j) => (j === i ? { ...c, [k]: x } : c)) } }));
    const preview = useMemo(() => {
        try { return { r: valuationCalc(cleanValuationInputs(inp), { ...ctx, valuationDate: String(vals.valuationDate || ctx.valuationDate) }), err: '' }; }
        catch (e) { return { r: null, err: e instanceof Error ? e.message : 'Check the inputs.' }; }
    }, [inp, ctx, vals.valuationDate]);
    const cur = v.currency, c = inp.cost, i = inp.income;
    const num = (id: string, label: string, value: unknown, on: (x: string) => void, hint?: string) => <Field id={id} label={label} type='number' inputMode='decimal' value={String(value ?? '')} hint={hint} onChange={(e) => on(e.target.value)} />;
    const save = async () => {
        setError('');
        const miss = missingOf(spec.fields, vals);
        if (miss.length) return setError(`Still needed: ${miss.join(', ')}.`);
        if (preview.err) return setError(preview.err);
        setBusy(true);
        try {
            const r = await careCall<{ code: string }>('save', { tag: v.asset.tag, type: 'valuation', code: rec?.code ?? '', basedOn: from?.code ?? '', data: numberize(spec.fields, vals), inputs: inp });
            onDone(r.code);
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title={rec ? `Edit ${rec.code}` : 'New valuation'} note={spec.standard}>
            {spec.fields.map((f) => <FieldInput key={f.key} id={`val-${f.key}`} f={f} value={vals[f.key]} refData={refData} onChange={(x) => setVals((p) => ({ ...p, [f.key]: x }))} />)}
        </Panel>
        <Panel title='Cost approach (depreciated replacement cost)' note={`Original cost ${money(ctx.originalCost, cur)} · age ${ctx.age} y · useful life ${ctx.usefulLife} y${ctx.conditionGrade ? ` · condition grade ${ctx.conditionGrade}` : ''}`}
            action={<label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' checked={c.use === true} onChange={(e) => setC('use', e.target.checked)} />Use</label>}>
            {c.use === true && <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
                <SelectField id='val-rcn' label='Replacement cost new from' value={String(c.rcnMethod)} onChange={(e) => setC('rcnMethod', e.target.value)}>
                    <option value='index'>Original cost indexed to today (trending)</option><option value='quote'>Quotation for a modern equivalent asset</option><option value='unit'>Cost per unit of capacity</option></SelectField>
                {c.rcnMethod === 'index' && <>{num('val-bi', 'Cost index at acquisition', c.baseIndex, (x) => setC('baseIndex', x), 'For example the producer price index for the equipment type.')}{num('val-ci', 'Cost index today', c.currentIndex, (x) => setC('currentIndex', x))}</>}
                {c.rcnMethod === 'quote' && num('val-q', `Quotation (${cur})`, c.quote, (x) => setC('quote', x))}
                {c.rcnMethod === 'unit' && <>{num('val-uc', `Cost per unit (${cur})`, c.unitCost, (x) => setC('unitCost', x))}{num('val-un', 'Units of capacity', c.units, (x) => setC('units', x))}</>}
                {num('val-oc', 'Installation, freight and commissioning %', c.onCostPct, (x) => setC('onCostPct', x))}
                <SelectField id='val-phys' label='Physical deterioration' value={String(c.physicalMethod)} onChange={(e) => setC('physicalMethod', e.target.value)}>
                    <option value='age_life'>Age-life (effective age ÷ total life)</option><option value='condition'>From the approved condition grade</option><option value='observed'>Observed by the valuer</option></SelectField>
                {c.physicalMethod === 'age_life' && <>{num('val-ea', 'Effective age (years)', c.effectiveAge, (x) => setC('effectiveAge', x), 'Lower than the actual age after refurbishment.')}{num('val-tl', 'Total economic life (years)', c.totalLife, (x) => setC('totalLife', x))}</>}
                {c.physicalMethod === 'observed' && num('val-op', 'Observed deterioration %', c.observedPct, (x) => setC('observedPct', x))}
                {c.physicalMethod === 'condition' && <p className='text-xs text-soft sm:col-span-2'>Grade {ctx.conditionGrade ?? '—'} → {ctx.conditionGrade ? v.settings.conditionCurve[ctx.conditionGrade - 1] : '—'}% (settings curve).</p>}
                <SelectField id='val-func' label='Functional obsolescence' value={String(c.functionalMethod)} onChange={(e) => setC('functionalMethod', e.target.value)}>
                    <option value='pct'>Percentage (technology, design, over-capacity)</option><option value='excess_opex'>Excess operating cost a year, capitalised</option></SelectField>
                {c.functionalMethod === 'pct' ? num('val-fp', 'Functional obsolescence %', c.functionalPct, (x) => setC('functionalPct', x)) : num('val-eo', `Excess operating cost a year (${cur})`, c.excessOpex, (x) => setC('excessOpex', x))}
                <SelectField id='val-econ' label='Economic (external) obsolescence' value={String(c.economicMethod)} onChange={(e) => setC('economicMethod', e.target.value)}>
                    <option value='pct'>Percentage (market, regulation, input costs)</option><option value='utilisation'>From under-use of capacity</option></SelectField>
                {c.economicMethod === 'pct' ? num('val-ep', 'Economic obsolescence %', c.economicPct, (x) => setC('economicPct', x)) : num('val-ut', 'Utilisation of design capacity %', c.utilisationPct, (x) => setC('utilisationPct', x), `Inutility = 1 − utilisation^${v.settings.scaleFactor}`)}
                <label className='flex min-h-11 items-center gap-2 text-sm text-ink sm:col-span-2'><input type='checkbox' checked={c.includeAdditions !== false} onChange={(e) => setC('includeAdditions', e.target.checked)} />Add the depreciated value of capital additions ({ctx.additions.length})</label>
            </div>}
        </Panel>
        <Panel title='Market approach (comparable sales)' note='At least two comparables; adjust each for age, condition, capacity and market or time.'
            action={<label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' checked={inp.market.use} onChange={(e) => setInp((p) => ({ ...p, market: { ...p.market, use: e.target.checked, comps: p.market.comps.length ? p.market.comps : [blankComp(), blankComp()] } }))} />Use</label>}>
            {inp.market.use && <div className='space-y-2'>
                {inp.market.comps.map((cp, k) => <div key={k} className='space-y-2 rounded-lg border border-line p-2'>
                    <div className='flex items-center justify-between'><p className='text-xs font-semibold text-ink'>Comparable {k + 1}</p>
                        <button type='button' aria-label={`Remove comparable ${k + 1}`} onClick={() => setInp((p) => ({ ...p, market: { ...p.market, comps: p.market.comps.filter((_, j) => j !== k) } }))} className='flex h-11 w-11 items-center justify-center text-danger'><Trash2 className='h-4 w-4' /></button></div>
                    <Field id={`cmp-d-${k}`} label='Asset (make, model, year, condition)' value={cp.description} onChange={(e) => setComp(k, 'description', e.target.value)} />
                    <div className='grid grid-cols-2 gap-2'>
                        <Field id={`cmp-s-${k}`} label='Source' value={cp.source} onChange={(e) => setComp(k, 'source', e.target.value)} />
                        <Field id={`cmp-t-${k}`} label='Date' type='date' value={cp.date} onChange={(e) => setComp(k, 'date', e.target.value)} />
                        {num(`cmp-p-${k}`, `Price (${cur})`, cp.price, (x) => setComp(k, 'price', x))}
                        {num(`cmp-a-${k}`, 'Age adj. %', cp.ageAdjPct, (x) => setComp(k, 'ageAdjPct', x))}
                        {num(`cmp-c-${k}`, 'Condition adj. %', cp.conditionAdjPct, (x) => setComp(k, 'conditionAdjPct', x))}
                        {num(`cmp-k-${k}`, 'Capacity adj. %', cp.capacityAdjPct, (x) => setComp(k, 'capacityAdjPct', x))}
                        {num(`cmp-m-${k}`, 'Market or time adj. %', cp.marketAdjPct, (x) => setComp(k, 'marketAdjPct', x))}
                    </div>
                </div>)}
                {inp.market.comps.length < 8 && <Button variant='secondary' onClick={() => setInp((p) => ({ ...p, market: { ...p.market, comps: [...p.market.comps, blankComp()] } }))}><Plus className='h-4 w-4' />Add comparable</Button>}
            </div>}
        </Panel>
        <Panel title='Income approach (discounted cash flow)' note={ctx.revenueContribution ? `Revenue contribution from the ledger: ${money(ctx.revenueContribution, cur)} a year` : 'No ledger revenue for the cost center: enter the attributable revenue.'}
            action={<label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' checked={i.use === true} onChange={(e) => setI('use', e.target.checked)} />Use</label>}>
            {i.use === true && <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
                <SelectField id='val-rs' label='Revenue' value={String(i.revenueSource)} onChange={(e) => setI('revenueSource', e.target.value)}>
                    <option value='ledger' disabled={!ctx.revenueContribution}>Revenue contribution (ledger × criticality share)</option><option value='entered'>Entered by the valuer</option></SelectField>
                {i.revenueSource === 'entered' && num('val-ar', `Annual revenue attributable (${cur})`, i.annualRevenue, (x) => setI('annualRevenue', x))}
                {num('val-mg', 'Operating margin % (before depreciation)', i.marginPct, (x) => setI('marginPct', x))}
                {num('val-am', `Annual maintenance (${cur})`, i.annualMaintenance, (x) => setI('annualMaintenance', x), ctx.avgMaintenance !== null ? `Average of recent full years: ${money(ctx.avgMaintenance, cur)}` : undefined)}
                {num('val-oc2', `Other annual costs (${cur})`, i.otherCosts, (x) => setI('otherCosts', x))}
                {num('val-g', 'Growth % a year', i.growthPct, (x) => setI('growthPct', x))}
                {num('val-dr', 'Discount rate %', i.discountRatePct, (x) => setI('discountRatePct', x))}
                {num('val-y', 'Years (remaining economic life)', i.years, (x) => setI('years', x))}
                {num('val-tv', `Value at the end (${cur})`, i.terminalValue, (x) => setI('terminalValue', x))}
            </div>}
        </Panel>
        <Panel title='Reconciliation' note='Weights of the approaches used must add up to 100%.'>
            <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
                {num('w-c', 'Cost %', inp.weights.cost, (x) => setW('cost', x))}{num('w-m', 'Market %', inp.weights.market, (x) => setW('market', x))}
                {num('w-i', 'Income %', inp.weights.income, (x) => setW('income', x))}{num('w-cts', 'Costs to sell %', inp.costsToSellPct, (x) => setInp((p) => ({ ...p, costsToSellPct: x })))}
            </div>
        </Panel>
        <Panel title='Result (preview)' note='Recomputed by the server on save, on review and at approval.'>
            {preview.r ? <ValuationResultPanel r={preview.r} cur={cur} /> : <Alert tone='warn'>{preview.err}</Alert>}
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} testOverride={rec ? rec.editOverride : !v.rights.value} onClick={save}>Save draft</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}
