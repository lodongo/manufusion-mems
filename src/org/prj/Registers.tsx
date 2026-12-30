import PersonPick from './PersonPick';
import { useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, Circle, Plus } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import { Badge, Button, TextArea } from '../../admin/kit';
import { Decision, Panel, fmtDate, type DecisionAction } from '../astPlanning/common';
import { moneyShort as money } from './moneyView';
import { COA_ACTIONS, REGISTERS, SPEC_BY_TYPE, type FieldSpec, type PrjPerm, type RegisterSpec } from '../../../backend/prjSpec';
import { labelOf, prjCall, usable, type Detail, type Entry, type Reference } from './types';
import { useProjectHistory } from './ProjectHistory';

// One screen for every register: a rich table, a form generated from the shared specification, and the entry detail
// with its approval route, history and the actions this person may take.

export const holds = (d: Detail, perm: PrjPerm) => (perm === 'manage' ? d.rights.manage && d.rights.onTeam : d.rights[perm]);
const TONE: Record<string, 'brand' | 'warn' | 'danger' | 'muted'> = { brand: 'brand', warn: 'warn', danger: 'danger', muted: 'muted' };
export function EntryStatus({ spec, status }: { spec?: RegisterSpec; status: string }) {
    const s = spec?.statuses[status] ?? (status === 'pending_approval' ? ['Awaiting approval', 'warn'] : status === 'rejected' ? ['Rejected', 'danger'] : [status, 'muted']);
    return <Badge tone={TONE[s[1]]}>{s[0]}</Badge>;
}

/** Human value of a field of an entry. */
export function show(f: FieldSpec | undefined, v: unknown, ref: Reference, d: Detail): string {
    if (v === undefined || v === null || v === '') return '';
    if (!f) return typeof v === 'number' ? v.toLocaleString() : String(v);
    switch (f.kind) {
        case 'money': return money(Number(v), d.project.currency || ref.currency);
        case 'pct': return `${v}%`;
        case 'bool': return v ? 'Yes' : 'No';
        case 'list': return labelOf(ref.lists[f.list!], String(v));
        case 'choice': return f.choices?.find(([k]) => k === v)?.[1] ?? String(v);
        case 'user': return d.users.find((x) => x.id === v)?.name ?? String(v);
        case 'vendor': return ref.vendors.find((x) => x.id === v)?.name ?? String(v);
        case 'contract': { const c = d.contracts.find((x) => x.code === v); return c ? `${c.code} · ${c.title}` : String(v); }
        case 'wbs': { const w = d.project.wbs.find((x) => x.code === v); return w ? `${w.code} ${w.name}` : String(v); }
        default: return String(v);
    }
}
const COMPUTED_LABEL: Record<string, string> = { revisedSum: 'Revised contract amount', certified: 'Certified to date', retention: 'Retention to date', netDue: 'Net due', timeBar: 'Notice time bar', score: 'Risk score (P x I)', strategy: 'Engagement strategy', scorePct: 'Score %', absCost: 'Amount' };

export function FieldInput({ f, value, onChange, rd, d, id }: { f: FieldSpec; value: unknown; onChange: (v: unknown) => void; rd: Reference; d: Detail; id: string }) {
    const ref = rd;
    const label = `${f.label}${f.required ? '' : ' (optional)'}`;
    const v = value === undefined || value === null ? '' : String(value);
    const select = (opts: Array<[string, string]>) => <SelectField id={id} label={label} value={v} onChange={(e) => onChange(e.target.value)} hint={f.hint}><option value=''>Choose…</option>{opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>;
    switch (f.kind) {
        case 'long': return <TextArea id={id} label={label} rows={3} maxLength={f.max ?? 4000} value={v} onChange={(e) => onChange(e.target.value)} hint={f.hint} />;
        case 'money': case 'num': case 'int': case 'pct': return <Field id={id} label={label} type='number' inputMode='decimal' value={v} onChange={(e) => onChange(e.target.value)} hint={f.hint} />;
        case 'date': return <Field id={id} label={label} type='date' value={v} onChange={(e) => onChange(e.target.value)} />;
        case 'bool': return <label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' checked={value === true} onChange={(e) => onChange(e.target.checked)} />{f.label}</label>;
        case 'choice': return select(f.choices ?? []);
        case 'list': return select(usable(ref.lists[f.list!] ?? []).map((x) => [x.code, `${x.code} · ${x.label}`]));
        case 'user': return <PersonPick id={id} label={label} value={v.replace(/^\+/, '')} users={d.users} members={d.members} hint={f.hint} onPick={(u) => onChange(u ? `${u.outside ? '+' : ''}${u.uid}` : '')} />;
        case 'vendor': return select(ref.vendors.map((x) => [x.id, x.name]));
        case 'contract': return select(d.contracts.filter((c) => !['rejected'].includes(c.status)).map((c) => [c.code, `${c.code} · ${c.title}`]));
        case 'wbs': return select(d.project.wbs.map((w) => [w.code, `${w.code} ${w.name}`]));
        case 'entry': return select(d.entries.filter((e) => e.type === f.entryType).map((e) => [e.code, `${e.code} · ${String(e.data[SPEC_BY_TYPE[e.type]?.title ?? 'code'] ?? '').slice(0, 50)}`]));
        default: return <Field id={id} label={label} maxLength={f.max ?? 200} value={v} onChange={(e) => onChange(e.target.value)} hint={f.hint} />;
    }
}

function EntryForm({ spec, entry, refData, d, onDone, onCancel }: { spec: RegisterSpec; entry?: Entry; refData: Reference; d: Detail; onDone: (code: string) => void; onCancel: () => void }) {
    const [vals, setVals] = useState<Record<string, unknown>>(() => Object.fromEntries(spec.fields.map((f) => [f.key, entry ? entry.data[f.key] : f.dflt ?? ''])));
    const [scores, setScores] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries((entry?.data.scores ?? {}) as Record<string, number>).map(([k, x]) => [k, String(x)])));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const override = entry ? entry.editOverride : !holds(d, spec.create);
    const save = async () => {
        setError('');
        const missing = spec.fields.filter((f) => f.required && (vals[f.key] === '' || vals[f.key] === undefined || vals[f.key] === null)).map((f) => f.label);
        if (missing.length) return setError(`Still needed: ${missing.join(', ')}.`);
        setBusy(true);
        try {
            const data: Record<string, unknown> = { ...vals };
            for (const f of spec.fields) if (['money', 'num', 'int', 'pct'].includes(f.kind) && data[f.key] !== '') data[f.key] = Number(data[f.key]);
            if (spec.type === 'contractorScore') data.scores = Object.fromEntries(Object.entries(scores).map(([k, x]) => [k, Number(x)]));
            const r = await prjCall<{ code: string }>('entry-save', { id: d.project.id, type: spec.type, code: entry?.code ?? '', data });
            onDone(r.code);
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title={entry ? `Edit ${entry.code}` : `New ${spec.label.toLowerCase()}`} note={spec.standard}>
            {spec.fields.map((f) => <FieldInput key={f.key} id={`f-${spec.type}-${f.key}`} f={f} value={vals[f.key]} rd={refData} d={d} onChange={(v) => setVals((x) => ({ ...x, [f.key]: v }))} />)}
            {spec.type === 'contractorScore' && usable(refData.lists.prjContractorDimensions).map((dm) => <SelectField key={dm.code} id={`cs-${dm.code}`} label={`${dm.label} (1 poor to 5 excellent)`} value={scores[dm.code] ?? ''} onChange={(e) => setScores((x) => ({ ...x, [dm.code]: e.target.value }))}>
                <option value=''>Choose…</option>{[1, 2, 3, 4, 5].map((k) => <option key={k} value={k}>{k}</option>)}</SelectField>)}
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} testOverride={override} onClick={save}>Save</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}

function ActionFields({ fields, values, set, refData, d }: { fields: FieldSpec[]; values: Record<string, unknown>; set: (k: string, v: unknown) => void; refData: Reference; d: Detail }) {
    return <div className='space-y-2'>{fields.map((f) => <FieldInput key={f.key} id={`af-${f.key}`} f={f} value={values[f.key]} rd={refData} d={d} onChange={(v) => set(f.key, v)} />)}</div>;
}

export function EntryDetail({ e, refData, d, reload, onEdit }: { e: Entry; refData: Reference; d: Detail; reload: () => void; onEdit: () => void }) {
    const spec = SPEC_BY_TYPE[e.type];
    const [vals, setVals] = useState<Record<string, unknown>>({});
    const set = (k: string, v: unknown) => setVals((x) => ({ ...x, [k]: v }));
    const actions: DecisionAction[] = e.actions.filter((a) => a.key).map((a) => {
        if (a.key === COA_ACTIONS.approve) return { key: a.key, label: a.label, reason: 'optional', confirm: 'I reviewed the amount, the documents and the budget.', override: a.override };
        if (a.key === COA_ACTIONS.ret) return { key: a.key, label: 'Return', variant: 'secondary', reason: 'required', override: a.override };
        if (a.key === COA_ACTIONS.reject) return { key: a.key, label: 'Reject', variant: 'danger', reason: 'required', override: a.override };
        const s = spec?.actions.find((x) => x.key === a.key);
        return { key: a.key, label: a.label, variant: s?.variant, reason: s?.reason, confirm: s?.confirm, override: a.override,
            extra: s?.fields?.length ? <ActionFields fields={s.fields} values={vals} set={set} refData={refData} d={d} /> : undefined,
            extraValue: () => ({ values: Object.fromEntries((s?.fields ?? []).map((f) => [f.key, ['money', 'num', 'int', 'pct'].includes(f.kind) && vals[f.key] !== '' && vals[f.key] !== undefined ? Number(vals[f.key]) : vals[f.key]])) }) };
    });
    const why = e.actions.find((a) => a.why)?.why;
    const extraKeys = Object.keys(e.data).filter((k) => !spec?.fields.some((f) => f.key === k) && !['calc', 'scores', 'bids', 'declarations', 'criteria', 'committee', 'invited', 'evaluation', 'dims', 'weights'].includes(k));
    const allFields = [...(spec?.fields ?? []), ...(spec?.actions.flatMap((a) => a.fields ?? []) ?? [])];
    const calc = (e.data.calc ?? null) as Record<string, number> | null;
    return <div className='space-y-3'>
        <Panel title={`${e.code} · ${spec?.label ?? e.type}`} note={`Raised by ${e.createdByName} · ${fmtDate(e.createdAt)}`} action={<EntryStatus spec={spec} status={e.status} />}>
            <dl className='space-y-2 text-sm'>
                {(spec?.fields ?? []).filter((f) => show(f, e.data[f.key], refData, d)).map((f) => <div key={f.key}><dt className='text-xs text-muted'>{f.label}</dt><dd className='whitespace-pre-line text-ink'>{show(f, e.data[f.key], refData, d)}</dd></div>)}
                {extraKeys.filter((k) => e.data[k] !== '' && e.data[k] !== null && typeof e.data[k] !== 'object').map((k) => <div key={k}><dt className='text-xs text-muted'>{allFields.find((f) => f.key === k)?.label ?? k}</dt><dd className='whitespace-pre-line text-ink'>{show(allFields.find((f) => f.key === k), e.data[k], refData, d)}</dd></div>)}
                {Object.entries(e.computed).filter(([, v]) => v !== null && v !== '' && v !== undefined && typeof v !== 'boolean').map(([k, v]) => <div key={k}><dt className='text-xs text-muted'>{COMPUTED_LABEL[k] ?? k}</dt><dd className='text-ink'>{typeof v === 'number' && /sum|certified|net|retention|abs|paid|variations/i.test(k) ? money(v, d.project.currency) : String(v)}</dd></div>)}
            </dl>
            {e.edit && <Button variant='secondary' testOverride={e.editOverride} onClick={onEdit}>Edit</Button>}
        </Panel>
        {calc && <Panel title='Certificate calculation (FIDIC 14)'>
            <dl className='grid grid-cols-2 gap-2 text-sm'>{([['grossToDate', 'Gross to date'], ['materialsOnSite', 'Materials on site'], ['retentionToDate', 'Less retention to date'], ['advanceRecoveredToDate', 'Less advance recovered'], ['ldDeduction', 'Less delay damages'], ['otherDeductions', 'Less other'], ['advancePaid', 'Plus advance payment'], ['previousNet', 'Less previous certificates'], ['netDue', 'Net due this certificate']] as const)
                .map(([k, l]) => <div key={k}><dt className='text-xs text-muted'>{l}</dt><dd className={k === 'netDue' ? 'font-semibold text-ink' : 'text-ink'}>{money(calc[k] ?? 0, d.project.currency)}</dd></div>)}</dl>
        </Panel>}
        {e.approval?.steps?.length ? <Panel title='Chart of authority' note={e.approval.amount !== undefined ? `Amount ${money(e.approval.amount, d.project.currency)} · submitted by ${e.approval.requestedByName ?? ''}` : undefined}>
            <ol className='space-y-1'>{e.approval.steps.map((s) => <li key={s.level} className={`flex items-center gap-2 text-xs ${s.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>
                {s.status === 'approved' ? <CheckCircle2 aria-hidden className='h-4 w-4 text-brand' /> : <Circle aria-hidden className='h-4 w-4 text-muted' />}<span className='text-ink'>{s.level} · {s.positionTitle}</span>{s.byName && <span className='text-muted'>{s.byName} · {fmtDate(s.at)}</span>}</li>)}</ol>
        </Panel> : null}
        {why && <p className='text-xs text-muted'>{why}</p>}
        <Decision actions={actions} run={async (key, body) => { await prjCall('entry-act', { id: d.project.id, code: e.code, action: key, ...body }); setVals({}); reload(); }} />
    </div>;
}

/** A group of registers (for example Health, safety & environment) with a selector, table, form and detail. */
export function RegisterGroup({ types, refData, d, reload, intro }: { types: string[]; refData: Reference; d: Detail; reload: () => void; intro?: ReactNode }) {
    const specs = types.map((t) => SPEC_BY_TYPE[t]).filter(Boolean);
    const [type, setType] = useState(specs[0]?.type ?? '');
    const [mode, setMode] = useState<{ kind: 'list' } | { kind: 'new' } | { kind: 'view'; code: string } | { kind: 'edit'; code: string }>({ kind: 'list' });
    const spec = SPEC_BY_TYPE[type];
    const rows = d.entries.filter((e) => e.type === type);
    const selected = mode.kind === 'view' || mode.kind === 'edit' ? rows.find((e) => e.code === mode.code) : undefined;
    useProjectHistory(selected ? `${d.project.id} · ${selected.code}` : '', selected?.history.slice().reverse(), 2);
    const columns = useMemo<Array<Column<Entry>>>(() => !spec ? [] : spec.columns.map((k) => {
        const f = spec.fields.find((x) => x.key === k);
        if (k === 'code') return { key: k, label: 'Entry', value: (e) => e.code, className: 'font-mono whitespace-nowrap' };
        if (k === 'status') return { key: k, label: 'Status', value: (e) => spec.statuses[e.status]?.[0] ?? e.status, render: (e) => <EntryStatus spec={spec} status={e.status} /> };
        if (!f) return { key: k, label: COMPUTED_LABEL[k] ?? k, type: 'text', value: (e) => { const v = e.computed[k]; return typeof v === 'number' ? v : String(v ?? ''); }, render: (e) => { const v = e.computed[k]; return typeof v === 'number' && /sum|certified|net|retention|abs/i.test(k) ? money(v, d.project.currency) : String(v ?? ''); } };
        return { key: k, label: f.label, type: ['money', 'num', 'int', 'pct'].includes(f.kind) ? 'number' : f.kind === 'date' ? 'date' : 'text', value: (e) => (['money', 'num', 'int', 'pct'].includes(f.kind) ? Number(e.data[k] ?? 0) : show(f, e.data[k], refData, d)), render: (e) => show(f, e.data[k], refData, d) };
    }), [spec, refData, d]);
    if (!spec) return null;
    const canCreate = holds(d, spec.create) || (d.testMode && d.rights[spec.create]);
    const live = ['active', 'on_hold', 'gate_review'].includes(d.project.status);
    const back = () => setMode({ kind: 'list' });
    if (mode.kind === 'new' || mode.kind === 'edit') return <EntryForm spec={spec} entry={mode.kind === 'edit' ? rows.find((r) => r.code === mode.code) : undefined} refData={refData} d={d} onCancel={back} onDone={(code) => { reload(); setMode({ kind: 'view', code }); }} />;
    if (mode.kind === 'view') {
        const e = rows.find((r) => r.code === mode.code);
        return <div className='space-y-3'>{e ? <EntryDetail e={e} refData={refData} d={d} reload={reload} onEdit={() => setMode({ kind: 'edit', code: e.code })} /> : <Alert tone='info'>Loading…</Alert>}<Button variant='secondary' onClick={back}>Back to {spec.plural.toLowerCase()}</Button></div>;
    }
    return <div className='flex h-[72dvh] flex-col gap-2'>
        {intro}
        {specs.length > 1 && <div role='tablist' aria-label='Registers' className='flex shrink-0 gap-1 overflow-x-auto overscroll-x-contain'>
            {specs.map((s) => { const c = d.entries.filter((e) => e.type === s.type).length; return <button key={s.type} type='button' role='tab' aria-selected={s.type === type} onClick={() => setType(s.type)}
                className={`min-h-11 shrink-0 rounded-lg px-3 text-xs font-semibold ${s.type === type ? 'bg-brand text-onbrand' : 'border border-line text-ink'}`}>{s.plural}{c ? ` · ${c}` : ''}</button>; })}
        </div>}
        <p className='shrink-0 text-[11px] text-muted'>{spec.standard}</p>
        <div className='min-h-0 flex-1'>
            <RichTable id={`prj.${type}`} title={spec.plural} fileName={`MEMS_${d.project.id}_${type}`} columns={columns} rows={rows} rowKey={(e) => e.code} height='h-full' empty={`No ${spec.plural.toLowerCase()} yet.`}
                mobileRecordFields={spec.mobile} onRowClick={(e) => setMode({ kind: 'view', code: e.code })}
                actions={live && canCreate ? <Button testOverride={!holds(d, spec.create)} onClick={() => setMode({ kind: 'new' })}><Plus className='h-4 w-4' />New</Button> : null} />
        </div>
    </div>;
}

export const GROUP_TYPES = (group: string) => REGISTERS.filter((r) => r.group === group).map((r) => r.type);
