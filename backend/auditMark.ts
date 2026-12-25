import { createHash, createHmac } from 'node:crypto';

/** The mark every audit entry carries, made when it is written. Used by the nightly seals (auditSeal.ts). */
const str = (v: unknown) => (typeof v === 'string' ? v : '');
export const KEYED = () => (process.env.MEMS_SEAL_KEY ?? '').length >= 32;
export const digest = (text: string) => (KEYED() ? 'k:' + createHmac('sha256', process.env.MEMS_SEAL_KEY!).update('audit|' + text).digest('hex') : 'h:' + createHash('sha256').update('audit|' + text).digest('hex'));
/** The same text for the same content, whatever the order the database returns the fields in. */
export function canonical(v: unknown): string {
    if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
    if (v && typeof v === 'object') return `{${Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined && (v as Record<string, unknown>)[k] !== null).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
    // Half of a character cut off by a length limit is stored as a replacement sign; it is marked as such too.
    return JSON.stringify(typeof v === 'string' ? Buffer.from(v, 'utf8').toString('utf8') : v ?? null);
}
export const markOf = (data: Record<string, unknown>) => { const { mark: _m, ...rest } = data; return digest(canonical(rest)); };
/** Whether an entry still says what it said when it was written. Entries without a mark cannot be judged alone. */
export function markState(data: Record<string, unknown>): 'ok' | 'changed' | 'unmarked' {
    const m = str(data.mark);
    if (!m) return 'unmarked';
    if (m.startsWith('k:') !== KEYED()) return 'unmarked';
    return m === markOf(data) ? 'ok' : 'changed';
}

