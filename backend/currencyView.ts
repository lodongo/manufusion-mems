import { HttpError, getDoc, isObj, listDocs, orderDesc, runQuery, str } from './core';
import { orgRoute, type OrgContext } from './guards';

// ---------------------------------------------------------------------------
// One currency for every analysis. A person picks the currency once; every dashboard then shows the same currency, at
// the rate of the day each record was made or at today's rate for all of them. An amount without a rate is never counted
// as if it were in the chosen currency: it is left out and the screen says how many were left out.
// Books are never touched: journals keep their own currency and the rate they were posted at.
// ---------------------------------------------------------------------------

export type RateBasis = 'record' | 'today';
type Rates = Record<string, number>;
interface Book { today: Rates; asOf: string; days: Array<{ day: string; rates: Rates }>; names: Array<{ code: string; name: string }> }
let kept: { at: number; book: Book } | null = null;

export function ratesFrom(items: unknown): Rates {
    const out: Rates = {};
    for (const x of Array.isArray(items) ? items.filter(isObj) : []) if (Number(x.unitsPerUsd) > 0) out[str(x.code)] = Number(x.unitsPerUsd);
    return out;
}
async function book(): Promise<Book> {
    if (kept && Date.now() - kept.at < 10 * 60_000) return kept.book;
    const [now, shots] = await Promise.all([getDoc('reference/currencies'), runQuery({ from: [{ collectionId: 'fx_snapshots' }], orderBy: orderDesc('capturedAt'), limit: 800 })]);
    const byDay = new Map<string, Rates>();
    // The first snapshot of a day stands for the day.
    for (const s of shots) byDay.set((str(s.data.observedAt) || str(s.data.capturedAt)).slice(0, 10), Object.fromEntries(Object.entries(isObj(s.data.rates) ? s.data.rates : {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)])));
    const items = Array.isArray(now?.data.items) ? now!.data.items.filter(isObj) : [];
    const b: Book = { today: ratesFrom(items), asOf: str(now?.data.ratesUpdatedAt), days: Array.from(byDay, ([day, rates]) => ({ day, rates })).filter((x) => x.day).sort((a, c) => a.day.localeCompare(c.day)), names: items.filter((x) => Number(x.unitsPerUsd) > 0).map((x) => ({ code: str(x.code), name: str(x.name) })) };
    kept = { at: Date.now(), book: b };
    return b;
}
export const forgetRates = () => { kept = null; };

const cross = (r: Rates, from: string, to: string) => (r[from] > 0 && r[to] > 0 ? r[to] / r[from] : 0);
/** The rate of the last known day up to the date; a record older than the first known day takes the first known rate. */
export function rateOn(b: Pick<Book, 'today' | 'days'>, from: string, to: string, date: string): { rate: number; exact: boolean } {
    if (from === to) return { rate: 1, exact: true };
    const day = date.slice(0, 10);
    let lo = 0, hi = b.days.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (b.days[m].day <= day) lo = m + 1; else hi = m; }
    for (let i = lo - 1; i >= 0 && i > lo - 11; i--) { const r = cross(b.days[i].rates, from, to); if (r) return { rate: r, exact: true }; }
    for (let i = Math.max(lo, 0); i < b.days.length && i < lo + 10; i++) { const r = cross(b.days[i].rates, from, to); if (r) return { rate: r, exact: false }; }
    return { rate: cross(b.today, from, to), exact: false };
}

export interface View { currency: string; basis: RateBasis; asOf: string; missing: number; approximate: number; options: Array<{ code: string; name: string }> }
export interface Lens { currency: string; to: (amount: number, from: string, date?: string) => number; view: () => View }
/** Reads the choice sent by the screen; without one, the organization's own currency. */
export async function lensOf(ctx: Pick<OrgContext, 'body' | 'org'>, fallback = str(ctx.org.data.currencyCode)): Promise<Lens> {
    const b = await book(), asked = str(ctx.body.viewCurrency).toUpperCase(), currency = asked || fallback, basis: RateBasis = ctx.body.rateBasis === 'today' ? 'today' : 'record';
    if (asked && !(b.today[asked] > 0) && asked !== fallback) throw new HttpError(400, `There is no exchange rate for ${asked}.`);
    let missing = 0, approximate = 0;
    return {
        currency,
        to(amount, from, date = '') {
            if (!amount || !from || from === currency) return Number(amount) || 0;
            const r = basis === 'today' || !date ? { rate: cross(b.today, from, currency), exact: true } : rateOn(b, from, currency, date);
            if (!(r.rate > 0)) { missing++; return 0; }
            if (!r.exact) approximate++;
            return amount * r.rate;
        },
        view: () => ({ currency, basis, asOf: b.asOf, missing, approximate, options: b.names }),
    };
}

/** The currencies an organization works with, each with what one unit is worth today in `to`. */
export async function currenciesFor(orgId: string, own: string, to: string): Promise<Array<{ code: string; name: string; rate: number }>> {
    const b = await book(), used = new Set<string>([own, to, 'USD', 'EUR']);
    for (const n of await listDocs(`organizations/${orgId}/structure`)) { const c = str((isObj(n.data.attributes) ? n.data.attributes : {}).currencyCode); if (c) used.add(c); }
    return b.names.filter((x) => used.has(x.code)).map((x) => ({ ...x, rate: cross(b.today, x.code, to) })).filter((x) => x.rate > 0);
}
export const currencyViewRoutes = {
    'POST /api/org/currency/options': [
        orgRoute('org.currency.options', 'ADM.records.search', async (ctx) => {
            const b = await book(), own = str(ctx.org.data.currencyCode), used = new Set<string>([own, 'USD', 'EUR']);
            for (const n of await listDocs(`organizations/${ctx.orgId}/structure`)) { const c = str((isObj(n.data.attributes) ? n.data.attributes : {}).currencyCode); if (c) used.add(c); }
            return { own, asOf: b.asOf, days: b.days.length, near: b.names.filter((x) => used.has(x.code)), options: b.names, rates: b.today };
        }),
    ],
};
