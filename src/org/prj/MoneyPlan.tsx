import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Download, HelpCircle, Star, TriangleAlert } from 'lucide-react';
import { Alert, Field, SelectField, TextArea } from '../../components/ui';
import { Badge, Button, Toggle } from '../../admin/kit';
import { Segmented } from '../../components/screen';
import Sheet from '../../components/Sheet';
import { buildXlsx, downloadBlob, type Cell } from '../../lib/xlsx';
import { Facts, Section } from '../PoExtras';
import { money } from './moneyView';
import { DEP_LABEL, MODELS, PER_YEAR, TERM_LABEL, advise, bestMix, breakEven, compare, impact, measure, modelOf, r2, readTerms, whatIf, type Compared, type Cost, type DepMethod, type FinanceRules, type Plan, type Terms, type Year } from '../../shared/projectFinance';

// The money of a project: what it brings, where the money comes from, what each way of paying costs, and every year in one table.

export interface Room { level: string; currency: string; free: number; rate: number }
const digits = (v: string) => v.replace(/[^\d.]/g, ''), show = (n: number) => (n ? String(n) : ''), short = (n: number, cur: string) => `${cur} ${Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(Math.abs(n) >= 1e8 ? 0 : 1)}M` : Math.abs(n) >= 1e4 ? `${Math.round(n / 1e3)}K` : Math.round(n).toLocaleString()}`;
/** What the words mean, for people who are not in finance. */
const MEANS: Record<string, string> = {
    'Worth today': 'NPV. Everything the project earns, less everything it costs, in the value of today. Above zero, it is worth doing.', 'Return a year': 'IRR. What the money in the project earns each year. It should be above what money costs you.', 'Paid back in': 'Payback. When the project has earned back what was spent.', 'Cost a year': 'EAC. The whole cost of buying, running and maintaining it, spread over each year of use.',
    'Payment cover': 'DSCR. How many times the project earns its own payments in the hardest year. Below 1 it cannot pay them itself.', 'Value for each 1': 'Profitability index. What each 1 spent brings back in the value of today.', 'Cost of money': 'WACC. The average yearly cost of the money of owners and lenders, after tax.', 'Real rate': 'Effective yearly interest, with fees and the way payments fall.',
};
export function Tile({ k, value, tone, sub }: { k: string; value: ReactNode; tone?: 'good' | 'bad'; sub?: ReactNode }) {
    const [open, setOpen] = useState(false);
    return <button type='button' aria-expanded={open} onClick={() => setOpen(!open)} className='flex flex-col items-stretch justify-start rounded-xl border border-line bg-panel p-3 text-left'><p className='flex items-center justify-between gap-1 text-xs text-muted'>{k}{MEANS[k] && <HelpCircle className='h-3.5 w-3.5 shrink-0' />}</p><p className={`break-words text-lg font-bold tabular-nums ${tone === 'bad' ? 'text-danger' : tone === 'good' ? 'text-brand' : 'text-ink'}`}>{value}</p>{sub && <p className='text-xs text-soft'>{sub}</p>}{open && MEANS[k] && <p className='mt-1 border-t border-line pt-1 text-xs text-ink'>{MEANS[k]}</p>}</button>;
}

/** Cash of each year as bars, and what adds up as a line. */
export function CashChart({ years, cur }: { years: Year[]; cur: string }) {
    const [at, setAt] = useState<number | null>(null), W = 340, H = 170, all = years.flatMap((y) => [y.cash, y.cumulative]), hi = Math.max(1, ...all), lo = Math.min(0, ...all), y0 = (v: number) => 8 + ((hi - v) / (hi - lo)) * (H - 26), bw = (W - 8) / years.length, x = (i: number) => 4 + i * bw + bw / 2, on = at === null ? null : years[at];
    return <figure className='space-y-1'>
        <svg viewBox={`0 0 ${W} ${H}`} className='mx-auto w-full max-w-2xl' role='img' aria-label={`Cash each year, from ${money(Math.round(years[0]?.cash ?? 0), cur)} at the start to ${money(Math.round(years[years.length - 1]?.cumulative ?? 0), cur)} in total`}>
            <line x1='4' x2={W - 4} y1={y0(0)} y2={y0(0)} className='stroke-line' strokeWidth='1' />
            {years.map((y, i) => <g key={y.year}><rect x={x(i) - Math.max(2, bw * 0.34)} width={Math.max(4, bw * 0.68)} y={y0(Math.max(0, y.cash))} height={Math.max(1, Math.abs(y0(y.cash) - y0(0)))} rx='2' className={y.cash < 0 ? 'fill-danger' : 'fill-brand'} opacity={at === null || at === i ? 0.85 : 0.35} />{(i % Math.ceil(years.length / 11) === 0 || i === years.length - 1) && <text x={x(i)} y={H - 4} textAnchor='middle' className='fill-muted text-[9px]'>{y.year}</text>}</g>)}
            <polyline points={years.map((y, i) => `${x(i)},${y0(y.cumulative)}`).join(' ')} fill='none' className='stroke-ink' strokeWidth='1.6' strokeDasharray='4 3' />
            {years.map((y, i) => <rect key={`t${y.year}`} x={x(i) - bw / 2} y='0' width={bw} height={H} fill='transparent' onClick={() => setAt(at === i ? null : i)} />)}
        </svg>
        <figcaption className='flex flex-wrap gap-x-4 gap-y-1 text-xs text-soft'>{on ? <span className='font-semibold text-ink'>Year {on.year}: {money(Math.round(on.cash), cur)}, in total {money(Math.round(on.cumulative), cur)}</span> : <><span className='flex items-center gap-1'><i className='h-2.5 w-2.5 rounded-sm bg-brand' />Cash of the year</span><span className='flex items-center gap-1'><i className='h-0 w-4 border-t-2 border-dashed border-ink' />Added up</span></>}</figcaption>
    </figure>;
}
const m = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });
type Shown = { name: string; sub: string; right: string; bad: boolean; below: string; facts: Array<[string, ReactNode]>; warn?: string[] };
const YEAR_FACTS: Array<[keyof Year, string]> = [['benefit', 'Brings'], ['running', 'Running costs'], ['service', 'Use and PPP charges'], ['ebitda', 'Before depreciation (EBITDA)'], ['depreciation', 'Depreciation'], ['interest', 'Interest and fees'], ['oldAsset', 'Old asset, gain or loss'], ['grant', 'Grant earned'], ['profit', 'Profit before tax'], ['tax', 'Tax'], ['net', 'Profit after tax'], ['principal', 'Debt repaid'], ['cash', 'Cash of the year'], ['cumulative', 'Cash added up'], ['owed', 'Still owed'], ['book', 'Book value'], ['cover', 'Payment cover']];
const red = (n: number, text = m(n)): ReactNode => (n < 0 ? <span className='text-danger'>{text}</span> : text);
const yearRow = (y: Year): Shown => ({ name: y.year === 0 ? 'Start' : `Year ${y.year}`, sub: y.year === 0 ? 'What is paid first' : `Brings ${m(y.benefit)}, runs at ${m(y.running)}`, right: m(y.cash), bad: y.cash < 0, below: `added up ${m(y.cumulative)}`, facts: YEAR_FACTS.filter(([k]) => y[k] !== null && (Number(y[k]) !== 0 || ['benefit', 'cash', 'cumulative'].includes(k))).map(([k, l]) => [l, k === 'cover' ? `${y.cover} times` : red(Number(y[k]))]) });
const wayRow = (x: Compared): Shown => ({ name: x.label, sub: `${x.owned ? 'It is yours' : 'It is not yours'}${x.ratePct === null ? '' : `, real rate ${Math.round(x.ratePct * 100) / 100}%`}`, right: m(x.yearCost), bad: false, below: 'a year after tax', warn: x.warnings, facts: [['Cost a year after tax', m(x.yearCost)], ['Paid in total', m(x.total)], ['Cost of the money', red(x.extra)], ["In today's money", m(x.today)], ['At the start', m(x.upfront)], ['Each year', m(x.yearly)], ['Years', String(x.years)], ...(x.cover === null ? [] : [['Payment cover', `${x.cover} times`] as [string, ReactNode]])] });
/** A list to read at a glance. A row opens with everything behind it. */
function Lines({ title, rows, file, sheet, empty }: { title: string; rows: Shown[]; file: string; sheet: () => [string[], Cell[][]]; empty: string }) {
    const [open, setOpen] = useState<Shown | null>(null);
    return <Section title={title} right={rows.length ? <button type='button' aria-label='Download Excel' className='flex h-11 w-11 items-center justify-center rounded-xl text-soft active:bg-line' onClick={() => { const [head, body] = sheet(); downloadBlob(buildXlsx(title, head, body), `${file}.xlsx`); }}><Download aria-hidden className='h-5 w-5' /></button> : undefined}>
        {rows.length ? <ul className='divide-y divide-line'>{rows.map((x) => <li key={x.name}><button type='button' onClick={() => setOpen(x)} className='flex min-h-14 w-full items-center gap-2 py-2 text-left text-sm active:bg-line'><span className='min-w-0 flex-1'><span className='block break-words font-semibold text-ink'>{x.name}</span><span className='block break-words text-xs text-soft'>{x.sub}</span>{x.warn?.[0] && <span className='flex items-start gap-1 text-xs text-soft'><TriangleAlert aria-hidden className='mt-0.5 h-3.5 w-3.5 shrink-0 text-warn' />{x.warn[0]}</span>}</span><span className='shrink-0 text-right tabular-nums'><span className={`block font-semibold ${x.bad ? 'text-danger' : 'text-ink'}`}>{x.right}</span><span className='block text-xs text-soft'>{x.below}</span></span><ChevronRight aria-hidden className='h-4 w-4 shrink-0 text-muted' /></button></li>)}</ul> : <p className='text-sm text-soft'>{empty}</p>}
        {open && <Sheet title={open.name} onClose={() => setOpen(null)}><Facts rows={open.facts} />{open.warn?.map((w) => <p key={w} className='flex items-start gap-1.5 text-sm text-ink'><TriangleAlert aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-warn' />{w}</p>)}</Sheet>}
    </Section>;
}

/** Everything the plan says, for the person who writes it and for everyone who decides on it. */
export function MoneyResult({ plan, cost, rules, room, currency, codes, onUse }: { plan: Plan; cost: Cost; rules: FinanceRules; room: Room | null; currency: string; codes: string[]; /** Puts the advice into the plan. */ onUse?: (sources: Plan['sources']) => void }) {
    const [more, setMore] = useState<'years' | 'models' | 'if'>('years'), key = JSON.stringify([plan, cost, room, codes]);
    const x = useMemo(() => { const v = measure(plan, cost), y = impact(plan, cost), available = room && room.rate ? room.free * room.rate : null, list = compare(plan, cost, rules, { available }, codes); return { v, y, list, tip: advise(list, (n) => money(Math.round(n), currency), list[0]?.fits ? null : bestMix(plan, cost, rules, list, { available })), cases: whatIf(plan, cost), even: breakEven(plan, cost) }; }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!(cost.total > 0)) return <Alert tone='info'>Enter the scope with its costs first.</Alert>;
    const { v, y, list, tip, cases, even } = x, chosen = plan.sources.filter((s) => s.pct > 0), pays = y.years.some((r) => r.interest + r.principal + r.service > 0);
    return <>
        <div className='grid grid-cols-2 gap-2 sm:grid-cols-3'>
            <Tile k='Worth today' value={short(v.npv, currency)} tone={v.npv >= 0 ? 'good' : 'bad'} sub={v.npv >= 0 ? 'It earns more than it costs' : 'It costs more than it earns'} />
            <Tile k='Return a year' value={v.irr === null ? 'None' : `${v.irr}%`} tone={v.irr !== null && v.irr >= plan.discountPct ? 'good' : 'bad'} sub={<>Money costs {plan.discountPct}%</>} />
            <Tile k='Paid back in' value={v.payback === null ? 'Never' : `${v.payback} years`} tone={v.payback !== null && v.payback <= rules.maxPayback ? 'good' : 'bad'} sub={v.discounted === null ? undefined : `${v.discounted} years in today's money`} />
            <Tile k='Cost a year' value={short(v.yearly, currency)} sub={`Over ${plan.life} years of use`} />
            <Tile k='Value for each 1' value={v.index || 'None'} sub={v.mirr === null ? undefined : `Return with reinvestment ${v.mirr}%`} />
            <Tile k='Payment cover' value={!pays || y.cover === null ? 'No debt' : `${y.cover} times`} tone={!pays || y.cover === null ? undefined : y.cover >= rules.minCover ? 'good' : 'bad'} sub={pays && y.cover !== null ? `At least ${rules.minCover} is asked` : undefined} />
        </div>
        {tip && <section className='flex gap-3 rounded-2xl border-2 border-brand bg-panel p-3'><Star className='mt-0.5 h-5 w-5 shrink-0 text-brand' /><div className='min-w-0 space-y-1 text-sm'><p className='font-semibold text-ink'>Best way to pay: {tip.sources ? tip.sources.map((s) => `${modelOf(s.code)?.label} ${s.pct}%`).join(' + ') : modelOf(tip.code)?.label}</p><p className='text-soft'>{tip.text}</p>{chosen.length > 0 && <p className='text-soft'>Chosen: {chosen.map((s) => `${modelOf(s.code)?.label} ${s.pct}%`).join(', ')}. Paid in total {money(Math.round(y.total), currency)}.</p>}{onUse && <Button variant='secondary' onClick={() => onUse(tip.sources ?? [{ code: tip.code, pct: 100, terms: plan.sources.find((s) => s.code === tip.code)?.terms ?? rules.terms[tip.code] }])}>Use this</Button>}</div></section>}
        <Section title='Cash over the years'><CashChart years={y.years} cur={currency} />{y.worst < 0 && <p className='text-xs text-soft'>The most money tied up at one time: {money(Math.round(-y.worst), currency)}.</p>}</Section>
        <Segmented label='Details' value={more} onChange={setMore} options={[{ value: 'years', label: 'Every year' }, { value: 'models', label: 'All ways to pay' }, { value: 'if', label: 'What if' }]} />
        {more === 'years' && <Lines title={`Every year (${currency})`} file='MEMS_project_years' empty='No figures yet.' rows={y.years.map(yearRow)} sheet={() => [['Year', ...YEAR_FACTS.map(([, l]) => l)], y.years.map((r): Cell[] => [r.year, ...YEAR_FACTS.map(([k]) => r[k] as Cell)])]} />}
        {more === 'models' && <Lines title={`All ways to pay (${currency})`} file='MEMS_ways_to_pay' empty='No way to pay is switched on.' rows={list.map(wayRow)} sheet={() => [['Way to pay', 'Cost a year after tax', 'Paid in total', 'Cost of the money', "In today's money", 'At the start', 'Each year', 'Real rate %', 'Payment cover', 'Yours', 'Years', 'To watch'], list.map((r): Cell[] => [r.label, r.yearCost, r.total, r.extra, r.today, r.upfront, r.yearly, r.ratePct, r.cover, r.owned ? 'Yes' : 'No', r.years, r.warnings.join('. ')])]} />}
        {more === 'if' && <Section title='If things go differently'><ul className='divide-y divide-line'>{cases.map((c) => <li key={c.key} className='flex items-center justify-between gap-3 py-2 text-sm'><span className='text-ink'>{c.label}</span><span className='shrink-0 text-right'><span className={`block font-semibold tabular-nums ${c.npv >= 0 ? 'text-ink' : 'text-danger'}`}>{short(c.npv, currency)}</span><span className='block text-xs text-muted'>{c.irr === null ? 'no return' : `${c.irr}%`}{c.payback !== null ? `, ${c.payback} years` : ''}</span></span></li>)}</ul>{even !== null && <p className='text-sm text-soft'>It is worth doing from {money(Math.round(even), currency)} of benefits a year. The plan has {money(plan.benefit, currency)}.</p>}</Section>}
    </>;
}

/** The terms of one way to pay. */
export function TermsSheet({ code, terms, onClose, onDone, title }: { code: string; terms: Terms; onClose: () => void; onDone: (t: Terms) => void; title?: string }) {
    const [t, setT] = useState<Record<string, string | boolean>>(() => Object.fromEntries(Object.entries(terms).map(([k, v]) => [k, typeof v === 'boolean' ? v : String(v)]))), f = modelOf(code)!.family, use = f === 'service' || f === 'ppp', put = (k: string, v: string | boolean) => setT({ ...t, [k]: v }), N = (k: keyof Terms, label: string, hint?: string) => <Field label={label} hint={hint} inputMode='decimal' value={String(t[k])} onChange={(e) => put(k, digits(e.target.value))} />;
    return <Sheet title={title ?? modelOf(code)!.label} onClose={onClose} footer={<Button className='flex-1' onClick={() => onDone(readTerms(t, terms))}>Apply</Button>}>
        <div className='grid grid-cols-2 items-start gap-3'>
            {N('ratePct', use ? 'Return of the provider, % a year' : f === 'equity' ? 'Return owners expect, %' : t.way === 'flat' ? 'Fixed charge, % a year' : 'Interest, % a year')}{N('years', 'Years')}
            <SelectField label='Payments' value={String(t.perYear)} onChange={(e) => put('perYear', e.target.value)}>{[12, 4, 2, 1].map((p) => <option key={p} value={p}>{PER_YEAR[p]}</option>)}</SelectField>
            {!use && f !== 'equity' && N('depositPct', 'Deposit, %')}{!use && N('feePct', 'Fees at the start, %')}
            {use ? N('risePct', 'Rises each year by, %') : f !== 'equity' && N('balloonPct', f === 'lease' ? 'Price to buy it at the end, %' : 'Left for the last payment, %')}{!use && f !== 'equity' && f !== 'lease' && N('graceMonths', 'Months without repayment')}
            {use && N('servicePerYear', 'Running it, a year')}{(use || f === 'lease') && N('yearly', 'Price offered, a year', 'Leave 0 to work it out')}
        </div>
        {!use && f !== 'equity' && <SelectField label='How it is repaid' value={String(t.way)} onChange={(e) => put('way', e.target.value)}>{Object.entries(TERM_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>}
        {f === 'lease' && <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>Paid at the start of each period</span><Toggle label='Paid at the start of each period' checked={t.advance === true} onChange={(v) => put('advance', v)} /></div>}
    </Sheet>;
}

/** Where the money comes from: one way, or several with their shares. */
export function Sources({ plan, cost, rules, codes, currency, saleMost, onChange }: { plan: Plan; cost: Cost; rules: FinanceRules; codes: string[]; currency: string; /** Most that the sale of the old asset may give. */ saleMost: number; onChange: (p: Partial<Plan>) => void }) {
    const [edit, setEdit] = useState(''), total = r2(plan.sources.reduce((s, x) => s + x.pct, 0)), offered = MODELS.filter((x) => x.code === 'sale' ? saleMost > 0 || plan.sources.some((s) => s.code === 'sale') : codes.includes(x.code)), at = (code: string) => plan.sources.find((s) => s.code === code);
    const toggle = (code: string) => { if (at(code)) { onChange({ sources: plan.sources.filter((s) => s.code !== code) }); return; } const left = Math.max(0, r2(100 - total)), most = code === 'sale' && cost.total ? Math.floor((saleMost / cost.total) * 10000) / 100 : 100, pct = Math.min(most, left || (plan.sources.length ? 0 : 100)); onChange({ sources: [...plan.sources, { code, pct, terms: rules.terms[code] }] }); };
    const even = () => { const n = plan.sources.length, part = Math.floor(10000 / n) / 100; onChange({ sources: plan.sources.map((s, i) => ({ ...s, pct: i === n - 1 ? r2(100 - part * (n - 1)) : part })) }); }, editing = at(edit);
    return <Section title='Where does the money come from?' right={<Badge tone={Math.abs(total - 100) < 0.01 ? 'brand' : 'warn'}>{total}%</Badge>}>
        <ul className='space-y-2'>{offered.map((x) => { const s = at(x.code); return <li key={x.code} className={`rounded-xl border ${s ? 'border-brand' : 'border-line'}`}>
            <button type='button' role='checkbox' aria-checked={!!s} onClick={() => toggle(x.code)} className='flex min-h-12 w-full items-center gap-3 p-3 text-left'><span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${s ? 'border-brand bg-brand text-onbrand' : 'border-line'}`}>{s && '✓'}</span><span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-ink'>{x.label}</span><span className='block text-xs text-soft'>{x.text}</span></span></button>
            {s && <div className='space-y-2 px-3 pb-3'><div className='grid grid-cols-[6rem_1fr_auto] items-end gap-2'><Field label='Share, %' inputMode='decimal' value={show(s.pct)} onChange={(e) => onChange({ sources: plan.sources.map((y) => (y.code === x.code ? { ...y, pct: Math.min(100, Number(digits(e.target.value)) || 0) } : y)) })} /><p className='pb-3 text-sm tabular-nums text-ink'>{money(Math.round((cost.total * s.pct) / 100), currency)}</p>{!['own', 'sale', 'grant'].includes(x.family) && <Button variant='secondary' onClick={() => setEdit(x.code)}>Terms</Button>}</div>
                {!['own', 'sale', 'grant'].includes(x.family) && <p className='text-xs text-soft'>{s.terms.ratePct}% a year, {s.terms.years} years, {PER_YEAR[s.terms.perYear].toLowerCase()}{s.terms.depositPct ? `, deposit ${s.terms.depositPct}%` : ''}</p>}
                <p className='flex gap-1.5 text-xs text-soft'><TriangleAlert className='mt-0.5 h-3.5 w-3.5 shrink-0 text-warn' />{x.care}</p></div>}
        </li>; })}</ul>
        {plan.sources.length > 1 && Math.abs(total - 100) > 0.01 && <Button variant='secondary' onClick={even}>Share equally</Button>}
        {plan.sources.some((s) => s.code !== 'cash' && s.pct > 0) && <TextArea label='Why this way? *' rows={2} value={plan.reason} maxLength={2000} onChange={(e) => onChange({ reason: e.target.value })} />}
        {editing && <TermsSheet code={edit} terms={editing.terms} onClose={() => setEdit('')} onDone={(terms) => { onChange({ sources: plan.sources.map((y) => (y.code === edit ? { ...y, terms } : y)) }); setEdit(''); }} />}
    </Section>;
}

/** What it costs to run, and the rules of the sum. Finance sets the starting values. */
export function PlanInputs({ plan, rules, currency, onChange, derived }: { /** The yearly costs come from the scope lines. */ derived?: boolean; plan: Plan; rules: FinanceRules; currency: string; onChange: (p: Partial<Plan>) => void }) {
    const [open, setOpen] = useState(false), N = (k: keyof Plan, label: string, hint?: string) => <Field label={label} hint={hint} inputMode='decimal' value={show(Number(plan[k]))} placeholder='0' onChange={(e) => onChange({ [k]: Number(digits(e.target.value)) || 0 })} />;
    return <Section title={`Each year of use (${currency})`}>
        <Facts rows={[['It brings', <b key='b'>{money(plan.benefit, currency)}</b>], ...(derived ? ([['Maintenance', plan.upkeep], ['Energy and water', plan.energy], ['People', plan.labour], ['Other costs', plan.other]] as Array<[string, number]>).filter(([, v]) => v > 0).map(([l, v]) => [l, money(v, currency)] as [string, ReactNode]) : [])]} />{derived && <p className='text-xs text-soft'>From the opportunity analysis and the yearly cost items.</p>}
        <div className='grid grid-cols-2 gap-3'>{!derived && <>{N('upkeep', 'Maintenance')}{N('energy', 'Energy and water')}{N('labour', 'People')}{N('other', 'Other costs')}</>}{N('life', 'Years of use *')}{N('residualPct', 'Worth at the end, %')}</div>
        <button type='button' aria-expanded={open} onClick={() => setOpen(!open)} className='flex min-h-11 w-full items-center justify-between text-sm font-semibold text-ink'>Tax, depreciation and rates<ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} /></button>
        {open && <div className='grid grid-cols-2 items-start gap-3'>
            <SelectField label='Depreciation' value={plan.method} onChange={(e) => onChange({ method: e.target.value as DepMethod })}>{Object.entries(DEP_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>
            {N('taxPct', 'Tax on profit, %')}{N('discountPct', 'Cost of money, %', 'WACC')}{N('borrowPct', 'Bank interest, %')}{N('growthPct', 'Benefits grow, % a year')}{N('costRisePct', 'Costs rise, % a year')}{N('rampPct', 'Benefit in the first year, %')}{N('stock', 'Extra stock and cash needed')}
            <SelectField className='col-span-2' label='A year with a loss' value={plan.taxLosses} onChange={(e) => onChange({ taxLosses: e.target.value as Plan['taxLosses'] })}><option value='offset'>Lowers the tax of the organization at once</option><option value='forward'>Lowers the tax of later years</option></SelectField>
        </div>}
        {!rules.confirmed && <p className='text-xs text-soft'>Finance has not confirmed the rates yet. These are starting values.</p>}
    </Section>;
}
