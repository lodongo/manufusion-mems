import { storage } from './platform/sdk';
import { HttpError, getDoc, isObj, listDocs, nowIso, randomId, rateLimit, str, writeDoc, type Doc, type Fields } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { solo } from './testRecords';
import { hereOf, ideaTurn, load, nameOfUser, reason, requireProjects } from './prjIdeas';
import { IDEA_ID } from '../src/shared/projectIdeas';
import { REF } from '../src/shared/projectBudget';

// ---------------------------------------------------------------------------
// Files of project requests: ideas and business cases, budget requests and budgetary prices.
//   organizations/{org}/prj_files/{f_…}      what it is, whose request, who added it; the file itself is in private storage
//
// The editor adds, replaces and removes files while the request is open to edit. Whoever has the turn may add files with
// their comment. After sending nothing changes any more. A replaced or removed file stays in the record with who and why.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const FORMATS: Record<string, { ext: string; limit: number }> = {
    'image/jpeg': { ext: 'jpg', limit: 5_000_000 }, 'image/png': { ext: 'png', limit: 5_000_000 }, 'image/webp': { ext: 'webp', limit: 5_000_000 }, 'application/pdf': { ext: 'pdf', limit: 8_000_000 },
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: 'docx', limit: 8_000_000 }, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { ext: 'xlsx', limit: 8_000_000 },
};
const PRQ = /^PRQ_\d{4}_\d{6}$/, ID = /^f_[A-Za-z0-9_-]{12,50}$/;
const at = (orgId: string, id: string) => `organizations/${orgId}/prj_files/${id}`;
/** The first bytes must say the same as the name. */
export function recognized(b: Buffer, mime: string): boolean {
    if (mime === 'image/jpeg') return b.length > 3 && b[0] === 255 && b[1] === 216 && b[2] === 255;
    if (mime === 'image/png') return b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if (mime === 'image/webp') return b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP';
    if (mime === 'application/pdf') return b.toString('latin1', 0, 4) === '%PDF';
    return b.toString('latin1', 0, 2) === 'PK';
}
/** What this person may do with the files of a request. Not finding the request ends here. */
async function rights(ctx: OrgContext, owner: string): Promise<{ edit: boolean; add: boolean }> {
    if (!owner) return { edit: true, add: true };
    if (IDEA_ID.test(owner)) { const d = (await load(ctx, owner)).data, s = str(d.status), alone = solo(ctx, d), edit = (s === 'draft' && str(d.createdBy) === ctx.uid) || (s === 'case' && (str(o(d.owner).uid) === ctx.uid || alone)); return { edit, add: edit || !!ideaTurn(ctx, d, await hereOf(ctx, d)).turn }; }
    if (REF.test(owner)) { const { loadReq, budgetTurn, stepHere } = await import('./prjBudget'), d = (await loadReq(ctx, owner)).data, edit = str(d.createdBy) === ctx.uid && str(d.status) === 'returned'; return { edit, add: edit || budgetTurn(ctx, d, await stepHere(ctx, d)).ok }; }
    if (PRQ.test(owner)) { const { openRequest, mayCollect } = await import('./prjQuotes'), d = (await openRequest(ctx, owner)).data, edit = str(d.status) === 'open' && ((await mayCollect(ctx, d)) || solo(ctx, d)); return { edit, add: edit }; }
    // Photos and documents of a site log: whoever sees the project opens them, and nobody changes them after sending.
    { const { LOG_ID } = await import('./prjProofs'); if (LOG_ID.test(owner)) { await (await import('./prjPlan')).openPlan(ctx, owner.split('__')[0]); return { edit: false, add: false }; } }
    // Drawings of a scope proposal, and what is signed for it later.
    { const { RFP_ID, rfpFiles } = await import('./prjScopeRfp'); if (RFP_ID.test(owner)) return rfpFiles(ctx, owner); }
    throw new HttpError(404, 'This request was not found.');
}
const view = (f: Doc) => { const d = f.data; return { id: f.id, owner: str(d.owner), name: str(d.name), mime: str(d.mime), size: Number(d.size) || 0, note: str(d.note), at: str(d.at), by: str(d.by), byName: str(d.byName), status: str(d.status), replaces: str(d.replaces), why: str(d.why) }; };
export async function filesOf(orgId: string, owner: string) { return (await listDocs(`organizations/${orgId}/prj_files`)).filter((f) => str(f.data.owner) === owner).map(view).sort((a, b) => a.at.localeCompare(b.at)); }
/** The bytes of a file for a document that MEMS sends on. */
export async function readFile(orgId: string, id: string): Promise<{ name: string; type: string; url: string } | null> { const f = ID.test(id) ? await getDoc(at(orgId, id)) : null; if (!f || str(f.data.status) !== 'live') return null; const [link] = await storage.url([str(f.data.path)]); return link?.url ? { name: str(f.data.name), type: str(f.data.mime), url: link.url } : null; }
/** Joins files that were uploaded before the request had its number. Only files of the same person, once. */
export async function bindFiles(ctx: OrgContext, ids: unknown, owner: string): Promise<void> {
    for (const id of (Array.isArray(ids) ? ids.map(str) : []).slice(0, 20)) {
        const f = ID.test(id) ? await getDoc(at(ctx.orgId, id)) : null;
        if (!f || str(f.data.by) !== ctx.uid || (str(f.data.owner) && str(f.data.owner) !== owner)) throw new HttpError(403, 'One of the files is not yours. Attach it again.');
        if (!str(f.data.owner)) await writeDoc(at(ctx.orgId, id), { ...f.data, owner } as Fields, { updateTime: f.updateTime });
    }
}
/** A file that a row points to: it must belong to one of these requests, or be this person's new one. */
export async function fileFor(ctx: OrgContext, id: string, owners: string[]): Promise<string> {
    const f = ID.test(id) ? await getDoc(at(ctx.orgId, id)) : null;
    if (!f || str(f.data.status) !== 'live' || !(owners.includes(str(f.data.owner)) || (!str(f.data.owner) && str(f.data.by) === ctx.uid))) throw new HttpError(400, 'Attach the file again.');
    if (!str(f.data.owner)) await bindFiles(ctx, [id], owners[0]);
    return str(f.data.name);
}

export const prjFileRoutes = {
    'POST /api/org/prj/files/upload': [
        orgRoute('org.prj.files.upload', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx); await rateLimit('project-files', ctx.uid, 60, 3600);
            const b = ctx.body, owner = str(b.owner), r = await rights(ctx, owner), mime = str(b.mime), spec = FORMATS[mime], data = str(b.data), replaces = str(b.replaces);
            if (!(replaces ? r.edit : r.add)) throw new HttpError(403, 'Files cannot be changed at this step.');
            if (!spec) throw new HttpError(400, 'Attach a photo, PDF, Word or Excel file.');
            if (!data || data.length > 11_000_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) throw new HttpError(413, 'This file is too large.');
            const bytes = Buffer.from(data, 'base64');
            if (!bytes.length || bytes.length > spec.limit) throw new HttpError(413, `This file is too large. The limit is ${spec.limit / 1_000_000} MB.`);
            if (!recognized(bytes, mime)) throw new HttpError(400, 'The file is not what its name says. Save it again and attach it.');
            const had = owner ? await filesOf(ctx.orgId, owner) : []; if (had.filter((f) => f.status === 'live').length >= 40 && !replaces) throw new HttpError(400, 'Keep up to 40 files on a request.');
            const old = replaces ? had.find((f) => f.id === replaces && f.status === 'live') : null; if (replaces && !old) throw new HttpError(404, 'The file to replace was not found.');
            const id = `f_${randomId(16)}`, path = `organizations/${ctx.orgId}/project_files/${id}.${spec.ext}`, name = str(b.name).replace(/[\u0000-\u001f<>/\\]/g, '').trim().slice(0, 140) || 'File', now = nowIso();
            const [ok] = await storage.write([{ path, content: data, contentType: mime }]); if (!ok) throw new HttpError(502, 'The file could not be saved. Try again.');
            await writeDoc(at(ctx.orgId, id), { owner, name, mime, size: bytes.length, path, note: str(b.note).trim().slice(0, 300), by: ctx.uid, byName: nameOfUser(ctx.me), at: now, status: 'live', replaces } as Fields, { exists: false });
            if (old) { const d = (await getDoc(at(ctx.orgId, old.id)))!; await writeDoc(at(ctx.orgId, old.id), { ...d.data, status: 'replaced', endedAt: now, endedBy: ctx.uid, why: `Replaced by ${name}` } as Fields, { updateTime: d.updateTime }); }
            await record(ctx, `org.prj.files.${old ? 'replaced' : 'added'}`, `${owner || 'New request'} ${name}`, old ? `Replaces ${old.name}` : '');
            return { id, name };
        }),
    ],
    'POST /api/org/prj/files/list': [
        orgRoute('org.prj.files.list', 'PRJ.idea', async (ctx) => { const owner = str(ctx.body.owner); if (!owner) throw new HttpError(400, 'Choose a request.'); return { ...(await rights(ctx, owner)), files: await filesOf(ctx.orgId, owner) }; }),
    ],
    'POST /api/org/prj/files/open': [
        orgRoute('org.prj.files.open', 'PRJ.idea', async (ctx) => {
            const f = ID.test(str(ctx.body.id)) ? await getDoc(at(ctx.orgId, str(ctx.body.id))) : null; if (!f) throw new HttpError(404, 'This file was not found.');
            const owner = str(f.data.owner);
            if (!owner && str(f.data.by) !== ctx.uid) throw new HttpError(404, 'This file was not found.');
            // A price list collected for an idea is also read by those who see the idea.
            if (PRQ.test(owner)) { const q = await getDoc(`organizations/${ctx.orgId}/prj_price_requests/${owner}`); await load(ctx, q?.data.ideaId).catch(() => rights(ctx, owner)); } else if (owner) await rights(ctx, owner);
            const [link] = await storage.url([str(f.data.path)]); if (!link?.url) throw new HttpError(502, 'The file cannot be opened now. Try again.');
            await record(ctx, 'org.prj.files.opened', `${owner} ${str(f.data.name)}`);
            return { url: link.url, name: str(f.data.name) };
        }),
    ],
    'POST /api/org/prj/files/remove': [
        orgRoute('org.prj.files.remove', 'PRJ.idea', async (ctx) => {
            const f = ID.test(str(ctx.body.id)) ? await getDoc(at(ctx.orgId, str(ctx.body.id))) : null; if (!f || str(f.data.status) !== 'live') throw new HttpError(404, 'This file was not found.');
            const owner = str(f.data.owner); if (!owner && str(f.data.by) !== ctx.uid) throw new HttpError(404, 'This file was not found.');
            if (!(await rights(ctx, owner)).edit) throw new HttpError(403, 'Files cannot be changed at this step.');
            const why = owner ? reason(ctx.body, 'Say why the file is removed') : 'Removed before sending';
            await writeDoc(at(ctx.orgId, f.id), { ...f.data, status: 'removed', endedAt: nowIso(), endedBy: ctx.uid, why } as Fields, { updateTime: f.updateTime });
            await record(ctx, 'org.prj.files.removed', `${owner} ${str(f.data.name)}`, why);
            return { ok: true };
        }),
    ],
};
