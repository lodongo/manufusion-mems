// Organization Maturity on phones and desktop: every page renders without page overflow, and one criterion is scored end to end.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import 'tsx/esm';
import { chromium } from 'playwright';

const catalog = JSON.parse(readFileSync(new URL('../../backend/maturityCatalog.json', import.meta.url), 'utf8'));
const program = catalog.programs[0], shots = process.env.SHOTS, BASE = 'http://127.0.0.1:4173/tests/browser/maturity-fixture.html';
const themes = (n) => program.themes.map((t, i) => ({ ...t, total: i < 5 ? 1 : 0, completed: i < n ? 1 : 0, assessed: i < n ? 1 : 0, na: 0, score: i < n ? 1 + i : null }));
const { DEFAULT_RULES } = await import('../../src/shared/maturityPeople.ts');
const team = (keys, backups = [], handovers = []) => ({ keys: [keys].flat().filter(Boolean), backups: [backups].flat().filter(Boolean), handovers });
const run = (id, status, sectionName, extra) => ({ id, status, programCode: program.code, programName: '5S', siteId: 'S1', siteName: 'Sample plant A', sectionId: 'PROD', sectionName, sectionType: 'MFG', kind: 'assessment', scheduledDate: '2026-11-30', target: 4, contributors: [], teams: { assessor: team(), moderator: team() }, ...extra });
const runs = [run('R1', 'active', 'Production', { teams: { assessor: team('ME', 'P3'), moderator: team('P2', 'P4', [{ id: 'H1', from: 'P2', to: 'P4', startsOn: '2026-12-30', endsOn: '2027-01-08', reason: 'Annual leave', by: 'P2', at: '2026-12-29' }]) }, source: { kind: 'last' }, startedBy: 'P2', startedAt: '2026-11-20' }), run('R2', 'created', 'Procurement', { scheduledDate: '2099-01-10' }), run('R3', 'under_review', 'Logistics', { score: { score: 3.4, index: 68 }, teams: { assessor: team('ME'), moderator: team('P2') } }), run('R4', 'archived', 'Production', { score: { score: 2.2, index: 44 }, archivedAt: '2026-11-02' })];
const setup = (x) => ({ included: true, teams: { champion: team('P2', 'P4'), assessee: team('P3') }, frequency: 'monthly', firstDate: '2026-11-30', nextDate: '2026-12-31', target: 4, ...x });
const unit = (id, name, type, x) => ({ id, name, code: 'CC-' + id, department: id === 'BUY' ? 'Supply chain' : 'Operations', takeOver: null, siteId: 'S1', siteName: 'Sample plant A', configured: true, included: true, type, programs: {}, revision: 'x', ...x });
const dashboard = {
    today: '2026-12-31', testMode: false, me: { uid: 'ME', coordinator: true, superAdmin: true }, names: { ME: 'Sample engineer', P2: 'Sample supervisor', P3: 'Sample operator', P4: 'Sample planner' }, coordinators: ['ME'], earlierCoordinators: ['ME'], rules: { ...DEFAULT_RULES, counts: { ...DEFAULT_RULES.counts, assessee: { key: 2, backup: 1 } } }, issues: [{ key: 'P2|x', uid: 'P2', size: 2, places: ['PROD'], text: 'champions 2 programs in Production. The rule allows 1.' }], settingsRevision: 'x',
    sectionTypes: [['MFG', 'Manufacturing'], ['PRC', 'Procurement'], ['LOG', 'Logistics and transport']].map(([code, name]) => ({ code, name })), catalogStatus: 'starter', legacy: { assessments: 2, configurations: 1, actions: 0, files: 0 },
    programs: catalog.programs.map((p, i) => ({ ...p, criteria: undefined, criterionCount: p.criteria.length, sharedCount: p.criteria.length, typeCounts: { MFG: p.criteria.length, PRC: p.criteria.length, LOG: 1 }, origin: i === 1 ? 'adapted' : 'master', enabled: i < 3 })),
    sites: [{ id: 'S1', name: 'Sample plant A', path: 'Group / Entity / Sample plant A', teams: { site: team('ME', 'P2'), sponsor: team('P2') }, revision: 'x', canConfigure: true, whole: true, sections: [unit('PROD', 'Production', 'MFG', { programs: { [program.code]: setup({ openRunId: 'R1', latest: { runId: 'R4', score: 2.2 }, review: { runId: 'R4' } }) } }), unit('BUY', 'Procurement', 'PRC', { programs: { [program.code]: setup({ latest: { runId: 'R4', score: 4.1 }, target: 3, teams: { champion: team('P2', 'P4'), assessee: team(['P3', 'ME']) } }) } }), unit('HR', 'People and culture', '', { configured: false, included: false, revision: '', takeOver: { name: 'Operations', type: 'MFG', assessees: ['P3'], programs: { [program.code]: { champion: 'P2', frequency: 'monthly', firstDate: '2026-11-30', target: 4 } } } })] }],
    runs, actions: [{ id: 'X1', title: 'Mark the tool board at line 2', status: 'open', owner: 'ME', dueDate: '2026-12-10', siteName: 'Sample plant A', sectionName: 'Production', programName: '5S', criterionCode: 'c', criterionTitle: program.criteria[0].title, runId: 'R1' }],
    reports: [{ programCode: program.code, nodeId: 'S1', name: 'Sample plant A', siteName: '', level: 'site', sectionCount: 3, assessed: 2, stale: 1, score: 3.15, index: 63 }, { programCode: program.code, nodeId: 'PROD', name: 'Production', siteName: 'Sample plant A', level: 'cost_center', sectionCount: 1, assessed: 1, stale: 1, score: 2.2, index: 44 }],
};
async function mock(page, requests) {
    const own = (c, score, x) => ({ criterionCode: c.code, status: '', score: null, self: { status: 'assessed', score, naReason: '' }, explanation: 'Seen on the floor', attachments: [], links: [], ...x });
    const answers = [{ ...own(program.criteria[0], 2), status: 'assessed', score: 3 }, own(program.criteria[1], 4), own(program.criteria[2], 2, { copied: true })];
    await page.route('**/*', async (route) => {
        const u = new URL(route.request().url());
        if (u.hostname !== '127.0.0.1') return route.abort();
        if (!u.pathname.startsWith('/api/')) return route.continue();
        const body = route.request().postDataJSON() ?? {}, name = u.pathname.split('/maturity/')[1]; requests.push({ name, body });
        const r = runs.find((x) => x.id === body.id), due = r?.status === 'active';
        const data = name === 'dashboard' ? dashboard
            : name === 'assessment' ? { today: '2026-12-31', run: r, section: { id: 'PROD', name: 'Production', openRunId: '' }, teams: { site: team('ME'), champion: team('P2'), assessee: team('P3'), ...r.teams }, rules: DEFAULT_RULES, program, results: r.status === 'created' ? [] : answers, previous: [{ criterionCode: program.criteria[3].code, status: 'assessed', score: 2, explanation: 'Partly in place', attachments: [], links: [] }], latestScore: { themes: themes(4) }, snapshots: [], names: dashboard.names, score: { score: due ? 3 : null, total: 5, completed: due ? 1 : 0, themes: themes(1) }, selfScore: { score: 3, total: 5, completed: 2, themes: themes(2) }, permissions: { answer: false, score: due, moderate: false, start: r.status === 'created', discard: r.status === 'created', assign: due, actions: true, appoints: { coordinator: true, site: true } }, testMode: false }
            : name === 'people' ? { users: [{ id: 'ME', name: 'Sample engineer' }, { id: 'P2', name: 'Sample supervisor' }, { id: 'P3', name: 'Sample operator' }, { id: 'P4', name: 'Sample planner' }] }
            : name === 'program/get' ? { program, revision: '', origin: 'master' }
            : name === 'create' ? { id: 'R2' }
            : name === 'status' ? { loaded: true, version: '0.2.0', status: 'starter', programCount: 15, updatedAt: '2026-12-30T10:00:00Z', source: 'GitHub' } : { ok: true };
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
}
const pages = [['dashboard', 'Open assessments'], ['programs', 'Safety and Health'], ['programs/' + program.code, 'Themes (8)'], ['program_edit/' + program.code, 'Changes apply to all sites'], ['assessments', 'Logistics'], ['actions', 'Mark the tool board'], ['actions/X1', 'Evidence that it is done'], ['reports', 'Production'], ['setup', 'Earlier records'], ['types', 'Add a type'], ['site/S1', 'To configure (1)'], ['people', 'Organization coordinator'], ['people_rules', 'One assessment at a time'], ['hierarchy', 'Outside the rules'], ['site_people/S1', 'People of the cost centers'], ['section_people/PROD', 'Places filled'], ['section/PROD', 'What this cost center does'], ['section/HR', 'What this cost center does'], ['create/BUY', 'Start from'], ['assessment/R1', 'To confirm'], ['assessment/R2', 'Prepared.']];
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
        // The assessor confirms a copied answer with another level.
        await open('maturity/assessment/R1'); await page.getByRole('button', { name: new RegExp(program.criteria[2].title) }).click();
        await page.getByText('Copied from an earlier assessment').waitFor(); await page.getByRole('group', { name: 'Maturity level' }).getByRole('button').nth(3).click(); await shot('criterion');
        await page.getByRole('button', { name: 'Save and next' }).click(); await page.getByText('Saved.').waitFor();
        const sent = requests.find((r) => r.name === 'result').body; assert.equal(sent.score, 4); assert.equal(sent.as, 'assessor');
        // The programs of a section, without any person in that flow.
        await open('maturity/section/PROD'); await page.getByRole('button', { name: 'Next', exact: true }).click(); await page.getByText('First assessment due').first().waitFor(); assert.equal(await page.getByText(/champion|assessee/i).count(), 0); await page.getByRole('checkbox', { name: 'Select all' }).click(); await page.getByRole('button', { name: 'Apply to all 3' }).click(); await page.getByText('Applied to 3 programs.').waitFor(); await shot('section_programs');
        await open('maturity/assessment/R1'); await page.getByRole('tab', { name: 'Review and history' }).click(); await page.getByText('Assessor and moderator').first().waitFor(); await page.getByText('stands in').first().waitFor(); await shot('review');
        // One program: a person may not break a rule unseen. Then a handover needs a last day and a reason.
        await open('maturity/section_people/PROD'); await page.getByRole('button', { name: 'Appoint people' }).first().click(); await page.getByLabel('Key person').first().click(); await page.getByRole('dialog').last().getByText('Sample engineer').first().click();  await page.getByRole('button', { name: 'Confirm selection' }).click(); await page.getByText('do not let a higher role').first().waitFor(); await shot('appoint'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.getByText('Saved.').waitFor();
        const named = requests.find((x) => x.name === 'section/people').body.teams[program.code]; assert.deepEqual(named.champion, { keys: ['ME'], backups: ['P4'] }); assert.deepEqual(named.assessee.keys, ['P3']);
        await page.getByRole('button', { name: 'Hand over' }).first().click(); await page.getByRole('dialog').getByRole('button', { name: 'Hand over' }).click(); await page.getByText('Say why.').waitFor(); await shot('handover'); assert.ok(!requests.some((x) => x.name === 'handover/save'));
        await open('maturity/hierarchy'); await page.getByRole('button', { name: /^Production/ }).click(); await page.getByText('Assessee', { exact: true }).first().waitFor(); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot('hierarchy_open'); await page.getByRole('tab', { name: /^List/ }).click(); await page.getByText('Sample planner').first().waitFor(); await shot('hierarchy_list');
        await open('maturity/people_rules'); await page.getByRole('radiogroup', { name: 'To champion in one cost center' }).getByRole('radio', { name: '3' }).click(); await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(200); assert.equal(requests.find((x) => x.name === 'rules/save').body.rules.championPrograms, 3);
        assert.deepEqual(errors, []); await page.close();
    }
    // A new cost center takes over the earlier set-up of its department. Without a program it is not sent, and the page says why.
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } }), requests = []; await mock(page, requests);
    await page.goto(`${BASE}#organization_home/maturity/section/HR`); await page.getByText('Filled in from your earlier set-up of Operations').waitFor();
    await page.getByRole('button', { name: 'Next', exact: true }).click(); await page.getByRole('switch', { name: '5S', exact: true }).click(); await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.getByText('Choose at least one program.').waitFor(); assert.ok(!requests.some((r) => r.name === 'section/save'));
    // Select all, then copy: every cost center is saved by itself, with a suggested type of work.
    await page.goto(`${BASE}?p=3#organization_home/maturity/site/S1`); await page.getByRole('checkbox', { name: 'Select all' }).click(); await page.getByRole('button', { name: 'Copy to 3' }).click();
    await (process.env.SHOTS ? page.waitForTimeout(400).then(() => page.screenshot({ path: process.env.SHOTS + '/copy.png' })) : null); await page.getByRole('button', { name: /^Save for/ }).click(); await page.getByText('are configured.').waitFor();
    const copied = requests.filter((r) => r.name === 'section/save'); assert.deepEqual(copied.map((r) => r.body.sectionId).sort(), ['BUY', 'HR', 'PROD']); assert.equal(copied.find((r) => r.body.sectionId === 'HR').body.programs[0].frequency, 'monthly');
    // Creating starts the assessment too, unless one is open.
    await page.goto(`${BASE}?p=2#organization_home/maturity/create/BUY`); await page.getByRole('radio', { name: /From the last assessment/ }).click(); await page.getByRole('button', { name: 'Create', exact: true }).click();
    await page.getByText('Prepared.').waitFor(); assert.equal(requests.find((r) => r.name === 'create').body.source, 'last'); assert.ok(requests.some((r) => r.name === 'start'));
    console.log('Organization maturity acceptance passed');
} finally { await browser.close(); }
