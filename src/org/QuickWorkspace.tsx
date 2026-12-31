import { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowLeft, LayoutGrid, Palette } from 'lucide-react';
import { Spinner } from '../admin/kit';
import { QuickNotepad } from './QuickPersonal';
import QuickActions from './QuickActions';
import QuickGemba from './QuickGemba';
import QuickChat from './QuickChat';
import QuickCalendar from './QuickCalendar';
import ChatPolicyGate from './ChatPolicyGate';
import { leaveQuick } from './quickNavigation';
import { LookSheet, useLook } from './workspace/look';
import { TOOLS, toolRoute } from './workspace/tools';
import TodayPage, { ToolGrid } from './workspace/TodayPage';
import { useWaiting } from './workspace/waiting';

// The workspace behind the lightning button. Leaving a tool saves what was being written.

const TatPage = lazy(() => import('./workspace/TatPage'));
const LAST = 'mems.workspace.last', BAR = ['today', 'todo', 'chat', 'calendar'];
function returnPage(uid: string) {
    try {
        const stored = sessionStorage.getItem('mems.quick.return.' + uid) || '';
        if ((stored.startsWith('organization_home') || stored.startsWith('organization_admin')) && !stored.includes('/quick')) return stored;
    } catch { /* Return home if there is no saved originating page. */ }
    return 'organization_home';
}
export default function QuickWorkspace({ mode: asked, id, uid }: { mode?: string; id?: string; uid: string }) {
    const { start } = useLook(), [theme, setTheme] = useState(false), { data } = useWaiting(asked !== 'chat');
    let last = 'today'; try { last = localStorage.getItem(LAST) || 'today'; } catch { /* Today is fine. */ }
    const mode = asked || (start === 'last' && TOOLS.some((t) => t.value === last) && last !== 'mail' ? last : start === 'tools' ? 'tools' : 'today'), active = TOOLS.find((t) => t.value === mode), exit = () => leaveQuick(returnPage(uid));
    useEffect(() => { if (asked && TOOLS.some((t) => t.value === asked)) try { localStorage.setItem(LAST, asked); } catch { /* It only opens on Today next time. */ } }, [asked]);
    if (mode === 'chat') return <div className='fixed inset-0 z-40 flex h-[100dvh] w-full flex-col overflow-hidden bg-page text-ink' aria-label='Full-screen Chat'><ChatPolicyGate><QuickChat uid={uid} roomId={id} /></ChatPolicyGate></div>;
    return <div className='ws ws-page fixed inset-0 z-40 flex h-[100dvh] w-full flex-col overflow-hidden text-ink' aria-label='Workspace'>
        <header className='ws-head z-10 shrink-0 px-3 pt-[env(safe-area-inset-top)] sm:px-6'><div className='mx-auto flex min-h-14 w-full max-w-5xl items-center gap-2'>
            <button type='button' onClick={exit} aria-label='Save and leave' className='flex h-11 w-11 shrink-0 items-center justify-center rounded-full'><ArrowLeft className='h-5 w-5' /></button>
            <h1 className='ws-title min-w-0 flex-1 truncate'>{active?.label ?? 'Workspace'}</h1>
            <button type='button' onClick={() => setTheme(true)} aria-label='Theme and notifications' title='Theme and notifications' className='flex h-11 w-11 shrink-0 items-center justify-center rounded-full'><Palette className='h-5 w-5' /></button>
        </div></header>
        <main className='min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-6'><div className='mx-auto w-full max-w-5xl'>
            {mode === 'todo' ? <QuickActions uid={uid} /> : mode === 'notepad' ? <QuickNotepad uid={uid} /> : mode === 'gemba' ? <QuickGemba uid={uid} id={id} /> : mode === 'calendar' ? <QuickCalendar uid={uid} /> : mode === 'tat' ? <Suspense fallback={<Spinner />}><TatPage /></Suspense> : mode === 'tools' ? <ToolGrid badges={{ todo: data?.rows.length ?? 0 }} /> : <TodayPage />}
        </div></main>
        <nav aria-label='Workspace tools' className='ws-bar z-10 shrink-0 px-2 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1'><div className='mx-auto grid w-full max-w-2xl grid-cols-5'>
            {[...TOOLS.filter((t) => BAR.includes(t.value)), { value: 'tools', label: 'More', icon: LayoutGrid, tone: '#64748b' }].map((t) => { const on = mode === t.value || (t.value === 'tools' && !BAR.includes(mode)), late = t.value === 'todo' ? data?.rows.length ?? 0 : 0; return <button key={t.value} type='button' aria-current={on ? 'page' : undefined} onClick={() => leaveQuick(toolRoute(t.value))} className={`ws-tab ${on ? 'is-on' : ''}`} style={{ ['--t' as string]: t.tone }}><span className='relative'><t.icon className='h-[22px] w-[22px]' />{late > 0 && <span className='absolute -right-3 -top-1.5 min-w-[18px] rounded-full bg-danger px-1 text-center text-[10px] font-bold leading-[18px] text-white'>{late > 99 ? '99+' : late}</span>}</span><span>{t.label}</span></button>; })}
        </div></nav>
        {theme && <LookSheet onClose={() => setTheme(false)} />}
    </div>;
}
