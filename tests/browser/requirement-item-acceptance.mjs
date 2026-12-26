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
    starts: { 'material|M': { direct: true, modules: ['MNT'], subs: {} }, 'service|SV': { direct: true, modules: ['MNT'], subs: {} } }, startModules: ['MNT', 'INV', 'PRJ'],
};
const existing = {
    no: 10, type: 'material', categoryCode: 'M', categoryName: 'Mechanical spares', subcategoryCode: 'S', subcategoryName: 'Bearings',
    familyCode: 'F', itemCode: 'BRG-01', itemName: 'Bearing', requirement: 'Bearing for conveyor', technical: 'Existing technical notes',
    attributes: {}, quantity: 2, uomCategoryCode: 'COUNT', uomCode: 'EA', dateRequired: '2099-01-01', urgency: 'medium',
    budget: null, costCenterId: 'CC1', costCenterCode: 'CC1', costCenterName: 'Maintenance', glCode: '6000', glName: 'Repairs', source: 'catalogue',
};

async function installRoutes(page, saved, finance = null) {
    await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.hostname !== '127.0.0.1') return route.abort();
        if (!url.pathname.startsWith('/api/org/procurement/req/') && !url.pathname.startsWith('/api/org/fin/')) return route.continue();
        const body = route.request().postDataJSON();
        const endpoint = url.pathname.startsWith('/api/org/fin/') ? `fin/${url.pathname.split('/fin/')[1]}` : url.pathname.split('/req/')[1];
        let result;
        if (endpoint === 'options') result = options;
        else if (endpoint === 'get') result = { id: 'REQ000000012', title: 'Fictional requirement', scope: page.url().includes('service=1') ? { kind: 'service', type: 'service', categoryCode: 'SV', categoryName: 'Maintenance services', investment: null, project: null } : { kind: 'material', type: 'material', categoryCode: 'M', categoryName: 'Mechanical spares', investment: null, project: null }, lines: page.url().includes('edit=1') ? [existing] : [], attachments: [], can: { edit: true } };
        else if (endpoint === 'tree') result = { families: [{ code: 'F', name: 'Rolling bearings' }], items: [{ code: 'BRG-01', name: 'Bearing', familyCode: 'F' }] };
        else if (endpoint === 'spec') result = { code: body.itemCode, name: 'Bearing', categoryCode: 'M', subcategoryCode: 'S', familyCode: 'F', attributes: [], adopted: true };
        else if (endpoint === 'warehouses') result = { items: [{ id: 'W1', code: 'W1', name: 'Main warehouse', matches: true }] };
        else if (endpoint === 'materials/find') result = { items: [{ code: 'MAT-1', name: 'Stocked bearing', subcategoryCode: 'S' }] };
        else if (endpoint === 'materials/match') result = { ready: true, forced: 99, warehouse: false, hits: [], choices: { warehouses: [], conditions: [], proposed: '' } };
        else if (endpoint === 'masters') result = { items: [{ code: 'BRG-01', name: 'Bearing' }] };
        else if (endpoint === 'account') result = finance && body.type === 'material'
            ? { code: finance.approved ? '10305020' : '10304070', name: finance.approved ? 'MRO Spare Parts - General' : 'Office Supplies Inventory', why: 'Stock account', fixed: true, finance: true, open: 2, leId: 'LE1', leCode: 'LE1', leName: 'Fictional entity' }
            : { code: '6000', name: 'Repairs', why: 'Configured by Finance', open: 1 };
        else if (endpoint === 'item/save') { saved.push(body); result = { no: 10, missing: [] }; }
        else if (endpoint === 'fin/mapping/get') {
            if (finance.denied) return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'No Finance access in this legal entity.' }) });
            result = { mapping: finance.mapping, accounts: [{ code: '10304070', name: 'Office Supplies Inventory', statement: 'BS' }, { code: '10305020', name: 'MRO Spare Parts - General', statement: 'BS' }], categories: [{ code: 'M', name: 'Mechanical spares' }], can: { mapping_manage: finance.canManage !== false }, pending: finance.request && !finance.approved ? [{ id: 'FCR00000001', title: 'Account mapping', makerName: 'Fixture user' }] : [] };
        }
        else if (endpoint === 'fin/mapping/propose') { finance.proposal = body; finance.request = true; result = { id: 'FCR00000001' }; }
        else if (endpoint === 'fin/requests/get') result = { id: 'FCR00000001', leCode: 'LE1', leName: 'Fictional entity', type: 'mapping.save', typeLabel: 'Account mapping', title: 'Inventory account', summary: 'Mechanical spares: office supplies to MRO spares', reason: 'Correct the inventory account', status: finance.approved ? 'approved' : 'pending', amount: null, makerName: 'Fixture user', createdAt: '2026-12-26', payload: {}, steps: [{ level: 'A', title: 'Approver', positionTitle: 'Finance approver', status: finance.approved ? 'approved' : 'pending', byName: '', at: '', note: '' }], history: [], canDecide: !finance.approved, testOverride: true, canWithdraw: !finance.approved, next: null };
        else if (endpoint === 'fin/requests/decide') { finance.approved = true; finance.mapping = { ...finance.proposal.mapping, version: 2 }; result = { status: 'approved' }; }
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
        assert.deepEqual(await headings.allTextContents(), ['Subcategory', 'How do you identify it?']);
        const metrics = await page.evaluate(() => {
            const choices = [...document.querySelectorAll('[role="radio"]')].map(e => ({ width: e.getBoundingClientRect().width, height: e.getBoundingClientRect().height, scroll: e.scrollWidth, client: e.clientWidth }));
            const identify = [...document.querySelectorAll('h2')].find(e => e.textContent === 'How do you identify it?').getBoundingClientRect();
            return { width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth, choices, identifyTop: identify.top, height: innerHeight };
        });
        assert.ok(metrics.scroll <= metrics.width + 1, `page overflow at ${theme}/${width}`);
        assert.ok(metrics.choices.every(c => c.height >= 44 && c.scroll <= c.client + 1), `unusable choice at ${theme}/${width}: ${JSON.stringify(metrics.choices)}`);
        assert.ok(metrics.identifyTop < metrics.height, `second section not visible at ${theme}/${width}`);
        if (theme === 'daylight' && width === 390) {
            await page.getByRole('button', { name: 'Next', exact: true }).click();
            assert.ok(await page.getByRole('alert').filter({ hasText: 'Choose the subcategory' }).first().isVisible());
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

    await page.getByRole('radio', { name: /^Registered material/ }).click();
    await page.getByPlaceholder('Type at least 2 characters').fill('bearing');
    await page.getByRole('button', { name: /Stocked bearing/ }).click();
    assert.ok(await page.getByText('Selected: Stocked bearing').isVisible());
    await page.getByRole('radio', { name: /^Registered material/ }).click();
    assert.ok(await page.getByText('Selected: Stocked bearing').isVisible(), 'tapping the selected option keeps the material');
    assert.equal(await page.getByRole('radio', { name: /^Describe it/ }).count(), 0, 'a material is never bought from a description');
    assert.equal(await page.locator('#item-req').inputValue(), 'Bearing for conveyor');

    await page.goto('about:blank');
    await page.goto('http://127.0.0.1:4173/tests/browser/requirement-item-fixture.html?theme=daylight&service=1');
    await choose(page, '#item-sub', 'Repairs');
    assert.equal(await page.getByRole('radio', { name: /^Registered material/ }).count(), 0);
    await page.getByRole('radio', { name: /^Describe it/ }).click();
    await page.locator('#item-req').fill('Repair the conveyor bearing');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.locator('#item-date').fill('2099-01-01');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'Change GL account' }).waitFor();
    await page.getByRole('button', { name: 'Save item' }).click();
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

    const inventoryState = () => ({ approved: false, request: false, mapping: { roles: { INVENTORY: '10304070' }, byCategory: {}, rules: [], version: 1 } });
    async function openInventorySetup(page) {
        await page.getByRole('heading', { name: 'How do you identify it?' }).waitFor();
        await page.getByRole('button', { name: 'Next', exact: true }).click();
        await page.getByRole('button', { name: 'Next', exact: true }).click();
        await page.getByRole('button', { name: 'Change inventory account' }).click();
    }
    for (const theme of ['daylight', 'emerald', 'ocean']) for (const width of [360, 390, 768, 1280, 1440]) {
        const p = await browser.newPage({ viewport: { width, height: 800 } });
        const errors = [];
        p.on('pageerror', e => errors.push(e.message));
        await installRoutes(p, [], inventoryState());
        await p.goto(`http://127.0.0.1:4173/tests/browser/requirement-item-fixture.html?theme=${theme}&edit=1&inventory=1`);
        await openInventorySetup(p);
        await p.getByRole('heading', { name: 'Where this account is set' }).waitFor();
        assert.ok(await p.getByText('10304070 Office Supplies Inventory').isVisible());
        assert.ok(await p.getByText('The current account is for office supplies.', { exact: false }).isVisible());
        assert.ok(await p.getByRole('button', { name: 'Review and propose' }).isDisabled());
        const metrics = await p.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
        assert.ok(metrics.scroll <= metrics.width + 1, `mapping page overflow at ${theme}/${width}`);
        assert.deepEqual(errors, []);
        await p.close();
    }

    const fin = inventoryState();
    const p = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await installRoutes(p, [], fin);
    await p.goto('http://127.0.0.1:4173/tests/browser/requirement-item-fixture.html?theme=daylight&edit=1&inventory=1');
    await p.getByRole('heading', { name: 'How do you identify it?' }).waitFor();
    await p.locator('#item-req').fill('Bearing for the filler conveyor');
    await p.getByRole('button', { name: 'Next', exact: true }).click();
    await p.locator('#item-qty').fill('3');
    await p.getByRole('button', { name: 'Next', exact: true }).click();
    await p.getByRole('button', { name: 'Change inventory account' }).click();
    await p.locator('#inventory-account-choice').click();
    await p.getByRole('dialog').getByRole('option', { name: /10305020.*MRO Spare Parts - General/ }).click();
    await p.getByRole('dialog').getByRole('button', { name: 'Confirm selection' }).click();
    await p.getByRole('button', { name: 'Review and propose' }).click();
    let dialog = p.getByRole('dialog');
    await dialog.getByLabel('Reason').fill('Correct the MRO inventory account');
    await dialog.getByRole('button', { name: 'Propose change' }).click();
    await p.getByRole('button', { name: /FCR00000001/ }).click();
    assert.equal(fin.proposal.leId, 'LE1');
    assert.equal(fin.proposal.expectedVersion, 1);
    assert.equal(fin.proposal.mapping.byCategory.M.INVENTORY, '10305020');
    assert.equal(fin.proposal.mapping.roles.INVENTORY, '10304070', 'the unrelated overall default is preserved');
    await p.getByRole('button', { name: 'Approve (test override)' }).click();
    dialog = p.getByRole('dialog');
    await dialog.getByLabel('I have checked what this request changes or posts and I approve it.').check();
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await p.getByText('Approved.', { exact: true }).waitFor();
    await p.getByRole('button', { name: 'Back', exact: true }).click();
    await p.getByText('10305020 MRO Spare Parts - General').waitFor();
    await p.getByRole('button', { name: 'Back', exact: true }).click();
    await p.getByText('MRO Spare Parts - General', { exact: false }).first().waitFor();
    await p.getByRole('button', { name: /Step 1: What/ }).click();
    assert.equal(await p.locator('#item-req').inputValue(), 'Bearing for the filler conveyor', 'the unsaved description survives the round trip');
    await p.getByRole('button', { name: 'Next', exact: true }).click();
    assert.equal(await p.locator('#item-qty').inputValue(), '3', 'the unsaved quantity survives the round trip');
    await p.close();

    const fresh = inventoryState();
    const newItem = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await installRoutes(newItem, [], fresh);
    await newItem.goto('http://127.0.0.1:4173/tests/browser/requirement-item-fixture.html?theme=daylight&inventory=1');
    await choose(newItem, '#item-sub', 'Bearings');
    await choose(newItem, '#item-entry', 'Bearing (BRG-01)');
    await newItem.locator('#item-req').fill('New filler bearing');
    await newItem.getByRole('button', { name: 'Next', exact: true }).click();
    await choose(newItem, '#item-uomcat', 'Count');
    await choose(newItem, '#item-uom', 'Each (ea)');
    await newItem.locator('#item-qty').fill('4');
    await newItem.locator('#item-date').fill('2099-01-01');
    await newItem.getByRole('button', { name: 'Next', exact: true }).click();
    await newItem.getByRole('button', { name: 'Change inventory account' }).click();
    await newItem.getByRole('heading', { name: 'Where this account is set' }).waitFor();
    await newItem.getByRole('button', { name: 'Back', exact: true }).click();
    await newItem.getByRole('button', { name: /Step 1: What/ }).click();
    assert.equal(await newItem.locator('#item-req').inputValue(), 'New filler bearing', 'a new unsaved item is retained');
    await newItem.getByRole('button', { name: 'Next', exact: true }).click();
    assert.equal(await newItem.locator('#item-qty').inputValue(), '4');
    await newItem.close();

    const blocked = inventoryState(); blocked.denied = true;
    const denied = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await installRoutes(denied, [], blocked);
    await denied.goto('http://127.0.0.1:4173/tests/browser/requirement-item-fixture.html?theme=daylight&edit=1&inventory=1');
    await openInventorySetup(denied);
    await denied.getByText('No Finance access in this legal entity.').waitFor();
    await denied.getByRole('button', { name: 'Back', exact: true }).click();
    await denied.getByRole('button', { name: 'Change inventory account' }).waitFor();
    await denied.close();
    console.log('Purchase item: subcategory, identification, responsive themes, source choices, existing data and save passed.');
} finally {
    await browser.close();
}
