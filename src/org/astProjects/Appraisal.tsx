import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button, TextArea } from '../../admin/kit';
import { Panel, money } from '../astPlanning/common';
import { projectCall, usable, type Option, type Project, type Reference } from './types';

// Appraisal: idea screening, technical assessment, cost estimate and cost-benefit analysis, business case and delivery
// route. Every list (criteria, sections, feasibility, estimate classes, option types, cost categories, routes) is metadata.

type Props = { refData: Reference; project: Project; onDone: () => void; onCancel: () => void };
const Actions = ({ busy, save, onCancel, label }: { busy: boolean; save: () => void; onCancel: () => void; label: string }) =>
    <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={save}>{label}</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>;
async function run(setBusy: (b: boolean) => void, setError: (e: string) => void, fn: () => Promise<unknown>, onDone: () => void) {
    setError(''); setBusy(true);
    try { await fn(); onDone(); } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
}

export function ScreeningForm({ refData, project, onDone, onCancel }: Props) {
    const crit = usable(refData.lists.projectScreeningCriteria);
    const s0 = project.screening;
    const [scores, setScores] = useState<Record<string, string>>(() => Object.fromEntries(crit.map((c) => [c.code, s0 ? String(s0.scores[c.code] ?? '') : ''])));
    const [rec, setRec] = useState<string>(s0?.recommendation ?? '');
    const [comments, setComments] = useState(s0?.comments ?? '');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const total = crit.length ? Math.round(crit.reduce((a, c) => a + (Number(scores[c.code]) || 0), 0) / (crit.length * 5) * 1000) / 10 : 0;
    return <div className='space-y-3'>
        <Panel title='Idea screening' note='Score each criterion 1 (weak) to 5 (strong). Someone other than the proposer screens.'>
            {crit.map((c) => <SelectField key={c.code} id={`scr-${c.code}`} label={`${c.code} · ${c.label}`} hint={c.description} value={scores[c.code]} onChange={(e) => setScores({ ...scores, [c.code]: e.target.value })}>
                <option value=''>Choose…</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</SelectField>)}
            <p className='text-sm text-ink'>Screening score: <b>{total}%</b></p>
            <SelectField id='scr-rec' label='Recommendation' value={rec} onChange={(e) => setRec(e.target.value)}><option value=''>Choose…</option><option value='proceed'>Proceed to technical assessment</option><option value='park'>Park for a later cycle</option><option value='reject'>Reject</option></SelectField>
            <TextArea id='scr-c' label='Screening comments' rows={4} maxLength={2000} value={comments} onChange={(e) => setComments(e.target.value)} />
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <Actions busy={busy} label='Save screening' onCancel={onCancel} save={() => {
            if (crit.some((c) => !scores[c.code]) || !rec || comments.trim().length < 20) return setError('Score every criterion, choose the recommendation and write at least 20 characters.');
            void run(setBusy, setError, () => projectCall('save-screening', { id: project.id, screening: { scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, Number(v)])), recommendation: rec, comments: comments.trim() } }), onDone);
        }} />
    </div>;
}

export function AssessmentForm({ refData, project, onDone, onCancel }: Props) {
    const L = refData.lists, a0 = project.assessment;
    const [sections, setSections] = useState<Record<string, string>>(a0?.sections ?? {});
    const [feasibility, setFeasibility] = useState(a0?.feasibility ?? '');
    const [conditions, setConditions] = useState(a0?.conditions ?? '');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const feas = L.projectFeasibility.find((x) => x.code === feasibility);
    return <div className='space-y-3'>
        <Panel title='Technical assessment' note='Write "Not applicable" and why where a point does not apply.'>
            {usable(L.projectReviewSections).map((x) => <TextArea key={x.code} id={'as-' + x.code} label={`${x.code} · ${x.label}`} rows={3} maxLength={3000} hint={x.description} value={sections[x.code] ?? ''} onChange={(e) => setSections((s) => ({ ...s, [x.code]: e.target.value }))} />)}
            <SelectField id='as-feas' label='Technical feasibility' value={feasibility} onChange={(e) => setFeasibility(e.target.value)}><option value=''>Choose…</option>{usable(L.projectFeasibility).map((x) => <option key={x.code} value={x.code}>{x.code} · {x.label}</option>)}</SelectField>
            {feas?.category === 'conditions' && <TextArea id='as-cond' label='Conditions' rows={2} maxLength={1000} value={conditions} onChange={(e) => setConditions(e.target.value)} />}
            {feas?.category === 'blocks' && <Alert tone='warn'>This conclusion stops the investment approval.</Alert>}
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <Actions busy={busy} label='Save technical assessment' onCancel={onCancel} save={() => {
            const short = usable(L.projectReviewSections).filter((x) => (sections[x.code] ?? '').trim().length < 10);
            if (short.length) return setError(`Write at least 10 characters for: ${short.map((x) => x.label).join(', ')}.`);
            if (!feasibility) return setError('Give the feasibility conclusion.');
            void run(setBusy, setError, () => projectCall('save-assessment', { id: project.id, assessment: { sections, feasibility, conditions: conditions.trim() } }), onDone);
        }} />
    </div>;
}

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

export function EstimateForm({ refData, project, onDone, onCancel }: Props) {
    const L = refData.lists;
    const base = usable(L.projectOptionTypes).find((x) => x.category === 'base')?.code ?? '';
    const other = usable(L.projectOptionTypes).find((x) => x.category !== 'base');
    const blank = (type: string, label: string, capex = 0): Option => ({ type, label, capex, annualOpex: 0, annualBenefit: 0, lifeYears: 10, residualValue: 0, riskAfter: 9, notes: '' });
    const e0 = project.costEstimate;
    const [options, setOptions] = useState<Option[]>(e0?.options ?? [blank(base, 'Continue as is'), blank(other?.code ?? '', project.name.slice(0, 80), project.estimate)]);
    const [recommended, setRecommended] = useState(e0?.recommended ?? '');
    const [reason, setReason] = useState(e0?.recommendationReason ?? '');
    const [estimateClass, setEstimateClass] = useState(e0?.estimateClass ?? '');
    const [contingency, setContingency] = useState(String(e0?.contingencyPct ?? 20));
    const [duration, setDuration] = useState(String(e0?.durationMonths ?? 12));
    const [breakdown, setBreakdown] = useState<Array<{ category: string; amount: number }>>(e0?.breakdown ?? []);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const rate = refData.discountRatePct, cur = refData.currency;
    const codes = options.map((_, i) => `OPT-${i + 1}`);
    const rec = options[codes.indexOf(recommended)];
    const budget = rec ? rec.capex * (1 + (Number(contingency) || 0) / 100) : 0;
    const bsum = breakdown.reduce((a, x) => a + (Number(x.amount) || 0), 0);
    const setO = (i: number, k: keyof Option, v: string | number) => setOptions((x) => x.map((o, j) => (j === i ? { ...o, [k]: v } : o)));
    return <div className='space-y-3'>
        {options.map((o, i) => { const a = analyse(o, rate); const isBase = o.type === base; return <Panel key={i} title={`Option ${i + 1}`}
            action={!isBase && options.length > 2 ? <button type='button' aria-label={`Remove option ${i + 1}`} onClick={() => { setOptions((x) => x.filter((_, j) => j !== i)); setRecommended(''); }} className='flex h-11 w-11 items-center justify-center text-danger'><Trash2 className='h-4 w-4' /></button> : undefined}>
            <SelectField id={`es-type-${i}`} label='Type' value={o.type} onChange={(e) => { setO(i, 'type', e.target.value); setO(i, 'label', L.projectOptionTypes.find((t) => t.code === e.target.value)?.label ?? ''); if (e.target.value === base) setO(i, 'capex', 0); }}>
                <option value=''>Choose…</option>{usable(L.projectOptionTypes).map((t) => <option key={t.code} value={t.code}>{t.code} · {t.label}</option>)}
            </SelectField>
            <Field id={`es-label-${i}`} label='Name' maxLength={80} value={o.label} onChange={(e) => setO(i, 'label', e.target.value)} />
            <div className='grid grid-cols-2 gap-2'>
                {!isBase && <Field id={`es-capex-${i}`} label='Capital cost' type='number' inputMode='decimal' min={0} value={String(o.capex)} onChange={(e) => setO(i, 'capex', Number(e.target.value) || 0)} />}
                <Field id={`es-opex-${i}`} label='Running cost a year' type='number' inputMode='decimal' min={0} value={String(o.annualOpex)} onChange={(e) => setO(i, 'annualOpex', Number(e.target.value) || 0)} />
                <Field id={`es-ben-${i}`} label='Benefit a year' type='number' inputMode='decimal' min={0} value={String(o.annualBenefit)} onChange={(e) => setO(i, 'annualBenefit', Number(e.target.value) || 0)} />
                <Field id={`es-life-${i}`} label='Life (years)' type='number' inputMode='numeric' min={1} max={60} value={String(o.lifeYears)} onChange={(e) => setO(i, 'lifeYears', Math.max(1, Math.round(Number(e.target.value) || 1)))} />
                <Field id={`es-res-${i}`} label='Residual value' type='number' inputMode='decimal' min={0} value={String(o.residualValue)} onChange={(e) => setO(i, 'residualValue', Number(e.target.value) || 0)} />
                <Field id={`es-risk-${i}`} label='Risk after (1–25)' type='number' inputMode='numeric' min={1} max={25} value={String(o.riskAfter)} onChange={(e) => setO(i, 'riskAfter', Math.min(25, Math.max(1, Math.round(Number(e.target.value) || 1))))} />
            </div>
            <p className='text-xs text-ink'>Whole-life cost {money(a.lcc, cur)} · NPV {money(a.npv, cur)} · per year {money(a.eac, cur)} · payback {a.payback === null ? '—' : `${a.payback.toFixed(1)} years`}</p>
        </Panel>; })}
        {options.length < 6 && <Button variant='secondary' onClick={() => setOptions((x) => [...x, blank('', '')])}><Plus className='h-4 w-4' />Add option</Button>}
        <Panel title='Recommendation and estimate' note={`Discount rate ${rate}% (Asset Strategy & Planning setup).`}>
            <SelectField id='es-rec' label='Recommended option' value={recommended} onChange={(e) => setRecommended(e.target.value)}><option value=''>Choose…</option>{options.map((o, i) => <option key={i} value={codes[i]}>Option {i + 1} · {o.label}</option>)}</SelectField>
            <TextArea id='es-why' label='Why this option' rows={4} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
            <SelectField id='es-class' label='Estimate class' value={estimateClass} onChange={(e) => setEstimateClass(e.target.value)} hint={L.projectEstimateClasses.find((c) => c.code === estimateClass)?.description}><option value=''>Choose…</option>{usable(L.projectEstimateClasses).map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}</SelectField>
            <div className='grid grid-cols-2 gap-2'>
                <Field id='es-cont' label='Contingency %' type='number' inputMode='decimal' min={0} max={100} value={contingency} onChange={(e) => setContingency(e.target.value)} />
                <Field id='es-dur' label='Duration (months)' type='number' inputMode='numeric' min={1} max={120} value={duration} onChange={(e) => setDuration(e.target.value)} />
            </div>
            <p className='text-sm text-ink'>Budget to approve: <b>{money(budget, cur)}</b></p>
        </Panel>
        <Panel title={`Cost breakdown · ${money(bsum, cur)}${rec ? ` of ${money(rec.capex, cur)}` : ''}`} note='Break the capital cost of the recommended option down by cost category (must add up).'>
            {breakdown.map((l, i) => <div key={i} className='grid grid-cols-[1fr_7rem_auto] items-end gap-2'>
                <SelectField id={`bd-c-${i}`} label='Category' value={l.category} onChange={(e) => setBreakdown(breakdown.map((x, j) => (j === i ? { ...x, category: e.target.value } : x)))}><option value=''>Choose…</option>{usable(L.projectCostCategories).map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</SelectField>
                <Field id={`bd-a-${i}`} label='Amount' type='number' inputMode='decimal' value={String(l.amount)} onChange={(e) => setBreakdown(breakdown.map((x, j) => (j === i ? { ...x, amount: Number(e.target.value) || 0 } : x)))} />
                <button type='button' aria-label='Remove line' onClick={() => setBreakdown(breakdown.filter((_, j) => j !== i))} className='flex h-11 w-11 items-center justify-center text-danger'><Trash2 className='h-4 w-4' /></button>
            </div>)}
            <Button variant='secondary' onClick={() => setBreakdown([...breakdown, { category: '', amount: 0 }])}><Plus className='h-4 w-4' />Line</Button>
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <Actions busy={busy} label='Save cost estimate' onCancel={onCancel} save={() => {
            if (options.some((o) => !o.type)) return setError('Choose the type of every option.');
            if (!recommended || reason.trim().length < 30 || !estimateClass) return setError('Choose the recommended option, explain it (30+ characters) and choose the estimate class.');
            if (breakdown.some((x) => !x.category)) return setError('Choose a category on every breakdown line.');
            void run(setBusy, setError, () => projectCall('save-estimate', { id: project.id, estimate: { options, recommended, recommendationReason: reason.trim(), estimateClass, contingencyPct: Number(contingency), durationMonths: Number(duration), breakdown } }), onDone);
        }} />
    </div>;
}

export function BusinessCaseForm({ refData, project, onDone, onCancel }: Props) {
    const L = refData.lists, b0 = project.businessCase;
    const [sections, setSections] = useState<Record<string, string>>(b0?.sections ?? {});
    const [route, setRoute] = useState(b0?.route ?? '');
    const [routeReason, setRouteReason] = useState(b0?.routeReason ?? '');
    const [fundingSource, setFundingSource] = useState(b0?.fundingSource ?? '');
    const [targetStart, setTargetStart] = useState(b0?.targetStart ?? '');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const r = L.projectDeliveryRoutes.find((x) => x.code === route);
    return <div className='space-y-3'>
        <Panel title='Business case (Five Case Model)' note='At least 30 characters per case. The economic case can summarise the cost-benefit analysis.'>
            {usable(L.projectBusinessCaseSections).map((x) => <TextArea key={x.code} id={'bc-' + x.code} label={`${x.code} · ${x.label}`} rows={4} maxLength={4000} hint={x.description} value={sections[x.code] ?? ''} onChange={(e) => setSections((s) => ({ ...s, [x.code]: e.target.value }))} />)}
        </Panel>
        <Panel title='Delivery route' note='Decides whether the idea is bought directly or run as a managed project in Project Management.'>
            <SelectField id='bc-route' label='Delivery route' value={route} onChange={(e) => setRoute(e.target.value)} hint={r?.description}><option value=''>Choose…</option>{usable(L.projectDeliveryRoutes).map((x) => <option key={x.code} value={x.code}>{x.code} · {x.label}</option>)}</SelectField>
            {r?.category === 'project' && !refData.prjEnabled && <Alert tone='warn'>Project Management (PRJ) is not enabled. Enable it under Modules, or choose a direct acquisition.</Alert>}
            <TextArea id='bc-rr' label='Why this route' rows={3} maxLength={1000} value={routeReason} onChange={(e) => setRouteReason(e.target.value)} />
            <Field id='bc-fund' label='Funding source' maxLength={120} value={fundingSource} onChange={(e) => setFundingSource(e.target.value)} hint='Capital budget line, loan, grant, lease…' />
            <Field id='bc-start' label='Target start (optional)' type='date' value={targetStart} onChange={(e) => setTargetStart(e.target.value)} />
            <p className='text-sm text-ink'>Budget requested: <b>{money(project.budget?.technical ?? 0, refData.currency)}</b> (estimate with contingency)</p>
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <Actions busy={busy} label='Save business case' onCancel={onCancel} save={() => {
            const short = usable(L.projectBusinessCaseSections).filter((x) => (sections[x.code] ?? '').trim().length < 30);
            if (short.length) return setError(`Write at least 30 characters for: ${short.map((x) => x.label).join(', ')}.`);
            if (!route || routeReason.trim().length < 30 || fundingSource.trim().length < 3) return setError('Choose the route, justify it (30+ characters) and name the funding source.');
            void run(setBusy, setError, () => projectCall('save-business-case', { id: project.id, businessCase: { sections, route, routeReason: routeReason.trim(), fundingSource: fundingSource.trim(), targetStart } }), onDone);
        }} />
    </div>;
}
