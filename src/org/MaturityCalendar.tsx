import { useMemo, useState } from 'react';
import { CalendarDays, CalendarPlus, Check, ChevronLeft, ChevronRight, Clock, Pencil, Target } from 'lucide-react';
import { Button } from '../admin/kit';
import Sheet from '../components/Sheet';
import { Screen, Segmented, messageOf, useConfirm } from '../components/screen';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import { cellsOf, readInsight, roundOn, type Cell } from '../shared/maturityInsight';
import { DEFAULT_KPI, FREQUENCY, MAX_CLOSES, MAX_OPENS, REQUEST_STATUS, addDays, dateAfter, datesBetween, frequencyIn, newCalendar, readCalendar, readKpi, targetAfter, type Calendar, type Frequency, type Kpi, type KpiSource } from '../shared/maturityPlan';
import { REF_INK, scoreFill, scoreInk } from '../shared/score';
import { KpiTrack } from './MaturityDashboard';
import { summaryOn } from '../shared/maturityInsight';
import { Badge, EmptyState, Facts, OpenRow, Section as Panel, SwitchRow, Tile, day, frequencyName, go, leave, people, percent, placeName, post, programMark, tint, tintInk, useDirty, type Dashboard, type Row, type Site } from './maturityUi';

// When assessments are due, and what the next one must reach. The organization coordinator sets both for the organization; a
// site asks for its own timing or KPI, which counts once it is approved.

type Props = { data: Dashboard; reload: () => void };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const enabled = (data: Dashboard) => data.programs.filter((p) => p.enabled);
const pendingFor = (data: Dashboard, match: (r: Row) => boolean) => data.requests.find((r) => r.status === 'pending' && match(r));

// ----- The year -----

type Month = { code: string; month: string; dates: string[] };
export function CalendarPage({ data }: { data: Dashboard }) {
    const [year, setYear] = useState(Math.max(Number(data.today.slice(0, 4)), Number((data.calendar?.startDate ?? data.today).slice(0, 4)))), [siteId, setSite] = useState(''), [open, setOpen] = useState<Month | null>(null), site = data.sites.find((s) => s.id === siteId), calendar = site?.calendar ?? data.calendar, x = useMemo(() => readInsight(data), [data]);
    const mine = data.sites.filter((s) => s.canConfigure), waiting = data.requests.filter((r) => r.status === 'pending');
    // On the page of the organization, a site with its own timing is counted on its own page only.
    const cells = (code: string) => (site ? cellsOf(x, site.id, code) : cellsOf(x, x.root, code).filter((c) => !data.sites.find((s) => s.id === c.siteId)?.own));
    const next = (code: string, date: string) => dateAfter(calendar!.startDate, frequencyIn(calendar!, code), date), round = (code: string, date: string) => roundOn(cells(code), date, next(code, date));
    if (!calendar) return <Panel title='No calendar yet' mark={[214, CalendarDays]}><p className='text-sm text-muted'>{data.me.coordinator ? 'Give it a start date. All due dates follow from that date and from how often each program is assessed.' : 'The organization coordinator creates it. All due dates follow from it.'}</p>{data.me.coordinator && <Button onClick={() => go('calendar_setup')}><CalendarPlus aria-hidden className='h-4 w-4' />Create the calendar</Button>}</Panel>;
    return <>
        {data.sites.length > 0 && <SelectField label='Calendar of' value={siteId} onChange={(e) => setSite(e.target.value)}><option value=''>All sites</option>{data.sites.map((s) => <option key={s.id} value={s.id}>{s.name}{s.own ? ', own timing' : ''}</option>)}</SelectField>}
        <Panel title={site?.own ? `Own timing of ${site.name}` : 'Universal calendar'} mark={[214, Clock]} right={!site && data.me.coordinator ? <Button variant='secondary' onClick={() => go('calendar_setup')}><Pencil aria-hidden className='h-4 w-4' />Change</Button> : site?.canConfigure && data.siteCalendars ? <Button variant='secondary' onClick={() => go('calendar_setup', site.id)}><Pencil aria-hidden className='h-4 w-4' />{site.own ? 'Ask to change' : 'Ask for own timing'}</Button> : undefined}>
            <Facts items={[['Counts from', day(calendar.startDate)], ['Due by', calendar.time], ['Opens', `${calendar.opens} days before the due date`], ['Review ends', `${calendar.closes} days after the due date`], ...(!site ? [['Timing of the sites', data.siteCalendars ? `A site can have its own · ${data.sites.filter((s) => s.own).length} of ${data.sites.length} do` : 'The same for all sites'] as [string, string]] : [])]} />
            {site && pendingFor(data, (r) => r.kind === 'calendar' && r.siteId === site.id) && <Badge tone='warn'>A change waits for approval</Badge>}
        </Panel>
        {waiting.length > 0 && (data.me.coordinator || mine.length > 0) && <Panel title={`Requests waiting (${waiting.length})`} mark={[45, Check]}><Button variant='secondary' onClick={() => go('requests')}>Open requests</Button></Panel>}
        <Panel title={`Due dates in ${year}`} mark={[262, CalendarDays]} note='The number is the day. Past dates show the share assessed, from red to green.' right={<div className='flex items-center gap-1'><Button variant='secondary' className='!px-3' aria-label='Year before' disabled={year <= Number(calendar.startDate.slice(0, 4))} onClick={() => setYear(year - 1)}><ChevronLeft aria-hidden className='h-4 w-4' /></Button><span className='min-w-12 text-center text-sm font-semibold tabular-nums'>{year}</span><Button variant='secondary' className='!px-3' aria-label='Year after' disabled={year >= Number(data.today.slice(0, 4)) + 5} onClick={() => setYear(year + 1)}><ChevronRight aria-hidden className='h-4 w-4' /></Button></div>}>
            {enabled(data).length ? <ul className='space-y-4'>{enabled(data).map((p) => { const dates = datesBetween(calendar, p.code, `${year}-01-01`, `${year}-12-31`), hue = programMark(p.code)[0]; return <li key={p.code}>
                <div className='flex items-center gap-2'><Tile mark={programMark(p.code)} small /><p className='min-w-0 flex-1 break-words text-sm font-semibold text-ink'>{p.name}</p><span className='text-xs text-muted'>{FREQUENCY[frequencyIn(calendar, p.code)]}</span></div>
                <div className='mt-2 grid grid-cols-6 gap-1 sm:grid-cols-12'>{MONTHS.map((m, i) => { const key = `${year}-${String(i + 1).padStart(2, '0')}`, list = dates.filter((d) => d.startsWith(key)), past = list.filter((d) => d <= data.today), sums = past.map((d) => round(p.code, d)), done = sums.reduce((n, r) => n + r.done, 0), all = sums.reduce((n, r) => n + r.total, 0), pct = percent(done, all), now = data.today.startsWith(key);
                    const style = !list.length ? undefined : all ? { background: `color-mix(in oklab, ${scoreFill(pct)} 28%, rgb(var(--c-panel)))`, color: scoreInk(pct) } : { background: tint(hue, 22), color: tintInk(hue) };
                    return <button key={m} type='button' disabled={!list.length} aria-label={list.length ? `${p.name}, ${m} ${year}: ${list.map((d) => Number(d.slice(8))).join(', ')}${all ? `, ${done} of ${all} assessed` : ''}` : `${m}: none`} onClick={() => setOpen({ code: p.code, month: `${m} ${year}`, dates: list })} style={style} className={`flex min-h-12 flex-col items-center justify-center rounded-lg text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${list.length ? 'font-semibold' : 'bg-page text-muted'} ${now ? 'ring-2 ring-brand' : ''}`}><span className='font-normal'>{m}</span><span className='tabular-nums'>{list.length > 2 ? `${list.length}×` : list.map((d) => Number(d.slice(8))).join(', ') || '–'}</span>{all > 0 && <span className='font-normal tabular-nums'>{pct}%</span>}</button>; })}</div>
            </li>; })}</ul> : <EmptyState title='No program is enabled'>Enable the programs first. Their due dates then appear here.</EmptyState>}
        </Panel>
        {open && <Sheet title={`${data.programs.find((p) => p.code === open.code)?.name}, ${open.month}`} onClose={() => setOpen(null)}>{open.dates.map((d) => { const r = round(open.code, d), sent = d <= data.today; return <section key={d} className='space-y-1'><h3 className='text-sm font-semibold'>{day(d)}, {calendar.time}</h3><p className='text-xs text-muted'>Opens {day(addDays(d, -calendar.opens))} · review ends {day(addDays(d, calendar.closes))} · {sent ? `${r.done} of ${r.total} assessed · ${percent(r.done, r.total)}%` : `${r.total} to assess`}</p><ul className='divide-y divide-line'>{r.cells.map(({ cell, done }: { cell: Cell; done: Row | null }) => <OpenRow key={cell.sectionId} mark={programMark(cell.code)} title={cell.name} detail={cell.siteName} right={done ? <Badge tone='brand'>{`${done.score.toFixed(1)}/5 · ${Math.round(done.score * 20)}%`}</Badge> : <Badge tone={sent && d < data.today ? 'danger' : 'muted'}>{sent ? 'Not assessed' : 'Planned'}</Badge>} onClick={() => (done ? go('assessment', done.runId) : go('dashboard', `${cell.sectionId}~${cell.code}`))} />)}</ul></section>; })}</Sheet>}
    </>;
}

// ----- Setting the calendar -----

export function CalendarSetup({ data, reload, site }: Props & { site?: Site }) {
    const saved = site?.own ? site.calendar : data.calendar, [form, setForm] = useState<Calendar>(() => ({ ...(saved ?? newCalendar(`${Number(data.today.slice(0, 4)) + (data.today.slice(5) > '01-01' ? 1 : 0)}-01-01`)) })), [own, setOwn] = useState(data.siteCalendars), [reason, setReason] = useState(''), [opens, setOpens] = useState(String(form.opens)), [closes, setCloses] = useState(String(form.closes));
    const [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), confirm = useConfirm(), first = useState(() => JSON.stringify([form, own, reason]))[0], days = (v: string, max: number) => (/^\d{1,2}$/.test(v) && Number(v) <= max ? undefined : `From 0 to ${max}`);
    const value: Calendar = { ...form, opens: Number(opens), closes: Number(closes), programs: Object.fromEntries(enabled(data).map((p) => [p.code, frequencyIn(form, p.code)])) }, dirty = JSON.stringify([{ ...form, opens: Number(opens), closes: Number(closes) }, own, reason]) !== first || !saved; useDirty(dirty);
    const set = (change: Partial<Calendar>) => setForm((f) => ({ ...f, ...change })), errors = { start: readCalendar({ ...value, opens: 0, closes: 0, time: '10:00' }) ? undefined : 'Choose a date.', time: /^\d\d:\d\d$/.test(form.time) ? undefined : 'Choose a time.', opens: days(opens, MAX_OPENS), closes: days(closes, MAX_CLOSES), reason: !site || reason.trim() ? undefined : 'Say why this site differs.' };
    const same = new Set(enabled(data).map((p) => frequencyIn(form, p.code))), leaveTo = () => go('calendar');
    async function send(body: () => Promise<unknown>) { setBusy(true); setProblem(''); try { await body(); reload(); leaveTo(); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    function save() { setChecked(true); if (Object.values(errors).some(Boolean)) { setProblem('Correct the marked fields first.'); return; } void send(() => (site ? post('request/save', { kind: 'calendar', siteId: site.id, proposal: value, reason: reason.trim() }) : post('calendar/save', { calendar: value, siteCalendars: own, revision: data.settingsRevision }))); }
    const allowed = site ? site.canConfigure && data.siteCalendars : data.me.coordinator, pending = site && pendingFor(data, (r) => r.kind === 'calendar' && r.siteId === site.id);
    return <Screen title={site ? `Timing of ${site.name}` : 'Assessment calendar'} subtitle={site ? 'Needs approval' : 'For the whole organization'} onBack={() => void leave(dirty && !!saved).then((ok) => { if (ok) leaveTo(); })} actions={allowed && !pending ? <Button busy={busy} disabled={!dirty} onClick={save}>{site ? 'Send' : 'Save'}</Button> : undefined}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        {!allowed ? <Alert tone='info'>You cannot change this calendar.</Alert> : pending ? <Alert tone='info'>A change already waits for approval. Withdraw it under Requests to send another one.</Alert> : <>
            {site ? <Alert tone='info'>The organization coordinator approves it. The current timing stays until then.</Alert> : saved && <Alert tone='info'>A change moves every coming due date. Assessments that are already created keep theirs.</Alert>}
            <Panel title='Dates and times' mark={[214, Clock]}><div className='grid gap-3 sm:grid-cols-2'>
                <Field label={site ? 'Start date of this site' : 'Universal start date'} type='date' required value={form.startDate} error={checked ? errors.start : undefined} hint='The first due date. All later ones count from it.' onChange={(e) => set({ startDate: e.target.value })} />
                <Field label='Due by' type='time' required value={form.time} error={checked ? errors.time : undefined} hint={`Time zone ${data.zone}`} onChange={(e) => set({ time: e.target.value.slice(0, 5) })} />
                <Field label='Opens, days before' type='number' inputMode='numeric' min={0} max={MAX_OPENS} required value={opens} error={checked ? errors.opens : undefined} hint='An assessment can start from then.' onChange={(e) => setOpens(e.target.value)} />
                <Field label='Review ends, days after' type='number' inputMode='numeric' min={0} max={MAX_CLOSES} required value={closes} error={checked ? errors.closes : undefined} hint='A review is overdue after that.' onChange={(e) => setCloses(e.target.value)} />
            </div></Panel>
            {!site && <SwitchRow label='A site can have its own timing' hint='The site coordinator asks for it, and you approve it. When off, all sites follow this calendar.' checked={own} onChange={setOwn} />}
            <Panel title='How often each program is assessed' mark={[262, CalendarDays]}>
                {enabled(data).length > 1 && <SelectField label='The same for all' value={same.size === 1 ? [...same][0] : ''} onChange={(e) => { const f = e.target.value as Frequency; if (f) set({ programs: Object.fromEntries(enabled(data).map((p) => [p.code, f])) }); }}><option value=''>Different for each program</option>{Object.entries(FREQUENCY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>}
                {enabled(data).length ? <ul className='divide-y divide-line'>{enabled(data).map((p) => <li key={p.code} className='space-y-2 py-3'><div className='flex items-center gap-2.5'><Tile mark={programMark(p.code)} small /><p className='min-w-0 flex-1 break-words text-sm font-semibold text-ink'>{p.name}</p></div><SelectField label='Assessed' required value={frequencyIn(form, p.code)} hint={errors.start ? undefined : `Due ${[0, 1, 2].reduce<string[]>((l) => [...l, dateAfter(form.startDate, frequencyIn(form, p.code), l.at(-1) ?? addDays(form.startDate, -1))], []).map(day).join(', ')}`} onChange={(e) => set({ programs: { ...form.programs, [p.code]: e.target.value as Frequency } })}>{Object.entries(FREQUENCY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField></li>)}</ul> : <p className='text-sm text-muted'>No program is enabled yet. New ones start as quarterly.</p>}
            </Panel>
            {site && <TextArea label='Reason' required maxLength={1000} value={reason} error={checked ? errors.reason : undefined} onChange={(e) => setReason(e.target.value)} />}
            {site?.own && <Button variant='secondary' disabled={busy} onClick={() => confirm.ask({ title: 'Ask for the universal calendar again?', message: 'Once approved, this site follows the calendar of the organization.', confirmLabel: 'Ask', reason: { label: 'Reason', minLength: 1 } }, (why) => send(() => post('request/save', { kind: 'calendar', siteId: site.id, reset: true, reason: why })))}>Go back to the universal calendar</Button>}
        </>}
        {confirm.sheet}
    </Screen>;
}

// ----- KPIs -----

const SOURCE: Record<KpiSource, string> = { section: 'Own KPI of the cost center', site: 'KPI of the site', organization: 'KPI of the organization', standard: 'Standard KPI' };
function KpiSheet({ data, code, value, place, reset, onSave, onClose }: { data: Dashboard; code: string; value: Kpi; place: string; reset: boolean; onSave: (kpi: Kpi | null, reason: string) => Promise<void>; onClose: () => void }) {
    const [form, setForm] = useState({ first: String(value.first), step: String(value.step), goal: String(value.goal) }), [reason, setReason] = useState(''), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), n = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : NaN), kpi = { first: n(form.first), step: n(form.step), goal: n(form.goal) }, ok = readKpi(kpi), within = (v: number, a: number, b: number) => (v >= a && v <= b ? undefined : `From ${a} to ${b}`);
    const errors = { first: within(kpi.first, 1, 5) ?? (kpi.first > kpi.goal ? 'Not above the goal' : undefined), step: within(kpi.step, 0.05, 2), goal: within(kpi.goal, 1, 5), reason: place && !reason.trim() ? 'Say why.' : undefined }, path: number[] = []; if (ok) for (let v: number | null = null; path.length < 7 && v !== ok.goal;) { v = targetAfter(ok, v); path.push(v); }
    async function save(next: Kpi | null) { setChecked(true); if (errors.reason || (next && !ok)) return; setBusy(true); setProblem(''); try { await onSave(next && ok, reason.trim()); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    const field = (key: 'first' | 'step' | 'goal', label: string, hint: string) => <Field label={label} type='number' inputMode='decimal' step={0.05} required value={form[key]} error={checked ? errors[key] : undefined} hint={hint} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />;
    return <Sheet title={data.programs.find((p) => p.code === code)?.name ?? code} onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button className='flex-1' busy={busy} onClick={() => void save(ok)}>{place ? 'Send for approval' : 'Save'}</Button></>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <p className='text-sm text-muted'>{place ? `For ${place}. It counts once the organization coordinator approves it.` : 'For the whole organization, except where a site or cost center has its own KPI.'}</p>
        <div className='grid gap-3 sm:grid-cols-3'>{field('first', 'First target', 'For the first assessment, of 5')}{field('step', 'Step', 'Added to the last score')}{field('goal', 'Final goal', 'The target never goes above it')}</div>
        {ok && <div><p className='text-xs text-muted'>If every target is just reached:</p><ol className='mt-2 flex h-28 items-end gap-1.5'>{path.map((v, i) => <li key={i} className='flex min-w-0 flex-1 flex-col items-center justify-end gap-1 self-stretch'><span className='text-xs font-semibold tabular-nums' style={{ color: scoreInk(v * 20) }}>{v.toFixed(1)}</span><span aria-hidden className='w-full rounded-t' style={{ height: v * 14 + 'px', background: scoreFill(v * 20) }} /></li>)}</ol>{path.at(-1) !== ok.goal && <p className='mt-1 text-xs text-muted'>and on to {ok.goal.toFixed(1)}</p>}</div>}
        {place && <TextArea label='Reason' required maxLength={1000} value={reason} error={checked ? errors.reason : undefined} onChange={(e) => setReason(e.target.value)} />}
        {reset && <Button variant='secondary' disabled={busy} onClick={() => void save(null)}>Ask to follow the level above again</Button>}
    </Sheet>;
}
export function KpiPage({ data, reload }: Props) {
    const [siteId, setSite] = useState(''), [sectionId, setSection] = useState(''), [open, setOpen] = useState(''), [notice, setNotice] = useState(''), site = data.sites.find((s) => s.id === siteId), section = site?.sections.find((s) => s.id === sectionId), x = useMemo(() => readInsight(data), [data]);
    const node = section?.id ?? site?.id ?? x.root, place = section ? `${placeName(section)}, ${site!.name}` : site?.name ?? '', edit = site ? site.canConfigure : data.me.coordinator, codes = enabled(data).filter((p) => !section || section.programs[p.code]?.included);
    // The KPI that this level sets or follows. A level below it may still have its own.
    const kpiOf = (code: string): Kpi & { source: KpiSource } => (section ? section.programs[code].kpi : site && readKpi(site.kpis?.[code]) ? { ...readKpi(site.kpis[code])!, source: 'site' } : data.kpis[code] ? { ...data.kpis[code], source: 'organization' } : { ...DEFAULT_KPI, source: 'standard' });
    const waits = (code: string) => pendingFor(data, (r) => r.kind === 'kpi' && r.siteId === siteId && (r.sectionId || '') === sectionId && r.programCode === code);
    async function save(code: string, kpi: Kpi | null, reason: string) { if (site) await post('request/save', { kind: 'kpi', siteId, sectionId, programCode: code, proposal: kpi, reset: !kpi, reason }); else await post('kpi/save', { kpis: { [code]: kpi }, revision: data.settingsRevision }); setOpen(''); setNotice(site ? 'Sent for approval.' : 'Saved.'); reload(); }
    return <>
        {notice && <Alert tone='success'>{notice}</Alert>}
        <Panel title='Progressive KPIs' mark={[214, Target]} note='Each assessment aims one step above the last score, until the goal is reached.'><div className='grid gap-3 sm:grid-cols-2'>
            <SelectField label='Site' value={siteId} onChange={(e) => { setSite(e.target.value); setSection(''); setNotice(''); }}><option value=''>Whole organization</option>{data.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>
            <SelectField label='Cost center' value={sectionId} disabled={!site} onChange={(e) => { setSection(e.target.value); setNotice(''); }}><option value=''>All cost centers</option>{(site?.sections ?? []).filter((s) => s.included).map((s) => <option key={s.id} value={s.id}>{placeName(s)}</option>)}</SelectField>
        </div></Panel>
        {codes.length ? <div className='grid items-start gap-3 lg:grid-cols-2'>{codes.map((p) => { const k = kpiOf(p.code), list = cellsOf(x, node, p.code), s = summaryOn(list, data.today, x.start), wait = waits(p.code); return <section key={p.code} className='rounded-2xl border border-line bg-panel p-3 text-ink sm:p-4'>
            <KpiTrack label={p.name} mark={programMark(p.code)} score={s.score} next={list.length ? s.next : k.first} goal={list.length ? s.goal : k.goal} onClick={list.length ? () => go('dashboard', `${node}~${p.code}`) : undefined} />
            <div className='flex flex-wrap items-center gap-2 border-t border-line pt-2'><p className='min-w-0 flex-1 text-xs text-soft'>First {k.first} · step {k.step} · goal {k.goal}<span className='block text-muted'>{SOURCE[k.source]}</span></p>{wait ? <Badge tone='warn'>Waiting for approval</Badge> : edit && <Button variant='secondary' onClick={() => { setNotice(''); setOpen(p.code); }}><Pencil aria-hidden className='h-4 w-4' />{site ? 'Ask to change' : 'Change'}</Button>}</div>
        </section>; })}</div> : <EmptyState title='No program here'>Enable a program and choose it for a cost center first.</EmptyState>}
        {open && <KpiSheet key={open + node} data={data} code={open} value={kpiOf(open)} place={place} reset={!!site && kpiOf(open).source === (section ? 'section' : 'site')} onClose={() => setOpen('')} onSave={(kpi, reason) => save(open, kpi, reason)} />}
    </>;
}

// ----- Requests -----

const TONE = { pending: 'warn', approved: 'brand', returned: 'danger', withdrawn: 'muted' } as const, whatOf = (r: Row) => (r.kind === 'calendar' ? 'Own timing' : `KPI of ${r.programName}`), whereOf = (r: Row) => [r.sectionName, r.siteName].filter(Boolean).join(', ');
export function RequestsPage({ data }: { data: Dashboard }) {
    const [view, setView] = useState<'pending' | 'done'>('pending'), waiting = data.requests.filter((r) => r.status === 'pending'), done = data.requests.filter((r) => r.status !== 'pending'), list = view === 'pending' ? waiting : done;
    return <Screen title='Requests' subtitle='Timing and KPIs of a site' onBack={() => go('calendar')} toolbar={<Segmented label='Requests' value={view} onChange={setView} options={[{ value: 'pending', label: 'Waiting', count: waiting.length }, { value: 'done', label: 'Decided', count: done.length }]} />}>
        <Panel title={view === 'pending' ? 'Waiting for approval' : 'Decided'}>{list.length ? <ul className='divide-y divide-line'>{list.map((r) => <OpenRow key={r.id} mark={r.kind === 'calendar' ? [214, Clock] : programMark(r.programCode)} title={whatOf(r)} detail={`${whereOf(r)} · ${people(data.names, [r.by])}, ${day(r.at)}`} right={<Badge tone={TONE[r.status as keyof typeof TONE]}>{REQUEST_STATUS[r.status as keyof typeof REQUEST_STATUS]}</Badge>} onClick={() => go('requests', r.id)} />)}</ul> : <EmptyState title='None'>{view === 'pending' ? 'Nothing waits for approval.' : 'Decided requests appear here.'}</EmptyState>}</Panel>
    </Screen>;
}
export function RequestPage({ data, reload, request: r }: Props & { request: Row }) {
    const confirm = useConfirm(), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), site = data.sites.find((s) => s.id === r.siteId), pending = r.status === 'pending', own = r.by === data.me.uid, decide = pending && data.me.coordinator && (!own || data.testMode), section = site?.sections.find((s) => s.id === r.sectionId);
    const nowKpi: Kpi = (section ? section.programs[r.programCode]?.kpi : readKpi(site?.kpis?.[r.programCode])) ?? data.kpis[r.programCode] ?? DEFAULT_KPI, nowCal = site?.calendar ?? data.calendar;
    async function run(path: string, body: Row) { setBusy(true); setProblem(''); try { await post(path, { id: r.id, ...body }); reload(); go('requests'); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    const both = (a: unknown, b: unknown) => (r.reset ? String(a) : a === b ? String(a) : <><span className='text-muted'>{String(a)} → </span><strong style={{ color: REF_INK }}>{String(b)}</strong></>), cal = (r.proposal ?? {}) as Calendar;
    const rows: Array<[string, React.ReactNode]> = r.kind === 'kpi' ? [['First target', both(nowKpi.first, r.proposal?.first)], ['Step', both(nowKpi.step, r.proposal?.step)], ['Final goal', both(nowKpi.goal, r.proposal?.goal)]] : nowCal ? [['Start date', both(day(nowCal.startDate), day(cal.startDate))], ['Due by', both(nowCal.time, cal.time)], ['Opens, days before', both(nowCal.opens, cal.opens)], ['Review ends, days after', both(nowCal.closes, cal.closes)], ...enabled(data).map((p): [string, React.ReactNode] => [p.name, both(frequencyName(frequencyIn(nowCal, p.code)), r.reset ? '' : frequencyName(frequencyIn({ ...cal, programs: cal.programs ?? {} }, p.code)))])] : [];
    return <Screen title={whatOf(r)} subtitle={whereOf(r)} onBack={() => go('requests')} actions={decide ? <Button busy={busy} onClick={() => confirm.ask({ title: 'Approve this change?', message: r.reset ? 'It follows the level above again.' : 'It counts from the next assessment.', confirmLabel: 'Approve' }, () => run('request/decide', { decision: 'approve' }))}>Approve</Button> : undefined}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <Panel title='Request' right={<Badge tone={TONE[r.status as keyof typeof TONE]}>{REQUEST_STATUS[r.status as keyof typeof REQUEST_STATUS]}</Badge>}><Facts items={[['Asked by', `${people(data.names, [r.by])}, ${day(r.at)}`], ['Reason', r.reason], ...(r.decidedBy ? [['Decided by', `${people(data.names, [r.decidedBy])}, ${day(r.decidedAt)}`] as [string, string]] : []), ...(r.note ? [['Note', r.note] as [string, string]] : [])]} /></Panel>
        <Panel title={r.reset ? 'Follow the level above again' : pending ? 'What changes' : 'What was asked'} note={r.reset ? 'The values below end.' : pending ? 'Now, and what is asked for.' : undefined}><Facts items={pending || r.reset ? rows : r.kind === 'kpi' ? [['First target', r.proposal?.first], ['Step', r.proposal?.step], ['Final goal', r.proposal?.goal]] : [['Start date', day(cal.startDate)], ['Due by', cal.time], ['Opens, days before', cal.opens], ['Review ends, days after', cal.closes]]} /></Panel>
        {pending && data.me.coordinator && own && !data.testMode && <Alert tone='info'>You sent this request, so another organization coordinator decides on it.</Alert>}
        {decide && <Button variant='secondary' disabled={busy} onClick={() => confirm.ask({ title: 'Return this request?', message: 'Nothing changes, and the site sees your note.', confirmLabel: 'Return', reason: { label: 'What must change', minLength: 1 } }, (note) => run('request/decide', { decision: 'return', note }))}>Return</Button>}
        {pending && site?.canConfigure && <Button variant='secondary' disabled={busy} onClick={() => confirm.ask({ title: 'Withdraw this request?', message: 'Nothing changes.', confirmLabel: 'Withdraw' }, () => run('request/withdraw', {}))}>Withdraw</Button>}
        {confirm.sheet}
    </Screen>;
}
