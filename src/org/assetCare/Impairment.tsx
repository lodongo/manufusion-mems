import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleHelp, TrendingDown, TrendingUp } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button } from '../../admin/kit';
import { Panel, fmtDate, money } from '../astPlanning/common';
import { Tile } from '../prj/Dashboards';
import { SPEC } from '../../../backend/astCareSpec';
import { cleanImpairmentInputs, impairmentCalc, type Verdict } from '../../../backend/astCareModel';
import { FieldInput, RecordRegister, missingOf, numberize } from './Records';
import { careCall, type CareReference, type CareView, type RecordView } from './types';

// IAS 36 impairment on the asset: indicators with the evidence found in the records, fair value less costs of
// disposal, value in use, the cash-generating unit, the verdict and its sensitivity. Independent technical review, then
// the chart of authority on the loss (or on the confirmation that there is none).

type Calc = ReturnType<typeof impairmentCalc>;
const VERDICT: Record<Verdict, { tone: string; Icon: typeof CheckCircle2; title: string }> = {
    no_indicator: { tone: 'border-line', Icon: CheckCircle2, title: 'No indication of impairment' },
    not_impaired: { tone: 'border-brand', Icon: CheckCircle2, title: 'Not impaired' },
    impaired: { tone: 'border-danger', Icon: TrendingDown, title: 'Impaired' },
    reversal: { tone: 'border-amber-500', Icon: TrendingUp, title: 'Reversal of an earlier impairment' },
    insufficient: { tone: 'border-amber-500', Icon: CircleHelp, title: 'Cannot conclude' },
};

export function VerdictPanel({ c, cur }: { c: Calc; cur: string }) {
    const meta = VERDICT[c.verdict];
    return <div className='space-y-3'>
        <section className={`rounded-xl border-2 ${meta.tone} bg-panel p-3`} aria-label='Verdict'>
            <p className='flex items-center gap-2 text-base font-bold text-ink'><meta.Icon aria-hidden className='h-5 w-5' />{meta.title}</p>
            <p className='mt-1 text-sm text-soft'>{c.verdictText}</p>
            {c.indicatorsPresent.length > 0 && <p className='mt-1 text-xs text-muted'>Indicators present: {c.indicatorsPresent.join(', ')}</p>}
        </section>
        {c.testRequired && <div className='grid grid-cols-2 gap-2 md:grid-cols-4'>
            <Tile label={c.cgu ? 'Carrying amount of the unit' : 'Carrying amount'} value={money(c.cgu ? c.cgu.carrying : c.carrying, cur, true)} />
            <Tile label='Recoverable amount' value={c.cgu ? money(c.cgu.recoverable, cur, true) : c.recoverable === null ? '—' : money(c.recoverable, cur, true)} sub={c.basis} />
            <Tile label='Headroom' value={c.headroomPct === null ? '—' : `${c.headroomPct}%`} sub={c.headroom === null ? undefined : money(c.headroom, cur, true)} rating={c.headroom === null ? 'na' : c.headroom >= 0 ? 'good' : 'bad'} />
            <Tile label={c.verdict === 'reversal' ? 'Reversal' : 'Impairment loss'} value={money(c.verdict === 'reversal' ? c.reversal : c.loss, cur, true)} rating={c.loss > 0 ? 'bad' : c.reversal > 0 ? 'warn' : 'good'} />
        </div>}
        {c.testRequired && <dl className='grid grid-cols-2 gap-2 text-xs sm:grid-cols-3'>
            <div><dt className='text-muted'>Fair value less costs of disposal</dt><dd className='text-ink'>{c.fvlcd === null ? 'Not measured' : money(c.fvlcd, cur)}</dd></div>
            <div><dt className='text-muted'>Value in use</dt><dd className='text-ink'>{c.viu ? `${money(c.viu.pv, cur)} at ${c.viu.rate}% over ${c.viu.years} y` : 'Not measured'}</dd></div>
            {c.cgu && <div><dt className='text-muted'>Unit loss allocated</dt><dd className='text-ink'>{money(c.cgu.loss, cur)} × {c.cgu.share}% → {money(c.cgu.allocated, cur)} (floor {money(c.cgu.floor, cur)})</dd></div>}
        </dl>}
        {c.sensitivity && <Panel title='Sensitivity (IAS 36.134(f))'>
            <dl className='grid grid-cols-2 gap-2 text-xs sm:grid-cols-4'>
                <div><dt className='text-muted'>Rate +1 point</dt><dd className='text-ink'>{money(c.sensitivity.ratePlus1, cur)}</dd></div>
                <div><dt className='text-muted'>Cash flows −10%</dt><dd className='text-ink'>{money(c.sensitivity.cashMinus10, cur)}</dd></div>
                <div><dt className='text-muted'>Both</dt><dd className='text-ink'>{money(c.sensitivity.both, cur)}</dd></div>
                <div><dt className='text-muted'>Break-even discount rate</dt><dd className='text-ink'>{c.sensitivity.breakevenRate === null ? '—' : `${c.sensitivity.breakevenRate}%`}</dd></div>
            </dl>
        </Panel>}
        {c.viu && <ol className='flex gap-1 overflow-x-auto pb-1 text-[11px]' aria-label='Value-in-use cash flows'>{c.viu.flows.slice(0, 20).map((f) => <li key={f.year} className={`min-w-[5.5rem] rounded border p-1 ${f.extrapolated ? 'border-dashed border-line' : 'border-line'}`}>
            <p className='text-muted'>Year {f.year}{f.extrapolated ? ' (extrap.)' : ''}</p><p className='text-ink'>{money(f.cashFlow, cur, true)}</p><p className='text-muted'>PV {money(f.pv, cur, true)}</p></li>)}</ol>}
    </div>;
}

export default function ImpairmentSection({ v, refData, reload }: { v: CareView; refData: CareReference; reload: () => void }) {
    if (!v.value) return <Alert tone='info'>Impairment tests are shown to holders of AST.value.view at this asset's location.</Alert>;
    const val = v.value, last = val.impairment;
    return <div className='space-y-3'>
        <Panel title={last ? `Latest verdict: ${last.text}` : 'No impairment assessment yet'} note={last ? `${last.code} · ${fmtDate(last.date)}` : 'Assess the indicators at least once a year (IAS 36.9).'}>
            <p className='text-xs text-soft'>Carrying amount {val.book ? money(val.book.carrying, v.currency) : '—'}{val.valuation ? ` · fair value ${money(val.valuation.concluded, v.currency)} (${val.valuation.code})` : ''}{val.cgu.carrying ? ` · cost center (cash-generating unit) ${money(val.cgu.carrying, v.currency)}, this asset ${val.cgu.share}%` : ''}</p>
            {val.evidence.length > 0 && <ul className='space-y-1'>{val.evidence.map((e) => <li key={e.code} className='flex items-start gap-1 text-xs text-amber-700'><AlertTriangle aria-hidden className='mt-0.5 h-3.5 w-3.5 shrink-0' />{e.code}: {e.text}</li>)}</ul>}
        </Panel>
        <RecordRegister type='impairment' v={v} refData={refData} reload={reload}
            detailExtra={(r) => (r.data.calc ? <VerdictPanel c={r.data.calc as Calc} cur={v.currency} /> : null)}
            formFor={(rec, back, open) => <ImpairmentForm v={v} refData={refData} rec={rec} onCancel={back} onDone={open} />} />
    </div>;
}

type Inputs = { indicators: Record<string, { present: boolean | null; note: string }>; fairValue: Record<string, unknown>; viu: { use: boolean; flows: string[]; growthPct: string; years: string; discountRatePct: string; terminalValue: string }; cgu: { carrying: string } };

function ImpairmentForm({ v, refData, rec, onDone, onCancel }: { v: CareView; refData: CareReference; rec?: RecordView; onDone: (code: string) => void; onCancel: () => void }) {
    const spec = SPEC.impairment, val = v.value!, ctx0 = val.newImpairmentContext;
    const indicators = (refData.lists.astImpairmentIndicators ?? []).filter((x) => x.selectable);
    const [vals, setVals] = useState<Record<string, unknown>>(() => Object.fromEntries(spec.fields.map((f) => [f.key, rec ? rec.data[f.key] : f.key === 'assessmentDate' ? new Date().toISOString().slice(0, 10) : f.dflt ?? ''])));
    const prior = (rec?.data.inputs ?? {}) as Record<string, Record<string, unknown>>;
    const evidence = new Map(val.evidence.map((e) => [e.code, e.text]));
    const [inp, setInp] = useState<Inputs>(() => ({
        indicators: Object.fromEntries(indicators.map((x) => { const p = (prior.indicators ?? {})[x.code] as { present?: boolean; note?: string } | undefined; return [x.code, { present: p ? !!p.present : evidence.has(x.code) ? true : null, note: p?.note ?? evidence.get(x.code) ?? '' }]; })),
        fairValue: { source: val.valuation ? 'valuation' : 'none', amount: '', costsOfDisposal: '', note: '', ...(prior.fairValue ?? {}) },
        viu: { use: false, flows: ['', '', '', '', ''], growthPct: '0', years: String(Math.max(1, Math.round(ctx0.remainingLife)) || ''), discountRatePct: String(v.settings.discountRatePct), terminalValue: '0', ...((prior.viu ?? {}) as object),
            ...(Array.isArray(prior.viu?.flows) ? { flows: [...(prior.viu!.flows as number[]).map(String), '', '', '', '', ''].slice(0, 5) } : {}) } as Inputs['viu'],
        cgu: { carrying: prior.cgu?.carrying ? String(prior.cgu.carrying) : '' },
    }));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const codes = indicators.map((x) => x.code);
    const payload = () => ({
        indicators: Object.fromEntries(Object.entries(inp.indicators).map(([k, x]) => [k, { present: x.present, note: x.note }])),
        fairValue: inp.fairValue, viu: { ...inp.viu, flows: inp.viu.flows.filter((x) => x !== '').map(Number) }, cgu: { carrying: inp.cgu.carrying === '' ? null : Number(inp.cgu.carrying) },
    });
    const preview = useMemo(() => {
        try { return { c: impairmentCalc(cleanImpairmentInputs(payload(), codes), { ...ctx0, trigger: String(vals.trigger || 'annual'), unit: vals.unit === 'cgu' ? 'cgu' : 'asset', settings: v.settings }), err: '' }; }
        catch (e) { return { c: null, err: e instanceof Error ? e.message : 'Check the inputs.' }; }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [inp, vals.trigger, vals.unit]);
    const setInd = (code: string, k: 'present' | 'note', x: unknown) => setInp((p) => ({ ...p, indicators: { ...p.indicators, [code]: { ...p.indicators[code], [k]: x } } }));
    const setFv = (k: string, x: unknown) => setInp((p) => ({ ...p, fairValue: { ...p.fairValue, [k]: x } }));
    const setViu = (k: keyof Inputs['viu'], x: unknown) => setInp((p) => ({ ...p, viu: { ...p.viu, [k]: x } }));
    const cur = v.currency;
    const save = async () => {
        setError('');
        const miss = missingOf(spec.fields, vals);
        if (miss.length) return setError(`Still needed: ${miss.join(', ')}.`);
        if (preview.err) return setError(preview.err);
        setBusy(true);
        try {
            const r = await careCall<{ code: string }>('save', { tag: v.asset.tag, type: 'impairment', code: rec?.code ?? '', data: numberize(spec.fields, vals), inputs: payload() });
            onDone(r.code);
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title={rec ? `Edit ${rec.code}` : 'New impairment assessment'} note={spec.standard}>
            {spec.fields.filter((f) => f.key !== 'conclusion').map((f) => <FieldInput key={f.key} id={`imp-${f.key}`} f={f} value={vals[f.key]} refData={refData} onChange={(x) => setVals((p) => ({ ...p, [f.key]: x }))} />)}
        </Panel>
        <Panel title='Indicators (IAS 36.12)' note='Answer every indicator. Evidence found in the records is pre-filled; you decide.'>
            <ul className='space-y-2'>{indicators.map((x) => { const st = inp.indicators[x.code]; return <li key={x.code} className='space-y-1 rounded-lg border border-line p-2'>
                <p className='text-sm text-ink'>{x.label} <span className='text-[11px] text-muted'>{x.category} · {x.description}</span></p>
                {evidence.has(x.code) && <p className='text-xs text-amber-700'>Records: {evidence.get(x.code)}</p>}
                <div role='radiogroup' aria-label={x.label} className='flex gap-2'>
                    {([[true, 'Yes, present'], [false, 'No']] as const).map(([b, l]) => <button key={l} type='button' role='radio' aria-checked={st?.present === b} onClick={() => setInd(x.code, 'present', b)}
                        className={`min-h-11 rounded-lg border px-3 text-sm ${st?.present === b ? (b ? 'border-danger font-semibold text-danger' : 'border-brand font-semibold text-brand') : 'border-line text-ink'}`}>{l}</button>)}
                </div>
                {st?.present === true && <Field id={`ind-${x.code}`} label='Evidence' value={st.note} onChange={(e) => setInd(x.code, 'note', e.target.value)} />}
            </li>; })}</ul>
        </Panel>
        <Panel title='Fair value less costs of disposal (IAS 36.28)'>
            <SelectField id='imp-fvs' label='Fair value from' value={String(inp.fairValue.source)} onChange={(e) => setFv('source', e.target.value)}>
                <option value='valuation' disabled={!val.valuation}>{val.valuation ? `Current valuation ${val.valuation.code}: ${money(val.valuation.concluded, cur)}` : 'No approved valuation'}</option>
                <option value='manual'>Entered with its source (bid, quote, market evidence)</option><option value='none'>Cannot be measured reliably</option></SelectField>
            {inp.fairValue.source === 'manual' && <Field id='imp-fva' label={`Fair value (${cur})`} type='number' inputMode='decimal' value={String(inp.fairValue.amount ?? '')} onChange={(e) => setFv('amount', e.target.value)} />}
            {inp.fairValue.source !== 'none' && <Field id='imp-cod' label={`Costs of disposal (${cur}, optional)`} type='number' inputMode='decimal' value={String(inp.fairValue.costsOfDisposal ?? '')} hint={`Blank: ${v.settings.costsToSellPct}% or the valuation's own costs to sell.`} onChange={(e) => setFv('costsOfDisposal', e.target.value)} />}
            {inp.fairValue.source === 'manual' && <Field id='imp-fvn' label='Source of the fair value' value={String(inp.fairValue.note ?? '')} onChange={(e) => setFv('note', e.target.value)} />}
        </Panel>
        <Panel title='Value in use (IAS 36.30–57)' note='Net pre-tax cash flows of the asset in its current condition: no enhancements, restructuring, financing or tax. At most five explicit years, then a steady or declining rate.'
            action={<label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' checked={inp.viu.use} onChange={(e) => setViu('use', e.target.checked)} />Use</label>}>
            {inp.viu.use && <div className='space-y-2'>
                <div className='grid grid-cols-2 gap-2 sm:grid-cols-5'>{inp.viu.flows.map((x, k) => <Field key={k} id={`imp-cf-${k}`} label={`Year ${k + 1} (${cur})`} type='number' inputMode='decimal' value={x} onChange={(e) => setViu('flows', inp.viu.flows.map((y, j) => (j === k ? e.target.value : y)))} />)}</div>
                <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
                    <Field id='imp-g' label='Growth after year 5 %' type='number' inputMode='decimal' value={inp.viu.growthPct} onChange={(e) => setViu('growthPct', e.target.value)} />
                    <Field id='imp-y' label='Years (remaining life)' type='number' inputMode='decimal' value={inp.viu.years} onChange={(e) => setViu('years', e.target.value)} />
                    <Field id='imp-r' label='Pre-tax discount rate %' type='number' inputMode='decimal' value={inp.viu.discountRatePct} onChange={(e) => setViu('discountRatePct', e.target.value)} />
                    <Field id='imp-t' label={`Disposal value at the end (${cur})`} type='number' inputMode='decimal' value={inp.viu.terminalValue} onChange={(e) => setViu('terminalValue', e.target.value)} />
                </div>
            </div>}
        </Panel>
        {vals.unit === 'cgu' && <Panel title='Cash-generating unit (the cost center)' note={`Carrying amounts of its assets: ${ctx0.cguCarrying === null ? 'not available' : money(ctx0.cguCarrying, cur)} · this asset ${ctx0.assetShare ?? '—'}%. Value in use above is for the whole unit.`}>
            <Field id='imp-cgu' label={`Carrying amount of the unit (${cur}, optional override)`} type='number' inputMode='decimal' value={inp.cgu.carrying} onChange={(e) => setInp((p) => ({ ...p, cgu: { carrying: e.target.value } }))} />
        </Panel>}
        <Panel title='Verdict (preview)' note='Recomputed by the server on save, at review and at approval.'>
            {preview.c ? <VerdictPanel c={preview.c} cur={cur} /> : <Alert tone='warn'>{preview.err}</Alert>}
        </Panel>
        <Panel title='Conclusion'>
            <FieldInput f={spec.fields.find((f) => f.key === 'conclusion')!} id='imp-conclusion' value={vals.conclusion} refData={refData} onChange={(x) => setVals((p) => ({ ...p, conclusion: x }))} />
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} testOverride={rec ? rec.editOverride : !v.rights.value} onClick={save}>Save draft</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}
