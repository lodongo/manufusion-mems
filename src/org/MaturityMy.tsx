import { useState } from 'react';
import { ClipboardCheck, Gauge, Lightbulb, ShieldCheck, Target } from 'lucide-react';
import { Button, Spinner, useLoad } from '../admin/kit';
import { Screen, messageOf, useConfirm } from '../components/screen';
import { Alert, TextArea } from '../components/ui';
import { REF_FILL, REF_INK, scoreFill, scoreInk } from '../shared/score';
import { Levels } from './MaturityAssessment';
import { Badge, EmptyState, EvidenceRecord, Facts, OpenRow, Section as Panel, ScorePill, day, go, isLate, percent, post, programMark, words, type Row } from './maturityUi';

// The page of each person: the KPIs of the own maturity roles, the own programs, what waits, and assurance reviews.

type Kpi = { code: string; name: string; unit: string; dir: string; target: string; amber: string; how: string; about: string; value: number | null; light: 'green' | 'amber' | 'red' | ''; of: number; note: string; roles: string[] };
type AreaRow = { sectionId: string; name: string; siteName: string; programCode: string; programName: string; role: string; score: number | null; own: boolean; target: number | null; before: number | null; runId: string; due: string; status: string; trend: number[] };
type Mine = { today: string; roles: string[]; kpis: Kpi[]; areas: AreaRow[]; reviews: Row[]; actions: Row[]; suggestions: Row[] };
const ROLE: Record<string, string> = { coordinator: 'Organization coordinator', site: 'Site coordinator', sponsor: 'Program sponsor', champion: 'Champion', owner: 'Program owner', assessor: 'Assessor', moderator: 'Moderator', assurer: 'Assurance reviewer' };
const LIGHT = { green: 100, amber: 50, red: 0, '': null } as const;

function KpiCard({ k }: { k: Kpi }) {
    const [open, setOpen] = useState(false), n = LIGHT[k.light], target = Number(k.target), share = k.value === null || !target ? null : Math.max(0, Math.min(120, (k.value / target) * 100)), unit = k.unit === '%' ? '%' : '';
    return <button type='button' aria-expanded={open} onClick={() => setOpen(!open)} className='flex min-w-0 flex-col gap-2 rounded-2xl border border-line bg-panel p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>
        <span className='flex items-start justify-between gap-2'><span className='min-w-0 break-words text-sm font-semibold leading-snug text-ink'>{k.name}</span><span className='shrink-0 text-lg font-bold tabular-nums' style={{ color: n === null ? undefined : scoreInk(n) }}>{k.value === null ? '–' : `${k.value}${unit}`}</span></span>
        <span aria-hidden className='relative block h-2 rounded-full bg-line'>{share !== null && <span className='absolute inset-y-0 left-0 rounded-full' style={{ width: `${share / 1.2}%`, background: n === null ? 'rgb(var(--c-muted))' : scoreFill(n) }} />}<span className='absolute -inset-y-0.5 w-0.5' style={{ left: `${100 / 1.2}%`, background: REF_FILL }} /></span>
        <span className='flex flex-wrap justify-between gap-x-2 text-xs text-muted'><span>{k.of ? `From ${k.of} ${k.of === 1 ? 'record' : 'records'}` : 'No records yet'}</span><span style={{ color: REF_INK }}>Target {k.target}{unit}{!unit && k.unit ? ` ${k.unit}` : ''}</span></span>
        {open && <span className='space-y-1 border-t border-line pt-2 text-xs text-soft'><span className='block'>{k.about}</span><span className='block'>{k.how}.</span>{k.note && <span className='block'>{k.note}</span>}<span className='block text-muted'>{k.code} · {k.roles.map((r) => ROLE[r]).join(', ')}</span></span>}
    </button>;
}
export function MyMaturity() {
    const { data, error } = useLoad(() => post<Mine>('my'), []); if (error) return <Alert tone='error'>{error}</Alert>; if (!data) return <Spinner />;
    const open = data.reviews.filter((r) => r.status === 'open'), done = data.reviews.filter((r) => r.status === 'done'), green = data.kpis.filter((k) => k.light === 'green').length, rated = data.kpis.filter((k) => k.light).length;
    if (!data.roles.length && !data.actions.length && !data.suggestions.length && !data.reviews.length) return <EmptyState title='No maturity role yet'>You can open every assessment and leave suggestions. Your own KPIs appear here once you are appointed.</EmptyState>;
    return <>
        {data.roles.length > 0 && <Panel title='My KPIs' mark={[214, Gauge]} note={`${data.roles.map((r) => ROLE[r]).join(', ')}. They also count in your performance review.`} right={rated ? <Badge tone='info'>{`${green} of ${rated} on target · ${percent(green, rated)}%`}</Badge> : undefined}><div className='grid items-start gap-2 sm:grid-cols-2 xl:grid-cols-3'>{data.kpis.map((k) => <KpiCard key={k.code} k={k} />)}</div></Panel>}
        {open.length > 0 && <Panel title={`Assurance reviews to do (${open.length})`} mark={[278, ShieldCheck]}><ul className='divide-y divide-line'>{open.map((r) => <OpenRow key={r.id} mark={programMark(r.programCode)} title={`${r.programName}, ${r.sectionName}`} detail={`${r.siteName} · due ${day(r.dueDate)}`} right={isLate(r.dueDate, true) ? <Badge tone='danger'>Overdue</Badge> : undefined} onClick={() => go('assurance', r.id)} />)}</ul></Panel>}
        <div className='grid items-start gap-3 lg:grid-cols-2'>
            {data.areas.length > 0 && <Panel title='My programs' note='The last closed score. Before the first one, your own answers.'><ul className='divide-y divide-line'>{data.areas.map((a) => <OpenRow key={a.sectionId + a.programCode} mark={programMark(a.programCode)} title={`${a.programName}, ${a.name}`} detail={<>{ROLE[a.role]}{a.due ? ` · due ${day(a.due)}` : ''}{a.target ? ` · target ${a.target.toFixed(1)}` : ''}{a.before !== null && a.score !== null ? ` · before ${a.before.toFixed(1)}` : ''}</>} right={<span className='text-right text-sm'><ScorePill score={a.score} />{a.own && <span className='block text-xs text-muted'>Own answers</span>}</span>} onClick={a.runId ? () => go('assessment', a.runId) : () => go('assessments')} />)}</ul></Panel>}
            {data.actions.length > 0 && <Panel title={`My open actions (${data.actions.length})`} mark={[45, Target]}><ul className='divide-y divide-line'>{data.actions.map((a) => <OpenRow key={a.id} title={a.title} detail={`${a.programName} · due ${day(a.dueDate)}`} right={isLate(a.dueDate, a.status === 'open') ? <Badge tone='danger'>Overdue</Badge> : a.status === 'verification' ? <Badge tone='warn'>To verify</Badge> : undefined} onClick={() => go('actions', a.id)} />)}</ul></Panel>}
            {done.length > 0 && <Panel title='Finished assurance reviews' mark={[150, ClipboardCheck]} note='Same levels, and whether the reviewer went higher or lower.'><ul className='divide-y divide-line'>{done.map((r) => <OpenRow key={r.id} mark={programMark(r.programCode)} title={`${r.programName}, ${r.sectionName}`} detail={`${day(r.doneAt)} · average distance ${Number(r.gap).toFixed(1)}`} right={<span className='text-sm font-semibold tabular-nums' style={{ color: scoreInk(percent(r.same, r.total)) }}>{r.same} of {r.total} · {percent(r.same, r.total)}%</span>} onClick={() => go('assurance', r.id)} />)}</ul></Panel>}
            {data.suggestions.length > 0 && <Panel title='My suggestions' mark={[45, Lightbulb]}><ul className='divide-y divide-line'>{data.suggestions.map((s) => <OpenRow key={s.id} title={s.text} detail={`${s.criterionTitle}${s.reason ? ` · ${s.reason}` : ''}`} right={<Badge tone={s.status === 'promoted' ? 'brand' : s.status === 'new' ? 'info' : 'muted'}>{s.status === 'promoted' ? 'Became an action' : words(s.status)}</Badge>} onClick={() => go('assessment', s.runId)} />)}</ul></Panel>}
        </div>
    </>;
}

// ----- Assurance review -----

export function AssurancePage({ id }: { id: string }) {
    const { data, error, reload } = useLoad(() => post<{ review: Row; names: Record<string, string>; criteria: Row[] }>('assurance/get', { id }), [id]), [answers, setAnswers] = useState<Record<string, { level: number; comment: string }>>({}), [checked, setChecked] = useState(false), [problem, setProblem] = useState(''), confirm = useConfirm(), back = () => go('my');
    if (!data) return error ? <Screen title='Assurance review' onBack={back}><Alert tone='error'>{error}</Alert></Screen> : <Spinner />;
    const { review, criteria } = data, done = review.status === 'done', given = criteria.filter((c) => answers[c.code]?.level).length, set = (code: string, change: Partial<{ level: number; comment: string }>) => setAnswers((a) => ({ ...a, [code]: { ...(a[code] ?? { level: 0, comment: '' }), ...change } }));
    const finish = () => { setChecked(true); if (given < criteria.length) { setProblem(`${criteria.length - given} of ${criteria.length} criteria still need a level.`); return; } confirm.ask({ title: 'Finish this review?', message: 'It shows the assessor how far you are apart. The result of the assessment does not change.', confirmLabel: 'Finish' }, async () => { await post('assurance/save', { id, answers }); reload(); }); };
    const openFile = async (file: string) => { try { const { url } = await post<{ url: string }>('attachment/open', { id: file }); window.open(url, '_blank', 'noopener,noreferrer'); } catch (e) { setProblem(messageOf(e)); } };
    return <Screen title='Assurance review' subtitle={`${review.programName}, ${review.sectionName}`} onBack={back} actions={done ? undefined : <Button onClick={finish}>Finish</Button>} toolbar={done ? undefined : <p className='text-xs text-muted'>{given} of {criteria.length} scored · {percent(given, criteria.length)}% · due {day(review.dueDate)}</p>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        {done ? <Panel title='Result'><Facts items={[['Assessor', data.names[review.assessor] ?? 'Assessor'], ['Reviewer', data.names[review.doneBy] ?? 'Reviewer'], ['Same level', `${review.same} of ${review.total} · ${percent(review.same, review.total)}%`], ['Average distance', `${Number(review.gap).toFixed(2)} levels`], ['Direction', review.bias > 0 ? 'The reviewer scored higher' : review.bias < 0 ? 'The reviewer scored lower' : 'Balanced'], ['Finished', day(review.doneAt)]]} /></Panel> : <Alert tone='info'>Give your own level from the proof. The levels of the assessor stay hidden until you finish.</Alert>}
        {criteria.map((c) => <Panel key={c.code} title={c.title} note={c.theme} right={done ? <span className='whitespace-nowrap text-sm font-bold tabular-nums' style={{ color: scoreInk(c.was === c.now ? 100 : Math.abs(c.was - c.now) === 1 ? 50 : 0) }}>{c.was} → {c.now}</span> : undefined}>
            <p className='text-sm text-soft'>{c.question}</p>
            {(c.attachments.length > 0 || c.links.length > 0) ? <div className='space-y-2'><div className='flex flex-wrap gap-2'>{c.attachments.map((a: Row) => <Button key={a.id} variant='secondary' onClick={() => void openFile(a.id)}>{a.name}</Button>)}</div>{c.links.length > 0 && <ul>{c.links.map((l: Row) => <EvidenceRecord key={l.type + l.id} type={l.type} id={l.id} unsaved={false} />)}</ul>}</div> : <p className='text-sm text-muted'>No proof was given.</p>}
            {c.notes.map((n: string, i: number) => <p key={i} className='rounded-xl bg-page p-3 text-sm text-ink'>{n}</p>)}
            {!done && <><Levels levels={c.levels} choice={{ score: answers[c.code]?.level || null, plan: null }} start={null} onTap={(level) => set(c.code, { level: answers[c.code]?.level === level ? 0 : level })} />{checked && !answers[c.code]?.level && <p className='text-sm text-danger'>Choose a level.</p>}<TextArea label='Comment (optional)' rows={2} maxLength={1000} value={answers[c.code]?.comment ?? ''} onChange={(e) => set(c.code, { comment: e.target.value })} /></>}
            {done && c.comment && <p className='text-sm text-ink'>{c.comment}</p>}
        </Panel>)}
        {confirm.sheet}
    </Screen>;
}
