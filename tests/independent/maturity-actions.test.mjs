import test from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/maintenance-register.mjs';
const { seed } = await import('../helpers/maintenance-fixture.ts');
const { ADAPTERS } = await import('../../backend/workflowAdapters.ts');
const RUNS = ADAPTERS.find((a) => a.key === 'mat.assessment'), ACTS = ADAPTERS.find((a) => a.key === 'mat.action');
const ALL = ['MAT.respond', 'MAT.assess', 'MAT.verify', 'MAT.moderate', 'MAT.approve'];
const people = ['author', 'other', 'elsewhere'].map((uid) => ({ uid, superAdmin: false }));
const env = {
    orgId: 'mat_wf', people,
    async who(rule) { const out = []; for (const p of people) if (await rule(p)) out.push(p); return out; },
    at: async (p, perm, node) => ALL.includes(perm) && node === (p.uid === 'elsewhere' ? 'B' : 'A'),
    uids: (...u) => u.map((uid) => ({ uid })),
};
const cfg = (participants = {}) => seed('organizations/mat_wf/maturity_configurations/C', { siteId: 'A', participants });
const run = (x) => ({ configurationId: 'C', siteId: 'A', siteName: 'A', programName: '5S', kind: 'assessment', status: 'draft', scheduledDate: '2020-01-01', contributors: ['author'], programJson: '{"criteria":[{"code":"c1"}]}', ...x });
const to = async (s) => (await s.eligible()).map((x) => x.uid);

test('maturity steps reach only people with the site right who are independent of the work', async () => {
    cfg();
    const review = await RUNS.stage(env, 'R', run({ status: 'submitted', submittedBy: 'author', submittedAt: 't1' }));
    assert.match(review.key, /^review\|t1/); assert.deepEqual(await to(review), ['other']);
    const approve = await RUNS.stage(env, 'R', run({ status: 'reviewed', submittedBy: 'author', reviewedBy: 'other', submittedAt: 't1' }));
    assert.match(approve.key, /^approve/); assert.deepEqual(await to(approve), [], 'the reviewer cannot also approve');
    const skip = await RUNS.stage(env, 'R', run({ status: 'submitted', moderationRequired: false, approvalRequired: false }));
    assert.match(skip.key, /^finish/);
    const back = await RUNS.stage(env, 'R', run({ reviewNote: 'Add photos', reviewedAt: 't2' }));
    assert.match(back.key, /^returned\|t2/); assert.ok(back.details.some((x) => x.value === 'Add photos'));
});
test('named participants receive the step instead of everyone', async () => {
    cfg({ assessors: ['other', 'elsewhere'] });
    assert.deepEqual(await to(await RUNS.stage(env, 'R', run({}))), ['other']);
});
test('a baseline goes to its verifier only once every criterion is answered', async () => {
    cfg();
    assert.equal((await RUNS.stage(env, 'BL', run({ kind: 'baseline' }))).key, 'baseline');
    seed('organizations/mat_wf/maturity_assessments/BL/results/c1', { criterionCode: 'c1' });
    const verify = await RUNS.stage(env, 'BL', run({ kind: 'baseline' }));
    assert.equal(verify.key, 'verify'); assert.deepEqual(await to(verify), ['other']);
});
test('future assessments wait, and scoring or reading never triggers delivery', () => {
    assert.equal(RUNS.live(run({ scheduledDate: '2099-01-01' })), false); assert.equal(RUNS.live(run({})), true);
    for (const r of ['result', 'assessment', 'dashboard', 'snapshot', 'attachment.upload']) assert.equal(RUNS.routes.test('org.maturity.' + r), false, r);
    for (const r of ['submit', 'review', 'finalize', 'baseline.verify']) assert.ok(RUNS.routes.test('org.maturity.' + r), r);
});
test('improvement actions go to the owner, then to an independent verifier', async () => {
    cfg();
    const base = { configurationId: 'C', siteId: 'A', owner: 'author', title: 'Fix', dueDate: '2027-01-01' };
    assert.deepEqual(await to(await ACTS.stage(env, 'X', { ...base, status: 'open' })), ['author']);
    assert.deepEqual(await to(await ACTS.stage(env, 'X', { ...base, status: 'verification', submittedBy: 'author', submittedAt: 't' })), ['other']);
});
