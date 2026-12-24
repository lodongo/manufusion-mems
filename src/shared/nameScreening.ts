// Comparing supplier and owner names with published sanctions and exclusion lists. Pure rules, shared with the tests.
// A name is compared word by word: rare words count more than common ones, small spelling differences still match, and
// word order does not matter. The result is only ever a possible match; a person decides whether it is the same party.

export type PartyKind = 'person' | 'company';
/** [reference on the list, kind, names and aliases, short note] */
export type ListEntry = [string, 'P' | 'C', string[], string];
export interface ListData { source: string; entries: ListEntry[] }
export interface Subject { name: string; kind: PartyKind; role: string }
export interface Hit { key: string; source: string; ref: string; kind: PartyKind; listed: string; note: string; subject: string; role: string; score: number }

export const POSSIBLE = 0.86;
/** At or above this a match is so close that two people must agree before it is set aside. */
export const VERY_CLOSE = 0.96;
const FORMS = new Set('LTD LIMITED CO COMPANY CORP CORPORATION INC INCORPORATED LLC LLP LP PLC PTY PTE PVT PRIVATE GMBH AG KG SA SARL SAS SPA SRL BV NV OY AB AS JSC OJSC CJSC OOO PJSC FZE FZCO FZC DMCC WLL EST THE AND OF FOR DE DU LA LE EL ET MR MRS MS DR ENG'.split(' '));
const cache = new Map<string, string[]>();

export function words(name: string): string[] {
    const hit = cache.get(name);
    if (hit) return hit;
    const flat = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[ƏØÆŒĐŁß]/g, (c) => ({ 'Ə': 'A', 'Ø': 'O', 'Æ': 'AE', 'Œ': 'OE', 'Đ': 'D', 'Ł': 'L', 'ß': 'SS' })[c] ?? c).replace(/['’`.]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
    const all = flat.split(' ').filter(Boolean), kept = all.filter((w) => !FORMS.has(w) && w.length > 1);
    const out = Array.from(new Set(kept.length ? kept : all));
    if (cache.size > 5000) cache.clear();
    cache.set(name, out);
    return out;
}
/** True when a name has letters these lists do not use, so it cannot be compared as it is. */
export const needsLatin = (name: string) => /\p{L}/u.test(name) && !/[A-Za-z]{2}/.test(name.normalize('NFKD'));

/** Jaro-Winkler likeness of two words, 0 to 1. */
export function alike(a: string, b: string): number {
    if (a === b) return 1;
    const reach = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1), used = new Array<boolean>(b.length).fill(false), got: string[] = [];
    for (let i = 0; i < a.length; i++) for (let j = Math.max(0, i - reach); j < Math.min(b.length, i + reach + 1); j++) if (!used[j] && a[i] === b[j]) { used[j] = true; got.push(a[i]); break; }
    if (!got.length) return 0;
    const other = Array.from(b).filter((_c, j) => used[j]), swaps = got.filter((c, i) => c !== other[i]).length / 2, m = got.length;
    const jaro = (m / a.length + m / b.length + (m - swaps) / m) / 3;
    let head = 0; while (head < 4 && a[head] && a[head] === b[head]) head++;
    return jaro + head * 0.1 * (1 - jaro);
}

interface Name { list: number; entry: number; words: string[]; text: string; weight: number }
export interface Index { lists: ListData[]; names: Name[]; posts: Map<string, number[]>; byHead: Map<string, string[]>; joined: Map<string, number[]> }
export function buildIndex(lists: ListData[]): Index {
    const names: Name[] = [], posts = new Map<string, number[]>(), joined = new Map<string, number[]>(), byHead = new Map<string, string[]>();
    lists.forEach((l, list) => l.entries.forEach((e, entry) => {
        for (const text of e[2]) {
            const w = words(text);
            if (!w.length) continue;
            const n = names.push({ list, entry, words: w, text, weight: 0 }) - 1;
            for (const x of w) { const p = posts.get(x); if (p) p.push(n); else posts.set(x, [n]); }
            const j = w.join(''), q = joined.get(j); if (q) q.push(n); else joined.set(j, [n]);
        }
    }));
    for (const w of posts.keys()) { const p = byHead.get(w[0]); if (p) p.push(w); else byHead.set(w[0], [w]); }
    const ix = { lists, names, posts, byHead, joined };
    for (const n of names) n.weight = n.words.reduce((s, w) => s + weigh(ix, w), 0);
    return ix;
}
const weigh = (ix: Index, w: string) => Math.log(1 + (ix.names.length + 1) / ((ix.posts.get(w)?.length ?? 0) + 1));

export function screen(ix: Index, subjects: Subject[], floor = POSSIBLE): Hit[] {
    const best = new Map<string, Hit>();
    for (const s of subjects) {
        const mine = words(s.name);
        if (!mine.length) continue;
        const total = mine.reduce((sum, w) => sum + weigh(ix, w), 0), found = new Map<number, { m: number; n: number; low: number }>();
        for (const w of mine) {
            const ww = weigh(ix, w), seen = new Map<number, [number, number]>();
            for (const v of ix.byHead.get(w[0]) ?? []) {
                if (v !== w && (w.length < 4 || v.length < 4 || Math.abs(v.length - w.length) > 2 || /\d/.test(w))) continue;
                const like = alike(w, v);
                if (like < 0.92) continue;
                const gain = like * (ww + weigh(ix, v)) / 2;
                for (const n of ix.posts.get(v)!) if (gain > (seen.get(n)?.[0] ?? 0)) seen.set(n, [gain, like]);
            }
            for (const [n, [gain, like]] of seen) { const f = found.get(n) ?? { m: 0, n: 0, low: 1 }; found.set(n, { m: f.m + gain, n: f.n + 1, low: Math.min(f.low, like) }); }
        }
        const consider = (n: number, score: number) => {
            const nm = ix.names[n], list = ix.lists[nm.list], e = list.entries[nm.entry], kind: PartyKind = e[1] === 'P' ? 'person' : 'company';
            // A company and a person sharing a name is only worth asking about when the whole name is the same.
            if (score < (kind === s.kind ? floor : VERY_CLOSE)) return;
            const key = `${list.source}|${e[0]}`, prev = best.get(key);
            if (!prev || score > prev.score) best.set(key, { key, source: list.source, ref: e[0], kind, listed: nm.text, note: e[3], subject: s.name, role: s.role, score: Math.round(score * 1000) / 1000 });
        };
        for (const [n, f] of found) {
            const nm = ix.names[n], many = Math.min(mine.length, nm.words.length) >= 2;
            let score = (2 * f.m) / (total + nm.weight);
            // Every word of the shorter name is in the longer one, such as a name given with and without a middle name.
            if (many && f.low >= 0.95 && f.n >= Math.min(mine.length, nm.words.length) && (s.kind === 'person' || f.m >= 0.72 * Math.max(total, nm.weight))) score = Math.max(score, 0.88);
            if (score >= floor) consider(n, Math.min(1, score));
        }
        for (const n of ix.joined.get(mine.join('')) ?? []) consider(n, 1);
    }
    return Array.from(best.values()).sort((a, b) => b.score - a.score).slice(0, 40);
}
