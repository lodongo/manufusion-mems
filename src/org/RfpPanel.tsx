import { useState } from 'react';
import { Lock, MessageCircleQuestion, Paperclip, Plus, Trash2 } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import MultiSelectField from '../components/MultiSelectField';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { messageOf, useConfirm } from '../components/screen';
import { fmtDate } from '../admin/format';
import { Section } from './PoExtras';
import { openStored } from './fileTools';
import type { Criterion, RfpRules } from '../shared/rfp';

// The full proposal process: when it applies (setup), questions and answers, and the technical offers that are scored
// before any price opens.

const API = '/api/org/procurement';
type Ask = ReturnType<typeof useConfirm>['ask'];
export interface RfpView {
    why: string[]; criteria: Criterion[]; techWeight: number; passMark: number; questionDays: number; /** Written by a project and scored by MEMS. */ byMems?: boolean; days?: number; stage: 'technical' | 'scoring' | 'price'; openedAt: string; doneAt: string;
    offers: Array<{ vendorId: string; vendorName: string; answers: Record<string, string>; files: Array<{ id: string; name: string }>; receivedAt: string }>; results: Array<{ vendorId: string; vendorName: string; score: number; passed: boolean }>;
    scoredBy: Array<{ name: string; at: string }>; mine: { marks: Record<string, Record<string, number>>; notes: Record<string, string> } | null; scores: Array<{ name: string; marks: Record<string, Record<string, number>>; notes: Record<string, string> }>; needed: number; unopened: Array<{ vendorId: string; vendorName: string }>;
    can: { score: boolean; finish: boolean; clarify: boolean };
}
const digits = (v: string) => v.replace(/[^\d.]/g, '');

export function CriteriaEditor({ value, onChange }: { value: Criterion[]; onChange: (v: Criterion[]) => void }) {
    const sum = value.reduce((s, c) => s + (Number(c.weight) || 0), 0), put = (i: number, p: Partial<Criterion>) => onChange(value.map((c, k) => (k === i ? { ...c, ...p } : c)));
    return (
        <div className='space-y-2'>
            <div className='flex items-center justify-between'><p className='text-sm font-medium text-ink'>Technical criteria</p><Badge tone={sum === 100 ? 'brand' : 'warn'}>{sum} of 100</Badge></div>
            {value.map((c, i) => (
                <div key={i} className='grid grid-cols-[1fr_5rem_auto] items-end gap-2'>
                    <Field label={`Criterion ${i + 1}`} value={c.label} maxLength={80} onChange={(e) => put(i, { label: e.target.value })} />
                    <Field label='Weight' inputMode='numeric' value={String(c.weight || '')} onChange={(e) => put(i, { weight: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
                    <button type='button' aria-label={`Remove ${c.label || 'criterion'}`} className='flex h-11 w-11 items-center justify-center text-muted' onClick={() => onChange(value.filter((_, k) => k !== i))}><Trash2 className='h-4 w-4' /></button>
                </div>
            ))}
            <Button variant='secondary' disabled={value.length >= 15} onClick={() => onChange([...value, { code: '', label: '', weight: 0 }])}><Plus className='h-4 w-4' /> Criterion</Button>
        </div>
    );
}

/** Procurement setup: when the full process applies, for all legal entities or for one. */
export function RfpRulesSetup() {
    const { data, error, loading, reload } = useLoad(() => callBackend<{ base: RfpRules; entities: Record<string, RfpRules>; version: number; currency: string; canManage: boolean; legalEntities: Array<{ id: string; name: string }>; categories: Array<{ key: string; label: string }> }>(`${API}/rfp/rules/get`), []);
    const [le, setLe] = useState('');
    const [draft, setDraft] = useState<(Omit<RfpRules, 'fromValue' | 'techWeight' | 'passMark' | 'questionDays'> & { fromValue: string; techWeight: string; passMark: string; questionDays: string }) | null>(null);
    const [notice, setNotice] = useState('');
    const confirm = useConfirm();
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the rules.'}</Alert>;
    const own = !!data.entities[le], cur = data.entities[le] ?? data.base, f = draft ?? { ...cur, fromValue: String(cur.fromValue), techWeight: String(cur.techWeight), passMark: String(cur.passMark), questionDays: String(cur.questionDays) }, set = (p: Partial<typeof f>) => setDraft({ ...f, ...p });
    const save = (useBase: boolean) => confirm.ask({ title: useBase ? 'Follow the general rules' : 'Change when the full process applies', message: 'It applies to purchases reviewed from now on. Purchases already under way keep their rules.', confirmLabel: 'Save', reason: { label: 'Reason', minLength: 10 } }, async (reason) => {
        await callBackend(`${API}/rfp/rules/save`, { legalEntityId: le, useBase, rules: { ...f, fromValue: Number(f.fromValue || 0), techWeight: Number(f.techWeight), passMark: Number(f.passMark), questionDays: Number(f.questionDays) }, expectedVersion: data.version, reason });
        setNotice('Saved.'); setDraft(null); reload();
    });
    return (
        <div className='space-y-3'>
            {notice && <Alert tone='success'>{notice}</Alert>}
            <SelectField label='Applies to' value={le} onChange={(e) => { setLe(e.target.value); setDraft(null); setNotice(''); }}><option value=''>All legal entities</option>{data.legalEntities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectField>
            {le && !own && !draft && <Alert tone='info'>This legal entity follows the general rules. Change something to give it its own.</Alert>}
            <Section title='When the full process is needed'>
                <Field label={`From this value (${data.currency})`} inputMode='decimal' value={f.fromValue} disabled={!data.canManage} hint='Zero switches the value test off.' onChange={(e) => set({ fromValue: digits(e.target.value) })} />
                <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='Critical assets' checked={f.criticalAssets} disabled={!data.canManage} onChange={(criticalAssets) => set({ criticalAssets })} /><span>For every critical asset, whatever its value</span></div>
                <MultiSelectField label='Categories that always need it' options={data.categories.map((c) => ({ value: c.key, label: c.label, disabled: !data.canManage }))} value={f.categories} onChange={(categories: string[]) => set({ categories })} />
            </Section>
            <Section title='How offers are judged'>
                <div className='grid grid-cols-2 gap-3 sm:grid-cols-3'>
                    <Field label='Technical share, %' inputMode='numeric' value={f.techWeight} disabled={!data.canManage} hint={`Price ${100 - (Number(f.techWeight) || 0)}%`} onChange={(e) => set({ techWeight: e.target.value.replace(/\D/g, '') })} />
                    <Field label='Pass mark' inputMode='numeric' value={f.passMark} disabled={!data.canManage} hint='Out of 100' onChange={(e) => set({ passMark: e.target.value.replace(/\D/g, '') })} />
                    <Field label='Questions end, days before closing' inputMode='numeric' value={f.questionDays} disabled={!data.canManage} onChange={(e) => set({ questionDays: e.target.value.replace(/\D/g, '') })} />
                </div>
                {data.canManage ? <CriteriaEditor value={f.criteria} onChange={(criteria) => set({ criteria })} /> : <ul className='text-sm text-soft'>{f.criteria.map((c) => <li key={c.code}>{c.label}: {c.weight}</li>)}</ul>}
            </Section>
            {data.canManage && <div className='flex flex-wrap gap-2'><Button disabled={!draft} onClick={() => save(false)}>Save</Button>{own && <Button variant='secondary' onClick={() => save(true)}>Use the general rules</Button>}</div>}
            {confirm.sheet}
        </div>
    );
}

interface Msg { id: string; kind: 'question' | 'notice' | 'clarification'; text: string; at: string; answer: string; answeredAt: string; byName: string; to: string }
/** Questions of suppliers, shared answers, notices to all, and private clarifications. */
export function QuestionsPanel({ id, rfp, open }: { id: string; rfp: RfpView | null; open: boolean }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<{ messages: Msg[]; canWrite: boolean }>(`${API}/quotes/messages`, { id }), [id]);
    const [reply, setReply] = useState<Record<string, string>>({});
    const [text, setText] = useState('');
    const [busy, setBusy] = useState('');
    const [note, setNote] = useState<{ ok: boolean; m: string } | null>(null);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error}</Alert>;
    const go = async (key: string, fn: () => Promise<{ sent: number; of: number }>) => { setBusy(key); setNote(null); try { const r = await fn(); setNote({ ok: r.sent === r.of, m: r.sent === r.of ? `Sent to ${r.of} supplier(s).` : `Saved. The email reached ${r.sent} of ${r.of} supplier(s); all of them see it through their link.` }); reload(); } catch (e) { setNote({ ok: false, m: messageOf(e) }); } finally { setBusy(''); } };
    return (
        <div className='space-y-3'>
            {note && <Alert tone={note.ok ? 'success' : 'warn'}>{note.m}</Alert>}
            <p className='text-sm text-soft'>Every invited supplier sees the same questions and answers. Nobody sees who asked.</p>
            {!data.messages.length && <p className='rounded-2xl border border-line bg-panel p-4 text-sm text-muted'>No questions yet.</p>}
            {data.messages.slice().reverse().map((m) => (
                <section key={m.id} className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                    <div className='flex flex-wrap items-center gap-2'><Badge tone={m.kind === 'question' && !m.answeredAt ? 'warn' : 'muted'}>{m.kind === 'question' ? (m.answeredAt ? 'Answered to all' : 'To answer') : m.kind === 'notice' ? 'Notice to all' : `Clarification, ${m.to}`}</Badge><span className='text-xs text-muted'>{fmtDate(m.at)}</span></div>
                    <p className='whitespace-pre-line break-words text-sm text-ink'>{m.text}</p>
                    {m.answeredAt && <p className='whitespace-pre-line break-words border-l-2 border-brand pl-3 text-sm text-soft'>{m.answer}</p>}
                    {m.kind === 'clarification' && !m.answeredAt && <p className='text-xs text-muted'>Waiting for the supplier.</p>}
                    {m.kind === 'question' && !m.answeredAt && data.canWrite && <>
                        <TextArea label='Answer for every supplier' rows={3} maxLength={2000} value={reply[m.id] ?? ''} onChange={(e) => setReply({ ...reply, [m.id]: e.target.value })} />
                        <Button busy={busy === m.id} disabled={(reply[m.id] ?? '').trim().length < 5} onClick={() => void go(m.id, () => callBackend(`${API}/quotes/messages/answer`, { id, messageId: m.id, answer: reply[m.id] }))}>Answer all</Button>
                    </>}
                </section>
            ))}
            {data.canWrite && open && <Section title='Tell all suppliers'>
                <TextArea label='Change or notice' rows={3} maxLength={2000} value={text} hint={rfp ? `Within ${rfp.questionDays} day(s) of closing, move the closing time first.` : undefined} onChange={(e) => setText(e.target.value)} />
                <Button busy={busy === 'notice'} disabled={text.trim().length < 10} onClick={() => void go('notice', async () => { const r = await callBackend<{ sent: number; of: number }>(`${API}/quotes/messages/send`, { id, kind: 'notice', text }); setText(''); return r; })}><MessageCircleQuestion className='h-4 w-4' /> Send to all</Button>
            </Section>}
        </div>
    );
}

/** The technical offers: read, clarify, score, and only then the prices. */
export function OffersPanel({ id, rfp, ask, onDone }: { id: string; rfp: RfpView; ask: Ask; onDone: (m: string) => void }) {
    const [marks, setMarks] = useState<Record<string, Record<string, string>>>(() => Object.fromEntries(rfp.offers.map((x) => [x.vendorId, Object.fromEntries(rfp.criteria.map((c) => [c.code, String(rfp.mine?.marks[x.vendorId]?.[c.code] ?? '')]))])));
    const [notes, setNotes] = useState<Record<string, string>>(() => ({ ...(rfp.mine?.notes ?? {}) }));
    const [none, setNone] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const act = async (fn: () => Promise<unknown>, done: string) => { setBusy(true); setProblem(''); try { await fn(); onDone(done); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    const file = async (fileId: string) => { try { await openStored(`${API}/quotes/quote/file`, { id, fileId }); } catch (e) { setProblem(messageOf(e)); } };
    const left = rfp.offers.filter((x) => rfp.criteria.some((c) => marks[x.vendorId]?.[c.code] === '' || Number(marks[x.vendorId]?.[c.code]) > 10) || (notes[x.vendorId] ?? '').trim().length < 10).length;
    return (
        <div className='space-y-3'>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Section title='Two envelopes' right={<Badge tone={rfp.stage === 'price' ? 'brand' : 'warn'}>{rfp.stage === 'technical' ? 'Technical offers sealed' : rfp.stage === 'scoring' ? 'Being scored' : 'Scored'}</Badge>}>
                <p className='text-sm text-soft'>{rfp.why.join('. ')}. Technical {rfp.techWeight}%, price {100 - rfp.techWeight}%, pass mark {rfp.passMark}.</p>
                {rfp.stage !== 'price' && <p className='flex items-center gap-2 text-xs text-muted'><Lock className='h-4 w-4 shrink-0' /> Nobody can see a price until the technical offers are scored.</p>}
                {rfp.stage === 'scoring' && <p className='text-sm text-ink'>{rfp.scoredBy.length} of {rfp.needed} evaluators have scored{rfp.scoredBy.length ? `: ${rfp.scoredBy.map((x) => x.name).join(', ')}` : ''}.</p>}
            </Section>
            {rfp.results.length > 0 && <Section title='Technical result'><ul className='divide-y divide-line text-sm'>{rfp.results.slice().sort((a, b) => b.score - a.score).map((r) => <li key={r.vendorId} className='flex min-h-11 items-center justify-between gap-3'><span className='text-ink'>{r.vendorName}</span><span className='flex items-center gap-2'><strong>{r.score}</strong><Badge tone={r.passed ? 'brand' : 'danger'}>{r.passed ? 'Passed' : 'Price not opened'}</Badge></span></li>)}</ul></Section>}
            {rfp.offers.map((x) => (
                <Section key={x.vendorId} title={x.vendorName} right={<span className='text-xs text-muted'>{fmtDate(x.receivedAt)}</span>}>
                    {rfp.criteria.map((c) => (
                        <div key={c.code} className='space-y-1 border-b border-line pb-3'>
                            <p className='text-xs font-semibold text-ink'>{c.label} ({c.weight})</p>
                            <p className='whitespace-pre-line break-words text-sm text-soft'>{x.answers[c.code]}</p>
                            {rfp.can.score && <Field label='Mark, 0 to 10' inputMode='decimal' className='max-w-[8rem]' value={marks[x.vendorId]?.[c.code] ?? ''} error={Number(marks[x.vendorId]?.[c.code]) > 10 ? 'At most 10' : undefined} onChange={(e) => setMarks({ ...marks, [x.vendorId]: { ...marks[x.vendorId], [c.code]: digits(e.target.value) } })} />}
                            {rfp.scores.length > 0 && <p className='text-xs text-muted'>{rfp.scores.map((s) => `${s.name}: ${s.marks[x.vendorId]?.[c.code] ?? '-'}`).join(' · ')}</p>}
                        </div>
                    ))}
                    {x.files.map((f) => <button key={f.id} type='button' className='flex min-h-11 items-center gap-2 text-sm text-brand' onClick={() => void file(f.id)}><Paperclip className='h-4 w-4' /> {f.name}</button>)}
                    {rfp.can.score && <TextArea label='Reasons for your marks *' rows={2} maxLength={1000} value={notes[x.vendorId] ?? ''} onChange={(e) => setNotes({ ...notes, [x.vendorId]: e.target.value })} />}
                    {rfp.can.clarify && <Button variant='secondary' onClick={() => ask({ title: `Ask ${x.vendorName}`, message: 'Only this supplier sees the question. It cannot change or mention its price.', confirmLabel: 'Send', reason: { label: 'What must be clarified?', minLength: 10 } }, async (text) => { await callBackend(`${API}/quotes/messages/send`, { id, kind: 'clarification', vendorId: x.vendorId, text }); onDone('Clarification sent.'); })}>Ask to clarify</Button>}
                </Section>
            ))}
            {rfp.can.score && <Section title='Your score'>
                <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='No conflict of interest' checked={none} onChange={setNone} /><span>I have no interest in any of these suppliers.</span></div>
                {left > 0 && <p className='text-xs text-soft'>Still needed: marks and reasons for {left} offer(s)</p>}
                <div className='flex flex-wrap gap-2'>
                    <Button busy={busy} disabled={!none || left > 0} onClick={() => void act(() => callBackend(`${API}/quotes/rfp/score`, { id, conflict: 'none', marks, notes }), 'Your marks are saved.')}>{rfp.mine ? 'Change my marks' : 'Submit my marks'}</Button>
                    <Button variant='danger' onClick={() => ask({ title: 'Declare a conflict of interest', message: 'You take no further part in this purchase, and your marks are removed.', confirmLabel: 'Declare', tone: 'danger', reason: { label: 'What is the conflict?', minLength: 10 } }, async (note) => { await callBackend(`${API}/quotes/rfp/score`, { id, conflict: 'declared', note }); onDone('Conflict declared.'); })}>I have a conflict</Button>
                </div>
            </Section>}
            {rfp.can.finish && <Button disabled={rfp.scoredBy.length < 1} onClick={() => ask({ title: 'Finish the technical evaluation', message: `Marks can no longer change. Offers below ${rfp.passMark} are out and their prices are never opened.`, confirmLabel: 'Finish' }, async () => { await callBackend(`${API}/quotes/rfp/finish`, { id, confirm: true }); onDone('The technical evaluation is finished. The prices can now be opened.'); })}>Finish the technical evaluation</Button>}
        </div>
    );
}
