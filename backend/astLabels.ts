// ---------------------------------------------------------------------------
// Asset labels, photos and restricted scanning.
//
// organizations/{org}/ast_label_keys/current   server-only signing key (never sent to a browser)
// organizations/{org}/ast_labels/{AST-000001}  current label version, its location code and history
// organizations/{org}/ast_photos/{tag}__{id}   asset photos (master and scan evidence) in storage
// organizations/{org}/ast_scan_sessions/{id}   short-lived, user-bound scan sessions
// organizations/{org}/ast_scan_events/{id}     every scan attempt, accepted or rejected
//
// Scanning is restricted: AST.verify.scan or AST.transfer.execute at the place, only inside an assigned count or a
// transfer leg, a session bound to the person (20 minutes, 300 scans, locked after 3 rejections), camera photo of the
// label decoded on the device, a fresh photo every time (the same picture twice is refused), signed label checked on
// the server (forged, foreign, revoked or unknown labels are refused and logged as security events).
// ---------------------------------------------------------------------------
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import { HttpError, getDoc, isObj, listDocs, nowIso, randomId, rateLimit, runQuery, fieldEq, str, writeDoc, type Doc, type Fields, type Plain } from './core';
import { audit } from './audit';
import { orgRoute, type OrgContext } from './guards';
import { allowedAt } from './scopeGuard';
import { can } from './procurementSetup';
import { storage } from './platform/sdk';
import { detectImage } from './branding';
import { signedUrl } from './structure';
import { requireAst } from './astLifecycle';
import { assetForCare } from './assets';
import { DEFAULT_MODULE_METADATA } from './moduleDefaults';
import { CONTROL_LIST_KEYS, CONTROL_PERM, type ControlListKey } from './astControlModel';
import { barPayload, base32, isTag, labelSvg, locCode, parseLabel, qrPayload, signedText, type Symbology } from './astLabelCodes';

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const root = (org: string) => `organizations/${org}`;
export const nameOf = (ctx: OrgContext) => `${str(ctx.me.data.firstName)} ${str(ctx.me.data.lastName)}`.trim() || ctx.actor.email;
export const today = () => nowIso().slice(0, 10);
export const auditAst = (ctx: OrgContext, action: string, target: string, details = '', category: 'data' | 'security' = 'data', override = false) =>
    audit([{ category, action: `org.ast.${action}`, actor: ctx.actor, meta: ctx.meta, target: { label: target }, details: `${override ? '[test-mode override] ' : ''}${details}`.slice(0, 500), orgId: ctx.orgId }]);

export async function controlLists(): Promise<Record<ControlListKey, Array<{ code: string; label: string; description: string }>> & { loaded: boolean }> {
    const docs = await Promise.all(CONTROL_LIST_KEYS.map((k) => getDoc(`module_workspaces/AST/metadata/${k}`)));
    let loaded = true;
    const out = {} as Record<ControlListKey, Array<{ code: string; label: string; description: string }>>;
    CONTROL_LIST_KEYS.forEach((k, i) => {
        const db = objs(docs[i]?.data.items);
        if (!db.length) loaded = false;
        const items = db.length ? db : (((DEFAULT_MODULE_METADATA.AST ?? []).find((l) => l.key === k)?.items ?? []) as unknown as Obj[]);
        out[k] = items.filter((x) => x.active !== false && x.selectable !== false).map((x) => ({ code: str(x.code), label: str(x.label), description: str(x.description) }));
    });
    return { ...out, loaded };
}

// ----- Signing -----

/** The organization's label key: 32 random bytes created on first use; the 8-character key identifies the organization on the label without revealing it. */
async function labelKey(orgId: string): Promise<{ orgKey: string; secret: Buffer }> {
    const path = `${root(orgId)}/ast_label_keys/current`;
    let doc = await getDoc(path);
    if (!doc) {
        await writeDoc(path, { secret: randomBytes(32).toString('base64'), createdAt: nowIso() } as Fields, { exists: false });
        doc = await getDoc(path);
    }
    const secret = Buffer.from(str(doc?.data.secret), 'base64');
    if (secret.length !== 32) throw new HttpError(500, 'The label signing key is not available.');
    return { orgKey: base32(createHash('sha256').update(`mems-org|${orgId}`).digest(), 8), secret };
}
const sign = (secret: Buffer, orgKey: string, tag: string, loc: string, version: number) => base32(createHmac('sha256', secret).update(signedText(orgKey, tag, loc, version)).digest(), 16);
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export type LabelCheck = { ok: true; tag: string; version: number; loc: string; kind: 'qr' | 'bar'; stale: boolean } | { ok: false; code: 'not_mems' | 'other_org' | 'forged' | 'unknown' | 'revoked'; tag: string; detail: string };
/** Verifies a scanned value against the signing key and the current label of the asset. */
export async function checkLabel(orgId: string, raw: string): Promise<LabelCheck> {
    const p = parseLabel(raw);
    if (!p) return { ok: false, code: 'not_mems', tag: '', detail: 'Not a MEMS asset label.' };
    const { orgKey, secret } = await labelKey(orgId);
    if (p.kind === 'qr' && p.orgKey !== orgKey) return { ok: false, code: 'other_org', tag: p.tag, detail: 'This label belongs to another organization.' };
    const expected = sign(secret, orgKey, p.tag, p.loc, p.version);
    if (!same(p.kind === 'qr' ? expected : expected.slice(0, 5), p.sig)) return { ok: false, code: 'forged', tag: p.tag, detail: 'The label signature does not match: the label is not genuine.' };
    const label = await getDoc(`${root(orgId)}/ast_labels/${p.tag}`);
    if (!label) return { ok: false, code: 'unknown', tag: p.tag, detail: 'No label was issued for this asset.' };
    if (Number(label.data.version) !== p.version) return { ok: false, code: 'revoked', tag: p.tag, detail: `Label v${p.version} was replaced by v${Number(label.data.version)}; remove the old label.` };
    return { ok: true, tag: p.tag, version: p.version, loc: p.loc, kind: p.kind, stale: label.data.stale === true };
}

async function issueOne(ctx: OrgContext, asset: Doc, reason: string, note: string, orgName: string, symbology: Symbology) {
    const path = `${root(ctx.orgId)}/ast_labels/${asset.id}`;
    const prior = await getDoc(path);
    const version = (Number(prior?.data.version) || 0) + 1;
    const loc = locCode(str(asset.data.nodeCode));
    const { orgKey, secret } = await labelKey(ctx.orgId);
    const sig = sign(secret, orgKey, asset.id, loc, version);
    const now = nowIso();
    const data = { tag: asset.id, version, loc, nodeId: str(asset.data.nodeId), locName: str(asset.data.nodeName), symbology, issuedAt: now, issuedBy: ctx.uid, issuedByName: nameOf(ctx), reason, note, stale: false, staleReason: '', printed: 1,
        history: [...objs(prior?.data.history), { version, at: now, byName: nameOf(ctx), reason, note: note.slice(0, 200), loc }].slice(-50) } as unknown as Fields;
    const ok = prior ? await writeDoc(path, data, { updateTime: prior.updateTime }) : await writeDoc(path, data, { exists: false });
    if (!ok) throw new HttpError(409, `The label of ${asset.id} changed at the same time. Try again.`);
    await auditAst(ctx, 'label.issued', asset.id, `v${version} at ${loc}: ${reason}${prior ? `; v${Number(prior.data.version)} revoked` : ''}`, 'security');
    return artwork(asset, { version, loc, issuedAt: now, symbology }, orgKey, sig, orgName);
}
function artwork(asset: Doc, l: { version: number; loc: string; issuedAt: string; symbology: Symbology }, orgKey: string, sig: string, orgName: string) {
    const q = QRCode.create(qrPayload(orgKey, asset.id, l.loc, l.version, sig), { errorCorrectionLevel: 'Q' });
    const matrix: boolean[][] = Array.from({ length: q.modules.size }, (_, y) => Array.from({ length: q.modules.size }, (_, x) => q.modules.get(x, y) === 1));
    return { tag: asset.id, version: l.version, svg: labelSvg({ orgName, tag: asset.id, name: str(asset.data.name), loc: l.loc, locName: str(asset.data.nodeName), version: l.version, issued: l.issuedAt.slice(0, 10), qr: matrix, bar: barPayload(asset.id, l.loc, l.version, sig.slice(0, 5)), symbology: l.symbology }) };
}

/** Marks the label as showing an old location (after a transfer): it still scans, but must be replaced. */
export async function markLabelStale(orgId: string, tag: string, reason: string) {
    const path = `${root(orgId)}/ast_labels/${tag}`;
    const l = await getDoc(path);
    if (l) await writeDoc(path, { ...l.data, stale: true, staleReason: reason } as Fields, { updateTime: l.updateTime });
}

// ----- Photos -----

export async function storePhoto(ctx: OrgContext, tag: string, data: string, kind: string, ref: string): Promise<{ path: string; sha256: string }> {
    if (!data || data.length > 2_000_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) throw new HttpError(413, 'The photo must be a JPEG or PNG under 1.5 MB.');
    const bytes = Buffer.from(data, 'base64');
    const img = detectImage(bytes);
    if (!img || bytes.length > 1_500_000) throw new HttpError(400, 'The photo must be a JPEG or PNG under 1.5 MB.');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    // The same picture cannot serve twice as evidence.
    const seen = `${root(ctx.orgId)}/ast_photo_hashes/${sha256}`;
    if (!(await writeDoc(seen, { tag, kind, ref, at: nowIso(), by: ctx.uid } as Fields, { exists: false }))) throw new HttpError(409, 'This exact photo was already used. Take a new photo.');
    const id = randomId(12), path = `${root(ctx.orgId)}/ast_photos/${tag}/${id}.${img.ext}`;
    const [ok] = await storage.write([{ path, content: data, contentType: img.contentType }]);
    if (!ok) throw new HttpError(502, 'The photo could not be stored. Try again.');
    await writeDoc(`${root(ctx.orgId)}/ast_photos/${tag}__${id}`, { tag, path, kind, ref, sha256, primary: kind === 'master', at: nowIso(), by: ctx.uid, byName: nameOf(ctx) } as Fields, { exists: false });
    return { path, sha256 };
}
export async function photosOf(orgId: string, tag: string, max = 30) {
    const docs = (await runQuery({ from: [{ collectionId: 'ast_photos' }], where: fieldEq('tag', tag) }, root(orgId))).sort((a, b) => str(b.data.at).localeCompare(str(a.data.at))).slice(0, max);
    return Promise.all(docs.map(async (d) => ({ id: d.id, kind: str(d.data.kind), ref: str(d.data.ref), at: str(d.data.at), byName: str(d.data.byName), primary: d.data.primary === true, url: await signedUrl(str(d.data.path)).catch(() => '') })));
}

// ----- Restricted scanning -----

export interface ScanSession { id: string; uid: string; purpose: 'verify' | 'transfer'; ref: string; leg: string; atNodeId: string; expiresAt: string; count: number; rejected: number; locked: boolean }
export async function openSession(ctx: OrgContext, s: Omit<ScanSession, 'id' | 'uid' | 'expiresAt' | 'count' | 'rejected' | 'locked'>): Promise<ScanSession> {
    await rateLimit('ast-scan-session', ctx.uid, 30, 3600);
    const id = randomId(20), expiresAt = new Date(Date.now() + 20 * 60_000).toISOString();
    const session: ScanSession = { id, uid: ctx.uid, ...s, expiresAt, count: 0, rejected: 0, locked: false };
    await writeDoc(`${root(ctx.orgId)}/ast_scan_sessions/${id}`, { ...session, createdAt: nowIso() } as unknown as Fields, { exists: false });
    await auditAst(ctx, 'scan.session', `${s.purpose} ${s.ref}`, `${s.leg || s.atNodeId}`, 'security');
    return session;
}

export interface ScanInput { sessionId: string; raw: string; format: string; photo: string; geo: { lat: number; lng: number; acc: number } | null; method: string }
export function scanInput(b: Obj): ScanInput {
    const g = o(b.geo), lat = Number(g.lat), lng = Number(g.lng), acc = Number(g.acc);
    return { sessionId: str(b.sessionId), raw: str(b.raw).slice(0, 200), format: str(b.format).slice(0, 20), photo: str(b.photo), method: str(b.method).slice(0, 20),
        geo: Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng, acc: Number.isFinite(acc) ? Math.min(acc, 100000) : 0 } : null };
}

/** Checks the session and the label of one scan. Rejections are logged as security events and lock the session after three. */
export async function acceptScan(ctx: OrgContext, input: ScanInput, purpose: ScanSession['purpose']): Promise<{ session: ScanSession; label: Extract<LabelCheck, { ok: true }>; sessionDoc: Doc }> {
    await rateLimit('ast-scan', ctx.uid, 40, 60);
    if (!/^[A-Za-z0-9_-]{20}$/.test(input.sessionId)) throw new HttpError(400, 'Open the scanner again.');
    const path = `${root(ctx.orgId)}/ast_scan_sessions/${input.sessionId}`;
    const doc = await getDoc(path);
    const s = doc ? (doc.data as unknown as ScanSession) : null;
    if (!doc || !s || s.uid !== ctx.uid || s.purpose !== purpose) throw new HttpError(403, 'This scanning session is not yours. Open the scanner again.');
    if (s.locked) throw new HttpError(423, 'This scanning session is locked after rejected labels. Your supervisor has been told.');
    if (s.expiresAt < nowIso()) throw new HttpError(440, 'The scanning session expired. Open the scanner again.');
    if (s.count >= 300) throw new HttpError(429, 'Open a new scanning session.');
    if (!['qr_code', 'code_128'].includes(input.format) || !['photo', 'live'].includes(input.method)) throw new HttpError(400, 'Scan the label with the MEMS scanner.');
    const check = await checkLabel(ctx.orgId, input.raw);
    const log = async (result: string, tag: string, detail: string) => {
        await writeDoc(`${root(ctx.orgId)}/ast_scan_events/${randomId(20)}`, { at: nowIso(), uid: ctx.uid, byName: nameOf(ctx), purpose, ref: s.ref, leg: s.leg, sessionId: s.id, tag, result, detail: detail.slice(0, 300), format: input.format, method: input.method, geo: (input.geo ?? null) as Plain } as Fields, { exists: false });
    };
    if (!check.ok) {
        const bad = check as Extract<LabelCheck, { ok: false }>;
        const rejected = s.rejected + 1, locked = rejected >= 3;
        await writeDoc(path, { ...doc.data, rejected, locked } as Fields, { updateTime: doc.updateTime });
        await log(bad.code, bad.tag, bad.detail);
        await auditAst(ctx, 'scan.rejected', `${purpose} ${s.ref}`, `${bad.code} ${bad.tag}: ${bad.detail}${locked ? ' (session locked)' : ''}`, 'security');
        throw new HttpError(422, `${bad.detail}${locked ? ' The session is now locked.' : ''}`);
    }
    if (!(await writeDoc(path, { ...doc.data, count: s.count + 1 } as Fields, { updateTime: doc.updateTime }))) throw new HttpError(409, 'Scan one label at a time.');
    await log('accepted', check.tag, `v${check.version} ${check.loc}`);
    return { session: s, label: check as Extract<LabelCheck, { ok: true }>, sessionDoc: doc };
}

// ----- Routes -----

export const astLabelRoutes = {
    // Label status of assets in scope (Asset Verification & Audit › Labels).
    'POST /api/org/ast/labels/status': [
        orgRoute('org.ast.labels.status', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const { allowedNodeIds } = await import('./positions');
            const scope = ctx.role === 'org_super_admin' ? 'all' : await allowedNodeIds(ctx.orgId, ctx.me);
            const [assets, labels] = await Promise.all([listDocs(`${root(ctx.orgId)}/assets`), listDocs(`${root(ctx.orgId)}/ast_labels`)]);
            const byTag = new Map(labels.map((l) => [l.id, l.data]));
            const rows = assets.filter((a) => ['active', 'change_pending', 'lifecycle_pending', 'disposal_pending'].includes(str(a.data.status)) && (scope === 'all' || scope.has(str(a.data.nodeId)))).map((a) => {
                const l = byTag.get(a.id);
                const moved = !!l && str(l.loc) !== locCode(str(a.data.nodeCode));
                return { tag: a.id, name: str(a.data.name), className: str(a.data.className), location: `${str(a.data.nodeCode)} ${str(a.data.nodeName)}`.trim(), version: l ? Number(l.version) : 0,
                    issuedAt: str(l?.issuedAt), issuedByName: str(l?.issuedByName), state: !l ? 'none' : l.stale === true || moved ? 'replace' : 'current', staleReason: moved ? 'The asset has moved since the label was issued.' : str(l?.staleReason), printed: Number(l?.printed) || 0 };
            }).sort((a, b) => a.tag.localeCompare(b.tag));
            return { rows, canIssue: can(ctx, CONTROL_PERM.label), lists: (await controlLists()).astLabelReasons };
        }),
    ],

    // Issue (new version) or reprint labels. Issuing revokes the previous version of each label.
    'POST /api/org/ast/labels/issue': [
        orgRoute('org.ast.labels.issue', 'AST.view', async (ctx) => {
            requireAst(ctx);
            if (!can(ctx, CONTROL_PERM.label)) throw new HttpError(403, 'Issuing asset labels needs AST.label.issue.');
            const tags = Array.isArray(ctx.body.tags) ? [...new Set(ctx.body.tags.map(str))] : [];
            if (!tags.length || tags.length > 60 || tags.some((t) => !isTag(t))) throw new HttpError(400, 'Choose 1 to 60 assets.');
            const reprint = ctx.body.reprint === true;
            const symbology = (['qr', 'code128', 'both'].includes(str(ctx.body.symbology)) ? str(ctx.body.symbology) : 'both') as Symbology;
            const reasons = (await controlLists()).astLabelReasons;
            const reason = str(ctx.body.reason), note = str(ctx.body.note).trim().slice(0, 300);
            if (!reprint && !reasons.some((r) => r.code === reason)) throw new HttpError(400, 'Choose why the labels are issued.');
            if (ctx.body.confirmed !== true) throw new HttpError(400, reprint ? 'Confirm the reprint replaces a damaged copy of the same label.' : 'Confirm the old labels of these assets will stop scanning.');
            await rateLimit('ast-label-issue', ctx.uid, 300, 3600);
            const orgName = str(ctx.org.data.name);
            const out: Array<{ tag: string; version: number; svg: string }> = [];
            for (const tag of tags) {
                const asset = await assetForCare(ctx, tag);
                if (!(await allowedAt(ctx, [CONTROL_PERM.label], str(asset.data.nodeId), 'write'))) throw new HttpError(403, `${tag} is outside the places where you may issue labels.`);
                if (!['active', 'change_pending', 'lifecycle_pending', 'disposal_pending'].includes(str(asset.data.status))) throw new HttpError(409, `${tag} is not an approved asset in service.`);
                if (reprint) {
                    const path = `${root(ctx.orgId)}/ast_labels/${tag}`;
                    const l = await getDoc(path);
                    if (!l) throw new HttpError(409, `${tag} has no label to reprint: issue one.`);
                    if (l.data.stale === true || str(l.data.loc) !== locCode(str(asset.data.nodeCode))) throw new HttpError(409, `${tag} has moved since its label was issued: issue a new label.`);
                    await writeDoc(path, { ...l.data, printed: (Number(l.data.printed) || 0) + 1, symbology } as Fields, { updateTime: l.updateTime });
                    const { orgKey, secret } = await labelKey(ctx.orgId);
                    const v = Number(l.data.version);
                    out.push(artwork(asset, { version: v, loc: str(l.data.loc), issuedAt: str(l.data.issuedAt), symbology }, orgKey, sign(secret, orgKey, tag, str(l.data.loc), v), orgName));
                    await auditAst(ctx, 'label.reprinted', tag, `v${v}${note ? `: ${note}` : ''}`, 'security');
                } else out.push(await issueOne(ctx, asset, reason, note, orgName, symbology));
            }
            return { labels: out };
        }),
    ],

    'POST /api/org/ast/photos/add': [
        orgRoute('org.ast.photos.add', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const asset = await assetForCare(ctx, str(ctx.body.tag));
            const node = str(asset.data.nodeId);
            const allowed = (await allowedAt(ctx, ['AST.care.manage'], node, 'write')) && can(ctx, 'AST.care.manage') || (await allowedAt(ctx, ['AST.edit'], node, 'write')) && can(ctx, 'AST.edit');
            if (!allowed) throw new HttpError(403, 'Adding asset photos needs AST.care.manage or AST.edit at the asset\'s location.');
            await rateLimit('ast-photo', ctx.uid, 60, 3600);
            const saved = await storePhoto(ctx, asset.id, str(ctx.body.data), 'master', 'register');
            // The newest master photo becomes the primary one.
            for (const d of await runQuery({ from: [{ collectionId: 'ast_photos' }], where: fieldEq('tag', asset.id) }, root(ctx.orgId)))
                if (d.data.kind === 'master' && d.data.primary === true && str(d.data.path) !== saved.path) await writeDoc(`${root(ctx.orgId)}/ast_photos/${d.id}`, { ...d.data, primary: false } as Fields, { updateTime: d.updateTime });
            await auditAst(ctx, 'photo.added', asset.id, saved.sha256.slice(0, 16));
            return { ok: true };
        }),
    ],

    'POST /api/org/ast/photos/list': [
        orgRoute('org.ast.photos.list', 'AST.view', async (ctx) => {
            requireAst(ctx);
            const asset = await assetForCare(ctx, str(ctx.body.tag));
            return { photos: await photosOf(ctx.orgId, asset.id) };
        }),
    ],
};
