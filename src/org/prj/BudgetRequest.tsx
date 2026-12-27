import { useState } from 'react';
import { Check, Circle } from 'lucide-react';
import { navigate } from '../../lib/route';
import { Alert, Field, SelectField } from '../../components/ui';
import { Badge, Button, Spinner, useLoad } from '../../admin/kit';
import { Screen, messageOf, useConfirm } from '../../components/screen';
import { Facts, Section, money, todayIso } from '../PoExtras';
import { EARLY, type Kind } from '../../shared/projectBudget';
import { BUDGET, REQ_STATUS, budgetCall } from './Budget';
import { RequestFiles } from './Files';
import { useProjectHistory } from './ProjectHistory';

// One budget request: what it changes, who decided, and only the step that is yours.

type Obj = Record<string, unknown>;
interface Detail {
    request: { id: string; kind: Kind; kindLabel: string; title: string; status: string; waits: string; amount: number; currency: string; fy: number; byName: string; createdAt: string; turn: boolean; test: boolean; why: string; data: Obj; facts: Obj; result: Obj; problem: string; changed: { from: number; to: number; after: string[] } | null; returnReason: string; nodeName: string;
        steps: Array<{ key: string; label: string; status: string; who: string; byName: string; at: string; note: string }>; history: Array<{ at: string; byName: string; action: string; note: string; override?: boolean }> };
    step: string | null; why: string; override: boolean; budgetCurrency: string; levels: Array<{ id: string; name: string }>; can: { withdraw: boolean; edit: boolean; retry: boolean }; methods: Array<{ code: string; label: string }>;
}
const list = (v: unknown) => (Array.isArray(v) ? (v as Obj[]) : []), num = (v: unknown) => Number(v) || 0, digits = (v: string) => v.replace(/[^\d.]/g, '');
const DOES: Record<string, [string, string]> = { budget: ['Is there budget for this project?', 'I checked the project and the budget of its level.'], giver: ['Do you give this money?', 'I agree to give this money.'], need: ['Is this needed?', 'This is needed now.'], head: ['Does your department need this?', 'My department needs this.'], assets: ['Plan the disposal', 'I checked the assets and their value.'], finance: ['Finance review', 'I checked the figures and the funding.'], level: ['Approve this request?', 'I reviewed this request and its amount.'] };

export default function BudgetRequest({ id }: { id: string }) {
    const { data: d, error, reload } = useLoad(() => budgetCall<Detail>('get', { id }), [id]), confirm = useConfirm(), [notice, setNotice] = useState(''), [source, setSource] = useState(''), [plan, setPlan] = useState({ method: '', date: '', value: '', proceeds: '', costs: '0' });
    useProjectHistory(d ? `${d.request.id} · ${d.request.title}` : '', d?.request.history, 2);
    if (error) return <Screen title='Budget request' onBack={() => navigate(BUDGET)}><Alert tone='error'>{error}</Alert></Screen>;
    if (!d) return <Spinner />;
    const r = d.request, done = (m: string) => { setNotice(m); reload(); }, act = (action: string, more: Obj = {}) => budgetCall<{ approved?: boolean; problem?: string; result?: Obj }>('act', { id, action, ...more }), [title, sure] = DOES[d.step ?? 'level'] ?? DOES.level, planOk = !!plan.method && !!plan.date && plan.value !== '' && plan.proceeds !== '' && plan.costs !== '';
    const approve = () => confirm.ask({ title: r.title, message: money(r.amount, r.currency), confirmLabel: d.step === 'level' ? 'Approve' : 'Confirm', acknowledge: sure, reason: { label: 'Note, optional', minLength: 0, placeholder: '' } }, async (note) => { const x = await act('approve', { confirm: true, note, ...(d.step === 'finance' && source ? { source } : {}), ...(d.step === 'assets' ? { plan } : {}) }); done(x.problem ? '' : x.approved ? x.result?.plannedOnly ? 'Approved as a plan. Allocate it when the year has a budget.' : 'Approved. The change is in the budget.' : 'Recorded. The next person is told.'); });
    const refuse = (action: 'return' | 'reject') => confirm.ask({ title: action === 'return' ? 'Return' : 'Reject', message: r.title, confirmLabel: action === 'return' ? 'Return' : 'Reject', ...(action === 'reject' ? { tone: 'danger' as const } : {}), reason: { label: action === 'return' ? 'What must change?' : 'Reason', minLength: 10, placeholder: '' } }, async (note) => { await act(action, { note }); done(action === 'return' ? `Returned to ${r.byName}.` : 'Rejected.'); });
    const [label, tone] = REQ_STATUS[r.status] ?? [r.status, 'muted' as const], opened = list(r.result.opened), pid = String(r.result.projectId ?? ''), iid = String(r.result.ideaId ?? '');
    return (
        <Screen title={r.title} eyebrow={r.id} subtitle={r.kindLabel} onBack={() => navigate(BUDGET)}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {r.problem && <Alert tone='warn'>{r.problem}<div className='mt-2'><Button variant='secondary' onClick={() => void act('retry').then((x) => done(x.problem ? '' : 'Finished.')).catch((e) => setNotice(messageOf(e)))}>Try again</Button></div></Alert>}
            {r.returnReason && ['returned', 'rejected'].includes(r.status) && <Alert tone={r.status === 'rejected' ? 'error' : 'warn'}>{label}: {r.returnReason}</Alert>}
            {r.changed && <Alert tone='warn'>The amount changed from {money(r.changed.from, r.currency)} to {money(r.changed.to, r.currency)} after {r.changed.after.join(', ')} approved.</Alert>}
            <div className='flex flex-wrap items-center gap-2'><Badge tone={tone}>{label}</Badge>{r.test && <Badge tone='warn'>Test</Badge>}{!r.turn && d.why && <span className='text-xs text-soft'>{d.why}</span>}</div>
            {r.turn && d.step && <section className='space-y-3 rounded-2xl border-2 border-brand bg-panel p-3'><h2 className='text-sm font-semibold text-ink'>{title}</h2>
                {d.step === 'finance' && r.kind === 'unbudgeted' && <SelectField label='Where does the money come from? *' value={source || String(r.facts.source ?? '')} onChange={(e) => setSource(e.target.value)}>{list(r.facts.reserves).filter((x) => num(x.reserve) > 0).map((x) => <option key={String(x.id)} value={String(x.id)}>Reserve of {String(x.name)}</option>)}<option value='extra'>New money, on top of the budget</option></SelectField>}
                {d.step === 'assets' && <div className='grid gap-3 sm:grid-cols-2'><SelectField label='How? *' value={plan.method} onChange={(e) => setPlan({ ...plan, method: e.target.value })}><option value=''>Choose</option>{d.methods.map((m) => <option key={m.code} value={m.code}>{m.label}</option>)}</SelectField><Field label='Planned date *' type='date' min={todayIso()} value={plan.date} onChange={(e) => setPlan({ ...plan, date: e.target.value })} />
                    <Field label={`Value today (${r.currency}) *`} inputMode='decimal' value={plan.value} onChange={(e) => setPlan({ ...plan, value: digits(e.target.value) })} /><Field label={`Expected proceeds (${r.currency}) *`} inputMode='decimal' value={plan.proceeds} onChange={(e) => setPlan({ ...plan, proceeds: digits(e.target.value) })} /><Field label={`Costs of the disposal (${r.currency}) *`} inputMode='decimal' value={plan.costs} onChange={(e) => setPlan({ ...plan, costs: digits(e.target.value) })} /></div>}
                <div className='flex flex-wrap gap-2'><Button className='flex-1' disabled={d.step === 'assets' && !planOk} onClick={approve}>{d.step === 'level' ? 'Approve' : 'Confirm'}</Button><Button variant='secondary' onClick={() => refuse('return')}>Return</Button><Button variant='danger' onClick={() => refuse('reject')}>Reject</Button></div>
                {d.override && <p className='text-xs text-soft'>You take this step alone because this is a test. It is recorded.</p>}</section>}
            {pid && <Button className='w-full' onClick={() => navigate(`organization_home/prj_projects/${pid}`)}>Open project {pid}</Button>}
            {iid && <Button className='w-full' onClick={() => navigate(`organization_home/prj_ideas/${iid}`)}>Open idea {iid}</Button>}
            {opened.length > 0 && <Section title='Disposals'><ul className='divide-y divide-line'>{opened.map((x) => <li key={String(x.tag)} className='flex items-center justify-between gap-3 py-2 text-sm'><span className='text-ink'>{String(x.tag)}</span><span className='text-right text-soft'>{String(x.code ?? x.problem ?? '')}</span></li>)}</ul></Section>}
            <Section title='What is asked'><p className='text-2xl font-bold tabular-nums text-ink'>{money(r.amount, r.currency)}</p><What d={d} /><p className='whitespace-pre-line break-words text-sm text-soft'>{r.why}</p></Section>
            <RequestFiles owner={id} />
            <Section title='Path'><ol className='space-y-2'>{r.steps.map((s, i) => { const on = s.status === 'approved', now = !on && r.status === 'open' && r.steps.findIndex((x) => x.status !== 'approved') === i; return <li key={i} className='flex items-start gap-3 text-sm'>{on ? <Check aria-hidden className='mt-0.5 h-5 w-5 shrink-0 text-brand' /> : <Circle aria-hidden className={`mt-0.5 h-5 w-5 shrink-0 ${now ? 'text-brand' : 'text-line'}`} />}<span className='min-w-0'><span className={`block ${now ? 'font-semibold' : ''} text-ink`}>{s.label}</span><span className='block text-xs text-muted'>{on ? `${s.byName}, ${new Date(s.at).toLocaleString()}` : s.who || (now ? 'Waits now' : 'Next')}</span>{s.note && <span className='block break-words text-xs text-soft'>{s.note}</span>}</span></li>; })}</ol></Section>
            <div className='flex flex-wrap gap-2'>{d.can.edit && <Button onClick={() => navigate(`${BUDGET}/ask-${r.kind}-${r.id}`)}>Correct and send again</Button>}{d.can.withdraw && <Button variant='secondary' onClick={() => confirm.ask({ title: 'Withdraw', message: r.title, confirmLabel: 'Withdraw' }, async () => { await act('withdraw'); done('Withdrawn.'); })}>Withdraw</Button>}</div>
            {confirm.sheet}
        </Screen>
    );
}
function What({ d }: { d: Detail }) {
    const { data: x, facts: f, kind, fy } = d.request, level = (id: unknown) => d.levels.find((l) => l.id === id)?.name ?? String(id ?? '');
    if (kind === 'total') return <Facts rows={[['Year', String(fy)], ['Budget now', money(num(f.before), String(x.currency))], ['Budget after', money(num(x.amount), String(x.currency))], ['Reserve', money(num(x.reserve), String(x.currency))], ...Object.entries((x.rates ?? {}) as Record<string, number>).map(([c, v]) => [`Rate of ${c}`, `1 ${String(x.currency)} = ${v}`] as [string, string])]} />;
    if (kind === 'division') return <ul className='divide-y divide-line text-sm'>{list(x.rows).map((r) => <li key={String(r.id)} className='flex justify-between gap-3 py-1.5'><span className='text-ink'>{level(r.id)}</span><span className='text-right tabular-nums text-soft'>{money(num(r.amount))}{num(r.reserve) > 0 && <span className='block text-xs text-muted'>Reserve {money(num(r.reserve))}</span>}</span></li>)}</ul>;
    if (kind === 'allocation') {
        const projects = Array.isArray(x.projects) ? list(x.projects) : [x], details = list(f.projects);
        return <div className='space-y-3'>{projects.map((project) => { const fact = details.find((v) => v.id === project.id) ?? f, currency = String(fact.currency ?? ''); return <div key={String(project.id)}><p className='font-semibold text-ink'>{String(fact.name ?? project.id)}</p><ul className='divide-y divide-line text-sm'>{list(project.years).map((y) => <li key={String(y.fy)} className='py-1.5'><p className='flex justify-between gap-3 font-semibold text-ink'><span>{String(y.fy)}</span><span>{money((y.quarters as number[]).reduce((s, v) => s + v, 0), currency)}</span></p><p className='text-xs text-muted'>{(y.quarters as number[]).map((v, i) => `Q${i + 1} ${v.toLocaleString()}`).join(', ')}</p>{Object.entries((y.phases ?? {}) as Record<string, number>).map(([id, amount]) => <p key={id} className='text-xs text-soft'>{String(list(fact.phases).find((p) => p.id === id)?.name ?? id)}: {money(num(amount), currency)}</p>)}</li>)}</ul>{Array.isArray(project.clearPlans) && project.clearPlans.length > 0 && <p className='text-sm text-soft'>Remove planned years: {project.clearPlans.join(', ')}.</p>}</div>; })}</div>;
    }
    if (kind === 'shift') return <Facts rows={[['From', String(f.fromName)], ['To', String(f.toName)], ['Year', String(fy)]]} />;
    if (kind === 'early') return <Facts rows={[['For', String(f.name)], ['Which money', EARLY[String(x.mode) as keyof typeof EARLY] ?? ''], ...list(x.lines).map((l) => [String(l.requirement), money(num(l.budget))] as [string, string])]} />;
    if (kind === 'unbudgeted' || kind === 'acquisition') { const i = (x.idea ?? {}) as Obj; return <><Facts rows={[['For', String(f.name)], ...(f.sourceName ? [['Money from', String(f.sourceName)] as [string, string]] : []), ...(x.emergency ? [['Emergency', 'Yes'] as [string, string]] : [])]} />{Boolean(i.problem) && <p className='whitespace-pre-line text-sm text-ink'>{String(i.problem)}{'\n'}{String(i.proposal)}</p>}</>; }
    if (kind === 'disposal') { const p = (x.plan ?? {}) as Obj; return <><ul className='divide-y divide-line text-sm'>{list(f.assets).map((a) => <li key={String(a.tag)} className='py-1.5 text-ink'>{String(a.name)} <span className='text-xs text-muted'>{String(a.tag)}</span></li>)}</ul>{Boolean(p.method) && <Facts rows={[['Planned date', String(p.date)], ['Value today', money(num(p.value))], ['Expected proceeds', money(num(p.proceeds))], ['Costs', money(num(p.costs))]]} />}</>; }
    return <ul className='divide-y divide-line text-sm'>{list(f.rows).map((r) => <li key={String(r.key)} className='py-1.5'><p className='font-semibold text-ink'>{String(r.name)}</p><p className='text-xs text-muted'>Spent {money(num(r.spent))}, moves on {money(num(r.carry))}, returns {money(num(r.back))} {String(r.currency)}</p></li>)}</ul>;
}
