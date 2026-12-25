import { useEffect, useState } from 'react';
import { CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import { Badge, Button, Toggle } from '../admin/kit';
import StepNav from '../components/StepNav';
import { ConductText, SecureFrame } from './SecureGate';
import { FilePick } from '../org/PoExtras';
import type { Upload } from '../org/fileTools';

// A new supplier registers itself in five short steps. What it enters is saved when it moves on, so it can stop and
// come back with the same link. Also: sending a new document in place of one that ends.

interface Owner { name: string; role: string; kind: string; country: string; share: string }
interface Form { [k: string]: unknown }
export interface OnboardData { status: string; note: string; sentAt: string; expiresAt: string; form: Form; documents: Array<{ id: string; typeCode: string; typeName: string; name: string; expiry: string }>; types: Array<{ code: string; label: string; required: boolean; expires: boolean }>; legalTypes: Array<{ code: string; label: string }>; currencies: Array<{ code: string; name: string }>; gaps: string[]; codeSigned: boolean; clauses: Array<{ title: string; text: string }> }
type Post = <T>(body: Record<string, unknown>) => Promise<T>;
const box = 'space-y-3 rounded-2xl border border-line bg-panel p-4', STEPS = [{ key: 'company', label: 'Company' }, { key: 'owners', label: 'Owners' }, { key: 'bank', label: 'Bank account' }, { key: 'documents', label: 'Documents' }, { key: 'send', label: 'Code of conduct and send' }];
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));

function DocAdd({ types, busy, off = false, onSend, onError, today }: { types: OnboardData['types']; busy: boolean; off?: boolean; onSend: (b: { typeCode: string; expiry: string; file: Upload }) => void; onError: (m: string) => void; today: string }) {
    const [code, setCode] = useState(types[0]?.code ?? ''), [expiry, setExpiry] = useState(''), [file, setFile] = useState<Upload | null>(null), t = types.find((x) => x.code === code);
    return <div className='space-y-2 rounded-xl border border-line p-3'>{types.length > 1 && <SelectField label='Document' value={code} onChange={(e) => setCode(e.target.value)}>{types.map((x) => <option key={x.code} value={x.code}>{x.label}{x.required ? ' *' : ''}</option>)}</SelectField>}{t?.expires && <Field label='Valid until *' type='date' min={today} value={expiry} onChange={(e) => setExpiry(e.target.value)} />}<FilePick label='File, up to 450 KB' value={file} onPick={setFile} onError={onError} /><Button className='w-full' busy={busy} disabled={off || !t || !file || (t.expires && !expiry)} onClick={() => { onSend({ typeCode: code, expiry, file: file! }); setFile(null); setExpiry(''); }}>Attach</Button></div>;
}

export function OnboardView({ d, buyer, supplier, today, post, reload }: { d: OnboardData; buyer: string; supplier: string; today: string; post: Post; reload: () => Promise<void> }) {
    const [f, setF] = useState<Form>(d.form), [step, setStep] = useState('company'), [name, setName] = useState(s(d.form.contactName)), [title, setTitle] = useState(''), [sure, setSure] = useState(false), [agree, setAgree] = useState(false), [problem, setProblem] = useState(''), [saved, setSaved] = useState(''), [busy, setBusy] = useState(false);
    const set = (p: Form) => { setF({ ...f, ...p }); setSaved(''); }, bank = (f.bank ?? {}) as Record<string, string>, owners = ((f.owners as Owner[] | undefined) ?? []).map((x) => ({ ...x, share: s(x.share) })), at = STEPS.findIndex((x) => x.key === step);
    useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [step]);
    if (d.status !== 'invited') return <SecureFrame issuer={buyer} title='Your registration'><div className='space-y-2 text-center'><CheckCircle2 className='mx-auto h-12 w-12 text-emerald-500' /><p className='text-base font-semibold'>{buyer} has your details.</p><p className='text-sm text-soft'>They check them and tell you when you are approved. If something must change, you get a new link by email.</p></div></SecureFrame>;
    const run = async (fn: () => Promise<void>) => { setBusy(true); setProblem(''); try { await fn(); } catch (e) { setProblem(e instanceof Error ? e.message : 'Try again.'); } finally { setBusy(false); } };
    const who = { name: name.trim().length >= 3 ? name : 'Contact person', confirm: true }, save = async () => { await post({ ...who, action: 'save', form: f }); await reload(); setSaved('Saved. You can stop here and continue later with the same link.'); };
    const gaps: Record<string, string[]> = {
        company: [!s(f.legalTypeCode) ? 'legal type' : '', !s(f.registrationNumber) ? 'registration number' : '', !s(f.taxPin) ? 'tax number' : '', !s(f.contactName) || !s(f.contactEmail) || !s(f.contactPhone) ? 'contact person' : '', !s(f.country) || !s(f.city) ? 'country and city' : '', !s(f.currencyCode) ? 'currency' : ''].filter(Boolean),
        owners: [!owners.length || owners.some((x) => x.name.trim().length < 3) || f.ownersComplete !== true ? 'every owner and director' : '', !['none', 'declared'].includes(s(f.conflict)) || (f.conflict === 'declared' && s(f.conflictNotes).trim().length < 10) ? 'conflict of interest' : ''].filter(Boolean),
        bank: [!s(bank.bankName) || !s(bank.accountName) || !s(bank.accountNumber) ? 'bank, account name and number' : ''].filter(Boolean), documents: ((k) => (k ? [`${k} document${k > 1 ? 's' : ''}`] : []))(d.types.filter((t) => t.required && !d.documents.some((x) => x.typeCode === t.code)).length),
        send: [name.trim().length < 3 ? 'your name' : '', !d.codeSigned && !agree ? 'the code of conduct' : '', !sure ? 'your confirmation' : ''].filter(Boolean),
    }, all = STEPS.flatMap((x) => gaps[x.key]), putBank = (p: Record<string, string>) => set({ bank: { ...bank, ...p } }), go = (k: string) => void run(async () => { await save(); setStep(k); });
    const send = () => void run(async () => { if (!d.codeSigned) await post({ ...who, action: 'sign', title }); await post({ ...who, action: 'send', form: f }); await reload(); });
    return (
        <SecureFrame issuer={buyer} title='Register as a supplier' note={`${supplier}. Open until ${d.expiresAt}`}
            footer={<>{problem && <Alert tone='error'>{problem}</Alert>}{!problem && saved && <p className='text-xs text-emerald-500'>{saved}</p>}{gaps[step].length > 0 && <p className='text-xs text-soft'>Still needed here: {gaps[step].join('; ')}</p>}
                <div className='flex gap-2'>{at > 0 && <Button variant='secondary' disabled={busy} onClick={() => go(STEPS[at - 1].key)}>Back</Button>}{step === 'send' ? <Button className='flex-1' busy={busy} disabled={all.length > 0} onClick={send}>Send to {buyer}</Button> : <Button className='flex-1' busy={busy} onClick={() => go(STEPS[at + 1].key)}>Save and continue</Button>}</div></>}>
            <StepNav label='Registration' steps={STEPS.map((x) => ({ ...x, state: gaps[x.key].length ? 'open' : 'done' }))} current={step} onChange={(k) => go(k)} />
            {d.note && <Alert tone='warn'>{buyer} asks you to correct this: {d.note}</Alert>}
            {step === 'company' && <><section className={box}>
                <h2 className='text-sm font-semibold text-ink'>Company</h2>
                <Field label='Legal name *' value={s(f.legalName)} maxLength={120} onChange={(e) => set({ legalName: e.target.value })} />
                <Field label='Trading name' hint='Needed in Latin letters when the legal name uses others' value={s(f.tradeName)} maxLength={120} onChange={(e) => set({ tradeName: e.target.value })} />
                <SelectField label='Legal type *' value={s(f.legalTypeCode)} onChange={(e) => set({ legalTypeCode: e.target.value })}><option value=''>Choose</option>{d.legalTypes.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField>
                <div className='grid grid-cols-2 gap-2'><Field label='Registration number *' value={s(f.registrationNumber)} maxLength={30} onChange={(e) => set({ registrationNumber: e.target.value })} /><Field label='Tax number *' value={s(f.taxPin)} maxLength={20} onChange={(e) => set({ taxPin: e.target.value })} /></div>
                <div className='grid grid-cols-2 gap-2'><Field label='VAT number' value={s(f.vatNumber)} maxLength={20} onChange={(e) => set({ vatNumber: e.target.value })} /><Field label='Founded in' inputMode='numeric' maxLength={4} value={s(f.yearEstablished)} onChange={(e) => set({ yearEstablished: e.target.value.replace(/\D/g, '') })} /></div>
                <SelectField label='Trading currency *' value={s(f.currencyCode)} onChange={(e) => set({ currencyCode: e.target.value })}><option value=''>Choose</option>{d.currencies.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}</SelectField>
                <Field label='Website' type='url' placeholder='https://' value={s(f.website)} maxLength={200} onChange={(e) => set({ website: e.target.value })} />
            </section><section className={box}>
                <h2 className='text-sm font-semibold text-ink'>Contact and address</h2>
                <Field label='Contact person *' autoComplete='name' value={s(f.contactName)} maxLength={80} onChange={(e) => set({ contactName: e.target.value })} />
                <Field label='Email for orders *' type='email' autoComplete='email' value={s(f.contactEmail)} maxLength={120} onChange={(e) => set({ contactEmail: e.target.value })} />
                <div className='grid grid-cols-2 gap-2'><Field label='Phone *' type='tel' autoComplete='tel' value={s(f.contactPhone)} maxLength={25} onChange={(e) => set({ contactPhone: e.target.value })} /><Field label='Job title' value={s(f.contactTitle)} maxLength={80} onChange={(e) => set({ contactTitle: e.target.value })} /></div>
                <div className='grid grid-cols-2 gap-2'><Field label='Country *' autoComplete='country-name' value={s(f.country)} maxLength={60} onChange={(e) => set({ country: e.target.value })} /><Field label='City *' value={s(f.city)} maxLength={60} onChange={(e) => set({ city: e.target.value })} /></div>
                <Field label='Street' autoComplete='street-address' value={s(f.street)} maxLength={160} onChange={(e) => set({ street: e.target.value })} />
            </section></>}
            {step === 'owners' && <><section className={box}>
                <h2 className='text-sm font-semibold text-ink'>Owners and directors</h2>
                <p className='text-sm text-soft'>Everyone who owns 25% or more, also through other companies, and every director. Names in Latin letters, as in the passport or register.</p>
                {owners.map((x, i) => { const put = (p: Partial<Owner>) => set({ owners: owners.map((y, k) => (k === i ? { ...y, ...p } : y)) }); return (
                    <div key={i} className='space-y-2 rounded-xl border border-line p-3'>
                        <div className='flex items-end gap-2'><div className='min-w-0 flex-1'><Field label='Full name *' value={x.name} maxLength={120} onChange={(e) => put({ name: e.target.value })} /></div><button type='button' aria-label={`Remove owner ${i + 1}`} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-soft' onClick={() => set({ owners: owners.filter((_y, k) => k !== i) })}><Trash2 className='h-4 w-4' /></button></div>
                        <div className='grid grid-cols-2 gap-2'><SelectField label='Role' value={x.role} onChange={(e) => put({ role: e.target.value })}><option value='owner'>Owner</option><option value='director'>Director</option></SelectField><SelectField label='Is a' value={x.kind} onChange={(e) => put({ kind: e.target.value })}><option value='person'>Person</option><option value='company'>Company</option></SelectField><Field label='Country' value={s(x.country)} maxLength={60} onChange={(e) => put({ country: e.target.value })} />{x.role === 'owner' && <Field label='Share, %' inputMode='decimal' value={x.share} onChange={(e) => put({ share: e.target.value.replace(/[^\d.]/g, '') })} />}</div>
                    </div>
                ); })}
                <Button variant='secondary' disabled={owners.length >= 40} onClick={() => set({ owners: [...owners, { name: '', role: owners.length ? 'director' : 'owner', kind: 'person', country: '', share: '' }] })}><Plus className='h-4 w-4' /> Add</Button>
                <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='The list is complete' checked={f.ownersComplete === true} onChange={(v) => set({ ownersComplete: v })} /><span>The list is complete</span></div>
            </section><section className={box}>
                <h2 className='text-sm font-semibold text-ink'>Conflict of interest</h2>
                <p className='text-sm text-soft'>Does anyone at {buyer} own part of your company, work for it, or have family in it?</p>
                <div className='flex gap-2'>{([['none', 'No'], ['declared', 'Yes']] as const).map(([v, l]) => <button key={v} type='button' aria-pressed={f.conflict === v} onClick={() => set({ conflict: v })} className={`min-h-11 flex-1 rounded-xl border text-sm ${f.conflict === v ? 'border-brand bg-brand/10 text-ink' : 'border-line text-soft'}`}>{l}</button>)}</div>
                {f.conflict === 'declared' && <TextArea label='Who, and how *' value={s(f.conflictNotes)} maxLength={600} onChange={(e) => set({ conflictNotes: e.target.value })} />}
            </section></>}
            {step === 'bank' && <section className={box}>
                <h2 className='text-sm font-semibold text-ink'>Where you are paid</h2>
                <p className='text-sm text-soft'>{buyer} checks this account with you by phone or letter before it pays. It never asks for a password or a PIN.</p>
                <Field label='Bank *' value={s(bank.bankName)} maxLength={80} onChange={(e) => putBank({ bankName: e.target.value })} /><Field label='Branch' value={s(bank.branch)} maxLength={80} onChange={(e) => putBank({ branch: e.target.value })} />
                <Field label='Account name *' value={s(bank.accountName)} maxLength={120} onChange={(e) => putBank({ accountName: e.target.value })} /><Field label='Account number or IBAN *' autoComplete='off' value={s(bank.accountNumber)} maxLength={34} onChange={(e) => putBank({ accountNumber: e.target.value })} />
                <Field label='SWIFT or BIC' autoComplete='off' value={s(bank.swift)} maxLength={11} onChange={(e) => putBank({ swift: e.target.value })} />
            </section>}
            {step === 'documents' && <section className={box}>
                <h2 className='text-sm font-semibold text-ink'>Documents</h2>
                <ul className='divide-y divide-line'>{d.documents.map((x) => <li key={x.id} className='flex items-center justify-between gap-2 py-2 text-sm'><span className='min-w-0'><span className='block text-ink'>{x.typeName}</span><span className='block truncate text-xs text-muted'>{x.name}{x.expiry ? `, until ${x.expiry}` : ''}</span></span><button type='button' aria-label={`Remove ${x.typeName}`} disabled={busy} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-soft' onClick={() => void run(async () => { await post({ ...who, action: 'remove', documentId: x.id }); await reload(); })}><Trash2 className='h-4 w-4' /></button></li>)}{d.types.filter((t) => t.required && !d.documents.some((x) => x.typeCode === t.code)).map((t) => <li key={t.code} className='flex min-h-11 items-center justify-between py-2 text-sm'><span className='text-soft'>{t.label}</span><Badge tone='warn'>Needed</Badge></li>)}</ul>
                <DocAdd key={d.documents.length} types={[...d.types].sort((a, b) => Number(d.documents.some((x) => x.typeCode === a.code)) - Number(d.documents.some((x) => x.typeCode === b.code)) || Number(b.required) - Number(a.required))} busy={busy} today={today} onError={setProblem} onSend={(b) => void run(async () => { await post({ ...who, action: 'document', ...b }); await reload(); })} />
            </section>}
            {step === 'send' && <><section className={box}>
                <h2 className='text-sm font-semibold text-ink'>Supplier code of conduct</h2>
                {d.codeSigned ? <Alert tone='success'>Signed.</Alert> : <><ConductText clauses={d.clauses} /><div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='We accept the code' checked={agree} onChange={setAgree} /><span>We read and accept the code</span></div></>}
            </section><section className={box}>
                <h2 className='text-sm font-semibold text-ink'>Send</h2>
                {STEPS.slice(0, 4).filter((x) => gaps[x.key].length).map((x) => <button key={x.key} type='button' className='flex min-h-11 w-full items-center justify-between text-left text-sm text-brand' onClick={() => go(x.key)}><span>{x.label}: {gaps[x.key].join(', ')}</span></button>)}
                <Field label='Your name *' value={name} maxLength={80} autoComplete='name' onChange={(e) => setName(e.target.value)} /><Field label='Your job title' value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
                <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='Everything is true, and I may sign' checked={sure} onChange={setSure} /><span>Everything is true, and I may sign for the company</span></div>
            </section></>}
        </SecureFrame>
    );
}

export interface RenewItem { id: string; typeCode: string; typeName: string; oldExpiry: string; status: string; note: string; expires: boolean }
export function RenewView({ items, buyer, supplier, today, post, reload }: { items: RenewItem[]; buyer: string; supplier: string; today: string; post: Post; reload: () => Promise<void> }) {
    const [name, setName] = useState(''), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false), open = items.filter((x) => x.status !== 'received');
    return (
        <SecureFrame issuer={buyer} title='New documents' note={supplier}>
            {problem && <Alert tone='error'>{problem}</Alert>}
            {!open.length && <div className='space-y-2 text-center'><CheckCircle2 className='mx-auto h-12 w-12 text-emerald-500' /><p className='text-sm text-soft'>Thank you. {buyer} checks what you sent.</p></div>}
            {open.length > 0 && <Field label='Your name *' value={name} maxLength={80} autoComplete='name' onChange={(e) => setName(e.target.value)} />}
            {open.map((x) => <section key={x.id} className={box}><h2 className='text-sm font-semibold text-ink'>{x.typeName}</h2>{x.oldExpiry && <p className='text-sm text-soft'>The one we have ends on {x.oldExpiry}.</p>}{x.note && <Alert tone='warn'>{x.note}</Alert>}
                <DocAdd types={[{ code: x.typeCode, label: x.typeName, required: true, expires: x.expires }]} busy={busy} off={name.trim().length < 3} today={today} onError={setProblem} onSend={(b) => { setBusy(true); setProblem(''); post({ name, confirm: true, renewalId: x.id, action: 'renew', ...b }).then(reload).catch((e) => setProblem(e instanceof Error ? e.message : 'Try again.')).finally(() => setBusy(false)); }} /></section>)}
        </SecureFrame>
    );
}
