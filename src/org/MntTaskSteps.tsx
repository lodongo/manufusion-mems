import { useState } from 'react';
import { CircleCheck, ListChecks } from 'lucide-react';
import { Field } from '../components/ui';
import { Button } from '../admin/kit';
import { maxStepMinutes, stepProgress, suggestStepMinutes } from '../shared/taskSteps';

type Execution = { status?: string; startedAt?: string; stepChecks?: unknown; stepChecksRequired?: boolean; performers?: string[]; stoppedEarly?: { openSteps?: number[] } };

/**
 * Personal step checklist of a task: each step is ticked complete by the person who did it, with the time it took.
 * The server re-checks the execution team, the task state and the time bound, and audits every tick.
 */
export default function MntTaskSteps({ steps, execution, me, canCheck, busy, testOverride, onCheck }: {
    steps: string[]; execution: Execution; me: string; canCheck: boolean; busy: boolean; testOverride?: boolean;
    onCheck: (step: number, title: string, done: boolean, minutes?: number) => Promise<boolean>;
}) {
    const [open, setOpen] = useState<number | null>(null);
    const [minutes, setMinutes] = useState('');
    if (!steps.length) return null;
    const p = stepProgress(steps, execution.stepChecks);
    const active = execution.status === 'in_progress';
    const performer = (execution.performers || []).includes(me);
    const editable = canCheck && active && performer;
    const max = maxStepMinutes(String(execution.startedAt || ''));
    const value = Number(minutes), invalid = !minutes.trim() ? 'Enter the time taken.' : !Number.isInteger(value) || value < 1 ? 'Whole minutes, at least 1.' : value > max ? `At most ${max} min (time since the task started).` : '';
    const expand = (i: number) => {
        if (!editable) return;
        const c = p.checks[i];
        if (c && c.by !== me) return;
        setOpen((v) => (v === i ? null : i));
        setMinutes(String(c ? c.minutes : suggestStepMinutes(String(execution.startedAt || ''), p.checks, me)));
    };
    const save = async (i: number, done: boolean) => {
        if (done && invalid) return;
        if (await onCheck(i, steps[i], done, done ? value : undefined)) setOpen(null);
    };
    const pct = Math.round((100 * p.done) / p.total);
    return (
        <section aria-label="Task steps" className={'space-y-2 rounded-2xl border bg-panel p-3 ' + (testOverride ? 'border-2 border-blue-500' : 'border-line')}>
            <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold"><ListChecks size={18} aria-hidden />Steps</h3>
                <span className="text-xs tabular-nums text-soft">{p.done}/{p.total} complete · {p.minutes} min</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden><div className="h-full bg-emerald-600" style={{ width: pct + '%' }} /></div>
            {editable && <p className="text-xs text-soft">Tick each step yourself when it is done and enter the time it took. Every step must be complete before you end the task.</p>}
            {!active && !p.done && execution.stepChecksRequired !== true && <p className="text-xs text-soft">Steps are ticked while the task is in progress.</p>}
            {execution.stoppedEarly && <p className="text-xs text-amber-600">Work stopped before completion; open steps: {(execution.stoppedEarly.openSteps || []).join(', ') || '—'}.</p>}
            <ol className="space-y-1">
                {steps.map((title, i) => {
                    const c = p.checks[i], mine = !!c && c.by === me, locked = !editable || (!!c && !mine);
                    return (
                        <li key={i} className={'rounded-xl border ' + (c ? 'border-emerald-600/40 bg-emerald-600/5' : open === i ? 'border-brand' : 'border-line bg-page')}>
                            <label className={'flex min-h-12 items-start gap-3 p-2 ' + (locked ? '' : 'cursor-pointer')}>
                                <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0" checked={!!c} disabled={locked || busy} aria-describedby={'step-meta-' + i} onChange={() => expand(i)} />
                                <span className="min-w-0 flex-1">
                                    <span className="block break-words text-sm"><b className="tabular-nums">{i + 1}.</b> {title}</span>
                                    <span id={'step-meta-' + i} className="block text-xs text-soft">
                                        {c ? <span className="inline-flex items-center gap-1 text-emerald-700"><CircleCheck size={12} aria-hidden />{c.name || 'Checked'} · {c.minutes} min · {new Date(c.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span> : editable ? 'Tap to mark complete' : 'Open'}
                                    </span>
                                </span>
                            </label>
                            {open === i && (
                                <div className="space-y-2 border-t border-line p-2">
                                    <Field label="Time taken (minutes) *" type="number" inputMode="numeric" min={1} max={max} step={1} value={minutes} error={invalid || undefined} hint={`Suggested from your last tick · at most ${max} min`} onChange={(e) => setMinutes(e.target.value)} />
                                    <div className="flex flex-wrap gap-2">
                                        <Button testOverride={testOverride} busy={busy} disabled={!!invalid} onClick={() => save(i, true)}><CircleCheck size={16} />{c ? 'Save time' : 'Mark complete'}</Button>
                                        {c && <Button variant="secondary" busy={busy} onClick={() => save(i, false)}>Mark not done</Button>}
                                        <Button variant="secondary" onClick={() => setOpen(null)}>Cancel</Button>
                                    </div>
                                </div>
                            )}
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}
