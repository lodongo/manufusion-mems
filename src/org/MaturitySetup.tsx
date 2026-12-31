import { useEffect, useMemo, useRef, useState } from 'react';
import { ListPlus, Plus, Trash2, UserCog } from 'lucide-react';
import { Button, useLoad } from '../admin/kit';
import MultiSelectField from '../components/MultiSelectField';
import Sheet from '../components/Sheet';
import StepNav from '../components/StepNav';
import { Screen, messageOf } from '../components/screen';
import { Alert, Field, SelectField } from '../components/ui';
import { SOURCES, TYPE_CODE, type SectionType, type Source } from '../shared/maturity';
import { Badge, EmptyState, FREQUENCIES, Facts, OpenRow, ScorePill, Section as Panel, SwitchRow, day, frequencyName, go, leave, panel, people, post, typeName, type Dashboard, type Program, type Row, type Section, type Site } from './maturityUi';

// Set-up: site, then its sections, then the programs that each section takes part in, with the people of each step.

type Props = { data: Dashboard; reload: () => void };
const useDirty = (dirty: boolean) => useEffect(() => { if (!dirty) return; const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [dirty]);
const usePeople = () => { const x = useLoad(() => post<{ users: Row[] }>('people'), []); const options = useMemo(() => (x.data?.users ?? []).map((u) => ({ value: String(u.id), label: String(u.name), disabled: false })), [x.data]); return { options, ready: !!x.data, error: x.error }; };

/** Appoints one or more people to one role. */
function AppointSheet({ title, note, label, value, required, onSave, onClose }: { title: string; note: string; label: string; value: string[]; required?: boolean; onSave: (uids: string[]) => Promise<void>; onClose: () => void }) {
    const [chosen, setChosen] = useState(value), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), staff = usePeople();
    async function save() { if (required && !chosen.length) { setProblem('Choose at least one person.'); return; } setBusy(true); setProblem(''); try { await onSave(chosen); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    return <Sheet title={title} onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button className='flex-1' busy={busy} disabled={!staff.ready} onClick={() => void save()}>Save</Button></>}>
        {(problem || staff.error) && <Alert tone='error'>{problem || staff.error}</Alert>}
        <p className='text-sm text-muted'>{note}</p>
        <MultiSelectField label={label} required={required} options={staff.options} value={chosen} disabled={!staff.ready} onChange={setChosen} />
    </Sheet>;
}
const Person = ({ label, value, onChange }: { label: string; value: string; onChange?: () => void }) => <div className='flex min-h-14 items-center gap-3 py-2'><div className='min-w-0 flex-1'><p className='text-xs text-muted'>{label}</p><p className='mt-0.5 break-words text-sm text-ink'>{value}</p></div>{onChange && <Button variant='secondary' onClick={onChange}>Change</Button>}</div>;

// ----- Organization: coordinator, section types, sites -----

export function SetupHome({ data, reload }: Props) {
    const [appoint, setAppoint] = useState(false), [purge, setPurge] = useState(false), sites = data.sites.filter((s) => s.canConfigure || s.whole || data.me.coordinator);
    const old = data.legacy && Object.values(data.legacy).some((n) => n > 0) ? data.legacy : null;
    return <>
        <Panel title='Organization'>
            <div className='divide-y divide-line'><Person label='Organization coordinator' value={people(data.names, data.coordinators)} onChange={data.me.superAdmin ? () => setAppoint(true) : undefined} /></div>
            {!data.coordinators.length && <Alert tone='info'>{data.me.superAdmin ? 'Appoint the organization coordinator first. That person manages the programs and appoints a coordinator for each site.' : 'The organization super admin appoints the organization coordinator first.'}</Alert>}
            {data.me.coordinator && <Button variant='secondary' onClick={() => go('types')}><ListPlus aria-hidden className='h-4 w-4' />Section types ({data.sectionTypes.length})</Button>}
        </Panel>
        <Panel title='Sites' note='Open a site to configure its sections and choose which ones are assessed.'>
            {sites.length ? <ul className='divide-y divide-line'>{sites.map((s) => { const on = s.sections.filter((x) => x.included).length; return <OpenRow key={s.id} title={s.name} detail={`Coordinator: ${people(data.names, s.coordinators)}`} right={<Badge tone={on ? 'brand' : 'muted'}>{`${on} of ${s.sections.length} sections assessed`}</Badge>} onClick={() => go('site', s.id)} />; })}</ul> : <EmptyState title='No site yet'>Sites are created under Organization design.</EmptyState>}
        </Panel>
        {old && <Panel title='Earlier whole-site records' note='From before sections were introduced. They no longer count in any score.'>
            <Facts items={[['Assessments', old.assessments], ['Site set-ups', old.configurations], ['Improvement actions', old.actions], ['Files', old.files]]} />
            <Button variant='danger' onClick={() => setPurge(true)}><Trash2 aria-hidden className='h-4 w-4' />Delete these records</Button>
        </Panel>}
        {appoint && <AppointSheet title='Organization coordinator' label='Coordinators' required note='Manages the programs for all sites, appoints the site coordinators, and assigns the assessor and the moderator of each assessment.' value={data.coordinators} onClose={() => setAppoint(false)} onSave={async (coordinators) => { await post('coordinators/save', { coordinators, revision: data.settingsRevision }); setAppoint(false); reload(); }} />}
        {purge && old && <PurgeSheet old={old} onClose={() => setPurge(false)} onDone={() => { setPurge(false); reload(); }} />}
    </>;
}
function PurgeSheet({ old, onClose, onDone }: { old: NonNullable<Dashboard['legacy']>; onClose: () => void; onDone: () => void }) {
    const [typed, setTyped] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    async function run() { setBusy(true); setProblem(''); try { const r = await post<{ left: number }>('legacy/purge', { confirm: typed.trim(), assessments: old.assessments, configurations: old.configurations }); if (r.left) { setProblem(`${r.left} records are left. Close this and run it again.`); setBusy(false); } else onDone(); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    return <Sheet title='Delete the whole-site records?' onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button variant='danger' className='flex-1' busy={busy} disabled={typed.trim() !== 'DELETE'} onClick={() => void run()}>Delete</Button></>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <Alert tone='warn'>This cannot be undone.</Alert>
        <p className='text-sm text-soft'>{old.assessments} assessments with their answers and saved copies, {old.configurations} site set-ups, {old.actions} improvement actions and {old.files} files are deleted. The audit trail stays.</p>
        <Field label='Type DELETE to confirm' required value={typed} autoCapitalize='characters' onChange={(e) => setTyped(e.target.value)} />
    </Sheet>;
}

export function TypesPage({ data, reload }: Props) {
    const [list, setList] = useState<SectionType[]>(data.sectionTypes), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [checked, setChecked] = useState(false);
    const dirty = JSON.stringify(list) !== JSON.stringify(data.sectionTypes), kept = new Set(data.sectionTypes.map((t) => t.code)), used = new Set(data.sites.flatMap((s) => s.sections.map((x) => x.type))); useDirty(dirty);
    const set = (i: number, change: Partial<SectionType>) => setList((l) => l.map((t, n) => (n === i ? { ...t, ...change } : t)));
    const wrong = (t: SectionType, i: number) => ({ code: !TYPE_CODE.test(t.code) ? '2 to 20 letters or digits' : list.some((x, n) => n !== i && x.code === t.code) ? 'Already used' : undefined, name: !t.name.trim() ? 'Give it a name' : undefined });
    async function save() { setChecked(true); if (list.some((t, i) => wrong(t, i).code || wrong(t, i).name)) { setProblem('Correct the marked fields, then save.'); return; } setBusy(true); setProblem(''); try { await post('types/save', { types: list, revision: data.settingsRevision }); reload(); go('setup'); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    return <Screen title='Section types' subtitle='They decide which extra criteria a section gets' onBack={() => void leave(dirty).then((ok) => { if (ok) go('setup'); })} actions={<Button busy={busy} disabled={!dirty} onClick={() => void save()}>Save</Button>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <ul className='space-y-2'>{list.map((t, i) => { const e = checked ? wrong(t, i) : {} as { code?: string; name?: string }; return <li key={i} className={panel + ' flex items-start gap-2'}>
            <div className='grid min-w-0 flex-1 grid-cols-[6rem_1fr] gap-2'><Field label='Code' value={t.code} disabled={kept.has(t.code) && data.sectionTypes[i]?.code === t.code} error={e.code} maxLength={20} onChange={(x) => set(i, { code: x.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} /><Field label='Name' value={t.name} error={e.name} maxLength={60} onChange={(x) => set(i, { name: x.target.value })} /></div>
            <button type='button' aria-label={`Remove ${t.name || 'this type'}`} title={used.has(t.code) ? 'A section uses this type' : 'Remove'} disabled={used.has(t.code)} onClick={() => setList((l) => l.filter((_, n) => n !== i))} className='mt-6 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted disabled:opacity-30'><Trash2 aria-hidden className='h-4 w-4' /></button>
        </li>; })}</ul>
        <Button variant='secondary' className='w-full' disabled={list.length >= 40} onClick={() => setList((l) => [...l, { code: '', name: '' }])}><Plus aria-hidden className='h-4 w-4' />Add a type</Button>
    </Screen>;
}

// ----- One site -----

export function SitePage({ data, reload, site }: Props & { site: Site }) {
    const [appoint, setAppoint] = useState<'coordinators' | 'sponsors' | ''>(''), [picking, setPicking] = useState(false);
    const done = site.sections.filter((s) => s.configured), left = site.sections.filter((s) => !s.configured);
    const row = (s: Section) => { const programs = Object.values(s.programs).filter((p) => p.included).length; return <OpenRow key={s.id} title={s.name} detail={s.configured ? `${typeName(data.sectionTypes, s.type)} · ${programs} ${programs === 1 ? 'program' : 'programs'} · Assessees: ${people(data.names, s.assessees)}` : 'Not configured'} right={s.configured ? <Badge tone={s.included ? 'brand' : 'muted'}>{s.included ? 'Assessed' : 'Not assessed'}</Badge> : undefined} onClick={() => go('section', s.id)} />; };
    return <Screen title={site.name} subtitle={site.path} onBack={() => go('setup')} actions={site.canConfigure && left.length ? <Button onClick={() => setPicking(true)}><Plus aria-hidden className='h-4 w-4' />Section</Button> : undefined}>
        <Panel title='People of this site'><div className='divide-y divide-line'>
            <Person label='Site coordinators' value={people(data.names, site.coordinators)} onChange={data.me.coordinator ? () => setAppoint('coordinators') : undefined} />
            <Person label='Program sponsors' value={people(data.names, site.sponsors)} onChange={site.canConfigure ? () => setAppoint('sponsors') : undefined} />
        </div>{!site.coordinators.length && <Alert tone='info'>{data.me.coordinator ? 'Appoint a site coordinator, who then configures the sections.' : 'The organization coordinator appoints a site coordinator first.'}</Alert>}</Panel>
        <Panel title={`Configured sections (${done.length} of ${site.sections.length})`} note='Each section marked as assessed gets its own assessments and score.'>
            {done.length ? <ul className='divide-y divide-line'>{done.map(row)}</ul> : <EmptyState title='No section is configured yet' action={site.canConfigure && left.length ? <Button onClick={() => setPicking(true)}>Configure a section</Button> : undefined}>{site.sections.length ? 'Give each section its type, people and programs.' : 'This site has no departments yet. Add them under Organization design.'}</EmptyState>}
        </Panel>
        {picking && <Sheet title='Choose a section' onClose={() => setPicking(false)}><p className='text-sm text-muted'>The departments directly below {site.name} that are not configured yet.</p><ul className='divide-y divide-line'>{left.map(row)}</ul></Sheet>}
        {appoint && <AppointSheet key={appoint} title={appoint === 'coordinators' ? 'Site coordinators' : 'Program sponsors'} label={appoint === 'coordinators' ? 'Coordinators' : 'Sponsors'} note={appoint === 'coordinators' ? 'Configure the sections, appoint champions, assessees and sponsors, and create the assessments of this site.' : 'See the results of this site and are told about overdue improvement actions. They decide nothing.'} value={site[appoint]} onClose={() => setAppoint('')} onSave={async (uids) => { await post('site/save', { siteId: site.id, revision: site.revision, [appoint]: uids }); setAppoint(''); reload(); }} />}
    </Screen>;
}

// ----- One section -----

type Plan = { code: string; champion: string; frequency: string; firstDate: string; target: string };
type Step = 'section' | 'people' | 'programs' | 'check';
export function SectionPage({ data, reload, section, site }: Props & { section: Section; site: Site }) {
    const offered = data.programs.filter((p) => p.enabled || section.programs[p.code]?.included);
    const [form, setForm] = useState(() => ({ type: section.type, included: section.configured ? section.included : true, assessees: section.assessees, programs: Object.entries(section.programs).filter(([, p]) => p.included).map(([code, p]): Plan => ({ code, champion: p.champion ?? '', frequency: p.frequency ?? 'quarterly', firstDate: p.firstDate ?? data.today, target: String(p.target ?? 3) })) }));
    const start = useRef(JSON.stringify(form)), dirty = JSON.stringify(form) !== start.current, [step, setStep] = useState<Step>('section'), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [issue, setIssue] = useState('');
    const staff = usePeople(), edit = site.canConfigure, set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change })), plan = (code: string, change: Partial<Plan>) => setForm((f) => ({ ...f, programs: f.programs.map((p) => (p.code === code ? { ...p, ...change } : p)) })); useDirty(dirty);
    const wrong = (p: Plan) => { const target = Number(p.target); return { champion: p.champion ? undefined : 'Choose a champion.', firstDate: /^\d{4}-\d{2}-\d{2}$/.test(p.firstDate) ? undefined : 'Choose a date.', target: p.target.trim() && target >= 1 && target <= 5 ? undefined : 'From 1 to 5' }; };
    const bad: Record<Step, boolean> = { section: !form.type, people: form.included && !form.assessees.length, programs: (form.included && !form.programs.length) || form.programs.some((p) => Object.values(wrong(p)).some(Boolean)), check: false };
    const steps: Array<{ key: Step; label: string }> = [{ key: 'section', label: 'Section type' }, { key: 'people', label: 'Assessees' }, { key: 'programs', label: 'Programs and champions' }, { key: 'check', label: 'Check and save' }], at = steps.findIndex((s) => s.key === step);
    const program = (code: string) => data.programs.find((p) => p.code === code), criteria = (p?: Program) => (p ? (form.type ? p.typeCounts?.[form.type] ?? 0 : p.sharedCount ?? 0) : 0);
    async function save() {
        setChecked(true); setIssue(''); const first = steps.find((s) => bad[s.key]); if (first) { setStep(first.key); setIssue('Correct the marked fields, then save.'); return; }
        setBusy(true); try { await post('section/save', { sectionId: section.id, revision: section.revision, type: form.type, included: form.included, assessees: form.assessees, programs: form.programs.map((p) => ({ ...p, target: Number(p.target) })) }); reload(); go('site', site.id); } catch (e) { setIssue(messageOf(e)); setBusy(false); }
    }
    const lead = form.programs.find((p) => p.champion)?.champion ?? '';
    const staffFor = (uid: string) => <><option value=''>Choose a person</option>{uid && !staff.options.some((o) => o.value === uid) && <option value={uid}>{data.names[uid] ?? 'No longer active'}</option>}{staff.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</>;
    return <Screen title={section.name} subtitle={site.name} onBack={() => void leave(dirty).then((ok) => { if (ok) go('site', site.id); })} actions={edit ? <Button busy={busy} disabled={section.configured && !dirty} onClick={() => void save()}>Save</Button> : undefined}>
        {(issue || staff.error) && edit && <Alert tone='error'>{issue || staff.error}</Alert>}
        {!edit && <Alert tone='info'>Only the site coordinator can change this section.</Alert>}
        {edit && <StepNav label='Section steps' current={step} onChange={(k) => setStep(k as Step)} steps={steps.map((s, i) => ({ ...s, state: bad[s.key] ? (checked ? 'open' : undefined) : i < at || section.configured ? 'done' : undefined }))} />}
        {edit && step === 'section' && <Panel title='Section type'>
            <SelectField label='What this section does' required value={form.type} error={checked && !form.type ? 'Choose a section type.' : undefined} hint='It gets the shared criteria and those written for this type.' onChange={(e) => set({ type: e.target.value })}><option value=''>Choose a type</option>{data.sectionTypes.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</SelectField>
            <SwitchRow label='Assess this section' hint='When off, the section stays configured but gets no assessments.' checked={form.included} onChange={(included) => set({ included })} />
        </Panel>}
        {edit && step === 'people' && <Panel title='Assessees'><MultiSelectField label='People who answer' required={form.included} options={staff.options} value={form.assessees} disabled={!staff.ready} hint='They answer the criteria of every program here and add the evidence.' onChange={(assessees) => set({ assessees })} />{checked && bad.people && <Alert tone='error'>Choose at least one assessee.</Alert>}</Panel>}
        {edit && step === 'programs' && <Panel title='Programs and champions' note='Choose the programs of this section. Each one needs a champion.'>
            {checked && form.included && !form.programs.length && <Alert tone='error'>Choose at least one program.</Alert>}
            {offered.length ? <ul className='space-y-3'>{offered.map((p) => { const x = form.programs.find((y) => y.code === p.code), e = x && checked ? wrong(x) : {} as ReturnType<typeof wrong>; return <li key={p.code} className={x ? 'space-y-3 rounded-xl border border-brand/40 p-2' : ''}>
                <SwitchRow label={p.name} hint={`${criteria(p)} ${criteria(p) === 1 ? 'criterion' : 'criteria'} for this section`} checked={!!x} onChange={(on) => set({ programs: on ? [...form.programs, { code: p.code, champion: lead, frequency: form.programs[0]?.frequency ?? 'quarterly', firstDate: form.programs[0]?.firstDate ?? data.today, target: '3' }] : form.programs.filter((y) => y.code !== p.code) })} />
                {x && <div className='grid gap-3 px-1 pb-1 sm:grid-cols-2'>
                    <SelectField label='Champion' required value={x.champion} error={e.champion} disabled={!staff.ready} onChange={(v) => plan(p.code, { champion: v.target.value })}>{staffFor(x.champion)}</SelectField>
                    <SelectField label='Assessed' required value={x.frequency} onChange={(v) => plan(p.code, { frequency: v.target.value })}>{FREQUENCIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
                    <Field label='First assessment due' type='date' required value={x.firstDate} error={e.firstDate} onChange={(v) => plan(p.code, { firstDate: v.target.value })} />
                    <Field label='Target level' type='number' inputMode='decimal' min={1} max={5} step={0.1} required value={x.target} error={e.target} hint={wrong(x).target ? 'From 1 to 5' : `${Number(x.target)}/5 · ${Math.round(Number(x.target) * 20)}%`} onChange={(v) => plan(p.code, { target: v.target.value })} />
                </div>}
            </li>; })}</ul> : <EmptyState title='No program is enabled'>The organization coordinator enables programs first.</EmptyState>}
        </Panel>}
        {(step === 'check' || !edit) && <><Panel title={edit ? 'Check before you save' : 'Section'}><Facts items={[['Type', form.type ? typeName(data.sectionTypes, form.type) : 'Not chosen'], ['Assessed', form.included ? 'Yes' : 'No'], ['Assessees', people(Object.fromEntries([...Object.entries(data.names), ...staff.options.map((o) => [o.value, o.label])]), form.assessees)], ['Programs', form.programs.length]]} /></Panel>
            {form.programs.map((p) => <Panel key={p.code} title={program(p.code)?.name ?? p.code} right={<span className='text-sm'><ScorePill score={section.programs[p.code]?.latest?.score} /></span>}><Facts items={[['Champion', staff.options.find((o) => o.value === p.champion)?.label ?? data.names[p.champion] ?? 'Not chosen'], ['Assessed', frequencyName(p.frequency)], ['Next due', day(section.programs[p.code]?.nextDate ?? p.firstDate)], ['Target', `${p.target}/5`]]} /></Panel>)}</>}
        {edit && <div className='flex justify-between gap-2'><Button variant='secondary' disabled={at <= 0} onClick={() => setStep(steps[at - 1].key)}>Previous</Button>{at < steps.length - 1 ? <Button variant='secondary' onClick={() => setStep(steps[at + 1].key)}>Next</Button> : <Button busy={busy} disabled={section.configured && !dirty} onClick={() => void save()}>Save section</Button>}</div>}
        {!edit && data.me.coordinator && <p className='flex items-center gap-2 text-xs text-muted'><UserCog aria-hidden className='h-4 w-4' />Appoint yourself as site coordinator if you need to change it.</p>}
    </Screen>;
}

// ----- A new assessment -----

export function CreatePage({ data, reload, sectionId = '' }: Props & { sectionId?: string }) {
    const places = data.sites.filter((s) => s.canConfigure).flatMap((s) => s.sections.filter((x) => x.included));
    const free = (s?: Section) => Object.entries(s?.programs ?? {}).filter(([code, p]) => p.included && !p.createdRunId && data.programs.find((x) => x.code === code)?.enabled);
    const next = (s?: Section) => free(s).filter(([, p]) => !p.openRunId).sort((a, b) => String(a[1].nextDate).localeCompare(String(b[1].nextDate)))[0]?.[0] ?? '';
    const [section, setSection] = useState(() => (places.some((p) => p.id === sectionId) ? sectionId : places.length === 1 ? places[0].id : '')), place = places.find((p) => p.id === section);
    const [code, setCode] = useState(() => next(place)), setup = place?.programs[code], [due, setDue] = useState(''), [source, setSource] = useState<Source>('new'), [begin, setBegin] = useState(true), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const possible: Record<Source, string> = { new: '', last: setup?.latest ? '' : 'No archived assessment yet.', current: setup?.openRunId ? '' : 'No assessment is open now.', review: setup?.review ? '' : 'No reviewed assessment yet.' };
    const dueDate = due || String(setup?.nextDate ?? '') || data.today, canBegin = !!setup && !setup.openRunId;
    useEffect(() => { if (possible[source]) setSource('new'); }, [section, code]);
    const errors = { section: section ? undefined : 'Choose a section.', code: code && setup ? undefined : 'Choose a program.' };
    async function save() {
        setChecked(true); if (errors.section || errors.code) return; setBusy(true); setProblem('');
        try { const r = await post<{ id: string }>('create', { sectionId: section, programCode: code, dueDate, source }); if (begin && canBegin) await post('start', { id: r.id }); reload(); go('assessment', r.id); } catch (e) { setProblem(messageOf(e)); setBusy(false); reload(); }
    }
    return <Screen title='New assessment' onBack={() => go('assessments')} actions={<Button busy={busy} disabled={!places.length} onClick={() => void save()}>Create</Button>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        {!places.length ? <EmptyState title='No section to assess'>Configure a section of your site first, and mark it as assessed.</EmptyState> : <>
            <Panel title='What is assessed'><div className='grid gap-3 sm:grid-cols-3'>
                <SelectField label='Section' required value={section} error={checked ? errors.section : undefined} onChange={(e) => { const id = e.target.value; setSection(id); setCode(next(places.find((p) => p.id === id))); setDue(''); }}><option value=''>Choose a section</option>{places.map((p) => <option key={p.id} value={p.id}>{`${p.name}, ${p.siteName}`}</option>)}</SelectField>
                <SelectField label='Program' required value={code} disabled={!place} error={checked ? errors.code : undefined} hint={place && !free(place).length ? 'Every program here already has a prepared assessment.' : undefined} onChange={(e) => { setCode(e.target.value); setDue(''); }}><option value=''>Choose a program</option>{free(place).map(([k]) => <option key={k} value={k}>{data.programs.find((p) => p.code === k)?.name ?? k}</option>)}</SelectField>
                <Field label='Due date' type='date' required value={dueDate} hint='The assessor is assigned on this date.' onChange={(e) => setDue(e.target.value)} />
            </div></Panel>
            <Panel title='Start from' note='Copied answers are only a proposal. The section or the assessor confirms each one.'><div role='radiogroup' aria-label='Start from' className='grid gap-2 sm:grid-cols-2'>{(Object.keys(SOURCES) as Source[]).map((k) => <button key={k} type='button' role='radio' aria-checked={source === k} disabled={!!possible[k]} onClick={() => setSource(k)} className={`min-h-16 rounded-xl border p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50 ${source === k ? 'border-brand bg-brand/10' : 'border-line bg-panel'}`}><span className='block text-sm font-semibold text-ink'>{SOURCES[k][0]}</span><span className='mt-0.5 block text-xs text-muted'>{possible[k] || SOURCES[k][1]}</span></button>)}</div></Panel>
            {setup && (canBegin ? <SwitchRow label='Start it now' hint='The section can answer straight away. When off, it stays Created.' checked={begin} onChange={setBegin} /> : <Alert tone='info'>An assessment of this program is still open, so this one stays Created until that one is archived.</Alert>)}
        </>}
    </Screen>;
}
