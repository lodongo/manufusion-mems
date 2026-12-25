import { useState } from 'react';
import { Mail } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { Screen, messageOf, useConfirm } from '../components/screen';
import { Section } from './PoExtras';
import { openStored } from './fileTools';

// Suppliers register themselves by invitation and renew their documents on their own secure page.

const BASE = 'organization_home/procurement_vendors', API = '/api/org/procurement/vendors';
const day = (v: string) => (v ? new Date(v).toLocaleDateString() : '');

export function InvitePage({ name = '' }: { name?: string }) {
    const { data, error } = useLoad(() => callBackend<{ meta: { classes: Array<{ code: string; label: string }> }; can: { manage: boolean } }>(`${API}/options`));
    const [f, setF] = useState({ legalName: name, contactName: '', email: '', classCode: '', message: '' }), [sure, setSure] = useState(false), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false), set = (p: Partial<typeof f>) => setF({ ...f, ...p });
    const gaps = [f.legalName.trim().length < 3 ? 'company' : '', f.contactName.trim().length < 3 ? 'contact person' : '', !/^\S+@\S+\.[a-z]{2,}$/i.test(f.email.trim()) ? 'email' : '', !f.classCode ? 'class' : '', !sure ? 'your confirmation' : ''].filter(Boolean);
    const go = async () => { setBusy(true); setProblem(''); try { const r = await callBackend<{ id: string }>(`${API}/invite`, { ...f, confirm: sure }); navigate(`${BASE}/${r.id}`); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Screen title='Invite a supplier' subtitle='The supplier enters its own details' onBack={() => navigate(BASE)} actions={<Button busy={busy} disabled={!!gaps.length} onClick={() => void go()}><Mail className='h-4 w-4' /> Send</Button>}>
            {error && <Alert tone='error'>{error}</Alert>}{problem && <Alert tone='error'>{problem}</Alert>}
            {!data && !error ? <Spinner /> : <Section title='Who to invite'>
                <Field label='Company *' value={f.legalName} maxLength={120} onChange={(e) => set({ legalName: e.target.value })} />
                <Field label='Contact person *' value={f.contactName} maxLength={80} onChange={(e) => set({ contactName: e.target.value })} />
                <Field label='Email *' hint='Every code goes to this address. The supplier cannot change it.' type='email' autoComplete='off' value={f.email} maxLength={120} onChange={(e) => set({ email: e.target.value })} />
                <SelectField label='Vendor class *' value={f.classCode} onChange={(e) => set({ classCode: e.target.value })}><option value=''>Choose</option>{(data?.meta.classes ?? []).map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</SelectField>
                <TextArea label='Message to the supplier' value={f.message} maxLength={400} onChange={(e) => set({ message: e.target.value })} />
                <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='I checked that this address belongs to the company' checked={sure} onChange={setSure} /><span>I checked that this address belongs to the company</span></div>
                {gaps.length > 0 && <p className='text-xs text-soft'>Still needed: {gaps.join('; ')}</p>}
            </Section>}
            <Section title='What happens next'><ol className='list-decimal space-y-1 pl-5 text-sm text-soft'><li>The supplier enters company, owners, bank account and documents, and signs the code of conduct.</li><li>You check it and add risk, terms and categories.</li><li>A second person verifies the bank account, and the official lists are searched.</li><li>Someone else approves the supplier.</li></ol></Section>
        </Screen>
    );
}

export interface OnboardingState { status: string; email: string; invitedAt: string; expiresAt: string; sentAt: string; sentByName: string; askNote: string; double: string }
export function InviteCard({ id, on, can, onDone }: { id: string; on: OnboardingState; can: { resend: boolean; withdraw: boolean; correct: boolean } | null; onDone: (m: string) => void }) {
    const confirm = useConfirm(), act = (action: string, done: string) => async (reason: string) => { await callBackend(`${API}/invite/act`, { id, action, reason }); onDone(done); }, late = on.status === 'invited' && !!on.expiresAt && on.expiresAt < new Date().toISOString();
    return (
        <Section title='Registration by the supplier' right={<Badge tone={on.status === 'sent' ? 'brand' : late ? 'danger' : 'warn'}>{on.status === 'sent' ? 'Details received' : on.status === 'withdrawn' ? 'Withdrawn' : late ? 'Link ended' : 'With the supplier'}</Badge>}>
            <p className='text-sm text-soft'>{on.status === 'sent' ? `${on.sentByName} sent the details on ${day(on.sentAt)}. Check them, then add risk, terms and categories.` : on.status === 'withdrawn' ? 'You complete this record yourself.' : `Invited ${on.email} on ${day(on.invitedAt)}. The link is open until ${day(on.expiresAt)}. Nobody can edit here until the supplier sends it.`}</p>
            {on.askNote && <p className='text-sm text-soft'>Asked to correct: {on.askNote}</p>}
            {on.double && <Alert tone='error'>{on.double} The supplier was not told.</Alert>}
            {can && <div className='flex flex-wrap gap-2'>
                {can.resend && <Button variant='secondary' onClick={() => confirm.ask({ title: 'Send the invitation again', message: `A new link goes to ${on.email}. The old one stops working. What the supplier already entered is kept.`, confirmLabel: 'Send' }, act('resend', 'Invitation sent again.'))}>Send again</Button>}
                {can.correct && <Button variant='secondary' onClick={() => confirm.ask({ title: 'Ask for a correction', message: 'The supplier gets a new link with your note.', confirmLabel: 'Ask', reason: { label: 'What must change', minLength: 15 } }, act('correct', 'The supplier was asked to correct its details.'))}>Ask for a correction</Button>}
                {can.withdraw && <Button variant='danger' onClick={() => confirm.ask({ title: 'Withdraw the invitation', message: 'The link stops working and you complete the record yourself.', confirmLabel: 'Withdraw', tone: 'danger', reason: { label: 'Reason', minLength: 10 } }, act('withdraw', 'Invitation withdrawn.'))}>Withdraw</Button>}
            </div>}
            {confirm.sheet}
        </Section>
    );
}

export interface Renewal { id: string; documentId: string; typeName: string; oldExpiry: string; status: string; askedAt: string; receivedAt: string; note: string; decidedByName: string; file: { name: string; expiry: string } | null }
/** Documents that end: ask the supplier for new ones and check what it sends. The supplier stays approved meanwhile. */
export function RenewCard({ id, renewals, documents, can, onDone }: { id: string; renewals: Renewal[]; documents: Array<{ id: string; typeName: string; expiry: string; expires: boolean }>; can: boolean; onDone: (m: string) => void }) {
    const [pick, setPick] = useState<string[]>([]), [problem, setProblem] = useState(''), confirm = useConfirm(), open = renewals.filter((r) => r.status !== 'accepted'), soon = documents.filter((d) => d.expires && d.expiry && !open.some((r) => r.documentId === d.id)).sort((a, b) => a.expiry.localeCompare(b.expiry));
    if (!open.length && !(can && soon.length)) return null;
    const W: Record<string, string> = { asked: 'Asked', received: 'To be checked', returned: 'Sent back' };
    return (
        <Section title='Documents that end'>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <ul className='divide-y divide-line'>
                {open.map((r) => <li key={r.id} className='space-y-2 py-2'><div className='flex items-start justify-between gap-2'><div className='min-w-0 text-sm'><p className='text-ink'>{r.typeName}</p><p className='text-xs text-muted'>{r.file && r.status === 'received' ? `${r.file.name}${r.file.expiry ? `, until ${r.file.expiry}` : ''}` : `Old one ends ${r.oldExpiry || 'never'}`}</p></div><Badge tone={r.status === 'received' ? 'warn' : 'muted'}>{W[r.status] ?? r.status}</Badge></div>
                    {can && r.status === 'received' && <div className='flex flex-wrap gap-2'><Button variant='secondary' onClick={() => void openStored(`${API}/renew/file`, { id, renewalId: r.id }).catch((e) => setProblem(messageOf(e)))}>Open</Button><Button onClick={() => confirm.ask({ title: `Accept the new ${r.typeName}`, message: 'It replaces the old document, which stays on file.', confirmLabel: 'Accept', acknowledge: 'I read the document, and it is genuine and belongs to this supplier.' }, async () => { await callBackend(`${API}/renew/decide`, { id, renewalId: r.id, action: 'accept', confirm: true }); onDone('New document accepted.'); })}>Accept</Button><Button variant='secondary' onClick={() => confirm.ask({ title: 'Send it back', message: 'The supplier gets a new link with your note.', confirmLabel: 'Send back', reason: { label: 'What is wrong', minLength: 10 } }, async (reason) => { await callBackend(`${API}/renew/decide`, { id, renewalId: r.id, action: 'return', reason }); onDone('Sent back to the supplier.'); })}>Send back</Button></div>}</li>)}
                {can && soon.map((d) => <li key={d.id}><label className='flex min-h-11 items-center gap-3 py-1 text-sm'><input type='checkbox' className='h-5 w-5' checked={pick.includes(d.id)} onChange={(e) => setPick(e.target.checked ? [...pick, d.id] : pick.filter((x) => x !== d.id))} /><span className='min-w-0 flex-1 text-ink'>{d.typeName}</span><span className='text-xs text-muted'>ends {d.expiry}</span></label></li>)}
            </ul>
            {can && soon.length > 0 && <Button variant='secondary' disabled={!pick.length} onClick={() => confirm.ask({ title: 'Ask for new documents', message: 'The supplier gets a secure link to upload them.', confirmLabel: 'Ask' }, async () => { await callBackend(`${API}/renew/ask`, { id, documentIds: pick }); setPick([]); onDone('The supplier was asked.'); })}>Ask for the chosen ones</Button>}
            {confirm.sheet}
        </Section>
    );
}
