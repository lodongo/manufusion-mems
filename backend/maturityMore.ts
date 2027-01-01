// ---------------------------------------------------------------------------
// Organization Maturity beside the assessment itself: set-up of stages, visitors and assurance, activity, suggestions,
// readiness for published standards, assurance reviews, and the page of each person.
//   maturity_suggestions/{id}   what a visitor or colleague proposes on a criterion: new > promoted (to an action) or declined
//   maturity_assurance/{run}    see maturityAssurance.ts
//   maturity_activity/{area}    see maturityEvents.ts
// Appointments and places are checked with the same helpers as in maturity.ts.
// ---------------------------------------------------------------------------
import { canAt, scopeOf } from './access';
import { commitChecked, getDoc, HttpError, listDocs, nowIso, randomId, rateLimit, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { bypass } from './testModeCore';
import { actions, advance, answersFor, availablePrograms, changed, dateOf, duty, employees, isCoordinator, isEarlier, lastResults, leads, log, managesHere, must, mustCoordinate, namesOf, obj, personName, programFrom, programSetup, refreshPeople, root, runFor, runs, safeId, sections, settingsPath, sites, snapshotOf, strings, structure, teamDocs, text, todayOf } from './maturity';
import { forgetMaturityAccess } from './maturityAccess';
import { ASSURANCE_DAYS, assessorLevel, assurancePath, compare } from './maturityAssurance';
import { activityPath, areaOf, noteActivity } from './maturityEvents';
import { AGREEMENT, agreementPath, itemsFor, overall, type Agreement } from './maturityAgreement';
import { managerOfPerson } from './hrCapability';
import { personalMaturity } from './maturityPersonal';
import { planFor } from '../src/shared/maturityPlan';
import { readGate } from '../src/shared/maturityStages';
import { DISCLAIMER, readinessOf } from '../src/shared/maturityStandards';

type Row = Record<string, any>;
const suggestions = (c: { orgId: string }) => `${root(c)}/maturity_suggestions`;
/** Which cost centers this person may see, asked once for many. */
export async function sight(c: OrgContext) { const [settings, tree, scope] = await Promise.all([getDoc(settingsPath(c)), structure(c), scopeOf(c)]), all = isCoordinator(c, settings) || c.testMode === true || strings(settings?.data.assurers).includes(c.uid); return { settings, tree, sees: (id: string) => all || canAt(c, 'MAT.view', tree.path(id), scope) }; }
export const colleagues = async (c: OrgContext) => (await listDocs('users')).filter((u) => u.data.orgId === c.orgId && u.data.status !== 'disabled' && u.data.role !== 'applicant').map((u) => ({ uid: u.id, name: personName(u) || u.id })).sort((a, b) => a.name.localeCompare(b.name));
/** An action that does not come from a plan. It ends before the next assessment. */
export async function newAction(c: OrgContext, run: Pick<Doc, 'id' | 'data'> | null, section: Doc, code: string, input: Row, more: Row = {}) {
    const title = text(input.title, 300, 'Action', true), [owner] = await employees(c, [input.owner], 'Person', 1), dueDate = dateOf(input.dueDate, 'Due date'), [settings, site] = await Promise.all([getDoc(settingsPath(c)), getDoc(`${sites(c)}/${str(section.data.siteId)}`)]), next = planFor(settings?.data, site?.data, programSetup(section, code), code, str(run?.data.scheduledDate)).nextDate;
    if (!owner) throw new HttpError(400, 'Choose a person.'); if (dueDate < todayOf(c)) throw new HttpError(400, 'Choose today or a later date.'); if (next && dueDate > next) throw new HttpError(400, `Finish it before the next assessment on ${next}.`);
    return { id: randomId(), owner, data: { siteId: section.data.siteId, sectionId: section.id, programCode: code, programName: str(run?.data.programName) || str(more.programName) || code, runId: run?.id ?? 'none', criterionCode: '', criterionTitle: '', title, owner, dueDate, status: 'open', createdBy: c.uid, createdAt: nowIso(), ...more } };
}
const mustReview = (c: OrgContext, settings: Doc | null, d: Doc) => { must(c, strings(settings?.data.assurers).includes(c.uid), 'assurance.reviewer', 'Only an assurance reviewer can do this.'); if (strings(d.data.never, 500).includes(c.uid) && !bypass(c, 'maturity.assurance.independent')) throw new HttpError(403, 'You took part in this assessment, so another reviewer looks at it.'); };

/** The manager in HR decides on an objection. Without one, the organization coordinator does. */
const decidesFor = async (c: OrgContext, uid: string, manager: string) => (manager ? manager === c.uid : uid !== c.uid && isCoordinator(c, await getDoc(settingsPath(c))));

export const maturityMoreRoutes = {
    // ----- Set-up by the organization coordinator -----
    'POST /api/org/maturity/setup/save': [orgRoute('org.maturity.setup.save', 'MAT.programs', async (c) => {
        const old = await mustCoordinate(c, 'MAT.programs'); if (str(c.body.revision) !== str(old?.updateTime)) throw changed('The set-up');
        const gate = readGate(c.body.gate), share = Number(c.body.share), assurers = await employees(c, c.body.assurers, 'Assurance reviewers', 10); if (!gate) throw new HttpError(400, 'Choose from 20 to 100%. A theme cannot need more than the program.'); if (!Number.isInteger(share) || share < 5 || share > 100) throw new HttpError(400, 'Review from 5 to 100% of the closed assessments.');
        const before = strings(old?.data.assurers), next = { gate, visitors: c.body.visitors !== false, assurers, assuranceShare: share };
        if (!await writeDoc(settingsPath(c), { ...old?.data, ...next, updatedAt: nowIso(), updatedBy: c.uid }, old ? { updateTime: old.updateTime } : { exists: false })) throw changed('The set-up');
        forgetMaturityAccess(c.orgId); await refreshPeople(c, [before, assurers]); await log(c, 'setup.save', 'main', `Before: ${JSON.stringify({ gate: old?.data.gate ?? null, visitors: old?.data.visitors ?? true, assurers: before, assuranceShare: old?.data.assuranceShare ?? 20 })}. Now: ${JSON.stringify(next)}`); await advance(c, Date.now() + 15_000).catch((e) => console.warn('Maturity rounds wait for the next run', e)); return { ok: true };
    })],

    // ----- Activity -----
    // Names are only for those who lead. Others see how many people were at work.
    'POST /api/org/maturity/activity': [orgRoute('org.maturity.activity', 'MAT.view', async (c) => {
        const [{ settings, sees }, docs, siteDocs] = await Promise.all([sight(c), listDocs(activityPath(c.orgId)), listDocs(sites(c))]), management = managesHere(c, isCoordinator(c, settings), siteDocs.some((s) => leads(c, s))), alias = new Map<string, string>(), hide = (u: string) => { if (management) return u; if (!alias.has(u)) alias.set(u, `p${alias.size + 1}`); return alias.get(u)!; };
        const areas = docs.map(areaOf).filter((a) => sees(a.sectionId)).map((a) => ({ ...a, events: a.events.map((e) => ({ ...e, u: hide(e.u) })) })), names = management ? await namesOf(c, [areas.flatMap((a) => a.events.map((e) => e.u))]) : {};
        return { now: nowIso(), management, areas, names, people: management && c.body.people === true ? await colleagues(c) : [] };
    })],
    // An action that management gives from the activity screen.
    'POST /api/org/maturity/action/direct': [orgRoute('org.maturity.action.direct', 'MAT.view', async (c) => {
        const section = await getDoc(`${sections(c)}/${safeId(c.body.sectionId)}`), code = safeId(c.body.programCode); if (!section || isEarlier(section) || programSetup(section, code).included !== true) throw new HttpError(404, 'This cost center does not take part in this program.');
        const { settings, tree } = await sight(c), path = tree.path(section.id), manager = c.grants.some((g) => g.source === 'maturity' && g.roleId === 'manager' && path.includes(g.nodeId)); must(c, c.role === 'org_super_admin' || manager || isCoordinator(c, settings) || leads(c, await getDoc(`${sites(c)}/${str(section.data.siteId)}`)), 'action.management', 'Only a manager of this place or a coordinator can give an action here.');
        const setup = programSetup(section, code), run = await getDoc(`${runs(c)}/${safeId(setup.openRunId || setup.createdRunId || obj(setup.latest).runId || 'none')}`), program = (await availablePrograms(c)).find(code)?.program.name, a = await newAction(c, run, section, code, c.body, { source: 'management', programName: program ?? code });
        await writeDoc(`${actions(c)}/${a.id}`, a.data, { exists: false }); await refreshPeople(c, [a.owner]); await log(c, 'action.direct', a.id, `${str(section.data.name)}, ${code}: ${a.data.title}, for ${a.owner} until ${a.data.dueDate}`); return { id: a.id };
    })],

    // ----- Suggestions -----
    'POST /api/org/maturity/suggestion/save': [orgRoute('org.maturity.suggestion.save', 'MAT.view', async (c) => {
        await rateLimit('maturity-suggestion', c.uid, 40, 86_400); const { run, section } = await runFor(c, c.body.id), criterion = programFrom(run).criteria.find((x) => x.code === safeId(c.body.criterionCode)), words = text(c.body.text, 1000, 'Suggestion', true); if (!criterion) throw new HttpError(400, 'Criterion is not in this assessment.'); if (words.length < 5) throw new HttpError(400, 'Say what could be better.');
        const id = randomId(), code = str(run.data.programCode); await writeDoc(`${suggestions(c)}/${id}`, { runId: run.id, siteId: run.data.siteId, siteName: run.data.siteName, sectionId: section.id, sectionName: section.data.name, programCode: code, programName: run.data.programName, criterionCode: criterion.code, criterionTitle: criterion.title, text: words, status: 'new', by: c.uid, at: nowIso() }, { exists: false });
        await Promise.all([noteActivity(c.orgId, c.uid, { sectionId: section.id, programCode: code }, [{ k: 'idea', c: criterion.code }]), log(c, 'suggestion.save', id, `${criterion.code}: ${words}`)]); return { id };
    })],
    'POST /api/org/maturity/suggestion/decide': [orgRoute('org.maturity.suggestion.decide', 'MAT.view', async (c) => {
        const d = await getDoc(`${suggestions(c)}/${safeId(c.body.id)}`); if (!d) throw new HttpError(404, 'Suggestion not found.'); const { run, section } = await runFor(c, d.data.runId), code = str(run.data.programCode); if (d.data.status !== 'new') throw new HttpError(409, 'This suggestion is already decided.');
        must(c, !!(await duty(c, 'assessee', section, code, run)) || !!(await duty(c, 'assessor', section, code, run)), 'suggestion.decide', 'The program owner or the assessor decides on suggestions.');
        const promote = c.body.decision === 'promote', reason = text(c.body.reason, 1000, 'Reason', !promote), a = promote ? await newAction(c, run, section, code, c.body, { criterionCode: d.data.criterionCode, criterionTitle: d.data.criterionTitle, source: 'suggestion', suggestionId: d.id }) : null;
        if (!await commitChecked([{ path: `${suggestions(c)}/${d.id}`, data: { ...d.data, status: promote ? 'promoted' : 'declined', decidedBy: c.uid, decidedAt: nowIso(), reason, actionId: a?.id ?? '' }, precondition: { updateTime: d.updateTime } }, ...(a ? [{ path: `${actions(c)}/${a.id}`, data: a.data, precondition: { exists: false } }] : [])])) throw changed('The suggestion');
        if (a) await refreshPeople(c, [a.owner]); await log(c, 'suggestion.decide', d.id, a ? `Promoted to action ${a.id}, for ${a.owner} until ${a.data.dueDate}` : `Declined. ${reason}`); return { actionId: a?.id ?? '' };
    })],
    // Dates and people for an action that comes from a suggestion.
    'POST /api/org/maturity/suggestion/options': [orgRoute('org.maturity.suggestion.options', 'MAT.view', async (c) => {
        const { run, section } = await runFor(c, c.body.id), code = str(run.data.programCode); must(c, !!(await duty(c, 'assessee', section, code, run)) || !!(await duty(c, 'assessor', section, code, run)), 'suggestion.decide', 'The program owner or the assessor decides on suggestions.');
        const [settings, site] = await Promise.all([getDoc(settingsPath(c)), getDoc(`${sites(c)}/${str(run.data.siteId)}`)]); const team = new Set([...answersFor(c, section, code), ...(await teamDocs(c, section.id, code)).filter((d) => d.data.status === 'accepted').map((d) => str(d.data.uid))]); return { people: (await colleagues(c)).map((p) => ({ ...p, team: team.has(p.uid) })), nextDate: planFor(settings?.data, site?.data, programSetup(section, code), code, str(run.data.scheduledDate)).nextDate };
    })],

    // ----- Standards -----
    // Percentages only. Which clauses and criteria are behind them stays with MEMS.
    'POST /api/org/maturity/standards': [orgRoute('org.maturity.standards', 'MAT.view', async (c) => {
        await rateLimit('maturity-standards', c.uid, 240, 3600); const ids = new Set(strings(c.body.sectionIds, 2000)), codes = strings(c.body.codes, 100), [{ sees }, programs, sectionDocs] = await Promise.all([sight(c), availablePrograms(c), listDocs(sections(c))]), levels = new Map<string, number[]>(), used = new Set<string>();
        for (const s of sectionDocs) { if (!ids.has(s.id) || s.data.included !== true || isEarlier(s) || !sees(s.id)) continue; for (const [code, v] of Object.entries(obj(s.data.programs))) { const setup = obj(v), latest = obj(setup.latest); if (setup.included !== true || (codes.length && !codes.includes(code))) continue; used.add(code); if (!latest.runId) continue;
            let own: Row;
            const current = programs.find(code)?.program;
            if (code === 'MAT-PRG-AC' && current?.criteria.some((c) => c.code === 'MAT-CRI-AC-09-001' && c.themeCode === 'MAT-THM-AC-06' && c.title === 'Work orders are closed on time')) {
                const prior = await lastResults(c, setup, current);
                // If the snapshot cannot be read, retain cached scores but do not attach the old ambiguous code to the new subject.
                own = prior.length ? Object.fromEntries(prior.filter((r) => r.status === 'assessed').map((r) => [r.criterionCode, r.score])) : { ...obj(latest.levels), 'MAT-CRI-AC-09-001': undefined };
            } else own = latest.levels ? obj(latest.levels) : Object.fromEntries((await lastResults(c, setup)).filter((r) => r.status === 'assessed').map((r) => [r.criterionCode, r.score]));
            for (const [k, n] of Object.entries(own)) if (typeof n === 'number') levels.set(k, [...(levels.get(k) ?? []), n]);
        } }
        const criteria = programs.list.filter((p) => used.has(p.program.code)).flatMap((p) => p.program.criteria.map((x) => ({ code: x.code, references: programs.references.get(x.code) ?? x.references }))), industry = str(c.org.data.industry), fits = (programs.catalog.standards ?? []).filter((s) => !s.industries?.length || s.industries.some((i) => industry === i || industry.startsWith(i + '-')));
        const rows = readinessOf(fits, criteria, (k) => { const l = levels.get(k); return l ? l.reduce((a, b) => a + b, 0) / l.length : null; }); return { standards: rows.map(({ weak: _weak, ...r }) => r), disclaimer: DISCLAIMER, starter: programs.catalog.status === 'starter' };
    })],

    // ----- Assurance reviews -----
    'POST /api/org/maturity/assurance/get': [orgRoute('org.maturity.assurance.get', 'MAT.view', async (c) => {
        const [d, settings] = await Promise.all([getDoc(`${assurancePath(c.orgId)}/${safeId(c.body.id)}`), getDoc(settingsPath(c))]); if (!d) throw new HttpError(404, 'Assurance review not found.'); const done = d.data.status === 'done', coordinator = isCoordinator(c, settings);
        // Before it is finished only a reviewer opens it, and the levels stay hidden. After it, the assessor learns from it.
        if (!done) mustReview(c, settings, d); else must(c, coordinator || strings(settings?.data.assurers).includes(c.uid) || d.data.assessor === c.uid, 'assurance.read', 'Only the assessor, the reviewers and the organization coordinator see this review.');
        const run = await getDoc(`${runs(c)}/${d.id}`), kept = run ? await snapshotOf(c, { runId: d.id, snapshotId: run.data.finalSnapshotId }) : null; if (!run || !kept) throw new HttpError(409, 'The assessment could not be read.'); const by = new Map(kept.results.map((r) => [r.criterionCode, r as unknown as Row])), answers = obj(d.data.answers), codes = strings(d.data.criteria, 40);
        const { never: _never, answers: _answers, ...review } = d.data; if (!done) delete (review as Row).assessor;
        return { review: { id: d.id, ...review }, names: await namesOf(c, [done ? d.data.assessor : '', d.data.doneBy]), criteria: codes.flatMap((code) => { const x = kept.program.criteria.find((y) => y.code === code), r = by.get(code); if (!x || !r) return []; return [{ code, title: x.title, question: x.question, theme: kept.program.themes.find((t) => t.code === x.themeCode)?.name ?? '', levels: x.levels, guidance: x.guide?.notes || x.guidance, attachments: r.attachments ?? [], links: r.links ?? [], notes: (r.notes ?? []).map((n: Row) => str(n.text)), ...(done ? { was: assessorLevel(r as never), now: Number(obj(answers[code]).level) || null, comment: str(obj(answers[code]).comment) } : {}) }]; }) };
    })],
    'POST /api/org/maturity/assurance/save': [orgRoute('org.maturity.assurance.save', 'MAT.assure', async (c) => {
        const [d, settings] = await Promise.all([getDoc(`${assurancePath(c.orgId)}/${safeId(c.body.id)}`), getDoc(settingsPath(c))]); if (!d) throw new HttpError(404, 'Assurance review not found.'); if (d.data.status !== 'open') throw new HttpError(409, 'This review is already finished.'); mustReview(c, settings, d);
        const codes = strings(d.data.criteria, 40), given = obj(c.body.answers), answers: Row = {}; const scoredCodes = codes.filter((k) => obj(given[k]).level), skipped = codes.length - scoredCodes.length; if (!scoredCodes.length || (skipped && c.body.anyway !== true)) throw new HttpError(400, scoredCodes.length ? `${skipped} of ${codes.length} criteria still need a level.` : 'Give at least one criterion a level.'); for (const code of scoredCodes) { const a = obj(given[code]), level = Number(a.level); if (!Number.isInteger(level) || level < 1 || level > 5) throw new HttpError(400, 'Give every criterion a level.'); answers[code] = { level, comment: text(a.comment, 1000, 'Comment') }; }
        const run = await getDoc(`${runs(c)}/${d.id}`), kept = run ? await snapshotOf(c, { runId: d.id, snapshotId: run.data.finalSnapshotId }) : null; if (!kept) throw new HttpError(409, 'The assessment could not be read.'); const { rows: _rows, ...result } = compare(scoredCodes, kept.results, Object.fromEntries(scoredCodes.map((k) => [k, answers[k].level])));
        if (!await writeDoc(`${assurancePath(c.orgId)}/${d.id}`, { ...d.data, status: 'done', answers, skipped, ...result, doneBy: c.uid, doneAt: nowIso() }, { updateTime: d.updateTime })) throw changed('The review'); await log(c, 'assurance.save', d.id, `${result.same} of ${result.total} the same, average distance ${result.gap}, direction ${result.bias}`); return result;
    })],

    // ----- KPIs count after the person confirmed them, or the manager decided -----
    'POST /api/org/maturity/kpi/answer': [orgRoute('org.maturity.kpi.answer', 'MAT.view', async (c) => {
        const codes = strings(c.body.codes, 20), object = c.body.answer === 'object', note = text(c.body.note, 1000, 'Reason', object); if (!codes.length || !['confirm', 'object'].includes(str(c.body.answer))) throw new HttpError(400, 'Confirm the KPIs, or object with a reason.');
        const mine = await personalMaturity(c.orgId, c.uid, todayOf(c)), held = mine.kpis.map((k) => k.code), items = await itemsFor(c.orgId, c.uid, held), old = await getDoc(agreementPath(c.orgId, c.uid)); if (codes.some((k) => !items[k])) throw new HttpError(400, 'This KPI is not one of yours.');
        for (const k of codes) { if (object && items[k].state === 'objected') throw new HttpError(409, 'Your objection already waits for a decision.'); items[k] = { state: object ? 'objected' : 'confirmed', terms: items[k].terms, note, at: nowIso(), by: c.uid }; }
        if (!await commitChecked([{ path: agreementPath(c.orgId, c.uid), data: { ...old?.data, uid: c.uid, status: overall(items), items: items as unknown as Row, updatedAt: nowIso() } as never, precondition: old ? { updateTime: old.updateTime } : { exists: false } }])) throw changed('Your KPIs'); await log(c, 'kpi.answer', c.uid, `${codes.join(', ')}: ${object ? `objected. ${note}` : 'confirmed'}`); return { ok: true };
    })],
    'POST /api/org/maturity/kpi/objections': [orgRoute('org.maturity.kpi.objections', 'MAT.view', async (c) => {
        const docs = (await listDocs(`${root(c)}/maturity_kpi_agreements`)).filter((d) => Object.values(obj(d.data.items)).some((a) => obj(a).state === 'objected')), list: Row[] = []; for (const d of docs) { const manager = await managerOfPerson(c.orgId, d.id), decides = await decidesFor(c, d.id, manager); if (!decides) continue; const kpis = (await personalMaturity(c.orgId, d.id, todayOf(c))).kpis; for (const [code, a] of Object.entries(obj(d.data.items))) if (obj(a).state === 'objected') { const k = kpis.find((x) => x.code === code); list.push({ uid: d.id, code, name: k?.name ?? code, target: k?.target ?? '', unit: k?.unit ?? '', how: k?.how ?? '', value: k?.value ?? null, note: str(obj(a).note), at: str(obj(a).at), revision: d.updateTime }); } }
        return { list, names: await namesOf(c, [list.map((x) => x.uid)]), states: AGREEMENT };
    })],
    'POST /api/org/maturity/kpi/decide': [orgRoute('org.maturity.kpi.decide', 'MAT.view', async (c) => {
        const uid = safeId(c.body.uid), code = safeId(c.body.code), d = await getDoc(agreementPath(c.orgId, uid)), items = { ...obj(d?.data.items) } as Record<string, Agreement>, keep = c.body.decision === 'keep', reason = text(c.body.reason, 1000, 'Reason', true); if (!d || items[code]?.state !== 'objected') throw new HttpError(409, 'There is no open objection for this KPI.'); if (!['keep', 'take_out'].includes(str(c.body.decision))) throw new HttpError(400, 'Decide whether the KPI counts.');
        if (uid === c.uid && !bypass(c, 'maturity.kpi.independent')) throw new HttpError(403, 'Someone else decides on your own objection.'); must(c, await decidesFor(c, uid, await managerOfPerson(c.orgId, uid)), 'kpi.manager', 'The manager of this person decides on the objection.');
        items[code] = { ...items[code], state: keep ? 'kept' : 'taken_out', decidedBy: c.uid, decidedAt: nowIso(), reason }; if (!await writeDoc(agreementPath(c.orgId, uid), { ...d.data, items: items as unknown as Row, status: overall(items), updatedAt: nowIso() }, { updateTime: d.updateTime })) throw changed('The KPIs'); await log(c, 'kpi.decide', uid, `${code}: ${keep ? 'counts' : 'does not count'}. ${reason}`); return { ok: true };
    })],

    // ----- The page of each person -----
    'POST /api/org/maturity/my': [orgRoute('org.maturity.my', 'MAT.view', async (c) => {
        const today = todayOf(c), codes = await personalMaturity(c.orgId, c.uid, today), agreed = await itemsFor(c.orgId, c.uid, codes.kpis.map((k) => k.code)), mine = { ...codes, kpis: codes.kpis.map((k) => ({ ...k, agreement: agreed[k.code] })) }, [settings, reviews, actionDocs, ideas, teamRows, talks] = await Promise.all([getDoc(settingsPath(c)), listDocs(assurancePath(c.orgId)), listDocs(actions(c)), listDocs(suggestions(c)), listDocs(`${root(c)}/maturity_team`), listDocs(`${root(c)}/maturity_consults`)]), own = teamRows.filter((d) => d.data.uid === c.uid && ['asked', 'accepted'].includes(str(d.data.status))), asked = talks.filter((d) => d.data.to === c.uid && d.data.status !== 'closed'), reviewer = strings(settings?.data.assurers).includes(c.uid) || c.testMode === true, coordinator = isCoordinator(c, settings), line = (d: Doc) => ({ id: d.id, programName: d.data.programName, programCode: d.data.programCode, sectionName: d.data.sectionName, siteName: d.data.siteName, status: d.data.status, dueDate: d.data.dueDate, doneAt: d.data.doneAt ?? '', same: d.data.same ?? null, total: d.data.total ?? null, gap: d.data.gap ?? null, bias: d.data.bias ?? null });
        const sectionRows = teamRows.some((d) => d.data.status === 'moved') ? await listDocs(sections(c)) : [], left = teamRows.filter((d) => { const s = sectionRows.find((y) => y.id === d.data.sectionId); return d.data.status === 'moved' && !!s && answersFor(c, s, str(d.data.programCode)).includes(c.uid); });
        return { today, ...mine, left: left.map((d) => ({ id: d.id, ...d.data })), teams: own.map((d) => ({ id: d.id, ...d.data })), advice: asked.map((d) => ({ id: d.id, programCode: d.data.programCode, criterionTitle: d.data.criterionTitle, programName: d.data.programName, sectionName: d.data.sectionName, status: d.data.status, dueDate: d.data.dueDate, by: d.data.by })), names: await namesOf(c, [own.map((d) => d.data.by), left.map((d) => d.data.uid), asked.map((d) => d.data.by)]), reviews: reviews.filter((d) => (d.data.status === 'open' ? reviewer && !strings(d.data.never, 500).includes(c.uid) : reviewer || coordinator || d.data.assessor === c.uid)).map(line).sort((a, b) => str(a.status).localeCompare(str(b.status)) * -1 || str(b.dueDate).localeCompare(str(a.dueDate))).slice(0, 60), reviewDays: ASSURANCE_DAYS,
            actions: actionDocs.filter((a) => a.data.owner === c.uid && a.data.status !== 'closed').map((a) => ({ id: a.id, title: a.data.title, dueDate: a.data.dueDate, status: a.data.status, programName: a.data.programName, programCode: a.data.programCode })).sort((a, b) => str(a.dueDate).localeCompare(str(b.dueDate))),
            suggestions: ideas.filter((d) => d.data.by === c.uid).map((d) => ({ id: d.id, text: d.data.text, status: d.data.status, reason: d.data.reason ?? '', runId: d.data.runId, criterionTitle: d.data.criterionTitle, at: d.data.at })).sort((a, b) => str(b.at).localeCompare(str(a.at))).slice(0, 20) };
    })],
};
