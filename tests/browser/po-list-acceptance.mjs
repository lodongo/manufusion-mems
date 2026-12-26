import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const id = 'PO00000001-V1';
const common = { id, number: id, poId: id, poNumber: id, vendorName: 'Fictional supplier', currency: 'KES', lineCount: 3, categories: 'MRO Materials', subcategories: 'Bearings', totalCost: 250000, validationResult: 'With gaps', waitingFor: 'L1 · Manager · Alice', canApprove: true, status: 'pending_approval', statusLabel: 'Pending approval',
    supplier: { label: '', state: '' }, buy: { typeLabel: 'On demand', sourceLabel: 'Requirement', method: '' }, poTypeLabel: 'Materials', ownerName: 'Buyer', createdByName: 'Buyer', pricesEnd: '', groups: '', ageDays: 1, leadQuotedDays: 5, dueOn: '', ver: 1,
    warehouses: 'WH01', pendingLines: 3, progressPct: 0, dueDate: '2099-01-01', receipts: 0, approvedAt: '', overdue: false, acknowledged: false };
const restricted = { ...common, id: 'PO00000002-V1', number: 'PO00000002-V1', poId: 'PO00000002-V1', poNumber: 'PO00000002-V1', canApprove: false, totalCost: null, validationResult: 'Passed', waitingFor: 'L2 · Director · Bob' };
async function mock(page) {
    await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.hostname !== '127.0.0.1') return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        let data;
        if (url.pathname === '/api/org/inventory/receipts/pending') data = { rows: [common, restricted], warehouses: [{ id: 'WH01', code: 'WH01', name: 'Stores' }] };
        else if (url.pathname === '/api/org/procurement/orders/list') data = { rows: [common, restricted], counts: { approvals: 1, mine: 0, draft: 0, inapproval: 2, cancellations: 0, open: 0, unacknowledged: 0, acknowledged: 0, expired: 0, all: 2 } };
        else if (url.pathname === '/api/org/procurement/orders/options') data = { can: { manage: false, journals: false } };
        else if (url.pathname === '/api/org/workflow/actions/mine') data = { canManage: false, actions: [{ id: 'TASK1', adapter: 'prc.order', refId: id, module: 'Procurement', label: 'Purchase order', ref: id, title: 'Approve order', stage: 'Approve level L1', link: 'procurement_orders', linkLabel: 'Purchase orders', status: 'open', createdAt: '2026-12-26', closedAt: '', outcome: '', testMode: false, ageHours: 1, recipients: [{ uid: 'APPROVER', name: 'Alice', withdrawn: false }], intended: [] }] };
        else if (url.pathname === '/api/org/actions/list') data = { actions: [{ id: 'ACTION1', source: 'workflow', sourceId: 'TASK1', referenceId: id, title: 'Approve order', description: 'Review the purchase order', header: 'Approve order', body: 'Review the purchase order', deadline: '', requesterUid: 'SYSTEM', recipientUids: ['APPROVER'], assignments: [{ uid: 'APPROVER', decision: 'accepted', status: 'open', reviewNote: '', updatedAt: '', acknowledgedAt: '', progressNotes: [] }], canceled: false, createdAt: '2026-12-26', mailThreadId: '', mailSubject: '', workflowLink: 'procurement_orders', workflowLinkLabel: 'Purchase orders', workflowStage: 'Approve level L1' }] };
        else return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: `Unexpected fixture request ${url.pathname}` }) });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
}

const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
try {
    for (const view of ['inventory', 'orders', 'actions', 'todo']) for (const theme of ['daylight', 'emerald', 'ocean']) for (const width of [360, 390, 768, 1280, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 800 } });
        const errors = []; page.on('pageerror', e => errors.push(e.message));
        await mock(page);
        await page.goto(`http://127.0.0.1:4173/tests/browser/po-list-fixture.html?view=${view}&theme=${theme}`);
        await page.getByText('MRO Materials', { exact: true }).first().waitFor();
        assert.ok(await page.getByText('Bearings', { exact: true }).first().isVisible(), `${view}/${theme}/${width}: subcategory`);
        assert.ok(await page.getByText('With gaps', { exact: true }).first().isVisible(), `${view}/${theme}/${width}: validation`);
        assert.ok(await page.getByText('L1 · Manager · Alice', { exact: true }).first().isVisible(), `${view}/${theme}/${width}: approver`);
        assert.ok(await page.getByText(/250,000(?:\.00)?/).first().isVisible(), `${view}/${theme}/${width}: total`);
        assert.equal(await page.getByRole('button', { name: 'Approve', exact: true }).count(), 1);
        assert.equal(await page.getByRole('button', { name: 'Reject', exact: true }).count(), 1);
        assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, `${view}/${theme}/${width}: page overflow`);
        if (width === 390) {
            await page.getByRole('button', { name: 'Approve', exact: true }).click();
            assert.ok((await page.evaluate(() => location.hash)).includes(`/procurement_orders/${id}/approve`));
        }
        assert.deepEqual(errors, [], `${view}/${theme}/${width}: browser errors`);
        await page.close();
    }
    console.log('PO list acceptance passed for inventory, procurement and actions at 3 themes and 5 widths');
} finally { await browser.close(); }
