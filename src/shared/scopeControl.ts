import { MAX, addDays, firstMoney, itemMoney, mapTo, marksOf, nextId, r2, rollUp, scheduled, type Activity, type Control, type Plan, type PlanItem } from './projectPlan';
import { addCopy, groupOf, payingMark, phaseSplit, phasesOf, ratioGap, sameSplit } from './scopePhases';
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
/** The milestone work goes under in one phase: the chosen one, its copy there, or the one that fits best. */
export function markIn(p: Plan, i: PlanItem, w: Work, phase: string, near = ''): string {
    const own = marksOf(p, i.id).filter((k) => k.phase === phase && !k.done), k = p.controls.find((x) => x.id === (near || suggestedMark(p, i, w))); if (k && own.includes(k)) return k.id;
    return (own.find((x) => k && groupOf(p, k).includes(x)) ?? w.at.map((x) => own.find((y) => y.at === x)).find(Boolean) ?? (BUYING.some((x) => w.at.includes(x)) ? own[0] : own[own.length - 1]))?.id ?? '';
}
/** Where one kind of work of a scope is: its activities, or what was chosen for them. */
export const worksOf = (p: Plan, i: PlanItem, key: string): Activity[] => p.activities.filter((a) => a.auto === `${i.id}:${key}` || a.auto?.startsWith(`${i.id}:${key}:`));
export function homesOf(p: Plan, i: PlanItem, key: string): string[] {
    const live = worksOf(p, i, key).map((a) => a.milestone).filter(Boolean), own = marksOf(p, i.id), one = i.place?.[key];
    return (live.length ? live : i.homes?.[key] ?? (one && phasesOf(p, i).length < 2 ? [one] : [])).filter((m) => own.some((k) => k.id === m));
}
/** Work a person added under a milestone of the scope. */
export const ownWork = (p: Plan, i: PlanItem): Activity[] => { const own = new Set(marksOf(p, i.id).map((k) => k.id)); return p.activities.filter((a) => !a.auto?.startsWith(`${i.id}:`) && own.has(a.milestone)); };
const started = (a: Activity) => a.parts.some((q) => q.progress > 0);
/**
 * Puts every activity of a scope in the phases chosen for it, one by one. `phases` is by kind of work, or by the number of an
 * activity a person added, which stays in one phase. Started work stays. A phase without a milestone takes an empty copy.
 */
export function placeWork(p: Plan, id: string, phases: Record<string, string[]>, marks: Record<string, Record<string, string>> = {}): Plan {
    let next = p; const now = () => next.items.find((x) => x.id === id)!; if (!now()) return p;
    for (const f of new Set(Object.values(phases).flat())) if (!marksOf(next, id).some((k) => k.phase === f && !k.done)) { const k = payingMark(next, now()) ?? marksOf(next, id)[0]; if (k) next = addCopy(next, k.id, f); }
    const homes: Record<string, string[]> = { ...now().homes };
    for (const w of workOf(now())) {
        if (!phases[w.key]) continue; const i = now(), before = worksOf(next, i, w.key), near = before[0]?.milestone || i.homes?.[w.key]?.[0] || i.place?.[w.key] || '', order = next.phases.map((f) => f.id), want = [...new Set(phases[w.key])].sort((a, b) => order.indexOf(a) - order.indexOf(b));
        const targets = want.flatMap((f) => { const chosen = marks[w.key]?.[f], here = before.find((a) => a.parts[0]?.phase === f && a.milestone)?.milestone; return (chosen && next.controls.some((k) => k.id === chosen && k.phase === f && k.scope === id) ? chosen : here) || markIn(next, i, w, f, near) || []; });
        homes[w.key] = targets; if (!before.length || !targets.length) continue;
        // Its activities are there already: each stays, moves or goes, and what is missing is added.
        const main = before.find((a) => a.auto === `${id}:${w.key}`), free = targets.filter((m) => !before.some((a) => a.milestone === m)), spare = before.filter((a) => !targets.includes(a.milestone) && !started(a)), moved = new Map<string, string>();
        for (const m of free) { const same = next.controls.find((k) => k.id === m)?.phase, a = spare.find((x) => x.parts[0]?.phase === same && !moved.has(x.id)); if (a) moved.set(a.id, m); }
        if (main && spare.includes(main) && !moved.has(main.id)) moved.set(main.id, free.find((m) => ![...moved.values()].includes(m)) ?? targets[0]);
        const drop = new Set(before.filter((a) => (a !== main && spare.includes(a) && !moved.has(a.id)) || (a !== main && !started(a) && main && moved.get(main.id) === a.milestone)).map((a) => a.id)); let list = next.activities.filter((a) => !drop.has(a.id)).map((a) => (moved.has(a.id) ? mapTo(next, a, moved.get(a.id)!) : a));
        for (const m of targets) { if (list.some((a) => a.milestone === m && (a.auto === `${id}:${w.key}` || a.auto?.startsWith(`${id}:${w.key}:`)))) continue; const src = main ?? before[0], twin: Activity = { ...src, auto: `${id}:${w.key}:${m}`, id: nextId([...p.activities, ...next.activities, ...list], 'T-', 3), parts: [], after: [] }; list = [...list, mapTo(next, twin, m)]; }
        next = { ...next, activities: list.map((a) => ({ ...a, after: a.after.filter((x) => !drop.has(x)) })) };
    }
    for (const a of ownWork(next, now())) { const f = phases[a.id]?.[0]; if (!f || a.parts[0]?.phase === f || started(a)) continue; const m = marks[a.id]?.[f] || groupOf(next, next.controls.find((k) => k.id === a.milestone)!).find((k) => k.phase === f)?.id || marksOf(next, id).filter((k) => k.phase === f && !k.done).pop()?.id; if (m) next = { ...next, activities: next.activities.map((x) => (x.id === a.id ? mapTo(next, x, m) : x)) }; }
    next = rollUp({ ...next, items: next.items.map((x) => (x.id === id ? { ...x, homes } : x)) });
    return next.activities.some((a) => a.auto?.startsWith(`${id}:`)) ? withScopeWork(next, [id]) : next;
}
/** Takes the suggested milestone wherever none was chosen, and agrees with the split as it is. */
export function placeAll(p: Plan, id: string): Plan {
    return { ...p, items: p.items.map((i) => (i.id !== id ? i : { ...i, homes: { ...i.homes, ...Object.fromEntries(workToPlace(p, i).flatMap((w) => { const had = homesOf(p, i, w.key), k = suggestedMark(p, i, w); return had.length ? [[w.key, had]] : k ? [[w.key, [k]]] : []; })) }, agreed: phaseSplit(p, i) })) };
}
/** What the project manager still decides before anyone confirms the scope: its phases, the phases and milestones of each activity, and the money by phase. */
export function placeGap(p: Plan, i: PlanItem): string {
    const todo = workToPlace(p, i); if (i.off || !todo.length) return ''; const phases = phasesOf(p, i), own = marksOf(p, i.id);
    if (!phases.length) return 'put it in at least one phase'; if (!own.length) return 'add its milestones';
    const open = todo.filter((w) => !homesOf(p, i, w.key).length).length; if (open) return `choose the ${phases.length > 1 ? 'phase' : 'milestone'} of ${open === 1 ? 'one activity' : `${open} activities`}`;
    if (phases.length < 2) return '';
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
        const place = (w: Work): string[] => { const l = homesOf(p, i, w.key).filter((m) => !p.controls.find((k) => k.id === m)?.done), one = l[0] ?? suggestedMark(p, i, w); return l.length ? l : one ? [one] : []; };
        const put = (auto: string, name: string, w: Work, mark: string, after: string) => {
            const old = from?.activities.find((a) => a.auto === auto), id = old && !activities.some((a) => a.id === old.id) ? old.id : nextId([...activities, ...(from?.activities ?? [])], 'T-', 3);
            const bare: Activity = old ? { ...old, id, name } : { id, auto, name, days: w.days, overlap: true, milestone: '', code: '', note: '', owner: null, after: after ? [after] : [], parts: [] };
            const a = mapTo(p, bare, old && p.controls.some((k) => k.id === old.milestone) ? old.milestone : mark), f = p.phases.find((x) => x.id === a.parts[0]?.phase);
            activities = [...activities, { ...a, after: a.after.filter((x) => activities.some((y) => y.id === x)), parts: a.parts.map((q) => ({ ...q, end: f?.end && q.end > f.end && !p.sequenced ? f.end : q.end || (q.start ? addDays(q.start, w.days - 1) : '') })) }]; changed = true; return id;
        };
        const rename = (id: string, name: string) => { if (activities.find((a) => a.id === id)?.name === name) return; activities = activities.map((a) => (a.id === id ? { ...a, name } : a)); changed = true; };
        const last = new Map<string, string>(), phaseOf = (mark: string) => p.controls.find((k) => k.id === mark)?.phase ?? '';
        // A copy whose milestone went, goes too, unless it was started.
        const kept = activities.filter((a) => !(a.auto?.startsWith(`${i.id}:`) && a.auto.split(':').length > 2 && !a.milestone && !started(a))); if (kept.length !== activities.length) { activities = kept; changed = true; }
        for (const w of workOf(i)) {
            const auto = `${i.id}:${w.key}`, plain = workName(w, i), is = (a: Activity) => a.auto === auto || !!a.auto?.startsWith(`${auto}:`), had = activities.find((a) => a.auto === auto);
            if (had && !had.milestone) { const m = place(w).find((x) => !activities.some((a) => is(a) && a.milestone === x)); if (m) { activities = activities.map((a) => (a.id === had.id ? mapTo(p, a, m) : a)); changed = true; } }
            // What exists stays where people put it. What is new goes to the milestones chosen for it, one in each phase.
            if (!had) place(w).forEach((m, n) => { const key = n ? `${auto}:${m}` : auto; if (activities.some((a) => a.auto === key)) return; last.set(phaseOf(m), put(key, plain, w, m, last.get(phaseOf(m)) ?? '')); });
            const l = activities.filter(is); for (const a of l) { const f = phaseOf(a.milestone); rename(a.id, l.length > 1 && f ? `${plain.slice(0, 90)}_${p.phases.find((x) => x.id === f)?.name ?? ''}`.slice(0, 120) : plain); if (f) last.set(f, a.id); }
        }
    }
    if (!changed) return p;
    if (activities.length > MAX.activities) throw new Error(`The plan would have ${activities.length} activities; it holds ${MAX.activities}. Remove activities you do not need first.`);
    return rollUp(scheduled({ ...p, activities: activities.map((a) => ({ ...a, after: a.after.filter((x) => activities.some((y) => y.id === x)) })) }));
}
/** What confirming adds, for the person who confirms. */
export const newWork = (p: Plan, i: PlanItem) => workToPlace(p, i).map((w) => { const at = phasesOf(p, i).length > 1 ? homesOf(p, i, w.key).map((m) => p.phases.find((f) => f.id === p.controls.find((k) => k.id === m)?.phase)?.name).filter(Boolean).join(', ') : ''; return `${workName(w, i)}${at ? `: ${at}` : ''}`; });
export { itemMoney };
