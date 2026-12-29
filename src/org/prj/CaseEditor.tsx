import { useState, type ReactNode } from 'react';
import { Plus, Star, Trash2 } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { Alert, Field, SelectField, TextArea } from '../../components/ui';
import { Badge, Button } from '../../admin/kit';
import { Screen, Segmented, messageOf } from '../../components/screen';
import Sheet from '../../components/Sheet';
import { Facts, Section, todayIso } from '../PoExtras';
import { money } from './moneyView';
import { CostCenterPicker } from '../astProjects/Pickers';
import { METHODS, suggestMethod, type Method } from '../../shared/projectMethod';
import { labelIn, type Item } from '../../shared/projectSetup';
import { EXITS, bestExit, oldAssets, weighExit, type Cost, type Exit, type ExitOption, type FinanceRules, type OldAsset, type Replacement } from '../../shared/projectFinance';
import { BASIS, REMOVAL, SIZE_LABEL, TECH_FIELDS, TECH_LIST, techText, caseBudget, caseCost, caseGaps, openQuotes, readCase, riskScore, riskTone, sizeOf, weakReturn, type Case, type RiskRow, type TechKey } from '../../shared/projectIdeas';
import { aspectsOf, mustDo, type NeedRow, type ProposalRow } from '../../shared/projectItems';
import { EstimateNote, Needs, Options, Proposals, RatingsView, useLists } from './Items';
import Opportunity from './Opportunity';
import RoughPhases from './RoughPhases';
import { MoneyResult, PlanInputs, Sources, type Room } from './MoneyPlan';
import type { Detail, Ref } from './Ideas';

// The business case: mostly chosen from the lists of the organization, filled in at the start, and always editable.

const num = (v: string) => v.replace(/[^\d.]/g, ''), show = (n: number) => (n ? String(n) : '');
export function Chips({ label, items, value, onChange }: { label: string; items: Item[]; value: string[]; onChange: (v: string[]) => void }) {
    return <div role='group' aria-label={label} className='flex flex-wrap gap-2'>{items.filter((x) => x.active || value.includes(x.code)).map((x) => { const on = value.includes(x.code); return <button key={x.code} type='button' role='checkbox' aria-checked={on} onClick={() => onChange(on ? value.filter((v) => v !== x.code) : [...value, x.code])} className={`min-h-11 rounded-full border px-4 text-left text-sm ${on ? 'border-brand bg-brand/10 font-semibold text-ink' : 'border-line text-soft'}`}>{on ? '✓ ' : ''}{x.label}</button>; })}</div>;
}
/** Category, then unit, from the units of the organization. */
export function UnitPick({ r, category, unit, onChange, label = 'Unit' }: { r: Ref; category: string; unit: string; onChange: (x: { uomCategory: string; uom: string; unit: string }) => void; label?: string }) {
    const cat = category || r.units.find((g) => g.units.some((u) => u.code === unit))?.code || '', group = r.units.find((g) => g.code === cat);
    return <div className='grid grid-cols-2 gap-2'>
        <SelectField label={`${label} category`} value={cat} onChange={(e) => onChange({ uomCategory: e.target.value, uom: '', unit: '' })}><option value=''>Choose</option>{r.units.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}</SelectField>
        <SelectField label={label} value={unit} disabled={!group} onChange={(e) => { const u = group?.units.find((x) => x.code === e.target.value); onChange({ uomCategory: cat, uom: e.target.value, unit: u ? u.symbol || u.label : '' }); }}><option value=''>Choose</option>{(group?.units ?? []).map((u) => <option key={u.code} value={u.code}>{u.label}{u.symbol && u.symbol !== u.label ? ` (${u.symbol})` : ''}</option>)}</SelectField>
    </div>;
}
const Bin = ({ label, onClick }: { label: string; onClick: () => void }) => <button type='button' aria-label={label} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={onClick}><Trash2 className='h-4 w-4' /></button>;
const Scale = ({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) => <div role='radiogroup' aria-label={label} className='space-y-1'><p className='text-xs text-soft'>{label}</p><div className='grid grid-cols-5 gap-1'>{[1, 2, 3, 4, 5].map((n) => <button key={n} type='button' role='radio' aria-checked={value === n} aria-label={`${label} ${n}`} onClick={() => onChange(n)} className={`h-11 rounded-lg border text-sm font-semibold ${value === n ? 'border-brand bg-brand text-onbrand' : 'border-line text-ink'}`}>{n}</button>)}</div></div>;

/** One part of the technical assessment: choose one or several answers, and add details only where they help. */
function TechPart({ k, label, items, t, onChange }: { k: TechKey; label: string; items: Item[]; t: Case['technical']; onChange: (t: Case['technical']) => void }) {
    const [open, setOpen] = useState(!!t[k]);
    return <div className='space-y-2 border-b border-line pb-3 last:border-0 last:pb-0'><p className='text-sm font-semibold text-ink'>{label} *</p><Chips label={label} items={items} value={t.picks?.[k] ?? []} onChange={(v) => onChange({ ...t, picks: { ...t.picks, [k]: v } })} />
        {open ? <TextArea label='Details' rows={2} value={t[k]} maxLength={k === 'conditions' ? 1000 : 2000} onChange={(e) => onChange({ ...t, [k]: e.target.value })} /> : <button type='button' className='flex min-h-11 items-center gap-1 text-sm font-semibold text-brand' onClick={() => setOpen(true)}><Plus className='h-4 w-4' /> Details</button>}</div>;
}
const peopleOf = (d: Detail) => ({ creator: d.idea.createdBy ?? '', owner: d.idea.owner?.uid ?? '' });
type Tab = 'why' | 'opp' | 'scope' | 'return' | 'risk' | 'old' | 'money' | 'technical' | 'time';
export function CaseForm({ r, d, onClose }: { r: Ref; d: Detail; onClose: (done?: string) => void }) {
    const [c, setC] = useState<Case>(d.case!), [tab, setTab] = useState<Tab>('why'), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), loaded = useLists(), [risk, setRisk] = useState<number | null>(null), [asking, setAsking] = useState(false);
    const put = (p: Partial<Case>) => setC({ ...c, ...p }), study = d.budget?.study ?? 0, lists = r.rules.team.lists, cur = d.currency;
    // Read the way the server reads it, so that totals and the chosen option always agree.
    const now = readCase(c, r.rules.scope, r.finance), b = caseBudget(now, study), cost = caseCost(now, study), size = sizeOf(b.total || d.idea.estimate, d.idea.risks, r.rules), gaps = caseGaps(now, size), codes = d.people?.core.models ?? r.finance.on, saleMost = now.replacement ? oldAssets(now.replacement, now.plan.taxPct).toProject : 0;
    const save = async (then?: () => void) => { setBusy(true); setProblem(''); try { await call('case', { id: d.idea.id, case: now }); if (then) then(); else onClose('Business case saved.'); } catch (e) { setProblem(messageOf(e)); } setBusy(false); };
    const tabs = [{ value: 'why' as Tab, label: 'Need' }, { value: 'opp' as Tab, label: 'Opportunity' }, { value: 'scope' as Tab, label: 'Proposals and costs' }, { value: 'return' as Tab, label: 'Return' }, { value: 'risk' as Tab, label: 'Risks' }, ...(now.replacement ? [{ value: 'old' as Tab, label: 'Old asset' }] : []), { value: 'money' as Tab, label: 'Money' }, ...(size === 'large' ? [{ value: 'technical' as Tab, label: 'Technical' }] : []), { value: 'time' as Tab, label: 'Time and after' }];
    const waiting = now.pick ? openQuotes(now) : now.proposals.flatMap((p) => p.lines.filter((l) => l.quote && !l.pick).map((l) => ({ proposal: p.id, code: l.code, label: l.label }))), skip = now.replacement ? [REMOVAL] : [], aspects = aspectsOf(now.needItems, d.idea.risks), people = peopleOf(d), lists2 = loaded.data?.lists;
    // Quotes that Procurement collected arrive on the server; the lines keep what is typed here.
    return (
        <Screen title='Business case' eyebrow={d.idea.id} subtitle={`${SIZE_LABEL[size]} project, ${money(b.total, cur)}`} onBack={() => onClose()} actions={<Button busy={busy} onClick={() => void save()}>Save</Button>} toolbar={<Segmented label='Parts of the case' value={tab} onChange={setTab} options={tabs} />}>
            {problem && <Alert tone='error'>{problem}</Alert>}
            {loaded.error && <Alert tone='error'>{loaded.error}</Alert>}
            {tab === 'why' && lists2 && <>
                <Needs r={r} lists={lists2} value={c.needItems} people={people} full onChange={(needItems: NeedRow[]) => put({ needItems })} />
                <RatingsView aspects={aspects} value={c.ratings} onChange={(ratings) => put({ ratings })} />
                <Section title='Limits and assumptions'><p className='text-sm text-soft'>We assume that</p><Chips label='Assumptions' items={lists.assumptions} value={c.assumptions} onChange={(assumptions) => put({ assumptions })} /><p className='text-sm text-soft'>Limits to respect</p><Chips label='Limits' items={lists.limits} value={c.limits} onChange={(limits) => put({ limits })} /><TextArea label='Not included' rows={2} value={c.outOfScope} maxLength={2000} onChange={(e) => put({ outOfScope: e.target.value })} /></Section>
            </>}
            {tab === 'opp' && <Opportunity r={r} value={now.needItems} people={people} onChange={(needItems) => put({ needItems })} />}
            {tab === 'scope' && lists2 && <>
                {waiting.length > 0 && <Section title={`Budgetary quotes, ${waiting.length} to come`}><p className='text-sm text-soft'>{d.people?.core.quotesBy === 'team' ? 'Attach them to the cost item, or let the team collect them.' : 'Procurement collects them.'}</p><div className='flex flex-wrap gap-2'><Button onClick={() => setAsking(true)}>Ask for prices</Button>{d.quotes.length > 0 && <Button variant='secondary' onClick={() => navigate(`organization_home/prj_prices/${d.quotes[0].id}`)}>See prices</Button>}</div></Section>}
                <Proposals r={r} lists={lists2} value={c.proposals} people={people} onChange={(proposals: ProposalRow[]) => put({ proposals })} full={{ rule: d.quoteRule, life: now.plan.life, byTeam: d.people?.core.quotesBy === 'team', owner: d.idea.id }} />
                {now.pick && <Section title='Budget of the recommended option'><Field label='Reserve, % *' inputMode='decimal' value={String(c.contingencyPct)} onChange={(e) => put({ contingencyPct: Math.min(50, Number(num(e.target.value)) || 0) })} /><Budget b={b} cur={cur} /></Section>}
                <EstimateNote />
            </>}
            {tab === 'return' && <>
                <Section title='Years of use'><Field label='Years of use *' hideLabel inputMode='numeric' value={String(now.plan.life)} onChange={(e) => put({ plan: { ...now.plan, life: Math.min(60, Number(e.target.value.replace(/\D/g, '')) || 1) } })} /></Section>
                <Options needs={c.needItems} proposals={c.proposals} value={c.optionSet} pick={now.pick} life={now.plan.life} ratePct={now.plan.discountPct} currency={cur} skip={skip} onChange={(p) => put(p)} />
                {!now.proposals.length && <Section title='Return on investment'><p className='text-sm text-soft'>Add a proposal with its cost items first.</p></Section>}
                {now.pick && <Section title={weakReturn(now) ? 'It earns less than it costs' : 'Why this option'}>{weakReturn(now) && <p className='text-sm text-soft'>{mustDo(now.ratings).length ? 'It removes a danger or meets a duty, so it can still go ahead. The approver sees your reason.' : 'Say why it should still go ahead. The approver sees your reason.'}</p>}<TextArea label={`Reason${size !== 'small' || weakReturn(now) ? ' *' : ''}`} rows={3} value={c.optionReason} maxLength={2000} onChange={(e) => put({ optionReason: e.target.value })} /></Section>}
            </>}
            {tab === 'risk' && <Section title='What can go wrong? *'>
                <ul className='divide-y divide-line'>{c.risks.map((x, i) => { const n = riskScore(x); return <li key={i} className='flex items-center gap-1'><button type='button' onClick={() => setRisk(i)} className='flex min-h-12 min-w-0 flex-1 items-center justify-between gap-3 py-2 text-left text-sm'><span className='min-w-0'><span className='block font-semibold text-ink'>{labelIn(lists.risks, x.type) || x.detail || 'Risk'}</span><span className='block text-xs text-soft'>{x.action || labelIn(lists.responses, x.response) || 'Choose what we do'}</span></span><Badge tone={riskTone(n)}>{n >= 15 ? 'High' : n >= 6 ? 'Medium' : 'Low'} {n || ''}</Badge></button><Bin label={`Remove risk ${i + 1}`} onClick={() => put({ risks: c.risks.filter((_, k) => k !== i) })} /></li>; })}</ul>
                {c.risks.length < 30 && <Button variant='secondary' onClick={() => { put({ risks: [...c.risks, { type: '', detail: '', chance: 3, effect: 3, response: '', action: '', owner: '' }] }); setRisk(c.risks.length); }}><Plus className='h-4 w-4' /> Risk</Button>}
            </Section>}
            {tab === 'old' && now.replacement && <OldAssets rep={c.replacement ?? now.replacement} cost={b.total} taxPct={now.plan.taxPct} currency={cur} onChange={(replacement) => put({ replacement })} />}
            {tab === 'money' && <>
                <PlanInputs plan={now.plan} rules={r.finance} currency={cur} derived={now.proposals.length > 0} onChange={(p) => put({ plan: { ...now.plan, ...p } })} />
                {now.proposals.length > 0 && !now.pick ? <Alert tone='info'>Recommend an option on the Return page first.</Alert> : <><Sources plan={now.plan} cost={cost} rules={r.finance} codes={codes} currency={cur} saleMost={saleMost} onChange={(p) => put({ plan: { ...now.plan, ...p } })} />
                <MoneyResult plan={now.plan} cost={cost} rules={r.finance} room={d.room} currency={cur} codes={codes} onUse={(sources) => put({ plan: { ...now.plan, sources } })} /></>}
            </>}
            {tab === 'technical' && <Section title='Technical assessment'>
                {TECH_FIELDS.map(([k, l]) => <TechPart key={k} k={k} label={l} items={lists[TECH_LIST[k]]} t={c.technical} onChange={(technical) => put({ technical })} />)}
                <SelectField label='Is it feasible? *' value={c.technical.feasible} onChange={(e) => put({ technical: { ...c.technical, feasible: e.target.value as Case['technical']['feasible'] } })}><option value=''>Choose</option><option value='yes'>Yes</option><option value='conditions'>Yes, on conditions</option></SelectField>
                {c.technical.feasible === 'conditions' && <TechPart k='conditions' label='The conditions' items={lists.techConditions} t={c.technical} onChange={(technical) => put({ technical })} />}
            </Section>}
            {tab === 'time' && <>
                <Section title='Time'><div className='grid grid-cols-2 gap-3'><Field label='Start *' type='date' min={todayIso()} value={c.start} onChange={(e) => put({ start: e.target.value })} /><Field label='Finish *' type='date' min={c.start || todayIso()} value={c.finish} onChange={(e) => put({ finish: e.target.value })} /></div></Section>
                {loaded.data && <RoughPhases value={c.phases} start={c.start} finish={c.finish} total={b.total} currency={r.currency} onChange={(phases) => put({ phases })} />}
                <Section title='Afterwards'><SelectField label={`Who maintains it?${size === 'small' ? '' : ' *'}`} value={c.after} onChange={(e) => put({ after: e.target.value })}><option value=''>Choose</option>{lists.after.filter((x) => x.active || x.code === c.after).map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField><CostCenterPicker nodes={r.nodes} value={c.afterNode} onChange={(afterNode) => put({ afterNode })} label='Cost center that runs it' /><TextArea label='Anything else' rows={2} value={c.afterwards} maxLength={2000} onChange={(e) => put({ afterwards: e.target.value })} /></Section>
            </>}
            {gaps.length > 0 && <Section title={`Still needed (${gaps.length})`}><ul className='list-disc pl-5 text-sm text-soft'>{gaps.map((g) => <li key={g}>{g}</li>)}</ul></Section>}
            {risk !== null && c.risks[risk] && <RiskSheet r={r} x={c.risks[risk]} onClose={() => setRisk(null)} onDone={(x) => { put({ risks: c.risks.map((y, k) => (k === risk ? x : y)) }); setRisk(null); }} />}
            {asking && <AskPrices items={waiting} onClose={() => setAsking(false)} onSend={async (needBy, note, codes2) => { await call('case', { id: d.idea.id, case: now }); await callBackend('/api/org/prj/quotes/ask', { ideaId: d.idea.id, codes: codes2, needBy, note }); onClose('Prices are asked for.'); }} />}
        </Screen>
    );
}
const call = <T,>(path: string, body: Record<string, unknown> = {}) => callBackend<T>(`/api/org/prj/ideas/${path}`, body);
export const Budget = ({ b, cur }: { b: { works: number; study: number; contingency: number; removal: number; total: number }; cur: string }) => <Facts rows={[['Scope', money(b.works, cur)], ...(b.study ? [['Spent before approval', money(b.study, cur)] as [string, ReactNode]] : []), ['Reserve', money(b.contingency, cur)], ...(b.removal ? [['Taking out the old asset', money(b.removal, cur)] as [string, ReactNode]] : []), ['Budget to approve', <b key='t'>{money(b.total, cur)}</b>]]} />;

function RiskSheet({ r, x, onClose, onDone }: { r: Ref; x: RiskRow; onClose: () => void; onDone: (x: RiskRow) => void }) {
    const [f, setF] = useState(x), n = riskScore(f), l = r.rules.team.lists;
    return <Sheet title='Risk' onClose={onClose} footer={<Button className='flex-1' disabled={!(f.type || f.detail) || !f.response || (n >= 6 && f.action.trim().length < 5)} onClick={() => onDone(f)}>Apply</Button>}>
        <SelectField label='What can go wrong? *' value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value=''>Choose</option>{l.risks.filter((y) => y.active || y.code === f.type).map((y) => <option key={y.code} value={y.code}>{y.label}</option>)}</SelectField>
        <Field label='Details' value={f.detail} maxLength={300} onChange={(e) => setF({ ...f, detail: e.target.value })} />
        <Scale label='Chance, 1 rare to 5 almost sure' value={f.chance} onChange={(chance) => setF({ ...f, chance })} /><Scale label='Effect, 1 small to 5 severe' value={f.effect} onChange={(effect) => setF({ ...f, effect })} />
        <Badge tone={riskTone(n)}>{n >= 15 ? 'High' : n >= 6 ? 'Medium' : 'Low'} risk, {n}</Badge>
        <SelectField label='Our answer *' value={f.response} onChange={(e) => setF({ ...f, response: e.target.value })}><option value=''>Choose</option>{l.responses.filter((y) => y.active || y.code === f.response).map((y) => <option key={y.code} value={y.code}>{y.label}</option>)}</SelectField>
        <TextArea label={`What do we do?${n >= 6 ? ' *' : ''}`} rows={2} value={f.action} maxLength={400} onChange={(e) => setF({ ...f, action: e.target.value })} />
        <SelectField label='Who watches it?' value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })}><option value=''>Choose</option>{r.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</SelectField>
    </Sheet>;
}
function AskPrices({ items, onClose, onSend }: { items: Array<{ proposal: string; code: string; label: string }>; onClose: () => void; onSend: (needBy: string, note: string, codes: string[]) => Promise<void> }) {
    const [pick, setPick] = useState(items.map((x) => `${x.proposal}.${x.code}`)), [needBy, setNeedBy] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    return <Sheet title='Ask for budgetary quotes' onClose={onClose} footer={<Button className='flex-1' busy={busy} disabled={!pick.length || needBy <= todayIso()} onClick={async () => { setBusy(true); setProblem(''); try { await onSend(needBy, note, pick); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }}>Ask for {pick.length}</Button>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <Chips label='Items' items={items.map((x) => ({ code: `${x.proposal}.${x.code}`, label: x.label, active: true }))} value={pick} onChange={setPick} />
        <Field label='Needed by *' type='date' min={todayIso()} value={needBy} onChange={(e) => setNeedBy(e.target.value)} /><TextArea label='Note for suppliers' rows={2} value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} />
    </Sheet>;
}

// ----- The old asset -----

const COSTS: Array<[keyof ExitOption, string]> = [['removal', 'Dismantling and removal'], ['cleaning', 'Cleaning and safe disposal'], ['transport', 'Transport and storage'], ['selling', 'Selling costs and fees']];
function OldAssets({ rep, cost, taxPct, currency, onChange }: { rep: Replacement; cost: number; taxPct: number; currency: string; onChange: (r: Replacement) => void }) {
    const [edit, setEdit] = useState<{ i: number; way: Exit } | null>(null), t = oldAssets(rep, taxPct), set = (i: number, p: Partial<OldAsset>) => onChange({ ...rep, assets: rep.assets.map((a, k) => (k === i ? { ...a, ...p } : a)) }), now = edit ? rep.assets[edit.i].options.find((o) => o.way === edit.way) : undefined;
    return <>
        {rep.assets.map((a, i) => { const best = bestExit(a, taxPct); return <Section key={a.tag} title={a.name || a.tag} right={<span className='text-xs text-muted'>{a.tag}</span>}>
            <Facts rows={[['Book value', a.book === null ? 'Not recorded' : money(a.book, currency)]]} />
            <ul className='space-y-2'>{(Object.keys(EXITS) as Exit[]).map((way) => { const o = a.options.find((x) => x.way === way), w = o ? weighExit(o, a.book, taxPct) : null, on = a.chosen === way; return <li key={way} className={`flex items-center gap-1 rounded-xl border ${on ? 'border-brand' : 'border-line'}`}>
                <button type='button' role='radio' aria-checked={on} aria-label={EXITS[way].label} disabled={!o} onClick={() => set(i, { chosen: way })} className='flex h-12 w-11 shrink-0 items-center justify-center'><span aria-hidden className={`h-5 w-5 rounded-full border ${on ? 'border-4 border-brand' : 'border-line'}`} /></button>
                <button type='button' onClick={() => setEdit({ i, way })} className='flex min-h-12 min-w-0 flex-1 items-center justify-between gap-3 py-2 pr-3 text-left text-sm'><span className='min-w-0'><span className='flex items-center gap-1 font-semibold text-ink'>{EXITS[way].label}{best === way && a.options.length > 1 && <Star aria-label='Best result' className='h-3.5 w-3.5 text-brand' />}</span><span className='block text-xs text-soft'>{EXITS[way].text}</span></span><span className={`shrink-0 tabular-nums ${w ? (w.after < 0 ? 'text-danger' : 'text-ink') : 'text-brand'}`}>{w ? money(w.after) : 'Work out'}</span></button></li>; })}</ul>
            <p className='text-xs text-soft'>What is left after costs and tax.</p>
            {a.chosen && <TextArea label='Why this choice? *' rows={2} value={a.reason} maxLength={600} onChange={(e) => set(i, { reason: e.target.value })} />}
        </Section>; })}
        <Section title='Effect on this project'>
            <SelectField label='Who pays for taking it out?' value={rep.costs} onChange={(e) => onChange({ ...rep, costs: e.target.value as Replacement['costs'] })}><option value='project'>This project: it adds to its cost</option><option value='department'>The department that uses it</option></SelectField>
            <SelectField label='Who gets the sale money?' value={rep.money} onChange={(e) => onChange({ ...rep, money: e.target.value as Replacement['money'] })}><option value='organization'>The organization</option><option value='project'>This project asks to use it</option></SelectField>
            <Facts rows={[['Money received', money(t.proceeds, currency)], ['Costs', money(t.costs, currency)], ['Gain or loss in the accounts', money(t.gain, currency)], ['Cost of the project', money(cost, currency)], ['Net cost for the organization', <b key='n'>{money(Math.round((cost - t.proceeds + t.departmentCosts) * 100) / 100, currency)}</b>]]} />
            <p className='text-xs text-soft'>The accounts keep the sale apart from the cost of the new asset. {rep.money === 'project' ? 'The project may use the money once this case is approved and the money has come in.' : ''}</p>
        </Section>
        {edit && <ExitSheet title={EXITS[edit.way].label} paid={EXITS[edit.way].paid} x={now ?? { way: edit.way, proceeds: 0, removal: 0, cleaning: 0, transport: 0, selling: 0 }} currency={currency} onClose={() => setEdit(null)} onDone={(x) => { const a = rep.assets[edit.i]; set(edit.i, { options: [...a.options.filter((o) => o.way !== edit.way), x], ...(a.chosen ? {} : { chosen: edit.way }) }); setEdit(null); }} />}
    </>;
}
function ExitSheet({ title, paid, x, currency, onClose, onDone }: { title: string; paid: boolean; x: ExitOption; currency: string; onClose: () => void; onDone: (x: ExitOption) => void }) {
    const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'number' ? show(v) : v])));
    return <Sheet title={title} onClose={onClose} footer={<Button className='flex-1' onClick={() => onDone({ way: x.way, proceeds: Number(f.proceeds) || 0, removal: Number(f.removal) || 0, cleaning: Number(f.cleaning) || 0, transport: Number(f.transport) || 0, selling: Number(f.selling) || 0 })}>Apply</Button>}>
        {paid && <Field label={`Money received (${currency})`} inputMode='decimal' value={f.proceeds} onChange={(e) => setF({ ...f, proceeds: num(e.target.value) })} />}
        {COSTS.map(([k, l]) => <Field key={k} label={`${l} (${currency})`} inputMode='decimal' value={f[k]} onChange={(e) => setF({ ...f, [k]: num(e.target.value) })} />)}
    </Sheet>;
}

// ----- Reading the case -----

const Text = ({ label, children }: { label: string; children: ReactNode }) => (children ? <div><p className='text-xs text-muted'>{label}</p><p className='whitespace-pre-line break-words text-sm text-ink'>{children}</p></div> : null);
export function CaseView({ r, d }: { r: Ref; d: Detail }) {
    const loaded = useLists(), [part, setPart] = useState<'case' | 'money'>(d.turn === 'finance' ? 'money' : 'case'), c = d.case!, b = d.budget!, l = r.rules.team.lists, name = (u: string) => r.users.find((x) => x.id === u)?.name ?? '', scope = (code: string) => r.rules.scope.find((s) => s.code === code)?.label ?? code, old = c.replacement ? oldAssets(c.replacement, c.plan.taxPct) : null, many = (list: Item[], codes: string[]) => codes.map((x) => labelIn(list, x)).join(', ');
    return <>
        <Segmented label='Business case' value={part} onChange={setPart} options={[{ value: 'case', label: 'Business case' }, { value: 'money', label: 'Money' }]} />
        {part === 'money' ? <MoneyResult plan={c.plan} cost={d.cost as Cost} rules={r.finance as FinanceRules} room={d.room as Room | null} currency={d.currency} codes={d.people?.core.models ?? r.finance.on} /> : <>
            {loaded.data && c.proposals.length > 0 ? <><Needs r={r} lists={loaded.data.lists} value={c.needItems} people={peopleOf(d)} full /><Opportunity r={r} value={c.needItems} people={peopleOf(d)} /><RatingsView aspects={aspectsOf(c.needItems, d.idea.risks)} value={c.ratings} />
                <Proposals r={r} lists={loaded.data.lists} value={c.proposals} people={peopleOf(d)} full={{ rule: d.quoteRule, life: c.plan.life, byTeam: false, owner: d.idea.id }} />
                <Options needs={c.needItems} proposals={c.proposals} value={c.optionSet} pick={c.pick} life={c.plan.life} ratePct={c.plan.discountPct} currency={d.currency} skip={c.replacement ? [REMOVAL] : []} />
                {weakReturn(c) && <Alert tone='warn'>It earns less than it costs.{mustDo(c.ratings).length ? ' It goes ahead to remove a danger or to meet a duty.' : ''} {c.optionReason}</Alert>}
                <Section title={`Budget, ${money(b.total, d.currency)}`}><Budget b={b} cur={d.currency} /></Section></>
                : <Section title={money(b.total, d.currency)}><ul className='divide-y divide-line text-sm'>{c.costs.map((x) => <li key={x.code} className='flex justify-between gap-3 py-2'><span className='min-w-0'><span className='block text-ink'>{scope(x.code)}</span><span className='block break-words text-xs text-soft'>{[BASIS[x.basis], x.expense ? 'Expense' : '', x.note].filter(Boolean).join(', ')}</span></span><span className='shrink-0 tabular-nums text-ink'>{money(x.amount)}</span></li>)}</ul><Budget b={b} cur={d.currency} /></Section>}
            <Section title='Conditions'>{c.proposals.length === 0 && <><Text label='Need'>{c.need}</Text><Text label='Solution'>{c.solution}</Text></>}<Text label='Reasons'>{many(l.drivers, c.drivers)}</Text><Text label='Not included'>{c.outOfScope}</Text><Text label='We assume that'>{many(l.assumptions, c.assumptions)}</Text><Text label='Limits'>{many(l.limits, c.limits)}</Text><Text label='Why this option'>{weakReturn(c) ? '' : c.optionReason}</Text></Section>
            <Section title='Risks'><ul className='divide-y divide-line text-sm'>{[...c.risks].sort((p, q) => riskScore(q) - riskScore(p)).map((x, i) => <li key={i} className='flex items-center justify-between gap-3 py-2'><span className='min-w-0'><span className='block text-ink'>{labelIn(l.risks, x.type) || x.detail}</span><span className='block text-xs text-soft'>{[labelIn(l.responses, x.response), x.action, name(x.owner)].filter(Boolean).join('. ')}</span></span><Badge tone={riskTone(riskScore(x))}>{riskScore(x)}</Badge></li>)}</ul></Section>
            {c.replacement && old && <Section title='Old asset'>{c.replacement.assets.map((a) => <Text key={a.tag} label={`${a.name}, ${a.tag}`}>{a.chosen ? `${EXITS[a.chosen].label}. ${a.reason}` : 'Not chosen yet'}</Text>)}<Facts rows={[['Money received', money(old.proceeds, d.currency)], ['Costs', `${money(old.costs, d.currency)}, ${c.replacement.costs === 'project' ? 'in this project' : 'paid by the department'}`], ['Gain or loss', money(old.gain, d.currency)], ['Sale money goes to', c.replacement.money === 'project' ? 'This project, once received' : 'The organization']]} /></Section>}
            {d.size === 'large' && <Section title='Technical assessment'>{TECH_FIELDS.map(([k, t]) => <Text key={k} label={t}>{techText(l, c.technical, k)}</Text>)}<Text label='Conditions'>{c.technical.feasible === 'conditions' ? techText(l, c.technical, 'conditions') : ''}</Text>{d.idea.technicalReview && <Text label={`Technical review, ${d.idea.technicalReview.byName}`}>{d.idea.technicalReview.note}</Text>}</Section>}
            <Section title='Time and people'><Facts rows={[['Sponsor', name(c.sponsorUid)], ['Project manager', name(c.managerUid)], ['From', c.start], ['To', c.finish], ['Runs in', METHODS[(c.method || suggestMethod(d.idea.kind, d.size)) as Method].label], ['Afterwards', labelIn(l.after, c.after)]]} /></Section>{loaded.data && <RoughPhases value={c.phases} start={c.start} finish={c.finish} total={b.total} currency={r.currency} />}
        </>}
    </>;
}
