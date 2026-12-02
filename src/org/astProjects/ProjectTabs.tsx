import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import { Button, TextArea } from '../../admin/kit';
import { Decision, Panel, fmtDate, money } from '../astPlanning/common';
import { BenefitsEditor, benefitProblems, fromDraft, toDraft, type BenefitDraft } from './Pickers';
import { BENEFIT, labelOf, projectCall, usable, type CostEntry, type Detail, type Reference } from './types';

// Acquisition tabs: benefits register; budget, commitments and actuals of a direct acquisition.


// ----- Benefits -----

export function BenefitsTab({ d, refData, reload }: { d: Detail; refData: Reference; reload: () => void }) {
    const p = d.project, can = d.can;
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState<BenefitDraft[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [verify, setVerify] = useState('');
    const [actual, setActual] = useState('');
    const [outcome, setOutcome] = useState('verified');
    const verified = p.benefits.filter((b) => b.status === BENEFIT.verified).length;
    const save = async () => {
        setError('');
        const probs = benefitProblems(draft);
        if (probs.length) return setError(`Still needed: ${probs.join(', ')}.`);
        setBusy(true);
        try { await projectCall('save-benefits', { id: p.id, benefits: draft.map(fromDraft) }); setEditing(false); reload(); }
        catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    if (editing) return <div className='space-y-3'>
        <Panel title='Benefit points' note='Assessed points are locked.'><BenefitsEditor refData={refData} value={draft} onChange={setDraft} /></Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} testOverride={!!can.override.editBenefits} onClick={save}>Save benefit points</Button><Button variant='secondary' onClick={() => setEditing(false)}>Cancel</Button></div>
    </div>;
    return <div className='space-y-3'>
        <Panel title={`Benefits register · ${verified} of ${p.benefits.length} verified`} note='Benefits are verified by someone independent of the project team, with evidence and the measured value.'
            action={can.editBenefits ? <Button variant='secondary' testOverride={!!can.override.editBenefits} onClick={() => { setDraft(p.benefits.map(toDraft)); setEditing(true); }}>Edit points</Button> : undefined}>
            <ul className='space-y-2'>{p.benefits.map((b) => {
                const st = b.status === BENEFIT.verified ? { t: 'Verified', c: 'border-brand bg-brand/10' } : b.status === BENEFIT.notAchieved ? { t: 'Not achieved', c: 'border-danger bg-danger/10' } : { t: 'Claimed', c: 'border-line' };
                return <li key={b.code} className={`space-y-1 rounded-lg border p-2 ${st.c}`}>
                    <div className='flex items-start justify-between gap-2'><p className='text-sm font-semibold text-ink'>{b.code} · {b.typeLabel}</p><span className='shrink-0 text-xs font-semibold text-ink'>{st.t}</span></div>
                    <p className='text-sm text-ink'>{b.description}</p>
                    {(b.measure || b.target !== null) && <p className='text-xs text-soft'>{b.measure}{b.baseline !== null ? ` · today ${b.baseline}` : ''}{b.target !== null ? ` · target ${b.target}` : ''} {b.unit}{b.dueDate ? ` · verify by ${b.dueDate}` : ''}</p>}
                    {b.status !== BENEFIT.claimed && <p className='text-xs text-soft'>Measured {b.actual ?? '—'} {b.unit} · {b.verifiedByName} · {fmtDate(b.verifiedAt)} · {b.evidence}</p>}
                    <p className='text-[11px] text-muted'>Added by {b.addedByName}</p>
                    {can.verifyBenefits && b.status === BENEFIT.claimed && b.addedBy !== d.myUid && (verify === b.code
                        ? <Decision actions={[{ key: 'verify', label: `Assess ${b.code}`, reason: 'required', confirm: 'I checked the evidence myself.',
                            extra: <div className='grid grid-cols-2 gap-2'>
                                <SelectField id={`bv-o-${b.code}`} label='Outcome' value={outcome} onChange={(e) => setOutcome(e.target.value)}><option value='verified'>Verified</option><option value='not_achieved'>Not achieved</option></SelectField>
                                <Field id={`bv-a-${b.code}`} label={`Measured${b.unit ? ` (${b.unit})` : ''}`} type='number' inputMode='decimal' value={actual} onChange={(e) => setActual(e.target.value)} />
                            </div>, extraValue: () => ({ outcome, actual }), valid: () => (b.target !== null && actual === '' ? 'Record the measured value.' : '') }]}
                            run={async (_k, body) => { await projectCall('verify-benefit', { id: p.id, code: b.code, ...body }); setVerify(''); setActual(''); reload(); }} />
                        : <Button variant='secondary' onClick={() => setVerify(b.code)}>Verify</Button>)}
                </li>;
            })}</ul>
        </Panel>
    </div>;
}

// ----- Budget, commitments and actuals (direct acquisition) -----

export function CostTab({ d, refData, reload }: { d: Detail; refData: Reference; reload: () => void }) {
    const p = d.project, b = d.budget, cur = p.currency || refData.currency, L = refData.lists;
    const [entry, setEntry] = useState({ kind: 'commitment', category: '', amount: '', date: new Date().toISOString().slice(0, 10), reference: '', description: '' });
    const [adding, setAdding] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const entries = p.costEntries ?? [];
    const cols = useMemo<Array<Column<CostEntry>>>(() => [
        { key: 'code', label: 'Entry', value: (r) => r.code, className: 'font-mono whitespace-nowrap' },
        { key: 'kind', label: 'Kind', value: (r) => (r.reverses ? `Reversal (${r.kind})` : r.kind === 'actual' ? 'Actual' : 'Commitment') },
        { key: 'amount', label: `Amount (${cur})`, type: 'number', value: (r) => (r.reverses ? -r.amount : r.amount), render: (r) => money(r.reverses ? -r.amount : r.amount, cur) },
        { key: 'category', label: 'Cost category', value: (r) => labelOf(L.projectCostCategories, r.category) },
        { key: 'reference', label: 'Reference', value: (r) => r.reference },
        { key: 'date', label: 'Date', type: 'date', value: (r) => r.date },
        { key: 'description', label: 'Description', value: (r) => r.description },
        { key: 'state', label: 'State', value: (r) => (r.reversedBy ? `Reversed by ${r.reversedBy}` : r.reverses ? `Reverses ${r.reverses}` : 'Live') },
        { key: 'by', label: 'Recorded by', value: (r) => r.byName, hidden: true },
    ], [cur, L]);
    const run = async (body: Record<string, unknown>) => {
        setError(''); setBusy(true);
        try { await projectCall('cost-entry', { id: p.id, ...body }); reload(); return true; }
        catch (err) { setError(err instanceof Error ? err.message : 'Failed.'); return false; } finally { setBusy(false); }
    };
    if (p.prjId) return <Panel title='Managed in Project Management' note={`Budget, contracts and payments of ${p.prjId} are controlled there.`}>
        <p className='text-sm text-ink'>Approved budget {money(b.approved, cur)}{d.prj ? ` · phase ${d.prj.phase} · ${d.prj.status}${d.prj.score ? ` · score ${d.prj.score}%` : ''}` : ''}</p>
    </Panel>;
    return <div className='space-y-3'>
        <Panel title='Budget' note='Commitments (purchase orders) and actuals (invoices, payments) are recorded by finance against the approved budget.'>
            <dl className='grid grid-cols-2 gap-2 text-sm'>
                <div><dt className='text-xs text-muted'>Rough (idea)</dt><dd className='text-ink'>{money(b.rough, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Estimate + contingency</dt><dd className='text-ink'>{money(b.technical, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Approved budget</dt><dd className='font-semibold text-ink'>{money(b.approved, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Budget line</dt><dd className='text-ink'>{p.budget?.line || '—'}</dd></div>
                <div><dt className='text-xs text-muted'>Committed</dt><dd className='text-ink'>{money(b.committed, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Actual</dt><dd className='text-ink'>{money(b.actual, cur)}</dd></div>
                {b.approved > 0 && <div className='col-span-2'><dt className='text-xs text-muted'>Remaining</dt><dd className={b.remaining < 0 ? 'font-semibold text-danger' : 'text-ink'}>{money(b.remaining, cur)} ({b.consumedPct}% used)</dd></div>}
            </dl>
        </Panel>
        {d.can.costEntry && <Panel title='Record commitment or actual' action={!adding ? <Button variant='secondary' onClick={() => setAdding(true)}><Plus className='h-4 w-4' />Entry</Button> : undefined}>
            {adding && <div className='space-y-2'>
                <div className='grid grid-cols-2 gap-2'>
                    <SelectField id='ce-kind' label='Kind' value={entry.kind} onChange={(ev) => setEntry({ ...entry, kind: ev.target.value })}><option value='commitment'>Commitment (PO)</option><option value='actual'>Actual (invoice, payment)</option></SelectField>
                    <SelectField id='ce-cat' label='Cost category' value={entry.category} onChange={(ev) => setEntry({ ...entry, category: ev.target.value })}>
                        <option value=''>Choose…</option>{usable(L.projectCostCategories).map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}
                    </SelectField>
                    <Field id='ce-amt' label={`Amount (${cur})`} type='number' inputMode='decimal' min={0} value={entry.amount} onChange={(ev) => setEntry({ ...entry, amount: ev.target.value })} />
                    <Field id='ce-date' label='Date' type='date' value={entry.date} onChange={(ev) => setEntry({ ...entry, date: ev.target.value })} />
                </div>
                <Field id='ce-ref' label='Document reference (PO, invoice, payment)' maxLength={60} value={entry.reference} onChange={(ev) => setEntry({ ...entry, reference: ev.target.value })} />
                <Field id='ce-desc' label='Description' maxLength={300} value={entry.description} onChange={(ev) => setEntry({ ...entry, description: ev.target.value })} />
                <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={async () => { if (await run({ entry: { ...entry, amount: Number(entry.amount) } })) { setAdding(false); setEntry({ ...entry, amount: '', reference: '', description: '' }); } }}>Record</Button><Button variant='secondary' onClick={() => setAdding(false)}>Cancel</Button></div>
            </div>}
        </Panel>}
        {error && <Alert tone='error'>{error}</Alert>}
        {entries.length > 0 && <div className='h-[60dvh]'><RichTable id='ast.acquisition.costentries' title='Commitments and actuals' fileName={`MEMS_${p.id}_cost_entries`} columns={cols} rows={entries} rowKey={(r) => r.code}
            mobileRecordFields={['code', 'kind', 'amount', 'reference']} height='h-full'
            onRowClick={d.can.costEntry ? (r) => { if (!r.reverses && !r.reversedBy) { const why = window.prompt(`Reverse ${r.code}? Give the reason (10+ characters).`); if (why) void run({ action: 'reverse', code: r.code, reason: why }); } } : undefined} /></div>}
    </div>;
}
