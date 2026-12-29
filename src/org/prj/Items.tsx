import { useState, type ReactNode } from 'react';
import { ChevronRight, FileText, Paperclip, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { Alert, Field, SearchField, SelectField, TextArea } from '../../components/ui';
import { Badge, Button, Toggle, useLoad } from '../../admin/kit';
import { Segmented, messageOf } from '../../components/screen';
import Sheet from '../../components/Sheet';
import { Facts, Section, todayIso } from '../PoExtras';
import { money } from './moneyView';
import { ASPECT, EFFECT, OPTION_KEYS, RUN, addLines, attrsOf, baseCode, bestOption, categoriesOf, entriesOf, entryOf, firstLines, mustQuote, needText, perYear, readNeedItems, readOptions, readProposals, usualLines, weighOption, type Aspect, type Effect, type Entry, type Lists, type NeedRow, type OptionRow, type ProposalRow, type QuoteRow, type QuoteRule, type Ratings, type ScopeLine, type Weighed } from '../../shared/projectItems';
import { AttachButton, openFile } from './Files';
import { UnitPick } from './CaseEditor';
import type { Ref } from './Ideas';

// Needs, proposals and their scope lines, added one at a time from the lists of MEMS and of the organization.

interface Loaded { lists: Lists; /** First month of the budget year. */ startMonth: number; currencies: Array<{ code: string; name: string }> }
let kept: Promise<Loaded> | null = null;
export const forgetLists = () => { kept = null; };
export const useLists = () => useLoad(() => (kept ??= callBackend<Loaded>('/api/org/prj/lists/get').catch((e) => { kept = null; throw e; })), []);
const digits = (v: string) => v.replace(/[^\d.]/g, ''), n = (v: string) => Number(v) || 0, show = (v: number | null) => (v ? String(v) : ''), uid = (p: string) => `${p}${Date.now().toString(36).slice(-7)}${Math.floor(Math.random() * 36).toString(36)}`;
const Bin = ({ label, onClick }: { label: string; onClick: () => void }) => <button type='button' aria-label={label} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={onClick}><Trash2 className='h-4 w-4' /></button>;
export const EstimateNote = () => <p className='text-xs text-soft'>Estimates only, for the proposal and its return. They are not an order or a budget.</p>;
const Amount = ({ label, value, currency, onChange, disabled, hint }: { label: string; value: string; currency: string; onChange: (v: string) => void; disabled?: boolean; hint?: string }) => <Field label={label} inputMode='decimal' value={value} disabled={disabled} hint={hint ?? (n(value) >= 1000 ? money(n(value), currency) : undefined)} onChange={(e) => onChange(digits(e.target.value))} />;

/** Category, then subcategory, with what each one means. */
export function ListPick({ list, category, code, onChange, names = ['Category *', 'Subcategory *'] }: { list: Entry[]; category: string; code: string; onChange: (category: string, code: string) => void; names?: [string, string] }) {
    const e = entryOf(list, code), c = entryOf(list, category), label = (x: Entry) => `${x.name}${x.local ? ' (own)' : ''}`;
    return <div className='space-y-3'>
        <SelectField label={names[0]} value={category} hint={c && !e ? c.description : undefined} onChange={(x) => onChange(x.target.value, '')}><option value=''>Choose</option>{categoriesOf(list, category).map((x) => <option key={x.code} value={x.code}>{label(x)}</option>)}</SelectField>
        <SelectField label={names[1]} value={code} disabled={!category} hint={e ? `${e.code}. ${e.description}` : undefined} onChange={(x) => onChange(category, x.target.value)}><option value=''>Choose</option>{entriesOf(list, category, code).map((x) => <option key={x.code} value={x.code}>{label(x)}</option>)}</SelectField>
    </div>;
}
const Row = ({ title, sub, right, onOpen, onRemove, remove }: { title: string; sub: ReactNode; right?: ReactNode; onOpen?: () => void; onRemove?: () => void; remove: string }) => <li className='flex items-center gap-1'><button type='button' disabled={!onOpen} onClick={onOpen} className='flex min-h-14 min-w-0 flex-1 items-center justify-between gap-3 py-2 text-left text-sm'><span className='min-w-0'><span className='block break-words font-semibold text-ink'>{title}</span><span className='block break-words text-xs text-soft'>{sub}</span></span>{right && <span className='shrink-0 text-right tabular-nums text-ink'>{right}</span>}</button>{onRemove && <Bin label={remove} onClick={onRemove} />}</li>;

// ----- Needs -----

const NEED: NeedRow = { id: '', category: '', code: '', name: '', description: '', qty: 0, target: null, uomCategory: '', uom: '', unit: '', notes: '', effect: '', how: 'amount', yearQty: 0, price: 0, cost: 0, yearly: 0, aspect: '', benefit: '', driver: '' };
export function Needs({ r, lists, value, onChange, full }: { r: Ref; lists: Lists; value: NeedRow[]; onChange?: (v: NeedRow[]) => void; /** In the business case a target can be set too. */ full?: boolean }) {
    const [edit, setEdit] = useState<NeedRow | null>(null), rows = readNeedItems(value), total = rows.reduce((s, x) => s + x.yearly, 0);
    return <Section title={onChange ? 'Problems and needs *' : 'Problems and needs'} right={total ? <span className='text-sm font-semibold tabular-nums text-ink'>{money(total, r.currency)} a year</span> : undefined}>
        {rows.length > 0 && <ul className='divide-y divide-line'>{rows.map((x, i) => <Row key={x.id} title={x.name} sub={<>{[x.qty ? `${x.qty.toLocaleString()} ${x.unit}` : '', x.target !== null ? `to ${x.target.toLocaleString()} ${x.unit}` : '', entryOf(lists.needs, x.category)?.name, x.effect ? EFFECT[x.effect] : 'Money effect not set'].filter(Boolean).join(', ')}{!onChange && x.description ? <span className='block text-ink'>{x.description}</span> : null}{!onChange && x.how === 'qty' && x.yearly > 0 ? <span className='block'>{x.yearQty.toLocaleString()} a year at {money(x.price)}{x.effect === 'earns' ? `, less ${money(x.cost)} to make` : ''}</span> : null}</>} right={x.yearly ? money(x.yearly) : undefined} remove={`Remove ${x.name}`} onOpen={onChange ? () => setEdit(x) : undefined} onRemove={onChange ? () => onChange(value.filter((_, k) => k !== i)) : undefined} />)}</ul>}
        {onChange && value.length < 40 && <Button className='w-full' variant={value.length ? 'secondary' : 'primary'} onClick={() => setEdit({ ...NEED, id: uid('n') })}><Plus className='h-4 w-4' /> {value.length ? 'Another need' : 'Add a need'}</Button>}
        {edit && onChange && <NeedSheet r={r} list={lists.needs} x={edit} full={full} onClose={() => setEdit(null)} onDone={(x) => { onChange(value.some((y) => y.id === x.id) ? value.map((y) => (y.id === x.id ? x : y)) : [...value, x]); setEdit(null); }} />}
    </Section>;
}
type MoneyText = { yearQty: string; price: string; cost: string; yearly: string };
/** What a need does to money: the return of the project is worked out from it. */
function NeedMoney({ f, t, row, currency, put, type }: { f: NeedRow; t: MoneyText; row: NeedRow; currency: string; put: (p: Partial<NeedRow>) => void; type: (x: Partial<MoneyText>) => void }) {
    const counts = f.effect !== '' && f.effect !== 'none';
    return <>
        <SelectField label='What does it do to money? *' value={f.effect} onChange={(e) => put({ effect: e.target.value as Effect })}><option value=''>Choose</option>{Object.entries(EFFECT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>
        {counts && <div className='space-y-3 rounded-xl border border-line p-3'>
            <Segmented label='How is it known?' value={f.how} onChange={(how) => put({ how })} options={[{ value: 'amount', label: 'Amount a year' }, { value: 'qty', label: 'Quantity and price' }]} />
            {f.how === 'amount' ? <Amount label={`Amount a year (${currency})`} currency={currency} value={t.yearly} onChange={(yearly) => type({ yearly })} /> : <>
                <Field label={`${f.effect === 'earns' ? 'More sold' : 'Quantity'} a year${f.unit ? ` (${f.unit})` : ''}`} inputMode='decimal' value={t.yearQty} onChange={(e) => type({ yearQty: digits(e.target.value) })} />
                <div className='grid grid-cols-2 gap-3'><Field label={`${f.effect === 'earns' ? 'Selling price' : 'Price'} of one`} inputMode='decimal' value={t.price} onChange={(e) => type({ price: digits(e.target.value) })} />{f.effect === 'earns' && <Field label='Cost to make one' inputMode='decimal' value={t.cost} onChange={(e) => type({ cost: digits(e.target.value) })} />}</div>
                <p className='text-sm text-ink'>{row.yearly ? <b>{money(row.yearly, currency)} a year</b> : 'Leave it empty when the price is not known. The need still counts, without money.'}{f.effect === 'earns' && row.yearly > 0 ? '. Finance checks the price and the cost.' : ''}</p></>}
            <EstimateNote />
        </div>}
    </>;
}
/** The yearly returns, one for each need, to correct where the return is read. */
export function Returns({ value, currency, onChange }: { value: NeedRow[]; currency: string; onChange: (v: NeedRow[]) => void }) {
    const rows = readNeedItems(value), [edit, setEdit] = useState<NeedRow | null>(null), total = rows.reduce((s, x) => s + x.yearly, 0);
    return <Section title='What it brings a year' right={<span className='text-sm font-semibold tabular-nums text-ink'>{money(total, currency)}</span>}>
        {rows.length ? <ul className='divide-y divide-line'>{rows.map((x) => <li key={x.id}><button type='button' aria-label={`Change the return of ${x.name}`} onClick={() => setEdit(x)} className='flex min-h-14 w-full items-center gap-3 py-2 text-left text-sm'><span className='min-w-0 flex-1'><span className='block break-words font-semibold text-ink'>{x.name}</span><span className='block text-xs text-soft'>{x.effect ? EFFECT[x.effect] : 'Money effect not set'}</span></span><span className='shrink-0 text-right tabular-nums text-ink'>{x.yearly ? money(x.yearly) : <span className='text-brand'>Set</span>}{x.yearly > 0 && total > 0 && <span className='block text-xs text-soft'>{Math.round((x.yearly / total) * 1000) / 10}%</span>}</span><Pencil aria-hidden className='h-4 w-4 shrink-0 text-muted' /></button></li>)}</ul> : <p className='text-sm text-soft'>Add a need first. Each one can bring money.</p>}
        {edit && <ReturnSheet x={edit} currency={currency} onClose={() => setEdit(null)} onDone={(x) => { onChange(rows.map((y) => (y.id === x.id ? x : y))); setEdit(null); }} />}
    </Section>;
}
function ReturnSheet({ x, currency, onClose, onDone }: { x: NeedRow; currency: string; onClose: () => void; onDone: (x: NeedRow) => void }) {
    const [f, setF] = useState(x), [t, setT] = useState<MoneyText>({ yearQty: show(x.yearQty), price: show(x.price), cost: show(x.cost), yearly: show(x.yearly) }), row = readNeedItems([{ ...f, yearQty: n(t.yearQty), price: n(t.price), cost: n(t.cost), yearly: n(t.yearly) }])[0];
    return <Sheet title={x.name} onClose={onClose} footer={<Button className='w-full' disabled={!f.effect} onClick={() => onDone(row)}>Apply</Button>}><NeedMoney f={f} t={t} row={row} currency={currency} put={(p) => setF({ ...f, ...p })} type={(y) => setT({ ...t, ...y })} /></Sheet>;
}
function NeedSheet({ r, list, x, full, onClose, onDone }: { r: Ref; list: Entry[]; x: NeedRow; full?: boolean; onClose: () => void; onDone: (x: NeedRow) => void }) {
    const [f, setF] = useState(x), [t, setT] = useState({ qty: show(x.qty), target: x.target === null ? '' : String(x.target), yearQty: show(x.yearQty), price: show(x.price), cost: show(x.cost), yearly: show(x.yearly) }), [tried, setTried] = useState(false), put = (p: Partial<NeedRow>) => setF({ ...f, ...p }), a = attrsOf(list, f.code);
    const row = readNeedItems([{ ...f, qty: n(t.qty), target: t.target, yearQty: n(t.yearQty), price: n(t.price), cost: n(t.cost), yearly: n(t.yearly) }])[0], gap = !f.code ? 'Choose the category and subcategory.' : f.name.trim().length < 3 ? 'Enter a name.' : f.description.trim().length < 10 ? 'Describe it in at least 10 characters.' : !f.effect ? 'Say what it does to money.' : row.qty > 0 && !f.uom ? 'Choose the unit.' : '';
    return <Sheet title={x.code ? 'Need' : 'New need'} onClose={onClose} footer={<div className='w-full space-y-2'>{tried && gap && <p role='alert' className='text-sm text-danger'>{gap}</p>}<Button className='w-full' onClick={() => { if (gap) setTried(true); else onDone({ ...row, aspect: a.aspect ?? 'money', benefit: a.benefit ?? '', driver: a.driver ?? '' }); }}>{x.code ? 'Apply' : 'Add'}</Button></div>}>
        <ListPick list={list} category={f.category} code={f.code} onChange={(category, code) => { const was = entryOf(list, f.code)?.name ?? '', e = entryOf(list, code); put({ category, code, name: !f.name || f.name === was ? e?.name ?? '' : f.name, effect: (attrsOf(list, code).effect as Effect) || f.effect }); }} />
        <Field label='Name *' value={f.name} maxLength={120} onChange={(e) => put({ name: e.target.value })} />
        <TextArea label='Description *' rows={2} value={f.description} maxLength={1000} placeholder='What happens, where and how often' onChange={(e) => put({ description: e.target.value })} />
        <UnitPick r={r} category={f.uomCategory} unit={f.uom} onChange={put} />
        <div className='grid grid-cols-2 gap-3'><Field label={full ? 'Quantity today' : 'Quantity'} inputMode='decimal' value={t.qty} onChange={(e) => setT({ ...t, qty: digits(e.target.value) })} />{full && <Field label='Target after' inputMode='decimal' value={t.target} onChange={(e) => setT({ ...t, target: digits(e.target.value) })} />}</div>
        <NeedMoney f={f} t={t} row={row} currency={r.currency} put={put} type={(x) => setT({ ...t, ...x })} />
        <TextArea label='Notes' rows={2} value={f.notes} maxLength={1000} onChange={(e) => put({ notes: e.target.value })} />
    </Sheet>;
}

// ----- Proposals -----

interface ProposalProps { r: Ref; lists: Lists; value: ProposalRow[]; onChange?: (v: ProposalRow[]) => void; /** The business case opens the scope lines. */ full?: { rule: QuoteRule | null; life: number; byTeam: boolean; owner: string; onAsk?: () => void } }
export function Proposals({ r, lists, value, onChange, full }: ProposalProps) {
    const [edit, setEdit] = useState<ProposalRow | null>(null), [open, setOpen] = useState(''), rows = readProposals(value), keys = OPTION_KEYS.filter((k) => rows.some((p) => p.option === k)), set = (x: ProposalRow) => onChange?.(value.some((y) => y.id === x.id) ? value.map((y) => (y.id === x.id ? x : y)) : [...value, x]), now = rows.find((p) => p.id === open);
    const cost = (p: ProposalRow) => (full ? p.lines.filter((l) => !l.repeat).reduce((s, l) => s + l.amount, 0) : p.rough);
    return <>
        {(keys.length ? keys : ['A']).map((k) => <Section key={k} title={keys.length > 1 ? `Option ${k}` : onChange ? 'What do you propose? *' : 'Proposal'} right={keys.length > 1 ? <span className='text-sm font-semibold tabular-nums text-ink'>{money(rows.filter((p) => p.option === k).reduce((s, p) => s + cost(p), 0), r.currency)}</span> : undefined}>
            {rows.some((p) => p.option === k) && <ul className='divide-y divide-line'>{rows.filter((p) => p.option === k).map((p) => <Row key={p.id} title={p.name} sub={<>{[p.qty ? `${p.qty.toLocaleString()} ${p.unit}` : '', entryOf(lists.proposals, p.category)?.name, p.asset?.name].filter(Boolean).join(', ')}{!onChange && p.description ? <span className='block text-ink'>{p.description}</span> : null}{full && <span className='mt-1 flex flex-wrap gap-1'>{p.lines.length ? <Badge>{p.lines.length} scope lines</Badge> : <Badge tone='warn'>No scope lines</Badge>}{p.lines.some((l) => !(l.amount > 0)) && <Badge tone='warn'>{p.lines.filter((l) => !(l.amount > 0)).length} without amount</Badge>}{p.lines.some((l) => l.quote && !l.pick) && <Badge tone='warn'>{p.lines.filter((l) => l.quote && !l.pick).length} to be quoted</Badge>}</span>}</>} right={cost(p) ? money(cost(p)) : undefined} remove={`Remove ${p.name}`} onOpen={full ? () => setOpen(p.id) : onChange ? () => setEdit(p) : undefined} onRemove={onChange ? () => onChange(value.filter((x) => x.id !== p.id)) : undefined} />)}</ul>}
            {onChange && k === (keys[keys.length - 1] ?? 'A') && value.length < 20 && <div className='flex gap-2'><Button className='flex-1' variant={value.length ? 'secondary' : 'primary'} onClick={() => setEdit(blank(k))}><Plus className='h-4 w-4' /> {value.length ? (keys.length > 1 ? `Add to option ${k}` : 'Add to this') : 'Add a proposal'}</Button>{value.length > 0 && keys.length < 5 && <Button className='flex-1' variant='secondary' onClick={() => setEdit(blank(OPTION_KEYS[OPTION_KEYS.indexOf(k) + 1]))}><Plus className='h-4 w-4' /> Another option</Button>}</div>}
        </Section>)}
        {edit && onChange && <ProposalSheet r={r} list={lists.proposals} x={edit} rough={!full} onClose={() => setEdit(null)} onDone={(x) => { const added = !value.some((y) => y.id === x.id); set(full && (added || !x.lines.length) ? { ...x, lines: firstLines(lists, x.code, full.rule) } : x); setEdit(null); if (full && added) setOpen(x.id); }} />}
        {full && now && <Scope r={r} lists={lists} p={now} full={full} onChange={onChange ? set : undefined} onEdit={onChange ? () => { setOpen(''); setEdit(now); } : undefined} onClose={() => setOpen('')} />}
    </>;
}
const blank = (option: string): ProposalRow => ({ id: uid('p'), option, category: '', code: '', name: '', description: '', asset: null, qty: 1, uomCategory: '', uom: '', unit: '', notes: '', rough: 0, lines: [] });
function ProposalSheet({ r, list, x, rough, onClose, onDone }: { r: Ref; list: Entry[]; x: ProposalRow; rough: boolean; onClose: () => void; onDone: (x: ProposalRow) => void }) {
    const [f, setF] = useState(x), [t, setT] = useState({ qty: show(x.qty), rough: show(x.rough) }), [tried, setTried] = useState(false), [finding, setFinding] = useState(false), put = (p: Partial<ProposalRow>) => setF({ ...f, ...p }), asset = attrsOf(list, f.code).asset === '1';
    const gap = !f.code ? 'Choose the category and subcategory.' : f.name.trim().length < 3 ? 'Enter a name.' : f.description.trim().length < 10 ? 'Describe it in at least 10 characters.' : n(t.qty) > 0 && !f.uom ? 'Choose the unit.' : '';
    return <Sheet title={x.code ? 'Proposal' : `New proposal, option ${x.option}`} onClose={onClose} footer={<div className='w-full space-y-2'>{tried && gap && <p role='alert' className='text-sm text-danger'>{gap}</p>}<Button className='w-full' onClick={() => { if (gap) setTried(true); else onDone({ ...f, asset: asset ? f.asset : null, qty: n(t.qty), rough: n(t.rough) }); }}>{x.code ? 'Apply' : 'Add'}</Button></div>}>
        <ListPick list={list} category={f.category} code={f.code} onChange={(category, code) => { const was = entryOf(list, f.code)?.name ?? '', e = entryOf(list, code); put({ category, code, name: !f.name || f.name === was ? e?.name ?? '' : f.name }); }} />
        <Field label='Name *' value={f.name} maxLength={120} onChange={(e) => put({ name: e.target.value })} />
        <TextArea label='Description *' rows={2} value={f.description} maxLength={2000} placeholder='What it does, its size and where it stands' onChange={(e) => put({ description: e.target.value })} />
        {asset && <div className='space-y-1'><p className='text-sm text-soft'>Asset from the catalog</p><div className='flex items-center gap-2'><button type='button' onClick={() => setFinding(true)} className='flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-line px-3 text-left text-sm text-ink'><span className='truncate'>{f.asset ? f.asset.name : 'Choose'}</span><ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button>{f.asset && <Bin label='Remove the asset' onClick={() => put({ asset: null })} />}</div></div>}
        <UnitPick r={r} category={f.uomCategory} unit={f.uom} onChange={put} />
        <div className='grid grid-cols-2 gap-3'><Field label='Quantity' inputMode='decimal' value={t.qty} onChange={(e) => setT({ ...t, qty: digits(e.target.value) })} /><SelectField label='Option' value={f.option} onChange={(e) => put({ option: e.target.value })}>{OPTION_KEYS.map((k) => <option key={k}>{k}</option>)}</SelectField></div>
        {rough && <><Amount label={`Rough cost, everything included (${r.currency})`} currency={r.currency} value={t.rough} onChange={(v) => setT({ ...t, rough: v })} /><EstimateNote /></>}
        <TextArea label='Notes' rows={2} value={f.notes} maxLength={1000} onChange={(e) => put({ notes: e.target.value })} />
        {finding && <AssetFind onClose={() => setFinding(false)} onPick={(a) => { put({ asset: a }); setFinding(false); }} />}
    </Sheet>;
}
function AssetFind({ onClose, onPick }: { onClose: () => void; onPick: (a: { code: string; name: string }) => void }) {
    const [q, setQ] = useState(''), found = useLoad(() => (q.trim().length > 1 ? callBackend<{ items: Array<{ code: string; name: string }> }>('/api/org/prj/lists/assets', { q }) : Promise.resolve({ items: [] })), [q]);
    return <Sheet title='Asset catalog' onClose={onClose}>{found.error && <Alert tone='error'>{found.error}</Alert>}<SearchField label='Search the asset catalog' placeholder='At least 2 letters' value={q} onChange={(e) => setQ(e.target.value)} /><ul className='divide-y divide-line'>{(found.data?.items ?? []).map((a) => <li key={a.code}><button type='button' className='flex min-h-12 w-full flex-col justify-center py-2 text-left text-sm' onClick={() => onPick(a)}><span className='text-ink'>{a.name}</span><span className='text-xs text-soft'>{a.code}</span></button></li>)}</ul>{q.trim().length > 1 && !found.loading && !found.data?.items.length && !found.error && <p className='text-sm text-soft'>Nothing found.</p>}</Sheet>;
}

// ----- Scope lines of one proposal -----

function Scope({ r, lists, p, full, onChange, onEdit, onClose }: { r: Ref; lists: Lists; p: ProposalRow; full: NonNullable<ProposalProps['full']>; onChange?: (p: ProposalRow) => void; onEdit?: () => void; onClose: () => void }) {
    const [edit, setEdit] = useState(''), [adding, setAdding] = useState(false), once = p.lines.filter((l) => !l.repeat), yearly = p.lines.filter((l) => l.repeat), total = once.reduce((s, l) => s + l.amount, 0), year = yearly.reduce((s, l) => s + perYear(l, full.life), 0), line = p.lines.find((l) => l.code === edit);
    const list = (title: string, rows: ScopeLine[]) => rows.length > 0 && <div><p className='text-xs font-semibold text-muted'>{title}</p><ul className='divide-y divide-line'>{rows.map((l) => <Row key={l.code} title={l.label} sub={[l.pick ? `Quote${l.pick === 'middle' ? 's, middle price' : ''}` : l.quote ? 'Quote needed' : 'Estimate', l.days ? `${l.days} days` : '', l.repeat ? (l.years ? `${l.years} years` : 'Every year') : '', !l.repeat && l.expense ? 'Expense' : '', l.note].filter(Boolean).join(', ')} right={l.amount ? money(l.amount) : <span className='text-brand'>Set</span>} remove={`Remove ${l.label}`} onOpen={() => setEdit(l.code)} onRemove={onChange && !l.quotes.some((q) => q.request) ? () => onChange({ ...p, lines: p.lines.filter((x) => x.code !== l.code) }) : undefined} />)}</ul></div>;
    return <Sheet title={p.name} onClose={onClose} footer={onChange ? <><Button className='flex-1' variant='secondary' onClick={onEdit}>Change</Button><Button className='flex-1' onClick={() => setAdding(true)}><Plus className='h-4 w-4' /> Scope line</Button></> : undefined}>
        <Facts rows={[['Once', <b key='o'>{money(total, r.currency)}</b>], ['Every year', money(year, r.currency)], [`A year, over ${full.life} years`, money(Math.round(total / Math.max(1, full.life) + year), r.currency)]]} />
        {list('Once', once)}{list('Every year', yearly)}{!p.lines.length && <p className='text-sm text-soft'>Add what this proposal costs.</p>}<EstimateNote />
        {adding && onChange && <LineAdd lists={lists} has={p.lines.map((l) => baseCode(l.code))} usual={usualLines(lists, p.code, null).map((l) => l.code)} onClose={() => setAdding(false)} onDone={(codes) => { onChange({ ...p, lines: addLines(lists, p.lines, codes, full.rule) }); setAdding(false); }} />}
        {line && <LineSheet r={r} l={line} hint={entryOf(lists.scope, line.code)?.description ?? ''} full={full} readOnly={!onChange} onClose={() => setEdit('')} onDone={(l) => { onChange?.({ ...p, lines: p.lines.map((x) => (x.code === l.code ? l : x)) }); setEdit(''); }} />}
    </Sheet>;
}
function LineAdd({ lists, has, usual, onClose, onDone }: { lists: Lists; /** Already there. They can be added again. */ has: string[]; usual: string[]; onClose: () => void; onDone: (codes: string[]) => void }) {
    const [q, setQ] = useState(''), [pick, setPick] = useState<string[]>([]), find = q.trim().toLowerCase(), often = usual.filter((x) => !has.includes(x)).flatMap((x) => entryOf(lists.scope, x) ?? []), groups = [...(often.length && !find ? [{ c: { code: 'usual', name: 'Usual for this proposal', description: 'Often needed, not added yet' }, items: often }] : []), ...categoriesOf(lists.scope).map((c) => ({ c: { code: c.code, name: c.name, description: c.description }, items: entriesOf(lists.scope, c.code).filter((e) => (!find || `${e.name} ${e.description} ${c.name}`.toLowerCase().includes(find))) }))].filter((g) => g.items.length), [open, setOpen] = useState('');
    return <Sheet title='Add scope lines' onClose={onClose} footer={<Button className='w-full' disabled={!pick.length} onClick={() => onDone(pick)}>Add {pick.length || ''}</Button>}>
        <SearchField label='Search scope lines' placeholder='For example freight or training' value={q} onChange={(e) => setQ(e.target.value)} />
        {groups.map(({ c, items }) => { const on = !!find || open === c.code, mine = items.filter((e) => pick.includes(e.code)).length; return <div key={c.code} className='rounded-xl border border-line'><button type='button' aria-expanded={on} onClick={() => setOpen(open === c.code ? '' : c.code)} className='flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left text-sm'><span className='min-w-0'><span className='block font-semibold text-ink'>{c.name}</span><span className='block text-xs text-soft'>{c.description}</span></span>{mine > 0 ? <Badge tone='brand'>{mine}</Badge> : <ChevronRight className={`h-4 w-4 shrink-0 text-muted ${on ? 'rotate-90' : ''}`} />}</button>
            {on && <ul className='divide-y divide-line border-t border-line px-3'>{items.map((e) => { const yes = pick.includes(e.code); return <li key={e.code}><button type='button' role='checkbox' aria-checked={yes} onClick={() => setPick(yes ? pick.filter((x) => x !== e.code) : [...pick, e.code])} className='flex min-h-12 w-full items-center gap-3 py-2 text-left text-sm'><span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border text-xs ${yes ? 'border-brand bg-brand text-onbrand' : 'border-line'}`}>{yes && '✓'}</span><span className='min-w-0'><span className='block text-ink'>{e.name}</span><span className='block text-xs text-soft'>{e.description}</span>{has.includes(e.code) && <span className='block text-xs font-semibold text-brand'>Added{has.filter((x) => x === e.code).length > 1 ? ` ${has.filter((x) => x === e.code).length} times` : ''}. Tick to add another.</span>}</span></button></li>; })}</ul>}</div>; })}
        {!groups.length && <p className='text-sm text-soft'>Nothing found.</p>}
    </Sheet>;
}
const Radio = ({ on, title, sub, right, onClick, disabled }: { on: boolean; title: string; sub?: string; right: ReactNode; onClick: () => void; disabled?: boolean }) => <button type='button' role='radio' aria-checked={on} disabled={disabled} onClick={onClick} className='flex min-h-12 min-w-0 flex-1 items-center gap-3 py-2 text-left text-sm'><span aria-hidden className={`h-5 w-5 shrink-0 rounded-full border ${on ? 'border-4 border-brand' : 'border-line'}`} /><span className='min-w-0 flex-1'><span className='block text-ink'>{title}</span>{sub && <span className='block text-xs text-soft'>{sub}</span>}</span><span className='shrink-0 text-right tabular-nums text-ink'>{right}</span></button>;
function LineSheet({ r, l, hint, full, readOnly, onClose, onDone }: { r: Ref; l: ScopeLine; hint: string; full: NonNullable<ProposalProps['full']>; readOnly: boolean; onClose: () => void; onDone: (l: ScopeLine) => void }) {
    const [f, setF] = useState(l), [t, setT] = useState({ amount: show(l.amount), days: show(l.days), years: show(l.years) }), [adding, setAdding] = useState(false), [problem, setProblem] = useState(''), put = (p: Partial<ScopeLine>) => setF({ ...f, ...p }), now = readProposals([{ lines: [{ ...f, amount: n(t.amount), days: n(t.days), years: n(t.years) }] }])[0].lines[0], must = mustQuote(full.rule, l.code, now.amount), mid = readProposals([{ lines: [{ ...f, pick: 'middle' }] }])[0].lines[0].amount;
    return <Sheet title={l.label} onClose={onClose} footer={readOnly ? undefined : <Button className='w-full' disabled={f.label.trim().length < 3} onClick={() => onDone({ ...now, quote: now.quote || must })}>Apply</Button>}>
        <p className='text-sm text-soft'>{l.code.replace('~', ', number ')}. {hint}</p><Field label='Name *' disabled={readOnly} value={f.label} maxLength={120} onChange={(e) => put({ label: e.target.value })} />{problem && <Alert tone='error'>{problem}</Alert>}
        <Amount label={`${l.repeat ? 'Amount a year' : 'Amount'} (${r.currency}) *`} currency={r.currency} value={f.pick ? String(now.amount) : t.amount} disabled={readOnly || !!f.pick} hint={f.pick ? 'From the quote chosen below' : undefined} onChange={(amount) => setT({ ...t, amount })} />
        {l.repeat ? <Field label='For how many years?' hint={`Empty is every year of use. A year on average: ${money(perYear(now, full.life), r.currency)}`} inputMode='numeric' disabled={readOnly} value={t.years} onChange={(e) => setT({ ...t, years: e.target.value.replace(/\D/g, '') })} /> : <Field label='Duration, days' inputMode='numeric' disabled={readOnly} value={t.days} hint={now.amount ? `A year, over ${full.life} years of use: ${money(Math.round(now.amount / full.life), r.currency)}` : undefined} onChange={(e) => setT({ ...t, days: e.target.value.replace(/\D/g, '') })} />}
        <TextArea label={`What exactly?${f.quote || must ? ' *' : ''}`} rows={2} disabled={readOnly} value={f.note} maxLength={600} onChange={(e) => put({ note: e.target.value })} />
        <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>Budgetary quote needed{must && <span className='block text-xs text-soft'>Asked by the rule of your organization</span>}</span><Toggle label='Budgetary quote needed' disabled={readOnly || must} checked={f.quote || must} onChange={(quote) => put({ quote })} /></div>
        {!l.repeat && <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>Expense, not part of the asset</span><Toggle label='Expense, not part of the asset' disabled={readOnly} checked={f.expense} onChange={(expense) => put({ expense })} /></div>}
        {(f.quotes.length > 0 || (full.byTeam && !readOnly)) && <div className='space-y-2 rounded-xl border border-line p-3'><p className='text-sm font-semibold text-ink'>Quotes ({f.quotes.length})</p>
            <div role='radiogroup' aria-label='Which price is used' className='divide-y divide-line'>{f.quotes.length > 0 && <Radio on={!f.pick} disabled={readOnly} title='Own estimate' right={t.amount ? money(n(t.amount)) : ''} onClick={() => put({ pick: '' })} />}{f.quotes.length > 1 && <Radio on={f.pick === 'middle'} disabled={readOnly} title='Middle price' right={money(mid)} onClick={() => put({ pick: 'middle' })} />}
                {f.quotes.map((q) => <div key={q.id} className='flex items-center'><Radio on={f.pick === q.id} disabled={readOnly} title={q.supplier} sub={[q.reference, q.validUntil ? `${q.validUntil < todayIso() ? 'ended' : 'holds until'} ${q.validUntil}` : '', q.leadDays ? `${q.leadDays} days` : ''].filter(Boolean).join(', ')} right={<>{money(q.amount)}{q.currency !== r.currency && <span className='block text-xs text-soft'>{money(q.price, q.currency)}</span>}</>} onClick={() => put({ pick: q.id })} />{q.file && <button type='button' aria-label={`Open ${q.fileName || 'the quote'}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-brand' onClick={() => void openFile(q.file).catch((e) => setProblem(messageOf(e)))}><FileText className='h-4 w-4' /></button>}{!readOnly && !q.request && <Bin label={`Remove the quote of ${q.supplier}`} onClick={() => put({ quotes: f.quotes.filter((y) => y.id !== q.id), pick: f.pick === q.id ? '' : f.pick })} />}</div>)}</div>
            {full.byTeam && !readOnly && f.quotes.length < 12 && <Button variant='secondary' onClick={() => setAdding(true)}><Plus className='h-4 w-4' /> Quote</Button>}</div>}
        {adding && <QuoteSheet owner={full.owner} currency={r.currency} onClose={() => setAdding(false)} onDone={(q) => { put({ quotes: [...f.quotes, q], pick: f.pick || q.id, quote: true }); setAdding(false); }} />}
    </Sheet>;
}
export function CurrencySelect({ label, value, onChange, disabled, hint }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; hint?: string }) {
    const { data } = useLists(), list = data?.currencies ?? [];
    return <SelectField label={label} value={value} disabled={disabled} hint={hint} onChange={(e) => onChange(e.target.value)}>{!list.some((x) => x.code === value) && <option value={value}>{value || 'Choose'}</option>}{list.map((x) => <option key={x.code} value={x.code}>{x.code} {x.name}</option>)}</SelectField>;
}
function QuoteSheet({ owner, currency, onClose, onDone }: { owner: string; currency: string; onClose: () => void; onDone: (q: QuoteRow) => void }) {
    const [f, setF] = useState({ supplier: '', reference: '', price: '', currency, validUntil: '', leadDays: '', file: '', fileName: '' }), [problem, setProblem] = useState(''), put = (p: Partial<typeof f>) => setF({ ...f, ...p });
    return <Sheet title='Quote' onClose={onClose} footer={<Button className='w-full' disabled={f.supplier.trim().length < 2 || f.reference.trim().length < 2 || !(n(f.price) > 0) || f.validUntil < todayIso() || !f.file} onClick={() => onDone({ id: uid('q'), supplier: f.supplier.trim(), reference: f.reference.trim(), price: n(f.price), currency: f.currency, rate: 1, amount: n(f.price), validUntil: f.validUntil, leadDays: n(f.leadDays), file: f.file, fileName: f.fileName, byName: '', request: '' })}>Add</Button>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <Field label='Supplier *' value={f.supplier} maxLength={120} onChange={(e) => put({ supplier: e.target.value })} /><Field label='Reference *' value={f.reference} maxLength={80} onChange={(e) => put({ reference: e.target.value })} />
        <CurrencySelect label='Currency *' value={f.currency} onChange={(v) => put({ currency: v })} hint={f.currency !== currency ? 'Converted at the rate of today when you save the case' : undefined} />
        <div className='grid grid-cols-2 gap-3'><Field label='Price *' inputMode='decimal' value={f.price} onChange={(e) => put({ price: digits(e.target.value) })} /><Field label='Delivery, days' inputMode='numeric' value={f.leadDays} onChange={(e) => put({ leadDays: e.target.value.replace(/\D/g, '') })} /></div>
        <Field label='Holds until *' type='date' min={todayIso()} value={f.validUntil} onChange={(e) => put({ validUntil: e.target.value })} />
        <div className='flex items-center gap-3'><AttachButton label={f.file ? 'Another file' : 'Attach the quote *'} owner={owner} onDone={(x) => { setProblem(''); put({ file: x.id, fileName: x.name }); }} onError={setProblem} />{f.file && <span className='flex min-w-0 items-center gap-1 text-sm text-ink'><Paperclip className='h-4 w-4 shrink-0' /><span className='truncate'>{f.fileName}</span></span>}</div>
    </Sheet>;
}

// ----- Options side by side -----

const pct = (v: number | null) => (v === null ? 'None' : `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })}%`);
export function Options({ needs, proposals, value, pick, life, ratePct, currency, skip, onChange }: { needs: NeedRow[]; proposals: ProposalRow[]; value: OptionRow[]; pick: string; life: number; ratePct: number; currency: string; skip: string[]; onChange?: (p: { optionSet?: OptionRow[]; pick?: string }) => void }) {
    const options = readOptions(value, readProposals(proposals)), all = options.map((o) => weighOption(o, readProposals(proposals), readNeedItems(needs), { life, ratePct, skip })), best = all.length > 1 && all.every((x) => !x.missing) ? bestOption(all) : null;
    if (!all.length) return null;
    return <Section title='Return on investment' right={<Badge tone='warn'>Estimate</Badge>}>
        <div className='space-y-3'>{all.map((w, i) => { const on = pick === w.key || all.length === 1; return <div key={w.key} className={`space-y-3 rounded-2xl border p-3 ${on ? 'border-brand' : 'border-line'}`}>
            <div className='flex items-start justify-between gap-2'><p className='min-w-0 text-sm font-semibold text-ink'>{all.length > 1 ? `${w.key}. ` : ''}{w.name}</p>{best?.key === w.key && <Badge tone='brand'><Star className='mr-1 inline h-3 w-3' />Best value</Badge>}</div>
            <div className='grid grid-cols-3 gap-2'>{([['ROI a year', pct(w.roi), (w.roi ?? 0) >= 0], ['Paid back in', w.payback ? `${w.payback} years` : 'Never', !!w.payback], ['Worth today', short(w.npv), w.npv >= 0]] as Array<[string, string, boolean]>).map(([l, v, good]) => <div key={l} className='rounded-xl bg-page p-2'><p className='text-xs text-muted'>{l}</p><p className={`break-words text-base font-bold tabular-nums ${good ? 'text-ink' : 'text-danger'}`}>{v}</p></div>)}</div>
            <Facts rows={[['Investment', money(w.invest, currency)], ['Costs a year', money(Math.round(w.costYear), currency)], ['Of it, running it', money(Math.round(w.running), currency)], ['Brings a year', money(Math.round(w.brings), currency)], [`ROI over ${life} years`, pct(w.roiLife)], ...(w.days ? [['Work, if one after the other', `${w.days} days`] as [string, string]] : [])]} />
            {w.missing > 0 && <p className='rounded-xl bg-page p-2 text-xs font-semibold text-ink'>Not complete: {w.missing} scope line{w.missing === 1 ? ' has' : 's have'} no amount yet, so the return looks better than it is.</p>}
            {onChange && <><div className='grid grid-cols-[1fr_7rem] items-end gap-3'><Field label='Name' value={value.find((x) => x.key === w.key)?.name ?? w.name} maxLength={80} onChange={(e) => onChange({ optionSet: options.map((x) => (x.key === w.key ? { ...x, name: e.target.value } : x)) })} /><Field label='Solves, %' inputMode='decimal' value={String(options[i].solvesPct)} onChange={(e) => onChange({ optionSet: options.map((x) => (x.key === w.key ? { ...x, solvesPct: Math.min(100, n(digits(e.target.value))) } : x)) })} /></div>
                {all.length > 1 && <Button className='w-full' variant={on ? 'primary' : 'secondary'} onClick={() => onChange({ pick: w.key })}>{on ? 'Recommended' : 'Recommend this one'}</Button>}</>}
        </div>; })}</div>
        <p className='text-xs text-soft'>ROI a year is the average yearly gain for each 100 invested, after spreading the one-time cost over {life} years.</p>
    </Section>;
}
const short = (v: number) => { const a = Math.abs(v), s = v < 0 ? '-' : ''; return a >= 1e9 ? `${s}${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `${s}${(a / 1e6).toFixed(1)}M` : a >= 1e4 ? `${s}${Math.round(a / 1e3)}K` : `${s}${Math.round(a).toLocaleString()}`; };
export type { Weighed };

// ----- What is not money -----

const FACE = ['', 'Very poor', 'Poor', 'Fair', 'Good', 'Very good'];
export function RatingsView({ aspects, value, onChange }: { aspects: Aspect[]; value: Ratings; onChange?: (r: Ratings) => void }) {
    if (!aspects.length) return null;
    const pick = (k: Aspect, side: 'before' | 'after') => <div role='radiogroup' aria-label={`${ASPECT[k]}, ${side === 'before' ? 'today' : 'after the project'}`} className='space-y-1'><p className='flex justify-between text-xs text-soft'><span>{side === 'before' ? 'Today' : 'After the project'}</span><span className='text-ink'>{FACE[value[k]?.[side] ?? 0]}</span></p><div className='grid grid-cols-5 gap-1'>{[1, 2, 3, 4, 5].map((v) => <button key={v} type='button' role='radio' aria-checked={value[k]?.[side] === v} aria-label={`${v}, ${FACE[v]}`} disabled={!onChange} onClick={() => onChange?.({ ...value, [k]: { before: 0, after: 0, ...value[k], [side]: v } })} className={`h-11 rounded-lg border text-sm font-semibold ${value[k]?.[side] === v ? 'border-brand bg-brand text-onbrand' : 'border-line text-ink'}`}>{v}</button>)}</div></div>;
    return <Section title='Beside the money' right={<Badge tone='warn'>Estimate</Badge>}>{aspects.map((k) => onChange ? <div key={k} className='space-y-2 rounded-xl border border-line p-3'><p className='text-sm font-semibold text-ink'>{ASPECT[k]} *</p>{pick(k, 'before')}{pick(k, 'after')}</div> : <p key={k} className='flex items-center justify-between gap-3 text-sm'><span className='text-ink'>{ASPECT[k]}</span><span className='shrink-0 text-soft'>{FACE[value[k]?.before ?? 0] || 'Not rated'} to <b className='text-ink'>{(FACE[value[k]?.after ?? 0] || 'not rated').toLowerCase()}</b></span></p>)}</Section>;
}
export { RUN, needText };
