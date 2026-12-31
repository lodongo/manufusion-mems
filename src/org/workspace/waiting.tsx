import { useCallback, useEffect, useState } from 'react';
import { BellOff, Check, CornerUpLeft, ExternalLink, FileText, History, Loader2, X } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { Alert, TextArea } from '../../components/ui';
import { Button, Toggle } from '../../admin/kit';
import { messageOf } from '../../components/screen';
import Sheet from '../../components/Sheet';
import { scoreFill } from '../../shared/score';
import { span } from '../../shared/tat';

// What waits for the person who is signed in: one list for the approvals page, Today, the to-do, the chat and the email.
// Every place shows the same card and takes the same decision, and all of them refresh when one of them decides.

export interface Answer { key: string; label: string; tone: 'primary' | 'secondary' | 'danger'; comment: string; needed: boolean; confirm: string }
export interface Row { id: string; adapter: string; step: string; title: string; label: string; module: string; ref: string; kind: string; money: boolean; details: Array<{ label: string; value: string }>; project: string; projectName: string; since: string; due: string; dueText: string; used: number; allowed: number; late: boolean; link: string; linkLabel: string; test: boolean; decide: boolean; for: string; actions: Answer[] }
export interface Today { today: string; zone: string; target: number; rows: Row[]; roomId: string; done: number; tat: { pct: number | null; onTime: number; done: number; streak: number; openLate: number; weeks: Array<{ start: string; pct: number; done: number }> } }

let held: Today | null = null, asked: Promise<Today> | null = null, at = 0;
const EVENT = 'mems.waiting';
export const refreshWaiting = () => { at = 0; window.dispatchEvent(new Event(EVENT)); };
function read(): Promise<Today> { asked ??= callBackend<Today>('/api/org/workflow/today/list').then((d) => { held = d; at = Date.now(); return d; }).finally(() => { asked = null; }); return asked; }
/** The list, read once for the whole workspace and again every minute while the page is open. */
export function useWaiting(on = true) {
    const [data, setData] = useState<Today | null>(held), [error, setError] = useState('');
    const load = useCallback((force = false) => { if (!on) return; if (!force && held && Date.now() - at < 20_000) { setData(held); return; } read().then((d) => { setData(d); setError(''); }).catch((e) => setError(messageOf(e))); }, [on]);
    useEffect(() => { load(); const again = () => load(), t = setInterval(() => { if (document.visibilityState === 'visible') load(true); }, 60_000); window.addEventListener(EVENT, again); return () => { clearInterval(t); window.removeEventListener(EVENT, again); }; }, [load]);
    return { data, error, reload: () => load(true) };
}
export const openRow = (r: { link: string }) => navigate(`organization_home/${r.link}`);
/** How much of the time allowed is used: green at the start, red at the end. */
export function TimeBar({ r }: { r: Pick<Row, 'used' | 'allowed' | 'late' | 'dueText'> }) {
    const used = Math.min(100, r.allowed > 0 ? (r.used / r.allowed) * 100 : 100), left = r.allowed - r.used;
    return <div className='mt-2.5'><div className='h-1.5 overflow-hidden rounded-full bg-line/70'><div className='h-full rounded-full' style={{ width: `${Math.max(4, used)}%`, background: scoreFill(r.late ? 0 : 100 - used * 0.75) }} /></div>
        <p className='mt-1 flex justify-between gap-2 text-xs text-muted'><span className={r.late ? 'font-semibold text-danger' : ''}>{r.late ? `Late by ${span(-left)}` : `${span(left)} left`}</span><span>Due {r.dueText}</span></p></div>;
}
const ICON = { approve: Check, return: CornerUpLeft, reject: X } as Record<string, typeof Check>;

export function WaitCard({ r, onDecide, onOpen, pick, picked, compact = false }: { r: Row; onDecide: (r: Row, a: Answer) => void; onOpen?: (r: Row) => void; pick?: (r: Row) => void; picked?: boolean; compact?: boolean }) {
    const facts = r.details.filter((d) => d.value && !/^project$/i.test(d.label)).slice(0, compact ? 2 : 4);
    return <article className={`ws-card p-4 ${picked ? 'ring-2 ring-brand' : ''}`}>
        <div className='flex items-start gap-3'>
            {pick && <button type='button' role='checkbox' aria-checked={!!picked} aria-label={`Choose ${r.step}`} onClick={() => pick(r)} className='-m-2 flex h-11 w-11 shrink-0 items-center justify-center'><span className={`flex h-6 w-6 items-center justify-center rounded-lg border-2 ${picked ? 'border-brand bg-brand text-onbrand' : 'border-line'}`}>{picked && <Check className='h-4 w-4' />}</span></button>}
            <button type='button' onClick={() => (onOpen ?? openRow)(r)} className='min-w-0 flex-1 text-left'>
                <p className='text-[15px] font-semibold leading-snug text-ink'>{r.step}</p>
                <p className='mt-0.5 text-sm text-soft'>{r.title}</p>
                {r.for && <p className='mt-1 text-xs font-semibold text-brand'>You may decide for {r.for}</p>}
                {facts.length > 0 && <dl className='mt-2 flex flex-wrap gap-x-5 gap-y-1'>{facts.map((d) => <div key={d.label} className='min-w-0'><dt className='text-[11px] text-muted'>{d.label}</dt><dd className={`line-clamp-2 break-words text-sm text-ink ${/amount|cost|value/i.test(d.label) ? 'font-bold tabular-nums' : ''}`}>{d.value}</dd></div>)}</dl>}
            </button>
        </div>
        <TimeBar r={r} />
        <div className='mt-3 flex gap-2'>
            {r.actions.filter((a) => a.key !== 'reject').map((a) => { const I = ICON[a.key] ?? Check; return <Button key={a.key} variant={a.tone} className='flex-1' onClick={() => onDecide(r, a)}><I className='h-4 w-4 shrink-0' /> {a.label}</Button>; })}
            {!r.actions.length && <Button className='flex-1' variant={r.decide ? 'primary' : 'secondary'} onClick={() => openRow(r)}><ExternalLink className='h-4 w-4 shrink-0' /> {r.decide ? 'Open to decide' : 'Open to do it'}</Button>}
        </div>
    </article>;
}

interface More { history: Array<{ at: string; by: string; what: string; note: string }>; files: Array<{ id: string; name: string }> }
/** The whole of one approval: its facts, reason, files and history. */
export function DetailSheet({ r, onClose, onDecide }: { r: Row; onClose: () => void; onDecide: (r: Row, a: Answer) => void }) {
    const [more, setMore] = useState<More | null>(null), [error, setError] = useState(''), mine = r.adapter.startsWith('prj.');
    useEffect(() => { let on = true; if (mine) callBackend<More>('/api/org/prj/approvals/get', { task: r.id }).then((d) => on && setMore(d)).catch((e) => on && setError(messageOf(e))); return () => { on = false; }; }, [r.id, mine]);
    const file = async (id: string) => { try { const x = await callBackend<{ url: string }>('/api/org/prj/files/open', { id }); window.open(x.url, '_blank', 'noopener'); } catch (e) { setError(messageOf(e)); } };
    return <Sheet title={r.step} onClose={onClose} footer={<div className='grid w-full gap-2'>{r.actions.length > 0 && <div className='flex gap-2'>{r.actions.map((a) => <Button key={a.key} className='flex-1' variant={a.tone} onClick={() => onDecide(r, a)}>{a.label}</Button>)}</div>}<Button variant={r.actions.length ? 'secondary' : 'primary'} onClick={() => openRow(r)}><ExternalLink className='h-4 w-4' /> Open the full record</Button></div>}>
        <p className='text-sm text-soft'>{r.title}</p><TimeBar r={r} />
        <dl className='space-y-2'>{[...r.details, { label: 'Kind', value: r.label }, { label: 'Reference', value: r.ref }].filter((d) => d.value).map((d) => <div key={d.label}><dt className='text-xs text-muted'>{d.label}</dt><dd className='whitespace-pre-line break-words text-sm text-ink'>{d.value}</dd></div>)}</dl>
        {error && <Alert tone='error'>{error}</Alert>}
        {mine && !more && !error && <Loader2 className='h-5 w-5 animate-spin text-brand' />}
        {!!more?.files.length && <div><p className='mb-1 flex items-center gap-2 text-sm font-semibold text-ink'><FileText className='h-4 w-4 text-brand' /> Files</p>{more.files.map((f) => <button key={f.id} type='button' onClick={() => void file(f.id)} className='flex min-h-11 w-full items-center gap-2 border-b border-line text-left text-sm text-brand'><span className='min-w-0 flex-1 truncate'>{f.name}</span><ExternalLink className='h-4 w-4 shrink-0' /></button>)}</div>}
        {!!more?.history.length && <div><p className='mb-1 flex items-center gap-2 text-sm font-semibold text-ink'><History className='h-4 w-4 text-brand' /> History</p><ul className='divide-y divide-line'>{more.history.map((h, i) => <li key={i} className='py-2 text-sm'><p className='text-ink'>{h.what[0]?.toUpperCase()}{h.what.slice(1)}</p><p className='text-xs text-muted'>{[h.by, h.at ? new Date(h.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''].filter(Boolean).join(', ')}</p>{h.note && <p className='text-xs text-soft'>{h.note}</p>}</li>)}</ul></div>}
    </Sheet>;
}

/** One decision, or the same one for several without money. The words of the module are confirmed first. */
export function DecideSheet({ rows, a, onClose, onDone }: { rows: Row[]; a: Answer; onClose: () => void; onDone: (said: string) => void }) {
    const [note, setNote] = useState(''), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [n, setN] = useState(0), [reserve, setReserve] = useState(false), many = rows.length > 1, asks = /release it/.test(error), ready = (!a.needed || note.trim().length >= 10) && (!a.confirm || sure) && (!asks || reserve);
    const go = async () => {
        setBusy(true); setError(''); let ok = 0; const bad: string[] = [];
        for (const r of rows) { try { await callBackend('/api/org/workflow/decide', { task: r.id, action: a.key, note, confirm: sure, bulk: many, contingency: reserve }); ok++; setN(ok); } catch (e) { bad.push(many ? `${r.title}: ${messageOf(e)}` : messageOf(e)); } }
        if (ok) refreshWaiting(); if (bad.length) { setError(`${many && ok ? `${ok} done. ` : ''}${bad.slice(0, 4).join(' ')}`); setBusy(false); return; } onDone(many ? `${ok} done.` : `${a.label}: done. It is closed everywhere.`);
    };
    return <Sheet title={many ? `${a.label}: ${rows.length}` : a.label} onClose={onClose} footer={<><Button className='flex-1' variant='secondary' onClick={onClose}>Back</Button><Button className='flex-1' variant={a.tone === 'danger' ? 'danger' : 'primary'} busy={busy} disabled={!ready || busy} onClick={() => void go()}>{busy && many ? `${n} of ${rows.length}` : a.label}</Button></>}>
        {many ? <ul className='max-h-44 divide-y divide-line overflow-y-auto rounded-xl border border-line px-3'>{rows.map((r) => <li key={r.id} className='py-2 text-sm text-ink'>{r.step}<span className='block text-xs text-muted'>{r.title}</span></li>)}</ul> : <div><p className='font-semibold text-ink'>{rows[0].step}</p><p className='text-sm text-soft'>{rows[0].title}</p>{rows[0].for && <p className='mt-1 text-sm font-semibold text-brand'>You decide for {rows[0].for}. Both names are recorded.</p>}</div>}
        {error && <Alert tone='error'>{error}</Alert>}
        <TextArea label={`${a.comment}${a.needed ? ' *' : ''}`} rows={3} value={note} maxLength={1000} hint={a.needed && note.trim().length < 10 ? 'At least 10 characters' : undefined} onChange={(e) => setNote(e.target.value)} />
        {asks && <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='Release the reserve' checked={reserve} onChange={setReserve} /><span>Release the approved reserve</span></div>}
        {a.confirm && <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label={a.confirm} checked={sure} onChange={setSure} /><span>{a.confirm}</span></div>}
    </Sheet>;
}
/** The sheets that belong to a list of cards, in one place. */
export function useDecide(onDone?: (said: string) => void) {
    const [ask, setAsk] = useState<{ rows: Row[]; a: Answer } | null>(null), [look, setLook] = useState<Row | null>(null), decide = (r: Row | Row[], a: Answer) => { setLook(null); setAsk({ rows: Array.isArray(r) ? r : [r], a }); };
    return { decide, open: setLook, sheets: <>{look && <DetailSheet r={look} onClose={() => setLook(null)} onDecide={decide} />}{ask && <DecideSheet rows={ask.rows} a={ask.a} onClose={() => setAsk(null)} onDone={(s) => { setAsk(null); onDone?.(s); }} />}</> };
}
/** The same action under a chat message or inside an email: live, with its buttons, or simply done. */
export function ActionStrip({ ids, onLook, snooze = false }: { ids: string[]; onLook?: () => void; snooze?: boolean }) {
    const { data, reload } = useWaiting(), d = useDecide(), [said, setSaid] = useState(''), rows = data?.rows.filter((r) => ids.includes(r.id)) ?? []; void onLook;
    if (!data) return null; const later = async (r: Row) => { try { await callBackend('/api/org/workflow/reminder/snooze', { task: r.id, hours: 4 }); setSaid('No reminder for 4 hours.'); } catch (e) { setSaid(messageOf(e)); } };
    return <div className='mt-1.5 space-y-1.5' onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        {!rows.length && <p className='inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-600'><Check className='h-3.5 w-3.5' /> Done</p>}
        {rows.slice(0, 5).map((r) => <div key={r.id} className='rounded-xl border border-black/10 bg-black/[0.03] p-2'>
            {ids.length > 1 && <p className='mb-1.5 text-[13px] font-semibold leading-snug'>{r.step}</p>}
            <div className='flex flex-wrap gap-1.5'>{r.actions.filter((a) => a.key !== 'reject').map((a) => <button key={a.key} type='button' onClick={() => d.decide(r, a)} className={`min-h-10 flex-1 rounded-full px-3 text-[13px] font-semibold ${a.tone === 'primary' ? 'bg-brand text-onbrand' : 'border border-current/30'}`}>{a.label}</button>)}<button type='button' onClick={() => openRow(r)} className='min-h-10 flex-1 rounded-full border border-current/30 px-3 text-[13px] font-semibold'>Open</button>{snooze && <button type='button' aria-label='Remind me in 4 hours' title='Remind me in 4 hours' onClick={() => void later(r)} className='flex h-10 w-10 items-center justify-center rounded-full border border-current/30'><BellOff className='h-4 w-4' /></button>}</div>
        </div>)}
        {rows.length > 5 && <button type='button' onClick={() => { reload(); navigate('organization_home/quick/today'); }} className='min-h-10 text-[13px] font-semibold underline'>See all {rows.length}</button>}
        {said && <p className='text-xs opacity-70'>{said}</p>}{d.sheets}
    </div>;
}
