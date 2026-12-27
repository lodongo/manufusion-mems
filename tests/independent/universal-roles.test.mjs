import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { AREAS, cleanRole, findRoles, parseGroups, parseRoles, plain, suggest } from '../../src/shared/roleCatalog.ts';
import { CLASSES, LEVELS, SECTIONS, cleanProfile, dutiesOf, dutyCode, parseProfiles, sectionsOf, viewProfile } from '../../src/shared/roleProfile.ts';
import { KINDS, actionOf, cleanEntry, dutyText, guideLines, guideOf, parseLibrary } from '../../src/shared/roleGuide.ts';
import { baseOf, fitsIndustry, functionsOf, splitSearch, versionCode, versionOf } from '../../src/shared/roleIndustry.ts';
import { packSkills, skillGroups, unpackSkills } from '../../src/shared/roleSkills.ts';
import { HR_SKILL_EXPANDED } from '../../backend/hrSkillsExpanded.ts';
import { INDUSTRY_SUBCATEGORIES } from '../../backend/industryCatalog.ts';
import { DEFAULT_TEAM, TEAM_AREAS, readTeamRules } from '../../src/shared/projectSetup.ts';

const dir = new URL('../../backend/roleCatalog/', import.meta.url), read = (f) => readFileSync(new URL(f, dir), 'utf8'), groups = parseGroups(read('groups.txt')), all = readdirSync(dir).filter((f) => /^\d\d\.txt$/.test(f)).sort().flatMap((f) => parseRoles(read(f)).map((r) => { assert.equal(r.code.slice(0, 2), f.slice(0, 2)); return r; }));
const lib = Object.fromEntries(Object.keys(KINDS).map((k) => [k, parseLibrary(read(`library/${k}.txt`))]));
test('the list keeps the ISCO-08 shape and every subcategory has roles', () => {
    assert.deepEqual([1, 2, 3, 4].map((n) => groups.filter((g) => g.code.length === n).length), [10, 43, 130, 436]);
    const known = new Set(groups.map((g) => g.code)), used = new Set(all.map((r) => r.code.slice(0, 4))); assert.equal(used.size, 436); assert.ok([...used].every((c) => known.has(c)));
});
test('codes are unique, names are unique in a subcategory, and every role says what it is', () => {
    assert.equal(new Set(all.map((r) => r.code)).size, all.length); assert.equal(new Set(all.map((r) => `${r.code.slice(0, 4)} ${plain(r.name)}`)).size, all.length); assert.ok(all.every((r) => r.description.length > 4 && AREAS[r.area] && r.ref)); assert.ok(Object.keys(AREAS).every((a) => all.some((r) => r.area === a)));
});
test('everyday titles find their role', () => {
    for (const [title, code] of [['Machine Operator', '8189'], ['Plant Manager', '1321'], ['Storekeeper', '4321'], ['CEO', '1120'], ['HR Manager', '1212'], ['Clinical Officer', '2240'], ['Prompt Engineer', '2512']]) assert.equal(suggest(all, title)[0].role.code.slice(0, 4), code, title);
    assert.deepEqual(suggest(all, 'constructor toString'), []); assert.equal(findRoles(all, '7233-018')[0].name, 'Fitter');
});
const profiles = new Map(readdirSync(new URL('profiles/', dir)).sort().flatMap((f) => parseProfiles(read(`profiles/${f}`)).map(([c, p]) => { assert.equal(c.slice(0, 2), f.slice(0, 2)); return [c, p]; }))), role = new Map(all.map((r) => [r.code, r]));
test('every role has a level, a classification, an objective and its responsibilities in at least ten sections', () => {
    assert.equal(profiles.size, all.length); for (const r of all) { const p = profiles.get(r.code), k = Object.keys(p.parts); assert.ok(p.objective.length > 30, r.name); for (const s of 'DSQVCETRBPNGK') assert.ok(p.parts[s]?.length >= 3, `${r.name}: ${SECTIONS[s]}`); assert.ok(k.includes('W') || k.includes('L')); assert.ok(Object.values(p.parts).flat().every((x) => x.length >= 5 && x.length <= 960 && !/[{}`]|undefined/.test(x)), r.name); }
    assert.ok(Object.keys(LEVELS).every((l) => [...profiles.values()].some((p) => p.level === l))); assert.ok(Object.keys(CLASSES).every((c) => [...profiles.values()].some((p) => p.cls === c))); assert.ok([...profiles.values()].filter((p) => p.level === 'TRN').length >= 50);
});
test('the reporting lines name known roles, run upwards and never in a circle', () => {
    for (const [c, p] of profiles) { assert.ok(p.up.length && p.peer.length && p.down.length, c); for (const x of [...p.up, ...p.peer, ...p.down]) { assert.notEqual(x, c); assert.ok(x[0] === '~' || role.has(x), `${c} names ${x}`); } for (const u of p.up) if (u[0] !== '~') { assert.ok(LEVELS[profiles.get(u).level].rank >= LEVELS[p.level].rank, `${role.get(c).name} reports to ${role.get(u).name}`); assert.ok(!profiles.get(u).up.includes(c)); } }
    for (const [name, boss] of [['Fitter', 'Maintenance supervisor'], ['Internal auditor', 'Audit supervisor'], ['Production manager', 'Factory manager'], ['Accountant', 'Accounting manager']]) { const r = all.find((x) => x.name === name); assert.equal(viewProfile(r.code, profiles.get(r.code), (c) => role.get(c).name, (k, d) => dutyText({ lib, role: r.code, p: profiles.get(r.code) }, k, d)).up[0].name, boss); }
});
test('each role is described in its own way', () => {
    const by = Map.groupBy([...profiles], ([c]) => c.slice(0, 4)); let close = 0, pairs = 0;
    for (const l of by.values()) { const sets = l.map(([, p]) => new Set(Object.entries(p.parts).filter(([k]) => k !== 'K').flatMap(([, x]) => x).map((x) => x.split('|')[1]).filter((x) => x[0] !== '@'))); sets.forEach((a, i) => sets.slice(i + 1).forEach((b) => { const same = [...a].filter((x) => b.has(x)).length / new Set([...a, ...b]).size; pairs++; if (same > 0.7) close++; assert.ok(same < 0.85, `${l[i][0]} is too close to a neighbour`); })); }
    assert.ok(close / pairs < 0.003, `${close} of ${pairs}`);
});
test('a profile from a form is checked', () => {
    const good = { level: 'EXE', cls: 'MAIN', objective: 'To keep machines running safely', parts: { D: ['Fit parts'], S: ['Lock out'], Q: ['Check fit'], V: ['Finish on time'], C: ['Save parts'] }, up: ['3122-031'], peer: [], down: [] }, known = (c) => (c === '3122-031' ? { name: 'Boss', level: 'SUV' } : null), bad = (p, m) => assert.throws(() => cleanProfile({ ...good, ...p }, '7233-018', known), m);
    assert.equal(cleanProfile(good, '7233-018', known).up[0], '3122-031'); bad({ level: 'constructor' }, /level/); bad({ cls: '' }, /classification/); bad({ up: [] }, /reports to/); bad({ up: ['7233-018'] }, /beside itself/); bad({ up: ['9999-001'] }, /not in the list/); bad({ level: 'EXC' }, /below this level/); bad({ down: ['3122-031'], up: [{ name: 'Board' }] }, /above this level/); bad({ parts: { D: ['Fit parts'] } }, /at least 5/);
});
test('no group is named by what it is not', () => { for (const g of groups) assert.ok(!/elsewhere classified|not classified/i.test(`${g.name} ${g.description}`), g.code); });
test('every responsibility has a code, an explanation and a full guide', () => {
    for (const [kind, l] of Object.entries(lib)) for (const e of Object.values(l)) assert.deepEqual(cleanEntry(kind, e, e).f, e.f, `${kind} ${e.key}`);
    assert.equal(Object.keys(lib.work).length, 436); assert.deepEqual(Object.keys(lib.fields).sort(), Object.keys(CLASSES).sort()); let total = 0;
    for (const [c, p] of profiles) {
        const seen = new Set(), read = { lib, role: c, p }; let count = 0;
        for (const k of sectionsOf(p)) dutiesOf(p, k).forEach((d, i) => {
            const at = dutyCode(c, k, d.n), t = dutyText(read, k, d); assert.ok(!seen.has(at) && /^\d{4}-\d{3}\.\d{2}\.\d{2}$/.test(at), at); seen.add(at); assert.ok(t.title.length >= 3 && !/[{}@]/.test(t.title + t.detail), `${at} ${t.title}`); if (k === 'K') return; count++; if (k !== 'X') assert.ok(t.detail.length > 30, at);
            if (i % 5 !== total % 5) return; const g = guideOf(read, k, d); assert.ok(g.a.length >= 5 && g.l.length >= 3 && g.q.length >= 3 && g.e.length >= 3, at); const lines = guideLines(at, g); assert.equal(new Set(lines.map((x) => x.code)).size, lines.length); assert.ok(lines.every((x) => x.code.startsWith(`${at}.`) && !/[{}]|undefined/.test(x.text)), at);
        });
        total++; assert.ok(count >= 55, `${c} has ${count}`); assert.ok(p.parts.D.length >= 7, `${c} key duties`);
    }
    assert.deepEqual(['Repair pumps', 'Perform safety checks', 'Conduct maintenance of lifts', 'Help to inspect welds', 'Analyse data', 'Analyze data'].map((t) => actionOf(lib, t)), ['REP', 'SAF', 'REP', 'INS', 'ANL', 'ANL']);
});
test('numbers are never used twice and untouched text keeps following the library', () => {
    const known = () => ({ name: 'Boss', level: 'SUV' }), was = profiles.get('7233-018'), base = { level: was.level, cls: was.cls, objective: was.objective, up: was.up, peer: [], down: [] }, sent = (p) => Object.fromEntries(Object.keys(p.parts).map((k) => [k, dutiesOf(p, k).map((d, i) => ({ n: d.n, raw: p.parts[k][i] }))])), same = cleanProfile({ ...base, parts: sent(was) }, '7233-018', known, was); assert.deepEqual(same.parts, was.parts); assert.deepEqual(same.words, was.words);
    const parts = sent(was), top = was.parts.D.length; parts.D = [...parts.D.slice(0, -1), { title: 'Align shafts with a laser' }]; parts.S[0] = { ...parts.S[0], title: 'Find hazards first', detail: 'Walk round the machine.' }; const next = cleanProfile({ ...base, parts }, '7233-018', known, was);
    assert.ok(next.parts.D.at(-1).startsWith(`${top + 1}|Align shafts`)); assert.ok(next.parts.S[0].includes('|Find hazards first|Walk round the machine.|')); const fewer = cleanProfile({ ...base, parts: { ...sent(next), D: sent(next).D.slice(0, -1) } }, '7233-018', known, next); assert.equal(fewer.last.D, top + 1);
    const again = cleanProfile({ ...base, parts: { ...sent(fewer), D: [...sent(fewer).D, { title: 'Balance rotors' }] } }, '7233-018', known, fewer); assert.ok(again.parts.D.at(-1).startsWith(`${top + 2}|`));
    const own = { a: ['Names the parts', 'Shows the method', 'Checks the result', 'Records the work', 'Teaches a colleague'], l: ['Course on lasers', 'Practice with a mentor'], q: ['How do you start?', 'How do you check?'], e: ['Observed job', 'Job record'] }, mine = { ...sent(was) }; mine.D[0] = { ...mine.D[0], own }; const g = cleanProfile({ ...base, parts: mine }, '7233-018', known, was); assert.deepEqual(guideOf({ lib, role: '7233-018', p: g }, 'D', dutiesOf(g, 'D')[0]), own);
    mine.D[0] = { ...mine.D[0], own: { ...own, a: own.a.slice(1) } }; assert.throws(() => cleanProfile({ ...base, parts: mine }, '7233-018', known, was), /at least 5 lines for assessment criteria/); assert.throws(() => cleanEntry('actions', lib.actions.REP, { ...lib.actions.REP, f: { ...lib.actions.REP.f, a: ['One', 'Two {nobody}', 'Three', 'Four', 'Five'] } }), /not known/);
});
const senior = functionsOf(lib), titles = new Map(HR_SKILL_EXPANDED.map((s) => [s.code, s]));
test('general senior roles name no industry', () => {
    const word = /\b(airports?|aircraft|airlines?|leather|gambling|casinos?|nuclear|hospitals?|patients?|kindergarten|pupils?|crops?|livestock|hotels?|restaurants?|museums?|railways?|tourism|sales floor|merchandise|tanner\w*|petroleum)\b/i; assert.ok(senior.size >= 100);
    for (const c of senior.keys()) { const r = role.get(c), p = profiles.get(c); assert.ok(r, c); for (const s of [r.name, r.description, p.objective, ...Object.values(p.parts).flat()]) assert.ok(!word.test(s), `${r.name}: ${s}`); }
    for (const [, p] of profiles) for (const [k, n] of Object.entries(p.last ?? {})) assert.ok(n > Math.max(0, ...dutiesOf(p, k).map((d) => d.n)), 'a retired number stays above the ones in use');
});
test('every role has core skills, by category, from the HR skills catalog and nowhere else', () => {
    for (const r of all) { const l = unpackSkills(profiles.get(r.code).skills); assert.ok(l.length >= 15, r.name); assert.equal(new Set(l).size, l.length); assert.ok(l.every((c) => titles.has(c)), r.name); assert.ok(skillGroups(l.map((c) => titles.get(c))).length >= 4, r.name); assert.equal(packSkills(l), profiles.get(r.code).skills); }
    assert.throws(() => packSkills(['HR_NSK_1_1']), /not a skill/); assert.throws(() => unpackSkills('N1:2'), /not readable/);
});
test('every senior role has a version for every industry that its function serves', () => {
    const keys = Object.keys(lib.industries), named = INDUSTRY_SUBCATEGORIES.filter((x) => /^IND-[A-V]-0\d\d$/.test(x.code) && !/^Other /i.test(x.label)); assert.equal(named.length, 414);
    for (const x of named) assert.ok(lib.industries[`${x.code[4]}${x.code.slice(-2)}`], x.label); for (const e of Object.values(lib.industries)) assert.ok(unpackSkills(e.f.sk[0]).length >= 8 && unpackSkills(e.f.sk[0]).every((c) => titles.has(c)), e.title);
    let n = 0; for (const c of senior.keys()) for (const [i, k] of keys.entries()) { if (!fitsIndustry(lib, c, k)) continue; n++; if ((i + n) % 9) continue; const p = profiles.get(c), v = versionOf(lib, c, p, k), code = versionCode(lib, c, k), seen = new Set(); assert.equal(baseOf(code), c); for (const s of sectionsOf(v)) dutiesOf(v, s).forEach((d) => { const at = dutyCode(code, s, d.n), t = dutyText({ lib, role: code, p: v }, s, d); assert.ok(!seen.has(at) && t.title.length > 2 && !/[{}]|undefined/.test(t.title + t.detail), at); seen.add(at); }); assert.ok(v.objective.length > p.objective.length && unpackSkills(v.skills).length >= unpackSkills(p.skills).length); }
    assert.ok(n > 38000, String(n)); const ceo = versionOf(lib, '1120-002', profiles.get('1120-002'), 'H21'), read = { lib, role: '1120-002-H21', p: ceo }, safe = dutiesOf(ceo, 'S')[0]; assert.match(dutyText(read, 'S', safe).detail, /aircraft/); assert.ok(guideOf(read, 'S', safe).a.length >= 5); assert.ok(ceo.up.includes('1120-009-H21'));
    for (const l of Object.values(lib.functions)) for (const [k, x] of Object.entries(l.f)) if (k.length === 1 && !'KX'.includes(k)) for (const s of x) assert.ok(lib.actions[s.split('|')[2]], `${l.key} ${s}`);
    assert.deepEqual(splitSearch(lib, 'ceo airport', plain)[0].rest, 'ceo'); assert.equal(splitSearch(lib, 'ceo', plain).length, 0);
});
test('own roles are checked', () => { assert.throws(() => cleanRole({ name: 'X' }), /3 characters/); assert.throws(() => cleanRole({ name: 'Sorter', description: 'Sorts things', area: 'PROD', edu: '9' }), /education/); assert.deepEqual(cleanRole({ name: 'Sorter', description: 'Sorts things', area: 'PROD', edu: '1', alt: 'sorter; Picker, picker' }).alt, ['picker']); });
test('project teams use the work areas, and a compulsory area must be in use', () => {
    assert.equal(TEAM_AREAS.length, Object.keys(AREAS).length); assert.equal(DEFAULT_TEAM.roles.find((x) => x.code === 'MAINT').weight, 3);
    const t = readTeamRules({ roles: TEAM_AREAS.map((x) => (x.code === 'MAINT' ? { ...x, active: false } : x)) }); assert.ok(!t.must.equipment.large.includes('MAINT')); assert.ok(t.must.equipment.large.includes('PROD'));
});
test('adoption, placing, company lists and MEMS Admin', () => { assert.match(execFileSync(process.execPath, ['--import', 'tsx', '--import', './tests/helpers/maintenance-register.mjs', 'tests/helpers/universal-roles-scenario.mjs'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), /passed/); });
