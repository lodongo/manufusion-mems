import { useState } from 'react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button, Spinner, useLoad } from '../../admin/kit';
import { useConfirm } from '../../components/screen';
import { Section } from '../PoExtras';
import { YEAR_END, readBudgetRules, type BudgetRules, type YearEnd } from '../../shared/projectBudget';
import { budgetCall } from './Budget';

// Projects setup: when the budget year starts, what happens to unspent money, and the reserve MEMS suggests.

const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(undefined, { month: 'long' }));
export default function BudgetSetup() {
    const { data, error, reload } = useLoad(() => budgetCall<{ rules: BudgetRules; version: number }>('settings'), []);
    if (error) return <Alert tone='error'>{error}</Alert>;
    return data ? <Form key={data.version} data={data} reload={reload} /> : <Spinner />;
}
function Form({ data, reload }: { data: { rules: BudgetRules; version: number }; reload: () => void }) {
    const [f, setF] = useState<BudgetRules>(data.rules), [pct, setPct] = useState(String(data.rules.reservePct)), confirm = useConfirm(), next = { ...f, reservePct: Number(pct) };
    let problem = ''; try { readBudgetRules(next); } catch (e) { problem = (e as Error).message; }
    return <Section title='Project budget'>
        <SelectField label='The budget year starts in' value={String(f.startMonth)} onChange={(e) => setF({ ...f, startMonth: Number(e.target.value) })}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</SelectField>
        <div role='radiogroup' aria-label='Unspent money at year end' className='space-y-2'><p className='text-sm text-soft'>Unspent money at year end</p>{(Object.keys(YEAR_END) as YearEnd[]).map((k) => <button key={k} type='button' role='radio' aria-checked={f.yearEnd === k} onClick={() => setF({ ...f, yearEnd: k })} className={`w-full rounded-xl border p-3 text-left ${f.yearEnd === k ? 'border-brand bg-brand/10' : 'border-line'}`}><span className='block text-sm font-semibold text-ink'>{YEAR_END[k][0]}</span><span className='block text-xs text-soft'>{YEAR_END[k][1]}</span></button>)}</div>
        <Field label='Suggested reserve, %' inputMode='decimal' value={pct} error={problem && !(Number(pct) >= 0 && Number(pct) <= 50) ? problem : ''} onChange={(e) => setPct(e.target.value.replace(/[^\d.]/g, ''))} />
        {JSON.stringify(next) !== JSON.stringify(data.rules) && <Button className='w-full' disabled={!!problem} onClick={() => confirm.ask({ title: 'Save the budget rules', message: YEAR_END[f.yearEnd][0], confirmLabel: 'Save', acknowledge: 'I checked these rules with finance.', reason: { label: 'Reason', minLength: 10, placeholder: '' } }, async (note) => { await budgetCall('settings', { save: true, rules: next, version: data.version, note }); reload(); })}>Save</Button>}
        {confirm.sheet}
    </Section>;
}
