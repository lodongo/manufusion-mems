import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import { Button, TextArea } from '../../admin/kit';
import { Decision, Panel, fmtDate, money } from '../astPlanning/common';
import { BenefitsEditor, benefitProblems, fromDraft, toDraft, type BenefitDraft } from './Pickers';
import { BENEFIT, labelOf, projectCall, usable, type CostEntry, type CostLine, type Detail, type Raid, type Reference } from './types';

// Project management tabs: benefits register, cost and earned value, resources, RAID log and status reports.

const colorOf = (ref: Reference, code: string) => ref.lists.projectRag.find((x) => x.code === code)?.color || ref.lists.projectSeverity.find((x) => x.code === code)?.color || '#64748B';
export const Rag = ({ refData, code }: { refData: Reference; code: string }) => code ? <span className='inline-flex items-center gap-1 text-xs text-ink'><span aria-hidden className='h-2.5 w-2.5 rounded-full' style={{ background: colorOf(refData, code) }} />{labelOf(refData.lists.projectRag, code)}</span> : <span className='text-xs text-muted'>—</span>;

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

// ----- Cost and earned value -----

export function CostTab({ d, refData, reload }: { d: Detail; refData: Reference; reload: () => void }) {
    const p = d.project, b = d.budget, e = d.evm, cur = p.currency || refData.currency, L = refData.lists;
    const [plan, setPlan] = useState<CostLine[]>(p.costPlan ?? []);
    const [editPlan, setEditPlan] = useState(false);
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
    const run = async (path: string, body: Record<string, unknown>) => {
        setError(''); setBusy(true);
        try { await projectCall(path, { id: p.id, ...body }); reload(); return true; }
        catch (err) { setError(err instanceof Error ? err.message : 'Failed.'); return false; } finally { setBusy(false); }
    };
    const planTotal = plan.reduce((a, x) => a + (Number(x.amount) || 0), 0);
    const ind = (v: number | null) => (v === null ? '—' : v.toFixed(2));
    const tone = (v: number | null) => (v === null ? 'text-ink' : v >= 1 ? 'text-ink' : v >= 0.9 ? 'text-warn' : 'text-danger');
    return <div className='space-y-3'>
        <Panel title='Budget' note='Committed and actual come from finance entries below (and later from purchase orders and invoices).'>
            <dl className='grid grid-cols-2 gap-2 text-sm'>
                <div><dt className='text-xs text-muted'>Rough (idea)</dt><dd className='text-ink'>{money(b.rough, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Technical + contingency</dt><dd className='text-ink'>{money(b.technical, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Approved budget</dt><dd className='font-semibold text-ink'>{money(b.approved, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Cost plan</dt><dd className='text-ink'>{money(b.plan, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Committed</dt><dd className='text-ink'>{money(b.committed, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Actual</dt><dd className='text-ink'>{money(b.actual, cur)}</dd></div>
                {b.approved > 0 && <div className='col-span-2'><dt className='text-xs text-muted'>Remaining</dt><dd className={b.remaining < 0 ? 'font-semibold text-danger' : 'text-ink'}>{money(b.remaining, cur)} ({b.consumedPct}% used)</dd></div>}
            </dl>
        </Panel>
        {e && <Panel title='Earned value' note={e.baselined ? 'Against the active baseline.' : 'No baseline yet: measured against the current plan. Set a baseline in Schedule.'}>
            <dl className='grid grid-cols-3 gap-2 text-sm'>
                <div><dt className='text-xs text-muted'>% complete</dt><dd className='font-semibold text-ink'>{e.percentComplete}%</dd></div>
                <div><dt className='text-xs text-muted'>SPI (schedule)</dt><dd className={`font-semibold ${tone(e.spi)}`}>{ind(e.spi)}</dd></div>
                <div><dt className='text-xs text-muted'>CPI (cost)</dt><dd className={`font-semibold ${tone(e.cpi)}`}>{ind(e.cpi)}</dd></div>
                <div><dt className='text-xs text-muted'>Planned value</dt><dd className='text-ink'>{money(e.pv, cur, true)}</dd></div>
                <div><dt className='text-xs text-muted'>Earned value</dt><dd className='text-ink'>{money(e.ev, cur, true)}</dd></div>
                <div><dt className='text-xs text-muted'>Actual cost</dt><dd className='text-ink'>{money(e.ac, cur, true)}</dd></div>
                <div><dt className='text-xs text-muted'>Budget at completion</dt><dd className='text-ink'>{money(e.bac, cur, true)}</dd></div>
                <div><dt className='text-xs text-muted'>Estimate at completion</dt><dd className='text-ink'>{money(e.eac, cur, true)}</dd></div>
                <div><dt className='text-xs text-muted'>Variance at completion</dt><dd className={e.vac < 0 ? 'text-danger' : 'text-ink'}>{money(e.vac, cur, true)}</dd></div>
            </dl>
            <p className='text-xs text-muted'>SPI or CPI below 1 means behind schedule or over cost; at or above 1 is on or better than plan.</p>
        </Panel>}
        <Panel title='Cost plan by category' action={d.can.editPlan && !editPlan ? <Button variant='secondary' onClick={() => { setPlan(p.costPlan ?? []); setEditPlan(true); }}>Edit</Button> : undefined}>
            {!editPlan ? <ul className='space-y-1 text-sm'>{(p.costPlan ?? []).map((l) => { const act = b.byCategory[l.category]; return <li key={l.category} className='flex justify-between gap-2 text-ink'>
                <span className='min-w-0'>{labelOf(L.projectCostCategories, l.category)}<span className='block text-xs text-muted'>committed {money(act?.committed ?? 0, cur)} · actual {money(act?.actual ?? 0, cur)}</span></span><span className='tabular-nums'>{money(l.amount, cur)}</span></li>; })}
                {!(p.costPlan ?? []).length && <li className='text-muted'>No cost plan yet.</li>}</ul>
                : <div className='space-y-2'>
                    {plan.map((l, i) => <div key={i} className='grid grid-cols-[1fr_8rem] gap-2'>
                        <SelectField id={`cp-c-${i}`} label='Category' value={l.category} onChange={(ev) => setPlan(plan.map((x, j) => (j === i ? { ...x, category: ev.target.value } : x)))}>
                            <option value=''>Choose…</option>{usable(L.projectCostCategories).map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}
                        </SelectField>
                        <Field id={`cp-a-${i}`} label='Amount' type='number' inputMode='decimal' min={0} value={String(l.amount)} onChange={(ev) => setPlan(plan.map((x, j) => (j === i ? { ...x, amount: Number(ev.target.value) || 0 } : x)))} />
                    </div>)}
                    <Button variant='secondary' onClick={() => setPlan([...plan, { category: '', amount: 0, note: '' }])}><Plus className='h-4 w-4' />Line</Button>
                    <p className={`text-sm ${b.approved > 0 && planTotal > b.approved ? 'text-danger' : 'text-ink'}`}>Total {money(planTotal, cur)}{b.approved > 0 ? ` of ${money(b.approved, cur)} approved` : ''}</p>
                    <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={async () => { if (plan.some((x) => !x.category)) return setError('Choose a category on every line.'); if (await run('save-costplan', { plan })) setEditPlan(false); }}>Save cost plan</Button><Button variant='secondary' onClick={() => setEditPlan(false)}>Cancel</Button></div>
                </div>}
        </Panel>
        {d.can.costEntry && <Panel title='Record commitment or actual' action={!adding ? <Button variant='secondary' onClick={() => setAdding(true)}><Plus className='h-4 w-4' />Entry</Button> : undefined}>
            {adding && <div className='space-y-2'>
                <div className='grid grid-cols-2 gap-2'>
                    <SelectField id='ce-kind' label='Kind' value={entry.kind} onChange={(ev) => setEntry({ ...entry, kind: ev.target.value })}><option value='commitment'>Commitment (PO, contract)</option><option value='actual'>Actual (invoice, payment)</option></SelectField>
                    <SelectField id='ce-cat' label='Cost category' value={entry.category} onChange={(ev) => setEntry({ ...entry, category: ev.target.value })}>
                        <option value=''>Choose…</option>{usable(L.projectCostCategories).map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}
                    </SelectField>
                    <Field id='ce-amt' label={`Amount (${cur})`} type='number' inputMode='decimal' min={0} value={entry.amount} onChange={(ev) => setEntry({ ...entry, amount: ev.target.value })} />
                    <Field id='ce-date' label='Date' type='date' value={entry.date} onChange={(ev) => setEntry({ ...entry, date: ev.target.value })} />
                </div>
                <Field id='ce-ref' label='Document reference' maxLength={60} value={entry.reference} onChange={(ev) => setEntry({ ...entry, reference: ev.target.value })} />
                <Field id='ce-desc' label='Description' maxLength={300} value={entry.description} onChange={(ev) => setEntry({ ...entry, description: ev.target.value })} />
                <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={async () => { if (await run('cost-entry', { entry: { ...entry, amount: Number(entry.amount) } })) { setAdding(false); setEntry({ ...entry, amount: '', reference: '', description: '' }); } }}>Record</Button><Button variant='secondary' onClick={() => setAdding(false)}>Cancel</Button></div>
            </div>}
        </Panel>}
        {error && <Alert tone='error'>{error}</Alert>}
        {entries.length > 0 && <div className='h-[60dvh]'><RichTable id='ast.project.costentries' title='Commitments and actuals' fileName={`MEMS_${p.id}_cost_entries`} columns={cols} rows={entries} rowKey={(r) => r.code}
            mobileRecordFields={['code', 'kind', 'amount', 'reference']} height='h-full'
            onRowClick={d.can.costEntry ? (r) => { if (!r.reverses && !r.reversedBy) { const why = window.prompt(`Reverse ${r.code}? Give the reason (10+ characters).`); if (why) void run('cost-entry', { action: 'reverse', code: r.code, reason: why }); } } : undefined} /></div>}
    </div>;
}

// ----- Resources -----

export function ResourcesTab({ d, refData }: { d: Detail; refData: Reference }) {
    if (!d.resources.length) return <Panel title='Resources' note='Assign resources to tasks in the schedule to see their weekly load here.' />;
    return <div className='space-y-3'>{d.resources.map((r) => {
        const max = Math.max(40, ...r.weeks.map((w) => w.hours));
        return <Panel key={r.type + r.name} title={r.name} note={`${labelOf(refData.lists.projectResourceTypes, r.type)} · ${r.total} h in total · peak ${r.peak} h/week${r.overWeeks ? ` · over capacity in ${r.overWeeks} week${r.overWeeks === 1 ? '' : 's'}` : ''}`}>
            <div className='overflow-x-auto overscroll-x-contain' role='img' aria-label={`Weekly load of ${r.name}`}>
                <div className='flex min-w-max items-end gap-1 pb-1' style={{ height: 96 }}>
                    {r.weeks.map((w) => <div key={w.week} className='flex w-7 flex-col items-center justify-end' title={`Week of ${w.week}: ${w.hours} h`}>
                        <div className={`w-5 rounded-t-sm ${w.over ? 'bg-danger' : 'bg-brand'}`} style={{ height: Math.max(2, (w.hours / max) * 72) }} />
                        <span className='mt-0.5 text-[9px] text-muted'>{w.week.slice(5)}</span>
                    </div>)}
                </div>
            </div>
            <p className='text-[11px] text-muted'>Red weeks exceed 40 hours.</p>
        </Panel>;
    })}</div>;
}

// ----- RAID log -----

const blankRaid = { type: '', title: '', description: '', severity: '', owner: '', dueDate: '', mitigation: '' };
export function RaidTab({ d, refData, reload }: { d: Detail; refData: Reference; reload: () => void }) {
    const p = d.project, L = refData.lists;
    const [form, setForm] = useState<typeof blankRaid & { code?: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const cols = useMemo<Array<Column<Raid>>>(() => [
        { key: 'code', label: 'Entry', value: (r) => r.code, className: 'font-mono whitespace-nowrap' },
        { key: 'type', label: 'Type', value: (r) => labelOf(L.projectRaidTypes, r.type) },
        { key: 'title', label: 'Title', value: (r) => r.title },
        { key: 'severity', label: 'Severity', value: (r) => labelOf(L.projectSeverity, r.severity), render: (r) => <span className='inline-flex items-center gap-1'><span aria-hidden className='h-2.5 w-2.5 rounded-full' style={{ background: colorOf(refData, r.severity) }} />{labelOf(L.projectSeverity, r.severity)}</span> },
        { key: 'status', label: 'Status', value: (r) => (r.status === 'open' ? 'Open' : 'Closed') },
        { key: 'owner', label: 'Owner', value: (r) => r.owner },
        { key: 'due', label: 'Due', type: 'date', value: (r) => r.dueDate },
        { key: 'mitigation', label: 'Response', value: (r) => r.mitigation, hidden: true },
        { key: 'closed', label: 'Resolution', value: (r) => r.closedNote, hidden: true },
        { key: 'by', label: 'Raised by', value: (r) => r.byName, hidden: true },
    ], [L, refData]);
    const save = async () => {
        if (!form) return;
        setError(''); setBusy(true);
        try { await projectCall('save-raid', { id: p.id, code: form.code ?? '', entry: form }); setForm(null); reload(); }
        catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    if (form) return <div className='space-y-3'>
        <Panel title={form.code ? `Edit ${form.code}` : 'New RAID entry'}>
            <div className='grid grid-cols-2 gap-2'>
                <SelectField id='raid-type' label='Type' value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}><option value=''>Choose…</option>{usable(L.projectRaidTypes).map((x) => <option key={x.code} value={x.code}>{x.code} · {x.label}</option>)}</SelectField>
                <SelectField id='raid-sev' label='Severity' value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}><option value=''>Choose…</option>{usable(L.projectSeverity).map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField>
            </div>
            <Field id='raid-title' label='Title' maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <TextArea id='raid-desc' label='Description' rows={3} maxLength={1000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <div className='grid grid-cols-2 gap-2'>
                <Field id='raid-owner' label='Owner' maxLength={80} value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} />
                <Field id='raid-due' label='Due date' type='date' value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
            </div>
            <TextArea id='raid-mit' label='Response or mitigation' rows={3} maxLength={1000} value={form.mitigation} onChange={(e) => setForm({ ...form, mitigation: e.target.value })} />
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={save}>Save entry</Button><Button variant='secondary' onClick={() => setForm(null)}>Cancel</Button></div>
    </div>;
    const raid = p.raid ?? [];
    const open = raid.filter((r) => r.status === 'open');
    return <div className='flex h-[70dvh] flex-col gap-2'>
        <div className='flex shrink-0 items-center justify-between gap-2 text-sm text-ink'>
            <span>{open.length} open · {raid.length - open.length} closed</span>
            {d.can.editPlan && <Button variant='secondary' onClick={() => setForm({ ...blankRaid })}><Plus className='h-4 w-4' />Entry</Button>}
        </div>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='min-h-0 flex-1'><RichTable id='ast.project.raid' title='RAID log' fileName={`MEMS_${p.id}_raid`} columns={cols} rows={raid} rowKey={(r) => r.code} height='h-full'
            mobileRecordFields={['code', 'type', 'title', 'severity', 'status']} empty='No entries yet.'
            onRowClick={d.can.editPlan ? (r) => { if (r.status !== 'open') return; const choice = window.prompt(`${r.code}: type EDIT to change it, or the resolution (10+ characters) to close it.`); if (!choice) return; if (choice.trim().toUpperCase() === 'EDIT') setForm({ code: r.code, type: r.type, title: r.title, description: r.description, severity: r.severity, owner: r.owner, dueDate: r.dueDate, mitigation: r.mitigation }); else void projectCall('save-raid', { id: p.id, code: r.code, action: 'close', reason: choice }).then(reload).catch((err) => setError(err instanceof Error ? err.message : 'Could not close.')); } : undefined} /></div>
    </div>;
}

// ----- Status reports -----

export function StatusTab({ d, refData, reload }: { d: Detail; refData: Reference; reload: () => void }) {
    const p = d.project, L = refData.lists;
    const dims = usable(L.projectStatusDimensions), rag = usable(L.projectRag);
    const [form, setForm] = useState<{ overall: string; dimensions: Record<string, string>; summary: string; achievements: string; nextSteps: string; escalations: string } | null>(null);
    const reports = [...(p.statusReports ?? [])].reverse();
    if (form) return <div className='space-y-3'>
        <Panel title='New status report' note='Published reports cannot be changed; publish a new one instead.'>
            <SelectField id='sr-overall' label='Overall health' value={form.overall} onChange={(e) => setForm({ ...form, overall: e.target.value })}><option value=''>Choose…</option>{rag.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField>
            <div className='grid grid-cols-2 gap-2'>{dims.map((x) => <SelectField key={x.code} id={`sr-${x.code}`} label={x.label} value={form.dimensions[x.code] ?? ''} onChange={(e) => setForm({ ...form, dimensions: { ...form.dimensions, [x.code]: e.target.value } })}>
                <option value=''>Choose…</option>{rag.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}</SelectField>)}</div>
            <TextArea id='sr-sum' label='Summary' rows={3} maxLength={2000} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} />
            <TextArea id='sr-ach' label='Achieved since the last report' rows={3} maxLength={2000} value={form.achievements} onChange={(e) => setForm({ ...form, achievements: e.target.value })} />
            <TextArea id='sr-next' label='Next steps' rows={3} maxLength={2000} value={form.nextSteps} onChange={(e) => setForm({ ...form, nextSteps: e.target.value })} />
            <TextArea id='sr-esc' label='Escalations and help needed (required for any red)' rows={2} maxLength={2000} value={form.escalations} onChange={(e) => setForm({ ...form, escalations: e.target.value })} />
        </Panel>
        <Decision actions={[{ key: 'publish', label: 'Publish status report', confirm: 'This is a true picture of the project today.' }]} run={async (_k, body) => { await projectCall('status-report', { id: p.id, report: form, ...body }); setForm(null); reload(); }} />
        <Button variant='secondary' onClick={() => setForm(null)}>Cancel</Button>
    </div>;
    return <div className='space-y-3'>
        {d.can.editPlan && <Button onClick={() => setForm({ overall: '', dimensions: {}, summary: '', achievements: '', nextSteps: '', escalations: '' })}><Plus className='h-4 w-4' />Publish status report</Button>}
        {!reports.length && <Panel title='No status reports yet' note='Project managers publish a regular RAG report: overall health, each dimension, achievements, next steps and escalations.' />}
        {reports.map((r) => <Panel key={r.code} title={`${r.code} · ${r.date}`} note={`by ${r.byName}`} action={<Rag refData={refData} code={r.overall} />}>
            <div className='flex flex-wrap gap-x-3 gap-y-1'>{dims.map((x) => <span key={x.code} className='text-xs text-soft'>{x.label}: <Rag refData={refData} code={r.dimensions[x.code]} /></span>)}</div>
            <p className='whitespace-pre-line text-sm text-ink'>{r.summary}</p>
            {r.achievements && <p className='whitespace-pre-line text-xs text-soft'><b>Achieved:</b> {r.achievements}</p>}
            {r.nextSteps && <p className='whitespace-pre-line text-xs text-soft'><b>Next:</b> {r.nextSteps}</p>}
            {r.escalations && <p className='whitespace-pre-line text-xs text-danger'><b>Escalation:</b> {r.escalations}</p>}
        </Panel>)}
    </div>;
}
