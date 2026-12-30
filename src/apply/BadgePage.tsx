import { useEffect, useState } from 'react';
import { CarFront, RefreshCw } from 'lucide-react';
import { publicPost } from '../lib/backend';
import { Alert, Field } from '../components/ui';
import { Button, Spinner } from '../admin/kit';
import { messageOf } from '../components/screen';
import { Section } from '../org/PoExtras';
import { dayText } from '../org/prj/laborKit';
import { Face, Pill, Standing, type TodayState } from '../org/prj/laborPerson';
import { GateIntro, OnlyYou, SecureFrame } from './SecureGate';

// What a guard sees after scanning a badge. The gate code opens it once, and the next badges open by themselves.

const API = '/api/supplier/work/badge', KEY = 'mems.gate', read = (k: string) => { try { return sessionStorage.getItem(k) ?? ''; } catch { return ''; } }, keep = (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* asked again on the next badge */ } };
interface Seen { locked: false; buyer: string; project: string; work: string; name: string; title: string; company: string; plate: string; number: string; from: string; to: string; picture: string; papers: Array<{ name: string; until: string; ok: boolean }>; checkedAt: string; checkedBy: string; ok: boolean; why: string; state: TodayState; start: string; end: string }
export default function BadgePage({ token }: { token: string }) {
    const [v, setV] = useState<Seen | { locked: true; buyer: string } | null>(null), [dead, setDead] = useState(''), [code, setCode] = useState(''), [name, setName] = useState(() => read(`${KEY}.name`)), [error, setError] = useState(''), [busy, setBusy] = useState(false);
    const open = () => { setBusy(true); setError(''); publicPost<Seen | { locked: true; buyer: string }>(`${API}/open`, { token, session: read(KEY) }).then(setV).catch((e) => setDead(messageOf(e))).finally(() => setBusy(false)); }; useEffect(open, [token]);
    const enter = async () => { setBusy(true); setError(''); try { const r = await publicPost<{ session: string; view: Seen }>(`${API}/code`, { token, code, name }); keep(KEY, r.session); keep(`${KEY}.name`, name); setCode(''); setV(r.view); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); } };
    if (dead) return <SecureFrame issuer='MEMS' title='Access badge'><Standing ok={false} why={dead} /><p className='text-sm text-soft'>It was replaced, or it never was a badge. Do not let the person in with it. Ask the project.</p></SecureFrame>;
    if (!v) return <SecureFrame issuer='MEMS' title='Access badge'><Spinner /></SecureFrame>;
    if (v.locked) return <SecureFrame issuer={v.buyer} title='Access badge'>{error && <Alert tone='error'>{error}</Alert>}<GateIntro heading='Enter the gate code'>The project gives it to the guards. You enter it once, then every badge opens on this phone for 12 hours.</GateIntro><Field label='Your name' maxLength={80} autoComplete='name' value={name} onChange={(e) => setName(e.target.value)} /><Field label='Gate code' inputMode='numeric' autoComplete='off' maxLength={9} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))} /><Button className='h-14 w-full text-base' busy={busy} disabled={code.length !== 8 || name.trim().length < 3} onClick={() => void enter()}>Open the badge</Button><OnlyYou>Every scan is recorded with your name.</OnlyYou></SecureFrame>;
    return <SecureFrame issuer={v.buyer} title={v.name} note={`${v.title}, ${v.company}`} footer={<Button variant='secondary' className='w-full' busy={busy} onClick={open}><RefreshCw className='h-4 w-4' /> Check again</Button>}>
        <Standing ok={v.ok} why={v.why.replace(`${v.name}: `, '')} /><Pill s={v.state} big />{v.start && <p className='text-center text-sm tabular-nums text-soft'>Today {v.start}{v.end ? ` to ${v.end}` : ', still on site'}</p>}<div className='flex justify-center'><Face src={v.picture} name={v.name} size={190} /></div>{v.plate && <p className='mx-auto flex w-fit items-center gap-2 rounded-lg border-2 border-ink px-4 py-1.5 font-mono text-xl font-bold tracking-widest text-ink'><CarFront aria-hidden className='h-5 w-5' />{v.plate}</p>}
        <Section title='Compare with the person'><dl className='grid grid-cols-2 gap-x-3 gap-y-2 text-sm'>{[['Name', v.name], ['Title', v.title], ['Company', v.company], ['Pass number', v.number], ['Project', v.project], ['Work', v.work], ['Allowed', `${dayText(v.from)}${v.to ? ` to ${dayText(v.to)}` : ''}`], ['Checked', `${new Date(v.checkedAt).toLocaleTimeString()}, ${v.checkedBy}`]].map(([k, x]) => <div key={k} className='min-w-0'><dt className='text-xs text-soft'>{k}</dt><dd className='break-words text-ink'>{x}</dd></div>)}</dl></Section>
        {v.papers.length > 0 && <Section title='Safety papers'><ul className='divide-y divide-line text-sm'>{v.papers.map((p) => <li key={p.name} className='flex justify-between gap-3 py-2'><span className='text-ink'>{p.name}</span><span className='font-semibold' style={{ color: p.ok ? '#16a34a' : '#dc2626' }}>{p.until ? `${p.ok ? 'Until' : 'Expired'} ${dayText(p.until)}` : 'Missing'}</span></li>)}</ul></Section>}
    </SecureFrame>;
}
