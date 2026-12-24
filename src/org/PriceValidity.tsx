import { useState } from 'react';
import { callBackend } from '../lib/backend';
import { Alert, Field } from '../components/ui';
import { Badge, Button, useLoad } from '../admin/kit';
import { messageOf, useConfirm } from '../components/screen';
import { openStored } from './fileTools';
import type { Upload } from './fileTools';
import { API, FilePick, Section, money, todayIso } from './PoExtras';

// How long the supplier's prices hold, and one place to keep them alive while approvals run.

interface PriceRow {
    caseId: string; number: string; vendorName: string; until: string; daysLeft: number | null; fixed: boolean; currency: string;
    check: { status: string; wish: string; askedAt: string; sentTo: string; until: string; note: string; answeredBy: string; recordedBy: string; fileId: string; prices: Array<{ no: number; item: string; from: number; to: number }> } | null;
    can: { ask: boolean; record: boolean; verify: boolean; apply: boolean };
}
type Where = { orderId: string } | { requisitionId: string } | { caseId: string };
const after = (days: number, from = todayIso()) => { const d = new Date(`${from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
export const leftText = (n: number) => (n < 0 ? `ended ${-n} day${n === -1 ? '' : 's'} ago` : n === 0 ? 'end today' : `${n} day${n === 1 ? '' : 's'} left`);

function One({ r, where, emailReady, onDone }: { r: PriceRow; where: Where; emailReady: boolean; onDone: (m: string) => void }) {
    const first = r.until && r.until >= todayIso() ? after(1, r.until) : todayIso();
    const [open, setOpen] = useState<'' | 'ask' | 'letter' | 'verify'>('');
    const [until, setUntil] = useState(after(30, first));
    const [note, setNote] = useState('');
    const [file, setFile] = useState<Upload | null>(null);
    const [seen, setSeen] = useState('');
    const [problem, setProblem] = useState('');
    const confirm = useConfirm();
    const c = r.check, body = { ...where, caseId: r.caseId }, left = r.daysLeft;
    const go = async (path: string, extra: Record<string, unknown>, done: string) => { await callBackend(`${API}/prices/${path}`, { ...body, ...extra }); setOpen(''); onDone(done); };
    const dateOk = until >= first && until <= after(365);
    const missing = [!dateOk ? `A date from ${first}` : '', !file ? "The supplier's letter" : '', note.trim().length < 10 ? 'Why the link was not used (10+ characters)' : ''].filter(Boolean);
    return (
        <div className='space-y-3'>
            <div className='flex items-start justify-between gap-3'>
                <div className='min-w-0'><p className='truncate text-sm font-semibold text-ink'>{r.vendorName}</p><p className='text-xs text-muted'>{r.number}{r.until ? `, until ${r.until}` : ''}</p></div>
                <span className='shrink-0 whitespace-nowrap'>{r.fixed ? <Badge tone='brand'>Fixed by the order</Badge> : left !== null && <Badge tone={left < 0 ? 'danger' : left <= 7 ? 'warn' : 'brand'}>{leftText(left)}</Badge>}</span>
            </div>
            {!r.fixed && c?.status === 'asked' && <p className='text-sm text-soft'>Asked {c.sentTo} to keep the prices until {c.wish}. No answer yet.</p>}
            {!r.fixed && c?.status === 'to_verify' && <Alert tone='info'>{c.recordedBy} recorded a letter that keeps the prices. A second person must verify it.</Alert>}
            {!r.fixed && c?.status === 'refused' && <Alert tone='warn'>The recorded letter was refused. Ask the supplier again.</Alert>}
            {!r.fixed && c?.status === 'declined' && <Alert tone='error'>{c.answeredBy} no longer offers these prices: {c.note} Reopen the quotation to source again.</Alert>}
            {!r.fixed && c?.status === 'changed' && (
                <Alert tone='warn'>
                    <p>{c.answeredBy} gave new prices until {c.until}: {c.note}</p>
                    <ul className='mt-1 space-y-0.5'>{c.prices.filter((p) => p.from !== p.to).map((p) => <li key={p.no}>{p.item}: {money(p.from, r.currency)} to {money(p.to, r.currency)} ({p.to > p.from ? '+' : ''}{((p.to / p.from - 1) * 100).toFixed(1)}%)</li>)}</ul>
                </Alert>
            )}
            {!open && (r.can.ask || r.can.record || r.can.verify || r.can.apply) && (
                <div className='flex flex-wrap gap-2'>
                    {r.can.apply && <Button onClick={() => confirm.ask({ title: 'Use the new prices', message: 'The requester confirms them, then the order is checked and approved again from the first level.', confirmLabel: 'Use the new prices', acknowledge: 'I compared the new prices with the other quotations.' }, () => go('apply', { confirm: true }, 'The requisition carries the new prices and waits for the requester.'))}>Use the new prices</Button>}
                    {r.can.verify && <Button onClick={() => setOpen('verify')}>Verify the letter</Button>}
                    {r.can.ask && <Button variant={c?.status === 'changed' || (left ?? 99) > 7 ? 'secondary' : undefined} disabled={!emailReady} onClick={() => setOpen('ask')}>Ask to keep prices</Button>}
                    {r.can.record && <Button variant='secondary' onClick={() => setOpen('letter')}>Record a letter</Button>}
                </div>
            )}
            {open === 'ask' && <div className='space-y-2 rounded-xl border border-line p-3'>
                <Field label='Keep the same prices until *' type='date' min={first} max={after(365)} value={until} onChange={(e) => setUntil(e.target.value)} />
                <p className='text-xs text-muted'>The supplier answers on a secure page. Same prices keep the approvals already given.</p>
                <div className='flex gap-2'><Button disabled={!dateOk} onClick={() => confirm.ask({ title: 'Ask the supplier', message: `An email with a secure link goes to ${r.vendorName}.`, confirmLabel: 'Send' }, () => go('ask', { until }, `${r.vendorName} was asked to keep its prices.`))}>Send</Button><Button variant='secondary' onClick={() => setOpen('')}>Cancel</Button></div>
            </div>}
            {open === 'letter' && <div className='space-y-2 rounded-xl border border-line p-3'>
                <Field label='Prices hold until *' type='date' min={first} max={after(365)} value={until} onChange={(e) => setUntil(e.target.value)} />
                <FilePick label="Supplier's letter *" value={file} onPick={setFile} onError={setProblem} />
                <Field label='Why the link was not used *' value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
                {problem && <Alert tone='error'>{problem}</Alert>}
                {missing.length > 0 && <p className='text-xs text-soft'>Still needed: {missing.join('; ')}</p>}
                <div className='flex gap-2'><Button disabled={!!missing.length} onClick={() => confirm.ask({ title: 'Record the letter', message: 'It counts only after a second person verifies it.', confirmLabel: 'Record' }, () => go('record', { until, note, file }, 'Recorded. A second person verifies it now.'))}>Record</Button><Button variant='secondary' onClick={() => setOpen('')}>Cancel</Button></div>
            </div>}
            {open === 'verify' && c && <div className='space-y-2 rounded-xl border border-line p-3'>
                {c.fileId && <Button variant='secondary' onClick={() => void openStored(`${API}/quotes/quote/file`, { id: r.caseId, fileId: c.fileId }).catch((e) => setProblem(messageOf(e)))}>Open the letter</Button>}
                <Field label='Date written in the letter *' type='date' value={seen} onChange={(e) => setSeen(e.target.value)} />
                {problem && <Alert tone='error'>{problem}</Alert>}
                <div className='flex flex-wrap gap-2'>
                    <Button disabled={!seen} onClick={() => confirm.ask({ title: 'Verify the letter', message: `The prices then hold until ${seen}.`, confirmLabel: 'Verify', acknowledge: 'The letter is from the supplier and keeps the same prices.' }, () => go('verify', { action: 'approve', until: seen }, 'Verified. The prices hold longer.'))}>Verify</Button>
                    <Button variant='danger' onClick={() => confirm.ask({ title: 'Refuse the letter', message: 'The earlier end date stays.', confirmLabel: 'Refuse', tone: 'danger', reason: { label: 'Reason', minLength: 10 } }, (reason) => go('verify', { action: 'reject', note: reason }, 'Refused.'))}>Refuse</Button>
                    <Button variant='secondary' onClick={() => setOpen('')}>Cancel</Button>
                </div>
            </div>}
            {confirm.sheet}
        </div>
    );
}

/** Shown where a price still waits for approval: on the quotation, the requisition and the order. */
export default function PriceValidity({ onDone, ...where }: { onDone: (m: string) => void } & Where) {
    const key = JSON.stringify(where);
    const { data, error, reload } = useLoad(() => callBackend<{ rows: PriceRow[]; emailReady: boolean }>(`${API}/prices/get`, where), [key]);
    if (error) return <Alert tone='error'>{error}</Alert>;
    if (!data?.rows.length || data.rows.every((r) => r.fixed)) return null;
    return (
        <Section title='Prices'>
            {data.rows.map((r) => <One key={`${r.caseId}|${r.until}|${r.check?.status}`} r={r} where={where} emailReady={data.emailReady} onDone={(m) => { reload(); onDone(m); }} />)}
            {!data.emailReady && data.rows.some((r) => r.can.ask) && <p className='text-xs text-muted'>No email service is connected, so record the supplier's letter instead.</p>}
        </Section>
    );
}
