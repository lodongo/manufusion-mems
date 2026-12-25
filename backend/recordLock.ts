import { randomBytes } from 'node:crypto';
import { HttpError, deleteDoc, getDoc, nowIso, str, writeDoc } from './core';

// ---------------------------------------------------------------------------
// One person at a time on a record. A lock left behind by a request that stopped half-way is taken over after five
// minutes, so a record can never stay blocked for good. Taking over compares the version of the lock, so two people
// cannot take it over together, and only the holder removes it.
// ---------------------------------------------------------------------------

export const LOCK_MS = 5 * 60_000;
/** Returns the function that releases the lock, or null when somebody else holds it. */
export async function takeLock(path: string, by: string): Promise<(() => Promise<void>) | null> {
    const token = randomBytes(9).toString('base64url'), data = { by, token, at: nowIso() };
    let got = await writeDoc(path, data, { exists: false });
    if (!got) {
        const held = await getDoc(path);
        if (held && !(Date.now() - Date.parse(str(held.data.at)) > LOCK_MS)) return null;
        got = held ? !!held.updateTime && (await writeDoc(path, data, { updateTime: held.updateTime })) : await writeDoc(path, data, { exists: false });
    }
    if (!got) return null;
    return async () => { if (str((await getDoc(path))?.data.token) === token) await deleteDoc(path); };
}
export async function onRecord<T>(path: string, by: string, what: string, fn: () => Promise<T>): Promise<T> {
    const release = await takeLock(path, by);
    if (!release) throw new HttpError(409, `${what} is being updated by someone else. Try again in a moment.`);
    try { return await fn(); } finally { await release(); }
}
