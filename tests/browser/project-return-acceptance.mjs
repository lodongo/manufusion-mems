import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { DEFAULT_RULES } from '../../src/shared/projectIdeas.ts';
import { DEFAULT_FINANCE } from '../../src/shared/projectFinance.ts';
import { readCore } from '../../src/shared/projectSetup.ts';

const core = readCore({ start: '2027-01-01', finish: '2027-12-31' }, DEFAULT_RULES.team, { method: 'phases', models: DEFAULT_FINANCE.on, replaces: [] });
const marks = Object.fromEntries(DEFAULT_RULES.criteria.map((c) => [c.code, 4]));
const reference = { rules: DEFAULT_RULES, version: 1, byName: '', at: '', currency: 'KES', thisYear: 2026, myUid: 'OWNER', testMode: true, discountRatePct: 10, can: { setup: true, committee: true }, nodes: [], users: [], finance: DEFAULT_FINANCE, units: [], levels: [], positions: [] };
const person = { uid: 'P1', name: 'Sample engineer', role: 'PROD', needId: 'T1', nodeId: 'CC1', index: 0, status: 'accepted', at: '2026-12-01', askedAt: '2026-11-30', waits: null, waitsFor: '', late: false, mine: false, manager: { status: 'accepted', uids: [], upUids: [], title: 'Manager', upTitle: '', askedAt: '', by: 'M', byName: 'Manager', at: '2026-12-01' } };
function initial() {
    return { fund: { mine: true, why: '', ask: '' }, idea: { id: 'IDEA_2026_000001', title: 'Sample filler', status: 'funding', nodeId: 'CC1', nodeCode: 'CC1', nodeName: 'Packing', problem: 'A need', proposal: 'A solution', benefit: 'A benefit', estimate: 100000, year: 2027, risks: [], assets: false, createdByName: 'Author', owner: { uid: 'OWNER', name: 'Manager' }, sponsor: { uid: 'SPON', name: 'Sponsor' }, scoreCount: 1, scores: [], approval: { amount: 100000, finance: { byName: 'Finance reviewer', note: 'Finance checked the case', line: 'CAPEX', inBudget: true }, steps: [{ level: 'L1', positionTitle: 'Project approver', status: 'approved', byName: 'Approver', at: '2026-12-01' }] }, history: Array.from({ length: 24 }, (_, i) => ({ at: '2026-12-01T12:00:00Z', byName: 'Author', action: `History event ${i + 1}`, note: 'Recorded detail' })) }, score: 80, criteria: DEFAULT_RULES.criteria, myScore: marks, case: null, people: { lead: {}, core, coreGaps: [], certified: 'Sponsor', certifiedAt: '', setBy: 'Manager', needs: [{ id: 'T1', role: 'PROD', position: 'ROL_A', nodeId: 'CC1', count: 1, days: 5 }], size: 1, titles: { ROL_A: 'Engineer' }, must: [], least: 1, open: [], team: [person], canSkip: false, skipTest: false, skipped: false, sponsorReview: false, removeUids: [], judgements: [], judged: 0, result: null, joint: null }, quotes: [], cost: null, room: null, budget: null, gaps: [], size: 'large', options: [], turn: null, override: true, why: '', studyTurn: false, bought: null, can: { edit: false, withdraw: false, cancel: false, study: false, reappoint: true, sponsor: true, revisit: { committee: true, people: true, settings: true }, reviseScore: false }, currency: 'KES', test: true, quoteRule: null };
}
async function mock(page, requests) {
    const d = initial();
    await page.route('**/*', async (route) => {
        const u = new URL(route.request().url());
        if (u.hostname !== '127.0.0.1') return route.abort();
        if (!u.pathname.startsWith('/api/')) return route.continue();
        const body = route.request().postDataJSON() ?? {}; requests.push({ path: u.pathname, body });
        let data;
        if (u.pathname.endsWith('/prj/ideas/reference')) data = reference;
        else if (u.pathname.endsWith('/prj/ideas/get')) data = d;
        else if (u.pathname.endsWith('/prj/lists/get')) data = { lists: {}, startMonth: 1, currencies: [] };
        else if (u.pathname.endsWith('/prj/files/list')) data = { files: [], edit: false, add: false };
        else if (u.pathname.endsWith('/prj/finance/assets')) data = { assets: [] };
        else if (u.pathname.endsWith('/prj/ideas/act') && body.action === 'revisit') {
            d.idea.status = body.target === 'committee' ? 'committee' : body.target === 'people' ? 'team_plan' : 'core';
            d.idea.revision = { target: body.target, reason: body.note, caseNeedsSave: false }; d.idea.approval = null;
            d.turn = body.target === 'committee' ? 'chair' : body.target === 'people' ? 'plan' : 'core';
            d.can.revisit = { committee: false, people: false, settings: false }; d.can.reviseScore = body.target === 'committee'; data = { ok: true };
        } else if (u.pathname.endsWith('/prj/ideas/people')) data = { ok: true };
        else throw new Error(`Unexpected fixture request: ${u.pathname}`);
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
}
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
try {
    for (const theme of ['daylight', 'emerald']) for (const width of [360, 390, 768, 1280]) for (const target of ['committee', 'people', 'settings']) {
        const page = await browser.newPage({ viewport: { width, height: 800 } }), errors = [], requests = [];
        page.on('pageerror', (e) => errors.push(e.message)); await mock(page, requests);
        await page.goto(`http://127.0.0.1:4173/tests/browser/project-return-fixture.html?theme=${theme}`);
        await page.getByRole('button', { name: 'Ask for the budget' }).waitFor();
        const history = page.getByRole('button', { name: 'Project history' }); await history.click();
        const historyDialog = page.getByRole('dialog', { name: 'History' });
        await historyDialog.getByText('Finance checked the case').waitFor();
        assert.equal(await historyDialog.getByText('History event 24').count(), 1);
        await page.keyboard.press('Escape'); assert.equal(await page.getByRole('dialog', { name: 'History' }).count(), 0);
        await page.getByRole('button', { name: `Edit ${target}`, exact: true }).click();
        const confirm = page.getByRole('dialog', { name: `Return to ${target}` });
        await confirm.getByLabel('Reason for the change').fill('The project details need updating.');
        await confirm.getByRole('checkbox').check(); await confirm.getByRole('button', { name: `Return to ${target}` }).click();
        if (target === 'committee') {
            await page.getByRole('button', { name: 'Edit my committee score' }).click();
            assert.equal(await page.getByRole('radio', { name: 'Fits the strategy: 4' }).getAttribute('aria-checked'), 'true');
        } else if (target === 'people') {
            await page.getByRole('button', { name: 'Plan the team' }).click();
            await page.getByRole('button', { name: 'Remove', exact: true }).click();
            await page.getByRole('button', { name: 'Send', exact: true }).click();
            assert.deepEqual(requests.find((r) => r.body.action === 'plan_send')?.body.removeUids, ['P1']);
        } else {
            await page.getByRole('button', { name: 'Core settings' }).click();
            await page.getByText('Core settings', { exact: true }).first().waitFor();
            assert.equal(await page.getByRole('button', { name: 'Project history' }).count(), 1);
        }
        const geometry = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, page: document.documentElement.scrollWidth }));
        assert.ok(geometry.page <= geometry.viewport + 1, `${theme}/${width}/${target}: horizontal page overflow`);
        assert.deepEqual(errors, []); await page.close();
    }
    console.log('Project return and history passed on phone, tablet and desktop in two themes.');
} finally { await browser.close(); }
