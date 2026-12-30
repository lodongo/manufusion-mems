import { useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Alert } from '../../components/ui';
import { Button } from '../../admin/kit';
import { Segmented, messageOf, useConfirm } from '../../components/screen';
import { estimate, excess, laborGaps, oneRule, readLabor, setupGaps, type LaborModel } from '../../shared/laborModel';
import { LaborCalendar, LaborCrews, LaborHours, LaborRates } from './LaborRules';
import LaborSimulate from './LaborSimulate';
import { LimitBar, amount, type LaborCtx, type PlanFacts } from './laborKit';

// One labor plan over the whole screen: the plan of a labor line, the terms of a supplier, or the template of a project.

type Tab = 'calendar' | 'hours' | 'rates' | 'crews' | 'simulate';
export default function LaborPlanEditor({ title, model, currency, can, facts, template, fresh, agreed, save = 'Use it', onSave, onClose, today = new Date().toISOString().slice(0, 10) }: { title: string; model: LaborModel; currency: string; can: boolean; facts?: Partial<PlanFacts>; /** A template has no rates and no crews. */ template?: boolean; /** Not saved yet: it can be used without a change, and its labor lines may follow later. */ fresh?: boolean; /** Terms a supplier agreed: its own values stay until they are removed on purpose. */ agreed?: boolean; save?: string; onSave: (m: LaborModel) => void | Promise<void>; onClose: () => void; today?: string }) {
    const [m, setM] = useState(() => (can && !agreed ? oneRule(model) : model)), [tab, setTab] = useState<Tab>('calendar'), [wrong, setWrong] = useState(''), [busy, setBusy] = useState(false), confirm = useConfirm(), est = useMemo(() => estimate(m), [m]), changed = JSON.stringify(m) !== JSON.stringify(model), money = (n: number) => amount(n, currency), gaps = template ? [] : fresh ? setupGaps(m) : laborGaps(m);
    // A list shows its own problem in its form. A single field shows it above, and keeps what was typed.
    const put = (p: Partial<LaborModel>): string => { const next = { ...m, ...p }; try { readLabor(next); const over = p.crews ? excess(next, m) : ''; if (over) return over; setWrong(''); } catch (e) { const text = messageOf(e); if (Object.keys(p).length > 1 || Array.isArray(Object.values(p)[0])) return text; setWrong(text); } setM(next); return ''; };
    const go = async () => { if (gaps.length) return setWrong(gaps.join(' ')); const over = template ? '' : excess(m, agreed ? model : undefined); if (over) return setWrong(`${over} Change it under Labor lines.`); setBusy(true); setWrong(''); try { await onSave(readLabor(m)); } catch (e) { setWrong(messageOf(e)); } finally { setBusy(false); } }, c: LaborCtx = { d: { today, currency, ...facts }, m, est, can, put, money };
    return <section role='dialog' aria-modal='true' aria-label={title} className='fixed inset-0 z-[90] flex flex-col bg-page text-ink'>
        <header className='shrink-0 space-y-2 border-b border-line px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]'><div className='flex items-center gap-2'><button type='button' aria-label='Back' onClick={() => (can && changed ? confirm.ask({ title: 'Leave without saving?', message: 'Your changes to this plan are lost.', confirmLabel: 'Leave', tone: 'danger' }, async () => onClose()) : onClose())} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-soft active:bg-panel'><ArrowLeft className='h-5 w-5' /></button><div className='min-w-0 flex-1'><h1 className='truncate text-base font-semibold'>{title}</h1>{!template && <p className='truncate text-sm font-semibold tabular-nums text-soft'>{money(est.sum.total)}</p>}</div>{can && <Button busy={busy} disabled={(!changed && !fresh) || !!wrong} onClick={() => void go()}>{save}</Button>}</div>
            <Segmented<Tab> label='Parts of the plan' value={tab} onChange={setTab} options={[{ value: 'calendar', label: 'Calendar' }, { value: 'hours', label: 'Shifts and overtime' }, ...(template ? [] : [{ value: 'rates' as const, label: 'Rates' }, { value: 'crews' as const, label: 'Labor lines' }, { value: 'simulate' as const, label: 'Simulation' }])]} /></header>
        <div className='min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3 pb-[max(2rem,env(safe-area-inset-bottom))]'>{wrong && <Alert tone='error'>{wrong}</Alert>}{facts?.limit && ['rates', 'crews', 'simulate'].includes(tab) && <div className='mx-auto max-w-3xl'><LimitBar limit={facts.limit} now={facts.limit.others + est.sum.total * (1 + facts.limit.tax)} money={money} /></div>}<div className='mx-auto max-w-3xl'>{tab === 'calendar' ? <LaborCalendar c={c} /> : tab === 'hours' ? <LaborHours c={c} /> : tab === 'rates' ? <LaborRates c={c} /> : tab === 'crews' ? <LaborCrews c={c} /> : <LaborSimulate c={c} />}</div></div>{confirm.sheet}
    </section>;
}
