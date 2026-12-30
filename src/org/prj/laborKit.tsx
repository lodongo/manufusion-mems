import { useState, type ReactNode } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import Sheet from '../../components/Sheet';
import { Button, Toggle } from '../../admin/kit';
import { messageOf, useConfirm } from '../../components/screen';
import { money } from '../PoExtras';
import { scoreFill, scoreInk } from '../../shared/score';
import type { AttendanceRow, Estimate, Knobs, LaborModel, Place, Stay, Sum } from '../../shared/laborModel';
import { Box, IconBtn, Menu, Row } from './PhasePlan';
import { prjCall } from './types';

export interface Named { id: string; name: string }
export interface Terms { rev: number; from: string; model: LaborModel }
export interface Change { status: string; from: string; why: string; limit: number; model: LaborModel | null; byName: string; returnReason: string; steps: Array<{ label: string; status: string; byName: string }>; turn: { ok: boolean; override: boolean; why: string } }
export interface Supplier { id: string; scope: string; line: string; vendorId: string; name: string; person: string; email: string; status: string; from: string; to: string; until: string; order: string; source: string; currency: string; fx: number; limit: number; spent: number; confirmed: number; used: number; waiting: number; linkAt: string; openedAt: string; place: Place | null; endReason: string; terms: Terms | null; versions: Array<{ rev: number; from: string }>; change: Change | null; history: Array<{ at: string; byName: string; action: string; note: string; override: boolean }> }
export interface Man extends Named { contract: string; badge: string; email: string; firm: string; trade: string; shift: string; from: string; to: string; status: string; papers: Array<{ id: string; until: string; file: string }>; phone: string; linkAt: string; stop: string; stay: Stay | ''; title: string; plate: string; seat: string; thumb: string; why: string }
export interface Mark { by: string; byName: string; at: string; what: string; reason?: string; photo?: string; metres?: number; start?: string; end?: string }
export interface DayRow extends AttendanceRow { marks: Mark[] }
export interface DayDoc { id: string; contract: string; date: string; status: string; rows: DayRow[]; blocked: Array<{ name: string; time: string; what: string; why: string }>; fixes: Array<{ id: string; worker: string; name: string; start: string; end: string; why: string; byName: string; status: string }>; decidedByName: string; mine: boolean }
export interface Overtime { id: string; contract: string; date: string; hours: number; people: string[]; why: string; status: string; byName: string; late: boolean; decidedByName: string; mine: boolean }
export interface Tally { key: string; name: string; people: number; hours: number; overtime: number; allowances: number; cost: number; waiting: number }
export interface Report { cut: string; approved: number; planToDate: number; planHours: number; actual: number; confirmed: number; waiting: number; forecast: number; hours: number; unpaid: number; stopped: number; sum: Sum; names: { over: Record<string, string>; allowances: Record<string, string> }; contractors: Tally[]; trades: Tally[]; scopes: Tally[]; lines: Tally[]; days: Array<{ date: string; plan: number; actual: number; people: number; planPeople: number }>; warnings: Array<{ date: string; name: string; contractor: string; note: string }> }
export interface PayLine { date: string; name: string; contractor: string; trade: string; hours: number; normal: number; overtime: number; unpaid: number; stopped: number; idle: number; labor: number; overtimePay: number; allowances: number; cost: number; confirmed: boolean; notes: string[] }
export interface Paper { id: string; name: string }
export interface Rights { edit: boolean; confirm: boolean; site: boolean; see: boolean; money: boolean; limit: boolean }
/** The part of the project budget that may go to labor. Without a percentage there is no limit yet. */
export interface LaborLimit { pct: number; budget: number; allowed: number; labor: number }
export interface LineData { id: string; name: string; currency: string; today: string; test: boolean; solo: boolean; rights: Rights; scope: string; line: string; lineName: string; scopeName: string; code: string; amount: number; targets: string[]; ready: boolean; /** In force, in force with a change that waits, or only in the draft. */ state: 'live' | 'changed' | 'draft'; next: number; stage: string; model: LaborModel; place: Place | null; papers: Paper[]; scenarios: Scenario[]; orders: Array<{ id: string; number: string; vendorId: string; vendorName: string; currency: string; value: number }>; vendors: Array<{ id: string; name: string; email: string }>; suppliers: Supplier[]; people: Man[]; days: DayDoc[]; overtime: Overtime[]; report: (Report & { at: string; from: string; to: string; rows: PayLine[] }) | null }
export interface Scenario { id: string; name: string; knobs: Knobs; byName: string; at: string }
export const workCall = <T = unknown,>(path: string, body: Record<string, unknown>) => prjCall<T>(`work/${path}`, body);
/** What the calendar shows beside the plan: who was on site. */
export interface PlanFacts { today: string; currency: string; here?: Record<string, number>; scenarios?: Scenario[]; /** With all other labor of the project, and what this labor adds in taxes, as a share. */ limit?: LaborLimit & { others: number; tax: number }; keep?: (body: Record<string, unknown>) => Promise<unknown> }
/** What the parts of the page share: the plan being edited, its estimate, and how to change it. */
export interface LaborCtx { d: PlanFacts; m: LaborModel; est: Estimate; can: boolean; /** Checks a change; returns what is wrong with it. */ put: (p: Partial<LaborModel>) => string; money: (n: number) => string }

export const dayText = (d: string, long = false) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', day: 'numeric', month: 'short', ...(long ? { weekday: 'long' } : {}), year: 'numeric' }) : '');
/** Whole amounts from a thousand up, so that they fit on a phone. */
export const amount = (n: number, cur: string) => money(Math.abs(n) >= 1000 ? Math.round(n) : n, cur);
export const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
export const hoursText = (h: number) => `${h.toLocaleString(undefined, { maximumFractionDigits: 1 })} h`;
/** Red when far over what was planned, green when at or under it. */
export const overScore = (now: number, plan: number) => (plan > 0 ? Math.max(0, Math.min(100, 100 - Math.max(0, now / plan - 1) * 500)) : now > 0 ? 0 : 100);
/** Always beside labor: how much of the budget it may take, and how much it takes now. */
export function LimitBar({ limit, now, money: f, onSet }: { limit: LaborLimit | null | undefined; now: number; money: (n: number) => string; onSet?: () => void }) {
    if (!limit) return null; const { pct, allowed, budget } = limit;
    if (!pct || !(budget > 0)) return <div className='flex items-center justify-between gap-3 rounded-xl border border-line bg-panel px-3 py-2 text-sm'><span className='text-soft'>{pct ? 'The project has no approved budget yet, so its labor limit does not count.' : `No labor limit is set.${budget > 0 ? ` Labor is ${share(now, budget)}% of the budget.` : ''}`}</span>{onSet && <button type='button' className='min-h-11 shrink-0 font-semibold text-brand' onClick={onSet}>Set it</button>}</div>;
    const used = share(now, allowed), left = allowed - now;
    return <div className='space-y-1.5 rounded-xl border border-line bg-panel p-3'><p className='flex justify-between gap-3 text-sm'><span className='text-soft'>Labor limit, {pct}% of the budget</span><span className='font-semibold tabular-nums text-ink'>{f(allowed)}</span></p><div className='h-2.5 overflow-hidden rounded-full bg-line'><div className='h-full rounded-full transition-all' style={{ width: `${Math.min(100, used)}%`, background: scoreFill(used > 100 ? 0 : Math.min(100, Math.max(0, (100 - used) * 5))) }} /></div><p className='flex justify-between gap-3 text-xs'><span className='text-soft'>Used {f(now)} ({used}%)</span><span className={`font-semibold tabular-nums ${left < 0 ? 'text-danger' : 'text-ink'}`}>{left < 0 ? `${f(-left)} too much` : `${f(left)} left`}</span></p>{onSet && <button type='button' className='min-h-9 text-xs text-brand' onClick={onSet}>Change the limit</button>}</div>;
}
export const Pct = ({ now, plan }: { now: number; plan: number }) => (plan > 0 ? <span className='font-semibold tabular-nums' style={{ color: scoreInk(overScore(now, plan)) }}>{share(now, plan)}%</span> : null);

/** A number. The text stays as typed while it is being written. */
export function Num({ label, value, onChange, hint, disabled, step = 'any', min = 0, max }: { label: string; value: number; onChange: (n: number) => void; hint?: string; disabled?: boolean; step?: string; min?: number; max?: number }) {
    const [text, setText] = useState(value ? String(value) : ''), shown = Number(text || 0) === value ? text : String(value);
    return <Field label={label} type='number' inputMode='decimal' step={step} min={min} max={max} hint={hint} disabled={disabled} placeholder='0' value={shown} onChange={(e) => { setText(e.target.value); onChange(Number(e.target.value) || 0); }} />;
}
export const Two = ({ children }: { children: ReactNode }) => <div className='grid grid-cols-2 items-start gap-3'>{children}</div>;
export const Pick = <T extends string>({ label, value, of, onChange, disabled, none }: { label: string; value: T | ''; of: Record<string, string> | Named[]; onChange: (v: T) => void; disabled?: boolean; /** What the empty choice is called. */ none?: string }) => <SelectField label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>{(none !== undefined || !value) && <option value=''>{none ?? 'Choose'}</option>}{(Array.isArray(of) ? of.map((x) => [x.id, x.name]) : Object.entries(of)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>;
export const Switch = ({ label, on, onChange, disabled }: { label: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>{label}</span><Toggle label={label} checked={on} onChange={onChange} disabled={disabled} /></div>;
/** Several of a list. None chosen means all of them. */
export const Chips = ({ label, of, value, onChange, disabled, all }: { label: string; of: Named[]; value: string[]; onChange: (v: string[]) => void; disabled?: boolean; all?: string }) => <fieldset className='space-y-1.5'><legend className='text-sm font-medium text-soft'>{label}</legend><div className='flex flex-wrap gap-1.5'>{all && <button type='button' disabled={disabled} aria-pressed={!value.length} onClick={() => onChange([])} className={`min-h-10 rounded-full border px-3 text-sm ${!value.length ? 'border-brand bg-brand text-onbrand' : 'border-line text-soft'}`}>{all}</button>}{of.map((x) => { const on = value.includes(x.id); return <button key={x.id} type='button' disabled={disabled} aria-pressed={on} onClick={() => onChange(on ? value.filter((y) => y !== x.id) : [...value, x.id])} className={`min-h-10 rounded-full border px-3 text-sm ${on ? 'border-brand bg-brand text-onbrand' : 'border-line text-soft'}`}>{x.name}</button>; })}</div></fieldset>;

/** A sheet that edits one entry. What is wrong shows over the button, and nothing is kept until it is right. */
export function EditSheet<T>({ title, value, can, form, onSave, onClose, save = 'Apply' }: { title: string; value: T; can: boolean; form: (x: T, put: (p: Partial<T>) => void) => ReactNode; onSave: (x: T) => string | Promise<string>; onClose: () => void; save?: string }) {
    const [x, setX] = useState(value), [wrong, setWrong] = useState(''), [busy, setBusy] = useState(false);
    const go = async () => { setBusy(true); try { const w = await onSave(x); setWrong(w); if (!w) onClose(); } catch (e) { setWrong(messageOf(e)); } finally { setBusy(false); } };
    return <Sheet title={title} onClose={onClose} footer={can && <div className='w-full space-y-2'>{wrong && <Alert tone='error'>{wrong}</Alert>}<Button className='w-full' busy={busy} onClick={() => void go()}>{save}</Button></div>}>{form(x, (p) => { setWrong(''); setX((y) => ({ ...y, ...p })); })}</Sheet>;
}
export interface Shown { name: string; sub?: string; right?: string; share?: string; warn?: string; colour?: string }
/** A list of entries that can be added, changed and removed. */
export function Entries<T extends object>({ title, one, list, show, blank, form, can, onChange, keyOf, empty, right }: { title: string; one: string; list: T[]; show: (x: T) => Shown; blank: () => T; form: (x: T, put: (p: Partial<T>) => void, fresh: boolean) => ReactNode; can: boolean; onChange: (l: T[]) => string; keyOf: (x: T) => string; empty: string; right?: ReactNode }) {
    const [open, setOpen] = useState<{ x: T; fresh: boolean } | null>(null), [q, setQ] = useState(''), [wrong, setWrong] = useState(''), confirm = useConfirm(), shown = list.filter((x) => !q || JSON.stringify(show(x)).toLowerCase().includes(q.toLowerCase()));
    return <section className='space-y-1.5'><div className='flex items-center gap-2'><h3 className='min-w-0 flex-1 text-sm font-semibold text-ink'>{title} <span className='font-normal text-soft'>({list.length})</span></h3>{right}{can && <IconBtn icon={Plus} label={`Add ${one}`} onClick={() => setOpen({ x: blank(), fresh: true })} />}</div>
        {list.length > 12 && <Field label={`Search ${title.toLowerCase()}`} hideLabel placeholder='Search' value={q} onChange={(e) => setQ(e.target.value)} />}{wrong && <Alert tone='error'>{wrong}</Alert>}
        {list.length ? <Box><ul className='max-h-[60dvh] divide-y divide-line overflow-y-auto overscroll-contain'>{shown.map((x) => { const s = show(x); return <li key={keyOf(x)}><Row colour={s.colour ?? 'rgb(var(--c-line))'} name={s.name} sub={s.sub} right={s.right} share={s.share} warn={s.warn} onOpen={() => setOpen({ x, fresh: false })} menu={can ? <Menu label={`Actions for ${s.name}`} title={s.name} items={[{ label: 'Edit', icon: Pencil, run: () => setOpen({ x, fresh: false }) }, { label: 'Remove', icon: Trash2, danger: true, run: () => confirm.ask({ title: `Remove ${s.name}?`, message: 'It is taken out of the plan.', confirmLabel: 'Remove', tone: 'danger' }, async () => setWrong(onChange(list.filter((y) => keyOf(y) !== keyOf(x))))) }]} /> : undefined} /></li>; })}</ul></Box> : <button type='button' disabled={!can} onClick={() => setOpen({ x: blank(), fresh: true })} className='flex min-h-12 w-full items-center gap-2 rounded-xl border border-dashed border-line px-3 text-left text-sm text-soft'>{can && <Plus className='h-4 w-4' />}{empty}</button>}
        {open && <EditSheet title={open.fresh ? `Add ${one}` : show(open.x).name} value={open.x} can={can} onClose={() => setOpen(null)} form={(x, put) => form(x, put, open.fresh)} onSave={(x) => onChange(open.fresh ? [...list, x] : list.map((y) => (keyOf(y) === keyOf(open.x) ? x : y)))} />}{confirm.sheet}</section>;
}
export const nextId = (letter: string, l: Array<{ id: string }>) => `${letter}${Math.max(0, ...l.map((x) => Number(x.id.slice(1)) || 0)) + 1}`;
/** Parts of a total as one bar, each with its amount and share. */
export function Split({ parts, money }: { parts: Array<{ name: string; value: number; colour: string }>; money: (n: number) => string }) {
    const l = parts.filter((x) => x.value > 0.005), sum = l.reduce((s, x) => s + x.value, 0); if (!l.length) return null;
    return <div className='space-y-2'><div className='flex h-3 gap-px overflow-hidden rounded-full bg-line' role='img' aria-label={l.map((x) => `${x.name} ${share(x.value, sum)}%`).join(', ')}>{l.map((x) => <span key={x.name} style={{ width: `${(x.value / sum) * 100}%`, background: x.colour }} />)}</div><ul className='space-y-1 text-sm'>{l.map((x) => <li key={x.name} className='flex items-center gap-2'><span aria-hidden className='h-2.5 w-2.5 shrink-0 rounded-sm' style={{ background: x.colour }} /><span className='min-w-0 flex-1 text-soft'>{x.name}</span><span className='tabular-nums text-ink'>{money(x.value)}</span><span className='w-12 text-right text-xs tabular-nums text-soft'>{share(x.value, sum)}%</span></li>)}</ul></div>;
}
export const PARTS = { normal: '#2563eb', over: '#c2410c', allow: '#7c3aed', margin: '#0f766e', reserve: '#64748b' };
export const partsOf = (s: Estimate['sum']) => [{ name: 'Normal pay', value: s.labor, colour: PARTS.normal }, { name: 'Overtime', value: s.overtime, colour: PARTS.over }, { name: 'Allowances', value: s.extra, colour: PARTS.allow }, { name: 'Contractor margin', value: s.margin, colour: PARTS.margin }, { name: 'Reserve', value: s.reserve, colour: PARTS.reserve }];
