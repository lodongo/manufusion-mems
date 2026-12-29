import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { Field, SelectField } from '../../components/ui';
import { Button, Toggle } from '../../admin/kit';
import { Segmented } from '../../components/screen';
import { Facts, Section, money } from '../PoExtras';
import { spread, yearLabel } from '../../shared/projectBudget';
import type { Home } from './Budget';

type Obj = Record<string, unknown>;
type Year = { fy: number; enabled: boolean; mode: 'project' | 'phases'; quarters: string[]; phases: Record<string, string> };
type Made = { data: Obj; gaps: string[] };
const num = (v: unknown) => Number(v) || 0;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const sum = (a: number[]) => r2(a.reduce((s, x) => s + x, 0));
const digits = (v: string) => v.replace(/[^\d.]/g, '');
const fourQuarters = (amount: number): string[] => { const each = Math.floor((amount * 100) / 4) / 100; return [each, each, each, r2(amount - each * 3)].map((n) => n ? String(n) : ''); };
const yearsOf = (rows: Array<{ fy: number; quarters: number[]; phases?: Record<string, number> }>): Year[] => rows.map((y) => ({ fy: y.fy, enabled: true, mode: y.phases && Object.keys(y.phases).length ? 'phases' : 'project', quarters: [0, 1, 2, 3].map((i) => y.quarters[i] ? String(y.quarters[i]) : ''), phases: Object.fromEntries(Object.entries(y.phases ?? {}).map(([id, v]) => [id, v ? String(v) : ''])) }));
const Left = ({ label, value, cur }: { label: string; value: number; cur: string }) => <p className={`flex justify-between gap-3 text-sm font-semibold ${r2(value) < 0 ? 'text-danger' : 'text-ink'}`}><span>{label}</span><span className='tabular-nums'>{money(r2(value), cur)}</span></p>;

export default function BudgetAllocation({ h, about, data, onChange }: { h: Home; about: string; data: Obj; onChange: (m: Made) => void }) {
    const originals = Array.isArray(data.projects) ? data.projects.filter((v): v is Obj => !!v && typeof v === 'object') : [data];
    const [items, setItems] = useState<Array<{ key: number; original: Obj; made: Made | null }>>(() => originals.map((original, key) => ({ key, original, made: null })));
    const [nextKey, setNextKey] = useState(originals.length), drafts = items.map((x) => x.made?.data ?? {}), ids = drafts.map((d) => String(d.id ?? '')).filter(Boolean), groups = new Map<string, { fy: number; level: string; currency: string; free: number; amount: number }>();
    for (const d of drafts) {
        const p = h.toFund.find((x) => x.id === d.id);
        for (const row of Array.isArray(d.years) ? d.years as Obj[] : []) {
            const a = p?.availability.find((x) => x.fy === Number(row.fy));
            if (!a || a.free === null || !a.rate) continue;
            const key = `${a.fy}|${a.nodeId}`, current = groups.get(key) ?? { fy: a.fy, level: a.level, currency: a.budgetCurrency, free: r2(a.free / a.rate), amount: 0 };
            current.amount = r2(current.amount + sum((Array.isArray(row.quarters) ? row.quarters : []).map(num)) / a.rate); groups.set(key, current);
        }
    }
    const gaps = [...items.flatMap((x) => x.made?.gaps ?? ['Complete each project.']), ...(new Set(ids).size === ids.length ? [] : ['Choose each project only once.']), ...Array.from(groups.values()).filter((g) => r2(g.amount - g.free) > 0).map((g) => `${g.level}, ${g.fy}: the selected projects exceed the available ${money(g.free, g.currency)}.`)];
    useEffect(() => { onChange({ data: items.length === 1 ? drafts[0] : { projects: drafts }, gaps }); }, [items, h]);
    return <>
        {items.map((item, i) => <div key={item.key} className='space-y-3'>{items.length > 1 && <div className='flex items-center justify-between gap-3'><h2 className='text-base font-semibold text-ink'>Project {i + 1}</h2><Button variant='secondary' onClick={() => setItems((all) => all.filter((x) => x.key !== item.key))}>Remove project</Button></div>}<SingleAllocation h={h} about={i === 0 ? about : ''} data={item.original} onChange={(made) => setItems((all) => all.map((x) => x.key === item.key ? { ...x, made } : x))} /></div>)}
        {h.can.portfolio && items.length < 30 && <Button className='w-full' variant='secondary' onClick={() => { setItems((all) => [...all, { key: nextKey, original: {}, made: null }]); setNextKey(nextKey + 1); }}><Plus className='h-4 w-4' /> Add another approved project</Button>}
        {items.length > 1 && groups.size > 0 && <Section title='Combined allocation'><p className='text-sm text-soft'>The amounts update as projects and years change.</p>{Array.from(groups.values()).map((g) => <div key={`${g.fy}|${g.level}`}><Left label={`${g.fy} · ${g.level}`} value={g.amount} cur={g.currency} /><p className='text-xs text-muted'>{money(g.free, g.currency)} available · {g.free > 0 ? r2(g.amount / g.free * 100) : 0}% used by this request</p></div>)}</Section>}
    </>;
}

function SingleAllocation({ h, about, data, onChange }: { h: Home; about: string; data: Obj; onChange: (m: Made) => void }) {
    const id0 = String(data.id ?? about), today = new Date().toISOString().slice(0, 10), start = (id: string) => { const p = h.toFund.find((x) => x.id === id); return p ? yearsOf(p.plan.length ? p.plan : spread(p.need, p.start, p.finish, h.rules.startMonth, today)) : []; };
    const initial = Array.isArray(data.years) ? yearsOf(data.years as Array<{ fy: number; quarters: number[]; phases?: Record<string, number> }>) : start(id0);
    const [f, setF] = useState({ id: id0, years: initial }), [newYear, setNewYear] = useState(String(h.fy + 1)), [yearError, setYearError] = useState(''), [pct, setPct] = useState<Record<number, string>>({}), [how, setHow] = useState<'full' | 'part'>(Array.isArray(data.years) ? 'part' : 'full'), [part, setPart] = useState('');
    const p = h.toFund.find((x) => x.id === f.id), active = f.years.filter((y) => y.enabled && sum(y.quarters.map(num)) > 0), total = sum(active.flatMap((y) => y.quarters.map(num)));
    const clearPlans = (p?.plan ?? []).filter((y) => !active.some((a) => a.fy === y.fy)).map((y) => y.fy);
    const gaps = [f.id ? '' : 'Choose the project.', p && r2(total - p.need) > 0 ? `At most ${money(p.need, p.currency)} remains of the approved project budget.` : '', f.id && !total && !clearPlans.length ? 'Enter an amount.' : '', new Set(f.years.map((y) => y.fy)).size === f.years.length ? '' : 'Enter each year once.'];
    for (const y of active) {
        const available = p?.availability.find((a) => a.fy === y.fy), value = sum(y.quarters.map(num));
        if (available?.closed) gaps.push(`${y.fy} is closed.`);
        else if (available?.free === null) gaps.push(`Add the ${p?.currency} exchange rate to the ${y.fy} budget.`);
        else if (available && r2(value - available.free!) > 0) gaps.push(`${y.fy}: ${available.level} has only ${money(Math.max(0, available.free!), p?.currency)} free.`);
        if (y.mode === 'phases' && Math.abs(r2(sum(Object.values(y.phases).map(num)) - value)) > 0) gaps.push(`${y.fy}: phase amounts must add up to its quarters.`);
    }
    for (const phase of p?.phases ?? []) { const value = sum(active.filter((y) => y.mode === 'phases').map((y) => num(y.phases[phase.id]))); if (r2(phase.allocated + value - phase.amount) > 0) gaps.push(`${phase.name} exceeds its approved ${money(phase.amount, p!.currency)}.`); }
    useEffect(() => { onChange({ data: { id: f.id, years: active.map((y) => ({ fy: y.fy, quarters: y.quarters.map(num), ...(y.mode === 'phases' ? { phases: Object.fromEntries(Object.entries(y.phases).filter(([, value]) => num(value) > 0).map(([id, value]) => [id, num(value)])) } : {}) })), clearPlans }, gaps: gaps.filter(Boolean) }); }, [f, h]);
    const update = (i: number, changes: Partial<Year>) => setF({ ...f, years: f.years.map((y, k) => k === i ? { ...y, ...changes } : y) });
    /** Shares an amount over the years and quarters that the dates of the project suggest. */
    const give = (percent: number) => { const base = start(f.id), whole = sum(base.flatMap((y) => y.quarters.map(num))), want = Math.min(p?.need ?? 0, r2(((p?.approved ?? 0) * percent) / 100)); let left = want; const at = base.flatMap((y, i) => y.quarters.map((q, k) => [i, k, num(q)] as const)).filter(([, , q]) => q > 0), years = base.map((y) => ({ ...y, mode: 'project' as const, phases: {}, quarters: ['', '', '', ''] })); at.forEach(([i, k, q], n) => { const v = n === at.length - 1 ? r2(left) : Math.floor(((want * q) / whole) * 100) / 100; left = r2(left - v); years[i].quarters[k] = v ? String(v) : ''; }); setPct({}); setF({ ...f, years }); };
    const add = () => { const fy = Number(newYear); if (f.years.length >= 20) return setYearError('A request can contain up to 20 years.'); if (!Number.isInteger(fy) || fy < h.thisYear || fy > h.thisYear + 50) return setYearError('Choose a year from this year to 50 years ahead.'); if (f.years.some((y) => y.fy === fy)) return setYearError('That year is already listed.'); setYearError(''); setF({ ...f, years: [...f.years, { fy, enabled: true, mode: 'project' as const, quarters: ['', '', '', ''], phases: {} }].sort((a, b) => a.fy - b.fy) }); setNewYear(String(fy + 1)); };
    return <>
        <Section title='Project'><SelectField label='Which project? *' value={f.id} onChange={(e) => { setPct({}); setHow('full'); setF({ id: e.target.value, years: start(e.target.value) }); }}><option value=''>Choose</option>{h.toFund.filter((x) => !x.asked || x.id === f.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectField>
            {!h.toFund.length && <p className='text-sm text-soft'>No approved project waits for budget.</p>}
            {p && <Facts rows={[[ 'Approved project budget', money(p.approved, p.currency)], ['Already allocated', money(p.allocated, p.currency)], ['Previously planned', money(p.planned, p.currency)], ['Cost center', p.unit]]} />}</Section>
        {p && <Section title='How much?'><Segmented label='How much?' value={how} onChange={(v) => { setHow(v); if (v === 'full') { setPart(''); setPct({}); setF({ ...f, years: start(f.id) }); } }} options={[{ value: 'full', label: 'In full' }, { value: 'part', label: 'A percentage' }]} />{how === 'part' && <Field label='Percentage of the approved budget *' inputMode='decimal' value={part || (p.approved ? String(r2((total / p.approved) * 100)) : '')} onChange={(e) => { const v = digits(e.target.value); setPart(v); give(Math.min(100, num(v))); }} />}<Left label={`This request (${p.approved ? r2((total / p.approved) * 100) : 0}%)`} value={total} cur={p.currency} /></Section>}
        {p && <Section title='Years'><p className='text-sm text-soft'>Add the years for this project. A year without an approved budget is saved as a plan until funding is available.</p><div className='flex items-end gap-2'><Field className='min-w-0 flex-1' label='Add year' inputMode='numeric' value={newYear} onChange={(e) => setNewYear(e.target.value.replace(/\D/g, '').slice(0, 4))} /><Button variant='secondary' onClick={add}><Plus className='h-4 w-4' /> Add</Button></div>{yearError && <p role='alert' className='text-sm text-danger'>{yearError}</p>}</Section>}
        {p && f.years.map((y, i) => { const value = sum(y.quarters.map(num)), a = p.availability.find((v) => v.fy === y.fy), ratio = p.approved ? r2(value / p.approved * 100) : 0, suggested = (String(data.id ?? about) === f.id && Array.isArray(data.years) ? initial : start(f.id)).find((v) => v.fy === y.fy); return <Section key={y.fy} title={`${yearLabel(y.fy, h.rules.startMonth)} · ${money(value, p.currency)}`} right={<Toggle label={`Enable ${y.fy}`} checked={y.enabled} onChange={(enabled) => update(i, { enabled })} />}>
            <p className='text-xs text-soft'>{a ? a.closed ? 'The budget year is closed.' : a.free === null ? 'Exchange rate needed.' : `${money(a.free, p.currency)} free in ${a.level}` : 'No approved budget yet: this will be planned.'} · {ratio}% of the approved project budget</p>
            {p.phases.length > 0 && <Segmented label={`Allocate ${y.fy} by`} value={y.mode} onChange={(mode) => update(i, { mode })} options={[{ value: 'project', label: 'Project amount' }, { value: 'phases', label: 'By phase' }]} />}
            {y.mode === 'project' ? <Field disabled={!y.enabled} label='Share of approved project budget, %' inputMode='decimal' value={pct[y.fy] ?? String(ratio)} onChange={(e) => { const v = digits(e.target.value); setPct({ ...pct, [y.fy]: v }); update(i, { quarters: fourQuarters(r2(p.approved * num(v) / 100)) }); }} hint='Enter a percentage, or edit the quarterly amounts below.' /> : <div className='space-y-2'>{p.phases.map((phase) => <Field key={phase.id} disabled={!y.enabled} label={`${phase.name} (${p.currency})`} inputMode='decimal' value={y.phases[phase.id] ?? ''} hint={`Approved ${money(phase.amount, p.currency)} · allocated ${money(phase.allocated, p.currency)}`} onChange={(e) => { const phases = { ...y.phases, [phase.id]: digits(e.target.value) }; update(i, { phases, quarters: fourQuarters(sum(Object.values(phases).map(num))) }); }} />)}</div>}
            <div className='grid grid-cols-2 gap-3'>{y.quarters.map((q, k) => <Field key={k} disabled={!y.enabled} label={`Quarter ${k + 1}`} inputMode='decimal' placeholder='0' value={q} onChange={(e) => { setPct({ ...pct, [y.fy]: undefined as unknown as string }); update(i, { quarters: y.quarters.map((x, j) => j === k ? digits(e.target.value) : x) }); }} />)}</div>
            <div className='flex flex-wrap gap-2'><Button variant='secondary' onClick={() => { setPct({ ...pct, [y.fy]: undefined as unknown as string }); update(i, { quarters: ['', '', '', ''], phases: {} }); }}>Clear</Button><Button variant='secondary' onClick={() => { setPct({ ...pct, [y.fy]: undefined as unknown as string }); update(i, suggested ?? { quarters: ['', '', '', ''], phases: {}, mode: 'project', enabled: true }); }}>Reset</Button><Button variant='secondary' onClick={() => setF({ ...f, years: f.years.filter((_, k) => k !== i) })}>Remove year</Button></div>
        </Section>; })}
        {p && <Section title='Allocation summary'><Left label='Already allocated' value={p.allocated} cur={p.currency} /><Left label={`This request (${p.approved ? r2(total / p.approved * 100) : 0}%)`} value={total} cur={p.currency} /><Left label='Still unallocated' value={p.approved - p.allocated - total} cur={p.currency} /><p className='text-xs text-soft'>Removing, clearing or disabling an existing planned year asks to remove that plan. Approved allocations already in a budget are unchanged.</p></Section>}
    </>;
}
