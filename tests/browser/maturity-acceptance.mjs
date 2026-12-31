// Organization Maturity on phones and desktop: every page renders without page overflow, and one criterion is scored end to end.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const catalog = JSON.parse(readFileSync(new URL('../../backend/maturityCatalog.json', import.meta.url), 'utf8'));
const program = catalog.programs[0], shots = process.env.SHOTS, BASE = 'http://127.0.0.1:4173/tests/browser/maturity-fixture.html';
const themes = (n) => program.themes.map((t, i) => ({ ...t, total: i < 5 ? 1 : 0, completed: i < n ? 1 : 0, assessed: i < n ? 1 : 0, na: 0, score: i < n ? 1 + i : null }));
const runs = [
    { id: 'R1', configurationId: 'C1', programCode: program.code, programName: '5S', siteId: 'S1', siteName: 'Sample plant A', kind: 'assessment', status: 'draft', scheduledDate: '2026-11-30', target: 4, contributors: ['ME'] },
    { id: 'R2', configurationId: 'C2', programCode: 'MAT-PRG-OHS', programName: 'Safety and Health', siteId: 'S2', siteName: 'Sample plant B', kind: 'baseline', status: 'draft', scheduledDate: '2026-12-20', target: 3, contributors: [] },
    { id: 'R3', configurationId: 'C3', programCode: 'MAT-PRG-QMS', programName: 'Quality', siteId: 'S1', siteName: 'Sample plant A', kind: 'assessment', status: 'submitted', scheduledDate: '2099-01-10', target: 3, submittedBy: 'P2', submittedAt: '2026-12-28', contributors: ['P2'], score: { score: 3.4, index: 68 } },
    { id: 'R4', configurationId: 'C1', programCode: program.code, programName: '5S', siteId: 'S1', siteName: 'Sample plant A', kind: 'baseline', status: 'closed', scheduledDate: '2026-10-30', verifiedAt: '2026-11-02', target: 4, score: { score: 2.2, index: 44 } },
];
const dashboard = {
    programs: catalog.programs.map((p, i) => ({ ...p, criteria: undefined, criterionCount: p.criteria.length, enabled: i < 3 })), catalogStatus: 'starter', canConfigure: true, canAdopt: true, testMode: false,
    sites: [{ id: 'S1', name: 'Sample plant A', path: 'Group / Entity / Sample plant A', canConfigure: true }, { id: 'S2', name: 'Sample plant B', path: 'Group / Entity / Sample plant B', canConfigure: true }],
    configurations: [
        { id: 'C1', programCode: program.code, programName: '5S', siteId: 'S1', siteName: 'Sample plant A', frequency: 'monthly', anchorDate: '2026-11-30', target: 4, enabled: true, activeRunId: 'R1', latestRunId: 'R4', latestScore: { score: 2.2, themes: themes(3) }, participants: { assessors: ['ME'] }, areaIds: ['A1'], revision: 'x' },
        { id: 'C2', programCode: 'MAT-PRG-OHS', programName: 'Safety and Health', siteId: 'S2', siteName: 'Sample plant B', frequency: 'quarterly', anchorDate: '2027-01-01', target: 3, enabled: true, activeRunId: 'R2', revision: 'x' },
        { id: 'C3', programCode: 'MAT-PRG-QMS', programName: 'Quality', siteId: 'S1', siteName: 'Sample plant A', frequency: 'yearly', anchorDate: '2027-01-01', target: 3, enabled: true, activeRunId: '', latestRunId: 'R3', latestScore: { score: 4.1 }, revision: 'x' },
    ],
    assessments: runs,
    actions: [{ id: 'X1', title: 'Mark the tool board at line 2', status: 'open', owner: 'ME', ownerName: 'Sample engineer', dueDate: '2026-12-10', siteName: 'Sample plant A', programName: '5S', criterionCode: 'c', criterionTitle: program.criteria[0].title, runId: 'R1', canManage: true }, { id: 'X2', title: 'Update the cleaning schedule', status: 'closed', owner: 'P2', ownerName: 'Sample supervisor', dueDate: '2026-12-20', siteName: 'Sample plant A', programName: '5S', criterionCode: 'c', runId: 'R1' }],
    reports: [{ programCode: program.code, nodeId: 'E', name: 'Entity', level: 'legal_entity', siteCount: 2, assessed: 1, stale: 1, score: 2.2, index: 44 }, { programCode: program.code, nodeId: 'S1', name: 'Sample plant A', level: 'site', siteCount: 1, assessed: 1, stale: 1, score: 2.2, index: 44 }],
};
async function mock(page, requests) {
    const answers = program.criteria.slice(0, 2).map((c, i) => ({ criterionCode: c.code, status: 'assessed', score: i + 2, explanation: i ? '' : 'Seen on the floor', attachments: [], links: [] }));
    await page.route('**/*', async (route) => {
        const u = new URL(route.request().url());
        if (u.hostname !== '127.0.0.1') return route.abort();
        if (!u.pathname.startsWith('/api/')) return route.continue();
        const body = route.request().postDataJSON() ?? {}, name = u.pathname.split('/maturity/')[1]; requests.push({ name, body });
        const data = name === 'dashboard' ? dashboard
            : name === 'assessment' ? { run: runs.find((r) => r.id === body.id), configuration: dashboard.configurations[0], program, results: answers, previous: [{ criterionCode: program.criteria[2].code, status: 'assessed', score: 2, explanation: 'Partly in place', attachments: [], links: [] }], snapshots: [], names: { ME: 'Sample engineer' }, score: { score: 2.5, total: 5, completed: answers.length, themes: themes(2) }, permissions: { respond: true, assess: true, actions: true }, testMode: false }
            : name === 'options' ? { users: [{ id: 'ME', name: 'Sample engineer' }, { id: 'P2', name: 'Sample supervisor' }], areas: [{ id: 'A1', name: 'Packing', level: 'department' }] }
            : name === 'directory' ? { users: [{ id: 'P2', name: 'Sample supervisor' }] }
            : name === 'status' ? { loaded: true, version: '0.1.0', status: 'starter', programCount: 15, updatedAt: '2026-12-30T10:00:00Z', source: 'GitHub' } : { ok: true };
        if (name === 'result') answers.push({ ...body });
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
}
const pages = [['dashboard', 'Open assessments'], ['programs', 'Safety and Health'], ['programs/' + program.code, 'Themes (8)'], ['assessments', 'Quality'], ['actions', 'Mark the tool board'], ['actions/X1', 'Evidence that it is done'], ['reports', 'Entity'], ['setup', 'Safety and Health'], ['configuration/new', 'Create baseline'], ['configuration/C1', 'First date after the change'], ['assessment/R1', 'Theme']];
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
try {
    for (const [theme, width] of [['daylight', 360], ['daylight', 390], ['emerald', 390], ['emerald', 768], ['daylight', 1280]]) {
        const page = await browser.newPage({ viewport: { width, height: 800 } }), errors = [], requests = [];
        page.on('pageerror', (e) => errors.push(e.message)); await mock(page, requests);
        const open = async (path) => { await page.goto(`${BASE}?theme=${theme}&p=${encodeURIComponent(path)}#organization_home/${path}`); };
        const shot = (name) => (shots ? page.screenshot({ path: `${shots}/${theme}-${width}-${name.replaceAll('/', '_')}.png` }) : null);
        for (const [path, text] of [...pages.map(([p, t]) => ['maturity/' + p, t]), ['admin', 'Sync from GitHub']]) {
            await open(path); await page.getByText(text).first().waitFor();
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} overflows at ${width}`);
            await shot(path);
        }
        // Score one criterion: choose a level, add evidence, save.
        await open('maturity/assessment/R1'); await page.getByRole('button', { name: new RegExp(program.criteria[2].title) }).click();
        await page.getByText('Last result').first().waitFor(); await page.getByRole('group', { name: 'Maturity level' }).getByRole('button').nth(3).click();
        await page.getByLabel('Observation').fill('Checked with both shifts'); await shot('criterion');
        await page.getByRole('button', { name: 'Save and next' }).click(); await page.getByText('Saved.').waitFor();
        assert.equal(requests.find((r) => r.name === 'result').body.score, 4);
        assert.deepEqual(errors, []); await page.close();
    }
    // A set-up with missing fields is not sent, and the fields say why.
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } }), requests = []; await mock(page, requests);
    await page.goto(`${BASE}#organization_home/maturity/configuration/new`); await page.getByRole('button', { name: 'Create baseline' }).first().click();
    await page.getByText('Choose a site.').waitFor(); assert.ok(!requests.some((r) => r.name === 'configure'));
    console.log('Organization maturity acceptance passed');
} finally { await browser.close(); }
