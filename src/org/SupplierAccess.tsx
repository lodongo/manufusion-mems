import { useState } from 'react';
import { Copy, FlaskConical } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { hintPortal, setPortalSession } from '../lib/supplierSession';
import { Alert, Field } from '../components/ui';
import Sheet from '../components/Sheet';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { messageOf, useConfirm } from '../components/screen';
import { fmtDate } from '../admin/format';
import { Section } from './PoExtras';

// Who of a supplier may sign in to the supplier portal. The organization gives, suspends and removes it.

const API = '/api/org/procurement/vendors/access';
interface Out { url: string; rules: { open: boolean; performance: boolean; version: number }; contact: { name: string; email: string; given: boolean }; live: boolean; people: Array<{ id: string; name: string; email: string; status: string; onRecord: boolean; askedByName: string; reason: string; lastSignInAt: string; decide: boolean }>; can: { manage: boolean; settings: boolean; test: boolean } }

export function CopyLine({ label, value }: { label: string; value: string }) {
    const [done, setDone] = useState(false);
    return <div className='flex items-center gap-2 rounded-xl border border-line p-3'><div className='min-w-0 flex-1'><p className='text-xs text-muted'>{label}</p><p className='break-all text-sm text-ink'>{value}</p></div><Button variant='secondary' aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => undefined)}>{done ? 'Copied' : <Copy className='h-4 w-4' />}</Button></div>;
}
export const CodeBig = ({ code }: { code: string }) => <div className='rounded-xl border border-brand p-4 text-center'><p className='text-xs text-muted'>Code, works for 10 minutes</p><p className='text-3xl font-bold tabular-nums tracking-[0.3em] text-ink'>{code}</p></div>;

export function AccessCard({ vendorId }: { vendorId: string }) {
    const { data, error, reload } = useLoad(() => callBackend<Out>(`${API}/get`, { vendorId }), [vendorId]), confirm = useConfirm();
    const [adding, setAdding] = useState(false), [f, setF] = useState({ name: '', email: '', reason: '' }), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [note, setNote] = useState('');
    const [test, setTest] = useState<{ portal: string; url: string; email: string; code: string } | null>(null);
    if (error) return null;
    if (!data) return <Spinner />;
    const same = f.email.trim().toLowerCase() === data.contact.email && !!data.contact.email, gaps = [f.name.trim().length < 3 ? 'name' : '', !/^\S+@\S+\.\S{2,}$/.test(f.email.trim()) ? 'email' : '', !same && f.reason.trim().length < 10 ? 'reason (10+ characters)' : '', !sure ? 'your confirmation' : ''].filter(Boolean);
    const run = async (fn: () => Promise<void>) => { setBusy(true); setProblem(''); setNote(''); try { await fn(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    const start = () => { setF({ name: data.contact.given ? '' : data.contact.name, email: data.contact.given ? '' : data.contact.email, reason: '' }); setSure(false); setProblem(''); setAdding(true); };
    const give = () => run(async () => { const r = await callBackend<{ status: string; warning: string }>(`${API}/grant`, { vendorId, ...f, confirm: sure }); setAdding(false); setNote(r.warning || (r.status === 'pending' ? 'A second person decides about this address.' : 'Access given. The person got an email.')); reload(); });
    const set = (id: string, action: string, done: string) => async (reason: string) => { const r = await callBackend<{ warning: string }>(`${API}/set`, { id, action, reason }); setNote(r.warning || done); reload(); };
    const decide = (id: string, approve: boolean) => async (reason: string) => { const r = await callBackend<{ warning: string }>(`${API}/decide`, { id, approve, reason }); setNote(r.warning || (approve ? 'Access given.' : 'Refused.')); reload(); };
    const play = () => run(async () => setTest(await callBackend(`${API}/test`, { vendorId })));
    return (
        <Section title='Supplier portal' right={!data.rules.open ? <Badge tone='warn'>Closed</Badge> : undefined}>
            {note && <Alert tone='success'>{note}</Alert>}{problem && !adding && <Alert tone='error'>{problem}</Alert>}
            {data.people.length === 0 ? <p className='text-sm text-soft'>Nobody of this supplier can sign in.</p> : (
                <ul className='divide-y divide-line'>{data.people.map((p) => (
                    <li key={p.id} className='space-y-2 py-3'>
                        <div className='flex items-start justify-between gap-2'><div className='min-w-0 text-sm'><p className='text-ink'>{p.name}</p><p className='break-all text-xs text-muted'>{p.email}</p><p className='text-xs text-muted'>{p.status === 'pending' ? `Asked by ${p.askedByName}: ${p.reason}` : p.lastSignInAt ? `Last signed in ${fmtDate(p.lastSignInAt)}` : 'Not signed in yet'}</p></div><Badge tone={p.status === 'active' ? 'brand' : 'warn'}>{p.status === 'active' ? 'Has access' : p.status === 'pending' ? 'Waits for approval' : 'Suspended'}</Badge></div>
                        <div className='flex flex-wrap gap-2'>
                            {p.decide && <><Button onClick={() => confirm.ask({ title: `Let ${p.name} sign in`, message: `${p.email} is not the address on the supplier record.`, confirmLabel: 'Approve', acknowledge: 'I checked with the supplier that this person works there.' }, decide(p.id, true))}>Approve</Button><Button variant='danger' onClick={() => confirm.ask({ title: `Refuse ${p.name}`, message: p.email, confirmLabel: 'Refuse', tone: 'danger', reason: { label: 'Reason', minLength: 10 } }, decide(p.id, false))}>Refuse</Button></>}
                            {data.can.manage && p.status === 'active' && <><Button variant='secondary' onClick={() => confirm.ask({ title: 'Send the portal address again', message: p.email, confirmLabel: 'Send' }, set(p.id, 'resend', 'Sent.'))}>Send address</Button><Button variant='secondary' onClick={() => confirm.ask({ title: `Suspend ${p.name}`, message: 'The person is signed out at once.', confirmLabel: 'Suspend', reason: { label: 'Reason', minLength: 10 } }, set(p.id, 'suspend', 'Suspended.'))}>Suspend</Button></>}
                            {data.can.manage && p.status === 'suspended' && <Button variant='secondary' onClick={() => confirm.ask({ title: `Give ${p.name} access again`, message: p.email, confirmLabel: 'Give access' }, set(p.id, 'restore', 'Access given again.'))}>Give access again</Button>}
                            {data.can.manage && <Button variant='danger' onClick={() => confirm.ask({ title: `Remove ${p.name}`, message: 'The person is signed out at once.', confirmLabel: 'Remove', tone: 'danger', reason: { label: 'Reason', minLength: 10 } }, set(p.id, 'remove', 'Removed.'))}>Remove</Button>}
                        </div>
                    </li>
                ))}</ul>
            )}
            <div className='flex flex-wrap gap-2'>
                {data.can.manage && data.live && <Button onClick={start}>Give access</Button>}
                {data.can.test && <Button variant='secondary' busy={busy && !adding} onClick={() => void play()}><FlaskConical className='mr-1 h-4 w-4' /> Play this supplier</Button>}
            </div>
            {adding && <Sheet title='Give access to the portal' onClose={() => setAdding(false)}>
                <div className='space-y-3'>
                    {problem && <Alert tone='error'>{problem}</Alert>}
                    <Field label='Name *' value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} />
                    <Field label='Email *' type='email' autoComplete='off' value={f.email} maxLength={120} onChange={(e) => setF({ ...f, email: e.target.value })} hint={f.email && !same ? 'Not the address on the supplier record, so a second person approves it.' : undefined} />
                    {!same && <Field label='Why does this person need access? *' value={f.reason} maxLength={200} onChange={(e) => setF({ ...f, reason: e.target.value })} />}
                    <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='This person works for the supplier' checked={sure} onChange={setSure} /><span>This person works for the supplier</span></div>
                    {gaps.length > 0 && <p className='text-xs text-soft'>Still needed: {gaps.join('; ')}</p>}
                    <Button className='w-full' busy={busy} disabled={!!gaps.length} onClick={() => void give()}>{same ? 'Give access' : 'Ask for approval'}</Button>
                </div>
            </Sheet>}
            {test && <Sheet title='Play this supplier' onClose={() => setTest(null)}>
                <div className='space-y-3'>
                    <p className='text-sm text-soft'>You see its test purchases only.</p>
                    {test.url && <CopyLine label='Portal address' value={test.url} />}
                    <CopyLine label='Sign-in email' value={test.email} />
                    <CodeBig code={test.code} />
                    <Button className='w-full' onClick={() => { setPortalSession(null); hintPortal({ portal: test.portal, email: test.email, code: test.code }); navigate(`supplier-portal/${test.portal}`); }}>Open the portal</Button>
                </div>
            </Sheet>}
            {confirm.sheet}
        </Section>
    );
}

/** Procurement setup: whether suppliers can sign in, and whether they see their own score. */
export function PortalSetup() {
    const { data, error, reload } = useLoad(() => callBackend<{ url: string; rules: Out['rules']; canSave: boolean; people: number; waiting: number }>(`${API}/overview`)), confirm = useConfirm(), [draft, setDraft] = useState<{ open: boolean; performance: boolean } | null>(null);
    if (error) return <Alert tone='error'>{error}</Alert>;
    if (!data) return <Spinner />;
    const f = draft ?? data.rules, changed = !!draft && (draft.open !== data.rules.open || draft.performance !== data.rules.performance);
    const row = (label: string, on: boolean, put: (v: boolean) => void) => <div className='flex min-h-12 items-center justify-between gap-3 text-sm text-ink'><span>{label}</span><Toggle label={label} checked={on} disabled={!data.canSave} onChange={put} /></div>;
    return (
        <div className='space-y-3'>
            <Section title='Supplier portal' right={data.canSave ? <Button disabled={!changed} onClick={() => confirm.ask({ title: 'Save the portal settings', message: f.open ? 'People with access can sign in.' : 'Everyone is signed out at once. Links in emails keep working.', confirmLabel: 'Save' }, async () => { await callBackend(`${API}/settings`, { ...f, expectedVersion: data.rules.version }); setDraft(null); reload(); })}>Save</Button> : undefined}>
                {row('Suppliers can sign in', f.open, (open) => setDraft({ ...f, open }))}
                {row('Suppliers see their own performance', f.performance, (performance) => setDraft({ ...f, performance }))}
                <p className='text-sm text-soft'>{data.people} person(s) with access{data.waiting ? `, ${data.waiting} waiting for approval` : ''}. Give access on the supplier record.</p>
                {data.url && <CopyLine label='Portal address' value={data.url} />}
            </Section>
            {confirm.sheet}
        </div>
    );
}
