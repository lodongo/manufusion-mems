import { attrsOf, BUY_STEPS, FOLLOW, type BuyStep, type Lists } from './projectItems';
import { costByWbs, scopePurchases, type Activity, type Control, type Plan, type PlanItem } from './projectPlan';
import { kindsOf } from './scopeControl';

// What MEMS follows by itself. A milestone or an activity with a source below takes its progress from the records behind it, such as
// the order, the receipt or the days on site. Nobody can type over it: when the record changes, the plan changes with it.

/** The part of the work that a source stands for, in plain words. */
export const TRACK = FOLLOW;
export type TrackKey = keyof typeof FOLLOW;
export type FactKey = BuyStep | 'spec' | 'inspected' | 'assets' | 'capital' | SourceKey;
/** Read from the request for proposal of a scope and what followed it. */
export const SOURCING = ['visit', 'scored', 'nego', 'aligned', 'adv_sec', 'adv_paid', 'kickoff', 'insured', 'inducted', 'onboard'] as const;
export type SourceKey = (typeof SOURCING)[number];
/** Entered by people: the site log and documents, which a second person confirms, and `doc`, which one approval closes. */
export type ProofKey = 'site' | 'doc' | 'paper';
export const isProof = (key: string): key is ProofKey => key === 'site' || key === 'doc' || key === 'paper';
/** Nobody is asked for what a supplier has to give before that supplier is there. */
export const WAITS = { offers: 'Opens when the offers are in', accepted: 'Opens when the supplier accepts the order', onboard: 'Opens when the supplier is onboarded' } as const;
export type WaitKey = keyof typeof WAITS;
/** The steps shown when an order is opened, first to last. */
export const TRAIL: FactKey[] = ['need', 'need_ok', 'rfp', 'visit', 'offers', 'scored', 'nego', 'award', 'aligned', 'po', 'po_ok', 'sent', 'accepted', 'adv_sec', 'adv_paid', 'onboard', 'delivered', 'inspected', 'invoiced', 'invoice_ok', 'paid'];
export interface Fact { pct: number; at: string }
export interface Cover { item: string; line: string; kind: string; qty: number }
/** A purchase with what its own records say. */
export interface Followed { milestone?: string; split?: Array<{ milestone: string }>; id: string; phase: string; items: string[]; cover: Cover[]; facts: Partial<Record<FactKey, Fact>>; amount: number }
/** What is known without a purchase. `scopes` is by scope; a key that is missing has no source, so people record it. */
export interface Known { project: Partial<Record<TrackKey, Fact>>; scopes: Record<string, Partial<Record<TrackKey, Fact>>>; /** Site logs and documents, by milestone or activity. */ proof?: Record<string, Fact> }
export interface Standing { key: TrackKey | 'work'; pct: number; at: string; /** Purchases it was read from. */ buys: string[]; /** Rests on what people entered, so its money waits for the project manager. */ human?: true; /** Not asked for yet. */ wait?: WaitKey; /** What a document also has to say. */ need?: string[] }

/** The automatic work of a confirmed scope that a record follows. */
const WORK: Record<string, TrackKey> = { need: 'need', pr: 'need_ok', po: 'po', align: 'scope_ok', start: 'onsite', deliver: 'inspected', receive: 'inspected', service: 'delivered', labor: 'hours', spend: 'hours', accept: 'delivered', record: 'assets', sheets: 'sheets', pay: 'paid', install: 'site', issue: 'site', test: 'site', train: 'paper', balance: 'doc', close: 'doc' };
const KIND_OF_WORK: Record<string, string> = { deliver: 'asset', receive: 'material', service: 'service', accept: 'service', record: 'asset' };
const BUYS = new Set<string>([...Object.keys(BUY_STEPS), 'spec', 'inspected', 'assets', 'capital', ...SOURCING]);
const r1 = (n: number) => Math.round(n * 10) / 10;

/** One step of one scope, over all it buys. A line nobody asked for yet counts as nothing, and so does a scope without lines. */
export function buyFact(i: PlanItem, key: FactKey, buys: Followed[], kind = '', phase = ''): Standing {
    const priced = scopePurchases(i), all = priced.length ? priced : [{ line: '', kind: '', qty: 0, budget: 1 }], lines = kind && all.some((l) => l.kind === kind) ? all.filter((l) => l.kind === kind) : all, own = buys.filter((b) => b.items.includes(i.id) && (!phase || !b.phase || b.phase === phase));
    let weight = 0, sum = 0, at = ''; const used = new Set<string>();
    for (const l of lines) {
        const w = Math.max(l.budget, 0.01); weight += w; let qty = 0, got = 0, all100 = true;
        for (const b of own) { const c = b.cover.filter((x) => x.item === i.id && (!priced.length || (x.line ? x.line === l.line : !x.kind || x.kind === l.kind))); if (!c.length) continue; const q = c.reduce((s, x) => s + x.qty, 0) || 1, /** A purchase without a scope proposal has no such step: it counts once the supplier accepted the order. */ f = b.facts[key] ?? ((SOURCING as readonly string[]).includes(key) ? b.facts.accepted : undefined); used.add(b.id); qty += q; got += q * (f?.pct ?? 0); if ((f?.pct ?? 0) < 100) all100 = false; else if (f && f.at > at) at = f.at; }
        if (!qty) continue; const need = phase ? qty : Math.max(l.qty || 0, 0); sum += w * (need > qty + 0.0005 ? got / need : all100 ? 100 : Math.min(99, got / qty));
    }
    const pct = sum / weight >= 99.999 ? 100 : Math.min(99, r1(sum / weight)); return { key, pct, at: pct >= 100 ? at : '', buys: [...used] };
}
/** A supplier of this scope has come this far. Purchases without a scope proposal count once the order is accepted. */
const reached = (i: PlanItem, key: WaitKey, buys: Followed[]) => buys.some((b) => b.items.includes(i.id) && (b.facts[key] ?? (key === 'onboard' ? b.facts.accepted : undefined) ?? { pct: 0 }).pct >= 100);
type TrackLists = Pick<Lists, 'controls' | 'activities'>;
const keyOf = (l: Lists['controls'], code: string): TrackKey | '' => { if (!code) return ''; const a = attrsOf(l, code), k = a.track || a.step || ''; return k in TRACK ? (k as TrackKey) : ''; };
export const markKey = (lists: TrackLists, k: Control) => (k.scope && !k.check ? keyOf(lists.controls, k.code) : '');
export const workKey = (lists: TrackLists, a: Activity) => WORK[a.auto?.split(':')[1] ?? ''] ?? keyOf(lists.activities, a.code);

/** Where every followed milestone and activity stands now, by its number. What is not in here is recorded by people. */
export function standings(p: Plan, lists: TrackLists, list: Followed[], known: Known): Record<string, Standing> {
    // A purchase that does not name its scope belongs to the scope whose milestone pays for it.
    const buys = list.map((b): Followed => { if (b.items.length && b.cover.length) return b; const items = b.items.length ? b.items : [...new Set((b.split?.length ? b.split : [{ milestone: b.milestone ?? '' }]).flatMap((q) => { const c = costByWbs(p, q.milestone), k = c && p.controls.find((x) => x.id === c.mark); return k?.scope ? [k.scope] : []; }))]; return { ...b, items, cover: items.map((item) => ({ item, line: '', kind: '', qty: 1e9 })) }; });
    const out: Record<string, Standing> = {}, memo = new Map<string, Standing | null>(), scope = new Map(p.items.map((i) => [i.id, i])), own = new Map<string, Activity[]>(); for (const a of p.activities) own.set(a.milestone, [...(own.get(a.milestone) ?? []), a]);
    const proof = (id: string, key: ProofKey, had: number): Standing => { const f = known.proof?.[id]; return { key, pct: f ? f.pct : had, at: f?.at ?? '', buys: [], human: true }; }, gone = (a: Activity) => a.parts[0]?.progress ?? 0;
    const asks = (s: Standing | null, i: PlanItem | undefined, l: Lists['controls'], code: string, by: string): Standing | null => {
        if (!s || (s.key !== 'doc' && s.key !== 'paper') || s.pct > 0) return s; const at = code ? attrsOf(l, code) : {}, wait = (at.wait || by) as WaitKey, need = (at.need ?? '').split(',').filter(Boolean);
        return { ...s, ...(need.length ? { need } : {}), ...(wait in WAITS && i && scopePurchases(i).length && !reached(i, wait, buys) ? { wait } : {}) };
    };
    const read = (key: TrackKey, i: PlanItem | undefined, kind: string, phase: string, id: string, had: number): Standing | null => {
        if (isProof(key)) return i?.off ? null : proof(id, key, had); if (key === 'along') return null;
        // Without a single open point on record, the signed list is the proof.
        if (key === 'punch' && !known.project.punch) return i?.off ? null : proof(id, 'doc', had);
        if (!BUYS.has(key)) { const f = (i && known.scopes[i.id]?.[key]) ?? known.project[key]; return f ? { key, pct: f.pct, at: f.at, buys: [] } : null; }
        if (!i || i.off) return null; const part = i.buy === 'each' && (i.phases?.length ?? 0) > 1 ? phase : '', m = `${i.id}|${key}|${kind}|${part}`; if (!memo.has(m)) memo.set(m, buyFact(i, key as FactKey, buys, kind && (kindsOf(i) as string[]).includes(kind) ? kind : '', part)); return memo.get(m)!;
    };
    for (const k of p.controls) {
        const i = k.scope ? scope.get(k.scope) : undefined, key = markKey(lists, k), from = k.code ? attrsOf(lists.controls, k.code).wait ?? '' : '', mine = asks(key ? read(key, i, '', k.phase, k.id, k.done ? 100 : 0) : null, i, lists.controls, k.code, ''), l = own.get(k.id) ?? []; if (mine) out[k.id] = mine;
        for (const a of l) { const w = a.auto?.split(':')[1] ?? '', at = workKey(lists, a), done = mine && mine.pct >= 100 && !known.proof?.[a.id] ? mine : null, s = (at && at !== 'along' && (isProof(at) && done ? done : read(at, i, KIND_OF_WORK[w] ?? '', k.phase, a.id, gone(a)))) || (mine && at !== 'along' ? (isProof(mine.key) && !known.proof?.[k.id] && !k.done ? { ...mine, pct: gone(a) } : mine) : null), x = asks(s, i, lists.activities, a.code, from || (w === 'train' || w === 'close' ? 'onboard' : '')); if (x) out[a.id] = x; }
    }
    // Work that runs beside the others, such as the daily briefing, is as far as the site work of its scope.
    const beside = (a: Activity) => workKey(lists, a) === 'along', field = new Map<string, Standing>();
    for (const i of p.items) if (!i.off) { const l = p.controls.filter((k) => k.scope === i.id).flatMap((k) => own.get(k.id) ?? []).filter((a) => !beside(a) && out[a.id]), site = l.filter((a) => out[a.id].key === 'site'), base = site.length ? site : l; if (!base.length) continue; const all = base.every((a) => out[a.id].pct >= 100), d = base.reduce((s, a) => s + (a.days || 1), 0); field.set(i.id, { key: 'along', pct: all ? 100 : Math.min(99, r1(base.reduce((s, a) => s + (a.days || 1) * out[a.id].pct, 0) / d)), at: all ? base.map((a) => out[a.id].at).sort().pop() ?? '' : '', buys: [], human: true }); }
    for (const k of p.controls) {
        const mine = out[k.id], l = own.get(k.id) ?? []; for (const a of l) if (beside(a)) { const s = mine ?? field.get(k.scope ?? ''); if (s) out[a.id] = s; }
        // A milestone whose work is all followed is reached when that work is done.
        if (!mine && k.scope && !k.check && l.length && l.every((a) => out[a.id])) { const days = l.reduce((s, a) => s + (a.days || 1), 0), done = l.every((a) => out[a.id].pct >= 100); out[k.id] = { key: 'work', pct: done ? 100 : Math.min(99, r1(l.reduce((s, a) => s + (a.days || 1) * out[a.id].pct, 0) / days)), at: done ? l.map((a) => out[a.id].at).sort().pop() ?? '' : '', buys: [...new Set(l.flatMap((a) => out[a.id].buys))], ...(l.some((a) => out[a.id].human) ? { human: true as const } : {}) }; }
    }
    return out;
}
export const BY = 'mems';
/** The plan in force with what the records say. Closed phases stay, and so does a milestone that a person accepted before. */
export function followed(p: Plan, at: Record<string, Standing>, now: string): { plan: Plan; changes: string[] } {
    const changes: string[] = [], shut = new Set(p.phases.filter((f) => f.status === 'closed').map((f) => f.id)), name = (k: Control) => `${k.name}${k.scope ? ` of ${p.items.find((i) => i.id === k.scope)?.name ?? 'its scope'}` : ''}`;
    const activities = p.activities.map((a) => { const s = at[a.id]; if (!s) return a; const v = s.pct >= 100 ? 100 : Math.min(99, Math.floor(s.pct)); if (!a.parts.some((q) => !shut.has(q.phase) && q.progress !== v)) return a; changes.push(`${a.name}: ${v}%`); return { ...a, parts: a.parts.map((q) => (shut.has(q.phase) ? q : { ...q, progress: v })) }; });
    const controls = p.controls.map((k) => {
        const s = at[k.id]; if (!s || !k.scope || shut.has(k.phase)) return k;
        if (s.pct >= 100 && !k.done) { changes.push(`${name(k)}: reached`); return { ...k, sent: null, done: { ...(s.human && (p.costs.find((c) => c.mark === k.id)?.total ?? 0) > 0 ? { hold: true as const } : {}), at: s.at || now, by: BY, byName: 'MEMS', note: `From the records: ${s.key === 'work' ? 'all its activities are done' : TRACK[s.key].toLowerCase()}` } }; }
        if (s.pct < 100 && k.done?.by === BY) { changes.push(`${name(k)}: open again, ${s.pct}%`); return { ...k, done: null, sent: null }; }
        return k;
    });
    return changes.length ? { plan: { ...p, activities, controls }, changes } : { plan: p, changes };
}
