import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Camera, Check, CheckCheck, Columns3, Flag, ListChecks, Lock, MessageSquarePlus, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '../admin/kit';
import Sheet from '../components/Sheet';
import { Segmented } from '../components/screen';
import type { Choice } from '../shared/maturityAssess';
import type { Prefs } from '../shared/maturityTeam';
import { REF_FILL, scoreFill } from '../shared/score';
import { TEAM_HUE } from './MaturityTeam';
import type { Row } from './maturityUi';

// One criterion at a time, made for one thumb. The five levels lie on an arc around the corner of the chosen hand: a tap
// chooses, and a slide along the arc reads each level out loud on the screen before the finger is lifted. It keeps the
// screen awake, answers with a light vibration, and also works with a keyboard: 1 to 5, and the arrow keys.

export type Pane = { key: string; label: string; count?: string; node?: ReactNode; open?: () => void };
export interface FocusProps {
    prefs: Prefs; wide: boolean; name: string; at: number; total: number; done: number; state: ReactNode; levels: Row[]; choice: Choice; start: number | null; proposed: number | null; measured: number | null; cap: number | null;
    /** May this person set a level here? */ edits: boolean; complete: boolean; hint: string; code: string; panes: Pane[]; alerts: ReactNode; /** Stage, theme and criterion, always in view. */ where: ReactNode; head: ReactNode;
    onTap: (level: number) => void; onStep: (n: number) => void; onNext: () => void; /** Set when nothing is left to do. */ finish: { label: string; run: () => void } | null;
    onPhoto?: (f: File) => void; onNote?: () => void; onList: () => void; onView: () => void; /** Back to the board of stages. */ onBoard: () => void; onClose: () => void;
}
const CORNER = 40, REACH = 160, INNER = 90, ANGLES = [3, 24, 45, 66, 87], buzz = (n: number | number[]) => { try { navigator.vibrate?.(n); } catch { /* not on this phone */ } };
const place = (radius: number, angle: number, size: number, left: boolean) => { const a = (angle * Math.PI) / 180, x = CORNER + radius * Math.cos(a) - size / 2, y = CORNER + radius * Math.sin(a) - size / 2; return { [left ? 'left' : 'right']: x, bottom: y, width: size, height: size } as React.CSSProperties; };

export function useAwake(on: boolean) {
    useEffect(() => {
        if (!on) return; let lock: { release: () => Promise<void> } | null = null, off = false; const ask = async () => { if (off || document.visibilityState !== 'visible') return; try { lock = await (navigator as Navigator & { wakeLock?: { request: (k: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { lock = null; } };
        void ask(); document.addEventListener('visibilitychange', ask); return () => { off = true; document.removeEventListener('visibilitychange', ask); void lock?.release().catch(() => undefined); };
    }, [on]);
}

export default function MaturityFocus(p: FocusProps) {
    const { prefs, edits, choice, code } = p, left = prefs.hand === 'left', [pane, setPane] = useState('levels'), [peek, setPeek] = useState<number | null>(null), box = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null), touch = useRef<[number, number] | null>(null), slid = useRef(false), last = useRef({ code: '', complete: false }), [going, setGoing] = useState(false), full = prefs.full, thumb = edits && !(p.wide && window.matchMedia('(pointer: fine)').matches);
    useAwake(full);
    // The browser gives the whole screen only after a tap. Where it does not (iPhone), the page still covers everything.
    const whole = useCallback(() => { if (full && !document.fullscreenElement && document.documentElement.requestFullscreen) void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined); }, [full]);
    useEffect(() => { if (!full) return; whole(); box.current?.focus(); return () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); }; }, [full, whole]);
    useEffect(() => { body.current?.scrollTo({ top: 0 }); setPane('levels'); setPeek(null); }, [code]);
    const { onNext } = p, next = useRef(onNext); next.current = onNext;
    useEffect(() => { const was = last.current; last.current = { code, complete: p.complete }; if (!prefs.auto || !edits || was.code !== code || was.complete || !p.complete) return; setGoing(true); const t = window.setTimeout(() => { setGoing(false); next.current(); }, 900); return () => { window.clearTimeout(t); setGoing(false); }; }, [code, p.complete, prefs.auto, edits]);
    const tap = (level: number) => { if (!edits) return; buzz(choice.score === level ? [8, 40, 8] : 14); p.onTap(level); };
    const keys = useRef<(e: KeyboardEvent) => void>(() => undefined); keys.current = (e) => {
        const t = e.target as HTMLElement; if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || [...document.querySelectorAll('[role=dialog]')].some((d) => d !== box.current)) return;
        if (/^[1-5]$/.test(e.key)) tap(Number(e.key)); else if (e.key === 'ArrowRight') p.onStep(1); else if (e.key === 'ArrowLeft') p.onStep(-1); else if (e.key === 'Escape' && full) p.onClose(); else return; e.preventDefault();
    };
    useEffect(() => { const on = (e: KeyboardEvent) => keys.current(e); window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on); }, []);

    const under = (e: React.PointerEvent) => { const l = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-level]')?.dataset.level; return l ? Number(l) : null; };
    const shown = p.panes.find((x) => x.key === pane && x.node) ?? p.panes[0], percent = p.total ? Math.round((p.done / p.total) * 100) : 0, ring = 2 * Math.PI * 27, spoken = peek ?? null, side = left ? 'left-0' : 'right-0', size = CORNER + REACH + 34;
    const arc = <div className={`pointer-events-none absolute bottom-0 ${side} z-10 select-none pb-[env(safe-area-inset-bottom)]`} style={{ width: size, height: `calc(${size}px + env(safe-area-inset-bottom))` }}>
        <div className='relative h-full w-full'>
            {thumb && <span aria-hidden className={`absolute bottom-0 ${side} h-full w-full border border-line bg-panel shadow-xl`} style={{ borderRadius: left ? '0 100% 0 0' : '100% 0 0 0' }} />}
            {thumb && <div role='group' aria-label='Maturity level' className='pointer-events-auto touch-none' onPointerDown={(e) => { slid.current = false; if (e.pointerType !== 'mouse') setPeek(under(e)); }} onPointerMove={(e) => { if (peek === null && !slid.current) return; const l = under(e); if (l !== peek) { slid.current = true; if (l) buzz(6); setPeek(l); } }} onPointerCancel={() => { slid.current = true; setPeek(null); }} onPointerUp={() => { if (slid.current && peek) tap(peek); setPeek(null); }}>
                {p.levels.map((l, i) => { const n = Number(l.level), on = choice.score === n, plan = choice.plan === n, team = p.proposed === n, shut = !!p.cap && n > p.cap, hue = team && !on ? TEAM_HUE : on ? 145 : 32, lit = on || plan || team; return <button key={n} type='button' data-level={n} aria-pressed={on} aria-label={`Level ${n}${on ? ', chosen' : plan ? ', planned' : team ? ', proposed by the team' : ''}${p.start === n ? ', last result' : ''}. ${l.description}`} onClick={() => { if (slid.current) { slid.current = false; return; } tap(n); }} className={`absolute flex items-center justify-center rounded-full border-2 text-xl font-bold tabular-nums transition-transform duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${peek === n ? 'scale-125' : 'active:scale-110'} ${lit ? '' : 'border-line bg-page text-ink'} ${shut ? 'opacity-50' : ''}`} style={{ ...place(REACH, ANGLES[i], 54, left), ...(lit ? { color: '#fff', background: `hsl(${hue} 72% ${team && !on ? 42 : 33}%)`, borderColor: `hsl(${hue} 72% 55%)` } : p.start === n ? { borderColor: 'rgb(var(--c-ink))' } : p.measured === n ? { borderColor: REF_FILL } : {}) }}>{shut ? <Lock aria-hidden className='h-5 w-5' /> : plan ? <><Flag aria-hidden className='mr-0.5 h-4 w-4' />{n}</> : n}</button>; })}
            </div>}
            {thumb && p.onPhoto && <label className='pointer-events-auto absolute flex cursor-pointer items-center justify-center rounded-full border border-line bg-page text-brand focus-within:outline focus-within:outline-2 focus-within:outline-brand active:scale-110' style={place(INNER, 22, 48, left)}><Camera aria-hidden className='h-6 w-6' /><span className='sr-only'>Take a photo as proof</span><input type='file' accept='image/*' capture='environment' className='sr-only' onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) p.onPhoto!(f); }} /></label>}
            {thumb && p.onNote && <button type='button' aria-label='Add a note' onClick={p.onNote} className='pointer-events-auto absolute flex items-center justify-center rounded-full border border-line bg-page text-brand active:scale-110' style={place(INNER, 68, 48, left)}><MessageSquarePlus aria-hidden className='h-6 w-6' /></button>}
            <button type='button' aria-label={p.finish ? p.finish.label : 'Next to do'} onClick={() => { buzz(10); if (p.finish) p.finish.run(); else p.onNext(); }} className='pointer-events-auto absolute flex items-center justify-center rounded-full bg-brand text-onbrand shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:scale-95' style={place(0, 0, 58, left)}>
                <svg aria-hidden viewBox='0 0 60 60' className='absolute -inset-1 h-[66px] w-[66px] -rotate-90'><circle cx='30' cy='30' r='27' fill='none' stroke='rgb(var(--c-line))' strokeWidth='3' /><circle cx='30' cy='30' r='27' fill='none' stroke={scoreFill(percent)} strokeWidth='3' strokeLinecap='round' strokeDasharray={ring} strokeDashoffset={ring * (1 - percent / 100)} style={{ transition: 'stroke-dashoffset 300ms' }} /></svg>
                {p.finish ? <CheckCheck aria-hidden className='h-7 w-7' /> : <ArrowRight aria-hidden className='h-7 w-7' />}
            </button>
        </div>
    </div>;
    const level = p.levels.find((l) => Number(l.level) === choice.score), dock = <div className={`pointer-events-none ${full ? 'absolute inset-x-0 bottom-0' : 'sticky bottom-0'} z-10`} style={full ? undefined : { height: 0 }}>
        <div className={`absolute bottom-0 ${left ? 'right-0 pr-3' : 'left-0 pl-3'} pointer-events-auto mb-[calc(0.75rem+env(safe-area-inset-bottom))] flex flex-col gap-2 ${left ? 'items-end' : 'items-start'}`} style={{ width: `calc(100% - ${thumb ? size + 8 : 84}px)` }}>
            <button type='button' aria-label='Previous criterion' disabled={p.at <= 0} onClick={() => p.onStep(-1)} className='flex h-12 w-12 items-center justify-center rounded-full border border-line bg-panel text-soft shadow-lg disabled:opacity-40'><ArrowLeft aria-hidden className='h-5 w-5' /></button>
            {edits && <p role='status' className={`max-w-full rounded-2xl border border-line bg-panel/95 px-3 py-2 text-xs leading-snug text-ink shadow-lg ${left ? 'text-right' : ''}`}>{going ? <strong>Next…</strong> : level ? <><strong className='text-sm'>Level {String(level.level)}</strong><span className='block text-muted'>{p.hint}</span></> : <span className='text-muted'>{p.hint}</span>}</p>}
        </div>{arc}
    </div>;
    const content = <>
        {p.alerts}{!full && p.where}{p.head}
        {p.wide ? <div className='grid grid-cols-2 items-start gap-4'><div className='space-y-3'>{p.panes[0].node}</div><div className='space-y-3'>{p.panes.slice(1).map((x) => (x.node ? <div key={x.key} className='space-y-3'>{x.node}</div> : <Button key={x.key} variant='secondary' onClick={x.open}>{x.label}</Button>))}</div></div>
            : <><div role='tablist' aria-label='Parts of this criterion' className='-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-1'>{p.panes.map((x) => <button key={x.key} type='button' role='tab' aria-selected={shown.key === x.key} onClick={() => (x.open ? x.open() : setPane(x.key))} className={`min-h-11 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium ${shown.key === x.key ? 'border-brand bg-brand/10 text-ink' : 'border-line bg-panel text-soft'}`}>{x.label}{x.count && <span className='ml-1.5 text-xs tabular-nums text-muted'>{x.count}</span>}</button>)}</div><div className='space-y-3'>{shown.node}</div></>}
    </>;
    const swipe = { onTouchStart: (e: React.TouchEvent) => { touch.current = (e.target as HTMLElement).closest('[role=tablist],.touch-none') ? null : [e.touches[0].clientX, e.touches[0].clientY]; }, onTouchEnd: (e: React.TouchEvent) => { const t = touch.current, q = e.changedTouches[0]; touch.current = null; if (!t) return; const dx = q.clientX - t[0], dy = q.clientY - t[1]; if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2) { buzz(8); p.onStep(dx < 0 ? 1 : -1); } } };
    const bubble = spoken !== null && <div aria-hidden className={`pointer-events-none ${full ? 'absolute' : 'fixed'} inset-x-3 top-1/4 z-20 rounded-3xl border-2 bg-panel p-5 shadow-2xl`} style={{ borderColor: `hsl(145 60% ${20 + spoken * 7}%)` }}><p className='text-4xl font-bold tabular-nums text-ink'>{spoken}</p><p className='mt-1 text-lg leading-snug text-ink'>{p.levels.find((l) => Number(l.level) === spoken)?.description}</p><p className='mt-2 text-xs text-muted'>Lift the finger to choose</p></div>, big = prefs.big ? { zoom: 1.18 } as React.CSSProperties : undefined;
    if (!full) return <div className='relative' {...swipe}><div className='space-y-3' style={{ ...big, paddingBottom: (thumb ? size + 12 : 96) / (prefs.big ? 1.18 : 1) }}>{content}</div>{dock}{bubble}</div>;
    return <div ref={box} role='dialog' aria-modal='true' aria-label={`${p.name}, criterion ${p.at + 1} of ${p.total}`} tabIndex={-1} onClick={whole} className='fixed inset-0 z-[80] flex flex-col bg-page outline-none'>
        <header className='relative flex shrink-0 items-center gap-1 border-b border-line bg-panel px-1.5 pt-[env(safe-area-inset-top)]'>
            <button type='button' aria-label='Leave full screen' onClick={p.onClose} className='flex h-12 w-11 shrink-0 items-center justify-center text-soft'><X aria-hidden className='h-5 w-5' /></button>
            <button type='button' onClick={p.onList} className='min-h-12 min-w-0 flex-1 text-left leading-tight'><span className='block truncate text-sm font-semibold text-ink'>{p.name}</span><span className='flex items-center gap-1 text-xs text-muted'><ListChecks aria-hidden className='h-3.5 w-3.5 shrink-0' /><span className='truncate tabular-nums'>{p.at + 1} of {p.total} · {p.done} done · {percent}%</span></span></button>
            <span className='shrink-0 text-xs text-muted'>{p.state}</span>
            <button type='button' aria-label='Board of stages' onClick={p.onBoard} className='flex h-12 w-11 shrink-0 items-center justify-center text-soft'><Columns3 aria-hidden className='h-5 w-5' /></button>
            <button type='button' aria-label='View options' onClick={p.onView} className='flex h-12 w-11 shrink-0 items-center justify-center text-soft'><SlidersHorizontal aria-hidden className='h-5 w-5' /></button>
            <span aria-hidden className='absolute inset-x-0 -bottom-px h-0.5 bg-line'><span className='block h-full transition-all duration-300' style={{ width: `${percent}%`, background: scoreFill(percent) }} /></span>
        </header>
        <div className='shrink-0 border-b border-line bg-page px-2 py-1.5'><div className='mx-auto max-w-6xl'>{p.where}</div></div>
        <div className='relative min-h-0 flex-1'>
            <div ref={body} key={code} {...swipe} className='h-full overflow-y-auto overscroll-contain px-3 py-3'><div className='mx-auto max-w-6xl space-y-3' style={{ ...big, paddingBottom: (thumb ? size + 12 : 96) / (prefs.big ? 1.18 : 1) }}>{content}</div></div>
            {dock}{bubble}
        </div>
    </div>;
}

/** How a person likes to work. It is kept for the next assessment, on every device. */
export function ViewSheet({ prefs, onChange, onClose }: { prefs: Prefs; onChange: (p: Prefs) => void; onClose: () => void }) {
    const single = prefs.view === 'single', toggle = (key: 'full' | 'big' | 'auto', label: string, note: string, off = false) => <button type='button' role='switch' aria-checked={prefs[key]} disabled={off} onClick={() => onChange({ ...prefs, [key]: !prefs[key] })} className='flex min-h-14 w-full items-center gap-3 rounded-xl border border-line bg-page px-3 py-2 text-left disabled:opacity-50'><span className='min-w-0 flex-1 text-sm text-ink'><span className='block font-medium'>{label}</span><span className='block text-xs text-muted'>{note}</span></span><span aria-hidden className={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors ${prefs[key] ? 'justify-end bg-brand' : 'justify-start bg-line'}`}><span className='h-6 w-6 rounded-full bg-panel shadow' /></span></button>;
    const card = (view: Prefs['view'], title: string, note: string) => <button type='button' role='radio' aria-checked={prefs.view === view} onClick={() => onChange({ ...prefs, view })} className={`flex min-h-20 items-start gap-2 rounded-2xl border-2 p-3 text-left ${prefs.view === view ? 'border-brand bg-brand/10' : 'border-line bg-page'}`}><span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-ink'>{title}</span><span className='block text-xs text-muted'>{note}</span></span>{prefs.view === view && <Check aria-hidden className='h-5 w-5 shrink-0 text-brand' />}</button>;
    return <Sheet title='View' onClose={onClose} footer={<Button className='flex-1' onClick={onClose}>Done</Button>}>
        <div role='radiogroup' aria-label='View' className='grid grid-cols-2 gap-2'>{card('standard', 'Everything', 'All parts of a criterion below each other')}{card('single', 'One at a time', 'One criterion, made for the thumb')}</div>
        {single && <><div className='space-y-1.5'><p className='text-sm font-medium text-ink'>Hand</p><Segmented<Prefs['hand']> label='Hand' value={prefs.hand} onChange={(hand) => onChange({ ...prefs, hand })} options={[{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} /></div>
            {toggle('full', 'Full screen', 'Nothing else on the screen, and it stays awake')}{toggle('auto', 'Go on by itself', 'To the next criterion once level and proof are given')}{toggle('big', 'Larger text', 'Easier to read on the shop floor')}<p className='text-xs text-muted'>Slide along the arc to read each level, and lift the finger to choose. Swipe left or right for the next criterion. With a keyboard: 1 to 5 and the arrow keys.</p></>}
        <p className='text-xs text-muted'>Saved for you, on all your devices.</p>
    </Sheet>;
}
