// ---------------------------------------------------------------------------
// Documentation inside a module. GitHub holds the articles, the database serves them (siteContent.ts); each reader gets
// only those for them.
//   module_doc_notes/{module}__{article}            the note that an organization adds to an article, with /versions/{n}
// The kinds of reader: organization user, organization admin, module admin and the MEMS team. An organization super admin
// sees everything, and so does test mode.
// ---------------------------------------------------------------------------
import { audit } from './audit';
import { commitChecked, getDoc, HttpError, listDocs, nowIso, str } from './core';
import { hasPerm, orgRoute, staff, type OrgContext } from './guards';
import { orgUsers } from './org';
import { nameIn } from './tat';
import { guideOf } from './siteContent';
import type { Audience, ModuleGuide } from '../src/shared/moduleDocs';

const must = async (module: string) => { const g = await guideOf(module); if (!g) throw new HttpError(404, 'This module has no documentation yet.'); return g; };
/** Who looks after a module, beside the organization admins. */
const MODULE_ADMIN: Record<string, (c: OrgContext) => boolean> = { MAT: (c) => hasPerm(c.permissions, 'MAT.programs') || hasPerm(c.permissions, 'MAT.configure') };
export function audiencesOf(c: OrgContext, module: string): Audience[] {
    if (c.role === 'org_super_admin' || c.testMode) return ['org_user', 'org_admin', 'module_admin', 'mems_user'];
    return ['org_user', ...(c.directPermissions.some((p) => p.startsWith('ADM.') && p !== 'ADM.records.search') ? ['org_admin' as const] : []), ...(MODULE_ADMIN[module]?.(c) ? ['module_admin' as const] : [])];
}
const seen = (g: ModuleGuide, who: Audience[]) => { const articles = g.articles.filter((a) => a.for.some((f) => who.includes(f))).map(({ covers: _covers, ...a }) => a), ids = new Set(articles.map((a) => a.id)); return { module: g.module, name: g.name, audiences: who, articles, releases: g.releases.map((r) => ({ ...r, articles: r.articles.filter((id) => ids.has(id)) })) }; };
const notesAt = (org: string) => `organizations/${org}/module_doc_notes`;
const mayWrite = (c: OrgContext, module: string) => { const who = audiencesOf(c, module); return who.includes('org_admin') || who.includes('module_admin'); };

async function readGuide(c: OrgContext, g: ModuleGuide) {
    const base = seen(g, audiencesOf(c, g.module)), notes = (await listDocs(notesAt(c.orgId))).filter((d) => d.data.module === g.module), names = new Map((notes.length ? await orgUsers(c.orgId) : []).map((u) => [u.id, nameIn(u)]));
    return { ...base, canWrite: mayWrite(c, g.module), notes: Object.fromEntries(notes.map((d) => [str(d.data.article), { text: str(d.data.text), version: Number(d.data.version) || 1, at: str(d.data.updatedAt), by: names.get(str(d.data.updatedBy)) ?? '' }])) };
}
async function saveNote(c: OrgContext, g: ModuleGuide) {
    const id = str(c.body.article), article = seen(g, audiencesOf(c, g.module)).articles.find((a) => a.id === id), text = str(c.body.text).trim(), reason = str(c.body.reason).trim(); if (!mayWrite(c, g.module)) throw new HttpError(403, 'Only an organization admin or a module admin can write here.'); if (!article) throw new HttpError(404, 'Article not found.');
    if (text.length > 4000) throw new HttpError(400, 'A note is at most 4,000 characters.'); if (!reason || reason.length > 300) throw new HttpError(400, 'Say what you changed, in at most 300 characters.');
    const path = `${notesAt(c.orgId)}/${g.module}__${id}`, old = await getDoc(path), version = (Number(old?.data.version) || 0) + 1; if ((Number(old?.data.version) || 0) !== (Number(c.body.version) || 0)) throw new HttpError(409, 'Someone else changed this note. Reload and try again.');
    const data = { module: g.module, article: id, text, version, updatedAt: nowIso(), updatedBy: c.uid };
    if (!(await commitChecked([{ path, data, precondition: old ? { updateTime: old.updateTime } : { exists: false } }, { path: `${path}/versions/${version}`, data: { ...data, reason }, precondition: { exists: false } }]))) throw new HttpError(409, 'Someone else changed this note. Reload and try again.');
    await audit([{ category: 'documentation', action: 'docs.note.save', actor: c.actor, orgId: c.orgId, meta: c.meta, target: { type: 'module_doc', id: `${g.module}/${id}` }, details: `Version ${version}. ${reason}` }]); return { version };
}
async function noteHistory(c: OrgContext, g: ModuleGuide) {
    const id = str(c.body.article); if (!seen(g, audiencesOf(c, g.module)).articles.some((a) => a.id === id)) throw new HttpError(404, 'Article not found.'); const names = new Map((await orgUsers(c.orgId)).map((u) => [u.id, nameIn(u)]));
    return { versions: (await listDocs(`${notesAt(c.orgId)}/${g.module}__${id}/versions`)).map((d) => ({ version: Number(d.data.version), text: str(d.data.text), reason: str(d.data.reason), at: str(d.data.updatedAt), by: names.get(str(d.data.updatedBy)) ?? '' })).sort((a, b) => b.version - a.version) };
}

// Each module declares its own three steps, with its own right, so that the server checks it before anything is read.
export const moduleDocRoutes = {
    // For the MEMS team, in MEMS Admin.
    'POST /api/admin/docs/module/get': [staff('admin.docs.module.get', 'read', async (c) => { const g = await must(str(c.body.module)); return { ...seen(g, ['org_user', 'org_admin', 'module_admin', 'mems_user']), canWrite: false, notes: {} }; })],
    'POST /api/org/maturity/docs/get': [orgRoute('org.maturity.docs.get', 'MAT.view', async (c) => readGuide(c, await must('MAT')))],
    'POST /api/org/maturity/docs/note-save': [orgRoute('org.maturity.docs.note_save', 'MAT.view', async (c) => saveNote(c, await must('MAT')))],
    'POST /api/org/maturity/docs/history': [orgRoute('org.maturity.docs.history', 'MAT.view', async (c) => noteHistory(c, await must('MAT')))],
};
