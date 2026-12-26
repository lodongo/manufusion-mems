import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_FINANCE as R, MODELS, advise, bestMix, compare, depreciation, impact, impliedRate, irr, measure, mirr, npv, oldAssets, payback, planGaps, readFinanceRules, readPlan, readReplacement, runModel, schedule, wacc, weighExit } from '../../src/shared/projectFinance.ts';
import { DEFAULT_TEAM, answers, readTeamRules, teamPct } from '../../src/shared/projectSetup.ts';

const near = (a, b, e = 0.02) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`), total = (l) => l.reduce((s, x) => s + x, 0), base = { ...R.terms.loan, feePct: 0 };
test('standard formulas agree with known answers', () => {
    near(npv(10, [-1000, 500, 500, 500]), 243.43); near(irr([-1000, 500, 500, 500]), 23.375, 0.01); near(mirr([-1000, 500, 500, 500], 10, 12), 19.04, 0.01); near(payback([-1000, 500, 500, 500]), 2); near(payback([-1000, 500, 500, 500], 10), 2.35, 0.01);
    assert.equal(irr([100, 100]), null); near(wacc({ equityPct: 18, debtSharePct: 50, borrowPct: 14, taxPct: 30 }), 13.9);
});
test('every way to repay ends at zero and repays exactly what was borrowed', () => {
    for (const way of ['annuity', 'principal', 'bullet', 'flat']) for (const more of [{}, { graceMonths: 6 }, { depositPct: 20 }, { balloonPct: 25 }, { advance: true }]) { const rows = schedule(1_000_000, { ...base, way, ...more }); near(total(rows.map((r) => r.principal)), 1_000_000, 1); near(rows.at(-1).balance, 0, 1); }
    near(schedule(1_000_000, base)[1].payment, 23_268.25); near(schedule(1_000_000, { ...base, balloonPct: 25 }).at(-1).payment, 250_000 + schedule(1_000_000, { ...base, balloonPct: 25 })[1].payment, 1);
});
test('a rate hidden in a price offered is found again', () => { const t = { ...R.terms.lease, ratePct: 17 }, yearly = total(schedule(500_000, t).filter((r) => r.no > 0 && r.no <= 60).map((r) => r.payment)) / 5; near(impliedRate(500_000, { ...t, yearly }), 17, 0.01); });
test('depreciation never goes below the value at the end', () => { for (const m of ['straight_line', 'reducing_balance', 'digits']) { const d = depreciation(100_000, 8, 10, m); near(total(d), 90_000); assert.ok(d.every((x) => x >= -0.01)); } });
const plan = readPlan({ life: 10, residualPct: 10, benefit: 900_000, upkeep: 150_000, costRisePct: 0, sources: [{ code: 'cash', pct: 40 }, { code: 'loan', pct: 60 }] }, R), cost = { total: 2_000_000, capital: 1_800_000, old: 0, oldGain: 0 };
test('the years add up: profit, cash and debt agree with each other', () => {
    const x = impact(plan, cost), all = (k) => total(x.years.map((y) => y[k]));
    near(all('principal'), 1_200_000, 1); near(all('cash'), all('net') + all('depreciation') - all('principal') - 1_800_000 + 1_200_000 + 180_000, 2); near(x.years.at(-1).owed, 0, 1); near(x.years[0].profit, -200_000 - 12_000, 1);
    const own = impact(readPlan({ ...plan, sources: [{ code: 'cash', pct: 100 }] }, R), cost); near(total(own.years.map((y) => y.cash)), total(measure(plan, cost).flows), 2);
});
test('a limited source is never proposed for the whole project, and every model can be compared', () => { const l = compare(plan, cost, R, { available: 0 }); assert.ok(!l.some((x) => ['sale', 'grant'].includes(x.code))); assert.equal(l.length, MODELS.length - 2); assert.ok(l.every((x) => Number.isFinite(x.yearCost) && x.yearCost > 0)); assert.ok(l.find((x) => x.code === 'cash').warnings.length); assert.equal(runModel('grant', 500, R.terms.grant, { horizon: 10, capital: 500, life: 5, residualPct: 0, method: 'straight_line' }).grant[5], 100); });
test('when no single way passes, a mix with own cash is advised', () => {
    const tight = readPlan({ ...plan, benefit: 560_000 }, R), money = { available: 1_000_000 }, l = compare(tight, cost, R, money).filter((x) => x.code !== 'equity'), mix = bestMix(tight, cost, R, l, money);
    assert.ok(l.every((x) => !x.fits)); assert.ok(mix && mix.cover >= R.minCover); assert.equal(total(mix.sources.map((x) => x.pct)), 100); assert.ok(mix.sources[0].pct <= 50); assert.match(advise(l, String, mix).text, /Own cash \d+% with/);
    assert.ok(!compare(plan, cost, R, { available: null }).find((x) => x.code === 'equity').fits);
});
test('the old asset: gain, tax and who gets the money', () => {
    const o = { way: 'sell', proceeds: 80, removal: 10, cleaning: 0, transport: 0, selling: 0 }; assert.deepEqual(weighExit(o, 50, 30), { costs: 10, net: 70, gain: 20, tax: 6, after: 64 }); assert.equal(weighExit({ ...o, way: 'spare' }, 50, 30).gain, -10);
    const rep = (more) => readReplacement({ assets: [{ tag: 'AST-000001', book: 50, chosen: 'sell', reason: 'Ten characters', options: [o] }], ...more }); assert.equal(oldAssets(rep({ money: 'organization' }), 30).toProject, 0); assert.equal(oldAssets(rep({ money: 'project' }), 30).toProject, 80); assert.equal(oldAssets(rep({ costs: 'department' }), 30).projectCosts, 0);
    assert.ok(planGaps(readPlan({ sources: [{ code: 'cash', pct: 90 }] }, R), null, true).some((g) => /100%/.test(g)));
});
test('settings from outside stay within their limits', () => { const x = readFinanceRules({ on: ['ppp', 'nothing'], taxPct: 900, terms: { loan: { years: 900, perYear: 7 } } }); assert.deepEqual(x.on, ['cash', 'ppp']); assert.deepEqual([x.taxPct, x.terms.loan.years, x.terms.loan.perYear], [70, 40, 12]); assert.throws(() => readTeamRules({ ...DEFAULT_TEAM, minTeam: { small: 5, medium: 2, large: 3 } }), /Larger/); });
test('without an answer the next level up may answer', () => {
    const m = { needId: 'T1', role: 'PROD', nodeId: 'C', uid: 'A', name: 'A', status: 'asked', askedAt: '2026-01-01T00:00:00Z', at: '', manager: { status: 'asked', uids: ['M'], title: 'M', upUids: ['U'], upTitle: 'U', askedAt: '', by: '', byName: '', at: '' } };
    assert.deepEqual(answers(m, 3, '2026-01-03T00:00:00Z').uids, ['A']); assert.deepEqual(answers(m, 3, '2026-01-04T00:00:00Z').uids, ['A', 'M']);
    const yes = { ...m, status: 'accepted', manager: { ...m.manager, askedAt: '2026-01-04T00:00:00Z' } }; assert.deepEqual(answers(yes, 3, '2026-01-05T00:00:00Z').uids, ['M']); assert.deepEqual(answers(yes, 3, '2026-01-08T00:00:00Z').uids, ['M', 'U']);
    assert.equal(teamPct([]), null);
});
