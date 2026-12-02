import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button, TextArea } from '../../admin/kit';
import { Panel, money } from '../astPlanning/common';
import { projectCall, usable, type Option, type Project, type Reference, type Review } from './types';

// Technical review. Sections, feasibility outcomes, estimate classes and option types are MEMS metadata.

function analyse(o: Option, ratePct: number) {
    const r = ratePct / 100;
    let pvOpex = 0, pvBen = 0;
    for (let t = 1; t <= o.lifeYears; t++) { pvOpex += o.annualOpex / (1 + r) ** t; pvBen += o.annualBenefit / (1 + r) ** t; }
    const pvRes = o.residualValue / (1 + r) ** o.lifeYears;
    const lcc = o.capex + pvOpex - pvRes;
    const ann = r === 0 ? 1 / o.lifeYears : r / (1 - (1 + r) ** -o.lifeYears);
    const net = o.annualBenefit - o.annualOpex;
    return { lcc, npv: -o.capex + pvBen - pvOpex + pvRes, eac: lcc * ann, payback: o.capex > 0 && net > 0 ? o.capex / net : null };
}

export default function ReviewForm({ refData, project, onDone, onCancel }: { refData: Reference; project: Project; onDone: () => void; onCancel: () => void }) {
    const L = refData.lists;
    const base = usable(L.projectOptionTypes).find((x) => x.category === 'base')?.code ?? '';
    const other = usable(L.projectOptionTypes).find((x) => x.category !== 'base');
    const blank = (type: string, label: string, capex = 0): Option => ({ type, label, capex, annualOpex: 0, annualBenefit: 0, lifeYears: 10, residualValue: 0, riskAfter: 9, notes: '' });
    const r0 = project.review;
    const [sections, setSections] = useState<Record<string, string>>(r0?.sections ?? {});
    const [feasibility, setFeasibility] = useState(r0?.feasibility ?? '');
    const [conditions, setConditions] = useState(r0?.conditions ?? '');
    const [options, setOptions] = useState<Option[]>(r0?.options ?? [blank(base, 'Continue as is'), blank(other?.code ?? '', project.name.slice(0, 80), project.estimate)]);
    const [recommended, setRecommended] = useState(r0?.recommended ?? '');
    const [reason, setReason] = useState(r0?.recommendationReason ?? '');
    const [estimateClass, setEstimateClass] = useState(r0?.estimateClass ?? '');
    const [contingency, setContingency] = useState(String(r0?.contingencyPct ?? 20));
    const [duration, setDuration] = useState(String(r0?.durationMonths ?? 12));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const rate = refData.discountRatePct, cur = refData.currency;
    const codes = options.map((_, i) => `OPT-${i + 1}`);
    const rec = options[codes.indexOf(recommended)];
    const budget = rec ? rec.capex * (1 + (Number(contingency) || 0) / 100) : 0;
    const feasItem = L.projectFeasibility.find((x) => x.code === feasibility);
    const setO = (i: number, k: keyof Option, v: string | number) => setOptions((x) => x.map((o, j) => (j === i ? { ...o, [k]: v } : o)));
    const save = async () => {
        setError('');
        const short = usable(L.projectReviewSections).filter((x) => (sections[x.code] ?? '').trim().length < 10);
        if (short.length) return setError(`Write at least 10 characters for: ${short.map((x) => x.label).join(', ')}.`);
        if (!feasibility) return setError('Give the feasibility conclusion.');
        if (feasItem?.category === 'conditions' && conditions.trim().length < 10) return setError('State the conditions.');
        if (options.some((o) => !o.type)) return setError('Choose the type of every option.');
        if (!recommended) return setError('Choose the recommended option.');
        if (reason.trim().length < 30) return setError('Explain the recommendation in at least 30 characters.');
        if (!estimateClass) return setError('Choose the estimate class.');
        setBusy(true);
        try {
            const review: Review = { sections, feasibility, conditions: conditions.trim(), options, recommended, recommendationReason: reason.trim(), estimateClass, contingencyPct: Number(contingency), durationMonths: Number(duration) };
            await projectCall('save-review', { id: project.id, review });
            onDone();
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title='Technical considerations' note='Write "Not applicable" and why where a point does not apply.'>
            {usable(L.projectReviewSections).map((x) => <TextArea key={x.code} id={'rev-' + x.code} label={`${x.code} · ${x.label}`} rows={3} maxLength={3000} hint={x.description} value={sections[x.code] ?? ''} onChange={(e) => setSections((s) => ({ ...s, [x.code]: e.target.value }))} />)}
            <SelectField id='rev-feas' label='Technical feasibility' value={feasibility} onChange={(e) => setFeasibility(e.target.value)}>
                <option value=''>Choose…</option>{usable(L.projectFeasibility).map((x) => <option key={x.code} value={x.code}>{x.code} · {x.label}</option>)}
            </SelectField>
            {feasItem?.category === 'conditions' && <TextArea id='rev-cond' label='Conditions' rows={2} maxLength={1000} value={conditions} onChange={(e) => setConditions(e.target.value)} />}
            {feasItem?.category === 'blocks' && <Alert tone='warn'>This conclusion stops the budget gate.</Alert>}
        </Panel>
        {options.map((o, i) => { const a = analyse(o, rate); const isBase = o.type === base; return <Panel key={i} title={`Option ${i + 1}`}
            action={!isBase && options.length > 2 ? <button type='button' aria-label={`Remove option ${i + 1}`} onClick={() => { setOptions((x) => x.filter((_, j) => j !== i)); setRecommended(''); }} className='flex h-11 w-11 items-center justify-center text-danger'><Trash2 className='h-4 w-4' /></button> : undefined}>
            <SelectField id={`rev-type-${i}`} label='Type' value={o.type} onChange={(e) => { setO(i, 'type', e.target.value); setO(i, 'label', L.projectOptionTypes.find((t) => t.code === e.target.value)?.label ?? ''); if (e.target.value === base) setO(i, 'capex', 0); }}>
                <option value=''>Choose…</option>{usable(L.projectOptionTypes).map((t) => <option key={t.code} value={t.code}>{t.code} · {t.label}</option>)}
            </SelectField>
            <Field id={`rev-label-${i}`} label='Name' maxLength={80} value={o.label} onChange={(e) => setO(i, 'label', e.target.value)} />
            <div className='grid grid-cols-2 gap-2'>
                {!isBase && <Field id={`rev-capex-${i}`} label='Capital cost' type='number' inputMode='decimal' min={0} value={String(o.capex)} onChange={(e) => setO(i, 'capex', Number(e.target.value) || 0)} />}
                <Field id={`rev-opex-${i}`} label='Running cost a year' type='number' inputMode='decimal' min={0} value={String(o.annualOpex)} onChange={(e) => setO(i, 'annualOpex', Number(e.target.value) || 0)} />
                <Field id={`rev-ben-${i}`} label='Benefit a year' type='number' inputMode='decimal' min={0} value={String(o.annualBenefit)} onChange={(e) => setO(i, 'annualBenefit', Number(e.target.value) || 0)} />
                <Field id={`rev-life-${i}`} label='Life (years)' type='number' inputMode='numeric' min={1} max={60} value={String(o.lifeYears)} onChange={(e) => setO(i, 'lifeYears', Math.max(1, Math.round(Number(e.target.value) || 1)))} />
                <Field id={`rev-res-${i}`} label='Residual value' type='number' inputMode='decimal' min={0} value={String(o.residualValue)} onChange={(e) => setO(i, 'residualValue', Number(e.target.value) || 0)} />
                <Field id={`rev-risk-${i}`} label='Risk after (1–25)' type='number' inputMode='numeric' min={1} max={25} value={String(o.riskAfter)} onChange={(e) => setO(i, 'riskAfter', Math.min(25, Math.max(1, Math.round(Number(e.target.value) || 1))))} />
            </div>
            <p className='text-xs text-ink'>Whole-life cost {money(a.lcc, cur)} · NPV {money(a.npv, cur)} · per year {money(a.eac, cur)} · payback {a.payback === null ? '—' : `${a.payback.toFixed(1)} years`}</p>
        </Panel>; })}
        {options.length < 6 && <Button variant='secondary' onClick={() => setOptions((x) => [...x, blank('', '')])}><Plus className='h-4 w-4' />Add option</Button>}
        <Panel title='Recommendation and budget' note={`Discount rate ${rate}% (Asset Strategy & Planning setup).`}>
            <SelectField id='rev-rec' label='Recommended option' value={recommended} onChange={(e) => setRecommended(e.target.value)}>
                <option value=''>Choose…</option>{options.map((o, i) => <option key={i} value={codes[i]}>Option {i + 1} · {o.label}</option>)}
            </SelectField>
            <TextArea id='rev-why' label='Why this option' rows={4} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
            <SelectField id='rev-class' label='Estimate class' value={estimateClass} onChange={(e) => setEstimateClass(e.target.value)} hint={L.projectEstimateClasses.find((c) => c.code === estimateClass)?.description}>
                <option value=''>Choose…</option>{usable(L.projectEstimateClasses).map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}
            </SelectField>
            <div className='grid grid-cols-2 gap-2'>
                <Field id='rev-cont' label='Contingency %' type='number' inputMode='decimal' min={0} max={100} value={contingency} onChange={(e) => setContingency(e.target.value)} />
                <Field id='rev-dur' label='Duration (months)' type='number' inputMode='numeric' min={1} max={120} value={duration} onChange={(e) => setDuration(e.target.value)} />
            </div>
            <p className='text-sm text-ink'>Budget to approve: <b>{money(budget, cur)}</b>{rec ? ` (${money(rec.capex, cur)} + ${contingency}% contingency)` : ''}</p>
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={save}>Save technical review</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}
