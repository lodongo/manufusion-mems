import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_MODULE_METADATA } from '../../backend/moduleDefaults.ts';
import { AST_STAGE_OF_PHASE, PERM, PRJ_LIST_KEYS, PRJ_PHASES, REGISTERS, SPEC_BY_TYPE, prjNumber, PRJ_ID } from '../../backend/prjSpec.ts';
import { budgetView, cleanEntry, cleanTasks, cleanTender, cleanWbs, commitmentCheck, contractView, gateChecks, hseStats, ipcCalc, retentionAmount, scoreProject, tenderEvaluation } from '../../backend/prjModel.ts';

const lists = Object.fromEntries(PRJ_LIST_KEYS.map((k) => [k, DEFAULT_MODULE_METADATA.PRJ.find((l) => l.key === k).items.map((x) => ({ code: x.code, label: x.label, category: x.category ?? '', description: x.description ?? '', color: x.color ?? '', selectable: x.selectable !== false }))]));
const E = (type, code, status, data, extra = {}) => ({ id: code, projectId: 'PRJ_2026_000001', type, code, status, data, createdBy: 'u1', createdByName: 'A', createdAt: '2026-01-01T00:00:00Z', updatedBy: 'u1', updatedAt: '', approval: null, history: [], ...extra });
const con = E('contract', 'CON-0001', 'active', { sum: 1_000_000, retentionPct: 5, retentionLimitPct: 5, advancePct: 10, advanceRecoveryPct: 25, ldCapPct: 10, perfSecurityPct: 10, completion: '2027-06-30', noticeDays: 28, start: '2026-07-01' });

test('PRJ metadata: every list codified, phases fixed, FIDIC forms present', () => {
    for (const k of PRJ_LIST_KEYS) { assert.ok(lists[k].length >= 3, k); for (const x of lists[k]) assert.match(x.code, /^P[A-Z]{2}-\d{2,3}(-\d{2})?$/, `${k} ${x.code}`); }
    assert.deepEqual(lists.prjPhases.map((x) => x.code), PRJ_PHASES.map((_, i) => `PPH-0${i + 1}`));
    assert.ok(lists.prjContractForms.some((x) => /Red Book 2017/.test(x.label)) && lists.prjContractForms.some((x) => /Subcontract 2019/.test(x.label)));
    assert.equal(AST_STAGE_OF_PHASE.execution, 'delivery'); assert.equal(AST_STAGE_OF_PHASE.closeout, 'acceptance');
    assert.equal(prjNumber(2026, 3), 'PRJ_2026_000003'); assert.match(prjNumber(2026, 3), PRJ_ID);
});

test('every register names only metadata lists and existing permissions, and money goes through the chart of authority', () => {
    const lk = new Set(PRJ_LIST_KEYS);
    for (const r of REGISTERS) {
        for (const f of [...r.fields, ...r.actions.flatMap((a) => a.fields ?? [])]) if (f.kind === 'list') assert.ok(lk.has(f.list), `${r.type}.${f.key}`);
        for (const a of r.actions) assert.ok(PERM[a.perm], `${r.type}.${a.key}`);
        assert.ok(r.statuses[r.initial], r.type);
    }
    for (const t of ['contract', 'variation', 'claim', 'ipc', 'retention', 'change']) assert.ok(SPEC_BY_TYPE[t].actions.some((a) => a.coa), `${t} uses the chart of authority`);
    for (const [t, a] of [['incident', 'close'], ['ncr', 'close'], ['punch', 'close'], ['certificate', 'issue'], ['contractorScore', 'confirm']]) assert.ok(SPEC_BY_TYPE[t].actions.find((x) => x.key === a).independent, `${t}.${a} is independent`);
});

test('FIDIC payment certificate: retention capped, advance paid then recovered, net of previous certificates', () => {
    const first = ipcCalc(con, { grossToDate: 200_000, materialsOnSite: 0, ldDeduction: 0, otherDeductions: 0 }, []);
    assert.equal(first.retentionToDate, 10_000);
    assert.equal(first.advanceRecoveredToDate, 25_000); // (200k - 10% of 1M) x 25%
    assert.equal(first.netDue, 200_000 - 10_000 - 25_000 + 100_000);
    const i1 = E('ipc', 'IPC-0001', 'certified', { contract: 'CON-0001', periodEnd: '2026-08-31', grossToDate: 200_000, calc: first });
    const second = ipcCalc(con, { grossToDate: 1_000_000, materialsOnSite: 0, ldDeduction: 0, otherDeductions: 0 }, [i1]);
    assert.equal(second.retentionToDate, 50_000, 'capped at 5% of the contract');
    assert.equal(second.advanceRecoveredToDate, 100_000, 'fully recovered');
    assert.equal(second.netDue, 1_000_000 - 50_000 - 100_000 + 100_000 - first.netDue);
    assert.throws(() => ipcCalc(con, { grossToDate: 100_000 }, [i1]), /cannot be less/);
    assert.throws(() => ipcCalc(con, { grossToDate: 300_000, ldDeduction: 200_000 }, [i1]), /cap/);
});

test('contract view, retention release and budget control', () => {
    const i1 = E('ipc', 'IPC-0001', 'paid', { contract: 'CON-0001', periodEnd: '2026-08-31', calc: ipcCalc(con, { grossToDate: 400_000 }, []) });
    const v1 = E('variation', 'VAR-0001', 'approved', { contract: 'CON-0001', cost: 50_000, days: 10 });
    const all = [con, i1, v1];
    const v = contractView(con, all);
    assert.equal(v.revisedSum, 1_050_000); assert.equal(v.eotDays, 10); assert.equal(v.revisedCompletion, '2027-07-10'); assert.equal(v.retentionHeld, 20_000);
    assert.throws(() => retentionAmount(con, all, 'first'), /taken over/);
    assert.equal(retentionAmount({ ...con, status: 'taken_over' }, all, 'first'), 10_000);
    const p = { budget: { base: 1_200_000, contingency: 100_000 }, wbs: [] };
    const b = budgetView(p, all);
    assert.equal(b.working, 1_100_000); assert.equal(b.committed, 1_050_000);
    assert.match(commitmentCheck(p, all, 100_000), /over the working budget/);
    assert.equal(commitmentCheck(p, [...all, E('change', 'CHG-0001', 'approved', { cost: 100_000, contingency: true })], 100_000), '');
});

test('entries are validated against the specification', () => {
    const lk = { lists, wbs: new Set(['1']), contracts: new Map([['CON-0001', con]]), entries: new Map(), vendors: new Map([['V1', 'BuildCo']]) };
    assert.throws(() => cleanEntry(SPEC_BY_TYPE.contract, { title: 'Civil works', kind: 'subcontract', vendor: 'V1', form: 'PCF-001', method: 'PPM-001', wbs: '1', sum: 10, start: '2026-01-01', completion: '2026-06-01', scope: 'x'.repeat(40) }, lk), /main contract/);
    assert.throws(() => cleanEntry(SPEC_BY_TYPE.contract, { title: 'Civil works', kind: 'main', vendor: 'NOPE', form: 'PCF-001', method: 'PPM-001', wbs: '1', sum: 10, start: '2026-01-01', completion: '2026-06-01', scope: 'x'.repeat(40) }, lk), /approved vendor/);
    const ok = cleanEntry(SPEC_BY_TYPE.contract, { title: 'Civil works', kind: 'main', vendor: 'V1', form: 'PCF-001', method: 'PPM-001', wbs: '1', sum: 10, start: '2026-01-01', completion: '2026-06-01', scope: 'x'.repeat(40) }, lk);
    assert.equal(ok.retentionPct, 5); assert.equal(ok.noticeDays, 28);
    const red = lists.prjRag.find((x) => x.label === 'Red').code;
    assert.throws(() => cleanEntry(SPEC_BY_TYPE.report, { periodEnd: '2026-01-31', overall: red, ragSchedule: red, ragCost: red, ragQuality: red, ragSafety: red, summary: 'A summary of more than twenty characters.' }, lk), /escalation/);
    assert.equal(cleanEntry(SPEC_BY_TYPE.variation, { contract: 'CON-0001', reason: 'PVR-001', description: 'Omit the second loading bay from the slab.', instructed: '2026-03-01', cost: -100, days: 0 }, lk).cost, -100, 'an omission may be negative');
    assert.throws(() => cleanEntry(SPEC_BY_TYPE.ipc, { contract: 'CON-0001', periodEnd: '2026-03-01', grossToDate: -5 }, lk), /between/);
});

test('schedule: tasks on WBS elements, dependencies with lag, loops refused, critical path', () => {
    const t = (id, start, end, extra = {}) => ({ id, name: `Task ${id}`, wbs: '1', start, end, progress: 0, owner: '', milestone: false, budget: 0, predecessors: [], resources: [], ...extra });
    const tasks = cleanTasks([t('T-001', '2027-01-04', '2027-01-08'), t('T-002', '2027-01-04', '2027-01-06', { predecessors: [{ id: 'T-001', lag: 2 }] })], lists, new Set(['1']));
    assert.equal(tasks.length, 2);
    assert.throws(() => cleanTasks([t('T-001', '2027-01-01', '2027-01-02', { wbs: '9' })], lists, new Set(['1'])), /WBS/);
    assert.throws(() => cleanTasks([t('T-001', '2027-01-01', '2027-01-02', { predecessors: [{ id: 'T-002', lag: 0 }] }), t('T-002', '2027-01-01', '2027-01-02', { predecessors: [{ id: 'T-001', lag: 0 }] })], lists, new Set(['1'])), /Dependency loop/);
});

test('WBS: codes, parents and budgets roll up', () => {
    const w = cleanWbs([{ code: '1', name: 'Civil works', discipline: 'PDS-001', budget: 500 }, { code: '1.1', name: 'Foundations', discipline: 'PDS-001', budget: 300 }, { code: '2', name: 'Mechanical', discipline: 'PDS-003', budget: 400 }], lists, 1000);
    assert.equal(w.find((x) => x.code === '1.1').parent, '1');
    assert.throws(() => cleanWbs([{ code: '1.1', name: 'Orphan', discipline: 'PDS-001', budget: 1 }], lists, 0), /parent/);
    assert.throws(() => cleanWbs([{ code: '1', name: 'Too much', discipline: 'PDS-001', budget: 2000 }], lists, 1000), /exceed the working budget/);
    assert.throws(() => cleanWbs([{ code: '1', name: 'Parent', discipline: 'PDS-001', budget: 100 }, { code: '1.1', name: 'Child', discipline: 'PDS-001', budget: 200 }], lists, 1000), /children/);
});

test('tender: two envelopes, committee scores, combined evaluation', () => {
    const wbs = new Set(['1']);
    assert.throws(() => cleanTender({ title: 'Civil works tender', scope: 'x'.repeat(40), wbs: '1', method: 'PPM-001', form: 'PCF-001', closingDate: '2026-09-01', estimate: 1, criteria: [{ code: 'PTC-001', weight: 50 }, { code: 'PTC-002', weight: 40 }], committee: ['a', 'b', 'c'] }, lists, wbs), /total 100/);
    assert.throws(() => cleanTender({ title: 'Civil works tender', scope: 'x'.repeat(40), wbs: '1', method: 'PPM-001', form: 'PCF-001', closingDate: '2026-09-01', estimate: 1, criteria: [{ code: 'PTC-001', weight: 50 }, { code: 'PTC-002', weight: 50 }], committee: ['a', 'b'] }, lists, wbs), /3 to 9/);
    const t = { criteria: [{ code: 'PTC-001', weight: 60 }, { code: 'PTC-002', weight: 40 }], committee: ['a', 'b', 'c'], techWeightPct: 70, passMarkPct: 60, bidBondPct: 2,
        bids: [{ id: 'BID-01', vendor: 'V1', vendorName: 'A', late: false, bidBond: true, price: 100, scores: { a: { 'PTC-001': 8, 'PTC-002': 8 }, b: { 'PTC-001': 8, 'PTC-002': 8 }, c: { 'PTC-001': 8, 'PTC-002': 8 } } },
            { id: 'BID-02', vendor: 'V2', vendorName: 'B', late: false, bidBond: true, price: 80, scores: { a: { 'PTC-001': 7, 'PTC-002': 7 }, b: { 'PTC-001': 7, 'PTC-002': 7 }, c: { 'PTC-001': 7, 'PTC-002': 7 } } },
            { id: 'BID-03', vendor: 'V3', vendorName: 'C', late: false, bidBond: false, price: 50, scores: { a: { 'PTC-001': 9, 'PTC-002': 9 }, b: { 'PTC-001': 9, 'PTC-002': 9 }, c: { 'PTC-001': 9, 'PTC-002': 9 } } }] };
    const ev = tenderEvaluation(t);
    assert.equal(ev.complete, true);
    assert.equal(ev.rows.find((r) => r.id === 'BID-03').qualified, false, 'no bid security');
    assert.equal(ev.best.id, 'BID-01'); // 80 x 0.7 + 80 x 0.3 = 80 beats 70 x 0.7 + 100 x 0.3 = 79
    assert.equal(ev.rows.find((r) => r.id === 'BID-02').combined, 79);
});

test('gate readiness and HSE rates', () => {
    const p = { phase: 'award', charter: {}, schedule: { tasks: [] }, wbs: [], checklist: {} };
    const checks = gateChecks(p, [con], lists, '2026-12-02');
    assert.equal(checks.find((c) => c.code === 'security').ok, false, 'performance security missing');
    const lti = lists.prjIncidentTypes.find((x) => /Lost time/.test(x.label)).code;
    const h = hseStats([E('manhours', 'MHR-0001', 'verified', { hours: 500_000 }), E('incident', 'INC-0001', 'closed', { incidentType: lti, date: '2026-11-01' })], lists, '2026-12-02');
    assert.equal(h.ltifr, 2); assert.equal(h.trir, 0.4); assert.equal(h.daysSinceLti, 31);
});

test('project scorecard weights the dimensions that can be scored', () => {
    const sc = scoreProject({ budget: { base: 100, contingency: 0 }, schedule: { tasks: [] }, baselines: [], wbs: [] }, [], lists, {}, '2026-12-02', null);
    assert.ok(sc.dims.length === 10 && sc.total >= 0 && sc.total <= 100);
    assert.equal(sc.dims.find((d) => d.code === 'PSC-001').score, null, 'no schedule, not scored');
});

test('PRJ wiring: routes guarded, roles and separation of duties, adapters, navigation', () => {
    const src = readFileSync(new URL('../../backend/prj.ts', import.meta.url), 'utf8');
    for (const r of ['org.prj.entry-act', 'org.prj.tender', 'org.prj.scorecard', 'org.prj.action', 'org.prj.assign']) assert.ok(src.includes(`'${r}'`), r);
    assert.match(src, /You prepare this tender, so you cannot sit on its evaluation committee/);
    assert.match(src, /Bid prices stay sealed|price: null/);
    assert.match(src, /commitmentCheck\(/);
    assert.match(src, /mirrorFromProject/);
    const policy = readFileSync(new URL('../../backend/permissionPolicy.ts', import.meta.url), 'utf8');
    for (const k of ['prj_project_manager', 'prj_commercial_manager', 'prj_tender_committee', 'prj_sponsor', 'prj_performance_reviewer', 'prj-manage-approve', 'prj-commercial-tender', 'prj-commercial-finance', 'prj-manage-score']) assert.ok(policy.includes(k), k);
    assert.match(readFileSync(new URL('../../backend/workflowAdapters.ts', import.meta.url), 'utf8'), /prjProjects, prjEntries/);
    assert.match(readFileSync(new URL('../../backend/index.ts', import.meta.url), 'utf8'), /\.\.\.prjRoutes,/);
    assert.match(readFileSync(new URL('../../src/org/OrgHomePage.tsx', import.meta.url), 'utf8'), /PRJ: PRJ_SUBMODULES/);
});

test('KPIs, closure trackers, near misses and risk breakdown come from the records', async () => {
    const { closureStats, nearMissTracker, riskBreakdown, projectKpis, progressView, costView } = await import('../../backend/prjKpi.ts');
    const today = '2026-12-02';
    const nm = lists.prjIncidentTypes.find((x) => x.label === 'Near miss').code, lti = lists.prjIncidentTypes.find((x) => /Lost time/.test(x.label)).code;
    const hist = (status, at) => [{ at: '2026-11-01T00:00:00Z', status: 'open' }, { at, status }];
    const all = [
        E('action', 'ACN-0001', 'verified', { title: 'Fix guard', due: '2026-11-10', owner: 'u1' }, { createdAt: '2026-11-01T00:00:00Z', history: hist('verified', '2026-11-08T00:00:00Z') }),
        E('action', 'ACN-0002', 'verified', { title: 'Train crew', due: '2026-11-05', owner: 'u1' }, { createdAt: '2026-11-01T00:00:00Z', history: hist('verified', '2026-11-20T00:00:00Z') }),
        E('action', 'ACN-0003', 'open', { title: 'Barricade', due: '2026-11-30', owner: 'u2' }, { createdAt: '2026-11-15T00:00:00Z' }),
        E('action', 'ACN-0004', 'open', { title: 'Inspect', due: '2026-12-20', owner: 'u2' }, { createdAt: '2026-11-25T00:00:00Z' }),
        E('incident', 'INC-0001', 'closed', { incidentType: nm, date: '2026-11-20' }), E('incident', 'INC-0002', 'closed', { incidentType: nm, date: '2026-11-21' }), E('incident', 'INC-0003', 'investigating', { incidentType: lti, date: '2026-11-22' }),
        E('raid', 'RSK-0001', 'open', { raidType: 'PRT-001', category: 'PRK-003', title: 'Late filler', probability: 4, impact: 4, action: 'Expedite', due: '2026-12-31', owner: 'P' }),
        E('raid', 'RSK-0002', 'closed', { raidType: 'PRT-001', category: 'PRK-003', title: 'Rain', probability: 2, impact: 2 }),
    ];
    const cl = closureStats(all, today);
    const a = cl.find((r) => r.type === 'action');
    assert.equal(a.total, 4); assert.equal(a.closed, 2); assert.equal(a.closureRate, 50); assert.equal(a.overdue, 1); assert.equal(a.onTimeRate, 50); assert.equal(a.avgDaysToClose, 13);
    const n = nearMissTracker(all, lists, today);
    assert.equal(n.nearMisses, 2); assert.equal(n.recordable, 1); assert.equal(n.ratio, 2);
    const r = riskBreakdown(all, lists, today);
    assert.equal(r.heat[1][3], 1, 'probability 4, impact 4'); assert.equal(r.high, 1); assert.equal(r.closureRate, 50); assert.equal(r.responseReadiness, 100);
    const p = { budget: { base: 1000, contingency: 100 }, wbs: [{ code: '1', name: 'Civil', budget: 900 }], schedule: { tasks: [
        { id: 'T-001', wbs: '1', start: '2026-11-01', end: '2026-11-20', progress: 100, milestone: false, budget: 500, predecessors: [], resources: [], actualFinish: '2026-11-25' },
        { id: 'T-002', wbs: '1', start: '2026-11-21', end: '2026-11-30', progress: 40, milestone: false, budget: 400, predecessors: [], resources: [] }] }, baselines: [], checklist: {}, phaseDates: { initiation: { start: '2026-09-01' } } };
    const pv = progressView(p, today);
    assert.equal(pv.tasks.overdue, 1); assert.equal(pv.taskCompletionRate, 0, 'the completed task finished late');
    const k = projectKpis(p, all, lists, today);
    const kpi = (code) => k.groups.flatMap((g) => g.kpis).find((x) => x.code === code);
    assert.equal(kpi('ACR').value, 50); assert.equal(kpi('ACR').rating, 'bad');
    assert.equal(kpi('AOD').value, 1);
    assert.equal(kpi('NMR').value, 2); assert.equal(kpi('HRE').value, 1);
    assert.equal(kpi('CCR').value, 0, 'no progress report in three months');
    assert.equal(kpi('QPR').rating, 'na', 'no inspections yet: not guessed');
    assert.ok(k.health > 0 && k.health <= 100);
    assert.ok(costView(p, all, today).curve.length >= 2);
});

test('projects are only promoted through the acquisition project route; actions are owned and verified', () => {
    const src = readFileSync(new URL('../../backend/prj.ts', import.meta.url), 'utf8');
    assert.ok(!src.includes("'org.prj.create'"), 'no direct chartering');
    assert.ok(!readFileSync(new URL('../../backend/permissionPolicy.ts', import.meta.url), 'utf8').includes('PRJ.create'));
    assert.match(src, /createProjectFromAcquisition/);
    assert.match(src, /An action is marked done by its owner/);
    assert.ok(SPEC_BY_TYPE.action.actions.find((a) => a.key === 'verify').independent);
    assert.match(src, /'org\.prj\.portfolio'/);
});
