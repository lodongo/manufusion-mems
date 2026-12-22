import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { benefitOf } from '../../backend/agreementBenefits.ts';
import { agreementInDate } from '../../backend/maintenanceSparePrice.ts';
import { detectValueColumns } from '../../src/lib/tableGroups.ts';

const src = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const rates = { KES: 1, USD: 130 };
const convert = (amount, from, to) => (rates[from] && rates[to] ? (amount * rates[from]) / rates[to] : null);
const input = (over = {}) => ({
    pa: { id: 'PA00000002', number: 'PA00000002', vendorId: 'V1', vendorName: 'Krones EA', currency: 'KES' },
    item: { materialId: 'MAT3', warehouseId: 'WH1', materialNumber: 'MAT005000003', name: 'Resolver', quote: { unitPrice: 4500, currency: 'KES' }, standard: { unitPrice: 5000, currency: 'KES' } },
    po: { id: 'PO1', number: 'PO00000001', currency: 'KES' },
    line: { no: 30, netUnitPrice: 4500, unit: 'UOM-20-001' },
    delivery: { id: 'PO1_D1', recNo: 'REC_00000001', date: '2026-12-10', journals: ['J1'] },
    receivedQty: 150, reversedQty: 0, convert, orgCurrency: 'KES', ...over,
});

test('actual benefit: net quantity × (standard price − price paid), in agreement and org currency', () => {
    const b = benefitOf(input());
    assert.deepEqual([b.netQty, b.standardPrice, b.agreedPrice, b.actualPrice, b.savingPerUnit, b.benefit, b.benefitOrg, b.aboveAgreed], [150, 5000, 4500, 4500, 500, 75000, 75000, false]);
    assert.equal(b.id, 'PA00000002_REC_00000001_30', 'one record per agreement, receipt and line');
    assert.deepEqual(b.journals, ['J1']);
    assert.equal(benefitOf(input({ reversedQty: 50 })).benefit, 50000, 'a reversal reduces the benefit');
    assert.equal(benefitOf(input({ reversedQty: 150 })).benefit, 0);
    const above = benefitOf(input({ line: { no: 30, netUnitPrice: 4800 } }));
    assert.equal(above.aboveAgreed, true, 'paid above the agreed price is flagged');
    assert.equal(above.benefit, 30000, 'the benefit is what was actually saved');
    assert.equal(benefitOf(input({ line: { no: 30, netUnitPrice: 5200 } })).benefit, -30000, 'paying above standard is a negative benefit');
    assert.equal(benefitOf(input({ item: { ...input().item, standard: { unitPrice: '', currency: '' } } })).benefit, null, 'no standard price: saving not known');
    const usd = benefitOf(input({ po: { id: 'PO1', number: 'PO1', currency: 'USD' }, line: { no: 30, netUnitPrice: 30 } }));
    assert.equal(usd.actualPrice, 3900, 'the price paid is converted to the agreement currency');
    assert.equal(usd.benefit, 165000);
});

test('spare price: an active agreement in date, else the standard price', () => {
    const info = { agreement: { id: 'PA00000002', number: 'PA00000002', unitPrice: 4500, currency: 'KES', uom: 'UOM-20-001', startDate: '2026-11-01', endDate: '2027-02-28' } };
    assert.equal(agreementInDate(info, '2026-12-10')?.unitPrice, 4500);
    assert.equal(agreementInDate(info, '2027-03-01'), null, 'out of date: the standard price applies');
    assert.equal(agreementInDate({}, '2026-12-10'), null);
    const ops = src('backend/maintenanceOperations.ts');
    assert.match(ops, /buy = await sparePurchasePrice\(ctx\.orgId, warehouseId, materialId,/);
    assert.match(ops, /unitCost = \(fromStock \* stockAvg \+ toBuy \* buyPrice\) \/ need/, 'stock average for what is reserved, purchase price for what is still to buy');
    assert.match(src('backend/maintenancePlanning.ts'), /Number\(s\.estimateUnitPrice\) > 0 \? Number\(s\.estimateUnitPrice\)/, 'the assessment estimate is the last fallback');
    const ui = src('src/org/MntWorkOrder.tsx');
    assert.match(ui, /Priced from \{r\.priceSource\.label\}/);
    assert.match(ui, /required \{s\.qty\} \{unitLabel\(s\.uom\)\}/, 'units by name');
});

test('competency gaps are advisory and only selected coaching requires supervision before release', () => {
    const ops = src('backend/maintenanceOperations.ts');
    assert.doesNotMatch(ops, /'Allocated employees do not collectively cover the task HRM competencies\.'/);
    assert.match(ops, /if \(skillGaps\.length && b\.skillGapsAcknowledged !== true && !\(wo\.data\.source==='preventive_maintenance'&&b\.pmWarningsAcknowledged===true\)\)/);
    assert.match(ops,/trainingTag:trainingRequirements\.length>0/);
    assert.match(ops,/selected coaching needs a qualified supervisor/);
    assert.match(ops, /skillGapsAcknowledged: \{ at: nowIso\(\), by: ctx\.uid/);
    assert.match(ops, /Competency gap acknowledged: /, 'in the audit note');
    assert.match(ops, /if \(action === 'skill_check'\) return/);
    const ui = src('src/org/MntWorkOrder.tsx');
    assert.match(ui, /Competency match <span className="font-normal text-soft">\(advisory\)<\/span>/);
    assert.match(ui, /I accept the competency gap/);
});

test('agreement Actual Benefits tab, logging after posting, and line numbers not totalled', () => {
    assert.match(src('backend/purchaseOrders.ts'), /await logBenefitsAfterPosting\(ctx, doc\.id\);/, 'after every receipt');
    assert.match(src('backend/accountsPayable.ts'), /str\(req\.data\.kind\) === 'reverse'[\s\S]{0,200}logBenefitsAfterPosting/, 'after an approved reversal');
    const ab = src('backend/agreementBenefits.ts');
    assert.match(ab, /orgRoute\('org\.procurement\.agreements\.benefits', 'PRC\.agreements\.view'/);
    assert.match(ab, /orgRoute\('org\.procurement\.agreements\.benefits_rebuild', 'PRC\.agreements\.manage'/);
    assert.match(src('backend/index.ts'), /\.\.\.agreementBenefitRoutes/);
    const ui = src('src/org/PurchaseAgreements.tsx');
    assert.match(ui, /\{ value: 'benefits', label: 'Actual Benefits' \}/);
    assert.match(ui, /id='prc\.agreements\.benefits'/);
    const cols = [{ key: 'no', label: 'Item', type: 'number' }, { key: 'qty', label: 'Expected quantity', type: 'number' }];
    assert.deepEqual(detectValueColumns(cols, [{ no: 10, qty: 5 }], (k, r) => r[k]), ['qty'], 'the item number is not summed');
});
