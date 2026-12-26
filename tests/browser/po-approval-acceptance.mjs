import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const id = 'PO00000001-V1';
const startedAt = '2026-12-26T09:00:00Z';
const step = { level: 'L1', title: 'Manager', positionTitle: 'Manager', status: 'pending', byName: '', at: '', note: '' };
const initial = (approve = false) => ({
    id, number: id, baseNumber: 'PO00000001', ver: 1, status: approve ? 'pending_approval' : 'draft', statusLabel: approve ? 'Pending approval' : 'Draft',
    vendorName: 'Fictional Pump Supplier', vendorEmail: '', currency: 'KES', orgCurrency: 'KES', total: 100, baseTotal: 100, grandTotal: 100,
    poType: 'material', poTypeLabel: 'Materials', ownerName: 'Buyer', ownerUid: 'BUYER', createdByName: 'Buyer', mine: !approve,
    waitingFor: approve ? 'L1' : '', approveWhy: '', ageDays: 0, rev: 2, lines: [{ no: 10, itemName: 'Pump', quantity: 1, unit: 'EA', unitPrice: 100, netUnitPrice: 100, total: 100, costCenterId: 'CC1', costCenterCode: 'CC1', glCode: '1000' }],
    buy: { typeCode: '', typeLabel: '', sourceLabel: '', method: '' }, supplier: { state: '', label: '' }, versions: [{ id, ver: 1, current: true }], changes: [], deliveries: [], receipts: [], requisitions: [], charges: [], history: [],
    validation: { at: '', byName: '', rev: 0, current: false, fails: 0, warns: 0, checks: [], ackReason: '' },
    approval: { amount: 100, steps: approve ? [step] : [], startedAt, authorityVersion: 1, declarations: [] },
    can: { validate: !approve, confirm: false, approve, edit: false }, test: false, testSwitch: false,
});
const checks = [...Array.from({ length: 32 }, (_, n) => ({ group: 'Procurement', code: `pass.${n}`, label: `Passed check ${n + 1}`, result: 'pass', detail: 'This check is complete.' })),
    { group: 'Supplier', code: 'vendor.documents', label: 'Supplier documents are current', result: 'fail', detail: 'Expired: Tax certificate. Update the supplier record.' }];

async function mock(page, po, events, gate, validation = { fails: 1, warns: 0, checks }) {
    await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.hostname !== '127.0.0.1') return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        const body = route.request().postDataJSON();
        const path = url.pathname.split('/api/org/procurement/')[1];
        let result;
        if (path === 'orders/get') result = po;
        else if (path === 'purchases/where') result = { id: 'REQ000000001', stage: 3, state: 'Order being prepared', who: 'Buyer', done: false, stopped: false, emergency: false };
        else if (path === 'orders/validate') {
            events.push({ path, body });
            if (gate) await gate;
            po.validation = { at: '2026-12-26T10:31:00Z', byName: 'Buyer', rev: 2, current: true, ...validation, ackReason: '' };
            if (!validation.fails) { po.status = 'validated'; po.statusLabel = 'Validated'; po.can.confirm = true; }
            result = { fails: validation.fails, warns: validation.warns };
        } else if (path === 'orders/approve') {
            events.push({ path, body });
            po.approval.steps = [{ ...step, status: 'approved', byName: 'Approver', at: startedAt, interestDeclaration: { value: 'none', uid: 'APPROVER', name: 'Approver', at: startedAt, rev: 2 } }];
            po.can.approve = false; po.status = 'open'; po.statusLabel = 'Open'; result = { ok: true };
        } else if (path === 'orders/interest') {
            events.push({ path, body });
            po.approval.declarations = [{ uid: 'APPROVER', name: 'Approver', at: startedAt, orderId: id, level: 'L1', value: 'declared', note: body.note }];
            po.can.approve = false; po.approveWhy = 'You declared an interest in this order.'; result = { ok: true };
        } else return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: `Unexpected fixture request ${path}` }) });
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(result) });
    });
}

const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
try {
    {
        const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
        const events = []; await mock(page, initial(true), events);
        await page.goto('http://127.0.0.1:4173/tests/browser/po-approval-fixture.html?theme=daylight&action=approve');
        await page.getByRole('dialog', { name: 'Declaration of interest' }).waitFor();
        assert.equal(events.length, 0, 'the quick link opens the approval process without making a decision');
        await page.close();
    }
    {
        const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
        const events = []; await mock(page, initial(true), events);
        await page.goto('http://127.0.0.1:4173/tests/browser/po-approval-fixture.html?theme=daylight&action=reject');
        await page.getByRole('dialog', { name: `Reject ${id}` }).waitFor();
        assert.equal(events.length, 0, 'the reject shortcut opens the reason and confirmation without rejecting');
        await page.close();
    }
    for (const theme of ['daylight', 'emerald', 'ocean']) for (const width of [360, 390, 768, 1280, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 800 } });
        const errors = []; page.on('pageerror', e => errors.push(e.message));
        const events = []; let release; const gate = new Promise(resolve => { release = resolve; });
        await mock(page, initial(), events, gate);
        await page.goto(`http://127.0.0.1:4173/tests/browser/po-approval-fixture.html?theme=${theme}`);
        const button = page.getByRole('button', { name: 'Check and submit' });
        await button.waitFor(); await button.click();
        await page.getByRole('status').filter({ hasText: 'Checking this order' }).waitFor();
        assert.equal(await page.getByRole('button', { name: 'Checking…' }).isDisabled(), true);
        assert.equal(events.filter(e => e.path === 'orders/validate').length, 1);
        release();
        await page.getByRole('heading', { name: 'Fix 1 check before submitting' }).waitFor();
        assert.ok(await page.getByText('Expired: Tax certificate. Update the supplier record.', { exact: false }).isVisible());
        assert.match(await page.getByRole('tab', { name: /Validation/ }).innerText(), /Validation\s*1/);
        assert.ok(!/33/.test(await page.getByRole('tab', { name: /Validation/ }).innerText()));
        const headings = await page.locator('main section h2').allTextContents();
        assert.ok(headings.indexOf('Fix 1 check before submitting') < headings.indexOf('Procurement'), 'failure precedes passed checks');
        assert.ok(await page.getByText('Passed check 1', { exact: false }).first().isVisible());
        const metrics = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth, icon: getComputedStyle(document.querySelector('svg[aria-label="Passed"]')).color, brand: getComputedStyle(document.querySelector('[role="tab"][aria-selected="true"]')).backgroundColor }));
        assert.ok(metrics.scroll <= metrics.width + 1, `page overflow ${theme}/${width}`);
        assert.notEqual(metrics.icon, metrics.brand, `passed check uses brand colour ${theme}/${width}`);
        assert.deepEqual(errors, []); await page.close();
    }

    // Warnings must be labelled as warnings, and confirmation still asks for a reason.
    {
        const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
        const events = [], po = initial();
        await mock(page, po, events, null, { fails: 0, warns: 1, checks: [{ group: 'Supplier', code: 'vendor.scope', label: 'Supplier category', result: 'warn', detail: 'Review supplier scope.' }] });
        await page.goto('http://127.0.0.1:4173/tests/browser/po-approval-fixture.html?theme=daylight');
        await page.getByRole('button', { name: 'Check and submit' }).click();
        const dialog = page.getByRole('dialog', { name: `Confirm ${id}` }); await dialog.waitFor();
        assert.ok(await page.locator('.mems-warning').filter({ hasText: '1 warning needs review' }).count());
        assert.ok(await dialog.getByLabel('Why the warnings are acceptable').isVisible());
        assert.equal(await dialog.getByRole('button', { name: 'Confirm for approval' }).isDisabled(), true);
        await dialog.getByRole('button', { name: 'Cancel' }).click();
        assert.equal(events.filter(e => e.path === 'orders/validate').length, 1);
        await page.close();
    }

    for (const selection of ['none', 'declared']) {
        const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
        const errors = []; page.on('pageerror', e => errors.push(e.message));
        const events = [], po = initial(true); await mock(page, po, events);
        await page.goto('http://127.0.0.1:4173/tests/browser/po-approval-fixture.html?theme=daylight');
        await page.getByRole('button', { name: 'Approve', exact: true }).click();
        let dialog = page.getByRole('dialog', { name: 'Declaration of interest' });
        await dialog.waitFor(); assert.equal(events.length, 0);
        if (selection === 'none') {
            await dialog.getByRole('button', { name: 'No, I have no interest' }).click();
            dialog = page.getByRole('dialog', { name: `Approve ${id}` }); await dialog.waitFor();
            assert.equal(await dialog.getByRole('button', { name: 'Approve', exact: true }).isDisabled(), true);
            await dialog.getByRole('checkbox').check();
            await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
            await page.getByText('Your approval and declaration are recorded.').waitFor();
            assert.equal(events.length, 1); assert.equal(events[0].path, 'orders/approve');
            assert.deepEqual([events[0].body.interest, events[0].body.approvalOrderId, events[0].body.approvalLevel, events[0].body.approvalRev, events[0].body.approvalStartedAt], ['none', id, 'L1', 2, startedAt]);
            await page.getByRole('tab', { name: 'Approval', exact: true }).click();
            await page.getByText('Declared no interest when approving.').waitFor();
        } else {
            await dialog.getByRole('button', { name: 'Yes, I have an interest' }).click();
            dialog = page.getByRole('dialog', { name: 'Declare your interest' }); await dialog.waitFor();
            assert.equal(await dialog.getByRole('button', { name: 'Declare interest' }).isDisabled(), true);
            await dialog.getByLabel('Describe your interest').fill('Supplier is a family member');
            await dialog.getByRole('button', { name: 'Declare interest' }).click();
            await page.getByText('Your interest is recorded. Another eligible person must approve this order.').waitFor();
            assert.equal(events.length, 1); assert.equal(events[0].path, 'orders/interest');
            assert.equal(events[0].body.note, 'Supplier is a family member');
            await page.getByText(/declared an interest on PO00000001-V1/).waitFor();
        }
        assert.deepEqual(errors, []); await page.close();
    }
    console.log('PO validation and approval browser acceptance passed');
} finally { await browser.close(); }
