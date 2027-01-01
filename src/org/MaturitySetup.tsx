import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, CopyCheck, ListPlus, Plus, Trash2, QrCode } from 'lucide-react';
import CodesSheet from './MaturityCodes';
import { Button, useLoad } from '../admin/kit';
import MultiSelectField from '../components/MultiSelectField';
import Sheet from '../components/Sheet';
import StepNav from '../components/StepNav';
import { Screen, messageOf } from '../components/screen';
import { Alert, Field, SelectField } from '../components/ui';
import { DEFAULT_KPI, FREQUENCY, frequencyIn, nextDue } from '../shared/maturityPlan';
import { percentOf, SOURCES, type SectionType, type Source } from '../shared/maturity';
import { Badge, EmptyState, Hero, SITE_MARK, SelectAll, Tick, Tile, programMark, tint, tintInk, typeMark, percent, byDepartment, placeName, Facts, OpenRow, ScorePill, Section as Panel, SwitchRow, day, go, leave, panel, post, typeName, useBulk, useDirty, type Dashboard, type Program, type Row, type Section, type Site } from './maturityUi';

// Which cost centers of a site are assessed, on which programs and when. Appointing people is a process of its own
// (MaturityPeople.tsx): neither one asks for the other's fields.

type Props = { data: Dashboard; reload: () => void };

// ----- Sections: what is assessed -----

export function SetupHome({ data, reload }: Props) {
    const [purge, setPurge] = useState(false), old = data.legacy && Object.values(data.legacy).some((n) => n > 0) ? data.legacy : null;
    return <>
        {data.sites.length > 0 && <Hero mark={SITE_MARK} title='Cost centers assessed' part={data.sites.reduce((n, s) => n + s.sections.filter((x) => x.included).length, 0)} whole={data.sites.reduce((n, s) => n + s.sections.length, 0)} unit='cost centers' />}
        <Panel title='Sites' note='Open a site to choose which of its cost centers are assessed.' right={data.me.coordinator ? <Button variant='secondary' onClick={() => go('types')}><ListPlus aria-hidden className='h-4 w-4' />Departments</Button> : undefined}>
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

/** The departments and how many criteria each one gets. MEMS keeps the list, so there is nothing to change here. */
export function TypesPage({ data }: Props) {
    const [find, setFind] = useState(''), [open, setOpen] = useState(''), want = find.trim().toLowerCase(), places = (code: string) => data.sites.flatMap((s) => s.sections.filter((x) => x.type === code)), shown = data.sectionTypes.filter((t) => `${t.code} ${t.name} ${t.description ?? ''}`.toLowerCase().includes(want)), one = data.sectionTypes.find((t) => t.code === open);
    return <Screen title='Departments' subtitle='Kept by MEMS, read only' onBack={() => go('setup')}>
        <Alert tone='info'>Each criterion is for certain departments, or for all. MEMS decides this for every organization, so results can be compared. You choose the department of each cost center.</Alert>
        <Field label='Search' value={find} onChange={(e) => setFind(e.target.value)} />
        {shown.length ? <ul className='divide-y divide-line'>{shown.map((t) => { const n = places(t.code).length; return <OpenRow key={t.code} mark={typeMark(t.code)} off={t.retired} title={t.name} detail={t.description || t.code} right={<Badge tone={t.retired ? 'warn' : n ? 'brand' : 'muted'}>{t.retired ? 'Retired' : `${n} ${n === 1 ? 'cost center' : 'cost centers'}`}</Badge>} onClick={() => setOpen(t.code)} />; })}</ul> : <EmptyState title='Nothing found'>Try another word.</EmptyState>}
        {one && <Sheet title={one.name} onClose={() => setOpen('')}>
            <Facts items={[['Code', one.code], ['What it does', one.description || 'Made by your organization earlier'], ['Criteria in all programs', one.criteria ?? 0], ['Cost centers', places(one.code).map(placeName).join(', ') || 'None']]} />
            {one.retired && <Alert tone='warn'>This department is not offered any more. Choose another one for its cost centers.</Alert>}
            <h3 className='text-sm font-semibold text-ink'>Criteria for each program</h3><Facts items={data.programs.map((p) => [p.name, `${p.typeCounts?.[one.code] ?? 0} of ${p.criterionCount} · ${percent(p.typeCounts?.[one.code] ?? 0, p.criterionCount)}%`] as [string, string])} />
        </Sheet>}
    </Screen>;
}

/** A first guess of the department from the name of a cost center, always shown for a check. */
const HINTS: Array<[RegExp, string]> = [[/store|warehouse|depot/i, 'WHS'], [/water|utilit|boiler|steam|power|compress|effluent/i, 'UTL'], [/lab/i, 'LAB'], [/quality/i, 'QLT'], [/mainten|workshop|engineering/i, 'MNT'], [/logistic|transport|fleet|dispatch/i, 'LOG'], [/procure|purchas/i, 'PRC'], [/plan+ing|schedul/i, 'PLN'], [/safety|environment/i, 'HSE'], [/human|people|payroll/i, 'HRM'], [/financ|account/i, 'FIN'], [/sales|customer|market/i, 'SAL'], [/\bit\b|\bict\b|information tech/i, 'ICT'], [/line|plant|process|production|manufactur|packing|bottling|filling/i, 'MFG']];
const guess = (types: SectionType[], name: string) => { const code = HINTS.find(([r]) => r.test(name))?.[1]; return code && types.some((t) => t.code === code) ? code : ''; };
type SetupSource = { key: string; label: string; type: string; without?: string[]; plans: Array<[string, Row]> };
/** What can be copied: the set-up of a cost center, and an earlier one that was made for a whole department. */
function setupSources(data: Dashboard, site: Site): SetupSource[] {
    const on = (list: Array<[string, Row]>) => list.filter(([code]) => data.programs.find((p) => p.code === code)?.enabled), out = new Map<string, SetupSource>();
    for (const s of site.sections) if (s.takeOver) out.set('d:' + s.department, { key: 'd:' + s.department, label: `${s.takeOver.name}, earlier set-up`, type: s.takeOver.type, plans: on(Object.entries(s.takeOver.programs)) });
    for (const s of site.sections) if (s.configured) out.set(s.id, { key: s.id, label: placeName(s), type: s.type, without: s.equipmentKnown ? s.without : undefined, plans: on(Object.entries(s.programs).filter(([, p]) => p.included)) });
    return [...out.values()].filter((x) => x.plans.length);
}
function CopySheet({ data, reload, site, chosen, from, onClose, onDone }: Props & { site: Site; chosen: string[]; from?: string; onClose: () => void; onDone: (count: number) => void }) {
    const sources = setupSources(data, site), [key, setKey] = useState(from && sources.some((x) => x.key === from) ? from : sources[0]?.key ?? ''), source = sources.find((x) => x.key === key);
    const [picked, setPicked] = useState(chosen), [types, setTypes] = useState<Record<string, string>>({}), [checked, setChecked] = useState(false);
    const places = site.sections.filter((s) => s.id !== key), list = places.filter((s) => picked.includes(s.id)), typeOf = (s: Section) => types[s.id] ?? (s.configured && s.type ? s.type : guess(data.sectionTypes, s.name) || source?.type || '');
    const bulk = useBulk((s) => post('section/save', { sectionId: s.id, revision: s.revision, type: typeOf(s), ...(source?.without ? { without: source.without } : {}), included: true, programs: (source?.plans ?? []).map(([code]) => ({ code })) }), reload);
    async function save() { setChecked(true); if (!source || !list.length || list.some((s) => !typeOf(s))) return; const left = await bulk.start(list); if (left.length) setPicked(left); else onDone(list.length); }
    const replaced = list.filter((s) => s.configured).length;
    return <Sheet title='Copy a set-up' onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={bulk.busy} onClick={onClose}>Cancel</Button><Button className='flex-1' disabled={bulk.busy || !source || !list.length} onClick={() => void save()}>{bulk.busy ? `Saving ${bulk.at} of ${list.length}…` : `Save for ${list.length}`}</Button></>}>
        {Object.keys(bulk.failed).length > 0 && <Alert tone='error'>{Object.keys(bulk.failed).length} could not be saved. The reason is shown below. The others are done.</Alert>}
        {sources.length ? <SelectField label='Copy from' required value={key} disabled={bulk.busy} hint={source ? `${source.plans.length} ${source.plans.length === 1 ? 'program' : 'programs'} are copied. Dates and targets come from the calendar and the KPIs.` : undefined} onChange={(e) => setKey(e.target.value)}>{sources.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</SelectField> : <Alert tone='info'>Configure one cost center first. You can then copy it to the others.</Alert>}
        {replaced > 0 && <Alert tone='warn'>{replaced} of these {replaced === 1 ? 'is' : 'are'} already configured. The programs there are replaced.</Alert>}
        <SelectAll chosen={list.length} total={places.length} onChange={(all) => setPicked(all ? places.map((s) => s.id) : [])} />
        <ul className='divide-y divide-line'>{places.map((s) => { const on = picked.includes(s.id); return <li key={s.id} className='py-1'><div className='flex items-center'><Tick label={placeName(s)} checked={on} disabled={bulk.busy} onChange={(v) => setPicked((l) => (v ? [...l, s.id] : l.filter((x) => x !== s.id)))} /><Tile mark={typeMark(typeOf(s))} off={!on} small /><div className='min-w-0 flex-1 pl-3'><p className='break-words text-sm font-semibold text-ink'>{placeName(s)}</p><p className='text-xs text-muted'>{[s.department, s.configured ? 'Configured' : 'Not configured'].filter(Boolean).join(' · ')}</p></div></div>
            {on && <div className='pb-2 pl-11'><SelectField label='Department' required value={typeOf(s)} disabled={bulk.busy} error={checked && !typeOf(s) ? 'Choose a department.' : undefined} onChange={(e) => { const v = e.target.value; setTypes((t) => ({ ...t, [s.id]: v })); }}><option value=''>Choose a department</option>{data.sectionTypes.filter((t) => !t.retired || t.code === typeOf(s)).map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</SelectField></div>}
            {bulk.failed[s.id] && <p className='mems-error pb-2 pl-11 text-xs'>{bulk.failed[s.id]}</p>}</li>; })}</ul>
        <p className='text-xs text-muted'>The department is suggested from the name. The equipment is copied as well. Check both before you save.</p>
    </Sheet>;
}

export function SitePage({ data, reload, site }: Props & { site: Site }) {
    const [picked, setPicked] = useState<string[]>([]), [copy, setCopy] = useState<{ ids: string[]; from?: string } | null>(null), [notice, setNotice] = useState(''), [codes, setCodes] = useState(false);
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
        <Panel title={`Configured cost centers (${done.length} of ${all.length})`} note='Each cost center marked as assessed gets its own assessments and score.'>{done.length ? grouped(done) : <EmptyState title='None yet'>Open a cost center and give it its department, equipment and programs.</EmptyState>}{edit && done.length > 0 && <Button variant='secondary' onClick={() => setCodes(true)}><QrCode aria-hidden className='h-4 w-4' />QR codes for {picked.length ? `${picked.length} chosen` : 'the walls'}</Button>}</Panel>
        {codes && <CodesSheet siteId={site.id} ids={picked} onClose={() => setCodes(false)} />}
        {copy && <CopySheet data={data} reload={reload} site={site} chosen={copy.ids} from={copy.from} onClose={() => setCopy(null)} onDone={(n) => { setCopy(null); setPicked([]); setNotice(`${n} ${n === 1 ? 'cost center is' : 'cost centers are'} configured. Appoint the people under People.`); }} />}
    </Screen>;
}

type Step = 'section' | 'equipment' | 'programs' | 'check';
export function SectionPage({ data, reload, section, site }: Props & { section: Section; site: Site }) {
    const offered = data.programs.filter((p) => p.enabled || section.programs[p.code]?.included);
    const from = section.configured ? null : section.takeOver;
    const [form, setForm] = useState(() => ({ type: from?.type ?? section.type, without: section.without ?? [], included: section.configured ? section.included : true, programs: Object.entries(from?.programs ?? section.programs).filter(([code, p]) => (from ? offered.some((x) => x.code === code) : p.included)).map(([code]) => ({ code })) }));
    const start = useRef(JSON.stringify(form)), dirty = JSON.stringify(form) !== start.current, [step, setStep] = useState<Step>('section'), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [issue, setIssue] = useState('');
    const edit = site.canConfigure, set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change })); useDirty(dirty);
    const [copy, setCopy] = useState(false);
    const choose = (codes: string[]) => setForm((f) => ({ ...f, programs: codes.map((code) => ({ code })) }));
    const bad: Record<Step, boolean> = { section: !form.type, equipment: false, programs: form.included && !form.programs.length, check: false };
    const steps: Array<{ key: Step; label: string }> = [{ key: 'section', label: 'Department' }, { key: 'equipment', label: 'Equipment' }, { key: 'programs', label: 'Programs' }, { key: 'check', label: 'Check and save' }], at = steps.findIndex((s) => s.key === step);
    const program = (code: string) => data.programs.find((p) => p.code === code), criteria = (p?: Program) => (p ? (form.type ? (p.typeCounts?.[form.type] ?? 0) - form.without.reduce((n, c) => n + (p.equipmentCounts?.[form.type]?.[c] ?? 0), 0) : p.sharedCount ?? 0) : 0);
    const asks = (c: string) => offered.reduce((n, p) => n + (p.equipmentCounts?.[form.type]?.[c] ?? 0), 0), equipment = (data.equipment ?? []).filter((x) => !form.type || asks(x.code) > 0 || form.without.includes(x.code));
    async function save() {
        setChecked(true); setIssue(''); const first = steps.find((s) => bad[s.key]); if (first) { setStep(first.key); setIssue('Correct the marked fields, then save.'); return; }
        setBusy(true); try { await post('section/save', { sectionId: section.id, revision: section.revision, type: form.type, without: form.without, included: form.included, programs: form.programs }); reload(); go('site', site.id); } catch (e) { setIssue(messageOf(e)); setBusy(false); }
    }
    return <Screen title={placeName(section)} subtitle={[section.department, site.name].filter(Boolean).join(', ')} onBack={() => void leave(dirty).then((ok) => { if (ok) go('site', site.id); })} actions={edit ? <Button busy={busy} disabled={section.configured && !dirty} onClick={() => void save()}>Save</Button> : undefined}>
        {issue && <Alert tone='error'>{issue}</Alert>}
        {from && edit && <Alert tone='info'>Filled in from your earlier set-up of {from.name}. Change what is different here, then save.</Alert>}
        {!edit && <Alert tone='info'>Only the site coordinator can change this cost center.</Alert>}
        {edit && <StepNav label='Cost center steps' current={step} onChange={(k) => setStep(k as Step)} steps={steps.map((s, i) => ({ ...s, state: bad[s.key] ? (checked ? 'open' : undefined) : i < at || section.configured ? 'done' : undefined }))} />}
        {edit && step === 'section' && <Panel title='Department' mark={form.type ? typeMark(form.type) : undefined}>
            <SelectField label='What this cost center does' required value={form.type} error={checked && !form.type ? 'Choose a department.' : undefined} hint='It gets the criteria that MEMS wrote for this department, and those for all.' onChange={(e) => set({ type: e.target.value })}><option value=''>Choose a department</option>{data.sectionTypes.filter((t) => !t.retired || t.code === form.type).map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</SelectField>
            <SwitchRow label='Assess this cost center' hint='When off, the cost center stays configured but gets no assessments.' checked={form.included} onChange={(included) => set({ included })} />
        </Panel>}
        {edit && step === 'equipment' && <Panel title='Equipment' note='Turn off what this cost center does not have. Its questions are then not asked.'>
            {!section.equipmentKnown && section.configured && <Alert tone='warn'>Nobody has said yet what equipment is here. Until you save, everything is asked.</Alert>}
            {equipment.length ? <><SelectAll chosen={equipment.filter((x) => !form.without.includes(x.code)).length} total={equipment.length} onChange={(all) => set({ without: all ? [] : equipment.map((x) => x.code) })} /><ul className='space-y-2'>{equipment.map((x) => <li key={x.code}><SwitchRow label={x.name} hint={`${x.description} ${asks(x.code)} criteria.`} checked={!form.without.includes(x.code)} onChange={(on) => set({ without: on ? form.without.filter((c) => c !== x.code) : [...form.without, x.code] })} /></li>)}</ul></> : <EmptyState title='Nothing to choose'>No criterion for this department asks about special equipment.</EmptyState>}
        </Panel>}
        {edit && step === 'programs' && (offered.length ? <>
            <Panel title='Programs' note='Due dates come from the assessment calendar, and targets from the KPIs.'>
                <SelectAll chosen={form.programs.length} total={offered.length} onChange={(all) => choose(all ? offered.map((p) => p.code) : [])} />
                {checked && form.included && !form.programs.length && <Alert tone='error'>Choose at least one program.</Alert>}
                <ul className='space-y-2'>{offered.map((p) => { const x = form.programs.find((y) => y.code === p.code), plan = section.programs[p.code], due = plan?.nextDate || (site.calendar ? nextDue(site.calendar, p.code, { since: data.today }) : ''); return <li key={p.code}>
                    <SwitchRow mark={programMark(p.code)} label={p.name} hint={`${criteria(p)} ${criteria(p) === 1 ? 'criterion' : 'criteria'} for this cost center`} checked={!!x} onChange={(on) => choose(on ? [...form.programs.map((y) => y.code), p.code] : form.programs.map((y) => y.code).filter((y) => y !== p.code))} />
                    {x && <p className='px-3 pb-1 pt-1.5 text-xs text-soft'>{site.calendar ? `${FREQUENCY[frequencyIn(site.calendar, p.code)]} · next ${day(due)}` : 'No date until the calendar is created'}{plan?.target ? ` · target ${plan.target}/5` : ''}</p>}
                </li>; })}</ul>
            </Panel>
        </> : <Panel title='Programs'><EmptyState title='No program is enabled'>The organization coordinator enables programs first.</EmptyState></Panel>)}
        {(step === 'check' || !edit) && <><Panel title={edit ? 'Check before you save' : 'Cost center'} mark={form.type ? typeMark(form.type) : undefined}><Facts items={[['Department', form.type ? typeName(data.sectionTypes, form.type) : 'Not chosen'], ['Equipment that is not here', form.without.map((c) => data.equipment?.find((x) => x.code === c)?.name ?? c).join(', ') || 'None'], ['Assessed', form.included ? 'Yes' : 'No']]} />{edit && section.configured && !dirty && site.sections.length > 1 && <Button variant='secondary' onClick={() => setCopy(true)}><Copy aria-hidden className='h-4 w-4' />Copy to other cost centers</Button>}</Panel>
            {form.programs.map((p) => <Panel key={p.code} mark={programMark(p.code)} title={program(p.code)?.name ?? p.code} right={<span className='text-sm'><ScorePill score={section.programs[p.code]?.latest?.score} /></span>}><Facts items={[['Assessed', site.calendar ? FREQUENCY[frequencyIn(site.calendar, p.code)] : 'No calendar yet'], ['Next due', day(section.programs[p.code]?.nextDate || (site.calendar ? nextDue(site.calendar, p.code, { since: data.today }) : ''))], ['Next target', `${section.programs[p.code]?.target ?? data.kpis[p.code]?.first ?? DEFAULT_KPI.first}/5`]]} /></Panel>)}</>}
        {edit && <div className='flex justify-between gap-2'><Button variant='secondary' disabled={at <= 0} onClick={() => setStep(steps[at - 1].key)}>Previous</Button>{at < steps.length - 1 ? <Button variant='secondary' onClick={() => setStep(steps[at + 1].key)}>Next</Button> : <Button busy={busy} disabled={section.configured && !dirty} onClick={() => void save()}>Save cost center</Button>}</div>}
        {copy && <CopySheet data={data} reload={reload} site={site} from={section.id} chosen={site.sections.filter((x) => !x.configured).map((x) => x.id)} onClose={() => setCopy(false)} onDone={() => { setCopy(false); go('site', site.id); }} />}
    </Screen>;
}

// ----- A new assessment -----

export function CreatePage({ data, reload, place: wanted = '' }: Props & { /** A cost center, or a cost center and a program. */ place?: string }) {
    const [sectionId = '', asked = ''] = wanted.split('~');
    const places = data.sites.filter((s) => s.canConfigure).flatMap((s) => s.sections.filter((x) => x.included));
    const free = (s?: Section) => Object.entries(s?.programs ?? {}).filter(([code, p]) => p.included && !p.createdRunId && data.programs.find((x) => x.code === code)?.enabled);
    const next = (s?: Section) => free(s).filter(([, p]) => !p.openRunId).sort((a, b) => String(a[1].nextDate).localeCompare(String(b[1].nextDate)))[0]?.[0] ?? '';
    const [section, setSection] = useState(() => (places.some((p) => p.id === sectionId) ? sectionId : places.length === 1 ? places[0].id : '')), place = places.find((p) => p.id === section);
    const [code, setCode] = useState(() => (free(place).some(([c]) => c === asked) ? asked : next(place))), setup = place?.programs[code], [source, setSource] = useState<Source>('new'), [begin, setBegin] = useState(true), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const possible: Record<Source, string> = { new: '', last: setup?.latest ? '' : 'No archived assessment yet.', current: setup?.openRunId ? '' : 'No assessment is open now.', review: setup?.review ? '' : 'No reviewed assessment yet.' };
    const opens = String(setup?.opensOn ?? ''), early = opens > data.today && !data.testMode, canBegin = !!setup && !setup.openRunId && !early;
    useEffect(() => { if (possible[source]) setSource('new'); }, [section, code]);
    const errors = { section: section ? undefined : 'Choose a cost center.', code: code && setup ? undefined : 'Choose a program.' };
    async function save() {
        setChecked(true); if (errors.section || errors.code) return; setBusy(true); setProblem('');
        try { const r = await post<{ id: string }>('create', { sectionId: section, programCode: code, source }); if (begin && canBegin) await post('start', { id: r.id }); reload(); go('assessment', r.id); } catch (e) { setProblem(messageOf(e)); setBusy(false); reload(); }
    }
    return <Screen title='New assessment' onBack={() => go('assessments')} actions={<Button busy={busy} disabled={!places.length || !data.calendar} onClick={() => void save()}>Create</Button>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        {!data.calendar ? <EmptyState title='No calendar yet'>The organization coordinator creates the assessment calendar first. It gives each assessment its due date.</EmptyState> : !places.length ? <EmptyState title='No cost center to assess'>Configure a cost center of your site first, and mark it as assessed.</EmptyState> : <>
            <Panel title='What is assessed'><div className='grid gap-3 sm:grid-cols-3'>
                <SelectField label='Cost center' required value={section} error={checked ? errors.section : undefined} onChange={(e) => { const id = e.target.value; setSection(id); setCode(next(places.find((p) => p.id === id))); }}><option value=''>Choose a cost center</option>{places.map((p) => <option key={p.id} value={p.id}>{[placeName(p), p.department, p.siteName].filter(Boolean).join(', ')}</option>)}</SelectField>
                <SelectField label='Program' required value={code} disabled={!place} error={checked ? errors.code : undefined} hint={place && !free(place).length ? 'Every program here already has a prepared assessment.' : undefined} onChange={(e) => { setCode(e.target.value); }}><option value=''>Choose a program</option>{free(place).map(([k]) => <option key={k} value={k}>{data.programs.find((p) => p.code === k)?.name ?? k}</option>)}</SelectField>
                {setup && <div className='rounded-xl border border-line bg-page p-3'><p className='text-xs text-muted'>From the calendar and the KPI</p><p className='mt-0.5 text-sm font-semibold text-ink'>Due {day(setup.nextDate)}</p><p className='text-xs text-soft'>Opens {day(opens)} · target {setup.target}/5 · {Math.round(percentOf(setup.target))}%</p></div>}
            </div></Panel>
            <Panel title='Start from' note='Copied answers are only a proposal. The cost center or the assessor confirms each one.'><div role='radiogroup' aria-label='Start from' className='grid gap-2 sm:grid-cols-2'>{(Object.keys(SOURCES) as Source[]).map((k) => <button key={k} type='button' role='radio' aria-checked={source === k} disabled={!!possible[k]} onClick={() => setSource(k)} className={`min-h-16 rounded-xl border p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50 ${source === k ? 'border-brand bg-brand/10' : 'border-line bg-panel'}`}><span className='block text-sm font-semibold text-ink'>{SOURCES[k][0]}</span><span className='mt-0.5 block text-xs text-muted'>{possible[k] || SOURCES[k][1]}</span></button>)}</div></Panel>
            {setup && (canBegin ? <SwitchRow label='Start it now' hint='The program owner can answer straight away. When off, it starts by itself.' checked={begin} onChange={setBegin} /> : <Alert tone='info'>{setup.openRunId ? 'An assessment of this program is still open. This one starts once that one is closed.' : `It starts by itself on ${day(opens)}.`}</Alert>)}
        </>}
    </Screen>;
}
