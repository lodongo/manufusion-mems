import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { addEvent, effectOf, podium, startOf, NO_EFFECT, type Event } from './maturityActivity.ts';
import { suggestedLevel } from './maturityChecklist.ts';
import { metBy, readinessOf } from './maturityStandards.ts';
import { DEFAULT_GATE, readGate, stagesOf } from './maturityStages.ts';
import { AUTOMATIC, METRICS, bindingFor, measuredLevel } from './maturityAssess.ts';
import { KPI_LINKS } from './kpiLinks.ts';
import { sheetsFor } from './maturityExamples.ts';
import { dangersOf, dangerTitle } from '../../backend/maturityDanger.ts';
import { checkCatalog, mergeCatalog, parseMaturityCatalog, programForSection } from '../../backend/maturityCore.ts';

test('a stage opens only when the program and every theme are good enough, and stays open', () => {
    const p = { stages: [{ code: 'A', name: 'A' }, { code: 'X', name: 'Empty' }, { code: 'B', name: 'B' }], themes: [{ code: 't1', name: 'One' }, { code: 't2', name: 'Two' }], criteria: [['a1', 't1', 'A'], ['a2', 't2', 'A'], ['b1', 't1', 'B']].map(([code, themeCode, stage]) => ({ code, themeCode, stage })) };
    const open = (l: Record<string, number>, opened: string[] = [], gate = DEFAULT_GATE) => stagesOf(p, gate, opened, (c) => l[c] ?? null).map((s) => s.open);
    assert.deepEqual(open({}), [true, false]); assert.deepEqual(open({ a1: 5, a2: 4 }), [true, true]); assert.deepEqual(open({ a1: 5, a2: 3 }), [true, false]);
    assert.deepEqual(open({ a1: 5, a2: 3 }, [], { on: true, program: 80, theme: 65 }), [true, false], 'one theme is too low'); assert.deepEqual(open({ a1: 1, a2: 1 }, ['B']), [true, true]); assert.deepEqual(open({}, [], { ...DEFAULT_GATE, on: false }), [true, true]);
    assert.equal(readGate({ program: 60, theme: 70 }), null); assert.deepEqual(readGate({ program: 85, theme: 65 }), DEFAULT_GATE);
});
test('unfinished stages and unanswered themes cannot pass the stage gate', () => {
    const p = { contentStatus: 'starter', readyStages: ['A', 'B'], stages: [{ code: 'A', name: 'A' }, { code: 'B', name: 'B' }], themes: [{ code: 't1', name: 'One' }, { code: 't2', name: 'Two' }], criteria: [['a1', 't1', 'A'], ['a2', 't2', 'A'], ['b1', 't1', 'B']].map(([code, themeCode, stage]) => ({ code, themeCode, stage })) };
    const levels: Record<string, number> = { a1: 5 };
    assert.equal(stagesOf(p, DEFAULT_GATE, [], (c) => levels[c] ?? null)[1].open, false, 'an unanswered theme counts as zero');
    levels.a2 = 5;
    assert.equal(stagesOf(p, DEFAULT_GATE, [], (c) => levels[c] ?? null)[1].open, true);
    assert.equal(stagesOf({ ...p, readyStages: ['A'] }, DEFAULT_GATE, [], (c) => levels[c] ?? null)[1].open, false, 'the next stage has not been finished');
    assert.equal(stagesOf({ ...p, readyStages: ['A'] }, { ...DEFAULT_GATE, on: false }, [], (c) => levels[c] ?? null)[1].open, false, 'unfinished content stays closed even without score gating');
});
test('Sustainability fits every department and industry, and its pictures name their source', () => {
    const now = parseMaturityCatalog(readFileSync(new URL('../../backend/maturityCatalog.json', import.meta.url), 'utf8')), p = now.programs.find((x) => x.code === 'MAT-PRG-SUS')!, sections = 'ABCDEFGHIJKLMNOPQRSTUV'.split('');
    assert.equal(p.themes.length, 16); assert.ok(p.criteria.length > 250);
    for (const t of now.workTypes!) for (const s of p.stages) assert.ok(p.criteria.filter((c) => c.stage === s.code && !c.industries && (!c.sectionTypes || c.sectionTypes.includes(t.code))).length >= 2, `${t.code} has too few criteria in ${s.code}`);
    for (const s of sections) assert.ok(p.criteria.some((c) => c.industries?.some((i) => i.startsWith('IND-' + s))), 'nothing for industry ' + s);
    for (const c of p.criteria) { assert.ok(c.guide!.sources!.length, c.code); for (const x of c.guide!.photos) { assert.ok(x.credit && x.license && x.source); assert.ok(existsSync(new URL('../../public/maturity/' + x.file, import.meta.url)), x.file); } }
    const one = p.criteria.find((c) => c.guide!.photos.length)!, load = (photo: object) => () => parseMaturityCatalog({ ...now, programs: [{ ...p, criteria: [{ ...one, guide: { ...one.guide, photos: [{ file: 'sus/x.webp', caption: 'x', ...photo }] } }] }] });
    assert.throws(load({ credit: 'Somebody' }), /together/); assert.throws(load({ credit: 'S', license: 'CC0', source: 'http://x.example' }), /https/);
    const laws = sheetsFor('MAT-CRI-SUS-02-012').find((x) => x.id === 'laws')!; assert.match(laws.facts!, /must confirm/); assert.equal(new Set(laws.rows.map((r) => r[0])).size, 9);
});
test('Quality shows food safety only where there is food, and the brand owner text stays out', () => {
    const now = parseMaturityCatalog(readFileSync(new URL('../../backend/maturityCatalog.json', import.meta.url), 'utf8')), p = now.programs.find((x) => x.code === 'MAT-PRG-QMS')!;
    const sees = (i: string) => programForSection(p, 'QLT', i).criteria, food = (l: typeof p.criteria) => l.filter((c) => ['10', '11', '12', '15'].includes(c.themeCode.slice(-2))).length;
    assert.equal(p.themes.length, 20); assert.ok(food(sees('IND-C-003')) > 25); assert.equal(food(sees('IND-C-046')), 0); assert.ok(sees('IND-C-046').length > 60);
    assert.ok(sees('IND-C-013').some((c) => /^Concentrate/.test(c.title))); assert.ok(!sees('IND-C-003').some((c) => /^Concentrate/.test(c.title)));
    for (const t of now.workTypes!) for (const s of p.stages) assert.ok(p.criteria.some((c) => c.stage === s.code && !c.industries && (!c.sectionTypes || c.sectionTypes.includes(t.code))), `${t.code} has nothing in ${s.code}`);
    for (const c of p.criteria) for (const x of c.guide!.photos) assert.ok(x.source && existsSync(new URL('../../public/maturity/' + x.file, import.meta.url)), x.file);
    assert.match(now.standards!.find((x) => x.code === 'KORE')!.topic, /Not public/); assert.ok(sheetsFor('MAT-CRI-QMS-02-012').find((x) => x.id === 'foodlaw')!.facts);
});
test('Safety has something for each department and trade, and its pictures name their source', () => {
    const now = parseMaturityCatalog(readFileSync(new URL('../../backend/maturityCatalog.json', import.meta.url), 'utf8')), p = now.programs.find((x) => x.code === 'MAT-PRG-OHS')!;
    assert.equal(p.themes.length, 27); assert.ok(p.criteria.length > 500);
    for (const t of now.workTypes!) for (const s of p.stages) assert.ok(p.criteria.filter((c) => c.stage === s.code && !c.industries && (!c.sectionTypes || c.sectionTypes.includes(t.code))).length >= 3, `${t.code} has too few criteria in ${s.code}`);
    for (const s of 'ABCDEFGHIJKLMNOPQRSTUV') assert.ok(p.criteria.some((c) => c.industries?.some((i) => i.startsWith('IND-' + s))), 'nothing for industry ' + s);
    for (const c of p.criteria) { assert.ok(c.guide!.sources!.length, c.code); for (const x of c.guide!.photos) assert.ok(x.license && x.source && existsSync(new URL('../../public/maturity/' + x.file, import.meta.url)), x.file); }
    const office = programForSection(p, 'FIN', 'IND-L-001').criteria, site = programForSection(p, 'PRJ', 'IND-F-001', ['CON']).criteria; assert.ok(office.length < 100); assert.ok(site.length > 200); assert.ok(!site.some((c) => c.systems?.includes('CON')));
    const laws = sheetsFor(p.criteria.find((c) => /^The safety laws/.test(c.title))!.code).find((x) => x.id === 'safelaw')!; assert.match(laws.facts!, /must confirm/); assert.ok(new Set(laws.rows.map((r) => r[0])).size >= 15);
});
test('Environment and Risk have something for each department and trade, and the lists of laws ask for an expert', () => {
    const now = parseMaturityCatalog(readFileSync(new URL('../../backend/maturityCatalog.json', import.meta.url), 'utf8'));
    for (const [code, themes, least] of [['MAT-PRG-ENV', 21, 300], ['MAT-PRG-RSK', 27, 330]] as const) {
        const p = now.programs.find((x) => x.code === code)!; assert.equal(p.themes.length, themes); assert.ok(p.criteria.length >= least);
        for (const t of now.workTypes!) for (const s of p.stages) assert.ok(p.criteria.filter((c) => c.stage === s.code && !c.industries && (!c.sectionTypes || c.sectionTypes.includes(t.code))).length >= 3, `${code}: ${t.code} has too few criteria in ${s.code}`);
        for (const s of 'ABCDEFGHIJKLMNOPQRSTV') assert.ok(p.criteria.some((c) => c.industries?.some((i) => i.startsWith('IND-' + s))), code + ': nothing for industry ' + s);
        for (const c of p.criteria) { assert.ok(c.guide!.sources!.length && c.references.length > 1, c.code); for (const x of c.guide!.photos) assert.ok(x.license && x.source && existsSync(new URL('../../public/maturity/' + x.file, import.meta.url)), x.file); }
    }
    const find = (code: string, title: RegExp) => now.programs.find((x) => x.code === code)!.criteria.find((c) => title.test(c.title))!.code;
    for (const [code, id, least] of [[find('MAT-PRG-ENV', /^All environmental laws/), 'envlaw', 14], [find('MAT-PRG-RSK', /^An attack is seen/), 'breach', 11]] as const) { const l = sheetsFor(code).find((x) => x.id === id)!; assert.match(l.facts!, /must confirm/); assert.ok(new Set(l.rows.map((r) => r[0])).size >= least, id); }
});
test('only a vital point that somebody saw below level 3 is a danger to life', () => {
    const criteria = [['a', true], ['b', true], ['c', true], ['d', false], ['e', true], ['f', true]].map(([code, critical]) => ({ code, critical, themeCode: 't', title: 'Point ' + code })), themes = [{ code: 't', name: 'Lockout' }], a = (criterionCode: string, score: number, more = {}) => ({ criterionCode, status: 'assessed', score, ...more });
    const given = [a('a', 2), a('b', 1), a('c', 3), a('d', 1), a('e', 1, { ungiven: true }), a('f', 1, { ungiven: true, projection: 2 })], l = dangersOf({ code: 'MAT-PRG-OHS', themes, criteria } as never, given);
    assert.deepEqual(l[0].points.map((x) => x.code), ['b', 'a', 'f']); assert.match(dangerTitle(l[0]), /^Danger to life: Lockout, 3 points/); assert.match(dangerTitle(dangersOf({ code: 'MAT-PRG-ENV', themes, criteria } as never, given)[0], 'MAT-PRG-ENV'), /^Serious pollution: Lockout, 3 points/); assert.deepEqual(dangersOf({ code: 'MAT-PRG-QMS', themes, criteria } as never, given), []);
});
test('Asset Care keeps its 85 percent and 65 percent minimum even when the general gate is relaxed', () => {
    const p = { code: 'MAT-PRG-AC', contentStatus: 'review', stages: [{ code: 'A', name: 'A' }, { code: 'B', name: 'B' }], themes: [{ code: 't1', name: 'One' }, { code: 't2', name: 'Two' }], criteria: [['a1', 't1', 'A'], ['a2', 't2', 'A'], ['b1', 't1', 'B']].map(([code, themeCode, stage]) => ({ code, themeCode, stage })) };
    const relaxed = { on: false, program: 20, theme: 20 };
    assert.equal(stagesOf(p, relaxed, [], (c) => c === 'b1' ? null : 4)[1].open, false, '75 percent is below the required program threshold');
    assert.equal(stagesOf(p, relaxed, [], (c) => c === 'b1' ? null : 5)[1].open, true);
    const four = { ...p, themes: [1, 2, 3, 4].map((n) => ({ code: `t${n}`, name: `Theme ${n}` })), criteria: [...[1, 2, 3, 4].map((n) => ({ code: `a${n}`, themeCode: `t${n}`, stage: 'A' })), { code: 'b1', themeCode: 't1', stage: 'B' }] };
    const result = stagesOf(four, relaxed, [], (c) => c === 'b1' ? null : c === 'a4' ? 3 : 5);
    assert.equal(result[0].share, 88); assert.equal(result[0].low, 50);
    assert.equal(result[1].open, false, 'a theme below 65 percent blocks progression even above 85 percent overall');
});
test('activity counts what changed in the end, and the month stops at the last closed assessment', () => {
    const at = (m: number) => new Date(Date.UTC(2026, 11, 31, 10, m)).toISOString(), e = (m: number, f: number | null, o: number, u = 'a'): Event => ({ t: at(m), u, c: 'c1', k: 'level', f, o });
    let l = addEvent([], e(0, 2, 3)); l = addEvent(l, e(1, 3, 4)); assert.equal(l.length, 1); assert.equal(l[0].f, 2); l = addEvent(l, e(2, 4, 2, 'b')); const area = { sectionId: 's', programCode: 'p', total: 10, events: l };
    assert.equal(effectOf(area, at(0)).count, 0, 'back where it was'); const up = effectOf({ ...area, events: addEvent(l, e(30, 2, 5)) }, at(0)); assert.equal(up.raised, 1); assert.equal(up.impact, 0.3); assert.equal(up.people, 2);
    assert.equal(startOf('month', '2026-12-31T00:00:00.000Z', '2026-12-20'), '2026-12-20'); assert.ok(startOf('month', '2026-12-31T00:00:00.000Z', '2026-01-20').startsWith('2026-12-01'));
    const r = (id: string, count: number, impact: number) => ({ id, name: id, effect: { ...NO_EFFECT, count, impact } }), p = podium([r('a', 9, 0), r('b', 5, 0.4), r('c', 3, 0.1), r('d', 1, 0), r('e', 0, 0)]); assert.deepEqual([p.active, p.progress, p.quiet].map((x) => x.map((y) => y.id)), [['a', 'b', 'c'], ['b', 'c'], ['e', 'd']]);
});
test('the checklist suggests a level, and readiness never counts what was not assessed as met', () => {
    const points = [2, 3, 3, 5].map((level, i) => ({ code: `P${i}`, text: '', action: '', level })); assert.deepEqual([[], ['P0'], ['P0', 'P1'], ['P0', 'P1', 'P2'], ['P0', 'P1', 'P2', 'P3'], ['P3']].map((d) => suggestedLevel(points, d)), [1, 2, 2, 3, 5, 1]); assert.equal(suggestedLevel([], []), null);
    assert.deepEqual([1, 2, 3, 4, 5].map(metBy), [0, 33, 67, 100, 100]);
    const [s] = readinessOf([{ code: 'S', name: 'S', publisher: 'P', kind: 'management_system', topic: 'T', url: '', clauses: ['4', '5'], checkedOn: '' }], [{ code: 'c', references: [{ standard: 'S', clause: '4.2', note: '' }] }], () => 5); assert.equal(s.ready, 50); assert.equal(s.met, 100); assert.deepEqual(s.weak, ['5']);
});
test('asset-care automatic figures use the same targets as the authored levels', () => {
    const sudden = bindingFor(null, null, 'MAT-CRI-AC-05-172')!, care = bindingFor(null, null, 'MAT-CRI-AC-05-173')!;
    assert.equal(sudden.metric, 'breakdown_share'); assert.deepEqual(sudden.levels, [40, 25, 15, 5]);
    assert.equal(care.metric, 'pm_on_time'); assert.deepEqual(care.levels, [60, 75, 90, 97]);
    assert.deepEqual(sudden.levels.map((n) => measuredLevel(sudden, n)), [2, 3, 4, 5]);
    assert.deepEqual(care.levels.map((n) => measuredLevel(care, n)), [2, 3, 4, 5]);
    assert.equal(measuredLevel(sudden, null), null); assert.equal(measuredLevel(care, null), null);
});
test('the catalog in GitHub is sound, and a file with new content goes in only when it fits', () => {
    const now = parseMaturityCatalog(readFileSync(new URL('../../backend/maturityCatalog.json', import.meta.url), 'utf8')); assert.deepEqual(checkCatalog(now).errors, []); assert.ok(now.programs[0].criteria.every((c) => c.checklist!.length >= 3 && c.references.length && c.guide!.notes));
    const five = now.programs[0], next = mergeCatalog(now, { ...now, standards: [], programs: [{ ...five, contentStatus: 'review', criteria: five.criteria.filter((c) => c.stage !== 'DEVELOP') }] }); assert.equal(next.programs.length, now.programs.length); assert.equal(next.standards!.length, now.standards!.length); assert.notEqual(next.version, now.version); assert.match(checkCatalog(next).errors.join(), /no criterion in stage Develop/);
    const twin = { ...five.criteria[0], code: 'NEW-1' }; assert.match(checkCatalog({ ...now, programs: [{ ...five, criteria: [...five.criteria, twin] }] }).errors.join(), /same title/);
    const bad = (change: object) => () => parseMaturityCatalog({ ...now, programs: [{ ...five, criteria: [{ ...five.criteria[0], ...change }] }] }); assert.throws(bad({ links: [{ label: 'x', path: 'https://evil.example' }] }), /MEMS page/); assert.throws(bad({ industries: ['X'] }), /MEMS codes/); assert.throws(bad({ guide: { photos: [{ file: '../x.png', caption: 'x' }] } }), /public\/maturity/);
});

test('every KPI of the library has one state, and every automatic link points to a criterion that exists', () => {
    const library = [...readFileSync(new URL('../../backend/roleCatalog/library/kpis.txt', import.meta.url), 'utf8').matchAll(/^=([A-Z]{3}\d{2})\|/gm)].map((m) => m[1]), catalog = parseMaturityCatalog(readFileSync(new URL('../../backend/maturityCatalog.json', import.meta.url), 'utf8')), codes = new Set(catalog.programs.flatMap((p) => p.criteria.map((c) => c.code)));
    assert.deepEqual(KPI_LINKS.map((l) => l.kpi).sort(), [...library].sort());
    for (const l of KPI_LINKS) { assert.equal(l.state === 'linked', l.wave === 0, l.kpi); assert.equal(l.state === 'linked', !l.todo, l.kpi); if (l.metric) assert.ok(METRICS.some((m) => m.key === l.metric), l.kpi); }
    assert.deepEqual(Object.keys(AUTOMATIC).filter((k) => !codes.has(k)), []);
});
