import { useState, type ReactNode } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, Field } from '../components/ui';
import { Badge, Button, Toggle } from '../admin/kit';
import { messageOf } from '../components/screen';
import Sheet from '../components/Sheet';

// Pieces shared by stock transfers and production orders.

export interface StepRow { level: string; title: string; status: string; byName: string; at: string }
export interface Limits { version: number; canEdit: boolean; items: Array<{ key: string; label: string; value: number }> }
export const qtyText = (n: number, uom = '') => `${n.toLocaleString(undefined, { maximumFractionDigits: 4 })}${uom ? ` ${uom}` : ''}`;
export const cleanQty = (s: string) => s.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
export const when = (iso: string) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');

export function Tile({ label, value, tone = '' }: { label: string; value: string; tone?: string }) {
    return <div className='min-w-0 rounded-xl border border-line bg-panel p-3'><p className='text-xs text-muted'>{label}</p><p className={`mt-1 break-words text-base font-semibold ${tone || 'text-ink'}`}>{value}</p></div>;
}
export function Steps({ steps }: { steps: StepRow[] }) {
    if (!steps.length) return null;
    return <ul className='divide-y divide-line'>{steps.map((s, i) => <li key={`${s.level}${i}`} className='flex min-h-11 items-center justify-between gap-3 py-2 text-sm'><span className='min-w-0 text-ink'>{s.level} {s.title}{s.byName && <span className='block text-xs text-muted'>{s.byName}, {when(s.at)}</span>}</span><Badge tone={s.status === 'approved' ? 'brand' : 'warn'}>{s.status === 'approved' ? 'Approved' : 'Waiting'}</Badge></li>)}</ul>;
}
export function JournalLink({ id }: { id: string }) {
    return id ? <button type='button' className='min-h-11 text-left font-mono text-xs text-brand' onClick={() => navigate(`organization_home/fin_journal/${id}`)}>{id}</button> : null;
}
export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: string }) {
    return <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label={children} checked={checked} onChange={onChange} /><span>{children}</span></div>;
}
/** One sheet for every step that sends something: shows the problem in place and closes when it worked. */
export function StepSheet({ title, action, ready, run, onClose, onDone, children, second }: { title: string; action: string; ready: boolean; run: () => Promise<string>; onClose: () => void; onDone: (m: string) => void; children: ReactNode; second?: { label: string; ready: boolean; run: () => Promise<string> } }) {
    const [busy, setBusy] = useState(0), [problem, setProblem] = useState('');
    const go = async (n: number, f: () => Promise<string>) => { setBusy(n); setProblem(''); try { onDone(await f()); } catch (e) { setProblem(messageOf(e)); setBusy(0); } };
    return (
        <Sheet title={title} onClose={onClose} footer={<><Button className='flex-1' busy={busy === 1} disabled={!ready || busy > 0} onClick={() => void go(1, run)}>{action}</Button>{second && <Button variant='secondary' busy={busy === 2} disabled={!second.ready || busy > 0} onClick={() => void go(2, second.run)}>{second.label}</Button>}</>}>
            <div className='space-y-3'>{problem && <Alert tone='error'>{problem}</Alert>}{children}</div>
        </Sheet>
    );
}
export function LimitsButton({ limits, api, onDone }: { limits: Limits; api: string; onDone: (m: string) => void }) {
    const [open, setOpen] = useState(false), [f, setF] = useState<Record<string, string>>({}), [reason, setReason] = useState('');
    if (!limits.canEdit) return null;
    const value = (x: Limits['items'][number]) => f[x.key] ?? String(x.value), changed = limits.items.some((x) => value(x) !== '' && Number(value(x)) !== x.value);
    return (
        <>
            <button type='button' aria-label='Limits' title='Limits' onClick={() => { setF({}); setReason(''); setOpen(true); }} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-panel text-soft'><SlidersHorizontal className='h-5 w-5' /></button>
            {open && <StepSheet title='Limits' action='Save' ready={changed && limits.items.every((x) => value(x) !== '') && reason.trim().length >= 10} onClose={() => setOpen(false)} onDone={(m) => { setOpen(false); onDone(m); }}
                run={async () => { await callBackend(api, { expectedVersion: limits.version, reason, rules: Object.fromEntries(limits.items.map((x) => [x.key, Number(value(x))])) }); return 'Limits saved.'; }}>
                {limits.items.map((x) => <Field key={x.key} label={x.label} inputMode='decimal' value={value(x)} onChange={(e) => setF({ ...f, [x.key]: cleanQty(e.target.value) })} />)}
                <p className='text-xs text-muted'>A value of 0 means that every one follows the chart of authority. Below the limit, one independent approver is enough.</p>
                <Field label='Reason *' value={reason} maxLength={300} hint='At least 10 characters' onChange={(e) => setReason(e.target.value)} />
            </StepSheet>}
        </>
    );
}
