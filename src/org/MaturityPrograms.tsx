import { PREFS, type Prefs } from '../shared/maturityTeam';
import Pillars, { type Pillar, type Stats } from './MaturityPillars';
import ReadStage from './MaturityPreview';
import { useWide } from './MaturityAssessment';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Download, MoreVertical, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { Button, Spinner, useLoad } from '../admin/kit';
import MultiSelectField from '../components/MultiSelectField';
import Sheet from '../components/Sheet';
import { Screen, Segmented, messageOf, useConfirm } from '../components/screen';
import { Alert, Field, SearchField, SelectField, TextArea } from '../components/ui';
import { downloadBlob } from '../lib/xlsx';
import { contentText, SwitchRow, Badge, EmptyState, Tile, programMark, tint, Facts, FileButton, OpenRow, ScoreBar, Section as Panel, go, leave, post, typeName, words, type Dashboard, type Program, type Row } from './maturityUi';

// Programs. Everyone reads them; only the organization coordinator adds, adapts, adopts and removes them, for all sites.

const READ: Prefs = { ...PREFS, view: 'single' };
type Props = { data: Dashboard; reload: () => void };
const ORIGIN = { master: '', adapted: 'Adapted', own: 'Own program' };

export function Programs({ data, reload }: Props) {
    const [query, setQuery] = useState(''), [adding, setAdding] = useState(false), q = query.trim().toLowerCase();
    const shown = data.programs.filter((p) => !q || `${p.name} ${p.code} ${p.themes.map((t) => t.name).join(' ')}`.toLowerCase().includes(q)).sort((a, b) => Number(b.enabled) - Number(a.enabled));
    return <>
        <div className='sticky top-0 z-10 flex gap-2 bg-page pb-1'><SearchField label='Search programs and themes' className='flex-1' value={query} onChange={(e) => setQuery(e.target.value)} />{data.me.coordinator && <Button className='h-12' onClick={() => setAdding(true)}><Plus aria-hidden className='h-4 w-4' />Add</Button>}</div>
        {shown.length ? <ul className='grid gap-2 md:grid-cols-2 xl:grid-cols-3'>{shown.map((p) => <li key={p.code}><button type='button' onClick={() => go('programs', p.code)} className='flex h-full min-h-20 w-full flex-col gap-1.5 rounded-2xl border border-line bg-panel p-4 text-left hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand' style={p.enabled ? { background: `linear-gradient(120deg, ${tint(programMark(p.code)[0], 16)}, rgb(var(--c-panel)))`, borderColor: tint(programMark(p.code)[0], 40) } : undefined}><span className='flex w-full items-center gap-3'><Tile mark={programMark(p.code)} /><span className='min-w-0 flex-1 break-words text-sm font-semibold text-ink'>{p.name}</span><Badge tone={p.enabled ? 'brand' : 'muted'}>{p.enabled ? 'Enabled' : 'Off'}</Badge></span><span className='text-xs text-muted'>{[contentText({ stages: p.stages.length, themes: p.themes.length, criteria: p.criterionCount, critical: 0 }), p.criticalCount ? `${p.criticalCount} critical` : '', ORIGIN[p.origin ?? 'master']].filter(Boolean).join(' · ')}</span></button></li>)}</ul> : <EmptyState title='No program found'>Try another name or theme.</EmptyState>}
        {adding && <AddSheet onClose={() => setAdding(false)} onSaved={(code) => { setAdding(false); reload(); go('programs', code); }} />}
    </>;
}

function AddSheet({ onClose, onSaved }: { onClose: () => void; onSaved: (code: string) => void }) {
    const [way, setWay] = useState<'new' | 'file'>('new'), [name, setName] = useState(''), [json, setJson] = useState(''), [preview, setPreview] = useState<Row | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
    async function choose(file: File) {
        setError(''); setJson(''); setPreview(null);
        try {
            if (file.size > 750_000) throw new Error('Choose a program file under 750 KB.');
            const raw = await file.text(); let parsed: Row; try { parsed = JSON.parse(raw); } catch { throw new Error('This file is not a MEMS program file.'); }
            const program = parsed?.programs?.[0]; if (!program || parsed.programs.length !== 1) throw new Error('Choose a file with one program.');
            setJson(raw); setPreview({ name: program.name, code: program.code, themes: program.themes?.length ?? 0, criteria: program.criteria?.length ?? 0 });
        } catch (e) { setError(messageOf(e)); }
    }
    async function save() {
        if (way === 'new' && name.trim().length < 3) { setError('Give the program a name of at least 3 characters.'); return; }
        setBusy(true); setError('');
        try {
            const code = 'MAT-OWN-' + name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) + '-' + Date.now().toString(36).toUpperCase().slice(-4);
            const fresh = { formatVersion: 1, version: 'organization-draft', status: 'organization', description: '', organizationRevision: '', programs: [{ code, name: name.trim(), contentStatus: 'organization', stages: [['ESTABLISH', 'Establish'], ['DEVELOP', 'Develop'], ['EMBED', 'Embed'], ['SUSTAIN', 'Improve and Sustain']].map(([c, n]) => ({ code: c, name: n })), themes: [{ code: `${code}-T1`, name: 'First theme' }], criteria: [] }] };
            const r = await post<{ code: string }>('program/save', way === 'new' ? { json: JSON.stringify(fresh), create: true } : { json }); onSaved(r.code);
        } catch (e) { setError(messageOf(e)); setBusy(false); }
    }
    return <Sheet title='Add a program' onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button className='flex-1' busy={busy} disabled={way === 'file' && !preview} onClick={() => void save()}>{way === 'new' ? 'Create' : 'Save program'}</Button></>}>
        {error && <Alert tone='error'>{error}</Alert>}
        <Segmented label='How to add it' value={way} onChange={(v) => { setWay(v); setError(''); }} options={[{ value: 'new', label: 'New program' }, { value: 'file', label: 'From a file' }]} />
        {way === 'new' ? <><Field label='Program name' required maxLength={180} value={name} onChange={(e) => setName(e.target.value)} /><p className='text-sm text-muted'>You add its themes and criteria next. It is available to all sites of your organization once you enable it.</p></>
            : <><p className='text-sm text-muted'>Use a program file that you downloaded from MEMS and edited. The code of a new program starts with MAT-OWN-.</p><FileButton label='Choose a file' accept='.json,application/json' disabled={busy} onFile={(f) => void choose(f)} />{preview && <Facts items={[['Program', preview.name], ['Code', preview.code], ['Themes', preview.themes], ['Criteria', preview.criteria]]} />}</>}
    </Sheet>;
}

const EMPTY = (total: number, critical: number): Stats => ({ total, done: 0, score: null, start: null, levels: [total, 0, 0, 0, 0, 0], proof: 0, critical, gaps: 0, raised: 0, lowered: 0, planned: 0, hoped: 0, waits: 0, ideas: 0, advice: 0, changes: 0, actions: 0, pending: 0, late: 0 });
/** A program in the form of an assessment: the board of stages, then one criterion after the other, to scroll and read. */
export function ProgramPage({ data, reload, program, stage, theme }: Props & { program: Program; /** What is open now, from the address. */ stage: string; theme: string }) {
    const [problem, setProblem] = useState(''), [menu, setMenu] = useState(false), [at, setAt] = useState(stage), confirm = useConfirm(), lead = data.me.coordinator, wide = useWide(), [stepped] = useState({ on: false });
    const { data: read, error, loading } = useLoad(() => post<{ list: Row[] }>('program/read', { programCode: program.code }), [program.code]), list = read?.list ?? [];
    const places = data.sites.flatMap((s) => s.sections.filter((x) => x.included && x.programs[program.code]?.included));
    const toggle = () => confirm.ask({ title: `${program.enabled ? 'Turn off' : 'Enable'} ${program.name}?`, message: program.enabled ? 'No new assessment can be created for it at any site. Open assessments and results stay.' : 'Every site of your organization can then use it.', confirmLabel: program.enabled ? 'Turn off' : 'Enable', tone: program.enabled ? 'danger' : 'primary' }, async () => { await post('adopt', { programCode: program.code, enabled: !program.enabled }); reload(); });
    const remove = () => confirm.ask(program.origin === 'own' ? { title: `Delete ${program.name}?`, message: 'It is removed for all sites. Past assessments keep their own copy.', confirmLabel: 'Delete', tone: 'danger', phrase: 'DELETE' } : { title: 'Go back to the MEMS version?', message: 'Your changes to this program are deleted. Past assessments keep their own copy.', confirmLabel: 'Restore', tone: 'danger' }, async () => { const own = program.origin === 'own'; await post('program/remove', { programCode: program.code }); if (own) go('programs'); reload(); });
    const save = async () => { setProblem(''); try { const r = await post<{ json: string }>('program/export', { programCode: program.code }); downloadBlob(new Blob([r.json], { type: 'application/json' }), program.code + '.json'); } catch (e) { setProblem(messageOf(e)); } };
    const item = (label: string, Icon: typeof Pencil, run: () => void) => <button type='button' className='flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-ink hover:bg-page' onClick={() => { setMenu(false); run(); }}><Icon aria-hidden className='h-4 w-4 text-brand' />{label}</button>;
    if (error || (loading && !read)) return <Screen title={program.name} onBack={() => go('programs')}>{error ? <Alert tone='error'>{error}</Alert> : <Spinner />}</Screen>;
    const of = (g: string, t = '') => { const l = list.filter((x) => x.stage === g && (!t || x.themeCode === t)); return EMPTY(l.length, l.filter((x) => x.critical).length); };
    const pillars: Pillar[] = program.stages.map((g) => ({ code: g.code, name: g.name, open: true, gate: null, s: of(g.code), themes: program.themes.flatMap((t) => { const s = of(g.code, t.code); return s.total ? [{ code: t.code, name: t.name, mine: false, s }] : []; }) }));
    const open = (g: string, t: string) => { const to = `${program.code}~${g}~${t}`; if (stage) { window.location.replace(window.location.href.replace(/[^/]*$/, encodeURIComponent(to))); return; } stepped.on = true; go('programs', to); }, back = () => { if (stepped.on) { stepped.on = false; window.history.back(); } else go('programs', program.code); }, here = program.stages.findIndex((g) => g.code === stage);
    if (here >= 0) return <ReadStage plain test={data.testMode && data.me.superAdmin} program={program.code} name={program.name} stage={{ code: stage, name: program.stages[here].name, at: here }} stages={pillars.map((p) => ({ code: p.code, name: p.name, done: 0, total: p.s.total, score: null, open: true }))} why='' themes={program.themes} objectives={[]} theme={theme} prefs={READ} wide={wide} onStage={(s) => { setAt(s.code); open(s.code, ''); }} onView={() => undefined} onBack={back} />;
    const all = EMPTY(list.length, list.filter((x) => x.critical).length), used = new Set(list.map((x) => x.themeCode)).size, stages = pillars.filter((p) => p.s.total).length;
    return <>
        <Pillars plain={`${contentText({ stages, themes: used, criteria: all.total, critical: 0 })} · ${all.critical} critical`} title={program.name} sub='To read. Nothing here is assessed' pillars={pillars} at={at || program.stages[0]?.code || ''} onAt={setAt} all={all} target={null} status={<Badge tone={program.enabled ? 'brand' : 'muted'}>{program.enabled ? 'Enabled' : 'Off'}</Badge>} notes={problem ? <Alert tone='error'>{problem}</Alert> : null} word='' edits={false} closed={false} waits={false} action={lead && !program.enabled ? { label: 'Enable', run: toggle, busy: false, off: false } : null} onBack={() => go('programs')} onDetails={() => setMenu(true)} onTheme={open} />
        {menu && <Sheet title={program.name} onClose={() => setMenu(false)}><Facts items={[['Content', [words(program.contentStatus), ORIGIN[program.origin ?? 'master']].filter(Boolean).join(', ')], ['Code', program.code], ['Criteria for every department', program.sharedCount ?? program.criterionCount], ['Cost centers that use it', places.length]]} /><p className='text-xs text-muted'>A cost center is only asked what fits its department, industry and equipment.</p>{lead && <div>{item('Edit', Pencil, () => go('program_edit', program.code))}{item(program.enabled ? 'Turn off' : 'Enable', Upload, toggle)}{item('Download', Download, () => void save())}{program.origin === 'adapted' && item('Go back to the MEMS version', Trash2, remove)}{program.origin === 'own' && item('Delete', Trash2, remove)}</div>}</Sheet>}
        {confirm.sheet}
    </>;
}

// ----- Editor -----

type Draft = Row & { code: string; name: string; themes: Row[]; stages: Row[]; criteria: Row[] };
const LEVEL_HINTS = ['Nothing in place, or only by chance', 'Started, but not the same everywhere', 'Defined and done as agreed', 'Checked, measured and corrected', 'Improved all the time, an example for others'];
const fresh = (prefix: string, taken: string[]) => { let n = taken.length + 1; while (taken.includes(`${prefix}-${String(n).padStart(3, '0')}`)) n++; return `${prefix}-${String(n).padStart(3, '0')}`; };
export function ProgramEditor({ data, reload, code }: Props & { code: string }) {
    const loaded = useLoad(() => post<{ program: Draft; revision: string; origin: string; fixed?: string[] }>('program/get', { programCode: code }), [code]);
    if (loaded.loading && !loaded.data) return <Spinner />;
    if (!loaded.data) return <Alert tone='error'>{loaded.error || 'Program not found.'}</Alert>;
    return <Editor data={data} reload={reload} source={loaded.data} />;
}
function Editor({ data, reload, source }: Props & { source: { program: Draft; revision: string; origin: string; fixed?: string[] } }) {
    const [draft, setDraft] = useState<Draft>(source.program), start = useRef(JSON.stringify(source.program)), dirty = JSON.stringify(draft) !== start.current;
    const [view, setView] = useState<'themes' | 'criteria'>('themes'), [theme, setTheme] = useState<number | null>(null), [criterion, setCriterion] = useState<string | null>(null), [filter, setFilter] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), confirm = useConfirm();
    useEffect(() => { if (!dirty) return; const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [dirty]);
    const set = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }) as Draft), of = (t: string) => draft.criteria.filter((c) => c.themeCode === t).length;
    async function save() {
        if (draft.name.trim().length < 3) { setProblem('Give the program a name of at least 3 characters.'); return; }
        setBusy(true); setProblem('');
        try { await post('program/save', { json: JSON.stringify({ formatVersion: 1, version: 'organization-draft', status: 'organization', description: '', organizationRevision: source.revision, programs: [{ ...draft, name: draft.name.trim() }] }) }); reload(); go('programs', draft.code); } catch (e) { setProblem(messageOf(e)); setBusy(false); }
    }
    const shift = (i: number, by: number) => { const list = [...draft.themes], [x] = list.splice(i, 1); list.splice(i + by, 0, x); set({ themes: list }); };
    const shown = draft.criteria.filter((c) => !filter || c.themeCode === filter), current = criterion ? draft.criteria.find((c) => c.code === criterion) : undefined;
    const arrow = 'flex h-11 w-9 shrink-0 items-center justify-center text-muted disabled:opacity-30';
    return <Screen title={`Edit ${source.program.name}`} subtitle={source.origin === 'master' ? 'Saved as the version of your organization' : draft.code} onBack={() => void leave(dirty).then((ok) => { if (ok) go('programs', draft.code); })} actions={<Button busy={busy} disabled={!dirty} onClick={() => void save()}>Save</Button>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <Panel title='Program' note='Changes apply to all sites, from the next assessment. Open and past assessments keep their own copy.'><Field label='Name' required maxLength={180} value={draft.name} onChange={(e) => set({ name: e.target.value })} /></Panel>
        <Segmented label='Editor views' value={view} onChange={setView} options={[{ value: 'themes', label: 'Themes', count: draft.themes.length }, { value: 'criteria', label: 'Criteria', count: draft.criteria.length }]} />
        {view === 'themes' ? <Panel title='Themes' right={<Button variant='secondary' onClick={() => setTheme(-1)}><Plus aria-hidden className='h-4 w-4' />Theme</Button>}>
            <ol className='divide-y divide-line'>{draft.themes.map((t, i) => <li key={t.code} className='flex items-center'><button type='button' onClick={() => setTheme(i)} className='min-h-14 min-w-0 flex-1 py-2 text-left'><span className='block break-words text-sm font-semibold text-ink'>{i + 1}. {t.name}</span><span className='mt-0.5 block text-xs text-muted'>{of(t.code)} {of(t.code) === 1 ? 'criterion' : 'criteria'}{t.description ? ` · ${t.description}` : ''}</span></button><button type='button' aria-label={`Move ${t.name} up`} disabled={!i} className={arrow} onClick={() => shift(i, -1)}><ArrowUp aria-hidden className='h-4 w-4' /></button><button type='button' aria-label={`Move ${t.name} down`} disabled={i === draft.themes.length - 1} className={arrow} onClick={() => shift(i, 1)}><ArrowDown aria-hidden className='h-4 w-4' /></button></li>)}</ol>
        </Panel> : <Panel title='Criteria' right={<Button variant='secondary' onClick={() => setCriterion('')}><Plus aria-hidden className='h-4 w-4' />Criterion</Button>}>
            <SelectField label='Theme' value={filter} onChange={(e) => setFilter(e.target.value)}><option value=''>All themes</option>{draft.themes.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</SelectField>
            {shown.length ? <ul className='divide-y divide-line'>{shown.map((c) => <OpenRow key={c.code} title={c.title} detail={draft.themes.find((t) => t.code === c.themeCode)?.name} right={<Badge tone={c.sectionTypes?.length ? 'info' : 'muted'}>{c.sectionTypes?.length ? c.sectionTypes.map((t: string) => typeName(data.sectionTypes, t)).join(', ') : 'All departments'}</Badge>} onClick={() => setCriterion(c.code)} />)}</ul> : <EmptyState title='No criteria here yet'>Add criteria for all departments, and extra ones for some.</EmptyState>}
        </Panel>}
        {theme !== null && <ThemeSheet value={theme >= 0 ? draft.themes[theme] : null} used={theme >= 0 ? of(draft.themes[theme].code) : 0} last={draft.themes.length === 1} names={draft.themes.filter((_, i) => i !== theme).map((t) => t.name.toLowerCase())} onClose={() => setTheme(null)}
            onSave={(v) => { set({ themes: theme >= 0 ? draft.themes.map((t, i) => (i === theme ? { ...t, ...v } : t)) : [...draft.themes, { code: fresh(`${draft.code}-T`, draft.themes.map((t) => t.code)), ...v }] }); setTheme(null); }}
            onRemove={() => { const gone = draft.themes[theme].code; set({ themes: draft.themes.filter((_, i) => i !== theme), objectives: (draft.objectives ?? []).filter((o: Row) => o.themeCode !== gone) }); setTheme(null); }} />}
        {criterion !== null && <CriterionSheet key={criterion} data={data} draft={draft} value={current} fixed={!!current && (source.fixed ?? []).includes(current.code)} theme={filter} onClose={() => setCriterion(null)}
            onSave={(v) => { set({ criteria: current ? draft.criteria.map((c) => (c.code === current.code ? { ...c, ...v } : c)) : [...draft.criteria, { ...v, code: fresh(`${draft.code}-C`, draft.criteria.map((c) => c.code)) }] }); setCriterion(null); }}
            onRemove={() => confirm.ask({ title: 'Remove this criterion?', message: 'It is no longer in new assessments.', confirmLabel: 'Remove', tone: 'danger' }, async () => { set({ criteria: draft.criteria.filter((c) => c.code !== criterion) }); setCriterion(null); })} />}
        {confirm.sheet}
    </Screen>;
}
function ThemeSheet({ value, used, last, names, onSave, onRemove, onClose }: { value: Row | null; used: number; last: boolean; names: string[]; onSave: (v: { name: string; description: string }) => void; onRemove: () => void; onClose: () => void }) {
    const [name, setName] = useState(String(value?.name ?? '')), [description, setDescription] = useState(String(value?.description ?? '')), [checked, setChecked] = useState(false);
    const error = !name.trim() ? 'Give the theme a name.' : names.includes(name.trim().toLowerCase()) ? 'Another theme has this name.' : undefined;
    return <Sheet title={value ? 'Theme' : 'New theme'} onClose={onClose} footer={<>{value && <Button variant='danger' disabled={used > 0 || last} onClick={onRemove}>Remove</Button>}<Button className='flex-1' onClick={() => { setChecked(true); if (!error) onSave({ name: name.trim(), description: description.trim() }); }}>Done</Button></>}>
        <Field label='Name' required maxLength={180} value={name} error={checked ? error : undefined} onChange={(e) => setName(e.target.value)} />
        <TextArea label='What it looks at' maxLength={400} value={description} onChange={(e) => setDescription(e.target.value)} />
        {value && used > 0 && <p className='text-xs text-muted'>To remove it, first move or remove its {used} {used === 1 ? 'criterion' : 'criteria'}.</p>}
    </Sheet>;
}
function CriterionSheet({ data, draft, value, fixed, theme, onSave, onRemove, onClose }: { data: Dashboard; draft: Draft; value?: Row; /** Written by MEMS, which alone decides about its departments. */ fixed: boolean; theme: string; onSave: (v: Row) => void; onRemove: () => void; onClose: () => void }) {
    const [form, setForm] = useState<Row>(() => ({ themeCode: value?.themeCode ?? (theme || draft.themes[0]?.code), stage: value?.stage ?? draft.stages[0]?.code, title: value?.title ?? '', question: value?.question ?? '', guidance: value?.guidance ?? '', evidenceExamples: value?.evidenceExamples ?? '', visualGuidance: value?.visualGuidance ?? '', test: value?.test ?? '', references: value?.references ?? [], objectiveCode: value?.objectiveCode ?? '', sectionTypes: value?.sectionTypes ?? [], critical: value?.critical === true, levels: value?.levels ?? LEVEL_HINTS.map((_, i) => ({ level: i + 1, description: '' })) })), [checked, setChecked] = useState(false);
    const set = (change: Row) => setForm((f) => ({ ...f, ...change })), need = (key: string, text: string) => (checked && !String(form[key]).trim() ? text : undefined);
    function done() { setChecked(true); if (['title', 'question', 'guidance', 'evidenceExamples'].some((k) => !String(form[k]).trim()) || form.levels.some((l: Row) => !l.description.trim())) return; onSave(form); }
    return <Sheet title={value ? 'Criterion' : 'New criterion'} onClose={onClose} footer={<>{value && <Button variant='danger' onClick={onRemove}>Remove</Button>}<Button className='flex-1' onClick={done}>Done</Button></>}>
        <Field label='Title' required maxLength={240} value={form.title} error={need('title', 'Give it a title.')} onChange={(e) => set({ title: e.target.value })} />
        <TextArea label='Question' required maxLength={2000} value={form.question} error={need('question', 'Write the question.')} onChange={(e) => set({ question: e.target.value })} />
        <div className='grid gap-3 sm:grid-cols-2'><SelectField label='Theme' required value={form.themeCode} onChange={(e) => set({ themeCode: e.target.value, objectiveCode: '' })}>{draft.themes.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</SelectField><SelectField label='Stage' required value={form.stage} onChange={(e) => set({ stage: e.target.value })}>{draft.stages.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</SelectField></div>
        {(draft.objectives ?? []).some((o: Row) => o.themeCode === form.themeCode) && <SelectField label='Objective' value={form.objectiveCode} onChange={(e) => set({ objectiveCode: e.target.value })}><option value=''>None</option>{draft.objectives.filter((o: Row) => o.themeCode === form.themeCode).map((o: Row) => <option key={o.code} value={o.code}>{o.title}</option>)}</SelectField>}
        <SwitchRow label='Critical' hint='Below level 3, the next stage stays closed. What MEMS marks as critical stays critical.' checked={form.critical} onChange={(critical: boolean) => set({ critical })} />
        {fixed ? <div className='rounded-xl border border-line bg-page p-3 text-sm'><p className='font-semibold text-ink'>Departments</p><p className='mt-0.5 text-soft'>{form.sectionTypes.length ? form.sectionTypes.map((t: string) => typeName(data.sectionTypes, t)).join(', ') : 'All'}</p><p className='mt-1 text-xs text-muted'>Kept by MEMS. Nobody in an organization can change it.</p></div> : <MultiSelectField label='For departments' options={data.sectionTypes.filter((t) => !t.retired || form.sectionTypes.includes(t.code)).map((t) => ({ value: t.code, label: t.name, disabled: false }))} value={form.sectionTypes} hint={form.sectionTypes.length ? 'Only cost centers of these departments get it.' : 'Blank: every department gets it.'} onChange={(sectionTypes) => set({ sectionTypes })} />}
        <TextArea label='How to assess it' required maxLength={4000} value={form.guidance} error={need('guidance', 'Say how to assess it.')} onChange={(e) => set({ guidance: e.target.value })} />
        <TextArea label='How it is tested' hint='What to sample, and how many must pass.' maxLength={600} value={form.test} onChange={(e) => set({ test: e.target.value })} />
        <TextArea label='Examples of evidence' required maxLength={2000} value={form.evidenceExamples} error={need('evidenceExamples', 'Give an example.')} onChange={(e) => set({ evidenceExamples: e.target.value })} />
        {form.levels.map((l: Row, i: number) => <TextArea key={l.level} label={`Level ${l.level}`} hint={LEVEL_HINTS[i]} required rows={2} maxLength={3000} value={l.description} error={checked && !l.description.trim() ? 'Describe this level.' : undefined} onChange={(e) => set({ levels: form.levels.map((x: Row, n: number) => (n === i ? { ...x, description: e.target.value } : x)) })} />)}
    </Sheet>;
}
