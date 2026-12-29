import { useState } from 'react';
import { History, Lock } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { STATUS_TONE } from '../lib/recordRefs';
import { Alert } from './ui';
import { Badge, Spinner, useLoad } from '../admin/kit';
import { Segmented } from './screen';
import RichTable, { type Column } from './RichTable';
import Sheet from './Sheet';

interface Rec { type: string; id: string; label: string; ref: string; title: string; sub: string; status: string; updatedAt: string; link: string; phase: string; open: boolean; here: boolean }
interface Ev { at: string; type: string; ref: string; who: string; what: string; note: string; change: string; source: 'record' | 'log'; outcome: string }
interface Trail { records: Rec[]; hidden: number; events: Ev[]; phases: string[]; more: boolean }

/** Screens that show one record, and what that record is. */
const ROUTES: Array<[RegExp, string]> = [
    [/^purchase_requirements\/(REQ\d{9})/, 'PR'], [/^inventory_requirements\/(REQ\d{9})/, 'PR'], [/^procurement_quotations\/(QTN\d+)/, 'QTN'], [/^procurement_requisitions\/([A-Za-z0-9_-]+)/, 'PRQ'], [/^procurement_orders\/(PO\d+(?:-V\d+)?)/, 'PO'],
    [/^inventory_pending_pos\/(PO\d+(?:-V\d+)?)/, 'PO'], [/^procurement_agreements\/([A-Za-z0-9_-]+)/, 'PA'], [/^procurement_vendors\/(VND[A-Za-z0-9_-]+)/, 'VEN'], [/^service_terms\/(STM_\d{8})/, 'STM'], [/^service_jobs\/(SJB_\d{8})/, 'SJB'], [/^goods_checks\/(QIN_\d+)/, 'QIN'], [/^supplier_returns\/(RTV_\d+)/, 'RTV'], [/^emergency_purchases\/(EMG_\d+)/, 'EMG'], [/^petty_cash\/(PCV_\d+)/, 'PCV'],
    [/^fin_ap\/invoices\/([A-Za-z0-9_-]+)/, 'INV'], [/^fin_ap\/payments\/([A-Za-z0-9_-]+)/, 'PAY'], [/^fin_advances\/(ADV_\d+)/, 'ADV'], [/^fin_advances\/(SCN_\d+)/, 'SCN'],
    [/^stock_transfers\/(TRF\d{8})/, 'TRF'], [/^production_(?:orders|issue)\/(MO\d{8})/, 'MO'],
    [/^work_requests\/(WR\d+)/, 'WR'], [/^work_orders\/(WO\d{8}(?:_\d+)?)/, 'WO'], [/^prj_ideas\/(IDEA_\d{4}_\d+)/, 'ACQ'], [/^prj_budget\/((?:BUD|DIV|ALC|RVB|SHF|ERL|NBR|ACR|DSR|YCL)_\d{4}_\d+)/, 'BRQ'], [/^prj_projects\/([A-Z]+_\d{4}_\d+)/, 'PRJ'], [/^assets\/([A-Za-z0-9_-]{3,})/, 'AST'],
];
export function recordOf(path: string): { type: string; id: string } | null {
    for (const [re, type] of ROUTES) { const m = re.exec(path); if (m) return { type, id: m[1] }; }
    return null;
}
const say = (s: string) => { const w = s.replace(/_/g, ' '); return w.charAt(0).toUpperCase() + w.slice(1); };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const COLS: Array<Column<Ev>> = [
    { key: 'at', label: 'When', value: (e) => e.at, render: (e) => when(e.at) }, { key: 'who', label: 'Who', value: (e) => e.who }, { key: 'what', label: 'What', value: (e) => say(e.what) }, { key: 'ref', label: 'Record', value: (e) => e.ref },
    { key: 'change', label: 'Status', value: (e) => e.change }, { key: 'note', label: 'Detail', value: (e) => e.note }, { key: 'outcome', label: 'Result', value: (e) => say(e.outcome) }, { key: 'source', label: 'Kept in', value: (e) => (e.source === 'log' ? 'System log' : 'Record') },
];

function Body({ type, id, onClose }: { type: string; id: string; onClose: () => void }) {
    const [tab, setTab] = useState<'thread' | 'events' | 'log'>('thread'), log = tab === 'log';
    const { data, error, loading } = useLoad(() => callBackend<Trail>('/api/org/records/trail', { type, id, log }), [type, id, log]);
    const open = (r: Rec) => { onClose(); navigate(`organization_home/${r.link}`); };
    return (
        <>
            <Segmented label='History' value={tab} onChange={setTab} options={[{ value: 'thread', label: 'From need to payment' }, { value: 'events', label: 'Who did what' }, { value: 'log', label: 'Full log' }]} />
            {error && <Alert tone='error'>{error}</Alert>}
            {loading && !data ? <Spinner /> : data && (tab === 'thread' ? <>
                <ol className='space-y-3'>
                    {data.phases.filter((p) => data.records.some((r) => r.phase === p)).map((p) => (
                        <li key={p} className='border-l-2 border-brand/40 pl-3'>
                            <h3 className='text-xs font-semibold text-muted'>{p}</h3>
                            <ul className='mt-1 space-y-2'>
                                {data.records.filter((r) => r.phase === p).map((r) => {
                                    const t = STATUS_TONE(r.status), inner = <><span className='min-w-0 flex-1'><span className='block break-words text-sm font-semibold text-ink'>{r.label} {r.ref}</span>{(r.title || r.sub) && <span className='block break-words text-xs text-soft'>{[r.title, r.sub].filter(Boolean).join(', ')}</span>}{!r.open && <span className='flex items-center gap-1 text-xs text-muted'><Lock className='h-3 w-3' />Status only</span>}</span><Badge tone={t === 'ok' ? 'brand' : t === 'bad' ? 'danger' : 'warn'}>{say(r.status) || 'Open'}</Badge></>;
                                    return <li key={`${r.type}:${r.id}`}>{r.open && r.link && !r.here ? <button type='button' onClick={() => open(r)} className='flex min-h-12 w-full items-center gap-2 rounded-xl border border-line px-3 py-2 text-left active:bg-page'>{inner}</button> : <div aria-current={r.here ? 'true' : undefined} className={`flex min-h-12 items-center gap-2 rounded-xl border px-3 py-2 ${r.here ? 'border-brand bg-brand/5' : 'border-line'}`}>{inner}</div>}</li>;
                                })}
                            </ul>
                        </li>
                    ))}
                </ol>
                {data.hidden > 0 && <p className='text-xs text-muted'>{data.hidden} more linked record(s) are outside your access.</p>}
                {data.more && <p className='text-xs text-muted'>Only the first linked records are shown.</p>}
            </> : tab === 'events' ? (
                data.events.length ? <ol className='space-y-3'>{data.events.slice(0, 300).map((e, i) => <li key={i} className='border-l-2 border-line pl-3'><p className='text-sm font-medium text-ink'>{say(e.what)}{e.change && <span className='font-normal text-soft'>, {e.change}</span>}</p><p className='text-xs text-soft'>{e.who || 'MEMS'}, {when(e.at)}, {e.ref}</p>{e.note && <p className='break-words text-xs text-muted'>{e.note}</p>}</li>)}</ol> : <p className='text-sm text-muted'>Nothing was recorded yet.</p>
            ) : <>
                <p className='text-xs text-muted'>Everything recorded about these records, also who read or printed them. Nobody can change or delete an entry.</p>
                <RichTable id='record.trail' title='Full log' fileName={`${id}-log`} columns={COLS} rows={data.events} rowKey={(e) => `${e.at}|${e.type}|${e.what}|${e.who}|${e.source}|${e.note.slice(0, 20)}`} height='h-[55dvh]' mobileRecordFields={['what', 'who', 'at', 'ref']} empty='Nothing was recorded yet.' />
            </>)}
        </>
    );
}
/** The history of the record on screen, in one place for every module. Shown only where there is a record. */
export default function RecordTrailButton({ path }: { path: string }) {
    const [open, setOpen] = useState(false), r = recordOf(path);
    if (!r) return null;
    return (
        <>
            <button type='button' aria-label={`History of ${r.id}`} title='History and linked records' onClick={() => setOpen(true)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-200 hover:bg-slate-900'><History className='h-5 w-5' /></button>
            {open && <Sheet title={`History of ${r.id}`} onClose={() => setOpen(false)}><Body key={`${r.type}:${r.id}`} type={r.type} id={r.id} onClose={() => setOpen(false)} /></Sheet>}
        </>
    );
}
