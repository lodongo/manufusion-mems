import assert from 'node:assert/strict';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { prjLaborRoutes } from '../../backend/prjLabor.ts';
import { ADAPTERS } from '../../backend/workflowAdapters.ts';
import { getAuthority } from '../../backend/procurementPolicy.ts';
import { DEFAULT_LABOR, addDays, mondayOf } from '../../src/shared/laborModel.ts';

// The labor plan, its approval by the chart of authority, the link of a contractor, attendance and the live cost.
process.env.RESEND_API_KEY = 'test'; process.env.PO_FROM_EMAIL = 'mems@x.test'; process.env.MEMS_PUBLIC_URL = 'https://mems.test';
const mails = []; globalThis.fetch = async (_u, init) => { mails.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
const org = 'labor', r = 'organizations/' + org, id = 'PRJ_2026_000001', today = new Date().toISOString().slice(0, 10), start = mondayOf(addDays(today, -14)), text = 'Because the work needs it';
seed(r, { status: 'active', name: 'Buyer company', currencyCode: 'KES', modules: { PRJ: true, PRC: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', status: 'active', attributes: { currencyCode: 'KES' } }); seed(r + '/structure/CC01', { level: 'cost_center', code: 'CC01', name: 'Packing', parentId: 'LE01', status: 'active', attributes: {} });
seed('reference/currencies', { items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 100 }] });
for (const [k, p] of [['PM', 'MGR'], ['BOSS', 'DIR'], ['MGR', 'DIR'], ['DIR', '']]) seed(`${r}/positions/ROL_${k}`, { title: k, parentCode: p ? 'ROL_' + p : '' });
const PERMS = { PM: ['PRJ.view', 'PRJ.manage'], TEAM: ['PRJ.view', 'PRJ.manage'], KEEP: ['PRJ.view', 'PRJ.labor.confirm'], BOSS: ['PRJ.view', 'PRJ.approve'], DIR: ['PRJ.view', 'PRJ.approve'], OTHER: [] };
for (const u of Object.keys(PERMS)) seed('users/' + u, { orgId: org, firstName: u, email: u.toLowerCase() + '@x.test', status: 'active', assignments: [{ type: 'primary', positionCode: u === 'BOSS' ? 'ROL_MGR' : u === 'DIR' ? 'ROL_DIR' : 'ROL_PM', nodeId: 'CC01' }] });
const base = await getAuthority(org); seed(r + '/procurement_setup/authority', { ...base, levels: base.levels.map((l) => ({ ...l, positionCode: l.code === 'L2' ? 'ROL_MGR' : 'ROL_DIR' })), approval: [{ ...base.approval[0], from: 0, to: null, approvers: 2, levels: ['L2', 'L3'] }], version: 1 });
seed(r + '/vendors/V1', { legalName: 'Steel Works', status: 'approved', contact: { email: 'site@c.test' } }); seed(r + '/vendors/V2', { legalName: 'Not ready', status: 'draft' });
seed(`${r}/prj_projects/${id}`, { name: 'New line', nodeId: 'CC01', nodeCode: 'CC01', nodeName: 'Packing', currency: 'KES', status: 'active', manager: { uid: 'PM', name: 'PM' }, sponsor: { uid: 'BOSS', name: 'BOSS' }, team: [{ uid: 'TEAM', name: 'TEAM' }], charter: { start, finish: addDays(start, 90) } });
const ctx = (uid, body = {}) => ({ uid, orgId: org, role: 'x', testMode: false, bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: [{ source: 'job', nodeId: 'LE01', permissions: PERMS[uid] }], actor: { uid, email: uid + '@x.test', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body });
const call = (path, uid, body = {}) => prjLaborRoutes['POST /api/org/prj/labor/' + path][0](ctx(uid, { id, ...body })), get = (p) => snapshot(r + '/' + p)?.data;
const pub = async (path, body) => { const res = await prjLaborRoutes['POST /api/supplier/site/' + path][0]({ event: { headers: {}, requestContext: {} }, body }); const b = typeof res.body === 'string' ? JSON.parse(res.body) : res.body; if (res.statusCode >= 400) throw new Error(b.error); return b; };

// ----- The plan -----
const D = JSON.parse(JSON.stringify(DEFAULT_LABOR)), model = { ...D, start, end: addDays(start, 90), week: D.week.map(() => ({ kind: 'full', hours: 8, min: 0, type: '' })), trigger: 'day', limits: { day: 14, week: 100, rest: 0 }, shifts: D.shifts.map((s) => ({ ...s, days: [0, 1, 2, 3, 4, 5, 6] })), trades: [{ id: 'T1', name: 'Welder', by: 'hour', rate: 500 }], allowances: [{ id: 'A1', kind: 'meal', per: 'day', amount: 300 }, { id: 'A2', kind: 'mileage', per: 'km', amount: 10, qty: 20 }], crews: [{ id: 'C1', name: 'Welders', trade: 'T1', shift: 'S1', people: 2, start, end: addDays(start, 90), contractor: '' }] };
let v = await call('get', 'PM'); assert.deepEqual([v.saved, v.draft.start, v.rights], [false, start, { edit: true, confirm: true, see: true }]); await assert.rejects(() => call('get', 'OTHER'), /permission denied/);
await assert.rejects(() => call('save', 'KEEP', { model, version: 0 }), /project team/); await assert.rejects(() => call('save', 'PM', { model: { ...model, crews: [{ ...model.crews[0], scope: 'P9' }] }, version: 0 }), /scope of this project/);
await call('save', 'TEAM', { model, version: 0 }); await assert.rejects(() => call('save', 'PM', { model, version: 0 }), /Someone else changed/); assert.match(get('prj_labor/' + id).history[0].note, /specializations added: Welder 500/);
await assert.rejects(() => call('act', 'PM', { action: 'send', note: text }), /Confirm that/);
await call('act', 'PM', { action: 'send', note: text, confirm: true }); await assert.rejects(() => call('save', 'PM', { model, version: 2 }), /waits for approval/); await assert.rejects(() => call('act', 'PM', { action: 'approve', confirm: true }), /asked for this|Waits for/);
const labor = ADAPTERS.find((a) => a.key === 'prj.labor'), env = { orgId: org, uids: (...u) => u, at: async (p, perm) => PERMS[p.uid].includes(perm), who: async (fn) => { const out = []; for (const uid of Object.keys(PERMS)) if (await fn({ uid, ctx: ctx(uid) })) out.push(uid); return out; } };
assert.ok(get('prj_labor/' + id).steps.length > 0); { const s = await labor.stage(env, id, get('prj_labor/' + id)); assert.deepEqual(await s.eligible(), ['BOSS']); }
await call('act', 'BOSS', { action: 'return', note: text }); assert.equal(get('prj_labor/' + id).status, 'returned'); await call('act', 'PM', { action: 'send', note: text, confirm: true });
for (const u of ['BOSS', 'DIR', 'DIR']) if (get('prj_labor/' + id).status === 'review') await call('act', u, { action: 'approve', confirm: true });
v = await call('get', 'PM'); assert.deepEqual([v.status, v.active.rev, v.active.from, v.amount], ['active', 1, start, 2 * 91 * (4000 + 300 + 200)]);

// ----- The contractor and its link -----
await assert.rejects(() => call('contractor', 'PM', { action: 'save', vendorId: 'V2', person: 'Site lead', email: 'a@c.test', until: today }), /approved supplier/); await assert.rejects(() => call('contractor', 'PM', { action: 'save', vendorId: 'V1', person: 'Site lead', email: 'keep@x.test', until: today }), /your organization/);
const K = (await call('contractor', 'PM', { action: 'save', vendorId: 'V1', person: 'Site lead', email: 'site@c.test', until: addDays(today, 30) })).contractor; assert.equal(K, 'K1');
const first = await call('contractor', 'PM', { action: 'link', contractor: K }), l = await call('contractor', 'PM', { action: 'link', contractor: K }); assert.equal(l.mailed, true); assert.ok(l.url.endsWith('#/site-attendance/' + l.token)); assert.ok(!JSON.stringify(await listDocs('labor_links')).includes(l.token), 'only the hash is kept');
const token = l.token; await assert.rejects(() => pub('info', { token: first.token }), /not in use/); assert.deepEqual((await pub('info', { token })).contractor, 'Steel Works'); await assert.rejects(() => pub('load', { token, session: 'x' }), /session/);
const c0 = await pub('code', { token }); assert.equal(c0.code, '', 'a real project never shows the code'); const code = /letter-spacing:6px">(\d{6})/.exec(mails.at(-1).html)[1], { session } = await pub('verify', { token, code }), S = { token, session };
const seen = await pub('load', S); assert.ok(!/"rate"|"amount"|marginPct|"over"/.test(JSON.stringify(seen)), 'a contractor sees no rate and no cost'); assert.deepEqual(seen.trades, [{ id: 'T1', name: 'Welder' }]);

// ----- People and attendance -----
const man = (name, badge) => ({ name, badge, trade: 'T1', shift: 'S1', from: start, to: '' }), row = (worker, x = {}) => ({ worker, presence: 'present', shift: 'S1', start: '08:00', end: '17:00', breakMin: 60, qty: {}, ...x });
await pub('worker', { ...S, byName: 'Site lead', worker: man('Ann Otieno', 'B-100') }); await assert.rejects(() => pub('worker', { ...S, byName: 'Site lead', worker: man('Ann O.', 'b100') }), /already/); await pub('worker', { ...S, byName: 'Site lead', worker: man('Ben Kato', 'B-200') });
await assert.rejects(() => pub('day', { ...S, name: 'Site lead', date: today, rows: [row('W1')], send: true, confirm: true }), /allowed on site/, 'nobody works before the project allows it');
{ const a = ADAPTERS.find((x) => x.key === 'prj.labor_people'), s = await a.stage(env, id + '__K1', get('prj_labor_contractors/' + id + '__K1')); assert.match(s.label, /2 people wait/); assert.deepEqual((await s.eligible()).sort(), ['KEEP', 'PM']); }
await call('workers', 'KEEP', { action: 'allow', workers: ['W1', 'W2'], confirm: true }); assert.equal(get('prj_labor_contractors/' + id + '__K1').waiting, 0);
await assert.rejects(() => pub('day', { ...S, name: 'Site lead', date: addDays(today, -5), rows: [row('W1')], send: true, confirm: true }), /2 days back/);
await pub('day', { ...S, name: 'Site lead', date: today, rows: [row('W1', { end: '' })], send: false }); let rep = await call('report', 'PM'); assert.deepEqual([rep.onSite.length, rep.actual], [1, 0]);
await pub('day', { ...S, name: 'Site lead', date: today, rows: [row('W1', { end: '19:00', qty: { A2: 50 } }), row('W2', { presence: 'absent' })], send: true, confirm: true });
rep = await call('report', 'PM'); const one = 8 * 500 + 2 * 750 + 300 + 500; assert.deepEqual([rep.actual, rep.waiting, rep.confirmed, rep.sum.over.OT1, rep.trades[0].cost, rep.rows.length], [one, one, 0, 2, one, 1]); assert.equal(rep.approved, v.amount); assert.ok(rep.planToDate > 0 && rep.forecast === Math.round((rep.actual + rep.days.filter((d) => d.date > rep.cut).reduce((s, d) => s + d.plan, 0)) * 100) / 100);
const sheet = `${id}__K1__${today}`; { const a = ADAPTERS.find((x) => x.key === 'prj.labor_day'), s = await a.stage(env, sheet, get('prj_labor_days/' + sheet)); assert.deepEqual((await s.eligible()).sort(), ['KEEP', 'PM']); }
await assert.rejects(() => call('decide', 'TEAM', { action: 'confirm', sheets: [sheet], confirm: true }), /confirms attendance/); await call('decide', 'KEEP', { action: 'return', sheets: [sheet], note: text }); assert.match(mails.at(-1).subject, /correct the attendance/); assert.equal((await pub('load', S)).days[0].returnReason, text);
await pub('day', { ...S, name: 'Site lead', date: today, rows: [row('W1'), row('W2')], send: true, confirm: true }); await call('decide', 'PM', { action: 'confirm', sheets: [sheet], confirm: true }); await assert.rejects(() => pub('day', { ...S, name: 'Site lead', date: today, rows: [row('W1')], send: true, confirm: true }), /confirmed already/);
await call('day', 'PM', { contractor: K, date: addDays(today, -6), rows: [row('W1')], note: text }); await assert.rejects(() => call('decide', 'PM', { action: 'confirm', sheets: [`${id}__K1__${addDays(today, -6)}`], confirm: true }), /You entered/); await call('decide', 'KEEP', { action: 'confirm', sheets: [`${id}__K1__${addDays(today, -6)}`], confirm: true });
rep = await call('report', 'PM'); assert.deepEqual([rep.actual, rep.waiting], [4500 * 3, 0]);

// ----- A new version starts on a later Monday and leaves the past as it was -----
v = await call('get', 'PM'); await call('save', 'PM', { model: { ...model, trades: [{ ...model.trades[0], rate: 900 }] }, version: v.version }); const next = addDays(mondayOf(today), 7);
await assert.rejects(() => call('act', 'PM', { action: 'send', note: text, confirm: true, from: addDays(next, 1) }), /Monday/); await assert.rejects(() => call('act', 'PM', { action: 'send', note: text, confirm: true, from: mondayOf(addDays(today, -7)) }), /confirmed until/); await call('act', 'PM', { action: 'send', note: text, confirm: true, from: next });
for (const u of ['BOSS', 'DIR', 'DIR']) if (get('prj_labor/' + id).status === 'review') await call('act', u, { action: 'approve', confirm: true }); assert.equal(get('prj_labor/' + id).rev, 2); assert.equal((await call('report', 'PM')).actual, 13500);
await call('scenario', 'PM', { name: 'More people', knobs: { people: 50 } }); assert.equal((await call('get', 'PM')).scenarios[0].knobs.people, 50);
await call('contractor', 'PM', { action: 'stop', contractor: K, note: text }); await assert.rejects(() => pub('load', S), /not in use/, 'a stopped contractor is out at once');
console.log('project labor scenario passed');
