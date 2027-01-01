import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../helpers/maintenance-register.mjs';
const { seed, snapshot } = await import('../helpers/maintenance-fixture.ts');
const { MATURITY_GUIDE } = await import('../../backend/documentation/maturityGuide.ts');
const { moduleDocRoutes } = await import('../../backend/moduleDocs.ts');
const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('every server step and every page of Organization Maturity is documented', () => {
    const steps = [...(read('backend/maturity.ts') + read('backend/maturityMore.ts') + read('backend/maturityLevers.ts') + read('backend/maturityTeam.ts') + read('backend/maturityReset.ts') + read('backend/maturityLive.ts')).matchAll(/'POST \/api\/org\/maturity\/([^']+)'/g)].map((m) => m[1]), covered = new Set(MATURITY_GUIDE.articles.flatMap((a) => a.covers ?? []));
    assert.deepEqual(steps.filter((s) => !covered.has(s)), [], 'steps without an article'); assert.deepEqual([...covered].filter((s) => !steps.includes(s)), [], 'articles about steps that are gone');
    const pages = [...read('src/org/OrganizationMaturity.tsx').match(/const NAV = \[[\s\S]*?\];/)[0].matchAll(/key: '([^']+)'/g)].map((m) => m[1]).filter((k) => k !== 'documentation'), linked = new Set(MATURITY_GUIDE.articles.flatMap((a) => a.links ?? []).map((l) => l.path.split('/')[2]));
    assert.deepEqual(pages.filter((k) => !linked.has(k)), [], 'pages without a link');
    const ids = MATURITY_GUIDE.articles.map((a) => a.id); assert.equal(new Set(ids).size, ids.length); for (const r of MATURITY_GUIDE.releases) for (const id of r.articles) assert.ok(ids.includes(id), id);
    // A how-to always has steps or a table to follow.
    for (const a of MATURITY_GUIDE.articles.filter((x) => x.group === 'howto')) assert.ok(a.body.some((b) => 'steps' in b || 'table' in b), a.id);
});
test('each reader gets only the articles for them, and notes keep every version', async () => {
    const orgId = 'docs_org', ctx = (x, body) => ({ orgId, uid: 'u1', role: 'org_user', permissions: ['MAT.view'], directPermissions: [], grants: [], testMode: false, bypassed: [], org: { data: {} }, me: null, actor: { uid: 'u1', orgId }, meta: {}, body: { ...body }, ...x });
    seed('users/u1', { orgId, firstName: 'Ann', status: 'active' }); const get = (x = {}, body = {}) => moduleDocRoutes['POST /api/org/maturity/docs/get'][0](ctx(x, body)), ids = async (x) => (await get(x)).articles.map((a) => a.id);
    const user = await ids({}); assert.ok(user.includes('answer')); for (const id of ['calendar', 'rights', 'data']) assert.equal(user.includes(id), false, id);
    const lead = await ids({ permissions: ['MAT.view', 'MAT.configure'] }); assert.ok(lead.includes('calendar')); assert.equal(lead.includes('data'), false); assert.equal((await ids({ role: 'org_super_admin' })).length, MATURITY_GUIDE.articles.length); assert.equal((await ids({ testMode: true })).length, MATURITY_GUIDE.articles.length);
    await assert.rejects(() => get({ permissions: [] }), /permission/i); assert.equal((await get()).articles.some((a) => 'covers' in a), false);
    const save = (x, body) => moduleDocRoutes['POST /api/org/maturity/docs/note-save'][0](ctx(x, { article: 'answer', text: 'Ask Joe', reason: 'First', version: 0, ...body })), admin = { role: 'org_super_admin' };
    await assert.rejects(() => save({}), /admin/); await assert.rejects(() => save(admin, { reason: '' }), /what you changed/); await save(admin); await assert.rejects(() => save(admin), /Someone else/); await save(admin, { text: 'Ask Ann', reason: 'New contact', version: 1 });
    assert.equal((await get()).notes.answer.text, 'Ask Ann'); assert.deepEqual((await moduleDocRoutes['POST /api/org/maturity/docs/history'][0](ctx({}, { article: 'answer' }))).versions.map((v) => v.reason), ['New contact', 'First']); assert.ok(snapshot(`organizations/${orgId}/module_doc_notes/MAT__answer/versions/1`));
});
