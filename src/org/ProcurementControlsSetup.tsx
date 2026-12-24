import { useEffect, useState } from 'react';
import { Lock, Plus, Trash2 } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, Field, SearchField, SelectField } from '../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { Segmented, useConfirm } from '../components/screen';
import { Facts, Section, money, todayIso } from './PoExtras';
import type { Addition, AdditionKind, Limits, Profile } from '../shared/procurementStandard';

// Procurement setup: the locked standard and the legal additions of each legal entity, what is inspected at receipt,
// and who approves for a person who is away.

const API = '/api/org/procurement';

interface Entity { id: string; code: string; name: string; profile: Profile; additions: Addition[]; limits: Limits; version: number; locked: string; verification: { byName?: string; at?: string; expert?: string }; proposal: { profile: Profile; additions: Addition[]; reason: string; byName: string; at: string } | null; canVerify: boolean }
interface KindDef { kind: AdditionKind; label: string; unit: string; min: number; max: number; enforced: boolean; hint: string }
const limitRows = (l: Limits): Array<[string, string]> => [
    ['Quotations', `At least ${l.minQuotes}, or an approved waiver`], ['Sealed prices', `Opened by ${l.openers} people after closing${l.independentOpener ? ', one of them independent' : ''}`], ['Evaluation', l.evaluationDays ? `Within ${l.evaluationDays} days of closing` : 'No legal limit'],
    ['Wait before contract', l.standstillDays ? `${l.standstillDays} days after the award notice` : 'None'], ['Invoice difference', `Never more than ${l.maxTolerancePct}%`], ['Supplier advance', `At most ${l.maxAdvancePct}%, fully secured`], ['Order increase', `${l.maxLineIncreasePct}% per line, ${l.maxTotalIncreasePct}% in total`], ['Emergency', `Ratified within ${l.maxRatifyDays} days`], ['Tax invoice', l.taxInvoice ? l.taxInvoiceLabel || 'Required' : 'Not required by law'], ['Records', `Kept ${l.recordsYears} years`],
];

export function LegalAdditions() {
    const { data, error, loading, reload } = useLoad(() => callBackend<{ standardVersion: string; kinds: KindDef[]; entities: Entity[]; canManage: boolean }>(`${API}/rules/get`), []);
    const [leId, setLeId] = useState('');
    const [draft, setDraft] = useState<{ profile: Profile; additions: Addition[] } | null>(null);
    const [expert, setExpert] = useState('');
    const [opinion, setOpinion] = useState('');
    const [notice, setNotice] = useState('');
    const confirm = useConfirm();
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error}</Alert>;
    const e = data.entities.find((x) => x.id === leId) ?? data.entities[0];
    if (!e) return <Alert tone='info'>Create a legal entity first.</Alert>;
    const def = (k: string) => data.kinds.find((x) => x.kind === k)!;
    const showList = (list: Addition[]) => list.length ? <ul className='divide-y divide-line text-sm'>{list.map((a, i) => <li key={i} className='py-2'><p className='text-ink'>{a.title}{def(a.kind).unit ? `: ${a.value} ${def(a.kind).unit}` : ''}</p><p className='text-xs text-muted'>{a.source}, from {a.startsOn}{def(a.kind).enforced ? '' : ' (checked by people)'}</p></li>)}</ul> : <p className='text-sm text-muted'>No legal addition.</p>;
    const put = (i: number, p: Partial<Addition>) => setDraft({ ...draft!, additions: draft!.additions.map((a, k) => (k === i ? { ...a, ...p } : a)) });
    return (
        <div className='space-y-3'>
            {notice && <Alert tone='success'>{notice}</Alert>}
            <SelectField label='Legal entity' value={e.id} onChange={(x) => { setLeId(x.target.value); setDraft(null); }}>{data.entities.map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}</SelectField>
            {e.locked && <Alert tone='warn'>{e.locked}</Alert>}
            <Section title='In force' right={<Badge tone={e.profile === 'public' ? 'warn' : 'muted'}>{e.profile === 'public' ? 'Public entity' : 'Private company'}</Badge>}>
                <p className='flex items-center gap-2 text-xs text-muted'><Lock className='h-4 w-4 shrink-0' /> MEMS procurement standard {data.standardVersion}. Nobody can lower these limits.</p>
                <Facts rows={limitRows(e.limits)} />
                {showList(e.additions)}
                {e.version > 0 && <p className='text-xs text-muted'>Version {e.version}{e.verification.byName ? `, verified by ${e.verification.byName}` : ''}</p>}
            </Section>
            {e.proposal && (
                <Section title='Waiting for the local expert' right={<Badge tone='warn'>{e.proposal.profile === 'public' ? 'Public entity' : 'Private company'}</Badge>}>
                    <p className='text-sm text-soft'>{e.proposal.reason}</p>
                    {showList(e.proposal.additions)}
                    <p className='text-xs text-muted'>Proposed by {e.proposal.byName}</p>
                    {e.canVerify && <>
                        <Field label='Name and qualification of the local expert *' value={expert} maxLength={160} onChange={(x) => setExpert(x.target.value)} />
                        <Field label='Reference of the written opinion *' value={opinion} maxLength={160} onChange={(x) => setOpinion(x.target.value)} />
                        <div className='flex gap-2'>
                            <Button variant='danger' onClick={() => confirm.ask({ title: 'Send back', message: 'The proposal is dropped and nothing changes.', confirmLabel: 'Send back', tone: 'danger', reason: { label: 'What is wrong?', minLength: 10 } }, async (reason) => { await callBackend(`${API}/rules/verify`, { legalEntityId: e.id, proposedAt: e.proposal!.at, action: 'reject', reason }); setNotice('Sent back.'); reload(); })}>Send back</Button>
                            <Button disabled={expert.trim().length < 3 || opinion.trim().length < 3} onClick={() => confirm.ask({ title: 'Verify the legal additions', message: 'They apply to every new purchase of this legal entity.', confirmLabel: 'Verify', acknowledge: 'I checked every addition against the law it names.' }, async () => { await callBackend(`${API}/rules/verify`, { legalEntityId: e.id, proposedAt: e.proposal!.at, action: 'verify', expertName: expert, reference: opinion, confirm: true }); setNotice('Verified and in force.'); reload(); })}>Verify</Button>
                        </div>
                    </>}
                </Section>
            )}
            {data.canManage && !draft && !e.proposal && <Button onClick={() => setDraft({ profile: e.profile, additions: e.additions.map((a) => ({ ...a })) })}>Change</Button>}
            {draft && (
                <Section title='Propose a change'>
                    <Segmented label='Kind of entity' value={draft.profile} onChange={(profile) => setDraft({ ...draft, profile })} options={[{ value: 'private', label: 'Private company' }, { value: 'public', label: 'Public entity' }]} />
                    <p className='text-xs text-muted'>Add only what the local law asks for on top of the standard. An addition can make a limit stricter, never looser.</p>
                    {draft.additions.map((a, i) => (
                        <div key={i} className='space-y-2 rounded-xl border border-line p-3'>
                            <div className='flex items-end gap-2'><SelectField className='min-w-0 flex-1' label='Requirement *' hint={def(a.kind).hint} value={a.kind} onChange={(x) => put(i, { kind: x.target.value as AdditionKind, value: 0 })}>{data.kinds.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</SelectField><button type='button' aria-label='Remove this requirement' onClick={() => setDraft({ ...draft, additions: draft.additions.filter((_, k) => k !== i) })} className='flex h-12 w-11 items-center justify-center text-muted'><Trash2 className='h-4 w-4' /></button></div>
                            {def(a.kind).unit && <Field label={`Value, ${def(a.kind).unit} (${def(a.kind).min} to ${def(a.kind).max}) *`} inputMode='numeric' value={a.value ? String(a.value) : ''} onChange={(x) => put(i, { value: Number(x.target.value.replace(/\D/g, '')) || 0 })} />}
                            <Field label={a.kind === 'note' ? 'What does it require? *' : 'Name shown to people'} value={a.title} maxLength={160} onChange={(x) => put(i, { title: x.target.value })} />
                            <Field label='Law or regulation *' value={a.source} maxLength={240} onChange={(x) => put(i, { source: x.target.value })} />
                            <Field label='Applies from *' type='date' value={a.startsOn} onChange={(x) => put(i, { startsOn: x.target.value })} />
                        </div>
                    ))}
                    <Button variant='secondary' onClick={() => setDraft({ ...draft, additions: [...draft.additions, { kind: 'note', value: 0, title: '', source: '', startsOn: todayIso() }] })}><Plus className='h-4 w-4' /> Add a requirement</Button>
                    <div className='flex gap-2'><Button variant='secondary' onClick={() => setDraft(null)}>Cancel</Button><Button onClick={() => confirm.ask({ title: 'Send to the local expert', message: 'Nothing changes until the appointed expert verifies it.', confirmLabel: 'Send', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${API}/rules/propose`, { legalEntityId: e.id, ...draft, reason, expectedVersion: e.version }); setDraft(null); setNotice('Sent for verification.'); reload(); })}>Send for verification</Button></div>
                </Section>
            )}
            {confirm.sheet}
        </div>
    );
}

export function ReceivingRules() {
    interface R { categories: string[]; risks: string[]; highRisk: boolean; landedBasis: string; version: number; riskOptions: Array<{ code: string; label: string }>; kinds: Array<{ kind: string; categories: Array<{ code: string; name: string }> }>; canSave: boolean }
    const { data, error, loading, reload } = useLoad(() => callBackend<R>(`${API}/receiving/get`), []);
    const [f, setF] = useState<{ categories: string[]; risks: string[]; highRisk: boolean; landedBasis: string } | null>(null);
    const [q, setQ] = useState('');
    const [notice, setNotice] = useState('');
    const confirm = useConfirm();
    useEffect(() => { if (data) setF({ categories: data.categories, risks: data.risks, highRisk: data.highRisk, landedBasis: data.landedBasis }); }, [data]);
    if (loading && !data) return <Spinner />;
    if (error || !data || !f) return <Alert tone='error'>{error || 'Could not load.'}</Alert>;
    const flip = (list: string[], c: string) => (list.includes(c) ? list.filter((x) => x !== c) : [...list, c]);
    const row = (key: string, label: string, on: boolean, change: () => void) => <li key={key} className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span className='min-w-0 truncate'>{label}</span><Toggle label={label} checked={on} disabled={!data.canSave} onChange={change} /></li>;
    const t = q.trim().toLowerCase();
    return (
        <div className='space-y-3'>
            {notice && <Alert tone='success'>{notice}</Alert>}
            <Alert tone='info'>Goods that need inspection go into quarantine at receipt. They cannot be issued or invoiced until a quality inspector accepts them.</Alert>
            <Section title='Inspect by supplier risk'><ul>{row('high', 'Every high-risk supplier', f.highRisk, () => setF({ ...f, highRisk: !f.highRisk }))}{data.riskOptions.map((r) => row(r.code, r.label, f.risks.includes(r.code), () => setF({ ...f, risks: flip(f.risks, r.code) })))}</ul></Section>
            <Section title={`Inspect by category (${f.categories.length})`}>
                <SearchField label='Search categories' value={q} onChange={(e) => setQ(e.target.value)} placeholder='Search categories' />
                <ul className='max-h-80 divide-y divide-line overflow-y-auto overscroll-contain'>{data.kinds.flatMap((k) => k.categories.filter((c) => !t || c.name.toLowerCase().includes(t)).map((c) => row(`${k.kind}${c.code}`, `${c.name} (${k.kind})`, f.categories.includes(c.code), () => setF({ ...f, categories: flip(f.categories, c.code) }))))}</ul>
            </Section>
            <Section title='Freight, duty and clearing'><p className='text-xs text-muted'>They are part of the stock value and are shared over the lines of the order.</p><Segmented label='Shared by' value={f.landedBasis} onChange={(landedBasis) => setF({ ...f, landedBasis })} options={[{ value: 'value', label: 'By value' }, { value: 'quantity', label: 'By quantity' }]} /></Section>
            {data.canSave && <Button onClick={() => confirm.ask({ title: 'Save the receiving rules', message: 'They apply to deliveries recorded from now on.', confirmLabel: 'Save', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${API}/receiving/save`, { ...f, version: data.version, reason }); setNotice('Saved.'); reload(); })}>Save</Button>}
            {confirm.sheet}
        </div>
    );
}

export function Delegations() {
    interface D { people: Array<{ uid: string; name: string }>; currency: string; maxDays: number; canCreate: boolean; rows: Array<{ id: string; from: string; to: string; startsOn: string; endsOn: string; maxAmount: number; reason: string; status: string; canEnd: boolean }> }
    const { data, error, loading, reload } = useLoad(() => callBackend<D>(`${API}/delegations/list`), []);
    const [f, setF] = useState({ toUid: '', startsOn: todayIso(), endsOn: '', maxAmount: '' });
    const [notice, setNotice] = useState('');
    const confirm = useConfirm();
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error}</Alert>;
    const ok = f.toUid && f.startsOn >= todayIso() && f.endsOn >= f.startsOn && Number(f.maxAmount) > 0;
    return (
        <div className='space-y-3'>
            {notice && <Alert tone='success'>{notice}</Alert>}
            <Alert tone='info'>Your delegate approves in your place, up to your limit and for at most {data.maxDays} days. Without a delegate, a late approval moves to the next level. MEMS never approves by itself.</Alert>
            {data.canCreate && (
                <Section title='Name a delegate'>
                    <SelectField label='Delegate *' hint='People who already hold an approval right.' value={f.toUid} onChange={(e) => setF({ ...f, toUid: e.target.value })}><option value=''>Choose a colleague</option>{data.people.map((p) => <option key={p.uid} value={p.uid}>{p.name}</option>)}</SelectField>
                    <div className='grid gap-3 sm:grid-cols-3'>
                        <Field label='From *' type='date' min={todayIso()} value={f.startsOn} onChange={(e) => setF({ ...f, startsOn: e.target.value })} />
                        <Field label='Until *' type='date' min={f.startsOn} value={f.endsOn} onChange={(e) => setF({ ...f, endsOn: e.target.value })} />
                        <Field label={`Up to (${data.currency}) *`} inputMode='decimal' value={f.maxAmount} onChange={(e) => setF({ ...f, maxAmount: e.target.value.replace(/[^\d.]/g, '') })} />
                    </div>
                    <Button disabled={!ok} onClick={() => confirm.ask({ title: 'Name the delegate', message: `${data.people.find((p) => p.uid === f.toUid)?.name} may approve up to ${money(Number(f.maxAmount), data.currency)} from ${f.startsOn} to ${f.endsOn}.`, confirmLabel: 'Name delegate', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${API}/delegations/create`, { ...f, maxAmount: Number(f.maxAmount), reason }); setNotice('Your delegate can act from the start date.'); setF({ toUid: '', startsOn: todayIso(), endsOn: '', maxAmount: '' }); reload(); })}>Name delegate</Button>
                </Section>
            )}
            <ul className='grid grid-cols-1 gap-2 lg:grid-cols-2'>{data.rows.map((r) => (
                <li key={r.id} className='space-y-1 rounded-2xl border border-line bg-panel p-3 text-sm'>
                    <div className='flex justify-between gap-2'><p className='min-w-0 text-ink'>{r.from} to {r.to}</p><Badge tone={r.status === 'active' ? 'brand' : r.status === 'planned' ? 'warn' : 'muted'}>{r.status}</Badge></div>
                    <p className='text-xs text-muted'>{r.startsOn} to {r.endsOn}, up to {money(r.maxAmount, data.currency)}. {r.reason}</p>
                    {r.canEnd && <Button variant='secondary' onClick={() => confirm.ask({ title: 'End the delegation', message: `${r.to} can no longer approve for ${r.from}.`, confirmLabel: 'End it', tone: 'danger' }, async () => { await callBackend(`${API}/delegations/end`, { id: r.id }); setNotice('Ended.'); reload(); })}>End it</Button>}
                </li>
            ))}</ul>
            {!data.rows.length && <p className='py-4 text-center text-sm text-muted'>No delegation yet.</p>}
            {confirm.sheet}
        </div>
    );
}
