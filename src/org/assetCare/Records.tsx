import { useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, Circle, Plus } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import MultiSelectField from '../../components/MultiSelectField';
import RichTable, { type Column } from '../../components/RichTable';
import { Badge, Button, TextArea } from '../../admin/kit';
import { Decision, Panel, fmtDate, money, type DecisionAction } from '../astPlanning/common';
import { COA_ACTIONS, SPEC, type CarePerm, type FieldSpec, type RecordSpec } from '../../../backend/astCareSpec';
import { careCall, labelOf, type CareReference, type CareView, type RecordView } from './types';

// One pattern for every record kept on an asset: a rich table, a form generated from the shared specification (the
// server checks it again), and the record detail with its chart-of-authority route, history and the actions this person
// may take. Test-mode actions have a blue border.

const TONE = { brand: 'brand', warn: 'warn', danger: 'danger', muted: 'muted' } as const;
export function RecordStatus({ spec, status }: { spec?: RecordSpec; status: string }) {
    const s = spec?.statuses[status] ?? [status, 'muted'];
    return <Badge tone={TONE[s[1]]}>{s[0]}</Badge>;
}
export const holdsPerm = (v: CareView, perm: CarePerm, r?: RecordView) => (perm === 'custodian' ? !!r && String(r.data.custodian) === v.myUid : v.rights[perm]);
const NUMERIC = ['money', 'num', 'pct'];

export function showValue(f: FieldSpec | undefined, value: unknown, ref: CareReference, cur: string): string {
    if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) return '';
    if (!f) return typeof value === 'number' ? value.toLocaleString() : String(value);
    switch (f.kind) {
        case 'money': return money(Number(value), cur);
        case 'pct': return `${value}%`;
        case 'bool': return value ? 'Yes' : 'No';
        case 'list': return labelOf(ref.lists[f.list!], String(value));
        case 'multi': return (value as string[]).map((c) => labelOf(ref.lists[f.list!], c)).join(', ');
        case 'choice': return f.choices?.find(([k]) => k === value)?.[1] ?? String(value);
        case 'user': return ref.users.find((u) => u.id === value)?.name ?? String(value);
        default: return String(value);
    }
}

export function FieldInput({ f, value, onChange, refData, id }: { f: FieldSpec; value: unknown; onChange: (v: unknown) => void; refData: CareReference; id: string }) {
    const label = `${f.label}${f.required ? '' : ' (optional)'}`;
    const v = value === undefined || value === null ? '' : String(value);
    const select = (opts: Array<[string, string]>) => <SelectField id={id} label={label} value={v} hint={f.hint} onChange={(e) => onChange(e.target.value)}><option value=''>Choose…</option>{opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>;
    switch (f.kind) {
        case 'long': return <TextArea id={id} label={label} rows={3} maxLength={f.max ?? 4000} value={v} hint={f.hint} onChange={(e) => onChange(e.target.value)} />;
        case 'money': case 'num': case 'pct': return <Field id={id} label={`${label}${f.kind === 'pct' ? ' %' : ''}`} type='number' inputMode='decimal' value={v} hint={f.hint} onChange={(e) => onChange(e.target.value)} />;
        case 'date': return <Field id={id} label={label} type='date' value={v} hint={f.hint} onChange={(e) => onChange(e.target.value)} />;
        case 'bool': return <label className='flex min-h-11 items-start gap-2 py-1 text-sm text-ink'><input type='checkbox' className='mt-1' checked={value === true} onChange={(e) => onChange(e.target.checked)} />{f.label}{f.mustBeTrue ? ' *' : ''}</label>;
        case 'choice': return select(f.choices ?? []);
        case 'list': return select((refData.lists[f.list!] ?? []).filter((x) => x.selectable).map((x) => [x.code, `${x.code} · ${x.label}`]));
        case 'multi': return <MultiSelectField label={label} required={f.required} value={Array.isArray(value) ? (value as string[]) : []} onChange={onChange}
            options={(refData.lists[f.list!] ?? []).filter((x) => x.selectable).map((x) => ({ value: x.code, label: `${x.code} · ${x.label}`, disabled: false }))} />;
        case 'user': return select(refData.users.map((u) => [u.id, u.name]));
        default: return <Field id={id} label={label} maxLength={f.max ?? 200} value={v} hint={f.hint} onChange={(e) => onChange(e.target.value)} />;
    }
}

/** Client-side verification mirrors the server rules so mistakes show before sending. */
export function missingOf(fields: FieldSpec[], vals: Record<string, unknown>) {
    return fields.filter((f) => (f.required && (vals[f.key] === '' || vals[f.key] === undefined || vals[f.key] === null || (Array.isArray(vals[f.key]) && !(vals[f.key] as unknown[]).length))) || (f.mustBeTrue && vals[f.key] !== true)
        || (f.kind === 'text' && f.required && String(vals[f.key] ?? '').trim().length < (f.min ?? 1)) || (f.kind === 'long' && f.required && String(vals[f.key] ?? '').trim().length < (f.min ?? 1))).map((f) => f.label);
}
export const numberize = (fields: FieldSpec[], vals: Record<string, unknown>) => Object.fromEntries(Object.entries(vals).map(([k, x]) => {
    const f = fields.find((y) => y.key === k);
    return [k, f && NUMERIC.includes(f.kind) && x !== '' && x !== undefined && x !== null ? Number(x) : x];
}));

function RecordForm({ spec, rec, v, refData, onDone, onCancel }: { spec: RecordSpec; rec?: RecordView; v: CareView; refData: CareReference; onDone: (code: string) => void; onCancel: () => void }) {
    const [vals, setVals] = useState<Record<string, unknown>>(() => Object.fromEntries(spec.fields.map((f) => [f.key, rec ? rec.data[f.key] ?? (f.kind === 'bool' ? false : '') : f.dflt ?? (f.kind === 'bool' ? false : f.kind === 'multi' ? [] : '')])));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const override = rec ? rec.editOverride : !holdsPerm(v, spec.create);
    const save = async () => {
        setError('');
        const miss = missingOf(spec.fields, vals);
        if (miss.length) return setError(`Still needed: ${miss.join(', ')}.`);
        setBusy(true);
        try {
            const r = await careCall<{ code: string }>('save', { tag: v.asset.tag, type: spec.type, code: rec?.code ?? '', data: numberize(spec.fields, vals) });
            onDone(r.code);
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title={rec ? `Edit ${rec.code}` : `New ${spec.label.toLowerCase()}`} note={spec.standard}>
            {spec.fields.map((f) => <FieldInput key={f.key} id={`care-${spec.type}-${f.key}`} f={f} value={vals[f.key]} refData={refData} onChange={(x) => setVals((p) => ({ ...p, [f.key]: x }))} />)}
            {spec.financial && <p className='text-xs text-muted'>Amounts in {v.currency}.</p>}
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} testOverride={override} onClick={save}>Save</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}

export function ApprovalRoute({ rec, cur }: { rec: RecordView; cur: string }) {
    if (!rec.approval?.steps?.length) return null;
    return <Panel title='Chart of authority' note={rec.approval.amount !== undefined ? `Amount ${money(rec.approval.amount, cur)} · submitted by ${rec.approval.requestedByName ?? ''}` : undefined}>
        <ol className='space-y-1'>{rec.approval.steps.map((s) => <li key={s.level} className={`flex flex-wrap items-center gap-2 text-xs ${s.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>
            {s.status === 'approved' ? <CheckCircle2 aria-hidden className='h-4 w-4 text-brand' /> : <Circle aria-hidden className='h-4 w-4 text-muted' />}
            <span className='text-ink'>{s.level} · {s.positionTitle}</span>{s.status === 'approved' ? <span className='text-muted'>Approved by {s.byName} · {fmtDate(s.at)}</span> : <span className='text-muted'>Waiting</span>}</li>)}</ol>
    </Panel>;
}

export function RecordActions({ rec, v, refData, reload }: { rec: RecordView; v: CareView; refData: CareReference; reload: () => void }) {
    const spec = SPEC[rec.type];
    const [vals, setVals] = useState<Record<string, unknown>>({});
    const actions: DecisionAction[] = rec.actions.filter((a) => a.key).map((a) => {
        if (a.key === COA_ACTIONS.approve) return { key: a.key, label: a.label, reason: 'optional', confirm: 'I reviewed the amount, the evidence and the calculation.', override: a.override };
        if (a.key === COA_ACTIONS.ret) return { key: a.key, label: 'Return', variant: 'secondary', reason: 'required', override: a.override };
        if (a.key === COA_ACTIONS.reject) return { key: a.key, label: 'Reject', variant: 'danger', reason: 'required', override: a.override };
        const s = spec?.actions.find((x) => x.key === a.key);
        const fields = s?.fields ?? [];
        return {
            key: a.key, label: a.label, variant: s?.variant, reason: s?.reason, confirm: s?.confirm, override: a.override,
            extra: fields.length ? <div className='space-y-2'>{fields.map((f) => <FieldInput key={f.key} id={`act-${rec.code}-${f.key}`} f={f} value={vals[f.key]} refData={refData} onChange={(x) => setVals((p) => ({ ...p, [f.key]: x }))} />)}</div> : undefined,
            valid: () => { const m = missingOf(fields, vals); return m.length ? `Still needed: ${m.join(', ')}.` : ''; },
            extraValue: () => ({ values: numberize(fields, vals) }),
        };
    });
    const why = rec.actions.find((a) => a.why)?.why;
    return <div className='space-y-2'>
        {why && <p className='text-xs text-muted'>{why}</p>}
        <Decision actions={actions} run={async (key, body) => { await careCall('act', { tag: v.asset.tag, code: rec.code, action: key, ...body }); setVals({}); reload(); }} />
    </div>;
}

export function RecordHistory({ rec }: { rec: RecordView }) {
    return <Panel title='History'><ol className='max-h-64 space-y-1 overflow-y-auto overscroll-contain'>{[...rec.history].reverse().map((h, i) => <li key={i} className={`text-xs text-soft ${h.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>{fmtDate(h.at)} · {h.byName} · {h.action}{h.note ? ` · ${h.note}` : ''}</li>)}</ol></Panel>;
}

const EXTRA_LABEL: Record<string, string> = { returnGrade: 'Condition at return', actualCost: 'Actual cost', completedOn: 'Completed on', actualLifeAdded: 'Life actually added (years)', completionNote: 'Completion note', actualProceeds: 'Proceeds received', actualCosts: 'Actual costs of disposal', disposedOn: 'Disposal date', documentRef: 'Document' };

export function RecordDetail({ rec, v, refData, reload, onEdit, children }: { rec: RecordView; v: CareView; refData: CareReference; reload: () => void; onEdit: () => void; children?: ReactNode }) {
    const spec = SPEC[rec.type];
    const all = [...(spec?.fields ?? []), ...(spec?.actions.flatMap((a) => a.fields ?? []) ?? [])];
    const shown = all.filter((f, i) => all.findIndex((x) => x.key === f.key) === i && showValue(f, rec.data[f.key], refData, v.currency) && !(f.kind === 'bool' && rec.data[f.key] === false));
    const calc = (rec.data.calc ?? null) as Record<string, number> | null;
    return <div className='space-y-3'>
        <Panel title={`${rec.code} · ${spec?.label ?? rec.type}`} note={`Raised by ${rec.createdByName} · ${fmtDate(rec.createdAt)}`} action={<RecordStatus spec={spec} status={rec.status} />}>
            <dl className='grid grid-cols-1 gap-2 text-sm sm:grid-cols-2'>
                {shown.map((f) => <div key={f.key} className={f.kind === 'long' ? 'sm:col-span-2' : ''}><dt className='text-xs text-muted'>{EXTRA_LABEL[f.key] ?? f.label}</dt><dd className='whitespace-pre-line text-ink'>{showValue(f, rec.data[f.key], refData, v.currency)}</dd></div>)}
            </dl>
            {rec.type === 'disposal' && calc && <dl className='grid grid-cols-3 gap-2 rounded-lg border border-line p-2 text-xs'>
                <div><dt className='text-muted'>Carrying amount</dt><dd className='font-semibold text-ink'>{money(calc.carrying, v.currency)}</dd></div>
                <div><dt className='text-muted'>Net proceeds</dt><dd className='font-semibold text-ink'>{money(calc.netProceeds, v.currency)}</dd></div>
                <div><dt className='text-muted'>{calc.gainLoss >= 0 ? 'Gain' : 'Loss'} (IAS 16.71)</dt><dd className={`font-semibold ${calc.gainLoss >= 0 ? 'text-ink' : 'text-danger'}`}>{money(Math.abs(calc.gainLoss), v.currency)}</dd></div>
            </dl>}
            {rec.edit && <Button variant='secondary' testOverride={rec.editOverride} onClick={onEdit}>Edit</Button>}
        </Panel>
        {children}
        <ApprovalRoute rec={rec} cur={v.currency} />
        <RecordActions rec={rec} v={v} refData={refData} reload={reload} />
        <RecordHistory rec={rec} />
    </div>;
}

/** A register of one record type on the asset: rich table, new record form, detail. */
export function RecordRegister({ type, v, refData, reload, intro, detailExtra, formFor }: {
    type: string; v: CareView; refData: CareReference; reload: () => void; intro?: ReactNode;
    detailExtra?: (r: RecordView) => ReactNode; formFor?: (rec: RecordView | undefined, back: () => void, open: (code: string) => void) => ReactNode;
}) {
    const spec = SPEC[type];
    const [mode, setMode] = useState<{ kind: 'list' } | { kind: 'new' } | { kind: 'view'; code: string } | { kind: 'edit'; code: string }>({ kind: 'list' });
    const rows = v.records.filter((r) => r.type === type);
    const columns = useMemo<Array<Column<RecordView>>>(() => spec.columns.map((k) => {
        const f = spec.fields.find((x) => x.key === k);
        if (k === 'code') return { key: k, label: 'Record', value: (r) => r.code, className: 'font-mono whitespace-nowrap' };
        if (k === 'status') return { key: k, label: 'Status', value: (r) => spec.statuses[r.status]?.[0] ?? r.status, render: (r) => <RecordStatus spec={spec} status={r.status} /> };
        if (!f) return { key: k, label: k === 'concluded' ? 'Concluded value' : k === 'verdict' ? 'Verdict' : k === 'loss' ? 'Impairment loss' : k === 'recoverable' ? 'Recoverable amount' : k === 'carrying' ? 'Carrying amount' : k === 'gainLoss' ? 'Gain or loss' : k, type: k === 'verdict' ? 'text' : 'number',
            value: (r) => { const x = r.computed[k]; return typeof x === 'number' ? x : String(x ?? ''); }, render: (r) => { const x = r.computed[k]; return typeof x === 'number' ? money(x, v.currency) : String(x ?? '').replace(/_/g, ' '); } };
        return { key: k, label: f.label, type: NUMERIC.includes(f.kind) ? 'number' : f.kind === 'date' ? 'date' : 'text', value: (r) => (NUMERIC.includes(f.kind) ? Number(r.data[k] ?? 0) : showValue(f, r.data[k], refData, v.currency)), render: (r) => showValue(f, r.data[k], refData, v.currency) };
    }), [spec, refData, v.currency]);
    const canCreate = v.live && (holdsPerm(v, spec.create) || v.testMode);
    const back = () => setMode({ kind: 'list' });
    const open = (code: string) => { reload(); setMode({ kind: 'view', code }); };
    if (mode.kind === 'new') return formFor ? <>{formFor(undefined, back, open)}</> : <RecordForm spec={spec} v={v} refData={refData} onCancel={back} onDone={open} />;
    if (mode.kind === 'edit') { const rec = rows.find((r) => r.code === mode.code); return formFor ? <>{formFor(rec, back, open)}</> : <RecordForm spec={spec} rec={rec} v={v} refData={refData} onCancel={back} onDone={open} />; }
    if (mode.kind === 'view') {
        const rec = rows.find((r) => r.code === mode.code);
        return <div className='space-y-3'>{rec ? <RecordDetail rec={rec} v={v} refData={refData} reload={reload} onEdit={() => setMode({ kind: 'edit', code: rec.code })}>{detailExtra?.(rec)}</RecordDetail> : <Alert tone='info'>Loading…</Alert>}
            <Button variant='secondary' onClick={back}>Back to {spec.plural.toLowerCase()}</Button></div>;
    }
    return <div className='flex h-[70dvh] flex-col gap-2'>
        {intro}
        <p className='shrink-0 text-[11px] text-muted'>{spec.standard}</p>
        <div className='min-h-0 flex-1'>
            <RichTable id={`ast.care.${type}`} title={spec.plural} fileName={`MEMS_${v.asset.tag}_${type}`} columns={columns} rows={rows} rowKey={(r) => r.code} height='h-full' empty={`No ${spec.plural.toLowerCase()} yet.`}
                mobileRecordFields={spec.mobile} onRowClick={(r) => setMode({ kind: 'view', code: r.code })}
                actions={canCreate ? <Button testOverride={!holdsPerm(v, spec.create)} onClick={() => setMode({ kind: 'new' })}><Plus className='h-4 w-4' />New</Button> : null} />
        </div>
    </div>;
}
