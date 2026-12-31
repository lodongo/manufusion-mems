import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, ChevronLeft, ChevronRight, Link2, Target } from 'lucide-react';
import { Button, Spinner, useLoad } from '../admin/kit';
import { RecordPicker } from '../components/RecordRefs';
import Sheet from '../components/Sheet';
import { Screen, Segmented, messageOf, useConfirm } from '../components/screen';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import { REF_INK, scoreFill } from '../shared/score';
import { Badge, EmptyState, EvidenceList, Facts, FileButton, ResultView, ScoreBar, ScorePill, Section, StatusBadge, day, hasEvidence, kindName, leave, panel, percent, post, runLate, runState, scoreText, today, words, type Attachment, type Link, type Program, type Row } from './maturityUi';

// One assessment: score each criterion, see where the themes stand, and move it through its review.

type Assessment = { run: Row; configuration: Row; program: Program & { criteria: Row[] }; results: Row[]; previous: Row[]; snapshots: Row[]; names?: Record<string, string>; score: Row; permissions: Row; testMode: boolean };
type Draft = { status: string; score: number | null; explanation: string; interview: string; finding: string; naReason: string; attachmentIds: string[]; attachments: Attachment[]; links: Link[] };
type Show = 'all' | 'open' | 'evidence' | 'done';
const EMPTY: Draft = { status: '', score: null, explanation: '', interview: '', finding: '', naReason: '', attachmentIds: [], attachments: [], links: [] };
const draftOf = (saved?: Row): Draft => (saved ? { status: saved.status, score: saved.score ?? null, explanation: saved.explanation ?? '', interview: saved.interview ?? '', finding: saved.finding ?? '', naReason: saved.naReason ?? '', attachments: saved.attachments ?? [], attachmentIds: (saved.attachments ?? []).map((a: Row) => a.id), links: saved.links ?? [] } : EMPTY);
const FILE_LIMIT = 8_000_000;

function useWide() {
    const query = '(min-width: 1024px)', [wide, setWide] = useState(() => window.matchMedia(query).matches);
    useEffect(() => { const m = window.matchMedia(query), on = () => setWide(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, []);
    return wide;
}

/** The five levels with their full descriptions, so that the choice is made by reading, not by guessing a number. */
function LevelPicker({ levels, value, previous, disabled, onPick }: { levels: Row[]; value: number | null; previous?: number | null; disabled?: boolean; onPick: (level: number) => void }) {
    return <div role='group' aria-label='Maturity level' className='space-y-2'>{levels.map((l) => {
        const on = value === l.level;
        return <button key={l.level} type='button' aria-pressed={on} disabled={disabled} onClick={() => onPick(l.level)} className={`flex min-h-14 w-full items-start gap-3 rounded-xl border p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-default ${on ? 'border-brand bg-brand/10' : 'border-line bg-panel'}`}>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold ${on ? 'text-black' : 'border border-line text-soft'}`} style={on ? { background: scoreFill(l.level * 20) } : undefined}>{l.level}</span>
            <span className='min-w-0 flex-1 text-sm text-ink'>{l.description}{previous === l.level && <span className='mt-1 block text-xs font-semibold' style={{ color: REF_INK }}>Last result</span>}</span>
            {on && <Check aria-hidden className='h-5 w-5 shrink-0 text-brand' />}
        </button>;
    })}</div>;
}

function ActionSheet({ run, criterion, uid, onClose, onDone }: { run: Row; criterion: Row; uid: string; onClose: () => void; onDone: () => void }) {
    const [title, setTitle] = useState(''), [owner, setOwner] = useState(uid), [due, setDue] = useState(''), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const people = useLoad(() => post<{ users: Row[] }>('directory', { siteId: run.siteId }), [run.siteId]);
    const errors = { title: title.trim() ? undefined : 'Describe the action.', due: !due ? 'Choose a due date.' : due < today() ? 'Choose today or a later date.' : undefined };
    async function save() {
        setChecked(true); if (errors.title || errors.due) return;
        setBusy(true); setProblem('');
        try { await post('action/create', { id: run.id, criterionCode: criterion.code, title: title.trim(), owner, dueDate: due }); onDone(); } catch (e) { setProblem(messageOf(e)); setBusy(false); }
    }
    return <Sheet title='New improvement action' onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button className='flex-1' busy={busy} onClick={() => void save()}>Create action</Button></>}>
        {(problem || people.error) && <Alert tone='error'>{problem || people.error}</Alert>}
        <p className='text-sm text-muted'>For: {criterion.title}</p>
        <TextArea label='What must be done' required maxLength={300} value={title} error={checked ? errors.title : undefined} onChange={(e) => setTitle(e.target.value)} />
        <SelectField label='Owner' required value={owner} onChange={(e) => setOwner(e.target.value)}><option value={uid}>Me</option>{(people.data?.users ?? []).filter((u) => u.id !== uid).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</SelectField>
        <Field label='Due date' type='date' required min={today()} value={due} error={checked ? errors.due : undefined} onChange={(e) => setDue(e.target.value)} />
    </Sheet>;
}

export default function MaturityAssessment({ id, uid, onBack }: { id: string; uid: string; onBack: () => void }) {
    const { data, setData, error, loading, reload } = useLoad(() => post<Assessment>('assessment', { id }), [id]);
    const [view, setView] = useState<'criteria' | 'themes' | 'review'>('criteria'), [selected, setSelected] = useState(''), [theme, setTheme] = useState(''), [stage, setStage] = useState(''), [show, setShow] = useState<Show>('all');
    const [drafts, setDrafts] = useState<Record<string, Draft>>({}), [issue, setIssue] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(''), [reasonNeeded, setReasonNeeded] = useState('');
    const [picker, setPicker] = useState(false), [guide, setGuide] = useState(false), [acting, setActing] = useState(false), [moderated, setModerated] = useState<Record<string, { score: number; reason: string }>>({}), [note, setNote] = useState(''), [snapshot, setSnapshot] = useState<Row | null>(null);
    const confirm = useConfirm(), wide = useWide(), body = useRef<HTMLSpanElement>(null);
    const unsaved = Object.keys(drafts).length > 0 || Object.values(moderated).some((m) => m.reason.trim());
    useEffect(() => { if (!unsaved) return; const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [unsaved]);
    // A newly opened criterion and any message start at the top of the scrolling content, never of the page.
    useEffect(() => { if (selected || issue) body.current?.parentElement?.scrollTo({ top: 0 }); }, [selected, issue]);
    const results = useMemo(() => new Map((data?.results ?? []).map((r) => [String(r.criterionCode), r])), [data]);
    const baseline = data?.run.kind === 'baseline';
    const needsEvidence = (code: string) => { const r = results.get(code); return !baseline && r?.status === 'assessed' && !hasEvidence(r); };
    const scoped = useMemo(() => (data?.program.criteria ?? []).filter((c) => (!theme || c.themeCode === theme) && (!stage || c.stage === stage)), [data, theme, stage]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Assessment not found.'}</Alert>;

    const { run, program, permissions: can } = data, all = program.criteria, count = (s: Show) => scoped.filter((c) => fits(c, s)).length;
    function fits(c: Row, s: Show) { return s === 'all' || (s === 'open' ? !results.has(c.code) : s === 'evidence' ? needsEvidence(c.code) : results.has(c.code)); }
    const list = scoped.filter((c) => fits(c, show)), c = all.find((x) => x.code === selected) ?? (wide ? list[0] ?? null : null), code = String(c?.code ?? '');
    const saved = results.get(code), previous = data.previous.find((x) => x.criterionCode === code), draft = drafts[code] ?? draftOf(saved);
    const nameOf = (person: unknown) => data.names?.[String(person ?? '')] || (person === uid ? 'You' : person ? 'Someone in your organization' : '');

    // Who may take each step: the site right, the people named in the set-up, and independence.
    const named = (...roles: string[]) => roles.flatMap((r) => (data.configuration.participants?.[r] ?? []) as string[]);
    const mine = (...roles: string[]) => { const n = named(...roles); return data.testMode || !n.length || n.includes(uid); };
    const apart = (...people: unknown[]) => data.testMode || !people.flat().includes(uid);
    const approval = run.approvalRequired !== false, moderation = run.moderationRequired !== false, atFinish = run.status === 'reviewed' || (run.status === 'submitted' && !moderation);
    const editable = run.status === 'draft' && can.respond && mine('assessees', 'assessors');
    const mayVerify = baseline && run.status === 'draft' && can.verify && mine('verifiers') && apart(run.contributors ?? []);
    const maySubmit = !baseline && run.status === 'draft' && can.assess && mine('assessors');
    const mayReview = run.status === 'submitted' && can.moderate && mine('moderators') && apart(run.contributors ?? [], run.submittedBy);
    const mayFinish = atFinish && (approval ? can.approve && mine('approvers') && apart(run.contributors ?? [], run.submittedBy, run.reviewedBy) : can.assess && mine('assessors', 'champion'));
    const open = all.filter((x) => !results.has(x.code)).length, bare = all.filter((x) => needsEvidence(x.code)).length;

    const edit = (key: string, change: (d: Draft) => Partial<Draft>) => { setNotice(''); setDrafts((old) => { const now = old[key] ?? draftOf(results.get(key)); return { ...old, [key]: { ...now, ...change(now) } }; }); };
    const move = (next: string) => { setSelected(next); setIssue(''); setNotice(''); setReasonNeeded(''); };
    async function save(advance: boolean) {
        const key = code, d = drafts[key]; if (!d) return;
        if (!d.status) { setIssue('Choose a level, or mark the criterion as not applicable.'); return; }
        if (d.status === 'na' && !d.naReason.trim()) { setReasonNeeded(key); return; }
        const i = list.findIndex((x) => x.code === key), next = list.slice(i + 1).find((x) => !results.has(x.code)) ?? list[i + 1];
        setBusy('result'); setIssue('');
        try {
            await post('result', { id, criterionCode: key, ...d });
            // Shown as saved at once; the score follows from the server.
            setData((now) => (now ? { ...now, results: [...now.results.filter((r) => r.criterionCode !== key), { ...d, criterionCode: key }] } : now));
            setDrafts((old) => { const rest = { ...old }; delete rest[key]; return rest; });
            reload(); if (advance) move(next?.code ?? ''); setNotice('Saved.');
        } catch (e) { setIssue(messageOf(e)); } finally { setBusy(''); }
    }
    async function upload(file: File) {
        const key = code; if (file.size > FILE_LIMIT) { setIssue('Choose a PDF, JPEG or PNG under 8 MB.'); return; }
        setBusy('attachment'); setIssue('');
        try {
            const content = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); reader.onerror = () => reject(new Error('Could not read the file.')); reader.readAsDataURL(file); });
            const added = await post<Attachment>('attachment/upload', { id, name: file.name, mime: file.type, content });
            edit(key, (d) => ({ attachmentIds: [...d.attachmentIds, added.id], attachments: [...d.attachments, added] }));
        } catch (e) { setIssue(messageOf(e)); } finally { setBusy(''); }
    }
    async function moderate() {
        const key = code, m = moderated[key]; if (!m?.reason.trim()) return;
        setBusy('moderate'); setIssue('');
        try { await post('moderate-result', { id, criterionCode: key, score: m.score, reason: m.reason }); setModerated((old) => { const rest = { ...old }; delete rest[key]; return rest; }); setNotice('Level changed.'); reload(); } catch (e) { setIssue(messageOf(e)); } finally { setBusy(''); }
    }
    /** Stops a step that cannot succeed and takes the person to what is missing. */
    function ready() {
        if (unsaved) { setIssue('Save your changes first.'); return false; }
        if (!open && !bare) return true;
        setView('criteria'); setTheme(''); setStage(''); setShow(open ? 'open' : 'evidence'); setSelected('');
        setIssue([open && `${open} ${open === 1 ? 'criterion needs' : 'criteria need'} a level`, bare && `${bare} ${bare === 1 ? 'needs' : 'need'} evidence`].filter(Boolean).join(', ') + '.');
        return false;
    }
    const step = (action: string, body: Row = {}, leaves = false) => async () => { await post(action, { id, ...body }); setNote(''); if (leaves) onBack(); else { reload(); setNotice('Done.'); } };
    const primary = drafts[code] && editable && view === 'criteria' ? { label: 'Save', run: () => void save(false) }
        : mayVerify ? { label: 'Verify', run: () => ready() && confirm.ask({ title: 'Verify this baseline?', message: `Result ${scoreText(data.score.score)}. It closes the baseline and creates the next assessment.`, confirmLabel: 'Verify baseline' }, step('baseline/verify', {}, true)) }
        : maySubmit ? { label: 'Submit', run: () => ready() && confirm.ask({ title: 'Submit for review?', message: `Result ${scoreText(data.score.score)}. The answers are locked while they are reviewed.`, confirmLabel: 'Submit' }, step('submit')) }
        : mayFinish ? { label: approval ? 'Approve' : 'Finish', run: () => confirm.ask({ title: approval ? 'Approve this assessment?' : 'Finish this assessment?', message: `Final result ${scoreText(data.score.score)}. It closes this assessment and creates the next one.`, confirmLabel: approval ? 'Approve' : 'Finish' }, step('finalize', {}, true)) }
        : mayReview ? { label: 'Complete review', run: () => (unsaved ? setIssue('Save or clear your changed level first.') : confirm.ask({ title: 'Complete the review?', message: `Result ${scoreText(data.score.score)}.${approval ? ' It goes to the approver next.' : ''}`, confirmLabel: 'Complete review' }, step('review', { decision: 'approve', note }))) } : null;

    const inside = !wide && view === 'criteria' && !!c, place = list.findIndex((x) => x.code === code);
    const back = async () => { if (inside) { move(''); return; } if (await leave(unsaved)) onBack(); };
    const stepper = c && place >= 0 && list.length > 1 && <div className='flex items-center gap-2'>
        <button type='button' aria-label='Previous criterion' disabled={place === 0} onClick={() => move(list[place - 1].code)} className='flex h-11 w-11 items-center justify-center rounded-xl border border-line text-soft disabled:opacity-40'><ChevronLeft aria-hidden className='h-5 w-5' /></button>
        <p className='flex-1 text-center text-xs text-muted'>Criterion {place + 1} of {list.length}</p>
        <button type='button' aria-label='Next criterion' disabled={place === list.length - 1} onClick={() => move(list[place + 1].code)} className='flex h-11 w-11 items-center justify-center rounded-xl border border-line text-soft disabled:opacity-40'><ChevronRight aria-hidden className='h-5 w-5' /></button>
    </div>;
    const share = percent(data.score.completed, data.score.total);
    const summary = <div className='space-y-2'>
        <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted'><StatusBadge state={runState(run)} late={runLate(run)} /><span className='text-sm'><ScorePill score={data.score.score} /></span></div>
        <div className='flex items-center gap-3'><div role='progressbar' aria-label='Criteria completed' aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} className='h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-line'><div className='h-full rounded-full' style={{ width: share + '%', background: scoreFill(share) }} /></div><span className='shrink-0 text-xs text-muted'>{data.score.completed} of {data.score.total} criteria · {share}%</span></div>
        <Segmented label='Assessment views' value={view} onChange={setView} options={[{ value: 'criteria', label: 'Criteria' }, { value: 'themes', label: 'Themes' }, { value: 'review', label: 'Review and history' }]} />
    </div>;

    const filters = <div className='space-y-3'>
        <div className='grid grid-cols-2 gap-3'>
            <SelectField label='Theme' value={theme} onChange={(e) => { setTheme(e.target.value); setSelected(''); }}><option value=''>All themes</option>{program.themes.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</SelectField>
            <SelectField label='Stage' value={stage} onChange={(e) => { setStage(e.target.value); setSelected(''); }}><option value=''>All stages</option>{program.stages.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</SelectField>
        </div>
        <Segmented<Show> label='Show criteria' value={show} onChange={(v) => { setShow(v); setSelected(''); }} options={[{ value: 'all', label: 'All', count: count('all') }, { value: 'open', label: 'To do', count: count('open') }, ...(baseline ? [] : [{ value: 'evidence' as const, label: 'No evidence', count: count('evidence') }]), { value: 'done', label: 'Answered', count: count('done') }]} />
    </div>;
    const criteriaList = <div className='min-w-0 space-y-3'>{filters}
        {list.length ? <ul className='space-y-2'>{list.map((x) => {
            const r = results.get(x.code), on = wide && x.code === code;
            return <li key={x.code}><button type='button' aria-current={on || undefined} onClick={() => move(x.code)} className={`flex min-h-16 w-full items-center gap-3 rounded-xl border bg-panel p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${on ? 'border-brand' : 'border-line'}`}>
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${r?.status === 'assessed' ? 'text-black' : 'border border-line text-muted'}`} style={r?.status === 'assessed' ? { background: scoreFill(Number(r.score) * 20) } : undefined}>{r ? (r.status === 'na' ? 'N/A' : r.score) : '–'}</span>
                <span className='min-w-0 flex-1'><span className='block break-words text-sm font-semibold text-ink'>{x.title}</span><span className='mt-0.5 block text-xs text-muted'>{program.themes.find((t) => t.code === x.themeCode)?.name}</span>{(drafts[x.code] || needsEvidence(x.code)) && <span className='mt-1 flex flex-wrap gap-1'>{drafts[x.code] && <Badge tone='warn'>Not saved</Badge>}{needsEvidence(x.code) && <Badge tone='warn'>Needs evidence</Badge>}</span>}</span>
                <ChevronRight aria-hidden className='h-4 w-4 shrink-0 text-muted' />
            </button></li>;
        })}</ul> : <EmptyState title='No criteria to show' action={<Button variant='secondary' onClick={() => { setTheme(''); setStage(''); setShow('all'); }}>Show all criteria</Button>}>{show === 'open' ? 'Every criterion here has an answer.' : show === 'evidence' ? 'Every scored criterion here has evidence.' : 'No criterion matches this theme and stage.'}</EmptyState>}
    </div>;

    const mod = moderated[code], reviewing = run.status === 'submitted' && mayReview;
    const detail = c && <div className='min-w-0 space-y-3'>
        <section className={panel + ' space-y-2'}>
            <p className='text-xs text-muted'>{program.themes.find((t) => t.code === c.themeCode)?.name} · {program.stages.find((s) => s.code === c.stage)?.name ?? words(c.stage)} · {c.code}</p>
            <h2 className='text-base font-semibold'>{c.title}</h2><p className='text-sm text-soft'>{c.question}</p>
            <div className='flex flex-wrap gap-2 pt-1'><Button variant='secondary' onClick={() => setGuide(true)}><BookOpen aria-hidden className='h-4 w-4' />Guidance</Button>{can.actions && <Button variant='secondary' onClick={() => setActing(true)}><Target aria-hidden className='h-4 w-4' />Improvement action</Button>}</div>
        </section>
        {previous && <Section title='Last result' right={editable ? <Button variant='secondary' onClick={() => edit(code, () => ({ ...draftOf(previous), ...(baseline ? { attachments: [], attachmentIds: [], links: [] } : {}) }))}>Use again</Button> : undefined} note={editable ? 'If you use it again, check that it still applies to this period.' : undefined}><ResultView result={previous} unsaved={unsaved} onError={setIssue} /></Section>}
        {editable ? <>
            <Section title='Level' right={saved ? <Badge tone='brand'>Answered</Badge> : undefined}>
                <LevelPicker levels={c.levels} value={draft.status === 'assessed' ? draft.score : null} previous={previous?.status === 'assessed' ? previous.score : null} onPick={(n) => edit(code, () => ({ status: 'assessed', score: n }))} />
                <button type='button' aria-pressed={draft.status === 'na'} onClick={() => edit(code, () => ({ status: 'na' }))} className={`flex min-h-12 w-full items-center gap-3 rounded-xl border p-3 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${draft.status === 'na' ? 'border-brand bg-brand/10' : 'border-line'}`}><span className='min-w-0 flex-1'>Not applicable</span>{draft.status === 'na' && <Check aria-hidden className='h-5 w-5 text-brand' />}</button>
                {draft.status === 'na' && <TextArea label='Why it does not apply' required maxLength={1000} value={draft.naReason} error={reasonNeeded === code && !draft.naReason.trim() ? 'Give the reason.' : undefined} onChange={(e) => { const v = e.target.value; edit(code, () => ({ naReason: v })); }} />}
            </Section>
            {!baseline && draft.status === 'assessed' && <Section title='Evidence' right={hasEvidence(draft) ? <Badge tone='brand'>Given</Badge> : <Badge tone='warn'>Needed</Badge>} note='An observation, an interview, a linked record or a file. At least one is needed before you submit.'>
                <TextArea label='Observation' maxLength={3000} value={draft.explanation} onChange={(e) => { const v = e.target.value; edit(code, () => ({ explanation: v })); }} />
                <TextArea label='Interview' hint='Who was interviewed, and what they explained.' maxLength={3000} value={draft.interview} onChange={(e) => { const v = e.target.value; edit(code, () => ({ interview: v })); }} />
                <EvidenceList links={draft.links} attachments={draft.attachments} unsaved={unsaved} onError={setIssue} onRemoveLink={(l) => edit(code, (d) => ({ links: d.links.filter((x) => x.type !== l.type || x.id !== l.id) }))} onRemoveFile={(a) => edit(code, (d) => ({ attachments: d.attachments.filter((x) => x.id !== a.id), attachmentIds: d.attachmentIds.filter((x) => x !== a.id) }))} />
                <div className='flex flex-wrap gap-2'><Button variant='secondary' onClick={() => setPicker(true)}><Link2 aria-hidden className='h-4 w-4' />Link a record</Button><FileButton label={busy === 'attachment' ? 'Uploading…' : 'Attach a file'} accept='application/pdf,image/jpeg,image/png' disabled={!!busy} onFile={(f) => void upload(f)} /></div>
                <p className='text-xs text-muted'>PDF, JPEG or PNG, up to 8 MB.</p>
                <TextArea label='Finding or opportunity' maxLength={3000} value={draft.finding} onChange={(e) => { const v = e.target.value; edit(code, () => ({ finding: v })); }} />
            </Section>}
            {drafts[code] && <Button className='w-full' busy={busy === 'result'} disabled={!!busy} onClick={() => void save(true)}>{place >= 0 && place < list.length - 1 ? 'Save and next' : 'Save and finish'}</Button>}
        </> : <Section title='Result'>{saved ? <ResultView result={saved} unsaved={unsaved} onError={setIssue} /> : <p className='text-sm text-muted'>Not assessed yet.</p>}</Section>}
        {reviewing && saved?.status === 'assessed' && <Section title='Change the level' note='Only when the evidence supports a different level.'>
            <LevelPicker levels={c.levels} value={mod?.score ?? saved.score} onPick={(n) => setModerated((old) => ({ ...old, [code]: { score: n, reason: old[code]?.reason ?? '' } }))} />
            {mod && mod.score !== saved.score && <><TextArea label='Reason for the change' required maxLength={2000} value={mod.reason} onChange={(e) => setModerated((old) => ({ ...old, [code]: { ...mod, reason: e.target.value } }))} /><Button className='w-full' busy={busy === 'moderate'} disabled={!!busy || !mod.reason.trim()} onClick={() => void moderate()}>Save the changed level</Button></>}
        </Section>}
    </div>;

    const last = !baseline && run.status !== 'closed' ? data.configuration.latestScore : null, target = Number(run.target) || null;
    const themes = <Section title='Score by theme' note={target ? `Blue marks the ${last ? 'last result' : 'target'}. The target is ${target}/5 · ${Math.round(target * 20)}%.` : undefined}>
        <ScoreBar label='All themes' score={data.score.score} reference={target} note={`${data.score.completed} of ${data.score.total} criteria · ${share}%`} />
        <div className='divide-y divide-line border-t border-line'>{(data.score.themes as Row[]).filter((t) => t.total > 0).map((t) => { const before = (last?.themes as Row[] | undefined)?.find((x) => x.code === t.code)?.score; return <ScoreBar key={t.code} label={t.name} score={t.score} reference={typeof before === 'number' ? before : last ? null : target} referenceLabel={last ? 'Last result' : 'Target'} note={`${t.completed} of ${t.total} criteria · ${percent(t.completed, t.total)}%${t.na ? ` · ${t.na} not applicable` : ''}`} onClick={() => { setTheme(t.code); setStage(''); setShow('all'); setSelected(''); setView('criteria'); }} />; })}</div>
        {(data.score.themes as Row[]).some((t) => !t.total) && <p className='text-xs text-muted'>No criteria yet for: {(data.score.themes as Row[]).filter((t) => !t.total).map((t) => t.name).join(', ')}.</p>}
    </Section>;

    const closed = run.status === 'closed', submitted = ['submitted', 'reviewed', 'closed'].includes(run.status), who = (...roles: string[]) => named(...roles).map(nameOf).join(', ') || 'Anyone with the right at this site';
    const steps: Array<{ label: string; done: boolean; by: string }> = baseline
        ? [{ label: 'Score the criteria', done: closed || !open, by: closed || !open ? (run.contributors ?? []).map(nameOf).join(', ') : who('assessees', 'assessors') }, { label: 'Verify the baseline', done: closed, by: closed ? `${nameOf(run.verifiedBy)}, ${day(run.verifiedAt)}` : who('verifiers') }]
        : [{ label: 'Score and submit', done: submitted, by: submitted ? `${nameOf(run.submittedBy)}, ${day(run.submittedAt)}` : who('assessors') },
            ...(moderation ? [{ label: 'Review the scores', done: ['reviewed', 'closed'].includes(run.status), by: ['reviewed', 'closed'].includes(run.status) ? `${nameOf(run.reviewedBy)}, ${day(run.reviewedAt)}` : who('moderators') }] : []),
            { label: approval ? 'Approve the result' : 'Finish the assessment', done: closed, by: closed ? `${nameOf(run.closedBy)}, ${day(run.closedAt)}` : approval ? who('approvers') : who('assessors', 'champion') }];
    const nowAt = steps.findIndex((s) => !s.done);
    const openSnapshot = async (s: Row) => { setBusy('snapshot'); setIssue(''); try { setSnapshot({ ...(await post<Row>('snapshot', { id, snapshotId: s.id })), kindLabel: words(s.kind), at: s.at }); } catch (e) { setIssue(messageOf(e)); } finally { setBusy(''); } };
    const review = <>
        <Section title='Progress'><ol className='space-y-3'>{steps.map((s, i) => <li key={s.label} aria-current={i === nowAt ? 'step' : undefined} className='flex gap-3'><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold ${s.done ? 'border-brand bg-brand text-onbrand' : i === nowAt ? 'border-brand text-brand' : 'border-line text-muted'}`}>{s.done ? <Check aria-label='Done' className='h-4 w-4' /> : i + 1}</span><div className='min-w-0'><p className='text-sm font-semibold'>{s.label}{i === nowAt && <span className='font-normal text-muted'> (now)</span>}</p><p className='break-words text-xs text-muted'>{s.by}</p></div></li>)}</ol></Section>
        {mayReview && <Section title='Your review'><TextArea label='Review note (optional)' maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /><Button variant='secondary' onClick={() => confirm.ask({ title: 'Return for changes?', message: 'The assessors can edit the answers again.', confirmLabel: 'Return', reason: { label: 'What must change', minLength: 1 } }, (reason) => step('review', { decision: 'return', note: reason })())}>Return for changes</Button></Section>}
        <Section title='Details'><Facts items={[['Type', kindName(run.kind)], ['Site', run.siteName], ['Planned for', day(run.scheduledDate)], ['Target', target ? scoreText(target) : 'Not set'], ['Result', <ScorePill key='s' score={data.score.score} />], ['Without evidence', baseline ? 'Not needed for a baseline' : `${bare} of ${data.score.completed} answered · ${percent(bare, data.score.completed)}%`]]} /></Section>
        <Section title='Saved copies' note='A locked copy of every answer is kept at each step.'>{data.snapshots.length ? <ul className='divide-y divide-line'>{data.snapshots.map((s) => <li key={s.id}><button type='button' disabled={!!busy} onClick={() => void openSnapshot(s)} className='flex min-h-12 w-full items-center gap-3 rounded-lg px-1 text-left text-sm hover:bg-page disabled:opacity-50'><span className='flex-1'>{words(s.kind)}</span><span className='text-xs text-muted'>{day(s.at)}</span><ChevronRight aria-hidden className='h-4 w-4 text-muted' /></button></li>)}</ul> : <p className='text-sm text-muted'>None yet.</p>}</Section>
    </>;

    return <Screen title={String(run.programName)} subtitle={`${run.siteName} · ${kindName(run.kind)} · ${day(run.scheduledDate)}`} onBack={() => void back()} actions={primary ? <Button busy={busy === 'result'} disabled={!!busy} onClick={primary.run}>{primary.label}</Button> : undefined} toolbar={inside ? stepper || undefined : summary}>
        <span ref={body} hidden />
        {data.testMode && !inside && <p className='rounded-xl border-2 border-blue-500 bg-panel p-3 text-sm'>Test mode: your overrides are audited.</p>}
        {issue && <Alert tone='error'>{issue}</Alert>}{notice && <Alert tone='success'>{notice}</Alert>}
        {run.status === 'draft' && run.reviewNote && !inside && <Alert tone='warn'>Returned by {nameOf(run.reviewedBy)}: {run.reviewNote}</Alert>}
        {view === 'criteria' ? (wide ? <div className='grid grid-cols-[minmax(18rem,24rem)_1fr] items-start gap-4'><div className='sticky top-0 max-h-[calc(100dvh-17rem)] overflow-y-auto overscroll-contain pr-1'>{criteriaList}</div><div className='min-w-0 space-y-3'>{stepper}{detail}</div></div> : detail || criteriaList) : view === 'themes' ? themes : review}
        {program.contentStatus === 'starter' && !inside && <p className='text-xs text-muted'>This program has starter criteria only, so the score does not cover the full program.</p>}
        {picker && <RecordPicker onClose={() => setPicker(false)} onPick={(hit) => { edit(code, (d) => (d.links.some((x) => x.type === hit.type && x.id === hit.id) ? {} : { links: [...d.links, { type: hit.type, id: hit.id }] })); setPicker(false); }} />}
        {guide && c && <Sheet title='Guidance' onClose={() => setGuide(false)}><Facts items={[['How to assess', c.guidance], ['Examples of evidence', c.evidenceExamples], ...(c.visualGuidance ? [['Pictures', c.visualGuidance] as [string, string]] : []), ...(c.references?.length ? [['References', c.references.map((r: unknown) => (typeof r === 'string' ? r : JSON.stringify(r))).join(', ')] as [string, string]] : [])]} />{!editable && !reviewing && <div className='space-y-2'><p className='text-xs text-muted'>The five levels</p><ol className='space-y-2'>{c.levels.map((l: Row) => <li key={l.level} className='text-sm'><strong>{l.level}.</strong> {l.description}</li>)}</ol></div>}</Sheet>}
        {acting && c && <ActionSheet run={run} criterion={c} uid={uid} onClose={() => setActing(false)} onDone={() => { setActing(false); setNotice('Improvement action created.'); }} />}
        {snapshot && <Sheet title={`${snapshot.kindLabel}, ${day(snapshot.at)}`} onClose={() => setSnapshot(null)}><p className='text-sm'><ScorePill score={snapshot.score.score} /> <span className='text-muted'>· {snapshot.score.completed} of {snapshot.score.total} criteria</span></p><ul className='divide-y divide-line'>{snapshot.results.map((r: Row) => <li key={r.criterionCode} className='space-y-2 py-3'><p className='text-sm font-semibold'>{snapshot.program.criteria.find((x: Row) => x.code === r.criterionCode)?.title ?? r.criterionCode}</p><ResultView result={r} unsaved={unsaved} onError={setIssue} /></li>)}</ul></Sheet>}
        {confirm.sheet}
    </Screen>;
}
