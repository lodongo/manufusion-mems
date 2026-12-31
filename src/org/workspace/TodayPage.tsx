import { useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, CheckCircle2, Flame, MessageCircle, PartyPopper } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { Alert } from '../../components/ui';
import { Spinner } from '../../admin/kit';
import { navigate } from '../../lib/route';
import { Ring } from './charts';
import { WaitCard, useDecide, useWaiting } from './waiting';
import { TOOLS, toolRoute } from './tools';

// The first page: what waits, what the day holds, and every tool one tap away.

interface Event { id: string; title: string; startsAt: string; endsAt: string; recurrence: string }
const falls = (e: Event, d: Date) => { const s = new Date(e.startsAt), a = new Date(s.getFullYear(), s.getMonth(), s.getDate()).getTime(), n = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - a) / 86_400_000); return n >= 0 && (e.recurrence === 'daily' || (e.recurrence === 'weekly' && n % 7 === 0) || (e.recurrence === 'monthly' && s.getDate() === d.getDate()) || (e.recurrence === 'none' && (n === 0 || new Date(e.endsAt).getTime() >= d.getTime()))); };
export function ToolGrid({ badges = {} }: { badges?: Record<string, number> }) {
    return <div className='grid grid-cols-4 gap-2.5'>{TOOLS.map((t) => <button key={t.value} type='button' onClick={() => navigate(toolRoute(t.value))} className='ws-card ws-tap relative flex min-h-[88px] flex-col items-center justify-center gap-1.5 p-2'><span className='ws-ic' style={{ ['--t' as string]: t.tone }}><t.icon className='h-5 w-5' /></span><span className='text-xs font-semibold text-ink'>{t.label}</span>{!!badges[t.value] && <span className='absolute right-2 top-2 min-w-5 rounded-full bg-danger px-1.5 text-center text-[11px] font-bold leading-5 text-white'>{badges[t.value]}</span>}</button>)}</div>;
}
export default function TodayPage() {
    const { data, error, reload } = useWaiting(), [events, setEvents] = useState<Event[]>([]), [said, setSaid] = useState(''), [all, setAll] = useState(false), d = useDecide((s) => { setSaid(s); reload(); });
    useEffect(() => { callBackend<{ events: Event[] }>('/api/org/mail/calendar/list').then((r) => setEvents(r.events.filter((e) => falls(e, new Date())).sort((a, b) => a.startsAt.slice(11).localeCompare(b.startsAt.slice(11))))).catch(() => undefined); }, []);
    if (error && !data) return <Alert tone='error'>{error}</Alert>; if (!data) return <Spinner />;
    const over = data.rows.filter((r) => r.late).length, due = data.rows.filter((r) => !r.late && r.due.slice(0, 10) <= data.today).length, list = data.rows.slice(0, all ? 100 : 3), hour = new Date().getHours();
    return <div className='space-y-4 pb-6'>
        <section className='ws-hero flex items-center gap-4 p-5'>
            <div className='min-w-0 flex-1'><p className='text-sm opacity-80'>{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</p><h1 className='text-2xl font-bold'>{hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}</h1>
                <p className='mt-1 text-sm opacity-90'>{data.rows.length ? `${data.rows.length} waiting${over ? `, ${over} late` : ''}${due ? `, ${due} due today` : ''}` : 'Everything is done'}</p>
                <div className='mt-3 flex flex-wrap gap-2 text-xs font-semibold'><span className='ws-pill'><CheckCircle2 className='h-3.5 w-3.5' /> {data.done} done today</span>{data.tat.streak > 1 && <span className='ws-pill'><Flame className='h-3.5 w-3.5' /> {data.tat.streak} in a row on time</span>}</div></div>
            <button type='button' aria-label='My times' onClick={() => navigate('organization_home/quick/tat')} className='rounded-full bg-panel p-1.5'><Ring pct={data.tat.pct} note='on time' target={data.target} size={104} /></button>
        </section>
        {said && <Alert tone='success'>{said}</Alert>}
        <ToolGrid badges={{ todo: data.rows.length }} />
        <section className='space-y-3'><div className='flex items-center justify-between'><h2 className='text-lg font-bold text-ink'>Waiting for you</h2>{data.rows.length > 3 && <button type='button' onClick={() => setAll(!all)} className='flex min-h-11 items-center gap-1 text-sm font-semibold text-brand'>{all ? 'Fewer' : `All ${data.rows.length}`} <ArrowRight className='h-4 w-4' /></button>}</div>
            {list.map((r) => <WaitCard key={r.id} r={r} compact onDecide={d.decide} onOpen={d.open} />)}
            {!list.length && <div className='ws-card flex items-center gap-3 p-5'><PartyPopper className='h-7 w-7 text-brand' /><p className='font-semibold text-ink'>Nothing waits for you.</p></div>}</section>
        {events.length > 0 && <section className='space-y-2'><h2 className='text-lg font-bold text-ink'>Meetings today</h2><div className='ws-card divide-y divide-line px-4'>{events.slice(0, 6).map((e) => <button key={e.id} type='button' onClick={() => navigate('organization_home/quick/calendar')} className='flex min-h-14 w-full items-center gap-3 text-left'><CalendarDays className='h-5 w-5 shrink-0 text-brand' /><span className='min-w-0 flex-1 truncate text-sm font-semibold text-ink'>{e.title}</span><span className='text-sm tabular-nums text-soft'>{new Date(e.startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></button>)}</div></section>}
        <button type='button' onClick={() => navigate(`organization_home/quick/chat/${data.roomId}`)} className='ws-card ws-tap flex w-full items-center gap-3 p-4 text-left'><span className='ws-ic' style={{ ['--t' as string]: '#059669' }}><MessageCircle className='h-5 w-5' /></span><span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-ink'>Your personal reminder</span><span className='block text-xs text-muted'>Ask what waits, or approve by writing</span></span><ArrowRight className='h-4 w-4 text-muted' /></button>
        {d.sheets}
    </div>;
}
