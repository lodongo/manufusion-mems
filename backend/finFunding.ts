import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc, type Fields } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { nextOrgCounter } from './positions';
import { bypass } from './testModeCore';
import { isTest, solo, testMark } from './testRecords';
import { P, chainOf, commit, createRequest, entityOf, financeState, fxRate, leOf, mappingOf, nameOf, needEntity, permAt, post, reasonOf, registerHandler, requireFinance, roleAccount, scopeOf, unitsOf, yearsOf, type PostLine, type Unit, type Write } from './finCore';
import { depreciationAt } from './astCare';
import { financeRules } from './prjFinance';
import { modelOf, r2, readTerms, runModel, schedule, type Due, type Family, type Terms } from '../src/shared/projectFinance';
import { caseCost, readCase } from '../src/shared/projectIdeas';

// ---------------------------------------------------------------------------
// Finance › Project funding: the contracts behind the funding models that projects chose, their payments, the monthly
// depreciation and the entries when an asset leaves.
//
//   organizations/{org}/fin_funding/{FND_YYYY_NNNNNN}     one contract: terms, payment plan, what was paid
//   organizations/{org}/fin_asset_ledger/{AST-NNNNNN}     what the ledger holds for one asset: cost and depreciation posted
//
// Finance owns these records. The project proposes the model; Finance agrees the real terms. A contract, each payment, each
// monthly run and each disposal is prepared by one person and approved by others through the finance chart of authority;
// only that approval posts. Nothing is posted twice: every entry has its own key in the ledger.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const root = (orgId: string) => `organizations/${orgId}`;
const at = (orgId: string, id: string) => `${root(orgId)}/fin_funding/${id}`;
const assetAt = (orgId: string, tag: string) => `${root(orgId)}/fin_asset_ledger/${tag}`;
const ID = /^FND_\d{4}_\d{6}$/, DATE = /^\d{4}-\d{2}-\d{2}$/;
const today = () => nowIso().slice(0, 10);
const monthsOn = (date: string, m: number) => { const d = new Date(`${date}T00:00:00Z`), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + m); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.toISOString().slice(0, 10); };
export const HOLDS_NO_CONTRACT: Family[] = ['own', 'sale'];

export interface Row extends Due { date: string; status: 'due' | 'asked' | 'paid'; paidOn: string; paidInterest: number; reference: string; requestId: string }
/** The payment plan of a contract. What a provider charges for use has no principal: it is all an expense. */
export function planOf(code: string, amount: number, t: Terms, start: string): Row[] {
    const fam = modelOf(code)!.family, blank = { status: 'due' as const, paidOn: '', paidInterest: 0, reference: '', requestId: '' };
    // Owners are paid when the board decides on a dividend, so shares have no payment plan.
    if (fam === 'grant' || fam === 'equity') return [];
    if (fam === 'service' || fam === 'ppp') {
        const run = runModel(code, amount, t, { horizon: t.years, capital: amount, life: t.years, residualPct: 0, method: 'straight_line' }), rows: Row[] = [];
        for (let y = 1; y <= t.years; y++) for (let k = 1; k <= t.perYear; k++) { const month = (y - 1) * 12 + (k * 12) / t.perYear; rows.push({ no: rows.length + 1, month, payment: r2(run.service[y] / t.perYear), interest: 0, principal: 0, fee: 0, balance: 0, date: monthsOn(start, month), ...blank }); }
        return rows;
    }
    return schedule(amount, t).filter((d) => d.payment > 0.004).map((d) => ({ ...d, date: monthsOn(start, d.month), ...blank }));
}
export interface Contract { id: string; projectId: string; projectName: string; code: string; label: string; status: string; provider: string; reference: string; amount: number; currency: string; start: string; terms: Terms; rows: Row[]; paid: number; owed: number; nextDate: string; nextAmount: number; overdue: number; leId: string; ccId: string; requestId: string; note: string; test: boolean }
function out(x: Doc): Contract {
    const d = x.data, rows = objs(d.rows) as unknown as Row[], paid = rows.filter((r) => r.status === 'paid'), next = rows.find((r) => r.status !== 'paid'), amount = Number(d.amount) || 0, owes = rows.some((r) => r.principal > 0);
    return { id: x.id, projectId: str(d.projectId), projectName: str(d.projectName), code: str(d.code), label: modelOf(str(d.code))?.label ?? str(d.code), status: str(d.status), provider: str(d.provider), reference: str(d.reference), amount, currency: str(d.currency), start: str(d.start), terms: d.terms as unknown as Terms, rows, paid: r2(paid.reduce((s, r) => s + r.principal + r.paidInterest + (r.principal || r.interest || r.fee ? 0 : r.payment), 0)), owed: owes && ['active', 'closed'].includes(str(d.status)) ? r2(amount - paid.reduce((s, r) => s + r.principal, 0)) : 0, nextDate: next?.date ?? '', nextAmount: next?.payment ?? 0, overdue: str(d.status) === 'active' ? rows.filter((r) => r.status !== 'paid' && r.date < today()).length : 0, leId: str(d.leId), ccId: str(d.ccId), requestId: str(d.requestId), note: str(d.note), test: isTest(d) };
}
export async function contractsOf(orgId: string, projectId: string): Promise<Contract[]> { return (await listDocs(`${root(orgId)}/fin_funding`)).filter((x) => str(x.data.projectId) === projectId).map(out); }

async function here(ctx: OrgContext, perm: string, leId: string): Promise<{ units: Map<string, Unit> }> {
    await requireFinance(ctx);
    const units = await unitsOf(ctx.orgId), scope = await scopeOf(ctx); needEntity(units, scope, leId);
    if (!permAt(ctx, perm, leId, units, scope)) throw new HttpError(403, 'You do not hold this finance right for this legal entity.');
    return { units };
}
async function load(ctx: OrgContext, id: unknown, perm: string): Promise<Doc> {
    const doc = ID.test(str(id)) ? await getDoc(at(ctx.orgId, str(id))) : null;
    if (!doc) throw new HttpError(404, 'This funding contract was not found.');
    await here(ctx, perm, str(doc.data.leId));
    return doc;
}
const trail = (ctx: OrgContext, d: Obj, action: string, note = '') => [...objs(d.history), { at: nowIso(), by: ctx.uid, byName: nameOf(ctx.me), action, note: note.slice(0, 400) }].slice(-300);
async function put(ctx: OrgContext, doc: Doc, patch: Obj, action: string, note = ''): Promise<void> {
    if (!(await writeDoc(at(ctx.orgId, doc.id), { ...doc.data, ...patch, updatedAt: nowIso(), history: trail(ctx, doc.data, action, note) } as Fields, { updateTime: doc.updateTime }))) throw new HttpError(409, 'Someone else changed this contract. Open it again.');
    await record(ctx, `org.fin.funding.${action.replace(/[^a-z]+/gi, '_').toLowerCase()}`, `${doc.id} ${str(doc.data.projectName)}`, note);
}
/** Posts when finance is live for the legal entity; before that only the records move. */
async function book(ctx: OrgContext, leId: string, type: string, date: string, period: { fy: number; no: number } | undefined, lines: Array<{ side: 'D' | 'C'; role?: string; gl?: string; ccId: string; amount: number; description: string }>, currency: string, src: { kind: string; id: string; ref: string }, key: string, extra: Write[], approvalRef: string): Promise<string> {
    const live = await financeState(ctx.orgId, leId);
    if (live === 'blocked') throw new HttpError(409, 'Finance is not open for this legal entity.');
    if (live === 'not_live' || ctx.testRecord === true) { await commit(extra); return ''; }
    const map = await mappingOf(ctx.orgId, leId), cur = (await entityOf(ctx.orgId, leId)).functionalCurrency || currency, rate = currency === cur ? 1 : await fxRate(currency, cur);
    const list: PostLine[] = lines.filter((l) => l.amount > 0.004).map((l) => ({ side: l.side, glCode: l.gl || roleAccount(map, l.role!, '', { event: type, costCenterId: l.ccId }), ccId: l.ccId, amount: r2(l.amount * rate), docAmount: r2(l.amount), description: l.description.slice(0, 200) }));
    // Rounding of a converted entry goes to its largest line, so that both sides stay equal.
    const gap = r2(list.reduce((s, l) => s + (l.side === 'D' ? l.amount : -l.amount), 0)); if (gap) { const big = list.filter((l) => l.side === (gap > 0 ? 'C' : 'D')).sort((a, b) => b.amount - a.amount)[0]; big.amount = r2(big.amount + Math.abs(gap)); }
    return (await post(ctx, { leId, type, ...(period ? { period } : { date }), docCurrency: currency, fxRate: rate, lines: list, narrative: `${src.ref}: ${lines[0].description}`.slice(0, 300), source: { ...src, route: 'fin_funding' }, sourceKey: key, approvalRef, extra })).id;
}

// ----- What an approval does -----

const DEBT: Family[] = ['debt', 'hire'];
async function startContract(ctx: OrgContext, id: string, ref: string): Promise<Obj> {
    const doc = await getDoc(at(ctx.orgId, id)), d = doc?.data;
    if (!doc || !d) throw new HttpError(404, 'The contract was not found.');
    if (str(d.status) === 'active') return { id };
    const fam = modelOf(str(d.code))!.family, amount = Number(d.amount) || 0, cc = str(d.ccId), text = `${modelOf(str(d.code))!.label} from ${str(d.provider)}, ${str(d.projectId)}`, rows = planOf(str(d.code), amount, d.terms as unknown as Terms, str(d.start));
    const fields = { ...d, status: 'active', rows, activatedAt: nowIso(), history: trail(ctx, d, 'approved and started', ref) } as unknown as Write['fields'], extra: Write[] = [{ path: at(ctx.orgId, id), fields, updateTime: doc.updateTime }];
    const credit = DEBT.includes(fam) ? 'LOAN_LIABILITY' : fam === 'lease' ? 'LEASE_LIABILITY' : fam === 'equity' ? 'SHARE_CAPITAL' : fam === 'grant' ? 'DEFERRED_GRANT' : '';
    // A service brings no money and no asset: only its payments are recorded.
    if (!credit) { await commit(extra); return { id }; }
    const journalId = await book(ctx, str(d.leId), 'FUND_IN', str(d.start) > today() ? today() : str(d.start), undefined, [{ side: 'D', role: fam === 'lease' ? 'ROU_ASSET' : 'BANK', ccId: cc, amount, description: text }, { side: 'C', role: credit, ccId: cc, amount, description: text }], str(d.currency), { kind: 'funding', id, ref: id }, `fund-in|${id}`, extra, ref);
    return { id, journalId };
}
async function payRow(ctx: OrgContext, id: string, no: number, p: Obj, ref: string): Promise<Obj> {
    const doc = await getDoc(at(ctx.orgId, id)), d = doc?.data, rows = objs(d?.rows) as unknown as Row[], r = rows.find((x) => x.no === no);
    if (!doc || !d || !r) throw new HttpError(404, 'The payment was not found.');
    if (r.status === 'paid') return { id, no };
    const fam = modelOf(str(d.code))!.family, cc = str(d.ccId), service = fam === 'service' || fam === 'ppp', interest = service ? 0 : Number(p.interest) || 0, charge = service ? Number(p.amount) || r.payment : 0, date = str(p.date), text = `${modelOf(str(d.code))!.label}, payment ${no || 'at the start'}, ${str(d.provider)}`;
    const next = rows.map((x) => (x.no === no ? { ...x, status: 'paid' as const, paidOn: date, paidInterest: r2(interest + charge), reference: str(p.reference) } : x)), done = next.every((x) => x.status === 'paid');
    const extra: Write[] = [{ path: at(ctx.orgId, id), updateTime: doc.updateTime, fields: { ...d, rows: next, ...(done ? { status: 'closed', closedAt: nowIso() } : {}), history: trail(ctx, d, `payment ${no} posted`, ref) } as unknown as Write['fields'] }];
    const liability = fam === 'lease' ? 'LEASE_LIABILITY' : 'LOAN_LIABILITY';
    const journalId = await book(ctx, str(d.leId), 'FUND_PAY', date, undefined, service ? [{ side: 'D', role: 'USE_CHARGE', ccId: cc, amount: charge, description: text }, { side: 'C', role: 'BANK', ccId: cc, amount: charge, description: text }] : [{ side: 'D', role: liability, ccId: cc, amount: r.principal, description: text }, { side: 'D', role: 'FINANCE_COST', ccId: cc, amount: interest, description: `${text}: interest and fees` }, { side: 'C', role: 'BANK', ccId: cc, amount: r2(r.principal + interest), description: text }], str(d.currency), { kind: 'funding_payment', id: `${id}_${no}`, ref: id }, `fund-pay|${id}|${no}`, extra, ref);
    return { id, no, journalId };
}

// ----- Monthly depreciation -----

export interface RunLine { kind: 'asset' | 'lease' | 'grant'; id: string; name: string; ccId: string; cost: number; to: number; amount: number }
/** What is still to post up to the end of a period: assets in fixed assets, leased assets and grants. */
export async function runLines(ctx: OrgContext, leId: string, end: string): Promise<RunLine[]> {
    const units = await unitsOf(ctx.orgId), cur = str(ctx.org.data.currencyCode) || 'USD', local = (await entityOf(ctx.orgId, leId)).functionalCurrency || cur, lines: RunLine[] = [], ledger = new Map((await listDocs(`${root(ctx.orgId)}/fin_asset_ledger`)).map((x) => [x.id, x.data]));
    // Only assets whose cost the ledger holds: their capitalization was posted.
    const caps = (await listDocs(`${root(ctx.orgId)}/asset_receipts`)).filter((x) => str(o(x.data.capital).status) === 'posted' && str(o(x.data.capital).journalId) && str(o(x.data.capital).legalEntityId) === leId), rate = new Map<string, number>();
    for (const c of caps) { const k = o(c.data.capital), value = Number(k.ledgerValue) || 0, amount = Number(k.amount) || 0; for (const t of objs(c.data.tags)) if (str(t.tag)) rate.set(str(t.tag), value && amount ? value / amount : 1); }
    const assets = (await Promise.all([...rate.keys()].filter((t) => !str(ledger.get(t)?.disposedBy)).map((t) => getDoc(`${root(ctx.orgId)}/assets/${t}`)))).filter((x): x is Doc => !!x), dep = await depreciationAt(ctx.orgId, cur, assets, end);
    for (const a of assets) {
        const v = dep.get(a.id), k = rate.get(a.id) ?? 1, had = Number(ledger.get(a.id)?.accumulated) || 0, cc = chainOf(units, str(a.data.nodeId)).find((u) => u.level === 'cost_center')?.id ?? '';
        if (!v || !cc) continue;
        const to = r2(v.accumulated * k), amount = r2(to - had);
        if (amount > 0.004) lines.push({ kind: 'asset', id: a.id, name: str(a.data.name), ccId: cc, cost: r2(v.cost * k), to, amount });
    }
    for (const x of await listDocs(`${root(ctx.orgId)}/fin_funding`)) {
        const d = x.data, fam = modelOf(str(d.code))?.family; if (isTest(d) || str(d.leId) !== leId || !['active', 'closed'].includes(str(d.status)) || (fam !== 'lease' && fam !== 'grant') || str(d.start) > end) continue;
        const fx = str(d.currency) === local ? 1 : await fxRate(str(d.currency), local), months = fam === 'lease' ? Number(o(d.terms).years) * 12 : Math.max(1, Number(d.useYears) || 10) * 12, gone = Math.min(months, (Number(end.slice(0, 4)) - Number(str(d.start).slice(0, 4))) * 12 + Number(end.slice(5, 7)) - Number(str(d.start).slice(5, 7)) + 1), cost = r2((Number(d.amount) || 0) * (Number(d.runRate) || fx)), to = r2((cost * gone) / months), amount = r2(to - (Number(d.released) || 0));
        if (amount > 0.004) lines.push({ kind: fam, id: x.id, name: `${modelOf(str(d.code))!.label}, ${str(d.projectName)}`, ccId: str(d.ccId), cost, to, amount });
    }
    return lines;
}
async function postRun(ctx: OrgContext, req: Obj, ref: string): Promise<Obj> {
    const p = o(req.payload), leId = str(req.leId), period = { fy: Number(p.fy), no: Number(p.no) }, lines = await runLines(ctx, leId, str(p.end)), total = r2(lines.reduce((s, l) => s + l.amount, 0));
    if (Math.abs(total - Number(p.total)) > 0.01 || lines.length !== Number(p.count)) throw new HttpError(409, 'Assets or contracts changed since this was prepared. Reject it and prepare the month again.');
    const cur = (await entityOf(ctx.orgId, leId)).functionalCurrency, sums = new Map<string, number>(), extra: Write[] = [], now = nowIso();
    for (const l of lines) { const k = `${l.kind === 'grant' ? 'grant' : 'asset'}|${l.ccId}`; sums.set(k, r2((sums.get(k) ?? 0) + l.amount)); }
    for (const l of lines) {
        if (l.kind === 'asset') { const was = await getDoc(assetAt(ctx.orgId, l.id)); extra.push({ path: assetAt(ctx.orgId, l.id), fields: { ...(was?.data ?? {}), leId, cost: l.cost, accumulated: l.to, currency: cur, lastRun: ref, lastEnd: str(p.end), updatedAt: now } as unknown as Write['fields'], ...(was ? { updateTime: was.updateTime } : { exists: false }) }); }
        else { const was = (await getDoc(at(ctx.orgId, l.id)))!; extra.push({ path: at(ctx.orgId, l.id), fields: { ...was.data, released: l.to, runRate: Number(was.data.runRate) || l.cost / (Number(was.data.amount) || 1), lastRun: ref } as unknown as Write['fields'], updateTime: was.updateTime }); }
    }
    const text = `Depreciation of ${str(p.periodName)}`, journal = [...sums].flatMap(([k, amount]) => { const [kind, ccId] = k.split('|'); return kind === 'grant' ? [{ side: 'D' as const, role: 'DEFERRED_GRANT', ccId, amount, description: `Grant earned, ${str(p.periodName)}` }, { side: 'C' as const, role: 'GRANT_INCOME', ccId, amount, description: `Grant earned, ${str(p.periodName)}` }] : [{ side: 'D' as const, role: 'DEPRECIATION_EXPENSE', ccId, amount, description: text }, { side: 'C' as const, role: 'ACCUM_DEPRECIATION', ccId, amount, description: text }]; });
    return { journalId: await book(ctx, leId, 'DEPRECIATION', str(p.end), period, journal, cur, { kind: 'depreciation', id: ref, ref }, `depreciation|${leId}|${period.fy}|${period.no}|${ref}`, extra, ref), total, lines: lines.length };
}

// ----- An asset that left -----

export interface Leaving { tag: string; name: string; code: string; on: string; proceeds: number; costs: number; ccId: string; cost: number; accumulated: number; book: number; gain: number; gl: string }
export async function leavers(ctx: OrgContext, leId: string): Promise<Leaving[]> {
    const caps = (await listDocs(`${root(ctx.orgId)}/asset_receipts`)).filter((x) => str(o(x.data.capital).status) === 'posted' && str(o(x.data.capital).journalId) && str(o(x.data.capital).legalEntityId) === leId), by = new Map(caps.flatMap((c) => objs(c.data.tags).map((t) => [str(t.tag), c] as const))), list: Leaving[] = [];
    if (!by.size) return list;
    const units = await unitsOf(ctx.orgId), cur = str(ctx.org.data.currencyCode) || 'USD', local = (await entityOf(ctx.orgId, leId)).functionalCurrency || cur, fx = cur === local ? 1 : await fxRate(cur, local);
    for (const r of await listDocs(`${root(ctx.orgId)}/ast_records`)) {
        const tag = str(r.data.assetTag), cap = by.get(tag), x = o(r.data.data);
        if (str(r.data.type) !== 'disposal' || str(r.data.status) !== 'disposed' || !cap) continue;
        const led = await getDoc(assetAt(ctx.orgId, tag)); if (str(led?.data.disposedBy)) continue;
        const a = await getDoc(`${root(ctx.orgId)}/assets/${tag}`), k = o(cap.data.capital), n = Math.max(1, objs(cap.data.tags).length), cost = Number(led?.data.cost) || r2((Number(k.ledgerValue) || Number(k.amount) || 0) / n), acc = Number(led?.data.accumulated) || 0, proceeds = r2((Number(x.actualProceeds) || 0) * fx), costs = r2((Number(x.actualCosts) || 0) * fx), journal = await getDoc(P(ctx.orgId).journal(str(k.journalId)));
        list.push({ tag, name: str(a?.data.name), code: str(r.data.code), on: str(x.disposedOn), proceeds, costs, ccId: str(cap.data.costCenterId) || chainOf(units, str(a?.data.nodeId)).find((u) => u.level === 'cost_center')?.id || '', cost, accumulated: acc, book: r2(cost - acc), gain: r2(proceeds - costs - (cost - acc)), gl: str(objs(journal?.data.lines).find((l) => str(l.side) === 'D')?.glCode) });
    }
    return list;
}
async function postLeaving(ctx: OrgContext, req: Obj, ref: string): Promise<Obj> {
    const p = o(req.payload), leId = str(req.leId), x = (await leavers(ctx, leId)).find((l) => l.tag === str(p.tag));
    if (!x || Math.abs(x.gain - Number(p.gain)) > 0.01) throw new HttpError(409, 'The figures changed since this was prepared. Reject it and prepare it again.');
    const cur = (await entityOf(ctx.orgId, leId)).functionalCurrency, net = r2(x.proceeds - x.costs), text = `${x.tag} ${x.name}, disposal ${x.code}`, was = await getDoc(assetAt(ctx.orgId, x.tag)), line = (side: 'D' | 'C', role: string, amount: number, gl = '') => ({ side, role, gl, ccId: x.ccId, amount, description: text });
    const extra: Write[] = [{ path: assetAt(ctx.orgId, x.tag), fields: { ...(was?.data ?? {}), leId, cost: x.cost, accumulated: x.accumulated, currency: cur, disposedBy: ref, disposedAt: nowIso(), gain: x.gain } as unknown as Write['fields'], ...(was ? { updateTime: was.updateTime } : { exists: false }) }];
    return { tag: x.tag, journalId: await book(ctx, leId, 'AST_DISPOSAL', x.on, undefined, [line('D', 'ACCUM_DEPRECIATION', x.accumulated), ...(net >= 0 ? [line('D', 'BANK', net)] : [line('C', 'BANK', -net)]), ...(x.gain >= 0 ? [line('C', 'ASSET_DISPOSAL', x.gain)] : [line('D', 'ASSET_DISPOSAL', -x.gain)]), line('C', 'FIXED_ASSET', x.cost, x.gl)], cur, { kind: 'asset_disposal', id: x.tag, ref: x.code }, `ast-disposal|${x.tag}|${x.code}`, extra, ref) };
}

registerHandler('funding.start', { label: 'Project funding contract', approvePerm: 'FIN.funding.approve', valued: true, apply: (ctx, req, id) => startContract(ctx, str(o(req.payload).id), id) });
registerHandler('funding.pay', { label: 'Payment on a funding contract', approvePerm: 'FIN.funding.approve', valued: true, apply: (ctx, req, id) => payRow(ctx, str(o(req.payload).id), Number(o(req.payload).no), o(req.payload), id) });
registerHandler('assets.depreciation', { label: 'Monthly depreciation', approvePerm: 'FIN.post.approve', valued: true, apply: postRun });
registerHandler('assets.disposal', { label: 'Asset disposal entry', approvePerm: 'FIN.post.approve', valued: true, apply: postLeaving });

/** Funding that projects chose and Finance still has to arrange. */
async function toArrange(ctx: OrgContext, leId: string, units: Map<string, Unit>, contracts: Doc[]): Promise<Obj[]> {
    const { ideaRules, studyOf } = await import('./prjIdeas'), [{ rules }, { rules: fin }, projects] = await Promise.all([ideaRules(ctx.orgId), financeRules(ctx.orgId), listDocs(`${root(ctx.orgId)}/prj_projects`)]), list: Obj[] = [];
    for (const p of projects) {
        if (str(p.data.status) === 'closed' || str(o(p.data.source).kind) !== 'idea' || leOf(units, str(p.data.nodeId))?.id !== leId || (isTest(p.data) && ctx.testMode !== true)) continue;
        const idea = await getDoc(`${root(ctx.orgId)}/prj_ideas/${str(o(p.data.source).id)}`); if (!idea) continue;
        const c = readCase(idea.data.case, rules.scope, fin), total = caseCost(c, studyOf(idea.data)).total;
        for (const s of c.plan.sources) { if (!(s.pct > 0) || HOLDS_NO_CONTRACT.includes(modelOf(s.code)!.family) || contracts.some((x) => str(x.data.projectId) === p.id && str(x.data.code) === s.code && !['cancelled'].includes(str(x.data.status)))) continue; list.push({ projectId: p.id, projectName: str(p.data.name), code: s.code, label: modelOf(s.code)!.label, pct: s.pct, amount: r2((total * s.pct) / 100), currency: str(p.data.currency), terms: s.terms, useYears: c.plan.life, reason: c.plan.reason, test: isTest(p.data) }); }
    }
    return list;
}

export const finFundingRoutes = {
    'POST /api/org/fin/funding/list': [
        orgRoute('org.fin.funding.list', 'FIN.view', async (ctx) => {
            const leId = str(ctx.body.leId); await requireFinance(ctx);
            const units = await unitsOf(ctx.orgId), scope = await scopeOf(ctx); needEntity(units, scope, leId);
            const may = (p: string) => permAt(ctx, p, leId, units, scope); if (!['FIN.funding.manage', 'FIN.funding.approve', 'FIN.close.run', 'FIN.post.approve', 'FIN.ap.view'].some(may)) throw new HttpError(403, 'Project funding is shown to the people of Finance who arrange, approve or post it.');
            const docs = (await listDocs(`${root(ctx.orgId)}/fin_funding`)).filter((x) => str(x.data.leId) === leId && (!isTest(x.data) || ctx.testMode === true)), years = await yearsOf(ctx.orgId, leId), t = today();
            const periods = years.filter((y) => y.status === 'active').flatMap((y) => y.periods.filter((p) => !p.special && p.end < t && !['closed', 'locked'].includes(p.status)).map((p) => ({ fy: y.fy, no: p.no, name: `${p.name}, ${y.label}`, end: p.end, open: p.status === 'open' })));
            return { state: await financeState(ctx.orgId, leId), currency: (await entityOf(ctx.orgId, leId)).functionalCurrency || str(ctx.org.data.currencyCode), contracts: docs.map(out).sort((a, b) => b.id.localeCompare(a.id)), arrange: o(ctx.org.data.modules).PRJ === true ? await toArrange(ctx, leId, units, docs) : [], periods, leaving: may('FIN.close.run') || may('FIN.post.approve') ? await leavers(ctx, leId) : [], can: { manage: may('FIN.funding.manage'), run: may('FIN.close.run') } };
        }),
    ],
    // Finance fills in the real terms agreed with the provider.
    'POST /api/org/fin/funding/save': [
        orgRoute('org.fin.funding.save', 'FIN.funding.manage', async (ctx) => {
            const b = ctx.body, id = str(b.id), prior = id ? await load(ctx, id, 'FIN.funding.manage') : null, code = prior ? str(prior.data.code) : str(b.code), m = modelOf(code);
            if (!m || HOLDS_NO_CONTRACT.includes(m.family)) throw new HttpError(400, 'Choose a funding model that has a contract.');
            const proj = await getDoc(`${root(ctx.orgId)}/prj_projects/${prior ? str(prior.data.projectId) : str(b.projectId)}`); if (!proj) throw new HttpError(404, 'The project was not found.');
            const units = await unitsOf(ctx.orgId), le = leOf(units, str(proj.data.nodeId)); if (!le) throw new HttpError(409, 'The cost center of this project belongs to no legal entity.');
            await here(ctx, 'FIN.funding.manage', le.id);
            if (prior && !['draft', 'returned'].includes(str(prior.data.status))) throw new HttpError(409, 'Only a draft can be changed.');
            const provider = str(b.provider).trim().slice(0, 160), reference = str(b.reference).trim().slice(0, 80), amount = r2(Number(b.amount)), start = str(b.start), { rules } = await financeRules(ctx.orgId), terms = readTerms(b.terms, rules.terms[code]);
            if (provider.length < 3) throw new HttpError(400, 'Enter who provides the money.'); if (reference.length < 3) throw new HttpError(400, 'Enter the contract number.');
            if (!(amount > 0) || amount > 1e13) throw new HttpError(400, 'Enter the amount.'); if (!DATE.test(start)) throw new HttpError(400, 'Enter the start date.');
            const now = nowIso(), fields = { projectId: proj.id, projectName: str(proj.data.name), code, leId: le.id, ccId: str(proj.data.nodeId), currency: str(proj.data.currency), provider, reference, amount, start, terms, useYears: Math.max(1, Math.round(Number(b.useYears) || 10)), note: str(b.note).trim().slice(0, 1000), updatedAt: now, updatedBy: ctx.uid };
            if (prior) { await put(ctx, prior, { ...fields, status: 'draft' }, 'terms changed', `${amount} ${provider}`); return { id }; }
            if (await getDoc(`${root(ctx.orgId)}/fin_funding_keys/${proj.id}_${code}`)) throw new HttpError(409, 'This funding already has a contract.');
            const made = `FND_${now.slice(0, 4)}_${String(await nextOrgCounter(ctx.orgId, `finFunding${now.slice(0, 4)}`)).padStart(6, '0')}`, doc = { ...fields, ...testMark(ctx, false, proj.data), status: 'draft', rows: [], createdBy: ctx.uid, createdByName: nameOf(ctx.me), createdAt: now, history: trail(ctx, {}, 'prepared', `${amount} ${provider}`) };
            await commit([{ path: at(ctx.orgId, made), exists: false, fields: doc as unknown as Write['fields'] }, { path: `${root(ctx.orgId)}/fin_funding_keys/${proj.id}_${code}`, exists: false, fields: { id: made, at: now } }]);
            await record(ctx, 'org.fin.funding.prepared', `${made} ${str(proj.data.name)}`, `${m.label}, ${amount} from ${provider}`);
            return { id: made };
        }),
    ],
    'POST /api/org/fin/funding/submit': [
        orgRoute('org.fin.funding.submit', 'FIN.funding.manage', async (ctx) => {
            const doc = await load(ctx, ctx.body.id, 'FIN.funding.manage'), d = doc.data, why = reasonOf(ctx.body);
            if (!['draft', 'returned'].includes(str(d.status))) throw new HttpError(409, 'This contract was sent already.');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that the terms agree with the signed offer.');
            if (solo(ctx, d)) { bypass(ctx, 'fin.funding.approver'); testMark(ctx, false, d); await startContract(ctx, doc.id, 'test'); return { ok: true, status: 'active' }; }
            const r = await createRequest(ctx, { leId: str(d.leId), type: 'funding.start', title: `${modelOf(str(d.code))!.label} for ${str(d.projectName)}`, summary: `${str(d.currency)} ${Number(d.amount).toLocaleString('en-US')} from ${str(d.provider)}, contract ${str(d.reference)}, ${o(d.terms).years} years at ${o(d.terms).ratePct}%.`, payload: { id: doc.id }, reason: why, amount: Number(d.amount), scopeKey: `funding_${doc.id}` });
            await put(ctx, (await getDoc(at(ctx.orgId, doc.id)))!, { status: 'pending', requestId: r.id }, 'sent for approval', r.id);
            return { ok: true, status: 'pending', requestId: r.id };
        }),
    ],
    // A rejected contract or payment opens again for the person who prepares it.
    'POST /api/org/fin/funding/reopen': [
        orgRoute('org.fin.funding.reopen', 'FIN.funding.manage', async (ctx) => {
            const doc = await load(ctx, ctx.body.id, 'FIN.funding.manage'), d = doc.data, ended = async (id: string) => ['rejected', 'withdrawn'].includes(str((await getDoc(P(ctx.orgId).request(id)))?.data.status));
            if (str(d.status) === 'pending') { if (!(await ended(str(d.requestId)))) throw new HttpError(409, 'It still waits for approval in Finance approvals.'); await put(ctx, doc, { status: 'returned' }, 'opened again'); return { ok: true }; }
            const rows = objs(d.rows) as unknown as Row[], next: Row[] = []; for (const r of rows) next.push(r.status === 'asked' && (await ended(r.requestId)) ? { ...r, status: 'due', requestId: '' } : r);
            if (JSON.stringify(next) === JSON.stringify(rows)) throw new HttpError(409, 'Nothing was rejected.');
            await put(ctx, doc, { rows: next as unknown as Fields[] }, 'payment opened again'); return { ok: true };
        }),
    ],
    'POST /api/org/fin/funding/cancel': [
        orgRoute('org.fin.funding.cancel', 'FIN.funding.manage', async (ctx) => {
            const doc = await load(ctx, ctx.body.id, 'FIN.funding.manage'), d = doc.data, why = reasonOf(ctx.body);
            if (!['draft', 'returned'].includes(str(d.status))) throw new HttpError(409, 'Only a draft can be cancelled.');
            const key = await getDoc(`${root(ctx.orgId)}/fin_funding_keys/${str(d.projectId)}_${str(d.code)}`);
            await put(ctx, doc, { status: 'cancelled' }, 'cancelled', why);
            if (key) await (await import('./core')).deleteDoc(`${root(ctx.orgId)}/fin_funding_keys/${key.id}`);
            return { ok: true };
        }),
    ],
    'POST /api/org/fin/funding/pay': [
        orgRoute('org.fin.funding.pay', 'FIN.funding.manage', async (ctx) => {
            const doc = await load(ctx, ctx.body.id, 'FIN.funding.manage'), d = doc.data, rows = objs(d.rows) as unknown as Row[], next = rows.find((r) => r.status !== 'paid'), b = ctx.body, reference = str(b.reference).trim().slice(0, 80), date = str(b.date);
            if (str(d.status) !== 'active' || !next) throw new HttpError(409, 'Nothing is left to pay on this contract.');
            if (next.no !== Number(b.no)) throw new HttpError(409, next.no === 0 ? 'The payment at the start comes first.' : `Payment ${next.no} comes first.`); if (next.status === 'asked') throw new HttpError(409, 'This payment waits for approval already.');
            if (!DATE.test(date) || date > today() || date < str(d.start)) throw new HttpError(400, 'Enter the day the bank paid: from the start of the contract to today.'); if (reference.length < 3) throw new HttpError(400, 'Enter the bank reference.');
            const fam = modelOf(str(d.code))!.family, service = fam === 'service' || fam === 'ppp', interest = service ? 0 : r2(b.interest === undefined || b.interest === '' ? next.interest + next.fee : Number(b.interest)), amount = service ? r2(b.amount === undefined || b.amount === '' ? next.payment : Number(b.amount)) : r2(next.principal + interest);
            if (!(interest >= 0) || !(amount > 0)) throw new HttpError(400, 'Enter the amounts billed.'); if (b.confirm !== true) throw new HttpError(400, 'Confirm that the amounts agree with the bank and the provider.');
            const p = { id: doc.id, no: next.no, date, interest, amount, reference }, why = reasonOf(ctx.body);
            if (solo(ctx, d)) { bypass(ctx, 'fin.funding.approver'); testMark(ctx, false, d); await payRow(ctx, doc.id, next.no, p, 'test'); return { ok: true, status: 'paid' }; }
            const r = await createRequest(ctx, { leId: str(d.leId), type: 'funding.pay', title: `${next.no === 0 ? 'Payment at the start' : `Payment ${next.no} of ${rows[rows.length - 1].no}`}, ${str(d.projectName)}`, summary: `${str(d.currency)} ${amount.toLocaleString('en-US')} to ${str(d.provider)}, of which interest and fees ${interest.toLocaleString('en-US')}. Bank reference ${reference}.`, payload: p, reason: why, amount, scopeKey: `funding_${doc.id}_${next.no}` });
            await put(ctx, (await getDoc(at(ctx.orgId, doc.id)))!, { rows: rows.map((x) => (x.no === next.no ? { ...x, status: 'asked', requestId: r.id } : x)) as unknown as Fields[] }, `payment ${next.no} sent for approval`, r.id);
            return { ok: true, status: 'asked', requestId: r.id };
        }),
    ],
    'POST /api/org/fin/funding/run': [
        orgRoute('org.fin.funding.run', 'FIN.close.run', async (ctx) => {
            const leId = str(ctx.body.leId), fy = Number(ctx.body.fy), no = Number(ctx.body.no); await here(ctx, 'FIN.close.run', leId);
            const y = (await yearsOf(ctx.orgId, leId)).find((x) => x.fy === fy && x.status === 'active'), p = y?.periods.find((x) => x.no === no);
            if (!y || !p || p.end >= today()) throw new HttpError(400, 'Choose a month that has ended.');
            const lines = await runLines(ctx, leId, p.end), total = r2(lines.reduce((s, l) => s + l.amount, 0));
            if (ctx.body.send !== true) return { lines, total };
            if (!lines.length) throw new HttpError(409, 'There is nothing to depreciate for this month.');
            if ((await financeState(ctx.orgId, leId)) !== 'live') throw new HttpError(409, 'Finance is not live for this legal entity, so nothing can be posted yet.');
            const r = await createRequest(ctx, { leId, type: 'assets.depreciation', title: `Depreciation of ${p.name}, ${y.label}`, summary: `${lines.length} asset(s), leases and grants.`, payload: { fy, no, end: p.end, periodName: `${p.name} ${y.label}`, total, count: lines.length }, reason: reasonOf(ctx.body), amount: total, scopeKey: `depreciation_${leId}` });
            return { lines, total, requestId: r.id };
        }),
    ],
    'POST /api/org/fin/funding/disposal': [
        orgRoute('org.fin.funding.disposal', 'FIN.close.run', async (ctx) => {
            const leId = str(ctx.body.leId); await here(ctx, 'FIN.close.run', leId);
            const x = (await leavers(ctx, leId)).find((l) => l.tag === str(ctx.body.tag)); if (!x) throw new HttpError(404, 'This disposal was posted already or is not confirmed.');
            const r = await createRequest(ctx, { leId, type: 'assets.disposal', title: `Disposal of ${x.tag} ${x.name}`, summary: `Cost ${x.cost.toLocaleString('en-US')}, depreciation ${x.accumulated.toLocaleString('en-US')}, received ${x.proceeds.toLocaleString('en-US')}, ${x.gain >= 0 ? 'gain' : 'loss'} ${Math.abs(x.gain).toLocaleString('en-US')}.`, payload: { tag: x.tag, gain: x.gain }, reason: reasonOf(ctx.body), amount: Math.max(x.book, x.proceeds), scopeKey: `disposal_${x.tag}` });
            return { requestId: r.id };
        }),
    ],
};
