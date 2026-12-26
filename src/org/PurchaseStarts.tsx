import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert } from '../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import { useConfirm } from '../components/screen';
import { START_MODULES, modulesFor, startText, type StartKind, type StartModule } from '../shared/purchaseStarts';

// Where the purchase of a category starts. By default nothing starts in Procurement itself.

interface Sub { code: string; name: string; differs: boolean; direct: boolean }
interface Row { kind: StartKind; code: string; name: string; direct: boolean; modules: StartModule[]; subs: Sub[] }
const KIND = { material: 'Material', service: 'Service' } as const, where = (r: Row) => (r.direct ? 'Procurement directly' : r.modules.map((m) => START_MODULES[m].label).join(', '));
const COLS: Array<Column<Row>> = [
    { key: 'name', label: 'Category', value: (r) => r.name, render: (r) => <span className='font-semibold text-ink'>{r.name}</span> },
    { key: 'direct', label: 'Directly', value: (r) => (r.direct ? 'Allowed' : 'Not allowed'), render: (r) => <Badge tone={r.direct ? 'brand' : 'muted'}>{r.direct ? 'Allowed' : 'Not allowed'}</Badge> },
    { key: 'where', label: 'Starts in', value: where }, { key: 'kind', label: 'Kind', value: (r) => KIND[r.kind] }, { key: 'subs', label: 'Exceptions', type: 'number', value: (r) => r.subs.filter((s) => s.differs).length }, { key: 'code', label: 'Code', value: (r) => r.code, hidden: true },
];
const keyOf = (r: Row) => `${r.kind}|${r.code}`;

export function PurchaseStartsSetup() {
    const { data, error, reload } = useLoad(() => callBackend<{ rows: Row[]; version: number; used: StartModule[]; canManage: boolean }>('/api/org/procurement/starts/get'), []), [draft, setDraft] = useState<Record<string, Row>>({}), [open, setOpen] = useState<Row | null>(null), [notice, setNotice] = useState(''), confirm = useConfirm();
    if (error) return <Alert tone='error'>{error}</Alert>;
    if (!data) return <Spinner />;
    const rows = data.rows.map((r) => draft[keyOf(r)] ?? r), changed = Object.values(draft), bad = changed.find((r) => !r.direct && !r.modules.length);
    const save = () => confirm.ask({ title: 'Save where purchases start', message: changed.map((r) => `${r.name}: ${where(r)}`).slice(0, 8).join('\n'), confirmLabel: 'Save', acknowledge: 'I checked where each category starts.', reason: { label: 'Reason', minLength: 10, placeholder: '' } }, async (reason) => { await callBackend('/api/org/procurement/starts/save', { version: data.version, reason, confirm: true, rules: Object.fromEntries(changed.map((r) => [keyOf(r), { direct: r.direct, modules: r.modules, subs: Object.fromEntries(r.subs.filter((s) => s.differs).map((s) => [s.code, s.direct])) }])) }); setDraft({}); setNotice('Saved.'); reload(); });
    return <div className='space-y-3'>
        {notice && <Alert tone='success'>{notice}</Alert>}
        {changed.length > 0 && <div className='sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-panel p-3'><p className='min-w-0 flex-1 text-sm text-ink'>{bad ? `${bad.name}: tick where it starts.` : `${changed.length} change${changed.length === 1 ? '' : 's'} not saved`}</p><Button variant='secondary' onClick={() => setDraft({})}>Discard</Button><Button disabled={!!bad} onClick={save}>Save</Button></div>}
        <RichTable id='prc-starts' title='Where a purchase starts' fileName='purchase-starts' columns={COLS} rows={rows} rowKey={keyOf} height='h-[calc(100dvh-16rem)]' onRowClick={(r) => { setNotice(''); setOpen(r); }} empty='Adopt categories first.' />
        {open && <Edit row={open} used={data.used} readOnly={!data.canManage} onClose={() => setOpen(null)} onDone={(r) => { setDraft({ ...draft, [keyOf(r)]: r }); setOpen(null); }} />}
        {confirm.sheet}
    </div>;
}
function Edit({ row, used, readOnly, onClose, onDone }: { row: Row; used: StartModule[]; readOnly: boolean; onClose: () => void; onDone: (r: Row) => void }) {
    const [f, setF] = useState(row), line = (label: string, checked: boolean, on: (v: boolean) => void, sub = '') => <div key={label} className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span className='min-w-0'>{label}{sub && <span className='block text-xs text-muted'>{sub}</span>}</span>{readOnly ? <span className='text-soft'>{checked ? 'Yes' : 'No'}</span> : <Toggle label={label} checked={checked} onChange={on} />}</div>;
    return <Sheet title={row.name} onClose={onClose} footer={readOnly ? undefined : <Button className='flex-1' disabled={!f.direct && !f.modules.length} onClick={() => onDone(f)}>Apply</Button>}>
        {line('May start directly in Procurement', f.direct, (direct) => setF({ ...f, direct, subs: f.subs.map((s) => (s.differs ? { ...s, differs: s.direct !== direct } : { ...s, direct })) }))}
        <p className='pt-2 text-sm font-semibold text-ink'>{f.direct ? 'It can also start in' : 'It starts in'}</p>
        {modulesFor(f.kind).filter((m) => used.includes(m) || f.modules.includes(m)).map((m) => line(START_MODULES[m].label, f.modules.includes(m), (on) => setF({ ...f, modules: on ? [...f.modules, m] : f.modules.filter((x) => x !== m) }), START_MODULES[m].does))}
        <p className='pt-2 text-sm font-semibold text-ink'>Subcategories that may start directly</p>
        {f.subs.map((s) => line(s.name, s.direct, (direct) => setF({ ...f, subs: f.subs.map((x) => (x.code === s.code ? { ...x, direct, differs: direct !== f.direct } : x)) })))}
    </Sheet>;
}

/** Shown instead of the next step when a category starts in another module. */
export function StartElsewhere({ name, modules }: { name: string; modules: StartModule[] }) {
    return <section role='alert' className='space-y-3 rounded-2xl border border-[rgb(var(--c-warning-line))] bg-[rgb(var(--c-warning-bg))] p-3 text-[rgb(var(--c-warning-ink))]'>
        <p className='text-sm'>{startText(name, modules)}</p>
        <div className='grid gap-2 sm:grid-cols-2'>{modules.map((m) => <button key={m} type='button' onClick={() => navigate(`organization_home/${START_MODULES[m].link}`)} className='flex min-h-12 items-center justify-between gap-3 rounded-xl bg-brand px-4 text-left text-onbrand'><span><span className='block text-sm font-semibold'>{START_MODULES[m].label}</span><span className='block text-xs'>{START_MODULES[m].does}</span></span><ArrowRight className='h-4 w-4 shrink-0' /></button>)}</div>
        <div className='flex flex-wrap gap-2'><button type='button' className='min-h-11 text-sm font-semibold underline' onClick={() => navigate('organization_home/emergency_purchases')}>Emergency purchase</button><button type='button' className='min-h-11 px-3 text-sm font-semibold underline' onClick={() => navigate('organization_home/petty_cash')}>Petty cash</button></div>
    </section>;
}
