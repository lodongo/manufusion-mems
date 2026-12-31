// ---------------------------------------------------------------------------
// The words of the public website about each module, and the documentation of the modules.
// GitHub holds the first text; the database holds what is shown. Nothing on the website comes from the code itself.
//   site_content/{module}               live text, its source (github or mems) and version; draft of MEMS Admin
//   site_content/{module}/versions/{n}  every text that was live
//   module_docs/{module}                the documentation of a module, always as in GitHub
// A text that MEMS Admin changed is not overwritten by a release; the page then says that GitHub holds a newer one.
// ---------------------------------------------------------------------------
import { createHash } from 'node:crypto';
import { audit } from './audit';
import { commitChecked, getDoc, HttpError, isObj, listDocs, nowIso, str, type Doc } from './core';
import { publicRoute, staff, STAFF_ROLES, type StaffContext } from './guards';
import { SITE_ADVERTS } from './documentation/siteAdverts';
import { MATURITY_GUIDE } from './documentation/maturityGuide';
import { readAdvert, rowOf, type Advert } from '../src/shared/siteContent';
import type { ModuleGuide } from '../src/shared/moduleDocs';

const CONTENT = 'site_content', DOCS = 'module_docs', digest = (s: string) => createHash('sha256').update(s).digest('hex');
const SHIPPED: Record<string, ModuleGuide> = { MAT: MATURITY_GUIDE };
const advertOf = (json: unknown): Advert | null => { try { const r = readAdvert(JSON.parse(str(json))); return 'advert' in r ? r.advert : null; } catch { return null; } };
let kept: { at: number; rows: Doc[] } | null = null;
const fresh = () => { kept = null; };

/** After each release: new and changed texts of GitHub go into the database. A second run changes nothing. */
export async function syncSiteContent(actor = 'SYSTEM'): Promise<{ adverts: number; waiting: number; docs: number }> {
    const now = new Map((await listDocs(CONTENT)).map((d) => [d.id, d])), out = { adverts: 0, waiting: 0, docs: 0 };
    for (const [ordinal, raw] of SITE_ADVERTS.entries()) {
        const checked = readAdvert(raw); if ('problem' in checked) throw new Error(`Website text of ${raw.code}: ${checked.problem}`); const json = JSON.stringify(checked.advert), hash = digest(json), old = now.get(raw.code); if (old && old.data.githubHash === hash && old.data.ordinal === ordinal) continue;
        if (old && old.data.source === 'mems') { await commitChecked([{ path: `${CONTENT}/${raw.code}`, data: { ...old.data, githubJson: json, githubHash: hash, ordinal, updatedAt: nowIso() }, precondition: { updateTime: old.updateTime! } }]); out.waiting++; continue; }
        const version = old && old.data.githubHash !== hash ? (Number(old.data.version) || 0) + 1 : Number(old?.data.version) || 1;
        if (await commitChecked([{ path: `${CONTENT}/${raw.code}`, data: { ...(old?.data ?? {}), code: raw.code, json, source: 'github', githubJson: json, githubHash: hash, ordinal, version, publishedAt: nowIso(), publishedBy: actor, updatedAt: nowIso() }, precondition: old ? { updateTime: old.updateTime! } : { exists: false } }, ...(old && old.data.githubHash === hash ? [] : [{ path: `${CONTENT}/${raw.code}/versions/${version}`, data: { json, source: 'github', at: nowIso(), by: actor }, precondition: { exists: false } }])])) out.adverts++;
    }
    for (const [module, guide] of Object.entries(SHIPPED)) { const json = JSON.stringify(guide), hash = digest(json), old = await getDoc(`${DOCS}/${module}`); if (old?.data.hash === hash) continue; if (await commitChecked([{ path: `${DOCS}/${module}`, data: { module, json, hash, version: guide.releases[0]?.version ?? '', updatedAt: nowIso(), updatedBy: actor }, precondition: old ? { updateTime: old.updateTime! } : { exists: false } }])) out.docs++; }
    fresh(); if (out.adverts || out.docs || out.waiting) await audit([{ category: 'admin', action: 'site.content.sync', actor: { uid: actor, email: '' } as never, details: JSON.stringify(out) }]); return out;
}
/** The documentation as it is in the database. The text of this release stands in until the first synchronization. */
export async function guideOf(module: string): Promise<ModuleGuide | null> { const d = await getDoc(`${DOCS}/${module}`); if (d) try { const g = JSON.parse(str(d.data.json)) as ModuleGuide; if (g.module === module && Array.isArray(g.articles)) return g; } catch { console.warn('Documentation in the database could not be read', module); } return SHIPPED[module] ?? null; }

/** Published texts of the modules that MEMS offers. A minute old at most. */
async function live(): Promise<Doc[]> {
    if (kept && Date.now() - kept.at < 60_000) return kept.rows; const [docs, modules] = await Promise.all([listDocs(CONTENT), listDocs('modules')]), off = new Set(modules.filter((m) => m.data.enabled === false && m.data.mandatory !== true).map((m) => m.id));
    const rows = docs.filter((d) => !off.has(d.id) && d.data.hidden !== true).sort((a, b) => Number(a.data.ordinal) - Number(b.data.ordinal)); kept = { at: Date.now(), rows }; return rows;
}
const codeOf = (v: unknown) => { const c = str(v); if (!/^[A-Z]{3}$/.test(c)) throw new HttpError(400, 'Choose a module.'); return c; };
async function mustDoc(code: string) { const d = await getDoc(`${CONTENT}/${code}`); if (!d) throw new HttpError(404, 'This module has no text yet. Synchronize from GitHub first.'); return d; }
const note = (c: { actor: unknown; meta: unknown }, action: string, code: string, details: string) => audit([{ category: 'admin', action: `site.content.${action}`, actor: c.actor as never, meta: c.meta as never, target: { type: 'site_content', id: code }, details }]);

type Step = Pick<StaffContext, 'uid' | 'body' | 'actor' | 'meta'>;
/** What MEMS staff can do. The routes below add the sign-in and the role. */
export const siteContentSteps = {
    list: async (c: Step) => { const [docs, guides, modules] = await Promise.all([listDocs(CONTENT), listDocs(DOCS), listDocs('modules')]), off = new Set(modules.filter((m) => m.data.enabled === false && m.data.mandatory !== true).map((m) => m.id)); return { me: c.uid, modules: docs.sort((a, b) => Number(a.data.ordinal) - Number(b.data.ordinal)).flatMap((d) => { const a = advertOf(d.data.json); return a ? [{ ...rowOf(a), points: a.points.length, source: str(d.data.source), version: Number(d.data.version) || 1, publishedAt: str(d.data.publishedAt), draft: !!d.data.draftJson, draftBy: str(d.data.draftBy), newer: d.data.source === 'mems' && digest(JSON.stringify(a)) !== d.data.githubHash && d.data.seenHash !== d.data.githubHash, offered: !off.has(d.id), hidden: d.data.hidden === true }] : []; }), docs: guides.map((d) => ({ module: d.id, version: str(d.data.version), updatedAt: str(d.data.updatedAt) })) }; },
    get: async (c: Step) => { const d = await mustDoc(codeOf(c.body.code)); return { live: advertOf(d.data.json), draft: advertOf(d.data.draftJson), github: advertOf(d.data.githubJson), source: str(d.data.source), version: Number(d.data.version) || 1, hidden: d.data.hidden === true, draftBy: str(d.data.draftBy), draftAt: str(d.data.draftAt), mine: str(d.data.draftBy) === c.uid, revision: d.updateTime, versions: (await listDocs(`${CONTENT}/${d.id}/versions`)).map((v) => ({ version: Number(v.id), at: str(v.data.at), source: str(v.data.source) })).sort((a, b) => b.version - a.version).slice(0, 20) }; },
    draft: async (c: Step) => {
        const d = await mustDoc(codeOf(c.body.code)); if (str(c.body.revision) !== str(d.updateTime)) throw new HttpError(409, 'Someone else changed this text. Open it again.'); const old = c.body.version ? await getDoc(`${CONTENT}/${d.id}/versions/${Number(c.body.version)}`) : null;
        const checked = readAdvert(c.body.github === true ? JSON.parse(str(d.data.githubJson)) : old ? JSON.parse(str(old.data.json)) : { ...(isObj(c.body.advert) ? c.body.advert : {}), code: d.id }); if ('problem' in checked) throw new HttpError(400, checked.problem);
        if (!await commitChecked([{ path: `${CONTENT}/${d.id}`, data: { ...d.data, draftJson: JSON.stringify(checked.advert), draftBy: c.uid, draftAt: nowIso() }, precondition: { updateTime: d.updateTime! } }])) throw new HttpError(409, 'Someone else changed this text. Open it again.'); await note(c, 'draft', d.id, c.body.github === true ? 'From GitHub' : old ? `From version ${old.id}` : 'Edited'); return { ok: true };
    },
    publish: async (c: Step) => {
        const d = await mustDoc(codeOf(c.body.code)), draft = advertOf(d.data.draftJson); if (str(c.body.revision) !== str(d.updateTime)) throw new HttpError(409, 'Someone else changed this text. Open it again.'); if (!draft) throw new HttpError(409, 'There is no draft to publish.');
        // Two people for what the world reads, as soon as MEMS has two who may write.
        if (d.data.draftBy === c.uid) { const others = (await listDocs('users')).filter((u) => u.id !== c.uid && STAFF_ROLES.includes(str(u.data.role)) && u.data.role !== 'mems_support' && u.data.status !== 'disabled'); if (others.length) throw new HttpError(403, 'You wrote this draft, so a colleague publishes it.'); }
        const json = JSON.stringify(draft), version = (Number(d.data.version) || 1) + 1, { draftJson: _j, draftBy, draftAt: _a, ...rest } = d.data, source = digest(json) === d.data.githubHash ? 'github' : 'mems';
        if (!await commitChecked([{ path: `${CONTENT}/${d.id}`, data: { ...rest, json, version, source, seenHash: str(d.data.githubHash), publishedAt: nowIso(), publishedBy: c.uid }, precondition: { updateTime: d.updateTime! } }, { path: `${CONTENT}/${d.id}/versions/${version}`, data: { json, source, at: nowIso(), by: c.uid, writtenBy: str(draftBy) }, precondition: { exists: false } }])) throw new HttpError(409, 'Someone else changed this text. Open it again.'); fresh(); await note(c, 'publish', d.id, `Version ${version}`); return { version };
    },
    discard: async (c: Step) => { const d = await mustDoc(codeOf(c.body.code)), { draftJson: _j, draftBy: _b, draftAt: _a, ...rest } = d.data; if (!await commitChecked([{ path: `${CONTENT}/${d.id}`, data: rest, precondition: { updateTime: d.updateTime! } }])) throw new HttpError(409, 'Someone else changed this text. Open it again.'); await note(c, 'discard', d.id, 'Draft deleted'); return { ok: true }; },
    show: async (c: Step) => { const d = await mustDoc(codeOf(c.body.code)), hidden = c.body.show === false; if (!await commitChecked([{ path: `${CONTENT}/${d.id}`, data: { ...d.data, hidden }, precondition: { updateTime: d.updateTime! } }])) throw new HttpError(409, 'Someone else changed this text. Open it again.'); fresh(); await note(c, 'show', d.id, hidden ? 'Hidden from the website' : 'Shown on the website'); return { ok: true }; },
    sync: async (c: Step) => syncSiteContent(c.uid),
};
export const siteContentRoutes = {
    // Open to everyone, without a sign-in. Only published texts.
    'POST /api/site/modules': [publicRoute(async () => ({ modules: (await live()).flatMap((d) => { const a = advertOf(d.data.json); return a ? [rowOf(a)] : []; }) }))],
    'POST /api/site/module': [publicRoute(async (body) => {
        const code = codeOf(body.code), rows = await live(), d = rows.find((x) => x.id === code), advert = d && advertOf(d.data.json); if (!advert) throw new HttpError(404, 'This module was not found.'); const m = advert.points.length ? null : await getDoc(`modules/${code}`);
        return { advert, description: str(m?.data.description), features: Array.isArray(m?.data.features) ? m!.data.features.map(str).slice(0, 20) : [] };
    })],

    'POST /api/admin/site/content/list': [staff('admin.site.content.list', 'read', siteContentSteps.list)],
    'POST /api/admin/site/content/get': [staff('admin.site.content.get', 'read', siteContentSteps.get)],
    'POST /api/admin/site/content/draft': [staff('admin.site.content.draft', 'write', siteContentSteps.draft)],
    'POST /api/admin/site/content/publish': [staff('admin.site.content.publish', 'write', siteContentSteps.publish)],
    'POST /api/admin/site/content/discard': [staff('admin.site.content.discard', 'write', siteContentSteps.discard)],
    'POST /api/admin/site/content/show': [staff('admin.site.content.show', 'write', siteContentSteps.show)],
    'POST /api/admin/site/content/sync': [staff('admin.site.content.sync', 'write', siteContentSteps.sync)],
};
