import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { buildIndex, needsLatin, screen, words, type ListEntry } from '../src/shared/nameScreening';
import { csvRows, readBanks, readUk, readUn } from './screeningLists';
import { mergeHits } from './supplierScreening';
import { QUESTIONS, answerGaps, sustainabilityScore, type Given } from '../src/shared/supplierConduct';
import { CONTROLS, FRAMEWORKS } from '../src/shared/complianceMap';
import { paperPdf } from './paperPdf';
import { holds, involvedIn } from './publicTenders';
import { askOf } from './purchaseBudget';
import { ROLE_TEMPLATES, SOD_RULES } from './permissionPolicy';

// All names on these lists are invented.
const E: ListEntry[] = [['1', 'P', ['VESSKO DRAYMIR, Orlan Petar'], ''], ['2', 'C', ['Blackriver Arms Trading L.L.C.', 'BRAT Export'], ''], ['3', 'C', ['Al-Zahrun Shipping'], ''], ...Array.from({ length: 400 }, (_v, i): ListEntry => [`f${i}`, 'C', [`General Trading ${['Alpha', 'Bravo', 'Delta', 'Echo'][i % 4]}${i} Company`], ''])];
const ix = buildIndex([{ source: 'un', entries: E }]);
const hits = (name: string, kind: 'person' | 'company' = 'company') => screen(ix, [{ name, kind, role: 'x' }]).map((h) => h.ref);
test('a listed name is found with another word order, spelling, accent or legal form', () => {
    assert.deepEqual(hits('Orlan Draymir Vesko', 'person'), ['1']);
    assert.deepEqual(hits('Örlan Vesskó Draymir', 'person'), ['1']);
    assert.deepEqual(hits('BLACKRIVER ARMS TRADING LTD'), ['2']);
    assert.deepEqual(hits('Alzahrun Shipping Co'), ['3'], 'written as one word');
    assert.deepEqual(words('The Müller & Søn A/S'), ['MULLER', 'SON']);
});
test('ordinary names that share common words are not matches', () => {
    for (const n of ['Lakeside General Trading Company Ltd', 'Northwind Shipping', 'River Arms Hotel']) assert.deepEqual(hits(n), [], n);
    assert.deepEqual(hits('Orlan Petersen', 'person'), []);
    assert.equal(needsLatin('شركة الإمدادات'), true); assert.equal(needsLatin('Société Générale'), false);
});
test('a decision stays with its match, and a confirmed match never disappears', () => {
    const h = screen(ix, [{ name: 'Blackriver Arms Trading', kind: 'company', role: 'Legal name' }]), at = '2026-01-01';
    const a = mergeHits([], h, at); assert.equal(a[0].status, 'open');
    assert.equal(mergeHits([{ ...a[0], status: 'different' }], h, at)[0].status, 'different');
    assert.equal(mergeHits([{ ...a[0], status: 'different', subject: 'Old name' }], h, at)[0].status, 'open', 'a new name is decided again');
    const gone = mergeHits([{ ...a[0], status: 'same', wasSame: true }], [], at); assert.deepEqual([gone.length, gone[0].offList], [1, true]);
});
async function* chunks(...t: string[]) { yield* t; }
test('official files are read, also when a quoted cell is cut between two parts', async () => {
    const rows = []; for await (const r of csvRows(chunks('a,"b ""x', '"", c",d\r\n', '1,2,3'))) rows.push(r);
    assert.deepEqual(rows, [['a', 'b "x", c', 'd'], ['1', '2', '3']]);
    const un = readUn('<L><INDIVIDUAL><FIRST_NAME>Orlan</FIRST_NAME><SECOND_NAME>O&apos;Vek</SECOND_NAME><REFERENCE_NUMBER>X1</REFERENCE_NUMBER><INDIVIDUAL_ALIAS><ALIAS_NAME>Orly</ALIAS_NAME></INDIVIDUAL_ALIAS></INDIVIDUAL><ENTITY><FIRST_NAME>Acme</FIRST_NAME><DATAID>7</DATAID></ENTITY></L>');
    assert.deepEqual(un.map((x) => [x[0], x[1], x[2]]), [['X1', 'P', ["Orlan O'Vek", 'Orly']], ['7', 'C', ['Acme']]]);
    const uk = await readUk(csvRows(chunks('Report Date: 1\n', 'Unique ID,Name 6,Name 1,Regime Name,Individual Entity Ship\nU1,VEK,Orlan,R,Individual\nU1,VEKK,Orlan,R,Individual\nU2,Boat,,R,Ship\n')));
    assert.deepEqual(uk, [['U1', 'P', ['Orlan VEK', 'Orlan VEKK'], 'R']]);
    const row = { Entity: 'Firm', Source: 'WBG cross debarment', 'Prohibited Practice': 'Fraud' };
    assert.deepEqual(readBanks([{ _id: 1, ...row, Title: 'Acme (a.k.a. Acme Works)', To: 'Ongoing' }, { _id: 2, ...row, Title: 'Old', To: '2020-01-01 00:00:00' }, { _id: 3, ...row, Title: 'New', To: '2030-01-01 00:00:00' }], '2026-01-01').map((x) => x[2]), [['Acme', 'Acme Works'], ['New']], 'ended exclusions are left out');
});
test('high-risk answers need proof or an explanation, and refused answers count as no', () => {
    const all: Given[] = QUESTIONS.map((q) => ({ id: q.id, answer: 'yes', note: '', fileId: q.proof ? 'F' : '' }));
    assert.deepEqual(answerGaps(all), []); assert.equal(sustainabilityScore(all, []).score, 100);
    assert.equal(answerGaps(all.map((a) => ({ ...a, fileId: '' }))).length, QUESTIONS.filter((q) => q.proof).length);
    assert.equal(answerGaps(all.map((a, i) => (i ? a : { ...a, answer: 'no' }))).length, 1);
    const r = sustainabilityScore(all, ['gov2']); assert.ok(r.score < 100 && r.missed.length === 1);
});
test('a complaint found right holds the contract until a later award', () => {
    const c = { holds: true, status: 'upheld', decidedAt: '2026-05-02' };
    assert.equal(holds(c, { recommendation: { at: '2026-05-01' } }), true); assert.equal(holds(c, { recommendation: null }), true); assert.equal(holds(c, { recommendation: { at: '2026-05-03' } }), false);
    assert.equal(holds({ ...c, status: 'dismissed' }, {}), false);
    assert.deepEqual(involvedIn({ createdBy: 'A', review: { reviewedBy: 'A' }, invites: [{ invitedByUid: 'B' }], signs: [{ uid: 'C' }] }).sort(), ['A', 'B', 'C']);
});
test('a requirement asks for the order value of ordered lines and the estimate of the rest', () => {
    const r = { status: 'approved', lines: [{ no: 1, budget: 100, costCenterId: 'C1', type: 'material' }, { no: 2, budget: 50, costCenterId: 'C1', type: 'asset' }] };
    const po = { id: 'PO1-V1', data: { currency: 'USD', lines: [{ requirementId: 'R', requirementLineNo: 1, costCenterId: 'C2', total: 90, type: 'material' }] } } as never;
    assert.deepEqual(askOf('R', r, [po], 'KES').lines, [{ cc: 'C2', cls: 'OPEX', amount: 90, currency: 'USD' }, { cc: 'C1', cls: 'CAPEX', amount: 50, currency: 'KES' }]);
    assert.deepEqual(askOf('R', { ...r, status: 'rejected' }, [po], 'KES').lines, []);
});
test('every control answers a known standard, and every standard has a control', () => {
    for (const c of CONTROLS) for (const [k] of c.answers) assert.ok(FRAMEWORKS.some((f) => f.key === k), `${c.id} ${k}`);
    for (const f of FRAMEWORKS) assert.ok(CONTROLS.some((c) => c.answers.some(([k]) => k === f.key)), f.key);
});
test('the ready-made roles never hold two rights that must not meet', () => {
    for (const t of ROLE_TEMPLATES.filter((x) => /^prc_(screening|conduct|tender|complaint|compliance)/.test(x.id))) for (const s of SOD_RULES) assert.ok(!(t.permissions.includes(s.a) && t.permissions.includes(s.b)), `${t.id} ${s.id}`);
});
test('names in other alphabets keep every letter in the PDF', async () => {
    const st = { orgName: 'Российская компания', logo: '', printId: 'MC-1', printedBy: 'Ọláyínká', printedAt: '2026-01-01T00:00:00Z', printedLocal: 'x', fingerprint: 'x', signature: 'x', url: 'https://x.test/#/copy/a' };
    const bytes = await paperPdf({ kindLabel: 'Order', number: 'P1', title: 'شركة الإمدادات', party: '上海工业供应', statusLabel: 'Open', state: 'final', mark: '', approvals: [], finalApproval: { name: 'የኢትዮጵያ', role: 'x', at: '2026-01-01T00:00:00Z' }, sections: [] }, st);
    assert.ok(bytes.length < 200_000, 'only the letters used are put in the file'); assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
});
