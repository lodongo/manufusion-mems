// ---------------------------------------------------------------------------
// The page "KPIs": what exactly is linked to what, and the twenty things that would change the result most.
// Everything is read from the records at that moment; nothing is stored. The rule of the order is in
// src/shared/maturityLevers.ts. Names of people are only for those who lead, and for the person itself.
// ---------------------------------------------------------------------------
import { getDoc, HttpError, listDocs, nowIso, rateLimit, str, type Doc } from './core';
import { orgRoute } from './guards';
import { agreementPath } from './maturityAgreement';
import { actions, answersFor, availablePrograms, isCoordinator, isEarlier, lastResults, leads, managesHere, namesOf, obj, openProgram, programFrom, programSetup, resultsOf, runs, sections, sites, strings, todayOf } from './maturity';
import { activityPath, areaOf } from './maturityEvents';
import { measuresForMany } from './maturityMetrics';
import { sight } from './maturityMore';
import { KPIS_OF, ROLE_NAMES, type PersonalRole } from './maturityPersonal';
import { kpiLibrary } from './hrRoleLibrary';
import { effectOf } from '../src/shared/maturityActivity';
import { bindingFor, measuredLevel, metricOf, metricText } from '../src/shared/maturityAssess';
import type { Point } from '../src/shared/maturityChecklist';
import { leversOf, togetherOf, topOf, type LeverArea, type LeverCriterion, type LeverFigure } from '../src/shared/maturityLevers';
import { kpiView } from '../src/shared/roleCascade';
import { percentOf } from '../src/shared/maturity';

type Row = Record<string, any>;
const MOST = 60;
export const maturityLeverRoutes = {
    'POST /api/org/maturity/levers': [orgRoute('org.maturity.levers', 'MAT.view', async (c) => {
        await rateLimit('maturity-levers', c.uid, 240, 3600); const ids = new Set(strings(c.body.sectionIds, 2000)), codes = strings(c.body.codes, 100), today = todayOf(c); if (!ids.size) throw new HttpError(400, 'Choose at least one cost center.');
        const [{ settings, sees }, programs, sectionDocs, siteDocs, adopted, actionDocs, activity, ideas, runDocs, agreements] = await Promise.all([sight(c), availablePrograms(c), listDocs(sections(c)), listDocs(sites(c)), listDocs(`organizations/${c.orgId}/maturity_programs`), listDocs(actions(c)), listDocs(activityPath(c.orgId)), listDocs(`organizations/${c.orgId}/maturity_suggestions`), listDocs(runs(c)), listDocs(`organizations/${c.orgId}/maturity_kpi_agreements`)]);
        const siteBy = new Map(siteDocs.map((d) => [d.id, d])), runBy = new Map(runDocs.map((d) => [d.id, d])), on = new Set(adopted.filter((d) => d.data.enabled === true).map((d) => d.id)), management = managesHere(c, isCoordinator(c, settings), siteDocs.some((s) => leads(c, s))), since = new Date(Date.now() - 30 * 86_400_000).toISOString(), moves = new Map(activity.map(areaOf).map((a) => [`${a.sectionId}|${a.programCode}`, effectOf(a, since).count]));
        const cells = sectionDocs.filter((s) => ids.has(s.id) && s.data.included === true && !isEarlier(s) && sees(s.id)).flatMap((s) => Object.keys(obj(s.data.programs)).filter((code) => on.has(code) && programSetup(s, code).included === true && (!codes.length || codes.includes(code)) && programs.find(code)).map((code) => ({ s, code }))), shown = cells.slice(0, MOST);
        const values = await measuresForMany(c.orgId, [...new Map(shown.map(({ s }) => [s.id, { siteId: str(s.data.siteId), sectionId: s.id }])).values()], today), areas: LeverArea[] = [], figures: LeverFigure[] = [], links: Row[] = [];
        await Promise.all(shown.map(async ({ s, code }) => {
            const setup = programSetup(s, code), site = siteBy.get(str(s.data.siteId)) ?? null, run: Doc | null = runBy.get(str(setup.openRunId)) ?? runBy.get(str(setup.createdRunId)) ?? null, open = run && run.data.status !== 'created' ? run : null, last = await lastResults(c, setup, open ? programFrom(open) : programs.find(code)!.program);
            const now = open ? await resultsOf(c, open, programFrom(open)) : last, by = new Map<string, Row>(now.map((r) => [r.criterionCode, r as unknown as Row] as const)), was = new Map<string, Row>(last.map((r) => [r.criterionCode, r as unknown as Row] as const)), known = programs.find(code)!.program, view = openProgram(c, known, s, setup, settings, now), criteria = open ? programFrom(open).criteria : view.program.criteria;
            // The level that counts now: the assessor's, else the owner's, else the last closed one.
            const level = (k: string): number | null => { const r = by.get(k), a = ['assessed', 'na'].includes(str(r?.status)) ? r! : r?.copied ? {} : obj(r?.self); if (a.status === 'na') return null; if (a.status === 'assessed' && typeof a.score === 'number') return a.score; const old = was.get(k); return old?.status === 'assessed' ? old.score : null; };
            const list = criteria.map((x): LeverCriterion => { const n = level(x.code), done = strings(by.get(x.code)?.checks, 40), missing = ((x.checklist ?? []) as Point[]).filter((p) => p.level <= (n ?? 1) + 1 && !done.includes(p.code)); return { code: x.code, title: x.title, themeCode: x.themeCode, critical: x.critical, level: n, left: x.checklist?.length ? missing.length : null, todo: missing.sort((a, b) => a.level - b.level)[0]?.action ?? x.checklist?.find((p) => p.level === (n ?? 1) + 1)?.action ?? '' }; });
            const rated = known.themes.flatMap((t) => { const l = list.filter((x) => x.themeCode === t.code && x.level !== null).map((x) => x.level!); return l.length ? [{ code: t.code, mean: l.reduce((a, b) => a + b, 0) / l.length }] : []; }), score = rated.length ? rated.reduce((n, t) => n + t.mean, 0) / rated.length : null, shut = view.stages.findIndex((x) => !x.open), before = shut > 0 ? view.stages[shut - 1] : null, place = `${str(s.data.name)}, ${str(s.data.siteName)}`;
            areas.push({ sectionId: s.id, siteId: str(s.data.siteId), place, siteName: str(s.data.siteName), code, program: known.name, runId: run?.id ?? '', score, target: Number(run?.data.target) || null, criteria: list, lockedTheme: before ? known.themes.find((t) => t.name === before.lowTheme)?.code ?? '' : '', nextStage: shut > 0 ? view.stages[shut].name : '', due: str(run?.data.scheduledDate), submitted: !open || !!open.data.lockedAt || open.data.status !== 'active', owner: !!answersFor(c, s, code).length, moves: moves.get(`${s.id}|${code}`) ?? 0 });
            for (const x of criteria) {
                const b = bindingFor(site?.data, s.data, x.code), m = metricOf(b?.metric), v = values.get(s.id)?.[m?.key ?? 'action_on_time']; if (!b || !m || !v) continue; const at = measuredLevel(b, v.value), next = at !== null && at < 5 ? at + 1 : null, show = (n: number) => metricText(m, n);
                links.push({ id: `${s.id}|${x.code}`, place, siteId: str(s.data.siteId), sectionId: s.id, programCode: code, program: known.name, criterionCode: x.code, criterion: x.title, theme: known.themes.find((t) => t.code === x.themeCode)?.name ?? '', metric: m.key, figure: m.name, what: m.what, module: m.module, link: m.link, source: b.source, better: b.better, targets: b.levels.map(show), value: v.value, shown: metricText(m, v.value), records: v.count, at: v.at, measured: at, level: level(x.code), next: next ? show(b.levels[next - 2]) : '', runId: run?.id ?? '' });
                if (next) figures.push({ sectionId: s.id, code, criterionCode: x.code, name: m.name, now: metricText(m, v.value), next: show(b.levels[next - 2]), level: at!, to: next, link: m.link });
            }
        }));
        const here = new Set(areas.map((a) => `${a.sectionId}|${a.code}`)), mine = actionDocs.filter((d) => here.has(`${str(d.data.sectionId)}|${str(d.data.programCode)}`) && d.data.status !== 'closed'), names = management ? await namesOf(c, [mine.map((d) => d.data.owner)]) : {}, who = (u: string) => (u === c.uid ? 'You' : names[u] ?? '');
        const all = leversOf({ areas, figures, today, ideas: ideas.filter((d) => d.data.status === 'new').map((d) => ({ sectionId: str(d.data.sectionId), code: str(d.data.programCode) })), actions: mine.map((d) => ({ id: d.id, sectionId: str(d.data.sectionId), code: str(d.data.programCode), criterionCode: str(d.data.criterionCode), title: str(d.data.title), person: who(str(d.data.owner)), dueDate: str(d.data.dueDate), planLevel: Number(d.data.planLevel) || 0, waits: d.data.status === 'verification' })) }), top = topOf(all);
        const lib = await kpiLibrary(), roles = Object.keys(KPIS_OF) as PersonalRole[], personal = [...new Set(roles.flatMap((r) => KPIS_OF[r]))].sort().flatMap((code) => { const k = kpiView(lib, code); if (!k) return []; const states = agreements.map((d) => str(obj(obj(d.data.items)[k.code]).state)).filter(Boolean); return [{ code: k.code, name: k.name, unit: k.unit, target: k.target, how: k.how, roles: roles.filter((r) => KPIS_OF[r].includes(code)).map((r) => ROLE_NAMES[r]), ...(management ? { people: states.length, counting: states.filter((x) => x === 'confirmed' || x === 'kept').length } : {}) }]; });
        const scores = areas.filter((a) => a.score !== null), weight = (a: LeverArea) => { const same = scores.filter((x) => x.code === a.code); return 1 / (new Set(scores.map((x) => x.code)).size * new Set(same.map((x) => x.siteId)).size * same.filter((x) => x.siteId === a.siteId).length); }, now = scores.length ? percentOf(scores.reduce((n, a) => n + a.score! * weight(a), 0)) : null;
        return { at: nowIso(), today, now: now === null ? null : Math.round(now * 10) / 10, areas: areas.length, left: cells.length - shown.length, top: top.map(({ rank: _rank, ...l }) => l), together: togetherOf(top), open: all.length, links: links.sort((a, b) => a.program.localeCompare(b.program) || a.criterion.localeCompare(b.criterion) || a.place.localeCompare(b.place)), criteria: areas.reduce((n, a) => n + a.criteria.length, 0), personal, own: obj((await getDoc(agreementPath(c.orgId, c.uid)))?.data.items) };
    })],
};
