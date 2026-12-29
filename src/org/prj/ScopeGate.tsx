import { REF_FILL, REF_INK, gateOf, pctOf, scoreFill, scoreInk } from '../../shared/score';
import { money } from './moneyView';

// The first gate of a scope: the cost approved first, from the business case, against what it costs now.

export type MarkTone = 'bad' | 'gap' | 'wait' | 'part' | 'ok' | 'ref';
const INK: Record<MarkTone, string | undefined> = { bad: scoreInk(0), gap: scoreInk(22), wait: scoreInk(45), part: scoreInk(70), ok: scoreInk(100), ref: REF_INK };
/** Short states of a row, each in the colour of what it means. */
export const Marks = ({ list }: { list: Array<[string, MarkTone]> }) => list.length ? <span className='mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-xs font-semibold'>{list.map(([text, tone]) => <span key={text} className='inline-flex items-center gap-1' style={{ color: INK[tone] }}><span aria-hidden className='h-1.5 w-1.5 shrink-0 rounded-full bg-current' />{text}</span>)}</span> : null;
export const signedPct = (n: number) => `${n > 0 ? '+' : ''}${n}%`;
/** First approved 1,000,000, +361.1% */
export function GateLine({ reference, now, plain }: { reference: number; now: number; plain?: boolean }) {
    const g = gateOf(reference, now); if (!g || !g.difference) return null;
    return <span className='mt-0.5 flex flex-wrap gap-x-2 text-xs tabular-nums'>{!plain && <span style={{ color: REF_INK }}>First approved {money(Math.round(g.reference))}</span>}<span className='font-semibold' style={{ color: scoreInk(g.score) }}>{signedPct(g.pct ?? 0)} ({g.difference > 0 ? '+' : '−'}{money(Math.round(Math.abs(g.difference)))})</span></span>;
}
const Line = ({ label, value, share, fill, ink }: { label: string; value: string; share: number; fill: string; ink?: string }) => <div className='space-y-1'><div className='flex items-baseline justify-between gap-3 text-sm'><span className='text-soft'>{label}</span><span className='text-right font-semibold tabular-nums text-ink' style={{ color: ink }}>{value}</span></div><div className='h-2 overflow-hidden rounded-full bg-line' aria-hidden><div className='h-full rounded-full' style={{ width: `${Math.max(0, Math.min(100, share))}%`, background: fill }} /></div></div>;
/** `whole` is the value of all scopes in the plan, `budget` the approved budget of the project. */
export function ScopeGate({ first, now, whole, budget, currency, off }: { first: number; now: number; whole: number; budget: number; currency: string; off?: boolean }) {
    const g = gateOf(first, now), most = Math.max(first, now, 1), part = pctOf(now, whole), used = pctOf(now, budget);
    return <section className='space-y-3 rounded-xl border border-line bg-panel p-3'>
        <div className='flex items-center justify-between gap-2'><h2 className='text-sm font-semibold text-ink'>First approval against now</h2>{g && <span className='rounded-full px-2 py-1 text-xs font-semibold text-white' style={{ background: g.within ? 'hsl(140 70% 28%)' : `hsl(${Math.round(g.score / 2)} 85% 32%)` }}>{g.within ? 'Within' : 'Above'}</span>}</div>
        {g ? <><Line label='First approved' value={money(g.reference, currency)} share={(g.reference / most) * 100} fill={REF_FILL} ink={REF_INK} /><Line label='Now' value={money(now, currency)} share={(now / most) * 100} fill={scoreFill(g.score)} /><p className='text-right text-sm font-semibold tabular-nums' style={{ color: scoreInk(g.score) }}>{signedPct(g.pct ?? 0)} ({g.difference > 0 ? '+' : g.difference < 0 ? '−' : ''}{money(Math.abs(g.difference), currency)})</p></> : <p className='text-sm text-soft'>It was not in the business case. The first cost that both approve becomes its reference.</p>}
        {!off && <><Line label='Share of all scopes' value={part === null ? 'No cost yet' : `${part}% of ${money(Math.round(whole), currency)}`} share={part ?? 0} fill={REF_FILL} />{used !== null && <Line label='Share of the project budget' value={`${used}% of ${money(Math.round(budget), currency)}`} share={used} fill={used > 100 ? scoreFill(0) : REF_FILL} ink={used > 100 ? scoreInk(0) : undefined} />}</>}
    </section>;
}
/** All scopes together, over the list. */
export function GateStrip({ first, now, compare, linkedPct, currency }: { first: number; now: number; /** Only the scopes that have a first approval. */ compare: number; linkedPct: number | null; currency: string }) {
    const g = gateOf(first, compare);
    return <dl className='grid grid-cols-3 gap-2 rounded-xl border border-line bg-panel p-3 text-xs'><div className='min-w-0'><dt className='text-soft'>First approved</dt><dd className='break-words text-sm font-semibold tabular-nums' style={{ color: REF_INK }}>{first > 0 ? money(Math.round(first), currency) : 'None'}</dd></div><div className='min-w-0'><dt className='text-soft'>Now</dt><dd className='break-words text-sm font-semibold tabular-nums text-ink'>{money(Math.round(now), currency)}</dd>{g && <dd className='font-semibold tabular-nums' style={{ color: scoreInk(g.score) }}>{signedPct(g.pct ?? 0)}</dd>}</div><div className='min-w-0'><dt className='text-soft'>Shared over milestones</dt><dd className='text-sm font-semibold tabular-nums' style={{ color: linkedPct === null ? undefined : scoreInk(linkedPct) }}>{linkedPct === null ? '—' : `${linkedPct}%`}</dd></div></dl>;
}
