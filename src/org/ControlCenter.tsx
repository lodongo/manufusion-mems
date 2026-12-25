import { useState } from 'react';
import { ArrowRight, CheckCircle2, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, Field } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from '../admin/kit';
import { Screen, Segmented, useConfirm } from '../components/screen';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import { hasPerm } from '../types';

// One place that shows whether the modules hold together: every handover of a purchase between modules, who can do what,
// and whether the audit trail is untouched. What is wrong is shown with the person's next step.

type Tab = 'connections' | 'access' | 'audit';
const BASE = 'organization_home/control_center', go = (link: string) => navigate(`organization_home/${link}`);
interface Issue { ref: string; title: string; why: string; link: string }
interface Check { id: string; from: string; to: string; name: string; who: string; link: string; checked: number; count: number; mine: boolean; hidden: boolean; issues: Issue[] }
interface Connections { at: string; checks: Check[]; limits: Record<string, number> & { version: number }; labels: Record<string, string>; canEdit: boolean }

const ISSUE_COLS: Array<Column<Issue>> = [{ key: 'ref', label: 'Record', value: (i) => i.ref }, { key: 'why', label: 'What is wrong', value: (i) => i.why }, { key: 'title', label: 'Title', value: (i) => i.title }];

function LimitsForm({ d, onClose, onDone }: { d: Connections; onClose: () => void; onDone: () => void }) {
    const keys = Object.keys(d.labels), [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(keys.map((k) => [k, String(d.limits[k])]))), confirm = useConfirm();
    const bad = keys.filter((k) => !/^\d{1,3}$/.test(v[k]) || Number(v[k]) < 1 || Number(v[k]) > 730), changed = keys.some((k) => Number(v[k]) !== d.limits[k]);
    return (
        <Sheet title='When to raise the alarm' onClose={onClose} footer={<Button className='flex-1' disabled={bad.length > 0 || !changed} onClick={() => confirm.ask({ title: 'Save the limits', message: 'The checks use the new limits from now on.', confirmLabel: 'Save', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend('/api/org/procurement/connections/limits', { limits: Object.fromEntries(keys.map((k) => [k, Number(v[k])])), expectedVersion: d.limits.version, reason }); onDone(); })}>Save</Button>}>
            {keys.map((k) => <Field key={k} label={d.labels[k]} inputMode='numeric' value={v[k]} error={bad.includes(k) ? 'Enter 1 to 730 days.' : undefined} onChange={(e) => setV({ ...v, [k]: e.target.value.replace(/\D/g, '').slice(0, 3) })} />)}
            {confirm.sheet}
        </Sheet>
    );
}

function ConnectionsTab() {
    const { data, error, loading, reload } = useLoad(() => callBackend<Connections>('/api/org/procurement/connections'), []), [open, setOpen] = useState(''), [edit, setEdit] = useState(false);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not check the connections.'}</Alert>;
    const wrong = data.checks.filter((c) => c.count).sort((a, b) => Number(b.mine) - Number(a.mine) || b.count - a.count), fine = data.checks.filter((c) => !c.count), sel = data.checks.find((c) => c.id === open);
    return (
        <div className='space-y-3'>
            <div className='flex flex-wrap items-center gap-2'>
                <p className='flex min-w-0 basis-full items-center gap-2 text-sm font-semibold text-ink sm:flex-1 sm:basis-auto'>{wrong.length ? <TriangleAlert className='h-5 w-5 shrink-0 text-amber-500' /> : <CheckCircle2 className='h-5 w-5 shrink-0 text-emerald-500' />}{wrong.length ? `${wrong.length} of ${data.checks.length} connections need attention` : `All ${data.checks.length} connections hold`}</p>
                <Button variant='secondary' busy={loading} onClick={reload}>Check again</Button>
                {data.canEdit && <Button variant='secondary' onClick={() => setEdit(true)}>Limits</Button>}
            </div>
            <ul className='grid gap-2 lg:grid-cols-2'>
                {wrong.map((c) => (
                    <li key={c.id}><button type='button' disabled={c.hidden} onClick={() => setOpen(c.id)} className='flex min-h-14 w-full items-center gap-3 rounded-2xl border border-amber-500/50 bg-panel p-3 text-left active:bg-page'>
                        <span className='min-w-0 flex-1'><span className='flex flex-wrap items-center gap-1 text-xs text-muted'>{c.from}<ArrowRight className='h-3 w-3' />{c.to}</span><span className='block text-sm font-semibold text-ink'>{c.name}</span><span className='block text-xs text-soft'>{c.mine ? 'Yours to put right' : `With: ${c.who}`}</span></span>
                        <Badge tone='warn'>{c.count}</Badge>
                    </button></li>
                ))}
                {fine.map((c) => (
                    <li key={c.id} className='flex min-h-14 items-center gap-3 rounded-2xl border border-line bg-panel p-3'>
                        <span className='min-w-0 flex-1'><span className='flex flex-wrap items-center gap-1 text-xs text-muted'>{c.from}<ArrowRight className='h-3 w-3' />{c.to}</span><span className='block text-sm text-ink'>{c.name}</span></span>
                        <span className='shrink-0 text-xs text-muted'>{c.checked ? `${c.checked} checked` : 'Nothing yet'}</span><CheckCircle2 className='h-5 w-5 shrink-0 text-emerald-500' />
                    </li>
                ))}
            </ul>
            <p className='text-xs text-muted'>MEMS repeats these checks twice a day and gives each open point to the people named. A to-do closes when its connection holds again.</p>
            {sel && <Sheet title={sel.name} onClose={() => setOpen('')}><RichTable id={`prc.connection.${sel.id}`} title={`${sel.from} to ${sel.to}`} fileName={`connection-${sel.id}`} columns={ISSUE_COLS} rows={sel.issues} rowKey={(i) => `${i.ref}|${i.why}`} onRowClick={(i) => go(i.link)} height='h-[60dvh]' mobileRecordFields={['ref', 'why', 'title']} empty='Nothing to put right.' /></Sheet>}
            {edit && <LimitsForm d={data} onClose={() => setEdit(false)} onDone={() => { setEdit(false); reload(); }} />}
        </div>
    );
}

interface RoleRow { id: string; name: string; permissions: number; people: number; names: string[]; print: string; state: string; why: string; confirmedAt: string; confirmedBy: string }
interface DutyRow { key: string; name: string; module: string; holders: number; names: string[]; state: 'covered' | 'one' | 'nobody'; templates: string[] }
interface Access { roles: RoleRow[]; duties: DutyRow[]; conflicts: Array<{ uid: string; name: string; rules: Array<{ id: string; why: string }>; roles: string[] }>; reviewDays: number; rules: number }
const DUTY = { covered: ['brand', 'Covered'], one: ['warn', 'One person'], nobody: ['danger', 'Nobody'] } as const;
const DUTY_COLS: Array<Column<DutyRow>> = [
    { key: 'name', label: 'Duty', value: (d) => d.name }, { key: 'state', label: 'Cover', value: (d) => DUTY[d.state][1], render: (d) => <Badge tone={DUTY[d.state][0]}>{DUTY[d.state][1]}</Badge> }, { key: 'names', label: 'Who', value: (d) => d.names.join(', ') },
    { key: 'module', label: 'Module', value: (d) => d.module }, { key: 'holders', label: 'People', type: 'number', value: (d) => d.holders }, { key: 'templates', label: 'Recommended role', value: (d) => d.templates.join(', ') }, { key: 'key', label: 'Right', value: (d) => d.key, hidden: true },
];
const ROLE_COLS: Array<Column<RoleRow>> = [
    { key: 'name', label: 'Security role', value: (r) => r.name }, { key: 'why', label: 'State', value: (r) => r.why, render: (r) => <Badge tone={r.state === 'confirmed' ? 'brand' : 'warn'}>{r.why}</Badge> }, { key: 'people', label: 'People', type: 'number', value: (r) => r.people }, { key: 'permissions', label: 'Rights', type: 'number', value: (r) => r.permissions },
    { key: 'by', label: 'Confirmed by', value: (r) => r.confirmedBy }, { key: 'at', label: 'Confirmed on', value: (r) => r.confirmedAt.slice(0, 10) },
];
function AccessTab() {
    const { data, error, loading, reload } = useLoad(() => callBackend<Access>('/api/org/access/review'), []), [view, setView] = useState<'duties' | 'roles' | 'conflicts'>('duties'), [sel, setSel] = useState<RoleRow | null>(null), confirm = useConfirm();
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not read the access.'}</Alert>;
    return (
        <div className='space-y-3'>
            <Segmented label='Access' value={view} onChange={setView} options={[{ value: 'duties', label: 'Duties', count: data.duties.filter((d) => d.state !== 'covered').length }, { value: 'roles', label: 'Roles', count: data.roles.filter((r) => r.state !== 'confirmed').length }, { value: 'conflicts', label: 'Conflicts', count: data.conflicts.length }]} />
            {view === 'duties' && <><p className='text-xs text-muted'>Rights that decide, pay or change rules. One person alone has no stand-in; a duty nobody holds stops the work, except for the super admin.</p><RichTable id='access.duties' title='Duties' fileName='duties' columns={DUTY_COLS} rows={data.duties} rowKey={(d) => d.key} height='h-[calc(100dvh-21rem)]' mobileRecordFields={['name', 'state', 'names']} empty='No duties in the modules you use.' /></>}
            {view === 'roles' && <><p className='text-xs text-muted'>An administrator who does not hold the role confirms its rights and people, every {data.reviewDays} days and after every change.</p><RichTable id='access.roles' title='Security roles' fileName='security-roles' columns={ROLE_COLS} rows={data.roles} rowKey={(r) => r.id} onRowClick={setSel} height='h-[calc(100dvh-21rem)]' mobileRecordFields={['name', 'why', 'people']} empty='No security roles yet.' /></>}
            {view === 'conflicts' && (data.conflicts.length ? <ul className='space-y-2'>{data.conflicts.map((c) => <li key={c.uid} className='rounded-2xl border border-line bg-panel p-3'><p className='text-sm font-semibold text-ink'>{c.name}</p><p className='text-xs text-soft'>{c.roles.join(', ')}</p><ul className='mt-1 list-disc pl-5 text-sm text-soft'>{c.rules.map((r) => <li key={r.id}>{r.why}</li>)}</ul></li>)}</ul> : <p className='flex items-center gap-2 text-sm text-ink'><CheckCircle2 className='h-5 w-5 text-emerald-500' />Nobody's roles break one of the {data.rules} separation rules.</p>)}
            {sel && <Sheet title={sel.name} onClose={() => setSel(null)} footer={<><Button variant='secondary' className='flex-1' onClick={() => navigate('organization_admin')}>Change the role</Button><Button className='flex-1' disabled={sel.state === 'confirmed'} onClick={() => confirm.ask({ title: `Confirm ${sel.name}`, message: `${sel.permissions} rights for ${sel.people} person(s). You state that each of them still needs these rights.`, confirmLabel: 'Confirm' }, async () => { await callBackend('/api/org/access/confirm', { roleId: sel.id, print: sel.print, confirm: true }); setSel(null); reload(); })}>Confirm as right</Button></>}>
                <p className='text-sm text-soft'>{sel.why} {sel.permissions} rights.</p>
                <h3 className='text-sm font-semibold text-ink'>People</h3>
                {sel.names.length ? <ul className='divide-y divide-line text-sm'>{sel.names.map((n) => <li key={n} className='min-h-10 py-2 text-ink'>{n}</li>)}</ul> : <p className='text-sm text-muted'>Nobody holds this role.</p>}
            </Sheet>}
            {confirm.sheet}
        </div>
    );
}

interface DayCheck { day: string; entries: number; found: number; state: 'intact' | 'altered' | 'open' | 'unsealed'; note: string; sealedAt: string }
const DAYS: Array<Column<DayCheck>> = [{ key: 'day', label: 'Day', value: (d) => d.day }, { key: 'state', label: 'Result', value: (d) => d.state, render: (d) => <Badge tone={d.state === 'altered' ? 'danger' : d.state === 'intact' ? 'brand' : 'muted'}>{d.state === 'intact' ? 'Intact' : d.state === 'altered' ? 'Altered' : 'Not sealed yet'}</Badge> }, { key: 'entries', label: 'Entries', type: 'number', value: (d) => d.found }, { key: 'note', label: 'Finding', value: (d) => d.note }];
const back = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
function AuditTab() {
    const [from, setFrom] = useState(back(6)), [to, setTo] = useState(back(0)), [ask, setAsk] = useState({ from: back(6), to: back(0) });
    const { data, error, loading } = useLoad(() => callBackend<{ days: DayCheck[]; keyed: boolean }>('/api/org/audit/check', ask), [ask]), bad = data?.days.filter((d) => d.state === 'altered').length ?? 0;
    return (
        <div className='space-y-3'>
            <div className='grid grid-cols-2 gap-2'><Field label='From' type='date' value={from} max={to} onChange={(e) => setFrom(e.target.value)} /><Field label='To' type='date' value={to} max={back(0)} onChange={(e) => setTo(e.target.value)} /></div>
            <Button busy={loading} disabled={!from || !to || from > to} onClick={() => setAsk({ from, to })}>Check these days</Button>
            {error && <Alert tone='error'>{error}</Alert>}
            {data && <p className='flex items-center gap-2 text-sm font-semibold text-ink'>{bad ? <ShieldAlert className='h-5 w-5 text-red-500' /> : <ShieldCheck className='h-5 w-5 text-emerald-500' />}{bad ? `${bad} day(s) were altered` : 'No entry was changed, removed or added'}</p>}
            {data && <RichTable id='audit.seals' title='Daily seals' fileName='audit-seals' columns={DAYS} rows={data.days} rowKey={(d) => d.day} height='h-[50dvh]' mobileRecordFields={['day', 'state', 'entries', 'note']} empty='No days.' />}
            <p className='text-xs text-muted'>MEMS never changes or deletes an entry. Every night the entries of the day are sealed together with the seal of the day before, so a change made any other way shows here.</p>
        </div>
    );
}

export default function ControlCenter({ tab, permissions }: { tab?: string; permissions: string[] }) {
    const tabs = [{ value: 'connections' as const, label: 'Connections', ok: hasPerm(permissions, 'PRC.setup.view') }, { value: 'access' as const, label: 'Access', ok: hasPerm(permissions, 'ADM.roles') }, { value: 'audit' as const, label: 'Audit trail', ok: hasPerm(permissions, 'ADM.audit') }].filter((t) => t.ok);
    const now: Tab | undefined = (tabs.find((t) => t.value === tab) ?? tabs[0])?.value;
    return (
        <Screen title='Control center' subtitle='Do the modules hold together, and who can do what' onBack={() => navigate('organization_home')} toolbar={<Segmented label='Control center' value={now ?? 'connections'} onChange={(t) => navigate(`${BASE}/${t}`)} options={tabs.map(({ value, label }) => ({ value, label }))} />}>
            {now === 'connections' ? <ConnectionsTab /> : now === 'access' ? <AccessTab /> : now === 'audit' ? <AuditTab /> : <Alert tone='warn'>You have no access to these checks.</Alert>}
        </Screen>
    );
}
