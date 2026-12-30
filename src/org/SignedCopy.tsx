import { useState } from 'react';
import { Copy, Download, ExternalLink, Printer } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { PDF_MIME, saveReportFile } from '../lib/reportDownload';
import { Alert } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from '../admin/kit';
import { Screen, messageOf, useConfirm } from '../components/screen';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import { fmtDate } from '../admin/format';

// Signed copies: MEMS builds, signs and registers every print on the server. The access code is shown once, here.

const API = '/api/org/procurement/copies';
export interface Issued { printId: string; code: string; name: string; data: string; state: string; mark: string }

const pdfBlob = (data: string) => {
    const bin = atob(data.slice(data.indexOf(',') + 1)), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: PDF_MIME });
};
export const savePdf = async (data: string, name: string): Promise<void> => { await saveReportFile(pdfBlob(data), name); };
/** For browsers that ignore a download: shows the file so it can be kept or shared from there. */
export const openPdf = (data: string) => { const url = URL.createObjectURL(pdfBlob(data)); window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000); };
export function CopyText({ value, label }: { value: string; label: string }) {
    const [done, setDone] = useState(false);
    return <Button variant='secondary' aria-label={label} onClick={() => void navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); }).catch(() => undefined)}><Copy className='h-4 w-4' /> {done ? 'Copied' : 'Copy'}</Button>;
}
export function AccessCode({ code }: { code: string }) {
    return (
        <div className='space-y-2 rounded-2xl border border-line p-3'>
            <p className='text-xs text-muted'>Access code</p>
            <div className='flex items-center justify-between gap-3'><p className='font-mono text-2xl font-semibold tracking-wider text-ink'>{code}</p><CopyText value={code} label='Copy the access code' /></div>
            <p className='text-xs text-soft'>Give it only to people who may check this copy. It is not printed on the paper and is shown only now.</p>
        </div>
    );
}

/** Prints one record as a signed PDF. Every tap makes a new print with its own ID. */
export function SignedCopyButton({ kind, id, label = 'PDF', hint = 'Print a signed copy', compact = false }: { kind: string; id: string; label?: string; hint?: string; compact?: boolean }) {
    const [busy, setBusy] = useState(false);
    const [out, setOut] = useState<Issued | null>(null);
    const [problem, setProblem] = useState('');
    const print = async () => {
        setBusy(true); setProblem('');
        try {
            const r = await callBackend<Issued>(`${API}/print`, { kind, id, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
            setOut(r);
            await savePdf(r.data, r.name);
        } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); }
    };
    const close = () => { setOut(null); setProblem(''); };
    return (
        <>
            <Button variant='secondary' busy={busy} aria-label={hint} onClick={() => void print()}><Printer className='h-4 w-4' />{compact ? '' : <span className='ml-1'>{label}</span>}</Button>
            {(out || problem) && (
                <Sheet title={out ? `Signed copy ${out.printId}` : 'Signed copy'} onClose={close} footer={out ? <><Button className='flex-1' onClick={() => void savePdf(out.data, out.name).catch((e) => setProblem(messageOf(e)))}><Download className='h-4 w-4' /> Save again</Button><Button variant='secondary' onClick={() => openPdf(out.data)}><ExternalLink className='h-4 w-4' /> Open</Button></> : <Button variant='secondary' onClick={close}>Close</Button>}>
                    {problem && <Alert tone='error'>{problem}</Alert>}
                    {out && <>
                        {out.state === 'final' ? <Alert tone='success'>Signed with its final approval.</Alert> : <Alert tone='warn'>Printed as a copy only. Every page is marked: {out.mark}.</Alert>}
                        <AccessCode code={out.code} />
                        <p className='text-sm text-soft'>Anyone who scans the QR code needs this code. They then see if the copy is genuine and if the document still stands.</p>
                    </>}
                </Sheet>
            )}
        </>
    );
}

interface Row { printId: string; kindLabel: string; number: string; title: string; party: string; statusLabel: string; state: string; finalBy: string; finalAt: string; printedBy: string; printedAt: string; status: string; checks: number; lastCheckAt: string; withdrawnReason: string; canAct: boolean }
const COLS: Array<Column<Row>> = [
    { key: 'number', label: 'Document', value: (r) => r.number, render: (r) => <span className='font-semibold text-ink'>{r.number}</span> },
    { key: 'kind', label: 'Kind', value: (r) => r.kindLabel },
    { key: 'by', label: 'Printed by', value: (r) => r.printedBy },
    { key: 'at', label: 'Printed on', type: 'date', value: (r) => r.printedAt, render: (r) => new Date(r.printedAt).toLocaleString() },
    { key: 'status', label: 'Copy', value: (r) => (r.status === 'valid' ? 'Valid' : 'Withdrawn'), render: (r) => <Badge tone={r.status === 'valid' ? 'brand' : 'danger'}>{r.status === 'valid' ? 'Valid' : 'Withdrawn'}</Badge> },
    { key: 'id', label: 'Print ID', value: (r) => r.printId, render: (r) => <span className='font-mono text-xs'>{r.printId}</span> },
    { key: 'party', label: 'Party', value: (r) => r.party },
    { key: 'doc', label: 'Status when printed', value: (r) => r.statusLabel },
    { key: 'final', label: 'Final approval', value: (r) => r.finalBy },
    { key: 'finalAt', label: 'Approved on', type: 'date', value: (r) => r.finalAt, render: (r) => (r.finalAt ? fmtDate(r.finalAt) : ''), hidden: true },
    { key: 'checks', label: 'Times checked', type: 'number', value: (r) => r.checks },
    { key: 'last', label: 'Last checked', type: 'date', value: (r) => r.lastCheckAt, render: (r) => (r.lastCheckAt ? fmtDate(r.lastCheckAt) : ''), hidden: true },
];
export default function SignedCopies() {
    const { data, error, loading, reload } = useLoad(() => callBackend<{ all: boolean; rows: Row[] }>(`${API}/list`));
    const [sel, setSel] = useState<Row | null>(null);
    const [code, setCode] = useState('');
    const [notice, setNotice] = useState('');
    const confirm = useConfirm();
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'The signed copies could not be loaded.'}</Alert>;
    const close = () => { setSel(null); setCode(''); };
    return (
        <Screen title='Signed copies' eyebrow='Procurement' subtitle={data.all ? 'Every signed print' : 'Copies you printed'} bodyClassName='flex flex-col'>
            {notice && <Alert tone='success'>{notice}</Alert>}
            <RichTable id='prc.copies' columns={COLS} rows={data.rows} rowKey={(r) => r.printId} onRowClick={(r) => { setCode(''); setSel(r); }} empty='Nothing printed yet. Use the print button on any document.' fileName='signed-copies' height='min-h-0 flex-1' />
            {sel && (
                <Sheet title={`${sel.kindLabel} ${sel.number}`} onClose={close} footer={sel.canAct ? <>
                    <Button className='flex-1' onClick={() => confirm.ask({ title: 'Give a new access code', message: 'The earlier code stops working at once.', confirmLabel: 'New code' }, async () => { setCode((await callBackend<{ code: string }>(`${API}/code`, { printId: sel.printId })).code); })}>New access code</Button>
                    <Button variant='danger' onClick={() => confirm.ask({ title: 'Withdraw this copy', message: 'Anyone who scans it is told not to rely on it. The document itself does not change.', confirmLabel: 'Withdraw', tone: 'danger', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${API}/withdraw`, { printId: sel.printId, reason }); setNotice(`${sel.printId} is withdrawn.`); close(); reload(); })}>Withdraw</Button>
                </> : undefined}>
                    {code && <AccessCode code={code} />}
                    <dl className='grid grid-cols-[8rem_1fr] gap-y-1 text-sm'>{([['Print ID', sel.printId], ['Party', sel.party], ['Status when printed', sel.statusLabel], ['Final approval', sel.finalBy ? `${sel.finalBy}, ${fmtDate(sel.finalAt)}` : 'None'], ['Printed by', sel.printedBy], ['Printed on', new Date(sel.printedAt).toLocaleString()], ['Checked', sel.checks ? `${sel.checks} time(s), last ${fmtDate(sel.lastCheckAt)}` : 'Not yet'], ['Withdrawn because', sel.withdrawnReason]] as Array<[string, string]>).filter(([, v]) => v).map(([k, v]) => <div key={k} className='contents'><dt className='text-muted'>{k}</dt><dd className='min-w-0 break-words text-ink'>{v}</dd></div>)}</dl>
                </Sheet>
            )}
            {confirm.sheet}
        </Screen>
    );
}
