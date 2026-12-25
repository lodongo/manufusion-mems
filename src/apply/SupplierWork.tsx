import { useState } from 'react';
import { Alert, Field, TextArea } from '../components/ui';
import { Badge, Button, Toggle } from '../admin/kit';
import { HoursSheet, LevelChips, PricedView, hoursText, type LevelView } from '../components/HoursForm';
import { FilePick } from '../org/PoExtras';
import type { Upload } from '../org/fileTools';
import type { Priced, Terms } from '../shared/serviceRates';

// The supplier's side of a service order: accept the job, record arrival and finish, and send the hours.

export interface WorkData {
    entry: string; start: string; end: string; kind: string; terms: Terms;
    jobs: Array<{ id: string; title: string; scope: string; site: string; status: string; statusLabel: string; priorityName: string; neededBy: string; supervisorName: string; times: Record<string, string>; levels: LevelView[]; limitValue: number; limitHours: number; used: number; usedHours: number }>;
    sheets: Array<{ id: string; jobId: string; status: string; statusLabel: string; periodFrom: string; periodTo: string; priced: Priced; claimed: { total: number }; decisionNote: string; invoiced: boolean }>;
}
type Post = <T>(body: Record<string, unknown>) => Promise<T>;
export function SupplierWork({ w, today, post, done }: { w: WorkData; today: string; post: Post; done: () => Promise<void> }) {
    const [name, setName] = useState(''), [open, setOpen] = useState(w.jobs.find((j) => ['released', 'finished'].includes(j.status))?.id ?? ''), cur = w.terms.currency, m = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
    return (
        <section className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
            <h2 className='text-sm font-semibold text-ink'>Jobs</h2>
            <p className='text-sm text-soft'>Work from {w.start} to {w.end}. Start only when a job is shown here. Confirmed hours can be invoiced.</p>
            {w.jobs.some((j) => ['released', 'finished'].includes(j.status)) && <Field label='Your name *' value={name} maxLength={80} autoComplete='name' onChange={(e) => setName(e.target.value)} />}
            {!w.jobs.length && <p className='text-sm text-muted'>No job is released yet.</p>}
            <ul className='space-y-2'>{[...w.jobs].sort((a, b) => Number(['closed', 'cancelled'].includes(a.status)) - Number(['closed', 'cancelled'].includes(b.status))).map((j) => <li key={j.id} className='rounded-xl border border-line p-3'>
                <button type='button' aria-expanded={open === j.id} onClick={() => setOpen(open === j.id ? '' : j.id)} className='flex min-h-11 w-full items-start justify-between gap-2 text-left'><span className='min-w-0'><span className='block break-words text-sm font-medium text-ink'>{j.title}</span><span className='text-xs text-muted'>{j.id} · {j.priorityName}</span></span><Badge tone={j.status === 'closed' ? 'brand' : j.status === 'cancelled' ? 'danger' : 'warn'}>{j.statusLabel}</Badge></button>
                {open === j.id && <JobView j={j} w={w} name={name} today={today} post={post} done={done} cur={cur} m={m} />}
            </li>)}</ul>
        </section>
    );
}
function JobView({ j, w, name, today, post, done, cur, m }: { j: WorkData['jobs'][number]; w: WorkData; name: string; today: string; post: Post; done: () => Promise<void>; cur: string; m: (n: number) => string }) {
    const [mode, setMode] = useState<'' | 'hours' | 'finish'>(''), [note, setNote] = useState(''), [sure, setSure] = useState(false), [file, setFile] = useState<Upload | null>(null), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
    const running = j.status === 'released', sheets = w.sheets.filter((t) => t.jobId === j.id), who = { name, confirm: true, jobId: j.id }, noName = name.trim().length < 3;
    const step = async (action: string) => { setBusy(true); setProblem(''); try { await post({ ...who, action, note }); setMode(''); setNote(''); await done(); } catch (e) { setProblem(e instanceof Error ? e.message : 'Try again.'); } finally { setBusy(false); } };
    return (
        <div className='mt-3 space-y-3'>
            <p className='whitespace-pre-line text-sm text-ink'>{j.scope}</p>
            <p className='text-xs text-muted'>{[j.site, j.neededBy && `needed by ${j.neededBy}`, `ask for ${j.supervisorName}`].filter(Boolean).join(' · ')}</p>
            {j.levels.length > 0 && <LevelChips levels={j.levels} />}
            <p className='text-sm text-soft'>{cur} {m(j.used)} confirmed of {m(j.limitValue)} at most{j.limitHours ? `, ${hoursText(j.usedHours)} of ${hoursText(j.limitHours)}` : ''}</p>
            {problem && <Alert tone='error'>{problem}</Alert>}
            {noName && ['released', 'finished'].includes(j.status) && <p className='text-xs text-soft'>Enter your name above first.</p>}
            {!mode && <div className='flex flex-wrap gap-2'>
                {running && !j.times.respondedAt && <Button busy={busy} disabled={noName} onClick={() => void step('respond')}>Accept the job</Button>}
                {running && j.times.respondedAt && !j.times.arrivedAt && <Button busy={busy} disabled={noName} onClick={() => void step('arrive')}>We are on site</Button>}
                {running && j.times.arrivedAt && <Button disabled={noName} onClick={() => setMode('finish')}>Work is finished</Button>}
                {w.entry !== 'ours' && ['released', 'finished'].includes(j.status) && j.times.arrivedAt && <Button variant='secondary' disabled={noName} onClick={() => setMode('hours')}>Enter hours</Button>}
            </div>}
            {mode === 'finish' && <div className='space-y-2'><TextArea label='What was done *' value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} /><div className='flex gap-2'><Button className='flex-1' busy={busy} disabled={note.trim().length < 10} onClick={() => void step('finish')}>Finished</Button><Button variant='secondary' onClick={() => setMode('')}>Back</Button></div></div>}
            {mode === 'hours' && <div className='space-y-3'>
                <HoursSheet terms={w.terms} today={today} first={j.times.calledAt?.slice(0, 10)} busy={busy} sendLabel='Send the hours' extraGaps={sure ? [] : ['your confirmation']}
                    extra={<><FilePick label='Signed timesheet or report, if you have one' value={file} onPick={setFile} onError={setProblem} /><div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='These hours are true' checked={sure} onChange={setSure} /><span>These hours are true, and I may send them</span></div></>}
                    preview={(e) => post<Priced>({ ...who, action: 'preview', ...e })} send={async (e) => { await post({ ...who, action: 'hours', ...e, files: file ? [file] : [] }); setMode(''); await done(); }} />
                <Button variant='secondary' className='w-full' onClick={() => setMode('')}>Back</Button>
            </div>}
            {sheets.map((t) => <details key={t.id} className='rounded-xl border border-line px-3'><summary className='flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm'><span>{t.periodFrom}, {cur} {m(t.priced.total)}</span><Badge tone={t.status === 'confirmed' ? 'brand' : t.status === 'returned' ? 'danger' : 'warn'}>{t.invoiced ? 'Invoiced' : t.status === 'confirmed' ? 'Can be invoiced' : t.statusLabel}</Badge></summary><div className='space-y-2 pb-3'><PricedView p={t.priced} terms={w.terms} claimed={t.claimed.total} />{t.decisionNote && <p className='text-sm text-soft'>{t.decisionNote}</p>}</div></details>)}
        </div>
    );
}
