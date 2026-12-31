// ---------------------------------------------------------------------------
// The live board: what happened in the last 24 hours in the places that this person may see. People are named by what
// they are here, such as the program owner of 5S. Their names, and who signed in, are for management only.
// It reads what is recorded anyway: activity, steps of assessments, teams, advice and sign-ins. It stores nothing.
// ---------------------------------------------------------------------------
import { listDocs, nowIso, str, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { availablePrograms, isCoordinator, isEarlier, leads, log, managesHere, namesOf, obj, programSetup, programTeam, root, runs, runTeam, sections, sites, siteTeam, todayOf } from './maturity';
import { maturityCoordinators } from './maturityAccess';
import { activityPath, areaOf } from './maturityEvents';
import { sight } from './maturityMore';
import { everyone } from '../src/shared/maturityPeople';
import { LIVE_HOURS, type LiveEvent, type LiveWho } from '../src/shared/maturityLive';

const MAX = 400;
export const maturityLiveRoutes = {
    'POST /api/org/maturity/live': [orgRoute('org.maturity.live', 'MAT.view', async (c: OrgContext) => {
        const [{ settings, sees }, siteDocs, sectionDocs, runDocs, areaDocs, teams, talks, programs, coordinators] = await Promise.all([sight(c), listDocs(sites(c)), listDocs(sections(c)), listDocs(runs(c)), listDocs(activityPath(c.orgId)), listDocs(`${root(c)}/maturity_team`), listDocs(`${root(c)}/maturity_consults`), availablePrograms(c), maturityCoordinators(c.orgId)]);
        const management = managesHere(c, isCoordinator(c, settings), siteDocs.some((s) => leads(c, s))), from = new Date(Date.now() - LIVE_HOURS * 3_600_000).toISOString(), now = nowIso(), fresh = (t: unknown) => str(t) >= from && str(t) <= now;
        const mine = sectionDocs.filter((s) => s.data.included === true && !isEarlier(s) && sees(s.id)), sectionBy = new Map(mine.map((s) => [s.id, s])), siteBy = new Map(siteDocs.map((s) => [s.id, s])), siteIds = new Set(mine.map((s) => str(s.data.siteId))), openRun = new Map<string, Doc>(); for (const closed of [true, false]) for (const r of runDocs) if (closed ? r.data.status === 'archived' && fresh(r.data.archivedAt) : ['active', 'under_review'].includes(str(r.data.status))) openRun.set(`${str(r.data.sectionId)}|${str(r.data.programCode)}`, r);
        /** What a person is in this program here. */
        const role = (uid: string, sectionId: string, code: string): LiveWho => {
            const s = sectionBy.get(sectionId), run = openRun.get(`${sectionId}|${code}`), site = s ? siteBy.get(str(s.data.siteId)) ?? null : null; if (!uid) return 'mems'; if (!s) return 'colleague';
            if (everyone(programTeam(s, code, 'assessee')).includes(uid)) return 'owner'; if (teams.some((t) => t.data.uid === uid && t.data.status === 'accepted' && t.data.sectionId === sectionId && t.data.programCode === code)) return 'team'; if (run && everyone(runTeam(run, 'assessor')).includes(uid)) return 'assessor'; if (run && everyone(runTeam(run, 'moderator')).includes(uid)) return 'moderator';
            if (everyone(programTeam(s, code, 'champion')).includes(uid)) return 'champion'; if (everyone(siteTeam(site, 'site')).includes(uid)) return 'site'; if (everyone(siteTeam(site, 'sponsor')).includes(uid)) return 'sponsor'; return coordinators.all.includes(uid) ? 'coordinator' : 'colleague';
        };
        const criteria = new Map<string, { title: string; theme: string; stage: string }>(), known = new Set<string>(), learn = (code: string) => { if (known.has(code)) return; known.add(code); const p = programs.find(code)?.program; for (const x of p?.criteria ?? []) criteria.set(`${code}|${x.code}`, { title: x.title, theme: p!.themes.find((t) => t.code === x.themeCode)?.name ?? '', stage: p!.stages.find((g) => g.code === x.stage)?.name ?? '' }); };
        const out: Array<LiveEvent & { u: string }> = [], add = (u: string, t: unknown, s: string, p: string, k: LiveEvent['k'], more: Partial<LiveEvent> = {}, as?: LiveWho) => { if (fresh(t) && sectionBy.has(s)) out.push({ t: str(t), u, who: as ?? role(u, s, p), s, p, k, ...more }); };
        for (const d of areaDocs) { const a = areaOf(d); if (!sectionBy.has(a.sectionId)) continue; learn(a.programCode); for (const e of a.events) { const x = criteria.get(`${a.programCode}|${e.c}`); add(e.u, e.t, a.sectionId, a.programCode, e.k, { c: e.c, title: x?.title ?? '', theme: x?.theme ?? '', stage: x?.stage ?? '', f: e.f ?? null, o: e.o ?? null, run: openRun.get(`${a.sectionId}|${a.programCode}`)?.id ?? '' }); } }
        for (const r of runDocs) {
            const d = r.data, s = str(d.sectionId), p = str(d.programCode), run = { run: r.id }, score = obj(d.score).score; if (!sectionBy.has(s)) continue;
            add(str(d.startedBy), d.startedAt, s, p, 'started', run); add(str(d.lockedBy), d.lockedAt, s, p, 'submitted', { ...run, late: d.lockedLate === true }); add(str(d.submittedBy), d.submittedAt, s, p, 'reviewed', { ...run, score: typeof score === 'number' ? score : null }, 'assessor'); add(str(d.reviewedBy), d.returnedAt, s, p, 'returned', run, 'moderator');
            if (d.status === 'archived') add(str(d.archivedBy), d.archivedAt, s, p, 'closed', { ...run, score: typeof score === 'number' ? score : null, before: typeof d.startScore === 'number' ? d.startScore : null }, 'moderator');
        }
        for (const t of teams) if (t.data.status === 'accepted') add(str(t.data.uid), t.data.answeredAt, str(t.data.sectionId), str(t.data.programCode), 'joined', {}, 'team');
        for (const t of talks) for (const [i, m] of ((Array.isArray(t.data.messages) ? t.data.messages : []) as unknown as Array<{ by: string; at: string; verdict?: string }>).entries()) { const p = str(t.data.programCode); learn(p); const x = criteria.get(`${p}|${str(t.data.criterionCode)}`); add(str(m.by), m.at, str(t.data.sectionId), p, m.by === t.data.to ? 'advice' : 'asked', { c: str(t.data.criterionCode), title: str(t.data.criterionTitle), theme: x?.theme ?? '', stage: x?.stage ?? '', run: str(t.data.runId), verdict: str(m.verdict) }, m.by === t.data.to ? 'adviser' : undefined); if (i > 50) break; }
        if (management) {
            // Who signed in, only people with a duty in the places of this reader.
            const duties = new Map<string, Array<{ s: string; p: string; who: LiveWho }>>(), give = (uids: string[], s: string, p: string, who: LiveWho) => { for (const u of uids) duties.set(u, [...(duties.get(u) ?? []), { s, p, who }]); };
            for (const s of mine) for (const code of Object.keys(obj(s.data.programs))) { if (programSetup(s, code).included !== true) continue; give(everyone(programTeam(s, code, 'assessee')), s.id, code, 'owner'); give(everyone(programTeam(s, code, 'champion')), s.id, code, 'champion'); const run = openRun.get(`${s.id}|${code}`); if (run) { give(everyone(runTeam(run, 'assessor')), s.id, code, 'assessor'); give(everyone(runTeam(run, 'moderator')), s.id, code, 'moderator'); } }
            for (const t of teams) if (t.data.status === 'accepted' && sectionBy.has(str(t.data.sectionId))) give([str(t.data.uid)], str(t.data.sectionId), str(t.data.programCode), 'team');
            for (const id of siteIds) { const first = mine.find((s) => str(s.data.siteId) === id)!; give(everyone(siteTeam(siteBy.get(id) ?? null, 'site')), first.id, '', 'site'); give(everyone(siteTeam(siteBy.get(id) ?? null, 'sponsor')), first.id, '', 'sponsor'); }
            for (const u of await listDocs('users')) { const l = duties.get(u.id); if (!l || u.data.orgId !== c.orgId || !fresh(u.data.lastLoginAt)) continue; const site = l.every((x) => !x.p); out.push({ t: str(u.data.lastLoginAt), u: u.id, who: l[0].who, s: l[0].s, p: l[0].p, k: 'signin', at: l.map((x) => ({ s: x.s, p: x.p })), whole: site }); }
        }
        const list = out.sort((a, b) => b.t.localeCompare(a.t)).slice(0, MAX), names = management ? await namesOf(c, [list.map((e) => e.u)]) : {}; if (c.body.first === true) await log(c, 'live.open', 'main', `${list.length} entries${management ? ', with names' : ''}`);
        return { now, today: todayOf(c), management, events: list.map(({ u, ...e }) => ({ ...e, name: u === c.uid ? 'You' : names[u] ?? '' })) };
    })],
};
