import { createCipheriv, createDecipheriv, createECDH, createHash, createHmac, createPrivateKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { deleteDoc, getDoc, listDocs, nowIso, str, writeDoc } from './core';

// Notifications on the phone (Web Push, RFC 8291 and 8292). The text is encrypted for one browser, so the service that
// carries it cannot read it. The signing key is made once by the server and is sealed with MEMS_SEAL_KEY where it is set.

const KEY = 'system/web_push', b64 = (b: Buffer) => b.toString('base64url'), un = (s: string) => Buffer.from(s, 'base64url');
const HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];
export function validEndpoint(v: string): boolean { try { const u = new URL(v); return u.protocol === 'https:' && !u.port && !u.username && v.length < 1000 && HOSTS.some((h) => h.test(u.hostname)); } catch { return false; } }
const master = () => { const k = process.env.MEMS_SEAL_KEY ?? ''; return k.length >= 32 ? createHash('sha256').update(`web-push|${k}`).digest() : null; };
function seal(text: string) { const k = master(); if (!k) return { open: text }; const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', k, iv), data = Buffer.concat([c.update(text, 'utf8'), c.final()]); return { sealed: b64(Buffer.concat([iv, c.getAuthTag(), data])) }; }
function unseal(d: Record<string, unknown>): string { if (str(d.open)) return str(d.open); const k = master(); if (!k || !str(d.sealed)) return ''; try { const b = un(str(d.sealed)), c = createDecipheriv('aes-256-gcm', k, b.subarray(0, 12)); c.setAuthTag(b.subarray(12, 28)); return Buffer.concat([c.update(b.subarray(28)), c.final()]).toString('utf8'); } catch { return ''; } }
let held: { pub: string; jwk: string } | null = null;
export async function pushKey(): Promise<{ pub: string; jwk: string }> {
    if (held) return held; let doc = await getDoc(KEY);
    if (!doc || !unseal(doc.data)) { const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }), j = privateKey.export({ format: 'jwk' }), pub = b64(Buffer.concat([Buffer.from([4]), un(j.x!), un(j.y!)])); await writeDoc(KEY, { pub, ...seal(JSON.stringify(j)), createdAt: nowIso() }, doc?.updateTime ? { updateTime: doc.updateTime } : { exists: false }); doc = await getDoc(KEY); }
    return (held = { pub: str(doc!.data.pub), jwk: unseal(doc!.data) });
}
const hmac = (k: Buffer, d: Buffer) => createHmac('sha256', k).update(d).digest(), expand = (prk: Buffer, info: Buffer, n: number) => hmac(prk, Buffer.concat([info, Buffer.from([1])])).subarray(0, n);
/** The encrypted body for one browser (aes128gcm, one record). `fixed` is for the tests only. */
export function encrypt(text: string, p256dh: string, auth: string, fixed?: { key: Buffer; salt: Buffer }): Buffer {
    const me = createECDH('prime256v1'); if (fixed) me.setPrivateKey(fixed.key); else me.generateKeys(); const ua = un(p256dh), pub = me.getPublicKey(), salt = fixed?.salt ?? randomBytes(16);
    const ikm = expand(hmac(un(auth), me.computeSecret(ua)), Buffer.concat([Buffer.from('WebPush: info\0'), ua, pub]), 32), prk = hmac(salt, ikm), c = createCipheriv('aes-128-gcm', expand(prk, Buffer.from('Content-Encoding: aes128gcm\0'), 16), expand(prk, Buffer.from('Content-Encoding: nonce\0'), 12)), data = Buffer.concat([c.update(Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from([2])])), c.final(), c.getAuthTag()]), size = Buffer.alloc(4); size.writeUInt32BE(4096);
    return Buffer.concat([salt, size, Buffer.from([pub.length]), pub, data]);
}
export const subsOf = (uid: string) => `users/${uid}/push_subscriptions`;
export const subId = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
/** Sends to every phone and browser where this person switched it on. A subscription that ended is removed. */
export async function pushTo(uid: string, orgId: string, m: { title: string; body: string; link: string; tag: string }): Promise<number> {
    const subs = (await listDocs(subsOf(uid)).catch(() => [])).filter((s) => str(s.data.orgId) === orgId).slice(0, 10); if (!subs.length) return 0;
    const k = await pushKey(); if (!k.jwk) return 0; const key = createPrivateKey({ key: JSON.parse(k.jwk), format: 'jwk' }); let sent = 0;
    await Promise.all(subs.map(async (s) => {
        try {
            const end = str(s.data.endpoint); if (!validEndpoint(end)) return; const head = b64(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))), claim = b64(Buffer.from(JSON.stringify({ aud: new URL(end).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:support@manufusion.com' }))), sig = b64(sign('sha256', Buffer.from(`${head}.${claim}`), { key, dsaEncoding: 'ieee-p1363' }));
            const r = await fetch(end, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(6000), headers: { TTL: '43200', Urgency: 'high', Topic: subId(m.tag).slice(0, 30), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: `vapid t=${head}.${claim}.${sig}, k=${k.pub}` }, body: new Uint8Array(encrypt(JSON.stringify({ title: m.title.slice(0, 80), body: m.body.slice(0, 300), link: m.link, tag: m.tag }), str(s.data.p256dh), str(s.data.auth))) });
            if (r.ok) sent++; else if (r.status === 404 || r.status === 410) await deleteDoc(`${subsOf(uid)}/${s.id}`);
        } catch { /* The reminder in the chat is there in any case. */ }
    }));
    return sent;
}
