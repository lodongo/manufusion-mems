import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, CheckCheck, PartyPopper, RefreshCw } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { Alert } from '../../components/ui';
import { Button, Spinner } from '../../admin/kit';
import { Screen, Segmented, messageOf } from '../../components/screen';
import { LazyList } from './PhasePlan';
import { WaitCard, useDecide, type Row } from '../workspace/waiting';

// Projects › Approvals: every project approval that waits for the person who is signed in, and nothing else.

interface Data { rows: Row[]; done: Array<{ id: string; step: string; title: string; at: string; outcome: string; link: string }> }
type View = 'approve' | 'work' | 'done';
export default function Approvals() {
    const [data, setData] = useState<Data | null>(null), [error, setError] = useState(''), [view, setView] = useState<View>('approve'), [project, setProject] = useState(''), [picked, setPicked] = useState<string[]>([]), [said, setSaid] = useState(''), [busy, setBusy] = useState(false);
    const load = useCallback(async () => { setBusy(true); try { setData(await callBackend<Data>('/api/org/prj/approvals/list')); setError(''); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); } }, []);
    useEffect(() => { void load(); }, [load]);
    const d = useDecide((s) => { setSaid(s); setPicked([]); void load(); }), all = useMemo(() => data?.rows ?? [], [data]), projects = [...new Map(all.filter((r) => r.project).map((r) => [r.project, r.projectName || r.project])).entries()], here = all.filter((r) => !project || r.project === project), approve = here.filter((r) => r.decide), work = here.filter((r) => !r.decide), rows = view === 'approve' ? approve : work;
    const easy = (r: Row) => !r.money && r.actions.some((a) => a.key === 'approve' && !a.needed), chosen = approve.filter((r) => picked.includes(r.id) && easy(r)), simple = approve.filter(easy);
    return <Screen title='Approvals' actions={<><button type='button' aria-label='My times' title='My times' onClick={() => navigate('organization_home/quick/tat')} className='flex h-11 w-11 items-center justify-center rounded-xl border border-line text-soft'><BarChart3 className='h-5 w-5' /></button><button type='button' aria-label='Refresh' onClick={() => void load()} className='flex h-11 w-11 items-center justify-center rounded-xl border border-line text-soft'><RefreshCw className={`h-5 w-5 ${busy ? 'animate-spin' : ''}`} /></button></>}
        toolbar={<Segmented label='What is shown' value={view} onChange={(v) => { setView(v); setPicked([]); }} options={[{ value: 'approve', label: 'To approve', count: approve.length }, { value: 'work', label: 'To do', count: work.length }, { value: 'done', label: 'Done', count: data?.done.length ?? 0 }]} />}>
        <div className='ws mx-auto w-full max-w-3xl space-y-3'>
            {said && <Alert tone='success'>{said}</Alert>}{error && <Alert tone='error'>{error}</Alert>}{!data && !error && <Spinner />}
            {projects.length > 1 && view !== 'done' && <div className='-mx-1 flex gap-2 overflow-x-auto px-1 pb-1'>{[['', 'All projects'], ...projects].map(([k, n]) => <button key={k} type='button' aria-pressed={project === k} onClick={() => setProject(k)} className={`min-h-10 shrink-0 rounded-full border px-4 text-sm ${project === k ? 'border-brand bg-brand text-onbrand' : 'border-line bg-panel text-soft'}`}>{n}</button>)}</div>}
            {data && view === 'approve' && simple.length > 1 && <div className='ws-card sticky top-0 z-10 flex items-center gap-2 p-2 pl-4'><span className='min-w-0 flex-1 text-sm text-soft'>{chosen.length ? `${chosen.length} chosen` : 'Choose several without money'}</span><Button variant='secondary' onClick={() => setPicked(chosen.length === simple.length ? [] : simple.map((r) => r.id))}>{chosen.length === simple.length ? 'None' : 'All'}</Button><Button disabled={!chosen.length} onClick={() => d.decide(chosen, { ...chosen[0].actions.find((a) => a.key === 'approve')!, label: 'Approve', confirm: 'I checked each of them.' })}><CheckCheck className='h-4 w-4' /> Approve</Button></div>}
            {data && view !== 'done' && (rows.length ? <div className='space-y-3'>{rows.map((r) => <WaitCard key={r.id} r={r} onDecide={d.decide} onOpen={d.open} pick={view === 'approve' && simple.length > 1 && easy(r) ? (x) => setPicked((l) => (l.includes(x.id) ? l.filter((y) => y !== x.id) : [...l, x.id])) : undefined} picked={picked.includes(r.id)} />)}</div>
                : <div className='ws-card flex flex-col items-center gap-2 p-8 text-center'><PartyPopper className='h-9 w-9 text-brand' /><p className='font-semibold text-ink'>{view === 'approve' ? 'Nothing waits for your approval' : 'No project work waits for you'}</p></div>)}
            {data && view === 'done' && <div className='ws-card px-4'><LazyList rows={data.done} keyOf={(x) => x.id} empty='Nothing decided in the last 30 days.' body={(x) => <button type='button' onClick={() => navigate(`organization_home/${x.link}`)} className='w-full py-3 text-left'><p className='text-sm font-semibold text-ink'>{x.step}</p><p className='text-sm text-soft'>{x.title}</p><p className='text-xs text-muted'>{new Date(x.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. {x.outcome}</p></button>} /></div>}
            {d.sheets}
        </div>
    </Screen>;
}
