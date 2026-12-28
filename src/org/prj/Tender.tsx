import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import MultiSelectField from '../../components/MultiSelectField';
import { Badge, Button, TextArea } from '../../admin/kit';
import { Decision, Panel, type DecisionAction } from '../astPlanning/common';
import { moneyShort as money } from './moneyView';
import { PRICES_OPEN, TENDER_STATUSES } from '../../../backend/prjSpec';
import { tenderEvaluation } from '../../../backend/prjModel';
import { labelOf, prjCall, usable, type Detail, type Entry, type Reference } from './types';
import { useProjectHistory } from './ProjectHistory';

// Tenders: package, criteria and committee; bids recorded with a witness and the price sealed; conflict-of-interest
// declarations; independent technical scoring by each committee member; financial opening only after every member has
// scored; combined evaluation; recommendation; award through the chart of authority, which creates the contract.

type Crit = { code: string; weight: number };
const blank = { title: '', scope: '', wbs: '', method: '', form: '', closingDate: '', estimate: '', bidBondPct: '2', techWeightPct: '70', passMarkPct: '70', criteria: [] as Crit[], committee: [] as string[], invited: [] as string[] };

function TenderForm({ refData, d, e, onDone, onCancel }: { refData: Reference; d: Detail; e?: Entry; onDone: (code: string) => void; onCancel: () => void }) {
    const L = refData.lists;
    const [f, setF] = useState(() => e ? { ...blank, ...Object.fromEntries(Object.entries(e.data).map(([k, v]) => [k, typeof v === 'number' ? String(v) : v])) } as typeof blank : blank);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const set = (k: keyof typeof blank, v: unknown) => setF((x) => ({ ...x, [k]: v }));
    const total = f.criteria.reduce((a, c) => a + (Number(c.weight) || 0), 0);
    const save = async () => {
        setError('');
        if (Math.abs(total - 100) > 0.01) return setError('Criteria weights must total 100.');
        if (f.committee.length < 3) return setError('Appoint at least three committee members.');
        setBusy(true);
        try { const r = await prjCall<{ code: string }>('tender', { id: d.project.id, action: 'save', code: e?.code ?? '', tender: { ...f, estimate: Number(f.estimate), bidBondPct: Number(f.bidBondPct), techWeightPct: Number(f.techWeightPct), passMarkPct: Number(f.passMarkPct), criteria: f.criteria.map((c) => ({ code: c.code, weight: Number(c.weight) })) } }); onDone(r.code); }
        catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title={e ? `Edit ${e.code}` : 'New tender package'} note='Two-envelope tender: technical scored by the committee first, prices opened afterwards.'>
            <Field id='tn-title' label='Title' maxLength={120} value={f.title} onChange={(x) => set('title', x.target.value)} />
            <SelectField id='tn-wbs' label='WBS element (sub-project)' value={f.wbs} onChange={(x) => set('wbs', x.target.value)}><option value=''>Choose…</option>{d.project.wbs.map((w) => <option key={w.code} value={w.code}>{w.code} {w.name}</option>)}</SelectField>
            <TextArea id='tn-scope' label='Scope of work' rows={4} maxLength={4000} value={f.scope} onChange={(x) => set('scope', x.target.value)} />
            <SelectField id='tn-method' label='Procurement method' value={f.method} onChange={(x) => set('method', x.target.value)}><option value=''>Choose…</option>{usable(L.prjProcurementMethods).map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField>
            <SelectField id='tn-form' label='Contract form' value={f.form} onChange={(x) => set('form', x.target.value)} hint={L.prjContractForms.find((x) => x.code === f.form)?.description}><option value=''>Choose…</option>{usable(L.prjContractForms).map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField>
            <div className='grid grid-cols-2 gap-2'>
                <Field id='tn-close' label='Closing date' type='date' value={f.closingDate} onChange={(x) => set('closingDate', x.target.value)} />
                <Field id='tn-est' label={`Engineer's estimate (${d.project.currency})`} type='number' inputMode='decimal' value={f.estimate} onChange={(x) => set('estimate', x.target.value)} />
                <Field id='tn-bond' label='Bid security %' type='number' inputMode='decimal' value={f.bidBondPct} onChange={(x) => set('bidBondPct', x.target.value)} />
                <Field id='tn-tw' label='Technical weight %' type='number' inputMode='decimal' value={f.techWeightPct} onChange={(x) => set('techWeightPct', x.target.value)} />
                <Field id='tn-pass' label='Technical pass mark' type='number' inputMode='decimal' value={f.passMarkPct} onChange={(x) => set('passMarkPct', x.target.value)} />
            </div>
        </Panel>
        <Panel title={`Technical criteria · ${total}/100`}>
            {f.criteria.map((c, i) => <div key={i} className='grid grid-cols-[1fr_5rem_auto] items-end gap-2'>
                <SelectField id={`tn-c-${i}`} label='Criterion' value={c.code} onChange={(x) => set('criteria', f.criteria.map((y, j) => (j === i ? { ...y, code: x.target.value } : y)))}><option value=''>Choose…</option>{usable(L.prjTenderCriteria).map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField>
                <Field id={`tn-w-${i}`} label='Weight' type='number' inputMode='decimal' value={String(c.weight)} onChange={(x) => set('criteria', f.criteria.map((y, j) => (j === i ? { ...y, weight: Number(x.target.value) || 0 } : y)))} />
                <button type='button' aria-label='Remove criterion' onClick={() => set('criteria', f.criteria.filter((_, j) => j !== i))} className='flex h-11 w-11 items-center justify-center text-danger'><Trash2 className='h-4 w-4' /></button>
            </div>)}
            <Button variant='secondary' onClick={() => set('criteria', [...f.criteria, { code: '', weight: 0 }])}><Plus className='h-4 w-4' />Criterion</Button>
        </Panel>
        <Panel title='Committee and bidders' note='The person preparing the tender cannot sit on the committee.'>
            <MultiSelectField label='Evaluation committee (3 to 9)' options={refData.users.filter((u) => u.id !== refData.myUid).map((u) => ({ value: u.id, label: u.name, disabled: false }))} value={f.committee} onChange={(v: string[]) => set('committee', v)} />
            <MultiSelectField label='Invited bidders (approved vendors)' options={refData.vendors.map((v) => ({ value: v.id, label: v.name, disabled: false }))} value={f.invited} onChange={(v: string[]) => set('invited', v)} />
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} testOverride={!d.rights.commercial} onClick={save}>Save tender</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}

function TenderDetail({ e, refData, d, reload, onEdit }: { e: Entry; refData: Reference; d: Detail; reload: () => void; onEdit: () => void }) {
    const data = e.data as Record<string, unknown>;
    const bids = (data.bids ?? []) as Array<{ id: string; vendorName: string; receivedAt: string; late: boolean; bidBond: boolean; price: number | null; witness?: string; scores?: Record<string, Record<string, number>> }>;
    const criteria = (data.criteria ?? []) as Crit[];
    const committee = (data.committee ?? []) as string[];
    const decl = (data.declarations ?? {}) as Record<string, { conflict: boolean; text: string; name: string }>;
    const ev = useMemo(() => tenderEvaluation(data), [data]);
    const me = refData.myUid, cur = d.project.currency;
    const onCommittee = committee.includes(me);
    const [bid, setBid] = useState({ vendor: '', receivedAt: new Date().toISOString().slice(0, 10), price: '', bidBond: true, witness: '' });
    const [scores, setScores] = useState<Record<string, Record<string, string>>>({});
    const [rec, setRec] = useState({ bid: '', completion: '' });
    const run = (action: string, extra: Record<string, unknown> = {}) => async (_k: string, body: Record<string, unknown>) => { await prjCall('tender', { id: d.project.id, code: e.code, action, ...body, ...extra }); reload(); };
    const st = TENDER_STATUSES[e.status] ?? [e.status, 'muted'];
    const commercial = d.rights.commercial, test = d.testMode;
    const approvals: DecisionAction[] = e.actions.filter((a) => a.key).map((a) => ({ key: a.key, label: a.label, override: a.override, reason: a.key === 'approve_step' ? 'optional' : 'required', confirm: a.key === 'approve_step' ? 'I reviewed the evaluation report and the budget.' : undefined, variant: a.key === 'reject_approval' ? 'danger' : a.key === 'return_approval' ? 'secondary' : undefined }));
    const priceOpen = PRICES_OPEN.includes(e.status);
    return <div className='space-y-3'>
        <Panel title={`${e.code} · ${String(data.title)}`} note={`${labelOf(refData.lists.prjProcurementMethods, String(data.method))} · ${labelOf(refData.lists.prjContractForms, String(data.form))} · closes ${String(data.closingDate)}`} action={<Badge tone={st[1] as 'brand'}>{st[0]}</Badge>}>
            <p className='whitespace-pre-line text-sm text-ink'>{String(data.scope)}</p>
            <p className='text-xs text-soft'>Estimate {money(Number(data.estimate), cur)} · technical {String(data.techWeightPct)}% / financial {100 - Number(data.techWeightPct)}% · pass mark {String(data.passMarkPct)} · bid security {String(data.bidBondPct)}%</p>
            <p className='text-xs text-soft'>Criteria: {criteria.map((c) => `${labelOf(refData.lists.prjTenderCriteria, c.code)} ${c.weight}`).join(' · ')}</p>
            <p className='text-xs text-soft'>Committee: {committee.map((u) => `${refData.users.find((x) => x.id === u)?.name ?? u}${decl[u] ? (decl[u].conflict ? ' (conflict)' : ' ✓') : ''}`).join(', ')}</p>
            {e.status === 'draft' && (commercial || test) && <div className='flex gap-2'><Button variant='secondary' testOverride={!commercial} onClick={onEdit}>Edit</Button>
                <Decision actions={[{ key: 'issue', label: 'Issue to bidders', confirm: 'The tender documents are complete.', override: !commercial }]} run={run('issue')} /></div>}
        </Panel>
        <Panel title={`Bids (${bids.length})`} note={priceOpen ? 'Prices open.' : 'Prices are sealed until the financial opening.'}>
            <ul className='space-y-1'>{bids.map((b) => <li key={b.id} className={`rounded-lg border p-2 text-xs ${b.late ? 'border-danger' : 'border-line'}`}>
                <b className='text-ink'>{b.id} · {b.vendorName}</b> · received {b.receivedAt}{b.late ? ' · LATE (excluded)' : ''} · bid security {b.bidBond ? 'yes' : 'no'} · price {b.price === null ? 'sealed' : money(b.price, cur)} · scored by {Object.keys(b.scores ?? {}).length}
            </li>)}</ul>
            {['issued', 'closed'].includes(e.status) && (commercial || test) && <div className='space-y-2 rounded-lg border border-line p-2'>
                <SelectField id='bid-v' label='Bidder' value={bid.vendor} onChange={(x) => setBid({ ...bid, vendor: x.target.value })}><option value=''>Choose…</option>{refData.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</SelectField>
                <div className='grid grid-cols-2 gap-2'>
                    <Field id='bid-at' label='Received on' type='date' value={bid.receivedAt} onChange={(x) => setBid({ ...bid, receivedAt: x.target.value })} />
                    <Field id='bid-p' label={`Tender sum (${cur})`} type='number' inputMode='decimal' value={bid.price} onChange={(x) => setBid({ ...bid, price: x.target.value })} />
                </div>
                <Field id='bid-w' label='Witness to the opening' maxLength={80} value={bid.witness} onChange={(x) => setBid({ ...bid, witness: x.target.value })} />
                <label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' checked={bid.bidBond} onChange={(x) => setBid({ ...bid, bidBond: x.target.checked })} />Bid security provided</label>
                <Decision actions={[{ key: 'bid', label: 'Record bid', override: !commercial, valid: () => (!bid.vendor || !bid.price || !bid.witness ? 'Bidder, sum and witness are required.' : '') }]} run={run('bid', { bid: { ...bid, price: Number(bid.price) } })} />
            </div>}
            {e.status === 'issued' && (commercial || test) && <Decision actions={[{ key: 'close', label: 'Close the tender', confirm: 'The closing date has passed and all bids are recorded.', override: !commercial }]} run={run('close')} />}
        </Panel>
        {['closed', 'technical_evaluation'].includes(e.status) && (onCommittee || test) && <Panel title='Committee: technical evaluation' note='Declare any conflict of interest first. Score each criterion 0 to 10 for every bid.'>
            {!decl[me] ? <Decision actions={[{ key: 'none', label: 'Declare: no conflict of interest', confirm: 'I have no interest in any bidder.' }, { key: 'conflict', label: 'Declare a conflict', variant: 'danger', reason: 'required' }]}
                run={async (k, body) => { await prjCall('tender', { id: d.project.id, code: e.code, action: 'declare', conflict: k === 'conflict', ...body }); reload(); }} />
                : decl[me].conflict ? <Alert tone='warn'>You declared a conflict and cannot score.</Alert>
                : <div className='space-y-2'>{bids.filter((b) => !b.late).map((b) => <div key={b.id} className='space-y-1 rounded-lg border border-line p-2'>
                    <p className='text-sm font-semibold text-ink'>{b.id} · {b.vendorName}</p>
                    <div className='grid grid-cols-2 gap-2'>{criteria.map((c) => <Field key={c.code} id={`sc-${b.id}-${c.code}`} label={`${labelOf(refData.lists.prjTenderCriteria, c.code)} (${c.weight})`} type='number' inputMode='decimal'
                        value={scores[b.id]?.[c.code] ?? String(b.scores?.[me]?.[c.code] ?? '')} onChange={(x) => setScores((s) => ({ ...s, [b.id]: { ...s[b.id], [c.code]: x.target.value } }))} />)}</div>
                </div>)}
                    <Decision actions={[{ key: 'score', label: 'Submit my scores', confirm: 'I scored independently on the technical envelope only.', override: !onCommittee }]}
                        run={run('score', { scores: Object.fromEntries(bids.filter((b) => !b.late).map((b) => [b.id, Object.fromEntries(criteria.map((c) => [c.code, Number(scores[b.id]?.[c.code] ?? b.scores?.[me]?.[c.code] ?? NaN)]))])) })} />
                </div>}
        </Panel>}
        {e.status === 'technical_evaluation' && (commercial || test) && !onCommittee && <Decision actions={[{ key: 'open', label: 'Open the financial envelopes', confirm: 'Every committee member without a conflict has scored.', override: !commercial }]} run={run('open_financial')} />}
        {priceOpen && <Panel title='Evaluation' note='Financial score = lowest qualified price / price x 100. Combined = technical weight x technical + financial weight x financial.'>
            <ul className='space-y-1'>{ev.rows.map((r) => <li key={r.id} className={`text-xs ${r.id === String(data.recommended) ? 'font-semibold text-ink' : 'text-soft'}`}>{r.id} · {r.vendorName}: technical {r.tech} {r.qualified ? '(qualified)' : '(not qualified)'} · financial {r.fin} · combined {r.combined} · {r.price !== null ? money(r.price, cur) : ''}</li>)}</ul>
            {e.status === 'financial_opened' && (commercial || test) && <div className='space-y-2'>
                <SelectField id='rec-bid' label='Recommend' value={rec.bid} onChange={(x) => setRec({ ...rec, bid: x.target.value })}><option value=''>Choose…</option>{ev.rows.filter((r) => r.qualified).map((r) => <option key={r.id} value={r.id}>{r.id} · {r.vendorName} ({r.combined})</option>)}</SelectField>
                <Field id='rec-c' label='Time for completion' type='date' value={rec.completion} onChange={(x) => setRec({ ...rec, completion: x.target.value })} />
                <Decision actions={[{ key: 'recommend', label: 'Recommend award', reason: 'optional', override: !commercial, valid: () => (!rec.bid || !rec.completion ? 'Choose the bid and the completion date.' : '') }]} run={run('recommend', rec)} />
            </div>}
            {e.status === 'recommended' && (commercial || test) && <Decision actions={[{ key: 'submit', label: 'Submit award for approval', confirm: 'The evaluation report and recommendation are complete.', override: !commercial }]} run={run('submit_award')} />}
        </Panel>}
        {approvals.length > 0 && <Decision actions={approvals} run={async (k, body) => { await prjCall('entry-act', { id: d.project.id, code: e.code, action: k, ...body }); reload(); }} />}
        {!['awarded', 'cancelled'].includes(e.status) && (d.rights.approve || test) && <Decision actions={[{ key: 'cancel', label: 'Cancel tender', variant: 'danger', reason: 'required', override: !d.rights.approve }]} run={run('cancel')} />}
    </div>;
}

export default function Tenders({ refData, d, reload }: { refData: Reference; d: Detail; reload: () => void }) {
    const [mode, setMode] = useState<{ k: 'list' } | { k: 'new' } | { k: 'view'; code: string } | { k: 'edit'; code: string }>({ k: 'list' });
    const rows = d.entries.filter((e) => e.type === 'tender');
    const selected = mode.k === 'view' || mode.k === 'edit' ? rows.find((e) => e.code === mode.code) : undefined;
    useProjectHistory(selected ? `${d.project.id} · ${selected.code}` : '', selected?.history.slice().reverse(), 2);
    const cols = useMemo<Array<Column<Entry>>>(() => [
        { key: 'code', label: 'Tender', value: (e) => e.code, className: 'font-mono whitespace-nowrap' },
        { key: 'title', label: 'Title', value: (e) => String(e.data.title) },
        { key: 'wbs', label: 'WBS', value: (e) => String(e.data.wbs) },
        { key: 'closing', label: 'Closing', type: 'date', value: (e) => String(e.data.closingDate) },
        { key: 'bids', label: 'Bids', type: 'number', value: (e) => ((e.data.bids ?? []) as unknown[]).length },
        { key: 'status', label: 'Status', value: (e) => TENDER_STATUSES[e.status]?.[0] ?? e.status },
    ], []);
    const back = () => setMode({ k: 'list' });
    if (mode.k === 'new' || mode.k === 'edit') return <TenderForm refData={refData} d={d} e={mode.k === 'edit' ? rows.find((r) => r.code === mode.code) : undefined} onCancel={back} onDone={(code) => { reload(); setMode({ k: 'view', code }); }} />;
    if (mode.k === 'view') { const e = rows.find((r) => r.code === mode.code); return <div className='space-y-3'>{e && <TenderDetail e={e} refData={refData} d={d} reload={reload} onEdit={() => setMode({ k: 'edit', code: e.code })} />}<Button variant='secondary' onClick={back}>Back to tenders</Button></div>; }
    const live = ['active', 'gate_review', 'on_hold'].includes(d.project.status);
    return <div className='h-[72dvh]'><RichTable id='prj.tenders' title='Tenders' fileName={`MEMS_${d.project.id}_tenders`} columns={cols} rows={rows} rowKey={(e) => e.code} height='h-full' mobileRecordFields={['code', 'title', 'status']} empty='No tenders yet.'
        onRowClick={(e) => setMode({ k: 'view', code: e.code })} actions={false as boolean && live && (d.rights.commercial || d.testMode) ? <Button testOverride={!d.rights.commercial} onClick={() => setMode({ k: 'new' })}><Plus className='h-4 w-4' />New tender</Button> : null} /></div>;
}
