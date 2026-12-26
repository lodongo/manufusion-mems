import { useEffect, useState, type ReactNode } from 'react';
import { ChevronRight, Plus, X } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { Alert, Field, SearchField, SelectField, TextArea } from '../../components/ui';
import { Button, Spinner, Toggle, useLoad } from '../../admin/kit';
import { Screen, Segmented, messageOf } from '../../components/screen';
import { Facts, Section, money } from '../PoExtras';
import { CostCenterPicker } from '../astProjects/Pickers';
import { ItemsPlanner, blankLine, lineGaps, linesOut, type PlanLine } from '../InvestmentBuying';
import { ideaGaps } from '../../shared/projectIdeas';
import { roughOf, type NeedRow, type ProposalRow } from '../../shared/projectItems';
import { CurrencySelect, Needs, Proposals, useLists } from './Items';
import { NewFiles, RequestFiles, type Kept } from './Files';
import { EARLY, KINDS, REF, ROOT, STEP_LABEL, YEAR_END, spread, yearLabel, type CloseRow, type Kind } from '../../shared/projectBudget';
import type { Ref } from './Ideas';
import { BUDGET, KIND_ICON, budgetCall, type Home } from './Budget';

// Asking for a change of the project budget. One form for each kind; the right people see it next, in the order shown.

type Obj = Record<string, unknown>;
const digits = (v: string) => v.replace(/[^\d.]/g, ''), num = (v: unknown) => Number(v) || 0, sum = (l: number[]) => Math.round(l.reduce((s, x) => s + x, 0) * 100) / 100, r2 = (n: number) => Math.round(n * 100) / 100;
const list = (v: unknown) => (Array.isArray(v) ? (v as Obj[]) : []);

/** Today's rate between two currencies, as a value to start from. */
const rateBetween = (h: Home, from: string, to: string) => { const r = (c: string) => h.currencies.find((x) => x.code === c)?.perUsd ?? 0, v = r(from) > 0 && r(to) > 0 ? r(to) / r(from) : 0; return v ? String(Number(v.toPrecision(8))) : ''; };
export default function BudgetAsk({ h, kind, about, onYear, onTest }: { onYear: (fy: number) => void; onTest: (test: boolean) => void; h: Home; kind: Kind | ''; about: string }) {
    const prior = useLoad(() => (REF.test(about) ? budgetCall<{ request: { id: string; why: string; data: Obj; fy: number; test: boolean } }>('get', { id: about }) : Promise.resolve(null)), [about]);
    const again = prior.data?.request.id === about ? prior.data.request : null;
    useEffect(() => { if (again && h.testMode && again.test !== h.test) onTest(again.test); }, [again?.id, again?.test, h.testMode, h.test]);
    if (!kind || !(kind in KINDS)) return <Choose h={h} />;
    if (REF.test(about) && !again) return prior.error ? <Screen title='Budget request' onBack={() => navigate(BUDGET)}><Alert tone='error'>{prior.error}</Alert></Screen> : <Spinner />;
    if (again && again.test !== h.test) return h.testMode ? <Spinner /> : <Screen title='Budget request' onBack={() => navigate(BUDGET)}><Alert tone='error'>Test mode must be active to change this test request.</Alert></Screen>;
    return <Form key={h.fy} onYear={onYear} h={h} kind={kind} about={REF.test(about) ? '' : about} again={again} />;
}
function Choose({ h }: { h: Home }) {
    const mine = (Object.keys(KINDS) as Kind[]).filter((k) => (['total', 'division', 'close'].includes(k) ? h.can.manage && (k === 'total' || !!h.budget) : k === 'disposal' ? h.can.assets : true));
    return <Screen title='What do you need?' onBack={() => navigate(BUDGET)}><ul className='grid gap-2 sm:grid-cols-2'>{mine.map((k) => { const Icon = KIND_ICON[k]; return <li key={k}><button type='button' onClick={() => navigate(`${BUDGET}/ask-${k}`)} className='flex min-h-16 w-full items-center gap-3 rounded-2xl border border-line bg-panel p-3 text-left active:border-brand'><span className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand'><Icon className='h-5 w-5' /></span><span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-ink'>{KINDS[k].label}</span><span className='block text-xs text-soft'>{KINDS[k].hint}</span></span><ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button></li>; })}</ul></Screen>;
}

interface Made { data: Obj; gaps: string[] }
function Form({ h, kind, about, again, onYear }: { onYear: (fy: number) => void; h: Home; kind: Kind; about: string; again: { id: string; why: string; data: Obj; fy: number; test: boolean } | null }) {
    const [made, setMade] = useState<Made>({ data: again?.data ?? {}, gaps: ['Complete the form.'] }), [why, setWhy] = useState(again?.why ?? ''), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [tried, setTried] = useState(false), [files, setFiles] = useState<Kept[]>([]);
    const gaps = [...made.gaps, why.trim().length < 10 ? 'Say why, in at least 10 characters.' : '', !sure ? 'Confirm the figures.' : ''].filter(Boolean), props: Part = { h, about, data: again?.data ?? {}, onChange: setMade, onYear, again: !!again };
    const send = async () => { setTried(true); if (gaps.length) return; setBusy(true); setProblem(''); try { const x = await budgetCall<{ id: string }>('request', { id: again?.id ?? '', kind, fy: again?.fy ?? h.fy, data: made.data, why, files: files.map((f) => f.id), confirm: true, test: h.test }); navigate(`${BUDGET}/${x.id}`); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    const Body = { total: Total, division: Division, allocation: Allocation, shift: Shift, early: Early, unbudgeted: Unbudgeted, acquisition: Acquisition, disposal: Disposal, close: Close }[kind];
    return (
        <Screen title={KINDS[kind].label} eyebrow={again?.id} subtitle={h.label} onBack={() => navigate(`${BUDGET}/${again?.id ?? 'ask'}`)} actions={<Button busy={busy} onClick={() => void send()}>Send</Button>}>
            {h.testMode && <Alert tone='info'>{(again?.test ?? h.test) ? 'Test budget: you can complete the approval steps yourself.' : 'Real budget: the usual approval rules apply.'}</Alert>}
            {problem && <Alert tone='error'>{problem}</Alert>}
            {tried && gaps.length > 0 && <Alert tone='warn'><ul className='list-disc pl-4'>{gaps.map((g) => <li key={g}>{g}</li>)}</ul></Alert>}
            <Body {...props} />
            <Section title='Why'><TextArea label='Reason *' rows={3} value={why} maxLength={1000} onChange={(e) => setWhy(e.target.value)} /><div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='The figures are correct' checked={sure} onChange={setSure} /><span>I checked the figures.</span></div></Section>
            {again ? <RequestFiles owner={again.id} /> : <NewFiles value={files} onChange={setFiles} />}
            <p className='text-xs text-muted'>Next: {KINDS[kind].steps.map((s) => (s === 'level' ? 'approval by amount' : STEP_LABEL[s].toLowerCase())).join(', then ')}.</p>
        </Screen>
    );
}
interface Part { h: Home; about: string; data: Obj; onChange: (m: Made) => void; onYear: (fy: number) => void; again: boolean }
/** Keeps the values of a form, and tells the page what is ready to send. */
function useForm<T>(start: T, onChange: Part['onChange'], out: (f: T) => Made): [T, (p: Partial<T>) => void] {
    const [f, setF] = useState<T>(() => { const m = out(start); setTimeout(() => onChange(m), 0); return start; });
    return [f, (p) => { const n = { ...f, ...p }; setF(n); onChange(out(n)); }];
}
const Pair = ({ children }: { children: ReactNode }) => <div className='grid grid-cols-2 gap-3'>{children}</div>;
const Left = ({ label, value, cur }: { label: string; value: number; cur: string }) => <p className={`flex justify-between gap-3 text-sm font-semibold ${value < -0.01 ? 'text-danger' : 'text-ink'}`}><span>{label}</span><span className='tabular-nums'>{money(r2(value), cur)}</span></p>;

function Total({ h, data, onChange, onYear, again }: Part) {
    const now = h.budget, node = now?.nodes[ROOT], was = data as { amount?: number; reserve?: number; currency?: string; rates?: Record<string, number> };
    const cur0 = was.currency ?? now?.currency ?? h.orgCurrency, rates0 = Object.fromEntries(Object.entries(was.rates ?? now?.rates ?? {}).map(([k, v]) => [k, String(v)]));
    const [f, put] = useForm({ amount: String(was.amount ?? node?.amount ?? ''), reserve: String(was.reserve ?? node?.reserve ?? ''), currency: cur0, rates: rates0 as Record<string, string> }, onChange, (x) => { const need = x.currency !== h.orgCurrency ? [h.orgCurrency] : [], rates = { ...Object.fromEntries(need.map((c) => [c, rateBetween(h, x.currency, c)])), ...x.rates }; return { data: { amount: num(x.amount), reserve: num(x.reserve), currency: x.currency, rates: Object.fromEntries(Object.entries(rates).filter(([c, v]) => c !== x.currency && num(v) > 0).map(([c, v]) => [c, num(v)])) }, gaps: [num(x.amount) > 0 ? '' : 'Enter the budget.', num(x.reserve) <= num(x.amount) ? '' : 'The reserve is more than the budget.', /^[A-Z]{3}$/.test(x.currency) ? '' : 'Enter the currency, three letters.', ...Object.entries(rates).filter(([c, v]) => c !== x.currency && !(num(v) > 0)).map(([c]) => `Enter the rate of ${c}.`)].filter(Boolean) }; });
    const used = h.view[ROOT], fixed = !!used && used.divided + used.projects + used.held > 0, others = Array.from(new Set([...(f.currency !== h.orgCurrency ? [h.orgCurrency] : []), ...Object.keys(f.rates)])).filter((c) => c !== f.currency);
    // A new currency brings the rates of today along. They can be changed, and stay fixed once the budget is approved.
    const pick = (currency: string) => put({ currency, rates: Object.fromEntries(Array.from(new Set([...(currency === h.orgCurrency ? [] : [h.orgCurrency]), ...Object.keys(f.rates)])).filter((c) => c !== currency).map((c) => [c, rateBetween(h, currency, c)])) }), show = (c: string, v: number) => { const r = num(f.rates[c]) || num(rateBetween(h, f.currency, c)); return r ? money(Math.round(v * r), c) : ''; };
    return <><Section title='The budget'>
        <SelectField label='Year *' value={String(h.fy)} disabled={again} onChange={(e) => onYear(Number(e.target.value))}>{h.years.filter((y) => !y.closed && y.fy >= h.thisYear).map((y) => <option key={y.fy} value={y.fy}>{y.label}{y.set ? ', change' : ''}</option>)}</SelectField>
        <CurrencySelect label='Currency *' value={f.currency} disabled={fixed} hint={fixed ? 'It stays, because money was already given out' : undefined} onChange={pick} />
        <Field label='Amount *' inputMode='decimal' value={f.amount} hint={num(f.amount) ? [money(num(f.amount), f.currency), ...others.slice(0, 2).map((c) => show(c, num(f.amount)))].filter(Boolean).join(', ') : undefined} onChange={(e) => { const amount = digits(e.target.value); put({ amount, ...(node || (f.reserve !== String(r2((num(f.amount) * h.rules.reservePct) / 100)) && f.reserve !== '') ? {} : { reserve: String(r2((num(amount) * h.rules.reservePct) / 100)) }) }); }} />
        <Field label='Reserve for what is not planned' inputMode='decimal' value={f.reserve} hint={num(f.amount) ? `${r2((num(f.reserve) / num(f.amount)) * 100)}% of the budget` : undefined} onChange={(e) => put({ reserve: digits(e.target.value) })} />
    </Section>
    <Section title='Exchange rates'><p className='text-sm text-soft'>They start at the rate of today and stay fixed for the year once approved.</p>
        {others.map((c) => <div key={c} className='flex items-end gap-2'><Field className='min-w-0 flex-1' label={`1 ${f.currency || '...'} in ${c} *`} inputMode='decimal' value={f.rates[c] ?? rateBetween(h, f.currency, c)} onChange={(e) => put({ rates: { ...f.rates, [c]: digits(e.target.value) } })} />{c !== h.orgCurrency && <button type='button' aria-label={`Remove ${c}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => { const rates = { ...f.rates }; delete rates[c]; put({ rates }); }}><X className='h-4 w-4' /></button>}</div>)}
        <SelectField label='Another currency' value='' onChange={(e) => e.target.value && put({ rates: { ...f.rates, [e.target.value]: rateBetween(h, f.currency, e.target.value) } })}><option value=''>Choose</option>{h.currencies.filter((c) => c.code !== f.currency && !others.includes(c.code)).map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}</SelectField>
        {used && <Left label='Free after this' value={num(f.amount) - num(f.reserve) - used.divided - used.projects - used.held} cur={f.currency} />}
    </Section></>;
}

function Division({ h, about, data, onChange }: Part) {
    const [level] = useState(String(data.level ?? about) || h.levels.find((l) => h.levels.some((x) => x.parentId === l.id))?.id || ROOT), kids = h.levels.filter((l) => l.parentId === level && l.id !== level), v = h.view[level], cur = h.budget?.currency ?? '', all = Math.max(0, (v?.amount ?? 0) - (v?.reserve ?? 0) - (v?.projects ?? 0) - (v?.held ?? 0)), [by, setBy] = useState<'amount' | 'percent'>('percent');
    const was = Object.fromEntries(list(data.rows).map((r) => [String(r.id), r])), start = Object.fromEntries(kids.map((k) => [k.id, { amount: String(num(was[k.id]?.amount ?? h.budget?.nodes[k.id]?.amount)), reserve: String(num(was[k.id]?.reserve ?? h.budget?.nodes[k.id]?.reserve)) }]));
    const [f, put] = useForm({ rows: start as Record<string, { amount: string; reserve: string }> }, onChange, (x) => ({ data: { level, rows: kids.map((k) => ({ id: k.id, amount: num(x.rows[k.id].amount), reserve: num(x.rows[k.id].reserve) })) }, gaps: [sum(kids.map((k) => num(x.rows[k.id].amount))) <= all + 0.01 ? '' : 'You divide more than there is.', kids.length ? '' : 'There is no level below this one.', ...kids.filter((k) => num(x.rows[k.id].reserve) > num(x.rows[k.id].amount)).map((k) => `${k.name}: the reserve is more than its budget.`)].filter(Boolean) }));
    const set = (id: string, p: Partial<{ amount: string; reserve: string }>) => put({ rows: { ...f.rows, [id]: { ...f.rows[id], ...p } } }), [pct, setPct] = useState<Record<string, string>>({}), given = sum(kids.map((k) => num(f.rows[k.id].amount)));
    const even = () => { const part = Math.floor((all / kids.length) * 100) / 100; put({ rows: Object.fromEntries(kids.map((k, i) => [k.id, { ...f.rows[k.id], amount: String(i === kids.length - 1 ? r2(all - part * (kids.length - 1)) : part) }])) }); setPct({}); };
    if (!h.budget) return <Alert tone='info'>Set the budget of the year first.</Alert>;
    return <Section title={`Divide ${h.levels.find((l) => l.id === level)?.name ?? ''}`} right={kids.length > 1 ? <Button variant='secondary' onClick={even}>Equal parts</Button> : undefined}>
        <Segmented label='Enter as' value={by} onChange={setBy} options={[{ value: 'percent', label: 'Percentage' }, { value: 'amount', label: 'Amount' }]} />
        {kids.map((k) => { const r = f.rows[k.id], used = h.view[k.id], taken = (used?.divided ?? 0) + (used?.projects ?? 0) + (used?.held ?? 0), share = pct[k.id] ?? (all ? String(r2((num(r.amount) / all) * 100)) : '0'); return <div key={k.id} className='space-y-2 rounded-xl border border-line p-3'><p className='text-sm font-semibold text-ink'>{k.name}</p>
            <Pair>{by === 'percent' ? <Field label='Share, %' inputMode='decimal' value={share} onChange={(e) => { const p = digits(e.target.value); setPct({ ...pct, [k.id]: p }); set(k.id, { amount: String(r2((all * num(p)) / 100)) }); }} /> : <Field label={`Amount (${cur})`} inputMode='decimal' value={r.amount} onChange={(e) => { setPct({ ...pct, [k.id]: undefined as unknown as string }); set(k.id, { amount: digits(e.target.value) }); }} />}<Field label='Of it, reserve' inputMode='decimal' value={r.reserve} onChange={(e) => set(k.id, { reserve: digits(e.target.value) })} /></Pair>
            <p className='text-xs text-muted'>{by === 'percent' ? money(num(r.amount), cur) : `${share}%`}{taken > 0 ? `, ${money(taken)} in use` : ''}</p></div>; })}
        <Left label='To divide' value={all} cur={cur} /><Left label='Left' value={all - given} cur={cur} />
    </Section>;
}

function Allocation({ h, about, data, onChange }: Part) {
    const id0 = String(data.id ?? about), today = new Date().toISOString().slice(0, 10), start = (id: string) => { const x = h.toFund.find((p) => p.id === id); return x ? spread(x.need, x.start, x.finish, h.rules.startMonth, today) : []; };
    const out = (x: { id: string; years: Array<{ fy: number; quarters: string[] }> }): Made => { const p = h.toFund.find((v) => v.id === x.id), total = sum(x.years.flatMap((y) => y.quarters.map(num))); return { data: { id: x.id, years: x.years.map((y) => ({ fy: y.fy, quarters: y.quarters.map(num) })) }, gaps: [x.id ? '' : 'Choose the project.', p && p.id.startsWith('IDEA') && Math.abs(total - p.need) > 0.01 ? `The amounts must add up to ${money(p.need, p.currency)}.` : p && total > p.need + 0.01 ? `At most ${money(p.need, p.currency)}.` : '', x.id && !total ? 'Enter the amounts.' : ''].filter(Boolean) }; };
    const text = (y: Array<{ fy: number; quarters: number[] }>) => y.map((v) => ({ fy: v.fy, quarters: v.quarters.map((q) => (q ? String(q) : '')) }));
    const [f, put] = useForm({ id: id0, years: data.years ? text(list(data.years) as never) : text(start(id0)) }, onChange, out), p = h.toFund.find((x) => x.id === f.id), total = sum(f.years.flatMap((y) => y.quarters.map(num))), home = p ? h.levels.find((l) => l.id === p.nodeId) : null, free = home ? h.view[home.id]?.free : undefined, set = (i: number, q: number, v: string) => put({ years: f.years.map((y, k) => (k === i ? { ...y, quarters: y.quarters.map((x, j) => (j === q ? digits(v) : x)) } : y)) });
    return <>
        <Section title='Project'><SelectField label='Which project? *' value={f.id} onChange={(e) => put({ id: e.target.value, years: text(start(e.target.value)) })}><option value=''>Choose</option>{h.toFund.filter((x) => !x.asked || x.id === f.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectField>
            {!h.toFund.length && <p className='text-sm text-soft'>No approved project waits for budget.</p>}
            {p && <Facts rows={[['Budget approved', money(p.need, p.currency)], ['Cost center', p.unit], ...(home && free !== undefined && h.budget ? [[`Free in ${home.name}`, money(free, h.budget.currency)] as [string, string]] : [])]} />}</Section>
        {p && f.years.map((y, i) => <Section key={y.fy} title={`${yearLabel(y.fy, h.rules.startMonth)}, ${money(sum(y.quarters.map(num)), p.currency)}`} right={h.years.some((v) => v.fy === y.fy && v.set) ? undefined : <span className='text-xs text-muted'>No budget yet, planned</span>}><div className='grid grid-cols-2 gap-3'>{y.quarters.map((q, k) => <Field key={k} label={`Quarter ${k + 1}`} inputMode='decimal' placeholder='0' value={q} onChange={(e) => set(i, k, e.target.value)} />)}</div></Section>)}
        {p && <Section title='Total'><Left label='Given' value={total} cur={p.currency} /><Left label='Still to place' value={p.need - total} cur={p.currency} /><Button variant='secondary' onClick={() => { const last = f.years.at(-1)?.fy ?? h.fy - 1; put({ years: [...f.years, { fy: last + 1, quarters: ['', '', '', ''] }] }); }}><Plus className='h-4 w-4' /> Another year</Button></Section>}
    </>;
}

type SideForm = { kind: 'level' | 'project'; id: string };
function Shift({ h, data, onChange }: Part) {
    const side = (v: unknown): SideForm => { const o = (v ?? {}) as Obj; return o.project ? { kind: 'project', id: String(o.project) } : { kind: 'level', id: String(o.level ?? '') }; }, cur = h.budget?.currency ?? '', of = (s: SideForm) => (s.kind === 'project' ? { project: s.id } : { level: s.id });
    const [f, put] = useForm({ from: side(data.from), to: side(data.to), amount: data.amount ? String(data.amount) : '' }, onChange, (x) => ({ data: { from: of(x.from), to: of(x.to), amount: num(x.amount) }, gaps: [x.from.id ? '' : 'Choose who gives.', x.to.id ? '' : 'Choose who receives.', x.from.id && x.from.id === x.to.id ? 'Choose two different places.' : '', num(x.amount) > 0 ? '' : 'Enter the amount.'].filter(Boolean) }));
    const row = h.projects.find((p) => p.id === f.from.id), can = f.from.kind === 'project' ? (row ? Math.max(0, row.left) : undefined) : h.view[f.from.id]?.free;
    const pick = (label: string, s: SideForm, on: (v: SideForm) => void) => <Section title={label}><Segmented label={label} value={s.kind} onChange={(kind) => on({ kind, id: '' })} options={[{ value: 'level', label: 'A level' }, { value: 'project', label: 'A project' }]} /><SelectField label={s.kind === 'level' ? 'Level *' : 'Project *'} value={s.id} onChange={(e) => on({ ...s, id: e.target.value })}><option value=''>Choose</option>{s.kind === 'level' ? h.levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>) : h.open.filter((p) => p.funded).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</SelectField></Section>;
    return <>{pick('From', f.from, (from) => put({ from }))}{pick('To', f.to, (to) => put({ to }))}<Section title='Amount'><Field label={`Amount (${cur}) *`} inputMode='decimal' value={f.amount} onChange={(e) => put({ amount: digits(e.target.value) })} hint={can !== undefined ? `Free to give: ${money(r2(can), cur)}` : undefined} /></Section></>;
}

function Early({ h, about, data, onChange }: Part) {
    const mode0 = (String(data.mode ?? '') || (about.startsWith('IDEA') ? 'work' : 'quarter')) as keyof typeof EARLY;
    const [f, put] = useForm({ mode: mode0, id: String(data.id ?? about), amount: data.amount ? String(data.amount) : '', lines: [blankLine('asset')] as PlanLine[] }, onChange, (x) => ({ data: x.mode === 'work' ? { mode: x.mode, id: x.id, lines: linesOut(x.lines) } : { mode: x.mode, id: x.id, amount: num(x.amount) }, gaps: [x.id ? '' : 'Choose the project.', x.mode === 'work' ? (x.lines.length && !x.lines.some((l) => lineGaps(l).length) ? '' : 'Complete what is bought early.') : num(x.amount) > 0 ? '' : 'Enter the amount.'].filter(Boolean) }));
    const work = f.mode === 'work', p = h.open.find((x) => x.id === f.id), c = h.cases.find((x) => x.id === f.id), room = p ? (f.mode === 'year' ? p.next : p.later) : undefined, cases = h.cases.filter((x) => x.early);
    return <>
        <Section title='Which money is needed early?'><div role='radiogroup' aria-label='Which money' className='space-y-2'>{(Object.keys(EARLY) as Array<keyof typeof EARLY>).map((k) => <button key={k} type='button' role='radio' aria-checked={f.mode === k} onClick={() => put({ mode: k, id: (k === 'work') === work ? f.id : '' })} className={`flex min-h-12 w-full items-center rounded-xl border px-3 text-left text-sm ${f.mode === k ? 'border-brand bg-brand/10 font-semibold text-ink' : 'border-line text-soft'}`}>{EARLY[k]}</button>)}</div>
            <SelectField label={work ? 'Which idea? *' : 'Which project? *'} value={f.id} onChange={(e) => put({ id: e.target.value })}><option value=''>Choose</option>{(work ? cases : h.open.filter((x) => x.funded)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectField>
            {work && !cases.length && <p className='text-sm text-soft'>Early work is asked for while the business case is written.</p>}
            {!work && <Field label={`Amount${p ? ` (${p.currency})` : ''} *`} inputMode='decimal' value={f.amount} hint={room !== undefined ? `Up to ${money(room, p!.currency)}` : undefined} onChange={(e) => put({ amount: digits(e.target.value) })} />}</Section>
        {work && c && <ItemsPlanner nodeId={c.nodeId} lines={f.lines} onChange={(lines) => put({ lines })} kinds={['asset', 'material', 'service']} />}
    </>;
}

// ----- Something new: the same facts as an idea, so that it becomes one -----

const NEW = { title: '', nodeId: '', needItems: [] as NeedRow[], proposals: [] as ProposalRow[], year: '', risks: [] as string[], assets: true, kind: '' };
type NewForm = typeof NEW;
const newOut = (f: NewForm, year: number) => ({ ...f, year }), newGaps = (f: NewForm, year: number) => [...ideaGaps({ ...f, year }, year), roughOf(f.proposals) > 0 ? '' : 'Enter the rough cost of what you propose.'].filter(Boolean);
function NewThing({ h, f, put }: { h: Home; f: NewForm; put: (p: Partial<NewForm>) => void }) {
    const ref = useLoad(() => callBackend<Ref>('/api/org/prj/ideas/reference'), []), loaded = useLists();
    if (!ref.data || !loaded.data) return ref.error || loaded.error ? <Alert tone='error'>{ref.error || loaded.error}</Alert> : <Spinner />;
    return <><Section title='What is it?'><Field label='Name *' value={f.title} maxLength={120} onChange={(e) => put({ title: e.target.value })} /><CostCenterPicker nodes={ref.data.nodes} value={f.nodeId} onChange={(nodeId) => put({ nodeId })} label='Cost center *' /></Section>
        <Needs r={ref.data} lists={loaded.data.lists} value={f.needItems} onChange={(needItems) => put({ needItems })} /><Proposals r={ref.data} lists={loaded.data.lists} value={f.proposals} onChange={(proposals) => put({ proposals })} />{roughOf(f.proposals) > 0 && <Section title='Amount asked'><p className='text-xl font-bold tabular-nums text-ink'>{money(roughOf(f.proposals), h.orgCurrency)}</p></Section>}</>;
}
const fromIdea = (v: unknown): NewForm => { const o = (v ?? {}) as Obj; return { ...NEW, ...Object.fromEntries(Object.keys(NEW).filter((k) => k in o).map((k) => [k, k === 'year' ? String(o[k]) : o[k]])) } as NewForm; };
function Acquisition({ h, data, onChange }: Part) {
    const year = new Date().getFullYear(), [f, put] = useForm(fromIdea(data.idea), onChange, (x) => ({ data: { idea: newOut(x, year) }, gaps: newGaps(x, year) }));
    return <NewThing h={h} f={f} put={put} />;
}
function Unbudgeted({ h, about, data, onChange }: Part) {
    const year = new Date().getFullYear(), start = { on: (data.idea ? 'new' : 'project') as 'new' | 'project', id: String(data.id ?? about), amount: data.amount ? String(data.amount) : '', emergency: data.emergency === true, idea: fromIdea(data.idea) };
    const [f, put] = useForm(start, onChange, (x) => (x.on === 'new' ? { data: { idea: newOut(x.idea, year), emergency: x.emergency }, gaps: newGaps(x.idea, year) } : { data: { id: x.id, amount: num(x.amount), emergency: x.emergency }, gaps: [x.id ? '' : 'Choose the project.', num(x.amount) > 0 ? '' : 'Enter the amount.'].filter(Boolean) }));
    return <>
        <Section title='What is it for?'><Segmented label='What is it for?' value={f.on} onChange={(on) => put({ on })} options={[{ value: 'project', label: 'A project' }, { value: 'new', label: 'Something new' }]} />
            {f.on === 'project' && <><SelectField label='Project *' value={f.id} onChange={(e) => put({ id: e.target.value })}><option value=''>Choose</option>{[...h.open, ...h.cases].map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</SelectField><Field label={`Amount${f.id ? ` (${[...h.open, ...h.cases].find((p) => p.id === f.id)?.currency ?? ''})` : ''} *`} inputMode='decimal' value={f.amount} onChange={(e) => put({ amount: digits(e.target.value) })} /></>}
            <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>This is an emergency</span><Toggle label='This is an emergency' checked={f.emergency} onChange={(emergency) => put({ emergency })} /></div></Section>
        {f.on === 'new' && <NewThing h={h} f={f.idea} put={(p) => put({ idea: { ...f.idea, ...p } })} />}
    </>;
}

function Disposal({ data, onChange }: Part) {
    const [q, setQ] = useState(''), found = useLoad(() => budgetCall<{ assets: Array<{ tag: string; name: string; unit: string }>; more: boolean }>('assets', { q }), [q]), [names, setNames] = useState<Record<string, string>>({});
    const [f, put] = useForm({ tags: Array.isArray(data.tags) ? (data.tags as string[]) : ([] as string[]) }, onChange, (x) => ({ data: { tags: x.tags }, gaps: x.tags.length ? [] : ['Choose the assets.'] }));
    return <Section title={`Assets (${f.tags.length})`}>
        {f.tags.length > 0 && <ul className='divide-y divide-line'>{f.tags.map((t) => <li key={t} className='flex items-center justify-between gap-3 text-sm'><span className='text-ink'>{names[t] ?? ''} <span className='text-xs text-muted'>{t}</span></span><button type='button' aria-label={`Remove ${t}`} className='flex h-11 w-11 items-center justify-center text-muted' onClick={() => put({ tags: f.tags.filter((x) => x !== t) })}><X className='h-4 w-4' /></button></li>)}</ul>}
        <SearchField label='Find an asset' placeholder='Name or number' value={q} onChange={(e) => setQ(e.target.value)} />
        {found.error && <Alert tone='error'>{found.error}</Alert>}
        <ul className='max-h-72 divide-y divide-line overflow-y-auto'>{(found.data?.assets ?? []).filter((a) => !f.tags.includes(a.tag)).map((a) => <li key={a.tag}><button type='button' className='flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left text-sm' onClick={() => { setNames({ ...names, [a.tag]: a.name }); put({ tags: [...f.tags, a.tag] }); }}><span className='min-w-0'><span className='block text-ink'>{a.name}</span><span className='block text-xs text-muted'>{a.tag} {a.unit}</span></span><Plus className='h-4 w-4 shrink-0 text-brand' /></button></li>)}</ul>
        {found.data?.more && <p className='text-xs text-muted'>More match. Type more to find them.</p>}
    </Section>;
}

function Close({ h, data, onChange }: Part) {
    const { data: x, error } = useLoad(() => budgetCall<{ rows: CloseRow[] }>('closing', { fy: h.fy, test: h.test }), [h.fy]), rule = h.rules.yearEnd;
    const [f, put] = useForm({ extra: Object.fromEntries(Object.entries((data.extra ?? {}) as Record<string, number>).map(([k, v]) => [k, String(v)])) as Record<string, string> }, onChange, (v) => ({ data: { extra: Object.fromEntries(Object.entries(v.extra).map(([k, a]) => [k, num(a)])) }, gaps: [] }));
    if (error) return <Alert tone='error'>{error}</Alert>;
    if (!x) return <Spinner />;
    return <Section title={`Close ${h.label}`}><p className='text-sm text-soft'>{YEAR_END[rule][1]}</p>{!x.rows.length && <p className='text-sm text-soft'>No project has money left in this year.</p>}
        {x.rows.map((r) => <div key={r.key} className='space-y-2 rounded-xl border border-line p-3'><p className='text-sm font-semibold text-ink'>{r.name}</p><Facts rows={[['Budget', money(r.net, r.currency)], ['Spent', money(r.spent)], ['On open orders', money(r.ordered)], ['Moves on', money(r.carry)], ['Returns', money(Math.max(0, r2(r.back - num(f.extra[r.key]))))]]} />{rule !== 'all' && r.back > 0 && <Field label='Also move on' inputMode='decimal' value={f.extra[r.key] ?? ''} placeholder='0' hint={`Up to ${money(r.back, r.currency)}`} onChange={(e) => put({ extra: { ...f.extra, [r.key]: digits(e.target.value) } })} />}</div>)}</Section>;
}
