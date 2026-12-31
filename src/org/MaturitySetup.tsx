import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, CopyCheck, ListPlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button, useLoad } from '../admin/kit';
import MultiSelectField from '../components/MultiSelectField';
import Sheet from '../components/Sheet';
import StepNav from '../components/StepNav';
import { Screen, messageOf } from '../components/screen';
import { Alert, Field, SelectField } from '../components/ui';
import { SOURCES, TYPE_CODE, type SectionType, type Source } from '../shared/maturity';
import { Badge, EmptyState, Hero, PEOPLE_MARK, SITE_MARK, SelectAll, Tick, Tile, programMark, tint, tintInk, typeMark, percent, byDepartment, placeName, FREQUENCIES, Facts, OpenRow, ScorePill, Section as Panel, SwitchRow, day, frequencyName, go, leave, panel, people, post, typeName, type Dashboard, type Program, type Row, type Section, type Site } from './maturityUi';

// Two separate processes. Sections: which sections of a site are assessed, on which programs and when.
// People: who coordinates, answers, leads and sponsors. Neither one asks for the other's fields.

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

// ----- Sections: what is assessed -----

export function SetupHome({ data, reload }: Props) {
    const [purge, setPurge] = useState(false), old = data.legacy && Object.values(data.legacy).some((n) => n > 0) ? data.legacy : null;
    return <>
        {data.sites.length > 0 && <Hero mark={SITE_MARK} title='Cost centers assessed' part={data.sites.reduce((n, s) => n + s.sections.filter((x) => x.included).length, 0)} whole={data.sites.reduce((n, s) => n + s.sections.length, 0)} unit='cost centers' />}
        <Panel title='Sites' note='Open a site to choose which of its cost centers are assessed.' right={data.me.coordinator ? <Button variant='secondary' onClick={() => go('types')}><ListPlus aria-hidden className='h-4 w-4' />Types of work</Button> : undefined}>
            {data.sites.length ? <ul className='divide-y divide-line'>{data.sites.map((s) => { const on = s.sections.filter((x) => x.included).length; return <OpenRow key={s.id} mark={SITE_MARK} title={s.name} detail={s.path} right={<Badge tone={on ? 'brand' : 'muted'}>{`${on} of ${s.sections.length} assessed · ${percent(on, s.sections.length)}%`}</Badge>} onClick={() => go('site', s.id)} />; })}</ul> : <EmptyState title='No site with cost centers'>Add cost centers to a department of the site under Organization design. They then appear here.</EmptyState>}
        </Panel>
        {old && <Panel title='Earlier records' note='Made for a whole site or department. They count in no score. Configure the cost centers first: they take over the settings of their department.'>
            <Facts items={[['Assessments', old.assessments], ['Set-ups', old.configurations], ['Improvement actions', old.actions], ['Files', old.files]]} />
            <Button variant='danger' onClick={() => setPurge(true)}><Trash2 aria-hidden className='h-4 w-4' />Delete these records</Button>
        </Panel>}
        {purge && old && <PurgeSheet old={old} onClose={() => setPurge(false)} onDone={() => { setPurge(false); reload(); }} />}
    </>;
}
function PurgeSheet({ old, onClose, onDone }: { old: NonNullable<Dashboard['legacy']>; onClose: () => void; onDone: () => void }) {
    const [typed, setTyped] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    async function run() { setBusy(true); setProblem(''); try { const r = await post<{ left: number }>('legacy/purge', { confirm: typed.trim(), assessments: old.assessments, configurations: old.configurations }); if (r.left) { setProblem(`${r.left} records are left. Close this and run it again.`); setBusy(false); } else onDone(); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    return <Sheet title='Delete the earlier records?' onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button variant='danger' className='flex-1' busy={busy} disabled={typed.trim() !== 'DELETE'} onClick={() => void run()}>Delete</Button></>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <Alert tone='warn'>This cannot be undone.</Alert>
        <p className='text-sm text-soft'>{old.assessments} assessments with their answers and saved copies, {old.configurations} set-ups, {old.actions} improvement actions and {old.files} files are deleted. The audit trail stays.</p>
        <Field label='Type DELETE to confirm' required value={typed} autoCapitalize='characters' onChange={(e) => setTyped(e.target.value)} />
    </Sheet>;
}

export function TypesPage({ data, reload }: Props) {
    const [list, setList] = useState<SectionType[]>(data.sectionTypes), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [checked, setChecked] = useState(false);
    const dirty = JSON.stringify(list) !== JSON.stringify(data.sectionTypes), kept = new Set(data.sectionTypes.map((t) => t.code)), used = new Set(data.sites.flatMap((s) => s.sections.map((x) => x.type))); useDirty(dirty);
    const set = (i: number, change: Partial<SectionType>) => setList((l) => l.map((t, n) => (n === i ? { ...t, ...change } : t)));
    const wrong = (t: SectionType, i: number) => ({ code: !TYPE_CODE.test(t.code) ? '2 to 20 letters or digits' : list.some((x, n) => n !== i && x.code === t.code) ? 'Already used' : undefined, name: !t.name.trim() ? 'Give it a name' : undefined });
    async function save() { setChecked(true); if (list.some((t, i) => wrong(t, i).code || wrong(t, i).name)) { setProblem('Correct the marked fields, then save.'); return; } setBusy(true); setProblem(''); try { await post('types/save', { types: list, revision: data.settingsRevision }); reload(); go('setup'); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    return <Screen title='Types of work' subtitle='They decide which extra criteria a cost center gets' onBack={() => void leave(dirty).then((ok) => { if (ok) go('setup'); })} actions={<Button busy={busy} disabled={!dirty} onClick={() => void save()}>Save</Button>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <ul className='space-y-2'>{list.map((t, i) => { const e = checked ? wrong(t, i) : {} as { code?: string; name?: string }; return <li key={i} className={panel + ' flex items-start gap-2'}>
            <div className='grid min-w-0 flex-1 grid-cols-[6rem_1fr] gap-2'><Field label='Code' value={t.code} disabled={kept.has(t.code) && data.sectionTypes[i]?.code === t.code} error={e.code} maxLength={20} onChange={(x) => set(i, { code: x.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} /><Field label='Name' value={t.name} error={e.name} maxLength={60} onChange={(x) => set(i, { name: x.target.value })} /></div>
            <button type='button' aria-label={`Remove ${t.name || 'this type'}`} title={used.has(t.code) ? 'A cost center uses this type' : 'Remove'} disabled={used.has(t.code)} onClick={() => setList((l) => l.filter((_, n) => n !== i))} className='mt-6 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted disabled:opacity-30'><Trash2 aria-hidden className='h-4 w-4' /></button>
        </li>; })}</ul>
        <Button variant='secondary' className='w-full' disabled={list.length >= 40} onClick={() => setList((l) => [...l, { code: '', name: '' }])}><Plus aria-hidden className='h-4 w-4' />Add a type</Button>
    </Screen>;
}

/** A first guess of the type of work from the name of a cost center, always shown for a check. */
const HINTS: Array<[RegExp, string]> = [[/store|warehouse|depot/i, 'WHS'], [/water|utilit|boiler|steam|power|compress|effluent/i, 'UTL'], [/lab/i, 'LAB'], [/quality/i, 'QLT'], [/mainten|workshop|engineering/i, 'MNT'], [/logistic|transport|fleet|dispatch/i, 'LOG'], [/procure|purchas/i, 'PRC'], [/plan+ing|schedul/i, 'PLN'], [/safety|environment/i, 'HSE'], [/human|people|payroll/i, 'HRM'], [/financ|account/i, 'FIN'], [/sales|customer|market/i, 'SAL'], [/\bit\b|\bict\b|information tech/i, 'ICT'], [/line|plant|process|production|manufactur|packing|bottling|filling/i, 'MFG']];
const guess = (types: SectionType[], name: string) => { const code = HINTS.find(([r]) => r.test(name))?.[1]; return code && types.some((t) => t.code === code) ? code : ''; };
type SetupSource = { key: string; label: string; type: string; plans: Array<[string, Row]> };
/** What can be copied: the set-up of a cost center, and an earlier one that was made for a whole department. */
function setupSources(data: Dashboard, site: Site): SetupSource[] {
    const on = (list: Array<[string, Row]>) => list.filter(([code]) => data.programs.find((p) => p.code === code)?.enabled), out = new Map<string, SetupSource>();
    for (const s of site.sections) if (s.takeOver) out.set('d:' + s.department, { key: 'd:' + s.department, label: `${s.takeOver.name}, earlier set-up`, type: s.takeOver.type, plans: on(Object.entries(s.takeOver.programs)) });
    for (const s of site.sections) if (s.configured) out.set(s.id, { key: s.id, label: placeName(s), type: s.type, plans: on(Object.entries(s.programs).filter(([, p]) => p.included)) });
    return [...out.values()].filter((x) => x.plans.length);
}
/** Saves one after the other, so that each cost center is checked and audited by itself; what fails stays chosen. */
function useBulk(run: (s: Section) => Promise<unknown>, reload: () => void) {
    const [at, setAt] = useState(0), [busy, setBusy] = useState(false), [failed, setFailed] = useState<Record<string, string>>({});
    async function start(list: Section[]) { setBusy(true); setFailed({}); const wrong: Record<string, string> = {}; for (const [i, s] of list.entries()) { setAt(i + 1); try { await run(s); } catch (e) { wrong[s.id] = messageOf(e); } } setFailed(wrong); setBusy(false); reload(); return Object.keys(wrong); }
    return { at, busy, failed, start };
}
function CopySheet({ data, reload, site, chosen, from, onClose, onDone }: Props & { site: Site; chosen: string[]; from?: string; onClose: () => void; onDone: (count: number) => void }) {
    const sources = setupSources(data, site), [key, setKey] = useState(from && sources.some((x) => x.key === from) ? from : sources[0]?.key ?? ''), source = sources.find((x) => x.key === key);
    const [picked, setPicked] = useState(chosen), [types, setTypes] = useState<Record<string, string>>({}), [checked, setChecked] = useState(false);
    const places = site.sections.filter((s) => s.id !== key), list = places.filter((s) => picked.includes(s.id)), typeOf = (s: Section) => types[s.id] ?? (s.configured && s.type ? s.type : guess(data.sectionTypes, s.name) || source?.type || '');
    const bulk = useBulk((s) => post('section/save', { sectionId: s.id, revision: s.revision, type: typeOf(s), included: true, programs: (source?.plans ?? []).map(([code, p]) => ({ code, frequency: p.frequency, firstDate: p.firstDate, target: Number(p.target) })) }), reload);
    async function save() { setChecked(true); if (!source || !list.length || list.some((s) => !typeOf(s))) return; const left = await bulk.start(list); if (left.length) setPicked(left); else onDone(list.length); }
    const replaced = list.filter((s) => s.configured).length;
    return <Sheet title='Copy a set-up' onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={bulk.busy} onClick={onClose}>Cancel</Button><Button className='flex-1' disabled={bulk.busy || !source || !list.length} onClick={() => void save()}>{bulk.busy ? `Saving ${bulk.at} of ${list.length}…` : `Save for ${list.length}`}</Button></>}>
        {Object.keys(bulk.failed).length > 0 && <Alert tone='error'>{Object.keys(bulk.failed).length} could not be saved. The reason is shown below. The others are done.</Alert>}
        {sources.length ? <SelectField label='Copy from' required value={key} disabled={bulk.busy} hint={source ? `${source.plans.length} ${source.plans.length === 1 ? 'program' : 'programs'} with frequency, date and target. No people are copied.` : undefined} onChange={(e) => setKey(e.target.value)}>{sources.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</SelectField> : <Alert tone='info'>Configure one cost center first. You can then copy it to the others.</Alert>}
        {replaced > 0 && <Alert tone='warn'>{replaced} of these {replaced === 1 ? 'is' : 'are'} already configured. The programs and schedule there are replaced.</Alert>}
        <SelectAll chosen={list.length} total={places.length} onChange={(all) => setPicked(all ? places.map((s) => s.id) : [])} />
        <ul className='divide-y divide-line'>{places.map((s) => { const on = picked.includes(s.id); return <li key={s.id} className='py-1'><div className='flex items-center'><Tick label={placeName(s)} checked={on} disabled={bulk.busy} onChange={(v) => setPicked((l) => (v ? [...l, s.id] : l.filter((x) => x !== s.id)))} /><Tile mark={typeMark(typeOf(s))} off={!on} small /><div className='min-w-0 flex-1 pl-3'><p className='break-words text-sm font-semibold text-ink'>{placeName(s)}</p><p className='text-xs text-muted'>{[s.department, s.configured ? 'Configured' : 'Not configured'].filter(Boolean).join(' · ')}</p></div></div>
            {on && <div className='pb-2 pl-11'><SelectField label='Type of work' required value={typeOf(s)} disabled={bulk.busy} error={checked && !typeOf(s) ? 'Choose a type of work.' : undefined} onChange={(e) => { const v = e.target.value; setTypes((t) => ({ ...t, [s.id]: v })); }}><option value=''>Choose a type</option>{data.sectionTypes.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</SelectField></div>}
            {bulk.failed[s.id] && <p className='mems-error pb-2 pl-11 text-xs'>{bulk.failed[s.id]}</p>}</li>; })}</ul>
        <p className='text-xs text-muted'>The type of work is suggested from the name. Check it before you save.</p>
    </Sheet>;
}

export function SitePage({ data, reload, site }: Props & { site: Site }) {
    const [picked, setPicked] = useState<string[]>([]), [copy, setCopy] = useState<{ ids: string[]; from?: string } | null>(null), [notice, setNotice] = useState('');
    const all = site.sections, done = all.filter((s) => s.configured), left = all.filter((s) => !s.configured), sources = setupSources(data, site), edit = site.canConfigure, earlier = sources.find((x) => x.key.startsWith('d:'));
    const row = (s: Section) => { const n = Object.values(s.programs).filter((p) => p.included).length; return <OpenRow key={s.id} mark={typeMark(s.type)} off={!s.configured} tick={edit ? <Tick label={`Select ${placeName(s)}`} checked={picked.includes(s.id)} onChange={(v) => setPicked((l) => (v ? [...l, s.id] : l.filter((x) => x !== s.id)))} /> : undefined} title={placeName(s)} detail={s.configured ? `${typeName(data.sectionTypes, s.type)} · ${n} ${n === 1 ? 'program' : 'programs'}` : 'Not configured'} right={s.configured ? <Badge tone={s.included ? 'brand' : 'muted'}>{s.included ? 'Assessed' : 'Not assessed'}</Badge> : undefined} onClick={() => go('section', s.id)} />; };
    const grouped = (list: Section[]) => byDepartment(list).map((d) => <div key={d.name}>{d.name && <h3 className='mt-1 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold' style={{ background: tint(SITE_MARK[0], 14), color: tintInk(SITE_MARK[0]) }}>{d.name}</h3>}<ul className='divide-y divide-line'>{d.list.map(row)}</ul></div>);
    return <Screen title={site.name} subtitle='Cost centers' onBack={() => go('setup')} actions={edit && picked.length ? <Button onClick={() => setCopy({ ids: picked })}><Copy aria-hidden className='h-4 w-4' />Copy to {picked.length}</Button> : undefined}
        toolbar={edit && all.length > 1 ? <SelectAll chosen={picked.length} total={all.length} onChange={(on) => setPicked(on ? all.map((s) => s.id) : [])} /> : undefined}>
        {notice && <Alert tone='success'>{notice}</Alert>}
        <Hero mark={SITE_MARK} title='Configured' part={done.length} whole={all.length} unit='cost centers'>
            {edit && left.length > 0 && sources.length > 0 && <Button className='w-full sm:w-auto' onClick={() => setCopy({ ids: left.map((s) => s.id), from: earlier?.key })}><CopyCheck aria-hidden className='h-4 w-4' />{(earlier ? `Adopt ${earlier.label.split(',')[0]} for ` : 'Copy a set-up to ') + (left.length === 1 ? 'the last one' : `all ${left.length}`)}</Button>}
        </Hero>
        {left.length > 0 && <Panel title={`To configure (${left.length})`}>{grouped(left)}</Panel>}
        <Panel title={`Configured cost centers (${done.length} of ${all.length})`} note='Each cost center marked as assessed gets its own assessments and score.'>{done.length ? grouped(done) : <EmptyState title='None yet'>Open a cost center and give it its type and programs.</EmptyState>}</Panel>
        {copy && <CopySheet data={data} reload={reload} site={site} chosen={copy.ids} from={copy.from} onClose={() => setCopy(null)} onDone={(n) => { setCopy(null); setPicked([]); setNotice(`${n} ${n === 1 ? 'cost center is' : 'cost centers are'} configured. Appoint the people under People.`); }} />}
    </Screen>;
}

type Plan = { code: string; frequency: string; firstDate: string; target: string };
type Step = 'section' | 'programs' | 'check';
/** Frequency, first date and target of one program. */
function PlanSheet({ name, mark, value, onSave, onClose }: { name: string; mark: ReturnType<typeof programMark>; value: Plan; onSave: (v: Plan) => void; onClose: () => void }) {
    const [v, setV] = useState(value), [checked, setChecked] = useState(false), e = planErrors(v);
    return <Sheet title={name} onClose={onClose} footer={<Button className='flex-1' onClick={() => { setChecked(true); if (!e.firstDate && !e.target) onSave(v); }}>Done</Button>}><div className='flex items-center gap-3'><Tile mark={mark} /><p className='text-sm text-muted'>When it is assessed here, and the level to reach.</p></div><PlanFields value={v} errors={checked ? e : {}} onChange={(x) => setV((o) => ({ ...o, ...x }))} /></Sheet>;
}
const planErrors = (p: Pick<Plan, 'firstDate' | 'target'>) => { const target = Number(p.target); return { firstDate: /^\d{4}-\d{2}-\d{2}$/.test(p.firstDate) ? undefined : 'Choose a date.', target: p.target.trim() && target >= 1 && target <= 5 ? undefined : 'From 1 to 5' }; };
function PlanFields({ value, errors, onChange }: { value: Omit<Plan, 'code'>; errors: { firstDate?: string; target?: string }; onChange: (v: Partial<Plan>) => void }) {
    return <div className='grid gap-3 sm:grid-cols-3'>
        <SelectField label='Assessed' required value={value.frequency} onChange={(e) => onChange({ frequency: e.target.value })}>{FREQUENCIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
        <Field label='First assessment due' type='date' required value={value.firstDate} error={errors.firstDate} onChange={(e) => onChange({ firstDate: e.target.value })} />
        <Field label='Target level' type='number' inputMode='decimal' min={1} max={5} step={0.1} required value={value.target} error={errors.target} hint={planErrors(value).target ? 'From 1 to 5' : `${Number(value.target)}/5 · ${Math.round(Number(value.target) * 20)}%`} onChange={(e) => onChange({ target: e.target.value })} />
    </div>;
}
export function SectionPage({ data, reload, section, site }: Props & { section: Section; site: Site }) {
    const offered = data.programs.filter((p) => p.enabled || section.programs[p.code]?.included);
    const from = section.configured ? null : section.takeOver;
    const [form, setForm] = useState(() => ({ type: from?.type ?? section.type, included: section.configured ? section.included : true, programs: Object.entries(from?.programs ?? section.programs).filter(([code, p]) => (from ? offered.some((x) => x.code === code) : p.included)).map(([code, p]): Plan => ({ code, frequency: p.frequency ?? 'quarterly', firstDate: p.firstDate ?? data.today, target: String(p.target ?? 3) })) }));
    const start = useRef(JSON.stringify(form)), dirty = JSON.stringify(form) !== start.current, [step, setStep] = useState<Step>('section'), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [issue, setIssue] = useState('');
    const edit = site.canConfigure, set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change })), plan = (code: string, change: Partial<Plan>) => setForm((f) => ({ ...f, programs: f.programs.map((p) => (p.code === code ? { ...p, ...change } : p)) })); useDirty(dirty);
    const wrong = planErrors, [open, setOpen] = useState(''), [copy, setCopy] = useState(false), [same, setSame] = useState<Omit<Plan, 'code'>>(() => ({ frequency: form.programs[0]?.frequency ?? 'quarterly', firstDate: form.programs[0]?.firstDate ?? data.today, target: form.programs[0]?.target ?? '3' })), [applied, setApplied] = useState('');
    const choose = (codes: string[]) => { setApplied(''); setForm((f) => ({ ...f, programs: codes.map((code) => f.programs.find((p) => p.code === code) ?? { code, ...same }) })); };
    const bad: Record<Step, boolean> = { section: !form.type, programs: (form.included && !form.programs.length) || form.programs.some((p) => Object.values(wrong(p)).some(Boolean)), check: false };
    const steps: Array<{ key: Step; label: string }> = [{ key: 'section', label: 'Type of work' }, { key: 'programs', label: 'Programs and schedule' }, { key: 'check', label: 'Check and save' }], at = steps.findIndex((s) => s.key === step);
    const program = (code: string) => data.programs.find((p) => p.code === code), criteria = (p?: Program) => (p ? (form.type ? p.typeCounts?.[form.type] ?? 0 : p.sharedCount ?? 0) : 0);
    async function save() {
        setChecked(true); setIssue(''); const first = steps.find((s) => bad[s.key]); if (first) { setStep(first.key); setIssue('Correct the marked fields, then save.'); return; }
        setBusy(true); try { await post('section/save', { sectionId: section.id, revision: section.revision, type: form.type, included: form.included, programs: form.programs.map((p) => ({ ...p, target: Number(p.target) })) }); reload(); go('site', site.id); } catch (e) { setIssue(messageOf(e)); setBusy(false); }
    }
    return <Screen title={placeName(section)} subtitle={[section.department, site.name].filter(Boolean).join(', ')} onBack={() => void leave(dirty).then((ok) => { if (ok) go('site', site.id); })} actions={edit ? <Button busy={busy} disabled={section.configured && !dirty} onClick={() => void save()}>Save</Button> : undefined}>
        {issue && <Alert tone='error'>{issue}</Alert>}
        {from && edit && <Alert tone='info'>Filled in from your earlier set-up of {from.name}. Change what is different here, then save.</Alert>}
        {!edit && <Alert tone='info'>Only the site coordinator can change this cost center.</Alert>}
        {edit && <StepNav label='Cost center steps' current={step} onChange={(k) => setStep(k as Step)} steps={steps.map((s, i) => ({ ...s, state: bad[s.key] ? (checked ? 'open' : undefined) : i < at || section.configured ? 'done' : undefined }))} />}
        {edit && step === 'section' && <Panel title='Type of work' mark={form.type ? typeMark(form.type) : undefined}>
            <SelectField label='What this cost center does' required value={form.type} error={checked && !form.type ? 'Choose a type of work.' : undefined} hint='It gets the shared criteria and those written for this type.' onChange={(e) => set({ type: e.target.value })}><option value=''>Choose a type</option>{data.sectionTypes.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</SelectField>
            <SwitchRow label='Assess this cost center' hint='When off, the cost center stays configured but gets no assessments.' checked={form.included} onChange={(included) => set({ included })} />
        </Panel>}
        {edit && step === 'programs' && (offered.length ? <>
            <Panel title='Same schedule for all' mark={SITE_MARK} note='Set it once for every selected program. You can still change each one.'>
                <PlanFields value={same} errors={wrong(same)} onChange={(v) => { setApplied(''); setSame((o) => ({ ...o, ...v })); }} />
                <Button variant='secondary' className='w-full sm:w-auto' disabled={!form.programs.length || !!wrong(same).firstDate || !!wrong(same).target} onClick={() => { set({ programs: form.programs.map((p) => ({ code: p.code, ...same })) }); setApplied(`Applied to ${form.programs.length} ${form.programs.length === 1 ? 'program' : 'programs'}.`); }}><CopyCheck aria-hidden className='h-4 w-4' />Apply to all {form.programs.length}</Button>
                {applied && <p role='status' className='text-sm text-soft'>{applied}</p>}
            </Panel>
            <Panel title='Programs'>
                <SelectAll chosen={form.programs.length} total={offered.length} onChange={(all) => choose(all ? offered.map((p) => p.code) : [])} />
                {checked && form.included && !form.programs.length && <Alert tone='error'>Choose at least one program.</Alert>}
                <ul className='space-y-2'>{offered.map((p) => { const x = form.programs.find((y) => y.code === p.code), off = x && Object.values(wrong(x)).some(Boolean); return <li key={p.code}>
                    <SwitchRow mark={programMark(p.code)} label={p.name} hint={`${criteria(p)} ${criteria(p) === 1 ? 'criterion' : 'criteria'} for this cost center`} checked={!!x} onChange={(on) => choose(on ? [...form.programs.map((y) => y.code), p.code] : form.programs.map((y) => y.code).filter((y) => y !== p.code))} />
                    {x && <button type='button' aria-label={`Change the schedule of ${p.name}`} onClick={() => setOpen(p.code)} className='flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-xs text-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><span className='min-w-0 flex-1'>{frequencyName(x.frequency)} · from {day(x.firstDate)} · target {x.target}/5</span>{checked && off && <Badge tone='danger'>Check</Badge>}<Pencil aria-hidden className='h-4 w-4 shrink-0' style={{ color: tintInk(programMark(p.code)[0]) }} /></button>}
                </li>; })}</ul>
            </Panel>
            {open && form.programs.some((p) => p.code === open) && <PlanSheet name={program(open)?.name ?? open} mark={programMark(open)} value={form.programs.find((p) => p.code === open)!} onClose={() => setOpen('')} onSave={(v) => { plan(open, v); setApplied(''); setOpen(''); }} />}
        </> : <Panel title='Programs'><EmptyState title='No program is enabled'>The organization coordinator enables programs first.</EmptyState></Panel>)}
        {(step === 'check' || !edit) && <><Panel title={edit ? 'Check before you save' : 'Cost center'} mark={form.type ? typeMark(form.type) : undefined}><Facts items={[['Type', form.type ? typeName(data.sectionTypes, form.type) : 'Not chosen'], ['Assessed', form.included ? 'Yes' : 'No']]} />{edit && section.configured && !dirty && site.sections.length > 1 && <Button variant='secondary' onClick={() => setCopy(true)}><Copy aria-hidden className='h-4 w-4' />Copy to other cost centers</Button>}</Panel>
            {form.programs.map((p) => <Panel key={p.code} mark={programMark(p.code)} title={program(p.code)?.name ?? p.code} right={<span className='text-sm'><ScorePill score={section.programs[p.code]?.latest?.score} /></span>}><Facts items={[['Assessed', frequencyName(p.frequency)], ['Next due', day(section.programs[p.code]?.nextDate ?? p.firstDate)], ['Target', `${p.target}/5`]]} /></Panel>)}</>}
        {edit && <div className='flex justify-between gap-2'><Button variant='secondary' disabled={at <= 0} onClick={() => setStep(steps[at - 1].key)}>Previous</Button>{at < steps.length - 1 ? <Button variant='secondary' onClick={() => setStep(steps[at + 1].key)}>Next</Button> : <Button busy={busy} disabled={section.configured && !dirty} onClick={() => void save()}>Save cost center</Button>}</div>}
        {copy && <CopySheet data={data} reload={reload} site={site} from={section.id} chosen={site.sections.filter((x) => !x.configured).map((x) => x.id)} onClose={() => setCopy(false)} onDone={() => { setCopy(false); go('site', site.id); }} />}
    </Screen>;
}

// ----- People: who does what. A process of its own, with its own pages and its own saving -----

const assessed = (site: Site) => site.sections.filter((s) => s.included);
const programsOf = (s: Section) => Object.entries(s.programs).filter(([, p]) => p.included);
/** People still to be appointed in a section: the assessees count as one, and each program needs its champion. */
export const peopleMissing = (s: Section) => (s.assessees.length ? 0 : 1) + programsOf(s).filter(([, p]) => !p.champion).length;
const Filled = ({ missing }: { missing: number }) => <Badge tone={missing ? 'warn' : 'brand'}>{missing ? `${missing} to appoint` : 'Complete'}</Badge>;

export function PeopleHome({ data, reload }: Props) {
    const [appoint, setAppoint] = useState(false);
    return <>
        <Panel title='Organization' mark={PEOPLE_MARK}>
            <Person label='Organization coordinator' value={people(data.names, data.coordinators)} onChange={data.me.superAdmin ? () => setAppoint(true) : undefined} />
            {!data.coordinators.length && <Alert tone='info'>{data.me.superAdmin ? 'Appoint the organization coordinator first. That person manages the programs and appoints a coordinator for each site.' : 'The organization super admin appoints the organization coordinator first.'}</Alert>}
        </Panel>
        <Panel title='Sites' note='Open a site to appoint its coordinators and sponsors, and the people of each cost center.'>
            {data.sites.length ? <ul className='divide-y divide-line'>{data.sites.map((s) => <OpenRow key={s.id} mark={SITE_MARK} title={s.name} detail={`Coordinator: ${people(data.names, s.coordinators)}`} right={<Filled missing={(s.coordinators.length ? 0 : 1) + assessed(s).reduce((n, x) => n + peopleMissing(x), 0)} />} onClick={() => go('site_people', s.id)} />)}</ul> : <EmptyState title='No site with cost centers'>Add cost centers to a department of the site under Organization design.</EmptyState>}
        </Panel>
        {appoint && <AppointSheet title='Organization coordinator' label='Coordinators' required note='Manages the programs for all sites, appoints the site coordinators, and assigns the assessor and the moderator of each assessment.' value={data.coordinators} onClose={() => setAppoint(false)} onSave={async (coordinators) => { await post('coordinators/save', { coordinators, revision: data.settingsRevision }); setAppoint(false); reload(); }} />}
    </>;
}

/** Appoints the people of one cost center in others too. A champion goes only to the programs that take part there. */
function CopyPeopleSheet({ data, reload, site, chosen, onClose, onDone }: Props & { site: Site; chosen: string[]; onClose: () => void; onDone: (count: number) => void }) {
    const list = assessed(site), sources = new Map<string, { label: string; assessees: string[]; champions: Record<string, string> }>();
    for (const s of list) if (s.takeOver?.assessees.length) sources.set('d:' + s.department, { label: `${s.takeOver.name}, earlier set-up`, assessees: s.takeOver.assessees, champions: Object.fromEntries(Object.entries(s.takeOver.programs).map(([k, p]) => [k, String(p.champion ?? '')])) });
    for (const s of list) if (s.assessees.length || programsOf(s).some(([, p]) => p.champion)) sources.set(s.id, { label: placeName(s), assessees: s.assessees, champions: Object.fromEntries(programsOf(s).map(([k, p]) => [k, String(p.champion ?? '')])) });
    const [key, setKey] = useState([...sources.keys()].find((k) => !chosen.includes(k)) ?? [...sources.keys()][0] ?? ''), source = sources.get(key), [picked, setPicked] = useState(chosen), [assessees, setAssessees] = useState(true), [champions, setChampions] = useState(true);
    const places = list.filter((s) => s.id !== key), targets = places.filter((s) => picked.includes(s.id));
    const bulk = useBulk((s) => post('section/people', { sectionId: s.id, revision: s.revision, assessees: assessees && source ? source.assessees : s.assessees, champions: Object.fromEntries(programsOf(s).map(([k, p]) => [k, (champions && source?.champions[k]) || String(p.champion ?? '')])) }), reload);
    async function save() { const left = await bulk.start(targets); if (left.length) setPicked(left); else onDone(targets.length); }
    return <Sheet title='Copy people' onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={bulk.busy} onClick={onClose}>Cancel</Button><Button className='flex-1' disabled={bulk.busy || !source || !targets.length || (!assessees && !champions)} onClick={() => void save()}>{bulk.busy ? `Saving ${bulk.at} of ${targets.length}…` : `Appoint in ${targets.length}`}</Button></>}>
        {Object.keys(bulk.failed).length > 0 && <Alert tone='error'>{Object.keys(bulk.failed).length} could not be saved. The reason is shown below. The others are done.</Alert>}
        {sources.size ? <SelectField label='Copy from' required value={key} disabled={bulk.busy} hint={source ? `Assessees: ${people(data.names, source.assessees)}` : undefined} onChange={(e) => setKey(e.target.value)}>{[...sources].map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</SelectField> : <Alert tone='info'>Appoint the people of one cost center first. You can then copy them to the others.</Alert>}
        <SwitchRow label='Assessees' hint='Replaces the assessees there.' checked={assessees} onChange={setAssessees} /><SwitchRow label='Champions' hint='Replaces the champion of each program that both have.' checked={champions} onChange={setChampions} />
        <SelectAll chosen={targets.length} total={places.length} onChange={(all) => setPicked(all ? places.map((s) => s.id) : [])} />
        <ul className='divide-y divide-line'>{places.map((s) => <li key={s.id} className='py-1'><div className='flex items-center'><Tick label={placeName(s)} checked={picked.includes(s.id)} disabled={bulk.busy} onChange={(v) => setPicked((l) => (v ? [...l, s.id] : l.filter((x) => x !== s.id)))} /><Tile mark={typeMark(s.type)} small /><p className='min-w-0 flex-1 break-words pl-3 text-sm font-semibold text-ink'>{placeName(s)}</p><Filled missing={peopleMissing(s)} /></div>{bulk.failed[s.id] && <p className='mems-error pb-2 pl-11 text-xs'>{bulk.failed[s.id]}</p>}</li>)}</ul>
    </Sheet>;
}

export function SitePeoplePage({ data, reload, site }: Props & { site: Site }) {
    const [picked, setPicked] = useState<string[]>([]), [copy, setCopy] = useState(false), [notice, setNotice] = useState('');
    const [appoint, setAppoint] = useState<'coordinators' | 'sponsors' | ''>(''), list = assessed(site);
    const complete = list.filter((s) => !peopleMissing(s)).length, edit = site.canConfigure;
    return <Screen title={site.name} subtitle='People' onBack={() => go('people')} actions={edit && picked.length ? <Button onClick={() => setCopy(true)}><Copy aria-hidden className='h-4 w-4' />Copy to {picked.length}</Button> : undefined} toolbar={edit && list.length > 1 ? <SelectAll chosen={picked.length} total={list.length} onChange={(on) => setPicked(on ? list.map((s) => s.id) : [])} /> : undefined}>
        {notice && <Alert tone='success'>{notice}</Alert>}
        {list.length > 0 && <Hero mark={PEOPLE_MARK} title='People complete' part={complete} whole={list.length} unit='cost centers' />}
        <Panel title='People of the site' mark={SITE_MARK}><div className='divide-y divide-line'>
            <Person label='Site coordinators' value={people(data.names, site.coordinators)} onChange={data.me.coordinator ? () => setAppoint('coordinators') : undefined} />
            <Person label='Program sponsors' value={people(data.names, site.sponsors)} onChange={site.canConfigure ? () => setAppoint('sponsors') : undefined} />
        </div>{!site.coordinators.length && <Alert tone='info'>{data.me.coordinator ? 'Appoint a site coordinator, who then appoints the people of each cost center.' : 'The organization coordinator appoints a site coordinator first.'}</Alert>}</Panel>
        <Panel title='People of the cost centers' note='Assessees answer for the cost center. Each program there has its own champion.'>
            {list.length ? <ul className='divide-y divide-line'>{list.map((s) => <OpenRow key={s.id} mark={typeMark(s.type)} tick={edit && list.length > 1 ? <Tick label={`Select ${placeName(s)}`} checked={picked.includes(s.id)} onChange={(v) => setPicked((l) => (v ? [...l, s.id] : l.filter((x) => x !== s.id)))} /> : undefined} title={placeName(s)} detail={`${s.department ? s.department + ' · ' : ''}Assessees: ${people(data.names, s.assessees)}`} right={<Filled missing={peopleMissing(s)} />} onClick={() => go('section_people', s.id)} />)}</ul> : <EmptyState title='No cost center is assessed yet'>They appear here once they are configured under Cost centers.</EmptyState>}
        </Panel>
        {copy && <CopyPeopleSheet data={data} reload={reload} site={site} chosen={picked} onClose={() => setCopy(false)} onDone={(n) => { setCopy(false); setPicked([]); setNotice(`People appointed in ${n} ${n === 1 ? 'cost center' : 'cost centers'}.`); }} />}
        {appoint && <AppointSheet key={appoint} title={appoint === 'coordinators' ? 'Site coordinators' : 'Program sponsors'} label={appoint === 'coordinators' ? 'Coordinators' : 'Sponsors'} note={appoint === 'coordinators' ? 'Configure the cost centers, appoint champions, assessees and sponsors, and create the assessments of this site.' : 'See the results of this site and are told about overdue improvement actions. They decide nothing.'} value={site[appoint]} onClose={() => setAppoint('')} onSave={async (uids) => { await post('site/save', { siteId: site.id, revision: site.revision, [appoint]: uids }); setAppoint(''); reload(); }} />}
    </Screen>;
}

export function SectionPeoplePage({ data, reload, section, site }: Props & { section: Section; site: Site }) {
    const programs = programsOf(section), staff = usePeople(), edit = site.canConfigure;
    const saved = { assessees: section.assessees, champions: Object.fromEntries(programs.map(([code, p]) => [code, String(p.champion ?? '')])) as Record<string, string> }, from = !section.assessees.length && programs.every(([, p]) => !p.champion) && section.takeOver?.assessees.length ? section.takeOver : null;
    const [form, setForm] = useState(() => (from ? { assessees: from.assessees, champions: Object.fromEntries(programs.map(([code]) => [code, String(from.programs[code]?.champion ?? '')])) as Record<string, string> } : saved));
    const start = useRef(JSON.stringify(saved)), dirty = JSON.stringify(form) !== start.current, [busy, setBusy] = useState(false), [issue, setIssue] = useState(''); useDirty(dirty);
    const choices = (uid: string) => <><option value=''>Nobody yet</option>{uid && !staff.options.some((o) => o.value === uid) && <option value={uid}>{data.names[uid] ?? 'No longer active'}</option>}{staff.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</>;
    async function save() { setBusy(true); setIssue(''); try { await post('section/people', { sectionId: section.id, revision: section.revision, ...form }); reload(); go('site_people', site.id); } catch (e) { setIssue(messageOf(e)); setBusy(false); } }
    return <Screen title={placeName(section)} subtitle={`${site.name} · People`} onBack={() => void leave(dirty).then((ok) => { if (ok) go('site_people', site.id); })} actions={edit ? <Button busy={busy} disabled={!dirty} onClick={() => void save()}>Save</Button> : undefined}>
        {(issue || (edit && staff.error)) && <Alert tone='error'>{issue || staff.error}</Alert>}
        {from && edit && <Alert tone='info'>Filled in from your earlier set-up of {from.name}. Nobody is appointed here until you save.</Alert>}
        {!edit && <Alert tone='info'>Only the site coordinator can appoint these people.</Alert>}
        <Panel title='Assessees' mark={PEOPLE_MARK} note='They answer the criteria of every program here and add the evidence.'>{edit ? <MultiSelectField label='People who answer' options={staff.options} value={form.assessees} disabled={!staff.ready} hint='At least one is needed before an assessment can start.' onChange={(assessees) => setForm((f) => ({ ...f, assessees }))} /> : <p className='text-sm'>{people(data.names, section.assessees)}</p>}</Panel>
        <Panel title='Champions' note='One person leads each program in this cost center. The same person can lead several.'>
            {edit && programs.length > 1 && <SelectField label='Same champion for all' value='' disabled={!staff.ready} hint='Fills in every program below. You can still change each one.' onChange={(e) => { const uid = e.target.value; if (uid) setForm((f) => ({ ...f, champions: Object.fromEntries(programs.map(([code]) => [code, uid])) })); }}><option value=''>Choose a person</option>{staff.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</SelectField>}
            <div className='grid gap-3 sm:grid-cols-2'>{programs.map(([code]) => { const name = data.programs.find((p) => p.code === code)?.name ?? code; return edit ? <SelectField key={code} label={name} value={form.champions[code] ?? ''} disabled={!staff.ready} onChange={(e) => { const uid = e.target.value; setForm((f) => ({ ...f, champions: { ...f.champions, [code]: uid } })); }}>{choices(form.champions[code] ?? '')}</SelectField> : <Person key={code} label={name} value={people(data.names, form.champions[code] ? [form.champions[code]] : [])} />; })}</div>
        </Panel>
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
    const dueDate = due || String(setup?.nextDate ?? '') || data.today, staffed = !!setup?.champion && !!place?.assessees.length, canBegin = !!setup && !setup.openRunId && staffed;
    useEffect(() => { if (possible[source]) setSource('new'); }, [section, code]);
    const errors = { section: section ? undefined : 'Choose a cost center.', code: code && setup ? undefined : 'Choose a program.' };
    async function save() {
        setChecked(true); if (errors.section || errors.code) return; setBusy(true); setProblem('');
        try { const r = await post<{ id: string }>('create', { sectionId: section, programCode: code, dueDate, source }); if (begin && canBegin) await post('start', { id: r.id }); reload(); go('assessment', r.id); } catch (e) { setProblem(messageOf(e)); setBusy(false); reload(); }
    }
    return <Screen title='New assessment' onBack={() => go('assessments')} actions={<Button busy={busy} disabled={!places.length} onClick={() => void save()}>Create</Button>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        {!places.length ? <EmptyState title='No cost center to assess'>Configure a cost center of your site first, and mark it as assessed.</EmptyState> : <>
            <Panel title='What is assessed'><div className='grid gap-3 sm:grid-cols-3'>
                <SelectField label='Cost center' required value={section} error={checked ? errors.section : undefined} onChange={(e) => { const id = e.target.value; setSection(id); setCode(next(places.find((p) => p.id === id))); setDue(''); }}><option value=''>Choose a cost center</option>{places.map((p) => <option key={p.id} value={p.id}>{[placeName(p), p.department, p.siteName].filter(Boolean).join(', ')}</option>)}</SelectField>
                <SelectField label='Program' required value={code} disabled={!place} error={checked ? errors.code : undefined} hint={place && !free(place).length ? 'Every program here already has a prepared assessment.' : undefined} onChange={(e) => { setCode(e.target.value); setDue(''); }}><option value=''>Choose a program</option>{free(place).map(([k]) => <option key={k} value={k}>{data.programs.find((p) => p.code === k)?.name ?? k}</option>)}</SelectField>
                <Field label='Due date' type='date' required value={dueDate} hint='The assessor is assigned on this date.' onChange={(e) => setDue(e.target.value)} />
            </div></Panel>
            <Panel title='Start from' note='Copied answers are only a proposal. The cost center or the assessor confirms each one.'><div role='radiogroup' aria-label='Start from' className='grid gap-2 sm:grid-cols-2'>{(Object.keys(SOURCES) as Source[]).map((k) => <button key={k} type='button' role='radio' aria-checked={source === k} disabled={!!possible[k]} onClick={() => setSource(k)} className={`min-h-16 rounded-xl border p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50 ${source === k ? 'border-brand bg-brand/10' : 'border-line bg-panel'}`}><span className='block text-sm font-semibold text-ink'>{SOURCES[k][0]}</span><span className='mt-0.5 block text-xs text-muted'>{possible[k] || SOURCES[k][1]}</span></button>)}</div></Panel>
            {setup && (canBegin ? <SwitchRow label='Start it now' hint='The cost center can answer straight away. When off, it stays Created.' checked={begin} onChange={setBegin} /> : <Alert tone='info'>{staffed ? 'An assessment of this program is still open, so this one stays Created until that one is archived.' : 'It stays Created until this cost center has an assessee and a champion for this program. Appoint them under People.'}</Alert>)}
        </>}
    </Screen>;
}
