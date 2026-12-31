import { useState } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import { Button } from '../admin/kit';
import MultiSelectField from '../components/MultiSelectField';
import { Screen, messageOf } from '../components/screen';
import { Alert, SelectField } from '../components/ui';
import { REF_FILL, scoreFill } from '../shared/score';
import { useStaff } from './MaturityPeople';
import { Section as Panel, SwitchRow, go, leave, post, useDirty, type Dashboard } from './maturityUi';

// Set-up of the organization coordinator: when the next stage opens, who may look, and who checks the assessors.

const SHARES = [20, 30, 40, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100];
export function OrgSetup({ data, reload }: { data: Dashboard; reload: () => void }) {
    const first = { gate: data.gate, visitors: data.visitors, assurers: data.assurance.reviewers, share: data.assurance.share }, [form, setForm] = useState(first), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), staff = useStaff(), dirty = JSON.stringify(form) !== JSON.stringify(first), may = data.me.coordinator, wrong = form.gate.theme > form.gate.program ? 'Not more than the program.' : undefined; useDirty(dirty);
    const gate = (change: Partial<typeof form.gate>) => setForm((f) => ({ ...f, gate: { ...f.gate, ...change } })), back = () => void leave(dirty).then((ok) => { if (ok) go('setup'); });
    async function save() { if (wrong) { setProblem('Correct the marked field first.'); return; } setBusy(true); setProblem(''); try { await post('setup/save', { ...form, revision: data.settingsRevision }); reload(); go('setup'); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    const stages = data.programs.find((p) => p.enabled)?.stages ?? data.programs[0]?.stages ?? [];
    return <Screen title='Organization set-up' subtitle='Stages, visitors and assurance' onBack={back} actions={may ? <Button busy={busy} disabled={!dirty} onClick={() => void save()}>Save</Button> : undefined}>
        {problem && <Alert tone='error'>{problem}</Alert>}{!may && <Alert tone='info'>Only the organization coordinator can change this.</Alert>}
        <Panel title='Stages open one after the other' note='A locked stage is left out of the score. A stage that is open stays open.'>
            <SwitchRow label='Lock the next stage until the current one is good enough' checked={form.gate.on} disabled={!may} onChange={(on) => gate({ on })} />
            {form.gate.on && <><div className='grid grid-cols-2 gap-3'><SelectField label='Program needs' value={String(form.gate.program)} disabled={!may} onChange={(e) => gate({ program: Number(e.target.value) })}>{SHARES.map((n) => <option key={n} value={n}>{n}%</option>)}</SelectField><SelectField label='Each theme needs' value={String(form.gate.theme)} error={wrong} disabled={!may} onChange={(e) => gate({ theme: Number(e.target.value) })}>{SHARES.map((n) => <option key={n} value={n}>{n}%</option>)}</SelectField></div>
                <p className='text-xs text-muted'>{form.gate.program}% is an average of level {(1 + form.gate.program / 25).toFixed(1)}, and {form.gate.theme}% is level {(1 + form.gate.theme / 25).toFixed(1)}. A critical criterion below level 3 keeps the next stage closed in any case.</p>
                <ol className='space-y-2' aria-label='Example'>{stages.map((s, i) => <li key={s.code} className='flex items-center gap-3 rounded-xl border border-line bg-page p-3 text-sm'>{i ? <Lock aria-hidden className='h-4 w-4 shrink-0 text-muted' /> : <LockOpen aria-hidden className='h-4 w-4 shrink-0' style={{ color: scoreFill(100) }} />}<span className='min-w-0 flex-1'><span className='block font-medium text-ink'>{s.name}</span><span className='text-xs text-muted'>{i ? `Opens at ${form.gate.program}% in ${stages[i - 1].name}, with no theme below ${form.gate.theme}%` : 'Open from the start'}</span></span>{i > 0 && <span aria-hidden className='relative h-2 w-16 shrink-0 rounded-full bg-line'><span className='absolute -inset-y-0.5 w-1 rounded-full' style={{ left: `calc(${form.gate.program}% - 4px)`, background: REF_FILL }} /></span>}</li>)}</ol></>}
        </Panel>
        <Panel title='Visitors' note='They look and suggest. They change nothing, and every visit is recorded.'><SwitchRow label='Everyone signed in may open every assessment' hint='People show as their role. Names and photos open on request, and that is recorded.' checked={form.visitors} disabled={!may} onChange={(visitors) => setForm((f) => ({ ...f, visitors }))} /></Panel>
        <Panel title='Assurance reviewers' note='They score a sample of closed assessments again, without seeing the levels. Nobody reviews an assessment they took part in.'>
            <MultiSelectField label='Reviewers' hint={form.assurers.length ? undefined : 'Nobody yet, so no assessment is drawn.'} options={staff.options.map((o) => ({ ...o, disabled: o.disabled || !may }))} value={form.assurers} onChange={(assurers) => setForm((f) => ({ ...f, assurers: assurers.slice(0, 10) }))} />
            <SelectField label='Share of closed assessments' value={String(form.share)} disabled={!may} hint='An assessor who was not reviewed for three months is always drawn.' onChange={(e) => setForm((f) => ({ ...f, share: Number(e.target.value) }))}>{[5, 10, 20, 30, 50, 100].map((n) => <option key={n} value={n}>{n}%</option>)}</SelectField>
        </Panel>
    </Screen>;
}
