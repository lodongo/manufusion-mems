import { createHash } from 'node:crypto';
import { HttpError, fieldEq, isObj, nowIso, runQuery, str, writeDoc, type Doc, type Fields } from './core';
import type { OrgContext } from './guards';
import { record } from './org';
import { nameOfUser } from './prjIdeas';
import { testMark } from './testRecords';
import { currenciesFor } from './currencyView';
import { purchaseTaxes } from './taxes';
import type { TaxOption } from '../src/shared/taxTypes';
import { firstMoney, itemMoney, itemQty, oldBudgetKey, scopeBudgetKey, type Plan, type PlanItem } from '../src/shared/projectPlan';
import { excess, laborGaps, oneRule } from '../src/shared/laborModel';
import { costLines, partsOfPlan, scopeLineMoney, type LaborPart, type ScopeLine } from '../src/shared/projectScopes';
import { maxLineNumber, scopeLineChanges, type LineChange } from '../src/shared/scopeLineHistory';
import { initialOf, scopeCode, scopeCostIncreased, scopeFigures, scopeStatus, type ScopeFigures, type ScopeRecord, type ScopeSign, type ScopeStatus } from '../src/shared/scopeControl';

// ---------------------------------------------------------------------------
// The confirmation of the scopes of a project.
//
//   organizations/{org}/prj_scopes/{PRJ}__{I1}   its first cost, who confirmed which amount, what waits, and every review
//
// The project manager and the sponsor each confirm every scope. A price above the confirmed amount needs both again.
// It is kept apart from the plan, because the plan is written by the browser and a confirmation never is.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const root = (orgId: string) => `organizations/${orgId}`;
const pathOf = (orgId: string, project: string, item: string) => `${root(orgId)}/prj_scopes/${project}__${item}`;
const hash = (key: string) => createHash('sha256').update(key).digest('hex');
export const scopeSignature = (i: PlanItem) => hash(scopeBudgetKey(i));
/** An approval signed before attributes had one order still counts: its kept copy proves what was signed. */
function signedAs(d: Obj): string {
    const old = str(d.signature); if (!old || typeof d.approvedItem !== 'string') return old;
    try { const i = JSON.parse(d.approvedItem) as PlanItem; return hash(oldBudgetKey(i)) === old ? scopeSignature(i) : old; } catch { return old; }
}
const sign = (v: unknown): ScopeSign | null => { const x = o(v); return str(x.uid) ? { uid: str(x.uid), name: str(x.name), at: str(x.at) } : null; };
export function readRecord(d: Obj): ScopeRecord {
    const p = isObj(d.pending) ? d.pending : null, r = isObj(d.returned) ? d.returned : null;
    return { initial: typeof d.initial === 'number' ? d.initial : null, rejected: Number(d.rejected) || 0, amount: typeof d.amount === 'number' ? d.amount : null, signature: signedAs(d), manager: sign(d.manager), sponsor: sign(d.sponsor), pending: p ? { amount: Number(p.amount) || 0, signature: str(p.signature), manager: sign(p.manager), sponsor: sign(p.sponsor), reason: str(p.reason), fromSignature: str(p.fromSignature), fromRev: typeof p.fromRev === 'number' ? p.fromRev : null } : null, returned: r ? { reason: str(r.reason), name: str(r.name), at: str(r.at), signature: str(r.signature) } : null };
}
/** The exact scope both people signed. Older confirmations may be recovered from a matching stored plan. */
export function approvedScopeSnapshot(doc: Doc | undefined, candidates: PlanItem[]): PlanItem | undefined {
    if (!doc) return undefined;
    const r = readRecord(doc.data);
    if (r.amount === null || !r.signature || !r.manager || !r.sponsor) return undefined;
    let saved: unknown = null;
    try { saved = typeof doc.data.approvedItem === 'string' ? JSON.parse(doc.data.approvedItem) : doc.data.approvedItem; } catch { /* Use a matching plan if the snapshot cannot be read. */ }
    for (const raw of [...(isObj(saved) ? [saved] : []), ...candidates]) {
        try {
            const item = raw as unknown as PlanItem;
            if (item.id === str(doc.data.item) && scopeSignature(item) === r.signature && Math.abs(itemMoney(item) - r.amount) < 0.005) return item;
        } catch { /* An old or incomplete snapshot cannot establish an approved amount. */ }
    }
    return undefined;
}
export type ScopeDocs = Map<string, Doc>;
export async function scopeDocs(orgId: string, project: string): Promise<ScopeDocs> { return new Map((await runQuery({ from: [{ collectionId: 'prj_scopes' }], where: fieldEq('projectId', project) }, root(orgId))).map((d) => [str(d.data.item), d])); }
const lineIncreaseOf = (d: Doc | undefined, i: PlanItem, live?: PlanItem, liveRev?: number): boolean => {
    const r = recordOf(d), signature = scopeSignature(i);
    if (!r || r.amount === null || i.off) return false;
    const signedForThisPlan = r.signature === signature && (!live || scopeSignature(live) === signature || (typeof liveRev === 'number' && typeof d?.data.confirmedFromRev === 'number' && d.data.confirmedFromRev === liveRev && str(d.data.confirmedFromSignature) === scopeSignature(live)));
    if (signedForThisPlan) return false;
    if (live) return itemMoney(i) > itemMoney(live) + 0.005 || scopeCostIncreased(live, i);
    const before = approvedScopeSnapshot(d, []);
    // Earlier confirmations may have no saved breakdown. Do not assume an edited detailed cost fell.
    return before ? scopeCostIncreased(before, i) : i.scope?.estimate === 'detailed';
};
const recordForPlan = (d: Doc | undefined, live?: PlanItem, liveRev?: number): ScopeRecord | undefined => {
    const r = recordOf(d); if (!r?.pending || !live) return r;
    return r.pending.fromSignature === scopeSignature(live) && r.pending.fromRev === liveRev ? r : { ...r, pending: null };
};
export const statusOf = (docs: ScopeDocs, i: PlanItem, live?: PlanItem, liveRev?: number): ScopeStatus => { const d = docs.get(i.id); return scopeStatus(recordForPlan(d, live, liveRev), itemMoney(i), scopeSignature(i), lineIncreaseOf(d, i, live, liveRev)); };
export const confirmedIds = (docs: ScopeDocs, p: Plan) => p.items.filter((i) => { const d = docs.get(i.id); return d && typeof d.data.amount === 'number'; }).map((i) => i.id);

export interface Review { at: string; by: string; byName: string; action: string; note: string; from: number | null; to: number | null; reason: string; override: boolean }
const review = (h: Obj): Review => ({ at: str(h.at), by: str(h.by), byName: str(h.byName), action: str(h.action), note: str(h.note), from: typeof h.from === 'number' ? h.from : null, to: typeof h.to === 'number' ? h.to : null, reason: str(h.reason), override: h.override === true });
export const reviewsOf = (d: Doc | undefined): Review[] => objs(d?.data.history).map(review).reverse();
const currentHistory = (d: Doc | undefined) => { const all = objs(d?.data.history), start = all.map((h) => str(h.action)).lastIndexOf('scope added'); return all.slice(Math.max(0, start)); };
/** Scope-wide decisions are kept separate from line events, and from any prior scope that used this number. */
export const lineScopeDecisionsOf = (d: Doc | undefined): Review[] => currentHistory(d).map(review).filter((h) => /scope confirmed by|price increase approved by|cost rejected|in force with the plan|rejected with the plan/.test(h.action)).reverse().slice(0, 50);
/** Line events are only available from when individual changes began to be recorded. */
export function lineLogsOf(d: Doc | undefined, id: string) {
    return currentHistory(d).flatMap((h) => objs(h.lineChanges).filter((c) => str(c.id) === id).map((c) => ({ at: str(h.at), byName: str(h.byName), action: str(c.action), sections: Array.isArray(c.sections) ? c.sections.map(str) : [], from: typeof c.from === 'number' ? c.from : null, to: typeof c.to === 'number' ? c.to : null, override: h.override === true }))).reverse();
}
interface Said { from?: number; to?: number; reason?: string; override?: boolean; lineChanges?: LineChange[]; /** Edits one after the other by one person are one entry. */ joins?: boolean }
const HALF_HOUR = 30 * 60_000;
async function put(ctx: OrgContext, p: Obj, project: string, i: PlanItem, prior: Doc | undefined, patch: Obj, action: string, note: string, said: Said = {}): Promise<void> {
    const now = nowIso(), before = objs(prior?.data.history), last = before[before.length - 1], join = said.joins && !said.lineChanges?.length && !objs(last?.lineChanges).length && last && str(last.action) === action && str(last.by) === ctx.uid && Date.parse(now) - Date.parse(str(last.at)) < HALF_HOUR;
    const entry: Obj = { at: now, by: ctx.uid, byName: nameOfUser(ctx.me), action, note: note.slice(0, 1000), override: said.override === true, ...(said.from !== undefined ? { from: join && typeof last.from === 'number' ? last.from : said.from } : {}), ...(said.to !== undefined ? { to: said.to } : {}), ...(said.reason ? { reason: said.reason.slice(0, 600) } : {}), ...(said.lineChanges?.length ? { lineChanges: said.lineChanges } : {}) };
    const history = [...(join ? before.slice(0, -1) : before), entry].slice(-400).map((h) => ({ ...h })); let remaining = 600;
    // Keep recent line details bounded without removing the existing scope-level audit entries.
    for (let n = history.length - 1; n >= 0; n--) { const changes = objs(history[n].lineChanges); if (!changes.length) continue; if (!remaining) delete history[n].lineChanges; else if (changes.length > remaining) history[n].lineChanges = changes.slice(-remaining); remaining = Math.max(0, remaining - changes.length); }
    const data = { ...(prior?.data ?? { projectId: project, item: i.id, createdAt: now, status: 'open', amount: null, signature: '', manager: null, sponsor: null, pending: null, returned: null, initial: firstMoney(i) || null }), code: scopeCode(project, i.id), name: i.name, projectName: str(p.name), nodeId: str(p.nodeId), currency: str(p.currency), ...testMark(ctx, false, p), ...patch, updatedAt: now, history } as Fields;
    if (!(await writeDoc(pathOf(ctx.orgId, project, i.id), data, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, `Someone else decided on ${i.name} just now. Open it again.`);
    await record(ctx, `org.prj.scope.${action.replace(/[^a-z]+/gi, '_').toLowerCase()}`, scopeCode(project, i.id), [note, said.reason].filter(Boolean).join('. ').slice(0, 1000));
}
const recordOf = (d: Doc | undefined) => (d ? readRecord(d.data) : undefined);
/** Entered prices are evidence, not approval or a procurement commitment. */
export interface ScopeCostEvidence { line: string; kind: 'quote' | 'submitted_po'; amount: number; reason: string; reference: string; byName: string; at: string }
export const costEvidenceOf = (d: Doc | undefined): ScopeCostEvidence[] => objs(d?.data.costEvidence).flatMap((x) => {
    const kind = str(x.kind), amount = Number(x.amount);
    return (kind === 'quote' || kind === 'submitted_po') && Number.isFinite(amount) && amount >= 0 ? [{ line: str(x.line), kind, amount, reason: str(x.reason), reference: str(x.reference), byName: str(x.byName), at: str(x.at) }] : [];
});
export async function recordScopeCost(ctx: OrgContext, p: Obj, project: string, i: PlanItem, docs: ScopeDocs, raw: Obj, override = false): Promise<void> {
    const line = str(raw.line), kind = str(raw.kind), amount = Number(raw.amount), why = str(raw.reason).trim().slice(0, 600), reference = str(raw.reference).trim().slice(0, 120);
    if (i.off) throw new HttpError(409, 'Enable this scope before recording a cost.');
    const [parent, part] = line.split('.'), target = i.scope?.lines.find((x) => x.id === parent);
    if (!/^L\d{1,4}(?:\.C\d{1,3})?$/.test(line) || !target || (part && !target.parts?.some((x) => x.id === part))) throw new HttpError(404, 'Save the requirement or labor line before recording its cost.');
    if (kind !== 'quote' && kind !== 'submitted_po') throw new HttpError(400, 'Choose a quote or submitted purchase order.');
    if ((typeof raw.amount !== 'number' && typeof raw.amount !== 'string') || (typeof raw.amount === 'string' && !raw.amount.trim()) || !Number.isFinite(amount) || amount < 0 || amount > 1e13) throw new HttpError(400, 'Enter a valid non-negative amount.');
    if (why.length < 10) throw new HttpError(400, 'Give the reason, in at least 10 characters.');
    const prior = docs.get(i.id), rounded = Math.round((amount + Number.EPSILON) * 100) / 100, entries = costEvidenceOf(prior).filter((x) => x.line !== line || x.kind !== kind);
    entries.push({ line, kind, amount: rounded, reason: why, reference, byName: nameOfUser(ctx.me), at: nowIso() });
    await put(ctx, p, project, i, prior, { costEvidence: entries as unknown as Fields[] }, kind === 'quote' ? 'quote cost recorded' : 'submitted PO cost recorded', `${line}: ${rounded} ${str(p.currency)}${reference ? `, ${reference}` : ''}`, { to: rounded, reason: why, override });
}
/** What was agreed last: the confirmed cost, or the cost the scope started with. */
export const agreedOf = (d: Doc | undefined, live: PlanItem | undefined, i: PlanItem): number => { const r = recordOf(d); return r && r.amount !== null ? r.amount : live && itemMoney(live) > 0 ? itemMoney(live) : initialOf(r, live, i); };
export const figuresOf = (docs: ScopeDocs, live: PlanItem | undefined, i: PlanItem, liveRev?: number): ScopeFigures => scopeFigures(recordOf(docs.get(i.id)), live, i, statusOf(docs, i, live, liveRev) === 'confirmed');
/** Above what was agreed, and nobody said why yet. */
export const needsReason = (docs: ScopeDocs, live: PlanItem | undefined, i: PlanItem, liveRev?: number): boolean => { const d = docs.get(i.id), w = recordForPlan(d, live, liveRev)?.pending; return (itemMoney(i) > agreedOf(d, live, i) + 0.005 || lineIncreaseOf(d, i, live, liveRev)) && !(w && w.signature === scopeSignature(i) && w.reason); };

/** One person's confirmation of the amount as it stands. True when both have confirmed. */
export async function confirmScope(ctx: OrgContext, p: Obj, project: string, i: PlanItem, live: PlanItem | undefined, docs: ScopeDocs, side: 'manager' | 'sponsor', override: boolean, reason: string, liveRev?: number): Promise<boolean> {
    const prior = docs.get(i.id), r = recordForPlan(prior, live, liveRev), amount = itemMoney(i), signature = scopeSignature(i), me: ScopeSign = { uid: ctx.uid, name: nameOfUser(ctx.me), at: nowIso() }, agreed = agreedOf(prior, live, i);
    const had = r?.pending?.signature === signature ? r.pending : { amount, signature, manager: null, sponsor: null, reason: '', fromSignature: live ? scopeSignature(live) : '', fromRev: live && typeof liveRev === 'number' ? liveRev : null }, next = { ...had, [side]: me, reason: had.reason || reason }, both = !!next.manager && !!next.sponsor, up = !!r && r.amount !== null, who = side === 'manager' ? 'project manager' : 'sponsor';
    const note = `${i.name}, ${amount.toLocaleString('en-US')} ${str(p.currency)}${up ? `, before ${agreed.toLocaleString('en-US')}` : ''}`, action = up ? `price increase approved by the ${who}` : `scope confirmed by the ${who}`, said = { from: agreed, to: amount, reason: reason || had.reason, override };
    // A scope that was not in the business case starts with the first cost both confirmed.
    // Keep the serialized value so database map-key ordering cannot change what was signed.
    if (both) await put(ctx, p, project, i, prior, { status: 'confirmed', amount, signature, approvedItem: JSON.stringify(i), confirmedFromSignature: live ? scopeSignature(live) : '', confirmedFromRev: live && typeof liveRev === 'number' ? liveRev : null, initial: r?.initial ?? (initialOf(r, live, i) || amount), manager: next.manager as unknown as Fields, sponsor: next.sponsor as unknown as Fields, confirmedAt: me.at, reason: next.reason, pending: null, returned: null }, action, note, said);
    else await put(ctx, p, project, i, prior, { status: 'waiting', pending: next as unknown as Fields, returned: null }, action, note, said);
    return both;
}
const refused = (d: Doc | undefined, amount: number) => ({ rejected: Math.max(recordOf(d)?.rejected ?? 0, amount) });
export async function returnScope(ctx: OrgContext, p: Obj, project: string, i: PlanItem, live: PlanItem | undefined, docs: ScopeDocs, reason: string, override: boolean): Promise<void> {
    const d = docs.get(i.id), amount = itemMoney(i);
    await put(ctx, p, project, i, d, { status: 'returned', ...refused(d, amount), pending: null, returned: { reason, name: nameOfUser(ctx.me), at: nowIso(), signature: scopeSignature(i) } }, 'cost rejected', `${i.name}, ${amount.toLocaleString('en-US')} ${str(p.currency)}`, { from: agreedOf(d, live, i), to: amount, reason, override });
}
/** Takes scopes out of the list, or puts them back. Nothing else about them changes. */
export async function hideScopes(ctx: OrgContext, p: Obj, project: string, items: PlanItem[], docs: ScopeDocs, hide: boolean, override: boolean): Promise<number> {
    let changed = 0;
    for (const i of items) { const d = docs.get(i.id); if (isObj(d?.data.hidden) === hide) continue; await put(ctx, p, project, i, d, { hidden: hide ? { by: ctx.uid, byName: nameOfUser(ctx.me), at: nowIso() } : null }, hide ? 'scope hidden from the list' : 'scope shown in the list again', i.name, { override }); changed++; }
    return changed;
}
const at = (plans: Plan[], id: string) => plans.reduce<PlanItem | undefined>((l, x) => x.items.find((y) => y.id === id) ?? l, undefined);
/** After a plan was written: every change of a scope and its cost is kept, and a price that went up asks again. */
export async function syncScopes(ctx: OrgContext, p: Obj, project: string, next: Plan, before: Plan[], docs: ScopeDocs, live?: Plan): Promise<void> {
    for (const i of next.items) {
        const d = docs.get(i.id), w = at(before, i.id), now = i.off ? 'disabled' : statusOf(docs, i, live?.items.find((x) => x.id === i.id), live?.rev), was = str(d?.data.status), same = !!w && w.name === i.name && scopeSignature(w) === scopeSignature(i);
        if (same && (!d || now === was || (now === 'open' && was !== 'disabled'))) continue;
        const action = !w ? 'scope added' : i.off && !w.off ? 'scope disabled' : !i.off && w.off ? 'scope enabled again' : now === 'increase' ? 'price increased' : same ? 'scope checked again' : 'scope changed';
        // A number that belonged to another scope before never passes on what that one had.
        const fresh = !w && d ? { amount: null, signature: '', approvedItem: null, confirmedFromSignature: '', confirmedFromRev: null, initial: null, rejected: 0, manager: null, sponsor: null, pending: null, returned: null, costEvidence: [] } : {};
        const base = w ? (d ? {} : { initial: firstMoney(w) || null }) : { initial: null }, lineChanges = scopeLineChanges(w?.scope, i.scope), lineSerial = Math.max(w ? Number(d?.data.lineSerial) || 0 : 0, maxLineNumber(w?.scope?.lines, i.scope?.lines));
        await put(ctx, p, project, i, d, { ...base, ...fresh, lineSerial, status: !w && !i.off ? 'open' : now }, action, i.name, { from: w ? itemMoney(w) : 0, to: itemMoney(i), reason: i.off && !w?.off ? i.off.reason : '', lineChanges, joins: true });
    }
}
/** The decision on a plan, kept with every scope whose cost it changes. */
export async function reviewedWithPlan(ctx: OrgContext, p: Obj, project: string, next: Plan, live: Plan | null, yes: boolean, reason: string, override: boolean): Promise<void> {
    const docs = await scopeDocs(ctx.orgId, project);
    for (const i of next.items) {
        const w = live?.items.find((x) => x.id === i.id), to = itemMoney(i), from = w ? itemMoney(w) : agreedOf(docs.get(i.id), undefined, i); if (w && scopeSignature(w) === scopeSignature(i)) continue;
        const d = docs.get(i.id); await put(ctx, p, project, i, d, yes ? {} : to > from ? refused(d, to) : {}, yes ? 'in force with the plan' : 'rejected with the plan', i.name, { from, to, reason, override });
    }
}

// ----- What a browser may not decide: which scopes stay, who disabled them, their taxes and exchange rates -----

/** Scopes are never deleted. One that is missing comes back disabled, and only the server says who disabled a scope. */
export function keepScopes(ctx: OrgContext, next: Plan, before: Plan[]): { plan: Plan; disabled: PlanItem[] } {
    const known = new Map(before.flatMap((x) => x.items.map((i): [string, PlanItem] => [i.id, i]))), stamp = (reason: string) => ({ reason, by: ctx.uid, byName: nameOfUser(ctx.me), at: nowIso() }), phases = new Set(next.phases.map((f) => f.id)), disabled: PlanItem[] = [];
    const items = next.items.map((i) => { const w = known.get(i.id); if (!i.off) return i; if (w?.off) return { ...i, off: w.off }; const reason = i.off.reason.trim(); if (reason.length < 10) throw new HttpError(400, `${i.name}: say why it is not needed any more, in at least 10 characters.`); const out = { ...i, off: stamp(reason) }; if (w) disabled.push(out); return out; });
    for (const [id, w] of known) if (!items.some((i) => i.id === id)) { const out = { ...w, parts: w.parts.every((q) => phases.has(q.phase)) || !next.phases.length ? w.parts : [{ phase: next.phases[0].id, qty: itemQty(w) }], phases: w.phases?.every((f) => phases.has(f)) || !next.phases.length ? w.phases : [...new Set([...(w.phases ?? []).filter((f) => phases.has(f)), next.phases[0].id])], off: w.off ?? stamp('Taken out of the plan') }; items.push(out); if (!w.off) disabled.push(out); }
    // Its milestones, their cost records and activities come back with it.
    const back = items.filter((i) => !next.items.some((y) => y.id === i.id)).map((i) => ({ id: i.id, from: [...before].reverse().find((x) => x.items.some((y) => y.id === i.id))! })), first = next.phases[0]?.id ?? '', at = (f: string) => (phases.has(f) || !first ? f : first);
    const controls = [...next.controls, ...back.flatMap((b) => b.from.controls.filter((k) => k.scope === b.id && !next.controls.some((y) => y.id === k.id)).map((k) => ({ ...k, phase: at(k.phase) })))], fresh = new Set(controls.slice(next.controls.length).map((k) => k.id)), costs = [...next.costs, ...back.flatMap((b) => b.from.costs.filter((c) => fresh.has(c.mark ?? '') && !next.costs.some((y) => y.id === c.id)))];
    const own = back.flatMap((b) => b.from.activities.filter((a) => fresh.has(a.milestone ?? '')).map((a) => ({ ...a, parts: a.parts.map((q) => ({ ...q, phase: at(q.phase) })) }))), had = new Set(own.map((a) => a.id)), activities = [...next.activities.filter((a) => !had.has(a.id)), ...own];
    return { plan: { ...next, items, controls, costs, activities }, disabled };
}
/** Taxes come from Finance with their rate, prices in another currency take the rate of the day, and both stay while the line stays. */
export async function checkMoney(ctx: OrgContext, p: Obj, next: Plan, before: Plan[]): Promise<void> {
    let taxes: TaxOption[] | null = null, rates: Awaited<ReturnType<typeof currenciesFor>> | null = null; const cur = str(p.currency);
    for (const i of next.items) {
        const old = before.flatMap((x) => x.items.filter((y) => y.id === i.id)), s = i.scope; if (!s) continue;
        if (s.taxes?.some((x) => !old.some((y) => y.scope?.taxes?.some((z) => JSON.stringify(z) === JSON.stringify(x))))) throw new HttpError(400, `${i.name}: choose the taxes on each line, from the taxes of Finance.`);
        for (const l of s.lines) {
            // The cost of a labor plan is worked out here, whatever the browser sent.
            if (l.labor && !old.some((y) => y.scope?.lines.some((x) => x.id === l.id && JSON.stringify(x.labor) === JSON.stringify(l.labor)))) { l.labor = oneRule(l.labor); const over = excess(l.labor); if (over) throw new HttpError(400, `${i.name}, ${l.name || 'labor'}, ${over}`); }
            if (l.labor) { const gaps = laborGaps(l.labor); if (gaps.length) throw new HttpError(400, `${i.name}, ${l.name || 'labor'}: ${gaps.join(' ')}`); if (JSON.stringify(l.labor).length > 60_000) throw new HttpError(400, `${l.name}: this labor plan is too long. Use fewer crews or special days.`); l.parts = partsOfPlan(l.labor, l.parts); }
            const was = old.flatMap((y) => y.scope?.lines.filter((x) => x.id === l.id) ?? []), no = (m: string) => new HttpError(400, `${i.name}, ${l.name || 'new line'}: ${m}`); if (was.some((x) => JSON.stringify(x) === JSON.stringify(l))) continue;
            if (l.kind === 'labor' && l.name.length < 3) throw no('enter the labor name.');
            if (l.parts && !l.parts.length) throw no('add at least one labor line.');
            // Labor is costed in one way: from its labor plan. Lines written by hand before stay as they are until a plan replaces them.
            if (l.kind === 'labor' && !l.labor) { const cost = (x: ScopeLine | LaborPart) => JSON.stringify([x.specialization, x.mode, x.quantity, x.unitPrice, x.percentage, x.percentageBase, x.baseAmount, x.baseRate, x.overtimeFactor, x.doubleFactor, x.normalHours, x.overtimeHours, x.doubleHours, x.people ?? 1]), had = new Set(was.flatMap((x) => (x.parts ?? [x]).map(cost))); if ((l.parts ?? [l]).some((x) => !had.has(cost(x)))) throw no('make the labor plan first. Its specializations, rates and overtime set the cost.'); }
            for (const c of l.parts ?? [l]) {
                const no = (m: string) => new HttpError(400, `${i.name}, ${l.name || 'new line'}${l.parts ? `, ${c.specialization || 'new labor line'}` : ''}: ${m}`), before_: Array<ScopeLine | LaborPart> = was.flatMap((x) => (l.parts ? x.parts?.filter((y) => y.id === c.id) ?? [] : [x]));
                if (l.parts && before_.some((x) => JSON.stringify(x) === JSON.stringify(c))) continue;
                if (l.parts && c.specialization.length < 2) throw no('enter the specialization.');
                if (c.currency === cur || c.mode === 'included') { delete c.currency; delete c.fx; delete c.fxAt; }
                if (c.currency) {
                    const same = before_.filter((x) => x.currency === c.currency && (x.fx ?? 0) > 0).pop();
                    if (same && c.fxAt) { c.fx = same.fx; c.fxAt = same.fxAt; } else { rates ??= await currenciesFor(ctx.orgId, str(ctx.org.data.currencyCode), cur); const r = rates.find((x) => x.code === c.currency); if (!r) throw no(`there is no exchange rate from ${c.currency} to ${cur}.`); c.fx = r.rate; c.fxAt = nowIso().slice(0, 10); }
                }
                if (!c.taxes) { if (scopeLineMoney(l.parts ? costLines({ ...l, parts: [c] })[0] : l, s.lines) > 0 && !s.taxes?.length) throw no('choose its taxes, or that none applies.'); continue; }
                if (!c.taxes.length) continue;
                taxes ??= (await purchaseTaxes(ctx.orgId, str(p.nodeId))).options;
                const picked = taxes.filter((x) => c.taxes!.some((y) => y.code === x.code)), gone = c.taxes.filter((x) => !picked.some((y) => y.code === x.code)); if (gone.length) throw no(`${gone.map((x) => x.name || x.code).join(', ')} is not a tax in force. Choose the taxes again.`);
                const wrong = picked.filter((x) => x.covers.length && !x.covers.includes(l.kind)); if (wrong.length) throw no(`${wrong.map((x) => x.name).join(', ')} does not apply to this kind of line.`);
                c.taxes = picked.map(({ code, name, rate, on, held }) => ({ code, name, rate, on, held }));
            }
        }
    }
}

/** Requirements come from the catalogue only: its category, its entry and its attributes. Lines that did not change are left alone. */
export async function checkCatalogue(next: Plan, before: Plan[]): Promise<void> {
    const { specOf, readAttrs, catalogueNeeded } = await import('./purchaseRequirements'), of = (l: ScopeLine) => JSON.stringify([l.category, l.subcategory, l.familyCode, l.itemCode, l.materialId, l.attributes, l.relevant ?? null, l.extraAttributes]);
    for (const i of next.items) for (const l of i.scope?.lines ?? []) {
        if (l.kind === 'labor') continue;
        const was = before.flatMap((p) => p.items.find((x) => x.id === i.id)?.scope?.lines.filter((x) => x.id === l.id) ?? []), name = `${i.name}, ${l.name || 'new line'}`, no = (m: string) => new HttpError(400, `${name}: ${m}`); if (was.some((x) => of(x) === of(l))) continue;
        if (l.extraAttributes.some((a) => !was.some((x) => x.extraAttributes.some((y) => y.name === a.name && y.value === a.value && y.unit === a.unit)))) throw no('choose the attributes from the catalogue.');
        if (!l.category || !l.subcategory) throw no('choose its category and subcategory.');
        if (!l.itemCode) { if (!l.materialId && (await catalogueNeeded(l.kind, l.category, l.subcategory))) throw no('choose the entry of the catalogue.'); l.attributes = {}; delete l.relevant; continue; }
        const spec = await specOf(l.kind, l.itemCode); if (!spec || spec.categoryCode !== l.category || spec.subcategoryCode !== l.subcategory) throw no('that entry is not in this category of the catalogue.');
        if (!l.relevant) throw no('choose the attributes that matter at this stage.');
        const known = l.relevant.filter((c) => spec.attributes.some((a) => a.code === c)); let values: Obj;
        try { values = readAttrs(spec, Object.fromEntries(Object.entries(l.attributes).filter(([c]) => known.includes(c)))).values; } catch (e) { throw no(e instanceof Error ? e.message : 'check its attributes.'); }
        const open = spec.attributes.filter((a) => known.includes(a.code) && !(a.code in values)); if (open.length) throw no(`fill in ${open.map((a) => a.name).join(', ')}, or take it out.`);
        l.relevant = known; l.attributes = values; l.entryGaps = [];
    }
}
