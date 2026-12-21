import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SPLIT_TOTAL, isDefaultSplit, normalizeSplit, pctUnits, splitAmount, splitProblems } from '../../src/shared/costSplit.ts';
import { RESPONSIBILITY_ACKNOWLEDGEMENT, RESPONSIBILITY_VERSION, responsibilityNotice, verificationProblems } from '../../src/shared/postingVerification.ts';

const src = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('cost center split: percentages to 5 decimals that add up to exactly 100%', () => {
    assert.deepEqual(splitProblems(undefined), [], 'no split = 100% to the default cost center');
    assert.deepEqual(splitProblems([{ ccId: 'A', pct: '60.12345' }, { ccId: 'B', pct: '39.87655' }]), []);
    assert.deepEqual(splitProblems([{ ccId: 'A', pct: 33.33333 }, { ccId: 'B', pct: 33.33333 }, { ccId: 'C', pct: 33.33334 }]), []);
    assert.match(splitProblems([{ ccId: 'A', pct: '60.12345' }, { ccId: 'B', pct: '39.87654' }])[0], /exactly 100% \(now 99\.99999%\)/);
    assert.match(splitProblems([{ ccId: 'A', pct: '60.123456' }, { ccId: 'B', pct: '39.876544' }])[0], /5 decimals/);
    assert.match(splitProblems([{ ccId: 'A', pct: '0' }, { ccId: 'B', pct: '100' }])[0], /above 0/);
    assert.match(splitProblems([{ ccId: 'A', pct: '-10' }, { ccId: 'B', pct: '110' }])[0], /percentage/);
    assert.match(splitProblems([{ ccId: 'A', pct: '50' }, { ccId: 'A', pct: '50' }])[0], /twice/);
    assert.match(splitProblems([{ ccId: '', pct: '100' }])[0], /cost center/);
    assert.match(splitProblems([])[0], /at least one/);
    assert.match(splitProblems(Array.from({ length: 11 }, (_, i) => ({ ccId: 'C' + i, pct: '1' })))[0], /at most 10/);
    assert.match(splitProblems([{ ccId: 'A', pct: '100' }], (id) => id !== 'A')[0], /not open for posting/);
    assert.equal(pctUnits('100'), SPLIT_TOTAL);
    assert.deepEqual(normalizeSplit(undefined, 'WO_CC'), [{ ccId: 'WO_CC', pct: 100 }]);
    assert.deepEqual(normalizeSplit([{ ccId: 'A', pct: '60.12345' }, { ccId: 'B', pct: '39.87655' }], 'A'), [{ ccId: 'A', pct: 60.12345 }, { ccId: 'B', pct: 39.87655 }]);
    assert.equal(isDefaultSplit([{ ccId: 'A', pct: 100 }], 'A'), true);
    assert.equal(isDefaultSplit([{ ccId: 'B', pct: 100 }], 'A'), false);
});

test('split amounts are to the cent and always add up to the posted amount', () => {
    const cents = (parts) => Math.round(parts.reduce((a, p) => a + p.amount, 0) * 100);
    const thirds = [{ ccId: 'A', pct: 33.33333 }, { ccId: 'B', pct: 33.33333 }, { ccId: 'C', pct: 33.33334 }];
    assert.deepEqual(splitAmount(100, thirds).map((p) => p.amount), [33.33, 33.33, 33.34]);
    for (const amount of [0.01, 0.02, 1, 99.99, 1234.57, 1e6 + 0.03, -250.75]) {
        for (const split of [thirds, [{ ccId: 'A', pct: 60.12345 }, { ccId: 'B', pct: 39.87655 }], [{ ccId: 'A', pct: 99.99999 }, { ccId: 'B', pct: 0.00001 }]]) {
            const parts = splitAmount(amount, split);
            assert.equal(cents(parts), Math.round(amount * 100), `${amount} split ${JSON.stringify(split)}`);
            for (const p of parts) assert.ok(Math.abs(p.amount * 100 - Math.round(p.amount * 100)) < 1e-6, 'whole cents');
        }
    }
    assert.deepEqual(splitAmount(0.01, [{ ccId: 'A', pct: 50 }, { ccId: 'B', pct: 50 }]).map((p) => p.amount), [0.01, 0], 'ties go to the earlier share');
});

test('procurement verification: every line confirmed as it stands now', () => {
    const lines = [{ key: '1', costCenterId: 'CC1', glCode: '610000' }, { key: '2', costCenterId: 'CC2', glCode: '620000' }];
    assert.deepEqual(verificationProblems(lines, lines), []);
    assert.match(verificationProblems(lines, undefined)[0], /Verify/);
    assert.match(verificationProblems(lines, [lines[0]])[0], /every line/);
    assert.match(verificationProblems(lines, [lines[0], { ...lines[1], costCenterId: 'OTHER' }])[0], /Line 2: the cost center changed/);
    assert.match(verificationProblems(lines, [{ ...lines[0], glCode: '999999' }, lines[1]])[0], /Line 1: the GL account changed/);
});

test('PO approval notice of responsibility is versioned and names the commitment', () => {
    const text = responsibilityNotice({ amount: 'KES 1,200,000.00', vendor: 'Acme Ltd', level: 'L2', position: 'Plant Manager' });
    for (const part of ['KES 1,200,000.00', 'Acme Ltd', 'level L2', 'as Plant Manager', 'Chart of Authority', 'personally accountable', 'recorded permanently', 'disciplinary']) assert.ok(text.includes(part), part);
    assert.equal(RESPONSIBILITY_VERSION, 1);
    assert.match(RESPONSIBILITY_ACKNOWLEDGEMENT, /personal responsibility/);
});

test('safety bypass is gated to the super admin in test mode and relaxes assessment and planning only', () => {
    const b = src('backend/maintenanceSafetyBypass.ts');
    assert.match(b, /ctx\.role === 'org_super_admin' && ctx\.testMode === true/);
    assert.match(b, /testModeActiveFor\(ctx\.orgId\)/);
    assert.match(b, /SAFETY_BYPASS_MAX_HOURS = 24/);
    assert.match(b, /orgRoute\('org\.mnt\.safety_bypass\.status', 'MNT\.view'/);
    assert.match(b, /orgRoute\('org\.mnt\.safety_bypass\.set', 'ADM\.workflows'/);
    assert.match(b, /Math\.min\(Date\.now\(\) \+ hours \* 3600000/, 'never outlasts test mode');
    assert.match(b, /record\(ctx, on \? 'org\.mnt\.safety_bypass\.enable' : 'org\.mnt\.safety_bypass\.disable'/, 'audited');
    assert.match(b, /bypass\(ctx, 'mnt\.safety_bypass\.' \+ rule\)/, 'every relaxed gate is in the test mode audit');
    assert.match(src('backend/index.ts'), /\.\.\.maintenanceSafetyBypassRoutes/);
    const m = src('backend/maintenance.ts');
    for (const rule of ['machine_status', 'energy_sources', 'permits', 'loto', 'live_work']) assert.ok(m.includes(`relax('assessment.${rule}')`), rule);
    assert.match(m, /assessment\.equipment_safety_incomplete/);
    assert.match(m, /assessment\.intolerable_residual_risk/);
    assert.match(src('backend/safEquipment.ts'), /safetyBypassed:true/, 'a relaxed snapshot is marked');
    assert.match(src('backend/maintenanceTaskRisk.ts'), /after\.tolerability==='Intolerable'&&!allowIntolerable\?\.\(\)/);
    const ops = src('backend/maintenanceOperations.ts');
    assert.match(ops, /planning\.risk_review/);
    assert.match(ops, /planning\.task_risk/);
    // Execution, isolation and safety sign-off are not relaxed by this bypass.
    for (const f of ['backend/maintenanceExecution.ts', 'backend/maintenanceClosure.ts']) {
        try { assert.doesNotMatch(src(f), /safetyBypassActive|relaxSafety/, f); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    // Every safety condition of the equipment snapshot is covered as a whole (no `a || b && !relax()` gaps).
    const eq = src('backend/safEquipment.ts');
    assert.doesNotMatch(eq, /\|\|[^()|]*&&!relax\(\)\)throw/, 'no relax() bound only to the last condition');
    for (const fixed of ["if((!classificationVerdict.complete||!primary||decision.code!==primary)&&!relax())", "if((selectedDevices.length!==deviceIds.length||selectedDevices.some(x=>!str(x.tag)))&&!relax())", "if(missing&&!relax())"]) assert.ok(eq.includes(fixed), fixed);
    // All work orders, PM included: PM safety review, risk review and readiness; recorded on the order at readiness.
    assert.match(ops, /catch\(e\)\{if\(e instanceof HttpError&&relaxSafety\(await safetyBypassActive\(ctx\),ctx,'planning\.pm_safety_review'\)\)return null;throw e;\}/);
    assert.match(ops, /const relaxed = !reviewed && await safetyBypassActive\(ctx\);/, 'readiness item for every order type, not audited on read');
    assert.doesNotMatch(ops, /wo\.data\.source!=='preventive_maintenance'&&relaxSafety/);
    assert.match(ops, /note: 'Bypassed in test mode \(safety bypass\)', bypassed: true/);
    assert.match(ops, /pmSafetyBypassedAt: at/);
    assert.match(ops, /!!t\.pmSafetyBypassedAt&&await safetyBypassInForce\(ctx\.orgId\)/, 'the PM schedule check honours a recorded bypass only while it is in force');
    assert.match(ops, /planning\.stored_energy/);
    assert.match(m, /assessment\.task_risk_missing/);
    assert.match(m, /safetyBypass:\{at:now,by:ctx\.uid/);
    const form = src('src/org/MntTaskAssessment.tsx');
    assert.match(form, /if\(safetyBypass\.applies\)return \[\];/, 'the form does not block what the server accepts under the bypass');
    assert.match(src('src/org/MntWorkOrder.tsx'), /<MntSafetyBypassBanner applied=\{wo\.safetyBypass\}\/>/);
    const ui = src('src/org/MntSafetyBypass.tsx');
    assert.match(ui, /safety-bypass'/);
    assert.match(ui, /\$\{API\}\/set/);
    assert.match(ui, /phrase/);
    assert.match(src('src/org/MntSetup.tsx'), /safety_bypass/);
    assert.match(src('src/org/MntWorkOrder.tsx'), /MntSafetyBypassBanner/);
});

test('work order posting plan: verified split and GL accounts before readiness, used at issue and service acceptance', () => {
    const ops = src('backend/maintenanceOperations.ts');
    assert.match(ops, /key: 'posting', label: 'Posting verified \(cost center split and GL accounts\)'/);
    assert.match(ops, /verify_posting/);
    assert.match(ops, /verifiedPostingPlan\(ctx, wo, b as Obj/);
    assert.equal((ops.match(/requirePostingVerified\(b\)/g) || []).length, 4, 'every maintenance purchase requirement needs verification');
    const plan = src('backend/maintenancePostingPlan.ts');
    assert.match(plan, /body\.verified !== true/);
    assert.match(plan, /c.mappedGlCode!==s.mappedGlCode/, 'each mapped spare GL is re-checked');
    assert.match(plan, /eligible.find\(a=>a.code===glCode\)/, 'overrides must be approved across the entire split');
    assert.match(plan, /leOf\(units, u\.id\)\?\.id !== le\.id/, 'split cost centers stay in the legal entity');
    const fin = src('backend/finOps.ts');
    assert.match(fin, /splitAmount\(value, split\)/, 'goods issue debit is split; the GL account is the same for every part');
    assert.match(fin, /lines\.push\(\{ side: 'C', glCode: inv, ccId: wh, amount: value/, 'the inventory credit is not split');
    assert.match(fin, /workOrderSplit\(/, 'service acceptance uses the verified split');
    const siv = src('backend/storesIssueVouchers.ts');
    assert.match(siv, /checkedSplit\(/);
    assert.match(siv, /ccSplit: /);
    const ui = src('src/org/CostSplitEditor.tsx');
    assert.match(ui, /SelectField/);
    assert.match(ui, /inputMode/);
    assert.match(src('src/org/MntPostingPlan.tsx'), /action: 'verify_posting'/);
    assert.match(src('src/org/StoresIssueVouchers.tsx'), /CostSplitEditor/);
});

test('purchase requirement, order creation, confirmation and approval enforce verification and responsibility', () => {
    const req = src('backend/purchaseRequirements.ts');
    assert.match(req, /ctx\.body\.postingVerified !== true\) throw new HttpError\(400, 'Verify the cost center and GL account of every item before submitting\.'\)/);
    assert.match(req, /postingVerification: \{ at, by: ctx\.uid/);
    const po = src('backend/purchaseOrders.ts');
    assert.match(po, /before creating the order/);
    assert.match(po, /before confirming the order/);
    assert.match(po, /responsibilityVersion\) !== RESPONSIBILITY_VERSION/);
    assert.match(po, /responsibility: \{ version: RESPONSIBILITY_VERSION, acceptedAt: at \}/, 'the accepted notice is recorded with the approval step');
    const ui = src('src/org/PurchaseOrders.tsx');
    assert.match(ui, /responsibilityAcknowledged: true, responsibilityVersion: RESPONSIBILITY_VERSION/);
    assert.match(ui, /responsibilityNotice\(/);
    assert.equal((ui.match(/\.\.\.postingOf\(/g) || []).length, 4, 'requisition confirm, new order, consolidate, order confirm');
    assert.match(src('src/org/PoConsolidation.tsx'), /\.\.\.postingOf\(full\.lines, rqKey\)/);
    assert.match(src('src/org/PurchaseRequirements.tsx'), /postingVerified: ?true/);
    assert.match(src('src/org/MntExternalProcurement.tsx'), /postingVerified: ?verified/);
});

test('procurement end to end: receipt, service acceptance, requisition, invoice and payment verification', () => {
    const po = src('backend/purchaseOrders.ts');
    assert.match(po, /Verify the cost center and GL account each line posts to before recording the receipt\./, 'every delivery (procurement and warehouse)');
    assert.match(po, /postingVerification: \{ at, by: ctx\.uid, lines: verified \}/);
    assert.match(po, /Verify the cost center and GL account of every line before confirming\./, 'requisition confirmation');
    const svc = src('backend/poFinance.ts');
    assert.match(svc, /'POST \/api\/org\/procurement\/orders\/service\/posting-preview'/);
    assert.match(svc, /Verify the cost center and GL account of every line before accepting\./);
    const ap = src('backend/accountsPayable.ts');
    for (const what of ["'invoice'", "'payment'"]) assert.ok(ap.includes(`await requirePostingVerified(ctx.body, accounts, ${what})`), what + ' capture');
    assert.match(ap, /requirePostingVerified\(ctx\.body, await invoiceAccounts\(ctx\.orgId, current\.data\), 'invoice'\)/, 'every invoice approver');
    assert.match(ap, /requirePostingVerified\(ctx\.body, await paymentAccounts\(ctx\.orgId, current\.data\), 'payment'\)/, 'every payment approver');
    assert.match(ap, /orgRoute\('org\.fin\.ap\.payments\.accounts', 'FIN\.ap\.view'/);
    const fin = src('backend/finOps.ts');
    assert.match(fin, /lineWorkOrderSplit\(ctx\.orgId, l, le\.le\.id, units\)/, 'direct maintenance goods follow the work order split');
    assert.equal((fin.match(/splitParts\(it\.p, value, doc\)/g) || []).length, 2, 'reversal and re-post credit the shares as posted');
    for (const [file, call] of [['src/org/PurchaseOrders.tsx', 'receiptPostingOf(postingLines)'], ['src/org/InventoryPendingPos.tsx', 'receiptPostingOf(postingLines)'], ['src/org/PoExtras.tsx', 'receiptPostingOf(posting)'], ['src/org/PoDeliveries.tsx', 'accountsOf(prep.data?.postingAccounts ?? [])']]) assert.ok(src(file).includes(call), file);
    assert.equal((src('src/org/AccountsPayable.tsx').match(/accountsOf\(/g) || []).length, 3, 'invoice approval, payment preparation and payment approval');
});
