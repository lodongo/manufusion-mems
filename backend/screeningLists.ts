import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { getDoc, isObj, nowIso, str, writeDoc } from './core';
import { buildIndex, type Index, type ListData, type ListEntry } from '../src/shared/nameScreening';

// ---------------------------------------------------------------------------
// Published sanctions and exclusion lists, loaded once a day from the bodies that publish them and shared by every
// organization. They hold no customer data.
//
//   screening_lists/state               per source: version, number of names, when it was loaded, the last problem
//   screening_lists/{source}_{n}        the names of one source, packed
//
// A source that cannot be read keeps its last good copy, and its age is shown. A copy that suddenly shrinks by more than
// half is refused, because a broken download must never look like a clean result.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
export interface Source { key: string; name: string; publisher: string; page: string; credit: string; load: () => Promise<ListEntry[]> }
const STATE = 'screening_lists/state';
const PART = 700_000;
/** A list older than this is shown as out of date. */
export const STALE_DAYS = 3;

async function open(url: string): Promise<Response> {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(60_000), headers: { 'User-Agent': 'MEMS supplier screening' } });
    if (!res.ok || !res.body) throw new Error(`answered ${res.status}`);
    return res;
}
const clean = (v: string) => v.replace(/\s+/g, ' ').trim();
const xml = (v: string) => clean(v.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n))).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'));
const unique = (names: string[]) => Array.from(new Set(names.map(clean).filter((n) => n.length > 1))).slice(0, 60);

/** Reads comma-separated rows as they arrive, so a large list never has to fit in memory. */
export async function* csvRows(chunks: AsyncIterable<string>): AsyncGenerator<string[]> {
    let row: string[] = [], cell = '', quoted = false, after = false;
    for await (const chunk of chunks) for (const ch of chunk) {
        if (quoted) { if (ch === '"') { quoted = false; after = true; } else cell += ch; continue; }
        if (ch === '"') { if (after) cell += '"'; quoted = true; after = false; continue; }
        after = false;
        if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); yield row; row = []; cell = ''; } else if (ch !== '\r') cell += ch;
    }
    if (cell || row.length) { row.push(cell); yield row; }
}
async function* textOf(res: Response): AsyncGenerator<string> {
    const dec = new TextDecoder();
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) yield dec.decode(part, { stream: true });
}

export function readUn(text: string): ListEntry[] {
    const out: ListEntry[] = [];
    for (const [tag, kind] of [['INDIVIDUAL', 'P'], ['ENTITY', 'C']] as const) for (const m of text.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))) {
        const get = (k: string) => xml(m[1].match(new RegExp(`<${k}>([\\s\\S]*?)</${k}>`))?.[1] ?? '');
        const main = ['FIRST_NAME', 'SECOND_NAME', 'THIRD_NAME', 'FOURTH_NAME'].map(get).filter(Boolean).join(' ');
        const also = Array.from(m[1].matchAll(/<ALIAS_NAME>([\s\S]*?)<\/ALIAS_NAME>/g)).map((a) => xml(a[1]));
        const names = unique([main, ...also]);
        if (names.length) out.push([get('REFERENCE_NUMBER') || get('DATAID'), kind, names, clean(`${get('UN_LIST_TYPE')} ${get('LISTED_ON') ? `listed ${get('LISTED_ON')}` : ''}`)]);
    }
    return out;
}
async function ofac(): Promise<ListEntry[]> {
    const base = 'https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/', by = new Map<string, ListEntry>();
    const val = (v: string | undefined) => (clean(v ?? '') === '-0-' ? '' : clean(v ?? ''));
    for await (const r of csvRows(textOf(await open(`${base}SDN.CSV`)))) {
        const kind = val(r[2]).toLowerCase();
        if (r.length < 4 || !/^\d+$/.test(clean(r[0])) || !['', 'individual'].includes(kind)) continue;
        by.set(clean(r[0]), [clean(r[0]), kind ? 'P' : 'C', [val(r[1])], val(r[3]).slice(0, 80)]);
    }
    for await (const r of csvRows(textOf(await open(`${base}ALT.CSV`)))) if (val(r[3])) by.get(clean(r[0]))?.[2].push(val(r[3]));
    return Array.from(by.values()).map((e): ListEntry => [e[0], e[1], unique(e[2]), e[3]]);
}
export async function readUk(rows: AsyncIterable<string[]>): Promise<ListEntry[]> {
    const by = new Map<string, ListEntry>();
    let at: Record<string, number> | null = null;
    for await (const r of rows) {
        if (!at) { if (r.some((x) => clean(x) === 'Unique ID')) at = Object.fromEntries(r.map((x, i) => [clean(x), i])); continue; }
        const get = (k: string) => clean(r[at![k]] ?? ''), id = get('Unique ID'), type = Object.values(r).find((x) => ['Individual', 'Entity', 'Ship'].includes(clean(x)));
        if (!id || !type || clean(type) === 'Ship') continue;
        const name = [...[1, 2, 3, 4, 5].map((n) => get(`Name ${n}`)), get('Name 6')].filter(Boolean).join(' ');
        if (!name) continue;
        const e = by.get(id);
        if (e) e[2].push(name); else by.set(id, [id, clean(type) === 'Individual' ? 'P' : 'C', [name], get('Regime Name').slice(0, 80)]);
    }
    return Array.from(by.values()).map((e): ListEntry => [e[0], e[1], unique(e[2]), e[3]]);
}
export function readBanks(records: Obj[], today = nowIso().slice(0, 10)): ListEntry[] {
    const out: ListEntry[] = [];
    records.forEach((r, i) => {
        const to = str(r.To).trim(), end = /^\d{4}-\d{2}-\d{2}/.test(to) ? to.slice(0, 10) : Number.isFinite(Date.parse(to)) ? new Date(Date.parse(to)).toISOString().slice(0, 10) : '';
        if (end && end < today) return;
        const names = unique(str(r.Title).split(/\(?\b[af]\.?k\.?a\.?:?\s|[;|]/i).map((x) => x.replace(/^[\s(,]+|[\s),]+$/g, '')));
        if (names.length) out.push([String(r._id ?? i + 1), /individual/i.test(str(r.Entity)) ? 'P' : 'C', names, clean(`${str(r.Source).replace(/ cross debarment/i, '')}: ${str(r['Prohibited Practice'])}, ${end ? `until ${end}` : 'no end date'}`).slice(0, 120)]);
    });
    return out;
}
/** Reads the EU file one entry at a time as it arrives: it is over 30 MB. */
export async function readEu(chunks: AsyncIterable<string>): Promise<ListEntry[]> {
    const out: ListEntry[] = [], end = '</sanctionEntity>';
    let buf = '';
    const attr = (t: string, k: string) => xml(t.match(new RegExp(`\\b${k}="([^"]*)"`))?.[1] ?? '');
    for await (const c of chunks) {
        buf += c;
        for (let i = buf.indexOf(end); i >= 0; i = buf.indexOf(end)) {
            const from = buf.indexOf('<sanctionEntity '), e = from >= 0 && from < i ? buf.slice(from, i) : '';
            buf = buf.slice(i + end.length);
            if (!e) continue;
            const head = e.slice(0, e.indexOf('>') + 1), names = unique(Array.from(e.matchAll(/<nameAlias\b[^>]*>/g)).map((m) => attr(m[0], 'wholeName')));
            if (names.length) out.push([attr(head, 'euReferenceNumber') || attr(head, 'logicalId'), /<subjectType\b[^>]*code="person"/.test(e) ? 'P' : 'C', names, attr(e.match(/<regulation\b[^>]*>/)?.[0] ?? '', 'programme').slice(0, 80)]);
        }
    }
    return out;
}
/** The address comes from the EU open-data record each time, so a changed address is followed by itself. */
async function eu(): Promise<ListEntry[]> {
    const rec = o((await (await open('https://data.europa.eu/api/hub/search/datasets/consolidated-list-of-persons-groups-and-entities-subject-to-eu-financial-sanctions')).json() as Obj).result);
    const urls = (Array.isArray(rec.distributions) ? rec.distributions : []).flatMap((d) => { const u = o(d).download_url; return Array.isArray(u) ? u.map(str) : [str(u)]; });
    const url = urls.find((u) => u.startsWith('https://webgate.ec.europa.eu/') && u.includes('xmlFullSanctionsList_1_1'));
    if (!url) throw new Error('has no published address at the moment');
    return readEu(textOf(await open(url)));
}
export const SOURCES: Source[] = [
    { key: 'un', name: 'United Nations Security Council list', publisher: 'United Nations', page: 'https://main.un.org/securitycouncil/en/content/un-sc-consolidated-list', credit: '', load: async () => readUn(await (await open('https://scsanctions.un.org/resources/xml/en/consolidated.xml')).text()) },
    { key: 'ofac', name: 'OFAC specially designated nationals', publisher: 'US Department of the Treasury', page: 'https://sanctionslist.ofac.treas.gov/', credit: '', load: ofac },
    { key: 'eu', name: 'EU consolidated financial sanctions list', publisher: 'European Commission', page: 'https://data.europa.eu/data/datasets/consolidated-list-of-persons-groups-and-entities-subject-to-eu-financial-sanctions', credit: 'Source: European Commission, Financial Sanctions Files.', load: eu },
    { key: 'uk', name: 'UK sanctions list', publisher: 'UK Foreign, Commonwealth and Development Office', page: 'https://www.gov.uk/government/publications/the-uk-sanctions-list', credit: 'Contains public sector information licensed under the Open Government Licence v3.0.', load: async () => readUk(csvRows(textOf(await open('https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv')))) },
    { key: 'banks', name: 'Development bank exclusions', publisher: 'World Bank, ADB, AfDB, EBRD and IDB, through IDB Open Data', page: 'https://data.iadb.org/dataset/dataset-of-sanctioned-firms-and-individuals', credit: 'Source: Inter-American Development Bank, Open Data LAC, licensed under CC BY 4.0. MEMS keeps only the names in force.', load: async () => {
        const j = await (await open('https://data.iadb.org/api/action/datastore_search?resource_id=cd0bd9ac-18c6-44bc-8592-9be468c2efd9&limit=5000')).json() as Obj, res = o(j.result), rows = Array.isArray(res.records) ? (res.records as unknown[]).filter(isObj) : [];
        if (Number(res.total) > rows.length) throw new Error('was not returned complete');
        return readBanks(rows);
    } },
];

export interface SourceState { key: string; name: string; publisher: string; page: string; credit: string; count: number; loadedAt: string; version: string; error: string; stale: boolean }
export async function listState(): Promise<{ version: string; sources: SourceState[]; missing: string[] }> {
    const d = (await getDoc(STATE))?.data ?? {}, limit = Date.now() - STALE_DAYS * 86_400_000;
    const sources = SOURCES.map((s) => { const x = o(d[s.key]); return { key: s.key, name: s.name, publisher: s.publisher, page: s.page, credit: s.credit, count: Number(x.count) || 0, loadedAt: str(x.loadedAt), version: str(x.version), error: str(x.error), stale: !(Date.parse(str(x.loadedAt)) > limit) }; });
    return { version: sources.map((s) => s.version).join('.'), sources, missing: sources.filter((s) => !s.version).map((s) => s.name) };
}
/** Loads one source when its copy is a day old. `force` reloads it now. */
export async function refreshList(key: string, force = false): Promise<'fresh' | 'loaded' | 'failed'> {
    const src = SOURCES.find((s) => s.key === key)!, before = o((await getDoc(STATE))?.data[key]);
    const age = Date.now() - (Date.parse(str(before.loadedAt)) || 0), tried = Date.now() - (Date.parse(str(before.triedAt)) || 0);
    if (!force && (age < 20 * 3_600_000 || tried < 3_600_000)) return 'fresh';
    let next: Obj;
    try {
        const entries = await src.load(), had = Number(before.count) || 0;
        if (entries.length < 50 || (had && entries.length < had / 2)) throw new Error(`came back with only ${entries.length} names`);
        const plain = JSON.stringify(entries), version = createHash('sha256').update(plain).digest('hex').slice(0, 12);
        const packed = gzipSync(plain, { level: 9 }).toString('base64'), parts = Math.ceil(packed.length / PART);
        // The new copy is written beside the one in use, and only then pointed at.
        const slot = version === str(before.version) ? str(before.slot) : str(before.slot) === 'a' ? 'b' : 'a';
        if (version !== str(before.version)) for (let i = 0; i < parts; i++) await writeDoc(`screening_lists/${key}_${slot}${i}`, { data: packed.slice(i * PART, (i + 1) * PART) });
        next = { version, slot, parts: version === str(before.version) ? before.parts : parts, count: entries.length, loadedAt: nowIso(), triedAt: nowIso(), error: '' };
    } catch (e) { next = { ...before, triedAt: nowIso(), error: `The list ${e instanceof Error ? e.message : 'could not be read'}`.slice(0, 200) }; }
    await writeDoc(STATE, { ...((await getDoc(STATE))?.data ?? {}), [key]: next });
    return next.error ? 'failed' : 'loaded';
}

let held: { version: string; index: Index } | null = null;
/** The names of every loaded list, ready to compare. Kept in memory until a list changes. */
export async function screeningIndex(version: string): Promise<Index> {
    if (held?.version === version) return held.index;
    const state = (await getDoc(STATE))?.data ?? {}, lists: ListData[] = [];
    for (const s of SOURCES) {
        const x = o(state[s.key]);
        if (!str(x.version)) continue;
        const parts = await Promise.all(Array.from({ length: Number(x.parts) || 0 }, (_v, i) => getDoc(`screening_lists/${s.key}_${str(x.slot)}${i}`)));
        const plain = gunzipSync(Buffer.from(parts.map((p) => str(p?.data.data)).join(''), 'base64')).toString('utf8');
        if (createHash('sha256').update(plain).digest('hex').slice(0, 12) !== str(x.version)) throw new Error(`The copy of the ${s.name} is not complete.`);
        lists.push({ source: s.key, entries: JSON.parse(plain) as ListEntry[] });
    }
    const index = buildIndex(lists);
    held = { version, index };
    return index;
}
