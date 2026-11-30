/**
 * Per-request cache for read-only data that several steps of one request need (for example the
 * ledger balances and journals shared by the close routines of many periods). Create one memo per
 * request and never keep it across requests: it is a plain map, so a stale entry cannot outlive the call.
 * A failed load is dropped so the next caller retries it.
 */
export type RequestMemo = Map<string, Promise<unknown>>;

export const newRequestMemo = (): RequestMemo => new Map();

export function memoized<T>(memo: RequestMemo | undefined, key: string, load: () => Promise<T>): Promise<T> {
    if (!memo) return load();
    let hit = memo.get(key) as Promise<T> | undefined;
    if (!hit) {
        hit = load();
        memo.set(key, hit);
        hit.catch(() => {
            if (memo.get(key) === hit) memo.delete(key);
        });
    }
    return hit;
}
