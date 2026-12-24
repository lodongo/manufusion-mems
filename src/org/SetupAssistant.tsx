import { useState } from 'react';
import { CheckCircle2, CircleAlert, Mail } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, SelectField } from '../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { Screen, messageOf, useConfirm } from '../components/screen';
import { fmtDate } from '../admin/format';
import { Section } from './PoExtras';

// What procurement still needs, prepared by MEMS from the live records. A person confirms each group once.

const API = '/api/org/procurement/assistant';
interface Sup { id: string; name: string; email: boolean; sentAt: string; declared?: number }
interface Out {
    duties: Array<{ id: string; name: string; about: string; holders: number; options: Array<{ code: string; title: string; people: number; fits: boolean }>; suggested: string }>; canRoles: boolean; canSuppliers: boolean;
    unsigned: Sup[]; owners: Sup[]; bank: Sup[]; lists: Array<{ key: string; name: string; count: number; loadedAt: string; stale: boolean; error: string }>; ledger: Array<{ entity: string; missing: string[] }>; mailer: boolean; publicPage: boolean; me: string; sealKey: boolean;
}
const Head = ({ ok, children }: { ok: boolean; children: string }) => <Badge tone={ok ? 'brand' : 'warn'}>{children}</Badge>;

function Duties({ d, onDone, setProblem }: { d: Out; onDone: (m: string) => void; setProblem: (m: string) => void }) {
    const open = d.duties.filter((x) => !x.holders), [pick, setPick] = useState<Record<string, string>>(() => Object.fromEntries(open.map((x) => [x.id, x.suggested]))), confirm = useConfirm();
    const chosen = open.filter((x) => pick[x.id]), title = (x: Out['duties'][number]) => x.options.find((o) => o.code === pick[x.id])?.title ?? '';
    const go = () => confirm.ask({ title: 'Give these duties', message: `${chosen.map((x) => `${x.name}: ${title(x)}`).join('. ')}. Everyone who holds these job roles gets the rights now.`, confirmLabel: 'Give the duties' }, async () => {
        const r = await callBackend<{ done: string[]; failed: Array<{ duty: string; why: string }> }>(`${API}/duties`, { confirm: true, picks: chosen.map((x) => ({ template: x.id, position: pick[x.id] })) });
        if (r.failed.length) setProblem(r.failed.map((f) => `${f.duty}: ${f.why}`).join(' '));
        onDone(r.done.length ? `${r.done.length} duty(ies) given.` : 'No duty was given.');
    });
    return (
        <Section title='Who does what' right={<Head ok={!open.length}>{open.length ? `${open.length} open` : 'Done'}</Head>}>
            {!open.length ? <p className='text-sm text-soft'>Every duty has someone.</p> : <>
                <p className='text-sm text-soft'>MEMS suggests a job role that fits and breaks no separation of duties. Change any of them before you confirm.</p>
                {open.map((x) => { const o = x.options.find((y) => y.code === pick[x.id]); return (
                    <div key={x.id} className='space-y-1 border-b border-line pb-3'>
                        <SelectField label={x.name} value={pick[x.id] ?? ''} disabled={!d.canRoles} hint={x.about} onChange={(e) => setPick({ ...pick, [x.id]: e.target.value })}><option value=''>Not now</option>{x.options.map((y) => <option key={y.code} value={y.code}>{y.title} ({y.people} {y.people === 1 ? 'person' : 'people'}){y.fits ? ', fits' : ''}</option>)}</SelectField>
                        {o && !o.people && <p className='text-xs text-amber-500'>Nobody holds this job role yet.</p>}
                        {!x.options.length && <p className='text-xs text-amber-500'>No job role can take this without breaking the separation of duties. Create one for it.</p>}
                    </div>
                ); })}
                {d.canRoles ? <Button disabled={!chosen.length} onClick={go}>Give {chosen.length} {chosen.length === 1 ? 'duty' : 'duties'}</Button> : <p className='text-xs text-muted'>The organization super admin gives these duties.</p>}
            </>}
            {confirm.sheet}
        </Section>
    );
}
function Suppliers({ d, onDone, setProblem }: { d: Out; onDone: (m: string) => void; setProblem: (m: string) => void }) {
    const all = Array.from(new Map([...d.unsigned, ...d.owners.filter((x) => !x.declared)].map((x) => [x.id, x])).values()), able = all.filter((x) => x.email), [off, setOff] = useState<string[]>([]), confirm = useConfirm(), go = able.filter((x) => !off.includes(x.id)), batch = go.slice(0, 50), declared = d.owners.filter((x) => x.declared);
    return (
        <Section title='Suppliers' right={<Head ok={!all.length && !declared.length}>{all.length ? `${all.length} to write to` : declared.length ? `${declared.length} to accept` : 'Done'}</Head>}>
            {!all.length ? <p className='text-sm text-soft'>Every supplier signed the code of conduct and declared its owners.</p> : <>
                <p className='text-sm text-soft'>Each supplier gets one secure link. There it signs the code of conduct and lists its owners and directors.</p>
                <ul className='max-h-72 divide-y divide-line overflow-y-auto overscroll-contain'>{all.map((x) => <li key={x.id} className='flex min-h-12 items-center justify-between gap-3 text-sm'><span className='min-w-0'><span className='block truncate text-ink'>{x.name}</span><span className='text-xs text-muted'>{!x.email ? 'No email on record' : x.sentAt ? `Last sent ${fmtDate(x.sentAt)}` : 'Not sent yet'}</span></span>{x.email && <Toggle label={`Write to ${x.name}`} checked={!off.includes(x.id)} onChange={(on) => setOff(on ? off.filter((y) => y !== x.id) : [...off, x.id])} />}</li>)}</ul>
                {d.canSuppliers ? <Button disabled={!batch.length || !d.mailer || !d.publicPage} onClick={() => confirm.ask({ title: `Write to ${batch.length} supplier(s)`, message: `${batch.slice(0, 6).map((x) => x.name).join(', ')}${batch.length > 6 ? ` and ${batch.length - 6} more` : ''} receive the email now. It cannot be called back.`, confirmLabel: 'Send now' }, async () => { const r = await callBackend<{ sent: number; failed: Array<{ id: string; why: string }> }>(`${API}/suppliers`, { confirm: true, vendorIds: batch.map((x) => x.id) }); if (r.failed.length) setProblem(r.failed.map((f) => `${f.id}: ${f.why}`).join(' ')); onDone(`Sent to ${r.sent} supplier(s).`); })}><Mail className='h-4 w-4' /> Write to {batch.length} supplier(s)</Button> : <p className='text-xs text-muted'>A vendor clerk sends these.</p>}
            </>}
            {declared.map((x) => <button key={x.id} type='button' className='flex min-h-11 w-full items-center justify-between text-left text-sm text-brand' onClick={() => navigate(`organization_home/supplier_conduct/${x.id}`)}><span>{x.name}</span><span>Check {x.declared} owner(s)</span></button>)}
            {d.bank.length > 0 && <button type='button' className='min-h-11 text-left text-sm text-brand' onClick={() => navigate('organization_home/procurement_vendors')}>{d.bank.length} supplier(s) have bank details that a second person must verify</button>}
            {confirm.sheet}
        </Section>
    );
}
export default function SetupAssistant() {
    const { data, error, loading, reload } = useLoad(() => callBackend<Out>(API), []);
    const [notice, setNotice] = useState('');
    const [problem, setProblem] = useState('');
    const [busy, setBusy] = useState('');
    const done = (m: string) => { setNotice(m); reload(); };
    const run = async (key: string, fn: () => Promise<string>) => { setBusy(key); setProblem(''); setNotice(''); try { done(await fn()); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(''); } };
    const late = data?.lists.filter((x) => x.stale || x.error) ?? [];
    return (
        <Screen title='Setup assistant' subtitle='MEMS prepares, you confirm' onBack={() => navigate('organization_home')}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {(problem || error) && <Alert tone='error'>{problem || error}</Alert>}
            {loading && !data ? <Spinner /> : data && <>
                <Duties key={data.duties.filter((x) => !x.holders).map((x) => x.id).join()} d={data} onDone={done} setProblem={setProblem} />
                <Suppliers key={data.unsigned.length + data.owners.length} d={data} onDone={done} setProblem={setProblem} />
                <Section title='Official lists' right={<Head ok={!late.length}>{late.length ? `${late.length} not up to date` : 'Up to date'}</Head>}>
                    <ul className='divide-y divide-line'>{data.lists.map((x) => <li key={x.key} className='flex min-h-12 items-center gap-3 text-sm'>{x.stale || x.error ? <CircleAlert className='h-4 w-4 shrink-0 text-amber-500' /> : <CheckCircle2 className='h-4 w-4 shrink-0 text-brand' />}<span className='min-w-0 flex-1'><span className='block text-ink'>{x.name}</span><span className='text-xs text-muted'>{x.error || (x.loadedAt ? `${x.count.toLocaleString()} names, ${fmtDate(x.loadedAt)}` : 'Not loaded yet')}</span></span>{(x.stale || x.error) && <Button variant='secondary' busy={busy === x.key} onClick={() => void run(x.key, async () => { const r = await callBackend<{ count: number }>(`${API}/lists`, { key: x.key }); return `${x.name}: ${r.count.toLocaleString()} names loaded.`; })}>Load</Button>}</li>)}</ul>
                </Section>
                <Section title='Email to suppliers' right={<Head ok={data.mailer && data.publicPage}>{data.mailer && data.publicPage ? 'Connected' : 'Not connected'}</Head>}>
                    <p className='text-sm text-soft'>{!data.mailer ? 'The MEMS administrator connects the email service on the server.' : !data.publicPage ? 'The MEMS administrator sets the public address on the server.' : `Send a test to ${data.me} to see that it arrives.`}</p>
                    {data.mailer && <Button variant='secondary' busy={busy === 'mail'} onClick={() => void run('mail', async () => { const r = await callBackend<{ to: string }>(`${API}/email`); return `Sent to ${r.to}. Check that it arrived.`; })}><Mail className='h-4 w-4' /> Send me a test</Button>}
                </Section>
                <Section title='Ledger accounts' right={<Head ok={!data.ledger.length}>{data.ledger.length ? 'Missing' : 'Done'}</Head>}>
                    {data.ledger.length ? <>{data.ledger.map((x) => <p key={x.entity} className='text-sm text-ink'><strong>{x.entity}</strong>: {x.missing.join(', ')}</p>)}<p className='text-xs text-muted'>Finance chooses these, because they decide where money is posted.</p><Button variant='secondary' onClick={() => navigate('organization_home/fin_gl')}>Open GL accounts</Button></> : <p className='text-sm text-soft'>Every live legal entity has the accounts purchasing needs.</p>}
                </Section>
            </>}
        </Screen>
    );
}
