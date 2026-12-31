import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../admin/kit';
import MultiSelectField from '../components/MultiSelectField';
import StepNav from '../components/StepNav';
import { Screen, messageOf } from '../components/screen';
import { Alert, Field, SelectField } from '../components/ui';
import { FREQUENCIES, Facts, Section, SwitchRow, day, frequencyName, go, leave, post, today, type Dashboard, type Row } from './maturityUi';

// Site set-up of a maturity program, in short steps: program and site, schedule, areas, people, then a check before saving.

const ROLES: Array<[string, string, string]> = [
    ['administrators', 'Maturity administrators', 'Change this set-up.'],
    ['champion', 'Program champions', 'Coordinate the program at this site.'],
    ['leadership', 'Leadership', 'Follow the results.'],
    ['assessees', 'Assessees', 'Answer and provide evidence.'],
    ['assessors', 'Assessors', 'Score and submit the assessment.'],
    ['verifiers', 'Verifiers', 'Verify the baseline and closed actions. They cannot verify their own work.'],
    ['moderators', 'Moderators', 'Review submitted scores. They cannot review their own work.'],
    ['approvers', 'Approvers', 'Approve the final result. They cannot approve their own work.'],
];
type Step = 'scope' | 'schedule' | 'areas' | 'people' | 'check';

export default function MaturitySetup({ data, existing, onSaved }: { data: Dashboard; existing?: Row; onSaved: (runId: string) => void }) {
    const [form, setForm] = useState(() => ({
        program: String(existing?.programCode ?? ''), site: String(existing?.siteId ?? ''),
        frequency: String(existing?.pendingSchedule?.frequency ?? existing?.frequency ?? 'monthly'), anchor: String(existing?.pendingSchedule?.anchorDate ?? existing?.anchorDate ?? today()),
        target: String(existing?.target ?? 3), areas: (existing?.areaIds ?? []) as string[], participants: (existing?.participants ?? {}) as Record<string, string[]>,
        moderation: existing?.moderationRequired !== false, approval: existing?.approvalRequired !== false, enabled: existing?.enabled !== false, useLatest: false,
    }));
    const start = useRef(JSON.stringify(form)), dirty = JSON.stringify(form) !== start.current;
    const [step, setStep] = useState<Step>(existing ? 'schedule' : 'scope'), [options, setOptions] = useState<{ users: Row[]; areas: Row[] } | null>(null);
    const [issue, setIssue] = useState(''), [busy, setBusy] = useState(false), [checked, setChecked] = useState(false);
    const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
    useEffect(() => {
        let live = true; setOptions(null);
        if (form.site) post<{ users: Row[]; areas: Row[] }>('options', { siteId: form.site }).then((x) => { if (live) setOptions(x); }).catch((e) => { if (live) setIssue(messageOf(e)); });
        return () => { live = false; };
    }, [form.site]);
    useEffect(() => { if (!dirty) return; const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [dirty]);

    const target = Number(form.target), taken = !existing && data.configurations.some((c) => c.programCode === form.program && c.siteId === form.site);
    const errors: Record<string, string> = {};
    if (!form.program) errors.program = 'Choose a program.';
    if (!form.site) errors.site = 'Choose a site.'; else if (taken) errors.site = 'This program is already set up at this site. Edit that set-up instead.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.anchor)) errors.anchor = 'Choose a date.';
    if (!form.target.trim() || !Number.isFinite(target) || target < 1 || target > 5) errors.target = 'Enter a target from 1 to 5.';
    const show = (key: string) => (checked || (key === 'site' && taken) ? errors[key] : undefined);
    const bad: Record<Step, boolean> = { scope: !!(errors.program || errors.site), schedule: !!(errors.anchor || errors.target), areas: false, people: false, check: false };
    const steps: Array<{ key: Step; label: string }> = [...(existing ? [] : [{ key: 'scope' as const, label: 'Program and site' }]), { key: 'schedule', label: 'Schedule and target' }, { key: 'areas', label: 'Areas' }, { key: 'people', label: 'People and review' }, { key: 'check', label: 'Check and save' }];
    const at = steps.findIndex((s) => s.key === step), programName = data.programs.find((p) => p.code === form.program)?.name ?? existing?.programName ?? '', siteName = data.sites.find((s) => s.id === form.site)?.name ?? existing?.siteName ?? '';
    const people = useMemo(() => (options?.users ?? []).map((u) => ({ value: String(u.id), label: String(u.name), disabled: false })), [options]);
    const areas = useMemo(() => (options?.areas ?? []).map((a) => ({ value: String(a.id), label: String(a.name), detail: String(a.level ?? '').replaceAll('_', ' '), disabled: false })), [options]);

    async function save() {
        setChecked(true); setIssue('');
        const wrong = steps.find((s) => bad[s.key]);
        if (wrong) { setStep(wrong.key); setIssue('Correct the marked fields, then save.'); return; }
        setBusy(true);
        try {
            const common = { participants: form.participants, areaIds: form.areas, frequency: form.frequency, anchorDate: form.anchor, target, moderationRequired: form.moderation, approvalRequired: form.approval };
            const r = await post<{ runId?: string }>(existing ? 'configure-update' : 'configure', existing ? { ...common, id: existing.id, revision: existing.revision, enabled: form.enabled, useLatest: form.useLatest } : { ...common, siteId: form.site, programCode: form.program });
            onSaved(r.runId ?? '');
        } catch (e) { setIssue(messageOf(e)); } finally { setBusy(false); }
    }
    const back = async () => { if (await leave(dirty)) go('setup'); };
    return <Screen title={existing ? String(existing.programName) : 'New site set-up'} subtitle={existing ? String(existing.siteName) : 'Creates the baseline assessment'} onBack={() => void back()}
        actions={<Button busy={busy} disabled={!!existing && !dirty} onClick={() => void save()}>{existing ? 'Save' : 'Create baseline'}</Button>}>
        {issue && <Alert tone='error'>{issue}</Alert>}
        <StepNav label='Set-up steps' current={step} onChange={(k) => setStep(k as Step)} steps={steps.map((s, i) => ({ ...s, state: bad[s.key] ? (checked ? 'open' : undefined) : i < at ? 'done' : undefined }))} />
        {step === 'scope' && <Section title='Program and site'><div className='grid gap-3 sm:grid-cols-2'>
            <SelectField label='Program' required value={form.program} error={show('program')} hint='Only programs enabled for the organization are listed.' onChange={(e) => set({ program: e.target.value })}><option value=''>Choose a program</option>{data.programs.filter((p) => p.enabled).map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</SelectField>
            <SelectField label='Site' required value={form.site} error={show('site')} onChange={(e) => set({ site: e.target.value, areas: [] })}><option value=''>Choose a site</option>{data.sites.filter((s) => s.canConfigure).map((s) => <option key={s.id} value={s.id}>{s.path}</option>)}</SelectField>
        </div></Section>}
        {step === 'schedule' && <Section title='Schedule and target' note={existing ? 'A new frequency or date applies to the next assessment. The current one keeps its schedule.' : undefined}><div className='grid gap-3 sm:grid-cols-3'>
            <SelectField label='Frequency' required value={form.frequency} onChange={(e) => set({ frequency: e.target.value })}>{FREQUENCIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
            <Field label={existing ? 'First date after the change' : 'First assessment date'} type='date' required value={form.anchor} error={show('anchor')} onChange={(e) => set({ anchor: e.target.value })} />
            <Field label='Target level' type='number' inputMode='decimal' min={1} max={5} step={0.1} required value={form.target} error={show('target')} hint={errors.target ? 'From 1 to 5' : `${target}/5 · ${Math.round(target * 20)}%`} onChange={(e) => set({ target: e.target.value })} />
        </div>{existing && <><SwitchRow label='Use the current program content next time' hint='The next assessment takes the latest criteria. The current one does not change.' checked={form.useLatest} onChange={(v) => set({ useLatest: v })} /><SwitchRow label='Active at this site' hint='When off, no further assessment is created after the current one.' checked={form.enabled} onChange={(v) => set({ enabled: v })} /></>}</Section>}
        {step === 'areas' && <Section title='Areas covered' note='Departments, cost centers and work centers that the assessment covers.'>
            <MultiSelectField label='Areas' options={areas} value={form.areas} disabled={!options || !areas.length} onChange={(v) => set({ areas: v })} hint={!form.site ? 'Choose a site first.' : !options ? 'Loading areas…' : areas.length ? `${form.areas.length} of ${areas.length} areas chosen` : 'No areas are set up under this site.'} />
        </Section>}
        {step === 'people' && <><Section title='People' note='Each person also needs the matching security role. Leave a role empty to let anyone with that right at the site do it.'><div className='grid gap-4 sm:grid-cols-2'>
            {ROLES.map(([key, label, hint]) => <MultiSelectField key={key} label={label} options={people} value={form.participants[key] ?? []} disabled={!options} hint={hint} onChange={(v) => set({ participants: { ...form.participants, [key]: v } })} />)}
        </div></Section><Section title='Review rules' note='These apply to assessments created after you save.'>
            <SwitchRow label='Require moderation' hint='An independent moderator reviews the scores.' checked={form.moderation} onChange={(v) => set({ moderation: v })} />
            <SwitchRow label='Require approval' hint='An independent approver signs off the final result.' checked={form.approval} onChange={(v) => set({ approval: v })} />
        </Section></>}
        {step === 'check' && <Section title='Check before you save'><Facts items={[
            ['Program', programName || 'Not chosen'], ['Site', siteName || 'Not chosen'], ['Frequency', frequencyName(form.frequency)], [existing ? 'First date after a change' : 'First assessment', day(form.anchor)],
            ['Target', errors.target ? 'Not valid' : `${target}/5 · ${Math.round(target * 20)}%`], ['Areas', form.areas.length ? `${form.areas.length} chosen` : 'None named'], ['Moderation', form.moderation ? 'Required' : 'Not required'], ['Approval', form.approval ? 'Required' : 'Not required'],
            ...ROLES.map(([key, label]): [string, string] => [label, (form.participants[key] ?? []).map((id) => people.find((p) => p.value === id)?.label ?? id).join(', ') || 'Anyone with the right']),
        ]} /></Section>}
        <div className='flex justify-between gap-2'><Button variant='secondary' disabled={at <= 0} onClick={() => setStep(steps[at - 1].key)}>Previous</Button>{at < steps.length - 1 ? <Button variant='secondary' onClick={() => setStep(steps[at + 1].key)}>Next</Button> : <Button busy={busy} disabled={!!existing && !dirty} onClick={() => void save()}>{existing ? 'Save' : 'Create baseline'}</Button>}</div>
    </Screen>;
}
