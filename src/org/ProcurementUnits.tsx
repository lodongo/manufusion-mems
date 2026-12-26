import { useState } from 'react';
import { callBackend } from '../lib/backend';
import { Alert, Field, SelectField } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { Segmented, useConfirm } from '../components/screen';
import Sheet from '../components/Sheet';
import { PART_LABEL, RECEIVE_LABEL, receivedPart, type PartRule, type ReceiveBy, type UnitRule } from '../shared/unitRules';

// Units of measure in Procurement setup: what is ordered in each, how it is received, whether in parts, and its place in a list.
// And the one entry that both receipt screens use, which only offers what the unit allows.

const API = '/api/org/procurement/setup/units';
interface Row extends UnitRule { code: string; label: string; symbol: string; category: string; categoryCode: string; system: string }
interface Out { version: number; canSave: boolean; units: Row[] }
const ruleOf = (r: Row): UnitRule => ({ materials: r.materials, services: r.services, receive: r.receive, partial: r.partial, whole: r.whole, priority: r.priority });
const same = (a: Row, b: Row) => JSON.stringify(ruleOf(a)) === JSON.stringify(ruleOf(b));
const usedFor = (r: UnitRule) => (r.materials && r.services ? 'Materials and services' : r.materials ? 'Materials' : r.services ? 'Services' : 'Not ordered');

const COLS: Array<Column<Row>> = [
    { key: 'label', label: 'Unit', value: (r) => r.label, render: (r) => <span className='font-semibold text-ink'>{r.label} <span className='font-normal text-muted'>{r.symbol}</span></span> },
    { key: 'partial', label: 'Partial delivery', value: (r) => PART_LABEL[r.partial] },
    { key: 'category', label: 'Category', value: (r) => r.category },
    { key: 'receive', label: 'How it is received', value: (r) => RECEIVE_LABEL[r.receive] },
    { key: 'used', label: 'Used for', value: usedFor },
    { key: 'whole', label: 'Whole numbers only', value: (r) => (r.whole ? 'Yes' : 'No') },
    { key: 'priority', label: 'Priority', type: 'number', value: (r) => r.priority },
    { key: 'symbol', label: 'Symbol', value: (r) => r.symbol, hidden: true },
    { key: 'code', label: 'Code', value: (r) => r.code, hidden: true },
    { key: 'system', label: 'System', value: (r) => r.system, hidden: true },
];

export function UnitsSetup() {
    const { data, error, loading, reload } = useLoad(() => callBackend<Out>(`${API}/get`), []);
    const [draft, setDraft] = useState<Record<string, Row>>({});
    const [show, setShow] = useState<'used' | 'all'>('used');
    const [editing, setEditing] = useState<Row | null>(null);
    const [notice, setNotice] = useState('');
    const confirm = useConfirm();
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the units.'}</Alert>;
    const rows = data.units.map((u) => draft[u.code] ?? u).sort((a, b) => a.priority - b.priority || a.category.localeCompare(b.category) || a.label.localeCompare(b.label));
    const used = rows.filter((r) => r.materials || r.services || draft[r.code]), changed = Object.values(draft);
    const problem = !rows.some((r) => r.materials) ? 'Keep at least one unit for materials.' : !rows.some((r) => r.services) ? 'Keep at least one unit for services.' : '';
    const put = (list: Row[]) => setDraft((d) => {
        const next = { ...d };
        for (const r of list) { if (same(r, data.units.find((u) => u.code === r.code)!)) delete next[r.code]; else next[r.code] = r; }
        return next;
    });
    const save = () => confirm.ask({
        title: `Change ${changed.length} unit${changed.length === 1 ? '' : 's'}`,
        message: <div className='space-y-2 text-sm'><ul className='max-h-60 space-y-1 overflow-y-auto'>{changed.map((r) => <li key={r.code} className='text-ink'><span className='font-semibold'>{r.label}</span>: {usedFor(r)}, {PART_LABEL[r.partial].toLowerCase()}, priority {r.priority}</li>)}</ul><p>This applies to items saved and deliveries recorded from now on, also on open orders.</p></div>,
        confirmLabel: 'Save',
        acknowledge: 'I checked how each of these units is ordered and received.',
        reason: { label: 'Reason', minLength: 10, placeholder: 'Why the units change' },
    }, async (reason) => {
        await callBackend(`${API}/save`, { version: data.version, reason, changes: changed.map((r) => ({ code: r.code, ...ruleOf(r) })) });
        setDraft({}); setNotice('Units saved.'); reload();
    });
    return (
        <div className='space-y-3'>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {changed.length > 0 && <div className='sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-panel p-3'>
                <p className='min-w-0 flex-1 text-sm text-ink'>{problem || `${changed.length} change${changed.length === 1 ? '' : 's'} not saved`}</p>
                <Button variant='secondary' onClick={() => setDraft({})}>Discard</Button><Button disabled={!!problem} onClick={save}>Save</Button>
            </div>}
            <Segmented label='Units shown' value={show} onChange={setShow} options={[{ value: 'used', label: `Ordered in (${used.length})` }, { value: 'all', label: `All units (${rows.length})` }]} />
            <RichTable id='prc-units' tabKey={show} title='Units of measure' fileName='units-of-measure' columns={COLS} rows={show === 'used' ? used : rows} rowKey={(r) => r.code} onRowClick={(r) => { setNotice(''); setEditing(r); }} empty='No unit matches.' height='h-[calc(100dvh-17rem)]' rowClassName={(r) => (draft[r.code] ? 'bg-brand/10' : '')} />
            {editing && <EditUnit row={editing} mates={rows.filter((r) => r.categoryCode === editing.categoryCode)} readOnly={!data.canSave} onClose={() => setEditing(null)} onDone={(list) => { put(list); setEditing(null); }} />}
            {confirm.sheet}
        </div>
    );
}

function EditUnit({ row, mates, readOnly, onClose, onDone }: { row: Row; mates: Row[]; readOnly: boolean; onClose: () => void; onDone: (list: Row[]) => void }) {
    const [f, setF] = useState(row);
    const [rank, setRank] = useState(String(row.priority));
    const [all, setAll] = useState(false);
    const set = (p: Partial<Row>) => setF({ ...f, ...p }), n = Number(rank), badRank = !Number.isInteger(n) || n < 1 || n > 999;
    // The category takes everything but the priority and the whole-number rule, which belong to one unit.
    const done = () => onDone([...(all ? mates.filter((m) => m.code !== f.code).map((m) => ({ ...m, materials: f.materials, services: f.services, receive: f.receive, partial: f.partial })) : []), { ...f, priority: n }]);
    const line = (label: string, checked: boolean, on: (v: boolean) => void) => <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>{label}</span>{readOnly ? <span className='text-soft'>{checked ? 'Yes' : 'No'}</span> : <Toggle label={label} checked={checked} onChange={on} />}</div>;
    return (
        <Sheet title={`${row.label} (${row.symbol})`} onClose={onClose} footer={readOnly ? undefined : <Button className='flex-1' disabled={badRank} onClick={done}>Apply</Button>}>
            <p className='text-sm text-soft'>{row.category}</p>
            {line('Order materials in it', f.materials, (materials) => set({ materials }))}
            {line('Order services in it', f.services, (services) => set({ services }))}
            <SelectField label='How it is received' value={f.receive} disabled={readOnly} onChange={(e) => set({ receive: e.target.value as ReceiveBy })}>{Object.entries(RECEIVE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
            <SelectField label='Partial delivery' value={f.partial} disabled={readOnly} onChange={(e) => set({ partial: e.target.value as PartRule })}>{Object.entries(PART_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
            {line('Whole numbers only', f.whole, (whole) => set({ whole }))}
            <Field label='Priority in lists' inputMode='numeric' value={rank} disabled={readOnly} hint='1 comes first.' error={badRank ? 'A whole number from 1 to 999.' : ''} onChange={(e) => setRank(e.target.value.replace(/\D/g, '').slice(0, 3))} />
            {!readOnly && mates.length > 1 && line(`Apply to all ${mates.length} units in ${row.category}`, all, setAll)}
        </Sheet>
    );
}

// ----- At receipt -----

export interface LineRule { partial: PartRule; whole: boolean; receive: ReceiveBy; why: string }
export interface Part { qty: string; pct: string }
const digits = (v: string) => v.replace(/[^\d.]/g, '');
/** The quantity received on one line, entered the way its unit allows: all of it, a quantity, or a percentage of the order. */
export function PartField({ id, label, unit, ordered, outstanding, rule, value, onChange }: { id: string; label: string; unit: string; ordered: number; outstanding: number; rule?: LineRule; value: Part; onChange: (v: Part) => void }) {
    const partial = rule?.partial ?? 'absolute', [byPct, setByPct] = useState(partial === 'percent');
    const all = Number(value.qty) === outstanding, whole = { qty: String(outstanding), pct: '' }, none = { qty: '', pct: '' };
    if (partial === 'none') return (
        <div className='rounded-xl border border-line p-3'>
            <p className='text-sm text-ink'>{label}</p>
            <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>All {outstanding} {unit} received</span><Toggle label={`All ${outstanding} ${unit} of ${label} received`} checked={all} onChange={(on) => onChange(on ? whole : none)} /></div>
            <p className='text-xs text-muted'>{rule?.why === 'material' ? 'This material is delivered in full only.' : `Orders in ${unit} are delivered in full only.`}</p>
        </div>
    );
    const percent = partial === 'percent' || (partial === 'either' && byPct), problem = partProblem(rule, unit, ordered, outstanding, value);
    return (
        <div className='space-y-2'>
            {partial === 'either' && <Segmented label='Received by' value={byPct ? 'pct' : 'qty'} onChange={(v) => { setByPct(v === 'pct'); onChange(none); }} options={[{ value: 'qty', label: unit }, { value: 'pct', label: '% of the order' }]} />}
            {percent
                ? <Field id={id} label={`${label}, % of the order`} inputMode='decimal' value={value.pct} error={problem} hint={Number(value.pct) > 0 ? `${value.qty} ${unit}` : undefined} onChange={(e) => { const pct = digits(e.target.value); onChange({ pct, qty: Number(pct) > 0 ? String(pctQty(ordered, outstanding, Number(pct))) : '' }); }} />
                : <Field id={id} label={label} inputMode={rule?.whole ? 'numeric' : 'decimal'} value={value.qty} error={problem} onChange={(e) => onChange({ qty: digits(e.target.value), pct: '' })} />}
            {!all && <button type='button' onClick={() => onChange(whole)} className='min-h-11 text-left text-xs text-brand'>All {outstanding} {unit} received</button>}
        </div>
    );
}
function pctQty(ordered: number, outstanding: number, pct: number) {
    try { return receivedPart({ partial: 'either', whole: false }, '', { ordered, outstanding, pct }); } catch { return Math.round(ordered * pct * 100) / 1e4; }
}
export function partProblem(rule: LineRule | undefined, unit: string, ordered: number, outstanding: number, v: Part | undefined): string {
    if (!v || !(Number(v.qty) > 0 || Number(v.pct) > 0)) return '';
    try { receivedPart(rule ?? { partial: 'absolute', whole: false }, unit, { ordered, outstanding, qty: Number(v.qty), pct: Number(v.pct) }); return ''; } catch (e) { const m = e instanceof Error ? e.message : 'Check the quantity.'; return m[0].toUpperCase() + m.slice(1); }
}
