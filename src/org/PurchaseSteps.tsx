import { Check, ChevronRight, Minus, X } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Button, useLoad } from '../admin/kit';
import { fmtDate } from '../admin/format';
import { PURCHASE_STEPS, stepStates, type StepState } from '../shared/purchaseSteps';

// The steps of a purchase, shown the same way everywhere: a short strip on each record and the full list on the purchase.

export interface StepLog { records: Array<{ id: string; link: string; status: string }>; last: { at: string; by: string; action: string } | null }
interface Where { id: string; stage: number; state: string; who: string; done: boolean; stopped: boolean; emergency: boolean }

const DOT: Record<StepState, string> = { done: 'bg-emerald-600 text-white', now: 'bg-brand text-onbrand', next: 'border border-line text-muted', stopped: 'bg-red-600 text-white', skipped: 'border border-line text-muted' };
const WORD: Record<StepState, string> = { done: 'Done', now: 'Now', next: 'Next', stopped: 'Stopped', skipped: 'Not needed' };

/** On a record: which step this is, where the purchase stands, and one tap to the whole purchase. Shows nothing while it loads or if the person may not follow the purchase. */
export function PurchaseStrip({ step, refId }: { step: number; refId: string }) {
    const { data } = useLoad(() => callBackend<Where>('/api/org/procurement/purchases/where', { ref: refId }).catch(() => null), [refId]);
    if (!data) return null;
    const states = stepStates(data.stage, data.done, data.stopped, data.emergency ? 3 : 0);
    return (
        <button type='button' onClick={() => navigate(`organization_home/purchases/${data.id}`)} className='block w-full rounded-2xl border border-line bg-panel p-3 text-left active:bg-page'>
            <span className='flex items-center gap-2'>
                <span className='min-w-0 flex-1'>
                    <span className='block text-sm font-semibold text-ink'>Step {step} of {PURCHASE_STEPS.length}: {PURCHASE_STEPS[step - 1].name}</span>
                    <span className='block break-words text-xs text-muted'>{data.done ? 'The purchase is complete' : `${data.stage + 1 === step ? 'Now' : `The purchase is at step ${data.stage + 1}`}: ${data.state}${data.who ? `, with ${data.who}` : ''}`}</span>
                </span>
                <ChevronRight className='h-5 w-5 shrink-0 text-muted' />
            </span>
            <span aria-hidden className='mt-2 flex gap-1'>{states.map((s, i) => <span key={PURCHASE_STEPS[i].key} className={`h-1.5 flex-1 rounded-full ${s === 'done' ? 'bg-emerald-600' : s === 'now' ? 'bg-brand' : s === 'stopped' ? 'bg-red-600' : 'bg-line'}`} />)}</span>
        </button>
    );
}

/** The whole purchase as seven numbered steps: who does it, what happened last, and the record to open. */
export function StepList({ at, done, stopped, emergency, state, who, logs, action, onOpen }: { at: number; done: boolean; stopped: boolean; emergency: boolean; state: string; who: string; logs: StepLog[]; action?: { label: string; run: () => void }; onOpen: (link: string) => void }) {
    const states = stepStates(at, done, stopped, emergency ? 3 : 0);
    return (
        <ol className='rounded-2xl border border-line bg-panel'>
            {PURCHASE_STEPS.map((s, i) => {
                const st = states[i], log = logs[i], live = st === 'now' || st === 'stopped';
                return (
                    <li key={s.key} aria-current={st === 'now' ? 'step' : undefined} className={`flex gap-3 border-b border-line p-3 last:border-b-0 ${live ? 'bg-page' : ''}`}>
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${DOT[st]}`}>{st === 'done' ? <Check className='h-4 w-4' /> : st === 'stopped' ? <X className='h-4 w-4' /> : st === 'skipped' ? <Minus className='h-4 w-4' /> : i + 1}</span>
                        <div className='min-w-0 flex-1 space-y-1'>
                            <p className='flex items-baseline justify-between gap-2'><span className={`text-sm font-semibold ${st === 'next' || st === 'skipped' ? 'text-soft' : 'text-ink'}`}>{s.name}</span><span className='shrink-0 text-xs text-muted'>{WORD[st]}</span></p>
                            {live ? <p className='break-words text-sm text-ink'>{state}{who ? <span className='block text-xs text-muted'>With {who}</span> : null}</p>
                                : st === 'done' && log?.last ? <p className='break-words text-xs text-muted'>{log.last.action}, {log.last.by}, {fmtDate(log.last.at)}</p>
                                : st === 'next' ? <p className='text-xs text-muted'>{s.by}</p> : null}
                            {live && st === 'now' && <p className='text-xs text-soft'>{s.does}</p>}
                            {log?.records.map((r) => r.link ? (
                                <button key={r.id} type='button' onClick={() => onOpen(r.link)} className='flex min-h-11 w-full items-center gap-2 rounded-xl border border-line px-3 text-left active:bg-page'>
                                    <span className='min-w-0 flex-1 truncate font-mono text-xs text-ink'>{r.id}</span><span className='shrink-0 text-xs capitalize text-soft'>{r.status}</span><ChevronRight className='h-4 w-4 shrink-0 text-muted' />
                                </button>
                            ) : <p key={r.id} className='flex justify-between gap-2 text-xs text-muted'><span className='truncate font-mono'>{r.id}</span><span className='capitalize'>{r.status}</span></p>)}
                            {st === 'now' && action && <Button className='w-full sm:w-auto' onClick={action.run}>{action.label}</Button>}
                        </div>
                    </li>
                );
            })}
        </ol>
    );
}
