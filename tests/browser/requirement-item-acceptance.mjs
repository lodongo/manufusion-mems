import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const categories = {
    material: [{ code: 'M', name: 'Mechanical spares', subcategories: [{ code: 'S', name: 'Bearings' }] }],
    service: [{ code: 'SV', name: 'Maintenance services', subcategories: [{ code: 'REPAIR', name: 'Repairs' }] }],
    asset: [{ code: 'A', name: 'Equipment', subcategories: [{ code: 'PUMP', name: 'Pumps' }] }],
};
const options = {
    kinds: Object.entries(categories).map(([kind, cats]) => ({ kind, label: kind, categories: cats })),
    approver: { title: '', position: '', holders: 1, problem: '' }, can: {}, limits: { lines: 20, files: 5, fileKb: 450 },
    units: [{ code: 'COUNT', name: 'Count', units: [{ code: 'EA', label: 'Each', symbol: 'ea' }] }],
    costCenterTree: [{ id: 'CC1', parentId: '', level: 'cost_center', code: 'CC1', name: 'Maintenance', selectable: true }],
    glTree: [], last: { costCenterId: 'CC1', glCode: '', glName: '' }, currency: 'KES', urgencies: ['low', 'medium', 'high'],
    policy: { directToCostCenters: true },
};
const existing = {
    no: 10, type: 'material', categoryCode: 'M', categoryName: 'Mechanical spares', subcategoryCode: 'S', subcategoryName: 'Bearings',
    familyCode: 'F', itemCode: 'BRG-01', itemName: 'Bearing', requirement: 'Bearing for conveyor', technical: 'Existing technical notes',
    attributes: {}, quantity: 2, uomCategoryCode: 'COUNT', uomCode: 'EA', dateRequired: '2099-01-01', urgency: 'medium',
    budget: null, costCenterId: 'CC1', costCenterCode: 'CC1', costCenterName: 'Maintenance', glCode: '6000', glName: 'Repairs', source: 'catalogue',
};

async function installRoutes(page, saved) {
    await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.hostname !== '127.0.0.1') return route.abort();
        if (!url.pathname.startsWith('/api/org/procurement/req/')) return route.continue();
        const body = route.request().postDataJSON();
        const endpoint = url.pathname.split('/req/')[1];
        let result;
        if (endpoint === 'options') result = options;
        else if (endpoint === 'get') result = { id: 'REQ000000012', title: 'Fictional requirement', lines: page.url().includes('edit=1') ? [existing] : [], attachments: [], can: { edit: true } };
        else if (endpoint === 'tree') result = { families: [{ code: 'F', name: 'Rolling bearings' }], items: [{ code: 'BRG-01', name: 'Bearing', familyCode: 'F' }] };
        else if (endpoint === 'spec') result = { code: body.itemCode, name: 'Bearing', categoryCode: 'M', subcategoryCode: 'S', familyCode: 'F', attributes: [], adopted: true };
        else if (endpoint === 'warehouses') result = { items: [{ id: 'W1', code: 'W1', name: 'Main warehouse', matches: true }] };
        else if (endpoint === 'warehouse/materials') result = { items: [{ code: 'MAT-1', name: 'Stocked bearing' }] };
        else if (endpoint === 'masters') result = { items: [{ code: 'BRG-01', name: 'Bearing' }] };
        else if (endpoint === 'account') result = { code: '6000', name: 'Repairs', why: 'Configured by Finance', open: 1 };
        else if (endpoint === 'item/save') { saved.push(body); result = { no: 10, missing: [] }; }
        else throw new Error(`Unexpected fixture request: ${endpoint}`);
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(result) });
    });
}

async function choose(page, selector, name) {
    await page.locator(selector).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('option', { name, exact: true }).click();
    await dialog.getByRole('button', { name: 'Confirm selection' }).click();
}

const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
try {
    for (const theme of ['daylight', 'emerald', 'ocean']) for (const width of [360, 390, 768, 1280, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 800 } });
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await installRoutes(page, []);
        await page.goto(`http://127.0.0.1:4173/tests/browser/requirement-item-fixture.html?theme=${theme}`);
        const headings = page.locator('main section > div h2');
        await headings.first().waitFor();
        assert.deepEqual(await headings.allTextContents(), ['What do you need?', 'Category', 'How do you identify it?']);
        const metrics = await page.evaluate(() => {
            const choices = [...document.querySelectorAll('[role="radio"]')].map(e => ({ width: e.getBoundingClientRect().width, height: e.getBoundingClientRect().height, scroll: e.scrollWidth, client: e.clientWidth }));
            const identify = [...document.querySelectorAll('h2')].find(e => e.textContent === 'How do you identify it?').getBoundingClientRect();
            return { width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth, choices, identifyTop: identify.top, height: innerHeight };
        });
        assert.ok(metrics.scroll <= metrics.width + 1, `page overflow at ${theme}/${width}`);
        assert.ok(metrics.choices.every(c => c.height >= 44 && c.scroll <= c.client + 1), `unusable choice at ${theme}/${width}: ${JSON.stringify(metrics.choices)}`);
        assert.ok(metrics.identifyTop < metrics.height, `third section not visible at ${theme}/${width}`);
        if (theme === 'daylight' && width === 390) {
            await page.getByRole('button', { name: 'Next', exact: true }).click();
            assert.ok(await page.getByRole('alert').filter({ hasText: 'Choose a category and subcategory' }).first().isVisible());
            assert.ok(await page.getByText('Say what is required (at least 3 characters).').first().isVisible());
        }
        assert.deepEqual(errors, []);
        await page.close();
    }

    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    const saved = [];
    await installRoutes(page, saved);
    await page.goto('http://127.0.0.1:4173/tests/browser/requirement-item-fixture.html?theme=daylight&edit=1');
    await page.getByRole('heading', { name: 'How do you identify it?' }).waitFor();
    await page.locator('#item-entry').waitFor();
    assert.match(await page.locator('#item-entry').innerText(), /Bearing/);
    await page.getByRole('radio', { name: /^Catalogue/ }).click();
    assert.match(await page.locator('#item-entry').innerText(), /Bearing/, 'tapping the selected option keeps the existing item');
    assert.equal(await page.locator('#item-req').inputValue(), 'Bearing for conveyor');

    await page.getByRole('radio', { name: /^Warehouse/ }).click();
    await choose(page, '#item-source-wh', 'Main warehouse (W1)');
    await page.getByPlaceholder('Type at least 2 characters').fill('bearing');
    await page.getByRole('button', { name: /Stocked bearing/ }).click();
    assert.ok(await page.getByText('Selected: Stocked bearing').isVisible());
    await page.getByRole('radio', { name: /^Warehouse/ }).click();
    assert.ok(await page.getByText('Selected: Stocked bearing').isVisible(), 'tapping the selected warehouse keeps the material');

    await page.getByRole('radio', { name: /^Describe it/ }).click();
    assert.equal(await page.locator('#item-req').inputValue(), 'Bearing for conveyor');
    await page.getByRole('radio', { name: /^Service/ }).click();
    assert.equal(await page.getByRole('radio', { name: /^Warehouse/ }).count(), 0);
    await choose(page, '#item-cat', 'Maintenance services');
    await choose(page, '#item-sub', 'Repairs');
    await page.locator('#item-req').fill('Repair the conveyor bearing');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.locator('#item-date').fill('2099-01-01');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'Change GL account' }).waitFor();
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await page.getByRole('heading', { name: 'Technical notes' }).waitFor();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].type, 'service');
    assert.equal(saved[0].source, 'description');
    assert.equal(saved[0].categoryCode, 'SV');
    assert.equal(saved[0].subcategoryCode, 'REPAIR');
    assert.equal(saved[0].requirement, 'Repair the conveyor bearing');
    assert.equal(saved[0].materialId, '');
    assert.equal(saved[0].itemCode, '');
    await page.close();
    console.log('Purchase item: three sections, responsive themes, source choices, existing data and save passed.');
} finally {
    await browser.close();
}
