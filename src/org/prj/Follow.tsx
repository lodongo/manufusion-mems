import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronRight, Circle, CircleDashed, ClipboardCheck, ExternalLink, Hand, Zap } from 'lucide-react';
import { navigate } from '../../lib/route';
import { Button } from '../../admin/kit';
import Sheet from '../../components/Sheet';
import { BUY_STEPS, type BuyStep } from '../../shared/projectItems';
import { SOURCING, TRACK, WAITS, TRAIL, type FactKey, type Standing } from '../../shared/planTrack';
import { REF_INK, pctOf, scoreFill, scoreInk } from '../../shared/score';
import { money } from './moneyView';
import type { Buy } from './PhasePlan';
import type { Sum } from './SiteLog';

// What MEMS follows by itself: the sign on every row, where the figure comes from, and the purchase behind it.

const day = (d: string) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: '2-digit' }) : '');
/** Lightning: from the records. Board: from the site log or an approval. Hand: recorded by people. */
export const How = ({ auto, human }: { auto: boolean; human?: boolean }) => { const Icon = !auto ? Hand : human ? ClipboardCheck : Zap, text = !auto ? 'Recorded by hand' : human ? 'Closes from the site log, a document or an approval' : 'Closes from the records'; return <span role='img' aria-label={text} title={text} className='ml-1.5 inline-flex align-[-2px]' style={{ color: auto ? REF_INK : undefined }}><Icon aria-hidden className={`h-3.5 w-3.5 ${auto ? '' : 'text-muted'}`} /></span>; };

/** Looks again every few seconds while the page is in view, and at once when the person comes back to it. */
export function useLive(look: () => void, seconds = 20, on = true) {
    const last = useRef(look); last.current = look;
    useEffect(() => { if (!on) return; let at = Date.now(); const go = () => { if (document.visibilityState !== 'visible' || Date.now() - at < 5000) return; at = Date.now(); last.current(); }, t = window.setInterval(go, seconds * 1000); document.addEventListener('visibilitychange', go); window.addEventListener('focus', go); return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', go); window.removeEventListener('focus', go); }; }, [seconds, on]);
}
/** The state of one followed milestone or activity, with the purchases it was read from. */
export function FollowPanel({ s, buys, currency, sum }: { s: Standing; buys: Buy[]; currency: string; sum?: Sum }) {
    const [open, setOpen] = useState<Buy | null>(null), own = buys.filter((b) => s.buys.includes(b.id)), purchase = s.key !== 'work' && s.key in Object.fromEntries(TRAIL.map((k) => [k, 1]));
    return <section className='space-y-2 rounded-xl border border-line bg-panel p-3'><div className='flex items-start justify-between gap-3 text-sm'><span className='min-w-0 text-ink'><How auto human={s.human} /> <span className='font-semibold'>{s.key === 'work' ? 'From its activities' : TRACK[s.key]}</span></span><span className='shrink-0 font-semibold tabular-nums' style={{ color: scoreInk(s.pct) }}>{s.pct}%</span></div>
        <div className='h-2 overflow-hidden rounded-full bg-line'><div className='h-full rounded-full' style={{ width: `${s.pct}%`, background: scoreFill(s.pct) }} /></div>
        {sum && sum.kind === 'site' && <p className='text-xs tabular-nums text-soft'>{sum.done} of {sum.total} {sum.unit} confirmed{sum.waiting ? `, ${sum.waiting} to confirm` : ''}{sum.had ? `, after ${sum.had}% recorded before` : ''}</p>}
        {s.wait && <p className='text-sm text-soft'>{WAITS[s.wait]}.</p>}{sum && sum.kind === 'paper' && sum.waiting > 0 && <p className='text-xs text-soft'>Sent, waits for its approval</p>}
        {s.at && <p className='text-xs text-soft'>Reached {day(s.at)}</p>}{!own.length && purchase && <p className='text-sm text-soft'>Nothing is requested for this scope yet.</p>}
        {own.length > 0 && <ul className='divide-y divide-line'>{own.map((b) => <BuyRow key={b.id} b={b} at={s.key === 'work' ? undefined : (s.key as FactKey)} onOpen={() => setOpen(b)} />)}</ul>}{open && <BuySheet b={open} currency={currency} onClose={() => setOpen(null)} />}</section>;
}
/** A purchase without a scope proposal has no negotiation, agreement or onboarding steps. */
const stepsOf = (b: Buy) => TRAIL.filter((k) => !(SOURCING as readonly string[]).includes(k) || !!b.facts?.[k]);
export function BuyRow({ b, at, onOpen }: { b: Buy; at?: FactKey; onOpen: () => void }) {
    const f = at && b.facts?.[at], steps = stepsOf(b), done = steps.filter((k) => (b.facts?.[k]?.pct ?? 0) >= 100).length, p = f ? f.pct : pctOf(done, steps.length) ?? 0;
    return <li><button type='button' onClick={onOpen} className='flex min-h-14 w-full items-center gap-3 py-2 text-left text-sm active:bg-line'><span className='min-w-0 flex-1'><span className='block break-words font-medium text-ink'>{b.ref}{b.supplier ? `, ${b.supplier}` : ''}</span><span className='block text-xs text-soft'>{b.next}{b.who ? `, ${b.who}` : ''}</span></span><span className='shrink-0 text-xs font-semibold tabular-nums' style={{ color: scoreInk(p) }}>{p}%</span><ChevronRight aria-hidden className='h-4 w-4 shrink-0 text-soft' /></button></li>;
}
/** One purchase from the requirement to the payment, and the way to the record itself. */
export function BuySheet({ b, currency, onClose }: { b: Buy; currency: string; onClose: () => void }) {
    const steps = stepsOf(b), done = steps.filter((k) => (b.facts?.[k]?.pct ?? 0) >= 100).length, p = pctOf(done, steps.length) ?? 0, link = b.orderId ? `procurement_orders/${b.orderId}` : b.link;
    return <Sheet title={b.ref} onClose={onClose} footer={link ? <Button className='w-full' onClick={() => { onClose(); navigate(`organization_home/${link}`); }}><ExternalLink aria-hidden className='h-4 w-4' /> Open {b.orderId ? 'the order' : 'the record'}</Button> : undefined}>
        <dl className='divide-y divide-line text-sm'>{([['What', b.title], ['Supplier', b.supplier ?? ''], ['Value', money(Math.round(b.amount), currency)], ['Now', b.step ? BUY_STEPS[b.step as BuyStep] : 'Finished'], ['Next', b.step ? b.next : ''], ['Waits for', b.who]] as const).filter(([, v]) => v).map(([l, v]) => <div key={l} className='flex justify-between gap-3 py-2'><dt className='text-soft'>{l}</dt><dd className='min-w-0 break-words text-right text-ink'>{v}</dd></div>)}</dl>
        <p className='flex justify-between text-sm font-semibold'><span className='text-ink'>Steps done</span><span className='tabular-nums' style={{ color: scoreInk(p) }}>{p}% ({done} of {steps.length})</span></p>
        <ol className='divide-y divide-line text-sm'>{steps.map((k) => { const f = b.facts?.[k], v = f?.pct ?? 0, Icon = v >= 100 ? CheckCircle2 : v > 0 ? CircleDashed : Circle; return <li key={k} className='flex min-h-11 items-center gap-3 py-1.5'><Icon aria-hidden className='h-5 w-5 shrink-0' style={{ color: v > 0 ? scoreInk(v) : undefined }} /><span className={`min-w-0 flex-1 ${v > 0 ? 'text-ink' : 'text-soft'}`}>{TRACK[k]}</span><span className='shrink-0 text-xs tabular-nums text-soft'>{v >= 100 ? day(f!.at) || 'Done' : v > 0 ? `${v}%` : ''}</span></li>; })}</ol>
    </Sheet>;
}
