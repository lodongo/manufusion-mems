// Work that waits on the phone until there is a signal, and the last copy of a page for when there is none.
// Kept in the database of the browser, for the signed-in person only; nothing here gives access to anything.

const NAME = 'mems-outbox', STORES = ['work', 'pages'] as const;
type Store = (typeof STORES)[number];
const memory: Record<Store, Map<string, unknown>> = { work: new Map(), pages: new Map() };
let opening: Promise<IDBDatabase | null> | null = null;
const open = () => (opening ??= new Promise((done) => { try { const q = indexedDB.open(NAME, 1); q.onupgradeneeded = () => { for (const s of STORES) if (!q.result.objectStoreNames.contains(s)) q.result.createObjectStore(s); }; q.onsuccess = () => done(q.result); q.onerror = () => done(null); q.onblocked = () => done(null); } catch { done(null); } }));
async function run<T>(store: Store, mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
    const db = await open(); if (!db) return undefined;
    return new Promise((done) => { try { const q = act(db.transaction(store, mode).objectStore(store)); q.onsuccess = () => done(q.result); q.onerror = () => done(undefined); } catch { done(undefined); } });
}
export async function keep(store: Store, key: string, value: unknown) { memory[store].set(key, value); await run(store, 'readwrite', (s) => s.put(value, key)); }
export async function kept<T>(store: Store, key: string): Promise<T | undefined> { return (memory[store].get(key) ?? (await run(store, 'readonly', (s) => s.get(key)))) as T | undefined; }
export async function forget(store: Store, key: string) { memory[store].delete(key); await run(store, 'readwrite', (s) => s.delete(key)); }
export const noSignal = (e: unknown) => !navigator.onLine || /^Network connection failed|^Something went wrong|timed out/i.test(e instanceof Error ? e.message : String(e));
/** How many answers and photos still wait on this phone. */
export async function waitingWork(): Promise<number> { const l = (await run<unknown[]>('work', 'readonly', (s) => s.getAll())) ?? [...memory.work.values()]; return l.reduce<number>((n, x) => n + (Array.isArray(x) ? x.length : 0), 0); }
/** Nothing of the signed-in person stays on the phone after signing out. */
export async function wipe() { for (const s of STORES) { memory[s].clear(); await run(s, 'readwrite', (x) => x.clear()); } }
