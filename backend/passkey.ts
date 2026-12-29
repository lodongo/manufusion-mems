import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { HttpError, isObj, str } from './core';
import { publicBase } from './supplierAccess';

// ---------------------------------------------------------------------------
// The fingerprint of a phone, through the passkey standard of the browser (WebAuthn).
// The finger never leaves the phone: the phone unlocks a private key with it and signs a challenge that is used once.
// MEMS keeps only the public key. "User verified" must be set, so a phone that merely lies unlocked is not enough.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
export interface Passkey { id: string; key: string; count: number; at: string }
export const newChallenge = () => randomBytes(32).toString('base64url');
export const site = () => { const base = publicBase(); if (!base) throw new HttpError(409, 'The public address of MEMS is not configured on the server.'); const u = new URL(base); return { origin: u.origin, host: u.hostname }; };
const no = () => new HttpError(401, 'The phone could not confirm you. Try again.');
const bytes = (v: unknown, max = 4000) => { const s = str(v); if (!s || s.length > max || !/^[A-Za-z0-9_-]+$/.test(s)) throw no(); return Buffer.from(s, 'base64url'); };
/** What the browser signed: the right kind, this challenge, this website, on a phone that checked its user. */
function read(raw: Obj, type: string, challenge: string) {
    const client = bytes(raw.clientDataJSON), auth = bytes(raw.authenticatorData), { origin, host } = site(); let c: Obj; try { c = o(JSON.parse(client.toString('utf8'))); } catch { throw no(); }
    if (str(c.type) !== type || !challenge || str(c.challenge) !== challenge || str(c.origin) !== origin || c.crossOrigin === true) throw no();
    if (auth.length < 37 || !auth.subarray(0, 32).equals(createHash('sha256').update(host).digest())) throw no();
    if (!(auth[32] & 1) || !(auth[32] & 4)) throw new HttpError(401, 'Use your fingerprint, face or the screen lock of this phone.');
    return { client, auth, count: auth.readUInt32BE(33) };
}
export function registerKey(raw: Obj, challenge: string, at: string): Passkey {
    const { auth, count } = read(raw, 'webauthn.create', challenge), spki = bytes(raw.publicKey), id = bytes(raw.id, 1400); if (!(auth[32] & 64) || auth.length < 55 + id.length) throw no();
    const n = auth.readUInt16BE(53); if (n !== id.length || !auth.subarray(55, 55 + n).equals(id)) throw no();
    let key; try { key = createPublicKey({ key: spki, format: 'der', type: 'spki' }); } catch { throw no(); }
    // The key that is kept is the one inside the signed data, never another one that was sent beside it.
    const j = key.export({ format: 'jwk' }) as Record<string, string>, parts = key.asymmetricKeyType === 'ec' && j.crv === 'P-256' ? [j.x, j.y] : key.asymmetricKeyType === 'rsa' ? [j.n] : []; if (!parts.length || parts.some((p) => !auth.includes(Buffer.from(p, 'base64url'), 55 + n))) throw no();
    return { id: id.toString('base64url'), key: spki.toString('base64url'), count, at };
}
/** Returns the new counter. */
export function checkKey(raw: Obj, k: Passkey, challenge: string): number {
    if (str(raw.id) !== k.id) throw new HttpError(401, 'This is not the phone that you registered.');
    const { client, auth, count } = read(raw, 'webauthn.get', challenge), data = Buffer.concat([auth, createHash('sha256').update(client).digest()]);
    if (!verify('sha256', data, { key: Buffer.from(k.key, 'base64url'), format: 'der', type: 'spki' }, bytes(raw.signature))) throw no();
    if (k.count > 0 && count <= k.count) throw new HttpError(401, 'This phone was copied. Ask the project to register your phone again.');
    return count;
}
