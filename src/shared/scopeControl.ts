import { MAX, addDays, firstMoney, itemMoney, mapTo, marksOf, nextId, r2, rollUp, scheduled, type Activity, type Control, type Plan, type PlanItem } from './projectPlan';
import { BUY_KEYS, groupOf, phaseSplit, phasesOf, ratioGap, sameSplit } from './scopePhases';
import { costLines, lineTotal, type ScopeKind } from './projectScopes';

// Scopes: their codes, the confirmation by the project manager and the sponsor, and the activities a confirmed scope brings.

// ----- Codes: they follow the number an entry got when it was added, so they stay when it is renamed or moved -----

const two = (id: string) => String(Number(id.replace(/\D/g, '')) || 0).padStart(2, '0');
const KIND: Record<ScopeKind, string> = { material: 'MT', asset: 'AS', service: 'SV', labor: 'LB' };
/** S01 */
export const scopeShort = (id: string) => `S${two(id)}`;
/** PRJ_2026_000001-S01 */
export const scopeCode = (project: string, id: string) => `${project}-${scopeShort(id)}`;
/** PRJ_2026_000001-S01-MT02 */
export const lineCode = (project: string, id: string, line: { id: string; kind: ScopeKind }) => `${scopeCode(project, id)}-${KIND[line.kind]}${two(line.id)}`;
export const markCode = (k: Control) => k.code || k.id;

// ----- Confirmation -----

export interface ScopeSign { uid: string; name: string; at: string }
export interface ScopeRecord { /** The cost first approved: the business case, or the first confirmation of a scope added later. */ initial: number | null; /** The highest cost that was refused. */ rejected: number; amount: number | null; signature: string; manager: ScopeSign | null; sponsor: ScopeSign | null; pending: { amount: number; signature: string; manager: ScopeSign | null; sponsor: ScopeSign | null; reason: string; fromSignature?: string; fromRev?: number | null } | null; returned: { reason: string; name: string; at: string; signature: string } | null }
export type ScopeStatus = 'open' | 'waiting' | 'confirmed' | 'increase' | 'returned';
export interface CostIncrease { id: string; name: string; from: number; to: number }
const costRate = (line: ReturnType<typeof costLines>[number]) => (line.currency ? line.fx ?? 0 : 1) * (line.mode === 'fixed' ? line.unitPrice : line.mode === 'hours' ? line.baseRate : 0);
/** A line increase needs the same review even when another line decreases by as much. */
export function scopeCostIncreases(before: PlanItem, after: PlanItem): CostIncrease[] {
    if (before.scope?.estimate !== 'detailed' || after.scope?.estimate !== 'detailed') return [];
    const old = before.scope.lines, next = after.scope.lines, result: CostIncrease[] = [];
    for (const line of next) {
        const prior = old.find((x) => x.id === line.id && x.kind === line.kind);
        const from = prior ? lineTotal(prior, old) : 0, to = lineTotal(line, next);
        if (to > from + 0.005) result.push({ id: line.id, name: line.name || line.id, from, to });
        if (!prior) continue;
        if (!line.parts && !prior.parts && line.mode === prior.mode && (line.mode === 'fixed' || line.mode === 'hours') && to <= from + 0.005 && costRate(line) > costRate(prior) + 0.005) result.push({ id: `${line.id}.rate`, name: `${line.name || line.id} ${line.mode === 'hours' ? 'hourly rate' : 'unit cost'}`, from: costRate(prior), to: costRate(line) });
        if (line.parts && prior.parts) {
            const was = costLines(prior), now = costLines(line);
            for (let n = 0; n < line.parts.length; n++) {
                const p = prior.parts.findIndex((x) => x.id === line.parts![n].id);
                const fromPart = p < 0 ? 0 : lineTotal(was[p], old), toPart = lineTotal(now[n], next);
                if (toPart > fromPart + 0.005) result.push({ id: `${line.id}.${line.parts[n].id}`, name: `${line.name}, ${line.parts[n].specialization}`, from: fromPart, to: toPart });
                else if (p >= 0 && now[n].mode === was[p].mode && (now[n].mode === 'fixed' || now[n].mode === 'hours') && costRate(now[n]) > costRate(was[p]) + 0.005) result.push({ id: `${line.id}.${line.parts[n].id}.rate`, name: `${line.name}, ${line.parts[n].specialization} rate`, from: costRate(was[p]), to: costRate(now[n]) });
            }
        }
    }
    return result;
}
export const scopeCostIncreased = (before: PlanItem, after: PlanItem) => scopeCostIncreases(before, after).length > 0;
/** A confirmed scope stays confirmed up to its confirmed amount, provided no individual cost increased. */
export function scopeStatus(r: ScopeRecord | undefined, amount: number, signature: string, lineIncrease = false): ScopeStatus {
    if (r && r.amount !== null && amount <= r.amount + 0.005 && !lineIncrease) return 'confirmed';
    if (r?.pending && r.pending.signature === signature && (r.pending.manager || r.pending.sponsor)) return 'waiting';
    if (r?.returned && r.returned.signature === signature) return 'returned';
    return r && r.amount !== null ? 'increase' : 'open';
}

// ----- What a scope cost, costs and may cost -----

export interface ScopeFigures { initial: number; current: number; /** What the open change adds or takes off. */ proposed: number; rejected: number }
export const initialOf = (r: ScopeRecord | undefined, live: PlanItem | undefined, now: PlanItem | undefined): number => r?.initial ?? ((live && firstMoney(live)) || (now && firstMoney(now)) || (r?.amount ?? (live ? itemMoney(live) : 0)));
/** `live` is the scope in the approved plan, `now` as it is being written. */
export function scopeFigures(r: ScopeRecord | undefined, live: PlanItem | undefined, now: PlanItem, confirmed: boolean): ScopeFigures {
    const initial = initialOf(r, live, now), current = live ? itemMoney(live) : now.off ? r?.amount ?? initial : confirmed ? itemMoney(now) : r?.amount ?? initial;
    return { initial, current, proposed: r2(itemMoney(now) - current), rejected: r?.rejected ?? 0 };
}

// ----- Activities of a confirmed scope -----

const BUYING = ['need', 'rfp', 'po', 'sent'];
export interface Work { key: string; name: string; days: number; at: string[]; kind?: ScopeKind }
/** `at`: the steps or checks of the milestones it belongs under, best first. */
export const SCOPE_WORK: Work[] = [
    { key: 'need', name: 'Create Requirements for', days: 3, at: ['need', 'need_ok', 'initiation'] },
    { key: 'pr', name: 'Create Purchase Requisition for', days: 3, at: ['rfp', 'offers', 'award', 'sourcing'] },
    { key: 'po', name: 'Create PO for', days: 2, at: ['po', 'po_ok', 'sent', 'award'] },
    { key: 'align', name: 'Align the labor model for', days: 3, at: ['mobilisation', 'accepted', 'sent'], kind: 'labor' },
    { key: 'start', name: 'Agree the start of services for', days: 2, at: ['mobilisation', 'accepted', 'sent'], kind: 'service' },
    { key: 'deliver', name: 'Inspect and accept delivery of assets for', days: 2, at: ['delivered', 'execution'], kind: 'asset' },
    { key: 'receive', name: 'Receive and inspect materials for', days: 2, at: ['delivered', 'execution'], kind: 'material' },
    { key: 'install', name: 'Install assets for', days: 10, at: ['execution', 'delivered'], kind: 'asset' },
    { key: 'issue', name: 'Store and issue materials for', days: 5, at: ['execution', 'delivered'], kind: 'material' },
    { key: 'service', name: 'Monitor service delivery for', days: 10, at: ['execution', 'delivered'], kind: 'service' },
    { key: 'labor', name: 'Monitor labor and progress for', days: 10, at: ['execution', 'delivered'], kind: 'labor' },
    { key: 'spend', name: 'Track labor spend for', days: 10, at: ['execution', 'delivered'], kind: 'labor' },
    { key: 'test', name: 'Test and commission assets for', days: 5, at: ['commissioning', 'execution'], kind: 'asset' },
    { key: 'train', name: 'Train users and maintenance for', days: 3, at: ['commissioning', 'handover'], kind: 'asset' },
    { key: 'record', name: 'Register and capitalize assets for', days: 2, at: ['handover', 'commissioning'], kind: 'asset' },
    { key: 'balance', name: 'Reconcile materials used for', days: 2, at: ['handover', 'execution'], kind: 'material' },
    { key: 'accept', name: 'Accept completed services for', days: 2, at: ['handover', 'execution'], kind: 'service' },
    { key: 'sheets', name: 'Final sign-off of timesheets for', days: 2, at: ['handover', 'execution'], kind: 'labor' },
    { key: 'pay', name: 'Check invoices and payment for', days: 3, at: ['invoiced', 'invoice_ok', 'paid', 'handover'] },
    { key: 'close', name: 'Hand over and close', days: 2, at: ['handover', 'closeout'] },
];
export function kindsOf(i: PlanItem): ScopeKind[] { const l = i.scope?.estimate === 'detailed' ? i.scope.lines.map((x) => x.kind) : []; return l.length ? [...new Set(l)] : i.category ? [i.kind] : []; }
export const workOf = (i: PlanItem) => { const kinds = kindsOf(i); return SCOPE_WORK.filter((w) => !w.kind || kinds.includes(w.kind)); };
export const workName = (w: Work, i: PlanItem) => { const code = ` (${scopeShort(i.id)})`; return `${`${w.name} ${i.name}`.slice(0, 120 - code.length)}${code}`; };

/** The milestone the work fits best: by the step each one stands for; before the order the first one, afterwards the last. */
export function suggestedMark(p: Plan, i: PlanItem, w: Work): string {
    const own = marksOf(p, i.id).filter((k) => p.phases.some((f) => f.id === k.phase && f.status !== 'closed'));
    for (const x of w.at) { const k = own.find((y) => !y.done && y.at === x); if (k) return k.id; }
    return (BUYING.some((x) => w.at.includes(x)) ? own[0] : own[own.length - 1])?.id ?? '';
}
/** The work a scope brings that is not in the plan yet. */
export const workToPlace = (p: Plan, i: PlanItem): Work[] => workOf(i).filter((w) => !p.activities.some((a) => a.auto === `${i.id}:${w.key}`));
/** Takes the suggested milestone wherever none was chosen, buys once unless said otherwise, and agrees with the split as it is. */
export function placeAll(p: Plan, id: string, buy: PlanItem['buy'] = 'once'): Plan {
    return { ...p, items: p.items.map((i) => { if (i.id !== id) return i; const own = marksOf(p, id), place = Object.fromEntries(workToPlace(p, i).flatMap((w) => { const k = own.find((x) => x.id === i.place?.[w.key])?.id ?? suggestedMark(p, i, w); return k ? [[w.key, k]] : []; })); return { ...i, place: { ...i.place, ...place }, buy: i.buy ?? buy, agreed: phaseSplit(p, i) }; }) };
}
/** What the project manager still decides before anyone confirms the scope: its phases, the milestone of each activity, and how it is bought. */
export function placeGap(p: Plan, i: PlanItem): string {
    const todo = workToPlace(p, i); if (i.off || !todo.length) return ''; const phases = phasesOf(p, i), own = marksOf(p, i.id);
    if (!phases.length) return 'put it in at least one phase'; if (!own.length) return 'add its milestones';
    const open = todo.filter((w) => !own.some((k) => k.id === i.place?.[w.key])).length; if (open) return `choose the milestone of ${open === 1 ? 'one activity' : `${open} activities`}`;
    if (phases.length < 2) return ''; if (!i.buy) return 'say if it is bought once or phase by phase';
    return ratioGap(phaseSplit(p, i)) ? 'share its cost over its phases, 100% in all' : sameSplit(i.agreed, phaseSplit(p, i)) ? '' : 'confirm how its money is split over the phases';
}

/**
 * Makes sure every confirmed scope has its activities, once. They carry no cost and run alongside each other in the
 * milestones of the scope. `from` is the plan they may exist in already, so that they keep their number.
 */
export function withScopeWork(p: Plan, confirmed: string[], from?: Plan): Plan {
    // Work of a scope that left the plan goes too, unless it was started.
    let activities = p.activities.filter((a) => !a.auto || p.items.some((i) => !i.off && i.id === a.auto!.split(':')[0]) || a.parts.some((q) => q.progress > 0)), changed = activities.length !== p.activities.length;
    for (const i of p.items) {
        if (i.off || !confirmed.includes(i.id)) continue;
        const all = marksOf(p, i.id), own = all.filter((k) => p.phases.some((f) => f.id === k.phase && f.status !== 'closed'));
        // The milestone the project manager chose. Without a choice, the step each one stands for.
        const place = (w: Work) => own.find((k) => k.id === i.place?.[w.key] && !k.done)?.id ?? suggestedMark(p, i, w);
        /** The other phases this work is also done in: those of a milestone that was split, or every phase when bought phase by phase. */
        const others = (w: Work, home: string): Control[] => {
            const k = all.find((x) => x.id === home), free = (x: Control) => x.id !== home && !x.done && own.includes(x); if (!k) return [];
            if (!BUY_KEYS.includes(w.key)) return groupOf(p, k).filter(free);
            return i.buy !== 'each' ? [] : phasesOf(p, i).filter((f) => f !== k.phase).flatMap((f) => { const l = own.filter((x) => x.phase === f); return (groupOf(p, k).find((x) => x.phase === f && free(x)) ?? l.find((x) => free(x))) || []; });
        };
        const put = (auto: string, name: string, w: Work, mark: string, after: string) => {
            const old = from?.activities.find((a) => a.auto === auto), id = old && !activities.some((a) => a.id === old.id) ? old.id : nextId([...activities, ...(from?.activities ?? [])], 'T-', 3);
            const bare: Activity = old ? { ...old, id, name } : { id, auto, name, days: w.days, overlap: true, milestone: '', code: '', note: '', owner: null, after: after ? [after] : [], parts: [] };
            const a = mapTo(p, bare, old && p.controls.some((k) => k.id === old.milestone) ? old.milestone : mark), f = p.phases.find((x) => x.id === a.parts[0]?.phase);
            activities = [...activities, { ...a, after: a.after.filter((x) => activities.some((y) => y.id === x)), parts: a.parts.map((q) => ({ ...q, end: f?.end && q.end > f.end && !p.sequenced ? f.end : q.end || (q.start ? addDays(q.start, w.days - 1) : '') })) }]; changed = true; return id;
        };
        const rename = (id: string, name: string) => { if (activities.find((a) => a.id === id)?.name === name) return; activities = activities.map((a) => (a.id === id ? { ...a, name } : a)); changed = true; };
        const last = new Map<string, string>(), wanted = new Set<string>();
        for (const w of workOf(i)) {
            const auto = `${i.id}:${w.key}`, plain = workName(w, i); let had = activities.find((a) => a.auto === auto);
            if (had && !had.milestone && place(w)) { const at = mapTo(p, had, place(w)); activities = activities.map((a) => (a.id === at.id ? at : a)); had = at; changed = true; }
            const home = had?.milestone || place(w), more = others(w, home), named = (mark: string) => (more.length ? `${plain.slice(0, 90)}_${p.phases.find((f) => f.id === p.controls.find((k) => k.id === mark)?.phase)?.name ?? ''}`.slice(0, 120) : plain), first = p.controls.find((k) => k.id === home)?.phase ?? '';
            if (had) rename(had.id, named(home)); last.set(first, had?.id ?? put(auto, named(home), w, home, last.get(first) ?? ''));
            for (const k of more) { const key = `${auto}:${k.id}`, twin = activities.find((a) => a.auto === key); wanted.add(key); if (twin) rename(twin.id, named(k.id)); last.set(k.phase, twin?.id ?? put(key, named(k.id), w, k.id, last.get(k.phase) ?? '')); }
        }
        // A copy for a phase the work is not in any more goes, unless it was started.
        const kept = activities.filter((a) => !(a.auto?.startsWith(`${i.id}:`) && a.auto.split(':').length > 2 && !wanted.has(a.auto) && !a.parts.some((q) => q.progress > 0) && !p.controls.find((k) => k.id === a.milestone)?.done)); if (kept.length !== activities.length) { activities = kept; changed = true; }
    }
    if (!changed) return p;
    if (activities.length > MAX.activities) throw new Error(`The plan would have ${activities.length} activities; it holds ${MAX.activities}. Remove activities you do not need first.`);
    return rollUp(scheduled({ ...p, activities: activities.map((a) => ({ ...a, after: a.after.filter((x) => activities.some((y) => y.id === x)) })) }));
}
/** What confirming adds, for the person who confirms. */
export const newWork = (p: Plan, i: PlanItem) => workOf(i).filter((w) => !p.activities.some((a) => a.auto === `${i.id}:${w.key}`)).map((w) => workName(w, i));
export { itemMoney };
