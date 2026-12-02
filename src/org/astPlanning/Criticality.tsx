import { useEffect, useMemo, useRef, useState } from 'react';
import { callBackend } from '../../lib/backend';
import { Alert } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import { Button, Spinner, TextArea, useLoad } from '../../admin/kit';
import { ClassChip, CLASS_TEXT, Decision, History, Panel, StatusBadge, fmtDate, type CritFactor, type HistoryRow, type Overview, type Settings } from './common';

// Asset criticality analysis: every consequence, likelihood, mitigation and detectability aspect rated 1–5 against
// written descriptors, scored live on a 5 × 5 risk matrix, then reviewed and approved by someone else.

interface Row { tag: string; name: string; className: string; group: string; location: string; lifecycle: string; status: string; cls: string; risk: number | null; rpn: number | null; index: number | null; reviewDue: string; overdue: boolean; draftCls: string }
interface Result { consequence: number; likelihood: number; detection: number; risk: number; rpn: number; index: number; cls: string; matrixClass: string; override: string; drivers: string[]; swing: string[]; consequenceWeighted: number; strategy: string; strategyNote: string; reviewMonths: number }
interface Detail {
    asset: { tag: string; name: string; className: string; location: string; nodeId: string };
    assessment: null | { status: string; ratings: Record<string, number>; notes: Record<string, string>; result: Result; assessedByName: string; submittedAt: string; returnReason: string; approved: { result?: Result; approvedAt?: string; approvedByName?: string; reviewDue?: string }; history: HistoryRow[] };
    settings: Settings;
    can: { edit: boolean; approve: boolean; withdraw: boolean };
}

export function CriticalityList({ onOpen }: { onOpen: (tag: string) => void }) {
    const { data, error, loading } = useLoad(() => callBackend<{ rows: Row[] }>('/api/org/ast/planning/criticality/list'), []);
    const columns = useMemo<Array<Column<Row>>>(() => [
        { key: 'tag', label: 'Asset tag', value: (r) => r.tag, className: 'font-mono whitespace-nowrap' },
        { key: 'name', label: 'Asset', value: (r) => r.name },
        { key: 'cls', label: 'Criticality', value: (r) => r.cls, render: (r) => <ClassChip cls={r.cls} /> },
        { key: 'risk', label: 'Risk (C×L)', type: 'number', value: (r) => r.risk },
        { key: 'rpn', label: 'RPN (C×L×D)', type: 'number', value: (r) => r.rpn },
        { key: 'index', label: 'Index (0–100)', type: 'number', value: (r) => r.index, hidden: true },
        { key: 'status', label: 'Assessment', value: (r) => r.status, render: (r) => <StatusBadge status={r.status} /> },
        { key: 'reviewDue', label: 'Review due', type: 'date', value: (r) => r.reviewDue, render: (r) => <span className={r.overdue ? 'font-semibold text-danger' : ''}>{r.reviewDue}{r.overdue ? ' · overdue' : ''}</span> },
        { key: 'group', label: 'Broad category', value: (r) => r.group },
        { key: 'className', label: 'Asset class', value: (r) => r.className, hidden: true },
        { key: 'location', label: 'Location', value: (r) => r.location, hidden: true },
        { key: 'lifecycle', label: 'Lifecycle status', value: (r) => r.lifecycle, hidden: true },
        { key: 'draftCls', label: 'Draft class', value: (r) => r.draftCls, hidden: true },
    ], []);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load.'}</Alert>;
    return <RichTable id='ast.planning.criticality' title='Asset criticality' fileName='MEMS_asset_criticality' columns={columns} rows={data.rows} rowKey={(r) => r.tag}
        onRowClick={(r) => onOpen(r.tag)} mobileRecordFields={['tag', 'name', 'cls', 'status', 'reviewDue']} empty='No approved assets in your scope.' height='h-full' />;
}

function Matrix({ c, l, settings }: { c: number; l: number; settings: Settings }) {
    const t = settings.thresholds;
    const cls = (r: number) => (r >= t.A ? 'A' : r >= t.B ? 'B' : r >= t.C ? 'C' : 'D');
    const tone: Record<string, string> = { A: 'bg-danger/80', B: 'bg-amber-500/70', C: 'bg-sky-600/50', D: 'bg-slate-400/40' };
    return <figure aria-label={`Risk matrix: consequence ${c}, likelihood ${l}`}>
        <div className='grid grid-cols-[auto_repeat(5,minmax(0,1fr))] gap-0.5 text-[11px]'>
            {[5, 4, 3, 2, 1].map((li) => <div key={li} className='contents'>
                <div className='flex items-center pr-1 text-muted'>L{li}</div>
                {[1, 2, 3, 4, 5].map((ci) => <div key={ci} className={`flex h-7 items-center justify-center rounded text-ink ${tone[cls(ci * li)]} ${ci === c && li === l ? 'ring-2 ring-ink font-bold' : ''}`}>{ci === c && li === l ? '●' : cls(ci * li)}</div>)}
            </div>)}
            <div />
            {[1, 2, 3, 4, 5].map((ci) => <div key={ci} className='text-center text-muted'>C{ci}</div>)}
        </div>
        <figcaption className='mt-1 text-xs text-muted'>Consequence (C) across, likelihood (L) up. ● marks this asset.</figcaption>
    </figure>;
}

export function CriticalityAssessment({ tag, overview, onClose }: { tag: string; overview: Overview; onClose: () => void }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<Detail>('/api/org/ast/planning/criticality/get', { tag }), [tag]);
    const factors = overview.reference.factors;
    const [ratings, setRatings] = useState<Record<string, number>>({});
    const [notes, setNotes] = useState<Record<string, string>>({});
    const [result, setResult] = useState<Result | null>(null);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
    const timer = useRef<number | undefined>(undefined);

    useEffect(() => {
        if (!data) return;
        const base = Object.fromEntries(factors.map((f) => [f.code, data.assessment?.ratings[f.code] ?? (f.kind === 'mitigation' ? 5 : f.kind === 'detection' ? 3 : 1)]));
        setRatings(base); setNotes(data.assessment?.notes ?? {}); setResult(data.assessment?.result ?? null);
    }, [data, factors]);
    useEffect(() => {
        if (!Object.keys(ratings).length) return;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => { callBackend<{ result: Result }>('/api/org/ast/planning/criticality/score', { ratings }).then((r) => setResult(r.result)).catch(() => undefined); }, 250);
        return () => window.clearTimeout(timer.current);
    }, [ratings]);

    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the assessment.'}</Alert>;
    const a = data.assessment;
    const editable = data.can.edit;
    const groups = [...new Set(factors.map((f) => f.group))];
    const missing = factors.filter((f) => (f.kind === 'consequence' || f.kind === 'likelihood') && (ratings[f.code] ?? 1) >= 4 && (notes[f.code] ?? '').trim().length < 10);
    const save = async () => {
        setMsg(null);
        if (missing.length) return setMsg({ tone: 'error', text: `Give the evidence for: ${missing.map((f) => f.name).join(', ')}.` });
        setBusy(true);
        try { await callBackend('/api/org/ast/planning/criticality/save', { tag, ratings, notes }); setMsg({ tone: 'success', text: 'Draft saved.' }); reload(); }
        catch (err) { setMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Could not save.' }); } finally { setBusy(false); }
    };
    const run = async (action: string, body: Record<string, unknown>) => { await callBackend('/api/org/ast/planning/criticality/action', { tag, action, ...body }); reload(); };
    const s = a?.status ?? 'not_assessed';
    const actions = [
        ...(editable && ['draft', 'returned'].includes(s) ? [{ key: 'submit', label: 'Submit for review', confirm: 'The ratings reflect the asset\'s real consequence of failure and condition, with evidence.' }] : []),
        ...(data.can.withdraw ? [{ key: 'withdraw', label: 'Withdraw', variant: 'secondary' as const }] : []),
        ...(data.can.approve ? [
            { key: 'approve', label: 'Approve assessment', reason: 'optional' as const, confirm: 'I have checked the ratings and their evidence. I did not prepare this assessment.' },
            { key: 'return', label: 'Return for re-rating', variant: 'danger' as const, reason: 'required' as const },
        ] : []),
    ];

    return <div className='space-y-3'>
        <Panel title={`${data.asset.tag} · ${data.asset.name}`} note={`${data.asset.className} · ${data.asset.location}`} action={<StatusBadge status={s} />}>
            {a?.approved?.approvedAt && <p className='text-sm text-ink'>Approved: <ClassChip cls={a.approved.result?.cls ?? ''} /> {CLASS_TEXT[a.approved.result?.cls ?? '']} · risk {a.approved.result?.risk} · by {a.approved.approvedByName} on {fmtDate(a.approved.approvedAt)} · review due {a.approved.reviewDue}</p>}
            {s === 'returned' && a?.returnReason && <Alert tone='warn'>Returned: {a.returnReason}</Alert>}
            {s === 'pending_review' && <p className='text-sm text-soft'>Submitted by {a?.assessedByName} on {fmtDate(a?.submittedAt ?? '')}. Another person must review it.</p>}
        </Panel>

        {result && <Panel title='Score' note='Worst consequence × weighted likelihood on the organization matrix; detectability ranks within the class.'>
            <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                <div className='space-y-1 text-sm text-ink'>
                    <p className='flex items-center gap-2 text-base font-bold'><ClassChip cls={result.cls} /> {CLASS_TEXT[result.cls]}</p>
                    <p>Consequence <b>{result.consequence}</b> · Likelihood <b>{result.likelihood}</b></p>
                    <p>Risk <b>{result.risk}</b>/25 · RPN <b>{result.rpn}</b>/125 · Index <b>{result.index}</b></p>
                    <p className='text-xs text-soft'>Driven by: {result.drivers.join(', ')}</p>
                    {result.override && <p className='text-xs font-semibold text-danger'>{result.override}</p>}
                    {result.swing.length > 0 && <p className='text-xs text-soft'>Borderline: one step on {result.swing.slice(0, 4).join(', ')}{result.swing.length > 4 ? ` and ${result.swing.length - 4} more` : ''} would change the class.</p>}
                </div>
                <Matrix c={result.consequence} l={result.likelihood} settings={data.settings} />
            </div>
            <p className='text-sm text-ink'><b>Recommended care:</b> {overview.reference.strategies.find((x) => x.code === result.strategy)?.label}. {result.strategyNote} Review every {result.reviewMonths} months.</p>
        </Panel>}

        {groups.map((g) => <Panel key={g} title={g}>
            {factors.filter((f) => f.group === g).map((f) => <FactorInput key={f.code} f={f} value={ratings[f.code] ?? 1} note={notes[f.code] ?? ''} disabled={!editable}
                onValue={(v) => setRatings((r) => ({ ...r, [f.code]: v }))} onNote={(v) => setNotes((n) => ({ ...n, [f.code]: v }))} />)}
        </Panel>)}

        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        {editable && <Button className='w-full' busy={busy} onClick={save}>Save draft</Button>}
        <Decision actions={actions} run={run} />
        <History rows={a?.history ?? []} />
        <Button variant='secondary' onClick={onClose}>Back to the list</Button>
    </div>;
}

function FactorInput({ f, value, note, disabled, onValue, onNote }: { f: CritFactor; value: number; note: string; disabled: boolean; onValue: (v: number) => void; onNote: (v: string) => void }) {
    const needsNote = (f.kind === 'consequence' || f.kind === 'likelihood') && value >= 4;
    return <fieldset className='space-y-2 border-t border-line pt-2 first:border-0 first:pt-0'>
        <legend className='text-sm font-semibold text-ink'>{f.name}{f.hse ? ' · HSE' : ''}</legend>
        <p className='text-xs text-soft'>{f.question}</p>
        <div role='radiogroup' aria-label={f.name} className='grid grid-cols-5 gap-1'>
            {[1, 2, 3, 4, 5].map((v) => <button key={v} type='button' role='radio' aria-checked={value === v} disabled={disabled} onClick={() => onValue(v)} title={f.levels[v - 1]}
                className={`h-11 rounded-lg border text-sm font-semibold ${value === v ? 'border-brand bg-brand text-onbrand' : 'border-line text-ink'} disabled:opacity-60`}>{v}</button>)}
        </div>
        <p className='text-xs text-ink'>{value}: {f.levels[value - 1]}</p>
        {(needsNote || note) && <TextArea id={'crit-note-' + f.code} label={needsNote ? 'Evidence (required for 4 or 5)' : 'Evidence (optional)'} rows={2} maxLength={400} value={note} disabled={disabled} onChange={(e) => onNote(e.target.value)}
            error={needsNote && note.trim().length < 10 ? 'At least 10 characters.' : undefined} />}
    </fieldset>;
}
