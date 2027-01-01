/** In-memory Firestore REST adapter. Only installed by the test subprocess loader. */
export * from '../../backend/core.ts?actual';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { encodeFields, toDoc, HttpError, type Doc } from '../../backend/core.ts?actual';
const documents = new Map<string, Doc>();
let sequence = 0;
let listHook: { collection: string; run: () => void } | undefined;
/** Simulate a competing write after a particular query has taken its snapshot. */
export function afterNextList(collection: string, run: () => void) { listHook = { collection, run }; }
export function dump() {
    return [...documents.entries()];
}
export function restore(entries: Array<[string, Doc]>) {
    documents.clear();
    for (const [path, doc] of entries) seed(path, doc.data);
}
export function seed(path: string, data: Record<string, unknown>) {
    documents.set(path, { id: path.split('/').pop()!, data: structuredClone(data) as any, updateTime: 'fixture-' + ++sequence });
}
export function snapshot(path: string) {
    return structuredClone(documents.get(path) || null);
}
export async function getDoc(path: string) {
    return snapshot(path);
}
export async function listDocs(collection: string) {
    const rows = [...documents.entries()]
        .filter(([p]) => p.startsWith(collection + '/') && p.split('/').length === collection.split('/').length + 1)
        .map(([, d]) => structuredClone(d));
    if (listHook?.collection === collection) { const run = listHook.run; listHook = undefined; run(); }
    return rows;
}
export async function writeDoc(path: string, data: Record<string, unknown>, condition?: { exists?: boolean; updateTime?: string }) {
    const d = documents.get(path);
    if ((condition?.exists !== undefined && condition.exists !== !!d) || (condition?.updateTime && condition.updateTime !== d?.updateTime))
        return false;
    seed(path, data);
    return true;
}
export async function updateFields(path: string, data: Record<string, unknown>) {
    const d = documents.get(path);
    if (!d) throw new HttpError(404, 'Missing fixture document ' + path);
    seed(path, { ...d.data, ...data });
}
export async function deleteDoc(path: string) {
    documents.delete(path);
}
/** All-or-nothing batch with per-document preconditions (like the Firestore commit). */
export async function commitChecked(writes: Array<{ path: string; data: Record<string, unknown>; precondition: { exists?: boolean; updateTime?: string } }>, most = 50) {
    // The same limit as in core.ts, so that a large save fails here as well.
    if (!writes.length || writes.length > Math.min(500, most)) throw new HttpError(400, 'Invalid atomic write batch.');
    for (const w of writes) {
        const d = documents.get(w.path);
        if ((w.precondition.exists !== undefined && w.precondition.exists !== !!d) || (w.precondition.updateTime && w.precondition.updateTime !== d?.updateTime)) return false;
    }
    for (const w of writes) seed(w.path, w.data);
    return true;
}
export async function commitCreates(items: Array<{ collection: string; data: Record<string, unknown> }>) {
    for (const i of items) seed(i.collection + '/fixture_' + ++sequence, i.data);
}
function value(encoded: any) {
    return toDoc({ fields: { v: encoded } }).data.v;
}
function matches(d: Doc, where: any): boolean {
    if (!where) return true;
    if (where.compositeFilter) return where.compositeFilter.filters.every((f: any) => matches(d, f));
    const f = where.fieldFilter,
        a = d.data[f.field.fieldPath],
        b = value(f.value);
    if (f.op === 'ARRAY_CONTAINS') return Array.isArray(a) && a.includes(b);
    if (f.op === 'GREATER_THAN_OR_EQUAL') return a >= b;
    if (f.op === 'GREATER_THAN') return a > b;
    if (f.op === 'LESS_THAN') return a < b;
    if (f.op === 'LESS_THAN_OR_EQUAL') return a <= b;
    return f.op === 'IN' ? Array.isArray(b) && b.includes(a) : a === b;
}
export async function runQuery(q: any, parent = '') {
    const docs = await listDocs((parent ? parent + '/' : '') + q.from[0].collectionId);
    const found = docs.filter((d) => matches(d, q.where)), by = q.orderBy?.[0];
    if (by) { const k = by.field.fieldPath, sign = by.direction === 'DESCENDING' ? -1 : 1; found.sort((x, y) => (x.data[k] === y.data[k] ? 0 : x.data[k] > y.data[k] ? sign : -sign)); }
    return q.offset || q.limit ? found.slice(q.offset ?? 0, (q.offset ?? 0) + (q.limit ?? found.length)) : found;
}
const response = (data: unknown, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
    text: async () => JSON.stringify(data),
});
/**
 * In-memory atomic counter. The real nextSequence calls the real Firestore REST client internally, so the
 * re-export above would escape this fixture (and fail with MEMS_FIREBASE_PROJECT_ID is required).
 */
export async function nextSequence(field: string): Promise<number> {
    const current = documents.get('system/counters')?.data ?? {};
    const value = (Number((current as Record<string, unknown>)[field]) || 0) + 1;
    seed('system/counters', { ...current, [field]: value });
    return value;
}
export async function googleRequest(url: string, method: string, body: any) {
    if (url.endsWith(':commit')) {
        const changes: Array<[string, any]> = [],
            results: any[] = [];
        for (const w of body.writes) {
            const path = (w.update?.name || w.transform?.document || w.delete || '').split('/documents/')[1];
            if (!path) throw Error('Invalid test write');
            const current = documents.get(path),
                condition = w.currentDocument;
            if (
                (condition?.exists !== undefined && condition.exists !== !!current) ||
                (condition?.updateTime && condition.updateTime !== current?.updateTime)
            )
                return response({ error: { status: 'ABORTED', message: 'Fixture precondition failed' } }, 409);
            if(w.delete){changes.push([path,null]);results.push({});continue;}
            let data: any = w.update ? toDoc({ fields: w.update.fields || {} }).data : { ...(current?.data || {}) };
            if (w.updateMask) data = { ...(current?.data || {}), ...data };
            const transforms = w.transform?.fieldTransforms || w.updateTransforms || [],
                values = [];
            for (const f of transforms) {
                data[f.fieldPath] =
                    Number(current?.data[f.fieldPath] || 0) + Number(f.increment?.integerValue || f.increment?.doubleValue || 0);
                values.push({ integerValue: String(data[f.fieldPath]) });
            }
            changes.push([path, data]);
            results.push({ transformResults: values });
        }
        for (const [path, data] of changes) {if(data===null)documents.delete(path);else seed(path, data);}
        return response({ writeResults: results });
    }
    throw Error('Unexpected network request in maintenance integration test: ' + method + ' ' + url);
}

/** A small official list, so that suppliers can be compared without the network. The names are invented. */
export function seedLists(entries: unknown[] = [['T1', 'C', ['Blackriver Arms Trading', 'BRAT Export'], 'Test list'], ['T2', 'P', ['Orlan Vessko Draymir'], 'Test list'], ['T3', 'C', ['Quillmark Minerals'], 'Test list']], extra: Record<string, unknown> = {}) {
    const plain = JSON.stringify(entries), version = createHash('sha256').update(plain).digest('hex').slice(0, 12), now = new Date().toISOString();
    seed('screening_lists/un_a0', { data: gzipSync(plain).toString('base64') });
    seed('screening_lists/state', { un: { version, slot: 'a', parts: 1, count: entries.length, loadedAt: now, triedAt: now, error: '', ...extra } });
}
/** The signed code of conduct of a supplier that a test does not look at. */
export function seedConduct(orgId: string, ...vendorIds: string[]) {
    for (const id of vendorIds) seed(`organizations/${orgId}/supplier_conduct/${id}`, { vendorId: id, code: { version: 1, signedAt: '2026-01-01T00:00:00.000Z', name: 'Test', title: '', how: 'secure page' } });
}
seedLists();
