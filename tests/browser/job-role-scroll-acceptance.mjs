import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const role = { code: 'ROL_000005', title: 'Fictional manufacturing manager', description: '', parentCode: '', operatingLevel: 'site', securityRoles: [], coreSkills: [], jobGradeByLegalEntity: {}, staffingPlan: [{ nodeId: 'SITE1', enabled: true, required: 1 }] };
const place = { code: '1120-001', name: 'Fictional executive role', area: 'LEAD', edu: '4', licence: false, hazard: false, level: 'EXC', cls: 'GOVN', adopted: true };
const groups = [{ code: '11', name: 'Managers' }, { code: '1120', name: 'Executive roles', on: true, total: 1, used: 1 }];
async function mockApi(page, saves) {
    await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.hostname !== '127.0.0.1') return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        const body = route.request().postDataJSON() ?? {};
        let data;
        if (url.pathname === '/api/org/positions/list') data = { positions: [role], design: { mode: 'standard', names: [] }, roleOptions: [], scopeNodes: [{ id: 'SITE1', code: 'SITE1', name: 'Fictional site', level: 'site', status: 'active', roleCodes: [role.code] }] };
        else if (url.pathname === '/api/org/positions/staffing') data = { counts: [{ nodeId: 'SITE1', filled: 1, temporary: 0, employees: [] }], asOf: '2026-12-27' };
        else if (url.pathname === '/api/org/standard-roles/home') data = { groups, jobRoles: [{ code: role.code, title: role.title, places: [] }] };
        else if (url.pathname === '/api/org/standard-roles/suggest') data = { rows: [{ best: [place] }], version: 0 };
        else if (url.pathname === '/api/org/standard-roles/profile') data = { role: place, profile: null };
        else if (url.pathname === '/api/org/positions/job-grades') data = { entities: [{ id: 'LE1', name: 'Fictional entity', grades: [{ code: 'JG09', rank: 9, title: 'Executive' }] }], levels: [{ code: 'BACHELOR', name: 'Bachelor degree', rank: 5 }] };
        else if (url.pathname === '/api/org/reference/skills') data = { ready: true, skills: [] };
        else if (url.pathname === '/api/org/positions/save') { saves.push(body); data = { code: role.code }; }
        else throw new Error(`Unexpected fixture request: ${url.pathname}`);
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
}
async function choose(page, selector, label) {
    await page.locator(selector).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('option', { name: label }).click();
    await sheet.getByRole('button', { name: 'Confirm selection' }).click();
}
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
try {
    for (const theme of ['daylight', 'emerald']) for (const width of [360, 390, 768, 1280]) {
        const page = await browser.newPage({ viewport: { width, height: 800 } });
        const errors = [], saves = []; page.on('pageerror', e => errors.push(e.message));
        await mockApi(page, saves);
        await page.goto(`http://127.0.0.1:4173/tests/browser/job-role-fixture.html?theme=${theme}`);
        await page.getByText('Not placed yet').waitFor();
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.getByRole('button', { name: 'Configure role' }).click();
        const heading = page.getByText('Edit ROL_000005', { exact: true }); await heading.waitFor();
        assert.ok(await heading.isVisible(), `form did not open at ${theme}/${width}`);
        const top = await heading.boundingBox(); assert.ok(top && top.y >= 50 && top.y < 180, `form did not start at the top at ${theme}/${width}: ${JSON.stringify(top)}`);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const save = page.getByRole('button', { name: 'Save job role' }); await save.waitFor();
        const box = await save.boundingBox(), footer = await page.locator('[data-fixture-footer]').boundingBox();
        assert.ok(box && footer && box.y + box.height <= footer.y, `save is hidden behind the footer at ${theme}/${width}`);
        const size = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, page: document.documentElement.scrollWidth, scroll: window.scrollY }));
        assert.ok(size.page <= size.viewport + 1 && size.scroll > 0, `page did not scroll correctly at ${theme}/${width}: ${JSON.stringify(size)}`);
        if (theme === 'daylight' && width === 390) {
            await page.getByRole('button', { name: /Choose the universal role/ }).click();
            const dialog = page.getByRole('dialog'); await dialog.getByRole('checkbox', { name: /Fictional executive role/ }).click();
            await dialog.getByRole('button', { name: 'Use this role' }).click();
            await page.getByText('Usual for this universal role: Degree or higher.').waitFor();
            await choose(page, '#pos-job-grade-LE1', /Grade 9.*Executive.*JG09/);
            await choose(page, '#pos-min-education', /Bachelor degree.*Rank 5/);
            await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/org/positions/save')), save.click()]);
            assert.equal(saves.length, 1); assert.deepEqual(saves[0].standardRoles, [place.code]);
            assert.equal(saves[0].jobGradeByLegalEntity.LE1, 'JG09'); assert.equal(saves[0].minEducation, 'BACHELOR');
        }
        assert.deepEqual(errors, []); await page.close();
    }
    console.log('Job-role edit and mobile scrolling passed.');
} finally { await browser.close(); }
