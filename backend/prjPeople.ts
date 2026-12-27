import { HttpError, getDoc, isObj, listDocs, nowIso, str, type Fields } from './core';
import { orgRoute, type OrgContext } from './guards';
import { orgUsers } from './org';
import { bypass } from './testModeCore';
import { solo } from './testRecords';

import { readAssignments } from './positions';
import { chainOf, unitsOf, type Unit } from './finCore';
import { active, bad, evaluatorsOf, headsOf, hereOf, ideaRules, ideaTurn, load, nameOfUser, reason, save, sure, type IdeaTurn } from './prjIdeas';
import { financeRules } from './prjFinance';
import { SETUP_STATUS, sizeOf, starterCase, type IdeaRules, type IdeaStatus } from '../src/shared/projectIdeas';
import { placesOf } from '../src/shared/roleCatalog';
import { suggestMethod } from '../src/shared/projectMethod';
import { allIn, answers, missingAreas, mustAreas, cleanJudgement, complete, coreGaps, judgePct, openPlaces, readCore, readNeeds, teamPct, teamSize, type Core, type Judgement, type Member, type Need } from '../src/shared/projectSetup';

// ---------------------------------------------------------------------------
// The people and the core settings of a promoted idea, and the team's judgement of its business case.
//
//   appoint       the all projects manager of this part of the organization names the project manager
//   core          the project manager names the sponsor; one of the two sets the core settings
//   certify       the other one certifies them
//   team_plan     the project manager says which roles, from which cost centers, how many people
//   team_pick     the sponsor chooses the people
//   team_accept   each person accepts, then their manager; without an answer the next level up decides
//   case_team     the team judges the written case, each alone or together on one form
//
// Everything is kept on the idea itself, with every version, who did it and why.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
export const ORG = 'org';

/** The all projects manager for a cost center: the title set for the nearest level above it. */
export async function leadOf(orgId: string, nodeId: string, rules: IdeaRules): Promise<{ uids: string[]; title: string; positionCode: string } | null> {
    const units = await unitsOf(orgId), line = [...chainOf(units, nodeId).map((u) => u.id), ORG], set = line.map((id) => rules.team.leads.find((l) => l.nodeId === id)).find(Boolean);
    if (!set) return null;
    const [users, title] = await Promise.all([orgUsers(orgId), getDoc(`organizations/${orgId}/positions/${set.positionCode}`)]), day = nowIso().slice(0, 10), level = set.nodeId;
    // Holders of the title in this part of the organization, or above it. A title of the whole organization is held anywhere.
    const fits = (at: string) => level === ORG || line.includes(at) || chainOf(units, at).some((u) => u.id === level);
    const uids = users.filter((u) => active(u) && readAssignments(u.data.assignments).some((a) => a.positionCode === set.positionCode && (a.type === 'primary' || a.endsOn >= day) && fits(a.nodeId))).map((u) => u.id), name = str(title?.data.title) || set.positionCode;
    return { uids, title: uids.length === 1 ? `${nameOfUser(users.find((u) => u.id === uids[0]))} (${name})` : name, positionCode: set.positionCode };
}
/** The idea as its step stands today: an unplanned business case starts with its people, and the setup in force names the lead. */
export async function fresh(orgId: string, d: Obj): Promise<Obj> {
    const s = str(d.status);
    if (s !== 'appoint' && !(s === 'case' && !isObj(d.core))) return d;
    const { rules } = await ideaRules(orgId);
    return { ...d, status: 'appoint', lead: await leadOf(orgId, str(d.nodeId), rules) };
}

const coreOf = (d: Obj, rules: IdeaRules, models: string[]): Core => readCore(d.core, rules.team, { method: suggestMethod(d.kind, str(d.size)), models, replaces: strs(d.replaces) });
const testSkip = (ctx: OrgContext, d: Obj) => ctx.role === 'org_super_admin' && solo(ctx, d);
const canSkipTeam = (ctx: OrgContext, d: Obj, rules: IdeaRules) => ['team_plan', 'team_pick', 'team_accept'].includes(str(d.status)) && (testSkip(ctx, d) || (rules.team.allowSkip && [str(o(d.owner).uid), str(o(d.sponsor).uid)].includes(ctx.uid)));
/** Titles of the job roles in a team plan. */
async function titlesOf(orgId: string, needs: Need[]): Promise<Record<string, string>> { const l = Array.from(new Set(needs.map((n) => n.position ?? '').filter(Boolean))), d = await Promise.all(l.map((c) => getDoc(`organizations/${orgId}/positions/${c}`))); return Object.fromEntries(l.map((c, i) => [c, str(d[i]?.data.title) || c])); }
/** What the screens show about people and settings. */
export async function peopleOf(ctx: OrgContext, d: Obj, rules: IdeaRules): Promise<Obj | null> {
    const s = str(d.status) as IdeaStatus;
    if (!SETUP_STATUS.includes(s) && !isObj(d.core)) return null;
    const { rules: fin } = await financeRules(ctx.orgId), core = coreOf(d, rules, fin.on), needs = objs(d.needs) as unknown as Need[], team = objs(d.team) as unknown as Member[], days = rules.team.answerDays, now = nowIso(), me = ctx.uid, alone = solo(ctx, d), judged = objs(d.judgements) as unknown as Judgement[], done = !!d.teamResult, joint = o(d.jointForm);
    return {
        lead: o(d.lead), core, coreGaps: coreGaps(core, strs(d.replaces).length > 0), certified: str(o(d.certified).byName), certifiedAt: str(o(d.certified).at), setBy: str(o(d.coreSet).byName), needs, size: teamSize(needs), titles: await titlesOf(ctx.orgId, needs), must: mustAreas(rules.team, str(d.kind), str(d.size)), least: rules.team.minTeam[(str(d.size) || 'small') as 'small'] ?? 1, open: openPlaces(needs, team).map((x) => ({ id: x.need.id, open: x.open })), canSkip: canSkipTeam(ctx, d, rules), skipTest: testSkip(ctx, d), skipped: !!str(o(d.teamSkip).by), sponsorReview: !!str(o(d.teamSkip).by) && !team.length, removeUids: strs(o(d.revision).removeUids),
        team: team.map((m, i) => { const a = answers(m, days, now); return { ...m, index: i, waits: a.who, waitsFor: a.title, late: a.late, mine: s === 'team_accept' && !!a.who && (a.uids.includes(me) || alone) }; }),
        // Nobody sees the scores of others before all are given.
        judgements: done || s !== 'case_team' ? judged.map((x) => ({ name: x.name, role: x.role, weight: x.weight, pct: judgePct(x.marks), note: x.note, at: x.at })) : [], judged: judged.length, result: d.teamResult ?? null,
        joint: isObj(d.jointForm) ? { marks: joint.marks, note: joint.note, byName: joint.byName, signed: objs(joint.signatures).map((x) => str(x.name)), signedByMe: strs(joint.signed).includes(me) } : null,
    };
}

type Candidate = { id: string; name: string; title: string; nodeId: string };
/** Who works in which job role and where, without the project manager and the sponsor. */
async function staffOf(orgId: string, d: Obj) {
    const [users, positions] = await Promise.all([orgUsers(orgId), listDocs(`organizations/${orgId}/positions`)]), not = [str(o(d.owner).uid), str(o(d.sponsor).uid)], day = nowIso().slice(0, 10);
    return { positions, held: users.filter((u) => active(u) && !not.includes(u.id)).flatMap((u) => readAssignments(u.data.assignments).filter((x) => x.type === 'primary' || x.endsOn >= day).map((a) => ({ uid: u.id, name: nameOfUser(u), position: a.positionCode, nodeId: a.nodeId }))) };
}
const inside = (units: Map<string, Unit>, at: string, level: string) => level === ORG || at === level || chainOf(units, at).some((y) => y.id === level);
/** People who can take each line of the plan: they hold its job role in the part of the organization it names. */
async function candidates(orgId: string, d: Obj, units: Map<string, Unit>): Promise<Record<string, Candidate[]>> {
    const { positions, held } = await staffOf(orgId, d), title = new Map(positions.map((p) => [p.id, str(p.data.title)])), out: Record<string, Candidate[]> = {};
    for (const n of objs(d.needs)) { const by = new Map<string, Candidate>(); for (const h of held) if (!by.has(h.uid) && (!str(n.position) || h.position === str(n.position)) && inside(units, h.nodeId, str(n.nodeId))) by.set(h.uid, { id: h.uid, name: h.name, title: title.get(h.position) ?? '', nodeId: h.nodeId }); out[str(n.id)] = [...by.values()].sort((a, b) => a.name.localeCompare(b.name)); }
    return out;
}

export const prjPeopleRoutes = {
    'POST /api/org/prj/ideas/candidates': [
        orgRoute('org.prj.ideas.candidates', 'PRJ.idea', async (ctx) => {
            const doc = await load(ctx, ctx.body.id), units = await unitsOf(ctx.orgId), turn = ideaTurn(ctx, doc.data, await hereOf(ctx, doc.data)).turn;
            if (turn !== 'pick') throw new HttpError(403, 'The sponsor chooses the team.');
            return { people: await candidates(ctx.orgId, doc.data, units) };
        }),
    ],
    // Job roles that people hold, from the chosen section upward, with their universal roles and how many people.
    'POST /api/org/prj/ideas/job-roles': [
        orgRoute('org.prj.ideas.job_roles', 'PRJ.idea', async (ctx) => {
            const doc = await load(ctx, ctx.body.id), units = await unitsOf(ctx.orgId), turn = ideaTurn(ctx, doc.data, await hereOf(ctx, doc.data)).turn, from = str(ctx.body.nodeId);
            if (turn !== 'plan') throw new HttpError(403, 'The project manager plans the team.');
            if (from !== ORG && !units.has(from)) throw new HttpError(400, 'Choose the section.');
            const { orgRoles, facts } = await import('./hrRoleCatalog'), [{ positions, held }, { by }] = await Promise.all([staffOf(ctx.orgId, doc.data), orgRoles(ctx.orgId)]), line = [...(from === ORG ? [] : chainOf(units, from).map((u) => ({ id: u.id, name: `${u.code} ${u.name}`.trim() }))), { id: ORG, name: 'Whole organization' }];
            return { line, roles: positions.map((p) => { const mine = held.filter((h) => h.position === p.id); return { code: p.id, title: str(p.data.title), places: placesOf(p.data.standardRoles).map((c) => facts(c, by)), people: line.map((l) => new Set(mine.filter((h) => inside(units, h.nodeId, l.id)).map((h) => h.uid)).size) }; }).filter((x) => x.people[x.people.length - 1] > 0).sort((a, b) => a.title.localeCompare(b.title)) };
        }),
    ],
    'POST /api/org/prj/ideas/people': [
        orgRoute('org.prj.ideas.people', 'PRJ.idea', async (ctx) => {
            const doc = await load(ctx, ctx.body.id), d = doc.data as Obj, b = ctx.body, act = str(b.action), s = str(d.status) as IdeaStatus, { rules } = await ideaRules(ctx.orgId), { rules: fin } = await financeRules(ctx.orgId), here = await hereOf(ctx, d), turn = ideaTurn(ctx, d, here), alone = solo(ctx, d), now = nowIso(), me = { by: ctx.uid, byName: nameOfUser(ctx.me), at: now }, users = await orgUsers(ctx.orgId);
            const need = (t: IdeaTurn) => { if (turn.turn !== t) throw new HttpError(403, turn.why || 'This step is not yours.'); if (turn.override) bypass(ctx, `prj.idea.${t}`); };
            const put = (patch: Obj, action: string, note = '', override = turn.override) => save(ctx, doc.id, doc, { ...d, returnReason: '', ...patch }, action, note, override);
            const person = (uid: unknown, what: string) => { const u = users.find((x) => x.id === str(uid) && active(x)); if (!u) throw new HttpError(400, `Choose ${what}.`); return { uid: u.id, name: nameOfUser(u) }; };
            const startCase = async () => {
                // Returning to setup must never replace a written business case with a fresh one.
                if (isObj(d.case)) return { ...d.case, managerUid: str(o(d.owner).uid), sponsorUid: str(o(d.sponsor).uid) };
                const core = coreOf(d, rules, fin.on), names = new Map(await Promise.all(core.replaces.map(async (t) => [t, str((await getDoc(`organizations/${ctx.orgId}/assets/${t}`))?.data.name)] as const))), c = starterCase(d, rules, core, fin, '', await (async () => { const { listsFor, quoteRuleFor } = await import('./projectLists'), x = await listsFor(ctx.orgId); return { lists: x.lists, rule: await quoteRuleFor(ctx.orgId, str(d.nodeId), x.rules) }; })());
                if (c.replacement) c.replacement.assets = c.replacement.assets.map((a) => ({ ...a, name: names.get(a.tag) || a.name || a.tag }));
                return c;
            };

            if (act === 'appoint') {
                const lead = strs(o(d.lead).uids).includes(ctx.uid) || ((await leadOf(ctx.orgId, str(d.nodeId), rules))?.uids ?? []).includes(ctx.uid);
                if (s === 'appoint') need('lead'); else if (![...SETUP_STATUS, 'case'].includes(s) || !(lead || alone)) throw new HttpError(403, 'The all projects manager names the project manager, before the business case is reviewed.');
                const who = person(b.uid, 'the project manager');
                if (who.uid === str(o(d.sponsor).uid)) throw new HttpError(400, 'The sponsor cannot also manage the project.');
                sure(b, 'this person has the time and the skills to manage it');
                const why = s === 'appoint' ? str(b.note).slice(0, 500) : reason(b, 'Give the reason for the change'), team = objs(d.team).filter((m) => str(m.uid) !== who.uid);
                // Settings that the former manager set or certified stay valid. The new one takes over the open work.
                await put({ status: s === 'appoint' ? 'core' : s, lead: o(d.lead).title ? d.lead : await leadOf(ctx.orgId, str(d.nodeId), rules), owner: who, team, ...(isObj(d.case) ? { case: { ...o(d.case), managerUid: who.uid } } : {}) }, s === 'appoint' ? 'project manager named' : 'project manager changed', `${who.name}${why ? `: ${why}` : ''}`);
            } else if (act === 'sponsor') {
                const boss = str(o(d.owner).uid) === ctx.uid;
                if (!(boss || alone) || !['core', 'team_plan', 'team_pick', 'team_accept', 'case'].includes(s)) throw new HttpError(403, 'The project manager names the sponsor.');
                const who = person(b.uid, 'the sponsor'), was = str(o(d.sponsor).uid);
                if (who.uid === str(o(d.owner).uid)) throw new HttpError(400, 'The project manager cannot also be the sponsor.');
                const why = was ? reason(b, 'Give the reason for the change') : '';
                await put({ sponsor: who, team: objs(d.team).filter((m) => str(m.uid) !== who.uid), ...(isObj(d.case) ? { case: { ...o(d.case), sponsorUid: who.uid } } : {}) }, was ? 'sponsor changed' : 'sponsor named', `${who.name}${why ? `: ${why}` : ''}`, alone && !boss);
            } else if (act === 'core_save' || act === 'core_send') {
                need('core');
                const core = readCore(b.core, rules.team, { method: suggestMethod(d.kind, str(d.size)), models: fin.on, replaces: strs(d.replaces) }), gaps = coreGaps(core, strs(d.replaces).length > 0);
                for (const tag of core.replaces) if (!(await getDoc(`organizations/${ctx.orgId}/assets/${tag}`))) throw new HttpError(400, `${tag} is not in the asset register.`);
                if (act === 'core_save') { await put({ core: core as unknown as Fields }, 'core settings saved'); return { ok: true }; }
                if (!str(o(d.sponsor).uid)) throw new HttpError(409, 'Name the sponsor first.');
                if (gaps.length) throw new HttpError(409, `Still needed: ${gaps.join('; ')}.`);
                sure(b, 'these settings fit the project');
                await put({ status: 'certify', core: core as unknown as Fields, coreSet: me }, 'core settings sent to certify');
            } else if (act === 'certify') {
                need('certify'); sure(b, 'you checked every setting');
                const rev = o(d.revision), prior = str(rev.from), resume = str(rev.target) === 'settings' ? (isObj(d.case) ? 'case' : ['team_plan', 'team_pick', 'team_accept'].includes(prior) ? prior : 'team_plan') : 'team_plan';
                const was = readCore(rev.originalCore, rules.team, { method: suggestMethod(d.kind, str(d.size)), models: fin.on, replaces: strs(d.replaces) }), core = coreOf(d, rules, fin.on), c = o(d.case), changed = (key: keyof Core) => JSON.stringify(was[key]) !== JSON.stringify(core[key]);
                // Carry only settings that were changed into the existing case. Other written case values remain intact.
                const nextCase = str(rev.target) === 'settings' && isObj(d.case) ? { ...c, ...(changed('method') ? { method: core.method } : {}), ...(changed('start') ? { start: core.start } : {}), ...(changed('finish') ? { finish: core.finish } : {}), ...(changed('reservePct') ? { contingencyPct: core.reservePct } : {}), ...(changed('life') ? { plan: { ...o(c.plan), life: core.life } } : {}) } : null;
                await put({ status: resume, certified: me, ...(nextCase ? { case: nextCase } : {}), ...(str(rev.target) === 'settings' && !isObj(d.case) ? { revision: null } : {}) }, 'core settings certified', str(b.note));
            } else if (act === 'core_return') {
                need('certify'); const why = reason(b, 'Say what must change'); await put({ status: 'core', returnReason: why, coreSet: null }, 'core settings returned', why);
            } else if (act === 'skip_team') {
                if (!canSkipTeam(ctx, d, rules)) throw new HttpError(403, 'Skipping the team is not enabled for you on this project.');
                if (!str(o(d.owner).uid) || !str(o(d.sponsor).uid)) throw new HttpError(409, 'Name the project manager and sponsor before skipping the team.');
                const test = testSkip(ctx, d), why = test ? str(b.note).trim().slice(0, 1000) : reason(b, 'Give the reason for skipping the team');
                sure(b, 'the project can proceed without completing the team setup');
                const prior = objs(d.team) as unknown as Member[], kept = prior.filter(complete), pending = prior.filter((m) => !complete(m)), c = await startCase();
                if (test) bypass(ctx, 'prj.idea.skip_team');
                await put({ status: 'case', case: c as unknown as Fields, team: kept as unknown as Fields, teamSkip: { ...me, from: s, reason: why, pending, testOverride: test } as unknown as Fields, judgements: [], jointForm: null, teamResult: null }, 'team setup skipped', why || (test ? 'Skipped in test mode' : ''), test);
                return { ok: true, complete: true };
            } else if (act === 'plan_save' || act === 'plan_send') {
                need('plan');
                const units = await unitsOf(ctx.orgId), needs = readNeeds(b.needs, rules.team), least = rules.team.minTeam[(str(d.size) || 'small') as 'small'] ?? 1, rev = o(d.revision), editing = str(rev.target) === 'people', remove = editing ? strs(b.removeUids) : [];
                if (remove.some((uid) => !objs(d.team).some((m) => str(m.uid) === uid))) throw new HttpError(400, 'Choose a current team member to remove.');
                for (const n of needs) { const u = units.get(n.nodeId); if (n.nodeId !== ORG && (!u || u.status === 'inactive')) throw new HttpError(400, 'Choose the section for every role.'); }
                if (act === 'plan_save') { await put({ needs: needs as unknown as Fields, ...(editing ? { revision: { ...rev, removeUids: remove } } : {}) }, 'team plan saved'); return { ok: true }; }
                const { orgRoles } = await import('./hrRoleCatalog'), { by } = await orgRoles(ctx.orgId), { positions, held } = await staffOf(ctx.orgId, d), areaName = (c: string) => rules.team.roles.find((r) => r.code === c)?.label ?? c;
                for (const n of needs) {
                    const p = positions.find((x) => x.id === n.position), places = placesOf(p?.data.standardRoles); if (!p) throw new HttpError(409, `${areaName(n.role)}: choose the job role.`);
                    // A job role that has no universal role yet can stand for any work area.
                    if (places.length && !places.some((c) => by.get(c)?.area === n.role)) throw new HttpError(409, `${str(p.data.title)} does not belong to ${areaName(n.role)}.`);
                    const free = new Set(held.filter((h) => h.position === n.position && inside(units, h.nodeId, n.nodeId)).map((h) => h.uid)).size; if (free < n.count) throw new HttpError(409, `${str(p.data.title)}: only ${free} ${free === 1 ? 'person holds' : 'people hold'} this job role there.`);
                }
                const gone = missingAreas(needs, rules.team, str(d.kind), str(d.size)); if (gone.length) { if (!alone) throw new HttpError(409, `This project also needs ${gone.map(areaName).join(', ')}.`); bypass(ctx, 'prj.idea.team_areas'); }
                if (teamSize(needs) < least) { if (!alone || !needs.length) throw new HttpError(409, `A ${str(d.size)} project needs a team of at least ${least}.`); bypass(ctx, 'prj.idea.team_size'); }
                if (!editing) { await put({ status: 'team_pick', needs: needs as unknown as Fields, team: [] }, 'team plan sent to the sponsor', `${teamSize(needs)} people`); return { ok: true }; }
                const old = objs(rev.originalNeeds) as unknown as Need[], team = objs(d.team) as unknown as Member[], kept: Member[] = [];
                for (const n of needs) {
                    const was = old.find((x) => x.id === n.id);
                    if (!was || was.role !== n.role || was.nodeId !== n.nodeId || was.position !== n.position || was.days !== n.days) continue;
                    kept.push(...team.filter((m) => m.needId === n.id && !remove.includes(m.uid) && m.status !== 'declined' && m.manager.status !== 'declined' && held.some((h) => h.uid === m.uid && h.position === n.position && inside(units, h.nodeId, n.nodeId))).slice(0, n.count));
                }
                const full = allIn(needs, kept), open = openPlaces(needs, kept).length > 0, c = full ? await startCase() : null;
                await put({ status: full ? 'case' : open ? 'team_pick' : 'team_accept', needs: needs as unknown as Fields, team: kept as unknown as Fields, teamSkip: null, revision: { ...rev, removeUids: remove }, ...(c ? { case: c as unknown as Fields } : {}) }, 'team plan updated', `${teamSize(needs)} people; ${team.length - kept.length} removed or changed`);
            } else if (act === 'plan_return') {
                need('pick'); const why = reason(b, 'Say what must change'); await put({ status: 'team_plan', returnReason: why }, 'team plan returned', why);
            } else if (act === 'pick') {
                need('pick');
                const units = await unitsOf(ctx.orgId), needs = objs(d.needs) as unknown as Need[], can1 = await candidates(ctx.orgId, d, units), prior = objs(d.team) as unknown as Member[], kept = prior.filter((m) => m.status !== 'declined' && m.manager.status !== 'declined'), left = openPlaces(needs, kept), added: Member[] = [];
                for (const x of objs(b.people)) {
                    const n = needs.find((y) => y.id === str(x.needId)), c = n && can1[n.id]?.find((y) => y.id === str(x.uid));
                    if (!n || !c) throw new HttpError(400, 'Choose people who hold the job role that was asked for.');
                    if ([...kept, ...added].some((m) => m.uid === c.id)) { if (!alone) throw new HttpError(400, `${c.name} is chosen twice.`); bypass(ctx, 'prj.idea.team_same_person'); }
                    const heads = await headsOf(ctx.orgId, c.nodeId, [c.id]);
                    if (!heads.length && !alone) throw new HttpError(409, `The organization structure names no manager for ${c.name}. Ask your administrator to set one.`);
                    if (!heads.length) bypass(ctx, 'prj.idea.team_manager_missing');
                    added.push({ needId: n.id, role: n.role, nodeId: c.nodeId, uid: c.id, name: c.name, status: 'asked', askedAt: now, at: '', manager: { status: 'asked', uids: heads[0]?.uids ?? [], title: heads[0]?.title ?? 'Manager', upUids: heads[1]?.uids ?? [], upTitle: heads[1]?.title ?? '', askedAt: '', by: '', byName: '', at: '' } });
                }
                for (const l of left) { const got = added.filter((m) => m.needId === l.need.id).length; if (got !== l.open) throw new HttpError(409, `${rules.team.roles.find((r) => r.code === l.need.role)?.label ?? l.need.role}: choose ${l.open} person(s).`); }
                if (!added.length) throw new HttpError(409, 'Every place is filled.');
                const swap = prior.length > 0, why = swap ? reason(b, 'Give the reason for this choice') : str(b.note).slice(0, 500);
                sure(b, 'these people have the skills for the work');
                await put({ status: 'team_accept', team: [...kept, ...added] as unknown as Fields, answerDays: rules.team.answerDays, declines: [...objs(d.declines), ...prior.filter((m) => !kept.includes(m)).map((m) => ({ name: m.name, role: m.role, at: now }))] as unknown as Fields }, swap ? 'team member replaced' : 'team chosen', `${added.map((m) => m.name).join(', ')}${why ? `: ${why}` : ''}`);
            } else if (act === 'accept' || act === 'decline') {
                need('answer');
                const team = objs(d.team).map((m) => ({ ...m, manager: { ...o(m.manager) } })) as unknown as Member[], yes = act === 'accept', why = yes ? '' : reason(b, 'Give the reason'), days = Number(d.answerDays) || rules.team.answerDays;
                if (yes) sure(b, 'the time asked for is free');
                const take = (m: Member) => {
                    const a = answers(m, days, now), manager = m.manager.uids.includes(ctx.uid) || m.manager.upUids.includes(ctx.uid);
                    if (!a.who || !(a.uids.includes(ctx.uid) || alone)) throw new HttpError(403, a.title ? `Waits for ${a.title}.` : 'This answer was given.');
                    if (a.who === 'member' && (m.uid === ctx.uid || alone)) { m.status = yes ? 'accepted' : 'declined'; m.at = now; m.manager.askedAt = now; }
                    else { if (m.status === 'asked') { m.status = 'accepted'; m.at = now; } m.manager = { ...m.manager, status: yes ? 'accepted' : 'declined', by: ctx.uid, byName: me.byName, at: now }; }
                    return manager ? 'manager' : 'member';
                };
                const m = team[Number(b.index)];
                if (!m || (b.uid && m.uid !== str(b.uid))) throw new HttpError(404, 'This team member was not found. Open the project again.');
                // Alone in test mode, one answer stands for everybody who is asked.
                const all = yes && alone && b.all === true;
                if (all) { for (const x of team) while (answers(x, days, now).who) take(x); } else take(m);
                const needs = objs(d.needs) as unknown as Need[], full = allIn(needs, team), refused = team.some((x) => x.status === 'declined' || x.manager.status === 'declined');
                const next: Obj = { team: team as unknown as Fields };
                if (full) {
                    const c = await startCase();
                    Object.assign(next, { status: 'case', case: c as unknown as Fields, judgements: [], jointForm: null, teamResult: null });
                } else if (refused) Object.assign(next, { status: 'team_pick', returnReason: `${m.name} is not available: ${why}` });
                await put(next, full ? 'team complete' : yes ? 'team answer: accepted' : 'team answer: declined', `${m.name}${why ? `: ${why}` : ''}`);
                return { ok: true, complete: full };
            } else if (act === 'judge') {
                need('judge');
                const team = objs(d.team) as unknown as Member[], uids = evaluatorsOf(d), weightOf = (uid: string) => Math.max(1, ...team.filter((m) => m.uid === uid).map((m) => rules.team.roles.find((r) => r.code === m.role)?.weight ?? 1)), roleOf = (uid: string) => team.filter((m) => m.uid === uid).map((m) => rules.team.roles.find((r) => r.code === m.role)?.label ?? m.role).join(', ') || (uid === str(o(d.sponsor).uid) ? 'Sponsor' : turn.override ? 'Test reviewer' : ''), joint = !(str(o(d.teamSkip).by) && !team.length) && str(o(d.core).evaluate) === 'joint', note = str(b.note).trim();
                let list = objs(d.judgements) as unknown as Judgement[], form = isObj(d.jointForm) ? d.jointForm : null;
                sure(b, 'you have no personal interest in this project');
                if (joint && form) {
                    if (b.object === true) { const why = reason(b, 'Say what you do not agree with'); await put({ jointForm: null }, 'joint evaluation opened again', why); return { ok: true }; }
                    form = { ...form, signed: [...strs(form.signed), ctx.uid], signatures: [...objs(form.signatures), { uid: ctx.uid, name: me.byName, at: now }] as unknown as Fields };
                } else {
                    let marks; try { marks = cleanJudgement(b.marks); } catch (e) { return bad(e); }
                    if (joint) form = { marks, note, by: ctx.uid, byName: me.byName, at: now, signed: [ctx.uid], signatures: [{ uid: ctx.uid, name: me.byName, at: now }] as unknown as Fields };
                    else list = [...list, { uid: ctx.uid, name: me.byName, role: roleOf(ctx.uid), weight: weightOf(ctx.uid), marks, note, at: now }];
                }
                const ready = turn.override || (joint ? uids.every((u) => strs(form!.signed).includes(u)) : uids.every((u) => list.some((x) => x.uid === u)));
                if (!ready) { await put({ judgements: list as unknown as Fields, jointForm: form as Fields | null }, joint ? 'joint evaluation signed' : 'evaluated'); return { ok: true }; }
                const pct = joint ? judgePct(o(form!.marks) as Record<string, number>) : teamPct(list)!, pass = pct >= rules.team.passMark, size = sizeOf(Number(o(d.budget).total) || 0, strs(d.risks), rules), result = { pct, pass, joint, at: now, people: joint ? strs(form!.signed).length : list.length };
                await put({ judgements: list as unknown as Fields, jointForm: form as Fields | null, teamResult: result, status: pass ? (size === 'large' ? 'case_technical' : 'case_finance') : 'case', ...(pass ? {} : { returnReason: `The team gave ${pct}%. At least ${rules.team.passMark}% is needed.` }) }, pass ? 'team evaluation passed' : 'team evaluation below the pass mark', `${pct}%`);
                return { ok: true, pct, pass };
            } else throw new HttpError(400, 'Unknown action.');
            return { ok: true };
        }),
    ],
};
