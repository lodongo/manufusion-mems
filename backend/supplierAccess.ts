import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpError, getDoc, isObj, nowIso, rateLimit, str, writeDoc, type Doc, type RequestMeta } from './core';

// ---------------------------------------------------------------------------
// People outside MEMS open one record through a secure link. The link alone opens nothing: a code is needed as well.
// Tokens, codes and sessions are stored only as hashes, attempts are counted before a code is compared, and a session
// belongs to one link. Shared by the supplier's order and price pages and by the check of signed copies.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
export const TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
export const same = (a: string, b: string) => a.length === b.length && a.length > 0 && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const newToken = () => { const token = randomBytes(32).toString('base64url'); return { token, id: sha(token) }; };
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
export const maskEmail = (e: string) => e.replace(/^(.).*(@.*)$/, (_m, a: string, b: string) => `${a}•••${b}`);
/** Without look-alike characters, so a code can be read aloud. */
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const readable = (n: number) => Array.from({ length: n }, () => ALPHABET[randomInt(0, ALPHABET.length)]).join('');
export const cleanCode = (v: unknown) => str(v).toUpperCase().replace(/[^0-9A-Z]/g, '');

export async function linkOf(col: string, token: unknown, meta: RequestMeta, dead: string): Promise<Doc> {
    await rateLimit(col, meta.ip, 120, 600);
    const t = str(token), link = TOKEN.test(t) ? await getDoc(`${col}/${sha(t)}`) : null;
    if (!link || str(link.data.status) !== 'active') throw new HttpError(404, dead);
    return link;
}
/** A fresh six-digit code for a link; the caller sends it to the address on record. */
export async function issueCode(col: string, link: Doc, minutes = 10): Promise<string> {
    await rateLimit(`${col}-code`, link.id, 6, 3600);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await writeDoc(`${col}/${link.id}`, { ...link.data, code: { hash: sha(`${link.id}|${code}`), until: later(minutes), tries: 0 }, updatedAt: nowIso() });
    return code;
}
/** Compares a code. `lasting` codes keep working and lock for a quarter of an hour after too many wrong attempts. */
export async function openSession(col: string, link: Doc, given: string, opts: { lasting?: boolean; tries?: number; minutes?: number; wrong?: (n: number) => Promise<void> } = {}): Promise<string> {
    const max = opts.tries ?? 5, c = o(link.data.code);
    await rateLimit(`${col}-verify`, link.id, 30, 3600);
    const locked = Date.parse(str(c.lockedUntil)) > Date.now();
    let tries = Number(c.tries) || 0;
    if (opts.lasting) {
        if (locked) throw new HttpError(429, 'Too many wrong codes. Try again in 15 minutes.');
        if (tries >= max) tries = 0;
    } else if (!(Date.parse(str(c.until)) > Date.now()) || tries >= max) throw new HttpError(401, 'This code has expired. Ask for a new one.');
    if (!str(c.hash)) throw new HttpError(401, 'This code has expired. Ask for a new one.');
    tries += 1;
    if (!(await writeDoc(`${col}/${link.id}`, { ...link.data, code: { ...c, tries, lockedUntil: opts.lasting && tries >= max ? later(15) : '' } }, link.updateTime ? { updateTime: link.updateTime } : undefined))) throw new HttpError(409, 'Try again in a moment.');
    if (!same(str(c.hash), sha(`${link.id}|${given}`))) {
        await opts.wrong?.(tries);
        throw new HttpError(401, tries >= max ? 'That code is not right. No attempts are left for now.' : `That code is not right. ${max - tries} attempt(s) left.`);
    }
    const session = randomBytes(32).toString('base64url');
    await writeDoc(`${col}/${link.id}`, { ...link.data, code: opts.lasting ? { ...c, tries: 0, lockedUntil: '' } : null, session: { hash: sha(session), until: later(opts.minutes ?? 60) }, updatedAt: nowIso() });
    return session;
}
export function needSession(link: Doc, session: unknown) {
    const s = o(link.data.session);
    if (!same(str(s.hash), sha(str(session))) || !(Date.parse(str(s.until)) > Date.now())) throw new HttpError(401, 'Your session has ended. Enter the code again to continue.');
}
export const publicBase = () => {
    const base = (process.env.MEMS_PUBLIC_URL || '').replace(/\/?$/, '/');
    return /^https:\/\//.test(base) ? base : '';
};
