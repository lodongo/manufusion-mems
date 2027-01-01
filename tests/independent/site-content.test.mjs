import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import '../helpers/maintenance-register.mjs';
const { seed, snapshot } = await import('../helpers/maintenance-fixture.ts');
const { siteContentRoutes: routes, siteContentSteps, syncSiteContent } = await import('../../backend/siteContent.ts');
const { SITE_ADVERTS } = await import('../../backend/documentation/siteAdverts.ts');
const { readAdvert, ADVERT_ICONS } = await import('../../src/shared/siteContent.ts');
const root = new URL('../../', import.meta.url), admin = (name, body, uid = 'm1') => siteContentSteps[name]({ uid, body, actor: { uid, email: uid + '@manufusion.com' }, meta: {} });

test('the website texts are sound, name what the catalog holds, and point to pictures that exist', () => {
    const catalog = JSON.parse(readFileSync(new URL('backend/maturityCatalog.json', root), 'utf8')), first = catalog.programs[0].criteria, text = JSON.stringify(SITE_ADVERTS);
    for (const a of SITE_ADVERTS) { const r = readAdvert(a); assert.ok('advert' in r, `${a.code}: ${r.problem}`); assert.ok(ADVERT_ICONS.includes(a.icon)); for (const p of [a, ...a.points]) if (p.picture) assert.ok(existsSync(new URL('public/site/' + p.picture.file, root)), p.picture.file); }
    assert.equal(new Set(SITE_ADVERTS.map((a) => a.code)).size, SITE_ADVERTS.length); assert.match(text, new RegExp(`hold ${first.length} criteria over eight themes.*asks for ${first.filter((c) => c.stage === 'ESTABLISH').length},`)); assert.doesNotMatch(text, /certified by|approved by ISO|guarantee|#1|world.?s best/i);
    for (const bad of [{ line: '<b>x</b>' }, { line: 'https://x.y' }, { code: 'x' }, { picture: { file: '../secret.png', alt: 'x' } }]) assert.ok('problem' in readAdvert({ ...SITE_ADVERTS[0], ...bad }), JSON.stringify(bad));
});
test('GitHub fills the database once, an own text stays, and two people publish', async () => {
    seed('users/m1', { role: 'mems_admin', status: 'active' }); seed('users/m2', { role: 'mems_admin', status: 'active' }); seed('modules/PAY', { enabled: false, description: 'x' });
    assert.equal((await syncSiteContent()).adverts, SITE_ADVERTS.length); assert.equal((await syncSiteContent()).adverts, 0); assert.equal(JSON.parse(snapshot('module_docs/MAT').data.json).module, 'MAT');
    const open = async () => (await routes['POST /api/site/modules'][0]({ body: {} })), read = async (r) => (r?.body ? JSON.parse(r.body) : r); const list = (await read(await open())).modules; assert.equal(list[0].code, 'MAT'); assert.equal(list.some((m) => m.code === 'PAY'), false, 'a module that is off is not advertised');
    let d = await admin('get', { code: 'MAT' }); await assert.rejects(() => admin('draft', { code: 'MAT', revision: d.revision, advert: { ...d.live, line: '<script>' } }), /not allowed/); await admin('draft', { code: 'MAT', revision: d.revision, advert: { ...d.live, line: 'A new line' } });
    d = await admin('get', { code: 'MAT' }); assert.notEqual(d.live.line, 'A new line'); await assert.rejects(() => admin('publish', { code: 'MAT', revision: d.revision }), /colleague publishes/); await admin('publish', { code: 'MAT', revision: d.revision }, 'm2');
    d = await admin('get', { code: 'MAT' }); assert.equal(d.live.line, 'A new line'); assert.equal(d.source, 'mems'); assert.equal(d.version, 2); assert.equal((await syncSiteContent()).adverts, 0, 'a release does not overwrite it'); assert.ok(snapshot('site_content/MAT/versions/1'));
});
