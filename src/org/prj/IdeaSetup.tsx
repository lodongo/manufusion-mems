import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button, Spinner, Toggle, useLoad } from '../../admin/kit';
import { useConfirm } from '../../components/screen';
import { Section } from '../PoExtras';
import { EQUIPMENT, GROUPS, readRules, type IdeaRules } from '../../shared/projectIdeas';
import type { Ref } from './Ideas';
import { TeamSetup } from './TeamSetup';

// Projects setup: the path by size, the committee, the study budget and the scope every project starts from.

export default function IdeaSetup({ part }: { part: 'rules' | 'team' }) {
    const { data, error, reload } = useLoad(() => callBackend<Ref>('/api/org/prj/ideas/reference'), []);
    if (error) return <Alert tone='error'>{error}</Alert>;
    return data ? <Form key={data.version} part={part} r={data} reload={reload} /> : <Spinner />;
}
function Form({ r, reload, part }: { r: Ref; reload: () => void; part: 'rules' | 'team' }) {
    const [f, setF] = useState<IdeaRules>(r.rules), confirm = useConfirm(), [notice, setNotice] = useState(''), known = new Set(r.rules.scope.map((s) => s.code));
    const n = (v: string) => Number(v.replace(/\D/g, '')) || 0, changed = JSON.stringify(f) !== JSON.stringify(r.rules);
    let problem = ''; try { readRules(f); } catch (e) { problem = (e as Error).message; }
    const save = () => confirm.ask({ title: 'Save the project rules', message: 'Ideas already with the committee keep the criteria they started with.', confirmLabel: 'Save', acknowledge: 'I checked the limits, the committee rules and the scope list.', reason: { label: 'Reason', minLength: 10, placeholder: 'Why the rules change' } }, async (note) => { await callBackend('/api/org/prj/ideas/settings', { version: r.version, rules: f, note }); setNotice('Saved.'); reload(); });
    return (
        <>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {changed && <div className='sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-panel p-3'><p className='min-w-0 flex-1 text-sm text-ink'>{problem || 'Changes not saved'}</p><Button variant='secondary' onClick={() => setF(r.rules)}>Discard</Button><Button disabled={!!problem} onClick={save}>Save</Button></div>}
            {part === 'team' ? <TeamSetup r={r} t={f.team} onChange={(team) => setF({ ...f, team })} /> : <>
            <Section title='Size and study budget'>
                <div className='grid grid-cols-2 gap-3'>
                    <Field label={`Small up to (${r.currency})`} inputMode='numeric' value={String(f.smallMax)} onChange={(e) => setF({ ...f, smallMax: n(e.target.value) })} /><Field label={`Large from (${r.currency})`} inputMode='numeric' value={String(f.largeFrom)} onChange={(e) => setF({ ...f, largeFrom: n(e.target.value) })} />
                    <Field label={`Study budget up to (${r.currency})`} inputMode='numeric' hint='0 switches it off' value={String(f.studyCap)} onChange={(e) => setF({ ...f, studyCap: n(e.target.value) })} />
                </div>
                <p className='text-xs text-muted'>Safety and legal matters always take the path of a large project.</p>
            </Section>
            <Section title={`Project committee, ${f.criteria.reduce((s, c) => s + c.weight, 0)} of 100`}>
                <div className='grid grid-cols-2 gap-3'><Field label='Scores needed' inputMode='numeric' value={String(f.quorum)} onChange={(e) => setF({ ...f, quorum: n(e.target.value) })} /><Field label='Pass mark, %' inputMode='numeric' value={String(f.passMark)} onChange={(e) => setF({ ...f, passMark: n(e.target.value) })} /></div>
                {f.criteria.map((c, i) => <div key={i} className='flex items-end gap-2'><Field className='min-w-0 flex-1' label={`Criterion ${i + 1}`} value={c.label} maxLength={80} onChange={(e) => setF({ ...f, criteria: f.criteria.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) })} /><Field className='w-20' label='Weight' inputMode='numeric' value={String(c.weight)} onChange={(e) => setF({ ...f, criteria: f.criteria.map((x, k) => (k === i ? { ...x, weight: n(e.target.value) } : x)) })} /><button type='button' aria-label={`Remove ${c.label}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => setF({ ...f, criteria: f.criteria.filter((_, k) => k !== i) })}><Trash2 className='h-4 w-4' /></button></div>)}
                {f.criteria.length < 12 && <Button variant='secondary' onClick={() => setF({ ...f, criteria: [...f.criteria, { code: `C${Date.now().toString(36).slice(-5).toUpperCase()}`, label: '', weight: 0 }] })}><Plus className='h-4 w-4' /> Criterion</Button>}
            </Section>
            <Section title='Scope of a project'>
                {GROUPS.map((g) => <div key={g} className='space-y-2 pt-1'><p className='text-xs font-semibold text-muted'>{g}</p>
                    {f.scope.map((s, i) => (s.group !== g ? null : <div key={s.code} className='grid grid-cols-[1fr_auto] items-center gap-2 rounded-xl border border-line p-2'>
                        <Field label='Name' hideLabel value={s.label} maxLength={80} onChange={(e) => setF({ ...f, scope: f.scope.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) })} />
                        {known.has(s.code) ? <Toggle label={`${s.label} in use`} disabled={s.code === EQUIPMENT} checked={s.active} onChange={(active) => setF({ ...f, scope: f.scope.map((x, k) => (k === i ? { ...x, active } : x)) })} /> : <button type='button' aria-label={`Remove ${s.label}`} className='flex h-11 w-11 items-center justify-center text-muted' onClick={() => setF({ ...f, scope: f.scope.filter((_, k) => k !== i) })}><Trash2 className='h-4 w-4' /></button>}
                        {s.code !== EQUIPMENT && <SelectField label='Its cost' value={s.treatment} onChange={(e) => setF({ ...f, scope: f.scope.map((x, k) => (k === i ? { ...x, treatment: e.target.value as 'share' | 'expense' } : x)) })}><option value='share'>Becomes part of the assets</option><option value='expense'>Is an expense</option></SelectField>}
                    </div>))}
                    <Button variant='secondary' onClick={() => setF({ ...f, scope: [...f.scope, { code: `X${Date.now().toString(36).slice(-6).toUpperCase()}`, group: g, label: '', treatment: 'share', active: true }] })}><Plus className='h-4 w-4' /> Item</Button></div>)}
            </Section></>}
            {confirm.sheet}
        </>
    );
}
