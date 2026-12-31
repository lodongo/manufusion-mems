import { useEffect, useState } from 'react';
import { BellRing, Check, Loader2 } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { Alert } from '../../components/ui';
import { Button } from '../../admin/kit';
import { messageOf } from '../../components/screen';
import Sheet from '../../components/Sheet';

// How the workspace looks (to-do, chat, email, calendar, notes) and where it starts. Each person chooses.

export type LookName = 'bright' | 'calm' | 'phone';
export type Start = 'today' | 'tools' | 'last';
export interface Look { look: LookName; start: Start }
const KEY = 'mems.workspace.look', EVENT = 'mems.look';
const stored = (): Look => { try { const x = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Look>; return { look: x.look === 'calm' || x.look === 'phone' ? x.look : 'bright', start: x.start === 'tools' || x.start === 'last' ? x.start : 'today' }; } catch { return { look: 'bright', start: 'today' }; } };
let now = stored(), read = false;
const apply = (l: Look) => { now = l; document.documentElement.dataset.memsLook = l.look; try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* It is kept on the server too. */ } window.dispatchEvent(new Event(EVENT)); };
document.documentElement.dataset.memsLook = now.look;
export function useLook() {
    const [l, set] = useState(now);
    useEffect(() => { const f = () => set(now); window.addEventListener(EVENT, f); if (!read) { read = true; callBackend<Look>('/api/org/workflow/look/get').then(apply).catch(() => { read = false; }); } return () => window.removeEventListener(EVENT, f); }, []);
    return { ...l, save: async (next: Look) => { const was = now; apply(next); try { await callBackend('/api/org/workflow/look/save', { ...next }); } catch (e) { apply(was); throw e; } } };
}

// ----- Notifications on the phone -----

const bytes = (s: string) => Uint8Array.from(atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const text = (b: ArrayBuffer | null) => (b ? btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');
const can = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const device = () => `${/iphone|ipad/i.test(navigator.userAgent) ? 'iPhone or iPad' : /android/i.test(navigator.userAgent) ? 'Android phone' : 'Computer'}, ${/edg\//i.test(navigator.userAgent) ? 'Edge' : /firefox/i.test(navigator.userAgent) ? 'Firefox' : /chrome|crios/i.test(navigator.userAgent) ? 'Chrome' : 'Safari'}`;
export function PushSwitch() {
    const [on, setOn] = useState<boolean | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [said, setSaid] = useState('');
    useEffect(() => { if (!can()) return; navigator.serviceWorker.getRegistration('/mems-push.js').then((r) => r?.pushManager.getSubscription()).then((s) => setOn(!!s && Notification.permission === 'granted')).catch(() => setOn(false)); }, []);
    if (!can()) return <p className='text-sm text-soft'>{/iphone|ipad/i.test(navigator.userAgent) ? 'On an iPhone, add MEMS to the Home Screen first and open it from there. Then switch notifications on here.' : 'Notifications work when MEMS is open in Chrome, Edge, Firefox or Safari. The installed Android app shows them after its next version.'}</p>;
    const go = async () => {
        setBusy(true); setError(''); setSaid('');
        try {
            const reg = await navigator.serviceWorker.register('/mems-push.js'); const had = await reg.pushManager.getSubscription();
            if (on) { if (had) { await callBackend('/api/org/workflow/push/unsubscribe', { endpoint: had.endpoint }); await had.unsubscribe(); } setOn(false); setSaid('Switched off on this device.'); }
            else {
                if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked for MEMS in this browser. Allow them in its settings and try again.');
                await navigator.serviceWorker.ready; const { key } = await callBackend<{ key: string }>('/api/org/workflow/push/key'); if (had) await had.unsubscribe(); const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
                await callBackend('/api/org/workflow/push/subscribe', { endpoint: s.endpoint, p256dh: text(s.getKey('p256dh')), auth: text(s.getKey('auth')), name: device() }); setOn(true); setSaid('Switched on. You get a first one now.');
            }
        } catch (e) { setError(messageOf(e)); } finally { setBusy(false); }
    };
    return <div className='space-y-2'><Button variant={on ? 'secondary' : 'primary'} className='w-full' disabled={busy || on === null} onClick={() => void go()}>{busy ? <Loader2 className='h-4 w-4 animate-spin' /> : <BellRing className='h-4 w-4' />} {on ? 'Switch notifications off' : 'Switch notifications on'}</Button>{said && <Alert tone='success'>{said}</Alert>}{error && <Alert tone='error'>{error}</Alert>}</div>;
}
/** The browser stops telling the last person when somebody signs out. */
export const forgetPush = () => Promise.race([forget(), new Promise<void>((r) => setTimeout(r, 3000))]);
async function forget() { try { if (!can()) return; const s = await (await navigator.serviceWorker.getRegistration('/mems-push.js'))?.pushManager.getSubscription(); if (s) { await callBackend('/api/org/workflow/push/unsubscribe', { endpoint: s.endpoint }).catch(() => undefined); await s.unsubscribe(); } } catch { /* Signing out goes on. */ } }

const LOOKS: Array<[LookName, string, string]> = [['bright', 'Bright and lively', 'Color for every tool'], ['calm', 'Calm and premium', 'White space and fine lines'], ['phone', 'Like your phone', 'Large titles and round groups']], STARTS: Array<[Start, string]> = [['today', 'Today'], ['tools', 'The tools'], ['last', 'The last tool I used']];
export function LookSheet({ onClose }: { onClose: () => void }) {
    const l = useLook(), [error, setError] = useState(''), set = (x: Partial<Look>) => { setError(''); l.save({ look: l.look, start: l.start, ...x }).catch((e) => setError(messageOf(e))); };
    return <Sheet title='Theme and notifications' onClose={onClose}>
        {error && <Alert tone='error'>{error}</Alert>}
        <p className='text-sm font-semibold text-ink'>Look</p>
        <div className='grid gap-2'>{LOOKS.map(([k, n, h]) => <button key={k} type='button' aria-pressed={l.look === k} onClick={() => set({ look: k })} className={`flex items-center gap-3 rounded-2xl border p-3 text-left ${l.look === k ? 'border-brand ring-1 ring-brand' : 'border-line'}`}><span data-swatch={k} className='ws-swatch' aria-hidden='true'><i /><i /><i /></span><span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-ink'>{n}</span><span className='block text-xs text-muted'>{h}</span></span>{l.look === k && <Check className='h-5 w-5 text-brand' />}</button>)}</div>
        <p className='pt-1 text-sm font-semibold text-ink'>First page</p>
        <div className='divide-y divide-line rounded-2xl border border-line'>{STARTS.map(([k, n]) => <button key={k} type='button' aria-pressed={l.start === k} onClick={() => set({ start: k })} className='flex min-h-12 w-full items-center px-4 text-left text-sm text-ink'><span className='flex-1'>{n}</span>{l.start === k && <Check className='h-5 w-5 text-brand' />}</button>)}</div>
        <p className='pt-1 text-sm font-semibold text-ink'>Notifications on this device</p><PushSwitch />
    </Sheet>;
}
