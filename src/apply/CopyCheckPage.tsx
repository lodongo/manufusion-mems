import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Download, XCircle } from 'lucide-react';
import { publicPost } from '../lib/backend';
import { Alert, Field } from '../components/ui';
import { Button, Spinner } from '../admin/kit';
import { messageOf } from '../components/screen';
import { savePdf } from '../org/SignedCopy';
import { GateIntro, OnlyYou, SecureFrame } from './SecureGate';

// Public page behind the QR code of a signed copy. It says nothing about the document until the access code is right.

interface State { statusLabel: string; state: string; mark: string; replacedBy: string }
interface Result { session: string; genuine: boolean; withdrawn: { at: string; reason: string } | null; issuer: string; kindLabel: string; number: string; title: string; party: string; printed: { statusLabel: string; state: string }; now: State; changed: boolean; finalApproval: { name: string; role: string; at: string } | null; printId: string; printedBy: string; printedAt: string; fileHash: string }
const time = (v: string) => (v ? new Date(v).toLocaleString() : '');

export default function CopyCheckPage({ token }: { token: string }) {
    const [printId, setPrintId] = useState('');
    const [code, setCode] = useState('');
    const [d, setD] = useState<Result | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [match, setMatch] = useState<'' | 'same' | 'different'>('');
    useEffect(() => { publicPost<{ printId: string }>('/api/copy/open', { token }).then((r) => setPrintId(r.printId)).catch((e) => setError(messageOf(e))); }, [token]);
    const act = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); } };
    const plain = code.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 8);
    const check = () => act(async () => { setD(await publicPost<Result>('/api/copy/check', { token, code: plain })); });
    // The file is compared on this device; it is not sent anywhere.
    const compare = (f?: File) => f && act(async () => { const h = await crypto.subtle.digest('SHA-256', await f.arrayBuffer()); setMatch(Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('') === d!.fileHash ? 'same' : 'different'); });
    if (!d) return (
        <SecureFrame issuer='MEMS' title='Check a signed copy' footer={printId ? <Button className='w-full' busy={busy} disabled={plain.length !== 8} onClick={() => void check()}>Check this copy</Button> : undefined}>
            {error && <Alert tone='error'>{error}</Alert>}
            {!printId ? !error && <Spinner /> : <>
                <GateIntro heading={`Print ID ${printId}`}>Compare this ID with the one on the paper. Then enter the access code you got from the person who gave you the copy.</GateIntro>
                <Field label='Access code *' value={plain.length > 4 ? `${plain.slice(0, 4)}-${plain.slice(4)}` : plain} autoComplete='off' autoCapitalize='characters' spellCheck={false} maxLength={9} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && plain.length === 8) void check(); }} />
                <OnlyYou>The code is not printed on the paper. Every check is recorded.</OnlyYou>
            </>}
        </SecureFrame>
    );
    const bad = !d.genuine || !!d.withdrawn, stands = !bad && d.now.state === 'final';
    const Icon = bad ? XCircle : stands ? CheckCircle2 : AlertTriangle;
    const rows: Array<[string, ReactNode]> = [['Document', `${d.kindLabel} ${d.number}`], ['Party', d.party], ['Status today', <b key='s'>{d.now.statusLabel}{d.now.replacedBy ? `, see ${d.now.replacedBy}` : ''}</b>], ['Status when printed', d.changed ? d.printed.statusLabel : ''], ['Final approval', d.finalApproval ? `${d.finalApproval.name}${d.finalApproval.role ? `, ${d.finalApproval.role}` : ''}, ${time(d.finalApproval.at)}` : 'None'], ['Printed by', d.printedBy], ['Printed on', time(d.printedAt)], ['Print ID', d.printId]];
    return (
        <SecureFrame issuer={d.issuer} title={`${d.kindLabel} ${d.number}`} footer={!bad ? <Button className='w-full' busy={busy} onClick={() => void act(async () => { const f = await publicPost<{ name: string; data: string }>('/api/copy/file', { token, session: d.session }); await savePdf(f.data, f.name); })}><Download className='h-4 w-4' /> Open the original copy</Button> : undefined}>
            {error && <Alert tone='error'>{error}</Alert>}
            <section className={`flex items-start gap-3 rounded-2xl border p-4 ${bad ? 'border-red-500/50' : stands ? 'border-emerald-500/50' : 'border-amber-500/50'}`}>
                <Icon className={`h-8 w-8 shrink-0 ${bad ? 'text-red-400' : stands ? 'text-emerald-400' : 'text-amber-400'}`} />
                <div><h2 className='text-base font-semibold text-ink'>{!d.genuine ? 'Not genuine' : d.withdrawn ? 'This copy was withdrawn' : stands ? 'Genuine and in force' : `Genuine, but: ${d.now.mark || d.now.statusLabel}`}</h2><p className='text-sm text-soft'>{!d.genuine ? 'The stored copy does not match its signature. Do not rely on it and tell the issuer.' : d.withdrawn ? `${d.withdrawn.reason} (${time(d.withdrawn.at)}). Do not rely on it.` : stands ? 'MEMS signed this copy and the document still stands.' : 'MEMS signed this copy, but do not act on it as a valid document.'}</p></div>
            </section>
            <section className='rounded-2xl border border-line bg-panel p-4'><dl className='grid grid-cols-[8.5rem_1fr] gap-y-2 text-sm'>{rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className='contents'><dt className='text-muted'>{k}</dt><dd className='min-w-0 break-words text-ink'>{v}</dd></div>)}</dl></section>
            {!bad && <section className='space-y-2 rounded-2xl border border-line bg-panel p-4'>
                <h2 className='text-sm font-semibold text-ink'>Got a PDF file?</h2>
                <p className='text-sm text-soft'>Compare it with the signed original. The file stays on your device.</p>
                <label className='inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-line px-4 text-sm text-ink'>Choose the PDF<input type='file' accept='application/pdf,.pdf' className='sr-only' onChange={(e) => { setMatch(''); void compare(e.target.files?.[0]); e.target.value = ''; }} /></label>
                {match === 'same' && <Alert tone='success'>The file is exactly the signed original.</Alert>}
                {match === 'different' && <Alert tone='error'>The file is not the signed original. It was changed, or it is another print.</Alert>}
            </section>}
        </SecureFrame>
    );
}
