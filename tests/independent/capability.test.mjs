import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { parseLibrary, KINDS } from '../../src/shared/roleGuide.ts';
import { parseProfiles } from '../../src/shared/roleProfile.ts';
import { parseRoles } from '../../src/shared/roleCatalog.ts';
import { AREAS_KPI, TIERS, TIER_KEYS, allKpis, figures, functionOf, kpisOf, lightOf, threadOf, tierOf, tierText } from '../../src/shared/roleCascade.ts';
import { NO_SETUP, addMonths, carry, cleanAnswers, cleanSetup, frameOf, kpiScore, latestOf, monthsOf, scoreOf } from '../../src/shared/capability.ts';
import { SOD_RULES } from '../../backend/permissionPolicy.ts';

const dir = 'backend/roleCatalog/', lib = Object.fromEntries(Object.keys(KINDS).map((k) => [k, parseLibrary(readFileSync(`${dir}library/${k}.txt`, 'utf8'))])), names = new Map(readdirSync(dir).filter((f) => /^\d\d\.txt$/.test(f)).flatMap((f) => parseRoles(readFileSync(dir + f, 'utf8'))).map((r) => [r.code, r.name])), profiles = new Map(readdirSync(`${dir}profiles`).flatMap((f) => parseProfiles(readFileSync(`${dir}profiles/${f}`, 'utf8'))));
const frame = (setup = NO_SETUP, code = '7233-018') => frameOf(lib, [{ job: 'J', jobTitle: 'Fitter', setup, roles: [{ code, name: names.get(code), p: profiles.get(code) }] }]);

test('every function has a role on each level, and each level says something of its own', () => {
    assert.equal(Object.keys(lib.ladders).length, 21); for (const l of Object.values(lib.ladders)) for (const t of TIER_KEYS) assert.ok(names.has(l.f[t]?.[0]), `${l.key} ${t}`);
    for (const l of Object.values(lib.ladders)) if (l.key !== 'GEN') for (const t of ['DIR', 'REG', 'MGR', 'SEC', 'SUP']) assert.equal(tierOf(profiles.get(l.f[t][0]).level), t, `${l.key} ${t}`);
    for (const e of [...Object.values(lib.cascades), ...Object.values(lib.themes)]) { const l = TIER_KEYS.map((t) => tierText(e, t)); assert.ok(l.every((x) => x && x.title.length > 5 && x.detail.length > 30), e.key); assert.ok(new Set(l.map((x) => x.title)).size >= 6, `${e.key} repeats itself`); }
    for (const [c, p] of profiles) for (const [k, n] of [['L', 8], ['M', 8]]) assert.ok((p.parts[k] ?? []).filter((x) => /@/.test(x) && threadOf(lib, x.split('@')[1])).length >= 4 && (k === 'L' || p.parts.M.length === n), `${c} ${k}`);
});
test('every role carries KPIs in every area, and a KPI drives one above it', () => {
    const all = allKpis(lib), by = new Map(all.map((k) => [k.code, k])); assert.ok(all.length >= 100); assert.equal(by.get('KPI-EFF-01').name, 'Unconstrained system line efficiency'); assert.ok(by.get('KPI-EFF-01').drivers.length >= 3 && by.get('KPI-EFF-01').variants.length >= 3);
    for (const k of all) { assert.ok(k.how && k.about && k.target && k.tiers.length && k.tiers.every((t) => TIERS[t]), k.code); const seen = new Set([k.code]); for (let p = k.parent; p; p = by.get(p).parent) { assert.ok(!seen.has(p), `${k.code} goes in a circle`); seen.add(p); } }
    const done = new Set(); for (const [c, p] of profiles) { const at = `${functionOf(p.cls, names.get(c))} ${tierOf(p.level)}`; if (done.has(at)) continue; done.add(at); const l = kpisOf(lib, p.level, p.cls, names.get(c)); assert.ok(l.length >= 12, at); for (const a of ['SAF', 'QUA', 'DEL', 'COS', 'EFF', 'SUS', 'MOR', 'GOV', 'SLF']) assert.ok(l.some((k) => k.area === a), `${at} ${AREAS_KPI[a]}`); }
});
test('results turn green, amber or red', () => {
    assert.deepEqual([figures('95'), figures('0 to -2'), figures('standard'), figures('1,200')], [[95], [-2, 0], [], [1200]]);
    assert.deepEqual([lightOf('hi', '95', '90', 96), lightOf('hi', '95', '90', 91), lightOf('hi', '95', '90', 80), lightOf('lo', '2', '4', 3), lightOf('lo', '2', '', 3), lightOf('in', '0 to 5', '-2 to 8', 7), lightOf('hi', 'standard', '', 7), lightOf('hi', '95', '90', null)], ['green', 'amber', 'red', 'amber', 'red', 'amber', '', '']);
});
test('the score counts every adopted criterion, and gates decide with it', () => {
    const f = frame(), all = f.units.flatMap((u) => u.duties), full = Object.fromEntries(all.map((d) => [d.code, '1'.repeat(d.a.length)])), n = all.reduce((t, d) => t + d.a.length, 0); assert.ok(n > 500); assert.deepEqual([scoreOf(f, {}).percent, scoreOf(f, full).percent, scoreOf(f, full).competent], [0, 100, true]);
    const S = f.units.find((u) => u.k === 'S'), less = { ...full, [S.duties[0].code]: '0'.repeat(S.duties[0].a.length) }, s = scoreOf(f, less); assert.ok(S.gate && s.percent < 100 && !s.gates && !s.competent); assert.equal(new Set(all.flatMap((d) => d.a.map((a) => a.code))).size, n);
    assert.throws(() => cleanAnswers({ [all[0].code]: '1' }, f), /does not fit/); assert.throws(() => cleanAnswers({ other: '1' }, f), /does not fit/);
    const p = (month, state, self, rater) => ({ month, state, self, rater, kpis: {}, notes: {} }); assert.deepEqual([latestOf(f, [p(0, 'signed', full, less), p(3, 'open', full, less)]).confirmed, latestOf(f, [p(0, 'signed', full, less), p(3, 'open', full, less)]).score.percent, latestOf(f, [p(0, 'open', full, {})]).confirmed], [true, s.percent, false]);
    const cut = frame({ ...NO_SETUP, off: [all[0].code] }); assert.equal(scoreOf(cut, carry(f, cut, full)).percent, 100); assert.equal(scoreOf(f, carry(cut, f, full)).ok, n - all[0].a.length);
    const two = frameOf(lib, [{ job: 'J', jobTitle: 'J', setup: NO_SETUP, roles: ['7233-018', '3122-031'].map((code) => ({ code, name: names.get(code), p: profiles.get(code) })) }]); assert.equal(two.units.find((u) => u.k === 'M').duties.length, 8, 'a shared responsibility counts once'); assert.equal(kpiScore(f, {}).percent, null);
});
test('a set-up from a form is checked', () => {
    const f = frame(), known = { items: new Set(f.units.flatMap((u) => u.duties.map((d) => d.code))), kpis: new Set(['KPI-SAF-01']) }, ok = { ...NO_SETUP, kpis: { 'KPI-SAF-01': { on: true, target: '2', amber: '4', weight: 1, variant: '' } } }; assert.equal(cleanSetup(ok, known).kpis['KPI-SAF-01'].target, '2');
    for (const [bad, say] of [[{ target: 101 }, /50 and 100/], [{ every: 2 }, /how often/], [{ off: ['x'] }, /not part/], [{ units: { S: { on: true, gate: false, due: 1, method: 'OBS' } } }, /stays a gate/], [{ units: { D: { on: true, gate: false, due: 13, method: 'OBS' } } }, /month/], [{ units: { D: { on: true, gate: false, due: 1, method: 'constructor' } } }, /method/], [{ kpis: { 'KPI-SAF-01': { on: true, target: 'standard' } } }, /as a number/], [{ kpis: { __proto__x: { on: true, target: '1' } } }, /from the list/]]) assert.throws(() => cleanSetup({ ...ok, ...bad }, known), say);
    assert.deepEqual([monthsOf(1).length, monthsOf(3), addMonths('2026-01-31', 1), addMonths('2026-11-30', 3)], [13, [0, 3, 6, 9, 12], '2026-02-28', '2027-02-28']); assert.ok(SOD_RULES.some((r) => r.a === 'HRM.performance.manage' && r.b === 'HRM.performance.approve'));
});
test('set-up, assessment, review, actions and rights', () => { assert.match(execFileSync(process.execPath, ['--import', 'tsx', '--import', './tests/helpers/maintenance-register.mjs', 'tests/helpers/capability-scenario.mjs'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), /passed/); });
