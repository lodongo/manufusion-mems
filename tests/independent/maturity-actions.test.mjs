import test from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/maintenance-register.mjs';
const { seed } = await import('../helpers/maintenance-fixture.ts');
const { ADAPTERS } = await import('../../backend/workflowAdapters.ts');
const { kindOf } = await import('../../src/shared/tat.ts');
const by = (k) => ADAPTERS.find((a) => a.key === k), RUNS = by('mat.assessment'), PLANS = by('mat.plan'), ACTS = by('mat.action');
const root = 'organizations/mat_wf', env = { orgId: 'mat_wf', org: { data: {} }, uids: (...u) => u.filter(Boolean).map((uid) => ({ uid })) };
seed(root + '/maturity_settings/main', { coordinators: ['org'] }); seed(root + '/maturity_sites/A', { coordinators: ['site'], sponsors: ['sponsor'] });
seed(root + '/maturity_sections/P', { siteId: 'A', assessees: ['a1', 'a2'], programs: { X: { champion: 'champ' } } }); seed(root + '/maturity_programs/X', { enabled: true });
const run = (x) => ({ siteId: 'A', sectionId: 'P', sectionName: 'Packing', programName: '5S', status: 'active', scheduledDate: '2020-01-01', criterionCount: 1, contributors: [], ...x });
const steps = async (a, d, id = 'R') => Object.fromEntries(await Promise.all((await a.stages(env, id, d)).map(async (s) => [s.key.split('|')[0], (await s.eligible()).map((p) => p.uid)])));

test('each step of an assessment reaches the person who was appointed for it', async () => {
    assert.deepEqual(await steps(RUNS, run({ status: 'created' })), { start: ['site'] });
    assert.deepEqual(await steps(RUNS, run({ status: 'created', scheduledDate: '2099-01-01' })), {});
    assert.deepEqual(await steps(RUNS, run({})), { answer: ['a1', 'a2'], assign: ['org'] });
    assert.deepEqual(await steps(RUNS, run({ scheduledDate: '2099-01-01' })), { answer: ['a1', 'a2'] }, 'the assessor is asked for only when it is due');
    assert.deepEqual(await steps(RUNS, run({ assessor: 'as', moderator: 'mo' })), { answer: ['a1', 'a2'], score: ['as'] });
    assert.deepEqual(await steps(RUNS, run({ status: 'under_review', assessor: 'as', moderator: 'mo' })), { review: ['mo'] });
    const back = (await RUNS.stages(env, 'R', run({ assessor: 'as', moderator: 'mo', returnedAt: 't', reviewNote: 'Add photos' }))).find((s) => s.key === 'returned|t');
    assert.ok(back.details.some((x) => x.value === 'Add photos'));
});
test('the site coordinator is asked to create the next assessment when it is planned', async () => {
    const section = (p) => ({ siteId: 'A', name: 'Packing', included: true, assessees: ['a1'], programs: { X: { included: true, champion: 'champ', nextDate: '2020-01-01', ...p } } });
    assert.deepEqual(await steps(PLANS, section({})), { create: ['site'] }); assert.deepEqual(await steps(PLANS, section({ openRunId: 'R' })), {}); assert.deepEqual(await steps(PLANS, section({ nextDate: '2099-01-01' })), {});
    assert.deepEqual(await steps(PLANS, section({ nextDate: '2099-01-01', champion: '' })), { people: ['site'] });
});
test('actions go to the owner, then to an independent verifier; sponsors hear only about late ones', async () => {
    const act = { siteId: 'A', sectionId: 'P', programCode: 'X', owner: 'champ', dueDate: '2099-01-01' };
    assert.deepEqual(await steps(ACTS, { ...act, status: 'open' }), { do: ['champ'] });
    assert.deepEqual(await steps(ACTS, { ...act, status: 'verification', submittedBy: 'champ' }), { verify: ['site'] });
    assert.deepEqual(await steps(ACTS, { ...act, status: 'open', dueDate: '2020-01-01' }), { do: ['champ'], late: ['sponsor'] });
});
test('answering and reading never wait for delivery, and only reviews count as decisions', () => {
    for (const r of ['result', 'assessment', 'dashboard', 'attachment.upload']) assert.equal(RUNS.routes.test('org.maturity.' + r), false, r);
    for (const r of ['create', 'start', 'assign', 'submit', 'review']) assert.ok(RUNS.routes.test('org.maturity.' + r), r);
    assert.equal(kindOf({ adapter: 'mat.assessment', stageKey: 'start', label: 'Start the assessment', money: false }), 'work');
    assert.equal(kindOf({ adapter: 'mat.assessment', stageKey: 'review|t', label: 'Review the scores', money: false }), 'review');
});
