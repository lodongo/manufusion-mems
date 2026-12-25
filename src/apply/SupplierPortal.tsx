import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, LogOut } from 'lucide-react';
import { publicPost } from '../lib/backend';
import { navigate } from '../lib/route';
import { hintPortal, holdSession, portalHint, portalSession, setPortalSession, type PortalSession } from '../lib/supplierSession';
import { Alert, Field } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { Badge, Button, Spinner } from '../admin/kit';
import { Segmented, messageOf } from '../components/screen';
import { bandColor } from '../org/AgreementScorecard';
import { GateIntro, OnlyYou } from './SecureGate';
import type { Score } from '../shared/supplierScore';

// The supplier portal: one sign-in to everything between a supplier and one organization. Every invitation or document
// still asks for its own code before it opens.

const API = '/api/supplier/portal';
interface Work { key: string; kind: string; ref: string; label: string; title: string; status: string; date: string; due: string; todo: string; late: boolean; opens: string; amount: number | null; currency: string }
interface Home { buyer: string; supplier: string; name: string; test: boolean; performance: boolean; items: Work[]; paused: boolean }
interface Perf { score: Score; before: number | null; trend: Array<{ month: string; score: number | null }> }
type Tab = 'todo' | 'all' | 'performance';
const day = (v: string) => (v ? new Date(v).toLocaleDateString() : '');
const money = (n: number | null, c: string) => (n === null ? '' : `${c} ${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`.trim());

function SignIn({ portal, onIn, ended }: { portal: string; onIn: (s: PortalSession) => void; ended: string }) {
    const hint = portalHint(portal);
    const [info, setInfo] = useState<{ buyer: string; open: boolean } | null>(null), [error, setError] = useState(ended), [email, setEmail] = useState(hint?.email ?? ''), [code, setCode] = useState(hint?.code ?? ''), [asked, setAsked] = useState(!!hint), [busy, setBusy] = useState(false);
    useEffect(() => { publicPost<{ buyer: string; open: boolean }>(`${API}/info`, { portal }).then(setInfo).catch((e) => setError(messageOf(e))); }, [portal]);
    const act = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); } };
    const send = () => act(async () => { setCode(''); await publicPost(`${API}/code`, { portal, email: email.trim() }); setAsked(true); });
    const enter = () => act(async () => { const r = await publicPost<{ session: string }>(`${API}/verify`, { portal, email: email.trim(), code }); hintPortal(null); onIn({ portal, email: email.trim(), session: r.session }); });
    return (
        <div className='flex h-[100dvh] flex-col bg-page text-ink'>
            <header className='shrink-0 border-b border-line p-4'><div className='mx-auto max-w-md'><p className='truncate text-xs text-brandsoft'>{info?.buyer ?? 'MEMS'}</p><h1 className='text-lg font-semibold'>Supplier portal</h1></div></header>
            <main className='min-h-0 flex-1 overflow-y-auto'><div className='mx-auto max-w-md space-y-4 p-6'>
                {error && <Alert tone='error'>{error}</Alert>}
                {!info ? !error && <Spinner /> : !info.open ? <Alert tone='warn'>{info.buyer} has closed its supplier portal for now. The links in your emails still work.</Alert> : <>
                    <GateIntro heading='Sign in'>{asked ? 'If this address has access, a code is on its way. It works for 10 minutes.' : `Use the email address that ${info.buyer} gave access to.`}</GateIntro>
                    <Field label='Email' type='email' autoComplete='email' maxLength={120} value={email} onChange={(e) => { setEmail(e.target.value); setAsked(false); }} />
                    {asked && <Field label='Code from the email' inputMode='numeric' autoComplete='one-time-code' maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />}
                    {asked ? <><Button className='w-full' busy={busy} disabled={code.length !== 6} onClick={() => void enter()}>Sign in</Button>{!hint && <Button className='w-full' variant='secondary' disabled={busy} onClick={() => void send()}>Send a new code</Button>}</>
                        : <Button className='w-full' busy={busy} disabled={!/^\S+@\S+\.\S{2,}$/.test(email.trim())} onClick={() => void send()}>Send me a code</Button>}
                    <OnlyYou>You see only what is between your company and {info.buyer}.</OnlyYou>
                </>}
            </div></main>
        </div>
    );
}

function Performance({ me, onError }: { me: PortalSession; onError: (e: unknown) => void }) {
    const [d, setD] = useState<Perf | null>(null);
    useEffect(() => { publicPost<Perf>(`${API}/performance`, { ...me }).then(setD).catch(onError); }, [me.session]);
    if (!d) return <Spinner />;
    const s = d.score, change = s.score !== null && d.before !== null ? Math.round((s.score - d.before) * 10) / 10 : null;
    return (
        <div className='space-y-3'>
            <section className='rounded-2xl border border-line bg-panel p-4'>
                <div className='flex items-end justify-between gap-3'><div><p className='text-xs text-muted'>Your score, last 12 months</p><p className='text-4xl font-bold' style={{ color: bandColor(s.band) }}>{s.score ?? '–'}</p></div>{change !== null && <p className='text-sm text-soft'>{change > 0 ? '+' : ''}{change} on the year before</p>}</div>
                {s.score === null && <p className='text-sm text-soft'>Nothing to measure yet.</p>}
                <div className='mt-4 flex h-20 items-end gap-2' role='img' aria-label={`Score by month: ${d.trend.map((t) => `${t.month} ${t.score ?? 'none'}`).join(', ')}`}>{d.trend.map((t) => <div key={t.month} className='flex h-full flex-1 flex-col justify-end gap-1 text-center'><div className='rounded-t bg-brand/70' style={{ height: `${Math.max(2, (t.score ?? 0) * 0.55)}px` }} /><span className='text-[10px] text-muted'>{new Date(`${t.month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'short' })}</span></div>)}</div>
            </section>
            <section className='rounded-2xl border border-line bg-panel px-4'>
                <ul className='divide-y divide-line'>{s.kpis.map((k) => (
                    <li key={k.key} className='space-y-1 py-3'>
                        <div className='flex items-baseline justify-between gap-3'><span className='text-sm font-medium text-ink'>{k.label}</span><span className='shrink-0 text-sm font-semibold tabular-nums' style={{ color: bandColor(k.band) }}>{k.pct === null ? 'No data' : `${k.pct}%`}</span></div>
                        <div className='h-2 overflow-hidden rounded-full bg-line'>{k.pct !== null && <div className='h-full rounded-full' style={{ width: `${k.pct}%`, background: bandColor(k.band) }} />}</div>
                        <p className='text-xs text-muted'>Target {k.target}%{k.count ? `, ${k.count} record(s)` : ''}</p>
                    </li>
                ))}</ul>
            </section>
        </div>
    );
}

export default function SupplierPortal({ portal }: { portal: string }) {
    const [me, setMe] = useState<PortalSession | null>(() => (portalHint(portal) ? null : portalSession(portal)));
    const [home, setHome] = useState<Home | null>(null), [error, setError] = useState(''), [ended, setEnded] = useState(''), [tab, setTab] = useState<Tab>('todo'), [busy, setBusy] = useState('');
    const failed = (e: unknown) => { const m = messageOf(e); if (/session has ended/i.test(m)) { setPortalSession(null); setMe(null); setHome(null); setEnded(m); } else setError(m); };
    useEffect(() => { if (me) publicPost<Home>(`${API}/load`, { ...me }).then(setHome).catch(failed); }, [me]);
    const open = async (w: Work) => {
        if (!me || !w.opens) return;
        setBusy(w.key); setError('');
        try {
            const r = await publicPost<{ page: string; token: string; session: string; code: string; sentTo: string }>(`${API}/open`, { ...me, key: w.key });
            holdSession({ token: r.token, session: r.session, code: r.code || undefined, sentTo: r.sentTo, back: `supplier-portal/${portal}`, backLabel: 'Back to the portal' });
            navigate(`${r.page}/${r.token}`);
        } catch (e) { failed(e); } finally { setBusy(''); }
    };
    const leave = async () => { if (me) await publicPost(`${API}/signout`, { ...me }).catch(() => undefined); setPortalSession(null); setMe(null); setHome(null); setEnded(''); };
    const cols = useMemo<Array<Column<Work>>>(() => [
        { key: 'label', label: 'Kind', value: (w) => w.label }, { key: 'ref', label: 'Number', value: (w) => (['conduct', 'renew'].includes(w.kind) ? '' : w.ref) }, { key: 'title', label: 'What', value: (w) => w.title },
        { key: 'status', label: 'Status', value: (w) => w.status, render: (w) => <Badge tone={w.late ? 'danger' : w.todo ? 'warn' : 'muted'}>{w.status}</Badge> },
        { key: 'date', label: 'Date', type: 'date', value: (w) => w.date, render: (w) => day(w.date) }, { key: 'due', label: 'Due', type: 'date', value: (w) => w.due, render: (w) => day(w.due) },
        { key: 'amount', label: 'Amount', type: 'number', value: (w) => w.amount, render: (w) => money(w.amount, w.currency) }, { key: 'currency', label: 'Currency', value: (w) => w.currency, hidden: true },
    ], []);
    if (!me) return <SignIn portal={portal} ended={ended} onIn={(s) => { setPortalSession(s); setEnded(''); setMe(s); }} />;
    const todo = (home?.items ?? []).filter((w) => w.todo);
    return (
        <div className='flex h-[100dvh] flex-col bg-page text-ink'>
            <header className='shrink-0 space-y-3 border-b border-line p-3'>
                <div className='mx-auto flex max-w-4xl items-center gap-3'><div className='min-w-0 flex-1'><p className='truncate text-xs text-brandsoft'>{home?.buyer ?? ''}</p><h1 className='truncate text-lg font-semibold'>{home?.supplier ?? 'Supplier portal'}</h1></div>{home?.test && <Badge tone='danger'>TEST</Badge>}<Button variant='secondary' onClick={() => void leave()} aria-label='Sign out'><LogOut className='h-4 w-4' /></Button></div>
                {home && <div className='mx-auto max-w-4xl'><Segmented label='Portal sections' value={tab} onChange={setTab} options={[{ value: 'todo' as Tab, label: 'To do', count: todo.length }, { value: 'all' as Tab, label: 'All work', count: home.items.length }, ...(home.performance ? [{ value: 'performance' as Tab, label: 'Performance' }] : [])]} /></div>}
            </header>
            <main className='min-h-0 flex-1 overflow-y-auto overscroll-contain'><div className='mx-auto max-w-4xl space-y-3 p-3'>
                {error && <Alert tone='error'>{error}</Alert>}
                {home?.paused && <Alert tone='warn'>{home.buyer} has paused new purchases from your company.</Alert>}
                {!home ? !error && <Spinner /> : tab === 'performance' ? <Performance me={me} onError={failed} /> : tab === 'all' ? (
                    <RichTable id='supplier.portal.work' title='All work' columns={cols} rows={home.items} rowKey={(w) => w.key} onRowClick={(w) => void open(w)} fileName='my-work' height='h-[calc(100dvh-10.5rem)]' empty='Nothing yet.' />
                ) : todo.length === 0 ? <p className='p-6 text-center text-sm text-soft'>Nothing is waiting for you.</p> : (
                    <ul className='space-y-3'>{todo.map((w) => (
                        <li key={w.key}><button type='button' disabled={!!busy || !w.opens} onClick={() => void open(w)} className='flex min-h-16 w-full items-center gap-3 rounded-2xl border border-line bg-panel p-4 text-left active:bg-page disabled:opacity-60'>
                            <span className='min-w-0 flex-1'><span className='block text-base font-semibold text-ink'>{w.todo}</span><span className='block truncate text-sm text-soft'>{w.title}</span><span className={`block text-xs ${w.late ? 'text-red-400' : 'text-muted'}`}>{[w.label, ['conduct', 'renew'].includes(w.kind) ? '' : w.ref, w.due ? `${w.late ? 'was due' : 'due'} ${w.kind === 'quote' ? new Date(w.due).toLocaleString() : day(w.due)}` : ''].filter(Boolean).join(' · ')}</span></span>
                            {busy === w.key ? <Spinner /> : <ChevronRight className='h-5 w-5 shrink-0 text-muted' />}
                        </button></li>
                    ))}</ul>
                )}
            </div></main>
        </div>
    );
}
