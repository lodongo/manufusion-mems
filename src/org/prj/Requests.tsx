import { useState } from 'react';
import { Check, ChevronRight, CornerUpLeft, ExternalLink, X } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { Alert, TextArea } from '../../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../../admin/kit';
import { Screen, Segmented, messageOf } from '../../components/screen';
import Sheet from '../../components/Sheet';
import RichTable, { type Column } from '../../components/RichTable';
import { Facts, money } from '../PoExtras';
import { RequestFiles } from './Files';

// Everything projects ask for, on one page: where it stands, whose turn it is, and the decision that is yours.

interface Row { id: string; source: string; kind: string; title: string; project: string; amount: number; currency: string; status: string; tone: 'brand' | 'warn' | 'danger' | 'muted'; open: boolean; next: string; who: string; mine: boolean; turn: boolean; returned: boolean; byName: string; at: string; updatedAt: string; link: string; test: boolean }
interface Action { key: string; label: string; tone: 'primary' | 'secondary' | 'danger'; route: string; body: Record<string, unknown>; comment: string; needed: boolean; confirm: string }
interface One { id: string; source: string; title: string; editor: string; facts: Array<[string, string]>; changed: { from: number; to: number; after: string[] } | null; returnReason: string; actions: Action[]; why: string; alone: boolean; history: Array<{ at: string; byName: string; action: string; note: string }> }
type View = 'turn' | 'mine' | 'open' | 'returned' | 'done';
const HERE = ['idea', 'budget', 'plan'], open = (r: Row) => navigate(`organization_home/${r.link}`), cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const COLS: Array<Column<Row>> = [
    { key: 'title', label: 'Request', value: (r) => r.title, render: (r) => <span className='font-semibold text-ink'>{r.title}</span> }, { key: 'kind', label: 'Kind', value: (r) => r.kind },
    { key: 'status', label: 'Status', value: (r) => (r.turn ? 'Your turn' : r.returned ? 'Returned' : r.status), render: (r) => <span className='flex items-center gap-1'><Badge tone={r.turn ? 'warn' : r.returned ? 'danger' : r.tone}>{r.turn ? 'Your turn' : r.returned ? 'Returned' : r.status}</Badge>{r.test && <Badge>Test</Badge>}</span> },
    { key: 'next', label: 'Next step', value: (r) => r.next }, { key: 'who', label: 'Whose turn', value: (r) => r.who }, { key: 'amount', label: 'Amount', type: 'number', value: (r) => r.amount || null, render: (r) => (r.amount ? money(Math.round(r.amount), r.currency) : '') },
    { key: 'project', label: 'Project', value: (r) => r.project }, { key: 'by', label: 'Asked by', value: (r) => r.byName }, { key: 'at', label: 'Asked on', type: 'date', value: (r) => r.at.slice(0, 10) }, { key: 'updated', label: 'Last change', type: 'date', value: (r) => r.updatedAt.slice(0, 10) }, { key: 'id', label: 'Number', value: (r) => r.id },
];
export default function Requests() {
    const { data, error, loading, reload } = useLoad(() => callBackend<{ rows: Row[] }>('/api/org/prj/requests/list'), []), [view, setView] = useState<View | ''>(''), [at, setAt] = useState<Row | null>(null), [notice, setNotice] = useState('');
    const all = data?.rows ?? [], by: Record<View, Row[]> = { turn: all.filter((r) => r.turn), mine: all.filter((r) => r.mine), open: all.filter((r) => r.open), returned: all.filter((r) => r.returned && r.open), done: all.filter((r) => !r.open) }, shown = view || (by.turn.length ? 'turn' : 'open');
    return <Screen title='Project requests' bodyFlush toolbar={<Segmented label='Requests shown' value={shown} onChange={setView} options={[{ value: 'turn', label: 'My turn', count: by.turn.length }, { value: 'mine', label: 'Mine', count: by.mine.length }, { value: 'open', label: 'All open', count: by.open.length }, { value: 'returned', label: 'Returned', count: by.returned.length }, { value: 'done', label: 'Decided', count: by.done.length }]} />}>
        {notice && <div className='p-2'><Alert tone='success'>{notice}</Alert></div>}
        {error ? <Alert tone='error'>{error}</Alert> : loading && !data ? <Spinner /> : <RichTable id='prj-requests' tabKey={shown} title='Project requests' fileName='project-requests' columns={COLS} rows={by[shown]} rowKey={(r) => `${r.source}.${r.id}`} height='h-full' onRowClick={(r) => { setNotice(''); setAt(r); }} mobileRecordFields={['title', 'status', 'kind', 'next', 'who', 'amount']} empty={shown === 'turn' ? 'Nothing waits for you.' : 'No request here.'} />}
        {at && <Detail r={at} onClose={() => setAt(null)} onDone={(m) => { setAt(null); setNotice(m); reload(); }} />}
    </Screen>;
}
function Detail({ r, onClose, onDone }: { r: Row; onClose: () => void; onDone: (m: string) => void }) {
    const here = HERE.includes(r.source), { data: d, error } = useLoad(() => (here ? callBackend<One>('/api/org/prj/requests/get', { id: r.id }) : Promise.resolve(null)), [r.id]), [act, setAct] = useState<Action | null>(null), [note, setNote] = useState(''), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [all, setAll] = useState(false);
    const ready = !!act && (!act.needed || note.trim().length >= 10) && (!act.confirm || sure), send = async () => { if (!act) return; setBusy(true); setProblem(''); try { await callBackend(`/api/org/${act.route}`, { ...act.body, note, confirm: act.confirm ? sure : true }); onDone(act.key === 'return' ? `Returned to ${d?.editor || 'its editor'}.` : act.key === 'reject' ? 'Rejected.' : 'Recorded.'); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    const icon = { approve: Check, return: CornerUpLeft, reject: X } as Record<string, typeof Check>;
    return <Sheet title={r.title} onClose={onClose} footer={act ? <><Button className='flex-1' variant='secondary' onClick={() => { setAct(null); setProblem(''); }}>Back</Button><Button className='flex-1' variant={act.tone === 'danger' ? 'danger' : 'primary'} busy={busy} disabled={!ready} onClick={() => void send()}>{act.label}</Button></>
        : d && d.actions.length ? <div className='grid w-full grid-cols-3 gap-2'>{d.actions.map((a) => { const I = icon[a.key] ?? Check; return <Button key={a.key} className={d.actions.length < 3 && a.key === 'approve' ? 'col-span-2' : ''} variant={a.tone} onClick={() => { setAct(a); setNote(''); setSure(false); }}><I className='h-4 w-4 shrink-0' /> {a.label}</Button>; })}</div>
            : <Button className='w-full' variant={r.turn ? 'primary' : 'secondary'} onClick={() => open(r)}>{r.returned && r.turn ? 'Open to correct' : r.turn ? 'Open to do my step' : 'Open'} <ChevronRight className='h-4 w-4' /></Button>}>
        {act ? <div className='space-y-3'><p className='text-sm text-soft'>{act.key === 'return' ? `It goes back to ${d?.editor || 'its editor'}. When it is corrected it comes back to you.` : `${r.kind}${r.amount ? `, ${money(Math.round(r.amount), r.currency)}` : ''}`}</p>{problem && <Alert tone='error'>{problem}</Alert>}
            <TextArea label={`${act.comment}${act.needed ? ' *' : ''}`} rows={3} value={note} maxLength={1000} hint={act.needed && note.trim().length < 10 ? 'At least 10 characters' : undefined} onChange={(e) => setNote(e.target.value)} />
            <RequestFiles owner={r.id} />
            {act.confirm && <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label={act.confirm} checked={sure} onChange={setSure} /><span>{act.confirm}</span></div>}{d?.alone && <p className='text-xs text-soft'>You take this step alone because this is a test. It is recorded.</p>}</div>
        : <>
            <div className='flex flex-wrap items-center gap-2'><Badge tone={r.turn ? 'warn' : r.returned ? 'danger' : r.tone}>{r.turn ? 'Your turn' : r.returned ? 'Returned' : r.status}</Badge>{r.test && <Badge>Test</Badge>}<span className='text-xs text-soft'>{r.kind}, {r.id}</span></div>
            {r.amount > 0 && <p className='text-2xl font-bold tabular-nums text-ink'>{money(Math.round(r.amount), r.currency)}</p>}
            {r.open && <div className='rounded-2xl border border-line bg-page p-3 text-sm'><p className='text-xs text-muted'>Next</p><p className='font-semibold text-ink'>{r.next || d?.why || r.status}</p>{r.who && <p className='text-soft'>{r.who}</p>}</div>}
            {error && <Alert tone='error'>{error}</Alert>}{here && !d && !error && <Spinner />}
            {d?.returnReason && <Alert tone='warn'>Returned: {d.returnReason}</Alert>}{d?.changed && <Alert tone='warn'>The amount changed from {money(d.changed.from, r.currency)} to {money(d.changed.to, r.currency)} after {d.changed.after.join(', ')} approved.</Alert>}
            {d && <div className='space-y-2'>{d.facts.map(([l, v]) => <div key={l}><p className='text-xs text-muted'>{l}</p><p className='whitespace-pre-line break-words text-sm text-ink'>{v}</p></div>)}</div>}
            <Facts rows={[['Asked by', r.byName], ['Asked on', r.at ? new Date(r.at).toLocaleDateString() : ''], ['Project', r.project]].filter(([, v]) => v) as Array<[string, string]>} />
            {here && <RequestFiles owner={r.id} />}
            {d && d.history.length > 0 && <div><p className='text-sm font-semibold text-ink'>Comments and steps</p><ul className='divide-y divide-line'>{d.history.slice(0, all ? 30 : 4).map((h, i) => <li key={i} className='py-2 text-sm'><p className='text-ink'>{cap(h.action)}</p>{h.note && <p className='break-words text-soft'>{h.note}</p>}<p className='text-xs text-muted'>{h.byName}, {new Date(h.at).toLocaleString()}</p></li>)}</ul>{d.history.length > 4 && !all && <button type='button' className='min-h-11 text-sm font-semibold text-brand' onClick={() => setAll(true)}>Show all</button>}</div>}
            {d && d.actions.length > 0 && <Button className='w-full' variant='secondary' onClick={() => open(r)}><ExternalLink className='h-4 w-4' /> See everything</Button>}
        </>}
    </Sheet>;
}
