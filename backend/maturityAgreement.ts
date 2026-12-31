// A maturity KPI counts in the performance review only after the person confirmed it, or after the manager decided on an
// objection. When the target of a KPI changes, the person is asked again.
//   maturity_kpi_agreements/{uid}   status open | objected | done, with one entry for each KPI
import { commitChecked, getDoc, isObj, listDocs, nowIso, str } from './core';
import { kpiLibrary } from './hrRoleLibrary';
import { maturityCoordinators } from './maturityAccess';
import { kpiView, type KpiView } from '../src/shared/roleCascade';

export type AgreementState = 'open' | 'confirmed' | 'objected' | 'kept' | 'taken_out';
export const AGREEMENT: Record<AgreementState, string> = { open: 'Waits for the person', confirmed: 'Confirmed', objected: 'Objection waits for the manager', kept: 'Counts, decided by the manager', taken_out: 'Does not count, decided by the manager' };
export interface Agreement { state: AgreementState; terms: string; note?: string; at?: string; by?: string; decidedBy?: string; decidedAt?: string; reason?: string }
type Row = Record<string, any>;
const obj = (v: unknown): Row => (isObj(v) ? (v as Row) : {});
export const agreementPath = (org: string, uid: string) => `organizations/${org}/maturity_kpi_agreements/${uid}`;
/** What was agreed on. Another target, limit or direction is another agreement. */
export const termsOf = (k: Pick<KpiView, 'dir' | 'target' | 'amber' | 'unit'>) => [k.dir, k.target, k.amber, k.unit].join('|');
export const agreementOf = (items: unknown, k: KpiView): Agreement => { const a = obj(obj(items)[k.code]); return a.terms === termsOf(k) && a.state ? (a as Agreement) : { state: 'open', terms: termsOf(k) }; };
export const counts = (a: Agreement) => a.state === 'confirmed' || a.state === 'kept';
export const overall = (items: Record<string, Agreement>) => { const l = Object.values(items); return l.some((a) => a.state === 'open') ? 'open' : l.some((a) => a.state === 'objected') ? 'objected' : 'done'; };
export async function itemsFor(org: string, uid: string, codes: string[]): Promise<Record<string, Agreement>> { const [lib, d] = await Promise.all([kpiLibrary(), getDoc(agreementPath(org, uid))]); return Object.fromEntries(codes.flatMap((code) => { const k = kpiView(lib, code); return k ? [[k.code, agreementOf(d?.data.items, k)]] : []; })); }

const ROLE: Record<string, string> = { coordinator: 'coordinator', site: 'site', sponsor: 'sponsor', champion: 'champion', assessee: 'owner', team: 'team', assessor: 'assessor', moderator: 'moderator', assurer: 'assurer' };
/** Asks each person who holds a maturity role for the KPIs of that role. Nothing is written when nothing changed. */
export async function askForAgreement(org: string, only?: string[]): Promise<number> {
    const { KPIS_OF } = await import('./maturityPersonal'), [people, who, docs, lib] = await Promise.all([listDocs(`organizations/${org}/maturity_people`), maturityCoordinators(org), listDocs(`organizations/${org}/maturity_kpi_agreements`), kpiLibrary()]), by = new Map(docs.map((d) => [d.id, d])), roles = new Map<string, Set<string>>(); let written = 0;
    const add = (uid: string, role: string | undefined) => { if (role && (!only || only.includes(uid))) roles.set(uid, (roles.get(uid) ?? new Set<string>()).add(role)); };
    for (const p of people) for (const g of Array.isArray(p.data.grants) ? p.data.grants : []) if (!str(obj(g).startsOn)) add(p.id, ROLE[str(obj(g).role)]); for (const uid of who.all) add(uid, 'coordinator');
    for (const uid of new Set([...roles.keys(), ...docs.map((d) => d.id).filter((id) => !only || only.includes(id))])) {
        const old = by.get(uid), codes = [...new Set([...(roles.get(uid) ?? [])].flatMap((r) => KPIS_OF[r as keyof typeof KPIS_OF] ?? []))].sort(), items = Object.fromEntries(codes.flatMap((code) => { const k = kpiView(lib, code); return k ? [[k.code, agreementOf(old?.data.items, k)]] : []; })), keys = Object.keys(items).sort(), state = overall(items);
        if (!old && !keys.length) continue; if (old && old.data.status === state && JSON.stringify(Object.keys(obj(old.data.items)).sort()) === JSON.stringify(keys) && keys.every((k) => obj(obj(old.data.items)[k]).terms === items[k]?.terms)) continue;
        // An answer that no longer applies stays readable: it moves to the earlier ones.
        const gone = Object.entries(obj(old?.data.items)).filter(([k, a]) => obj(a).state !== 'open' && items[k]?.state !== obj(a).state).map(([code, a]) => ({ code, ...obj(a) }));
        if (await commitChecked([{ path: agreementPath(org, uid), data: { uid, status: state, items: items as unknown as Row, earlier: [...(Array.isArray(old?.data.earlier) ? old!.data.earlier : []), ...gone].slice(-40), askedAt: state === 'open' && old?.data.status !== 'open' ? nowIso() : str(old?.data.askedAt) || nowIso(), updatedAt: nowIso() } as never, precondition: old ? { updateTime: old.updateTime! } : { exists: false } }])) written++;
    }
    return written;
}
