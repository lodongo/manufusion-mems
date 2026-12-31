import { useEffect, useRef, useState, type ReactNode } from 'react';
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
import { EARLY, KINDS, REF, ROOT, STEP_LABEL, YEAR_END, under, yearLabel, type CloseRow, type Kind } from '../../shared/projectBudget';
import { SOURCES, type Funds, type SourceKey } from '../../shared/projectFunds';
import type { Ref } from './Ideas';
import { BUDGET, KIND_ICON, budgetCall, type Home } from './Budget';
import BudgetAllocation from './BudgetAllocation';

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
    if (!kind || !(kind in KINDS) || kind === 'review') return <Choose h={h} />;
    if (REF.test(about) && !again) return prior.error ? <Screen title='Budget request' onBack={() => navigate(BUDGET)}><Alert tone='error'>{prior.error}</Alert></Screen> : <Spinner />;
    if (again && again.test !== h.test) return h.testMode ? <Spinner /> : <Screen title='Budget request' onBack={() => navigate(BUDGET)}><Alert tone='error'>Test mode must be active to change this test request.</Alert></Screen>;
    return <Form key={h.fy} onYear={onYear} h={h} kind={kind} about={REF.test(about) ? '' : about} again={again} />;
}
function Choose({ h }: { h: Home }) {
    const mine = (Object.keys(KINDS) as Kind[]).filter((k) => (k === 'review' ? false : k === 'division' ? h.can.divide && !!h.budget : ['total', 'close'].includes(k) ? h.can.manage && (k === 'total' || !!h.budget) : k === 'disposal' ? h.can.assets : true));
    return <Screen title='What do you need?' onBack={() => navigate(BUDGET)}><ul className='grid gap-2 sm:grid-cols-2'>{mine.map((k) => { const Icon = KIND_ICON[k]; return <li key={k}><button type='button' onClick={() => navigate(`${BUDGET}/ask-${k}`)} className='flex min-h-16 w-full items-center gap-3 rounded-2xl border border-line bg-panel p-3 text-left active:border-brand'><span className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand'><Icon className='h-5 w-5' /></span><span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-ink'>{KINDS[k].label}</span><span className='block text-xs text-soft'>{KINDS[k].hint}</span></span><ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button></li>; })}</ul></Screen>;
}

interface Made { data: Obj; gaps: string[] }
function Form({ h, kind, about, again, onYear }: { onYear: (fy: number) => void; h: Home; kind: Kind; about: string; again: { id: string; why: string; data: Obj; fy: number; test: boolean } | null }) {
    const [made, setMade] = useState<Made>({ data: again?.data ?? {}, gaps: ['Complete the form.'] }), [why, setWhy] = useState(again?.why ?? ''), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [tried, setTried] = useState(false), [files, setFiles] = useState<Kept[]>([]);
    const gaps = [...made.gaps, why.trim().length < 10 ? 'Say why, in at least 10 characters.' : '', !sure ? 'Confirm the figures.' : ''].filter(Boolean), props: Part = { h, about, data: again?.data ?? {}, onChange: setMade, onYear, again: !!again };
    const send = async () => { setTried(true); if (gaps.length) return; setBusy(true); setProblem(''); try { const x = await budgetCall<{ id: string }>('request', { id: again?.id ?? '', kind, fy: again?.fy ?? h.fy, data: made.data, why, files: files.map((f) => f.id), confirm: true, test: h.test }); navigate(`${BUDGET}/${x.id}`); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    const Body = { total: Total, division: Division, allocation: BudgetAllocation, review: BudgetAllocation, shift: Shift, early: Early, unbudgeted: Unbudgeted, acquisition: Acquisition, disposal: Disposal, close: Close }[kind];
    return (
        <Screen title={KINDS[kind].label} eyebrow={again?.id} subtitle={kind === 'early' ? h.years.find((y) => y.fy === h.thisYear)?.label ?? h.label : h.label} onBack={() => navigate(`${BUDGET}/${again?.id ?? 'ask'}`)} actions={<Button busy={busy} onClick={() => void send()}>Send</Button>}>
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
const Left = ({ label, value, cur }: { label: string; value: number; cur: string }) => <p className={`flex justify-between gap-3 text-sm font-semibold ${r2(value) < 0 ? 'text-danger' : 'text-ink'}`}><span>{label}</span><span className='tabular-nums'>{money(r2(value), cur)}</span></p>;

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
    if (!h.budget) return <Alert tone='info'>Set the budget of the year first.</Alert>;
    return <DivisionPicker h={h} about={about} data={data} onChange={onChange} />;
}
function DivisionPicker({ h, about, data, onChange }: Pick<Part, 'h' | 'about' | 'data' | 'onChange'>) {
    const parents = h.levels.filter((l) => h.levels.some((x) => x.parentId === l.id)), initial = String(data.level ?? about) || h.level || ROOT, [level, setLevel] = useState(parents.some((l) => l.id === initial) ? initial : parents[0]?.id ?? ROOT);
    return <><Section title='Where are you dividing from?'><SelectField label='Level *' value={level} onChange={(e) => setLevel(e.target.value)}>{parents.map((l) => <option key={l.id} value={l.id} disabled={l.inactive}>{'  '.repeat(l.depth)}{l.name}{l.inactive ? ' (inactive)' : ''}</option>)}</SelectField></Section><DivisionLevel key={level} h={h} level={level} data={String(data.level ?? '') === level ? data : {}} onChange={onChange} /></>;
}
function DivisionLevel({ h, level, data, onChange }: { h: Home; level: string; data: Obj; onChange: Part['onChange'] }) {
    const kids = h.levels.filter((l) => l.parentId === level && l.id !== level), v = h.view[level], cur = h.budget?.currency ?? '', all = Math.max(0, (v?.amount ?? 0) - (v?.reserve ?? 0) - (v?.projects ?? 0) - (v?.held ?? 0)), [by, setBy] = useState<'amount' | 'percent'>('percent');
    const was = Object.fromEntries(list(data.rows).map((r) => [String(r.id), r])), start = Object.fromEntries(kids.map((k) => [k.id, { amount: String(num(was[k.id]?.amount ?? h.budget?.nodes[k.id]?.amount)), reserve: String(num(was[k.id]?.reserve ?? h.budget?.nodes[k.id]?.reserve)) }]));
    const [selected, setSelected] = useState(() => kids.filter((k) => num(start[k.id].amount) > 0 || num(start[k.id].reserve) > 0).map((k) => k.id));
    const [f, put] = useForm({ rows: start as Record<string, { amount: string; reserve: string }> }, onChange, (x) => ({ data: { level, rows: kids.map((k) => ({ id: k.id, amount: num(x.rows[k.id].amount), reserve: num(x.rows[k.id].reserve) })) }, gaps: [r2(sum(kids.map((k) => num(x.rows[k.id].amount))) - all) <= 0 ? '' : 'You divide more than the available budget.', kids.length ? '' : 'There is no level below this one.', ...kids.filter((k) => num(x.rows[k.id].reserve) > num(x.rows[k.id].amount)).map((k) => `${k.name}: the reserve is more than its budget.`), ...kids.filter((k) => { const v = h.view[k.id]; return r2(num(x.rows[k.id].amount) - num(x.rows[k.id].reserve) - (v?.divided ?? 0) - (v?.projects ?? 0) - (v?.held ?? 0)) < 0; }).map((k) => `${k.name}: its allocation is below what is already used and reserved.`)].filter(Boolean) }));
    const set = (id: string, p: Partial<{ amount: string; reserve: string }>) => put({ rows: { ...f.rows, [id]: { ...f.rows[id], ...p } } }), [pct, setPct] = useState<Record<string, string>>({}), given = sum(kids.map((k) => num(f.rows[k.id].amount)));
    const even = () => { const part = Math.floor((all / selected.length) * 100) / 100; put({ rows: Object.fromEntries(kids.map((k) => { const i = selected.indexOf(k.id); return [k.id, { ...f.rows[k.id], amount: i < 0 ? '0' : String(i === selected.length - 1 ? r2(all - part * (selected.length - 1)) : part) }]; })) }); setPct({}); };
    return <Section title={`Divide ${h.levels.find((l) => l.id === level)?.name ?? ''}`} right={selected.length > 1 ? <Button variant='secondary' onClick={even}>Equal parts</Button> : undefined}>
        <p className='text-sm text-soft'>Choose the levels below and divide the amount left after reserve and existing project commitments.</p>
        <SelectField label='Add a level' value='' onChange={(e) => { if (e.target.value) setSelected([...selected, e.target.value]); }}><option value=''>Choose a level</option>{kids.filter((k) => !selected.includes(k.id)).map((k) => <option key={k.id} value={k.id} disabled={k.inactive}>{k.name}{k.inactive ? ' (inactive)' : ''}</option>)}</SelectField>
        <Segmented label='Enter as' value={by} onChange={setBy} options={[{ value: 'percent', label: 'Percentage' }, { value: 'amount', label: 'Amount' }]} />
        {kids.filter((k) => selected.includes(k.id)).map((k) => { const r = f.rows[k.id], used = h.view[k.id], taken = (used?.divided ?? 0) + (used?.projects ?? 0) + (used?.held ?? 0), share = pct[k.id] ?? (all ? String(r2((num(r.amount) / all) * 100)) : '0'), projects = h.toFund.filter((p) => under(h.levels, k.id).has(p.nodeId)); return <div key={k.id} className='space-y-2 rounded-xl border border-line p-3'><div className='flex items-center justify-between gap-2'><p className='text-sm font-semibold text-ink'>{k.name}</p><button type='button' className='min-h-11 px-2 text-sm text-danger' onClick={() => { set(k.id, { amount: '0', reserve: '0' }); setSelected(selected.filter((id) => id !== k.id)); }}>Remove</button></div>
            <Pair>{by === 'percent' ? <Field label='Share, %' inputMode='decimal' value={share} onChange={(e) => { const p = digits(e.target.value); setPct({ ...pct, [k.id]: p }); set(k.id, { amount: String(r2((all * num(p)) / 100)) }); }} /> : <Field label={`Amount (${cur})`} inputMode='decimal' value={r.amount} onChange={(e) => { setPct({ ...pct, [k.id]: undefined as unknown as string }); set(k.id, { amount: digits(e.target.value) }); }} />}<Field label='Of it, reserve' inputMode='decimal' value={r.reserve} onChange={(e) => set(k.id, { reserve: digits(e.target.value) })} /></Pair>
            <p className='text-xs text-muted'>{by === 'percent' ? money(num(r.amount), cur) : `${share}%`}{taken > 0 ? `, ${money(taken)} in use` : ''}</p>{projects.length > 0 && <p className='text-xs text-soft'>{projects.length} approved project{projects.length === 1 ? '' : 's'} awaiting budget: {projects.slice(0, 3).map((p) => p.name).join(', ')}{projects.length > 3 ? '…' : ''}</p>}</div>; })}
        <Left label='To divide' value={all} cur={cur} /><Left label={`Allocated (${all ? r2(given / all * 100) : 0}%)`} value={given} cur={cur} /><Left label='Left' value={all - given} cur={cur} />
    </Section>;
}


type SideForm = { kind: 'level' | 'project'; id: string };
function Shift({ h, data, onChange }: Part) {
    const side = (v: unknown): SideForm => { const o = (v ?? {}) as Obj; return o.project ? { kind: 'project', id: String(o.project) } : { kind: 'level', id: String(o.level ?? '') }; }, cur = h.budget?.currency ?? '', of = (s: SideForm) => (s.kind === 'project' ? { project: s.id } : { level: s.id });
    const [f, put] = useForm({ from: side(data.from), to: side(data.to), amount: data.amount ? String(data.amount) : '' }, onChange, (x) => ({ data: { from: of(x.from), to: of(x.to), amount: num(x.amount) }, gaps: [x.from.id ? '' : 'Choose who gives.', x.to.id ? '' : 'Choose who receives.', x.from.id && x.from.id === x.to.id ? 'Choose two different places.' : '', num(x.amount) > 0 ? '' : 'Enter the amount.'].filter(Boolean) }));
    const row = h.projects.find((p) => p.id === f.from.id), can = f.from.kind === 'project' ? (row ? Math.max(0, row.left) : undefined) : h.view[f.from.id]?.free;
    const pick = (label: string, s: SideForm, on: (v: SideForm) => void) => <Section title={label}><Segmented label={label} value={s.kind} onChange={(kind) => on({ kind, id: '' })} options={[{ value: 'level', label: 'A level' }, { value: 'project', label: 'A project' }]} /><SelectField label={s.kind === 'level' ? 'Level *' : 'Project *'} value={s.id} onChange={(e) => on({ ...s, id: e.target.value })}><option value=''>Choose</option>{s.kind === 'level' ? h.levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>) : h.open.filter((p) => p.funded).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</SelectField></Section>;
    return <>{pick('From', f.from, (from) => put({ from }))}{pick('To', f.to, (to) => put({ to }))}<Section title='Amount'><Field label={`Amount (${cur}) *`} inputMode='decimal' value={f.amount} onChange={(e) => put({ amount: digits(e.target.value) })} hint={can !== undefined ? `Free to give: ${money(r2(can), cur)}` : undefined} /></Section></>;
}

interface Live extends Funds { now: number; all: number; sources: Array<{ key: SourceKey; amount: number; room: number }>; asked: Array<{ id: string; kind: string; title: string; amount: number }> }
/** Early money of a project, always from its records of this moment: what is usable, what waits for money, and where the rest can come from. */
function Early({ h, about, data, onChange }: Part) {
    const mode0 = (String(data.mode ?? '') || (about.startsWith('IDEA') ? 'work' : 'quarter')) as keyof typeof EARLY, [live, setLive] = useState<Live | null>(null), [error, setError] = useState(''), touched = useRef(!!data.amount || !!data.mode);
    const room = (m: keyof typeof EARLY) => (live ? (m === 'year' ? live.nextYear : live.later) : 0);
    const out = (x: { mode: keyof typeof EARLY; id: string; amount: string; lines: PlanLine[] }): Made => ({ data: x.mode === 'work' ? { mode: x.mode, id: x.id, lines: linesOut(x.lines) } : { mode: x.mode, id: x.id, amount: num(x.amount) }, gaps: [x.id ? '' : 'Choose the project.', x.mode === 'work' ? (x.lines.length && !x.lines.some((l) => lineGaps(l).length) ? '' : 'Complete what is bought early.') : num(x.amount) > 0 ? '' : 'Enter the amount.', x.mode !== 'work' && live && live.project === x.id && num(x.amount) > room(x.mode) + 0.005 ? `${EARLY[x.mode]} holds ${money(room(x.mode), live.currency)}.` : ''].filter(Boolean) });
    const [f, put] = useForm({ mode: mode0, id: String(data.id ?? about), amount: data.amount ? String(data.amount) : '', lines: [blankLine('asset')] as PlanLine[] }, onChange, out);
    const work = f.mode === 'work', p = h.open.find((x) => x.id === f.id), c = h.cases.find((x) => x.id === f.id), cases = h.cases.filter((x) => x.early), id = work ? '' : f.id;
    useEffect(() => {
        if (!id) { setLive(null); return; } let on = true;
        const read = () => budgetCall<Live>('funds', { id }).then((x) => { if (on) { setLive(x); setError(''); } }).catch((e) => on && setError(messageOf(e))); void read();
        const again = () => document.visibilityState === 'visible' && void read(), t = setInterval(again, 20_000); document.addEventListener('visibilitychange', again);
        return () => { on = false; clearInterval(t); document.removeEventListener('visibilitychange', again); };
    }, [id]);
    // The suggestion follows the records until the person types an own amount.
    useEffect(() => { if (!live || live.project !== f.id || work) return; const s = live.sources.find((x) => x.key === 'quarter' || x.key === 'year'); if (touched.current) put({}); else if (s) put({ mode: s.key as 'quarter' | 'year', amount: String(s.amount) }); else put({ amount: '' }); }, [live]);
    const early = !!live && live.later + live.nextYear > 0.005, want = live ? live.now || live.all : 0, others = live?.sources.filter((s) => SOURCES[s.key].ask !== 'early') ?? [], set = (amount: number) => { touched.current = true; put({ amount: String(amount) }); };
    return <>
        <Section title='Which money is needed early?'>
            <SelectField label={work ? 'Which idea? *' : 'Which project? *'} value={f.id} onChange={(e) => { touched.current = false; put({ id: e.target.value, amount: '' }); }}><option value=''>Choose</option>{(work ? cases : h.open.filter((x) => x.funded)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectField>
            <div role='radiogroup' aria-label='Which money' className='space-y-2'>{(Object.keys(EARLY) as Array<keyof typeof EARLY>).map((k) => { const none = k !== 'work' && !!live && room(k) <= 0.005; return <button key={k} type='button' role='radio' aria-checked={f.mode === k} disabled={none} onClick={() => { const s = live?.sources.find((x) => x.key === k); touched.current = !!live; put({ mode: k, id: (k === 'work') === work ? f.id : '', amount: s ? String(s.amount) : live && k !== 'work' ? String(Math.min(want, room(k)) || '') : '' }); }} className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border px-3 text-left text-sm disabled:opacity-60 ${f.mode === k && !none ? 'border-brand bg-brand/10 font-semibold text-ink' : 'border-line text-soft'}`}><span>{EARLY[k]}</span>{k !== 'work' && live && <span className='shrink-0 tabular-nums'>{none ? 'Nothing' : money(room(k), live.currency)}</span>}</button>; })}</div>
            {work && !cases.length && <p className='text-sm text-soft'>Early work is asked for while the business case is written.</p>}
            {!work && early && <><Field label={`Amount${p ? ` (${p.currency})` : ''} *`} inputMode='decimal' value={f.amount} hint={live ? `Up to ${money(room(f.mode), live.currency)}` : undefined} onChange={(e) => { touched.current = true; put({ amount: digits(e.target.value) }); }} />
                {live && <div className='flex flex-wrap gap-2'>{([['Missing now', live.now], ['For the whole project', live.all]] as Array<[string, number]>).filter(([, v], i, l) => v > 0 && !(i > 0 && l[0][1] >= room(f.mode))).map(([l, v]) => { const x = Math.min(v, room(f.mode)); return <button key={l} type='button' onClick={() => set(x)} className='min-h-11 rounded-full border border-line px-3 text-sm text-ink'>{x < v ? 'All of it' : l}: <b className='tabular-nums'>{money(x, live.currency)}</b></button>; })}</div>}</>}</Section>
        {error && <Alert tone='error'>{error}</Alert>}{id && !live && !error && <Spinner />}
        {live && !work && <Section title='The money now'>
            {live.asked.map((a) => <Alert key={a.id} tone='info'>{a.id} waits already{a.amount ? `, ${money(a.amount, live.currency)}` : ''}. <button type='button' className='min-h-11 font-semibold text-brand' onClick={() => navigate(`${BUDGET}/${a.id}`)}>Open it</button></Alert>)}
            <Facts rows={[['Released', money(live.released, live.currency)], ['On orders and contracts', money(live.committed, live.currency)], ['Usable now', money(live.free, live.currency)], [`Purchases on the way (${live.waiting.length})`, money(live.coming, live.currency)], ['Missing for them', money(live.now, live.currency)], ['Still to buy in the whole project', money(live.rest, live.currency)]]} />
            {live.waiting.length > 0 && <details><summary className='min-h-11 cursor-pointer py-2 text-sm font-semibold text-brand'>What waits for money</summary><ul className='max-h-60 divide-y divide-line overflow-y-auto'>{live.waiting.map((w) => <li key={w.ref + w.title} className='flex justify-between gap-3 py-2 text-sm'><span className='min-w-0 text-ink'>{w.title}<span className='block text-xs text-muted'>{w.ref}</span></span><span className='shrink-0 tabular-nums'>{money(w.amount, live.currency)}</span></li>)}</ul></details>}
            {want <= 0.005 && <Alert tone='success'>The usable money covers everything that is still to buy.</Alert>}
            {want > 0.005 && others.length > 0 && <div className='space-y-2 rounded-xl border border-amber-500 bg-amber-500/10 p-3'><p className='text-sm font-semibold text-ink'>{early ? 'Early release does not cover all of it. Ask for the rest here:' : 'There is no later money of this project to release. Ask for it here:'}</p>{others.map((s) => <div key={s.key} className='flex items-center justify-between gap-2 text-sm text-ink'><span>{SOURCES[s.key].label}<b className='block tabular-nums'>{money(s.amount, live.currency)}</b></span><Button variant='secondary' onClick={() => navigate(`${BUDGET}/ask-${SOURCES[s.key].ask}-${live.project}`)}>Ask</Button></div>)}</div>}
        </Section>}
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
